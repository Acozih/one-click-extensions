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
      if (!rowEl || rowEl.getAttribute('data-erp-stock-highlight') === '0') return;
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
      if (alert.name && extraRows.length > 0) {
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
          styleRow(extraMatch.rowEl, extraMatch.labelEl, extraMatch.inputEl, alert.stock);
          matched = true;
        }
      }
      if (!matched) {
        const slotName = shortToIuSlot[String(alert.category || '').toUpperCase()] || '';
        if (slotName) {
          const slot = findIuSlotRowByCategory(slotName);
          if (slot?.rowEl) {
            styleRow(slot.rowEl, slot.labelEl, slot.inputEl, alert.stock);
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

  function renderIuErrorAlertModal(issues = []) {
    removeIuErrorAlertModal();
    if (!document.body || !Array.isArray(issues) || issues.length === 0) return;

    const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? ''));
    const overlay = document.createElement('div');
    overlay.id = 'erp-iu-error-modal';
    overlay.dataset.erpHelper = '1';
    overlay.style.cssText = `
      position: fixed; inset: 0; z-index: 2147483647;
      background: rgba(15, 23, 42, 0.48); backdrop-filter: blur(3px);
      display: flex; align-items: center; justify-content: center; padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    `;

    const grouped = new Map();
    issues.forEach((it, idx) => {
      const g = it.group || 'ตรวจสอบเพิ่มเติม';
      if (!grouped.has(g)) grouped.set(g, []);
      grouped.get(g).push({ ...it, _idx: idx });
    });

    const groupsHtml = Array.from(grouped.entries()).map(([groupName, list]) => {
      const itemsHtml = list.map(item => `
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:7px 10px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:700;color:#991b1b;font-size:12.5px;">${esc(item.field)}</div>
            <div style="color:#7f1d1d;font-size:12px;margin-top:2px;">${esc(item.reason)}</div>
          </div>
          ${item.inputEl ? `<button type="button" data-jump-idx="${item._idx}" style="flex-shrink:0;padding:4px 10px;border-radius:6px;border:1px solid #dc2626;background:#ffffff;color:#dc2626;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap;">ไปที่ช่องนี้ →</button>` : ''}
        </div>
      `).join('');
      return `
        <div style="margin-bottom:10px;">
          <div style="font-size:12px;font-weight:800;color:#475569;margin-bottom:5px;">${esc(groupName)}</div>
          <div style="display:flex;flex-direction:column;gap:6px;">${itemsHtml}</div>
        </div>
      `;
    }).join('');

    overlay.innerHTML = `
      <div style="width:100%;max-width:480px;max-height:84vh;display:flex;flex-direction:column;background:#ffffff;border-radius:16px;border:2px solid #dc2626;box-shadow:0 20px 50px rgba(0,0,0,0.28);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;background:#fef2f2;border-bottom:1px solid #fecaca;">
          <div style="display:flex;align-items:center;gap:8px;color:#b91c1c;font-weight:800;font-size:14.5px;">
            <span>⚠️ พบข้อมูลผิดปกติ ${issues.length} จุด — กรุณาตรวจสอบก่อนบันทึก</span>
          </div>
          <button type="button" id="erp-err-modal-x" style="border:none;background:transparent;color:#991b1b;font-size:20px;line-height:1;cursor:pointer;padding:0 4px;">×</button>
        </div>
        <div style="padding:14px 18px;overflow-y:auto;flex:1;">
          <div style="font-size:12px;color:#64748b;margin-bottom:10px;">ช่องที่ข้อมูลดูผิดปกติถูกเว้นว่างและตีกรอบสีแดงไว้ให้แล้ว เพื่อป้องกันการบันทึกข้อมูลผิดครับ</div>
          ${groupsHtml}
        </div>
        <div style="padding:12px 18px;border-top:1px solid #e2e8f0;background:#f8fafc;display:flex;justify-content:flex-end;">
          <button type="button" id="erp-err-modal-ok" style="padding:8px 18px;border-radius:8px;border:none;background:#dc2626;color:#ffffff;font-size:13px;font-weight:700;cursor:pointer;">รับทราบ (ปิดหน้าต่าง)</button>
        </div>
      </div>
    `;

    const closeModal = () => {
      document.removeEventListener('keydown', onEsc);
      overlay.remove();
    };
    const onEsc = (e) => { if (e.key === 'Escape') closeModal(); };
    document.addEventListener('keydown', onEsc);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
    overlay.querySelector('#erp-err-modal-x')?.addEventListener('click', closeModal);
    overlay.querySelector('#erp-err-modal-ok')?.addEventListener('click', closeModal);
    overlay.querySelectorAll('button[data-jump-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.jumpIdx, 10);
        const target = issues[idx]?.inputEl;
        closeModal();
        if (target && target.isConnected !== false) {
          target.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
          setTimeout(() => { try { target.focus(); } catch (_) {} }, 180);
        }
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
    const outOfStockItems = alerts.filter(a => a && a.stock === 0);
    const lowStockItems = alerts.filter(a => a && a.stock === 1);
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
    const channelBadge = `<span style="background:#111827;color:#fff;padding:1px 7px;border-radius:999px;font-weight:700;font-size:11px;">${esc(order.channel || 'Facebook')}</span>`;
    const sbHref = order.sbCode
      ? `https://admeta.me/admin/spec-builder-${order.isDiyBuild ? 'diy' : 'v2'}/${encodeURIComponent(order.sbCode)}`
      : '';
    const sbBadge = order.sbCode
      ? `<a href="${esc(sbHref)}" target="_blank" rel="noopener noreferrer" title="คลิกเพื่อเปิดสเปค ${esc(order.sbCode)} บน Admeta" style="background:#e0f2fe;color:#0369a1;padding:1px 7px;border-radius:999px;font-weight:700;font-size:11px;text-decoration:none;border:1px solid #bae6fd;">🔗 ${esc(order.sbCode)}</a>`
      : '';
    const vatBadge = vatLabel
      ? `<span style="background:#ede9fe;color:#5b21b6;padding:1px 7px;border-radius:999px;font-weight:700;font-size:11px;">${esc(vatLabel)}</span>`
      : '';

    const payBreakdown = (order.codAmount && order.codAmount !== '0')
      ? ` <span style="color:#6b7280;font-size:11.5px;">(มัดจำ ฿${esc(order.depositAmount || '0')} / ปลายทาง ฿${esc(order.codAmount)})</span>`
      : (order.depositAmount && order.depositAmount !== order.totalAmount
          ? ` <span style="color:#6b7280;font-size:11.5px;">(มัดจำ ฿${esc(order.depositAmount)})</span>`
          : '');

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

    const statusLine = hasWarnings
      ? `<div style="margin-top:5px;color:#c2410c;font-weight:600;">⚠️ เช็กก่อนบันทึก: ${esc(cleanWarnings.join(' • '))}</div>`
      : `<div style="margin-top:5px;color:#047857;font-weight:700;">✅ กรอกครบพร้อมกดบันทึก${admetaCount > 0 ? ` (${admetaCount} รายการจาก Admeta)` : ''}</div>`;

    card.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
          ${channelBadge}
          <strong style="font-size:12.5px;">${esc(customerName)}</strong>
          ${sbBadge}
          ${vatBadge}
        </div>
        <button type="button" id="erp-iu-summary-close" style="border:none;background:transparent;color:#6b7280;font-size:16px;line-height:1;cursor:pointer;padding:0 2px;">×</button>
      </div>
      <div style="color:#374151;">
        <span>${esc(modeLabel)}</span>
        ${order.totalAmount ? ` • <strong>฿${esc(order.totalAmount)}</strong>${payBreakdown}` : ''}
      </div>
      ${outOfStockBlock}
      ${lowStockBlock}
      ${statusLine}
    `;

    (targetCol || document.body).appendChild(card);
    const closeBtn = card.querySelector('#erp-iu-summary-close');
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
      if (!btn || isOwnHelperEl(btn)) return;
      const txt = normalizeThai(btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt !== 'บันทึก' && txt !== 'บันทึกข้อมูล' && txt !== 'ยืนยันการบันทึก') return;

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
          lastFilledOrderMeta = null;
          removeIuSummaryCard();
          try {
            if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
              chrome.runtime.sendMessage({ type: 'ERP_IU_SAVED_RETURN' }, () => {
                void chrome.runtime?.lastError;
              });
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
    const shortName = cleanItemText.length > 24
      ? cleanItemText.slice(0, 23).trim() + '…'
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
  async function applyComsetUpgrades(upgrades, warnings = null) {
    if (!Array.isArray(upgrades) || upgrades.length === 0) return;

    for (const upg of upgrades) {
      const sectionName = normalizeThai(upg.sectionName || '').toUpperCase().trim();
      const productName = normalizeThai(upg.productName || '').trim();
      if (!sectionName || !productName) continue;

      const warnMsg = normalizeThai(`อัพเกรด ${sectionName} (ไม่พบสต็อก > 0)`);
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

  // ==================== วางข้อมูลออเดอร์ทั้งหมดลงฟอร์ม + เก็บรายงานคำเตือน (Auto-Check Report) ====================
  async function executeChatFormPaste(order) {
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
        await applyComsetUpgrades(order.upgrades, warnings);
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

    checkOrderPriceConsistency(order, warnings);

    scanPageLowStockItems();
    const stockAlerts = activeStockAlerts.map(({ category, name, stock, level, source }) => ({
      category,
      name,
      stock,
      level,
      source
    }));
    const outOfStockCount = stockAlerts.filter(a => a.stock === 0).length;
    const lowStockCount = stockAlerts.filter(a => a.stock === 1).length;
    if (outOfStockCount > 0) warnings.push(`สินค้าหมด ${outOfStockCount} รายการ`);
    if (lowStockCount > 0) warnings.push(`สต็อกใกล้หมด ${lowStockCount} รายการ`);

    // รวมคำเตือนด้านสินค้า/ราคา/สินค้าหมดเข้าหน้าต่างแจ้งเตือนกลางจอ (ไม่เด้งเฉพาะสต็อกใกล้หมด 1 ชิ้น และไม่ซ้ำกับ รหัส ปณ.)
    for (const w of warnings) {
      const wn = normalizeThai(w || '').trim();
      if (!wn) continue;
      if (wn.startsWith('รหัสไปรษณีย์') || wn.startsWith('ไม่พบรหัสไปรษณีย์') || wn.startsWith('สต็อกใกล้หมด')) continue;
      const isPriceWarn = wn.includes('ราคา') || wn.includes('ยอด');
      const targetEl = isPriceWarn ? findInputSmart('ราคารวมทั้งหมด', '', 0) : null;
      issues.push({
        group: 'สินค้า / ราคา',
        field: isPriceWarn ? 'ยอดรวม / ราคา' : (wn.startsWith('สินค้าหมด') ? 'สต็อกสินค้าหมด' : 'รายการสินค้า'),
        reason: wn,
        inputEl: targetEl
      });
    }

    lastFilledOrderMeta = {
      customerName: normalizeThai(order.firstName || order.contactName || ''),
      channel: order.channel || 'Facebook',
      filledAt: Date.now()
    };
    attachSaveButtonReturnWatcher();
    renderIuVerificationSummary(order, warnings, stockAlerts);
    if (issues.length > 0) {
      renderIuErrorAlertModal(issues);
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

  function checkOrderPriceConsistency(order, warnings) {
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
    if (Math.abs((depositNum + codNum) - expectedTotal) > 1) {
      warnings.push(
        normalizeThai(`มัดจำ+ปลายทาง (${formatNumberWithCommas(depositNum + codNum)}) ≠ ยอดรวม (${order.totalAmount})`)
      );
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
  }

  // ==================== บันทึกประวัติออเดอร์ที่ทำแล้ว (กันกดซ้ำ + ประหยัดพื้นที่) ====================
  async function recordCompletedOrder(fingerprint, customerName = '', warnings = [], sbCode = '') {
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

      await recordCompletedOrder(fingerprint, customerLabel, warnings, latestOrder.sbCode || '');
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
    checkOrderPriceConsistency,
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
    removeIuSummaryCard,
    looksLikeAddressNotName,
    renderIuErrorAlertModal,
    removeIuErrorAlertModal
  };
})();
