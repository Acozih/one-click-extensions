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

let popoutWindowId = null;
const POPOUT_BOUNDS_KEY = 'oczPopoutWindowBounds';

function savePopoutBounds(win) {
  if (!win || !Number.isFinite(win.width) || !Number.isFinite(win.height)) return;
  const bounds = {
    left: Number.isFinite(win.left) ? Math.round(win.left) : undefined,
    top: Number.isFinite(win.top) ? Math.round(win.top) : undefined,
    width: Math.max(360, Math.min(800, Math.round(win.width))),
    height: Math.max(520, Math.min(1400, Math.round(win.height)))
  };
  try {
    chrome.storage.local.set({ [POPOUT_BOUNDS_KEY]: bounds });
  } catch (_) {}
}

if (chrome.windows?.onBoundsChanged) {
  chrome.windows.onBoundsChanged.addListener((win) => {
    if (win && win.id === popoutWindowId) {
      savePopoutBounds(win);
    }
  });
}

if (chrome.windows?.onRemoved) {
  chrome.windows.onRemoved.addListener((winId) => {
    if (winId === popoutWindowId) popoutWindowId = null;
  });
}

async function isPopoutWindowOpen() {
  if (popoutWindowId !== null) {
    try {
      const win = await chrome.windows.get(popoutWindowId);
      if (win) return true;
    } catch (_) {
      popoutWindowId = null;
    }
  }
  try {
    const popoutUrl = chrome.runtime.getURL('panel_window.html');
    const tabs = await chrome.tabs.query({ url: popoutUrl });
    if (tabs && tabs.length > 0) {
      popoutWindowId = tabs[0].windowId ?? null;
      return true;
    }
  } catch (_) {}
  return false;
}

async function findActiveZaapiTab() {
  const tabs = await chrome.tabs.query({ url: ['https://*.zaapi.com/*'] });
  if (!tabs || tabs.length === 0) return null;
  const sorted = [...tabs].sort((a, b) => {
    const activeDiff = Number(Boolean(b.active)) - Number(Boolean(a.active));
    if (activeDiff !== 0) return activeDiff;
    return (Number(b.lastAccessed) || 0) - (Number(a.lastAccessed) || 0);
  });
  return sorted[0];
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'OCZ_IS_POPOUT_OPEN') {
    (async () => {
      const open = await isPopoutWindowOpen();
      sendResponse({ open });
    })();
    return true;
  }

  if (msg.type === 'OCZ_OPEN_POPOUT_WINDOW') {
    (async () => {
      try {
        if (popoutWindowId !== null) {
          try {
            const win = await chrome.windows.get(popoutWindowId);
            if (win) {
              await chrome.windows.update(popoutWindowId, { focused: true });
              sendResponse({ ok: true, reused: true });
              return;
            }
          } catch (_) {
            popoutWindowId = null;
          }
        }
        let savedBounds = null;
        try {
          const data = await chrome.storage.local.get(POPOUT_BOUNDS_KEY);
          savedBounds = data?.[POPOUT_BOUNDS_KEY] || null;
        } catch (_) {}

        const createOpts = {
          url: chrome.runtime.getURL('panel_window.html'),
          type: 'popup',
          width: Number.isFinite(savedBounds?.width) ? Math.max(360, savedBounds.width) : 406,
          height: Number.isFinite(savedBounds?.height) ? Math.max(520, savedBounds.height) : 780,
          focused: true
        };
        if (Number.isFinite(savedBounds?.left)) createOpts.left = savedBounds.left;
        if (Number.isFinite(savedBounds?.top)) createOpts.top = savedBounds.top;

        let created = null;
        try {
          created = await chrome.windows.create(createOpts);
        } catch (_) {
          // กรณีถอดจอที่ 2 ออกแล้วพิกัดเก่าอยู่นอกจอ → เปิดด้วยตำแหน่งปกติแทน
          created = await chrome.windows.create({
            url: chrome.runtime.getURL('panel_window.html'),
            type: 'popup',
            width: 406,
            height: 780,
            focused: true
          });
        }
        popoutWindowId = created?.id ?? null;
        if (created) savePopoutBounds(created);
        sendResponse({ ok: true, reused: false, windowId: popoutWindowId });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'เปิดหน้าต่างแยกไม่สำเร็จ' });
      }
    })();
    return true;
  }

  if (msg.type === 'OCZ_PULL_FROM_ZAAPI' || msg.type === 'OCZ_INSERT_INTO_ZAAPI' || msg.type === 'OCZ_LIST_ZAAPI_MESSAGES') {
    (async () => {
      try {
        const zTab = await findActiveZaapiTab();
        if (!zTab) {
          sendResponse({ ok: false, error: 'ไม่พบแท็บ Zaapi ที่เปิดอยู่' });
          return;
        }
        const resp = await chrome.tabs.sendMessage(zTab.id, msg);
        sendResponse(resp || { ok: false });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'เชื่อมต่อแท็บ Zaapi ไม่สำเร็จ' });
      }
    })();
    return true;
  }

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
