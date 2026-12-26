// ==================== Admeta SpecBuddy v2 SB Spec Extractor (One Click ERP) ====================
(function (global) {
  'use strict';

  const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  function isVisibleRect(r) {
    return Boolean(r && r.width > 0 && r.height > 0);
  }

  function getElText(el, preserveNewlines = false) {
    if (!el) return '';
    const inner = typeof el.innerText === 'string' ? el.innerText : '';
    const raw = inner.trim() !== '' ? inner : (typeof el.textContent === 'string' ? el.textContent : '');
    return preserveNewlines ? raw.trim() : raw.replace(/\s+/g, ' ').trim();
  }

  function isNotHiddenByCss(el) {
    let cur = el;
    for (let i = 0; i < 6 && cur && cur.nodeType === 1; i++) {
      if (cur.hidden || cur.getAttribute?.('aria-hidden') === 'true') return false;
      try {
        const style = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(cur) : null;
        if (style) {
          if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return false;
          }
          if (cur === el && (style.width === '0px' || style.height === '0px')) {
            return false;
          }
        }
      } catch (_) {}
      cur = cur.parentElement;
    }
    return true;
  }

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden || el.getAttribute?.('aria-hidden') === 'true') return false;
    try {
      const style = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(el) : null;
      if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
        return false;
      }
    } catch (_) {}
    const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
    if (isVisibleRect(r)) return true;
    if (el.offsetParent !== null && el.offsetParent !== undefined) return true;
    if (typeof document !== 'undefined' && document.hidden === true && isNotHiddenByCss(el)) {
      return true;
    }
    return false;
  }

  function isLoginPage() {
    try {
      const path = String(window.location?.pathname || '');
      if (/\/(?:login|signin|sign-in|auth)(?:\/|$|\?)/i.test(path)) return true;
    } catch (_) {}
    try {
      const pwInputs = Array.from(document.querySelectorAll('input[type="password"]'));
      if (pwInputs.some(isElementVisible)) {
        const bodyText = getElText(document.body);
        if (!bodyText.includes('จัดสเปคคอมพิวเตอร์') && !bodyText.includes('ปรับแต่งและอัปเกรดชิ้นส่วน')) {
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function isTextSearchInput(inp) {
    if (!inp || inp.nodeType !== 1) return false;
    const type = String(inp.getAttribute?.('type') || inp.type || 'text').toLowerCase();
    if (['checkbox', 'radio', 'date', 'datetime-local', 'time', 'month', 'week', 'hidden', 'submit', 'button', 'file', 'range', 'color', 'reset'].includes(type)) {
      return false;
    }
    return !inp.disabled && isElementVisible(inp);
  }

  function isLoadButton(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.getAttribute?.('aria-disabled') === 'true') return false;
    if (el.getAttribute?.('role') === 'switch') return false;
    if (!isElementVisible(el)) return false;
    const bt = getElText(el);
    if (!bt || bt.includes('สลับสาขา') || bt.includes('บิลเดิม')) return false;
    return bt === 'โหลด' || bt.endsWith(' โหลด') || bt === 'โหลดสเปค' || /^load$/i.test(bt);
  }

  function isChangeButton(btn) {
    if (!btn || btn.nodeType !== 1) return false;
    const t = getElText(btn);
    if (!t || !t.includes('เปลี่ยน') || t.length > 20) return false;
    if (t.includes('คำนวณ') || t.includes('เซตใหม่') || t.includes('เลือกเซต')) return false;
    return isElementVisible(btn);
  }

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function triggerRealClick(el) {
    if (!el) return;
    const init = { bubbles: true, cancelable: true, view: typeof window !== 'undefined' ? window : undefined };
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

  function mapCategoryToIuSlot(rawCat, productName) {
    const cat = String(rawCat || '').replace(/[●•:]/g, '').trim().toUpperCase();
    const name = String(productName || '').toUpperCase();

    if (/CASE\s*FAN|GAMING\s*GEAR|พัดลมเคส|เกมมิ่งเกียร์/.test(cat)) return 'ACCESSORY';
    if (/^CPU\b/.test(cat)) return 'CPU';
    if (/^MAINBOARD\b|^MB\b/.test(cat)) return 'MAINBOARD';
    if (/^VGA\b|^GPU\b|GRAPHIC/.test(cat)) return 'GRAPHIC CARD';
    if (/^RAM\b|^MEMORY\b/.test(cat)) return 'MEMORY';
    if (/^SSD\b|^HDD\b|^M\.2\b|^STORAGE\b/.test(cat)) return 'STORAGE';
    if (/^PSU\b|POWER/.test(cat)) return 'POWER SUPPLY';
    if (/^CASE\b/.test(cat)) return 'CASE';
    if (/^CS\b|COOL/.test(cat)) return 'COOLING SYSTEM';
    if (/^MONITOR\b/.test(cat)) return 'MONITOR';

    if (/CASE\s*FAN|พัดลมเคส/.test(name)) return 'ACCESSORY';
    if (/^CPU\s*\(ซีพียู\)/.test(name)) return 'CPU';
    if (/^MAINBOARD\b|เมนบอร์ด/.test(name)) return 'MAINBOARD';
    if (/^VGA\b|การ์ดจอ/.test(name)) return 'GRAPHIC CARD';
    if (/^M\.2\s*\(|^SSD\s*\(|^HDD\s*\(/.test(name)) return 'STORAGE';
    if (/^PSU\s*\(|อุปกรณ์จ่ายไฟ/.test(name)) return 'POWER SUPPLY';
    if (/^CASE\s*\(เคส\)/.test(name)) return 'CASE';
    if (/AIR COOLER|LIQUID COOLER|ซิงค์ลม|ชุดน้ำ/.test(name)) return 'COOLING SYSTEM';
    if (/MONITOR\s*\(จอมอนิเตอร์\)|จอมอนิเตอร์/.test(name)) return 'MONITOR';
    if (/\bRAM\s*\(แรม\)|\bDDR[345]\b/.test(name)) return 'MEMORY';
    return 'ACCESSORY';
  }

  function isDiySpecPage() {
    try {
      const pathAndHash = `${window.location?.pathname || ''} ${window.location?.hash || ''}`.toLowerCase();
      if (pathAndHash.includes('spec-builder-diy') || pathAndHash.includes('/admin/spec-diy')) return true;
      if (pathAndHash.includes('spec-builder-v2') && getElText(document.body).includes('ปรับแต่งและอัปเกรดชิ้นส่วน')) {
        return false;
      }
    } catch (_) {}
    const bt = getElText(document.body);
    if (bt.includes('ปรับแต่งและอัปเกรดชิ้นส่วน')) return false;
    return (
      bt.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น') ||
      bt.includes('จัดสเปกคอม DIY') ||
      bt.includes('จัดสเปคคอม DIY')
    );
  }

  function isGreenStyled(el) {
    if (!el || el.nodeType !== 1) return false;
    const cls = typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '');
    if (/(?:bg|text|border)-(?:green|emerald|teal)-[4567]00/i.test(cls)) return true;
    try {
      const style = window.getComputedStyle(el);
      for (const prop of ['color', 'backgroundColor']) {
        const val = style[prop] || '';
        const m = val.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
        if (m) {
          const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]);
          if (g >= 110 && g - r >= 40 && g - b >= 20) return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function isStrikethrough(el) {
    let cur = el;
    for (let i = 0; i < 4 && cur && cur.nodeType === 1; i++) {
      if (cur.tagName === 'S' || cur.tagName === 'DEL' || cur.tagName === 'STRIKE') return true;
      const cls = typeof cur.className === 'string' ? cur.className : '';
      if (cls.includes('line-through')) return true;
      try {
        if ((window.getComputedStyle(cur).textDecorationLine || '').includes('line-through')) return true;
      } catch (_) {}
      cur = cur.parentElement;
    }
    return false;
  }

  function isInsideReplacedFromText(el, stopEl) {
    let cur = el;
    for (let i = 0; i < 4 && cur && cur !== stopEl && cur.nodeType === 1; i++) {
      const txt = getElText(cur);
      if (txt.startsWith('เปลี่ยนจาก') || /^เดิม\s*:/.test(txt)) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function parsePriceDeltaFromRow(rowEl, options = {}) {
    const preferRightmost = Boolean(options && options.preferRightmost);
    const rowRect = typeof rowEl.getBoundingClientRect === 'function'
      ? rowEl.getBoundingClientRect()
      : { left: 0, width: 0 };
    const leaves = Array.from(rowEl.querySelectorAll('span, div, p, strong, b, td')).filter(el => {
      if (el.closest?.('button')) return false;
      const children = Array.from(el.children || []);
      if (children.length > 0) {
        if (children.length > 2 || children.some(ch => (ch.children || []).length > 0)) return false;
      }
      if (isStrikethrough(el)) return false;
      if (isInsideReplacedFromText(el, rowEl)) return false;
      return isElementVisible(el);
    });

    const priceCandidates = [];
    for (const el of leaves) {
      const t = getElText(el).replace(/\s+/g, '');
      const m = t.match(/^([+\-−]?)(฿?)([+\-−]?)(\d[\d,]*(?:\.\d{1,2})?)(?:บาท|\.-)?$/);
      if (!m) continue;
      if (m[1] && m[3]) continue;
      const sign = m[1] || m[3];
      const hasBaht = Boolean(m[2]);
      const rawNum = m[4];
      const digitsOnly = rawNum.replace(/\D/g, '');

      if (!sign && !hasBaht && !rawNum.includes(',')) continue;
      if (digitsOnly.length >= 9 && !rawNum.includes(',')) continue;

      const num = parseFloat(rawNum.replace(/,/g, ''));
      if (!Number.isFinite(num) || num > 5000000) continue;

      const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { left: 0 };
      const leftPos = Number.isFinite(r.left) ? r.left : 0;
      const isRightSide = rowRect.width > 0 ? leftPos >= rowRect.left + rowRect.width * 0.45 : true;
      const isNeg = sign === '-' || sign === '−';
      priceCandidates.push({
        el,
        left: leftPos,
        value: isNeg ? -num : num,
        score: (isRightSide ? 10 : 0) + (sign ? 5 : 0) + (hasBaht ? 4 : 0) + (isGreenStyled(el) ? 3 : 0)
      });
    }

    if (priceCandidates.length === 0) return null;
    priceCandidates.sort((a, b) => {
      if (preferRightmost && a.left !== b.left && Math.abs(b.left - a.left) >= 20) {
        return b.left - a.left;
      }
      if (b.score !== a.score) return b.score - a.score;
      return b.left - a.left;
    });
    return priceCandidates[0].value;
  }

  function readStepperQuantityFromRow(rowEl) {
    if (!rowEl) return 1;
    const inputs = Array.from(rowEl.querySelectorAll('input:not([type="hidden"])'));
    for (const inp of inputs) {
      const val = parseInt(String(inp.value || '').trim(), 10);
      if (Number.isFinite(val) && val >= 1 && val <= 99) return val;
    }
    const buttons = Array.from(rowEl.querySelectorAll('button')).filter(isElementVisible);
    const plusBtn = buttons.find(b => {
      const t = getElText(b);
      const meta = `${b.className || ''} ${b.getAttribute?.('aria-label') || ''} ${b.getAttribute?.('title') || ''}`.toLowerCase();
      return t === '+' || meta.includes('plus') || meta.includes('increment') || meta.includes('เพิ่มจำนวน');
    });
    const minusBtn = buttons.find(b => {
      const t = getElText(b);
      const meta = `${b.className || ''} ${b.getAttribute?.('aria-label') || ''} ${b.getAttribute?.('title') || ''}`.toLowerCase();
      return t === '-' || t === '−' || meta.includes('minus') || meta.includes('decrement') || meta.includes('ลดจำนวน');
    });
    const stepperParent = plusBtn?.parentElement || minusBtn?.parentElement;
    if (stepperParent && stepperParent !== rowEl) {
      const leaves = Array.from(stepperParent.querySelectorAll('span, div, p')).filter(el => {
        if (el.closest?.('button') || (el.children || []).length > 0) return false;
        return /^\d{1,2}$/.test(getElText(el));
      });
      if (leaves.length > 0) {
        const n = parseInt(getElText(leaves[0]), 10);
        if (Number.isFinite(n) && n >= 1 && n <= 99) return n;
      }
    }
    const smallBtns = buttons.filter(b => {
      const br = typeof b.getBoundingClientRect === 'function' ? b.getBoundingClientRect() : { width: 0 };
      const bt = getElText(b);
      return !bt.includes('เปลี่ยน') && br.width > 0 && br.width <= 44;
    });
    if (smallBtns.length >= 2) {
      const numLeaves = Array.from(rowEl.querySelectorAll('span, div, p')).filter(el => {
        if (el.closest?.('button') || (el.children || []).length > 0) return false;
        return /^\d{1,2}$/.test(getElText(el));
      });
      for (const nl of numLeaves) {
        const nr = typeof nl.getBoundingClientRect === 'function' ? nl.getBoundingClientRect() : null;
        if (!nr || nr.width <= 0) continue;
        const hasLeft = smallBtns.some(b => {
          const br = b.getBoundingClientRect();
          return Math.abs(br.top - nr.top) <= 14 && br.right <= nr.left + 8 && br.right >= nr.left - 30;
        });
        const hasRight = smallBtns.some(b => {
          const br = b.getBoundingClientRect();
          return Math.abs(br.top - nr.top) <= 14 && br.left >= nr.right - 8 && br.left <= nr.right + 30;
        });
        if (hasLeft && hasRight) {
          const n = parseInt(getElText(nl), 10);
          if (Number.isFinite(n) && n >= 1 && n <= 99) return n;
        }
      }
    }
    return 1;
  }

  function isNonVisibleCodeTag(el) {
    if (!el || el.nodeType !== 1) return true;
    return Boolean(el.closest?.('style, script, noscript, template, svg'));
  }

  function isPresetOptionalAddonSlot(category, productName) {
    const cat = String(category || '').trim().toUpperCase();
    if (cat === 'MONITOR' || cat === 'COOLING SYSTEM') return true;
    const nm = String(productName || '').toUpperCase();
    return /\b(?:MONITOR|AIR\s*COOLER|LIQUID\s*COOLER)\b|จอมอนิเตอร์|ซิงค์ลม|ชุดน้ำ/.test(nm);
  }

  function extractRowDetails(rowEl, forcedCategory = null) {
    const rawText = getElText(rowEl, true);
    if (!rawText) return null;

    const hasStrikethrough = Boolean(rowEl.querySelector?.('s, del, strike, [class*="line-through"]'));
    const hasReplacedOriginal = Boolean(
      rawText.includes('เปลี่ยนจาก') ||
      /เดิม\s*:/.test(rawText) ||
      rawText.includes('ทดแทน') ||
      hasStrikethrough
    );
    const hasExplicitAddon = /ซื้อเพิ่ม/.test(rawText);

    const activeTextParts = [];
    const activeWalker = document.createTreeWalker(rowEl, NodeFilter.SHOW_TEXT);
    let activeNode;
    while ((activeNode = activeWalker.nextNode())) {
      const parent = activeNode.parentElement;
      if (!parent || isNonVisibleCodeTag(parent) || parent.closest?.('button')) continue;
      if (isStrikethrough(parent)) continue;
      if (isInsideReplacedFromText(parent, rowEl)) continue;
      const t = (activeNode.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) activeTextParts.push(t);
    }
    const cleanText = activeTextParts.join(' ');

    let quantity = 1;
    const cleanWithoutParens = cleanText.replace(/\([^)]*\)/g, ' ');
    const qtyMatch =
      cleanText.match(/[x×]\s*(\d{1,2})\s*ชิ้น/i) ||
      rawText.match(/[x×]\s*(\d{1,2})\s*ชิ้น/i) ||
      cleanWithoutParens.match(/\b[x×]\s*(\d{1,2})\b/);
    if (qtyMatch) {
      const q = parseInt(qtyMatch[1], 10);
      if (Number.isFinite(q) && q >= 1 && q <= 99) quantity = q;
    }
    if (quantity === 1 && (forcedCategory === 'ACCESSORY' || isDiySpecPage())) {
      quantity = readStepperQuantityFromRow(rowEl);
    }

    let barcode = '';
    const barcodeMatch = cleanText.match(/(?<!\d)(\d{8,15}(?:\/\d{1,3})?)(?!\d)/);
    if (barcodeMatch) barcode = barcodeMatch[1];

    const priceDelta = parsePriceDeltaFromRow(rowEl, { preferRightmost: forcedCategory === 'ACCESSORY' });

    const knownCatRegex = /^(?:●|•)?\s*(Case\s*Fan|Gaming\s*Gear|CPU|Mainboard|MB|VGA|GPU|RAM|MEMORY|Storage|SSD|HDD|M\.2|PSU|CASE|Cooler|CS|Cooling|Monitor|Accessory)\b/i;
    let rawCat = forcedCategory || '';
    if (!rawCat) {
      const catMatch = cleanText.match(knownCatRegex) || rawText.match(knownCatRegex);
      if (catMatch) rawCat = catMatch[1];
    }

    const leafCandidates = [];
    const walker = document.createTreeWalker(rowEl, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || isNonVisibleCodeTag(parent) || parent.closest?.('button')) continue;
      if (isStrikethrough(parent)) continue;
      if (isInsideReplacedFromText(parent, rowEl)) continue;
      const t = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length < 3 || t.length > 260) continue;
      if (/\/\*|\{\s*[a-z-]+\s*:/i.test(t)) continue;
      if (t.startsWith('เปลี่ยนจาก') || /^เดิม\s*:/.test(t)) continue;
      if (/^[+\-−]?\s*฿?\s*[+\-−]?\s*[\d,]+(?:\.\d{1,2})?\s*(?:บาท|\.-)?$/.test(t.replace(/\s+/g, ''))) continue;
      if (/^[x×]\s*\d{1,2}\s*ชิ้น?$/i.test(t) || /^\d{1,2}\s*ชิ้น$/.test(t)) continue;
      if (/^\d{6,16}(?:\/\d{1,3})?$/.test(t)) continue;
      if (/^(?:เปลี่ยน|ลบ|เพิ่ม|ฟรี|ทดแทน|รวมในเซต|อัปเกรดแล้ว|อัพเกรดแล้ว|ซื้อเพิ่ม|ชิ้น|บาท)$/.test(t)) continue;
      if (/^(?:●|•)?\s*(?:Case\s*Fan|Gaming\s*Gear|CPU|Mainboard|MB|VGA|GPU|RAM|MEMORY|Storage|SSD|HDD|M\.2|PSU|CASE|Cooler|CS|Cooling|Cooling System|Monitor|Accessory)\s*:?$/i.test(t)) continue;
      if (/^(?:ปักหมุด|นครนายก\s*\d+\s*ชิ้น|LGA\d+|AM[45]|DDR[45]|Micro-ATX|ATX|Mini-ITX)$/i.test(t)) continue;

      let fontWeight = 400;
      try {
        const fw = window.getComputedStyle(parent).fontWeight;
        fontWeight = fw === 'bold' ? 700 : (parseInt(fw, 10) || 400);
      } catch (_) {}

      const cleanName = t.replace(/^(?:CPU|Mainboard|MB|VGA|GPU|GRAPHIC CARD|RAM|MEMORY|SSD|HDD|M\.2|PSU|CASE|CS|COOLING SYSTEM|Cooling|Monitor)\s*:\s*/i, '').trim();
      if (cleanName.length >= 4) {
        leafCandidates.push({ text: cleanName, score: cleanName.length + (fontWeight >= 600 ? 40 : 0) });
      }
    }

    if (leafCandidates.length === 0) return null;
    leafCandidates.sort((a, b) => b.score - a.score);
    const name = leafCandidates[0].text
      .replace(/\s+[x×]\s*\d{1,2}\s*ชิ้น\s*$/i, '')
      .trim();

    if (!name || name.length < 4) return null;

    const category = forcedCategory || mapCategoryToIuSlot(rawCat, name);
    if (
      quantity === 1 &&
      isPresetOptionalAddonSlot(category, name) &&
      (!hasReplacedOriginal || hasExplicitAddon)
    ) {
      quantity = readStepperQuantityFromRow(rowEl);
    }
    const finalDelta = priceDelta === null ? 0 : priceDelta;
    const absDelta = Math.abs(finalDelta);
    const unitPrice = absDelta > 0
      ? (quantity > 1 ? Math.round((absDelta / quantity) * 100) / 100 : absDelta)
      : 0;
    const isReplace = Boolean(
      rawText.includes('ทดแทน') ||
      (finalDelta === 0 && hasReplacedOriginal)
    );
    return {
      category,
      name,
      barcode,
      quantity,
      priceDelta: finalDelta,
      unitPrice,
      isReplace,
      hasReplacedOriginal,
      hasExplicitAddon
    };
  }

  function isChangedOrAddedSpecRow(rowEl) {
    const txt = getElText(rowEl);
    if (txt.includes('เปลี่ยนจาก') || /เดิม\s*:/.test(txt) || txt.includes('ทดแทน') || txt.includes('ซื้อเพิ่ม')) return true;
    if (rowEl.querySelector?.('s, del, strike, [class*="line-through"]')) return true;

    if (isGreenStyled(rowEl)) return true;
    const styledEls = Array.from(rowEl.querySelectorAll('span, div, p')).filter(el => !el.closest?.('button'));
    if (styledEls.some(isGreenStyled)) return true;

    const buttons = Array.from(rowEl.querySelectorAll('button')).filter(isElementVisible);
    const hasDeleteBtn = buttons.some(b => {
      const bt = getElText(b);
      const cls = `${b.className || ''} ${b.getAttribute?.('title') || ''} ${b.getAttribute?.('aria-label') || ''}`.toLowerCase();
      return (bt === '' && b.querySelector?.('svg')) || cls.includes('trash') || cls.includes('delete') || cls.includes('remove') || bt === 'ลบ';
    });
    if (hasDeleteBtn) return true;

    const delta = parsePriceDeltaFromRow(rowEl);
    if (delta !== null && delta !== 0) return true;

    return false;
  }

  function findSectionContainer(headingKeyword) {
    const normKeyword = String(headingKeyword || '').replace(/\s+/g, '');
    const headings = Array.from(document.querySelectorAll('div, span, h1, h2, h3, h4, h5, h6, p, header, strong, b, label')).filter(el => {
      const t = getElText(el);
      if (!t || t.length > 140 || !t.replace(/\s+/g, '').includes(normKeyword)) return false;
      if (!isElementVisible(el)) return false;
      const hasNested = Array.from(el.children || []).some(
        ch => getElText(ch).replace(/\s+/g, '').includes(normKeyword) && isElementVisible(ch)
      );
      return !hasNested;
    });

    const isAccessoryHeading = headingKeyword.includes('อุปกรณ์เสริม');
    for (const h of headings) {
      let cur = h.parentElement;
      for (let depth = 0; depth < 8 && cur && cur !== document.body; depth++) {
        const r = typeof cur.getBoundingClientRect === 'function' ? cur.getBoundingClientRect() : { width: 0, height: 0 };
        const hasEnoughSize = (r.height > 80 && r.width > 300) || (document.hidden === true && r.width === 0);
        if (hasEnoughSize) {
          const text = getElText(cur).replace(/\s+/g, '');
          if (headingKeyword.includes('ปรับแต่ง') && text.includes('อุปกรณ์เสริมและสินค้าอิสระ')) {
            return (cur.children || []).length > 1 ? h.parentElement?.parentElement || cur : cur;
          }
          if (isAccessoryHeading && (text.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') || text.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น'))) {
            break;
          }
          if (isAccessoryHeading) {
            if (
              text.includes('รายการ') ||
              text.includes('ยังไม่มีอุปกรณ์เสริม') ||
              text.includes('ราคา/หน่วย') ||
              text.includes('ราคารวม') ||
              text.includes('฿')
            ) {
              return cur;
            }
          } else if (cur.querySelectorAll('button').length >= 1) {
            return cur;
          }
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function extractPresetCodeFromAdmetaPage() {
    if (isDiySpecPage()) return '';
    const parseCode = (raw) => {
      if (!raw) return '';
      const withoutSb = String(raw).replace(/\bSB-\d{4}-\d{4,6}\b/gi, ' ');
      if (typeof global.IHC_EXT?.parseComsetCodeFromText === 'function') {
        const parsed = global.IHC_EXT.parseComsetCodeFromText(withoutSb);
        if (parsed) return parsed;
      }
      const m = withoutSb.match(/\b([A-Z0-9]{2,15}-[A-Z0-9]{2,15}-[0-9]{2,5}|[A-Z]{2,12}-[0-9]{2,5})\b/);
      return m ? m[1] : '';
    };

    const sec1 =
      findSectionContainer('สเปกคอมพิวเตอร์ตั้งต้น') ||
      findSectionContainer('สเปคคอมพิวเตอร์ตั้งต้น') ||
      findSectionContainer('ค้นหาและเลือกสเปกคอมพิวเตอร์ตั้งต้น');
    if (sec1) {
      const code = parseCode(getElText(sec1));
      if (code) return code;
    }

    const badge = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4')).find(el => {
      if (!isElementVisible(el)) return false;
      const t = getElText(el);
      return t === 'สเปกคอมพิวเตอร์ตั้งต้น' || t === 'สเปคคอมพิวเตอร์ตั้งต้น';
    });
    if (badge) {
      let cur = badge.parentElement;
      for (let d = 0; d < 4 && cur && cur !== document.body; d++) {
        const code = parseCode(getElText(cur));
        if (code) return code;
        cur = cur.parentElement;
      }
    }

    return '';
  }

  function extractBillingAndCustomerFromAdmeta() {
    const cleanText = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
    const parseNum = (s) => {
      const m = String(s || '').match(/([\d,]+(?:\.\d+)?)/);
      if (!m) return 0;
      const n = parseFloat(m[1].replace(/,/g, ''));
      return Number.isFinite(n) ? n : 0;
    };
    const formatNum = (n) => (n > 0 ? Math.round(n).toLocaleString('en-US') : '');

    let netTotalNum = 0;
    let depositNum = null;
    let codNum = null;
    let shirtItem = '';
    let customerName = '';
    let phone = '';
    let address = '';
    let postalCode = '';
    let tambon = '';
    let amphoe = '';
    let province = '';

    // 1) อ่านจากกล่อง "ข้อความส่งลูกค้า" (textarea) ก่อนเพราะมี ยอดรวมสุทธิ / มัดจำ / ยอดคงเหลือ / เสื้อ / ลูกค้า / ที่อยู่ ครบ
    const textareas = Array.from(document.querySelectorAll('textarea')).filter(isElementVisible);
    const customerMsgTa = textareas.find(ta => {
      const v = String(ta.value || '');
      return v.includes('ยอดรวมสุทธิ') || v.includes('ลูกค้า:') || v.includes('ที่อยู่:');
    });
    const msgText = customerMsgTa ? String(customerMsgTa.value || '') : '';
    if (msgText) {
      const lines = msgText.split(/\r?\n/).map(l => cleanText(l)).filter(Boolean);
      for (const line of lines) {
        if (!netTotalNum && /^ยอดรวมสุทธิ\s*:/i.test(line)) {
          netTotalNum = parseNum(line);
        } else if (depositNum === null && /^มัดจำ\s*:/i.test(line)) {
          depositNum = parseNum(line);
        } else if (codNum === null && /^ยอดคงเหลือ\s*:/i.test(line)) {
          codNum = parseNum(line);
        } else if (!shirtItem && /^เสื้อ\s*:/i.test(line)) {
          const sm = line.match(/^เสื้อ\s*:\s*([A-Za-z0-9]+)/i);
          if (sm && sm[1]) shirtItem = `เสื้อ : ${sm[1].toUpperCase()}`;
        } else if (!customerName && /^ลูกค้า\s*:/i.test(line)) {
          const rest = line.replace(/^ลูกค้า\s*:\s*/i, '').trim();
          const pm = rest.match(/(0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{3,4})/);
          if (pm) {
            phone = pm[1].replace(/[-\s]/g, '');
            customerName = rest.replace(pm[0], '').replace(/\s{2,}/g, ' ').trim();
          } else {
            customerName = rest;
          }
        } else if (!address && /^ที่อยู่\s*:/i.test(line)) {
          address = line.replace(/^ที่อยู่\s*:\s*/i, '').trim();
        }
      }
    }

    // 2) Fallback / เติมจาก "ยอดสุทธิชำระ" มุมขวาบน
    if (!netTotalNum) {
      const bt = getElText(document.body);
      const m = bt.match(/ยอดสุทธิชำระ\s*฿?\s*([\d,]+(?:\.\d{1,2})?)/);
      if (m) netTotalNum = parseNum(m[1]);
    }

    // 3) Fallback / เติมจากกล่อง "ข้อมูลลูกค้า" (input / select)
    const customerCard = findSectionContainer('ข้อมูลลูกค้า');
    if (customerCard) {
      const findLabeledControl = (labelKeyword) => {
        const labels = Array.from(customerCard.querySelectorAll('label, span, div, p')).filter(el => {
          if (!isElementVisible(el) || (el.children || []).length > 0) return false;
          const t = getElText(el);
          return t === labelKeyword || t === `${labelKeyword}:`;
        });
        for (const lbl of labels) {
          const parent = lbl.parentElement;
          if (!parent) continue;
          const ctrl = parent.querySelector('input:not([type="hidden"]), select, textarea');
          if (ctrl && isElementVisible(ctrl)) return ctrl;
        }
        return null;
      };

      if (!customerName) {
        const nameCtrl = findLabeledControl('ชื่อ');
        if (nameCtrl && cleanText(nameCtrl.value)) customerName = cleanText(nameCtrl.value);
      }
      if (!phone) {
        const phoneCtrl = findLabeledControl('โทร');
        if (phoneCtrl && cleanText(phoneCtrl.value)) phone = cleanText(phoneCtrl.value).replace(/[-\s]/g, '');
      }
      if (depositNum === null) {
        const depCtrl = findLabeledControl('มัดจำ');
        if (depCtrl && String(depCtrl.value || '').trim() !== '') {
          const parsedDep = parseNum(depCtrl.value);
          if (parsedDep > 0) depositNum = parsedDep;
        }
      }
      if (!shirtItem) {
        const shirtCtrl = findLabeledControl('เสื้อ');
        const sv = shirtCtrl ? cleanText(shirtCtrl.value) : '';
        if (sv && /^[A-Za-z0-9]{1,5}$/.test(sv)) {
          shirtItem = `เสื้อ : ${sv.toUpperCase()}`;
        }
      }

      const cardInputs = Array.from(customerCard.querySelectorAll('input:not([type="hidden"])')).filter(isElementVisible);
      for (const inp of cardInputs) {
        const val = cleanText(inp.value);
        if (!val) continue;
        if (!postalCode && /^\d{5}$/.test(val)) {
          postalCode = val;
        } else if (!tambon && /(?:ต\.|แขวง|ตำบล)/.test(val) && /(?:อ\.|เขต|อำเภอ)/.test(val)) {
          const tm = val.match(/(?:ต\.|แขวง|ตำบล)\s*([^\s,]+)/);
          const am = val.match(/(?:อ\.|เขต|อำเภอ)\s*([^\s,]+)/);
          const pm = val.match(/(?:จ\.|จังหวัด)\s*([^\s,]+)/);
          if (tm) tambon = tm[1];
          if (am) amphoe = am[1];
          if (pm) province = /^(?:กรุงเทพ|กทม)/.test(pm[1]) ? 'กรุงเทพมหานคร' : pm[1];
        }
      }
    }

    if (address && (!postalCode || !tambon || !amphoe || !province)) {
      const zm = address.match(/\b(\d{5})\b/);
      if (zm && !postalCode) postalCode = zm[1];
      const tm = address.match(/(?:ต\.|แขวง|ตำบล)\s*([^\s,]+)/);
      const am = address.match(/(?:อ\.|เขต|อำเภอ)\s*([^\s,]+)/);
      const pm = address.match(/(?:จ\.|จังหวัด)\s*([^\s,\d]+)/);
      if (tm && !tambon) tambon = tm[1];
      if (am && !amphoe) amphoe = am[1];
      if (pm && !province) province = /^(?:กรุงเทพ|กทม)/.test(pm[1]) ? 'กรุงเทพมหานคร' : pm[1];
    }

    if (netTotalNum > 0 && depositNum !== null && codNum === null) {
      codNum = Math.max(0, netTotalNum - depositNum);
    } else if (netTotalNum > 0 && depositNum === null && codNum !== null) {
      depositNum = Math.max(0, netTotalNum - codNum);
    }

    return {
      totalAmount: formatNum(netTotalNum),
      depositAmount: depositNum !== null ? (depositNum > 0 ? formatNum(depositNum) : '0') : '',
      codAmount: codNum !== null ? (codNum > 0 ? formatNum(codNum) : '0') : '',
      shirtItem,
      customer: {
        name: customerName,
        phone,
        address,
        postalCode,
        tambon,
        amphoe,
        province
      }
    };
  }

  function parseStockFromAdmetaRow(rowEl) {
    if (!rowEl) return null;
    let lowest = null;
    const consider = (val) => {
      if (val !== 0 && val !== 1) return;
      if (lowest === null || val < lowest) lowest = val;
    };

    const parseText = (raw) => {
      const t = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!t || t.length > 120) return null;
      if (/^[x×]\s*\d+/i.test(t) || /^฿/.test(t)) return null;
      if (/(?:สินค้าหมด|หมดสต็อก|หมดสต๊อก|ของหมด|ไม่มีของ|ไม่พร้อมส่ง|out\s*of\s*stock|sold\s*out)/i.test(t)) {
        return 0;
      }
      if (/^หมด$/i.test(t)) return 0;
      const mLabel = t.match(/(?:สต็อก|สต๊อก|คงเหลือ|เหลือ|ว่าง|พร้อมส่ง|stock)\s*[:：]?\s*([01])(?:\s*(?:ชิ้น|ตัว|ชุด|ใบ))?(?!\d)/i);
      if (mLabel) return Number(mLabel[1]);
      return null;
    };

    const candidates = Array.from(rowEl.querySelectorAll('span, div, p, small, b, strong, badge'));
    for (const el of candidates) {
      if (isNonVisibleCodeTag(el) || !isElementVisible(el)) continue;
      if (el.closest?.('button')) continue;
      if (isStrikethrough(el) || isInsideReplacedFromText(el, rowEl)) continue;

      const dataStock = el.getAttribute?.('data-stock');
      if (dataStock !== null && dataStock !== undefined && /^\s*[01]\s*$/.test(dataStock)) {
        consider(Number(dataStock.trim()));
      }
      const titleAttr = el.getAttribute?.('title') || el.getAttribute?.('aria-label') || '';
      if (titleAttr) consider(parseText(titleAttr));

      if ((el.children || []).length <= 2) {
        consider(parseText(getElText(el)));
      }
      if (lowest === 0) return 0;
    }
    return lowest;
  }

  function extractStockItemInfoFromAdmetaRow(rowEl, existingDetail = null) {
    const rawText = getElText(rowEl, true);
    const knownCatRegex = /(?:^|\n|\s)(?:●|•)?\s*(Case\s*Fan|Gaming\s*Gear|CPU|Mainboard|MB|VGA|GPU|RAM|MEMORY|Storage|SSD|HDD|M\.2|PSU|CASE|Cooler|CS|Cooling|Monitor|Accessory)\b/i;
    const catMatch = rawText.match(knownCatRegex);
    const rawCat = existingDetail?.category || (catMatch ? catMatch[1].toUpperCase() : '');
    const shortCat = mapCategoryToIuSlot(rawCat, existingDetail?.name || '') || rawCat || '';

    const junkRe = /^[:：\-–—\s]*(?:สินค้าหมด|หมดสต็อก|หมดสต๊อก|ของหมด|ไม่มีของ|ไม่พร้อมส่ง|หมด|out\s*of\s*stock|sold\s*out|(?:สต็อก|สต๊อก|คงเหลือ|เหลือ|stock)\s*[:：]?\s*\d+(?:\s*ชิ้น)?)\s*$/i;
    let name = existingDetail?.name || '';
    if (!name || junkRe.test(name)) {
      const detail = extractRowDetails(rowEl, null);
      if (detail?.name && !junkRe.test(detail.name)) name = detail.name;
    }
    if (!name || junkRe.test(name)) {
      name = shortCat ? 'ไม่มีสินค้าในสเปกตั้งต้น' : '';
    }
    return { category: shortCat, name };
  }

  function extractUpgradesFromAdmetaPage() {
    const isDiy = isDiySpecPage();
    const presetCode = isDiy ? '' : extractPresetCodeFromAdmetaPage();
    const upgrades = [];
    const stockAlerts = [];
    const seenStockKeys = new Set();
    const pushStockAlert = (name, stock, category = '') => {
      const cleanName = String(name || '').replace(/\s+/g, ' ').trim();
      const cleanCat = String(category || '').trim().toUpperCase();
      if (!cleanName || (stock !== 0 && stock !== 1)) return;
      const key = `${cleanCat}|${cleanName.toLowerCase()}`;
      if (seenStockKeys.has(key)) return;
      seenStockKeys.add(key);
      stockAlerts.push({ category: cleanCat, name: cleanName, stock, level: stock === 0 ? 'out' : 'low', source: 'admeta' });
    };
    const seenNames = new Set();
    const usedDiyMainSlots = new Set();
    const diyMainSlotSet = new Set([
      'CPU', 'COOLING SYSTEM', 'MAINBOARD', 'GRAPHIC CARD',
      'MEMORY', 'STORAGE', 'POWER SUPPLY', 'CASE', 'MONITOR'
    ]);

    const changeButtons = Array.from(document.querySelectorAll('button')).filter(isChangeButton);

    const seenRows = new Set();
    for (const btn of changeButtons) {
      let cur = btn.parentElement;
      let matchedRow = null;
      for (let depth = 0; depth < 8 && cur && cur !== document.body; depth++) {
        const curText = getElText(cur);
        if (
          curText.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') ||
          curText.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น') ||
          curText.includes('อุปกรณ์เสริม และ สินค้าอิสระ')
        ) {
          break;
        }
        const btnCount = Array.from(cur.querySelectorAll('button')).filter(isChangeButton).length;
        if (btnCount > 1) break;
        const r = typeof cur.getBoundingClientRect === 'function' ? cur.getBoundingClientRect() : { width: 0, height: 0 };
        if (r.height > 360) break;
        if ((r.width > 250 && r.height >= 40) || (document.hidden === true && r.width === 0 && btnCount === 1)) {
          matchedRow = cur;
        }
        cur = cur.parentElement;
      }
      if (!matchedRow || seenRows.has(matchedRow)) continue;
      seenRows.add(matchedRow);

      const rowStock = parseStockFromAdmetaRow(matchedRow);
      if (!isDiy && !isChangedOrAddedSpecRow(matchedRow)) {
        if (rowStock === 0 || rowStock === 1) {
          const stInfo = extractStockItemInfoFromAdmetaRow(matchedRow, null);
          pushStockAlert(stInfo.name, rowStock, stInfo.category);
        }
        continue;
      }

      const detail = extractRowDetails(matchedRow, null);
      if (rowStock === 0 || rowStock === 1) {
        const stInfo = extractStockItemInfoFromAdmetaRow(matchedRow, detail);
        pushStockAlert(stInfo.name, rowStock, stInfo.category);
      }
      if (!detail) continue;

      if (isDiy) {
        if (diyMainSlotSet.has(detail.category) && !usedDiyMainSlots.has(detail.category)) {
          usedDiyMainSlots.add(detail.category);
          detail.isAdditional = false;
        } else {
          detail.isAdditional = true;
        }
        upgrades.push(detail);
      } else if (!seenNames.has(detail.name)) {
        if (
          isPresetOptionalAddonSlot(detail.category, detail.name) &&
          (!detail.hasReplacedOriginal || detail.hasExplicitAddon)
        ) {
          detail.isAdditional = true;
        } else {
          detail.isAdditional = false;
        }
        seenNames.add(detail.name);
        upgrades.push(detail);
      }
    }

    const extractAccessoryRowsFromRoot = (rootEl) => {
      if (!rootEl) return [];
      const rootTextNorm = getElText(rootEl).replace(/\s+/g, '');
      if (rootTextNorm.includes('ยังไม่มีอุปกรณ์เสริม')) return [];

      const found = [];
      const addUnique = (row) => {
        if (!row || row === rootEl || seenRows.has(row)) return;
        if (found.includes(row)) return;
        found.push(row);
      };

      const tableRows = Array.from(rootEl.querySelectorAll('tr')).filter(tr => {
        if (!isElementVisible(tr)) return false;
        const t = getElText(tr);
        if (!t || t.includes('ราคา/หน่วย') || t.includes('อุปกรณ์เสริม และ สินค้าอิสระ') || t.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') || t.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น')) return false;
        return /฿\s*[\d,]+/.test(t);
      });
      for (const tr of tableRows) addUnique(tr);

      if (found.length === 0) {
        const priceNodes = Array.from(rootEl.querySelectorAll('span, div, p, strong, b, td')).filter(el => {
          if (el.closest?.('button') || isNonVisibleCodeTag(el) || !isElementVisible(el)) return false;
          if ((el.children || []).length > 2) return false;
          const t = getElText(el).replace(/\s+/g, '');
          return /^฿\d[\d,]*(?:\.\d{1,2})?$/.test(t);
        });

        for (const pn of priceNodes) {
          let cur = pn.parentElement;
          for (let depth = 0; depth < 7 && cur && cur !== rootEl && cur !== document.body; depth++) {
            const curText = getElText(cur);
            if (
              curText.includes('อุปกรณ์เสริม และ สินค้าอิสระ') ||
              curText.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') ||
              curText.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น') ||
              curText.includes('ราคา/หน่วย')
            ) {
              break;
            }
            const r = typeof cur.getBoundingClientRect === 'function' ? cur.getBoundingClientRect() : { width: 0, height: 0 };
            if (r.height > 260) break;
            const hasBtn = cur.querySelectorAll('button').length >= 1;
            const isRowSize = (r.width >= 300 && r.height >= 36) || (document.hidden === true && r.width === 0 && curText.length >= 20);
            if (hasBtn && isRowSize) {
              addUnique(cur);
              break;
            }
            cur = cur.parentElement;
          }
        }
      }

      return found.filter(row => !found.some(other => other !== row && row.contains?.(other)));
    };

    let leafAccRows = [];
    const accSection = findSectionContainer('อุปกรณ์เสริม และ สินค้าอิสระ') || findSectionContainer('สินค้าอิสระ');
    if (accSection) {
      leafAccRows = extractAccessoryRowsFromRoot(accSection);
    }

    if (leafAccRows.length === 0) {
      const tableHeaderEl = Array.from(document.querySelectorAll('th, td, div, span, p')).find(el => {
        if (!isElementVisible(el)) return false;
        const t = getElText(el);
        return t === 'ราคา/หน่วย' || t === 'ราคารวม';
      });
      if (tableHeaderEl) {
        let cur = tableHeaderEl.parentElement;
        for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
          const ct = getElText(cur);
          if (ct.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') || ct.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น')) break;
          if (/฿\s*[\d,]+/.test(ct)) {
            leafAccRows = extractAccessoryRowsFromRoot(cur);
            if (leafAccRows.length > 0) break;
          }
          cur = cur.parentElement;
        }
      }
    }

    if (leafAccRows.length === 0) {
      let maxSec2Bottom = 0;
      for (const rEl of seenRows) {
        const rr = typeof rEl.getBoundingClientRect === 'function' ? rEl.getBoundingClientRect() : null;
        if (rr && rr.bottom > maxSec2Bottom) maxSec2Bottom = rr.bottom;
      }
      if (maxSec2Bottom > 0) {
        const barcodeNodes = Array.from(document.querySelectorAll('span, div, p, small')).filter(el => {
          if (el.closest?.('button') || isNonVisibleCodeTag(el) || !isElementVisible(el)) return false;
          if ((el.children || []).length > 1) return false;
          const t = getElText(el);
          if (!/^\d{10,15}$/.test(t)) return false;
          const er = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
          return er && er.top >= maxSec2Bottom - 5;
        });
        const fallbackRows = [];
        for (const bn of barcodeNodes) {
          let cur = bn.parentElement;
          for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
            const ct = getElText(cur);
            if (ct.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') || ct.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น') || ct.includes('อุปกรณ์เสริม และ สินค้าอิสระ') || ct.includes('ราคา/หน่วย')) break;
            const cr = typeof cur.getBoundingClientRect === 'function' ? cur.getBoundingClientRect() : { width: 0, height: 0 };
            if (cr.height > 240) break;
            if (cr.width >= 300 && cr.height >= 36 && /฿\s*[\d,]+/.test(ct) && cur.querySelectorAll('button').length >= 1) {
              if (!fallbackRows.includes(cur) && !seenRows.has(cur)) fallbackRows.push(cur);
              break;
            }
            cur = cur.parentElement;
          }
        }
        leafAccRows = fallbackRows.filter(row => !fallbackRows.some(other => other !== row && row.contains?.(other)));
      }
    }

    for (const matchedRow of leafAccRows) {
      const detail = extractRowDetails(matchedRow, 'ACCESSORY');
      const accStock = parseStockFromAdmetaRow(matchedRow);
      if (accStock === 0 || accStock === 1) {
        const stInfo = extractStockItemInfoFromAdmetaRow(matchedRow, detail);
        pushStockAlert(stInfo.name, accStock, stInfo.category || 'ACCESSORY');
      }
      if (detail && !seenNames.has(detail.name)) {
        detail.isAdditional = true;
        seenNames.add(detail.name);
        upgrades.push(detail);
      }
    }

    const totalDelta = isDiy ? 0 : upgrades.reduce((sum, u) => sum + (Number(u.priceDelta) || 0), 0);
    return { specMode: isDiy ? 'diy' : 'preset', presetCode, upgrades, totalDelta, stockAlerts };
  }

  async function waitForElement(finderFn, timeoutMs = 15000, intervalMs = 200) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const found = finderFn();
        if (found) return found;
      } catch (_) {}
      await delay(intervalMs);
    }
    return null;
  }

  async function runAdmetaSbJob(job) {
    const { admetaJobId, sbCode } = job;
    const cleanSb = String(sbCode || '').trim().toUpperCase();
    const sbTokenRegex = new RegExp(`(?<![A-Z0-9-])${escapeRegex(cleanSb)}(?![A-Z0-9-])`);

    const report = async (payload) => {
      try {
        await chrome.runtime.sendMessage({
          type: 'ERP_ADMETA_RESULT',
          admetaJobId,
          sbCode: cleanSb,
          ...payload
        });
      } catch (_) {}
    };

    try {
      const isOnDiyRoute = () => {
        try {
          const pathAndHash = `${window.location?.pathname || ''} ${window.location?.hash || ''}`.toLowerCase();
          return pathAndHash.includes('spec-builder-diy') || pathAndHash.includes('/admin/spec-diy');
        } catch (_) {
          return false;
        }
      };

      const hasSbInDom = () => {
        const bt = getElText(document.body).toUpperCase();
        if (bt.includes(cleanSb)) return true;
        const inputs = Array.from(document.querySelectorAll('input, textarea'));
        return inputs.some(inp => String(inp.value || '').toUpperCase().includes(cleanSb));
      };

      const isAlreadyLoadedOnPage = ({ allowDiyRouteWithoutSb = false } = {}) => {
        const bt = getElText(document.body);
        const onDiyPage = isDiySpecPage();
        if (!bt.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') && !onDiyPage) return false;
        const hasChangeBtn = Array.from(document.querySelectorAll('button')).some(isChangeButton);
        if (!hasChangeBtn) return false;
        if (hasSbInDom()) return true;
        return Boolean(allowDiyRouteWithoutSb && isOnDiyRoute());
      };

      let alreadyLoaded = isAlreadyLoadedOnPage();
      const urlHasSb = String(window.location?.href || '').toUpperCase().includes(cleanSb);
      if (!alreadyLoaded && (isOnDiyRoute() || urlHasSb)) {
        const redirectStart = Date.now();
        const waitMs = isOnDiyRoute() ? 8000 : 4500;
        const redirectReady = await waitForElement(() => {
          if (isLoginPage()) return 'LOGIN_REQUIRED';
          if (isAlreadyLoadedOnPage()) return true;
          if (isOnDiyRoute() && Date.now() - redirectStart >= 1500 && isAlreadyLoadedOnPage({ allowDiyRouteWithoutSb: true })) {
            return true;
          }
          return null;
        }, waitMs, 200);

        if (redirectReady === 'LOGIN_REQUIRED') {
          await report({ ok: false, error: 'กรุณาล็อกอิน Admeta ก่อน' });
          return;
        }
        alreadyLoaded = Boolean(redirectReady);
      }

      if (!alreadyLoaded) {
        const historyBtn = await waitForElement(() => {
          if (isLoginPage()) return 'LOGIN_REQUIRED';
          const btns = Array.from(document.querySelectorAll('button, a, [role="button"], [class*="cursor-pointer"]')).filter(el => {
            if (!isElementVisible(el)) return false;
            const t = getElText(el);
            if (!t || t.length > 20) return false;
            if (t.includes('ประวัติการจัดสเปค')) return false;
            return (
              t === 'ประวัติ' ||
              t === 'ประวัติบิล' ||
              t === 'ประวัติสเปค' ||
              t.endsWith(' ประวัติ') ||
              /^ประวัติ\s*\(\d+\)$/.test(t) ||
              /^ประวัติ\s+\d+$/.test(t)
            );
          });
          if (btns.length === 0) return null;
          btns.sort((a, b) => {
            const ta = getElText(a);
            const tb = getElText(b);
            const score = (el, t) => (t === 'ประวัติ' ? 10 : 0) + (el.tagName === 'BUTTON' ? 5 : (el.tagName === 'A' ? 2 : 0));
            return score(b, tb) - score(a, ta);
          });
          return btns[0];
        }, 15000);

        if (historyBtn === 'LOGIN_REQUIRED') {
          await report({ ok: false, error: 'กรุณาล็อกอิน Admeta ก่อน' });
          return;
        }

        if (!historyBtn) {
          await report({ ok: false, error: 'ไม่พบปุ่ม "ประวัติ" บนหน้า Admeta (อาจยังไม่ได้ล็อกอิน)' });
          return;
        }

        triggerRealClick(historyBtn);

        const isRealSbSearchInput = (inp) => {
          if (!isTextSearchInput(inp)) return false;
          const ph = (inp.getAttribute?.('placeholder') || '').trim();
          if (/เลขที่สเปค|โทเค็น|ค้นหา|รหัส|sb|search/i.test(ph)) return true;
          const parentTxt = getElText(inp.parentElement || {}).toLowerCase();
          if (parentTxt.startsWith('page') || /\bpage\b/.test(parentTxt)) return false;
          const r = typeof inp.getBoundingClientRect === 'function' ? inp.getBoundingClientRect() : null;
          if (r && r.width > 0 && r.width < 120) return false;
          return false;
        };

        const isValidHistoryModal = (el) => {
          if (!isElementVisible(el)) return false;
          const t = getElText(el);
          if (!t.includes('ประวัติการจัดสเปค') && !t.includes('Build History')) return false;
          const inputs = Array.from(el.querySelectorAll('input'));
          if (inputs.some(isRealSbSearchInput)) return true;
          const hasSearchBtn = Array.from(el.querySelectorAll('button, [role="button"]')).some(b => getElText(b) === 'ค้นหา');
          const hasWideInput = inputs.some(inp => {
            if (!isTextSearchInput(inp)) return false;
            const pt = getElText(inp.parentElement || {}).toLowerCase();
            if (/\bpage\b/.test(pt)) return false;
            const r = typeof inp.getBoundingClientRect === 'function' ? inp.getBoundingClientRect() : null;
            return !r || r.width === 0 || r.width >= 120;
          });
          return hasSearchBtn && hasWideInput;
        };

        const modal = await waitForElement(() => {
          const candidates = Array.from(document.querySelectorAll('[role="dialog"], [class*="modal"], [class*="fixed"]')).filter(isValidHistoryModal);
          if (candidates.length > 0) {
            candidates.sort((a, b) => getElText(a).length - getElText(b).length);
            return candidates[0];
          }
          const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, span, div, p')).filter(el => {
            if (!isElementVisible(el)) return false;
            const t = getElText(el);
            return t.length <= 120 && (t.includes('ประวัติการจัดสเปค') || t.includes('Build History'));
          });
          for (const h of headings) {
            let cur = h.parentElement;
            for (let depth = 0; depth < 7 && cur && cur !== document.body; depth++) {
              if (isValidHistoryModal(cur)) return cur;
              cur = cur.parentElement;
            }
          }
          return null;
        }, 10000);

        if (!modal) {
          await report({ ok: false, error: 'เปิดหน้าต่างประวัติการจัดสเปคไม่สำเร็จ' });
          return;
        }

        const searchInput = await waitForElement(() => {
          const inputs = Array.from(modal.querySelectorAll('input')).filter(isTextSearchInput);
          if (inputs.length === 0) return null;
          const byPlaceholder = inputs.find(inp => /เลขที่สเปค|โทเค็น|ค้นหา|รหัส|sb|search/i.test(inp.getAttribute?.('placeholder') || ''));
          if (byPlaceholder) return byPlaceholder;
          return inputs.find(inp => {
            const pt = getElText(inp.parentElement || {}).toLowerCase();
            if (/\bpage\b/.test(pt)) return false;
            const r = typeof inp.getBoundingClientRect === 'function' ? inp.getBoundingClientRect() : null;
            return !r || r.width === 0 || r.width >= 120;
          }) || null;
        }, 5000);

        if (!searchInput) {
          await report({ ok: false, error: 'ไม่พบช่องค้นหาเลข SB ในหน้าต่างประวัติ' });
          return;
        }

        setReactInputValue(searchInput, cleanSb);
        await delay(150);

        const searchBtn = Array.from(modal.querySelectorAll('button, [role="button"]')).find(b => {
          if (!isElementVisible(b)) return false;
          const t = getElText(b);
          return t === 'ค้นหา' || (t.startsWith('ค้นหา') && t.length <= 12);
        });
        if (searchBtn) {
          triggerRealClick(searchBtn);
        } else {
          searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
        }

        await delay(200);

        let notFoundCount = 0;
        const loadBtn = await waitForElement(() => {
          const rows = Array.from(modal.querySelectorAll('tr, [role="row"], li, div')).filter(el => {
            if (el.contains?.(searchInput)) return false;
            if (!isElementVisible(el)) return false;
            const t = getElText(el).toUpperCase();
            if (!t.includes(cleanSb)) return false;
            const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { height: 0 };
            if (r.height > 320) return false;
            return Array.from(el.querySelectorAll('button, [role="button"], a')).some(isLoadButton);
          });

          if (rows.length > 0) {
            notFoundCount = 0;
            rows.sort((a, b) => {
              const ta = getElText(a).toUpperCase();
              const tb = getElText(b).toUpperCase();
              const exactDiff = Number(sbTokenRegex.test(tb)) - Number(sbTokenRegex.test(ta));
              if (exactDiff !== 0) return exactDiff;
              const loadCountA = Array.from(a.querySelectorAll('button, [role="button"], a')).filter(isLoadButton).length;
              const loadCountB = Array.from(b.querySelectorAll('button, [role="button"], a')).filter(isLoadButton).length;
              if (loadCountA !== loadCountB) return loadCountA - loadCountB;
              const ha = typeof a.getBoundingClientRect === 'function' ? a.getBoundingClientRect().height : 0;
              const hb = typeof b.getBoundingClientRect === 'function' ? b.getBoundingClientRect().height : 0;
              if (ha > 0 && hb > 0 && ha !== hb) return ha - hb;
              return ta.length - tb.length;
            });
            return Array.from(rows[0].querySelectorAll('button, [role="button"], a')).find(isLoadButton) || null;
          }

          const modalText = getElText(modal);
          const isLoading = /กำลังโหลด|กำลังค้นหา|loading/i.test(modalText);
          if (!isLoading && (modalText.includes('ไม่พบข้อมูล') || modalText.includes('แสดง 0 รายการ') || modalText.includes('ไม่พบประวัติ'))) {
            notFoundCount += 1;
            if (notFoundCount >= 3) return 'NOT_FOUND';
          } else {
            notFoundCount = 0;
          }
          return null;
        }, 12000, 250);

        if (!loadBtn || loadBtn === 'NOT_FOUND') {
          await report({ ok: false, error: `ไม่พบเลข ${cleanSb} ใน Admeta` });
          return;
        }

        triggerRealClick(loadBtn);

        const specReady = await waitForElement(() => {
          const modalStillOpen = (
            modal.isConnected &&
            isElementVisible(modal) &&
            (getElText(modal).includes('ประวัติการจัดสเปค') || getElText(modal).includes('Build History'))
          ) || Array.from(document.querySelectorAll('h1, h2, h3, h4, span, p, [role="dialog"]')).some(el => {
            const t = getElText(el);
            if (t.length > 140) return false;
            return (t.includes('ประวัติการจัดสเปค') || t.includes('Build History')) && isElementVisible(el);
          });
          if (modalStillOpen) return false;
          return isAlreadyLoadedOnPage({ allowDiyRouteWithoutSb: true });
        }, 12000, 250);

        if (!specReady) {
          await report({ ok: false, error: `โหลดรายละเอียดสเปค ${cleanSb} ไม่สำเร็จ` });
          return;
        }
      }

      const readNetTotalText = () => {
        const bt = getElText(document.body);
        const m = bt.match(/ยอดสุทธิชำระ\s*฿?\s*[\d,]+(?:\.\d{1,2})?/);
        return m ? m[0].replace(/\s+/g, '') : '';
      };

      let lastSig = '';
      let stableCount = 0;
      let extracted = { specMode: isDiySpecPage() ? 'diy' : 'preset', presetCode: '', upgrades: [], totalDelta: 0 };
      const stabilizeStart = Date.now();
      while (Date.now() - stabilizeStart < 5000) {
        await delay(250);
        extracted = extractUpgradesFromAdmetaPage();
        const changeBtnCount = Array.from(document.querySelectorAll('button')).filter(isChangeButton).length;
        const sig = JSON.stringify({
          specMode: extracted.specMode,
          presetCode: extracted.presetCode || '',
          items: extracted.upgrades.map(u => [u.category, u.name, u.quantity, u.priceDelta, Boolean(u.isAdditional)]),
          totalDelta: extracted.totalDelta,
          net: readNetTotalText(),
          changeBtnCount
        });
        if (sig === lastSig) {
          stableCount += 1;
        } else {
          lastSig = sig;
          stableCount = 1;
        }
        const neededStable = extracted.upgrades.length > 0 ? 2 : 3;
        if (stableCount >= neededStable && Date.now() - stabilizeStart >= 450) {
          break;
        }
      }

      const { specMode, presetCode, upgrades, totalDelta, stockAlerts = [] } = extracted;
      const billing = extractBillingAndCustomerFromAdmeta();
      await report({ ok: true, specMode, presetCode: presetCode || '', upgrades, totalDelta, stockAlerts, billing });
    } catch (err) {
      console.error('[OneClick ERP Admeta] error:', err);
      await report({ ok: false, error: `เกิดข้อผิดพลาดที่ Admeta: ${err?.message || 'unknown'}` });
    }
  }

  // ==================== วางข้อมูลลูกค้าจาก Clipboard ลงกล่อง "ข้อมูลลูกค้า" บน Admeta ====================
  const PASTE_CUST_BTN_ID = 'erp-admeta-paste-customer-btn';

  function parseCustomerClipboardText(rawText) {
    const utils = global.IHC_EXT || {};
    const norm = (s) => (typeof utils.normalizeThai === 'function'
      ? utils.normalizeThai(s)
      : String(s || '').normalize('NFC').replace(/\u0E4D\s*\u0E32/g, '\u0E33')).trim();
    const getPhone = (s) => (typeof utils.extractPhoneNumber === 'function'
      ? utils.extractPhoneNumber(s)
      : ((norm(s).match(/(?:^|[^\d])(0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{3,4})(?!\d)/)?.[1] || '').replace(/[-\s]/g, '')));
    const stripPhone = (s) => (typeof utils.stripPhoneFromText === 'function'
      ? utils.stripPhoneFromText(s)
      : norm(s).replace(/(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|Phone)\s*:?\s*0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{3,4}/gi, ' ')
          .replace(/0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{3,4}/g, ' ').replace(/\s{2,}/g, ' ').trim());

    const cleaned = norm(rawText || '');
    if (!cleaned) return null;

    // ตัดส่วนใบกำกับภาษี (VAT) ท้ายข้อความออกก่อน เพื่อไม่ให้ปนกับข้อมูลจัดส่งลูกค้า
    const mainPart = cleaned.split(
      /\n\s*(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|ใบกำกับภาษี|VAT|TAX\s*INVOICE)(?:\s*:?\s*\n|\s*:\s*)/i
    )[0] || cleaned;

    const lines = mainPart
      .split(/\r?\n/)
      .map(l => norm(l).replace(/\s{2,}/g, ' ').trim())
      .filter(Boolean);

    if (lines.length === 0) return null;

    let deposit = '';
    let shirtSize = '';
    let name = '';
    let phone = '';
    let addrLines = [];

    for (const line of lines) {
      if (!deposit && /^มัดจำ\s*:/i.test(line)) {
        const dm = line.match(/([\d,]+(?:\.\d+)?)/);
        if (dm) {
          const num = parseFloat(dm[1].replace(/,/g, ''));
          if (Number.isFinite(num) && num > 0) deposit = String(Math.round(num));
        }
      }
      if (!shirtSize && /^(?:เสื้อ|Size|ไซส์|ไซซ์)\s*:?\s*([A-Za-z0-9]+)\s*$/i.test(line)) {
        const sm = line.match(/^(?:เสื้อ|Size|ไซส์|ไซซ์)\s*:?\s*([A-Za-z0-9]+)\s*$/i);
        if (sm && sm[1]) shirtSize = sm[1].toUpperCase();
      }
    }

    const isMetaLine = (l) =>
      /^(?:ยอดรวมสุทธิ|มัดจำ|ยอดคงเหลือ|เลขที่จัดสเป[กค]|สเป[กค]\s+SB-|SB-\d{4}-|รายการปรับแต่ง|อุปกรณ์เสริม|เสื้อ|Size\s*:|ไซส์\s*:|ไซซ์\s*:|ความคิดเห็นภายใน|ดูรูปภาพ|https?:\/\/)/i.test(l) ||
      /^-+$/.test(l) ||
      /^[฿B]\s*[\d,]+/.test(l) ||
      /^=\s*[฿B]?\s*[\d,]+/.test(l);

    const CUSTOMER_LABEL_RE = /^(?:ลูกค้า|ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:\s*/i;
    const ADDR_LABEL_RE = /^ที่อยู่(?:ในการจัดส่ง|จัดส่ง)?\s*:\s*/i;
    const PHONE_ONLY_LABEL_RE = /^(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|Phone)\s*:?\s*/i;

    const custIdx = lines.findIndex(l => CUSTOMER_LABEL_RE.test(l));
    const addrIdx = lines.findIndex(l => ADDR_LABEL_RE.test(l));

    if (custIdx !== -1 || addrIdx !== -1) {
      if (custIdx !== -1) {
        const rawCust = lines[custIdx].replace(CUSTOMER_LABEL_RE, '').trim();
        const foundPhone = getPhone(rawCust);
        if (foundPhone) phone = foundPhone;
        name = stripPhone(rawCust);
        if (!name && custIdx + 1 < lines.length && !ADDR_LABEL_RE.test(lines[custIdx + 1]) && !isMetaLine(lines[custIdx + 1])) {
          const nextPhone = getPhone(lines[custIdx + 1]);
          if (nextPhone && !phone) phone = nextPhone;
          name = stripPhone(lines[custIdx + 1]);
        }
      }
      if (addrIdx !== -1) {
        for (let i = addrIdx; i < lines.length; i++) {
          const l = lines[i];
          if (i > addrIdx && (isMetaLine(l) || CUSTOMER_LABEL_RE.test(l))) break;
          const p = getPhone(l);
          if (p && !phone) phone = p;
          const cleanedLine = stripPhone(i === addrIdx ? l.replace(ADDR_LABEL_RE, '').trim() : l);
          if (cleanedLine && !PHONE_ONLY_LABEL_RE.test(cleanedLine)) {
            addrLines.push(cleanedLine);
          }
        }
      }
      if (!phone) {
        for (const l of lines) {
          if (isMetaLine(l)) continue;
          const p = getPhone(l);
          if (p) { phone = p; break; }
        }
      }
    } else {
      // โหมดข้อความดิบ (ลูกค้าส่งมาไม่มีหัวข้อ ลูกค้า:/ที่อยู่:)
      const contentLines = lines.filter(l => !isMetaLine(l));
      for (const l of contentLines) {
        const p = getPhone(l);
        if (p) { phone = p; break; }
      }
      const nonPhoneOnly = contentLines
        .map(l => stripPhone(l).replace(PHONE_ONLY_LABEL_RE, '').trim())
        .filter(Boolean);

      if (nonPhoneOnly.length >= 2) {
        const firstLooksAddr = /^(?:\d+\/\d+|บ้านเลขที่|เลขที่\s*\d|หมู่บ้าน|หมู่\s*\d|อาคาร|คอนโด|ที่อยู่)/i.test(nonPhoneOnly[0]) ||
          /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|\b\d{5}\b)/.test(nonPhoneOnly[0]);
        if (!firstLooksAddr) {
          name = nonPhoneOnly[0];
          addrLines = nonPhoneOnly.slice(1);
        } else {
          addrLines = nonPhoneOnly;
        }
      } else if (nonPhoneOnly.length === 1) {
        const single = nonPhoneOnly[0];
        if (/(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|\b\d{5}\b)/.test(single)) {
          addrLines = [single];
        } else {
          name = single;
        }
      }
    }

    const addrParts = typeof utils.extractAddressParts === 'function'
      ? utils.extractAddressParts(addrLines)
      : { address: addrLines.join(' '), rawAddress: addrLines.join(' '), tambon: '', amphoe: '', province: '', postalCode: '' };

    return {
      name: norm(name),
      phone: String(phone || '').replace(/\D/g, ''),
      address: norm(addrParts.address || ''),
      rawAddress: norm(addrParts.rawAddress || ''),
      tambon: norm(addrParts.tambon || ''),
      amphoe: norm(addrParts.amphoe || ''),
      province: norm(addrParts.province || ''),
      postalCode: norm(addrParts.postalCode || ''),
      deposit,
      shirtSize
    };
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
        const hasNameInput = Boolean(cur.querySelector('input[placeholder*="สมชาย"], input[placeholder*="รหัส ปณ"]'));
        if (hasNameInput) {
          return { card: cur, heading: h };
        }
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

  async function fillAdmetaCustomerCard(parsed, btn = null) {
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

    // 1) ชื่อ
    if (parsed.name) {
      const nameInput = card.querySelector('input[placeholder*="สมชาย"]') || findControlByLabel('ชื่อ');
      if (nameInput) setReactInputValue(nameInput, parsed.name);
    }

    // 2) โทร
    if (parsed.phone) {
      const phoneInput = card.querySelector('input[placeholder*="08X"]') || findControlByLabel('โทร');
      if (phoneInput) setReactInputValue(phoneInput, parsed.phone);
    }

    // 3) กดแท็บ "จัดส่ง" อัตโนมัติเมื่อมีที่อยู่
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

    // 4) รหัส ปณ. + เลือก ตำบล/อำเภอ/จังหวัด จาก dropdown
    let postalMatched = true;
    let finalAddr = parsed.address;
    if (parsed.postalCode) {
      const zipInput = card.querySelector('input[placeholder*="รหัส ปณ"]') || findControlByLabel('รหัส ปณ.');
      if (zipInput) {
        const zipRes = await selectAdmetaPostalOption(zipInput, parsed);
        postalMatched = zipRes.matched;
        if (zipRes.matched && typeof global.IHC_EXT?.stripTrailingAddressAdminParts === 'function') {
          finalAddr = global.IHC_EXT.stripTrailingAddressAdminParts(finalAddr, {
            tambon: zipRes.tambon || parsed.tambon,
            amphoe: zipRes.amphoe || parsed.amphoe,
            province: zipRes.province || parsed.province
          });
        }
      }
    }

    // 5) บ้านเลขที่ / หมู่ / ซอย / ถนน / อาคาร
    if (finalAddr) {
      const addrInput = card.querySelector('input[placeholder*="บ้านเลขที่"], textarea[placeholder*="บ้านเลขที่"]');
      if (addrInput) setReactInputValue(addrInput, finalAddr);
    }

    // 6) มัดจำ (เฉพาะเมื่อมีบรรทัด มัดจำ: ในข้อความ)
    if (parsed.deposit) {
      const depInput = findControlByLabel('มัดจำ');
      if (depInput) setReactInputValue(depInput, parsed.deposit);
    }

    // 7) เสื้อ (select dropdown)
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

  async function fillAdmetaCustomerCardFromClipboard(btn) {
    let parsed = null;
    try {
      const clipText = await navigator.clipboard.readText();
      parsed = parseCustomerClipboardText(clipText);
    } catch (_) {}

    // Fallback: ดึงจากข้อมูลลูกค้าที่เพิ่งกดปุ่มบน Zaapi (อายุไม่เกิน 30 นาที)
    if (!parsed || (!parsed.name && !parsed.phone && !parsed.address && !parsed.deposit && !parsed.shirtSize)) {
      try {
        const storageKey = global.IHC_EXT?.STORAGE_KEYS?.COPIED_CUSTOMER_FOR_ADMETA || 'erpCopiedCustomerForAdmeta';
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          const data = await chrome.storage.local.get(storageKey);
          const saved = data?.[storageKey];
          if (saved && (Date.now() - (Number(saved.copiedAt) || 0)) <= 30 * 60 * 1000) {
            parsed = saved;
          }
        }
      } catch (_) {}
    }

    return fillAdmetaCustomerCard(parsed, btn);
  }

  function ensureAdmetaCustomerPasteButton() {
    if (typeof document === 'undefined' || !document.body) return;
    const path = String(window.location?.pathname || '').toLowerCase();
    if (!path.includes('/admin/spec-builder') && !path.includes('/admin/spec-diy')) {
      const old = document.getElementById(PASTE_CUST_BTN_ID);
      if (old) old.remove();
      return;
    }

    const found = findCustomerCardContainer();
    if (!found) return;
    const { card } = found;
    if (card.querySelector(`#${PASTE_CUST_BTN_ID}`)) return;

    try {
      if (window.getComputedStyle(card).position === 'static') {
        card.style.position = 'relative';
      }
    } catch (_) {
      if (!card.style.position) card.style.position = 'relative';
    }

    const btn = document.createElement('button');
    btn.id = PASTE_CUST_BTN_ID;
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
      fillAdmetaCustomerCardFromClipboard(btn);
    });

    card.appendChild(btn);
  }

  let pasteBtnTimer = null;
  function initAdmetaCustomerPasteObserver() {
    if (typeof document === 'undefined' || !document.body) return;
    ensureAdmetaCustomerPasteButton();
    if (typeof MutationObserver === 'function') {
      const obs = new MutationObserver(() => {
        clearTimeout(pasteBtnTimer);
        pasteBtnTimer = setTimeout(ensureAdmetaCustomerPasteButton, 250);
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  let admetaMsgListenerAttached = false;
  function initAdmetaCustomerMessageListener() {
    if (admetaMsgListenerAttached) return;
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;
    admetaMsgListenerAttached = true;
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || msg.type !== 'ERP_FILL_ADMETA_CUSTOMER') return false;
      (async () => {
        const btn = document.getElementById(PASTE_CUST_BTN_ID);
        const res = await fillAdmetaCustomerCard(msg.customer || null, btn);
        sendResponse(res);
      })();
      return true;
    });
  }

  let hasStartedAdmetaJob = false;

  async function init() {
    initAdmetaCustomerPasteObserver();
    initAdmetaCustomerMessageListener();
    if (hasStartedAdmetaJob) return;
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (hasStartedAdmetaJob) return;
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'ERP_GET_ADMETA_JOB' });
        if (resp && resp.job && resp.job.sbCode) {
          hasStartedAdmetaJob = true;
          await runAdmetaSbJob(resp.job);
          return;
        }
      } catch (_) {}
      if (attempt < 4) await delay(300);
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
      init();
    }
  }

  global.IHC_EXT = global.IHC_EXT || {};
  global.IHC_EXT.admeta = {
    parseCustomerClipboardText,
    ensureAdmetaCustomerPasteButton
  };
})(typeof window !== 'undefined' ? window : globalThis);
