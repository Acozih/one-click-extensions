// ==================== ตัวรันหลักและตัวเชื่อม Event ข้ามโมดูล (v2.17) ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});
  const STORAGE_KEYS = IHC.STORAGE_KEYS || {
    PENDING_AUTO_PASTE: 'pendingChatAutoPaste',
    AUTO_PASTE_STATUS: 'chatAutoPasteStatus',
    COMPLETED_ORDERS_MAP: 'completedChatOrdersMap',
    ACTIVE_FORM_TAB: 'activeIhcFormTab'
  };

  function isSupportedSite() {
    const host = (window.location?.hostname || '').toLowerCase();
    const pathname = (window.location?.pathname || '').toLowerCase();
    const supportedHosts = [
      'zaapi.com',
      '203.154.70.194',
      '203.154.78.194',
      'ihavecpu.com',
      'ihavecpu.co.th',
      'localhost',
      '127.0.0.1',
      'seller.shopee.co.th',
      'sellercenter.lazada.co.th',
      'seller-th.tiktok.com'
    ];
    if (
      supportedHosts.some(h => host === h || host.endsWith('.' + h)) ||
      host.split('.').includes('ihavecpu')
    ) {
      return true;
    }
    return pathname.includes('/sale-order') || pathname.includes('/tickets');
  }

  if (!isSupportedSite()) {
    return;
  }

  let debounceTimer = null;

  function runExtensionLoop() {
    try {
      window.IHC_EXT.zaapi?.manageChatCopyButton?.();
      window.IHC_EXT.formFiller?.manageFormPasteButton?.();
      window.IHC_EXT.formFiller?.checkAndRunPendingAutoPaste?.();
    } catch (err) {
      console.error('Extension loop error:', err);
    }
  }

  function scheduleExtensionUpdate(delayMs = 350) {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      runExtensionLoop();
    }, delayMs);
  }

  function isHelperUiMutation(mutation) {
    const helperBoxes = [
      document.getElementById('chat-order-helper-box'),
      document.getElementById('chat-form-paste-box'),
      document.getElementById('erp-iu-summary-card')
    ].filter(Boolean);
    if (helperBoxes.length === 0) return false;
    const isInHelper = (node) =>
      helperBoxes.some(box => node === box || (typeof box.contains === 'function' && box.contains(node))) ||
      Boolean(node?.getAttribute?.('data-oc-sb-open-btn') || node?.closest?.('[data-oc-sb-open-btn]'));
    const target = mutation?.target;
    if (target && isInHelper(target)) {
      return true;
    }
    const nodes = [...Array.from(mutation?.addedNodes || []), ...Array.from(mutation?.removedNodes || [])];
    return nodes.length > 0 && nodes.every(isInHelper);
  }

  IHC.runExtensionLoop = runExtensionLoop;
  IHC.scheduleExtensionUpdate = scheduleExtensionUpdate;

  if (!window.__IHC_EXT_BOOTSTRAPPED__) {
    window.__IHC_EXT_BOOTSTRAPPED__ = true;

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;

        if (changes[STORAGE_KEYS.PENDING_AUTO_PASTE]?.newValue) {
          window.IHC_EXT.formFiller?.checkAndRunPendingAutoPaste?.();
        }
        if (changes[STORAGE_KEYS.AUTO_PASTE_STATUS]?.newValue) {
          window.IHC_EXT.zaapi?.updateChatAutoPasteStatusUI?.(
            changes[STORAGE_KEYS.AUTO_PASTE_STATUS].newValue
          );
        }
        if (Object.prototype.hasOwnProperty.call(changes, STORAGE_KEYS.COMPLETED_ORDERS_MAP)) {
          window.IHC_EXT.zaapi?.refreshCompletedBadges?.();
        }
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        window.IHC_EXT.formFiller?.markActiveFormTab?.(true);
        window.IHC_EXT.formFiller?.checkAndRunPendingAutoPaste?.();
        scheduleExtensionUpdate(150);
      }
    });

    if (typeof window.addEventListener === 'function') {
      window.addEventListener('focus', () => {
        window.IHC_EXT.formFiller?.markActiveFormTab?.(true);
        window.IHC_EXT.formFiller?.checkAndRunPendingAutoPaste?.();
      });
      window.addEventListener('mousedown', () => {
        window.IHC_EXT.formFiller?.markActiveFormTab?.(false);
      }, { passive: true });
      window.addEventListener('keydown', () => {
        window.IHC_EXT.formFiller?.markActiveFormTab?.(false);
      }, { passive: true });
    }

    // ใช้ MutationObserver แบบ Debounce เพื่อให้เปลี่ยนแชทแล้วปุ่มอัปเดตทันทีและลดการใช้ CPU
    if (typeof MutationObserver === 'function' && document.body) {
      const observer = new MutationObserver((mutations) => {
        const hasRelevantMutation = mutations.some(m => !isHelperUiMutation(m));
        if (hasRelevantMutation) {
          scheduleExtensionUpdate(350);
        }
      });
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: false
      });
      IHC.domObserver = observer;
    }

    // Safety heartbeat ความถี่ต่ำ (4 วินาที) เผื่อกรณีเปลี่ยนหน้าแบบไม่มี DOM mutation
    IHC.loopIntervalId = setInterval(runExtensionLoop, 4000);
    window.IHC_EXT.formFiller?.markActiveFormTab?.(true);
    runExtensionLoop();
  }
})();
