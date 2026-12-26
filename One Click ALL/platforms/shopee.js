// ==================== Shopee Seller Extractor ====================
(function (global) {
  'use strict';

  const OC = global.OneClickOrder;
  if (!OC) return;

  const ADMETA_WAIT_TIMEOUT_MS = 45000;
  const WORKING_STATE_STALE_MS = 95000;

  let lastOrderKey = '';
  let autoRunStartedForJobId = null;
  let cachedJobStates = {};
  const reportedErrorJobIds = new Set();

  async function reportOneClickErrorOnce(oneClickJobId, orderId, message) {
    if (!oneClickJobId) return;
    if (reportedErrorJobIds.has(oneClickJobId)) return;
    reportedErrorJobIds.add(oneClickJobId);
    if (reportedErrorJobIds.size > 50) {
      const first = reportedErrorJobIds.values().next().value;
      reportedErrorJobIds.delete(first);
    }
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    const cleanMsg = String(message || 'ส่งข้อมูลไม่สำเร็จ').replace(/^❌\s*/, '').trim() || 'ส่งข้อมูลไม่สำเร็จ';
    try {
      await chrome.runtime.sendMessage({
        type: 'OC_ONE_CLICK_ERROR',
        oneClickJobId,
        orderId: orderId || '',
        message: cleanMsg
      });
    } catch (_) {}
  }

  function getCurrentOrderKey() {
    return `${window.location.pathname || ''}${window.location.search || ''}`;
  }

  function isShopeeOrderDetailPage() {
    const pathname = window.location.pathname || '';
    return /\/portal\/sale\/order\/\d+/.test(pathname);
  }

  function isShopeeOrderListPage() {
    const pathname = window.location.pathname || '';
    return /\/portal\/sale\/order\/?$/.test(pathname);
  }

  function extractShopeeOrderId() {
    const pageText = document.body?.innerText || '';
    const match = pageText.match(/(?:หมายเลขคำสั่งซื้อ|Order\s*ID)[\s:：]+([A-Z0-9]{10,16})/i);
    if (match) return match[1].trim().toUpperCase();
    const fallback = pageText.match(/\b[0-9]{6}(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8}\b/);
    return fallback ? fallback[0] : '';
  }

  function extractShopeeBuyerId() {
    const chatBtns = Array.from(document.querySelectorAll('button, a, span, div')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (txt !== 'แชทเลย' && txt.toLowerCase() !== 'chat now') return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasSameChild = Array.from(el.children || []).some(ch => {
        const ct = (ch.innerText || '').trim();
        return (ct === 'แชทเลย' || ct.toLowerCase() === 'chat now') && ch.getBoundingClientRect().height > 0;
      });
      return !hasSameChild;
    });

    const noiseSet = new Set([
      'ติดตาม',
      'แชทเลย',
      'chat now',
      'follow',
      'ผู้ซื้อ',
      'buyer',
      'ดูประวัติการซื้อ',
      'ประวัติการซื้อ'
    ]);

    let multiLineFallback = '';

    for (const chatBtn of chatBtns) {
      let card = chatBtn.parentElement;
      for (let i = 0; i < 5 && card && card !== document.body; i++) {
        const rawText = card.innerText || '';
        if (rawText.includes('หมายเลขคำสั่งซื้อ')) break;
        const lines = rawText
          .split('\n')
          .map(s => s.trim())
          .filter(s => s && !noiseSet.has(s.toLowerCase()) && !/^\d(?:\.\d)?$/.test(s));
        if (lines.length === 1 && lines[0].length < 40) {
          return lines[0];
        }
        if (!multiLineFallback && lines.length >= 2 && lines.length <= 4 && lines[0].length < 40 && !/[:：]/.test(lines[0])) {
          multiLineFallback = lines[0];
        }
        card = card.parentElement;
      }
    }
    return multiLineFallback;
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

  function extractShopeeSetNames() {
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

    return {
      setName: codes[0] || '',
      extraComsetCodes: codes.slice(1)
    };
  }

  // ตรวจว่าออเดอร์ Shopee นี้มี "สินค้าอื่นที่ไม่ใช่คอมเซ็ต" รวมอยู่ในออเดอร์เดียวกันด้วยหรือไม่ (เช่น ลูกค้ากดซื้อแรม/จอเพิ่มในออเดอร์เดียวกัน -> ยอดรายรับรวมค่าของเพิ่มแล้ว ไม่ต้องบวก totalDelta จาก Admeta ซ้ำ)
  function hasShopeeExtraPaidItems() {
    const isSummaryRow = (txt) =>
      /(?:รวมค่าสินค้า|รายรับค่าสินค้า|ค่าจัดส่งทั้งหมด|ค่าธรรมเนียม|รายรับจากคำสั่งซื้อ|Order\s*Income|Merchandise\s*Subtotal)/i.test(txt);

    const tables = Array.from(document.querySelectorAll('table')).filter(t => !OC.isOwnHelperElement(t));
    for (const table of tables) {
      const headerTxt = (table.querySelector('thead')?.innerText || table.rows?.[0]?.innerText || '').trim();
      if (!/(?:สินค้าทั้งหมด|ราคาต่อชิ้น|ราคาขายสุทธิ|Product|Unit\s*Price)/i.test(headerTxt)) continue;
      const rows = Array.from(table.querySelectorAll('tbody tr'));
      let hasComsetRow = false;
      let hasNonComsetPaidRow = false;
      for (const row of rows) {
        const r = row.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const txt = (row.innerText || '').trim();
        if (!txt || isSummaryRow(txt)) continue;
        const looksLikeItemRow = /(?:เลข\s*SKU|SKU\s*:|ตัวเลือกสินค้า|Variation|\b\d{1,3}(?:,\d{3})+\b)/i.test(txt);
        if (!looksLikeItemRow) continue;
        if (OC.isComsetItemText(txt)) {
          hasComsetRow = true;
        } else {
          hasNonComsetPaidRow = true;
        }
      }
      if (hasComsetRow && hasNonComsetPaidRow) return true;
    }

    // Fallback กรณีหน้า Shopee ใช้โครงสร้าง div แทน table: นับแถวที่มี "เลข SKU:"
    const skuEls = Array.from(document.querySelectorAll('div, span, p, td')).filter(el => {
      if (OC.isOwnHelperElement(el) || el.children.length > 1) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const t = (el.innerText || '').trim();
      return /^(?:เลข\s*SKU|SKU)\s*[:：]\s*\S+/i.test(t) && t.length <= 80;
    });
    if (skuEls.length >= 2) {
      let hasComsetCard = false;
      let hasNonComsetCard = false;
      for (const el of skuEls) {
        let box = el.parentElement;
        for (let d = 0; d < 5 && box && box !== document.body; d++) {
          const br = box.getBoundingClientRect();
          if (br.height >= 40 && br.height <= 220 && br.width >= 200) {
            const bt = (box.innerText || '').trim();
            if (bt.length >= 20 && !isSummaryRow(bt)) {
              if (OC.isComsetItemText(bt)) hasComsetCard = true;
              else hasNonComsetCard = true;
              break;
            }
          }
          box = box.parentElement;
        }
      }
      if (hasComsetCard && hasNonComsetCard) return true;
    }

    return false;
  }

  function extractShopeeIncome() {
    const pageText = document.body?.innerText || '';
    const netMatch = pageText.match(/ยอดเงินสุทธิ[\s\S]{0,80}?[฿B]\s*(\d[\d,]*(?:\.\d{1,2})?)/i);
    if (netMatch) return netMatch[1].replace(/\.00$/, '').trim();
    const match = pageText.match(/(?:รายรับจากคำสั่งซื้อ|Order\s*Income)[\s\S]{0,120}?[฿B]\s*(\d[\d,]*(?:\.\d{1,2})?)/i);
    return match ? match[1].replace(/\.00$/, '').trim() : '';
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

  // นับจำนวนเฉพาะรายการที่เป็น "คอมประกอบ / comset" เท่านั้น (ไม่นับสินค้าแยกชิ้นอื่นในออเดอร์เดียวกัน เช่น แรม/จอ)
  function extractShopeeQuantity() {
    const isQtyHeaderText = (t) => {
      const low = t.toLowerCase();
      return t === 'จำนวน' || low === 'quantity' || low === 'qty';
    };

    const qtyHeaders = Array.from(document.querySelectorAll('th, td, div, span')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!isQtyHeaderText(txt)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasSameChild = Array.from(el.children || []).some(ch => {
        const ct = (ch.innerText || '').trim();
        return isQtyHeaderText(ct) && ch.getBoundingClientRect().height > 0;
      });
      return !hasSameChild;
    });

    // 1) กรณีโครงสร้างเป็น <table> (รองรับ colspan)
    for (const header of qtyHeaders) {
      const table = header.closest('table');
      if (!table) continue;
      const colIdx = findVisualColumnIndex(table, isQtyHeaderText);
      if (colIdx >= 0) {
        const rows = Array.from(table.querySelectorAll('tbody tr'));
        let comsetQtySum = 0;
        let foundComsetRow = false;
        for (const row of rows) {
          if (!OC.isComsetItemText(row.innerText || '')) continue;
          foundComsetRow = true;
          const cell = getRowCellAtVisualCol(row, colIdx);
          const cellText = (cell?.innerText || '').trim();
          const n = parseQtyText(cellText);
          if (Number.isFinite(n) && n >= 1 && n <= 99) comsetQtySum += n;
        }
        if (foundComsetRow) return comsetQtySum || 1;
      }
    }

    // 2) กรณีโครงสร้างเป็น div / flex grid (หน้า Shopee Seller รุ่นใหม่)
    if (qtyHeaders.length > 0) {
      const comsetEls = getComsetItemElements();

      for (const header of qtyHeaders) {
        const hRect = header.getBoundingClientRect();
        const colCenterX = (hRect.left + hRect.right) / 2;
        const colTolerance = Math.max(hRect.width * 0.85, 55);

        const seenRows = new Set();
        let comsetQtySum = 0;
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
                  const dyA = Math.abs((ra.top + ra.bottom) / 2 - itemCenterY);
                  const dyB = Math.abs((rb.top + rb.bottom) / 2 - itemCenterY);
                  return dyA - dyB;
                });

                if (!hasOverlappingRow(seenRows, rowEl)) {
                  seenRows.add(rowEl);
                  foundComsetRow = true;
                  const n = parseQtyText(alignedQtyCells[0].innerText);
                  if (Number.isFinite(n) && n >= 1 && n <= 99) comsetQtySum += n;
                }
                break;
              }
            }
            rowEl = rowEl.parentElement;
          }
        }

        if (foundComsetRow) return comsetQtySum || 1;
      }
    }

    return 1;
  }

  function extractShopeeTaxInvoice() {
    return OC.extractTaxInvoiceFromHeadings(['ใบกำกับภาษี', 'ข้อมูลใบกำกับภาษี', 'รายละเอียดใบกำกับภาษี', 'Tax Invoice']);
  }

  function extractShopeeSellerNote() {
    // 1) อ่านตรงจาก <textarea> ในกล่อง "เพิ่มบันทึก" ฝั่งขวาบนก่อน (Shopee เก็บข้อความใน value ของ textarea)
    const rightTextareas = Array.from(document.querySelectorAll('textarea')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= window.innerWidth * 0.45 && r.top < 550;
    });
    for (const ta of rightTextareas) {
      const rawVal = String(ta.value || '').trim();
      if (rawVal) {
        return OC.cleanSellerNoteText(rawVal);
      }
    }

    // 2) Fallback เฉพาะ Shopee: กล่องโน้ตผู้ขายฝั่งขวาบนที่มีคำว่า "อัปเดทล่าสุด" / "อัปเดตล่าสุด"
    const updateCandidates = Array.from(document.querySelectorAll('div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const t = (el.innerText || '').trim();
      if (!t || t.length > 80 || !/(?:อัปเด[ตท]ล่าสุด|updated\s*(?:at|on)?)/i.test(t)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= window.innerWidth * 0.45 && r.top < 520;
    });

    const stopRe = /หมายเลขคำสั่งซื้อ|รายละเอียดการชำระเงิน|ที่อยู่ในการจัดส่ง|ข้อมูลการขนส่ง|ประวัติการซื้อสินค้า|คำสั่งซื้อใหม่/i;
    for (const upEl of updateCandidates) {
      let cur = upEl.parentElement;
      for (let d = 0; d < 4 && cur && cur !== document.body; d++) {
        const raw = cur.innerText || '';
        if (stopRe.test(raw)) break;
        const cr = cur.getBoundingClientRect();
        if (cr.height > 320 || cr.left < window.innerWidth * 0.40) break;

        const ta = cur.querySelector('textarea');
        if (ta && !OC.isOwnHelperElement(ta) && String(ta.value || '').trim()) {
          return OC.cleanSellerNoteText(ta.value);
        }

        const cleaned = OC.cleanSellerNoteText(raw);
        if (cleaned) return cleaned;
        cur = cur.parentElement;
      }
    }

    // 3) Fallback มาตรฐานจากหัวข้อ
    return OC.extractSellerNoteFromHeadings([
      'เพิ่มบันทึก',
      'หมายเหตุของผู้ขาย',
      'หมายเหตุผู้ขาย',
      'หมายเหตุจากผู้ขาย',
      'โน้ตของฉัน',
      'โน้ต',
      'เพิ่มหมายเหตุ',
      'Seller Note',
      'My Note',
      'Note'
    ]);
  }

  function extractShopeeSbCode() {
    const sbRegex = /\b(SB-\d{4}-\d{4,6})\b/i;

    // 1) ค้นหาจากกล่องโน้ตผู้ขายฝั่งขวาบนก่อน (มักมีคำว่า "อัปเดตล่าสุด")
    const noteCandidates = Array.from(document.querySelectorAll('div, span, p, textarea')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.value || el.innerText || '').trim();
      if (!txt || txt.length > 300 || !sbRegex.test(txt)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= window.innerWidth * 0.45 && r.top < 450;
    });
    for (const el of noteCandidates) {
      const m = (el.value || el.innerText || '').match(sbRegex);
      if (m) return m[1].toUpperCase();
    }

    // 2) Fallback: ค้นหาจากทั้งหน้า (ยกเว้นกล่อง helper ของ Extension เอง)
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.parentElement && OC.isOwnHelperElement(node.parentElement)) continue;
      const m = (node.textContent || '').match(sbRegex);
      if (m) return m[1].toUpperCase();
    }
    return '';
  }

  function formatThaiAmount(num) {
    if (!Number.isFinite(num)) return '';
    const rounded = Math.round(num * 100) / 100;
    const isInt = Math.abs(rounded - Math.round(rounded)) < 0.001;
    return rounded.toLocaleString('en-US', {
      minimumFractionDigits: isInt ? 0 : 2,
      maximumFractionDigits: 2
    });
  }

  function waitForAdmetaResult(admetaJobId, sbCode, oneClickJobId, orderId, extraOpts = {}) {
    const mode = extraOpts.mode || 'sb';
    const presetCode = extraOpts.presetCode || '';
    const isPresetStock = mode === 'preset-stock';
    const waitMs = isPresetStock ? 22000 : ADMETA_WAIT_TIMEOUT_MS;
    return new Promise((resolve) => {
      let settled = false;
      let timeoutId = null;

      const finish = (payload) => {
        if (settled) return;
        settled = true;
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        try {
          if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
            chrome.storage.onChanged.removeListener(onStorageChanged);
          }
        } catch (_) {}
        resolve(payload);
      };

      const onStorageChanged = (changes, areaName) => {
        if (areaName !== 'local') return;
        const map = changes.admetaResults?.newValue;
        if (map && typeof map === 'object' && Object.prototype.hasOwnProperty.call(map, admetaJobId)) {
          const entry = map[admetaJobId];
          if (entry && typeof entry === 'object') {
            finish(entry);
          }
        }
      };

      const checkStoredResultOnce = async () => {
        if (settled) return false;
        try {
          if (typeof chrome !== 'undefined' && chrome.storage?.local) {
            const data = await chrome.storage.local.get('admetaResults');
            const entry = data?.admetaResults?.[admetaJobId];
            if (entry && typeof entry === 'object') {
              finish(entry);
              return true;
            }
          }
        } catch (_) {}
        return false;
      };

      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
          chrome.storage.onChanged.addListener(onStorageChanged);
        }
      } catch (_) {}

      timeoutId = setTimeout(() => {
        finish(isPresetStock
          ? { ok: true, mode: 'preset-stock', stockAlerts: [] }
          : { ok: false, error: `โหลด ${sbCode} บน Admeta ไม่ทัน (38 วิ)` });
      }, waitMs);

      Promise.resolve()
        .then(() => chrome.runtime.sendMessage({
          type: 'OC_FETCH_ADMETA_SB',
          admetaJobId,
          sbCode: sbCode || '',
          presetCode,
          mode,
          oneClickJobId: oneClickJobId || null,
          orderId: orderId || ''
        }))
        .then(async (resp) => {
          if (settled) return;
          if (resp && typeof resp === 'object' && Object.prototype.hasOwnProperty.call(resp, 'ok')) {
            finish(resp);
            return;
          }
          // กรณี MV3 Service Worker ปิดพอร์ตระหว่างรอ (sendMessage คืน undefined) ให้เช็ก storage และรอต่อจนครบ 38 วิ
          await checkStoredResultOnce();
        })
        .catch(async (err) => {
          if (settled) return;
          if (typeof OC.isContextInvalidatedError === 'function' && OC.isContextInvalidatedError(err)) {
            finish({ ok: false, error: 'กรุณารีเฟรชหน้า (F5) หลังโหลด Extension ใหม่' });
            return;
          }
          // กรณี SW หลับ/รีสตาร์ทระหว่างดึง Admeta ให้รอผลจาก chrome.storage.local.admetaResults ต่อจนครบ timeout
          await checkStoredResultOnce();
        });
    });
  }

  async function fetchAdmetaUpgradesBeforeSend(orderPayload, setStatus, { oneClickJobId } = {}) {
    if (!orderPayload.sbCode) {
      const presetCode = String(orderPayload.setName || '').trim();
      if (!presetCode || typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        return { ok: true };
      }
      let shouldCheckStock = true;
      try {
        const stData = await chrome.storage.local.get('ocSettings');
        if (stData?.ocSettings?.checkPresetStockWithoutSb === false) {
          shouldCheckStock = false;
        }
      } catch (_) {}
      if (!shouldCheckStock) return { ok: true };

      const admetaJobId = `adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (typeof setStatus === 'function') {
        setStatus(`⏳ กำลังเช็กสต็อก ${presetCode} บน Admeta...`, '#0277bd');
      }
      const stockRes = await waitForAdmetaResult(
        admetaJobId,
        '',
        oneClickJobId,
        orderPayload.orderId || '',
        { mode: 'preset-stock', presetCode }
      );
      if (stockRes && Array.isArray(stockRes.stockAlerts) && stockRes.stockAlerts.length > 0) {
        orderPayload.admetaStockAlerts = stockRes.stockAlerts;
      }
      return { ok: true };
    }
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      const errMsg = 'ไม่สามารถติดต่อ Background Service ได้';
      await reportOneClickErrorOnce(oneClickJobId, orderPayload.orderId || '', errMsg);
      return { ok: false, error: errMsg };
    }

    const sbCode = orderPayload.sbCode;
    const admetaJobId = `adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (typeof setStatus === 'function') {
      setStatus(`⏳ กำลังดึงสเปค ${sbCode} จาก Admeta...`, '#0277bd');
    }

    const res = await waitForAdmetaResult(admetaJobId, sbCode, oneClickJobId, orderPayload.orderId || '');

    if (!res || !res.ok) {
      const errMsg = res?.error || `ไม่พบสเปค ${sbCode} บน Admeta`;
      await reportOneClickErrorOnce(oneClickJobId, orderPayload.orderId || '', errMsg);
      return { ok: false, error: errMsg };
    }

    const specMode = res.specMode === 'diy' ? 'diy' : 'preset';
    const upgrades = Array.isArray(res.upgrades) ? res.upgrades : [];
    const hadOrderSetName = Boolean(orderPayload.setName && String(orderPayload.setName).trim());
    const presetCodeFromAdmeta = String(res.presetCode || '').trim();
    if (!hadOrderSetName && presetCodeFromAdmeta && specMode !== 'diy') {
      orderPayload.setName = presetCodeFromAdmeta;
    }

    // แยกอัตโนมัติ:
    // - ถ้าใน Shopee มีเฉพาะคอมเซ็ต (1 รายการ) และไม่ใช่โหมด DIY -> บวก totalDelta จาก SB ให้ (ลูกค้าโอนค่าอัปเกรด/ซื้อเพิ่มแยก)
    // - ถ้าใน Shopee มีสินค้าอื่นจ่ายรวมมาในออเดอร์เดียวกันแล้ว (hasExtraPaidItems = true) -> ไม่บวกซ้ำ ใช้ยอดเงินสุทธิ Shopee ตรงๆ
    const hasExtraPaidItems = Boolean(orderPayload.hasExtraPaidItems);
    const shouldAddDelta = specMode !== 'diy' && hadOrderSetName && !hasExtraPaidItems;
    const totalDelta = shouldAddDelta ? (Number(res.totalDelta) || 0) : 0;
    orderPayload.specMode = specMode;
    orderPayload.upgrades = upgrades;
    orderPayload.admetaStockAlerts = Array.isArray(res.stockAlerts) ? res.stockAlerts : [];
    orderPayload.upgradeTotalDelta = totalDelta;
    orderPayload.baseIncome = orderPayload.income;

    if (shouldAddDelta && orderPayload.income && totalDelta !== 0) {
      const baseNum = parseFloat(String(orderPayload.income).replace(/[^\d.-]/g, ''));
      if (Number.isFinite(baseNum)) {
        orderPayload.income = formatThaiAmount(baseNum + totalDelta);
      }
    }

    return { ok: true };
  }

  function setBtnRenderIfChanged(btn, key, text, bg, opacity, disabled, title) {
    if (btn.dataset.ocRenderKey === key) return;
    btn.dataset.ocRenderKey = key;
    btn.innerText = text;
    btn.style.background = bg;
    btn.style.opacity = opacity;
    btn.disabled = disabled;
    btn.title = title;
  }

  function applyInlineButtonState(btn, state) {
    if (!btn) return;
    if (!state || !state.status) {
      delete btn.dataset.ocWorkingSince;
      const title = 'เปิดออเดอร์ ดึงข้อมูล/สเปค SB (ถ้ามี) และวางลง IU System อัตโนมัติ';
      setBtnRenderIfChanged(btn, 'idle', '⚡ One Click', '#ee4d2d', '1', false, title);
      return;
    }

    const warningsText = Array.isArray(state.warnings) && state.warnings.length > 0
      ? `คำเตือน: ${state.warnings.join(', ')}`
      : '';

    if (state.status === 'working') {
      const updatedAt = Number(state.updatedAt) || 0;
      if (Date.now() - updatedAt > WORKING_STATE_STALE_MS) {
        delete btn.dataset.ocWorkingSince;
        const title = `${state.message || 'ทำงานค้างเกินกำหนด'} (คลิกเพื่อลองใหม่)`;
        setBtnRenderIfChanged(btn, `timeout|${updatedAt}`, '❌ หมดเวลา (คลิกลองใหม่)', '#d32f2f', '1', false, title);
        return;
      }
      btn.dataset.ocWorkingSince = String(updatedAt);
      const text = `⏳ ${state.message || 'กำลังทำงาน...'}`;
      const title = state.message || 'กำลังทำงาน...';
      setBtnRenderIfChanged(btn, `working|${text}`, text, '#0277bd', '0.85', true, title);
    } else if (state.status === 'done') {
      delete btn.dataset.ocWorkingSince;
      const text = state.message || '✅ เสร็จแล้ว';
      const title = 'ส่งข้อมูลลง IU System เสร็จแล้ว (คลิกซ้ำเพื่อส่งใหม่)';
      setBtnRenderIfChanged(btn, `done|${text}`, text, '#00897b', '1', false, title);
    } else if (state.status === 'warning') {
      delete btn.dataset.ocWorkingSince;
      const text = state.message || '⚠️ เสร็จ (เช็กข้อมูล)';
      const title = warningsText || 'กรอกเสร็จแล้วแต่มีรายการที่ต้องตรวจสอบ';
      setBtnRenderIfChanged(btn, `warning|${text}|${title}`, text, '#e65100', '1', false, title);
    } else if (state.status === 'error') {
      delete btn.dataset.ocWorkingSince;
      const text = state.message || '❌ ผิดพลาด';
      const title = `${state.message || 'เกิดข้อผิดพลาด'} (คลิกเพื่อลองใหม่)`;
      setBtnRenderIfChanged(btn, `error|${text}`, text, '#d32f2f', '1', false, title);
    }
  }

  function refreshAllInlineButtonsFromStates() {
    const btns = document.querySelectorAll('button[data-oc-inline-order-id]');
    for (const btn of btns) {
      const oid = btn.getAttribute('data-oc-inline-order-id');
      if (oid && cachedJobStates[oid]) {
        applyInlineButtonState(btn, cachedJobStates[oid]);
      } else if (btn.disabled && btn.dataset.ocWorkingSince) {
        const since = Number(btn.dataset.ocWorkingSince) || 0;
        if (Date.now() - since > WORKING_STATE_STALE_MS) {
          applyInlineButtonState(btn, { status: 'working', message: btn.title || 'กำลังทำงาน...', updatedAt: since });
        }
      }
    }
  }

  function resolveOrderUrlViaBridge(cardEl, orderId) {
    if (!cardEl || !orderId) return Promise.resolve('');
    return new Promise((resolve) => {
      const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const markerAttr = `data-oc-resolve-${requestId.replace(/[^a-z0-9]/gi, '').toLowerCase()}`;
      cardEl.setAttribute(markerAttr, '1');

      let done = false;
      let timeoutId = null;
      const finish = (url) => {
        if (done) return;
        done = true;
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        window.removeEventListener('message', onMessage);
        try { cardEl.removeAttribute(markerAttr); } catch (_) {}
        resolve(url || '');
      };

      const onMessage = (event) => {
        if (event.source !== window || !event.data || event.data.source !== 'oc-shopee-main') return;
        if (event.data.requestId === requestId) {
          finish(event.data.url || '');
        }
      };

      window.addEventListener('message', onMessage);
      window.postMessage({
        source: 'oc-shopee-iso',
        requestId,
        orderId,
        markerAttr
      }, '*');

      timeoutId = setTimeout(() => finish(''), 1000);
    });
  }

  async function findOrderDetailUrlInCard(cardEl, orderId) {
    if (!cardEl) return '';
    const links = Array.from(cardEl.querySelectorAll('a[href*="/portal/sale/order/"]'));
    for (const a of links) {
      const href = a.href || a.getAttribute('href') || '';
      if (/\/portal\/sale\/order\/\d+/.test(href)) {
        return href.startsWith('http') ? href : new URL(href, window.location.origin).href;
      }
    }
    const anyEl = cardEl.querySelector('[data-href*="/portal/sale/order/"]');
    if (anyEl) {
      const href = anyEl.getAttribute('data-href') || '';
      if (/\/portal\/sale\/order\/\d+/.test(href)) {
        return href.startsWith('http') ? href : new URL(href, window.location.origin).href;
      }
    }
    const htmlMatch = (cardEl.innerHTML || '').match(/\/portal\/sale\/order\/(\d{10,22})/);
    if (htmlMatch) {
      return `${window.location.origin}/portal/sale/order/${htmlMatch[1]}`;
    }

    // Shopee Seller Center ใช้ Vue/React click handler (ไม่มี <a href>) -> อ่าน numeric order_id ผ่าน MAIN-world bridge
    return resolveOrderUrlViaBridge(cardEl, orderId);
  }

  function manageShopeeOrderListButtons() {
    if (!isShopeeOrderListPage()) return;

    const orderLabelRegex = /(?:หมายเลขคำสั่งซื้อ|Order\s*ID)\s*[:：]?\s*([A-Z0-9]{10,16})/i;
    const candidates = Array.from(document.querySelectorAll('div, span, p, a')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 60 || !orderLabelRegex.test(txt)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasSameChild = Array.from(el.children || []).some(
        ch => !OC.isOwnHelperElement(ch) && orderLabelRegex.test((ch.innerText || '').trim()) && ch.getBoundingClientRect().height > 0
      );
      return !hasSameChild;
    });

    for (const labelEl of candidates) {
      const match = (labelEl.innerText || '').trim().match(orderLabelRegex);
      if (!match) continue;
      const orderId = match[1].trim().toUpperCase();

      // ข้ามถ้ามีปุ่มอยู่แล้วสำหรับออเดอร์นี้
      const parent = labelEl.parentElement;
      if (!parent) continue;
      if (parent.querySelector(`button[data-oc-inline-order-id="${orderId}"]`)) continue;

      // หาการ์ดเต็มของออเดอร์เดียว (ปีนขึ้นจนก่อนเจอหลายออเดอร์ เพื่อไม่ให้หยุดแค่แถบหัวที่มีรูปโปรไฟล์)
      let probeEl = parent;
      let cardEl = null;
      let fallbackSingleEl = null;
      for (let depth = 0; depth < 12 && probeEl && probeEl !== document.body; depth++) {
        const tag = (probeEl.tagName || '').toUpperCase();
        if (tag === 'MAIN' || tag === 'TABLE' || tag === 'TBODY') break;
        const cardText = probeEl.innerText || '';
        const orderMatches = cardText.match(/หมายเลขคำสั่งซื้อ|Order\s*ID/gi) || [];
        if (orderMatches.length > 1) {
          break;
        }
        const r = probeEl.getBoundingClientRect();
        if (r.height > 2500) break;
        if (orderMatches.length === 1) {
          fallbackSingleEl = probeEl;
          if (
            r.height >= 90 &&
            r.width >= 400 &&
            (probeEl.querySelector('img') || probeEl.querySelector('a[href*="/portal/sale/order/"]') || OC.isComsetItemText(cardText))
          ) {
            cardEl = probeEl;
          }
        }
        probeEl = probeEl.parentElement;
      }
      if (!cardEl) cardEl = fallbackSingleEl;

      if (!cardEl || cardEl === document.body) continue;
      // แสดงปุ่มเฉพาะแถวที่เป็นคอมประกอบ (comset / คอมประกอบตามสั่ง)
      if (!OC.isComsetItemText(cardEl.innerText || '')) continue;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.oneClickHelper = '1';
      btn.setAttribute('data-oc-inline-order-id', orderId);
      btn.style.cssText = `
        background: #ee4d2d;
        color: #ffffff;
        border: none;
        padding: 4px 12px;
        border-radius: 14px;
        font-family: sans-serif;
        font-size: 12px;
        font-weight: 700;
        line-height: 1.3;
        cursor: pointer;
        margin-right: 10px;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
        vertical-align: middle;
        box-shadow: 0 2px 6px rgba(238, 77, 45, 0.25);
        transition: opacity 0.15s ease, transform 0.1s ease;
      `;

      applyInlineButtonState(btn, cachedJobStates[orderId] || null);

      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.disabled) return;
        if (typeof OC.unlockNotificationAudio === 'function') OC.unlockNotificationAudio();

        const setLocalState = (nextState) => {
          const stamped = { ...nextState, updatedAt: Date.now() };
          cachedJobStates[orderId] = stamped;
          applyInlineButtonState(btn, stamped);
        };

        const targetCard = cardEl.isConnected ? cardEl : (btn.parentElement || cardEl);
        const orderUrl = await findOrderDetailUrlInCard(targetCard, orderId);
        if (!orderUrl) {
          setLocalState({ status: 'error', message: '❌ ไม่พบลิงก์ออเดอร์' });
          return;
        }

        setLocalState({ status: 'working', message: 'กำลังเปิดออเดอร์...' });

        try {
          const resp = await chrome.runtime.sendMessage({
            type: 'OC_START_SHOPEE_ONE_CLICK',
            orderId,
            orderUrl
          });
          if (!resp || !resp.ok) {
            setLocalState({ status: 'error', message: `❌ ${resp?.error || 'เปิดไม่สำเร็จ'}` });
          }
        } catch (err) {
          setLocalState({
            status: 'error',
            message: OC.isContextInvalidatedError(err) ? '❌ กด F5 รีเฟรชหน้า' : '❌ ส่งคำสั่งไม่สำเร็จ'
          });
        }
      });

      // แทรกปุ่มไว้หน้าคำว่า "หมายเลขคำสั่งซื้อ" และจัดระยะเพื่อไม่ให้ข้อความเลขคำสั่งซื้อโดนตัดขอบขวา
      const insertParent = labelEl.parentElement;
      if (insertParent) {
        const cs = window.getComputedStyle(insertParent);
        insertParent.style.overflow = 'visible';
        if (insertParent.parentElement) {
          insertParent.parentElement.style.overflow = 'visible';
        }
        if (cs.display.includes('flex')) {
          if (insertParent.getBoundingClientRect().width > 400 && insertParent.children.length >= 2) {
            btn.style.marginLeft = 'auto';
          }
          btn.style.flexShrink = '0';
          labelEl.style.flexShrink = '0';
          labelEl.style.whiteSpace = 'nowrap';
        } else {
          insertParent.style.whiteSpace = 'nowrap';
          insertParent.style.maxWidth = 'none';
        }
        insertParent.insertBefore(btn, labelEl);
      }
    }
  }

  async function maybeRunPendingOneClickJob(helperBox) {
    if (!helperBox || typeof helperBox._triggerAutoCopy !== 'function') return;
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;

    let job = null;
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'OC_GET_MY_JOB' });
      job = resp?.job || null;
    } catch (_) {
      return;
    }

    if (!job || !job.oneClickJobId) return;
    if (autoRunStartedForJobId === job.oneClickJobId) return;
    autoRunStartedForJobId = job.oneClickJobId;

    // รอให้ข้อมูลหลักบนหน้าคำสั่งซื้อโหลดครบ (สูงสุด 15 วิ)
    const startedAt = Date.now();
    while (Date.now() - startedAt < 15000) {
      const oid = extractShopeeOrderId();
      const inc = extractShopeeIncome();
      const hasItem = getComsetItemElements().length > 0;
      if (oid && (inc || hasItem)) break;
      await new Promise(resolve => setTimeout(resolve, 300));
    }

    // รอเพิ่มอีกเล็กน้อยให้กล่องโน้ตผู้ขาย (เลข SB) และใบกำกับภาษีโหลดเสร็จ
    await new Promise(resolve => setTimeout(resolve, 900));

    let result = null;
    try {
      result = await helperBox._triggerAutoCopy({
        skipConfirm: true,
        skipClipboard: true,
        oneClickJobId: job.oneClickJobId
      });
    } catch (err) {
      await reportOneClickErrorOnce(job.oneClickJobId, job.orderId || '', err?.message || 'ส่งข้อมูลไม่สำเร็จ');
      return;
    }

    if (!result || !result.ok) {
      await reportOneClickErrorOnce(
        job.oneClickJobId,
        result?.orderId || job.orderId || '',
        result?.error || 'ส่งข้อมูลไม่สำเร็จ'
      );
    }
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get('oneClickJobStates').then((data) => {
        if (data?.oneClickJobStates && typeof data.oneClickJobStates === 'object') {
          cachedJobStates = data.oneClickJobStates;
          refreshAllInlineButtonsFromStates();
        }
      }).catch(() => {});

      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (changes.oneClickJobStates?.newValue) {
          const prevStates = cachedJobStates || {};
          const nextStates = changes.oneClickJobStates.newValue;
          for (const [oid, nextSt] of Object.entries(nextStates)) {
            const prevSt = prevStates[oid];
            if (
              prevSt?.status === 'working' &&
              nextSt &&
              nextSt.status &&
              nextSt.status !== 'working' &&
              document.querySelector(`button[data-oc-inline-order-id="${oid}"]`)
            ) {
              if (typeof OC.playNotificationSound === 'function') {
                OC.playNotificationSound(nextSt.status === 'done' ? 'done' : (nextSt.status === 'warning' ? 'warning' : 'error'));
              }
              break;
            }
          }
          cachedJobStates = nextStates;
          refreshAllInlineButtonsFromStates();
        }
      });
    }
  } catch (_) {}

  function manageShopeeCopyButton() {
    if (!document.body) return;

    if (isShopeeOrderListPage()) {
      manageShopeeOrderListButtons();
      refreshAllInlineButtonsFromStates();
    }

    const existingBox = document.getElementById('shopee-helper-box');

    if (!isShopeeOrderDetailPage()) {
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
      boxId: 'shopee-helper-box',
      buttonId: 'btn-copy-all-at-once',
      statusId: 'helper-status',
      storageKey: 'collapse_shopee_copy',
      channel: 'Shopee',
      accentColor: '#ee4d2d',
      beforeSend: fetchAdmetaUpgradesBeforeSend,
      extractOrder: () => {
        const { setName, extraComsetCodes } = extractShopeeSetNames();
        return {
          orderId: extractShopeeOrderId(),
          buyerId: extractShopeeBuyerId(),
          setName,
          extraComsetCodes,
          hasExtraPaidItems: hasShopeeExtraPaidItems(),
          income: extractShopeeIncome(),
          sbCode: extractShopeeSbCode(),
          sellerNote: extractShopeeSellerNote(),
          quantity: extractShopeeQuantity(),
          taxInvoice: extractShopeeTaxInvoice()
        };
      }
    });

    maybeRunPendingOneClickJob(helperBox);
  }

  setInterval(manageShopeeCopyButton, 1000);
  manageShopeeCopyButton();
})(window);
