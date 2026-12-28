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

  // ==================== วางข้อมูลลูกค้า + ใบกำกับภาษี จาก Clipboard ลง Admeta ====================
  const PASTE_CUST_BTN_ID = 'ocz-admeta-paste-customer-btn';
  const PASTE_VAT_BTN_ID = 'ocz-admeta-paste-vat-btn';
  const WARN_BANNER_ATTR = 'data-erp-admeta-warn-banner';
  const FIELD_WARN_ATTR = 'data-erp-admeta-field-warn';

  const VAT_HEADER_SPLIT_RE = /\n\s*(?![^\n]*ไม่(?:เอา|รับ|ออก|ต้องการ))(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|(?:ส่วน)?(?:บิล)?ใบกำกับภาษี[^\n:：]{0,60}|VAT|TAX\s*INVOICE)(?:\s*[:：]?\s*\n|\s*[:：]\s*)/i;

  function normalizeVatBranchCode(branchText) {
    const utils = global.IHC_EXT || {};
    const s = (typeof utils.normalizeThai === 'function' ? utils.normalizeThai(branchText) : String(branchText || '')).trim();
    if (!s) return '';
    if (/สำนักงานใหญ่|สนญ\.?|head\s*office|\bhq\b/i.test(s)) return '00000';
    const dm = s.match(/(?:สาขา(?:ที่)?\s*)?(\d{1,5})\b/);
    if (dm && dm[1]) return dm[1].padStart(5, '0');
    return '';
  }

  function isValidThaiTaxId13(taxId) {
    const d = String(taxId || '').replace(/\D/g, '');
    if (!/^\d{13}$/.test(d)) return false;
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += parseInt(d[i], 10) * (13 - i);
    }
    const check = (11 - (sum % 11)) % 10;
    return check === parseInt(d[12], 10);
  }

  function isValidThaiPhone(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    return /^0\d{8,9}$/.test(d);
  }

  function isValidEmailFormat(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
  }

  function parseVatBlockText(vatRawText, fallbackCustomer = null) {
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
    const getEmail = (s) => (typeof utils.extractEmailAddress === 'function'
      ? utils.extractEmailAddress(s)
      : (norm(s).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0] || ''));

    const cleaned = norm(vatRawText || '');
    if (!cleaned) return null;

    const lines = cleaned
      .split(/\r?\n/)
      .map(l => norm(l).replace(/\s{2,}/g, ' ').trim())
      .filter(Boolean)
      .filter(l => !/^(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|ใบกำกับภาษี|VAT|TAX\s*INVOICE)\s*[:：]?\s*$/i.test(l));

    if (lines.length === 0) return null;

    const joined = lines.join('\n');

    // เลขประจำตัวผู้เสียภาษี (จับทีละบรรทัดไม่ข้ามขึ้นบรรทัดใหม่ เพื่อไม่ให้เลขบ้านเลขที่บรรทัดถัดไปมาต่อท้าย)
    let taxId = '';
    const labeledTaxMatch = joined.match(/(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|เลขบัตรประชาชน|บัตรประชาชน|TAX\s*ID)\s*[:：]?\s*([\d \t-]{9,22})/i);
    if (labeledTaxMatch) {
      taxId = labeledTaxMatch[1].replace(/\D/g, '');
    }
    if (!taxId) {
      for (const line of lines) {
        const m13 = line.match(/(?:^|[^\d])(\d[\d \t-]{11,17}\d)(?!\d)/);
        if (m13) {
          const d = m13[1].replace(/\D/g, '');
          if (d.length === 13) {
            taxId = d;
            break;
          }
        }
      }
    }
    if (!taxId) {
      // กรณีลูกค้าพิมพ์เลขผู้เสียภาษีเดี่ยวๆ 1 บรรทัดแต่พิมพ์ตกหล่น (11–14 หลัก) ให้ดึงเข้าช่องเลขผู้เสียภาษีเพื่อแจ้งเตือน
      for (const line of lines) {
        const onlyDigits = line.replace(/[\s-]/g, '');
        if (/^\d{11,14}$/.test(onlyDigits) && !/^0\d{8,9}$/.test(onlyDigits)) {
          taxId = onlyDigits;
          break;
        }
      }
    }

    const email = getEmail(joined);
    const phone = String(getPhone(joined) || '').replace(/\D/g, '');

    let branch = '';
    const branchParenMatch = joined.match(/\(([^)]*(?:สำนักงานใหญ่|สนญ|สาขา|0{4,5}|\d{5})[^)]*)\)/i);
    if (branchParenMatch) {
      branch = norm(branchParenMatch[1]);
    } else {
      const branchLabelMatch = joined.match(/(?:รหัสสาขา|สาขา(?:ที่)?)\s*[:：]?\s*(สำนักงานใหญ่|สนญ\.?|\d{1,5})/i);
      if (branchLabelMatch) branch = norm(branchLabelMatch[1]);
      else if (/สำนักงานใหญ่|สนญ\.?/i.test(joined)) branch = 'สำนักงานใหญ่';
    }
    const branchCode = normalizeVatBranchCode(branch);

    const hasExplicitIndividual = /บุคคลธรรมดา/i.test(joined);
    const hasJuristicCue = /(?:บริษัท|บจก\.?|บมจ\.?|หจก\.?|ห้างหุ้นส่วน|นิติบุคคล|สำนักงานใหญ่|สนญ\.?|สาขา(?:ที่)?\s*\d|Co\.,?\s*Ltd|Ltd\.?|Corp\.?)/i.test(joined);
    const isJuristic = hasJuristicCue || (!hasExplicitIndividual && /^0\d{12}$/.test(taxId));

    const TAX_LINE_RE = /^(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|เลขบัตรประชาชน|บัตรประชาชน|TAX\s*ID)\s*[:：]?/i;
    const EMAIL_LINE_RE = /^(?:อีเมล|อีเมล์|E-?mail|Mail)\s*[:：]?/i;
    const PHONE_LINE_RE = /^(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|Phone)\s*[:：]?/i;
    const BRANCH_LINE_RE = /^(?:รหัสสาขา|สาขา(?:ที่)?)\s*[:：]?/i;
    const NAME_LABEL_RE = /^(?:ชื่อบริษัท|ชื่อนิติบุคคล|ชื่อลูกค้า(?:\/นิติบุคคล)?|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้เสียภาษี|ชื่อ)\s*[:：]\s*/i;
    const ADDR_LABEL_RE = /^ที่อยู่(?:ออกใบกำกับภาษี|ใบกำกับภาษี|จดทะเบียน|ในการจัดส่ง|จัดส่ง)?\s*[:：]\s*/i;

    let name = '';
    const addrLines = [];

    for (let i = 0; i < lines.length; i++) {
      let l = lines[i];
      if (/^(?:นิติบุคคล|บุคคลธรรมดา)$/i.test(l)) continue;
      if (/^-+$/.test(l) || /^ดูรูปภาพ|https?:\/\//i.test(l)) continue;
      if (TAX_LINE_RE.test(l)) continue;
      if (EMAIL_LINE_RE.test(l)) continue;
      if (BRANCH_LINE_RE.test(l)) continue;
      if (PHONE_LINE_RE.test(l)) {
        const rest = stripPhone(l.replace(PHONE_LINE_RE, '').trim());
        if (!rest) continue;
      }

      // ลบเลข taxId, email, เบอร์โทร ออกจากบรรทัด
      if (taxId) l = l.replace(new RegExp(taxId.split('').join('[\\s-]*'), 'g'), ' ');
      if (email) l = l.replace(email, ' ');
      l = stripPhone(l).replace(/\s{2,}/g, ' ').trim();
      if (!l) continue;

      if (ADDR_LABEL_RE.test(l)) {
        const rest = l.replace(ADDR_LABEL_RE, '').trim();
        if (rest) addrLines.push(rest);
        continue;
      }

      if (!name && NAME_LABEL_RE.test(l)) {
        name = l.replace(NAME_LABEL_RE, '').replace(/\((?:สำนักงานใหญ่|สนญ\.?|สาขา[^)]*|\d{5})\)/gi, '').trim();
        continue;
      }

      const looksLikeAddr = /^(?:\d+\/\d+|บ้านเลขที่|เลขที่\s*\d|หมู่บ้าน|หมู่\s*\d|อาคาร|คอนโด|ซอย|ถนน|ถ\.)/i.test(l) ||
        /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|\b\d{5}\b)/.test(l);

      if (!name && !looksLikeAddr) {
        name = l.replace(/\((?:สำนักงานใหญ่|สนญ\.?|สาขา[^)]*|\d{5})\)/gi, '').trim();
      } else {
        addrLines.push(l);
      }
    }

    const addrParts = typeof utils.extractAddressParts === 'function'
      ? utils.extractAddressParts(addrLines)
      : { address: addrLines.join(' '), rawAddress: addrLines.join(' '), tambon: '', amphoe: '', province: '', postalCode: '' };

    if (!taxId && !name && !email && !addrParts.rawAddress) return null;

    return {
      hasVat: true,
      isJuristic,
      taxId,
      name: norm(name || fallbackCustomer?.name || ''),
      branch,
      branchCode,
      address: norm(addrParts.address || ''),
      rawAddress: norm(addrParts.rawAddress || ''),
      tambon: norm(addrParts.tambon || ''),
      amphoe: norm(addrParts.amphoe || ''),
      province: norm(addrParts.province || ''),
      postalCode: norm(addrParts.postalCode || ''),
      phone: phone || String(fallbackCustomer?.phone || '').replace(/\D/g, ''),
      email: norm(email)
    };
  }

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

    // แยกส่วนใบกำกับภาษี (VAT) ออกจากข้อมูลจัดส่งลูกค้า เพื่อวางแยกกันอย่างแม่นยำ
    const vatSplitMatch = cleaned.match(VAT_HEADER_SPLIT_RE);
    const mainPart = vatSplitMatch ? cleaned.slice(0, vatSplitMatch.index) : cleaned;
    const vatPart = vatSplitMatch ? cleaned.slice(vatSplitMatch.index + vatSplitMatch[0].length) : '';

    const lines = mainPart
      .split(/\r?\n/)
      .map(l => norm(l).replace(/\s{2,}/g, ' ').trim())
      .filter(Boolean);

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
    } else if (lines.length > 0) {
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

    const result = {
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

    if (vatPart) {
      const vat = parseVatBlockText(vatPart, result);
      if (vat) result.vat = vat;
    }

    if (!result.name && !result.phone && !result.address && !result.deposit && !result.shirtSize && !result.vat) {
      return null;
    }
    return result;
  }

  // ==================== ระบบแจ้งเตือนในช่องที่มีปัญหา + แบนเนอร์สรุป ====================
  function clearAdmetaFieldWarnings(container) {
    if (!container) return;
    try {
      container.querySelectorAll(`[${WARN_BANNER_ATTR}], [${FIELD_WARN_ATTR}]`).forEach(el => el.remove());
      container.querySelectorAll('[data-erp-warned="1"]').forEach(el => {
        el.style.borderColor = el.dataset.erpOrigBorder || '';
        el.style.boxShadow = el.dataset.erpOrigShadow || '';
        el.style.backgroundColor = el.dataset.erpOrigBg || '';
        delete el.dataset.erpWarned;
        delete el.dataset.erpOrigBorder;
        delete el.dataset.erpOrigShadow;
        delete el.dataset.erpOrigBg;
      });
    } catch (_) {}
  }

  function markAdmetaFieldWarning(control, message, severity = 'error') {
    if (!control) return;
    const isWarn = severity === 'warn';
    const borderCol = isWarn ? '#d97706' : '#dc2626';
    const ringCol = isWarn ? 'rgba(217, 119, 6, 0.22)' : 'rgba(220, 38, 38, 0.22)';
    const bgCol = isWarn ? '#fffbeb' : '#fef2f2';
    const textCol = isWarn ? '#b45309' : '#b91c1c';

    try {
      if (control.dataset.erpWarned !== '1') {
        control.dataset.erpWarned = '1';
        control.dataset.erpOrigBorder = control.style.borderColor || '';
        control.dataset.erpOrigShadow = control.style.boxShadow || '';
        control.dataset.erpOrigBg = control.style.backgroundColor || '';
      }
      control.style.borderColor = borderCol;
      control.style.boxShadow = `0 0 0 2px ${ringCol}`;
      control.style.backgroundColor = bgCol;

      const parent = control.parentElement;
      let hintEl = null;
      if (parent) {
        const existing = parent.querySelector(`[${FIELD_WARN_ATTR}="1"]`);
        if (existing) existing.remove();
        hintEl = document.createElement('div');
        hintEl.setAttribute(FIELD_WARN_ATTR, '1');
        hintEl.textContent = `⚠ ${message}`;
        hintEl.style.cssText = `
          color: ${textCol};
          font-size: 11px;
          font-weight: 600;
          line-height: 1.35;
          margin-top: 3px;
          display: block;
        `;
        control.insertAdjacentElement('afterend', hintEl);
      }

      const clearSelf = () => {
        if (control.dataset.erpWarned === '1') {
          control.style.borderColor = control.dataset.erpOrigBorder || '';
          control.style.boxShadow = control.dataset.erpOrigShadow || '';
          control.style.backgroundColor = control.dataset.erpOrigBg || '';
          delete control.dataset.erpWarned;
        }
        if (hintEl && hintEl.isConnected) hintEl.remove();
      };
      control.addEventListener('input', clearSelf, { once: true });
      control.addEventListener('change', clearSelf, { once: true });
    } catch (_) {}
  }

  function showAdmetaWarningBanner(container, issues, insertBeforeEl = null) {
    if (!container || !Array.isArray(issues) || issues.length === 0) return;
    try {
      container.querySelectorAll(`[${WARN_BANNER_ATTR}]`).forEach(el => el.remove());
      const banner = document.createElement('div');
      banner.setAttribute(WARN_BANNER_ATTR, '1');
      banner.style.cssText = `
        background: #fef2f2;
        border: 1px solid #fca5a5;
        color: #991b1b;
        border-radius: 8px;
        padding: 8px 10px;
        margin: 8px 0;
        font-size: 12px;
        line-height: 1.45;
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
      `;
      const body = document.createElement('div');
      const title = document.createElement('div');
      title.style.cssText = 'font-weight: 700; margin-bottom: 2px;';
      title.textContent = `⚠ พบข้อมูลไม่ครบ / ต้องตรวจสอบ (${issues.length} รายการ):`;
      body.appendChild(title);

      const list = document.createElement('div');
      list.style.cssText = 'display: flex; flex-direction: column; gap: 1px;';
      for (const item of issues) {
        const row = document.createElement('div');
        row.textContent = `• ${item.field}: ${item.reason}`;
        list.appendChild(row);
      }
      body.appendChild(list);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.textContent = '×';
      closeBtn.title = 'ปิดแจ้งเตือน';
      closeBtn.style.cssText = `
        background: transparent;
        border: none;
        color: #991b1b;
        font-size: 16px;
        font-weight: 700;
        cursor: pointer;
        line-height: 1;
        padding: 0 2px;
        flex-shrink: 0;
      `;
      closeBtn.addEventListener('click', () => banner.remove());

      banner.appendChild(body);
      banner.appendChild(closeBtn);

      if (insertBeforeEl && insertBeforeEl.parentElement) {
        insertBeforeEl.parentElement.insertBefore(banner, insertBeforeEl);
      } else {
        container.appendChild(banner);
      }
    } catch (_) {}
  }

  function findCustomerCardContainer() {
    const isCustomerInput = (el) => {
      if (!el || !isElementVisible(el)) return false;
      const ph = String(el.getAttribute?.('placeholder') || '');
      return /สมชาย|08X|บ้านเลขที่|รหัส\s*ปณ/i.test(ph);
    };

    const findHeadingInside = (container) => {
      if (!container) return null;
      const els = Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6, div, span, p, strong, b, label')).filter(el => {
        if (!isElementVisible(el)) return false;
        const t = getElText(el);
        if (!t || t.length > 30 || !t.includes('ข้อมูลลูกค้า')) return false;
        return !Array.from(el.children || []).some(ch => getElText(ch).includes('ข้อมูลลูกค้า'));
      });
      return els[0] || null;
    };

    // วิธีหลัก: หาจากช่องกรอกข้อมูลลูกค้าโดยตรง (แม่นยำกว่าแม้หัวข้อจะอยู่ใน tag h5/label หรือมีไอคอน)
    const customerInputs = Array.from(document.querySelectorAll('input, textarea')).filter(isCustomerInput);
    for (const inp of customerInputs) {
      let cur = inp.parentElement;
      for (let d = 0; d < 10 && cur && cur !== document.body; d++) {
        const matchedInputs = Array.from(cur.querySelectorAll('input, textarea')).filter(isCustomerInput);
        const txt = getElText(cur);
        if (matchedInputs.length >= 2 && (txt.includes('ข้อมูลลูกค้า') || txt.includes('ใบกำกับภาษี') || txt.includes('จัดส่ง'))) {
          return { card: cur, heading: findHeadingInside(cur) };
        }
        cur = cur.parentElement;
      }
    }

    // วิธีสำรอง: หาจากหัวข้อ "ข้อมูลลูกค้า"
    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6, div, span, p, strong, b, label')).filter(el => {
      if (!isElementVisible(el)) return false;
      const t = getElText(el);
      if (!t || t.length > 30 || !t.includes('ข้อมูลลูกค้า')) return false;
      return !Array.from(el.children || []).some(ch => getElText(ch).includes('ข้อมูลลูกค้า'));
    });

    for (const h of headings) {
      let cur = h.parentElement;
      for (let d = 0; d < 10 && cur && cur !== document.body; d++) {
        const hasAnyCustomerInput = Boolean(cur.querySelector('input[placeholder*="สมชาย"], input[placeholder*="08X"], input[placeholder*="บ้านเลขที่"], input[placeholder*="รหัส ปณ"]'));
        if (hasAnyCustomerInput) {
          return { card: cur, heading: h };
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function findVatModal() {
    const findModalHeading = (container) => {
      const els = Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6, div, span, p, strong, b, label')).filter(el => {
        if (!isElementVisible(el)) return false;
        const t = getElText(el);
        if (!t || t.length > 35 || !t.includes('ข้อมูลใบกำกับภาษี')) return false;
        return !Array.from(el.children || []).some(ch => getElText(ch).includes('ข้อมูลใบกำกับภาษี'));
      });
      return els[0] || null;
    };

    // วิธีหลัก: หาจากช่องเลขผู้เสียภาษีใน modal โดยตรง
    const taxInputs = Array.from(document.querySelectorAll('input')).filter(el => {
      if (!isElementVisible(el)) return false;
      const ph = String(el.getAttribute?.('placeholder') || '');
      return ph.includes('กรอกให้ครบ') || ph.includes('13 หลัก');
    });
    for (const inp of taxInputs) {
      let cur = inp.parentElement;
      for (let d = 0; d < 10 && cur && cur !== document.body; d++) {
        const txt = getElText(cur);
        if (txt.includes('ข้อมูลใบกำกับภาษี') && cur.querySelectorAll('input').length >= 3) {
          return { modal: cur, heading: findModalHeading(cur) };
        }
        cur = cur.parentElement;
      }
    }

    // วิธีสำรอง: หาจากหัวข้อ "ข้อมูลใบกำกับภาษี"
    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6, div, span, p, strong, b, label')).filter(el => {
      if (!isElementVisible(el)) return false;
      const t = getElText(el);
      if (!t || t.length > 35 || !t.includes('ข้อมูลใบกำกับภาษี')) return false;
      return !Array.from(el.children || []).some(ch => getElText(ch).includes('ข้อมูลใบกำกับภาษี'));
    });

    for (const h of headings) {
      let cur = h.parentElement;
      for (let d = 0; d < 10 && cur && cur !== document.body; d++) {
        const txt = getElText(cur);
        const hasTaxLabel = txt.includes('เลขประจำตัวผู้เสียภาษี');
        const hasInputs = cur.querySelectorAll('input').length >= 3;
        if (hasTaxLabel && hasInputs) {
          return { modal: cur, heading: h };
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function findControlByLabelIn(container, labelCandidates) {
    if (!container) return null;
    const targets = (Array.isArray(labelCandidates) ? labelCandidates : [labelCandidates]).map(s => String(s || '').trim());
    const labels = Array.from(container.querySelectorAll('label, span, div, p')).filter(el => {
      if (!isElementVisible(el) || (el.children || []).length > 0) return false;
      const t = getElText(el);
      return targets.some(lbl => t === lbl || t === `${lbl}:` || t.startsWith(`${lbl} (`));
    });
    for (const lbl of labels) {
      let p = lbl.parentElement;
      for (let d = 0; d < 3 && p && p !== container; d++) {
        const ctrl = p.querySelector('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea');
        if (ctrl && isElementVisible(ctrl)) return ctrl;
        p = p.parentElement;
      }
    }
    return null;
  }

  async function selectAdmetaPostalOption(zipInput, parsed, opts = {}) {
    if (!zipInput || !parsed?.postalCode) return { matched: false, tambon: '', amphoe: '', province: '' };

    setReactInputValue(zipInput, parsed.postalCode);
    await delay(280);

    const zip = parsed.postalCode;
    const targetTambon = parsed.tambon || '';
    const targetAmphoe = parsed.amphoe || '';
    const targetProvince = parsed.province || '';
    const rawSearch = parsed.rawAddress || '';
    const tambonControl = opts.tambonControl || null;

    const parseOptionParts = (text) => {
      const m = String(text || '').match(/^(.+?)\s*\/\s*(.+?)\s*(?:,|\/)\s*(.+?)(?:\s+\d{5})?$/);
      if (m) {
        return {
          tambon: m[1].replace(/^(?:ต\.|แขวง|ตำบล)\s*/i, '').trim(),
          amphoe: m[2].replace(/^(?:อ\.|เขต|อำเภอ)\s*/i, '').trim(),
          province: m[3].replace(/^(?:จ\.|จังหวัด)\s*/i, '').trim()
        };
      }
      const tm = String(text || '').match(/(?:ต\.|แขวง|ตำบล)\s*([^\s,\/]+)/)?.[1] || '';
      const am = String(text || '').match(/(?:อ\.|เขต|อำเภอ)\s*([^\s,\/]+)/)?.[1] || '';
      const pm = String(text || '').match(/(?:จ\.|จังหวัด)\s*([^\s,\/\d]+)/)?.[1] || '';
      return { tambon: tm, amphoe: am, province: pm };
    };

    const scoreParts = (t, parts) => {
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
      return score;
    };

    // กรณีช่อง ตำบล / อำเภอ / จังหวัด เป็น <select>
    if (tambonControl && tambonControl.tagName === 'SELECT') {
      for (let attempt = 0; attempt < 10; attempt++) {
        const realOpts = Array.from(tambonControl.options || []).filter(o => o.value && !/เลือกตำบล|พิมพ์รหัส/i.test(o.text || ''));
        if (realOpts.length > 0) {
          const scored = realOpts.map(o => {
            const t = (o.text || '').trim();
            const parts = parseOptionParts(t);
            return { opt: o, t, parts, score: scoreParts(t, parts) };
          });
          scored.sort((a, b) => b.score - a.score);
          const pick = scored[0];
          tambonControl.value = pick.opt.value;
          tambonControl.dispatchEvent(new Event('change', { bubbles: true }));
          await delay(150);
          return { matched: true, tambon: pick.parts.tambon, amphoe: pick.parts.amphoe, province: pick.parts.province };
        }
        await delay(180);
      }
    }

    const isPostalOptionText = (t) => {
      if (!t || t.length > 140) return false;
      const hasSlashComma = t.includes('/') && (t.includes(',') || t.split('/').length >= 3);
      const hasThaiAdmin = /(?:ต\.|แขวง|ตำบล)/.test(t) && /(?:อ\.|เขต|อำเภอ)/.test(t);
      return (hasSlashComma && (t.includes(zip) || t.split('/').length >= 3)) || hasThaiAdmin;
    };

    const anchorEl = (tambonControl && isElementVisible(tambonControl)) ? tambonControl : zipInput;
    let openedTambon = false;
    let bestOpt = null;

    for (let attempt = 0; attempt < 12; attempt++) {
      await delay(180);

      // ถ้ารอบที่ 2 ยังไม่เจอ dropdown ให้ลองคลิกช่อง ตำบล / อำเภอ / จังหวัด เผื่อเป็น custom dropdown
      if (attempt === 2 && !openedTambon && tambonControl && tambonControl !== zipInput && !tambonControl.disabled && isElementVisible(tambonControl)) {
        openedTambon = true;
        triggerRealClick(tambonControl);
        await delay(180);
      }

      const zr = zipInput.getBoundingClientRect();
      const ar = anchorEl.getBoundingClientRect();
      const minLeft = Math.min(zr.left, ar.left) - 220;
      const maxLeft = Math.max(zr.right, ar.right) + 220;
      const baseBottom = Math.max(zr.bottom, ar.bottom);

      const candidates = Array.from(document.querySelectorAll(
        'button, li, [role="option"], [class*="option"], [class*="item"], [class*="dropdown"] div, [class*="menu"] div, [class*="list"] div, div'
      )).filter(el => {
        if (!isElementVisible(el) || el === zipInput || el.contains?.(zipInput)) return false;
        if (tambonControl && (el === tambonControl || el.contains?.(tambonControl))) return false;
        const t = getElText(el);
        if (!isPostalOptionText(t)) return false;
        const r = el.getBoundingClientRect();
        if (r.height < 18 || r.height > 75) return false;
        if (r.top < Math.min(zr.bottom, ar.bottom) - 12 || r.top > baseBottom + 460) return false;
        if (r.left < minLeft || r.left > maxLeft) return false;
        const hasChildMatch = Array.from(el.children || []).some(
          ch => isPostalOptionText(getElText(ch)) && isElementVisible(ch)
        );
        return !hasChildMatch;
      });

      if (candidates.length > 0) {
        const scored = candidates.map(el => {
          const t = getElText(el);
          const parts = parseOptionParts(t);
          return { el, t, parts, score: scoreParts(t, parts) };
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

  function selectVatRadioInModal(modal, isJuristic) {
    const targetText = isJuristic ? 'นิติบุคคล' : 'บุคคลธรรมดา';
    const labels = Array.from(modal.querySelectorAll('label, span, div')).filter(el => {
      if (!isElementVisible(el)) return false;
      const t = getElText(el);
      return t === targetText && (el.children || []).length <= 2;
    });
    for (const lbl of labels) {
      const radio = lbl.querySelector('input[type="radio"]') || lbl.parentElement?.querySelector('input[type="radio"]');
      if (radio && !radio.disabled) {
        if (!radio.checked) triggerRealClick(radio);
        return true;
      }
      triggerRealClick(lbl);
      return true;
    }
    return false;
  }

  async function fillAdmetaVatModal(vatData, fallbackCustomer = null, btn = null) {
    const defaultLabel = btn?.dataset?.defaultLabel || 'วาง VAT';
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

    const foundModal = findVatModal();
    if (!foundModal) {
      setBtnState('ไม่พบหน้าต่าง VAT', '#dc2626', 2500);
      return { ok: false, error: 'ไม่พบหน้าต่างข้อมูลใบกำกับภาษี', issues: [] };
    }

    const { modal } = foundModal;
    clearAdmetaFieldWarnings(modal);

    if (!vatData || (!vatData.taxId && !vatData.name && !vatData.email && !vatData.rawAddress && !vatData.address)) {
      setBtnState('ไม่พบข้อมูล VAT', '#d97706', 2500);
      showAdmetaWarningBanner(modal, [{ field: 'ใบกำกับภาษี', reason: 'ไม่พบข้อมูลใบกำกับภาษีในคลิปบอร์ดหรือแชทล่าสุด' }], modal.querySelector('input')?.parentElement);
      return { ok: false, error: 'ไม่พบข้อมูลใบกำกับภาษี', issues: [{ field: 'ใบกำกับภาษี', reason: 'ไม่พบข้อมูลใบกำกับภาษี' }] };
    }

    setBtnState('กำลังวาง VAT...', '#0284c7');

    const issues = [];
    const pushIssue = (field, reason, control = null, severity = 'error') => {
      issues.push({ field, reason });
      if (control) markAdmetaFieldWarning(control, reason, severity);
    };

    const taxInput = modal.querySelector('input[placeholder*="กรอกให้ครบ"]') || findControlByLabelIn(modal, ['เลขประจำตัวผู้เสียภาษี']);
    const getNameInput = () => findControlByLabelIn(modal, ['ชื่อลูกค้า/นิติบุคคล', 'ชื่อลูกค้า']);
    const getBranchInput = () => modal.querySelector('input[placeholder="00000"]') || findControlByLabelIn(modal, ['รหัสสาขา']);
    const getAddrInput = () => findControlByLabelIn(modal, ['ที่อยู่']);
    const getZipInput = () => findControlByLabelIn(modal, ['รหัสไปรษณีย์', 'รหัส ปณ.']);
    const getTambonControl = () => modal.querySelector('input[placeholder*="พิมพ์รหัสแล้วเลือกตำบล"], select[placeholder*="ตำบล"]') || findControlByLabelIn(modal, ['ตำบล / อำเภอ / จังหวัด', 'ตำบล/อำเภอ/จังหวัด']);
    const getPhoneInput = () => findControlByLabelIn(modal, ['เบอร์โทร', 'โทร']);
    const getEmailInput = () => findControlByLabelIn(modal, ['อีเมล', 'อีเมล์']);

    const cleanTaxId = String(vatData.taxId || '').replace(/\D/g, '');
    const effectivePhone = String(vatData.phone || fallbackCustomer?.phone || '').replace(/\D/g, '');
    const effectiveEmail = String(vatData.email || '').trim();
    const effectiveName = String(vatData.name || fallbackCustomer?.name || '').trim();
    const effectiveBranchCode = normalizeVatBranchCode(vatData.branchCode || vatData.branch || '');

    // 0) เคลียร์ข้อมูลเก่าในหน้าต่าง VAT ก่อนวางเลขผู้เสียภาษีใหม่
    const prevNameInp = getNameInput();
    const prevAddrInp = getAddrInput();
    const prevZipInp = getZipInput();
    const prevPhoneInp = getPhoneInput();
    const prevEmailInp = getEmailInput();
    if (prevPhoneInp && !prevPhoneInp.disabled) setReactInputValue(prevPhoneInp, '');
    if (prevEmailInp && !prevEmailInp.disabled) setReactInputValue(prevEmailInp, '');
    if (prevNameInp && !prevNameInp.disabled) setReactInputValue(prevNameInp, '');
    if (prevAddrInp && !prevAddrInp.disabled) setReactInputValue(prevAddrInp, '');
    if (prevZipInp && !prevZipInp.disabled) setReactInputValue(prevZipInp, '');
    if (taxInput && !taxInput.disabled) setReactInputValue(taxInput, '');

    // 1) ตรวจสอบและวางเลขประจำตัวผู้เสียภาษี 13 หลักก่อน (จำเป็นเพื่อปลดล็อกช่องด้านล่าง)
    if (!cleanTaxId) {
      pushIssue('เลขผู้เสียภาษี', 'ไม่พบเลขประจำตัวผู้เสียภาษี 13 หลัก (กรุณากรอกเพื่อปลดล็อกช่องด้านล่าง)', taxInput);
      showAdmetaWarningBanner(modal, issues, taxInput?.parentElement);
      setBtnState('ขาดเลขผู้เสียภาษี 13 หลัก', '#dc2626', 3500);
      return { ok: true, vatFilled: true, rdFound: false, postalMatched: true, issues };
    }

    if (cleanTaxId.length !== 13) {
      if (taxInput) setReactInputValue(taxInput, cleanTaxId);
      pushIssue('เลขผู้เสียภาษี', `เลขผู้เสียภาษีไม่ครบ 13 หลัก (พบ ${cleanTaxId.length} หลัก)`, taxInput);
      showAdmetaWarningBanner(modal, issues, taxInput?.parentElement);
      setBtnState(`เลขไม่ครบ 13 หลัก (${cleanTaxId.length})`, '#dc2626', 3500);
      return { ok: true, vatFilled: true, rdFound: false, postalMatched: true, issues };
    }

    if (taxInput) {
      setReactInputValue(taxInput, cleanTaxId);
    }

    // 2) รอระบบกรมสรรพากรค้นหาข้อมูล (สูงสุด ~6 วินาที)
    setBtnState('กำลังค้นหากรมสรรพากร...', '#0284c7');
    let rdFound = false;
    let unlockedAt = 0;
    const waitStart = Date.now();
    while (Date.now() - waitStart < 6000) {
      await delay(200);
      const modalText = getElText(modal);
      const nameInp = getNameInput();
      const isUnlocked = Boolean(nameInp && !nameInp.disabled);

      if (modalText.includes('ตรวจสอบก่อนกดตกลง') || (isUnlocked && String(nameInp?.value || '').trim().length > 0)) {
        rdFound = true;
        break;
      }
      if (modalText.includes('ไม่พบข้อมูล') || modalText.includes('กรุณากรอกข้อมูลเอง')) {
        rdFound = false;
        break;
      }
      if (isUnlocked) {
        if (!unlockedAt) unlockedAt = Date.now();
        const isStillLoading = /กำลังค้นหา|กำลังโหลด|กำลังดึง/i.test(modalText);
        if (!isStillLoading && Date.now() - unlockedAt >= 1200) {
          rdFound = Boolean(String(nameInp?.value || '').trim());
          break;
        }
      }
    }

    await delay(150);

    let vatPostalMatched = true;

    const stripHeadOfficeFromVatName = (rawName) => {
      return String(rawName || '')
        .replace(/\s*\(\s*(?:สำนักงานใหญ่|สนญ\.?|head\s*office|hq)\s*\)\s*/gi, ' ')
        .replace(/\s+(?:สำนักงานใหญ่|สนญ\.?|head\s*office|hq)\s*$/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
    };

    const isHeadOffice = effectiveBranchCode === '00000' || /สำนักงานใหญ่|สนญ\.?|head\s*office|\bhq\b/i.test(String(vatData.branch || ''));
    const branchValueToFill = isHeadOffice
      ? '00000'
      : (effectiveBranchCode || normalizeVatBranchCode(vatData.branch) || '');

    if (rdFound) {
      // กรณีภาพที่ 3: พบข้อมูลในระบบกรมสรรพากร → ลบ "(สำนักงานใหญ่)" ออกจากชื่อนิติบุคคลกันซ้ำ แล้วใส่รหัสสาขา 00000 (หรือเลขสาขา) + เบอร์โทร + อีเมล
      const nameInp = getNameInput();
      if (nameInp && !nameInp.disabled && nameInp.value) {
        const cleanedRdName = stripHeadOfficeFromVatName(nameInp.value);
        if (cleanedRdName && cleanedRdName !== String(nameInp.value).trim()) {
          setReactInputValue(nameInp, cleanedRdName);
        }
      }

      const branchInp = getBranchInput();
      if (branchInp && !branchInp.disabled) {
        if (branchValueToFill) {
          setReactInputValue(branchInp, branchValueToFill);
        } else if (/สำนักงานใหญ่|สนญ\.?|head\s*office|\bhq\b/i.test(String(branchInp.value || '').trim())) {
          setReactInputValue(branchInp, '00000');
        }
      }

      const phoneInp = getPhoneInput();
      if (phoneInp && !phoneInp.disabled) {
        const currentPhone = String(phoneInp.value || '').replace(/\D/g, '');
        if (effectivePhone && effectivePhone !== currentPhone) {
          setReactInputValue(phoneInp, effectivePhone);
        }
        const finalPhone = String(phoneInp.value || '').replace(/\D/g, '');
        if (!finalPhone) {
          pushIssue('เบอร์โทร (VAT)', 'ยังไม่มีเบอร์โทร', phoneInp, 'warn');
        } else if (!isValidThaiPhone(finalPhone)) {
          pushIssue('เบอร์โทร (VAT)', `เบอร์โทรไม่ถูกต้อง (${finalPhone})`, phoneInp);
        }
      }

      const emailInp = getEmailInput();
      if (emailInp && !emailInp.disabled) {
        const currentEmail = String(emailInp.value || '').trim();
        if (effectiveEmail && effectiveEmail.toLowerCase() !== currentEmail.toLowerCase()) {
          setReactInputValue(emailInp, effectiveEmail);
        }
        const finalEmail = String(emailInp.value || '').trim();
        if (!finalEmail) {
          pushIssue('อีเมล (VAT)', 'ยังไม่มีอีเมล (ต้องมีตอนเปิดบิล)', emailInp, 'warn');
        } else if (!isValidEmailFormat(finalEmail)) {
          pushIssue('อีเมล (VAT)', `รูปแบบอีเมลไม่ถูกต้อง (${finalEmail})`, emailInp);
        }
      }
    } else {
      // กรณีภาพที่ 4: ไม่พบข้อมูลในระบบ → วางข้อมูลทุกช่อง (ดึงชื่อ/ที่อยู่จัดส่งมาเติมถ้าส่วน VAT ไม่ได้ระบุ)
      if (!isValidThaiTaxId13(cleanTaxId)) {
        pushIssue('เลขผู้เสียภาษี', 'เลข 13 หลักไม่ผ่านสูตรตรวจสอบ (กรุณาเช็กตัวเลขอีกครั้ง)', taxInput, 'warn');
      }

      selectVatRadioInModal(modal, Boolean(vatData.isJuristic));
      await delay(150);

      const nameInp = getNameInput();
      if (nameInp && !nameInp.disabled) {
        const cleanEffectiveName = stripHeadOfficeFromVatName(effectiveName);
        if (cleanEffectiveName) {
          setReactInputValue(nameInp, cleanEffectiveName);
        } else {
          pushIssue('ชื่อลูกค้า/นิติบุคคล', 'ยังไม่มีชื่อลูกค้า/นิติบุคคล', nameInp);
        }
      }

      if (vatData.isJuristic) {
        const branchInp = getBranchInput();
        if (branchInp && !branchInp.disabled) {
          if (branchValueToFill) {
            setReactInputValue(branchInp, branchValueToFill);
          } else {
            pushIssue('รหัสสาขา (VAT)', 'ยังไม่ได้ระบุสาขา (สำนักงานใหญ่ / เลขสาขา)', branchInp, 'warn');
          }
        }
      }

      // เตรียมข้อมูลที่อยู่ VAT (fallback ไปที่อยู่จัดส่งหากลูกค้าไม่ได้ระบุที่อยู่แยก)
      const useFallbackAddr = !vatData.postalCode && !vatData.address && !vatData.rawAddress && Boolean(fallbackCustomer);
      const vatAddrSource = useFallbackAddr
        ? {
            address: fallbackCustomer.address || '',
            rawAddress: fallbackCustomer.rawAddress || '',
            tambon: fallbackCustomer.tambon || '',
            amphoe: fallbackCustomer.amphoe || '',
            province: fallbackCustomer.province || '',
            postalCode: fallbackCustomer.postalCode || ''
          }
        : {
            address: vatData.address || '',
            rawAddress: vatData.rawAddress || '',
            tambon: vatData.tambon || '',
            amphoe: vatData.amphoe || '',
            province: vatData.province || '',
            postalCode: vatData.postalCode || ''
          };

      let finalVatAddr = vatAddrSource.address || vatAddrSource.rawAddress || '';
      const zipInp = getZipInput();
      const tambonCtrl = getTambonControl();

      if (vatAddrSource.postalCode && /^\d{5}$/.test(vatAddrSource.postalCode)) {
        if (zipInp && !zipInp.disabled) {
          const zipRes = await selectAdmetaPostalOption(zipInp, vatAddrSource, { tambonControl: tambonCtrl });
          vatPostalMatched = zipRes.matched;
          if (zipRes.matched && typeof global.IHC_EXT?.stripTrailingAddressAdminParts === 'function') {
            finalVatAddr = global.IHC_EXT.stripTrailingAddressAdminParts(finalVatAddr, {
              tambon: zipRes.tambon || vatAddrSource.tambon,
              amphoe: zipRes.amphoe || vatAddrSource.amphoe,
              province: zipRes.province || vatAddrSource.province
            });
          }
          if (!zipRes.matched) {
            pushIssue('ตำบล/อำเภอ/จังหวัด (VAT)', 'กรุณาเลือกตำบล / อำเภอ / จังหวัด ให้ตรงกับรหัสไปรษณีย์', tambonCtrl || zipInp, 'warn');
          }
        }
      } else {
        vatPostalMatched = false;
        pushIssue('รหัสไปรษณีย์ (VAT)', 'ไม่พบรหัสไปรษณีย์ 5 หลัก', zipInp);
      }

      const addrInp = getAddrInput();
      if (addrInp && !addrInp.disabled) {
        if (finalVatAddr) {
          setReactInputValue(addrInp, finalVatAddr);
        } else {
          pushIssue('ที่อยู่ (VAT)', 'ยังไม่มีที่อยู่ (เลขที่/หมู่/ซอย/ถนน)', addrInp);
        }
      }

      const phoneInp = getPhoneInput();
      if (phoneInp && !phoneInp.disabled) {
        if (effectivePhone) {
          setReactInputValue(phoneInp, effectivePhone);
        }
        if (!effectivePhone) {
          pushIssue('เบอร์โทร (VAT)', 'ยังไม่มีเบอร์โทร', phoneInp, 'warn');
        } else if (!isValidThaiPhone(effectivePhone)) {
          pushIssue('เบอร์โทร (VAT)', `เบอร์โทรไม่ถูกต้อง (${effectivePhone})`, phoneInp);
        }
      }

      const emailInp = getEmailInput();
      if (emailInp && !emailInp.disabled) {
        if (effectiveEmail) {
          setReactInputValue(emailInp, effectiveEmail);
        }
        if (!effectiveEmail) {
          pushIssue('อีเมล (VAT)', 'ยังไม่มีอีเมล (ต้องมีตอนเปิดบิล)', emailInp, 'warn');
        } else if (!isValidEmailFormat(effectiveEmail)) {
          pushIssue('อีเมล (VAT)', `รูปแบบอีเมลไม่ถูกต้อง (${effectiveEmail})`, emailInp);
        }
      }
    }

    if (issues.length > 0) {
      showAdmetaWarningBanner(modal, issues, taxInput?.parentElement);
      setBtnState(
        rdFound ? `ดึงสรรพากรแล้ว (เช็ก ${issues.length} ช่อง)` : `วาง VAT แล้ว (เช็ก ${issues.length} ช่อง)`,
        '#d97706',
        4500
      );
    } else {
      setBtnState(
        rdFound ? '✓ ดึงจากสรรพากรครบแล้ว' : '✓ วางข้อมูล VAT ครบแล้ว',
        '#16a34a',
        3500
      );
    }

    // ค้างหน้าต่างไว้ให้แอดมินตรวจสอบแล้วกด "ตกลง" เอง
    return { ok: true, vatFilled: true, rdFound, postalMatched: vatPostalMatched, issues };
  }

  async function fillAdmetaVatModalFromClipboard(btn) {
    let parsed = null;
    try {
      const clipText = await navigator.clipboard.readText();
      const fullParsed = parseCustomerClipboardText(clipText);
      if (fullParsed?.vat?.hasVat) {
        parsed = fullParsed;
      } else {
        const directVat = parseVatBlockText(clipText, fullParsed);
        if (directVat) {
          parsed = { ...(fullParsed || {}), vat: directVat };
        }
      }
    } catch (_) {}

    // Fallback: ดึงจากข้อมูลที่เพิ่งส่งมาจาก Zaapi (อายุไม่เกิน 30 นาที)
    if (!parsed || !parsed.vat?.hasVat) {
      try {
        const storageKey = global.IHC_EXT?.STORAGE_KEYS?.COPIED_CUSTOMER_FOR_ADMETA || 'oczCopiedCustomerForAdmeta';
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          const data = await chrome.storage.local.get(storageKey);
          const saved = data?.[storageKey];
          if (saved && saved.vat?.hasVat && (Date.now() - (Number(saved.copiedAt) || 0)) <= 30 * 60 * 1000) {
            parsed = saved;
          }
        }
      } catch (_) {}
    }

    return fillAdmetaVatModal(parsed?.vat || null, parsed || null, btn);
  }

  async function fillAdmetaCustomerCard(parsed, btn = null, options = {}) {
    const mode = String(options?.mode || 'all');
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

    // โหมดเฉพาะใบกำกับภาษี (VAT Only): เปิดหน้าต่าง VAT แล้ววางเฉพาะส่วน VAT
    if (mode === 'vat_only') {
      if (!parsed || !parsed.vat?.hasVat) {
        setBtnState('ไม่พบข้อมูล VAT', '#d97706', 2500);
        return { ok: false, error: 'ไม่พบข้อมูลใบกำกับภาษี (VAT)' };
      }
      let modalFound = findVatModal();
      if (!modalFound) {
        const foundCard = findCustomerCardContainer();
        if (!foundCard) {
          return { ok: false, error: 'ไม่พบกล่องข้อมูลลูกค้าบนหน้า Admeta' };
        }
        const vatTriggerBtn = Array.from(foundCard.card.querySelectorAll('button, [role="button"], a')).find(el => {
          if (!isElementVisible(el) || el.id === PASTE_CUST_BTN_ID) return false;
          return getElText(el).includes('ใบกำกับภาษี');
        });
        if (!vatTriggerBtn) {
          return { ok: false, error: 'ไม่พบปุ่ม +ใบกำกับภาษี บนหน้า Admeta' };
        }
        triggerRealClick(vatTriggerBtn);
        modalFound = await waitForElement(() => findVatModal(), 4000, 150);
        if (!modalFound) {
          return { ok: false, error: 'เปิดหน้าต่างใบกำกับภาษีไม่สำเร็จ' };
        }
      }
      ensureAdmetaVatPasteButton();
      const vatBtn = document.getElementById(PASTE_VAT_BTN_ID);
      const vatRes = await fillAdmetaVatModal(parsed.vat, parsed, vatBtn);
      return {
        ok: Boolean(vatRes?.ok),
        postalMatched: true,
        issues: [],
        vatFilled: Boolean(vatRes?.vatFilled),
        vatRdFound: Boolean(vatRes?.rdFound),
        vatPostalMatched: vatRes ? Boolean(vatRes.postalMatched) : true,
        vatIssues: vatRes?.issues || []
      };
    }

    if (!parsed || (!parsed.name && !parsed.phone && !parsed.address && !parsed.deposit && !parsed.shirtSize && !parsed.vat?.hasVat)) {
      setBtnState('ไม่พบข้อมูลลูกค้าในคลิปบอร์ด', '#d97706', 2500);
      return { ok: false, error: 'ไม่พบข้อมูลลูกค้า' };
    }

    const found = findCustomerCardContainer();
    if (!found) {
      setBtnState('ไม่พบกล่องข้อมูลลูกค้า', '#dc2626', 2500);
      return { ok: false, error: 'ไม่พบกล่องข้อมูลลูกค้าบนหน้า Admeta' };
    }

    const { card } = found;
    clearAdmetaFieldWarnings(card);
    card.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    setBtnState('กำลังวาง...', '#0284c7');

    const issues = [];
    const pushIssue = (field, reason, control = null, severity = 'error') => {
      issues.push({ field, reason });
      if (control) markAdmetaFieldWarning(control, reason, severity);
    };

    const findControlByLabel = (labelText) => findControlByLabelIn(card, [labelText]);

    // 0) เคลียร์ข้อมูลลูกค้าเดิมในกล่อง "ข้อมูลลูกค้า" บน Admeta ออกก่อนวางข้อมูลใหม่
    const clearNameInp = card.querySelector('input[placeholder*="สมชาย"]') || findControlByLabel('ชื่อ');
    const clearPhoneInp = card.querySelector('input[placeholder*="08X"]') || findControlByLabel('โทร');
    const clearAddrInp = card.querySelector('input[placeholder*="บ้านเลขที่"], textarea[placeholder*="บ้านเลขที่"]');
    const clearZipInp = card.querySelector('input[placeholder*="รหัส ปณ"]') || findControlByLabel('รหัส ปณ.');
    const clearDepInp = findControlByLabel('มัดจำ');
    const clearShirtSel = findControlByLabel('เสื้อ');
    if (clearNameInp) setReactInputValue(clearNameInp, '');
    if (clearPhoneInp) setReactInputValue(clearPhoneInp, '');
    if (clearAddrInp) setReactInputValue(clearAddrInp, '');
    if (clearZipInp) setReactInputValue(clearZipInp, '');
    if (clearDepInp) setReactInputValue(clearDepInp, '0');
    if (clearShirtSel && clearShirtSel.tagName === 'SELECT' && clearShirtSel.options?.length > 0) {
      clearShirtSel.value = clearShirtSel.options[0].value;
      clearShirtSel.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // 1) ชื่อ
    const nameInput = card.querySelector('input[placeholder*="สมชาย"]') || findControlByLabel('ชื่อ');
    if (parsed.name) {
      if (nameInput) setReactInputValue(nameInput, parsed.name);
    } else if (nameInput) {
      pushIssue('ชื่อลูกค้า', 'ไม่พบชื่อลูกค้า', nameInput, 'warn');
    }

    // 2) โทร
    const phoneInput = card.querySelector('input[placeholder*="08X"]') || findControlByLabel('โทร');
    if (parsed.phone) {
      if (phoneInput) setReactInputValue(phoneInput, parsed.phone);
      if (!isValidThaiPhone(parsed.phone)) {
        pushIssue('เบอร์โทร', `เบอร์โทรไม่ถูกต้อง (${parsed.phone})`, phoneInput);
      }
    } else if (phoneInput) {
      pushIssue('เบอร์โทร', 'ไม่พบเบอร์โทรลูกค้า', phoneInput, 'warn');
    }

    const isPickupMode = mode === 'pickup';
    let postalMatched = true;

    if (isPickupMode) {
      // โหมดรับที่สาขา: กดแท็บ "รับที่สาขา (-1,000)" แทน "จัดส่ง" และข้ามการกรอกที่อยู่/ปณ.
      const pickupBtn = Array.from(card.querySelectorAll('button, [role="button"], div')).find(el => {
        if (!isElementVisible(el)) return false;
        const t = getElText(el);
        return t.includes('รับที่สาขา') && (el.children || []).length <= 1;
      });
      if (pickupBtn) {
        triggerRealClick(pickupBtn);
        await delay(120);
      }
    } else {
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
      let finalAddr = parsed.address;
      const zipInput = card.querySelector('input[placeholder*="รหัส ปณ"]') || findControlByLabel('รหัส ปณ.');
      if (parsed.postalCode && /^\d{5}$/.test(parsed.postalCode)) {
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
          if (!zipRes.matched) {
            pushIssue('ตำบล/อำเภอ/จังหวัด', 'กรุณาเลือกตำบล / อำเภอ / จังหวัด จากรายการ', zipInput, 'warn');
          }
        }
      } else if (parsed.address || parsed.rawAddress) {
        postalMatched = false;
        pushIssue('รหัส ปณ.', 'ไม่พบรหัสไปรษณีย์ 5 หลัก', zipInput);
      }

      // 5) บ้านเลขที่ / หมู่ / ซอย / ถนน / อาคาร
      const addrInput = card.querySelector('input[placeholder*="บ้านเลขที่"], textarea[placeholder*="บ้านเลขที่"]');
      if (finalAddr) {
        if (addrInput) setReactInputValue(addrInput, finalAddr);
      } else if (parsed.postalCode && addrInput) {
        pushIssue('ที่อยู่', 'ยังไม่มีบ้านเลขที่/หมู่/ซอย/ถนน', addrInput, 'warn');
      }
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
        } else {
          pushIssue('เสื้อ', `ไม่พบไซส์เสื้อ "${targetSize}" ในตัวเลือก`, shirtSelect, 'warn');
        }
      }
    }

    if (issues.length > 0) {
      showAdmetaWarningBanner(card, issues);
    }

    // 8) ถ้ามีข้อมูลใบกำกับภาษี (VAT) และไม่ใช่โหมด customer_only → กด "+ ใบกำกับภาษี" แล้ววาง VAT อัตโนมัติ
    let vatResult = null;
    if (mode !== 'customer_only' && parsed.vat && parsed.vat.hasVat) {
      const vatTriggerBtn = Array.from(card.querySelectorAll('button, [role="button"], a')).find(el => {
        if (!isElementVisible(el) || el.id === PASTE_CUST_BTN_ID) return false;
        const t = getElText(el);
        return t.includes('ใบกำกับภาษี');
      });
      if (vatTriggerBtn) {
        setBtnState('กำลังเปิดใบกำกับภาษี...', '#0284c7');
        triggerRealClick(vatTriggerBtn);
        const modalReady = await waitForElement(() => findVatModal(), 4000, 150);
        if (modalReady) {
          ensureAdmetaVatPasteButton();
          const vatBtn = document.getElementById(PASTE_VAT_BTN_ID);
          vatResult = await fillAdmetaVatModal(parsed.vat, parsed, vatBtn);
        } else {
          pushIssue('ใบกำกับภาษี', 'เปิดหน้าต่างใบกำกับภาษีไม่สำเร็จ');
          showAdmetaWarningBanner(card, issues);
        }
      }
    }

    const totalIssues = [...issues, ...(vatResult?.issues || [])];
    if (totalIssues.length > 0) {
      setBtnState(`วางแล้ว (⚠ เช็ก ${totalIssues.length} ช่อง)`, '#d97706', 4000);
    } else if (vatResult?.vatFilled) {
      setBtnState('วางข้อมูล + VAT แล้ว', '#16a34a', 2500);
    } else {
      setBtnState('วางข้อมูลแล้ว', '#16a34a', 2000);
    }

    const verifyName = Boolean(nameInput && String(nameInput.value || '').trim());
    const verifyPhone = Boolean(phoneInput && String(phoneInput.value || '').replace(/\D/g, ''));
    const verifyAddrEl = !isPickupMode
      ? (card.querySelector('input[placeholder*="บ้านเลขที่"], textarea[placeholder*="บ้านเลขที่"]') || null)
      : null;
    const verifyAddress = isPickupMode ? true : Boolean(verifyAddrEl && String(verifyAddrEl.value || '').trim());

    return {
      ok: true,
      postalMatched,
      issues,
      vatFilled: Boolean(vatResult?.vatFilled),
      vatRdFound: Boolean(vatResult?.rdFound),
      vatPostalMatched: vatResult ? Boolean(vatResult.postalMatched) : true,
      vatIssues: vatResult?.issues || [],
      verification: {
        mode: isPickupMode ? 'pickup' : 'shipping',
        name: verifyName,
        phone: verifyPhone,
        address: verifyAddress,
        postal: isPickupMode ? true : Boolean(postalMatched),
        vatRequested: Boolean(mode !== 'customer_only' && parsed.vat && parsed.vat.hasVat),
        vatFilled: Boolean(vatResult?.vatFilled),
        vatRdFound: Boolean(vatResult?.rdFound),
        vatIssueCount: Array.isArray(vatResult?.issues) ? vatResult.issues.length : 0
      }
    };
  }

  async function fillAdmetaCustomerCardFromClipboard(btn) {
    let parsed = null;
    try {
      const clipText = await navigator.clipboard.readText();
      parsed = parseCustomerClipboardText(clipText);
    } catch (_) {}

    // Fallback: ดึงจากข้อมูลลูกค้าที่เพิ่งกดปุ่มบน Zaapi (อายุไม่เกิน 30 นาที)
    if (!parsed || (!parsed.name && !parsed.phone && !parsed.address && !parsed.deposit && !parsed.shirtSize && !parsed.vat?.hasVat)) {
      try {
        const storageKey = global.IHC_EXT?.STORAGE_KEYS?.COPIED_CUSTOMER_FOR_ADMETA || 'oczCopiedCustomerForAdmeta';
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
    const { card, heading } = found;
    if (card.querySelector(`#${PASTE_CUST_BTN_ID}`)) return;

    const btn = document.createElement('button');
    btn.id = PASTE_CUST_BTN_ID;
    btn.type = 'button';
    btn.dataset.defaultLabel = 'วางข้อมูลลูกค้า';
    btn.textContent = 'วางข้อมูลลูกค้า';
    btn.title = 'วางข้อมูลลูกค้า (+ ใบกำกับภาษีอัตโนมัติถ้ามี) พร้อมตรวจสอบข้อมูลไม่ครบ';

    // วางปุ่มไว้ข้างปุ่ม "+ ใบกำกับภาษี" เพื่อไม่ให้ซ้อนทับกัน
    const vatTriggerBtn = Array.from(card.querySelectorAll('button, [role="button"], a')).find(el => {
      if (!isElementVisible(el)) return false;
      return getElText(el).includes('ใบกำกับภาษี');
    });

    if (vatTriggerBtn && vatTriggerBtn.parentElement) {
      btn.style.cssText = `
        background: #00897b;
        color: #ffffff;
        border: none;
        border-radius: 999px;
        padding: 4px 10px;
        margin-right: 6px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        box-shadow: 0 1px 4px rgba(0, 137, 123, 0.25);
        transition: background 0.15s ease;
        vertical-align: middle;
      `;
      vatTriggerBtn.parentElement.insertBefore(btn, vatTriggerBtn);
    } else {
      try {
        if (window.getComputedStyle(card).position === 'static') {
          card.style.position = 'relative';
        }
      } catch (_) {
        if (!card.style.position) card.style.position = 'relative';
      }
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
      card.appendChild(btn);
    }

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fillAdmetaCustomerCardFromClipboard(btn);
    });
  }

  function ensureAdmetaVatPasteButton() {
    if (typeof document === 'undefined' || !document.body) return;
    const found = findVatModal();
    if (!found) return;
    const { modal, heading } = found;
    if (modal.querySelector(`#${PASTE_VAT_BTN_ID}`)) return;

    const btn = document.createElement('button');
    btn.id = PASTE_VAT_BTN_ID;
    btn.type = 'button';
    btn.dataset.defaultLabel = 'วาง VAT';
    btn.textContent = 'วาง VAT';
    btn.title = 'วางข้อมูลใบกำกับภาษีจาก Clipboard / Zaapi ลงหน้าต่างนี้';
    btn.style.cssText = `
      background: #00897b;
      color: #ffffff;
      border: none;
      border-radius: 999px;
      padding: 4px 12px;
      margin-left: 10px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      box-shadow: 0 1px 4px rgba(0, 137, 123, 0.3);
      transition: background 0.15s ease;
      vertical-align: middle;
    `;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fillAdmetaVatModalFromClipboard(btn);
    });

    const headerRow = heading?.parentElement;
    if (headerRow) {
      headerRow.appendChild(btn);
    } else {
      modal.prepend(btn);
    }
  }

  let pasteBtnTimer = null;
  function initAdmetaCustomerPasteObserver() {
    if (typeof document === 'undefined' || !document.body) return;
    ensureAdmetaCustomerPasteButton();
    ensureAdmetaVatPasteButton();
    if (typeof MutationObserver === 'function') {
      const obs = new MutationObserver(() => {
        clearTimeout(pasteBtnTimer);
        pasteBtnTimer = setTimeout(() => {
          ensureAdmetaCustomerPasteButton();
          ensureAdmetaVatPasteButton();
        }, 250);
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
      if (!msg || msg.type !== 'OCZ_FILL_ADMETA_CUSTOMER') return false;
      (async () => {
        const btn = document.getElementById(PASTE_CUST_BTN_ID);
        const res = await fillAdmetaCustomerCard(msg.customer || null, btn, { mode: msg.mode || 'all' });
        sendResponse(res);
      })();
      return true;
    });
  }

  function init() {
    const host = String(window.location?.hostname || '').toLowerCase();
    if (!host.includes('admeta.me')) return;
    initAdmetaCustomerPasteObserver();
    initAdmetaCustomerMessageListener();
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
    parseVatBlockText,
    normalizeVatBranchCode,
    isValidThaiTaxId13,
    ensureAdmetaCustomerPasteButton,
    ensureAdmetaVatPasteButton
  };
})(typeof window !== 'undefined' ? window : globalThis);
