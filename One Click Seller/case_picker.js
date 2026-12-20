(() => {
  'use strict';

  const MAX_PENDING_AGE_MS = 30000;

  function normalizeText(str) {
    return (str || '').replace(/\s+/g, ' ').trim().toUpperCase();
  }

  function getTargetZoneFromHash() {
    const hash = window.location.hash || '';
    const match = hash.match(/(?:^#|&)tts_zone=([^&]+)/);
    if (!match) return null;
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return null;
    }
  }

  function getTargetZone() {
    return new Promise((resolve) => {
      const fromHash = getTargetZoneFromHash();
      if (fromHash) {
        resolve(fromHash);
        return;
      }
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get(['pendingCaseZone'], (items) => {
          if (chrome.runtime?.lastError || !items?.pendingCaseZone) {
            resolve(null);
            return;
          }
          const { zone, ts } = items.pendingCaseZone;
          if (zone && ts && Date.now() - ts <= MAX_PENDING_AGE_MS) {
            resolve(zone);
          } else {
            resolve(null);
          }
        });
      } else {
        resolve(null);
      }
    });
  }

  function clearPendingZone() {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.remove(['pendingCaseZone']);
    }
    if (getTargetZoneFromHash()) {
      try {
        history.replaceState(history.state, '', window.location.pathname + window.location.search);
      } catch {}
    }
  }

  function isModalOpen(modal) {
    if (!modal || !modal.isConnected) return false;
    if (modal.classList.contains('hidden')) return false;
    const st = window.getComputedStyle(modal);
    return st.display !== 'none' && st.visibility !== 'hidden';
  }

  async function autoSelectZoneInModal() {
    const targetZone = await getTargetZone();
    if (!targetZone) return;
    const targetNorm = normalizeText(targetZone);

    // รอจนกว่า Modal "#ihcFreeZoneModal" (ภาพที่ 2) จะเปิดขึ้นมาจริง (สูงสุด ~15 วินาที)
    let modal = null;
    for (let i = 0; i < 50; i++) {
      const m = document.getElementById('ihcFreeZoneModal');
      if (m && isModalOpen(m) && m.querySelector('#ihcFreeZoneOptions .fz-opt')) {
        modal = m;
        break;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!modal) return;

    // 1. เคลียร์ ZONE อื่นที่ถูกติ๊กค้างไว้ และติ๊กเฉพาะ ZONE ที่ผู้ใช้เลือก
    const optBtns = modal.querySelectorAll('#ihcFreeZoneOptions .fz-opt');
    let matchedTarget = false;
    for (const btn of optBtns) {
      const btnZone = normalizeText(btn.getAttribute('data-fz') || btn.dataset.fz || '');
      const isSelected = btn.classList.contains('is-selected') || btn.getAttribute('aria-pressed') === 'true';
      if (btnZone === targetNorm) {
        matchedTarget = true;
        if (!isSelected) btn.click();
      } else if (isSelected) {
        btn.click();
      }
    }
    if (!matchedTarget) return;

    clearPendingZone();

    // 2. รอให้ UI อัปเดตสถานะติ๊กถูก แล้วกดปุ่ม "ยืนยันและดูเคส" ใน Modal ให้อัตโนมัติ
    await new Promise((r) => setTimeout(r, 300));
    const confirmBtn = modal.querySelector('button.fz-btn-primary');
    if (confirmBtn) {
      confirmBtn.click();
    }
  }

  autoSelectZoneInModal();
})();
