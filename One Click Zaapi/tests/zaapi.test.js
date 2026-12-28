const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function createEnv() {
  const storageData = {};
  const makeEl = (tag = 'div') => ({
    tagName: String(tag).toUpperCase(),
    id: '',
    innerHTML: '',
    innerText: '',
    textContent: '',
    value: '',
    dataset: {},
    style: {},
    children: [],
    parentElement: null,
    isConnected: true,
    classList: { toggle() {}, add() {}, remove() {} },
    appendChild(child) {
      this.children.push(child);
      child.parentElement = this;
      return child;
    },
    prepend(child) {
      this.children.unshift(child);
      child.parentElement = this;
      return child;
    },
    remove() { this.isConnected = false; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() { return { top: 20, left: 20, width: 200, height: 36, right: 220, bottom: 56 }; }
  });

  const body = makeEl('body');
  global.window = {
    location: { hostname: 'app.zaapi.com', pathname: '/th/tickets', search: '?chatId=v2test', href: 'https://app.zaapi.com/th/tickets?chatId=v2test' },
    innerWidth: 1440,
    innerHeight: 900,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', position: 'static' })
  };
  global.document = {
    readyState: 'complete',
    head: makeEl('head'),
    body,
    documentElement: body,
    createElement: (tag) => makeEl(tag),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {}
  };
  global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  global.chrome = {
    storage: {
      local: {
        get: async (k) => (typeof k === 'string' ? { [k]: storageData[k] } : { ...storageData }),
        set: async (obj) => Object.assign(storageData, obj)
      },
      onChanged: { addListener() {} }
    },
    runtime: {
      sendMessage: (_msg, cb) => { if (typeof cb === 'function') cb({ ok: true }); },
      onMessage: { addListener() {} }
    }
  };

  for (const rel of [
    'shared/utils.js',
    'shared/thai_address_db.js',
    'platforms/zaapi.js',
    'targets/admeta.js',
    'ui/side_panel.js'
  ]) {
    eval(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  }

  return { IHC: global.window.IHC_EXT, storageData };
}

(async () => {
  let passed = 0;
  let failed = 0;
  async function runTest(name, fn) {
    try {
      await fn();
      console.log(`  PASS  ${name}`);
      passed++;
    } catch (err) {
      console.error(`  FAIL  ${name}\n        ${err.message}`);
      failed++;
    }
  }

  console.log('Running One Click Zaapi v2.0 Tests...\n');

  await runTest('1. Manifest v2.1.10 loads side_panel.js cleanly without old floating bar', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    assert.strictEqual(manifest.name, 'One Click Zaapi');
    assert.strictEqual(manifest.version, '2.1.10');
    assert.ok(manifest.content_scripts[0].js.includes('ui/side_panel.js'));
    assert.ok(!manifest.content_scripts[0].js.includes('shared/zaapi_bar.js'));
    const { IHC } = createEnv();
    assert.strictEqual(IHC.EXT_VERSION, 'v2.1.10');
    assert.ok(IHC.sidePanel && typeof IHC.sidePanel.resolveThaiAddressWithDb === 'function');
  });

  await runTest('2. resolveThaiAddressWithDb accurately locks "มีนบุรี มีนบุรี 10510" to แขวงมีนบุรี (NOT แสนแสบ)', () => {
    const { IHC } = createEnv();
    const res = IHC.sidePanel.resolveThaiAddressWithDb(
      '55 ถ.สุวินทวงศ์ เต็นท์รถ ราชประดิษฐ์ออโต้ สาขา ข้างปั๊ม PT ทางเข้าสนามกอล์ฟ มีนบุรี มีนบุรี กรุงเทพมหานคร 10510'
    );
    assert.strictEqual(res.postalCode, '10510');
    assert.strictEqual(res.tambon, 'มีนบุรี', `Expected มีนบุรี, got ${res.tambon}`);
    assert.strictEqual(res.amphoe, 'มีนบุรี');
    assert.strictEqual(res.ambiguous, false);
    assert.ok(res.street.includes('55 ถ.สุวินทวงศ์'));
  });

  await runTest('3. resolveThaiAddressWithDb flags ambiguous postal code when tambon is omitted', () => {
    const { IHC } = createEnv();
    const res = IHC.sidePanel.resolveThaiAddressWithDb('99/1 ถ.สุวินทวงศ์ กรุงเทพมหานคร 10510');
    assert.strictEqual(res.postalCode, '10510');
    assert.strictEqual(res.ambiguous, true, 'Should mark 10510 without tambon name as ambiguous');
    assert.strictEqual(res.tambon, '');
    assert.ok(res.candidates.length > 1);
  });

  await runTest('4. Separated Shipping + VAT bubble parses cleanly into v2.0 Side Panel & Admeta payload', () => {
    const { IHC } = createEnv();
    const bubble = `เสื้อ: L
ลูกค้า: ธีรภัทร์ ศรีชัยวาน 0934084034
ที่อยู่: บ้านยางโทน หมู่7 บ้านเลขที่41 ต.เทอดไทย อ.ทุ่งเขาหลวง จ.ร้อยเอ็ด 45170

VAT
นาย วัฒนศักดิ์ อื๊ดเหล็ง
24 หมู่ 9 ต.หนองตาคง อ.โป่งน้ำร้อน จ.จันทบุรี 22140 0991928244
เลขประจำตัวผู้เสียภาษี 1239900137520
normalman90@gmail.com`;

    let st = IHC.sidePanel.createEmptyState();
    st = IHC.sidePanel.parseShippingIntoState(bubble, st);
    assert.strictEqual(st.name, 'ธีรภัทร์ ศรีชัยวาน');
    assert.strictEqual(st.phone, '0934084034');
    assert.strictEqual(st.postalCode, '45170');
    assert.strictEqual(st.tambon, 'เทอดไทย');
    assert.strictEqual(st.shirtSize, 'L');
    assert.strictEqual(st.hasVat, true);
    assert.strictEqual(st.vatName, 'นาย วัฒนศักดิ์ อื๊ดเหล็ง');
    assert.strictEqual(st.vatTaxId, '1239900137520');
    assert.strictEqual(st.vatPostalCode, '22140');
    assert.strictEqual(st.vatTambon, 'หนองตาคง');
    assert.strictEqual(st.vatEmail, 'normalman90@gmail.com');

    const payload = IHC.sidePanel.buildAdmetaPayload(st);
    assert.strictEqual(payload.tambon, 'เทอดไทย');
    assert.strictEqual(payload.vat.tambon, 'หนองตาคง');
  });

  await runTest('5. Branch pickup & validation + missing info reply builder work accurately', () => {
    const { IHC } = createEnv();
    let st = IHC.sidePanel.createEmptyState();
    st = IHC.sidePanel.parseShippingIntoState('ลูกค้า: สมชาย ใจดี 0812345678\nรับเองสาขา รังสิต\nเสื้อ XL', st);
    assert.strictEqual(st.deliveryMode, 'pickup');
    assert.strictEqual(st.pickupBranch, 'รังสิต');
    assert.strictEqual(st.shirtSize, 'XL');
    assert.strictEqual(IHC.sidePanel.validatePanelState(st).length, 0);

    // Missing email & bad taxId triggers clear issues + reply
    st.hasVat = true;
    st.vatTaxId = '12345';
    st.vatEmail = '';
    const issues = IHC.sidePanel.validatePanelState(st);
    assert.ok(issues.some(i => i.field === 'vatTaxId'));
    assert.ok(issues.some(i => i.field === 'vatEmail'));
    const reply = IHC.sidePanel.buildMissingInfoReply(issues);
    assert.ok(reply.includes('อีเมลใบกำกับภาษี'));
  });

  await runTest('6. parseVatIntoState splits full order bubble at ที่อยู่ออกใบกำกับภาษี (no NOTEBOOK leak)', () => {
    const { IHC } = createEnv();
    const fullOrder = `สินค้าแยกชิ้น
NOTEBOOK (โน๊ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (2Y)
15,990.00
ที่อยู่ในการจัดส่ง
วิศวัสน์ จันทรกุล
55 ถ.สุวินทวงศ์ มีนบุรี มีนบุรี กรุงเทพมหานคร 10510
โทรศัพท์ : 0922739345

ที่อยู่ออกใบกำกับภาษี
ราชประดิษฐ์ออโต้ จำกัด (สำนักงานใหญ่)
1/1 ถนนนิมิตใหม่ เต็นท์รถราชประดิษฐ์ ออโต้ มีนบุรี มีนบุรี กรุงเทพมหานคร 10510
โทรศัพท์ : 0877427710
หมายเลขผู้เสียภาษี : 0105557106030
ohooho141@gmail.com`;
    let st = IHC.sidePanel.createEmptyState();
    st = IHC.sidePanel.parseVatIntoState(fullOrder, st);
    assert.strictEqual(st.vatName, 'ราชประดิษฐ์ออโต้ จำกัด');
    assert.strictEqual(st.vatBranch, 'สำนักงานใหญ่');
    assert.strictEqual(st.vatTaxId, '0105557106030');
    assert.strictEqual(st.vatPhone, '0877427710');
    assert.strictEqual(st.vatEmail, 'ohooho141@gmail.com');
    assert.strictEqual(st.vatTambon, 'มีนบุรี');
    assert.ok(!st.vatStreet.includes('NOTEBOOK'));
  });

  await runTest('7. Strips duplicate name, +66 international phone & Thailand from street address (ปวีณา)', () => {
    const { IHC } = createEnv();
    const msg = `ปวีณา ไตรยวงศ์
+66801763345
24หมู่5บ.นาซาว
หนองหัวช้าง
พรเจริญ
บึงกาฬ
38180
Thailand`;
    let st = IHC.sidePanel.createEmptyState();
    st = IHC.sidePanel.parseShippingIntoState(msg, st);
    assert.strictEqual(st.name, 'ปวีณา ไตรยวงศ์');
    assert.strictEqual(st.phone, '0801763345');
    assert.strictEqual(st.street, '24หมู่5บ.นาซาว');
    assert.strictEqual(st.postalCode, '38180');
    assert.strictEqual(st.tambon, 'หนองหัวช้าง');
    assert.strictEqual(st.amphoe, 'พรเจริญ');
    assert.strictEqual(st.province, 'บึงกาฬ');
  });

  await runTest('8. Standalone 13-digit Tax ID directly above house number does NOT cross newline or leak into VAT address', () => {
    const { IHC } = createEnv();
    const vatMsg = `ใบกำกับภาษี
นางสาวอรรถวรรณ พรหมหงษ์
3320800353228
91ม.4 ต.หนองระฆัง อ.สนม จ.สุรินทร์ 32160`;
    let st = IHC.sidePanel.createEmptyState();
    st = IHC.sidePanel.parseVatIntoState(vatMsg, st);
    assert.strictEqual(st.vatTaxId, '3320800353228');
    assert.strictEqual(st.vatName, 'นางสาวอรรถวรรณ พรหมหงษ์');
    assert.strictEqual(st.vatStreet, '91ม.4');
    assert.strictEqual(st.vatPostalCode, '32160');
    assert.strictEqual(st.vatTambon, 'หนองระฆัง');
    assert.strictEqual(st.vatAmphoe, 'สนม');
    assert.strictEqual(st.vatProvince, 'สุรินทร์');
  });

  await runTest('9. Single-line branch pickup ("สิทธินันท์ ... สาขาบางนา เสื้อไซต์L") switches to pickup & cleans name', () => {
    const { IHC } = createEnv();
    let st = IHC.sidePanel.createEmptyState();
    st = IHC.sidePanel.parseShippingIntoState('สิทธินันท์ แสนวงษ์สา เบอร์ 0622097327 สาขาบางนา เสื้อไซต์L', st);
    assert.strictEqual(st.deliveryMode, 'pickup');
    assert.strictEqual(st.pickupBranch, 'บางนา');
    assert.strictEqual(st.name, 'สิทธินันท์ แสนวงษ์สา');
    assert.strictEqual(st.phone, '0622097327');
    assert.strictEqual(st.shirtSize, 'L');
    assert.strictEqual(IHC.sidePanel.validatePanelState(st).length, 0);
  });

  await runTest('10. Bullet-prefixed branch pickup ("-เสื้อ 2xl / -กฤติยา ... / -0909858454 / -รับเองที่สาขา บางนา") parses all fields', () => {
    const { IHC } = createEnv();
    const msg = `-เสื้อ 2xl
-กฤติยา กนกวรรณากร
-0909858454
-รับเองที่สาขา บางนา`;
    let st = IHC.sidePanel.createEmptyState();
    st = IHC.sidePanel.parseShippingIntoState(msg, st);
    assert.strictEqual(st.deliveryMode, 'pickup');
    assert.strictEqual(st.pickupBranch, 'บางนา');
    assert.strictEqual(st.name, 'กฤติยา กนกวรรณากร');
    assert.strictEqual(st.phone, '0909858454');
    assert.strictEqual(st.shirtSize, '2XL');
    assert.strictEqual(IHC.sidePanel.validatePanelState(st).length, 0);
  });

  await runTest('11. quickSummarizeBubbleText formats shipping, VAT-only, and missing-field warnings without mutating panel state', () => {
    const { IHC } = createEnv();
    const shipMsg = `ชื่อ นาย ธนภัทร ยั่งยืนวณิชสกุล
ที่อยู่ 324 หมู่ 1 ต.พนมสารคาม อ.พนมสารคาม จ.ฉะเชิงเทรา
รหัสไปรษณีย์ 24120
เบอร์โทร 094-090-2240
ไซต์เสื้อ L ครับ`;
    const shipRes = IHC.sidePanel.quickSummarizeBubbleText(shipMsg);
    assert.strictEqual(shipRes.kind, 'shipping');
    assert.strictEqual(shipRes.shortWarn, '');
    assert.ok(shipRes.text.includes('เสื้อ: L'));
    assert.ok(shipRes.text.includes('ลูกค้า: นาย ธนภัทร ยั่งยืนวณิชสกุล 0940902240') || shipRes.text.includes('0940902240'));
    assert.ok(shipRes.text.includes('ต.พนมสารคาม อ.พนมสารคาม จ.ฉะเชิงเทรา 24120'));

    const vatOnlyMsg = `ใบกำกับภาษี
นางสาวอรรถวรรณ พรหมหงษ์
3320800353228
91ม.4 ต.หนองระฆัง อ.สนม จ.สุรินทร์ 32160`;
    const vatRes = IHC.sidePanel.quickSummarizeBubbleText(vatOnlyMsg);
    assert.strictEqual(vatRes.kind, 'vat');
    assert.ok(vatRes.text.startsWith('ใบกำกับภาษี:'), `Expected VAT-only output, got:\n${vatRes.text}`);
    assert.ok(vatRes.text.includes('3320800353228'));
    assert.ok(vatRes.shortWarn.includes('อีเมล'), `Expected missing email warning, got "${vatRes.shortWarn}"`);
    assert.ok(!vatRes.issues.some(i => i.field === 'postalCode' || i.field === 'street'), 'VAT-only should not flag shipping issues');
  });

  await runTest('12. isActionableBubbleText shows Hover Pill ONLY on real customer/address/VAT bubbles', () => {
    const { IHC } = createEnv();
    const ok = (txt) => IHC.sidePanel.isActionableBubbleText(txt);

    // Should SHOW
    assert.strictEqual(ok('ชื่อ นาย ธนภัทร ยั่งยืนวณิชสกุล\nที่อยู่ 324 หมู่ 1 ต.พนมสารคาม อ.พนมสารคาม จ.ฉะเชิงเทรา\n24120\n094-090-2240'), true);
    assert.strictEqual(ok('สิทธินันท์ แสนวงษ์สา เบอร์ 0622097327 สาขาบางนา เสื้อไซต์L'), true);
    assert.strictEqual(ok('ใบกำกับภาษี\nนางสาวอรรถวรรณ พรหมหงษ์\n3320800353228\n91ม.4 ต.หนองระฆัง อ.สนม จ.สุรินทร์ 32160'), true);
    assert.strictEqual(ok('account@company.co.th'), true);
    assert.strictEqual(ok('0105557106030'), true);
    assert.strictEqual(ok('ธัชพรรธน์ เปี่ยมบุญกรณ์\n0876569254'), true);

    // Should HIDE (admin spec, templates, warranty, system noise, casual questions, bare prices/SKUs)
    assert.strictEqual(ok('DEC26-D4-028 INTEL I5-12400F / RX 9050\n฿27,990\nยอดรวมสุทธิ: ฿34,580\nลูกค้า: ธีรภัทร์ 0934084034'), false);
    assert.strictEqual(ok('รบกวนลูกค้าแจ้งข้อมูลจัดส่งได้เลยครับผม\nชื่อ-นามสกุล\nที่อยู่จัดส่ง'), false);
    assert.strictEqual(ok('**การรับประกัน I HAVE CPU\nชิ้นส่วนต่างๆประกัน 3ปี\nเงื่อนไข นอก ประกัน'), false);
    assert.strictEqual(ok('เพิ่มที่อยู่ สำหรับลูกค้ารายนี้'), false);
    assert.strictEqual(ok('ไม่เอาใบกำกับภาษีครับ'), false);
    assert.strictEqual(ok('รับเองที่สาขาได้ไหมครับ'), false);
    assert.strictEqual(ok('ราคา 25990 บาทครับ'), false);
    assert.strictEqual(ok('WINDOWS 11 HOME (HAJ-00090)'), false);
  });

  await runTest('13. VAT Head Office sends branchCode=00000 and strips duplicate (สำนักงานใหญ่) from company name', () => {
    const { IHC } = createEnv();
    const st = {
      ...IHC.sidePanel.createEmptyState(),
      hasVat: true,
      vatIsJuristic: true,
      vatTaxId: '0105560137625',
      vatName: 'บริษัท เอ็มอินเทลลิเจนซ์ จำกัด (สำนักงานใหญ่)',
      vatBranch: 'สำนักงานใหญ่',
      vatStreet: '75/42 ชั้น 14 ตึกริชมอนด์',
      vatPostalCode: '10110',
      vatTambon: 'คลองตัน',
      vatAmphoe: 'คลองเตย',
      vatProvince: 'กรุงเทพมหานคร',
      vatPhone: '0944847628',
      vatEmail: 'patid@m-intelligence.tech'
    };
    const summary = IHC.sidePanel.formatPanelSummaryText(st);
    assert.ok(summary.includes('บริษัท เอ็มอินเทลลิเจนซ์ จำกัด (สำนักงานใหญ่)'), `Got:\n${summary}`);
    assert.ok(!summary.includes('(สำนักงานใหญ่) (สำนักงานใหญ่)'), `Should not duplicate (สำนักงานใหญ่), got:\n${summary}`);
    const payload = IHC.sidePanel.buildAdmetaPayload(st);
    assert.strictEqual(payload.vat.branchCode, '00000');
  });

  await runTest('14. Smart Guardrails: Email Typo Catcher (.tec / gamil.com), single-word name, missing house number & invalid zip', () => {
    const { IHC } = createEnv();
    assert.strictEqual(IHC.sidePanel.detectEmailTypo('patid@m-intelligence.tec')?.suggested, 'patid@m-intelligence.tech');
    assert.strictEqual(IHC.sidePanel.detectEmailTypo('user@gamil.com')?.suggested, 'user@gmail.com');
    assert.strictEqual(IHC.sidePanel.detectEmailTypo('acc@company.co.t')?.suggested, 'acc@company.co.th');
    assert.strictEqual(IHC.sidePanel.detectEmailTypo('ok@gmail.com'), null);

    const st = {
      ...IHC.sidePanel.createEmptyState(),
      name: 'คุณต้น',
      phone: '0891234567',
      street: 'หมู่บ้านพฤกษา ถนนสุขุมวิท',
      postalCode: '99999',
      hasVat: true,
      vatIsJuristic: true,
      vatTaxId: '0105560137625',
      vatEmail: 'patid@m-intelligence.tec'
    };
    const issues = IHC.sidePanel.validatePanelState(st);
    assert.ok(issues.some(i => i.field === 'name' && i.reason.includes('คำเดียว')), 'Should warn on single-word name');
    assert.ok(issues.some(i => i.field === 'street' && i.reason.includes('บ้านเลขที่')), 'Should warn on missing house number');
    assert.ok(issues.some(i => i.field === 'postalCode' && i.reason.includes('99999')), 'Should flag invalid Thai postal code 99999');
    const emailIssue = issues.find(i => i.field === 'vatEmail');
    assert.strictEqual(emailIssue?.suggestedEmail, 'patid@m-intelligence.tech');
  });

  await runTest('15. Juristic VAT without branch does NOT auto-assume สำนักงานใหญ่ (flags vatBranch) & keeps ถ.นวลจันทร์ intact', () => {
    const { IHC } = createEnv();
    const shipMsg = `นาย ปทิต สิริกุลชัยนันท์
41/305 หมู่บ้าน ไดมอนด์แกรนด์วิลล์ ถ.นวลจันทร์ แขวงนวลจันทร์ เขตบึงกุ่ม
กรุงเทพมหานคร 10230
เบอร์โทร 094-484-7628`;
    const vatMsg = `บริษัท เอ็มอินเทลลิเจนซ์ จำกัด
เลขประจำตัวผู้เสียภาษี 0105560137625
เลขที่ 75/42 ชั้น 14 ตึกริชมอนด์ สุขุมวิท 26 แขวง คลองตัน เขตคลองเตย กรุงเทพมหานคร 10110`;

    let st = IHC.sidePanel.createEmptyState();
    st = IHC.sidePanel.parseShippingIntoState(shipMsg, st);
    assert.ok(st.street.includes('ถ.นวลจันทร์'), `Should keep ถ.นวลจันทร์ intact, got "${st.street}"`);
    assert.strictEqual(st.tambon, 'นวลจันทร์');

    st = IHC.sidePanel.parseVatIntoState(vatMsg, st);
    assert.strictEqual(st.vatIsJuristic, true);
    assert.strictEqual(st.vatBranch, '', 'Should NOT auto-assume สำนักงานใหญ่ when customer omitted branch');
    const issues = IHC.sidePanel.validatePanelState(st);
    assert.ok(issues.some(i => i.field === 'vatBranch'), 'Should flag missing vatBranch for juristic VAT');
    const summary = IHC.sidePanel.formatPanelSummaryText(st);
    assert.ok(!summary.includes('สำนักงานใหญ่'), `Summary should not fabricate สำนักงานใหญ่, got:\n${summary}`);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
