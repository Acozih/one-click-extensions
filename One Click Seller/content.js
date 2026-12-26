(() => {
  'use strict';

  const PROCESSED_ATTR = 'data-tts-enhanced';
  const CARD_PROCESSED_ATTR = 'data-tts-card';
  // รองรับทั้ง ฿329.00, 1 รายการ · ฿30,910.99, THB 329, 21,300.00 THB, ราคารวม: 21,300.00 THB, 329 บาท
  const PRICE_CONTAINS_REGEX =
    /(?:(?:[฿$€£¥]\s*|\bTHB\s+)\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?(?:\s+THB\b|\s*(?:บาท|฿)))/i;

  const DEFAULT_SEARCH_URL = 'https://ihavecpu.com/product/search/{query}';
  const OLD_PLACEHOLDER_URL = 'https://ihavecpu.com/search?q={query}';
  const CASE_PICKER_URL = 'https://sites.google.com/view/ihc-case-setpc';
  const CASE_ZONES = ['ZONE D', 'ZONE C', 'ZONE A', 'ZONE B'];
  let lastSelectedCaseZone = 'ZONE B';
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get(['lastSelectedCaseZone'], (items) => {
      if (!chrome.runtime?.lastError && items?.lastSelectedCaseZone && CASE_ZONES.includes(items.lastSelectedCaseZone)) {
        lastSelectedCaseZone = items.lastSelectedCaseZone;
      }
    });
  }
  const CASE_COPY_TEXT_BY_ZONE = {
    'ZONE D':
      'ลิงค์เคส >> sites.google.com/view/ihc-case-setpc\n\nZONE เคส D เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE C':
      'ลิงค์เคส >> sites.google.com/view/ihc-case-setpc\n\nZONE เคส D + C เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE A':
      'ลิงค์เคส >> sites.google.com/view/ihc-case-setpc\n\nZONE เคส D + C + A เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม',
    'ZONE B':
      'ลิงค์เคส >> sites.google.com/view/ihc-case-setpc\n\nZONE เคส D + C + A + B เปลี่ยนฟรีครับ\nถ้ากดลิ้งค์ไม่ได้ ให้ลูกค้าคัดลอกวางบนเบราเซอร์แทนครับผม'
  };

  const DEFAULT_SETTINGS = {
    searchUrl: DEFAULT_SEARCH_URL,
    showSearchBtn: true,
    stripBrandPrefix: true,
    hoverOnlyBar: true
  };

  const settings = { ...DEFAULT_SETTINGS };

  function syncHoverRevealMode() {
    if (document.documentElement) {
      document.documentElement.classList.toggle('tts-hover-reveal-enabled', Boolean(settings.hoverOnlyBar));
    }
  }
  syncHoverRevealMode();

  const enhancedRecords = new Set();
  const copyResetTimers = new WeakMap();
  const cardsWithClickGuard = new WeakSet();

  if (typeof chrome !== 'undefined' && chrome.storage?.sync) {
    chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
      if (chrome.runtime?.lastError || !items) return;
      if (items.searchUrl === OLD_PLACEHOLDER_URL) {
        items.searchUrl = DEFAULT_SEARCH_URL;
        chrome.storage.sync.set({ searchUrl: DEFAULT_SEARCH_URL });
      }
      Object.assign(settings, items);
      syncHoverRevealMode();
      refreshEnhancedRecords();
    });
    chrome.storage.onChanged?.addListener((changes, area) => {
      if (area !== 'sync') return;
      for (const [key, change] of Object.entries(changes)) {
        if (key in DEFAULT_SETTINGS) {
          settings[key] = change.newValue !== undefined ? change.newValue : DEFAULT_SETTINGS[key];
        }
      }
      syncHoverRevealMode();
      refreshEnhancedRecords();
    });
  }

  // ตัดส่วนหน้าจนถึงคำว่า iHAVECPU ออก (ถ้าเปิดตั้งค่าไว้) เพื่อคัดลอกเฉพาะชื่อสินค้าด้านหลัง
  function cleanProductTitle(title) {
    const trimmed = (title || '').trim();
    if (!settings.stripBrandPrefix) return trimmed;
    const match = trimmed.match(/^([\s\S]{0,40}?)ihavecpu(?:\s*[\]|】\)\-:\/|]+)?\s*([\s\S]+)$/i);
    if (match) {
      const before = match[1];
      const after = match[2].trim();
      const isWarrantySuffix = /ประกัน\s*$/i.test(before);
      const isUnclosedParenSuffix =
        before.includes('(') && !before.includes(')') && after.includes(')') && after.length < before.length;
      if (after.length >= 5 && !isWarrantySuffix && !isUnclosedParenSuffix) {
        return after;
      }
    }
    return trimmed;
  }

  function openSearchTab(query) {
    let template = (settings.searchUrl || DEFAULT_SEARCH_URL).trim();
    if (!/^https?:\/\//i.test(template)) {
      template = DEFAULT_SEARCH_URL;
    }
    const encoded = encodeURIComponent(query);
    const url = template.includes('{query}') ? template.replace(/\{query\}/g, encoded) : `${template}${encoded}`;
    window.open(url, '_blank', 'noopener');
  }

  function openAdmetaTab(comsetCode) {
    const url = `https://admeta.me/admin/spec-builder-v2#tts_code=${encodeURIComponent(comsetCode)}`;
    window.open(url, '_blank', 'noopener');
  }

  function openAdmetaInventoryTab(query) {
    const url = `https://admeta.me/admin/inventory#tts_inv=${encodeURIComponent(query)}`;
    window.open(url, '_blank', 'noopener');
  }

  const MONTH_PROMO_REGEX =
    /(?<![A-Za-z0-9-])((?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2}[A-Z0-9]*-[A-Z0-9]+(?:-[A-Z0-9]+)*)(?![A-Za-z0-9-])/i;
  const GENERIC_PROMO_REGEX =
    /(?<![A-Za-z0-9-])([A-Z]{2,6}\d{2}[A-Z0-9]*-[A-Z0-9]+(?:-[A-Z0-9]+)*)(?![A-Za-z0-9-])/g;
  const PLATFORM_PROMO_REGEX = /(?<![A-Za-z0-9-])((?:SHOPEE|LAZADA)-\d+[A-Z0-9-]*)(?![A-Za-z0-9-])/i;
  const HARDWARE_PREFIX_REGEX =
    /^(?:RTX|GTX|RX|DDR|USB|PCI|PCIE|WIN|WIFI|CAT|ATX|SFX|IPS|OLED|HDMI|SATA|NVME|GEN)\d/i;

  // ดึงรหัสโปรคอมเซ็ตสำหรับเปิดใน Admeta (รองรับโปรเดือนปี เช่น DEC26-... รวมถึง SHOPEE-... และ LAZADA-...)
  function extractComsetAdmetaCode(title) {
    const monthMatch = title.match(MONTH_PROMO_REGEX);
    if (monthMatch) return monthMatch[1];

    const platformMatch = title.match(PLATFORM_PROMO_REGEX);
    if (platformMatch) return platformMatch[1];

    const isComset = /คอมประกอบ|comset/i.test(title);
    if (!isComset) return null;

    GENERIC_PROMO_REGEX.lastIndex = 0;
    let m;
    while ((m = GENERIC_PROMO_REGEX.exec(title)) !== null) {
      const code = m[1];
      if (HARDWARE_PREFIX_REGEX.test(code)) continue;
      return code;
    }
    return null;
  }

  const PAREN_SPEC_REGEX =
    /^(?:80\s*\+|comset|vga|psu|cpu|ram|ssd|hdd|mb|mainboard|mouse|keyboard|monitor|\d+\s*(?:y|yr|yrs|year|years|m|month|months|gb|tb|mb|hz|mhz|ghz|w|mm|inch|in)(?:\s+warranty)?|wi-?fi\s*\d\w*|pci-?e\s*\d\w*|ddr\d[- ]?\d+\w*|usb[- ]?\d[\d.]*\w*|gen\s*\d+|type-?c|m-?atx|2-?in-?1|100-240v|\d+c\/\d+t)$/i;
  const HYPHENLESS_SPEC_REGEX = /^(?:\d+(?:gb|tb|mb|hz|mhz|ghz|w|mm|inch|y)|ddr\d\w*|rtx\d+\w*|gtx\d+\w*|rx\d+\w*|usb\d+\w*|gen\d+\w*|wifi\d+\w*)$/i;
  const INLINE_SPEC_REGEX =
    /^(?:80\+|ddr\d-\d+|wi-?fi\d\w*|pci-?e\d\w*|usb\d[\d.-]*|gen\d-x\d|\d+-(?:year|yr|inch|in|pin|way|pack)|2-in-1|100-240v)$/i;

  // ดึงรหัสโปรคอม / Part Number ในวงเล็บ / รหัสรุ่นสินค้า
  function extractProductCode(title) {
    // 1. รหัสโปรคอม เช่น DEC26-RDTP-019, DEC26AMD-D5-046, NOV26-SNOW-018, SHOPEE-012, LAZADA-001
    const monthMatch = title.match(MONTH_PROMO_REGEX);
    if (monthMatch) return monthMatch[1];

    const platformMatch = title.match(PLATFORM_PROMO_REGEX);
    if (platformMatch) return platformMatch[1];

    if (/คอมประกอบ|comset/i.test(title)) {
      GENERIC_PROMO_REGEX.lastIndex = 0;
      let m;
      while ((m = GENERIC_PROMO_REGEX.exec(title)) !== null) {
        if (!HARDWARE_PREFIX_REGEX.test(m[1])) return m[1];
      }
    }

    // 2. รหัสอะไหล่ (Part Number / SKU) ในวงเล็บ เช่น (GV-N5070GAMING OC-12GD), (CP-9020294-NA), (DUAL-RTX3050-O6G), (BX8071514700K)
    const parenRegex = /\(([^()]{5,45})\)/g;
    let parenMatch;
    while ((parenMatch = parenRegex.exec(title)) !== null) {
      const inner = parenMatch[1].trim();
      if (/[\u0E00-\u0E7F]/.test(inner)) continue; // ข้ามข้อความภาษาไทยในวงเล็บ
      const hasLetter = /[A-Za-z]/.test(inner);
      const hasDigit = /\d/.test(inner);
      if (!hasLetter || !hasDigit) continue;
      if (PAREN_SPEC_REGEX.test(inner) || /\bwarranty\b/i.test(inner)) continue;

      const hasCodeSep = /[-_+]/.test(inner);
      const isContiguousSku = !/\s/.test(inner) && inner.length >= 7 && /^[A-Za-z0-9.]+$/.test(inner);
      if (hasCodeSep) {
        if (!/^80\s*\+/i.test(inner)) return inner;
      } else if (isContiguousSku && !HYPHENLESS_SPEC_REGEX.test(inner)) {
        return inner;
      }
    }

    // 3. รหัสรุ่นที่มีขีดหรือบวกและมีทั้งตัวอักษรและตัวเลข เช่น MO603M+G1, 27G523B-B
    // ข้ามรหัส Parent SKU แบบต่อกันหลายชิ้น (เช่น SKU-260950443-260950448-260950444...)
    const skuMatches = title.match(/(?<![A-Za-z0-9-+])[A-Z0-9]{2,}[-+][A-Z0-9-+]{1,}(?![A-Za-z0-9-+])/g);
    if (skuMatches) {
      const filtered = skuMatches.find(
        (m) =>
          m.length >= 5 &&
          m.length <= 32 &&
          !/^SKU[-_]\d+(?:[-_]\d+)+$/i.test(m) &&
          /[A-Z]/.test(m) &&
          /\d/.test(m) &&
          !INLINE_SPEC_REGEX.test(m)
      );
      if (filtered) return filtered;
    }

    return null;
  }

  async function copyText(text, btn) {
    let copied = false;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
    } catch {
      if (document.body) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.setAttribute('data-tts-temp', '1');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.left = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        try {
          ta.select();
          copied = Boolean(document.execCommand('copy'));
        } catch {
          copied = false;
        } finally {
          ta.remove();
        }
      }
    }

    if (!copied) return;

    if (!btn.dataset.ttsOrigLabel) {
      btn.dataset.ttsOrigLabel = btn.textContent;
    }
    const prevTimer = copyResetTimers.get(btn);
    if (prevTimer) clearTimeout(prevTimer);

    btn.textContent = 'คัดลอกแล้ว ✓';
    btn.classList.add('tts-copied');
    const parentBar = btn.closest('.tts-copy-bar');
    if (parentBar) parentBar.classList.add('tts-bar-pinned');
    const tid = setTimeout(() => {
      if (btn.dataset.ttsOrigLabel) {
        btn.textContent = btn.dataset.ttsOrigLabel;
      }
      btn.classList.remove('tts-copied');
      if (parentBar) parentBar.classList.remove('tts-bar-pinned');
      copyResetTimers.delete(btn);
    }, 1200);
    copyResetTimers.set(btn, tid);
  }

  function isInsideTooltip(el) {
    if (el.closest('.tts-floating-popup')) return true;
    const tip = el.closest('[role="tooltip"], [class*="tooltip" i], [class*="popover" i]');
    if (!tip) return false;
    // ข้ามเฉพาะกล่อง tooltip/popover ที่ลอยจริง (position: fixed/absolute) และไม่ได้ครอบการ์ดสินค้าที่มีรูป
    const cls = typeof tip.className === 'string' ? tip.className : '';
    if (/trigger|wrapper|target|anchor/i.test(cls)) return false;
    if (tip.querySelector('img')) return false;
    const st = window.getComputedStyle(tip);
    return st.position === 'fixed' || st.position === 'absolute';
  }

  function isShopeeOrderListPage() {
    return (
      window.location.hostname.includes('shopee') &&
      /\/portal\/sale\/order/i.test(window.location.pathname || '')
    );
  }

  // โหมดปุ่มลอยไม่ขยายความสูง ใช้เฉพาะ Shopee Webchat ที่ล็อกความสูงข้อความแบบ Virtualized (ไม่ใช้กับหน้าคำสั่งซื้อ)
  function isCompactOverlayMode() {
    return window.location.hostname.includes('shopee') && !isShopeeOrderListPage();
  }

  // ตรวจจับแถวปุ่ม "รายละเอียด / แนะนำ / ส่ง" (หรือ Details / Recommend / Send) ในแถบสินค้าฝั่งขวาของ Shopee
  function findShopeeProductActionRow(card) {
    if (!window.location.hostname.includes('shopee')) return null;
    let p = card.parentElement;
    for (let d = 0; d < 4 && p && p !== document.body; d++) {
      const prect = p.getBoundingClientRect();
      // การ์ด 1 รายการในแถบขวาของ Shopee กว้างไม่เกิน ~520px และสูงไม่เกิน ~280px (กันหลุดไปจับทั้งหน้าเว็บ)
      if (prect.width > 520 || prect.height > 280) break;

      const txt = p.textContent || '';
      const hasThaiRow = txt.includes('รายละเอียด') && txt.includes('แนะนำ') && txt.includes('ส่ง');
      const hasEnRow = txt.includes('Details') && txt.includes('Recommend') && txt.includes('Send');
      if (hasThaiRow || hasEnRow) {
        // หากล่องแถวปุ่มด้านล่างที่เล็กที่สุดที่มีทั้ง รายละเอียด และ ส่ง
        const children = p.querySelectorAll('div');
        let bestRow = null;
        for (const div of children) {
          if (div === card || div.contains(card) || card.contains(div)) continue;
          const dt = (div.textContent || '').trim();
          const matchThai = dt.length < 40 && dt.includes('รายละเอียด') && dt.includes('ส่ง');
          const matchEn = dt.length < 40 && dt.includes('Details') && dt.includes('Send');
          if (matchThai || matchEn) {
            bestRow = div;
          }
        }
        if (bestRow) {
          // ขยับขึ้นไปจนพ้นแถว flex แนวนอน เพื่อวางปุ่มเป็นแถวใหม่ด้านบน ไม่บีบปุ่ม รายละเอียด/แนะนำ/ส่ง
          let anchor = bestRow;
          while (anchor.parentElement && anchor.parentElement !== p) {
            const pst = window.getComputedStyle(anchor.parentElement);
            const isRow =
              (pst.display === 'flex' || pst.display === 'inline-flex') &&
              (pst.flexDirection === 'row' || pst.flexDirection === 'row-reverse');
            if (isRow && !anchor.parentElement.contains(card)) {
              anchor = anchor.parentElement;
            } else {
              break;
            }
          }
          return anchor;
        }
      }
      p = p.parentElement;
    }
    return null;
  }

  // ตรวจจับแถวสินค้าในแถบ "คำสั่งซื้อ" ฝั่งขวาของ Shopee (ไม่ให้ปุ่มลอยทับรูป/ชื่อสินค้า)
  function findShopeeOrderItemRow(card) {
    if (!window.location.hostname.includes('shopee')) return null;
    let p = card.parentElement;
    for (let d = 0; d < 5 && p && p !== document.body; d++) {
      const prect = p.getBoundingClientRect();
      if (prect.width > 540 || prect.height > 700) break;
      const txt = p.textContent || '';
      const isOrderBox =
        (txt.includes('ยอดชำระเงิน') || txt.includes('Order Total')) &&
        (txt.includes('ดูรายละเอียด') || txt.includes('ส่งคำสั่งซื้อ') || txt.includes('Send Order'));
      if (isOrderBox) {
        // คืนค่าแถวสินค้า (card หรือ parent แนวนอนของ card) เพื่อวางแถบปุ่มต่อด้านล่าง
        let anchor = card;
        while (anchor.parentElement && anchor.parentElement !== p) {
          const pst = window.getComputedStyle(anchor.parentElement);
          const isRow =
            (pst.display === 'flex' || pst.display === 'inline-flex') &&
            (pst.flexDirection === 'row' || pst.flexDirection === 'row-reverse');
          if (isRow) {
            anchor = anchor.parentElement;
          } else {
            break;
          }
        }
        return anchor;
      }
      p = p.parentElement;
    }
    return null;
  }

  // ตรวจจับแถบ "ผู้ซื้อกำลังสอบถามเกี่ยวกับสินค้าต่อไปนี้" ด้านบนซ้ายของ Shopee (มีปุ่ม แนะนำ อยู่ทางขวา)
  function isShopeeTopInquiryBanner(card) {
    if (!window.location.hostname.includes('shopee')) return false;
    let p = card;
    for (let d = 0; d < 4 && p && p !== document.body; d++) {
      const txt = p.textContent || '';
      if (
        txt.includes('ผู้ซื้อกำลังสอบถาม') ||
        txt.includes('กำลังแชทกับผู้ซื้อเกี่ยวกับ') ||
        /buyer is (?:enquiring|inquiring) about|chatting with buyer about|enquiring about this product/i.test(txt)
      ) {
        return true;
      }
      p = p.parentElement;
    }
    return false;
  }

  let activePopup = null;
  function closeActivePopup() {
    if (activePopup) {
      activePopup.remove();
      activePopup = null;
    }
  }

  // จัดการ state การลากคลุมข้อความบนชื่อสินค้าแบบรวมศูนย์ (กันค้างและกันบล็อกปุ่มอื่นในการ์ด)
  let activeTitleDrag = null;

  document.addEventListener(
    'mousedown',
    (e) => {
      const targetEl = e.target instanceof Element ? e.target : null;
      if (activePopup && (!targetEl || (!activePopup.contains(targetEl) && !targetEl.closest('.tts-copy-bar')))) {
        closeActivePopup();
      }
      if (activeTitleDrag && (!targetEl || !activeTitleDrag.el.contains(targetEl))) {
        activeTitleDrag = null;
      }
    },
    true
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activePopup) {
      closeActivePopup();
    }
  });

  window.addEventListener(
    'scroll',
    (e) => {
      if (activePopup && (!(e.target instanceof Node) || !activePopup.contains(e.target))) {
        closeActivePopup();
      }
    },
    true
  );

  window.addEventListener('resize', () => {
    if (activePopup) closeActivePopup();
  });

  function openZonePickerPopup(anchorBtn) {
    closeActivePopup();

    const popup = document.createElement('div');
    popup.className = 'tts-zone-popup';
    popup.addEventListener('mousedown', (e) => e.stopPropagation());
    popup.addEventListener('click', (e) => e.stopPropagation());

    const title = document.createElement('div');
    title.className = 'tts-zone-popup-title';
    title.textContent = 'คลิก 1 ครั้ง=เลือก / คลิกซ้ำ=เปิดเว็บ';
    popup.appendChild(title);

    let selectedZone = null;
    const zoneButtons = [];

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'tts-zone-copy-single';
    copyBtn.textContent = 'คัดลอกข้อความ';
    copyBtn.disabled = true;

    const grid = document.createElement('div');
    grid.className = 'tts-zone-grid';

    for (const zone of CASE_ZONES) {
      const zBtn = document.createElement('button');
      zBtn.type = 'button';
      zBtn.className = 'tts-zone-item';
      zBtn.textContent = zone;
      zBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        // คลิกซ้ำที่โซนเดิมที่เลือกอยู่แล้ว -> เปิดเว็บเลือกเคสอัตโนมัติ (เรียก window.open ทันทีในจังหวะคลิกเพื่อไม่ให้ Chrome บล็อก popup)
        if (selectedZone === zone) {
          const url = `${CASE_PICKER_URL}#tts_zone=${encodeURIComponent(zone)}`;
          if (typeof chrome !== 'undefined' && chrome.storage?.local) {
            try {
              chrome.storage.local.set({ pendingCaseZone: { zone, ts: Date.now() } });
            } catch {}
          }
          window.open(url, '_blank', 'noopener');
          closeActivePopup();
          return;
        }

        // คลิกครั้งแรก -> เลือกโซนนี้ไว้ก่อน (ยังไม่เปิดเว็บ)
        selectedZone = zone;
        for (const item of zoneButtons) {
          item.btn.classList.toggle('tts-zone-active', item.zone === selectedZone);
        }
        copyBtn.disabled = false;
        copyBtn.textContent = `คัดลอกข้อความ (${selectedZone})`;
      });
      zoneButtons.push({ zone, btn: zBtn });
      grid.appendChild(zBtn);
    }
    popup.appendChild(grid);

    const divider = document.createElement('div');
    divider.className = 'tts-zone-divider';
    popup.appendChild(divider);

    copyBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!selectedZone) return;
      const msg = CASE_COPY_TEXT_BY_ZONE[selectedZone];
      if (msg) {
        copyText(msg, anchorBtn);
      }
      closeActivePopup();
    });
    popup.appendChild(copyBtn);

    document.body.appendChild(popup);

    const rect = anchorBtn.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    let top = rect.bottom + 6;
    if (top + popupRect.height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - popupRect.height - 6);
    }
    let left = rect.left;
    if (left + popupRect.width > window.innerWidth - 12) {
      left = window.innerWidth - popupRect.width - 12;
    }
    if (left < 8) left = 8;

    popup.style.top = `${top}px`;
    popup.style.left = `${left}px`;

    activePopup = popup;
  }

  function openTitlePopup(anchorEl, fullTitle, cleanedTitle, code, isComset) {
    closeActivePopup();
    if (!document.body) return;

    const popup = document.createElement('div');
    popup.className = 'tts-floating-popup';

    const textDiv = document.createElement('div');
    textDiv.className = 'tts-floating-popup-text';
    textDiv.textContent = cleanedTitle;
    popup.appendChild(textDiv);

    const actions = document.createElement('div');
    actions.className = 'tts-floating-popup-actions';

    const leftGroup = document.createElement('div');
    leftGroup.style.display = 'flex';
    leftGroup.style.gap = '4px';
    leftGroup.style.flexWrap = 'wrap';

    if (code) {
      const codeBtn = document.createElement('button');
      codeBtn.type = 'button';
      codeBtn.className = 'tts-copy-btn';
      codeBtn.textContent = isComset ? `ชื่อโปร: ${code}` : `คัดลอกรหัส: ${code}`;
      codeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        copyText(code, codeBtn);
      });
      leftGroup.appendChild(codeBtn);
    }

    const fullBtn = document.createElement('button');
    fullBtn.type = 'button';
    fullBtn.className = 'tts-copy-btn';
    fullBtn.textContent = 'คัดลอกชื่อเต็ม';
    fullBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      copyText(cleanedTitle, fullBtn);
    });
    leftGroup.appendChild(fullBtn);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tts-copy-btn tts-close-btn';
    closeBtn.textContent = 'ปิด';
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeActivePopup();
    });

    actions.appendChild(leftGroup);
    actions.appendChild(closeBtn);
    popup.appendChild(actions);

    document.body.appendChild(popup);

    const rect = anchorEl.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    let top = rect.top - popupRect.height - 8;
    if (top < 8) top = rect.bottom + 8;
    if (top + popupRect.height > window.innerHeight - 8) {
      top = Math.max(8, window.innerHeight - popupRect.height - 8);
    }
    let left = rect.left;
    if (left + popupRect.width > window.innerWidth - 12) {
      left = window.innerWidth - popupRect.width - 12;
    }
    if (left < 8) left = 8;

    popup.style.top = `${top}px`;
    popup.style.left = `${left}px`;

    activePopup = popup;
  }

  const SKU_LINE_REGEX =
    /^(?:(?:parent\s*|seller\s*)?sku(?:\s*ผู้ขาย|\s*หลัก)?|รหัส\s*sku(?:\s*ผู้ขาย)?|รหัสสินค้า)\s*[:：]|^\[\s*SKU[-_][A-Z0-9-]+\s*\]$|^SKU[-_][A-Z0-9_-]{4,}(?:\.{3}|…)?$/i;

  // หาการ์ดสินค้าที่ครอบ element นี้ (ต้องมีรูปสินค้า + ราคา หรือบรรทัด SKU ผู้ขาย ในกล่องขนาดการ์ด)
  function findProductCard(el) {
    const onShopeeOrderList = isShopeeOrderListPage();
    let cur = el.parentElement;
    for (let depth = 0; depth < 7 && cur && cur !== document.body; depth++) {
      const rect = cur.getBoundingClientRect();
      // การ์ดสินค้าปกติกว้างไม่เกิน ~700px และสูงไม่เกิน ~450px
      if (rect.width > 120 && rect.width < 700 && rect.height > 30 && rect.height < 450) {
        const hasImg = Boolean(cur.querySelector('img'));
        if (hasImg) {
          const children = cur.querySelectorAll('span, div, p');
          for (const node of children) {
            if (node === el || node.contains(el) || el.contains(node)) continue;
            const nodeText = (node.textContent || '').trim();
            if (
              node.children.length <= 2 &&
              nodeText.length > 0 &&
              nodeText.length <= 60 &&
              (PRICE_CONTAINS_REGEX.test(nodeText) ||
                SKU_LINE_REGEX.test(nodeText) ||
                (onShopeeOrderList && /^[x×]\s*\d+\s*$/i.test(nodeText)))
            ) {
              return cur;
            }
          }
        }
      }
      cur = cur.parentElement;
    }
    return null;
  }

  function isTruncatedStyle(el) {
    const style = window.getComputedStyle(el);
    const hasEllipsis = style.textOverflow === 'ellipsis';
    const hasLineClamp =
      style.webkitLineClamp && style.webkitLineClamp !== 'none' && style.webkitLineClamp !== 'unset';
    const hasHiddenOverflow =
      style.overflow === 'hidden' || style.overflowX === 'hidden' || style.overflowY === 'hidden';
    return hasEllipsis || hasLineClamp || (hasHiddenOverflow && style.whiteSpace === 'nowrap');
  }

  function getBestFullTitle(el) {
    const rawText = (el.textContent || '').trim();
    const ownTitle = (el.getAttribute('title') || '').trim();
    const parentTitle = (el.parentElement?.getAttribute('title') || '').trim();
    // ถ้าเว็บใส่ชื่อเต็มไว้ใน attribute title (เช่นตอนตัดข้อความด้วย JS) ให้ใช้ชื่อเต็มจาก title
    if (ownTitle.length > rawText.length) return ownTitle;
    if (parentTitle.length > rawText.length) return parentTitle;
    return rawText;
  }

  function isHorizontalNoWrapFlex(el) {
    const st = window.getComputedStyle(el);
    return (
      (st.display === 'flex' || st.display === 'inline-flex') &&
      (st.flexDirection === 'row' || st.flexDirection === 'row-reverse') &&
      st.flexWrap === 'nowrap'
    );
  }

  function getSettingsSignature() {
    return `${settings.showSearchBtn ? 1 : 0}|${settings.stripBrandPrefix ? 1 : 0}`;
  }

  function populateBarButtons(bar, card, fullTitle, virtualized) {
    bar.textContent = '';

    const code = extractProductCode(fullTitle);
    const comsetAdmetaCode = extractComsetAdmetaCode(fullTitle);
    const isComset = /คอมประกอบ|comset/i.test(fullTitle) || Boolean(comsetAdmetaCode);
    const cleanedTitle = cleanProductTitle(fullTitle);

    if (code) {
      const codeBtn = document.createElement('button');
      codeBtn.type = 'button';
      codeBtn.className = 'tts-copy-btn tts-code-btn';
      codeBtn.title = code;
      if (isComset) {
        codeBtn.textContent = `ชื่อโปร: ${code}`;
      } else {
        codeBtn.textContent = virtualized ? `รหัส: ${code}` : `คัดลอกรหัส: ${code}`;
      }
      codeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        copyText(code, codeBtn);
      });
      bar.appendChild(codeBtn);
    }

    const fullBtn = document.createElement('button');
    fullBtn.type = 'button';
    fullBtn.className = 'tts-copy-btn';
    fullBtn.textContent = virtualized ? 'ชื่อเต็ม' : 'คัดลอกชื่อเต็ม';
    fullBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      copyText(cleanedTitle, fullBtn);
    });
    bar.appendChild(fullBtn);

    if (settings.showSearchBtn) {
      const searchBtn = document.createElement('button');
      searchBtn.type = 'button';
      searchBtn.className = 'tts-copy-btn tts-search-btn';
      searchBtn.textContent = 'ค้นหา';
      searchBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openSearchTab(code || cleanedTitle);
      });
      bar.appendChild(searchBtn);
    }

    if (comsetAdmetaCode) {
      const admetaBtn = document.createElement('button');
      admetaBtn.type = 'button';
      admetaBtn.className = 'tts-copy-btn tts-admeta-btn';
      admetaBtn.textContent = 'Admeta';
      admetaBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openAdmetaTab(comsetAdmetaCode);
      });
      bar.appendChild(admetaBtn);

      const caseBtn = document.createElement('button');
      caseBtn.type = 'button';
      caseBtn.className = 'tts-copy-btn tts-case-btn';
      caseBtn.textContent = 'เลือกเคส';
      caseBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openZonePickerPopup(caseBtn);
      });
      bar.appendChild(caseBtn);
    } else if (!isComset) {
      // สินค้าแยกชิ้น (ไม่ใช่เซ็ตคอม) -> เปิดหน้า Admeta Inventory แล้วค้นหาให้อัตโนมัติ
      const invQuery = code && !/^SKU-/i.test(code) ? code : cleanedTitle;
      const admetaBtn = document.createElement('button');
      admetaBtn.type = 'button';
      admetaBtn.className = 'tts-copy-btn tts-admeta-btn';
      admetaBtn.textContent = 'Admeta';
      admetaBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openAdmetaInventoryTab(invQuery);
      });
      bar.appendChild(admetaBtn);
    }

    if (virtualized) {
      const viewBtn = document.createElement('button');
      viewBtn.type = 'button';
      viewBtn.className = 'tts-copy-btn';
      viewBtn.textContent = 'ดูเต็ม';
      viewBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTitlePopup(card, fullTitle, cleanedTitle, code, isComset);
      });
      bar.appendChild(viewBtn);
    }
  }

  function refreshEnhancedRecords() {
    const sig = getSettingsSignature();
    for (const rec of enhancedRecords) {
      if (!rec.el.isConnected || !rec.card.isConnected || !rec.bar.isConnected) {
        if (rec.bar.isConnected) rec.bar.remove();
        if (rec.el.isConnected) {
          rec.el.removeAttribute(PROCESSED_ATTR);
          rec.el.classList.remove('tts-full-title');
        }
        if (rec.card.isConnected) {
          rec.card.removeAttribute(CARD_PROCESSED_ATTR);
        }
        enhancedRecords.delete(rec);
        continue;
      }
      const currentTitle = getBestFullTitle(rec.el);
      if (!currentTitle || currentTitle.length < 10) continue;
      if (currentTitle !== rec.lastTitle || sig !== rec.lastSettingsSig) {
        populateBarButtons(rec.bar, rec.card, currentTitle, rec.virtualized);
        rec.lastTitle = currentTitle;
        rec.lastSettingsSig = sig;
      }
    }
  }

  function isSelectionInsideElement(el) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) return false;
    const anchor = sel.anchorNode;
    const focus = sel.focusNode;
    return Boolean((anchor && el.contains(anchor)) || (focus && el.contains(focus)));
  }

  function attachCardClickGuard(card) {
    if (cardsWithClickGuard.has(card)) return;
    cardsWithClickGuard.add(card);

    card.addEventListener(
      'click',
      (e) => {
        const targetEl = e.target instanceof Element ? e.target : null;
        // ไม่บล็อกปุ่มควบคุมของหน้าเว็บหรือแถบปุ่มของ extension
        if (
          targetEl &&
          targetEl.closest('.tts-copy-bar, button, input, select, textarea, [role="button"]')
        ) {
          activeTitleDrag = null;
          return;
        }

        if (!activeTitleDrag || activeTitleDrag.card !== card) return;

        const drag = activeTitleDrag;
        activeTitleDrag = null;

        const moved = Math.hypot(e.clientX - drag.downX, e.clientY - drag.downY) > 4;
        const selectedInTitle = isSelectionInsideElement(drag.el);

        if (moved || selectedInTitle) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );
  }

  function enhanceTitleElement(el, card) {
    if (el.getAttribute(PROCESSED_ATTR)) return;
    if (card.getAttribute(CARD_PROCESSED_ATTR)) return;

    const fullTitle = getBestFullTitle(el);
    if (!fullTitle || fullTitle.length < 10) return;

    const virtualized = isCompactOverlayMode();

  // ตรวจจับการ์ด "สินค้า" เดี่ยวในแชท Shopee (มีหัวข้อ "สินค้า" อยู่ด้านบนซ้าย และมีพื้นที่โล่งมุมขวาบน)
  function findShopeeSingleProductBubble(card) {
    if (!window.location.hostname.includes('shopee')) return null;
    let p = card;
    for (let d = 0; d < 4 && p && p !== document.body; d++) {
      const rect = p.getBoundingClientRect();
      if (rect.width > 540 || rect.height > 260) break;
      const imgs = p.querySelectorAll('img');
      if (imgs.length === 1) {
        const nodes = p.querySelectorAll('div, span, p');
        for (const n of nodes) {
          if (n.children.length > 0) continue;
          const t = (n.textContent || '').trim();
          if (t === 'สินค้า' || /^product$/i.test(t)) {
            return p;
          }
        }
      }
      p = p.parentElement;
    }
    return null;
  }

  // อ่าน layout/style ให้ครบก่อนแก้ไข DOM เพื่อลด layout thrashing
    const shopeeActionRow = virtualized ? findShopeeProductActionRow(card) : null;
    const shopeeOrderRow = virtualized && !shopeeActionRow ? findShopeeOrderItemRow(card) : null;
    const isInquiryBanner =
      virtualized && !shopeeActionRow && !shopeeOrderRow ? isShopeeTopInquiryBanner(card) : false;
    const shopeeTopBubble =
      virtualized && !shopeeActionRow && !shopeeOrderRow && !isInquiryBanner
        ? findShopeeSingleProductBubble(card)
        : null;

    if (card.querySelector('.tts-copy-bar')) {
      card.setAttribute(CARD_PROCESSED_ATTR, '1');
      return;
    }
    if (shopeeTopBubble?.querySelector('.tts-copy-bar')) {
      card.setAttribute(CARD_PROCESSED_ATTR, '1');
      return;
    }
    if (shopeeActionRow?.previousElementSibling?.classList.contains('tts-copy-bar')) {
      card.setAttribute(CARD_PROCESSED_ATTR, '1');
      return;
    }
    if (shopeeOrderRow?.nextElementSibling?.classList.contains('tts-copy-bar')) {
      card.setAttribute(CARD_PROCESSED_ATTR, '1');
      return;
    }

    const parentsToUnlock = [];
    let cardNeedsRelative = false;
    let insertAnchor = el;
    let insertInsideAnchor = false;

    if (!virtualized) {
      let p = el.parentElement;
      while (p && p !== card.parentElement) {
        const st = window.getComputedStyle(p);
        const isScrollable =
          st.overflowX === 'auto' ||
          st.overflowX === 'scroll' ||
          st.overflowY === 'auto' ||
          st.overflowY === 'scroll';
        if (!isScrollable) {
          parentsToUnlock.push(p);
        }
        if (p === card) break;
        p = p.parentElement;
      }

      // ป้องกันการแทรกปุ่มเข้าไปในแถว flex แนวนอน (เช่น [ชื่อสินค้า, x1]) ซึ่งจะบีบชื่อสินค้าให้แคบ
      let parent = el.parentElement;
      while (parent && parent !== card) {
        if (isHorizontalNoWrapFlex(parent)) {
          insertAnchor = parent;
          parent = parent.parentElement;
        } else {
          break;
        }
      }
      // หาก card เองเป็นแถว flex แนวนอน ([รูป | คอลัมน์ข้อมูล]) อย่าวางปุ่มเป็นคอลัมน์ที่ 3 ข้างนอก
      if (insertAnchor.parentElement === card && isHorizontalNoWrapFlex(card) && insertAnchor !== el) {
        insertInsideAnchor = true;
      }
    } else {
      const cardSt = window.getComputedStyle(card);
      cardNeedsRelative = cardSt.position === 'static';
    }

    // เริ่มช่วงเขียน DOM
    el.setAttribute(PROCESSED_ATTR, '1');
    card.setAttribute(CARD_PROCESSED_ATTR, '1');

    if (!virtualized) {
      el.classList.add('tts-full-title');
      // ปลดล็อก inline style="-webkit-line-clamp: 1/2" ของ TikTok โดยตรง
      el.style.setProperty('-webkit-line-clamp', 'unset', 'important');
      el.style.setProperty('display', 'block', 'important');
      el.style.setProperty('overflow', 'visible', 'important');
      el.style.setProperty('white-space', 'normal', 'important');
      for (const child of el.children) {
        if (['SPAN', 'A', 'B', 'STRONG', 'FONT', 'DIV', 'P', 'EM', 'I', 'MARK', 'BDI', 'BDO'].includes(child.tagName)) {
          child.classList.add('tts-full-title');
        }
      }
      for (const p of parentsToUnlock) {
        p.classList.add('tts-card-auto');
      }
    } else {
      if (cardNeedsRelative) {
        card.classList.add('tts-card-relative');
      }
      card.style.isolation = 'isolate';
      if (shopeeTopBubble) {
        if (window.getComputedStyle(shopeeTopBubble).position === 'static') {
          shopeeTopBubble.classList.add('tts-card-relative');
        }
        shopeeTopBubble.style.isolation = 'isolate';
      } else if (!shopeeActionRow && !shopeeOrderRow && !isInquiryBanner) {
        card.classList.add('tts-card-hover-reveal');
      }
    }

    // 2. กันเผลอคลิกเข้าหน้าสินค้าเวลาลากคลุมข้อความ
    el.addEventListener(
      'mousedown',
      (e) => {
        activeTitleDrag = { el, card, downX: e.clientX, downY: e.clientY };
      },
      true
    );

    // ป้องกันการลากลิงก์แทนการคลุมข้อความ
    el.addEventListener(
      'dragstart',
      (e) => {
        e.preventDefault();
      },
      true
    );

    attachCardClickGuard(card);

    // 3. เพิ่มปุ่มคัดลอกด่วน
    const bar = document.createElement('div');
    if (shopeeActionRow || shopeeOrderRow) {
      bar.className = 'tts-copy-bar tts-copy-bar-shopee-row';
    } else if (isInquiryBanner) {
      bar.className = 'tts-copy-bar tts-copy-bar-overlay tts-copy-bar-shopee-inquiry';
    } else if (shopeeTopBubble) {
      bar.className = 'tts-copy-bar tts-copy-bar-overlay tts-copy-bar-shopee-top';
    } else {
      bar.className = virtualized ? 'tts-copy-bar tts-copy-bar-overlay' : 'tts-copy-bar';
    }
    bar.addEventListener('mousedown', (e) => {
      e.stopPropagation();
    });
    bar.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    populateBarButtons(bar, card, fullTitle, virtualized);

    if (virtualized) {
      if (shopeeActionRow) {
        shopeeActionRow.insertAdjacentElement('beforebegin', bar);
      } else if (shopeeOrderRow) {
        shopeeOrderRow.insertAdjacentElement('afterend', bar);
      } else if (shopeeTopBubble) {
        shopeeTopBubble.appendChild(bar);
      } else {
        card.appendChild(bar);
      }
    } else if (insertInsideAnchor) {
      insertAnchor.appendChild(bar);
    } else {
      insertAnchor.insertAdjacentElement('afterend', bar);
    }

    // ติดคลาส tts-hover-host ที่การ์ดสินค้า (หรือกล่องที่ครอบทั้งการ์ดและแถบปุ่ม) เพื่อให้ชี้เมาส์ตรงไหนของการ์ดก็แสดงปุ่ม
    const hoverHost =
      (shopeeTopBubble && shopeeTopBubble.contains(bar) && shopeeTopBubble) ||
      (card.contains(bar) ? card : bar.parentElement) ||
      card;
    if (hoverHost && hoverHost !== document.body && hoverHost !== document.documentElement) {
      hoverHost.classList.add('tts-hover-host');
    }

    enhancedRecords.add({
      el,
      card,
      bar,
      virtualized,
      lastTitle: fullTitle,
      lastSettingsSig: getSettingsSignature()
    });
  }

  function isTitleCandidate(el) {
    if (el.children.length === 0) return true;
    // รองรับกรณี TikTok/Shopee/Lazada ครอบข้อความชื่อสินค้าไว้ด้วยลูก 1 ชั้น (เช่น bdi/div/p/span/a)
    if (el.querySelector('img, button, input, .tts-copy-bar')) return false;
    if (el.children.length === 1) {
      const onlyChild = el.children[0];
      return ['SPAN', 'A', 'B', 'STRONG', 'FONT', 'DIV', 'P', 'EM', 'I', 'MARK', 'BDI', 'BDO'].includes(
        onlyChild.tagName
      );
    }
    if (el.children.length <= 2) {
      for (const child of el.children) {
        if (!['SPAN', 'A', 'B', 'STRONG', 'FONT', 'BDI', 'BDO'].includes(child.tagName)) return false;
      }
      return true;
    }
    return false;
  }

  function looksLikeTruncatedTitle(el, text) {
    // ตรวจเงื่อนไขที่ไม่บังคับ reflow ก่อนเรียก getComputedStyle
    if (text.endsWith('...') || text.endsWith('…')) return true;
    const p1 = el.parentElement;
    const p2 = p1?.parentElement;
    const titleAttr = (
      el.getAttribute('title') ||
      p1?.getAttribute('title') ||
      p2?.getAttribute('title') ||
      ''
    ).trim();
    if (titleAttr.length >= 15) return true;
    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) return true;
    if (isTruncatedStyle(el)) return true;
    if (p1 && isTruncatedStyle(p1)) return true;
    if (p2 && isTruncatedStyle(p2)) return true;
    return false;
  }

  const IGNORED_BADGE_REGEX =
    /^(?:เพิ่มไปยังรถเข็น|เพิ่มลงรถเข็น|สินค้าในรถเข็น|กำลังดูอยู่|กำลังเข้าชม|เข้าชมล่าสุด|ดูแล้ว|ขายดีที่สุด|ขายแล้ว\s*\d+|สต็อก\s*:|ค่าเริ่มต้น|หมายเลขคำสั่ง|หมายเลขโทรศัพท์|ที่อยู่|ยังไม่ได้ชำระเงิน|คืนสินค้าได้ภายใน|จัดส่งสำเร็จ|ที่ต้องจัดส่ง|รอการชำระเงิน|สินค้าแนะนำ|สินค้าที่แนะนำ|ข้อมูลการสั่งซื้อ|การยืนยันคำสั่งซื้อ|Order ID|Order number|Standard Delivery|ลด\s*\d+%|อำเภอ|เขต|จังหวัด)/i;

  function scanAndEnhance() {
    if (!document.body) return;
    refreshEnhancedRecords();

    // หา element ที่อาจเป็นชื่อสินค้าที่ถูกตัดคำ และเลือกข้อความที่ยาวที่สุดในแต่ละการ์ด (กันจับป้ายแท็กสั้นๆ แทนชื่อสินค้า)
    const bestByCard = new Map();
    const isTikTok = window.location.hostname.includes('tiktok.com');
    const selector = isTikTok
      ? '[style*="-webkit-line-clamp"], .p-oft-sin, div, span, bdi, p, a, b, strong, label, h1, h2, h3, h4, h5, h6'
      : 'div, span, bdi, p, a, b, strong, label, h1, h2, h3, h4, h5, h6';
    const candidates = document.querySelectorAll(selector);
    for (const el of candidates) {
      if (el.getAttribute(PROCESSED_ATTR)) continue;
      if (el.classList.contains('tts-copy-bar') || el.classList.contains('tts-copy-btn')) continue;
      if (!isTitleCandidate(el)) continue;

      const text = (el.textContent || '').replace(/^[\u200B-\u200D\uFEFF]+|[\u200B-\u200D\uFEFF]+$/g, '').trim();
      if (text.length < 15) continue;
      if (/^[\d\s\-+#]+$/.test(text)) continue; // ข้ามเลขล้วน เช่น หมายเลขคำสั่งซื้อ (587868916044760890)
      if (/\*{4,}/.test(text)) continue; // ข้ามเบอร์โทร/ที่อยู่ที่ถูกเซ็นเซอร์ ****
      if (SKU_LINE_REGEX.test(text)) continue; // ข้ามบรรทัด Parent SKU / SKU ผู้ขาย / ค่า SKU ล้วน
      const parentText = (el.parentElement?.textContent || '').trim();
      if (parentText.length <= text.length + 25 && SKU_LINE_REGEX.test(parentText)) continue; // ข้าม span ย่อยที่อยู่ใต้บรรทัด Parent SKU: ...
      if (IGNORED_BADGE_REGEX.test(text)) continue; // ข้ามป้ายแท็ก เช่น เพิ่มไปยังรถเข็น / ขายแล้ว / หมายเลขคำสั่งซื้อ
      if (text.length < 35 && PRICE_CONTAINS_REGEX.test(text)) continue;
      if (el.closest(`[${PROCESSED_ATTR}], [${CARD_PROCESSED_ATTR}], .tts-copy-bar`)) continue;
      if (isInsideTooltip(el)) continue;

      const isExplicitTikTokTitle =
        isTikTok &&
        (el.classList.contains('p-oft-sin') ||
          (el.getAttribute('style') || '').includes('-webkit-line-clamp'));
      const isExplicitShopeeOrderTitle =
        isShopeeOrderListPage() &&
        /item-name|product-name|item-title|product-title/i.test(
          `${typeof el.className === 'string' ? el.className : ''} ${typeof el.parentElement?.className === 'string' ? el.parentElement.className : ''}`
        );
      if (!isExplicitTikTokTitle && !isExplicitShopeeOrderTitle && !looksLikeTruncatedTitle(el, text)) continue;

      const card = findProductCard(el);
      if (!card) continue;
      if (card.getAttribute(CARD_PROCESSED_ATTR) || card.querySelector('.tts-copy-bar')) continue;

      const bestTitleLen = getBestFullTitle(el).length;
      const existing = bestByCard.get(card);
      if (!existing || bestTitleLen > existing.len) {
        bestByCard.set(card, { el, len: bestTitleLen });
      }
    }

    for (const [card, { el }] of bestByCard.entries()) {
      enhanceTitleElement(el, card);
    }
  }

  function isOwnExtensionNode(node) {
    if (!(node instanceof Element)) return false;
    return (
      node.classList.contains('tts-copy-bar') ||
      node.classList.contains('tts-floating-popup') ||
      node.classList.contains('tts-zone-popup') ||
      node.hasAttribute('data-tts-temp') ||
      Boolean(node.closest('.tts-copy-bar, .tts-floating-popup, .tts-zone-popup'))
    );
  }

  function isOwnMutation(mutations) {
    for (const m of mutations) {
      if (m.target instanceof Element && isOwnExtensionNode(m.target)) continue;
      if (m.type === 'childList') {
        const nodes = [...m.addedNodes, ...m.removedNodes];
        if (nodes.length > 0 && nodes.every(isOwnExtensionNode)) continue;
      }
      return false;
    }
    return true;
  }

  // รันครั้งแรกและคอยตรวจจับเวลาสลับแชทหรือมีข้อความใหม่เข้ามา (debounce 250ms + maxWait 1000ms กัน starvation)
  const DEBOUNCE_MS = 250;
  const MAX_WAIT_MS = 1000;
  let debounceTimer = null;
  let maxWaitTimer = null;

  function runScheduledScan() {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (maxWaitTimer) {
      clearTimeout(maxWaitTimer);
      maxWaitTimer = null;
    }
    scanAndEnhance();
  }

  function scheduleScan() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(runScheduledScan, DEBOUNCE_MS);
    if (!maxWaitTimer) {
      maxWaitTimer = setTimeout(runScheduledScan, MAX_WAIT_MS);
    }
  }

  function startObserver() {
    if (!document.body) return;
    const observer = new MutationObserver((mutations) => {
      if (isOwnMutation(mutations)) return;
      scheduleScan();
    });
    const observeOpts = {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['title']
    };
    observer.observe(document.body, observeOpts);

    // สั่งสแกนซ้ำตอนคลิกสลับแชท (เผื่อหน้าเว็บเปลี่ยนเนื้อหาโดยไม่เกิด childList mutation ทันที)
    document.addEventListener(
      'click',
      (e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (target && isOwnExtensionNode(target)) return;
        scheduleScan();
      },
      true
    );

    // รันเริ่มต้น
    setTimeout(scanAndEnhance, 800);
    setTimeout(scanAndEnhance, 2000);
  }

  if (document.body) {
    startObserver();
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  }
})();
