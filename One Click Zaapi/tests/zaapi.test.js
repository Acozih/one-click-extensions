const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

function createEnv() {
  const storageData = {};
  const sessionData = {};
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
    remove() {
      this.isConnected = false;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
    getBoundingClientRect() { return { top: 20, left: 20, width: 200, height: 36, right: 220, bottom: 56 }; }
  });

  const body = makeEl('body');
  global.window = {
    location: { hostname: 'app.zaapi.com', pathname: '/th/tickets', search: '?chatId=test123', href: 'https://app.zaapi.com/th/tickets?chatId=test123' },
    innerWidth: 1440,
    innerHeight: 900,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', position: 'static' })
  };
  global.document = {
    readyState: 'complete',
    body,
    documentElement: body,
    createElement: (tag) => makeEl(tag),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {}
  };
  global.localStorage = {
    getItem: () => null,
    setItem() {},
    removeItem() {}
  };
  global.sessionStorage = {
    getItem: (k) => (k in sessionData ? sessionData[k] : null),
    setItem: (k, v) => { sessionData[k] = String(v); },
    removeItem: (k) => { delete sessionData[k]; }
  };
  const sentMessages = [];
  global.chrome = {
    storage: {
      local: {
        get: async (k) => (typeof k === 'string' ? { [k]: storageData[k] } : { ...storageData }),
        set: async (obj) => Object.assign(storageData, obj)
      },
      onChanged: { addListener() {} }
    },
    runtime: {
      sendMessage: (msg, cb) => {
        sentMessages.push(msg);
        if (typeof cb === 'function') cb({ ok: true, vatFilled: msg.mode === 'vat_only', vatRdFound: false });
      },
      onMessage: { addListener() {} }
    }
  };

  for (const rel of [
    'shared/utils.js',
    'shared/thai_address_db.js',
    'shared/zaapi_bar.js',
    'platforms/zaapi.js',
    'platforms/zaapi_form_drawer.js',
    'targets/admeta.js'
  ]) {
    eval(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  }

  return { IHC: global.window.IHC_EXT, storageData, sentMessages };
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

  console.log('Running One Click Zaapi Tests...\n');

  await runTest('1. Manifest v1.0.5, version sync & isolated OCZ storage keys', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    assert.strictEqual(manifest.name, 'One Click Zaapi');
    assert.strictEqual(manifest.version, '1.0.5');
    assert.ok(manifest.permissions.includes('alarms'), 'Should include alarms permission for auto update check');
    const { IHC } = createEnv();
    assert.strictEqual(IHC.EXT_VERSION, 'v1.0.5');
    assert.strictEqual(IHC.STORAGE_KEYS.OCZ_SETTINGS, 'oczSettings');
    assert.strictEqual(IHC.STORAGE_KEYS.COPIED_CUSTOMER_FOR_ADMETA, 'oczCopiedCustomerForAdmeta');
    assert.ok(IHC.thaiAddressDb && typeof IHC.thaiAddressDb.lookupByPostalCode === 'function');
  });

  await runTest('2. Form Drawer parses shipping + Juristic VAT & builds verified Admeta payload', () => {
    const { IHC } = createEnv();
    const formState = {
      firstName: 'สมศักดิ์',
      lastName: 'รุ่งเรือง',
      phone: '0891234567',
      address: '99/1 ม.2 ต.บางพลีใหญ่ อ.บางพลี จ.สมุทรปราการ 10540',
      deliveryMode: 'shipping',
      shirtSize: 'XL',
      hasVat: true,
      vatType: 'juristic',
      vatCompanyName: 'บริษัท รุ่งเรือง เทค จำกัด',
      vatBranch: 'สาขาที่ 00001',
      vatTaxId: '0115550007125',
      vatAddress: '371/6-7 ม.8 ต.ท้ายบ้านใหม่ อ.เมืองสมุทรปราการ จ.สมุทรปราการ 10280',
      vatPhone: '',
      vatEmail: 'vat@rungruang.co.th'
    };

    const payload = IHC.zaapiFormDrawer.buildAdmetaPayloadFromFormState(formState, 'form');
    assert.strictEqual(payload.name, 'สมศักดิ์ รุ่งเรือง');
    assert.strictEqual(payload.postalCode, '10540');
    assert.strictEqual(payload.shirtSize, 'XL');
    assert.strictEqual(payload.vat.taxId, '0115550007125');
    assert.strictEqual(payload.vat.branchCode, '00001');
    assert.strictEqual(payload.vat.phone, '0891234567');
    assert.strictEqual(payload.vat.email, 'vat@rungruang.co.th');
  });

  await runTest('3. Branch pickup mode maps cleanly and clears shipping address', () => {
    const { IHC } = createEnv();
    const parsed = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(`เสื้อ 2XL
- ผู้รับ ( ธีรนันท์ ผัดเขียว )
- 0956765796
- รับเองสาขา เชียงใหม่`);
    assert.strictEqual(parsed.deliveryMode, 'pickup');
    assert.strictEqual(parsed.pickupBranch, 'เชียงใหม่');
    const payload = IHC.zaapiFormDrawer.buildAdmetaPayloadFromFormState(parsed, 'form');
    assert.strictEqual(payload.deliveryMode, 'pickup');
    assert.strictEqual(payload.address, '');
  });

  await runTest('4. Standalone Zaapi bar renders 2 buttons + compact 3-action Admeta Menu & sends OCZ message', async () => {
    const { IHC, sentMessages } = createEnv();
    const bar = IHC.uiBar.renderZaapiBar({
      hasFormDraft: true,
      customerEntry: { info: { name: 'สมชาย', phone: '0812345678', formattedText: 'ลูกค้า: สมชาย 0812345678' } },
      onCopyCustomer: async () => {},
      onAdmetaAction: async () => {},
      onOpenShippingForm: () => {}
    });
    const html = bar.children[2].innerHTML;
    assert.ok(html.includes('ocz-btn-paste-admeta'));
    assert.ok(html.includes('ocz-btn-admeta-menu-toggle'));
    assert.ok(html.includes('ocz-btn-open-shipping-form'));
    assert.ok(html.includes('ใช้ข้อมูลจากฟอร์ม ✓'));
    for (const act of ['customer_only', 'vat_only', 'pick_chat']) {
      assert.ok(html.includes(`data-action="${act}"`), `Missing action ${act}`);
    }

    const ok = await IHC.uiBar.copyCustomerInfoForAdmeta({
      name: 'สมชาย',
      formattedText: 'ลูกค้า: สมชาย',
      vat: { hasVat: true, taxId: '0115550007125', name: 'บริษัท ทดสอบ จำกัด' }
    }, { mode: 'vat_only' });
    assert.strictEqual(ok, true);
    assert.strictEqual(sentMessages[sentMessages.length - 1].type, 'OCZ_PASTE_CUSTOMER_TO_OPEN_ADMETA');
    assert.strictEqual(sentMessages[sentMessages.length - 1].mode, 'vat_only');
  });

  await runTest('5. Admeta VAT parser & Tax ID checksum work in One Click Zaapi', () => {
    const { IHC } = createEnv();
    assert.strictEqual(IHC.admeta.normalizeVatBranchCode('สำนักงานใหญ่'), '00000');
    assert.strictEqual(IHC.admeta.normalizeVatBranchCode('สาขา 2'), '00002');
    assert.strictEqual(IHC.admeta.isValidThaiTaxId13('0115550007125'), true);
    assert.strictEqual(IHC.admeta.isValidThaiTaxId13('0115550007129'), false);
  });

  await runTest('6. Separated Shipping + standalone VAT block parses accurately & ignores closed stale draft', () => {
    const { IHC } = createEnv();
    const bubble = `เสื้อ: L
ลูกค้า: ธีรภัทร์ ศรีชัยวาน 0934084034
ที่อยู่: บ้านยางโทน หมู่7 บ้านเลขที่41 ต.เทอดไทย อ.ทุ่งเขาหลวง จ.ร้อยเอ็ด 45170

VAT
นาย วัฒนศักดิ์ อื๊ดเหล็ง
24 หมู่ 9 ต.หนองตาคง อ.โป่งน้ำร้อน จ.จันทบุรี 22140 0991928244
เลขประจำตัวผู้เสียภาษี 1239900137520
normalman90@gmail.com`;

    const info = IHC.zaapi.extractCustomerInfoForAdmeta(bubble);
    assert.strictEqual(info.name, 'ธีรภัทร์ ศรีชัยวาน');
    assert.strictEqual(info.phone, '0934084034');
    assert.strictEqual(info.postalCode, '45170');
    assert.strictEqual(info.shirtSize, 'L');
    assert.ok(info.vat && info.vat.hasVat);
    assert.strictEqual(info.vat.name, 'นาย วัฒนศักดิ์ อื๊ดเหล็ง');
    assert.strictEqual(info.vat.taxId, '1239900137520');
    assert.strictEqual(info.vat.postalCode, '22140');
    assert.strictEqual(info.vat.phone, '0991928244');
    assert.strictEqual(info.vat.email, 'normalman90@gmail.com');

    // Stale draft in sessionStorage must NOT override when drawer is closed
    global.sessionStorage.setItem(IHC.zaapiFormDrawer.getDraftStorageKey(), JSON.stringify({
      firstName: 'เก่า',
      lastName: 'ค้างไว้',
      phone: '0800000000',
      address: 'ร้านเก่า 123'
    }));
    assert.strictEqual(IHC.zaapiFormDrawer.isDrawerOpen(), false);
    assert.strictEqual(IHC.zaapiFormDrawer.getVerifiedAdmetaPayload({ allowAutoClean: false }), null);
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
