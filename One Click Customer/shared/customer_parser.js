// ==================== One Click Customer Shared Parser ====================
(function (global) {
  'use strict';

  const STORAGE_KEY_COPIED_CUSTOMER = 'occCopiedCustomer';

  function normalizeThai(str) {
    return String(str || '')
      .normalize('NFC')
      .replace(/\u0E4D\s*\u0E32/g, '\u0E33')
      .replace(/\u0E32\s*\u0E4D/g, '\u0E33');
  }

  function escapeHtml(str) {
    return normalizeThai(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const PHONE_TEN_DIGIT_PATTERN = '0\\d{9}|0\\d{2}[-\\s]\\d{3}[-\\s]\\d{4}|0\\d{2}[-\\s]\\d{7}|0[2-9][-\\s]\\d{4}[-\\s]\\d{4}';
  const PHONE_NINE_DIGIT_PATTERN = '02[-\\s]\\d{3}[-\\s]\\d{4}|02\\d{7}|0[3457]\\d[-\\s]\\d{3}[-\\s]\\d{3}|0[3457]\\d{7}';
  const PHONE_CORE_PATTERN = `${PHONE_TEN_DIGIT_PATTERN}|${PHONE_NINE_DIGIT_PATTERN}`;
  const PHONE_TEN_DIGIT_REGEX = new RegExp(`(?:^|[^\\dA-Za-z-])(${PHONE_TEN_DIGIT_PATTERN})(?!\\d)`);
  const PHONE_REGEX = new RegExp(`(?:^|[^\\dA-Za-z-])(${PHONE_CORE_PATTERN})(?!\\d)`);
  const PHONE_REGEX_GLOBAL = new RegExp(`(?:^|[^\\dA-Za-z-])(${PHONE_CORE_PATTERN})(?!\\d)`, 'g');
  const PHONE_LABEL_STRIP_REGEX = new RegExp(
    `(?:เบอร์โทรศัพท์|เบอร์โทร\\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\\.?|มือถือ|Tel\\.?|Phone)\\s*:?\\s*(?:${PHONE_CORE_PATTERN})(?!\\d)`,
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

  function stripPhoneFromText(text) {
    return normalizeThai(text || '')
      .replace(PHONE_LABEL_STRIP_REGEX, ' ')
      .replace(PHONE_REGEX_GLOBAL, (full, p1) => full.slice(0, full.length - p1.length) + ' ')
      .replace(/^(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|Phone)\s*:?\s*$/i, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function extractAddressParts(addrLines) {
    const cleanLines = (addrLines || [])
      .map(l => normalizeThai(l).trim())
      .filter(l => !/^(?:เสื้อ|Size|ไซส์|ไซซ์)(?:\s*:|\s|$|[A-Za-z0-9])/i.test(l))
      .filter(l => !/^\*{2}/.test(l) && !/^-+$/.test(l))
      .filter(l => !/^เลขที่จัดสเป[กค]/i.test(l) && !/^ดูรูปภาพ/i.test(l) && !/^https?:\/\//i.test(l))
      .filter(l => !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(l))
      .map(l => l.replace(/^ที่อยู่(?:ในการจัดส่ง)?\s*:?\s*/i, '').replace(/^จัดส่ง\s+/i, '').trim())
      .filter(Boolean);

    const fullAddr = cleanLines.join(' ').replace(/\s{2,}/g, ' ').trim();

    const postalMatches = Array.from(fullAddr.matchAll(/\b(\d{5})\b/g));
    const lastPostalMatch = postalMatches.length > 0 ? postalMatches[postalMatches.length - 1] : null;
    const postalCode = lastPostalMatch ? lastPostalMatch[1] : '';
    const postalIndex = lastPostalMatch ? lastPostalMatch.index : -1;
    const tambon = fullAddr.match(/(?:แขวง|ตำบล|(?:^|[\s,0-9])ต\.)\s*([^\s,]+)/)?.[1] || '';
    const amphoe = fullAddr.match(/(?:เขต|อำเภอ|(?:^|[\s,0-9])อ\.)\s*([^\s,]+)/)?.[1] || '';

    let province = '';
    const provExplicit = fullAddr.match(/(?:จังหวัด|(?:^|[\s,0-9])จ\.)\s*([^\s,\d]+)/);
    if (provExplicit) {
      const explicitVal = provExplicit[1].trim();
      province = /^(?:กรุงเทพ|กทม)/.test(explicitVal) ? 'กรุงเทพมหานคร' : explicitVal;
    } else if (fullAddr.includes('กรุงเทพ') || fullAddr.includes('กทม')) {
      province = 'กรุงเทพมหานคร';
    } else if (postalCode && postalIndex > 0) {
      const beforeZip = fullAddr
        .slice(0, postalIndex)
        .replace(/รหัสไปรษณีย์\s*:?\s*$/i, '')
        .replace(/[\s,]+$/, '')
        .trim()
        .split(/[\s,]+/);
      province = beforeZip[beforeZip.length - 1] || '';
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
    return lines.join('\n');
  }

  function parseCustomerText(rawText) {
    const cleaned = normalizeThai(rawText || '').trim();
    if (!cleaned) return null;

    const mainPart = cleaned.split(
      /\n\s*(?:ที่อยู่ออกใบกำกับภาษี|ที่อยู่ใบกำกับภาษี|ข้อมูลออกใบกำกับภาษี|ข้อมูลใบกำกับภาษี|ขอออกใบกำกับภาษี|ขอใบกำกับภาษี|ออกใบกำกับภาษี|ใบกำกับภาษีเต็มรูปแบบ|ใบกำกับภาษี|VAT|TAX\s*INVOICE)(?:\s*:?\s*\n|\s*:\s*)/i
    )[0] || cleaned;

    const lines = mainPart
      .split(/\r?\n/)
      .map(l => normalizeThai(l)
        .replace(/(?:\s|^)\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?\s*ความคิดเห็นภายใน\s*$/gi, '')
        .replace(/(?:\s|^)ความคิดเห็นภายใน(?:\s*\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?)?\s*$/gi, '')
        .replace(/\s+\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?\s*$/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim())
      .filter(l => l && !/^(?:ความคิดเห็นภายใน|วันนี้|เมื่อวาน(?:นี้)?|Yesterday|Today|ส่งแล้ว|อ่านแล้ว|Delivered|Seen|Read|\d{1,2}:\d{2}(?:\s*(?:AM|PM|น\.?))?)$/i.test(l));

    if (lines.length === 0) return null;

    let deposit = '';
    let shirtSize = '';
    let name = '';
    let phone = '';
    let addrLines = [];

    for (const line of lines) {
      if (!deposit && /^มัดจำ\s*:/i.test(line)) {
        const dm = line.match(/([\d,]+(?:\.\d+)?)/);
        if (dm) {
          const num = parseFloat(dm[1].replace(/,/g, ''));
          if (Number.isFinite(num) && num > 0) deposit = String(Math.round(num));
        }
      }
      if (!shirtSize && /^(?:เสื้อ|Size|ไซส์|ไซซ์)\s*:?\s*([A-Za-z0-9]+)\s*$/i.test(line)) {
        const sm = line.match(/^(?:เสื้อ|Size|ไซส์|ไซซ์)\s*:?\s*([A-Za-z0-9]+)\s*$/i);
        if (sm && sm[1]) shirtSize = sm[1].toUpperCase();
      }
    }

    const isMetaLine = (l) =>
      /^(?:ยอดรวมสุทธิ|มัดจำ|ยอดคงเหลือ|เลขที่จัดสเป[กค]|สเป[กค]\s+SB-|SB-\d{4}-|รายการปรับแต่ง|อุปกรณ์เสริม|เสื้อ|Size\s*:|ไซส์\s*:|ไซซ์\s*:|ความคิดเห็นภายใน|ดูรูปภาพ|https?:\/\/)/i.test(l) ||
      /^-+$/.test(l) ||
      /^[฿B]\s*[\d,]+/.test(l) ||
      /^=\s*[฿B]?\s*[\d,]+/.test(l);

    const CUSTOMER_LABEL_RE = /^(?:ลูกค้า|ชื่อลูกค้า|ชื่อ\s*[-–—]?\s*(?:นาม)?สกุล|ชื่อผู้รับ|ผู้รับ|ชื่อ)\s*:\s*/i;
    const ADDR_LABEL_RE = /^ที่อยู่(?:ในการจัดส่ง|จัดส่ง)?\s*:\s*/i;
    const PHONE_ONLY_LABEL_RE = /^(?:เบอร์โทรศัพท์|เบอร์โทร\.?|เบอร์ติดต่อ|เบอร์มือถือ|เบอร์|โทรศัพท์|โทร\.?|มือถือ|Tel\.?|Phone)\s*:?\s*/i;

    const custIdx = lines.findIndex(l => CUSTOMER_LABEL_RE.test(l));
    const addrIdx = lines.findIndex(l => ADDR_LABEL_RE.test(l));

    if (custIdx !== -1 || addrIdx !== -1) {
      if (custIdx !== -1) {
        const rawCust = lines[custIdx].replace(CUSTOMER_LABEL_RE, '').trim();
        const foundPhone = extractPhoneNumber(rawCust);
        if (foundPhone) phone = foundPhone;
        name = stripPhoneFromText(rawCust);
        if (!name && custIdx + 1 < lines.length && !ADDR_LABEL_RE.test(lines[custIdx + 1]) && !isMetaLine(lines[custIdx + 1])) {
          const nextPhone = extractPhoneNumber(lines[custIdx + 1]);
          if (nextPhone && !phone) phone = nextPhone;
          name = stripPhoneFromText(lines[custIdx + 1]);
        }
      }
      if (addrIdx !== -1) {
        for (let i = addrIdx; i < lines.length; i++) {
          const l = lines[i];
          if (i > addrIdx && (isMetaLine(l) || CUSTOMER_LABEL_RE.test(l))) break;
          const p = extractPhoneNumber(l);
          if (p && !phone) phone = p;
          const cleanedLine = stripPhoneFromText(i === addrIdx ? l.replace(ADDR_LABEL_RE, '').trim() : l);
          if (cleanedLine && !PHONE_ONLY_LABEL_RE.test(cleanedLine)) {
            addrLines.push(cleanedLine);
          }
        }
      }
      if (!phone) {
        for (const l of lines) {
          if (isMetaLine(l)) continue;
          const p = extractPhoneNumber(l);
          if (p) { phone = p; break; }
        }
      }
    } else {
      const contentLines = lines.filter(l => !isMetaLine(l));
      for (const l of contentLines) {
        const p = extractPhoneNumber(l);
        if (p) { phone = p; break; }
      }
      const nonPhoneOnly = contentLines
        .map(l => stripPhoneFromText(l).replace(PHONE_ONLY_LABEL_RE, '').trim())
        .filter(Boolean);

      if (nonPhoneOnly.length >= 2) {
        const firstLooksAddr = /^(?:\d+\/\d+|บ้านเลขที่|เลขที่\s*\d|หมู่บ้าน|หมู่\s*\d|อาคาร|คอนโด|ที่อยู่)/i.test(nonPhoneOnly[0]) ||
          /(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|\b\d{5}\b)/.test(nonPhoneOnly[0]);
        if (!firstLooksAddr) {
          name = nonPhoneOnly[0];
          addrLines = nonPhoneOnly.slice(1);
        } else {
          addrLines = nonPhoneOnly;
        }
      } else if (nonPhoneOnly.length === 1) {
        const single = nonPhoneOnly[0];
        if (/(?:ตำบล|แขวง|ต\.|อำเภอ|เขต|อ\.|จังหวัด|จ\.|\b\d{5}\b)/.test(single)) {
          addrLines = [single];
        } else {
          name = single;
        }
      }
    }

    const addrParts = extractAddressParts(addrLines);
    const info = {
      name: normalizeThai(name).trim(),
      phone: String(phone || '').replace(/\D/g, ''),
      address: normalizeThai(addrParts.address || '').trim(),
      rawAddress: normalizeThai(addrParts.rawAddress || '').trim(),
      tambon: normalizeThai(addrParts.tambon || '').trim(),
      amphoe: normalizeThai(addrParts.amphoe || '').trim(),
      province: normalizeThai(addrParts.province || '').trim(),
      postalCode: normalizeThai(addrParts.postalCode || '').trim(),
      deposit,
      shirtSize
    };
    info.formattedText = formatCustomerClipboardText(info);
    return info;
  }

  global.OCC_UTILS = {
    STORAGE_KEY_COPIED_CUSTOMER,
    normalizeThai,
    escapeHtml,
    extractPhoneNumber,
    stripPhoneFromText,
    extractAddressParts,
    stripTrailingAddressAdminParts,
    formatCustomerClipboardText,
    parseCustomerText
  };
})(typeof window !== 'undefined' ? window : globalThis);
