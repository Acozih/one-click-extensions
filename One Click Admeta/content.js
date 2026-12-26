// Combined Copy Tools
// Copy all is intentionally excluded and remains unchanged.

// ===== Shared Extension Settings (Live Sync with Popup) =====
const ONE_CLICK_SETTINGS = (() => {
  'use strict';
  const SETTINGS_KEY = 'oneClickAdmetaSettings';
  const DEFAULTS = {
    hideFreebies: true,
    includeSbCode: true,
    showCardCalcButton: true,
    autoCloseAfterCopy: false
  };
  let current = Object.assign({}, DEFAULTS);
  const listeners = new Set();

  const applyUpdate = (raw) => {
    current = Object.assign({}, DEFAULTS, raw || {});
    listeners.forEach((fn) => {
      try { fn(current); } catch (_) {}
    });
  };

  try {
    chrome.storage?.local?.get([SETTINGS_KEY], (res) => {
      if (res && res[SETTINGS_KEY]) applyUpdate(res[SETTINGS_KEY]);
    });
    chrome.storage?.onChanged?.addListener((changes, areaName) => {
      if (areaName === 'local' && changes[SETTINGS_KEY]) {
        applyUpdate(changes[SETTINGS_KEY].newValue);
      }
    });
  } catch (_) {}

  return {
    get: () => current,
    onChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
})();

// ===== Admeta copy Phatform =====
(() => {
  'use strict';
  if (!location.hostname.endsWith('admeta.me')) return;
// ==========================================
// 1. ระบบดักจับการคลิกปุ่ม "ยืนยันดึงข้อมูล" -> กด "เริ่มคำนวณราคาขายสุทธิ" อัตโนมัติ
// ==========================================
document.addEventListener('click', (e) => {
  const target = e.target instanceof Element ? e.target.closest('button, [role="button"]') : null;
  if (!target) return;

  const text = target.textContent.trim();
  // จับเลข SB กรณีผู้ใช้กด "ดึงสเปค SB" ด้วยตัวเอง
  if (text.includes('ดึงสเปค SB')) {
    const sbInputs = Array.from(document.querySelectorAll('input:not([type="hidden"])'));
    for (const inp of sbInputs) {
      const m = String(inp.value || '').match(/\b(SB-[A-Z0-9-]+)\b/i);
      if (m) {
        window.__admetaCurrentSbCode = m[1].toUpperCase();
        break;
      }
    }
  }

  if (window.__admetaAutoDiyRunning) return;
  if (text.length > 40) return;
  if ((text.includes('ยืนยัน') && text.includes('ดึงข้อมูล')) || text === 'ยืนยัน' || text === 'ตกลง') {
    setTimeout(() => {
      const isVisibleAndEnabled = (el) => {
        if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
      };
      const allButtons = Array.from(document.querySelectorAll('button, [role="button"]'));
      const calcBtn = allButtons.find(b => isVisibleAndEnabled(b) && b.textContent.trim().includes('เริ่มคำนวณราคาขายสุทธิ'));
      if (calcBtn) {
        calcBtn.click();
      }
    }, 800);
  }
}, true);


// ==========================================
// 2. ฟังก์ชันดึงข้อมูล (แสดงเฉพาะชื่อสินค้า และราคาลงขายสุวัติด้านล่าง)
// ==========================================
function copyPlatformPrices(platform, btnElement) {
  const tables = Array.from(document.querySelectorAll('table'));
  const resultTable = tables.find(t => t.textContent.includes('ราคาลงขายสุทธิ') && t.textContent.includes('Shopee'));

  if (!resultTable) {
    alert('ยังไม่พบตารางผลลัพธ์ กรุณากดปุ่ม "เริ่มคำนวณราคาขายสุทธิ" ก่อนครับ');
    return;
  }

  const colIndexMap = {
    'Shopee': 2,
    'Lazada': 3,
    'TikTok Shop': 4
  };
  const targetCol = colIndexMap[platform];

  const rows = Array.from(resultTable.querySelectorAll('tbody tr'));
  const parsedRows = [];
  let netTotal = '-';
  let hasPcSet = false;

  const getZeroPriceSubItemNames = () => {
    const names = new Set();
    const cbs = Array.from(document.querySelectorAll('input[type="checkbox"], [role="checkbox"]'));
    for (const cb of cbs) {
      const isChecked = (cb.tagName === 'INPUT' && cb.type === 'checkbox')
        ? cb.checked
        : cb.getAttribute('aria-checked') === 'true';
      if (!isChecked) continue;

      let row = cb.parentElement;
      let bestRow = row;
      for (let i = 0; i < 8 && row && row !== document.body; i++) {
        const count = row.querySelectorAll('input[type="checkbox"], [role="checkbox"]').length;
        if (count === 1) {
          bestRow = row;
          row = row.parentElement;
        } else {
          break;
        }
      }
      if (!bestRow) continue;

      const inputs = Array.from(bestRow.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"])'))
        .filter(inp => {
          const r = inp.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        })
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

      if (inputs.length >= 2) {
        const nameVal = (inputs[0].value || '').trim().replace(/\s+/g, ' ').toUpperCase();
        const priceRaw = (inputs[inputs.length - 1].value || '').replace(/[^\d.-]/g, '');
        const priceNum = Number(priceRaw || '0');
        if (nameVal && (!Number.isFinite(priceNum) || priceNum === 0)) {
          names.add(nameVal);
        }
      }
    }
    return names;
  };

  const zeroPriceSubItems = getZeroPriceSubItemNames();

  const parsePcSetCell = (cell) => {
    const raw = (cell.innerText || cell.textContent || '')
      .replace(/\r/g, '')
      .replace(/^\s*PC\s*SET\s*/i, '')
      .replace(/(\((?:อัปเกรด|ซื้อเพิ่ม|เปลี่ยนรุ่น|ทดแทน)[^)]*\))\s*(?=-\s)/g, '$1\n')
      .trim();

    let rawLines = raw.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

    // เผื่อกรณีชื่อโปรกับรายการ "- ... (อัปเกรด)" อยู่ในบรรทัดเดียวกัน
    if (rawLines.length === 1 && rawLines[0].includes('(อัปเกรด)')) {
      rawLines = rawLines[0]
        .replace(/\s+(?=-\s+[^\n]*\(อัปเกรด\))/g, '\n')
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);
    }

    const titleParts = [];
    const subItems = [];

    for (const line of rawLines) {
      if (/^-\s*/.test(line)) {
        subItems.push('- ' + line.replace(/^-\s*/, '').trim());
      } else if (subItems.length > 0) {
        subItems[subItems.length - 1] = `${subItems[subItems.length - 1]} ${line}`.replace(/\s+/g, ' ').trim();
      } else {
        titleParts.push(line);
      }
    }

    const normalizedSubItems = subItems.map((item) => {
      // ตัดราคาที่แสดงอยู่ในวงเล็บออก เช่น (ซื้อเพิ่ม +4,490) -> (ซื้อเพิ่ม), (อัปเกรด +2,100) -> (อัปเกรด)
      // และแปลงจำนวนชิ้น (เช่น 🚨 [x2 ชิ้น] หรือ [x2 ชิ้น]) เป็น 🔶 [x2 ชิ้น] + ตัดราคาต่อชิ้น (฿.../ชิ้น)
      let cleaned = item
        .replace(/\s*\(\s*฿?\s*[\d,]+(?:\.\d{1,2})?\s*\/\s*ชิ้น\s*\)/gi, '')
        .replace(/(?:🚨\s*|🔶\s*)?\[\s*x\s*(\d+)\s*ชิ้น\s*\]/gi, '🔶 [x$1 ชิ้น]')
        .replace(
          /\((อัปเกรด|ซื้อเพิ่ม|เปลี่ยนรุ่น|ทดแทน)\s*([+-]?\s*(?:฿\s*)?[\d,]+(?:\.\d{1,2})?)\s*(?:฿|บาท|\.-)?\)/g,
          (_, tag, pricePart) => {
            const num = Number(String(pricePart || '').replace(/[^\d.-]/g, ''));
            if ((tag === 'อัปเกรด' || tag === 'เปลี่ยนรุ่น') && Number.isFinite(num) && num === 0) {
              return '(ทดแทน)';
            }
            return `(${tag})`;
          }
        )
        .replace(/\s+/g, ' ')
        .trim();

      if (!/\(อัปเกรด\)\s*$/.test(cleaned)) return cleaned;
      const itemNameUpper = cleaned
        .replace(/^-\s*/, '')
        .replace(/\s*\(อัปเกรด\)\s*$/, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toUpperCase();

      const isZeroPrice = zeroPriceSubItems.has(itemNameUpper) ||
        Array.from(zeroPriceSubItems).some(z => z.includes(itemNameUpper) || itemNameUpper.includes(z));

      return isZeroPrice ? cleaned.replace(/\(อัปเกรด\)\s*$/, '(ทดแทน)') : cleaned;
    });

    return {
      title: titleParts.join(' ').replace(/\s+/g, ' ').trim(),
      subItems: normalizedSubItems
    };
  };

  rows.forEach((row) => {
    const cells = Array.from(row.querySelectorAll('td, th'));
    if (cells.length < 5) return;

    const firstColText = cells[0].textContent.trim().replace(/\s+/g, ' ');

    if (firstColText.includes('ราคาลงขายสุทธิ')) {
      netTotal = cells[targetCol].textContent.trim().replace(/\s+/g, ' ');
    } else if (firstColText !== '' && !firstColText.includes('รายการสินค้า')) {
      if (/^PC\s*SET/i.test(firstColText)) {
        hasPcSet = true;
        parsedRows.push({ type: 'pcset', ...parsePcSetCell(cells[0]) });
      } else if (ONE_CLICK_SETTINGS.get().hideFreebies && /^ของแถม/i.test(firstColText)) {
        return; // ซ่อนรายการของแถมออกทั้งโหมด DIY และคอมเซ็ต (ตามการตั้งค่า)
      } else {
        const qtyMatch = (cells[1]?.textContent || '').match(/(\d+)/);
        const qty = qtyMatch ? Number(qtyMatch[1]) : 1;
        parsedRows.push({ type: 'normal', name: firstColText, qty: Number.isFinite(qty) && qty > 0 ? qty : 1 });
      }
    }
  });

  if (parsedRows.length === 0) {
    alert('ไม่พบรายการสินค้าในตาราง กรุณาลองใหม่อีกครั้งครับ');
    return;
  }

  const getUpperTableReplacements = () => {
    const replacements = [];
    const seen = new Set();
    const isLineThrough = (el) => {
      if (!el) return false;
      if (el.closest('del, s, strike')) return true;
      let node = el;
      for (let i = 0; i < 3 && node && node !== document.body; i++) {
        const td = getComputedStyle(node).textDecorationLine || '';
        if (td.includes('line-through')) return true;
        node = node.parentElement;
      }
      return false;
    };

    const SKIP_BADGES = new Set([
      'CPU', 'CS', 'MB', 'MAINBOARD', 'RAM', 'SSD', 'M.2', 'PSU', 'CASE', 'MONITOR', 'MNT', 'VGA', 'GPU',
      'ของแถม', 'ซื้อเพิ่ม', 'เปลี่ยนรุ่น', 'อัปเกรด', 'ทดแทน', 'รวมในเซ็ตแล้ว', 'ของแถมในเซ็ต'
    ]);

    const upperTables = tables.filter(t => t !== resultTable && t.textContent.includes('รวมในเซ็ตแล้ว'));
    for (const tbl of upperTables) {
      const trs = Array.from(tbl.querySelectorAll('tbody tr, tr'));
      for (const tr of trs) {
        const rowText = (tr.textContent || '').trim();
        if (!rowText.includes('รวมในเซ็ตแล้ว')) continue;

        // ตรวจว่าแถวนี้มีชื่อสินค้าเดิมที่ถูกขีดฆ่า (แปลว่ามีการเปลี่ยน/ทดแทน)
        const allNodes = Array.from(tr.querySelectorAll('*'));
        const hasStrike = allNodes.some(el => el.children.length === 0 && (el.textContent || '').trim().length > 3 && isLineThrough(el));
        if (!hasStrike) continue;

        // หาชื่อสินค้าใหม่ (ที่ไม่ถูกขีดฆ่า ไม่ใช่ป้ายหมวด และไม่ใช่รหัส SKU/บาร์โค้ด)
        const nameCell = tr.querySelector('td:nth-child(2)') || tr.querySelector('td') || tr;
        const leafTexts = Array.from(nameCell.querySelectorAll('div, span, p'))
          .filter(el => el.children.length === 0 && !isLineThrough(el))
          .map(el => (el.textContent || '').replace(/\s+/g, ' ').trim())
          .filter(t => {
            if (t.length < 8) return false;
            if (SKIP_BADGES.has(t.toUpperCase())) return false;
            if (/^[A-Z0-9-]{4,18}$/.test(t) && !/\s/.test(t)) return false; // SKU / บาร์โค้ด
            return true;
          });

        if (leafTexts.length > 0) {
          // เลือกข้อความที่ยาวที่สุด (ชื่อสินค้าเต็ม)
          leafTexts.sort((a, b) => b.length - a.length);
          const repName = leafTexts[0];
          const key = repName.toUpperCase();
          if (!seen.has(key)) {
            seen.add(key);
            replacements.push(repName);
          }
        }
      }
    }
    return replacements;
  };

  const cleanNormalItemName = (rawName) => String(rawName || '')
    .replace(/^ของแถม(?=\S)/, 'ของแถม ')
    .replace(/\s*🚨\s*\[\s*x\s*\d+\s*ชิ้น\s*\]/gi, '')
    .replace(/\s*\(\s*฿?\s*[\d,]+(?:\.\d{1,2})?\s*\/\s*ชิ้น\s*\)/gi, '')
    .replace(/\s*\(\s*x\s*\d+\s*\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  let bodyText = '';
  if (hasPcSet) {
    const pcSetTitles = [];
    const bulletItems = [];

    parsedRows.forEach((entry) => {
      if (entry.type === 'pcset') {
        if (entry.title) pcSetTitles.push(entry.title);
        entry.subItems.forEach(s => bulletItems.push(s));
      } else {
        const cleanName = cleanNormalItemName(entry.name.replace(/\s*\(ซื้อเพิ่ม\)\s*$/, ''));
        const qtySuffix = entry.qty > 1 ? ` 🔶 [x${entry.qty} ชิ้น]` : '';
        bulletItems.push(`- ${cleanName}${qtySuffix} (ซื้อเพิ่ม)`);
      }
    });

    // ดึงรายการทดแทน (0 บาท / รวมในเซ็ตแล้ว) จากตารางรายการสินค้าด้านบนมาเติมให้ครบ
    const upperReplacements = getUpperTableReplacements();
    const existingUpper = bulletItems.map(b => b.toUpperCase());
    for (const repName of upperReplacements) {
      const repUpper = repName.toUpperCase();
      if (!existingUpper.some(line => line.includes(repUpper))) {
        bulletItems.push(`- ${repName} (ทดแทน)`);
        existingUpper.push(repUpper);
      }
    }

    bodyText = bulletItems.length > 0
      ? `${pcSetTitles.join('\n')}\n\n${bulletItems.join('\n')}`
      : pcSetTitles.join('\n');
  } else {
    const getDiySortRank = (name) => {
      const text = String(name || '').trim();
      if (/^ของแถม\b|^ของแถม/i.test(text)) return 12;
      if (/^CPU\b|\(ซีพียู\)/i.test(text)) return 1;
      if (/^MAINBOARD\b|^MB\b|\(เมนบอร์ด\)/i.test(text)) return 2;
      if (/^VGA\b|^GPU\b|\(การ์ดจอ\)/i.test(text)) return 3;
      if (/^RAM\b|^MEMORY\b|\(แรม\)/i.test(text)) return 4;
      if (/^PSU\b|^POWER\s*SUPPLY\b|\(อุปกรณ์จ่ายไฟ\)|\(พาวเวอร์ซัพพลาย\)/i.test(text)) return 5;
      if (/^CASE\b|\(เคส\)/i.test(text)) return 6;
      if (/^M\.2\b|^SSD\b|^HDD\b|^HARDDISK\b|^STORAGE\b|\(เอสเอสดี\)|\(ฮาร์ดดิสก์\)/i.test(text)) return 7;
      if (/^(?:LIQUID|AIR|CPU)\s*COOLER\b|^COOLER\b|^CASE\s*FAN\b|^FAN\b|\(ชุดน้ำ|\(ซิงค์ลม\)|\(พัดลม/i.test(text)) return 8;
      if (/^MONITOR\b|\(จอมอนิเตอร์\)/i.test(text)) return 9;
      if (/^WINDOWS\b|^MICROSOFT\s*(?:WINDOWS|OFFICE)\b|^SOFTWARE\b|\(ซอฟต์แวร์\)/i.test(text)) return 10;
      return 11;
    };

    const sortedDiy = parsedRows
      .map((entry, idx) => {
        const cleanName = cleanNormalItemName(entry.name);
        return {
          name: entry.qty > 1 ? `${cleanName} 🔶 [x${entry.qty} ชิ้น]` : cleanName,
          rank: getDiySortRank(cleanName),
          idx
        };
      })
      .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx));

    bodyText = sortedDiy.length > 1
      ? sortedDiy.map((entry, i) => `${i + 1}. ${entry.name}`).join('\n')
      : sortedDiy.map(entry => entry.name).join('\n');
  }

  const sbCode = ONE_CLICK_SETTINGS.get().includeSbCode
    ? (() => {
        const saved = String(window.__admetaCurrentSbCode || '').trim().toUpperCase();
        if (/^SB-[A-Z0-9-]+$/.test(saved)) return saved;
        const bodyText = document.body ? document.body.innerText : '';
        const m = bodyText.match(/\b(SB-\d{4}-\d{3,})\b/i);
        return m ? m[1].toUpperCase() : '';
      })()
    : '';

  const headerLine = sbCode
    ? `สรุปรายการสินค้า ${sbCode} (${platform})`
    : `สรุปรายการสินค้า (${platform})`;

  const formattedText =
`${headerLine}
${bodyText}

ราคาลงขายสุทธิ : ${netTotal}`;

  navigator.clipboard.writeText(formattedText).then(() => {
    const originalLabel = btnElement.dataset.defaultLabel || btnElement.innerHTML;
    btnElement.dataset.defaultLabel = originalLabel;
    const shouldAutoClose = ONE_CLICK_SETTINGS.get().autoCloseAfterCopy && window.__admetaAutoOpenedTab;
    btnElement.innerHTML = shouldAutoClose ? 'คัดลอกแล้ว! กำลังปิดแท็บ...' : 'คัดลอกแล้ว!';
    btnElement.style.opacity = '0.85';
    clearTimeout(btnElement._resetTimer);
    if (shouldAutoClose) {
      btnElement._resetTimer = setTimeout(() => {
        try {
          chrome.runtime.sendMessage({ type: 'CLOSE_CURRENT_TAB' }, () => {
            if (chrome.runtime.lastError) window.close();
          });
        } catch (_) {
          window.close();
        }
      }, 500);
    } else {
      btnElement._resetTimer = setTimeout(() => {
        btnElement.innerHTML = originalLabel;
        btnElement.style.opacity = '1';
      }, 1800);
    }
  }).catch(err => {
    alert('คัดลอกไม่สำเร็จ: ' + err);
  });
}


// ==========================================
// 3. สร้างแถบปุ่มคัดลอกแปะไว้หน้าตารางผลลัพธ์โดยอัตโนมัติ
// ==========================================
function injectCopyButtons() {
  if (document.getElementById('custom-platform-copy-bar')) return;

  const tables = Array.from(document.querySelectorAll('table'));
  const targetTable = tables.find(t => t.textContent.includes('ราคาลงขายสุทธิ') && t.textContent.includes('Shopee'));

  if (!targetTable) return;

  const bar = document.createElement('div');
  bar.id = 'custom-platform-copy-bar';
  bar.style.cssText = `
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
    padding: 10px 14px;
    background: #fff5f2;
    border: 1px solid #ee4d2d;
    border-radius: 8px;
    box-shadow: 0 2px 4px rgba(0,0,0,0.05);
  `;

  const labelSpan = document.createElement('span');
  labelSpan.innerHTML = '<b>ปุ่มคัดลอกสรุปราคาแพลตฟอร์ม:</b>';
  labelSpan.style.cssText = 'font-size: 13px; color: #ee4d2d;';
  bar.appendChild(labelSpan);

  const platforms = [
    { name: 'Shopee', label: 'คัดลอก Shopee', bg: '#ee4d2d', hover: '#d73211' },
    { name: 'Lazada', label: 'คัดลอก Lazada', bg: '#0f146d', hover: '#1c249c' },
    { name: 'TikTok Shop', label: 'คัดลอก TikTok', bg: '#111111', hover: '#333333' }
  ];

  platforms.forEach(p => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.innerHTML = p.label;
    btn.dataset.defaultLabel = p.label;
    btn.style.cssText = `
      background-color: ${p.bg};
      color: #ffffff;
      border: none;
      border-radius: 6px;
      padding: 6px 14px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      box-shadow: 0 2px 4px rgba(0,0,0,0.15);
      transition: all 0.2s;
    `;
    btn.onmouseover = () => btn.style.backgroundColor = p.hover;
    btn.onmouseout = () => btn.style.backgroundColor = p.bg;
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      copyPlatformPrices(p.name, btn);
    };
    bar.appendChild(btn);
  });

  targetTable.before(bar);
}

let injectTimer = null;
const scheduleInjectCopyButtons = () => {
  clearTimeout(injectTimer);
  injectTimer = setTimeout(injectCopyButtons, 200);
};

const observer = new MutationObserver(scheduleInjectCopyButtons);

if (document.body) {
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
  injectCopyButtons();
}
})();

// ===== Admeta copy Upgade =====
(() => {
  'use strict';
  if (!location.hostname.endsWith('admeta.me')) return;
(() => {
  'use strict';

  const BUTTON_ID = 'admeta-custom-copy-button';
  const TOAST_ID = 'admeta-custom-copy-toast';
  const MONEY_RE = /(?:฿|บาท)?\s*[+]?\s*[\d,]+(?:\.\d{1,2})?\s*(?:บาท|\.-)?/g;
  const PROMO_RE = /\b[A-Z]{2,}[A-Z0-9]*(?:-[A-Z0-9]+){1,}\b/;

  const normalize = (s) => (s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();

  function parseMoney(value) {
    const m = String(value || '').match(/-?[\d,]+(?:\.\d{1,2})?/);
    if (!m) return 0;
    const n = Number(m[0].replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  function formatMoney(n) {
    return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function showToast(message, ok = true) {
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      Object.assign(el.style, {
        position: 'fixed', left: '50%', bottom: '24px', transform: 'translateX(-50%)',
        zIndex: '2147483647', padding: '12px 18px', borderRadius: '10px',
        color: '#fff', font: '14px/1.4 Arial,sans-serif', boxShadow: '0 4px 18px #0004'
      });
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.style.background = ok ? '#16803c' : '#b42318';
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.remove(), 3200);
  }

  function visible(el) {
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  }

  function getSummaryTexts() {
    const result = [];
    document.querySelectorAll('textarea, input, [contenteditable="true"]').forEach((el) => {
      if (!visible(el)) return;
      const value = 'value' in el ? el.value : el.innerText;
      if (value && value.length > 20) result.push(normalize(value));
    });
    document.querySelectorAll('[role="dialog"], .modal, [class*="modal"], [class*="summary"], [class*="สรุป"]').forEach((el) => {
      if (visible(el)) {
        const text = normalize(el.innerText);
        if (text.length > 20) result.push(text);
      }
    });
    return [...new Set(result)];
  }

  function findPromo(text) {
    const lines = text.split(/\n+/).map(normalize).filter(Boolean);
    for (const line of lines.slice(0, 8)) {
      const m = line.match(PROMO_RE);
      if (m) return m[0];
    }
    const m = text.match(PROMO_RE);
    return m ? m[0] : 'โปรโมชั่น';
  }

  function extractSummary(text) {
    const lines = text.split(/\n+/).map(normalize).filter(Boolean);
    const promo = findPromo(text);
    const items = [];
    const replacements = [];
    const seen = new Set();

    // อ่านช่วงหลัง "รายการปรับแต่ง:" หรือ "อุปกรณ์เสริม (ซื้อเพิ่ม):" จนถึงก่อน "ยอดรวมสุทธิ:"
    // เพื่อไม่ให้ราคาสินค้าหลัก เช่น +4,990.- ถูกนับเป็นรายการปรับแต่ง
    const sectionHeaderRe = /^(?:รายการปรับแต่ง|อุปกรณ์เสริม(?:\s*\([^)]*\))?)\s*:?$/i;
    const start = lines.findIndex(line => sectionHeaderRe.test(line));
    const end = lines.findIndex((line, index) => index > start && /^ยอดรวมสุทธิ\s*:/i.test(line));
    if (start < 0) return { promo, items, replacements };
    const adjustmentLines = lines.slice(start + 1, end >= 0 ? end : lines.length);

    for (const raw of adjustmentLines) {
      const line = raw.replace(/\s+/g, ' ');
      if (sectionHeaderRe.test(line)) continue;
      // 1) บรรทัดที่ขึ้นต้นด้วย +ราคา
      const match = line.match(/^\+\s*(?:฿\s*)?([\d,]+(?:\.\d{1,2})?)/);
      if (match) {
        const price = parseMoney(match[1]);
        const description = line.slice(match[0].length).replace(/^[\s:.\-–—]+/, '').trim();
        if (!price || !description) continue;

        const key = `${price}|${description}`;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({ price, description });
        continue;
      }

      // 2) บรรทัดสินค้าทดแทน (ขึ้นต้นด้วย "ทดแทน")
      if (/^ทดแทน\s+.+/.test(line)) {
        const key = `replace|${line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        replacements.push(line);
      }
    }

    return { promo, items, replacements };
  }

  function getCurrentSbCode() {
    const pathMatch = location.pathname.match(/\/(SB-[A-Z0-9-]+)/i);
    if (pathMatch) return pathMatch[1].toUpperCase();
    const bodyText = document.body ? document.body.innerText : '';
    const breadcrumbMatch = bodyText.match(/สเปค\s+(SB-[A-Z0-9-]+)/i);
    if (breadcrumbMatch) return breadcrumbMatch[1].toUpperCase();
    return '';
  }

  function makeOutput({ promo, items, replacements }) {
    const total = items.reduce((sum, x) => sum + x.price, 0);
    const formatQtyBadge = (s) => String(s || '')
      .replace(/(?:🚨\s*|🔶\s*)?\[\s*x\s*(\d+)\s*ชิ้น\s*\]/gi, '🔶 [x$1 ชิ้น]')
      .replace(/\s+/g, ' ')
      .trim();
    const pricedLines = items.map(x => `+${formatMoney(x.price)}.- ${formatQtyBadge(x.description)}`);
    const body = [...pricedLines, ...replacements.map(formatQtyBadge)].join('\n');
    const sbCode = ONE_CLICK_SETTINGS.get().includeSbCode ? getCurrentSbCode() : '';
    const header = sbCode ? `${promo}\nรายการปรับแต่ง ${sbCode}` : `${promo}\nรายการปรับแต่ง`;
    return `${header}\n\n${body}\n\nยอดรวมสุทธิ: ${formatMoney(total)}.-`;
  }

  async function copyCustomItems() {
    const texts = getSummaryTexts();
    if (!texts.length) {
      showToast('ยังไม่พบหน้าต่างหรือกล่องสรุป กรุณากดคำนวณบิลก่อน', false);
      return;
    }
    let best = { promo: 'โปรโมชั่น', items: [], replacements: [] };
    for (const text of texts) {
      const parsed = extractSummary(text);
      const parsedCount = parsed.items.length + parsed.replacements.length;
      const bestCount = best.items.length + best.replacements.length;
      if (parsedCount > bestCount) best = parsed;
    }
    const totalCount = best.items.length + best.replacements.length;
    if (!totalCount) {
      showToast('ไม่พบรายการปรับแต่งหรือสินค้าทดแทน กรุณาตรวจสอบสรุปบิล', false);
      return;
    }
    const output = makeOutput(best);
    try {
      await navigator.clipboard.writeText(output);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = output;
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    showToast(`คัดลอกแล้ว ${totalCount} รายการ ยอดรวม ${formatMoney(best.items.reduce((s, x) => s + x.price, 0))}.-`);
  }

  function findCustomerMessageCard() {
    const textareas = [...document.querySelectorAll('textarea')].filter(el => visible(el));
    for (const ta of textareas) {
      let node = ta.parentElement;
      for (let i = 0; i < 6 && node && node !== document.body; i++) {
        const text = normalize(node.innerText || '');
        if (/ข้อความส่งลูกค้า/i.test(text) && node.querySelector('textarea')) {
          return node;
        }
        node = node.parentElement;
      }
    }
    return null;
  }

  function placeButton(btn) {
    const card = findCustomerMessageCard();
    if (!card || !card.parentElement) return;
    if (btn.parentElement !== card.parentElement || btn.previousElementSibling !== card) {
      card.parentElement.insertBefore(btn, card.nextElementSibling);
    }
  }

  function addButton() {
    if (!document.body) return;
    let btn = document.getElementById(BUTTON_ID);
    if (!location.pathname.includes('/admin/spec-builder-v2')) {
      if (btn) btn.remove();
      return;
    }
    const card = findCustomerMessageCard();
    if (!card) return;
    if (btn) {
      placeButton(btn);
      return;
    }
    btn = document.createElement('button');
    btn.id = BUTTON_ID;
    btn.type = 'button';
    btn.textContent = 'คัดลอกรายการปรับแต่ง';
    btn.title = 'คัดลอกเฉพาะรายการปรับแต่งจากสรุปบิล';
    Object.assign(btn.style, {
      display: 'none', width: 'calc(100% - 24px)', margin: '12px',
      border: '0', borderRadius: '8px', padding: '12px 18px', cursor: 'pointer',
      background: '#132238', color: '#fff', font: '600 14px Arial,sans-serif',
      boxShadow: '0 5px 16px #0003'
    });
    btn.addEventListener('mouseenter', () => btn.style.background = '#0a6b55');
    btn.addEventListener('mouseleave', () => btn.style.background = '#132238');
    btn.addEventListener('click', copyCustomItems);
    placeButton(btn);
  }

  document.addEventListener('click', (event) => {
    if (!location.pathname.includes('/admin/spec-builder-v2')) return;
    const target = event.target instanceof Element ? event.target.closest('button, [role="button"]') : null;
    if (!target || !/คำนวณบิล/i.test(normalize(target.innerText || target.textContent))) return;
    setTimeout(() => {
      addButton();
      const btn = document.getElementById(BUTTON_ID);
      if (btn) {
        btn.style.display = 'block';
        placeButton(btn);
      }
    }, 500);
  }, true);

  let addBtnTimer = null;
  const scheduleAddButton = () => {
    clearTimeout(addBtnTimer);
    addBtnTimer = setTimeout(addButton, 200);
  };
  if (document.body) {
    new MutationObserver(scheduleAddButton).observe(document.body, { childList: true, subtree: true });
    addButton();
  }
})();

})();

// Shopee copy vat ถูกย้ายไปอยู่ที่ส่วนขยาย VAT Shopee แล้ว

// ===== iHAVECPU DIY Share -> Admeta Auto Platform Calculator =====
(() => {
  'use strict';
  if (!location.hostname.endsWith('ihavecpu.com')) return;

  const BTN_ID = 'ihc-send-to-admeta-btn';
  const STORAGE_KEY_SPEC_JOB = 'admetaAutoSpecJob';
  const ADMETA_CALC_URL = 'https://admeta.me/admin/platform/calculator';

  const normalize = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();

  function parseMoney(value) {
    const m = String(value || '').match(/-?[\d,]+(?:\.\d{1,2})?/);
    if (!m) return 0;
    const n = Number(m[0].replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  function isVisible(el) {
    if (!el) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  }

  function extractDiyItemsFromPage() {
    const items = [];
    const cards = Array.from(document.querySelectorAll('#productlist .product-details'));
    for (const card of cards) {
      const titleEl = card.querySelector('.title, a[href*="/product/"]');
      const name = normalize(titleEl ? titleEl.textContent : '');
      if (!name) continue;

      const leafEls = Array.from(card.querySelectorAll('div, span, p'))
        .filter(el => el.children.length === 0);

      let unitPrice = 0;
      let qty = 1;
      for (const el of leafEls) {
        const text = normalize(el.textContent);
        if (!unitPrice && /^฿\s*[\d,]+(?:\.\d{1,2})?$/.test(text)) {
          unitPrice = parseMoney(text);
        }
        const qtyMatch = text.match(/^x\s*(\d+)$/i);
        if (qtyMatch) {
          const parsedQty = Number(qtyMatch[1]);
          if (Number.isFinite(parsedQty) && parsedQty > 0) qty = parsedQty;
        }
      }

      items.push({
        name,
        unitPrice,
        price: unitPrice * qty,
        qty
      });
    }

    let expectedTotal = 0;
    const bodyText = document.body ? document.body.innerText : '';
    const totalMatch = bodyText.match(/ยอดรวมสุทธิ\s*:?\s*฿?\s*([\d,]+(?:\.\d{1,2})?)/);
    if (totalMatch) expectedTotal = parseMoney(totalMatch[1]);
    if (!expectedTotal && items.length > 0) {
      expectedTotal = items.reduce((sum, x) => sum + (Number(x.price) || 0), 0);
    }

    return { items, expectedTotal };
  }

  function findAnchorButton() {
    const candidates = Array.from(document.querySelectorAll('button, a'));
    const editBtn = candidates.find(el => isVisible(el) && el.textContent.trim() === 'แก้ไขรายการ');
    if (editBtn) return editBtn;
    const orderBtn = candidates.find(el => isVisible(el) && el.textContent.trim().includes('สั่งซื้อคอมสเปคนี้'));
    if (orderBtn) return orderBtn;
    return null;
  }

  function handleSendToAdmeta(btn) {
    const { items, expectedTotal } = extractDiyItemsFromPage();
    if (!items.length) {
      alert('ยังไม่พบรายการสินค้าในหน้าจัดสเปค DIY กรุณารอหน้าเว็บโหลดเสร็จแล้วลองใหม่ครับ');
      return;
    }

    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const specJob = {
      jobId,
      mode: 'diy-items',
      promoCode: '',
      upgrades: [],
      addons: items,
      expectedTotal,
      createdAt: Date.now()
    };
    const targetUrl = `${ADMETA_CALC_URL}#autoSpec=${encodeURIComponent(jobId)}`;

    const originalLabel = btn.dataset.defaultLabel || 'คำนวณราคาแพลตฟอร์ม (Admeta)';
    btn.dataset.defaultLabel = originalLabel;
    btn.textContent = `กำลังส่ง ${items.length} รายการไป Admeta...`;
    btn.style.opacity = '0.85';
    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      btn.textContent = originalLabel;
      btn.style.opacity = '1';
    }, 2200);

    const openTarget = () => window.open(targetUrl, '_blank');
    try {
      if (chrome.storage?.local?.set) {
        chrome.storage.local.set({ [STORAGE_KEY_SPEC_JOB]: specJob }, openTarget);
      } else {
        openTarget();
      }
    } catch (_) {
      openTarget();
    }
  }

  function injectAdmetaButton() {
    const existing = document.getElementById(BTN_ID);
    if (!location.pathname.startsWith('/diy/share/')) {
      if (existing) existing.remove();
      return;
    }
    if (existing) {
      if (existing.style.position === 'fixed') {
        const anchor = findAnchorButton();
        if (anchor && anchor.parentElement) {
          existing.remove();
        } else {
          return;
        }
      } else {
        return;
      }
    }

    const anchor = findAnchorButton();
    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = 'คำนวณราคาแพลตฟอร์ม (Admeta)';
    btn.dataset.defaultLabel = 'คำนวณราคาแพลตฟอร์ม (Admeta)';
    btn.title = 'เปิด Admeta และดึงสเปค DIY นี้ไปคำนวณราคาแพลตฟอร์มอัตโนมัติ';

    if (anchor && anchor.parentElement) {
      btn.style.cssText = `
        display: block;
        width: 100%;
        margin-top: 10px;
        padding: 11px 16px;
        background: #132238;
        color: #ffffff;
        border: none;
        border-radius: 6px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        text-align: center;
        box-shadow: 0 2px 6px rgba(19, 34, 56, 0.2);
        transition: background-color 0.2s, opacity 0.2s;
      `;
      anchor.insertAdjacentElement('afterend', btn);
    } else if (document.body) {
      btn.style.cssText = `
        position: fixed;
        left: 20px;
        bottom: 20px;
        z-index: 2147483647;
        padding: 12px 18px;
        background: #132238;
        color: #ffffff;
        border: none;
        border-radius: 8px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);
        transition: background-color 0.2s, opacity 0.2s;
      `;
      document.body.appendChild(btn);
    } else {
      return;
    }

    btn.addEventListener('mouseenter', () => { btn.style.backgroundColor = '#ee4d2d'; });
    btn.addEventListener('mouseleave', () => { btn.style.backgroundColor = '#132238'; });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleSendToAdmeta(btn);
    });
  }

  let diyObserverTimer = null;
  const scheduleInjectAdmetaButton = () => {
    clearTimeout(diyObserverTimer);
    diyObserverTimer = setTimeout(injectAdmetaButton, 200);
  };

  const observer = new MutationObserver(scheduleInjectAdmetaButton);

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
    injectAdmetaButton();
  }
})();

// ===== Admeta Auto DIY Runner =====
(() => {
  'use strict';
  if (!location.hostname.endsWith('admeta.me')) return;

  const STORAGE_KEY_JOB = 'admetaAutoDiy';
  const STORAGE_KEY_SPEC_JOB = 'admetaAutoSpecJob';
  const TOAST_ID = 'admeta-auto-diy-toast';
  const JOB_TTL_MS = 2 * 60 * 1000;

  let isHandlingJob = false;

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const normalize = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  function isVisible(el) {
    if (!el) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      style.opacity !== '0' &&
      rect.width > 0 &&
      rect.height > 0;
  }

  function showToast(message, type = 'info') {
    if (!document.body) return;
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        bottom: '24px',
        transform: 'translateX(-50%)',
        zIndex: '2147483647',
        padding: '12px 20px',
        borderRadius: '10px',
        color: '#ffffff',
        font: '600 14px/1.4 Arial, sans-serif',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.25)',
        maxWidth: '90vw',
        textAlign: 'center'
      });
      document.body.appendChild(el);
    }
    const bgMap = {
      info: '#132238',
      ok: '#16803c',
      warn: '#b45309',
      error: '#b42318'
    };
    el.style.background = bgMap[type] || bgMap.info;
    el.textContent = message;
    clearTimeout(el._timer);
    if (type !== 'info') {
      el._timer = setTimeout(() => el.remove(), type === 'warn' ? 9000 : 4500);
    }
  }

  async function waitFor(predicate, timeoutMs = 15000, intervalMs = 200) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const value = predicate();
      if (value) return value;
      await sleep(intervalMs);
    }
    return null;
  }

  function isOnPlatformCalcPage() {
    const bodyText = document.body ? document.body.innerText : '';
    return bodyText.includes('ระบบคำนวณราคาลงขายแพลตฟอร์ม') || !!findAddDiyButton();
  }

  function findClickableByText(matcher, root = document) {
    const elements = Array.from(root.querySelectorAll('a, button, [role="button"], li, div, span'));
    for (const el of elements) {
      if (!isVisible(el)) continue;
      const text = normalize(el.textContent);
      if (!text) continue;
      if (matcher(text, el)) {
        const clickable = el.closest('a, button, [role="button"], li') || el;
        if (isVisible(clickable)) return clickable;
      }
    }
    return null;
  }

  function findPlatformMenuLink() {
    return findClickableByText((text, el) => {
      if (el.children.length > 2) return false;
      return text === 'คำนวนราคาแพลตฟอร์ม' || text === 'คำนวณราคาแพลตฟอร์ม';
    });
  }

  function findSalesMenuToggle() {
    return findClickableByText((text, el) => {
      if (el.children.length > 2) return false;
      return text === 'การขาย';
    });
  }

  function robustClick(el) {
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: 'instant', block: 'center' });
    } catch (_) {}
    const opts = { bubbles: true, cancelable: true, view: window };
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
    } catch (_) {}
    el.click();
  }

  function findActionButton(labelText, root = document) {
    const isEnabled = (el) => !el.disabled && el.getAttribute('aria-disabled') !== 'true';
    const primary = Array.from(root.querySelectorAll('button, [role="button"]'));
    const direct = primary.find(btn => isVisible(btn) && isEnabled(btn) && normalize(btn.textContent).includes(labelText));
    if (direct) return direct;

    const fallback = Array.from(root.querySelectorAll('a, div, span'));
    for (const el of fallback) {
      if (!isVisible(el) || el.children.length > 3) continue;
      if (normalize(el.textContent).includes(labelText)) {
        const clickable = el.closest('button, a, [role="button"]') || el;
        if (isVisible(clickable) && isEnabled(clickable)) return clickable;
      }
    }
    return null;
  }

  function findAddDiyButton() {
    return findActionButton('เพิ่มสินค้า DIY');
  }

  function findDiyUrlInput(root = document) {
    const scope = root || document;
    const inputs = Array.from(scope.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea'));
    const visibleInputs = inputs.filter(isVisible);

    const byPlaceholder = visibleInputs.find(inp => /ihavecpu|diy\/share|วางลิงก์|ลิงก์\s*diy/i.test(inp.placeholder || ''));
    if (byPlaceholder) return byPlaceholder;

    const labels = Array.from(scope.querySelectorAll('label, span, div'));
    const diyLabel = labels.find(l => isVisible(l) && l.children.length === 0 && normalize(l.textContent) === 'วางลิงก์ DIY');
    if (diyLabel) {
      if (diyLabel.htmlFor) {
        const byId = document.getElementById(diyLabel.htmlFor);
        if (byId && isVisible(byId)) return byId;
      }
      let parent = diyLabel.parentElement;
      for (let i = 0; i < 4 && parent; i++) {
        const input = parent.querySelector('input:not([type="hidden"]), textarea');
        if (input && isVisible(input)) return input;
        parent = parent.parentElement;
      }
    }

    if (root && root !== document && visibleInputs.length > 0) return visibleInputs[0];
    return null;
  }

  function findDiyDialog() {
    const urlInput = findDiyUrlInput(document);
    if (urlInput) {
      let node = urlInput.parentElement;
      for (let i = 0; i < 10 && node && node !== document.body; i++) {
        const text = node.textContent || '';
        if (text.includes('ยืนยันดึงข้อมูล') && (text.includes('ดึงสเปคจัดคอมพิวเตอร์ DIY') || text.includes('วางลิงก์ DIY'))) {
          return node;
        }
        node = node.parentElement;
      }
      return urlInput.closest('[role="dialog"], .modal, [class*="modal"]') || urlInput.parentElement || document;
    }

    const dialogs = Array.from(document.querySelectorAll('[role="dialog"], .MuiDialog-root, .modal, [class*="modal"]'));
    return dialogs.find(d => isVisible(d) && (
      d.textContent.includes('ดึงสเปคจัดคอมพิวเตอร์ DIY') ||
      d.textContent.includes('วางลิงก์ DIY')
    )) || null;
  }

  function setNativeInputValue(input, value) {
    input.focus();
    const proto = input.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function findConfirmFetchButton(dialog) {
    return findActionButton('ยืนยันดึงข้อมูล', dialog || document);
  }

  function findStartCalcButton() {
    return findActionButton('เริ่มคำนวณราคาขายสุทธิ');
  }

  function findResultTable() {
    const tables = Array.from(document.querySelectorAll('table'));
    return tables.find(t => isVisible(t) && t.textContent.includes('ราคาลงขายสุทธิ') && t.textContent.includes('Shopee')) || null;
  }

  async function runAutoDiyFlow(diyUrl) {
    if (isHandlingJob) return;
    isHandlingJob = true;
    window.__admetaAutoDiyRunning = true;
    window.__admetaAutoOpenedTab = true;

    try {
      // ขั้นตอน 1: เปิดหน้า "คำนวนราคาแพลตฟอร์ม"
      if (!isOnPlatformCalcPage()) {
        showToast('กำลังเปิดหน้าคำนวณราคาแพลตฟอร์ม...');
        let menuLink = await waitFor(() => findPlatformMenuLink() || (isOnPlatformCalcPage() ? 'READY' : null), 4000, 200);
        if (!menuLink) {
          const salesMenu = await waitFor(() => findSalesMenuToggle(), 8000, 200);
          if (salesMenu) {
            salesMenu.click();
            await sleep(300);
          }
          menuLink = await waitFor(() => findPlatformMenuLink() || (isOnPlatformCalcPage() ? 'READY' : null), 10000, 200);
        }

        if (menuLink && menuLink !== 'READY') {
          menuLink.click();
        }
      }

      // ขั้นตอน 2: รอและกดปุ่ม "เพิ่มสินค้า DIY" (กดซ้ำจนกว่าหน้าต่างจะเปิด เผื่อ React ยัง hydrate ไม่เสร็จ)
      showToast('กำลังกดปุ่ม เพิ่มสินค้า DIY...');
      let dialog = null;
      const openStart = Date.now();
      while (Date.now() - openStart < 15000) {
        dialog = findDiyDialog();
        if (dialog) break;
        const addDiyBtn = findAddDiyButton();
        if (addDiyBtn) {
          console.log('[AdmetaAutoDIY] clicking เพิ่มสินค้า DIY', addDiyBtn);
          robustClick(addDiyBtn);
          dialog = await waitFor(() => findDiyDialog(), 900, 150);
          if (dialog) break;
        } else {
          await sleep(250);
        }
      }

      if (!dialog) {
        throw new Error('กดปุ่ม "เพิ่มสินค้า DIY" แล้วแต่หน้าต่างวางลิงก์ไม่เปิดขึ้น');
      }

      // ขั้นตอน 3: วางลิงก์ DIY และกด "ยืนยันดึงข้อมูล"
      showToast('กำลังวางลิงก์ DIY และดึงข้อมูล...');
      const urlInput = await waitFor(() => findDiyUrlInput(dialog), 8000, 150);
      if (!urlInput) {
        throw new Error('ไม่พบช่อง "วางลิงก์ DIY"');
      }

      setNativeInputValue(urlInput, diyUrl);
      await sleep(300);

      const confirmBtn = await waitFor(() => findConfirmFetchButton(dialog), 5000, 150);
      if (!confirmBtn) {
        throw new Error('ไม่พบปุ่ม "ยืนยันดึงข้อมูล"');
      }
      const prevTableBeforeConfirm = findResultTable();
      const prevTableTextBeforeConfirm = prevTableBeforeConfirm ? prevTableBeforeConfirm.textContent : '';
      const hasUpdatedResultTable = (prevEl, prevText) => {
        const t = findResultTable();
        return t && (t !== prevEl || t.textContent !== prevText) ? t : null;
      };

      console.log('[AdmetaAutoDIY] clicking ยืนยันดึงข้อมูล', confirmBtn);
      robustClick(confirmBtn);

      // ขั้นตอน 4: รอข้อมูลโหลดเสร็จและกด "เริ่มคำนวณราคาขายสุทธิ"
      showToast('กำลังดึงรายการสินค้าจาก iHAVECPU...');
      await waitFor(() => !findDiyDialog(), 15000, 200);

      const calcBtn = await waitFor(
        () => hasUpdatedResultTable(prevTableBeforeConfirm, prevTableTextBeforeConfirm) ? 'ALREADY_DONE' : findStartCalcButton(),
        20000,
        250
      );
      if (!calcBtn) {
        throw new Error('ไม่พบปุ่ม "เริ่มคำนวณราคาขายสุทธิ" หลังจากดึงข้อมูล');
      }

      const prevTableBeforeCalc = findResultTable();
      const prevTableTextBeforeCalc = prevTableBeforeCalc ? prevTableBeforeCalc.textContent : '';

      if (calcBtn !== 'ALREADY_DONE') {
        showToast('กำลังคำนวณราคาขายสุทธิ...');
        await sleep(350);
        if (!hasUpdatedResultTable(prevTableBeforeConfirm, prevTableTextBeforeConfirm)) {
          console.log('[AdmetaAutoDIY] clicking เริ่มคำนวณราคาขายสุทธิ', calcBtn);
          robustClick(calcBtn);
        }
      }

      // ขั้นตอน 5: รอตารางผลลัพธ์และเลื่อนหน้าจอลงไปแสดงผล
      let resultTable = await waitFor(
        () => hasUpdatedResultTable(prevTableBeforeCalc, prevTableTextBeforeCalc),
        prevTableBeforeCalc ? 5000 : 15000,
        250
      );
      if (!resultTable && prevTableBeforeCalc) {
        resultTable = findResultTable();
      }
      if (!resultTable) {
        throw new Error('ไม่พบตารางสรุปราคาหลังกดคำนวณ');
      }

      await sleep(250);
      const copyBar = document.getElementById('custom-platform-copy-bar');
      (copyBar || resultTable).scrollIntoView({ behavior: 'smooth', block: 'start' });
      showToast('คำนวณราคาแพลตฟอร์มเสร็จเรียบร้อย!', 'ok');
    } catch (err) {
      showToast(`ดำเนินการอัตโนมัติไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      isHandlingJob = false;
      window.__admetaAutoDiyRunning = false;
    }
  }

  const SLOT_PREFIX_MAP = {
    CPU: ['CPU:'],
    MB: ['Mainboard:'],
    MAINBOARD: ['Mainboard:'],
    VGA: ['Graphic card:', 'VGA:'],
    GPU: ['Graphic card:', 'VGA:'],
    RAM: ['Memory:', 'RAM:'],
    MEMORY: ['Memory:', 'RAM:'],
    SSD: ['Storage:', 'M.2', 'SSD:'],
    'M.2': ['Storage:', 'M.2', 'SSD:'],
    HDD: ['Storage:', 'HDD:'],
    STORAGE: ['Storage:'],
    PSU: ['Power Supply:', 'PSU:'],
    'POWER SUPPLY': ['Power Supply:', 'PSU:'],
    CASE: ['Case:'],
    CS: ['Cooling System:', 'Cooler:', 'Liquid Cooler:', 'Air Cooler:'],
    COOLER: ['Cooling System:', 'Cooler:'],
    COOLING: ['Cooling System:', 'Cooler:'],
    'LIQUID COOLER': ['Cooling System:'],
    'AIR COOLER': ['Cooling System:'],
    MONITOR: ['Monitor:']
  };

  function findPcSetSearchInput(excludeSet = null) {
    const badges = Array.from(document.querySelectorAll('span, div'))
      .filter(el => isVisible(el) && el.children.length === 0 && normalize(el.textContent) === 'PC SET');
    for (const pcSetBadge of badges) {
      let row = pcSetBadge.parentElement;
      for (let i = 0; i < 6 && row && row !== document.body; i++) {
        const inputs = Array.from(row.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"]):not([type="number"])'))
          .filter(inp => isVisible(inp) && (!excludeSet || !excludeSet.has(inp)));
        if (inputs.length > 0) {
          inputs.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
          return inputs[0];
        }
        row = row.parentElement;
      }
    }
    return null;
  }

  function findDropdownOption(input, query, preferInStock = true) {
    if (!input) return null;
    const inputRect = input.getBoundingClientRect();
    const cleanQuery = normalize(query).toUpperCase();
    const isPromoQuery = /^(?:[A-Z]{2,}[0-9]{2}[A-Z0-9]*(?:-[A-Z0-9]+){1,}|[A-Z]{2,}-[0-9]{2,}[A-Z0-9]*(?:-[A-Z0-9]+)+)$/.test(cleanQuery);
    const PC_SET_OPTION_RE = /^(?:(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2}[A-Z0-9]*-[A-Z0-9-]+|[A-Z]{2,}\d{2}[A-Z0-9]*-[A-Z0-9]+-\d{2,})\b/;
    const GENERIC_TOKENS = new Set([
      'THE', 'AND', 'FOR', 'WITH', 'BLACK', 'WHITE', 'GRAY', 'GREY', 'SILVER', 'PINK', 'BLUE', 'RED', 'GREEN',
      'M.2', 'SSD', 'HDD', 'RAM', 'CPU', 'VGA', 'PSU', 'CASE', 'MONITOR', 'MOUSE', 'KEYBOARD', 'NOTEBOOK',
      'DDR4', 'DDR5', 'PCIE', 'NVME', 'GEN3', 'GEN4', 'GEN5', 'SATA', 'USB', 'RGB', 'ARGB',
      'PRO', 'PLUS', 'MAX', 'MINI', 'GAMING', 'WIRELESS', 'BLUETOOTH', 'DUAL', 'BAND', 'PACK', 'BULK'
    ]);

    const tokens = Array.from(new Set(
      cleanQuery
        .split(/[\s/()\-–—,]+/)
        .filter(t => t.length >= 2 && !/^[\u0E00-\u0E7F]+$/.test(t))
    ));
    const strongTokens = tokens.filter(t => t.length >= 3 && !GENERIC_TOKENS.has(t));
    const minStrongRequired = strongTokens.length >= 2 ? 2 : strongTokens.length;

    const all = Array.from(document.querySelectorAll('div, li, button, a'));
    const rawMatches = [];

    for (const el of all) {
      if (!isVisible(el)) continue;
      if (el.contains(input) || input.contains(el)) continue;
      if (el.closest('table') && el.closest('table') === input.closest('table')) {
        // Dropdown inside a table cell is usually positioned absolute/fixed
        const pos = getComputedStyle(el).position;
        const hasPositionedAncestor = el.closest('[style*="position: absolute"], [style*="position: fixed"], .absolute, .fixed');
        if (pos !== 'absolute' && pos !== 'fixed' && !hasPositionedAncestor) {
          // Still allow if its bounding rect sits below the input and has ฿
          const r = el.getBoundingClientRect();
          if (r.top < inputRect.bottom - 2) continue;
        }
      }

      const rect = el.getBoundingClientRect();
      if (rect.top < inputRect.top - 5 || rect.top > inputRect.bottom + 460) continue;
      if (rect.height < 28 || rect.height > 150 || rect.width < 140) continue;
      if (rect.right < inputRect.left - 40 || rect.left > inputRect.right + 250) continue;

      const text = normalize(el.textContent);
      if (!text || text.length > 350) continue;
      if (!text.includes('฿')) continue;

      const upper = text.toUpperCase();
      if (isPromoQuery) {
        if (!upper.includes(cleanQuery)) continue;
        rawMatches.push({ el, text, strongScore: 100, score: 100, area: rect.width * rect.height });
        continue;
      }

      // ถ้ากำลังหาสินค้าแยกชิ้น ห้ามกดเลือกคอมเซ็ต (เช่น DEC26-...)
      if (PC_SET_OPTION_RE.test(upper)) continue;

      let strongScore = 0;
      for (const tok of strongTokens) {
        if (upper.includes(tok)) strongScore += 1;
      }
      if (minStrongRequired > 0 && strongScore < minStrongRequired) continue;

      let score = 0;
      for (const tok of tokens) {
        if (upper.includes(tok)) score += 1;
      }
      if (tokens.length > 0 && score === 0) continue;

      rawMatches.push({ el, text, strongScore, score, area: rect.width * rect.height });
    }

    if (!rawMatches.length) return null;

    // เอาเฉพาะตัวที่เป็นการ์ดรายการ (ตัด parent ที่ครอบหลายรายการออก)
    const leafMatches = rawMatches.filter(m => !rawMatches.some(other => other !== m && m.el.contains(other.el)));
    const candidates = leafMatches.length ? leafMatches : rawMatches;

    const hasStock = (text) => {
      if (/หมด|out\s*of\s*stock/i.test(text)) return false;
      const stockNums = Array.from(text.matchAll(/:\s*(\d+)/g)).map(m => Number(m[1]));
      if (stockNums.length > 0) return stockNums.some(n => n > 0);
      return true;
    };

    candidates.sort((a, b) => {
      if (b.strongScore !== a.strongScore) return b.strongScore - a.strongScore;
      if (preferInStock) {
        const sa = hasStock(a.text) ? 1 : 0;
        const sb = hasStock(b.text) ? 1 : 0;
        if (sb !== sa) return sb - sa;
      }
      if (b.score !== a.score) return b.score - a.score;
      return a.area - b.area;
    });

    return candidates[0].el;
  }

  function findPcSetSubRows() {
    const cbCandidates = Array.from(document.querySelectorAll('input[type="checkbox"], [role="checkbox"]'));
    const rows = [];
    const seenRows = new Set();

    for (const cb of cbCandidates) {
      // MUI / custom checkboxes มักซ่อน <input> ด้วย opacity: 0 จึงตรวจจาก parent แทน
      if (!isVisible(cb) && !isVisible(cb.parentElement)) continue;

      let row = cb.parentElement;
      let bestRow = row;
      for (let i = 0; i < 8 && row && row !== document.body; i++) {
        const count = row.querySelectorAll('input[type="checkbox"], [role="checkbox"]').length;
        if (count === 1) {
          bestRow = row;
          row = row.parentElement;
        } else {
          break;
        }
      }
      if (!bestRow || !isVisible(bestRow) || seenRows.has(bestRow)) continue;
      seenRows.add(bestRow);

      const inputTexts = Array.from(bestRow.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"])'))
        .map(inp => inp.value || '')
        .join(' ');
      const text = normalize(`${bestRow.textContent || ''} ${inputTexts}`);
      if (!text || text.includes('ซ่อนเปอร์เซ็นต์')) continue;
      rows.push({ checkbox: cb, row: bestRow, text });
    }

    // Fallback: กรณีช่องสี่เหลี่ยมไม่ได้ใช้ input[type="checkbox"] แต่เป็น button/div
    if (rows.length < 3) {
      const knownPrefixes = ['CPU:', 'Mainboard:', 'Graphic card:', 'Memory:', 'Storage:', 'Power Supply:', 'Case:', 'Cooling System:', 'Monitor:'];
      const candidates = Array.from(document.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"]), span, div, p'));
      for (const el of candidates) {
        if (!isVisible(el)) continue;
        const val = el.tagName === 'INPUT' ? normalize(el.value) : (el.children.length === 0 ? normalize(el.textContent) : '');
        if (!val || !knownPrefixes.some(p => val.toLowerCase().startsWith(p.toLowerCase()))) continue;

        let row = el.parentElement;
        let bestRow = row;
        for (let i = 0; i < 5 && row && row !== document.body; i++) {
          const rect = row.getBoundingClientRect();
          if (rect.height > 120) break;
          bestRow = row;
          if (row.tagName === 'TR') break;
          row = row.parentElement;
        }
        if (!bestRow || seenRows.has(bestRow)) continue;
        seenRows.add(bestRow);

        const elRect = el.getBoundingClientRect();
        const clickables = Array.from(bestRow.querySelectorAll('button, [role="button"], input[type="checkbox"], label, div, span, svg'))
          .filter(c => c !== el && !c.contains(el) && isVisible(c))
          .filter(c => {
            const r = c.getBoundingClientRect();
            return r.right <= elRect.left + 8 && r.width >= 10 && r.width <= 40 && r.height >= 10 && r.height <= 40;
          })
          .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);

        if (clickables.length > 0) {
          rows.push({ checkbox: clickables[0], row: bestRow, text: val });
        }
      }
    }

    return rows;
  }

  function isSubRowChecked(entry) {
    const cb = entry.checkbox;
    if (cb.tagName === 'INPUT' && cb.type === 'checkbox') return !!cb.checked;
    if (cb.getAttribute('aria-checked') === 'true') return true;
    return getSubRowInputs(entry.row).length >= 2;
  }

  async function toggleSubRowCheckbox(entry) {
    const cb = entry.checkbox;
    const clickTarget = (cb.tagName === 'INPUT' && !isVisible(cb) && cb.parentElement) ? cb.parentElement : cb;
    robustClick(clickTarget);
    if (clickTarget !== cb && cb.tagName === 'INPUT') {
      await sleep(80);
      if (!cb.checked) {
        cb.click();
      }
    }
  }

  function findMatchingSubRow(slot, usedCheckboxes) {
    const key = normalize(slot).toUpperCase();
    const prefixes = SLOT_PREFIX_MAP[key] || [`${key}:`];
    const rows = findPcSetSubRows();
    for (const entry of rows) {
      if (usedCheckboxes.has(entry.checkbox)) continue;
      const lower = entry.text.toLowerCase();
      if (prefixes.some(p => lower.includes(p.toLowerCase()))) {
        return entry;
      }
    }
    return null;
  }

  function getSubRowInputs(row) {
    return Array.from(row.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"])'))
      .filter(isVisible)
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  }

  function getAllVisibleTextInputs() {
    return Array.from(document.querySelectorAll('input:not([type="checkbox"]):not([type="hidden"])'))
      .filter(isVisible);
  }

  function findNewNormalItemInput(beforeSet) {
    const current = getAllVisibleTextInputs().filter(inp => !beforeSet.has(inp));
    if (!current.length) return null;
    // เลือกช่องกรอกชื่อสินค้า (ช่องที่กว้างที่สุดในแถวใหม่)
    current.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
    return current[0];
  }

  function buildSearchFallbacks(fullName) {
    const clean = normalize(fullName);
    const list = [clean];
    const noThaiCat = normalize(clean.replace(/^[A-Z0-9.\s/]+\([^)]*[\u0E00-\u0E7F][^)]*\)\s*/i, ''));
    if (noThaiCat && !list.includes(noThaiCat)) list.push(noThaiCat);
    const shortModel = normalize(noThaiCat.replace(/\s*\([^)]*\)\s*$/g, '').split(/\s+-\s+/)[0]);
    if (shortModel && shortModel.length >= 4 && !list.includes(shortModel)) list.push(shortModel);
    return list;
  }

  async function runAutoSpecFlow(specJob) {
    if (isHandlingJob) return;
    isHandlingJob = true;
    window.__admetaAutoDiyRunning = true;
    window.__admetaAutoOpenedTab = true;

    try {
      // ขั้นตอน 1: เปิดหน้า "คำนวนราคาแพลตฟอร์ม"
      if (!isOnPlatformCalcPage()) {
        showToast('กำลังเปิดหน้าคำนวณราคาแพลตฟอร์ม...');
        let menuLink = await waitFor(() => findPlatformMenuLink() || (isOnPlatformCalcPage() ? 'READY' : null), 4000, 200);
        if (!menuLink) {
          const salesMenu = await waitFor(() => findSalesMenuToggle(), 8000, 200);
          if (salesMenu) {
            robustClick(salesMenu);
            await sleep(300);
          }
          menuLink = await waitFor(() => findPlatformMenuLink() || (isOnPlatformCalcPage() ? 'READY' : null), 10000, 200);
        }
        if (menuLink && menuLink !== 'READY') {
          robustClick(menuLink);
        }
      }

      const warnings = [];
      window.__admetaCurrentSbCode = specJob.sbCode ? String(specJob.sbCode).trim().toUpperCase() : '';

      // ขั้นตอนพิเศษ: นำเข้าสเปค SB (สำหรับหน้าคำนวณราคาแพลตฟอร์มรูปแบบใหม่)
      if (specJob.sbCode) {
        const findSbImportInput = () => {
          const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])'))
            .filter(isVisible);
          const byPlaceholder = inputs.find(inp => /SB-|iZEN|เลข\s*SB|ลิงก์จากหน้าสเปค/i.test(inp.placeholder || ''));
          if (byPlaceholder) return byPlaceholder;

          const labels = Array.from(document.querySelectorAll('label, span, div'))
            .filter(el => isVisible(el) && el.children.length === 0 && /เลข\s*SB|ลิงก์แชร์\s*iZEN/i.test(normalize(el.textContent)));
          for (const lbl of labels) {
            let p = lbl.parentElement;
            for (let i = 0; i < 4 && p && p !== document.body; i++) {
              const inp = p.querySelector('input:not([type="hidden"])');
              if (inp && isVisible(inp)) return inp;
              p = p.parentElement;
            }
          }
          return null;
        };

        const findSbDialogContainer = (sbInput) => {
          if (!sbInput) return document;
          let node = sbInput.parentElement;
          for (let i = 0; i < 10 && node && node !== document.body; i++) {
            const text = node.textContent || '';
            if (text.includes('ดึงสเปค SB') && (text.includes('นำเข้าสเปค') || text.includes('เลข SB'))) {
              return node;
            }
            node = node.parentElement;
          }
          return sbInput.closest('[role="dialog"], .modal, [class*="modal"]') || document;
        };

        showToast(`กำลังนำเข้าสเปค ${specJob.sbCode}...`);
        let sbInput = null;
        const sbOpenStart = Date.now();
        while (Date.now() - sbOpenStart < 15000) {
          sbInput = findSbImportInput();
          if (sbInput) break;
          const importSbBtn = findActionButton('นำเข้าสเปค SB');
          if (importSbBtn) {
            robustClick(importSbBtn);
            sbInput = await waitFor(() => findSbImportInput(), 900, 150);
            if (sbInput) break;
          } else {
            await sleep(250);
          }
        }

        if (!sbInput) {
          throw new Error('ไม่พบหน้าต่าง/ช่องกรอกเลข SB หลังกด "นำเข้าสเปค SB"');
        }

        const sbDialog = findSbDialogContainer(sbInput);
        setNativeInputValue(sbInput, specJob.sbCode);
        await sleep(300);

        showToast(`กำลังโหลดข้อมูล ${specJob.sbCode}...`);
        const fetchSbBtn = await waitFor(() => findActionButton('ดึงสเปค SB', sbDialog), 15000, 200);
        if (!fetchSbBtn) {
          throw new Error(`ไม่พบปุ่ม "ดึงสเปค SB" ที่พร้อมใช้งานสำหรับ ${specJob.sbCode}`);
        }
        await sleep(250);
        robustClick(fetchSbBtn);

        await waitFor(() => !findSbImportInput(), 15000, 200);
        await sleep(450);
      }

      if (specJob.promoCode) {
        // ขั้นตอน 2: กดปุ่ม "เพิ่มคอมเซ็ต"
        showToast(`กำลังเพิ่มคอมเซ็ต ${specJob.promoCode}...`);
        const beforePcInputs = new Set(getAllVisibleTextInputs());
        let pcSetInput = null;
        const openStart = Date.now();
        while (Date.now() - openStart < 15000) {
          pcSetInput = findPcSetSearchInput(beforePcInputs) || findNewNormalItemInput(beforePcInputs);
          if (pcSetInput) break;
          const addPcSetBtn = findActionButton('เพิ่มคอมเซ็ต') || findActionButton('เพิ่มคอมเซต');
          if (addPcSetBtn) {
            robustClick(addPcSetBtn);
            pcSetInput = await waitFor(() => findPcSetSearchInput(beforePcInputs) || findNewNormalItemInput(beforePcInputs), 900, 150);
            if (pcSetInput) break;
          } else {
            await sleep(250);
          }
        }

        if (!pcSetInput) {
          throw new Error('ไม่พบช่องค้นหาคอมเซ็ตหลังกด "เพิ่มคอมเซ็ต"');
        }

        // ขั้นตอน 3: วางชื่อโปรคอมเซ็ต และเลือกชุดโปรที่เด้งขึ้นมา
        const savedPcRow = pcSetInput.closest('tr') || pcSetInput.parentElement?.parentElement;
        setNativeInputValue(pcSetInput, specJob.promoCode);
        const pcSetOption = await waitFor(() => findDropdownOption(pcSetInput, specJob.promoCode, true), 10000, 200);
        if (!pcSetOption) {
          throw new Error(`ไม่พบชุดโปรคอมเซ็ต "${specJob.promoCode}" ในรายการค้นหา`);
        }
        robustClick(pcSetOption);

        // รอให้รายการชิ้นส่วนคอมเซ็ตแตกออกมา
        const subRowsReady = await waitFor(() => findPcSetSubRows().length >= 3, 10000, 200);
        if (!subRowsReady && (specJob.upgrades || []).length > 0) {
          throw new Error('ไม่พบรายการชิ้นส่วนของคอมเซ็ตสำหรับปรับแต่ง');
        }
        await sleep(350);

        // กรณีเลือกจำนวนคอมเซ็ตมากกว่า 1 เครื่อง
        if (Number(specJob.qty) > 1) {
          const pcRow = (savedPcRow && savedPcRow.isConnected ? savedPcRow : null) || pcSetInput.closest('tr') || pcSetInput.parentElement?.parentElement;
          if (pcRow) {
            const pcRowInputs = getSubRowInputs(pcRow);
            if (pcRowInputs.length >= 2) {
              setNativeInputValue(pcRowInputs[1], String(specJob.qty));
              await sleep(200);
            }
          }
        }

        // ขั้นตอน 4: ปรับแต่ง / อัปเกรด / ทดแทนชิ้นส่วนในคอมเซ็ต
        const usedCheckboxes = new Set();
        for (const upg of (specJob.upgrades || [])) {
          showToast(`กำลังปรับแต่ง ${upg.slot}: ${upg.name.slice(0, 35)}...`);
          const entry = findMatchingSubRow(upg.slot, usedCheckboxes);
          if (!entry) {
            console.warn('[AdmetaAutoSpec] ไม่พบช่องชิ้นส่วนสำหรับ slot:', upg.slot, upg);
            warnings.push(`ไม่พบช่อง ${upg.slot}`);
            continue;
          }
          usedCheckboxes.add(entry.checkbox);

          if (!isSubRowChecked(entry)) {
            await toggleSubRowCheckbox(entry);
            await waitFor(() => isSubRowChecked(entry) && getSubRowInputs(entry.row).length >= 1, 3000, 120);
          }
          await sleep(180);

          const rowInputs = getSubRowInputs(entry.row);
          if (rowInputs.length >= 1) {
            setNativeInputValue(rowInputs[0], upg.name);
          }
          if (!upg.isReplacement && Number(upg.price) > 0 && rowInputs.length >= 2) {
            const priceInput = rowInputs[rowInputs.length - 1];
            setNativeInputValue(priceInput, String(upg.price));
          }
          await sleep(200);
        }
      }

      // ขั้นตอน 5: เพิ่มสินค้าซื้อเพิ่มผ่าน "+ เพิ่มสินค้าปกติ" (วนกดซ้ำจนกว่าแถวใหม่จะขึ้น เผื่อ React ยัง hydrate ไม่เสร็จ)
      for (const addon of (specJob.addons || [])) {
        showToast(`กำลังเพิ่มสินค้า: ${addon.name.slice(0, 35)}...`);
        const beforeInputs = new Set(getAllVisibleTextInputs());
        let newInput = null;
        const addStart = Date.now();
        while (Date.now() - addStart < 15000) {
          newInput = findNewNormalItemInput(beforeInputs);
          if (newInput) break;
          const addNormalBtn = findActionButton('เพิ่มสินค้าปกติ');
          if (addNormalBtn) {
            robustClick(addNormalBtn);
            newInput = await waitFor(() => findNewNormalItemInput(beforeInputs), 900, 150);
            if (newInput) break;
          } else {
            await sleep(250);
          }
        }
        if (!newInput) {
          throw new Error(`ไม่พบช่องกรอกสินค้าใหม่สำหรับ "${addon.name}"`);
        }

        const findNormalRowEl = (inputEl) => {
          const tr = inputEl.closest('tr');
          if (tr && getSubRowInputs(tr).length >= 2) return tr;
          let node = inputEl.parentElement;
          for (let i = 0; i < 6 && node && node !== document.body; i++) {
            const rect = node.getBoundingClientRect();
            if (rect.height > 140) break;
            if (getSubRowInputs(node).length >= 2) return node;
            node = node.parentElement;
          }
          return tr || inputEl.parentElement?.parentElement || null;
        };

        const findQtyInputInRow = (rowEl) => {
          if (!rowEl) return null;
          const numInput = Array.from(rowEl.querySelectorAll('input[type="number"]')).find(isVisible);
          if (numInput) return numInput;
          const rowInputs = getSubRowInputs(rowEl);
          if (rowInputs.length === 2) return rowInputs[0]; // [qty, price] หลังเลือกจาก Dropdown (ช่องชื่อกลายเป็นข้อความ)
          if (rowInputs.length >= 3) return rowInputs[1];  // [name, qty, price]
          return null;
        };

        // เก็บอ้างอิงแถวไว้ก่อนกดเลือก Dropdown (เพราะหลังเลือกแล้วช่อง input ชื่อสินค้าจะถูกแทนที่ด้วยข้อความ)
        const savedRowEl = findNormalRowEl(newInput);
        const savedRowIndex = savedRowEl && savedRowEl.parentElement
          ? Array.from(savedRowEl.parentElement.children).indexOf(savedRowEl)
          : -1;
        const savedRowParent = savedRowEl ? savedRowEl.parentElement : null;

        const isDirectDiyMode = specJob.mode === 'diy-items';
        let picked = false;
        const queries = isDirectDiyMode ? [normalize(addon.name)] : buildSearchFallbacks(addon.name);
        for (const q of queries) {
          setNativeInputValue(newInput, q);
          await sleep(250);
          const option = await waitFor(() => findDropdownOption(newInput, q, true), isDirectDiyMode ? 1800 : 3500, 150);
          if (option) {
            robustClick(option);
            picked = true;
            break;
          }
        }

        const resolveCurrentRowEl = () => {
          if (savedRowEl && document.contains(savedRowEl)) return savedRowEl;
          if (savedRowParent && document.contains(savedRowParent) && savedRowIndex >= 0 && savedRowParent.children[savedRowIndex]) {
            return savedRowParent.children[savedRowIndex];
          }
          return findNormalRowEl(newInput);
        };

        if (!picked) {
          if (!isDirectDiyMode) {
            console.warn('[AdmetaAutoSpec] ไม่พบตัวเลือกสินค้าใน Dropdown, กรอกชื่อและราคาเอง:', addon.name, addon.price);
          }
          setNativeInputValue(newInput, addon.name);
          await sleep(120);
          const rowEl = resolveCurrentRowEl();
          let priceFilled = false;
          if (rowEl) {
            const rowInputs = getSubRowInputs(rowEl);
            const qty = Number(addon.qty) > 1 ? Number(addon.qty) : 1;
            if (qty > 1) {
              const qtyInput = findQtyInputInRow(rowEl);
              if (qtyInput) {
                setNativeInputValue(qtyInput, String(qty));
                qtyInput.blur();
              }
            }
            const explicitUnitPrice = Number(addon.unitPrice || 0);
            const fallbackUnitPrice = explicitUnitPrice > 0
              ? explicitUnitPrice
              : (Number(addon.price) > 0 ? (qty > 1 ? Math.round((Number(addon.price) / qty) * 100) / 100 : Number(addon.price)) : 0);
            if (fallbackUnitPrice > 0 && rowInputs.length >= 2) {
              const priceInput = rowInputs[rowInputs.length - 1];
              setNativeInputValue(priceInput, String(fallbackUnitPrice));
              priceInput.blur();
              priceFilled = true;
            }
          }
          if (!priceFilled) {
            warnings.push(`กรอกราคาไม่ได้: ${addon.name.slice(0, 28)}`);
          }
        } else if (Number(addon.qty) > 1) {
          await sleep(250);
          const rowEl = resolveCurrentRowEl();
          const qtyInput = findQtyInputInRow(rowEl);
          if (qtyInput) {
            setNativeInputValue(qtyInput, String(addon.qty));
          }
        }
        await sleep(isDirectDiyMode ? 220 : 450);
      }

      // ปิด Dropdown ค้นหาสินค้าที่อาจเด้งค้างหลังกรอกชื่อสินค้า
      if ((specJob.addons || []).length > 0) {
        try {
          if (document.activeElement && typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
          }
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
          document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
          document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        } catch (_) {}
        await sleep(200);
      }

      // ตรวจสอบยอดรวมราคาสินค้าทั้งหมดก่อนคำนวณเทียบกับหน้าจัดสเปค
      const readCalcBaseTotal = () => {
        const bodyText = document.body ? document.body.innerText : '';
        const m = bodyText.match(/รวมราคาสินค้าทั้งหมด[^\d]*([\d,]+(?:\.\d{1,2})?)/);
        if (!m) return 0;
        const n = Number(m[1].replace(/,/g, ''));
        return Number.isFinite(n) ? n : 0;
      };
      const formatNum = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
      const calcBaseTotal = readCalcBaseTotal();
      const expectedTotal = Number(specJob.expectedTotal || 0);
      if (expectedTotal > 0 && calcBaseTotal > 0 && Math.abs(expectedTotal - calcBaseTotal) > 0.01) {
        warnings.push(`ยอดรวมไม่ตรง (จัดสเปค ${formatNum(expectedTotal)} ฿ ≠ คำนวณ ${formatNum(calcBaseTotal)} ฿)`);
      }

      // ขั้นตอน 6: กด "เริ่มคำนวณราคาขายสุทธิ"
      showToast('กำลังคำนวณราคาขายสุทธิ...');
      const calcBtn = await waitFor(() => findStartCalcButton(), 15000, 250);
      if (!calcBtn) {
        throw new Error('ไม่พบปุ่ม "เริ่มคำนวณราคาขายสุทธิ"');
      }
      const prevTable = findResultTable();
      const prevTableText = prevTable ? prevTable.textContent : '';
      await sleep(350);
      robustClick(calcBtn);

      let resultTable = await waitFor(() => {
        const t = findResultTable();
        return t && (t !== prevTable || t.textContent !== prevTableText) ? t : null;
      }, prevTable ? 5000 : 15000, 250);
      if (!resultTable && prevTable) {
        resultTable = findResultTable();
      }
      if (!resultTable) {
        throw new Error('ไม่พบตารางสรุปราคาหลังกดคำนวณ');
      }

      await sleep(250);
      const copyBar = document.getElementById('custom-platform-copy-bar');
      (copyBar || resultTable).scrollIntoView({ behavior: 'smooth', block: 'start' });

      if (warnings.length > 0) {
        showToast(`⚠️ คำนวณเสร็จแล้ว กรุณาตรวจสอบ: ${warnings.join(' | ')}`, 'warn');
      } else if (calcBaseTotal > 0) {
        showToast(`คำนวณราคาแพลตฟอร์มเสร็จเรียบร้อย! (ยอดสินค้าตรงกัน ${formatNum(calcBaseTotal)} ฿)`, 'ok');
      } else {
        showToast('คำนวณราคาแพลตฟอร์มจากสเปคเสร็จเรียบร้อย!', 'ok');
      }
    } catch (err) {
      showToast(`ดำเนินการอัตโนมัติไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      isHandlingJob = false;
      window.__admetaAutoDiyRunning = false;
    }
  }

  function peekHashParam(key) {
    const hash = window.location.hash || '';
    const re = new RegExp(`[#&]${key}=([^&]+)`);
    const match = hash.match(re);
    if (!match) return null;
    try {
      return decodeURIComponent(match[1]);
    } catch (_) {
      return null;
    }
  }

  function clearHash() {
    try {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch (_) {}
  }

  function checkAndClaimPendingJob() {
    if (isHandlingJob) return;

    const hashDiyUrl = peekHashParam('autoDiy');
    if (hashDiyUrl) {
      clearHash();
      console.log('[AdmetaAutoDIY] claimed DIY job from URL hash:', hashDiyUrl);
      try {
        chrome.storage?.local?.remove([STORAGE_KEY_JOB]);
      } catch (_) {}
      runAutoDiyFlow(hashDiyUrl);
      return;
    }

    const isValidSpecJob = (job) => !!(job && (job.sbCode || job.promoCode || (Array.isArray(job.addons) && job.addons.length > 0)));

    const hashSpecJobId = peekHashParam('autoSpec');
    if (hashSpecJobId) {
      try {
        chrome.storage?.local?.get([STORAGE_KEY_SPEC_JOB], (res) => {
          if (isHandlingJob) return;
          const specJob = res && res[STORAGE_KEY_SPEC_JOB];
          if (!isValidSpecJob(specJob)) return;
          if (specJob.jobId && specJob.jobId !== hashSpecJobId) return;
          clearHash();
          console.log('[AdmetaAutoSpec] claimed Spec job from URL hash:', specJob);
          chrome.storage.local.remove([STORAGE_KEY_SPEC_JOB], () => {
            runAutoSpecFlow(specJob);
          });
        });
      } catch (_) {}
      return;
    }

    if (document.visibilityState !== 'visible') return;
    if (!location.pathname.includes('/admin/platform/calculator')) return;

    try {
      chrome.storage?.local?.get([STORAGE_KEY_JOB, STORAGE_KEY_SPEC_JOB], (res) => {
        if (isHandlingJob) return;

        const specJob = res && res[STORAGE_KEY_SPEC_JOB];
        if (isValidSpecJob(specJob)) {
          const age = Date.now() - Number(specJob.createdAt || 0);
          if (age > JOB_TTL_MS) {
            chrome.storage.local.remove([STORAGE_KEY_SPEC_JOB]);
          } else if (!specJob.jobId || age >= 3000) {
            console.log('[AdmetaAutoSpec] claimed Spec job from storage:', specJob);
            chrome.storage.local.remove([STORAGE_KEY_SPEC_JOB], () => {
              runAutoSpecFlow(specJob);
            });
            return;
          }
        }

        const job = res && res[STORAGE_KEY_JOB];
        if (!job || !job.url) return;
        const jobAge = Date.now() - Number(job.createdAt || 0);
        if (jobAge > JOB_TTL_MS) {
          chrome.storage.local.remove([STORAGE_KEY_JOB]);
          return;
        }
        if (jobAge < 3000) return;
        console.log('[AdmetaAutoDIY] claimed DIY job from storage:', job.url);
        chrome.storage.local.remove([STORAGE_KEY_JOB], () => {
          runAutoDiyFlow(job.url);
        });
      });
    } catch (_) {}
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkAndClaimPendingJob();
  });
  window.addEventListener('focus', checkAndClaimPendingJob);

  checkAndClaimPendingJob();
  setTimeout(checkAndClaimPendingJob, 500);
  setTimeout(checkAndClaimPendingJob, 1500);
})();

// ===== SpecBuddy v2 -> Admeta Platform Calculator Button =====
(() => {
  'use strict';
  if (!location.hostname.endsWith('admeta.me')) return;

  const BTN_ID = 'admeta-send-spec-to-platform-btn';
  const STORAGE_KEY_SPEC_JOB = 'admetaAutoSpecJob';
  const ADMETA_CALC_URL = 'https://admeta.me/admin/platform/calculator';
  const PROMO_RE = /\b(?:[A-Z]{2,}[0-9]{2}[A-Z0-9]*(?:-[A-Z0-9]+){1,}|[A-Z]{2,}-[0-9]{2,}[A-Z0-9]*(?:-[A-Z0-9]+)+)\b/;
  const PC_SET_SLOTS = new Set([
    'CPU', 'MB', 'MAINBOARD', 'VGA', 'GPU', 'RAM', 'MEMORY',
    'SSD', 'M.2', 'HDD', 'STORAGE', 'PSU', 'POWER SUPPLY',
    'CASE', 'CS', 'COOLER', 'COOLING', 'LIQUID COOLER', 'AIR COOLER', 'MONITOR'
  ]);

  const normalize = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();

  function parseMoney(value) {
    const m = String(value || '').match(/-?[\d,]+(?:\.\d{1,2})?/);
    if (!m) return 0;
    const n = Number(m[0].replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  function isVisible(el) {
    if (!el) return false;
    const s = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
  }

  function findCustomerMessageCard() {
    const textareas = [...document.querySelectorAll('textarea')].filter(isVisible);
    for (const ta of textareas) {
      let node = ta.parentElement;
      for (let i = 0; i < 6 && node && node !== document.body; i++) {
        const text = normalize(node.innerText || '');
        if (/ข้อความส่งลูกค้า/i.test(text) && node.querySelector('textarea')) {
          return node;
        }
        node = node.parentElement;
      }
    }
    return null;
  }

  function collectFullProductNamesFromPage() {
    const names = [];
    const seen = new Set();
    const candidates = document.querySelectorAll('div, span, p');
    for (const el of candidates) {
      if (!isVisible(el) || el.children.length > 0) continue;
      if (el.closest('textarea')) continue;
      const text = normalize(el.textContent);
      if (text.length < 10 || text.length > 180) continue;
      if (!/[A-Z0-9]{3,}/.test(text)) continue;
      // ข้ามบรรทัดที่ถูกขีดฆ่า (สินค้าเดิมก่อนเปลี่ยน)
      const style = getComputedStyle(el);
      if (style.textDecorationLine && style.textDecorationLine.includes('line-through')) continue;
      if (seen.has(text)) continue;
      seen.add(text);
      names.push(text);
    }
    return names;
  }

  function resolveFullProductName(shortName, pageNames) {
    const cleanShort = normalize(shortName);
    if (!cleanShort) return cleanShort;
    const upperShort = cleanShort.toUpperCase();
    const found = pageNames.find(n => {
      const upperN = n.toUpperCase();
      return upperN.includes(upperShort) && n.length >= cleanShort.length && !n.includes('→') && !n.startsWith('เดิม');
    });
    return found || cleanShort;
  }

  function extractSpecJob() {
    const textareas = [...document.querySelectorAll('textarea')].filter(isVisible);
    const summaryText = textareas.map(t => t.value || '').find(v => v.trim().length > 20) || '';
    if (!summaryText) return null;

    const lines = summaryText.split(/\n+/).map(normalize).filter(Boolean);
    let promoCode = '';
    for (const line of lines.slice(0, 8)) {
      const m = line.match(PROMO_RE);
      if (m) {
        promoCode = m[0];
        break;
      }
    }
    if (!promoCode) {
      const headerEls = document.querySelectorAll('h1, h2, h3, h4, [class*="promo"], [class*="title"], [class*="header"]');
      for (const el of headerEls) {
        if (!isVisible(el)) continue;
        const m = normalize(el.textContent).match(PROMO_RE);
        if (m && !/^SKU-/i.test(m[0])) {
          promoCode = m[0];
          break;
        }
      }
    }
    if (!promoCode) return null;

    const upgrades = [];
    const addons = [];
    const pageNames = collectFullProductNamesFromPage();

    const sectionHeaderRe = /^(?:รายการปรับแต่ง|อุปกรณ์เสริม(?:\s*\([^)]*\))?)\s*:?$/i;
    const accessoryHeaderRe = /^อุปกรณ์เสริม(?:\s*\([^)]*\))?\s*:?$/i;
    const start = lines.findIndex(line => sectionHeaderRe.test(line));
    const end = lines.findIndex((line, index) => index > start && /^ยอดรวมสุทธิ\s*:/i.test(line));

    if (start >= 0) {
      let inAccessorySection = accessoryHeaderRe.test(lines[start]);
      const adjLines = lines.slice(start + 1, end >= 0 ? end : lines.length);
      for (const raw of adjLines) {
        const line = raw.replace(/\s+/g, ' ');
        if (sectionHeaderRe.test(line)) {
          inAccessorySection = accessoryHeaderRe.test(line);
          continue;
        }

        // กรณี 1: สินค้าทดแทน (ไม่ใส่ราคา)
        if (!inAccessorySection && /^ทดแทน\s+.+/.test(line)) {
          const rest = line.replace(/^ทดแทน\s+/, '').trim();
          const arrowMatch = rest.match(/^(.+?)\s*(?:→|->)\s*(.+)$/);
          if (arrowMatch) {
            const slot = normalize(arrowMatch[1]).toUpperCase();
            const shortName = normalize(arrowMatch[2]);
            const fullName = resolveFullProductName(shortName, pageNames);
            if (PC_SET_SLOTS.has(slot)) {
              upgrades.push({ slot, name: fullName, price: 0, isReplacement: true });
            }
          }
          continue;
        }

        // กรณี 2: บรรทัดมีราคา +
        const priceMatch = line.match(/^\+\s*(?:฿\s*)?([\d,]+(?:\.\d{1,2})?)/);
        if (!priceMatch) continue;
        const price = parseMoney(priceMatch[1]);
        const desc = line.slice(priceMatch[0].length).replace(/^[\s:.\-–—]+/, '').trim();
        if (!desc) continue;

        const isBuyExtra = inAccessorySection || /ซื้อเพิ่ม\s*\)?$/i.test(desc);
        const arrowMatch = desc.match(/^(.+?)\s*(?:→|->)\s*(.+)$/);

        if (!isBuyExtra && arrowMatch) {
          const slot = normalize(arrowMatch[1]).toUpperCase();
          const shortName = normalize(arrowMatch[2]);
          const fullName = resolveFullProductName(shortName, pageNames);
          if (PC_SET_SLOTS.has(slot)) {
            upgrades.push({ slot, name: fullName, price, isReplacement: false });
            continue;
          }
        }

        // สินค้าซื้อเพิ่ม (เช่น Monitor หรืออุปกรณ์เสริม) -> ใช้ "+ เพิ่มสินค้าปกติ"
        const descWithoutBuyExtra = desc.replace(/\s*\(?ซื้อเพิ่ม\)?\s*$/i, '').trim();
        const qtyMatch = descWithoutBuyExtra.match(/(?:\(\s*[xX×]\s*(\d+)\s*\)|(?:\s+[x×]\s*(\d+)|\s+จำนวน\s*(\d+))(?=\s*$))/);
        const qty = qtyMatch ? Number(qtyMatch[1] || qtyMatch[2] || qtyMatch[3]) : 1;
        const cleanAddonName = descWithoutBuyExtra
          .replace(/\s*\(\s*[xX×]\s*\d+\s*\)/, '')
          .replace(/\s+(?:[x×]\s*\d+|จำนวน\s*\d+)\s*$/, '')
          .replace(/^.+?\s*(?:→|->)\s*/, '')
          .trim();
        if (cleanAddonName) {
          addons.push({ name: cleanAddonName, price, qty: Number.isFinite(qty) && qty > 0 ? qty : 1 });
        }
      }
    }

    // ดึงยอดรวมราคาสินค้าจากหน้าจัดสเปคเพื่อใช้ตรวจสอบเทียบกับหน้าคำนวณแพลตฟอร์ม
    let expectedTotal = 0;
    const totalLine = lines.find(l => /^ยอดรวมสุทธิ\s*:/i.test(l));
    if (totalLine) {
      expectedTotal = parseMoney(totalLine);
    }
    if (!expectedTotal) {
      const bodyText = document.body ? document.body.innerText : '';
      const m = bodyText.match(/สินค้า:\s*฿?\s*([\d,]+(?:\.\d{1,2})?)/) ||
        bodyText.match(/ยอดสุทธิชำระ\s*฿?\s*([\d,]+(?:\.\d{1,2})?)/);
      if (m) expectedTotal = parseMoney(m[1]);
    }

    return {
      jobId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      promoCode,
      upgrades,
      addons,
      expectedTotal,
      createdAt: Date.now()
    };
  }

  function getCurrentSbCode() {
    const pathMatch = location.pathname.match(/\/(SB-[A-Z0-9-]+)/i);
    if (pathMatch) return pathMatch[1].toUpperCase();

    const bodyText = document.body ? document.body.innerText : '';
    const breadcrumbMatch = bodyText.match(/สเปค\s+(SB-[A-Z0-9-]+)/i);
    if (breadcrumbMatch) return breadcrumbMatch[1].toUpperCase();
    return '';
  }

  function handleSendSpecToPlatform(btn) {
    const sbCode = getCurrentSbCode();
    let specJob = null;

    if (sbCode) {
      let expectedTotal = 0;
      const bodyText = document.body ? document.body.innerText : '';
      const m = bodyText.match(/สินค้า:\s*฿?\s*([\d,]+(?:\.\d{1,2})?)/) ||
        bodyText.match(/ยอดสุทธิชำระ\s*฿?\s*([\d,]+(?:\.\d{1,2})?)/);
      if (m) expectedTotal = parseMoney(m[1]);

      specJob = {
        jobId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        mode: 'sb',
        sbCode,
        expectedTotal,
        createdAt: Date.now()
      };
    } else {
      alert('ยังไม่พบเลขสเปค (SB-...) ด้านบนหน้าเว็บ กรุณากด "คำนวณบิล" ก่อนส่งไปคำนวณราคาแพลตฟอร์มครับ');
      return;
    }

    const targetUrl = `${ADMETA_CALC_URL}#autoSpec=${encodeURIComponent(specJob.jobId)}`;
    const originalLabel = btn.dataset.defaultLabel || 'คำนวณราคาแพลตฟอร์ม (ส่งสเปคนี้)';
    btn.dataset.defaultLabel = originalLabel;
    btn.textContent = `กำลังนำเข้า ${sbCode} ไปคำนวณราคาแพลตฟอร์ม...`;
    btn.style.opacity = '0.85';
    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      btn.textContent = originalLabel;
      btn.style.opacity = '1';
    }, 2200);

    try {
      if (chrome.storage?.local?.set) {
        chrome.storage.local.set({ [STORAGE_KEY_SPEC_JOB]: specJob }, () => {
          window.open(targetUrl, '_blank');
        });
      } else {
        window.open(targetUrl, '_blank');
      }
    } catch (err) {
      alert('ไม่สามารถส่งข้อมูลสเปคได้ กรุณารีโหลดหน้าเว็บแล้วลองใหม่: ' + err);
      return;
    }
  }

  function placeButton(btn) {
    const copyBtn = document.getElementById('admeta-custom-copy-button');
    if (copyBtn && copyBtn.parentElement && location.pathname.includes('/admin/spec-builder-v2')) {
      btn.style.width = 'calc(100% - 24px)';
      btn.style.margin = '0 12px 12px 12px';
      if (btn.parentElement !== copyBtn.parentElement || btn.previousElementSibling !== copyBtn) {
        copyBtn.insertAdjacentElement('afterend', btn);
      }
      return;
    }

    const card = findCustomerMessageCard();
    if (!card) return;

    btn.style.width = '100%';
    btn.style.margin = '10px 0 0 0';

    // วางด้านในกล่อง "ข้อความส่งลูกค้า" ใต้แถวปุ่ม [คัดลอกข้อความ | ลิงก์ | พิมพ์ A6] โดยตรง
    const copyMsgBtn = Array.from(card.querySelectorAll('button'))
      .find(b => b !== btn && normalize(b.textContent).includes('คัดลอกข้อความ'));
    const actionRow = copyMsgBtn && copyMsgBtn.parentElement && copyMsgBtn.parentElement !== card
      ? copyMsgBtn.parentElement
      : null;

    if (actionRow && actionRow.parentElement) {
      if (btn.parentElement !== actionRow.parentElement || btn.previousElementSibling !== actionRow) {
        actionRow.insertAdjacentElement('afterend', btn);
      }
      return;
    }

    if (btn.parentElement !== card) {
      card.appendChild(btn);
    }
  }

  function ensureSpecButton() {
    const existing = document.getElementById(BTN_ID);
    const isSpecPage = location.pathname.includes('/admin/spec-builder-v2') || location.pathname.includes('/admin/spec-diy');
    if (!isSpecPage) {
      if (existing) existing.remove();
      return;
    }
    const card = findCustomerMessageCard();
    if (!card) return;

    if (existing) {
      placeButton(existing);
      return;
    }

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = 'คำนวณราคาแพลตฟอร์ม (ส่งสเปคนี้)';
    btn.dataset.defaultLabel = 'คำนวณราคาแพลตฟอร์ม (ส่งสเปคนี้)';
    btn.title = 'ส่งคอมเซ็ต รายการปรับแต่ง/ทดแทน และสินค้าซื้อเพิ่ม ไปคำนวณราคาแพลตฟอร์มอัตโนมัติ';
    Object.assign(btn.style, {
      display: 'block',
      width: 'calc(100% - 24px)',
      margin: '0 12px 12px 12px',
      border: '0',
      borderRadius: '8px',
      padding: '12px 18px',
      cursor: 'pointer',
      background: '#ee4d2d',
      color: '#ffffff',
      font: '600 14px Arial, sans-serif',
      boxShadow: '0 5px 16px rgba(238, 77, 45, 0.25)',
      transition: 'background-color 0.2s, opacity 0.2s'
    });
    btn.addEventListener('mouseenter', () => { btn.style.background = '#d73211'; });
    btn.addEventListener('mouseleave', () => { btn.style.background = '#ee4d2d'; });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleSendSpecToPlatform(btn);
    });

    placeButton(btn);
  }

  let specBtnTimer = null;
  const scheduleEnsureSpecButton = () => {
    clearTimeout(specBtnTimer);
    specBtnTimer = setTimeout(ensureSpecButton, 200);
  };
  const observer = new MutationObserver(scheduleEnsureSpecButton);
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
    ensureSpecButton();
  }
})();

