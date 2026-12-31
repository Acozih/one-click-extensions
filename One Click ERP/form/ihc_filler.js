// ==================== ระบบกรอกฟอร์มใบสั่งซื้อ IHC & 1-Click Auto-Paste (v2.30) ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});
  const {
    STORAGE_KEYS,
    AUTO_PASTE_MAX_AGE_MS,
    normalizeThai,
    escapeHtml,
    formatNumberWithCommas,
    parseNumericAmount,
    extractPhoneNumber,
    stripPhoneFromText,
    splitThaiPersonName,
    stripTrailingAddressAdminParts,
    isVisible,
    triggerRealClick,
    setNativeInputValue,
    getAllVisibleInputs,
    findInputSmart,
    buildOrderFingerprint
  } = IHC;

  const COMPLETED_ORDER_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 วัน
  const COMPLETED_ORDER_MAX_ENTRIES = 200;
  const ACTIVE_TAB_PRIORITY_TTL_MS = 2 * 60 * 1000; // 2 นาที
  const TAB_INSTANCE_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let isAutoPasteRunning = false;
  let pendingRecheckAfterRun = false;
  let isReloadingForClean = false;
  let lastHandledPasteRequestId = '';
  let lastActiveTabMarkAt = 0;
  let lastFilledOrderMeta = null;
  let saveReturnWatcherAttached = false;
  let saveReturnPending = false;
  let activeStockAlerts = [];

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
    const clean = normalizeThai(name || '').trim();
    return Boolean(clean) && /(?:^|[\s(:/\-])เ?สื้อ|\bt-?shirt\b/i.test(clean);
  }

  function recordStockAlert(itemName, stockNum, source = 'dropdown', category = '') {
    const stock = Number(stockNum);
    if (!Number.isFinite(stock) || (stock !== 0 && stock !== 1)) return;
    const cleanName = normalizeThai(itemName || '')
      .replace(/\s*[-–—]\s*\d+\s*$/, '')
      .replace(/\s*\((?:สต็อก|สต๊อก|คงเหลือ|เหลือ|stock)\s*[:：]?\s*\d+\s*(?:ชิ้น)?\)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanName || /^[:：\-–—\s]*(?:สินค้าหมด|หมดสต็อก|หมดสต๊อก|ของหมด|หมด)\s*$/i.test(cleanName)) return;
    if (isShirtStockItem(cleanName)) return;
    const shortCat = inferShortCategoryTag(category, cleanName);
    const normName = cleanName.toLowerCase();
    const key = `${shortCat}|${normName}`;
    const existing = activeStockAlerts.find(a => a.key === key || a.name.toLowerCase() === normName);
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

  function parseStockFromOptionTexts(rawTxt) {
    const t = normalizeThai(rawTxt || '').trim();
    if (!t) return null;
    const mSuffix = t.match(/[-–—]\s*(\d+)\s*$/);
    if (mSuffix) return Number(mSuffix[1]);
    const mLabel = t.match(/(?:สต็อก|สต๊อก|คงเหลือ|เหลือ|stock)\s*[:：]?\s*(\d+)(?:\s*ชิ้น)?\b/i);
    if (mLabel) return Number(mLabel[1]);
    if (/(?:สินค้าหมด|หมดสต็อก|หมดสต๊อก|out\s*of\s*stock)/i.test(t)) return 0;
    return null;
  }

  function findIuSlotRowByCategory(slotName) {
    const target = String(slotName || '').trim().toUpperCase();
    if (!target) return null;
    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (isOwnHelperEl(el) || !isVisible(el) || el.closest?.('button')) return false;
      const t = normalizeThai(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase();
      if (t !== target) return false;
      return !Array.from(el.children || []).some(
        ch => isVisible(ch) && normalizeThai(ch.innerText || ch.textContent || '').replace(/\s+/g, ' ').trim().toUpperCase() === target
      );
    });
    for (const lbl of labels) {
      let cur = lbl.parentElement;
      for (let d = 0; d < 5 && cur && cur !== document.body; d++) {
        const inp = cur.querySelector('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])');
        const r = cur.getBoundingClientRect();
        if (inp && isVisible(inp) && r.height >= 40 && r.height <= 200) {
          return { rowEl: cur, labelEl: lbl, inputEl: inp };
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function findAdditionalProductRows() {
    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (isOwnHelperEl(el) || !isVisible(el) || el.closest?.('button')) return false;
      const t = normalizeThai(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!/^สินค้าเพิ่มเติม\s*\d+$/.test(t)) return false;
      return !Array.from(el.children || []).some(
        ch => isVisible(ch) && /^สินค้าเพิ่มเติม\s*\d+$/.test(normalizeThai(ch.innerText || ch.textContent || '').replace(/\s+/g, ' ').trim())
      );
    });
    const rows = [];
    const seen = new Set();
    for (const lbl of labels) {
      let cur = lbl.parentElement;
      for (let d = 0; d < 5 && cur && cur !== document.body; d++) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 300 && r.height >= 40 && r.height <= 260) {
          const otherLblCount = Array.from(cur.querySelectorAll('label, div, span, p')).filter(
            x => !isOwnHelperEl(x) && !x.closest?.('button') &&
              /^สินค้าเพิ่มเติม\s*\d+$/.test(normalizeThai(x.innerText || x.textContent || '').replace(/\s+/g, ' ').trim()) &&
              !Array.from(x.children || []).some(ch => /^สินค้าเพิ่มเติม\s*\d+$/.test(normalizeThai(ch.innerText || ch.textContent || '').replace(/\s+/g, ' ').trim()))
          ).length;
          if (otherLblCount > 1) break;

          const inputs = Array.from(cur.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea')).filter(
            inp => !isOwnHelperEl(inp) && isVisible(inp) && inp.getBoundingClientRect().width >= 150
          );
          if (inputs.length > 0) {
            inputs.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
            const searchEl = inputs[0];
            if (!seen.has(searchEl)) {
              seen.add(searchEl);
              rows.push({ rowEl: cur, labelEl: lbl, inputEl: searchEl });
            }
            break;
          }
        }
        cur = cur.parentElement;
      }
    }
    return rows;
  }

  function scanPageLowStockItems() {
    const categories = ['CPU', 'COOLING SYSTEM', 'MAINBOARD', 'GRAPHIC CARD', 'MEMORY', 'STORAGE', 'POWER SUPPLY', 'CASE', 'MONITOR', 'ACCESSORY'];
    const inspectRow = (rowEl, inputEl, cat) => {
      if (!rowEl) return;
      const inputVal = String(inputEl?.value || '').trim();
      if (inputVal) {
        const stVal = parseStockFromOptionTexts(inputVal);
        if (stVal === 0 || stVal === 1) {
          recordStockAlert(inputVal, stVal, 'page', cat);
          return;
        }
      }
      const stockEls = Array.from(rowEl.querySelectorAll('span, div, p, small, b, strong')).filter(el => {
        if (isOwnHelperEl(el) || (el.children || []).length > 0) return false;
        const t = normalizeThai(el.innerText || '').trim();
        if (!t || t.length > 90) return false;
        return /(?:สต็อก|สต๊อก|คงเหลือ|เหลือ\s*[01]\s*ชิ้น|สินค้าหมด|หมดสต็อก|หมดสต๊อก|out\s*of\s*stock|\bstock\s*[:：]?\s*[01]\b)/i.test(t);
      });
      for (const el of stockEls) {
        const st = parseStockFromOptionTexts(el.innerText || '');
        if (st === 0 || st === 1) {
          recordStockAlert(inputVal || cat, st, 'page', cat);
          break;
        }
      }
    };

    for (const cat of categories) {
      const slot = findIuSlotRowByCategory(cat);
      if (slot?.rowEl) inspectRow(slot.rowEl, slot.inputEl, cat);
    }
    for (const extra of findAdditionalProductRows()) {
      if (extra?.rowEl) inspectRow(extra.rowEl, extra.inputEl, 'สินค้าเพิ่มเติม');
    }
  }

  function clearIuStockRowHighlights() {
    try {
      document.querySelectorAll('[data-erp-stock-badge="1"]').forEach(el => el.remove());
      document.querySelectorAll('[data-erp-stock-highlight]').forEach(el => {
        el.removeAttribute('data-erp-stock-highlight');
        el.style.backgroundColor = '';
        el.style.border = '';
        el.style.borderRadius = '';
        el.style.padding = '';
        el.style.marginBottom = '';
        el.style.color = '';
        el.style.fontWeight = '';
        el.style.textDecoration = '';
      });
    } catch (_) {}
  }

  function findUpgradeInputInSlot(rowEl, baseInputEl) {
    if (!rowEl || typeof rowEl.querySelectorAll !== 'function') return null;
    const inputs = Array.from(rowEl.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea')).filter(
      inp => inp !== baseInputEl && !isOwnHelperEl(inp) && isVisible(inp) && (inp.getBoundingClientRect?.().width || 0) >= 150
    );
    return inputs[0] || null;
  }

  function isSlotUpgradedWithStock(slot, upgradedInStockCats, slotName) {
    // ต้องยืนยันจาก selectBestStockAutocompleteOption ว่าเลือกสินค้าที่มีสต็อก > 0 สำเร็จจริงเท่านั้น
    // ห้ามดูแค่ว่า input มีข้อความค้างอยู่ เพราะตอนค้นหาไม่เจอสต็อก (สต็อก 0) ข้อความค้นหายังค้างอยู่ในช่อง
    return Boolean(upgradedInStockCats instanceof Set && slotName && upgradedInStockCats.has(slotName));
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

    const styleRowGreenG1 = (rowEl, labelEl, baseInputEl, upgInputEl) => {
      if (!rowEl) return;
      rowEl.setAttribute('data-erp-stock-highlight', 'resolved');
      rowEl.style.backgroundColor = '#ecfdf5';
      rowEl.style.border = '1.5px solid #6ee7b7';
      rowEl.style.borderRadius = '10px';
      rowEl.style.padding = '8px 10px';
      rowEl.style.marginBottom = '6px';

      if (baseInputEl && !isOwnHelperEl(baseInputEl)) {
        baseInputEl.setAttribute('data-erp-stock-highlight', 'resolved');
        baseInputEl.style.border = '1px solid #d1d5db';
        baseInputEl.style.backgroundColor = '#f9fafb';
        baseInputEl.style.color = '#9ca3af';
        baseInputEl.style.fontWeight = '400';
        baseInputEl.style.textDecoration = 'line-through';
      }

      const targetUpg = upgInputEl || findUpgradeInputInSlot(rowEl, baseInputEl);
      if (targetUpg && !isOwnHelperEl(targetUpg)) {
        targetUpg.setAttribute('data-erp-stock-highlight', 'resolved');
        targetUpg.style.border = '1.5px solid #10b981';
        targetUpg.style.backgroundColor = '#ffffff';
        targetUpg.style.color = '#065f46';
        targetUpg.style.fontWeight = '600';
        targetUpg.style.textDecoration = '';
      }

      rowEl.querySelectorAll('[data-erp-stock-badge="1"]').forEach(b => b.remove());
      if (labelEl && labelEl.parentElement) {
        const badge = document.createElement('span');
        badge.dataset.erpHelper = '1';
        badge.setAttribute('data-erp-stock-badge', '1');
        badge.style.cssText = 'display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:1px 8px;border-radius:999px;background:#d1fae5;border:1px solid #a7f3d0;color:#047857;font-size:11px;font-weight:700;vertical-align:middle;';
        badge.textContent = '✓ อัพเกรดแล้ว · มีสต็อกพร้อมขาย';
        labelEl.insertAdjacentElement('afterend', badge);
      }
    };

    const styleRow = (rowEl, labelEl, inputEl, stock, resolvedByUpgrade = false) => {
      if (!rowEl) return;
      if (resolvedByUpgrade) {
        styleRowGreenG1(rowEl, labelEl, inputEl, null);
        return;
      }
      if (rowEl.getAttribute('data-erp-stock-highlight') === '0') return;
      const isOut = stock === 0;
      rowEl.setAttribute('data-erp-stock-highlight', String(stock));
      rowEl.style.backgroundColor = isOut ? '#fef2f2' : '#fefce8';
      rowEl.style.border = isOut ? '1.5px solid #fca5a5' : '1.5px solid #facc15';
      rowEl.style.borderRadius = '10px';
      rowEl.style.padding = '8px 10px';
      rowEl.style.marginBottom = '6px';

      if (inputEl && !isOwnHelperEl(inputEl)) {
        inputEl.setAttribute('data-erp-stock-highlight', String(stock));
        inputEl.style.border = isOut ? '1px solid #f87171' : '1px solid #facc15';
        inputEl.style.backgroundColor = '#ffffff';
        inputEl.style.color = isOut ? '#7f1d1d' : '#78350f';
        inputEl.style.fontWeight = '600';
      }

      if (labelEl && labelEl.parentElement && !rowEl.querySelector('[data-erp-stock-badge="1"]')) {
        const badge = document.createElement('span');
        badge.dataset.erpHelper = '1';
        badge.setAttribute('data-erp-stock-badge', '1');
        badge.style.cssText = isOut
          ? 'display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:1px 8px;border-radius:999px;background:#fee2e2;border:1px solid #fca5a5;color:#b91c1c;font-size:11px;font-weight:700;vertical-align:middle;'
          : 'display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:1px 8px;border-radius:999px;background:#fef08a;border:1px solid #facc15;color:#854d0e;font-size:11px;font-weight:700;vertical-align:middle;';
        badge.textContent = isOut ? '● สินค้าหมด (สต็อก 0)' : '● ใกล้หมด (เหลือ 1 ชิ้น)';
        labelEl.insertAdjacentElement('afterend', badge);
      }

      // ถ้าพนักงานกดเลือกสินค้าอัพเกรดที่มีสต็อก > 0 จาก dropdown ด้วยมือในภายหลัง ให้เปลี่ยนเป็น G1 เขียวอัตโนมัติ
      if (isOut && !rowEl.dataset.erpUpgradeWatchBound) {
        rowEl.dataset.erpUpgradeWatchBound = '1';
        let lastFocusedUpgInp = null;
        rowEl.addEventListener('focusin', (e) => {
          const target = e.target;
          if (target && target !== inputEl && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
            lastFocusedUpgInp = target;
          }
        });
        const onDocClick = (e) => {
          if (!rowEl.isConnected || rowEl.getAttribute('data-erp-stock-highlight') !== '0') {
            document.removeEventListener('mousedown', onDocClick, true);
            return;
          }
          if (!lastFocusedUpgInp || !rowEl.contains(lastFocusedUpgInp)) return;
          const optEl = e.target?.closest?.('[role="option"], li, [class*="option"], [class*="item"]');
          if (!optEl || rowEl.contains(optEl) || isOwnHelperEl(optEl)) return;
          const optText = normalizeThai(optEl.innerText || optEl.textContent || '').trim();
          if (!optText || optText.length > 260) return;
          const stockMatch = optText.match(/[-–—]\s*(\d+)\s*$/);
          const parsedOptStock = stockMatch ? parseInt(stockMatch[1], 10) : parseStockFromOptionTexts(optText);
          if (parsedOptStock !== null && parsedOptStock > 0) {
            setTimeout(() => {
              const liveVal = normalizeThai(lastFocusedUpgInp?.value || '').trim();
              if (liveVal) {
                styleRowGreenG1(rowEl, labelEl, inputEl, lastFocusedUpgInp);
              }
            }, 180);
          }
        };
        document.addEventListener('mousedown', onDocClick, true);
      }
    };

    const normProductKey = (s) => normalizeThai(s || '')
      .toLowerCase()
      .replace(/\s*[-–—]\s*\d+\s*$/, '')
      .replace(/\s*\((?:\d+\s*y(?:\s+onsite)?|lt)\)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const extraRows = findAdditionalProductRows();

    for (const alert of stockAlerts) {
      if (!alert || (alert.stock !== 0 && alert.stock !== 1)) continue;
      let matched = false;
      if (alert.name && extraRows.length > 0 && !alert.resolvedByUpgrade) {
        const targetNorm = normProductKey(alert.name);
        const targetTokens = targetNorm.replace(/[()[\],/]+/g, ' ').split(/\s+/).filter(t => t.length >= 3);
        const extraMatch = extraRows.find(r => {
          const val = normProductKey(r.inputEl?.value || r.inputEl?.innerText || '');
          if (!val) return false;
          if (val.includes(targetNorm) || targetNorm.includes(val)) return true;
          if (targetTokens.length >= 2) {
            const hits = targetTokens.filter(tk => val.includes(tk)).length;
            return hits >= Math.ceil(targetTokens.length * 0.65);
          }
          return false;
        });
        if (extraMatch?.rowEl) {
          styleRow(extraMatch.rowEl, extraMatch.labelEl, extraMatch.inputEl, alert.stock, false);
          matched = true;
        }
      }
      if (!matched) {
        const slotName = shortToIuSlot[String(alert.category || '').toUpperCase()] || '';
        if (slotName) {
          const slot = findIuSlotRowByCategory(slotName);
          if (slot?.rowEl) {
            styleRow(slot.rowEl, slot.labelEl, slot.inputEl, alert.stock, Boolean(alert.resolvedByUpgrade));
          }
        }
      }
    }
  }

  function removeIuSummaryCard() {
    clearIuStockRowHighlights();
    clearErrorFieldHighlights();
    removeIuErrorAlertModal();
    const old = document.getElementById('erp-iu-summary-card');
    if (old) old.remove();
  }

  function looksLikeAddressNotName(val) {
    const s = normalizeThai(val || '').replace(/\s+/g, ' ').trim();
    if (!s) return false;
    if (/^\d+(?:\/\d+)?(?:\s|$)/.test(s)) return true;
    if (/^\d{5,}$/.test(s.replace(/[-\s]/g, ''))) return true;
    if (/(?:^|\s)(?:หมู่\s*\d|ม\.\s*\d|ซ\.|ซอย\s|ถ\.|ถนน\s|ต\.|ตำบล|แขวง|อ\.|อำเภอ|เขต\s|จ\.|จังหวัด)/.test(s)) return true;
    return false;
  }

  function clearErrorFieldHighlights() {
    try {
      document.querySelectorAll('[data-erp-err-field="1"]').forEach(el => {
        el.removeAttribute('data-erp-err-field');
        el.style.removeProperty('border');
        el.style.removeProperty('background-color');
        el.style.removeProperty('box-shadow');
      });
    } catch (_) {}
  }

  function highlightErrorInput(el) {
    if (!el || typeof el.style === 'undefined') return;
    try {
      el.setAttribute('data-erp-err-field', '1');
      el.style.setProperty('border', '2px solid #dc2626', 'important');
      el.style.setProperty('background-color', '#fef2f2', 'important');
      el.style.setProperty('box-shadow', '0 0 0 3px rgba(220, 38, 38, 0.14)', 'important');
      if (!el.dataset.erpErrClearBound) {
        el.dataset.erpErrClearBound = '1';
        el.addEventListener('input', () => {
          el.removeAttribute('data-erp-err-field');
          el.style.removeProperty('border');
          el.style.removeProperty('background-color');
          el.style.removeProperty('box-shadow');
        }, { once: true });
      }
    } catch (_) {}
  }

  function removeIuErrorAlertModal() {
    const old = document.getElementById('erp-iu-error-modal');
    if (old) old.remove();
  }

  function showIuAppleToast(message) {
    if (typeof document === 'undefined' || !document.body || !message) return;
    const old = document.getElementById('erp-iu-apple-toast');
    if (old) old.remove();
    const toast = document.createElement('div');
    toast.id = 'erp-iu-apple-toast';
    toast.dataset.erpHelper = '1';
    toast.textContent = normalizeThai(String(message));
    toast.style.cssText = `
      position: fixed; bottom: 26px; left: 50%; transform: translateX(-50%) translateY(8px);
      z-index: 2147483647; background: rgba(29, 29, 31, 0.92);
      backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
      color: #ffffff; padding: 10px 20px; border-radius: 980px;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Noto Sans Thai", sans-serif;
      font-size: 13px; font-weight: 500; letter-spacing: -0.01em;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.22);
      opacity: 0; pointer-events: none;
      transition: opacity 0.18s ease, transform 0.18s ease;
    `;
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateX(-50%) translateY(0)';
    });
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(6px)';
      setTimeout(() => toast.remove(), 220);
    }, 2200);
  }

  function buildAdmetaSpecUrl(sbCode, isDiy = false) {
    const clean = String(sbCode || '').trim().toUpperCase();
    if (!clean) return '';
    return `https://admeta.me/admin/spec-builder-${isDiy ? 'diy' : 'v2'}/${encodeURIComponent(clean)}`;
  }

  function renderIuErrorAlertModal(issues = [], onFixApplied = null) {
    removeIuErrorAlertModal();
    if (!document.body || !Array.isArray(issues) || issues.length === 0) return;

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? ''));
    const fmtNum = (n) => formatNumberWithCommas(Math.round(Number(n) || 0));
    const classifyIssue = (item) => {
      const g = normalizeThai(item.group || '').trim();
      const f = normalizeThai(item.field || '').trim();
      const r = normalizeThai(item.reason || '').trim();

      if (/สต็อกหมด/.test(g) || /สต็อกหมด/.test(f)) {
        return {
          kind: 'red',
          tag: f && f !== 'สต็อกสินค้าหมด' ? `สต็อกหมด · ${f}` : 'สต็อกหมด',
          title: '',
          detail: r.replace(/\s*\(สต็อก\s*0\)\s*$/, '').trim() || r
        };
      }
      if (/^อัพเกรด\s+/i.test(f)) {
        const isNoStock = r.includes('ไม่พบสต็อก > 0');
        return {
          kind: 'amb',
          tag: f,
          title: isNoStock ? 'ไม่พบสต็อก > 0' : '',
          detail: r.replace(/\s*\(ไม่พบสต็อก\s*>\s*0\)\s*$/, '').trim() || r
        };
      }
      if (/ซ้ำ/.test(f)) {
        return { kind: 'red', tag: 'สินค้าซ้ำ', title: f, detail: r };
      }
      if (/ขาด|หายไป|ไม่ครบ/.test(f)) {
        return { kind: 'red', tag: 'สินค้าขาด', title: f, detail: r };
      }
      if (/เกิน/.test(f)) {
        return { kind: 'red', tag: 'สินค้าเกิน', title: f, detail: r };
      }
      if (/ยอด|ราคา/.test(f)) {
        return { kind: 'red', tag: 'ยอดไม่ตรง', title: f, detail: r };
      }
      if (/VAT|ใบกำกับภาษี/i.test(g)) {
        return { kind: 'amb', tag: 'VAT', title: f, detail: r };
      }
      if (/ลูกค้า/.test(g)) {
        return { kind: 'amb', tag: 'ลูกค้า', title: f, detail: r };
      }
      return {
        kind: 'amb',
        tag: g.length > 10 ? g.slice(0, 10) : (g || 'เช็ก'),
        title: f,
        detail: r
      };
    };

    const overlay = document.createElement('div');
    overlay.id = 'erp-iu-error-modal';
    overlay.dataset.erpHelper = '1';
    overlay.style.cssText = `
      position: fixed; inset: 0; z-index: 2147483647;
      background: rgba(15, 23, 42, 0.30); backdrop-filter: blur(2px);
      display: flex; align-items: center; justify-content: center; padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Thai", sans-serif;
      animation: erpF1BackdropIn 0.16s ease-out both;
    `;

    const animStyle = `
      <style>
        @keyframes erpF1BackdropIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes erpF1CardIn {
          from { opacity: 0; transform: translateY(10px) scale(0.985); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        #erp-iu-error-modal .erp-f1-card {
          background: #ffffff;
          border-radius: 12px;
          padding: 12px 16px;
          border: 1px solid #cfd6e1;
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.14);
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
          animation: erpF1CardIn 0.22s ease-out both;
        }
        #erp-iu-error-modal .erp-f1-card.is-jumpable { cursor: pointer; }
        #erp-iu-error-modal .erp-f1-card.is-jumpable:hover {
          transform: translateY(-1.5px);
          border-color: #94a3b8;
          box-shadow: 0 14px 32px rgba(15, 23, 42, 0.18);
        }
        #erp-iu-error-modal .m87-sheet {
          background: #fafafc;
          border: 0.5px solid rgba(0, 0, 0, 0.09);
          border-radius: 22px;
          padding: 25px 28px;
          box-shadow: 0 22px 52px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.05);
          color: #1d1d1f;
          animation: erpF1CardIn 0.22s ease-out both;
        }
        #erp-iu-error-modal .m87-ey {
          font-size: 13.5px; font-weight: 600; color: #86868b;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }
        #erp-iu-error-modal .m87-h2 {
          font-size: 20px; font-weight: 600; letter-spacing: -0.02em;
          color: #1d1d1f; margin: 3px 0 18px;
        }
        #erp-iu-error-modal .m87-cols {
          display: grid; grid-template-columns: 1fr 1fr; gap: 15px;
        }
        #erp-iu-error-modal .m87-box {
          border-radius: 16px; padding: 16px 19px;
        }
        #erp-iu-error-modal .m87-old {
          background: #ededf0; color: #6e6e73;
        }
        #erp-iu-error-modal .m87-new {
          background: #ffffff; color: #1d1d1f;
          border: 0.5px solid rgba(0, 0, 0, 0.08);
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.08);
        }
        #erp-iu-error-modal .m87-t {
          font-size: 13.5px; font-weight: 600; margin-bottom: 11px;
        }
        #erp-iu-error-modal .m87-row {
          display: flex; justify-content: space-between; align-items: baseline;
          font-size: 15.5px; padding: 8px 0; border-top: 0.5px solid #e5e5ea; gap: 10px;
          font-variant-numeric: tabular-nums;
        }
        #erp-iu-error-modal .m87-row:first-of-type { border-top: 0; }
        #erp-iu-error-modal .m87-err {
          color: #d70015; text-decoration: line-through; font-weight: 500;
        }
        #erp-iu-error-modal .m87-ft {
          display: flex; justify-content: space-between; align-items: center;
          gap: 12px; margin-top: 18px; flex-wrap: wrap;
        }
        #erp-iu-error-modal .m87-l4 b {
          display: block; font-size: 13.5px; font-weight: 600; color: #d70015;
        }
        #erp-iu-error-modal .m87-l4 span {
          display: block; font-size: 12px; color: #86868b; margin-top: 2px; font-variant-numeric: tabular-nums;
        }
        #erp-iu-error-modal .m87-gray {
          background: #e8e8ed; color: #1d1d1f; border: 0; border-radius: 980px;
          padding: 10px 20px; font-size: 14.5px; font-weight: 500; cursor: pointer; font-family: inherit;
        }
        #erp-iu-error-modal .m87-gray:hover { background: #dcdce2; }
        #erp-iu-error-modal .m87-dark {
          background: #1d1d1f; color: #ffffff; border: 0; border-radius: 980px;
          padding: 10px 22px; font-size: 14.5px; font-weight: 500; cursor: pointer; font-family: inherit;
        }
        #erp-iu-error-modal .m87-dark:hover { background: #333336; }
        #erp-iu-error-modal .erp-f1-arrow {
          border: none; background: transparent; color: #94a3b8;
          font-size: 16px; font-weight: 700; padding: 0 3px; cursor: pointer; flex-shrink: 0; line-height: 1;
        }
        #erp-iu-error-modal .erp-f1-ok {
          padding: 8px 22px; border-radius: 8px; border: 1px solid #18181b;
          background: #18181b; color: #ffffff; font-size: 13px; font-weight: 600;
          cursor: pointer; box-shadow: 0 6px 16px rgba(15, 23, 42, 0.2);
          font-family: inherit;
          animation: erpF1CardIn 0.22s ease-out both;
        }
        #erp-iu-error-modal .erp-f1-ok:hover { background: #27272a; }
      </style>
    `;

    const cardsHtml = issues.map((item, idx) => {
      const delayMs = Math.min(idx * 45, 360);
      if (item && item.priceFix) {
        const pf = item.priceFix;
        const curTot = pf.currentTotal ?? 0;
        const curDep = pf.currentDeposit ?? 0;
        const curCod = pf.currentCod ?? 0;
        const sugTot = pf.suggestedTotal ?? curTot;
        const sugDep = pf.suggestedDeposit ?? curDep;
        const sugCod = pf.suggestedCod ?? curCod;
        const totChanged = Math.abs(sugTot - curTot) > 1;
        const depChanged = Math.abs(sugDep - curDep) > 1;
        const codChanged = Math.abs(sugCod - curCod) > 1;
        const eyebrowText = pf.sbCode || pf.customerName || 'ตรวจสอบยอดก่อนบันทึก';
        const sbLink = pf.sbCode ? buildAdmetaSpecUrl(pf.sbCode, Boolean(pf.isDiyBuild)) : '';
        const eyebrowHtml = sbLink
          ? `<a href="${esc(sbLink)}" target="_blank" rel="noopener noreferrer" class="m87-ey" style="text-decoration:none;color:#0066cc;" title="เปิดสเปกบน Admeta">${esc(pf.sbCode)} ↗</a>`
          : `<div class="m87-ey">${esc(eyebrowText)}</div>`;
        const rightTitle = pf.hasTotalMismatch ? 'ที่ถูกต้อง (บวกสินค้าจริง)' : 'ที่ถูกต้อง';
        const errCount = [totChanged, depChanged, codChanged].filter(Boolean).length || 1;
        const l4Sub = pf.hasTotalMismatch
          ? `บวกสินค้าจริง ฿${fmtNum(sugTot)} หักมัดจำ ฿${fmtNum(sugDep)}`
          : `ยอดรวม ฿${fmtNum(sugTot)} หักมัดจำ ฿${fmtNum(sugDep)}`;
        return `
          <div class="m87-sheet" data-fix-card="${idx}" style="animation-delay:${delayMs}ms;">
            ${eyebrowHtml}
            <div class="m87-h2">เทียบยอดเดิมกับยอดที่ถูกต้อง</div>
            <div class="m87-cols">
              <div class="m87-box m87-old">
                <div class="m87-t">บนฟอร์มตอนนี้</div>
                <div class="m87-row"><span>ราคารวม</span><span class="${totChanged ? 'm87-err' : ''}">฿${esc(fmtNum(curTot))}</span></div>
                <div class="m87-row"><span>มัดจำ</span><span class="${depChanged ? 'm87-err' : ''}">฿${esc(fmtNum(curDep))}</span></div>
                <div class="m87-row"><span>ปลายทาง</span><span class="${codChanged ? 'm87-err' : ''}">฿${esc(fmtNum(curCod))}</span></div>
              </div>
              <div class="m87-box m87-new">
                <div class="m87-t">${esc(rightTitle)}</div>
                <div class="m87-row"><span>ราคารวม</span><b${totChanged ? ' style="color:#1d1d1f;"' : ''}>฿${esc(fmtNum(sugTot))}</b></div>
                <div class="m87-row"><span>มัดจำ</span><b${depChanged ? ' style="color:#0071e3;"' : ''}>฿${esc(fmtNum(sugDep))}</b></div>
                <div class="m87-row"><span>ปลายทาง</span><b${codChanged ? ' style="color:#0071e3;"' : ''}>฿${esc(fmtNum(sugCod))}</b></div>
              </div>
            </div>
            <div class="m87-ft">
              <div class="m87-l4">
                <b>พบยอดไม่ถูกต้อง ${errCount} ช่อง</b>
                <span>${esc(l4Sub)}</span>
              </div>
              <div style="display:flex;gap:10px;">
                <button type="button" class="m87-gray" data-close-fix="${idx}">ปิด</button>
                <button type="button" class="m87-dark" data-apply-fix="${idx}">แก้เป็นฝั่งขวา</button>
              </div>
            </div>
          </div>
        `;
      }

      const meta = classifyIssue(item);
      const hasTarget = Boolean(item.inputEl);
      const tagStyle = meta.kind === 'red'
        ? 'color:#b91c1c;background:#fee2e2;'
        : 'color:#c2410c;background:#ffedd5;';
      const fullTooltip = `${meta.tag}${meta.title ? ' ' + meta.title : ''}${meta.detail ? ' — ' + meta.detail : ''}`;
      return `
        <div class="erp-f1-card${hasTarget ? ' is-jumpable' : ''}" ${hasTarget ? `data-jump-row="${idx}"` : ''} title="${esc(fullTooltip)}" style="animation-delay:${delayMs}ms;">
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
              <span style="display:inline-flex;align-items:center;font-size:11.5px;font-weight:700;padding:3px 8px;border-radius:6px;white-space:nowrap;${tagStyle}">${esc(meta.tag)}</span>
              ${meta.title ? `<span style="font-size:13.5px;font-weight:700;color:#0f172a;">${esc(meta.title)}</span>` : ''}
            </div>
            ${meta.detail ? `<div style="font-size:13px;color:#475569;margin-top:4px;line-height:1.4;word-break:break-word;">${esc(meta.detail)}</div>` : ''}
          </div>
          ${hasTarget ? `<button type="button" class="erp-f1-arrow" data-jump-idx="${idx}" title="ไปที่ช่องนี้">→</button>` : ''}
        </div>
      `;
    }).join('');

    const hasOnlySingleFixCard = issues.length === 1 && Boolean(issues[0]?.priceFix);
    const hasAnyFixCard = issues.some(it => Boolean(it?.priceFix));
    const btnDelayMs = Math.min(issues.length * 45 + 20, 420);
    overlay.innerHTML = `
      ${animStyle}
      <div style="width:100%;max-width:${hasAnyFixCard ? '648px' : '560px'};max-height:88vh;display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;flex-direction:column;gap:12px;overflow-y:auto;padding:4px;">
          ${cardsHtml}
        </div>
        ${hasOnlySingleFixCard ? '' : `
        <div style="display:flex;justify-content:center;margin-top:2px;">
          <button type="button" id="erp-err-modal-ok" class="erp-f1-ok" style="animation-delay:${btnDelayMs}ms;">ปิดหน้าต่าง (${issues.length})</button>
        </div>`}
      </div>
    `;

    const closeModal = () => {
      document.removeEventListener('keydown', onEsc);
      overlay.remove();
    };
    const onEsc = (e) => { if (e.key === 'Escape') closeModal(); };
    document.addEventListener('keydown', onEsc);

    const jumpToIssue = (idx) => {
      const target = issues[idx]?.inputEl;
      closeModal();
      if (target && target.isConnected !== false) {
        target.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        setTimeout(() => { try { target.focus(); } catch (_) {} }, 180);
      }
    };

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
    overlay.querySelector('#erp-err-modal-x')?.addEventListener('click', closeModal);
    overlay.querySelector('#erp-err-modal-ok')?.addEventListener('click', closeModal);
    const handleFixDone = (idx, pf, useDiscount) => {
      const cardEl = overlay.querySelector(`[data-fix-card="${idx}"]`);
      if (cardEl) cardEl.remove();
      if (typeof onFixApplied === 'function') {
        try { onFixApplied(pf, useDiscount); } catch (_) {}
      }
      const remaining = overlay.querySelectorAll('.erp-f1-card, .m87-sheet').length;
      if (remaining === 0) {
        closeModal();
      } else {
        const okBtn = overlay.querySelector('#erp-err-modal-ok');
        if (okBtn) okBtn.textContent = `ปิดหน้าต่าง (${remaining})`;
      }
    };
    overlay.querySelectorAll('button[data-apply-fix]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.applyFix, 10);
        const pf = issues[idx]?.priceFix;
        if (!pf) return;
        applyPaymentFixToForm(pf, null, false);
        showIuAppleToast(
          pf.hasTotalMismatch
            ? `อัปเดตแล้ว · ราคารวม ฿${fmtNum(pf.suggestedTotal)} / ปลายทาง ฿${fmtNum(pf.suggestedCod)}`
            : `อัปเดตแล้ว · ${pf.targetFieldLabel} ฿${fmtNum(pf.suggestedValue)}`
        );
        handleFixDone(idx, pf, false);
      });
    });
    overlay.querySelectorAll('button[data-apply-disc]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.applyDisc, 10);
        const pf = issues[idx]?.priceFix;
        if (!pf) return;
        applyPaymentFixToForm(pf, null, true);
        handleFixDone(idx, pf, true);
      });
    });
    overlay.querySelectorAll('button[data-close-fix]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.closeFix, 10);
        const cardEl = overlay.querySelector(`[data-fix-card="${idx}"]`);
        if (cardEl) cardEl.remove();
        const remaining = overlay.querySelectorAll('.erp-f1-card, .m87-sheet').length;
        if (remaining === 0) closeModal();
      });
    });
    overlay.querySelectorAll('button[data-jump-idx]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        jumpToIssue(parseInt(btn.dataset.jumpIdx, 10));
      });
    });
    overlay.querySelectorAll('[data-jump-row]').forEach(row => {
      row.addEventListener('click', () => {
        jumpToIssue(parseInt(row.dataset.jumpRow, 10));
      });
    });

    document.body.appendChild(overlay);
  }

  function isOwnHelperEl(el) {
    if (!el || typeof el.closest !== 'function') return false;
    return Boolean(el.closest('[data-erp-helper="1"], #erp-iu-summary-card, #erp-iu-error-modal, #chat-order-helper-box, #chat-form-paste-box'));
  }

  function renderIuVerificationSummary(order, warnings = [], stockAlerts = []) {
    removeIuSummaryCard();
    if (!document.body || !order) return;

    const cleanWarnings = Array.isArray(warnings) ? warnings.map(w => normalizeThai(w)).filter(Boolean) : [];
    const alerts = Array.isArray(stockAlerts) ? stockAlerts : [];
    applyIuStockRowHighlights(alerts);
    const outOfStockItems = alerts.filter(a => a && a.stock === 0 && !a.resolvedByUpgrade);
    const lowStockItems = alerts.filter(a => a && a.stock === 1 && !a.resolvedByUpgrade);
    const hasOutOfStock = outOfStockItems.length > 0;
    const hasWarnings = cleanWarnings.length > 0;
    const accent = hasOutOfStock ? '#dc2626' : (hasWarnings ? '#e65100' : '#00897b');
    const bgTint = hasOutOfStock ? '#fef2f2' : (hasWarnings ? '#fff8f1' : '#f0fdf9');
    const admetaCount = Number(order.admetaUpgradesCount) || 0;
    const modeLabel = order.isDiyBuild
      ? 'จัดสเปกเอง (DIY)'
      : (order.isSeparateItem ? 'สินค้าแยกชิ้น' : (order.setCode || 'โปรคอมเซต'));
    const vatLabel = order.vat?.hasVat
      ? (order.vat.isJuristic ? 'VAT นิติบุคคล' : 'VAT บุคคลธรรมดา')
      : '';
    const customerName = normalizeThai(
      [order.firstName, order.lastName].filter(Boolean).join(' ') || order.contactName || '-'
    );

    const card = document.createElement('div');
    card.id = 'erp-iu-summary-card';
    card.dataset.erpHelper = '1';

    let targetCol = null;
    const extraInfoLabel = Array.from(document.querySelectorAll('div, span, p, label, h3, h4')).find(el => {
      if (isOwnHelperEl(el)) return false;
      const t = normalizeThai(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t !== 'ข้อมูลเพิ่มเติม') return false;
      return isVisible(el) && !Array.from(el.children || []).some(
        ch => normalizeThai(ch.innerText || ch.textContent || '').replace(/\s+/g, ' ').trim() === 'ข้อมูลเพิ่มเติม'
      );
    });
    if (extraInfoLabel) {
      let cur = extraInfoLabel.parentElement;
      for (let depth = 0; depth < 5 && cur && cur !== document.body; depth++) {
        const txt = normalizeThai(cur.innerText || '');
        if (txt.includes('ราคาคอมเซ็ตปกติ') || txt.includes('ราคารวมทั้งหมด')) break;
        const r = cur.getBoundingClientRect();
        if (r.width >= 300 && r.height >= 40 && r.height <= 320) {
          targetCol = cur;
        }
        cur = cur.parentElement;
      }
    }

    const cardBorder = hasOutOfStock ? '1px solid #dc2626' : '0.5px solid rgba(0, 0, 0, 0.09)';
    const baseStyle = `
      z-index: 50;
      max-width: 410px;
      background: #ffffff;
      border: ${cardBorder};
      border-radius: 16px;
      padding: 12px 15px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "Noto Sans Thai", sans-serif;
      font-size: 12.5px;
      line-height: 1.45;
      color: #1d1d1f;
    `;

    if (targetCol) {
      const colWidth = targetCol.getBoundingClientRect().width;
      if (colWidth >= 520) {
        try {
          if (window.getComputedStyle(targetCol).position === 'static') {
            targetCol.style.position = 'relative';
          }
        } catch (_) {}
        card.style.cssText = `${baseStyle} position: absolute; top: 4px; right: 12px;`;
      } else {
        card.style.cssText = `${baseStyle} margin-top: 12px;`;
      }
    } else {
      card.style.cssText = `${baseStyle} position: fixed; bottom: 88px; left: 36%; z-index: 2147483646;`;
    }

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? ''));
    const channelBadge = `<span style="background:#f2f2f7;color:#1d1d1f;padding:2px 8px;border-radius:980px;font-weight:600;font-size:11px;">${esc(order.channel || 'Facebook')}</span>`;
    const sbHref = order.sbCode ? buildAdmetaSpecUrl(order.sbCode, Boolean(order.isDiyBuild)) : '';
    const sbBadge = order.sbCode
      ? `<a href="${esc(sbHref)}" target="_blank" rel="noopener noreferrer" title="คลิกเพื่อเปิดสเปค ${esc(order.sbCode)} บน Admeta" style="color:#0066cc;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;font-size:11px;text-decoration:none;">${esc(order.sbCode)} ↗</a>`
      : '';
    const vatBadge = vatLabel
      ? `<span style="background:#f2f2f7;color:#6e6e73;padding:2px 7px;border-radius:980px;font-weight:600;font-size:10.5px;">${esc(vatLabel)}</span>`
      : '';

    const payBreakdown = (order.codAmount && order.codAmount !== '0')
      ? ` <span style="color:#6e6e73;font-size:11.5px;font-variant-numeric:tabular-nums;">(มัดจำ ฿${esc(order.depositAmount || '0')} / ปลายทาง ฿${esc(order.codAmount)})</span>`
      : (order.depositAmount && order.depositAmount !== order.totalAmount
          ? ` <span style="color:#6e6e73;font-size:11.5px;font-variant-numeric:tabular-nums;">(มัดจำ ฿${esc(order.depositAmount)})</span>`
          : '');

    const renderStockCategoryChips = (items, badgeBg, badgeColor) => items.map(i => {
      const label = i.category || i.name;
      return `<span title="${esc(i.name || label)}" style="display:inline-block;background:${badgeBg};color:${badgeColor};padding:1px 7px;border-radius:980px;font-size:11px;font-weight:600;margin-left:4px;vertical-align:middle;">${esc(label)}</span>`;
    }).join('');

    const outOfStockBlock = outOfStockItems.length > 0
      ? `<div style="margin-top:6px;padding:6px 10px;border-radius:10px;background:#fff5f5;color:#d70015;font-size:11.5px;font-weight:600;line-height:1.6;">สินค้าหมด (${outOfStockItems.length}):${renderStockCategoryChips(outOfStockItems, '#ffe4e6', '#b91c1c')}</div>`
      : '';

    const lowStockBlock = lowStockItems.length > 0
      ? `<div style="margin-top:6px;padding:6px 10px;border-radius:10px;background:#f5f5f7;color:#92400e;font-size:11.5px;font-weight:600;line-height:1.6;">สต็อกใกล้หมด (${lowStockItems.length}):${renderStockCategoryChips(lowStockItems, '#fef3c7', '#92400e')}</div>`
      : '';

    const statusDotColor = hasOutOfStock ? '#d70015' : (hasWarnings ? '#c2410c' : '#15803d');
    const statusLine = hasWarnings
      ? `<div style="color:${statusDotColor};font-weight:600;font-size:12px;">เช็กก่อนบันทึก: ${esc(cleanWarnings.join(' • '))}</div>`
      : `<div style="color:#15803d;font-weight:600;font-size:12px;">กรอกครบพร้อมบันทึก${admetaCount > 0 ? ` (${admetaCount} รายการจาก Admeta)` : ''}</div>`;

    card.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:5px;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${channelBadge}
          <strong style="font-size:13px;color:#1d1d1f;letter-spacing:-0.01em;">${esc(customerName)}</strong>
          ${sbBadge}
          ${vatBadge}
        </div>
        <button type="button" id="erp-iu-summary-close" style="border:none;background:transparent;color:#86868b;font-size:17px;line-height:1;cursor:pointer;padding:0 2px;">×</button>
      </div>
      <div style="color:#424245;font-variant-numeric:tabular-nums;">
        <span>${esc(modeLabel)}</span>
        ${order.totalAmount ? ` • <strong style="color:#1d1d1f;">฿${esc(order.totalAmount)}</strong>${payBreakdown}` : ''}
      </div>
      ${outOfStockBlock}
      ${lowStockBlock}
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px;padding-top:8px;border-top:0.5px solid #e5e5ea;">
        <div style="flex:1;min-width:0;">${statusLine}</div>
        <button type="button" id="erp-iu-summary-recheck" style="flex-shrink:0;border:0;background:#e8e8ed;color:#1d1d1f;border-radius:980px;padding:5px 12px;font-size:11.5px;font-weight:600;cursor:pointer;font-family:inherit;white-space:nowrap;">ตรวจสอบยอด</button>
      </div>
    `;

    (targetCol || document.body).appendChild(card);
    const closeBtn = card.querySelector('#erp-iu-summary-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => card.remove());
    }
    const recheckBtn = card.querySelector('#erp-iu-summary-recheck');
    if (recheckBtn) {
      recheckBtn.addEventListener('click', () => {
        showIuRecheckSummaryModalW3A(order, stockAlerts);
      });
    }
  }

  function collectLiveIuAuditSummary(order, stockAlerts = activeStockAlerts) {
    const safeOrder = order || {};
    const customerName = normalizeThai(
      [safeOrder.firstName, safeOrder.lastName].filter(Boolean).join(' ') ||
      safeOrder.contactName ||
      'ลูกค้า'
    );
    const sbCode = String(safeOrder.sbCode || '').trim().toUpperCase();

    const chatTotal = parseNumericAmount(safeOrder.totalAmount || 0);
    const chatCod = parseNumericAmount(safeOrder.codAmount || 0);
    const hasExplicitDeposit = safeOrder.depositAmount !== undefined && safeOrder.depositAmount !== null && String(safeOrder.depositAmount).trim() !== '';
    const chatDeposit = hasExplicitDeposit
      ? parseNumericAmount(safeOrder.depositAmount)
      : (chatCod > 0 ? Math.max(0, chatTotal - chatCod) : chatTotal);

    let formTotal = 0;
    let formDeposit = 0;
    let formCod = 0;
    try {
      const totalInp = findInputSmart('ราคารวมทั้งหมด', '', 0);
      const depositInp = findInputSmart('จ่ายมัดจำ', '', 0);
      const codInp = findInputSmart('เก็บปลายทาง', '', 0);
      formTotal = totalInp ? parseNumericAmount(totalInp.value || 0) : 0;
      formDeposit = depositInp ? parseNumericAmount(depositInp.value || 0) : 0;
      formCod = codInp ? parseNumericAmount(codInp.value || 0) : 0;
      if (formTotal <= 0) {
        const sub = readDisplayedAmountByLabel('รวมราคาสินค้า') || 0;
        const ship = readDisplayedAmountByLabel('ค่าส่ง') || 0;
        if (sub > 0) formTotal = sub + ship;
      }
    } catch (_) {}

    const liveWarnings = [];
    const liveIssues = [];
    try {
      if (order) auditFilledOrderOnForm(order, liveWarnings, liveIssues);
    } catch (_) {}

    const alertsList = Array.isArray(stockAlerts) ? stockAlerts : [];
    const outOfStock = alertsList.filter(a => a && a.level === 'out');

    const fmtAmt = (n) => formatNumberWithCommas(Math.round(Number(n) || 0));
    const fmtDiff = (formVal, chatVal) => {
      const delta = Math.round(formVal - chatVal);
      if (Math.abs(delta) <= 1) return { ok: true, status: 'ตรงกัน' };
      return { ok: false, status: `${delta > 0 ? '+' : '-'}${formatNumberWithCommas(Math.abs(delta))}` };
    };

    const totalChk = chatTotal > 0 ? fmtDiff(formTotal, chatTotal) : { ok: true, status: 'ปกติ' };
    const depChk = (chatTotal > 0 || chatDeposit > 0) ? fmtDiff(formDeposit, chatDeposit) : { ok: true, status: 'ปกติ' };
    const codChk = (chatTotal > 0 || chatCod > 0) ? fmtDiff(formCod, chatCod) : { ok: true, status: 'ปกติ' };

    const livePriceFix = (totalChk.ok || chatTotal <= 0)
      ? computePaymentFixSuggestion(order, {
          formTotal: formTotal || chatTotal,
          formDeposit,
          formCod
        })
      : null;

    const itemOnlyWarnings = liveWarnings.filter(w => !/ช่องราคารวมทั้งหมด|ยอดสินค้าบนฟอร์ม|ยอดคำนวณฟอร์ม/.test(w));
    const mathOnlyWarnings = liveWarnings.filter(w => /ยอดสินค้าบนฟอร์ม|ยอดคำนวณฟอร์ม/.test(w));

    let itemOk = true;
    let itemFormText = 'ครบถ้วน';
    let itemStatusText = 'ปกติ';
    if (outOfStock.length > 0) {
      itemOk = false;
      const tags = outOfStock.map(x => x.category || x.name).filter(Boolean).slice(0, 2).join(', ');
      itemFormText = `ขาด ${tags || `${outOfStock.length} รายการ`}`;
      itemStatusText = 'สต็อกหมด';
    } else if (itemOnlyWarnings.length > 0) {
      itemOk = false;
      itemFormText = `พบ ${itemOnlyWarnings.length} รายการ`;
      itemStatusText = 'ตรวจสอบ';
    }

    const effectiveTotalOk = totalChk.ok && mathOnlyWarnings.length === 0;
    const effectiveTotalStatus = !totalChk.ok
      ? totalChk.status
      : (mathOnlyWarnings.length > 0 ? 'ยอดคำนวณต่าง' : totalChk.status);

    let effectiveCodOk = codChk.ok;
    let effectiveCodStatus = codChk.status;
    let effectiveDepOk = depChk.ok;
    let effectiveDepStatus = depChk.status;
    let effectiveTotalOkFinal = effectiveTotalOk;
    let effectiveTotalStatusFinal = effectiveTotalStatus;
    if (livePriceFix) {
      if (livePriceFix.hasTotalMismatch) {
        effectiveTotalOkFinal = false;
        effectiveTotalStatusFinal = `ควรเป็น ${fmtAmt(livePriceFix.suggestedTotal)}`;
      }
      if (livePriceFix.type === 'cod' || livePriceFix.type === 'total_and_cod') {
        effectiveCodOk = false;
        effectiveCodStatus = `ควรเป็น ${fmtAmt(livePriceFix.suggestedCod)}`;
      } else if (livePriceFix.type === 'deposit') {
        effectiveDepOk = false;
        effectiveDepStatus = `ควรเป็น ${fmtAmt(livePriceFix.suggestedDeposit)}`;
      }
      liveWarnings.push(
        normalizeThai(
          livePriceFix.hasTotalMismatch
            ? `ยอดรวมคำนวณจริง (${fmtAmt(livePriceFix.suggestedTotal)}) ≠ ฟอร์ม (${fmtAmt(formTotal || chatTotal)}) — ควรเก็บปลายทาง ${fmtAmt(livePriceFix.suggestedCod)}`
            : `มัดจำ+ปลายทาง (${fmtAmt(formDeposit + formCod)}) ≠ ยอดรวม (${fmtAmt(formTotal || chatTotal)}) — ควร${livePriceFix.targetFieldLabel} ${fmtAmt(livePriceFix.suggestedValue)}`
        )
      );
    }

    const rows = [
      {
        label: 'ราคารวมทั้งหมด',
        chatText: chatTotal > 0 ? fmtAmt(chatTotal) : '-',
        formText: formTotal > 0 ? fmtAmt(formTotal) : '0',
        statusText: effectiveTotalStatusFinal,
        ok: effectiveTotalOkFinal
      },
      {
        label: 'จ่ายมัดจำ',
        chatText: fmtAmt(chatDeposit),
        formText: fmtAmt(formDeposit),
        statusText: effectiveDepStatus,
        ok: effectiveDepOk
      },
      {
        label: 'เก็บปลายทาง',
        chatText: fmtAmt(chatCod),
        formText: fmtAmt(formCod),
        statusText: effectiveCodStatus,
        ok: effectiveCodOk
      },
      {
        label: 'รายการสินค้า / สต็อก',
        chatText: 'ครบ',
        formText: itemFormText,
        statusText: itemStatusText,
        ok: itemOk
      }
    ];

    const issueCount = rows.filter(r => !r.ok).length;
    return {
      ok: issueCount === 0,
      issueCount,
      rows,
      warnings: liveWarnings,
      outOfStock,
      priceFix: livePriceFix,
      customerName,
      sbCode,
      checkedAt: Date.now()
    };
  }

  function showIuRecheckSummaryModalW3A(order, stockAlerts = activeStockAlerts) {
    if (typeof document === 'undefined' || !document.body) return;
    const old = document.getElementById('erp-iu-recheck-modal');
    if (old) old.remove();

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? ''));
    const overlay = document.createElement('div');
    overlay.id = 'erp-iu-recheck-modal';
    overlay.dataset.erpHelper = '1';
    overlay.style.cssText = `
      position: fixed; inset: 0; z-index: 2147483647;
      background: rgba(15, 23, 42, 0.34);
      display: flex; align-items: center; justify-content: center; padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Thai", sans-serif;
    `;

    const closeModal = () => {
      document.removeEventListener('keydown', onKey);
      overlay.remove();
    };
    const onKey = (e) => { if (e.key === 'Escape') closeModal(); };
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });

    const renderBody = () => {
      const summary = collectLiveIuAuditSummary(order, stockAlerts);
      const pf = summary.priceFix;
      const totRow = summary.rows[0] || {};
      const depRow = summary.rows[1] || {};
      const codRow = summary.rows[2] || {};
      const itemRow = summary.rows[3] || {};

      const rightTotText = pf ? formatNumberWithCommas(pf.suggestedTotal) : (totRow.chatText || totRow.formText || '0');
      const rightDepText = pf ? formatNumberWithCommas(pf.suggestedDeposit) : (depRow.chatText || depRow.formText || '0');
      const rightCodText = pf ? formatNumberWithCommas(pf.suggestedCod) : (codRow.chatText || codRow.formText || '0');
      const rightTitle = pf && pf.hasTotalMismatch
        ? 'ที่ถูกต้อง (บวกสินค้าจริง)'
        : (summary.ok ? 'ยอดที่ตรวจสอบแล้ว' : 'ที่ถูกต้อง');

      const extraItemLines = [];
      if (summary.outOfStock.length > 0) {
        extraItemLines.push(`สินค้าหมดสต็อก: ${summary.outOfStock.map(x => x.category || x.name).join(', ')}`);
      }
      for (const w of summary.warnings) {
        if (/ยอดรวมคำนวณจริง|มัดจำ\+ปลายทาง/.test(w)) continue;
        if (!extraItemLines.includes(w)) extraItemLines.push(w);
      }

      const detailsHtml = extraItemLines.length > 0
        ? `<div class="wa-notes">${extraItemLines.map(d => `<div>• ${esc(d)}</div>`).join('')}</div>`
        : '';

      const l4Title = summary.ok
        ? 'ตรวจสอบครบทุกจุดแล้ว'
        : (pf ? `พบยอดไม่ถูกต้อง ${summary.issueCount} ช่อง` : `พบ ${summary.issueCount} จุดที่ต้องตรวจสอบ`);
      const l4Sub = summary.ok
        ? 'ยอดเงินและรายการสินค้าตรงกันพร้อมบันทึก'
        : (pf
            ? (pf.hasTotalMismatch
                ? `บวกสินค้าจริง ฿${rightTotText} หักมัดจำ ฿${rightDepText}`
                : `ยอดรวม ฿${rightTotText} หักมัดจำ ฿${rightDepText}`)
            : (extraItemLines[0] || 'กรุณาตรวจสอบรายละเอียดก่อนกดบันทึก'));

      overlay.innerHTML = `
        <style>
          #erp-iu-recheck-modal .wa {
            background: #fafafc;
            border: 0.5px solid rgba(0, 0, 0, 0.09);
            border-radius: 22px;
            padding: 25px 28px;
            box-shadow: 0 22px 52px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.05);
            width: 100%;
            max-width: 648px;
            color: #1d1d1f;
          }
          #erp-iu-recheck-modal .wa-ey {
            font-size: 13.5px;
            font-weight: 600;
            color: #86868b;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          }
          #erp-iu-recheck-modal .wa-hd {
            font-size: 20px;
            font-weight: 600;
            letter-spacing: -0.02em;
            color: #1d1d1f;
            margin: 3px 0 18px;
          }
          #erp-iu-recheck-modal .wa-cols {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 15px;
          }
          #erp-iu-recheck-modal .wa-box {
            border-radius: 16px;
            padding: 16px 19px;
          }
          #erp-iu-recheck-modal .wa-old {
            background: #ededf0;
            color: #6e6e73;
          }
          #erp-iu-recheck-modal .wa-new {
            background: #ffffff;
            color: #1d1d1f;
            border: 0.5px solid rgba(0, 0, 0, 0.08);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.08);
          }
          #erp-iu-recheck-modal .wa-t {
            font-size: 13.5px;
            font-weight: 600;
            margin-bottom: 11px;
          }
          #erp-iu-recheck-modal .wa-row {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            font-size: 15.5px;
            padding: 8px 0;
            border-top: 0.5px solid #e5e5ea;
            gap: 10px;
            font-variant-numeric: tabular-nums;
          }
          #erp-iu-recheck-modal .wa-row:first-of-type { border-top: 0; }
          #erp-iu-recheck-modal .wa-err {
            color: #d70015;
            text-decoration: line-through;
            font-weight: 500;
          }
          #erp-iu-recheck-modal .wa-notes {
            margin-top: 12px;
            padding: 10px 14px;
            background: #ededf0;
            border-radius: 11px;
            font-size: 12.5px;
            color: #6e6e73;
            line-height: 1.5;
            max-height: 110px;
            overflow-y: auto;
          }
          #erp-iu-recheck-modal .wa-ft {
            margin-top: 18px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 12px;
            flex-wrap: wrap;
          }
          #erp-iu-recheck-modal .wa-btn {
            border-radius: 980px;
            padding: 10px 20px;
            font-size: 14.5px;
            font-weight: 500;
            cursor: pointer;
            font-family: inherit;
            border: 0;
          }
          #erp-iu-recheck-modal .wa-sec {
            background: #e8e8ed;
            color: #1d1d1f;
          }
          #erp-iu-recheck-modal .wa-sec:hover { background: #dcdce2; }
          #erp-iu-recheck-modal .wa-pri {
            background: #1d1d1f;
            color: #ffffff;
            padding: 10px 22px;
          }
          #erp-iu-recheck-modal .wa-pri:hover { background: #333336; }
        </style>
        <div class="wa">
          ${summary.sbCode
            ? `<a href="${esc(buildAdmetaSpecUrl(summary.sbCode, Boolean(order?.isDiyBuild)))}" target="_blank" rel="noopener noreferrer" class="wa-ey" style="text-decoration:none;color:#0066cc;" title="เปิดสเปกบน Admeta">${esc(summary.sbCode)} ↗</a>`
            : `<div class="wa-ey">ONE CLICK ERP</div>`}
          <div class="wa-hd">สรุปตรวจสอบก่อนบันทึก • ${esc(summary.customerName)}</div>
          <div class="wa-cols">
            <div class="wa-box wa-old">
              <div class="wa-t">บนฟอร์มตอนนี้</div>
              <div class="wa-row"><span>ราคารวม</span><span class="${totRow.ok ? '' : 'wa-err'}">฿${esc(totRow.formText || '0')}</span></div>
              <div class="wa-row"><span>มัดจำ</span><span class="${depRow.ok ? '' : 'wa-err'}">฿${esc(depRow.formText || '0')}</span></div>
              <div class="wa-row"><span>ปลายทาง</span><span class="${codRow.ok ? '' : 'wa-err'}">฿${esc(codRow.formText || '0')}</span></div>
              <div class="wa-row"><span>สินค้า / สต็อก</span><span style="${itemRow.ok ? '' : 'color:#d70015;font-weight:600;'}">${esc(itemRow.formText || 'ครบถ้วน')}</span></div>
            </div>
            <div class="wa-box wa-new">
              <div class="wa-t">${esc(rightTitle)}</div>
              <div class="wa-row"><span>ราคารวม</span><b>฿${esc(rightTotText)}</b></div>
              <div class="wa-row"><span>มัดจำ</span><b${!depRow.ok ? ' style="color:#0071e3;"' : ''}>฿${esc(rightDepText)}</b></div>
              <div class="wa-row"><span>ปลายทาง</span><b${!codRow.ok ? ' style="color:#0071e3;"' : ''}>฿${esc(rightCodText)}</b></div>
              <div class="wa-row"><span>สินค้า / สต็อก</span><b style="color:${itemRow.ok ? '#15803d' : '#d70015'};">${esc(itemRow.ok ? 'ครบถ้วน' : itemRow.statusText)}</b></div>
            </div>
          </div>
          ${detailsHtml}
          <div class="wa-ft">
            <div style="min-width:0;">
              <b style="display:block;font-size:13.5px;font-weight:600;color:${summary.ok ? '#15803d' : '#d70015'};">${esc(l4Title)}</b>
              <span style="display:block;font-size:12px;color:#86868b;margin-top:2px;font-variant-numeric:tabular-nums;">${esc(l4Sub)}</span>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end;">
              <button type="button" id="erp-w3a-recheck" class="wa-btn wa-sec">เช็กใหม่</button>
              <button type="button" id="erp-w3a-close" class="wa-btn ${pf ? 'wa-sec' : 'wa-pri'}">ปิด</button>
              ${pf ? `<button type="button" id="erp-w3a-fix" class="wa-btn wa-pri">แก้เป็นฝั่งขวา</button>` : ''}
            </div>
          </div>
        </div>
      `;

      overlay.querySelector('#erp-w3a-fix')?.addEventListener('click', () => {
        if (!summary.priceFix) return;
        const pfFix = summary.priceFix;
        const applied = applyPaymentFixToForm(pfFix, order);
        if (applied) {
          showIuAppleToast(
            pfFix.hasTotalMismatch
              ? `อัปเดตแล้ว · ราคารวม ฿${formatNumberWithCommas(pfFix.suggestedTotal)} / ปลายทาง ฿${formatNumberWithCommas(pfFix.suggestedCod)}`
              : `อัปเดตแล้ว · ${pfFix.targetFieldLabel} ฿${formatNumberWithCommas(pfFix.suggestedValue)}`
          );
          renderBody();
          if (order) {
            const freshSummary = collectLiveIuAuditSummary(order, stockAlerts);
            renderIuVerificationSummary(order, freshSummary.warnings, stockAlerts);
          }
        }
      });
      overlay.querySelector('#erp-w3a-recheck')?.addEventListener('click', () => {
        renderBody();
        if (order) {
          const freshSummary = collectLiveIuAuditSummary(order, stockAlerts);
          renderIuVerificationSummary(order, freshSummary.warnings, stockAlerts);
        }
      });
      overlay.querySelector('#erp-w3a-close')?.addEventListener('click', closeModal);
    };

    renderBody();
    document.body.appendChild(overlay);
  }

  const SAVED_IU_ORDERS_KEY = 'erpSavedIuOrdersMap';
  const SAVED_IU_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  let savedIuOrdersMap = {};
  let bypassNextDuplicateSaveGuard = false;

  function formatIuThaiDateTimeAndAge(ts) {
    const d = new Date(Number(ts) || Date.now());
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const diffMs = Math.max(0, Date.now() - d.getTime());
    const diffMin = Math.round(diffMs / 60000);
    let ago = '';
    if (diffMin < 1) {
      ago = 'เมื่อสักครู่';
    } else if (diffMin < 60) {
      ago = `${diffMin} นาทีที่แล้ว`;
    } else if (diffMin < 24 * 60) {
      const hrs = Math.floor(diffMin / 60);
      const rem = diffMin % 60;
      ago = rem > 0 ? `${hrs} ชม. ${rem} นาทีที่แล้ว` : `${hrs} ชม. ที่แล้ว`;
    } else {
      const days = Math.floor(diffMin / (24 * 60));
      ago = `${days} วันที่แล้ว`;
    }
    return `${dd}/${mm}/${yyyy} เวลา ${hh}:${min} (${ago})`;
  }

  function preloadSavedIuOrdersMap() {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get(SAVED_IU_ORDERS_KEY, (res) => {
          const map = res && res[SAVED_IU_ORDERS_KEY];
          if (map && typeof map === 'object' && !Array.isArray(map)) {
            savedIuOrdersMap = map;
          }
        });
        if (chrome.storage.onChanged && !window.__erpSavedIuMapWatcherBound) {
          window.__erpSavedIuMapWatcherBound = true;
          chrome.storage.onChanged.addListener((changes, areaName) => {
            if (areaName !== 'local') return;
            if (changes[SAVED_IU_ORDERS_KEY]?.newValue && typeof changes[SAVED_IU_ORDERS_KEY].newValue === 'object') {
              savedIuOrdersMap = changes[SAVED_IU_ORDERS_KEY].newValue;
            }
          });
        }
      }
    } catch (_) {}
  }

  function buildIuFormSaveKeys(meta = null) {
    const keys = [];
    const cleanSb = String(meta?.sbCode || '').trim().toUpperCase();
    const fp = String(meta?.fingerprint || '').trim();
    if (cleanSb) keys.push(`sb:${cleanSb}`);
    if (fp) keys.push(`fp:${fp}`);

    let liveName = normalizeThai(meta?.customerName || '').trim();
    let livePhone = String(meta?.phone || '').replace(/\D/g, '');
    let liveTotal = String(parseNumericAmount(meta?.totalAmount || 0) || '');
    try {
      if (typeof document !== 'undefined' && document.body) {
        const nameInp = findInputSmart('ชื่อ', 'Enter ชื่อ', 0);
        const phoneInp = findInputSmart('หมายเลขโทรศัพท์', 'Enter หมายเลขโทรศัพท์', 0);
        const totalInp = findInputSmart('ราคารวมทั้งหมด', '', 0);
        if (nameInp && normalizeThai(nameInp.value || '').trim()) liveName = normalizeThai(nameInp.value).trim();
        if (phoneInp && String(phoneInp.value || '').replace(/\D/g, '')) livePhone = String(phoneInp.value).replace(/\D/g, '');
        if (totalInp && parseNumericAmount(totalInp.value || 0) > 0) liveTotal = String(parseNumericAmount(totalInp.value));
      }
    } catch (_) {}

    if (livePhone && liveTotal && liveTotal !== '0') {
      keys.push(`phone_total:${livePhone}|${liveTotal}`);
    }
    if (liveName && livePhone && liveTotal && liveTotal !== '0') {
      keys.push(`live:${liveName.toLowerCase()}|${livePhone}|${liveTotal}`);
    }
    return { keys, sbCode: cleanSb, customerName: liveName, phone: livePhone, totalAmount: liveTotal };
  }

  let lastIuListHarvestAt = 0;

  function parseIuListDateTimestamp(text) {
    const raw = normalizeThai(text || '').trim();
    if (!raw) return 0;
    const dmy = raw.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (dmy) {
      let yr = parseInt(dmy[3], 10);
      if (yr > 2400) yr -= 543;
      const mo = parseInt(dmy[2], 10) - 1;
      const da = parseInt(dmy[1], 10);
      const hh = dmy[4] ? parseInt(dmy[4], 10) : 12;
      const mm = dmy[5] ? parseInt(dmy[5], 10) : 0;
      const ts = new Date(yr, mo, da, hh, mm, 0, 0).getTime();
      if (Number.isFinite(ts) && ts > 0) return ts;
    }
    const ymd = raw.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2}))?/);
    if (ymd) {
      const yr = parseInt(ymd[1], 10);
      const mo = parseInt(ymd[2], 10) - 1;
      const da = parseInt(ymd[3], 10);
      const hh = ymd[4] ? parseInt(ymd[4], 10) : 12;
      const mm = ymd[5] ? parseInt(ymd[5], 10) : 0;
      const ts = new Date(yr, mo, da, hh, mm, 0, 0).getTime();
      if (Number.isFinite(ts) && ts > 0) return ts;
    }
    return 0;
  }

  function harvestIuOrderListFromDOM(force = false) {
    if (typeof document === 'undefined' || !document.body) return 0;
    const now = Date.now();
    if (!force && (now - lastIuListHarvestAt) < 1500) return 0;
    if (!isOrderListPage()) return 0;
    lastIuListHarvestAt = now;

    const rows = Array.from(document.querySelectorAll('table tbody tr, [role="row"]')).filter(r => {
      if (!r || isOwnHelperEl(r)) return false;
      const txt = normalizeThai(r.innerText || r.textContent || '').trim();
      return txt.length >= 8;
    });
    if (rows.length === 0) return 0;

    const nextSaved = { ...(savedIuOrdersMap && typeof savedIuOrdersMap === 'object' ? savedIuOrdersMap : {}) };
    const completedUpdates = {};
    let harvestedCount = 0;

    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td, [role="cell"]'))
        .map(c => normalizeThai(c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      const rowText = cells.length > 0
        ? cells.join(' | ')
        : normalizeThai(row.innerText || row.textContent || '').replace(/\s+/g, ' ').trim();

      const phoneMatch = rowText.match(/(?:^|\D)(0[689]\d{8}|0\d{8,9})(?!\d)/);
      const phone = phoneMatch ? phoneMatch[1] : '';
      const sbMatch = rowText.match(/\b(SB-\d{4}-\d{4,6})\b/i);
      const sbCode = sbMatch ? sbMatch[1].toUpperCase() : '';
      const orderNoMatch = rowText.match(/\b((?:SO|ORD|INV|IHC)[A-Z0-9-]{4,})\b/i);
      const orderNo = orderNoMatch ? orderNoMatch[1].toUpperCase() : '';

      let totalAmount = 0;
      const candidateParts = cells.length > 0 ? cells : rowText.split(/\s+/);
      for (const part of candidateParts) {
        if (phone && part.replace(/\D/g, '').includes(phone)) continue;
        if (/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}|\d{4}-\d{2}-\d{2}/.test(part)) continue;
        if (/^(?:SO|ORD|INV|SB|FB|IG|LN)/i.test(part)) continue;
        const m = part.match(/^[฿B]?\s*(\d{1,3}(?:,\d{3})+|\d{3,7})(?:\.\d{1,2})?\s*(?:บาท|\.-)?$/);
        if (m) {
          const val = Math.round(parseFloat(m[1].replace(/,/g, '')) || 0);
          if (val >= 100 && val <= 5000000 && val > totalAmount) {
            totalAmount = val;
          }
        }
      }

      if (!sbCode && !(phone && totalAmount > 0)) continue;

      let customerName = '';
      for (const cell of cells) {
        if (phone && cell.replace(/\D/g, '').includes(phone)) continue;
        if (orderNo && cell.toUpperCase().includes(orderNo)) continue;
        if (sbCode && cell.toUpperCase().includes(sbCode)) continue;
        if (/^[฿B\d,.\s-]+$/.test(cell)) continue;
        if (/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}|\d{4}-\d{2}-\d{2}/.test(cell)) continue;
        if (/^(?:Facebook|Instagram|Line|Shopee|Lazada|TikTok|สั่งประกอบ|ประกอบด่วน|ไม่ต้องประกอบ|รอดำเนินการ|สำเร็จ|ยกเลิก|ยืนยัน|แก้ไข|ลบ|ดู)$/i.test(cell)) continue;
        if (cell.length >= 2 && cell.length <= 60 && /[\u0E00-\u0E7FA-Za-z]/.test(cell)) {
          customerName = cell;
          break;
        }
      }

      const parsedTs = parseIuListDateTimestamp(rowText);
      const savedAt = parsedTs > 0 ? parsedTs : now;
      if ((now - savedAt) > SAVED_IU_TTL_MS) continue;

      const entry = {
        savedAt,
        doneAt: savedAt,
        sbCode,
        orderNo,
        customerName: customerName || 'ลูกค้า',
        phone,
        totalAmount: totalAmount > 0 ? String(totalAmount) : '',
        source: 'iu_list'
      };

      const keys = [];
      if (sbCode) keys.push(`sb:${sbCode}`);
      if (phone && totalAmount > 0) keys.push(`phone_total:${phone}|${totalAmount}`);
      if (customerName && phone && totalAmount > 0) {
        keys.push(`live:${customerName.toLowerCase()}|${phone}|${totalAmount}`);
      }
      if (keys.length === 0) continue;

      for (const k of keys) {
        const existing = nextSaved[k];
        if (!existing || (Number(existing.savedAt) || 0) < savedAt) {
          nextSaved[k] = entry;
        }
        if (k.startsWith('sb:') || k.startsWith('phone_total:')) {
          completedUpdates[k] = {
            doneAt: savedAt,
            customerName: entry.customerName,
            sbCode,
            orderNo,
            totalAmount: totalAmount > 0 ? formatNumberWithCommas(totalAmount) : '',
            source: 'iu_list',
            warnings: []
          };
        }
      }
      harvestedCount++;
    }

    if (harvestedCount > 0) {
      const pruned = Object.fromEntries(
        Object.entries(nextSaved)
          .filter(([, v]) => v && Number(v.savedAt) > 0 && (now - Number(v.savedAt)) <= SAVED_IU_TTL_MS)
          .sort((a, b) => (Number(b[1]?.savedAt) || 0) - (Number(a[1]?.savedAt) || 0))
          .slice(0, 300)
      );
      savedIuOrdersMap = pruned;
      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          chrome.storage.local.set({ [SAVED_IU_ORDERS_KEY]: pruned });
          if (STORAGE_KEYS.COMPLETED_ORDERS_MAP && Object.keys(completedUpdates).length > 0) {
            const applyCompSync = (res) => {
              const raw = res && res[STORAGE_KEYS.COMPLETED_ORDERS_MAP];
              const merged = {
                ...(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}),
                ...completedUpdates
              };
              const prunedComp = Object.fromEntries(
                Object.entries(merged)
                  .filter(([, v]) => v && Number(v.doneAt) > 0 && (now - Number(v.doneAt)) <= COMPLETED_ORDER_TTL_MS)
                  .sort((a, b) => (Number(b[1]?.doneAt) || 0) - (Number(a[1]?.doneAt) || 0))
                  .slice(0, 300)
              );
              chrome.storage.local.set({ [STORAGE_KEYS.COMPLETED_ORDERS_MAP]: prunedComp });
            };
            const maybePromise = chrome.storage.local.get(STORAGE_KEYS.COMPLETED_ORDERS_MAP, applyCompSync);
            if (maybePromise && typeof maybePromise.then === 'function') {
              maybePromise.then(applyCompSync).catch(() => {});
            }
          }
        }
      } catch (_) {}
    }

    return harvestedCount;
  }

  function findSavedIuDuplicate(keysOrInfo, map = savedIuOrdersMap) {
    if (!map || typeof map !== 'object') return null;
    const keys = Array.isArray(keysOrInfo) ? keysOrInfo : (Array.isArray(keysOrInfo?.keys) ? keysOrInfo.keys : []);
    const now = Date.now();
    for (const k of keys) {
      const entry = map[k];
      const savedAt = Number(entry?.savedAt) || 0;
      if (entry && savedAt > 0 && (now - savedAt) <= SAVED_IU_TTL_MS) {
        return entry;
      }
    }
    return null;
  }

  function recordSavedIuOrder(info) {
    if (!info || !Array.isArray(info.keys) || info.keys.length === 0) return;
    const now = Date.now();
    const nextMap = { ...(savedIuOrdersMap && typeof savedIuOrdersMap === 'object' ? savedIuOrdersMap : {}) };
    const entry = {
      savedAt: now,
      sbCode: info.sbCode || '',
      customerName: info.customerName || '',
      phone: info.phone || '',
      totalAmount: info.totalAmount || ''
    };
    for (const k of info.keys) nextMap[k] = entry;

    const pruned = Object.fromEntries(
      Object.entries(nextMap)
        .filter(([, v]) => v && Number(v.savedAt) > 0 && (now - Number(v.savedAt)) <= SAVED_IU_TTL_MS)
        .sort((a, b) => (Number(b[1]?.savedAt) || 0) - (Number(a[1]?.savedAt) || 0))
        .slice(0, 200)
    );
    savedIuOrdersMap = pruned;
    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [SAVED_IU_ORDERS_KEY]: pruned });
      }
    } catch (_) {}
  }

  function showIuDuplicateSaveConfirmDG1(info, dupEntry) {
    return new Promise((resolve) => {
      if (typeof document === 'undefined' || !document.body) {
        resolve(true);
        return;
      }
      const old = document.getElementById('erp-iu-dup-save-modal');
      if (old) old.remove();

      const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? ''));
      const timeFull = formatIuThaiDateTimeAndAge(dupEntry?.savedAt);

      const sbText = info?.sbCode || dupEntry?.sbCode || '';
      const custName = info?.customerName || dupEntry?.customerName || 'ลูกค้า';
      const totalNum = parseNumericAmount(info?.totalAmount || dupEntry?.totalAmount || 0);
      const totalText = totalNum > 0 ? `฿${formatNumberWithCommas(totalNum)}` : '-';

      const overlay = document.createElement('div');
      overlay.id = 'erp-iu-dup-save-modal';
      overlay.dataset.erpHelper = '1';
      overlay.style.cssText = `
        position: fixed; inset: 0; z-index: 2147483647;
        background: rgba(15, 23, 42, 0.34);
        display: flex; align-items: center; justify-content: center; padding: 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Thai", sans-serif;
      `;

      overlay.innerHTML = `
        <style>
          @keyframes erpIuDg1Pop {
            from { opacity: 0; transform: translateY(8px) scale(0.985); }
            to { opacity: 1; transform: translateY(0) scale(1); }
          }
          #erp-iu-dup-save-modal .d1c {
            background: #fafafc;
            border: 0.5px solid rgba(0, 0, 0, 0.09);
            border-radius: 22px;
            padding: 24px 26px;
            box-shadow: 0 22px 52px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.05);
            width: 100%;
            max-width: 520px;
            color: #1d1d1f;
            animation: erpIuDg1Pop 0.18s ease-out both;
          }
          #erp-iu-dup-save-modal .d1c-ey {
            font-size: 12.5px; font-weight: 600; color: #86868b;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          }
          #erp-iu-dup-save-modal .d1c-title {
            font-size: 18.5px;
            font-weight: 600;
            color: #1d1d1f;
            letter-spacing: -0.02em;
            margin: 3px 0 16px;
          }
          #erp-iu-dup-save-modal .d1c-card {
            background: #ffffff;
            border-radius: 15px;
            padding: 6px 18px;
            border: 0.5px solid rgba(0, 0, 0, 0.08);
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.06);
            margin-bottom: 18px;
          }
          #erp-iu-dup-save-modal .d1c-row {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 12px;
            padding: 9px 0;
            border-top: 0.5px solid #e5e5ea;
            font-size: 14px;
            font-variant-numeric: tabular-nums;
          }
          #erp-iu-dup-save-modal .d1c-row:first-child { border-top: 0; }
          #erp-iu-dup-save-modal .d1c-row span { color: #6e6e73; }
          #erp-iu-dup-save-modal .d1c-row b { color: #1d1d1f; font-weight: 600; text-align: right; }
          #erp-iu-dup-save-modal .d1c-row b.d1c-time { color: #d70015; }
          #erp-iu-dup-save-modal .d1c-acts {
            display: flex;
            justify-content: flex-end;
            gap: 10px;
          }
          #erp-iu-dup-save-modal .d1c-btn {
            border-radius: 980px;
            padding: 9px 20px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            font-family: inherit;
            border: 0;
          }
          #erp-iu-dup-save-modal .d1c-cancel {
            background: #e8e8ed;
            color: #1d1d1f;
          }
          #erp-iu-dup-save-modal .d1c-cancel:hover { background: #dcdce2; }
          #erp-iu-dup-save-modal .d1c-confirm {
            background: #d70015;
            color: #ffffff;
          }
          #erp-iu-dup-save-modal .d1c-confirm:hover { background: #b91c1c; }
        </style>
        <div class="d1c">
          <div class="d1c-ey">${esc(dupEntry?.source === 'iu_list' ? (dupEntry?.orderNo || sbText || 'ระบบ iU (ข้ามเครื่อง)') : (sbText || 'ประวัติ 7 วัน'))}</div>
          <div class="d1c-title">${dupEntry?.source === 'iu_list' ? 'พบออเดอร์นี้ในระบบ iU แล้ว' : 'พบประวัติบันทึกออเดอร์นี้แล้ว'}</div>
          <div class="d1c-card">
            ${dupEntry?.orderNo ? `<div class="d1c-row"><span>เลขที่ใบสั่งซื้อ</span><b>${esc(dupEntry.orderNo)}</b></div>` : ''}
            <div class="d1c-row"><span>เลขที่สเปก</span><b>${esc(sbText || '-')}</b></div>
            <div class="d1c-row"><span>ชื่อลูกค้า</span><b>${esc(custName)}</b></div>
            <div class="d1c-row"><span>ยอดรวมสุทธิ</span><b>${esc(totalText)}</b></div>
            <div class="d1c-row"><span>บันทึกล่าสุด</span><b class="d1c-time">${esc(timeFull)}</b></div>
          </div>
          <div class="d1c-acts">
            <button type="button" id="erp-iu-dg1-cancel" class="d1c-btn d1c-cancel">ยกเลิก</button>
            <button type="button" id="erp-iu-dg1-confirm" class="d1c-btn d1c-confirm">ยืนยันบันทึกซ้ำ</button>
          </div>
        </div>
      `;

      const finish = (confirmed) => {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        resolve(confirmed);
      };
      const onKey = (e) => { if (e.key === 'Escape') finish(false); };
      document.addEventListener('keydown', onKey);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) finish(false); });
      overlay.querySelector('#erp-iu-dg1-cancel')?.addEventListener('click', () => finish(false));
      overlay.querySelector('#erp-iu-dg1-confirm')?.addEventListener('click', () => finish(true));

      document.body.appendChild(overlay);
    });
  }

  function attachSaveButtonReturnWatcher() {
    if (saveReturnWatcherAttached) return;
    saveReturnWatcherAttached = true;
    preloadSavedIuOrdersMap();

    document.addEventListener('click', (e) => {
      const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('button, [role="button"]') : null;
      if (!btn || isOwnHelperEl(btn)) return;
      const txt = normalizeThai(btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt !== 'บันทึก' && txt !== 'บันทึกข้อมูล' && txt !== 'ยืนยันการบันทึก') return;

      const saveInfo = buildIuFormSaveKeys(lastFilledOrderMeta);

      // กันเผลอกดบันทึกออเดอร์เดิมซ้ำในหน้า iU (เด้ง DG1 F1 Floating Stack)
      if (bypassNextDuplicateSaveGuard) {
        bypassNextDuplicateSaveGuard = false;
      } else {
        const dupSaved = findSavedIuDuplicate(saveInfo, savedIuOrdersMap);
        if (dupSaved) {
          e.preventDefault();
          e.stopImmediatePropagation();
          showIuDuplicateSaveConfirmDG1(saveInfo, dupSaved).then((confirmed) => {
            if (confirmed) {
              bypassNextDuplicateSaveGuard = true;
              btn.click();
            }
          });
          return;
        }
      }

      if (saveReturnPending) return;
      const hasRecentAutoFill = Boolean(lastFilledOrderMeta && (Date.now() - lastFilledOrderMeta.filledAt <= 15 * 60 * 1000));

      saveReturnPending = true;
      const startHref = window.location.href;
      const startedAt = Date.now();

      const timer = setInterval(async () => {
        const elapsed = Date.now() - startedAt;
        const bodyTxt = normalizeThai(document.body?.innerText || '');
        const hasValidationErr = /กรุณากรอก|กรุณาเลือก|ไม่ถูกต้อง|เกิดข้อผิดพลาด/.test(bodyTxt);
        const navigatedAway = window.location.href !== startHref || isOrderListPage();
        const hasSuccessToast = /บันทึก.*สำเร็จ|สร้างใบสั่งซื้อ.*สำเร็จ|success/i.test(bodyTxt);

        if ((navigatedAway || (hasSuccessToast && !hasValidationErr)) && elapsed >= 400) {
          clearInterval(timer);
          saveReturnPending = false;
          recordSavedIuOrder(saveInfo);
          lastFilledOrderMeta = null;
          removeIuSummaryCard();
          if (hasRecentAutoFill) {
            try {
              if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                chrome.runtime.sendMessage({ type: 'ERP_IU_SAVED_RETURN' }, () => {
                  void chrome.runtime?.lastError;
                });
              }
            } catch (_) {}
          }
          return;
        }

        if (elapsed > 6000 || (hasValidationErr && elapsed > 1200)) {
          clearInterval(timer);
          saveReturnPending = false;
        }
      }, 300);
    }, true);
  }

  // เปิดตัวดักปุ่มบันทึกบนหน้า iU ทันที (ครอบคลุมทั้งออเดอร์จาก 1Click และออเดอร์ที่คีย์เอง)
  if (typeof document !== 'undefined' && !isLikelyNonFormSite()) {
    attachSaveButtonReturnWatcher();
  }

  function cleanThaiValue(val) {
    if (val === undefined || val === null) return val;
    return normalizeThai(val);
  }

  // ==================== ตรวจจับหน้าฟอร์มใบสั่งซื้อ & หน้ารายการใบสั่งซื้อ ====================
  function isTargetOrderFormPage() {
    const text = normalizeThai(document.body?.innerText || document.body?.textContent || '').replace(/\s+/g, ' ');
    return (
      text.includes('ฟอร์มข้อมูลลูกค้า') &&
      text.includes('ช่องทางที่สั่งซื้อ') &&
      (text.includes('ฟอร์มใบสั่งซื้อ') || text.includes('โปรคอมเซต') || text.includes('สินค้าแยกชิ้น'))
    );
  }

  function findCreateOrderButton() {
    const matchBtn = (el) => {
      if (!el || !isVisible(el)) return false;
      if (el.disabled || el.getAttribute?.('aria-disabled') === 'true') return false;
      const txt = normalizeThai(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      const compactTxt = txt.replace(/\s+/g, '');
      const r = el.getBoundingClientRect();
      return (
        compactTxt.includes('สร้างใบสั่งซื้อ') &&
        txt.length <= 80 &&
        r.width > 30 &&
        r.height > 14 &&
        r.height < 120
      );
    };

    let candidates = Array.from(document.querySelectorAll('button, a, [role="button"]')).filter(matchBtn);
    if (candidates.length === 0) {
      candidates = Array.from(document.querySelectorAll('div, span')).filter(el => {
        if (!matchBtn(el)) return false;
        const nested = typeof el.querySelectorAll === 'function'
          ? Array.from(el.querySelectorAll('div, span'))
          : Array.from(el.children || []);
        const hasMatchingChild = nested.some(ch => ch !== el && matchBtn(ch));
        return !hasMatchingChild;
      });
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      const lenA = normalizeThai(a.innerText || a.textContent || '').trim().length;
      const lenB = normalizeThai(b.innerText || b.textContent || '').trim().length;
      return lenA - lenB;
    });
    return candidates[0];
  }

  function isOrderListPage() {
    if (isTargetOrderFormPage()) return false;
    const createBtn = findCreateOrderButton();
    if (!createBtn) return false;
    const text = normalizeThai(document.body?.innerText || document.body?.textContent || '').replace(/\s+/g, ' ');
    const compactText = text.replace(/\s+/g, '');
    const hasListKeywords =
      compactText.includes('ค้นหาใบสั่งซื้อ') ||
      compactText.includes('รายการใบสั่งซื้อ') ||
      compactText.includes('จัดการใบสั่งซื้อ') ||
      compactText.includes('SalesOrderList') ||
      compactText.includes('SearchSalesOrder');
    const pathname = String(window.location?.pathname || '').replace(/\/+$/, '');
    const isSaleOrderPath = pathname === '/sale-order' || pathname.endsWith('/sale-order');
    return hasListKeywords || isSaleOrderPath;
  }

  // ==================== สร้างคำค้นหาสำรองสำหรับสินค้าที่สะกด x/× หรือวงเล็บต่างจากฐานข้อมูล ====================
  function buildProductSearchFallbacks(rawSearch) {
    const clean = normalizeThai(rawSearch || '').trim();
    if (!clean) return [];
    const queries = [clean];
    const addUnique = (q) => {
      const s = normalizeThai(q || '').replace(/\s{2,}/g, ' ').trim();
      if (s && s.length >= 4 && !queries.includes(s)) queries.push(s);
    };

    // 1) สลับ x <-> × ในรูปแบบตัวเลข/หน่วยความจำ/มิติเท่านั้น เช่น 16x2 <-> 16×2, 16GBx2 <-> 16GB×2, GEN4x4 <-> GEN4×4, 900 x 400
    const swappedToTimes = clean.replace(
      /(\d+\s*(?:GB|MB|TB|G)?\s*)[xX](\s*\d)/gi,
      '$1×$2'
    );
    if (swappedToTimes !== clean) {
      addUnique(swappedToTimes);
    }
    if (/×/.test(clean)) {
      addUnique(clean.replace(/×/g, 'x'));
    }

    if (/^เสื้อ(?:\s|:|$)/i.test(clean)) return queries;

    // 1.5) ตัดแท็กประกันท้ายชื่อ เช่น (2Y), (3Y), (5Y), (LT) เผื่อฐานข้อมูล IU ไม่ได้ใส่วงเล็บประกันต่อท้าย (เช่น CORSAIR K70 CORE ... (CH-910971E-TH))
    const withoutWarranty = clean.replace(/\s*\((?:\d+\s*Y(?:\s+ONSITE)?|LT)\)\s*$/i, '').trim();
    if (withoutWarranty && withoutWarranty !== clean) {
      addUnique(withoutWarranty);
    }

    // 2) รหัสรุ่น / Part Code ที่เจาะจง (เช่น KF556C40BBK2-32, HS-SSD-FUTURE LITE 1024G)
    const genericParenRe = /^(?:\d+\s*Y(?:\s+ONSITE)?|LT|ATX|mATX|EN\/TH|BLACK|WHITE|\d+\s*[x×]\s*\d+|\d+\s*(?:GB|MB|TB)\s*[x×]\s*\d+|\d+\s*MHz)$/i;
    const parenMatches = Array.from(clean.matchAll(/\(([^()]{5,40})\)/g)).map(m => m[1].trim());
    for (const p of parenMatches) {
      if (/[A-Za-z]/.test(p) && /\d/.test(p) && !genericParenRe.test(p)) {
        addUnique(p);
      }
    }
    const dashCodeMatch = clean.match(/\b([A-Z]{2,}[A-Z0-9]*(?:-[A-Z0-9]+){1,4}(?:\s+[A-Z0-9]{2,12}){0,2})\b/);
    if (dashCodeMatch && /\d/.test(dashCodeMatch[1]) && dashCodeMatch[1].length >= 6) {
      addUnique(dashCodeMatch[1].replace(/[()]+/g, '').trim());
    }

    // 3) ยี่ห้อ + รุ่นหลัก (ตัดหมวดภาษาไทยหน้าสุดและส่วนหลังวงเล็บ/×/PCIe)
    const strippedCat = clean.replace(/^[A-Za-z0-9.\s/&-]{1,28}\([^)]*[\u0E00-\u0E7F][^)]*\)\s*/i, '').trim();
    if (strippedCat && strippedCat !== clean) {
      const beforeSpecial = strippedCat.split(/[(\[×]|PCIe/i)[0].replace(/\s*[-–—]\s*$/, '').trim();
      const coreWords = beforeSpecial.split(/\s+/).filter(Boolean).slice(0, 4).join(' ');
      if (coreWords.length >= 8) {
        addUnique(coreWords);
      }
    }

    return queries;
  }

  // ==================== ตัวช่วยดึงสีของสินค้า (ห้ามสลับสี เช่น WHITE <-> BLACK เด็ดขาด) ====================
  function extractColorVariants(text) {
    const norm = normalizeThai(text || '').toLowerCase();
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
    for (const [colorKey, re] of rules) {
      if (re.test(norm)) colors.add(colorKey);
    }
    return colors;
  }

  function isColorVariantCompatible(requestedColors, optionText) {
    if (!requestedColors || requestedColors.size === 0) return true;
    const optColors = extractColorVariants(optionText);
    for (const req of requestedColors) {
      if (!optColors.has(req)) return false;
    }
    for (const oc of optColors) {
      if (!requestedColors.has(oc)) return false;
    }
    return true;
  }

  // ==================== เลือกตัวเลือกที่มีสต็อก (> 0) และมีจำนวนเยอะที่สุดเท่านั้น (ห้ามสลับสี) ====================
  async function selectBestStockAutocompleteOption(inputEl, searchKeyword) {
    if (!inputEl) return false;
    const rawSearch = normalizeThai(searchKeyword || '').trim();
    const requestedColors = extractColorVariants(rawSearch);
    const wantsDemo = /\bDEMO\b/i.test(rawSearch);
    const normCompare = (s) => normalizeThai(s || '').toLowerCase().replace(/×/g, 'x').replace(/\s+/g, ' ').trim();
    const rawNorm = normCompare(rawSearch);
    const searchKey = rawNorm.slice(0, 18);
    const fallbackKey = normCompare(rawSearch.replace(/^[^()]+\([^)]*\)\s*/i, '')).slice(0, 18);
    const rawTokens = rawNorm
      .replace(/[()[\],/]+/g, ' ')
      .split(/\s+/)
      .filter(t => t.length >= 3 && !/^(?:ram|cpu|vga|psu|ssd|case|m\.2|ddr\d)$/.test(t));

    const queries = buildProductSearchFallbacks(rawSearch);
    let bestOptionEl = null;
    let bestOptionStock = null;
    let sawZeroStockOnly = false;

    for (let qIdx = 0; qIdx < queries.length; qIdx++) {
      const activeQuery = queries[qIdx];
      const activeKey = normCompare(activeQuery).slice(0, 18);

      if (qIdx > 0) {
        triggerRealClick(inputEl);
        setNativeInputValue(inputEl, activeQuery);
        await new Promise(r => setTimeout(r, 150));
      }

      const maxAttempts = qIdx === 0 ? 10 : 6;
      let zeroStockPolls = 0;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        await new Promise(r => setTimeout(r, 200));
        const inputRect = inputEl.getBoundingClientRect();

        const matchText = (txt) => {
          const low = normCompare(txt);
          return (
            (!searchKey || low.includes(searchKey)) ||
            (fallbackKey && low.includes(fallbackKey)) ||
            (activeKey && low.includes(activeKey))
          );
        };

        let candidates = Array.from(document.querySelectorAll('[role="option"], li')).filter(el => {
          if (!isVisible(el) || el === inputEl || (typeof el.contains === 'function' && el.contains(inputEl))) return false;
          const r = el.getBoundingClientRect();
          const txt = normalizeThai(el.innerText || '').trim();
          return (
            r.top >= inputRect.bottom - 15 &&
            r.top <= inputRect.bottom + 400 &&
            matchText(txt)
          );
        });

        if (candidates.length === 0) {
          candidates = Array.from(document.querySelectorAll(
            '[class*="option"], [class*="item"], [class*="menu"] div, [class*="dropdown"] div, [class*="popper"] div, [class*="list"] div, div'
          )).filter(el => {
            if (!isVisible(el) || el === inputEl || (typeof el.contains === 'function' && el.contains(inputEl))) return false;
            const r = el.getBoundingClientRect();
            const txt = normalizeThai(el.innerText || '').trim();
            if (r.height < 18 || r.height > 90) return false;
            if (r.top < inputRect.bottom - 15 || r.top > inputRect.bottom + 400) return false;
            if (Math.abs(r.left - inputRect.left) > 150) return false;
            if (!matchText(txt) || txt.length > 280) return false;

            const hasNestedMatch = Array.from(el.children || []).some(ch =>
              matchText(ch.innerText || '') && ch.getBoundingClientRect().height > 0
            );
            return !hasNestedMatch;
          });
        }

        if (candidates.length > 0) {
          const parsedOptions = candidates
            .map(el => {
              const txt = normalizeThai(el.innerText || '').trim();
              const stockMatch = txt.match(/(?:-|–|—)\s*(\d+)\s*$/);
              const stockCount = stockMatch ? parseInt(stockMatch[1], 10) : 1;
              const lowTxt = normCompare(txt);
              const overlap = rawTokens.reduce((acc, tk) => acc + (lowTxt.includes(tk) ? 1 : 0), 0);
              const colorOk = isColorVariantCompatible(requestedColors, txt);
              const isDemo = /\bDEMO\b/i.test(txt);
              return { el, txt, stockCount, overlap, colorOk, isDemo };
            })
            .filter(opt => opt.colorOk && (wantsDemo || !opt.isDemo));

          const minOverlap = qIdx > 0 && rawTokens.length > 0
            ? (rawTokens.length >= 3 ? 2 : 1)
            : 0;
          const inStockOptions = parsedOptions.filter(
            opt => opt.stockCount > 0 && (minOverlap === 0 || opt.overlap >= minOverlap)
          );

          if (inStockOptions.length > 0) {
            inStockOptions.sort((a, b) => {
              if (qIdx > 0 && b.overlap !== a.overlap) return b.overlap - a.overlap;
              return b.stockCount - a.stockCount;
            });
            bestOptionEl = inStockOptions[0].el;
            bestOptionStock = inStockOptions[0].stockCount;
            break;
          }

          if (parsedOptions.length > 0 && parsedOptions.every(opt => opt.stockCount === 0)) {
            sawZeroStockOnly = true;
            zeroStockPolls++;
            if (zeroStockPolls >= 2) break;
          }
        }
      }

      if (bestOptionEl) break;
    }

    if (bestOptionEl) {
      if (bestOptionStock === 1) {
        recordStockAlert(bestOptionEl.innerText || rawSearch, 1, 'dropdown');
      }
      bestOptionEl.scrollIntoView?.({ behavior: 'instant', block: 'nearest' });
      await new Promise(r => setTimeout(r, 120));
      triggerRealClick(bestOptionEl);
      await new Promise(r => setTimeout(r, 350));
      return true;
    }

    if (sawZeroStockOnly && rawSearch) {
      recordStockAlert(rawSearch, 0, 'dropdown');
    }

    // หากไม่พบสินค้าจากทุกคำค้นหา ให้คืนข้อความชื่อสินค้าเต็มกลับลงช่องเพื่อให้แอดมินเห็นชัด
    if (queries.length > 1 && rawSearch) {
      setNativeInputValue(inputEl, rawSearch);
    }

    return false;
  }

  // ==================== หาช่องซ้ำฝั่ง VAT (ต้องมีอย่างน้อย 2 ช่องขึ้นไป เพื่อกันเขียนทับช่องลูกค้า) ====================
  function findVatDuplicateInput(labelText, exactPlaceholder = '') {
    const allInputs = getAllVisibleInputs();
    const normLabel = normalizeThai(labelText || '').trim();

    if (exactPlaceholder) {
      const normTarget = normalizeThai(exactPlaceholder).replace(/\s+/g, ' ').trim();
      let phMatches = allInputs.filter(
        el => normalizeThai(el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim() === normTarget
      );
      if (phMatches.length >= 2) {
        return phMatches[phMatches.length - 1];
      }
      if (normLabel) {
        phMatches = allInputs.filter(
          el => normalizeThai(el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').includes(normLabel)
        );
        if (phMatches.length >= 2) {
          return phMatches[phMatches.length - 1];
        }
      }
    }

    if (!normLabel) return null;
    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (!isVisible(el)) return false;
      const txt = normalizeThai(el.innerText || '').trim();
      if (txt !== normLabel && !txt.startsWith(normLabel + ' (')) return false;
      const hasSameChild = Array.from(el.children || []).some(ch => normalizeThai(ch.innerText || '').trim() === txt);
      return !hasSameChild;
    });

    const matchedInputs = [];
    for (const lbl of labels) {
      const lr = lbl.getBoundingClientRect();
      const nearby = allInputs.filter(inp => {
        const ir = inp.getBoundingClientRect();
        return (
          ir.top >= lr.top - 8 &&
          ir.top <= lr.bottom + 75 &&
          Math.abs(ir.left - lr.left) < 150
        );
      });
      if (nearby.length > 0) {
        nearby.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        if (!matchedInputs.includes(nearby[0])) matchedInputs.push(nearby[0]);
      }
    }

    return matchedInputs.length >= 2 ? matchedInputs[matchedInputs.length - 1] : null;
  }

  // ==================== กรอกที่อยู่ (กันค่าหายหลังเลือกไปรษณีย์) ====================
  async function fillAddressReliably(value, occurrence = 0, { requireMultiple = false } = {}) {
    const cleanVal = normalizeThai(value || '').trim();
    if (!cleanVal) return;

    const getAddrInput = () => {
      const allInputs = getAllVisibleInputs();
      const addrInputs = allInputs.filter(el => {
        const name = (el.getAttribute('name') || '').toLowerCase();
        const ph = normalizeThai(el.getAttribute('placeholder') || '');
        return name === 'address' || name.includes('address') || ph.includes('ที่อยู่') || ph.includes('ที่อยุ่');
      });
      if (requireMultiple) {
        if (addrInputs.length >= 2) {
          return occurrence < 0 ? addrInputs[addrInputs.length - 1] : (addrInputs[occurrence] || addrInputs[addrInputs.length - 1]);
        }
        return findVatDuplicateInput('ที่อยู่', '');
      }
      if (addrInputs.length > 0) {
        return occurrence < 0 ? addrInputs[addrInputs.length - 1] : (addrInputs[occurrence] || addrInputs[0]);
      }
      return findInputSmart('ที่อยู่', '', occurrence);
    };

    const inp = getAddrInput();
    if (inp) {
      triggerRealClick(inp);
      setNativeInputValue(inp, cleanVal);
    }

    await new Promise(r => setTimeout(r, 350));
    const checkInp = getAddrInput();
    if (checkInp && !checkInp.value) {
      triggerRealClick(checkInp);
      setNativeInputValue(checkInp, cleanVal);
    }
  }

  async function clickModalButtonByText(buttonText, maxAttempts = 12) {
    const targetText = normalizeThai(buttonText || '').trim();
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise(r => setTimeout(r, 150));
      const btns = Array.from(document.querySelectorAll('button, [role="button"]')).filter(el => {
        const txt = normalizeThai(el.innerText || '').trim();
        const r = el.getBoundingClientRect();
        return txt === targetText && r.width > 20 && r.height > 20;
      });
      if (btns.length > 0) {
        triggerRealClick(btns[btns.length - 1]);
        await new Promise(r => setTimeout(r, 250));
        return true;
      }
    }
    return false;
  }

  function selectRadioByText(optionText) {
    const targetText = normalizeThai(optionText || '').trim();
    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      const txt = normalizeThai(el.innerText || '').trim();
      const r = el.getBoundingClientRect();
      return txt === targetText && r.width > 0 && r.height > 0 && r.width < window.innerWidth * 0.6;
    });

    if (labels.length === 0) return false;
    const target = labels[labels.length - 1];
    const container = (typeof target.closest === 'function' ? target.closest('label, div') : null) || target.parentElement;
    const radioInput = container ? container.querySelector('input[type="radio"]') : null;

    target.scrollIntoView?.({ behavior: 'instant', block: 'center' });
    if (radioInput && !radioInput.checked) triggerRealClick(radioInput);
    triggerRealClick(target);
    return true;
  }

  async function selectOrderChannel(channelName = 'Facebook') {
    const targetChannel = normalizeThai(channelName || 'Facebook').trim();
    const channelLabel = Array.from(document.querySelectorAll('label, div, span, p')).find(
      el => normalizeThai(el.innerText || '').trim() === 'ช่องทางที่สั่งซื้อ'
    );

    let triggerEl = null;
    if (channelLabel) {
      const container =
        (typeof channelLabel.closest === 'function'
          ? channelLabel.closest('div[class*="col"], div[class*="form"], div[class*="field"], div')
          : null) || channelLabel.parentElement;
      if (container) {
        triggerEl =
          container.querySelector('select, [role="combobox"], [role="button"], [class*="select"], [class*="dropdown"], button') ||
          Array.from(container.querySelectorAll('div, span')).find(el => {
            const txt = normalizeThai(el.innerText || '').trim();
            const r = el.getBoundingClientRect();
            return r.width > 80 && r.height > 20 && r.height < 65 && txt.includes('เลือกช่องทางที่สั่งซื้อ');
          });
      }
    }

    if (!triggerEl) return;

    if (triggerEl.tagName === 'SELECT') {
      const opt = Array.from(triggerEl.options || []).find(
        o => normalizeThai(o.text || o.value || '').trim().toLowerCase() === targetChannel.toLowerCase()
      );
      if (opt) {
        triggerEl.value = opt.value;
        triggerEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return;
    }

    triggerEl.scrollIntoView?.({ behavior: 'instant', block: 'center' });
    triggerRealClick(triggerEl);

    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 150));
      const options = Array.from(document.querySelectorAll(
        '[role="option"], li, [class*="option"], [class*="item"], [class*="menu"] div, [class*="dropdown"] div, [class*="popover"] div, [class*="list"] div, div, span'
      )).filter(el => {
        const txt = normalizeThai(el.innerText || '').trim();
        const r = el.getBoundingClientRect();
        const hasMatchingChild = Array.from(el.children || []).some(
          child => normalizeThai(child.innerText || '').trim().toLowerCase() === targetChannel.toLowerCase() && child.getBoundingClientRect().height > 0
        );
        return (
          txt.toLowerCase() === targetChannel.toLowerCase() &&
          !hasMatchingChild &&
          r.width > 30 &&
          r.height > 15 &&
          r.height < 80
        );
      });

      if (options.length > 0) {
        const target = options[options.length - 1];
        target.scrollIntoView?.({ behavior: 'instant', block: 'nearest' });
        await new Promise(resolve => setTimeout(resolve, 100));
        triggerRealClick(target);
        return;
      }
    }
  }

  async function fillPostalCodeAutocomplete(addrObj, occurrence = 0, { requireMultiple = false } = {}) {
    const zip = normalizeThai(addrObj?.postalCode || '').trim();
    if (!zip) return null;

    const zipInput = requireMultiple
      ? findVatDuplicateInput('รหัสไปรษณีย์', 'รหัสไปรษณีย์')
      : findInputSmart('รหัสไปรษณีย์', 'รหัสไปรษณีย์', occurrence);
    if (!zipInput) return null;

    const targetTambon = normalizeThai(addrObj.tambon || '').trim();
    const targetAmphoe = normalizeThai(addrObj.amphoe || '').trim();
    const targetProvince = normalizeThai(addrObj.province || '').trim();

    zipInput.scrollIntoView?.({ behavior: 'instant', block: 'center' });
    triggerRealClick(zipInput);
    setNativeInputValue(zipInput, zip);

    let bestMatch = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 180));
      const zipRect = zipInput.getBoundingClientRect();

      const candidates = Array.from(document.querySelectorAll(
        '[role="option"], li, [class*="option"], [class*="item"], [class*="menu"] div, [class*="dropdown"] div, [class*="list"] div, div'
      )).filter(el => {
        if (el === zipInput || (typeof el.contains === 'function' && el.contains(zipInput))) return false;
        const r = el.getBoundingClientRect();
        const txt = normalizeThai(el.innerText || '').trim();
        if (!r.width || r.height < 18 || r.height > 70) return false;
        // รองรับ Dropdown รหัสไปรษณีย์แบบเลื่อนลงยาว (เช่น 45170 ที่มี 17+ ตำบล) และแบบเปิดขึ้นด้านบน
        if (r.top < zipRect.top - 450 || r.top > zipRect.bottom + 3000) return false;
        if (Math.abs(r.left - zipRect.left) > 160) return false;
        if (!txt.includes(zip) || !txt.includes(',')) return false;
        if (txt.length > 120) return false;
        const segs = txt.split(',').map(s => s.trim()).filter(Boolean);
        if (segs.length < 3) return false;

        const hasMatchingChild = Array.from(el.children || []).some(ch => {
          const ct = normalizeThai(ch.innerText || '').trim();
          return (
            ct.includes(zip) &&
            ct.includes(',') &&
            ct.split(',').map(s => s.trim()).filter(Boolean).length >= 3 &&
            ch.getBoundingClientRect().height > 0
          );
        });
        return !hasMatchingChild;
      });

      if (candidates.length > 0) {
        const rawAddrSearch = normalizeThai(addrObj.rawAddress || addrObj.address || '');
        const scored = candidates.map(el => {
          const txt = normalizeThai(el.innerText || '').trim();
          const segs = txt.split(',').map(s => s.trim()).filter(Boolean);
          let score = 0;
          if (targetTambon) {
            if (segs[0] === targetTambon) score += 6;
            else if (txt.includes(targetTambon)) score += 4;
          } else if (segs[0] && rawAddrSearch.includes(segs[0])) {
            score += 4;
          }

          if (targetAmphoe) {
            if (segs[1] === targetAmphoe) score += 4;
            else if (txt.includes(targetAmphoe)) score += 2;
          } else if (segs[1] && rawAddrSearch.includes(segs[1])) {
            score += 2;
          }

          // Tie-breaker กรณี กทม. ไม่ใส่คำว่า แขวง/เขต เช่น "บางบำหรุ บางพลัด" -> ให้คะแนนพิเศษเมื่อ แขวง+เขต เรียงต่อกันตรงกับที่อยู่
          if (!targetTambon && segs[0] && segs[1]) {
            if (rawAddrSearch.includes(`${segs[0]} ${segs[1]}`)) {
              score += 5;
            } else if (segs[0] !== segs[1]) {
              const i0 = rawAddrSearch.indexOf(segs[0]);
              const i1 = rawAddrSearch.lastIndexOf(segs[1]);
              if (i0 !== -1 && i1 !== -1 && i0 < i1) score += 2;
            }
          }

          if (targetProvince && txt.includes(targetProvince)) score += 1;
          return { el, score, segs };
        });

        scored.sort((a, b) => b.score - a.score);
        if (scored[0].score === 0 && attempt < 5) {
          continue;
        }
        bestMatch = scored[0];
        break;
      }
    }

    if (bestMatch) {
      bestMatch.el.scrollIntoView?.({ behavior: 'instant', block: 'nearest' });
      await new Promise(resolve => setTimeout(resolve, 120));
      triggerRealClick(bestMatch.el);
      await new Promise(resolve => setTimeout(resolve, 300));

      const tambonEl = requireMultiple
        ? findVatDuplicateInput('แขวง/ตำบล', 'แขวง/ตำบล')
        : findInputSmart('แขวง/ตำบล', 'แขวง/ตำบล', occurrence);
      const amphoeEl = requireMultiple
        ? findVatDuplicateInput('เขต/อำเภอ', 'เขต/อำเภอ')
        : findInputSmart('เขต/อำเภอ', 'เขต/อำเภอ', occurrence);
      const provinceEl = requireMultiple
        ? findVatDuplicateInput('จังหวัด', 'จังหวัด')
        : findInputSmart('จังหวัด', 'จังหวัด', occurrence);

      const filledTambon = normalizeThai(tambonEl?.value || '').trim();
      const filledAmphoe = normalizeThai(amphoeEl?.value || '').trim();
      const filledProvince = normalizeThai(provinceEl?.value || '').trim();

      return {
        tambon: filledTambon || bestMatch.segs[0] || targetTambon,
        amphoe: filledAmphoe || bestMatch.segs[1] || targetAmphoe,
        province: filledProvince || bestMatch.segs[2] || targetProvince
      };
    }

    return null;
  }

  // ==================== กรอกส่วนขอใบกำกับภาษี (VAT) ====================
  async function fillVatSection(vat, warnings = null, issues = null) {
    if (!vat || !vat.hasVat) return;

    // ทำความสะอาดข้อมูลซ้ำอีกครั้งตอนวาง (กันกรณีมีข้อมูลเก่า สระอำแยก หรือเบอร์โทรติดค้างอยู่)
    const cleanVatPhone =
      extractPhoneNumber(vat.phone || '') ||
      extractPhoneNumber(vat.companyName || '') ||
      extractPhoneNumber(vat.address || '');
    let cleanCompany = stripPhoneFromText(normalizeThai(vat.companyName || ''));
    let cleanBranch = normalizeThai(vat.branch || '');
    if (!cleanBranch) {
      const bm = cleanCompany.match(/(\(\s*สำนักงานใหญ่\s*\)|สำนักงานใหญ่|\(\s*สาขา[^)]*\)|สาขา\s*[^\s]+)/i);
      if (bm) {
        cleanBranch = normalizeThai(bm[1].trim());
        cleanCompany = cleanCompany.replace(bm[1], '').replace(/\s{2,}/g, ' ').trim();
      }
    }

    let cleanVatAddr = stripPhoneFromText(normalizeThai(vat.address || ''));
    const cleanTambon = normalizeThai(vat.tambon || '') || (cleanVatAddr.match(/(?:แขวง|ตำบล|ต\.)\s*([^\s]+)/)?.[1] || '');
    const cleanAmphoe = normalizeThai(vat.amphoe || '') || (cleanVatAddr.match(/(?:เขต|อำเภอ|อ\.)\s*([^\s]+)/)?.[1] || '');
    const addrCut = cleanVatAddr.match(/(?:\s|^)(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|\d{5}\b)/);
    if (addrCut && typeof addrCut.index === 'number') {
      cleanVatAddr = cleanVatAddr.slice(0, addrCut.index).trim();
    }

    const vatLabel = Array.from(document.querySelectorAll('label, div, span, p')).find(
      el => normalizeThai(el.innerText || '').trim() === 'ขอใบกำกับภาษี'
    );
    if (vatLabel) {
      const container = (typeof vatLabel.closest === 'function' ? vatLabel.closest('label, div') : null) || vatLabel.parentElement;
      const checkbox = container ? container.querySelector('input[type="checkbox"]') : null;
      if (checkbox && !checkbox.checked) {
        triggerRealClick(checkbox);
      } else if (!checkbox) {
        triggerRealClick(vatLabel);
      }
    }

    await clickModalButtonByText('ไม่ใช่', 10);
    await new Promise(r => setTimeout(r, 350));

    const cleanTaxIdDigits = String(vat.taxId || '').replace(/\D/g, '');
    const isJuristicVat = Boolean(vat.isJuristic || /^0\d{12}$/.test(cleanTaxIdDigits));

    selectRadioByText(isJuristicVat ? 'นิติบุคคล' : 'บุคคลธรรมดา');
    await new Promise(r => setTimeout(r, 350));

    for (let w = 0; w < 8; w++) {
      if (findInputSmart('หมายเลขประจำตัวผู้เสียภาษี', 'Enter หมายเลขประจำตัวผู้เสียภาษี', 0)) break;
      await new Promise(r => setTimeout(r, 180));
    }

    const pushVatIssue = (field, reason, inputEl = null) => {
      if (inputEl) highlightErrorInput(inputEl);
      if (Array.isArray(issues)) issues.push({ group: 'ใบกำกับภาษี (VAT)', field, reason, inputEl });
    };

    if (isJuristicVat) {
      const compInput = findInputSmart('ชื่อบริษัท', 'Enter ชื่อบริษัท', 0);
      if (!cleanCompany) {
        pushVatIssue('ชื่อบริษัท (VAT)', 'ไม่พบชื่อบริษัทในแชท กรุณากรอกเอง', compInput);
      } else if (looksLikeAddressNotName(cleanCompany)) {
        pushVatIssue('ชื่อบริษัท (VAT)', `ข้อมูล "${cleanCompany}" ดูเหมือนที่อยู่ ไม่ใช่ชื่อบริษัท (เว้นว่างไว้ให้กรอกเอง)`, compInput);
      } else {
        setNativeInputValue(compInput, cleanCompany);
      }
      const branchInput =
        findInputSmart('สำนักงานใหญ่ / สาขา', 'Enter สำนักงานใหญ่ / สาขา', 0) ||
        findInputSmart('สำนักงานใหญ่/สาขา', '', 0);
      if (branchInput && cleanBranch) {
        setNativeInputValue(branchInput, cleanBranch);
      }
    } else {
      const fallbackSplit = splitThaiPersonName(cleanCompany);
      const vatFirstName = stripPhoneFromText(normalizeThai(vat.firstName || '')) || fallbackSplit.firstName || cleanCompany;
      const vatLastName = stripPhoneFromText(normalizeThai(vat.lastName || '')) || fallbackSplit.lastName || '';

      const vatFirstInput = findVatDuplicateInput('ชื่อ', 'Enter ชื่อ');
      const vatLastInput = findVatDuplicateInput('นามสกุล', 'Enter นามสกุล');

      if (!vatFirstName) {
        pushVatIssue('ชื่อ (VAT)', 'ไม่พบชื่อผู้ขอใบกำกับภาษี กรุณากรอกเอง', vatFirstInput);
      } else if (looksLikeAddressNotName(vatFirstName)) {
        pushVatIssue('ชื่อ (VAT)', `ข้อมูล "${vatFirstName}" ดูเหมือนที่อยู่ ไม่ใช่ชื่อคน (เว้นว่างไว้ให้กรอกเอง)`, vatFirstInput);
      } else if (vatFirstInput) {
        setNativeInputValue(vatFirstInput, vatFirstName);
      }

      if (vatLastName) {
        if (looksLikeAddressNotName(vatLastName)) {
          pushVatIssue('นามสกุล (VAT)', `ข้อมูล "${vatLastName}" ดูเหมือนที่อยู่ ไม่ใช่นามสกุล (เว้นว่างไว้ให้กรอกเอง)`, vatLastInput);
        } else if (vatLastInput) {
          setNativeInputValue(vatLastInput, vatLastName);
        }
      } else {
        pushVatIssue('นามสกุล (VAT)', 'ไม่พบนามสกุลผู้ขอใบกำกับภาษี กรุณากรอกเอง', vatLastInput);
      }
    }

    const taxIdInput = findInputSmart('หมายเลขประจำตัวผู้เสียภาษี', 'Enter หมายเลขประจำตัวผู้เสียภาษี', 0);
    if (/^\d{13}$/.test(cleanTaxIdDigits)) {
      setNativeInputValue(taxIdInput, cleanTaxIdDigits);
    } else {
      pushVatIssue(
        'เลขประจำตัวผู้เสียภาษี',
        cleanTaxIdDigits ? `เลข "${cleanTaxIdDigits}" ไม่ครบ 13 หลัก (เว้นว่างไว้ให้ตรวจสอบ)` : 'ไม่พบเลขประจำตัวผู้เสียภาษี 13 หลัก',
        taxIdInput
      );
    }

    const vatPhoneInputEl = findVatDuplicateInput('หมายเลขโทรศัพท์', 'Enter หมายเลขโทรศัพท์');
    if (cleanVatPhone) {
      const fillVatPhoneOnce = () => {
        const vatPhoneInput = findVatDuplicateInput('หมายเลขโทรศัพท์', 'Enter หมายเลขโทรศัพท์');
        if (vatPhoneInput) {
          setNativeInputValue(vatPhoneInput, cleanVatPhone);
        }
      };
      fillVatPhoneOnce();
      await new Promise(r => setTimeout(r, 150));
      fillVatPhoneOnce();
    } else {
      pushVatIssue('หมายเลขโทรศัพท์ (VAT)', 'ไม่พบเบอร์โทรศัพท์ในข้อมูลใบกำกับภาษี (ช่องยังว่าง)', vatPhoneInputEl);
    }

    const vatEmailInput = findInputSmart('อีเมล', 'Enter อีเมล', -1);
    if (vat.email) {
      const cleanEmail = cleanThaiValue(vat.email).trim();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
        setNativeInputValue(vatEmailInput, cleanEmail);
      } else {
        pushVatIssue('อีเมล (VAT)', `รูปแบบอีเมล "${cleanEmail}" ไม่ถูกต้อง`, vatEmailInput);
      }
    } else {
      pushVatIssue('อีเมล (VAT)', 'ไม่พบอีเมลในข้อมูลใบกำกับภาษี (ช่องยังว่าง)', vatEmailInput);
    }

    const vatZipMatched = await fillPostalCodeAutocomplete({
      ...vat,
      tambon: cleanTambon,
      amphoe: cleanAmphoe
    }, -1, { requireMultiple: true });
    if (!vatZipMatched) {
      const vatZipInput = findVatDuplicateInput('รหัสไปรษณีย์', 'รหัสไปรษณีย์');
      const rawVatZip = normalizeThai(vat.postalCode || '').trim();
      if (rawVatZip) {
        if (Array.isArray(warnings)) warnings.push(normalizeThai('รหัสไปรษณีย์ VAT'));
        pushVatIssue('รหัสไปรษณีย์ (VAT)', `ไม่พบ/เลือกตำบลสำหรับรหัส ปณ. "${rawVatZip}" ไม่ได้`, vatZipInput);
      } else {
        if (Array.isArray(warnings)) warnings.push(normalizeThai('ไม่พบรหัสไปรษณีย์ VAT'));
        pushVatIssue('รหัสไปรษณีย์ (VAT)', 'ไม่พบรหัสไปรษณีย์ในข้อมูลใบกำกับภาษี (ต้องกรอก ปณ. และเลือกตำบล/อำเภอ/จังหวัด)', vatZipInput);
      }
      const vatProvInput = findVatDuplicateInput('จังหวัด', 'จังหวัด');
      const vatAmphoeInput = findVatDuplicateInput('เขต/อำเภอ', 'เขต/อำเภอ');
      const vatTambonInput = findVatDuplicateInput('แขวง/ตำบล', 'แขวง/ตำบล');
      if (vatProvInput) setNativeInputValue(vatProvInput, cleanThaiValue(vat.province));
      if (vatAmphoeInput) setNativeInputValue(vatAmphoeInput, cleanAmphoe);
      if (vatTambonInput) setNativeInputValue(vatTambonInput, cleanTambon);
    }

    cleanVatAddr = stripTrailingAddressAdminParts(cleanVatAddr, {
      tambon: vatZipMatched?.tambon || cleanTambon,
      amphoe: vatZipMatched?.amphoe || cleanAmphoe,
      province: vatZipMatched?.province || vat.province
    });

    if (!cleanVatAddr) {
      const vatAddrInput = findVatDuplicateInput('ที่อยู่', 'Enter ที่อยู่');
      pushVatIssue('ที่อยู่ (VAT)', 'ไม่พบที่อยู่ใบกำกับภาษี (เว้นว่างไว้ให้กรอกเอง)', vatAddrInput);
    } else {
      await fillAddressReliably(cleanVatAddr, -1, { requireMultiple: true });
    }
  }

  // ==================== หาช่องจำนวน (input/ตัวเลข) บนแถวเดียวกัน (ป้องกันหยิบช่องราคา "0" ผิดช่อง) ====================
  function findRowQuantityElement(anchorInput, { hasTrashButton = false, hasPriceInput = true } = {}) {
    if (!anchorInput) return null;
    const ar = anchorInput.getBoundingClientRect();
    const anchorCenterY = (ar.top + ar.bottom) / 2;

    const rowInputs = getAllVisibleInputs()
      .filter(inp => {
        if (inp === anchorInput) return false;
        const ir = inp.getBoundingClientRect();
        const cY = (ir.top + ir.bottom) / 2;
        return Math.abs(cY - anchorCenterY) <= 40 && ir.left >= ar.right - 10;
      })
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

    // ในแถว DIY: [productInput] [ - | qty | + ] [ priceInput ]
    // ช่องราคาคือ input ขวาสุดเสมอ -> ห้ามเลือก input ตัวเดียวที่อยู่ขวาสุด หรือ input ที่มีค่า "0" เป็นช่องจำนวนเด็ดขาด
    // ในแถวโปรคอมเซ็ต (hasPriceInput = false): [mainInput] [ - | qty | + ] [ + อัพเกรด ] ไม่มีช่องราคา
    const diyPriceInput = !hasTrashButton && hasPriceInput && rowInputs.length > 0 ? rowInputs[rowInputs.length - 1] : null;
    const diyPriceLeft = diyPriceInput ? diyPriceInput.getBoundingClientRect().left : Infinity;

    if (!hasTrashButton && !hasPriceInput && rowInputs.length >= 1) {
      const comsetQtyInp = rowInputs.find(inp => {
        const ir = inp.getBoundingClientRect();
        const v = String(inp.value || '').trim();
        const num = parseInt(v, 10);
        return ir.width <= 110 && /^\d{1,3}$/.test(v) && num >= 1;
      });
      if (comsetQtyInp) return comsetQtyInp;
    } else if (rowInputs.length >= 2) {
      if (!hasTrashButton) {
        // เลือกเฉพาะ input ที่อยู่ทางซ้ายของช่องราคา และค่าเป็นจำนวนเต็ม >= 1
        const qtyCandidates = rowInputs.slice(0, -1).filter(inp => {
          const ir = inp.getBoundingClientRect();
          const v = String(inp.value || '').trim();
          const num = parseInt(v, 10);
          return ir.width <= 110 && /^\d{1,3}$/.test(v) && num >= 1;
        });
        if (qtyCandidates.length > 0) return qtyCandidates[0];
      } else {
        const second = rowInputs[1];
        const v = String(second.value || '').trim();
        const num = parseInt(v, 10);
        if (/^\d{1,3}$/.test(v) && num >= 1) return second;
      }
    }

    // ช่องตัวเลขจำนวนแบบ <div>/<span> (จำนวนต้อง >= 1 และในแถว DIY ต้องอยู่ซ้ายของช่องราคา)
    const leafNums = Array.from(document.querySelectorAll('div, span, p')).filter(el => {
      if (!isVisible(el)) return false;
      const r = el.getBoundingClientRect();
      const cY = (r.top + r.bottom) / 2;
      if (Math.abs(cY - anchorCenterY) > 35 || r.left < ar.right - 5) return false;
      if (!hasTrashButton && hasPriceInput && r.right > diyPriceLeft + 8) return false;
      if (r.width > 95 || r.height > 55) return false;
      const txt = normalizeThai(el.innerText || el.textContent || '').trim();
      if (!/^\d{1,3}$/.test(txt) || parseInt(txt, 10) < 1) return false;
      const hasChild = Array.from(el.children || []).some(
        ch => isVisible(ch) && normalizeThai(ch.innerText || ch.textContent || '').trim() === txt
      );
      return !hasChild;
    });
    if (leafNums.length > 0) {
      leafNums.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      return leafNums[0];
    }
    return null;
  }

  function readQuantityValue(qtyEl) {
    if (!qtyEl) return null;
    const raw = (qtyEl.tagName === 'INPUT' || qtyEl.tagName === 'TEXTAREA')
      ? String(qtyEl.value || '').trim()
      : normalizeThai(qtyEl.innerText || qtyEl.textContent || '').trim();
    const num = parseInt(raw, 10);
    return isNaN(num) ? null : num;
  }

  // ==================== หาปุ่ม "+" เพิ่มจำนวนสินค้าบนแถวเดียวกัน (รองรับ button, div/span, SVG และช่องตัวเลข) ====================
  function findRowPlusButton(anchorInput, { hasTrashButton = false, hasPriceInput = true } = {}) {
    if (!anchorInput) return null;
    const ar = anchorInput.getBoundingClientRect();
    const anchorCenterY = (ar.top + ar.bottom) / 2;
    const isUpgradeActionText = (t) => t.includes('อัพเกรด') || t.includes('อัปเกรด');
    const isInsideUpgradeButton = (el) => {
      const btnParent = typeof el.closest === 'function' ? el.closest('button, [role="button"]') : null;
      if (!btnParent) return false;
      const pt = normalizeThai(btnParent.innerText || btnParent.textContent || '').trim();
      return isUpgradeActionText(pt);
    };

    const unwrapClickable = (el) => {
      const btnParent = typeof el.closest === 'function' ? el.closest('button, [role="button"]') : null;
      if (btnParent) {
        const pt = normalizeThai(btnParent.innerText || btnParent.textContent || '').trim();
        if (isUpgradeActionText(pt)) return null;
        if (isVisible(btnParent)) {
          const pr = btnParent.getBoundingClientRect();
          if (pr.width >= 10 && pr.width <= 95 && pr.height >= 10 && pr.height <= 70) return btnParent;
        }
      }
      return el;
    };

    // 1) ค้นหาปุ่มที่มีข้อความ "+" / "＋" / aria-label เพิ่ม อย่างชัดเจน (รองรับทั้ง button, div, span, a)
    const explicitCandidates = Array.from(
      document.querySelectorAll('button, [role="button"], input[type="button"], a, div, span')
    ).filter(el => {
      if (!isVisible(el) || el === anchorInput) return false;
      const br = el.getBoundingClientRect();
      const btnCenterY = (br.top + br.bottom) / 2;
      if (Math.abs(btnCenterY - anchorCenterY) > 38 || br.left < ar.right - 8) return false;
      if (br.width < 10 || br.width > 95 || br.height < 10 || br.height > 70) return false;

      const txt = normalizeThai(el.innerText || el.textContent || '').trim();
      if (isUpgradeActionText(txt) || isInsideUpgradeButton(el)) return false;
      const aria = normalizeThai(el.getAttribute('aria-label') || el.getAttribute('title') || '').toLowerCase();
      const isExplicit =
        txt === '+' ||
        txt === '＋' ||
        /^add$/i.test(txt) ||
        aria.includes('plus') ||
        aria.includes('increase') ||
        aria.includes('increment') ||
        aria.includes('เพิ่ม');
      if (!isExplicit) return false;

      if (el.tagName === 'DIV' || el.tagName === 'SPAN') {
        const hasSameChild = Array.from(el.children || []).some(
          ch => isVisible(ch) && normalizeThai(ch.innerText || ch.textContent || '').trim() === txt
        );
        if (hasSameChild) return false;
      }
      return true;
    });

    if (explicitCandidates.length > 0) {
      explicitCandidates.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
      return unwrapClickable(explicitCandidates[0]);
    }

    // 2) ค้นหาปุ่มที่วางชิดด้านขวาของช่องตัวเลขจำนวน (qtyEl) รองรับทั้ง <button> และ <div>/<span> ที่มี SVG
    const qtyEl = findRowQuantityElement(anchorInput, { hasTrashButton, hasPriceInput });
    if (qtyEl) {
      const qr = qtyEl.getBoundingClientRect();
      const qCenterY = (qr.top + qr.bottom) / 2;

      const rightOfQty = Array.from(
        document.querySelectorAll('button, [role="button"], input[type="button"], a, div, span')
      ).filter(el => {
        if (!isVisible(el) || el === anchorInput || el === qtyEl) return false;
        if (typeof el.contains === 'function' && el.contains(qtyEl)) return false;
        if (typeof qtyEl.contains === 'function' && qtyEl.contains(el)) return false;
        if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return false;
        if (typeof el.querySelector === 'function' && el.querySelector('input, textarea')) return false;

        const br = el.getBoundingClientRect();
        const bCenterY = (br.top + br.bottom) / 2;
        if (Math.abs(bCenterY - qCenterY) > 30) return false;
        if (br.left < qr.right - 14 || br.left - qr.right > 50) return false;
        if (br.width < 10 || br.width > 75 || br.height < 10 || br.height > 65) return false;

        const txt = normalizeThai(el.innerText || el.textContent || '').trim();
        if (isUpgradeActionText(txt) || isInsideUpgradeButton(el)) return false;
        const aria = normalizeThai(el.getAttribute('aria-label') || '').toLowerCase();
        if (txt === '-' || txt === '−' || aria.includes('minus') || aria.includes('delete') || aria.includes('remove') || aria.includes('ลบ')) {
          return false;
        }
        if (el.tagName === 'DIV' || el.tagName === 'SPAN') {
          const hasSvg = typeof el.querySelector === 'function' && Boolean(el.querySelector('svg'));
          const nonSvgChildren = Array.from(el.children || []).filter(
            ch => String(ch.tagName || '').toUpperCase() !== 'SVG' && isVisible(ch)
          );
          if (!hasSvg && nonSvgChildren.length > 0) return false;
        }
        return true;
      });

      if (rightOfQty.length > 0) {
        rightOfQty.sort((a, b) => {
          const distDiff = (a.getBoundingClientRect().left - qr.right) - (b.getBoundingClientRect().left - qr.right);
          if (Math.abs(distDiff) > 6) return distDiff;
          const aIsBtn = a.tagName === 'BUTTON' || a.getAttribute('role') === 'button' ? 0 : 1;
          const bIsBtn = b.tagName === 'BUTTON' || b.getAttribute('role') === 'button' ? 0 : 1;
          return aIsBtn - bIsBtn;
        });
        return unwrapClickable(rightOfQty[0]);
      }
    }

    // 3) Fallback สำหรับปุ่ม <button> ไอคอน SVG บนแถวเดียวกัน
    let filteredOutTrash = false;
    const candidateBtns = Array.from(document.querySelectorAll('button, [role="button"]')).filter(btn => {
      if (!isVisible(btn)) return false;
      const br = btn.getBoundingClientRect();
      const btnCenterY = (br.top + br.bottom) / 2;
      if (Math.abs(btnCenterY - anchorCenterY) > 38 || br.left < ar.right - 5) return false;
      if (br.width < 10 || br.width > 90 || br.height < 10 || br.height > 70) return false;

      const txt = normalizeThai(btn.innerText || btn.textContent || '').trim();
      if (isUpgradeActionText(txt) || isInsideUpgradeButton(btn)) return false;
      const aria = normalizeThai(btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
      if (aria.includes('delete') || aria.includes('remove') || aria.includes('ลบ')) {
        filteredOutTrash = true;
        return false;
      }
      if (
        txt === '-' ||
        txt === '−' ||
        aria.includes('minus') ||
        aria.includes('decrease')
      ) {
        return false;
      }
      return txt.length <= 8;
    });

    if (candidateBtns.length === 0) return null;
    candidateBtns.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

    if (hasTrashButton && !filteredOutTrash) {
      return candidateBtns.length >= 2 ? candidateBtns[candidateBtns.length - 2] : null;
    }
    return candidateBtns[candidateBtns.length - 1];
  }

  async function clickRowQuantityPlus(anchorInput, targetQty, { hasTrashButton = false, hasPriceInput = true } = {}) {
    const qty = parseInt(targetQty, 10) || 1;
    if (qty <= 1 || !anchorInput) return false;

    const initialQtyEl = findRowQuantityElement(anchorInput, { hasTrashButton, hasPriceInput });
    const initialVal = readQuantityValue(initialQtyEl);
    if (initialVal !== null && initialVal >= qty) return true;

    let plusBtn = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = findRowPlusButton(anchorInput, { hasTrashButton, hasPriceInput });
      if (candidate && !candidate.disabled && candidate.getAttribute('aria-disabled') !== 'true') {
        plusBtn = candidate;
        break;
      }
      await new Promise(r => setTimeout(r, 140));
    }

    if (plusBtn) {
      plusBtn.scrollIntoView?.({ behavior: 'instant', block: 'center' });
      triggerRealClick(plusBtn);
      await new Promise(r => setTimeout(r, 180));

      let currentQty = readQuantityValue(findRowQuantityElement(anchorInput, { hasTrashButton, hasPriceInput }) || initialQtyEl);
      let useParentBtn = false;

      // หากกดปุ่มลูกแล้วยอดยังไม่ขยับ ลองกด parent element ที่ครอบปุ่มนั้น
      if (initialVal !== null && currentQty === initialVal && plusBtn.parentElement && isVisible(plusBtn.parentElement)) {
        const pr = plusBtn.parentElement.getBoundingClientRect();
        const containsQty = initialQtyEl && typeof plusBtn.parentElement.contains === 'function' && plusBtn.parentElement.contains(initialQtyEl);
        if (!containsQty && pr.width <= 90 && pr.height <= 70) {
          triggerRealClick(plusBtn.parentElement);
          await new Promise(r => setTimeout(r, 180));
          currentQty = readQuantityValue(findRowQuantityElement(anchorInput, { hasTrashButton, hasPriceInput }) || initialQtyEl);
          if (currentQty !== null && currentQty > initialVal) {
            plusBtn = plusBtn.parentElement;
            useParentBtn = true;
          }
        }
      }

      if (initialVal !== null && currentQty !== null && currentQty > initialVal) {
        let safety = 0;
        while (currentQty < qty && safety < qty + 2) {
          safety++;
          let liveBtn = plusBtn;
          if (!useParentBtn) {
            liveBtn = findRowPlusButton(anchorInput, { hasTrashButton, hasPriceInput }) || plusBtn;
          } else if (plusBtn && plusBtn.isConnected === false) {
            const refreshed = findRowPlusButton(anchorInput, { hasTrashButton, hasPriceInput });
            liveBtn = refreshed?.parentElement || refreshed || plusBtn;
          }
          if (!liveBtn || liveBtn.disabled || liveBtn.getAttribute('aria-disabled') === 'true') break;
          triggerRealClick(liveBtn);
          await new Promise(r => setTimeout(r, 180));
          const nextQty = readQuantityValue(findRowQuantityElement(anchorInput, { hasTrashButton, hasPriceInput }) || initialQtyEl);
          if (nextQty === null || nextQty <= currentQty) break;
          currentQty = nextQty;
        }
        if (currentQty >= qty) return true;
      } else if (initialVal === null) {
        for (let c = 1; c < qty - 1; c++) {
          const liveBtn = useParentBtn ? plusBtn : (findRowPlusButton(anchorInput, { hasTrashButton, hasPriceInput }) || plusBtn);
          if (!liveBtn || liveBtn.disabled || liveBtn.getAttribute('aria-disabled') === 'true') break;
          triggerRealClick(liveBtn);
          await new Promise(r => setTimeout(r, 180));
        }
        return true;
      }
    }

    // Fallback สุดท้าย: หากช่องจำนวนเป็น <input> ที่แก้ค่าได้ตรงๆ ให้กรอกเลขจำนวนลงไปเลย
    const liveQtyEl = findRowQuantityElement(anchorInput, { hasTrashButton, hasPriceInput }) || initialQtyEl;
    if (liveQtyEl && liveQtyEl.tagName === 'INPUT' && !liveQtyEl.disabled && !liveQtyEl.readOnly) {
      triggerRealClick(liveQtyEl);
      setNativeInputValue(liveQtyEl, String(qty));
      liveQtyEl.dispatchEvent(new Event('blur', { bubbles: true }));
      await new Promise(r => setTimeout(r, 150));
      return true;
    }

    return false;
  }

  // ==================== วางรายการอะไหล่ทีละช่องในโหมด "จัดสเปกเอง" ====================
  async function fillDiyBuildComponents(components, warnings = null) {
    if (!Array.isArray(components) || components.length === 0) return;

    for (const comp of components) {
      const sectionName = normalizeThai(comp.sectionName || '').toUpperCase().trim();
      const productName = normalizeThai(comp.productName || '').trim();
      if (!sectionName || !productName) continue;

      const warnMsg = normalizeThai(`DIY ${sectionName} (ไม่พบสต็อก > 0)`);

      let sectionInput = null;
      for (let w = 0; w < 12; w++) {
        sectionInput = findInputSmart(sectionName, `เลือก ${sectionName}`, 0);
        if (sectionInput) break;
        await new Promise(r => setTimeout(r, 180));
      }

      if (!sectionInput) {
        if (Array.isArray(warnings)) warnings.push(warnMsg);
        continue;
      }

      sectionInput.scrollIntoView?.({ behavior: 'instant', block: 'center' });
      triggerRealClick(sectionInput);
      await new Promise(r => setTimeout(r, 120));
      setNativeInputValue(sectionInput, productName);

      const selected = await selectBestStockAutocompleteOption(sectionInput, productName);
      if (!selected && Array.isArray(warnings)) {
        warnings.push(warnMsg);
      }

      // กดปุ่ม "+" เพิ่มจำนวนตาม [xN ชิ้น] บนแถวอะไหล่ DIY (รองรับ button, div/span, SVG และกรอกช่องจำนวนโดยตรง)
      const targetQty = parseInt(comp.quantity, 10) || 1;
      if (targetQty > 1) {
        await new Promise(r => setTimeout(r, 250));
        const liveSectionInput =
          (sectionInput && sectionInput.isConnected !== false && isVisible(sectionInput) ? sectionInput : null) ||
          findInputSmart(sectionName, '', 0) ||
          findInputSmart(sectionName, `เลือก ${sectionName}`, 0) ||
          sectionInput;
        await clickRowQuantityPlus(liveSectionInput, targetQty, { hasTrashButton: false });
      }
    }
  }

  // ==================== กด "+ เพิ่มสินค้าเพิ่มเติม" + วางชื่อสินค้า + เลือกสต็อก + เติมราคาถ้าเป็น 0 + กดปุ่ม "+" ====================
  async function addAdditionalProductItem(itemText, selectFromDropdown = true, quantity = 1, unitPrice = 0, warnings = null) {
    const cleanItemText = normalizeThai(itemText || '').trim();
    if (!cleanItemText) return false;

    const isShirtItem = isShirtStockItem(cleanItemText);
    const shortName = cleanItemText.length > 44
      ? cleanItemText.slice(0, 43).trim() + '…'
      : cleanItemText;
    const warnMsg = normalizeThai(`สินค้าเพิ่ม: ${shortName} (ไม่พบสต็อก > 0)`);

    const beforeInputs = new Set(getAllVisibleInputs());

    let addBtn = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      const btns = Array.from(document.querySelectorAll('button, [role="button"], div, span, a')).filter(el => {
        if (!isVisible(el)) return false;
        const txt = normalizeThai(el.innerText || '').trim();
        const r = el.getBoundingClientRect();
        return txt.includes('เพิ่มสินค้าเพิ่มเติม') && r.width > 80 && r.height > 20 && r.height < 85;
      });

      if (btns.length > 0) {
        addBtn = btns.find(b => b.tagName === 'BUTTON') || btns[btns.length - 1];
        break;
      }
      await new Promise(r => setTimeout(r, 200));
    }

    if (!addBtn) {
      if (!isShirtItem && Array.isArray(warnings)) warnings.push(warnMsg);
      return false;
    }

    addBtn.scrollIntoView?.({ behavior: 'instant', block: 'center' });
    triggerRealClick(addBtn);

    let newRowInputs = [];
    for (let attempt = 0; attempt < 12; attempt++) {
      await new Promise(r => setTimeout(r, 200));
      newRowInputs = getAllVisibleInputs().filter(inp => !beforeInputs.has(inp));
      if (newRowInputs.length > 0) break;
    }

    if (newRowInputs.length === 0) {
      if (!isShirtItem && Array.isArray(warnings)) warnings.push(warnMsg);
      return false;
    }

    newRowInputs.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    const prodInput = newRowInputs[0];

    const cleanSearch = selectFromDropdown
      ? cleanItemText.replace(/^เสื้อ\s*:?\s*/i, 'เสื้อ ').trim()
      : cleanItemText;

    prodInput.scrollIntoView?.({ behavior: 'instant', block: 'center' });
    triggerRealClick(prodInput);
    setNativeInputValue(prodInput, cleanSearch);

    let selected = true;
    if (selectFromDropdown) {
      selected = await selectBestStockAutocompleteOption(prodInput, cleanSearch);
      if (!selected && !isShirtItem && Array.isArray(warnings)) {
        warnings.push(warnMsg);
      }
    }

    await new Promise(r => setTimeout(r, 250));
    const pr = prodInput.getBoundingClientRect();

    const parsedUnitPrice = Number(unitPrice) || 0;
    if (parsedUnitPrice > 0) {
      const rowInputs = getAllVisibleInputs().filter(inp => {
        if (inp === prodInput) return false;
        const ir = inp.getBoundingClientRect();
        return Math.abs(ir.top - pr.top) < 35 && ir.left > pr.right - 10;
      });
      rowInputs.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

      const priceInput = rowInputs[0];
      if (priceInput) {
        const currentPriceVal = parseFloat(String(priceInput.value || '').replace(/,/g, '')) || 0;
        if (currentPriceVal === 0) {
          triggerRealClick(priceInput);
          setNativeInputValue(priceInput, String(parsedUnitPrice));
          await new Promise(r => setTimeout(r, 180));
        }
      }
    }

    const targetQty = parseInt(quantity, 10) || 1;
    if (targetQty > 1) {
      await clickRowQuantityPlus(prodInput, targetQty, { hasTrashButton: true });
    }

    return selected;
  }

  // ==================== กดปุ่ม "+ อัพเกรด" ตามหมวดหมู่ (MEMORY / STORAGE / CASE ฯลฯ) ====================
  async function applyComsetUpgrades(upgrades, warnings = null, upgradedInStockCats = null) {
    if (!Array.isArray(upgrades) || upgrades.length === 0) return;

    for (const upg of upgrades) {
      const sectionName = normalizeThai(upg.sectionName || '').toUpperCase().trim();
      const productName = normalizeThai(upg.productName || '').trim();
      if (!sectionName || !productName) continue;

      const shortProd = productName.length > 44
        ? productName.slice(0, 43).trim() + '…'
        : productName;
      const warnMsg = normalizeThai(`อัพเกรด ${sectionName}: ${shortProd} (ไม่พบสต็อก > 0)`);
      const isOptionalAddonFallback =
        sectionName === 'MONITOR' ||
        sectionName === 'COOLING SYSTEM' ||
        /\b(?:MONITOR|AIR\s*COOLER|LIQUID\s*COOLER)\b|จอมอนิเตอร์|ซิงค์ลม|ชุดน้ำ/i.test(productName);
      const fallbackToAddon = async () => {
        const fallbackQty = parseInt(upg.quantity, 10) || 1;
        const absDelta = Math.abs(Number(upg.priceDelta) || 0);
        const fallbackPrice =
          Number(upg.unitPrice) || (fallbackQty > 1 ? Math.round((absDelta / fallbackQty) * 100) / 100 : absDelta);
        await addAdditionalProductItem(productName, true, fallbackQty, fallbackPrice, warnings);
      };

      let mainSectionInput = null;
      const maxSlotAttempts = isOptionalAddonFallback ? 6 : 15;
      for (let w = 0; w < maxSlotAttempts; w++) {
        mainSectionInput = findInputSmart(sectionName, '', 0);
        if (mainSectionInput) break;
        await new Promise(r => setTimeout(r, 200));
      }
      if (!mainSectionInput) {
        if (isOptionalAddonFallback) {
          await fallbackToAddon();
        } else if (Array.isArray(warnings)) {
          warnings.push(warnMsg);
        }
        continue;
      }

      if (isOptionalAddonFallback && !String(mainSectionInput.value || '').trim()) {
        await fallbackToAddon();
        continue;
      }

      mainSectionInput.scrollIntoView?.({ behavior: 'instant', block: 'center' });
      await new Promise(r => setTimeout(r, 150));

      const findRowUpgradeButton = () => {
        const inp = findInputSmart(sectionName, '', 0) || mainSectionInput;
        let rowContainer = inp.parentElement;
        for (let d = 0; d < 6 && rowContainer; d++) {
          const btns = Array.from(rowContainer.querySelectorAll('button, [role="button"]')).filter(
            b => isVisible(b) && normalizeThai(b.innerText || '').includes('อัพเกรด')
          );
          if (btns.length === 1) return btns[0];
          if (btns.length > 1) break;
          rowContainer = rowContainer.parentElement;
        }

        const ir = inp.getBoundingClientRect();
        const sameRowBtns = Array.from(document.querySelectorAll('button, [role="button"]')).filter(b => {
          if (!isVisible(b) || !normalizeThai(b.innerText || '').includes('อัพเกรด')) return false;
          const br = b.getBoundingClientRect();
          return Math.abs(br.top - ir.top) < 40;
        });
        return sameRowBtns[0] || null;
      };

      const upgradeBtn = findRowUpgradeButton();
      if (!upgradeBtn || upgradeBtn.disabled || upgradeBtn.getAttribute('aria-disabled') === 'true') {
        if (isOptionalAddonFallback) {
          await fallbackToAddon();
        } else if (Array.isArray(warnings)) {
          warnings.push(warnMsg);
        }
        continue;
      }

      const beforeInputs = new Set(getAllVisibleInputs());
      triggerRealClick(upgradeBtn);

      let newUpgradeInput = null;
      for (let attempt = 0; attempt < 15; attempt++) {
        await new Promise(r => setTimeout(r, 200));
        newUpgradeInput = getAllVisibleInputs().find(inp => !beforeInputs.has(inp)) || null;
        if (newUpgradeInput) break;
        if (attempt === 5) {
          const retryBtn = findRowUpgradeButton();
          if (retryBtn) triggerRealClick(retryBtn);
        }
      }

      if (!newUpgradeInput) {
        if (Array.isArray(warnings)) warnings.push(warnMsg);
        continue;
      }

      newUpgradeInput.scrollIntoView?.({ behavior: 'instant', block: 'center' });
      triggerRealClick(newUpgradeInput);
      await new Promise(r => setTimeout(r, 150));
      setNativeInputValue(newUpgradeInput, productName);

      const selected = await selectBestStockAutocompleteOption(newUpgradeInput, productName);
      if (selected && upgradedInStockCats instanceof Set) {
        upgradedInStockCats.add(sectionName);
      }
      if (!selected && Array.isArray(warnings)) {
        warnings.push(warnMsg);
      }

      // หากรายการอัพเกรดมีจำนวน > 1 (เช่น [x2 ชิ้น]) ให้กดปุ่ม "+" เพิ่มจำนวนที่แถวหมวดหลัก (เช่น MEMORY) เฉพาะเมื่อเลือกสินค้าอัพเกรดสำเร็จ
      const targetQty = parseInt(upg.quantity, 10) || 1;
      if (selected && targetQty > 1) {
        await new Promise(r => setTimeout(r, 200));
        const liveMainInput =
          (mainSectionInput && mainSectionInput.isConnected !== false && isVisible(mainSectionInput) ? mainSectionInput : null) ||
          findInputSmart(sectionName, '', 0) ||
          mainSectionInput;
        await clickRowQuantityPlus(liveMainInput, targetQty, { hasTrashButton: false, hasPriceInput: false });
      }
    }
  }

  // ==================== ค้นหาและเลือกโปรคอมเซ็ต ====================
  async function fillProComsetSearchSelect(setCode) {
    const cleanSetName = normalizeThai(setCode || '').trim();
    if (!cleanSetName) return false;

    const allInputs = Array.from(document.querySelectorAll('input, textarea, [contenteditable="true"]'));
    const searchBox = allInputs.find(el => {
      const ph = normalizeThai(el.getAttribute('placeholder') || el.placeholder || '').trim();
      return ph.includes('ค้นหาโปรคอมเซต');
    });

    if (!searchBox) return false;

    searchBox.scrollIntoView?.({ behavior: 'instant', block: 'center' });
    triggerRealClick(searchBox);
    if (typeof searchBox.focus === 'function') searchBox.focus();

    await new Promise(resolve => setTimeout(resolve, 300));

    const activeInput =
      (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')
        ? document.activeElement
        : null) || searchBox;

    if (activeInput) {
      if (typeof activeInput.focus === 'function') activeInput.focus();
      setNativeInputValue(activeInput, cleanSetName);
    }

    let matchedOption = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 220));
      const candidates = Array.from(document.querySelectorAll(
        '[role="option"], li, [class*="option"], [class*="result"], [class*="item"], [class*="menu"] div, [class*="dropdown"] div, [class*="popover"] div, [class*="list"] div'
      )).filter(el => {
        if (el === activeInput || el === searchBox) return false;
        const r = el.getBoundingClientRect();
        const txt = normalizeThai(el.innerText || '').trim();
        const hasNestedMatch = Array.from(el.children || []).some(child =>
          normalizeThai(child.innerText || '').includes(cleanSetName) && child.getBoundingClientRect().height > 0
        );
        return r.width > 0 && r.height > 15 && r.height < 140 && txt.includes(cleanSetName) && txt.length < 300 && !hasNestedMatch;
      });

      if (candidates.length > 0) {
        const boxRect = (activeInput || searchBox).getBoundingClientRect();
        candidates.sort((a, b) => Math.abs(a.getBoundingClientRect().top - boxRect.bottom) - Math.abs(b.getBoundingClientRect().top - boxRect.bottom));
        matchedOption = candidates[0];
        break;
      }
    }

    if (matchedOption) {
      matchedOption.scrollIntoView?.({ behavior: 'instant', block: 'nearest' });
      await new Promise(resolve => setTimeout(resolve, 120));
      triggerRealClick(matchedOption);

      for (let wait = 0; wait < 15; wait++) {
        await new Promise(resolve => setTimeout(resolve, 200));
        const cpuInp = findInputSmart('CPU', '', 0);
        const memInp = findInputSmart('MEMORY', '', 0);
        if ((cpuInp && cpuInp.value) || (memInp && memInp.value)) {
          await new Promise(resolve => setTimeout(resolve, 250));
          break;
        }
      }
      return true;
    }

    return false;
  }

  // ==================== กรอกราคารวม / มัดจำ / เก็บปลายทาง ====================
  async function fillOrderPrices(totalStr, depositStr = '', codStr = '0') {
    const cleanTotal = normalizeThai(totalStr || '').trim();
    const hasExplicitDeposit =
      depositStr !== undefined &&
      depositStr !== null &&
      String(depositStr).trim() !== '';
    const cleanDeposit = hasExplicitDeposit
      ? normalizeThai(String(depositStr)).trim()
      : cleanTotal;
    const cleanCod = (codStr !== undefined && codStr !== null && String(codStr).trim() !== '')
      ? normalizeThai(String(codStr)).trim()
      : '0';
    if (!cleanTotal) return;

    const applyPricesOnce = () => {
      const totalInp = findInputSmart('ราคารวมทั้งหมด', '', 0);
      const depositInp = findInputSmart('จ่ายมัดจำ', '', 0);
      const codInp = findInputSmart('เก็บปลายทาง', '', 0);

      if (totalInp) setNativeInputValue(totalInp, cleanTotal);
      if (depositInp) setNativeInputValue(depositInp, cleanDeposit);
      if (codInp) setNativeInputValue(codInp, cleanCod);
    };

    applyPricesOnce();
    await new Promise(resolve => setTimeout(resolve, 500));
    applyPricesOnce();
  }

  // ==================== เงื่อนไขที่อยู่จัดส่งสำหรับออเดอร์รับสินค้าที่สาขานครนายก (เฉพาะฝั่ง iU ไม่ยุ่งกับ VAT) ====================
  const NAKHON_NAYOK_PICKUP_RE = /(?:รับ(?:สินค้า)?(?:เอง)?\s*(?:ที่)?\s*(?:สาขา|หน้าร้าน)|pickup\s*(?:branch|at)?)\s*(?:สาขา)?\s*นครนายก/i;
  const NAKHON_NAYOK_BRANCH_SHIPPING = {
    address: 'บริษัท ไอ แฮฟ ซีพียู จำกัด (สำนักงานใหญ่) เลขที่ 252 หมู่ 4',
    rawAddress: 'บริษัท ไอ แฮฟ ซีพียู จำกัด (สำนักงานใหญ่) เลขที่ 252 หมู่ 4 ตำบลหนองแสง อำเภอปากพลี จังหวัดนครนายก 26130',
    tambon: 'หนองแสง',
    amphoe: 'ปากพลี',
    province: 'นครนายก',
    postalCode: '26130'
  };

  function resolveIuShippingAddress(order) {
    if (!order || typeof order !== 'object') return order;
    const isNakhonNayok = Boolean(
      order.isNakhonNayokPickup ||
      NAKHON_NAYOK_PICKUP_RE.test(normalizeThai(order.address || '')) ||
      NAKHON_NAYOK_PICKUP_RE.test(normalizeThai(order.rawAddress || ''))
    );
    if (!isNakhonNayok) return order;
    return {
      ...order,
      ...NAKHON_NAYOK_BRANCH_SHIPPING,
      vat: order.vat
    };
  }

  // ==================== วางข้อมูลออเดอร์ทั้งหมดลงฟอร์ม + เก็บรายงานคำเตือน (Auto-Check Report) ====================
  async function executeChatFormPaste(rawOrder) {
    const order = resolveIuShippingAddress(rawOrder);
    const warnings = [];
    const issues = [];
    const pushCustIssue = (field, reason, inputEl = null) => {
      if (inputEl) highlightErrorInput(inputEl);
      issues.push({ group: 'ข้อมูลลูกค้า', field, reason, inputEl });
    };
    clearErrorFieldHighlights();
    removeIuErrorAlertModal();
    activeStockAlerts = [];
    if (Array.isArray(order.admetaStockAlerts)) {
      for (const alert of order.admetaStockAlerts) {
        if (alert && (alert.stock === 0 || alert.stock === 1)) {
          recordStockAlert(alert.name, alert.stock, alert.source || 'admeta', alert.category || '');
        }
      }
    }
    if (!order) return { warnings };

    const statusEl = document.getElementById('form-paste-status');
    if (statusEl) statusEl.innerHTML = `<span style="color:#1565c0; font-weight:bold;">${normalizeThai('กำลังวางข้อมูล...')}</span>`;

    await selectOrderChannel(order.channel || 'Facebook');

    setNativeInputValue(findInputSmart('ชื่อผู้ติดต่อ', 'Enter ชื่อผู้ติดต่อ', 0), cleanThaiValue(order.contactName));

    const custFirstInput = findInputSmart('ชื่อ', 'Enter ชื่อ', 0);
    const custLastInput = findInputSmart('นามสกุล', 'Enter นามสกุล', 0);
    const cleanFirst = cleanThaiValue(order.firstName).trim();
    const cleanLast = cleanThaiValue(order.lastName).trim();
    if (!cleanFirst) {
      pushCustIssue('ชื่อลูกค้า', 'ไม่พบชื่อลูกค้าในแชท กรุณากรอกเอง', custFirstInput);
    } else if (looksLikeAddressNotName(cleanFirst)) {
      pushCustIssue('ชื่อลูกค้า', `ข้อมูล "${cleanFirst}" ดูเหมือนที่อยู่ ไม่ใช่ชื่อคน (เว้นว่างไว้ให้กรอกเอง)`, custFirstInput);
    } else {
      setNativeInputValue(custFirstInput, cleanFirst);
    }
    if (cleanLast) {
      if (looksLikeAddressNotName(cleanLast)) {
        pushCustIssue('นามสกุลลูกค้า', `ข้อมูล "${cleanLast}" ดูเหมือนที่อยู่ ไม่ใช่นามสกุล (เว้นว่างไว้ให้กรอกเอง)`, custLastInput);
      } else {
        setNativeInputValue(custLastInput, cleanLast);
      }
    }

    const zipMatched = await fillPostalCodeAutocomplete(order, 0);
    if (!zipMatched) {
      const custZipInput = findInputSmart('รหัสไปรษณีย์', 'รหัสไปรษณีย์', 0);
      const rawCustZip = normalizeThai(order.postalCode || '').trim();
      if (rawCustZip) {
        warnings.push(normalizeThai('รหัสไปรษณีย์ลูกค้า'));
        pushCustIssue('รหัสไปรษณีย์ลูกค้า', `ไม่พบ/เลือกตำบลสำหรับรหัส ปณ. "${rawCustZip}" ไม่ได้`, custZipInput);
      } else {
        warnings.push(normalizeThai('ไม่พบรหัสไปรษณีย์ลูกค้า'));
        pushCustIssue('รหัสไปรษณีย์ลูกค้า', 'ไม่พบรหัสไปรษณีย์ในแชท (ต้องกรอก ปณ. และเลือกตำบล/อำเภอ/จังหวัดเอง)', custZipInput);
      }
      setNativeInputValue(findInputSmart('จังหวัด', 'จังหวัด', 0), cleanThaiValue(order.province));
      setNativeInputValue(findInputSmart('เขต/อำเภอ', 'เขต/อำเภอ', 0), cleanThaiValue(order.amphoe));
      setNativeInputValue(findInputSmart('แขวง/ตำบล', 'แขวง/ตำบล', 0), cleanThaiValue(order.tambon));
    }

    const cleanedCustomerAddr = stripTrailingAddressAdminParts(order.address, {
      tambon: zipMatched?.tambon || order.tambon,
      amphoe: zipMatched?.amphoe || order.amphoe,
      province: zipMatched?.province || order.province
    });
    if (!cleanedCustomerAddr) {
      const custAddrInput = findInputSmart('ที่อยู่', 'Enter ที่อยู่', 0);
      pushCustIssue('ที่อยู่ลูกค้า', 'ไม่พบที่อยู่จัดส่งในแชท กรุณากรอกเอง', custAddrInput);
    } else {
      await fillAddressReliably(cleanedCustomerAddr, 0);
    }

    const custPhoneInput = findInputSmart('หมายเลขโทรศัพท์', 'Enter หมายเลขโทรศัพท์', 0);
    const cleanPhoneDigits = String(order.phone || '').replace(/\D/g, '');
    if (/^0\d{8,9}$/.test(cleanPhoneDigits)) {
      setNativeInputValue(custPhoneInput, cleanPhoneDigits);
    } else {
      pushCustIssue(
        'หมายเลขโทรศัพท์',
        cleanPhoneDigits ? `เบอร์ "${cleanPhoneDigits}" ไม่ถูกต้อง (ควรมี 9–10 หลักขึ้นต้นด้วย 0)` : 'ไม่พบเบอร์โทรศัพท์ลูกค้า',
        custPhoneInput
      );
    }

    const cleanSbForNote = String(order.sbCode || '').trim().toUpperCase();
    const baseNote = cleanThaiValue(order.note || '').trim();
    const noteInput = findInputSmart('หมายเหตุ', 'Enter หมายเหตุ', 0);
    if (noteInput && (baseNote || cleanSbForNote)) {
      const existingNote = cleanThaiValue(noteInput.value || '').trim();
      let finalNote = baseNote || existingNote;
      if (cleanSbForNote && !finalNote.toUpperCase().includes(cleanSbForNote)) {
        finalNote = finalNote ? `${finalNote}\n${cleanSbForNote}` : cleanSbForNote;
      }
      if (finalNote) {
        setNativeInputValue(noteInput, finalNote);
      }
    }

    if (order.vat && order.vat.hasVat) {
      await fillVatSection(order.vat, warnings, issues);
    }

    const upgradedInStockCats = new Set();
    if (order.isDiyBuild) {
      if (!selectRadioByText('จัดสเปกเอง')) {
        selectRadioByText('จัดสเปคเอง');
      }
      await clickModalButtonByText('ตกลง', 6);
      await new Promise(r => setTimeout(r, 350));

      if (order.diyComponents && order.diyComponents.length > 0) {
        await fillDiyBuildComponents(order.diyComponents, warnings);
      }
      if (order.addonItems && order.addonItems.length > 0) {
        for (const addon of order.addonItems) {
          await addAdditionalProductItem(addon.productName, true, addon.quantity || 1, addon.unitPrice || 0, warnings);
        }
      }
      selectRadioByText(order.orderType || 'สั่งประกอบ');
    } else if (order.isSeparateItem) {
      selectRadioByText('สินค้าแยกชิ้น');
      await clickModalButtonByText('ตกลง', 10);
      await new Promise(r => setTimeout(r, 450));

      const itemsList = (order.separateItems && order.separateItems.length > 0)
        ? order.separateItems
        : (order.productName ? [{ productName: order.productName, quantity: 1, unitPrice: 0 }] : []);

      for (const item of itemsList) {
        await addAdditionalProductItem(item.productName, true, item.quantity || 1, item.unitPrice || 0, warnings);
      }
    } else {
      if (order.setCode) {
        const comsetSelected = await fillProComsetSearchSelect(order.setCode);
        if (!comsetSelected) {
          warnings.push(normalizeThai(`โปรคอมเซ็ต ${order.setCode}`));
        }
      }
      if (order.upgrades && order.upgrades.length > 0) {
        await applyComsetUpgrades(order.upgrades, warnings, upgradedInStockCats);
      }
      if (order.addonItems && order.addonItems.length > 0) {
        for (const addon of order.addonItems) {
          await addAdditionalProductItem(addon.productName, true, addon.quantity || 1, addon.unitPrice || 0, warnings);
        }
      }
      selectRadioByText(order.orderType || 'สั่งประกอบ');
    }

    if (order.shirtItem) {
      await addAdditionalProductItem(order.shirtItem, true, 1, 0, warnings);
    }

    if (order.totalAmount) {
      await fillOrderPrices(order.totalAmount, order.depositAmount, order.codAmount);
    }

    checkOrderPriceConsistency(order, warnings, issues);
    auditFilledOrderOnForm(order, warnings, issues);

    scanPageLowStockItems();
    const shortSlotMap = {
      CPU: 'CPU', MB: 'MAINBOARD', MAINBOARD: 'MAINBOARD', VGA: 'GRAPHIC CARD', GPU: 'GRAPHIC CARD', 'GRAPHIC CARD': 'GRAPHIC CARD',
      RAM: 'MEMORY', MEMORY: 'MEMORY', SSD: 'STORAGE', HDD: 'STORAGE', 'M.2': 'STORAGE', STORAGE: 'STORAGE',
      PSU: 'POWER SUPPLY', 'POWER SUPPLY': 'POWER SUPPLY', CASE: 'CASE', COOLER: 'COOLING SYSTEM', CS: 'COOLING SYSTEM',
      'COOLING SYSTEM': 'COOLING SYSTEM', MONITOR: 'MONITOR', ACC: 'ACCESSORY', ACCESSORY: 'ACCESSORY'
    };
    const stockAlerts = activeStockAlerts.map(({ category, name, stock, level, source }) => {
      const slotName = shortSlotMap[String(category || '').toUpperCase()] || '';
      const slot = slotName ? findIuSlotRowByCategory(slotName) : null;
      const resolvedByUpgrade = Boolean(slotName && isSlotUpgradedWithStock(slot, upgradedInStockCats, slotName));
      return {
        category,
        name,
        stock,
        level,
        source,
        resolvedByUpgrade
      };
    });
    const outOfStockItems = stockAlerts.filter(a => a.stock === 0 && !a.resolvedByUpgrade);
    const outOfStockCount = outOfStockItems.length;
    const lowStockCount = stockAlerts.filter(a => a.stock === 1 && !a.resolvedByUpgrade).length;
    if (outOfStockCount > 0) warnings.push(`สินค้าหมด ${outOfStockCount} รายการ`);
    if (lowStockCount > 0) warnings.push(`สต็อกใกล้หมด ${lowStockCount} รายการ`);

    // แสดงรายการสินค้าหมดแต่ละตัวพร้อมชื่อสินค้า (ไม่แสดงแค่ "สินค้าหมด 2 รายการ")
    const outOfStockAdded = [];
    for (const item of outOfStockItems) {
      const catLabel = normalizeThai(item.category || 'สินค้าหมด').trim();
      const canonicalSlot = shortSlotMap[catLabel.toUpperCase()] || catLabel.toUpperCase();
      const prodLabel = normalizeThai(item.name || '').trim();
      const slotEl = canonicalSlot ? (findIuSlotRowByCategory(canonicalSlot)?.inputEl || null) : null;
      const issueEntry = {
        group: 'สต็อกหมด',
        field: catLabel,
        reason: prodLabel ? `${prodLabel} (สต็อก 0)` : 'สินค้าหมด (สต็อก 0)',
        inputEl: slotEl
      };
      issues.push(issueEntry);
      outOfStockAdded.push({
        slot: canonicalSlot,
        normName: normalizeAuditProductKey(prodLabel),
        issueEntry
      });
    }

    // รวมคำเตือนด้านสินค้า/ราคาเข้าหน้าต่างแจ้งเตือนกลางจอ (ตัดซ้ำกับรายการสต็อกหมดที่มีสินค้าตัวเดียวกันแล้ว)
    const existingIssueReasons = new Set(issues.map(it => normalizeThai(it?.reason || '').trim()).filter(Boolean));
    for (const w of warnings) {
      const wn = normalizeThai(w || '').trim();
      if (!wn || existingIssueReasons.has(wn)) continue;
      if (
        wn.startsWith('รหัสไปรษณีย์') ||
        wn.startsWith('ไม่พบรหัสไปรษณีย์') ||
        wn.startsWith('สต็อกใกล้หมด') ||
        (outOfStockCount > 0 && /^สินค้าหมด\s+\d+\s+รายการ$/.test(wn))
      ) {
        continue;
      }
      existingIssueReasons.add(wn);
      const isPriceWarn = wn.includes('ราคา') || wn.includes('ยอด');
      const upgMatch = wn.match(/^(อัพเกรด\s+[A-Z\s]+?)\s*:\s*(.+)$/);
      const addMatch = wn.match(/^สินค้าเพิ่ม\s*:\s*(.+)$/);
      let fieldLabel = isPriceWarn ? 'ยอดรวม / ราคา' : 'รายการสินค้า';
      let reasonText = wn;
      let targetEl = isPriceWarn ? findInputSmart('ราคารวมทั้งหมด', '', 0) : null;
      if (upgMatch) {
        fieldLabel = upgMatch[1].trim();
        reasonText = upgMatch[2].trim();
        const catName = fieldLabel.replace(/^อัพเกรด\s+/, '').trim();
        const canonicalCat = shortSlotMap[catName.toUpperCase()] || catName.toUpperCase();
        targetEl = findIuSlotRowByCategory(canonicalCat)?.inputEl || null;

        // ถ้ารายการนี้ถูกเพิ่มไปแล้วใน outOfStockItems (หมวดเดียวกันหรือชื่อรุ่นเดียวกัน) ไม่ต้องเพิ่มซ้ำ
        const cleanWarnProd = normalizeAuditProductKey(
          reasonText.replace(/\s*\(ไม่พบสต็อก\s*>\s*0\)\s*$/, '').replace(/…$/, '')
        );
        const dupOut = outOfStockAdded.find(o =>
          o.slot === canonicalCat ||
          (cleanWarnProd.length >= 12 && o.normName && (o.normName.includes(cleanWarnProd) || cleanWarnProd.includes(o.normName)))
        );
        if (dupOut) {
          if (!dupOut.issueEntry.inputEl && targetEl) dupOut.issueEntry.inputEl = targetEl;
          continue;
        }
      } else if (addMatch) {
        fieldLabel = 'สินค้าเพิ่มเติม';
        reasonText = addMatch[1].trim();
        const cleanWarnProd = normalizeAuditProductKey(
          reasonText.replace(/\s*\(ไม่พบสต็อก\s*>\s*0\)\s*$/, '').replace(/…$/, '')
        );
        const dupOut = outOfStockAdded.find(o =>
          cleanWarnProd.length >= 12 && o.normName && (o.normName.includes(cleanWarnProd) || cleanWarnProd.includes(o.normName))
        );
        if (dupOut) continue;
      }
      issues.push({
        group: 'สินค้า / ราคา',
        field: fieldLabel,
        reason: reasonText,
        inputEl: targetEl
      });
    }

    lastFilledOrderMeta = {
      customerName: normalizeThai(order.firstName || order.contactName || ''),
      phone: String(order.phone || '').replace(/\D/g, ''),
      totalAmount: order.totalAmount || '',
      sbCode: String(order.sbCode || '').trim().toUpperCase(),
      fingerprint: order.fingerprint || '',
      channel: order.channel || 'Facebook',
      filledAt: Date.now()
    };
    attachSaveButtonReturnWatcher();
    renderIuVerificationSummary(order, warnings, stockAlerts);
    if (issues.length > 0) {
      const onlyPriceFixIssues = issues.every(it => Boolean(it?.priceFix));
      if (onlyPriceFixIssues) {
        showIuRecheckSummaryModalW3A(order, stockAlerts);
      } else {
        renderIuErrorAlertModal(issues, (appliedFix, useDiscount) => {
          if (appliedFix && order) {
            if (useDiscount && appliedFix.discountOption) {
              order.totalAmount = formatNumberWithCommas(appliedFix.discountOption.total);
              order.codAmount = formatNumberWithCommas(appliedFix.discountOption.cod);
            } else {
              if (appliedFix.suggestedTotal > 0) order.totalAmount = formatNumberWithCommas(appliedFix.suggestedTotal);
              if (appliedFix.suggestedDeposit !== undefined) order.depositAmount = formatNumberWithCommas(appliedFix.suggestedDeposit);
              if (appliedFix.suggestedCod !== undefined) order.codAmount = formatNumberWithCommas(appliedFix.suggestedCod);
            }
            const fresh = collectLiveIuAuditSummary(order, stockAlerts);
            renderIuVerificationSummary(order, fresh.warnings, stockAlerts);
          }
        });
      }
    }

    if (statusEl) {
      const displayLabel = normalizeThai(order.firstName || order.contactName || '');
      if (warnings.length > 0) {
        statusEl.innerHTML = `<span style="color:#e65100; font-weight:bold;">⚠️ ${normalizeThai(`วางเสร็จแล้ว (${displayLabel}) — เช็กเพิ่ม: ${warnings.join(', ')}`)}</span>`;
      } else {
        statusEl.innerHTML = `<span style="color:#1565c0; font-weight:bold;">✅ ${normalizeThai(`วางเสร็จแล้ว (${displayLabel})`)}</span>`;
      }
      setTimeout(() => {
        const el = document.getElementById('form-paste-status');
        if (el) el.innerText = normalizeThai(`ล่าสุด: ${displayLabel}`);
      }, 3500);
    }

    return { warnings };
  }

  // ==================== ตรวจเช็กความตรงกันของยอดรวมหลังวางเสร็จ (Price Mismatch Check) ====================
  function readDisplayedAmountByLabel(labelKeyword) {
    const normKey = normalizeThai(labelKeyword || '').trim();
    if (!normKey) return null;

    const labelEls = Array.from(document.querySelectorAll('div, span, p, label, td, th')).filter(el => {
      if (!isVisible(el)) return false;
      const txt = normalizeThai(el.innerText || '').trim();
      if (!txt || txt.length > 60) return false;
      if (!txt.includes(normKey)) return false;
      const hasChildMatch = Array.from(el.children || []).some(ch =>
        isVisible(ch) && normalizeThai(ch.innerText || '').includes(normKey)
      );
      return !hasChildMatch;
    });

    for (const lbl of labelEls) {
      const ownText = normalizeThai(lbl.innerText || '').trim();
      const inlineMatch = ownText.match(new RegExp(normKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:?\\s*[฿B]?\\s*([\\d,]+(?:\\.\\d+)?)'));
      if (inlineMatch) {
        return parseNumericAmount(inlineMatch[1]);
      }

      const lr = lbl.getBoundingClientRect();
      const parent = lbl.parentElement;
      if (parent) {
        const siblings = Array.from(parent.querySelectorAll('div, span, p, strong, b, td')).filter(el => {
          if (el === lbl || !isVisible(el)) return false;
          const r = el.getBoundingClientRect();
          const t = normalizeThai(el.innerText || '').trim();
          return Math.abs(r.top - lr.top) < 28 && r.left >= lr.right - 10 && /^[฿B]?\s*[\d,]+(?:\.\d+)?$/.test(t);
        });
        if (siblings.length > 0) {
          siblings.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
          return parseNumericAmount(siblings[0].innerText || '');
        }
      }
    }
    return null;
  }

  function computeOrderCalculatedTotal(order) {
    if (!order || typeof order !== 'object') return 0;
    const savedChatCalc = Number(order.zaapiCalculatedTotal) || 0;
    if (savedChatCalc > 0) return Math.round(savedChatCalc);

    const chatShipping = parseNumericAmount(order.shippingFee || 0);
    const formShipping = (typeof readDisplayedAmountByLabel === 'function' ? readDisplayedAmountByLabel('ค่าส่ง') : 0) || 0;
    const shipping = formShipping > 0 ? formShipping : chatShipping;

    if (order.isSeparateItem) {
      const items = Array.isArray(order.separateItems) ? order.separateItems : [];
      const itemsSum = items
        .filter(x => x && !isShirtStockItem(x.productName))
        .reduce((s, x) => s + ((Number(x.unitPrice) || 0) * (Number(x.quantity) || 1)), 0);
      return itemsSum > 0 ? Math.round(itemsSum + shipping) : 0;
    }

    if (!order.isDiyBuild) {
      const formBase = typeof readDisplayedAmountByLabel === 'function'
        ? readDisplayedAmountByLabel('ราคาคอมเซ็ตปกติ')
        : null;
      const basePrice = (formBase && formBase > 0)
        ? formBase
        : parseNumericAmount(order.baseSetPrice || order.basePrice || 0);
      if (basePrice <= 0) return 0;

      const upgradesSum = Array.isArray(order.upgrades)
        ? order.upgrades.reduce((s, u) => s + (Number(u?.priceDelta) || 0), 0)
        : 0;
      const addonItems = Array.isArray(order.addonItems) ? order.addonItems : [];
      const addonsSum = addonItems
        .filter(x => x && !isShirtStockItem(x.productName))
        .reduce((s, x) => s + ((Number(x.unitPrice) || 0) * (Number(x.quantity) || 1)), 0);
      return Math.round(basePrice + upgradesSum + addonsSum + shipping);
    }

    return 0;
  }

  function computePaymentFixSuggestion(order, liveVals = null) {
    const safeOrder = order || {};
    const currentTotal = liveVals && Number(liveVals.formTotal) > 0
      ? Number(liveVals.formTotal)
      : parseNumericAmount(safeOrder.totalAmount || 0);
    if (currentTotal <= 0) return null;

    const hasExplicitDeposit =
      safeOrder.depositAmount !== undefined &&
      safeOrder.depositAmount !== null &&
      String(safeOrder.depositAmount).trim() !== '';
    const currentDeposit = liveVals && liveVals.formDeposit !== undefined
      ? Number(liveVals.formDeposit)
      : (hasExplicitDeposit ? parseNumericAmount(safeOrder.depositAmount) : currentTotal);
    const currentCod = liveVals && liveVals.formCod !== undefined
      ? Number(liveVals.formCod)
      : parseNumericAmount(safeOrder.codAmount || 0);

    const calcTotal = computeOrderCalculatedTotal(safeOrder);
    const hasTotalMismatch = calcTotal > 0 && Math.abs(calcTotal - currentTotal) > 100;
    const targetTotal = hasTotalMismatch ? calcTotal : currentTotal;

    const sumCurrent = currentDeposit + currentCod;
    const hasPaymentMismatch = Math.abs(sumCurrent - targetTotal) > 1;
    if (!hasTotalMismatch && !hasPaymentMismatch) return null;

    const sbCode = String(safeOrder.sbCode || '').trim().toUpperCase();
    const customerName = normalizeThai(
      [safeOrder.firstName, safeOrder.lastName].filter(Boolean).join(' ') || safeOrder.contactName || ''
    );

    let suggestedDeposit = currentDeposit;
    let suggestedCod = currentCod;
    let type = 'cod';
    let targetFieldLabel = 'เก็บปลายทาง';
    let targetInputLabel = 'เก็บปลายทาง';

    if (currentDeposit <= targetTotal) {
      suggestedCod = Math.max(0, Math.round(targetTotal - currentDeposit));
      type = hasTotalMismatch ? 'total_and_cod' : 'cod';
      targetFieldLabel = 'เก็บปลายทาง';
      targetInputLabel = 'เก็บปลายทาง';
    } else {
      suggestedDeposit = Math.max(0, Math.round(targetTotal - Math.min(currentCod, targetTotal)));
      suggestedCod = Math.min(currentCod, targetTotal);
      type = 'deposit';
      targetFieldLabel = 'จ่ายมัดจำ';
      targetInputLabel = 'จ่ายมัดจำ';
    }

    const diff = Math.round(sumCurrent - targetTotal);
    const diffBadge = diff < 0
      ? `ขาด ${formatNumberWithCommas(Math.abs(diff))}`
      : `เกิน +${formatNumberWithCommas(diff)}`;

    const discountOption = hasTotalMismatch
      ? {
          total: currentTotal,
          deposit: currentDeposit,
          cod: Math.max(0, Math.round(currentTotal - currentDeposit))
        }
      : null;

    return {
      type,
      sbCode,
      isDiyBuild: Boolean(safeOrder.isDiyBuild),
      customerName,
      hasTotalMismatch,
      title: hasTotalMismatch ? 'ยอดรวมและยอดเก็บปลายทางไม่ตรงกับรายการ' : 'ยอดมัดจำ + ปลายทาง ไม่ตรงกับยอดรวม',
      diff,
      diffBadge,
      formula: `${formatNumberWithCommas(targetTotal)} (ยอดรวม) − ${formatNumberWithCommas(suggestedDeposit)} (มัดจำ) = ${formatNumberWithCommas(suggestedCod)}`,
      targetFieldLabel,
      targetInputLabel,
      currentTotal,
      currentDeposit,
      currentCod,
      suggestedTotal: targetTotal,
      suggestedDeposit,
      suggestedCod,
      currentValue: type === 'deposit' ? currentDeposit : currentCod,
      suggestedValue: type === 'deposit' ? suggestedDeposit : suggestedCod,
      discountOption,
      rows: [
        { label: 'ราคารวมทั้งหมด', current: currentTotal, suggested: targetTotal, isErr: hasTotalMismatch },
        { label: 'จ่ายมัดจำ', current: currentDeposit, suggested: suggestedDeposit, isErr: Math.abs(suggestedDeposit - currentDeposit) > 1 },
        { label: 'เก็บปลายทาง', current: currentCod, suggested: suggestedCod, isErr: Math.abs(suggestedCod - currentCod) > 1 }
      ]
    };
  }

  function applyPaymentFixToForm(priceFix, order = null, useDiscountFallback = false) {
    if (!priceFix) return false;
    try {
      const setField = (label, value) => {
        const inp = findInputSmart(label, '', 0);
        if (!inp) return false;
        setNativeInputValue(inp, String(Math.round(Number(value) || 0)));
        inp.dispatchEvent?.(new Event('change', { bubbles: true }));
        inp.dispatchEvent?.(new Event('blur', { bubbles: true }));
        return true;
      };

      let anyApplied = false;
      if (useDiscountFallback && priceFix.discountOption) {
        const disc = priceFix.discountOption;
        if (setField('เก็บปลายทาง', disc.cod)) anyApplied = true;
        if (order) {
          order.totalAmount = formatNumberWithCommas(disc.total);
          order.codAmount = formatNumberWithCommas(disc.cod);
        }
        return anyApplied;
      }

      if (priceFix.hasTotalMismatch && priceFix.suggestedTotal > 0) {
        if (setField('ราคารวมทั้งหมด', priceFix.suggestedTotal)) anyApplied = true;
        if (order) order.totalAmount = formatNumberWithCommas(priceFix.suggestedTotal);
      }
      if (Math.abs((priceFix.suggestedDeposit ?? 0) - (priceFix.currentDeposit ?? 0)) > 1) {
        if (setField('จ่ายมัดจำ', priceFix.suggestedDeposit)) anyApplied = true;
        if (order) order.depositAmount = formatNumberWithCommas(priceFix.suggestedDeposit);
      }
      if (Math.abs((priceFix.suggestedCod ?? 0) - (priceFix.currentCod ?? 0)) > 1) {
        if (setField('เก็บปลายทาง', priceFix.suggestedCod)) anyApplied = true;
        if (order) order.codAmount = formatNumberWithCommas(priceFix.suggestedCod);
      }
      return anyApplied;
    } catch (_) {
      return false;
    }
  }

  function checkOrderPriceConsistency(order, warnings, issues = null) {
    if (!order || !Array.isArray(warnings)) return;

    const expectedTotal = parseNumericAmount(order.totalAmount);
    if (expectedTotal <= 0) return;

    const hasExplicitDeposit =
      order.depositAmount !== undefined &&
      order.depositAmount !== null &&
      String(order.depositAmount).trim() !== '';
    const depositNum = hasExplicitDeposit
      ? parseNumericAmount(order.depositAmount)
      : expectedTotal;
    const codNum = parseNumericAmount(order.codAmount || 0);
    const priceFix = computePaymentFixSuggestion(order);
    if (priceFix) {
      const warnText = normalizeThai(
        `มัดจำ+ปลายทาง (${formatNumberWithCommas(depositNum + codNum)}) ≠ ยอดรวม (${order.totalAmount}) — ควร${priceFix.targetFieldLabel} ${formatNumberWithCommas(priceFix.suggestedValue)}`
      );
      warnings.push(warnText);
      if (Array.isArray(issues)) {
        const targetInp = findInputSmart(priceFix.targetInputLabel, '', 0);
        if (targetInp) highlightErrorInput(targetInp);
        issues.push({
          group: 'สินค้า / ราคา',
          field: 'ยอดรวม / ราคา',
          reason: warnText,
          inputEl: targetInp,
          priceFix
        });
      }
    }

    const formSubtotal = readDisplayedAmountByLabel('รวมราคาสินค้า');
    const formShipping = readDisplayedAmountByLabel('ค่าส่ง') || 0;
    const chatShipping = parseNumericAmount(order.shippingFee || 0);
    if (formSubtotal !== null && formSubtotal > 0) {
      const diffWithoutShip = Math.abs(formSubtotal - expectedTotal);
      const diffWithShip = Math.abs((formSubtotal + formShipping) - expectedTotal);
      const diffWithChatShip = chatShipping > 0
        ? Math.abs((formSubtotal + chatShipping) - expectedTotal)
        : Infinity;
      if (diffWithoutShip > 10 && diffWithShip > 10 && diffWithChatShip > 10) {
        warnings.push(
          normalizeThai(`ยอดสินค้าฟอร์ม (${formatNumberWithCommas(formSubtotal)}) ≠ แชท (${order.totalAmount})`)
        );
      }
    }
  }

  // ==================== ตรวจทานความครบถ้วนหลังวางเสร็จ (สินค้าเกิน / ขาด / ซ้ำ / ยอดไม่ตรง) ====================
  function normalizeAuditProductKey(text) {
    return normalizeThai(text || '')
      .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F\u200D]+/gu, ' ')
      .replace(/\s*\(\s*(?:สต็อก|สต๊อก|คงเหลือ|เหลือ|stock)[^)]*\)/gi, '')
      .toLowerCase()
      .replace(/×/g, 'x')
      .replace(/\s*\/\s*/g, '/')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function readAdditionalProductRowsSnapshot() {
    const rows = findAdditionalProductRows();
    return rows.map((row, idx) => {
      const inputEl = row.inputEl;
      const name = normalizeThai(inputEl?.value || '').trim();
      const pr = inputEl?.getBoundingClientRect ? inputEl.getBoundingClientRect() : { top: 0, right: 0 };
      const rowInputs = getAllVisibleInputs()
        .filter(inp => {
          if (inp === inputEl) return false;
          const ir = inp.getBoundingClientRect();
          return Math.abs(ir.top - pr.top) < 35 && ir.left > pr.right - 10;
        })
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

      const priceInput = rowInputs[0] || null;
      const price = priceInput ? parseNumericAmount(priceInput.value || 0) : 0;
      const qtyEl = inputEl ? findRowQuantityElement(inputEl, { hasTrashButton: true, hasPriceInput: true }) : null;
      const parsedQty = readQuantityValue(qtyEl);
      const qty = (parsedQty !== null && parsedQty >= 1) ? parsedQty : 1;

      return {
        index: idx + 1,
        rowEl: row.rowEl,
        inputEl,
        priceInput,
        name,
        normKey: normalizeAuditProductKey(name),
        isShirt: isShirtStockItem(name),
        price,
        qty
      };
    });
  }

  function auditFilledOrderOnForm(order, warnings, issues) {
    if (!order || !Array.isArray(warnings)) return;
    const issueList = Array.isArray(issues) ? issues : [];
    const seenWarnKeys = new Set(warnings.map(w => normalizeThai(w || '').trim()));

    const pushAuditAlert = (field, message, inputEl = null) => {
      const cleanMsg = normalizeThai(message || '').trim();
      if (!cleanMsg || seenWarnKeys.has(cleanMsg)) return;
      seenWarnKeys.add(cleanMsg);
      if (inputEl) highlightErrorInput(inputEl);
      warnings.push(cleanMsg);
      issueList.push({
        group: 'ตรวจสอบรายการ / ยอด',
        field: normalizeThai(field || 'รายการสินค้า'),
        reason: cleanMsg,
        inputEl
      });
    };

    const snapshot = readAdditionalProductRowsSnapshot();
    const shortLabel = (s) => {
      const t = normalizeThai(s || '').trim();
      return t.length > 34 ? t.slice(0, 33).trim() + '…' : t;
    };

    // 1) ตรวจแถวสินค้าเพิ่มเติมที่ยังว่างอยู่
    for (const row of snapshot) {
      if (!row.name) {
        pushAuditAlert(
          `สินค้าเพิ่มเติม ${row.index}`,
          `สินค้าเพิ่มเติม ${row.index} ว่าง (ยังไม่ได้เลือกสินค้า)`,
          row.inputEl
        );
      }
    }

    // 2) ตรวจสินค้าเพิ่มเติมซ้ำแถว (ป้องกันเคสกรอกสินค้าตัวเดียวกันซ้ำ 2 แถว เช่น x2 กลายเป็น x4)
    const actualNonShirtRows = snapshot.filter(r => r.name && !r.isShirt);
    const groupedByKey = new Map();
    for (const row of actualNonShirtRows) {
      if (!row.normKey) continue;
      if (!groupedByKey.has(row.normKey)) groupedByKey.set(row.normKey, []);
      groupedByKey.get(row.normKey).push(row);
    }

    const duplicatedKeys = new Set();
    for (const [key, group] of groupedByKey.entries()) {
      if (group.length >= 2) {
        duplicatedKeys.add(key);
        const totalDupQty = group.reduce((sum, r) => sum + r.qty, 0);
        for (const dupRow of group) {
          if (dupRow.inputEl) highlightErrorInput(dupRow.inputEl);
        }
        pushAuditAlert(
          'สินค้าเพิ่มเติมซ้ำ',
          `สินค้าซ้ำ: ${shortLabel(group[0].name)} (ซ้ำ ${group.length} แถว รวม ${totalDupQty} ชิ้น)`,
          group[0].inputEl
        );
      }
    }

    // 3) ตรวจจำนวนแถวและจำนวนชิ้นรวมของสินค้าเพิ่มเติม (สินค้าเกิน / สินค้าขาด / สินค้าไม่ครบ)
    const rawExpectedExtras = order.isSeparateItem
      ? ((Array.isArray(order.separateItems) && order.separateItems.length > 0)
          ? order.separateItems
          : (order.productName ? [{ productName: order.productName, quantity: 1, unitPrice: 0 }] : []))
      : (Array.isArray(order.addonItems) ? order.addonItems : []);

    const expectedNonShirtRows = rawExpectedExtras.filter(
      item => item && normalizeThai(item.productName || '').trim() && !isShirtStockItem(item.productName)
    );

    const optionalFallbackUpgrades = (!order.isDiyBuild && !order.isSeparateItem && Array.isArray(order.upgrades))
      ? order.upgrades.filter(u => {
          const sec = normalizeThai(u?.sectionName || '').toUpperCase().trim();
          const nm = normalizeThai(u?.productName || '');
          return sec === 'MONITOR' || sec === 'COOLING SYSTEM' || /\b(?:MONITOR|AIR\s*COOLER|LIQUID\s*COOLER)\b|จอมอนิเตอร์|ซิงค์ลม|ชุดน้ำ/i.test(nm);
        })
      : [];
    const maxOptionalFallbackRows = optionalFallbackUpgrades.length;
    const maxOptionalFallbackQty = optionalFallbackUpgrades.reduce((s, u) => s + (parseInt(u.quantity, 10) || 1), 0);

    if (expectedNonShirtRows.length > 0 || actualNonShirtRows.length > 0) {
      const expectedRowCount = expectedNonShirtRows.length;
      const actualRowCount = actualNonShirtRows.length;
      const expectedTotalQty = expectedNonShirtRows.reduce((s, x) => s + (parseInt(x.quantity, 10) || 1), 0);
      const actualTotalQty = actualNonShirtRows.reduce((s, x) => s + (x.qty || 1), 0);

      if (actualRowCount < expectedRowCount) {
        pushAuditAlert(
          'สินค้าเพิ่มเติมไม่ครบ',
          `สินค้าเพิ่มเติมไม่ครบ: ฟอร์มมี ${actualRowCount} รายการ (ควรมี ${expectedRowCount} รายการ)`,
          actualNonShirtRows[0]?.inputEl || null
        );
      } else if (actualRowCount > expectedRowCount + maxOptionalFallbackRows && duplicatedKeys.size === 0) {
        pushAuditAlert(
          'สินค้าเพิ่มเติมเกิน',
          `สินค้าเพิ่มเติมเกิน: ฟอร์มมี ${actualRowCount} รายการ (ควรมี ${expectedRowCount} รายการ)`,
          actualNonShirtRows[actualRowCount - 1]?.inputEl || null
        );
      }

      if (actualTotalQty > expectedTotalQty + maxOptionalFallbackQty) {
        pushAuditAlert(
          'จำนวนสินค้าเกิน',
          `จำนวนสินค้าเพิ่มเติมเกิน: ฟอร์มรวม ${actualTotalQty} ชิ้น (ควรมี ${expectedTotalQty} ชิ้น)`,
          actualNonShirtRows[0]?.inputEl || null
        );
      } else if (actualTotalQty < expectedTotalQty) {
        pushAuditAlert(
          'จำนวนสินค้าขาด',
          `จำนวนสินค้าเพิ่มเติมขาด: ฟอร์มรวม ${actualTotalQty} ชิ้น (ควรมี ${expectedTotalQty} ชิ้น)`,
          actualNonShirtRows[0]?.inputEl || null
        );
      }

      // ตรวจจำนวนชิ้นรายตัว (เช่น ออเดอร์สั่ง x2 แต่บนฟอร์มเป็น x1 หรือ x4)
      for (const exp of expectedNonShirtRows) {
        const expKey = normalizeAuditProductKey(exp.productName);
        const expQty = parseInt(exp.quantity, 10) || 1;
        if (!expKey || duplicatedKeys.has(expKey)) continue;
        const matched = actualNonShirtRows.filter(r => r.normKey === expKey || (r.normKey && expKey.includes(r.normKey)) || (r.normKey && r.normKey.includes(expKey)));
        if (matched.length > 0) {
          const matchedQty = matched.reduce((s, r) => s + r.qty, 0);
          if (matchedQty !== expQty) {
            pushAuditAlert(
              'จำนวนสินค้าไม่ตรง',
              `จำนวนไม่ตรง: ${shortLabel(exp.productName)} ฟอร์ม ${matchedQty} ชิ้น (ควรเป็น ${expQty} ชิ้น)`,
              matched[0].inputEl
            );
          }
        }
      }
      // ตรวจเทียบรายการ "อุปกรณ์เสริม (ซื้อเพิ่ม)" ที่เขียนไว้ในแชท Zaapi ว่าครบทุกตัวบนหน้าฟอร์ม iU หรือไม่
      const zaapiRawAddons = Array.isArray(order.zaapiRawAddonItems) ? order.zaapiRawAddonItems : [];
      for (const zItem of zaapiRawAddons) {
        if (!zItem || !zItem.fromAddonSection || isShirtStockItem(zItem.productName)) continue;
        const zKey = normalizeAuditProductKey(zItem.productName);
        if (!zKey) continue;
        const foundOnForm = actualNonShirtRows.some(
          r => r.normKey && (r.normKey === zKey || zKey.includes(r.normKey) || r.normKey.includes(zKey))
        );
        if (!foundOnForm) {
          const priceNote = Number(zItem.unitPrice) > 0 ? ` (฿${formatNumberWithCommas(zItem.unitPrice)})` : '';
          pushAuditAlert(
            'สินค้าจากแชทหายไป',
            `ไม่พบในฟอร์ม: ${shortLabel(zItem.productName)}${priceNote}`,
            actualNonShirtRows[0]?.inputEl || null
          );
        }
      }
    }

    // 4) ตรวจยอดคำนวณสินค้าบนฟอร์ม vs ยอดรวมสุทธิในแชท (ครอบคลุม Comset + อัพเกรด + สินค้าแยกชิ้น + ช่องราคารวมทั้งหมด)
    const expectedTotal = parseNumericAmount(order.totalAmount);
    if (expectedTotal > 0) {
      const totalInp = findInputSmart('ราคารวมทั้งหมด', '', 0);
      if (totalInp) {
        const formTotalVal = parseNumericAmount(totalInp.value || 0);
        if (formTotalVal > 0 && Math.abs(formTotalVal - expectedTotal) > 1) {
          pushAuditAlert(
            'ราคารวมทั้งหมด',
            `ช่องราคารวมทั้งหมด (${formatNumberWithCommas(formTotalVal)}) ≠ ยอดแชท (${order.totalAmount})`,
            totalInp
          );
        }
      }

      const addonsSum = actualNonShirtRows.reduce((sum, r) => sum + ((r.price || 0) * (r.qty || 1)), 0);
      const formShipping = readDisplayedAmountByLabel('ค่าส่ง') || 0;
      const chatShipping = parseNumericAmount(order.shippingFee || 0);

      if (order.isSeparateItem && addonsSum > 0) {
        const diffBase = Math.abs((addonsSum + formShipping) - expectedTotal);
        const diffWithChatShip = chatShipping > 0 ? Math.abs((addonsSum + chatShipping) - expectedTotal) : Infinity;
        if (diffBase > 10 && diffWithChatShip > 10) {
          const delta = (addonsSum + formShipping) - expectedTotal;
          const sign = delta > 0 ? '+' : '';
          pushAuditAlert(
            'ยอดสินค้าไม่ตรง',
            `ยอดสินค้าบนฟอร์ม (${formatNumberWithCommas(addonsSum + formShipping)}) ≠ ยอดแชท (${order.totalAmount}) [ต่าง ${sign}${formatNumberWithCommas(delta)}]`,
            totalInp
          );
        }
      } else if (!order.isDiyBuild && !order.isSeparateItem) {
        const comsetBasePrice = readDisplayedAmountByLabel('ราคาคอมเซ็ตปกติ');
        if (comsetBasePrice !== null && comsetBasePrice > 0) {
          const upgradeDeltaSum = Array.isArray(order.upgrades)
            ? order.upgrades.reduce((s, u) => s + (Number(u?.priceDelta) || 0), 0)
            : 0;
          const fullCalcTotal = comsetBasePrice + upgradeDeltaSum + addonsSum + formShipping;
          const diffDirect = Math.abs(fullCalcTotal - expectedTotal);
          const diffWithChatShip = chatShipping > 0 ? Math.abs((fullCalcTotal + chatShipping) - expectedTotal) : Infinity;
          if (diffDirect > 100 && diffWithChatShip > 100) {
            const delta = fullCalcTotal - expectedTotal;
            if (delta > 0) {
              pushAuditAlert(
                'ยอดสินค้าเกินยอดแชท',
                `ยอดคำนวณฟอร์ม (${formatNumberWithCommas(fullCalcTotal)}) สูงกว่ายอดแชท (${order.totalAmount}) [เกิน +${formatNumberWithCommas(delta)} บาท]`,
                totalInp
              );
            } else {
              pushAuditAlert(
                'ยอดสินค้าขาดจากแชท',
                `ยอดคำนวณฟอร์ม (${formatNumberWithCommas(fullCalcTotal)}) ต่ำกว่ายอดแชท (${order.totalAmount}) [ขาด -${formatNumberWithCommas(Math.abs(delta))} บาท]`,
                totalInp
              );
            }
          }
        }
      }
    }

    // 5) ตรวจช่องอะไหล่หลักในโหมด DIY ว่ากรอกครบหรือไม่
    if (order.isDiyBuild && Array.isArray(order.diyComponents) && order.diyComponents.length > 0) {
      const checkedCats = new Set();
      for (const comp of order.diyComponents) {
        const cat = normalizeThai(comp?.sectionName || '').toUpperCase().trim();
        if (!cat || cat === 'ACCESSORY' || checkedCats.has(cat)) continue;
        checkedCats.add(cat);
        const slot = findIuSlotRowByCategory(cat);
        if (slot?.inputEl && !normalizeThai(slot.inputEl.value || '').trim()) {
          pushAuditAlert(
            `ช่อง ${cat}`,
            `สินค้าหลักไม่ครบ: ช่อง ${cat} ยังว่างอยู่`,
            slot.inputEl
          );
        }
      }
    }
  }

  // ==================== บันทึกแท็บ iHAVECPU ที่ใช้งานล่าสุด (กันหลายแท็บแย่งรับงาน) ====================
  function isLikelyNonFormSite() {
    const host = String(window.location?.hostname || '').toLowerCase();
    const pathname = String(window.location?.pathname || '').toLowerCase();
    return (
      host.includes('zaapi.com') ||
      host.includes('shopee.co.th') ||
      host.includes('lazada.co.th') ||
      host.includes('tiktok.com') ||
      pathname.includes('/tickets')
    );
  }

  async function markActiveFormTab(force = false) {
    if (!STORAGE_KEYS.ACTIVE_FORM_TAB) return;

    const now = Date.now();
    if (!force && (now - lastActiveTabMarkAt) < 2000) return;
    if (isLikelyNonFormSite()) return;
    if (!isTargetOrderFormPage() && !isOrderListPage()) {
      lastActiveTabMarkAt = now;
      return;
    }

    lastActiveTabMarkAt = now;

    try {
      await chrome.storage.local.set({
        [STORAGE_KEYS.ACTIVE_FORM_TAB]: {
          tabId: TAB_INSTANCE_ID,
          updatedAt: now
        }
      });
    } catch (_) {}
  }

  // ==================== นำปุ่มวางข้อมูลบนหน้าฟอร์มออก (ใช้ One Click จากฝั่งแชทแทน) ====================
  function manageFormPasteButton() {
    const existingBox = document.getElementById('chat-form-paste-box');
    if (existingBox) existingBox.remove();
    harvestIuOrderListFromDOM(false);
  }

  // ==================== บันทึกประวัติออเดอร์ที่ทำแล้ว (กันกดซ้ำ + ประหยัดพื้นที่) ====================
  async function recordCompletedOrder(fingerprint, customerName = '', warnings = [], sbCode = '', totalAmount = '') {
    const cleanSb = String(sbCode || '').trim().toUpperCase();
    if ((!fingerprint && !cleanSb) || !STORAGE_KEYS.COMPLETED_ORDERS_MAP) return;
    try {
      const stored = await chrome.storage.local.get(STORAGE_KEYS.COMPLETED_ORDERS_MAP);
      const rawMap = stored[STORAGE_KEYS.COMPLETED_ORDERS_MAP];
      const currentMap = (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap))
        ? { ...rawMap }
        : {};

      const now = Date.now();
      const entry = {
        doneAt: now,
        customerName: normalizeThai(customerName || ''),
        sbCode: cleanSb,
        totalAmount: String(totalAmount || '').trim(),
        warnings: Array.isArray(warnings) ? warnings.map(w => normalizeThai(w)).filter(Boolean) : []
      };
      if (fingerprint) currentMap[fingerprint] = entry;
      if (cleanSb) currentMap[`sb:${cleanSb}`] = entry;

      const prunedEntries = Object.entries(currentMap)
        .filter(([, entry]) => {
          const doneAt = Number(entry?.doneAt) || 0;
          return doneAt > 0 && (now - doneAt) <= COMPLETED_ORDER_TTL_MS;
        })
        .sort((a, b) => (Number(b[1]?.doneAt) || 0) - (Number(a[1]?.doneAt) || 0))
        .slice(0, COMPLETED_ORDER_MAX_ENTRIES);

      const nextMap = Object.fromEntries(prunedEntries);
      await chrome.storage.local.set({
        [STORAGE_KEYS.COMPLETED_ORDERS_MAP]: nextMap
      });
    } catch (err) {
      console.error('Record completed order error:', err);
    }
  }

  // ==================== ระบบ Auto-Click "+ สร้างใบสั่งซื้อ" และวางข้อมูลอัตโนมัติ (1-Click Copy & Paste) ====================
  async function setAutoPasteStatus(requestId, state, customerName = '', warnings = [], fingerprint = '') {
    if (!requestId) return;
    const normalizedWarnings = Array.isArray(warnings)
      ? warnings.map(w => normalizeThai(w)).filter(Boolean)
      : [];
    try {
      await chrome.storage.local.set({
        [STORAGE_KEYS.AUTO_PASTE_STATUS]: {
          requestId,
          state,
          customerName: normalizeThai(customerName || ''),
          warnings: normalizedWarnings,
          fingerprint: fingerprint || '',
          updatedAt: Date.now()
        }
      });
    } catch (_) {}
  }

  async function waitForOrderFormReady(timeoutMs = 12000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (isTargetOrderFormPage()) {
        const contactInput = findInputSmart('ชื่อผู้ติดต่อ', 'Enter ชื่อผู้ติดต่อ', 0);
        const firstNameInput = findInputSmart('ชื่อ', 'Enter ชื่อ', 0);
        if (contactInput || firstNameInput) {
          await new Promise(r => setTimeout(r, 350));
          return true;
        }
      }
      await new Promise(r => setTimeout(r, 200));
    }
    return false;
  }

  function hasExistingOrderFormData() {
    try {
      // 1) มีชื่อผู้ติดต่อ / ชื่อ / นามสกุล / เบอร์โทร / ที่อยู่ ค้างอยู่
      const checks = [
        findInputSmart('ชื่อผู้ติดต่อ', 'Enter ชื่อผู้ติดต่อ', 0),
        findInputSmart('ชื่อ', 'Enter ชื่อ', 0),
        findInputSmart('นามสกุล', 'Enter นามสกุล', 0),
        findInputSmart('หมายเลขโทรศัพท์', 'Enter หมายเลขโทรศัพท์', 0),
        findInputSmart('ที่อยู่', '', 0)
      ];
      if (checks.some(inp => inp && String(inp.value || '').trim() !== '')) return true;

      // 2) ช่อง "ขอใบกำกับภาษี" ถูกติ๊กค้างไว้
      const taxCheckbox = Array.from(document.querySelectorAll('input[type="checkbox"]')).find(cb => {
        const containerTxt = normalizeThai(cb.closest?.('label, div')?.innerText || '').trim();
        return containerTxt.includes('ขอใบกำกับภาษี');
      });
      if (taxCheckbox && taxCheckbox.checked) return true;

      // 3) มีแถว "สินค้าเพิ่มเติม" หรือ "อัพเกรด ..." เปิดค้างอยู่
      const hasExtraOrUpgradeRow = Array.from(document.querySelectorAll('label, div, span, p')).some(el => {
        if (isOwnHelperEl(el) || el.closest?.('button') || !isVisible(el)) return false;
        const t = normalizeThai(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        return (
          /^สินค้าเพิ่มเติม\s*\d*/.test(t) ||
          ((t.startsWith('อัพเกรด ') || t.startsWith('อัปเกรด ')) && t.length <= 36)
        );
      });
      if (hasExtraOrUpgradeRow) return true;

      // 4) ค้างอยู่โหมด "จัดสเปกเอง" หรือ "สินค้าแยกชิ้น"
      const nonPresetRadioChecked = Array.from(document.querySelectorAll('input[type="radio"]')).some(r => {
        if (!r.checked) return false;
        const lbl = r.closest?.('label') || r.parentElement;
        const txt = normalizeThai(lbl?.innerText || '').trim();
        return txt === 'จัดสเปกเอง' || txt === 'จัดสเปคเอง' || txt === 'สินค้าแยกชิ้น';
      });
      if (nonPresetRadioChecked) return true;
    } catch (_) {}
    return false;
  }

  async function checkAndRunPendingAutoPaste() {
    if (isReloadingForClean) return;
    if (isAutoPasteRunning) {
      pendingRecheckAfterRun = true;
      return;
    }
    if (!isTargetOrderFormPage() && !isOrderListPage()) return;

    isAutoPasteRunning = true;
    pendingRecheckAfterRun = false;
    let requestId = '';
    let customerLabel = '';
    let fingerprint = '';
    let shouldRequeueCheck = false;

    const clearPendingIfSameRequest = async (targetReqId) => {
      if (!targetReqId) return;
      try {
        const check = await chrome.storage.local.get(STORAGE_KEYS.PENDING_AUTO_PASTE);
        const cur = check?.[STORAGE_KEYS.PENDING_AUTO_PASTE];
        if (cur?.requestId === targetReqId && (!cur.claimedBy || cur.claimedBy === TAB_INSTANCE_ID)) {
          await chrome.storage.local.remove(STORAGE_KEYS.PENDING_AUTO_PASTE);
        }
      } catch (_) {}
    };

    try {
      let storage;
      try {
        storage = await chrome.storage.local.get([
          STORAGE_KEYS.PENDING_AUTO_PASTE,
          STORAGE_KEYS.LATEST_CHAT_ORDER,
          STORAGE_KEYS.ACTIVE_FORM_TAB
        ]);
      } catch (_) {
        return;
      }

      const activeTab = storage[STORAGE_KEYS.ACTIVE_FORM_TAB];
      const otherTabIsPrimary = Boolean(
        activeTab &&
        activeTab.tabId &&
        activeTab.tabId !== TAB_INSTANCE_ID &&
        (Date.now() - (Number(activeTab.updatedAt) || 0)) < ACTIVE_TAB_PRIORITY_TTL_MS
      );
      const isTabHidden = Boolean(document.visibilityState && document.visibilityState !== 'visible');

      // จัดลำดับความสำคัญเมื่อเปิดหลายแท็บ iHAVECPU:
      // แท็บที่เพิ่งใช้งานล่าสุด (activeTab) + visible รับงานทันที (0ms)
      // แท็บอื่นหรือแท็บเบื้องหลังรอสั้นๆ เพื่อให้แท็บหลักรับก่อน แล้วค่อยรับแทนหากยังไม่มีแท็บใดรับ
      let priorityDelayMs = 0;
      if (isTabHidden && otherTabIsPrimary) {
        priorityDelayMs = 450;
      } else if (otherTabIsPrimary || isTabHidden) {
        priorityDelayMs = 200;
      }

      if (priorityDelayMs > 0) {
        await new Promise(r => setTimeout(r, priorityDelayMs));
        try {
          storage = await chrome.storage.local.get([
            STORAGE_KEYS.PENDING_AUTO_PASTE,
            STORAGE_KEYS.LATEST_CHAT_ORDER
          ]);
        } catch (_) {
          return;
        }
      }

      const pending = storage[STORAGE_KEYS.PENDING_AUTO_PASTE];
      const orderData = storage[STORAGE_KEYS.LATEST_CHAT_ORDER];
      if (!pending || !pending.requestId || !orderData) return;
      if (pending.requestId === lastHandledPasteRequestId) return;

      if (Date.now() - (pending.createdAt || 0) > AUTO_PASTE_MAX_AGE_MS) {
        try {
          await chrome.storage.local.remove(STORAGE_KEYS.PENDING_AUTO_PASTE);
        } catch (_) {}
        return;
      }

      const CLAIM_TTL_MS = 20000;
      if (
        pending.claimedBy &&
        pending.claimedBy !== TAB_INSTANCE_ID &&
        (Date.now() - (Number(pending.claimedAt) || 0)) < CLAIM_TTL_MS
      ) {
        return;
      }

      const onOrderList = isOrderListPage();
      const createBtn = onOrderList ? findCreateOrderButton() : null;
      if (onOrderList && !createBtn) return;

      // ถ้าหน้าฟอร์ม IU มีข้อมูลลูกค้าเดิมค้างอยู่ ให้รีเฟรชหน้า 1 ครั้งเพื่อล้างข้อมูลเดิม 100% ก่อนวางออเดอร์ใหม่
      if (!onOrderList && !pending.reloadedForClean && hasExistingOrderFormData()) {
        isReloadingForClean = true;
        pendingRecheckAfterRun = false;
        const reloadNow = Date.now();
        try {
          await chrome.storage.local.set({
            [STORAGE_KEYS.PENDING_AUTO_PASTE]: {
              ...pending,
              claimedBy: null,
              claimedAt: null,
              reloadedForClean: true,
              createdAt: reloadNow
            }
          });
          await setAutoPasteStatus(
            pending.requestId,
            'navigating',
            normalizeThai(orderData.firstName || orderData.contactName || ''),
            [],
            pending.fingerprint || orderData.fingerprint || ''
          );
        } catch (_) {}
        window.location.reload();
        return;
      }

      try {
        await chrome.storage.local.set({
          [STORAGE_KEYS.PENDING_AUTO_PASTE]: {
            ...pending,
            claimedBy: TAB_INSTANCE_ID,
            claimedAt: Date.now()
          }
        });
        const verifyStorage = await chrome.storage.local.get(STORAGE_KEYS.PENDING_AUTO_PASTE);
        const verifiedPending = verifyStorage?.[STORAGE_KEYS.PENDING_AUTO_PASTE];
        if (
          !verifiedPending ||
          verifiedPending.requestId !== pending.requestId ||
          verifiedPending.claimedBy !== TAB_INSTANCE_ID
        ) {
          return;
        }
      } catch (_) {
        return;
      }

      requestId = pending.requestId;
      customerLabel = normalizeThai(orderData.firstName || orderData.contactName || '');
      fingerprint = pending.fingerprint || orderData.fingerprint || (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(orderData) : '');

      if (onOrderList) {
        harvestIuOrderListFromDOM(true);
        await setAutoPasteStatus(requestId, 'navigating', customerLabel, [], fingerprint);
        createBtn.scrollIntoView?.({ behavior: 'instant', block: 'center' });
        triggerRealClick(createBtn);

        const formReady = await waitForOrderFormReady(12000);
        if (!formReady) {
          lastHandledPasteRequestId = requestId;
          await clearPendingIfSameRequest(requestId);
          await setAutoPasteStatus(requestId, 'error', customerLabel, [], fingerprint);
          return;
        }
      } else {
        const formReady = await waitForOrderFormReady(5000);
        if (!formReady) {
          lastHandledPasteRequestId = requestId;
          await clearPendingIfSameRequest(requestId);
          await setAutoPasteStatus(requestId, 'error', customerLabel, [], fingerprint);
          return;
        }
      }

      const latestCheck = await chrome.storage.local.get([
        STORAGE_KEYS.PENDING_AUTO_PASTE,
        STORAGE_KEYS.LATEST_CHAT_ORDER
      ]);
      const latestPending = latestCheck[STORAGE_KEYS.PENDING_AUTO_PASTE];
      const latestOrder = latestCheck[STORAGE_KEYS.LATEST_CHAT_ORDER] || orderData;
      if (
        !latestPending ||
        latestPending.requestId !== requestId ||
        (latestPending.claimedBy && latestPending.claimedBy !== TAB_INSTANCE_ID)
      ) {
        if (latestPending && latestPending.requestId && latestPending.requestId !== requestId) {
          shouldRequeueCheck = true;
        }
        return;
      }

      customerLabel = normalizeThai(latestOrder.firstName || latestOrder.contactName || customerLabel || '');
      fingerprint = latestPending.fingerprint || latestOrder.fingerprint || (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(latestOrder) : '') || fingerprint;

      lastHandledPasteRequestId = requestId;
      await chrome.storage.local.remove(STORAGE_KEYS.PENDING_AUTO_PASTE);

      await setAutoPasteStatus(requestId, 'pasting', customerLabel, [], fingerprint);
      const pasteResult = await executeChatFormPaste(latestOrder);
      const warnings = Array.isArray(pasteResult?.warnings) ? pasteResult.warnings : [];

      await recordCompletedOrder(fingerprint, customerLabel, warnings, latestOrder.sbCode || '', latestOrder.totalAmount || '');
      await setAutoPasteStatus(requestId, 'done', customerLabel, warnings, fingerprint);
    } catch (err) {
      console.error('Auto paste error:', err);
      if (requestId) {
        lastHandledPasteRequestId = requestId;
        await clearPendingIfSameRequest(requestId);
        await setAutoPasteStatus(requestId, 'error', customerLabel, [], fingerprint);
      }
    } finally {
      isAutoPasteRunning = false;
      if (shouldRequeueCheck || pendingRecheckAfterRun) {
        pendingRecheckAfterRun = false;
        setTimeout(() => {
          checkAndRunPendingAutoPaste();
        }, 0);
      }
    }
  }

  IHC.formFiller = {
    isTargetOrderFormPage,
    findCreateOrderButton,
    isOrderListPage,
    waitForOrderFormReady,
    computePaymentFixSuggestion,
    applyPaymentFixToForm,
    checkOrderPriceConsistency,
    auditFilledOrderOnForm,
    resolveIuShippingAddress,
    buildIuFormSaveKeys,
    findSavedIuDuplicate,
    harvestIuOrderListFromDOM,
    buildProductSearchFallbacks,
    extractColorVariants,
    isColorVariantCompatible,
    findRowQuantityElement,
    findRowPlusButton,
    clickRowQuantityPlus,
    markActiveFormTab,
    getTabInstanceId: () => TAB_INSTANCE_ID,
    executeChatFormPaste,
    checkAndRunPendingAutoPaste,
    hasExistingOrderFormData,
    manageFormPasteButton,
    renderIuVerificationSummary,
    collectLiveIuAuditSummary,
    showIuRecheckSummaryModalW3A,
    removeIuSummaryCard,
    looksLikeAddressNotName,
    renderIuErrorAlertModal,
    removeIuErrorAlertModal
  };
})();
