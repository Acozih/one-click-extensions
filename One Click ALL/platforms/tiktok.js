// ==================== TikTok Seller Extractor ====================
(function (global) {
  'use strict';

  const OC = global.OneClickOrder;
  if (!OC) return;

  let lastOrderKey = '';

  function getCurrentOrderKey() {
    return `${window.location.pathname || ''}${window.location.search || ''}`;
  }

  function isTiktokOrderDetailPage() {
    return (window.location.href || '').includes('seller-th.tiktok.com/order/detail');
  }

  function extractTiktokOrderId() {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const fromUrl = urlParams.get('order_no') || urlParams.get('order_id');
      if (fromUrl && fromUrl.trim()) return fromUrl.trim();
    } catch (_) {}

    const pathMatch = (window.location.pathname || '').match(/\/order\/detail\/([0-9]{15,22})\b/);
    if (pathMatch) return pathMatch[1];

    const pageText = document.body?.innerText || '';
    const anchored = pageText.match(/(?:รหัสคำสั่งซื้อ|หมายเลขคำสั่งซื้อ|เลขที่คำสั่งซื้อ|Order\s*(?:ID|No\.?))[\s:：#]*([0-9]{15,22})/i);
    if (anchored) return anchored[1].trim();

    const fallback = pageText.match(/\b([0-9]{15,22})\b/);
    return fallback ? fallback[1].trim() : '';
  }

  function cleanEyeEmoji(str) {
    return String(str || '').replace(/👁\uFE0F?/gu, '').trim();
  }

  function extractTiktokBuyerUsername() {
    const isUserLabel = (t) => t === 'ชื่อผู้ใช้' || t.toLowerCase() === 'username';
    const labelEls = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!isUserLabel(txt)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasSameChild = Array.from(el.children || []).some(ch => {
        const ct = (ch.innerText || '').trim();
        return isUserLabel(ct) && ch.getBoundingClientRect().height > 0;
      });
      return !hasSameChild;
    });

    for (const el of labelEls) {
      if (el.nextElementSibling && !OC.isOwnHelperElement(el.nextElementSibling)) {
        const nextLine = cleanEyeEmoji(el.nextElementSibling.innerText)
          .split('\n')
          .map(s => cleanEyeEmoji(s))
          .filter(s => s && !isUserLabel(s))[0];
        if (nextLine && nextLine.length < 60) return nextLine;
      }

      let cur = el.parentElement;
      for (let depth = 0; depth < 3 && cur && cur !== document.body; depth++) {
        const lines = (cur.innerText || '')
          .split('\n')
          .map(s => cleanEyeEmoji(s))
          .filter(s => s && !isUserLabel(s));
        if (lines.length > 0 && lines[0].length < 60) {
          return lines[0];
        }
        if (cur.nextElementSibling && !OC.isOwnHelperElement(cur.nextElementSibling)) {
          const sibLine = (cur.nextElementSibling.innerText || '')
            .split('\n')
            .map(s => cleanEyeEmoji(s))
            .filter(s => s && !isUserLabel(s))[0];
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

  function extractTiktokSetNames() {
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

  function formatTiktokPrice(raw) {
    if (!raw) return '';
    return String(raw).replace(/\.00$/, '').trim();
  }

  function extractTiktokPayoutAmount() {
    const isPayoutLabel = (t) => {
      const low = t.toLowerCase();
      return t === 'ยอดที่คุณได้รับ' || low === 'your payout' || low === 'settlement amount';
    };

    const labels = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const txt = (el.innerText || '').trim();
      if (!isPayoutLabel(txt)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasNested = Array.from(el.children || []).some(ch => {
        const ct = (ch.innerText || '').trim();
        return isPayoutLabel(ct) && ch.getBoundingClientRect().height > 0;
      });
      return !hasNested;
    });

    const anchoredRe = /(?:ยอดที่คุณได้รับ|Your\s*payout|Settlement\s*amount)[\s\S]{0,120}?[฿B]\s*(\d[\d,]*(?:\.\d{1,2})?)/i;

    for (const lbl of labels) {
      if (lbl.nextElementSibling && !OC.isOwnHelperElement(lbl.nextElementSibling)) {
        const sibMatch = (lbl.nextElementSibling.innerText || '').match(/[฿B]\s*(\d[\d,]*(?:\.\d{1,2})?)/);
        if (sibMatch && sibMatch[1]) {
          return formatTiktokPrice(sibMatch[1]);
        }
      }

      let cur = lbl.parentElement;
      for (let depth = 0; depth < 4 && cur && cur !== document.body; depth++) {
        const curText = cur.innerText || '';
        const anchoredMatch = curText.match(anchoredRe);
        if (anchoredMatch && anchoredMatch[1]) {
          return formatTiktokPrice(anchoredMatch[1]);
        }
        const cr = cur.getBoundingClientRect();
        if (cr.height > 0 && cr.height <= 90) {
          const allCurrency = Array.from(curText.matchAll(/[฿B]\s*(\d[\d,]*(?:\.\d{1,2})?)/g));
          if (allCurrency.length === 1 && allCurrency[0][1]) {
            return formatTiktokPrice(allCurrency[0][1]);
          }
        }
        cur = cur.parentElement;
      }
    }

    const pageText = document.body?.innerText || '';
    const fallback = pageText.match(/(?:ยอดที่คุณได้รับ|Your\s*payout|Settlement\s*amount)[\s\S]{0,150}?[฿B]\s*(\d[\d,]*(?:\.\d{1,2})?)/i);
    if (fallback && fallback[1]) {
      return formatTiktokPrice(fallback[1]);
    }
    return '';
  }

  function hasOverlappingRow(seenRows, candidate) {
    for (const row of seenRows) {
      if (row === candidate || row.contains(candidate) || candidate.contains(row)) {
        return true;
      }
    }
    return false;
  }

  function isVerticallyAligned(rectA, rectB, pad = 32) {
    return rectB.bottom >= rectA.top - pad && rectB.top <= rectA.bottom + pad;
  }

  // นับจำนวนเฉพาะรายการที่เป็นคอมประกอบ / comset เท่านั้น (ไม่นับสินค้าอื่นในออเดอร์เดียวกัน)
  function extractTiktokQuantity() {
    const comsetEls = getComsetItemElements();
    const seenRows = new Set();
    let sum = 0;
    let foundComsetRow = false;

    for (const itemEl of comsetEls) {
      const itemRect = itemEl.getBoundingClientRect();
      const itemCenterY = (itemRect.top + itemRect.bottom) / 2;
      let rowEl = itemEl.parentElement;

      for (let depth = 0; depth < 8 && rowEl && rowEl !== document.body; depth++) {
        const r = rowEl.getBoundingClientRect();
        if (r.height >= 28 && r.height <= 450) {
          const qtyNodes = Array.from(rowEl.querySelectorAll('div, span, td, p, strong, b')).filter(el => {
            if (OC.isOwnHelperElement(el)) return false;
            const t = (el.innerText || '').replace(/\s+/g, ' ').trim();
            if (!/^[x×]\s*\d{1,2}$/i.test(t)) return false;
            const er = el.getBoundingClientRect();
            if (er.width <= 0 || er.height <= 0) return false;
            if (!isVerticallyAligned(itemRect, er, 32)) return false;
            const hasSameChild = Array.from(el.children || []).some(ch => {
              const ct = (ch.innerText || '').replace(/\s+/g, ' ').trim();
              return /^[x×]\s*\d{1,2}$/i.test(ct) && ch.getBoundingClientRect().height > 0;
            });
            return !hasSameChild;
          });

          if (qtyNodes.length > 0) {
            qtyNodes.sort((a, b) => {
              const ra = a.getBoundingClientRect();
              const rb = b.getBoundingClientRect();
              return Math.abs((ra.top + ra.bottom) / 2 - itemCenterY) - Math.abs((rb.top + rb.bottom) / 2 - itemCenterY);
            });

            if (!hasOverlappingRow(seenRows, rowEl)) {
              seenRows.add(rowEl);
              foundComsetRow = true;
              const n = parseInt((qtyNodes[0].innerText || '').replace(/\D/g, ''), 10);
              if (Number.isFinite(n) && n >= 1 && n <= 99) sum += n;
            }
            break;
          }
        }
        rowEl = rowEl.parentElement;
      }
    }

    if (foundComsetRow) return sum || 1;

    // Fallback: กรณีหน้า TikTok แสดงจำนวนในคอลัมน์ "จำนวน" / "Quantity" โดยไม่มีเครื่องหมาย x
    const isQtyHeader = (t) => {
      const low = t.toLowerCase();
      return t === 'จำนวน' || low === 'qty' || low === 'quantity';
    };
    const qtyHeaders = Array.from(document.querySelectorAll('th, td, div, span')).filter(el => {
      if (OC.isOwnHelperElement(el)) return false;
      const t = (el.innerText || '').trim();
      if (!isQtyHeader(t)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    for (const header of qtyHeaders) {
      const hRect = header.getBoundingClientRect();
      const colCenterX = (hRect.left + hRect.right) / 2;
      const colTolerance = Math.max(hRect.width * 0.85, 55);
      const colSeenRows = new Set();
      let colSum = 0;
      let colFound = false;

      for (const itemEl of comsetEls) {
        const itemRect = itemEl.getBoundingClientRect();
        let rowEl = itemEl.parentElement;
        for (let depth = 0; depth < 8 && rowEl && rowEl !== document.body; depth++) {
          if (rowEl.contains(header)) break;
          const r = rowEl.getBoundingClientRect();
          if (r.height >= 28 && r.height <= 450) {
            const cells = Array.from(rowEl.querySelectorAll('div, span, td, p')).filter(el => {
              if (OC.isOwnHelperElement(el) || el.children.length > 0) return false;
              const t = (el.innerText || '').trim();
              if (!/^\d{1,2}$/.test(t)) return false;
              const er = el.getBoundingClientRect();
              if (er.width <= 0 || er.height <= 0) return false;
              const cx = (er.left + er.right) / 2;
              return Math.abs(cx - colCenterX) <= colTolerance && isVerticallyAligned(itemRect, er, 24);
            });
            if (cells.length > 0) {
              if (!hasOverlappingRow(colSeenRows, rowEl)) {
                colSeenRows.add(rowEl);
                colFound = true;
                const n = parseInt((cells[0].innerText || '').trim(), 10);
                if (Number.isFinite(n) && n >= 1 && n <= 99) colSum += n;
              }
              break;
            }
          }
          rowEl = rowEl.parentElement;
        }
      }
      if (colFound) return colSum || 1;
    }

    return 1;
  }

  let jobFallbackSbCode = '';
  let jobFallbackBuyerId = '';
  let jobFallbackSellerNote = '';
  const reportTiktokErrorOnce = OC.createOneClickErrorReporter();
  const fetchAdmetaBeforeSend = OC.createAdmetaBeforeSend({ reportError: reportTiktokErrorOnce });
  const runPendingTiktokJob = OC.createPendingOneClickRunner({
    reportError: reportTiktokErrorOnce,
    onJobLoaded: (job) => {
      jobFallbackSbCode = String(job?.fallbackSbCode || '').trim().toUpperCase();
      jobFallbackBuyerId = String(job?.fallbackBuyerId || '').trim();
      jobFallbackSellerNote = String(job?.fallbackSellerNote || '').trim();
    }
  });

  function isTiktokOrderListPage() {
    if (isTiktokOrderDetailPage()) return false;
    const pathname = (window.location.pathname || '').toLowerCase();
    const hash = (window.location.hash || '').toLowerCase();
    if (pathname.includes('order') || pathname.includes('fulfillment') || hash.includes('order')) {
      return true;
    }
    const bodyText = document.body?.innerText || '';
    const hasListTitle = bodyText.includes('จัดการคำสั่งซื้อ') || bodyText.includes('Manage Orders');
    const hasOrderLabel =
      bodyText.includes('หมายเลขคำสั่งซื้อ') ||
      bodyText.includes('รหัสคำสั่งซื้อ') ||
      bodyText.includes('เลขที่คำสั่งซื้อ') ||
      bodyText.includes('Order ID');
    return hasListTitle && hasOrderLabel;
  }

  function extractTiktokSbCode() {
    const found = OC.extractSbCodeFromPage([
      'หมายเหตุผู้ขาย',
      'หมายเหตุของผู้ขาย',
      'หมายเหตุ',
      'Seller note',
      'Seller remark'
    ]);
    return found || jobFallbackSbCode || '';
  }

  function extractTiktokSellerNote() {
    const found = OC.extractSellerNoteFromHeadings([
      'หมายเหตุผู้ขาย',
      'หมายเหตุของผู้ขาย',
      'หมายเหตุจากผู้ขาย',
      'Seller note',
      'Seller remark'
    ]);
    return found || jobFallbackSellerNote || '';
  }

  const TIKTOK_ORDER_ID_RE = /(?:หมายเลขคำสั่งซื้อ|รหัสคำสั่งซื้อ|เลขที่คำสั่งซื้อ|Order\s*(?:ID|No\.?))[\s\u200B-\u200D\uFEFF]*[:：#]?[\s\u200B-\u200D\uFEFF]*([0-9]{15,22})/i;
  const TIKTOK_ORDER_ID_GLOBAL_RE = /(?:หมายเลขคำสั่งซื้อ|รหัสคำสั่งซื้อ|เลขที่คำสั่งซื้อ|Order\s*(?:ID|No\.?))[\s\u200B-\u200D\uFEFF]*[:：#]?[\s\u200B-\u200D\uFEFF]*([0-9]{15,22})/gi;
  const TABLE_STRUCT_TAG_RE = /^(?:TR|TD|TH|TBODY|THEAD|TFOOT|TABLE)$/i;

  function extractOrderIdsFromElement(el) {
    const ids = new Set();
    if (!el) return ids;
    const text = el.innerText || '';
    const re = new RegExp(TIKTOK_ORDER_ID_GLOBAL_RE.source, 'gi');
    let m;
    while ((m = re.exec(text)) !== null) {
      if (m[1]) ids.add(m[1]);
    }
    if (el.querySelectorAll) {
      for (const a of el.querySelectorAll('a[href*="/order/detail"]')) {
        const href = a.getAttribute('href') || a.href || '';
        const hm = href.match(/(?:order_no|order_id)=([0-9]{15,22})|\/order\/detail\/([0-9]{15,22})/i);
        const id = hm ? (hm[1] || hm[2]) : '';
        if (id) ids.add(id);
      }
    }
    return ids;
  }

  function collectOrderBlockText(cardEl, orderId) {
    const parts = [cardEl.innerText || ''];
    const initialText = parts[0];
    if (OC.isComsetItemText(initialText) && /\bSB-\d{4}-\d{4,6}\b/i.test(initialText)) {
      return initialText;
    }

    // รองรับโครงสร้าง split-row table / sibling header+body+note (Arco Table ของ TikTok แยก <tr> หัวออเดอร์ กับ <tr> สินค้า และ <tr> หมายเหตุผู้ขาย)
    let sib = cardEl.nextElementSibling;
    for (let i = 0; i < 12 && sib; i++, sib = sib.nextElementSibling) {
      if (OC.isOwnHelperElement(sib)) continue;
      const sibIds = extractOrderIdsFromElement(sib);
      let hasOtherOrderId = false;
      for (const id of sibIds) {
        if (id !== orderId) {
          hasOtherOrderId = true;
          break;
        }
      }
      if (hasOtherOrderId) break;
      const sibText = sib.innerText || '';
      if (sibText.trim()) {
        parts.push(sibText);
      }
    }

    return parts.join('\n');
  }

  function pickTiktokAnchorEl(lbl, orderId, matchedCard) {
    let anchorEl = lbl;
    const needsNarrower =
      TABLE_STRUCT_TAG_RE.test(anchorEl.tagName || '') ||
      anchorEl === matchedCard ||
      anchorEl.getBoundingClientRect().width > 420;

    if (needsNarrower) {
      const descendants = Array.from(anchorEl.querySelectorAll('a, span, div, p')).filter(ch => {
        if (OC.isOwnHelperElement(ch) || TABLE_STRUCT_TAG_RE.test(ch.tagName || '')) return false;
        const ct = (ch.innerText || '').trim();
        if (!ct.includes(orderId)) return false;
        const cr = ch.getBoundingClientRect();
        return cr.width > 0 && cr.height > 0 && cr.width < 420;
      });
      if (descendants.length > 0) {
        descendants.sort((a, b) => a.getBoundingClientRect().width - b.getBoundingClientRect().width);
        anchorEl = descendants[0];
      }
    }

    while (
      anchorEl.parentElement &&
      anchorEl.parentElement.tagName === 'A' &&
      anchorEl.parentElement !== matchedCard
    ) {
      anchorEl = anchorEl.parentElement;
    }

    if (TABLE_STRUCT_TAG_RE.test(anchorEl.tagName || '')) {
      return null;
    }
    return anchorEl;
  }

  function findTiktokOrderListRows() {
    const rows = [];
    const seenOrderIds = new Set();
    const candidates = [];

    // 1) ค้นหา element ที่ลึกที่สุดที่แสดงป้าย + เลขคำสั่งซื้อ (รองรับทั้งข้อความรวมและแยก span/a)
    const labelEls = Array.from(document.querySelectorAll('div, span, p, a, td, li')).filter(el => {
      if (OC.isOwnHelperElement(el) || el.closest('button')) return false;
      const t = (el.innerText || '').trim();
      if (!t || t.length > 500 || !TIKTOK_ORDER_ID_RE.test(t)) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const hasNested = Array.from(el.children || []).some(ch => {
        if (OC.isOwnHelperElement(ch)) return false;
        const ct = (ch.innerText || '').trim();
        return TIKTOK_ORDER_ID_RE.test(ct) && ch.getBoundingClientRect().height > 0;
      });
      return !hasNested;
    });

    for (const lbl of labelEls) {
      const m = (lbl.innerText || '').trim().match(TIKTOK_ORDER_ID_RE);
      if (m) candidates.push({ lbl, orderId: m[1].trim() });
    }

    // 2) Fallback: กรณีเป็นลิงก์ /order/detail โดยตรงโดยไม่มีข้อความป้ายติดอยู่ใน element เดียวกัน
    for (const a of document.querySelectorAll('a[href*="/order/detail"]')) {
      if (OC.isOwnHelperElement(a)) continue;
      const r = a.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const href = a.getAttribute('href') || a.href || '';
      const hm = href.match(/(?:order_no|order_id)=([0-9]{15,22})|\/order\/detail\/([0-9]{15,22})/i);
      const tm = (a.innerText || '').match(/\b([0-9]{15,22})\b/);
      const orderId = (hm && (hm[1] || hm[2])) || (tm && tm[1]) || '';
      if (orderId) candidates.push({ lbl: a, orderId });
    }

    for (const { lbl, orderId } of candidates) {
      if (seenOrderIds.has(orderId)) continue;

      let cur = lbl.parentElement;
      let highestSingleOrderEl = null;
      let bestCardWithComset = null;

      // DOM ของ TikTok (Arco Table/Card) ซ้อนลึกได้ถึง 10-16 ชั้น และอาจแยก <tr> หัวออเดอร์กับ <tr> สินค้า
      for (let depth = 0; depth < 16 && cur && cur !== document.body && cur !== document.documentElement; depth++) {
        const tag = (cur.tagName || '').toUpperCase();
        if (tag === 'MAIN' || cur.id === 'root' || cur.id === 'app') break;

        const r = cur.getBoundingClientRect();
        if (r.height > 2200) break;

        if (r.width > 240 && r.height >= 20) {
          const uniqueIds = extractOrderIdsFromElement(cur);
          if (uniqueIds.size === 1 && uniqueIds.has(orderId)) {
            if (tag === 'TABLE' && highestSingleOrderEl) break;
            highestSingleOrderEl = cur;
            if (OC.isComsetItemText(cur.innerText || '')) {
              bestCardWithComset = cur;
            }
          } else if (uniqueIds.size > 1) {
            break;
          }
        }
        cur = cur.parentElement;
      }

      let matchedCard = bestCardWithComset || highestSingleOrderEl;
      if (!matchedCard) continue;

      const blockText = collectOrderBlockText(matchedCard, orderId);
      if (!OC.isComsetItemText(blockText)) continue;

      const anchorEl = pickTiktokAnchorEl(lbl, orderId, matchedCard);
      if (!anchorEl || !anchorEl.parentElement) continue;

      // รับประกันว่า cardEl ครอบ anchorEl เสมอ เพื่อให้ syncButtons() ตรวจจับปุ่มซ้ำได้ถูกต้อง
      if (matchedCard === anchorEl || !matchedCard.contains(anchorEl)) {
        matchedCard = anchorEl.parentElement;
      }
      if (!matchedCard || matchedCard === document.body) continue;

      seenOrderIds.add(orderId);
      const sbMatch = blockText.match(/\b(SB-\d{4}-\d{4,6})\b/i);
      const sellerNoteMatch = blockText.match(/(?:หมายเหตุ(?:จาก|ของ)?ผู้ขาย|Seller\s*(?:note|remark))\s*[:：]\s*([^\n]+)/i);
      const rowSellerNote = sellerNoteMatch ? OC.cleanSellerNoteText(sellerNoteMatch[1]) : '';

      rows.push({
        orderId,
        cardEl: matchedCard,
        anchorEl,
        sbCode: sbMatch ? sbMatch[1].toUpperCase() : '',
        sellerNote: rowSellerNote,
        insertAfter: true
      });
    }

    return rows;
  }

  function buildTiktokOrderUrl(cardEl, orderId) {
    if (cardEl) {
      const link = cardEl.querySelector('a[href*="/order/detail"]');
      if (link) {
        const href = link.href || link.getAttribute('href') || '';
        if (href) return href.startsWith('http') ? href : new URL(href, window.location.origin).href;
      }
      let sib = cardEl.nextElementSibling;
      for (let i = 0; i < 4 && sib; i++, sib = sib.nextElementSibling) {
        const sibIds = extractOrderIdsFromElement(sib);
        let hasOtherOrderId = false;
        for (const id of sibIds) {
          if (id !== orderId) {
            hasOtherOrderId = true;
            break;
          }
        }
        if (hasOtherOrderId) break;
        const sibLink = sib.querySelector && sib.querySelector('a[href*="/order/detail"]');
        if (sibLink) {
          const href = sibLink.href || sibLink.getAttribute('href') || '';
          if (href) return href.startsWith('http') ? href : new URL(href, window.location.origin).href;
        }
      }
    }
    if (orderId) {
      return `${window.location.origin}/order/detail?order_no=${encodeURIComponent(orderId)}`;
    }
    return '';
  }

  function findTiktokHeaderBuyerNode(cardEl, orderId) {
    if (!cardEl) return null;
    const cardRect = cardEl.getBoundingClientRect();
    if (cardRect.width <= 0) return null;

    // หาแนวบนของแถบหัวออเดอร์จากตำแหน่งปุ่ม One Click หรือข้อความหมายเลขคำสั่งซื้อ
    const btn = cardEl.querySelector(`button[data-oc-inline-order-id="${orderId}"]`);
    const headerTop = btn ? btn.getBoundingClientRect().top : cardRect.top;

    // หาวันที่/เวลาด้านขวาบน (เช่น 11/12/2026 9:39:42) เพื่อใช้อ้างอิงว่าชื่อผู้ซื้ออยู่ทางซ้ายของวันที่
    const dateEl = Array.from(cardEl.querySelectorAll('span, div, p')).find(el => {
      if (OC.isOwnHelperElement(el) || el.children.length > 0) return false;
      const t = (el.innerText || '').trim();
      if (!/\d{1,2}\/\d{1,2}\/\d{4}/.test(t) || t.length > 40) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && Math.abs(r.top - headerTop) <= 28;
    });
    const dateLeft = dateEl ? dateEl.getBoundingClientRect().left : cardRect.right;

    const candidates = Array.from(cardEl.querySelectorAll('span, div, p, a')).filter(el => {
      if (OC.isOwnHelperElement(el) || el.closest('button[data-oc-inline-order-id]')) return false;
      if (el.children.length > 0) return false;
      const t = cleanEyeEmoji(el.innerText || '');
      if (!t || t.length < 2 || t.length > 50) return false;
      if (t.includes(orderId) || /หมายเลขคำสั่งซื้อ|รหัสคำสั่งซื้อ|เลขที่คำสั่งซื้อ|order\s*id/i.test(t)) return false;
      if (/\d{1,2}\/\d{1,2}\/\d{4}|\d{1,2}:\d{2}/.test(t)) return false;
      if (/^[|:•·\-\s]+$/.test(t)) return false;

      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      if (Math.abs(r.top - headerTop) > 28) return false;
      // อยู่ฝั่งขวาของแถบหัวการ์ด และอยู่ทางซ้ายของเวลา
      if (r.left < cardRect.left + cardRect.width * 0.45) return false;
      if (r.right > dateLeft + 8) return false;
      return true;
    });

    if (candidates.length === 0) return null;
    // ชื่อผู้ซื้อจะอยู่ใกล้ไอคอนดวงตา/ฝั่งขวาสุดก่อนเวลา
    candidates.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
    return candidates[0];
  }

  function findEyeToggleNearBuyerNode(cardEl, buyerEl) {
    if (!cardEl || !buyerEl) return null;
    const br = buyerEl.getBoundingClientRect();

    // 1) เช็ก element พี่น้องถัดไปทางขวาโดยตรง
    const nextSib = buyerEl.nextElementSibling;
    if (nextSib && !OC.isOwnHelperElement(nextSib)) {
      const nr = nextSib.getBoundingClientRect();
      if (nr.width > 0 && nr.width <= 44 && Math.abs(nr.top - br.top) <= 20) {
        return nextSib;
      }
    }

    // 2) หาปุ่ม/ไอคอน SVG แรกที่อยู่ชิดทางขวาของชื่อผู้ซื้อ (ไอคอนดวงตาอยู่ซ้ายสุดก่อนไอคอนแชท)
    const icons = Array.from(cardEl.querySelectorAll('button, span, svg, i, a, div')).filter(el => {
      if (el === buyerEl || el.contains(buyerEl) || buyerEl.contains(el) || OC.isOwnHelperElement(el)) return false;
      const hasSvg = el.tagName === 'SVG' || el.tagName === 'svg' || Boolean(el.querySelector && el.querySelector('svg'));
      if (!hasSvg) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.width > 44 || r.height <= 0 || r.height > 44) return false;
      return Math.abs(r.top - br.top) <= 20 && r.left >= br.right - 6 && r.left <= br.right + 56;
    });
    if (icons.length === 0) return null;
    icons.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    const picked = icons[0];
    if (picked.tagName === 'SVG' || picked.tagName === 'svg') {
      const clickableParent = picked.closest('button, span, a, [role="button"]');
      if (clickableParent && clickableParent.getBoundingClientRect().width <= 44) return clickableParent;
    }
    return picked;
  }

  function triggerIconClick(el) {
    if (!el) return;
    const init = { bubbles: true, cancelable: true, view: window };
    try {
      el.dispatchEvent(new MouseEvent('mousedown', init));
      el.dispatchEvent(new MouseEvent('mouseup', init));
    } catch (_) {}
    if (typeof el.click === 'function') el.click();
    else {
      try { el.dispatchEvent(new MouseEvent('click', init)); } catch (_) {}
    }
  }

  async function extractAndUnmaskTiktokBuyer(cardEl, orderId) {
    const readBuyer = () => {
      const node = findTiktokHeaderBuyerNode(cardEl, orderId);
      return { node, text: node ? cleanEyeEmoji(node.innerText || '') : '' };
    };

    const initial = readBuyer();
    if (!initial.text) return '';

    // ถ้าผู้ใช้กดเปิดชื่อไว้แล้ว (ไม่มี ***) คืนค่าทันที
    if (!/\*{2,}/.test(initial.text)) {
      return initial.text;
    }

    // ถ้ายังติด *** อยู่ ให้กดไอคอนดวงตา 👁 เปิดชื่อให้อัตโนมัติแล้วรอสูงสุด 1.8 วิ
    const eyeEl = findEyeToggleNearBuyerNode(cardEl, initial.node);
    if (!eyeEl) return '';

    triggerIconClick(eyeEl);
    const startedAt = Date.now();
    while (Date.now() - startedAt < 1800) {
      await new Promise(resolve => setTimeout(resolve, 150));
      const now = readBuyer();
      if (now.text && !/\*{2,}/.test(now.text)) {
        return now.text;
      }
    }
    return '';
  }

  const tiktokInlineManager = OC.createInlineOneClickManager({
    accentColor: '#111111',
    findOrderRows: findTiktokOrderListRows,
    buildOrderUrl: buildTiktokOrderUrl,
    getExtraPayload: async (cardEl, orderId) => {
      const buyerId = await extractAndUnmaskTiktokBuyer(cardEl, orderId);
      return { buyerId };
    }
  });

  function extractTiktokTaxInvoice() {
    return OC.extractTaxInvoiceFromHeadings([
      'ใบกำกับภาษี',
      'ข้อมูลใบกำกับภาษี',
      'รายละเอียดใบกำกับภาษี',
      'Tax Invoice',
      'Tax information',
      'Invoice information',
      'Billing information'
    ]);
  }

  function manageTiktokCopyButton() {
    if (!document.body) return;

    if (isTiktokOrderListPage()) {
      tiktokInlineManager.syncButtons();
    }

    const existingBox = document.getElementById('tiktok-helper-box');

    if (!isTiktokOrderDetailPage()) {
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
      boxId: 'tiktok-helper-box',
      buttonId: 'btn-copy-tiktok-all',
      statusId: 'tiktok-helper-status',
      storageKey: 'collapse_tiktok_copy',
      channel: 'Tiktok',
      accentColor: '#111111',
      beforeSend: fetchAdmetaBeforeSend,
      extractOrder: () => {
        const { setName, extraComsetCodes } = extractTiktokSetNames();
        const detailBuyer = extractTiktokBuyerUsername();
        const bestBuyer = (jobFallbackBuyerId && !/\*{2,}/.test(jobFallbackBuyerId))
          ? jobFallbackBuyerId
          : (detailBuyer || jobFallbackBuyerId);
        return {
          orderId: extractTiktokOrderId(),
          buyerId: bestBuyer,
          setName,
          extraComsetCodes,
          income: extractTiktokPayoutAmount(),
          sbCode: extractTiktokSbCode(),
          sellerNote: extractTiktokSellerNote(),
          quantity: extractTiktokQuantity(),
          taxInvoice: extractTiktokTaxInvoice()
        };
      }
    });

    runPendingTiktokJob(helperBox, () => {
      const oid = extractTiktokOrderId();
      const payout = extractTiktokPayoutAmount();
      const hasItem = getComsetItemElements().length > 0;
      return Boolean(oid && (payout || hasItem));
    }, 900);
  }

  setInterval(manageTiktokCopyButton, 1000);
  manageTiktokCopyButton();
})(window);
