// ==================== One Click Customer - Zaapi Content Script ====================
(function () {
  'use strict';

  const U = window.OCC_UTILS;
  if (!U) return;

  const BAR_ID = 'occ-zaapi-customer-bar';
  const POS_KEY = 'occ_zaapi_bar_pos';
  const COLLAPSE_KEY = 'occ_zaapi_bar_collapse';

  let highlightedEl = null;
  let highlightedPrev = null;
  let statusResetTimer = null;
  let loopTimer = null;

  function clearHighlight() {
    if (!highlightedEl || !highlightedPrev) return;
    try {
      highlightedEl.style.outline = highlightedPrev.outline;
      highlightedEl.style.outlineOffset = highlightedPrev.outlineOffset;
      highlightedEl.style.boxShadow = highlightedPrev.boxShadow;
      highlightedEl.style.borderRadius = highlightedPrev.borderRadius;
    } catch (_) {}
    highlightedEl = null;
    highlightedPrev = null;
  }

  function highlightBubble(el) {
    clearHighlight();
    if (!el || !el.style) return;
    highlightedEl = el;
    highlightedPrev = {
      outline: el.style.outline || '',
      outlineOffset: el.style.outlineOffset || '',
      boxShadow: el.style.boxShadow || '',
      borderRadius: el.style.borderRadius || ''
    };
    try {
      el.style.outline = '3px solid #00897b';
      el.style.outlineOffset = '3px';
      el.style.boxShadow = '0 0 0 6px rgba(0, 137, 123, 0.18)';
      if (!el.style.borderRadius) el.style.borderRadius = '10px';
      el.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    } catch (_) {}
  }

  function getCenterChatPaneBounds() {
    let left = window.innerWidth * 0.25;
    let right = window.innerWidth * 0.94;
    let top = 0;

    try {
      const composers = Array.from(document.querySelectorAll('textarea, [contenteditable="true"]')).filter(el => {
        const tag = (el.tagName || '').toUpperCase();
        const isEditable = tag === 'TEXTAREA' || el.getAttribute?.('contenteditable') === 'true';
        if (!isEditable) return false;
        if (el.closest?.(`#${BAR_ID}, #chat-order-helper-box, #chat-form-paste-box`)) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 220 && r.height >= 24 && r.top > window.innerHeight * 0.45;
      });
      if (composers.length > 0) {
        composers.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
        const cr = composers[0].getBoundingClientRect();
        const crRight = typeof cr.right === 'number' ? cr.right : (cr.left + (cr.width || 0));
        left = Math.max(left, cr.left - 36);
        right = Math.min(window.innerWidth, crRight + 48);
      }

      const headerEls = Array.from(document.querySelectorAll('div, span, p')).filter(el => {
        const txt = U.normalizeThai(el.innerText || '').trim();
        if (txt !== 'iHAVECPU') return false;
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.top < 140 && r.left > window.innerWidth * 0.15 && r.height > 0 && r.height < 40;
      });
      if (headerEls.length > 0) {
        const hr = headerEls[0].getBoundingClientRect();
        const hrBottom = typeof hr.bottom === 'number' ? hr.bottom : (hr.top + (hr.height || 0));
        const headerPaneLeft = Math.max(0, hr.left - 72);
        if (headerPaneLeft > left) left = headerPaneLeft;
        top = Math.max(top, hrBottom);
      }
    } catch (_) {}

    if (right - left < 240) {
      left = window.innerWidth * 0.30;
      right = window.innerWidth * 0.92;
    }
    return { left, right, top };
  }

  function isInsideCenterChatPane(rect, pane) {
    if (!rect || !pane) return false;
    const rectRight = typeof rect.right === 'number' ? rect.right : (rect.left + (rect.width || 0));
    return rect.left >= pane.left - 8 && rectRight <= pane.right + 16 && rect.top >= pane.top - 4;
  }

  function findLatestCustomerEntry() {
    const pane = getCenterChatPaneBounds();

    const candidates = Array.from(document.querySelectorAll('div, p, span')).filter(el => {
      if (el.closest?.(`#${BAR_ID}, #chat-order-helper-box, #chat-form-paste-box, [contenteditable="true"], textarea, input`)) {
        return false;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 28) return false;
      if (!isInsideCenterChatPane(r, pane)) return false;

      const txt = U.normalizeThai(el.innerText || '').trim();
      if (!txt || txt.length > 4500) return false;
      if (/^You\s*:|\nYou\s*:/i.test(txt) || txt.includes('นก (แอดมิน)')) return false;
      if (
        txt.includes('ดูทิกเก็ตก่อนหน้า') ||
        txt.includes('ถูกเปิดอัตโนมัติเมื่อ') ||
        txt.includes('มอบหมายทิกเก็ต') ||
        txt.includes('เพิ่มที่อยู่ สำหรับลูกค้ารายนี้') ||
        txt.includes('ทิกเก็ตนี้ถูกปิดแล้ว') ||
        txt.includes('เปิดทิกเก็ตอีกครั้ง') ||
        txt.includes('สร้างทิกเก็ตใหม่') ||
        /ทิกเก็ต\s*#[A-Z0-9]+\s*ถูกปิดโดย/.test(txt)
      ) {
        return false;
      }

      if (!U.extractPhoneNumber(txt)) return false;

      return (
        txt.includes('ที่อยู่') ||
        /\b\d{5}\b/.test(txt) ||
        /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|กรุงเทพ|กทม)/.test(txt) ||
        /(?:ลูกค้า|ชื่อลูกค้า|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:/.test(txt)
      );
    });

    if (candidates.length === 0) return null;

    const leaves = candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));
    leaves.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

    for (let i = leaves.length - 1; i >= 0; i--) {
      const el = leaves[i];
      const text = U.normalizeThai(el.innerText || '').trim();
      const info = U.parseCustomerText(text);
      if (info && info.formattedText && (info.phone || info.rawAddress)) {
        return { el, text, info };
      }
    }
    return null;
  }

  function setStatus(msg, color = '#047857', resetMs = 3500) {
    const el = document.getElementById('occ-zaapi-status');
    if (!el) return;
    el.textContent = msg;
    el.style.color = color;
    el.style.display = msg ? 'block' : 'none';
    clearTimeout(statusResetTimer);
    if (resetMs > 0) {
      statusResetTimer = setTimeout(() => {
        if (el.isConnected) {
          el.textContent = '';
          el.style.display = 'none';
        }
      }, resetMs);
    }
  }

  async function handleSendCustomer(entry) {
    const info = entry?.info || null;
    if (!info || !info.formattedText) {
      setStatus('ไม่พบข้อมูลลูกค้า/ที่อยู่ในแชทนี้', '#dc2626', 3500);
      return;
    }

    let copied = false;
    try {
      await navigator.clipboard.writeText(info.formattedText);
      copied = true;
    } catch (_) {}

    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = info.formattedText;
        ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch (_) {}
    }

    try {
      await chrome.storage.local.set({
        [U.STORAGE_KEY_COPIED_CUSTOMER]: {
          ...info,
          copiedAt: Date.now()
        }
      });
    } catch (_) {}

    const label = U.normalizeThai(info.name || info.phone || 'ข้อมูลลูกค้า');
    setStatus(`กำลังส่งวางลง Admeta: ${label}...`, '#0284c7', 0);

    try {
      const resp = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { type: 'OCC_PASTE_CUSTOMER_TO_OPEN_ADMETA', customer: info },
          (r) => {
            if (chrome.runtime?.lastError) {
              resolve({ ok: false, error: chrome.runtime.lastError.message });
            } else {
              resolve(r || { ok: false });
            }
          }
        );
      });

      if (resp && resp.ok) {
        const msg = resp.postalMatched === false
          ? `วางลง Admeta แล้ว (เช็กตำบล/ปณ.): ${label}`
          : `วางลง Admeta แล้ว: ${label}`;
        setStatus(msg, resp.postalMatched === false ? '#d97706' : '#047857', 4000);
        return;
      }
      if (resp && resp.notFound) {
        setStatus('คัดลอกแล้ว (ไม่พบแท็บ Admeta ที่เปิดอยู่)', '#d97706', 4500);
        return;
      }
      setStatus(`คัดลอกแล้ว (${resp?.error || 'วางลง Admeta ไม่สำเร็จ'})`, '#d97706', 5000);
    } catch (_) {
      setStatus(`คัดลอกลูกค้าแล้ว: ${label}`, '#047857', 3500);
    }
  }

  function makeDraggable(container) {
    let isDragging = false;
    let moved = false;
    let sx = 0, sy = 0, il = 0, it = 0;

    try {
      const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
        container.style.left = `${Math.min(Math.max(0, saved.left), Math.max(0, window.innerWidth - 60))}px`;
        container.style.top = `${Math.min(Math.max(0, saved.top), Math.max(0, window.innerHeight - 40))}px`;
        container.style.transform = 'none';
      }
    } catch (_) {}

    container.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      isDragging = true;
      moved = false;
      const r = container.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; il = r.left; it = r.top;
    });
    window.addEventListener('mousemove', (e) => {
      if (!isDragging || !container.isConnected) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      container.style.transform = 'none';
      container.style.left = `${Math.min(Math.max(0, il + dx), Math.max(0, window.innerWidth - container.offsetWidth))}px`;
      container.style.top = `${Math.min(Math.max(0, it + dy), Math.max(0, window.innerHeight - container.offsetHeight))}px`;
    });
    window.addEventListener('mouseup', () => {
      if (!isDragging) return;
      isDragging = false;
      if (moved) {
        const r = container.getBoundingClientRect();
        try { localStorage.setItem(POS_KEY, JSON.stringify({ left: Math.round(r.left), top: Math.round(r.top) })); } catch (_) {}
        const block = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
        container.addEventListener('click', block, { capture: true, once: true });
        setTimeout(() => container.removeEventListener('click', block, { capture: true }), 50);
      }
    });
  }

  function injectInlineSbOpenButtons() {
    if (!document.body) return;
    const pane = getCenterChatPaneBounds();
    const sbRe = /\b(SB-\d{4}-\d{3,6})\b/i;

    const candidates = Array.from(document.querySelectorAll('div, p, span')).filter(el => {
      if (el.closest?.(`#${BAR_ID}, #chat-order-helper-box, #chat-form-paste-box, [data-oc-sb-open-btn], button, a, [contenteditable="true"], textarea, input`)) {
        return false;
      }
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 14 || !isInsideCenterChatPane(r, pane)) return false;
      const txt = U.normalizeThai(el.innerText || '').trim();
      if (!txt || txt.length > 4500 || !sbRe.test(txt)) return false;
      if (/^You\s*:|\nYou\s*:/i.test(txt)) return false;
      return true;
    });

    const leaves = candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));

    for (const el of leaves) {
      const m = U.normalizeThai(el.innerText || '').match(sbRe);
      if (!m) continue;
      const sbCode = m[1].toUpperCase();
      if (
        el.querySelector(`[data-oc-sb-open-btn="${sbCode}"]`) ||
        el.parentElement?.querySelector(`:scope > [data-oc-sb-open-btn="${sbCode}"]`)
      ) {
        continue;
      }

      const link = document.createElement('a');
      link.setAttribute('data-oc-sb-open-btn', sbCode);
      link.href = `https://admeta.me/admin/spec-builder-v2/${encodeURIComponent(sbCode)}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'เปิด Admeta ↗';
      link.title = `เปิดสเปก ${sbCode} บน Admeta`;
      link.style.cssText = `
        display: inline-flex;
        align-items: center;
        margin-left: 8px;
        padding: 1px 8px;
        border-radius: 999px;
        background: #ffffff;
        color: #0369a1;
        border: 1px solid #7dd3fc;
        font-size: 11px;
        font-weight: 700;
        line-height: 1.5;
        text-decoration: none;
        vertical-align: middle;
        white-space: nowrap;
        cursor: pointer;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
      `;
      link.addEventListener('click', (e) => e.stopPropagation());
      link.addEventListener('mouseenter', () => { link.style.background = '#f0f9ff'; });
      link.addEventListener('mouseleave', () => { link.style.background = '#ffffff'; });
      el.appendChild(link);
    }
  }

  function renderBar() {
    injectInlineSbOpenButtons();

    // กันปุ่มซ้อนกรณีติดตั้งคู่กับ One Click ERP
    if (document.getElementById('chat-order-helper-box')) {
      const old = document.getElementById(BAR_ID);
      if (old) old.remove();
      return;
    }

    const entry = findLatestCustomerEntry();
    const existing = document.getElementById(BAR_ID);
    const btn = existing?.querySelector('#occ-btn-send-admeta');
    if (existing && btn) {
      btn.style.opacity = entry ? '1' : '0.65';
      btn.title = entry?.info
        ? U.normalizeThai(`ส่งข้อมูลลูกค้าไปวางหน้า Admeta ที่เปิดอยู่: ${entry.info.name || ''} ${entry.info.phone || ''}`).trim()
        : 'ไม่พบข้อมูลลูกค้าในแชทนี้';
      btn._entry = entry;
      return;
    }

    const container = document.createElement('div');
    container.id = BAR_ID;
    container.style.cssText = `
      position: fixed;
      top: 10px;
      left: 52%;
      transform: translateX(-50%);
      z-index: 999998;
      background: rgba(255, 255, 255, 0.97);
      border: 2px solid #00897b;
      padding: 5px 10px;
      border-radius: 26px;
      box-shadow: 0 3px 12px rgba(0,0,0,0.16);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: grab;
      user-select: none;
    `;

    let collapsed = false;
    try { collapsed = localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (_) {}

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.title = 'พับเก็บ / เปิดปุ่ม (ลากย้ายตำแหน่งได้)';
    toggleBtn.style.cssText = `
      background: #f1f3f4;
      color: #333;
      border: 1px solid #d0d7de;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      font-weight: bold;
      font-size: 11px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
    `;

    const wrap = document.createElement('div');
    wrap.style.cssText = 'position: relative; display: flex; align-items: center; gap: 6px;';

    const sendBtn = document.createElement('button');
    sendBtn.id = 'occ-btn-send-admeta';
    sendBtn.type = 'button';
    sendBtn.textContent = 'วางลง Admeta';
    sendBtn._entry = entry;
    sendBtn.style.cssText = `
      background: #00897b;
      color: #ffffff;
      border: none;
      padding: 5px 13px;
      border-radius: 18px;
      font-weight: 700;
      font-size: 12.5px;
      cursor: pointer;
      white-space: nowrap;
      opacity: ${entry ? '1' : '0.65'};
    `;
    sendBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      clearHighlight();
      const fresh = findLatestCustomerEntry();
      await handleSendCustomer(fresh || sendBtn._entry);
    });
    sendBtn.addEventListener('mouseenter', () => {
      if (sendBtn._entry?.el) highlightBubble(sendBtn._entry.el);
    });
    sendBtn.addEventListener('mouseleave', () => clearHighlight());

    const statusPill = document.createElement('div');
    statusPill.id = 'occ-zaapi-status';
    statusPill.style.cssText = `
      display: none;
      position: absolute;
      top: calc(100% + 8px);
      left: 50%;
      transform: translateX(-50%);
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 999px;
      padding: 4px 12px;
      font-size: 12px;
      font-weight: 600;
      box-shadow: 0 4px 12px rgba(15,23,42,0.14);
      white-space: nowrap;
      max-width: 340px;
      overflow: hidden;
      text-overflow: ellipsis;
    `;

    const applyCollapse = () => {
      wrap.style.display = collapsed ? 'none' : 'flex';
      toggleBtn.textContent = collapsed ? '▾' : '▴';
      container.style.padding = collapsed ? '4px' : '5px 10px';
      try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (_) {}
    };
    toggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      collapsed = !collapsed;
      applyCollapse();
    });

    wrap.appendChild(sendBtn);
    wrap.appendChild(statusPill);
    container.appendChild(toggleBtn);
    container.appendChild(wrap);
    document.body.appendChild(container);
    makeDraggable(container);
    applyCollapse();
  }

  function scheduleRender() {
    clearTimeout(loopTimer);
    loopTimer = setTimeout(renderBar, 300);
  }

  if (document.body) {
    renderBar();
    new MutationObserver(scheduleRender).observe(document.body, { childList: true, subtree: true });
    setInterval(renderBar, 3000);
  }
})();
