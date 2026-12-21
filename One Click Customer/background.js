// ==================== One Click Customer Background Service Worker ====================
'use strict';

async function focusTab(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return;
    await chrome.tabs.update(tab.id, { active: true });
    if (Number.isInteger(tab.windowId)) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
  } catch (_) {}
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'OCC_PASTE_CUSTOMER_TO_OPEN_ADMETA') {
    (async () => {
      try {
        const tabs = await chrome.tabs.query({
          url: [
            'https://admeta.me/admin/spec-builder*',
            'https://admeta.me/admin/spec-diy*'
          ]
        });
        if (!tabs || tabs.length === 0) {
          sendResponse({ ok: false, notFound: true, error: 'ไม่พบแท็บ Admeta ที่เปิดอยู่' });
          return;
        }

        const sorted = [...tabs].sort((a, b) => {
          const activeDiff = Number(Boolean(b.active)) - Number(Boolean(a.active));
          if (activeDiff !== 0) return activeDiff;
          return (Number(b.lastAccessed) || 0) - (Number(a.lastAccessed) || 0);
        });
        const targetTab = sorted[0];

        await focusTab(targetTab.id);

        try {
          const fillResp = await chrome.tabs.sendMessage(targetTab.id, {
            type: 'OCC_FILL_ADMETA_CUSTOMER',
            customer: msg.customer || null
          });
          sendResponse(fillResp && typeof fillResp === 'object' ? fillResp : { ok: true, postalMatched: true });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err?.message || 'แท็บ Admeta ไม่ตอบสนอง (ลองกด F5 หน้า Admeta)'
          });
        }
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'ส่งข้อมูลไป Admeta ไม่สำเร็จ' });
      }
    })();
    return true;
  }

  return false;
});
