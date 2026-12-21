// ==================== One Click Customer - Admeta Content Script ====================
(function () {
  'use strict';

  const U = window.OCC_UTILS;
  if (!U) return;

  const BTN_ID = 'occ-admeta-paste-customer-btn';
  const ERP_BTN_ID = 'erp-admeta-paste-customer-btn';
  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  function getElText(el) {
    if (!el) return '';
    const inner = typeof el.innerText === 'string' ? el.innerText : '';
    const raw = inner.trim() !== '' ? inner : (typeof el.textContent === 'string' ? el.textContent : '');
    return raw.replace(/\s+/g, ' ').trim();
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden || el.getAttribute?.('aria-hidden') === 'true') return false;
    try {
      const style = window.getComputedStyle(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
        return false;
      }
    } catch (_) {}
    const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    return Boolean(r && r.width > 0 && r.height > 0);
  }

  function triggerRealClick(el) {
    if (!el) return;
    const init = { bubbles: true, cancelable: true, view: window };
    try {
      if (typeof PointerEvent === 'function') el.dispatchEvent(new PointerEvent('pointerdown', init));
      if (typeof MouseEvent === 'function') el.dispatchEvent(new MouseEvent('mousedown', init));
      if (typeof PointerEvent === 'function') el.dispatchEvent(new PointerEvent('pointerup', init));
      if (typeof MouseEvent === 'function') el.dispatchEvent(new MouseEvent('mouseup', init));
    } catch (_) {}
    if (typeof el.click === 'function') el.click();
  }

  function setReactInputValue(el, value) {
    if (!el) return;
    el.focus();
    const strValue = String(value ?? '');
    const prevValue = el.value;
    const proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, strValue);
    else el.value = strValue;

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
  }

  function findCustomerCardContainer() {
    const headings = Array.from(document.querySelectorAll('div, span, h2, h3, h4, p, strong, b')).filter(el => {
      if (!isElementVisible(el)) return false;
      const t = getElText(el);
      if (t !== 'ข้อมูลลูกค้า') return false;
      return !Array.from(el.children || []).some(ch => getElText(ch) === 'ข้อมูลลูกค้า');
    });

    for (const h of headings) {
      let cur = h.parentElement;
      for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
        const hasInput = Boolean(cur.querySelector('input[placeholder*="สมชาย"], input[placeholder*="รหัส ปณ"]'));
        if (hasInput) return { card: cur, heading: h };
        cur = cur.parentElement;
      }
    }
    return null;
  }

  async function selectAdmetaPostalOption(zipInput, parsed) {
    if (!zipInput || !parsed.postalCode) return { matched: false, tambon: '', amphoe: '', province: '' };

    setReactInputValue(zipInput, parsed.postalCode);
    await delay(250);

    const zip = parsed.postalCode;
    const targetTambon = parsed.tambon || '';
    const targetAmphoe = parsed.amphoe || '';
    const targetProvince = parsed.province || '';
    const rawSearch = parsed.rawAddress || '';

    const parseOptionParts = (text) => {
      const m = String(text || '').match(/^(.+?)\s*\/\s*(.+?)\s*,\s*(.+?)(?:\s+\d{5})?$/);
      if (m) {
        return {
          tambon: m[1].replace(/^(?:ต\.|แขวง|ตำบล)\s*/i, '').trim(),
          amphoe: m[2].replace(/^(?:อ\.|เขต|อำเภอ)\s*/i, '').trim(),
          province: m[3].replace(/^(?:จ\.|จังหวัด)\s*/i, '').trim()
        };
      }
      const tm = String(text || '').match(/(?:ต\.|แขวง|ตำบล)\s*([^\s,]+)/)?.[1] || '';
      const am = String(text || '').match(/(?:อ\.|เขต|อำเภอ)\s*([^\s,]+)/)?.[1] || '';
      const pm = String(text || '').match(/(?:จ\.|จังหวัด)\s*([^\s,\d]+)/)?.[1] || '';
      return { tambon: tm, amphoe: am, province: pm };
    };

    const isPostalOptionText = (t) => {
      if (!t || t.length > 140) return false;
      const hasSlashComma = t.includes('/') && t.includes(',') && t.includes(zip);
      const hasThaiAdmin = /(?:ต\.|แขวง|ตำบล)/.test(t) && /(?:อ\.|เขต|อำเภอ)/.test(t);
      return hasSlashComma || hasThaiAdmin;
    };

    let bestOpt = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      await delay(180);
      const zr = zipInput.getBoundingClientRect();
      const candidates = Array.from(document.querySelectorAll(
        'button, li, [role="option"], [class*="option"], [class*="item"], [class*="dropdown"] div, [class*="menu"] div, [class*="list"] div, div'
      )).filter(el => {
        if (!isElementVisible(el) || el === zipInput || el.contains?.(zipInput)) return false;
        const t = getElText(el);
        if (!isPostalOptionText(t)) return false;
        const r = el.getBoundingClientRect();
        if (r.height < 18 || r.height > 75) return false;
        if (r.top < zr.bottom - 10 || r.top > zr.bottom + 460) return false;
        if (Math.abs(r.left - zr.left) > 220) return false;
        const hasChildMatch = Array.from(el.children || []).some(
          ch => isPostalOptionText(getElText(ch)) && isElementVisible(ch)
        );
        return !hasChildMatch;
      });

      if (candidates.length > 0) {
        const scored = candidates.map(el => {
          const t = getElText(el);
          const parts = parseOptionParts(t);
          let score = 0;
          if (targetTambon) {
            if (parts.tambon === targetTambon) score += 10;
            else if (t.includes(targetTambon)) score += 6;
          } else if (parts.tambon && rawSearch.includes(parts.tambon)) {
            score += 6;
          }
          if (targetAmphoe) {
            if (parts.amphoe === targetAmphoe) score += 6;
            else if (t.includes(targetAmphoe)) score += 3;
          } else if (parts.amphoe && rawSearch.includes(parts.amphoe)) {
            score += 3;
          }
          if (targetProvince && (parts.province === targetProvince || t.includes(targetProvince))) {
            score += 2;
          }
          return { el, t, parts, score };
        });
        scored.sort((a, b) => b.score - a.score);
        if (scored[0].score > 0 || candidates.length === 1 || attempt >= 5) {
          bestOpt = scored[0];
          break;
        }
      }
    }

    if (bestOpt) {
      bestOpt.el.scrollIntoView?.({ behavior: 'instant', block: 'nearest' });
      await delay(80);
      triggerRealClick(bestOpt.el);
      await delay(200);
      return {
        matched: true,
        tambon: bestOpt.parts.tambon,
        amphoe: bestOpt.parts.amphoe,
        province: bestOpt.parts.province
      };
    }
    return { matched: false, tambon: '', amphoe: '', province: '' };
  }

  async function fillCustomerCard(parsed, btn = null) {
    const defaultLabel = btn?.dataset?.defaultLabel || 'วางข้อมูลลูกค้า';
    const setBtnState = (label, bg, resetMs = 0) => {
      if (!btn) return;
      btn.textContent = label;
      btn.style.background = bg;
      clearTimeout(btn._resetTimer);
      if (resetMs > 0) {
        btn._resetTimer = setTimeout(() => {
          if (!btn.isConnected) return;
          btn.textContent = defaultLabel;
          btn.style.background = '#00897b';
        }, resetMs);
      }
    };

    if (!parsed || (!parsed.name && !parsed.phone && !parsed.address && !parsed.deposit && !parsed.shirtSize)) {
      setBtnState('ไม่พบข้อมูลลูกค้าในคลิปบอร์ด', '#d97706', 2500);
      return { ok: false, error: 'ไม่พบข้อมูลลูกค้า' };
    }

    const found = findCustomerCardContainer();
    if (!found) {
      setBtnState('ไม่พบกล่องข้อมูลลูกค้า', '#dc2626', 2500);
      return { ok: false, error: 'ไม่พบกล่องข้อมูลลูกค้าบนหน้า Admeta' };
    }

    const { card } = found;
    card.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    setBtnState('กำลังวาง...', '#0284c7');

    const findControlByLabel = (labelText) => {
      const labels = Array.from(card.querySelectorAll('label, span, div, p')).filter(el => {
        if (!isElementVisible(el) || (el.children || []).length > 0) return false;
        const t = getElText(el);
        return t === labelText || t === `${labelText}:`;
      });
      for (const lbl of labels) {
        const ctrl = lbl.parentElement?.querySelector('input:not([type="hidden"]), select, textarea');
        if (ctrl && isElementVisible(ctrl)) return ctrl;
      }
      return null;
    };

    if (parsed.name) {
      const nameInput = card.querySelector('input[placeholder*="สมชาย"]') || findControlByLabel('ชื่อ');
      if (nameInput) setReactInputValue(nameInput, parsed.name);
    }

    if (parsed.phone) {
      const phoneInput = card.querySelector('input[placeholder*="08X"]') || findControlByLabel('โทร');
      if (phoneInput) setReactInputValue(phoneInput, parsed.phone);
    }

    if (parsed.address || parsed.postalCode) {
      const shipBtn = Array.from(card.querySelectorAll('button, [role="button"], div')).find(el => {
        if (!isElementVisible(el)) return false;
        return getElText(el) === 'จัดส่ง' && (el.children || []).length <= 1;
      });
      if (shipBtn) {
        triggerRealClick(shipBtn);
        await delay(120);
      }
    }

    let postalMatched = true;
    let finalAddr = parsed.address;
    if (parsed.postalCode) {
      const zipInput = card.querySelector('input[placeholder*="รหัส ปณ"]') || findControlByLabel('รหัส ปณ.');
      if (zipInput) {
        const zipRes = await selectAdmetaPostalOption(zipInput, parsed);
        postalMatched = zipRes.matched;
        if (zipRes.matched) {
          finalAddr = U.stripTrailingAddressAdminParts(finalAddr, {
            tambon: zipRes.tambon || parsed.tambon,
            amphoe: zipRes.amphoe || parsed.amphoe,
            province: zipRes.province || parsed.province
          });
        }
      }
    }

    if (finalAddr) {
      const addrInput = card.querySelector('input[placeholder*="บ้านเลขที่"], textarea[placeholder*="บ้านเลขที่"]');
      if (addrInput) setReactInputValue(addrInput, finalAddr);
    }

    if (parsed.deposit) {
      const depInput = findControlByLabel('มัดจำ');
      if (depInput) setReactInputValue(depInput, parsed.deposit);
    }

    if (parsed.shirtSize) {
      const shirtSelect = findControlByLabel('เสื้อ');
      if (shirtSelect && shirtSelect.tagName === 'SELECT') {
        const targetSize = parsed.shirtSize.toUpperCase();
        const opt = Array.from(shirtSelect.options || []).find(
          o => String(o.value || '').trim().toUpperCase() === targetSize ||
               String(o.text || '').trim().toUpperCase() === targetSize
        );
        if (opt) {
          shirtSelect.value = opt.value;
          shirtSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }

    if (parsed.postalCode && !postalMatched) {
      setBtnState('วางแล้ว (เช็กตำบล/ปณ.)', '#d97706', 3200);
    } else {
      setBtnState('วางข้อมูลแล้ว', '#16a34a', 2000);
    }
    return { ok: true, postalMatched };
  }

  async function fillFromClipboard(btn) {
    let parsed = null;
    try {
      const clipText = await navigator.clipboard.readText();
      parsed = U.parseCustomerText(clipText);
    } catch (_) {}

    if (!parsed || (!parsed.name && !parsed.phone && !parsed.address && !parsed.deposit && !parsed.shirtSize)) {
      try {
        const data = await chrome.storage.local.get(U.STORAGE_KEY_COPIED_CUSTOMER);
        const saved = data?.[U.STORAGE_KEY_COPIED_CUSTOMER];
        if (saved && (Date.now() - (Number(saved.copiedAt) || 0)) <= 30 * 60 * 1000) {
          parsed = saved;
        }
      } catch (_) {}
    }

    return fillCustomerCard(parsed, btn);
  }

  function ensurePasteButton() {
    if (!document.body) return;
    const path = String(window.location?.pathname || '').toLowerCase();
    if (!path.includes('/admin/spec-builder') && !path.includes('/admin/spec-diy')) {
      const old = document.getElementById(BTN_ID);
      if (old) old.remove();
      return;
    }

    // กันปุ่มซ้อนกรณีติดตั้งคู่กับ One Click ERP
    if (document.getElementById(ERP_BTN_ID)) {
      const old = document.getElementById(BTN_ID);
      if (old) old.remove();
      return;
    }

    const found = findCustomerCardContainer();
    if (!found) return;
    const { card } = found;
    if (card.querySelector(`#${BTN_ID}`)) return;

    try {
      if (window.getComputedStyle(card).position === 'static') {
        card.style.position = 'relative';
      }
    } catch (_) {
      if (!card.style.position) card.style.position = 'relative';
    }

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.dataset.defaultLabel = 'วางข้อมูลลูกค้า';
    btn.textContent = 'วางข้อมูลลูกค้า';
    btn.title = 'วางข้อมูลลูกค้าจาก Clipboard ลงกล่องนี้พร้อมเลือก ตำบล/อำเภอ/จังหวัด อัตโนมัติ';
    btn.style.cssText = `
      position: absolute;
      top: 8px;
      right: 12px;
      z-index: 10;
      background: #00897b;
      color: #ffffff;
      border: none;
      border-radius: 999px;
      padding: 4px 11px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      box-shadow: 0 1px 4px rgba(0, 137, 123, 0.25);
      transition: background 0.15s ease;
    `;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fillFromClipboard(btn);
    });

    card.appendChild(btn);
  }

  chrome.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.type !== 'OCC_FILL_ADMETA_CUSTOMER') return false;
    (async () => {
      const btn = document.getElementById(BTN_ID) || document.getElementById(ERP_BTN_ID);
      const res = await fillCustomerCard(msg.customer || null, btn);
      sendResponse(res);
    })();
    return true;
  });

  let btnTimer = null;
  if (document.body) {
    ensurePasteButton();
    new MutationObserver(() => {
      clearTimeout(btnTimer);
      btnTimer = setTimeout(ensurePasteButton, 250);
    }).observe(document.body, { childList: true, subtree: true });
  }
})();
