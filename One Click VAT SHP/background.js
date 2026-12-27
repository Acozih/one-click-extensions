'use strict';
importScripts('bg_update_badge.js');

const FB_THREAD_ID = '3934988399905257';
const FB_CHAT_URL = `https://www.facebook.com/messages/t/${FB_THREAD_ID}`;
const MESSENGER_CHAT_URL = `https://www.messenger.com/t/${FB_THREAD_ID}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function waitForTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
    };

    const onUpdated = (updatedTabId, changeInfo) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        settled = true;
        cleanup();
        resolve();
      }
    };

    const onRemoved = (removedTabId) => {
      if (removedTabId === tabId && !settled) {
        settled = true;
        cleanup();
        reject(new Error('แท็บแชท Facebook ถูกปิดก่อนส่งเสร็จ'));
      }
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cleanup();
        // ลองดำเนินการต่อแม้บาง resource ในหน้าจะยังโหลดไม่ครบ
        resolve();
      }
    }, timeoutMs);

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);

    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error(chrome.runtime.lastError.message));
        }
        return;
      }
      if (tab && tab.status === 'complete' && !settled) {
        settled = true;
        cleanup();
        resolve();
      }
    });
  });
}

async function prepareFbChatTab() {
  const tabs = await chrome.tabs.query({
    url: [
      '*://www.facebook.com/messages/*',
      '*://facebook.com/messages/*',
      '*://www.messenger.com/*',
      '*://messenger.com/*'
    ]
  });

  // กรณีที่ 1: มีแท็บเปิดห้อง Admin x บัญชี ค้างไว้อยู่แล้ว -> ใช้แท็บนั้นตรงๆ
  const exactTab = tabs.find(t => t.url && t.url.includes(FB_THREAD_ID));
  if (exactTab) {
    if (exactTab.discarded) {
      await chrome.tabs.reload(exactTab.id);
      await waitForTabComplete(exactTab.id);
    } else if (exactTab.status !== 'complete') {
      await waitForTabComplete(exactTab.id);
    }
    return { tabId: exactTab.id, createdTemp: false, restoreUrl: null };
  }

  // กรณีที่ 2: มีแท็บ Messenger เปิดห้องอื่นอยู่แล้ว -> สลับไปส่งแล้วสลับกลับห้องเดิม (ไม่เปิดแท็บใหม่)
  const existingMessenger =
    tabs.find(t => t.url && t.url.includes('facebook.com/messages/')) ||
    tabs.find(t => t.url && t.url.includes('messenger.com/'));

  if (existingMessenger) {
    const originalUrl = existingMessenger.url;
    const isMessengerDotCom = originalUrl.includes('messenger.com/');
    const targetUrl = isMessengerDotCom ? MESSENGER_CHAT_URL : FB_CHAT_URL;

    await chrome.tabs.update(existingMessenger.id, { url: targetUrl });
    await waitForTabComplete(existingMessenger.id);
    await sleep(400);
    return { tabId: existingMessenger.id, createdTemp: false, restoreUrl: originalUrl };
  }

  // กรณีที่ 3: ยังไม่ได้เปิด Messenger เลย -> เปิดแท็บเบื้องหลังชั่วคราวแล้วปิดให้หลังส่งเสร็จ
  const newTab = await chrome.tabs.create({
    url: FB_CHAT_URL,
    active: false
  });
  await waitForTabComplete(newTab.id);
  return { tabId: newTab.id, createdTemp: true, restoreUrl: null };
}

async function sendToFbTab(tabId, text) {
  const payload = {
    type: 'FB_PASTE_AND_SEND',
    threadId: FB_THREAD_ID,
    text
  };

  try {
    return await chrome.tabs.sendMessage(tabId, payload);
  } catch (err) {
    // กรณีแท็บ Facebook เปิดค้างไว้ก่อนโหลด/รีโหลด Extension ให้ inject script เข้าไปก่อน
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['fb_content.js']
    });
    return await chrome.tabs.sendMessage(tabId, payload);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'OPEN_ORDER_TAB' && message.url) {
    const createOpts = { url: message.url, active: true };
    if (sender && sender.tab) {
      createOpts.openerTabId = sender.tab.id;
      if (typeof sender.tab.windowId === 'number') {
        createOpts.windowId = sender.tab.windowId;
      }
      if (typeof sender.tab.index === 'number') {
        createOpts.index = sender.tab.index + 1;
      }
    }
    chrome.tabs.create(createOpts, (tab) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ ok: true, tabId: tab ? tab.id : null });
      }
    });
    return true;
  }

  if (message.type === 'CLOSE_CURRENT_TAB') {
    const tabId = sender && sender.tab ? sender.tab.id : null;
    const openerTabId = sender && sender.tab ? sender.tab.openerTabId : null;
    if (!tabId) {
      sendResponse({ ok: false, error: 'ไม่พบ tabId สำหรับปิดแท็บ' });
      return false;
    }

    (async () => {
      try {
        await chrome.tabs.remove(tabId);

        let targetTab = null;
        if (typeof openerTabId === 'number') {
          try {
            targetTab = await chrome.tabs.get(openerTabId);
          } catch (_) {
            targetTab = null;
          }
        }

        // สำรอง: หากไม่พบ openerTabId ให้หาแท็บหน้ารายการคำสั่งซื้อ Shopee ที่เปิดค้างอยู่
        if (!targetTab) {
          const shopeeTabs = await chrome.tabs.query({
            url: ['*://seller.shopee.co.th/portal/sale/order*']
          });
          targetTab = shopeeTabs.find(t => t.url && /\/portal\/sale\/order(\?|$)/.test(t.url)) || null;
        }

        if (targetTab) {
          await chrome.tabs.update(targetTab.id, { active: true });
          if (typeof targetTab.windowId === 'number') {
            await chrome.windows.update(targetTab.windowId, { focused: true });
          }
        }

        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err && err.message ? err.message : String(err)
        });
      }
    })();
    return true;
  }

  if (message.type !== 'SEND_TO_FB_CHAT') return false;

  (async () => {
    let tabInfo = null;
    try {
      tabInfo = await prepareFbChatTab();
      const result = await sendToFbTab(tabInfo.tabId, message.text);

      if (result && result.ok) {
        // รอให้ Messenger ส่งข้อมูลผ่าน WebSocket เสร็จเรียบร้อยก่อนสลับกลับหรือปิดแท็บชั่วคราว
        if (tabInfo.restoreUrl) {
          await sleep(1200);
          try {
            await chrome.tabs.update(tabInfo.tabId, { url: tabInfo.restoreUrl });
          } catch (_) {
            // ignore หากผู้ใช้ปิดแท็บไปก่อน
          }
        } else if (tabInfo.createdTemp) {
          await sleep(1500);
          try {
            await chrome.tabs.remove(tabInfo.tabId);
          } catch (_) {
            // ignore หากแท็บถูกปิดไปแล้ว
          }
        }
        sendResponse({ ok: true });
      } else {
        // หากส่งไม่สำเร็จในแท็บที่สลับมาจากห้องอื่น ให้สลับกลับห้องเดิมให้ด้วย
        if (tabInfo && tabInfo.restoreUrl) {
          try {
            await chrome.tabs.update(tabInfo.tabId, { url: tabInfo.restoreUrl });
          } catch (_) {
            // ignore
          }
        }
        sendResponse({
          ok: false,
          error: (result && result.error) || 'ไม่สามารถส่งข้อความในแชท Facebook ได้'
        });
      }
    } catch (err) {
      if (tabInfo && tabInfo.restoreUrl) {
        try {
          await chrome.tabs.update(tabInfo.tabId, { url: tabInfo.restoreUrl });
        } catch (_) {
          // ignore
        }
      }
      sendResponse({
        ok: false,
        error: err && err.message ? err.message : String(err)
      });
    }
  })();

  return true; // คง channel ไว้สำหรับ async sendResponse
});
