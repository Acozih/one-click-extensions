// ==================== Shared Common Helpers & Parsers ====================
(function (global) {
  'use strict';

  const OC = (global.OneClickOrder = global.OneClickOrder || {});

  const NON_COMSET_PREFIX_RE = /^(?:SKU|TH|LZD|RTX|GTX|RX|SSD|HDD|PSU|DDR|NVME|PCIE?|USB|SATA|ATX|SFX|WIFI|HDMI|ARGB|RGB|LED|LCD|IPS|OLED|CPU|GPU|RAM|VGA|MB)-/i;

  function isComsetItemText(rawText) {
    const s = String(rawText || '').toLowerCase();
    return s.includes('คอมประกอบ') || s.includes('comset');
  }

  function parseComsetCodeFromText(rawText) {
    if (!rawText) return '';
    const normalized = String(rawText)
      .replace(/-\s*\n+\s*/g, '-')
      .replace(/\s*\n+\s*/g, ' ');

    const isValidComsetCode = (code) => {
      if (!code || code.length <= 4 || code.length >= 30) return false;
      if (NON_COMSET_PREFIX_RE.test(code)) return false;
      if (/^\d{4}-\d{2}-\d{2}$/.test(code) || /^\d{1,2}-\d{1,2}-\d{2,4}$/.test(code)) return false;
      const firstSeg = code.split('-')[0] || '';
      if (!/[A-Z]/i.test(firstSeg)) return false;
      return true;
    };

    const patternMatches = normalized.matchAll(/\b([A-Z0-9]{2,15}-[A-Z0-9]{2,15}-[0-9]{2,5}|[A-Z]{2,12}-[0-9]{2,5})\b/g);
    for (const m of patternMatches) {
      const code = (m[1] || '').trim();
      if (isValidComsetCode(code)) {
        return code;
      }
    }

    const ihaveMatch = normalized.match(/iHAVECPU\s+([A-Z0-9-]+(?:\s+[A-Z0-9-]+)?)/i);
    if (ihaveMatch && ihaveMatch[1]) {
      const parts = ihaveMatch[1].trim().split(/\s+/);
      for (const part of parts) {
        if (/^[A-Z0-9]*[A-Z][A-Z0-9]*-[A-Z0-9-]+$/i.test(part) && isValidComsetCode(part)) {
          return part;
        }
      }
    }

    return '';
  }

  function findComsetItemElements(root = document) {
    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    const candidates = [];

    for (const el of scope.querySelectorAll('div, span, a, td, p')) {
      if (isOwnHelperElement(el)) continue;
      const txt = (el.innerText || '').trim();
      if (!txt || txt.length > 400 || !isComsetItemText(txt)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      candidates.push({ el, hasCode: Boolean(parseComsetCodeFromText(txt)) });
    }

    if (candidates.length === 0) return [];

    const kept = candidates.filter(({ el, hasCode }) => {
      for (const other of candidates) {
        if (other.el === el) continue;
        if (!el.contains(other.el)) continue;
        if (other.hasCode || !hasCode) {
          return false;
        }
      }
      return true;
    });

    return kept
      .filter(({ el }) => !kept.some(other => other.el !== el && other.el.contains(el)))
      .map(c => c.el);
  }

  function isOwnHelperElement(el) {
    return !!(el && el.closest && el.closest('[data-one-click-helper="1"]'));
  }

  function isContextInvalidatedError(err) {
    return String(err?.message || err || '').includes('Extension context invalidated');
  }

  function removeHelperBox(box) {
    if (!box) return;
    try {
      if (typeof box._cleanupCollapseToggle === 'function') {
        box._cleanupCollapseToggle();
      }
      if (typeof box._cleanupSellerBox === 'function') {
        box._cleanupSellerBox();
      }
    } catch (_) {}
    box.remove();
  }

  function parseTaxInvoiceFullName(fullName, isCompanyHint = false) {
    const clean = String(fullName || '').replace(/\s+/g, ' ').trim();
    if (!clean) {
      return { isCompany: !!isCompanyHint, companyName: '', firstName: '', lastName: '' };
    }

    const personTitleRegex = /^(?:นาย|นาง|นางสาว|น\.ส\.|ด\.ช\.|ด\.ญ\.|คุณ|ว่าที่ร้อยตรี|ดร\.|ผศ\.|รศ\.|ศ\.|Mr\.?|Mrs\.?|Ms\.?|Miss)$/i;
    const personTitlePrefixRegex = /^(?:นาย|นาง|นางสาว|น\.ส\.|ด\.ช\.|ด\.ญ\.|คุณ|ว่าที่ร้อยตรี|ดร\.|ผศ\.|รศ\.|ศ\.|Mr\.?|Mrs\.?|Ms\.?|Miss)(?:\s|$)/i;
    const hasPersonTitlePrefix = personTitlePrefixRegex.test(clean);

    const thaiCompanyRegex = /(?:^|\s)(?:บริษัท|บจก\.?|บมจ\.?|ห้างหุ้นส่วน|หจก\.?|สมาคม|มูลนิธิ|โรงเรียน|มหาวิทยาลัย|โรงพยาบาล|สหกรณ์|องค์การ|สำนักงาน|คลินิก|เทศบาล|อบต\.?|อบจ\.?|กระทรวง|โรงแรม)|จำกัด(?:\s*\(มหาชน\))?/i;
    const engCompanyRegex = /(?:^|\s)(?:Public\s+Company|Co\.,?\s*Ltd\.?|Ltd\.?|Inc\.?|LLC|Corp\.?)(?=\s|$|[.,)\]])/i;
    const govDeptRegex = /^กรม/;

    const isCompany = Boolean(
      isCompanyHint ||
      thaiCompanyRegex.test(clean) ||
      engCompanyRegex.test(clean) ||
      (!hasPersonTitlePrefix && govDeptRegex.test(clean))
    );
    if (isCompany) {
      return { isCompany: true, companyName: clean, firstName: clean, lastName: '' };
    }

    const tokens = clean.split(/\s+/).filter(Boolean);

    if (tokens.length === 1) {
      return { isCompany: false, companyName: '', firstName: tokens[0], lastName: '' };
    }
    if (tokens.length >= 3 && personTitleRegex.test(tokens[0])) {
      return {
        isCompany: false,
        companyName: '',
        firstName: `${tokens[0]} ${tokens[1]}`,
        lastName: tokens.slice(2).join(' ')
      };
    }
    return {
      isCompany: false,
      companyName: '',
      firstName: tokens[0],
      lastName: tokens.slice(1).join(' ')
    };
  }

  // รองรับทั้งเบอร์มือถือไทย 10 หลัก (06/08/09) และเบอร์บ้าน 9 หลัก (02/03/04/05/07) รวมถึง +66 และ (02)
  function extractValidThaiPhone(rawText, excludeTaxId = '') {
    if (!rawText) return '';
    let text = String(rawText);
    const cleanTaxId = String(excludeTaxId || '').replace(/\D/g, '');
    if (cleanTaxId) {
      const flexibleTaxIdRegex = new RegExp(cleanTaxId.split('').join('[\\s-]*'), 'g');
      text = text.replace(flexibleTaxIdRegex, ' ');
    }
    // ตัดเลข 13 หลัก (เลขผู้เสียภาษี/บัตรประชาชน ทั้งแบบติดกันและมีขีด/เว้นวรรค เช่น 0-1055-58123-45-6)
    text = text.replace(/(?<!\d)\d(?:[ -]?\d){12}(?!\d)/g, ' ');

    // แปลงรหัสประเทศ +66 / (+66) และวงเล็บรหัสพื้นที่ เช่น (02) 980-1881
    text = text.replace(/(?:\(\s*\+66\s*\)|\+66)[ -]*0?(?=[2-9](?:[ -]?\d){7,8}(?!\d)(?!-\d))/g, '0');
    text = text.replace(/\(\s*(0\d{1,2})\s*\)[ -]*/g, '$1 ');

    // 1) หาเบอร์มือถือ 10 หลัก (06/08/09 เท่านั้น และไม่ข้ามขึ้นบรรทัดใหม่)
    const mobileCandidates = text.match(/(?<!\d)(?<!\d-)0[689](?:[ -]?\d){8}(?!\d)(?!-\d)/g) || [];
    for (const cand of mobileCandidates) {
      if (/^\d{5}\s+\d{5}$/.test(cand.trim())) continue;
      const digits = cand.replace(/\D/g, '');
      if (digits.length === 10 && /^0[689]\d{8}$/.test(digits)) {
        return digits;
      }
    }

    // 2) หาเบอร์บ้านไทย 9 หลัก (02, 03, 04, 05, 07 เช่น 029801881, 02-980-1881)
    const landlineCandidates = text.match(/(?<!\d)(?<!\d-)0[23457](?:[ -]?\d){7}(?!\d)(?!-\d)/g) || [];
    for (const cand of landlineCandidates) {
      if (/^\d{4,5}\s+\d{4,5}$/.test(cand.trim())) continue;
      const digits = cand.replace(/\D/g, '');
      if (digits.length === 9 && /^0[23457]\d{7}$/.test(digits)) {
        return digits;
      }
    }

    return '';
  }

  const extractValid10DigitPhone = extractValidThaiPhone;

  function parseThaiTaxAddress(rawAddress) {
    let text = String(rawAddress || '')
      .replace(/\r?\n+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^(?:ที่อยู่ใบกำกับภาษี|ที่อยู่ในการออกใบกำกับภาษี|ที่อยู่)\s*[:：]?\s*/, '')
      .replace(/[,\s]*(?:ประเทศไทย|Thailand)\s*$/i, '')
      .trim();

    if (!text) {
      return { street: '', subdistrict: '', district: '', province: '', zipcode: '' };
    }

    let zipcode = '';
    const trailingZip = text.match(/(?:^|[\s,])([1-9]\d{4})[,\s]*$/);
    if (trailingZip) {
      zipcode = trailingZip[1];
      text = text.slice(0, trailingZip.index).replace(/[,\s]+$/, '').trim();
    } else {
      const allZips = Array.from(text.matchAll(/(?<!\d)([1-9]\d{4})(?!\d)/g));
      if (allZips.length > 0) {
        const lastZip = allZips[allZips.length - 1];
        zipcode = lastZip[1];
        text = (
          text.slice(0, lastZip.index) +
          ' ' +
          text.slice(lastZip.index + lastZip[0].length)
        ).replace(/\s+/g, ' ').replace(/[,\s]+$/, '').trim();
      }
    }

    let subdistrict = '';
    let district = '';
    let province = '';
    let street = text;

    const findLastMatch = (str, regex) => {
      let last = null;
      for (const m of str.matchAll(regex)) last = m;
      return last;
    };

    const subMatch = findLastMatch(
      text,
      /(?:(?:^|[\s,])(?:แขวง|ตำบล)|(?:^|[\s,\d])ต\.)\s*([^,]+?)(?=\s*,|\s+(?:เขต|อำเภอ|อ\.|จังหวัด|จ\.|กรุงเทพ|กทม\.?)|\s*$)/g
    );
    const distMatch = findLastMatch(
      text,
      /(?:^|[\s,])(?:เขต|อำเภอ|อ\.)\s*([^,]+?)(?=\s*,|\s+(?:จังหวัด|จ\.|กรุงเทพ|กทม\.?)|\s*$)/g
    );
    const provMatch = findLastMatch(
      text,
      /(?:^|[\s,])(?:จังหวัด|จ\.)\s*([^,]+?)(?=\s*,|\s*$)/g
    );

    if (subMatch) subdistrict = subMatch[1].trim();
    if (distMatch) district = distMatch[1].trim();
    if (provMatch) province = provMatch[1].trim();

    let bkkMatch = null;
    if (!province) {
      bkkMatch = text.match(/(?:,\s*|\s+|^)(กรุงเทพมหานคร|กรุงเทพฯ|กทม\.?)\s*$/);
      if (bkkMatch) province = bkkMatch[1].trim();
    }

    if (!province && distMatch) {
      const afterDist = text.slice(distMatch.index + distMatch[0].length).replace(/^[,\s]+/, '').trim();
      if (afterDist && !afterDist.includes(',') && !/(?:แขวง|ตำบล|ต\.|เขต|อำเภอ|อ\.)/.test(afterDist)) {
        province = afterDist;
      } else if (district && /\s+/.test(district)) {
        const dTokens = district.split(/\s+/).filter(Boolean);
        if (dTokens.length >= 2) {
          province = dTokens.pop();
          district = dTokens.join(' ');
        }
      }
    }

    let cutIdx = -1;
    if (subMatch && typeof subMatch.index === 'number') {
      cutIdx = subMatch.index;
    } else if (distMatch && typeof distMatch.index === 'number') {
      cutIdx = distMatch.index;
    } else if (provMatch && typeof provMatch.index === 'number') {
      cutIdx = provMatch.index;
    } else if (bkkMatch && typeof bkkMatch.index === 'number') {
      cutIdx = bkkMatch.index;
    } else {
      cutIdx = text.search(/(?:,\s*|\s+|^)(?:แขวง|ตำบล|ต\.|เขต|อำเภอ|อ\.|จังหวัด|จ\.)/);
    }

    if (cutIdx >= 0) {
      let adjustedCut = cutIdx;
      if (subMatch && /^\d/.test(subMatch[0])) {
        adjustedCut += 1;
      }
      street = text.slice(0, adjustedCut).replace(/[,\s]+$/, '').trim();
    }

    if (!subdistrict || !district || !province) {
      const parts = text.split(',').map(p => p.trim()).filter(Boolean);
      const lastPart = parts[parts.length - 1] || '';
      const hasAdminInLastPart = /(?:แขวง|ตำบล|ต\.|เขต|อำเภอ|อ\.)/.test(lastPart);
      if (parts.length >= 4 && !hasAdminInLastPart) {
        if (!province) province = parts[parts.length - 1];
        if (!district) district = parts[parts.length - 2];
        if (!subdistrict) subdistrict = parts[parts.length - 3];
        if (!subMatch && !distMatch) {
          street = parts.slice(0, parts.length - 3).join(', ').trim();
        }
      }
    }

    subdistrict = subdistrict.replace(/^(?:แขวง|ตำบล|ต\.)\s*/, '').replace(/[,\s]+$/, '').trim();
    district = district.replace(/^(?:เขต|อำเภอ|อ\.)\s*/, '').replace(/[,\s]+$/, '').trim();
    province = province.replace(/^(?:จังหวัด|จ\.)\s*/, '').replace(/[,\s]+$/, '').trim();
    if (/^(?:กรุงเทพฯ?|กทม\.?)$/.test(province)) {
      province = 'กรุงเทพมหานคร';
    }
    street = street.replace(/[,\s]+$/, '').trim();

    return { street, subdistrict, district, province, zipcode };
  }

  function hasValidTaxInvoice(taxInvoice) {
    if (!taxInvoice || typeof taxInvoice !== 'object') return false;
    const cleanTaxId = String(taxInvoice.taxId || '').replace(/\D/g, '');
    if (/^\d{13}$/.test(cleanTaxId)) return true;

    const hasName = Boolean(
      (taxInvoice.fullName && String(taxInvoice.fullName).trim()) ||
      (taxInvoice.firstName && String(taxInvoice.firstName).trim())
    );
    const hasEmail = Boolean(taxInvoice.email && String(taxInvoice.email).includes('@'));
    const hasZip = /^\d{5}$/.test(String(taxInvoice.zipcode || '').trim());
    return hasName && (hasEmail || hasZip);
  }

  // ตัวช่วยกลางสำหรับดึงข้อมูลใบกำกับภาษีจาก section ที่มีหัวข้อใบกำกับภาษี (ใช้ร่วมกันได้ทั้ง Shopee / Lazada / TikTok)
  function extractTaxInvoiceFromHeadings(headingTexts = ['ใบกำกับภาษี', 'ข้อมูลใบกำกับภาษี', 'Tax Invoice', 'Invoice Info', 'Billing Information']) {
    const isMeaningful = (v) => {
      const s = String(v || '').replace(/\s+/g, ' ').trim();
      if (!s) return false;
      if (/^[-—–−_./\\:;,\s]+$/.test(s)) return false;
      if (/^(?:ไม่มี|ไม่มีข้อมูล|ไม่ระบุ|ไม่ได้ระบุ|ไม่มีคำขอ|ไม่ได้ขอ|ยังไม่ได้ขอ|n\/a|none|null|undefined)$/i.test(s)) {
        return false;
      }
      if (/(?:ไม่ได้ขอใบกำกับภาษี|ไม่มีคำขอใบกำกับภาษี|ยังไม่ได้ขอใบกำกับภาษี|ผู้ซื้อไม่ได้ขอ|not requested|no invoice)/i.test(s)) {
        return false;
      }
      return true;
    };

    const headingSet = new Set(headingTexts.map(t => t.toLowerCase()));
    const headingEls = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4, label')).filter(el => {
      if (isOwnHelperElement(el) || el.closest('button')) return false;
      const txt = (el.innerText || '').trim().toLowerCase();
      const r = el.getBoundingClientRect();
      return headingSet.has(txt) && r.width > 0 && r.height > 0;
    });

    let taxSection = null;
    for (const heading of headingEls) {
      let cur = heading.parentElement;
      for (let depth = 0; depth < 7 && cur && cur !== document.body; depth++) {
        const compact = (cur.innerText || '').replace(/\s+/g, '').toLowerCase();
        const hasTaxFields =
          compact.includes('หมายเลขประจำตัวผู้เสียภาษี') ||
          compact.includes('เลขประจำตัวผู้เสียภาษี') ||
          compact.includes('เลขผู้เสียภาษี') ||
          compact.includes('taxid') ||
          compact.includes('ชื่อ-นามสกุล') ||
          compact.includes('ชื่อบริษัท') ||
          compact.includes('ชื่อผู้เสียภาษี') ||
          compact.includes('อีเมล') ||
          compact.includes('email');
        if (hasTaxFields && !compact.includes('หมายเลขคำสั่งซื้อ') && !compact.includes('orderid')) {
          taxSection = cur;
          break;
        }
        cur = cur.parentElement;
      }
      if (taxSection) break;
    }

    if (!taxSection) return null;

    const knownLabels = new Set([
      'ชื่อ-นามสกุล',
      'ชื่อนามสกุล',
      'ชื่อบริษัท',
      'ชื่อนิติบุคคล',
      'ชื่อผู้เสียภาษี',
      'ชื่อ',
      'name',
      'fullname',
      'companyname',
      'หมายเลขประจำตัวผู้เสียภาษี',
      'เลขประจำตัวผู้เสียภาษี',
      'เลขผู้เสียภาษี',
      'taxid',
      'tin',
      'ที่อยู่',
      'ที่อยู่ใบกำกับภาษี',
      'ที่อยู่ในการออกใบกำกับภาษี',
      'address',
      'billingaddress',
      'อีเมล',
      'email',
      'e-mail',
      'หมายเลขโทรศัพท์',
      'เบอร์โทรศัพท์',
      'เบอร์โทร',
      'โทรศัพท์',
      'phone',
      'รหัสสาขา',
      'ประเภทสาขา',
      'ชื่อสาขา',
      'สาขา',
      'branch',
      'branchcode',
      'branchtype',
      'branchname',
      'ประเภทผู้เสียภาษี',
      'ประเภท',
      'details',
      'ใบกำกับภาษี',
      'ข้อมูลใบกำกับภาษี',
      'taxinvoice'
    ]);

    const BLOCK_TAGS = new Set([
      'DIV', 'P', 'TR', 'LI', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER',
      'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'DT', 'DD'
    ]);

    const getCleanNodeText = (node) => {
      if (!node || isOwnHelperElement(node)) return '';
      if (node.tagName === 'BUTTON' || node.tagName === 'SCRIPT' || node.tagName === 'STYLE') return '';
      if (node.querySelector && node.querySelector('button')) {
        const parts = [];
        for (const ch of Array.from(node.childNodes || [])) {
          if (ch.nodeType === 3) {
            parts.push(ch.textContent || '');
          } else if (ch.nodeType === 1 && ch.tagName !== 'BUTTON' && !isOwnHelperElement(ch)) {
            if (ch.tagName === 'BR') {
              parts.push('\n');
              continue;
            }
            const chunk = getCleanNodeText(ch);
            if (!chunk) continue;
            if (BLOCK_TAGS.has(ch.tagName)) {
              parts.push(`\n${chunk}\n`);
            } else {
              parts.push(` ${chunk} `);
            }
          }
        }
        return parts
          .join('')
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map(line => line.replace(/[ \t]+/g, ' ').trim())
          .filter(Boolean)
          .join('\n');
      }
      return (node.innerText || node.textContent || '').trim();
    };

    const findFieldValue = (targetNormalizedLabels, options = {}) => {
      const targets = new Set(targetNormalizedLabels.map(s => s.toLowerCase()));
      const allowKnownValues = options.allowKnownValues || null;
      const isAllowedValue = (valCompact) => !knownLabels.has(valCompact) || Boolean(allowKnownValues && allowKnownValues.has(valCompact));

      const els = Array.from(taxSection.querySelectorAll('div, span, p, label, td, th')).filter(el => {
        if (isOwnHelperElement(el) || el.closest('button')) return false;
        const compact = (el.innerText || '').replace(/\s+/g, '').replace(/[:：]$/, '').toLowerCase();
        if (!targets.has(compact)) return false;
        // ถ้า element นี้เป็นค่า (value) ที่อยู่ถัดจาก label อื่นในแถวเดียวกัน ให้ข้ามไป
        const prevSib = el.previousElementSibling;
        if (prevSib) {
          const prevCompact = (prevSib.innerText || '').replace(/\s+/g, '').replace(/[:：]$/, '').toLowerCase();
          if (knownLabels.has(prevCompact) && !targets.has(prevCompact)) return false;
        }
        const hasSameChild = Array.from(el.children).some(ch => {
          const chCompact = (ch.innerText || '').replace(/\s+/g, '').replace(/[:：]$/, '').toLowerCase();
          return targets.has(chCompact);
        });
        return !hasSameChild;
      });

      for (const labelEl of els) {
        let probe = labelEl;
        for (let up = 0; up < 3 && probe && probe !== taxSection; up++) {
          let sib = probe.nextElementSibling;
          while (sib && (sib.tagName === 'BUTTON' || isOwnHelperElement(sib))) {
            sib = sib.nextElementSibling;
          }
          if (sib) {
            const val = getCleanNodeText(sib).replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
            const valCompact = val.replace(/\s+/g, '').replace(/[:：]$/, '').toLowerCase();
            if (isMeaningful(val) && isAllowedValue(valCompact)) {
              return val;
            }
          }
          const parentTextCompact = (probe.parentElement?.innerText || '').replace(/\s+/g, '').replace(/[:：]$/, '').toLowerCase();
          if (parentTextCompact && !targets.has(parentTextCompact)) break;
          probe = probe.parentElement;
        }

        const row = labelEl.parentElement;
        if (row) {
          const labelText = (labelEl.innerText || '').trim();
          const rawRowLines = getCleanNodeText(row)
            .split('\n')
            .map(s => s.trim())
            .filter(Boolean);
          const lines = [];
          for (const line of rawRowLines) {
            const lineCompact = line.replace(/\s+/g, '').replace(/[:：]$/, '').toLowerCase();
            if (line === labelText || targets.has(lineCompact)) continue;
            let stripped = line;
            if (labelText && stripped.startsWith(labelText)) {
              stripped = stripped.slice(labelText.length).replace(/^[\s:：]+/, '').trim();
            }
            const strippedCompact = stripped.replace(/\s+/g, '').replace(/[:：]$/, '').toLowerCase();
            if (stripped && !targets.has(strippedCompact)) {
              lines.push(stripped);
            }
          }
          if (lines.length > 0) {
            const val = lines.join(' ').replace(/\s+/g, ' ').trim();
            const valCompact = val.replace(/\s+/g, '').replace(/[:：]$/, '').toLowerCase();
            if (isMeaningful(val) && isAllowedValue(valCompact)) {
              return val;
            }
          }
        }
      }
      return '';
    };

    let fullName = findFieldValue([
      'ชื่อ-นามสกุล', 'ชื่อนามสกุล', 'ชื่อบริษัท', 'ชื่อนิติบุคคล', 'ชื่อผู้เสียภาษี', 'ชื่อ',
      'fullname', 'name', 'companyname'
    ]);
    const taxIdRaw = findFieldValue([
      'หมายเลขประจำตัวผู้เสียภาษี', 'เลขประจำตัวผู้เสียภาษี', 'เลขผู้เสียภาษี', 'taxid', 'tin'
    ]);
    let addressRaw = findFieldValue([
      'ที่อยู่ใบกำกับภาษี', 'ที่อยู่ในการออกใบกำกับภาษี', 'ที่อยู่', 'billingaddress', 'address'
    ]);
    const emailRaw = findFieldValue(['อีเมล', 'email', 'e-mail']);
    const phoneRaw = findFieldValue(['หมายเลขโทรศัพท์', 'เบอร์โทรศัพท์', 'เบอร์โทร', 'โทรศัพท์', 'phone']);
    const branchTypeRaw = findFieldValue(['ประเภทสาขา', 'branchtype'], {
      allowKnownValues: new Set(['สาขา', 'branch'])
    });
    const branchCodeRaw =
      findFieldValue(['รหัสสาขา', 'branchcode']) ||
      findFieldValue(['สาขา', 'ชื่อสาขา', 'branch', 'branchname']);
    const taxType = findFieldValue(['ประเภทผู้เสียภาษี', 'ประเภท']);

    const sectionCleanText = getCleanNodeText(taxSection);

    const has13DigitTaxIdInSection = /(?<!\d)\d(?:[ -]?\d){12}(?!\d)/.test(sectionCleanText);
    if (
      !has13DigitTaxIdInSection &&
      /(?:ไม่ได้ขอใบกำกับภาษี|ไม่มีคำขอใบกำกับภาษี|ยังไม่ได้ขอใบกำกับภาษี|ผู้ซื้อไม่ได้ขอ|not requested|no invoice)/i.test(sectionCleanText)
    ) {
      return null;
    }

    if (!isMeaningful(fullName)) {
      const nameFallback = sectionCleanText.match(
        /(?:ชื่อ-นามสกุล|ชื่อบริษัท|ชื่อนิติบุคคล|ชื่อผู้เสียภาษี)\s*[:：]?\s*([^\n]+?)(?=\s*(?:หมายเลขประจำตัว|เลขประจำตัว|เลขผู้เสียภาษี|ที่อยู่|อีเมล|ประเภทสาขา|รหัสสาขา|$))/
      );
      if (nameFallback && isMeaningful(nameFallback[1])) {
        fullName = nameFallback[1].replace(/\s+/g, ' ').trim();
      }
    }

    if (!isMeaningful(addressRaw)) {
      const addrFallback = sectionCleanText.match(
        /(?:ที่อยู่ใบกำกับภาษี|ที่อยู่ในการออกใบกำกับภาษี|ที่อยู่)\s*[:：]?\s*([\s\S]+?)(?=\s*(?:อีเมล|E-?mail|Phone|หมายเลขประจำตัว|เลขประจำตัว|เลขผู้เสียภาษี|ชื่อ-นามสกุล|หมายเลขโทรศัพท์|เบอร์โทร|ประเภทสาขา|รหัสสาขา|$))/i
      );
      if (addrFallback && isMeaningful(addrFallback[1])) {
        addressRaw = addrFallback[1].replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
      }
    }

    let taxId = String(taxIdRaw || '').replace(/\D/g, '');
    if (!/^\d{13}$/.test(taxId)) {
      const taxIdMatch = sectionCleanText.match(/(?<!\d)(\d(?:[ -]?\d){12})(?!\d)/);
      taxId = taxIdMatch ? taxIdMatch[1].replace(/\D/g, '') : '';
    }

    const emailRegex = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/;
    const emailFromRaw = String(emailRaw || '').match(emailRegex);
    const emailFromSection = !emailFromRaw ? sectionCleanText.match(emailRegex) : null;
    const email = (emailFromRaw ? emailFromRaw[1] : (emailFromSection ? emailFromSection[1] : '')).trim();

    const phone =
      extractValid10DigitPhone(phoneRaw, taxId) ||
      extractValid10DigitPhone(sectionCleanText, taxId);

    // ตรวจสอบประเภทสาขา (สำนักงานใหญ่ / สาขา) และรหัสสาขา (เช่น 00001)
    let branchType = String(branchTypeRaw || '').trim();
    let branchCode = String(branchCodeRaw || '').trim();
    if (!branchType && /สำนักงานใหญ่|head\s*office/i.test(branchCode)) {
      branchType = 'สำนักงานใหญ่';
      branchCode = '';
    }
    if (!branchType && /(?:ประเภทสาขา)\s*[:：]?\s*(สำนักงานใหญ่|สาขา[^\n]*)/i.test(sectionCleanText)) {
      const btMatch = sectionCleanText.match(/(?:ประเภทสาขา)\s*[:：]?\s*(สำนักงานใหญ่|สาขา[^\n]*)/i);
      if (btMatch && btMatch[1]) branchType = btMatch[1].trim();
    }
    const isHeadOfficeByType = /สำนักงานใหญ่|head\s*office/i.test(branchType);
    const isHeadOfficeByCode = /สำนักงานใหญ่|head\s*office|^0{5}$/i.test(branchCode);
    const isExplicitBranch = /(?:สาขา|branch)/i.test(branchType) && !isHeadOfficeByType;
    if (!branchCode && branchType && !isHeadOfficeByType) {
      const codeInType = branchType.match(/\b(\d{4,5})\b/);
      if (codeInType) branchCode = codeInType[1];
    }
    if (isHeadOfficeByCode && /^0{5}$/.test(branchCode)) {
      branchType = 'สำนักงานใหญ่';
    }
    const isHeadOffice = isHeadOfficeByType || isHeadOfficeByCode;

    // เลขผู้เสียภาษี 13 หลักขึ้นต้นด้วย 0 ในประเทศไทย = นิติบุคคล
    const isJuristicTaxId = /^0\d{12}$/.test(taxId);

    const isCompanyHint =
      isJuristicTaxId ||
      /นิติบุคคล|บริษัท|corporate|company/i.test(taxType) ||
      Boolean(branchType) ||
      Boolean(branchCode) ||
      Boolean(findFieldValue(['ชื่อบริษัท', 'ชื่อนิติบุคคล', 'companyname']));

    const parsedName = parseTaxInvoiceFullName(fullName, isCompanyHint);
    const parsedAddr = parseThaiTaxAddress(addressRaw);

    const hasRealTaxId = /^\d{13}$/.test(taxId);
    const hasRealNameAndDetail =
      isMeaningful(fullName) &&
      (email.includes('@') || /^\d{5}$/.test(parsedAddr.zipcode));

    if (!hasRealTaxId && !hasRealNameAndDetail) {
      return null;
    }

    const finalIsHeadOffice = parsedName.isCompany
      ? (isHeadOffice || (!isExplicitBranch && !branchCode))
      : false;
    const finalBranchCode = finalIsHeadOffice && /^0{5}$/.test(branchCode) ? '' : branchCode;

    return {
      isCompany: parsedName.isCompany,
      fullName,
      companyName: parsedName.companyName,
      firstName: parsedName.firstName,
      lastName: parsedName.lastName,
      taxId,
      phone,
      email,
      branchType: branchType || (parsedName.isCompany ? (finalBranchCode && !finalIsHeadOffice ? 'สาขา' : 'สำนักงานใหญ่') : ''),
      isHeadOffice: finalIsHeadOffice,
      branchCode: finalBranchCode,
      rawAddress: addressRaw,
      street: parsedAddr.street,
      subdistrict: parsedAddr.subdistrict,
      district: parsedAddr.district,
      province: parsedAddr.province,
      zipcode: parsedAddr.zipcode
    };
  }

  const RECENT_ORDER_TTL_MS = 24 * 60 * 60 * 1000; // 24 ชั่วโมง
  const RECENT_ORDER_MAX = 300;

  async function isRecentlySentOrder(orderId) {
    if (!orderId) return false;
    try {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return false;
      const data = await chrome.storage.local.get('recentSentOrders');
      const list = Array.isArray(data.recentSentOrders) ? data.recentSentOrders : [];
      const now = Date.now();
      return list.some(item => item && item.orderId === orderId && now - (item.sentAt || 0) < RECENT_ORDER_TTL_MS);
    } catch (_) {
      return false;
    }
  }

  async function recordSentOrder(orderId, channel) {
    if (!orderId) return;
    try {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
      const data = await chrome.storage.local.get('recentSentOrders');
      const now = Date.now();
      const prev = Array.isArray(data.recentSentOrders) ? data.recentSentOrders : [];
      const filtered = prev.filter(
        item => item && item.orderId && item.orderId !== orderId && now - (item.sentAt || 0) < RECENT_ORDER_TTL_MS
      );
      filtered.unshift({ orderId, channel: channel || '', sentAt: now });
      await chrome.storage.local.set({ recentSentOrders: filtered.slice(0, RECENT_ORDER_MAX) });
    } catch (_) {}
  }

  function extractBuyerNoteFromHeadings(headings = []) {
    if (!Array.isArray(headings) || headings.length === 0) return '';
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const emptyNoteRe = /^(?:-|—|–|ไม่มี|ไม่มีข้อมูล|ไม่มีข้อความ|ไม่มีข้อความจากผู้ซื้อ|ไม่มีหมายเหตุ|none|n\/a|no message|no note)$/i;
    const stopCardRe = /หมายเลขคำสั่งซื้อ|รายละเอียดการชำระเงิน|ที่อยู่ในการจัดส่ง|ข้อมูลการขนส่ง|Order\s*ID|Payment\s*Details/i;

    const stripHeadingPrefix = (text, matchedHeading) => {
      const clean = String(text || '').replace(/\s+/g, ' ').trim();
      const re = new RegExp(`^${matchedHeading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]?\\s*`, 'i');
      return clean.replace(re, '').trim();
    };

    const headingEls = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4, label, strong')).filter(el => {
      if (isOwnHelperElement(el) || el.closest('button')) return false;
      const t = norm(el.innerText || '');
      if (!t || t.length > 260) return false;
      if (t.includes('ผู้ขาย') || t.includes('seller')) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const matched = headings.some(h => {
        const hn = norm(h);
        return t === hn || t === `${hn}:` || t === `${hn}：` || t.startsWith(`${hn}:`) || t.startsWith(`${hn}：`);
      });
      if (!matched) return false;
      const hasNested = Array.from(el.children || []).some(ch => {
        const ct = norm(ch.innerText || '');
        return headings.some(h => ct.includes(norm(h))) && ch.getBoundingClientRect().height > 0;
      });
      return !hasNested;
    });

    for (const h of headingEls) {
      const rawH = (h.innerText || '').replace(/\s+/g, ' ').trim();
      const matchedHeading = headings.find(hd => norm(rawH).startsWith(norm(hd))) || rawH;
      const hNorm = norm(matchedHeading).replace(/[:：]\s*$/, '');

      // 0) กรณีหัวข้อกับข้อความอยู่บรรทัดเดียวกัน เช่น "ข้อความจากผู้ซื้อ: เคสสีดำนะคะ"
      const inlineAfterColon = stripHeadingPrefix(rawH, matchedHeading);
      if (inlineAfterColon && inlineAfterColon.length >= 2 && !emptyNoteRe.test(inlineAfterColon)) {
        return inlineAfterColon;
      }

      // 1) เช็กข้อความใน sibling ถัดไปก่อน
      if (h.nextElementSibling && !isOwnHelperElement(h.nextElementSibling)) {
        const sibTxt = (h.nextElementSibling.innerText || '').replace(/\s+/g, ' ').trim();
        if (sibTxt && sibTxt.length <= 800 && !emptyNoteRe.test(sibTxt) && norm(sibTxt) !== hNorm && !stopCardRe.test(sibTxt)) {
          return sibTxt;
        }
      }

      // 2) ปีนขึ้น parent card ได้ถึง 6 ชั้น (รองรับ Vue/ElementUI/Arco ที่ซ้อน 4-5 ชั้น)
      let cur = h.parentElement;
      for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
        const rawCur = cur.innerText || '';
        if (stopCardRe.test(rawCur)) break;
        const cr = cur.getBoundingClientRect();
        if (cr.height > 320) break;

        const lines = rawCur
          .split('\n')
          .map(s => s.replace(/\s+/g, ' ').trim())
          .map(s => stripHeadingPrefix(s, matchedHeading))
          .filter(s => s && norm(s).replace(/[:：]\s*$/, '') !== hNorm && !emptyNoteRe.test(s) && s !== 'ขยาย' && s !== 'ย่อ');
        if (lines.length > 0 && lines.length <= 8) {
          const joined = lines.join(' ').trim();
          if (joined.length >= 2 && joined.length <= 800) {
            return joined;
          }
        }
        cur = cur.parentElement;
      }
    }
    return '';
  }

  function cleanSellerNoteText(raw, matchedHeading = '') {
    if (!raw) return '';
    const emptyNoteRe = /^(?:-|—|–|ไม่มี|ไม่มีข้อมูล|ไม่มีข้อความ|ไม่มีหมายเหตุ|ไม่มีหมายเหตุผู้ขาย|ไม่มีหมายเหตุของผู้ขาย|เพิ่มหมายเหตุ|เพิ่มหมายเหตุผู้ขาย|เพิ่มโน้ต|เพิ่มบันทึก|add\s*note|none|n\/a|no\s*note)$/i;
    const systemLineRe = /^(?:อัปเด[ตท]ล่าสุด.*|updated(?:\s*(?:at|on))?\s*[:：]?.*|แก้ไข|บันทึก|ยกเลิก|ลบ|เพิ่มบันทึก|เพิ่มหมายเหตุ|เพิ่มหมายเหตุผู้ขาย|เพิ่มโน้ต|หมายเหตุผู้ขาย|หมายเหตุของผู้ขาย|หมายเหตุจากผู้ขาย|หมายเหตุการสั่งซื้อ|หมายเหตุ|โน้ต(?:ของฉัน)?|seller\s*note|seller\s*remark|order\s*note|my\s*note|edit|save|cancel|delete|ขยาย|ย่อ)$/i;
    const inlineUpdateRe = /(?:อัปเด[ตท]ล่าสุด|updated(?:\s*(?:at|on))?)\s*[:：]?\s*[^\n]*/gi;
    const sbStripRe = /(?:(?:สเปก|สเปค|spec)\s*[:：]?\s*)?\bSB-\d{4}-\d{4,6}\b/gi;

    let text = String(raw || '').replace(inlineUpdateRe, '\n');
    const lines = text
      .split('\n')
      .map(s => s.replace(/\s+/g, ' ').trim())
      .map(s => {
        if (!matchedHeading) return s;
        const re = new RegExp(`^${matchedHeading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:：]?\\s*`, 'i');
        return s.replace(re, '').trim();
      })
      .map(s => s.replace(/^(?:หมายเหตุ(?:จาก|ของ)?ผู้ขาย|หมายเหตุการสั่งซื้อ|หมายเหตุ|โน้ต(?:ของฉัน)?|เพิ่มบันทึก|Seller\s*(?:Note|Remark)|Order\s*Note)\s*[:：]\s*/i, '').trim())
      .map(s => s.replace(sbStripRe, ' ').replace(/^[\s\-–—/:|,•]+|[\s\-–—/:|,•]+$/g, '').replace(/\s+/g, ' ').trim())
      .filter(s => s && !systemLineRe.test(s) && !emptyNoteRe.test(s));

    const joined = lines.join(' ').replace(/\s+/g, ' ').trim();
    if (!joined || emptyNoteRe.test(joined)) return '';
    return joined.slice(0, 800);
  }

  function extractSellerNoteFromHeadings(headings = []) {
    if (!Array.isArray(headings) || headings.length === 0) return '';
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const stopCardRe = /หมายเลขคำสั่งซื้อ|รายละเอียดการชำระเงิน|ที่อยู่ในการจัดส่ง|ข้อมูลการขนส่ง|ประวัติการซื้อสินค้า|คำสั่งซื้อใหม่|Order\s*ID|Payment\s*Details/i;

    const headingEls = Array.from(document.querySelectorAll('div, span, p, h1, h2, h3, h4, label, strong')).filter(el => {
      if (isOwnHelperElement(el) || el.closest('button')) return false;
      const t = norm(el.innerText || '');
      if (!t || t.length > 360) return false;
      if (t.includes('ผู้ซื้อ') || t.includes('buyer') || t.includes('ลูกค้า') || t.includes('customer')) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      const matched = headings.some(h => {
        const hn = norm(h);
        return t === hn || t === `${hn}:` || t === `${hn}：` || t.startsWith(`${hn}:`) || t.startsWith(`${hn}：`);
      });
      if (!matched) return false;
      const hasNested = Array.from(el.children || []).some(ch => {
        const ct = norm(ch.innerText || '');
        return headings.some(h => ct.includes(norm(h))) && ch.getBoundingClientRect().height > 0;
      });
      return !hasNested;
    });

    for (const h of headingEls) {
      const rawH = (h.innerText || '').replace(/\s+/g, ' ').trim();
      const matchedHeading = headings.find(hd => norm(rawH).startsWith(norm(hd))) || rawH;

      // 0) หัวข้อกับข้อความอยู่บรรทัดเดียวกัน เช่น "หมายเหตุผู้ขาย: TT261211000001 สเปก SB-2612-08048"
      const inlineCleaned = cleanSellerNoteText(rawH, matchedHeading);
      if (inlineCleaned && inlineCleaned.length >= 2) {
        return inlineCleaned;
      }

      // 1) เช็ก sibling ถัดไป (รวม textarea/input ถ้ามี)
      if (h.nextElementSibling && !isOwnHelperElement(h.nextElementSibling)) {
        const sib = h.nextElementSibling;
        const sibRaw = sib.value !== undefined && sib.value !== null ? sib.value : (sib.innerText || '');
        if (!stopCardRe.test(sibRaw)) {
          const sibCleaned = cleanSellerNoteText(sibRaw, matchedHeading);
          if (sibCleaned && sibCleaned.length >= 2) {
            return sibCleaned;
          }
        }
      }

      // 2) ปีนขึ้น parent card ได้ถึง 6 ชั้น
      let cur = h.parentElement;
      for (let d = 0; d < 6 && cur && cur !== document.body; d++) {
        const rawCur = cur.innerText || '';
        if (stopCardRe.test(rawCur)) break;
        const cr = cur.getBoundingClientRect();
        if (cr.height > 360) break;

        const ta = cur.querySelector('textarea');
        if (ta && !isOwnHelperElement(ta) && ta.value) {
          const taCleaned = cleanSellerNoteText(ta.value, matchedHeading);
          if (taCleaned && taCleaned.length >= 2) return taCleaned;
        }

        const cleaned = cleanSellerNoteText(rawCur, matchedHeading);
        if (cleaned && cleaned.length >= 2) {
          return cleaned;
        }
        cur = cur.parentElement;
      }
    }
    return '';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  OC.isComsetItemText = isComsetItemText;
  OC.parseComsetCodeFromText = parseComsetCodeFromText;
  OC.findComsetItemElements = findComsetItemElements;
  OC.isOwnHelperElement = isOwnHelperElement;
  OC.isContextInvalidatedError = isContextInvalidatedError;
  OC.removeHelperBox = removeHelperBox;
  OC.parseTaxInvoiceFullName = parseTaxInvoiceFullName;
  OC.extractValidThaiPhone = extractValidThaiPhone;
  OC.extractValid10DigitPhone = extractValid10DigitPhone;
  OC.parseThaiTaxAddress = parseThaiTaxAddress;
  OC.hasValidTaxInvoice = hasValidTaxInvoice;
  OC.extractTaxInvoiceFromHeadings = extractTaxInvoiceFromHeadings;
  OC.isRecentlySentOrder = isRecentlySentOrder;
  OC.recordSentOrder = recordSentOrder;
  OC.extractBuyerNoteFromHeadings = extractBuyerNoteFromHeadings;
  OC.cleanSellerNoteText = cleanSellerNoteText;
  OC.extractSellerNoteFromHeadings = extractSellerNoteFromHeadings;
  OC.escapeHtml = escapeHtml;
})(window);
