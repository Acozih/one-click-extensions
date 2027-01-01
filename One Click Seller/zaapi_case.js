(() => {
  'use strict';

  const DOCK_ID = 'tts-zaapi-case-dock';
  const STORAGE_POS_KEY = 'zaapiCaseDockPos';
  const STORAGE_COLLAPSED_KEY = 'zaapiCaseDockCollapsed';
  const STORAGE_SHOW_DOCK_KEY = 'showZaapiCaseDock';
  const CACHE_STORAGE_KEY = 'admetaCaseLinkCache';
  const CACHE_TTL_STORAGE_KEY = 'admetaCaseCacheTtlDays';
  const CASE_MSG_TEMPLATE_STORAGE_KEY = 'admetaCaseMessageTemplate';
  const DEFAULT_CACHE_TTL_DAYS = 1;
  const ALLOWED_CACHE_TTL_DAYS = [1, 3, 7];
  const DAY_MS = 24 * 60 * 60 * 1000;

  const DEFAULT_ADMETA_CASE_BRANCH = '1';
  const CASE_PICKER_URL = 'https://admeta.me/case-picker';
  const CASE_ZONES = ['ZONE D', 'ZONE C', 'ZONE A', 'ZONE B'];
  const CASE_COPY_TEXT_BY_ZONE = {
    'ZONE D':
      'ลิงค์เคส >> admeta.me/case-picker\n\nZONE เคส D เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE C':
      'ลิงค์เคส >> admeta.me/case-picker\n\nZONE เคส D + C เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE A':
      'ลิงค์เคส >> admeta.me/case-picker\n\nZONE เคส D + C + A เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE B':
      'ลิงค์เคส >> admeta.me/case-picker\n\nZONE เคส D + C + A + B เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม'
  };

  const BRANCH_LABEL_MAP = {
    '1': '1 - นครนายก',
    '21': '21 - คลังกรุงเทพ',
    '2': '2 - รังสิต',
    '3': '3 - รามอินทรา',
    '4': '4 - บางนา',
    '5': '5 - พระราม 2'
  };

  const MONTH_PROMO_REGEX =
    /(?<![A-Za-z0-9-])((?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2}[A-Z0-9]*-[A-Z0-9]+(?:-[A-Z0-9]+)*)(?![A-Za-z0-9-])/i;
  const PLATFORM_PROMO_REGEX = /(?<![A-Za-z0-9-])((?:SHOPEE|LAZADA)-\d+[A-Z0-9-]*)(?![A-Za-z0-9-])/i;
  const GENERIC_PROMO_REGEX =
    /(?<![A-Za-z0-9-])([A-Z]{2,6}\d{2}[A-Z0-9]*-[A-Z0-9]+(?:-[A-Z0-9]+)*)(?![A-Za-z0-9-])/i;

  let activePopup = null;
  let activePopupRefreshCache = null;
  let activePopupUpdateBranch = null;
  let isCollapsed = false;
  let isDockEnabled = true;
  let savedPos = null;
  let dockCountBadgeEl = null;

  let caseBranchId = DEFAULT_ADMETA_CASE_BRANCH;
  let cacheTtlDays = DEFAULT_CACHE_TTL_DAYS;
  let caseMessageTemplate = '';
  let cachedItems = [];

  function normalizeTtlDays(raw) {
    const n = Number(raw);
    return ALLOWED_CACHE_TTL_DAYS.includes(n) ? n : DEFAULT_CACHE_TTL_DAYS;
  }

  function formatBranchLabel(branchId) {
    const id = String(branchId || DEFAULT_ADMETA_CASE_BRANCH);
    return BRANCH_LABEL_MAP[id] || id;
  }

  function formatBranchWithPrefix(branchId) {
    return `สาขา ${formatBranchLabel(branchId)}`;
  }

  function buildAdmetaCaseCopyText(data) {
    if (!data || typeof data !== 'object') return '';
    const rawTemplate = typeof caseMessageTemplate === 'string' ? caseMessageTemplate : '';
    if (!rawTemplate.trim()) {
      return String(data.message || '');
    }
    const urlVal = String(data.url || '').trim();
    const codeVal = String(data.setCode || '').trim();
    const caseVal = String(data.caseName || '').trim() || '-';
    const stockVal =
      typeof data.stockCount === 'number' && Number.isFinite(data.stockCount)
        ? String(data.stockCount)
        : (data.stockCount ? String(data.stockCount) : '');
    const branchVal =
      String(data.branchLabel || '').trim() ||
      (data.branchId ? formatBranchLabel(data.branchId) : '');
    return rawTemplate
      .replace(/\{url\}/gi, urlVal)
      .replace(/\{code\}/gi, codeVal)
      .replace(/\{case\}/gi, caseVal)
      .replace(/\{stock\}/gi, stockVal)
      .replace(/\{branch\}/gi, branchVal);
  }

  function getDaysLeft(entry) {
    if (!entry) return cacheTtlDays;
    if (typeof entry.daysLeft === 'number' && Number.isFinite(entry.daysLeft)) {
      return Math.max(1, entry.daysLeft);
    }
    const ttlMs = cacheTtlDays * DAY_MS;
    const expiresAt =
      typeof entry.expiresAt === 'number'
        ? entry.expiresAt
        : (typeof entry.createdAt === 'number' ? entry.createdAt + ttlMs : Date.now() + ttlMs);
    return Math.max(1, Math.ceil((expiresAt - Date.now()) / DAY_MS));
  }

  function formatCaseLinkError(errorCode, setCode) {
    switch (errorCode) {
      case 'NOT_LOGGED_IN':
        return 'กรุณาล็อกอิน Admeta ก่อน แล้วลองใหม่';
      case 'SET_NOT_FOUND':
        return `ไม่พบเซ็ต ${setCode} ใน Admeta`;
      case 'TIMEOUT':
      case 'MODAL_TIMEOUT':
        return 'สร้างลิงก์ Admeta หมดเวลา กรุณาลองใหม่';
      case 'CASE_LINK_BTN_NOT_FOUND':
        return 'ไม่พบปุ่มลิงก์เลือกเคสบนหน้า Admeta';
      default:
        return `ไม่สามารถสร้างลิงก์ Admeta ได้ (${errorCode || 'ERROR'})`;
    }
  }

  function normalizeSetCodeInput(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    const monthMatch = text.match(MONTH_PROMO_REGEX);
    if (monthMatch) return monthMatch[1].toUpperCase();
    const platformMatch = text.match(PLATFORM_PROMO_REGEX);
    if (platformMatch) return platformMatch[1].toUpperCase();
    const genericMatch = text.match(GENERIC_PROMO_REGEX);
    if (genericMatch) return genericMatch[1].toUpperCase();
    return text.replace(/\s+/g, '-').toUpperCase();
  }

  function requestCaseLinkGet(setCode, branchId, forceRefresh = false) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        resolve({ ok: false, error: 'RUNTIME_UNAVAILABLE' });
        return;
      }
      chrome.runtime.sendMessage(
        {
          type: 'ADMETA_CASE_LINK_GET',
          setCode,
          branchId: branchId || caseBranchId,
          forceRefresh: Boolean(forceRefresh)
        },
        (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: 'MESSAGE_FAILED', detail: chrome.runtime.lastError.message });
            return;
          }
          resolve(res || { ok: false, error: 'EMPTY_RESPONSE' });
        }
      );
    });
  }

  function fetchCacheList() {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        resolve({ items: [], ttlDays: cacheTtlDays });
        return;
      }
      chrome.runtime.sendMessage({ type: 'ADMETA_CASE_LINK_CACHE_LIST' }, (res) => {
        if (chrome.runtime.lastError || !res?.ok || !Array.isArray(res.items)) {
          resolve({ items: [], ttlDays: cacheTtlDays });
          return;
        }
        resolve({
          items: res.items,
          ttlDays: normalizeTtlDays(res.ttlDays ?? cacheTtlDays)
        });
      });
    });
  }

  async function refreshCacheState() {
    const result = await fetchCacheList();
    cachedItems = result.items;
    cacheTtlDays = result.ttlDays;
    updateDockCountBadge(cachedItems.length);
    if (activePopupRefreshCache) activePopupRefreshCache();
  }

  function getToastStack() {
    if (!document.body) return null;
    let stack = document.getElementById('tts-toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'tts-toast-stack';
      stack.className = 'tts-toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    return stack;
  }

  function showToast(message, isWarn = false) {
    const stack = getToastStack();
    if (!stack) return;
    const toast = document.createElement('div');
    toast.className = isWarn ? 'tts-toast is-warn' : 'tts-toast';

    const dot = document.createElement('span');
    dot.className = 'tts-toast-dot';
    const text = document.createElement('span');
    text.textContent = message;

    toast.appendChild(dot);
    toast.appendChild(text);
    stack.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add('is-visible');
    });

    setTimeout(() => {
      toast.classList.remove('is-visible');
      setTimeout(() => {
        toast.remove();
      }, 220);
    }, isWarn ? 3800 : 2800);
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      if (!document.body) return false;
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try {
        ta.focus();
        ta.select();
        return Boolean(document.execCommand('copy'));
      } catch {
        return false;
      } finally {
        ta.remove();
      }
    }
  }

  function updateDockCountBadge(count) {
    if (!dockCountBadgeEl) return;
    const n = typeof count === 'number' && count >= 0 ? count : 0;
    dockCountBadgeEl.textContent = String(n);
    dockCountBadgeEl.style.display = n > 0 ? 'inline-block' : 'none';
  }

  function removeDock() {
    closePopup();
    const dock = document.getElementById(DOCK_ID);
    if (dock) dock.remove();
    dockCountBadgeEl = null;
  }

  function closePopup() {
    if (activePopup) {
      activePopup.remove();
      activePopup = null;
      activePopupRefreshCache = null;
      activePopupUpdateBranch = null;
    }
  }

  function positionZaapiPopover(popup, anchorBtn) {
    const rect = anchorBtn.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    let top = rect.top - popupRect.height - 10;
    if (top < 8) top = rect.bottom + 10;
    if (top + popupRect.height > window.innerHeight - 8) {
      top = Math.max(8, window.innerHeight - popupRect.height - 8);
    }
    let left = rect.right - popupRect.width;
    if (left < 8) left = Math.min(rect.left, window.innerWidth - popupRect.width - 8);
    if (left + popupRect.width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - popupRect.width - 8);
    }

    popup.style.top = `${Math.round(top)}px`;
    popup.style.left = `${Math.round(left)}px`;
  }

  function openCasePopover(anchorBtn) {
    if (activePopup) {
      closePopup();
      return;
    }
    if (!document.body) return;

    const popup = document.createElement('div');
    popup.className = 'tts-zaapi-popover';
    popup.addEventListener('mousedown', (e) => e.stopPropagation());
    popup.addEventListener('click', (e) => e.stopPropagation());

    // Header
    const header = document.createElement('div');
    header.className = 'tts-zaapi-pop-header';
    const title = document.createElement('span');
    title.className = 'tts-zaapi-pop-title';
    title.textContent = 'เลือกเคส';
    const branchPill = document.createElement('span');
    branchPill.className = 'tts-zaapi-branch-pill';
    branchPill.textContent = formatBranchWithPrefix(caseBranchId);
    header.appendChild(title);
    header.appendChild(branchPill);
    popup.appendChild(header);

    // 2-Tab Segmented Control
    const segmented = document.createElement('div');
    segmented.className = 'tts-segmented';
    segmented.setAttribute('role', 'tablist');

    const tabAdmeta = document.createElement('button');
    tabAdmeta.type = 'button';
    tabAdmeta.className = 'tts-segmented-btn is-active';
    tabAdmeta.setAttribute('role', 'tab');
    tabAdmeta.setAttribute('aria-selected', 'true');
    tabAdmeta.textContent = 'ลิงก์ Admeta';

    const tabZone = document.createElement('button');
    tabZone.type = 'button';
    tabZone.className = 'tts-segmented-btn';
    tabZone.setAttribute('role', 'tab');
    tabZone.setAttribute('aria-selected', 'false');
    tabZone.textContent = 'ZONE (สำรอง)';

    segmented.appendChild(tabAdmeta);
    segmented.appendChild(tabZone);
    popup.appendChild(segmented);

    // Tab 1: Admeta Live Link Panel
    const panelAdmeta = document.createElement('div');

    const inputRow = document.createElement('div');
    inputRow.className = 'tts-zaapi-input-row';

    const setInput = document.createElement('input');
    setInput.type = 'text';
    setInput.className = 'tts-apple-input';
    setInput.placeholder = 'พิมพ์หรือวางรหัสเซ็ต เช่น DEC26-RDTP-060';
    setInput.spellcheck = false;

    const createBtn = document.createElement('button');
    createBtn.type = 'button';
    createBtn.className = 'tts-zaapi-create-btn';
    createBtn.textContent = 'สร้าง & คัดลอก';

    inputRow.appendChild(setInput);
    inputRow.appendChild(createBtn);
    panelAdmeta.appendChild(inputRow);

    const cacheHeader = document.createElement('div');
    cacheHeader.className = 'tts-cache-list-label';
    const cacheTitle = document.createElement('span');
    cacheTitle.textContent = `ล่าสุดที่แคชไว้ (${cacheTtlDays} วัน)`;
    const cacheCountLabel = document.createElement('span');
    cacheCountLabel.textContent = `${cachedItems.length} เซ็ต`;
    cacheHeader.appendChild(cacheTitle);
    cacheHeader.appendChild(cacheCountLabel);
    panelAdmeta.appendChild(cacheHeader);

    const cacheList = document.createElement('div');
    cacheList.className = 'tts-cache-list';
    panelAdmeta.appendChild(cacheList);

    // Tab 2: ZONE Fallback Panel
    const panelZone = document.createElement('div');
    panelZone.style.display = 'none';

    const zoneSublabel = document.createElement('div');
    zoneSublabel.className = 'tts-pop-sublabel';
    const zoneSubLeft = document.createElement('span');
    zoneSubLeft.textContent = 'เลือกโซนเคสสำรอง';
    const zoneSubRight = document.createElement('span');
    zoneSubRight.className = 'tts-pop-sublabel-accent';
    zoneSubRight.textContent = '';
    zoneSublabel.appendChild(zoneSubLeft);
    zoneSublabel.appendChild(zoneSubRight);
    panelZone.appendChild(zoneSublabel);

    const zoneHint = document.createElement('div');
    zoneHint.className = 'tts-zone-hint';
    zoneHint.textContent = 'คลิก 1 ครั้ง = เลือกโซน / คลิกซ้ำ = เปิดเว็บเลือกเคส';
    panelZone.appendChild(zoneHint);

    let selectedZone = null;
    const zoneButtons = [];

    const zoneCopyBtn = document.createElement('button');
    zoneCopyBtn.type = 'button';
    zoneCopyBtn.className = 'tts-zone-copy-single is-primary';
    zoneCopyBtn.textContent = 'คัดลอกข้อความ';
    zoneCopyBtn.disabled = true;

    const zoneGrid = document.createElement('div');
    zoneGrid.className = 'tts-zone-grid';

    for (const zone of CASE_ZONES) {
      const zBtn = document.createElement('button');
      zBtn.type = 'button';
      zBtn.className = 'tts-zone-item';
      zBtn.textContent = zone;
      zBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (selectedZone === zone) {
          const url = `${CASE_PICKER_URL}#tts_zone=${encodeURIComponent(zone)}`;
          if (typeof chrome !== 'undefined' && chrome.storage?.local) {
            try {
              chrome.storage.local.set({ pendingCaseZone: { zone, ts: Date.now() } });
            } catch {}
          }
          window.open(url, '_blank', 'noopener');
          closePopup();
          return;
        }

        selectedZone = zone;
        zoneSubRight.textContent = zone;
        for (const item of zoneButtons) {
          item.btn.classList.toggle('tts-zone-active', item.zone === selectedZone);
        }
        zoneCopyBtn.disabled = false;
        zoneCopyBtn.textContent = `คัดลอกข้อความ (${selectedZone})`;
      });
      zoneButtons.push({ zone, btn: zBtn });
      zoneGrid.appendChild(zBtn);
    }
    panelZone.appendChild(zoneGrid);

    zoneCopyBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!selectedZone) return;
      const msg = CASE_COPY_TEXT_BY_ZONE[selectedZone];
      if (msg) {
        const copied = await copyToClipboard(msg);
        if (copied) {
          showToast(`คัดลอกข้อความสำรอง ${selectedZone} แล้ว`, false);
        }
      }
      closePopup();
    });
    panelZone.appendChild(zoneCopyBtn);

    popup.appendChild(panelAdmeta);
    popup.appendChild(panelZone);

    function switchTab(tab) {
      const isAdmeta = tab === 'admeta';
      tabAdmeta.classList.toggle('is-active', isAdmeta);
      tabZone.classList.toggle('is-active', !isAdmeta);
      tabAdmeta.setAttribute('aria-selected', isAdmeta ? 'true' : 'false');
      tabZone.setAttribute('aria-selected', !isAdmeta ? 'true' : 'false');
      panelAdmeta.style.display = isAdmeta ? 'block' : 'none';
      panelZone.style.display = isAdmeta ? 'none' : 'block';
      if (popup.isConnected) {
        positionZaapiPopover(popup, anchorBtn);
      }
    }

    tabAdmeta.addEventListener('click', () => switchTab('admeta'));
    tabZone.addEventListener('click', () => switchTab('zone'));

    let isGenerating = false;

    async function handleCreateAndCopy(rawCode, branchOverride, forceRefresh = false, clearInput = false) {
      if (isGenerating) return;
      const code = normalizeSetCodeInput(rawCode);
      if (!code) {
        showToast('กรุณากรอกรหัสเซ็ตก่อนสร้างลิงก์', true);
        setInput.focus();
        return;
      }

      isGenerating = true;
      createBtn.disabled = true;
      createBtn.textContent = 'กำลังสร้าง...';

      try {
        const res = await requestCaseLinkGet(code, branchOverride || caseBranchId, forceRefresh);
        if (res?.ok && res.data?.message) {
          const copied = await copyToClipboard(buildAdmetaCaseCopyText(res.data));
          const daysLeft = getDaysLeft(res.data);
          if (copied) {
            const suffix = res.fromCache ? `จากแคช · เหลือ ${daysLeft} วัน` : 'สร้างใหม่';
            showToast(`คัดลอกลิงก์เลือกเคส ${code} แล้ว (${suffix})`, false);
            if (clearInput) setInput.value = '';
          } else {
            showToast('สร้างลิงก์แล้ว แต่คัดลอกลงคลิปบอร์ดไม่สำเร็จ', true);
          }
          await refreshCacheState();
        } else {
          showToast(formatCaseLinkError(res?.error, code), true);
        }
      } finally {
        isGenerating = false;
        createBtn.disabled = false;
        createBtn.textContent = 'สร้าง & คัดลอก';
      }
    }

    createBtn.addEventListener('click', () => {
      handleCreateAndCopy(setInput.value, caseBranchId, false, true);
    });

    setInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleCreateAndCopy(setInput.value, caseBranchId, false, true);
      }
    });

    function renderCacheItems() {
      cacheList.textContent = '';
      cacheTitle.textContent = `ล่าสุดที่แคชไว้ (${cacheTtlDays} วัน)`;
      cacheCountLabel.textContent = `${cachedItems.length} เซ็ต`;
      updateDockCountBadge(cachedItems.length);

      if (cachedItems.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'tts-empty-cache';
        empty.textContent = 'ยังไม่มีแคชลิงก์ — พิมพ์รหัสเซ็ตด้านบนแล้วกด สร้าง & คัดลอก';
        cacheList.appendChild(empty);
        if (popup.isConnected) positionZaapiPopover(popup, anchorBtn);
        return;
      }

      for (const item of cachedItems) {
        const row = document.createElement('div');
        row.className = 'tts-cache-item';

        const main = document.createElement('div');
        main.className = 'tts-cache-item-main';

        const codeEl = document.createElement('div');
        codeEl.className = 'tts-cache-item-code';
        codeEl.textContent = item.setCode;

        const branchText = formatBranchWithPrefix(item.branchId);
        const daysLeft = getDaysLeft(item);
        const metaParts = [branchText, `เหลือ ${daysLeft} วัน`];
        if (item.caseName) metaParts.push(item.caseName);

        const metaEl = document.createElement('div');
        metaEl.className = 'tts-cache-item-meta';
        metaEl.title = metaParts.join(' · ');
        metaEl.textContent = metaParts.join(' · ');

        main.appendChild(codeEl);
        main.appendChild(metaEl);

        const actions = document.createElement('div');
        actions.className = 'tts-cache-item-actions';

        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'tts-icon-btn';
        openBtn.title = 'เปิดดูหน้าลิงก์เคส';
        openBtn.textContent = '↗';
        openBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (item.url) {
            window.open(item.url, '_blank', 'noopener');
          }
        });

        const copyUrlBtn = document.createElement('button');
        copyUrlBtn.type = 'button';
        copyUrlBtn.className = 'tts-icon-btn tts-icon-btn-text';
        copyUrlBtn.title = 'คัดลอกเฉพาะลิงก์';
        copyUrlBtn.textContent = 'URL';
        copyUrlBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!item.url) return;
          const copied = await copyToClipboard(item.url);
          if (copied) {
            showToast(`คัดลอกเฉพาะลิงก์ ${item.setCode} แล้ว`, false);
          } else {
            showToast('ไม่สามารถคัดลอกลงคลิปบอร์ดได้', true);
          }
        });

        const refreshBtn = document.createElement('button');
        refreshBtn.type = 'button';
        refreshBtn.className = 'tts-icon-btn';
        refreshBtn.title = 'สร้างลิงก์ใหม่ (รีเฟรชสต็อก)';
        refreshBtn.textContent = '↻';
        refreshBtn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (isGenerating) return;
          refreshBtn.disabled = true;
          await handleCreateAndCopy(item.setCode, item.branchId, true, false);
          if (refreshBtn.isConnected) refreshBtn.disabled = false;
        });

        actions.appendChild(openBtn);
        actions.appendChild(copyUrlBtn);
        actions.appendChild(refreshBtn);

        row.appendChild(main);
        row.appendChild(actions);

        row.addEventListener('click', async () => {
          if (!item.message) return;
          const copied = await copyToClipboard(buildAdmetaCaseCopyText(item));
          if (copied) {
            showToast(`คัดลอกลิงก์เลือกเคส ${item.setCode} แล้ว (จากแคช · เหลือ ${getDaysLeft(item)} วัน)`, false);
          } else {
            showToast('ไม่สามารถคัดลอกลงคลิปบอร์ดได้', true);
          }
        });

        cacheList.appendChild(row);
      }

      if (popup.isConnected) {
        positionZaapiPopover(popup, anchorBtn);
      }
    }

    document.body.appendChild(popup);
    activePopup = popup;
    activePopupRefreshCache = renderCacheItems;
    activePopupUpdateBranch = () => {
      branchPill.textContent = formatBranchWithPrefix(caseBranchId);
    };

    renderCacheItems();
    refreshCacheState();
    positionZaapiPopover(popup, anchorBtn);

    setTimeout(() => {
      if (popup.isConnected) setInput.focus();
    }, 30);
  }

  function clampDockPosition(dock) {
    if (!savedPos) return;
    const rect = dock.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    const left = Math.max(8, Math.min(maxLeft, savedPos.left));
    const top = Math.max(8, Math.min(maxTop, savedPos.top));
    dock.style.left = `${Math.round(left)}px`;
    dock.style.top = `${Math.round(top)}px`;
    dock.style.right = 'auto';
    dock.style.bottom = 'auto';
  }

  function renderDock() {
    if (!document.body || !isDockEnabled) return;
    let dock = document.getElementById(DOCK_ID);
    if (dock) return;

    dock = document.createElement('div');
    dock.id = DOCK_ID;
    dock.className = 'tts-zaapi-dock';

    const handle = document.createElement('span');
    handle.className = 'tts-zaapi-drag-handle';
    handle.title = 'ลากเพื่อย้ายตำแหน่ง';
    handle.textContent = '⋮⋮';

    const caseBtn = document.createElement('button');
    caseBtn.type = 'button';
    caseBtn.className = 'tts-zaapi-main-btn';

    const btnText = document.createElement('span');
    btnText.textContent = 'เลือกเคส';
    const countBadge = document.createElement('span');
    countBadge.className = 'tts-zaapi-dock-count';
    countBadge.style.display = 'none';
    dockCountBadgeEl = countBadge;

    caseBtn.appendChild(btnText);
    caseBtn.appendChild(countBadge);

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'tts-zaapi-toggle-btn';
    collapseBtn.title = 'ยุบปุ่ม';
    collapseBtn.textContent = '−';

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'tts-zaapi-mini-btn';
    expandBtn.title = 'กางปุ่มเลือกเคส (ลากย้ายได้)';
    expandBtn.textContent = 'เคส';

    function applyCollapsedUI() {
      dock.classList.toggle('is-collapsed', isCollapsed);
      if (isCollapsed) closePopup();
      if (savedPos) clampDockPosition(dock);
    }

    function setCollapsed(next) {
      isCollapsed = Boolean(next);
      applyCollapsedUI();
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.set({ [STORAGE_COLLAPSED_KEY]: isCollapsed });
      }
    }

    let dragState = null;
    let suppressNextClick = false;

    dock.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const rect = dock.getBoundingClientRect();
      dragState = {
        startX: e.clientX,
        startY: e.clientY,
        origLeft: rect.left,
        origTop: rect.top,
        moved: false
      };
    });

    document.addEventListener('mousemove', (e) => {
      if (!dragState) return;
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      if (!dragState.moved && Math.hypot(dx, dy) > 4) {
        dragState.moved = true;
        dock.classList.add('is-dragging');
        closePopup();
      }
      if (dragState.moved) {
        const rect = dock.getBoundingClientRect();
        const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
        const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
        const nextLeft = Math.max(8, Math.min(maxLeft, dragState.origLeft + dx));
        const nextTop = Math.max(8, Math.min(maxTop, dragState.origTop + dy));
        dock.style.left = `${Math.round(nextLeft)}px`;
        dock.style.top = `${Math.round(nextTop)}px`;
        dock.style.right = 'auto';
        dock.style.bottom = 'auto';
        savedPos = { left: Math.round(nextLeft), top: Math.round(nextTop) };
      }
    });

    document.addEventListener('mouseup', () => {
      if (!dragState) return;
      const wasMoved = dragState.moved;
      dragState = null;
      dock.classList.remove('is-dragging');
      if (wasMoved) {
        suppressNextClick = true;
        setTimeout(() => {
          suppressNextClick = false;
        }, 60);
        if (savedPos && typeof chrome !== 'undefined' && chrome.storage?.local) {
          chrome.storage.local.set({ [STORAGE_POS_KEY]: savedPos });
        }
      }
    });

    caseBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (suppressNextClick) return;
      openCasePopover(caseBtn);
    });

    collapseBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (suppressNextClick) return;
      setCollapsed(true);
    });

    expandBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (suppressNextClick) return;
      setCollapsed(false);
    });

    dock.appendChild(handle);
    dock.appendChild(caseBtn);
    dock.appendChild(collapseBtn);
    dock.appendChild(expandBtn);
    document.body.appendChild(dock);

    if (savedPos) {
      clampDockPosition(dock);
    }
    applyCollapsedUI();
    updateDockCountBadge(cachedItems.length);
  }

  document.addEventListener('mousedown', (e) => {
    if (!activePopup) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target && (activePopup.contains(target) || target.closest(`#${DOCK_ID}`))) return;
    closePopup();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activePopup) closePopup();
  });

  window.addEventListener('resize', () => {
    closePopup();
    const dock = document.getElementById(DOCK_ID);
    if (dock && savedPos) clampDockPosition(dock);
  });

  function init() {
    let syncHasBranch = false;
    let syncHasMsgTpl = false;

    const loadLocalState = () => {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get(
          [STORAGE_POS_KEY, STORAGE_COLLAPSED_KEY, 'admetaCaseBranch', CASE_MSG_TEMPLATE_STORAGE_KEY],
          (items) => {
            if (!chrome.runtime?.lastError && items) {
              if (
                items[STORAGE_POS_KEY] &&
                typeof items[STORAGE_POS_KEY].left === 'number' &&
                typeof items[STORAGE_POS_KEY].top === 'number'
              ) {
                savedPos = items[STORAGE_POS_KEY];
              }
              if (typeof items[STORAGE_COLLAPSED_KEY] === 'boolean') {
                isCollapsed = items[STORAGE_COLLAPSED_KEY];
              }
              if (!syncHasBranch && items.admetaCaseBranch) {
                caseBranchId = String(items.admetaCaseBranch);
              }
              if (!syncHasMsgTpl && typeof items[CASE_MSG_TEMPLATE_STORAGE_KEY] === 'string') {
                caseMessageTemplate = items[CASE_MSG_TEMPLATE_STORAGE_KEY];
              }
            }
            if (isDockEnabled) renderDock();
            else removeDock();
            refreshCacheState();
          }
        );
      } else if (isDockEnabled) {
        renderDock();
        refreshCacheState();
      }
    };

    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      chrome.storage.sync.get([STORAGE_SHOW_DOCK_KEY, 'admetaCaseBranch', CASE_MSG_TEMPLATE_STORAGE_KEY], (syncItems) => {
        if (!chrome.runtime?.lastError && syncItems) {
          isDockEnabled = syncItems[STORAGE_SHOW_DOCK_KEY] !== false;
          if (syncItems.admetaCaseBranch) {
            caseBranchId = String(syncItems.admetaCaseBranch);
            syncHasBranch = true;
          }
          if (typeof syncItems[CASE_MSG_TEMPLATE_STORAGE_KEY] === 'string') {
            caseMessageTemplate = syncItems[CASE_MSG_TEMPLATE_STORAGE_KEY];
            syncHasMsgTpl = true;
          }
        }
        loadLocalState();
      });

      chrome.storage.onChanged?.addListener((changes, areaName) => {
        if (areaName === 'sync') {
          if (changes[STORAGE_SHOW_DOCK_KEY]) {
            isDockEnabled = changes[STORAGE_SHOW_DOCK_KEY].newValue !== false;
            if (isDockEnabled) renderDock();
            else removeDock();
          }
          if (changes.admetaCaseBranch) {
            caseBranchId = String(changes.admetaCaseBranch.newValue || DEFAULT_ADMETA_CASE_BRANCH);
            if (activePopupUpdateBranch) activePopupUpdateBranch();
          }
          if (changes[CACHE_TTL_STORAGE_KEY]) {
            cacheTtlDays = normalizeTtlDays(changes[CACHE_TTL_STORAGE_KEY].newValue);
            refreshCacheState();
          }
          if (changes[CASE_MSG_TEMPLATE_STORAGE_KEY]) {
            caseMessageTemplate =
              typeof changes[CASE_MSG_TEMPLATE_STORAGE_KEY].newValue === 'string'
                ? changes[CASE_MSG_TEMPLATE_STORAGE_KEY].newValue
                : '';
          }
        } else if (areaName === 'local') {
          if (changes[CACHE_STORAGE_KEY] || changes[CACHE_TTL_STORAGE_KEY]) {
            if (changes[CACHE_TTL_STORAGE_KEY]) {
              cacheTtlDays = normalizeTtlDays(changes[CACHE_TTL_STORAGE_KEY].newValue);
            }
            refreshCacheState();
          }
          if (changes.admetaCaseBranch) {
            caseBranchId = String(changes.admetaCaseBranch.newValue || DEFAULT_ADMETA_CASE_BRANCH);
            if (activePopupUpdateBranch) activePopupUpdateBranch();
          }
          if (changes[CASE_MSG_TEMPLATE_STORAGE_KEY]) {
            caseMessageTemplate =
              typeof changes[CASE_MSG_TEMPLATE_STORAGE_KEY].newValue === 'string'
                ? changes[CASE_MSG_TEMPLATE_STORAGE_KEY].newValue
                : '';
          }
        }
      });
    } else {
      loadLocalState();
    }
  }

  if (document.body) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  }
})();
