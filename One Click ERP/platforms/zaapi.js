// ==================== Zaapi Platform Module (v2.19) ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});
  const {
    EXT_VERSION,
    STORAGE_KEYS,
    normalizeThai,
    extractSbCodeFromText,
    parseComsetCodeFromText,
    mapUpgradeCategoryToSection,
    formatNumberWithCommas,
    isCompanyEntityName,
    extractPhoneNumber,
    extractAllPhoneNumbers,
    extractEmailAddress,
    stripPhoneFromText,
    splitThaiPersonName,
    extractAddressParts,
    buildOrderFingerprint
  } = IHC;

  let highlightedBubbleEl = null;
  let highlightedPrevStyles = null;
  const zaapiUiSettings = {
    enableAdmetaPasteBtn: true,
    enableShippingForm: true,
    enableBubbleHoverPill: true
  };
  let zaapiSettingsWired = false;

  function applyZaapiUiSettings(rawSettings) {
    const s = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
    zaapiUiSettings.enableAdmetaPasteBtn = s.enableAdmetaPasteBtn !== undefined ? Boolean(s.enableAdmetaPasteBtn) : true;
    zaapiUiSettings.enableShippingForm = s.enableShippingForm !== undefined ? Boolean(s.enableShippingForm) : true;
    zaapiUiSettings.enableBubbleHoverPill = s.enableBubbleHoverPill !== undefined ? Boolean(s.enableBubbleHoverPill) : true;
    if (!zaapiUiSettings.enableShippingForm) {
      IHC.zaapiFormDrawer?.removeDrawer?.();
    }
    if (!zaapiUiSettings.enableShippingForm || !zaapiUiSettings.enableBubbleHoverPill) {
      IHC.zaapiFormDrawer?.removeBubbleHoverPill?.();
    } else if (isChatPage()) {
      IHC.zaapiFormDrawer?.ensureBubbleHoverPill?.();
    }
  }

  function initZaapiUiSettingsListener() {
    if (zaapiSettingsWired) return;
    zaapiSettingsWired = true;
    try {
      const settingsKey = STORAGE_KEYS.ERP_SETTINGS || 'erpSettings';
      if (typeof chrome !== 'undefined' && chrome.storage?.local) {
        chrome.storage.local.get([settingsKey], (res) => {
          applyZaapiUiSettings(res?.[settingsKey]);
          if (isChatPage()) manageChatCopyButton();
        });
      }
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.addListener((changes, areaName) => {
          if (areaName !== 'local') return;
          if (Object.prototype.hasOwnProperty.call(changes, settingsKey)) {
            applyZaapiUiSettings(changes[settingsKey].newValue);
            if (isChatPage()) manageChatCopyButton();
          }
        });
      }
    } catch (_) {}
  }

  // ราคาที่ขึ้นต้นด้วย ฿ หรือ B (ยอมรับ B เฉพาะรูปแบบราคา เช่น B1,500, B650.-, B650 บาท เพื่อไม่ชนรุ่นเมนบอร์ด/การ์ดจอ B650, B760)
  const BAHT_AMOUNT_PATTERN =
    '(?:฿\\s*([\\d,]+(?:\\.\\d+)?)(?=\\s|\\.[-–—]|[-–—](?:\\s|$)|บาท|$)|B\\s*(?:(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?)(?=\\s|\\.[-–—]|[-–—](?:\\s|$)|บาท|$)|([\\d,]+(?:\\.\\d+)?)(?=\\s*\\.?[-–—](?:\\s|$)|\\s*บาท)))';
  const OPTIONAL_BAHT_AMOUNT_PATTERN =
    `(?:${BAHT_AMOUNT_PATTERN}|([\\d,]+(?:\\.\\d+)?)(?=\\s|\\.[-–—]|[-–—](?:\\s|$)|บาท|$))`;
  const UNIT_LOOKAHEAD_GUARD = '(?!\\s*(?:GB|TB|MB|KB|GHz|MHz|Hz|mm|cm|W)\\b|\\s*(?:นิ้ว|"))';
  const STANDALONE_BAHT_PRICE_REGEX = new RegExp(`^${BAHT_AMOUNT_PATTERN}`);
  const STANDALONE_BAHT_PRICE_MULTILINE_REGEX = new RegExp(`^${BAHT_AMOUNT_PATTERN}`, 'm');
  const BULLET_PRICE_LINE_REGEX = new RegExp(
    `^[•·∙●○▪▫‣⁃–—\\-*+]\\s*${OPTIONAL_BAHT_AMOUNT_PATTERN}${UNIT_LOOKAHEAD_GUARD}`
  );
  const ITEM_LINE_COUNT_REGEX = new RegExp(
    `^(?:[•·∙●○▪▫‣⁃–—\\-*+]\\s*${OPTIONAL_BAHT_AMOUNT_PATTERN}|${BAHT_AMOUNT_PATTERN})`,
    'gm'
  );
  const SPEC_BAHT_LINE_REGEX = new RegExp(
    `^${BAHT_AMOUNT_PATTERN}(?:\\s*\\.?[-–—])?(?:\\s*บาท)?\\s*[A-Za-z0-9\\u0E00-\\u0E7F]`
  );
  const ADDON_PRICE_LINE_REGEX = new RegExp(
    `^[+-]?\\s*${OPTIONAL_BAHT_AMOUNT_PATTERN}${UNIT_LOOKAHEAD_GUARD}(?:\\s*\\.?[-–—])?(?:\\s*บาท)?\\s*[A-Za-z0-9\\u0E00-\\u0E7F]`
  );
  const LEAD_BULLET_PRICE_CAPTURE_REGEX = new RegExp(
    `^[•·∙●○▪▫‣⁃–—\\-*+]?\\s*[+-]?\\s*${OPTIONAL_BAHT_AMOUNT_PATTERN}${UNIT_LOOKAHEAD_GUARD}(?:\\s*\\.?[-–—])?(?:\\s*บาท)?\\s*`
  );
  const LEAD_PRICE_STRIP_REGEX = new RegExp(
    `^[+-]?\\s*${OPTIONAL_BAHT_AMOUNT_PATTERN}${UNIT_LOOKAHEAD_GUARD}(?:\\s*\\.?[-–—])?(?:\\s*บาท)?\\s*`
  );
  const UPGRADE_NEW_ENTRY_PRICE_REGEX = new RegExp(
    `^(?:[+-]\\s*${OPTIONAL_BAHT_AMOUNT_PATTERN}|${BAHT_AMOUNT_PATTERN})${UNIT_LOOKAHEAD_GUARD}`
  );
  const UPGRADE_ARROW_REGEX = new RegExp(
    `^(?:([+-]?\\s*)${OPTIONAL_BAHT_AMOUNT_PATTERN}${UNIT_LOOKAHEAD_GUARD}(?:\\s*\\.?[-–—])?(?:\\s*บาท)?\\s*)?([A-Za-z0-9.\\s/()&\\-\\u0E00-\\u0E7F]+?)\\s*(?:→|->|=>)\\s*(.+)$`
  );
  const UPGRADE_NO_ARROW_REGEX = new RegExp(
    `^(?:([+-]?\\s*)${OPTIONAL_BAHT_AMOUNT_PATTERN}${UNIT_LOOKAHEAD_GUARD}(?:\\s*\\.?[-–—](?:\\s*บาท)?\\s*|\\s*บาท\\s+|\\s+))?(.+)$`
  );

  function matchStandaloneBahtPrice(str) {
    const m = (str || '').match(STANDALONE_BAHT_PRICE_REGEX);
    if (!m) return null;
    const numStr = m[1] || m[2] || m[3] || '';
    return {
      raw: m[0],
      value: parseFloat(numStr.replace(/,/g, '')) || 0
    };
  }

  // ==================== ตรวจจับหน้าแชท Zaapi ====================
  function isChatPage() {
    const host = (window.location.hostname || '').toLowerCase();
    const href = (window.location.href || '').toLowerCase();
    const text = normalizeThai(document.body?.innerText || '');

    if (text.includes('ฟอร์มข้อมูลลูกค้า') || text.includes('ฟอร์มใบสั่งซื้อ')) {
      return false;
    }

    if (host.includes('zaapi.com') || href.includes('/tickets')) {
      return true;
    }

    return (
      (text.includes('ปิดการสนทนา') || text.includes('เปิดทิกเก็ตอีกครั้ง') || text.includes('ทิกเก็ตทั้งหมด')) &&
      (text.includes('iHAVECPU') || text.includes('เพิ่มโน้ต') || text.includes('สถานะแชท'))
    );
  }

  // ==================== ดึงชื่อผู้ติดต่อ และตรวจจับช่องทาง (Instagram / Line / Facebook) ====================
  function extractChatHeaderInfo(providedRoot = null) {
    const root = providedRoot || getActiveChatRoot();
    const els = Array.from((root || document).querySelectorAll('div, span, p, h1, h2, h3, h4, strong'));
    const vw = window.innerWidth || 1280;
    const pageTag = els.find(el => {
      if (el.closest?.(OUR_OVERLAY_SELECTOR)) return false;
      const txt = normalizeThai(el.innerText || '').trim();
      if (txt !== 'iHAVECPU') return false;
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.top < 140 && r.left >= 0 && r.left < vw * 0.65 && r.height > 0 && r.height < 40 && isElementVisible(el) && !isElementOccludedAtPoint(el, r);
    });

    let contactName = '';
    let channel = 'Facebook';

    if (pageTag) {
      let parent = pageTag.parentElement;
      for (let i = 0; i < 4 && parent; i++) {
        if (!contactName) {
          const lines = normalizeThai(parent.innerText || '')
            .split('\n')
            .map(s => s.trim())
            .filter(s => s && s !== 'iHAVECPU' && !s.startsWith('#') && s !== 'ปิดการสนทนา');
          if (lines.length > 0 && lines[0].length < 60) {
            contactName = lines[0];
          }
        }

        const mediaEls = Array.from(parent.querySelectorAll('img, svg, path, circle, linearGradient, stop, span, div'));
        const isInstagram = mediaEls.some(m => {
          const attrs = [
            m.getAttribute('src') || '',
            m.getAttribute('alt') || '',
            m.getAttribute('title') || '',
            m.getAttribute('aria-label') || '',
            m.getAttribute('id') || '',
            typeof m.className === 'string' ? m.className : ''
          ].join(' ').toLowerCase();

          if (/(?:^|[^a-z])(instagram|ig)(?:[^a-z]|$)/i.test(attrs)) return true;

          const styleBg = (window.getComputedStyle(m).backgroundImage || window.getComputedStyle(m).backgroundColor || '').toLowerCase();
          return (
            styleBg.includes('gradient') &&
            (styleBg.includes('225, 48, 108') || styleBg.includes('240, 148, 51') || styleBg.includes('188, 24, 136') || styleBg.includes('131, 58, 180'))
          );
        });

        if (isInstagram) {
          channel = 'Instagram';
          break;
        }

        const isLine = mediaEls.some(m => {
          const attrs = [
            m.getAttribute('src') || '',
            m.getAttribute('alt') || '',
            m.getAttribute('title') || '',
            m.getAttribute('aria-label') || '',
            typeof m.className === 'string' ? m.className : ''
          ].join(' ').toLowerCase();

          if (/(?:^|[^a-z])line(?:[^a-z]|$)/i.test(attrs) && !/outline|inline|underline|baseline|timeline/i.test(attrs)) {
            return true;
          }

          const fill = (m.getAttribute('fill') || '').toLowerCase();
          const styleBg = (window.getComputedStyle(m).backgroundColor || '').toLowerCase();
          return (
            fill.includes('00b900') || fill.includes('06c755') || fill.includes('00c300') ||
            styleBg.includes('6, 199, 85') || styleBg.includes('0, 185, 0') || styleBg.includes('0, 195, 0')
          );
        });

        if (isLine) {
          channel = 'Line';
          break;
        }

        parent = parent.parentElement;
      }
    }

    return { contactName: normalizeThai(contactName), channel };
  }

  function isDiySpecText(text) {
    const norm = normalizeThai(text || '');
    return /สเป[กค]\s*จัดประกอบ\s*DIY|จัดประกอบ\s*DIY|จัดสเป[กค]\s*DIY/i.test(norm);
  }

  function isZaapiUiMetaLine(line) {
    const s = normalizeThai(line || '').trim();
    if (!s) return true;
    return (
      /^ความคิดเห็นภายใน$/i.test(s) ||
      /^\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?(?:\s*ความคิดเห็นภายใน)?$/i.test(s) ||
      /^ความคิดเห็นภายใน\s*\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?$/i.test(s) ||
      /^(?:วันนี้|เมื่อวาน(?:นี้)?|Yesterday|Today|ส่งแล้ว|อ่านแล้ว|Delivered|Seen|Read)$/i.test(s)
    );
  }

  const DECORATIVE_EMOJI_REGEX = /[\p{Extended_Pictographic}\uFE0E\uFE0F\u200D]+/gu;

  function stripProductEmojis(text) {
    return String(text || '')
      .replace(DECORATIVE_EMOJI_REGEX, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function stripZaapiUiMeta(text) {
    return normalizeThai(text || '')
      .replace(/(?:\s|^)\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?\s*ความคิดเห็นภายใน\s*$/gi, '')
      .replace(/(?:\s|^)ความคิดเห็นภายใน(?:\s*\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?)?\s*$/gi, '')
      .replace(/\s+\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?\s*$/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function getAddonSortPriority(item) {
    const sec = normalizeThai(item?.sectionName || '').toUpperCase();
    const prod = normalizeThai(item?.productName || '').toUpperCase();
    const combined = `${sec} ${prod}`;

    // 1) อะไหล่หลักคอมพิวเตอร์ (M.2 / SSD / RAM / VGA / CPU / MB / PSU / CASE / COOLING / MONITOR)
    if (
      /^(?:CPU|MAINBOARD|GRAPHIC CARD|MEMORY|STORAGE|POWER SUPPLY|CASE|COOLING SYSTEM|MONITOR)$/.test(sec) ||
      /^(?:M\.2|SSD|HDD|RAM|VGA|GPU|PSU|CPU|MAINBOARD|MB|CASE|AIR COOLER|LIQUID COOLER|MONITOR)\b/.test(prod)
    ) {
      return 10;
    }

    // 3) ซอฟต์แวร์: แยก OS (Windows) ไว้ก่อน Office / โปรแกรมอื่นๆ
    if (
      sec === 'OS' ||
      /^OS\b/.test(prod) ||
      combined.includes('ระบบปฏิบัติการ') ||
      /\bWINDOWS\b/.test(combined)
    ) {
      return 30;
    }
    if (
      sec.includes('OFFICE') ||
      sec.includes('SOFTWARE') ||
      combined.includes('MICROSOFT OFFICE') ||
      combined.includes('ไมโครซอฟท์ออฟฟิศ') ||
      /\b(?:ANTIVIRUS|SOFTWARE|LICENSE)\b/.test(combined)
    ) {
      return 31;
    }

    // 4) เสื้อ / ของแถมที่ไม่ใช่ฮาร์ดแวร์
    if (/^เสื้อ(?:\s*:|\s|$)/i.test(prod)) {
      return 40;
    }

    // 2) อุปกรณ์ฮาร์ดแวร์เสริมและต่อพ่วงคอมพิวเตอร์ (เช่น WIRELESS PCIe ADAPTER, การ์ดไวไฟ, เมาส์, คีย์บอร์ด, หูฟัง, คอมโบ ฯลฯ)
    return 20;
  }

  const OUR_OVERLAY_SELECTOR = '#chat-order-helper-box, #chat-form-paste-box, #ihc-zaapi-form-drawer, #occ-zaapi-customer-bar';

  function isElementVisible(el) {
    if (!el || typeof window.getComputedStyle !== 'function') return true;
    try {
      const cs = window.getComputedStyle(el);
      if (!cs) return true;
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    } catch (_) {}
    return true;
  }

  // หา Container ของแชทที่เปิดอยู่บนสุดจริง (เช่น หน้าต่าง Preview Modal "นี่คือตัวอย่าง..." เพื่อไม่ให้สแกนทะลุไปดึงแชทที่ซ้อนอยู่ด้านหลัง)
  function getActiveChatRoot() {
    if (!document.body) return document;
    try {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;

      // 1) ตรวจหา Preview Modal ที่มีข้อความ "นี่คือตัวอย่าง" หรือ "ไปที่ทิกเก็ต"
      const previewHints = Array.from(document.querySelectorAll('div, p, span, button')).filter(el => {
        if (el.closest?.(OUR_OVERLAY_SELECTOR)) return false;
        const txt = normalizeThai(el.innerText || '').trim();
        if (!txt || txt.length > 160) return false;
        if (!txt.includes('นี่คือตัวอย่าง') && txt !== 'ไปที่ทิกเก็ต') return false;
        const r = el.getBoundingClientRect();
        return r.width > 40 && r.height > 12 && r.bottom <= vh + 24 && isElementVisible(el);
      });

      for (const hint of previewHints) {
        let anc = hint.parentElement;
        while (anc && anc !== document.body && anc !== document.documentElement) {
          const r = anc.getBoundingClientRect();
          const hasHeaderTag = normalizeThai(anc.innerText || '').includes('iHAVECPU');
          if (hasHeaderTag && r.width >= vw * 0.45 && r.height >= vh * 0.55) {
            return anc;
          }
          anc = anc.parentElement;
        }
      }

      // 2) ตรวจหา Dialog / Modal มาตรฐานที่กำลังเปิดบังหน้าจออยู่และมีแชท iHAVECPU
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], [aria-modal="true"]')).filter(el => {
        if (el.closest?.(OUR_OVERLAY_SELECTOR)) return false;
        const r = el.getBoundingClientRect();
        return r.width >= vw * 0.45 && r.height >= vh * 0.55 && isElementVisible(el) && normalizeThai(el.innerText || '').includes('iHAVECPU');
      });
      if (dialogs.length > 0) {
        return dialogs[dialogs.length - 1];
      }
    } catch (_) {}
    return document;
  }

  function isElementOccludedAtPoint(el, rect, paneTop = 0) {
    if (typeof document.elementsFromPoint !== 'function' || !el || !rect) return false;
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    if (!vw || !vh) return false;
    const rectRight = typeof rect.right === 'number' ? rect.right : (rect.left + (rect.width || 0));
    const rectBottom = typeof rect.bottom === 'number' ? rect.bottom : (rect.top + (rect.height || 0));
    const visibleTop = Math.max(rect.top, paneTop > 0 ? paneTop + 4 : 2, 2);
    const visibleBottom = Math.min(rectBottom, vh - 2);
    if (visibleBottom <= visibleTop || rectRight < 0 || rect.left > vw) return false;
    const cx = Math.min(vw - 2, Math.max(2, rect.left + Math.min((rect.width || 0) * 0.5, 80)));
    const cy = Math.min(visibleBottom - 2, Math.max(visibleTop, visibleTop + Math.min((visibleBottom - visibleTop) * 0.5, 24)));
    try {
      const stack = document.elementsFromPoint(cx, cy);
      if (!Array.isArray(stack) || stack.length === 0) return false;
      for (const hit of stack) {
        if (!hit || hit === document.documentElement || hit === document.body) continue;
        if (hit.closest?.(OUR_OVERLAY_SELECTOR)) continue;
        if (hit === el || el.contains?.(hit) || hit.contains?.(el)) return false;
        return true;
      }
    } catch (_) {}
    return false;
  }

  // ==================== หาขอบเขตซ้าย-ขวาของ "ช่องแชทใหญ่ตรงกลาง" จริงๆ (กันจับแถบรายการแชทด้านซ้าย/ขวา) ====================
  function getCenterChatPaneBounds(providedRoot = null) {
    const root = providedRoot || getActiveChatRoot();
    const isModalRoot = root && root !== document && typeof root.getBoundingClientRect === 'function';
    let left = isModalRoot ? Math.max(0, root.getBoundingClientRect().left) : window.innerWidth * 0.25;
    let right = isModalRoot ? Math.min(window.innerWidth, root.getBoundingClientRect().right) : window.innerWidth * 0.94;
    let top = isModalRoot ? Math.max(0, root.getBoundingClientRect().top) : 0;

    try {
      // 1) อ้างอิงจากช่องพิมพ์ข้อความด้านล่างของช่องแชทตรงกลาง (แม่นยำที่สุดในทุกขนาดจอ)
      const composers = Array.from(root.querySelectorAll('textarea, [contenteditable="true"]')).filter(el => {
        const tag = (el.tagName || '').toUpperCase();
        const isEditable = tag === 'TEXTAREA' || el.getAttribute?.('contenteditable') === 'true';
        if (!isEditable) return false;
        if (el.closest?.(OUR_OVERLAY_SELECTOR)) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 220 && r.height >= 24 && r.top > window.innerHeight * 0.45 && isElementVisible(el);
      });
      if (composers.length > 0) {
        composers.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
        const cr = composers[0].getBoundingClientRect();
        const crRight = typeof cr.right === 'number' ? cr.right : (cr.left + (cr.width || 0));
        left = Math.max(left, cr.left - 36);
        right = Math.min(window.innerWidth, crRight + 48);
      }

      // 2) อ้างอิงจากหัวแชทตรงกลาง (แท็ก iHAVECPU ด้านบนของแชทที่เปิดอยู่ — รองรับทั้งหน้าปกติและหน้าพรีวิวเต็มจอ)
      const headerEls = Array.from(root.querySelectorAll('div, span, p')).filter(el => {
        if (el.closest?.(OUR_OVERLAY_SELECTOR)) return false;
        const txt = normalizeThai(el.innerText || '').trim();
        if (txt !== 'iHAVECPU') return false;
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.top < 140 && r.left >= 0 && r.left < window.innerWidth * 0.65 && r.height > 0 && r.height < 40 && isElementVisible(el);
      });
      if (headerEls.length > 0) {
        headerEls.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
        const hr = headerEls[0].getBoundingClientRect();
        const hrBottom = typeof hr.bottom === 'number' ? hr.bottom : (hr.top + (hr.height || 0));
        // รูปโปรไฟล์หน้าชื่อลูกค้าอยู่ซ้ายกว่าแท็ก iHAVECPU ประมาณ 56px
        const headerPaneLeft = Math.max(0, hr.left - 72);
        left = composers.length > 0 ? Math.min(left, headerPaneLeft) : headerPaneLeft;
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
    const rectBottom = typeof rect.bottom === 'number' ? rect.bottom : (rect.top + (rect.height || 0));
    // ข้ามเฉพาะแถบหัวแชทด้านบน (เช่น ชื่อลูกค้า / #Ticket) แต่ยังคงจับออเดอร์ที่เลื่อนขึ้นบางส่วนหรือพ้นหัวแชทไปแล้ว
    const isInTopHeader = pane.top > 0 && rect.top >= -4 && rectBottom <= pane.top + 8;
    return rect.left >= pane.left - 8 && rectRight <= pane.right + 16 && !isInTopHeader;
  }

  const ZAAPI_SYSTEM_NOISE_PATTERNS = [
    'ดูทิกเก็ตก่อนหน้า',
    'ถูกเปิดอัตโนมัติเมื่อ',
    'มอบหมายทิกเก็ต',
    'เพิ่มที่อยู่ สำหรับลูกค้ารายนี้',
    'ทิกเก็ตนี้ถูกปิดแล้ว',
    'เปิดทิกเก็ตอีกครั้ง',
    'สร้างทิกเก็ตใหม่'
  ];

  function isZaapiSystemNoiseText(txt) {
    if (!txt) return true;
    for (const kw of ZAAPI_SYSTEM_NOISE_PATTERNS) {
      if (txt.includes(kw)) return true;
    }
    return /ทิกเก็ต\s*#[A-Z0-9]+\s*ถูกปิดโดย/.test(txt);
  }

  const GOOGLE_MAPS_URL_REGEX = /https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.com\/maps|maps\.google\.com)/i;

  // สแกน DOM เฉพาะช่องแชทที่เปิดอยู่บนสุดจริงรอบเดียวแล้วแชร์ผลลัพธ์ให้ทุกตัวตรวจจับ (ลด reflow / CPU ~75%)
  function scanCenterChatNodes(providedPane = null) {
    const root = getActiveChatRoot();
    const pane = providedPane || getCenterChatPaneBounds(root);
    const nodes = [];
    const textEls = Array.from(root.querySelectorAll('div, p, span'));
    const anchorEls = Array.from(root.querySelectorAll('a'));
    const all = anchorEls.length > 0 ? Array.from(new Set([...textEls, ...anchorEls])) : textEls;
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (el.closest?.(`${OUR_OVERLAY_SELECTOR}, [contenteditable="true"], textarea, input`)) {
        continue;
      }
      if (!isElementVisible(el)) continue;
      const r = el.getBoundingClientRect();
      const isAnchor = (el.tagName || '').toUpperCase() === 'A';
      const hrefVal = isAnchor ? String(el.getAttribute?.('href') || el.href || '').trim() : '';
      const hasMapHref = Boolean(hrefVal && GOOGLE_MAPS_URL_REGEX.test(hrefVal));
      if (hasMapHref) {
        if (r.width < 16 || r.height < 10 || !isInsideCenterChatPane(r, pane)) continue;
      } else {
        if (r.width < 40 || r.height < 14 || !isInsideCenterChatPane(r, pane)) continue;
      }
      if (isElementOccludedAtPoint(el, r, pane.top)) continue;
      let txt = normalizeThai(el.innerText || '').trim();
      if (hasMapHref && !GOOGLE_MAPS_URL_REGEX.test(txt)) {
        txt = txt ? `${txt}\n${hrefVal}` : hrefVal;
      }
      if (!txt || txt.length > 4500) continue;
      if (/^You\s*:|\nYou\s*:/i.test(txt) || txt.includes('นก (แอดมิน)')) continue;
      nodes.push({ el, rect: r, txt });
    }
    return { pane, nodes, root };
  }

  // ==================== ดึงกล่องข้อความสรุปออเดอร์ทั้งหมดในแชท (เฉพาะช่องแชทใหญ่ตรงกลาง) ====================
  function findAllOrderBubbleEntries(sharedScan = null) {
    const { pane, nodes } = sharedScan || scanCenterChatNodes();

    const candidates = nodes.filter(({ rect: r, txt }) => {
      const hasSbCode = Boolean(extractSbCodeFromText ? extractSbCodeFromText(txt) : /\bSB-\d{4}-\d{3,6}\b/i.test(txt));
      if (hasSbCode) {
        if (r.width < 60 || r.height < 16) return false;
      } else {
        if (r.width < 180 || r.height < 60) return false;
      }

      if (isZaapiSystemNoiseText(txt)) return false;

      if (hasSbCode) {
        const distinctSbs = new Set((txt.match(/\bSB-\d{4}-\d{3,6}\b/gi) || []).map(s => s.toUpperCase()));
        if (distinctSbs.size > 1) return false;
        return true;
      }

      const lineCount = txt.split('\n').filter(l => l.trim()).length;
      if (lineCount < 5) return false;

      const hasOrderStructure =
        (
          txt.includes('ยอดรวมสุทธิ') ||
          /มัดจำ\s*:/.test(txt) ||
          /ยอดคงเหลือ\s*:/.test(txt) ||
          isDiySpecText(txt) ||
          /(?:^|\n)\s*=\s*[฿B]?\s*[\d,]+(?:\.\d+)?(?=\s|\.[-–—]|[-–—](?:\s|$)|บาท|$)/.test(txt) ||
          /\bSKU-\d+/i.test(txt) ||
          STANDALONE_BAHT_PRICE_MULTILINE_REGEX.test(txt)
        ) &&
        (
          txt.includes('ที่อยู่') ||
          /(?:ลูกค้า|ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:/.test(txt) ||
          /เลขที่จัดสเป[กค]/.test(txt) ||
          (
            /\b\d{5}\b/.test(txt) &&
            (
              /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|กรุงเทพ|กทม)/.test(txt) ||
              /(?:^|[\s\n])(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|Phone)\s*(?::|\s+0\d)/i.test(txt) ||
              /(?:^|\n)\s*(?:\d+\/\d+|(?:บ้าน)?เลขที่\s*\d|ห้อง\s*[\d/]+|หมู่(?:บ้าน)?\s*\d|อาคาร|คอนโด)/i.test(txt)
            )
          )
        );
      const hasPhone = Boolean(extractPhoneNumber(txt));
      return hasOrderStructure && hasPhone;
    }).map(n => n.el);

    if (candidates.length === 0) return [];

    // ระวังกรณีกล่องข้อความเดียว (เช่น โน้ตสีเหลืองใน Zaapi) แบ่งย่อยเป็นหลาย <div> ภายใน:
    // ถ้าตัวแม่มีเพียง 1 ออเดอร์ (ยอดรวมสุทธิ <= 1 ครั้ง และมีลูกอิสระไม่เกิน 1 อัน)
    // แต่ตัวแม่มีหัวข้อสเปก/รายการปรับแต่ง/รหัสคอมเซ็ต หรือจำนวนบรรทัดสินค้ามากกว่าตัวลูก ให้เก็บตัวแม่เต็มกล่องแทน
    const countItemLines = (txt) =>
      (txt.match(ITEM_LINE_COUNT_REGEX) || []).length;

    const leafBubbles = candidates.filter(el => {
      const childrenInCandidates = candidates.filter(other => other !== el && el.contains(other));
      if (childrenInCandidates.length === 0) return true;

      const elTxt = normalizeThai(el.innerText || '').trim();
      const totalCount = (elTxt.match(/ยอดรวมสุทธิ/g) || []).length;
      if (totalCount > 1) return false;

      // ถ้ามีลูกที่ไม่ซ้อนทับกันมากกว่า 1 อัน แปลว่าเป็น container รวมหลายออเดอร์
      const independentChildren = childrenInCandidates.filter(
        ch => !childrenInCandidates.some(other => other !== ch && other.contains(ch))
      );
      if (independentChildren.length > 1) return false;

      const childTxt = normalizeThai(independentChildren[0].innerText || '').trim();
      const parentHasMoreOrderContent =
        (isDiySpecText(elTxt) && !isDiySpecText(childTxt)) ||
        (elTxt.includes('รายการปรับแต่ง') && !childTxt.includes('รายการปรับแต่ง')) ||
        (Boolean(parseComsetCodeFromText(elTxt)) && !parseComsetCodeFromText(childTxt)) ||
        (Boolean(extractPhoneNumber(elTxt)) && !extractPhoneNumber(childTxt)) ||
        (countItemLines(elTxt) > countItemLines(childTxt));
      return parentHasMoreOrderContent;
    });

    // ตัดตัวลูกที่ซ้อนอยู่ใต้ตัวแม่ที่เราเลือกเก็บไว้แล้วออก
    const finalBubbles = leafBubbles.filter(
      el => !leafBubbles.some(other => other !== el && other.contains(el))
    );

    finalBubbles.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

    // รองรับเคสสเปก DIY ยาวมากจนแอดมินส่งแยกเป็น 2 กล่องติดกัน (กล่องบน: "สเปกจัดประกอบ DIY" + อะไหล่ 8 ชิ้น ไม่มีเบอร์/ยอดรวม, กล่องล่าง: อะไหล่ที่เหลือ + ยอดรวมสุทธิ + ข้อมูลลูกค้า)
    const allDomEls = Array.from(document.querySelectorAll('div, p, span'));
    const diyHeaderCandidates = allDomEls.filter(el => {
      if (finalBubbles.some(b => b === el || b.contains(el))) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 180 || r.height < 60) return false;
      if (!isInsideCenterChatPane(r, pane)) return false;

      const txt = normalizeThai(el.innerText || '').trim();
      if (!txt || txt.length > 3500) return false;
      if (/^You\s*:/.test(txt) || txt.includes('นก (แอดมิน)')) return false;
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
      if (txt.includes('ยอดรวมสุทธิ') || Boolean(extractPhoneNumber(txt))) return false;
      if (!isDiySpecText(txt)) return false;
      return countItemLines(txt) >= 2;
    });
    const diyHeaderLeaves = diyHeaderCandidates.filter(
      el => !diyHeaderCandidates.some(other => other !== el && el.contains(other))
    );

    const usedHeaderEls = new Set();

    return finalBubbles
      .map(el => {
        let text = normalizeThai(el.innerText || '');
        if (!text) return null;

        if (!isDiySpecText(text) && (countItemLines(text) >= 1 || /\bSB-\d{4}-\d{3,}\b/i.test(text))) {
          const curRect = el.getBoundingClientRect();
          const matchingHeaders = diyHeaderLeaves
            .filter(h => {
              if (usedHeaderEls.has(h) || h.contains(el) || el.contains(h)) return false;
              const hr = h.getBoundingClientRect();
              return hr.bottom <= curRect.top + 40 && hr.bottom >= curRect.top - 1200;
            })
            .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);

          if (matchingHeaders.length > 0) {
            const headerEl = matchingHeaders[0];
            usedHeaderEls.add(headerEl);
            const headerTxt = normalizeThai(headerEl.innerText || '').trim();
            if (headerTxt) {
              text = `${headerTxt}\n${text}`;
            }
          }
        }

        return { el, text };
      })
      .filter(Boolean);
  }

  function findAllOrderBubbleTexts() {
    return findAllOrderBubbleEntries().map(entry => entry.text);
  }

  // ==================== แยกรายการสินค้าแบบ Bullet และ อุปกรณ์เสริม (ซื้อเพิ่ม) ====================
  function extractBulletComponentsFromLines(lines) {
    const bulletItems = [];
    let sectionMode = 'NONE';
    let canAppend = false;

    for (const rawLine of (lines || [])) {
      const line = normalizeThai(rawLine).trim();
      if (!line) continue;

      if (/^-+$/.test(line)) {
        if (sectionMode === 'ADDON' && bulletItems.some(b => b.fromAddonSection)) {
          sectionMode = 'NONE';
        }
        canAppend = false;
        continue;
      }
      if (isDiySpecText(line)) {
        sectionMode = 'SPEC';
        canAppend = false;
        continue;
      }
      if (/^รายการปรับแต่ง\s*:?/i.test(line)) {
        sectionMode = 'UPGRADE';
        canAppend = false;
        continue;
      }
      if (/^อุปกรณ์เสริม(?:\s*\([^)]*\))?\s*:?/i.test(line)) {
        sectionMode = 'ADDON';
        canAppend = false;
        continue;
      }
      if (
        line.startsWith('ยอดรวมสุทธิ') ||
        line.startsWith('มัดจำ') ||
        line.startsWith('ยอดคงเหลือ') ||
        /^=\s*[฿B]?\s*[\d,]+/.test(line) ||
        /^(?:Size|ไซส์|ไซซ์)\s*:/i.test(line) ||
        /^(?:ลูกค้า|ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:/i.test(line) ||
        /^ที่อยู่/i.test(line) ||
        (!/^[•·∙●○▪▫‣⁃–—\-*+]/.test(line) && Boolean(extractPhoneNumber(line)))
      ) {
        break;
      }
      if (
        isZaapiUiMetaLine(line) ||
        /^เลขที่จัดสเป[กค]/i.test(line) ||
        /^ดูรูปภาพ/i.test(line) ||
        /^https?:\/\//i.test(line) ||
        /^เสื้อ(?:\s*:|\s|$|[A-Za-z0-9])/i.test(line)
      ) {
        canAppend = false;
        continue;
      }

      if (sectionMode === 'UPGRADE') {
        continue;
      }

      if (BULLET_PRICE_LINE_REGEX.test(line)) {
        bulletItems.push({ raw: line, fromAddonSection: sectionMode === 'ADDON' });
        canAppend = true;
      } else if (
        sectionMode === 'SPEC' &&
        (
          SPEC_BAHT_LINE_REGEX.test(line) ||
          /^[•·∙●○▪▫‣⁃]\s*[A-Za-z0-9\u0E00-\u0E7F]/.test(line)
        )
      ) {
        bulletItems.push({ raw: line, fromAddonSection: false });
        canAppend = true;
      } else if (
        sectionMode === 'ADDON' &&
        (
          ADDON_PRICE_LINE_REGEX.test(line) ||
          /^[•·∙●○▪▫‣⁃–—\-*+]\s*[A-Za-z0-9\u0E00-\u0E7F]/.test(line)
        )
      ) {
        bulletItems.push({ raw: line, fromAddonSection: true });
        canAppend = true;
      } else if (bulletItems.length > 0 && canAppend) {
        bulletItems[bulletItems.length - 1].raw += ' ' + line;
      }
    }

    const components = [];
    for (const entry of bulletItems) {
      const rawItem = entry.raw;
      const leadPriceMatch = rawItem.match(LEAD_BULLET_PRICE_CAPTURE_REGEX);
      const leadPriceStr = leadPriceMatch
        ? (leadPriceMatch[1] || leadPriceMatch[2] || leadPriceMatch[3] || leadPriceMatch[4] || '')
        : '';
      const lineTotalPrice = leadPriceStr ? (parseFloat(leadPriceStr.replace(/,/g, '')) || 0) : 0;

      let text = rawItem
        .replace(/^[•·∙●○▪▫‣⁃–—\-*+]\s*/, '')
        .replace(LEAD_PRICE_STRIP_REGEX, '')
        .replace(/×/g, 'x')
        .replace(/\s*\/\s*/g, '/')
        .replace(/(\[\s*[xX]?\s*\d+\s*ชิ้น)\s*\]/g, '$1]')
        .replace(/(\(\s*[xX]?\s*\d+\s*ชิ้น)\s*\)/g, '$1)')
        .replace(/\s{2,}/g, ' ')
        .trim();

      if (!text) continue;

      let quantity = 1;
      const qtyMatch = text.match(/\[\s*[xX]?\s*(\d+)\s*ชิ้น\s*\]|\(\s*[xX]?\s*(\d+)\s*ชิ้น\s*\)|(?:\s|^)[xX](\d+)\s*ชิ้น/);
      if (qtyMatch) {
        quantity = parseInt(qtyMatch[1] || qtyMatch[2] || qtyMatch[3], 10) || 1;
      }

      let unitPrice = 0;
      const unitPriceMatch = text.match(/\(\s*[฿B]?\s*([\d,]+(?:\.\d+)?)\s*\/\s*ชิ้น\s*\)/);
      if (unitPriceMatch) {
        unitPrice = parseFloat(unitPriceMatch[1].replace(/,/g, '')) || 0;
      } else if (lineTotalPrice > 0) {
        unitPrice = Math.round(lineTotalPrice / quantity);
      }

      const cleanProd = stripProductEmojis(stripZaapiUiMeta(
        text
          .replace(/\s*\[\s*[xX]?\s*\d+\s*ชิ้น\s*\]/g, '')
          .replace(/\s*\(\s*[xX]?\s*\d+\s*ชิ้น\s*\)/g, '')
          .replace(/\s*\(\s*[฿B]?\s*[\d,]+(?:\.\d+)?\s*\/\s*ชิ้น\s*\)/g, '')
          .replace(/\s*[xX]\d+\s*ชิ้น/g, '')
          .replace(/\(\s*ซื้อเพิ่ม\s*\)/gi, ' ')
          .replace(/\s*ซื้อเพิ่ม(?=\s|$|[\[(,.:;!?-])/gi, ' ')
          .replace(/\s+(?:ของแถม|แถมฟรี)$/i, '')
          .replace(/\s{2,}/g, ' ')
          .trim()
      ));

      if (!cleanProd) continue;
      if (/^(?:ค่าส่ง|ค่าจัดส่ง|ค่าขนส่ง|ค่าบริการจัดส่ง|shipping(?:\s*fee)?)(?:\s|$|:)/i.test(cleanProd)) {
        continue;
      }

      const prefixMatch = cleanProd.match(/^([A-Za-z0-9.\s]+?)(?:\s*\(|$)/);
      const rawPrefix = prefixMatch ? prefixMatch[1].trim() : cleanProd.split(/\s+/)[0];
      const sectionName = mapUpgradeCategoryToSection(rawPrefix);

      components.push({
        sectionName,
        productName: cleanProd,
        quantity,
        unitPrice,
        fromAddonSection: Boolean(entry.fromAddonSection)
      });
    }

    return components;
  }

  // ==================== แยกรายการปรับแต่ง (รองรับ "ทดแทน ..." ทั้งมี/ไม่มีลูกศร และ "+ราคา.- ... ซื้อเพิ่ม") ====================
  function extractUpgradesFromLines(lines) {
    const normLines = (lines || []).map(l => normalizeThai(l).trim()).filter(Boolean);
    const startIdx = normLines.findIndex(l => l.startsWith('รายการปรับแต่ง'));
    if (startIdx === -1) return [];

    const upgradeLines = [];
    for (let i = startIdx + 1; i < normLines.length; i++) {
      const line = normLines[i];
      if (
        line.startsWith('ยอดรวมสุทธิ') ||
        line.startsWith('มัดจำ') ||
        line.startsWith('ยอดคงเหลือ') ||
        line.startsWith('---') ||
        /^เลขที่จัดสเป[กค]/i.test(line) ||
        /^=\s*[฿B]?\s*[\d,]+/.test(line) ||
        /^(?:Size|ไซส์|ไซซ์)\s*:/i.test(line) ||
        isZaapiUiMetaLine(line) ||
        /^(?:ลูกค้า|ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:/i.test(line) ||
        /^อุปกรณ์เสริม(?:\s*\([^)]*\))?\s*:?/i.test(line) ||
        /^ที่อยู่/i.test(line) ||
        /^เสื้อ(?:\s*:|\s|$|[A-Za-z0-9])/i.test(line)
      ) {
        break;
      }
      upgradeLines.push(line);
    }

    const mergedItems = [];
    for (const line of upgradeLines) {
      const prevItem = mergedItems.length > 0 ? mergedItems[mergedItems.length - 1] : '';
      const prevLooksComplete = /(?:\(\s*(?:\d+\s*Y|LT)\s*\)|ซื้อเพิ่ม|ของแถม|แถมฟรี)\s*$/i.test(prevItem);
      const isThaiCategoryItem = /^[A-Z][A-Z0-9.\s/&-]{1,24}\s*\([^)]*[\u0E00-\u0E7F][^)]*\)/.test(line);
      const isGiftStartLine = /^(?:ของแถม|แถมฟรี|แถม)(?=[\s:]|$)/i.test(line);
      const isBuyMoreStartLine = /^ซื้อเพิ่ม\s*:?\s*(?:[+-]\s*[\d฿B]|฿\s*\d|[A-Z]{2,})/i.test(line);
      const isStandaloneGiftLine = prevLooksComplete && /\s+(?:ของแถม|แถมฟรี|ฟรี)\s*$/i.test(line);

      const isNewEntry =
        /^ทดแทน\s+/i.test(line) ||
        UPGRADE_NEW_ENTRY_PRICE_REGEX.test(line) ||
        /^[A-Za-z0-9.\s/()&\-\u0E00-\u0E7F]+\s*(?:→|->|=>)/.test(line) ||
        isThaiCategoryItem ||
        isGiftStartLine ||
        isBuyMoreStartLine ||
        isStandaloneGiftLine;

      if (isNewEntry) {
        mergedItems.push(line);
      } else if (mergedItems.length > 0) {
        mergedItems[mergedItems.length - 1] += ' ' + line;
      } else {
        mergedItems.push(line);
      }
    }

    const parsedUpgrades = [];
    for (const itemStr of mergedItems) {
      const isReplace = /^ทดแทน\s+/i.test(itemStr);
      const hasGiftMarker = /^(?:ของแถม|แถมฟรี|แถม)(?=[\s:]|$)/i.test(itemStr) || /\s+(?:ของแถม|แถมฟรี|ฟรี)\s*$/i.test(itemStr);
      const hasBuyMoreMarker = /ซื้อเพิ่ม/i.test(itemStr);
      const hasAddonSuffix = hasBuyMoreMarker || hasGiftMarker;
      const bodyStr = itemStr
        .replace(/^ทดแทน\s+/i, '')
        .replace(/^(?:ของแถม|แถมฟรี|แถม)\s*:?\s*/i, '')
        .replace(/^ซื้อเพิ่ม\s*:?\s*/i, '')
        .replace(/\(\s*ซื้อเพิ่ม\s*\)/gi, ' ')
        .replace(/\s*ซื้อเพิ่ม(?=\s|$|[\[(,.:;!?-])/gi, ' ')
        .replace(/\s+(?:ของแถม|แถมฟรี|ฟรี)\s*$/i, '')
        .replace(/\s{2,}/g, ' ')
        .trim();

      const extractUpgradeQty = (rawName) => {
        const normName = normalizeThai(rawName || '')
          .replace(/×/g, 'x')
          .replace(/\s*\/\s*/g, '/')
          .replace(/(\[\s*[xX]?\s*\d+\s*ชิ้น)\s*\]/g, '$1]')
          .replace(/(\(\s*[xX]?\s*\d+\s*ชิ้น)\s*\)/g, '$1)')
          .replace(/\s{2,}/g, ' ')
          .trim();
        let qty = 1;
        const qm = normName.match(/\[\s*[xX]?\s*(\d+)\s*ชิ้น\s*\]|\(\s*[xX]?\s*(\d+)\s*ชิ้น\s*\)|(?:\s|^)[xX](\d+)\s*ชิ้น/);
        if (qm) {
          qty = parseInt(qm[1] || qm[2] || qm[3], 10) || 1;
        }
        let explicitUnitPrice = 0;
        const upm = normName.match(/\(\s*[฿B]?\s*([\d,]+(?:\.\d+)?)\s*\/\s*ชิ้น\s*\)/);
        if (upm) {
          explicitUnitPrice = parseFloat(upm[1].replace(/,/g, '')) || 0;
        }
        const cleanedName = stripProductEmojis(normName
          .replace(/\s*\[\s*[xX]?\s*\d+\s*ชิ้น\s*\]/g, '')
          .replace(/\s*\(\s*[xX]?\s*\d+\s*ชิ้น\s*\)/g, '')
          .replace(/\s*\(\s*[฿B]?\s*[\d,]+(?:\.\d+)?\s*\/\s*ชิ้น\s*\)/g, '')
          .replace(/\s*[xX]\d+\s*ชิ้น/g, '')
          .replace(/\s{2,}/g, ' ')
          .trim());
        return { productName: cleanedName, quantity: qty, explicitUnitPrice };
      };

      const arrowMatch = bodyStr.match(UPGRADE_ARROW_REGEX);
      if (arrowMatch) {
        const numPart = arrowMatch[2] || arrowMatch[3] || arrowMatch[4] || arrowMatch[5] || '0';
        const rawPrice = ((arrowMatch[1] || '') + numPart).replace(/[^\d.-]/g, '');
        const priceDelta = isReplace ? 0 : (parseFloat(rawPrice) || 0);
        const rawCat = (arrowMatch[6] || '').trim();
        const sectionName = mapUpgradeCategoryToSection(rawCat);
        const { productName, quantity, explicitUnitPrice } = extractUpgradeQty(arrowMatch[7] || '');
        const unitPrice = isReplace
          ? 0
          : (explicitUnitPrice > 0
            ? explicitUnitPrice
            : (quantity > 1 ? Math.round(priceDelta / quantity) : priceDelta));

        if (sectionName && productName) {
          parsedUpgrades.push({
            rawCategory: rawCat,
            sectionName,
            priceDelta,
            unitPrice,
            productName,
            quantity,
            isReplace,
            isAddon: hasAddonSuffix
          });
        }
        continue;
      }

      const noArrowMatch = bodyStr.match(UPGRADE_NO_ARROW_REGEX);
      if (noArrowMatch) {
        const numPart = noArrowMatch[2] || noArrowMatch[3] || noArrowMatch[4] || noArrowMatch[5] || '0';
        const rawPrice = ((noArrowMatch[1] || '') + numPart).replace(/[^\d.-]/g, '');
        const priceDelta = isReplace ? 0 : (parseFloat(rawPrice) || 0);
        const { productName: rawProd, quantity, explicitUnitPrice } = extractUpgradeQty(noArrowMatch[6] || '');
        const unitPrice = isReplace
          ? 0
          : (explicitUnitPrice > 0
            ? explicitUnitPrice
            : (quantity > 1 ? Math.round(priceDelta / quantity) : priceDelta));

        let rawCat = '';
        let productName = rawProd;

        const bareCatMatch = isReplace
          ? rawProd.match(/^(GRAPHIC(?:S)?\s+CARD|POWER\s+SUPPLY|COOLING\s+SYSTEM|LIQUID\s+COOL(?:ER|ING)|MAINBOARD|MOTHERBOARD|MEMORY|STORAGE|MONITOR|ACCESSORY|HEATSINK|COOLER|COOLING|CASE|CPU|RAM|SSD|M\.2|HDD|MB|VGA|GPU|PSU|SINK|CS|HS|AIO|WC|MON|ACC|ซิงค์(?:ลม)?|ชุดน้ำ(?:ปิด|เปิด)?)(?::\s*|\s+[-–—]\s+|\s+)(?!\()(.+)$/i)
          : null;

        if (bareCatMatch) {
          rawCat = bareCatMatch[1].trim();
          productName = bareCatMatch[2].trim();
        } else {
          const prefixMatch = rawProd.match(/^([A-Za-z0-9.\s]+?)(?:\s*\(|$)/);
          rawCat = prefixMatch ? prefixMatch[1].trim() : rawProd.split(/\s+/)[0];
        }

        const sectionName = mapUpgradeCategoryToSection(rawCat);

        if (productName) {
          parsedUpgrades.push({
            rawCategory: rawCat,
            sectionName,
            priceDelta,
            unitPrice,
            productName,
            quantity,
            isReplace,
            isAddon: !isReplace || hasAddonSuffix
          });
        }
      }
    }

    return parsedUpgrades;
  }

  // ==================== แยกข้อมูลจากข้อความแชท ====================
  function extractChatOrderData(bubbleText) {
    if (!bubbleText) return null;

    const cleanBubble = normalizeThai(bubbleText);
    const vatSplit = cleanBubble.split(
      /\n\s*(?![^\n]*ไม่(?:เอา|รับ|ออก|ต้องการ))(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|(?:ส่วน)?(?:บิล)?ใบกำกับภาษี[^\n:：]{0,60}|VAT|TAX\s*INVOICE)(?:\s*[:：]?\s*\n|\s*[:：]\s*)/i
    );
    let mainPart = vatSplit[0] || cleanBubble;
    let vatPart = vatSplit.length > 1 ? vatSplit.slice(1).join('\n') : '';

    // กรณีลูกค้าส่งข้อมูลใบกำกับภาษีต่อท้ายที่อยู่จัดส่งโดยไม่มีหัวข้อ "ใบกำกับภาษี:"
    // เช่น ชื่อ/บริษัท -> (ที่อยู่ VAT) -> เลขประจำตัวผู้เสียภาษี 13 หลัก -> อีเมล -> บุคคลธรรมดา/นิติบุคคล
    if (!vatPart) {
      const rawLines = mainPart.split('\n');
      const STANDALONE_TAX_ID_RE = /^\s*(?:(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID)\s*[:：]?\s*)?\d(?:[- \t]?\d){12}\s*$/i;
      let shipMarkerIdx = -1;
      for (let i = 0; i < rawLines.length; i++) {
        const t = rawLines[i].trim();
        if (/^ที่อยู่\s*:/i.test(t) || (/\b\d{5}\b/.test(t) && /(?:ต\.|ตำบล|แขวง|อ\.|อำเภอ|เขต|จ\.|จังหวัด|กทม|กรุงเทพ)/.test(t))) {
          shipMarkerIdx = i;
          break;
        }
      }
      if (shipMarkerIdx !== -1) {
        let taxIdx = -1;
        for (let i = shipMarkerIdx + 1; i < rawLines.length; i++) {
          const t = rawLines[i].trim();
          if (!t) continue;
          if (/^-{3,}$/.test(t) || /^เลขที่จัดสเป[กค]/i.test(t) || /https?:\/\/admeta\.me/i.test(t)) break;
          if (STANDALONE_TAX_ID_RE.test(t)) {
            taxIdx = i;
            break;
          }
        }
        if (taxIdx !== -1) {
          const isPunctOnly = (s) => /^[\s|•·.,:;_\-–—/\\]+$/.test(s);
          const isStopLine = (s) =>
            /^ที่อยู่\s*:/i.test(s) ||
            /^ลูกค้า\s*:/i.test(s) ||
            /(?:ยอดรวมสุทธิ|มัดจำ|ยอดคงเหลือ)/i.test(s) ||
            /เพิ่มที่อยู่\s*สำหรับลูกค้ารายนี้/i.test(s) ||
            /^เ?สื้อ(?:\s*(?:ไซ[ซสคต]์|size))?/i.test(s) ||
            Boolean(extractPhoneNumber(s));

          let vatStartIdx = taxIdx;
          let seenVatAddr = false;
          for (let j = taxIdx - 1; j > shipMarkerIdx; j--) {
            const prev = rawLines[j].trim();
            if (!prev) {
              // อนุญาตข้ามบรรทัดว่าง 1 บรรทัดเหนือที่อยู่ VAT เพื่อเก็บชื่อผู้ขอ VAT (เช่น "ชนาพร ไตรโชค\n\n69/3 หมู่8...")
              const above = j - 1 > shipMarkerIdx ? rawLines[j - 1].trim() : '';
              if (seenVatAddr && above && !isStopLine(above) && !isPunctOnly(above)) {
                continue;
              }
              break;
            }
            if (isStopLine(prev)) break;
            if (isPunctOnly(prev)) {
              vatStartIdx = j;
              continue;
            }
            // ถ้าบรรทัดนี้เป็นรหัสไปรษณีย์ของที่อยู่จัดส่งบรรทัดต่อจาก "ที่อยู่:" (เช่นบรรทัดถัดจาก shipMarkerIdx) ให้หยุด
            if (j === shipMarkerIdx + 1 && /^\d{5}$/.test(prev)) break;
            vatStartIdx = j;
            const looksLikeAddr = /^\d+(?:\/\d+)?\s|หมู่|ม\.|ซ\.|ซอย|ถ\.|ถนน|ต\.|ตำบล|แขวง|อ\.|อำเภอ|เขต|จ\.|จังหวัด|\b\d{5}\b/.test(prev);
            if (looksLikeAddr) {
              seenVatAddr = true;
            } else {
              break;
            }
          }
          let vatEndIdx = rawLines.length;
          for (let k = taxIdx + 1; k < rawLines.length; k++) {
            const t = rawLines[k].trim();
            if (/^-{3,}$/.test(t) || /^เลขที่จัดสเป[กค]/i.test(t) || /ดูรูปภาพอุปกรณ์|https?:\/\/admeta\.me/i.test(t)) {
              vatEndIdx = k;
              break;
            }
          }
          vatPart = rawLines.slice(vatStartIdx, vatEndIdx).join('\n').trim();
          mainPart = [...rawLines.slice(0, vatStartIdx), ...rawLines.slice(vatEndIdx)].join('\n');
        }
      }
    }

    const POLITE_FILLER_LINE_REGEX =
      /^(?:ครับ|ค่ะ|คะ|นะครับ|นะคะ|จ้า|ขอบคุณครับ|ขอบคุณค่ะ|ขอบคุณมากครับ|ขอบคุณมากค่ะ|ครับผม)$/i;
    const LEADING_BULLET_LABEL_REGEX =
      /^[-–—•·∙●○▪▫*]\s*(?=(?:ลูกค้า|ชื่อลูกค้า|ชื่อจริง|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ\s*[:：]|ที่อยู่(?:ในการจัดส่ง|จัดส่ง)?|เบอร์โทรศัพท์|เบอร์โทรติดต่อ|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|T\.|Phone|เ?สื้อ|ไซ[ซสคต]์|Size|เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID))/i;

    const mainLines = mainPart
      .split('\n')
      .map(l => stripZaapiUiMeta(l).replace(LEADING_BULLET_LABEL_REGEX, '').trim())
      .filter(l =>
        l &&
        !isZaapiUiMetaLine(l) &&
        !isZaapiSystemNoiseText(l) &&
        !POLITE_FILLER_LINE_REGEX.test(l) &&
        !/^[\s|•·.,:;_\-–—/\\]+$/.test(l) &&
        !/^รบกวนลูกค้าแจ้งข้อมูลจัดส่ง/i.test(l) &&
        !isPlaceholderTemplateText(l)
      );
    const { contactName, channel } = extractChatHeaderInfo();

    const DIY_CORE_SECTIONS = new Set([
      'CPU',
      'MAINBOARD',
      'GRAPHIC CARD',
      'MEMORY',
      'STORAGE',
      'POWER SUPPLY',
      'CASE',
      'COOLING SYSTEM',
      'MONITOR'
    ]);

    const bulletComponents = extractBulletComponentsFromLines(mainLines);
    const hasCoreDiyComponents = bulletComponents.some(
      c => !c.fromAddonSection && DIY_CORE_SECTIONS.has(normalizeThai(c.sectionName || '').toUpperCase())
    );
    const topSectionEndIdx = mainLines.findIndex(l =>
      /^(?:ยอดรวมสุทธิ|มัดจำ|ยอดคงเหลือ|ที่อยู่)/i.test(l) ||
      /^=\s*[฿B]?\s*[\d,]+/.test(l) ||
      /^(?:ลูกค้า(?:\s*:|\s|$)|(?:ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:)/i.test(l) ||
      (!/^[•·∙●○▪▫‣⁃–—\-*+]/.test(l) && Boolean(extractPhoneNumber(l)))
    );
    const topSectionText = (topSectionEndIdx !== -1 ? mainLines.slice(0, topSectionEndIdx) : mainLines).join('\n');

    const sbCode = typeof extractSbCodeFromText === 'function'
      ? (extractSbCodeFromText(mainPart) || extractSbCodeFromText(cleanBubble))
      : ((mainPart.match(/\b(SB-\d{4}-\d{3,6})\b/i) || cleanBubble.match(/\b(SB-\d{4}-\d{3,6})\b/i))?.[1]?.toUpperCase() || '');

    const isDiyBuild =
      isDiySpecText(mainPart) ||
      (Boolean(sbCode) && hasCoreDiyComponents);
    const isNotebookOrder =
      !isDiyBuild && /(?:^|\n)\s*(?:NOTEBOOK|โน้ตบุ๊ค|โน๊ตบุ๊ค|LAPTOP)(?=[\s(:]|$)/i.test(topSectionText);
    const hasSkuSeparateMarker =
      /\bSKU-\d+/i.test(mainPart) &&
      !mainPart.includes('รายการปรับแต่ง') &&
      !/(?:COMSET|คอมเซ็ต|คอมเซต)/i.test(mainPart);
    const setCode = (isDiyBuild || isNotebookOrder || hasSkuSeparateMarker) ? '' : parseComsetCodeFromText(mainPart);
    const isSeparateItem = !isDiyBuild && (isNotebookOrder || hasSkuSeparateMarker || !setCode);

    const diyComponents = [];
    const separateItems = (isSeparateItem && bulletComponents.length > 0) ? bulletComponents : [];

    const allUpgrades = (!isDiyBuild && !isSeparateItem) ? extractUpgradesFromLines(mainLines) : [];
    const upgrades = allUpgrades.filter(u => !u.isAddon);
    const addonItems = allUpgrades
      .filter(u => u.isAddon)
      .map(u => {
        const qty = u.quantity || 1;
        const unitPrice = u.unitPrice != null
          ? u.unitPrice
          : (qty > 1 ? Math.round((u.priceDelta || 0) / qty) : (u.priceDelta || 0));
        return {
          sectionName: u.sectionName,
          productName: u.productName,
          quantity: qty,
          unitPrice
        };
      });

    if (isDiyBuild) {
      const groupBuckets = new Map();
      const forcedAddonIndices = new Set();

      bulletComponents.forEach((comp, idx) => {
        const sec = normalizeThai(comp.sectionName || '').toUpperCase();
        if (comp.fromAddonSection || !DIY_CORE_SECTIONS.has(sec)) {
          forcedAddonIndices.add(idx);
          return;
        }
        if (!groupBuckets.has(sec)) groupBuckets.set(sec, []);
        groupBuckets.get(sec).push({ comp, idx });
      });

      for (const entries of groupBuckets.values()) {
        if (entries.length <= 1) continue;
        const sortedByPrice = [...entries].sort((a, b) => {
          const priceA = Number(a.comp.unitPrice) || 0;
          const priceB = Number(b.comp.unitPrice) || 0;
          if (priceA !== priceB) return priceA - priceB;
          return a.idx - b.idx;
        });
        const keepInSlotIdx = sortedByPrice[0].idx;
        for (const entry of entries) {
          if (entry.idx !== keepInSlotIdx) {
            forcedAddonIndices.add(entry.idx);
          }
        }
      }

      bulletComponents.forEach((comp, idx) => {
        if (forcedAddonIndices.has(idx)) {
          addonItems.push({
            sectionName: comp.sectionName,
            productName: comp.productName,
            quantity: comp.quantity || 1,
            unitPrice: comp.unitPrice || 0
          });
        } else {
          diyComponents.push(comp);
        }
      });
    }

    if (!isDiyBuild && !isSeparateItem) {
      const normalizeAddonKey = (name) =>
        stripProductEmojis(normalizeThai(name || ''))
          .toLowerCase()
          .replace(/×/g, 'x')
          .replace(/\s*\/\s*/g, '/')
          .replace(/\s+/g, ' ')
          .trim();

      const seenAddonKeys = new Set(
        addonItems.map(item => normalizeAddonKey(item.productName)).filter(Boolean)
      );

      const sectionAddons = bulletComponents.filter(c => c.fromAddonSection);
      for (const comp of sectionAddons) {
        const key = normalizeAddonKey(comp.productName);
        if (!key || seenAddonKeys.has(key)) continue;
        seenAddonKeys.add(key);
        addonItems.push({
          sectionName: comp.sectionName,
          productName: comp.productName,
          quantity: comp.quantity || 1,
          unitPrice: comp.unitPrice || 0,
          fromAddonSection: true
        });
      }
    }

    if (addonItems.length > 1) {
      addonItems
        .map((item, idx) => ({ item, idx, priority: getAddonSortPriority(item) }))
        .sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.idx - b.idx))
        .forEach((entry, i) => {
          addonItems[i] = entry.item;
        });
    }

    const upgradesTotal = upgrades.reduce((sum, u) => sum + (u.priceDelta || 0), 0);
    const addonTotal = addonItems.reduce(
      (sum, item) => sum + ((Number(item.unitPrice) || 0) * (Number(item.quantity) || 1)),
      0
    );

    let baseSetPrice = 0;
    if (!isDiyBuild && !isSeparateItem) {
      const adjustIdx = mainLines.findIndex(l => l.startsWith('รายการปรับแต่ง'));
      const totalLineIdx = mainLines.findIndex(l => l.includes('ยอดรวมสุทธิ'));
      const searchEnd = adjustIdx !== -1 ? adjustIdx : (totalLineIdx !== -1 ? totalLineIdx : mainLines.length);

      for (let i = 0; i < searchEnd; i++) {
        const bm = matchStandaloneBahtPrice(mainLines[i]);
        if (bm) {
          baseSetPrice = bm.value;
          break;
        }
      }
    }

    let productName = '';
    if (isSeparateItem) {
      const skuIdx = mainLines.findIndex(l => /^(?:รหัสสินค้า\s*:?\s*)?SKU-/i.test(l) || /^รหัสสินค้า\s*:/i.test(l));
      const priceIdx = mainLines.findIndex(l => STANDALONE_BAHT_PRICE_REGEX.test(l));
      const endIdx = (skuIdx !== -1 && (priceIdx === -1 || skuIdx < priceIdx)) ? skuIdx : priceIdx;

      let singleUnitPrice = 0;
      if (priceIdx !== -1) {
        const pm = matchStandaloneBahtPrice(mainLines[priceIdx]);
        if (pm) singleUnitPrice = pm.value;
      }

      if (endIdx > 0) {
        const prodLines = [];
        for (let i = 0; i < endIdx; i++) {
          const line = mainLines[i];
          if (
            isZaapiUiMetaLine(line) ||
            /^[A-Z]{1,4}\d{7,}$/i.test(line) ||
            /^รหัสสินค้า\s*:/i.test(line) ||
            BULLET_PRICE_LINE_REGEX.test(line)
          ) {
            continue;
          }
          prodLines.push(line);
        }
        productName = stripZaapiUiMeta(prodLines.join(' ').replace(/×/g, 'x').replace(/\s{2,}/g, ' ').trim());
      }
      if (productName) {
        const normMainKey = normalizeThai(productName).toLowerCase().replace(/\s+/g, ' ').trim();
        const alreadyInSeparate = separateItems.some(
          item => normalizeThai(item.productName || '').toLowerCase().replace(/\s+/g, ' ').trim() === normMainKey
        );
        if (!alreadyInSeparate) {
          separateItems.unshift({ productName, quantity: 1, unitPrice: singleUnitPrice });
        }
      }
    }

    let netTotalNum = 0;
    const totalLine = mainLines.find(l => l.includes('ยอดรวมสุทธิ'));
    if (totalLine) {
      const tm = totalLine.match(/[\d,]+(?:\.\d+)?/);
      if (tm) netTotalNum = parseFloat(tm[0].replace(/,/g, '')) || 0;
    }

    if (!netTotalNum) {
      const eqMatch = mainPart.match(/(?:^|\n)\s*=\s*[฿B]?\s*([\d,]+(?:\.\d+)?)/);
      if (eqMatch) {
        netTotalNum = parseFloat(eqMatch[1].replace(/,/g, '')) || 0;
      } else if (baseSetPrice > 0) {
        netTotalNum = baseSetPrice + upgradesTotal + addonTotal;
      } else if (isSeparateItem && separateItems.length > 0) {
        netTotalNum = separateItems.reduce(
          (sum, item) => sum + ((Number(item.unitPrice) || 0) * (Number(item.quantity) || 1)),
          0
        );
      } else if (isDiyBuild) {
        const diySum = diyComponents.reduce(
          (sum, item) => sum + ((Number(item.unitPrice) || 0) * (Number(item.quantity) || 1)),
          0
        );
        netTotalNum = diySum + addonTotal;
      }

      if (!netTotalNum) {
        const standalonePriceLine = mainLines.find(l => STANDALONE_BAHT_PRICE_REGEX.test(l));
        const pm = standalonePriceLine ? matchStandaloneBahtPrice(standalonePriceLine) : null;
        if (pm) netTotalNum = pm.value;
      }
    }

    let depositAmount = '';
    let codAmount = '0';
    const DEPOSIT_LINE_RE = /^(?:จ่ายมัดจำ|โอนมัดจำ|มัดจำ)(?:\s*[:：=]|\s+|\s*฿|\s*\d)/i;
    const REMAIN_LINE_RE = /^(?:ยอดคงเหลือ|คงเหลือ|เก็บเงินปลายทาง|เก็บปลายทาง|ชำระเงินปลายทาง|ชำระปลายทาง|จ่ายเงินปลายทาง|จ่ายปลายทาง|ปลายทาง|COD)(?:\s*[:：=]|\s+|\s*฿|\s*\d)/i;
    const depositLine = mainLines.find(l => DEPOSIT_LINE_RE.test(l) && /\d/.test(l));
    const remainLine = mainLines.find(l => REMAIN_LINE_RE.test(l) && /\d/.test(l));

    if (depositLine) {
      const dm = depositLine.match(/[\d,]+(?:\.\d+)?/);
      if (dm) depositAmount = dm[0].trim();
    }
    if (remainLine) {
      const rm = remainLine.match(/[\d,]+(?:\.\d+)?/);
      if (rm) codAmount = rm[0].trim();
    }

    const totalAmount = netTotalNum > 0 ? formatNumberWithCommas(netTotalNum) : '';
    const hasCodMarker = /(?:เก็บเงินปลายทาง|เก็บปลายทาง|ชำระเงินปลายทาง|ชำระปลายทาง|จ่ายเงินปลายทาง|จ่ายปลายทาง|\bCOD\b)/i.test(mainPart);
    const hasPaidMarker = /(?:โอนแล้ว|ชำระแล้ว|จ่ายแล้ว|โอนเต็มจำนวน|ชำระเต็มจำนวน)/i.test(mainPart);

    if (!depositAmount) {
      if (remainLine) {
        const codNum = parseFloat(String(codAmount).replace(/,/g, '')) || 0;
        depositAmount = netTotalNum > 0
          ? formatNumberWithCommas(Math.max(0, netTotalNum - codNum))
          : '0';
      } else if (hasCodMarker && !hasPaidMarker) {
        depositAmount = '0';
        codAmount = totalAmount || '0';
      } else {
        depositAmount = totalAmount;
      }
    } else if (!remainLine && netTotalNum > 0) {
      const depNum = parseFloat(String(depositAmount).replace(/,/g, '')) || 0;
      codAmount = formatNumberWithCommas(Math.max(0, netTotalNum - depNum));
    }

    const rawShirtLine = mainLines.find(l => /^เ?สื้อ(?:\s*(?:ไซ[ซสคต]์|size)|:|\s|$|[A-Za-z0-9])/i.test(l)) || '';
    let shirtItem = normalizeThai(rawShirtLine.trim()).replace(/^สื้อ/, 'เสื้อ');
    if (!shirtItem) {
      const sizeLine = mainLines.find(l => /^(?:Size|ไซ[ซสคต]์)\s*:\s*([A-Za-z0-9]+)$/i.test(l));
      const sizeMatch = sizeLine ? sizeLine.match(/^(?:Size|ไซ[ซสคต]์)\s*:\s*([A-Za-z0-9]+)$/i) : null;
      if (sizeMatch && sizeMatch[1]) {
        shirtItem = `เสื้อ : ${sizeMatch[1].toUpperCase()}`;
      }
    }
    if (!shirtItem) {
      const templateShirtLine = mainLines.find(
        l =>
          !/S\s*\/\s*M\s*\/\s*L/i.test(l) &&
          /(?:เ?สื้อ|ไซ[ซสคต]์|size)[^\n]{0,35}\(\s*(?:5XL|4XL|3XL|2XL|XL|XS|[SML])\s*\)/i.test(l)
      );
      const tsm = templateShirtLine
        ? templateShirtLine.match(/\(\s*(5XL|4XL|3XL|2XL|XL|XS|[SML])\s*\)/i)
        : null;
      if (tsm && tsm[1]) {
        shirtItem = `เสื้อ : ${tsm[1].toUpperCase()}`;
      }
    }

    const isFinancialOrMetaLine = (l) =>
      /^(?:ยอดรวมสุทธิ|จ่ายมัดจำ|โอนมัดจำ|มัดจำ|ยอดคงเหลือ|คงเหลือ|เก็บเงินปลายทาง|เก็บปลายทาง|ปลายทาง|COD\b|เ?สื้อ(?:\s*(?:ไซ(?:[ซสคต]์?)?|size)|:|\s|$)|เลขที่จัดสเป[กค]|รายการปรับแต่ง|อุปกรณ์เสริม|SKU-|Size\s*:|ไซ(?:[ซสคต]์?)?\s*:|ซื้อเครื่องประกอบแจ้งไซ(?:[ซสคต]์?)?|รบกวนลูกค้าแจ้งข้อมูลจัดส่ง)/i.test(l) ||
      /^=\s*[฿B]?\s*[\d,]+/.test(l) ||
      (BULLET_PRICE_LINE_REGEX.test(l) && !/(?:หมู่|ซอย|ถนน|ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|\b\d{5}\b)/.test(l));

    const CUSTOMER_LABEL_MATCH_REGEX =
      /^(?:ลูกค้า(?:\s*:|\s|$)|(?:ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:)/i;
    const CUSTOMER_LABEL_STRIP_REGEX =
      /^(?:[-–—•·∙●○▪▫*]\s*)?(?:ข้อมูลติดต่อ\s*)?(?:ลูกค้า|ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)(?:\s*[:：]\s*|\s+|$)/i;
    const LABELED_PHONE_LINE_REGEX =
      /^(?:[-–—•·∙●○▪▫*]\s*)?(?:เบอร์?โทรศัพท์|เบอร์?โทรติดต่อ|เบอร์?โทร\.?|เบอร์?ติดต่อ|เบอร์?มือถือ|เบอร์?|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|T\.|Phone)\s*[:：]?/i;
    const STANDALONE_POSTAL_LINE_REGEX =
      /^(?:(?:รหัสไปรษณีย์|ปณ\.?)\s*[:：]?\s*)?(\d{5})(?:\s*(?:ครับ|ค่ะ|คะ|นะครับ|นะคะ|จ้า|ครับผม))?$/i;

    const isStandalonePostalLine = (line) => STANDALONE_POSTAL_LINE_REGEX.test(normalizeThai(line || '').trim());

    const isAddressLikeLine = (line) => {
      const s = normalizeThai(line || '').trim();
      if (!s) return false;
      return (
        /^ที่อยู่/i.test(s) ||
        /(?:ตำบล|แขวง|(?:^|[\s,0-9])ต\.|อำเภอ|เขต|(?:^|[\s,0-9])อ\.|จังหวัด|(?:^|[\s,0-9])จ\.|รหัสไปรษณีย์|\b\d{5}\b)/.test(s) ||
        Boolean(IHC.thaiAddressDb?.isKnownThaiAdminPlace?.(s))
      );
    };

    const isStreetLikeLine = (line) => {
      const s = normalizeThai(line || '').trim();
      if (!s) return false;
      return (
        /^(?:[-–—•·∙●○▪▫*]\s*)?(?:(?:จัด)?ส่ง\s*)?\d+(?:\/\d+)?(?:\s+|[\u0E00-\u0E7F]|$)/.test(s) ||
        /(?:บ้านเลขที่|เลขที่\s*\d|หมู่บ้าน|หมู่\s*\d|ซอย|(?:\s|^)ซ\.|ถนน|(?:\s|^)ถ\.|อาคาร|คอนโด|แฟลต|flat\b|อพาร์ตเมนต์|อพาร์ทเม้นท์|หอพัก|ห้อง\s*[A-Za-z0-9]|ชั้น\s*[A-Za-z0-9]|ตึก)/i.test(s)
      );
    };

    const isPlaceNameLine = (line) => {
      const s = normalizeThai(line || '').trim();
      if (!s) return false;
      return /^(?:ร้าน|ห้าง|ตลาด|คลินิก|โรงเรียน|โรงพยาบาล|วัด|ปั๊ม|อู่|ฟาร์ม|สำนักงาน|ศูนย์|สถานี)/.test(s);
    };

    const isNonNameLine = (line) => {
      const s = normalizeThai(line || '').trim();
      if (!s) return true;
      return (
        isFinancialOrMetaLine(s) ||
        POLITE_FILLER_LINE_REGEX.test(s) ||
        /^เ?สื้อ(?:\s*(?:ไซ[ซสคต]์|size)|:|\s|$|[A-Za-z0-9])/i.test(s) ||
        /^จัดส่ง\s*:?$/i.test(s) ||
        /^ที่อยู่ในการจัดส่ง\s*:?$/i.test(s) ||
        /^-+$/.test(s) ||
        STANDALONE_BAHT_PRICE_REGEX.test(s) ||
        s.includes('ยอดรวมสุทธิ') ||
        isAddressLikeLine(s) ||
        LABELED_PHONE_LINE_REGEX.test(s)
      );
    };

    let phone = '';
    let firstName = '';
    let lastName = '';
    let addrLines = [];

    const assignCustomerName = (rawName) => {
      let cleaned = stripPhoneFromText(
        (rawName || '')
          .replace(CUSTOMER_LABEL_STRIP_REGEX, '')
          .replace(/(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|โทรศัพท์|โทร\.?|ที่อยู่(?:จัดส่ง)?)\s*[:：]?.*$/i, '')
      )
        .replace(/[\u200B-\u200D\uFEFF|*~^•▪▫●○→←…_#]+/g, ' ')
        .replace(/\(\s*\)|\[\s*\]|\{\s*\}/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      if (/^ชื่อ[\u0E00-\u0E7F]{2,}/.test(cleaned)) {
        cleaned = cleaned.replace(/^ชื่อ/, '').trim();
      }
      if (!cleaned || LABELED_PHONE_LINE_REGEX.test(cleaned)) return false;
      if (isCompanyEntityName(cleaned)) {
        firstName = cleaned;
        lastName = '';
      } else {
        const nameParts = splitThaiPersonName(cleaned);
        firstName = nameParts.firstName;
        lastName = nameParts.lastName;
      }
      return true;
    };

    const findCustomerNameAbove = (idx) => {
      for (let i = idx - 1; i >= Math.max(0, idx - 3); i--) {
        const candidate = mainLines[i];
        if (/^จัดส่ง\s*:?$/i.test(candidate) || /^ที่อยู่ในการจัดส่ง\s*:?$/i.test(candidate)) {
          continue;
        }
        if (isNonNameLine(candidate)) break;
        return i;
      }
      return -1;
    };

    const extractNameAndAddressBeforePhone = (phoneIdx, includePhoneLineInAddr = false) => {
      const shipHeaderIdx = mainLines.findIndex(l => l.includes('ที่อยู่ในการจัดส่ง'));
      const afterPhoneLines = mainLines
        .slice(phoneIdx + 1)
        .map(l => stripPhoneFromText(l))
        .filter(Boolean);

      if (shipHeaderIdx !== -1 && shipHeaderIdx + 1 < phoneIdx) {
        const nameLineIdx = shipHeaderIdx + 1;
        assignCustomerName(mainLines[nameLineIdx]);
        const endSlice = includePhoneLineInAddr ? mainLines.length : phoneIdx;
        addrLines = [
          ...mainLines.slice(nameLineIdx + 1, endSlice),
          ...(includePhoneLineInAddr ? [] : mainLines.slice(phoneIdx + 1))
        ]
          .map(l => stripPhoneFromText(l))
          .filter(Boolean);
        return;
      }

      // 1) หากมีบรรทัดขึ้นต้นด้วย "ที่อยู่" อยู่ก่อน phoneIdx (รองรับที่อยู่หลายบรรทัด)
      let explicitAddrIdx = -1;
      for (let i = includePhoneLineInAddr ? phoneIdx : phoneIdx - 1; i >= 0; i--) {
        if (/^ที่อยู่(?!ในการจัดส่ง)/i.test(mainLines[i])) {
          explicitAddrIdx = i;
          break;
        }
        if (isFinancialOrMetaLine(mainLines[i]) || /^เสื้อ(?:\s*:|\s|$|[A-Za-z0-9])/i.test(mainLines[i])) {
          break;
        }
      }

      if (explicitAddrIdx !== -1) {
        const nameLineIdx = findCustomerNameAbove(explicitAddrIdx);
        if (nameLineIdx !== -1) {
          assignCustomerName(mainLines[nameLineIdx]);
        }
        const addrSlice = includePhoneLineInAddr
          ? mainLines.slice(explicitAddrIdx)
          : [...mainLines.slice(explicitAddrIdx, phoneIdx), ...mainLines.slice(phoneIdx + 1)];
        addrLines = addrSlice.map(l => stripPhoneFromText(l)).filter(Boolean);
        return;
      }

      // 2) กรณีที่อยู่อยู่หลังบรรทัดเบอร์โทร (เช่น ชื่อ -> เบอร์โทร : ... -> ที่อยู่ ...)
      if (!includePhoneLineInAddr && afterPhoneLines.some(l => isAddressLikeLine(l) && !isStandalonePostalLine(l))) {
        const nameLineIdx = findCustomerNameAbove(phoneIdx);
        if (nameLineIdx !== -1) {
          assignCustomerName(mainLines[nameLineIdx]);
        }
        addrLines = afterPhoneLines;
        return;
      }

      // 3) ไล่ย้อนขึ้นไปหาจุดเริ่มของที่อยู่ (รองรับที่อยู่ไม่ติดป้ายหลายบรรทัด)
      let addrStartIdx = phoneIdx;
      for (let i = phoneIdx - 1; i >= 0; i--) {
        const line = mainLines[i];
        if (POLITE_FILLER_LINE_REGEX.test(line)) {
          continue;
        }
        if (
          isFinancialOrMetaLine(line) ||
          /^เ?สื้อ(?:\s*(?:ไซ[ซสคต]์|size)|:|\s|$|[A-Za-z0-9])/i.test(line) ||
          /^จัดส่ง\s*:?$/i.test(line) ||
          STANDALONE_BAHT_PRICE_REGEX.test(line) ||
          line.includes('ยอดรวมสุทธิ')
        ) {
          break;
        }
        const hasPersonNameDirectlyAbove =
          i > 0 &&
          !isNonNameLine(mainLines[i - 1]) &&
          !isCompanyEntityName(mainLines[i - 1]) &&
          !isPlaceNameLine(mainLines[i - 1]) &&
          !/[:：]\s*$/.test(mainLines[i - 1]) &&
          !/^(?:ข้อมูลลูกค้า|ผู้รับ|ลูกค้า|ที่อยู่)\b/i.test(mainLines[i - 1]) &&
          mainLines[i - 1].length <= 50;
        if (
          isAddressLikeLine(line) ||
          isStreetLikeLine(line) ||
          (isPlaceNameLine(line) && findCustomerNameAbove(i) !== -1) ||
          (isCompanyEntityName(line) && hasPersonNameDirectlyAbove)
        ) {
          addrStartIdx = i;
          continue;
        }
        break;
      }

      if (!includePhoneLineInAddr && addrStartIdx === phoneIdx && phoneIdx >= 2) {
        addrStartIdx = phoneIdx - 1;
      }

      const nameLineIdx = findCustomerNameAbove(addrStartIdx);
      if (nameLineIdx !== -1) {
        assignCustomerName(mainLines[nameLineIdx]);
      }

      const addrSlice = includePhoneLineInAddr
        ? mainLines.slice(addrStartIdx)
        : [...mainLines.slice(addrStartIdx, phoneIdx), ...mainLines.slice(phoneIdx + 1)];
      addrLines = addrSlice.map(l => stripPhoneFromText(l)).filter(Boolean);
    };

    const customerLabelIdx = mainLines.findIndex(l => CUSTOMER_LABEL_MATCH_REGEX.test(l));

    if (customerLabelIdx !== -1) {
      const customerBlockLines = mainLines.slice(customerLabelIdx);
      phone = extractPhoneNumber(customerBlockLines.join('\n'));
      let addrStartIdx = customerLabelIdx + 1;
      const assignedOnLabelLine = assignCustomerName(mainLines[customerLabelIdx]);
      if (
        !assignedOnLabelLine &&
        customerLabelIdx + 1 < mainLines.length &&
        !isNonNameLine(mainLines[customerLabelIdx + 1])
      ) {
        if (assignCustomerName(mainLines[customerLabelIdx + 1])) {
          addrStartIdx = customerLabelIdx + 2;
        }
      }
      const afterLabelLines = mainLines
        .slice(addrStartIdx)
        .map(l => stripPhoneFromText(l))
        .filter(Boolean);
      const hasAddrAfterLabel = afterLabelLines.some(l => isAddressLikeLine(l) || isStreetLikeLine(l));
      if (!hasAddrAfterLabel && customerLabelIdx > 0) {
        const beforeAddrLines = [];
        for (let i = customerLabelIdx - 1; i >= 0; i--) {
          const line = mainLines[i];
          if (
            isFinancialOrMetaLine(line) ||
            /^เสื้อ(?:\s*:|\s|$|[A-Za-z0-9])/i.test(line) ||
            /^จัดส่ง\s*:?$/i.test(line) ||
            STANDALONE_BAHT_PRICE_REGEX.test(line) ||
            line.includes('ยอดรวมสุทธิ')
          ) {
            break;
          }
          if (isAddressLikeLine(line) || isStreetLikeLine(line)) {
            beforeAddrLines.unshift(stripPhoneFromText(line));
            continue;
          }
          break;
        }
        addrLines = [...beforeAddrLines.filter(Boolean), ...afterLabelLines];
      } else {
        addrLines = afterLabelLines;
      }
    } else {
      let phoneIdx = -1;
      for (let i = 0; i < mainLines.length; i++) {
        const line = mainLines[i];
        if (isFinancialOrMetaLine(line)) continue;
        if (extractPhoneNumber(line)) {
          phoneIdx = i;
          break;
        }
      }

      if (phoneIdx !== -1) {
        const phoneLine = mainLines[phoneIdx];
        phone = extractPhoneNumber(phoneLine);

        const isLabeledPhoneLine = LABELED_PHONE_LINE_REGEX.test(phoneLine);

        if (isLabeledPhoneLine) {
          extractNameAndAddressBeforePhone(phoneIdx, false);
        } else {
          const looksLikeAddressLine =
            /^ที่อยู่/i.test(phoneLine) ||
            isAddressLikeLine(stripPhoneFromText(phoneLine));

          if (looksLikeAddressLine) {
            extractNameAndAddressBeforePhone(phoneIdx, true);
          } else {
            let nameCandidate = stripPhoneFromText(phoneLine);
            // ข้ามชื่อเล่นในวงเล็บท้ายเบอร์โทร เช่น "094-6476235 (โจ้)" เพื่อไปดึงชื่อจริงด้านบน
            if (/^\([^)]{1,30}\)$/.test(nameCandidate)) {
              nameCandidate = '';
            }
            let nameLineIdx = phoneIdx;
            const afterPhoneLines = mainLines
              .slice(phoneIdx + 1)
              .map(l => stripPhoneFromText(l))
              .filter(Boolean);
            const hasAddressAfterPhone = afterPhoneLines.some(
              l => (isAddressLikeLine(l) || isStreetLikeLine(l)) && !isStandalonePostalLine(l)
            );

            if (
              !nameCandidate &&
              !hasAddressAfterPhone &&
              phoneIdx > 0 &&
              (isAddressLikeLine(mainLines[phoneIdx - 1]) || isStreetLikeLine(mainLines[phoneIdx - 1]))
            ) {
              extractNameAndAddressBeforePhone(phoneIdx, false);
            } else {
              if (!nameCandidate && phoneIdx > 0) {
                const prevLine = mainLines[phoneIdx - 1].trim();
                if (!isNonNameLine(prevLine)) {
                  nameCandidate = prevLine;
                  nameLineIdx = phoneIdx - 1;
                }
              }

              assignCustomerName(nameCandidate);
              if (!hasAddressAfterPhone && nameLineIdx > 0) {
                const beforeNameAddrLines = [];
                for (let i = nameLineIdx - 1; i >= 0; i--) {
                  const line = mainLines[i];
                  if (
                    isFinancialOrMetaLine(line) ||
                    /^เสื้อ(?:\s*:|\s|$|[A-Za-z0-9])/i.test(line) ||
                    /^จัดส่ง\s*:?$/i.test(line) ||
                    STANDALONE_BAHT_PRICE_REGEX.test(line) ||
                    line.includes('ยอดรวมสุทธิ')
                  ) {
                    break;
                  }
                  if (isAddressLikeLine(line) || isStreetLikeLine(line)) {
                    beforeNameAddrLines.unshift(stripPhoneFromText(line));
                    continue;
                  }
                  break;
                }
                addrLines = beforeNameAddrLines.length > 0
                  ? [...beforeNameAddrLines.filter(Boolean), ...afterPhoneLines]
                  : afterPhoneLines;
              } else {
                addrLines = afterPhoneLines;
              }
            }
          }
        }
      }
    }

    const cleanShippingAddrLines = addrLines.filter(
      l =>
        !/^-{3,}$/.test(l.trim()) &&
        !/^เลขที่จัดสเป[กค]/i.test(l.trim()) &&
        !/^SB-\d{4}-\d{3,6}$/i.test(l.trim()) &&
        !/^(?:Location|พิกัด|แผนที่)\s*[:：]/i.test(l.trim()) &&
        !/^ซื้อเครื่องประกอบแจ้งไซ[ซสคต]์/i.test(l.trim()) &&
        !/^รบกวนลูกค้าแจ้งข้อมูลจัดส่ง/i.test(l.trim()) &&
        !/ดูรูปภาพอุปกรณ์|https?:\/\/admeta\.me/i.test(l)
    );
    const shippingAddr = extractAddressParts(cleanShippingAddrLines);

    let vat = { hasVat: false };
    if (
      vatPart ||
      /(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID)/i.test(cleanBubble)
    ) {
      const vatLines = (vatPart || '')
        .split('\n')
        .map(l => stripZaapiUiMeta(l))
        .filter(
          l =>
            l &&
            !isZaapiUiMetaLine(l) &&
            !isZaapiSystemNoiseText(l) &&
            !/^[\s|•·.,:;_\-–—/\\]+$/.test(l) &&
            !/^-+$/.test(l) &&
            !/^เลขที่จัดสเป[กค]/i.test(l) &&
            !/ดูรูปภาพอุปกรณ์|https?:\/\/admeta\.me/i.test(l)
        );

      const taxSource = vatPart || cleanBubble;
      const TAX_ID_LABEL_REGEX = /(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID)/i;
      const TAX_ID_NUMBER_REGEX = /(?:^|[^\d])(\d(?:[- \t]?\d){12})(?!\d)/;
      const labeledTaxLine = taxSource
        .split('\n')
        .find(line => TAX_ID_LABEL_REGEX.test(line) && TAX_ID_NUMBER_REGEX.test(line));
      const taxIdMatch = labeledTaxLine
        ? labeledTaxLine.match(TAX_ID_NUMBER_REGEX)
        : taxSource.match(TAX_ID_NUMBER_REGEX);
      const rawTaxId = taxIdMatch ? taxIdMatch[1] : '';
      const taxId = rawTaxId ? rawTaxId.replace(/[- \t]/g, '') : '';

      const email = extractEmailAddress
        ? (extractEmailAddress(vatPart || '') || extractEmailAddress(cleanBubble))
        : ((vatPart || cleanBubble).match(/\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/)?.[1] || '');

      const vatPhone = extractPhoneNumber(vatPart || '');

      const firstVatLine = vatLines[0] || '';
      let firstVatEntityCandidate = stripPhoneFromText(firstVatLine);
      if (taxId) firstVatEntityCandidate = firstVatEntityCandidate.replace(taxId, ' ');
      if (rawTaxId) firstVatEntityCandidate = firstVatEntityCandidate.replace(rawTaxId, ' ');
      firstVatEntityCandidate = firstVatEntityCandidate
        .replace(/(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID)\s*[:：]?\s*/gi, ' ')
        .replace(/^ชื่อ\s*[:：]?\s*/i, '')
        .replace(/\s{2,}/g, ' ')
        .trim();

      const hasEntityLine =
        !!firstVatLine &&
        !/^(?:ที่อยู่|เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID|โทร|เบอร์)/i.test(firstVatLine) &&
        (!email || !firstVatLine.includes(email)) &&
        Boolean(firstVatEntityCandidate);

      const rawEntityLine = hasEntityLine ? firstVatEntityCandidate : '';
      const hasJuristicTaxId = /^0\d{12}$/.test(taxId);
      const hasJuristicKeyword =
        /(?:บริษัท|บจก\.?|บมจ\.?|จำกัด|ห้างหุ้นส่วน|หจก\.?|มูลนิธิ|สมาคม|สหกรณ์|โรงเรียน|วิทยาลัย|มหาวิทยาลัย|สถาบัน|โรงพยาบาล|องค์การ|สำนักงาน|เทศบาล|อบต\.?|อบจ\.?|กรม|กระทรวง|วัด|คลินิก|การไฟฟ้า|การประปา|ธนาคาร|สำนักงานใหญ่|\(\s*สาขา[^)]*\)|สาขา\s*\d+)/i.test(rawEntityLine) ||
        /\b(?:co\.?,?\s*ltd\.?|ltd\.?|limited|inc\.?|corp\.?|corporation|plc\.?|llc|lp)\b/i.test(rawEntityLine);
      const hasExplicitJuristicLine = vatLines.some(l => /^นิติบุคคล$/i.test(l.trim()));
      const isJuristic = Boolean(hasJuristicTaxId || hasJuristicKeyword || hasExplicitJuristicLine);

      let companyName = rawEntityLine;
      let branch = '';
      let standaloneBranchLineIdx = -1;

      const branchMatch = rawEntityLine.match(/(\(\s*สำนักงานใหญ่\s*\)|สำนักงานใหญ่|\(\s*สาขา[^)]*\)|สาขา(?:ที่)?\s*[^\s,]+)/i);
      if (branchMatch) {
        branch = branchMatch[1].trim();
        companyName = rawEntityLine.replace(branchMatch[1], '').replace(/\s{2,}/g, ' ').trim();
      } else {
        for (let i = 1; i < vatLines.length; i++) {
          const line = vatLines[i];
          if (/^(?:\(\s*สำนักงานใหญ่\s*\)|สำนักงานใหญ่|\(\s*สาขา[^)]*\)|สาขา(?:ที่)?\s*[^\s,]+)$/i.test(line)) {
            branch = line.trim();
            standaloneBranchLineIdx = i;
            break;
          }
        }
      }

      const personNameParts = isJuristic ? { firstName: '', lastName: '' } : splitThaiPersonName(companyName);

      const vatAddrLines = vatLines
        .filter((l, idx) => {
          if (idx === 0 && hasEntityLine) return false;
          if (idx === standaloneBranchLineIdx) return false;
          if (/(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID)/i.test(l)) return false;
          if (/^-+$/.test(l) || /^เลขที่จัดสเป[กค]/i.test(l)) return false;
          if (/^(?:บุคคลธรรมดา|นิติบุคคล)$/i.test(l.trim())) return false;
          if (/ดูรูปภาพอุปกรณ์|https?:\/\/admeta\.me/i.test(l)) return false;
          if (taxId && (l.includes(taxId) || (rawTaxId && l.includes(rawTaxId)))) return false;
          if (email && (l.includes(email) || (extractEmailAddress && extractEmailAddress(l) === email))) return false;
          return true;
        })
        .map(l => stripPhoneFromText(l))
        .filter(Boolean);
      const vatAddr = extractAddressParts(vatAddrLines);

      // กรณีรหัสไปรษณีย์ในส่วน VAT ถูกตัดขาด (เช่น "กรุงเทพมหานคร 10") แต่ที่อยู่เดียวกับที่อยู่จัดส่ง ให้ดึงรหัสไปรษณีย์จากที่อยู่จัดส่งมาเติมให้
      if (!vatAddr.postalCode && shippingAddr.postalCode) {
        const vatPrefix = normalizeThai(vatAddr.address || '').trim().slice(0, 18);
        const shipPrefix = normalizeThai(shippingAddr.address || '').trim().slice(0, 18);
        const sameStreetStart = Boolean(vatPrefix && shipPrefix && (shipPrefix.includes(vatPrefix) || vatPrefix.includes(shipPrefix)));
        const sameProvince = Boolean(vatAddr.province && shippingAddr.province && vatAddr.province === shippingAddr.province);
        const hasNoDistinctStreet = !vatPrefix && (!vatAddr.province || sameProvince);
        if (sameStreetStart || hasNoDistinctStreet) {
          vatAddr.postalCode = shippingAddr.postalCode;
          if (!vatAddr.tambon && shippingAddr.tambon) vatAddr.tambon = shippingAddr.tambon;
          if (!vatAddr.amphoe && shippingAddr.amphoe) vatAddr.amphoe = shippingAddr.amphoe;
        }
      }

      vat = {
        hasVat: true,
        isJuristic,
        companyName,
        firstName: personNameParts.firstName,
        lastName: personNameParts.lastName,
        branch,
        taxId,
        email,
        phone: vatPhone,
        ...vatAddr
      };
    }

    let shippingFee = 0;
    for (const line of mainLines) {
      const shipMatch =
        line.match(/(?:ค่าส่ง|ค่าจัดส่ง|ค่าขนส่ง|ค่าบริการจัดส่ง)[^\d\n]{0,30}\+?\s*฿?\s*([\d,]+(?:\.\d+)?)/i) ||
        line.match(/(?:^|[\s:])\+?\s*฿?\s*([\d,]+(?:\.\d+)?)\s*(?:\.-|บาท)?\s*(?:ค่าส่ง|ค่าจัดส่ง|ค่าขนส่ง|ค่าบริการจัดส่ง)/i);
      if (shipMatch) {
        const val = parseFloat(shipMatch[1].replace(/,/g, ''));
        if (Number.isFinite(val) && val > 0 && val <= 10000) {
          shippingFee = Math.round(val);
          break;
        }
      }
    }

    const NAKHON_NAYOK_PICKUP_RE = /(?:รับ(?:สินค้า)?(?:เอง)?\s*(?:ที่)?\s*(?:สาขา|หน้าร้าน)|pickup\s*(?:branch|at)?)\s*(?:สาขา)?\s*นครนายก/i;
    const isNakhonNayokPickup = mainLines.some(l => NAKHON_NAYOK_PICKUP_RE.test(l));

    const separateItemsTotal = separateItems
      .filter(item => item && !/^เสื้อ\b/i.test(String(item.productName || '').trim()))
      .reduce((sum, item) => sum + ((Number(item.unitPrice) || 0) * (Number(item.quantity) || 1)), 0);
    const zaapiCalculatedTotal = (!isDiyBuild && !isSeparateItem && baseSetPrice > 0)
      ? Math.round(baseSetPrice + upgradesTotal + addonTotal + shippingFee)
      : (isSeparateItem && separateItemsTotal > 0 ? Math.round(separateItemsTotal + shippingFee) : 0);

    const orderData = {
      version: EXT_VERSION,
      channel,
      contactName,
      firstName,
      lastName,
      ...shippingAddr,
      isNakhonNayokPickup,
      phone,
      note: '',
      sbCode,
      specMode: isDiyBuild ? 'diy' : (isSeparateItem ? 'separate' : 'preset'),
      shirtItem,
      isDiyBuild,
      diyComponents,
      setCode,
      upgrades,
      addonItems,
      isSeparateItem,
      separateItems,
      productName,
      baseSetPrice,
      zaapiCalculatedTotal,
      shippingFee,
      totalAmount,
      depositAmount,
      codAmount,
      orderType: 'สั่งประกอบ',
      vat,
      savedAt: Date.now()
    };

    orderData.fingerprint = typeof buildOrderFingerprint === 'function'
      ? buildOrderFingerprint(orderData)
      : '';

    return orderData;
  }

  // ==================== ไฮไลต์กล่องข้อความแชทเมื่อชี้เมาส์บนปุ่ม 1Click ====================
  function clearHighlightedBubble() {
    if (!highlightedBubbleEl || !highlightedPrevStyles) return;
    try {
      highlightedBubbleEl.style.outline = highlightedPrevStyles.outline;
      highlightedBubbleEl.style.outlineOffset = highlightedPrevStyles.outlineOffset;
      highlightedBubbleEl.style.boxShadow = highlightedPrevStyles.boxShadow;
      highlightedBubbleEl.style.borderRadius = highlightedPrevStyles.borderRadius;
      highlightedBubbleEl.style.transition = highlightedPrevStyles.transition;
    } catch (_) {}
    highlightedBubbleEl = null;
    highlightedPrevStyles = null;
  }

  function resolveHighlightTarget(el) {
    if (!el) return null;
    let cur = el;
    const baseLen = normalizeThai(el.innerText || '').trim().length;
    for (let d = 0; d < 4 && cur && cur !== document.body; d++) {
      let display = '';
      try {
        display = typeof window.getComputedStyle === 'function' ? (window.getComputedStyle(cur).display || '') : '';
      } catch (_) {}
      const isInline = display === 'inline' || (!display && (cur.tagName || '').toUpperCase() === 'SPAN');
      if (!isInline) return cur;
      const parent = cur.parentElement;
      if (!parent || parent === document.body) break;
      const parentLen = normalizeThai(parent.innerText || '').trim().length;
      if (baseLen > 0 && parentLen > baseLen * 1.4 + 120) break;
      cur = parent;
    }
    return cur;
  }

  function highlightBubbleElement(el) {
    clearHighlightedBubble();
    const target = resolveHighlightTarget(el);
    if (!target || !target.style) return;
    highlightedBubbleEl = target;
    highlightedPrevStyles = {
      outline: target.style.outline || '',
      outlineOffset: target.style.outlineOffset || '',
      boxShadow: target.style.boxShadow || '',
      borderRadius: target.style.borderRadius || '',
      transition: target.style.transition || ''
    };
    try {
      target.style.transition = 'outline 0.15s ease, box-shadow 0.15s ease';
      target.style.outline = '3px solid #00897b';
      target.style.outlineOffset = '3px';
      target.style.boxShadow = '0 0 0 6px rgba(0, 137, 123, 0.18)';
      if (!target.style.borderRadius) target.style.borderRadius = '10px';
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } catch (_) {}
  }

  // ==================== ดึงข้อมูลลูกค้าล่าสุดในแชทสำหรับคัดลอกไปวางบน Admeta ====================
  function normalizeVatBranchCode(branchText) {
    const s = normalizeThai(branchText || '').trim();
    if (!s) return '';
    if (/สำนักงานใหญ่|สนญ\.?|head\s*office|\bhq\b/i.test(s)) return '00000';
    const dm = s.match(/(?:สาขา(?:ที่)?\s*)?(\d{1,5})\b/);
    if (dm && dm[1]) return dm[1].padStart(5, '0');
    return '';
  }

  function formatCustomerClipboardText(info) {
    if (!info) return '';
    const lines = [];
    if (info.deposit) {
      const depNum = parseFloat(String(info.deposit).replace(/[^\d.]/g, ''));
      const depFmt = Number.isFinite(depNum) && depNum > 0 ? Math.round(depNum).toLocaleString('en-US') : info.deposit;
      lines.push(`มัดจำ: ฿${depFmt}`);
    }
    if (info.shirtSize) {
      lines.push(`เสื้อ: ${info.shirtSize}`);
    }
    const custParts = [info.name, info.phone].filter(Boolean).join(' ').trim();
    if (custParts) {
      lines.push(`ลูกค้า: ${custParts}`);
    }
    const fullAddr = (info.rawAddress || info.address || '').trim();
    if (fullAddr) {
      lines.push(`ที่อยู่: ${fullAddr}`);
    }
    if (info.vat && info.vat.hasVat) {
      const v = info.vat;
      const vatLines = [];
      const branchLabel = v.branch || (v.branchCode === '00000' ? 'สำนักงานใหญ่' : (v.branchCode ? `สาขา ${v.branchCode}` : ''));
      const branchFmt = branchLabel ? (branchLabel.startsWith('(') ? branchLabel : `(${branchLabel})`) : '';
      if (v.name || branchFmt) {
        vatLines.push([v.name, v.isJuristic ? branchFmt : ''].filter(Boolean).join(' ').trim());
      }
      if (v.taxId) vatLines.push(`เลขประจำตัวผู้เสียภาษี: ${v.taxId}`);
      const vatFullAddr = (v.rawAddress || v.address || '').trim();
      if (vatFullAddr) vatLines.push(`ที่อยู่: ${vatFullAddr}`);
      if (v.phone) vatLines.push(`เบอร์โทร: ${v.phone}`);
      if (v.email) vatLines.push(`อีเมล: ${v.email}`);
      if (vatLines.length > 0) {
        if (lines.length > 0) lines.push('');
        lines.push('ใบกำกับภาษี:');
        lines.push(...vatLines);
      }
    }
    return lines.join('\n');
  }

  function extractCustomerInfoForAdmeta(bubbleText) {
    const cleaned = normalizeThai(bubbleText || '');
    if (!cleaned) return null;

    const mainPart = cleaned.split(
      /\n\s*(?![^\n]*ไม่(?:เอา|รับ|ออก|ต้องการ))(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|(?:ส่วน)?(?:บิล)?ใบกำกับภาษี[^\n:：]{0,60}|VAT|TAX\s*INVOICE)(?:\s*[:：]?\s*\n|\s*[:：]\s*)/i
    )[0] || cleaned;

    const lines = mainPart
      .split('\n')
      .map(l => stripZaapiUiMeta(l))
      .filter(l => l && !isZaapiUiMetaLine(l));

    if (lines.length === 0) return null;

    let deposit = '';
    let shirtSize = '';
    for (const line of lines) {
      if (!deposit && /^(?:จ่ายมัดจำ|โอนมัดจำ|มัดจำ)(?:\s*[:：=]|\s+|\s*฿|\s*\d)/i.test(line)) {
        const dm = line.match(/([\d,]+(?:\.\d+)?)/);
        if (dm) {
          const num = parseFloat(dm[1].replace(/,/g, ''));
          if (Number.isFinite(num) && num > 0) deposit = String(Math.round(num));
        }
      }
      if (!shirtSize && /^(?:เ?สื้อ|Size|ไซ[ซสคต]์)\s*:?\s*([A-Za-z0-9]+)\s*$/i.test(line)) {
        const sm = line.match(/^(?:เ?สื้อ|Size|ไซ[ซสคต]์)\s*:?\s*([A-Za-z0-9]+)\s*$/i);
        if (sm && sm[1]) shirtSize = sm[1].toUpperCase();
      }
    }

    // ลองใช้ extractChatOrderData ก่อน (จัดการทุกเคสชื่อ/ที่อยู่/เบอร์ได้อย่างแม่นยำ)
    const parsedOrder = extractChatOrderData(bubbleText);
    const fullName = normalizeThai(
      [parsedOrder?.firstName, parsedOrder?.lastName].filter(Boolean).join(' ')
    ).trim();
    const phone = String(parsedOrder?.phone || extractPhoneNumber(mainPart) || '').replace(/\D/g, '');
    const address = normalizeThai(parsedOrder?.address || '').trim();
    const rawAddress = normalizeThai(parsedOrder?.rawAddress || address || '').trim();
    const postalCode = normalizeThai(parsedOrder?.postalCode || '').trim();
    const tambon = normalizeThai(parsedOrder?.tambon || '').trim();
    const amphoe = normalizeThai(parsedOrder?.amphoe || '').trim();
    const province = normalizeThai(parsedOrder?.province || '').trim();

    let vat = null;
    if (parsedOrder?.vat?.hasVat) {
      const pv = parsedOrder.vat;
      const vatTaxId = String(pv.taxId || '').replace(/\D/g, '');
      const vatName = normalizeThai(
        pv.isJuristic
          ? (pv.companyName || '')
          : [pv.firstName, pv.lastName].filter(Boolean).join(' ')
      ).trim();
      const vatBranch = normalizeThai(pv.branch || '').trim();
      const vatBranchCode = normalizeVatBranchCode(vatBranch);
      const vatPhone = String(pv.phone || '').replace(/\D/g, '');
      const vatEmail = normalizeThai(pv.email || '').trim();
      const vatAddr = normalizeThai(pv.address || '').trim();
      const vatRawAddr = normalizeThai(pv.rawAddress || vatAddr || '').trim();
      const vatPostal = normalizeThai(pv.postalCode || '').trim();
      const vatTambon = normalizeThai(pv.tambon || '').trim();
      const vatAmphoe = normalizeThai(pv.amphoe || '').trim();
      const vatProvince = normalizeThai(pv.province || '').trim();

      if (vatTaxId || vatName || vatEmail || vatRawAddr) {
        vat = {
          hasVat: true,
          isJuristic: Boolean(pv.isJuristic),
          taxId: vatTaxId,
          name: vatName,
          branch: vatBranch,
          branchCode: vatBranchCode,
          address: vatAddr,
          rawAddress: vatRawAddr,
          tambon: vatTambon,
          amphoe: vatAmphoe,
          province: vatProvince,
          postalCode: vatPostal,
          phone: vatPhone || phone,
          email: vatEmail
        };
      }
    }

    if (!phone && !rawAddress && !fullName && !vat) return null;

    const info = {
      name: fullName,
      phone,
      address,
      rawAddress,
      tambon,
      amphoe,
      province,
      postalCode,
      deposit,
      shirtSize,
      ...(vat ? { vat } : {})
    };
    info.formattedText = formatCustomerClipboardText(info);
    return info.formattedText ? info : null;
  }

  function findLatestCustomerInfoEntry(sharedScan = null) {
    const { nodes } = sharedScan || scanCenterChatNodes();

    const candidates = nodes
      .filter(({ rect: r, txt }) => {
        if (r.width < 120 || r.height < 28) return false;
        if (isZaapiSystemNoiseText(txt)) return false;

        const hasPhone = Boolean(extractPhoneNumber(txt));
        if (!hasPhone) return false;

        const hasAddressCue =
          txt.includes('ที่อยู่') ||
          /\b\d{5}\b/.test(txt) ||
          /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|กรุงเทพ|กทม)/.test(txt) ||
          /(?:ลูกค้า|ชื่อลูกค้า|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:/.test(txt);
        return hasAddressCue;
      })
      .map(n => n.el);

    if (candidates.length === 0) return null;

    const leafCandidates = candidates.filter(el => {
      const children = candidates.filter(other => other !== el && el.contains(other));
      return children.length === 0;
    });

    leafCandidates.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

    for (let i = leafCandidates.length - 1; i >= 0; i--) {
      const el = leafCandidates[i];
      const text = normalizeThai(el.innerText || '').trim();
      const info = extractCustomerInfoForAdmeta(text);
      if (info && (info.phone || info.rawAddress)) {
        return { el, text, info };
      }
    }
    return null;
  }

  const ZAAPI_ADMIN_TEMPLATE_PATTERNS = [
    'รบกวนลูกค้าแจ้งข้อมูลจัดส่งได้เลยครับผม',
    'กรณีต้องการจัดส่งด่วน 6ชม.',
    'ซื้อเครื่องประกอบแจ้งไซซ์เสื้อแถมได้เลยครับ',
    'ซื้อเครื่องประกอบแจ้งไซซ์',
    'ออกใบกำกับภาษีรบกวนแจ้งข้อมูลด้วยครับ',
    'แอดมินรบกวนขอโลเคชั่นหน่อยครับ',
    'วิธีแชร์โลเคชั่น',
    'สินค้าแยกชิ้น (ตัดรอบส่ง',
    'หากได้รับสินค้าแล้ว รบกวนลูกค้าถ่ายคลิปวิดีโอ'
  ];

  const ZAAPI_ALWAYS_ADMIN_NOISE_PATTERNS = [
    'กรณีต้องการจัดส่งด่วน 6ชม.',
    'แอดมินรบกวนขอโลเคชั่นหน่อยครับ',
    'วิธีแชร์โลเคชั่น',
    'สินค้าแยกชิ้น (ตัดรอบส่ง',
    'หากได้รับสินค้าแล้ว รบกวนลูกค้าถ่ายคลิปวิดีโอ'
  ];

  const EMPTY_TEMPLATE_LABEL_LINE_RE =
    /^(?:ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อลูกค้า|ชื่อผู้รับ|ลูกค้า|ชื่อจริง|ชื่อ|เบอร์โทรติดต่อ|เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|ที่อยู่(?:จัดส่ง|ในการจัดส่ง)?)\s*[:：]?\s*$/i;

  function isPlaceholderTemplateText(txt) {
    const norm = normalizeThai(txt || '').trim();
    if (!norm) return false;
    // คำอธิบายเทมเพลตที่อยู่ / ไซซ์เสื้อของแอดมิน
    if (/บ้านเลขที่\s*,\s*หมู่|ตำบล\s*,\s*อำเภอ\s*,\s*จังหวัด|S\s*\/\s*M\s*\/\s*L\s*\/\s*XL/i.test(norm)) {
      return true;
    }
    const lines = norm.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return false;
    return lines.every(l =>
      EMPTY_TEMPLATE_LABEL_LINE_RE.test(l) ||
      /^รบกวนลูกค้าแจ้งข้อมูลจัดส่ง/i.test(l) ||
      /^ซื้อเครื่องประกอบแจ้งไซ[ซสคต]์/i.test(l)
    );
  }

  function isAdminTemplateNoiseText(txt) {
    const norm = normalizeThai(txt || '').trim();
    if (!norm) return false;
    if (/บ้านเลขที่\s*,\s*หมู่|ตำบล\s*,\s*อำเภอ\s*,\s*จังหวัด|S\s*\/\s*M\s*\/\s*L\s*\/\s*XL/i.test(norm)) {
      return true;
    }
    for (const kw of ZAAPI_ALWAYS_ADMIN_NOISE_PATTERNS) {
      if (norm.includes(kw)) return true;
    }
    if (isPlaceholderTemplateText(norm)) return true;
    const hasRealPhone = Boolean(extractPhoneNumber(norm));
    for (const kw of ZAAPI_ADMIN_TEMPLATE_PATTERNS) {
      if (norm.includes(kw)) {
        // หากลูกค้าก๊อปเทมเพลตแอดมินมากรอกจริง (มีเบอร์โทรจริงอยู่ด้วย) ให้เก็บไว้
        return !hasRealPhone;
      }
    }
    return false;
  }

  function hasAdminTemplateAncestor(el) {
    let anc = el?.parentElement || null;
    for (let depth = 0; depth < 5 && anc; depth++, anc = anc.parentElement) {
      const ancTxt = normalizeThai(anc.innerText || '').trim();
      if (!ancTxt || ancTxt.length > 3500) break;
      if (isAdminTemplateNoiseText(ancTxt) && !extractPhoneNumber(ancTxt)) {
        return true;
      }
    }
    return false;
  }

  function stripLeadingAdminTemplateGreeting(txt) {
    return normalizeThai(txt || '')
      .split('\n')
      .filter(l => !/^รบกวนลูกค้าแจ้งข้อมูลจัดส่ง/i.test(l.trim()))
      .join('\n')
      .trim();
  }

  // รวมข้อความล่าสุดหลายบับเบิลในแชท (กรณีลูกค้าส่งแยก ชื่อ/ที่อยู่, Google Map, ไซส์เสื้อ, VAT, เลข SB)
  function collectRecentCustomerBubbles(limit = 6, sharedScan = null) {
    const { nodes } = sharedScan || scanCenterChatNodes();
    const useful = nodes.filter(({ el, rect: r, txt }) => {
      if (r.width < 24 || r.height < 14 || txt.length < 1 || txt.length > 3500) return false;
      if (
        isZaapiSystemNoiseText(txt) ||
        isAdminTemplateNoiseText(txt) ||
        isPlaceholderTemplateText(txt) ||
        hasAdminTemplateAncestor(el)
      ) {
        return false;
      }
      // ข้ามข้อความปฏิเสธใบกำกับภาษี เช่น "ไม่เอาใบกำกับภาษีแล้วครับ"
      if (/ไม่(?:เอา|รับ|ออก|ต้องการ)\s*ใบกำกับภาษี/i.test(txt)) return false;
      const isStandaloneShirt = /^(?:5XL|4XL|3XL|2XL|XL|XS|[SML])(?:\s*(?:ครับ|ค่ะ|คะ))?$/i.test(txt);
      if (isStandaloneShirt) return true;
      if (txt.length < 4) return false;
      return (
        Boolean(extractPhoneNumber(txt)) ||
        /\b\d{5}\b/.test(txt) ||
        /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|ที่อยู่|บ้านเลขที่|ลูกค้า|ชื่อจริง|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ชื่อ\s*[:：]|ใบกำกับภาษี|TAX\s*ID|นิติบุคคล|บุคคลธรรมดา)/i.test(txt) ||
        /(?:^|[^\d])\d(?:[- \t]?\d){12}(?!\d)/.test(txt) ||
        Boolean(extractEmailAddress ? extractEmailAddress(txt) : /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(txt)) ||
        GOOGLE_MAPS_URL_REGEX.test(txt) ||
        /(?:รับ(?:สินค้า)?(?:เอง)?(?:ที่)?สาขา|รับหน้าร้าน|รับ(?:วัน(?:จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์|อาทิตย์)?)?\s*(?:ที่)?\s*\d{1,2}\s*(?:\/|ม\.?ค\.?|ก\.?พ\.?|มี\.?ค\.?|เม\.?ย\.?|พ\.?ค\.?|มิ\.?ย\.?|ก\.?ค\.?|ส\.?ค\.?|ก\.?ย\.?|ต\.?ค\.?|พ\.?ย\.?|ธ\.?ค\.?|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม))/i.test(txt) ||
        /(?:เ?สื้อ(?:\s*(?:แถม[^\n]{0,20}|ไซ(?:[ซสคต]์?)?|size))?|ไซ(?:[ซสคต]์?)?(?:\s*เ?สื้อ)?|size)\s*[:：(]?\s*(?:5XL|4XL|3XL|2XL|XL|XS|[SML])(?=$|\s|,|\)|ครับ|ค่ะ|คะ|\.)/i.test(txt) ||
        /\bSB-\d{4}-\d{3,6}\b/i.test(txt) ||
        /(?:ยอดรวมสุทธิ|มัดจำ|ยอดคงเหลือ)\s*[:：]?\s*[฿B]?\s*\d/i.test(txt)
      );
    });

    if (useful.length === 0) return '';
    const isAnchorNode = (item) => (item.el.tagName || '').toUpperCase() === 'A';
    const leaves = useful.filter(item => {
      const contained = useful.filter(other => other !== item && item.el.contains(other.el));
      if (contained.length === 0) return true;
      // หากเป็นกล่องข้อความเดียวที่มีทั้งข้อมูลลูกค้าและแท็ก <a> ลิงก์แผนที่ข้างใน ให้เก็บกล่องแม่ไว้แทนที่จะทิ้งเหลือแค่ <a>
      const onlyMapAnchors = contained.every(c => isAnchorNode(c) && GOOGLE_MAPS_URL_REGEX.test(c.txt));
      if (onlyMapAnchors && !isAnchorNode(item) && (Boolean(extractPhoneNumber(item.txt)) || /\b\d{5}\b/.test(item.txt))) {
        return true;
      }
      return false;
    }).filter((item, _idx, arr) => {
      if (isAnchorNode(item) && GOOGLE_MAPS_URL_REGEX.test(item.txt)) {
        const coveredByParent = arr.some(
          parent => parent !== item && parent.el.contains(item.el) && GOOGLE_MAPS_URL_REGEX.test(parent.txt)
        );
        if (coveredByParent) return false;
      }
      return true;
    });
    leaves.sort((a, b) => a.rect.top - b.rect.top);

    const picked = [];
    const seen = new Set();
    for (let i = leaves.length - 1; i >= 0 && picked.length < limit; i--) {
      const t = stripLeadingAdminTemplateGreeting(leaves[i].txt);
      if (!t || seen.has(t)) continue;
      seen.add(t);
      picked.unshift(t);
    }
    return picked.join('\n\n');
  }

  // ==================== แปะปุ่ม "เปิด Admeta ↗" ตรงกล่องข้อความที่มีเลข SB ในแชท Zaapi ====================
  function injectInlineSbOpenButtons(sharedScan = null) {
    if (!isChatPage() || !document.body) return;
    const { nodes } = sharedScan || scanCenterChatNodes();
    const sbRe = /\b(SB-\d{4}-\d{3,6})\b/i;

    const candidates = nodes
      .filter(({ el, txt }) => {
        if (!sbRe.test(txt)) return false;
        if (el.closest?.('#occ-zaapi-customer-bar, [data-oc-sb-open-btn], button, a')) return false;
        return true;
      })
      .map(n => n.el);

    const leaves = candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));

    for (const el of leaves) {
      const m = normalizeThai(el.innerText || '').match(sbRe);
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

  function findLatestVatInfoEntry(sharedScan = null) {
    const { nodes } = sharedScan || scanCenterChatNodes();
    const candidates = nodes
      .filter(({ rect: r, txt }) => {
        if (r.width < 100 || r.height < 22) return false;
        if (isZaapiSystemNoiseText(txt)) return false;
        const hasTax13 = /(?:^|[^\d])\d[\d\s-]{11,17}\d(?!\d)/.test(txt);
        const hasVatWord = /(?:ใบกำกับภาษี|เลขประจำตัวผู้เสียภาษี|เลขผู้เสียภาษี|สำนักงานใหญ่|TAX\s*ID|\bVAT\b)/i.test(txt);
        return hasTax13 || hasVatWord;
      })
      .map(n => n.el);

    if (candidates.length === 0) return null;
    const leafCandidates = candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));
    leafCandidates.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

    for (let i = leafCandidates.length - 1; i >= 0; i--) {
      const el = leafCandidates[i];
      const text = normalizeThai(el.innerText || '').trim();
      const info = extractCustomerInfoForAdmeta(text);
      if (info && info.vat?.hasVat) {
        return { el, text, info };
      }
      // กรณีบับเบิ้ลมีเฉพาะข้อความ VAT โดยไม่มีหัวข้อ "ใบกำกับภาษี:"
      const wrappedInfo = extractCustomerInfoForAdmeta(`ใบกำกับภาษี:\n${text}`);
      if (wrappedInfo && wrappedInfo.vat?.hasVat) {
        return { el, text, info: wrappedInfo };
      }
    }
    return null;
  }

  let activeAdmetaPickerCleanup = null;
  function stopAdmetaChatPicker() {
    if (typeof activeAdmetaPickerCleanup === 'function') {
      activeAdmetaPickerCleanup();
      activeAdmetaPickerCleanup = null;
    }
  }

  function startAdmetaChatPicker(onConfirm) {
    stopAdmetaChatPicker();

    const selected = new Map(); // el -> { prevOutline, prevOffset, prevShadow, prevRadius }
    const bar = document.createElement('div');
    bar.id = 'ihc-admeta-chat-picker-bar';
    bar.style.cssText = `
      position: fixed;
      top: 14px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 1000002;
      background: #0f172a;
      color: #ffffff;
      padding: 8px 14px;
      border-radius: 999px;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.35);
      display: flex;
      align-items: center;
      gap: 10px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 12.5px;
      white-space: nowrap;
    `;
    bar.innerHTML = `
      <span id="ihc-picker-count" style="font-weight:700;">🎯 จิ้มเลือกข้อความในแชท (0)</span>
      <button id="ihc-picker-send" type="button" style="background:#00897b; color:#fff; border:none; border-radius:999px; padding:4px 12px; font-weight:700; font-size:12px; cursor:pointer;">วางลง Admeta</button>
      <button id="ihc-picker-cancel" type="button" style="background:rgba(255,255,255,0.14); color:#e2e8f0; border:none; border-radius:999px; padding:4px 10px; font-weight:600; font-size:12px; cursor:pointer;">ยกเลิก</button>
    `;
    document.body.appendChild(bar);

    const updateCount = () => {
      const cnt = bar.querySelector('#ihc-picker-count');
      if (cnt) cnt.textContent = `🎯 จิ้มเลือกข้อความในแชท (${selected.size})`;
    };

    const toggleBubble = (el) => {
      if (!el) return;
      if (selected.has(el)) {
        const prev = selected.get(el);
        el.style.outline = prev.outline;
        el.style.outlineOffset = prev.outlineOffset;
        el.style.boxShadow = prev.boxShadow;
        el.style.borderRadius = prev.borderRadius;
        selected.delete(el);
      } else {
        selected.set(el, {
          outline: el.style.outline || '',
          outlineOffset: el.style.outlineOffset || '',
          boxShadow: el.style.boxShadow || '',
          borderRadius: el.style.borderRadius || ''
        });
        el.style.outline = '2.5px solid #00897b';
        el.style.outlineOffset = '2px';
        el.style.boxShadow = '0 0 0 5px rgba(0, 137, 123, 0.2)';
        if (!el.style.borderRadius) el.style.borderRadius = '10px';
      }
      updateCount();
    };

    const findClickableBubble = (target) => {
      if (!target || bar.contains(target)) return null;
      const orderBar = document.getElementById('chat-order-helper-box');
      if (orderBar && orderBar.contains(target)) return null;
      const { nodes } = scanCenterChatNodes();
      const matched = nodes
        .filter(({ el }) => el === target || el.contains(target))
        .map(n => n.el);
      if (matched.length === 0) return null;
      matched.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length);
      return matched[0];
    };

    const onDocClick = (e) => {
      if (bar.contains(e.target)) return;
      const bubble = findClickableBubble(e.target);
      if (!bubble) return;
      e.preventDefault();
      e.stopPropagation();
      toggleBubble(bubble);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') stopAdmetaChatPicker();
    };

    const cleanup = () => {
      document.removeEventListener('click', onDocClick, true);
      document.removeEventListener('keydown', onKeyDown);
      for (const [el, prev] of selected.entries()) {
        try {
          el.style.outline = prev.outline;
          el.style.outlineOffset = prev.outlineOffset;
          el.style.boxShadow = prev.boxShadow;
          el.style.borderRadius = prev.borderRadius;
        } catch (_) {}
      }
      selected.clear();
      if (bar.isConnected) bar.remove();
    };
    activeAdmetaPickerCleanup = cleanup;

    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onKeyDown);

    bar.querySelector('#ihc-picker-cancel').onclick = () => stopAdmetaChatPicker();
    bar.querySelector('#ihc-picker-send').onclick = async () => {
      const els = Array.from(selected.keys()).sort(
        (a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top
      );
      const texts = els
        .map(el => normalizeThai(el.innerText || '').trim())
        .filter(Boolean);
      stopAdmetaChatPicker();
      if (texts.length === 0) return;
      if (typeof onConfirm === 'function') {
        await onConfirm(texts.join('\n\n'));
      }
    };
  }

  // ==================== ปุ่ม 1Click บนหน้าแชท (ใช้ shared/ui_bar.js) ====================
  function manageChatCopyButton() {
    const uiBar = IHC.uiBar;
    if (!uiBar) return;

    initZaapiUiSettingsListener();
    if (!isChatPage()) {
      clearHighlightedBubble();
      stopAdmetaChatPicker();
      uiBar.removeBar('chat-order-helper-box');
      IHC.zaapiFormDrawer?.removeDrawer();
      IHC.zaapiFormDrawer?.removeBubbleHoverPill?.();
      return;
    }

    if (zaapiUiSettings.enableShippingForm && zaapiUiSettings.enableBubbleHoverPill) {
      IHC.zaapiFormDrawer?.ensureBubbleHoverPill?.();
    } else {
      IHC.zaapiFormDrawer?.removeBubbleHoverPill?.();
    }
    if (!zaapiUiSettings.enableShippingForm) {
      IHC.zaapiFormDrawer?.removeDrawer?.();
    }

    // สแกนช่องแชทกลางรอบเดียวแล้วส่งต่อให้ทุกฟังก์ชัน (ลด CPU/reflow ~75%)
    const sharedScan = scanCenterChatNodes();
    injectInlineSbOpenButtons(sharedScan);

    const bubbleEntries = findAllOrderBubbleEntries(sharedScan);
    const parsedOrders = bubbleEntries
      .map((entry, idx) => ({
        index: idx + 1,
        el: entry.el,
        data: extractChatOrderData(entry.text)
      }))
      .filter(item => item.data);

    const customerEntry = findLatestCustomerInfoEntry(sharedScan);
    const hasFormDraft = Boolean(IHC.zaapiFormDrawer?.hasFormDraftForCurrentChat?.());

    const getMergedCustomerAndVatInfo = () => {
      const freshCust = findLatestCustomerInfoEntry();
      const rawBase = freshCust?.info || customerEntry?.info || null;

      // 1) ยึดข้อมูลที่เรียง/ตรวจสอบแล้วจาก "ฟอร์มจัดส่ง/VAT" (หรือเอนจินเรียงข้อมูลอัตโนมัติของฟอร์ม) เป็นหลัก
      const formPayload = IHC.zaapiFormDrawer?.getVerifiedAdmetaPayload?.({ allowAutoClean: true }) || null;
      if (formPayload) {
        // คงค่ามัดจำจากแชทออเดอร์ไว้ด้วย (เพราะฟอร์มจัดส่ง/VAT ไม่เก็บยอดมัดจำ)
        if (!formPayload.deposit && rawBase?.deposit) {
          formPayload.deposit = rawBase.deposit;
        }
        return formPayload;
      }

      // 2) Fallback: ดึงจากบับเบิ้ลล่าสุดในแชท
      if (rawBase && rawBase.vat?.hasVat) return rawBase;
      const freshVat = findLatestVatInfoEntry();
      if (rawBase && freshVat?.info?.vat?.hasVat) {
        const merged = {
          ...rawBase,
          vat: {
            ...freshVat.info.vat,
            phone: freshVat.info.vat.phone || rawBase.phone || ''
          }
        };
        merged.formattedText = formatCustomerClipboardText(merged);
        return merged;
      }
      return rawBase || freshVat?.info || null;
    };

    const handleAdmetaAction = async (action) => {
      if (action === 'open_form') {
        IHC.zaapiFormDrawer?.openDrawer?.();
        return;
      }

      if (action === 'open_admeta') {
        try {
          chrome.runtime.sendMessage({ type: 'ERP_OPEN_ADMETA_TAB' });
        } catch (_) {}
        return;
      }

      if (action === 'pick_chat') {
        startAdmetaChatPicker(async (combinedText) => {
          // ใช้เอนจินเรียงข้อมูลของฟอร์มจัดส่ง/VAT จัดระเบียบข้อความที่จิ้มก่อนส่ง Admeta เพื่อความแม่นยำสูงสุด
          let info = null;
          let mode = 'all';
          if (IHC.zaapiFormDrawer?.parseRawCustomerTextToForm && IHC.zaapiFormDrawer?.buildAdmetaPayloadFromFormState) {
            const parsedForm = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(combinedText);
            info = IHC.zaapiFormDrawer.buildAdmetaPayloadFromFormState(parsedForm, 'picked_cleaned');
          }
          if (!info) {
            info = extractCustomerInfoForAdmeta(combinedText);
          }
          if (!info) {
            const vatOnly = extractCustomerInfoForAdmeta(`ใบกำกับภาษี:\n${combinedText}`);
            if (vatOnly && vatOnly.vat?.hasVat) {
              info = vatOnly;
              mode = 'vat_only';
            }
          } else if (!info.name && !info.phone && !info.address && info.vat?.hasVat) {
            mode = 'vat_only';
          } else if (info.deliveryMode === 'pickup') {
            mode = 'pickup';
          }
          await uiBar.copyCustomerInfoForAdmeta(info, { mode });
        });
        return;
      }

      if (action === 'vat_only') {
        const merged = getMergedCustomerAndVatInfo();
        await uiBar.copyCustomerInfoForAdmeta(merged, { mode: 'vat_only' });
        return;
      }

      if (action === 'customer_only') {
        const merged = getMergedCustomerAndVatInfo();
        await uiBar.copyCustomerInfoForAdmeta(merged, { mode: 'customer_only' });
        return;
      }

      if (action === 'pickup') {
        const merged = getMergedCustomerAndVatInfo();
        await uiBar.copyCustomerInfoForAdmeta(merged, { mode: 'pickup' });
        return;
      }

      // default: 'all' — ถ้าในฟอร์มเลือก "รับหน้าร้าน" ไว้ จะสลับเป็นโหมดรับที่สาขาให้อัตโนมัติ
      const merged = getMergedCustomerAndVatInfo();
      const autoMode = merged?.deliveryMode === 'pickup' ? 'pickup' : 'all';
      await uiBar.copyCustomerInfoForAdmeta(merged, { mode: autoMode });
    };

    uiBar.renderOrderBar({
      containerId: 'chat-order-helper-box',
      posStorageKey: STORAGE_KEYS.POS_CHAT_COPY,
      collapseStorageKey: STORAGE_KEYS.COLLAPSE_CHAT_COPY,
      parsedOrders,
      customerEntry: null,
      hasFormDraft: false,
      onSingleClick: async () => {
        const latestOrders = findAllOrderBubbleEntries()
          .map(entry => extractChatOrderData(entry.text))
          .filter(Boolean);
        await uiBar.dispatchOrderToForm(latestOrders[latestOrders.length - 1] || null, false);
      },
      onPickOrder: async (item) => {
        await uiBar.dispatchOrderToForm(item?.data || null, true);
      },
      onCopyCustomer: null,
      onAdmetaAction: null,
      onOpenShippingForm: null,
      onHoverCustomer: null,
      onHoverOrder: (item) => {
        if (item?.el) highlightBubbleElement(item.el);
      },
      onLeaveOrder: () => {
        clearHighlightedBubble();
      }
    });
  }

  function updateChatAutoPasteStatusUI(statusObj) {
    if (!isChatPage()) return;
    IHC.uiBar?.updateAutoPasteStatusUI(statusObj);
  }

  function refreshCompletedBadges() {
    return IHC.uiBar?.refreshCompletedBadges('chat-order-helper-box');
  }

  IHC.zaapi = {
    isChatPage,
    getActiveChatRoot,
    extractChatHeaderInfo,
    findAllOrderBubbleEntries,
    findAllOrderBubbleTexts,
    extractBulletComponentsFromLines,
    extractUpgradesFromLines,
    extractChatOrderData,
    formatCustomerClipboardText,
    extractCustomerInfoForAdmeta,
    findLatestCustomerInfoEntry,
    collectRecentCustomerBubbles,
    injectInlineSbOpenButtons,
    highlightBubbleElement,
    clearHighlightedBubble,
    manageChatCopyButton,
    updateChatAutoPasteStatusUI,
    refreshCompletedBadges
  };
})();
