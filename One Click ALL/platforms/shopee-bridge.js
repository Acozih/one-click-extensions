// ==================== Shopee MAIN-World Order URL Bridge ====================
// เก็บคู่ order_sn -> order_id จาก response ของ Shopee เอง (document_start) + fallback อ่านจาก Vue/React tree
// สื่อสารกับ content script ผ่าน window.postMessage (เพราะ CustomEvent.detail ถูกบล็อกข้าม isolated/MAIN world ใน Chromium)
(function () {
  'use strict';

  const orderSnToId = new Map();
  const exactOrderSns = new Set();
  const MAX_WALK_NODES = 50000;

  function shouldInspectUrl(urlStr) {
    if (!urlStr || typeof urlStr !== 'string') return false;
    return urlStr.includes('/api/') && /(?:order|package|shipment|fulfillment|sale|toship|parcel)/i.test(urlStr);
  }

  function recordOrderPair(sn, oid, isExact = true) {
    if (sn === null || sn === undefined || oid === null || oid === undefined) return;
    if (typeof sn !== 'string' && typeof sn !== 'number') return;
    const cleanSn = String(sn).trim().toUpperCase();
    const cleanOid = String(oid).trim();
    if (cleanSn.length < 6 || cleanSn.length > 32) return;
    if (!/^\d{10,22}$/.test(cleanOid)) return;
    // ไม่ให้ค่าตัวเลขที่เสียความละเอียดจาก JSON.parse ทับค่าที่ exact (เช่น string/regex)
    if (!isExact && exactOrderSns.has(cleanSn)) return;
    orderSnToId.set(cleanSn, cleanOid);
    if (isExact) exactOrderSns.add(cleanSn);
  }

  function cachePairsFromObject(root, maxNodes = MAX_WALK_NODES) {
    if (!root || typeof root !== 'object') return false;
    const seen = new WeakSet();
    const stack = [root];
    let nodes = 0;
    while (stack.length > 0 && nodes < maxNodes) {
      const cur = stack.pop();
      if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
      seen.add(cur);
      nodes++;

      const sn = cur.order_sn ?? cur.orderSn ?? cur.ordersn;
      const oid = cur.order_id ?? cur.orderId ?? cur.orderid;
      if (sn && oid !== null && oid !== undefined) {
        const isExact = typeof oid === 'string' || (typeof oid === 'number' && Number.isSafeInteger(oid));
        recordOrderPair(sn, oid, isExact);
      }

      if (Array.isArray(cur)) {
        for (let i = 0; i < cur.length; i++) {
          const v = cur[i];
          if (v && typeof v === 'object') stack.push(v);
        }
      } else {
        const keys = Object.keys(cur);
        for (let i = 0; i < keys.length; i++) {
          const v = cur[keys[i]];
          if (v && typeof v === 'object') stack.push(v);
        }
      }
    }
    return stack.length === 0;
  }

  function cachePairsFromText(text) {
    if (!text || typeof text !== 'string') return;
    if (
      !text.includes('order_sn') &&
      !text.includes('orderSn') &&
      !text.includes('ordersn') &&
      !text.includes('order_id') &&
      !text.includes('orderId')
    ) {
      return;
    }

    // 1) เดิน JSON โดยตรง (นับเฉพาะ object/array node สูงสุด 50,000 เพื่อไม่ให้หล่นออเดอร์ท้ายรายการ)
    try {
      const parsed = JSON.parse(text);
      cachePairsFromObject(parsed, MAX_WALK_NODES);
    } catch (_) {}

    // 2) รัน regex เสมอเพื่อความปลอดภัย (รองรับ response ใหญ่มาก, camelCase, และ order_id > Number.MAX_SAFE_INTEGER)
    const re1 = /"(?:order_sn|orderSn|ordersn)"\s*:\s*"([A-Z0-9]{8,24})"[^}{]{0,2000}?"(?:order_id|orderId|orderid)"\s*:\s*"?(\d{10,22})"?/gi;
    let m;
    while ((m = re1.exec(text)) !== null) {
      recordOrderPair(m[1], m[2], true);
    }
    const re2 = /"(?:order_id|orderId|orderid)"\s*:\s*"?(\d{10,22})"?[^}{]{0,2000}?"(?:order_sn|orderSn|ordersn)"\s*:\s*"([A-Z0-9]{8,24})"/gi;
    while ((m = re2.exec(text)) !== null) {
      recordOrderPair(m[2], m[1], true);
    }

    // 3) กรณี order_id > MAX_SAFE_INTEGER และมี nested object คั่นระหว่าง order_id กับ order_sn
    for (const [sn, approxOid] of orderSnToId.entries()) {
      if (exactOrderSns.has(sn) || approxOid.length <= 15) continue;
      const snIdx = text.indexOf(`"${sn}"`);
      if (snIdx < 0) continue;
      const winStart = Math.max(0, snIdx - 4000);
      const winEnd = Math.min(text.length, snIdx + 4000);
      const slice = text.slice(winStart, winEnd);
      const snRelIdx = snIdx - winStart;
      const approxNum = Number(approxOid);
      const reId = /"(?:order_id|orderId|orderid)"\s*:\s*"?(\d{16,22})"?/gi;
      let bestId = '';
      let bestDist = Infinity;
      let im;
      while ((im = reId.exec(slice)) !== null) {
        if (im[1].length === approxOid.length && Number(im[1]) === approxNum) {
          const dist = Math.abs(im.index - snRelIdx);
          if (dist < bestDist) {
            bestDist = dist;
            bestId = im[1];
          }
        }
      }
      if (bestId) recordOrderPair(sn, bestId, true);
    }
  }

  // ดักอ่าน response ของ fetch/XHR ที่หน้า Shopee ยิงเอง (ไม่แก้ไข/ไม่บล็อกคำขอของเว็บ)
  try {
    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = function (...args) {
        const p = origFetch.apply(this, args);
        try {
          const urlStr = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
          if (urlStr && shouldInspectUrl(urlStr)) {
            p.then((res) => {
              try {
                if (res && res.ok && typeof res.clone === 'function') {
                  const ct = (res.headers && typeof res.headers.get === 'function')
                    ? (res.headers.get('content-type') || '')
                    : '';
                  if (!ct || /json|text/i.test(ct)) {
                    try { res._ocInspected = true; } catch (_) {}
                    res.clone().text().then(cachePairsFromText).catch(() => {});
                  }
                }
              } catch (_) {}
            }).catch(() => {});
          }
        } catch (_) {}
        return p;
      };
    }
  } catch (_) {}

  // ดัก Response.prototype.json เผื่อ Shopee เรียก fetch ที่เก็บ reference ไว้ก่อน หรือ endpoint /api/ อื่น
  try {
    if (typeof Response !== 'undefined' && Response.prototype && typeof Response.prototype.json === 'function') {
      const origResJson = Response.prototype.json;
      Response.prototype.json = function (...args) {
        const p = origResJson.apply(this, args);
        try {
          const resUrl = this && typeof this.url === 'string' ? this.url : '';
          if (!this._ocInspected && (!resUrl || resUrl.includes('/api/'))) {
            p.then((data) => {
              try {
                if (data && typeof data === 'object') {
                  cachePairsFromObject(data, MAX_WALK_NODES);
                }
              } catch (_) {}
            }).catch(() => {});
          }
        } catch (_) {}
        return p;
      };
    }
  } catch (_) {}

  try {
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      this._ocUrl = typeof url === 'string' ? url : String(url || '');
      return origOpen.call(this, method, url, ...rest);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      try {
        if (this._ocUrl && shouldInspectUrl(this._ocUrl)) {
          this.addEventListener('load', () => {
            try {
              if (this.responseType === '' || this.responseType === 'text') {
                cachePairsFromText(this.responseText);
              } else if (this.responseType === 'json' && this.response && typeof this.response === 'object') {
                cachePairsFromObject(this.response, MAX_WALK_NODES);
              }
            } catch (_) {}
          });
        }
      } catch (_) {}
      return origSend.apply(this, args);
    };
  } catch (_) {}

  function findNumericOrderIdInObject(root, targetOrderSn, maxDepth = 5, maxSteps = 4000) {
    if (!root || typeof root !== 'object') return '';
    const seen = new WeakSet();
    const queue = [{ obj: root, depth: 0 }];
    let steps = 0;

    while (queue.length > 0 && steps < maxSteps) {
      const { obj, depth } = queue.shift();
      if (!obj || typeof obj !== 'object' || seen.has(obj) || depth > maxDepth) continue;
      seen.add(obj);
      steps++;
      if (obj.nodeType || obj === window || obj === document) continue;

      try {
        const sn = obj.order_sn ?? obj.orderSn ?? obj.ordersn;
        const oid = obj.order_id ?? obj.orderId ?? obj.orderid;
        if (sn && String(sn).trim().toUpperCase() === targetOrderSn && oid && /^\d{10,22}$/.test(String(oid).trim())) {
          return String(oid).trim();
        }

        if (Array.isArray(obj)) {
          for (let i = 0; i < Math.min(obj.length, 200); i++) {
            if (obj[i] && typeof obj[i] === 'object') queue.push({ obj: obj[i], depth: depth + 1 });
          }
        } else {
          const keys = Object.keys(obj);
          for (let i = 0; i < Math.min(keys.length, 80); i++) {
            const k = keys[i];
            if (k.startsWith('_') && k !== '_data' && k !== '_props') continue;
            if (k === 'parent' || k === '$parent' || k === '$root' || k === '$el' || k === 'vnode' || k === 'subTree' || k === 'appContext' || k === 'ctx' || k === 'return' || k === 'stateNode') continue;
            let val;
            try { val = obj[k]; } catch (_) { continue; }
            if (val && typeof val === 'object') queue.push({ obj: val, depth: depth + 1 });
          }
        }
      } catch (_) {}
    }
    return '';
  }

  function resolveOrderIdFromDomTree(startEl, targetOrderSn) {
    if (!startEl) return '';
    let cur = startEl;
    for (let up = 0; up < 14 && cur && cur !== document.body; up++) {
      if (cur.__vueParentComponent) {
        const comp = cur.__vueParentComponent;
        for (const bag of [comp.props, comp.setupState, comp.data, comp.attrs, comp.proxy]) {
          const found = findNumericOrderIdInObject(bag, targetOrderSn, 4);
          if (found) return found;
        }
      }
      if (cur.__vue__) {
        const vm = cur.__vue__;
        for (const bag of [vm.$props, vm.$data, vm.$attrs, vm]) {
          const found = findNumericOrderIdInObject(bag, targetOrderSn, 4);
          if (found) return found;
        }
      }
      try {
        for (const k of Object.keys(cur)) {
          if (k.startsWith('__reactProps$')) {
            const found = findNumericOrderIdInObject(cur[k], targetOrderSn, 4);
            if (found) return found;
          } else if (k.startsWith('__reactFiber$')) {
            let fiber = cur[k];
            for (let f = 0; f < 12 && fiber; f++) {
              const found = findNumericOrderIdInObject(fiber.memoizedProps, targetOrderSn, 3);
              if (found) return found;
              fiber = fiber.return;
            }
          }
        }
      } catch (_) {}
      cur = cur.parentElement;
    }

    const descendants = Array.from(startEl.querySelectorAll('div, span, a, button')).slice(0, 80);
    for (const el of descendants) {
      if (el.__vueParentComponent) {
        const comp = el.__vueParentComponent;
        for (const bag of [comp.props, comp.setupState, comp.data]) {
          const found = findNumericOrderIdInObject(bag, targetOrderSn, 3);
          if (found) return found;
        }
      }
      if (el.__vue__) {
        const found = findNumericOrderIdInObject(el.__vue__.$props || el.__vue__.$data, targetOrderSn, 3);
        if (found) return found;
      }
    }
    return '';
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data || event.data.source !== 'oc-shopee-iso') return;
    const { requestId, orderId, markerAttr } = event.data;
    const cleanSn = String(orderId || '').trim().toUpperCase();
    let numericId = orderSnToId.get(cleanSn) || '';
    let hasCard = false;

    if (!numericId && markerAttr) {
      try {
        const cardEl = document.querySelector(`[${markerAttr}="1"]`);
        hasCard = Boolean(cardEl);
        numericId = resolveOrderIdFromDomTree(cardEl, cleanSn);
        if (numericId) recordOrderPair(cleanSn, numericId, true);
      } catch (_) {}
    }

    if (!numericId) {
      console.debug(`[OneClick Bridge] missing numeric order_id for ${cleanSn} (cached=${orderSnToId.size}, hasCard=${hasCard})`);
    }

    const url = numericId ? `${window.location.origin}/portal/sale/order/${numericId}` : '';
    window.postMessage({
      source: 'oc-shopee-main',
      requestId,
      url
    }, '*');
  });
})();
