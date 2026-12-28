// ==================== One Click Zaapi v2.0 — Dockable Right Side Panel ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});
  const {
    EXT_VERSION = 'v2.0.0',
    normalizeThai = (s) => String(s || '').normalize('NFC').replace(/\u0E4D\s*\u0E32/g, '\u0E33'),
    escapeHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    extractPhoneNumber = () => '',
    extractEmailAddress = () => '',
    stripPhoneFromText = (s) => String(s || ''),
    extractAddressParts = (lines) => ({ address: lines.join(' '), rawAddress: lines.join(' '), tambon: '', amphoe: '', province: '', postalCode: '' }),
    stripTrailingAddressAdminParts = (s) => String(s || '')
  } = IHC;

  const PANEL_ID = 'ocz-v2-side-panel';
  const EDGE_TAB_ID = 'ocz-v2-edge-tab';
  const HOVER_PILL_ID = 'ocz-v2-hover-pill';
  const STYLE_ID = 'ocz-v2-styles';
  const OPEN_STATE_KEY = 'ocz_v2_panel_open';
  const LIVE_STATE_KEY = 'oczLivePanelState';
  const SETTINGS_KEY = IHC.STORAGE_KEYS?.OCZ_SETTINGS || 'oczSettings';

  const SHIRT_SIZES = ['ไม่รับ', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
  const IHAVECPU_BRANCHES = [
    'นครนายก', 'รามอินทรา', 'รังสิต', 'บางนา', 'บางใหญ่', 'พระราม 2',
    'เดอะมอลล์บางแค', 'เดอะมอลล์งามวงศ์วาน', 'ซีคอนสแควร์', 'แฟชั่นไอส์แลนด์',
    'เซ็นทรัลเวสต์เกต', 'เซ็นทรัลปิ่นเกล้า', 'เซ็นทรัลลาดพร้าว', 'เมกะบางนา',
    'ชลบุรี', 'ระยอง', 'โคราช', 'ขอนแก่น', 'อุดรธานี', 'เชียงใหม่', 'พิษณุโลก', 'หาดใหญ่'
  ];

  const trim = (v) => normalizeThai(v || '').replace(/\s+/g, ' ').trim();
  const digits = (v) => String(v || '').replace(/\D/g, '');

  function normalizeThaiDigits(str) {
    return String(str || '').replace(/[๐-๙]/g, ch => String('๐๑๒๓๔๕๖๗๘๙'.indexOf(ch)));
  }

  function isValidThaiTaxId13(taxId) {
    const d = digits(taxId);
    if (!/^\d{13}$/.test(d)) return false;
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += parseInt(d[i], 10) * (13 - i);
    return ((11 - (sum % 11)) % 10) === parseInt(d[12], 10);
  }

  function isValidThaiPhone(phone) {
    return /^0\d{8,9}$/.test(digits(phone));
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trim(email));
  }

  function normalizeBranchDisplay(branchStr) {
    const s = trim(branchStr);
    if (!s) return '';
    if (/สำนักงานใหญ่|สนญ\.?|head\s*office|\bhq\b|^0{5}$/i.test(s)) return 'สำนักงานใหญ่';
    const m = s.match(/(?:สาขา(?:ที่)?\s*)?(\d{1,5})\b/);
    if (m && m[1]) {
      const padded = m[1].padStart(5, '0');
      return padded === '00000' ? 'สำนักงานใหญ่' : padded;
    }
    return s;
  }

  function extractShirtSize(text) {
    const clean = normalizeThai(text || '');
    const m = clean.match(/(?:เ?สื้อ(?:แถม)?(?:\s*ไซ[ซสคต]์?)?|Size|ไซ[ซสคต]์)\s*[:：=]?\s*(?:ได้เลย(?:ครับ|ค่ะ)?\s*)?\(?\s*(3XL|2XL|XXL|XL|L|M|S)\s*\)?(?=$|[\s,.)!]|ครับ|ค่ะ)/i);
    if (!m || !m[1]) return '';
    const sz = m[1].toUpperCase();
    return sz === 'XXL' ? '2XL' : sz;
  }

  function matchBranchFromText(text) {
    const clean = normalizeThai(text || '');
    for (const br of IHAVECPU_BRANCHES) {
      if (clean.includes(br)) return br;
    }
    return '';
  }

  // ==================== Smart Thai Address Resolver (แก้เคส "มีนบุรี มีนบุรี 10510" 100%) ====================
  function resolveThaiAddressWithDb(rawText, hintParts = null) {
    const cleanRaw = normalizeThaiDigits(normalizeThai(rawText || '')).replace(/\s+/g, ' ').trim();
    const base = hintParts || extractAddressParts([cleanRaw]);
    const zip = digits(base.postalCode || (cleanRaw.match(/\b(\d{5})\b/)?.[1] || ''));
    const db = IHC.thaiAddressDb;
    const candidates = (zip.length === 5 && db?.lookupByPostalCode) ? db.lookupByPostalCode(zip) : [];

    let tambon = trim(base.tambon);
    let amphoe = trim(base.amphoe);
    let province = trim(base.province);
    let ambiguous = false;

    if (candidates.length === 1) {
      tambon = candidates[0].tambon;
      amphoe = candidates[0].amphoe;
      province = candidates[0].province;
    } else if (candidates.length > 1) {
      const scored = candidates.map((c) => {
        let score = 0;
        if (tambon && c.tambon === tambon) score += 20;
        else if (c.tambon && cleanRaw.includes(c.tambon)) {
          // กรณีชื่อตำบลเหมือนชื่ออำเภอ (เช่น "มีนบุรี มีนบุรี") ให้นับจำนวนครั้งที่เจอในข้อความ
          const escaped = c.tambon.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const matches = cleanRaw.match(new RegExp(escaped, 'g')) || [];
          if (c.tambon === c.amphoe) {
            score += matches.length >= 2 ? 18 : 10;
          } else {
            score += 14;
          }
        }
        if (amphoe && c.amphoe === amphoe) score += 8;
        else if (c.amphoe && cleanRaw.includes(c.amphoe)) score += 6;
        if (province && (c.province === province || (province.includes('กรุงเทพ') && c.province.includes('กรุงเทพ')))) {
          score += 3;
        }
        return { c, score };
      });
      scored.sort((a, b) => b.score - a.score);

      const best = scored[0];
      const second = scored[1];
      if (best.score >= 14 && (!second || best.score > second.score)) {
        tambon = best.c.tambon;
        amphoe = best.c.amphoe;
        province = best.c.province;
      } else if (best.score >= 10 && (!second || best.score > second.score)) {
        tambon = best.c.tambon;
        amphoe = best.c.amphoe;
        province = best.c.province;
      } else {
        // ไม่ชัดเจน (เช่น มีแค่รหัส ปณ. กับอำเภอ แต่ไม่มีชื่อตำบล) → ให้ผู้ใช้เลือกจาก dropdown
        ambiguous = true;
        tambon = '';
        amphoe = amphoe || best.c.amphoe;
        province = province || best.c.province;
      }
    }

    // ตัดส่วน ต./อ./จ./ปณ. ท้ายที่อยู่ออกให้เหลือเฉพาะ บ้านเลขที่/หมู่/ซอย/ถนน/อาคาร
    let street = trim(base.address || cleanRaw);
    if (zip) street = street.replace(new RegExp(`\\s*${zip}\\s*$`), '').trim();
    if (tambon || amphoe || province) {
      street = trim(stripTrailingAddressAdminParts(street, { tambon, amphoe, province }));
      const streetTailGuardRe = /(?:^|[\s,])(?:ถนน|ถ\.|ซอย|ซ\.|หมู่บ้าน|อาคาร|ตึก|สาขา|คอนโด|หมู่ที่|หมู่)$/;
      const stripSafeTail = (str, token, prefixRe) => {
        if (!token) return str;
        const esc = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?:\\s+(?:${prefixRe})\\s*${esc}|\\s+${esc})+$`);
        const m = str.match(re);
        if (!m) return str;
        const candidate = str.slice(0, m.index).trim();
        const hasExplicitPrefix = new RegExp(`(?:${prefixRe})`).test(m[0]);
        if (!candidate || (!hasExplicitPrefix && streetTailGuardRe.test(candidate))) return str;
        return candidate;
      };
      // ตัดซ้ำกรณีชื่อตำบล=อำเภอ (เช่น "มีนบุรี มีนบุรี") โดยไม่ตัดชื่อถนน/ซอย (เช่น "ถ.นวลจันทร์")
      street = stripSafeTail(street, tambon, 'ต\\.|แขวง|ตำบล');
      street = stripSafeTail(street, amphoe, 'อ\\.|เขต|อำเภอ');
      street = stripSafeTail(street, province, 'จ\\.|จังหวัด');
      street = stripSafeTail(street, tambon, 'ต\\.|แขวง|ตำบล');
    }

    return {
      street,
      postalCode: zip,
      tambon,
      amphoe,
      province,
      candidates,
      ambiguous
    };
  }

  function createEmptyState() {
    return {
      deliveryMode: 'shipping', // 'shipping' | 'pickup'
      name: '',
      phone: '',
      shirtSize: 'ไม่รับ',
      deposit: '',
      street: '',
      postalCode: '',
      tambon: '',
      amphoe: '',
      province: '',
      pickupBranch: '',
      pickupNote: '',
      hasVat: false,
      vatIsJuristic: true,
      vatTaxId: '',
      vatName: '',
      vatBranch: '',
      vatStreet: '',
      vatPostalCode: '',
      vatTambon: '',
      vatAmphoe: '',
      vatProvince: '',
      vatPhone: '',
      vatEmail: ''
    };
  }

  function cleanStreetAddress(street, { name = '', phone = '', extraRemove = [] } = {}) {
    let s = normalizeThaiDigits(normalizeThai(street || '')).replace(/\s+/g, ' ').trim();
    if (!s) return '';

    // 1) ลบเบอร์โทรทุกรูปแบบ รวมถึง +66 / 66 และเบอร์ 08X-XXX-XXXX
    s = stripPhoneFromText(s);
    s = s.replace(/(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|Phone)\s*[:：]?\s*(?:\+?66|0)[\d\s-]{8,12}/gi, ' ');
    s = s.replace(/(?:^|[\s,(])\+66[\s-]?\d{1,2}[\s-]?\d{3,4}[\s-]?\d{3,4}(?=$|[\s,.)])/g, ' ');
    if (phone) {
      const pDigits = digits(phone);
      if (pDigits.length >= 9) {
        const noZero = pDigits.replace(/^0/, '');
        const reLocal = new RegExp(pDigits.split('').join('[\\s-]*'), 'g');
        const reIntl = new RegExp(`\\+?66[\\s-]*${noZero.split('').join('[\\s-]*')}`, 'g');
        s = s.replace(reLocal, ' ').replace(reIntl, ' ');
      }
    }

    // 2) ลบชื่อผู้รับ / ชื่อบริษัทที่ติดซ้ำมาด้านหน้า (หรือทั้งบรรทัด)
    const cleanName = trim(name);
    if (cleanName && cleanName.length >= 2) {
      const escName = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      s = s.replace(new RegExp(`^(?:(?:คุณ|นาย|นางสาว|นาง|น\\.ส\\.)\\s*)?${escName}(?=$|[\\s,:/-])`, 'i'), ' ');
      s = s.replace(new RegExp(`(?:^|\\s)${escName}(?=$|\\s|,)`, 'g'), ' ');
    }

    for (const item of extraRemove) {
      const c = trim(item);
      if (c && c.length >= 3) {
        const esc = c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        s = s.replace(new RegExp(esc, 'gi'), ' ');
      }
    }

    // 3) ลบคำว่า Thailand / ประเทศไทย และเครื่องหมายจุลภาค/ขีดที่ค้างหัวท้าย
    s = s.replace(/(?:^|[\s,])(?:Thailand|ประเทศไทย)(?=$|[\s,])/gi, ' ');
    s = s.replace(/^[\s,.:;\-–—/]+|[\s,.:;\-–—/]+$/g, '').replace(/\s{2,}/g, ' ').trim();
    return s;
  }

  function cleanCustomerName(rawName, pickupBranch = '') {
    let s = trim(rawName || '');
    if (!s) return '';
    s = s.replace(/^[-–—•*\s]+/, '');
    s = s.replace(/^(?:ลูกค้า|ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*[:：]?\s*/i, '');
    s = stripPhoneFromText(s);
    s = s.replace(/(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|Phone)\s*[:：]?\s*/gi, ' ');
    s = s.replace(/(?:เ?สื้อ(?:แถม)?(?:\s*ไซ[ซสคต]์?)?|Size|ไซ[ซสคต]์)\s*[:：=]?\s*(?:ได้เลย(?:ครับ|ค่ะ)?\s*)?\(?\s*(?:3XL|2XL|XXL|XL|L|M|S)\s*\)?/gi, ' ');
    if (pickupBranch) {
      const escBr = pickupBranch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      s = s.replace(new RegExp(`(?:รับ(?:สินค้า)?(?:หน้าร้าน|เอง|ที่สาขา)?\\s*)?(?:สาขา(?:ที่)?\\s*)?${escBr}`, 'gi'), ' ');
    }
    s = s.replace(/(?:รับ(?:สินค้า)?(?:หน้าร้าน|เอง|ที่สาขา)|สาขา)\s*[:：]?\s*$/i, ' ');
    s = s.replace(/^[\s()\-–—:：,]+|[\s()\-–—:：,]+$/g, '').replace(/\s{2,}/g, ' ').trim();
    return s;
  }

  function parseShippingIntoState(rawText, state) {
    const clean = normalizeThaiDigits(normalizeThai(rawText || ''))
      .replace(/\+66[\s-]?(\d{1,2})[\s-]?(\d{3,4})[\s-]?(\d{3,4})/g, '0$1$2$3')
      .trim();
    if (!clean) return state;

    const cleanLines = clean
      .split(/\r?\n/)
      .map(l => l.replace(/^[-–—•*]+\s*/, '').trim())
      .filter(Boolean);
    const normalizedForParser = cleanLines.join('\n');

    const info = IHC.zaapi?.extractCustomerInfoForAdmeta
      ? IHC.zaapi.extractCustomerInfoForAdmeta(normalizedForParser)
      : null;

    // เคลียร์ข้อมูลจัดส่งเดิมออกก่อนวางใหม่ (แต่คงส่วน VAT ไว้กรณีลูกค้าแยกแชทจัดส่งกับ VAT)
    const next = {
      ...state,
      deliveryMode: 'shipping',
      name: '',
      phone: '',
      shirtSize: 'ไม่รับ',
      street: '',
      postalCode: '',
      tambon: '',
      amphoe: '',
      province: '',
      pickupBranch: '',
      pickupNote: ''
    };

    const pickupBranch = matchBranchFromText(normalizedForParser);
    const hasShippingAddrCues = /\b\d{5}\b/.test(normalizedForParser) ||
      /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|บ้านเลขที่|\d+\/\d+|หมู่\s*\d)/.test(normalizedForParser);
    const hasExplicitPickupCue = /(?:รับหน้าร้าน|รับเอง|รับที่สาขา|รับสินค้า(?:หน้า)?ร้าน|รับเองที่สาขา)/i.test(normalizedForParser);
    const hasBranchOnlyCue = Boolean(pickupBranch) && /สาขา/i.test(normalizedForParser) && !hasShippingAddrCues;
    const isPickup = Boolean(pickupBranch) && (hasExplicitPickupCue || hasBranchOnlyCue);

    if (isPickup) {
      next.deliveryMode = 'pickup';
      next.pickupBranch = pickupBranch;
    } else {
      next.deliveryMode = 'shipping';
    }

    // เบอร์โทร (รองรับกรณีมี - นำหน้า เช่น -0909858454)
    let foundPhone = digits(info?.phone || '');
    if (!foundPhone) {
      for (const l of cleanLines) {
        const ph = extractPhoneNumber(l) || (l.match(/(?:^|[^\d])(0\d{8,9})(?!\d)/)?.[1] || '');
        if (ph) { foundPhone = digits(ph); break; }
      }
    }
    if (foundPhone) next.phone = foundPhone;

    // ไซส์เสื้อ
    const sz = info?.shirtSize || extractShirtSize(normalizedForParser);
    if (sz && SHIRT_SIZES.includes(sz)) next.shirtSize = sz;

    // ชื่อผู้รับ (ล้างคำว่า สาขา..., เสื้อ..., เบอร์... ออกให้สะอาด และมี fallback สำหรับข้อความรับหน้าร้านหลายบรรทัด)
    let foundName = cleanCustomerName(info?.name || '', isPickup ? pickupBranch : '');
    if (!foundName) {
      for (const l of cleanLines) {
        if (/^(?:เ?สื้อ|Size|ไซ[ซสคต]์)/i.test(l)) continue;
        if (/^(?:รับ(?:สินค้า)?(?:หน้าร้าน|เอง|ที่สาขา)|สาขา)/i.test(l)) continue;
        const candidate = cleanCustomerName(l, isPickup ? pickupBranch : '');
        if (candidate && candidate.length >= 2 && !/^\d+$/.test(candidate)) {
          foundName = candidate;
          break;
        }
      }
    }
    if (foundName) next.name = foundName;

    if (next.deliveryMode === 'shipping') {
      const addrText = info?.rawAddress || info?.address || normalizedForParser;
      const resolved = resolveThaiAddressWithDb(addrText, info || null);
      const cleanedStreet = cleanStreetAddress(resolved.street, { name: next.name, phone: next.phone });
      if (cleanedStreet) next.street = cleanedStreet;
      if (resolved.postalCode) next.postalCode = resolved.postalCode;
      next.tambon = resolved.tambon;
      next.amphoe = resolved.amphoe;
      next.province = resolved.province;
    }

    // ถ้าในกล่องเดียวกันมีส่วน VAT ติดมาด้วย ให้ดึงส่วน VAT เข้าด้วยเลย
    if (info?.vat?.hasVat) {
      applyVatObjectToState(info.vat, next);
    }

    return next;
  }

  function applyVatObjectToState(v, state) {
    if (!v) return state;
    state.hasVat = true;
    state.vatIsJuristic = Boolean(v.isJuristic);
    if (v.taxId) state.vatTaxId = digits(v.taxId);
    if (v.name) state.vatName = trim(v.name);
    state.vatBranch = v.isJuristic ? normalizeBranchDisplay(v.branch || v.branchCode || '') : '';
    if (v.phone) state.vatPhone = digits(v.phone);
    if (v.email) state.vatEmail = trim(v.email);

    const vatAddrRaw = v.rawAddress || v.address || '';
    if (vatAddrRaw || v.postalCode) {
      const resolved = resolveThaiAddressWithDb(vatAddrRaw, v);
      const cleanedVatStreet = cleanStreetAddress(resolved.street, {
        name: state.vatName,
        phone: state.vatPhone || state.phone,
        extraRemove: [state.vatTaxId, state.vatEmail]
      });
      if (cleanedVatStreet) state.vatStreet = cleanedVatStreet;
      if (resolved.postalCode) state.vatPostalCode = resolved.postalCode;
      state.vatTambon = resolved.tambon;
      state.vatAmphoe = resolved.amphoe;
      state.vatProvince = resolved.province;
    }
    return state;
  }

  function parseVatIntoState(rawText, state) {
    const clean = normalizeThaiDigits(normalizeThai(rawText || '')).trim();
    if (!clean) return state;
    // เคลียร์ข้อมูล VAT เดิมออกก่อนวางใหม่ (คงส่วนจัดส่งไว้)
    const next = {
      ...state,
      hasVat: true,
      vatIsJuristic: true,
      vatTaxId: '',
      vatName: '',
      vatBranch: '',
      vatStreet: '',
      vatPostalCode: '',
      vatTambon: '',
      vatAmphoe: '',
      vatProvince: '',
      vatPhone: '',
      vatEmail: ''
    };
    // ถ้าข้อความที่ส่งมาเป็นบับเบิ้ลรวมทั้งออเดอร์ (มีหัวข้อ ที่อยู่ออกใบกำกับภาษี / ใบกำกับภาษี / VAT) ให้ตัดเอาเฉพาะส่วนหลังหัวข้อ VAT
    const vatSplit = clean.match(
      /(?:^|\n)\s*(?![^\n]*ไม่(?:เอา|รับ|ออก|ต้องการ))(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|(?:ส่วน)?(?:บิล)?ใบกำกับภาษี[^\n:：]{0,60}|VAT|TAX\s*INVOICE)(?:\s*[:：]?\s*\n|\s*[:：]\s*)/i
    );
    const vatOnlyText = vatSplit ? clean.slice(vatSplit.index + vatSplit[0].length).trim() : clean;

    const vatObj = IHC.admeta?.parseVatBlockText
      ? IHC.admeta.parseVatBlockText(vatOnlyText, { name: next.name, phone: next.phone })
      : null;
    if (vatObj) {
      applyVatObjectToState(vatObj, next);
    } else {
      // fallback: อย่างน้อยดึง taxId / email / phone ที่เจอ
      next.hasVat = true;
      const m13 = vatOnlyText.match(/(?:^|[^\d])(\d[\d\s-]{11,17}\d)(?!\d)/);
      if (m13) {
        const d = digits(m13[1]);
        if (d.length === 13) next.vatTaxId = d;
      }
      const em = extractEmailAddress(vatOnlyText);
      if (em) next.vatEmail = em;
      const ph = extractPhoneNumber(vatOnlyText);
      if (ph) next.vatPhone = digits(ph);
    }
    return next;
  }

  const EMAIL_DOMAIN_TYPO_MAP = {
    'gamil.com': 'gmail.com',
    'gmial.com': 'gmail.com',
    'gmal.com': 'gmail.com',
    'gnail.com': 'gmail.com',
    'gmaill.com': 'gmail.com',
    'gmail.co': 'gmail.com',
    'gmail.con': 'gmail.com',
    'gmail.cm': 'gmail.com',
    'gmail.cmo': 'gmail.com',
    'hotmial.com': 'hotmail.com',
    'hotmal.com': 'hotmail.com',
    'hotmai.com': 'hotmail.com',
    'hotmail.co': 'hotmail.com',
    'hotmail.con': 'hotmail.com',
    'outlok.com': 'outlook.com',
    'outllok.com': 'outlook.com',
    'outlook.co': 'outlook.com',
    'outlook.con': 'outlook.com',
    'yaho.com': 'yahoo.com',
    'yahooo.com': 'yahoo.com',
    'yahoo.con': 'yahoo.com',
    'iclod.com': 'icloud.com',
    'icoud.com': 'icloud.com',
    'live.co': 'live.com'
  };

  function detectEmailTypo(rawEmail) {
    const email = trim(rawEmail).replace(/\s+/g, '');
    if (!email || !email.includes('@')) return null;
    const parts = email.split('@');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const [local, domainRaw] = parts;
    const domain = domainRaw.toLowerCase();

    if (EMAIL_DOMAIN_TYPO_MAP[domain]) {
      return {
        suggested: `${local}@${EMAIL_DOMAIN_TYPO_MAP[domain]}`,
        reason: `โดเมนอาจพิมพ์ผิด — แนะนำ ${local}@${EMAIL_DOMAIN_TYPO_MAP[domain]}`
      };
    }

    const tldFixes = [
      [/\.con$/i, '.com'],
      [/\.cmo$/i, '.com'],
      [/\.cm$/i, '.com'],
      [/\.co\.t$/i, '.co.th'],
      [/\.or\.t$/i, '.or.th'],
      [/\.ac\.t$/i, '.ac.th'],
      [/\.go\.t$/i, '.go.th'],
      [/\.tec$/i, '.tech']
    ];
    for (const [re, replacement] of tldFixes) {
      if (re.test(domain)) {
        const fixedDomain = domain.replace(re, replacement);
        return {
          suggested: `${local}@${fixedDomain}`,
          reason: `นามสกุลอีเมลอาจขาด/พิมพ์ผิด — แนะนำ ${local}@${fixedDomain}`
        };
      }
    }
    return null;
  }

  function validatePanelState(s) {
    const issues = [];
    const nameStr = trim(s.name);
    if (!nameStr) {
      issues.push({ field: 'name', label: 'ชื่อผู้รับ', reason: 'กรุณากรอกชื่อ-นามสกุล' });
    } else if (!/(?:บริษัท|หจก|ห้างหุ้นส่วน|ร้าน|จำกัด|คลินิก|โรงเรียน|โรงพยาบาล|Co\.|Ltd)/i.test(nameStr)) {
      const strippedName = nameStr.replace(/^(?:คุณ|นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|Mr\.?|Ms\.?|Mrs\.?)\s*/i, '').trim();
      if (strippedName && !/\s+/.test(strippedName)) {
        issues.push({ field: 'name', label: 'ชื่อผู้รับ', reason: 'พบชื่อคำเดียว (ยังไม่มีนามสกุล — เช็กว่าไม่ใช่ชื่อเล่น)', severity: 'warn' });
      }
    }

    if (!digits(s.phone)) {
      issues.push({ field: 'phone', label: 'เบอร์โทร', reason: 'กรุณากรอกเบอร์โทร' });
    } else if (!isValidThaiPhone(s.phone)) {
      issues.push({ field: 'phone', label: 'เบอร์โทร', reason: 'เบอร์โทรควรมี 9–10 หลัก ขึ้นต้นด้วย 0' });
    }

    if (s.deliveryMode === 'pickup') {
      if (!trim(s.pickupBranch)) issues.push({ field: 'pickupBranch', label: 'สาขาที่รับ', reason: 'กรุณาเลือกสาขาที่รับสินค้า' });
    } else {
      const streetStr = trim(s.street);
      if (!streetStr) {
        issues.push({ field: 'street', label: 'ที่อยู่จัดส่ง', reason: 'กรุณากรอกบ้านเลขที่/หมู่/ถนน' });
      } else if (!/\d/.test(streetStr)) {
        issues.push({ field: 'street', label: 'ที่อยู่จัดส่ง', reason: 'ไม่พบบ้านเลขที่หรือเลขห้องในที่อยู่', severity: 'warn' });
      }

      const zipDigits = digits(s.postalCode);
      if (!/^\d{5}$/.test(zipDigits)) {
        issues.push({ field: 'postalCode', label: 'รหัสไปรษณีย์', reason: 'กรุณากรอกรหัส ปณ. 5 หลัก' });
      } else if (IHC.thaiAddressDb?.lookupByPostalCode && (IHC.thaiAddressDb.lookupByPostalCode(zipDigits) || []).length === 0) {
        issues.push({ field: 'postalCode', label: 'รหัสไปรษณีย์', reason: `ไม่พบรหัส ปณ. ${zipDigits} ในระบบไปรษณีย์ไทย` });
      } else if (!trim(s.tambon)) {
        issues.push({ field: 'tambon', label: 'ตำบล/อำเภอ/จังหวัด', reason: 'กรุณาเลือกตำบลให้ตรงกับที่อยู่ลูกค้า' });
      }
    }

    if (s.hasVat) {
      const tax = digits(s.vatTaxId);
      if (!tax) {
        issues.push({ field: 'vatTaxId', label: 'เลขผู้เสียภาษี 13 หลัก', reason: 'กรุณากรอกเลขผู้เสียภาษี 13 หลัก' });
      } else if (tax.length !== 13) {
        issues.push({ field: 'vatTaxId', label: 'เลขผู้เสียภาษี', reason: `พบ ${tax.length} หลัก (ต้องมี 13 หลัก)` });
      } else if (!isValidThaiTaxId13(tax)) {
        issues.push({ field: 'vatTaxId', label: 'เลขผู้เสียภาษี', reason: 'เลข 13 หลักไม่ผ่านสูตรตรวจสอบ (เช็กตัวเลขอีกครั้ง)' });
      }

      if (s.vatIsJuristic && !trim(s.vatBranch)) {
        issues.push({ field: 'vatBranch', label: 'รหัสสาขา (VAT)', reason: 'ยังไม่ได้ระบุสาขา (สำนักงานใหญ่ หรือ สาขาที่...)' });
      }

      const emailStr = trim(s.vatEmail);
      if (!emailStr) {
        issues.push({ field: 'vatEmail', label: 'อีเมลใบกำกับภาษี', reason: 'กรุณากรอกอีเมลสำหรับรับใบกำกับภาษี' });
      } else if (!isValidEmail(emailStr)) {
        issues.push({ field: 'vatEmail', label: 'อีเมลใบกำกับภาษี', reason: 'รูปแบบอีเมลไม่ถูกต้อง' });
      } else {
        const typo = detectEmailTypo(emailStr);
        if (typo) {
          issues.push({
            field: 'vatEmail',
            label: 'อีเมลใบกำกับภาษี',
            reason: typo.reason,
            suggestedEmail: typo.suggested,
            severity: 'warn'
          });
        }
      }

      const vatZip = digits(s.vatPostalCode);
      if (vatZip && /^\d{5}$/.test(vatZip)) {
        if (IHC.thaiAddressDb?.lookupByPostalCode && (IHC.thaiAddressDb.lookupByPostalCode(vatZip) || []).length === 0) {
          issues.push({ field: 'vatPostalCode', label: 'รหัส ปณ. (VAT)', reason: `ไม่พบรหัส ปณ. ${vatZip} ในระบบไปรษณีย์ไทย` });
        } else if (!trim(s.vatTambon)) {
          issues.push({ field: 'vatTambon', label: 'ตำบล/อำเภอ (VAT)', reason: 'กรุณาเลือกตำบลสำหรับที่อยู่ VAT' });
        }
      }
    }

    return issues;
  }

  function buildMissingInfoReply(issues) {
    if (!Array.isArray(issues) || issues.length === 0) return '';
    const labels = Array.from(new Set(issues.map(i => i.label)));
    const joined = labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join(', ')} และ${labels[labels.length - 1]}`;
    return `รบกวนขอข้อมูลเพิ่มเติมเพื่อจัดส่ง/ออกเอกสารครับ: ${joined} ครับ`;
  }

  function formatFullThaiAdmin(tambon, amphoe, province, postalCode) {
    const isBkk = /กรุงเทพ/.test(province || '');
    const parts = [];
    if (tambon) parts.push(`${isBkk ? 'แขวง' : 'ต.'}${tambon}`);
    if (amphoe) parts.push(`${isBkk ? 'เขต' : 'อ.'}${amphoe}`);
    if (province) parts.push(isBkk ? 'กรุงเทพมหานคร' : `จ.${province}`);
    if (postalCode) parts.push(postalCode);
    return parts.join(' ');
  }

  function formatPanelSummaryText(s) {
    const lines = [];
    if (s.shirtSize && s.shirtSize !== 'ไม่รับ') {
      lines.push(`เสื้อ: ${s.shirtSize}`);
    }
    const cust = [trim(s.name), digits(s.phone)].filter(Boolean).join(' ');
    if (cust) lines.push(`ลูกค้า: ${cust}`);

    if (s.deliveryMode === 'pickup') {
      const note = trim(s.pickupNote) ? ` (${trim(s.pickupNote)})` : '';
      if (trim(s.pickupBranch)) lines.push(`รับสินค้าหน้าร้าน: สาขา${trim(s.pickupBranch)}${note}`);
    } else {
      const admin = formatFullThaiAdmin(s.tambon, s.amphoe, s.province, digits(s.postalCode));
      const fullAddr = [trim(s.street), admin].filter(Boolean).join(' ');
      if (fullAddr) lines.push(`ที่อยู่: ${fullAddr}`);
    }

    if (s.hasVat) {
      const vatLines = [];
      const cleanVatName = trim(s.vatName)
        .replace(/\s*\(\s*(?:สำนักงานใหญ่|สนญ\.?|head\s*office|hq)\s*\)\s*/gi, ' ')
        .replace(/\s+(?:สำนักงานใหญ่|สนญ\.?|head\s*office|hq)\s*$/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
      const br = s.vatIsJuristic && trim(s.vatBranch) ? ` (${trim(s.vatBranch)})` : '';
      if (cleanVatName) vatLines.push(`${cleanVatName}${br}`);
      if (digits(s.vatTaxId)) vatLines.push(`เลขประจำตัวผู้เสียภาษี: ${digits(s.vatTaxId)}`);
      const vatAdmin = formatFullThaiAdmin(s.vatTambon, s.vatAmphoe, s.vatProvince, digits(s.vatPostalCode));
      const vatFullAddr = [trim(s.vatStreet), vatAdmin].filter(Boolean).join(' ');
      if (vatFullAddr) vatLines.push(`ที่อยู่: ${vatFullAddr}`);
      const vPhone = digits(s.vatPhone) || digits(s.phone);
      if (vPhone) vatLines.push(`เบอร์โทร: ${vPhone}`);
      if (trim(s.vatEmail)) vatLines.push(`อีเมล: ${trim(s.vatEmail)}`);
      if (vatLines.length > 0) {
        if (lines.length > 0) lines.push('');
        lines.push('ใบกำกับภาษี:');
        lines.push(...vatLines);
      }
    }

    return lines.join('\n').trim();
  }

  const QUICK_ISSUE_SHORT_MAP = {
    name: 'ชื่อ',
    phone: 'เบอร์',
    street: 'ที่อยู่',
    postalCode: 'ปณ.',
    tambon: 'ตำบล',
    pickupBranch: 'สาขา',
    vatTaxId: 'เลขภาษี',
    vatEmail: 'อีเมล',
    vatTambon: 'ตำบล VAT'
  };

  function quickSummarizeBubbleText(rawText) {
    const clean = normalizeThai(rawText || '').trim();
    if (!clean) return { text: '', issues: [], shortWarn: '', kind: 'empty' };

    const vatHeaderRe = /(?:^|\n)\s*(?![^\n]*ไม่(?:เอา|รับ|ออก|ต้องการ))(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|(?:ส่วน)?(?:บิล)?ใบกำกับภาษี[^\n:：]{0,60}|VAT|TAX\s*INVOICE)(?:\s*[:：]?\s*\n|\s*[:：]\s*)/i;
    const vatSplit = clean.match(vatHeaderRe);
    const hasTax13 = /(?:^|[^\d])\d(?:[ \t-]?\d){12}(?!\d)/.test(clean);
    const hasVatCue = Boolean(vatSplit) || hasTax13 || /(?:สำนักงานใหญ่|เลขประจำตัวผู้เสียภาษี|เลขผู้เสียภาษี)/i.test(clean);
    const leadingText = vatSplit ? clean.slice(0, vatSplit.index).trim() : '';
    const startsWithVatHeader = Boolean(vatSplit) && leadingText.length < 15;
    const isVatOnly = startsWithVatHeader || (
      hasVatCue &&
      !vatSplit &&
      !/(?:ที่อยู่จัดส่ง|ส่งมาที่|ผู้รับ|รับสินค้า|รับหน้าร้าน|รับเอง|เสื้อ\s*[:：]|ไซ(?:[ซสคต]์?)?\s*[:：]?)/i.test(clean)
    );

    let temp = createEmptyState();
    let issues = [];
    let kind = 'shipping';

    if (isVatOnly) {
      kind = 'vat';
      temp = parseVatIntoState(clean, temp);
      issues = validatePanelState(temp).filter(i => i.field.startsWith('vat'));
    } else {
      temp = parseShippingIntoState(clean, temp);
      if (vatSplit && !temp.hasVat) {
        temp = parseVatIntoState(clean, temp);
      }
      kind = temp.hasVat ? 'both' : (temp.deliveryMode === 'pickup' ? 'pickup' : 'shipping');
      issues = validatePanelState(temp);
    }

    const text = formatPanelSummaryText(temp) || clean;
    const shortLabels = Array.from(new Set(issues.map(i => QUICK_ISSUE_SHORT_MAP[i.field] || i.label))).slice(0, 2);
    const shortWarn = shortLabels.length > 0 ? shortLabels.join(', ') : '';

    return { text, issues, shortWarn, kind, state: temp };
  }

  function buildAdmetaPayload(s) {
    const admin = formatFullThaiAdmin(s.tambon, s.amphoe, s.province, digits(s.postalCode));
    const isPickup = s.deliveryMode === 'pickup';
    const payload = {
      name: trim(s.name),
      phone: digits(s.phone),
      address: isPickup ? '' : trim(s.street),
      rawAddress: isPickup ? '' : [trim(s.street), admin].filter(Boolean).join(' '),
      tambon: isPickup ? '' : trim(s.tambon),
      amphoe: isPickup ? '' : trim(s.amphoe),
      province: isPickup ? '' : trim(s.province),
      postalCode: isPickup ? '' : digits(s.postalCode),
      deposit: '',
      shirtSize: s.shirtSize && s.shirtSize !== 'ไม่รับ' ? s.shirtSize : '',
      deliveryMode: s.deliveryMode,
      pickupBranch: isPickup ? trim(s.pickupBranch) : '',
      formattedText: formatPanelSummaryText(s)
    };

    if (s.hasVat) {
      const vAdmin = formatFullThaiAdmin(s.vatTambon, s.vatAmphoe, s.vatProvince, digits(s.vatPostalCode));
      const vBranch = s.vatIsJuristic ? normalizeBranchDisplay(s.vatBranch || '') : '';
      payload.vat = {
        hasVat: true,
        isJuristic: Boolean(s.vatIsJuristic),
        taxId: digits(s.vatTaxId),
        name: trim(s.vatName) || payload.name,
        branch: vBranch,
        branchCode: vBranch === 'สำนักงานใหญ่' ? '00000' : digits(vBranch),
        address: trim(s.vatStreet) || payload.address,
        rawAddress: [trim(s.vatStreet), vAdmin].filter(Boolean).join(' ') || payload.rawAddress,
        tambon: trim(s.vatTambon) || payload.tambon,
        amphoe: trim(s.vatAmphoe) || payload.amphoe,
        province: trim(s.vatProvince) || payload.province,
        postalCode: digits(s.vatPostalCode) || payload.postalCode,
        phone: digits(s.vatPhone) || payload.phone,
        email: trim(s.vatEmail)
      };
    }

    return payload;
  }

  // ==================== UI Rendering & Controller ====================
  let state = createEmptyState();
  let isStandaloneMode = false;
  let lastChatKey = '';
  let toastTimer = null;
  let hoverPillEl = null;
  let hoverTargetEl = null;
  let hoverHideTimer = null;
  let hoverWired = false;
  let zaapiRelayWired = false;
  let liveSyncWired = false;
  let settings = { enableSidePanel: true, enableBubbleHoverPill: true };
  let settingsWired = false;

  function broadcastLiveState() {
    try {
      chrome.storage?.local?.set({
        [LIVE_STATE_KEY]: { state, updatedAt: Date.now() }
      });
    } catch (_) {}
  }

  function wireLiveStateSync() {
    if (liveSyncWired) return;
    liveSyncWired = true;
    try {
      chrome.storage?.onChanged?.addListener((changes, area) => {
        if (area !== 'local') return;
        if (Object.prototype.hasOwnProperty.call(changes, LIVE_STATE_KEY)) {
          const nextObj = changes[LIVE_STATE_KEY]?.newValue;
          if (nextObj && nextObj.state && typeof nextObj.state === 'object') {
            state = { ...createEmptyState(), ...nextObj.state };
            renderPanelBody();
          }
        }
      });
    } catch (_) {}
  }

  function getCurrentChatKey() {
    const ticket = (document.body?.innerText || '').match(/#([A-Z0-9]{6,16})/)?.[1] || '';
    const urlPart = `${window.location?.pathname || ''}${window.location?.search || ''}`;
    const contact = trim(IHC.zaapi?.extractChatHeaderInfo?.()?.contactName || '');
    return `${ticket || urlPart}|${contact}`;
  }

  function injectStyles() {
    if (document.head && !document.getElementById('ocz-line-seed-font')) {
      try {
        const link = document.createElement('link');
        link.id = 'ocz-line-seed-font';
        link.rel = 'stylesheet';
        link.href = 'https://cdn.jsdelivr.net/gh/lazywasabi/thai-web-fonts@7/fonts/LINESeedSansTH/LINESeedSansTH.css';
        document.head.appendChild(link);
      } catch (_) {}
    }
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${EDGE_TAB_ID} {
        position: fixed;
        right: 0;
        top: 50%;
        transform: translateY(-50%);
        z-index: 2147483640;
        background: rgba(17, 17, 19, 0.88);
        backdrop-filter: blur(20px) saturate(180%);
        -webkit-backdrop-filter: blur(20px) saturate(180%);
        color: #ffffff;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-right: none;
        border-radius: 16px 0 0 16px;
        padding: 13px 9px;
        box-shadow: -6px 10px 26px rgba(0, 0, 0, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.18);
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        font-family: 'LINE Seed Sans TH', -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
        font-size: 11.5px;
        font-weight: 800;
        writing-mode: vertical-rl;
        text-orientation: mixed;
        letter-spacing: 0.4px;
        transition: padding 0.16s ease, background 0.16s ease;
      }
      #${EDGE_TAB_ID}:hover { padding-right: 12px; background: rgba(0, 113, 227, 0.94); }
      #${PANEL_ID} {
        position: fixed;
        top: 12px;
        right: 12px;
        bottom: 12px;
        width: 372px;
        z-index: 2147483641;
        background: linear-gradient(180deg, rgba(255, 255, 255, 0.54) 0%, rgba(242, 246, 252, 0.46) 100%);
        backdrop-filter: blur(42px) saturate(210%);
        -webkit-backdrop-filter: blur(42px) saturate(210%);
        border: 1.5px solid rgba(255, 255, 255, 0.72);
        border-radius: 22px;
        box-shadow:
          0 32px 68px -12px rgba(15, 23, 42, 0.24),
          0 12px 26px -8px rgba(15, 23, 42, 0.12),
          0 0 0 1px rgba(0, 0, 0, 0.05),
          inset 0 1.5px 0 rgba(255, 255, 255, 0.90);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-family: 'LINE Seed Sans TH', -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
        -webkit-font-smoothing: antialiased;
        color: #1d1d1f;
        font-size: 12px;
      }
      #${PANEL_ID} * { box-sizing: border-box; font-family: inherit; }
      .ocz-hdr {
        background: rgba(255, 255, 255, 0.40);
        border-bottom: 1px solid rgba(255, 255, 255, 0.55);
        padding: 11px 14px 10px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .ocz-hdr-title { font-size: 14px; font-weight: 800; color: #1d1d1f; letter-spacing: -0.02em; display: flex; align-items: center; gap: 7px; white-space: nowrap; }
      .ocz-badge { font-size: 10.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
      .ocz-badge.ok { background: rgba(22, 163, 74, 0.12); color: #15803d; }
      .ocz-badge.warn { background: rgba(217, 119, 6, 0.14); color: #b45309; }
      .ocz-badge.idle { background: rgba(0, 0, 0, 0.06); color: #6e6e73; }
      .ocz-hdr-acts { display: flex; align-items: center; gap: 5px; }
      .ocz-hover-toggle {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        border: 1px solid rgba(0, 0, 0, 0.08);
        background: rgba(255, 255, 255, 0.68);
        color: #52525b;
        border-radius: 999px;
        padding: 3px 8px;
        font-size: 10px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        transition: all 0.14s ease;
      }
      .ocz-hover-toggle.on {
        background: rgba(24, 24, 27, 0.88);
        border-color: transparent;
        color: #ffffff;
      }
      .ocz-hover-toggle .dot {
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: #a1a1aa;
      }
      .ocz-hover-toggle.on .dot { background: #4ade80; }
      .ocz-mini-btn {
        border: 1px solid rgba(0, 0, 0, 0.08);
        background: rgba(255, 255, 255, 0.85);
        color: #1d1d1f;
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
        transition: transform 0.12s ease, filter 0.14s ease, background 0.14s ease;
      }
      .ocz-mini-btn:hover { background: #ffffff; }
      .ocz-mini-btn:active { transform: scale(0.97); }
      .ocz-mini-btn.primary {
        border: none;
        background: linear-gradient(180deg, #0a84ff 0%, #0071e3 100%);
        color: #ffffff;
        box-shadow: 0 3px 10px rgba(0, 113, 227, 0.28);
      }
      .ocz-mini-btn.primary:hover { filter: brightness(1.05); }
      .ocz-mini-btn.danger {
        border: none;
        background: linear-gradient(180deg, #ff5e3a 0%, #ea580c 100%);
        color: #ffffff;
        box-shadow: 0 3px 10px rgba(234, 88, 12, 0.24);
      }
      .ocz-mini-btn.danger:hover { filter: brightness(1.05); }
      .ocz-body {
        flex: 1;
        overflow-y: auto;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .ocz-card {
        background: rgba(255, 255, 255, 0.52);
        backdrop-filter: blur(24px) saturate(180%);
        -webkit-backdrop-filter: blur(24px) saturate(180%);
        border: 1px solid rgba(255, 255, 255, 0.76);
        border-radius: 16px;
        padding: 11px 12px;
        box-shadow:
          0 10px 26px -6px rgba(15, 23, 42, 0.08),
          0 2px 6px rgba(15, 23, 42, 0.04),
          inset 0 1px 0 rgba(255, 255, 255, 0.85);
        display: flex;
        flex-direction: column;
        gap: 8px;
        transition: box-shadow 0.18s ease, background 0.18s ease;
      }
      .ocz-card:hover {
        background: rgba(255, 255, 255, 0.62);
        box-shadow:
          0 14px 32px -6px rgba(15, 23, 42, 0.11),
          0 3px 8px rgba(15, 23, 42, 0.05),
          inset 0 1px 0 rgba(255, 255, 255, 0.95);
      }
      .ocz-sec-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 11.5px;
        font-weight: 800;
        color: #6e6e73;
        padding-bottom: 5px;
        border-bottom: 1px solid rgba(0, 0, 0, 0.06);
      }
      .ocz-seg {
        display: grid;
        grid-template-columns: 1fr 1fr;
        background: rgba(118, 118, 128, 0.12);
        padding: 3px;
        border-radius: 11px;
        gap: 3px;
      }
      .ocz-seg button {
        border: none;
        background: transparent;
        color: #6e6e73;
        font-size: 11.5px;
        font-weight: 700;
        padding: 5px;
        border-radius: 8px;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .ocz-seg button.active {
        background: #ffffff;
        color: #1d1d1f;
        box-shadow: 0 2px 6px rgba(15, 23, 42, 0.10), 0 0 0 0.5px rgba(0, 0, 0, 0.04);
      }
      .ocz-row { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
      .ocz-row-zip { display: grid; grid-template-columns: 94px 1fr; gap: 7px; }
      .ocz-fld { display: flex; flex-direction: column; gap: 3px; }
      .ocz-fld label { font-size: 10.5px; font-weight: 700; color: #6e6e73; }
      .ocz-fld input, .ocz-fld select {
        width: 100%;
        border: 1px solid rgba(0, 0, 0, 0.08);
        border-radius: 10px;
        padding: 7px 9px;
        font-size: 11.5px;
        color: #1d1d1f;
        background: rgba(255, 255, 255, 0.62);
        box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.04);
        outline: none;
        transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
      }
      .ocz-fld input:focus, .ocz-fld select:focus {
        border-color: #0071e3;
        background: rgba(255, 255, 255, 0.96);
        box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.18);
      }
      .ocz-fld input.err, .ocz-fld select.err {
        border-color: #dc2626;
        background: #fef2f2;
      }
      .ocz-fld select.ambig {
        border-color: #d97706;
        background: #fffbeb;
      }
      .ocz-err-txt { font-size: 10.5px; color: #dc2626; font-weight: 600; }
      .ocz-shirts { display: flex; flex-wrap: wrap; gap: 4px; }
      .ocz-shirts button {
        border: 1px solid rgba(0, 0, 0, 0.08);
        background: rgba(255, 255, 255, 0.82);
        color: #1d1d1f;
        border-radius: 8px;
        padding: 3px 8px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.14s ease;
      }
      .ocz-shirts button.active {
        background: linear-gradient(180deg, #0a84ff 0%, #0071e3 100%);
        border-color: transparent;
        color: #ffffff;
        box-shadow: 0 2px 6px rgba(0, 113, 227, 0.28);
      }
      .ocz-warn-box {
        background: rgba(255, 251, 235, 0.92);
        border: 1px solid rgba(245, 158, 11, 0.55);
        border-radius: 14px;
        padding: 9px 11px;
        font-size: 11.5px;
        color: #92400e;
        box-shadow: 0 6px 16px -4px rgba(217, 119, 6, 0.12);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ocz-ask-btn {
        align-self: flex-start;
        border: 1px solid rgba(217, 119, 6, 0.45);
        background: #ffffff;
        color: #b45309;
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .ocz-ask-btn:hover { background: #fef3c7; }
      .ocz-warn-acts {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .ocz-fix-btn {
        border: 1px solid rgba(0, 113, 227, 0.35);
        background: rgba(255, 255, 255, 0.92);
        color: #0071e3;
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .ocz-fix-btn:hover { background: #eff6ff; }
      .ocz-verify-bar {
        display: none;
        flex-wrap: wrap;
        align-items: center;
        gap: 5px;
        padding: 6px 9px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.72);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        border: 1px solid rgba(255, 255, 255, 0.85);
        box-shadow: 0 3px 10px rgba(15, 23, 42, 0.07);
        font-size: 10.5px;
        font-weight: 700;
      }
      .ocz-vchip {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 2px 7px;
        border-radius: 999px;
        line-height: 1.3;
      }
      .ocz-vchip.ok { background: rgba(4, 120, 87, 0.12); color: #047857; }
      .ocz-vchip.warn { background: rgba(217, 119, 6, 0.15); color: #b45309; }
      .ocz-vchip.err { background: rgba(220, 38, 38, 0.12); color: #b91c1c; }
      .ocz-pull-menu {
        position: absolute;
        left: 12px;
        right: 12px;
        bottom: 98px;
        z-index: 20;
        background: rgba(255, 255, 255, 0.76);
        backdrop-filter: blur(34px) saturate(200%);
        -webkit-backdrop-filter: blur(34px) saturate(200%);
        border: 1px solid rgba(255, 255, 255, 0.82);
        border-radius: 16px;
        box-shadow: 0 18px 42px rgba(15, 23, 42, 0.20), inset 0 1px 0 #ffffff;
        padding: 7px;
        display: none;
        flex-direction: column;
        gap: 4px;
        max-height: 290px;
        overflow-y: auto;
      }
      .ocz-pull-hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 3px 6px 6px;
        border-bottom: 1px solid rgba(0, 0, 0, 0.06);
        font-size: 11px;
        font-weight: 800;
        color: #52525b;
      }
      .ocz-pull-item {
        width: 100%;
        border: 1px solid transparent;
        background: transparent;
        border-radius: 10px;
        padding: 7px 9px;
        text-align: left;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 3px;
        transition: background 0.12s ease, border-color 0.12s ease;
      }
      .ocz-pull-item:hover {
        background: rgba(0, 113, 227, 0.07);
        border-color: rgba(0, 113, 227, 0.18);
      }
      .ocz-pull-item-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .ocz-pull-tag {
        font-size: 10px;
        font-weight: 700;
        padding: 1px 7px;
        border-radius: 999px;
        background: #eef2ff;
        color: #3730a3;
      }
      .ocz-pull-tag.ship { background: rgba(0, 113, 227, 0.11); color: #0071e3; }
      .ocz-pull-tag.vat { background: rgba(124, 58, 237, 0.11); color: #6d28d9; }
      .ocz-pull-tag.pickup { background: rgba(15, 118, 110, 0.12); color: #0f766e; }
      .ocz-pull-preview {
        font-size: 11.5px;
        color: #18181b;
        line-height: 1.38;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        word-break: break-word;
      }
      .ocz-ftr {
        background: rgba(255, 255, 255, 0.44);
        border-top: 1px solid rgba(255, 255, 255, 0.60);
        padding: 10px 12px 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .ocz-ftr svg, .ocz-seg svg {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        stroke-width: 1.85;
        stroke: currentColor;
        fill: none;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
      .ocz-hairline-pill {
        display: flex;
        align-items: stretch;
        background: rgba(255, 255, 255, 0.56);
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        border: 1px solid rgba(255, 255, 255, 0.78);
        border-radius: 999px;
        overflow: hidden;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06), inset 0 1px 0 rgba(255, 255, 255, 0.90);
      }
      .ocz-hairline-pill button {
        flex: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        border: none;
        border-right: 1px solid rgba(0, 0, 0, 0.06);
        background: transparent;
        color: #3f3f46;
        font-size: 11px;
        font-weight: 700;
        padding: 7px 6px;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.14s ease, color 0.14s ease;
      }
      .ocz-hairline-pill button:last-child { border-right: none; }
      .ocz-hairline-pill button:hover { background: rgba(255, 255, 255, 0.96); color: #18181b; }
      .ocz-hairline-pill button.del { color: #b91c1c; flex: 0.85; }
      .ocz-hairline-pill button.del:hover { background: rgba(254, 242, 242, 0.95); color: #991b1b; }
      .ocz-ftr-btns { display: grid; grid-template-columns: 1.35fr 1fr; gap: 7px; }
      .ocz-btn-admeta {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        background: linear-gradient(180deg, #3f3f46 0%, #18181b 100%);
        color: #ffffff;
        border: none;
        border-radius: 999px;
        padding: 9px 14px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 6px 16px -4px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.16);
        transition: transform 0.12s ease, filter 0.15s ease;
      }
      .ocz-btn-admeta:hover { filter: brightness(1.08); }
      .ocz-btn-admeta:active { transform: scale(0.98); }
      .ocz-btn-chat {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        background: rgba(255, 255, 255, 0.90);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        color: #18181b;
        border: 1px solid rgba(0, 0, 0, 0.10);
        border-radius: 999px;
        padding: 9px 12px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06), inset 0 1px 0 #ffffff;
        transition: transform 0.12s ease, background 0.14s ease;
      }
      .ocz-btn-chat:hover { background: #ffffff; }
      .ocz-btn-chat:active { transform: scale(0.98); }
      .ocz-toast {
        font-size: 11.5px;
        font-weight: 700;
        text-align: center;
        padding: 5px 8px;
        border-radius: 9px;
        display: none;
      }
      .ocz-toast.ok { display: block; background: rgba(22, 163, 74, 0.12); color: #15803d; }
      .ocz-toast.warn { display: block; background: rgba(217, 119, 6, 0.14); color: #b45309; }
      .ocz-toast.err { display: block; background: rgba(220, 38, 38, 0.12); color: #b91c1c; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showToast(msg, type = 'ok', ms = 3800) {
    const el = document.querySelector(`#${PANEL_ID} #ocz-toast`);
    if (!el) return;
    el.className = `ocz-toast ${type}`;
    el.textContent = normalizeThai(msg);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (el.isConnected) el.className = 'ocz-toast';
    }, ms);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      const ok = Boolean(document.execCommand('copy'));
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  function findZaapiComposerInput() {
    const candidates = Array.from(
      document.querySelectorAll('textarea, [contenteditable="true"][role="textbox"], [contenteditable="true"]')
    ).filter(el => {
      if (el.closest?.(`#${PANEL_ID}, #${EDGE_TAB_ID}, #${HOVER_PILL_ID}, #chat-order-helper-box`)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 18) return false;
      if (r.top < window.innerHeight * 0.35) return false;
      // ตัดช่องโน้ตภายในด้านขวาสุดออก ถ้ามีช่องพิมพ์แชทหลักอยู่ด้านซ้าย/กลาง
      const ph = String(el.getAttribute?.('placeholder') || el.getAttribute?.('aria-label') || '').toLowerCase();
      if (ph.includes('โน้ต') || ph.includes('note')) return false;
      return true;
    });
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      // ให้ความสำคัญกับช่องที่อยู่โซนแชทหลัก (ซ้ายกว่า) และอยู่ล่างสุดของจอ
      const aMain = ra.left < window.innerWidth * 0.62 ? 1 : 0;
      const bMain = rb.left < window.innerWidth * 0.62 ? 1 : 0;
      if (aMain !== bMain) return bMain - aMain;
      return rb.top - ra.top;
    });
    return candidates[0];
  }

  function insertIntoZaapiComposer(text) {
    const composer = findZaapiComposerInput();
    if (!composer) return false;

    try {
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

      // contenteditable (Lexical / TipTap / Draft.js บน Zaapi)
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(composer);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
      const prefix = (composer.innerText || '').trim() ? '\n\n' : '';
      const ok = document.execCommand('insertText', false, prefix + text);
      if (ok && (composer.innerText || '').trim().length > 0) return true;

      // Fallback ผ่าน ClipboardEvent('paste') สำหรับ React/Lexical editor
      try {
        const dt = new DataTransfer();
        dt.setData('text/plain', prefix + text);
        composer.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        if ((composer.innerText || '').trim().length > 0) return true;
      } catch (_) {}

      composer.textContent = (composer.textContent || '').trim()
        ? `${composer.textContent.trim()}\n\n${text}`
        : text;
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return true;
    } catch (_) {
      return false;
    }
  }

  function collectSelectableChatMessages() {
    const root = IHC.zaapi?.getActiveChatRoot?.() || document.body;
    if (!root) return [];
    const nodes = Array.from(root.querySelectorAll('div, p, li, article')).filter(el => {
      if (el.closest?.(`#${PANEL_ID}, #${EDGE_TAB_ID}, #${HOVER_PILL_ID}`)) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 100 || r.width > window.innerWidth * 0.72 || r.height < 22 || r.height > 750) return false;
      const txt = normalizeThai(el.innerText || '').trim();
      return isActionableBubbleText(txt);
    });
    const leaves = nodes.filter(el => !nodes.some(other => other !== el && el.contains(other)));
    leaves.sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top);

    const seen = new Set();
    const items = [];
    for (const el of leaves) {
      const text = normalizeThai(el.innerText || '').trim();
      const sig = text.replace(/\s+/g, ' ').slice(0, 120);
      if (seen.has(sig)) continue;
      seen.add(sig);

      const hasVat = /(?:ใบกำกับภาษี|เลขประจำตัวผู้เสียภาษี|เลขผู้เสียภาษี|สำนักงานใหญ่|\bVAT\b)/i.test(text) ||
        /(?:^|\n)\s*\d[\d \t-]{11,17}\d\s*(?:$|\n)/.test(text);
      const hasPickup = Boolean(matchBranchFromText(text)) && /(?:รับหน้าร้าน|รับเอง|รับที่สาขา|สาขา)/i.test(text) && !/\b\d{5}\b/.test(text);
      const hasShip = Boolean(extractPhoneNumber(text) || /\b\d{5}\b/.test(text) || /ที่อยู่|ลูกค้า/i.test(text));

      let kind = 'shipping';
      let tag = 'จัดส่ง';
      let tagClass = 'ship';
      if (hasVat && hasShip) {
        kind = 'both'; tag = 'จัดส่ง + VAT'; tagClass = 'vat';
      } else if (hasVat) {
        kind = 'vat'; tag = 'ใบกำกับภาษี'; tagClass = 'vat';
      } else if (hasPickup) {
        kind = 'pickup'; tag = 'รับหน้าร้าน'; tagClass = 'pickup';
      }

      const preview = text.replace(/\s+/g, ' ').slice(0, 110);
      items.push({ el, text, preview, kind, tag, tagClass });
      if (items.length >= 7) break;
    }
    return items;
  }

  function populateTambonSelect(selectEl, postalCode, currentTambon, currentAmphoe, currentProvince) {
    if (!selectEl) return;
    const zip = digits(postalCode);
    const db = IHC.thaiAddressDb;
    const list = (zip.length === 5 && db?.lookupByPostalCode) ? db.lookupByPostalCode(zip) : [];

    selectEl.innerHTML = '';
    if (list.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = zip.length === 5 ? 'ไม่พบรหัส ปณ. นี้' : 'พิมพ์รหัส ปณ. 5 หลักก่อน';
      selectEl.appendChild(opt);
      selectEl.classList.remove('ambig');
      return;
    }

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = `— เลือกตำบล (${list.length} ตัวเลือก) —`;
    selectEl.appendChild(placeholder);

    let matchedVal = '';
    for (const c of list) {
      const val = `${c.tambon}|${c.amphoe}|${c.province}`;
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = `${c.tambon} / ${c.amphoe} / ${c.province}`;
      if (currentTambon && c.tambon === currentTambon && (!currentAmphoe || c.amphoe === currentAmphoe)) {
        matchedVal = val;
      }
      selectEl.appendChild(opt);
    }

    if (!matchedVal && list.length === 1) {
      matchedVal = `${list[0].tambon}|${list[0].amphoe}|${list[0].province}`;
    }

    selectEl.value = matchedVal;
    selectEl.classList.toggle('ambig', !matchedVal && list.length > 1);
  }

  function renderPanelBody() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const $ = (sel) => panel.querySelector(sel);

    const issues = validatePanelState(state);
    const hasAnyData = Boolean(trim(state.name) || digits(state.phone) || trim(state.street) || state.hasVat);
    const errMap = new Map(issues.map(i => [i.field, i.reason]));

    const badge = $('#ocz-status-badge');
    if (badge) {
      if (!hasAnyData) {
        badge.className = 'ocz-badge idle';
        badge.textContent = 'ว่าง';
      } else if (issues.length === 0) {
        badge.className = 'ocz-badge ok';
        badge.textContent = '✓ พร้อมส่ง';
      } else {
        badge.className = 'ocz-badge warn';
        badge.textContent = `⚠ เช็ก ${issues.length} จุด`;
      }
    }

    const hoverToggleBtn = $('#ocz-btn-hover-toggle');
    if (hoverToggleBtn) {
      hoverToggleBtn.classList.toggle('on', Boolean(settings.enableBubbleHoverPill));
    }

    // Delivery mode tabs
    panel.querySelectorAll('[data-dmode]').forEach(b => {
      b.classList.toggle('active', b.dataset.dmode === state.deliveryMode);
    });
    const shipWrap = $('#ocz-ship-fields');
    const pickupWrap = $('#ocz-pickup-fields');
    if (shipWrap) shipWrap.style.display = state.deliveryMode === 'shipping' ? 'flex' : 'none';
    if (pickupWrap) pickupWrap.style.display = state.deliveryMode === 'pickup' ? 'flex' : 'none';

    // Sync inputs
    const setVal = (sel, val, fieldName) => {
      const el = $(sel);
      if (!el) return;
      if (document.activeElement !== el) el.value = val || '';
      el.classList.toggle('err', hasAnyData && errMap.has(fieldName));
    };
    setVal('#ocz-name', state.name, 'name');
    setVal('#ocz-phone', state.phone, 'phone');
    setVal('#ocz-street', state.street, 'street');
    setVal('#ocz-zip', state.postalCode, 'postalCode');
    setVal('#ocz-pickup-branch', state.pickupBranch, 'pickupBranch');
    setVal('#ocz-pickup-note', state.pickupNote, 'pickupNote');

    const tambonSel = $('#ocz-tambon');
    populateTambonSelect(tambonSel, state.postalCode, state.tambon, state.amphoe, state.province);
    if (tambonSel && tambonSel.value && !state.tambon) {
      const [t, a, p] = tambonSel.value.split('|');
      state.tambon = t; state.amphoe = a; state.province = p;
    }
    if (tambonSel) tambonSel.classList.toggle('err', hasAnyData && errMap.has('tambon'));

    panel.querySelectorAll('[data-shirt]').forEach(b => {
      b.classList.toggle('active', b.dataset.shirt === state.shirtSize);
    });

    // VAT section
    const vatToggle = $('#ocz-has-vat');
    const vatFields = $('#ocz-vat-fields');
    if (vatToggle) vatToggle.checked = Boolean(state.hasVat);
    if (vatFields) vatFields.style.display = state.hasVat ? 'flex' : 'none';

    panel.querySelectorAll('[data-vtype]').forEach(b => {
      b.classList.toggle('active', (b.dataset.vtype === 'juristic') === Boolean(state.vatIsJuristic));
    });
    const branchFld = $('#ocz-vat-branch-wrap');
    if (branchFld) branchFld.style.display = state.vatIsJuristic ? 'flex' : 'none';

    setVal('#ocz-vat-taxid', state.vatTaxId, 'vatTaxId');
    setVal('#ocz-vat-name', state.vatName, 'vatName');
    setVal('#ocz-vat-branch', state.vatBranch, 'vatBranch');
    setVal('#ocz-vat-street', state.vatStreet, 'vatStreet');
    setVal('#ocz-vat-zip', state.vatPostalCode, 'vatPostalCode');
    setVal('#ocz-vat-phone', state.vatPhone, 'vatPhone');
    setVal('#ocz-vat-email', state.vatEmail, 'vatEmail');

    const vatTambonSel = $('#ocz-vat-tambon');
    populateTambonSelect(vatTambonSel, state.vatPostalCode, state.vatTambon, state.vatAmphoe, state.vatProvince);
    if (vatTambonSel && vatTambonSel.value && !state.vatTambon) {
      const [t, a, p] = vatTambonSel.value.split('|');
      state.vatTambon = t; state.vatAmphoe = a; state.vatProvince = p;
    }

    // Missing info box
    const warnBox = $('#ocz-warn-box');
    const warnList = $('#ocz-warn-list');
    const fixEmailBtn = $('#ocz-btn-fix-email');
    if (warnBox && warnList) {
      if (hasAnyData && issues.length > 0) {
        warnBox.style.display = 'flex';
        warnList.innerHTML = issues.map(i => `• <strong>${escapeHtml(i.label)}</strong>: ${escapeHtml(i.reason)}`).join('<br>');
        const typoIssue = issues.find(i => i.suggestedEmail);
        if (fixEmailBtn) {
          if (typoIssue) {
            fixEmailBtn.style.display = 'inline-flex';
            fixEmailBtn.dataset.suggested = typoIssue.suggestedEmail;
            fixEmailBtn.textContent = `แก้เป็น ${typoIssue.suggestedEmail}`;
          } else {
            fixEmailBtn.style.display = 'none';
            fixEmailBtn.dataset.suggested = '';
          }
        }
      } else {
        warnBox.style.display = 'none';
        if (fixEmailBtn) fixEmailBtn.style.display = 'none';
      }
    }
  }

  function buildPanelDom() {
    injectStyles();
    if (document.getElementById(PANEL_ID)) return;

    const panel = document.createElement('div');
    panel.id = PANEL_ID;
    panel.innerHTML = `
      <div class="ocz-hdr" title="ลากเพื่อย้าย • ดับเบิลคลิกเพื่อชิดขวา">
        <div class="ocz-hdr-title">
          <span>One Click Zaapi</span>
          <span id="ocz-status-badge" class="ocz-badge idle">ว่าง</span>
        </div>
        <div class="ocz-hdr-acts">
          <button id="ocz-btn-hover-toggle" class="ocz-hover-toggle on" type="button" title="เปิด/ปิด ปุ่มลอย +จัดส่ง / +ใบกำกับภาษี บนกล่องแชท"><span class="dot"></span>ปุ่มลอย</button>
          <button id="ocz-btn-close" class="ocz-mini-btn" type="button" title="พับเก็บไปขอบขวา" style="width:28px;height:28px;padding:0;display:inline-flex;align-items:center;justify-content:center;font-size:13px;">✕</button>
        </div>
      </div>

      <div class="ocz-body">
        <div class="ocz-card">
          <div class="ocz-sec-hdr">
            <span>ข้อมูลจัดส่ง / ผู้รับ</span>
            <span style="font-size:10.5px;color:#64748b;font-weight:600;">${escapeHtml(EXT_VERSION)}</span>
          </div>
          <div class="ocz-seg">
            <button type="button" data-dmode="shipping" class="active" style="display:inline-flex;align-items:center;justify-content:center;gap:5px;"><svg viewBox="0 0 24 24"><path d="M10 17h4V5H2v12h3"/><path d="M14 9h4l4 4v4h-3"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg> จัดส่งพัสดุ</button>
            <button type="button" data-dmode="pickup" style="display:inline-flex;align-items:center;justify-content:center;gap:5px;"><svg viewBox="0 0 24 24"><path d="M3 9l2-5h14l2 5"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/></svg> รับหน้าร้าน</button>
          </div>
          <div class="ocz-row">
            <div class="ocz-fld">
              <label>ชื่อ-นามสกุล</label>
              <input id="ocz-name" type="text" placeholder="คุณสมชาย ใจดี" />
            </div>
            <div class="ocz-fld">
              <label>เบอร์โทร</label>
              <input id="ocz-phone" type="text" placeholder="08XXXXXXXX" />
            </div>
          </div>

          <div id="ocz-ship-fields" style="display:flex;flex-direction:column;gap:8px;">
            <div class="ocz-fld">
              <label>บ้านเลขที่ / หมู่ / ซอย / ถนน / อาคาร</label>
              <input id="ocz-street" type="text" placeholder="99/1 ม.2 ถ.สุขุมวิท" />
            </div>
            <div class="ocz-row-zip">
              <div class="ocz-fld">
                <label>รหัส ปณ.</label>
                <input id="ocz-zip" type="text" maxlength="5" placeholder="10510" />
              </div>
              <div class="ocz-fld">
                <label>ตำบล / อำเภอ / จังหวัด</label>
                <select id="ocz-tambon"></select>
              </div>
            </div>
          </div>

          <div id="ocz-pickup-fields" style="display:none;flex-direction:column;gap:8px;">
            <div class="ocz-row">
              <div class="ocz-fld">
                <label>สาขาที่รับ</label>
                <select id="ocz-pickup-branch">
                  <option value="">— เลือกสาขา —</option>
                  ${IHAVECPU_BRANCHES.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('')}
                </select>
              </div>
              <div class="ocz-fld">
                <label>วัน/เวลารับ (ถ้ามี)</label>
                <input id="ocz-pickup-note" type="text" placeholder="เช่น 28 ธ.ค." />
              </div>
            </div>
          </div>

          <div class="ocz-fld">
            <label>เสื้อแถม</label>
            <div class="ocz-shirts">
              ${SHIRT_SIZES.map(sz => `<button type="button" data-shirt="${sz}">${sz}</button>`).join('')}
            </div>
          </div>
        </div>

        <div class="ocz-card">
          <div class="ocz-sec-hdr">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input id="ocz-has-vat" type="checkbox" style="width:15px;height:15px;accent-color:#0071e3;" />
              <span>ออกใบกำกับภาษี (VAT)</span>
            </label>
          </div>
          <div id="ocz-vat-fields" style="display:none;flex-direction:column;gap:8px;">
            <div class="ocz-seg">
              <button type="button" data-vtype="juristic" class="active">นิติบุคคล</button>
              <button type="button" data-vtype="individual">บุคคลธรรมดา</button>
            </div>
            <div class="ocz-fld">
              <label>เลขประจำตัวผู้เสียภาษี (13 หลัก)</label>
              <input id="ocz-vat-taxid" type="text" maxlength="17" placeholder="0105557106030" />
            </div>
            <div class="ocz-row">
              <div class="ocz-fld">
                <label>ชื่อลูกค้า / นิติบุคคล</label>
                <input id="ocz-vat-name" type="text" placeholder="บริษัท ... จำกัด" />
              </div>
              <div id="ocz-vat-branch-wrap" class="ocz-fld">
                <label>รหัสสาขา</label>
                <input id="ocz-vat-branch" type="text" placeholder="ระบุสาขา เช่น สำนักงานใหญ่ / 00001" />
              </div>
            </div>
            <div class="ocz-fld">
              <label>ที่อยู่ VAT (เลขที่/หมู่/ซอย/ถนน)</label>
              <input id="ocz-vat-street" type="text" placeholder="เว้นว่างได้ถ้าระบบกรมสรรพากรดึงให้" />
            </div>
            <div class="ocz-row-zip">
              <div class="ocz-fld">
                <label>รหัส ปณ. VAT</label>
                <input id="ocz-vat-zip" type="text" maxlength="5" placeholder="10510" />
              </div>
              <div class="ocz-fld">
                <label>ตำบล / อำเภอ / จังหวัด (VAT)</label>
                <select id="ocz-vat-tambon"></select>
              </div>
            </div>
            <div class="ocz-row">
              <div class="ocz-fld">
                <label>เบอร์โทร VAT</label>
                <input id="ocz-vat-phone" type="text" placeholder="เว้นว่าง = ใช้เบอร์จัดส่ง" />
              </div>
              <div class="ocz-fld">
                <label>อีเมล VAT</label>
                <input id="ocz-vat-email" type="email" placeholder="acc@company.co.th" />
              </div>
            </div>
          </div>
        </div>

        <div id="ocz-warn-box" class="ocz-warn-box" style="display:none;">
          <div id="ocz-warn-list"></div>
          <div class="ocz-warn-acts">
            <button id="ocz-btn-fix-email" class="ocz-fix-btn" type="button" style="display:none;"></button>
            <button id="ocz-btn-ask-missing" class="ocz-ask-btn" type="button" style="display:inline-flex;align-items:center;gap:5px;"><svg viewBox="0 0 24 24" style="width:13px;height:13px;stroke:currentColor;fill:none;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 4 11.5 8.5 8.5 0 1 1 21 11.5Z"/></svg> ส่งข้อความขอข้อมูลเพิ่มเข้าแชท</button>
          </div>
        </div>
      </div>

      <div id="ocz-pull-menu" class="ocz-pull-menu"></div>
      <div class="ocz-ftr">
        <div id="ocz-verify-bar" class="ocz-verify-bar"></div>
        <div id="ocz-toast" class="ocz-toast"></div>
        <div class="ocz-hairline-pill">
          <button id="ocz-btn-pull" type="button" title="ดึงข้อมูลจากแชทล่าสุดของลูกค้าคนนี้"><svg viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg> ดึงแชท</button>
          <button id="ocz-btn-copy" type="button" title="คัดลอกข้อความสรุป"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> คัดลอก</button>
          <button id="ocz-btn-popout" type="button" title="แยกเป็นหน้าต่างอิสระ (ลากออกนอกเบราว์เซอร์ได้)"><svg viewBox="0 0 24 24"><path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg> แยกจอ</button>
          <button id="ocz-btn-clear" class="del" type="button" title="ล้างข้อมูลทั้งหมด"><svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></svg> ล้าง</button>
        </div>
        <div class="ocz-ftr-btns">
          <button id="ocz-btn-send-admeta" class="ocz-btn-admeta" type="button">วางลง Admeta <svg viewBox="0 0 24 24"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg></button>
          <button id="ocz-btn-send-chat" class="ocz-btn-chat" type="button"><svg viewBox="0 0 24 24"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 4 11.5 8.5 8.5 0 1 1 21 11.5Z"/></svg> ส่งเข้าแชท</button>
        </div>
      </div>
    `;

    document.body.appendChild(panel);
    wirePanelEvents(panel);
    renderPanelBody();
  }

  function wirePanelEvents(panel) {
    const $ = (sel) => panel.querySelector(sel);
    wireLiveStateSync();

    // ลากย้ายหน้าต่างได้จากแถบหัว (เฉพาะตอนอยู่ในหน้า Zaapi)
    const hdr = $('.ocz-hdr');
    if (hdr && !isStandaloneMode) {
      hdr.style.cursor = 'move';
      let dragging = false;
      let startX = 0; let startY = 0; let startLeft = 0; let startTop = 0;
      hdr.addEventListener('mousedown', (e) => {
        if (e.button !== 0 || e.target.closest('button')) return;
        dragging = true;
        const r = panel.getBoundingClientRect();
        startX = e.clientX; startY = e.clientY;
        startLeft = r.left; startTop = r.top;
        panel.style.right = 'auto';
        panel.style.bottom = 'auto';
        panel.style.left = `${r.left}px`;
        panel.style.top = `${r.top}px`;
        panel.style.height = `${r.height}px`;
        if (document.body) document.body.style.userSelect = 'none';
      });
      document.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        const nextL = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, startLeft + (e.clientX - startX)));
        const nextT = Math.max(8, Math.min(window.innerHeight - 80, startTop + (e.clientY - startY)));
        panel.style.left = `${nextL}px`;
        panel.style.top = `${nextT}px`;
      });
      document.addEventListener('mouseup', () => {
        if (!dragging) return;
        dragging = false;
        if (document.body) document.body.style.userSelect = '';
      });
      hdr.addEventListener('dblclick', (e) => {
        if (e.target.closest('button')) return;
        panel.style.left = 'auto';
        panel.style.right = '12px';
        panel.style.top = '12px';
        panel.style.bottom = '12px';
        panel.style.height = 'auto';
      });
    }

    const hoverToggleBtn = $('#ocz-btn-hover-toggle');
    if (hoverToggleBtn) {
      hoverToggleBtn.onclick = (e) => {
        e.stopPropagation();
        settings.enableBubbleHoverPill = !settings.enableBubbleHoverPill;
        if (!settings.enableBubbleHoverPill && hoverPillEl) {
          hoverPillEl.style.display = 'none';
        }
        try {
          chrome.storage?.local?.get([SETTINGS_KEY], (res) => {
            const cur = (res && typeof res[SETTINGS_KEY] === 'object') ? res[SETTINGS_KEY] : {};
            chrome.storage.local.set({
              [SETTINGS_KEY]: { ...cur, enableBubbleHoverPill: settings.enableBubbleHoverPill }
            });
          });
        } catch (_) {}
        renderPanelBody();
        showToast(settings.enableBubbleHoverPill ? 'เปิดปุ่มลอยบนแชทแล้ว' : 'ปิดปุ่มลอยบนแชทแล้ว', 'ok', 1800);
      };
    }

    const popoutBtn = $('#ocz-btn-popout');
    const closeBtn = $('#ocz-btn-close');
    if (isStandaloneMode) {
      if (popoutBtn) popoutBtn.style.display = 'none';
      if (closeBtn) closeBtn.onclick = () => window.close();
    } else {
      if (popoutBtn) {
        popoutBtn.onclick = async () => {
          broadcastLiveState();
          try {
            await chrome.runtime.sendMessage({ type: 'OCZ_OPEN_POPOUT_WINDOW' });
            setPanelOpen(false);
          } catch (_) {
            showToast('เปิดหน้าต่างแยกไม่สำเร็จ', 'err');
          }
        };
      }
      if (closeBtn) closeBtn.onclick = () => setPanelOpen(false);
    }

    $('#ocz-btn-clear').onclick = () => {
      state = createEmptyState();
      broadcastLiveState();
      renderPanelBody();
      showToast('ล้างข้อมูลแล้ว', 'ok', 1800);
    };

    const pullFromLocalZaapi = () => {
      const custEntry = IHC.zaapi?.findLatestCustomerInfoEntry?.();
      const vatEntry = IHC.zaapi?.findLatestVatInfoEntry?.();
      if (!custEntry && !vatEntry) return { ok: false, error: 'ไม่พบข้อมูลจัดส่ง/VAT ในแชทนี้' };
      state = createEmptyState();
      if (custEntry?.text) state = parseShippingIntoState(custEntry.text, state);
      if (!state.hasVat && vatEntry?.text && vatEntry.el !== custEntry?.el) {
        state = parseVatIntoState(vatEntry.text, state);
      }
      broadcastLiveState();
      renderPanelBody();
      return { ok: true, state };
    };

    const pullMenu = $('#ocz-pull-menu');
    const closePullMenu = () => {
      if (pullMenu) pullMenu.style.display = 'none';
      IHC.zaapi?.clearHighlightedBubble?.();
    };

    const applyPickedMessage = (msgItem) => {
      if (!msgItem || !msgItem.text) return;
      if (msgItem.kind === 'vat') {
        state = parseVatIntoState(msgItem.text, state);
      } else {
        state = parseShippingIntoState(msgItem.text, state);
      }
      broadcastLiveState();
      renderPanelBody();
      const iss = validatePanelState(state);
      showToast(iss.length > 0 ? `ดึงข้อมูลแล้ว (เช็กเพิ่ม ${iss.length} จุด)` : '✓ ดึงและเรียงข้อมูลเรียบร้อยแล้ว', iss.length > 0 ? 'warn' : 'ok');
    };

    $('#ocz-btn-pull').onclick = async (e) => {
      e.stopPropagation();
      if (!pullMenu) return;
      if (pullMenu.style.display === 'flex') {
        closePullMenu();
        return;
      }

      let items = [];
      if (isStandaloneMode) {
        try {
          const resp = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'OCZ_LIST_ZAAPI_MESSAGES' }, (r) => resolve(r || { ok: false, items: [] }));
          });
          if (resp?.ok && Array.isArray(resp.items)) items = resp.items;
        } catch (_) {}
      } else {
        items = collectSelectableChatMessages();
      }

      pullMenu.innerHTML = `
        <div class="ocz-pull-hdr">
          <span>เลือกข้อความในแชทที่จะดึง (${items.length})</span>
          <button type="button" id="ocz-pull-close" style="border:none;background:transparent;color:#71717a;font-size:14px;cursor:pointer;padding:0 3px;">×</button>
        </div>
        <button type="button" class="ocz-pull-item" data-auto="1" style="background:rgba(0,113,227,0.06);">
          <div class="ocz-pull-item-top">
            <span style="font-size:11.5px;font-weight:800;color:#0071e3;">ดึงอัตโนมัติ (ข้อความล่าสุด)</span>
            <span class="ocz-pull-tag ship">อัตโนมัติ</span>
          </div>
        </button>
      `;

      if (items.length === 0) {
        const empty = document.createElement('div');
        empty.style.cssText = 'padding:10px;text-align:center;font-size:11.5px;color:#71717a;';
        empty.textContent = 'ไม่พบข้อความที่อยู่ / ใบกำกับภาษีในแชทนี้';
        pullMenu.appendChild(empty);
      } else {
        items.forEach((it, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ocz-pull-item';
          btn.innerHTML = `
            <div class="ocz-pull-item-top">
              <span style="font-size:10.5px;font-weight:700;color:#71717a;">ข้อความ #${idx + 1}</span>
              <span class="ocz-pull-tag ${it.tagClass || 'ship'}">${escapeHtml(it.tag || 'จัดส่ง')}</span>
            </div>
            <div class="ocz-pull-preview">${escapeHtml(it.preview || '')}</div>
          `;
          btn.addEventListener('mouseenter', () => {
            if (it.el) IHC.zaapi?.highlightBubbleElement?.(it.el);
          });
          btn.addEventListener('mouseleave', () => {
            IHC.zaapi?.clearHighlightedBubble?.();
          });
          btn.onclick = () => {
            closePullMenu();
            applyPickedMessage(it);
          };
          pullMenu.appendChild(btn);
        });
      }

      const closeBtnEl = pullMenu.querySelector('#ocz-pull-close');
      if (closeBtnEl) closeBtnEl.onclick = closePullMenu;

      const autoBtn = pullMenu.querySelector('[data-auto="1"]');
      if (autoBtn) {
        autoBtn.onclick = async () => {
          closePullMenu();
          if (isStandaloneMode) {
            showToast('กำลังดึงจากแท็บ Zaapi...', 'ok', 2000);
            try {
              const resp = await new Promise((resolve) => {
                chrome.runtime.sendMessage({ type: 'OCZ_PULL_FROM_ZAAPI' }, (r) => resolve(r || { ok: false }));
              });
              if (resp?.ok && resp.state) {
                state = { ...createEmptyState(), ...resp.state };
                renderPanelBody();
                const iss = validatePanelState(state);
                showToast(iss.length > 0 ? `ดึงข้อมูลแล้ว (เช็กเพิ่ม ${iss.length} จุด)` : '✓ ดึงและเรียงข้อมูลเรียบร้อยแล้ว', iss.length > 0 ? 'warn' : 'ok');
              } else {
                showToast(resp?.error || 'ไม่พบข้อมูลในแท็บ Zaapi', 'warn');
              }
            } catch (_) {
              showToast('เชื่อมต่อแท็บ Zaapi ไม่สำเร็จ', 'err');
            }
            return;
          }
          const res = pullFromLocalZaapi();
          if (!res.ok) return showToast(res.error, 'warn');
          const iss = validatePanelState(state);
          showToast(iss.length > 0 ? `ดึงข้อมูลแล้ว (เช็กเพิ่ม ${iss.length} จุด)` : '✓ ดึงและเรียงข้อมูลเรียบร้อยแล้ว', iss.length > 0 ? 'warn' : 'ok');
        };
      }

      pullMenu.style.display = 'flex';
    };

    panel.addEventListener('click', (e) => {
      if (pullMenu && pullMenu.style.display === 'flex' && !pullMenu.contains(e.target) && !e.target.closest('#ocz-btn-pull')) {
        closePullMenu();
      }
    });

    panel.querySelectorAll('[data-dmode]').forEach(btn => {
      btn.onclick = () => {
        state.deliveryMode = btn.dataset.dmode;
        broadcastLiveState();
        renderPanelBody();
      };
    });
    panel.querySelectorAll('[data-shirt]').forEach(btn => {
      btn.onclick = () => {
        state.shirtSize = btn.dataset.shirt;
        broadcastLiveState();
        renderPanelBody();
      };
    });
    panel.querySelectorAll('[data-vtype]').forEach(btn => {
      btn.onclick = () => {
        state.vatIsJuristic = btn.dataset.vtype === 'juristic';
        if (!state.vatIsJuristic) state.vatBranch = '';
        broadcastLiveState();
        renderPanelBody();
      };
    });

    const bindInput = (sel, key, transform = (v) => v) => {
      const el = $(sel);
      if (!el) return;
      el.addEventListener('input', () => {
        state[key] = transform(el.value);
        if (key === 'postalCode') {
          state.tambon = ''; state.amphoe = ''; state.province = '';
        }
        if (key === 'vatPostalCode') {
          state.vatTambon = ''; state.vatAmphoe = ''; state.vatProvince = '';
        }
        broadcastLiveState();
        renderPanelBody();
      });
    };
    bindInput('#ocz-name', 'name');
    bindInput('#ocz-phone', 'phone', digits);
    bindInput('#ocz-street', 'street');
    bindInput('#ocz-zip', 'postalCode', digits);
    bindInput('#ocz-pickup-note', 'pickupNote');
    bindInput('#ocz-vat-taxid', 'vatTaxId', digits);
    bindInput('#ocz-vat-name', 'vatName');
    bindInput('#ocz-vat-branch', 'vatBranch');
    bindInput('#ocz-vat-street', 'vatStreet');
    bindInput('#ocz-vat-zip', 'vatPostalCode', digits);
    bindInput('#ocz-vat-phone', 'vatPhone', digits);
    bindInput('#ocz-vat-email', 'vatEmail');

    $('#ocz-pickup-branch').addEventListener('change', (e) => {
      state.pickupBranch = e.target.value;
      broadcastLiveState();
      renderPanelBody();
    });
    $('#ocz-tambon').addEventListener('change', (e) => {
      const [t = '', a = '', p = ''] = String(e.target.value || '').split('|');
      state.tambon = t; state.amphoe = a; state.province = p;
      broadcastLiveState();
      renderPanelBody();
    });
    $('#ocz-vat-tambon').addEventListener('change', (e) => {
      const [t = '', a = '', p = ''] = String(e.target.value || '').split('|');
      state.vatTambon = t; state.vatAmphoe = a; state.vatProvince = p;
      broadcastLiveState();
      renderPanelBody();
    });
    $('#ocz-has-vat').addEventListener('change', (e) => {
      state.hasVat = Boolean(e.target.checked);
      broadcastLiveState();
      renderPanelBody();
    });

    const sendTextToZaapi = async (text, okMsg) => {
      if (isStandaloneMode) {
        try {
          const resp = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'OCZ_INSERT_INTO_ZAAPI', text }, (r) => resolve(r || { ok: false }));
          });
          if (resp?.ok) return showToast(okMsg, 'ok');
        } catch (_) {}
        await copyText(text);
        return showToast('✓ คัดลอกข้อความแล้ว (ไม่พบช่องพิมพ์ Zaapi)', 'ok');
      }
      const inserted = insertIntoZaapiComposer(text);
      if (inserted) showToast(okMsg, 'ok');
      else {
        await copyText(text);
        showToast('✓ คัดลอกข้อความแล้ว', 'ok');
      }
    };

    const fixEmailBtn = $('#ocz-btn-fix-email');
    if (fixEmailBtn) {
      fixEmailBtn.onclick = () => {
        const suggested = fixEmailBtn.dataset.suggested || '';
        if (!suggested) return;
        state.vatEmail = suggested;
        broadcastLiveState();
        renderPanelBody();
        showToast(`✓ แก้อีเมลเป็น ${suggested} แล้ว`, 'ok', 2400);
      };
    }

    $('#ocz-btn-ask-missing').onclick = async () => {
      const reply = buildMissingInfoReply(validatePanelState(state));
      if (!reply) return;
      await sendTextToZaapi(reply, '✓ วางข้อความขอข้อมูลเพิ่มลงช่องแชทแล้ว');
    };

    $('#ocz-btn-send-chat').onclick = async () => {
      const text = formatPanelSummaryText(state);
      if (!text) return showToast('ยังไม่มีข้อมูลสำหรับส่ง', 'warn');
      await sendTextToZaapi(text, '✓ วางสรุปข้อมูลลงช่องแชท Zaapi แล้ว');
    };

    $('#ocz-btn-copy').onclick = async () => {
      const text = formatPanelSummaryText(state);
      if (!text) return showToast('ยังไม่มีข้อมูลสำหรับคัดลอก', 'warn');
      const ok = await copyText(text);
      showToast(ok ? '✓ คัดลอกข้อความสรุปแล้ว' : 'คัดลอกไม่สำเร็จ', ok ? 'ok' : 'err');
    };

    let verifyTimer = null;
    const showPasteVerification = (resp) => {
      const bar = $('#ocz-verify-bar');
      if (!bar) return;
      clearTimeout(verifyTimer);
      const v = resp?.verification;
      if (!v) {
        bar.style.display = 'none';
        return;
      }
      const chip = (ok, label, warnOnly = false) => {
        const cls = ok ? 'ok' : (warnOnly ? 'warn' : 'err');
        const icon = ok ? '✓' : '⚠';
        return `<span class="ocz-vchip ${cls}">${icon} ${escapeHtml(label)}</span>`;
      };
      const chips = [
        chip(v.name, 'ชื่อ'),
        chip(v.phone, 'เบอร์')
      ];
      if (v.mode === 'pickup') {
        chips.push(chip(true, 'รับสาขา'));
      } else {
        chips.push(chip(v.address, 'ที่อยู่'));
        chips.push(chip(v.postal, 'ตำบล/ปณ.', true));
      }
      if (v.vatRequested) {
        const vatOk = v.vatFilled && v.vatIssueCount === 0;
        const vatLabel = !v.vatFilled
          ? 'VAT ไม่สำเร็จ'
          : (v.vatIssueCount > 0 ? `VAT (เช็ก ${v.vatIssueCount})` : (v.vatRdFound ? 'VAT (RD)' : 'VAT'));
        chips.push(chip(vatOk, vatLabel, v.vatFilled));
      }
      bar.innerHTML = `${chips.join('')}<button type="button" id="ocz-verify-close" style="margin-left:auto;border:none;background:transparent;color:#71717a;font-size:13px;cursor:pointer;padding:0 2px;">×</button>`;
      bar.style.display = 'flex';
      const closeV = bar.querySelector('#ocz-verify-close');
      if (closeV) closeV.onclick = () => { bar.style.display = 'none'; };
      verifyTimer = setTimeout(() => { bar.style.display = 'none'; }, 9000);
    };

    $('#ocz-btn-send-admeta').onclick = async () => {
      const payload = buildAdmetaPayload(state);
      if (!payload.name && !payload.phone && !payload.address && !payload.vat?.hasVat) {
        return showToast('กรุณาดึงข้อมูลหรือกรอกข้อมูลก่อนวาง Admeta', 'warn');
      }
      await copyText(payload.formattedText || '');
      try {
        const storageKey = IHC.STORAGE_KEYS?.COPIED_CUSTOMER_FOR_ADMETA || 'oczCopiedCustomerForAdmeta';
        await chrome.storage?.local?.set({ [storageKey]: { ...payload, copiedAt: Date.now() } });
      } catch (_) {}

      const mode = state.deliveryMode === 'pickup' ? 'pickup' : 'all';
      showToast('กำลังส่งข้อมูลไปวางหน้า Admeta...', 'ok', 5000);
      try {
        const resp = await new Promise((resolve) => {
          chrome.runtime.sendMessage(
            { type: 'OCZ_PASTE_CUSTOMER_TO_OPEN_ADMETA', customer: payload, mode },
            (r) => resolve(chrome.runtime?.lastError ? { ok: false, error: chrome.runtime.lastError.message } : (r || { ok: false }))
          );
        });
        if (resp?.ok) {
          showPasteVerification(resp);
          const allIssues = [...(resp.issues || []), ...(resp.vatIssues || [])];
          if (allIssues.length > 0) {
            showToast(`วางแล้ว (⚠ เช็ก ${allIssues.length} ช่องบน Admeta)`, 'warn', 5000);
          } else {
            showToast(resp.vatFilled ? '✓ วางข้อมูลลูกค้า + VAT ลง Admeta เรียบร้อย!' : '✓ วางข้อมูลลูกค้าลง Admeta เรียบร้อย!', 'ok');
          }
        } else {
          showToast(resp?.error || 'วางลง Admeta ไม่สำเร็จ (คัดลอกไว้ให้แล้ว)', 'warn', 4500);
        }
      } catch (_) {
        showToast('คัดลอกไว้ให้แล้ว (กดวางที่หน้า Admeta ได้เลย)', 'warn');
      }
    };
  }

  function ensureEdgeTab() {
    injectStyles();
    let tab = document.getElementById(EDGE_TAB_ID);
    if (!tab) {
      tab = document.createElement('button');
      tab.id = EDGE_TAB_ID;
      tab.type = 'button';
      tab.title = 'เปิดแผงข้าง One Click Zaapi';
      tab.textContent = 'Zaapi ◀';
      tab.onclick = () => setPanelOpen(true);
      document.body.appendChild(tab);
    }
    try {
      chrome.storage?.local?.get('ocBgUpdateBadgeCache', (d) => {
        const c = d?.ocBgUpdateBadgeCache;
        if (c && c.hasUpdate && c.remoteVersion) {
          tab.textContent = `⬆ v${c.remoteVersion} • Zaapi ◀`;
          tab.style.background = 'linear-gradient(180deg, #d97706 0%, #b45309 100%)';
        }
      });
    } catch (_) {}
    return tab;
  }

  function setPanelOpen(open) {
    try { localStorage.setItem(OPEN_STATE_KEY, open ? '1' : '0'); } catch (_) {}
    const tab = ensureEdgeTab();
    if (open) {
      buildPanelDom();
      const panel = document.getElementById(PANEL_ID);
      if (panel) panel.style.display = 'flex';
      if (tab) tab.style.display = 'none';
      renderPanelBody();
    } else {
      const panel = document.getElementById(PANEL_ID);
      if (panel) panel.style.display = 'none';
      if (tab) tab.style.display = 'flex';
    }
  }

  // ==================== 3-Button Hover Pill (+ จัดส่ง / + ใบกำกับภาษี / คัดลอก) ====================
  const NON_CUSTOMER_BUBBLE_RE =
    /(?:ยอดรวมสุทธิ|เลขที่จัดสเป[กค]|รายการปรับแต่ง\s*:|สเป[กค]\s*จัดประกอบ|ดูรูปภาพอุปกรณ์และสเป[กค]|เปิด\s*Admeta|admeta\.me\/|การรับประกัน\s*I\s*HAVE\s*CPU|เงื่อนไข\s*นอก\s*ประกัน|รบกวนลูกค้าแจ้งข้อมูลจัดส่ง|ซื้อเครื่องประกอบแจ้งไซ|ออกใบกำกับภาษีรบกวนแจ้ง|กรณีต้องการจัดส่งด่วน|แอดมินรบกวนขอโลเคชั่น|วิธีแชร์โลเคชั่น|ถ่ายคลิปวิดีโอ|หากมารับเอง\s*\*?ต้องรอสาขา|ขอบคุณที่ใช้บริการ|บ้านเลขที่\s*,\s*หมู่|เพิ่มที่อยู่\s*สำหรับลูกค้ารายนี้|ทิกเก็ตนี้ถูกปิดแล้ว|เปิดทิกเก็ตอีกครั้ง|สร้างทิกเก็ตใหม่|ดูทิกเก็ตก่อนหน้า|มอบหมายทิกเก็ต|ข้อความไม่รองรับโดย\s*API)/i;

  function hasValidThaiPostalCode(txt) {
    const matches = String(txt || '').match(/(?:^|[^\d])(\d{5})(?!\d)/g);
    if (!matches) return false;
    const db = IHC.thaiAddressDb;
    for (const m of matches) {
      const zip = m.replace(/\D/g, '');
      if (zip.length !== 5) continue;
      if (db && typeof db.lookupByPostalCode === 'function') {
        if ((db.lookupByPostalCode(zip) || []).length > 0) return true;
      } else if (/^(?:1[0-8]|2[0-7]|3[0-9]|4[0-9]|5[0-8]|6[0-7]|7[0-7]|8[0-6]|9[0-6])\d{3}$/.test(zip)) {
        return true;
      }
    }
    return false;
  }

  function isActionableBubbleText(txt) {
    const clean = normalizeThai(txt || '').trim();
    if (clean.length < 6 || clean.length > 1600) return false;
    if (NON_CUSTOMER_BUBBLE_RE.test(clean)) return false;
    if (/^(?:DEC|NOV|OCT|SEP|AUG|JUL|JUN|MAY|APR|MAR|FEB|JAN)\d{2}[A-Z0-9-]*\s/i.test(clean)) return false;

    const phone = extractPhoneNumber(clean);
    const email = extractEmailAddress(clean);
    const hasTax13 = clean.split('\n').some(line => /(?:^|[^\d])\d(?:[ \t-]?\d){12}(?!\d)/.test(line));
    const hasRealZip = hasValidThaiPostalCode(clean);

    // ปฏิเสธข้อความคุย/ถามทั่วไปที่ไม่มีข้อมูลจริง (เช่น "ไม่เอาใบกำกับภาษีครับ", "รับเองที่สาขาได้ไหมครับ")
    if (!phone && !email && !hasTax13 && !hasRealZip) {
      if (/ไม่(?:เอา|รับ|ออก|ต้องการ)\s*ใบกำกับภาษี/i.test(clean)) return false;
      if (/(?:ไหม|มั้ย|ได้ไหม|ได้มั้ย|หรือเปล่า|รึเปล่า|หรอ|เหรอ|กี่วัน|เท่าไหร่|\?)\s*(?:ครับ|ค่ะ|คะ|คับ)?\s*$/i.test(clean)) {
        return false;
      }
    }

    // 1) ข้อมูล VAT ชัดเจน: เลขผู้เสียภาษี 13 หลัก หรือ อีเมล
    if (hasTax13 || email) return true;

    // 2) นิติบุคคล/บริษัท พร้อมที่อยู่หรือเบอร์หรือหัวข้อใบกำกับภาษี (ไม่จับคำว่า "บริษัท" ลอยๆ ในประโยคคุยทั่วไป)
    const hasCompanyEntity = /(?:บริษัท\s+[ก-๙A-Za-z0-9]|หจก\.?\s*[ก-๙A-Za-z0-9]|ห้างหุ้นส่วน\s+[ก-๙A-Za-z0-9]|สำนักงานใหญ่)/i.test(clean);
    const addrCueCount = [
      /(?:บ้านเลขที่|\b\d+\/\d+\b|\b\d+\s*ม\.?\s*\d)/i,
      /(?:หมู่(?:ที่)?\s*\d|ม\.\s*\d)/i,
      /(?:ซอย|ซ\.|ถนน|ถ\.|อาคาร|คอนโด|ชั้น\s*\d)/i,
      /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.)/i,
      /(?:จังหวัด|จ\.|กรุงเทพ|กทม\.?)/i
    ].filter(re => re.test(clean)).length;

    if (hasCompanyEntity && (hasRealZip || phone || addrCueCount >= 1 || /ใบกำกับภาษี|\bVAT\b/i.test(clean))) {
      return true;
    }

    // 3) ที่อยู่จัดส่งจริง: รหัส ปณ. จริงในไทย + คำบอกที่อยู่/เบอร์/หลายบรรทัด หรือมีคำบอกที่อยู่ >= 2 จุด
    if (hasRealZip && (addrCueCount >= 1 || Boolean(phone) || clean.split('\n').filter(l => trim(l)).length >= 2)) {
      return true;
    }
    if (addrCueCount >= 2) return true;

    // 4) รับหน้าร้าน: มีเบอร์โทร + ชื่อสาขา/คำว่ารับหน้าร้าน
    const hasBranchCue = Boolean(matchBranchFromText(clean)) || /(?:รับ(?:สินค้า)?(?:เอง)?(?:ที่)?สาขา|รับหน้าร้าน|สาขา\s*[ก-๙])/i.test(clean);
    if (phone && hasBranchCue) return true;

    // 5) ชื่อลูกค้า + เบอร์โทร (ต้องมีคำว่า ชื่อ/ผู้รับ/ลูกค้า หรือมีข้อความชื่อคนคู่กับเบอร์ ไม่ใช่แค่เบอร์ลอยๆ)
    if (phone) {
      const withoutPhone = clean.replace(/(?:\+?66|0)[\d\s-]{8,13}/g, '').replace(/(?:เบอร์(?:โทร(?:ศัพท์)?|ติดต่อ)?|โทร\.?|Tel\.?)\s*[:：]?/gi, '').trim();
      const hasNameLabel = /(?:ชื่อ|ผู้รับ|ลูกค้า)/i.test(clean);
      const hasPersonText = /[ก-๙A-Za-z]{2,}/.test(withoutPhone) && withoutPhone.length >= 4 && withoutPhone.length <= 160;
      if (hasNameLabel || hasPersonText) return true;
    }

    return false;
  }

  function ensureHoverPill() {
    if (hoverWired) return;
    hoverWired = true;

    const pill = document.createElement('div');
    pill.id = HOVER_PILL_ID;
    pill.style.cssText = `
      position: fixed; top: -999px; left: -999px; z-index: 2147483639;
      display: none; align-items: stretch; padding: 0; overflow: hidden;
      border-radius: 999px; background: rgba(255, 255, 255, 0.78);
      backdrop-filter: blur(22px) saturate(190%); -webkit-backdrop-filter: blur(22px) saturate(190%);
      border: 1px solid rgba(0, 0, 0, 0.10); box-shadow: 0 4px 14px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.92);
      font-family: 'LINE Seed Sans TH', -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
    `;
    pill.innerHTML = `
      <button type="button" data-h="shipping" style="border:none;border-right:1px solid rgba(0,0,0,0.07);background:transparent;color:#0071e3;padding:3px 8px;font-size:10px;font-weight:700;cursor:pointer;white-space:nowrap;line-height:1.3;">+ จัดส่ง</button>
      <button type="button" data-h="vat" style="border:none;border-right:1px solid rgba(0,0,0,0.07);background:transparent;color:#6d28d9;padding:3px 8px;font-size:10px;font-weight:700;cursor:pointer;white-space:nowrap;line-height:1.3;">+ ใบกำกับภาษี</button>
      <button type="button" data-h="copy" title="สรุปข้อความด่วนลง Clipboard" style="display:inline-flex;align-items:center;gap:3px;border:none;background:transparent;color:#047857;padding:3px 8px;font-size:10px;font-weight:700;cursor:pointer;white-space:nowrap;line-height:1.3;"><svg viewBox="0 0 24 24" style="width:10.5px;height:10.5px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>คัดลอก</span></button>
    `;
    const pillHoverBg = {
      shipping: 'rgba(0, 113, 227, 0.11)',
      vat: 'rgba(109, 40, 217, 0.10)',
      copy: 'rgba(4, 120, 87, 0.10)'
    };
    const pillBaseColor = {
      shipping: '#0071e3',
      vat: '#6d28d9',
      copy: '#047857'
    };
    pill.querySelectorAll('button[data-h]').forEach(b => {
      b.addEventListener('mouseenter', () => { b.style.background = pillHoverBg[b.dataset.h] || 'rgba(24, 24, 27, 0.08)'; });
      b.addEventListener('mouseleave', () => { b.style.background = 'transparent'; b.style.color = pillBaseColor[b.dataset.h] || '#18181b'; });
    });
    pill.addEventListener('mouseenter', () => clearTimeout(hoverHideTimer));
    pill.addEventListener('mouseleave', () => {
      hoverHideTimer = setTimeout(() => { pill.style.display = 'none'; }, 180);
    });
    pill.querySelectorAll('button[data-h]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!hoverTargetEl) return;
        const txt = normalizeThai(hoverTargetEl.innerText || '').trim();
        if (!txt) return;

        if (btn.dataset.h === 'copy') {
          const res = quickSummarizeBubbleText(txt);
          if (!res.text) return;
          const ok = await copyText(res.text);
          clearTimeout(hoverHideTimer);
          const origHtml = btn.innerHTML;
          const origColor = btn.style.color;
          if (ok) {
            btn.style.color = res.shortWarn ? '#b45309' : '#047857';
            btn.textContent = res.shortWarn ? `✓ คัดลอก (เช็ก ${res.shortWarn})` : '✓ คัดลอกแล้ว';
          } else {
            btn.style.color = '#dc2626';
            btn.textContent = 'คัดลอกไม่สำเร็จ';
          }
          setTimeout(() => {
            btn.innerHTML = origHtml;
            btn.style.color = origColor || '#18181b';
          }, res.shortWarn ? 2200 : 1400);
          return;
        }

        let popoutOpen = false;
        try {
          const resp = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'OCZ_IS_POPOUT_OPEN' }, (r) => resolve(r || { open: false }));
          });
          popoutOpen = Boolean(resp?.open);
        } catch (_) {}

        if (btn.dataset.h === 'shipping') {
          state = parseShippingIntoState(txt, state);
          broadcastLiveState();
          if (!popoutOpen) {
            setPanelOpen(true);
            showToast('✓ ดึงเข้าส่วน "ข้อมูลจัดส่ง" แล้ว', 'ok', 2200);
          }
        } else {
          state = parseVatIntoState(txt, state);
          broadcastLiveState();
          if (!popoutOpen) {
            setPanelOpen(true);
            showToast('✓ ดึงเข้าส่วน "ใบกำกับภาษี" แล้ว', 'ok', 2200);
          }
        }

        if (!popoutOpen) {
          renderPanelBody();
          pill.style.display = 'none';
        } else {
          const orig = btn.textContent;
          btn.textContent = '✓ ส่งแล้ว';
          setTimeout(() => {
            btn.textContent = orig;
            pill.style.display = 'none';
          }, 700);
        }
      });
    });

    document.body.appendChild(pill);
    hoverPillEl = pill;

    document.addEventListener('mouseover', (e) => {
      if (!settings.enableBubbleHoverPill || !IHC.zaapi?.isChatPage?.()) return;
      if (e.target.closest(`#${PANEL_ID}, #${EDGE_TAB_ID}, #${HOVER_PILL_ID}`)) return;
      const root = IHC.zaapi?.getActiveChatRoot?.();
      if (root && !root.contains(e.target)) return;

      let cur = e.target;
      let hit = null;
      for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
        const r = cur.getBoundingClientRect();
        if (r.width >= 100 && r.width <= window.innerWidth * 0.72 && r.height >= 24 && r.height <= 650) {
          const txt = cur.innerText || '';
          if (isActionableBubbleText(txt)) {
            hit = cur;
            break;
          }
        }
        cur = cur.parentElement;
      }
      if (!hit) return;

      // ถ้ากล่องข้อความนี้อยู่ภายในกล่องสรุปสเปก/ออเดอร์ของแอดมิน หรือเทมเพลตแอดมิน ให้ซ่อนปุ่มลอย
      let checkAnc = hit.parentElement;
      for (let up = 0; up < 3 && checkAnc && checkAnc !== document.body; up++, checkAnc = checkAnc.parentElement) {
        const ar = checkAnc.getBoundingClientRect();
        if (ar.height > 950 || ar.width > window.innerWidth * 0.78) break;
        const ancTxt = normalizeThai(checkAnc.innerText || '');
        if (ancTxt.length <= 2800 && NON_CUSTOMER_BUBBLE_RE.test(ancTxt)) {
          return;
        }
      }

      // ถ้าเมาส์เลื่อนออกจากตัวข้อความไปโดนกล่องแม่ที่หุ้มอยู่ (เช่น ช่องว่างรอบบับเบิล หรือแถว "เพิ่มที่อยู่")
      // ระหว่างกำลังเลื่อนไปกดปุ่มลอย ให้ล็อกตำแหน่งเดิมไว้ ไม่ให้ปุ่มกระโดดหนีเมาส์
      if (
        pill.style.display !== 'none' &&
        hoverTargetEl &&
        hoverTargetEl.isConnected &&
        hit !== hoverTargetEl &&
        hit.contains(hoverTargetEl)
      ) {
        clearTimeout(hoverHideTimer);
        return;
      }

      // หาก hit เป็นกล่องแถวชั้นนอกที่มีกล่องข้อความย่อยข้างใน ให้เจาะลงไปจับกล่องข้อความจริงที่เล็กที่สุด
      let refined = hit;
      for (let depth = 0; depth < 4; depth++) {
        const actionableChildren = Array.from(refined.children || []).filter((ch) => {
          const cr = ch.getBoundingClientRect();
          return cr.width >= 100 && cr.height >= 24 && isActionableBubbleText(ch.innerText || '');
        });
        if (actionableChildren.length === 1) {
          refined = actionableChildren[0];
        } else {
          break;
        }
      }
      hit = refined;

      clearTimeout(hoverHideTimer);
      if (pill.style.display !== 'none' && hoverTargetEl === hit) return;

      hoverTargetEl = hit;
      const r = hit.getBoundingClientRect();
      // วางไว้มุมซ้ายล่างของกล่องข้อความนั้นๆ แบบชิดขอบ ไม่ให้มีช่องว่างจนปุ่มกระโดดหนี
      const pillW = 208;
      const placeBelow = r.bottom + 26 < window.innerHeight - 60;
      pill.style.top = `${placeBelow ? (r.bottom + 1) : Math.max(8, r.top - 25)}px`;
      pill.style.left = `${Math.max(8, Math.min(window.innerWidth - pillW - 12, r.left))}px`;
      pill.style.display = 'inline-flex';
    }, true);
  }

  function removeAllUi() {
    document.getElementById(PANEL_ID)?.remove();
    document.getElementById(EDGE_TAB_ID)?.remove();
    if (hoverPillEl) hoverPillEl.style.display = 'none';
  }

  function initSettingsListener() {
    if (settingsWired) return;
    settingsWired = true;
    const apply = (raw) => {
      const s = raw && typeof raw === 'object' ? raw : {};
      settings.enableSidePanel = s.enableShippingForm !== undefined ? Boolean(s.enableShippingForm) : true;
      settings.enableBubbleHoverPill = s.enableBubbleHoverPill !== undefined ? Boolean(s.enableBubbleHoverPill) : true;
      if (!settings.enableBubbleHoverPill && hoverPillEl) {
        hoverPillEl.style.display = 'none';
      }
      renderPanelBody();
      syncPage();
    };
    try {
      chrome.storage?.local?.get([SETTINGS_KEY], (res) => apply(res?.[SETTINGS_KEY]));
      chrome.storage?.onChanged?.addListener((changes, area) => {
        if (area === 'local' && Object.prototype.hasOwnProperty.call(changes, SETTINGS_KEY)) {
          apply(changes[SETTINGS_KEY].newValue);
        }
      });
    } catch (_) {}
  }

  function wireZaapiRelayListener() {
    if (zaapiRelayWired || isStandaloneMode) return;
    zaapiRelayWired = true;
    try {
      chrome.runtime?.onMessage?.addListener((msg, _sender, sendResponse) => {
        if (!msg || typeof msg.type !== 'string') return false;
        if (msg.type === 'OCZ_PULL_FROM_ZAAPI') {
          const custEntry = IHC.zaapi?.findLatestCustomerInfoEntry?.();
          const vatEntry = IHC.zaapi?.findLatestVatInfoEntry?.();
          if (!custEntry && !vatEntry) {
            sendResponse({ ok: false, error: 'ไม่พบข้อมูลจัดส่ง/VAT ในแชทนี้' });
            return false;
          }
          state = createEmptyState();
          if (custEntry?.text) state = parseShippingIntoState(custEntry.text, state);
          if (!state.hasVat && vatEntry?.text && vatEntry.el !== custEntry?.el) {
            state = parseVatIntoState(vatEntry.text, state);
          }
          broadcastLiveState();
          renderPanelBody();
          sendResponse({ ok: true, state });
          return false;
        }
        if (msg.type === 'OCZ_LIST_ZAAPI_MESSAGES') {
          const list = collectSelectableChatMessages().map(({ text, preview, kind, tag, tagClass }) => ({
            text, preview, kind, tag, tagClass
          }));
          sendResponse({ ok: true, items: list });
          return false;
        }
        if (msg.type === 'OCZ_INSERT_INTO_ZAAPI') {
          const ok = insertIntoZaapiComposer(String(msg.text || ''));
          sendResponse({ ok });
          return false;
        }
        return false;
      });
    } catch (_) {}
  }

  function mountStandaloneWindow() {
    isStandaloneMode = true;
    wireLiveStateSync();
    buildPanelDom();
    try {
      chrome.storage?.local?.get(LIVE_STATE_KEY, (d) => {
        const saved = d?.[LIVE_STATE_KEY]?.state;
        if (saved && typeof saved === 'object') {
          state = { ...createEmptyState(), ...saved };
          renderPanelBody();
        }
      });
    } catch (_) {}
  }

  function syncPage() {
    initSettingsListener();
    wireZaapiRelayListener();
    if (!IHC.zaapi?.isChatPage?.() || !settings.enableSidePanel) {
      removeAllUi();
      return;
    }

    // สลับแชทใหม่ → เคลียร์ข้อมูลเก่าออกทันที (กันข้อมูลปนข้ามลูกค้า 100%)
    const currentKey = getCurrentChatKey();
    if (lastChatKey && currentKey && currentKey !== lastChatKey) {
      state = createEmptyState();
      broadcastLiveState();
      renderPanelBody();
    }
    lastChatKey = currentKey;

    ensureHoverPill();
    let shouldOpen = false;
    try { shouldOpen = localStorage.getItem(OPEN_STATE_KEY) === '1'; } catch (_) {}
    if (!document.getElementById(PANEL_ID) && !document.getElementById(EDGE_TAB_ID)) {
      setPanelOpen(shouldOpen);
    }
  }

  IHC.sidePanel = {
    resolveThaiAddressWithDb,
    createEmptyState,
    parseShippingIntoState,
    parseVatIntoState,
    validatePanelState,
    detectEmailTypo,
    buildMissingInfoReply,
    formatPanelSummaryText,
    quickSummarizeBubbleText,
    isActionableBubbleText,
    buildAdmetaPayload,
    setPanelOpen,
    mountStandaloneWindow,
    syncPage
  };
})();
