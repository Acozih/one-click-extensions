// ==================== One Click Zaapi Background Service Worker (v1.0.5) ====================
importScripts('bg_update_badge.js');
const ADMETA_SPEC_URL = 'https://admeta.me/admin/spec-builder-v2';

async function focusTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab && tab.windowId) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    await chrome.tabs.update(tabId, { active: true }).catch(() => {});
  } catch (_) {}
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'OCZ_OPEN_ADMETA_TAB') {
    (async () => {
      try {
        const tabs = await chrome.tabs.query({
          url: [
            'https://admeta.me/admin/spec-builder*',
            'https://admeta.me/admin/spec-diy*'
          ]
        });
        if (tabs && tabs.length > 0) {
          const sorted = [...tabs].sort((a, b) => (Number(b.lastAccessed) || 0) - (Number(a.lastAccessed) || 0));
          await focusTab(sorted[0].id);
          sendResponse({ ok: true, reused: true });
          return;
        }
        await chrome.tabs.create({ url: ADMETA_SPEC_URL, active: true });
        sendResponse({ ok: true, reused: false });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'เปิดหน้า Admeta ไม่สำเร็จ' });
      }
    })();
    return true;
  }

  if (msg.type === 'OCZ_PASTE_CUSTOMER_TO_OPEN_ADMETA') {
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

        let lastErr = null;
        for (const tab of sorted) {
          await focusTab(tab.id);
          try {
            const fillResp = await chrome.tabs.sendMessage(tab.id, {
              type: 'OCZ_FILL_ADMETA_CUSTOMER',
              customer: msg.customer || null,
              mode: msg.mode || 'all'
            });
            if (fillResp && fillResp.ok) {
              sendResponse(fillResp);
              return;
            }
            lastErr = fillResp || { ok: false, error: 'วางลง Admeta ไม่สำเร็จ' };
          } catch (err) {
            lastErr = {
              ok: false,
              error: err?.message || 'แท็บ Admeta ไม่ตอบสนอง (ลองกด F5 หน้า Admeta)'
            };
          }
        }

        sendResponse(lastErr || { ok: false, error: 'ไม่พบกล่องข้อมูลลูกค้าบนหน้า Admeta' });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'ส่งข้อมูลไป Admeta ไม่สำเร็จ' });
      }
    })();
    return true;
  }

  return false;
});
