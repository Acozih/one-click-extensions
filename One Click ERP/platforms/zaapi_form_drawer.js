// ==================== หน้าต่างลอย (ย้าย/ย่อได้) ฟอร์มข้อมูลจัดส่ง & ใบกำกับภาษีบน Zaapi ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});
  const {
    normalizeThai,
    extractPhoneNumber,
    extractAllPhoneNumbers,
    extractEmailAddress,
    isCompanyEntityName,
    splitThaiPersonName,
    escapeHtml
  } = IHC;

  const DRAWER_ID = 'ihc-zaapi-form-drawer';
  const POS_STORAGE_KEY = 'ihc_zaapi_form_pos_v1';
  const AUTOPULL_STORAGE_KEY = 'ihc_zaapi_autopull_v1';
  const SHIRT_SIZES = ['ไม่รับ', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'];

  function loadAutoPullPref() {
    try {
      const v = localStorage.getItem(AUTOPULL_STORAGE_KEY);
      if (v === '0' || v === 'false') return false;
    } catch (_) {}
    return true;
  }

  function saveAutoPullPref(enabled) {
    try {
      localStorage.setItem(AUTOPULL_STORAGE_KEY, enabled ? '1' : '0');
    } catch (_) {}
  }

  function isVatAddressDifferent(state) {
    if (!state || !state.hasVat) return false;
    const normAddr = (v) =>
      normalizeThaiDigits(normalizeThai(v || ''))
        .replace(/(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|เลขที่|บ้านเลขที่|หมู่ที่|หมู่|ม\.)/g, '')
        .replace(/[\s,.-]+/g, '')
        .toLowerCase();
    const a = normAddr(state.address);
    const b = normAddr(state.vatAddress);
    if (!a || !b) return false;
    return a !== b;
  }

  function buildCustomerConfirmText(state) {
    const s = state || {};
    const trim = (v) => normalizeThai(String(v || '')).replace(/\s+/g, ' ').trim();
    const lines = ['รบกวนคุณลูกค้าตรวจสอบความถูกต้องของข้อมูลจัดส่งครับ'];
    const fullName = [trim(s.firstName), trim(s.lastName)].filter(Boolean).join(' ');
    if (fullName) lines.push(`ชื่อผู้รับ: ${fullName}`);
    const phones = parsePhoneList(s.phone).join(', ');
    if (phones) lines.push(`เบอร์โทร: ${phones}`);
    const addr = trim(s.address);
    if (addr) lines.push(`ที่อยู่จัดส่ง: ${addr}`);
    const mapUrl = trim(s.mapUrl);
    if (mapUrl) lines.push(`พิกัด: ${mapUrl}`);
    const shirt = trim(s.shirtSize);
    if (shirt && shirt !== 'ไม่รับ') lines.push(`ไซส์เสื้อแถม: ${shirt}`);
    if (s.hasVat) {
      lines.push('');
      lines.push('ข้อมูลใบกำกับภาษี:');
      if (s.vatType === 'juristic') {
        const comp = trim(s.vatCompanyName);
        const br = trim(s.vatBranch);
        if (comp) lines.push(`บริษัท: ${comp}${br ? ` (${br.replace(/^\(|\)$/g, '')})` : ''}`);
      } else {
        const vn = [trim(s.vatFirstName), trim(s.vatLastName)].filter(Boolean).join(' ');
        const br = trim(s.vatBranch);
        if (vn) lines.push(`ชื่อผู้ขอใบกำกับภาษี: ${vn}${br ? ` (${br.replace(/^\(|\)$/g, '')})` : ''}`);
      }
      const tax = String(s.vatTaxId || '').replace(/\D/g, '');
      if (tax) lines.push(`เลขประจำตัวผู้เสียภาษี: ${tax}`);
      const vAddr = trim(s.vatAddress);
      if (vAddr) lines.push(`ที่อยู่ VAT: ${vAddr}`);
      const vPhones = parsePhoneList(s.vatPhone).join(', ');
      if (vPhones) lines.push(`เบอร์โทร VAT: ${vPhones}`);
      const vEmail = trim(s.vatEmail);
      if (vEmail) lines.push(`อีเมลรับเอกสาร: ${vEmail}`);
    }
    lines.push('');
    lines.push('หากข้อมูลถูกต้องทั้งหมด รบกวนแจ้งยืนยันได้เลยนะครับ ขอบคุณครับ');
    return lines.join('\n');
  }

  // แผนที่รหัสไปรษณีย์ 2 หลักแรกของทั้ง 77 จังหวัดในประเทศไทย (สำหรับตรวจความตรงกันของ ปณ. กับจังหวัด)
  const THAI_PROVINCE_ZIP_PREFIX = {
    'กรุงเทพมหานคร': ['10'], 'กรุงเทพ': ['10'], 'กทม': ['10'],
    'สมุทรปราการ': ['10'], 'นนทบุรี': ['11'], 'ปทุมธานี': ['12'],
    'พระนครศรีอยุธยา': ['13'], 'อยุธยา': ['13'], 'อ่างทอง': ['14'],
    'ลพบุรี': ['15'], 'สิงห์บุรี': ['16'], 'ชัยนาท': ['17'], 'สระบุรี': ['18'],
    'ชลบุรี': ['20'], 'ระยอง': ['21'], 'จันทบุรี': ['22'], 'ตราด': ['23'],
    'ฉะเชิงเทรา': ['24'], 'ปราจีนบุรี': ['25'], 'นครนายก': ['26'], 'สระแก้ว': ['27'],
    'นครราชสีมา': ['30'], 'โคราช': ['30'], 'บุรีรัมย์': ['31'], 'สุรินทร์': ['32'],
    'ศรีสะเกษ': ['33'], 'อุบลราชธานี': ['34'], 'ยโสธร': ['35'], 'ชัยภูมิ': ['36'],
    'อำนาจเจริญ': ['37'], 'บึงกาฬ': ['38'], 'หนองบัวลำภู': ['39'],
    'ขอนแก่น': ['40'], 'อุดรธานี': ['41'], 'เลย': ['42'], 'หนองคาย': ['43'],
    'มหาสารคาม': ['44'], 'ร้อยเอ็ด': ['45'], 'กาฬสินธุ์': ['46'], 'สกลนคร': ['47'],
    'นครพนม': ['48'], 'มุกดาหาร': ['49'],
    'เชียงใหม่': ['50'], 'ลำพูน': ['51'], 'ลำปาง': ['52'], 'อุตรดิตถ์': ['53'],
    'แพร่': ['54'], 'น่าน': ['55'], 'พะเยา': ['56'], 'เชียงราย': ['57'], 'แม่ฮ่องสอน': ['58'],
    'นครสวรรค์': ['60'], 'อุทัยธานี': ['61'], 'กำแพงเพชร': ['62'], 'ตาก': ['63'],
    'สุโขทัย': ['64'], 'พิษณุโลก': ['65'], 'พิจิตร': ['66'], 'เพชรบูรณ์': ['67'],
    'ราชบุรี': ['70'], 'กาญจนบุรี': ['71'], 'สุพรรณบุรี': ['72'], 'นครปฐม': ['73'],
    'สมุทรสาคร': ['74'], 'สมุทรสงคราม': ['75'], 'เพชรบุรี': ['76'], 'ประจวบคีรีขันธ์': ['77'],
    'นครศรีธรรมราช': ['80'], 'กระบี่': ['81'], 'พังงา': ['82'], 'ภูเก็ต': ['83'],
    'สุราษฎร์ธานี': ['84'], 'ระนอง': ['85'], 'ชุมพร': ['86'],
    'สงขลา': ['90'], 'สตูล': ['91'], 'ตรัง': ['92'], 'พัทลุง': ['93'],
    'ปัตตานี': ['94'], 'ยะลา': ['95'], 'นราธิวาส': ['96']
  };

  function sanitizeSpecialChars(str, isName = false) {
    let s = normalizeThai(str || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/[|*~^•▪▫●○→←⇒⇐…<>]+/g, ' ')
      .replace(/\(\s*\)|\[\s*\]|\{\s*\}/g, ' ');
    if (isName) {
      s = s.replace(/[#!$%+=\\`]+/g, ' ').replace(/^[\s\-–—.,:;\/]+|[\s\-–—,:;\/]+$/g, '');
    } else {
      s = s.replace(/[!$%+=\\`]+/g, ' ').replace(/^[\s\-–—,:;]+|[\s\-–—,:;]+$/g, '');
    }
    return s.replace(/\s{2,}/g, ' ').trim();
  }

  function normalizeThaiDigits(str) {
    return String(str || '')
      .replace(/[๐-๙]/g, ch => String(ch.charCodeAt(0) - 0x0e50))
      .replace(/[０-９]/g, ch => String(ch.charCodeAt(0) - 0xff10));
  }

  function hasHouseNumberInAddress(address) {
    const clean = normalizeThaiDigits(normalizeThai(address || ''))
      .replace(/(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.)\s*[^\s,]+/g, ' ')
      .replace(/\b\d{5}\b/g, ' ')
      .trim();
    if (!clean) return false;
    return /(?:^|[\s,/.-])(?:\d{1,5}(?:\/\d{1,4})?)(?=[\s,/.-]|[\u0E00-\u0E7F]|$)|(?:เลขที่|บ้านเลขที่|ห้อง|ตึก|อาคาร|ชั้น)\s*[A-Za-z0-9]/.test(clean);
  }

  function checkPostalCodeProvinceMatch(address) {
    const clean = normalizeThaiDigits(normalizeThai(address || ''));
    const zipMatch = clean.match(/\b(\d{5})\b/);
    if (!zipMatch) return null;
    const zip = zipMatch[1];
    const prefix = zip.slice(0, 2);
    // ตรวจหาชื่อจังหวัดในที่อยู่ (เรียงจากชื่อยาวไปสั้นเพื่อไม่จับคำซ้อน)
    const provinces = Object.keys(THAI_PROVINCE_ZIP_PREFIX).sort((a, b) => b.length - a.length);
    for (const prov of provinces) {
      const re = new RegExp(`(?:จังหวัด|จ\\.|^|\\s|,)${prov}(?:\\.?)(?=\\s|,|\\d|$)`);
      if (re.test(clean)) {
        const expected = THAI_PROVINCE_ZIP_PREFIX[prov];
        if (!expected.includes(prefix)) {
          return { zip, province: prov, expectedPrefix: expected.join('/') };
        }
        return null;
      }
    }
    return null;
  }

  function extractGoogleMapsUrl(text) {
    const m = String(text || '').match(
      /https?:\/\/(?:maps\.app\.goo\.gl\/\S+|goo\.gl\/maps\/\S+|(?:www\.)?google\.com\/maps\S+|maps\.google\.com\S+)/i
    );
    return m ? m[0].replace(/[),.;]+$/, '') : '';
  }

  function stripGoogleMapsUrl(text) {
    return String(text || '')
      .replace(/^\s*(?:location|พิกัด|แผนที่|google\s*map(?:s)?)\s*[:：]?\s*/gim, '')
      .replace(/https?:\/\/(?:maps\.app\.goo\.gl\/\S+|goo\.gl\/maps\/\S+|(?:www\.)?google\.com\/maps\S+|maps\.google\.com\S+)/gi, '')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  // ตรวจ Checksum เลขบัตรประชาชน / เลขประจำตัวผู้เสียภาษีไทย 13 หลัก (MOD 11)
  function isValidThaiTaxId13(raw) {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!/^\d{13}$/.test(digits)) return false;
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += parseInt(digits[i], 10) * (13 - i);
    }
    const check = (11 - (sum % 11)) % 10;
    return check === parseInt(digits[12], 10);
  }

  function buildMissingInfoReply(errors) {
    if (!Array.isArray(errors) || errors.length === 0) return '';
    const labels = [];
    const seen = new Set();
    for (const e of errors) {
      const lbl = String(e?.label || '').trim();
      if (!lbl || seen.has(lbl)) continue;
      seen.add(lbl);
      labels.push(lbl);
    }
    if (labels.length === 0) return '';
    const joined = labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(', ')} และ${labels[labels.length - 1]}`;
    return `รบกวนขอข้อมูลเพิ่มเติมเพื่อจัดส่ง/ออกเอกสารครับ: ${joined} ครับ`;
  }

  function getDraftStorageKey() {
    const ticketMatch = (document.body?.innerText || '').match(/#([A-Z0-9]{6,16})/);
    const urlPart = `${window.location?.pathname || ''}${window.location?.search || ''}`;
    const contactName = normalizeThai(IHC.zaapi?.extractChatHeaderInfo?.()?.contactName || '').trim();
    const baseKey = ticketMatch ? ticketMatch[1] : urlPart;
    return `ihc_zaapi_form_draft:${baseKey}${contactName ? `:${contactName}` : ''}`;
  }

  function saveDraft(state) {
    try {
      sessionStorage.setItem(getDraftStorageKey(), JSON.stringify(state));
    } catch (_) {}
  }

  function loadDraft() {
    try {
      const raw = sessionStorage.getItem(getDraftStorageKey());
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj === 'object' ? obj : null;
    } catch (_) {
      return null;
    }
  }

  function clearDraft() {
    try {
      sessionStorage.removeItem(getDraftStorageKey());
    } catch (_) {}
  }

  // จับไซส์เสื้อทุกแบบที่ลูกค้าพิมพ์จริง: ขอไซซ์ L ครับ, ไซส์เสื้อ : L, เสื้อไซค์ XL, เสื้อไซซ์Mค่ะ, เสื้อXL, เสื้อแถมได้เลยครับ ( XL ), หรือพิมพ์แค่ XL ล้วนๆ
  function extractShirtSizeFromText(text) {
    const clean = normalizeThai(text || '')
      .split('\n')
      .filter(l => !/S\s*\/\s*M\s*\/\s*L\s*\/\s*XL/i.test(l))
      .join('\n')
      .trim();
    if (!clean) return '';
    const parenLabeled = clean.match(
      /(?:เ?สื้อ(?:\s*(?:แถม(?:ได้เลย(?:ครับ|ค่ะ|คะ)?)?|ไซ[ซสคต]์|size))?|ไซ[ซสคต]์(?:\s*เ?สื้อ)?|size)[^\n]{0,35}?\(\s*(5XL|4XL|3XL|2XL|XL|XS|[SML])\s*\)/i
    );
    if (parenLabeled && parenLabeled[1]) return parenLabeled[1].toUpperCase();
    const labeled = clean.match(
      /(?:เ?สื้อ(?:\s*(?:ไซ[ซสคต]์|size))?|ไซ[ซสคต]์(?:\s*เ?สื้อ)?|size)\s*[:：]?\s*(5XL|4XL|3XL|2XL|XL|XS|[SML])(?=$|\s|,|\)|ครับ|ค่ะ|คะ|\.)/i
    );
    if (labeled && labeled[1]) return labeled[1].toUpperCase();
    const standaloneLine = clean
      .split('\n')
      .map(l => l.trim())
      .find(l => /^(?:5XL|4XL|3XL|2XL|XL|XS|[SML])(?:\s*(?:ครับ|ค่ะ|คะ))?$/i.test(l));
    if (standaloneLine) {
      const m = standaloneLine.match(/^(5XL|4XL|3XL|2XL|XL|XS|[SML])/i);
      if (m) return m[1].toUpperCase();
    }
    return '';
  }

  function cleanBranchLabel(branch) {
    const b = normalizeThai(branch || '').trim();
    if (!b) return '';
    return b.replace(/^\(\s*([^()]+)\s*\)$/, '$1').trim();
  }

  function detectDeliveryNoteFromText(text) {
    const clean = normalizeThai(text || '')
      .split('\n')
      .filter(l =>
        !/กรณีต้องการจัดส่งด่วน\s*6\s*ชม/i.test(l) &&
        !/กรณี\s*รับสินค้าเองที่หน้าร้าน/i.test(l) &&
        !/หากมารับเอง/i.test(l)
      )
      .join('\n');
    const notes = [];
    const pickupMatch = clean.match(/(?:รับสินค้า(?:เอง)?ที่สาขา|รับที่สาขา|รับหน้าร้าน(?:สาขา)?)\s*[:：]?\s*([^\n,]{1,40})/i);
    if (pickupMatch) {
      const branchTxt = pickupMatch[1].replace(/(?:ครับ|ค่ะ|คะ|ได้เลย).*$/i, '').trim();
      notes.push(branchTxt ? `รับสินค้าที่สาขา ${branchTxt}` : 'รับสินค้าที่หน้าร้าน');
    } else if (/รับหน้าร้าน|รับที่ร้าน|รับเองที่หน้าร้าน/i.test(clean)) {
      notes.push('รับสินค้าที่หน้าร้าน');
    }
    if (/(?:จัด)?ส่งด่วน\s*6\s*ชม\.?/i.test(clean)) {
      notes.push('จัดส่งด่วน 6 ชม.');
    }
    return notes.join(' / ');
  }

  function parseRawCustomerTextToForm(rawText) {
    const clean = normalizeThaiDigits(normalizeThai(rawText || '')).trim();
    if (!clean) return null;

    const mapUrl = extractGoogleMapsUrl(clean);
    const withoutMap = stripGoogleMapsUrl(clean)
      .split('\n')
      .map(l =>
        l
          .replace(/^[-–—•·∙●○▪▫*]\s*(?=(?:ลูกค้า|ชื่อลูกค้า|ชื่อจริง|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ\s*[:：]|ที่อยู่(?:ในการจัดส่ง|จัดส่ง)?|เบอร์โทรศัพท์|เบอร์โทรติดต่อ|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|T\.|Phone|เ?สื้อ|ไซ[ซสคต]์|Size))/i, '')
          .replace(/^จัดส่ง(?=(?:บริษัท|บจก\.?|บมจ\.?|หจก\.?|ห้างหุ้นส่วน|ร้าน))/i, '')
      )
      .filter(l =>
        !/^(?:ครับ|ค่ะ|คะ|นะครับ|นะคะ|จ้า|ขอบคุณครับ|ขอบคุณค่ะ|ขอบคุณมากครับ|ขอบคุณมากค่ะ|ครับผม)$/i.test(l.trim()) &&
        !/ไม่(?:เอา|รับ|ออก|ต้องการ)\s*ใบกำกับภาษี/i.test(l) &&
        !/^รบกวนลูกค้าแจ้งข้อมูลจัดส่ง/i.test(l.trim()) &&
        !/บ้านเลขที่\s*,\s*หมู่|ตำบล\s*,\s*อำเภอ\s*,\s*จังหวัด|S\s*\/\s*M\s*\/\s*L\s*\/\s*XL/i.test(l)
      )
      .join('\n')
      .replace(/แขวง\s*\/\s*เขต\s*([^\s,]+)/g, 'แขวง$1 เขต$1')
      .replace(/ต\.\s*\/\s*อ\.\s*([^\s,]+)/g, 'ต.$1 อ.$1')
      .replace(/\s*(?:ประเทศไทย|Thailand)\s*/gi, ' ');
    const parsed = IHC.zaapi?.extractChatOrderData ? IHC.zaapi.extractChatOrderData(withoutMap) : null;

    const shirtSize = extractShirtSizeFromText(clean);
    const stripFaxNumbers = (t) => String(t || '').replace(/(?:แฟ็กซ์|แฟกซ์|Fax\.?)\s*[:：]?\s*0[\d-\s]{7,12}/gi, ' ');
    const allPhones = typeof extractAllPhoneNumbers === 'function' ? extractAllPhoneNumbers(stripFaxNumbers(clean)) : [];
    const vatSplitSections = withoutMap.split(
      /\n\s*(?![^\n]*ไม่(?:เอา|รับ|ออก|ต้องการ))(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|(?:ส่วน)?(?:บิล)?ใบกำกับภาษี[^\n:：]{0,60}|VAT|TAX\s*INVOICE)(?:\s*[:：]?\s*\n|\s*[:：]\s*)/i
    );
    const shipSectionText = vatSplitSections[0] || withoutMap;
    const vatSectionText = vatSplitSections.length > 1 ? vatSplitSections.slice(1).join('\n') : '';
    const hasSeparateVatSection = Boolean(vatSectionText.trim());
    const shipPhones = typeof extractAllPhoneNumbers === 'function' ? extractAllPhoneNumbers(stripFaxNumbers(shipSectionText)) : [];
    const vatSectionPhones = vatSectionText && typeof extractAllPhoneNumbers === 'function'
      ? extractAllPhoneNumbers(stripFaxNumbers(vatSectionText))
      : [];
    const fallbackEmail = typeof extractEmailAddress === 'function'
      ? extractEmailAddress(hasSeparateVatSection ? vatSectionText : clean)
      : '';

    let firstName = (parsed?.firstName || '').replace(/^จัดส่ง(?=(?:บริษัท|บจก\.?|บมจ\.?|หจก\.?|ห้างหุ้นส่วน))/i, '').trim();
    let lastName = parsed?.lastName || '';
    const shipScanText = hasSeparateVatSection ? shipSectionText : withoutMap;
    if (!firstName) {
      const nameLine = shipScanText
        .split('\n')
        .map(l => l.trim())
        .find(l => /^(?:ชื่อจริง|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อ)\s*[:：]?\s*\S+/i.test(l));
      if (nameLine) {
        const cleanedName = nameLine
          .replace(/^(?:ชื่อจริง|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อ)\s*[:：]?\s*/i, '')
          .replace(/(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|โทรศัพท์|โทร\.?|ที่อยู่(?:จัดส่ง)?)\s*[:：]?.*$/i, '')
          .replace(/\s+0\d[\d-\s]{7,11}.*$/, '')
          .trim();
        const parts = cleanedName.split(/\s+/).filter(Boolean);
        firstName = parts[0] || '';
        lastName = parts.slice(1).join(' ');
      }
    }
    if (!firstName) {
      const compLine = shipScanText
        .split('\n')
        .map(l => l.trim())
        .find(l => isCompanyEntityName && isCompanyEntityName(l));
      if (compLine) {
        firstName = compLine.replace(/\(\s*สำนักงานใหญ่\s*\)|สำนักงานใหญ่|\(\s*สาขา[^)]*\)/gi, '').replace(/\s{2,}/g, ' ').trim();
        lastName = '';
      }
    }
    if (/^ชื่อ[\u0E00-\u0E7F]{2,}/.test(firstName)) {
      firstName = firstName.replace(/^ชื่อ/, '').trim();
    }

    // หากลูกค้าพิมพ์แก้ชื่อพร้อมเบอร์เดิมในบับเบิล/บรรทัดใหม่ทีหลัง (เช่น "สุวีณา 0899680429" -> "สุวีรา 0899680429") ให้ยึดอันล่าสุด
    const mobilePhone = shipPhones.find(p => /^0[689]\d{8}$/.test(p))
      || (!hasSeparateVatSection ? allPhones.find(p => /^0[689]\d{8}$/.test(p)) : '')
      || '';
    const primaryPhone = parsed?.phone
      || mobilePhone
      || extractPhoneNumber(shipScanText)
      || (hasSeparateVatSection ? shipPhones[0] : allPhones[0])
      || '';
    const phone = shipPhones.length > 1
      ? shipPhones.join(', ')
      : (allPhones.length > 1 && !hasSeparateVatSection ? allPhones.join(', ') : primaryPhone);
    if (primaryPhone) {
      const nameWithSamePhoneLines = shipScanText
        .split('\n')
        .map(l => l.trim())
        .filter(l => {
          if (!l || /^(?:ลูกค้า|ที่อยู่|โทร|เบอร์|ยอด|มัดจำ|เสื้อ|เลขประจำตัว)/i.test(l)) return false;
          const lp = extractPhoneNumber(l);
          if (lp !== primaryPhone) return false;
          const stripped = (IHC.stripPhoneFromText ? IHC.stripPhoneFromText(l) : l.replace(primaryPhone, '')).trim();
          return stripped && stripped.length <= 45 && !/\d/.test(stripped) && !(isCompanyEntityName && isCompanyEntityName(stripped));
        });
      if (nameWithSamePhoneLines.length >= 2) {
        const latestLine = nameWithSamePhoneLines[nameWithSamePhoneLines.length - 1];
        const latestName = (IHC.stripPhoneFromText ? IHC.stripPhoneFromText(latestLine) : latestLine.replace(primaryPhone, '')).trim();
        if (latestName && splitThaiPersonName) {
          const sp = splitThaiPersonName(latestName);
          firstName = sp.firstName || latestName;
          lastName = sp.lastName || '';
        }
      }
    }

    const addrParts = [
      parsed?.address || '',
      parsed?.tambon ? `ต.${parsed.tambon}` : '',
      parsed?.amphoe ? `อ.${parsed.amphoe}` : '',
      parsed?.province ? `จ.${parsed.province}` : '',
      parsed?.postalCode || ''
    ].filter(Boolean);
    let address = addrParts.join(' ').replace(/\s{2,}/g, ' ').trim();

    // กรณีที่อยู่กับเบอร์โทรอยู่คนละบับเบิล หรือถูกคั่นด้วยเลขประจำตัวผู้เสียภาษี ทำให้ extractChatOrderData ยังไม่ได้ดึงที่อยู่หลัก
    if (!address && IHC.extractAddressParts) {
      const candidateAddrLines = shipScanText
        .split('\n')
        .map(l => (IHC.stripPhoneFromText ? IHC.stripPhoneFromText(l) : l).trim())
        .filter(l =>
          l &&
          !/^(?:เลขประจำตัวผู้เสียภาษี|หมายเลขประจำตัวผู้เสียภาษี|หมายเลขผู้เสียภาษี|เลขผู้เสียภาษี|เลขที่เสียภาษี|TAX\s*ID)/i.test(l) &&
          !(isCompanyEntityName && isCompanyEntityName(l)) &&
          /(?:เลขที่|หมู่ที่|หมู่\s*\d|ม\.\d|ซอย|ซ\.|ถนน|ถ\.|ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|กรุงเทพ|กทม|\b\d{5}\b)/.test(l)
        );
      if (candidateAddrLines.length > 0) {
        const fbAddr = IHC.extractAddressParts(candidateAddrLines);
        const fbParts = [
          fbAddr?.address || '',
          fbAddr?.tambon ? `ต.${fbAddr.tambon}` : '',
          fbAddr?.amphoe ? `อ.${fbAddr.amphoe}` : '',
          fbAddr?.province ? `จ.${fbAddr.province}` : '',
          fbAddr?.postalCode || ''
        ].filter(Boolean);
        address = fbParts.join(' ').replace(/\s{2,}/g, ' ').trim();
      }
    }

    const deliveryNote = detectDeliveryNoteFromText(hasSeparateVatSection ? shipSectionText : clean);
    const isPickupAddr = /รับสินค้า(?:เอง)?ที่สาขา|รับที่สาขา|รับที่ร้าน|รับหน้าร้าน/i.test(`${address} ${deliveryNote}`);
    if (!address && /รับสินค้าที่สาขา|รับสินค้าที่หน้าร้าน/.test(deliveryNote)) {
      address = deliveryNote.split(' / ')[0];
    } else if (address && !isPickupAddr && IHC.thaiAddressDb?.enrichAddressString) {
      const enrichedShip = IHC.thaiAddressDb.enrichAddressString(address);
      if (enrichedShip?.changed && enrichedShip.enriched) {
        address = enrichedShip.enriched;
      }
    }

    const vat = parsed?.vat && parsed.vat.hasVat ? parsed.vat : null;
    const vatAddrParts = vat
      ? [
          vat.address || '',
          vat.tambon ? `ต.${vat.tambon}` : '',
          vat.amphoe ? `อ.${vat.amphoe}` : '',
          vat.province ? `จ.${vat.province}` : '',
          vat.postalCode || ''
        ].filter(Boolean)
      : [];

    const taxDigits = String(vat?.taxId || '').replace(/\D/g, '');
    const isJur = Boolean(
      vat?.isJuristic ||
      /^0\d{12}$/.test(taxDigits) ||
      (!hasSeparateVatSection && isCompanyEntityName && isCompanyEntityName(firstName))
    );

    // เคสส่งในนามบริษัท + เลขประจำตัวผู้เสียภาษีในกล่องเดียว (ไม่มีหัวข้อ "ใบกำกับภาษี:" แยก)
    let vatCompanyName = (vat?.companyName || '').replace(/^จัดส่ง(?=(?:บริษัท|บจก\.?|บมจ\.?|หจก\.?|ห้างหุ้นส่วน))/i, '').trim();
    let vatBranch = cleanBranchLabel(vat?.branch || '');
    if (vat && isJur && !vatCompanyName && !hasSeparateVatSection && isCompanyEntityName && isCompanyEntityName(firstName)) {
      vatCompanyName = firstName.replace(/\(\s*สำนักงานใหญ่\s*\)|สำนักงานใหญ่|\(\s*สาขา[^)]*\)/gi, '').replace(/\s{2,}/g, ' ').trim();
    }
    if (vat && !vatBranch) {
      const branchSource = hasSeparateVatSection ? vatSectionText : clean;
      const bm = branchSource.match(/(\(\s*สำนักงานใหญ่\s*\)|สำนักงานใหญ่|\(\s*สาขา[^)]*\)|สาขา(?:ที่)?\s*[0-9A-Za-z\u0E00-\u0E7F]+)/i);
      vatBranch = bm ? cleanBranchLabel(bm[1]) : (isJur ? 'สำนักงานใหญ่' : '');
    }
    let vatAddress = vatAddrParts.join(' ').replace(/\s{2,}/g, ' ').trim();
    if (vat && !vatAddress && !hasSeparateVatSection && address) {
      vatAddress = address;
    } else if (vatAddress && IHC.thaiAddressDb?.enrichAddressString) {
      const enrichedVat = IHC.thaiAddressDb.enrichAddressString(vatAddress);
      if (enrichedVat?.changed && enrichedVat.enriched) {
        vatAddress = enrichedVat.enriched;
      }
    }
    if (!address && !hasSeparateVatSection && vatAddress) {
      address = vatAddress;
    }
    if (!firstName && !hasSeparateVatSection && vatCompanyName) {
      firstName = vatCompanyName;
      lastName = '';
    }
    const vatPhone = hasSeparateVatSection
      ? (vatSectionPhones.length > 0 ? vatSectionPhones.join(', ') : (vat?.phone || ''))
      : (vat?.phone || phone || '');
    const vatEmail = vat?.email || fallbackEmail || '';

    // ตัดชื่อบริษัทออกจากช่องที่อยู่จัดส่งถ้าซ้ำกับ firstName
    if (firstName && isCompanyEntityName && isCompanyEntityName(firstName)) {
      const cleanedCompany = firstName.replace(/\(\s*สำนักงานใหญ่\s*\)|สำนักงานใหญ่|\(\s*สาขา[^)]*\)/gi, '').replace(/\s{2,}/g, ' ').trim();
      firstName = cleanedCompany;
      lastName = '';
    }

    const singleNameMode = Boolean(
      (isCompanyEntityName && isCompanyEntityName(firstName)) ||
      (firstName && !lastName && /รับสินค้าที่สาขา|รับสินค้าที่หน้าร้าน/.test(deliveryNote))
    );

    const detectedPhones = hasSeparateVatSection ? shipPhones : allPhones;
    const detectedVatPhones = hasSeparateVatSection ? vatSectionPhones : allPhones;

    return {
      shirtSize,
      singleNameMode,
      detectedPhones,
      detectedVatPhones,
      firstName: sanitizeSpecialChars(firstName, true),
      lastName: sanitizeSpecialChars(lastName, true),
      phone,
      address: sanitizeSpecialChars(address, false),
      mapUrl,
      hasVat: Boolean(vat),
      vatType: isJur ? 'juristic' : 'individual',
      vatFirstName: sanitizeSpecialChars(vat?.firstName || (!hasSeparateVatSection && !isJur ? firstName : ''), true),
      vatLastName: sanitizeSpecialChars(vat?.lastName || (!hasSeparateVatSection && !isJur ? lastName : ''), true),
      vatCompanyName: sanitizeSpecialChars(vatCompanyName, false),
      vatBranch: sanitizeSpecialChars(vatBranch || (isJur ? 'สำนักงานใหญ่' : ''), false),
      vatTaxId: taxDigits || vat?.taxId || '',
      vatPhone,
      vatEmail,
      vatAddress: sanitizeSpecialChars(vatAddress, false)
    };
  }

  // แยกและจัดรูปแบบเบอร์โทรศัพท์หลายเบอร์ (รองรับคั่นด้วย , / หรือเว้นวรรค)
  function parsePhoneList(raw) {
    const clean = normalizeThaiDigits(normalizeThai(raw || '')).trim();
    if (!clean) return [];
    const tokens = clean.split(/[,;/\n]+/).map(s => s.trim()).filter(Boolean);
    const out = [];
    const seen = new Set();
    for (const tok of tokens) {
      const found = typeof extractAllPhoneNumbers === 'function' ? extractAllPhoneNumbers(tok) : [];
      if (found.length > 0) {
        for (const p of found) {
          if (!seen.has(p)) {
            seen.add(p);
            out.push(p);
          }
        }
      } else {
        const d = tok.replace(/\D/g, '');
        if (d && !seen.has(d)) {
          seen.add(d);
          out.push(d);
        }
      }
    }
    return out;
  }

  function validateFormState(state) {
    const errors = [];
    const s = state || {};
    const trim = (v) => normalizeThai(String(v || '')).replace(/\s+/g, ' ').trim();
    const digits = (v) => String(v || '').replace(/\D/g, '');

    const firstName = trim(s.firstName);
    const lastName = trim(s.lastName);
    const phoneList = parsePhoneList(s.phone);
    const address = trim(s.address);
    const mapUrl = trim(s.mapUrl);
    const isSingleName = Boolean(s.singleNameMode || (isCompanyEntityName && isCompanyEntityName(firstName)));
    const isPickup = /รับสินค้า(?:เอง)?ที่สาขา|รับที่สาขา|รับที่ร้าน|รับหน้าร้าน/i.test(address);

    if (!firstName) errors.push({ field: 'firstName', label: isSingleName ? 'ชื่อบริษัท / ผู้รับ' : 'ชื่อผู้รับ', reason: 'ยังไม่ได้กรอกชื่อผู้รับ' });
    if (!isSingleName && !lastName) errors.push({ field: 'lastName', label: 'นามสกุลผู้รับ', reason: 'ยังไม่ได้กรอกนามสกุลผู้รับ' });
    if (phoneList.length === 0) {
      errors.push({ field: 'phone', label: 'เบอร์โทรศัพท์', reason: 'ยังไม่ได้กรอกเบอร์โทรศัพท์' });
    } else {
      const badPhone = phoneList.find(p => !/^0\d{8,9}$/.test(p));
      if (badPhone) {
        errors.push({ field: 'phone', label: 'เบอร์โทรศัพท์', reason: `เบอร์ "${badPhone}" ต้องมี 9–10 หลักขึ้นต้นด้วย 0` });
      }
    }
    if (!address) {
      errors.push({ field: 'address', label: 'ที่อยู่จัดส่ง', reason: 'ยังไม่ได้กรอกที่อยู่จัดส่ง' });
    } else if (!isPickup) {
      const shipZipMatch = address.match(/\b(\d{5})\b/);
      if (!shipZipMatch) {
        errors.push({ field: 'address', label: 'รหัสไปรษณีย์จัดส่ง', reason: 'ไม่พบรหัสไปรษณีย์ 5 หลักในที่อยู่จัดส่ง' });
      } else if (IHC.thaiAddressDb?.isValidPostalCode && !IHC.thaiAddressDb.isValidPostalCode(shipZipMatch[1])) {
        errors.push({
          field: 'address',
          label: 'รหัสไปรษณีย์ไม่ถูกต้อง',
          reason: `ไม่พบรหัสไปรษณีย์ ${shipZipMatch[1]} ในระบบไปรษณีย์ไทย`
        });
      } else {
        const zipMismatch = checkPostalCodeProvinceMatch(address);
        if (zipMismatch) {
          errors.push({
            field: 'address',
            label: 'รหัสไปรษณีย์ไม่ตรงจังหวัด',
            reason: `ปณ. ${zipMismatch.zip} ไม่ตรงกับจังหวัด${zipMismatch.province} (ปกติขึ้นต้นด้วย ${zipMismatch.expectedPrefix})`
          });
        }
      }
      if (!hasHouseNumberInAddress(address)) {
        errors.push({ field: 'address', label: 'บ้านเลขที่', reason: 'ไม่พบบ้านเลขที่ / เลขที่ห้องในที่อยู่จัดส่ง' });
      }
    }
    if (mapUrl && !/^https?:\/\//i.test(mapUrl)) {
      errors.push({ field: 'mapUrl', label: 'Location Google Map', reason: 'ลิงก์แผนที่ควรขึ้นต้นด้วย https://' });
    }

    if (s.hasVat) {
      const isJuristic = s.vatType === 'juristic';
      const vatTaxDigits = digits(s.vatTaxId);
      const vatPhoneList = parsePhoneList(s.vatPhone);
      const vatEmail = trim(s.vatEmail);
      const vatAddress = trim(s.vatAddress);

      if (isJuristic) {
        if (!trim(s.vatCompanyName)) {
          errors.push({ field: 'vatCompanyName', label: 'ชื่อบริษัท (VAT)', reason: 'ยังไม่ได้กรอกชื่อบริษัท' });
        }
        if (!trim(s.vatBranch)) {
          errors.push({ field: 'vatBranch', label: 'สาขา (VAT)', reason: 'ยังไม่ได้ระบุสำนักงานใหญ่ / สาขา' });
        }
      } else {
        if (!trim(s.vatFirstName)) {
          errors.push({ field: 'vatFirstName', label: 'ชื่อผู้ขอ VAT', reason: 'ยังไม่ได้กรอกชื่อผู้ขอใบกำกับภาษี' });
        }
        if (!trim(s.vatLastName)) {
          errors.push({ field: 'vatLastName', label: 'นามสกุลผู้ขอ VAT', reason: 'ยังไม่ได้กรอกนามสกุลผู้ขอใบกำกับภาษี' });
        }
      }

      if (!vatTaxDigits) {
        errors.push({ field: 'vatTaxId', label: 'เลขประจำตัวผู้เสียภาษี', reason: 'ยังไม่ได้กรอกเลขประจำตัวผู้เสียภาษี 13 หลัก' });
      } else if (!/^\d{13}$/.test(vatTaxDigits)) {
        errors.push({ field: 'vatTaxId', label: 'เลขประจำตัวผู้เสียภาษี', reason: `เลขประจำตัวผู้เสียภาษีมี ${vatTaxDigits.length} หลัก (ต้องครบ 13 หลัก)` });
      } else if (!isValidThaiTaxId13(vatTaxDigits)) {
        errors.push({ field: 'vatTaxId', label: 'เลขประจำตัวผู้เสียภาษี', reason: 'เลข 13 หลักไม่ผ่านสูตร Checksum (อาจพิมพ์ผิดหลัก กรุณาเช็กกับลูกค้า)' });
      }

      if (vatPhoneList.length > 0) {
        const badVatPhone = vatPhoneList.find(p => !/^0\d{8,9}$/.test(p));
        if (badVatPhone) {
          errors.push({ field: 'vatPhone', label: 'เบอร์โทร (VAT)', reason: `เบอร์ VAT "${badVatPhone}" ต้องมี 9–10 หลักขึ้นต้นด้วย 0` });
        }
      }

      if (!vatEmail) {
        errors.push({ field: 'vatEmail', label: 'อีเมล (VAT)', reason: 'ยังไม่ได้กรอกอีเมลสำหรับใบกำกับภาษี' });
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(vatEmail)) {
        errors.push({ field: 'vatEmail', label: 'อีเมล (VAT)', reason: 'รูปแบบอีเมลไม่ถูกต้อง' });
      }

      if (!vatAddress) {
        errors.push({ field: 'vatAddress', label: 'ที่อยู่ (VAT)', reason: 'ยังไม่ได้กรอกที่อยู่ใบกำกับภาษี' });
      } else if (!/\b\d{5}\b/.test(vatAddress)) {
        errors.push({ field: 'vatAddress', label: 'รหัสไปรษณีย์ (VAT)', reason: 'ไม่พบรหัสไปรษณีย์ 5 หลักในที่อยู่ใบกำกับภาษี' });
      } else {
        const vatZipMismatch = checkPostalCodeProvinceMatch(vatAddress);
        if (vatZipMismatch) {
          errors.push({
            field: 'vatAddress',
            label: 'รหัสไปรษณีย์ VAT ไม่ตรงจังหวัด',
            reason: `ปณ. ${vatZipMismatch.zip} ไม่ตรงกับจังหวัด${vatZipMismatch.province} (ปกติขึ้นต้นด้วย ${vatZipMismatch.expectedPrefix})`
          });
        }
      }
    }

    return errors;
  }

  function formatShippingVatText(state) {
    const s = state || {};
    const trim = (v) => normalizeThai(String(v || '')).replace(/\s+/g, ' ').trim();
    const digits = (v) => String(v || '').replace(/\D/g, '');

    const lines = [];

    const shirt = trim(s.shirtSize);
    if (shirt && shirt !== 'ไม่รับ') {
      lines.push(`เสื้อ: ${shirt}`);
    }

    const fullName = [trim(s.firstName), trim(s.lastName)].filter(Boolean).join(' ');
    const phone = parsePhoneList(s.phone).join(', ');
    if (fullName || phone) {
      lines.push(`ลูกค้า: ${[fullName, phone].filter(Boolean).join(' ')}`);
    }

    const address = trim(s.address);
    if (address) {
      lines.push(`ที่อยู่: ${address}`);
    }

    const mapUrl = trim(s.mapUrl);
    if (mapUrl) {
      lines.push(`Location: ${mapUrl}`);
    }

    if (s.hasVat) {
      const vatLines = [];
      const isJuristic = s.vatType === 'juristic';
      if (isJuristic) {
        const comp = trim(s.vatCompanyName);
        const branch = trim(s.vatBranch);
        const branchFmt = branch ? (branch.startsWith('(') ? branch : `(${branch})`) : '';
        if (comp || branchFmt) {
          vatLines.push([comp, branchFmt].filter(Boolean).join(' '));
        }
      } else {
        const vatName = [trim(s.vatFirstName), trim(s.vatLastName)].filter(Boolean).join(' ');
        const branch = trim(s.vatBranch);
        const branchFmt = branch ? (branch.startsWith('(') ? branch : `(${branch})`) : '';
        if (vatName) vatLines.push([vatName, branchFmt].filter(Boolean).join(' '));
      }

      const taxId = digits(s.vatTaxId);
      if (taxId) vatLines.push(`เลขประจำตัวผู้เสียภาษี: ${taxId}`);

      const vatAddr = trim(s.vatAddress);
      if (vatAddr) vatLines.push(`ที่อยู่: ${vatAddr}`);

      const vatPhone = parsePhoneList(s.vatPhone).join(', ');
      if (vatPhone) vatLines.push(`เบอร์โทร: ${vatPhone}`);

      const vatEmail = trim(s.vatEmail);
      if (vatEmail) vatLines.push(`อีเมล: ${vatEmail}`);

      if (vatLines.length > 0) {
        if (lines.length > 0 && lines[lines.length - 1] !== '') lines.push('');
        lines.push('ใบกำกับภาษี:');
        lines.push(...vatLines);
      }
    }

    return lines.join('\n').trim();
  }

  function findZaapiComposerInput() {
    const candidates = Array.from(
      document.querySelectorAll('textarea, [contenteditable="true"][role="textbox"], [contenteditable="true"]')
    ).filter(el => {
      if (el.closest?.(`#${DRAWER_ID}, #chat-order-helper-box, #chat-form-paste-box`)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 20) return false;
      return r.top >= window.innerHeight * 0.35;
    });

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);
    return candidates[0];
  }

  function insertTextIntoZaapiComposer(text) {
    const composer = findZaapiComposerInput();
    if (!composer) return false;

    composer.focus();
    if (composer.tagName === 'TEXTAREA' || composer.tagName === 'INPUT') {
      const proto = composer.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      const current = composer.value || '';
      const next = current.trim() ? `${current.replace(/\s+$/, '')}\n\n${text}` : text;
      if (setter) setter.call(composer, next);
      else composer.value = next;
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      composer.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(composer);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
      const prefix = (composer.innerText || '').trim() ? '\n\n' : '';
      const ok = document.execCommand('insertText', false, prefix + text);
      if (ok) return true;
    } catch (_) {}

    composer.textContent = (composer.textContent || '').trim()
      ? `${composer.textContent.trim()}\n\n${text}`
      : text;
    composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return true;
  }

  async function copyToClipboard(text, targetDoc = null) {
    const doc = targetDoc || document;
    const win = doc.defaultView || window;
    try {
      if (win.navigator?.clipboard && typeof win.navigator.clipboard.writeText === 'function') {
        await win.navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = doc.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;left:-9999px;top:0;';
      doc.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = doc.execCommand('copy');
      ta.remove();
      if (ok) return true;
    } catch (_) {}
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    return false;
  }

  function removeDrawer() {
    const old = document.getElementById(DRAWER_ID);
    if (old) {
      if (typeof old.__ihcDragCleanup === 'function') old.__ihcDragCleanup();
      old.remove();
    }
  }

  function toggleDrawer() {
    if (document.getElementById(DRAWER_ID)) {
      removeDrawer();
      return;
    }
    openDrawer();
  }

  function ensureAppleCleanStyles() {
    if (!document.head) return;
    if (!document.getElementById('ihc-line-seed-font')) {
      try {
        const link = document.createElement('link');
        link.id = 'ihc-line-seed-font';
        link.rel = 'stylesheet';
        link.href = 'https://cdn.jsdelivr.net/gh/lazywasabi/thai-web-fonts@7/fonts/LINESeedSansTH/LINESeedSansTH.css';
        document.head.appendChild(link);
      } catch (_) {}
    }
    if (!document.getElementById('ihc-zaapi-apple-style')) {
      try {
        const st = document.createElement('style');
        st.id = 'ihc-zaapi-apple-style';
        st.textContent = `
          #${DRAWER_ID} {
            font-family: 'LINE Seed Sans TH', -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif !important;
            -webkit-font-smoothing: antialiased;
            transition: width 0.22s cubic-bezier(0.22, 1, 0.36, 1), border-radius 0.22s ease, background 0.22s ease, box-shadow 0.22s ease;
          }
          #${DRAWER_ID} input, #${DRAWER_ID} textarea, #${DRAWER_ID} button, #${DRAWER_ID} pre {
            font-family: inherit !important;
          }
          #${DRAWER_ID} input:focus, #${DRAWER_ID} textarea:focus {
            border-color: #0071e3 !important;
            background: rgba(255, 255, 255, 0.96) !important;
            box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.18) !important;
          }
          #${DRAWER_ID} .ihc-acard {
            background: rgba(255, 255, 255, 0.78);
            backdrop-filter: blur(14px);
            -webkit-backdrop-filter: blur(14px);
            border: 1px solid rgba(255, 255, 255, 0.90);
            border-radius: 16px;
            padding: 11px 12px;
            box-shadow:
              0 10px 26px -6px rgba(15, 23, 42, 0.08),
              0 2px 6px rgba(15, 23, 42, 0.04),
              inset 0 1px 0 rgba(255, 255, 255, 0.95);
            display: flex;
            flex-direction: column;
            gap: 8px;
            transition: box-shadow 0.18s ease, transform 0.18s ease;
          }
          #${DRAWER_ID} .ihc-acard:hover {
            box-shadow:
              0 14px 32px -6px rgba(15, 23, 42, 0.11),
              0 3px 8px rgba(15, 23, 42, 0.05),
              inset 0 1px 0 #ffffff;
          }
          #${DRAWER_ID} .ihc-abtn {
            transition: transform 0.14s ease, box-shadow 0.15s ease, filter 0.15s ease;
          }
          #${DRAWER_ID} .ihc-abtn:hover { filter: brightness(1.03); }
          #${DRAWER_ID} .ihc-abtn:active { transform: scale(0.98); }
          #${DRAWER_ID}.is-island {
            background: rgba(17, 17, 19, 0.90) !important;
            backdrop-filter: blur(26px) saturate(180%) !important;
            -webkit-backdrop-filter: blur(26px) saturate(180%) !important;
            border: 1px solid rgba(255, 255, 255, 0.16) !important;
            border-radius: 999px !important;
            box-shadow: 0 18px 40px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.16) !important;
            color: #ffffff !important;
          }
        `;
        document.head.appendChild(st);
      } catch (_) {}
    }
  }

  function openDrawer() {
    removeDrawer();
    if (!document.body) return;
    ensureAppleCleanStyles();

    const defaultState = {
      shirtSize: 'ไม่รับ',
      singleNameMode: false,
      detectedPhones: [],
      detectedVatPhones: [],
      firstName: '',
      lastName: '',
      phone: '',
      address: '',
      mapUrl: '',
      hasVat: false,
      vatType: 'individual',
      vatFirstName: '',
      vatLastName: '',
      vatCompanyName: '',
      vatBranch: '',
      vatTaxId: '',
      vatPhone: '',
      vatEmail: '',
      vatAddress: ''
    };
    const draft = loadDraft();
    const state = { ...defaultState, ...(draft || {}) };
    if (!Array.isArray(state.detectedPhones)) state.detectedPhones = [];
    if (!Array.isArray(state.detectedVatPhones)) state.detectedVatPhones = [];
    let currentDraftKey = getDraftStorageKey();
    let isMinimized = false;
    let isManualRawOpen = false;

    let savedPos = null;
    try {
      const p = JSON.parse(localStorage.getItem(POS_STORAGE_KEY) || 'null');
      if (p && Number.isFinite(p.left) && Number.isFinite(p.top)) savedPos = p;
    } catch (_) {}

    const panelW = Math.min(374, Math.max(308, window.innerWidth - 24));
    const initLeft = savedPos
      ? Math.max(8, Math.min(window.innerWidth - panelW - 8, savedPos.left))
      : Math.max(8, window.innerWidth - panelW - 14);
    const initTop = savedPos
      ? Math.max(8, Math.min(window.innerHeight - 120, savedPos.top))
      : 56;

    const drawer = document.createElement('div');
    drawer.id = DRAWER_ID;
    drawer.dataset.erpHelper = '1';
    drawer.style.cssText = `
      position: fixed;
      top: ${initTop}px;
      left: ${initLeft}px;
      width: ${panelW}px;
      max-height: calc(100vh - 70px);
      z-index: 2147483645;
      background: linear-gradient(180deg, rgba(247, 249, 252, 0.78) 0%, rgba(238, 241, 247, 0.74) 100%);
      backdrop-filter: blur(28px) saturate(190%);
      -webkit-backdrop-filter: blur(28px) saturate(190%);
      border: 1.5px solid rgba(255, 255, 255, 0.88);
      border-radius: 22px;
      box-shadow:
        0 30px 64px -12px rgba(15, 23, 42, 0.22),
        0 10px 24px -8px rgba(15, 23, 42, 0.10),
        0 0 0 1px rgba(0, 0, 0, 0.06),
        inset 0 1.5px 0 rgba(255, 255, 255, 0.95);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      font-family: 'LINE Seed Sans TH', -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
      font-size: 11.5px;
      color: #1d1d1f;
      box-sizing: border-box;
    `;

    const inputStyle = 'width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid rgba(0,0,0,0.07);border-radius:10px;font-size:11.5px;color:#1d1d1f;background:rgba(245,246,248,0.82);box-shadow:inset 0 1px 2px rgba(0,0,0,0.04);outline:none;transition:border-color 0.15s,background 0.15s,box-shadow 0.15s;';
    const labelStyle = 'display:block;font-size:10.5px;font-weight:700;color:#6e6e73;margin-bottom:4px;';
    const secHeadStyle = 'display:flex;align-items:center;justify-content:space-between;gap:6px;padding-bottom:5px;border-bottom:1px solid rgba(0,0,0,0.06);';
    const secTitleStyle = 'font-weight:800;font-size:11.5px;color:#6e6e73;letter-spacing:0.01em;';

    drawer.innerHTML = `
      <!-- Dynamic Island Mini-Pill (แสดงเฉพาะตอนย่อหน้าต่าง) -->
      <div id="ihc-drw-island" title="ลากเพื่อย้าย • คลิกเพื่อขยายหน้าต่างฟอร์ม" style="display:none;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px 8px 14px;cursor:move;user-select:none;min-height:48px;">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
          <span id="ihc-island-dot" style="width:9px;height:9px;border-radius:50%;background:#86868b;flex-shrink:0;"></span>
          <div style="min-width:0;">
            <div id="ihc-island-name" style="font-size:12.5px;font-weight:800;color:#ffffff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">ฟอร์มจัดส่ง/VAT</div>
            <div id="ihc-island-meta" style="font-size:10.5px;color:#a1a1aa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">พร้อมกรอก</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
          <button type="button" id="ihc-island-action" class="ihc-abtn" style="border:none;border-radius:999px;padding:5px 11px;background:linear-gradient(180deg,#0a84ff 0%,#0071e3 100%);color:#ffffff;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;box-shadow:0 3px 10px rgba(0,113,227,0.35);">วางทันที</button>
          <button type="button" id="ihc-island-expand" title="ขยายหน้าต่าง" style="border:none;background:rgba(255,255,255,0.14);color:#ffffff;width:26px;height:26px;border-radius:999px;font-size:14px;font-weight:700;cursor:pointer;line-height:1;">+</button>
        </div>
      </div>

      <!-- Header (Apple Liquid Depth Glass) -->
      <div id="ihc-drw-header" title="ลากแถบนี้เพื่อย้ายตำแหน่งหน้าต่าง" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:14px 17px 12px;background:rgba(255,255,255,0.68);border-bottom:1px solid rgba(255,255,255,0.75);color:#1d1d1f;cursor:move;user-select:none;">
        <div style="min-width:0;">
          <div style="font-weight:800;font-size:15px;letter-spacing:-0.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">ข้อมูลจัดส่ง &amp; ใบกำกับภาษี</div>
          <div id="ihc-drw-sub" style="font-size:11px;color:#6e6e73;margin-top:1px;">ลากเพื่อย้าย • กด — เพื่อย่อเป็นแคปซูล</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <div id="ihc-drw-ring" title="ความครบถ้วนของข้อมูล" style="width:30px;height:30px;border-radius:50%;background:conic-gradient(#d1d5db 0% 100%);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
            <div id="ihc-drw-ring-txt" style="width:22px;height:22px;border-radius:50%;background:#ffffff;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:800;color:#6e6e73;">0%</div>
          </div>
          <span id="ihc-drw-badge" style="padding:4px 9px;border-radius:999px;font-size:10.5px;font-weight:700;background:rgba(245,245,247,0.9);color:#6e6e73;white-space:nowrap;">พร้อมกรอก</span>
          <button type="button" id="ihc-drw-popout" title="แยกหน้าต่างลอยออกนอกเบราว์เซอร์ (ย้ายไปจออื่น / ลอยทับทุกโปรแกรม)" style="border:none;background:rgba(255,255,255,0.85);color:#0071e3;width:27px;height:27px;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;line-height:1;box-shadow:0 1px 3px rgba(0,0,0,0.08);">↗</button>
          <button type="button" id="ihc-drw-min" title="ย่อเป็น Dynamic Island" style="border:none;background:rgba(255,255,255,0.85);color:#6e6e73;width:27px;height:27px;border-radius:999px;font-size:14px;font-weight:700;cursor:pointer;line-height:1;box-shadow:0 1px 3px rgba(0,0,0,0.08);">—</button>
          <button type="button" id="ihc-drw-close" title="ปิดหน้าต่าง" style="border:none;background:rgba(255,255,255,0.85);color:#6e6e73;width:27px;height:27px;border-radius:999px;font-size:16px;cursor:pointer;line-height:1;box-shadow:0 1px 3px rgba(0,0,0,0.08);">×</button>
        </div>
      </div>

      <!-- Body -->
      <div id="ihc-drw-body" style="flex:1;overflow-y:auto;padding:13px 15px;display:flex;flex-direction:column;gap:11px;">
        <!-- แถบโหมดจิ้มเลือกข้อความในแชท (แสดงเฉพาะตอนเปิดโหมด) -->
        <div id="ihc-drw-pick-bar" style="display:none;background:#e8f3ff;border:1px solid rgba(0,113,227,0.35);border-radius:14px;padding:10px 12px;flex-direction:column;gap:8px;box-shadow:0 4px 12px rgba(0,113,227,0.12);">
          <div style="font-size:12px;font-weight:700;color:#005bb5;">👆 คลิกเลือกกล่องข้อความในแชท (เลือกได้หลายกล่อง)</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span id="ihc-drw-pick-count" style="font-size:11.5px;font-weight:700;color:#1d1d1f;">เลือกแล้ว 0 กล่อง</span>
            <div style="display:flex;gap:6px;">
              <button type="button" id="ihc-drw-pick-apply" class="ihc-abtn" style="border:none;background:#0071e3;color:#ffffff;padding:5px 12px;border-radius:999px;font-size:11.5px;font-weight:700;cursor:pointer;">ดึงที่เลือก</button>
              <button type="button" id="ihc-drw-pick-cancel" class="ihc-abtn" style="border:none;background:#ffffff;color:#6e6e73;padding:5px 11px;border-radius:999px;font-size:11.5px;font-weight:700;cursor:pointer;">ยกเลิก</button>
            </div>
          </div>
        </div>

        <!-- ส่วนที่ 1: ดึงข้อมูลจากแชท -->
        <div class="ihc-acard" style="gap:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="${secTitleStyle}">ดึงข้อมูลจากแชท</span>
            <div style="display:flex;align-items:center;gap:8px;">
              <button type="button" id="ihc-drw-autopull-toggle" title="เปิด/ปิด การดึงข้อมูลอัตโนมัติทันทีเมื่อเปิดหรือสลับแชท" style="border:none;background:rgba(52,199,89,0.14);color:#1d7a36;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;">⚡ ดึงออโต้: เปิด</button>
              <button type="button" id="ihc-drw-toggle-raw" style="border:none;background:transparent;color:#0071e3;font-size:11.5px;font-weight:700;cursor:pointer;padding:0;">วางข้อความเอง</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1.45fr 1fr;gap:7px;">
            <button type="button" id="ihc-drw-pull-chat" class="ihc-abtn" style="border:none;background:#0071e3;color:#ffffff;padding:10px 12px;border-radius:999px;font-size:12.5px;font-weight:700;cursor:pointer;box-shadow:0 3px 12px rgba(0,113,227,0.28);">
              ดึงข้อมูลอัตโนมัติ
            </button>
            <button type="button" id="ihc-drw-pick-chat" class="ihc-abtn" title="คลิกเลือกกล่องข้อความในแชทด้วยตัวเอง" style="border:none;background:rgba(0,113,227,0.10);color:#0071e3;padding:10px 10px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;">
              จิ้มเลือกจากแชท
            </button>
          </div>
          <div id="ihc-drw-raw-wrap" style="display:none;flex-direction:column;gap:7px;padding-top:6px;border-top:1px solid rgba(0,0,0,0.06);">
            <textarea id="ihc-drw-raw" rows="3" placeholder="วางข้อความดิบที่ลูกค้าส่งมา แล้วกด แยกข้อมูลใส่ฟอร์ม..." style="${inputStyle}resize:vertical;min-height:54px;"></textarea>
            <button type="button" id="ihc-drw-parse-btn" class="ihc-abtn" style="align-self:flex-end;border:none;background:rgba(0,113,227,0.10);color:#0071e3;padding:6px 14px;border-radius:999px;font-size:11.5px;font-weight:700;cursor:pointer;">แยกข้อมูลใส่ฟอร์ม</button>
          </div>
        </div>

        <!-- กล่องแจ้งเตือนข้อมูลไม่ครบ -->
        <div id="ihc-drw-warn" style="display:none;background:#fff5f5;border:1px solid rgba(255,59,48,0.32);border-radius:14px;padding:11px 13px;color:#b91c1c;font-size:11.5px;line-height:1.55;box-shadow:0 4px 12px rgba(255,59,48,0.08);"></div>

        <!-- ส่วนที่ 2: ข้อมูลจัดส่ง -->
        <div class="ihc-acard">
          <div style="${secHeadStyle}">
            <span style="${secTitleStyle}">ข้อมูลจัดส่ง</span>
            <div style="display:flex;align-items:center;gap:5px;">
              <button type="button" id="ihc-drw-pull-ship-only" title="ดึงเฉพาะข้อมูลจัดส่งจากแชท (ไม่ทับส่วน VAT)" style="border:none;background:rgba(0,113,227,0.10);color:#0071e3;padding:3px 9px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;">ดึงจัดส่ง</button>
              <button type="button" id="ihc-drw-single-name-btn" title="เปิดเมื่อส่งในนามบริษัทหรือผู้รับมีแค่ชื่อเดียว (ไม่บังคับนามสกุล)" style="border:none;background:#f5f5f7;color:#6e6e73;padding:3px 9px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;">ชื่อบริษัท / ชื่อเดียว</button>
            </div>
          </div>

          <div>
            <label style="${labelStyle}">ไซส์เสื้อแถม</label>
            <div id="ihc-drw-shirt-pills" style="display:flex;flex-wrap:wrap;gap:5px;">
              ${SHIRT_SIZES.map(sz => `<button type="button" data-shirt="${sz}" style="padding:5px 11px;border-radius:999px;border:none;background:#f5f5f7;color:#1d1d1f;font-size:11.5px;font-weight:700;cursor:pointer;transition:all 0.14s;">${sz}</button>`).join('')}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div>
              <label id="ihc-lbl-firstName" style="${labelStyle}">ชื่อ *</label>
              <input id="ihc-f-firstName" type="text" placeholder="ชื่อจริง" style="${inputStyle}">
            </div>
            <div>
              <label id="ihc-lbl-lastName" style="${labelStyle}">นามสกุล *</label>
              <input id="ihc-f-lastName" type="text" placeholder="นามสกุล" style="${inputStyle}">
            </div>
          </div>

          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">
              <label style="font-size:11px;font-weight:700;color:#6e6e73;margin:0;">เบอร์โทรศัพท์ *</label>
              <button type="button" data-qcopy="phone" style="border:none;background:transparent;color:#0071e3;font-size:10.5px;font-weight:700;cursor:pointer;padding:0;">คัดลอก</button>
            </div>
            <input id="ihc-f-phone" type="text" placeholder="08xxxxxxxx (หลายเบอร์คั่นด้วย ,)" style="${inputStyle}">
            <div id="ihc-ship-phone-chips" style="display:none;flex-wrap:wrap;align-items:center;gap:5px;margin-top:6px;"></div>
          </div>

          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;gap:6px;">
              <label style="font-size:11px;font-weight:700;color:#6e6e73;margin:0;">ที่อยู่จัดส่ง (รวม ตำบล อำเภอ จังหวัด ปณ. 5 หลัก) *</label>
              <div style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
                <button type="button" data-addr-search-toggle="address" title="ค้นหาตำบล/อำเภอ/จังหวัด/ปณ. จาก 7,436 ตำบล" style="border:none;background:transparent;color:#6e6e73;font-size:10.5px;font-weight:700;cursor:pointer;padding:0;">🔍 ค้นหา</button>
                <button type="button" data-enrich="address" title="เติม ต./อ./จ./ปณ. อัตโนมัติจากฐานข้อมูล 7,436 ตำบล" style="border:none;background:transparent;color:#1d7a36;font-size:10.5px;font-weight:700;cursor:pointer;padding:0;">เติม ต./อ./จ.</button>
                <button type="button" data-qcopy="address" style="border:none;background:transparent;color:#0071e3;font-size:10.5px;font-weight:700;cursor:pointer;padding:0;">คัดลอก</button>
              </div>
            </div>
            <div id="ihc-addr-search-wrap-address" style="display:none;flex-direction:column;gap:4px;margin-bottom:6px;">
              <input id="ihc-addr-search-input-address" type="text" placeholder="พิมพ์ชื่อตำบล / อำเภอ / ปณ. เช่น บางรัก หรือ 1054..." style="${inputStyle}background:#ffffff;border-color:rgba(0,113,227,0.35);">
              <div id="ihc-addr-search-list-address" style="display:none;flex-direction:column;background:#ffffff;border:1px solid rgba(0,0,0,0.08);border-radius:12px;overflow:hidden;box-shadow:0 8px 20px rgba(0,0,0,0.08);max-height:175px;overflow-y:auto;"></div>
            </div>
            <textarea id="ihc-f-address" rows="3" placeholder="บ้านเลขที่ หมู่ ซอย ถนน ต.xxx อ.xxx จ.xxx 10xxx" style="${inputStyle}resize:vertical;"></textarea>
            <div id="ihc-ship-addr-suggest" style="display:none;flex-wrap:wrap;align-items:center;gap:4px;margin-top:6px;"></div>
          </div>

          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">
              <label style="font-size:11px;font-weight:700;color:#6e6e73;margin:0;">Location Google Map <span style="font-weight:400;color:#86868b;">(ไม่บังคับ)</span></label>
              <button type="button" id="ihc-drw-open-map" style="display:none;border:none;background:transparent;color:#0071e3;font-size:10.5px;font-weight:700;cursor:pointer;padding:0;">เปิด Map ↗</button>
            </div>
            <input id="ihc-f-mapUrl" type="text" placeholder="https://maps.app.goo.gl/..." style="${inputStyle}">
          </div>
        </div>

        <!-- ส่วนที่ 3: ตัวเลือกเพิ่มเติม -->
        <div>
          <button type="button" id="ihc-drw-add-vat-btn" class="ihc-abtn" style="width:100%;padding:10px 10px;border-radius:14px;border:1px solid rgba(0,0,0,0.06);background:#ffffff;color:#0071e3;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,0.04);">+ ใบกำกับภาษี (VAT)</button>
        </div>

        <!-- การ์ดเสริม: ใบกำกับภาษี (แสดงเฉพาะเมื่อมีข้อมูล VAT หรือกดเปิด) -->
        <div id="ihc-drw-vat-card" class="ihc-acard" style="display:none;">
          <div style="${secHeadStyle}">
            <div style="display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap;">
              <span style="${secTitleStyle}">ใบกำกับภาษี (VAT)</span>
              <span id="ihc-vat-diff-badge" style="display:none;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(0,113,227,0.12);color:#0071e3;white-space:nowrap;">ที่อยู่ VAT แยกจากจัดส่ง</span>
            </div>
            <button type="button" id="ihc-drw-hide-vat-btn" style="border:none;background:#f5f5f7;color:#6e6e73;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;cursor:pointer;flex-shrink:0;">ไม่มี VAT</button>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
            <div style="display:flex;background:#f5f5f7;padding:3px;border-radius:999px;gap:2px;">
              <button type="button" id="ihc-vat-type-ind" style="padding:4px 12px;border-radius:999px;border:none;background:#1d1d1f;color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;">บุคคลธรรมดา</button>
              <button type="button" id="ihc-vat-type-jur" style="padding:4px 12px;border-radius:999px;border:none;background:transparent;color:#6e6e73;font-size:11.5px;font-weight:700;cursor:pointer;">นิติบุคคล</button>
            </div>
            <div style="display:flex;align-items:center;gap:5px;">
              <button type="button" id="ihc-drw-pull-vat-only" title="ดึงเฉพาะข้อมูลใบกำกับภาษีจากแชท (ไม่ทับส่วนจัดส่ง)" style="border:none;background:rgba(52,199,89,0.14);color:#1d7a36;padding:5px 9px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;">ดึง VAT</button>
              <button type="button" id="ihc-vat-copy-ship" style="border:none;background:rgba(0,113,227,0.10);color:#0071e3;padding:5px 9px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;">ก๊อปจากจัดส่ง</button>
            </div>
          </div>

          <div id="ihc-vat-ind-fields" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div>
              <label style="${labelStyle}">ชื่อ (VAT) *</label>
              <input id="ihc-f-vatFirstName" type="text" placeholder="ชื่อ" style="${inputStyle}">
            </div>
            <div>
              <label style="${labelStyle}">นามสกุล (VAT) *</label>
              <input id="ihc-f-vatLastName" type="text" placeholder="นามสกุล" style="${inputStyle}">
            </div>
          </div>

          <div id="ihc-vat-jur-fields" style="display:none;flex-direction:column;gap:8px;">
            <div>
              <label style="${labelStyle}">ชื่อบริษัท / นิติบุคคล *</label>
              <input id="ihc-f-vatCompanyName" type="text" placeholder="บริษัท ... จำกัด" style="${inputStyle}">
            </div>
          </div>

          <div>
            <label id="ihc-lbl-vatBranch" style="${labelStyle}">สำนักงานใหญ่ / สาขา <span style="font-weight:400;color:#86868b;">(เช่น สำนักงานใหญ่, สาขา 002, สาขา 2)</span></label>
            <div style="display:flex;gap:5px;">
              <input id="ihc-f-vatBranch" type="text" placeholder="สำนักงานใหญ่ หรือ สาขา 002 / สาขา 2" style="${inputStyle}">
              <button type="button" id="ihc-vat-hq-btn" style="flex-shrink:0;border:none;background:#f5f5f7;color:#1d1d1f;padding:0 9px;border-radius:10px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">สนง.ใหญ่</button>
              <button type="button" id="ihc-vat-br-btn" title="กรอกเลขสาขา เช่น สาขา 002 หรือ สาขา 2" style="flex-shrink:0;border:none;background:rgba(0,113,227,0.10);color:#0071e3;padding:0 9px;border-radius:10px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;">+ สาขา</button>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;align-items:end;">
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;gap:4px;">
                <label style="font-size:11px;font-weight:700;color:#6e6e73;margin:0;white-space:nowrap;">เลขผู้เสียภาษี * <span id="ihc-tax-chk" style="font-weight:700;"></span></label>
                <button type="button" data-qcopy="vatTaxId" style="border:none;background:transparent;color:#0071e3;font-size:10.5px;font-weight:700;cursor:pointer;padding:0;flex-shrink:0;">คัดลอก</button>
              </div>
              <input id="ihc-f-vatTaxId" type="text" maxlength="17" placeholder="13 หลัก" style="${inputStyle}">
            </div>
            <div>
              <label style="${labelStyle}">เบอร์โทร (VAT) <span style="font-weight:400;color:#86868b;">(ไม่บังคับ)</span></label>
              <input id="ihc-f-vatPhone" type="text" placeholder="08xxxxxxxx (ไม่บังคับ)" style="${inputStyle}">
            </div>
          </div>
          <div id="ihc-vat-phone-chips" style="display:none;flex-wrap:wrap;align-items:center;gap:5px;margin-top:-3px;"></div>

          <div>
            <label style="${labelStyle}">อีเมล (VAT) *</label>
            <input id="ihc-f-vatEmail" type="email" placeholder="name@email.com" style="${inputStyle}">
          </div>

          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;gap:6px;">
              <label style="font-size:11px;font-weight:700;color:#6e6e73;margin:0;">ที่อยู่ใบกำกับภาษี (รวม ปณ. 5 หลัก) *</label>
              <div style="display:flex;align-items:center;gap:7px;flex-shrink:0;">
                <button type="button" data-addr-search-toggle="vatAddress" title="ค้นหาตำบล/อำเภอ/จังหวัด/ปณ. จาก 7,436 ตำบล" style="border:none;background:transparent;color:#6e6e73;font-size:10.5px;font-weight:700;cursor:pointer;padding:0;">🔍 ค้นหา</button>
                <button type="button" data-enrich="vatAddress" title="เติม ต./อ./จ./ปณ. อัตโนมัติจากฐานข้อมูล 7,436 ตำบล" style="border:none;background:transparent;color:#1d7a36;font-size:10.5px;font-weight:700;cursor:pointer;padding:0;">เติม ต./อ./จ.</button>
              </div>
            </div>
            <div id="ihc-addr-search-wrap-vatAddress" style="display:none;flex-direction:column;gap:4px;margin-bottom:6px;">
              <input id="ihc-addr-search-input-vatAddress" type="text" placeholder="พิมพ์ชื่อตำบล / อำเภอ / ปณ. เช่น บางรัก หรือ 1054..." style="${inputStyle}background:#ffffff;border-color:rgba(0,113,227,0.35);">
              <div id="ihc-addr-search-list-vatAddress" style="display:none;flex-direction:column;background:#ffffff;border:1px solid rgba(0,0,0,0.08);border-radius:12px;overflow:hidden;box-shadow:0 8px 20px rgba(0,0,0,0.08);max-height:175px;overflow-y:auto;"></div>
            </div>
            <textarea id="ihc-f-vatAddress" rows="3" placeholder="ที่อยู่ตามใบกำกับภาษี..." style="${inputStyle}resize:vertical;"></textarea>
            <div id="ihc-vat-addr-suggest" style="display:none;flex-wrap:wrap;align-items:center;gap:4px;margin-top:6px;"></div>
          </div>
        </div>

        <!-- พรีวิวข้อความที่จะวาง -->
        <div class="ihc-acard" style="gap:5px;padding:11px 13px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <div style="font-size:11px;font-weight:700;color:#86868b;">ตัวอย่างข้อความผลลัพธ์</div>
            <button type="button" id="ihc-drw-send-confirm" title="สร้างข้อความสุภาพส่งให้ลูกค้าทวนยืนยันข้อมูล" style="border:none;background:rgba(52,199,89,0.14);color:#1d7a36;padding:3px 10px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;">ส่งทวนยืนยันลูกค้า</button>
          </div>
          <pre id="ihc-drw-preview" style="margin:0;white-space:pre-wrap;word-break:break-word;font-size:11.5px;color:#1d1d1f;line-height:1.5;min-height:30px;">(กรอกหรือดึงข้อมูลด้านบน)</pre>
        </div>
      </div>

      <!-- Footer (Apple Liquid Depth Glass) -->
      <div id="ihc-drw-footer" style="padding:12px 15px 14px;border-top:1px solid rgba(255,255,255,0.75);background:rgba(255,255,255,0.72);display:flex;flex-direction:column;gap:8px;">
        <div id="ihc-drw-toast" style="display:none;font-size:11.5px;font-weight:700;text-align:center;padding:5px 10px;border-radius:999px;"></div>
        <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:8px;">
          <button type="button" id="ihc-drw-insert" class="ihc-abtn" style="border:none;background:linear-gradient(180deg,#0a84ff 0%,#0071e3 100%);color:#ffffff;padding:9px 12px;border-radius:999px;font-size:12.5px;font-weight:700;cursor:pointer;box-shadow:0 6px 16px rgba(0,113,227,0.32),inset 0 1px 0 rgba(255,255,255,0.28);">วางลงช่องแชท Zaapi</button>
          <button type="button" id="ihc-drw-copy" class="ihc-abtn" style="border:none;background:linear-gradient(180deg,#2c2c2e 0%,#1d1d1f 100%);color:#ffffff;padding:9px 12px;border-radius:999px;font-size:12.5px;font-weight:700;cursor:pointer;box-shadow:0 5px 14px rgba(0,0,0,0.22),inset 0 1px 0 rgba(255,255,255,0.14);">คัดลอกข้อความ</button>
        </div>
        <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:8px;">
          <button type="button" id="ihc-drw-admeta" class="ihc-abtn" style="border:none;background:rgba(0,113,227,0.10);color:#0071e3;padding:7px 10px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;">ส่งวางหน้า Admeta</button>
          <button type="button" id="ihc-drw-clear" class="ihc-abtn" style="border:none;background:rgba(245,245,247,0.9);color:#6e6e73;padding:7px 10px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer;">ล้างข้อมูล</button>
        </div>
      </div>
    `;

    document.body.appendChild(drawer);

    const $d = (sel) => drawer.querySelector(sel);
    const fieldIds = [
      'firstName', 'lastName', 'phone', 'address', 'mapUrl',
      'vatFirstName', 'vatLastName', 'vatCompanyName', 'vatBranch', 'vatTaxId', 'vatPhone', 'vatEmail', 'vatAddress'
    ];

    // ระบบลากย้ายหน้าต่าง (รองรับทั้งแถบหัวปกติและ Dynamic Island Mini-Pill)
    const headerEl = $d('#ihc-drw-header');
    const islandEl = $d('#ihc-drw-island');
    let dragging = false;
    let dragMoved = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragOffX = 0;
    let dragOffY = 0;
    const onMouseDown = (e) => {
      if (e.target.closest('button')) return;
      dragging = true;
      dragMoved = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      const r = drawer.getBoundingClientRect();
      dragOffX = e.clientX - r.left;
      dragOffY = e.clientY - r.top;
      e.preventDefault();
    };
    const onMouseMove = (e) => {
      if (!dragging) return;
      if (Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) > 4) dragMoved = true;
      const maxLeft = Math.max(8, window.innerWidth - drawer.offsetWidth - 8);
      const maxTop = Math.max(8, window.innerHeight - 54);
      const nextLeft = Math.max(8, Math.min(maxLeft, e.clientX - dragOffX));
      const nextTop = Math.max(8, Math.min(maxTop, e.clientY - dragOffY));
      drawer.style.left = `${nextLeft}px`;
      drawer.style.top = `${nextTop}px`;
    };
    const onMouseUp = () => {
      if (!dragging) return;
      dragging = false;
      const r = drawer.getBoundingClientRect();
      try {
        localStorage.setItem(POS_STORAGE_KEY, JSON.stringify({ left: Math.round(r.left), top: Math.round(r.top) }));
      } catch (_) {}
    };
    headerEl.addEventListener('mousedown', onMouseDown);
    islandEl.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    drawer.__ihcDragCleanup = () => {
      headerEl.removeEventListener('mousedown', onMouseDown);
      islandEl.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    // แยกหน้าต่างลอยออกนอกเบราว์เซอร์ (Document Picture-in-Picture — ย้ายไปจออื่น / ลอยทับทุกหน้าต่างได้)
    let pipWindow = null;
    const savedInlineStyle = drawer.style.cssText;

    const dockBackFromPopout = () => {
      if (!pipWindow) return;
      const w = pipWindow;
      pipWindow = null;
      try {
        drawer.style.cssText = savedInlineStyle;
        if (document.body && drawer.parentNode !== document.body) {
          document.body.appendChild(drawer);
        }
        const popBtn = $d('#ihc-drw-popout');
        if (popBtn) {
          popBtn.textContent = '↗';
          popBtn.title = 'แยกหน้าต่างลอยออกนอกเบราว์เซอร์ (ย้ายไปจออื่น / ลอยทับทุกโปรแกรม)';
        }
        const minBtn = $d('#ihc-drw-min');
        if (minBtn) minBtn.style.display = 'inline-block';
      } catch (_) {}
      try {
        if (!w.closed) w.close();
      } catch (_) {}
    };

    const popoutBtn = $d('#ihc-drw-popout');
    if (popoutBtn) {
      if (!window.documentPictureInPicture || typeof window.documentPictureInPicture.requestWindow !== 'function') {
        popoutBtn.style.display = 'none';
      } else {
        popoutBtn.onclick = async () => {
          if (pipWindow) {
            dockBackFromPopout();
            return;
          }
          try {
            if (isMinimized) setMinimized(false);
            const w = await window.documentPictureInPicture.requestWindow({
              width: panelW + 8,
              height: Math.min(760, Math.max(580, window.innerHeight - 60))
            });
            pipWindow = w;
            w.document.title = 'ฟอร์มจัดส่ง & ใบกำกับภาษี';
            w.document.body.style.cssText = 'margin:0;padding:0;overflow:hidden;background:#f5f5f7;';

            const fontLink = document.getElementById('ihc-line-seed-font');
            if (fontLink) w.document.head.appendChild(fontLink.cloneNode(true));
            const styleTag = document.getElementById('ihc-zaapi-apple-style');
            if (styleTag) w.document.head.appendChild(styleTag.cloneNode(true));

            drawer.style.position = 'static';
            drawer.style.top = '0';
            drawer.style.left = '0';
            drawer.style.width = '100%';
            drawer.style.height = '100vh';
            drawer.style.maxHeight = '100vh';
            drawer.style.borderRadius = '0';
            drawer.style.boxShadow = 'none';
            w.document.body.appendChild(drawer);

            popoutBtn.textContent = '↙';
            popoutBtn.title = 'ดึงหน้าต่างกลับเข้าหน้า Zaapi';
            const minBtn = $d('#ihc-drw-min');
            if (minBtn) minBtn.style.display = 'none';

            w.addEventListener('pagehide', () => {
              if (pipWindow === w) dockBackFromPopout();
            }, { once: true });
          } catch (err) {
            showDrawerToast('เบราว์เซอร์ไม่อนุญาตให้แยกหน้าต่างในโหมดนี้', true);
          }
        };
      }
    }

    // ย่อเป็น Dynamic Island Mini-Pill / ขยายกลับเป็นหน้าต่างเต็ม
    const setMinimized = (nextMin) => {
      isMinimized = Boolean(nextMin);
      drawer.classList.toggle('is-island', isMinimized);
      islandEl.style.display = isMinimized ? 'flex' : 'none';
      headerEl.style.display = isMinimized ? 'none' : 'flex';
      $d('#ihc-drw-body').style.display = isMinimized ? 'none' : 'flex';
      $d('#ihc-drw-footer').style.display = isMinimized ? 'none' : 'flex';
      drawer.style.width = isMinimized ? '316px' : `${panelW}px`;
      // กันหน้าต่างล้นขอบขวาเมื่อขยายกลับ
      if (!isMinimized) {
        const r = drawer.getBoundingClientRect();
        const maxLeft = Math.max(8, window.innerWidth - panelW - 8);
        if (r.left > maxLeft) drawer.style.left = `${maxLeft}px`;
      }
    };
    $d('#ihc-drw-min').onclick = () => setMinimized(true);
    $d('#ihc-island-expand').onclick = () => setMinimized(false);
    islandEl.addEventListener('click', (e) => {
      if (dragMoved || e.target.closest('button')) return;
      setMinimized(false);
    });
    $d('#ihc-island-action').onclick = (e) => {
      e.stopPropagation();
      const errs = validateFormState(state);
      if (errs.length > 0) {
        setMinimized(false);
        updatePreview(true);
        return;
      }
      executeAction('insert', false);
    };

    // เปิด/พับช่องวางข้อความเอง
    $d('#ihc-drw-toggle-raw').onclick = () => {
      isManualRawOpen = !isManualRawOpen;
      $d('#ihc-drw-raw-wrap').style.display = isManualRawOpen ? 'flex' : 'none';
      $d('#ihc-drw-toggle-raw').textContent = isManualRawOpen ? 'ซ่อนช่องวางเอง ▴' : 'วางข้อความเอง ▾';
    };

    const showDrawerToast = (msg, isError = false) => {
      const t = $d('#ihc-drw-toast');
      if (!t) return;
      t.style.display = 'block';
      t.style.background = isError ? '#fef2f2' : '#ecfdf5';
      t.style.color = isError ? '#b91c1c' : '#047857';
      t.textContent = msg;
      clearTimeout(t._tmr);
      t._tmr = setTimeout(() => { t.style.display = 'none'; }, 3500);
    };

    const updateHeaderStatusBadge = () => {
      const badge = $d('#ihc-drw-badge');
      const ring = $d('#ihc-drw-ring');
      const ringTxt = $d('#ihc-drw-ring-txt');
      const islandDot = $d('#ihc-island-dot');
      const islandName = $d('#ihc-island-name');
      const islandMeta = $d('#ihc-island-meta');
      const islandAct = $d('#ihc-island-action');

      const hasAny = Boolean(state.firstName || state.phone || state.address);
      const errs = hasAny ? validateFormState(state) : [];
      const totalChecks = state.hasVat ? 8 : 4;
      const pct = !hasAny ? 0 : Math.max(10, Math.round(((totalChecks - Math.min(errs.length, totalChecks)) / totalChecks) * 100));

      const fullName = [state.firstName, state.lastName].filter(Boolean).join(' ').trim();
      const chatName = normalizeThai(IHC.zaapi?.extractChatHeaderInfo?.()?.contactName || '').trim();
      if (islandName) islandName.textContent = fullName || chatName || 'ฟอร์มจัดส่ง/VAT';

      if (!hasAny) {
        if (badge) {
          badge.style.background = 'rgba(245,245,247,0.9)';
          badge.style.color = '#6e6e73';
          badge.textContent = 'พร้อมกรอก';
        }
        if (ring) ring.style.background = 'conic-gradient(#d1d5db 0% 100%)';
        if (ringTxt) { ringTxt.textContent = '0%'; ringTxt.style.color = '#6e6e73'; }
        if (islandDot) { islandDot.style.background = '#86868b'; islandDot.style.boxShadow = 'none'; }
        if (islandMeta) { islandMeta.textContent = 'ยังไม่มีข้อมูล • คลิกเพื่อเปิด'; islandMeta.style.color = '#a1a1aa'; }
        if (islandAct) {
          islandAct.textContent = 'เปิดฟอร์ม';
          islandAct.style.background = 'rgba(255,255,255,0.16)';
        }
        return;
      }

      if (errs.length === 0) {
        if (badge) {
          badge.style.background = 'rgba(52,199,89,0.16)';
          badge.style.color = '#1d7a36';
          badge.textContent = 'ครบพร้อมวาง ✓';
        }
        if (ring) ring.style.background = 'conic-gradient(#22c55e 0% 100%)';
        if (ringTxt) { ringTxt.textContent = '100%'; ringTxt.style.color = '#15803d'; }
        if (islandDot) { islandDot.style.background = '#34c759'; islandDot.style.boxShadow = '0 0 10px #34c759'; }
        const extras = [];
        if (state.shirtSize && state.shirtSize !== 'ไม่รับ') extras.push(`เสื้อ ${state.shirtSize}`);
        const pCount = parsePhoneList(state.phone).length;
        if (pCount > 1) extras.push(`${pCount} เบอร์`);
        if (state.hasVat) extras.push('มี VAT');
        if (islandMeta) {
          islandMeta.textContent = `ครบ 100%${extras.length ? ' • ' + extras.join(' • ') : ''}`;
          islandMeta.style.color = '#86efac';
        }
        if (islandAct) {
          islandAct.textContent = 'วางทันที';
          islandAct.style.background = 'linear-gradient(180deg,#0a84ff 0%,#0071e3 100%)';
        }
      } else {
        if (badge) {
          badge.style.background = 'rgba(255,59,48,0.14)';
          badge.style.color = '#b91c1c';
          badge.textContent = `ขาด/ผิด ${errs.length} จุด`;
        }
        if (ring) ring.style.background = `conic-gradient(#f59e0b 0% ${pct}%, #e5e7eb ${pct}% 100%)`;
        if (ringTxt) { ringTxt.textContent = `${pct}%`; ringTxt.style.color = '#b45309'; }
        if (islandDot) { islandDot.style.background = '#ff9500'; islandDot.style.boxShadow = '0 0 10px #ff9500'; }
        const firstLabels = errs.slice(0, 2).map(e => e.label).join(', ');
        if (islandMeta) {
          islandMeta.textContent = `⚠️ ขาด/ผิด ${errs.length} จุด: ${firstLabels}`;
          islandMeta.style.color = '#fcd34d';
        }
        if (islandAct) {
          islandAct.textContent = 'ดูจุดที่ขาด';
          islandAct.style.background = 'linear-gradient(180deg,#ff9f0a 0%,#d97706 100%)';
        }
      }
    };

    const updateTaxChecksumBadge = () => {
      const badge = $d('#ihc-tax-chk');
      if (!badge) return;
      const digits = String(state.vatTaxId || '').replace(/\D/g, '');
      if (!digits) {
        badge.textContent = '';
        return;
      }
      if (digits.length < 13) {
        badge.style.color = '#d97706';
        badge.textContent = `(${digits.length}/13)`;
      } else if (isValidThaiTaxId13(digits)) {
        badge.style.color = '#059669';
        badge.textContent = '✓ ถูกต้อง';
      } else {
        badge.style.color = '#dc2626';
        badge.textContent = '✕ เลขผิดหลัก';
      }
    };

    const syncStateFromDom = () => {
      for (const key of fieldIds) {
        const el = $d(`#ihc-f-${key}`);
        if (el) state[key] = el.value;
      }
      saveDraft(state);
    };

    const syncDomFromState = () => {
      for (const key of fieldIds) {
        const el = $d(`#ihc-f-${key}`);
        if (el) el.value = state[key] || '';
      }
      $d('#ihc-drw-add-vat-btn').style.display = state.hasVat ? 'none' : 'block';
      $d('#ihc-drw-vat-card').style.display = state.hasVat ? 'flex' : 'none';

      const openMapBtn = $d('#ihc-drw-open-map');
      if (openMapBtn) {
        openMapBtn.style.display = /^https?:\/\//i.test(String(state.mapUrl || '').trim()) ? 'inline-block' : 'none';
      }
      const vatDiffBadge = $d('#ihc-vat-diff-badge');
      if (vatDiffBadge) {
        vatDiffBadge.style.display = isVatAddressDifferent(state) ? 'inline-block' : 'none';
      }

      const isJur = state.vatType === 'juristic';
      $d('#ihc-vat-ind-fields').style.display = isJur ? 'none' : 'grid';
      $d('#ihc-vat-jur-fields').style.display = isJur ? 'flex' : 'none';
      $d('#ihc-vat-type-ind').style.background = isJur ? 'transparent' : '#1d1d1f';
      $d('#ihc-vat-type-ind').style.color = isJur ? '#6e6e73' : '#ffffff';
      $d('#ihc-vat-type-jur').style.background = isJur ? '#1d1d1f' : 'transparent';
      $d('#ihc-vat-type-jur').style.color = isJur ? '#ffffff' : '#6e6e73';

      drawer.querySelectorAll('button[data-shirt]').forEach(btn => {
        const active = btn.dataset.shirt === state.shirtSize;
        btn.style.background = active ? '#1d1d1f' : '#f5f5f7';
        btn.style.color = active ? '#ffffff' : '#1d1d1f';
      });

      // ปุ่มสลับโหมด "ชื่อบริษัท / ชื่อเดียว"
      const singleBtn = $d('#ihc-drw-single-name-btn');
      if (singleBtn) {
        const activeSingle = Boolean(state.singleNameMode);
        singleBtn.style.background = activeSingle ? '#1d1d1f' : '#f5f5f7';
        singleBtn.style.color = activeSingle ? '#ffffff' : '#6e6e73';
        const lblFirst = $d('#ihc-lbl-firstName');
        const lblLast = $d('#ihc-lbl-lastName');
        if (lblFirst) lblFirst.textContent = activeSingle ? 'ชื่อบริษัท / ผู้ติดต่อ *' : 'ชื่อ *';
        if (lblLast) lblLast.textContent = activeSingle ? 'นามสกุล (ไม่บังคับ)' : 'นามสกุล *';
      }

      // ชิปเลือกเบอร์โทรเมื่อลูกค้าส่งมาหลายเบอร์ (คลิกเพื่อเพิ่ม/เอาออกได้มากกว่า 1 เบอร์ แยกส่วนจัดส่งกับ VAT)
      const renderPhoneChips = (containerSel, targetKey, listKey) => {
        const box = $d(containerSel);
        if (!box) return;
        const phones = Array.isArray(state[listKey]) ? state[listKey] : [];
        if (phones.length <= 1) {
          box.style.display = 'none';
          box.innerHTML = '';
          return;
        }
        box.style.display = 'flex';
        const selectedList = parsePhoneList(state[targetKey]);
        const selectedSet = new Set(selectedList);
        box.innerHTML =
          `<span style="font-size:10.5px;color:#86868b;font-weight:700;">พบ ${phones.length} เบอร์ (เลือกได้หลายเบอร์):</span>` +
          phones.map(p => {
            const active = selectedSet.has(p);
            return `<button type="button" data-pick-phone="${p}" style="border:none;padding:3px 9px;border-radius:999px;font-size:11px;font-weight:700;cursor:pointer;background:${active ? '#0071e3' : '#f5f5f7'};color:${active ? '#ffffff' : '#1d1d1f'};">${active ? '✓ ' : '+ '}${p}</button>`;
          }).join('');
        box.querySelectorAll('button[data-pick-phone]').forEach(btn => {
          btn.onclick = () => {
            const p = btn.dataset.pickPhone;
            const cur = parsePhoneList(state[targetKey]);
            let next;
            if (cur.includes(p)) {
              next = cur.length > 1 ? cur.filter(x => x !== p) : cur;
            } else {
              next = [...cur, p];
            }
            state[targetKey] = next.join(', ');
            syncDomFromState();
            updatePreview(false);
          };
        });
      };
      renderPhoneChips('#ihc-ship-phone-chips', 'phone', 'detectedPhones');
      renderPhoneChips('#ihc-vat-phone-chips', 'vatPhone', 'detectedVatPhones');

      // ชิปแนะนำตำบล/แขวงจากฐานข้อมูล 7,436 ตำบล (แสดงเมื่อพิมพ์ ปณ. 5 หลักหรือชื่อตำบลที่ยังไม่ครบ)
      const renderAddrSuggest = (containerSel, targetKey) => {
        const box = $d(containerSel);
        if (!box || !IHC.thaiAddressDb?.enrichAddressString) return;
        const val = String(state[targetKey] || '').trim();
        if (!val) {
          box.style.display = 'none';
          box.innerHTML = '';
          return;
        }
        const res = IHC.thaiAddressDb.enrichAddressString(val);
        const cands = Array.isArray(res?.candidates) ? res.candidates : [];
        const hasExactTambon = Boolean(res?.matched?.tambon) && val.includes(res.matched.tambon);
        if (cands.length === 0 || (hasExactTambon && !res.changed)) {
          box.style.display = 'none';
          box.innerHTML = '';
          return;
        }
        const showList = cands.slice(0, 8);
        box.style.display = 'flex';
        box.innerHTML =
          `<span style="font-size:10.5px;color:#86868b;font-weight:700;">เลือกตำบล:</span>` +
          showList.map((c, idx) => {
            const label = c.province === 'กรุงเทพมหานคร' ? `แขวง${c.tambon}` : `ต.${c.tambon}`;
            return `<button type="button" data-pick-addr="${idx}" title="${label} ${c.amphoe} ${c.province} ${c.postalCode}" style="border:none;padding:3px 8px;border-radius:999px;font-size:10.5px;font-weight:700;cursor:pointer;background:#f5f5f7;color:#1d1d1f;">${escapeHtml(label)}</button>`;
          }).join('');
        box.querySelectorAll('button[data-pick-addr]').forEach(btn => {
          btn.onclick = () => {
            const picked = showList[Number(btn.dataset.pickAddr)];
            if (!picked) return;
            const street = IHC.thaiAddressDb.stripAdminTail(state[targetKey] || '', picked);
            state[targetKey] = IHC.thaiAddressDb.formatEnrichedAddress(street, picked);
            syncDomFromState();
            updatePreview(false);
            showDrawerToast(`✓ เติมที่อยู่ครบ: ${picked.tambon} ${picked.amphoe} ${picked.province} ${picked.postalCode}`);
          };
        });
      };
      renderAddrSuggest('#ihc-ship-addr-suggest', 'address');
      renderAddrSuggest('#ihc-vat-addr-suggest', 'vatAddress');

      // อัปเดตชื่อแชทบนหัวหน้าต่าง
      const subEl = $d('#ihc-drw-sub');
      if (subEl && !isMinimized) {
        const activeName = normalizeThai(IHC.zaapi?.extractChatHeaderInfo?.()?.contactName || '').trim();
        subEl.textContent = activeName ? `แชท: ${activeName} • ลากเพื่อย้าย` : 'ลากเพื่อย้าย • กด — เพื่อย่อ';
      }

      updateTaxChecksumBadge();
      updateHeaderStatusBadge();
    };

    const clearFieldBorders = () => {
      for (const key of fieldIds) {
        const el = $d(`#ihc-f-${key}`);
        if (el) {
          el.style.borderColor = 'rgba(0,0,0,0.06)';
          el.style.background = '#f5f5f7';
        }
      }
    };

    const updatePreview = (showWarnings = false) => {
      syncStateFromDom();
      updateTaxChecksumBadge();
      updateHeaderStatusBadge();
      const txt = formatShippingVatText(state);
      $d('#ihc-drw-preview').textContent = txt || '(กรอกหรือดึงข้อมูลด้านบน)';

      if (showWarnings) {
        const errs = validateFormState(state);
        clearFieldBorders();
        const warnBox = $d('#ihc-drw-warn');
        if (errs.length > 0) {
          errs.forEach(e => {
            const el = $d(`#ihc-f-${e.field}`);
            if (el) {
              el.style.borderColor = '#dc2626';
              el.style.background = '#fef2f2';
            }
          });
          warnBox.style.display = 'block';
          warnBox.innerHTML =
            `<div style="font-weight:800;margin-bottom:4px;">⚠️ ข้อมูลยังไม่ครบ ${errs.length} จุด:</div>` +
            errs.map(e => `<div>• <b>${escapeHtml(e.label)}</b>: ${escapeHtml(e.reason)}</div>`).join('') +
            `<div style="margin-top:8px;display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;">` +
              `<button type="button" id="ihc-drw-ask-missing" style="border:1px solid #0284c7;background:#f0f9ff;color:#0369a1;padding:4px 10px;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer;">ขอข้อมูลที่ขาดจากลูกค้า</button>` +
              `<button type="button" id="ihc-drw-force-ok" style="border:1px solid #dc2626;background:#ffffff;color:#b91c1c;padding:4px 10px;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer;">ยืนยันวางแม้ยังไม่ครบ</button>` +
            `</div>`;
          const askBtn = $d('#ihc-drw-ask-missing');
          if (askBtn) {
            askBtn.onclick = async () => {
              const replyTxt = buildMissingInfoReply(errs);
              if (!replyTxt) return;
              const ok = insertTextIntoZaapiComposer(replyTxt);
              if (ok) {
                showDrawerToast('✓ วางข้อความขอข้อมูลที่ขาดลงช่องแชท Zaapi แล้ว');
              } else {
                await copyToClipboard(replyTxt, drawer.ownerDocument);
                showDrawerToast('คัดลอกข้อความขอข้อมูลที่ขาดแล้ว (กด Ctrl+V)');
              }
            };
          }
          const firstErrEl = $d(`#ihc-f-${errs[0].field}`);
          if (firstErrEl) firstErrEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return errs;
        }
        warnBox.style.display = 'none';
        return [];
      }
      return [];
    };

    let lastActionMode = 'insert';
    const executeAction = async (mode, force = false) => {
      lastActionMode = mode;
      const errs = force ? [] : updatePreview(true);
      if (errs.length > 0) {
        const forceBtn = $d('#ihc-drw-force-ok');
        if (forceBtn) {
          forceBtn.onclick = () => executeAction(lastActionMode, true);
        }
        return;
      }
      const text = formatShippingVatText(state);
      if (!text) {
        showDrawerToast('กรุณากรอกข้อมูลอย่างน้อย 1 ช่อง', true);
        return;
      }
      if (mode === 'insert') {
        const inserted = insertTextIntoZaapiComposer(text);
        if (inserted) {
          showDrawerToast('✓ วางลงช่องแชท Zaapi เรียบร้อยแล้ว');
        } else {
          await copyToClipboard(text, drawer.ownerDocument);
          showDrawerToast('ไม่พบช่องพิมพ์ (หน้าพรีวิว) — คัดลอกลงคลิปบอร์ดให้แทนแล้ว', true);
        }
      } else if (mode === 'admeta') {
        const info = IHC.zaapi?.extractCustomerInfoForAdmeta
          ? IHC.zaapi.extractCustomerInfoForAdmeta(text)
          : {
              name: [state.firstName, state.lastName].filter(Boolean).join(' ').trim(),
              phone: String(state.phone || '').replace(/\D/g, ''),
              rawAddress: state.address || '',
              shirtSize: state.shirtSize !== 'ไม่รับ' ? state.shirtSize : ''
            };
        if (IHC.uiBar?.copyCustomerInfoForAdmeta) {
          await IHC.uiBar.copyCustomerInfoForAdmeta(info);
          showDrawerToast('✓ ส่งข้อมูลลูกค้าไปวางหน้า Admeta แล้ว');
        } else {
          await copyToClipboard(text, drawer.ownerDocument);
          showDrawerToast('คัดลอกข้อมูลลูกค้าแล้ว');
        }
      } else {
        const copied = await copyToClipboard(text, drawer.ownerDocument);
        showDrawerToast(copied ? '✓ คัดลอกข้อความลงคลิปบอร์ดแล้ว' : 'คัดลอกไม่สำเร็จ', !copied);
      }
    };

    $d('#ihc-drw-close').onclick = removeDrawer;
    drawer.querySelectorAll('button[data-shirt]').forEach(btn => {
      btn.onclick = () => {
        state.shirtSize = btn.dataset.shirt;
        syncDomFromState();
        updatePreview(false);
      };
    });

    $d('#ihc-drw-add-vat-btn').onclick = () => {
      state.hasVat = true;
      syncDomFromState();
      updatePreview(false);
    };
    $d('#ihc-drw-hide-vat-btn').onclick = () => {
      state.hasVat = false;
      syncDomFromState();
      updatePreview(false);
      $d('#ihc-drw-warn').style.display = 'none';
    };

    $d('#ihc-vat-type-ind').onclick = () => {
      state.vatType = 'individual';
      if (state.vatBranch === 'สำนักงานใหญ่') state.vatBranch = '';
      syncDomFromState();
      updatePreview(false);
    };
    $d('#ihc-vat-type-jur').onclick = () => {
      state.vatType = 'juristic';
      if (!state.vatBranch) state.vatBranch = 'สำนักงานใหญ่';
      syncDomFromState();
      updatePreview(false);
    };
    $d('#ihc-vat-hq-btn').onclick = () => {
      state.vatBranch = 'สำนักงานใหญ่';
      syncDomFromState();
      updatePreview(false);
    };
    $d('#ihc-vat-br-btn').onclick = () => {
      const el = $d('#ihc-f-vatBranch');
      state.vatBranch = 'สาขา ';
      syncDomFromState();
      updatePreview(false);
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    };
    $d('#ihc-vat-copy-ship').onclick = () => {
      syncStateFromDom();
      state.vatFirstName = state.firstName;
      state.vatLastName = state.lastName;
      state.vatPhone = state.phone;
      state.vatAddress = state.address;
      syncDomFromState();
      updatePreview(false);
      showDrawerToast('✓ คัดลอกข้อมูลจัดส่งมาใส่ส่วน VAT แล้ว');
    };

    const taxInputEl = $d('#ihc-f-vatTaxId');
    if (taxInputEl) {
      taxInputEl.addEventListener('input', () => {
        const d = String(taxInputEl.value || '').replace(/\D/g, '');
        if (/^0\d{12}$/.test(d) && state.vatType !== 'juristic') {
          state.vatType = 'juristic';
          syncDomFromState();
          showDrawerToast('ตรวจพบเลขขึ้นต้นด้วย 0 — สลับเป็น นิติบุคคล อัตโนมัติ');
        }
      });
    }

    for (const key of fieldIds) {
      const el = $d(`#ihc-f-${key}`);
      if (el) {
        el.addEventListener('input', () => {
          el.style.borderColor = '#cbd5e1';
          el.style.background = '#ffffff';
          updatePreview(false);
        });
      }
    }

    const applyParsedData = (rawText) => {
      const parsed = parseRawCustomerTextToForm(rawText);
      if (!parsed) {
        showDrawerToast('ไม่พบข้อความสำหรับแยกข้อมูล', true);
        return;
      }
      if (parsed.shirtSize) state.shirtSize = parsed.shirtSize;
      if (parsed.singleNameMode) state.singleNameMode = true;
      if (Array.isArray(parsed.detectedPhones) && parsed.detectedPhones.length > 0) {
        state.detectedPhones = parsed.detectedPhones;
      }
      if (Array.isArray(parsed.detectedVatPhones) && parsed.detectedVatPhones.length > 0) {
        state.detectedVatPhones = parsed.detectedVatPhones;
      }
      if (parsed.firstName) state.firstName = parsed.firstName;
      if (parsed.lastName) state.lastName = parsed.lastName;
      if (parsed.phone) state.phone = parsed.phone;
      if (parsed.address) state.address = parsed.address;
      if (parsed.mapUrl) state.mapUrl = parsed.mapUrl;
      if (parsed.hasVat) {
        state.hasVat = true;
        state.vatType = parsed.vatType;
        if (parsed.vatFirstName) state.vatFirstName = parsed.vatFirstName;
        if (parsed.vatLastName) state.vatLastName = parsed.vatLastName;
        if (parsed.vatCompanyName) state.vatCompanyName = parsed.vatCompanyName;
        if (parsed.vatBranch) state.vatBranch = parsed.vatBranch;
        if (parsed.vatTaxId) state.vatTaxId = parsed.vatTaxId;
        if (parsed.vatPhone) state.vatPhone = parsed.vatPhone;
        if (parsed.vatEmail) state.vatEmail = parsed.vatEmail;
        if (parsed.vatAddress) state.vatAddress = parsed.vatAddress;
      }
      syncDomFromState();
      const errs = updatePreview(true);
      showDrawerToast(
        errs.length > 0 ? `ดึงข้อมูลแล้ว — ยังขาดอีก ${errs.length} จุด` : '✓ ดึงข้อมูลครบทุกช่องแล้ว',
        errs.length > 0
      );
    };

    // ปุ่มสลับโหมด "ชื่อบริษัท / ชื่อเดียว"
    $d('#ihc-drw-single-name-btn').onclick = () => {
      state.singleNameMode = !state.singleNameMode;
      syncDomFromState();
      updatePreview(false);
    };

    // โหมดจิ้มเลือกข้อความในแชท (Click-to-Pick Bubble)
    let pickModeActive = false;
    let hoveredPickEl = null;
    const pickedBubbles = new Map();

    const stylePickEl = (el, mode) => {
      if (!el || !el.style) return;
      if (mode === 'clear') {
        if (el.__ihcPickPrev) {
          el.style.outline = el.__ihcPickPrev.outline;
          el.style.outlineOffset = el.__ihcPickPrev.outlineOffset;
          el.style.backgroundColor = el.__ihcPickPrev.backgroundColor;
          el.style.cursor = el.__ihcPickPrev.cursor;
          delete el.__ihcPickPrev;
        }
        return;
      }
      if (!el.__ihcPickPrev) {
        el.__ihcPickPrev = {
          outline: el.style.outline || '',
          outlineOffset: el.style.outlineOffset || '',
          backgroundColor: el.style.backgroundColor || '',
          cursor: el.style.cursor || ''
        };
      }
      if (mode === 'selected') {
        el.style.outline = '2.5px solid #0071e3';
        el.style.outlineOffset = '2px';
        el.style.backgroundColor = 'rgba(0, 113, 227, 0.08)';
        el.style.cursor = 'pointer';
      } else if (mode === 'hover') {
        el.style.outline = '2px dashed #0071e3';
        el.style.outlineOffset = '2px';
        el.style.cursor = 'pointer';
      }
    };

    const resolvePickableBubble = (target) => {
      if (!target || target.closest?.(`#${DRAWER_ID}, #chat-order-helper-box, #chat-form-paste-box`)) return null;
      const root = IHC.zaapi?.getActiveChatRoot ? IHC.zaapi.getActiveChatRoot() : document;
      if (root !== document && !root.contains(target)) return null;
      let cur = target;
      let best = null;
      for (let i = 0; i < 6 && cur && cur !== document.body && cur !== root; i++, cur = cur.parentElement) {
        const txt = normalizeThai(cur.innerText || '').trim();
        if (!txt || txt.length > 3500) break;
        const r = cur.getBoundingClientRect();
        if (r.width >= 30 && r.height >= 16 && r.width <= window.innerWidth * 0.72) {
          best = cur;
        }
      }
      return best;
    };

    const updatePickCountLabel = () => {
      const lbl = $d('#ihc-drw-pick-count');
      if (lbl) lbl.textContent = `เลือกแล้ว ${pickedBubbles.size} กล่อง`;
    };

    const onPickMouseOver = (e) => {
      if (!pickModeActive) return;
      const cand = resolvePickableBubble(e.target);
      if (hoveredPickEl && hoveredPickEl !== cand && !pickedBubbles.has(hoveredPickEl)) {
        stylePickEl(hoveredPickEl, 'clear');
      }
      hoveredPickEl = cand;
      if (cand && !pickedBubbles.has(cand)) {
        stylePickEl(cand, 'hover');
      }
    };

    const onPickClick = (e) => {
      if (!pickModeActive) return;
      if (e.target.closest?.(`#${DRAWER_ID}`)) return;
      const cand = resolvePickableBubble(e.target);
      if (!cand) return;
      e.preventDefault();
      e.stopPropagation();
      if (pickedBubbles.has(cand)) {
        pickedBubbles.delete(cand);
        stylePickEl(cand, 'clear');
      } else {
        pickedBubbles.set(cand, normalizeThai(cand.innerText || '').trim());
        stylePickEl(cand, 'selected');
      }
      updatePickCountLabel();
    };

    const onPickKeyDown = (e) => {
      if (pickModeActive && e.key === 'Escape') {
        exitPickMode();
      }
    };

    const exitPickMode = () => {
      if (!pickModeActive) return;
      pickModeActive = false;
      if (hoveredPickEl && !pickedBubbles.has(hoveredPickEl)) {
        stylePickEl(hoveredPickEl, 'clear');
      }
      hoveredPickEl = null;
      for (const el of pickedBubbles.keys()) {
        stylePickEl(el, 'clear');
      }
      pickedBubbles.clear();
      document.removeEventListener('mouseover', onPickMouseOver, true);
      document.removeEventListener('click', onPickClick, true);
      document.removeEventListener('keydown', onPickKeyDown, true);
      const bar = $d('#ihc-drw-pick-bar');
      if (bar) bar.style.display = 'none';
      const btn = $d('#ihc-drw-pick-chat');
      if (btn) {
        btn.style.background = 'rgba(0,113,227,0.10)';
        btn.style.color = '#0071e3';
      }
    };

    const enterPickMode = () => {
      if (pickModeActive) {
        exitPickMode();
        return;
      }
      pickModeActive = true;
      pickedBubbles.clear();
      updatePickCountLabel();
      const bar = $d('#ihc-drw-pick-bar');
      if (bar) bar.style.display = 'flex';
      const btn = $d('#ihc-drw-pick-chat');
      if (btn) {
        btn.style.background = '#1d1d1f';
        btn.style.color = '#ffffff';
      }
      document.addEventListener('mouseover', onPickMouseOver, true);
      document.addEventListener('click', onPickClick, true);
      document.addEventListener('keydown', onPickKeyDown, true);
      showDrawerToast('คลิกเลือกกล่องข้อความในแชท แล้วกด "ดึงที่เลือก"');
    };

    $d('#ihc-drw-pick-chat').onclick = enterPickMode;
    $d('#ihc-drw-pick-cancel').onclick = exitPickMode;
    $d('#ihc-drw-pick-apply').onclick = () => {
      if (pickedBubbles.size === 0) {
        showDrawerToast('กรุณาคลิกเลือกอย่างน้อย 1 กล่องในแชท', true);
        return;
      }
      const ordered = Array.from(pickedBubbles.entries())
        .sort((a, b) => a[0].getBoundingClientRect().top - b[0].getBoundingClientRect().top)
        .map(([, txt]) => txt)
        .filter(Boolean);
      const combined = ordered.join('\n\n');
      exitPickMode();
      Object.assign(state, defaultState, { detectedPhones: [], detectedVatPhones: [] });
      clearFieldBorders();
      $d('#ihc-drw-warn').style.display = 'none';
      const rawBox = $d('#ihc-drw-raw');
      if (rawBox) rawBox.value = combined;
      applyParsedData(combined);
    };

    // ระบบ Zero-Click Auto-Pull (เปิด/ปิดได้) + สลับข้อมูลอัตโนมัติเมื่อเปลี่ยนแชทลูกค้าบน Zaapi
    let autoPullEnabled = loadAutoPullPref();
    let autoPullTimer = null;

    const updateAutoPullBtnUI = () => {
      const btn = $d('#ihc-drw-autopull-toggle');
      if (!btn) return;
      btn.textContent = autoPullEnabled ? '⚡ ดึงออโต้: เปิด' : 'ดึงออโต้: ปิด';
      btn.style.background = autoPullEnabled ? 'rgba(52,199,89,0.14)' : '#f5f5f7';
      btn.style.color = autoPullEnabled ? '#1d7a36' : '#6e6e73';
    };
    updateAutoPullBtnUI();

    $d('#ihc-drw-autopull-toggle').onclick = () => {
      autoPullEnabled = !autoPullEnabled;
      saveAutoPullPref(autoPullEnabled);
      updateAutoPullBtnUI();
      showDrawerToast(autoPullEnabled ? '⚡ เปิดโหมดดึงข้อมูลอัตโนมัติเมื่อเปลี่ยนแชทแล้ว' : 'ปิดโหมดดึงอัตโนมัติแล้ว');
    };

    const runPullFromActiveChat = (isAuto = false) => {
      const combined = IHC.zaapi?.collectRecentCustomerBubbles ? IHC.zaapi.collectRecentCustomerBubbles(6) : '';
      const entry = !combined && IHC.zaapi?.findLatestCustomerInfoEntry ? IHC.zaapi.findLatestCustomerInfoEntry() : null;
      const pulled = combined || entry?.text || '';
      if (!pulled) {
        if (!isAuto) showDrawerToast('ไม่พบข้อความข้อมูลลูกค้าในแชทนี้', true);
        return false;
      }
      Object.assign(state, defaultState, { detectedPhones: [], detectedVatPhones: [] });
      clearFieldBorders();
      $d('#ihc-drw-warn').style.display = 'none';
      const rawBox = $d('#ihc-drw-raw');
      if (rawBox) rawBox.value = pulled;
      applyParsedData(pulled);
      if (isAuto) {
        const activeName = normalizeThai(IHC.zaapi?.extractChatHeaderInfo?.()?.contactName || '').trim();
        showDrawerToast(activeName ? `⚡ ดึงข้อมูลแชท "${activeName}" อัตโนมัติแล้ว` : '⚡ ดึงข้อมูลจากแชทอัตโนมัติแล้ว');
      }
      return true;
    };

    const scheduleAutoPull = (delayMs = 450) => {
      if (!autoPullEnabled) return;
      clearTimeout(autoPullTimer);
      autoPullTimer = setTimeout(() => {
        if (!drawer.isConnected || !autoPullEnabled) return;
        runPullFromActiveChat(true);
      }, delayMs);
    };

    // ดึงอัตโนมัติทันทีเมื่อเปิดหน้าต่างครั้งแรกหากยังไม่มี Draft ค้างไว้
    const hasInitialData = Boolean(state.firstName || state.phone || state.address);
    if (autoPullEnabled && !hasInitialData) {
      scheduleAutoPull(220);
    }

    // ค้นหาที่อยู่ไทยแบบ Instant Search (สไตล์ macOS Spotlight) สำหรับทั้งที่อยู่จัดส่งและ VAT
    const wireAddressSpotlight = (targetKey) => {
      const toggleBtn = drawer.querySelector(`button[data-addr-search-toggle="${targetKey}"]`);
      const wrap = $d(`#ihc-addr-search-wrap-${targetKey}`);
      const input = $d(`#ihc-addr-search-input-${targetKey}`);
      const list = $d(`#ihc-addr-search-list-${targetKey}`);
      if (!toggleBtn || !wrap || !input || !list) return;

      toggleBtn.onclick = () => {
        const open = wrap.style.display === 'none';
        wrap.style.display = open ? 'flex' : 'none';
        if (open) {
          input.value = '';
          list.style.display = 'none';
          list.innerHTML = '';
          input.focus();
        }
      };

      input.addEventListener('input', () => {
        if (!IHC.thaiAddressDb?.searchThaiAddresses) return;
        const results = IHC.thaiAddressDb.searchThaiAddresses(input.value, 8);
        if (results.length === 0) {
          list.style.display = 'none';
          list.innerHTML = '';
          return;
        }
        list.style.display = 'flex';
        list.innerHTML = results.map((r, idx) => {
          const isBkk = r.province === 'กรุงเทพมหานคร';
          const tLbl = (isBkk ? 'แขวง' : 'ต.') + r.tambon;
          const aLbl = (isBkk ? 'เขต' : 'อ.') + r.amphoe;
          const pLbl = isBkk ? 'กรุงเทพมหานคร' : ('จ.' + r.province);
          return `<button type="button" data-spot-idx="${idx}" style="border:none;border-bottom:1px solid rgba(0,0,0,0.05);background:#ffffff;text-align:left;padding:7px 10px;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;color:#1d1d1f;">` +
            `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><b>${escapeHtml(tLbl)}</b> ${escapeHtml(aLbl)} ${escapeHtml(pLbl)}</span>` +
            `<span style="flex-shrink:0;font-weight:700;color:#0071e3;">${escapeHtml(r.postalCode)}</span>` +
          `</button>`;
        }).join('');

        list.querySelectorAll('button[data-spot-idx]').forEach(btn => {
          btn.onmouseenter = () => { btn.style.background = '#f0f7ff'; };
          btn.onmouseleave = () => { btn.style.background = '#ffffff'; };
          btn.onclick = () => {
            const picked = results[Number(btn.dataset.spotIdx)];
            if (!picked) return;
            syncStateFromDom();
            const street = IHC.thaiAddressDb.stripAdminTail(state[targetKey] || '', picked);
            state[targetKey] = IHC.thaiAddressDb.formatEnrichedAddress(street, picked);
            wrap.style.display = 'none';
            list.style.display = 'none';
            syncDomFromState();
            updatePreview(false);
            showDrawerToast(`✓ เติมที่อยู่: ${picked.tambon} ${picked.amphoe} ${picked.province} ${picked.postalCode}`);
          };
        });
      });
    };
    wireAddressSpotlight('address');
    wireAddressSpotlight('vatAddress');

    const autoSyncTimer = setInterval(() => {
      if (!drawer.isConnected) {
        clearInterval(autoSyncTimer);
        return;
      }
      const nextKey = getDraftStorageKey();
      if (nextKey === currentDraftKey) return;
      currentDraftKey = nextKey;
      exitPickMode();
      const nextDraft = loadDraft();
      Object.assign(state, defaultState, { detectedPhones: [], detectedVatPhones: [] }, nextDraft || {});
      if (!Array.isArray(state.detectedPhones)) state.detectedPhones = [];
      if (!Array.isArray(state.detectedVatPhones)) state.detectedVatPhones = [];
      clearFieldBorders();
      const warnEl = $d('#ihc-drw-warn');
      if (warnEl) warnEl.style.display = 'none';
      const rawBox = $d('#ihc-drw-raw');
      if (rawBox) rawBox.value = '';
      syncDomFromState();
      updatePreview(false);
      const hasDraftData = Boolean(nextDraft && (nextDraft.firstName || nextDraft.phone || nextDraft.address));
      if (autoPullEnabled && !hasDraftData) {
        scheduleAutoPull(450);
      } else {
        const activeName = normalizeThai(IHC.zaapi?.extractChatHeaderInfo?.()?.contactName || '').trim();
        if (activeName) {
          showDrawerToast(`สลับแชทเป็น: ${activeName}`);
        }
      }
    }, 1200);

    const prevCleanup = drawer.__ihcDragCleanup;
    drawer.__ihcDragCleanup = () => {
      if (typeof prevCleanup === 'function') prevCleanup();
      clearInterval(autoSyncTimer);
      clearTimeout(autoPullTimer);
      exitPickMode();
      dockBackFromPopout();
    };

    $d('#ihc-drw-parse-btn').onclick = () => {
      applyParsedData($d('#ihc-drw-raw').value);
    };

    $d('#ihc-drw-pull-chat').onclick = () => runPullFromActiveChat(false);

    // ดึงเฉพาะข้อมูลจัดส่งจากแชท (ไม่ทับส่วน VAT)
    $d('#ihc-drw-pull-ship-only').onclick = () => {
      syncStateFromDom();
      const combined = IHC.zaapi?.collectRecentCustomerBubbles ? IHC.zaapi.collectRecentCustomerBubbles(6) : '';
      const entry = !combined && IHC.zaapi?.findLatestCustomerInfoEntry ? IHC.zaapi.findLatestCustomerInfoEntry() : null;
      const pulled = combined || entry?.text || '';
      const parsed = pulled ? parseRawCustomerTextToForm(pulled) : null;
      if (!parsed || (!parsed.firstName && !parsed.phone && !parsed.address)) {
        showDrawerToast('ไม่พบข้อมูลจัดส่งในแชทนี้', true);
        return;
      }
      if (parsed.shirtSize) state.shirtSize = parsed.shirtSize;
      state.singleNameMode = Boolean(parsed.singleNameMode);
      if (Array.isArray(parsed.detectedPhones) && parsed.detectedPhones.length > 0) {
        state.detectedPhones = parsed.detectedPhones;
      }
      if (Array.isArray(parsed.detectedVatPhones) && parsed.detectedVatPhones.length > 0) {
        state.detectedVatPhones = parsed.detectedVatPhones;
      }
      if (parsed.firstName) state.firstName = parsed.firstName;
      state.lastName = parsed.lastName || '';
      if (parsed.phone) state.phone = parsed.phone;
      if (parsed.address) state.address = parsed.address;
      if (parsed.mapUrl) state.mapUrl = parsed.mapUrl;
      syncDomFromState();
      updatePreview(true);
      showDrawerToast('✓ ดึงเฉพาะข้อมูลจัดส่งแล้ว (ข้อมูล VAT คงเดิม)');
    };

    // ดึงเฉพาะข้อมูลใบกำกับภาษี (VAT) จากแชท (ไม่ทับส่วนจัดส่ง)
    $d('#ihc-drw-pull-vat-only').onclick = () => {
      syncStateFromDom();
      const combined = IHC.zaapi?.collectRecentCustomerBubbles ? IHC.zaapi.collectRecentCustomerBubbles(8) : '';
      const parsed = combined ? parseRawCustomerTextToForm(combined) : null;
      if (!parsed || (!parsed.hasVat && !parsed.vatTaxId && !parsed.vatCompanyName && !parsed.vatEmail)) {
        showDrawerToast('ไม่พบข้อมูลใบกำกับภาษี (VAT) ในแชทนี้', true);
        return;
      }
      state.hasVat = true;
      state.vatType = parsed.vatType;
      if (Array.isArray(parsed.detectedVatPhones) && parsed.detectedVatPhones.length > 0) {
        state.detectedVatPhones = parsed.detectedVatPhones;
      }
      if (parsed.vatFirstName) state.vatFirstName = parsed.vatFirstName;
      if (parsed.vatLastName) state.vatLastName = parsed.vatLastName;
      if (parsed.vatCompanyName) state.vatCompanyName = parsed.vatCompanyName;
      if (parsed.vatBranch) state.vatBranch = parsed.vatBranch;
      if (parsed.vatTaxId) state.vatTaxId = parsed.vatTaxId;
      if (parsed.vatPhone) state.vatPhone = parsed.vatPhone;
      if (parsed.vatEmail) state.vatEmail = parsed.vatEmail;
      if (parsed.vatAddress) state.vatAddress = parsed.vatAddress;
      syncDomFromState();
      updatePreview(true);
      showDrawerToast('✓ ดึงเฉพาะข้อมูลใบกำกับภาษี (VAT) แล้ว (ข้อมูลจัดส่งคงเดิม)');
    };

    // ปุ่มคัดลอกด่วนทีละช่อง (เบอร์ / ที่อยู่ / เลขผู้เสียภาษี 13 หลัก)
    drawer.querySelectorAll('button[data-qcopy]').forEach(btn => {
      btn.onclick = async () => {
        syncStateFromDom();
        const key = btn.dataset.qcopy;
        let val = String(state[key] || '').trim();
        if (key === 'phone') {
          val = parsePhoneList(val).join(', ');
        } else if (key === 'vatTaxId') {
          val = val.replace(/\D/g, '');
        }
        if (!val) {
          showDrawerToast('ช่องนี้ยังว่างอยู่', true);
          return;
        }
        const ok = await copyToClipboard(val, drawer.ownerDocument);
        if (ok) {
          const orig = btn.textContent;
          btn.textContent = '✓ แล้ว';
          setTimeout(() => { btn.textContent = orig; }, 1200);
          showDrawerToast(`✓ คัดลอกแล้ว: ${val.length > 36 ? val.slice(0, 36) + '…' : val}`);
        }
      };
    });

    // ปุ่มเติม ต./อ./จ./ปณ. อัตโนมัติจากฐานข้อมูล 7,436 ตำบล
    drawer.querySelectorAll('button[data-enrich]').forEach(btn => {
      btn.onclick = () => {
        syncStateFromDom();
        const key = btn.dataset.enrich;
        const val = String(state[key] || '').trim();
        if (!val || !IHC.thaiAddressDb?.enrichAddressString) {
          showDrawerToast('กรุณากรอกที่อยู่หรือรหัสไปรษณีย์ก่อน', true);
          return;
        }
        const res = IHC.thaiAddressDb.enrichAddressString(val);
        if (res?.invalidZip) {
          showDrawerToast('ไม่พบรหัสไปรษณีย์นี้ในระบบไปรษณีย์ไทย', true);
          return;
        }
        if (res?.changed && res.enriched) {
          state[key] = res.enriched;
          syncDomFromState();
          updatePreview(false);
          showDrawerToast('✓ เติม ต./อ./จ./ปณ. อัตโนมัติแล้ว');
        } else if (res?.candidates?.length > 1) {
          syncDomFromState();
          showDrawerToast(`พบ ${res.candidates.length} ตำบล — กดเลือกตำบลจากปุ่มใต้ช่องที่อยู่ได้เลย`);
        } else {
          showDrawerToast('ที่อยู่มีข้อมูล ต./อ./จ. ครบถ้วนแล้ว ✓');
        }
      };
    });

    // ปุ่มเปิดดูพิกัด Google Map ในแท็บใหม่
    $d('#ihc-drw-open-map').onclick = () => {
      syncStateFromDom();
      const url = String(state.mapUrl || '').trim();
      if (/^https?:\/\//i.test(url)) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    };

    // ปุ่มส่งข้อความทวนยืนยันลูกค้า (วางลงช่องแชท Zaapi หรือคัดลอก)
    $d('#ihc-drw-send-confirm').onclick = async () => {
      syncStateFromDom();
      const txt = buildCustomerConfirmText(state);
      const inserted = insertTextIntoZaapiComposer(txt);
      if (inserted) {
        showDrawerToast('✓ วางข้อความทวนยืนยันลูกค้าลงช่องแชท Zaapi แล้ว');
      } else {
        await copyToClipboard(txt, drawer.ownerDocument);
        showDrawerToast('✓ คัดลอกข้อความทวนยืนยันลูกค้าแล้ว (กด Ctrl+V)');
      }
    };

    $d('#ihc-drw-insert').onclick = () => executeAction('insert', false);
    $d('#ihc-drw-admeta').onclick = () => executeAction('admeta', false);
    $d('#ihc-drw-copy').onclick = () => executeAction('copy', false);
    $d('#ihc-drw-clear').onclick = () => {
      Object.assign(state, defaultState, { detectedPhones: [], detectedVatPhones: [] });
      clearDraft();
      const rawBox = $d('#ihc-drw-raw');
      if (rawBox) rawBox.value = '';
      $d('#ihc-drw-warn').style.display = 'none';
      clearFieldBorders();
      syncDomFromState();
      updatePreview(false);
    };

    syncDomFromState();
    updatePreview(false);
  }

  IHC.zaapiFormDrawer = {
    openDrawer,
    toggleDrawer,
    removeDrawer,
    getDraftStorageKey,
    isValidThaiTaxId13,
    hasHouseNumberInAddress,
    checkPostalCodeProvinceMatch,
    isVatAddressDifferent,
    buildCustomerConfirmText,
    buildMissingInfoReply,
    extractShirtSizeFromText,
    validateFormState,
    formatShippingVatText,
    parseRawCustomerTextToForm,
    extractGoogleMapsUrl
  };
})();
