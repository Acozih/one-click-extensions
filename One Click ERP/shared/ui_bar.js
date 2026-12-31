// ==================== แถบปุ่มลอย 1Click ส่วนกลาง (ใช้ร่วมกันทุกแพลตฟอร์ม v2.17) ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});
  const {
    EXT_VERSION,
    STORAGE_KEYS,
    normalizeThai,
    escapeHtml,
    buildOrderFingerprint,
    makeDraggable,
    attachCollapseToggle
  } = IHC;

  let activePasteRequestId = '';
  let activePasteSummary = '';
  let activeStatusResetTimer = null;
  let activeContainerId = 'chat-order-helper-box';
  let completedOrdersMap = {};
  let completedMapLoaded = false;

  function formatDoneTime(timestamp) {
    if (!timestamp) return '';
    try {
      const d = new Date(timestamp);
      if (isNaN(d.getTime())) return '';
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    } catch (_) {
      return '';
    }
  }

  function findCompletedEntry(fp, sbCode) {
    if (!completedOrdersMap || typeof completedOrdersMap !== 'object') return null;
    if (fp && completedOrdersMap[fp]) return completedOrdersMap[fp];
    const cleanSb = String(sbCode || '').trim().toUpperCase();
    if (cleanSb && completedOrdersMap[`sb:${cleanSb}`]) return completedOrdersMap[`sb:${cleanSb}`];
    return null;
  }

  function classifyCompletedEntry(doneEntry) {
    const warns = Array.isArray(doneEntry?.warnings) ? doneEntry.warnings : [];
    const hasOutOfStock = warns.some(w => /สินค้าหมด|สต็อก\s*0/i.test(String(w || '')));
    const hasWarnings = warns.length > 0;
    return { hasOutOfStock, hasWarnings, warns };
  }

  function applyCompletedBadgesToDOM(containerId = activeContainerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const primaryBtn = container.querySelector('#btn-copy-chat-order');
    if (primaryBtn) {
      const fp = primaryBtn.getAttribute('data-fp') || '';
      const sb = primaryBtn.getAttribute('data-sb') || '';
      const doneEntry = findCompletedEntry(fp, sb);
      const baseLabel = primaryBtn.getAttribute('data-base-label') || '1Click';
      const baseTitle = primaryBtn.getAttribute('data-base-title') || '';

      if (doneEntry) {
        const { hasOutOfStock, hasWarnings, warns } = classifyCompletedEntry(doneEntry);
        primaryBtn.dataset.completed = '1';
        primaryBtn.style.opacity = '0.96';
        const timeStr = formatDoneTime(doneEntry.doneAt);
        const warnNote = hasWarnings ? ` — ${warns.join(' • ')}` : '';
        const doneNote = normalizeThai(timeStr ? `ส่งแล้วเมื่อ ${timeStr}${warnNote} (กดซ้ำได้)` : `ส่งแล้ว${warnNote} (กดซ้ำได้)`);
        primaryBtn.title = baseTitle ? `${baseTitle} — ${doneNote}` : doneNote;
        if (hasOutOfStock) {
          primaryBtn.style.background = '#ea580c';
          primaryBtn.innerHTML = `⚠️ ส่งแล้ว (สินค้าหมด)`;
        } else if (hasWarnings) {
          primaryBtn.style.background = '#d97706';
          primaryBtn.innerHTML = `⚠️ ส่งแล้ว ${escapeHtml(baseLabel.replace(/^1Click\s*/i, '') || '')}`.trim();
        } else {
          primaryBtn.style.background = '#047857';
          primaryBtn.innerHTML = `✓ ส่งแล้ว ${escapeHtml(baseLabel.replace(/^1Click\s*/i, '') || '')}`.trim();
        }
      } else {
        primaryBtn.dataset.completed = '0';
        primaryBtn.style.background = '#00897b';
        primaryBtn.style.opacity = '1';
        primaryBtn.title = baseTitle;
        primaryBtn.innerHTML = `⚡ ${escapeHtml(baseLabel)}`;
      }
    }

    const rowBtns = Array.from(container.querySelectorAll('.btn-pick-chat-order'));
    for (const btn of rowBtns) {
      const fp = btn.getAttribute('data-fp') || '';
      const sb = btn.getAttribute('data-sb') || '';
      const doneEntry = findCompletedEntry(fp, sb);
      const baseTitle = btn.getAttribute('data-base-title') || '';
      const orderNum = btn.getAttribute('data-order-num') || '';
      const isLatest = btn.getAttribute('data-is-latest') === '1';
      const badgeEl = btn.querySelector('.erp-order-badge');
      const stateEl = btn.querySelector('.erp-order-state');

      if (doneEntry) {
        const { hasOutOfStock, hasWarnings, warns } = classifyCompletedEntry(doneEntry);
        btn.dataset.completed = '1';
        btn.style.opacity = '0.88';
        const timeStr = formatDoneTime(doneEntry.doneAt);
        const warnNote = hasWarnings ? ` — ${warns.join(' • ')}` : '';
        const doneNote = normalizeThai(timeStr ? `ส่งแล้วเมื่อ ${timeStr}${warnNote} (กดซ้ำได้)` : `ส่งแล้ว${warnNote} (กดซ้ำได้)`);
        btn.title = baseTitle ? `${baseTitle} — ${doneNote}` : doneNote;
        if (badgeEl) {
          badgeEl.textContent = hasWarnings ? `! #${orderNum}` : `✓ #${orderNum}`;
          badgeEl.style.background = hasOutOfStock ? '#ea580c' : (hasWarnings ? '#d97706' : '#047857');
          badgeEl.style.color = '#ffffff';
        }
        if (stateEl) {
          if (hasOutOfStock) {
            stateEl.textContent = '⚠️ สินค้าหมด';
            stateEl.style.background = '#fee2e2';
            stateEl.style.color = '#b91c1c';
          } else if (hasWarnings) {
            stateEl.textContent = timeStr ? `⚠️ ส่งแล้ว ${timeStr}` : '⚠️ ส่งแล้ว';
            stateEl.style.background = '#fef3c7';
            stateEl.style.color = '#b45309';
          } else {
            stateEl.textContent = timeStr ? `✓ ส่งแล้ว ${timeStr}` : '✓ ส่งแล้ว';
            stateEl.style.background = '#dcfce7';
            stateEl.style.color = '#166534';
          }
        }
      } else {
        btn.dataset.completed = '0';
        btn.style.opacity = '1';
        btn.title = baseTitle;
        if (badgeEl) {
          badgeEl.textContent = `#${orderNum}`;
          badgeEl.style.background = isLatest ? '#00897b' : '#e2e8f0';
          badgeEl.style.color = isLatest ? '#ffffff' : '#334155';
        }
        if (stateEl) {
          stateEl.textContent = isLatest ? 'ล่าสุด' : 'รอส่ง';
          stateEl.style.background = isLatest ? '#e0f2fe' : '#f1f5f9';
          stateEl.style.color = isLatest ? '#0369a1' : '#64748b';
        }
      }
    }
  }

  async function refreshCompletedBadges(containerId = activeContainerId) {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        const res = await chrome.storage.local.get(STORAGE_KEYS.COMPLETED_ORDERS_MAP);
        const map = res && res[STORAGE_KEYS.COMPLETED_ORDERS_MAP];
        completedOrdersMap = (map && typeof map === 'object') ? map : {};
        completedMapLoaded = true;
      }
    } catch (_) {}

    applyCompletedBadgesToDOM(containerId);
    return completedOrdersMap;
  }

  function setStatusMessage(htmlText, plainTooltip = '') {
    const statusEl = document.getElementById('chat-helper-status');
    if (!statusEl) return;
    statusEl.innerHTML = htmlText;
    statusEl.title = normalizeThai(plainTooltip || statusEl.innerText || '');
    statusEl.style.display = htmlText ? 'block' : 'none';
  }

  function scheduleStatusReset(delayMs = 4000) {
    if (activeStatusResetTimer) clearTimeout(activeStatusResetTimer);
    activeStatusResetTimer = setTimeout(() => {
      const el = document.getElementById('chat-helper-status');
      if (!el) return;
      el.innerHTML = '';
      el.title = '';
      el.style.display = 'none';
    }, delayMs);
  }

  const ADMETA_WAIT_TIMEOUT_MS = 45000;

  function waitForAdmetaResult(admetaJobId, sbCode) {
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      let pollTimer = null;

      const finish = (payload) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (pollTimer) clearInterval(pollTimer);
        try {
          if (chrome.storage?.onChanged) {
            chrome.storage.onChanged.removeListener(onStorageChange);
          }
        } catch (_) {}
        resolve(payload);
      };

      const onStorageChange = (changes, areaName) => {
        if (areaName !== 'local') return;
        const resultsKey = STORAGE_KEYS.ADMETA_RESULTS || 'erpAdmetaResults';
        const map = changes[resultsKey]?.newValue;
        if (map && typeof map === 'object' && Object.prototype.hasOwnProperty.call(map, admetaJobId)) {
          const entry = map[admetaJobId];
          if (entry) finish(entry);
        }
      };

      try {
        if (chrome.storage?.onChanged) {
          chrome.storage.onChanged.addListener(onStorageChange);
        }
      } catch (_) {}

      pollTimer = setInterval(async () => {
        if (settled) return;
        try {
          const resultsKey = STORAGE_KEYS.ADMETA_RESULTS || 'erpAdmetaResults';
          const data = await chrome.storage.local.get(resultsKey);
          const entry = data?.[resultsKey]?.[admetaJobId];
          if (entry) finish(entry);
        } catch (_) {}
      }, 600);

      timer = setTimeout(() => {
        finish({ ok: false, error: `โหลด ${sbCode} บน Admeta ไม่ทัน` });
      }, ADMETA_WAIT_TIMEOUT_MS);

      try {
        chrome.runtime.sendMessage(
          {
            type: 'ERP_FETCH_ADMETA_SB',
            admetaJobId,
            sbCode
          },
          (resp) => {
            if (chrome.runtime?.lastError) return;
            if (resp && typeof resp === 'object' && Object.prototype.hasOwnProperty.call(resp, 'ok')) {
              finish(resp);
            }
          }
        );
      } catch (err) {
        finish({ ok: false, error: err?.message || 'ส่งคำสั่งดึง Admeta ไม่สำเร็จ' });
      }
    });
  }

  function applyAdmetaResultToOrder(orderData, res) {
    const specMode = res.specMode === 'diy' ? 'diy' : 'preset';
    const rawItems = Array.isArray(res.upgrades) ? res.upgrades : [];
    const presetCode = String(res.presetCode || '').trim();
    const nextOrder = {
      ...orderData,
      specMode,
      admetaFetched: true,
      admetaUpgradesCount: rawItems.length,
      upgradeTotalDelta: Number(res.totalDelta) || 0,
      admetaStockAlerts: Array.isArray(res.stockAlerts) ? res.stockAlerts : []
    };

    const normAddonKey = (name) => String(name || '')
      .replace(/[\p{Extended_Pictographic}\uFE0E\uFE0F\u200D]+/gu, ' ')
      .toLowerCase()
      .replace(/×/g, 'x')
      .replace(/\s*\/\s*/g, '/')
      .replace(/\s+/g, ' ')
      .trim();
    const mergeUniqueAddons = (primaryList, secondaryList, existingPool = []) => {
      const result = [];
      const seenAddons = new Set();
      const existingKeys = new Set(existingPool.map(x => normAddonKey(x?.productName || x?.name)).filter(Boolean));
      for (const item of primaryList) {
        const key = normAddonKey(item?.productName);
        if (!key || seenAddons.has(key)) continue;
        seenAddons.add(key);
        result.push(item);
      }
      for (const item of secondaryList) {
        const key = normAddonKey(item?.productName);
        if (!key || seenAddons.has(key)) continue;
        if (!item?.fromAddonSection && existingKeys.has(key)) continue;
        seenAddons.add(key);
        result.push(item);
      }
      return result;
    };
    const existingZaapiAddons = Array.isArray(orderData.addonItems) ? orderData.addonItems : [];
    nextOrder.zaapiRawAddonItems = existingZaapiAddons.map(item => ({ ...item }));

    if (specMode === 'diy') {
      const mainDiyItems = rawItems
        .filter(u => !u.isAdditional)
        .map(u => ({
          sectionName: u.category || 'ACCESSORY',
          productName: u.name,
          quantity: Number(u.quantity) || 1,
          unitPrice: Number(u.unitPrice) || Math.abs(Number(u.priceDelta) || 0)
        }));
      const extraDiyItems = rawItems
        .filter(u => Boolean(u.isAdditional))
        .map(u => ({
          sectionName: u.category || 'ACCESSORY',
          productName: u.name,
          quantity: Number(u.quantity) || 1,
          unitPrice: Number(u.unitPrice) || Math.abs(Number(u.priceDelta) || 0)
        }));

      if (mainDiyItems.length === 0 && extraDiyItems.length > 0) {
        // กรณีใน Admeta ไม่มีอะไหล่หลักคอมเลย มีแต่อุปกรณ์เสริม/สินค้าแยกชิ้น -> ใช้โหมดสินค้าแยกชิ้น
        nextOrder.specMode = 'separate';
        nextOrder.isDiyBuild = false;
        nextOrder.isSeparateItem = true;
        nextOrder.setCode = '';
        nextOrder.productName = '';
        nextOrder.upgrades = [];
        nextOrder.diyComponents = [];
        nextOrder.addonItems = [];
        nextOrder.separateItems = mergeUniqueAddons(extraDiyItems, existingZaapiAddons);
      } else {
        nextOrder.isDiyBuild = true;
        nextOrder.isSeparateItem = false;
        nextOrder.setCode = '';
        nextOrder.productName = '';
        nextOrder.separateItems = [];
        nextOrder.upgrades = [];
        nextOrder.diyComponents = mainDiyItems;
        nextOrder.addonItems = mergeUniqueAddons(extraDiyItems, existingZaapiAddons, mainDiyItems);
      }
    } else {
      nextOrder.isDiyBuild = false;
      nextOrder.isSeparateItem = false;
      nextOrder.diyComponents = [];
      nextOrder.separateItems = [];
      nextOrder.setCode = presetCode || orderData.setCode || '';
      nextOrder.upgrades = rawItems
        .filter(u => !u.isAdditional)
        .map(u => {
          const qty = Number(u.quantity) || 1;
          const delta = Number(u.priceDelta) || 0;
          const unitPrice = Number(u.unitPrice) || (qty > 1 ? Math.round(Math.abs(delta) / qty) : Math.abs(delta));
          return {
            rawCategory: u.category || '',
            sectionName: u.category || 'ACCESSORY',
            priceDelta: delta,
            unitPrice,
            productName: u.name,
            quantity: qty,
            isReplace: Boolean(u.isReplace || delta === 0),
            isAddon: false
          };
        });
      const admetaAddons = rawItems
        .filter(u => Boolean(u.isAdditional))
        .map(u => {
          const qty = Number(u.quantity) || 1;
          const delta = Number(u.priceDelta) || 0;
          const unitPrice = Number(u.unitPrice) || (qty > 1 ? Math.round((Math.abs(delta) / qty) * 100) / 100 : Math.abs(delta));
          return {
            sectionName: u.category || 'ACCESSORY',
            productName: u.name,
            quantity: qty,
            unitPrice
          };
        });
      nextOrder.addonItems = mergeUniqueAddons(admetaAddons, existingZaapiAddons, nextOrder.upgrades);
    }

    const billing = res.billing && typeof res.billing === 'object' ? res.billing : null;
    if (billing) {
      const parseAmt = (v) => {
        const n = parseFloat(String(v || '').replace(/[^\d.-]/g, ''));
        return Number.isFinite(n) ? n : 0;
      };
      const fmtAmt = (n) => (n > 0 ? Math.round(n).toLocaleString('en-US') : '0');

      // ยึดข้อมูลจากโน้ต Zaapi ก่อน เติมเฉพาะช่องที่ว่างจาก Admeta
      if (!nextOrder.totalAmount && billing.totalAmount) {
        nextOrder.totalAmount = billing.totalAmount;
        const totalNum = parseAmt(billing.totalAmount);
        if (!nextOrder.depositAmount) {
          if (billing.depositAmount !== '' && billing.depositAmount !== undefined) {
            nextOrder.depositAmount = billing.depositAmount;
            const depNum = parseAmt(billing.depositAmount);
            nextOrder.codAmount = (billing.codAmount !== '' && billing.codAmount !== undefined)
              ? billing.codAmount
              : fmtAmt(Math.max(0, totalNum - depNum));
          } else {
            nextOrder.depositAmount = billing.totalAmount;
            nextOrder.codAmount = '0';
          }
        } else if (!nextOrder.codAmount || nextOrder.codAmount === '0') {
          const depNum = parseAmt(nextOrder.depositAmount);
          if (totalNum > depNum) {
            nextOrder.codAmount = fmtAmt(totalNum - depNum);
          }
        }
      }

      if (!nextOrder.shirtItem && billing.shirtItem) {
        nextOrder.shirtItem = billing.shirtItem;
      }

      const cust = billing.customer && typeof billing.customer === 'object' ? billing.customer : null;
      if (cust) {
        if (!nextOrder.firstName && !nextOrder.lastName && cust.name) {
          if (typeof IHC.isCompanyEntityName === 'function' && IHC.isCompanyEntityName(cust.name)) {
            nextOrder.firstName = cust.name;
            nextOrder.lastName = '';
          } else if (typeof IHC.splitThaiPersonName === 'function') {
            const parts = IHC.splitThaiPersonName(cust.name);
            nextOrder.firstName = parts.firstName;
            nextOrder.lastName = parts.lastName;
          } else {
            nextOrder.firstName = cust.name;
          }
        }
        if (!nextOrder.phone && cust.phone) {
          nextOrder.phone = cust.phone;
        }
        if (!nextOrder.address && cust.address) {
          const parsedAddr = typeof IHC.extractAddressParts === 'function'
            ? IHC.extractAddressParts([cust.address])
            : { address: cust.address, rawAddress: cust.address, postalCode: '', tambon: '', amphoe: '', province: '' };
          nextOrder.address = parsedAddr.address || cust.address;
          nextOrder.rawAddress = parsedAddr.rawAddress || cust.address;
          if (!nextOrder.postalCode) nextOrder.postalCode = parsedAddr.postalCode || cust.postalCode || '';
          if (!nextOrder.tambon) nextOrder.tambon = parsedAddr.tambon || cust.tambon || '';
          if (!nextOrder.amphoe) nextOrder.amphoe = parsedAddr.amphoe || cust.amphoe || '';
          if (!nextOrder.province) nextOrder.province = parsedAddr.province || cust.province || '';
        } else {
          if (!nextOrder.postalCode && cust.postalCode) nextOrder.postalCode = cust.postalCode;
          if (!nextOrder.tambon && cust.tambon) nextOrder.tambon = cust.tambon;
          if (!nextOrder.amphoe && cust.amphoe) nextOrder.amphoe = cust.amphoe;
          if (!nextOrder.province && cust.province) nextOrder.province = cust.province;
        }
      }
    }

    nextOrder.fingerprint = typeof buildOrderFingerprint === 'function'
      ? buildOrderFingerprint(nextOrder)
      : (orderData.fingerprint || '');
    return nextOrder;
  }

  const DUPLICATE_GUARD_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

  function findDuplicateOrderRecord(orderData, map = completedOrdersMap) {
    if (!orderData || !map || typeof map !== 'object') return null;
    const cleanSb = String(orderData.sbCode || '').trim().toUpperCase();
    const fp = orderData.fingerprint ||
      (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(orderData) : '');
    const phoneDigits = String(orderData.phone || '').replace(/\D/g, '');
    const totalInt = Math.round(parseFloat(String(orderData.totalAmount || '').replace(/[^\d.-]/g, '')) || 0);
    const phoneTotalKey = (phoneDigits && totalInt > 0) ? `phone_total:${phoneDigits}|${totalInt}` : '';

    let entry = null;
    if (cleanSb && map[`sb:${cleanSb}`]) {
      entry = map[`sb:${cleanSb}`];
    } else if (fp && map[fp]) {
      entry = map[fp];
    } else if (phoneTotalKey && map[phoneTotalKey]) {
      entry = map[phoneTotalKey];
    }
    const doneAt = Number(entry?.doneAt) || 0;
    if (!entry || doneAt <= 0) return null;
    const ageMs = Date.now() - doneAt;
    if (ageMs > DUPLICATE_GUARD_WINDOW_MS) return null;
    return entry;
  }

  function formatThaiDateTimeAndAge(ts) {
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
    return {
      dateStr: `${dd}/${mm}/${yyyy}`,
      clock: `${hh}:${min}`,
      ago,
      full: `${dd}/${mm}/${yyyy} เวลา ${hh}:${min} (${ago})`
    };
  }

  function showDuplicateOrderConfirmDG1(orderData, dupEntry) {
    return new Promise((resolve) => {
      if (typeof document === 'undefined' || !document.body) {
        resolve(true);
        return;
      }
      const existing = document.getElementById('erp-dup-order-modal');
      if (existing) existing.remove();

      const cleanSb = String(orderData?.sbCode || dupEntry?.sbCode || '').trim().toUpperCase();
      const customerLabel = normalizeThai(
        [orderData?.firstName, orderData?.lastName].filter(Boolean).join(' ') ||
        orderData?.contactName ||
        dupEntry?.customerName ||
        'ลูกค้า'
      );
      const rawTotal = String(orderData?.totalAmount || dupEntry?.totalAmount || '').trim();
      const totalLabel = rawTotal ? `฿${rawTotal}` : '-';
      const timeInfo = formatThaiDateTimeAndAge(dupEntry?.doneAt);

      const overlay = document.createElement('div');
      overlay.id = 'erp-dup-order-modal';
      overlay.style.cssText = `
        position: fixed; inset: 0; z-index: 2147483647;
        background: rgba(15, 23, 42, 0.34);
        display: flex; align-items: center; justify-content: center; padding: 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Thai", sans-serif;
        animation: erpDg1Fade 0.14s ease-out both;
      `;

      overlay.innerHTML = `
        <style>
          @keyframes erpDg1Fade { from { opacity: 0; } to { opacity: 1; } }
          @keyframes erpDg1Pop {
            from { opacity: 0; transform: translateY(8px) scale(0.985); }
            to { opacity: 1; transform: translateY(0) scale(1); }
          }
          #erp-dup-order-modal .d1c {
            background: #fafafc;
            border: 0.5px solid rgba(0, 0, 0, 0.09);
            border-radius: 22px;
            padding: 24px 26px;
            box-shadow: 0 22px 52px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.05);
            width: 100%;
            max-width: 520px;
            color: #1d1d1f;
            animation: erpDg1Pop 0.18s ease-out both;
          }
          #erp-dup-order-modal .d1c-ey {
            font-size: 12.5px; font-weight: 600; color: #86868b;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          }
          #erp-dup-order-modal .d1c-title {
            font-size: 18.5px;
            font-weight: 600;
            color: #1d1d1f;
            letter-spacing: -0.02em;
            margin: 3px 0 16px;
          }
          #erp-dup-order-modal .d1c-card {
            background: #ffffff;
            border-radius: 15px;
            padding: 6px 18px;
            border: 0.5px solid rgba(0, 0, 0, 0.08);
            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.06);
            margin-bottom: 18px;
          }
          #erp-dup-order-modal .d1c-row {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 12px;
            padding: 9px 0;
            border-top: 0.5px solid #e5e5ea;
            font-size: 14px;
            font-variant-numeric: tabular-nums;
          }
          #erp-dup-order-modal .d1c-row:first-child { border-top: 0; }
          #erp-dup-order-modal .d1c-row span { color: #6e6e73; }
          #erp-dup-order-modal .d1c-row b { color: #1d1d1f; font-weight: 600; text-align: right; }
          #erp-dup-order-modal .d1c-row b.d1c-time { color: #d70015; }
          #erp-dup-order-modal .d1c-acts {
            display: flex;
            justify-content: flex-end;
            gap: 10px;
          }
          #erp-dup-order-modal .d1c-btn {
            border-radius: 980px;
            padding: 9px 20px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            font-family: inherit;
            border: 0;
          }
          #erp-dup-order-modal .d1c-cancel {
            background: #e8e8ed;
            color: #1d1d1f;
          }
          #erp-dup-order-modal .d1c-cancel:hover { background: #dcdce2; }
          #erp-dup-order-modal .d1c-confirm {
            background: #1d1d1f;
            color: #ffffff;
          }
          #erp-dup-order-modal .d1c-confirm:hover { background: #333336; }
        </style>
        <div class="d1c">
          <div class="d1c-ey">${escapeHtml(dupEntry?.source === 'iu_list' ? (dupEntry?.orderNo || cleanSb || 'ระบบ iU (ข้ามเครื่อง)') : (cleanSb || 'ประวัติ 7 วัน'))}</div>
          <div class="d1c-title">${dupEntry?.source === 'iu_list' ? 'พบออเดอร์นี้ในระบบ iU แล้ว' : 'พบประวัติส่งออเดอร์นี้แล้ว'}</div>
          <div class="d1c-card">
            ${dupEntry?.orderNo ? `<div class="d1c-row"><span>เลขที่ใบสั่งซื้อ</span><b>${escapeHtml(dupEntry.orderNo)}</b></div>` : ''}
            <div class="d1c-row"><span>เลขที่สเปก</span><b>${escapeHtml(cleanSb || '-')}</b></div>
            <div class="d1c-row"><span>ชื่อลูกค้า</span><b>${escapeHtml(customerLabel)}</b></div>
            <div class="d1c-row"><span>ยอดรวมสุทธิ</span><b>${escapeHtml(totalLabel)}</b></div>
            <div class="d1c-row"><span>${dupEntry?.source === 'iu_list' ? 'พบในระบบ iU' : 'ส่งลง iU ล่าสุด'}</span><b class="d1c-time">${escapeHtml(timeInfo.full)}</b></div>
          </div>
          <div class="d1c-acts">
            <button type="button" id="erp-dg1-cancel" class="d1c-btn d1c-cancel">ยกเลิก</button>
            <button type="button" id="erp-dg1-confirm" class="d1c-btn d1c-confirm">ยืนยันทำรายการ</button>
          </div>
        </div>
      `;

      const finish = (confirmed) => {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
        resolve(confirmed);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') finish(false);
      };
      document.addEventListener('keydown', onKey);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) finish(false);
      });
      overlay.querySelector('#erp-dg1-cancel')?.addEventListener('click', () => finish(false));
      overlay.querySelector('#erp-dg1-confirm')?.addEventListener('click', () => finish(true));

      document.body.appendChild(overlay);
    });
  }

  async function dispatchOrderToForm(orderData, isMulti = false) {
    try {
      if (!orderData) {
        setStatusMessage(
          '<span style="color:#d32f2f; font-weight:bold;">ไม่พบกล่องสรุปออเดอร์ในแชทนี้</span>',
          'ไม่พบกล่องสรุปออเดอร์ในแชทนี้'
        );
        return false;
      }

      // Duplicate Order Guard (DG1 F1 Floating Stack): เตือนเมื่อออเดอร์นี้เคยคีย์ไปแล้วในวันนี้
      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          const latestStored = await chrome.storage.local.get(STORAGE_KEYS.COMPLETED_ORDERS_MAP);
          const latestMap = latestStored && latestStored[STORAGE_KEYS.COMPLETED_ORDERS_MAP];
          if (latestMap && typeof latestMap === 'object') {
            completedOrdersMap = latestMap;
            completedMapLoaded = true;
          }
        }
      } catch (_) {}
      const dupRecord = findDuplicateOrderRecord(orderData, completedOrdersMap);
      if (dupRecord) {
        const allowRedo = await showDuplicateOrderConfirmDG1(orderData, dupRecord);
        if (!allowRedo) {
          setStatusMessage(
            '<span style="color:#64748b; font-weight:bold;">ยกเลิกการคีย์ซ้ำแล้ว</span>',
            'ยกเลิกการคีย์ออเดอร์ซ้ำแล้ว'
          );
          scheduleStatusReset(2500);
          return false;
        }
      }

      try {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({ type: 'ERP_SAVE_SOURCE_TAB' }, () => {
            void chrome.runtime?.lastError;
          });
        }
      } catch (_) {}

      let preparedOrder = { ...orderData };
      // ถ้าเป็นออเดอร์ "สินค้าแยกชิ้น" ที่มีรายการสินค้าและยอด/ข้อมูลลูกค้าครบในแชทแล้ว ให้ส่งลง IU ทันทีโดยไม่ต้องเปิดดึง Admeta
      const isCompleteSeparateOrder = Boolean(
        preparedOrder.isSeparateItem &&
        Array.isArray(preparedOrder.separateItems) &&
        preparedOrder.separateItems.length > 0 &&
        (preparedOrder.totalAmount || preparedOrder.firstName || preparedOrder.phone)
      );
      if (preparedOrder.sbCode && !isCompleteSeparateOrder && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const sbCode = String(preparedOrder.sbCode).trim().toUpperCase();
        const admetaJobId = `erp_adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        if (activeStatusResetTimer) clearTimeout(activeStatusResetTimer);
        setStatusMessage(
          `<span style="color:#0277bd; font-weight:bold;">⏳ กำลังดึงสเปค ${escapeHtml(sbCode)} จาก Admeta...</span>`,
          `กำลังดึงสเปค ${sbCode} จาก Admeta...`
        );

        const admetaRes = await waitForAdmetaResult(admetaJobId, sbCode);
        if (!admetaRes || !admetaRes.ok) {
          const errMsg = normalizeThai(admetaRes?.error || `ไม่พบสเปค ${sbCode} บน Admeta`);
          setStatusMessage(
            `<span style="color:#d32f2f; font-weight:bold;">❌ ${escapeHtml(errMsg)}</span>`,
            errMsg
          );
          try {
            await chrome.storage.local.set({
              [STORAGE_KEYS.AUTO_PASTE_STATUS]: {
                requestId: `admeta-err-${Date.now()}`,
                state: 'error',
                errorMessage: errMsg,
                customerName: normalizeThai(preparedOrder.firstName || preparedOrder.contactName || ''),
                fingerprint: preparedOrder.fingerprint || '',
                updatedAt: Date.now()
              }
            });
          } catch (_) {}
          scheduleStatusReset(8000, isMulti);
          return false;
        }

        preparedOrder = applyAdmetaResultToOrder(preparedOrder, admetaRes);
      }

      const fingerprint = preparedOrder.fingerprint ||
        (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(preparedOrder) : '');
      const orderToSave = { ...preparedOrder, fingerprint };

      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const tag = orderToSave.isDiyBuild
        ? `DIY ${orderToSave.diyComponents?.length || 0} ชิ้น`
        : (orderToSave.isSeparateItem
            ? `แยกชิ้น ${orderToSave.separateItems?.length || 1} รายการ`
            : (orderToSave.setCode || orderToSave.productName || ''));
      const sbTag = orderToSave.sbCode ? ` +${orderToSave.sbCode}` : '';
      const shirtTag = orderToSave.shirtItem ? ` +${orderToSave.shirtItem}` : '';
      const upgTag = orderToSave.upgrades?.length ? ` +อัพเกรด ${orderToSave.upgrades.length}` : '';
      const addonTag = orderToSave.addonItems?.length ? ` +ซื้อเพิ่ม ${orderToSave.addonItems.length}` : '';
      const vatTag = orderToSave.vat?.hasVat ? ' +VAT' : '';
      const channelPrefix = orderToSave.channel ? `[${orderToSave.channel}] ` : '';
      const customerLabel = orderToSave.firstName || orderToSave.contactName || '';
      const detailParts = `${tag}${sbTag}${shirtTag}${upgTag}${addonTag}${vatTag}`.trim();
      const summaryLabel = normalizeThai(
        `${channelPrefix}${customerLabel}${detailParts ? ` (${detailParts})` : ''}`
      ).trim();

      activePasteRequestId = requestId;
      activePasteSummary = summaryLabel;
      if (activeStatusResetTimer) clearTimeout(activeStatusResetTimer);

      await chrome.storage.local.set({
        [STORAGE_KEYS.LATEST_CHAT_ORDER]: orderToSave,
        [STORAGE_KEYS.PENDING_AUTO_PASTE]: {
          requestId,
          fingerprint,
          createdAt: Date.now()
        },
        [STORAGE_KEYS.AUTO_PASTE_STATUS]: {
          requestId,
          state: 'queued',
          customerName: normalizeThai(orderToSave.firstName || orderToSave.contactName || ''),
          fingerprint,
          updatedAt: Date.now()
        }
      });

      setStatusMessage(
        `<span style="color:#1565c0; font-weight:bold;">⚡ ส่งไปวาง: ${escapeHtml(summaryLabel)}</span>`,
        `Copy แล้ว กำลังส่งไปวาง: ${summaryLabel}`
      );

      setTimeout(async () => {
        if (activePasteRequestId !== requestId) return;
        try {
          const check = await chrome.storage.local.get(STORAGE_KEYS.AUTO_PASTE_STATUS);
          const st = check[STORAGE_KEYS.AUTO_PASTE_STATUS];
          if (st && st.requestId === requestId && st.state === 'queued') {
            setStatusMessage(
              '<span style="color:#e65100; font-weight:bold;">⚠️ หน้าใบสั่งซื้อไม่ตอบสนอง (กด F5 ฝั่งซ้าย)</span>',
              'Copy แล้ว แต่หน้าใบสั่งซื้อยังไม่ตอบสนอง ลองกด F5 รีเฟรชหน้าฝั่งซ้าย'
            );
            scheduleStatusReset(6000, isMulti);
          }
        } catch (_) {}
      }, 2500);

      return true;
    } catch (err) {
      console.error('1Click dispatch error:', err);
      setStatusMessage(
        '<span style="color:#d32f2f; font-weight:bold;">เกิดข้อผิดพลาด ลองอีกครั้ง</span>',
        'เกิดข้อผิดพลาด ลองอีกครั้ง'
      );
      return false;
    }
  }

  function updateAutoPasteStatusUI(statusObj) {
    if (!statusObj || !statusObj.requestId) return;
    const isPopupRequest = String(statusObj.requestId).startsWith('popup-');
    if (activePasteRequestId && statusObj.requestId !== activePasteRequestId && !isPopupRequest) return;
    if (!document.getElementById('chat-helper-status')) return;

    const summary = normalizeThai(
      (isPopupRequest ? statusObj.customerName : (activePasteSummary || statusObj.customerName)) || ''
    );
    if (statusObj.state === 'navigating') {
      setStatusMessage(
        '<span style="color:#ef6c00; font-weight:bold;">🔄 กำลังกด "+ สร้างใบสั่งซื้อ"...</span>',
        'กำลังกด "+ สร้างใบสั่งซื้อ"...'
      );
    } else if (statusObj.state === 'pasting') {
      setStatusMessage(
        '<span style="color:#1565c0; font-weight:bold;">⏳ กำลังวางข้อมูลลงฟอร์ม...</span>',
        'กำลังวางข้อมูลลงฟอร์ม...'
      );
    } else if (statusObj.state === 'done') {
      const warnings = Array.isArray(statusObj.warnings)
        ? statusObj.warnings.map(w => normalizeThai(String(w || '')).trim()).filter(Boolean)
        : [];

      let resetDelayMs = 4500;
      if (warnings.length > 0) {
        const customerName = normalizeThai(statusObj.customerName || activePasteSummary || '');
        const warnText = warnings.join(', ');
        const fullMsg = `วางเสร็จแล้ว (${customerName}) — เช็กเพิ่ม: ${warnText}`;
        setStatusMessage(
          `<span style="color:#e65100; font-weight:bold;">⚠️ เช็กเพิ่ม: ${escapeHtml(warnText)}</span>`,
          fullMsg
        );
        resetDelayMs = 12000;
      } else {
        setStatusMessage(
          `<span style="color:#2e7d32; font-weight:bold;">✅ 1Click เสร็จ: ${escapeHtml(summary)}</span>`,
          `1Click เสร็จแล้ว: ${summary}`
        );
      }

      refreshCompletedBadges();
      scheduleStatusReset(resetDelayMs);
    } else if (statusObj.state === 'error') {
      setStatusMessage(
        '<span style="color:#d32f2f; font-weight:bold;">⚠️ วางไม่สำเร็จ ลองกด 1Click อีกครั้ง</span>',
        'วางข้อมูลไม่สำเร็จ ลองกด 1Click อีกครั้ง'
      );
      scheduleStatusReset(5000);
    }
  }

  function removeBar(containerId = activeContainerId) {
    const existingBox = document.getElementById(containerId);
    if (existingBox) {
      if (typeof onLeaveOrder === 'function') onLeaveOrder(null);
      if (typeof existingBox.__ihcDragCleanup === 'function') existingBox.__ihcDragCleanup();
      if (typeof existingBox.__ihcOutsideCleanup === 'function') existingBox.__ihcOutsideCleanup();
      existingBox.remove();
    }
  }

  async function copyCustomerInfoForAdmeta(info, options = {}) {
    const mode = String(options?.mode || 'all');
    if (mode === 'vat_only') {
      if (!info || !info.vat?.hasVat) {
        setStatusMessage(
          '<span style="color:#d97706; font-weight:bold;">ไม่พบข้อมูลใบกำกับภาษี (VAT) ในแชทนี้</span>',
          'ไม่พบข้อมูลใบกำกับภาษี (VAT) ในแชทนี้'
        );
        scheduleStatusReset(3500);
        return false;
      }
    } else if (!info || !info.formattedText) {
      setStatusMessage(
        '<span style="color:#d32f2f; font-weight:bold;">ไม่พบข้อมูลลูกค้า/ที่อยู่ในแชทนี้</span>',
        'ไม่พบข้อมูลลูกค้า/ที่อยู่ในแชทนี้'
      );
      scheduleStatusReset(3500);
      return false;
    }

    const text = info.formattedText || '';
    let copied = false;
    try {
      if (text && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch (_) {}

    if (!copied && text) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
        document.body.appendChild(ta);
        ta.select();
        copied = Boolean(document.execCommand('copy'));
        ta.remove();
      } catch (_) {}
    }

    try {
      const storageKey = STORAGE_KEYS.COPIED_CUSTOMER_FOR_ADMETA || 'erpCopiedCustomerForAdmeta';
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({
          [storageKey]: {
            ...info,
            copiedAt: Date.now()
          }
        });
      }
    } catch (_) {}

    const label = normalizeThai(
      (mode === 'vat_only' ? (info.vat?.name || info.vat?.taxId) : null) ||
      info.name || info.phone || 'ข้อมูลลูกค้า'
    );
    const modeActionLabel = mode === 'customer_only'
      ? 'เฉพาะลูกค้า'
      : (mode === 'vat_only'
        ? 'เฉพาะ VAT'
        : (mode === 'pickup' ? 'แบบรับที่สาขา' : ''));

    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      setStatusMessage(
        `<span style="color:#0277bd; font-weight:bold;">กำลังส่งวาง${modeActionLabel ? ` (${escapeHtml(modeActionLabel)})` : ''} ลง Admeta: ${escapeHtml(label)}...</span>`,
        `กำลังส่งวางลง Admeta: ${label}`
      );
      try {
        const resp = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            { type: 'ERP_PASTE_CUSTOMER_TO_OPEN_ADMETA', customer: info, mode },
            (r) => {
              if (chrome.runtime?.lastError) {
                resolve({ ok: false, error: chrome.runtime.lastError.message });
              } else {
                resolve(r || { ok: false });
              }
            }
          );
        });

        if (resp && resp.ok) {
          const vatTag = mode === 'vat_only'
            ? (resp.vatRdFound ? ' เฉพาะ VAT (ดึงจากสรรพากร)' : ' เฉพาะ VAT')
            : (mode === 'pickup'
              ? (resp.vatFilled ? ' รับที่สาขา + VAT' : ' รับที่สาขา')
              : (resp.vatFilled
                ? (resp.vatRdFound ? ' + VAT (ดึงจากสรรพากร)' : ' + VAT')
                : (mode === 'customer_only' ? ' (เฉพาะลูกค้า)' : '')));
          const allIssues = [
            ...(Array.isArray(resp.issues) ? resp.issues : []),
            ...(Array.isArray(resp.vatIssues) ? resp.vatIssues : [])
          ];
          const needCheck = allIssues.length > 0 || resp.postalMatched === false || resp.vatPostalMatched === false;
          const issueNames = allIssues.map(i => i?.field).filter(Boolean).slice(0, 3).join(', ');
          const msg = needCheck
            ? `วางลง Admeta${vatTag} แล้ว (⚠ เช็ก: ${issueNames || 'ตำบล/ปณ.'}): ${label}`
            : `วางลง Admeta${vatTag} แล้ว: ${label}`;
          const color = needCheck ? '#d97706' : '#047857';
          setStatusMessage(`<span style="color:${color}; font-weight:bold;">${escapeHtml(msg)}</span>`, msg);
          scheduleStatusReset(needCheck ? 5500 : 4000);
          return true;
        }
        if (resp && resp.notFound) {
          const msg = 'คัดลอกแล้ว (ไม่พบแท็บ Admeta ที่เปิดอยู่)';
          setStatusMessage(`<span style="color:#d97706; font-weight:bold;">${escapeHtml(msg)}</span>`, msg);
          scheduleStatusReset(4500);
          return true;
        }
        const errMsg = `คัดลอกแล้ว (${resp?.error || 'วางลง Admeta ไม่สำเร็จ'})`;
        setStatusMessage(`<span style="color:#d97706; font-weight:bold;">${escapeHtml(errMsg)}</span>`, errMsg);
        scheduleStatusReset(5000);
        return true;
      } catch (_) {}
    }

    setStatusMessage(
      `<span style="color:#047857; font-weight:bold;">คัดลอกลูกค้าแล้ว: ${escapeHtml(label)}</span>`,
      `คัดลอกข้อมูลลูกค้าแล้ว: ${label}`
    );
    scheduleStatusReset(3000);
    return true;
  }

  function renderOrderBar({
    containerId = 'chat-order-helper-box',
    posStorageKey = STORAGE_KEYS.POS_CHAT_COPY,
    collapseStorageKey = STORAGE_KEYS.COLLAPSE_CHAT_COPY,
    parsedOrders = [],
    customerEntry = null,
    hasFormDraft = false,
    onSingleClick = null,
    onPickOrder = null,
    onCopyCustomer = null,
    onAdmetaAction = null,
    onOpenShippingForm = null,
    onHoverCustomer = null,
    onHoverOrder = null,
    onLeaveOrder = null
  }) {
    activeContainerId = containerId;
    const existingBox = document.getElementById(containerId);

    const custSig = customerEntry?.info
      ? `${customerEntry.info.name || ''}:${customerEntry.info.phone || ''}:${customerEntry.info.postalCode || ''}:${customerEntry.info.vat?.taxId || ''}`
      : '';
    const btnFlags = `${typeof onCopyCustomer === 'function' ? 1 : 0}:${typeof onAdmetaAction === 'function' ? 1 : 0}:${typeof onOpenShippingForm === 'function' ? 1 : 0}:D${hasFormDraft ? 1 : 0}`;
    const signature = `${EXT_VERSION}|B:${btnFlags}|C:${custSig}|` + parsedOrders
      .map(o => `${o.index}:${o.data.firstName || o.data.contactName}:${o.data.totalAmount}:${o.data.sbCode || ''}:${o.data.fingerprint || ''}`)
      .join('|');

    if (existingBox && existingBox.dataset.ordersSig === signature) {
      if (!completedMapLoaded) {
        refreshCompletedBadges(containerId);
      }
      return existingBox;
    }

    if (existingBox) {
      if (typeof onLeaveOrder === 'function') onLeaveOrder(null);
      if (typeof existingBox.__ihcDragCleanup === 'function') existingBox.__ihcDragCleanup();
      if (typeof existingBox.__ihcOutsideCleanup === 'function') existingBox.__ihcOutsideCleanup();
      existingBox.remove();
    }

    const container = document.createElement('div');
    container.id = containerId;
    container.dataset.ordersSig = signature;
    container.style.cssText = `
      position: fixed;
      top: 10px;
      left: 52%;
      transform: translateX(-50%);
      z-index: 999999;
      background: rgba(255, 255, 255, 0.97);
      border: 2px solid #00897b;
      padding: 5px 10px;
      border-radius: 26px;
      box-shadow: 0 3px 12px rgba(0,0,0,0.16);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      display: flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    `;

    const contentWrap = document.createElement('div');
    contentWrap.style.cssText = 'position: relative; display: flex; align-items: center; gap: 6px; min-width: 0;';

    const latestItem = parsedOrders.length > 0 ? parsedOrders[parsedOrders.length - 1] : null;
    const latestOrder = latestItem?.data || null;
    const latestFp = latestOrder
      ? (latestOrder.fingerprint || (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(latestOrder) : ''))
      : '';
    const latestSbTag = latestOrder && latestOrder.sbCode ? ' +SB' : '';
    const latestBaseLabel = latestOrder && latestOrder.totalAmount
      ? `1Click ฿${latestOrder.totalAmount}${latestSbTag}`
      : (latestOrder && latestOrder.sbCode ? `1Click ${latestOrder.sbCode}` : '1Click');
    const latestBaseTitle = latestOrder
      ? normalizeThai(`#${latestItem.index} ${latestOrder.firstName || latestOrder.contactName || ''}${latestOrder.totalAmount ? ` ฿${latestOrder.totalAmount}` : ''}${latestOrder.sbCode ? ` (${latestOrder.sbCode})` : ''}`).trim()
      : 'กดเพื่อ 1Click';

    const dropdownBtnHtml = parsedOrders.length > 1
      ? `<button id="btn-toggle-orders-menu" type="button" style="background:#e0f2f1; color:#00695c; border:1px solid #00897b; padding:4px 10px; border-radius:18px; font-weight:700; font-size:12px; cursor:pointer; line-height:1.25;">${parsedOrders.length} ออเดอร์ ▾</button>`
      : '';

    let dropdownMenuHtml = '';
    if (parsedOrders.length > 1) {
      const indexedReversed = parsedOrders
        .map((item, origIdx) => ({ ...item, origIdx, isLatest: origIdx === parsedOrders.length - 1 }))
        .reverse();

      const rowsHtml = indexedReversed.map((item) => {
        const fp = item.data.fingerprint || (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(item.data) : '');
        const priceTxt = item.data.totalAmount ? `฿${item.data.totalAmount}` : '';
        const sbTxt = item.data.sbCode || '';
        const mainText = priceTxt
          ? `${priceTxt}${sbTxt ? ` • ${sbTxt}` : ''}`
          : (sbTxt || `ออเดอร์ #${item.index}`);
        const custTxt = normalizeThai(item.data.firstName || item.data.contactName || '').trim();
        const shortCust = custTxt.length > 14 ? custTxt.slice(0, 14) + '…' : custTxt;
        const fullTitle = normalizeThai(`#${item.index} ${custTxt}${priceTxt ? ` ${priceTxt}` : ''}${sbTxt ? ` (${sbTxt})` : ''}`).trim();

        return `
          <button type="button" class="btn-pick-chat-order" data-idx="${item.origIdx}" data-order-num="${item.index}" data-is-latest="${item.isLatest ? '1' : '0'}" data-fp="${escapeHtml(fp)}" data-sb="${escapeHtml(sbTxt)}" data-base-title="${escapeHtml(fullTitle)}" title="${escapeHtml(fullTitle)}" style="width:100%; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 8px; border:none; border-radius:8px; background:transparent; cursor:pointer; text-align:left; font-family:inherit;">
            <div style="display:flex; align-items:center; gap:6px; min-width:0; flex:1;">
              <span class="erp-order-badge" style="font-size:11px; font-weight:700; padding:1px 6px; border-radius:6px; background:${item.isLatest ? '#00897b' : '#e2e8f0'}; color:${item.isLatest ? '#ffffff' : '#334155'}; flex-shrink:0;">#${item.index}</span>
              <div style="min-width:0; overflow:hidden;">
                <div style="font-size:12px; font-weight:700; color:#0f172a; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(mainText)}</div>
                ${shortCust ? `<div style="font-size:10.5px; color:#64748b; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(shortCust)}</div>` : ''}
              </div>
            </div>
            <span class="erp-order-state" style="font-size:10.5px; font-weight:600; padding:2px 7px; border-radius:999px; background:${item.isLatest ? '#e0f2fe' : '#f1f5f9'}; color:${item.isLatest ? '#0369a1' : '#64748b'}; flex-shrink:0;">${item.isLatest ? 'ล่าสุด' : 'รอส่ง'}</span>
          </button>
        `;
      }).join('');

      dropdownMenuHtml = `
        <div id="chat-orders-dropdown" style="display:none; position:absolute; top:calc(100% + 8px); right:0; width:285px; background:#ffffff; border:1px solid #cbd5e1; border-radius:12px; box-shadow:0 10px 26px rgba(15,23,42,0.18); padding:6px; z-index:1000000;">
          <div style="display:flex; align-items:center; justify-content:space-between; padding:4px 8px 6px; margin-bottom:4px; border-bottom:1px solid #f1f5f9; font-size:11px; color:#64748b;">
            <strong style="color:#00695c;">One Click ERP (${escapeHtml(EXT_VERSION)})</strong>
            <span>คลิกเพื่อส่งลง IU</span>
          </div>
          <div style="max-height:260px; overflow-y:auto; display:flex; flex-direction:column; gap:2px;">
            ${rowsHtml}
          </div>
        </div>
      `;
    }

    const copyCustTitle = hasFormDraft
      ? 'วางข้อมูลที่เรียง/ตรวจแล้วจาก "ฟอร์มจัดส่ง/VAT" ลง Admeta ทันที ✓'
      : (customerEntry?.info
        ? normalizeThai(`คลิกเพื่อเรียงข้อมูลและวางลูกค้า (+ VAT ถ้ามี) ลง Admeta ทันที: ${customerEntry.info.name || ''} ${customerEntry.info.phone || ''}`).trim()
        : 'เรียงข้อมูลลูกค้าล่าสุดในแชทแล้วส่งวางหน้า Admeta ที่เปิดอยู่');
    const hasAdmetaMenu = typeof onAdmetaAction === 'function';
    const splitBorderColor = hasFormDraft ? '#0d9488' : '#cbd5e1';
    const splitBgColor = hasFormDraft ? '#f0fdfa' : '#f8fafc';
    const formDotHtml = hasFormDraft
      ? '<span title="ใช้ข้อมูลจากฟอร์มจัดส่ง/VAT" style="display:inline-block; width:6px; height:6px; border-radius:999px; background:#0d9488; margin-right:5px; vertical-align:middle;"></span>'
      : '';
    const copyCustBtnHtml = (typeof onCopyCustomer === 'function')
      ? (hasAdmetaMenu
        ? `<div class="ihc-admeta-split-wrap" style="display:inline-flex; align-items:stretch; border:1px solid ${splitBorderColor}; border-radius:18px; overflow:hidden; background:${splitBgColor}; opacity:${(customerEntry || hasFormDraft) ? '1' : '0.82'};">
            <button id="btn-copy-customer-info" type="button" title="${escapeHtml(copyCustTitle)}" style="background:transparent; color:#0f172a; border:none; padding:4px 8px 4px 10px; font-weight:700; font-size:12px; cursor:pointer; line-height:1.25;">${formDotHtml}วางลง Admeta</button>
            <button id="btn-admeta-menu-toggle" type="button" title="เลือกโหมดวาง Admeta เพิ่มเติม" style="background:transparent; color:#475569; border:none; border-left:1px solid ${splitBorderColor}; padding:4px 7px; font-weight:700; font-size:11px; cursor:pointer; line-height:1.25;">▾</button>
          </div>`
        : `<button id="btn-copy-customer-info" type="button" title="${escapeHtml(copyCustTitle)}" style="background:${splitBgColor}; color:#0f172a; border:1px solid ${splitBorderColor}; padding:4px 10px; border-radius:18px; font-weight:700; font-size:12px; cursor:pointer; line-height:1.25; opacity:${(customerEntry || hasFormDraft) ? '1' : '0.65'};">${formDotHtml}วางลง Admeta</button>`)
      : '';

    const sourceStatusBadge = hasFormDraft
      ? '<span style="color:#0f766e; font-weight:700;">ใช้ข้อมูลจากฟอร์ม ✓</span>'
      : (customerEntry?.info?.vat?.hasVat ? 'เรียงอัตโนมัติ + VAT ✓' : 'เรียงอัตโนมัติจากแชท');

    const admetaMenuHtml = (typeof onCopyCustomer === 'function' && hasAdmetaMenu)
      ? `<div id="admeta-actions-dropdown" style="display:none; position:absolute; top:calc(100% + 8px); left:50%; transform:translateX(-50%); width:262px; background:#ffffff; border:1px solid #cbd5e1; border-radius:14px; box-shadow:0 12px 28px rgba(15,23,42,0.18); padding:6px; z-index:1000001; text-align:left;">
          <div style="padding:4px 8px 6px; margin-bottom:4px; border-bottom:1px solid #f1f5f9; display:flex; align-items:center; justify-content:space-between; font-size:11px; color:#64748b;">
            <strong style="color:#0f172a;">คำสั่งวาง Admeta</strong>
            <span>${sourceStatusBadge}</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:2px;">
            <button type="button" class="btn-admeta-action" data-action="all" style="width:100%; display:flex; flex-direction:column; gap:1px; padding:7px 9px; border:none; border-radius:9px; background:transparent; cursor:pointer; text-align:left; font-family:inherit;">
              <span style="font-size:12px; font-weight:700; color:#0f172a;">⚡ วางทั้งหมด (ลูกค้า + VAT)</span>
              <span style="font-size:10.5px; color:#64748b;">${hasFormDraft ? 'ใช้ข้อมูลที่เรียงแล้วจากฟอร์มจัดส่ง/VAT' : 'เรียงข้อมูลอัตโนมัติแล้ววางจัดส่ง + VAT'}</span>
            </button>
            <button type="button" class="btn-admeta-action" data-action="customer_only" style="width:100%; display:flex; flex-direction:column; gap:1px; padding:7px 9px; border:none; border-radius:9px; background:transparent; cursor:pointer; text-align:left; font-family:inherit;">
              <span style="font-size:12px; font-weight:700; color:#0f172a;">👤 วางเฉพาะข้อมูลลูกค้า</span>
              <span style="font-size:10.5px; color:#64748b;">วางชื่อ/เบอร์/ที่อยู่/มัดจำ/เสื้อ ไม่เปิดหน้า VAT</span>
            </button>
            <button type="button" class="btn-admeta-action" data-action="vat_only" style="width:100%; display:flex; flex-direction:column; gap:1px; padding:7px 9px; border:none; border-radius:9px; background:transparent; cursor:pointer; text-align:left; font-family:inherit;">
              <span style="font-size:12px; font-weight:700; color:#0f172a;">🧾 วางเฉพาะใบกำกับภาษี (VAT)</span>
              <span style="font-size:10.5px; color:#64748b;">เปิด +ใบกำกับภาษีแล้ววางเฉพาะข้อมูล VAT</span>
            </button>
            <button type="button" class="btn-admeta-action" data-action="pick_chat" style="width:100%; display:flex; flex-direction:column; gap:1px; padding:7px 9px; border:none; border-radius:9px; background:transparent; cursor:pointer; text-align:left; font-family:inherit;">
              <span style="font-size:12px; font-weight:700; color:#0f766e;">🎯 จิ้มเลือกแชท → เรียง & วาง Admeta</span>
              <span style="font-size:10.5px; color:#64748b;">เลือกหลายบับเบิ้ลให้ระบบเรียงให้แม่นแล้ววางทีเดียว</span>
            </button>
            <button type="button" class="btn-admeta-action" data-action="pickup" style="width:100%; display:flex; flex-direction:column; gap:1px; padding:7px 9px; border:none; border-radius:9px; background:transparent; cursor:pointer; text-align:left; font-family:inherit;">
              <span style="font-size:12px; font-weight:700; color:#0f172a;">🏪 วางแบบรับที่สาขา (-1,000)</span>
              <span style="font-size:10.5px; color:#64748b;">สลับแท็บรับที่สาขา + วางชื่อ/เบอร์/มัดจำ/เสื้อ</span>
            </button>
            <div style="height:1px; background:#f1f5f9; margin:3px 4px;"></div>
            <button type="button" class="btn-admeta-action" data-action="open_form" style="width:100%; display:flex; align-items:center; justify-content:space-between; padding:6px 9px; border:none; border-radius:9px; background:transparent; cursor:pointer; text-align:left; font-family:inherit;">
              <span style="font-size:12px; font-weight:700; color:#0f766e;">✏️ เรียง/ตรวจในฟอร์มก่อนวาง</span>
              <span style="font-size:10.5px; color:#64748b;">จัดส่ง/VAT</span>
            </button>
            <button type="button" class="btn-admeta-action" data-action="open_admeta" style="width:100%; display:flex; align-items:center; justify-content:space-between; padding:6px 9px; border:none; border-radius:9px; background:transparent; cursor:pointer; text-align:left; font-family:inherit;">
              <span style="font-size:12px; font-weight:700; color:#0369a1;">↗ เปิดหน้า Admeta</span>
              <span style="font-size:10.5px; color:#64748b;">SpecBuddy v2</span>
            </button>
          </div>
        </div>`
      : '';

    const shippingFormBtnHtml = (typeof onOpenShippingForm === 'function')
      ? `<button id="btn-open-shipping-form" type="button" title="เปิดฟอร์มกรอกข้อมูลจัดส่ง + ใบกำกับภาษี" style="background:#f0fdfa; color:#0f766e; border:1px solid #5eead4; padding:4px 10px; border-radius:18px; font-weight:700; font-size:12px; cursor:pointer; line-height:1.25;">ฟอร์มจัดส่ง/VAT</button>`
      : '';

    contentWrap.innerHTML = `
      <button id="btn-copy-chat-order" type="button" data-fp="${escapeHtml(latestFp)}" data-sb="${escapeHtml(latestOrder?.sbCode || '')}" data-base-label="${escapeHtml(latestBaseLabel)}" data-base-title="${escapeHtml(latestBaseTitle)}" title="${escapeHtml(latestBaseTitle)}" style="background:#00897b; color:#fff; border:none; padding:5px 13px; border-radius:18px; font-weight:700; font-size:12.5px; cursor:pointer; line-height:1.25;">
        ⚡ ${escapeHtml(latestBaseLabel)}
      </button>
      ${dropdownBtnHtml}
      ${copyCustBtnHtml}
      ${shippingFormBtnHtml}
      ${dropdownMenuHtml}
      ${admetaMenuHtml}
      <div id="chat-helper-status" style="display:none; position:absolute; top:calc(100% + 8px); left:50%; transform:translateX(-50%); background:#ffffff; border:1px solid #cbd5e1; border-radius:999px; padding:4px 12px; font-size:12px; font-weight:600; color:#334155; box-shadow:0 4px 12px rgba(15,23,42,0.14); max-width:340px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; z-index:999999;"></div>
    `;

    container.appendChild(contentWrap);
    document.body.appendChild(container);
    makeDraggable(container, posStorageKey);
    attachCollapseToggle(container, contentWrap, collapseStorageKey, false);

    applyCompletedBadgesToDOM(containerId);
    if (!completedMapLoaded) {
      refreshCompletedBadges(containerId);
    }

    const dropdownBtn = container.querySelector('#btn-toggle-orders-menu');
    const dropdownMenu = container.querySelector('#chat-orders-dropdown');
    const admetaMenuBtn = container.querySelector('#btn-admeta-menu-toggle');
    const admetaMenu = container.querySelector('#admeta-actions-dropdown');

    const closeAdmetaMenu = () => {
      if (admetaMenu) admetaMenu.style.display = 'none';
      if (admetaMenuBtn) admetaMenuBtn.innerText = '▾';
    };

    const closeDropdown = () => {
      if (dropdownMenu) dropdownMenu.style.display = 'none';
      if (dropdownBtn) dropdownBtn.innerText = `${parsedOrders.length} ออเดอร์ ▾`;
      closeAdmetaMenu();
    };

    if (dropdownBtn && dropdownMenu) {
      dropdownBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeAdmetaMenu();
        const willOpen = dropdownMenu.style.display === 'none';
        if (willOpen) {
          const rect = container.getBoundingClientRect();
          const openUpward = rect.top > 310;
          dropdownMenu.style.top = openUpward ? 'auto' : 'calc(100% + 8px)';
          dropdownMenu.style.bottom = openUpward ? 'calc(100% + 8px)' : 'auto';
        }
        dropdownMenu.style.display = willOpen ? 'block' : 'none';
        dropdownBtn.innerText = willOpen ? `${parsedOrders.length} ออเดอร์ ▴` : `${parsedOrders.length} ออเดอร์ ▾`;
      };
    }

    if (admetaMenuBtn && admetaMenu) {
      admetaMenuBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (dropdownMenu) dropdownMenu.style.display = 'none';
        if (dropdownBtn) dropdownBtn.innerText = `${parsedOrders.length} ออเดอร์ ▾`;
        const willOpen = admetaMenu.style.display === 'none';
        if (willOpen) {
          const rect = container.getBoundingClientRect();
          const openUpward = rect.top > 310;
          admetaMenu.style.top = openUpward ? 'auto' : 'calc(100% + 8px)';
          admetaMenu.style.bottom = openUpward ? 'calc(100% + 8px)' : 'auto';
        }
        admetaMenu.style.display = willOpen ? 'block' : 'none';
        admetaMenuBtn.innerText = willOpen ? '▴' : '▾';
      };

      admetaMenuBtn.onmouseenter = () => { admetaMenuBtn.style.background = '#e2e8f0'; };
      admetaMenuBtn.onmouseleave = () => { admetaMenuBtn.style.background = 'transparent'; };

      admetaMenu.querySelectorAll('.btn-admeta-action').forEach((itemBtn) => {
        itemBtn.onmouseenter = () => { itemBtn.style.background = '#f1f5f9'; };
        itemBtn.onmouseleave = () => { itemBtn.style.background = 'transparent'; };
        itemBtn.onclick = async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const action = itemBtn.dataset.action || 'all';
          closeDropdown();
          if (typeof onLeaveOrder === 'function') onLeaveOrder(null);
          if (typeof onAdmetaAction === 'function') {
            await onAdmetaAction(action);
          }
        };
      });
    }

    if ((dropdownBtn && dropdownMenu) || (admetaMenuBtn && admetaMenu)) {
      const onDocClick = (ev) => {
        if (!container.isConnected) {
          document.removeEventListener('click', onDocClick);
          return;
        }
        const ordersOpen = dropdownMenu && dropdownMenu.style.display !== 'none';
        const admetaOpen = admetaMenu && admetaMenu.style.display !== 'none';
        if ((ordersOpen || admetaOpen) && !container.contains(ev.target)) {
          closeDropdown();
        }
      };
      const onDocKey = (ev) => {
        if (!container.isConnected) {
          document.removeEventListener('keydown', onDocKey);
          return;
        }
        if (ev.key === 'Escape') closeDropdown();
      };
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onDocKey);
      container.__ihcOutsideCleanup = () => {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onDocKey);
      };
    }

    const singleBtn = container.querySelector('#btn-copy-chat-order') || document.getElementById('btn-copy-chat-order');
    if (singleBtn) {
      singleBtn.onclick = async (e) => {
        e.preventDefault();
        closeDropdown();
        if (typeof onLeaveOrder === 'function') onLeaveOrder(latestItem || null);
        if (parsedOrders.length > 1 && typeof onPickOrder === 'function') {
          await onPickOrder(latestItem, parsedOrders.length - 1);
        } else if (typeof onSingleClick === 'function') {
          await onSingleClick();
        } else {
          await dispatchOrderToForm(latestItem?.data || null, parsedOrders.length > 1);
        }
      };
      if (latestItem) {
        if (typeof onHoverOrder === 'function') {
          singleBtn.onmouseenter = () => onHoverOrder(latestItem);
        }
        if (typeof onLeaveOrder === 'function') {
          singleBtn.onmouseleave = () => onLeaveOrder(latestItem);
        }
      }
    }

    const copyCustBtn = container.querySelector('#btn-copy-customer-info');
    if (copyCustBtn && typeof onCopyCustomer === 'function') {
      copyCustBtn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeDropdown();
        if (typeof onLeaveOrder === 'function') onLeaveOrder(null);
        await onCopyCustomer();
      };
      copyCustBtn.onmouseenter = () => {
        copyCustBtn.style.background = hasAdmetaMenu ? '#e2e8f0' : '#f1f5f9';
        if (typeof onHoverCustomer === 'function') onHoverCustomer();
      };
      copyCustBtn.onmouseleave = () => {
        copyCustBtn.style.background = hasAdmetaMenu ? 'transparent' : '#f8fafc';
        if (typeof onLeaveOrder === 'function') onLeaveOrder(null);
      };
    }

    const shippingFormBtn = container.querySelector('#btn-open-shipping-form');
    if (shippingFormBtn && typeof onOpenShippingForm === 'function') {
      shippingFormBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeDropdown();
        onOpenShippingForm();
      };
      shippingFormBtn.onmouseenter = () => { shippingFormBtn.style.background = '#ccfbf1'; };
      shippingFormBtn.onmouseleave = () => { shippingFormBtn.style.background = '#f0fdfa'; };
    }

    const pickBtns = Array.from(container.querySelectorAll('.btn-pick-chat-order'));
    for (const btn of pickBtns) {
      const idx = parseInt(btn.getAttribute('data-idx'), 10);
      const item = parsedOrders[idx] || null;
      btn.onclick = async (e) => {
        e.preventDefault();
        closeDropdown();
        if (typeof onLeaveOrder === 'function') onLeaveOrder(item);
        if (typeof onPickOrder === 'function') {
          await onPickOrder(item, idx);
        } else {
          await dispatchOrderToForm(item?.data || null, true);
        }
      };
      if (item) {
        btn.onmouseenter = () => {
          btn.style.background = '#f0fdfa';
          if (typeof onHoverOrder === 'function') onHoverOrder(item);
        };
        btn.onmouseleave = () => {
          btn.style.background = 'transparent';
          if (typeof onLeaveOrder === 'function') onLeaveOrder(item);
        };
      }
    }

    return container;
  }

  IHC.uiBar = {
    renderOrderBar,
    removeBar,
    applyAdmetaResultToOrder,
    findDuplicateOrderRecord,
    copyCustomerInfoForAdmeta,
    dispatchOrderToForm,
    updateAutoPasteStatusUI,
    refreshCompletedBadges,
    applyCompletedBadgesToDOM
  };
})();