// ===== iHAVECPU Product Page -> Copy Product Specs =====
(() => {
  'use strict';
  if (!location.hostname.endsWith('ihavecpu.com')) return;

  const INLINE_BTN_ID = 'ihc-copy-product-spec-inline-btn';
  const FLOAT_BTN_ID = 'ihc-copy-product-spec-float-btn';
  const TOAST_ID = 'ihc-copy-product-spec-toast';

  const normalize = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();

  function showToast(message, ok = true) {
    if (!document.body) return;
    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = TOAST_ID;
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        bottom: '24px',
        transform: 'translateX(-50%)',
        zIndex: '2147483647',
        padding: '12px 20px',
        borderRadius: '10px',
        color: '#ffffff',
        font: '600 14px/1.4 Arial, sans-serif',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.25)'
      });
      document.body.appendChild(el);
    }
    el.style.background = ok ? '#16803c' : '#b42318';
    el.textContent = message;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.remove(), 3000);
  }

  function findSpecHeading() {
    const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4'));
    return headings.find(h => normalize(h.textContent) === 'คุณสมบัติสินค้า') || null;
  }

  function findSpecTable() {
    const direct = document.querySelector('.table-wrapper table');
    if (direct && direct.querySelector('td.column1')) return direct;

    const tables = Array.from(document.querySelectorAll('table'));
    const byClass = tables.find(t => t.querySelector('td.column1') && t.querySelector('td.column2'));
    if (byClass) return byClass;

    const heading = findSpecHeading();
    if (heading) {
      let parent = heading.parentElement;
      for (let i = 0; i < 6 && parent && parent !== document.body; i++) {
        const tbl = parent.querySelector('table');
        if (tbl && tbl.querySelectorAll('tr').length >= 2) return tbl;
        parent = parent.parentElement;
      }
    }
    return null;
  }

  function extractProductSpecs(specTable) {
    const rows = Array.from(specTable.querySelectorAll('tbody tr'));
    const targetRows = rows.length ? rows : Array.from(specTable.querySelectorAll('tr'));
    const outputLines = [];

    for (const row of targetRows) {
      const cells = Array.from(row.querySelectorAll('td, th'));
      if (cells.length < 2) continue;

      const key = normalize(cells[0].textContent).replace(/\s*:\s*$/, '');
      if (!key) continue;

      const valueCell = cells[1];
      const rawValue = (valueCell.innerText || valueCell.textContent || '').replace(/\r/g, '');
      const valueLines = rawValue
        .split('\n')
        .map(line => normalize(line))
        .filter(Boolean);

      if (valueLines.length === 0) continue;

      if (valueLines.length === 1) {
        outputLines.push(`${key} : ${valueLines[0]}`);
      } else {
        outputLines.push(key);
        for (const v of valueLines) {
          const cleanV = v.replace(/^[-•–—]\s*/, '').trim();
          if (cleanV) outputLines.push(`- ${cleanV}`);
        }
      }
    }

    return outputLines.join('\n');
  }

  async function handleCopySpecs(btn) {
    const specTable = findSpecTable();
    if (!specTable) {
      showToast('ไม่พบตารางคุณสมบัติสินค้าในหน้านี้', false);
      return;
    }

    const formatted = extractProductSpecs(specTable);
    if (!formatted) {
      showToast('ไม่พบข้อมูลสเปคสำหรับคัดลอก', false);
      return;
    }

    try {
      await navigator.clipboard.writeText(formatted);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = formatted;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }

    const originalLabel = btn.dataset.defaultLabel || 'คัดลอกสเปคสินค้า';
    btn.dataset.defaultLabel = originalLabel;
    btn.textContent = 'คัดลอกสเปคแล้ว!';
    btn.style.backgroundColor = '#16803c';
    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      btn.textContent = originalLabel;
      btn.style.backgroundColor = '#132238';
    }, 1800);

    showToast('คัดลอกคุณสมบัติสินค้าเรียบร้อยแล้ว!');
  }

  function createSpecButton(id, isFloating) {
    const btn = document.createElement('button');
    btn.id = id;
    btn.type = 'button';
    btn.textContent = 'คัดลอกสเปคสินค้า';
    btn.dataset.defaultLabel = 'คัดลอกสเปคสินค้า';
    btn.title = 'คัดลอกรายละเอียดคุณสมบัติสินค้าทั้งหมดแบบจัดเรียง';

    if (isFloating) {
      btn.style.cssText = `
        position: fixed;
        left: 20px;
        bottom: 20px;
        z-index: 2147483646;
        padding: 10px 16px;
        background-color: #132238;
        color: #ffffff;
        border: none;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22);
        transition: background-color 0.2s, opacity 0.2s;
      `;
    } else {
      btn.style.cssText = `
        margin-left: 12px;
        padding: 6px 14px;
        background-color: #132238;
        color: #ffffff;
        border: none;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 2px 6px rgba(19, 34, 56, 0.2);
        transition: background-color 0.2s, opacity 0.2s;
      `;
    }

    btn.addEventListener('mouseenter', () => {
      if (btn.style.backgroundColor !== 'rgb(22, 128, 60)') btn.style.backgroundColor = '#ee4d2d';
    });
    btn.addEventListener('mouseleave', () => {
      if (btn.style.backgroundColor !== 'rgb(22, 128, 60)') btn.style.backgroundColor = '#132238';
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleCopySpecs(btn);
    });
    return btn;
  }

  function ensureProductSpecButtons() {
    const isProductPage = location.pathname.startsWith('/product/');
    const existingInline = document.getElementById(INLINE_BTN_ID);
    const existingFloat = document.getElementById(FLOAT_BTN_ID);

    if (!isProductPage) {
      if (existingInline) existingInline.remove();
      if (existingFloat) existingFloat.remove();
      return;
    }

    const specTable = findSpecTable();
    if (!specTable) {
      if (existingInline) existingInline.remove();
      if (existingFloat) existingFloat.remove();
      return;
    }

    const heading = findSpecHeading();
    if (heading && heading.parentElement && !existingInline) {
      const inlineBtn = createSpecButton(INLINE_BTN_ID, false);
      if (heading.parentElement.children.length === 1) {
        heading.parentElement.style.display = 'flex';
        heading.parentElement.style.alignItems = 'center';
        heading.parentElement.appendChild(inlineBtn);
      } else {
        inlineBtn.style.marginLeft = '0';
        inlineBtn.style.marginTop = '8px';
        inlineBtn.style.marginBottom = '12px';
        inlineBtn.style.display = 'inline-block';
        heading.insertAdjacentElement('afterend', inlineBtn);
      }
    }

    if (document.body && !existingFloat) {
      const floatBtn = createSpecButton(FLOAT_BTN_ID, true);
      document.body.appendChild(floatBtn);
    }
  }

  let specObserverTimer = null;
  const scheduleEnsureProductSpecButtons = () => {
    clearTimeout(specObserverTimer);
    specObserverTimer = setTimeout(ensureProductSpecButtons, 200);
  };
  const observer = new MutationObserver(scheduleEnsureProductSpecButtons);
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
    ensureProductSpecButtons();
  }
})();

