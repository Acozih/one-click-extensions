// ==================== หน้าต่างลอย (ย้าย/ย่อได้) ฟอร์มข้อมูลจัดส่ง & ใบกำกับภาษีบน Zaapi ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});
  const { normalizeThai, extractPhoneNumber, escapeHtml } = IHC;

  const DRAWER_ID = 'ihc-zaapi-form-drawer';
  const POS_STORAGE_KEY = 'ihc_zaapi_form_pos_v1';
  const SHIRT_SIZES = ['ไม่รับ', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL'];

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
      /(?:เ?สื้อ(?:\s*(?:แถม(?:ได้เลย(?:ครับ|ค่ะ|คะ)?)?|ไซ[ซสค]์|size))?|ไซ[ซสค]์(?:\s*เ?สื้อ)?|size)[^\n]{0,35}?\(\s*(5XL|4XL|3XL|2XL|XL|XS|[SML])\s*\)/i
    );
    if (parenLabeled && parenLabeled[1]) return parenLabeled[1].toUpperCase();
    const labeled = clean.match(
      /(?:เ?สื้อ(?:\s*(?:ไซ[ซสค]์|size))?|ไซ[ซสค]์(?:\s*เ?สื้อ)?|size)\s*[:：]?\s*(5XL|4XL|3XL|2XL|XL|XS|[SML])(?=$|\s|,|\)|ครับ|ค่ะ|คะ|\.)/i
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

  function parseRawCustomerTextToForm(rawText) {
    const clean = normalizeThai(rawText || '').trim();
    if (!clean) return null;

    const mapUrl = extractGoogleMapsUrl(clean);
    const withoutMap = stripGoogleMapsUrl(clean)
      .split('\n')
      .filter(l =>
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

    let firstName = parsed?.firstName || '';
    let lastName = parsed?.lastName || '';
    if (!firstName) {
      const nameLine = withoutMap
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
    if (/^ชื่อ[\u0E00-\u0E7F]{2,}/.test(firstName)) {
      firstName = firstName.replace(/^ชื่อ/, '').trim();
    }
    const phone = parsed?.phone || extractPhoneNumber(withoutMap) || '';

    const addrParts = [
      parsed?.address || '',
      parsed?.tambon ? `ต.${parsed.tambon}` : '',
      parsed?.amphoe ? `อ.${parsed.amphoe}` : '',
      parsed?.province ? `จ.${parsed.province}` : '',
      parsed?.postalCode || ''
    ].filter(Boolean);
    const address = addrParts.join(' ').replace(/\s{2,}/g, ' ').trim();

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
    const isJur = Boolean(vat?.isJuristic || /^0\d{12}$/.test(taxDigits));

    const sbMatch = clean.match(/\b(SB-\d{4}-\d{3,6})\b/i);
    const sbCode = parsed?.sbCode || (sbMatch ? sbMatch[1].toUpperCase() : '');
    const totalAmount = parsed?.totalAmount || '';
    const depositAmount = parsed?.depositAmount || '';
    const codAmount = parsed?.codAmount && parsed.codAmount !== '0' ? parsed.codAmount : '';
    const hasOrderSummary = Boolean(sbCode || totalAmount || depositAmount || codAmount);

    return {
      shirtSize,
      firstName,
      lastName,
      phone,
      address,
      mapUrl,
      hasOrderSummary,
      sbCode,
      totalAmount,
      depositAmount,
      codAmount,
      extraNote: '',
      hasVat: Boolean(vat),
      vatType: isJur ? 'juristic' : 'individual',
      vatFirstName: vat?.firstName || '',
      vatLastName: vat?.lastName || '',
      vatCompanyName: vat?.companyName || '',
      vatBranch: vat?.branch || '',
      vatTaxId: taxDigits || vat?.taxId || '',
      vatPhone: vat?.phone || '',
      vatEmail: vat?.email || '',
      vatAddress: vatAddrParts.join(' ').replace(/\s{2,}/g, ' ').trim()
    };
  }

  function validateFormState(state) {
    const errors = [];
    const s = state || {};
    const trim = (v) => normalizeThai(String(v || '')).replace(/\s+/g, ' ').trim();
    const digits = (v) => String(v || '').replace(/\D/g, '');

    const firstName = trim(s.firstName);
    const lastName = trim(s.lastName);
    const phoneDigits = digits(s.phone);
    const address = trim(s.address);
    const mapUrl = trim(s.mapUrl);

    if (!firstName) errors.push({ field: 'firstName', label: 'ชื่อผู้รับ', reason: 'ยังไม่ได้กรอกชื่อผู้รับ' });
    if (!lastName) errors.push({ field: 'lastName', label: 'นามสกุลผู้รับ', reason: 'ยังไม่ได้กรอกนามสกุลผู้รับ' });
    if (!phoneDigits) {
      errors.push({ field: 'phone', label: 'เบอร์โทรศัพท์', reason: 'ยังไม่ได้กรอกเบอร์โทรศัพท์' });
    } else if (!/^0\d{8,9}$/.test(phoneDigits)) {
      errors.push({ field: 'phone', label: 'เบอร์โทรศัพท์', reason: 'เบอร์โทรต้องมี 9–10 หลักขึ้นต้นด้วย 0' });
    }
    if (!address) {
      errors.push({ field: 'address', label: 'ที่อยู่จัดส่ง', reason: 'ยังไม่ได้กรอกที่อยู่จัดส่ง' });
    } else if (!/\b\d{5}\b/.test(address) && !/รับสินค้าที่สาขา|รับที่ร้าน|รับหน้าร้าน/i.test(address)) {
      errors.push({ field: 'address', label: 'รหัสไปรษณีย์จัดส่ง', reason: 'ไม่พบรหัสไปรษณีย์ 5 หลักในที่อยู่จัดส่ง' });
    }
    if (mapUrl && !/^https?:\/\//i.test(mapUrl)) {
      errors.push({ field: 'mapUrl', label: 'Location Google Map', reason: 'ลิงก์แผนที่ควรขึ้นต้นด้วย https://' });
    }

    if (s.hasVat) {
      const isJuristic = s.vatType === 'juristic';
      const vatTaxDigits = digits(s.vatTaxId);
      const vatPhoneDigits = digits(s.vatPhone);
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

      if (!vatPhoneDigits) {
        errors.push({ field: 'vatPhone', label: 'เบอร์โทร (VAT)', reason: 'ยังไม่ได้กรอกเบอร์โทรในใบกำกับภาษี' });
      } else if (!/^0\d{8,9}$/.test(vatPhoneDigits)) {
        errors.push({ field: 'vatPhone', label: 'เบอร์โทร (VAT)', reason: 'เบอร์โทร VAT ต้องมี 9–10 หลักขึ้นต้นด้วย 0' });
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
      }
    }

    return errors;
  }

  function formatShippingVatText(state) {
    const s = state || {};
    const trim = (v) => normalizeThai(String(v || '')).replace(/\s+/g, ' ').trim();
    const digits = (v) => String(v || '').replace(/\D/g, '');
    const fmtBaht = (v) => {
      const n = parseFloat(String(v || '').replace(/[^\d.]/g, ''));
      if (!Number.isFinite(n) || n <= 0) return '';
      return Math.round(n).toLocaleString('en-US');
    };

    const lines = [];

    if (s.hasOrderSummary) {
      const totalFmt = fmtBaht(s.totalAmount);
      const depFmt = fmtBaht(s.depositAmount);
      const codFmt = fmtBaht(s.codAmount);
      const orderLines = [];
      if (totalFmt) {
        const isPaidFull = depFmt && depFmt === totalFmt && !codFmt;
        orderLines.push(`ยอดรวมสุทธิ: ฿${totalFmt}${isPaidFull ? ' *ชำระแล้ว*' : ''}`);
      }
      if (depFmt && (!totalFmt || depFmt !== totalFmt || codFmt)) {
        orderLines.push(`มัดจำ: ฿${depFmt}`);
      }
      if (codFmt) {
        orderLines.push(`ยอดคงเหลือ: ฿${codFmt}`);
      }
      const extraNote = trim(s.extraNote);
      if (extraNote) {
        orderLines.push(extraNote);
      }
      if (orderLines.length > 0) {
        lines.push(...orderLines, '');
      }
    }

    const shirt = trim(s.shirtSize);
    if (shirt && shirt !== 'ไม่รับ') {
      lines.push(`เสื้อ: ${shirt}`);
    }

    const fullName = [trim(s.firstName), trim(s.lastName)].filter(Boolean).join(' ');
    const phone = digits(s.phone);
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
        if (vatName) vatLines.push(vatName);
      }

      const taxId = digits(s.vatTaxId);
      if (taxId) vatLines.push(`เลขประจำตัวผู้เสียภาษี: ${taxId}`);

      const vatAddr = trim(s.vatAddress);
      if (vatAddr) vatLines.push(`ที่อยู่: ${vatAddr}`);

      const vatPhone = digits(s.vatPhone);
      if (vatPhone) vatLines.push(`เบอร์โทร: ${vatPhone}`);

      const vatEmail = trim(s.vatEmail);
      if (vatEmail) vatLines.push(`อีเมล: ${vatEmail}`);

      if (vatLines.length > 0) {
        if (lines.length > 0 && lines[lines.length - 1] !== '') lines.push('');
        lines.push('ใบกำกับภาษี:');
        lines.push(...vatLines);
      }
    }

    if (s.hasOrderSummary) {
      const sbClean = trim(s.sbCode).toUpperCase();
      if (sbClean) {
        if (lines.length > 0 && lines[lines.length - 1] !== '') lines.push('');
        lines.push('-------------------');
        lines.push(`เลขที่จัดสเปก: ${sbClean}`);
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

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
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

  function ensureLineSeedFontLoaded() {
    if (!document.head || document.getElementById('ihc-line-seed-font')) return;
    try {
      const link = document.createElement('link');
      link.id = 'ihc-line-seed-font';
      link.rel = 'stylesheet';
      link.href = 'https://cdn.jsdelivr.net/gh/lazywasabi/thai-web-fonts@7/fonts/LINESeedSansTH/LINESeedSansTH.css';
      document.head.appendChild(link);
    } catch (_) {}
  }

  function openDrawer() {
    removeDrawer();
    if (!document.body) return;
    ensureLineSeedFontLoaded();

    const defaultState = {
      shirtSize: 'ไม่รับ',
      firstName: '',
      lastName: '',
      phone: '',
      address: '',
      mapUrl: '',
      hasOrderSummary: false,
      sbCode: '',
      totalAmount: '',
      depositAmount: '',
      codAmount: '',
      extraNote: '',
      hasVat: false,
      vatType: 'individual',
      vatFirstName: '',
      vatLastName: '',
      vatCompanyName: '',
      vatBranch: 'สำนักงานใหญ่',
      vatTaxId: '',
      vatPhone: '',
      vatEmail: '',
      vatAddress: ''
    };
    const draft = loadDraft();
    const state = { ...defaultState, ...(draft || {}) };
    let isMinimized = false;
    let isManualRawOpen = false;

    let savedPos = null;
    try {
      const p = JSON.parse(localStorage.getItem(POS_STORAGE_KEY) || 'null');
      if (p && Number.isFinite(p.left) && Number.isFinite(p.top)) savedPos = p;
    } catch (_) {}

    const panelW = Math.min(416, Math.max(336, window.innerWidth - 24));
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
      background: rgba(255, 255, 255, 0.70);
      backdrop-filter: blur(22px) saturate(170%);
      -webkit-backdrop-filter: blur(22px) saturate(170%);
      border: 1.5px solid rgba(255, 255, 255, 0.88);
      border-radius: 18px;
      box-shadow: 0 24px 52px rgba(31, 38, 135, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.92);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      font-family: 'LINE Seed Sans TH', 'LINE Seed Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, sans-serif;
      font-size: 12.5px;
      color: #0f172a;
      box-sizing: border-box;
    `;

    const inputStyle = 'width:100%;box-sizing:border-box;padding:7px 10px;border:1px solid rgba(148,163,184,0.38);border-radius:10px;font-size:12.5px;font-family:inherit;color:#0f172a;background:rgba(255,255,255,0.80);outline:none;transition:border-color 0.15s,background 0.15s;';
    const labelStyle = 'display:block;font-size:11.5px;font-weight:700;color:#334155;margin-bottom:4px;';
    const cardStyle = 'background:rgba(255,255,255,0.66);border:1px solid rgba(255,255,255,0.85);border-radius:14px;padding:12px;box-shadow:0 4px 14px rgba(31,38,135,0.05);display:flex;flex-direction:column;gap:9px;';
    const secHeadStyle = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px solid rgba(148,163,184,0.22);';
    const secTitleStyle = 'font-weight:800;font-size:12.5px;color:#0f172a;display:flex;align-items:center;gap:6px;';
    const secNumStyle = 'display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:7px;background:linear-gradient(135deg,#2563eb,#7c3aed);color:#fff;font-size:11px;font-weight:800;';

    drawer.innerHTML = `
      <!-- Header (Frosted Glass) -->
      <div id="ihc-drw-header" title="ลากแถบนี้เพื่อย้ายตำแหน่งหน้าต่าง" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;background:linear-gradient(135deg,rgba(255,255,255,0.74),rgba(241,245,249,0.52));border-bottom:1px solid rgba(255,255,255,0.76);color:#0f172a;cursor:move;user-select:none;">
        <div style="min-width:0;display:flex;align-items:center;gap:8px;">
          <div style="min-width:0;">
            <div style="font-weight:800;font-size:13.5px;letter-spacing:-0.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">ฟอร์มข้อมูลจัดส่ง &amp; ใบกำกับภาษี</div>
            <div id="ihc-drw-sub" style="font-size:10.5px;color:#475569;">ลากเพื่อย้าย • กด — เพื่อย่อ</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
          <span id="ihc-drw-badge" style="padding:3px 9px;border-radius:999px;font-size:10.5px;font-weight:800;background:rgba(16,185,129,0.16);color:#047857;border:1px solid rgba(16,185,129,0.35);white-space:nowrap;">พร้อมกรอก</span>
          <button type="button" id="ihc-drw-min" title="ย่อ / ขยาย" style="border:1px solid rgba(255,255,255,0.85);background:rgba(255,255,255,0.68);color:#1e293b;width:26px;height:26px;border-radius:8px;font-size:14px;font-weight:800;cursor:pointer;line-height:1;">—</button>
          <button type="button" id="ihc-drw-close" title="ปิดหน้าต่าง" style="border:1px solid rgba(255,255,255,0.85);background:rgba(255,255,255,0.68);color:#1e293b;width:26px;height:26px;border-radius:8px;font-size:16px;cursor:pointer;line-height:1;">×</button>
        </div>
      </div>

      <!-- Body -->
      <div id="ihc-drw-body" style="flex:1;overflow-y:auto;padding:11px 12px;display:flex;flex-direction:column;gap:10px;">
        <!-- ส่วนที่ 1: ดึงข้อมูลจากแชท -->
        <div style="${cardStyle}background:rgba(255,255,255,0.74);border-color:rgba(255,255,255,0.92);gap:7px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span style="${secTitleStyle}color:#1e293b;"><span style="${secNumStyle}">1</span>ดึงข้อมูลจากแชท</span>
            <button type="button" id="ihc-drw-toggle-raw" style="border:none;background:transparent;color:#2563eb;font-size:11px;font-weight:700;cursor:pointer;text-decoration:underline;padding:0;font-family:inherit;">วางข้อความเอง ▾</button>
          </div>
          <button type="button" id="ihc-drw-pull-chat" style="width:100%;border:none;background:linear-gradient(135deg,#2563eb,#6366f1);color:#ffffff;padding:8px 12px;border-radius:10px;font-size:12.5px;font-weight:800;font-family:inherit;cursor:pointer;box-shadow:0 4px 14px rgba(59,130,246,0.30);">
            ดึงข้อมูลลูกค้าจากแชทอัตโนมัติ
          </button>
          <div id="ihc-drw-raw-wrap" style="display:none;flex-direction:column;gap:6px;padding-top:4px;border-top:1px dashed rgba(148,163,184,0.35);">
            <textarea id="ihc-drw-raw" rows="3" placeholder="วางข้อความดิบที่ลูกค้าส่งมา แล้วกด แยกข้อมูลใส่ฟอร์ม..." style="${inputStyle}resize:vertical;min-height:54px;"></textarea>
            <button type="button" id="ihc-drw-parse-btn" style="align-self:flex-end;border:1px solid rgba(59,130,246,0.45);background:rgba(255,255,255,0.85);color:#2563eb;padding:5px 12px;border-radius:8px;font-size:11.5px;font-weight:800;font-family:inherit;cursor:pointer;">แยกข้อมูลใส่ฟอร์ม</button>
          </div>
        </div>

        <!-- กล่องแจ้งเตือนข้อมูลไม่ครบ -->
        <div id="ihc-drw-warn" style="display:none;background:rgba(254,242,242,0.86);border:1.5px solid rgba(239,68,68,0.65);border-radius:12px;padding:10px 11px;color:#991b1b;font-size:11.5px;line-height:1.55;"></div>

        <!-- ส่วนที่ 2: ข้อมูลจัดส่ง -->
        <div style="${cardStyle}">
          <div style="${secHeadStyle}">
            <span style="${secTitleStyle}"><span style="${secNumStyle}">2</span>ข้อมูลจัดส่ง</span>
            <span style="font-size:11px;color:#64748b;">* จำเป็น</span>
          </div>

          <div>
            <label style="${labelStyle}">ไซส์เสื้อแถม</label>
            <div id="ihc-drw-shirt-pills" style="display:flex;flex-wrap:wrap;gap:5px;">
              ${SHIRT_SIZES.map(sz => `<button type="button" data-shirt="${sz}" style="padding:4px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.35);background:rgba(255,255,255,0.72);color:#334155;font-size:11.5px;font-weight:700;font-family:inherit;cursor:pointer;transition:all 0.12s;">${sz}</button>`).join('')}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div>
              <label style="${labelStyle}">ชื่อ *</label>
              <input id="ihc-f-firstName" type="text" placeholder="ชื่อจริง" style="${inputStyle}">
            </div>
            <div>
              <label style="${labelStyle}">นามสกุล *</label>
              <input id="ihc-f-lastName" type="text" placeholder="นามสกุล" style="${inputStyle}">
            </div>
          </div>

          <div>
            <label style="${labelStyle}">เบอร์โทรศัพท์ *</label>
            <input id="ihc-f-phone" type="text" placeholder="08xxxxxxxx" style="${inputStyle}">
          </div>

          <div>
            <label style="${labelStyle}">ที่อยู่จัดส่ง (รวม ตำบล อำเภอ จังหวัด ปณ. 5 หลัก) *</label>
            <textarea id="ihc-f-address" rows="3" placeholder="บ้านเลขที่ หมู่ ซอย ถนน ต.xxx อ.xxx จ.xxx 10xxx" style="${inputStyle}resize:vertical;"></textarea>
          </div>

          <div>
            <label style="${labelStyle}">Location Google Map <span style="font-weight:500;color:#64748b;">(ไม่บังคับ)</span></label>
            <input id="ihc-f-mapUrl" type="text" placeholder="https://maps.app.goo.gl/..." style="${inputStyle}">
          </div>
        </div>

        <!-- ส่วนที่ 3: ตัวเลือกเพิ่มเติม (พับเก็บไว้ให้สะอาดตา) -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button type="button" id="ihc-drw-add-order-btn" style="padding:8px 10px;border-radius:11px;border:1.5px dashed rgba(99,102,241,0.45);background:rgba(255,255,255,0.58);color:#3730a3;font-size:11.5px;font-weight:700;font-family:inherit;cursor:pointer;">+ เลข SB / ยอดเงิน</button>
          <button type="button" id="ihc-drw-add-vat-btn" style="padding:8px 10px;border-radius:11px;border:1.5px dashed rgba(99,102,241,0.45);background:rgba(255,255,255,0.58);color:#3730a3;font-size:11.5px;font-weight:700;font-family:inherit;cursor:pointer;">+ ใบกำกับภาษี (VAT)</button>
        </div>

        <!-- การ์ดเสริม: เลข SB & ยอดเงิน -->
        <div id="ihc-drw-order-card" style="display:none;${cardStyle}background:rgba(255,255,255,0.74);border-color:rgba(255,255,255,0.92);">
          <div style="${secHeadStyle}">
            <span style="${secTitleStyle}color:#1e293b;"><span style="${secNumStyle}">SB</span>เลขจัดสเปก &amp; ยอดเงิน</span>
            <div style="display:flex;gap:5px;">
              <button type="button" id="ihc-ord-paid-full" style="border:1px solid rgba(16,185,129,0.4);background:rgba(209,250,229,0.75);color:#047857;padding:2px 8px;border-radius:7px;font-size:11px;font-weight:700;font-family:inherit;cursor:pointer;">ชำระเต็ม</button>
              <button type="button" id="ihc-drw-hide-order-btn" style="border:1px solid rgba(248,113,113,0.45);background:rgba(254,242,242,0.8);color:#b91c1c;padding:2px 8px;border-radius:7px;font-size:11px;font-weight:700;font-family:inherit;cursor:pointer;">ซ่อน</button>
            </div>
          </div>
          <div>
            <label style="${labelStyle}">เลขที่จัดสเปก (SB-...)</label>
            <input id="ihc-f-sbCode" type="text" placeholder="SB-2612-xxxxx" style="${inputStyle}">
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
            <div>
              <label style="${labelStyle}">ยอดรวม (฿)</label>
              <input id="ihc-f-totalAmount" type="text" placeholder="38,670" style="${inputStyle}">
            </div>
            <div>
              <label style="${labelStyle}">มัดจำ (฿)</label>
              <input id="ihc-f-depositAmount" type="text" placeholder="3,000" style="${inputStyle}">
            </div>
            <div>
              <label style="${labelStyle}">คงเหลือ (฿)</label>
              <input id="ihc-f-codAmount" type="text" placeholder="0" style="${inputStyle}">
            </div>
          </div>
          <div>
            <label style="${labelStyle}">หมายเหตุเพิ่มเติม</label>
            <input id="ihc-f-extraNote" type="text" placeholder="เช่น รับสินค้าที่สาขา นครนายก / รับ 28/12/69" style="${inputStyle}">
          </div>
        </div>

        <!-- การ์ดเสริม: ใบกำกับภาษี (แสดงเฉพาะเมื่อมีข้อมูล VAT หรือกดเปิด) -->
        <div id="ihc-drw-vat-card" style="display:none;${cardStyle}background:rgba(255,255,255,0.74);border-color:rgba(255,255,255,0.92);">
          <div style="${secHeadStyle}">
            <span style="${secTitleStyle}color:#1e293b;"><span style="${secNumStyle}">V</span>ใบกำกับภาษี (VAT)</span>
            <button type="button" id="ihc-drw-hide-vat-btn" style="border:1px solid rgba(248,113,113,0.45);background:rgba(254,242,242,0.8);color:#b91c1c;padding:2px 8px;border-radius:7px;font-size:11px;font-weight:700;font-family:inherit;cursor:pointer;">ไม่มี VAT (ซ่อน)</button>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <div style="display:flex;background:rgba(148,163,184,0.16);padding:2px;border-radius:9px;gap:2px;">
              <button type="button" id="ihc-vat-type-ind" style="padding:4px 10px;border-radius:7px;border:none;background:#2563eb;color:#fff;font-size:11.5px;font-weight:700;font-family:inherit;cursor:pointer;">บุคคลธรรมดา</button>
              <button type="button" id="ihc-vat-type-jur" style="padding:4px 10px;border-radius:7px;border:none;background:transparent;color:#475569;font-size:11.5px;font-weight:700;font-family:inherit;cursor:pointer;">นิติบุคคล</button>
            </div>
            <button type="button" id="ihc-vat-copy-ship" style="border:1px solid rgba(148,163,184,0.38);background:rgba(255,255,255,0.8);color:#2563eb;padding:4px 9px;border-radius:8px;font-size:11px;font-weight:700;font-family:inherit;cursor:pointer;">ก๊อปจากจัดส่ง</button>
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
            <div>
              <label style="${labelStyle}">สำนักงานใหญ่ / สาขา *</label>
              <div style="display:flex;gap:6px;">
                <input id="ihc-f-vatBranch" type="text" value="สำนักงานใหญ่" placeholder="สำนักงานใหญ่ หรือ สาขา 00001" style="${inputStyle}">
                <button type="button" id="ihc-vat-hq-btn" style="flex-shrink:0;border:1px solid rgba(148,163,184,0.38);background:rgba(255,255,255,0.8);color:#334155;padding:0 10px;border-radius:8px;font-size:11px;font-weight:700;font-family:inherit;cursor:pointer;">สนง.ใหญ่</button>
              </div>
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div>
              <label style="${labelStyle}">เลขผู้เสียภาษี 13 หลัก * <span id="ihc-tax-chk" style="font-weight:700;"></span></label>
              <input id="ihc-f-vatTaxId" type="text" maxlength="17" placeholder="13 หลัก" style="${inputStyle}">
            </div>
            <div>
              <label style="${labelStyle}">เบอร์โทร (VAT) *</label>
              <input id="ihc-f-vatPhone" type="text" placeholder="08xxxxxxxx" style="${inputStyle}">
            </div>
          </div>

          <div>
            <label style="${labelStyle}">อีเมล (VAT) *</label>
            <input id="ihc-f-vatEmail" type="email" placeholder="name@email.com" style="${inputStyle}">
          </div>

          <div>
            <label style="${labelStyle}">ที่อยู่ใบกำกับภาษี (รวม ปณ. 5 หลัก) *</label>
            <textarea id="ihc-f-vatAddress" rows="3" placeholder="ที่อยู่ตามใบกำกับภาษี..." style="${inputStyle}resize:vertical;"></textarea>
          </div>
        </div>

        <!-- พรีวิวข้อความที่จะวาง -->
        <div style="background:rgba(255,255,255,0.68);border:1px solid rgba(255,255,255,0.88);border-radius:14px;padding:10px 12px;">
          <div style="font-size:11px;font-weight:800;color:#475569;margin-bottom:5px;letter-spacing:0.02em;">ตัวอย่างข้อความผลลัพธ์</div>
          <pre id="ihc-drw-preview" style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:11.5px;color:#0f172a;line-height:1.5;min-height:32px;">(กรอกหรือดึงข้อมูลด้านบน)</pre>
        </div>
      </div>

      <!-- Footer (Frosted Glass) -->
      <div id="ihc-drw-footer" style="padding:10px 12px;border-top:1px solid rgba(255,255,255,0.82);background:rgba(255,255,255,0.68);display:flex;flex-direction:column;gap:7px;">
        <div id="ihc-drw-toast" style="display:none;font-size:11.5px;font-weight:700;text-align:center;padding:5px 8px;border-radius:8px;"></div>
        <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:6px;">
          <button type="button" id="ihc-drw-insert" style="border:none;background:linear-gradient(135deg,#2563eb,#6366f1);color:#ffffff;padding:8px 10px;border-radius:10px;font-size:12.5px;font-weight:800;font-family:inherit;cursor:pointer;box-shadow:0 4px 14px rgba(59,130,246,0.30);">วางลงช่องแชท Zaapi</button>
          <button type="button" id="ihc-drw-copy" style="border:none;background:rgba(15,23,42,0.88);color:#ffffff;padding:8px 10px;border-radius:10px;font-size:12.5px;font-weight:700;font-family:inherit;cursor:pointer;">คัดลอกข้อความ</button>
        </div>
        <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:6px;">
          <button type="button" id="ihc-drw-admeta" style="border:1px solid rgba(147,197,253,0.75);background:rgba(239,246,255,0.78);color:#1d4ed8;padding:6px 10px;border-radius:9px;font-size:12px;font-weight:700;font-family:inherit;cursor:pointer;">ส่งวางหน้า Admeta</button>
          <button type="button" id="ihc-drw-clear" style="border:1px solid rgba(148,163,184,0.38);background:rgba(255,255,255,0.66);color:#475569;padding:6px 10px;border-radius:9px;font-size:12px;font-weight:700;font-family:inherit;cursor:pointer;">ล้างข้อมูลทั้งหมด</button>
        </div>
      </div>
    `;

    document.body.appendChild(drawer);

    const $d = (sel) => drawer.querySelector(sel);
    const fieldIds = [
      'firstName', 'lastName', 'phone', 'address', 'mapUrl',
      'sbCode', 'totalAmount', 'depositAmount', 'codAmount', 'extraNote',
      'vatFirstName', 'vatLastName', 'vatCompanyName', 'vatBranch', 'vatTaxId', 'vatPhone', 'vatEmail', 'vatAddress'
    ];

    // ระบบลากย้ายหน้าต่าง
    const headerEl = $d('#ihc-drw-header');
    let dragging = false;
    let dragOffX = 0;
    let dragOffY = 0;
    const onMouseDown = (e) => {
      if (e.target.closest('button')) return;
      dragging = true;
      const r = drawer.getBoundingClientRect();
      dragOffX = e.clientX - r.left;
      dragOffY = e.clientY - r.top;
      e.preventDefault();
    };
    const onMouseMove = (e) => {
      if (!dragging) return;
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
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    drawer.__ihcDragCleanup = () => {
      headerEl.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    // ย่อ / ขยายหน้าต่าง
    $d('#ihc-drw-min').onclick = () => {
      isMinimized = !isMinimized;
      $d('#ihc-drw-body').style.display = isMinimized ? 'none' : 'flex';
      $d('#ihc-drw-footer').style.display = isMinimized ? 'none' : 'flex';
      $d('#ihc-drw-sub').style.display = isMinimized ? 'none' : 'block';
      $d('#ihc-drw-min').textContent = isMinimized ? '+' : '—';
      drawer.style.width = isMinimized ? '290px' : `${panelW}px`;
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
      if (!badge) return;
      const hasAny = Boolean(state.firstName || state.phone || state.address);
      if (!hasAny) {
        badge.style.background = 'rgba(148,163,184,0.18)';
        badge.style.color = '#334155';
        badge.style.borderColor = 'rgba(148,163,184,0.35)';
        badge.textContent = 'พร้อมกรอก';
        return;
      }
      const errs = validateFormState(state);
      if (errs.length === 0) {
        badge.style.background = 'rgba(16,185,129,0.18)';
        badge.style.color = '#047857';
        badge.style.borderColor = 'rgba(16,185,129,0.38)';
        badge.textContent = 'ครบพร้อมวาง ✓';
      } else {
        badge.style.background = 'rgba(245,158,11,0.18)';
        badge.style.color = '#b45309';
        badge.style.borderColor = 'rgba(245,158,11,0.38)';
        badge.textContent = `ขาด ${errs.length} จุด`;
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
      $d('#ihc-drw-add-order-btn').style.display = state.hasOrderSummary ? 'none' : 'block';
      $d('#ihc-drw-order-card').style.display = state.hasOrderSummary ? 'flex' : 'none';
      $d('#ihc-drw-add-vat-btn').style.display = state.hasVat ? 'none' : 'block';
      $d('#ihc-drw-vat-card').style.display = state.hasVat ? 'flex' : 'none';

      const isJur = state.vatType === 'juristic';
      $d('#ihc-vat-ind-fields').style.display = isJur ? 'none' : 'grid';
      $d('#ihc-vat-jur-fields').style.display = isJur ? 'flex' : 'none';
      $d('#ihc-vat-type-ind').style.background = isJur ? 'transparent' : '#2563eb';
      $d('#ihc-vat-type-ind').style.color = isJur ? '#475569' : '#ffffff';
      $d('#ihc-vat-type-jur').style.background = isJur ? '#2563eb' : 'transparent';
      $d('#ihc-vat-type-jur').style.color = isJur ? '#ffffff' : '#475569';

      drawer.querySelectorAll('button[data-shirt]').forEach(btn => {
        const active = btn.dataset.shirt === state.shirtSize;
        btn.style.background = active ? '#2563eb' : 'rgba(255,255,255,0.72)';
        btn.style.color = active ? '#ffffff' : '#334155';
        btn.style.borderColor = active ? '#1d4ed8' : 'rgba(148,163,184,0.35)';
      });

      updateTaxChecksumBadge();
      updateHeaderStatusBadge();
    };

    const clearFieldBorders = () => {
      for (const key of fieldIds) {
        const el = $d(`#ihc-f-${key}`);
        if (el) {
          el.style.borderColor = 'rgba(148,163,184,0.38)';
          el.style.background = 'rgba(255,255,255,0.80)';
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
                await copyToClipboard(replyTxt);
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
          await copyToClipboard(text);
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
          await copyToClipboard(text);
          showDrawerToast('คัดลอกข้อมูลลูกค้าแล้ว');
        }
      } else {
        const copied = await copyToClipboard(text);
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

    $d('#ihc-drw-add-order-btn').onclick = () => {
      state.hasOrderSummary = true;
      syncDomFromState();
      updatePreview(false);
    };
    $d('#ihc-drw-hide-order-btn').onclick = () => {
      state.hasOrderSummary = false;
      syncDomFromState();
      updatePreview(false);
    };
    $d('#ihc-ord-paid-full').onclick = () => {
      syncStateFromDom();
      if (state.totalAmount) {
        state.depositAmount = state.totalAmount;
        state.codAmount = '';
        syncDomFromState();
        updatePreview(false);
      }
    };
    const recalcCod = () => {
      const t = parseFloat(String($d('#ihc-f-totalAmount')?.value || '').replace(/[^\d.]/g, ''));
      const d = parseFloat(String($d('#ihc-f-depositAmount')?.value || '').replace(/[^\d.]/g, ''));
      if (Number.isFinite(t) && t > 0 && Number.isFinite(d) && d >= 0 && t >= d) {
        const diff = Math.round(t - d);
        $d('#ihc-f-codAmount').value = diff > 0 ? diff.toLocaleString('en-US') : '';
      }
    };
    $d('#ihc-f-totalAmount')?.addEventListener('input', recalcCod);
    $d('#ihc-f-depositAmount')?.addEventListener('input', recalcCod);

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
      syncDomFromState();
      updatePreview(false);
    };
    $d('#ihc-vat-type-jur').onclick = () => {
      state.vatType = 'juristic';
      syncDomFromState();
      updatePreview(false);
    };
    $d('#ihc-vat-hq-btn').onclick = () => {
      state.vatBranch = 'สำนักงานใหญ่';
      syncDomFromState();
      updatePreview(false);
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
      if (parsed.firstName) state.firstName = parsed.firstName;
      if (parsed.lastName) state.lastName = parsed.lastName;
      if (parsed.phone) state.phone = parsed.phone;
      if (parsed.address) state.address = parsed.address;
      if (parsed.mapUrl) state.mapUrl = parsed.mapUrl;
      if (parsed.hasOrderSummary) {
        state.hasOrderSummary = true;
        if (parsed.sbCode) state.sbCode = parsed.sbCode;
        if (parsed.totalAmount) state.totalAmount = parsed.totalAmount;
        if (parsed.depositAmount) state.depositAmount = parsed.depositAmount;
        if (parsed.codAmount) state.codAmount = parsed.codAmount;
      }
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

    $d('#ihc-drw-parse-btn').onclick = () => {
      applyParsedData($d('#ihc-drw-raw').value);
    };

    $d('#ihc-drw-pull-chat').onclick = () => {
      const combined = IHC.zaapi?.collectRecentCustomerBubbles ? IHC.zaapi.collectRecentCustomerBubbles(6) : '';
      const entry = !combined && IHC.zaapi?.findLatestCustomerInfoEntry ? IHC.zaapi.findLatestCustomerInfoEntry() : null;
      const pulled = combined || entry?.text || '';
      if (!pulled) {
        showDrawerToast('ไม่พบข้อความข้อมูลลูกค้าในแชทนี้', true);
        return;
      }
      // รีเซ็ต state กลับเป็นค่าเริ่มต้นก่อนใส่ข้อมูลแชทใหม่ ป้องกันฟิลด์/SB/VAT ของลูกค้ารายก่อนค้างปน
      Object.assign(state, defaultState);
      clearFieldBorders();
      $d('#ihc-drw-warn').style.display = 'none';
      const rawBox = $d('#ihc-drw-raw');
      if (rawBox) rawBox.value = pulled;
      applyParsedData(pulled);
    };

    $d('#ihc-drw-insert').onclick = () => executeAction('insert', false);
    $d('#ihc-drw-admeta').onclick = () => executeAction('admeta', false);
    $d('#ihc-drw-copy').onclick = () => executeAction('copy', false);
    $d('#ihc-drw-clear').onclick = () => {
      Object.assign(state, defaultState);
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
    buildMissingInfoReply,
    extractShirtSizeFromText,
    validateFormState,
    formatShippingVatText,
    parseRawCustomerTextToForm,
    extractGoogleMapsUrl
  };
})();
