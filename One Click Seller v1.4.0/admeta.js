(() => {
  'use strict';

  const COPY_BTN_ID = 'tts-admeta-copy-spec-btn';
  const COPY_BTN_DEFAULT_LABEL = '📋 คัดลอกสเปค';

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
      if (el.children.length === 0 && (el.textContent || '').trim() === 'สเปคคอมพิวเตอร์ตั้งต้น') {
        let container = el.parentElement;
        for (let depth = 0; depth < 3 && container && container !== document.body; depth++) {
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
      const text = (el.textContent || '').trim();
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
    for (let depth = 0; depth < 6 && container && container !== document.body; depth++) {
      const rect = container.getBoundingClientRect();
      if (rect.height >= minHeight && rect.width >= 300) {
        // หยุดเมื่อเจอการ์ดหัวข้อนี้ที่ยังไม่รวมหัวข้อถัดไปเข้าด้วยกัน
        const txt = container.textContent || '';
        const includesOtherSection =
          (headingKeyword.includes('ปรับแต่ง') && txt.includes('อุปกรณ์เสริม')) ||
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
    for (let d = 0; d < 3 && cur && cur !== document.body; d++) {
      if (cur.tagName === 'S' || cur.tagName === 'DEL') return true;
      const st = window.getComputedStyle(cur);
      if ((st.textDecorationLine || st.textDecoration || '').includes('line-through')) {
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
      for (let d = 0; d < 6 && cur && cur !== sectionRoot && cur !== document.body; d++) {
        const rect = cur.getBoundingClientRect();
        if (rect.height >= 36 && rect.height <= 240 && rect.width >= 260) {
          // ตรวจสอบว่าแถวนี้มีปุ่ม "เปลี่ยน" แค่ 1 ปุ่ม (ไม่ใช่ container รวมหลายแถว)
          const changeBtns = Array.from(cur.querySelectorAll('button, a, div[role="button"]')).filter(
            (b) => (b.textContent || '').replace(/\s+/g, ' ').trim() === 'เปลี่ยน'
          );
          if (changeBtns.length === 1 && cur.querySelector('img')) {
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
      /^(CPU|Mainboard|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|CS|Cooler|Liquid Cooler|Air Cooler|Monitor|Fan)\s*:\s*(.+)$/i;
    const LABEL_ONLY_REGEX =
      /^[^\wก-๙]*(CPU|Mainboard|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|CS|Cooler|Liquid Cooler|Air Cooler|Monitor|Fan)\s*$/i;
    const BARCODE_REGEX = /^(?:IHC\d+|\d{8,}|[A-Z]{2,5}\d{5,})$/i;
    const PRICE_BADGE_REGEX = /^(?:\+\s*฿?\s*[\d,]+|฿\s*[\d,]+(?:\.\d{1,2})?)$/;
    const QTY_PILL_REGEX = /^x\s*([2-9]|\d{2,})\s*ชิ้น$/i;

    let hasReplace = false;
    let hasIncluded = false;
    let hasUpgradePrice = false;
    let hasOldPart = false;
    let qtyTag = '';
    let detectedLabel = '';

    let colonMatchEl = null;
    let bestNameCandidate = '';

    const nodes = row.querySelectorAll('div, p, span, h3, h4, h5, li, td, dd');
    for (const el of nodes) {
      if (el.closest('button, input, [role="dialog"], [aria-modal="true"]')) continue;
      if (el.querySelector('img, button, input')) continue;
      if (!isElementVisible(el)) continue;

      const raw = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!raw || raw.length > 320) continue;

      if (raw.startsWith('เดิม:') || isStrikethrough(el)) {
        hasOldPart = true;
        continue;
      }

      if (raw === 'ทดแทน') {
        hasReplace = true;
        continue;
      }
      if (raw === 'รวมในชุด') {
        hasIncluded = true;
        continue;
      }
      if (QTY_PILL_REGEX.test(raw)) {
        qtyTag = `(${raw})`;
        continue;
      }
      if (PRICE_BADGE_REGEX.test(raw)) {
        hasUpgradePrice = true;
        continue;
      }
      if (raw === 'เปลี่ยน' || BARCODE_REGEX.test(raw) || raw.includes('สินค้าหมด')) {
        continue;
      }

      // 1) รูปแบบปกติบรรทัดเดียวมีเครื่องหมาย : เช่น "CPU: CPU (ซีพียู) INTEL ..."
      if (PART_PREFIX_REGEX.test(raw)) {
        const hasMatchingChild = Array.from(el.children).some((c) =>
          PART_PREFIX_REGEX.test((c.textContent || '').replace(/\s+/g, ' ').trim())
        );
        if (!hasMatchingChild) {
          colonMatchEl = el;
        }
        continue;
      }

      // 2) รูปแบบ 2 บรรทัด (รายการเพิ่ม/อัปเกรด/ทดแทน/Monitor): บรรทัดแรกเป็นชื่อหมวด
      if (!detectedLabel && LABEL_ONLY_REGEX.test(raw)) {
        const m = raw.match(LABEL_ONLY_REGEX);
        if (m) detectedLabel = m[1];
        continue;
      }

      // 3) เก็บชื่อสินค้าที่ยาวที่สุดในแถว (สำหรับรูปแบบ 2 บรรทัด)
      if (el.children.length === 0 || !Array.from(el.children).some((c) => QTY_PILL_REGEX.test((c.textContent || '').trim()))) {
        const fullText = getBestNodeText(el);
        // ตัดป้าย "x 2 ชิ้น" ออกถ้าติดอยู่ในข้อความเดียวกัน
        const cleanedFull = fullText.replace(/\s*x\s*\d+\s*ชิ้น\s*$/i, '').trim();
        if (
          cleanedFull.length > bestNameCandidate.length &&
          cleanedFull.length >= 8 &&
          !BARCODE_REGEX.test(cleanedFull) &&
          !PRICE_BADGE_REGEX.test(cleanedFull) &&
          !cleanedFull.startsWith('เดิม:')
        ) {
          bestNameCandidate = cleanedFull;
        }
      }
    }

    let statusTag = '';
    if (hasReplace) {
      statusTag = '(ทดแทน)';
    } else if (hasIncluded) {
      statusTag = '';
    } else if (hasUpgradePrice) {
      statusTag = '(อัปเกรด)';
    } else if (hasOldPart) {
      statusTag = '(ทดแทน)';
    }

    let formattedLine = '';
    if (colonMatchEl) {
      const rawContent = (colonMatchEl.textContent || '').replace(/\s+/g, ' ').trim();
      const rawMatch = rawContent.match(PART_PREFIX_REGEX);
      if (!rawMatch) return null;

      let label = rawMatch[1];
      let value = rawMatch[2];
      const titleAttr = getBestNodeText(colonMatchEl);
      if (titleAttr.length > rawContent.length) {
        const titleMatch = titleAttr.match(PART_PREFIX_REGEX);
        if (titleMatch) {
          label = titleMatch[1];
          value = titleMatch[2];
        } else if (!titleAttr.includes('ไม่มีสินค้าในเซ็ต')) {
          value = titleAttr;
        }
      }
      formattedLine = formatPartLine(label, value);
    } else if (bestNameCandidate) {
      let label = detectedLabel;
      if (!label) {
        const inferMatch = bestNameCandidate.match(
          /^(CPU|MAINBOARD|MB|VGA|RAM|SSD|HDD|M\.2|PSU|CASE|MONITOR|LIQUID COOLER|AIR COOLER|COOLER|FAN)\b/i
        );
        label = inferMatch ? inferMatch[1] : 'PART';
      }
      formattedLine = formatPartLine(label, bestNameCandidate);
    } else {
      return null;
    }

    const suffix = [qtyTag, statusTag].filter(Boolean).join(' ');
    return suffix ? `${formattedLine} ${suffix}` : formattedLine;
  }

  function extractAccessoryLines() {
    const accRoot = findSectionContainerByHeading('อุปกรณ์เสริม', 80);
    if (!accRoot) return [];
    if ((accRoot.textContent || '').includes('ยังไม่มีอุปกรณ์เสริม')) return [];

    const rows = [];
    const seenRows = new Set();
    const imgs = accRoot.querySelectorAll('img');

    for (const img of imgs) {
      if (!isElementVisible(img)) continue;
      let cur = img.parentElement;
      let foundRow = null;
      for (let d = 0; d < 6 && cur && cur !== accRoot && cur !== document.body; d++) {
        const rect = cur.getBoundingClientRect();
        if (rect.height >= 30 && rect.height <= 180 && rect.width >= 240) {
          const rowImgs = cur.querySelectorAll('img');
          const txt = cur.textContent || '';
          if (rowImgs.length === 1 && /฿\s*[\d,]+/.test(txt)) {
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

    const BARCODE_REGEX = /^(?:IHC\d+|\d{8,}|[A-Z]{2,5}\d{5,})$/i;
    const PRICE_REGEX = /^฿\s*[\d,]+(?:\.\d{1,2})?$/;
    const HEADER_REGEX = /^(?:รายการ|ราคา\/หน่วย|จำนวน|ราคารวม)/;
    const accLines = [];

    for (const row of rows) {
      let bestName = '';
      const nodes = row.querySelectorAll('div, p, span, h3, h4, h5, td');
      for (const el of nodes) {
        if (el.closest('button, input')) continue;
        if (el.querySelector('img, button, input')) continue;
        if (!isElementVisible(el)) continue;
        const raw = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!raw || raw.length < 6 || raw.length > 300) continue;
        if (BARCODE_REGEX.test(raw) || PRICE_REGEX.test(raw) || HEADER_REGEX.test(raw)) continue;
        if (/^[\d+\-\s]+$/.test(raw)) continue;

        const fullText = getBestNodeText(el);
        if (fullText.length > bestName.length) {
          bestName = fullText;
        }
      }

      if (!bestName) continue;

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

    if (!isSpecBuilderPage()) {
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

  function start() {
    initSpecObserver();
    runAutoSelect().catch(() => {});
    runInventoryAutoSearch().catch(() => {});
  }

  window.addEventListener('hashchange', () => {
    runAutoSelect().catch(() => {});
    runInventoryAutoSearch().catch(() => {});
  });

  if (document.body) {
    start();
  } else {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  }
})();