// ===== Shared iHAVECPU Helpers (Promo Detection & Price Extraction) =====
const IHC_SHARED = (() => {
  'use strict';
  const normalize = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();
  const PROMO_CODE_RE = /^(?:(?:คอมเซ็ต|คอมพิวเตอร์เซ็ต|PC\s*SET|\[[^\]]+\])\s+)*((?:[A-Z]{2,}[0-9]{2}[A-Z0-9]*(?:-[A-Z0-9]+){1,})|(?:[A-Z]{2,}-[0-9]{2,}[A-Z0-9]*(?:-[A-Z0-9]+)+))\b/;
  const MONTH_PROMO_RE = /^(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2}[A-Z0-9]*-[A-Z0-9-]+$/;
  const SLUG_PROMO_RE = /^((?:[A-Z]{2,}[0-9]{2}[A-Z0-9]*(?:-[A-Z0-9]+)?-\d{2,})|(?:[A-Z]{2,}-[0-9]{2,}[A-Z0-9]*-\d{2,}))(?=-|$)/;
  const STANDALONE_PREFIX_RE = /^(?:\[[^\]]+\]\s*)*(?:NOTEBOOK|โน้ตบุ๊ค|LAPTOP|ALL[\s-]*IN[\s-]*ONE|AIO|MINI[\s-]*PC|HANDHELD|TABLET|MONITOR|CPU|MAINBOARD|VGA|GPU|RAM|MEMORY|PSU|POWER[\s-]*SUPPLY|CASE|M\.2|SSD|HDD|HARDDISK|LIQUID[\s-]*COOLER|AIR[\s-]*COOLER|CPU[\s-]*COOLER|CASE[\s-]*FAN|MOUSE|KEYBOARD|HEADSET|HEADPHONE|EARPHONE|SOUND[\s-]*CARD|JOYSTICK|CONTROLLER|GAMING[\s-]*CHAIR|SPEAKER|UPS|ROUTER|WIRELESS|WIFI|WINDOWS|SOFTWARE|LAN[\s-]*CABLE|WEBCAM|MICROPHONE|PRINTER|AI[\s-]*DESKTOP|SMARTPHONE|ACCESSOR)/i;
  const PC_SET_KEYWORD_RE = /คอมเซ็ต|คอมพิวเตอร์เซ็ต|PC\s*SET|จัดสเปค|เซ็ตคอม|comset|pc-?set/i;
  const SPEC_LABEL_KEYS = ['CPU', 'VGA', 'MB', 'MAINBOARD', 'RAM', 'SSD', 'M.2', 'PSU', 'CASE'];
  const DISCOUNT_LABEL_RE = /ส่วนลด|คูปอง|ผ่อน|ลดเพิ่ม|ประหยัด|\/เดือน/i;

  function isStrikethrough(el) {
    if (!el) return false;
    if (el.closest('del, s, strike')) return true;
    let node = el;
    for (let i = 0; i < 4 && node && node !== document.body; i++) {
      const style = getComputedStyle(node);
      const td = style.textDecorationLine || style.textDecoration || '';
      if (td.includes('line-through')) return true;
      node = node.parentElement;
    }
    return false;
  }

  function pickPrimaryPrice(priceEls, parseMoneyFn) {
    if (!priceEls || !priceEls.length) return 0;
    const nonDiscount = priceEls.filter(el => {
      const parentText = el.parentElement ? normalize(el.parentElement.textContent) : '';
      return !(parentText.length <= 60 && DISCOUNT_LABEL_RE.test(parentText));
    });
    const pool = nonDiscount.length ? nonDiscount : priceEls;
    const ranked = pool
      .map((el, idx) => {
        const style = getComputedStyle(el);
        const fontSize = parseFloat(style.fontSize) || 0;
        const fontWeight = parseInt(style.fontWeight, 10) || 400;
        const value = parseMoneyFn(el.textContent);
        return { value, fontSize, fontWeight, idx };
      })
      .filter(item => item.value > 0)
      .sort((a, b) => (b.fontSize !== a.fontSize ? b.fontSize - a.fontSize : (b.fontWeight !== a.fontWeight ? b.fontWeight - a.fontWeight : a.idx - b.idx)));
    return ranked.length ? ranked[0].value : 0;
  }

  function hasPcSetContext(title, contextText, decodedSlug) {
    const combined = `${title || ''} ${contextText || ''} ${decodedSlug || ''}`;
    if (PC_SET_KEYWORD_RE.test(combined)) return true;
    let specMatches = 0;
    for (const key of SPEC_LABEL_KEYS) {
      const escaped = key.replace('.', '\\.');
      if (new RegExp(`\\b${escaped}\\s*[:/]`, 'i').test(combined)) {
        specMatches += 1;
        if (specMatches >= 2) return true;
      }
    }
    return false;
  }

  function detectPcSetPromoCode(title, hrefOrPath = '', contextText = '') {
    let decodedSlug = '';
    const slugMatch = String(hrefOrPath || '').match(/\/product\/\d+\/([^/?#]+)/);
    if (slugMatch) {
      try {
        decodedSlug = decodeURIComponent(slugMatch[1]);
      } catch (_) {}
    }

    const cleanTitle = normalize(title);
    if (STANDALONE_PREFIX_RE.test(cleanTitle) || STANDALONE_PREFIX_RE.test(decodedSlug)) {
      return '';
    }

    const isPcSet = hasPcSetContext(title, contextText, decodedSlug);

    const titleMatch = cleanTitle.match(PROMO_CODE_RE);
    if (titleMatch) {
      const candidate = titleMatch[1];
      if (!/^SKU-/i.test(candidate) && (MONTH_PROMO_RE.test(candidate) || isPcSet)) {
        return candidate;
      }
    }

    if (decodedSlug) {
      const upperSlug = decodedSlug.toUpperCase();
      const promoSlug = upperSlug.match(SLUG_PROMO_RE);
      if (promoSlug) {
        const candidate = promoSlug[1];
        if (!/^SKU-/i.test(candidate) && (MONTH_PROMO_RE.test(candidate) || isPcSet)) {
          return candidate;
        }
      }
    }

    return '';
  }

  return { isStrikethrough, pickPrimaryPrice, detectPcSetPromoCode };
})();

// ===== iHAVECPU Product Page -> Admeta Platform Calculator (PC SET & Normal) =====
(() => {
  'use strict';
  if (!location.hostname.endsWith('ihavecpu.com')) return;

  const WRAP_ID = 'ihc-product-send-admeta-wrap';
  const BTN_ID = 'ihc-product-send-admeta-btn';
  const STORAGE_KEY_SPEC_JOB = 'admetaAutoSpecJob';
  const ADMETA_CALC_URL = 'https://admeta.me/admin/platform/calculator';

  const normalize = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();

  function isVisible(el) {
    if (!el) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  }

  function parseMoney(value) {
    const m = String(value || '').replace(/[^\d.]/g, '');
    const n = Number(m);
    return Number.isFinite(n) ? n : 0;
  }

  function readJsonLdProduct() {
    const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
    for (const s of scripts) {
      try {
        const data = JSON.parse(s.textContent || '');
        if (data && data['@type'] === 'Product') return data;
      } catch (_) {}
    }
    return null;
  }

  function getProductTitle() {
    const h1 = Array.from(document.querySelectorAll('h1')).find(isVisible);
    if (h1 && normalize(h1.textContent).length > 3) {
      return normalize(h1.textContent);
    }

    // หาหัวข้อสินค้าที่อยู่ใกล้ SKU-...
    const skuEl = Array.from(document.querySelectorAll('div, span, p'))
      .find(el => isVisible(el) && el.children.length === 0 && /^SKU-\d+/i.test(normalize(el.textContent)));
    if (skuEl && skuEl.parentElement) {
      const prev = skuEl.previousElementSibling;
      if (prev && normalize(prev.textContent).length > 5) {
        return normalize(prev.textContent);
      }
    }

    const ld = readJsonLdProduct();
    if (ld && ld.name) return normalize(ld.name);

    return normalize(document.title).replace(/\s*\|\s*iHAVECPU.*$/i, '').trim();
  }

  function getProductPrice(anchorContainer) {
    // 1) หาราคาขายจริง (ไม่ใช่ราคาขีดฆ่า/ส่วนลด) ในคอลัมน์ด้านขวาใกล้ปุ่มสั่งซื้อ
    let scope = anchorContainer?.parentElement;
    for (let i = 0; i < 4 && scope && scope !== document.body; i++) {
      const priceEls = Array.from(scope.querySelectorAll('div, span, p, h1, h2, h3'))
        .filter(el => isVisible(el) && el.children.length === 0)
        .filter(el => {
          const text = normalize(el.textContent);
          if (!/^฿\s*[\d,]+(?:\.\d{1,2})?$/.test(text)) return false;
          if (IHC_SHARED.isStrikethrough(el)) return false;
          return true;
        });
      if (priceEls.length > 0) {
        const p = IHC_SHARED.pickPrimaryPrice(priceEls, parseMoney);
        if (p > 0) return p;
      }
      scope = scope.parentElement;
    }

    // 2) สำรองจาก JSON-LD
    const ld = readJsonLdProduct();
    if (ld && ld.offers) {
      const offer = Array.isArray(ld.offers) ? ld.offers[0] : ld.offers;
      const p = parseMoney(offer?.price);
      if (p > 0) return p;
    }

    return 0;
  }

  function getSelectedQuantity(anchorRow) {
    let minusBtn = null;
    let scope = anchorRow?.parentElement;
    for (let i = 0; i < 4 && scope && scope !== document.body; i++) {
      minusBtn = Array.from(scope.querySelectorAll('button[name="minus"]')).find(isVisible) || null;
      if (minusBtn) break;
      scope = scope.parentElement;
    }
    if (!minusBtn) {
      minusBtn = Array.from(document.querySelectorAll('button[name="minus"]')).find(isVisible) || null;
    }
    if (minusBtn && minusBtn.nextElementSibling) {
      const sib = minusBtn.nextElementSibling;
      const inputEl = sib.tagName === 'INPUT' ? sib : sib.querySelector('input');
      const rawVal = inputEl ? inputEl.value : ('value' in sib ? sib.value : sib.textContent);
      const q = Number(normalize(rawVal).replace(/[^\d]/g, ''));
      if (Number.isFinite(q) && q > 0) return q;
    }
    return 1;
  }

  function findBuyButtonsRow() {
    const buyBtn = Array.from(document.querySelectorAll('button[name="buyNow"]')).find(isVisible) ||
      Array.from(document.querySelectorAll('button')).find(b => isVisible(b) && (
        normalize(b.textContent) === 'ซื้อเลย' ||
        normalize(b.textContent).includes('เพิ่มในตะกร้า')
      ));
    if (!buyBtn || !isVisible(buyBtn)) return null;

    let node = buyBtn.parentElement;
    let bestRow = buyBtn.parentElement;
    for (let i = 0; i < 5 && node && node !== document.body; i++) {
      const text = normalize(node.textContent);
      if (text.includes('เพิ่มในตะกร้า') && text.includes('ซื้อเลย')) {
        bestRow = node;
        // ถ้า parent มีลูกแค่ตัวเดียว (wrapper div ของแถวปุ่ม) ให้ขยับขึ้น 1 ชั้น
        if (node.parentElement && node.parentElement.children.length === 1) {
          bestRow = node.parentElement;
        }
        break;
      }
      node = node.parentElement;
    }
    return bestRow;
  }

  function handleSendProductToAdmeta(btn) {
    const title = getProductTitle();
    if (!title) {
      alert('ไม่พบชื่อสินค้าในหน้านี้ กรุณารอหน้าเว็บโหลดเสร็จแล้วลองใหม่ครับ');
      return;
    }

    const currentAnchorRow = findBuyButtonsRow();
    const unitPrice = getProductPrice(currentAnchorRow);
    const qty = getSelectedQuantity(currentAnchorRow);
    const pageContext = [
      document.title || '',
      document.querySelector('nav[aria-label*="breadcrumb"], .breadcrumb')?.textContent || '',
      document.querySelector('.table-wrapper table')?.textContent?.slice(0, 600) || ''
    ].join(' ');
    const promoCode = IHC_SHARED.detectPcSetPromoCode(title, location.pathname, pageContext);

    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const specJob = promoCode
      ? {
          jobId,
          promoCode,
          qty,
          upgrades: [],
          addons: [],
          expectedTotal: unitPrice > 0 ? unitPrice * qty : 0,
          createdAt: Date.now()
        }
      : {
          jobId,
          promoCode: '',
          upgrades: [],
          addons: [{ name: title, price: unitPrice > 0 ? unitPrice * qty : 0, qty }],
          expectedTotal: unitPrice > 0 ? unitPrice * qty : 0,
          createdAt: Date.now()
        };

    const originalLabel = btn.dataset.defaultLabel || 'คำนวณราคาแพลตฟอร์ม (Admeta)';
    btn.dataset.defaultLabel = originalLabel;
    btn.textContent = promoCode
      ? `กำลังเปิด Admeta (คอมเซ็ต ${promoCode})...`
      : 'กำลังเปิด Admeta (สินค้าแยกชิ้น)...';
    btn.style.opacity = '0.85';
    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      btn.textContent = originalLabel;
      btn.style.opacity = '1';
    }, 2200);

    const targetUrl = `${ADMETA_CALC_URL}#autoSpec=${encodeURIComponent(jobId)}`;
    try {
      if (chrome.storage?.local?.set) {
        chrome.storage.local.set({ [STORAGE_KEY_SPEC_JOB]: specJob }, () => {
          window.open(targetUrl, '_blank');
        });
      } else {
        window.open(targetUrl, '_blank');
      }
    } catch (err) {
      alert('ไม่สามารถส่งข้อมูลไป Admeta ได้ กรุณารีโหลดหน้าเว็บแล้วลองใหม่: ' + err);
      return;
    }
  }

  function ensureProductAdmetaButton() {
    const isProductPage = location.pathname.startsWith('/product/');
    const existingWrap = document.getElementById(WRAP_ID);

    if (!isProductPage) {
      if (existingWrap) existingWrap.remove();
      return;
    }

    const anchorRow = findBuyButtonsRow();
    if (!anchorRow || !anchorRow.parentElement) return;

    if (existingWrap) {
      if (existingWrap.previousElementSibling !== anchorRow) {
        anchorRow.insertAdjacentElement('afterend', existingWrap);
      }
      return;
    }

    const wrap = document.createElement('div');
    wrap.id = WRAP_ID;
    wrap.style.cssText = 'margin-top: 12px; width: 100%;';

    const btn = document.createElement('button');
    btn.id = BTN_ID;
    btn.type = 'button';
    btn.textContent = 'คำนวณราคาแพลตฟอร์ม (Admeta)';
    btn.dataset.defaultLabel = 'คำนวณราคาแพลตฟอร์ม (Admeta)';
    btn.title = 'เปิด Admeta คำนวณราคาแพลตฟอร์มอัตโนมัติ (แยกคอมเซ็ต / สินค้าปกติให้อัตโนมัติ)';
    btn.style.cssText = `
      display: block;
      width: 100%;
      padding: 12px 16px;
      background-color: #132238;
      color: #ffffff;
      border: none;
      border-radius: 6px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      text-align: center;
      box-shadow: 0 2px 8px rgba(19, 34, 56, 0.18);
      transition: background-color 0.2s, opacity 0.2s;
    `;
    btn.addEventListener('mouseenter', () => { btn.style.backgroundColor = '#ee4d2d'; });
    btn.addEventListener('mouseleave', () => { btn.style.backgroundColor = '#132238'; });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      handleSendProductToAdmeta(btn);
    });

    wrap.appendChild(btn);
    anchorRow.insertAdjacentElement('afterend', wrap);
  }

  let prodBtnTimer = null;
  const scheduleEnsureProductAdmetaButton = () => {
    clearTimeout(prodBtnTimer);
    prodBtnTimer = setTimeout(ensureProductAdmetaButton, 200);
  };
  const observer = new MutationObserver(scheduleEnsureProductAdmetaButton);
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
    ensureProductAdmetaButton();
  }
})();

