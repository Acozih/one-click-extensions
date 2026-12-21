// ==================== Admeta SpecBuddy v2 SB Spec Extractor ====================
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
    // Fallback for background tabs / deferred layout where rect may be 0x0 before paint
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
      if (typeof PointerEvent === 'function') {
        el.dispatchEvent(new PointerEvent('pointerdown', init));
      }
      if (typeof MouseEvent === 'function') {
        el.dispatchEvent(new MouseEvent('mousedown', init));
      }
      if (typeof PointerEvent === 'function') {
        el.dispatchEvent(new PointerEvent('pointerup', init));
      }
      if (typeof MouseEvent === 'function') {
        el.dispatchEvent(new MouseEvent('mouseup', init));
      }
    } catch (_) {}
    if (typeof el.click === 'function') {
      el.click();
    }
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

    // 1) เช็กจากแท็กหมวดหมู่ที่ Admeta ระบุไว้ก่อน (แม่นยำที่สุด)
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

    // 2) Fallback: เช็กจากชื่อสินค้า (เช็ก MAINBOARD/CPU/VGA ก่อน DDR เพื่อกันเมนบอร์ด DDR4/DDR5)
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
      if (pathAndHash.includes('spec-builder-diy')) return true;
      if (pathAndHash.includes('spec-builder-v2') && getElText(document.body).includes('ปรับแต่งและอัปเกรดชิ้นส่วน')) {
        return false;
      }
    } catch (_) {}
    const bt = getElText(document.body);
    if (bt.includes('ปรับแต่งและอัปเกรดชิ้นส่วน')) return false;
    // ห้ามเช็กคำว่า "SpecBuddy (จัดสเปค DIY)" เพราะคำนี้ติดอยู่ในแถบเมนูด้านซ้ายของทุกหน้า (รวมหน้าชุดโปร V2 ด้วย)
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
        // อนุญาต container เล็กๆ เช่น <span>+</span><span>4,490</span> ที่ลูกเป็น leaf ทั้งหมด
        if (children.length > 2 || children.some(ch => (ch.children || []).length > 0)) return false;
      }
      if (isStrikethrough(el)) return false;
      if (isInsideReplacedFromText(el, rowEl)) return false;
      return isElementVisible(el);
    });

    // ดูเฉพาะ element ที่มีเครื่องหมาย +/-/฿ อยู่ทางขวาของแถว (ก่อนปุ่มเปลี่ยน)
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

      // กันไม่ให้จับบาร์โค้ด (เช่น 4976605092016) หรือเลขลำดับ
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
    // Fallback กรณีปุ่ม - / + เป็น SVG icon (ไม่มีตัวอักษร) อยู่ประกบซ้าย-ขวาของตัวเลขจำนวน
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

  function extractRowDetails(rowEl, forcedCategory = null) {
    const rawText = getElText(rowEl, true);
    if (!rawText) return null;

    // 1) เก็บข้อความที่ไม่ใช่ขีดฆ่า/เดิม/เปลี่ยนจาก/style/script/svg เพื่อกัน CSS หรือข้อมูลตัวเดิมปนมา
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

    // 2) ดึงจำนวน (เช่น "x 2 ชิ้น", "× 2 ชิ้น", "x2") — ตัดวงเล็บออกก่อนเช็ก fallback เพื่อกัน "(8GB x 2)"
    // รองรับกรณีป้าย "x 2 ชิ้น" เป็น <button> ด้วย (อ่านจาก rawText เฉพาะรูปแบบ "x N ชิ้น")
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

    // 3) ดึงบาร์โค้ด (ตัวเลข 8-15 หลัก เช่น 4976605092016)
    let barcode = '';
    const barcodeMatch = cleanText.match(/(?<!\d)(\d{8,15}(?:\/\d{1,3})?)(?!\d)/);
    if (barcodeMatch) barcode = barcodeMatch[1];

    // 4) ดึงส่วนต่างราคา (อุปกรณ์เสริมให้เลือกช่องขวาสุด "ราคารวม")
    const priceDelta = parsePriceDeltaFromRow(rowEl, { preferRightmost: forcedCategory === 'ACCESSORY' });

    // 5) ดึงหมวดหมู่จากแท็กบนสุดของแถว (เช่น RAM, CS, Monitor, CPU, Storage, Cooler, Case Fan, ...)
    const knownCatRegex = /^(?:●|•)?\s*(Case\s*Fan|Gaming\s*Gear|CPU|Mainboard|MB|VGA|GPU|RAM|MEMORY|Storage|SSD|HDD|M\.2|PSU|CASE|Cooler|CS|Cooling|Monitor|Accessory)\b/i;
    let rawCat = forcedCategory || '';
    if (!rawCat) {
      const catMatch = cleanText.match(knownCatRegex) || rawText.match(knownCatRegex);
      if (catMatch) rawCat = catMatch[1];
    }

    // 6) ดึงชื่อสินค้าหลัก (ข้ามปุ่ม, style/script/svg, ข้อความขีดฆ่า/เปลี่ยนจาก/เดิม, ราคา, บาร์โค้ด, ป้ายจำนวน, แท็กหมวดสั้นๆ)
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
      if (/^(?:เปลี่ยน|ลบ|เพิ่ม|ฟรี|ทดแทน|รวมในเซต|อัปเกรดแล้ว|ชิ้น|บาท)$/.test(t)) continue;
      if (/^[:：\-–—\s]*(?:สินค้าหมด|หมดสต็อก|หมดสต๊อก|ของหมด|ไม่มีของ|ไม่พร้อมส่ง|หมด|out\s*of\s*stock|sold\s*out|(?:สต็อก|สต๊อก|คงเหลือ|เหลือ|stock)\s*[:：]?\s*\d+(?:\s*ชิ้น)?)\s*$/i.test(t)) continue;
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
    const finalDelta = priceDelta === null ? 0 : priceDelta;
    const absDelta = Math.abs(finalDelta);
    const unitPrice = absDelta > 0
      ? (quantity > 1 ? Math.round((absDelta / quantity) * 100) / 100 : absDelta)
      : 0;
    return {
      category,
      name,
      barcode,
      quantity,
      priceDelta: finalDelta,
      unitPrice
    };
  }

  function isChangedOrAddedSpecRow(rowEl) {
    const txt = getElText(rowEl);
    if (txt.includes('เปลี่ยนจาก') || txt.includes('เดิม:') || txt.includes('ทดแทน')) return true;
    if (rowEl.querySelector?.('s, del, strike, [class*="line-through"]')) return true;

    // เช็กว่ามีจุด/ข้อความสีเขียว (เช่น ● RAM, ● CS, ● Monitor, +4,490, ฿990)
    if (isGreenStyled(rowEl)) return true;
    const styledEls = Array.from(rowEl.querySelectorAll('span, div, p')).filter(el => !el.closest?.('button'));
    if (styledEls.some(isGreenStyled)) return true;

    // เช็กว่ามีปุ่มลบ (ถังขยะ) เพิ่มเติมจากปุ่ม "เปลี่ยน"
    const buttons = Array.from(rowEl.querySelectorAll('button')).filter(isElementVisible);
    const hasDeleteBtn = buttons.some(b => {
      const bt = getElText(b);
      const cls = `${b.className || ''} ${b.getAttribute?.('title') || ''} ${b.getAttribute?.('aria-label') || ''}`.toLowerCase();
      return (bt === '' && b.querySelector?.('svg')) || cls.includes('trash') || cls.includes('delete') || cls.includes('remove') || bt === 'ลบ';
    });
    if (hasDeleteBtn) return true;

    // เช็กว่ามีราคาส่วนต่างปรากฏในแถว (ไม่นับ 0 ที่อาจเป็นป้ายราคาแถวเดิม)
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
          // ไม่ปีนขึ้นไปคลุมทั้งหน้าที่มีทั้ง 2 section พร้อมกัน
          if (headingKeyword.includes('ปรับแต่ง') && text.includes('อุปกรณ์เสริมและสินค้าอิสระ')) {
            return (cur.children || []).length > 1 ? h.parentElement?.parentElement || cur : cur;
          }
          if (isAccessoryHeading && (text.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') || text.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น'))) {
            break;
          }
          if (isAccessoryHeading) {
            // อย่าหยุดแค่แถบ header ที่มีปุ่ม + เพิ่มจากสต๊อก ต้องมีส่วนเนื้อหา (รายการ / ยังไม่มีอุปกรณ์เสริม / ฿)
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

  function isAccessoryDeleteButton(b) {
    if (!b || b.nodeType !== 1 || !isElementVisible(b)) return false;
    const t = getElText(b);
    if (t.includes('เพิ่มจากสต๊อก') || t.includes('ค่าบริการ') || t.includes('สินค้ากำหนดเอง')) return false;
    if (t === '+' || t === '-' || t === '−') return false;
    const meta = `${b.className || ''} ${b.getAttribute?.('aria-label') || ''} ${b.getAttribute?.('title') || ''}`.toLowerCase();
    if (meta.includes('plus') || meta.includes('minus') || meta.includes('increment') || meta.includes('decrement')) return false;
    if (t === 'ลบ' || meta.includes('trash') || meta.includes('delete') || meta.includes('remove')) return true;
    return t === '' && Boolean(b.querySelector?.('svg'));
  }

  function extractPresetCodeFromAdmetaPage() {
    if (isDiySpecPage()) return '';
    const parseCode = (raw) => {
      if (!raw) return '';
      const withoutSb = String(raw).replace(/\bSB-\d{4}-\d{4,6}\b/gi, ' ');
      if (typeof global.OneClickOrder?.parseComsetCodeFromText === 'function') {
        const parsed = global.OneClickOrder.parseComsetCodeFromText(withoutSb);
        if (parsed) return parsed;
      }
      const m = withoutSb.match(/\b([A-Z0-9]{2,15}-[A-Z0-9]{2,15}-[0-9]{2,5}|[A-Z]{2,12}-[0-9]{2,5})\b/);
      return m ? m[1] : '';
    };

    // 1) ค้นหาจากกล่อง "สเปกคอมพิวเตอร์ตั้งต้น" / "ค้นหาและเลือกสเปกคอมพิวเตอร์ตั้งต้น" (Section 1)
    const sec1 =
      findSectionContainer('สเปกคอมพิวเตอร์ตั้งต้น') ||
      findSectionContainer('ค้นหาและเลือกสเปกคอมพิวเตอร์ตั้งต้น');
    if (sec1) {
      const code = parseCode(getElText(sec1));
      if (code) return code;
    }

    // 2) Fallback: หา element ที่มีคำว่า "สเปกคอมพิวเตอร์ตั้งต้น" แล้วอ่าน sibling/parent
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
      // ข้าม badge จำนวนชิ้นที่สั่ง เช่น "x 1 ชิ้น", "× 1" และราคา "฿..."
      if (/^[x×]\s*\d+/i.test(t) || /^฿/.test(t)) return null;
      if (/(?:สินค้าหมด|หมดสต็อก|หมดสต๊อก|ของหมด|ไม่มีของ|ไม่พร้อมส่ง|out\s*of\s*stock|sold\s*out)/i.test(t)) {
        return 0;
      }
      if (/^หมด$/i.test(t)) return 0;
      const mLabel = t.match(/(?:สต็อก|สต๊อก|คงเหลือ|เหลือ|ว่าง|พร้อมส่ง|stock|มี)\s*[:：]?\s*([01])(?:\s*(?:ชิ้น|ตัว|ชุด|ใบ))?(?!\d)/i);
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

      // เช็กเฉพาะ leaf หรือ container เล็กๆ ที่มีลูกไม่เกิน 2 ตัว เพื่อไม่ชนข้อความทั้งแถว
      if ((el.children || []).length <= 2) {
        const txt = getElText(el);
        consider(parseText(txt));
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
      if (detail?.name && !junkRe.test(detail.name)) {
        name = detail.name;
      }
    }

    // Fallback กรณีแถวของหมดบน Admeta ขีดฆ่าชื่อสินค้าเดิมไว้ (ไม่มีข้อความ active) -> ดึงชื่อสินค้าจากข้อความทั้งแถวแทน
    if (!name || junkRe.test(name)) {
      const fallbackCandidates = [];
      const walker = document.createTreeWalker(rowEl, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!parent || isNonVisibleCodeTag(parent) || parent.closest?.('button')) continue;
        const t = (node.textContent || '')
          .replace(/^(?:เดิม|เปลี่ยนจาก)\s*:\s*/i, '')
          .replace(/^(?:CPU|Mainboard|MB|VGA|GPU|GRAPHIC CARD|RAM|MEMORY|SSD|HDD|M\.2|PSU|CASE|CS|COOLING SYSTEM|Cooling|Monitor)\s*:\s*/i, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!t || t.length < 6 || t.length > 260) continue;
        if (junkRe.test(t)) continue;
        if (/^\d{6,16}(?:\/\d{1,3})?$/.test(t)) continue;
        if (/^[+\-−]?\s*฿?\s*[\d,]+(?:\.\d{1,2})?\s*(?:บาท|\.-)?$/.test(t.replace(/\s+/g, ''))) continue;
        if (/^(?:เปลี่ยน|ลบ|เพิ่ม|ฟรี|ทดแทน|รวมในเซต|อัปเกรดแล้ว|ไม่มีสินค้าในเซต.*)$/i.test(t)) continue;
        fallbackCandidates.push(t);
      }
      if (fallbackCandidates.length > 0) {
        fallbackCandidates.sort((a, b) => b.length - a.length);
        name = fallbackCandidates[0];
      }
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

    // 1) Section "ปรับแต่งและอัปเกรดชิ้นส่วน" (ชุดโปร) หรือ "แผงประกอบคอมพิวเตอร์แยกชิ้น" (DIY): หาจากปุ่ม "เปลี่ยน" ในแต่ละแถว
    // ปีนขึ้นจนถึง ancestor ที่กว้างที่สุดที่ยังมีปุ่ม "เปลี่ยน" แค่ 1 ปุ่ม (กันหยุดแค่กล่องปุ่มด้านขวา)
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

      // เช็กสถานะสต็อก 0/1 ของทุกชิ้นในสเปค (รวมทั้งชิ้นส่วนตั้งต้นของโปรคอมเซตและชิ้นที่อัปเกรด/DIY)
      const rowStock = parseStockFromAdmetaRow(matchedRow);
      const changedOrAdded = isDiy || isChangedOrAddedSpecRow(matchedRow);
      if (!changedOrAdded) {
        if (rowStock === 0 || rowStock === 1) {
          const stockInfo = extractStockItemInfoFromAdmetaRow(matchedRow, null);
          if (stockInfo.name) pushStockAlert(stockInfo.name, rowStock, stockInfo.category);
        }
        continue;
      }

      const detail = extractRowDetails(matchedRow, null);
      if (!detail) continue;
      if (rowStock === 0 || rowStock === 1) {
        const stockInfo = extractStockItemInfoFromAdmetaRow(matchedRow, detail);
        if (stockInfo.name) pushStockAlert(stockInfo.name, rowStock, stockInfo.category || detail.category);
      }

      if (isDiy) {
        // ชิ้นแรกของหมวดหลักใส่ช่องหลัก, ชิ้นที่ 2 ของหมวดซ้ำหรือ Case Fan/Gaming Gear/ACCESSORY -> + เพิ่มสินค้าเพิ่มเติม
        if (diyMainSlotSet.has(detail.category) && !usedDiyMainSlots.has(detail.category)) {
          usedDiyMainSlots.add(detail.category);
          detail.isAdditional = false;
        } else {
          detail.isAdditional = true;
        }
        upgrades.push(detail);
      } else if (!seenNames.has(detail.name)) {
        seenNames.add(detail.name);
        upgrades.push(detail);
      }
    }

    // 2) Section "อุปกรณ์เสริม และ สินค้าอิสระ" (3-tier: container จากหัวข้อ -> container จากตาราง ราคา/หน่วย -> แถวบาร์โค้ด+฿ ใต้ Section 2)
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

      // 2a) ถ้าใช้ <table> / <tr> ให้ดึงจาก <tr> โดยตรง
      const tableRows = Array.from(rootEl.querySelectorAll('tr')).filter(tr => {
        if (!isElementVisible(tr)) return false;
        const t = getElText(tr);
        if (!t || t.includes('ราคา/หน่วย') || t.includes('อุปกรณ์เสริม และ สินค้าอิสระ') || t.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') || t.includes('แผงประกอบคอมพิวเตอร์แยกชิ้น')) return false;
        return /฿\s*[\d,]+/.test(t);
      });
      for (const tr of tableRows) addUnique(tr);

      // 2b) ถ้าใช้ <div> flex/grid ให้หาจากทุกโหนดราคา ฿ แล้วปีนหาแถวสินค้าที่กว้าง >= 300px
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

    // Tier 1: หาจากหัวข้อ "อุปกรณ์เสริม และ สินค้าอิสระ"
    const accSection = findSectionContainer('อุปกรณ์เสริม และ สินค้าอิสระ') || findSectionContainer('สินค้าอิสระ');
    if (accSection) {
      leafAccRows = extractAccessoryRowsFromRoot(accSection);
    }

    // Tier 2: หาจากหัวตาราง "ราคา/หน่วย" / "ราคารวม" โดยตรง (เผื่อหัวข้ออยู่แยก container)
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

    // Tier 3: Fallback หาจากแถวที่มีบาร์โค้ด 10-15 หลัก + ราคา ฿ อยู่ใต้แถวสุดท้ายของ Section 2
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
      if (detail && !seenNames.has(detail.name)) {
        detail.isAdditional = true;
        seenNames.add(detail.name);
        upgrades.push(detail);
        const accStock = parseStockFromAdmetaRow(matchedRow);
        if (accStock === 0 || accStock === 1) {
          const stockInfo = extractStockItemInfoFromAdmetaRow(matchedRow, detail);
          if (stockInfo.name) pushStockAlert(stockInfo.name, accStock, stockInfo.category || 'ACCESSORY');
        }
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
    const { admetaJobId, sbCode, orderId = '', oneClickJobId = null } = job;
    const cleanSb = String(sbCode || '').trim().toUpperCase();
    const sbTokenRegex = new RegExp(`(?<![A-Z0-9-])${escapeRegex(cleanSb)}(?![A-Z0-9-])`);

    const reportProgress = (step) => {
      try {
        const p = chrome.runtime.sendMessage({
          type: 'OC_ADMETA_PROGRESS',
          admetaJobId,
          orderId,
          oneClickJobId,
          step
        });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    };

    const report = async (payload) => {
      try {
        await chrome.runtime.sendMessage({
          type: 'OC_ADMETA_RESULT',
          admetaJobId,
          orderId,
          oneClickJobId,
          sbCode: cleanSb,
          ...payload
        });
      } catch (_) {}
    };

    try {
      reportProgress('กำลังเปิด Admeta...');

      // เช็กว่าสเปคโหลดอยู่บนหน้าแล้วหรือยัง (รองรับกรณี Admeta redirect ไปหน้า /admin/spec-builder-diy หลังกดโหลด)
      const isOnDiyRoute = () => {
        try {
          const pathAndHash = `${window.location?.pathname || ''} ${window.location?.hash || ''}`.toLowerCase();
          return pathAndHash.includes('spec-builder-diy');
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
      // ถ้าเปิดตรงด้วย URL /spec-builder-v2/SB-... หรือถูก redirect มาหน้า /spec-builder-diy ให้รอโหลดตรงก่อน (เร็วกว่าเปิด modal ประวัติ)
      if (!alreadyLoaded && (isOnDiyRoute() || urlHasSb)) {
        reportProgress(isOnDiyRoute() ? 'กำลังโหลดหน้าสเปค DIY...' : `กำลังโหลด ${cleanSb}...`);
        const redirectStart = Date.now();
        const waitMs = isOnDiyRoute() ? 8000 : 4500;
        const redirectReady = await waitForElement(() => {
          if (isLoginPage()) return 'LOGIN_REQUIRED';
          if (isAlreadyLoadedOnPage()) return true;
          // กรณีหน้า /admin/spec-builder-diy ไม่แสดงเลข SB ใน body แต่โหลดแถวสินค้าขึ้นมาครบแล้วหลังผ่านไป 1.5 วิ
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
      // 1) รอและกดปุ่ม "ประวัติ" มุมขวาบนของ จัดสเปคคอมพิวเตอร์ V2 (ตรวจหน้าล็อกอินให้ไว)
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

      reportProgress('กดประวัติ...');
      triggerRealClick(historyBtn);

      // 2) รอ modal "ประวัติการจัดสเปค (Build History)" เปิดขึ้น (ต้องมีช่องค้นหาเลขที่สเปค ไม่ใช่แค่แถบ header ที่มีช่อง Page)
      const isRealSbSearchInput = (inp) => {
        if (!isTextSearchInput(inp)) return false;
        const ph = (inp.getAttribute?.('placeholder') || '').trim();
        if (/เลขที่สเปค|โทเค็น|ค้นหา|รหัส|sb|search/i.test(ph)) return true;
        // กันช่อง pagination "Page [ 1 ]" ในแถบ header ด้านบน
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
        // Fallback: ต้องมีทั้งช่อง input ที่กว้าง (>=120px และไม่ใช่ Page) และปุ่ม "ค้นหา"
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
        // Fallback: หา heading แล้วปีนขึ้นไปหากล่องที่เล็กที่สุดที่ผ่านเงื่อนไข modal เต็ม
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

      // 3) วางเลข SB ในช่องค้นหา (ข้ามช่อง Page ในแถบ header ด้านบน)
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

      reportProgress(`ค้นหา ${cleanSb}...`);
      setReactInputValue(searchInput, cleanSb);
      await delay(150);

      // 4) กดปุ่ม "ค้นหา"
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

      // รอเล็กน้อยให้สถานะ loading ทำงานก่อนเช็กไม่พบข้อมูล
      await delay(200);

      // 5) รอผลลัพธ์แถวที่ตรงกับ cleanSb และกดปุ่ม "โหลด" (กันไม่ให้ไปจับ toggle "โหลดสลับสาขาตามบิลเดิม")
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

      reportProgress('กดโหลด...');
      triggerRealClick(loadBtn);

      // 6) รอจนสเปคโหลดเสร็จ (modal ปิด และแสดงเลข SB พร้อมหัวข้อ "ปรับแต่งและอัปเกรดชิ้นส่วน")
      reportProgress('กำลังอ่านสเปค...');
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
      } else {
        reportProgress('กำลังอ่านสเปค...');
      }

      // รอให้ Admeta โหลดรายการอัปเกรด/อุปกรณ์เสริมครบและ DOM นิ่ง (ไม่เปลี่ยนติดต่อกัน 3 รอบ)
      const readNetTotalText = () => {
        const bt = getElText(document.body);
        const m = bt.match(/ยอดสุทธิชำระ\s*฿?\s*[\d,]+(?:\.\d{1,2})?/);
        return m ? m[0].replace(/\s+/g, '') : '';
      };

      let lastSig = '';
      let stableCount = 0;
      let extracted = { specMode: isDiySpecPage() ? 'diy' : 'preset', upgrades: [], totalDelta: 0 };
      const stabilizeStart = Date.now();
      while (Date.now() - stabilizeStart < 5000) {
        await delay(250);
        extracted = extractUpgradesFromAdmetaPage();
        const changeBtnCount = Array.from(document.querySelectorAll('button')).filter(isChangeButton).length;
        const sig = JSON.stringify({
          specMode: extracted.specMode,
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
      console.info('[OneClick Admeta]', { sbCode: cleanSb, specMode, presetCode, totalDelta, upgrades, stockAlerts });
      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          await chrome.storage.local.set({
            lastAdmetaDebug: {
              sbCode: cleanSb,
              specMode,
              presetCode: presetCode || '',
              at: Date.now(),
              changeBtnCount: Array.from(document.querySelectorAll('button')).filter(isChangeButton).length,
              totalDelta,
              count: upgrades.length,
              stockAlerts,
              upgrades: upgrades.map(u => ({
                category: u.category,
                isAdditional: Boolean(u.isAdditional),
                name: u.name,
                quantity: u.quantity,
                priceDelta: u.priceDelta
              }))
            }
          });
        }
      } catch (_) {}
      await report({ ok: true, specMode, presetCode: presetCode || '', upgrades, totalDelta, stockAlerts });
    } catch (err) {
      console.error('[OneClick Admeta] error:', err);
      await report({ ok: false, error: `เกิดข้อผิดพลาดที่ Admeta: ${err?.message || 'unknown'}` });
    }
  }

  async function runAdmetaPresetStockJob(job) {
    const cleanPreset = String(job?.presetCode || '').trim().toUpperCase();
    const admetaJobId = job?.admetaJobId || '';
    const orderId = job?.orderId || '';
    const oneClickJobId = job?.oneClickJobId || null;

    const reportProgress = (step) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({
            type: 'OC_ADMETA_PROGRESS',
            admetaJobId,
            orderId,
            oneClickJobId,
            step
          }).catch(() => {});
        }
      } catch (_) {}
    };

    const isOpenOnly = job?.mode === 'preset-open';
    const reportDone = async (stockAlerts = []) => {
      if (isOpenOnly) {
        try {
          if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
            await chrome.runtime.sendMessage({
              type: 'OC_ADMETA_RESULT',
              admetaJobId,
              sbCode: '',
              orderId: '',
              oneClickJobId: null,
              ok: false,
              mode: 'preset-open',
              specMode: 'preset',
              presetCode: cleanPreset,
              upgrades: [],
              totalDelta: 0,
              stockAlerts: []
            });
          }
        } catch (_) {}
        return;
      }
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          await chrome.runtime.sendMessage({
            type: 'OC_ADMETA_RESULT',
            admetaJobId,
            sbCode: '',
            orderId,
            oneClickJobId,
            ok: true,
            mode: 'preset-stock',
            specMode: 'preset',
            presetCode: cleanPreset,
            upgrades: [],
            totalDelta: 0,
            stockAlerts
          });
        }
      } catch (_) {}
    };

    try {
      if (!cleanPreset) {
        await reportDone([]);
        return;
      }

      // รอให้หน้า Admeta โหลดเสร็จ
      await waitForElement(() => {
        if (isLoginPage()) return true;
        const t = getElText(document.body);
        return t.includes('จัดสเปกคอมพิวเตอร์') || t.includes('ค้นหาและเลือกสเปกคอมพิวเตอร์ตั้งต้น') || document.querySelectorAll('input').length > 0;
      }, 10000, 200);

      if (isLoginPage()) {
        await reportDone([]);
        return;
      }

      // ถ้ามีสเปกเดิมค้างอยู่และมีปุ่ม "เลือกสเปกใหม่" ให้กดเปิดช่องค้นหาก่อน
      const reselectBtn = Array.from(document.querySelectorAll('button')).find(b => {
        if (!isElementVisible(b)) return false;
        const t = getElText(b);
        return t.includes('เลือกสเปกใหม่') || t.includes('เลือกสเปคใหม่');
      });
      if (reselectBtn) {
        triggerRealClick(reselectBtn);
        await delay(300);
      }

      reportProgress(`กำลังค้นหาโปร ${cleanPreset} บน Admeta...`);

      // หาช่องค้นหาใน Section 1 ("ค้นหาและเลือกสเปกคอมพิวเตอร์ตั้งต้น")
      const findPresetSearchInput = () => {
        const sec1 = findSectionContainer('ค้นหาและเลือกสเปกคอมพิวเตอร์ตั้งต้น');
        const roots = [sec1, document.body].filter(Boolean);
        for (const root of roots) {
          const inputs = Array.from(root.querySelectorAll('input')).filter(inp => {
            if (!isTextSearchInput(inp)) return false;
            const ph = String(inp.placeholder || '').toLowerCase();
            if (ph.includes('รหัส ปณ') || ph.includes('ตำบล') || ph.includes('คุณสมชาย') || ph.includes('08x')) return false;
            const r = typeof inp.getBoundingClientRect === 'function' ? inp.getBoundingClientRect() : { top: 0 };
            return r.top < 520;
          });
          if (inputs.length > 0) {
            const preferred = inputs.find(i => /สเปก|สเปค|โปร|ค้นหา|search|code|preset/i.test(i.placeholder || ''));
            return preferred || inputs[0];
          }
        }
        return null;
      };

      const searchInput = await waitForElement(findPresetSearchInput, 6000, 200);
      if (!searchInput) {
        await reportDone([]);
        return;
      }

      searchInput.focus();
      setReactInputValue(searchInput, cleanPreset);
      await delay(300);

      // หาตัวเลือกโปรคอมเซตที่ตรงกับรหัสเซตแล้วคลิก
      const presetRe = new RegExp(`\\b${escapeRegex(cleanPreset)}\\b`, 'i');
      const matchedOption = await waitForElement(() => {
        const els = Array.from(document.querySelectorAll('button, li, [role="option"], div')).filter(el => {
          if (el === searchInput || el.contains?.(searchInput) || !isElementVisible(el)) return false;
          if (isNonVisibleCodeTag(el)) return false;
          const t = getElText(el);
          if (!t || t.length > 260 || !presetRe.test(t)) return false;
          if (t.includes('ค้นหาและเลือกสเปกคอมพิวเตอร์ตั้งต้น') || t.includes('ปรับแต่งและอัปเกรดชิ้นส่วน')) return false;
          const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { width: 0, height: 0 };
          return r.width >= 120 && r.height >= 24 && r.height <= 140;
        });
        if (els.length === 0) return null;
        // เลือก element ที่เล็กที่สุด (leaf/card ของรายการนั้น)
        els.sort((a, b) => getElText(a).length - getElText(b).length);
        return els[0];
      }, 6000, 200);

      if (!matchedOption) {
        await reportDone([]);
        return;
      }

      triggerRealClick(matchedOption);
      if (isOpenOnly) {
        await reportDone([]);
        return;
      }
      reportProgress(`กำลังสแกนสต็อก ${cleanPreset} บน Admeta...`);

      // รอให้ Section 2 โหลดแถวชิ้นส่วนตั้งต้นครบและนิ่ง
      await waitForElement(() => {
        const changeBtns = Array.from(document.querySelectorAll('button')).filter(isChangeButton);
        return changeBtns.length >= 3;
      }, 7000, 200);

      let lastCount = -1;
      let stable = 0;
      let extracted = { stockAlerts: [] };
      const stabStart = Date.now();
      while (Date.now() - stabStart < 2500) {
        await delay(250);
        extracted = extractUpgradesFromAdmetaPage();
        const cnt = Array.from(document.querySelectorAll('button')).filter(isChangeButton).length;
        if (cnt === lastCount && cnt >= 3) {
          stable += 1;
          if (stable >= 2) break;
        } else {
          lastCount = cnt;
          stable = 1;
        }
      }

      const stockAlerts = Array.isArray(extracted.stockAlerts) ? extracted.stockAlerts : [];
      console.info('[OneClick Admeta Preset Stock]', { presetCode: cleanPreset, stockAlerts });
      await reportDone(stockAlerts);
    } catch (err) {
      console.warn('[OneClick Admeta Preset Stock] skipped due to error:', err);
      await reportDone([]);
    }
  }

  let hasStartedAdmetaJob = false;

  async function init() {
    if (hasStartedAdmetaJob) return;
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    // Retry กรณี content script รันก่อน persistAdmetaPending เสร็จหรือ SW กำลังตื่น
    for (let attempt = 0; attempt < 5; attempt++) {
      if (hasStartedAdmetaJob) return;
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'OC_GET_ADMETA_JOB' });
        if (resp && resp.job) {
          if ((resp.job.mode === 'preset-stock' || resp.job.mode === 'preset-open') && resp.job.presetCode) {
            hasStartedAdmetaJob = true;
            await runAdmetaPresetStockJob(resp.job);
            return;
          }
          if (resp.job.sbCode) {
            hasStartedAdmetaJob = true;
            await runAdmetaSbJob(resp.job);
            return;
          }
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

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      extractUpgradesFromAdmetaPage,
      isDiySpecPage,
      mapCategoryToIuSlot,
      isLoginPage,
      isLoadButton,
      isElementVisible,
      parsePriceDeltaFromRow
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
