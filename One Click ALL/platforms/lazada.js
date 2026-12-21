// ==================== Lazada Seller Extractor ====================
(function (global) {
  'use strict';

  const OC = global.OneClickOrder;
  if (!OC) return;

  let lastOrderKey = '';

  function getCurrentOrderKey() {
    return `${window.location.pathname || ''}${window.location.search || ''}`;
  }

  function isLazadaOrderDetailPage() {
    return (window.location.href || '').includes('sellercenter.lazada.co.th/apps/order/detail');
  }

  function extractLazadaOrderId() {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const fromUrl = urlParams.get('tradeOrderId');
      if (fromUrl && fromUrl.trim()) return fromUrl.trim();
    } catch (_) {}

    const pageText = document.body?.innerText || '';
    const match = pageText.match(/(?:หมายเลขคำสั่งซื้อ|Order\s*(?:Number|ID))\s*[:：]?\s*([0-9]{10,20})/i);
    return match ? match[1].trim() : '';
  }

  function extractLazadaBuyerName() {
    const isBuyerLabel = (t) => t === 'ชื่อผู้ซื้อ' || t.toLowerCase() === 'buyer name';
    const labelEls = Array.from(document.querySelectorAll('label, div, span, p, a')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!isBuyerLabel(txt)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasSameChild = Array.from(el.children || []).some(ch => {
        const ct = (ch.innerText || '').trim();
        return isBuyerLabel(ct) && ch.getBoundingClientRect().height > 0;
      });
      return !hasSameChild;
    });

    for (const el of labelEls) {
      if (el.nextElementSibling && !OC.isOwnHelperElement(el.nextElementSibling)) {
        const nextTxt = (el.nextElementSibling.innerText || '').trim();
        const firstLine = nextTxt.split('\n').map(s => s.trim()).filter(s => s && !isBuyerLabel(s))[0];
        if (firstLine && firstLine.length < 60) return firstLine;
      }

      let cur = el.parentElement;
      for (let depth = 0; depth < 3 && cur && cur !== document.body; depth++) {
        const lines = (cur.innerText || '')
          .split('\n')
          .map(s => s.trim())
          .filter(s => s && !isBuyerLabel(s));
        if (lines.length > 0 && lines[0].length < 60) {
          return lines[0];
        }
        if (cur.nextElementSibling && !OC.isOwnHelperElement(cur.nextElementSibling)) {
          const sibLine = (cur.nextElementSibling.innerText || '')
            .split('\n')
            .map(s => s.trim())
            .filter(s => s && !isBuyerLabel(s))[0];
          if (sibLine && sibLine.length < 60) return sibLine;
        }
        cur = cur.parentElement;
      }
    }
    return '';
  }

  function getComsetItemElements() {
    if (typeof OC.findComsetItemElements === 'function') {
      return OC.findComsetItemElements();
    }
    return Array.from(document.querySelectorAll('div, span, a, td, p')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 400 || !OC.isComsetItemText(txt)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const parentHasCode = Boolean(OC.parseComsetCodeFromText(txt));
      const hasBetterChild = Array.from(el.children || []).some(ch => {
        const chTxt = (ch.innerText || '').trim();
        if (!chTxt || !OC.isComsetItemText(chTxt)) return false;
        const cr = ch.getBoundingClientRect();
        if (cr.width <= 0 || cr.height <= 0) return false;
        return !parentHasCode || Boolean(OC.parseComsetCodeFromText(chTxt));
      });
      return !hasBetterChild;
    });
  }

  function extractCodeWithParentFallback(el) {
    const txt = (el.innerText || '').trim();
    let code = OC.parseComsetCodeFromText(txt);
    if (!code && el.parentElement && !OC.isOwnHelperElement(el.parentElement)) {
      const parentTxt = (el.parentElement.innerText || '').trim();
      if (parentTxt && parentTxt.length <= 400) {
        code = OC.parseComsetCodeFromText(parentTxt);
      }
    }
    return code || '';
  }

  function extractLazadaSetNames() {
    const comsetEls = getComsetItemElements();
    const codes = [];
    const seen = new Set();

    const addCode = (code) => {
      if (!code) return;
      const key = code.toUpperCase();
      if (!seen.has(key)) {
        seen.add(key);
        codes.push(code);
      }
    };

    for (const el of comsetEls) {
      const txt = el.innerText || '';
      if (/iHAVECPU/i.test(txt)) {
        addCode(extractCodeWithParentFallback(el));
      }
    }

    for (const el of comsetEls) {
      addCode(extractCodeWithParentFallback(el));
    }

    // LAZADA-* fallback จำกัดเฉพาะภายในรายการสินค้าที่เป็นคอมประกอบเท่านั้น
    for (const el of comsetEls) {
      const texts = [(el.innerText || '').trim()];
      if (el.parentElement && !OC.isOwnHelperElement(el.parentElement)) {
        const pTxt = (el.parentElement.innerText || '').trim();
        if (pTxt && pTxt.length <= 400) texts.push(pTxt);
      }
      for (const t of texts) {
        const laMatches = t.match(/\bLAZADA-[A-Z0-9-]+\b/gi);
        if (laMatches) {
          for (const m of laMatches) addCode(m.toUpperCase().trim());
        }
      }
    }

    return {
      setName: codes[0] || '',
      extraComsetCodes: codes.slice(1)
    };
  }

  function formatLazadaPrice(rawStr) {
    if (!rawStr) return '';
    const m = String(rawStr).match(/\d[\d,]*(?:\.\d{1,2})?/);
    if (!m) return '';
    return m[0].replace(/\.00$/, '').trim();
  }

  function parsePriceNumber(rawStr) {
    const formatted = formatLazadaPrice(rawStr);
    if (!formatted) return NaN;
    return parseFloat(formatted.replace(/,/g, ''));
  }

  function formatAmountNumber(num) {
    if (!Number.isFinite(num) || num <= 0) return '';
    const rounded = Math.round(num * 100) / 100;
    const isInt = Math.abs(rounded - Math.round(rounded)) < 1e-9;
    return rounded.toLocaleString('en-US', {
      minimumFractionDigits: isInt ? 0 : 2,
      maximumFractionDigits: isInt ? 0 : 2
    });
  }

  function findVisualColumnIndex(table, headerMatcher) {
    const headerRows = Array.from(table.querySelectorAll('thead tr'));
    const rowsToScan = headerRows.length > 0 ? headerRows : Array.from(table.querySelectorAll('tr')).slice(0, 2);
    for (const tr of rowsToScan) {
      const cells = Array.from(tr.children).filter(c => c.tagName === 'TH' || c.tagName === 'TD');
      let visualCol = 0;
      for (const cell of cells) {
        const span = Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10) || 1);
        if (headerMatcher((cell.innerText || '').trim())) {
          return visualCol;
        }
        visualCol += span;
      }
    }
    return -1;
  }

  function getRowCellAtVisualCol(row, targetVisualCol) {
    const cells = Array.from(row.children).filter(c => c.tagName === 'TD' || c.tagName === 'TH');
    let visualCol = 0;
    for (const cell of cells) {
      const span = Math.max(1, parseInt(cell.getAttribute('colspan') || '1', 10) || 1);
      if (targetVisualCol >= visualCol && targetVisualCol < visualCol + span) {
        return cell;
      }
      visualCol += span;
    }
    return null;
  }

  function hasOverlappingRow(seenRows, candidate) {
    for (const row of seenRows) {
      if (row === candidate || row.contains(candidate) || candidate.contains(row)) {
        return true;
      }
    }
    return false;
  }

  function isVerticallyAligned(rectA, rectB, pad = 24) {
    return rectB.bottom >= rectA.top - pad && rectB.top <= rectA.bottom + pad;
  }

  function parseQtyText(raw) {
    const m = String(raw || '').trim().match(/^[x×]?\s*(\d{1,2})$/i);
    if (!m) return NaN;
    return parseInt(m[1], 10);
  }

  function isQtyHeaderText(t) {
    const low = t.toLowerCase();
    return t === 'จำนวน' || low === 'qty' || low === 'quantity';
  }

  function isRetailPriceHeaderText(t) {
    const low = t.toLowerCase();
    return t === 'ราคาขายปลีก' || low === 'retail price';
  }

  function findVisibleHeaderElements(matcher) {
    return Array.from(document.querySelectorAll('th, td, div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!matcher(txt)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasNestedHeader = Array.from(el.children || []).some(ch => {
        const ct = (ch.innerText || '').trim();
        return matcher(ct) && ch.getBoundingClientRect().height > 0;
      });
      return !hasNestedHeader;
    });
  }

  function findItemRowContainer(itemEl, stopContainingEl) {
    const tr = itemEl.closest('tr');
    if (tr && (!stopContainingEl || !tr.contains(stopContainingEl))) {
      const trRect = tr.getBoundingClientRect();
      if (trRect.height >= 28 && trRect.height <= 450) return tr;
    }
    let cur = itemEl.parentElement;
    while (cur && cur !== document.body) {
      if (stopContainingEl && cur.contains(stopContainingEl)) break;
      const r = cur.getBoundingClientRect();
      if (r.width > 300 && r.height >= 35 && r.height <= 450) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return itemEl.parentElement;
  }

  function findCommonRowAncestor(elA, elB, stopContainingEl) {
    if (!elA || !elB) return null;
    let cur = elA.parentElement;
    while (cur && cur !== document.body) {
      if (stopContainingEl && cur.contains(stopContainingEl)) break;
      if (cur.contains(elB)) {
        const r = cur.getBoundingClientRect();
        if (r.height >= 28 && r.height <= 450) return cur;
        break;
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function findAlignedQtyForItem(itemEl, itemRect, rowEl, qtyHeader, priceHeader) {
    if (!qtyHeader) return 1;
    const hRect = qtyHeader.getBoundingClientRect();
    const colCenterX = (hRect.left + hRect.right) / 2;
    const colTolerance = Math.max(hRect.width * 0.85, 55);
    const itemCenterY = (itemRect.top + itemRect.bottom) / 2;

    let cur = rowEl || itemEl?.parentElement;
    while (cur && cur !== document.body) {
      if (cur.contains(qtyHeader) || (priceHeader && cur.contains(priceHeader))) break;
      const r = cur.getBoundingClientRect();
      if (r.height > 450) break;

      if (r.width > 300 && r.height >= 28) {
        const cells = Array.from(cur.querySelectorAll('div, span, td, p')).filter(el => {
          if (OC.isOwnHelperElement(el) || el.children.length > 0) return false;
          const t = (el.innerText || '').trim();
          if (!/^[x×]?\s*\d{1,2}$/i.test(t)) return false;
          const er = el.getBoundingClientRect();
          if (er.width <= 0 || er.height <= 0) return false;
          const cx = (er.left + er.right) / 2;
          return Math.abs(cx - colCenterX) <= colTolerance && isVerticallyAligned(itemRect, er, 24);
        });

        if (cells.length > 0) {
          cells.sort((a, b) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            const dxA = Math.abs((ra.left + ra.right) / 2 - colCenterX);
            const dxB = Math.abs((rb.left + rb.right) / 2 - colCenterX);
            if (Math.abs(dxA - dxB) > 10) return dxA - dxB;
            return Math.abs((ra.top + ra.bottom) / 2 - itemCenterY) - Math.abs((rb.top + rb.bottom) / 2 - itemCenterY);
          });
          const n = parseQtyText(cells[0].innerText);
          if (Number.isFinite(n) && n >= 1 && n <= 99) return n;
        }
      }
      cur = cur.parentElement;
    }

    return 1;
  }

  function extractLazadaRetailPrice() {
    const headerEls = findVisibleHeaderElements(isRetailPriceHeaderText);
    const qtyHeaders = findVisibleHeaderElements(isQtyHeaderText);
    const comsetEls = getComsetItemElements();

    // 1) โครงสร้าง <table> เดียวกัน: ดึงและรวมราคาเฉพาะแถวคอมประกอบก่อนเสมอ (รองรับ colspan)
    let firstNonComsetTablePrice = '';
    for (const header of headerEls) {
      const table = header.closest('table');
      if (!table) continue;
      const priceColIdx = findVisualColumnIndex(table, isRetailPriceHeaderText);
      if (priceColIdx < 0) continue;
      const qtyColIdx = findVisualColumnIndex(table, isQtyHeaderText);
      const rows = Array.from(table.querySelectorAll('tbody tr'));
      if (rows.length === 0) continue;

      const comsetRows = rows.filter(row => OC.isComsetItemText(row.innerText || ''));
      if (comsetRows.length > 0) {
        let total = 0;
        let matchedCount = 0;
        let singleFormatted = '';
        let totalQty = 0;

        for (const row of comsetRows) {
          const priceTd = getRowCellAtVisualCol(row, priceColIdx);
          if (!priceTd) continue;
          const unitNum = parsePriceNumber(priceTd.innerText);
          if (!Number.isFinite(unitNum) || unitNum <= 0) continue;
          let qty = 1;
          if (qtyColIdx >= 0) {
            const qtyTd = getRowCellAtVisualCol(row, qtyColIdx);
            const n = parseQtyText(qtyTd?.innerText || '');
            if (Number.isFinite(n) && n >= 1 && n <= 99) qty = n;
          }
          total += unitNum * qty;
          totalQty += qty;
          matchedCount += 1;
          singleFormatted = formatLazadaPrice(priceTd.innerText);
        }

        if (matchedCount === 1 && totalQty === 1 && singleFormatted) {
          return singleFormatted;
        }
        if (matchedCount > 0 && total > 0) {
          return formatAmountNumber(total);
        }
      } else if (!firstNonComsetTablePrice) {
        const firstTd = getRowCellAtVisualCol(rows[0], priceColIdx);
        const formatted = formatLazadaPrice(firstTd?.innerText || '');
        if (formatted) firstNonComsetTablePrice = formatted;
      }
    }

    // 2) โครงสร้าง split table / div / flex grid: จับคู่ราคาในคอลัมน์ "ราคาขายปลีก" เฉพาะแถวคอมประกอบก่อน
    for (const header of headerEls) {
      const hRect = header.getBoundingClientRect();
      const hCenterX = (hRect.left + hRect.right) / 2;
      const colTolerance = Math.max(hRect.width * 0.75, 65);

      const priceCandidates = Array.from(document.querySelectorAll('div, span, p, td, strong')).filter(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const txt = (el.innerText || '').trim();
        if (!txt || txt.length > 30) return false;
        if (!/^[฿B]?\s*\d[\d,]*(?:\.\d{1,2})?$/.test(txt)) return false;
        const intDigits = txt.replace(/\.\d{1,2}$/, '').replace(/\D/g, '');
        const hasCurrency = /^[฿B]/.test(txt);
        if (!hasCurrency && intDigits.length < 3) return false;
        if (intDigits.length < 1) return false;

        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.height > 80) return false;
        const isBelowHeader = r.top >= hRect.bottom - 5 && r.top - hRect.bottom < 1200;
        const isAlignedCol = Math.abs((r.left + r.right) / 2 - hCenterX) <= colTolerance;
        if (!isBelowHeader || !isAlignedCol) return false;

        const hasPriceChild = Array.from(el.children || []).some(ch => {
          const ct = (ch.innerText || '').trim();
          return /[฿B]?\s*\d[\d,]*(?:\.\d{1,2})?/.test(ct) && ch.getBoundingClientRect().height > 0;
        });
        return !hasPriceChild;
      });

      if (priceCandidates.length === 0) continue;

      if (comsetEls.length > 0) {
        const seenRows = new Set();
        const usedPriceEls = new Set();
        const matchingQtyHeader = qtyHeaders.find(qh => Math.abs(qh.getBoundingClientRect().top - hRect.top) < 40) || qtyHeaders[0] || null;
        let total = 0;
        let matchedCount = 0;
        let totalQty = 0;
        let singleFormatted = '';

        for (const itemEl of comsetEls) {
          const itemRect = itemEl.getBoundingClientRect();
          const rowEl = findItemRowContainer(itemEl, header);
          if (rowEl && hasOverlappingRow(seenRows, rowEl)) continue;

          const itemCenterY = (itemRect.top + itemRect.bottom) / 2;
          const rowCandidates = priceCandidates.filter(p => {
            if (usedPriceEls.has(p)) return false;
            const pr = p.getBoundingClientRect();
            return (rowEl && rowEl.contains(p)) || isVerticallyAligned(itemRect, pr, 24);
          });

          if (rowCandidates.length === 0) continue;

          rowCandidates.sort((a, b) => {
            const ra = a.getBoundingClientRect();
            const rb = b.getBoundingClientRect();
            const dyA = Math.abs((ra.top + ra.bottom) / 2 - itemCenterY);
            const dyB = Math.abs((rb.top + rb.bottom) / 2 - itemCenterY);
            if (Math.abs(dyA - dyB) > 15) return dyA - dyB;
            return Math.abs((ra.left + ra.right) / 2 - hCenterX) - Math.abs((rb.left + rb.right) / 2 - hCenterX);
          });

          const bestPriceEl = rowCandidates[0];
          const unitNum = parsePriceNumber(bestPriceEl.innerText);
          if (!Number.isFinite(unitNum) || unitNum <= 0) continue;

          const fullRowEl = findCommonRowAncestor(itemEl, bestPriceEl, header) || rowEl;
          if (fullRowEl) seenRows.add(fullRowEl);
          usedPriceEls.add(bestPriceEl);
          const qty = findAlignedQtyForItem(itemEl, itemRect, fullRowEl, matchingQtyHeader, header);
          total += unitNum * qty;
          totalQty += qty;
          matchedCount += 1;
          singleFormatted = formatLazadaPrice(bestPriceEl.innerText);
        }

        if (matchedCount === 1 && totalQty === 1 && singleFormatted) {
          return singleFormatted;
        }
        if (matchedCount > 0 && total > 0) {
          return formatAmountNumber(total);
        }
      } else {
        // กรณีออเดอร์มีเฉพาะสินค้าแยกชิ้น (ไม่มีคอมประกอบ)
        priceCandidates.sort((a, b) => {
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          if (Math.abs(ra.top - rb.top) > 10) return ra.top - rb.top;
          return Math.abs((ra.left + ra.right) / 2 - hCenterX) - Math.abs((rb.left + rb.right) / 2 - hCenterX);
        });
        const formatted = formatLazadaPrice(priceCandidates[0].innerText);
        if (formatted) return formatted;
      }
    }

    if (firstNonComsetTablePrice) return firstNonComsetTablePrice;

    // 3) Fallback ข้อความโดยบังคับสัญลักษณ์สกุลเงิน [฿B] เพื่อไม่ให้จับตัวเลขสุ่มหรือเครื่องหมายจุลภาค
    for (const header of headerEls) {
      let cur = header.parentElement;
      for (let depth = 0; depth < 4 && cur && cur !== document.body; depth++) {
        const match = (cur.innerText || '').match(/ราคาขายปลีก[\s\S]{0,180}?[฿B]\s*(\d[\d,]*(?:\.\d{1,2})?)/);
        if (match && match[1]) {
          const formatted = formatLazadaPrice(match[1]);
          if (formatted) return formatted;
        }
        cur = cur.parentElement;
      }
    }

    const pageText = document.body?.innerText || '';
    const fallback = pageText.match(/ราคาขายปลีก[\s\S]{0,180}?[฿B]\s*(\d[\d,]*(?:\.\d{1,2})?)/);
    if (fallback && fallback[1]) {
      return formatLazadaPrice(fallback[1]);
    }

    return '';
  }

  // นับจำนวนเฉพาะแถวสินค้าที่เป็นคอมประกอบ / comset เท่านั้น (ไม่นับสินค้าอื่นในออเดอร์เดียวกัน)
  function extractLazadaQuantity() {
    const qtyHeaders = findVisibleHeaderElements(isQtyHeaderText);

    // 1) กรณีโครงสร้าง <table> เดียวกัน (รองรับ colspan)
    for (const header of qtyHeaders) {
      const table = header.closest('table');
      if (!table) continue;
      const colIdx = findVisualColumnIndex(table, isQtyHeaderText);
      if (colIdx >= 0) {
        const rows = Array.from(table.querySelectorAll('tbody tr'));
        let sum = 0;
        let foundComsetRow = false;
        for (const row of rows) {
          if (!OC.isComsetItemText(row.innerText || '')) continue;
          foundComsetRow = true;
          const cell = getRowCellAtVisualCol(row, colIdx);
          const n = parseQtyText(cell?.innerText || '');
          if (Number.isFinite(n) && n >= 1 && n <= 99) sum += n;
        }
        if (foundComsetRow) return sum || 1;
      }
    }

    const comsetEls = getComsetItemElements();

    // 2) กรณี split table หรือ div / flex grid ที่มีคอลัมน์จำนวน
    for (const header of qtyHeaders) {
      const hRect = header.getBoundingClientRect();
      const colCenterX = (hRect.left + hRect.right) / 2;
      const colTolerance = Math.max(hRect.width * 0.85, 55);
      const seenRows = new Set();
      let sum = 0;
      let foundComsetRow = false;

      for (const itemEl of comsetEls) {
        const itemRect = itemEl.getBoundingClientRect();
        const itemCenterY = (itemRect.top + itemRect.bottom) / 2;
        let rowEl = itemEl.parentElement;

        while (rowEl && rowEl !== document.body) {
          if (rowEl.contains(header)) break;
          const r = rowEl.getBoundingClientRect();
          if (r.width > 300 && r.height >= 28 && r.height <= 450) {
            const alignedQtyCells = Array.from(rowEl.querySelectorAll('div, span, td, p')).filter(el => {
              if (OC.isOwnHelperElement(el) || el.children.length > 0) return false;
              const t = (el.innerText || '').trim();
              if (!/^[x×]?\s*\d{1,2}$/i.test(t)) return false;
              const er = el.getBoundingClientRect();
              if (er.width <= 0 || er.height <= 0) return false;
              const cx = (er.left + er.right) / 2;
              return Math.abs(cx - colCenterX) <= colTolerance && isVerticallyAligned(itemRect, er, 24);
            });

            if (alignedQtyCells.length > 0) {
              alignedQtyCells.sort((a, b) => {
                const ra = a.getBoundingClientRect();
                const rb = b.getBoundingClientRect();
                const dxA = Math.abs((ra.left + ra.right) / 2 - colCenterX);
                const dxB = Math.abs((rb.left + rb.right) / 2 - colCenterX);
                if (Math.abs(dxA - dxB) > 10) return dxA - dxB;
                return Math.abs((ra.top + ra.bottom) / 2 - itemCenterY) - Math.abs((rb.top + rb.bottom) / 2 - itemCenterY);
              });

              if (!hasOverlappingRow(seenRows, rowEl)) {
                seenRows.add(rowEl);
                foundComsetRow = true;
                const n = parseQtyText(alignedQtyCells[0].innerText);
                if (Number.isFinite(n) && n >= 1 && n <= 99) sum += n;
              }
              break;
            }
          }
          rowEl = rowEl.parentElement;
        }
      }

      if (foundComsetRow) return sum || 1;
    }

    // 3) กรณี Lazada แยก 1 แถวต่อ 1 ชิ้น (ไม่มีคอลัมน์จำนวน): นับจำนวนแถวคอมประกอบที่ไม่ซ้อนทับกันในแนวตั้ง
    if (comsetEls.length > 1) {
      const seenRows = new Set();
      const rowRects = [];
      for (const itemEl of comsetEls) {
        const rowEl = findItemRowContainer(itemEl, null);
        if (!rowEl || hasOverlappingRow(seenRows, rowEl)) continue;
        const rr = rowEl.getBoundingClientRect();
        if (rr.width <= 300 || rr.height < 30) continue;
        const overlapsVertically = rowRects.some(prev => rr.top < prev.bottom - 8 && rr.bottom > prev.top + 8);
        if (!overlapsVertically) {
          seenRows.add(rowEl);
          rowRects.push(rr);
        }
      }
      if (rowRects.length > 1) return rowRects.length;
    }

    return 1;
  }

  let jobFallbackSbCode = '';
  let jobFallbackSellerNote = '';
  const reportLazadaErrorOnce = OC.createOneClickErrorReporter();
  const fetchAdmetaBeforeSend = OC.createAdmetaBeforeSend({ reportError: reportLazadaErrorOnce });
  const runPendingLazadaJob = OC.createPendingOneClickRunner({
    reportError: reportLazadaErrorOnce,
    onJobLoaded: (job) => {
      jobFallbackSbCode = String(job?.fallbackSbCode || '').trim().toUpperCase();
      jobFallbackSellerNote = String(job?.fallbackSellerNote || '').trim();
    }
  });

  function isLazadaOrderListPage() {
    const href = window.location.href || '';
    return href.includes('sellercenter.lazada.co.th/apps/order') && !isLazadaOrderDetailPage();
  }

  function extractLazadaSbCode() {
    const found = OC.extractSbCodeFromPage([
      'หมายเหตุของผู้ขาย',
      'หมายเหตุผู้ขาย',
      'หมายเหตุการสั่งซื้อ',
      'Seller Note',
      'Order Note'
    ]);
    return found || jobFallbackSbCode || '';
  }

  function extractLazadaSellerNote() {
    const found = OC.extractSellerNoteFromHeadings([
      'หมายเหตุของผู้ขาย',
      'หมายเหตุผู้ขาย',
      'หมายเหตุจากผู้ขาย',
      'หมายเหตุการสั่งซื้อ',
      'Seller Note',
      'Order Note'
    ]);
    return found || jobFallbackSellerNote || '';
  }

  function findLazadaOrderListRows() {
    const rows = [];
    const seenOrderIds = new Set();
    const orderIdRe = /(?:หมายเลขคำสั่งซื้อ|Order\s*(?:Number|ID))\s*[:：]?\s*([0-9]{10,20})/i;

    const labelEls = Array.from(document.querySelectorAll('div, span, p, a, td')).filter(el => {
      if (OC.isOwnHelperElement(el) || el.closest('button')) return false;
      const t = (el.innerText || '').trim();
      if (!t || t.length > 90 || !orderIdRe.test(t)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasNested = Array.from(el.children || []).some(
        ch => orderIdRe.test((ch.innerText || '').trim()) && ch.getBoundingClientRect().height > 0
      );
      return !hasNested;
    });

    for (const lbl of labelEls) {
      const m = (lbl.innerText || '').trim().match(orderIdRe);
      if (!m) continue;
      const orderId = m[1].trim();
      if (seenOrderIds.has(orderId)) continue;

      let cardEl = lbl.parentElement;
      let matchedCard = null;
      for (let depth = 0; depth < 12 && cardEl && cardEl !== document.body; depth++) {
        const r = cardEl.getBoundingClientRect();
        if (r.width > 500 && r.height >= 90 && r.height <= 1600) {
          const allMatches = ((cardEl.innerText || '').match(/(?:หมายเลขคำสั่งซื้อ|Order\s*(?:Number|ID))\s*[:：]?\s*[0-9]{10,20}/gi) || []);
          const uniqueIds = new Set(allMatches.map(s => s.replace(/\D/g, '')));
          if (uniqueIds.size === 1) {
            matchedCard = cardEl;
          } else if (uniqueIds.size > 1) {
            break;
          }
        }
        cardEl = cardEl.parentElement;
      }

      if (!matchedCard) continue;
      const cardText = matchedCard.innerText || '';
      if (!OC.isComsetItemText(cardText)) continue;

      seenOrderIds.add(orderId);
      const sbMatch = cardText.match(/\b(SB-\d{4}-\d{4,6})\b/i);
      const sellerNoteMatch = cardText.match(/(?:หมายเหตุ(?:จาก|ของ)?ผู้ขาย|หมายเหตุการสั่งซื้อ|Seller\s*Note|Order\s*Note)\s*[:：]\s*([^\n]+)/i);
      const rowSellerNote = sellerNoteMatch ? OC.cleanSellerNoteText(sellerNoteMatch[1]) : '';

      // วางปุ่มไว้ข้างซ้ายของกล่อง "หมายเลขคำสั่งซื้อ" (บริเวณพื้นที่ว่างกลางแถบหัวการ์ด) เพื่อไม่ให้ดันเวลาตกบรรทัดและโดนตัดขอบบน
      let anchorEl = lbl;
      let headerBox = lbl.parentElement;
      for (let d = 0; d < 3 && headerBox && headerBox !== matchedCard; d++) {
        const hr = headerBox.getBoundingClientRect();
        if (hr.height > 0 && hr.height <= 60 && hr.width < matchedCard.getBoundingClientRect().width * 0.75) {
          anchorEl = headerBox;
          headerBox = headerBox.parentElement;
        } else {
          break;
        }
      }

      rows.push({
        orderId,
        cardEl: matchedCard,
        anchorEl,
        sbCode: sbMatch ? sbMatch[1].toUpperCase() : '',
        sellerNote: rowSellerNote,
        insertAfter: false
      });
    }

    return rows;
  }

  function buildLazadaOrderUrl(cardEl, orderId) {
    if (cardEl) {
      const link = cardEl.querySelector('a[href*="/apps/order/detail"], a[href*="tradeOrderId="]');
      if (link) {
        const href = link.href || link.getAttribute('href') || '';
        if (href) return href.startsWith('http') ? href : new URL(href, window.location.origin).href;
      }
    }
    if (orderId) {
      return `${window.location.origin}/apps/order/detail?tradeOrderId=${encodeURIComponent(orderId)}`;
    }
    return '';
  }

  const lazadaInlineManager = OC.createInlineOneClickManager({
    accentColor: '#0f146d',
    findOrderRows: findLazadaOrderListRows,
    buildOrderUrl: buildLazadaOrderUrl
  });

  function extractLazadaTaxInvoice() {
    return OC.extractTaxInvoiceFromHeadings([
      'ใบกำกับภาษี',
      'ข้อมูลใบกำกับภาษี',
      'รายละเอียดใบกำกับภาษี',
      'ที่อยู่ในการออกใบกำกับภาษี',
      'Tax Invoice',
      'Invoice Info',
      'Billing Information'
    ]);
  }

  function manageLazadaCopyButton() {
    if (!document.body) return;

    if (isLazadaOrderListPage()) {
      lazadaInlineManager.syncButtons();
    }

    const existingBox = document.getElementById('lazada-helper-box');

    if (!isLazadaOrderDetailPage()) {
      lastOrderKey = '';
      if (existingBox) OC.removeHelperBox(existingBox);
      return;
    }

    const currentKey = getCurrentOrderKey();
    if (existingBox) {
      if (lastOrderKey && lastOrderKey !== currentKey) {
        OC.removeHelperBox(existingBox);
      } else {
        lastOrderKey = currentKey;
        return;
      }
    }

    lastOrderKey = currentKey;
    const helperBox = OC.createSellerHelperBox({
      boxId: 'lazada-helper-box',
      buttonId: 'btn-copy-lazada-all',
      statusId: 'lazada-helper-status',
      storageKey: 'collapse_lazada_copy',
      channel: 'Lazada',
      accentColor: '#0f146d',
      beforeSend: fetchAdmetaBeforeSend,
      extractOrder: () => {
        const { setName, extraComsetCodes } = extractLazadaSetNames();
        return {
          orderId: extractLazadaOrderId(),
          buyerId: extractLazadaBuyerName(),
          setName,
          extraComsetCodes,
          income: extractLazadaRetailPrice(),
          sbCode: extractLazadaSbCode(),
          sellerNote: extractLazadaSellerNote(),
          quantity: extractLazadaQuantity(),
          taxInvoice: extractLazadaTaxInvoice()
        };
      }
    });

    runPendingLazadaJob(helperBox, () => {
      const oid = extractLazadaOrderId();
      const price = extractLazadaRetailPrice();
      const hasItem = getComsetItemElements().length > 0;
      return Boolean(oid && (price || hasItem));
    }, 900);
  }

  setInterval(manageLazadaCopyButton, 1000);
  manageLazadaCopyButton();
})(window);
