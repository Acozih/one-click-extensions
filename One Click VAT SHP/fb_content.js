(() => {
  'use strict';

  if (window.__VAT_SHOPEE_FB_LOADED__) return;
  window.__VAT_SHOPEE_FB_LOADED__ = true;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isElementVisible(el) {
    if (!el) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function findMessageBox() {
    const selectors = [
      'div[role="main"] div[role="textbox"][contenteditable="true"][data-lexical-editor="true"]',
      'div[role="textbox"][contenteditable="true"][aria-label*="ข้อความ"]',
      'div[role="textbox"][contenteditable="true"][aria-label*="Message"]',
      'div[role="textbox"][contenteditable="true"][data-lexical-editor="true"]',
      'div[role="main"] div[role="textbox"][contenteditable="true"]'
    ];

    for (const sel of selectors) {
      const nodes = Array.from(document.querySelectorAll(sel));
      const match = nodes.find((el) => {
        const label = (el.getAttribute('aria-label') || '').toLowerCase();
        if (label.includes('ค้นหา') || label.includes('search')) return false;
        return isElementVisible(el) || el.isConnected;
      });
      if (match) return match;
    }
    return null;
  }

  async function waitForMessageBox(timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const box = findMessageBox();
      if (box) return box;
      await sleep(300);
    }
    return null;
  }

  function findSendButton() {
    const labels = [
      'กด Enter เพื่อส่ง',
      'กด enter เพื่อส่ง',
      'Press enter to send',
      'Press Enter to send',
      'ส่ง',
      'Send'
    ];

    const candidates = Array.from(
      document.querySelectorAll('div[role="button"][aria-label], button[aria-label]')
    );

    for (const targetLabel of labels) {
      const btn = candidates.find((el) => {
        const label = (el.getAttribute('aria-label') || '').trim();
        return label.toLowerCase() === targetLabel.toLowerCase();
      });
      if (btn) return btn;
    }

    return candidates.find((el) => {
      const label = (el.getAttribute('aria-label') || '').toLowerCase();
      return label.includes('เพื่อส่ง') || label.includes('to send');
    }) || null;
  }

  function getBoxText(box) {
    return (box.textContent || '').replace(/\u200B/g, '').trim();
  }

  function selectAllInBox(box) {
    box.focus();
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(box);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function pasteTextIntoBox(box, text) {
    selectAllInBox(box);

    // วิธีที่ 1: Synthetic ClipboardEvent('paste') — Lexical editor ของ Messenger รองรับข้อความหลายบรรทัดโดยตรง
    try {
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const pasteEvent = new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      box.dispatchEvent(pasteEvent);
    } catch (_) {
      // ไปวิธีสำรองด้านล่าง
    }

    await sleep(200);
    if (getBoxText(box).length > 0) return true;

    // วิธีที่ 2: beforeinput แบบ insertFromPaste
    try {
      selectAllInBox(box);
      const dt = new DataTransfer();
      dt.setData('text/plain', text);
      const beforeInput = new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertFromPaste',
        data: text,
        dataTransfer: dt
      });
      box.dispatchEvent(beforeInput);
    } catch (_) {
      // ไปวิธีสำรองด้านล่าง
    }

    await sleep(200);
    if (getBoxText(box).length > 0) return true;

    // วิธีที่ 3: execCommand('insertText')
    try {
      selectAllInBox(box);
      document.execCommand('insertText', false, text);
    } catch (_) {
      // ignore
    }

    await sleep(200);
    return getBoxText(box).length > 0;
  }

  function dispatchEnterKey(box) {
    box.focus();
    const opts = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true
    };
    box.dispatchEvent(new KeyboardEvent('keydown', opts));
    box.dispatchEvent(new KeyboardEvent('keypress', opts));
    box.dispatchEvent(new KeyboardEvent('keyup', opts));
  }

  async function pasteAndSend(threadId, text) {
    if (!window.location.href.includes(threadId)) {
      return { ok: false, error: 'หน้าแชท Facebook ไม่ตรงกับกลุ่ม Admin x บัญชี' };
    }

    const box = await waitForMessageBox(15000);
    if (!box) {
      return { ok: false, error: 'ไม่พบช่องพิมพ์แชทบน Facebook (กรุณาตรวจสอบว่าล็อกอิน Facebook แล้ว)' };
    }

    const pasted = await pasteTextIntoBox(box, text);
    if (!pasted) {
      return { ok: false, error: 'ไม่สามารถวางข้อความลงช่องแชท Facebook ได้' };
    }

    // รอให้ปุ่มส่งปรากฏแทนปุ่มถูกใจ
    await sleep(300);

    const sendBtn = findSendButton();
    if (sendBtn) {
      sendBtn.click();
    } else {
      dispatchEnterKey(box);
    }

    // ตรวจสอบว่าข้อความถูกส่งออกไปแล้วหรือยัง (ช่องพิมพ์จะว่างลง)
    await sleep(450);
    if (getBoxText(box).length > 0) {
      // ลองอีกวิธีเผื่อวิธีแรกยังไม่ส่ง
      if (sendBtn) {
        dispatchEnterKey(box);
      } else {
        const retryBtn = findSendButton();
        if (retryBtn) retryBtn.click();
      }
      await sleep(450);
    }

    if (getBoxText(box).length > 0) {
      return { ok: false, error: 'วางข้อความแล้ว แต่ไม่สามารถกดส่งอัตโนมัติได้' };
    }

    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== 'FB_PASTE_AND_SEND') return false;

    pasteAndSend(message.threadId, message.text)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({
        ok: false,
        error: err && err.message ? err.message : String(err)
      }));

    return true;
  });
})();
