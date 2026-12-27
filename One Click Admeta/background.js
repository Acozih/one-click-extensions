'use strict';
importScripts('bg_update_badge.js');

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.type === 'CLOSE_CURRENT_TAB' && sender?.tab?.id) {
    chrome.tabs.remove(sender.tab.id, () => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ ok: true });
      }
    });
    return true;
  }
});
