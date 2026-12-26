// ==================== Side Drawer ฟอร์มกรอกข้อมูลจัดส่ง & ใบกำกับภาษีบน Zaapi ====================
(function () {
  const IHC = (window.IHC_EXT = window.IHC_EXT || {});
  const { normalizeThai, extractPhoneNumber, splitThaiPersonName, escapeHtml } = IHC;

  const DRAWER_ID = 'ihc-zaapi-form-drawer';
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

  function parseRawCustomerTextToForm(rawText) {
    const clean = normalizeThai(rawText || '').trim();
    if (!clean) return null;

    const mapUrl = extractGoogleMapsUrl(clean);
    const withoutMap = stripGoogleMapsUrl(clean);
    const parsed = IHC.zaapi?.extractChatOrderData ? IHC.zaapi.extractChatOrderData(withoutMap) : null;

    let shirtSize = '';
    const sm = clean.match(/(?:^|\n|\s)เ?สื้อ(?:\s*(?:ไซส์|size))?\s*[:：]?\s*(5XL|4XL|3XL|2XL|XL|XS|[SML])(?=$|\s|,)/i);
    if (sm && sm[1]) shirtSize = sm[1].toUpperCase();

    const firstName = parsed?.firstName || '';
    const lastName = parsed?.lastName || '';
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

    return {
      shirtSize,
      firstName,
      lastName,
      phone,
      address,
      mapUrl,
      hasVat: Boolean(vat),
      vatType: vat?.isJuristic ? 'juristic' : 'individual',
      vatFirstName: vat?.firstName || '',
      vatLastName: vat?.lastName || '',
      vatCompanyName: vat?.companyName || '',
      vatBranch: vat?.branch || '',
      vatTaxId: vat?.taxId || '',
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

    const lines = [];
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
        if (lines.length > 0) lines.push('');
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
      // เลือกช่องพิมพ์ที่อยู่ครึ่งล่างของหน้าจอ (กล่องพิมพ์แชท/โน้ตของ Zaapi)
      return r.top >= window.innerHeight * 0.35;
    });

    if (candidates.length === 0) return null;
    // ให้ความสำคัญกับช่องที่อยู่ในโซนกลางแชทและอยู่ล่างสุด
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

    // contenteditable (Draft.js / Lexical / Slate / ProseMirror)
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
    if (old) old.remove();
  }

  function toggleDrawer() {
    if (document.getElementById(DRAWER_ID)) {
      removeDrawer();
      return;
    }
    openDrawer();
  }

  function openDrawer() {
    removeDrawer();
    if (!document.body) return;

    const state = {
      shirtSize: 'ไม่รับ',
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
      vatBranch: 'สำนักงานใหญ่',
      vatTaxId: '',
      vatPhone: '',
      vatEmail: '',
      vatAddress: ''
    };

    const drawer = document.createElement('div');
    drawer.id = DRAWER_ID;
    drawer.dataset.erpHelper = '1';
    drawer.style.cssText = `
      position: fixed;
      top: 0;
      right: 0;
      width: 400px;
      max-width: 94vw;
      height: 100vh;
      z-index: 2147483645;
      background: #ffffff;
      border-left: 2px solid #00897b;
      box-shadow: -8px 0 32px rgba(15, 23, 42, 0.22);
      display: flex;
      flex-direction: column;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Tahoma, sans-serif;
      font-size: 12.5px;
      color: #0f172a;
      box-sizing: border-box;
    `;

    const inputStyle = 'width:100%;box-sizing:border-box;padding:6px 9px;border:1px solid #cbd5e1;border-radius:8px;font-size:12.5px;font-family:inherit;color:#0f172a;background:#fff;outline:none;';
    const labelStyle = 'display:block;font-size:11.5px;font-weight:700;color:#475569;margin-bottom:3px;';

    drawer.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 14px;background:linear-gradient(135deg,#00695c,#00897b);color:#ffffff;">
        <div>
          <div style="font-weight:800;font-size:14px;">ฟอร์มข้อมูลจัดส่ง &amp; ใบกำกับภาษี</div>
          <div style="font-size:11px;opacity:0.9;">มาตรฐาน One Click ERP — วางเข้าช่องแชท/โน้ต Zaapi ได้ทันที</div>
        </div>
        <button type="button" id="ihc-drw-close" style="border:none;background:rgba(255,255,255,0.18);color:#fff;width:28px;height:28px;border-radius:50%;font-size:16px;cursor:pointer;line-height:1;">×</button>
      </div>

      <div id="ihc-drw-body" style="flex:1;overflow-y:auto;padding:12px 14px;display:flex;flex-direction:column;gap:12px;">
        <!-- ช่องวางข้อความลูกค้าเพื่อแยกอัตโนมัติ -->
        <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:9px 10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;">
            <span style="font-size:11.5px;font-weight:800;color:#0f766e;">วางข้อความดิบจากลูกค้า (แยกช่องอัตโนมัติ)</span>
            <button type="button" id="ihc-drw-pull-chat" style="border:1px solid #14b8a6;background:#ffffff;color:#0f766e;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;cursor:pointer;">ดึงจากแชทล่าสุด</button>
          </div>
          <textarea id="ihc-drw-raw" rows="2" placeholder="วางข้อความที่ลูกค้าส่งมา แล้วกด แยกข้อมูล..." style="${inputStyle}resize:vertical;min-height:46px;"></textarea>
          <div style="display:flex;justify-content:flex-end;margin-top:5px;">
            <button type="button" id="ihc-drw-parse-btn" style="border:none;background:#0d9488;color:#fff;padding:4px 12px;border-radius:7px;font-size:11.5px;font-weight:700;cursor:pointer;">แยกข้อมูลใส่ช่องด้านล่าง</button>
          </div>
        </div>

        <!-- กล่องแจ้งเตือนข้อมูลไม่ครบ -->
        <div id="ihc-drw-warn" style="display:none;background:#fef2f2;border:1.5px solid #dc2626;border-radius:10px;padding:8px 10px;color:#991b1b;font-size:11.5px;line-height:1.5;"></div>

        <!-- หมวด 1: ข้อมูลจัดส่ง -->
        <div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;">
          <div style="font-weight:800;font-size:12.5px;color:#0f172a;">1. ข้อมูลจัดส่ง</div>

          <div>
            <label style="${labelStyle}">ไซส์เสื้อ</label>
            <div id="ihc-drw-shirt-pills" style="display:flex;flex-wrap:wrap;gap:4px;">
              ${SHIRT_SIZES.map(sz => `<button type="button" data-shirt="${sz}" style="padding:3px 9px;border-radius:999px;border:1px solid #cbd5e1;background:${sz === 'ไม่รับ' ? '#0f172a' : '#f8fafc'};color:${sz === 'ไม่รับ' ? '#fff' : '#334155'};font-size:11.5px;font-weight:700;cursor:pointer;">${sz}</button>`).join('')}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <div>
              <label style="${labelStyle}">ชื่อ *</label>
              <input id="ihc-f-firstName" type="text" placeholder="ชื่อ" style="${inputStyle}">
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
            <label style="${labelStyle}">Location Google Map (ไม่บังคับ)</label>
            <input id="ihc-f-mapUrl" type="text" placeholder="https://maps.app.goo.gl/..." style="${inputStyle}">
          </div>
        </div>

        <!-- หมวด 2: ใบกำกับภาษี -->
        <div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;">
          <label style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;">
            <span style="font-weight:800;font-size:12.5px;color:#0f172a;">2. ข้อมูลใบกำกับภาษี (VAT)</span>
            <input id="ihc-f-hasVat" type="checkbox" style="width:16px;height:16px;accent-color:#00897b;cursor:pointer;">
          </label>

          <div id="ihc-drw-vat-box" style="display:none;flex-direction:column;gap:8px;padding-top:4px;border-top:1px dashed #e2e8f0;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <div style="display:flex;gap:4px;">
                <button type="button" id="ihc-vat-type-ind" style="padding:4px 10px;border-radius:8px;border:1px solid #00897b;background:#00897b;color:#fff;font-size:11.5px;font-weight:700;cursor:pointer;">บุคคลธรรมดา</button>
                <button type="button" id="ihc-vat-type-jur" style="padding:4px 10px;border-radius:8px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-size:11.5px;font-weight:700;cursor:pointer;">นิติบุคคล</button>
              </div>
              <button type="button" id="ihc-vat-copy-ship" style="border:1px solid #cbd5e1;background:#f8fafc;color:#0f766e;padding:3px 8px;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer;">ใช้ข้อมูลจัดส่ง</button>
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
                  <button type="button" id="ihc-vat-hq-btn" style="flex-shrink:0;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;padding:0 8px;border-radius:7px;font-size:11px;font-weight:700;cursor:pointer;">สนง.ใหญ่</button>
                </div>
              </div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div>
                <label style="${labelStyle}">เลขผู้เสียภาษี 13 หลัก *</label>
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
        </div>

        <!-- พรีวิวข้อความที่จะวาง -->
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;">
          <div style="font-size:11px;font-weight:700;color:#64748b;margin-bottom:4px;">ตัวอย่างข้อความที่จะวาง</div>
          <pre id="ihc-drw-preview" style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:inherit;font-size:11.5px;color:#334155;line-height:1.45;min-height:34px;">(กรอกข้อมูลด้านบน)</pre>
        </div>
      </div>

      <div style="padding:10px 14px;border-top:1px solid #e2e8f0;background:#f8fafc;display:flex;flex-direction:column;gap:6px;">
        <div id="ihc-drw-toast" style="display:none;font-size:11.5px;font-weight:700;text-align:center;padding:4px 8px;border-radius:7px;"></div>
        <div style="display:flex;gap:6px;">
          <button type="button" id="ihc-drw-insert" style="flex:1;border:none;background:#00897b;color:#fff;padding:8px 10px;border-radius:9px;font-size:12.5px;font-weight:800;cursor:pointer;">วางลงช่องพิมพ์ Zaapi</button>
          <button type="button" id="ihc-drw-copy" style="border:1px solid #00897b;background:#ffffff;color:#00695c;padding:8px 12px;border-radius:9px;font-size:12.5px;font-weight:700;cursor:pointer;">คัดลอก</button>
          <button type="button" id="ihc-drw-clear" title="ล้างข้อมูลทั้งหมด" style="border:1px solid #cbd5e1;background:#ffffff;color:#64748b;padding:8px 10px;border-radius:9px;font-size:12px;font-weight:700;cursor:pointer;">ล้าง</button>
        </div>
      </div>
    `;

    document.body.appendChild(drawer);

    const $d = (sel) => drawer.querySelector(sel);
    const fieldIds = [
      'firstName', 'lastName', 'phone', 'address', 'mapUrl',
      'vatFirstName', 'vatLastName', 'vatCompanyName', 'vatBranch', 'vatTaxId', 'vatPhone', 'vatEmail', 'vatAddress'
    ];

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

    const syncStateFromDom = () => {
      for (const key of fieldIds) {
        const el = $d(`#ihc-f-${key}`);
        if (el) state[key] = el.value;
      }
      state.hasVat = Boolean($d('#ihc-f-hasVat')?.checked);
    };

    const syncDomFromState = () => {
      for (const key of fieldIds) {
        const el = $d(`#ihc-f-${key}`);
        if (el) el.value = state[key] || '';
      }
      const hasVatEl = $d('#ihc-f-hasVat');
      if (hasVatEl) hasVatEl.checked = Boolean(state.hasVat);
      $d('#ihc-drw-vat-box').style.display = state.hasVat ? 'flex' : 'none';

      const isJur = state.vatType === 'juristic';
      $d('#ihc-vat-ind-fields').style.display = isJur ? 'none' : 'grid';
      $d('#ihc-vat-jur-fields').style.display = isJur ? 'flex' : 'none';
      $d('#ihc-vat-type-ind').style.background = isJur ? '#f8fafc' : '#00897b';
      $d('#ihc-vat-type-ind').style.color = isJur ? '#334155' : '#ffffff';
      $d('#ihc-vat-type-ind').style.borderColor = isJur ? '#cbd5e1' : '#00897b';
      $d('#ihc-vat-type-jur').style.background = isJur ? '#00897b' : '#f8fafc';
      $d('#ihc-vat-type-jur').style.color = isJur ? '#ffffff' : '#334155';
      $d('#ihc-vat-type-jur').style.borderColor = isJur ? '#00897b' : '#cbd5e1';

      drawer.querySelectorAll('button[data-shirt]').forEach(btn => {
        const active = btn.dataset.shirt === state.shirtSize;
        btn.style.background = active ? '#0f172a' : '#f8fafc';
        btn.style.color = active ? '#ffffff' : '#334155';
        btn.style.borderColor = active ? '#0f172a' : '#cbd5e1';
      });
    };

    const clearFieldBorders = () => {
      for (const key of fieldIds) {
        const el = $d(`#ihc-f-${key}`);
        if (el) {
          el.style.borderColor = '#cbd5e1';
          el.style.background = '#ffffff';
        }
      }
    };

    const updatePreview = (showWarnings = false) => {
      syncStateFromDom();
      const txt = formatShippingVatText(state);
      $d('#ihc-drw-preview').textContent = txt || '(กรอกข้อมูลด้านบน)';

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
            `<div style="margin-top:6px;display:flex;justify-content:flex-end;">` +
              `<button type="button" id="ihc-drw-force-ok" style="border:1px solid #dc2626;background:#ffffff;color:#b91c1c;padding:3px 9px;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer;">ยืนยันวางแม้ยังไม่ครบ</button>` +
            `</div>`;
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
          showDrawerToast('✓ วางลงช่องพิมพ์ Zaapi เรียบร้อยแล้ว');
        } else {
          await copyToClipboard(text);
          showDrawerToast('ไม่พบช่องพิมพ์ Zaapi — คัดลอกลงคลิปบอร์ดให้แทนแล้ว (กด Ctrl+V)', true);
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

    $d('#ihc-f-hasVat').onchange = () => {
      state.hasVat = $d('#ihc-f-hasVat').checked;
      syncDomFromState();
      updatePreview(false);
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
        errs.length > 0 ? `แยกข้อมูลแล้ว — ยังขาดอีก ${errs.length} จุด` : '✓ แยกข้อมูลครบทุกช่องแล้ว',
        errs.length > 0
      );
    };

    $d('#ihc-drw-parse-btn').onclick = () => {
      applyParsedData($d('#ihc-drw-raw').value);
    };

    $d('#ihc-drw-pull-chat').onclick = () => {
      const entry = IHC.zaapi?.findLatestCustomerInfoEntry ? IHC.zaapi.findLatestCustomerInfoEntry() : null;
      if (!entry?.text) {
        showDrawerToast('ไม่พบข้อความข้อมูลลูกค้าในแชทนี้', true);
        return;
      }
      $d('#ihc-drw-raw').value = entry.text;
      applyParsedData(entry.text);
    };

    $d('#ihc-drw-insert').onclick = () => executeAction('insert', false);
    $d('#ihc-drw-copy').onclick = () => executeAction('copy', false);
    $d('#ihc-drw-clear').onclick = () => {
      Object.assign(state, {
        shirtSize: 'ไม่รับ',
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
        vatBranch: 'สำนักงานใหญ่',
        vatTaxId: '',
        vatPhone: '',
        vatEmail: '',
        vatAddress: ''
      });
      $d('#ihc-drw-raw').value = '';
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
    validateFormState,
    formatShippingVatText,
    parseRawCustomerTextToForm,
    extractGoogleMapsUrl
  };
})();