// ===== iHAVECPU Product Cards -> Quick "คำนวณ" Button =====
(() => {
  'use strict';
  if (!location.hostname.endsWith('ihavecpu.com')) return;

  const BTN_CLASS = 'ihc-card-calc-btn';
  const STORAGE_KEY_SPEC_JOB = 'admetaAutoSpecJob';
  const ADMETA_CALC_URL = 'https://admeta.me/admin/platform/calculator';

  const normalize = (s) => String(s || '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim();

  function isVisible(el) {
    if (!el) return false;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  }

  function parseMoney(value) {
    const m = String(value || '').replace(/[^\d.]/g, '');
    const n = Number(m);
    return Number.isFinite(n) ? n : 0;
  }

  function findCardContainer(linkEl) {
    const href = linkEl.getAttribute('href') || '';
    const idMatch = href.match(/\/product\/(\d+)/);
    if (!idMatch) return null;
    const productId = idMatch[1];

    let node = linkEl;
    let best = linkEl;
    for (let i = 0; i < 6 && node && node !== document.body; i++) {
      const productLinks = Array.from(node.querySelectorAll('a[href*="/product/"]'));
      const distinctIds = new Set();
      for (const a of productLinks) {
        const m = (a.getAttribute('href') || '').match(/\/product\/(\d+)/);
        if (m) distinctIds.add(m[1]);
      }
      if (distinctIds.size > 1) break;

      const rect = node.getBoundingClientRect();
      if (rect.width > 700 || rect.height > 560) break;
      best = node;

      const style = getComputedStyle(node);
      const hasCardLook = (style.boxShadow && style.boxShadow !== 'none') ||
        (parseFloat(style.borderRadius || '0') >= 8 && style.backgroundColor && style.backgroundColor !== 'rgba(0, 0, 0, 0)');
      if (hasCardLook && rect.height >= 120 && rect.width >= 160) {
        return node;
      }
      node = node.parentElement;
    }
    return best;
  }

  function extractCardPrice(card) {
    const priceEls = Array.from(card.querySelectorAll('div, span, p, h1, h2, h3, h4'))
      .filter(el => isVisible(el) && el.children.length === 0)
      .filter(el => {
        const text = normalize(el.textContent);
        if (!/^฿\s*[\d,]+(?:\.\d{1,2})?$/.test(text)) return false;
        if (IHC_SHARED.isStrikethrough(el)) return false;
        return true;
      });
    return IHC_SHARED.pickPrimaryPrice(priceEls, parseMoney);
  }

  function extractCardTitle(card, linkEl) {
    // 1) ลองดึงจาก title attribute ของหัวข้อ/ลิงก์สินค้า (ข้ามปุ่ม/ไอคอน/tooltip)
    const titledEl = Array.from(card.querySelectorAll('[title]')).find(el => {
      if (el.closest(`.${BTN_CLASS}, button, [role="button"], svg`)) return false;
      const t = normalize(el.getAttribute('title'));
      return t.length >= 8 && !/^฿/.test(t) && !/ถูกใจ|รายการโปรด|จัดส่ง|เปรียบเทียบ|ตะกร้า|wishlist|compare|cart/i.test(t);
    });
    if (titledEl) {
      return normalize(titledEl.getAttribute('title'));
    }

    // 2) ดึงจากข้อความหัวข้อหลักใน card (ตัวหนา ไม่ใช่ราคา/ส่วนลด/คำอธิบายย่อย)
    const candidates = Array.from(card.querySelectorAll('h1, h2, h3, h4, h5, a, div, span, p'))
      .filter(el => isVisible(el) && el.children.length === 0 && !el.closest(`.${BTN_CLASS}, button, [role="button"], svg`));

    let bestText = '';
    let bestScore = -1;

    for (const el of candidates) {
      const text = normalize(el.textContent);
      if (text.length < 8 || text.length > 220) continue;
      if (/^฿|^-\d+%|^\d+%|^จัดส่ง|^มีสินค้า|^สินค้าหมด|^CPU:\s/i.test(text)) continue;

      if (IHC_SHARED.isStrikethrough(el)) continue;
      const style = getComputedStyle(el);
      const weight = parseInt(style.fontWeight, 10) || 400;
      const isHeading = /^H[1-5]$/.test(el.tagName);

      let score = 0;
      if (isHeading) score += 30;
      if (weight >= 600) score += 20;
      if (/[A-Z0-9]{3,}/.test(text)) score += 10;
      score += Math.min(text.length, 80) / 10;

      if (score > bestScore) {
        bestScore = score;
        bestText = text;
      }
    }

    if (bestText) {
      return bestText.replace(/\.{2,}$/, '').trim();
    }

    // 3) สำรองจาก img alt ที่ไม่ใช่คำว่า banner/logo/badge
    const imgs = Array.from(card.querySelectorAll('img[alt]'));
    for (const img of imgs) {
      const alt = normalize(img.getAttribute('alt'));
      if (alt.length >= 10 && !/^(?:banner|image|logo|badge|promo|icon)/i.test(alt)) {
        return alt;
      }
    }

    // 4) สำรองจาก URL slug
    const href = linkEl?.getAttribute('href') || '';
    const slugMatch = href.match(/\/product\/\d+\/([^/?#]+)/);
    if (slugMatch) {
      try {
        return decodeURIComponent(slugMatch[1]).replace(/-/g, ' ').trim();
      } catch (_) {}
    }
    return '';
  }

  function detectPromoCodeFromCard(title, linkEl, card) {
    const href = linkEl?.getAttribute('href') || '';
    const cardText = card ? normalize(card.textContent) : '';
    return IHC_SHARED.detectPcSetPromoCode(title, href, cardText);
  }

  function handleQuickCardCalc(btn, card, fallbackLinkEl) {
    const currentLinkEl = card.querySelector('a[href*="/product/"]') || fallbackLinkEl;
    const title = extractCardTitle(card, currentLinkEl);
    if (!title) {
      alert('ไม่พบชื่อสินค้าในการ์ดนี้ครับ');
      return;
    }

    const price = extractCardPrice(card);
    const promoCode = detectPromoCodeFromCard(title, currentLinkEl, card);
    const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const specJob = promoCode
      ? {
          jobId,
          promoCode,
          qty: 1,
          upgrades: [],
          addons: [],
          expectedTotal: price,
          createdAt: Date.now()
        }
      : {
          jobId,
          promoCode: '',
          upgrades: [],
          addons: [{ name: title, price, qty: 1 }],
          expectedTotal: price,
          createdAt: Date.now()
        };

    const originalLabel = btn.dataset.defaultLabel || 'คำนวณ';
    btn.dataset.defaultLabel = originalLabel;
    btn.textContent = 'กำลังเปิด...';
    btn.style.backgroundColor = '#16803c';
    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      btn.textContent = originalLabel;
      btn.style.backgroundColor = '#132238';
    }, 1500);

    const targetUrl = `${ADMETA_CALC_URL}#autoSpec=${encodeURIComponent(jobId)}`;
    try {
      if (chrome.storage?.local?.set) {
        chrome.storage.local.set({ [STORAGE_KEY_SPEC_JOB]: specJob }, () => {
          window.open(targetUrl, '_blank');
        });
      } else {
        window.open(targetUrl, '_blank');
      }
    } catch (err) {
      alert('ไม่สามารถส่งข้อมูลไป Admeta ได้: ' + err);
      return;
    }
  }

  function injectCardCalcButtons() {
    if (!ONE_CLICK_SETTINGS.get().showCardCalcButton || location.pathname === '/diy' || location.pathname.startsWith('/diy/')) {
      document.querySelectorAll(`.${BTN_CLASS}`).forEach(el => el.remove());
      return;
    }

    const links = Array.from(document.querySelectorAll('a[href*="/product/"]'));
    const processedCards = new Set();

    for (const link of links) {
      const href = link.getAttribute('href') || '';
      if (!/\/product\/\d+\//.test(href)) continue;
      if (!isVisible(link)) continue;

      const card = findCardContainer(link);
      if (!card || processedCards.has(card)) continue;
      processedCards.add(card);

      if (card.querySelector(`.${BTN_CLASS}`)) continue;

      const rect = card.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 110 || rect.height > 560) continue;

      // ต้องมีราคา ฿ อยู่ในการ์ด (ป้องกันไปติดบนแบนเนอร์หรือเมนู)
      if (!card.textContent.includes('฿')) continue;

      const pos = getComputedStyle(card).position;
      if (pos === 'static') {
        card.style.position = 'relative';
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = BTN_CLASS;
      btn.textContent = 'คำนวณ';
      btn.dataset.defaultLabel = 'คำนวณ';
      btn.title = 'ส่งสินค้านี้ไปคำนวณราคาแพลตฟอร์มใน Admeta';
      btn.style.cssText = `
        position: absolute;
        right: 10px;
        bottom: 10px;
        z-index: 20;
        padding: 4px 10px;
        background-color: #132238;
        color: #ffffff;
        border: none;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 600;
        line-height: 1.3;
        cursor: pointer;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
        transition: background-color 0.2s, transform 0.15s;
      `;

      btn.addEventListener('mouseenter', () => {
        if (btn.style.backgroundColor !== 'rgb(22, 128, 60)') btn.style.backgroundColor = '#ee4d2d';
      });
      btn.addEventListener('mouseleave', () => {
        if (btn.style.backgroundColor !== 'rgb(22, 128, 60)') btn.style.backgroundColor = '#132238';
      });
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        handleQuickCardCalc(btn, card, link);
      });

      card.appendChild(btn);
    }
  }

  let debounceTimer = null;
  const scheduleInject = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(injectCardCalcButtons, 250);
  };

  const observer = new MutationObserver(scheduleInject);
  ONE_CLICK_SETTINGS.onChange(scheduleInject);
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
    scheduleInject();
  }
})();
