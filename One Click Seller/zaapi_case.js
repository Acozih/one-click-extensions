(() => {
  'use strict';

  const DOCK_ID = 'tts-zaapi-case-dock';
  const STORAGE_POS_KEY = 'zaapiCaseDockPos';
  const STORAGE_COLLAPSED_KEY = 'zaapiCaseDockCollapsed';
  const STORAGE_SHOW_DOCK_KEY = 'showZaapiCaseDock';
  const CASE_PICKER_URL = 'https://sites.google.com/view/ihc-case-setpc';
  const CASE_ZONES = ['ZONE D', 'ZONE C', 'ZONE A', 'ZONE B'];
  const CASE_COPY_TEXT_BY_ZONE = {
    'ZONE D':
      'ลิงค์เคส >> sites.google.com/view/ihc-case-setpc\n\nZONE เคส D เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE C':
      'ลิงค์เคส >> sites.google.com/view/ihc-case-setpc\n\nZONE เคส D + C เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE A':
      'ลิงค์เคส >> sites.google.com/view/ihc-case-setpc\n\nZONE เคส D + C + A เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE B':
      'ลิงค์เคส >> sites.google.com/view/ihc-case-setpc\n\nZONE เคส D + C + A + B เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม'
  };

  let activePopup = null;
  let copyTimer = null;
  let isCollapsed = false;
  let isDockEnabled = true;
  let savedPos = null;

  function removeDock() {
    closePopup();
    const dock = document.getElementById(DOCK_ID);
    if (dock) dock.remove();
  }

  function closePopup() {
    if (activePopup) {
      activePopup.remove();
      activePopup = null;
    }
  }

  async function copyMessage(text, feedbackBtn) {
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try {
        ta.focus();
        ta.select();
        copied = Boolean(document.execCommand('copy'));
      } catch {
        copied = false;
      } finally {
        ta.remove();
      }
    }

    if (!copied || !feedbackBtn) return;
    if (copyTimer) clearTimeout(copyTimer);
    if (!feedbackBtn.dataset.origLabel) {
      feedbackBtn.dataset.origLabel = feedbackBtn.textContent;
    }
    feedbackBtn.textContent = 'คัดลอกแล้ว ✓';
    feedbackBtn.classList.add('tts-copied');
    copyTimer = setTimeout(() => {
      if (feedbackBtn.dataset.origLabel) {
        feedbackBtn.textContent = feedbackBtn.dataset.origLabel;
      }
      feedbackBtn.classList.remove('tts-copied');
      copyTimer = null;
    }, 1200);
  }

  function openZonePopup(anchorBtn) {
    if (activePopup) {
      closePopup();
      return;
    }

    const popup = document.createElement('div');
    popup.className = 'tts-zone-popup';
    popup.addEventListener('mousedown', (e) => e.stopPropagation());
    popup.addEventListener('click', (e) => e.stopPropagation());

    const title = document.createElement('div');
    title.className = 'tts-zone-popup-title';
    title.textContent = 'คลิก 1 ครั้ง=เลือก / คลิกซ้ำ=เปิดเว็บ';
    popup.appendChild(title);

    let selectedZone = null;
    const zoneButtons = [];

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'tts-zone-copy-single';
    copyBtn.textContent = 'คัดลอกข้อความ';
    copyBtn.disabled = true;

    const grid = document.createElement('div');
    grid.className = 'tts-zone-grid';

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
        for (const item of zoneButtons) {
          item.btn.classList.toggle('tts-zone-active', item.zone === selectedZone);
        }
        copyBtn.disabled = false;
        copyBtn.textContent = `คัดลอกข้อความ (${selectedZone})`;
      });
      zoneButtons.push({ zone, btn: zBtn });
      grid.appendChild(zBtn);
    }
    popup.appendChild(grid);

    const divider = document.createElement('div');
    divider.className = 'tts-zone-divider';
    popup.appendChild(divider);

    copyBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!selectedZone) return;
      const msg = CASE_COPY_TEXT_BY_ZONE[selectedZone];
      if (msg) {
        copyMessage(msg, anchorBtn);
      }
      closePopup();
    });
    popup.appendChild(copyBtn);

    document.body.appendChild(popup);

    const rect = anchorBtn.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    let top = rect.top - popupRect.height - 8;
    if (top < 8) top = rect.bottom + 8;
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
    activePopup = popup;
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
    caseBtn.textContent = 'เลือกเคส';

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

    // ลากย้ายตำแหน่งได้ทั้งตอนกางและตอนยุบ (แยกการลาก > 4px ออกจากการคลิก)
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
      openZonePopup(caseBtn);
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
    const startWithStorage = () => {
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get([STORAGE_POS_KEY, STORAGE_COLLAPSED_KEY], (items) => {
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
          }
          if (isDockEnabled) renderDock();
          else removeDock();
        });
      } else if (isDockEnabled) {
        renderDock();
      }
    };

    if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
      chrome.storage.sync.get({ [STORAGE_SHOW_DOCK_KEY]: true }, (syncItems) => {
        if (!chrome.runtime?.lastError && syncItems) {
          isDockEnabled = syncItems[STORAGE_SHOW_DOCK_KEY] !== false;
        }
        startWithStorage();
      });

      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'sync' || !changes[STORAGE_SHOW_DOCK_KEY]) return;
        isDockEnabled = changes[STORAGE_SHOW_DOCK_KEY].newValue !== false;
        if (isDockEnabled) renderDock();
        else removeDock();
      });
    } else {
      startWithStorage();
    }
  }

  if (document.body) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  }
})();
