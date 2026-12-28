// ==================== One Click Zaapi Floating Bar (v1.0.0) ====================
(function () {
  const IHC = window.IHC_EXT || {};
  const {
    EXT_VERSION = 'v1.0.0',
    STORAGE_KEYS = {},
    normalizeThai = (s) => String(s || ''),
    escapeHtml = (s) => String(s || '')
  } = IHC;

  let activeContainerId = 'ocz-zaapi-helper-box';
  let statusResetTimer = null;

  function setStatusMessage(html, plainTitle = '') {
    const box = document.getElementById(activeContainerId);
    const statusEl = box?.querySelector('#ocz-helper-status') || document.getElementById('ocz-helper-status');
    if (!statusEl) return;
    if (!html) {
      statusEl.innerHTML = '';
      statusEl.title = '';
      statusEl.style.display = 'none';
      return;
    }
    statusEl.innerHTML = normalizeThai(html);
    statusEl.title = normalizeThai(plainTitle || statusEl.textContent || '');
    statusEl.style.display = 'block';
  }

  function scheduleStatusReset(ms = 3500) {
    clearTimeout(statusResetTimer);
    statusResetTimer = setTimeout(() => setStatusMessage('', ''), ms);
  }

  function removeBar(containerId = 'ocz-zaapi-helper-box') {
    const el = document.getElementById(containerId);
    if (el) {
      if (typeof el.__oczDragCleanup === 'function') el.__oczDragCleanup();
      if (typeof el.__oczOutsideCleanup === 'function') el.__oczOutsideCleanup();
      el.remove();
    }
  }

  function makeDraggable(el, storageKey) {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const pos = JSON.parse(saved);
        if (pos && Number.isFinite(pos.left) && Number.isFinite(pos.top)) {
          el.style.left = `${Math.max(8, Math.min(window.innerWidth - 100, pos.left))}px`;
          el.style.top = `${Math.max(8, Math.min(window.innerHeight - 50, pos.top))}px`;
          el.style.transform = 'none';
        }
      }
    } catch (_) {}

    let isPointerDown = false;
    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;
    let suppressNextClick = false;

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      // ไม่ดักลากเมื่อคลิกภายในเมนูลอย dropdown
      if (e.target.closest('#ocz-admeta-actions-dropdown')) return;
      isPointerDown = true;
      isDragging = false;
      const rect = el.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      startLeft = rect.left;
      startTop = rect.top;
    };

    const onMouseMove = (e) => {
      if (!isPointerDown) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!isDragging && Math.hypot(dx, dy) < 5) return;

      if (!isDragging) {
        isDragging = true;
        suppressNextClick = true;
        el.style.transform = 'none';
        el.style.cursor = 'grabbing';
        if (document.body) document.body.style.userSelect = 'none';
      }

      const left = Math.max(8, Math.min(window.innerWidth - el.offsetWidth - 8, startLeft + dx));
      const top = Math.max(8, Math.min(window.innerHeight - el.offsetHeight - 8, startTop + dy));
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    };

    const onMouseUp = () => {
      if (!isPointerDown) return;
      isPointerDown = false;
      if (!isDragging) return;
      isDragging = false;
      el.style.cursor = 'grab';
      if (document.body) document.body.style.userSelect = '';
      try {
        localStorage.setItem(storageKey, JSON.stringify({
          left: parseFloat(el.style.left) || 0,
          top: parseFloat(el.style.top) || 0
        }));
      } catch (_) {}
      setTimeout(() => { suppressNextClick = false; }, 60);
    };

    const onClickCapture = (e) => {
      if (suppressNextClick) {
        e.preventDefault();
        e.stopPropagation();
        suppressNextClick = false;
      }
    };

    el.style.cursor = 'grab';
    el.addEventListener('mousedown', onMouseDown);
    el.addEventListener('click', onClickCapture, true);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    el.__oczDragCleanup = () => {
      el.removeEventListener('mousedown', onMouseDown);
      el.removeEventListener('click', onClickCapture, true);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }

  function attachCollapseToggle(container, contentWrap, storageKey) {
    let collapsed = false;
    try {
      collapsed = localStorage.getItem(storageKey) === '1';
    } catch (_) {}

    const grip = document.createElement('span');
    grip.title = 'ลากเพื่อย้ายตำแหน่งแถบ One Click Zaapi';
    grip.textContent = '⋮⋮';
    grip.style.cssText = `
      color: #6366f1;
      font-size: 13px;
      font-weight: 800;
      letter-spacing: -1.5px;
      padding: 2px 3px 2px 2px;
      cursor: grab;
      user-select: none;
      line-height: 1;
      flex-shrink: 0;
    `;

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.title = 'พับ/ขยายแถบ One Click Zaapi';
    toggleBtn.style.cssText = `
      width: 24px;
      height: 24px;
      border-radius: 50%;
      border: 1px solid #c7d2fe;
      background: #eef2ff;
      color: #4338ca;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      outline: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      padding: 0;
    `;

    const applyState = () => {
      contentWrap.style.display = collapsed ? 'none' : 'flex';
      toggleBtn.textContent = collapsed ? '▾' : '▴';
    };
    applyState();

    toggleBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      collapsed = !collapsed;
      applyState();
      try { localStorage.setItem(storageKey, collapsed ? '1' : '0'); } catch (_) {}
    };

    container.prepend(toggleBtn);
    container.prepend(grip);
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
      const storageKey = STORAGE_KEYS.COPIED_CUSTOMER_FOR_ADMETA || 'oczCopiedCustomerForAdmeta';
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        await chrome.storage.local.set({
          [storageKey]: { ...info, copiedAt: Date.now() }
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
            { type: 'OCZ_PASTE_CUSTOMER_TO_OPEN_ADMETA', customer: info, mode },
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

  function renderZaapiBar({
    containerId = 'ocz-zaapi-helper-box',
    posStorageKey = STORAGE_KEYS.POS_BAR || 'oczZaapiBarPos',
    collapseStorageKey = STORAGE_KEYS.COLLAPSE_BAR || 'oczZaapiBarCollapsed',
    customerEntry = null,
    hasFormDraft = false,
    onCopyCustomer = null,
    onAdmetaAction = null,
    onOpenShippingForm = null,
    onHoverCustomer = null,
    onLeaveCustomer = null
  }) {
    activeContainerId = containerId;
    const hasAnyBtn = typeof onCopyCustomer === 'function' || typeof onOpenShippingForm === 'function';
    if (!hasAnyBtn) {
      removeBar(containerId);
      return null;
    }

    const existingBox = document.getElementById(containerId);
    const custSig = customerEntry?.info
      ? `${customerEntry.info.name || ''}:${customerEntry.info.phone || ''}:${customerEntry.info.postalCode || ''}:${customerEntry.info.vat?.taxId || ''}`
      : '';
    const btnFlags = `${typeof onCopyCustomer === 'function' ? 1 : 0}:${typeof onAdmetaAction === 'function' ? 1 : 0}:${typeof onOpenShippingForm === 'function' ? 1 : 0}:D${hasFormDraft ? 1 : 0}`;
    const signature = `${EXT_VERSION}|B:${btnFlags}|C:${custSig}`;

    if (existingBox && existingBox.dataset.barSig === signature) {
      return existingBox;
    }
    if (existingBox) removeBar(containerId);

    const container = document.createElement('div');
    container.id = containerId;
    container.dataset.barSig = signature;
    container.style.cssText = `
      position: fixed;
      top: 10px;
      left: 72%;
      transform: translateX(-50%);
      z-index: 999998;
      background: rgba(255, 255, 255, 0.98);
      border: 2px solid #4f46e5;
      padding: 5px 10px 5px 8px;
      border-radius: 26px;
      box-shadow: 0 4px 14px rgba(79, 70, 229, 0.18);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      display: flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
      user-select: none;
    `;

    const contentWrap = document.createElement('div');
    contentWrap.style.cssText = 'position: relative; display: flex; align-items: center; gap: 6px; min-width: 0;';

    const copyCustTitle = hasFormDraft
      ? 'วางข้อมูลที่เรียง/ตรวจแล้วจาก "ฟอร์มจัดส่ง/VAT" ลง Admeta ทันที ✓'
      : (customerEntry?.info
        ? normalizeThai(`คลิกเพื่อเรียงข้อมูลและวางลูกค้า (+ VAT ถ้ามี) ลง Admeta ทันที: ${customerEntry.info.name || ''} ${customerEntry.info.phone || ''}`).trim()
        : 'เรียงข้อมูลลูกค้าล่าสุดในแชทแล้วส่งวางหน้า Admeta ที่เปิดอยู่');
    const hasAdmetaMenu = typeof onAdmetaAction === 'function';
    const splitBorderColor = hasFormDraft ? '#4f46e5' : '#c7d2fe';
    const splitBgColor = hasFormDraft ? '#eef2ff' : '#f8fafc';
    const formDotHtml = hasFormDraft
      ? '<span title="ใช้ข้อมูลจากฟอร์มจัดส่ง/VAT" style="display:inline-block; width:6px; height:6px; border-radius:999px; background:#4f46e5; margin-right:5px; vertical-align:middle;"></span>'
      : '';

    const copyCustBtnHtml = (typeof onCopyCustomer === 'function')
      ? `<div class="ocz-admeta-split-wrap" style="display:inline-flex; align-items:stretch; border:1px solid ${splitBorderColor}; border-radius:18px; overflow:hidden; background:${splitBgColor}; opacity:${(customerEntry || hasFormDraft) ? '1' : '0.9'};">
          <button id="ocz-btn-paste-admeta" type="button" title="${escapeHtml(copyCustTitle)}" style="background:transparent; color:#1e1b4b; border:none; outline:none; padding:4px 8px 4px 10px; font-weight:700; font-size:12px; cursor:pointer; line-height:1.25;">${formDotHtml}วางลง Admeta</button>
          ${hasAdmetaMenu ? `<button id="ocz-btn-admeta-menu-toggle" type="button" title="เลือกโหมดวาง Admeta เพิ่มเติม" style="background:transparent; color:#4338ca; border:none; outline:none; border-left:1px solid ${splitBorderColor}; padding:4px 8px; font-weight:700; font-size:11px; cursor:pointer; line-height:1.25;">▾</button>` : ''}
        </div>`
      : '';

    const sourceStatusBadge = hasFormDraft
      ? '<div style="padding:3px 9px 5px; margin-bottom:3px; border-bottom:1px solid #f1f5f9; font-size:10.5px; color:#4f46e5; font-weight:700;">ใช้ข้อมูลจากฟอร์ม ✓</div>'
      : '';

    const admetaMenuHtml = (typeof onCopyCustomer === 'function' && hasAdmetaMenu)
      ? `<div id="ocz-admeta-actions-dropdown" style="display:none; position:absolute; top:calc(100% + 8px); left:50%; transform:translateX(-50%); width:172px; background:#ffffff; border:1px solid #e2e8f0; border-radius:12px; box-shadow:0 10px 24px rgba(15,23,42,0.16); padding:5px; z-index:1000001; text-align:left;">
          ${sourceStatusBadge}
          <div style="display:flex; flex-direction:column; gap:2px;">
            <button type="button" class="ocz-btn-admeta-action" data-action="customer_only" style="width:100%; display:flex; align-items:center; gap:7px; padding:6px 9px; border:none; border-radius:8px; background:transparent; cursor:pointer; text-align:left; font-family:inherit; font-size:12px; font-weight:700; color:#0f172a;">👤 เฉพาะลูกค้า</button>
            <button type="button" class="ocz-btn-admeta-action" data-action="vat_only" style="width:100%; display:flex; align-items:center; gap:7px; padding:6px 9px; border:none; border-radius:8px; background:transparent; cursor:pointer; text-align:left; font-family:inherit; font-size:12px; font-weight:700; color:#0f172a;">🧾 เฉพาะ VAT</button>
            <button type="button" class="ocz-btn-admeta-action" data-action="pick_chat" style="width:100%; display:flex; align-items:center; gap:7px; padding:6px 9px; border:none; border-radius:8px; background:transparent; cursor:pointer; text-align:left; font-family:inherit; font-size:12px; font-weight:700; color:#4f46e5;">🎯 จิ้มเลือกแชท</button>
          </div>
        </div>`
      : '';

    const shippingFormBtnHtml = (typeof onOpenShippingForm === 'function')
      ? `<button id="ocz-btn-open-shipping-form" type="button" title="เปิดฟอร์มเรียงข้อมูลจัดส่ง + ใบกำกับภาษี" style="background:linear-gradient(135deg,#4f46e5 0%,#6366f1 100%); color:#ffffff; border:none; outline:none; padding:5px 11px; border-radius:18px; font-weight:700; font-size:12px; cursor:pointer; line-height:1.25; box-shadow:0 2px 6px rgba(79,70,229,0.28);">ฟอร์มจัดส่ง/VAT</button>`
      : '';

    contentWrap.innerHTML = `
      ${copyCustBtnHtml}
      ${shippingFormBtnHtml}
      <button id="ocz-btn-update-alert" type="button" style="display:none; background:#fffbeb; color:#b45309; border:1px solid #f59e0b; border-radius:18px; padding:4px 9px; font-size:11px; font-weight:700; cursor:pointer; line-height:1.25; white-space:nowrap;"></button>
      ${admetaMenuHtml}
      <div id="ocz-helper-status" style="display:none; position:absolute; top:calc(100% + 8px); left:50%; transform:translateX(-50%); background:#ffffff; border:1px solid #cbd5e1; border-radius:999px; padding:4px 12px; font-size:12px; font-weight:600; color:#334155; box-shadow:0 4px 12px rgba(15,23,42,0.14); max-width:340px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; z-index:999999;"></div>
    `;

    container.appendChild(contentWrap);
    document.body.appendChild(container);
    makeDraggable(container, posStorageKey);
    attachCollapseToggle(container, contentWrap, collapseStorageKey);

    const updateAlertBtn = container.querySelector('#ocz-btn-update-alert');
    const applyUpdatePill = (cache) => {
      if (!updateAlertBtn) return;
      if (cache && cache.hasUpdate && cache.remoteVersion) {
        updateAlertBtn.textContent = `⬆ v${cache.remoteVersion}`;
        updateAlertBtn.title = `มีเวอร์ชันใหม่ v${cache.remoteVersion} (ของเครื่อง ${EXT_VERSION}) — รัน update.bat แล้วกด Reload (↺)`;
        updateAlertBtn.style.display = 'inline-flex';
      } else {
        updateAlertBtn.style.display = 'none';
      }
    };
    if (updateAlertBtn) {
      updateAlertBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const ver = updateAlertBtn.textContent.replace(/^⬆\s*/, '').trim();
        setStatusMessage(
          `<span style="color:#b45309; font-weight:bold;">มีอัปเดตใหม่ ${escapeHtml(ver)} — รัน update.bat แล้วกด Reload (↺)</span>`,
          `มีอัปเดตใหม่ ${ver} — รัน update.bat แล้วกด Reload`
        );
        scheduleStatusReset(6000);
      };
      try {
        if (typeof chrome !== 'undefined' && chrome.storage?.local) {
          chrome.storage.local.get('ocBgUpdateBadgeCache', (d) => applyUpdatePill(d?.ocBgUpdateBadgeCache));
        }
      } catch (_) {}
    }

    const admetaMenuBtn = container.querySelector('#ocz-btn-admeta-menu-toggle');
    const admetaMenu = container.querySelector('#ocz-admeta-actions-dropdown');
    const closeMenu = () => {
      if (admetaMenu) admetaMenu.style.display = 'none';
      if (admetaMenuBtn) admetaMenuBtn.innerText = '▾';
    };

    if (admetaMenuBtn && admetaMenu) {
      admetaMenuBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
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

      admetaMenu.querySelectorAll('.ocz-btn-admeta-action').forEach((itemBtn) => {
        itemBtn.onmouseenter = () => { itemBtn.style.background = '#f1f5f9'; };
        itemBtn.onmouseleave = () => { itemBtn.style.background = 'transparent'; };
        itemBtn.onclick = async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const action = itemBtn.dataset.action || 'all';
          closeMenu();
          if (typeof onLeaveCustomer === 'function') onLeaveCustomer();
          if (typeof onAdmetaAction === 'function') await onAdmetaAction(action);
        };
      });

      const onDocClick = (ev) => {
        if (!container.isConnected) {
          document.removeEventListener('click', onDocClick);
          return;
        }
        if (admetaMenu.style.display !== 'none' && !container.contains(ev.target)) closeMenu();
      };
      const onDocKey = (ev) => {
        if (!container.isConnected) {
          document.removeEventListener('keydown', onDocKey);
          return;
        }
        if (ev.key === 'Escape') closeMenu();
      };
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onDocKey);
      container.__oczOutsideCleanup = () => {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onDocKey);
      };
    }

    const pasteBtn = container.querySelector('#ocz-btn-paste-admeta');
    if (pasteBtn && typeof onCopyCustomer === 'function') {
      pasteBtn.onclick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
        if (typeof onLeaveCustomer === 'function') onLeaveCustomer();
        await onCopyCustomer();
      };
      pasteBtn.onmouseenter = () => {
        pasteBtn.style.background = '#e2e8f0';
        if (typeof onHoverCustomer === 'function') onHoverCustomer();
      };
      pasteBtn.onmouseleave = () => {
        pasteBtn.style.background = 'transparent';
        if (typeof onLeaveCustomer === 'function') onLeaveCustomer();
      };
    }

    const formBtn = container.querySelector('#ocz-btn-open-shipping-form');
    if (formBtn && typeof onOpenShippingForm === 'function') {
      formBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
        onOpenShippingForm();
      };
    }

    return container;
  }

  window.IHC_EXT = window.IHC_EXT || {};
  window.IHC_EXT.uiBar = {
    setStatusMessage,
    scheduleStatusReset,
    removeBar,
    copyCustomerInfoForAdmeta,
    renderZaapiBar
  };
})();
