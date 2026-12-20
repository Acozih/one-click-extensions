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

  function applyCompletedBadgesToDOM(containerId = activeContainerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const buttons = Array.from(container.querySelectorAll('#btn-copy-chat-order, .btn-pick-chat-order'));
    for (const btn of buttons) {
      const fp = btn.getAttribute('data-fp') || '';
      const doneEntry = fp && completedOrdersMap ? completedOrdersMap[fp] : null;
      const baseLabel = btn.getAttribute('data-base-label') || '1Click';
      const meta = btn.getAttribute('data-meta') || '';
      const baseTitle = btn.getAttribute('data-base-title') || '';

      if (doneEntry) {
        btn.dataset.completed = '1';
        btn.style.background = '#455a64';
        btn.style.opacity = '0.88';
        const timeStr = formatDoneTime(doneEntry.doneAt);
        const doneNote = normalizeThai(timeStr ? `ทำแล้วเมื่อ ${timeStr} (กดซ้ำได้)` : 'ทำแล้ว (กดซ้ำได้)');
        btn.title = baseTitle ? `${baseTitle} — ${doneNote}` : doneNote;
        btn.innerHTML = meta
          ? `✓ ${escapeHtml(baseLabel)} <span style="opacity:0.88; font-size:11px;">${escapeHtml(meta)}</span>`
          : `✓ ${escapeHtml(baseLabel)}`;
      } else {
        btn.dataset.completed = '0';
        btn.style.background = '#00897b';
        btn.style.opacity = '1';
        btn.title = baseTitle;
        btn.innerHTML = meta
          ? `⚡ ${escapeHtml(baseLabel)} <span style="opacity:0.88; font-size:11px;">${escapeHtml(meta)}</span>`
          : `⚡ ${escapeHtml(baseLabel)}`;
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
  }

  function scheduleStatusReset(delayMs = 4000, isMulti = false) {
    if (activeStatusResetTimer) clearTimeout(activeStatusResetTimer);
    activeStatusResetTimer = setTimeout(() => {
      const el = document.getElementById('chat-helper-status');
      if (!el) return;
      const multiNow = isMulti || document.querySelectorAll('.btn-pick-chat-order').length > 0;
      const msg = multiNow ? 'กดเลือกเพื่อ 1Click' : 'พร้อมใช้งาน';
      el.innerText = msg;
      el.title = msg;
    }, delayMs);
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

      const fingerprint = orderData.fingerprint ||
        (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(orderData) : '');
      const orderToSave = { ...orderData, fingerprint };

      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const tag = orderToSave.isDiyBuild
        ? `DIY ${orderToSave.diyComponents?.length || 0} ชิ้น`
        : (orderToSave.isSeparateItem
            ? `แยกชิ้น ${orderToSave.separateItems?.length || 1} รายการ`
            : (orderToSave.setCode || orderToSave.productName || ''));
      const shirtTag = orderToSave.shirtItem ? ` +${orderToSave.shirtItem}` : '';
      const upgTag = orderToSave.upgrades?.length ? ` +อัพเกรด ${orderToSave.upgrades.length}` : '';
      const addonTag = orderToSave.addonItems?.length ? ` +ซื้อเพิ่ม ${orderToSave.addonItems.length}` : '';
      const vatTag = orderToSave.vat?.hasVat ? ' +VAT' : '';
      const channelPrefix = orderToSave.channel ? `[${orderToSave.channel}] ` : '';
      const customerLabel = orderToSave.firstName || orderToSave.contactName || '';
      const detailParts = `${tag}${shirtTag}${upgTag}${addonTag}${vatTag}`.trim();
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
      if (typeof existingBox.__ihcDragCleanup === 'function') existingBox.__ihcDragCleanup();
      existingBox.remove();
    }
  }

  function renderOrderBar({
    containerId = 'chat-order-helper-box',
    posStorageKey = STORAGE_KEYS.POS_CHAT_COPY,
    collapseStorageKey = STORAGE_KEYS.COLLAPSE_CHAT_COPY,
    parsedOrders = [],
    onSingleClick = null,
    onPickOrder = null,
    onHoverOrder = null,
    onLeaveOrder = null
  }) {
    activeContainerId = containerId;
    const existingBox = document.getElementById(containerId);

    const signature = `${EXT_VERSION}|` + parsedOrders
      .map(o => `${o.index}:${o.data.firstName || o.data.contactName}:${o.data.totalAmount}:${o.data.fingerprint || ''}`)
      .join('|');

    if (existingBox && existingBox.dataset.ordersSig === signature) {
      if (!completedMapLoaded) {
        refreshCompletedBadges(containerId);
      }
      return existingBox;
    }

    if (existingBox) {
      if (typeof existingBox.__ihcDragCleanup === 'function') existingBox.__ihcDragCleanup();
      existingBox.remove();
    }

    const container = document.createElement('div');
    container.id = containerId;
    container.dataset.ordersSig = signature;
    container.style.cssText = `
      position: fixed;
      top: 10px;
      left: 48%;
      transform: translateX(-50%);
      z-index: 999999;
      background: rgba(255, 255, 255, 0.96);
      border: 2px solid #00897b;
      padding: 5px 12px;
      border-radius: 26px;
      box-shadow: 0 3px 12px rgba(0,0,0,0.18);
      font-family: sans-serif;
      font-size: 13px;
      display: flex;
      align-items: center;
      gap: 8px;
      white-space: nowrap;
      max-width: min(92vw, 780px);
    `;

    const contentWrap = document.createElement('div');
    contentWrap.style.cssText = 'display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0;';

    const statusStyle = 'color: #555; font-size: 12px; font-weight: 500; max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;';

    if (parsedOrders.length <= 1) {
      const singleItem = parsedOrders[0] || null;
      const singleOrder = singleItem?.data || null;
      const singleFp = singleOrder
        ? (singleOrder.fingerprint || (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(singleOrder) : ''))
        : '';
      const singleBaseLabel = singleOrder && singleOrder.totalAmount
        ? `1Click ฿${singleOrder.totalAmount}`
        : '1Click';
      const singleBaseTitle = singleOrder
        ? normalizeThai(`${singleOrder.firstName || singleOrder.contactName || ''}${singleOrder.totalAmount ? ` ฿${singleOrder.totalAmount}` : ''}`).trim()
        : '';

      contentWrap.innerHTML = `
        <span style="color:#00695c; font-weight:bold; font-size:11px;">(${escapeHtml(EXT_VERSION)})</span>
        <button id="btn-copy-chat-order" data-fp="${escapeHtml(singleFp)}" data-base-label="${escapeHtml(singleBaseLabel)}" data-base-title="${escapeHtml(singleBaseTitle)}" title="${escapeHtml(singleBaseTitle)}" style="background:#00897b; color:#fff; border:none; padding:5px 14px; border-radius:18px; font-weight:bold; font-size:13px; cursor:pointer; line-height:1.25;">
          ⚡ ${escapeHtml(singleBaseLabel)}
        </button>
        <div id="chat-helper-status" title="พร้อมใช้งาน" style="${statusStyle}">
          พร้อมใช้งาน
        </div>
      `;
    } else {
      const indexedOrders = parsedOrders.map((item, origIdx) => ({ ...item, origIdx }));
      const visibleOrders = indexedOrders.length > 3 ? indexedOrders.slice(-3) : indexedOrders;
      const hiddenOrders = indexedOrders.length > 3 ? indexedOrders.slice(0, -3) : [];

      const renderOrderBtnHtml = (item) => {
        const fp = item.data.fingerprint || (typeof buildOrderFingerprint === 'function' ? buildOrderFingerprint(item.data) : '');
        const priceTxt = item.data.totalAmount ? `฿${item.data.totalAmount}` : '';
        const baseLabel = priceTxt ? `1Click ${priceTxt}` : `1Click #${item.index}`;
        const metaTxt = priceTxt ? `(#${item.index})` : '';
        const fullTitle = normalizeThai(`#${item.index} ${item.data.firstName || item.data.contactName || ''}${priceTxt ? ` ${priceTxt}` : ''}`).trim();
        return `
          <button class="btn-pick-chat-order" data-idx="${item.origIdx}" data-fp="${escapeHtml(fp)}" data-base-label="${escapeHtml(baseLabel)}" data-meta="${escapeHtml(metaTxt)}" data-base-title="${escapeHtml(fullTitle)}" title="${escapeHtml(fullTitle)}" style="background:#00897b; color:#fff; border:none; padding:4px 10px; border-radius:14px; font-weight:bold; font-size:12px; cursor:pointer; line-height:1.25;">
            ⚡ ${escapeHtml(baseLabel)}${metaTxt ? ` <span style="opacity:0.88; font-size:11px;">${escapeHtml(metaTxt)}</span>` : ''}
          </button>
        `;
      };

      const visibleBtnsHtml = visibleOrders.map(renderOrderBtnHtml).join('');
      const hiddenBtnsHtml = hiddenOrders.map(renderOrderBtnHtml).join('');
      const toggleHiddenBtnHtml = hiddenOrders.length > 0
        ? `<button id="btn-toggle-hidden-orders" type="button" style="background:#e0f2f1; color:#00695c; border:1px solid #00897b; padding:4px 9px; border-radius:14px; font-weight:bold; font-size:11px; cursor:pointer;">ดูเพิ่ม (+${hiddenOrders.length}) ▾</button>`
        : '';
      const hiddenPanelHtml = hiddenOrders.length > 0
        ? `<div id="chat-hidden-orders-panel" style="display:none; width:100%; align-items:center; gap:6px; flex-wrap:wrap; padding-top:5px; margin-top:2px; border-top:1px dashed #b2dfdb;">
             <span style="color:#666; font-size:11px; font-weight:bold;">ออเดอร์ก่อนหน้า:</span>
             ${hiddenBtnsHtml}
           </div>`
        : '';

      contentWrap.innerHTML = `
        <span style="color:#00695c; font-weight:bold; font-size:11px;">(${escapeHtml(EXT_VERSION)}) ${parsedOrders.length} ออเดอร์:</span>
        ${visibleBtnsHtml}
        ${toggleHiddenBtnHtml}
        <div id="chat-helper-status" title="กดเลือกเพื่อ 1Click" style="${statusStyle}">
          กดเลือกเพื่อ 1Click
        </div>
        ${hiddenPanelHtml}
      `;
    }

    container.appendChild(contentWrap);
    document.body.appendChild(container);
    makeDraggable(container, posStorageKey);
    attachCollapseToggle(container, contentWrap, collapseStorageKey, false);

    applyCompletedBadgesToDOM(containerId);
    if (!completedMapLoaded) {
      refreshCompletedBadges(containerId);
    }

    const toggleHiddenBtn = container.querySelector('#btn-toggle-hidden-orders');
    const hiddenOrdersPanel = container.querySelector('#chat-hidden-orders-panel');
    if (toggleHiddenBtn && hiddenOrdersPanel) {
      const hiddenCount = Math.max(0, parsedOrders.length - 3);
      toggleHiddenBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isHidden = hiddenOrdersPanel.style.display === 'none';
        hiddenOrdersPanel.style.display = isHidden ? 'flex' : 'none';
        toggleHiddenBtn.innerText = isHidden ? 'ซ่อน ▴' : `ดูเพิ่ม (+${hiddenCount}) ▾`;
        container.style.borderRadius = isHidden ? '16px' : '26px';
      };
    }

    const singleBtn = document.getElementById('btn-copy-chat-order');
    if (singleBtn) {
      singleBtn.onclick = async (e) => {
        e.preventDefault();
        if (typeof onLeaveOrder === 'function') onLeaveOrder(parsedOrders[0] || null);
        if (typeof onSingleClick === 'function') {
          await onSingleClick();
        } else {
          await dispatchOrderToForm(parsedOrders[0]?.data || null, false);
        }
      };
      if (parsedOrders[0]) {
        if (typeof onHoverOrder === 'function') {
          singleBtn.onmouseenter = () => onHoverOrder(parsedOrders[0]);
        }
        if (typeof onLeaveOrder === 'function') {
          singleBtn.onmouseleave = () => onLeaveOrder(parsedOrders[0]);
        }
      }
    }

    const pickBtns = Array.from(container.querySelectorAll('.btn-pick-chat-order'));
    for (const btn of pickBtns) {
      const idx = parseInt(btn.getAttribute('data-idx'), 10);
      const item = parsedOrders[idx] || null;
      btn.onclick = async (e) => {
        e.preventDefault();
        if (typeof onLeaveOrder === 'function') onLeaveOrder(item);
        if (typeof onPickOrder === 'function') {
          await onPickOrder(item, idx);
        } else {
          await dispatchOrderToForm(item?.data || null, true);
        }
      };
      if (item) {
        if (typeof onHoverOrder === 'function') {
          btn.onmouseenter = () => onHoverOrder(item);
        }
        if (typeof onLeaveOrder === 'function') {
          btn.onmouseleave = () => onLeaveOrder(item);
        }
      }
    }

    return container;
  }

  IHC.uiBar = {
    renderOrderBar,
    removeBar,
    dispatchOrderToForm,
    updateAutoPasteStatusUI,
    refreshCompletedBadges,
    applyCompletedBadgesToDOM
  };
})();
