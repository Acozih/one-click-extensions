// ==================== โมดูลกลางและตัวช่วยร่วม (v2.32) ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});

  const EXT_VERSION = 'v3.24.0';
  const STORAGE_KEYS = {
    LATEST_CHAT_ORDER: 'latestChatOrder',
    PENDING_AUTO_PASTE: 'pendingChatAutoPaste',
    AUTO_PASTE_STATUS: 'chatAutoPasteStatus',
    COMPLETED_ORDERS_MAP: 'completedChatOrdersMap',
    ACTIVE_FORM_TAB: 'activeIhcFormTab',
    ERP_SETTINGS: 'erpSettings',
    ADMETA_RESULTS: 'erpAdmetaResults',
    COPIED_CUSTOMER_FOR_ADMETA: 'erpCopiedCustomerForAdmeta',
    COLLAPSE_CHAT_COPY: 'collapse_chat_order_copy',
    COLLAPSE_FORM_PASTE: 'collapse_chat_form_paste',
    POS_CHAT_COPY: 'pos_chat_order_copy',
    POS_FORM_PASTE: 'pos_chat_form_paste'
  };
  const AUTO_PASTE_MAX_AGE_MS = 30000;

  // ==================== ปรับสระอำแบบแยก (ํ + า) ให้เป็น ำ มาตรฐาน ====================
  function normalizeThai(str) {
    return String(str || '')
      .normalize('NFC')
      .replace(/\u0E4D\s*\u0E32/g, '\u0E33')
      .replace(/\u0E32\s*\u0E4D/g, '\u0E33');
  }

  // ==================== ป้องกัน XSS / Escape HTML ====================
  function escapeHtml(str) {
    return normalizeThai(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ==================== ตัวช่วยดึงเลข SB (Admeta SpecBuddy) ====================
  function extractSbCodeFromText(rawText) {
    if (!rawText) return "";
    const normalized = normalizeThai(rawText);
    const m = normalized.match(/\b(SB-\d{4}-\d{3,6})\b/i);
    return m ? m[1].toUpperCase() : "";
  }

  // ==================== ตัวช่วยดึงรหัสโปรคอมเซ็ต ====================
  function parseComsetCodeFromText(rawText) {
    if (!rawText) return "";
    const normalized = normalizeThai(rawText)
      .replace(/-\s*\n+\s*/g, '-')
      .replace(/\s*\n+\s*/g, ' ');

    const patternMatches = normalized.matchAll(/\b([A-Z0-9]{2,15}-[A-Z0-9]{2,15}-[0-9]{2,5}|[A-Z]{2,12}-[0-9]{2,5})\b/g);
    for (const m of patternMatches) {
      const code = (m[1] || '').trim();
      if (
        code &&
        /[A-Z]/.test(code) &&
        !code.startsWith('SKU') &&
        !code.startsWith('INV') &&
        !code.startsWith('SB-') &&
        !code.startsWith('EC-') &&
        !code.startsWith('TH') &&
        !code.startsWith('LZD') &&
        !/^\d{4}-\d{2}-\d{2}$/.test(code) &&
        code.length > 4 &&
        code.length < 30
      ) {
        return code;
      }
    }
    return "";
  }

  // ==================== แปลงชื่อหมวดในแชท -> ชื่อหัวข้อในฟอร์มใบสั่งซื้อ ====================
  function mapUpgradeCategoryToSection(rawCat) {
    const c = normalizeThai(rawCat).trim().toUpperCase();
    if (c.startsWith('RAM') || c.includes('MEMORY')) return 'MEMORY';
    if (c.startsWith('SSD') || c.startsWith('M.2') || c.startsWith('HDD') || c.includes('STORAGE')) return 'STORAGE';
    if (
      c === 'CS' ||
      c === 'HS' ||
      c === 'AIO' ||
      c === 'WC' ||
      c.startsWith('CS ') ||
      c.startsWith('HS ') ||
      c.startsWith('AIO ') ||
      c.startsWith('WC ') ||
      c.includes('COOL') ||
      c.includes('SINK') ||
      c.includes('LIQUID') ||
      c.includes('ซิงค์') ||
      c.includes('ชุดน้ำ')
    ) return 'COOLING SYSTEM';
    if (c.startsWith('CPU')) return 'CPU';
    if (c.includes('KEYBOARD')) return 'KEYBOARD';
    if (c.startsWith('MB') || c.startsWith('MAINBOARD') || c.includes('BOARD')) return 'MAINBOARD';
    if (c.startsWith('VGA') || c.startsWith('GPU') || c.includes('GRAPHIC')) return 'GRAPHIC CARD';
    if (c.startsWith('PSU') || c.includes('POWER')) return 'POWER SUPPLY';
    if (c.startsWith('CASE')) return 'CASE';
    if (c === 'MON' || c.startsWith('MON ') || c.startsWith('MONITOR')) return 'MONITOR';
    if (c === 'ACC' || c.startsWith('ACC ') || c.startsWith('ACCESSORY')) return 'ACCESSORY';
    return c;
  }

  function formatNumberWithCommas(num) {
    if (typeof num !== 'number' || isNaN(num)) return "";
    return Math.round(num).toLocaleString('en-US');
  }

  function parseNumericAmount(val) {
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    const cleaned = String(val || '').replace(/[^\d.-]/g, '');
    const num = parseFloat(cleaned);
    return isNaN(num) ? 0 : num;
  }

  function isCompanyEntityName(nameStr) {
    const s = normalizeThai(nameStr).trim();
    if (!s) return false;
    return /^(?:บริษัท|บจก\.?|บมจ\.?|ห้างหุ้นส่วน|หจก\.?|มูลนิธิ|สมาคม|โรงเรียน|มหาวิทยาลัย|โรงพยาบาล|องค์การ)/i.test(s) ||
      /\b(?:จำกัด|co\.?,?\s*ltd\.?|ltd\.?|inc\.?|corp\.?)\b/i.test(s);
  }

  // ==================== ตัวช่วยดึงและตัดเบอร์โทรศัพท์ (เน้นเลข 10 หลัก และสำรองเบอร์บ้าน 9 หลัก) ====================
  const PHONE_TEN_DIGIT_PATTERN = '0\\d{9}|0\\d{2}[-\\s]\\d{3}[-\\s]\\d{4}|0\\d{2}[-\\s]\\d{4}[-\\s]\\d{3}|0\\d{2}[-\\s]\\d{7}|0[2-9][-\\s]\\d{4}[-\\s]\\d{4}';
  const PHONE_NINE_DIGIT_PATTERN = '02[-\\s]\\d{3}[-\\s]\\d{4}|02[-\\s]\\d{7}|02\\d{7}|0[3457]\\d[-\\s]\\d{3}[-\\s]\\d{3}|0[3457]\\d[-\\s]\\d{6}|0[3457]\\d{7}';
  const PHONE_CORE_PATTERN = `${PHONE_TEN_DIGIT_PATTERN}|${PHONE_NINE_DIGIT_PATTERN}`;
  const PHONE_TEN_DIGIT_REGEX = new RegExp(`(?:^|[^\\dA-Za-z-])(${PHONE_TEN_DIGIT_PATTERN})(?!\\d)`);
  const PHONE_REGEX = new RegExp(`(?:^|[^\\dA-Za-z-])(${PHONE_CORE_PATTERN})(?!\\d)`);
  const PHONE_REGEX_GLOBAL = new RegExp(`(?:^|[^\\dA-Za-z-])(${PHONE_CORE_PATTERN})(?!\\d)`, 'g');
  const PHONE_LABEL_STRIP_REGEX = new RegExp(
    `(?:เบอร์?โทรศัพท์|เบอร์?โทรติดต่อ|เบอร์?โทร\\.?|เบอร์?ติดต่อ|เบอร์?มือถือ|เบอร์?|โทรศัพท์|โทร\\.?|มือถือ|Tel\\.?|Phone)\\s*[:：]?\\s*(?:${PHONE_CORE_PATTERN})(?!\\d)`,
    'gi'
  );

  function extractPhoneNumber(text) {
    const norm = normalizeThai(text || '');
    if (!norm) return '';

    const findIn = (str) => {
      const tenDigitMatch = str.match(PHONE_TEN_DIGIT_REGEX);
      if (tenDigitMatch) {
        const digits = tenDigitMatch[1].replace(/[-\s]/g, '');
        if (digits.length === 10) return digits;
      }
      const m = str.match(PHONE_REGEX);
      if (m) {
        const digits = m[1].replace(/[-\s]/g, '');
        if (digits.length === 9 || digits.length === 10) return digits;
      }
      return '';
    };

    const noParens = norm.replace(/\([^)]*\)/g, ' ');
    return findIn(noParens) || findIn(norm.replace(/[()]/g, ' '));
  }

  function extractAllPhoneNumbers(text) {
    const norm = normalizeThai(text || '').replace(/[()]/g, ' ');
    if (!norm) return [];
    const results = [];
    const seen = new Set();
    const re = new RegExp(PHONE_REGEX_GLOBAL.source, 'g');
    let m;
    while ((m = re.exec(norm)) !== null) {
      const digits = (m[1] || '').replace(/[-\s]/g, '');
      if ((digits.length === 9 || digits.length === 10) && !seen.has(digits)) {
        seen.add(digits);
        results.push(digits);
      }
    }
    return results;
  }

  // ดึงอีเมลแม้มักมีเว้นวรรคหลุดรอบ @ หรือ . เช่น "Suweera @th.clearpack.com"
  function extractEmailAddress(text) {
    const norm = normalizeThai(text || '');
    if (!norm) return '';
    const m = norm.match(
      /([A-Za-z0-9._%+-]+)\s*@\s*([A-Za-z0-9-]+(?:\s*\.\s*[A-Za-z0-9-]+)*\s*\.\s*[A-Za-z]{2,})/
    );
    if (!m) return '';
    const local = m[1].replace(/\s+/g, '');
    const domain = m[2].replace(/\s+/g, '');
    if (!local || !domain || !domain.includes('.')) return '';
    return `${local}@${domain}`;
  }

  function stripPhoneFromText(text) {
    return normalizeThai(text || '')
      .replace(PHONE_LABEL_STRIP_REGEX, ' ')
      .replace(/\bT\.\s*(?=0\d)/gi, ' ')
      .replace(PHONE_REGEX_GLOBAL, (full, p1) => full.slice(0, full.length - p1.length) + ' ')
      .replace(/\(\s*\)|\[\s*\]|\{\s*\}/g, ' ')
      .replace(/^(?:เบอร์?โทรศัพท์|เบอร์?โทรติดต่อ|เบอร์?โทร\.?|เบอร์?ติดต่อ|เบอร์?มือถือ|เบอร์?|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|T\.|Phone)\s*[:：]?\s*$/i, '')
      .replace(/^[,;/\s\-–—|*~^•▪▫●○]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function splitThaiPersonName(fullName) {
    let cleaned = normalizeThai(fullName || '')
      .replace(/^[\s\-–—•·∙●○▪▫*]+/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (/^\(\s*[^()]+\s*\)$/.test(cleaned)) {
      cleaned = cleaned.replace(/^\(\s*|\s*\)$/g, '').trim();
    }
    if (!cleaned) return { firstName: '', lastName: '' };
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return { firstName: parts[0], lastName: '' };
    const isTitleToken = /^(?:นาย|นาง|นางสาว|น\.ส\.|ด\.ช\.|ด\.ญ\.|คุณ|ว่าที่|ร\.ต\.|พ\.ต\.|พ\.อ\.|พล\.|ดร\.|ผศ\.|รศ\.|ศ\.|Mr\.?|Mrs\.?|Ms\.?|Miss)$/i.test(parts[0]);
    if (isTitleToken) {
      if (parts.length === 2) {
        return { firstName: cleaned, lastName: '' };
      }
      if (parts.length >= 3) {
        return {
          firstName: parts.slice(0, 2).join(' '),
          lastName: parts.slice(2).join(' ')
        };
      }
    }
    return {
      firstName: parts[0],
      lastName: parts.slice(1).join(' ')
    };
  }

  // ==================== ตัวช่วยแยกส่วนที่อยู่ไทย (ตัดตั้งแต่ต้นจนถึงก่อน ตำบล/แขวง) ====================
  function extractAddressParts(addrLines) {
    const cleanLines = (addrLines || [])
      .map(l => normalizeThai(l).trim())
      .filter(l => !/^(?:ครับ|ค่ะ|คะ|นะครับ|นะคะ|จ้า|ขอบคุณครับ|ขอบคุณค่ะ|ขอบคุณมากครับ|ขอบคุณมากค่ะ|ครับผม)$/i.test(l))
      .filter(l => !/^(?:เ?สื้อ(?:\s*(?:ไซ[ซสคต]์|size))?|Size|ไซ[ซสคต]์)(?:\s*:|\s|$|[A-Za-z0-9])/i.test(l))
      .filter(l => !/^(?:5XL|4XL|3XL|2XL|XL|XS|[SML])(?:\s*(?:ครับ|ค่ะ|คะ))?$/i.test(l))
      .filter(l => !/รบกวนลูกค้าแจ้งข้อมูลจัดส่ง/i.test(l))
      .filter(l => !/ซื้อเครื่องประกอบแจ้งไซ[ซสคต]์/i.test(l))
      .filter(l => !/บ้านเลขที่\s*,\s*หมู่/i.test(l) && !/S\s*\/\s*M\s*\/\s*L\s*\/\s*XL/i.test(l))
      .filter(l => !/^\*{2}/.test(l) && !/^-+$/.test(l))
      .filter(l => !/^เลขที่จัดสเป[กค]/i.test(l) && !/^ดูรูปภาพ/i.test(l) && !/^https?:\/\//i.test(l))
      .filter(l => !/^[A-Za-z0-9._%+-]+\s*@\s*[A-Za-z0-9.-]+\s*\.\s*[A-Za-z]{2,}$/.test(l))
      .filter(l => !/^(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID)\s*[:：]?\s*\d/i.test(l))
      .map(l =>
        l
          .replace(/^[-–—•·∙●○▪▫*]\s*/, '')
          .replace(/^ที่อยู่(?:ในการจัดส่ง|จัดส่ง)?\s*[:：]?\s*/i, '')
          .replace(/^(?:จัด)?ส่ง(?:\s+|(?=บริษัท|บจก|บมจ|หจก|ห้างหุ้นส่วน|ร้าน|\d))/i, '')
          .replace(/^(?:(?:รหัสไปรษณีย์|ปณ\.?)\s*[:：]?\s*)?(\d{5})\s*(?:ครับ|ค่ะ|คะ|นะครับ|นะคะ|จ้า|ครับผม)$/i, '$1')
          .replace(/แขวง\s*\/\s*เขต\s*([^\s,]+)/g, 'แขวง$1 เขต$1')
          .replace(/ต\.\s*\/\s*อ\.\s*([^\s,]+)/g, 'ต.$1 อ.$1')
          .replace(/\(\s*(\d{5})\s*\)?/g, '$1')
          .replace(/\s*ประเทศไทย\s*/g, ' ')
          .trim()
      )
      .filter(Boolean);

    const fullAddr = cleanLines.join(' ').replace(/\s{2,}/g, ' ').trim();

    const postalMatches = Array.from(fullAddr.matchAll(/\b(\d{5})\b/g));
    const lastPostalMatch = postalMatches.length > 0 ? postalMatches[postalMatches.length - 1] : null;
    const postalCode = lastPostalMatch ? lastPostalMatch[1] : "";
    const postalIndex = lastPostalMatch ? lastPostalMatch.index : -1;
    const cleanAdminVal = (v) =>
      String(v || '')
        .replace(/^[\s:：\-–—=.,]+|[\s:：\-–—=,]+$/g, '')
        .trim();
    const tambonRaw = fullAddr.match(/(?:แขวง|ตำบล|(?:^|[\s,0-9])ต\.)\s*[:：\-=]?\s*([^\s,:：]+)/)?.[1] || "";
    const amphoeRaw = fullAddr.match(/(?:เขต|อำเภอ|(?:^|[\s,0-9])อ\.)\s*[:：\-=]?\s*([^\s,:：]+)/)?.[1] || "";
    const tambonClean = cleanAdminVal(tambonRaw);
    const amphoeClean = cleanAdminVal(amphoeRaw);
    const tambon = /[\u0E00-\u0E7FA-Za-z]/.test(tambonClean) && !/^(?:อำเภอ|เขต|อ\.|จังหวัด|จ\.|รหัสไปรษณีย์)$/i.test(tambonClean) ? tambonClean : "";
    const amphoe = /[\u0E00-\u0E7FA-Za-z]/.test(amphoeClean) && !/^(?:จังหวัด|จ\.|รหัสไปรษณีย์)$/i.test(amphoeClean) ? amphoeClean : "";
    const hasBangkokAdminKeyword = /(?:^|[\s,0-9])(?:แขวง|เขต)\s*[:：\-=]?\s*[\u0E00-\u0E7F]/.test(fullAddr);

    let province = "";
    const provExplicit = fullAddr.match(/(?:จังหวัด|(?:^|[\s,0-9])จ\.)\s*[:：\-=]?\s*([^\s,\d:：]+)/);
    if (provExplicit) {
      const explicitVal = cleanAdminVal(provExplicit[1]);
      if (/[\u0E00-\u0E7FA-Za-z]/.test(explicitVal)) {
        province = /^(?:กรุงเทพ|กทม)/.test(explicitVal) ? 'กรุงเทพมหานคร' : explicitVal;
      }
    } else if (fullAddr.includes('กรุงเทพ') || fullAddr.includes('กทม') || hasBangkokAdminKeyword) {
      province = 'กรุงเทพมหานคร';
    } else if (postalCode && postalIndex > 0) {
      const beforeZip = fullAddr
        .slice(0, postalIndex)
        .replace(/รหัสไปรษณีย์\s*:?\s*$/i, '')
        .replace(/[\s,]+$/, '')
        .trim()
        .split(/[\s,]+/);
      const candidateProv = beforeZip[beforeZip.length - 1] || "";
      if (candidateProv && !/^(?:แขวง|เขต|ตำบล|อำเภอ|ต\.|อ\.)/.test(candidateProv)) {
        province = candidateProv;
      }
    }

    let streetAddress = fullAddr;
    const cutPattern = province === 'กรุงเทพมหานคร'
      ? /(?:\s|,|^)(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|(?:กรุงเทพมหานคร|กรุงเทพฯ?|กทม\.?)(?=\s|,|$)|รหัสไปรษณีย์)|(?<=\d)(?:ต\.|อ\.|จ\.)/
      : /(?:\s|,|^)(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|รหัสไปรษณีย์)|(?<=\d)(?:ต\.|อ\.|จ\.)/;
    const cutMatch = fullAddr.match(cutPattern);
    let cutIndex = (cutMatch && typeof cutMatch.index === 'number') ? cutMatch.index : -1;
    if (postalIndex > 0 && (cutIndex === -1 || postalIndex < cutIndex)) {
      cutIndex = postalIndex;
    }
    if (cutIndex >= 0) {
      streetAddress = fullAddr.slice(0, cutIndex).replace(/,\s*$/, '').trim();
    }
    // ตัดวงเล็บเปิดเกินที่หัวที่อยู่ เช่น "(25, หมู่21" จากลูกค้าพิมพ์ในเทมเพลต "ที่อยู่จัดส่ง (25, ..."
    if (streetAddress.startsWith('(')) {
      const openCount = (streetAddress.match(/\(/g) || []).length;
      const closeCount = (streetAddress.match(/\)/g) || []).length;
      if (openCount > closeCount) {
        streetAddress = streetAddress.replace(/^\(\s*/, '').trim();
      }
    }
    // กรณีมีรายละเอียดสถานที่/อาคาร/ห้องต่อท้ายหลังรหัสไปรษณีย์ (เช่น "72180, โรงพยาบาลด่านช้าง flat เก่าข้างบ่อน้ำ ห้อง 35/402A")
    if (postalIndex >= 0 && cutIndex >= 0) {
      const afterZipClean = fullAddr
        .slice(postalIndex + 5)
        .replace(/^[\s,.\-–—)]+/, '')
        .replace(/\s*(?:ครับ|ค่ะ|คะ|นะครับ|นะคะ|จ้า|ขอบคุณครับ|ขอบคุณค่ะ|ครับผม)$/i, '')
        .trim();
      if (
        afterZipClean &&
        afterZipClean.length >= 2 &&
        !/^(?:สำนักงานใหญ่|บุคคลธรรมดา|นิติบุคคล)$/i.test(afterZipClean) &&
        !/(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|กรุงเทพ|กทม|เลขประจำตัว|ผู้เสียภาษี|@)/.test(afterZipClean) &&
        /(?:ห้อง|ชั้น|ตึก|อาคาร|คอนโด|หมู่บ้าน|ซอย|ถนน|เลขที่|โรงพยาบาล|โรงเรียน|บริษัท|ร้าน|ตลาด|แฟลต|flat|หอพัก|ข้าง|ตรงข้าม|ฝั่ง)/i.test(afterZipClean)
      ) {
        if (!streetAddress.includes(afterZipClean)) {
          streetAddress = [streetAddress, afterZipClean].filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
        }
      }
    }
    // กรณีบรรทัดถัดจากบรรทัดที่มีแขวง/เขต/จังหวัด เป็นรายละเอียดคอนโด/ห้อง/ชั้น/อาคาร ให้เก็บต่อท้ายที่อยู่ด้วย
    if (cleanLines.length >= 2 && cutIndex >= 0) {
      const adminLineRe = /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|กรุงเทพ|กทม|\b\d{5}\b)/;
      const firstAdminIdx = cleanLines.findIndex(l => adminLineRe.test(l));
      if (firstAdminIdx !== -1 && firstAdminIdx < cleanLines.length - 1) {
        const trailingDetails = cleanLines
          .slice(firstAdminIdx + 1)
          .filter(l => !adminLineRe.test(l) && /(?:ห้อง|ชั้น|ตึก|อาคาร|คอนโด|หมู่บ้าน|ซอย|ถนน|เลขที่)/i.test(l) && !streetAddress.includes(l));
        if (trailingDetails.length > 0) {
          streetAddress = [streetAddress, ...trailingDetails].filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
        }
      }
    }
    // กรณี กทม. ที่ไม่ใส่คำว่า แขวง/เขต แต่ลงท้ายซ้ำ 2 คำ เช่น "ดินแดง ดินแดง" ก่อน "กรุงเทพมหานคร"
    if (!tambon && !amphoe && province === 'กรุงเทพมหานคร') {
      streetAddress = streetAddress.replace(/\s+([^\s]+)\s+\1$/, '').trim();
    }

    if (!streetAddress && cleanLines.length > 0) {
      streetAddress = cleanLines[0];
    }

    return {
      address: streetAddress,
      rawAddress: fullAddr,
      tambon,
      amphoe,
      province,
      postalCode
    };
  }

  // ==================== ตัด แขวง/ตำบล, เขต/อำเภอ, จังหวัด ที่ติดท้ายช่องที่อยู่ (หลังรู้ค่าจากรหัสไปรษณีย์) ====================
  function stripTrailingAddressAdminParts(addressStr, adminParts = {}) {
    let result = normalizeThai(addressStr || '').replace(/\s{2,}/g, ' ').trim();
    if (!result) return '';

    const parts = adminParts || {};
    const escapeRegExp = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cleanToken = (v) =>
      normalizeThai(v || '')
        .replace(/^(?:แขวง|ตำบล|ต\.|เขต|อำเภอ|อ\.|จังหวัด|จ\.)\s*/i, '')
        .trim();

    const province = cleanToken(parts.province);
    const amphoe = cleanToken(parts.amphoe);
    const tambon = cleanToken(parts.tambon);

    const tokenEntries = [];
    if (province) {
      tokenEntries.push({ token: province, prefixRe: '(?:จังหวัด|จ\\.)' });
      if (province === 'กรุงเทพมหานคร') {
        tokenEntries.push({ token: 'กรุงเทพฯ?', prefixRe: '(?:จังหวัด|จ\\.)', isRegex: true });
        tokenEntries.push({ token: 'กทม\\.?', prefixRe: '(?:จังหวัด|จ\\.)', isRegex: true });
      }
    }
    if (amphoe) tokenEntries.push({ token: amphoe, prefixRe: '(?:เขต|อำเภอ|อ\\.)' });
    if (tambon) tokenEntries.push({ token: tambon, prefixRe: '(?:แขวง|ตำบล|ต\\.)' });

    if (tokenEntries.length === 0) return result;

    const streetKeywordTailRe = /(?:^|[\s,])(?:ถนน|ถ\.|ซอย|ซ\.|หมู่บ้าน|อาคาร|ตึก|สาขา|คอนโด|หมู่ที่|หมู่)$/;

    for (let pass = 0; pass < 5; pass++) {
      let changed = false;

      // รองรับเคสต่างจังหวัดที่ลงท้าย "<ตำบล> เมือง" เมื่ออำเภอจริงคือ "เมือง<จังหวัด>"
      if (tambon && amphoe && amphoe.startsWith('เมือง') && amphoe.length > 5) {
        const pairRe = new RegExp(`(?:[\\s,]+)(?:(?:แขวง|ตำบล|ต\\.)\\s*)?${escapeRegExp(tambon)}[\\s,]+(?:(?:อำเภอ|อ\\.)\\s*)?เมือง[\\s,]*$`);
        const pairMatch = result.match(pairRe);
        if (pairMatch) {
          const candidate = result.slice(0, pairMatch.index).replace(/[\s,]+$/, '').trim();
          if (candidate && !streetKeywordTailRe.test(candidate)) {
            result = candidate;
            changed = true;
          }
        }
      }

      for (const entry of tokenEntries) {
        const tokenPattern = entry.isRegex ? entry.token : escapeRegExp(entry.token);
        const re = new RegExp(`(?:[\\s,]+)(?:(${entry.prefixRe})\\s*)?${tokenPattern}[\\s,]*$`);
        const m = result.match(re);
        if (!m) continue;

        const candidate = result.slice(0, m.index).replace(/[\s,]+$/, '').trim();
        if (!candidate) continue;

        const hasExplicitPrefix = Boolean(m[1]);
        if (!hasExplicitPrefix && streetKeywordTailRe.test(candidate)) continue;

        result = candidate;
        changed = true;
      }

      if (!changed) break;
    }

    return result;
  }

  // ==================== สร้าง Fingerprint ออเดอร์แบบกำหนดแน่นอน (ใช้กันทำซ้ำข้ามการรีเฟรช) ====================
  function buildOrderFingerprint(orderData) {
    if (!orderData || typeof orderData !== 'object') return '';

    const cleanPart = (val) => normalizeThai(val || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const channel = cleanPart(orderData.channel || '');
    const customer = cleanPart(orderData.firstName || orderData.contactName || '');
    const phone = String(orderData.phone || '').replace(/\D/g, '');

    let productRaw = '';
    if (orderData.setCode) {
      productRaw = orderData.setCode;
    } else if (orderData.productName) {
      productRaw = orderData.productName;
    } else if (Array.isArray(orderData.separateItems) && orderData.separateItems.length > 0) {
      productRaw = orderData.separateItems
        .map(item => normalizeThai(item?.productName || '').trim())
        .filter(Boolean)
        .join('+');
    } else if (orderData.isDiyBuild && Array.isArray(orderData.diyComponents) && orderData.diyComponents.length > 0) {
      productRaw = 'diy:' + orderData.diyComponents
        .map(comp => normalizeThai(comp?.productName || '').trim())
        .filter(Boolean)
        .slice(0, 3)
        .join('+');
    } else if (orderData.sbCode) {
      productRaw = orderData.sbCode;
    }
    const productKey = cleanPart(productRaw).slice(0, 80);
    const totalAmount = String(orderData.totalAmount || '').replace(/[^\d.]/g, '');

    return [channel, customer, phone, productKey, totalAmount].join('|');
  }

  // ==================== ตัวช่วยลากย้ายตำแหน่งปุ่ม ====================
  function makeDraggable(container, posStorageKey) {
    if (!container) return;
    if (typeof container.__ihcDragCleanup === 'function') {
      container.__ihcDragCleanup();
    }

    let isDragging = false;
    let hasMoved = false;
    let startX = 0;
    let startY = 0;
    let initialLeft = 0;
    let initialTop = 0;

    container.style.cursor = 'grab';
    container.style.userSelect = 'none';

    try {
      const savedPos = JSON.parse(localStorage.getItem(posStorageKey) || 'null');
      if (savedPos && typeof savedPos.left === 'number' && typeof savedPos.top === 'number') {
        const maxLeft = Math.max(0, window.innerWidth - 60);
        const maxTop = Math.max(0, window.innerHeight - 40);
        container.style.left = `${Math.min(Math.max(0, savedPos.left), maxLeft)}px`;
        container.style.top = `${Math.min(Math.max(0, savedPos.top), maxTop)}px`;
        container.style.transform = 'none';
        container.dataset.customPos = '1';
      }
    } catch (_) {}

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      isDragging = true;
      hasMoved = false;

      const rect = container.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      initialLeft = rect.left;
      initialTop = rect.top;

      container.style.transition = 'none';
      container.style.cursor = 'grabbing';
    };

    const cleanup = () => {
      isDragging = false;
      container.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (container.__ihcDragCleanup === cleanup) {
        delete container.__ihcDragCleanup;
      }
    };

    const onMouseMove = (e) => {
      if (!container.isConnected) {
        cleanup();
        return;
      }
      if (!isDragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (!hasMoved && Math.hypot(dx, dy) < 5) return;
      hasMoved = true;

      const rect = container.getBoundingClientRect();
      const maxLeft = Math.max(0, window.innerWidth - rect.width);
      const maxTop = Math.max(0, window.innerHeight - rect.height);

      const newLeft = Math.min(Math.max(0, initialLeft + dx), maxLeft);
      const newTop = Math.min(Math.max(0, initialTop + dy), maxTop);

      container.style.transform = 'none';
      container.style.left = `${newLeft}px`;
      container.style.top = `${newTop}px`;
      container.dataset.customPos = '1';
    };

    const onMouseUp = () => {
      if (!container.isConnected) {
        cleanup();
        return;
      }
      if (!isDragging) return;
      isDragging = false;
      container.style.cursor = 'grab';
      container.style.transition = 'all 0.2s ease';

      if (hasMoved) {
        const rect = container.getBoundingClientRect();
        try {
          localStorage.setItem(
            posStorageKey,
            JSON.stringify({ left: Math.round(rect.left), top: Math.round(rect.top) })
          );
        } catch (_) {}

        const blockClick = (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
        };
        container.addEventListener('click', blockClick, { capture: true, once: true });
        setTimeout(() => {
          container.removeEventListener('click', blockClick, { capture: true });
        }, 50);
      }
    };

    container.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    container.__ihcDragCleanup = cleanup;
  }

  // ==================== ตัวช่วยสร้างปุ่มพับเก็บ ====================
  function attachCollapseToggle(container, contentEl, storageKey, defaultCollapsed = false) {
    let isCollapsed = defaultCollapsed;
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved !== null) isCollapsed = saved === '1';
    } catch (_) {}

    container.style.transition = 'all 0.2s ease';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.title = normalizeThai('พับเก็บ / เปิดปุ่ม (ลากย้ายตำแหน่งได้)');
    toggleBtn.style.cssText = `
      background: #f1f3f4;
      color: #333;
      border: 1px solid #d0d7de;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      font-weight: bold;
      font-size: 12px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      flex-shrink: 0;
    `;

    function applyState() {
      const hasCustomPos = container.dataset.customPos === '1';
      if (isCollapsed) {
        contentEl.style.display = 'none';
        toggleBtn.innerText = '▾';
        if (!hasCustomPos) container.style.top = '6px';
        container.style.padding = '4px';
        container.style.gap = '0px';
        container.style.borderRadius = '999px';
        container.style.opacity = '0.9';
      } else {
        contentEl.style.display = 'flex';
        toggleBtn.innerText = '▴';
        if (!hasCustomPos) container.style.top = '14px';
        container.style.padding = '8px 16px';
        container.style.gap = '10px';
        container.style.borderRadius = '30px';
        container.style.opacity = '1';
      }
      try {
        localStorage.setItem(storageKey, isCollapsed ? '1' : '0');
      } catch (_) {}
    }

    toggleBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      isCollapsed = !isCollapsed;
      applyState();
    };

    container.insertBefore(toggleBtn, container.firstChild);
    applyState();
  }

  // ==================== ตัวช่วย DOM และกรอกฟอร์ม ====================
  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function triggerRealClick(el) {
    if (!el) return;
    const eventInit = { bubbles: true, cancelable: true, view: window };
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerdown', eventInit));
    }
    if (typeof MouseEvent === 'function') {
      el.dispatchEvent(new MouseEvent('mousedown', eventInit));
    }
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerup', eventInit));
    }
    if (typeof MouseEvent === 'function') {
      el.dispatchEvent(new MouseEvent('mouseup', eventInit));
    }
    if (typeof el.click === 'function') {
      el.click();
    }
  }

  function setNativeInputValue(el, value) {
    if (!el || value === undefined || value === null) return false;
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'instant', block: 'center' });
    }
    if (typeof el.focus === 'function') {
      el.focus();
    }

    const proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement?.prototype
      : window.HTMLInputElement?.prototype;

    const nativeSetter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : null;
    if (nativeSetter) {
      nativeSetter.call(el, value);
    } else {
      el.value = value;
    }

    try {
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
    } catch (_) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (typeof KeyboardEvent === 'function') {
      el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    } else {
      el.dispatchEvent(new Event('keyup', { bubbles: true }));
    }
    return true;
  }

  function getAllVisibleInputs() {
    return Array.from(
      document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea')
    ).filter(isVisible);
  }

  function findInputSmart(labelText, exactPlaceholder = '', occurrence = 0) {
    const allInputs = getAllVisibleInputs();
    const normLabel = normalizeThai(labelText || '').trim();

    if (exactPlaceholder) {
      const normTarget = normalizeThai(exactPlaceholder).replace(/\s+/g, ' ').trim();
      let phMatches = allInputs.filter(
        el => normalizeThai(el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim() === normTarget
      );
      if (phMatches.length === 0) {
        phMatches = allInputs.filter(
          el => normalizeThai(el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').includes(normLabel)
        );
      }
      if (phMatches.length > 0) {
        return occurrence < 0 ? phMatches[phMatches.length - 1] : (phMatches[occurrence] || phMatches[0]);
      }
    }

    const labels = Array.from(document.querySelectorAll('label, div, span, p')).filter(el => {
      if (!isVisible(el)) return false;
      const txt = normalizeThai(el.innerText || '').trim();
      if (txt !== normLabel && !txt.startsWith(normLabel + ' (')) return false;
      const hasSameChild = Array.from(el.children).some(ch => normalizeThai(ch.innerText || '').trim() === txt);
      return !hasSameChild;
    });

    const matchedInputs = [];
    for (const lbl of labels) {
      const lr = lbl.getBoundingClientRect();
      const nearby = allInputs.filter(inp => {
        const ir = inp.getBoundingClientRect();
        return (
          ir.top >= lr.top - 8 &&
          ir.top <= lr.bottom + 75 &&
          Math.abs(ir.left - lr.left) < 150
        );
      });
      if (nearby.length > 0) {
        nearby.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        if (!matchedInputs.includes(nearby[0])) matchedInputs.push(nearby[0]);
      }
    }

    if (matchedInputs.length === 0) return null;
    return occurrence < 0 ? matchedInputs[matchedInputs.length - 1] : (matchedInputs[occurrence] || matchedInputs[0]);
  }

  Object.assign(IHC, {
    EXT_VERSION,
    STORAGE_KEYS,
    AUTO_PASTE_MAX_AGE_MS,
    normalizeThai,
    escapeHtml,
    extractSbCodeFromText,
    parseComsetCodeFromText,
    mapUpgradeCategoryToSection,
    formatNumberWithCommas,
    parseNumericAmount,
    isCompanyEntityName,
    PHONE_REGEX,
    PHONE_REGEX_GLOBAL,
    extractPhoneNumber,
    extractAllPhoneNumbers,
    extractEmailAddress,
    stripPhoneFromText,
    splitThaiPersonName,
    extractAddressParts,
    stripTrailingAddressAdminParts,
    buildOrderFingerprint,
    makeDraggable,
    attachCollapseToggle,
    isVisible,
    triggerRealClick,
    setNativeInputValue,
    getAllVisibleInputs,
    findInputSmart
  });
})();
