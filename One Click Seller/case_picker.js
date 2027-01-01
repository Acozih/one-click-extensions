(() => {
  'use strict';

  if (/^\/case-picker\/(s|set)\//i.test(window.location.pathname || '')) {
    return;
  }

  const MAX_PENDING_AGE_MS = 30000;

  function normalizeText(str) {
    return (str || '').replace(/✓/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.classList.contains('hidden')) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    const st = window.getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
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

  function findOpenModalContainer() {
    // 1. เช็ก Modal เดิม #ihcFreeZoneModal ก่อน
    const legacy = document.getElementById('ihcFreeZoneModal');
    if (legacy && isVisible(legacy) && legacy.querySelector('#ihcFreeZoneOptions .fz-opt')) {
      return legacy;
    }

    // 2. สำรองสำหรับหน้า React/SPA บน admeta.me/case-picker ที่มีปุ่ม "ยืนยันและดูเคส"
    const buttons = document.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt === 'ยืนยันและดูเคส' || txt === 'ยืนยัน') {
        let cur = btn.parentElement;
        for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
          const ct = cur.textContent || '';
          if (ct.includes('ZONE D') && ct.includes('ZONE C') && ct.includes('ZONE A') && ct.includes('ZONE B')) {
            return cur;
          }
          cur = cur.parentElement;
        }
      }
    }
    return null;
  }

  function findConfirmButton(modal) {
    const primary = modal.querySelector('button.fz-btn-primary');
    if (primary && isVisible(primary)) return primary;
    const buttons = modal.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt === 'ยืนยันและดูเคส' || txt === 'ยืนยัน') return btn;
    }
    return null;
  }

  async function autoSelectZoneInModal() {
    const targetZone = await getTargetZone();
    if (!targetZone) return;
    const targetNorm = normalizeText(targetZone);

    // รอจนกว่า Modal เลือก ZONE จะเปิดขึ้นมาจริง (สูงสุด ~15 วินาที)
    let modal = null;
    for (let i = 0; i < 50; i++) {
      modal = findOpenModalContainer();
      if (modal) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!modal) return;

    // 1. หาปุ่มตัวเลือก ZONE ทั้งหมดภายใน Modal
    let optBtns = Array.from(modal.querySelectorAll('#ihcFreeZoneOptions .fz-opt')).filter(isVisible);
    if (optBtns.length === 0) {
      optBtns = Array.from(modal.querySelectorAll('button, label, [role="radio"], [role="button"]')).filter((el) => {
        if (!isVisible(el)) return false;
        const t = normalizeText(el.textContent);
        return t === 'ZONE D' || t === 'ZONE C' || t === 'ZONE A' || t === 'ZONE B';
      });
    }

    let matchedTarget = false;
    for (const btn of optBtns) {
      const btnZone = normalizeText(btn.getAttribute('data-fz') || btn.dataset?.fz || btn.textContent);
      const isSelected =
        btn.classList.contains('is-selected') ||
        btn.getAttribute('aria-pressed') === 'true' ||
        btn.getAttribute('aria-checked') === 'true';
      if (btnZone === targetNorm) {
        matchedTarget = true;
        if (!isSelected) btn.click();
      } else if (isSelected) {
        btn.click();
      }
    }
    if (!matchedTarget) return;

    clearPendingZone();

    // 2. รอให้ UI อัปเดตสถานะติ๊กถูก แล้วกดปุ่ม "ยืนยันและดูเคส" ให้อัตโนมัติ
    await new Promise((r) => setTimeout(r, 300));
    const confirmBtn = findConfirmButton(modal);
    if (confirmBtn) {
      confirmBtn.click();
    }
  }

  autoSelectZoneInModal();
})();
