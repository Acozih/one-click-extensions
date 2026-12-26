// ==================== Shared Seller Floating Pill UI, Preview & 2-Way Feedback ====================
(function (global) {
  'use strict';

  const OC = (global.OneClickOrder = global.OneClickOrder || {});

  const CONFIRM_WINDOW_MS = 6000;
  const IU_HINT_TIMEOUT_MS = 4500;
  const IU_JOB_TTL_MS = 60000;
  const IU_WORKING_TIMEOUT_MS = 55000;

  let sharedAudioCtx = null;
  let cachedSoundEnabled = true;

  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.get('ocSettings').then((data) => {
        if (data?.ocSettings && typeof data.ocSettings.soundEnabled === 'boolean') {
          cachedSoundEnabled = data.ocSettings.soundEnabled;
        }
      }).catch(() => {});
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        const s = changes.ocSettings?.newValue;
        if (s && typeof s.soundEnabled === 'boolean') {
          cachedSoundEnabled = s.soundEnabled;
        }
      });
    }
  } catch (_) {}

  function unlockNotificationAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
      if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }
    } catch (_) {}
  }

  function playNotificationSound(kind = 'done') {
    if (!cachedSoundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!sharedAudioCtx) sharedAudioCtx = new Ctx();
      if (sharedAudioCtx.state === 'suspended') {
        sharedAudioCtx.resume().catch(() => {});
      }
      const ctx = sharedAudioCtx;
      const now = ctx.currentTime;

      const scheduleTone = (freq, startOffset, duration, type = 'sine', peakGain = 0.14) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };

      if (kind === 'done') {
        // เสียง "ติ๊ง-ต่อง" เบาๆ ใสๆ ตอนเสร็จสมบูรณ์
        scheduleTone(1046.5, 0, 0.14, 'sine', 0.13);
        scheduleTone(1318.5, 0.11, 0.22, 'sine', 0.14);
      } else if (kind === 'warning') {
        // เสียงเตือนสั้น 2 จังหวะเมื่อมีรายการต้องเช็กเอง
        scheduleTone(880, 0, 0.14, 'triangle', 0.14);
        scheduleTone(698.5, 0.16, 0.20, 'triangle', 0.14);
      } else {
        // เสียงเตือนทุ้มเมื่อเกิดข้อผิดพลาด
        scheduleTone(392, 0, 0.16, 'triangle', 0.15);
        scheduleTone(293.7, 0.18, 0.24, 'triangle', 0.15);
      }
    } catch (_) {}
  }

  function attachCollapseToggle(container, contentEl, storageKey, defaultCollapsed = false) {
    const DRAG_THRESHOLD = 8;
    const VIEWPORT_MARGIN = 8;
    const DEFAULT_TOP = 76;
    const DEFAULT_RIGHT = 20;

    let isCollapsed = defaultCollapsed;
    let customPos = null;

    try {
      const savedCollapsed = localStorage.getItem(storageKey);
      if (savedCollapsed !== null) isCollapsed = savedCollapsed === '1';

      const savedPos = localStorage.getItem(`${storageKey}_pos`);
      if (savedPos) {
        const parsed = JSON.parse(savedPos);
        if (Number.isFinite(parsed?.left) && Number.isFinite(parsed?.top)) {
          customPos = { left: parsed.left, top: parsed.top };
        }
      }
    } catch (_) {}

    const abortCtrl = new AbortController();
    const { signal } = abortCtrl;

    container.dataset.oneClickHelper = '1';
    container.style.zIndex = '2147483647';
    container.style.boxSizing = 'border-box';
    container.style.userSelect = 'none';
    container.style.touchAction = 'none';
    container.style.transition = 'opacity 0.15s ease';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.title = 'คลิกพับเก็บ/เปิดปุ่ม | ลากเพื่อย้ายตำแหน่ง (Alt+Shift+R รีเซ็ตตำแหน่ง)';
    toggleBtn.setAttribute('aria-label', 'พับเก็บหรือเปิดแถบเครื่องมือ');
    toggleBtn.style.cssText = `
      background: #f1f3f4;
      color: #333;
      border: 1px solid #d0d7de;
      width: 28px;
      height: 28px;
      min-width: 28px;
      min-height: 28px;
      border-radius: 50%;
      font-weight: bold;
      font-size: 13px;
      line-height: 1;
      cursor: grab;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      margin: 0;
      box-sizing: border-box;
      flex-shrink: 0;
    `;

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.innerText = '↺';
    resetBtn.title = 'รีเซ็ตตำแหน่งกลับค่าเริ่มต้น (Alt+Shift+R)';
    resetBtn.setAttribute('aria-label', 'รีเซ็ตตำแหน่งกล่องปุ่มลอย');
    resetBtn.style.cssText = `
      background: #ffffff;
      color: #555;
      border: 1px solid #d0d7de;
      width: 24px;
      height: 24px;
      min-width: 24px;
      min-height: 24px;
      border-radius: 50%;
      font-weight: bold;
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 0;
      margin: 0;
      box-sizing: border-box;
      flex-shrink: 0;
    `;

    function updateResetButtonVisibility() {
      resetBtn.style.display = (!isCollapsed && customPos !== null) ? 'inline-flex' : 'none';
    }

    function clampPosition(left, top) {
      const rect = container.getBoundingClientRect();
      const width = rect.width || container.offsetWidth || 40;
      const height = rect.height || container.offsetHeight || 40;
      const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
      const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
      return {
        left: Math.min(Math.max(VIEWPORT_MARGIN, left), maxLeft),
        top: Math.min(Math.max(VIEWPORT_MARGIN, top), maxTop)
      };
    }

    function applyPosition() {
      if (customPos) {
        const clamped = clampPosition(customPos.left, customPos.top);
        container.style.right = 'auto';
        container.style.bottom = 'auto';
        container.style.left = `${clamped.left}px`;
        container.style.top = `${clamped.top}px`;
        container.style.transform = 'none';
      } else {
        container.style.left = 'auto';
        container.style.bottom = 'auto';
        container.style.right = `${DEFAULT_RIGHT}px`;
        container.style.top = `${DEFAULT_TOP}px`;
        container.style.transform = 'none';
      }
      updateResetButtonVisibility();
    }

    function applyState() {
      if (isCollapsed) {
        contentEl.style.display = 'none';
        toggleBtn.innerText = '▾';
        container.style.padding = '4px';
        container.style.gap = '0px';
        container.style.borderRadius = '999px';
        container.style.opacity = '0.94';
        container.style.cursor = 'pointer';
      } else {
        contentEl.style.display = 'flex';
        toggleBtn.innerText = '▴';
        container.style.padding = '8px 14px';
        container.style.gap = '10px';
        container.style.borderRadius = '30px';
        container.style.opacity = '1';
        container.style.cursor = 'default';
      }

      updateResetButtonVisibility();
      applyPosition();

      try {
        localStorage.setItem(storageKey, isCollapsed ? '1' : '0');
      } catch (_) {}
    }

    function resetPosition() {
      customPos = null;
      try {
        localStorage.removeItem(`${storageKey}_pos`);
      } catch (_) {}
      applyPosition();
    }

    let activePointerId = null;
    let dragging = false;
    let dragged = false;
    let suppressClickUntil = 0;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startTop = 0;

    function finishDrag(savePosition) {
      if (!dragging) return;
      const pointerId = activePointerId;
      const didDrag = dragged;

      dragging = false;
      activePointerId = null;
      dragged = false;
      toggleBtn.style.cursor = 'grab';
      container.style.cursor = isCollapsed ? 'pointer' : 'default';

      if (pointerId !== null) {
        try {
          if (container.hasPointerCapture && container.hasPointerCapture(pointerId)) {
            container.releasePointerCapture(pointerId);
          }
        } catch (_) {}
      }

      if (didDrag) {
        suppressClickUntil = Date.now() + 120;
        if (savePosition && customPos) {
          try {
            localStorage.setItem(`${storageKey}_pos`, JSON.stringify(customPos));
          } catch (_) {}
        }
        updateResetButtonVisibility();
      }
    }

    container.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const targetEl = e.target instanceof Element ? e.target : e.target?.parentElement;
      const hitButton = targetEl ? targetEl.closest('button') : null;
      if (hitButton && hitButton !== toggleBtn) return;

      e.stopPropagation();
      const rect = container.getBoundingClientRect();
      activePointerId = e.pointerId;
      dragging = true;
      dragged = false;
      startX = e.clientX;
      startY = e.clientY;
      startLeft = rect.left;
      startTop = rect.top;
      toggleBtn.style.cursor = 'grabbing';
      if (isCollapsed) container.style.cursor = 'grabbing';
    }, { signal });

    window.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== activePointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!dragged && Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
        dragged = true;
        try {
          if (container.setPointerCapture) {
            container.setPointerCapture(e.pointerId);
          }
        } catch (_) {}
        container.style.right = 'auto';
        container.style.bottom = 'auto';
        container.style.left = `${startLeft}px`;
        container.style.top = `${startTop}px`;
        container.style.transform = 'none';
      }

      if (dragged) {
        const clamped = clampPosition(startLeft + dx, startTop + dy);
        customPos = { left: clamped.left, top: clamped.top };
        container.style.left = `${clamped.left}px`;
        container.style.top = `${clamped.top}px`;
      }
    }, { signal });

    window.addEventListener('pointerup', (e) => {
      if (!dragging || e.pointerId !== activePointerId) return;
      finishDrag(true);
    }, { signal });

    window.addEventListener('pointercancel', (e) => {
      if (!dragging || e.pointerId !== activePointerId) return;
      finishDrag(true);
    }, { signal });

    container.addEventListener('lostpointercapture', () => {
      if (dragging && dragged) finishDrag(true);
    }, { signal });

    window.addEventListener('blur', () => {
      if (dragging) finishDrag(true);
    }, { signal });

    container.addEventListener('dragstart', (e) => {
      e.preventDefault();
    }, { signal });

    container.addEventListener('click', (e) => {
      if (Date.now() < suppressClickUntil) {
        suppressClickUntil = 0;
        e.preventDefault();
        e.stopPropagation();
      }
    }, { capture: true, signal });

    function handleToggleClick(e) {
      e.preventDefault();
      e.stopPropagation();
      if (Date.now() < suppressClickUntil) {
        suppressClickUntil = 0;
        return;
      }
      isCollapsed = !isCollapsed;
      applyState();
    }

    toggleBtn.addEventListener('click', handleToggleClick, { signal });

    container.addEventListener('click', (e) => {
      if (!isCollapsed) return;
      const targetEl = e.target instanceof Element ? e.target : e.target?.parentElement;
      if (targetEl && targetEl.closest('button') === toggleBtn) return;
      handleToggleClick(e);
    }, { signal });

    resetBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      resetPosition();
    }, { signal });

    window.addEventListener('resize', () => {
      if (!container.isConnected) return;
      if (customPos) applyPosition();
    }, { signal });

    window.addEventListener('keydown', (e) => {
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyR') {
        if (!container.isConnected) return;
        e.preventDefault();
        resetPosition();
      }
    }, { signal });

    container._cleanupCollapseToggle = () => {
      finishDrag(false);
      abortCtrl.abort();
    };

    container.insertBefore(resetBtn, container.firstChild);
    container.insertBefore(toggleBtn, container.firstChild);
    applyState();

    return {
      isCollapsed: () => isCollapsed,
      expand() {
        isCollapsed = false;
        applyState();
      },
      resetPosition,
      destroy() {
        if (typeof container._cleanupCollapseToggle === 'function') {
          container._cleanupCollapseToggle();
        }
      }
    };
  }

  function renderPreviewContent(extracted, channel) {
    const esc = OC.escapeHtml;
    const orderId = extracted.orderId || '';
    const buyerId = extracted.buyerId || '';
    const setName = extracted.setName || '';
    const extraComsetCodes = Array.isArray(extracted.extraComsetCodes)
      ? extracted.extraComsetCodes.filter(Boolean)
      : [];
    const income = extracted.income || '';
    const sbCode = extracted.sbCode || '';
    const quantity = Number(extracted.quantity) || 1;
    const tax = OC.hasValidTaxInvoice(extracted.taxInvoice) ? extracted.taxInvoice : null;

    const row = (label, val, warn = false) => `
      <div style="display:flex; justify-content:space-between; gap:12px; padding:2px 0; font-size:12px; line-height:1.4;">
        <span style="color:#666; flex-shrink:0;">${esc(label)}</span>
        <span style="color:${warn ? '#d32f2f' : '#111'}; font-weight:${warn ? '700' : '600'}; text-align:right; word-break:break-word;">${esc(val)}</span>
      </div>
    `;

    let html = `
      <div style="font-weight:700; font-size:12px; color:#222; margin-bottom:6px; padding-bottom:5px; border-bottom:1px solid #eee; display:flex; justify-content:space-between; align-items:center;">
        <span>ตัวอย่างข้อมูล (${esc(channel)})</span>
        <span style="font-size:11px; color:${tax ? '#00897b' : '#888'}; font-weight:600;">${tax ? 'มีใบกำกับภาษี' : 'ไม่มี VAT'}</span>
      </div>
    `;

    html += row('เลขออเดอร์', orderId || 'ไม่พบ!', !orderId);
    html += row('ชื่อผู้ซื้อ', buyerId || '-', !buyerId);
    html += row('รหัสเซตคอม', setName || 'ไม่พบ (สินค้าแยกชิ้น?)', !setName);
    if (extraComsetCodes.length > 0) {
      html += row('เซตคอมเพิ่มเติม', `${extraComsetCodes.join(', ')} (พบหลายรุ่น โปรดตรวจสอบ)`, true);
    }
    if (quantity > 1) {
      html += row('จำนวนชุด', `${quantity} ชุด (โปรดตรวจสอบ)`, true);
    }
    html += row('ยอดเงิน', income ? `฿${income}` : 'ไม่พบ!', !income);
    if (sbCode) {
      html += row('สเปค Admeta', `${sbCode} (จะดึงอัปเกรดอัตโนมัติ)`);
    }

    if (tax) {
      const taxName = tax.isCompany
        ? (tax.companyName || tax.fullName)
        : [tax.firstName, tax.lastName].filter(Boolean).join(' ') || tax.fullName;
      const addrSummary = [tax.subdistrict, tax.district, tax.province, tax.zipcode].filter(Boolean).join(' ');
      const branchLabel = tax.isCompany
        ? (tax.branchCode ? `${tax.branchType || 'สาขา'} (${tax.branchCode})` : (tax.branchType || 'สำนักงานใหญ่'))
        : '';
      html += `
        <div style="margin-top:6px; padding-top:6px; border-top:1px dashed #ddd;">
          <div style="font-size:11px; font-weight:700; color:#00897b; margin-bottom:3px;">
            ใบกำกับภาษี (${tax.isCompany ? 'นิติบุคคล' : 'บุคคลธรรมดา'})
          </div>
          ${row(tax.isCompany ? 'ชื่อบริษัท' : 'ชื่อ', taxName || '-')}
          ${branchLabel ? row('ประเภทสาขา', branchLabel) : ''}
          ${row('เลขผู้เสียภาษี', tax.taxId || '-')}
          ${tax.phone ? row('เบอร์โทร', tax.phone) : ''}
          ${row('ที่อยู่', tax.street || tax.rawAddress || 'ไม่พบ!', !(tax.street || tax.rawAddress))}
          ${row('พื้นที่/รหัสฯ', addrSummary || '-')}
          ${tax.email ? row('อีเมล', tax.email) : ''}
        </div>
      `;
    }

    html += `
      <div style="margin-top:6px; padding-top:5px; border-top:1px solid #f0f0f0; font-size:11px; color:#888; text-align:center;">
        คีย์ลัด: Alt+Shift+C ส่งข้อมูล | Alt+Shift+R รีเซ็ตตำแหน่ง
      </div>
    `;

    return html;
  }

  async function isRecentlySentOrder(orderId) {
    if (typeof OC.isRecentlySentOrder === 'function') {
      return OC.isRecentlySentOrder(orderId);
    }
    return false;
  }

  async function recordSentOrder(orderId, channel) {
    if (typeof OC.recordSentOrder === 'function') {
      return OC.recordSentOrder(orderId, channel);
    }
  }

  function createSellerHelperBox({ boxId, buttonId, statusId, storageKey, channel, accentColor, extractOrder, beforeSend = null }) {
    const existing = document.getElementById(boxId);
    if (existing) return existing;

    const container = document.createElement('div');
    container.id = boxId;
    container.style.cssText = `
      position: fixed;
      top: 76px;
      right: 20px;
      z-index: 2147483647;
      background: #ffffff;
      border: 2px solid ${accentColor};
      padding: 8px 14px;
      border-radius: 30px;
      box-shadow: 0 4px 16px rgba(0,0,0,0.2);
      font-family: sans-serif;
      font-size: 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      white-space: nowrap;
    `;

    const contentWrap = document.createElement('div');
    contentWrap.style.cssText = `
      display: flex;
      align-items: center;
      gap: 12px;
    `;
    contentWrap.innerHTML = `
      <button id="${buttonId}" type="button" style="background:${accentColor}; color:#fff; border:none; padding:8px 20px; border-radius:20px; font-weight:bold; font-size:14px; cursor:pointer; line-height:1.2;">
        ⚡ Copy &amp; Paste
      </button>
      <div id="${statusId}" style="color: #555; font-size: 13px; font-weight: 500;">
        พร้อมใช้งาน
      </div>
    `;

    container.appendChild(contentWrap);
    document.body.appendChild(container);

    // Popover แสดง Preview ข้อมูลเมื่อชี้เมาส์ที่ปุ่ม
    const previewEl = document.createElement('div');
    previewEl.dataset.oneClickHelper = '1';
    previewEl.style.cssText = `
      position: fixed;
      z-index: 2147483647;
      display: none;
      width: 310px;
      max-width: calc(100vw - 24px);
      background: #ffffff;
      border: 1px solid #d0d7de;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.18);
      padding: 10px 12px;
      font-family: sans-serif;
      white-space: normal;
      pointer-events: none;
    `;
    document.body.appendChild(previewEl);

    const toggleCtrl = attachCollapseToggle(container, contentWrap, storageKey, false);
    const copyBtn = document.getElementById(buttonId);
    const statusEl = document.getElementById(statusId);

    const abortCtrl = new AbortController();
    const { signal } = abortCtrl;

    let activeJobId = null;
    let activeJobState = 'idle'; // 'idle' | 'pending' | 'working'
    let hintTimeoutId = null;
    let jobExpireTimeoutId = null;
    let workingTimeoutId = null;
    let statusResetTimer = null;
    let confirmOverrideKey = null;
    let confirmOverrideUntil = 0;
    let isTriggering = false;

    function clearJobTimers() {
      if (hintTimeoutId) {
        clearTimeout(hintTimeoutId);
        hintTimeoutId = null;
      }
      if (jobExpireTimeoutId) {
        clearTimeout(jobExpireTimeoutId);
        jobExpireTimeoutId = null;
      }
      if (workingTimeoutId) {
        clearTimeout(workingTimeoutId);
        workingTimeoutId = null;
      }
    }

    function scheduleStatusReset(ms = 4500) {
      if (statusResetTimer) clearTimeout(statusResetTimer);
      statusResetTimer = setTimeout(() => {
        if (statusEl.isConnected && copyBtn.dataset.busy !== '1') {
          statusEl.innerText = 'พร้อมใช้งาน';
        }
      }, ms);
    }

    function updateDynamicButtonBadge() {
      if (!container.isConnected) {
        OC.removeHelperBox(container);
        return;
      }
      if (document.visibilityState === 'hidden' || toggleCtrl.isCollapsed() || copyBtn.dataset.busy === '1') {
        return;
      }
      try {
        const snap = extractOrder();
        const hasVat = OC.hasValidTaxInvoice(snap.taxInvoice);
        const hasSb = Boolean(snap.sbCode);
        const qty = Number(snap.quantity) || 1;
        const tags = [];
        if (hasVat) tags.push('+VAT');
        if (hasSb) tags.push('+SB');
        if (qty > 1) tags.push(`x${qty}`);
        const suffix = tags.length > 0 ? ` (${tags.join(' ')})` : '';
        const nextText = `⚡ Copy & Paste${suffix}`;
        if (copyBtn.innerText !== nextText) {
          copyBtn.innerText = nextText;
        }
      } catch (_) {}
    }

    function positionPreview() {
      const rect = container.getBoundingClientRect();
      const margin = 12;
      const previewWidth = previewEl.offsetWidth || 310;
      const previewHeight = previewEl.offsetHeight || 240;
      const maxLeft = Math.max(margin, window.innerWidth - previewWidth - margin);
      const left = Math.min(Math.max(margin, rect.right - previewWidth), maxLeft);
      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const spaceAbove = rect.top - margin;

      previewEl.style.left = `${left}px`;
      previewEl.style.bottom = 'auto';

      let top;
      if (spaceBelow >= previewHeight + 8 || spaceBelow >= spaceAbove) {
        top = Math.min(rect.bottom + 8, Math.max(margin, window.innerHeight - previewHeight - margin));
      } else {
        top = Math.max(margin, rect.top - previewHeight - 8);
      }
      previewEl.style.top = `${top}px`;
    }

    function showPreview() {
      if (toggleCtrl.isCollapsed()) return;
      try {
        const snap = extractOrder();
        previewEl.innerHTML = renderPreviewContent(snap, channel);
        previewEl.style.display = 'block';
        positionPreview();
      } catch (_) {}
    }

    function hidePreview() {
      previewEl.style.display = 'none';
    }

    copyBtn.addEventListener('mouseenter', showPreview, { signal });
    copyBtn.addEventListener('mouseleave', hidePreview, { signal });
    copyBtn.addEventListener('pointerdown', hidePreview, { signal });

    // รับผลตอบกลับแบบ 2 ทางจากฝั่ง IU System
    const onStorageChanged = (changes, areaName) => {
      if (areaName !== 'local' || !activeJobId) return;
      const result = changes.autoPasteResult?.newValue;
      if (!result || result.jobId !== activeJobId) return;

      clearJobTimers();

      if (result.status === 'working') {
        const currentJobId = activeJobId;
        activeJobState = 'working';
        statusEl.innerHTML = `<span style="color:#0277bd; font-weight:bold;">⏳ IU กำลังกรอกฟอร์ม...</span>`;
        workingTimeoutId = setTimeout(() => {
          if (activeJobId === currentJobId && activeJobState === 'working' && statusEl.isConnected) {
            activeJobId = null;
            activeJobState = 'idle';
            statusEl.innerHTML = `<span style="color:#e65100; font-weight:bold;">⚠️ IU ใช้เวลานานผิดปกติ กรุณาตรวจสอบแท็บ IU</span>`;
            scheduleStatusReset(6000);
          }
        }, IU_WORKING_TIMEOUT_MS);
        return;
      }

      activeJobId = null;
      activeJobState = 'idle';
      if (result.status === 'done') {
        if (result.orderId) {
          recordSentOrder(result.orderId, channel);
        }
        const hasWarnings = Array.isArray(result.warnings) && result.warnings.length > 0;
        playNotificationSound(hasWarnings ? 'warning' : 'done');
        const notes = [];
        if (result.hasTaxInvoice) notes.push('+VAT');
        if (hasWarnings) {
          notes.push(`⚠️ ${result.warnings.join(', ')}`);
        }
        const suffix = notes.length > 0 ? ` (${notes.join(' | ')})` : '';
        statusEl.innerHTML = `<span style="color:#00897b; font-weight:bold;">✅ วางเสร็จแล้ว${OC.escapeHtml(suffix)}</span>`;
        scheduleStatusReset(5500);
      } else if (result.status === 'error') {
        playNotificationSound('error');
        statusEl.innerHTML = `<span style="color:#d32f2f; font-weight:bold;">❌ IU กรอกไม่สำเร็จ: ${OC.escapeHtml(result.message || 'กรุณาตรวจสอบ')}</span>`;
        scheduleStatusReset(6500);
      }
    };

    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
        chrome.storage.onChanged.addListener(onStorageChanged);
      }
    } catch (_) {}

    async function triggerCopyAndPaste(options = {}) {
      const { skipConfirm = false, skipClipboard = false, oneClickJobId = null } = options || {};
      if (isTriggering || copyBtn.dataset.busy === '1') return { ok: false, error: 'กำลังทำงานอยู่' };
      isTriggering = true;

      const setStatusHtml = (html) => {
        if (statusEl && statusEl.isConnected) statusEl.innerHTML = html;
      };

      try {
        hidePreview();
        if (statusResetTimer) clearTimeout(statusResetTimer);

        let extracted;
        try {
          extracted = extractOrder();
        } catch (err) {
          console.error('Extract error:', err);
          setStatusHtml(`<span style="color:#d32f2f; font-weight:bold;">ดึงข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง</span>`);
          scheduleStatusReset(4000);
          return { ok: false, error: 'ดึงข้อมูลไม่สำเร็จ' };
        }

        const {
          orderId = '',
          buyerId = '',
          setName = '',
          extraComsetCodes = [],
          income = '',
          sbCode = '',
          quantity = 1,
          taxInvoice = null,
          sellerNote = ''
        } = extracted;
        const cleanExtraComsetCodes = Array.isArray(extraComsetCodes) ? extraComsetCodes.filter(Boolean) : [];
        const now = Date.now();

        if (!skipConfirm) {
          // 1+2) Pre-check ข้อมูลสำคัญ + Duplicate Guard รวมเป็น Composite Key เดียวเพื่อป้องกันวนลูปยืนยัน
          const missingCritical = [];
          if (!orderId) missingCritical.push('เลขออเดอร์');
          if (!income) missingCritical.push('ยอดเงิน');
          const isDup = Boolean(orderId && (await isRecentlySentOrder(orderId)));

          const confirmReasons = [];
          if (missingCritical.length > 0) confirmReasons.push(`ไม่พบ${missingCritical.join('/')}`);
          if (isDup) confirmReasons.push('ส่งออเดอร์นี้ไปแล้ว');

          if (confirmReasons.length > 0) {
            const compositeKey = `${missingCritical.join(',')}|${isDup ? 'dup' : ''}|${orderId}`;
            if (!(confirmOverrideKey === compositeKey && now < confirmOverrideUntil)) {
              confirmOverrideKey = compositeKey;
              confirmOverrideUntil = now + CONFIRM_WINDOW_MS;
              setStatusHtml(`<span style="color:#e65100; font-weight:bold;">⚠️ ${OC.escapeHtml(confirmReasons.join(' + '))} (คลิกซ้ำเพื่อส่งต่อ)</span>`);
              scheduleStatusReset(CONFIRM_WINDOW_MS);
              return { ok: false, needsConfirm: true };
            }
          }
        }

        confirmOverrideKey = null;
        confirmOverrideUntil = 0;

        copyBtn.dataset.busy = '1';
        copyBtn.style.opacity = '0.75';
        setStatusHtml(`<span style="color:#00bfa5; font-weight:bold;">กำลังส่งไป IU System...</span>`);

        const orderPayload = {
          channel,
          orderId,
          buyerId,
          setName,
          extraComsetCodes: cleanExtraComsetCodes,
          income,
          sbCode,
          quantity: Number(quantity) || 1,
          taxInvoice: OC.hasValidTaxInvoice(taxInvoice) ? taxInvoice : null,
          sellerNote: String(sellerNote || '').trim(),
          savedAt: Date.now()
        };

        // Hook เสริมก่อนส่ง (เช่น ดึงรายการอัปเกรดจาก Admeta เมื่อมีเลข SB)
        if (typeof beforeSend === 'function') {
          const hookRes = await beforeSend(orderPayload, (msg, color = '#0277bd') => {
            setStatusHtml(`<span style="color:${color}; font-weight:bold;">${OC.escapeHtml(msg)}</span>`);
          }, { oneClickJobId });
          if (hookRes && hookRes.ok === false) {
            setStatusHtml(`<span style="color:#d32f2f; font-weight:bold;">❌ ${OC.escapeHtml(hookRes.error || 'ดึงข้อมูลเสริมไม่สำเร็จ')}</span>`);
            scheduleStatusReset(7000);
            return { ok: false, orderId, error: hookRes.error || 'ดึงข้อมูลเสริมไม่สำเร็จ' };
          }
        }

        const jobId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        clearJobTimers();
        activeJobId = jobId;
        activeJobState = 'pending';

        // ตั้ง timer ก่อนเรียก chrome.storage.local.set เพื่อป้องกัน race เมื่อแท็บ IU ตอบ 'working' กลับมาทันที
        hintTimeoutId = setTimeout(() => {
          if (activeJobId === jobId && activeJobState === 'pending' && statusEl.isConnected) {
            setStatusHtml(`<span style="color:#e65100; font-weight:bold;">⏳ กำลังรอแท็บ IU System...</span>`);
          }
        }, IU_HINT_TIMEOUT_MS);

        jobExpireTimeoutId = setTimeout(() => {
          if (activeJobId === jobId && activeJobState === 'pending' && statusEl.isConnected) {
            clearJobTimers();
            activeJobId = null;
            activeJobState = 'idle';
            setStatusHtml(`<span style="color:#e65100; font-weight:bold;">⚠️ Copy แล้ว (ไม่พบแท็บ IU System เปิดอยู่)</span>`);
            scheduleStatusReset(5500);
          }
        }, IU_JOB_TTL_MS);

        // ถ้าถูกสั่งจากปุ่ม One Click บนหน้ารายการคำสั่งซื้อ ให้ผูก jobId กับ background worker ก่อนส่ง
        if (oneClickJobId && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          try {
            const upgCount = Array.isArray(orderPayload.upgrades) ? orderPayload.upgrades.length : 0;
            await chrome.runtime.sendMessage({
              type: 'OC_LINK_AUTO_PASTE_JOB',
              oneClickJobId,
              autoPasteJobId: jobId,
              orderId: orderPayload.orderId,
              statusMessage: upgCount > 0 ? `กำลังส่ง IU (+${upgCount} อัปเกรด)...` : 'กำลังส่งไป IU...'
            });
          } catch (_) {}
        }

        // 3) ส่งสัญญาณ pendingAutoPaste ไป IU System ทันที
        try {
          const existingByChannel = (await chrome.storage.local.get('latestOrderByChannel')).latestOrderByChannel || {};
          const autoPasteJob = {
            id: jobId,
            stage: 'ready',
            order: orderPayload,
            requestedAt: Date.now()
          };
          await chrome.storage.local.set({
            latestOrder: orderPayload,
            latestShopeeOrder: orderPayload,
            latestOrderByChannel: {
              ...existingByChannel,
              [channel]: orderPayload
            },
            pendingAutoPaste: autoPasteJob
          });
        } catch (err) {
          console.error('Storage error:', err);
          clearJobTimers();
          activeJobId = null;
          activeJobState = 'idle';
          if (OC.isContextInvalidatedError(err)) {
            setStatusHtml(`<span style="color:#d32f2f; font-weight:bold;">กรุณารีเฟรชหน้า (F5) หลังโหลด Extension ใหม่</span>`);
          } else {
            setStatusHtml(`<span style="color:#d32f2f; font-weight:bold;">บันทึกข้อมูลไม่สำเร็จ ลองคลิกใหม่อีกครั้ง</span>`);
            scheduleStatusReset(5500);
          }
          return { ok: false, orderId, error: 'บันทึกข้อมูลไม่สำเร็จ' };
        }

        // 4) คัดลอกลง Clipboard 4 ช่องสำรองไว้สำหรับ Win+V ควบคู่กัน (ข้ามในแท็บเบื้องหลังที่ไม่ได้โฟกัส)
        let clipboardOk = true;
        if (!skipClipboard) {
          const dataList = [orderPayload.income, orderPayload.setName, orderPayload.buyerId, orderPayload.orderId];
          try {
            for (let i = 0; i < dataList.length; i++) {
              await navigator.clipboard.writeText(dataList[i] || '');
              await new Promise(resolve => setTimeout(resolve, 90));
            }
          } catch (err) {
            clipboardOk = false;
            console.error('Clipboard error:', err);
          }
        }

        if (activeJobId === jobId && activeJobState === 'pending') {
          const taxTag = orderPayload.taxInvoice ? ' +VAT' : '';
          const sbTag = orderPayload.sbCode ? ` +SB` : '';
          const setWarn = !orderPayload.setName ? ' (ไม่พบรหัสเซต)' : '';
          if (clipboardOk || skipClipboard) {
            setStatusHtml(`<span style="color:#00bfa5; font-weight:bold;">✨ ส่งแล้ว${taxTag}${sbTag}${setWarn} → รอ IU...</span>`);
          } else {
            setStatusHtml(`<span style="color:#ef6c00; font-weight:bold;">✨ ส่งแล้ว${taxTag}${sbTag}${setWarn} (คัดลอก Win+V ไม่สำเร็จ) → รอ IU...</span>`);
          }
        }

        return { ok: true, jobId, orderId: orderPayload.orderId };
      } catch (err) {
        console.error('Copy action error:', err);
        clearJobTimers();
        activeJobId = null;
        activeJobState = 'idle';
        setStatusHtml(`<span style="color:#d32f2f; font-weight:bold;">ดึงข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง</span>`);
        scheduleStatusReset(4500);
        return { ok: false, error: 'ดึงข้อมูลไม่สำเร็จ' };
      } finally {
        isTriggering = false;
        copyBtn.dataset.busy = '0';
        copyBtn.style.opacity = '1';
        updateDynamicButtonBadge();
      }
    }

    container._triggerAutoCopy = (opts) => triggerCopyAndPaste(opts);

    copyBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      unlockNotificationAudio();
      triggerCopyAndPaste();
    }, { signal });

    // คีย์ลัด Alt+Shift+C สั่ง Copy & Paste ทันที (ใช้ e.code รองรับแป้นพิมพ์ไทยและ macOS)
    window.addEventListener('keydown', (e) => {
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyC') {
        if (!container.isConnected) return;
        e.preventDefault();
        if (toggleCtrl.isCollapsed()) {
          toggleCtrl.expand();
        }
        triggerCopyAndPaste();
      }
    }, { signal });

    const badgeTimer = setInterval(updateDynamicButtonBadge, 1500);
    updateDynamicButtonBadge();

    container._cleanupSellerBox = () => {
      clearInterval(badgeTimer);
      clearJobTimers();
      if (statusResetTimer) clearTimeout(statusResetTimer);
      abortCtrl.abort();
      previewEl.remove();
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
          chrome.storage.onChanged.removeListener(onStorageChanged);
        }
      } catch (_) {}
    };

    return container;
  }

  const ADMETA_WAIT_TIMEOUT_MS = 45000;
  const WORKING_STATE_STALE_MS = 95000;
  const SB_CODE_REGEX = /\b(SB-\d{4}-\d{4,6})\b/i;

  function formatThaiAmountShared(num) {
    if (!Number.isFinite(num)) return '';
    const rounded = Math.round(num * 100) / 100;
    const isInt = Math.abs(rounded - Math.round(rounded)) < 0.001;
    return rounded.toLocaleString('en-US', {
      minimumFractionDigits: isInt ? 0 : 2,
      maximumFractionDigits: 2
    });
  }

  function extractSbCodeFromPage(preferredHeadings = []) {
    const headings = Array.isArray(preferredHeadings) ? preferredHeadings : [];
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

    // 1) ค้นหาใกล้หัวข้อหมายเหตุผู้ขายก่อน (เช่น หมายเหตุของผู้ขาย, หมายเหตุผู้ขาย, หมายเหตุการสั่งซื้อ, Seller Note)
    if (headings.length > 0) {
      const headingEls = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4, label, strong')).filter(el => {
        if (OC.isOwnHelperElement(el)) return false;
        const t = norm(el.innerText || '');
        if (!t || t.length > 60) return false;
        return headings.some(h => t.includes(norm(h)));
      });
      for (const h of headingEls) {
        let cur = h;
        for (let depth = 0; depth < 4 && cur && cur !== document.body; depth++) {
          const txt = String(cur.value || cur.innerText || '');
          if (txt.length <= 600) {
            const m = txt.match(SB_CODE_REGEX);
            if (m) return m[1].toUpperCase();
          }
          const inputs = cur.querySelectorAll ? cur.querySelectorAll('input, textarea') : [];
          for (const inp of inputs) {
            const m = String(inp.value || '').match(SB_CODE_REGEX);
            if (m) return m[1].toUpperCase();
          }
          cur = cur.parentElement;
        }
      }
    }

    // 2) Fallback: ค้นหาจาก textarea/input และ text node ทั้งหน้า (ข้ามกล่อง helper ของ Extension และ style/script)
    const fields = Array.from(document.querySelectorAll('textarea, input[type="text"], input:not([type])'));
    for (const f of fields) {
      if (OC.isOwnHelperElement(f)) continue;
      const m = String(f.value || '').match(SB_CODE_REGEX);
      if (m) return m[1].toUpperCase();
    }

    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const p = node.parentElement;
      if (p && (OC.isOwnHelperElement(p) || p.closest?.('style, script, noscript, template'))) continue;
      const m = (node.textContent || '').match(SB_CODE_REGEX);
      if (m) return m[1].toUpperCase();
    }
    return '';
  }

  function createOneClickErrorReporter() {
    const reported = new Set();
    return async function reportOneClickErrorOnce(oneClickJobId, orderId, message) {
      if (!oneClickJobId) return;
      if (reported.has(oneClickJobId)) return;
      reported.add(oneClickJobId);
      if (reported.size > 50) {
        const first = reported.values().next().value;
        reported.delete(first);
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
    };
  }

  function waitForAdmetaResultShared(admetaJobId, sbCode, oneClickJobId, orderId, extraOpts = {}) {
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
          if (entry && typeof entry === 'object') finish(entry);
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
          : { ok: false, error: `โหลด ${sbCode} บน Admeta ไม่ทัน` });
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
          await checkStoredResultOnce();
        })
        .catch(async (err) => {
          if (settled) return;
          if (typeof OC.isContextInvalidatedError === 'function' && OC.isContextInvalidatedError(err)) {
            finish({ ok: false, error: 'กรุณารีเฟรชหน้า (F5) หลังโหลด Extension ใหม่' });
            return;
          }
          await checkStoredResultOnce();
        });
    });
  }

  function createAdmetaBeforeSend({ reportError } = {}) {
    const reportFn = typeof reportError === 'function' ? reportError : createOneClickErrorReporter();
    return async function fetchAdmetaUpgradesBeforeSend(orderPayload, setStatus, { oneClickJobId } = {}) {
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
        const stockRes = await waitForAdmetaResultShared(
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
        await reportFn(oneClickJobId, orderPayload.orderId || '', errMsg);
        return { ok: false, error: errMsg };
      }

      const sbCode = orderPayload.sbCode;
      const admetaJobId = `adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      if (typeof setStatus === 'function') {
        setStatus(`⏳ กำลังดึงสเปค ${sbCode} จาก Admeta...`, '#0277bd');
      }

      const res = await waitForAdmetaResultShared(admetaJobId, sbCode, oneClickJobId, orderPayload.orderId || '');
      if (!res || !res.ok) {
        const errMsg = res?.error || `ไม่พบสเปค ${sbCode} บน Admeta`;
        await reportFn(oneClickJobId, orderPayload.orderId || '', errMsg);
        return { ok: false, error: errMsg };
      }

      const specMode = res.specMode === 'diy' ? 'diy' : 'preset';
      const upgrades = Array.isArray(res.upgrades) ? res.upgrades : [];
      const hadOrderSetName = Boolean(orderPayload.setName && String(orderPayload.setName).trim());
      const presetCodeFromAdmeta = String(res.presetCode || '').trim();
      if (!hadOrderSetName && presetCodeFromAdmeta && specMode !== 'diy') {
        orderPayload.setName = presetCodeFromAdmeta;
      }

      // ถ้าออเดอร์บนแพลตฟอร์มเป็น "คอมประกอบตามสั่ง / CUSTOM.SET" (ไม่มีรหัสเซต)
      // หรือมีสินค้าอื่นที่ไม่ใช่คอมเซ็ตรวมอยู่ในออเดอร์เดียวกัน (ลูกค้าจ่ายค่าอัปเกรด/ซื้อเพิ่มรวมในออเดอร์แล้ว) ไม่ต้องบวก totalDelta ซ้ำ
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
          orderPayload.income = formatThaiAmountShared(baseNum + totalDelta);
        }
      }

      return { ok: true };
    };
  }

  function createInlineOneClickManager({
    accentColor = '#ee4d2d',
    findOrderRows,
    buildOrderUrl,
    getExtraPayload
  }) {
    let cachedJobStates = {};

    const setBtnRenderIfChanged = (btn, key, text, bg, opacity, disabled, title) => {
      if (btn.dataset.ocRenderKey === key) return;
      btn.dataset.ocRenderKey = key;
      btn.innerText = text;
      btn.style.background = bg;
      btn.style.opacity = opacity;
      btn.disabled = disabled;
      btn.title = title;
    };

    const applyState = (btn, state) => {
      if (!btn) return;
      if (!state || !state.status) {
        delete btn.dataset.ocWorkingSince;
        const title = 'เปิดออเดอร์ ดึงข้อมูล/สเปค SB (ถ้ามี) และวางลง IU System อัตโนมัติ';
        setBtnRenderIfChanged(btn, 'idle', '⚡ One Click', accentColor, '1', false, title);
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
        setBtnRenderIfChanged(btn, `working|${text}`, text, '#0277bd', '0.85', true, state.message || 'กำลังทำงาน...');
      } else if (state.status === 'done') {
        delete btn.dataset.ocWorkingSince;
        const text = state.message || '✅ เสร็จแล้ว';
        setBtnRenderIfChanged(btn, `done|${text}`, text, '#00897b', '1', false, 'ส่งข้อมูลลง IU System เสร็จแล้ว (คลิกซ้ำเพื่อส่งใหม่)');
      } else if (state.status === 'warning') {
        delete btn.dataset.ocWorkingSince;
        const text = state.message || '⚠️ เสร็จ (เช็กข้อมูล)';
        setBtnRenderIfChanged(btn, `warning|${text}|${warningsText}`, text, '#e65100', '1', false, warningsText || 'กรอกเสร็จแล้วแต่มีรายการที่ต้องตรวจสอบ');
      } else if (state.status === 'error') {
        delete btn.dataset.ocWorkingSince;
        const text = state.message || '❌ ผิดพลาด';
        setBtnRenderIfChanged(btn, `error|${text}`, text, '#d32f2f', '1', false, `${state.message || 'เกิดข้อผิดพลาด'} (คลิกเพื่อลองใหม่)`);
      }
    };

    const refreshButtons = () => {
      const btns = document.querySelectorAll('button[data-oc-inline-order-id]');
      for (const btn of btns) {
        const oid = btn.getAttribute('data-oc-inline-order-id');
        if (oid && cachedJobStates[oid]) {
          applyState(btn, cachedJobStates[oid]);
        } else if (btn.disabled && btn.dataset.ocWorkingSince) {
          const since = Number(btn.dataset.ocWorkingSince) || 0;
          if (Date.now() - since > WORKING_STATE_STALE_MS) {
            applyState(btn, { status: 'working', message: btn.title || 'กำลังทำงาน...', updatedAt: since });
          }
        }
      }
    };

    try {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get('oneClickJobStates').then((data) => {
          if (data?.oneClickJobStates && typeof data.oneClickJobStates === 'object') {
            cachedJobStates = data.oneClickJobStates;
            refreshButtons();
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
                playNotificationSound(nextSt.status === 'done' ? 'done' : (nextSt.status === 'warning' ? 'warning' : 'error'));
                break;
              }
            }
            cachedJobStates = nextStates;
            refreshButtons();
          }
        });
      }
    } catch (_) {}

    const syncButtons = () => {
      const rows = typeof findOrderRows === 'function' ? findOrderRows() : [];
      for (const row of rows) {
        const { orderId, cardEl, anchorEl, sbCode = '', sellerNote = '', insertAfter = true } = row || {};
        if (!orderId || !cardEl || !anchorEl) continue;
        if (cardEl.querySelector(`button[data-oc-inline-order-id="${orderId}"]`)) continue;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.oneClickHelper = '1';
        btn.setAttribute('data-oc-inline-order-id', orderId);
        btn.style.cssText = `
          display: inline-flex;
          align-items: center;
          gap: 4px;
          background: ${accentColor};
          color: #ffffff;
          border: none;
          border-radius: 999px;
          padding: 2px 9px;
          margin: 0 6px;
          font-size: 11.5px;
          font-weight: 700;
          font-family: sans-serif;
          line-height: 1.35;
          cursor: pointer;
          box-shadow: 0 1px 4px rgba(0,0,0,0.18);
          vertical-align: middle;
          white-space: nowrap;
          flex-shrink: 0;
          transition: opacity 0.15s ease, transform 0.12s ease;
        `;

        applyState(btn, cachedJobStates[orderId] || null);

        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (btn.disabled) return;
          unlockNotificationAudio();

          const setLocalState = (st) => {
            const stamped = { ...st, updatedAt: Date.now() };
            cachedJobStates[orderId] = stamped;
            applyState(btn, stamped);
          };

          const targetCard = cardEl.isConnected ? cardEl : (btn.parentElement || cardEl);
          const orderUrl = await Promise.resolve(buildOrderUrl(targetCard, orderId));
          if (!orderUrl) {
            setLocalState({ status: 'error', message: '❌ ไม่พบลิงก์ออเดอร์' });
            return;
          }

          setLocalState({ status: 'working', message: 'กำลังเปิดออเดอร์...' });

          let extraPayload = {};
          if (typeof getExtraPayload === 'function') {
            try {
              const res = await Promise.resolve(getExtraPayload(targetCard, orderId));
              if (res && typeof res === 'object') extraPayload = res;
            } catch (_) {}
          }

          try {
            const resp = await chrome.runtime.sendMessage({
              type: 'OC_START_ONE_CLICK',
              orderId,
              orderUrl,
              sbCode: extraPayload.sbCode || sbCode,
              buyerId: extraPayload.buyerId || '',
              sellerNote: extraPayload.sellerNote || sellerNote || ''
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

        const insertParent = anchorEl.parentElement;
        if (insertParent) {
          insertParent.style.overflow = 'visible';
          if (insertParent.parentElement) {
            insertParent.parentElement.style.overflow = 'visible';
          }
          const cs = window.getComputedStyle(insertParent);
          if (cs.display.includes('flex')) {
            insertParent.style.flexWrap = 'nowrap';
            insertParent.style.alignItems = 'center';
            anchorEl.style.flexShrink = '0';
            anchorEl.style.whiteSpace = 'nowrap';
          }
          if (insertAfter) {
            insertParent.insertBefore(btn, anchorEl.nextSibling);
          } else {
            insertParent.insertBefore(btn, anchorEl);
          }
        }
      }
      refreshButtons();
    };

    return { syncButtons, refreshButtons };
  }

  function createPendingOneClickRunner({ reportError, onJobLoaded } = {}) {
    const reportFn = typeof reportError === 'function' ? reportError : createOneClickErrorReporter();
    let autoRunStartedForJobId = null;

    return async function runPendingOneClickJob(helperBox, isReadyFn, waitExtraMs = 900) {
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

      if (typeof onJobLoaded === 'function') {
        try { onJobLoaded(job); } catch (_) {}
      }

      const startedAt = Date.now();
      while (Date.now() - startedAt < 15000) {
        if (typeof isReadyFn === 'function' && isReadyFn()) break;
        await new Promise(resolve => setTimeout(resolve, 300));
      }

      if (waitExtraMs > 0) {
        await new Promise(resolve => setTimeout(resolve, waitExtraMs));
      }

      let result = null;
      try {
        result = await helperBox._triggerAutoCopy({
          skipConfirm: true,
          skipClipboard: true,
          oneClickJobId: job.oneClickJobId
        });
      } catch (err) {
        await reportFn(job.oneClickJobId, job.orderId || '', err?.message || 'ส่งข้อมูลไม่สำเร็จ');
        return;
      }

      if (!result || !result.ok) {
        await reportFn(
          job.oneClickJobId,
          result?.orderId || job.orderId || '',
          result?.error || 'ส่งข้อมูลไม่สำเร็จ'
        );
      }
    };
  }

  OC.attachCollapseToggle = attachCollapseToggle;
  OC.createSellerHelperBox = createSellerHelperBox;
  OC.extractSbCodeFromPage = extractSbCodeFromPage;
  OC.createOneClickErrorReporter = createOneClickErrorReporter;
  OC.createAdmetaBeforeSend = createAdmetaBeforeSend;
  OC.createInlineOneClickManager = createInlineOneClickManager;
  OC.createPendingOneClickRunner = createPendingOneClickRunner;
  OC.playNotificationSound = playNotificationSound;
  OC.unlockNotificationAudio = unlockNotificationAudio;
})(window);
