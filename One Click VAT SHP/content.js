// ===== VAT Shopee v1.2.0 =====
// 1) หน้ารายการคำสั่งซื้อ: เพิ่มปุ่มส่ง VAT + แชทลูกค้า บนออเดอร์ที่มีป้าย "Invoice Requested"
// 2) หน้าคำสั่งซื้อ: ดึงใบกำกับภาษี -> ส่งเข้า Facebook กลุ่ม Admin x บัญชี -> กดแชทเลย -> กดเริ่มต้นการสนทนาใหม่ (ถ้ามี) -> ส่งข้อความแจ้งลูกค้า
(() => {
  'use strict';

  const CUSTOMER_REPLY_TEXT = 'ไฟล์ใบกำกับภาษีจะส่งไปทางอีเมลที่ลูกค้ากรอกมาไม่เกิน 7วันครับ ขอบคุณมากครับ';
  const ORDER_NOTE_TEXT = '+VAT';
  const AUTO_TASK_KEY = 'vat_shopee_auto_task';
  const AUTO_TASK_TTL_MS = 45000;
  const TOAST_ID = 'vat-shopee-status-toast';

  let isRunning = false;
  let isWaitingForAutoTask = false;
  let tickTimer = null;
  let lastUrl = window.location.href;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const log = (...args) => console.info('[VAT Shopee]', ...args);

  function showToast(message, type = 'info') {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        top: '20px',
        transform: 'translateX(-50%)',
        zIndex: '2147483647',
        padding: '10px 18px',
        borderRadius: '8px',
        color: '#ffffff',
        fontSize: '14px',
        fontWeight: '500',
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.25)',
        transition: 'opacity 0.2s',
        pointerEvents: 'none'
      });
      document.body.appendChild(el);
    }

    const bgMap = {
      info: '#1f2937',
      success: '#16803c',
      error: '#b42318'
    };
    el.style.backgroundColor = bgMap[type] || bgMap.info;
    el.textContent = message;

    clearTimeout(el._timer);
    if (type !== 'info') {
      el._timer = setTimeout(() => el.remove(), 4000);
    }
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
    const style = win.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isOrderDetailPage() {
    return /\/portal\/sale\/order\/\d+/.test(window.location.pathname);
  }

  function isOrderListPage() {
    return /\/portal\/sale\/order\/?$/.test(window.location.pathname);
  }

  function isComsetOrder(text) {
    const s = String(text || '');
    return /(?:com\s*set|คอมเซ็?ต|คอมประกอบ|คอมพิวเตอร์เซ็?ต|คอมพิวเตอร์ประกอบ|pc\s*set)/i.test(s);
  }

  function isComsetDetailPage() {
    const tables = Array.from(document.querySelectorAll('table'));
    if (tables.some(t => isComsetOrder(t.textContent))) return true;

    const productNodes = Array.from(document.querySelectorAll('[class*="product-name"], [class*="item-name"], [class*="product_name"], [class*="order-item"]'));
    if (productNodes.some(el => isComsetOrder(el.textContent))) return true;

    return false;
  }

  // รวม document หลักและ iframe ที่อยู่ใน origin เดียวกัน (รองรับ iframe ซ้อน เผื่อ mini-chat อยู่ใน iframe)
  function getAccessibleDocuments(rootDoc = document, visited = new Set()) {
    if (!rootDoc || visited.has(rootDoc)) return [];
    visited.add(rootDoc);
    const docs = [rootDoc];
    const iframes = Array.from(rootDoc.querySelectorAll('iframe'));
    for (const iframe of iframes) {
      try {
        if (iframe.contentDocument && iframe.contentDocument.body) {
          docs.push(...getAccessibleDocuments(iframe.contentDocument, visited));
        }
      } catch (_) {
        // ข้าม cross-origin iframe
      }
    }
    return docs;
  }

  function queryAllDeep(root, selector) {
    const results = [];
    if (!root || typeof root.querySelectorAll !== 'function') return results;
    const stack = [root];
    while (stack.length > 0) {
      const current = stack.pop();
      try {
        results.push(...current.querySelectorAll(selector));
      } catch (_) {
        // ignore
      }
      try {
        const all = current.querySelectorAll('*');
        for (const el of all) {
          if (el.shadowRoot) {
            stack.push(el.shadowRoot);
          }
        }
      } catch (_) {
        // ignore
      }
    }
    return results;
  }

  // ==========================================
  // ฟังก์ชันดึงข้อมูลใบกำกับภาษีบนหน้าคำสั่งซื้อ
  // ==========================================
  function getFieldValue(container, labelTexts) {
    const allElements = Array.from(container.querySelectorAll('*'));

    for (let i = 0; i < allElements.length; i++) {
      const el = allElements[i];
      if (el.children.length === 0) {
        const text = el.textContent.trim();
        if (labelTexts.includes(text)) {
          const next = el.nextElementSibling;
          if (next && next.textContent.trim()) {
            return next.textContent.trim().replace(/\s+/g, ' ');
          }
          if (el.parentElement && el.parentElement.nextElementSibling) {
            const parentNextText = el.parentElement.nextElementSibling.textContent.trim();
            if (parentNextText) {
              return parentNextText.replace(/\s+/g, ' ');
            }
          }
        }
      }
    }
    return '-';
  }

  function getOrderIdFromUrl() {
    const urlMatch = window.location.href.match(/\/order\/(\d+)/);
    return urlMatch ? urlMatch[1] : '';
  }

  function getOrderNumberFromDom() {
    const headings = Array.from(document.querySelectorAll('div, span, h1, h2, h3, h4'));
    const orderHeader = headings.find(el =>
      el.children.length === 0 && el.textContent.trim() === 'หมายเลขคำสั่งซื้อ'
    );

    if (orderHeader) {
      const pickOrderId = (value) => {
        const text = String(value || '').replace(/\s+/g, ' ').trim();
        if (!text || text === 'หมายเลขคำสั่งซื้อ') return null;
        const token = text.match(/\b[A-Z0-9][A-Z0-9-]{7,}\b/i);
        return token ? token[0] : null;
      };

      const directCandidates = [
        orderHeader.nextElementSibling?.textContent,
        orderHeader.parentElement?.nextElementSibling?.textContent
      ];
      for (const candidate of directCandidates) {
        const orderId = pickOrderId(candidate);
        if (orderId) return orderId;
      }

      let parent = orderHeader.parentElement;
      for (let i = 0; i < 5; i++) {
        if (!parent) break;
        const lines = parent.textContent.split('\n').map(l => l.trim()).filter(l => l.length > 0);
        const idx = lines.findIndex(l => l === 'หมายเลขคำสั่งซื้อ');
        if (idx !== -1 && lines[idx + 1]) {
          const orderId = pickOrderId(lines[idx + 1]);
          if (orderId) return orderId;
        }
        parent = parent.parentElement;
      }
    }

    return null;
  }

  function getOrderNumber() {
    return getOrderNumberFromDom() || getOrderIdFromUrl() || '-';
  }

  function findTaxSection() {
    const headings = Array.from(document.querySelectorAll('div, span, h1, h2, h3, h4'));
    const taxHeader = headings.find(el =>
      el.children.length === 0 &&
      (el.textContent.trim() === 'ใบกำกับภาษี' || el.textContent.trim() === 'Tax Invoice')
    );

    if (!taxHeader) return null;

    let taxContainer = taxHeader.parentElement;
    for (let i = 0; i < 5; i++) {
      if (!taxContainer) break;
      if (taxContainer.textContent.includes('หมายเลขประจำตัวผู้เสียภาษี') ||
          taxContainer.textContent.includes('Tax ID')) {
        return { taxHeader, taxContainer };
      }
      taxContainer = taxContainer.parentElement;
    }

    return null;
  }

  function buildTaxText(taxContainer) {
    const orderNo = getOrderNumber();
    const orderUrl = window.location.href;
    const name = getFieldValue(taxContainer, ['ชื่อ-นามสกุล', 'Full Name', 'ชื่อ-นามสกุล/นิติบุคคล']);
    const branch = getFieldValue(taxContainer, ['ประเภทสาขา', 'Branch Type', 'สาขา']);
    const taxId = getFieldValue(taxContainer, ['หมายเลขประจำตัวผู้เสียภาษี', 'Tax ID']);
    const address = getFieldValue(taxContainer, ['ที่อยู่', 'Address']);
    const phone = getFieldValue(taxContainer, ['Phone', 'เบอร์โทรศัพท์', 'หมายเลขโทรศัพท์']);
    const email = getFieldValue(taxContainer, ['อีเมล', 'Email']);

    return (
`หมายเลขคำสั่งซื้อ : ${orderNo}
${orderUrl}

ชื่อ-นามสกุล/นิติบุคคล : ${name}
สาขา/สำนักงานใหญ่ : ${branch}
หมายเลขประจำตัวผู้เสียภาษี : ${taxId}
ที่อยู่ : ${address}
เบอร์ : ${phone}
อีเมล : ${email}`
    );
  }

  function sendToFacebookChat(text, timeoutMs = 30000) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(res);
      };

      const timer = setTimeout(() => {
        done({ ok: false, error: 'หมดเวลารอการตอบกลับจากแชท Facebook' });
      }, timeoutMs);

      try {
        chrome.runtime.sendMessage({ type: 'SEND_TO_FB_CHAT', text }, (response) => {
          if (chrome.runtime.lastError) {
            done({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          done(response || { ok: false, error: 'ไม่ได้รับการตอบกลับจาก background script' });
        });
      } catch (err) {
        done({ ok: false, error: err && err.message ? err.message : String(err) });
      }
    });
  }

  // ==========================================
  // ระบบกด "แชทเลย" -> กด "เริ่มต้นการสนทนาใหม่" (ถ้ามี) -> ส่งข้อความให้ลูกค้า
  // ==========================================
  function findChatNowButton() {
    const candidates = Array.from(document.querySelectorAll('button, a, [role="button"], span, div'));
    let matched = null;
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length > 24) continue;
      if (text === 'แชทเลย' || /^chat\s*now$/i.test(text)) {
        matched = el;
        if (el.children.length === 0) break;
      }
    }
    if (matched) {
      return matched.closest('button, a, [role="button"]') || matched;
    }

    // สำรอง: ปุ่มที่มีไอคอนหรือข้อความย่อยรวมอยู่ด้วย
    const btnCandidates = Array.from(document.querySelectorAll('button, a, [role="button"]'));
    for (const el of btnCandidates) {
      if (!isVisible(el)) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length <= 24 && /(?:แชทเลย|chat\s*now)/i.test(text)) {
        return el;
      }
    }
    return null;
  }

  function findStartNewConversationButton() {
    const targetRe = /^(?:เริ่ม(?:ต้น)?(?:การ)?สนทนาใหม่|start\s+(?:a\s+)?new\s+conversation)$/i;

    for (const doc of getAccessibleDocuments()) {
      const candidates = queryAllDeep(doc, 'button, [role="button"], div, span, a');
      // หา node ที่ลึกที่สุด (leaf หรือไม่มีลูกที่มีข้อความเดียวกัน) ก่อน
      let matched = null;
      for (const el of candidates) {
        if (!isVisible(el)) continue;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!text || text.length > 45) continue;
        if (targetRe.test(text)) {
          matched = el;
          if (el.children.length === 0) break;
        }
      }
      if (matched) {
        return matched.closest('button, [role="button"], a') || matched;
      }
    }
    return null;
  }

  function robustClick(el) {
    if (!el) return;
    const doc = el.ownerDocument || document;
    const win = doc.defaultView || window;
    const mouseOpts = { bubbles: true, cancelable: true, view: win };
    try {
      if (typeof win.PointerEvent === 'function') {
        el.dispatchEvent(new win.PointerEvent('pointerdown', mouseOpts));
      }
    } catch (_) {
      // ignore
    }
    try {
      el.dispatchEvent(new win.MouseEvent('mousedown', mouseOpts));
      el.dispatchEvent(new win.MouseEvent('mouseup', mouseOpts));
      if (typeof el.click === 'function') {
        el.click();
      } else {
        el.dispatchEvent(new win.MouseEvent('click', mouseOpts));
      }
    } catch (_) {
      try {
        if (typeof el.click === 'function') el.click();
      } catch (_) {
        // ignore
      }
    }
  }

  function isExcludedChatInput(el, noteCard) {
    if (noteCard && noteCard.contains(el)) return true;
    const ph = (el.getAttribute('placeholder') || '').toLowerCase();
    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
    const combined = `${ph} ${aria}`;
    if (
      combined.includes('ค้นหา') ||
      combined.includes('search') ||
      combined.includes('บันทึก') ||
      combined.includes('หมายเหตุ') ||
      /\bnote\b/.test(combined)
    ) {
      return true;
    }
    return false;
  }

  function isExplicitChatInput(el) {
    const ph = (el.getAttribute('placeholder') || '').toLowerCase();
    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
    const combined = `${ph} ${aria}`;
    return /(?:พิมพ์ข้อความ|ข้อความ|message|reply|chat|enter)/i.test(combined);
  }

  function findShopeeChatInput() {
    const noteTarget = findOrderNoteCard();
    const noteCard = noteTarget ? noteTarget.card : null;
    const scored = [];

    for (const doc of getAccessibleDocuments()) {
      const inIframe = doc !== document;

      // ลำดับ 1: textarea ที่มองเห็นได้และไม่ใช่ช่องค้นหา/ช่องบันทึก
      const textareas = queryAllDeep(doc, 'textarea');
      for (const ta of textareas) {
        if (!isVisible(ta) || ta.disabled || ta.readOnly) continue;
        if (isExcludedChatInput(ta, noteCard)) continue;
        const explicit = isExplicitChatInput(ta);
        const rect = ta.getBoundingClientRect();
        if (!explicit && !inIframe && rect.bottom <= window.innerHeight * 0.35) continue;
        const score = (explicit ? 1000 : 0) + (inIframe ? 500 : 0) + rect.bottom + rect.right;
        scored.push({ input: ta, doc, score });
      }

      // ลำดับ 2: contenteditable="true"
      const editables = queryAllDeep(doc, 'div[contenteditable="true"], [role="textbox"][contenteditable="true"]');
      for (const el of editables) {
        if (!isVisible(el)) continue;
        if (isExcludedChatInput(el, noteCard)) continue;
        const explicit = isExplicitChatInput(el);
        const rect = el.getBoundingClientRect();
        if (!explicit && !inIframe && rect.bottom <= window.innerHeight * 0.35) continue;
        const score = (explicit ? 900 : 0) + (inIframe ? 450 : 0) + rect.bottom + rect.right;
        scored.push({ input: el, doc, score });
      }
    }

    if (scored.length === 0) return null;
    scored.sort((a, b) => b.score - a.score);
    return { input: scored[0].input, doc: scored[0].doc };
  }

  function getInputText(el) {
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      return (el.value || '').trim();
    }
    return (el.textContent || '').replace(/\u200B/g, '').trim();
  }

  function setInputText(el, doc, text) {
    el.focus();
    const targetDoc = doc || el.ownerDocument || document;
    const win = targetDoc.defaultView || window;

    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA'
        ? win.HTMLTextAreaElement.prototype
        : win.HTMLInputElement.prototype;
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      try {
        if (descriptor && descriptor.set) {
          descriptor.set.call(el, text);
        } else {
          el.value = text;
        }
      } catch (_) {
        el.value = text;
      }
      try {
        el.dispatchEvent(new win.InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
      } catch (_) {
        el.dispatchEvent(new win.Event('input', { bubbles: true }));
      }
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
      return;
    }

    // contenteditable
    const selection = win.getSelection();
    if (selection) {
      const range = targetDoc.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    try {
      targetDoc.execCommand('insertText', false, text);
    } catch (_) {
      // fallback below
    }
    if (!getInputText(el)) {
      try {
        const dt = new win.DataTransfer();
        dt.setData('text/plain', text);
        el.dispatchEvent(new win.ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt
        }));
      } catch (_) {
        // fallback below
      }
    }
    if (!getInputText(el)) {
      el.textContent = text;
    }
    try {
      el.dispatchEvent(new win.InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
    } catch (_) {
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
    }
  }

  function triggerEnterOnInput(el) {
    el.focus();
    const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
    const opts = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true
    };
    el.dispatchEvent(new win.KeyboardEvent('keydown', opts));
    el.dispatchEvent(new win.KeyboardEvent('keypress', opts));
    el.dispatchEvent(new win.KeyboardEvent('keyup', opts));
  }

  function findChatSendButtonNear(inputEl) {
    let parent = inputEl.parentElement;
    for (let i = 0; i < 6; i++) {
      if (!parent) break;
      const btns = Array.from(parent.querySelectorAll('button, [role="button"], a, div, span, i, svg'));
      const sendBtn = btns.find((el) => {
        if (!isVisible(el)) return false;
        const label = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim().toLowerCase();
        return label === 'ส่ง' || label === 'send' || label.includes('ส่งข้อความ') || label.includes('press enter to send');
      });
      if (sendBtn) return sendBtn.closest('button, [role="button"], a') || sendBtn;

      const classBtn = btns.find((el) => {
        if (!isVisible(el)) return false;
        const cls = typeof el.className === 'string' ? el.className : (el.getAttribute('class') || '');
        return /(?:^|[-_\s])send(?:[-_\s]|$|btn|icon)/i.test(cls);
      });
      if (classBtn) return classBtn.closest('button, [role="button"], a') || classBtn;

      parent = parent.parentElement;
    }
    return null;
  }

  async function sendShopeeCustomerMessage(messageText) {
    let chatBtn = null;
    const btnDeadline = Date.now() + 3500;
    while (Date.now() < btnDeadline) {
      chatBtn = findChatNowButton();
      if (chatBtn) break;
      await sleep(250);
    }

    if (!chatBtn) {
      log('Step 2: ไม่พบปุ่ม "แชทเลย"');
      return { ok: false, error: 'ไม่พบปุ่ม "แชทเลย" บนหน้าคำสั่งซื้อ' };
    }

    try {
      chatBtn.scrollIntoView({ block: 'center', behavior: 'instant' });
    } catch (_) {
      // ignore
    }
    log('Step 2: คลิกปุ่ม "แชทเลย"');
    robustClick(chatBtn);
    // รอให้กล่องแชทเล็กมุมขวาล่างเปิดขึ้นและโหลดห้องของลูกค้าคนนี้
    await sleep(900);

    const deadline = Date.now() + 14000;
    let lastStartNewClick = 0;
    let found = null;

    while (Date.now() < deadline) {
      // เช็กปุ่ม "เริ่มต้นการสนทนาใหม่" ก่อนเสมอ (ลองกดซ้ำได้หากยังแสดงอยู่)
      const startNewBtn = findStartNewConversationButton();
      if (startNewBtn) {
        if (Date.now() - lastStartNewClick >= 1200) {
          log('Step 2: คลิกปุ่ม "เริ่มต้นการสนทนาใหม่"');
          robustClick(startNewBtn);
          lastStartNewClick = Date.now();
        }
        await sleep(500);
        continue;
      }

      found = findShopeeChatInput();
      if (found) break;

      await sleep(300);
    }

    if (!found) {
      log('Step 2: ไม่พบช่องพิมพ์แชทลูกค้า');
      return { ok: false, error: 'ไม่พบช่องพิมพ์แชทลูกค้าในหน้าต่างแชท Shopee' };
    }

    const { input, doc } = found;
    log('Step 2: พบช่องพิมพ์แชท กำลังพิมพ์และส่งข้อความ');
    setInputText(input, doc, messageText);
    await sleep(300);

    triggerEnterOnInput(input);
    await sleep(450);

    if (getInputText(input).length > 0) {
      const sendBtn = findChatSendButtonNear(input);
      if (sendBtn) {
        log('Step 2: กด Enter ยังไม่ส่ง ลองคลิกปุ่มส่ง');
        robustClick(sendBtn);
        await sleep(450);
      }
    }

    if (getInputText(input).length > 0) {
      log('Step 2: พิมพ์ข้อความแล้วแต่ส่งไม่สำเร็จ');
      return { ok: false, error: 'พิมพ์ข้อความในแชท Shopee แล้ว แต่กดส่งไม่สำเร็จ' };
    }

    log('Step 2: ส่งข้อความแชทลูกค้าสำเร็จ');
    return { ok: true };
  }

  // ==========================================
  // ระบบเพิ่มบันทึก "+VAT" และกดปุ่ม "บันทึก" (มุมขวาบนของหน้าคำสั่งซื้อ)
  // ==========================================
  function isUnrelatedPageContainer(el) {
    const text = (el && el.textContent) || '';
    return (
      text.includes('ประวัติการซื้อสินค้า') ||
      text.includes('Order History') ||
      text.includes('ใบกำกับภาษี') ||
      text.includes('Tax Invoice') ||
      text.includes('หมายเลขคำสั่งซื้อ')
    );
  }

  function findOrderNoteCard() {
    const climbToCard = (startEl) => {
      let best = startEl.parentElement || startEl;
      let cur = startEl.parentElement || startEl;
      for (let i = 0; i < 6; i++) {
        if (!cur || cur === document.body) break;
        const rect = cur.getBoundingClientRect();
        // การ์ดบันทึกอยู่คอลัมน์ขวาบน กว้างประมาณ 180-560px และไม่รวมส่วนอื่นของหน้า
        if (rect.width >= 180 && rect.width <= 560 && !isUnrelatedPageContainer(cur)) {
          best = cur;
        }
        cur = cur.parentElement;
      }
      return best;
    };

    // วิธีที่ 1: หา textarea/input ที่มี placeholder "เพิ่มบันทึก" / "Add a note"
    const inputs = Array.from(document.querySelectorAll('textarea, input'));
    const noteInput = inputs.find((el) => {
      if (!isVisible(el)) return false;
      const ph = (el.getAttribute('placeholder') || '').trim();
      return /เพิ่มบันทึก|add\s*(?:a\s*)?note/i.test(ph);
    });
    if (noteInput) {
      return { card: climbToCard(noteInput), trigger: noteInput };
    }

    const candidates = Array.from(document.querySelectorAll('button, [role="button"], a, div, span, p'));

    // วิธีที่ 2: หาจากหัวข้อ/ปุ่ม "เพิ่มบันทึก" / "Add a note" (รองรับกรณีมีไอคอนอยู่ข้างใน)
    let labelEl = null;
    for (const el of candidates) {
      if (!isVisible(el) || el.children.length > 2) continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t === 'เพิ่มบันทึก' || /^add\s*(?:a\s*)?note$/i.test(t)) {
        labelEl = el;
        if (el.children.length === 0) break;
      }
    }
    if (labelEl) {
      const clickable = labelEl.closest('button, [role="button"], a') || labelEl;
      return { card: climbToCard(labelEl), trigger: clickable };
    }

    // วิธีที่ 3: กรณีมีบันทึกอยู่แล้ว (Shopee สะกด "อัปเดทล่าสุด :" หรือ "อัปเดตล่าสุด :")
    let updatedEl = null;
    for (const el of candidates) {
      if (!isVisible(el) || el.children.length > 2) continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (t.length <= 100 && /อัปเด[ทต]ล่าสุด\s*:|Last updated\s*:/i.test(t)) {
        updatedEl = el;
        if (el.children.length === 0) break;
      }
    }
    if (updatedEl) {
      const card = climbToCard(updatedEl);
      return { card, trigger: card };
    }

    // วิธีที่ 4 (สำรอง): หาจากกล่องที่อยู่เหนือ "ประวัติการซื้อสินค้า"
    const historyEl = candidates.find((el) => {
      if (!isVisible(el) || el.children.length > 2) return false;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
      return t === 'ประวัติการซื้อสินค้า' || t === 'Order History';
    });
    if (historyEl) {
      let cur = historyEl;
      for (let i = 0; i < 4; i++) {
        if (!cur || !cur.parentElement) break;
        if (cur.previousElementSibling && isVisible(cur.previousElementSibling)) {
          const prev = cur.previousElementSibling;
          const rect = prev.getBoundingClientRect();
          if (rect.width >= 180 && rect.width <= 560 && !isUnrelatedPageContainer(prev)) {
            return { card: prev, trigger: prev };
          }
        }
        cur = cur.parentElement;
      }
    }

    return null;
  }

  function hasVatNote(text) {
    const cleaned = String(text || '')
      .replace(/อัปเด[ทต]ล่าสุด\s*:[^\n]*/gi, ' ')
      .replace(/last\s+updated\s*:[^\n]*/gi, ' ')
      .replace(/เพิ่มบันทึก|add\s*(?:a\s*)?note|บันทึก|ยกเลิก|save|cancel/gi, ' ')
      .trim();
    return /(?:^|[\s,;/|()[\]])\+vat(?=$|[\s,;/|()[\]])/i.test(cleaned);
  }

  function findNoteButtonInCard(scope, labels) {
    if (!scope || !scope.isConnected) return null;
    const lowerLabels = labels.map((l) => l.toLowerCase());

    // ลำดับ 1: ปุ่มจริง (รองรับปุ่มที่มีไอคอนหรือ span ซ้อนอยู่)
    const buttons = Array.from(scope.querySelectorAll('button, [role="button"]'));
    for (const el of buttons) {
      if (!isVisible(el)) continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (lowerLabels.includes(t)) return el;
    }

    // ลำดับ 2: leaf element ที่เป็นข้อความปุ่ม
    const nodes = Array.from(scope.querySelectorAll('a, div, span'));
    for (const el of nodes) {
      if (!isVisible(el) || el.children.length > 0) continue;
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (lowerLabels.includes(t)) {
        return el.closest('button, [role="button"], a') || el;
      }
    }
    return null;
  }

  function isLikelyChatElement(el) {
    if (!el) return false;
    const ph = (el.getAttribute('placeholder') || '').toLowerCase();
    const aria = (el.getAttribute('aria-label') || '').toLowerCase();
    const combined = `${ph} ${aria}`;
    if (/(?:พิมพ์ข้อความ|ข้อความ|message|reply|chat|ค้นหา|search)/i.test(combined)) {
      return true;
    }
    let cur = el;
    for (let i = 0; i < 6; i++) {
      if (!cur || cur === document.body) break;
      const cls = typeof cur.className === 'string' ? cur.className : (cur.getAttribute('class') || '');
      const id = cur.id || '';
      if (/(?:webchat|mini-?chat|chat-?box|chat-?window|im-?chat)/i.test(`${cls} ${id}`)) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function findNoteInputAndScope(initialCard) {
    const inputSelector = 'textarea, input[type="text"], input:not([type]), [contenteditable="true"]';
    const tryCard = (card) => {
      if (!card || !card.isConnected) return null;
      const inputs = Array.from(card.querySelectorAll(inputSelector));
      const match = inputs.find((el) => isVisible(el) && !el.disabled && !el.readOnly && !isLikelyChatElement(el));
      return match ? { inputEl: match, scope: card } : null;
    };

    const fromInitial = tryCard(initialCard);
    if (fromInitial) return fromInitial;

    const refreshed = findOrderNoteCard();
    if (refreshed && refreshed.card && refreshed.card !== initialCard) {
      const fromRefreshed = tryCard(refreshed.card);
      if (fromRefreshed) return fromRefreshed;
    }

    // กรณีคลิกแล้วเปิดเป็น Modal / Popover นอก card
    const modals = Array.from(document.querySelectorAll('[role="dialog"], .shopee-modal, [class*="modal"], [class*="popover"]'));
    for (const modal of modals) {
      if (!isVisible(modal)) continue;
      const inputs = Array.from(modal.querySelectorAll(inputSelector));
      const match = inputs.find((el) => {
        if (!isVisible(el) || el.disabled || el.readOnly || isLikelyChatElement(el)) return false;
        const ph = (el.getAttribute('placeholder') || '').trim();
        return /เพิ่มบันทึก|บันทึก|หมายเหตุ|note/i.test(ph) || Boolean(findNoteButtonInCard(modal, ['บันทึก', 'Save']));
      });
      if (match) return { inputEl: match, scope: modal };
    }

    // สำรอง: textarea ที่มี placeholder บันทึกโดยตรง
    const allInputs = Array.from(document.querySelectorAll('textarea, input[type="text"], input:not([type])'));
    const directNoteInput = allInputs.find((el) => {
      if (!isVisible(el) || el.disabled || el.readOnly || isLikelyChatElement(el)) return false;
      const ph = (el.getAttribute('placeholder') || '').trim();
      return /เพิ่มบันทึก|add\s*(?:a\s*)?note/i.test(ph);
    });
    if (directNoteInput) {
      let scope = directNoteInput.parentElement || document.body;
      for (let i = 0; i < 6; i++) {
        if (!scope || scope === document.body) break;
        if (findNoteButtonInCard(scope, ['บันทึก', 'Save'])) break;
        scope = scope.parentElement;
      }
      return { inputEl: directNoteInput, scope: scope || directNoteInput.parentElement || document.body };
    }

    return null;
  }

  function findSaveButtonForNote(inputEl, scope) {
    const fromScope = findNoteButtonInCard(scope, ['บันทึก', 'Save']);
    if (fromScope) return fromScope;

    let cur = inputEl ? inputEl.parentElement : null;
    for (let i = 0; i < 6; i++) {
      if (!cur || cur === document.body || isUnrelatedPageContainer(cur)) break;
      const btn = findNoteButtonInCard(cur, ['บันทึก', 'Save']);
      if (btn) return btn;
      cur = cur.parentElement;
    }

    const refreshed = findOrderNoteCard();
    if (refreshed && refreshed.card) {
      return findNoteButtonInCard(refreshed.card, ['บันทึก', 'Save']);
    }
    return null;
  }

  async function addOrderVatNote(noteText) {
    let noteTarget = null;
    const findDeadline = Date.now() + 3000;
    while (Date.now() < findDeadline) {
      noteTarget = findOrderNoteCard();
      if (noteTarget && noteTarget.card) break;
      await sleep(250);
    }

    if (!noteTarget || !noteTarget.card) {
      log('Step 3: ไม่พบกล่อง "เพิ่มบันทึก"');
      return { ok: false, error: 'ไม่พบกล่อง "เพิ่มบันทึก" ในหน้าคำสั่งซื้อ' };
    }

    const { card, trigger } = noteTarget;

    // เช็กก่อนว่ามีบันทึก "+VAT" อยู่แล้วหรือไม่ (เฉพาะเมื่อ card ไม่ได้กินพื้นที่ส่วนอื่นของหน้า)
    const existingCardText = (card.textContent || '').trim();
    if (!isUnrelatedPageContainer(card) && existingCardText.length < 400 && hasVatNote(existingCardText)) {
      log('Step 3: พบบันทึก +VAT อยู่แล้ว ข้ามการเพิ่มซ้ำ');
      return { ok: true, alreadyExists: true };
    }

    try {
      (trigger || card).scrollIntoView({ block: 'center', behavior: 'instant' });
    } catch (_) {
      // ignore
    }

    // คลิกเพื่อเปิดโหมดแก้ไขบันทึก
    log('Step 3: คลิกเปิดกล่องบันทึกออเดอร์');
    robustClick(trigger || card);
    await sleep(350);

    let located = null;
    const deadline = Date.now() + 5000;
    let lastRetryClick = Date.now();
    let retryStep = 0;

    while (Date.now() < deadline) {
      located = findNoteInputAndScope(card);
      if (located) break;

      if (Date.now() - lastRetryClick >= 900) {
        retryStep += 1;
        const activeCard = card.isConnected ? card : (findOrderNoteCard()?.card || null);
        if (activeCard) {
          if (retryStep === 1) {
            const editBtn = Array.from(activeCard.querySelectorAll('button, [role="button"], a, svg'))
              .find((el) => isVisible(el));
            robustClick(editBtn ? (editBtn.closest('button, [role="button"], a') || editBtn) : activeCard);
          } else {
            robustClick(activeCard);
          }
        }
        lastRetryClick = Date.now();
      }
      await sleep(250);
    }

    if (!located || !located.inputEl || !isVisible(located.inputEl)) {
      log('Step 3: ไม่สามารถเปิดช่องพิมพ์ในกล่องบันทึกได้');
      return { ok: false, error: 'ไม่สามารถเปิดช่องพิมพ์ในกล่อง "เพิ่มบันทึก" ได้' };
    }

    const { inputEl, scope } = located;
    const currentVal = getInputText(inputEl);
    if (hasVatNote(currentVal)) {
      const cancelBtn = findNoteButtonInCard(scope, ['ยกเลิก', 'Cancel']);
      if (cancelBtn) robustClick(cancelBtn);
      log('Step 3: ช่องบันทึกมี +VAT อยู่แล้ว ข้ามการบันทึกซ้ำ');
      return { ok: true, alreadyExists: true };
    }

    const nextVal = currentVal ? `${currentVal}\n${noteText}` : noteText;
    log('Step 3: กำลังพิมพ์ +VAT ลงช่องบันทึก');
    setInputText(inputEl, inputEl.ownerDocument || document, nextVal);
    await sleep(350);

    let saveBtn = null;
    const saveDeadline = Date.now() + 2500;
    while (Date.now() < saveDeadline) {
      saveBtn = findSaveButtonForNote(inputEl, scope);
      if (saveBtn && !saveBtn.disabled && saveBtn.getAttribute('aria-disabled') !== 'true') {
        break;
      }
      await sleep(200);
    }

    if (!saveBtn) {
      log('Step 3: ไม่พบปุ่ม "บันทึก"');
      return { ok: false, error: 'พิมพ์ +VAT แล้ว แต่ไม่พบปุ่ม "บันทึก"' };
    }

    log('Step 3: คลิกปุ่ม "บันทึก"');
    robustClick(saveBtn);
    await sleep(600);

    log('Step 3: บันทึก +VAT สำเร็จ');
    return { ok: true };
  }

  // ==========================================
  // Workflow หลัก: 1) ส่งเข้า FB Admin x บัญชี -> 2) แชทแจ้งลูกค้า -> 3) เพิ่มบันทึก +VAT
  // ==========================================
  async function runFullVatWorkflow(btnElement, options = {}) {
    if (isRunning) {
      log('Workflow กำลังทำงานอยู่แล้ว ข้ามการเรียกซ้ำ');
      return;
    }

    const shouldAutoClose = Boolean(options && options.autoClose);

    const section = findTaxSection();
    if (!section) {
      showToast('❌ ไม่พบข้อมูลใบกำกับภาษีในหน้านี้', 'error');
      return;
    }

    isRunning = true;
    const originalLabel = btnElement ? btnElement.innerText : '';
    let resetTimerScheduled = false;

    try {
      log('เริ่ม Workflow เต็มรูปแบบ (3 ขั้นตอน) สำหรับออเดอร์:', getOrderNumber());

      if (btnElement) {
        btnElement.disabled = true;
        btnElement.style.opacity = '0.8';
        btnElement.innerText = '⏳ 1/3 ส่งเข้า Admin x บัญชี...';
      }
      showToast('⏳ 1/3 กำลังส่งใบกำกับภาษีเข้า Admin x บัญชี...', 'info');

      let fbResult;
      try {
        const formattedText = buildTaxText(section.taxContainer);
        try {
          await navigator.clipboard.writeText(formattedText);
        } catch (_) {
          // ignore
        }
        fbResult = await sendToFacebookChat(formattedText);
      } catch (err) {
        fbResult = { ok: false, error: err && err.message ? err.message : String(err) };
      }
      log('ผล Step 1 (Facebook):', fbResult);

      if (btnElement) {
        btnElement.innerText = '⏳ 2/3 กำลังแชทแจ้งลูกค้า...';
      }
      showToast('⏳ 2/3 กำลังเปิดแชทและส่งข้อความแจ้งลูกค้า...', 'info');

      let chatResult;
      try {
        chatResult = await sendShopeeCustomerMessage(CUSTOMER_REPLY_TEXT);
      } catch (err) {
        chatResult = { ok: false, error: err && err.message ? err.message : String(err) };
      }
      log('ผล Step 2 (แชทลูกค้า):', chatResult);

      if (btnElement) {
        btnElement.innerText = '⏳ 3/3 กำลังเพิ่มบันทึก +VAT...';
      }
      showToast('⏳ 3/3 กำลังเพิ่มบันทึก +VAT และกดบันทึก...', 'info');

      let noteResult;
      try {
        noteResult = await addOrderVatNote(ORDER_NOTE_TEXT);
      } catch (err) {
        noteResult = { ok: false, error: err && err.message ? err.message : String(err) };
      }
      log('ผล Step 3 (บันทึก +VAT):', noteResult);

      if (btnElement) {
        btnElement.disabled = false;
        btnElement.style.opacity = '1';
      }

      if (fbResult.ok && chatResult.ok && noteResult.ok) {
        if (btnElement) {
          btnElement.innerText = '✅ ส่งบัญชี + แชท + บันทึก +VAT แล้ว!';
          btnElement.style.backgroundColor = '#26aa99';
        }
        if (shouldAutoClose) {
          showToast('✅ เสร็จสิ้นครบ 3 ขั้นตอน กำลังปิดแท็บ...', 'success');
          await sleep(1000);
          try {
            chrome.runtime.sendMessage({ type: 'CLOSE_CURRENT_TAB' });
          } catch (_) {
            // ignore
          }
          return;
        }
        showToast('✅ เสร็จสิ้นทุกขั้นตอน (ส่งบัญชี + แชทลูกค้า + บันทึก +VAT)!', 'success');
      } else {
        const errors = [];
        if (!fbResult.ok) errors.push(`Facebook: ${fbResult.error}`);
        if (!chatResult.ok) errors.push(`แชทลูกค้า: ${chatResult.error}`);
        if (!noteResult.ok) errors.push(`บันทึก +VAT: ${noteResult.error}`);

        if (btnElement) {
          btnElement.innerText = '⚠️ เสร็จบางส่วน (ดูแจ้งเตือน)';
          btnElement.style.backgroundColor = '#b42318';
        }
        showToast(`⚠️ ${errors.join(' | ')}`, 'error');
        alert(
          `ผลการทำงาน:\n` +
          `- Facebook Admin x บัญชี: ${fbResult.ok ? 'สำเร็จ' : 'ไม่สำเร็จ (' + fbResult.error + ')'}\n` +
          `- แชทลูกค้า Shopee: ${chatResult.ok ? 'สำเร็จ' : 'ไม่สำเร็จ (' + chatResult.error + ')'}\n` +
          `- เพิ่มบันทึก +VAT: ${noteResult.ok ? 'สำเร็จ' : 'ไม่สำเร็จ (' + noteResult.error + ')'}`
        );
      }

      resetTimerScheduled = true;
      setTimeout(() => {
        if (btnElement) {
          btnElement.innerText = originalLabel || '📤 ส่งใบกำกับภาษีเข้า Admin x บัญชี + แชทลูกค้า';
          btnElement.style.backgroundColor = '#ee4d2d';
        }
        isRunning = false;
      }, 3000);
    } finally {
      if (!resetTimerScheduled) {
        if (btnElement) {
          btnElement.disabled = false;
          btnElement.style.opacity = '1';
          btnElement.innerText = originalLabel || '📤 ส่งใบกำกับภาษีเข้า Admin x บัญชี + แชทลูกค้า';
          btnElement.style.backgroundColor = '#ee4d2d';
        }
        isRunning = false;
      }
    }
  }

  // ==========================================
  // หน้าคำสั่งซื้อ (Order Detail): สร้างปุ่มและรันงานอัตโนมัติถ้ากดมาจากหน้ารายการ
  // ==========================================
  function hideLegacyCopyButton() {
    if (!document.getElementById('vat-shopee-hide-legacy-style')) {
      const style = document.createElement('style');
      style.id = 'vat-shopee-hide-legacy-style';
      style.textContent = '#custom-shopee-tax-btn { display: none !important; }';
      (document.head || document.documentElement).appendChild(style);
    }
  }

  function injectDetailPageButton() {
    if (!isOrderDetailPage()) return;

    hideLegacyCopyButton();

    // เริ่มเฝ้ารอข้อมูลใบกำกับภาษีหากกดมาจากหน้ารายการคำสั่งซื้อ (ทำแค่ครั้งเดียว)
    watchPendingAutoTask();

    const section = findTaxSection();
    if (!section) return;

    const headerRow = section.taxHeader.parentElement;
    headerRow.style.display = 'flex';
    headerRow.style.alignItems = 'center';

    // ปุ่มที่ 1: คัดลอกใบกำกับภาษีลง Clipboard อย่างเดียว
    if (!document.getElementById('vat-shopee-copy-only-btn')) {
      const copyBtn = document.createElement('button');
      copyBtn.id = 'vat-shopee-copy-only-btn';
      copyBtn.type = 'button';
      copyBtn.innerText = '📋 คัดลอกใบกำกับภาษี';
      copyBtn.style.cssText = `
        background-color: #ee4d2d;
        color: white;
        border: none;
        border-radius: 4px;
        padding: 6px 12px;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        margin-left: 12px;
        box-shadow: 0 1px 2px rgba(0,0,0,0.1);
        transition: background-color 0.2s;
      `;

      copyBtn.onmouseover = () => { copyBtn.style.backgroundColor = '#d73211'; };
      copyBtn.onmouseout = () => { copyBtn.style.backgroundColor = '#ee4d2d'; };
      copyBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();

        const formattedText = buildTaxText(section.taxContainer);
        navigator.clipboard.writeText(formattedText).then(() => {
          const originalText = copyBtn.innerText;
          copyBtn.innerText = '✅ คัดลอกเรียบร้อย!';
          copyBtn.style.backgroundColor = '#26aa99';
          setTimeout(() => {
            copyBtn.innerText = originalText;
            copyBtn.style.backgroundColor = '#ee4d2d';
          }, 2000);
        }).catch((err) => {
          alert('ไม่สามารถคัดลอกได้: ' + err);
        });
      };

      headerRow.appendChild(copyBtn);
    }

    // ปุ่มที่ 2: ส่งเข้า Admin x บัญชี + แชทลูกค้า (ไม่แสดงสำหรับสินค้าคอมเซ็ต)
    if (document.getElementById('vat-shopee-auto-send-btn')) return;
    if (isComsetDetailPage()) return;

    const btn = document.createElement('button');
    btn.id = 'vat-shopee-auto-send-btn';
    btn.type = 'button';
    btn.innerText = '📤 ส่งใบกำกับภาษีเข้า Admin x บัญชี + แชทลูกค้า';
    btn.style.cssText = `
      background-color: #ee4d2d;
      color: white;
      border: none;
      border-radius: 4px;
      padding: 6px 12px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      margin-left: 10px;
      box-shadow: 0 1px 2px rgba(0,0,0,0.1);
      transition: background-color 0.2s, opacity 0.2s;
    `;

    btn.onmouseover = () => {
      if (!isRunning) btn.style.backgroundColor = '#d73211';
    };
    btn.onmouseout = () => {
      if (!isRunning) btn.style.backgroundColor = '#ee4d2d';
    };
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      runFullVatWorkflow(btn);
    };

    headerRow.appendChild(btn);
  }

  async function watchPendingAutoTask() {
    if (isRunning || isWaitingForAutoTask) return;

    const raw = localStorage.getItem(AUTO_TASK_KEY);
    if (!raw) return;

    let task = null;
    try {
      task = JSON.parse(raw);
    } catch (_) {
      localStorage.removeItem(AUTO_TASK_KEY);
      return;
    }

    if (!task || !task.ts || Date.now() - task.ts > AUTO_TASK_TTL_MS) {
      localStorage.removeItem(AUTO_TASK_KEY);
      return;
    }

    // ถ้าเปิดคนละออเดอร์กับที่กดมา ไม่ต้องรันอัตโนมัติ
    // (เทียบ orderId กับ URL และเทียบ orderSn เฉพาะเมื่ออ่านหมายเลขจาก DOM ได้แล้วเท่านั้น เพื่อไม่ให้เลข URL ไปเทียบกับ orderSn)
    const urlOrderId = getOrderIdFromUrl();
    if (task.orderId && urlOrderId && urlOrderId !== task.orderId) {
      return;
    }
    const initialDomOrderNo = getOrderNumberFromDom();
    if (task.orderSn && initialDomOrderNo && initialDomOrderNo !== task.orderSn) {
      return;
    }

    isWaitingForAutoTask = true;
    showToast('⏳ กำลังรอข้อมูลใบกำกับภาษีโหลด...', 'info');
    log('ตรวจพบงานอัตโนมัติจากหน้ารายการคำสั่งซื้อ:', task);

    try {
      const deadline = Date.now() + 12000;
      let section = null;

      while (Date.now() < deadline) {
        if (!isOrderDetailPage()) return;

        const currentUrlId = getOrderIdFromUrl();
        if (task.orderId && currentUrlId && currentUrlId !== task.orderId) {
          return;
        }
        const currentDomOrderNo = getOrderNumberFromDom();
        if (task.orderSn && currentDomOrderNo && currentDomOrderNo !== task.orderSn) {
          return;
        }

        section = findTaxSection();
        if (section) break;

        await sleep(400);
      }

      if (!section) {
        localStorage.removeItem(AUTO_TASK_KEY);
        showToast('❌ ไม่พบข้อมูลใบกำกับภาษีในคำสั่งซื้อนี้', 'error');
        return;
      }

      localStorage.removeItem(AUTO_TASK_KEY);
      injectDetailPageButton();
      const btn = document.getElementById('vat-shopee-auto-send-btn');
      await sleep(300);
      await runFullVatWorkflow(btn, { autoClose: Boolean(task.autoClose) });
    } finally {
      isWaitingForAutoTask = false;
    }
  }

  // ==========================================
  // หน้ารายการคำสั่งซื้อ (Order List): เพิ่มปุ่มบนออเดอร์ที่มีป้าย "Invoice Requested"
  // ==========================================
  function findOrderCardFromBadge(badgeEl) {
    let node = badgeEl.parentElement;
    for (let i = 0; i < 8; i++) {
      if (!node || node === document.body) break;
      const text = node.textContent || '';
      if (text.includes('หมายเลขคำสั่งซื้อ') && (text.includes('จัดส่งสินค้า') || text.includes('ดูรายละเอียด') || text.includes('พิมพ์ใบปะหน้า') || node.querySelector('a[href*="/portal/sale/order/"]'))) {
        return node;
      }
      node = node.parentElement;
    }
    return badgeEl.parentElement?.parentElement || null;
  }

  function extractOrderSnFromCard(card) {
    if (!card) return '';
    const match = (card.textContent || '').match(/หมายเลขคำสั่งซื้อ\s*[:：]?\s*([A-Z0-9]{8,})/i);
    return match ? match[1] : '';
  }

  function openOrderDetailFromCard(card) {
    if (!card) return false;

    const openUrlInNewTab = (url) => {
      try {
        chrome.runtime.sendMessage({ type: 'OPEN_ORDER_TAB', url }, (res) => {
          if (chrome.runtime.lastError || !res || !res.ok) {
            window.open(url, '_blank');
          }
        });
      } catch (_) {
        window.open(url, '_blank');
      }
    };

    // วิธีที่ 1: หาลิงก์ตรงไปหน้าคำสั่งซื้อ แล้วเปิดเป็นแท็บใหม่ 1 แท็บแบบโฟกัส
    const orderLink = card.querySelector('a[href*="/portal/sale/order/"]');
    if (orderLink && orderLink.href) {
      openUrlInNewTab(orderLink.href);
      return true;
    }

    // วิธีที่ 2: คลิกเพียงครั้งเดียวที่ข้อความหมายเลขคำสั่งซื้อ (ไม่คลิกซ้ำที่ parentElement เพื่อกันเปิด 2 แท็บ)
    const clickableTargets = Array.from(card.querySelectorAll('a, div, span'));
    const orderSnEl = clickableTargets.find(el =>
      el.children.length === 0 && /หมายเลขคำสั่งซื้อ/i.test(el.textContent.trim())
    );
    if (orderSnEl) {
      const anchor = orderSnEl.closest('a[href]');
      if (anchor && anchor.href) {
        openUrlInNewTab(anchor.href);
        return true;
      }
      orderSnEl.click();
      return true;
    }

    card.click();
    return true;
  }

  function injectOrderListButtons() {
    if (!isOrderListPage()) return;

    const nodes = Array.from(document.querySelectorAll('span, div'));
    const badges = nodes.filter((el) => {
      if (el.children.length > 0) return false;
      const t = el.textContent.trim();
      return t === 'Invoice Requested' || t === 'ขอใบกำกับภาษี';
    });

    for (const badge of badges) {
      const container = badge.parentElement;
      if (!container || container.querySelector('.vat-shopee-list-btn')) continue;

      const card = findOrderCardFromBadge(badge);
      if (isComsetOrder(card ? card.textContent : '')) continue;

      const orderSn = extractOrderSnFromCard(card);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vat-shopee-list-btn';
      btn.innerText = '📤 ส่ง VAT + แชท';
      btn.title = 'เปิดหน้าคำสั่งซื้อ -> ส่งใบกำกับภาษีเข้า Admin x บัญชี -> แชทแจ้งลูกค้า';
      btn.style.cssText = `
        background-color: #ee4d2d;
        color: #ffffff;
        border: none;
        border-radius: 4px;
        padding: 3px 10px;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        margin-right: 8px;
        margin-left: 4px;
        box-shadow: 0 1px 2px rgba(0,0,0,0.12);
        transition: background-color 0.2s;
        white-space: nowrap;
      `;

      btn.onmouseover = () => { btn.style.backgroundColor = '#d73211'; };
      btn.onmouseout = () => { btn.style.backgroundColor = '#ee4d2d'; };
      btn.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
      btn.addEventListener('mousedown', (e) => { e.stopPropagation(); });

      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        if (btn.disabled) return;

        const orderLink = card ? card.querySelector('a[href*="/portal/sale/order/"]') : null;
        const orderIdMatch = orderLink && orderLink.href ? orderLink.href.match(/\/order\/(\d+)/) : null;

        localStorage.setItem(AUTO_TASK_KEY, JSON.stringify({
          orderSn,
          orderId: orderIdMatch ? orderIdMatch[1] : '',
          autoClose: true,
          ts: Date.now()
        }));

        btn.innerText = '⏳ กำลังเปิดออเดอร์...';
        btn.disabled = true;
        openOrderDetailFromCard(card);

        setTimeout(() => {
          btn.innerText = '✅ เปิดออเดอร์แล้ว';
          btn.style.backgroundColor = '#26aa99';
          setTimeout(() => {
            btn.innerText = '📤 ส่ง VAT + แชท';
            btn.style.backgroundColor = '#ee4d2d';
            btn.disabled = false;
          }, 2000);
        }, 1200);
      };

      container.style.display = 'inline-flex';
      container.style.alignItems = 'center';
      container.style.flexWrap = 'nowrap';
      badge.before(btn);
    }
  }

  function tick() {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
    }
    if (isOrderDetailPage()) {
      injectDetailPageButton();
    } else if (isOrderListPage()) {
      injectOrderListButtons();
    }
  }

  function scheduleTick(delayMs = 350) {
    if (tickTimer) return;
    tickTimer = setTimeout(() => {
      tickTimer = null;
      tick();
    }, delayMs);
  }

  const observer = new MutationObserver(() => {
    scheduleTick(350);
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });

  scheduleTick(200);
})();
