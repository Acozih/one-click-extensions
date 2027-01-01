(() => {
  'use strict';

  const COPY_BTN_ID = 'tts-admeta-copy-spec-btn';
  const COPY_BTN_DEFAULT_LABEL = 'คัดลอกสเปค';
  const STORAGE_SHOW_COPY_SPEC_KEY = 'showAdmetaCopySpecBtn';

  let showCopySpecBtn = true;

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function isSpecBuilderPage() {
    return /^\/admin\/spec-builder/i.test(window.location.pathname || '');
  }

  function isInventoryPage() {
    return /^\/admin\/inventory(?:\/|$)/i.test(window.location.pathname || '');
  }

  function getHashParam(key) {
    const hash = window.location.hash || '';
    const match = hash.match(new RegExp(`(?:^#|&)${escapeRegex(key)}=([^&]+)`));
    if (!match) return null;
    try {
      return decodeURIComponent(match[1]).trim() || null;
    } catch {
      return null;
    }
  }

  function clearHashIfMatches(key) {
    const hash = window.location.hash || '';
    if (!new RegExp(`(?:^#|&)${escapeRegex(key)}=`).test(hash)) return;
    try {
      history.replaceState(history.state, '', window.location.pathname + window.location.search);
    } catch {}
  }

  function getTargetCode() {
    return getHashParam('tts_code');
  }

  function getInventoryQuery() {
    return getHashParam('tts_inv');
  }

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    return true;
  }

  function setNativeInputValue(input, value) {
    if (!input || input.disabled || input.readOnly) return false;
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (setter) {
      setter.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: value
      })
    );
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return input.value === value;
  }

  function findSearchInput() {
    const inputs = document.querySelectorAll('input[type="text"], input[type="search"], input:not([type])');
    for (const input of inputs) {
      if (input.disabled || input.readOnly || !isElementVisible(input)) continue;
      const ph = input.getAttribute('placeholder') || '';
      if (ph.includes('พิมพ์ชื่อเซ็ต') || ph.includes('งบประมาณ') || ph.includes('DIY')) {
        return input;
      }
    }
    // สำรอง: หา input ที่มองเห็นได้ในพื้นที่หลัก (เฉพาะหน้า spec-builder)
    for (const input of inputs) {
      if (input.disabled || input.readOnly || !isElementVisible(input)) continue;
      const rect = input.getBoundingClientRect();
      if (rect.width > 200 && rect.height > 20 && rect.top > 50) {
        return input;
      }
    }
    return null;
  }

  function isAlreadyOnSpecDetail() {
    if (!document.body) return false;
    return (document.body.textContent || '').includes('ปรับแต่งและอัปเกรดชิ้นส่วน');
  }

  function findAndClickComsetCard(code) {
    // ป้องกัน \b หลัง '-' ทำให้ MAR25-01 ไปตรงกับ MAR25-01-PRO หรือ X-MAR25-01
    const exactRegex = new RegExp(`(?<![A-Za-z0-9_-])${escapeRegex(code)}(?![A-Za-z0-9_-])`, 'i');
    const elements = document.querySelectorAll('div, p, span, h3, h4, h5, a');

    for (const el of elements) {
      if (el.querySelector('img, input, button')) continue;
      const text = (el.textContent || '').trim();
      if (!text || text.length > 260) continue;
      if (!exactRegex.test(text)) continue;

      // ข้ามถ้ามีลูกข้างในที่ตรงรหัสอยู่แล้ว (เอา element ที่เล็กที่สุดที่เก็บชื่อโปร)
      const hasMatchingChild = Array.from(el.children).some((c) =>
        exactRegex.test((c.textContent || '').trim())
      );
      if (hasMatchingChild) continue;

      if (!isElementVisible(el)) continue;

      // ตรวจสอบว่าอยู่ในกล่องการ์ดสินค้าที่มีราคา ฿ (รองรับทั้งการ์ดที่มี img, svg หรือ icon font)
      let card = el.parentElement;
      for (let d = 0; d < 6 && card && card !== document.body; d++) {
        const crect = card.getBoundingClientRect();
        if (crect.width > 100 && crect.width < 680 && crect.height > 100 && crect.height < 640) {
          const hasPrice = /฿\s*[\d,]+/.test(card.textContent || '');
          if (hasPrice) {
            // คลิกที่ตัวชื่อโปรให้ bubble ขึ้นไปที่ตัวการ์ด โดยไม่โดนปุ่มขยายรูปมุมขวาบน
            el.click();
            return true;
          }
        }
        card = card.parentElement;
      }
    }
    return false;
  }

  let isAutoSelectRunning = false;

  async function runAutoSelect() {
    if (isAutoSelectRunning || !isSpecBuilderPage()) return;
    const code = getTargetCode();
    if (!code) return;

    isAutoSelectRunning = true;
    try {
      // 1. รอช่องค้นหาโหลดขึ้นมา (สูงสุด 12 วินาที)
      let searchInput = null;
      for (let i = 0; i < 40; i++) {
        if (!isSpecBuilderPage()) return;
        if (isAlreadyOnSpecDetail()) {
          clearHashIfMatches('tts_code');
          return;
        }
        searchInput = findSearchInput();
        if (searchInput) break;
        await new Promise((r) => setTimeout(r, 300));
      }
      if (!searchInput) {
        clearHashIfMatches('tts_code');
        return;
      }

      // 2. กรอกรหัสโปรลงช่องค้นหา
      setNativeInputValue(searchInput, code);

      // 3. รอผลการค้นหาและคลิกเลือกการ์ดที่ตรงกับรหัสโปรอัตโนมัติ (สูงสุด ~10 วินาที)
      await new Promise((r) => setTimeout(r, 600));
      let clickedOnce = false;
      for (let i = 0; i < 30; i++) {
        if (!isSpecBuilderPage()) return;
        if (isAlreadyOnSpecDetail()) {
          clearHashIfMatches('tts_code');
          return;
        }
        if (!clickedOnce || i % 3 === 0) {
          if (findAndClickComsetCard(code)) {
            clickedOnce = true;
          }
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      clearHashIfMatches('tts_code');
    } finally {
      isAutoSelectRunning = false;
    }
  }

  const CASE_PICKER_SHORT_URL_REGEX = /https:\/\/admeta\.me\/case-picker\/s\/[A-Za-z0-9_-]+/i;
  const CASE_BRANCH_FALLBACK_LABELS = {
    '1': '1 - นครนายก',
    '21': '21 - คลังกรุงเทพ',
    '2': '2 - รังสิต',
    '3': '3 - รามอินทรา',
    '4': '4 - บางนา',
    '5': '5 - พระราม 2'
  };

  function isAdmetaLoginPage() {
    if (/\/login(?:[/?#]|$)/i.test(window.location.pathname || '')) return true;
    const pwdInputs = document.querySelectorAll('input[type="password"]');
    for (const inp of pwdInputs) {
      if (isElementVisible(inp)) return true;
    }
    return false;
  }

  function sendCaseLinkResult(reqId, payload) {
    try {
      chrome.runtime.sendMessage({
        type: 'ADMETA_CASE_LINK_RESULT',
        reqId,
        ...payload
      });
    } catch (_) {}
  }

  async function selectBranchIfNeeded(branchId) {
    const targetId = String(branchId || '1').trim();
    const idPrefixRegex = new RegExp(`^\\s*(?:สาขา\\s*)?${escapeRegex(targetId)}(?:\\s*[-–:|]|\\s|$)`, 'i');

    // 1. Native <select> branch dropdown
    const selects = document.querySelectorAll('select');
    for (const sel of selects) {
      if (!isElementVisible(sel)) continue;
      const options = Array.from(sel.options || []);
      const looksLikeBranch = options.some((opt) =>
        /นครนายก|คลังกรุงเทพ|รังสิต|รามอินทรา|บางนา|พระราม\s*2|สาขา/i.test(opt.textContent || '')
      );
      if (!looksLikeBranch) continue;

      const matchOpt = options.find(
        (opt) =>
          String(opt.value).trim() === targetId ||
          idPrefixRegex.test((opt.textContent || '').replace(/\s+/g, ' ').trim())
      );
      if (matchOpt) {
        const label = (matchOpt.textContent || '').replace(/\s+/g, ' ').trim();
        if (sel.value !== matchOpt.value) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')?.set;
          if (setter) setter.call(sel, matchOpt.value);
          else sel.value = matchOpt.value;
          sel.dispatchEvent(new Event('input', { bubbles: true }));
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 400));
        }
        return { matched: true, label };
      }
    }

    // 2. Custom combobox / button dropdown (e.g. Radix / Headless UI)
    const triggers = document.querySelectorAll('button[role="combobox"], button[aria-haspopup="listbox"], button');
    for (const btn of triggers) {
      if (btn.disabled || !isElementVisible(btn)) continue;
      const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 80) continue;
      const isBranchTrigger = /นครนายก|คลังกรุงเทพ|รังสิต|รามอินทรา|บางนา|พระราม\s*2|เลือกสาขา/i.test(txt);
      if (!isBranchTrigger) continue;

      if (idPrefixRegex.test(txt)) {
        return { matched: true, label: txt };
      }

      btn.click();
      await new Promise((r) => setTimeout(r, 260));
      const optionNodes = document.querySelectorAll('[role="option"], [role="menuitem"], li, button');
      for (const opt of optionNodes) {
        if (opt === btn || !isElementVisible(opt)) continue;
        const optText = (opt.textContent || '').replace(/\s+/g, ' ').trim();
        if (!optText || optText.length > 100) continue;
        if (idPrefixRegex.test(optText)) {
          opt.click();
          await new Promise((r) => setTimeout(r, 400));
          return { matched: true, label: optText };
        }
      }
      // Close dropdown if not matched
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      break;
    }

    return { matched: false, label: CASE_BRANCH_FALLBACK_LABELS[targetId] || targetId };
  }

  function findCaseLinkButton() {
    const candidates = document.querySelectorAll('button, a, [role="button"]');
    let partialMatch = null;
    for (const el of candidates) {
      if (el.disabled || !isElementVisible(el)) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 48) continue;
      if (txt === 'ลิงก์เลือกเคส') return el;
      if (txt.includes('ลิงก์เลือกเคส') && !partialMatch) {
        partialMatch = el;
      }
    }
    return partialMatch;
  }

  function extractCaseNameFromSpecDetail() {
    try {
      const specRoot = findSectionContainerByHeading('ปรับแต่งและอัปเกรดชิ้นส่วน', 120);
      if (!specRoot) return '';
      const rows = extractComponentRows(specRoot);
      for (const row of rows) {
        const line = parseComponentRow(row);
        if (line && /^-\s*CASE\s*:/i.test(line)) {
          return line.replace(/^-\s*CASE\s*:\s*/i, '').trim();
        }
      }
    } catch (_) {}
    return '';
  }

  function findSelectNewSpecButton() {
    const candidates = document.querySelectorAll('button, a, [role="button"]');
    let partialMatch = null;
    for (const el of candidates) {
      if (el.disabled || !isElementVisible(el)) continue;
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 48) continue;
      if (txt === 'เลือกสเปกใหม่') return el;
      if (txt.includes('เลือกสเปกใหม่') && !partialMatch) {
        partialMatch = el;
      }
    }
    return partialMatch;
  }

  function findCaseLinkModalRoot() {
    const textareas = document.querySelectorAll('textarea');
    for (const ta of textareas) {
      if (!isElementVisible(ta)) continue;
      const val = (ta.value || '').trim();
      if (!CASE_PICKER_SHORT_URL_REGEX.test(val)) continue;
      const dialog = ta.closest('[role="dialog"], [aria-modal="true"]');
      if (dialog && isElementVisible(dialog)) return dialog;
      let cur = ta.parentElement;
      for (let d = 0; d < 8 && cur && cur !== document.body; d++) {
        if ((cur.textContent || '').includes('ส่งให้ลูกค้าเลือกเคส')) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return ta.parentElement;
    }

    const dialogs = document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
    for (const dlg of dialogs) {
      if (isElementVisible(dlg) && (dlg.textContent || '').includes('ส่งให้ลูกค้าเลือกเคส')) {
        return dlg;
      }
    }
    return null;
  }

  async function closeCaseLinkModalIfOpen() {
    const modalRoot = findCaseLinkModalRoot();
    if (!modalRoot) return;

    // Try clicking the modal's close button (× / ✕ / ปิด / aria-label="Close")
    const buttons = modalRoot.querySelectorAll('button, [role="button"]');
    let closeBtn = null;
    for (const btn of buttons) {
      if (btn.disabled || !isElementVisible(btn)) continue;
      const txt = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      const aria = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
      if (
        /^[×✕✖xX]$/.test(txt) ||
        txt === 'ปิด' ||
        /close|ปิด/i.test(aria)
      ) {
        closeBtn = btn;
        break;
      }
    }

    if (closeBtn) {
      closeBtn.click();
    } else {
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          code: 'Escape',
          keyCode: 27,
          bubbles: true,
          cancelable: true
        })
      );
    }

    // Wait briefly for modal to disappear
    for (let i = 0; i < 16; i++) {
      await new Promise((r) => setTimeout(r, 80));
      if (!findCaseLinkModalRoot()) return;
      if (i === 5) {
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            code: 'Escape',
            keyCode: 27,
            bubbles: true,
            cancelable: true
          })
        );
      }
    }
  }

  function findCaseLinkModalResult(fallbackBranchLabel, expectedSetCode = '', prevUrl = '', elapsedMs = 0) {
    const expectedUpper = String(expectedSetCode || '').trim().toUpperCase();
    const prevUrlLower = String(prevUrl || '').trim().toLowerCase();
    const textareas = document.querySelectorAll('textarea');
    let bestTextarea = null;
    let bestModalRoot = null;
    let bestUrlMatch = null;

    for (const ta of textareas) {
      if (!isElementVisible(ta)) continue;
      const val = (ta.value || '').trim();
      const urlMatch = val.match(CASE_PICKER_SHORT_URL_REGEX);
      if (!urlMatch) continue;

      let modalRoot = ta.closest('[role="dialog"], [aria-modal="true"]');
      if (!modalRoot) {
        let cur = ta.parentElement;
        for (let d = 0; d < 8 && cur && cur !== document.body; d++) {
          if ((cur.textContent || '').includes('ส่งให้ลูกค้าเลือกเคส')) {
            modalRoot = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }

      if (modalRoot && (modalRoot.textContent || '').includes('ส่งให้ลูกค้าเลือกเคส')) {
        bestTextarea = ta;
        bestModalRoot = modalRoot;
        bestUrlMatch = urlMatch;
        break;
      }

      if (!bestTextarea) {
        bestTextarea = ta;
        bestModalRoot = modalRoot || ta.parentElement;
        bestUrlMatch = urlMatch;
      }
    }

    if (!bestTextarea || !bestUrlMatch) return null;

    const message = (bestTextarea.value || '').trim();
    const url = bestUrlMatch[0];
    const hasExpectedSetCode = !expectedUpper || message.toUpperCase().includes(expectedUpper);
    const isFreshUrl = !prevUrlLower || url.toLowerCase() !== prevUrlLower;

    // Guard against stale modal text from a previously generated set on a warm tab
    if (prevUrlLower && !isFreshUrl) {
      if (!hasExpectedSetCode || elapsedMs < 2500) {
        return null;
      }
    }
    if (!hasExpectedSetCode && !prevUrlLower && elapsedMs < 2500) {
      return null;
    }

    const modalText = (bestModalRoot?.textContent || '').replace(/\s+/g, ' ').trim();

    let caseName = '';
    const caseMatch =
      modalText.match(/(?:เคสในเซ็ต|เคสเดิม|เคสปัจจุบัน|เคสเริ่มต้น)\s*[:：]?\s*([^·•|\n]{4,100})/) ||
      message.match(/(?:เคสในเซ็ต|เคสเดิม|เคสปัจจุบัน|CASE)\s*[:：]\s*([^\n]{4,100})/i);
    if (caseMatch) {
      caseName = caseMatch[1].replace(/\s*(?:สาขา|สต็อก|คัดลอก|ส่งให้ลูกค้า).*$/, '').trim();
    }
    if (!caseName) {
      caseName = extractCaseNameFromSpecDetail();
    }

    let stockCount = null;
    const stockMatch = modalText.match(/(?:มีสต็อก|สต็อก|พบ|เลือกได้|ทั้งหมด)\s*(\d+)\s*(?:รุ่น|รายการ|แบบ|เคส|ชิ้น)?/i) ||
      modalText.match(/(\d+)\s*(?:รุ่น|รายการ|แบบ|เคส)/i);
    if (stockMatch) {
      const parsed = parseInt(stockMatch[1], 10);
      if (Number.isFinite(parsed)) stockCount = parsed;
    }

    let branchLabel = fallbackBranchLabel || '';
    const branchMatch = modalText.match(/สาขา\s*[:：]?\s*([0-9]+\s*-\s*[^\s·•|]+(?:\s*\([^)]+\))?|[^\n·•|]{2,32})/);
    if (branchMatch) {
      branchLabel = branchMatch[1].trim();
    }

    return {
      url,
      message,
      caseName,
      stockCount,
      branchLabel
    };
  }

  let isAutoCaseLinkRunning = false;

  async function executeAutoCaseLink({ setCode, branchId = '1', reqId, prevUrl = '', isWarmReuse = false }) {
    if (!setCode || !reqId) return;

    // Wait briefly if a previous run is just finishing its cleanup
    for (let i = 0; i < 20 && isAutoCaseLinkRunning; i++) {
      await new Promise((r) => setTimeout(r, 150));
    }
    if (isAutoCaseLinkRunning) {
      sendCaseLinkResult(reqId, { ok: false, error: 'BUSY' });
      return;
    }

    isAutoCaseLinkRunning = true;

    try {
      if (isAdmetaLoginPage()) {
        sendCaseLinkResult(reqId, { ok: false, error: 'NOT_LOGGED_IN' });
        return;
      }

      if (!isSpecBuilderPage()) {
        sendCaseLinkResult(reqId, { ok: false, error: 'NOT_SPEC_BUILDER' });
        return;
      }

      // 0. On warm tab reuse: close any open case-link modal and return to set search view
      if (isWarmReuse) {
        await closeCaseLinkModalIfOpen();

        const resetBtn = findSelectNewSpecButton();
        if (resetBtn) {
          resetBtn.click();
          for (let i = 0; i < 25; i++) {
            await new Promise((r) => setTimeout(r, 120));
            if (!isAlreadyOnSpecDetail() && findSearchInput()) break;
          }
        }
      }

      // 1. Wait for Spec Builder UI (search input or detail page)
      let searchInput = null;
      const waitPollMs = isWarmReuse ? 120 : 220;
      const waitMaxLoops = isWarmReuse ? 45 : 55;
      for (let i = 0; i < waitMaxLoops; i++) {
        if (isAdmetaLoginPage()) {
          sendCaseLinkResult(reqId, { ok: false, error: 'NOT_LOGGED_IN' });
          return;
        }
        if (!isWarmReuse && isAlreadyOnSpecDetail()) break;
        searchInput = findSearchInput();
        if (searchInput) break;
        if (isWarmReuse && isAlreadyOnSpecDetail()) {
          const resetBtn = findSelectNewSpecButton();
          if (resetBtn) resetBtn.click();
        }
        await new Promise((r) => setTimeout(r, waitPollMs));
      }

      if (!isAlreadyOnSpecDetail() && !searchInput) {
        sendCaseLinkResult(reqId, { ok: false, error: 'PAGE_NOT_READY' });
        return;
      }

      // 2. Select requested branch if selector is available
      let branchInfo = await selectBranchIfNeeded(branchId);

      // 3. Search and select the target set if not already on detail page
      if (!isAlreadyOnSpecDetail() && searchInput) {
        if (searchInput.value === setCode) {
          setNativeInputValue(searchInput, '');
          await new Promise((r) => setTimeout(r, 80));
        }
        setNativeInputValue(searchInput, setCode);
        await new Promise((r) => setTimeout(r, isWarmReuse ? 220 : 450));

        let clickedOnce = false;
        const searchPollMs = isWarmReuse ? 140 : 220;
        const searchMaxLoops = isWarmReuse ? 50 : 40;
        for (let i = 0; i < searchMaxLoops; i++) {
          if (isAdmetaLoginPage()) {
            sendCaseLinkResult(reqId, { ok: false, error: 'NOT_LOGGED_IN' });
            return;
          }
          if (isAlreadyOnSpecDetail()) break;
          if (!clickedOnce || i % 3 === 0) {
            if (findAndClickComsetCard(setCode)) {
              clickedOnce = true;
            }
          }
          await new Promise((r) => setTimeout(r, searchPollMs));
        }

        if (!isAlreadyOnSpecDetail()) {
          sendCaseLinkResult(reqId, { ok: false, error: 'SET_NOT_FOUND' });
          return;
        }
      }

      // 4. Re-check branch on spec detail view (in case branch selector renders here)
      await new Promise((r) => setTimeout(r, isWarmReuse ? 120 : 250));
      const detailBranchInfo = await selectBranchIfNeeded(branchId);
      if (detailBranchInfo.matched) {
        branchInfo = detailBranchInfo;
      }

      // 5. Find and click "ลิงก์เลือกเคส" button
      let caseLinkBtn = null;
      const btnPollMs = isWarmReuse ? 120 : 200;
      for (let i = 0; i < 30; i++) {
        caseLinkBtn = findCaseLinkButton();
        if (caseLinkBtn) break;
        await new Promise((r) => setTimeout(r, btnPollMs));
      }
      if (!caseLinkBtn) {
        sendCaseLinkResult(reqId, { ok: false, error: 'CASE_LINK_BTN_NOT_FOUND' });
        return;
      }
      caseLinkBtn.click();

      // 6. Wait for "ส่งให้ลูกค้าเลือกเคส" modal textarea with /case-picker/s/... URL
      let modalResult = null;
      const modalStart = Date.now();
      const modalPollMs = isWarmReuse ? 120 : 200;
      const modalMaxLoops = isWarmReuse ? 75 : 50;
      for (let i = 0; i < modalMaxLoops; i++) {
        const elapsedMs = Date.now() - modalStart;
        modalResult = findCaseLinkModalResult(branchInfo.label, setCode, prevUrl, elapsedMs);
        if (modalResult) break;
        await new Promise((r) => setTimeout(r, modalPollMs));
      }

      if (!modalResult) {
        sendCaseLinkResult(reqId, { ok: false, error: 'MODAL_TIMEOUT' });
        return;
      }

      sendCaseLinkResult(reqId, {
        ok: true,
        data: {
          setCode: setCode.toUpperCase(),
          branchId,
          url: modalResult.url,
          message: modalResult.message,
          caseName: modalResult.caseName,
          stockCount: modalResult.stockCount,
          branchLabel: modalResult.branchLabel || branchInfo.label
        }
      });
      if (!isWarmReuse) {
        clearHashIfMatches('tts_case_link');
      }
    } catch (err) {
      sendCaseLinkResult(reqId, {
        ok: false,
        error: 'SCRIPT_ERROR',
        detail: String(err?.message || err)
      });
    } finally {
      isAutoCaseLinkRunning = false;
    }
  }

  async function runAutoCaseLink() {
    const setCode = getHashParam('tts_case_link');
    const reqId = getHashParam('tts_req');
    if (!setCode || !reqId) return;
    const branchId = getHashParam('tts_branch') || '1';
    await executeAutoCaseLink({ setCode, branchId, reqId, prevUrl: '', isWarmReuse: false });
  }

  if (chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== 'object') return false;
      if (msg.type === 'ADMETA_CASE_LINK_RUN') {
        const setCode = String(msg.setCode || '').trim();
        const branchId = String(msg.branchId || '1').trim();
        const reqId = String(msg.reqId || '').trim();
        const prevUrl = String(msg.prevUrl || '').trim();
        if (!setCode || !reqId) {
          sendResponse({ ok: false, error: 'INVALID_ARGS' });
          return false;
        }
        sendResponse({ ok: true, accepted: true });
        executeAutoCaseLink({
          setCode,
          branchId,
          reqId,
          prevUrl,
          isWarmReuse: true
        }).catch(() => {});
        return false;
      }
      return false;
    });
  }

  let copyFeedbackTimer = null;

  function showCopyFeedback(btn, label, bgColor) {
    if (copyFeedbackTimer) {
      clearTimeout(copyFeedbackTimer);
      copyFeedbackTimer = null;
    }
    btn.textContent = label;
    btn.style.background = bgColor;
    copyFeedbackTimer = setTimeout(() => {
      copyFeedbackTimer = null;
      if (!btn.isConnected) return;
      btn.textContent = btn.dataset.defaultLabel || COPY_BTN_DEFAULT_LABEL;
      btn.style.background = '#0d9488';
    }, 1500);
  }

  async function copyText(text, btn) {
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      try {
        ta.focus();
        ta.select();
        copied = Boolean(document.execCommand('copy'));
      } catch {
        copied = false;
      } finally {
        ta.remove();
      }
    }

    if (copied) {
      showCopyFeedback(btn, 'คัดลอกสเปคแล้ว ✓', '#0f766e');
    } else {
      showCopyFeedback(btn, 'คัดลอกไม่สำเร็จ', '#dc2626');
    }
  }

  function extractSetCode() {
    const badges = document.querySelectorAll('div, span, p, h1, h2, h3, h4, h5, h6');
    for (const el of badges) {
      if ((el.textContent || '').replace(/\s+/g, ' ').trim() === 'สเปคคอมพิวเตอร์ตั้งต้น') {
        const hasSameChild = Array.from(el.children || []).some(
          (c) => (c.textContent || '').replace(/\s+/g, ' ').trim() === 'สเปคคอมพิวเตอร์ตั้งต้น'
        );
        if (hasSameChild) continue;
        let container = el.parentElement;
        for (let depth = 0; depth < 5 && container && container !== document.body; depth++) {
          const text = (container.textContent || '').trim();
          const m = text.match(
            /(?<![A-Za-z0-9_-])((?:SHOPEE|LAZADA)-\d+[A-Z0-9-]*|[A-Z]{2,6}\d{2}[A-Z0-9]*-[A-Z0-9]+(?:-[A-Z0-9]+)*)(?![A-Za-z0-9_-])/i
          );
          if (m) return m[1].toUpperCase();
          container = container.parentElement;
        }
      }
    }
    return null;
  }

  function formatPartLine(rawLabel, rawValue) {
    let label = rawLabel.trim();
    let value = rawValue.trim();

    if (/^Monitor$/i.test(label)) {
      label = 'MONITOR';
    }

    // กรณี CS: LIQUID COOLER (ชุดน้ำปิด) ... หรือ AIR COOLER (...) ... หรือ COOLER (ชุดระบายความร้อน) ...
    // ระวังไม่ตัดคำว่า COOLER ออกจากชื่อแบรนด์ เช่น COOLER MASTER
    if (/^CS$/i.test(label)) {
      const coolerMatch = value.match(
        /^(?:(LIQUID COOLER|AIR COOLER|CPU COOLER)\s*(?:\([^)]*\))?|(COOLER)\s*\([^)]*\))\s+(.+)$/i
      );
      if (coolerMatch) {
        label = (coolerMatch[1] || coolerMatch[2]).toUpperCase();
        value = coolerMatch[3].trim();
      } else {
        label = 'COOLER';
      }
    } else {
      // 1) ตัดคำหมวดหมู่ซ้ำที่มีวงเล็บภาษาไทย เช่น "CPU (ซีพียู) ", "MAINBOARD (เมนบอร์ด)", "VGA(การ์ดจอ) ", "CASE (เคส) ", "MONITOR (จอมอนิเตอร์) "
      const thaiPrefixRegex =
        /^(?:CPU|MAINBOARD|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|MONITOR|COOLER|LIQUID COOLER|AIR COOLER|CPU COOLER|FAN)\s*\([^)]*[ก-๙][^)]*\)\s*/i;
      if (thaiPrefixRegex.test(value)) {
        value = value.replace(thaiPrefixRegex, '').trim();
      } else {
        // 2) ตัดคำหมวดหมู่ซ้ำภาษาอังกฤษที่ตามด้วยช่องว่าง (ไม่ตัดคำที่ชนชื่อแบรนด์ เช่น FANTECH, COOLER MASTER, CASE, M.2)
        value = value
          .replace(
            /^(?:CPU|MAINBOARD|VGA|RAM|SSD|HDD|PSU|MONITOR|LIQUID COOLER|AIR COOLER|CPU COOLER)\s+/i,
            ''
          )
          .trim();
      }
    }

    return `- ${label}: ${value}`;
  }

  function findSectionContainerByHeading(headingKeyword, minHeight = 80) {
    const nodes = document.querySelectorAll('div, span, p, h1, h2, h3, h4, h5, h6');
    let headingEl = null;
    for (const el of nodes) {
      if (el.closest('textarea, input, [contenteditable="true"]')) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text.includes(headingKeyword) || text.length > 140) continue;
      const hasMatchingChild = Array.from(el.children).some((c) =>
        (c.textContent || '').includes(headingKeyword)
      );
      if (!hasMatchingChild && isElementVisible(el)) {
        headingEl = el;
        break;
      }
    }
    if (!headingEl) return null;

    let container = headingEl.parentElement;
    for (let depth = 0; depth < 7 && container && container !== document.body; depth++) {
      const rect = container.getBoundingClientRect();
      if (rect.height >= minHeight && rect.width >= 300) {
        // หยุดเมื่อเจอการ์ดหัวข้อนี้ที่ยังไม่รวมหัวข้อถัดไปเข้าด้วยกัน
        const txt = container.textContent || '';
        const includesOtherSection =
          (headingKeyword.includes('ปรับแต่ง') && txt.includes('อุปกรณ์เสริม และ สินค้าอิสระ')) ||
          (headingKeyword.includes('อุปกรณ์เสริม') && txt.includes('ปรับแต่งและอัปเกรดชิ้นส่วน'));
        if (!includesOtherSection) {
          return container;
        }
      }
      container = container.parentElement;
    }
    return headingEl.parentElement;
  }

  function getBestNodeText(el) {
    const raw = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const titleSource =
      (el.getAttribute('title') || '').trim() ||
      (el.querySelector?.('[title]')?.getAttribute('title') || '').trim() ||
      (el.parentElement?.getAttribute('title') || '').trim();
    const titleAttr = titleSource.replace(/\s+/g, ' ').trim();
    return titleAttr.length > raw.length ? titleAttr : raw;
  }

  function isStrikethrough(el) {
    let cur = el;
    for (let d = 0; d < 4 && cur && cur !== document.body; d++) {
      if (cur.tagName === 'S' || cur.tagName === 'DEL' || cur.tagName === 'STRIKE') return true;
      const cls = typeof cur.className === 'string' ? cur.className : '';
      if (cls.includes('line-through')) return true;
      const st = window.getComputedStyle(cur);
      if ((st.textDecorationLine || st.textDecoration || '').includes('line-through')) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function isInsideOldPartElement(el, rowRoot) {
    let cur = el;
    for (let d = 0; d < 3 && cur && cur !== rowRoot && cur !== document.body; d++) {
      // หยุดทันทีถ้าเป็นกล่องหุ้มหลายบรรทัด (มี div/p ลูกข้างใน) เพื่อไม่ให้ข้ามชื่อสินค้าใหม่ที่อยู่บรรทัดถัดไป
      if (cur.querySelector('div, p')) break;
      const t = (cur.textContent || '').replace(/\s+/g, ' ').trim();
      if (/^(?:เดิม\s*:|เปลี่ยนจาก)/i.test(t)) return true;
      if (/^[^\wก-๙]*(?:CPU|Mainboard|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|CS|Cooler|Liquid Cooler|Air Cooler|Monitor|Fan)\s+เดิม\s*:/i.test(t)) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function extractComponentRows(sectionRoot) {
    const rows = [];
    const seenRows = new Set();
    const buttons = sectionRoot.querySelectorAll('button, a, div[role="button"]');

    for (const btn of buttons) {
      if (!isElementVisible(btn)) continue;
      const btnText = (btn.textContent || '').replace(/\s+/g, ' ').trim();
      if (btnText !== 'เปลี่ยน') continue;

      let cur = btn.parentElement;
      let foundRow = null;
      for (let d = 0; d < 7 && cur && cur !== sectionRoot && cur !== document.body; d++) {
        const rect = cur.getBoundingClientRect();
        if (rect.height >= 36 && rect.height <= 260 && rect.width >= 260) {
          // ตรวจสอบว่าแถวนี้มีปุ่ม "เปลี่ยน" แค่ 1 ปุ่ม (ไม่ใช่ container รวมหลายแถว)
          const changeBtns = Array.from(cur.querySelectorAll('button, a, div[role="button"]')).filter(
            (b) => isElementVisible(b) && (b.textContent || '').replace(/\s+/g, ' ').trim() === 'เปลี่ยน'
          );
          if (changeBtns.length === 1 && (cur.querySelector('img') || rect.width >= 360)) {
            foundRow = cur;
            break;
          }
        }
        cur = cur.parentElement;
      }

      if (foundRow && !seenRows.has(foundRow)) {
        seenRows.add(foundRow);
        rows.push(foundRow);
      }
    }
    return rows;
  }

  function parseComponentRow(row) {
    const rowText = (row.textContent || '').replace(/\s+/g, ' ').trim();
    if (!rowText || rowText.includes('ไม่มีสินค้าในเซ็ต')) return null;

    const PART_PREFIX_REGEX =
      /^[^\wก-๙]*(CPU|Mainboard|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|CS|Cooler|Liquid Cooler|Air Cooler|Monitor|Fan)\s*:\s*(.+)$/i;
    const LABEL_ONLY_REGEX =
      /^[^\wก-๙]*(CPU|Mainboard|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|CS|Cooler|Liquid Cooler|Air Cooler|Monitor|Fan)(?:\s+เดิม\s*:.*)?$/i;
    const BARCODE_REGEX = /^(?:IHC\d+|\d{8,16}(?:\/\d{1,3})?|[A-Z]{2,5}\d{5,})$/i;
    const PRICE_BADGE_REGEX = /^[+\-−]?\s*฿?\s*[+\-−]?\s*[\d,]+(?:\.\d{1,2})?\s*(?:บาท|\.-)?$/;
    const QTY_PILL_REGEX = /^\(?x\s*([2-9]|\d{2,})(?:\s*ชิ้น)?\)?$/i;

    const hasReplace = /(?:^|\s)ทดแทน(?:\s|$)/.test(rowText);
    const hasIncluded = /(?:^|\s)รวมในชุด(?:\s|$)/.test(rowText);
    let hasUpgradePrice = false;
    let hasOldPart = rowText.includes('เดิม:') || rowText.includes('เปลี่ยนจาก') || Boolean(row.querySelector('s, del, strike, [class*="line-through"]'));
    let qtyTag = '';
    let detectedLabel = '';

    // ตรวจจับชื่อหมวดหมู่จากต้นแถว (รองรับทั้ง "RAM เดิม: ...", "SSD เดิม: ...", "Monitor", "CPU: ...")
    const rowCatMatch = rowText.match(
      /^[^\wก-๙]*(CPU|Mainboard|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|CS|Cooler|Liquid Cooler|Air Cooler|Monitor|Fan)(?=\s*[:]|[\s]+เดิม\s*:|\s)/i
    );
    if (rowCatMatch) {
      detectedLabel = rowCatMatch[1];
    }

    const activeCandidates = [];
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let textNode;
    while ((textNode = walker.nextNode())) {
      const parent = textNode.parentElement;
      if (!parent || !isElementVisible(parent)) continue;
      if (parent.closest('button, input, textarea, [role="dialog"], [aria-modal="true"], style, script, svg')) continue;

      const raw = (textNode.textContent || '').replace(/\s+/g, ' ').trim();
      if (!raw || raw.length > 320) continue;

      if (isStrikethrough(parent) || isInsideOldPartElement(parent, row)) {
        hasOldPart = true;
        if (!detectedLabel) {
          const m = raw.match(LABEL_ONLY_REGEX);
          if (m) detectedLabel = m[1];
        }
        continue;
      }

      if (raw === 'ทดแทน' || raw === 'รวมในชุด' || raw === 'เปลี่ยน' || raw === 'ลบ' || raw.includes('สินค้าหมด')) {
        continue;
      }

      const qtyMatch = raw.match(QTY_PILL_REGEX);
      if (qtyMatch) {
        qtyTag = `(x${qtyMatch[1]} ชิ้น)`;
        continue;
      }

      if (PRICE_BADGE_REGEX.test(raw) && /\d/.test(raw) && (raw.includes('฿') || raw.includes('+') || raw.includes(','))) {
        hasUpgradePrice = true;
        continue;
      }

      if (BARCODE_REGEX.test(raw)) {
        continue;
      }

      if (LABEL_ONLY_REGEX.test(raw)) {
        if (!detectedLabel) {
          const m = raw.match(LABEL_ONLY_REGEX);
          if (m) detectedLabel = m[1];
        }
        continue;
      }

      const titleFull = (parent.getAttribute('title') || parent.parentElement?.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
      const candidateText = titleFull.length > raw.length && !titleFull.includes('เดิม:') ? titleFull : raw;

      // 1) รูปแบบปกติบรรทัดเดียวมี : เช่น "CPU: CPU (ซีพียู) INTEL ..."
      const prefixMatch = candidateText.match(PART_PREFIX_REGEX);
      if (prefixMatch) {
        activeCandidates.push({
          label: prefixMatch[1],
          value: prefixMatch[2].trim(),
          score: prefixMatch[2].trim().length + 100
        });
        continue;
      }

      // 2) ชื่อสินค้าแบบ 2 บรรทัด (รายการทดแทน / อัปเกรด / ซื้อเพิ่ม เช่น RAM, SSD, CASE, Monitor)
      const cleaned = candidateText.replace(/\s*\(?x\s*\d+\s*ชิ้น\)?\s*$/i, '').trim();
      if (cleaned.length >= 6 && !BARCODE_REGEX.test(cleaned) && !PRICE_BADGE_REGEX.test(cleaned)) {
        let fontWeight = 400;
        try {
          const fw = window.getComputedStyle(parent).fontWeight;
          fontWeight = fw === 'bold' ? 700 : (parseInt(fw, 10) || 400);
        } catch {}
        activeCandidates.push({
          label: detectedLabel,
          value: cleaned,
          score: cleaned.length + (fontWeight >= 600 ? 60 : 0)
        });
      }
    }

    if (activeCandidates.length === 0) return null;
    activeCandidates.sort((a, b) => b.score - a.score);
    const best = activeCandidates[0];

    let label = best.label || detectedLabel;
    if (!label) {
      const inferMatch = best.value.match(
        /^(CPU|MAINBOARD|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|MONITOR|LIQUID COOLER|AIR COOLER|COOLER|FAN)\b/i
      );
      label = inferMatch ? inferMatch[1] : 'PART';
    }

    let statusTag = '';
    if (hasReplace) {
      statusTag = '(ทดแทน)';
    } else if (hasIncluded) {
      statusTag = '';
    } else if (hasUpgradePrice && hasOldPart) {
      statusTag = '(อัปเกรด)';
    } else if (hasUpgradePrice && !hasOldPart) {
      statusTag = '(ซื้อเพิ่ม)';
    } else if (hasOldPart) {
      statusTag = '(ทดแทน)';
    }

    const formattedLine = formatPartLine(label, best.value);
    const suffix = [qtyTag, statusTag].filter(Boolean).join(' ');
    return suffix ? `${formattedLine} ${suffix}` : formattedLine;
  }

  function extractAccessoryLines() {
    const accRoot =
      findSectionContainerByHeading('อุปกรณ์เสริม และ สินค้าอิสระ', 60) ||
      findSectionContainerByHeading('อุปกรณ์เสริม', 60);
    if (!accRoot) return [];
    if ((accRoot.textContent || '').replace(/\s+/g, '').includes('ยังไม่มีอุปกรณ์เสริม')) return [];

    const rows = [];
    const seenRows = new Set();
    const addRow = (r) => {
      if (!r || r === accRoot || seenRows.has(r)) return;
      seenRows.add(r);
      rows.push(r);
    };

    // 1) รองรับตาราง <tr> (โครงสร้างหลักของ Admeta V2: รายการ | ราคา/หน่วย | จำนวน | ราคารวม)
    const tableRows = Array.from(accRoot.querySelectorAll('tr')).filter((tr) => {
      if (!isElementVisible(tr)) return false;
      const txt = (tr.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.includes('ราคา/หน่วย') || txt.includes('อุปกรณ์เสริม และ สินค้าอิสระ')) return false;
      return /฿\s*[\d,]+/.test(txt) || Boolean(tr.querySelector('input'));
    });
    for (const tr of tableRows) addRow(tr);

    // 2) สำรอง: ค้นหาจาก <img> หรือป้ายราคา ฿... สำหรับ layout ที่ไม่ใช่ <table>
    if (rows.length === 0) {
      const anchors = [
        ...Array.from(accRoot.querySelectorAll('img')),
        ...Array.from(accRoot.querySelectorAll('span, div, p, td')).filter((el) => {
          if (el.closest('button, input') || (el.children || []).length > 1) return false;
          const t = (el.textContent || '').replace(/\s+/g, '');
          return /^฿\d[\d,]*(?:\.\d{1,2})?$/.test(t);
        })
      ];
      for (const anchor of anchors) {
        if (!isElementVisible(anchor)) continue;
        let cur = anchor.parentElement;
        for (let d = 0; d < 7 && cur && cur !== accRoot && cur !== document.body; d++) {
          const rect = cur.getBoundingClientRect();
          const txt = (cur.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt.includes('ราคา/หน่วย') || txt.includes('อุปกรณ์เสริม และ สินค้าอิสระ')) break;
          if (rect.height >= 30 && rect.height <= 220 && rect.width >= 240 && /฿\s*[\d,]+/.test(txt)) {
            if (cur.querySelectorAll('button').length >= 1) {
              addRow(cur);
              break;
            }
          }
          cur = cur.parentElement;
        }
      }
    }

    const leafRows = rows.filter((r) => !rows.some((other) => other !== r && r.contains(other)));

    const BARCODE_REGEX = /^(?:IHC\d+|\d{8,16}(?:\/\d{1,3})?|[A-Z]{2,5}\d{5,})$/i;
    const PRICE_REGEX = /^[+\-−]?\s*฿?\s*[\d,]+(?:\.\d{1,2})?\s*(?:บาท|\.-)?$/;
    const HEADER_REGEX = /^(?:รายการ|ราคา\/หน่วย|จำนวน|ราคารวม)/;
    const accLines = [];

    for (const row of leafRows) {
      const nameCandidates = [];
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      let tn;
      while ((tn = walker.nextNode())) {
        const parent = tn.parentElement;
        if (!parent || !isElementVisible(parent)) continue;
        if (parent.closest('button, input, textarea, style, script, svg')) continue;
        const raw = (tn.textContent || '').replace(/\s+/g, ' ').trim();
        if (!raw || raw.length < 6 || raw.length > 300) continue;
        if (BARCODE_REGEX.test(raw) || PRICE_REGEX.test(raw) || HEADER_REGEX.test(raw)) continue;
        if (/^[\d+\-\s]+$/.test(raw)) continue;

        const titleFull = (parent.getAttribute('title') || parent.parentElement?.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
        const bestText = titleFull.length > raw.length ? titleFull : raw;
        let fontWeight = 400;
        try {
          const fw = window.getComputedStyle(parent).fontWeight;
          fontWeight = fw === 'bold' ? 700 : (parseInt(fw, 10) || 400);
        } catch {}
        nameCandidates.push({ text: bestText, score: bestText.length + (fontWeight >= 600 ? 40 : 0) });
      }

      if (nameCandidates.length === 0) continue;
      nameCandidates.sort((a, b) => b.score - a.score);
      const bestName = nameCandidates[0].text;

      // อ่านจำนวนชิ้นของอุปกรณ์เสริม (จาก input หรือเลขระหว่างปุ่ม - กับ +)
      let qty = 1;
      const qtyInput = row.querySelector('input[type="number"], input[type="text"]');
      if (qtyInput && /^\d+$/.test((qtyInput.value || '').trim())) {
        qty = parseInt(qtyInput.value.trim(), 10) || 1;
      } else {
        const qtyNodes = row.querySelectorAll('span, div');
        for (const qn of qtyNodes) {
          if (qn.children.length > 0) continue;
          const qt = (qn.textContent || '').trim();
          if (/^\d{1,2}$/.test(qt)) {
            const pText = (qn.parentElement?.textContent || '').replace(/\s+/g, '');
            if (pText.includes('-') && pText.includes('+')) {
              qty = parseInt(qt, 10) || 1;
              break;
            }
          }
        }
      }

      const qtySuffix = qty > 1 ? ` x${qty}` : '';
      accLines.push(`- อุปกรณ์เสริม: ${bestName} (ซื้อเพิ่ม)${qtySuffix}`);
    }

    return accLines;
  }

  function extractSpecText() {
    const specRoot = findSectionContainerByHeading('ปรับแต่งและอัปเกรดชิ้นส่วน', 120);
    const lines = [];

    if (specRoot) {
      const compRows = extractComponentRows(specRoot);
      for (const row of compRows) {
        const line = parseComponentRow(row);
        if (line) lines.push(line);
      }
    }

    // เพิ่มรายการจากหัวข้อ "อุปกรณ์เสริม และ สินค้าอิสระ"
    const accLines = extractAccessoryLines();
    lines.push(...accLines);

    const setCode = extractSetCode();
    if (lines.length === 0) return null;
    return setCode ? `${setCode}\n${lines.join('\n')}` : lines.join('\n');
  }

  let copyBtnAnchor = null;
  let copyBtnAnchorMode = 'before';
  let repositionRaf = null;

  function removeCopySpecButton() {
    const existing = document.getElementById(COPY_BTN_ID);
    if (existing) existing.remove();
    copyBtnAnchor = null;
  }

  function positionCopySpecButton() {
    const btn = document.getElementById(COPY_BTN_ID);
    if (!btn) return;
    if (!isSpecBuilderPage() || !copyBtnAnchor || !isElementVisible(copyBtnAnchor)) {
      btn.style.display = 'none';
      return;
    }

    const rect = copyBtnAnchor.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
      btn.style.display = 'none';
      return;
    }

    btn.style.display = 'inline-flex';
    const btnRect = btn.getBoundingClientRect();
    const btnW = btnRect.width || 110;
    const btnH = btnRect.height || 26;

    const top = Math.max(4, Math.min(window.innerHeight - btnH - 4, rect.top + (rect.height - btnH) / 2));
    let left;
    if (copyBtnAnchorMode === 'before') {
      left = Math.max(8, rect.left - btnW - 8);
    } else {
      left = Math.max(8, rect.right - btnW - 8);
    }
    btn.style.top = `${Math.round(top)}px`;
    btn.style.left = `${Math.round(left)}px`;
  }

  function scheduleReposition() {
    if (!document.getElementById(COPY_BTN_ID)) return;
    if (repositionRaf) return;
    repositionRaf = requestAnimationFrame(() => {
      repositionRaf = null;
      positionCopySpecButton();
    });
  }

  function findCopyButtonAnchor() {
    const nodes = document.querySelectorAll('button, a, div, span');
    for (const el of nodes) {
      const text = (el.textContent || '').trim();
      if (!text.includes('แนะนำอัปเกรด') || text.length > 40) continue;
      const hasMatchingChild = Array.from(el.children).some((c) =>
        (c.textContent || '').includes('แนะนำอัปเกรด')
      );
      if (hasMatchingChild) continue;
      const target = el.closest('button, a') || el;
      if (isElementVisible(target)) {
        return { el: target, mode: 'before' };
      }
    }

    for (const el of nodes) {
      const text = (el.textContent || '').trim();
      if (text.includes('ปรับแต่งและอัปเกรดชิ้นส่วน') && text.length < 120) {
        const hasMatchingChild = Array.from(el.children).some((c) =>
          (c.textContent || '').includes('ปรับแต่งและอัปเกรดชิ้นส่วน')
        );
        if (!hasMatchingChild && el.parentElement && isElementVisible(el.parentElement)) {
          return { el: el.parentElement, mode: 'inside-right' };
        }
      }
    }
    return null;
  }

  function ensureCopySpecButton() {
    if (!document.body) return;

    if (!showCopySpecBtn || !isSpecBuilderPage()) {
      removeCopySpecButton();
      return;
    }

    const existing = document.getElementById(COPY_BTN_ID);
    if (existing) {
      if (copyBtnAnchor && isElementVisible(copyBtnAnchor)) {
        positionCopySpecButton();
        return;
      }
      // ตรวจสอบอีกครั้งว่ายังอยู่หน้า spec detail หรือไม่
      if (!isAlreadyOnSpecDetail()) {
        removeCopySpecButton();
        return;
      }
      const newAnchor = findCopyButtonAnchor();
      if (newAnchor) {
        copyBtnAnchor = newAnchor.el;
        copyBtnAnchorMode = newAnchor.mode;
        positionCopySpecButton();
      } else {
        existing.style.display = 'none';
      }
      return;
    }

    if (!isAlreadyOnSpecDetail()) return;

    const anchor = findCopyButtonAnchor();
    if (!anchor) return;
    copyBtnAnchor = anchor.el;
    copyBtnAnchorMode = anchor.mode;

    // วางปุ่มไว้ที่ document.body (นอก React tree) เพื่อไม่ให้กระทบ React reconciliation
    const copyBtn = document.createElement('button');
    copyBtn.id = COPY_BTN_ID;
    copyBtn.type = 'button';
    copyBtn.dataset.defaultLabel = COPY_BTN_DEFAULT_LABEL;
    copyBtn.textContent = COPY_BTN_DEFAULT_LABEL;
    Object.assign(copyBtn.style, {
      position: 'fixed',
      zIndex: '40',
      padding: '5px 12px',
      fontSize: '12px',
      fontWeight: '600',
      color: '#ffffff',
      background: '#0d9488',
      border: 'none',
      borderRadius: '9999px',
      cursor: 'pointer',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px',
      whiteSpace: 'nowrap',
      flexShrink: '0',
      boxShadow: '0 1px 3px rgba(0, 0, 0, 0.18)'
    });

    copyBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const specText = extractSpecText();
      if (specText) {
        copyText(specText, copyBtn).catch(() => {});
      } else {
        showCopyFeedback(copyBtn, 'ไม่พบรายการสเปค', '#b45309');
      }
    });

    document.body.appendChild(copyBtn);
    positionCopySpecButton();
  }

  let specBtnTimer = null;
  function initSpecObserver() {
    if (!document.body) return;
    const specObserver = new MutationObserver(() => {
      if (!isSpecBuilderPage()) {
        if (document.getElementById(COPY_BTN_ID)) removeCopySpecButton();
        return;
      }
      if (specBtnTimer) clearTimeout(specBtnTimer);
      specBtnTimer = setTimeout(ensureCopySpecButton, 300);
    });
    specObserver.observe(document.body, { childList: true, subtree: true });
    setTimeout(ensureCopySpecButton, 600);
  }

  window.addEventListener('scroll', scheduleReposition, true);
  window.addEventListener('resize', scheduleReposition);

  function findInventorySearchInput() {
    const inputs = document.querySelectorAll('input[type="text"], input[type="search"], input:not([type])');
    for (const input of inputs) {
      if (input.disabled || input.readOnly || !isElementVisible(input)) continue;
      const ph = input.getAttribute('placeholder') || '';
      if (ph.includes('Product Code') || ph.includes('ชื่อสินค้า') || ph.includes('SN')) {
        const rect = input.getBoundingClientRect();
        if (rect.width > 120 && rect.height > 15) return input;
      }
    }
    return null;
  }

  function clickInventoryStockTabIfNeeded() {
    // หา interactive element (button, a, [role="tab"]) ก่อน เพื่อไม่ไปคลิก parent div ที่ไม่รับ event
    const interactive = document.querySelectorAll('button, a, [role="tab"]');
    for (const el of interactive) {
      if (el.disabled || !isElementVisible(el)) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text === 'Stock') {
        const rect = el.getBoundingClientRect();
        if (rect.width > 30 && rect.height > 15 && rect.top >= 0 && rect.top < window.innerHeight * 0.6) {
          el.click();
          return true;
        }
      }
    }

    // สำรอง: หา leaf div/span ที่ตรงคำว่า Stock
    const fallbackNodes = document.querySelectorAll('div, span');
    for (const el of fallbackNodes) {
      if (!isElementVisible(el)) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text !== 'Stock') continue;
      const hasMatchingChild = Array.from(el.children).some(
        (c) => (c.textContent || '').replace(/\s+/g, ' ').trim() === 'Stock'
      );
      if (hasMatchingChild) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 30 && rect.height > 15 && rect.top >= 0 && rect.top < window.innerHeight * 0.6) {
        el.click();
        return true;
      }
    }
    return false;
  }

  function isMatchingSearchButton(btn) {
    if (!btn || btn.disabled || !isElementVisible(btn)) return false;
    const text = (btn.textContent || '').replace(/\s+/g, ' ').trim();
    // ตรงเฉพาะคำว่า "ค้นหา" (ไม่ไปตรงกับ "ล้างการค้นหา" หรือ "ยกเลิกการค้นหา")
    if (text !== 'ค้นหา') return false;
    const rect = btn.getBoundingClientRect();
    return rect.width > 40 && rect.height > 20;
  }

  function findInventorySearchButton(searchInput) {
    // 1. ค้นหาปุ่ม "ค้นหา" ภายใน form หรือ container ใกล้เคียงกับช่องค้นหาก่อน
    if (searchInput) {
      const form = searchInput.closest('form');
      if (form) {
        for (const btn of form.querySelectorAll('button')) {
          if (isMatchingSearchButton(btn)) return btn;
        }
      }
      let container = searchInput.parentElement;
      for (let depth = 0; depth < 5 && container && container !== document.body; depth++) {
        for (const btn of container.querySelectorAll('button')) {
          if (isMatchingSearchButton(btn)) return btn;
        }
        container = container.parentElement;
      }
    }

    // 2. สำรอง: หาปุ่ม "ค้นหา" ที่มองเห็นได้ในหน้า
    for (const btn of document.querySelectorAll('button')) {
      if (isMatchingSearchButton(btn)) return btn;
    }
    return null;
  }

  let isInventorySearchRunning = false;

  async function runInventoryAutoSearch() {
    if (isInventorySearchRunning || !isInventoryPage()) return;
    const query = getInventoryQuery();
    if (!query) return;

    isInventorySearchRunning = true;
    try {
      // 1. รอช่องค้นหาหน้า Stock โหลดขึ้นมา (ถ้าอยู่แท็บอื่น เช่น ภาพรวม ให้กดแท็บ Stock ก่อน และลองซ้ำหากยังไม่สลับ)
      let searchInput = null;
      for (let i = 0; i < 40; i++) {
        if (!isInventoryPage()) return;
        searchInput = findInventorySearchInput();
        if (searchInput) break;
        if (i === 3 || i === 8 || i === 15) {
          clickInventoryStockTabIfNeeded();
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      if (!searchInput) {
        clearHashIfMatches('tts_inv');
        return;
      }

      // รอให้หน้า Inventory โหลดข้อมูลคลังสินค้าเริ่มต้นนิ่งก่อน เพื่อไม่ให้ฟอร์มรีเซ็ตค่าทิ้ง
      await new Promise((r) => setTimeout(r, 700));

      // 2. วางชื่อรุ่น / รหัสสินค้าลงช่องคำค้นหา และตรวจซ้ำว่าไม่โดนหน้าเว็บล้างค่า
      for (let attempt = 0; attempt < 4; attempt++) {
        if (!isInventoryPage()) return;
        searchInput = findInventorySearchInput();
        if (!searchInput) break;
        if (searchInput.value !== query) {
          setNativeInputValue(searchInput, query);
        }
        await new Promise((r) => setTimeout(r, 350));
        searchInput = findInventorySearchInput();
        if (searchInput && searchInput.value === query) break;
      }

      if (!searchInput || searchInput.value !== query) {
        clearHashIfMatches('tts_inv');
        return;
      }

      // 3. กดปุ่ม "ค้นหา" สีแดงให้อัตโนมัติ
      const searchBtn = findInventorySearchButton(searchInput);
      if (searchBtn) {
        searchBtn.click();
      } else if (searchInput.form && typeof searchInput.form.requestSubmit === 'function') {
        searchInput.form.requestSubmit();
      } else {
        searchInput.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            bubbles: true,
            cancelable: true
          })
        );
      }

      // รอให้ค้นหาเสร็จก่อนค่อยลบ hash (เฉพาะถ้ายังเป็น tts_inv อยู่) โดยคง history.state เดิมไว้
      setTimeout(() => {
        clearHashIfMatches('tts_inv');
      }, 1500);
    } finally {
      isInventorySearchRunning = false;
    }
  }

  function loadCopySpecBtnSetting() {
    if (!chrome?.storage?.sync) return;
    chrome.storage.sync.get({ [STORAGE_SHOW_COPY_SPEC_KEY]: true }, (items) => {
      if (chrome.runtime?.lastError) return;
      showCopySpecBtn = items?.[STORAGE_SHOW_COPY_SPEC_KEY] !== false;
      if (showCopySpecBtn) {
        ensureCopySpecButton();
      } else {
        removeCopySpecButton();
      }
    });
  }

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync' || !changes[STORAGE_SHOW_COPY_SPEC_KEY]) return;
      showCopySpecBtn = changes[STORAGE_SHOW_COPY_SPEC_KEY].newValue !== false;
      if (showCopySpecBtn) {
        ensureCopySpecButton();
      } else {
        removeCopySpecButton();
      }
    });
  }

  function start() {
    loadCopySpecBtnSetting();
    initSpecObserver();
    runAutoCaseLink().catch(() => {});
    runAutoSelect().catch(() => {});
    runInventoryAutoSearch().catch(() => {});
  }

  window.addEventListener('hashchange', () => {
    runAutoCaseLink().catch(() => {});
    runAutoSelect().catch(() => {});
    runInventoryAutoSearch().catch(() => {});
  });

  if (document.body) {
    start();
  } else {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  }
})();
