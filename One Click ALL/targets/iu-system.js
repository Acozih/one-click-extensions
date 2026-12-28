// ==================== IU System Background Auto-Paste Engine ====================
(function (global) {
  'use strict';

  const OC = global.OneClickOrder;
  if (!OC) return;

  const TAB_INSTANCE_ID = `iu_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const PENDING_TTL_MS = 60000;
  const FORM_WAIT_TIMEOUT_MS = 15000;
  const CLAIM_STALE_MS = 45000;
  const HIDDEN_TAB_CLAIM_DELAY_MS = 250;
  const CLAIM_VERIFY_DELAY_MS = 60;
  const RECENT_ORDER_TTL_MS = 24 * 60 * 60 * 1000;
  const RECENT_ORDER_MAX = 300;

  let isAutoPasteRunning = false;
  let isCheckingPending = false;
  let isReloadingForClean = false;
  let pendingRecheckNeeded = false;
  let autoPasteWaitTimer = null;
  let startupWaitTimer = null;
  const handledAutoPasteIds = new Set();

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function isVisibleRect(r) {
    return Boolean(r && r.width > 0 && r.height > 0);
  }

  function stripThaiAdminPrefix(s) {
    return String(s || '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^(?:แขวง|ตำบล|ต\.|เขต|อำเภอ|อ\.|จังหวัด|จ\.)\s*/, '')
      .trim();
  }

  function hasUsableOrderData(order) {
    if (!order || typeof order !== 'object') return false;
    return Boolean(
      (order.orderId && String(order.orderId).trim()) ||
      (order.buyerId && String(order.buyerId).trim()) ||
      (order.setName && String(order.setName).trim()) ||
      (order.income && String(order.income).trim()) ||
      (Array.isArray(order.upgrades) && order.upgrades.length > 0) ||
      OC.hasValidTaxInvoice(order.taxInvoice)
    );
  }

  function isTargetOrderFormPage() {
    if (!document.body) return false;
    const text = document.body.textContent || '';
    return (
      text.includes('ฟอร์มข้อมูลลูกค้า') &&
      (text.includes('โปรคอมเซต') || text.includes('จัดสเปกเอง') || text.includes('จัดสเปคเอง'))
    );
  }

  function isSalesOrderListPage() {
    if (!document.body || isTargetOrderFormPage()) return false;
    const text = document.body.textContent || '';
    return (
      text.includes('สร้างใบสั่งซื้อ') &&
      (text.includes('รายการใบสั่งซื้อ') || text.includes('ค้นหาใบสั่งซื้อ') || text.includes('Sales Order'))
    );
  }

  function isIuSystemManagedPage() {
    return isTargetOrderFormPage() || isSalesOrderListPage();
  }

  async function publishAutoPasteResult(jobId, payload) {
    if (!jobId) return;
    try {
      await chrome.storage.local.set({
        autoPasteResult: {
          jobId,
          updatedAt: Date.now(),
          ...payload
        }
      });
    } catch (_) {}
  }

  async function recordCompletedOrder(orderId, channel) {
    const cleanOrderId = String(orderId || '').trim();
    if (!cleanOrderId) return;
    if (typeof OC.recordSentOrder === 'function') {
      try {
        await OC.recordSentOrder(cleanOrderId, channel || 'Shopee');
        return;
      } catch (_) {}
    }
    try {
      const data = await chrome.storage.local.get('recentSentOrders');
      const now = Date.now();
      const prev = Array.isArray(data.recentSentOrders) ? data.recentSentOrders : [];
      const filtered = prev.filter(
        item => item && item.orderId && item.orderId !== cleanOrderId && now - (item.sentAt || 0) < RECENT_ORDER_TTL_MS
      );
      filtered.unshift({ orderId: cleanOrderId, channel: channel || 'Shopee', sentAt: now });
      await chrome.storage.local.set({ recentSentOrders: filtered.slice(0, RECENT_ORDER_MAX) });
    } catch (_) {}
  }

  async function removePendingAutoPasteIfMatch(jobId) {
    if (!jobId) return;
    try {
      const data = await chrome.storage.local.get('pendingAutoPaste');
      if (data.pendingAutoPaste && data.pendingAutoPaste.id === jobId) {
        await chrome.storage.local.remove('pendingAutoPaste');
      }
    } catch (_) {}
  }

  function findCreateOrderButton() {
    const candidates = Array.from(document.querySelectorAll('button, a, [role="button"]')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt.includes('สร้างใบสั่งซื้อ')) return false;
      const r = el.getBoundingClientRect();
      return isVisibleRect(r);
    });

    if (candidates.length === 0) return null;
    const exact = candidates.find(el => {
      const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      return txt === '+ สร้างใบสั่งซื้อ' || txt === 'สร้างใบสั่งซื้อ';
    });
    return exact || candidates[0];
  }

  function isAfterElement(anchorEl, targetEl) {
    if (!anchorEl || !targetEl || anchorEl === targetEl) return false;
    if (typeof anchorEl.compareDocumentPosition === 'function' && typeof Node !== 'undefined') {
      const pos = anchorEl.compareDocumentPosition(targetEl);
      if (!(pos & Node.DOCUMENT_POSITION_DISCONNECTED)) {
        return Boolean(pos & Node.DOCUMENT_POSITION_FOLLOWING);
      }
      return false;
    }
    if (!anchorEl.isConnected || !targetEl.isConnected) return false;
    return targetEl.getBoundingClientRect().top > anchorEl.getBoundingClientRect().top + 5;
  }

  function isBeforeElement(boundaryEl, targetEl) {
    if (!boundaryEl || !boundaryEl.isConnected) return true;
    if (!targetEl || boundaryEl === targetEl) return false;
    return isAfterElement(targetEl, boundaryEl);
  }

  function triggerRealClick(el) {
    if (!el) return;
    const eventInit = { bubbles: true, cancelable: true, view: window };
    el.dispatchEvent(new PointerEvent('pointerdown', eventInit));
    el.dispatchEvent(new MouseEvent('mousedown', eventInit));
    el.dispatchEvent(new PointerEvent('pointerup', eventInit));
    el.dispatchEvent(new MouseEvent('mouseup', eventInit));
    if (typeof el.click === 'function') {
      el.click();
    }
  }

  function setSelectOptionValue(selectEl, matchCandidates, matchFn = null) {
    if (!selectEl || selectEl.tagName !== 'SELECT' || selectEl.disabled) return false;
    const options = Array.from(selectEl.options || []);
    let opt = null;

    if (typeof matchFn === 'function') {
      opt = matchFn(options) || null;
    } else {
      const list = (Array.isArray(matchCandidates) ? matchCandidates : [matchCandidates])
        .map(v => String(v || '').trim())
        .filter(Boolean);

      for (const candidate of list) {
        const lower = candidate.toLowerCase();
        opt = options.find(o => {
          const t = (o.text || '').trim().toLowerCase();
          const v = (o.value || '').trim().toLowerCase();
          return t === lower || v === lower;
        });
        if (opt) break;
      }

      if (!opt) {
        for (const candidate of list) {
          const lower = candidate.toLowerCase();
          opt = options.find(o => {
            const t = (o.text || '').trim().toLowerCase();
            const v = (o.value || '').trim().toLowerCase();
            return t.includes(lower) || v.includes(lower);
          });
          if (opt) break;
        }
      }
    }

    if (!opt) return false;
    const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
    if (selectEl.value !== opt.value) {
      if (nativeSetter) {
        nativeSetter.call(selectEl, opt.value);
      } else {
        selectEl.value = opt.value;
      }
      selectEl.dispatchEvent(new Event('input', { bubbles: true }));
      selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }

  function setNativeInputValue(el, value, scrollBehavior = 'smooth') {
    if (!el) return false;

    const rawStr = value === null || value === undefined ? '' : String(value);

    if (el.tagName === 'SELECT') {
      el.scrollIntoView({ behavior: scrollBehavior, block: 'center' });
      el.focus();
      return setSelectOptionValue(el, [rawStr]);
    }

    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
      return false;
    }

    el.scrollIntoView({ behavior: scrollBehavior, block: 'center' });
    el.focus();

    const strValue = el.tagName === 'INPUT' && el.type === 'number'
      ? rawStr.replace(/[฿,\s]/g, '')
      : rawStr;
    const prevValue = el.value;
    const proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;

    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (nativeSetter) {
      nativeSetter.call(el, strValue);
    } else {
      el.value = strValue;
    }

    // รีเซ็ต _valueTracker ของ React เพื่อให้ synthetic onChange ทำงานทุกครั้ง
    try {
      const tracker = el._valueTracker;
      if (tracker && typeof tracker.setValue === 'function') {
        tracker.setValue(prevValue === strValue ? '' : prevValue);
      }
    } catch (_) {}

    try {
      el.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        data: strValue,
        inputType: 'insertText'
      }));
    } catch (_) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    return true;
  }

  function findAssociatedToggleInput(labelEl, toggleSelector = 'input[type="radio"]') {
    if (!labelEl) return null;

    if (labelEl.tagName === 'LABEL' && labelEl.htmlFor) {
      const byFor = document.getElementById(labelEl.htmlFor);
      if (byFor && byFor.matches(toggleSelector)) return byFor;
    }

    const inside = labelEl.querySelector(toggleSelector);
    if (inside) return inside;

    const closestLabel = labelEl.closest('label');
    if (closestLabel) {
      const inLabel = closestLabel.querySelector(toggleSelector);
      if (inLabel) return inLabel;
    }

    const prevSib = labelEl.previousElementSibling;
    if (prevSib) {
      if (prevSib.matches(toggleSelector)) return prevSib;
      const inPrev = prevSib.querySelectorAll(toggleSelector);
      if (inPrev.length === 1) return inPrev[0];
    }

    const parent = labelEl.parentElement;
    if (parent) {
      const inParent = parent.querySelectorAll(toggleSelector);
      if (inParent.length === 1) return inParent[0];
    }

    return null;
  }

  async function selectRadioOrCheckbox(labelEl, toggleSelector = 'input[type="radio"]', waitMs = 150) {
    if (!labelEl) return false;
    const toggleInput = findAssociatedToggleInput(labelEl, toggleSelector);

    if (toggleInput) {
      if (toggleInput.checked) return true;
      triggerRealClick(toggleInput);
      await delay(80);
      if (!toggleInput.checked) {
        triggerRealClick(labelEl);
      }
      if (waitMs > 0) await delay(waitMs);
      return Boolean(toggleInput.checked);
    }

    triggerRealClick(labelEl);
    if (waitMs > 0) await delay(waitMs);
    return true;
  }

  function isToggleLabelElement(el, textInputSelector) {
    if (!el) return false;
    const toggleSel = 'input[type="radio"], input[type="checkbox"]';

    if (el.tagName === 'LABEL' && el.htmlFor) {
      const byFor = document.getElementById(el.htmlFor);
      if (byFor) {
        if (byFor.matches(textInputSelector)) return false;
        if (byFor.matches(toggleSel)) return true;
      }
    }

    if (el.querySelector(toggleSel) && !el.querySelector(textInputSelector)) {
      return true;
    }

    const prevSib = el.previousElementSibling;
    if (prevSib && prevSib.matches(toggleSel) && !el.querySelector(textInputSelector)) {
      return true;
    }

    const closestLabel = el.closest('label');
    if (closestLabel && closestLabel !== el) {
      if (closestLabel.htmlFor) {
        const byFor = document.getElementById(closestLabel.htmlFor);
        if (byFor && byFor.matches(toggleSel)) return true;
      }
      if (closestLabel.querySelector(toggleSel) && !closestLabel.querySelector(textInputSelector)) {
        return true;
      }
    }

    return false;
  }

  function findInputByLabel(targetLabel, excludeLabels = [], options = {}) {
    const {
      minTop = null,
      afterElement = null,
      beforeElement = null,
      includeSelect = false,
      placeholderIncludes = '',
      excludeElements = null
    } = options || {};

    const inputSelector = includeSelect
      ? 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, select'
      : 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea';

    const isAcceptableInput = (inp) => {
      if (!inp || OC.isOwnHelperElement(inp)) return false;
      if (excludeElements && excludeElements.has(inp)) return false;
      if (!inp.matches(inputSelector)) return false;
      const ir = inp.getBoundingClientRect();
      if (!isVisibleRect(ir)) return false;
      if (afterElement && !isAfterElement(afterElement, inp)) return false;
      if (beforeElement && !isBeforeElement(beforeElement, inp)) return false;
      if (!afterElement && minTop !== null && ir.top < minTop) return false;
      return true;
    };

    const matchesTargetText = (txt) => (
      txt === targetLabel ||
      txt.startsWith(targetLabel + '\n') ||
      txt.startsWith(targetLabel + ' ') ||
      txt.startsWith(targetLabel + '*') ||
      txt.startsWith(targetLabel + ':') ||
      txt.startsWith(targetLabel + '：')
    );

    const allElements = Array.from(document.querySelectorAll('label, div, span, p'));

    for (const el of allElements) {
      if (OC.isOwnHelperElement(el)) continue;
      const rawText = (el.innerText || '').trim();
      if (!rawText || rawText.length > 50) continue;

      if (!matchesTargetText(rawText)) continue;
      const isExcluded = excludeLabels.some(ex => rawText.includes(ex));
      if (isExcluded) continue;

      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r)) continue;
      if (afterElement && !isAfterElement(afterElement, el)) continue;
      if (beforeElement && !isBeforeElement(beforeElement, el)) continue;
      if (!afterElement && minTop !== null && r.top < minTop) continue;

      const hasNestedSameLabel = Array.from(el.children).some(ch => {
        const ct = (ch.innerText || '').trim();
        return ct && matchesTargetText(ct) && isVisibleRect(ch.getBoundingClientRect());
      });
      if (hasNestedSameLabel) continue;

      // ข้าม label ของ radio/checkbox เพื่อไม่ให้ไปคว้าช่อง text input อื่นใน container เดียวกัน
      if (isToggleLabelElement(el, inputSelector)) continue;

      if (el.tagName === 'LABEL' && el.htmlFor) {
        const byFor = document.getElementById(el.htmlFor);
        if (isAcceptableInput(byFor)) return byFor;
      }

      if (el.nextElementSibling) {
        const nextInput = el.nextElementSibling.matches(inputSelector)
          ? el.nextElementSibling
          : el.nextElementSibling.querySelector(inputSelector);
        if (isAcceptableInput(nextInput)) return nextInput;
      }

      // ตรวจ container จากชั้นในสุดออกนอก เพื่อไม่ให้ el (ถ้าเป็น <div>) ติดอยู่ที่ตัวเองหรือกระโดดไปฟอร์มใหญ่เกินไป
      const baseEl = el.tagName === 'DIV' ? el.parentElement : el;
      const containers = [
        el.parentElement,
        baseEl && baseEl.closest('div[class*="field"], div[class*="form-group"], div[class*="form-item"], div[class*="col"]'),
        baseEl && baseEl.closest('div[class*="form"]')
      ].filter(Boolean);
      const seenContainers = new Set();
      for (const container of containers) {
        if (seenContainers.has(container)) continue;
        seenContainers.add(container);
        const input = Array.from(container.querySelectorAll(inputSelector)).find(isAcceptableInput);
        if (input) return input;
      }
    }

    if (placeholderIncludes) {
      const fallbackInputs = Array.from(document.querySelectorAll(inputSelector));
      for (const inp of fallbackInputs) {
        if (!isAcceptableInput(inp)) continue;
        const ph = (inp.getAttribute('placeholder') || inp.placeholder || '').trim();
        if (!ph.includes(placeholderIncludes)) continue;
        return inp;
      }
    }

    return null;
  }

  async function clickDropdownSuggestionNear(anchorEl, matchTexts = []) {
    const cleanMatches = matchTexts.map(s => String(s || '').trim()).filter(Boolean);
    if (!anchorEl || cleanMatches.length === 0) return false;

    const anchorRect = anchorEl.getBoundingClientRect();
    const candidates = Array.from(document.querySelectorAll(
      '[role="option"], li, [class*="option"], [class*="suggestion"], [class*="autocomplete"] div, [class*="dropdown"] div, [class*="menu"] div, [class*="list"] div'
    )).filter(el => {
      if (el === anchorEl || OC.isOwnHelperElement(el)) return false;
      if (el.contains && el.contains(anchorEl)) return false;
      if (el.querySelector && el.querySelector('input, textarea')) return false;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 250) return false;
      if (!cleanMatches.every(t => txt.includes(t))) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height < 14 || r.height > 120) return false;
      if (Math.abs(r.left - anchorRect.left) > 320) return false;
      if (r.top < anchorRect.top - 40 || r.top - anchorRect.bottom >= 420) return false;
      const hasChildMatch = Array.from(el.children).some(ch => {
        const ct = (ch.innerText || '').trim();
        return ct && cleanMatches.every(t => ct.includes(t)) && ch.getBoundingClientRect().height > 0;
      });
      return !hasChildMatch;
    });

    if (candidates.length === 0) return false;
    candidates.sort((a, b) =>
      Math.abs(a.getBoundingClientRect().top - anchorRect.bottom) -
      Math.abs(b.getBoundingClientRect().top - anchorRect.bottom)
    );
    triggerRealClick(candidates[0]);
    return true;
  }

  async function selectZipcodeDropdownOption(zipInput, taxInvoice) {
    const zipcode = String(taxInvoice?.zipcode || '').trim();
    const subdistrict = String(taxInvoice?.subdistrict || '').trim();
    const district = String(taxInvoice?.district || '').trim();
    const province = String(taxInvoice?.province || '').trim();
    if (!zipInput || !zipcode) return false;

    if (zipInput.tagName === 'SELECT') {
      return setSelectOptionValue(zipInput, [], (options) => {
        const textOf = (o) => String(o.text || o.value || '').replace(/\s+/g, ' ').trim();
        return (
          (subdistrict && options.find(o => textOf(o).includes(zipcode) && textOf(o).includes(subdistrict))) ||
          (district && options.find(o => textOf(o).includes(zipcode) && textOf(o).includes(district))) ||
          (province && options.find(o => textOf(o).includes(zipcode) && textOf(o).includes(province))) ||
          options.find(o => textOf(o) === zipcode || (o.value || '').trim() === zipcode) ||
          options.find(o => textOf(o).includes(zipcode)) ||
          null
        );
      });
    }

    const normalizeThai = (s) => String(s || '').replace(/\s+/g, ' ').trim();

    const findBestOption = (allowDistrictFallback, allowZipOnlyFallback) => {
      const zipRect = zipInput.getBoundingClientRect();
      const allEls = Array.from(document.querySelectorAll('div, li, span, p, button, a, [role="option"]'));

      const matchesText = (txt) => {
        if (!txt || txt.length < 5 || txt.length > 200) return false;
        if (!txt.includes(zipcode)) return false;
        if (subdistrict && txt.includes(subdistrict)) return true;
        // ถ้ามีชื่อตำบลระบุไว้ ห้ามมั่วเลือกตำบลอื่นที่อยู่คนละที่ (เช่น ปณ. 10540 บางพลี แต่ลูกค้าพิมพ์ ต.บางบ่อ)
        if (!subdistrict && allowDistrictFallback && district && txt.includes(district)) return true;
        if (!subdistrict && !district && allowDistrictFallback && province && txt.includes(province)) return true;
        if (!subdistrict && !district && allowZipOnlyFallback) return true;
        return false;
      };

      const candidates = allEls.filter(el => {
        if (el === zipInput || OC.isOwnHelperElement(el)) return false;
        if (el.contains && el.contains(zipInput)) return false;
        if (el.querySelector && el.querySelector('input, textarea')) return false;

        const txt = normalizeThai(el.innerText || el.textContent || '');
        if (!matchesText(txt)) return false;

        const r = el.getBoundingClientRect();
        if (r.width < 50 || r.height < 14 || r.height > 95) return false;
        if (Math.abs(r.left - zipRect.left) > 320) return false;
        if (r.top < zipRect.top - 30 || r.top > zipRect.bottom + 520) return false;

        if (allowZipOnlyFallback && !subdistrict && !district && !province) {
          if (r.top < zipRect.bottom - 10 || r.top > zipRect.bottom + 350) return false;
        }

        const hasMatchingChild = Array.from(el.children || []).some(ch => {
          const ct = normalizeThai(ch.innerText || ch.textContent || '');
          if (!matchesText(ct)) return false;
          const cr = ch.getBoundingClientRect();
          return cr.width > 0 && cr.height > 0;
        });
        return !hasMatchingChild;
      });

      if (candidates.length === 0) return null;

      const scoreCandidate = (el) => {
        const txt = normalizeThai(el.innerText || el.textContent || '');
        const segs = txt.split(/[,»>]/).map(s => s.trim()).filter(Boolean);
        const r = el.getBoundingClientRect();
        let score = 0;

        if (subdistrict) {
          if (segs[0] === subdistrict) score += 120;
          else if (txt.startsWith(subdistrict)) score += 90;
          else if (txt.includes(subdistrict)) score += 60;
        }
        if (district) {
          if (segs[1] === district) score += 50;
          else if (txt.includes(district)) score += 35;
        }
        if (province && txt.includes(province)) score += 20;
        if (txt.includes(zipcode)) score += 10;
        if (r.top >= zipRect.bottom - 10 && r.top <= zipRect.bottom + 420) score += 20;
        score -= Math.min(20, Math.floor(txt.length / 20));
        return score;
      };

      candidates.sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
      return candidates[0];
    };

    const dispatchOptionClick = (el) => {
      if (!el) return;
      const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const mouseInit = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, buttons: 1, which: 1, clientX: cx, clientY: cy };
      try { el.dispatchEvent(new PointerEvent('pointerdown', { ...mouseInit, pointerId: 1, isPrimary: true })); } catch (_) {}
      try { el.dispatchEvent(new MouseEvent('mousedown', mouseInit)); } catch (_) {}
      try { el.dispatchEvent(new PointerEvent('pointerup', { ...mouseInit, buttons: 0, pointerId: 1, isPrimary: true })); } catch (_) {}
      try { el.dispatchEvent(new MouseEvent('mouseup', { ...mouseInit, buttons: 0 })); } catch (_) {}
      try { el.dispatchEvent(new MouseEvent('click', { ...mouseInit, buttons: 0 })); } catch (_) {}
      if (typeof el.click === 'function') {
        try { el.click(); } catch (_) {}
      }
    };

    const typeZipAndOpenDropdown = () => {
      zipInput.scrollIntoView({ behavior: 'instant', block: 'center' });
      dispatchOptionClick(zipInput);
      zipInput.focus();
      if (typeof FocusEvent !== 'undefined') {
        zipInput.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      }
      const proto = window.HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (nativeSetter) nativeSetter.call(zipInput, zipcode);
      else zipInput.value = zipcode;
      try {
        const tracker = zipInput._valueTracker;
        if (tracker && typeof tracker.setValue === 'function') tracker.setValue('');
      } catch (_) {}
      try {
        zipInput.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, data: zipcode, inputType: 'insertText' }));
      } catch (_) {
        zipInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      zipInput.dispatchEvent(new KeyboardEvent('keydown', { key: zipcode.slice(-1), bubbles: true }));
      zipInput.dispatchEvent(new KeyboardEvent('keyup', { key: zipcode.slice(-1), bubbles: true }));
    };

    typeZipAndOpenDropdown();

    const hasAnyVisibleZipOption = () => {
      const zipRect = zipInput.getBoundingClientRect();
      return Array.from(document.querySelectorAll('div, li, span, p, button, [role="option"]')).some(el => {
        if (el === zipInput || OC.isOwnHelperElement(el) || el.contains?.(zipInput)) return false;
        if (el.querySelector?.('input, textarea')) return false;
        const txt = normalizeThai(el.innerText || el.textContent || '');
        if (!txt || txt.length < 8 || txt.length > 200 || !txt.includes(zipcode) || !txt.includes(',')) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 80 && r.height >= 14 && r.height <= 95 && r.top >= zipRect.bottom - 10 && r.top <= zipRect.bottom + 420;
      });
    };

    let sawVisibleZipOptions = false;
    let visibleMismatchPolls = 0;

    for (let attempt = 0; attempt < 26; attempt++) {
      await delay(150);

      // ถ้าผ่านไป 3 หรือ 8 รอบแล้ว Dropdown ยังไม่เด้งขึ้นมา ให้คลิกเปิดช่องและยิง input ซ้ำอีกครั้ง
      if ((attempt === 3 || attempt === 8) && !hasAnyVisibleZipOption()) {
        typeZipAndOpenDropdown();
        await delay(180);
      }

      const allowDistrictFallback = attempt >= 10 || !subdistrict;
      const allowZipOnlyFallback = attempt >= 18 || (!subdistrict && !district && !province);
      const targetOption = findBestOption(allowDistrictFallback, allowZipOnlyFallback);
      if (targetOption) {
        const clickable =
          targetOption.closest?.('[role="option"], li, button, a, [class*="option"], [class*="item"]') ||
          targetOption;
        const primaryTarget = (clickable !== zipInput && !clickable.contains?.(zipInput)) ? clickable : targetOption;

        if (typeof primaryTarget.scrollIntoView === 'function') {
          primaryTarget.scrollIntoView({ behavior: 'instant', block: 'nearest' });
        }
        await delay(80);
        dispatchOptionClick(primaryTarget);
        await delay(260);

        const isStillOpen = () => Boolean(
          primaryTarget.isConnected &&
          primaryTarget.getBoundingClientRect().height > 0 &&
          hasAnyVisibleZipOption()
        );

        if (isStillOpen() && targetOption !== primaryTarget && targetOption.isConnected) {
          dispatchOptionClick(targetOption);
          await delay(220);
        }
        if (isStillOpen()) {
          const parentRow = primaryTarget.parentElement;
          if (parentRow && !OC.isOwnHelperElement(parentRow) && !parentRow.contains?.(zipInput)) {
            const pr = parentRow.getBoundingClientRect();
            if (pr.height >= 16 && pr.height <= 95) {
              dispatchOptionClick(parentRow);
              await delay(220);
            }
          }
        }
        if (isStillOpen()) {
          try {
            zipInput.focus();
            zipInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));
            await delay(80);
            zipInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
            await delay(220);
          } catch (_) {}
        }

        if (!isStillOpen()) {
          console.info('[OneClick Zip] selected:', normalizeThai(primaryTarget.innerText || targetOption.innerText || ''));
          return { matched: true, mismatch: false };
        }
      }

      if (attempt >= 3 && hasAnyVisibleZipOption()) {
        sawVisibleZipOptions = true;
        visibleMismatchPolls += 1;
        if (visibleMismatchPolls >= 5) break;
      }
    }

    console.warn('[OneClick Zip] failed to select option:', { zipcode, subdistrict, district, province, sawVisibleZipOptions });
    return { matched: false, mismatch: sawVisibleZipOptions };
  }

  async function fillTaxAddressField(label, value, taxAnchorEl, orderFormHeading, excludeElements = null) {
    const cleanVal = String(value || '').trim();
    if (!cleanVal) return null;

    const field = findInputByLabel(label, [], {
      afterElement: taxAnchorEl,
      beforeElement: orderFormHeading,
      includeSelect: true,
      excludeElements
    });
    if (!field) return null;

    const cleanStripped = stripThaiAdminPrefix(cleanVal);

    if (field.tagName === 'SELECT') {
      setSelectOptionValue(field, [], (options) => {
        const textOf = (o) => String(o.text || o.value || '').replace(/\s+/g, ' ').trim();
        return (
          options.find(o => textOf(o) === cleanVal || stripThaiAdminPrefix(textOf(o)) === cleanStripped) ||
          options.find(o => textOf(o).includes(cleanVal) || (cleanStripped && textOf(o).includes(cleanStripped))) ||
          null
        );
      });
      return field;
    }

    if (field.disabled || field.readOnly) return field;
    const currentVal = String(field.value || '').trim();
    if (
      currentVal === cleanVal ||
      (currentVal && cleanStripped && stripThaiAdminPrefix(currentVal) === cleanStripped)
    ) {
      return field;
    }

    setNativeInputValue(field, cleanVal, 'instant');
    await delay(140);
    await clickDropdownSuggestionNear(field, [cleanVal]);
    return field;
  }

  function findTaxSectionAnchor() {
    const taxLabels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (txt !== 'ขอใบกำกับภาษี') return false;
      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r)) return false;
      const hasNested = Array.from(el.children).some(ch => (ch.innerText || '').trim() === 'ขอใบกำกับภาษี');
      return !hasNested;
    });

    if (taxLabels.length === 0) return { taxLabel: null, taxCheckbox: null, taxAnchorEl: null };
    const taxLabel = taxLabels[0];
    const taxCheckbox = findAssociatedToggleInput(taxLabel, 'input[type="checkbox"]') ||
      taxLabel.parentElement?.parentElement?.querySelector('input[type="checkbox"]') ||
      null;
    return { taxLabel, taxCheckbox, taxAnchorEl: taxCheckbox || taxLabel };
  }

  function findOrderFormHeading(afterEl) {
    return Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, div, span, p')).find(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (txt !== 'ฟอร์มใบสั่งซื้อ') return false;
      const r = el.getBoundingClientRect();
      return isVisibleRect(r) && isAfterElement(afterEl, el);
    }) || null;
  }

  function findModalNoButton() {
    const modalSelectors =
      '.swal2-container button, [role="dialog"] button, [class*="modal"] button, ' +
      '.swal2-container [role="button"], [role="dialog"] [role="button"], [class*="modal"] [role="button"]';

    const matchVisibleNo = (selector) => Array.from(document.querySelectorAll(selector)).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || el.textContent || '').trim();
      if (txt !== 'ไม่ใช่') return false;
      return isVisibleRect(el.getBoundingClientRect());
    });

    const modalBtns = matchVisibleNo(modalSelectors);
    if (modalBtns.length > 0) return modalBtns[modalBtns.length - 1];

    const fallbackBtns = matchVisibleNo('button, [role="button"]');
    return fallbackBtns.length > 0 ? fallbackBtns[fallbackBtns.length - 1] : null;
  }

  async function fillTaxInvoiceSection(taxInvoice) {
    if (!OC.hasValidTaxInvoice(taxInvoice)) return null;

    let { taxLabel, taxCheckbox, taxAnchorEl } = findTaxSectionAnchor();
    if (!taxAnchorEl) {
      return { opened: false, streetFilled: false, warning: 'ไม่พบปุ่มขอใบกำกับภาษี' };
    }

    taxAnchorEl.scrollIntoView({ behavior: 'smooth', block: 'center' });

    const alreadyChecked = Boolean(taxCheckbox && taxCheckbox.checked);
    if (!alreadyChecked) {
      if (taxCheckbox) {
        triggerRealClick(taxCheckbox);
        await delay(120);
        if (!taxCheckbox.checked) {
          triggerRealClick(taxLabel);
        }
      } else {
        triggerRealClick(taxLabel);
      }

      for (let attempt = 0; attempt < 20; attempt++) {
        await delay(150);
        const noBtn = findModalNoButton();
        if (noBtn) {
          await delay(80);
          triggerRealClick(noBtn);
          break;
        }
        // หากฟอร์มใบกำกับภาษีเปิดขึ้นมาแล้วโดยไม่มี modal ให้หยุดรอทันที
        if (!taxAnchorEl.isConnected) {
          ({ taxLabel, taxCheckbox, taxAnchorEl } = findTaxSectionAnchor());
        }
        const headingCheck = taxAnchorEl ? findOrderFormHeading(taxAnchorEl) : null;
        if (
          taxAnchorEl &&
          (findInputByLabel('หมายเลขประจำตัวผู้เสียภาษี', [], { afterElement: taxAnchorEl, beforeElement: headingCheck }) ||
            findInputByLabel('เลขประจำตัวผู้เสียภาษี', [], { afterElement: taxAnchorEl, beforeElement: headingCheck }))
        ) {
          break;
        }
      }
    }

    const ensureTaxBounds = () => {
      if (!taxAnchorEl || !taxAnchorEl.isConnected) {
        ({ taxLabel, taxCheckbox, taxAnchorEl } = findTaxSectionAnchor());
      }
      const orderFormHeading = taxAnchorEl ? findOrderFormHeading(taxAnchorEl) : null;
      return { taxAnchorEl, orderFormHeading };
    };

    const queryTaxIdInput = (bounds) => (
      findInputByLabel('หมายเลขประจำตัวผู้เสียภาษี', [], {
        afterElement: bounds.taxAnchorEl,
        beforeElement: bounds.orderFormHeading
      }) ||
      findInputByLabel('เลขประจำตัวผู้เสียภาษี', [], {
        afterElement: bounds.taxAnchorEl,
        beforeElement: bounds.orderFormHeading
      })
    );

    let taxIdInput = null;
    let taxSectionOpened = false;
    for (let attempt = 0; attempt < 20; attempt++) {
      await delay(150);
      const bounds = ensureTaxBounds();
      if (!bounds.taxAnchorEl) break;

      taxIdInput = queryTaxIdInput(bounds);
      if (taxIdInput) {
        taxSectionOpened = true;
        break;
      }

      const hasTypeOption = Array.from(document.querySelectorAll('label, div, span, p')).some(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const txt = (el.innerText || '').trim();
        if (txt !== 'นิติบุคคล' && txt !== 'บุคคลธรรมดา') return false;
        return (
          isVisibleRect(el.getBoundingClientRect()) &&
          isAfterElement(bounds.taxAnchorEl, el) &&
          isBeforeElement(bounds.orderFormHeading, el)
        );
      });
      if (hasTypeOption) {
        taxSectionOpened = true;
        break;
      }
    }

    const boundsAfterOpen = ensureTaxBounds();
    if (!taxSectionOpened || !boundsAfterOpen.taxAnchorEl) {
      return { opened: false, streetFilled: false, warning: 'เปิดช่องกรอกใบกำกับภาษีไม่สำเร็จ' };
    }

    const desiredTypeText = taxInvoice.isCompany ? 'นิติบุคคล' : 'บุคคลธรรมดา';
    const typeLabel = Array.from(document.querySelectorAll('label, div, span, p')).find(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (txt !== desiredTypeText) return false;
      const hasNested = Array.from(el.children).some(ch => (ch.innerText || '').trim() === desiredTypeText);
      if (hasNested) return false;
      return (
        isVisibleRect(el.getBoundingClientRect()) &&
        isAfterElement(boundsAfterOpen.taxAnchorEl, el) &&
        isBeforeElement(boundsAfterOpen.orderFormHeading, el)
      );
    });
    if (typeLabel) {
      await selectRadioOrCheckbox(typeLabel, 'input[type="radio"]', 200);
    }

    const bounds = ensureTaxBounds();
    if (!bounds.taxAnchorEl) {
      return { opened: false, streetFilled: false, warning: 'เปิดช่องกรอกใบกำกับภาษีไม่สำเร็จ' };
    }

    const filledTaxInputs = new Set();

    if (taxInvoice.isCompany) {
      // รอให้ช่องของนิติบุคคล render หลังสลับ radio เป็น "นิติบุคคล"
      let companyInput = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const curBounds = ensureTaxBounds();
        companyInput =
          findInputByLabel('ชื่อบริษัท', [], { afterElement: curBounds.taxAnchorEl, beforeElement: curBounds.orderFormHeading }) ||
          findInputByLabel('ชื่อนิติบุคคล', [], { afterElement: curBounds.taxAnchorEl, beforeElement: curBounds.orderFormHeading }) ||
          findInputByLabel('ชื่อสถานประกอบการ', [], { afterElement: curBounds.taxAnchorEl, beforeElement: curBounds.orderFormHeading }) ||
          findInputByLabel('ชื่อ', ['นามสกุล', 'ชื่อผู้ติดต่อ', 'ชื่อสาขา'], {
            afterElement: curBounds.taxAnchorEl,
            beforeElement: curBounds.orderFormHeading
          });
        if (companyInput) break;
        await delay(100);
      }
      if (companyInput) {
        filledTaxInputs.add(companyInput);
        if (taxInvoice.companyName || taxInvoice.fullName) {
          setNativeInputValue(companyInput, taxInvoice.companyName || taxInvoice.fullName, 'instant');
        }
      }

      // เลือก สำนักงานใหญ่ / สาขา (กรณีหน้าฟอร์มมี radio หรือ checkbox ประเภทสาขา)
      const curBounds = ensureTaxBounds();
      const desiredBranchRadioText = taxInvoice.isHeadOffice === false ? 'สาขา' : 'สำนักงานใหญ่';
      const branchTypeLabel = Array.from(document.querySelectorAll('label, div, span, p')).find(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const txt = (el.innerText || '').trim();
        if (txt !== desiredBranchRadioText) return false;
        const hasNested = Array.from(el.children).some(ch => (ch.innerText || '').trim() === desiredBranchRadioText);
        if (hasNested) return false;
        return (
          isVisibleRect(el.getBoundingClientRect()) &&
          isAfterElement(curBounds.taxAnchorEl, el) &&
          isBeforeElement(curBounds.orderFormHeading, el)
        );
      });

      let usedBranchToggle = false;
      if (branchTypeLabel) {
        const toggleEl = findAssociatedToggleInput(branchTypeLabel, 'input[type="radio"], input[type="checkbox"]');
        usedBranchToggle = Boolean(toggleEl);
        await selectRadioOrCheckbox(branchTypeLabel, 'input[type="radio"], input[type="checkbox"]', 150);
      }

      // กรอกช่อง "สำนักงานใหญ่ / สาขา" หรือ รหัสสาขา / ประเภทสาขา โดยไม่ clobber ช่องที่กรอกไปแล้ว
      const branchBounds = ensureTaxBounds();
      const branchOpts = {
        afterElement: branchBounds.taxAnchorEl,
        beforeElement: branchBounds.orderFormHeading,
        includeSelect: true,
        excludeElements: filledTaxInputs
      };

      let branchInput =
        findInputByLabel('สำนักงานใหญ่ / สาขา', [], { ...branchOpts, placeholderIncludes: 'สำนักงานใหญ่' }) ||
        findInputByLabel('สำนักงานใหญ่/สาขา', [], branchOpts) ||
        findInputByLabel('ประเภทสาขา', [], branchOpts);

      let isBranchCodeOnlyField = false;
      if (!branchInput && taxInvoice.isHeadOffice === false) {
        branchInput = findInputByLabel('รหัสสาขา', [], branchOpts);
        if (branchInput) isBranchCodeOnlyField = true;
      }

      if (!branchInput && !usedBranchToggle) {
        branchInput =
          findInputByLabel('สำนักงานใหญ่', [], branchOpts) ||
          findInputByLabel('สาขา', ['ประเภทสาขา'], { ...branchOpts, placeholderIncludes: 'สาขา' });
      }

      if (branchInput && !branchInput.disabled && !branchInput.readOnly) {
        filledTaxInputs.add(branchInput);

        let branchValue = '';
        const branchTypeLabelVal = taxInvoice.isHeadOffice
          ? 'สำนักงานใหญ่'
          : (taxInvoice.branchType || 'สาขา');

        if (isBranchCodeOnlyField) {
          branchValue = taxInvoice.branchCode || '';
        } else if (taxInvoice.isHeadOffice) {
          branchValue = 'สำนักงานใหญ่';
        } else if (taxInvoice.branchType && taxInvoice.branchCode && !taxInvoice.branchType.includes(taxInvoice.branchCode)) {
          branchValue = `${taxInvoice.branchType} ${taxInvoice.branchCode}`;
        } else {
          branchValue = taxInvoice.branchType || taxInvoice.branchCode || (taxInvoice.isHeadOffice === false ? 'สาขา' : 'สำนักงานใหญ่');
        }

        if (branchInput.tagName === 'SELECT') {
          setSelectOptionValue(branchInput, [
            branchValue,
            branchTypeLabelVal,
            taxInvoice.branchCode,
            taxInvoice.isHeadOffice ? 'สำนักงานใหญ่' : 'สาขา'
          ]);
        } else if (branchValue) {
          setNativeInputValue(branchInput, branchValue, 'instant');
        }
      }
    } else {
      const curBounds = ensureTaxBounds();
      const taxFirstName = findInputByLabel('ชื่อ', ['นามสกุล', 'ชื่อผู้ติดต่อ'], {
        afterElement: curBounds.taxAnchorEl,
        beforeElement: curBounds.orderFormHeading
      });
      if (taxFirstName) {
        filledTaxInputs.add(taxFirstName);
        if (taxInvoice.firstName) {
          setNativeInputValue(taxFirstName, taxInvoice.firstName, 'instant');
        }
      }
      const taxLastName = findInputByLabel('นามสกุล', [], {
        afterElement: curBounds.taxAnchorEl,
        beforeElement: curBounds.orderFormHeading,
        excludeElements: filledTaxInputs
      });
      if (taxLastName) {
        filledTaxInputs.add(taxLastName);
        if (taxInvoice.lastName) {
          setNativeInputValue(taxLastName, taxInvoice.lastName, 'instant');
        }
      }
    }

    // Re-query taxIdInput หาก React unmount DOM เดิมหลังสลับ radio บุคคลธรรมดา <-> นิติบุคคล
    const postTypeBounds = ensureTaxBounds();
    if (!taxIdInput || !taxIdInput.isConnected) {
      taxIdInput = queryTaxIdInput(postTypeBounds);
    }
    if (taxIdInput) {
      filledTaxInputs.add(taxIdInput);
      if (taxInvoice.taxId) {
        setNativeInputValue(taxIdInput, taxInvoice.taxId, 'instant');
      }
    }

    const validPhone = OC.extractValid10DigitPhone(taxInvoice.phone, taxInvoice.taxId);
    const taxPhoneInput = findInputByLabel('หมายเลขโทรศัพท์', [], {
      afterElement: postTypeBounds.taxAnchorEl,
      beforeElement: postTypeBounds.orderFormHeading,
      excludeElements: filledTaxInputs
    });
    if (taxPhoneInput) {
      filledTaxInputs.add(taxPhoneInput);
      if (validPhone) {
        setNativeInputValue(taxPhoneInput, validPhone, 'instant');
      }
    }

    const taxEmailInput = findInputByLabel('อีเมล', [], {
      afterElement: postTypeBounds.taxAnchorEl,
      beforeElement: postTypeBounds.orderFormHeading,
      placeholderIncludes: 'อีเมล',
      excludeElements: filledTaxInputs
    });
    if (taxEmailInput) filledTaxInputs.add(taxEmailInput);

    const zipInput = findInputByLabel('รหัสไปรษณีย์', [], {
      afterElement: postTypeBounds.taxAnchorEl,
      beforeElement: postTypeBounds.orderFormHeading,
      includeSelect: true,
      placeholderIncludes: 'รหัสไปรษณีย์',
      excludeElements: filledTaxInputs
    });
    if (zipInput) filledTaxInputs.add(zipInput);

    const findTaxAddressField = () => {
      const curBounds = ensureTaxBounds();
      if (!curBounds.taxAnchorEl) return null;

      const isUsableTaxAddressInput = (inp) => {
        if (!inp || OC.isOwnHelperElement(inp) || inp.disabled || inp.readOnly) return false;
        if (filledTaxInputs.has(inp)) return false;
        const r = inp.getBoundingClientRect();
        if (!isVisibleRect(r)) return false;
        if (!isAfterElement(curBounds.taxAnchorEl, inp)) return false;
        if (!isBeforeElement(curBounds.orderFormHeading, inp)) return false;
        return true;
      };

      const allInputs = Array.from(
        document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea')
      ).filter(isUsableTaxAddressInput);

      const byLabel = findInputByLabel('ที่อยู่', ['ที่อยู่จัดส่ง', 'ที่อยู่ในการจัดส่ง', 'ที่อยู่ใบกำกับ'], {
        afterElement: curBounds.taxAnchorEl,
        beforeElement: curBounds.orderFormHeading,
        excludeElements: filledTaxInputs
      });
      if (isUsableTaxAddressInput(byLabel)) return byLabel;

      const exactPh = allInputs.find(inp => {
        const ph = (inp.getAttribute('placeholder') || inp.placeholder || '').replace(/\s+/g, ' ').trim();
        return /^enter\s*ที่อยู่$/i.test(ph) || ph === 'ที่อยู่';
      });
      if (exactPh) return exactPh;

      const partialPh = allInputs.find(inp => {
        const ph = (inp.getAttribute('placeholder') || inp.placeholder || '').replace(/\s+/g, ' ').trim();
        return ph.includes('ที่อยู่') && !ph.includes('จัดส่ง');
      });
      if (partialPh) return partialPh;

      const emailRect = taxEmailInput && taxEmailInput.isConnected ? taxEmailInput.getBoundingClientRect() : null;
      const zipRect = zipInput && zipInput.isConnected ? zipInput.getBoundingClientRect() : null;
      if (emailRect && emailRect.width > 0) {
        const leftOfEmail = allInputs.find(inp => {
          const r = inp.getBoundingClientRect();
          return Math.abs(r.top - emailRect.top) < 40 && r.left < emailRect.left - 30;
        });
        if (leftOfEmail) return leftOfEmail;
      }
      if (zipRect && zipRect.width > 0) {
        const aboveZip = allInputs
          .filter(inp => {
            const r = inp.getBoundingClientRect();
            return Math.abs(r.left - zipRect.left) < 40 && zipRect.top - r.bottom >= 0 && zipRect.top - r.bottom < 120;
          })
          .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
        if (aboveZip.length > 0) return aboveZip[0];
      }

      const byAttr = allInputs.find(inp => {
        const meta = `${inp.name || ''} ${inp.id || ''} ${inp.getAttribute('aria-label') || ''}`.toLowerCase();
        return (
          (meta.includes('address') || meta.includes('ที่อยู่')) &&
          !/(zip|postal|province|district|subdistrict|amphoe|tambon|email|phone|tel)/.test(meta)
        );
      });
      if (byAttr) return byAttr;

      return null;
    };

    const streetVal =
      String(taxInvoice.street || '').trim() ||
      OC.parseThaiTaxAddress(taxInvoice.rawAddress).street ||
      String(taxInvoice.rawAddress || '').trim();

    const applyTaxStreetAddress = (force = false) => {
      if (!streetVal) return false;
      const addrInput = findTaxAddressField();
      if (!addrInput) return false;
      if (!force && String(addrInput.value || '').trim() === streetVal) return true;
      setNativeInputValue(addrInput, streetVal, 'instant');
      return true;
    };

    applyTaxStreetAddress(true);

    if (taxEmailInput && taxInvoice.email) {
      setNativeInputValue(taxEmailInput, taxInvoice.email, 'instant');
    }

    let zipWarning = '';
    if (zipInput && taxInvoice.zipcode) {
      const zipRes = await selectZipcodeDropdownOption(zipInput, taxInvoice);
      const zipMatched = typeof zipRes === 'object' ? Boolean(zipRes?.matched) : Boolean(zipRes);
      if (!zipMatched) {
        const areaText = [
          taxInvoice.subdistrict ? `ต.${taxInvoice.subdistrict}` : '',
          taxInvoice.district ? `อ.${taxInvoice.district}` : ''
        ].filter(Boolean).join(' ');
        zipWarning = (zipRes?.mismatch && areaText)
          ? `ปณ. VAT ${taxInvoice.zipcode} ไม่ตรงกับ ${areaText} (เช็กที่อยู่ลูกค้า)`
          : `เช็ก ปณ. VAT (${taxInvoice.zipcode})`;
      }
    }

    const addrBounds = ensureTaxBounds();
    if (addrBounds.taxAnchorEl) {
      const provField = await fillTaxAddressField('จังหวัด', taxInvoice.province, addrBounds.taxAnchorEl, addrBounds.orderFormHeading, filledTaxInputs);
      if (provField) filledTaxInputs.add(provField);
      const distField = await fillTaxAddressField('เขต/อำเภอ', taxInvoice.district, addrBounds.taxAnchorEl, addrBounds.orderFormHeading, filledTaxInputs);
      if (distField) filledTaxInputs.add(distField);
      const subField = await fillTaxAddressField('แขวง/ตำบล', taxInvoice.subdistrict, addrBounds.taxAnchorEl, addrBounds.orderFormHeading, filledTaxInputs);
      if (subField) filledTaxInputs.add(subField);
    }

    for (const waitMs of [150, 300]) {
      await delay(waitMs);
      const currentAddrInput = findTaxAddressField();
      if (!currentAddrInput || String(currentAddrInput.value || '').trim() !== streetVal) {
        applyTaxStreetAddress(true);
      }
    }

    const finalAddrInput = findTaxAddressField();
    console.info('[OneClick Tax]', {
      street: streetVal,
      rawAddress: taxInvoice.rawAddress,
      zipcode: taxInvoice.zipcode,
      subdistrict: taxInvoice.subdistrict,
      district: taxInvoice.district,
      province: taxInvoice.province,
      addressInputFound: Boolean(finalAddrInput),
      addressInputValue: finalAddrInput?.value || ''
    });

    return {
      opened: true,
      warning: zipWarning,
      ensureStreet: () => applyTaxStreetAddress(false),
      streetFilled: Boolean(finalAddrInput && String(finalAddrInput.value || '').trim())
    };
  }

  async function selectOrderChannel(channelName = 'Shopee') {
    const targetChannel = (channelName || 'Shopee').trim();
    const targetLower = targetChannel.toLowerCase();

    const matchesChannelLabel = (txt) => (
      txt === 'ช่องทางที่สั่งซื้อ' ||
      txt.startsWith('ช่องทางที่สั่งซื้อ*') ||
      txt.startsWith('ช่องทางที่สั่งซื้อ ') ||
      txt.startsWith('ช่องทางที่สั่งซื้อ\n') ||
      txt.startsWith('ช่องทางที่สั่งซื้อ:') ||
      txt.startsWith('ช่องทางที่สั่งซื้อ：')
    );

    const channelLabel = Array.from(document.querySelectorAll('label, div, span, p')).find(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 50 || !matchesChannelLabel(txt)) return false;
      if (!isVisibleRect(el.getBoundingClientRect())) return false;
      const hasNested = Array.from(el.children).some(ch => {
        const ct = (ch.innerText || '').trim();
        return ct && matchesChannelLabel(ct) && isVisibleRect(ch.getBoundingClientRect());
      });
      return !hasNested;
    });

    let triggerEl = null;

    if (channelLabel) {
      const baseEl = channelLabel.tagName === 'DIV' ? channelLabel.parentElement : channelLabel;
      const container =
        (baseEl && baseEl.closest('div[class*="col"], div[class*="form"], div[class*="field"], div')) ||
        channelLabel.parentElement;
      if (container) {
        triggerEl =
          container.querySelector('select, [role="combobox"], [role="button"], [class*="select"], [class*="dropdown"], button') ||
          Array.from(container.querySelectorAll('div, span')).find(el => {
            if (OC.isOwnHelperElement(el) || el === channelLabel || el.contains(channelLabel)) return false;
            const txt = (el.innerText || '').trim();
            const r = el.getBoundingClientRect();
            return (
              r.width > 80 &&
              r.height > 20 &&
              r.height < 65 &&
              (txt.includes('เลือกช่องทางที่สั่งซื้อ') || txt.toLowerCase() === targetLower)
            );
          });
      }
    }

    if (!triggerEl) {
      const phEl = Array.from(document.querySelectorAll('div, span, p, button, select')).find(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const txt = (el.innerText || el.value || '').trim();
        if (!txt || txt.length > 60 || !txt.includes('เลือกช่องทางที่สั่งซื้อ')) return false;
        const r = el.getBoundingClientRect();
        return r.width > 80 && r.height > 20 && r.height < 65;
      });
      if (phEl) {
        triggerEl =
          phEl.tagName === 'SELECT'
            ? phEl
            : phEl.closest('[role="combobox"], [class*="select"], [class*="dropdown"]') || phEl;
      }
    }

    if (!triggerEl) return false;

    if (triggerEl.tagName === 'SELECT') {
      return setSelectOptionValue(triggerEl, [targetChannel]);
    }

    // ถ้าช่องทางที่เลือกอยู่ตรงกับ targetChannel แล้ว ไม่ต้องคลิกเปิดซ้ำ
    const currentText = (triggerEl.innerText || triggerEl.value || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (currentText === targetLower) {
      return true;
    }

    triggerEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    triggerRealClick(triggerEl);

    const popupOptionSelectors =
      '[role="option"], [role="listbox"] li, [role="menu"] li, ' +
      '[class*="option"], [class*="menu"] [class*="item"], [class*="menu"] div, ' +
      '[class*="dropdown"] li, [class*="dropdown"] div, ' +
      '[class*="popover"] li, [class*="popover"] div, ' +
      '[class*="list"] li, [class*="list"] div, li';

    for (let attempt = 0; attempt < 10; attempt++) {
      await delay(150);
      const trigRect = triggerEl.getBoundingClientRect();

      const filterOption = (el, requireNearTrigger) => {
        if (OC.isOwnHelperElement(el)) return false;
        if (el === triggerEl || triggerEl.contains(el) || (el.contains && el.contains(triggerEl))) return false;
        const txt = (el.innerText || '').trim();
        if (txt.toLowerCase() !== targetLower) return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 30 || r.height <= 15 || r.height >= 80) return false;
        if (requireNearTrigger) {
          if (Math.abs(r.left - trigRect.left) > 350) return false;
          if (r.top < trigRect.top - 50 || r.top > trigRect.bottom + 450) return false;
        }
        const hasMatchingChild = Array.from(el.children).some(
          child => (child.innerText || '').trim().toLowerCase() === targetLower && child.getBoundingClientRect().height > 0
        );
        return !hasMatchingChild;
      };

      let options = Array.from(document.querySelectorAll(popupOptionSelectors)).filter(el => filterOption(el, false));
      if (options.length === 0) {
        options = Array.from(document.querySelectorAll('div, span')).filter(el => filterOption(el, true));
      }

      if (options.length > 0) {
        options.sort((a, b) =>
          Math.abs(a.getBoundingClientRect().top - trigRect.bottom) -
          Math.abs(b.getBoundingClientRect().top - trigRect.bottom)
        );
        const target = options[0];
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        await delay(100);
        triggerRealClick(target);
        return true;
      }
    }

    return false;
  }

  function fillOrderQuantity(quantity) {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 1) return true;

    const qtyInput =
      findInputByLabel('จำนวนชุด') ||
      findInputByLabel('จำนวนชุด (เฉพาะเครื่อง)');
    if (qtyInput && !qtyInput.disabled && !qtyInput.readOnly) {
      if (String(qtyInput.value || '').trim() === String(qty)) return true;
      setNativeInputValue(qtyInput, String(qty), 'instant');
      return true;
    }
    return false;
  }

  async function fillOrderQuantityWithWait(quantity, maxWaitMs = 500) {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 1) return true;

    const startedAt = Date.now();
    while (Date.now() - startedAt <= maxWaitMs) {
      if (fillOrderQuantity(qty)) return true;
      await delay(100);
    }
    return false;
  }

  async function selectQuickAssembleOption() {
    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (txt !== 'ประกอบด่วน') return false;
      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r) || r.width >= window.innerWidth * 0.6) return false;
      const hasNested = Array.from(el.children).some(ch => (ch.innerText || '').trim() === 'ประกอบด่วน');
      return !hasNested;
    });

    if (labels.length === 0) return false;

    const targetLabel = labels[labels.length - 1];
    targetLabel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return selectRadioOrCheckbox(targetLabel, 'input[type="radio"]', 80);
  }

  function formatIncomeForInput(inp, cleanIncome) {
    if (!inp) return cleanIncome;
    return inp.type === 'number' ? cleanIncome.replace(/[฿,\s]/g, '') : cleanIncome;
  }

  function normalizeNumericCompare(val) {
    return String(val ?? '').replace(/[฿,\s]/g, '').replace(/\.00$/, '').trim();
  }

  function findWritableInputForPriceLabel(labelEl, inputSelector, isWritablePriceInput, excludeInputs = new Set()) {
    if (!labelEl) return null;
    const isAllowed = (inp) => Boolean(inp && !excludeInputs.has(inp) && isWritablePriceInput(inp));

    if (labelEl.tagName === 'LABEL' && labelEl.htmlFor) {
      const byFor = document.getElementById(labelEl.htmlFor);
      if (isAllowed(byFor)) return byFor;
    }

    const labelRect = labelEl.getBoundingClientRect();

    // ไล่ขึ้นสูงสุด 3 ชั้นเพื่อรองรับกรณี label มีไอคอน ⓘ ห่ออยู่ใน <div class="flex"> แยกกับ <input>
    let cur = labelEl;
    for (let depth = 0; depth < 4 && cur && cur !== document.body; depth++) {
      let sib = cur.nextElementSibling;
      while (sib) {
        if (sib.matches && sib.matches(inputSelector) && isAllowed(sib)) {
          return sib;
        }
        const nestedSibInputs = sib.querySelectorAll
          ? Array.from(sib.querySelectorAll(inputSelector)).filter(isAllowed)
          : [];
        if (nestedSibInputs.length === 1) {
          return nestedSibInputs[0];
        }
        if (nestedSibInputs.length > 1) {
          const directBelow = nestedSibInputs.find(inp => {
            const r = inp.getBoundingClientRect();
            return r.top >= labelRect.bottom - 8 && r.top - labelRect.bottom < 90 && Math.abs(r.left - labelRect.left) < 140;
          });
          if (directBelow) return directBelow;
        }
        // ขยับดู sibling ถัดไปเฉพาะกรณี sibling ปัจจุบันเป็นไอคอน/tooltip เล็กๆ ไม่มี input
        const sr = sib.getBoundingClientRect ? sib.getBoundingClientRect() : null;
        if (sr && sr.width < 40 && sr.height < 40 && nestedSibInputs.length === 0) {
          sib = sib.nextElementSibling;
          continue;
        }
        break;
      }

      const parent = cur.parentElement;
      if (!parent || parent === document.body) break;
      const parentInputs = Array.from(parent.querySelectorAll(inputSelector)).filter(isAllowed);
      if (parentInputs.length === 1) {
        const ir = parentInputs[0].getBoundingClientRect();
        // กันไม่ให้ข้ามคอลัมน์ไปจับช่องอื่น (เช่น เก็บปลายทาง) เมื่อปีนขึ้นชั้นสูงกว่า 1
        if (depth <= 1 || (ir.top >= labelRect.top - 10 && ir.top - labelRect.bottom < 100 && Math.abs(ir.left - labelRect.left) < 140)) {
          return parentInputs[0];
        }
      }
      if (parentInputs.length > 1) {
        // เลือก input ที่อยู่ใต้ label โดยตรงในคอลัมน์เดียวกัน (ไม่ไปหยิบช่อง จ่ายมัดจำ/เก็บปลายทาง ที่อยู่แถวถัดไป)
        const belowCandidates = parentInputs
          .filter(inp => {
            const r = inp.getBoundingClientRect();
            return r.top >= labelRect.bottom - 8 && r.top - labelRect.bottom < 90 && Math.abs(r.left - labelRect.left) < 140;
          })
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        if (belowCandidates.length > 0) return belowCandidates[0];
      }

      cur = parent;
    }

    return null;
  }

  function syncRightSidePrices(incomeStr) {
    const cleanIncome = (incomeStr || '').trim();
    if (!cleanIncome) return false;

    const inputSelector = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])';
    const isWritablePriceInput = (inp) => (
      Boolean(
        inp &&
        !OC.isOwnHelperElement(inp) &&
        !inp.disabled &&
        !inp.readOnly &&
        inp.matches(inputSelector) &&
        isVisibleRect(inp.getBoundingClientRect())
      )
    );

    const rightSummaryLabels = ['ราคารวมทั้งหมด', 'จ่ายมัดจำ', 'ยอดมัดจำ', 'ราคารวม'];
    let updatedAny = false;
    const seenInputs = new Set();

    for (const labelText of rightSummaryLabels) {
      const candidates = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const txt = (el.innerText || '').trim();
        if (!txt || txt.length > 60) return false;
        if (labelText === 'ราคารวม' && txt.startsWith('ราคารวมทั้งหมด')) return false;
        if (txt !== labelText && !txt.startsWith(labelText)) return false;
        const r = el.getBoundingClientRect();
        if (!isVisibleRect(r) || r.left <= window.innerWidth * 0.4) return false;
        const hasNested = Array.from(el.children).some(ch => {
          const ct = (ch.innerText || '').trim();
          return ct && (ct === labelText || ct.startsWith(labelText)) && isVisibleRect(ch.getBoundingClientRect());
        });
        return !hasNested;
      });

      for (const lbl of candidates) {
        const inp = findWritableInputForPriceLabel(lbl, inputSelector, isWritablePriceInput);
        if (inp && !seenInputs.has(inp)) {
          seenInputs.add(inp);
          const targetVal = formatIncomeForInput(inp, cleanIncome);
          if (normalizeNumericCompare(inp.value) !== normalizeNumericCompare(targetVal)) {
            setNativeInputValue(inp, targetVal, 'instant');
            inp.dispatchEvent(new Event('blur', { bubbles: true }));
          }
          updatedAny = true;
        }
      }
    }

    return updatedAny;
  }

  async function fillOrderPrices(incomeStr) {
    const cleanIncome = (incomeStr || '').trim();
    if (!cleanIncome) return { totalFilled: false, depositFilled: false };

    const inputSelector = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])';

    const isWritablePriceInput = (inp) => (
      Boolean(
        inp &&
        !OC.isOwnHelperElement(inp) &&
        !inp.disabled &&
        !inp.readOnly &&
        inp.matches(inputSelector) &&
        isVisibleRect(inp.getBoundingClientRect())
      )
    );

    const findPriceInput = (keyword, excludeInputs = new Set()) => {
      const els = Array.from(document.querySelectorAll('label, div, span, p'));
      for (const el of els) {
        if (OC.isOwnHelperElement(el)) continue;
        const txt = (el.innerText || '').trim();
        if (!txt || txt.length > 60 || !txt.includes(keyword)) continue;
        if (!isVisibleRect(el.getBoundingClientRect())) continue;

        const hasNested = Array.from(el.children).some(ch => {
          const ct = (ch.innerText || '').trim();
          return ct && ct.includes(keyword) && isVisibleRect(ch.getBoundingClientRect());
        });
        if (hasNested) continue;

        const found = findWritableInputForPriceLabel(el, inputSelector, isWritablePriceInput, excludeInputs);
        if (found) return found;
      }
      return null;
    };

    // Fallback ตำแหน่งหน้าจอ: ช่อง "ราคารวมทั้งหมด" อยู่เหนือช่อง "จ่ายมัดจำ" โดยตรงในคอลัมน์เดียวกัน
    const findTotalInputAboveDeposit = (depositInp) => {
      if (!depositInp) return null;
      const depRect = depositInp.getBoundingClientRect();
      if (!isVisibleRect(depRect)) return null;
      const candidates = Array.from(document.querySelectorAll(inputSelector)).filter(inp => {
        if (inp === depositInp || !isWritablePriceInput(inp)) return false;
        const r = inp.getBoundingClientRect();
        const vertGap = depRect.top - r.bottom;
        return Math.abs(r.left - depRect.left) < 40 && vertGap > 0 && vertGap < 120;
      });
      candidates.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
      return candidates[0] || null;
    };

    const applyValue = (inp, force = false) => {
      if (!isWritablePriceInput(inp)) return false;
      const targetVal = formatIncomeForInput(inp, cleanIncome);
      if (!force && normalizeNumericCompare(inp.value) === normalizeNumericCompare(targetVal)) {
        return true;
      }
      setNativeInputValue(inp, targetVal, 'instant');
      inp.dispatchEvent(new Event('blur', { bubbles: true }));
      return true;
    };

    const resolvePair = (prevTotal = null, prevDeposit = null) => {
      const depositInp = findPriceInput('จ่ายมัดจำ') || (prevDeposit?.isConnected ? prevDeposit : null);
      const exclude = new Set(depositInp ? [depositInp] : []);
      const totalInp =
        findPriceInput('ราคารวมทั้งหมด', exclude) ||
        findTotalInputAboveDeposit(depositInp) ||
        (prevTotal?.isConnected && prevTotal !== depositInp ? prevTotal : null);
      return { totalInp, depositInp };
    };

    let { totalInp, depositInp } = resolvePair();
    let totalFilled = applyValue(totalInp, true);
    let depositFilled = applyValue(depositInp, true);
    syncRightSidePrices(cleanIncome);

    // ตรวจซ้ำหลายจังหวะ (400ms / 900ms / 1500ms) กันกรณี API โหลดราคาคอมเซตเสร็จช้าแล้วรีเซ็ต "ราคารวมทั้งหมด" กลับเป็นราคาปกติ
    for (const waitMs of [400, 500, 600]) {
      await delay(waitMs);
      const resolved = resolvePair(totalInp, depositInp);
      totalInp = resolved.totalInp;
      depositInp = resolved.depositInp;

      const totalMismatch = totalInp && normalizeNumericCompare(totalInp.value) !== normalizeNumericCompare(cleanIncome);
      const depositMismatch = depositInp && normalizeNumericCompare(depositInp.value) !== normalizeNumericCompare(cleanIncome);

      if (totalMismatch || !totalFilled) {
        totalFilled = applyValue(totalInp, true) || totalFilled;
      }
      if (depositMismatch || !depositFilled) {
        depositFilled = applyValue(depositInp, true) || depositFilled;
      }
      if (totalMismatch || depositMismatch) {
        syncRightSidePrices(cleanIncome);
      }
    }

    const finalTotalOk = Boolean(totalInp && normalizeNumericCompare(totalInp.value) === normalizeNumericCompare(cleanIncome));
    const finalDepositOk = Boolean(depositInp && normalizeNumericCompare(depositInp.value) === normalizeNumericCompare(cleanIncome));

    return {
      totalFilled: finalTotalOk || totalFilled,
      depositFilled: finalDepositOk || depositFilled
    };
  }

  async function fillProComsetSearchSelect(setName) {
    const cleanSetName = (setName || '').trim();
    if (!cleanSetName) return false;
    const cleanSetLower = cleanSetName.toLowerCase();

    const allInputs = Array.from(document.querySelectorAll('input, textarea, [contenteditable="true"]'));
    let searchBox = allInputs.find(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const ph = (el.getAttribute('placeholder') || el.placeholder || '').trim();
      return ph.includes('ค้นหาโปรคอมเซต') && isVisibleRect(el.getBoundingClientRect());
    });

    if (!searchBox) {
      const phTextEl = Array.from(document.querySelectorAll('div, span, p, button, input')).find(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const txt = (el.innerText || el.value || el.placeholder || '').trim();
        if (!txt || txt.length > 60 || !txt.includes('ค้นหาโปรคอมเซต')) return false;
        if (!isVisibleRect(el.getBoundingClientRect())) return false;
        const hasNested = Array.from(el.children).some(ch => {
          const ct = (ch.innerText || '').trim();
          return ct && ct.includes('ค้นหาโปรคอมเซต') && isVisibleRect(ch.getBoundingClientRect());
        });
        return !hasNested;
      });
      if (phTextEl) {
        if (phTextEl.tagName === 'INPUT' || phTextEl.tagName === 'TEXTAREA') {
          searchBox = phTextEl;
        } else {
          const comboContainer =
            phTextEl.closest('[role="combobox"], [class*="select"], [class*="search"], [class*="autocomplete"], [class*="input"], [class*="field"]') ||
            phTextEl.parentElement;
          searchBox =
            (comboContainer && comboContainer.querySelector('input:not([type="hidden"]), textarea')) ||
            phTextEl;
        }
      }
    }

    if (!searchBox) return false;

    searchBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
    triggerRealClick(searchBox);
    if (typeof searchBox.focus === 'function') searchBox.focus();

    await delay(300);

    const activeInput =
      (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')
        ? document.activeElement
        : null) ||
      (searchBox.tagName === 'INPUT' || searchBox.tagName === 'TEXTAREA'
        ? searchBox
        : searchBox.querySelector('input:not([type="hidden"]), textarea'));

    if (activeInput) {
      activeInput.focus();
      setNativeInputValue(activeInput, cleanSetName, 'instant');
    }

    let matchedOption = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      await delay(200);

      const candidates = Array.from(document.querySelectorAll(
        '[role="option"], li, [class*="option"], [class*="result"], [class*="item"], [class*="menu"] div, [class*="dropdown"] div, [class*="popover"] div, [class*="list"] div'
      )).filter(el => {
        if (el === activeInput || el === searchBox || OC.isOwnHelperElement(el)) return false;
        if (activeInput && el.contains && el.contains(activeInput)) return false;
        if (searchBox && searchBox.contains && searchBox.contains(el)) return false;
        const txt = (el.innerText || '').trim();
        if (!txt || txt.length >= 300 || !txt.toLowerCase().includes(cleanSetLower)) return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 15 || r.height >= 140) return false;
        const hasNestedMatch = Array.from(el.children).some(child =>
          (child.innerText || '').toLowerCase().includes(cleanSetLower) && child.getBoundingClientRect().height > 0
        );
        return !hasNestedMatch;
      });

      if (candidates.length > 0) {
        const boxRect = (activeInput || searchBox).getBoundingClientRect();
        candidates.sort((a, b) => {
          const distA = Math.abs(a.getBoundingClientRect().top - boxRect.bottom);
          const distB = Math.abs(b.getBoundingClientRect().top - boxRect.bottom);
          return distA - distB;
        });
        matchedOption = candidates[0];
        break;
      }
    }

    if (matchedOption) {
      matchedOption.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      await delay(100);
      triggerRealClick(matchedOption);
      return true;
    }

    return false;
  }

  function normalizeSpecText(str) {
    return String(str || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function findComponentSlotRow(categoryName) {
    const targetUpper = normalizeSpecText(categoryName).toUpperCase();
    if (!targetUpper) return null;

    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el) || el.closest('button')) return false;
      const txt = normalizeSpecText(el.innerText || '').toUpperCase();
      if (txt !== targetUpper) return false;
      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r)) return false;
      const hasNested = Array.from(el.children || []).some(
        ch => normalizeSpecText(ch.innerText || '').toUpperCase() === targetUpper && isVisibleRect(ch.getBoundingClientRect())
      );
      return !hasNested;
    });

    for (const lbl of labels) {
      let cur = lbl.parentElement;
      for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 320 && r.height >= 40 && r.height <= 600) {
          const upgradeBtns = Array.from(cur.querySelectorAll('button')).filter(b => {
            const bt = normalizeSpecText(b.innerText || '');
            return (bt.includes('อัพเกรด') || bt.includes('อัปเกรด')) && isVisibleRect(b.getBoundingClientRect());
          });
          if (upgradeBtns.length === 1) {
            const btnRect = upgradeBtns[0].getBoundingClientRect();
            const originalCandidates = Array.from(
              cur.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, [role="combobox"]')
            ).filter(inp => {
              if (OC.isOwnHelperElement(inp)) return false;
              const ir = inp.getBoundingClientRect();
              if (ir.width < 120 || ir.height < 20) return false;
              const ph = normalizeSpecText(inp.getAttribute('placeholder') || inp.placeholder || '');
              if (ph.includes('อัพเกรด') || ph.includes('อัปเกรด')) return false;
              return Math.abs(ir.top - btnRect.top) <= 36;
            });
            originalCandidates.sort((a, b) => Math.abs(a.getBoundingClientRect().top - btnRect.top) - Math.abs(b.getBoundingClientRect().top - btnRect.top));
            return {
              labelEl: lbl,
              rowEl: cur,
              upgradeBtn: upgradeBtns[0],
              originalInput: originalCandidates[0] || null
            };
          }
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function findUpgradeInputsForCategory(categoryName, slotInfo) {
    const targetNorm = normalizeSpecText(categoryName);
    const originalInput = slotInfo && slotInfo.originalInput ? slotInfo.originalInput : null;
    const slotBtnRect = slotInfo && slotInfo.upgradeBtn && typeof slotInfo.upgradeBtn.getBoundingClientRect === 'function'
      ? slotInfo.upgradeBtn.getBoundingClientRect()
      : null;
    const inputSelector = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, [role="combobox"]';
    const results = [];
    const seen = new Set();

    const isUpgradeText = (txt) => {
      const n = normalizeSpecText(txt);
      return (
        n === `อัพเกรด ${targetNorm}` ||
        n === `อัปเกรด ${targetNorm}` ||
        ((n.includes('อัพเกรด') || n.includes('อัปเกรด')) && n.includes(targetNorm) && n.length <= targetNorm.length + 18)
      );
    };

    const isStepperOrTinyInput = (el) => {
      const r = el.getBoundingClientRect();
      if (el.closest?.('[role="combobox"], [class*="select-selector"], [class*="select"]')) {
        // ใน Ant Design / React-Select ตัว <input> อาจกว้างแค่ 1-4px ก่อนพิมพ์ ให้เช็กจากกรอบครอบแทน
        const box = el.closest('[role="combobox"], [class*="select-selector"], [class*="select"]');
        const br = box.getBoundingClientRect();
        return br.width < 120 || br.height < 20;
      }
      return r.width < 120 || r.height < 20;
    };

    const isExcludedOriginal = (el) => {
      if (!el || OC.isOwnHelperElement(el) || el.disabled) return true;
      if (originalInput && (el === originalInput || el.contains?.(originalInput) || originalInput.contains?.(el))) return true;
      if (slotInfo?.upgradeBtn && (el === slotInfo.upgradeBtn || el.contains?.(slotInfo.upgradeBtn))) return true;
      if (isStepperOrTinyInput(el)) return true;
      const r = el.getBoundingClientRect();
      const refTop = (r.height >= 20 ? r.top : (el.closest?.('[role="combobox"], [class*="select"]')?.getBoundingClientRect().top ?? r.top));
      if (slotBtnRect && Math.abs(refTop - slotBtnRect.top) <= 18 && !isUpgradeText(el.getAttribute?.('placeholder') || el.placeholder || el.innerText || '')) {
        return true;
      }
      return false;
    };

    const pushCandidate = (el) => {
      if (!el || seen.has(el) || isExcludedOriginal(el)) return;
      seen.add(el);
      results.push(el);
    };

    // 1) หา <input>/<textarea> ที่มี placeholder "อัพเกรด <CATEGORY>" โดยตรง (รองรับทั้งอยู่ในและนอก slot.rowEl)
    const directInputs = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea'));
    for (const inp of directInputs) {
      const ph = inp.getAttribute('placeholder') || inp.placeholder || '';
      if (ph && isUpgradeText(ph)) {
        pushCandidate(inp);
      }
    }

    // 2) หาจากป้าย "อัพเกรด <CATEGORY>" ด้านซ้าย (เช่น อัพเกรด\nMEMORY) แล้วหา input หรือ custom combobox ด้านขวาในแถวเดียวกัน
    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el) || el.closest('button')) return false;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 50 || !isUpgradeText(txt)) return false;
      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r)) return false;
      const hasNested = Array.from(el.children || []).some(
        ch => isUpgradeText(ch.innerText || '') && isVisibleRect(ch.getBoundingClientRect())
      );
      return !hasNested;
    });

    for (const lbl of labels) {
      const lr = lbl.getBoundingClientRect();
      // ถ้าตัว el เองเป็น placeholder ของ custom combobox (ไม่ว่าตัว span จะแคบหรือกว้าง)
      const comboAncestor = lbl.closest?.('[role="combobox"], [class*="select"], [class*="search"], [class*="autocomplete"], [class*="input"], [class*="field"]');
      if (
        comboAncestor &&
        comboAncestor !== slotInfo?.rowEl &&
        (!slotInfo?.upgradeBtn || !comboAncestor.contains(slotInfo.upgradeBtn)) &&
        comboAncestor.getBoundingClientRect().width >= 150 &&
        comboAncestor.getBoundingClientRect().height <= 72
      ) {
        const innerInp = comboAncestor.querySelector?.('input:not([type="hidden"]), textarea');
        const innerRect = innerInp ? innerInp.getBoundingClientRect() : null;
        // ถ้า innerInp กว้างพอ (>=120px) ใช้ innerInp โดยตรง มิฉะนั้นใช้กรอบ comboAncestor (กัน AntD/React-Select input 4px)
        pushCandidate(innerInp && innerRect && innerRect.width >= 120 ? innerInp : comboAncestor);
        continue;
      }
      if (lr.width >= 150 && lr.height <= 72) {
        pushCandidate(lbl);
        continue;
      }

      let cur = lbl;
      for (let depth = 0; depth < 4 && cur && cur !== document.body; depth++) {
        const parent = cur.parentElement;
        if (!parent) break;
        const inputs = Array.from(parent.querySelectorAll(inputSelector)).filter(inp => {
          if (isExcludedOriginal(inp)) return false;
          const ir = inp.getBoundingClientRect();
          return Math.abs(ir.top - lr.top) <= 44 && ir.left >= lr.left + 15;
        });
        if (inputs.length >= 1) {
          inputs.sort((a, b) => Math.abs(a.getBoundingClientRect().top - lr.top) - Math.abs(b.getBoundingClientRect().top - lr.top));
          pushCandidate(inputs[0]);
          break;
        }
        // Fallback: custom combobox <div>/<button> ที่ยังไม่มี <input> จนกว่าจะคลิก
        const customBoxes = Array.from(parent.querySelectorAll('div, button, span')).filter(el => {
          if (el === lbl || el.contains?.(lbl) || lbl.contains?.(el)) return false;
          if (isExcludedOriginal(el)) return false;
          const er = el.getBoundingClientRect();
          if (er.height > 72 || Math.abs(er.top - lr.top) > 44 || er.left < lr.left + 15) return false;
          const txt = normalizeSpecText(el.innerText || '');
          return isUpgradeText(txt) || txt.startsWith('เลือก ') || txt === '';
        });
        if (customBoxes.length >= 1) {
          customBoxes.sort((a, b) => Math.abs(a.getBoundingClientRect().top - lr.top) - Math.abs(b.getBoundingClientRect().top - lr.top));
          pushCandidate(customBoxes[0]);
          break;
        }
        cur = parent;
      }
    }

    return results;
  }

  function findAddExtraProductButton() {
    return Array.from(document.querySelectorAll('button, [role="button"]')).find(b => {
      if (OC.isOwnHelperElement(b) || b.disabled) return false;
      const txt = normalizeSpecText(b.innerText || b.textContent || '');
      if (!txt || txt.length > 60) return false;
      return txt.includes('เพิ่มสินค้าเพิ่มเติม') && isVisibleRect(b.getBoundingClientRect());
    }) || null;
  }

  function findAdditionalProductRows() {
    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el) || el.closest('button')) return false;
      const txt = normalizeSpecText(el.innerText || '');
      if (!/^สินค้าเพิ่มเติม\s*\d+$/.test(txt)) return false;
      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r)) return false;
      const hasNested = Array.from(el.children || []).some(
        ch => /^สินค้าเพิ่มเติม\s*\d+$/.test(normalizeSpecText(ch.innerText || '')) && isVisibleRect(ch.getBoundingClientRect())
      );
      return !hasNested;
    });

    const rows = [];
    const seen = new Set();
    for (const lbl of labels) {
      const numMatch = normalizeSpecText(lbl.innerText || '').match(/(\d+)$/);
      const index = numMatch ? parseInt(numMatch[1], 10) : 999;
      let cur = lbl.parentElement;
      for (let depth = 0; depth < 5 && cur && cur !== document.body; depth++) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 300 && r.height >= 40 && r.height <= 260) {
          // อย่าปีนขึ้นไปคลุมหลายแถวพร้อมกัน
          const otherLblCount = Array.from(cur.querySelectorAll('label, div, span, p')).filter(
            x => !x.closest('button') && /^สินค้าเพิ่มเติม\s*\d+$/.test(normalizeSpecText(x.innerText || '')) &&
              !Array.from(x.children || []).some(ch => /^สินค้าเพิ่มเติม\s*\d+$/.test(normalizeSpecText(ch.innerText || '')))
          ).length;
          if (otherLblCount > 1) break;

          // หาช่องค้นหาสินค้าที่กว้างที่สุด (>=150px) — ข้ามช่องราคา "0" และช่องจำนวนแคบๆ
          const candidates = Array.from(
            cur.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, [role="combobox"], [class*="select"]')
          ).filter(el => {
            if (OC.isOwnHelperElement(el) || el.disabled) return false;
            const er = el.getBoundingClientRect();
            return er.width >= 150 && er.height >= 24 && er.height <= 72;
          });
          if (candidates.length >= 1) {
            candidates.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
            const searchEl = candidates[0];
            if (!seen.has(searchEl)) {
              seen.add(searchEl);
              rows.push({ index, labelEl: lbl, rowEl: cur, searchEl });
            }
            break;
          }
        }
        cur = cur.parentElement;
      }
    }
    rows.sort((a, b) => a.index - b.index);
    return rows;
  }

  function buildUpgradeSearchQueries(name, barcode) {
    const clean = String(name || '').replace(/\.{2,}$/, '').replace(/\s+/g, ' ').trim();
    const queries = [];
    const pushUnique = (q) => {
      const t = String(q || '').replace(/\.{2,}$/, '').replace(/\s+/g, ' ').trim();
      if (t && t.length >= 3 && !queries.includes(t)) queries.push(t);
    };

    // 1) ชื่อเต็มจาก Admeta ก่อนเสมอ (ตรงกับ dropdown IU ~95% ของเคส)
    pushUnique(clean);

    // สำหรับคำสั่งเสื้อ (เช่น "เสื้อ XL") ค้นตรงๆ ไม่ต้องแตกคำสำรอง
    if (/^เสื้อ(?:\s|:|$)/i.test(clean)) {
      return queries;
    }

    // 1.5) ตัดแท็กประกันท้ายชื่อ เช่น (2Y), (3Y), (5Y), (LT) เผื่อ IU ไม่มีวงเล็บประกันต่อท้าย
    const withoutWarranty = clean.replace(/\s*\((?:\d+\s*Y(?:\s+ONSITE)?|LT)\)\s*$/i, '').trim();
    if (withoutWarranty && withoutWarranty !== clean) {
      pushUnique(withoutWarranty);
    }

    // 2) คำหลัก 4 คำ (ตัด prefix หมวดหมู่ภาษาไทย/อังกฤษ และ SKU/ประกันออก)
    const stripped = clean
      .replace(/^(?:RAM|AIR COOLER|LIQUID COOLER|MONITOR|CPU|MAINBOARD|VGA|M\.2|SSD|HDD|PSU|CASE|MOUSEPAD|MOUSE|KEYBOARD|HEADSET|SPEAKER|WEBCAM|UPS|WIFI|MICROPHONE|CHAIR|OS|WINDOWS|MICROSOFT OFFICE)\s*(?:\([^)]*\))?\s*(?:\([^)]*\))?\s*/i, '')
      .replace(/\s*\((?:LT|\d+Y)\)\s*$/i, '')
      .replace(/\s*\([A-Z0-9][A-Z0-9/._-]{4,}\)\s*/g, ' ')
      .replace(/\s*\[[^\]]*\]?\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const coreTokens = stripped
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[-,/]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 2 && t.toLowerCase() !== 'x');
    if (coreTokens.length >= 4) {
      pushUnique(coreTokens.slice(0, 4).join(' '));
    } else if (stripped) {
      pushUnique(stripped);
    }

    // 3) บาร์โค้ด หรือรหัสรุ่นในวงเล็บ (จำกัดสูงสุด 3 คำค้น เพื่อไม่เสียเวลารอชิ้นที่ไม่มีใน IU)
    if (barcode) {
      pushUnique(String(barcode).split('/')[0]);
    } else {
      const parenMatch = clean.match(/\(([A-Z0-9][A-Z0-9/-]{4,})\)/);
      if (parenMatch && !/^(?:LT|\d+Y|\d+X\d+|BLACK|WHITE|ATX|MATX|MINI|GRAY|GREY|PINK|BLUE|RED|EN\/TH)$/i.test(parenMatch[1])) {
        pushUnique(parenMatch[1]);
      }
    }

    return queries.slice(0, 4);
  }

  function fillRowUnitPriceInput(rowEl, searchEl, unitPrice, allowZero = false) {
    const priceNum = Number(unitPrice);
    if (!rowEl || !Number.isFinite(priceNum) || (allowZero ? priceNum < 0 : priceNum <= 0)) return false;

    // ตัดปุ่มที่อยู่ข้างในช่องค้นหา (เช่น ปุ่มกากบาท × ล้างข้อความ) ออก เพื่อไม่ให้สับสนกับปุ่ม -/+ ของ stepper
    const allRowButtons = Array.from(rowEl.querySelectorAll('button, [role="button"]')).filter(b => {
      if (OC.isOwnHelperElement(b) || !isVisibleRect(b.getBoundingClientRect())) return false;
      if (searchEl && (b === searchEl || searchEl.contains?.(b))) return false;
      return true;
    });

    const isStepperInput = (inp) => {
      const ir = inp.getBoundingClientRect();
      // ปุ่ม - และ + ของ [- 1 +] จะวางติดขอบซ้าย-ขวาของช่องจำนวน (ระยะห่าง <= 6px) และอยู่ในกลุ่มเดียวกัน
      const hasTouchingLeftBtn = allRowButtons.some(b => {
        const br = b.getBoundingClientRect();
        return Math.abs(br.top - ir.top) <= 14 && Math.abs(ir.left - br.right) <= 6 && br.width <= 54;
      });
      const hasTouchingRightBtn = allRowButtons.some(b => {
        const br = b.getBoundingClientRect();
        return Math.abs(br.top - ir.top) <= 14 && Math.abs(br.left - ir.right) <= 6 && br.width <= 54;
      });
      return hasTouchingLeftBtn && hasTouchingRightBtn;
    };

    const searchRect = searchEl && typeof searchEl.getBoundingClientRect === 'function'
      ? searchEl.getBoundingClientRect()
      : null;

    const priceCandidates = Array.from(
      rowEl.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')
    ).filter(inp => {
      if (OC.isOwnHelperElement(inp) || inp.disabled || inp.readOnly) return false;
      if (searchEl && (inp === searchEl || searchEl.contains?.(inp) || inp.contains?.(searchEl))) return false;
      const r = inp.getBoundingClientRect();
      if (!isVisibleRect(r) || r.width < 36 || r.width > 240) return false;
      if (searchRect && Math.abs(r.top - searchRect.top) > 36) return false;
      if (isStepperInput(inp)) return false;
      const val = String(inp.value || '').trim();
      return val === '' || /^[\d,]+(?:\.\d{1,2})?$/.test(val);
    });

    if (priceCandidates.length === 0) return false;
    // เลือกช่องที่ค่าเดิมเป็น "0" ก่อน หรือช่องที่กว้างกว่า (ช่องราคา [0] มักกว้างกว่าช่องจำนวน)
    priceCandidates.sort((a, b) => {
      const aZero = Number(String(a.value || '').trim() === '0');
      const bZero = Number(String(b.value || '').trim() === '0');
      if (aZero !== bZero) return bZero - aZero;
      return b.getBoundingClientRect().width - a.getBoundingClientRect().width;
    });

    const priceStr = Number.isInteger(priceNum) ? String(priceNum) : String(Math.round(priceNum * 100) / 100);
    setNativeInputValue(priceCandidates[0], priceStr, 'instant');
    return true;
  }

  function computeFallbackUnitPrice(item) {
    const u = Number(item?.unitPrice);
    if (Number.isFinite(u) && u > 0) return u;
    const delta = Math.abs(Number(item?.priceDelta) || 0);
    if (delta <= 0) return 0;
    const qty = Math.max(1, Number(item?.quantity ?? item?.qty) || 1);
    return qty > 1 ? Math.round((delta / qty) * 100) / 100 : delta;
  }

  // เก็บรายการสต็อก 0 (หมด) / 1 (ใกล้หมด) และรายการที่เพิ่มจำนวนไม่สำเร็จระหว่างการกรอกฟอร์มในรอบปัจจุบัน
  let activeStockAlerts = [];
  let activeQtyAlerts = [];

  function recordQtyAlert(category, name, targetQty, rowEl = null, labelEl = null) {
    const qty = Number(targetQty);
    if (!Number.isFinite(qty) || qty <= 1) return;
    const shortCat = inferShortCategoryTag(category, name);
    const cleanName = String(name || '').replace(/\s+/g, ' ').trim();
    const key = `${shortCat}|${normalizeSpecText(cleanName)}|${qty}`;
    const existing = activeQtyAlerts.find(a => a.key === key);
    if (existing) {
      if (rowEl && !existing.rowEl) existing.rowEl = rowEl;
      if (labelEl && !existing.labelEl) existing.labelEl = labelEl;
      return;
    }
    activeQtyAlerts.push({
      key,
      category: shortCat,
      rawCategory: String(category || '').toUpperCase(),
      name: cleanName,
      targetQty: qty,
      rowEl: rowEl || null,
      labelEl: labelEl || null
    });
  }

  function inferShortCategoryTag(category, itemName) {
    const raw = String(category || '').trim().toUpperCase();
    const mapShort = {
      'CPU': 'CPU',
      'MAINBOARD': 'MB',
      'GRAPHIC CARD': 'VGA',
      'MEMORY': 'RAM',
      'STORAGE': 'SSD',
      'POWER SUPPLY': 'PSU',
      'CASE': 'CASE',
      'COOLING SYSTEM': 'COOLER',
      'MONITOR': 'MONITOR',
      'ACCESSORY': 'ACC',
      'ADDITIONAL': 'เสริม'
    };
    if (mapShort[raw]) return mapShort[raw];
    const nm = String(itemName || '').trim().toUpperCase();
    if (/^CPU\b/.test(nm)) return 'CPU';
    if (/^(?:MAINBOARD|MB)\b/.test(nm)) return 'MB';
    if (/^(?:VGA|GPU|GRAPHIC)\b/.test(nm)) return 'VGA';
    if (/^(?:RAM|MEMORY)\b/.test(nm)) return 'RAM';
    if (/^(?:SSD|M\.2|HDD|STORAGE)\b/.test(nm)) return 'SSD';
    if (/^(?:PSU|POWER\s*SUPPLY)\b/.test(nm)) return 'PSU';
    if (/^CASE\b/.test(nm)) return 'CASE';
    if (/^(?:AIR\s*COOLER|LIQUID\s*COOLER|COOLING)\b/.test(nm)) return 'COOLER';
    if (/^MONITOR\b/.test(nm)) return 'MONITOR';
    return raw || '';
  }

  function isShirtStockItem(name) {
    const clean = String(name || '').trim();
    return Boolean(clean) && /(?:^|[\s(:/\-])เ?สื้อ|\bt-?shirt\b/i.test(clean);
  }

  function recordStockAlert(itemName, stockNum, source = 'dropdown', category = '') {
    const stock = Number(stockNum);
    if (!Number.isFinite(stock) || (stock !== 0 && stock !== 1)) return;
    const cleanName = String(itemName || '')
      .replace(/\s*[-–—]\s*\d+\s*$/, '')
      .replace(/\s*\((?:สต็อก|สต๊อก|คงเหลือ|เหลือ|stock)\s*[:：]?\s*\d+\s*(?:ชิ้น)?\)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanName || /^[:：\-–—\s]*(?:สินค้าหมด|หมดสต็อก|หมดสต๊อก|ของหมด|หมด)\s*$/i.test(cleanName)) return;
    if (isShirtStockItem(cleanName)) return;
    const shortCat = inferShortCategoryTag(category, cleanName);
    const key = `${shortCat}|${normalizeSpecText(cleanName)}`;
    const existing = activeStockAlerts.find(a => a.key === key || normalizeSpecText(a.name) === normalizeSpecText(cleanName));
    if (existing) {
      if (!existing.category && shortCat) existing.category = shortCat;
      if (stock < existing.stock) {
        existing.stock = stock;
        existing.level = stock === 0 ? 'out' : 'low';
      }
      return;
    }
    activeStockAlerts.push({
      key,
      category: shortCat,
      name: cleanName,
      stock,
      level: stock === 0 ? 'out' : 'low',
      source
    });
  }

  function parseStockFromOptionTexts(rawTxt, parentTxt = '') {
    const texts = [String(rawTxt || ''), String(parentTxt || '')].filter(Boolean);
    for (const t of texts) {
      // 1) รูปแบบท้ายชื่อใน Dropdown ของ IU: "ชื่อสินค้า - 0", "ชื่อสินค้า - 1"
      const mSuffix = t.match(/[-–—]\s*(\d+)\s*$/);
      if (mSuffix) return Number(mSuffix[1]);
      // 2) รูปแบบระบุคำว่า สต็อก/คงเหลือ/stock
      const mLabel = t.match(/(?:สต็อก|สต๊อก|คงเหลือ|เหลือ|stock)\s*[:：]?\s*(\d+)(?:\s*ชิ้น)?\b/i);
      if (mLabel) return Number(mLabel[1]);
      // 3) รูปแบบข้อความ "สินค้าหมด" / "out of stock"
      if (/(?:สินค้าหมด|หมดสต็อก|หมดสต๊อก|out\s*of\s*stock)/i.test(t)) return 0;
    }
    return null;
  }

  function scanPageLowStockItems() {
    const categories = ['CPU', 'COOLING SYSTEM', 'MAINBOARD', 'GRAPHIC CARD', 'MEMORY', 'STORAGE', 'POWER SUPPLY', 'CASE', 'MONITOR', 'ACCESSORY'];
    const inspectRow = (rowEl, labelPrefix = '') => {
      if (!rowEl || OC.isOwnHelperElement(rowEl)) return;
      const rowText = (rowEl.innerText || '').trim();
      const inputEl = rowEl.querySelector('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])');
      const inputVal = String(inputEl?.value || '').trim();

      const extractNameFromRow = () => {
        if (inputVal && !/^เลือก|^ค้นหา|^-$/.test(inputVal)) return inputVal;
        const lines = rowText.split('\n').map(s => s.trim()).filter(Boolean);
        const meaningful = lines.find(l => l.length >= 6 && !/^(?:อัพเกรด|อัปเกรด|เลือก|ค้นหา|[\d,.]+|[-+])$/.test(l) && normalizeSpecText(l) !== normalizeSpecText(labelPrefix));
        return meaningful || labelPrefix;
      };

      // เช็กจากข้อความท้าย value ในช่อง input (เช่น "ชื่อสินค้า - 0", "ชื่อสินค้า - 1")
      if (inputVal) {
        const stVal = parseStockFromOptionTexts(inputVal);
        if (stVal === 0 || stVal === 1) {
          recordStockAlert(extractNameFromRow(), stVal, 'page', labelPrefix);
          return;
        }
      }

      // เช็กป้ายหรือข้อความเตือนสต็อกที่แสดงในแถว (เฉพาะคำที่ชัดว่าเป็นสต็อก ไม่ชนเลขจำนวนชิ้น 1 ใน stepper)
      const stockEls = Array.from(rowEl.querySelectorAll('span, div, p, small, b, strong')).filter(el => {
        if (OC.isOwnHelperElement(el) || el.children.length > 0) return false;
        const t = (el.innerText || '').trim();
        if (!t || t.length > 90) return false;
        return /(?:สต็อก|สต๊อก|คงเหลือ|เหลือ\s*[01]\s*ชิ้น|สินค้าหมด|หมดสต็อก|หมดสต๊อก|out\s*of\s*stock|\bstock\s*[:：]?\s*[01]\b)/i.test(t);
      });
      for (const el of stockEls) {
        const st = parseStockFromOptionTexts(el.innerText || '');
        if (st === 0 || st === 1) {
          recordStockAlert(extractNameFromRow(), st, 'page', labelPrefix);
          return;
        }
      }
    };

    for (const cat of categories) {
      try {
        const slot = findComponentSlotRow(cat);
        if (slot?.rowEl) inspectRow(slot.rowEl, cat);
      } catch (_) {}
    }

    try {
      const extraRows = findAdditionalProductRows();
      for (const r of extraRows) {
        if (r?.rowEl) inspectRow(r.rowEl, 'สินค้าเพิ่มเติม');
      }
    } catch (_) {}
  }

  function hasKbBundleShortcut(sellerNote) {
    const text = String(sellerNote || '').trim();
    if (!text) return false;
    return /(?:^|[\s,;/|(])\+\s*(?:KBสี|Kสี|KB)(?=$|[\s,;/|)+.\-])/i.test(text);
  }

  function extractShirtShortcuts(sellerNote) {
    const text = String(sellerNote || '').trim();
    if (!text) return [];
    const results = [];
    const bySize = new Map();
    const re = /(?:^|[\s,;/|(+])(?:\+\s*)?เสื้อ(?:\s*(?:ยืด|แถม|ไซส์|size))?\s*[:：=]?\s*(5XL|4XL|3XL|2XL|XXXL|XXL|XL|XS|[SML])(?=$|[\s,;/|)+x×*.\-])(?:\s*(?:\(?\s*[x×*]\s*(\d+)\s*(?:ตัว|ชิ้น)?\s*\)?|จำนวน\s*(\d+)\s*(?:ตัว|ชิ้น)?))?/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      const size = String(m[1] || '').toUpperCase();
      if (!size) continue;
      const qtyRaw = parseInt(m[2] || m[3] || '1', 10);
      const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;
      if (bySize.has(size)) {
        bySize.get(size).quantity += qty;
      } else {
        const entry = { size, name: `เสื้อ ${size}`, quantity: qty };
        bySize.set(size, entry);
        results.push(entry);
      }
    }
    return results;
  }

  function buildEffectiveUpgrades(order) {
    const base = Array.isArray(order?.upgrades) ? order.upgrades.slice() : [];
    if (hasKbBundleShortcut(order?.sellerNote)) {
      const alreadyHasBundle = base.some(u => {
        const nm = normalizeSpecText(u?.name || '');
        const bc = normalizeSpecText(u?.barcode || '');
        return nm.includes('ihc-102') || nm.includes('gaming bundle kit v.2') || bc.includes('ihc-102');
      });
      if (!alreadyHasBundle) {
        base.push({
          category: 'ADDITIONAL',
          name: 'IHC-102',
          barcode: 'IHC-102',
          quantity: 1,
          unitPrice: 0,
          forcePrice: 0,
          isAdditional: true,
          fromShortcut: '+KB'
        });
      }
    }

    const shirtShortcuts = extractShirtShortcuts(order?.sellerNote);
    for (const sh of shirtShortcuts) {
      const sizeRe = new RegExp(`(?:^|[\\s()/_-])${sh.size}(?=$|[\\s()/_-])`, 'i');
      const alreadyHasShirt = base.some(u => {
        const nm = String(u?.name || '').trim();
        return /เสื้อ/.test(nm) && sizeRe.test(nm);
      });
      if (!alreadyHasShirt) {
        base.push({
          category: 'ADDITIONAL',
          name: sh.name,
          barcode: '',
          quantity: sh.quantity,
          unitPrice: 0,
          forcePrice: 0,
          isAdditional: true,
          fromShortcut: 'SHIRT',
          shirtSize: sh.size
        });
      }
    }
    return base;
  }

  async function selectUpgradeDropdownOption(inputEl, productName, barcode) {
    if (!inputEl) return false;
    const cleanFullName = String(productName || '').replace(/\.{2,}$/, '').replace(/\s+/g, ' ').trim();
    const queries = buildUpgradeSearchQueries(productName, barcode);
    if (queries.length === 0) return false;

    const targetNorm = normalizeSpecText(productName);
    const targetTokens = targetNorm.split(/[\s()/,_-]+/).filter(t => t.length >= 2);
    const extractColorVariants = (text) => {
      const norm = String(text || '').toLowerCase();
      const colors = new Set();
      const rules = [
        ['WHITE', /(?:^|[^a-z])(?:white|snow)(?:[^a-z]|$)|สีขาว|ขาว/i],
        ['BLACK', /(?:^|[^a-z])black(?:[^a-z]|$)|สีดำ|ดำ/i],
        ['PINK', /(?:^|[^a-z])pink(?:[^a-z]|$)|สีชมพู|ชมพู/i],
        ['RED', /(?:^|[^a-z])red(?:[^a-z]|$)|สีแดง|แดง/i],
        ['BLUE', /(?:^|[^a-z])(?:blue|cyan|navy)(?:[^a-z]|$)|สีน้ำเงิน|น้ำเงิน|สีฟ้า/i],
        ['GREEN', /(?:^|[^a-z])green(?:[^a-z]|$)|สีเขียว|เขียว/i],
        ['GRAY', /(?:^|[^a-z])(?:gray|grey)(?:[^a-z]|$)|สีเทา|เทา/i],
        ['SILVER', /(?:^|[^a-z])silver(?:[^a-z]|$)|สีเงิน/i],
        ['GOLD', /(?:^|[^a-z])gold(?:[^a-z]|$)|สีทอง/i],
        ['YELLOW', /(?:^|[^a-z])yellow(?:[^a-z]|$)|สีเหลือง|เหลือง/i],
        ['ORANGE', /(?:^|[^a-z])orange(?:[^a-z]|$)|สีส้ม/i],
        ['PURPLE', /(?:^|[^a-z])(?:purple|violet)(?:[^a-z]|$)|สีม่วง|ม่วง/i],
        ['WOOD', /(?:^|[^a-z])(?:wood|walnut|oak)(?:[^a-z]|$)|ลายไม้/i]
      ];
      for (const [k, re] of rules) {
        if (re.test(norm)) colors.add(k);
      }
      return colors;
    };
    const requestedColors = extractColorVariants(productName);
    const wantsDemo = /\bDEMO\b/i.test(cleanFullName);
    const shirtSizeMatch = cleanFullName.match(/^เสื้อ\s+(5XL|4XL|3XL|2XL|XXXL|XXL|XL|XS|[SML])$/i);
    const requestedShirtSize = shirtSizeMatch ? shirtSizeMatch[1].toUpperCase() : '';
    const requestedShirtSizeRe = requestedShirtSize
      ? new RegExp(`(?:^|[\\s()/_-])${requestedShirtSize}(?=$|[\\s()/_-])`, 'i')
      : null;
    const isColorCompatible = (optText) => {
      if (requestedColors.size === 0) return true;
      const optColors = extractColorVariants(optText);
      for (const req of requestedColors) {
        if (!optColors.has(req)) return false;
      }
      for (const oc of optColors) {
        if (!requestedColors.has(oc)) return false;
      }
      return true;
    };
    const optionSelector =
      '[role="option"], [role="listbox"] li, [role="menu"] li, ' +
      '[class*="option"], [class*="result"], [class*="item"], [class*="menu"] div, ' +
      '[class*="dropdown"] div, [class*="popover"] div, [class*="list"] div, li';

    const isWritableInput = (el) => Boolean(
      el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && !el.disabled && !el.readOnly
    );

    let lastWritableInput = null;
    let sawZeroStockOnly = false;
    let firstZeroStockQuery = null;
    const searchQueue = queries.map(q => ({ query: q, allowZeroStock: false }));

    for (let qIdx = 0; qIdx < searchQueue.length; qIdx++) {
      const { query, allowZeroStock } = searchQueue[qIdx];
      const beforeInputs = new Set(
        Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea')).filter(
          el => isWritableInput(el) && isVisibleRect(el.getBoundingClientRect())
        )
      );

      inputEl.scrollIntoView({ behavior: 'instant', block: 'center' });
      triggerRealClick(inputEl);
      if (typeof inputEl.focus === 'function') inputEl.focus();

      let activeInput = isWritableInput(inputEl) ? inputEl : null;
      const inputElRect = inputEl.getBoundingClientRect();
      if (activeInput) {
        await delay(40);
      } else {
        for (let wait = 0; wait < 4; wait++) {
          await delay(wait === 0 ? 80 : 70);
          if (isWritableInput(inputEl)) {
            activeInput = inputEl;
            break;
          }
          const activeEl = document.activeElement;
          if (
            isWritableInput(activeEl) &&
            (inputEl.contains?.(activeEl) || !beforeInputs.has(activeEl))
          ) {
            activeInput = activeEl;
            break;
          }
          // ไม่ต้องเช็ก isVisibleRect บน inner input เพราะ AntD/React-Select อาจกว้าง 0-4px ก่อนพิมพ์
          const inner = inputEl.querySelector?.('input:not([type="hidden"]):not([readonly]), textarea:not([readonly])');
          if (isWritableInput(inner)) {
            activeInput = inner;
            break;
          }
          const newlyOpened = Array.from(document.querySelectorAll('input:not([type="hidden"]), textarea')).find(
            el => !beforeInputs.has(el) && isWritableInput(el)
          );
          if (newlyOpened) {
            activeInput = newlyOpened;
            break;
          }
          if (isWritableInput(activeEl)) {
            const ar = activeEl.getBoundingClientRect();
            if (isVisibleRect(ar) && Math.abs(ar.top - inputElRect.top) <= 180) {
              activeInput = activeEl;
              break;
            }
          }
        }
      }

      if (activeInput) {
        lastWritableInput = activeInput;
        if (activeInput !== inputEl) triggerRealClick(activeInput);
        activeInput.focus();
        setNativeInputValue(activeInput, query, 'instant');
      }

      const rawActiveRect = activeInput ? activeInput.getBoundingClientRect() : null;
      const anchorRect = (rawActiveRect && rawActiveRect.width >= 20 && rawActiveRect.height >= 10)
        ? rawActiveRect
        : inputEl.getBoundingClientRect();
      const queryTokens = normalizeSpecText(query).split(/[\s()/,_-]+/).filter(t => t.length >= 2);
      let emptyResultCount = 0;

      const filterOptionEl = (el, strictBelow = false) => {
        if (el === activeInput || el === inputEl || OC.isOwnHelperElement(el)) return false;
        if (el.contains(inputEl) || (activeInput && el.contains(activeInput))) return false;
        // อย่าใช้ inputEl.contains(el) เมื่อ inputEl เป็นกรอบ combobox เพราะ dropdown menu มักเรนเดอร์เป็นลูกข้างในกรอบ!
        if (activeInput) {
          if (activeInput.contains && activeInput.contains(el)) return false;
        } else if (inputEl.tagName === 'INPUT' || inputEl.tagName === 'TEXTAREA') {
          if (inputEl.contains && inputEl.contains(el)) return false;
        }
        if (el.querySelector && el.querySelector('input, textarea')) return false;
        const r = el.getBoundingClientRect();
        if (r.width < (strictBelow ? 140 : 80) || r.height < 16 || r.height > 120) return false;
        // ต้องอยู่ใกล้แนวด้านล่างหรือด้านบนของช่องค้นหา
        if (strictBelow) {
          if (r.top < anchorRect.bottom - 8 || r.top > anchorRect.bottom + 360) return false;
          if (Math.abs(r.left - anchorRect.left) > 120) return false;
        } else {
          if (r.top < anchorRect.top - 320 || r.top > anchorRect.bottom + 420) return false;
          if (Math.abs(r.left - anchorRect.left) > 300) return false;
        }

        const txt = normalizeSpecText(el.innerText || '');
        if (!txt || txt.length < 4 || txt.length > 360) return false;
        if (txt.startsWith('อัพเกรด ') || txt.startsWith('อัปเกรด ') || txt.startsWith('เลือก ')) return false;
        if (txt.includes('ไม่พบข้อมูล') || txt.includes('no option') || txt.includes('loading') || txt.includes('กำลังโหลด')) return false;

        const hasChildTextMatch = Array.from(el.children || []).some(ch => {
          const cr = ch.getBoundingClientRect();
          const ct = normalizeSpecText(ch.innerText || '');
          return isVisibleRect(cr) && ct.length >= 4 && queryTokens.some(t => ct.includes(t));
        });
        if (hasChildTextMatch) return false;

        return queryTokens.some(t => txt.includes(t));
      };

      const maxAttempts = qIdx === 0 ? 14 : 9;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await delay(120);
        let candidates = Array.from(document.querySelectorAll(optionSelector)).filter(el => filterOptionEl(el, false));
        // Fallback สำหรับ dropdown Tailwind ที่ใช้ <div>/<span>/<button> ธรรมดาไม่มี class option/menu/item
        if (candidates.length === 0) {
          candidates = Array.from(document.querySelectorAll('div, span, button, li, p')).filter(el => filterOptionEl(el, true));
        }

        if (candidates.length > 0) {
          candidates = candidates.filter(el => {
            const rawOpt = el.innerText || '';
            if (requestedColors.size > 0 && !isColorCompatible(rawOpt)) return false;
            if (!wantsDemo && /\bDEMO\b/i.test(rawOpt)) return false;
            if (requestedShirtSizeRe) {
              const noStockOpt = rawOpt.replace(/\s*[-–—]\s*\d+\s*$/, '').trim();
              if (!/เสื้อ/.test(noStockOpt) || !requestedShirtSizeRe.test(noStockOpt)) return false;
            }
            return true;
          });
        }

        if (candidates.length > 0) {
          emptyResultCount = 0;
          const scoreOption = (el) => {
            const rawTxt = normalizeSpecText(el.innerText || '');
            const parentTxt = normalizeSpecText(el.parentElement?.innerText || '');
            // ตัดเลขสต็อกต่อท้าย เช่น " - 39", " - 437" ออกตอนเทียบชื่อ
            const txt = rawTxt.replace(/\s*[-–—]\s*\d+\s*$/, '').trim();
            const hasStockSuffix = /[-–—]\s*\d+\s*$/.test(rawTxt) || (parentTxt.length <= rawTxt.length + 12 && /[-–—]\s*\d+\s*$/.test(parentTxt));
            const optStock = parseStockFromOptionTexts(el.innerText || '', el.parentElement?.innerText || '');
            let score = 0;
            if (txt === targetNorm) score = 10000 + (hasStockSuffix ? 200 : 0);
            else if (txt.includes(targetNorm)) score = 8000 - Math.abs(txt.length - targetNorm.length) + (hasStockSuffix ? 200 : 0);
            else {
              for (const tok of targetTokens) {
                if (txt.includes(tok)) score += tok.length >= 4 ? 20 : 8;
              }
              if (barcode && rawTxt.includes(String(barcode).split('/')[0].toLowerCase())) score += 500;
              if (requestedShirtSizeRe && requestedShirtSizeRe.test(txt)) score += 40;
              if (hasStockSuffix) score += 200;
              if (el.getAttribute?.('role') === 'option' || el.closest?.('[role="listbox"], [role="menu"], ul')) score += 30;
              score -= Math.abs(txt.length - targetNorm.length) * 0.2;
            }
            // ให้ความสำคัญตัวที่มีสต็อก > 0 มากกว่าสต็อก 0 เสมอ
            if (optStock !== null && optStock > 0) score += 2000;
            else if (optStock === 0) score -= 2000;
            return score;
          };

          candidates.sort((a, b) => scoreOption(b) - scoreOption(a));
          const best = candidates[0];
          const detectedStock = parseStockFromOptionTexts(best.innerText || '', best.parentElement?.innerText || '');
          const bestRawScore = scoreOption(best) + (detectedStock === 0 ? 2000 : (detectedStock !== null && detectedStock > 0 ? -2000 : 0));

          // ถ้าคำค้นปัจจุบันเจอแต่สินค้าหมด (สต็อก 0) และยังมีคำค้นสำรองเหลืออยู่ ให้ลองคำค้นถัดไปก่อน (เช่น ตัด (2Y) ออก)
          // แต่จำคำค้นนี้ไว้ใน firstZeroStockQuery เพื่อย้อนกลับมากดเลือกถ้าคำค้นสำรองไม่มีตัวที่มีสต็อกเลย
          if (detectedStock === 0 && !allowZeroStock && qIdx < searchQueue.length - 1) {
            sawZeroStockOnly = true;
            if (!firstZeroStockQuery) firstZeroStockQuery = query;
            if (attempt >= 2) break;
            continue;
          }

          // อย่างน้อยต้องตรง token สำคัญสัก 2 ตัว (หรือตรง barcode/exact)
          if (bestRawScore >= 24) {
            const clickTarget = best.closest?.('[role="option"], li, [class*="option"], [class*="item"], button') || best;
            const targetToClick = (clickTarget !== inputEl && !clickTarget.contains?.(inputEl)) ? clickTarget : best;
            if (detectedStock === 0) {
              sawZeroStockOnly = true;
              recordStockAlert(best.innerText || cleanFullName, 0, 'dropdown');
            } else if (detectedStock === 1) {
              recordStockAlert(best.innerText || cleanFullName, 1, 'dropdown');
            }
            targetToClick.scrollIntoView({ behavior: 'instant', block: 'nearest' });
            await delay(40);
            triggerRealClick(targetToClick);
            await delay(110);
            return true;
          }
        } else if (attempt >= 2) {
          const hasNoDataNearAnchor = Array.from(document.querySelectorAll('div, span, li, p')).some(el => {
            if (OC.isOwnHelperElement(el)) return false;
            const txt = normalizeSpecText(el.innerText || '');
            if (!txt || txt.length > 80) return false;
            if (!txt.includes('ไม่พบข้อมูล') && !txt.includes('no option') && !txt.includes('no data')) return false;
            const r = el.getBoundingClientRect();
            return isVisibleRect(r) && r.top >= anchorRect.bottom - 10 && r.top <= anchorRect.bottom + 300;
          });
          if (hasNoDataNearAnchor) {
            emptyResultCount += 1;
            if (emptyResultCount >= 2) break;
          }
        }
      }

      // ถ้าลองครบทุกคำค้นปกติแล้วยังไม่เจอตัวที่มีสต็อก แต่เคยเจอตัวสต็อก 0 -> ต่อคิวให้ย้อนกลับไปกดเลือกตัวสต็อก 0 ทันที
      if (qIdx === searchQueue.length - 1 && !allowZeroStock && firstZeroStockQuery) {
        searchQueue.push({ query: firstZeroStockQuery, allowZeroStock: true });
      }
    }

    if (sawZeroStockOnly && cleanFullName) {
      recordStockAlert(cleanFullName, 0, 'dropdown');
    }

    // ถ้าค้นหาใน dropdown ไม่เจอเลย ให้ใส่ "ชื่อเต็มสินค้า" ค้างไว้ในช่องแทนคำค้นตัวสุดท้าย (ไม่ค้างเป็นบาร์โค้ด)
    const fallbackInp = isWritableInput(lastWritableInput)
      ? lastWritableInput
      : (isWritableInput(inputEl) ? inputEl : inputEl.querySelector?.('input:not([type="hidden"]):not([readonly]), textarea:not([readonly])'));
    if (fallbackInp && cleanFullName) {
      fallbackInp.focus();
      setNativeInputValue(fallbackInp, cleanFullName, 'instant');
      try {
        fallbackInp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        fallbackInp.blur();
      } catch (_) {}
      await delay(100);
    }

    return false;
  }

  async function setSlotQuantityStepper(slotRowEl, targetQty, upgradeBtn = null, searchEl = null) {
    const qty = Number(targetQty);
    if (!slotRowEl || !Number.isFinite(qty) || qty <= 1) return true;

    const isUpgradeActionBtn = (b) => {
      const bt = normalizeSpecText(b.innerText || b.textContent || '');
      return bt.includes('อัพเกรด') || bt.includes('อัปเกรด');
    };

    const getBtnSymbolText = (b) => (b.innerText || b.textContent || '').replace(/\s+/g, '').trim();
    const isPlusSymbolBtn = (b) => {
      if (isUpgradeActionBtn(b)) return false;
      const t = getBtnSymbolText(b);
      if (t === '+' || t === '＋') return true;
      const meta = normalizeSpecText(`${b.getAttribute?.('aria-label') || ''} ${b.getAttribute?.('title') || ''}`);
      if (meta && /^(?:increase|increment|plus|add|เพิ่ม(?:จำนวน)?)$/.test(meta)) return true;
      return Boolean(b.querySelector?.('svg[data-icon*="plus"], svg[class*="plus"]'));
    };
    const isMinusSymbolBtn = (b) => {
      if (isUpgradeActionBtn(b)) return false;
      const t = getBtnSymbolText(b);
      if (t === '-' || t === '−' || t === '–' || t === '—') return true;
      const meta = normalizeSpecText(`${b.getAttribute?.('aria-label') || ''} ${b.getAttribute?.('title') || ''}`);
      if (meta && /^(?:decrease|decrement|minus|subtract|ลด(?:จำนวน)?)$/.test(meta)) return true;
      return Boolean(b.querySelector?.('svg[data-icon*="minus"], svg[class*="minus"]'));
    };
    const isBtnDisabled = (b) => Boolean(
      !b || !b.isConnected || b.disabled || b.getAttribute?.('aria-disabled') === 'true'
    );

    // ป้องกันกรณี searchEl เป็น wrapper ที่คลุมทั้งแถวหรือคลุมปุ่ม -/+ จน isInsideSearchEl ตัดปุ่ม stepper ทิ้ง
    let effectiveSearchEl = (searchEl && searchEl !== slotRowEl) ? searchEl : null;
    if (effectiveSearchEl) {
      const rowRect = slotRowEl.getBoundingClientRect();
      const sRect = effectiveSearchEl.getBoundingClientRect();
      const wrapsStepper = Array.from(effectiveSearchEl.querySelectorAll('button, [role="button"], span, div')).some(
        el => !OC.isOwnHelperElement(el) && (isPlusSymbolBtn(el) || isMinusSymbolBtn(el))
      );
      if (wrapsStepper || (isVisibleRect(rowRect) && isVisibleRect(sRect) && sRect.width >= rowRect.width - 40)) {
        const innerInp = effectiveSearchEl.querySelector?.('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])');
        if (innerInp && isVisibleRect(innerInp.getBoundingClientRect()) && innerInp.getBoundingClientRect().width < rowRect.width - 60) {
          effectiveSearchEl = innerInp;
        } else {
          effectiveSearchEl = null;
        }
      }
    }

    const isInsideSearchEl = (el) => Boolean(effectiveSearchEl && el && (el === effectiveSearchEl || effectiveSearchEl.contains?.(el)));
    const isSameRowBand = (rect, refRect, tolerance = 32) => {
      if (!rect || !refRect) return true;
      const midA = rect.top + rect.height / 2;
      const midB = refRect.top + refRect.height / 2;
      return Math.abs(midA - midB) <= tolerance;
    };
    const isQtyValueStr = (val) => /^\d{1,2}$/.test(String(val ?? '').trim());

    const clickStepperButton = (btn) => {
      if (!btn || !btn.isConnected) return;
      const r = btn.getBoundingClientRect();
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const ptrDown = {
        bubbles: true, cancelable: true, composed: true, view: window,
        button: 0, buttons: 1, clientX: cx, clientY: cy,
        pointerId: 1, pointerType: 'mouse', isPrimary: true
      };
      const mouseDown = {
        bubbles: true, cancelable: true, composed: true, view: window,
        detail: 1, button: 0, buttons: 1, clientX: cx, clientY: cy
      };
      const ptrUp = {
        bubbles: true, cancelable: true, composed: true, view: window,
        button: 0, buttons: 0, clientX: cx, clientY: cy,
        pointerId: 1, pointerType: 'mouse', isPrimary: true
      };
      const mouseUp = {
        bubbles: true, cancelable: true, composed: true, view: window,
        detail: 1, button: 0, buttons: 0, clientX: cx, clientY: cy
      };
      try { btn.scrollIntoView({ behavior: 'instant', block: 'nearest' }); } catch (_) {}
      try { if (typeof btn.focus === 'function') btn.focus({ preventScroll: true }); } catch (_) {}
      btn.dispatchEvent(new PointerEvent('pointerdown', ptrDown));
      btn.dispatchEvent(new MouseEvent('mousedown', mouseDown));
      btn.dispatchEvent(new PointerEvent('pointerup', ptrUp));
      btn.dispatchEvent(new MouseEvent('mouseup', mouseUp));
      btn.dispatchEvent(new MouseEvent('click', mouseUp));
    };

    const collectRowButtons = (anchorRect, container = slotRowEl) => {
      const rawBtns = Array.from(container.querySelectorAll('button, [role="button"]')).filter(
        b => !OC.isOwnHelperElement(b) && !isInsideSearchEl(b) && isVisibleRect(b.getBoundingClientRect())
      );

      // รองรับกรณีปุ่ม - / + ถูกสร้างด้วย <div> / <span> / <a> โดยไม่มี role="button" (ทั้งแบบตัวอักษร, cursor:pointer และแบบหุ้ม <svg>)
      const hasBothSymbols = rawBtns.some(isPlusSymbolBtn) && rawBtns.some(isMinusSymbolBtn);
      if (!hasBothSymbols) {
        const symbolNodes = Array.from(container.querySelectorAll('div, span, a')).filter(el => {
          if (OC.isOwnHelperElement(el) || isInsideSearchEl(el) || el.closest('button, [role="button"]')) return false;
          const r = el.getBoundingClientRect();
          if (!isVisibleRect(r) || r.width < 14 || r.width > 64 || r.height < 14 || r.height > 56) return false;
          if ((el.children || []).length === 0) {
            return isPlusSymbolBtn(el) || isMinusSymbolBtn(el);
          }
          const hasSvg = Boolean(el.querySelector(':scope > svg') || (el.children.length <= 2 && el.querySelector('svg')));
          if (hasSvg && (el.children || []).length <= 2) {
            const txt = getBtnSymbolText(el);
            if (!txt || txt === '+' || txt === '＋' || txt === '-' || txt === '−') {
              const cs = window.getComputedStyle(el);
              return cs.cursor === 'pointer' || Boolean(el.querySelector(':scope > svg'));
            }
          }
          return false;
        });
        for (const node of symbolNodes) {
          if (!rawBtns.includes(node)) rawBtns.push(node);
        }
      }

      if (!anchorRect) return rawBtns;
      const banded = rawBtns.filter(b => isSameRowBand(b.getBoundingClientRect(), anchorRect, 34));
      return banded.length > 0 ? banded : rawBtns;
    };

    const searchRect = effectiveSearchEl && typeof effectiveSearchEl.getBoundingClientRect === 'function' && isVisibleRect(effectiveSearchEl.getBoundingClientRect())
      ? effectiveSearchEl.getBoundingClientRect()
      : null;

    const initialAllBtns = collectRowButtons(null);
    const refBtn = upgradeBtn || initialAllBtns.find(isUpgradeActionBtn) || null;
    const refBtnRect = refBtn && isVisibleRect(refBtn.getBoundingClientRect()) ? refBtn.getBoundingClientRect() : null;
    const rowAnchorRect = refBtnRect || searchRect || null;
    let allRowButtons = collectRowButtons(rowAnchorRect);

    // แยก plusBtnBoundary (รวมปุ่มที่ disabled ไว้ใช้กันช่องราคา) ออกจาก clickable plusBtn
    let plusBtnBoundary =
      allRowButtons.find(b => !isBtnDisabled(b) && isPlusSymbolBtn(b)) ||
      allRowButtons.find(isPlusSymbolBtn) ||
      null;
    let minusBtn = allRowButtons.find(isMinusSymbolBtn) || null;

    // Fallback: หาก slotRowEl แคบเกินไป (ไม่ครอบคลุม stepper ด้านขวา) ให้ลองสแกน parent 1 ชั้นเฉพาะปุ่มในแถวเดียวกันทางขวาของ searchRect
    if (!plusBtnBoundary && rowAnchorRect && slotRowEl.parentElement && slotRowEl.parentElement !== document.body) {
      const parentRect = slotRowEl.parentElement.getBoundingClientRect();
      if (isVisibleRect(parentRect) && parentRect.height <= 240) {
        const parentBtns = collectRowButtons(rowAnchorRect, slotRowEl.parentElement).filter(b => {
          const br = b.getBoundingClientRect();
          if (!isSameRowBand(br, rowAnchorRect, 28)) return false;
          if (searchRect && br.left < searchRect.right - 12) return false;
          return true;
        });
        if (parentBtns.length > 0) {
          for (const b of parentBtns) {
            if (!allRowButtons.includes(b)) allRowButtons.push(b);
          }
          plusBtnBoundary =
            parentBtns.find(b => !isBtnDisabled(b) && isPlusSymbolBtn(b)) ||
            parentBtns.find(isPlusSymbolBtn) ||
            null;
          if (!minusBtn) minusBtn = parentBtns.find(isMinusSymbolBtn) || null;
        }
      }
    }

    const isToRightOfPlus = (rect) => {
      const pr = plusBtnBoundary && plusBtnBoundary.isConnected ? plusBtnBoundary.getBoundingClientRect() : null;
      return Boolean(pr && rect && rect.left >= pr.right - 4);
    };
    const isBetweenMinusAndPlus = (rect) => {
      const pr = plusBtnBoundary && plusBtnBoundary.isConnected ? plusBtnBoundary.getBoundingClientRect() : null;
      const mr = minusBtn && minusBtn.isConnected ? minusBtn.getBoundingClientRect() : null;
      if (!pr || !rect) return false;
      if (!isSameRowBand(rect, pr, 26)) return false;
      if (rect.right > pr.left + 12) return false;
      if (mr && rect.left < mr.right - 12) return false;
      if (!mr && pr.left - rect.right > 140) return false;
      return true;
    };
    const hasSmallButtonOnRight = (rect) => allRowButtons.some(b => {
      if (isUpgradeActionBtn(b)) return false;
      const br = b.getBoundingClientRect();
      return isSameRowBand(br, rect, 24) && br.left >= rect.right - 8 && br.left <= rect.right + 48 && br.width <= 64;
    });
    const hasSmallButtonOnLeft = (rect) => allRowButtons.some(b => {
      if (isUpgradeActionBtn(b)) return false;
      const br = b.getBoundingClientRect();
      return isSameRowBand(br, rect, 24) && br.right <= rect.left + 8 && br.right >= rect.left - 48 && br.width <= 64;
    });

    // หาตัวแสดงจำนวน (รองรับทั้ง <input> และ <span>/<div>/<p>/<strong>/<b> ที่แสดงเลข "1" ใน [- 1 +])
    let stepperQtyInput = null;
    let stepperQtyDisplayEl = null;

    const narrowNumInputs = Array.from(
      slotRowEl.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')
    ).filter(inp => {
      if (OC.isOwnHelperElement(inp) || isInsideSearchEl(inp)) return false;
      const r = inp.getBoundingClientRect();
      if (!isVisibleRect(r) || r.width > 140) return false;
      if (rowAnchorRect && !isSameRowBand(r, rowAnchorRect, 34)) return false;
      if (searchRect && r.left < searchRect.right - 12) return false;
      if (isToRightOfPlus(r)) return false;
      return isQtyValueStr(inp.value);
    });
    if (narrowNumInputs.length > 0) {
      stepperQtyInput =
        narrowNumInputs.find(inp => isBetweenMinusAndPlus(inp.getBoundingClientRect())) ||
        narrowNumInputs.find(inp => hasSmallButtonOnLeft(inp.getBoundingClientRect()) && hasSmallButtonOnRight(inp.getBoundingClientRect())) ||
        narrowNumInputs.find(inp => hasSmallButtonOnRight(inp.getBoundingClientRect())) ||
        null;
    }

    if (!stepperQtyInput) {
      const narrowNumLeaves = Array.from(slotRowEl.querySelectorAll('span, div, p, strong, b')).filter(el => {
        if (OC.isOwnHelperElement(el) || isInsideSearchEl(el) || el.closest('button') || (el.children || []).length > 0) return false;
        const r = el.getBoundingClientRect();
        if (!isVisibleRect(r) || r.width > 140) return false;
        if (rowAnchorRect && !isSameRowBand(r, rowAnchorRect, 34)) return false;
        if (searchRect && r.left < searchRect.right - 12) return false;
        if (isToRightOfPlus(r)) return false;
        return isQtyValueStr(el.innerText || el.textContent);
      });
      if (narrowNumLeaves.length > 0) {
        stepperQtyDisplayEl =
          narrowNumLeaves.find(el => isBetweenMinusAndPlus(el.getBoundingClientRect())) ||
          narrowNumLeaves.find(el => hasSmallButtonOnLeft(el.getBoundingClientRect()) && hasSmallButtonOnRight(el.getBoundingClientRect())) ||
          narrowNumLeaves.find(el => hasSmallButtonOnRight(el.getBoundingClientRect())) ||
          null;
      }
    }

    const qtyAnchorEl = stepperQtyInput || stepperQtyDisplayEl;
    if (!plusBtnBoundary && qtyAnchorEl) {
      const ir = qtyAnchorEl.getBoundingClientRect();
      const rightBtns = allRowButtons.filter(b => {
        if (isUpgradeActionBtn(b)) return false;
        const br = b.getBoundingClientRect();
        return isSameRowBand(br, ir, 24) && br.left >= ir.right - 8 && br.left <= ir.right + 48 && br.width <= 64;
      });
      if (rightBtns.length > 0) {
        rightBtns.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        plusBtnBoundary = rightBtns[0];
      }
      if (!minusBtn) {
        const leftBtns = allRowButtons.filter(b => {
          if (isUpgradeActionBtn(b)) return false;
          const br = b.getBoundingClientRect();
          return isSameRowBand(br, ir, 24) && br.right <= ir.left + 8 && br.right >= ir.left - 48 && br.width <= 64;
        });
        if (leftBtns.length > 0) {
          leftBtns.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
          minusBtn = leftBtns[0];
        }
      }
    }

    // Fallback: หากพบปุ่ม "-" แต่ยังไม่พบปุ่ม "+" (เช่น ปุ่ม "+" เป็นไอคอน SVG) ให้หาปุ่มเล็กทางขวาในระยะ stepper
    if (!plusBtnBoundary && minusBtn) {
      const mr = minusBtn.getBoundingClientRect();
      const rightOfMinus = allRowButtons.filter(b => {
        if (b === minusBtn || isUpgradeActionBtn(b)) return false;
        const br = b.getBoundingClientRect();
        return isSameRowBand(br, mr, 24) && br.left >= mr.right + 16 && br.left <= mr.right + 160 && br.width <= 64;
      });
      if (rightOfMinus.length > 0) {
        rightOfMinus.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        plusBtnBoundary = rightOfMinus[0];
      }
    }

    // Fallback: ปุ่มขนาดเล็กที่อยู่ชิดด้านซ้ายของปุ่ม "+ อัพเกรด" บนแถวเดียวกันคือปุ่ม "+" ของ [- 1 +]
    if (!plusBtnBoundary && refBtnRect) {
      const leftOfUpgrade = allRowButtons.filter(b => {
        if (b === refBtn || isUpgradeActionBtn(b)) return false;
        const br = b.getBoundingClientRect();
        return isSameRowBand(br, refBtnRect, 24) && br.right <= refBtnRect.left + 4 && br.right >= refBtnRect.left - 50 && br.width <= 64;
      });
      if (leftOfUpgrade.length > 0) {
        leftOfUpgrade.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
        plusBtnBoundary = leftOfUpgrade[0];
      }
    }

    // Fallback สำหรับแถว DIY / สินค้าเพิ่มเติม (ไม่มีปุ่ม "+ อัพเกรด" แต่มีคู่ปุ่มเล็ก SVG [ - ] [ 1 ] [ + ] อยู่ซ้ายของช่องราคา)
    if (!plusBtnBoundary) {
      const smallBtns = allRowButtons
        .filter(b => {
          if (isUpgradeActionBtn(b)) return false;
          const br = b.getBoundingClientRect();
          if (br.width > 64 || br.height > 56) return false;
          if (searchRect && br.left < searchRect.right - 12) return false;
          return true;
        })
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

      // 1) หาคู่ปุ่มเล็ก 2 ปุ่มที่ห่างกันในระยะของช่องตัวเลข (20px - 150px) บนแถวเดียวกัน -> ซ้ายคือ "-", ขวาคือ "+"
      for (let i = 0; i < smallBtns.length - 1; i++) {
        const a = smallBtns[i];
        const b = smallBtns[i + 1];
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        const gap = br.left - ar.right;
        if (isSameRowBand(ar, br, 24) && gap >= 16 && gap <= 160) {
          if (!minusBtn) minusBtn = a;
          plusBtnBoundary = b;
          break;
        }
      }

      // 2) ถ้ายังไม่เจอคู่ ให้หาปุ่มเล็กที่อยู่ชิดด้านซ้ายของช่องราคา (เช่น ช่อง "2,290" ขวาสุดของแถว DIY)
      if (!plusBtnBoundary && smallBtns.length > 0) {
        const rightInputs = Array.from(
          slotRowEl.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')
        ).filter(inp => {
          if (OC.isOwnHelperElement(inp) || isInsideSearchEl(inp)) return false;
          const ir = inp.getBoundingClientRect();
          return isVisibleRect(ir) && ir.width >= 36 && ir.width <= 240 && (!searchRect || ir.left >= searchRect.right - 12);
        }).sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);

        if (rightInputs.length > 0) {
          const priceRect = rightInputs[0].getBoundingClientRect();
          const leftOfPrice = smallBtns.filter(b => {
            const br = b.getBoundingClientRect();
            return isSameRowBand(br, priceRect, 26) && br.right <= priceRect.left + 6 && br.right >= priceRect.left - 60;
          });
          if (leftOfPrice.length > 0) {
            leftOfPrice.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
            plusBtnBoundary = leftOfPrice[0];
          }
        }
      }
    }

    let plusBtn = (plusBtnBoundary && !isBtnDisabled(plusBtnBoundary)) ? plusBtnBoundary : null;

    const readCurrentQty = () => {
      // 1) อ่านจากช่องจำนวนที่อยู่ติดซ้ายของปุ่ม + โดยตรง (แม่นที่สุดสำหรับ [-][ 1 ][+])
      const prevSib = plusBtnBoundary?.previousElementSibling;
      if (prevSib && prevSib !== minusBtn && !prevSib.contains?.(minusBtn) && !isInsideSearchEl(prevSib)) {
        const sibInput = (prevSib.tagName === 'INPUT' ? prevSib : prevSib.querySelector?.('input:not([type="hidden"])')) || null;
        if (sibInput && !isInsideSearchEl(sibInput) && !isToRightOfPlus(sibInput.getBoundingClientRect())) {
          const sr = sibInput.getBoundingClientRect();
          if (isVisibleRect(sr) && sr.width <= 140 && isQtyValueStr(sibInput.value)) {
            const n = parseInt(String(sibInput.value || '').trim(), 10);
            if (Number.isFinite(n)) return { value: n, inputEl: sibInput, live: true };
          }
        }
        const sibText = (prevSib.innerText || prevSib.textContent || '').trim();
        if (isQtyValueStr(sibText)) {
          const sibNum = parseInt(sibText, 10);
          if (Number.isFinite(sibNum) && sibNum >= 0 && sibNum <= 99) {
            return { value: sibNum, inputEl: null, live: true };
          }
        }
      }
      if (stepperQtyInput && stepperQtyInput.isConnected && !isToRightOfPlus(stepperQtyInput.getBoundingClientRect()) && isQtyValueStr(stepperQtyInput.value)) {
        const n = parseInt(String(stepperQtyInput.value || '').trim(), 10);
        if (Number.isFinite(n)) return { value: n, inputEl: stepperQtyInput, live: true };
      }
      if (stepperQtyDisplayEl && stepperQtyDisplayEl.isConnected && !isToRightOfPlus(stepperQtyDisplayEl.getBoundingClientRect())) {
        const txt = (stepperQtyDisplayEl.innerText || stepperQtyDisplayEl.textContent || '').trim();
        if (isQtyValueStr(txt)) {
          const n = parseInt(txt, 10);
          if (Number.isFinite(n)) return { value: n, inputEl: null, live: true };
        }
      }
      const stepperParent = plusBtnBoundary?.parentElement || minusBtn?.parentElement || slotRowEl;
      const qtyInput = Array.from(
        stepperParent.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')
      ).find(inp => {
        if (OC.isOwnHelperElement(inp) || isInsideSearchEl(inp)) return false;
        const r = inp.getBoundingClientRect();
        if (!isVisibleRect(r) || r.width > 140 || isToRightOfPlus(r)) return false;
        if (!isQtyValueStr(inp.value)) return false;
        return plusBtnBoundary ? isBetweenMinusAndPlus(r) : (hasSmallButtonOnLeft(r) && hasSmallButtonOnRight(r));
      }) || null;
      if (qtyInput) {
        const n = parseInt(String(qtyInput.value || '').trim(), 10);
        if (Number.isFinite(n)) return { value: n, inputEl: qtyInput, live: true };
      }
      const leaves = Array.from(stepperParent.querySelectorAll('span, div, p, strong, b')).filter(el => {
        if (OC.isOwnHelperElement(el) || isInsideSearchEl(el) || el.closest('button') || el.children.length > 0) return false;
        const r = el.getBoundingClientRect();
        if (!isVisibleRect(r) || r.width > 140 || isToRightOfPlus(r)) return false;
        if (plusBtnBoundary ? !isBetweenMinusAndPlus(r) : !(hasSmallButtonOnLeft(r) && hasSmallButtonOnRight(r))) return false;
        return isQtyValueStr(el.innerText || el.textContent);
      });
      if (leaves.length > 0) {
        const n = parseInt((leaves[0].innerText || leaves[0].textContent || '').trim(), 10);
        if (Number.isFinite(n)) return { value: n, inputEl: null, live: true };
      }
      return { value: 1, inputEl: stepperQtyInput || null, live: false };
    };

    const initial = readCurrentQty();
    if (initial.live && initial.value >= qty) return true;

    // กรณีปุ่ม "+" เพิ่งปลดล็อกหลังเลือกสินค้าใน dropdown (React อัปเดตช้าเล็กน้อย) รอสั้นๆ 1 ครั้ง
    if (!plusBtn && plusBtnBoundary && isBtnDisabled(plusBtnBoundary)) {
      await delay(180);
      if (plusBtnBoundary.isConnected && !isBtnDisabled(plusBtnBoundary)) {
        plusBtn = plusBtnBoundary;
      }
    }

    let clickedPlus = false;
    let preferNativeClick = false;
    if (plusBtn && !isBtnDisabled(plusBtn)) {
      // จำกัดจำนวนคลิกสูงสุดไม่เกิน (qty - initial.value) เพื่อไม่ให้กดเกินเด็ดขาดแม้ DOM อ่านค่าไม่ออก
      const maxClicks = Math.max(1, Math.min(20, qty - (initial.live ? initial.value : 1)));
      for (let step = 0; step < maxClicks; step++) {
        const cur = readCurrentQty();
        if (cur.live && cur.value >= qty) return true;
        if (isBtnDisabled(plusBtn)) break;
        const beforeVal = cur.live ? cur.value : null;
        if (preferNativeClick && typeof plusBtn.click === 'function') {
          plusBtn.click();
        } else {
          clickStepperButton(plusBtn);
        }
        clickedPlus = true;
        await delay(180);
        // หากคลิกด้วย synthetic MouseEvent แล้วเลขยังไม่ขยับ ลอง native .click() ซ้ำ 1 ครั้งและจำไว้ใช้ในรอบถัดไป
        if (!preferNativeClick && beforeVal !== null && typeof plusBtn.click === 'function' && !isBtnDisabled(plusBtn)) {
          const checkAfter = readCurrentQty();
          if (checkAfter.live && checkAfter.value === beforeVal) {
            preferNativeClick = true;
            plusBtn.click();
            await delay(160);
          }
        }
      }
    }

    const after = readCurrentQty();
    if (after.live && after.value === qty) return true;

    // Fallback: พิมพ์ตัวเลขลงช่อง stepper input โดยตรง (เฉพาะช่องที่แก้ไขได้) แล้วตรวจสอบว่าค่าติดจริง
    const editableInput = after.inputEl || stepperQtyInput;
    if (editableInput && editableInput.isConnected && !editableInput.disabled && !editableInput.readOnly) {
      setNativeInputValue(editableInput, String(qty), 'instant');
      editableInput.dispatchEvent(new Event('blur', { bubbles: true }));
      await delay(120);
      const afterInput = readCurrentQty();
      if (afterInput.live) return afterInput.value === qty;
      return String(editableInput.value || '').trim() === String(qty);
    }

    const finalOk = after.live ? after.value === qty : clickedPlus;
    console.info('[OneClick Stepper]', {
      targetQty: qty,
      initial,
      after,
      hasPlusBtn: Boolean(plusBtn),
      plusDisabled: Boolean(plusBtnBoundary?.disabled),
      clickedPlus,
      finalOk,
      rowBtnCount: allRowButtons.length
    });
    return finalOk;
  }

  async function switchOrderFormMode(targetLabelTexts) {
    const targetList = (Array.isArray(targetLabelTexts) ? targetLabelTexts : [targetLabelTexts])
      .map(normalizeSpecText)
      .filter(Boolean);
    const isDiyTarget = targetList.some(t => t.includes('จัดสเปกเอง') || t.includes('จัดสเปคเอง'));

    const findModeLabel = (texts) => {
      const matchEl = (selector, skipButtonAncestor) => Array.from(document.querySelectorAll(selector)).find(el => {
        if (OC.isOwnHelperElement(el)) return false;
        if (skipButtonAncestor && el.closest('button')) return false;
        const t = normalizeSpecText(el.innerText || el.textContent || '');
        if (!texts.includes(t)) return false;
        if (!isVisibleRect(el.getBoundingClientRect())) return false;
        const hasNested = Array.from(el.children || []).some(
          ch => texts.includes(normalizeSpecText(ch.innerText || ch.textContent || '')) && isVisibleRect(ch.getBoundingClientRect())
        );
        return !hasNested;
      }) || null;

      return matchEl('label, span, div, p, [role="radio"]', true) || matchEl('button, [role="radio"]', false);
    };

    const findConfirmModalButton = () => {
      const isConfirmText = (txt) => txt === 'ตกลง' || txt === 'ยืนยัน';
      const modalSelectors =
        '.swal2-container button.swal2-confirm, ' +
        '.swal2-container button, [role="dialog"] button, [class*="modal"] button, ' +
        '.swal2-container [role="button"], [role="dialog"] [role="button"], [class*="modal"] [role="button"]';

      const matchBtns = (selector, exactOnly = false) => Array.from(document.querySelectorAll(selector)).filter(b => {
        if (OC.isOwnHelperElement(b) || b.disabled) return false;
        const t = normalizeSpecText(b.innerText || b.textContent || '');
        if (exactOnly ? t !== 'ตกลง' : !isConfirmText(t)) return false;
        return isVisibleRect(b.getBoundingClientRect());
      });

      const modalBtns = matchBtns(modalSelectors, false);
      if (modalBtns.length > 0) return modalBtns[modalBtns.length - 1];

      const fallbackBtns = matchBtns('button, [role="button"]', true);
      return fallbackBtns.length > 0 ? fallbackBtns[fallbackBtns.length - 1] : null;
    };

    const isConfirmModalOpen = () => {
      if (findConfirmModalButton()) return true;
      return Array.from(document.querySelectorAll('.swal2-container, .swal2-popup, [role="dialog"]')).some(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const txt = normalizeSpecText(el.innerText || el.textContent || '');
        return txt.includes('เปลี่ยนฟอร์มใบสั่งซื้อ') && isVisibleRect(el.getBoundingClientRect());
      });
    };

    const isAlreadyInDiy = () => {
      if (isConfirmModalOpen()) return false;

      const proComsetLabel = findModeLabel(['โปรคอมเซต', 'โปรคอมเซ็ต']);
      const proComsetRadio = proComsetLabel ? findAssociatedToggleInput(proComsetLabel, 'input[type="radio"]') : null;
      if (proComsetRadio && proComsetRadio.checked) return false;

      const diyLabelNow = findModeLabel(['จัดสเปกเอง', 'จัดสเปคเอง']);
      const diyRadioNow = diyLabelNow ? findAssociatedToggleInput(diyLabelNow, 'input[type="radio"]') : null;

      let hasProComsetSearch = false;
      let hasSelectCpu = false;
      let hasSelectMainboard = false;
      let hasUpgradeBtn = false;

      const nodes = document.querySelectorAll('input, textarea, span, div, p, button, label');
      for (const el of nodes) {
        if (OC.isOwnHelperElement(el)) continue;
        const ph = normalizeSpecText(el.getAttribute?.('placeholder') || el.placeholder || el.innerText || el.textContent || '');
        if (!ph || ph.length > 60) continue;
        if (!isVisibleRect(el.getBoundingClientRect())) continue;

        if (ph.includes('ค้นหาโปรคอมเซต')) {
          hasProComsetSearch = true;
          break;
        }
        if (ph === 'เลือก cpu') hasSelectCpu = true;
        else if (ph === 'เลือก mainboard') hasSelectMainboard = true;
        else if (
          (el.tagName === 'BUTTON' || el.getAttribute?.('role') === 'button') &&
          (ph.includes('อัพเกรด') || ph.includes('อัปเกรด'))
        ) {
          hasUpgradeBtn = true;
        }
      }

      if (hasProComsetSearch || hasUpgradeBtn) return false;
      if (hasSelectCpu && hasSelectMainboard) return true;
      if (diyRadioNow && diyRadioNow.checked && (hasSelectCpu || hasSelectMainboard)) return true;
      return false;
    };

    if (isDiyTarget && isAlreadyInDiy()) return true;

    // รอปุ่ม radio โหมดฟอร์ม (เผื่อ SPA กำลัง mount)
    let radioLabel = null;
    const findStart = Date.now();
    while (Date.now() - findStart < 2000) {
      radioLabel = findModeLabel(targetList);
      if (radioLabel) break;
      await delay(150);
    }
    if (!radioLabel) return false;

    radioLabel.scrollIntoView({ behavior: 'instant', block: 'center' });
    const radioInput = findAssociatedToggleInput(radioLabel, 'input[type="radio"]');
    const closestLabel = radioLabel.closest ? radioLabel.closest('label, [role="radio"]') : null;

    // สร้างลำดับเป้าหมายคลิก: หาก <input type="radio"> มองเห็นให้ลองก่อน มิฉะนั้นคลิก <label> ก่อน และสลับลองอีกตัวหาก modal ยังไม่เปิด
    const clickTargets = [];
    const pushTarget = (el) => {
      if (el && !clickTargets.includes(el)) clickTargets.push(el);
    };
    const radioInputVisible = Boolean(radioInput && isVisibleRect(radioInput.getBoundingClientRect()));
    if (radioInputVisible) {
      pushTarget(radioInput);
      pushTarget(closestLabel);
      pushTarget(radioLabel);
    } else {
      pushTarget(closestLabel);
      pushTarget(radioLabel);
      pushTarget(radioInput);
    }

    let nextTargetIdx = 0;
    let lastClickAt = Date.now();
    triggerRealClick(clickTargets[nextTargetIdx++]);

    // รอ Modal ยืนยัน "เปลี่ยนฟอร์มใบสั่งซื้อ" (SweetAlert2) แล้วกดปุ่ม "ตกลง"
    let confirmedModal = false;
    const confirmStart = Date.now();
    while (Date.now() - confirmStart < 3500) {
      await delay(150);
      const confirmBtn = findConfirmModalButton();
      if (confirmBtn) {
        await delay(80);
        triggerRealClick(confirmBtn);
        confirmedModal = true;

        // รอให้ Modal ปิดจริง (ถ้ายังค้างหลัง 400ms ให้คลิก "ตกลง" ซ้ำอีกครั้ง)
        const closeStart = Date.now();
        let retriedConfirm = false;
        while (Date.now() - closeStart < 2500) {
          await delay(150);
          if (!isConfirmModalOpen()) break;
          if (!retriedConfirm && Date.now() - closeStart >= 400) {
            retriedConfirm = true;
            const retryBtn = findConfirmModalButton();
            if (retryBtn) triggerRealClick(retryBtn);
          }
        }
        break;
      }

      if (isDiyTarget && isAlreadyInDiy()) return true;

      // หากคลิกเป้าแรกแล้วผ่านไป ~600ms แต่ modal ยังไม่เด้งและฟอร์มยังไม่สลับ -> ลองคลิกเป้าถัดไป (เช่น label แทน input)
      if (nextTargetIdx < clickTargets.length && Date.now() - lastClickAt >= 600) {
        lastClickAt = Date.now();
        triggerRealClick(clickTargets[nextTargetIdx++]);
      }
    }

    // รอจน Modal ปิดสนิทและฟอร์มจัดสเปกเองเรนเดอร์ครบ
    const waitStart = Date.now();
    while (Date.now() - waitStart < 4000) {
      await delay(180);
      if (isConfirmModalOpen()) {
        const leftoverBtn = findConfirmModalButton();
        if (leftoverBtn) triggerRealClick(leftoverBtn);
        continue;
      }
      if (!isDiyTarget) return confirmedModal || true;
      if (isAlreadyInDiy()) return true;
    }
    return isDiyTarget ? isAlreadyInDiy() : confirmedModal;
  }

  function findDiySlotRow(categoryName) {
    const targetUpper = normalizeSpecText(categoryName).toUpperCase();
    const targetNorm = normalizeSpecText(categoryName);
    if (!targetUpper) return null;

    const aliasMap = {
      'GRAPHIC CARD': ['GRAPHIC CARD', 'VGA'],
      'STORAGE': ['STORAGE', 'M.2', 'SSD', 'HARDDISK']
    };
    const matchUppers = aliasMap[targetUpper] || [targetUpper];
    const matchNorms = matchUppers.map(u => u.toLowerCase());
    const stripLabelSuffix = (s) => normalizeSpecText(s).replace(/\s*[*:]\s*$/, '').toUpperCase();

    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el) || el.closest('button')) return false;
      const txt = stripLabelSuffix(el.innerText || el.textContent || '');
      if (!matchUppers.includes(txt)) return false;
      const r = el.getBoundingClientRect();
      if (!isVisibleRect(r)) return false;
      const hasNested = Array.from(el.children || []).some(
        ch => matchUppers.includes(stripLabelSuffix(ch.innerText || ch.textContent || '')) && isVisibleRect(ch.getBoundingClientRect())
      );
      return !hasNested;
    });

    const inputSel = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, [role="combobox"], [class*="select"]';
    const isDiyPlaceholder = (txt) => matchNorms.some(n => txt === `เลือก ${n}`);
    const allCategoryUppers = new Set([
      'CPU', 'MAINBOARD', 'GRAPHIC CARD', 'VGA', 'MEMORY', 'STORAGE', 'M.2', 'SSD', 'HARDDISK',
      'POWER SUPPLY', 'CASE', 'COOLING SYSTEM', 'MONITOR', 'ACCESSORY'
    ]);

    for (const lbl of labels) {
      const lr = lbl.getBoundingClientRect();
      let cur = lbl.parentElement;
      for (let depth = 0; depth < 5 && cur && cur !== document.body; depth++) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 320 && r.height >= 36 && r.height <= 220) {
          let candidates = Array.from(cur.querySelectorAll(inputSel)).filter(el => {
            if (OC.isOwnHelperElement(el) || el.disabled) return false;
            const er = el.getBoundingClientRect();
            return er.width >= 150 && er.height >= 24 && er.height <= 72;
          });

          // Fallback: custom Tailwind dropdown <div>/<button> ที่ไม่มี role="combobox" หรือ class*="select"
          if (candidates.length === 0) {
            candidates = Array.from(cur.querySelectorAll('div, button, span')).filter(el => {
              if (OC.isOwnHelperElement(el) || el.disabled || el === lbl || el.contains?.(lbl) || lbl.contains?.(el)) return false;
              const er = el.getBoundingClientRect();
              if (er.width < 150 || er.height < 24 || er.height > 72) return false;
              const txt = normalizeSpecText(el.innerText || el.textContent || '');
              if (isDiyPlaceholder(txt) || txt.startsWith('เลือก ')) return true;
              return txt.length >= 4 && Math.abs(er.top - lr.top) <= 48;
            });
          }

          if (candidates.length >= 1) {
            // เลือกช่องที่ตรง placeholder "เลือก <CATEGORY>" ก่อน รองลงมาคืออยู่ในแนวแถวเดียวกับ label และกว้างที่สุด
            candidates.sort((a, b) => {
              const pa = normalizeSpecText(a.getAttribute?.('placeholder') || a.placeholder || a.innerText || a.textContent || '');
              const pb = normalizeSpecText(b.getAttribute?.('placeholder') || b.placeholder || b.innerText || b.textContent || '');
              const ma = Number(isDiyPlaceholder(pa));
              const mb = Number(isDiyPlaceholder(pb));
              if (ma !== mb) return mb - ma;
              const bandA = Number(Math.abs(a.getBoundingClientRect().top - lr.top) <= 48);
              const bandB = Number(Math.abs(b.getBoundingClientRect().top - lr.top) <= 48);
              if (bandA !== bandB) return bandB - bandA;
              return b.getBoundingClientRect().width - a.getBoundingClientRect().width;
            });
            // หากกรอบ cur คลุมแค่ label + searchEl (ยังไม่มีปุ่ม stepper หรือช่องราคาทางขวา) ให้ขยับขึ้นไปแถวเต็มโดยไม่กินหลายหมวด
            const pickedSearch = candidates[0];
            const pickedRect = pickedSearch.getBoundingClientRect();
            const hasRowControls = (container) => {
              const hasRightControlBtn = Array.from(container.querySelectorAll('button, [role="button"], span, div')).some(b => {
                if (OC.isOwnHelperElement(b) || b === pickedSearch || pickedSearch.contains?.(b)) return false;
                const br = b.getBoundingClientRect();
                if (!isVisibleRect(br)) return false;
                const bt = (b.innerText || b.textContent || '').replace(/\s+/g, '').trim();
                const isStepperSym = bt === '+' || bt === '＋' || bt === '-' || bt === '−' || bt === '–' || bt === '—';
                if (isStepperSym && br.width <= 64 && br.height <= 56) return true;
                if (b.tagName === 'BUTTON' || b.getAttribute?.('role') === 'button') {
                  return br.left >= pickedRect.right - 8;
                }
                return false;
              });
              if (hasRightControlBtn) return true;
              return Array.from(container.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])')).some(inp => {
                if (OC.isOwnHelperElement(inp) || inp === pickedSearch || pickedSearch.contains?.(inp) || inp.contains?.(pickedSearch)) return false;
                const ir = inp.getBoundingClientRect();
                return isVisibleRect(ir) && ir.left >= pickedRect.right - 8;
              });
            };
            const hasOtherCategoryLabel = (container) => Array.from(container.querySelectorAll('label, div, span, p')).some(el => {
              if (el === lbl || el.contains?.(lbl) || lbl.contains?.(el) || OC.isOwnHelperElement(el) || el.closest('button')) return false;
              const t = stripLabelSuffix(el.innerText || el.textContent || '');
              if (!allCategoryUppers.has(t) || matchUppers.includes(t)) return false;
              return isVisibleRect(el.getBoundingClientRect());
            });
            let resolvedRow = cur;
            if (!hasRowControls(resolvedRow)) {
              let up = resolvedRow.parentElement;
              for (let extra = 0; extra < 3 && up && up !== document.body; extra++) {
                const ur = up.getBoundingClientRect();
                if (!isVisibleRect(ur) || ur.height > 220) break;
                if (hasOtherCategoryLabel(up)) break;
                if (hasRowControls(up)) {
                  resolvedRow = up;
                  break;
                }
                up = up.parentElement;
              }
            }
            return { labelEl: lbl, rowEl: resolvedRow, searchEl: pickedSearch };
          }
        }
        cur = cur.parentElement;
      }
    }

    // Fallback สุดท้าย: หาจาก placeholder "เลือก <CATEGORY>" โดยตรงแล้วเดินขึ้นหาแถว
    const directSearch = Array.from(document.querySelectorAll(`${inputSel}, div, button, span`)).find(el => {
      if (OC.isOwnHelperElement(el) || el.disabled) return false;
      const ph = normalizeSpecText(el.getAttribute?.('placeholder') || el.placeholder || el.innerText || el.textContent || '');
      if (!isDiyPlaceholder(ph)) return false;
      const er = el.getBoundingClientRect();
      return er.width >= 150 && er.height >= 24 && er.height <= 72;
    });
    if (directSearch) {
      let cur = directSearch.parentElement;
      for (let depth = 0; depth < 5 && cur && cur !== document.body; depth++) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 320 && r.height >= 36 && r.height <= 220) {
          return { labelEl: null, rowEl: cur, searchEl: directSearch };
        }
        cur = cur.parentElement;
      }
      return { labelEl: null, rowEl: directSearch.parentElement || directSearch, searchEl: directSearch };
    }

    return null;
  }

  async function applyAdditionalProducts(additionalItems, warnings, trace) {
    const usedAdditionalEls = new Set();
    for (const item of additionalItems) {
      const name = String(item?.name || '').trim();
      const barcode = String(item?.barcode || '').trim();
      const quantity = Number(item?.quantity ?? item?.qty) || 1;
      if (!name) continue;

      const isEmptyExtraEl = (el) => {
        const val = normalizeSpecText(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? (el.value || '') : (el.innerText || ''));
        return !val || val.startsWith('เลือก') || val.startsWith('ค้นหา') || val.startsWith('สินค้าเพิ่มเติม');
      };

      const existingRows = findAdditionalProductRows();
      let targetRow = existingRows.find(r => !usedAdditionalEls.has(r.searchEl) && isEmptyExtraEl(r.searchEl));

      if (!targetRow) {
        const addBtn = findAddExtraProductButton();
        if (!addBtn) {
          warnings.push('ไม่พบปุ่มเพิ่มสินค้าเพิ่มเติม');
          trace.push({ category: 'ADDITIONAL', name, status: 'no_add_btn' });
          break;
        }
        addBtn.scrollIntoView({ behavior: 'instant', block: 'center' });
        triggerRealClick(addBtn);

        const startedAt = Date.now();
        while (Date.now() - startedAt < 2500) {
          await delay(180);
          const nowRows = findAdditionalProductRows();
          targetRow = nowRows.find(r => !existingRows.some(er => er.searchEl === r.searchEl) && !usedAdditionalEls.has(r.searchEl)) ||
            nowRows.find(r => !usedAdditionalEls.has(r.searchEl) && isEmptyExtraEl(r.searchEl));
          if (targetRow) break;
        }
      }

      if (!targetRow) {
        warnings.push('เปิดช่องสินค้าเพิ่มเติมไม่ได้');
        trace.push({ category: 'ADDITIONAL', name, status: 'no_extra_row' });
        continue;
      }

      usedAdditionalEls.add(targetRow.searchEl);
      const isShirtItem = Boolean(item?.isShirt) || isShirtStockItem(name);
      const selected = await selectUpgradeDropdownOption(targetRow.searchEl, name, barcode);
      if (typeof item?.forcePrice === 'number') {
        await delay(120);
        fillRowUnitPriceInput(targetRow.rowEl, targetRow.searchEl, item.forcePrice, true);
        if (!selected && !isShirtItem) {
          warnings.push(`สินค้าเพิ่ม: ${name} (ไม่พบในรายการ/สต็อก 0)`);
        }
      } else if (!selected) {
        const unitPrice = computeFallbackUnitPrice(item);
        const priceFilled = unitPrice > 0 ? fillRowUnitPriceInput(targetRow.rowEl, targetRow.searchEl, unitPrice) : false;
        if (!isShirtItem) {
          warnings.push(priceFilled ? 'ใส่ชื่อ+ราคาสินค้าเพิ่มเติม (ไม่มีในรายการ)' : 'หาสินค้าเพิ่มเติมไม่เจอ');
        }
      }

      let qtyOk = true;
      if (quantity > 1) {
        qtyOk = await setSlotQuantityStepper(targetRow.rowEl, quantity, null, targetRow.searchEl);
        if (!qtyOk) {
          warnings.push(`เช็กจำนวนสินค้าเพิ่มเติม (${quantity} ชิ้น)`);
          recordQtyAlert('ADDITIONAL', name, quantity, targetRow.rowEl, targetRow.labelEl);
        }
      }
      trace.push({ category: 'ADDITIONAL', name, quantity, status: selected ? 'ok' : 'not_found', qtyOk });
    }
  }

  async function applyDiySpecItems(items) {
    if (!Array.isArray(items) || items.length === 0) return [];
    const warnings = [];
    const trace = [];

    await delay(300);

    const mainItems = items.filter(u => !u?.isAdditional);
    const additionalItems = items.filter(u => Boolean(u?.isAdditional));

    for (const item of mainItems) {
      const category = String(item?.category || '').toUpperCase();
      const name = String(item?.name || '').trim();
      const barcode = String(item?.barcode || '').trim();
      const quantity = Number(item?.quantity ?? item?.qty) || 1;
      if (!name || !category) continue;

      const slot = findDiySlotRow(category);
      if (!slot) {
        warnings.push(`ไม่พบช่อง ${category}`);
        trace.push({ category, name, status: 'no_diy_slot' });
        continue;
      }

      const selected = await selectUpgradeDropdownOption(slot.searchEl, name, barcode);
      if (!selected) {
        const unitPrice = computeFallbackUnitPrice(item);
        const priceFilled = unitPrice > 0 ? fillRowUnitPriceInput(slot.rowEl, slot.searchEl, unitPrice) : false;
        warnings.push(priceFilled ? `ใส่ชื่อ+ราคา ${category} (ไม่มีในรายการ)` : `หา ${category} ไม่เจอ`);
      }

      let qtyOk = true;
      if (quantity > 1) {
        // รอ React อัปเดตแถวหลังเลือกสินค้าจาก Dropdown ก่อนกดปุ่ม +
        await delay(260);
        const freshSlot = findDiySlotRow(category);
        const slotRowConnected = Boolean(slot.rowEl && slot.rowEl.isConnected);
        const freshRowConnected = Boolean(freshSlot?.rowEl && freshSlot.rowEl.isConnected);
        let activeRowEl = freshRowConnected ? freshSlot.rowEl : slot.rowEl;
        if (slotRowConnected && freshRowConnected && slot.rowEl !== freshSlot.rowEl) {
          const slotW = slot.rowEl.getBoundingClientRect().width;
          const freshW = freshSlot.rowEl.getBoundingClientRect().width;
          if (slot.rowEl.contains(freshSlot.rowEl) || slotW > freshW + 20) {
            activeRowEl = slot.rowEl;
          }
        }
        const activeSearchEl = (freshSlot?.searchEl && freshSlot.searchEl.isConnected)
          ? freshSlot.searchEl
          : slot.searchEl;
        const activeLabelEl = (freshSlot?.labelEl && freshSlot.labelEl.isConnected)
          ? freshSlot.labelEl
          : slot.labelEl;
        qtyOk = await setSlotQuantityStepper(activeRowEl, quantity, null, activeSearchEl);
        if (!qtyOk) {
          warnings.push(`เช็กจำนวน ${category} (${quantity} ชิ้น)`);
          recordQtyAlert(category, name, quantity, activeRowEl, activeLabelEl);
        }
      }
      trace.push({ category, name, quantity, status: selected ? 'ok' : 'not_found', qtyOk });
    }

    if (additionalItems.length > 0) {
      await applyAdditionalProducts(additionalItems, warnings, trace);
    }

    console.info('[OneClick IU] applyDiySpecItems:', { count: items.length, warnings, trace });
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({
          lastIuUpgradeDebug: { at: Date.now(), mode: 'diy', count: items.length, warnings, trace }
        });
      }
    } catch (_) {}
    return warnings;
  }

  async function applyOrderUpgrades(upgrades) {
    if (!Array.isArray(upgrades) || upgrades.length === 0) return [];
    const warnings = [];
    const trace = [];

    // รอให้รายการชิ้นส่วนของเซตคอม (MEMORY, COOLING SYSTEM, MONITOR ฯลฯ) โหลดหลังเลือกโปรคอมเซต
    await delay(420);

    const usedUpgradeInputs = new Set();
    const slotUpgrades = upgrades.filter(u => !u?.isAdditional);
    const additionalItems = upgrades.filter(u => Boolean(u?.isAdditional));

    // 1) รายการอัปเกรด / ทดแทนชิ้นส่วน (Section 2 -> กด + อัพเกรด ในหมวดนั้นๆ)
    for (const item of slotUpgrades) {
      const category = String(item?.category || 'ACCESSORY').toUpperCase();
      const name = String(item?.name || '').trim();
      const barcode = String(item?.barcode || '').trim();
      const quantity = Number(item?.quantity ?? item?.qty) || 1;
      if (!name) continue;

      const slot = findComponentSlotRow(category);
      if (!slot) {
        warnings.push(`ไม่พบหมวด ${category}`);
        trace.push({ category, name, status: 'no_slot' });
        continue;
      }

      const isEmptyUpgradeEl = (el) => {
        const val = normalizeSpecText(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? (el.value || '') : (el.innerText || ''));
        const catNorm = normalizeSpecText(category);
        return !val || val === `อัพเกรด ${catNorm}` || val === `อัปเกรด ${catNorm}`;
      };

      const existingInputs = findUpgradeInputsForCategory(category, slot);
      let targetInput = existingInputs.find(inp => !usedUpgradeInputs.has(inp) && isEmptyUpgradeEl(inp));

      if (!targetInput) {
        const comboSnapSel = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, [role="combobox"], [class*="select-selector"]';
        const beforeAll = new Set(Array.from(document.querySelectorAll(comboSnapSel)));
        const btnTop = slot.upgradeBtn.getBoundingClientRect().top;

        slot.upgradeBtn.scrollIntoView({ behavior: 'instant', block: 'center' });
        triggerRealClick(slot.upgradeBtn);

        const startedAt = Date.now();
        while (Date.now() - startedAt < 2500) {
          await delay(180);
          const nowInputs = findUpgradeInputsForCategory(category, slot);
          targetInput = nowInputs.find(inp => !existingInputs.includes(inp) && !usedUpgradeInputs.has(inp)) ||
            nowInputs.find(inp => !usedUpgradeInputs.has(inp) && isEmptyUpgradeEl(inp));
          if (targetInput) break;

          // Diff fallback: หา input/combobox ที่เพิ่งถูกสร้างใหม่ใกล้ใต้ปุ่ม + อัพเกรด
          const newlyAdded = Array.from(document.querySelectorAll(comboSnapSel)).filter(el => {
            if (beforeAll.has(el) || usedUpgradeInputs.has(el) || OC.isOwnHelperElement(el) || el.disabled) return false;
            const r = el.getBoundingClientRect();
            const box = el.closest?.('[role="combobox"], [class*="select-selector"], [class*="select"]');
            const effW = box ? Math.max(r.width, box.getBoundingClientRect().width) : r.width;
            const effTop = r.height >= 16 ? r.top : (box ? box.getBoundingClientRect().top : r.top);
            return effW >= 140 && effTop >= btnTop - 10 && effTop <= btnTop + 260;
          });
          if (newlyAdded.length > 0) {
            const picked = newlyAdded[0];
            const box = picked.closest?.('[role="combobox"], [class*="select-selector"], [class*="select"]');
            targetInput = (picked.getBoundingClientRect().width < 120 && box) ? box : picked;
            break;
          }
        }
      }

      if (!targetInput) {
        warnings.push(`เปิดช่องอัพเกรด ${category} ไม่ได้`);
        trace.push({ category, name, status: 'no_input' });
        continue;
      }

      usedUpgradeInputs.add(targetInput);
      const selected = await selectUpgradeDropdownOption(targetInput, name, barcode);
      if (!selected) {
        const unitPrice = computeFallbackUnitPrice(item);
        const priceFilled = unitPrice > 0 ? fillRowUnitPriceInput(slot.rowEl, targetInput, unitPrice) : false;
        warnings.push(priceFilled ? `ใส่ชื่อ+ราคา ${category} (ไม่มีในรายการ)` : `หาอัปเกรด ${category} ไม่เจอ`);
      }

      let qtyOk = true;
      if (quantity > 1) {
        qtyOk = await setSlotQuantityStepper(slot.rowEl, quantity, slot.upgradeBtn, slot.originalInput || null);
        if (!qtyOk) {
          warnings.push(`เช็กจำนวน ${category} (${quantity} ชิ้น)`);
          recordQtyAlert(category, name, quantity, slot.rowEl, slot.labelEl);
        }
      }
      trace.push({ category, name, quantity, status: selected ? 'ok' : 'not_found', qtyOk });
    }

    // 2) อุปกรณ์เสริม และ สินค้าอิสระ (Section 3 -> กด "+ เพิ่มสินค้าเพิ่มเติม" ทีละชิ้น)
    await applyAdditionalProducts(additionalItems, warnings, trace);

    console.info('[OneClick IU] applyOrderUpgrades:', { count: upgrades.length, warnings, trace });
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({
          lastIuUpgradeDebug: { at: Date.now(), count: upgrades.length, warnings, trace }
        });
      }
    } catch (_) {}
    return warnings;
  }

  async function executeFormFill(order, forcedChannel = null) {
    const channelToUse = forcedChannel || order.channel || 'Shopee';
    const isDiyMode = order.specMode === 'diy';
    const warnings = [];

    // ขั้นตอน 0 (เฉพาะจัดสเปคคอม DIY): สลับฟอร์มเป็น "จัดสเปกเอง" และกด "ตกลง" ก่อนกรอกข้อมูลลูกค้า (เพราะการสลับฟอร์มจะล้างข้อมูลทั้งหมด)
    if (isDiyMode) {
      const switched = await switchOrderFormMode(['จัดสเปกเอง', 'จัดสเปคเอง']);
      if (!switched) {
        warnings.push('สลับฟอร์มเป็นจัดสเปกเองไม่สำเร็จ');
      }
    }

    // ขั้นตอน 1: กรอกข้อมูลลูกค้า
    const channelSelected = await selectOrderChannel(channelToUse);
    if (!channelSelected) {
      warnings.push(`ไม่พบช่องทาง ${channelToUse}`);
    }

    const contactInput = findInputByLabel('ชื่อผู้ติดต่อ');
    if (order.orderId) {
      if (contactInput) {
        setNativeInputValue(contactInput, order.orderId);
      } else {
        warnings.push('ไม่พบช่องชื่อผู้ติดต่อ');
      }
    } else {
      warnings.push('ไม่พบเลขออเดอร์');
    }

    const firstNameInput = findInputByLabel('ชื่อ', ['นามสกุล', 'ชื่อผู้ติดต่อ']);
    if (firstNameInput && order.buyerId) {
      setNativeInputValue(firstNameInput, order.buyerId);
    }

    // กรอกเลข SB ลงช่อง "หมายเหตุ" เมื่อมีเลข SB (ต่อท้ายถ้ามีข้อความอื่นอยู่แล้ว ไม่ให้ซ้ำ)
    const cleanSbForNote = String(order.sbCode || '').trim().toUpperCase();
    if (cleanSbForNote) {
      const noteInput =
        findInputByLabel('หมายเหตุ') ||
        Array.from(document.querySelectorAll('textarea[placeholder*="หมายเหตุ"], input[placeholder*="หมายเหตุ"]'))
          .find(el => isVisibleRect(el.getBoundingClientRect()));
      if (noteInput) {
        const curNote = String(noteInput.value || '').trim();
        if (!curNote) {
          setNativeInputValue(noteInput, cleanSbForNote);
        } else if (!curNote.toUpperCase().includes(cleanSbForNote)) {
          setNativeInputValue(noteInput, `${curNote}\n${cleanSbForNote}`);
        }
      }
    }

    // ขั้นตอน 2: หากมีข้อมูลใบกำกับภาษี -> กรอกส่วนใบกำกับภาษี
    const hasTax = OC.hasValidTaxInvoice(order.taxInvoice);
    let taxResult = null;
    if (hasTax) {
      taxResult = await fillTaxInvoiceSection(order.taxInvoice);
      if (taxResult && taxResult.warning) {
        warnings.push(taxResult.warning);
      }
    }

    // ขั้นตอน 3: กรอกข้อมูลเซ็ตคอมพิวเตอร์ (หรือจัดสเปคเอง DIY) จำนวนชุด และราคา
    activeStockAlerts = [];
    activeQtyAlerts = [];
    if (Array.isArray(order.admetaStockAlerts)) {
      for (const alert of order.admetaStockAlerts) {
        if (alert && alert.name && (alert.stock === 0 || alert.stock === 1)) {
          recordStockAlert(alert.name, alert.stock, 'admeta', alert.category || '');
        }
      }
    }
    const effectiveUpgrades = buildEffectiveUpgrades(order);
    console.info('[OneClick IU] order upgrades payload:', {
      sbCode: order.sbCode || '',
      specMode: order.specMode || 'preset',
      baseIncome: order.baseIncome || '',
      upgradeTotalDelta: order.upgradeTotalDelta || 0,
      income: order.income || '',
      upgrades: effectiveUpgrades
    });

    if (isDiyMode) {
      if (effectiveUpgrades.length > 0) {
        const diyWarnings = await applyDiySpecItems(effectiveUpgrades);
        if (diyWarnings.length > 0) {
          warnings.push(...diyWarnings);
        }
      } else {
        warnings.push('ไม่พบรายการสินค้าในสเปค DIY');
      }
    } else {
      if (Array.isArray(order.extraComsetCodes) && order.extraComsetCodes.length > 0) {
        warnings.push(`มีเซตคอมหลายรุ่น: ${order.extraComsetCodes.join(', ')}`);
      }

      if (order.setName) {
        const matched = await fillProComsetSearchSelect(order.setName);
        if (!matched) warnings.push(`ไม่พบเซต ${order.setName}`);
      } else {
        warnings.push('ไม่พบรหัสเซต');
      }

      // เพิ่มรายการอัปเกรด / ซื้อเพิ่ม / ทดแทนจาก Admeta SpecBuddy หรือคีย์ลัด +KB จากหมายเหตุผู้ขาย
      if (effectiveUpgrades.length > 0) {
        const upgradeWarnings = await applyOrderUpgrades(effectiveUpgrades);
        if (upgradeWarnings.length > 0) {
          warnings.push(...upgradeWarnings);
        }
      }
    }

    const qty = Number(order.quantity) || 1;
    let qtyFilled = true;
    if (qty > 1) {
      qtyFilled = await fillOrderQuantityWithWait(qty, 500);
      warnings.push(qtyFilled ? `จำนวน ${qty} ชุด` : `เช็กช่องจำนวนชุด (${qty} ชุด)`);
    }

    await selectQuickAssembleOption();

    if (order.income) {
      const priceResult = await fillOrderPrices(order.income);
      if (!priceResult.totalFilled && !priceResult.depositFilled) {
        warnings.push('ไม่พบช่องกรอกราคา');
      } else {
        if (!priceResult.totalFilled) warnings.push('เช็กช่องราคารวมทั้งหมด');
        if (!priceResult.depositFilled) warnings.push('เช็กช่องจ่ายมัดจำ');
      }
    } else {
      warnings.push('ไม่พบยอดเงิน');
    }

    // ยืนยันจำนวนชุดอีกครั้งหลังเลือกเซ็ตและกรอกราคาครบ (ป้องกันหน้าฟอร์มรีเซ็ตจำนวนเป็น 1)
    if (qty > 1) {
      const recheckQty = fillOrderQuantity(qty);
      if (!qtyFilled && recheckQty) {
        const idx = warnings.indexOf(`เช็กช่องจำนวนชุด (${qty} ชุด)`);
        if (idx >= 0) warnings[idx] = `จำนวน ${qty} ชุด`;
      }
    }

    // ยืนยันช่อง "ที่อยู่" ใบกำกับภาษีอีกครั้งหลังกรอกฟอร์มครบทั้งหมด
    if (taxResult && typeof taxResult.ensureStreet === 'function') {
      const streetOk = taxResult.ensureStreet();
      if (!streetOk && order.taxInvoice && (order.taxInvoice.street || order.taxInvoice.rawAddress)) {
        warnings.push('เช็กช่องที่อยู่ VAT');
      }
    }

    // สแกนแถวสเปคบนหน้า IU เพิ่มเติมเพื่อจับรายการที่แสดงสต็อก 0 (หมด) หรือ 1 (ใกล้หมด)
    scanPageLowStockItems();
    const stockAlerts = activeStockAlerts.map(({ category, name, stock, level, source }) => ({ category, name, stock, level, source }));
    const outOfStockCount = stockAlerts.filter(a => a.stock === 0).length;
    const lowStockCount = stockAlerts.filter(a => a.stock === 1).length;
    if (outOfStockCount > 0) warnings.push(`สินค้าหมด ${outOfStockCount} รายการ`);
    if (lowStockCount > 0) warnings.push(`สต็อกใกล้หมด ${lowStockCount} รายการ`);

    return {
      hasTaxInvoice: hasTax && Boolean(taxResult?.opened),
      warnings,
      stockAlerts,
      qtyAlerts: activeQtyAlerts.slice(),
      addedKbBundle: effectiveUpgrades.some(u => u?.fromShortcut === '+KB'),
      addedShirts: effectiveUpgrades
        .filter(u => u?.fromShortcut === 'SHIRT')
        .map(u => (u.quantity > 1 ? `${u.name} x${u.quantity}` : u.name))
    };
  }

  async function tryClaimFormJob(job) {
    if (isReloadingForClean) return false;
    if (!job || !job.id) return false;
    try {
      const latestData = await chrome.storage.local.get('pendingAutoPaste');
      const latest = latestData.pendingAutoPaste;
      if (!latest || latest.id !== job.id) return false;
      if (Date.now() - (latest.requestedAt || 0) > PENDING_TTL_MS) return false;
      if (
        latest.stage === 'filling' &&
        latest.filledBy &&
        latest.filledBy !== TAB_INSTANCE_ID &&
        Date.now() - (latest.filledAt || 0) < CLAIM_STALE_MS
      ) {
        return false;
      }

      await chrome.storage.local.set({
        pendingAutoPaste: {
          ...latest,
          stage: 'filling',
          claimedBy: TAB_INSTANCE_ID,
          claimedAt: Date.now(),
          filledBy: TAB_INSTANCE_ID,
          filledAt: Date.now()
        }
      });

      await delay(CLAIM_VERIFY_DELAY_MS);
      const verifyData = await chrome.storage.local.get('pendingAutoPaste');
      const verified = verifyData.pendingAutoPaste;
      return Boolean(verified && verified.id === job.id && verified.filledBy === TAB_INSTANCE_ID);
    } catch (_) {
      return false;
    }
  }

  async function tryClaimNavigateJob(job) {
    if (isReloadingForClean) return false;
    if (!job || !job.id) return false;
    try {
      const latestData = await chrome.storage.local.get('pendingAutoPaste');
      const latest = latestData.pendingAutoPaste;
      if (!latest || latest.id !== job.id) return false;
      if (Date.now() - (latest.requestedAt || 0) > PENDING_TTL_MS) return false;
      if (latest.stage === 'navigating' || latest.stage === 'filling') return false;
      if (
        latest.claimedBy &&
        latest.claimedBy !== TAB_INSTANCE_ID &&
        Date.now() - (latest.claimedAt || 0) < CLAIM_STALE_MS
      ) {
        return false;
      }

      await chrome.storage.local.set({
        pendingAutoPaste: {
          ...latest,
          stage: 'navigating',
          claimedBy: TAB_INSTANCE_ID,
          claimedAt: Date.now(),
          navigatedBy: TAB_INSTANCE_ID,
          navigatedAt: Date.now()
        }
      });

      await delay(CLAIM_VERIFY_DELAY_MS);
      const verifyData = await chrome.storage.local.get('pendingAutoPaste');
      const verified = verifyData.pendingAutoPaste;
      return Boolean(verified && verified.id === job.id && verified.navigatedBy === TAB_INSTANCE_ID);
    } catch (_) {
      return false;
    }
  }

  function startWaitingForOrderFormAndFill(order, jobId) {
    if (autoPasteWaitTimer) {
      clearInterval(autoPasteWaitTimer);
      autoPasteWaitTimer = null;
    }

    const startedAt = Date.now();
    let tickBusy = false;

    autoPasteWaitTimer = setInterval(async () => {
      if (isReloadingForClean) {
        clearInterval(autoPasteWaitTimer);
        autoPasteWaitTimer = null;
        return;
      }
      if (tickBusy) return;
      tickBusy = true;
      try {
        // ตรวจสอบว่าอีกแท็บรับงานไปทำหรือยกเลิกไปแล้วหรือไม่
        let storedJob = null;
        try {
          storedJob = (await chrome.storage.local.get('pendingAutoPaste')).pendingAutoPaste || null;
        } catch (_) {}

        if (
          !storedJob ||
          storedJob.id !== jobId ||
          (storedJob.stage === 'filling' && storedJob.filledBy && storedJob.filledBy !== TAB_INSTANCE_ID)
        ) {
          clearInterval(autoPasteWaitTimer);
          autoPasteWaitTimer = null;
          return;
        }

        if (Date.now() - startedAt > FORM_WAIT_TIMEOUT_MS) {
          clearInterval(autoPasteWaitTimer);
          autoPasteWaitTimer = null;
          if (jobId) handledAutoPasteIds.add(jobId);
          await removePendingAutoPasteIfMatch(jobId);
          await publishAutoPasteResult(jobId, {
            status: 'error',
            message: 'หน้าฟอร์มไม่เปิดภายใน 15 วินาที'
          });
          return;
        }

        if (isTargetOrderFormPage()) {
          clearInterval(autoPasteWaitTimer);
          autoPasteWaitTimer = null;
          const claimed = await tryClaimFormJob(storedJob);
          if (claimed) {
            await runClaimedAutoPaste(order, jobId);
          }
        }
      } finally {
        tickBusy = false;
      }
    }, 250);
  }

  let lastFilledOrderMeta = null;
  let saveReturnWatcherAttached = false;
  let saveReturnPending = false;

  function clearIuStockRowHighlights() {
    try {
      document.querySelectorAll('[data-oc-stock-badge="1"], [data-oc-qty-badge="1"]').forEach(el => el.remove());
      document.querySelectorAll('[data-oc-stock-highlight], [data-oc-qty-highlight]').forEach(el => {
        el.removeAttribute('data-oc-stock-highlight');
        el.removeAttribute('data-oc-qty-highlight');
        el.style.backgroundColor = '';
        el.style.border = '';
        el.style.borderRadius = '';
        el.style.padding = '';
        el.style.marginBottom = '';
        el.style.color = '';
        el.style.fontWeight = '';
      });
      document.querySelectorAll('[data-oc-qty-stepper-highlight]').forEach(el => {
        el.removeAttribute('data-oc-qty-stepper-highlight');
        el.style.outline = '';
        el.style.outlineOffset = '';
        el.style.borderRadius = '';
        el.style.boxShadow = '';
      });
    } catch (_) {}
  }

  function applyIuStockRowHighlights(stockAlerts) {
    clearIuStockRowHighlights();
    if (!Array.isArray(stockAlerts) || stockAlerts.length === 0) return;

    const shortToIuSlot = {
      CPU: 'CPU',
      MB: 'MAINBOARD',
      MAINBOARD: 'MAINBOARD',
      VGA: 'GRAPHIC CARD',
      GPU: 'GRAPHIC CARD',
      'GRAPHIC CARD': 'GRAPHIC CARD',
      RAM: 'MEMORY',
      MEMORY: 'MEMORY',
      SSD: 'STORAGE',
      HDD: 'STORAGE',
      'M.2': 'STORAGE',
      STORAGE: 'STORAGE',
      PSU: 'POWER SUPPLY',
      'POWER SUPPLY': 'POWER SUPPLY',
      CASE: 'CASE',
      COOLER: 'COOLING SYSTEM',
      CS: 'COOLING SYSTEM',
      'COOLING SYSTEM': 'COOLING SYSTEM',
      MONITOR: 'MONITOR',
      ACC: 'ACCESSORY',
      ACCESSORY: 'ACCESSORY'
    };

    const styleRow = (rowEl, labelEl, inputEl, stock) => {
      if (!rowEl || rowEl.getAttribute('data-oc-stock-highlight') === '0') return;
      const isOut = stock === 0;
      rowEl.setAttribute('data-oc-stock-highlight', String(stock));
      rowEl.style.backgroundColor = isOut ? '#fef2f2' : '#fefce8';
      rowEl.style.border = isOut ? '1.5px solid #fca5a5' : '1.5px solid #facc15';
      rowEl.style.borderRadius = '10px';
      rowEl.style.padding = '8px 10px';
      rowEl.style.marginBottom = '6px';

      if (inputEl && !OC.isOwnHelperElement(inputEl)) {
        inputEl.setAttribute('data-oc-stock-highlight', String(stock));
        inputEl.style.border = isOut ? '1px solid #f87171' : '1px solid #facc15';
        inputEl.style.backgroundColor = '#ffffff';
        inputEl.style.color = isOut ? '#7f1d1d' : '#78350f';
        inputEl.style.fontWeight = '600';
      }

      if (labelEl && labelEl.parentElement && !rowEl.querySelector('[data-oc-stock-badge="1"]')) {
        const badge = document.createElement('span');
        badge.dataset.oneClickHelper = '1';
        badge.setAttribute('data-oc-stock-badge', '1');
        badge.style.cssText = isOut
          ? 'display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:1px 8px;border-radius:999px;background:#fee2e2;border:1px solid #fca5a5;color:#b91c1c;font-size:11px;font-weight:700;vertical-align:middle;'
          : 'display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:1px 8px;border-radius:999px;background:#fef08a;border:1px solid #facc15;color:#854d0e;font-size:11px;font-weight:700;vertical-align:middle;';
        badge.textContent = isOut ? '● สินค้าหมด (สต็อก 0)' : '● ใกล้หมด (เหลือ 1 ชิ้น)';
        labelEl.insertAdjacentElement('afterend', badge);
      }
    };

    const extraRows = findAdditionalProductRows();
    const normKey = (s) => normalizeSpecText(s || '')
      .replace(/\s*[-–—]\s*\d+\s*$/, '')
      .replace(/\s*\((?:\d+\s*y(?:\s+onsite)?|lt)\)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    for (const alert of stockAlerts) {
      if (!alert || (alert.stock !== 0 && alert.stock !== 1)) continue;
      let matched = false;
      if (alert.name && extraRows.length > 0) {
        const targetNorm = normKey(alert.name);
        const targetTokens = targetNorm.replace(/[()[\],/]+/g, ' ').split(/\s+/).filter(t => t.length >= 3);
        const extraMatch = extraRows.find(r => {
          const val = normKey(r.searchEl?.value || r.searchEl?.innerText || '');
          if (!val) return false;
          if (val.includes(targetNorm) || targetNorm.includes(val)) return true;
          if (targetTokens.length >= 2) {
            const hits = targetTokens.filter(tk => val.includes(tk)).length;
            return hits >= Math.ceil(targetTokens.length * 0.65);
          }
          return false;
        });
        if (extraMatch?.rowEl) {
          const extraLabel = extraMatch.labelEl || extraMatch.rowEl.querySelector('label, span, div');
          styleRow(extraMatch.rowEl, extraLabel, extraMatch.searchEl, alert.stock);
          matched = true;
        }
      }
      if (!matched) {
        const slotName = shortToIuSlot[String(alert.category || '').toUpperCase()] || '';
        if (slotName) {
          const slot = findComponentSlotRow(slotName) || findDiySlotRow(slotName);
          if (slot?.rowEl) {
            styleRow(slot.rowEl, slot.labelEl, slot.originalInput || slot.searchEl, alert.stock);
          }
        }
      }
    }
  }

  function applyIuQtyRowHighlights(qtyAlerts) {
    if (!Array.isArray(qtyAlerts) || qtyAlerts.length === 0) return;

    const shortToIuSlot = {
      CPU: 'CPU',
      MB: 'MAINBOARD',
      MAINBOARD: 'MAINBOARD',
      VGA: 'GRAPHIC CARD',
      GPU: 'GRAPHIC CARD',
      'GRAPHIC CARD': 'GRAPHIC CARD',
      RAM: 'MEMORY',
      MEMORY: 'MEMORY',
      SSD: 'STORAGE',
      HDD: 'STORAGE',
      'M.2': 'STORAGE',
      STORAGE: 'STORAGE',
      PSU: 'POWER SUPPLY',
      'POWER SUPPLY': 'POWER SUPPLY',
      CASE: 'CASE',
      COOLER: 'COOLING SYSTEM',
      CS: 'COOLING SYSTEM',
      'COOLING SYSTEM': 'COOLING SYSTEM',
      MONITOR: 'MONITOR',
      ACC: 'ACCESSORY',
      ACCESSORY: 'ACCESSORY'
    };

    const extraRows = findAdditionalProductRows();
    const normKey = (s) => normalizeSpecText(s || '')
      .replace(/\s*[-–—]\s*\d+\s*$/, '')
      .replace(/\s*\((?:\d+\s*y(?:\s+onsite)?|lt)\)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    const highlightStepperArea = (rowEl) => {
      if (!rowEl) return;
      const isSym = (el) => {
        const t = (el.innerText || el.textContent || '').replace(/\s+/g, '').trim();
        return t === '+' || t === '＋' || t === '-' || t === '−' || t === '–' || t === '—';
      };
      const candidates = Array.from(rowEl.querySelectorAll('button, [role="button"], span, div')).filter(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const r = el.getBoundingClientRect();
        if (!isVisibleRect(r) || r.width < 14 || r.width > 64 || r.height < 14 || r.height > 56) return false;
        return isSym(el);
      });
      const plusOrMinus = candidates.find(el => {
        const t = (el.innerText || el.textContent || '').replace(/\s+/g, '').trim();
        return t === '+' || t === '＋';
      }) || candidates[0] || null;
      if (!plusOrMinus) return;

      const parent = plusOrMinus.parentElement;
      const target = (parent && parent !== rowEl && isVisibleRect(parent.getBoundingClientRect()) && parent.getBoundingClientRect().width <= 220)
        ? parent
        : plusOrMinus;
      if (target.getAttribute('data-oc-qty-stepper-highlight') === '1') return;
      target.setAttribute('data-oc-qty-stepper-highlight', '1');
      target.style.outline = '2px solid #f97316';
      target.style.outlineOffset = '2px';
      target.style.borderRadius = '8px';
      target.style.boxShadow = '0 0 0 4px rgba(251, 146, 60, 0.25)';
    };

    for (const alert of qtyAlerts) {
      if (!alert || !(Number(alert.targetQty) > 1)) continue;
      let rowEl = (alert.rowEl && alert.rowEl.isConnected) ? alert.rowEl : null;
      let labelEl = (alert.labelEl && alert.labelEl.isConnected) ? alert.labelEl : null;

      if (!rowEl && alert.name && extraRows.length > 0) {
        const targetNorm = normKey(alert.name);
        const extraMatch = extraRows.find(r => {
          const val = normKey(r.searchEl?.value || r.searchEl?.innerText || '');
          return Boolean(val && (val.includes(targetNorm) || targetNorm.includes(val)));
        });
        if (extraMatch?.rowEl) {
          rowEl = extraMatch.rowEl;
          labelEl = labelEl || extraMatch.labelEl || extraMatch.rowEl.querySelector('label, span, div');
        }
      }

      if (!rowEl) {
        const slotName = shortToIuSlot[String(alert.rawCategory || alert.category || '').toUpperCase()] || '';
        if (slotName) {
          const slot = findComponentSlotRow(slotName) || findDiySlotRow(slotName);
          if (slot?.rowEl) {
            rowEl = slot.rowEl;
            labelEl = labelEl || slot.labelEl;
          }
        }
      }

      if (!rowEl) continue;

      // คงไฮไลต์สต็อกแดง/เหลืองเดิมไว้ (ห้ามทับ) ถ้ายังไม่มีค่อยใส่กรอบส้มเต็มแถว
      const existingStockHl = rowEl.getAttribute('data-oc-stock-highlight');
      if (!existingStockHl) {
        rowEl.setAttribute('data-oc-qty-highlight', '1');
        rowEl.style.backgroundColor = '#fff7ed';
        rowEl.style.border = '1.5px solid #fb923c';
        rowEl.style.borderRadius = '10px';
        rowEl.style.padding = '8px 10px';
        rowEl.style.marginBottom = '6px';
      }

      if (!rowEl.querySelector('[data-oc-qty-badge="1"]')) {
        const badge = document.createElement('span');
        badge.dataset.oneClickHelper = '1';
        badge.setAttribute('data-oc-qty-badge', '1');
        badge.style.cssText = 'display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:1px 8px;border-radius:999px;background:#ffedd5;border:1px solid #fb923c;color:#c2410c;font-size:11px;font-weight:700;vertical-align:middle;';
        badge.textContent = `⚠️ กด + เพิ่มจำนวนเป็น ${alert.targetQty} ชิ้น`;

        const existingStockBadge = rowEl.querySelector('[data-oc-stock-badge="1"]');
        if (existingStockBadge && existingStockBadge.parentElement) {
          existingStockBadge.insertAdjacentElement('afterend', badge);
        } else if (labelEl && labelEl.parentElement) {
          labelEl.insertAdjacentElement('afterend', badge);
        } else {
          rowEl.prepend(badge);
        }
      }

      highlightStepperArea(rowEl);
    }
  }

  function removeIuSummaryCard() {
    const old = document.getElementById('oc-iu-summary-card');
    if (old) old.remove();
  }

  function renderIuVerificationSummary(order, summary) {
    removeIuSummaryCard();
    if (!document.body || !order) return;

    const warnings = Array.isArray(summary?.warnings) ? summary.warnings.filter(Boolean) : [];
    const stockAlerts = Array.isArray(summary?.stockAlerts) ? summary.stockAlerts : [];
    const qtyAlerts = Array.isArray(summary?.qtyAlerts) ? summary.qtyAlerts : [];
    applyIuStockRowHighlights(stockAlerts);
    applyIuQtyRowHighlights(qtyAlerts);
    const outOfStockItems = stockAlerts.filter(a => a && a.stock === 0);
    const lowStockItems = stockAlerts.filter(a => a && a.stock === 1);
    const hasOutOfStock = outOfStockItems.length > 0;
    const hasWarnings = warnings.length > 0;
    const accent = hasOutOfStock ? '#dc2626' : (hasWarnings ? '#e65100' : '#00897b');
    const bgTint = hasOutOfStock ? '#fef2f2' : (hasWarnings ? '#fff8f1' : '#f0fdf9');
    const addedShirts = Array.isArray(summary?.addedShirts) ? summary.addedShirts : [];
    const upgradesCount = (Array.isArray(order.upgrades) ? order.upgrades.length : 0) + (summary?.addedKbBundle ? 1 : 0) + addedShirts.length;
    const modeLabel = order.specMode === 'diy' ? 'จัดสเปกเอง (DIY)' : (order.setName || 'โปรคอมเซต');
    const vatLabel = summary?.hasTaxInvoice
      ? (order.taxInvoice?.isCompany ? 'VAT นิติบุคคล' : 'VAT บุคคลธรรมดา')
      : '';

    const card = document.createElement('div');
    card.id = 'oc-iu-summary-card';
    card.dataset.oneClickHelper = '1';

    // หาคอลัมน์ "ข้อมูลเพิ่มเติม" (ฝั่งซ้ายของช่องราคา) เพื่อวางการ์ดสรุปในพื้นที่ว่างระหว่าง "ไม่ต้องประกอบ" กับช่องราคา
    let targetCol = null;
    const extraInfoLabel = Array.from(document.querySelectorAll('div, span, p, label, h3, h4')).find(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const t = normalizeSpecText(el.innerText || '');
      if (t !== 'ข้อมูลเพิ่มเติม') return false;
      const r = el.getBoundingClientRect();
      return isVisibleRect(r) && !Array.from(el.children || []).some(ch => normalizeSpecText(ch.innerText || '') === 'ข้อมูลเพิ่มเติม');
    });
    if (extraInfoLabel) {
      let cur = extraInfoLabel.parentElement;
      for (let depth = 0; depth < 5 && cur && cur !== document.body; depth++) {
        const txt = cur.innerText || '';
        if (txt.includes('ราคาคอมเซ็ตปกติ') || txt.includes('ราคารวมทั้งหมด')) break;
        const r = cur.getBoundingClientRect();
        if (r.width >= 300 && r.height >= 40 && r.height <= 320) {
          targetCol = cur;
        }
        cur = cur.parentElement;
      }
    }

    const baseStyle = `
      z-index: 50;
      max-width: 390px;
      background: ${bgTint};
      border: 1.5px solid ${accent};
      border-radius: 12px;
      padding: 10px 14px;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.10);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 12.5px;
      line-height: 1.45;
      color: #1f2937;
    `;

    if (targetCol) {
      const colWidth = targetCol.getBoundingClientRect().width;
      if (colWidth >= 520) {
        if (window.getComputedStyle(targetCol).position === 'static') {
          targetCol.style.position = 'relative';
        }
        card.style.cssText = `${baseStyle} position: absolute; top: 4px; right: 12px;`;
      } else {
        card.style.cssText = `${baseStyle} margin-top: 12px;`;
      }
    } else {
      card.style.cssText = `${baseStyle} position: fixed; bottom: 88px; left: 36%; z-index: 2147483646;`;
    }

    const esc = (s) => (typeof OC.escapeHtml === 'function' ? OC.escapeHtml(s) : String(s ?? ''));
    const channelBadge = `<span style="background:#111827;color:#fff;padding:1px 7px;border-radius:999px;font-weight:700;font-size:11px;">${esc(order.channel || 'Shopee')}</span>`;
    const sbHref = order.sbCode
      ? `https://admeta.me/admin/spec-builder-${order.specMode === 'diy' ? 'diy' : 'v2'}/${encodeURIComponent(order.sbCode)}`
      : '';
    const sbBadge = order.sbCode
      ? `<a href="${esc(sbHref)}" target="_blank" rel="noopener noreferrer" title="คลิกเพื่อเปิดสเปค ${esc(order.sbCode)} บน Admeta" style="background:#e0f2fe;color:#0369a1;padding:1px 7px;border-radius:999px;font-weight:700;font-size:11px;text-decoration:none;border:1px solid #bae6fd;">🔗 ${esc(order.sbCode)}</a>`
      : (order.setName
        ? `<button type="button" id="oc-iu-open-admeta-btn" title="คลิกเพื่อเปิดโปร ${esc(order.setName)} ใน Admeta" style="background:#e0f2fe;color:#0369a1;padding:1px 8px;border-radius:999px;font-weight:700;font-size:11px;border:1px solid #bae6fd;cursor:pointer;line-height:1.4;">Admeta</button>`
        : '');
    const vatBadge = vatLabel
      ? `<span style="background:#ede9fe;color:#5b21b6;padding:1px 7px;border-radius:999px;font-weight:700;font-size:11px;">${esc(vatLabel)}</span>`
      : '';

    const kbShortcutBadge = summary?.addedKbBundle
      ? `<span style="background:#dcfce7;color:#166534;padding:1px 7px;border-radius:999px;font-weight:700;font-size:11px;border:1px solid #86efac;">⌨️ +KB (IHC-102)</span>`
      : '';

    const blackShirtIconSvg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="#111827" style="flex-shrink:0;" aria-hidden="true"><path d="M16.2 3.2 14.5 2c-.6 1.2-1.5 1.8-2.5 1.8S10.1 3.2 9.5 2L7.8 3.2 2 6.8l2.4 4.1 2.6-1.3V21h10V9.6l2.6 1.3L22 6.8l-5.8-3.6z"/></svg>`;
    const shirtShortcutBadges = addedShirts.map(label =>
      `<span style="display:inline-flex;align-items:center;gap:4px;background:#f3f4f6;color:#111827;padding:1px 7px;border-radius:999px;font-weight:700;font-size:11px;border:1px solid #d1d5db;">${blackShirtIconSvg}${esc(label)}</span>`
    ).join('');

    const renderStockCategoryChips = (items, badgeBg, badgeColor) => items.map(i => {
      const label = i.category || i.name;
      return `<span title="${esc(i.name || label)}" style="display:inline-block;background:${badgeBg};color:${badgeColor};padding:1px 6px;border-radius:5px;font-size:11px;font-weight:700;margin-left:4px;vertical-align:middle;">${esc(label)}</span>`;
    }).join('');

    const outOfStockBlock = outOfStockItems.length > 0
      ? `<div style="margin-top:5px;padding:5px 8px;border-radius:7px;background:#fef2f2;border:1px solid #fca5a5;color:#b91c1c;font-size:11.5px;font-weight:700;line-height:1.6;">🔴 สินค้าหมด (${outOfStockItems.length}):${renderStockCategoryChips(outOfStockItems, '#fee2e2', '#991b1b')}</div>`
      : '';

    const lowStockBlock = lowStockItems.length > 0
      ? `<div style="margin-top:5px;padding:5px 8px;border-radius:7px;background:#fefce8;border:1px solid #facc15;color:#a16207;font-size:11.5px;font-weight:700;line-height:1.6;">🟡 ใกล้หมด (${lowStockItems.length}):${renderStockCategoryChips(lowStockItems, '#fef08a', '#854d0e')}</div>`
      : '';

    const qtyAlertBlock = qtyAlerts.length > 0
      ? `<div style="margin-top:5px;padding:5px 8px;border-radius:7px;background:#fff7ed;border:1px solid #fb923c;color:#c2410c;font-size:11.5px;font-weight:700;line-height:1.6;">🔢 กด + เพิ่มจำนวนเอง (${qtyAlerts.length}):${qtyAlerts.map(a => {
          const lbl = `${a.category || a.name} ×${a.targetQty}`;
          return `<span title="${esc(a.name || lbl)}" style="display:inline-block;background:#ffedd5;color:#9a3412;padding:1px 6px;border-radius:5px;font-size:11px;font-weight:700;margin-left:4px;vertical-align:middle;">${esc(lbl)}</span>`;
        }).join('')}</div>`
      : '';

    const cleanSellerNote = String(order.sellerNote || '').replace(/\s+/g, ' ').trim();
    const sellerNoteLine = cleanSellerNote
      ? `<div id="oc-iu-seller-note-box" title="คลิกเพื่อคัดลอกหมายเหตุผู้ขาย" style="margin-top:5px;padding:5px 8px;border-radius:6px;background:#fef9c3;border:1px solid #fde047;color:#854d0e;font-size:11.5px;font-weight:600;line-height:1.45;white-space:normal;word-break:break-word;max-height:110px;overflow-y:auto;cursor:pointer;transition:background 0.15s ease;">📝 หมายเหตุผู้ขาย: "${esc(cleanSellerNote)}"</div>`
      : '';

    const deltaNum = Number(order.upgradeTotalDelta) || 0;
    const priceBreakdown = (deltaNum !== 0 && order.baseIncome)
      ? ` <span style="color:#0369a1;font-size:11.5px;font-weight:700;">(เดิม ${esc(order.baseIncome)} ${deltaNum > 0 ? '+' : ''}${esc(deltaNum.toLocaleString('en-US'))})</span>`
      : (order.hasExtraPaidItems && Array.isArray(order.upgrades) && order.upgrades.some(u => Number(u?.priceDelta) !== 0)
        ? ` <span style="color:#6b7280;font-size:11px;">(จ่ายรวมในออเดอร์แล้ว ไม่บวกเพิ่ม)</span>`
        : '');

    const admetaUpgradeItems = (order.specMode !== 'diy' && Array.isArray(order.upgrades)) ? order.upgrades : [];
    const upgradeSummaryBlock = admetaUpgradeItems.length > 0
      ? (() => {
          const rowsHtml = admetaUpgradeItems.map(u => {
            const cat = inferShortCategoryTag(u.category || '', u.name || '') || (u.isAdditional ? 'เพิ่มเติม' : 'รายการ');
            const rawName = String(u.name || '').replace(/\s+/g, ' ').trim();
            const shortName = rawName.length > 34 ? `${rawName.slice(0, 33).trim()}…` : rawName;
            const qtyTag = (Number(u.quantity) || 1) > 1 ? ` x${Number(u.quantity)}` : '';
            const d = Number(u.priceDelta) || 0;
            const deltaBadge = d > 0
              ? `<span style="color:#047857;font-weight:700;white-space:nowrap;">+${esc(d.toLocaleString('en-US'))}</span>`
              : (d < 0
                ? `<span style="color:#c2410c;font-weight:700;white-space:nowrap;">${esc(d.toLocaleString('en-US'))}</span>`
                : `<span style="color:#6b7280;font-weight:600;white-space:nowrap;">ทดแทน</span>`);
            return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;line-height:1.45;">
              <span title="${esc(rawName)}" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#1f2937;"><strong style="color:#0369a1;">${esc(cat)}</strong> ${esc(shortName)}${esc(qtyTag)}</span>
              ${deltaBadge}
            </div>`;
          }).join('');
          return `<div style="margin-top:5px;padding:5px 8px;border-radius:7px;background:#f8fafc;border:1px solid #e2e8f0;font-size:11px;display:flex;flex-direction:column;gap:2px;">${rowsHtml}</div>`;
        })()
      : '';

    const statusLine = hasWarnings
      ? `<div style="margin-top:5px;color:#c2410c;font-weight:600;">⚠️ เช็กก่อนบันทึก: ${esc(warnings.join(' • '))}</div>`
      : `<div style="margin-top:5px;color:#047857;font-weight:700;">✅ กรอกครบพร้อมกดบันทึก${upgradesCount > 0 ? ` (${upgradesCount} รายการจาก Admeta)` : ''}</div>`;

    card.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
          ${channelBadge}
          <strong style="font-size:12.5px;">${esc(order.orderId || '-')}</strong>
          ${sbBadge}
          ${vatBadge}
          ${kbShortcutBadge}
          ${shirtShortcutBadges}
        </div>
        <button type="button" id="oc-iu-summary-close" style="border:none;background:transparent;color:#6b7280;font-size:16px;line-height:1;cursor:pointer;padding:0 2px;">×</button>
      </div>
      <div style="color:#374151;">
        <span>${esc(modeLabel)}</span>
        ${order.income ? ` • <strong>฿${esc(order.income)}</strong>${priceBreakdown}` : ''}
      </div>
      ${upgradeSummaryBlock}
      ${sellerNoteLine}
      ${outOfStockBlock}
      ${lowStockBlock}
      ${qtyAlertBlock}
      ${statusLine}
    `;

    (targetCol || document.body).appendChild(card);
    const sellerNoteBox = card.querySelector('#oc-iu-seller-note-box');
    if (sellerNoteBox && cleanSellerNote) {
      sellerNoteBox.addEventListener('click', async () => {
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            await navigator.clipboard.writeText(cleanSellerNote);
          } else {
            const ta = document.createElement('textarea');
            ta.value = cleanSellerNote;
            ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
          }
          const origBg = sellerNoteBox.style.background;
          const origHtml = sellerNoteBox.innerHTML;
          sellerNoteBox.style.background = '#dcfce7';
          sellerNoteBox.innerHTML = `✅ คัดลอกหมายเหตุผู้ขายแล้ว: "${esc(cleanSellerNote)}"`;
          setTimeout(() => {
            if (sellerNoteBox.isConnected) {
              sellerNoteBox.style.background = origBg;
              sellerNoteBox.innerHTML = origHtml;
            }
          }, 1500);
        } catch (_) {}
      });
    }
    const openAdmetaBtn = card.querySelector('#oc-iu-open-admeta-btn');
    if (openAdmetaBtn && order.setName) {
      openAdmetaBtn.addEventListener('click', async () => {
        try {
          if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
            await chrome.runtime.sendMessage({
              type: 'OC_OPEN_ADMETA_PRESET',
              presetCode: order.setName
            });
          } else {
            window.open('https://admeta.me/admin/spec-builder-v2', '_blank', 'noopener,noreferrer');
          }
        } catch (_) {
          window.open('https://admeta.me/admin/spec-builder-v2', '_blank', 'noopener,noreferrer');
        }
      });
    }
    const closeBtn = card.querySelector('#oc-iu-summary-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => card.remove());
    }
  }

  function attachSaveButtonReturnWatcher() {
    if (saveReturnWatcherAttached) return;
    saveReturnWatcherAttached = true;

    document.addEventListener('click', (e) => {
      if (!lastFilledOrderMeta || saveReturnPending) return;
      if (Date.now() - lastFilledOrderMeta.filledAt > 15 * 60 * 1000) return;
      const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('button, [role="button"]') : null;
      if (!btn || OC.isOwnHelperElement(btn)) return;
      const txt = normalizeSpecText(btn.innerText || btn.textContent || '');
      if (txt !== 'บันทึก' && txt !== 'บันทึกข้อมูล' && txt !== 'ยืนยันการบันทึก') return;

      saveReturnPending = true;
      const startHref = window.location.href;
      const startedAt = Date.now();

      const timer = setInterval(async () => {
        const elapsed = Date.now() - startedAt;
        const bodyTxt = document.body?.innerText || '';
        const hasValidationErr = /กรุณากรอก|กรุณาเลือก|ไม่ถูกต้อง|เกิดข้อผิดพลาด/.test(bodyTxt);
        const navigatedAway = window.location.href !== startHref || isSalesOrderListPage();
        const hasSuccessToast = /บันทึก.*สำเร็จ|สร้างใบสั่งซื้อ.*สำเร็จ|success/i.test(bodyTxt);

        if ((navigatedAway || (hasSuccessToast && !hasValidationErr)) && elapsed >= 400) {
          clearInterval(timer);
          saveReturnPending = false;
          lastFilledOrderMeta = null;
          removeIuSummaryCard();
          try {
            if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
              await chrome.runtime.sendMessage({ type: 'OC_IU_SAVED_RETURN' });
            }
          } catch (_) {}
          return;
        }

        if (elapsed > 6000 || (hasValidationErr && elapsed > 1200)) {
          clearInterval(timer);
          saveReturnPending = false;
        }
      }, 300);
    }, true);
  }

  async function runClaimedAutoPaste(order, jobId) {
    if (isReloadingForClean) return;
    if (!hasUsableOrderData(order)) return;
    if (jobId && handledAutoPasteIds.has(jobId)) return;
    if (isAutoPasteRunning) {
      pendingRecheckNeeded = true;
      return;
    }

    isAutoPasteRunning = true;
    if (jobId) handledAutoPasteIds.add(jobId);

    await publishAutoPasteResult(jobId, { status: 'working' });

    try {
      await removePendingAutoPasteIfMatch(jobId);

      await delay(350);
      const channel = order.channel || 'Shopee';
      const summary = await executeFormFill(order, channel);

      if (order.orderId) {
        await recordCompletedOrder(order.orderId, channel);
      }

      lastFilledOrderMeta = {
        orderId: order.orderId || '',
        channel,
        filledAt: Date.now()
      };
      attachSaveButtonReturnWatcher();
      renderIuVerificationSummary(order, summary);

      await publishAutoPasteResult(jobId, {
        status: 'done',
        orderId: order.orderId || '',
        hasTaxInvoice: Boolean(summary?.hasTaxInvoice),
        warnings: summary?.warnings || []
      });
    } catch (err) {
      console.error('Auto paste error:', err);
      await publishAutoPasteResult(jobId, {
        status: 'error',
        message: OC.isContextInvalidatedError(err) ? 'กรุณารีเฟรชหน้า IU (F5)' : 'เกิดข้อผิดพลาดขณะกรอกฟอร์ม'
      });
    } finally {
      isAutoPasteRunning = false;
      if (pendingRecheckNeeded && !isReloadingForClean) {
        pendingRecheckNeeded = false;
        setTimeout(() => checkPendingAutoPaste(), 0);
      }
    }
  }

  function hasExistingOrderFormData() {
    try {
      // 1) ช่องชื่อผู้ติดต่อ / ชื่อ มีข้อความค้างอยู่
      const contactInp = findInputByLabel('ชื่อผู้ติดต่อ');
      if (contactInp && String(contactInp.value || '').trim() !== '') return true;
      const firstNameInp = findInputByLabel('ชื่อ', ['นามสกุล', 'ชื่อผู้ติดต่อ']);
      if (firstNameInp && String(firstNameInp.value || '').trim() !== '') return true;

      // 2) ช่อง "ขอใบกำกับภาษี" ถูกติ๊กค้างไว้
      const { taxCheckbox: anchoredTaxCb } = findTaxSectionAnchor();
      const taxCheckbox = anchoredTaxCb || Array.from(document.querySelectorAll('input[type="checkbox"]')).find(cb => {
        const containerTxt = (cb.closest('label, div')?.innerText || '').trim();
        return containerTxt.includes('ขอใบกำกับภาษี');
      });
      if (taxCheckbox && taxCheckbox.checked) return true;

      // 3) มีแถว "สินค้าเพิ่มเติม N" หรือแถว "อัพเกรด ..." เปิดค้างอยู่
      if (findAdditionalProductRows().length > 0) return true;
      const hasUpgradeRow = Array.from(document.querySelectorAll('label, div, span, p')).some(el => {
        if (OC.isOwnHelperElement(el) || el.closest('button')) return false;
        const t = normalizeSpecText(el.innerText || '');
        return (t.startsWith('อัพเกรด ') || t.startsWith('อัปเกรด ')) && t.length <= 36 && isVisibleRect(el.getBoundingClientRect());
      });
      if (hasUpgradeRow) return true;

      // 4) ค้างอยู่โหมด "จัดสเปกเอง" หรือ "สินค้าแยกชิ้น" (เช็กเฉพาะ label/container ที่มี radio ตัวเดียว กันชนกับ wrapper รวมทุกปุ่ม)
      const nonPresetRadioChecked = Array.from(document.querySelectorAll('input[type="radio"]')).some(r => {
        if (!r.checked) return false;
        let labelText = '';
        if (r.id) {
          const forLbl = document.querySelector(`label[for="${CSS.escape(r.id)}"]`);
          if (forLbl) labelText = forLbl.innerText || '';
        }
        if (!labelText) {
          const closestLbl = r.closest('label');
          if (closestLbl && closestLbl.querySelectorAll('input[type="radio"]').length === 1) {
            labelText = closestLbl.innerText || '';
          }
        }
        if (!labelText) {
          const closestDiv = r.closest('div');
          if (closestDiv && closestDiv.querySelectorAll('input[type="radio"]').length === 1) {
            labelText = closestDiv.innerText || '';
          }
        }
        if (!labelText && r.nextElementSibling) {
          labelText = r.nextElementSibling.innerText || '';
        }
        const t = normalizeSpecText(labelText);
        return t.includes('จัดสเปกเอง') || t.includes('จัดสเปคเอง') || t.includes('สินค้าแยกชิ้น');
      });
      if (nonPresetRadioChecked) return true;

      // 5) มีการเลือกโปรคอมเซตหรือกรอกราคาค้างไว้แล้ว (เช่น ราคารวมทั้งหมด / จ่ายมัดจำ > 0)
      const priceInputSelector = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])';
      const isWritablePriceInput = (inp) => Boolean(
        inp &&
        !OC.isOwnHelperElement(inp) &&
        !inp.disabled &&
        !inp.readOnly &&
        inp.matches(priceInputSelector) &&
        isVisibleRect(inp.getBoundingClientRect())
      );
      const findPriceInputByKeyword = (keyword) => {
        const els = Array.from(document.querySelectorAll('label, div, span, p'));
        for (const el of els) {
          if (OC.isOwnHelperElement(el)) continue;
          const txt = (el.innerText || '').trim();
          if (!txt || txt.length > 60 || !txt.includes(keyword)) continue;
          if (!isVisibleRect(el.getBoundingClientRect())) continue;
          const hasNested = Array.from(el.children).some(ch => {
            const ct = (ch.innerText || '').trim();
            return ct && ct.includes(keyword) && isVisibleRect(ch.getBoundingClientRect());
          });
          if (hasNested) continue;
          const found = findWritableInputForPriceLabel(el, priceInputSelector, isWritablePriceInput);
          if (found) return found;
        }
        return null;
      };

      const totalInp = findPriceInputByKeyword('ราคารวมทั้งหมด');
      const totalVal = totalInp ? parseFloat(String(totalInp.value || '').replace(/[^\d.]/g, '')) : 0;
      if (Number.isFinite(totalVal) && totalVal > 0) return true;

      const depositInp = findPriceInputByKeyword('จ่ายมัดจำ');
      const depositVal = depositInp ? parseFloat(String(depositInp.value || '').replace(/[^\d.]/g, '')) : 0;
      if (Number.isFinite(depositVal) && depositVal > 0) return true;

      const cpuSlot = findComponentSlotRow('CPU');
      if (cpuSlot?.originalInput) {
        const cpuVal = String(cpuSlot.originalInput.value || cpuSlot.originalInput.innerText || '').trim();
        const cpuNorm = normalizeSpecText(cpuVal);
        if (cpuNorm && !cpuNorm.startsWith('เลือก ') && !cpuNorm.startsWith('ค้นหา') && cpuNorm !== '-' && cpuNorm !== '--') {
          return true;
        }
      }

      return false;
    } catch (_) {
      return false;
    }
  }

  async function checkPendingAutoPaste(jobOverride = null) {
    if (isReloadingForClean) return;
    if (!isIuSystemManagedPage()) return;
    if (isAutoPasteRunning || isCheckingPending) {
      pendingRecheckNeeded = true;
      return;
    }

    isCheckingPending = true;
    try {
      let job = jobOverride;
      if (!job) {
        try {
          const data = await chrome.storage.local.get('pendingAutoPaste');
          job = data.pendingAutoPaste || null;
        } catch (_) {
          return;
        }
      }

      if (!job || !hasUsableOrderData(job.order)) return;
      if (job.id && handledAutoPasteIds.has(job.id)) return;
      if (Date.now() - (job.requestedAt || 0) > PENDING_TTL_MS) {
        await removePendingAutoPasteIfMatch(job.id);
        return;
      }

      // ให้แท็บ IU ที่เปิดมองเห็นอยู่รับงานก่อน (0ms); แท็บพื้นหลังรอสั้นๆ ~250ms แล้วค่อยเช็กซ้ำและรับงาน
      if (document.visibilityState === 'hidden') {
        await delay(HIDDEN_TAB_CLAIM_DELAY_MS);
        try {
          const fresh = (await chrome.storage.local.get('pendingAutoPaste')).pendingAutoPaste || null;
          if (!fresh || fresh.id !== job.id) return;
          job = fresh;
        } catch (_) {
          return;
        }
        if (job.id && handledAutoPasteIds.has(job.id)) return;
        if (Date.now() - (job.requestedAt || 0) > PENDING_TTL_MS) return;
      }

      if (isSalesOrderListPage()) {
        if (job.stage === 'navigating' || job.stage === 'filling') return;

        const createBtn = findCreateOrderButton();
        if (!createBtn) return;

        const claimed = await tryClaimNavigateJob(job);
        if (!claimed) return;

        await publishAutoPasteResult(job.id, { status: 'working' });
        triggerRealClick(createBtn);
        startWaitingForOrderFormAndFill(job.order, job.id);
        return;
      }

      if (isTargetOrderFormPage()) {
        if (
          job.stage === 'filling' &&
          job.filledBy &&
          job.filledBy !== TAB_INSTANCE_ID &&
          Date.now() - (job.filledAt || 0) < CLAIM_STALE_MS
        ) {
          return;
        }

        // ถ้าหน้าฟอร์มมีข้อมูลออเดอร์เดิมค้างอยู่ ให้รีเฟรชหน้า 1 ครั้งเพื่อล้างข้อมูลเดิม 100% ก่อนวางออเดอร์ใหม่
        if (!job.reloadedForClean && hasExistingOrderFormData()) {
          isReloadingForClean = true;
          pendingRecheckNeeded = false;
          if (iuPollTimer) {
            clearInterval(iuPollTimer);
            iuPollTimer = null;
          }
          if (autoPasteWaitTimer) {
            clearInterval(autoPasteWaitTimer);
            autoPasteWaitTimer = null;
          }
          if (startupWaitTimer) {
            clearInterval(startupWaitTimer);
            startupWaitTimer = null;
          }
          const reloadNow = Date.now();
          try {
            await chrome.storage.local.set({
              pendingAutoPaste: {
                ...job,
                stage: 'ready',
                claimedBy: null,
                claimedAt: null,
                filledBy: null,
                filledAt: null,
                navigatedBy: null,
                reloadedForClean: true,
                requestedAt: reloadNow,
                navigatedAt: reloadNow
              }
            });
          } catch (_) {}
          await publishAutoPasteResult(job.id, { status: 'working' });
          window.location.reload();
          return;
        }

        const claimed = await tryClaimFormJob(job);
        if (!claimed) return;

        await runClaimedAutoPaste(job.order, job.id);
      }
    } finally {
      isCheckingPending = false;
      if (pendingRecheckNeeded && !isAutoPasteRunning && !isReloadingForClean) {
        pendingRecheckNeeded = false;
        setTimeout(() => checkPendingAutoPaste(), 0);
      }
    }
  }

  let iuPollTimer = null;

  function isLikelyIuSystemSite() {
    const title = (document.title || '').toLowerCase();
    if (title.includes('iu system')) return true;
    if (window.location.hostname === '203.154.70.194') return true;
    return isIuSystemManagedPage();
  }

  function ensureIuPolling() {
    if (isReloadingForClean) return;
    if (iuPollTimer) return;
    iuPollTimer = setInterval(runIuLoop, 1000);
  }

  function runIuLoop() {
    if (isReloadingForClean) return;
    if (!document.body) return;
    const leftoverBox = document.getElementById('form-filler-box');
    if (leftoverBox) OC.removeHelperBox(leftoverBox);

    if (!isIuSystemManagedPage()) return;
    ensureIuPolling();
    checkPendingAutoPaste();
  }

  // ตรวจสอบ pendingAutoPaste ทันทีเมื่อหน้าโหลด เผื่อ full-page navigation หรือ SPA โหลดช้ากว่า 1.5 วิ (โดยไม่พึ่ง document.title)
  async function bootstrapPendingAutoPasteCheck() {
    if (isReloadingForClean) return;
    let job = null;
    try {
      job = (await chrome.storage.local.get('pendingAutoPaste')).pendingAutoPaste || null;
    } catch (_) {
      return;
    }

    if (!job || !job.id || !hasUsableOrderData(job.order)) return;
    if (Date.now() - (job.requestedAt || 0) > PENDING_TTL_MS) return;

    if (isIuSystemManagedPage()) {
      ensureIuPolling();
      checkPendingAutoPaste(job);
      return;
    }

    if (startupWaitTimer) {
      clearInterval(startupWaitTimer);
      startupWaitTimer = null;
    }

    const jobId = job.id;
    const navStartedAt = job.navigatedAt || job.requestedAt || Date.now();
    let tickBusy = false;

    startupWaitTimer = setInterval(async () => {
      if (isReloadingForClean) {
        clearInterval(startupWaitTimer);
        startupWaitTimer = null;
        return;
      }
      if (tickBusy) return;
      tickBusy = true;
      try {
        let currentJob = null;
        try {
          currentJob = (await chrome.storage.local.get('pendingAutoPaste')).pendingAutoPaste || null;
        } catch (_) {}

        if (
          !currentJob ||
          currentJob.id !== jobId ||
          (currentJob.stage === 'filling' && currentJob.filledBy && currentJob.filledBy !== TAB_INSTANCE_ID)
        ) {
          clearInterval(startupWaitTimer);
          startupWaitTimer = null;
          return;
        }

        if (isTargetOrderFormPage() || (currentJob.stage === 'ready' && isSalesOrderListPage())) {
          clearInterval(startupWaitTimer);
          startupWaitTimer = null;
          ensureIuPolling();
          await checkPendingAutoPaste(currentJob);
          return;
        }

        if (Date.now() - navStartedAt > FORM_WAIT_TIMEOUT_MS) {
          clearInterval(startupWaitTimer);
          startupWaitTimer = null;
          // ลบและแจ้ง error เฉพาะเมื่อแท็บนี้เป็น IU System จริง (ไม่รบกวนเมื่อผู้ใช้เปิดเว็บอื่นระหว่างรอ)
          if (isLikelyIuSystemSite()) {
            handledAutoPasteIds.add(jobId);
            await removePendingAutoPasteIfMatch(jobId);
            await publishAutoPasteResult(jobId, {
              status: 'error',
              message: 'หน้าฟอร์มไม่เปิดภายใน 15 วินาที'
            });
          }
        }
      } finally {
        tickBusy = false;
      }
    }, 250);
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (isReloadingForClean) return;
        if (areaName !== 'local') return;
        if (changes.pendingAutoPaste && changes.pendingAutoPaste.newValue) {
          const newVal = changes.pendingAutoPaste.newValue;
          if (newVal.claimedBy === TAB_INSTANCE_ID && (newVal.stage === 'navigating' || newVal.stage === 'filling')) {
            return;
          }
          if (isIuSystemManagedPage()) ensureIuPolling();
          checkPendingAutoPaste(newVal);
        }
      });
    }
  } catch (_) {}

  document.addEventListener('visibilitychange', () => {
    if (isReloadingForClean) return;
    if (document.visibilityState === 'visible' && isLikelyIuSystemSite()) {
      ensureIuPolling();
      checkPendingAutoPaste();
    }
  });

  if (isLikelyIuSystemSite()) {
    ensureIuPolling();
    runIuLoop();
  } else {
    // เผื่อหน้า SPA โหลด title / DOM ช้า ตรวจซ้ำครั้งเดียวหลัง 1.5 วิ แล้วไม่รบกวนเว็บอื่น
    setTimeout(() => {
      if (isLikelyIuSystemSite()) {
        ensureIuPolling();
        runIuLoop();
      }
    }, 1500);
  }

  bootstrapPendingAutoPasteCheck();
})(window);
