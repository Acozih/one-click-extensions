// ==================== Automated Regression Test Suite (v2.32) ====================
// วิธีรัน: node tests/parser.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

function createBaseEnv(options = {}) {
  const storageData = {};
  const storageListeners = [];
  const elements = new Map();

  const makeSimpleEl = (tag, id = '') => {
    const el = {
      tagName: tag.toUpperCase(),
      id,
      dataset: {},
      style: {},
      attributes: {},
      children: [],
      innerText: '',
      _innerHTML: '',
      title: '',
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k] ?? null; },
      appendChild(child) {
        this.children.push(child);
        if (child.id) elements.set(child.id, child);
        return child;
      },
      insertBefore(child) {
        this.children.unshift(child);
        if (child.id) elements.set(child.id, child);
        return child;
      },
      remove() { if (this.id) elements.delete(this.id); },
      addEventListener() {},
      removeEventListener() {},
      getBoundingClientRect: () => ({ left: 100, top: 10, width: 200, height: 32, right: 300, bottom: 42 }),
      scrollIntoView() {},
      querySelector: () => null,
      querySelectorAll: () => [],
      contains: (other) => other === el
    };
    Object.defineProperty(el, 'innerHTML', {
      get() { return this._innerHTML; },
      set(v) { this._innerHTML = String(v || ''); }
    });
    return el;
  };

  global.window = {
    location: {
      hostname: options.hostname || 'app.zaapi.com',
      href: options.href || 'https://app.zaapi.com/th/tickets',
      pathname: options.pathname || '/th/tickets'
    },
    innerWidth: 1200,
    innerHeight: 800,
    addEventListener() {},
    getComputedStyle: () => ({ backgroundImage: '', backgroundColor: '' })
  };

  const body = makeSimpleEl('body');
  body.innerText = options.bodyText || '';
  global.document = {
    body,
    visibilityState: options.visibilityState || 'visible',
    createElement: (tag) => makeSimpleEl(tag),
    getElementById: (id) => elements.get(id) || null,
    querySelectorAll: (sel) => (typeof options.querySelectorAll === 'function' ? options.querySelectorAll(sel) : []),
    addEventListener() {}
  };

  global.localStorage = {
    _map: {},
    getItem(k) { return this._map[k] ?? null; },
    setItem(k, v) { this._map[k] = String(v); }
  };

  global.chrome = {
    storage: {
      local: {
        async get(keys) {
          if (typeof keys === 'string') return { [keys]: storageData[keys] };
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) out[k] = storageData[k];
            return out;
          }
          return { ...storageData };
        },
        async set(obj) {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: storageData[k], newValue: v };
            storageData[k] = v;
          }
          for (const fn of storageListeners) fn(changes, 'local');
        },
        async remove(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) delete storageData[k];
        }
      },
      onChanged: {
        addListener(fn) { storageListeners.push(fn); }
      }
    }
  };

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const jsFiles = manifest.content_scripts[0].js.filter(f => f !== 'bootstrap.js');
  for (const rel of jsFiles) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    eval(code);
  }
  // Load moved Zaapi Form Drawer + Thai Address DB from sibling One Click Zaapi for full regression coverage
  const ZAAPI_ROOT = path.resolve(ROOT, '..', 'One Click Zaapi');
  for (const rel of ['shared/thai_address_db.js', 'platforms/zaapi_form_drawer.js']) {
    const fp = path.join(ZAAPI_ROOT, rel);
    if (fs.existsSync(fp)) eval(fs.readFileSync(fp, 'utf8'));
  }

  return { IHC: window.IHC_EXT, storageData, manifest };
}

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.message}`);
  }
}

(async () => {
  console.log('Running IHC One Click Extension Regression Tests...\n');

  // 1. Manifest & Version & Module Contract
  await runTest('1. Manifest load order, version v3.26.0, and window.IHC_EXT exports', () => {
    const { IHC, manifest } = createBaseEnv();
    assert.strictEqual(manifest.manifest_version, 3);
    assert.deepStrictEqual(manifest.content_scripts[0].js, [
      'shared/utils.js',
      'shared/ui_bar.js',
      'form/ihc_filler.js',
      'platforms/zaapi.js',
      'bootstrap.js'
    ]);
    assert.strictEqual(IHC.EXT_VERSION, 'v3.26.0');
    assert.strictEqual(typeof IHC.extractSbCodeFromText, 'function');
    assert.strictEqual(typeof IHC.stripTrailingAddressAdminParts, 'function');
    assert.ok(IHC.uiBar && typeof IHC.uiBar.renderOrderBar === 'function');
    assert.ok(IHC.uiBar && typeof IHC.uiBar.applyAdmetaResultToOrder === 'function');
    assert.ok(IHC.zaapi && typeof IHC.zaapi.extractChatOrderData === 'function');
    assert.ok(IHC.formFiller && typeof IHC.formFiller.checkOrderPriceConsistency === 'function');
    assert.ok(IHC.formFiller && typeof IHC.formFiller.findRowPlusButton === 'function');
    assert.ok(IHC.formFiller && typeof IHC.formFiller.markActiveFormTab === 'function');
    assert.ok(IHC.formFiller && typeof IHC.formFiller.renderIuVerificationSummary === 'function');
  });

  // 2. normalizeThai & mapUpgradeCategoryToSection (KEYBOARD guard)
  await runTest('2. normalizeThai split sara-am & KEYBOARD not mapped to MAINBOARD', () => {
    const { IHC } = createBaseEnv();
    assert.strictEqual(IHC.normalizeThai('ส\u0E4Dานักงานใหญ่ ต\u0E4Dาบล อ\u0E4Dาเภอ'), 'สำนักงานใหญ่ ตำบล อำเภอ');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('KEYBOARD'), 'KEYBOARD');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('MAINBOARD'), 'MAINBOARD');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('M.2'), 'STORAGE');
  });

  // 3. DEC26-D4-018: Comset + ทดแทน CASE (with & without arrow) + Monitor addon + Juristic VAT
  await runTest('3. DEC26-D4-018 Comset upgrade, arrowless replace, addon 2,490, Juristic VAT', () => {
    const { IHC } = createBaseEnv();
    const msg = `DEC26-D4-018 INTEL I5 / RTX 4060
฿19,990

รายการปรับแต่ง:
ทดแทน CASE iHAVECPU IHC R03 (BLACK)(mATX) (1Y)
+2,490.- MONITOR (จอมอนิเตอร์) ACER 24" ซื้อเพิ่ม

ยอดรวมสุทธิ: ฿22,480

ลูกค้า: สมชาย ใจดี
ที่อยู่: 123/45 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540 0812345678

ขอใบกำกับภาษี
บริษัท ทดสอบ จ\u0E4Dากัด (ส\u0E4Dานักงานใหญ่) 0899998888
99/1 ถ.สุขุมวิท ต\u0E4Dาบลบางพลี อ\u0E4Dาเภอบางพลี จังหวัดสมุทรปราการ 10540
เลขประจำตัวผู้เสียภาษี 0105555123456
acc@test.co.th`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.setCode, 'DEC26-D4-018');
    assert.strictEqual(r.isDiyBuild, false);
    assert.strictEqual(r.isSeparateItem, false);
    assert.strictEqual(r.phone, '0812345678');
    assert.strictEqual(r.address, '123/45');
    assert.strictEqual(r.upgrades.length, 1);
    assert.strictEqual(r.upgrades[0].sectionName, 'CASE');
    assert.strictEqual(r.upgrades[0].isReplace, true);
    assert.strictEqual(r.upgrades[0].productName, 'iHAVECPU IHC R03 (BLACK)(mATX) (1Y)');
    assert.strictEqual(r.addonItems.length, 1);
    assert.strictEqual(r.addonItems[0].unitPrice, 2490);
    assert.strictEqual(r.vat.hasVat, true);
    assert.strictEqual(r.vat.isJuristic, true);
    assert.strictEqual(r.vat.companyName, 'บริษัท ทดสอบ จำกัด');
    assert.strictEqual(r.vat.branch, '(สำนักงานใหญ่)');
    assert.strictEqual(r.vat.phone, '0899998888');
    assert.strictEqual(r.vat.address, '99/1 ถ.สุขุมวิท');
    assert.strictEqual(r.vat.tambon, 'บางพลี');
    assert.strictEqual(r.vat.amphoe, 'บางพลี');
  });

  // 4. DEC26-D4-002: Individual VAT 10-digit phone (after name AND after postal code)
  await runTest('4. DEC26-D4-002 Individual VAT phone after name & after postal code', () => {
    const { IHC } = createBaseEnv();
    const base = `DEC26-D4-002 AMD RYZEN 5 5500GT
฿16,990

รายการปรับแต่ง:
ทดแทน CASE → iHAVECPU IHC R03 (BLACK)(mATX) (1Y)
+2,090.- MONITOR (จอมอนิเตอร์) ACER EK221Q G3BI - 21.5 IPS FHD 120Hz (3Y) ซื้อเพิ่ม

ยอดรวมสุทธิ: ฿19,080
มัดจำ: ฿3,000
ยอดคงเหลือ: ฿16,080

ลูกค้า: วัฒนศักดิ์ อิ๊ดเหล็ง 0991928244
ที่อยู่: ร้าน ธีรภัทร์ ค้าส่ง 24 หมู่ 9 ต.หนองตาคง อ.โป่งน้ำร้อน จ.จันทบุรี 22140

VAT
นาย วัฒนศักดิ์ อิ๊ดเหล็ง 0991928244
24 หมู่ 9 ต.หนองตาคง อ.โป่งน้ำร้อน จ.จันทบุรี 22140
เลขประจำตัวผู้เสียภาษี 1239900137520
normalman90@gmail.com`;

    const variant2 = base
      .replace('นาย วัฒนศักดิ์ อิ๊ดเหล็ง 0991928244', 'นาย วัฒนศักดิ์ อิ๊ดเหล็ง')
      .replace('\n24 หมู่ 9 ต.หนองตาคง อ.โป่งน้ำร้อน จ.จันทบุรี 22140', '\n24 หมู่ 9 ต.หนองตาคง อ.โป่งน้ำร้อน จ.จันทบุรี 22140 0991928244');

    for (const txt of [base, variant2]) {
      const r = IHC.zaapi.extractChatOrderData(txt);
      assert.strictEqual(r.phone, '0991928244');
      assert.strictEqual(r.vat.isJuristic, false);
      assert.strictEqual(r.vat.firstName, 'นาย วัฒนศักดิ์');
      assert.strictEqual(r.vat.lastName, 'อิ๊ดเหล็ง');
      assert.strictEqual(r.vat.phone, '0991928244');
      assert.strictEqual(r.vat.taxId, '1239900137520');
      assert.strictEqual(r.vat.address, '24 หมู่ 9');
      assert.strictEqual(r.vat.postalCode, '22140');
    }
  });

  // 5. DEC26AMD-D5-037: SSD upgrade separated from COMBO gift item
  await runTest('5. DEC26AMD-D5-037 separates SSD upgrade from COMBO gift addon', () => {
    const { IHC } = createBaseEnv();
    const msg = `DEC26AMD-D5-037 AMD RYZEN 7 7800X3D
฿52,990

รายการปรับแต่ง:
+8,100.- RAM → APACER NOX 32GB (16×2) DDR5 5200MHz
(AH5U32G52C522MBAA-2) (LT)
+3,250.- MONITOR (จอมอนิเตอร์)ACER NITRO VG240Y W3BMIIPX - 23.8 IPS FHD
240Hz (3Y) ซื้อเพิ่ม
+2,100.- SSD → KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)
COMBO (คอมโบเซ็ต) iHAVECPU GAMING BUNDLE KIT V.2 (IHC-102) ของแถม

ยอดรวมสุทธิ: ฿66,440
มัดจำ: ฿20,000
ยอดคงเหลือ: ฿46,440

เสื้อ : M
ลูกค้า : นุชดาว สิงฆาฬะ 0962082511
ที่อยู่ : 122/3 หมู่1 ตำบลไม้ขาว อำเภอถลาง จังหวัดภูเก็ต 83110`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.upgrades.length, 2);
    assert.strictEqual(r.upgrades[1].sectionName, 'STORAGE');
    assert.strictEqual(r.upgrades[1].productName, 'KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)');
    assert.strictEqual(r.addonItems.length, 2);
    assert.strictEqual(r.addonItems[0].unitPrice, 3250);
    assert.strictEqual(r.addonItems[1].productName, 'COMBO (คอมโบเซ็ต) iHAVECPU GAMING BUNDLE KIT V.2 (IHC-102)');
    assert.strictEqual(r.addonItems[1].unitPrice, 0);
    assert.strictEqual(r.shirtItem, 'เสื้อ : M');
  });

  // 6. DIY Yellow Note (SB-2612-01052): nested div, สเปค spelling, duplicate M.2 higher price to addon, meta stripped, sorted order
  await runTest('6. DIY yellow note: nested div, duplicate M.2 rule, meta stripped, PC-first sort order', () => {
    const lowerHalf = `อุปกรณ์เสริม (ซื้อเพิ่ม):
+3,890.- MICROSOFT OFFICE (ไมโครซอฟท์ออฟฟิศ) OFFICE HOME 2024 ENGLISH APAC EM MEDIALESS

ยอดรวมสุทธิ: ฿59,100
เลขที่จัดสเปก: SB-2612-01052
จัดส่ง
กนกอร นรชาญ 0987396159
ที่อยู่ เลขที่ 429 ถนนบอนด์สตรีท ตำบลบางพูด อำเภอปากเกร็ด จังหวัดนนทบุรี 11120`;

    const fullYellowNote = `L26120300003
สเปคจัดประกอบ DIY

• ฿10,990.- CPU (ซีพียู) INTEL 1700 CORE I7-14700F 2.1GHz 20C 28T (TRAY) (3Y)
• ฿2,690.- MAINBOARD (เมนบอร์ด)(1700) GIGABYTE B760M D3HP DDR5 (REV.1.0) (3Y)
• ฿8,490.- RAM (แรม) APACER PANTHER 16GB (16×1) DDR5 5200MHz (AH5U16G52C5227BAA-1) (LT)
• ฿7,990.- VGA (การ์ดจอ) GIGABYTE GEFORCE RTX 3050 WINDFORCE OC V2 6G (3Y)
• ฿8,990.- M.2 (เอสเอสดี) KINGSTON NV3 2TB PCIe 4/NVMe M.2 2280 (SNV3S/2000G) (5Y)
• ฿3,490.- M.2 (เอสเอสดี) LEXAR NM790 512GB PCIe/NVMe GEN4×4 (LNM790X512G-RNNNG) (5Y)
• ฿1,990.- PSU (อุปกรณ์จ่ายไฟ) CORSAIR CX750 - 750W (5Y)
• ฿1,290.- CASE (เคส) GIGABYTE C103 GLASS AutoRGB (BLACK)(ATX) (1Y)
• ฿850.- AIR COOLER (ซิงค์ลม) ID-COOLING SE-214-XT-V2 PLUS (2Y)
• ฿7,390.- OS (ระบบปฏิบัติการ) WINDOWS 11 PRO (ENG/64 BIT/FPP/USB/HAV-00163)
• ฿1,050.- WIRELESS PCIe ADAPTER (การ์ดไวไฟ) ASUS WIRELESS PCI EXPRESS PCE-AX3000 DUAL BAND WIFI6 BT5.0 (BULK PACK)
21:05
ความคิดเห็นภายใน

` + lowerHalf;

    function makeBubble(text, top, children = []) {
      return {
        innerText: text,
        style: {},
        getBoundingClientRect: () => ({ left: 450, top, width: 320, height: 400 }),
        contains: (other) => other === this || children.some(c => c === other || c.contains(other))
      };
    }
    const innerChild = makeBubble(lowerHalf, 300, []);
    const outerYellow = makeBubble(fullYellowNote, 100, [innerChild]);

    const { IHC } = createBaseEnv({
      querySelectorAll: () => [outerYellow, innerChild]
    });

    const entries = IHC.zaapi.findAllOrderBubbleEntries();
    assert.strictEqual(entries.length, 1);
    assert.strictEqual(entries[0].el, outerYellow);

    const r = IHC.zaapi.extractChatOrderData(entries[0].text);
    assert.strictEqual(r.isDiyBuild, true);
    assert.strictEqual(r.diyComponents.length, 8);
    const storageMain = r.diyComponents.find(c => c.sectionName === 'STORAGE');
    assert.strictEqual(storageMain.unitPrice, 3490);

    assert.strictEqual(r.addonItems.length, 4);
    assert.strictEqual(r.addonItems[0].unitPrice, 8990); // M.2 Kingston 2TB
    assert.ok(r.addonItems[1].productName.startsWith('WIRELESS PCIe ADAPTER'));
    assert.ok(!r.addonItems[1].productName.includes('21:05'));
    assert.ok(!r.addonItems[1].productName.includes('ความคิดเห็นภายใน'));
    assert.ok(r.addonItems[2].productName.startsWith('OS (ระบบปฏิบัติการ)'));
    assert.ok(r.addonItems[3].productName.startsWith('MICROSOFT OFFICE'));
  });

  // 7. Notebook SKU separate item + Size : L -> เสื้อ : L
  await runTest('7. Notebook order forced to separate item mode with extras & Size : L', () => {
    const notebookMsg = `NOTEBOOK (โน้ตบุ๊ค) HP HYPERX OMEN 15-GB0085AX (SHADOW
BLACK) (2Y)
SKU-260748738
฿41,990.00

+250.- KEYBOARD (คีย์บอร์ด) FANTECH K514 (EN/TH)
+199.- MOUSE PAD (แผ่นรองเมาส์) iHAVECPU MP012 FIRE WAR (900 ×
400 × 3 mm)

= 42,439 // ชำระแล้ว

Size : L
สุภวัฒน์ กมลภพ
064-790-2472
204 หมู่14 ต.ห้วยแย้ อ.หนองบัวระเหว จ.ชัยภูมิ 36250`;

    const bubbleEl = {
      innerText: notebookMsg,
      style: {},
      getBoundingClientRect: () => ({ left: 450, top: 300, width: 320, height: 280 }),
      contains: (other) => other === bubbleEl
    };
    const { IHC } = createBaseEnv({ querySelectorAll: () => [bubbleEl] });

    const found = IHC.zaapi.findAllOrderBubbleTexts();
    assert.strictEqual(found.length, 1);

    const r = IHC.zaapi.extractChatOrderData(found[0]);
    assert.strictEqual(r.isDiyBuild, false);
    assert.strictEqual(r.isSeparateItem, true);
    assert.strictEqual(r.setCode, '');
    assert.strictEqual(r.totalAmount, '42,439');
    assert.strictEqual(r.shirtItem, 'เสื้อ : L');
    assert.strictEqual(r.separateItems.length, 3);
    assert.strictEqual(r.separateItems[0].unitPrice, 41990);
    assert.strictEqual(r.separateItems[1].unitPrice, 250);
    assert.strictEqual(r.separateItems[2].unitPrice, 199);
  });

  // 8. Hover highlight & Price Mismatch Check
  await runTest('8. Hover highlight styles/restores bubble & Price Mismatch Check detects discrepancy', () => {
    const subtotalEl = {
      innerText: 'รวมราคาสินค้า: 55,000',
      children: [],
      getBoundingClientRect: () => ({ left: 50, top: 500, width: 160, height: 24, right: 210, bottom: 524 })
    };
    const { IHC } = createBaseEnv({
      hostname: '203.154.78.194',
      href: 'http://203.154.78.194:3000/sale-order/create',
      querySelectorAll: () => [subtotalEl]
    });

    const dummyBubble = { style: { outline: '' }, scrollIntoView() {} };
    IHC.zaapi.highlightBubbleElement(dummyBubble);
    assert.ok(dummyBubble.style.outline.includes('#00897b'));
    IHC.zaapi.clearHighlightedBubble();
    assert.strictEqual(dummyBubble.style.outline, '');

    const warnings = [];
    IHC.formFiller.checkOrderPriceConsistency({
      totalAmount: '59,100',
      depositAmount: '20,000',
      codAmount: '30,000'
    }, warnings);
    assert.ok(warnings.some(w => w.includes('มัดจำ+ปลายทาง')));
    assert.ok(warnings.some(w => w.includes('ยอดสินค้าฟอร์ม')));
  });

  // 9. VAT Juristic vs Individual detection (Tax ID 0-prefix, EN Co., Ltd., gov/org, vs Individual 1-8 prefix)
  await runTest('9. VAT Juristic detection via 0-prefixed Tax ID & expanded TH/EN keywords', () => {
    const { IHC } = createBaseEnv();
    const makeVatMsg = (entityLine, taxId) => `DEC26-D4-018 SPEC
฿19,990
ยอดรวมสุทธิ: ฿19,990
ลูกค้า: สมชาย ใจดี 0812345678
ที่อยู่: 12/3 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540

VAT
${entityLine}
12/3 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540
เลขประจำตัวผู้เสียภาษี ${taxId}`;

    // 1) English company name with 0-prefixed Tax ID -> Juristic
    const rEn = IHC.zaapi.extractChatOrderData(makeVatMsg('ABC TECH CO., LTD.', '0105560012345'));
    assert.strictEqual(rEn.vat.isJuristic, true);

    // 2) Entity with no Thai keyword but Tax ID starts with 0 -> Juristic
    const rTax0 = IHC.zaapi.extractChatOrderData(makeVatMsg('XYZ GROUP THAILAND', '0994000123456'));
    assert.strictEqual(rTax0.vat.isJuristic, true);

    // 3) Government / Cooperative keyword -> Juristic
    const rGov = IHC.zaapi.extractChatOrderData(makeVatMsg('เทศบาลเมืองบางพลี', '0994000999999'));
    assert.strictEqual(rGov.vat.isJuristic, true);

    // 4) Individual with 1-prefixed national ID -> Individual
    const rInd = IHC.zaapi.extractChatOrderData(makeVatMsg('นาย สมชาย ใจดี', '1100800123456'));
    assert.strictEqual(rInd.vat.isJuristic, false);
    assert.strictEqual(rInd.vat.firstName, 'นาย สมชาย');
    assert.strictEqual(rInd.vat.lastName, 'ใจดี');
  });

  // 10. DEC26-D4-048: Labeled ชื่อ / ชื่อ-นามสกุล / ผู้รับ, multi-line address, เบอร์โทร :, and unlabeled fallback
  await runTest('10. DEC26-D4-048 labeled name/address/phone & unlabeled multi-line address fallback', () => {
    const { IHC } = createBaseEnv();

    // 1) Exact failing real-world message DEC26-D4-048
    const msg = `DEC26-D4-048 INTEL I5-12400F 2.5GHz 6C/12T / H610M / RTX 5060 8GB / 16GB
DDR4 3200MHz / M.2 500GB / 650W (80+BRONZE) / HS
฿33,990

รายการปรับแต่ง:
ทดแทน CASE → iHAVECPU K609 (WHITE)(ATX) (1Y)

ยอดรวมสุทธิ: ฿33,990 // ชำระเงินแล้ว

เสื้อ : XL
ชื่อ : นายภทรพล ปานมี
ที่อยู่ : 900/8 บ้านพัก อบจ.สงขลา (แฟลต)  ถนนสงขลา-ระโนด ตำบลพะวง  อำเภอเมือง จังหวัด
สงขลา รหัสไปรษณีย์ 90100
เบอร์โทร : 0950906740`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.setCode, 'DEC26-D4-048');
    assert.strictEqual(r.upgrades.length, 1);
    assert.strictEqual(r.upgrades[0].sectionName, 'CASE');
    assert.strictEqual(r.upgrades[0].productName, 'iHAVECPU K609 (WHITE)(ATX) (1Y)');
    assert.strictEqual(r.upgrades[0].isReplace, true);
    assert.strictEqual(r.shirtItem, 'เสื้อ : XL');
    assert.strictEqual(r.firstName, 'นายภทรพล');
    assert.strictEqual(r.lastName, 'ปานมี');
    assert.strictEqual(r.phone, '0950906740');
    assert.strictEqual(r.address, '900/8 บ้านพัก อบจ.สงขลา (แฟลต) ถนนสงขลา-ระโนด');
    assert.strictEqual(r.tambon, 'พะวง');
    assert.strictEqual(r.amphoe, 'เมือง');
    assert.strictEqual(r.province, 'สงขลา');
    assert.strictEqual(r.postalCode, '90100');
    assert.strictEqual(r.totalAmount, '33,990');
    assert.strictEqual(r.depositAmount, '33,990');
    assert.strictEqual(r.codAmount, '0');

    // 2) Variation: ชื่อ-นามสกุล : นาย ภทรพล ปานมี (Thai title separated by space) & เบอร์ติดต่อ :
    const rTitleSpace = IHC.zaapi.extractChatOrderData(
      msg
        .replace('ชื่อ : นายภทรพล ปานมี', 'ชื่อ-นามสกุล : นาย ภทรพล ปานมี')
        .replace('เบอร์โทร : 0950906740', 'เบอร์ติดต่อ : 095-090-6740')
    );
    assert.strictEqual(rTitleSpace.firstName, 'นาย ภทรพล');
    assert.strictEqual(rTitleSpace.lastName, 'ปานมี');
    assert.strictEqual(rTitleSpace.phone, '0950906740');
    assert.strictEqual(rTitleSpace.address, '900/8 บ้านพัก อบจ.สงขลา (แฟลต) ถนนสงขลา-ระโนด');
    assert.strictEqual(rTitleSpace.province, 'สงขลา');
    assert.strictEqual(rTitleSpace.postalCode, '90100');

    // 3) Variation: ผู้รับ: สมชาย ใจดี & เบอร์มือถือ :
    const rReceiver = IHC.zaapi.extractChatOrderData(
      msg
        .replace('ชื่อ : นายภทรพล ปานมี', 'ผู้รับ: สมชาย ใจดี')
        .replace('เบอร์โทร : 0950906740', 'เบอร์มือถือ : 081 234 5678')
    );
    assert.strictEqual(rReceiver.firstName, 'สมชาย');
    assert.strictEqual(rReceiver.lastName, 'ใจดี');
    assert.strictEqual(rReceiver.phone, '0812345678');
    assert.strictEqual(rReceiver.tambon, 'พะวง');
    assert.strictEqual(rReceiver.amphoe, 'เมือง');
    assert.strictEqual(rReceiver.province, 'สงขลา');
    assert.strictEqual(rReceiver.postalCode, '90100');

    // 4) Variation: unlabeled name + 2-line address (with ที่อยู่ :) + เบอร์โทร :
    const rUnlabeledWithAddrPrefix = IHC.zaapi.extractChatOrderData(
      msg.replace('ชื่อ : นายภทรพล ปานมี', 'นายภทรพล ปานมี')
    );
    assert.strictEqual(rUnlabeledWithAddrPrefix.firstName, 'นายภทรพล');
    assert.strictEqual(rUnlabeledWithAddrPrefix.lastName, 'ปานมี');
    assert.strictEqual(rUnlabeledWithAddrPrefix.phone, '0950906740');
    assert.strictEqual(rUnlabeledWithAddrPrefix.address, '900/8 บ้านพัก อบจ.สงขลา (แฟลต) ถนนสงขลา-ระโนด');
    assert.strictEqual(rUnlabeledWithAddrPrefix.tambon, 'พะวง');
    assert.strictEqual(rUnlabeledWithAddrPrefix.amphoe, 'เมือง');
    assert.strictEqual(rUnlabeledWithAddrPrefix.province, 'สงขลา');
    assert.strictEqual(rUnlabeledWithAddrPrefix.postalCode, '90100');

    // 5) Variation: unlabeled name + 2-line unlabeled address + เบอร์โทร :
    const rUnlabeledPlain = IHC.zaapi.extractChatOrderData(
      msg
        .replace('ชื่อ : นายภทรพล ปานมี', 'นาย ภทรพล ปานมี')
        .replace('ที่อยู่ : 900/8', '900/8')
    );
    assert.strictEqual(rUnlabeledPlain.firstName, 'นาย ภทรพล');
    assert.strictEqual(rUnlabeledPlain.lastName, 'ปานมี');
    assert.strictEqual(rUnlabeledPlain.phone, '0950906740');
    assert.strictEqual(rUnlabeledPlain.address, '900/8 บ้านพัก อบจ.สงขลา (แฟลต) ถนนสงขลา-ระโนด');
    assert.strictEqual(rUnlabeledPlain.postalCode, '90100');

    // 6) Variation: unlabeled name + 2-line address + standalone phone at end (must never pick ที่อยู่ as name)
    const rUnlabeledStandalonePhone = IHC.zaapi.extractChatOrderData(
      msg
        .replace('ชื่อ : นายภทรพล ปานมี', 'นายภทรพล ปานมี')
        .replace('เบอร์โทร : 0950906740', '0950906740')
    );
    assert.strictEqual(rUnlabeledStandalonePhone.firstName, 'นายภทรพล');
    assert.strictEqual(rUnlabeledStandalonePhone.lastName, 'ปานมี');
    assert.strictEqual(rUnlabeledStandalonePhone.phone, '0950906740');
    assert.strictEqual(rUnlabeledStandalonePhone.address, '900/8 บ้านพัก อบจ.สงขลา (แฟลต) ถนนสงขลา-ระโนด');
    assert.strictEqual(rUnlabeledStandalonePhone.postalCode, '90100');

    // 7) stripPhoneFromText cleanup for Thai phone labels with spacing
    assert.strictEqual(IHC.stripPhoneFromText('เบอร์โทร : 0950906740'), '');
    assert.strictEqual(IHC.stripPhoneFromText('เบอร์ติดต่อ : 095-090-6740'), '');
    assert.strictEqual(IHC.stripPhoneFromText('เบอร์มือถือ : 095 090 6740'), '');
  });

  // 11. Zaapi chat timeline container excluded, "รหัสสินค้า: SKU-..." stripped, and "+50.- ค่าส่ง" skipped
  await runTest('11. Monitor separate item: excludes timeline container, strips รหัสสินค้า: SKU-, skips +50.- ค่าส่ง', () => {
    const monitorBubble = `MONITOR (จอมอนิเตอร์) AOC 24G50Z2/67 - 23.8 IPS FHD 240Hz(OC260Hz) (3Y)
รหัสสินค้า: SKU-260748736
฿3,150.00

+50.- ค่าส่ง

= 3,200.-

นายณภัทร พรมแก้ว 0950106788
PJ PLACE, ถ. พุทธมณฑลสาย 4 ตำบล ศาลายา อำเภอ พุทธมณฑล จังหวัด นครปฐม 73170`;

    const outerTimelineText = `ดูทิกเก็ตก่อนหน้า
ทิกเก็ต #261204WZPAPH ถูกเปิดอัตโนมัติเมื่อ 16:40
แอดครับ ผมเข้าสู่ระบบไม่ได้ อยากสั่งตัวนี้คับ
โด๋ ศุภชัย มอบหมายทิกเก็ตให้ตนเองเมื่อ 16:45
เพิ่มที่อยู่ สำหรับลูกค้ารายนี้
` + monitorBubble;

    function makeEl(text, top, children = []) {
      return {
        innerText: text,
        style: {},
        getBoundingClientRect: () => ({ left: 450, top, width: 340, height: 300 }),
        contains: (other) => other === this || children.some(c => c === other || c.contains(other))
      };
    }

    const innerBubbleEl = makeEl(monitorBubble, 300, []);
    const outerTimelineEl = makeEl(outerTimelineText, 50, [innerBubbleEl]);

    const { IHC } = createBaseEnv({
      querySelectorAll: () => [outerTimelineEl, innerBubbleEl]
    });

    const entries = IHC.zaapi.findAllOrderBubbleEntries();
    assert.strictEqual(entries.length, 1);
    assert.strictEqual(entries[0].el, innerBubbleEl);

    const r = IHC.zaapi.extractChatOrderData(entries[0].text);
    assert.strictEqual(r.isSeparateItem, true);
    assert.strictEqual(r.separateItems.length, 1);
    assert.strictEqual(r.separateItems[0].productName, 'MONITOR (จอมอนิเตอร์) AOC 24G50Z2/67 - 23.8 IPS FHD 240Hz(OC260Hz) (3Y)');
    assert.strictEqual(r.separateItems[0].unitPrice, 3150);
    assert.strictEqual(r.totalAmount, '3,200');
    assert.strictEqual(r.firstName, 'นายณภัทร');
    assert.strictEqual(r.lastName, 'พรมแก้ว');
    assert.strictEqual(r.phone, '0950106788');
  });

  // 12. NOV26-SNOW-011: "ที่อยู่ออกใบกำกับภาษี", "หมายเลขผู้เสียภาษี :", customer name, Bangkok unprefixed district
  await runTest('12. NOV26-SNOW-011: ที่อยู่ออกใบกำกับภาษี + หมายเลขผู้เสียภาษี + ชื่อลูกค้า + กทม. ดินแดง', () => {
    const { IHC } = createBaseEnv();
    const msg = `NOV26-SNOW-011 INTEL I5-12400F 2.5GHz 6C/12T / B760 / RTX 5060 TI 8GB / 16GB DDR4
3200MHz / M.2 1TB / 650W (80+SILVER) / HS
฿39,990

รายการปรับแต่ง:
ทดแทน RAM → HIKSEMI FUTURE 16GB (16×1) DDR4 3200MHz BLACK (HSC416U32C2-16G) (LT)
ทดแทน SSD → KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)

อุปกรณ์เสริม (ซื้อเพิ่ม):
+4,890.- RAM (แรม) HIKSEMI FUTURE 16GB (16×1) DDR4 3200MHz BLACK (HSC416U32C2-16G) (LT)

ยอดรวมสุทธิ: ฿44,880.- EC-20261297143

เสื้อ XL
คุณ ณัฐณิชา บุญศิริ
ห้อง 5801/618 ชั้น 20 คาซ่า คอนโด อโศก-ดินแดง ดินแดง ดินแดง กรุงเทพมหานคร 10400
โทรศัพท์ : 0610279965

ที่อยู่ออกใบกำกับภาษี
ณัฐณิชา บุญศิริ
ห้อง 5801/618 ชั้น 20 คาซ่า คอนโด อโศก-ดินแดง ดินแดง ดินแดง กรุงเทพมหานคร 10400
โทรศัพท์ : 0610279965
หมายเลขผู้เสียภาษี : 1102700627005
natnicha.boonsiri@hotmail.com

---------------------
เลขที่จัดสเปก: SB-2612-01388`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.setCode, 'NOV26-SNOW-011');
    assert.strictEqual(r.totalAmount, '44,880');
    assert.strictEqual(r.shirtItem, 'เสื้อ XL');
    assert.strictEqual(r.firstName, 'คุณ ณัฐณิชา');
    assert.strictEqual(r.lastName, 'บุญศิริ');
    assert.strictEqual(r.phone, '0610279965');
    assert.strictEqual(r.address, 'ห้อง 5801/618 ชั้น 20 คาซ่า คอนโด อโศก-ดินแดง');
    assert.strictEqual(r.postalCode, '10400');
    assert.strictEqual(r.province, 'กรุงเทพมหานคร');
    assert.ok(r.rawAddress.includes('ดินแดง'));

    assert.strictEqual(r.upgrades.length, 2);
    assert.strictEqual(r.addonItems.length, 1);
    assert.strictEqual(r.addonItems[0].unitPrice, 4890);

    assert.strictEqual(r.vat.hasVat, true);
    assert.strictEqual(r.vat.isJuristic, false);
    assert.strictEqual(r.vat.firstName, 'ณัฐณิชา');
    assert.strictEqual(r.vat.lastName, 'บุญศิริ');
    assert.strictEqual(r.vat.taxId, '1102700627005');
    assert.strictEqual(r.vat.phone, '0610279965');
    assert.strictEqual(r.vat.email, 'natnicha.boonsiri@hotmail.com');
    assert.strictEqual(r.vat.address, 'ห้อง 5801/618 ชั้น 20 คาซ่า คอนโด อโศก-ดินแดง');
    assert.strictEqual(r.vat.postalCode, '10400');
  });

  // 13. Paid single Notebook with "฿26,990 (ชำระแล้ว)" (no ยอดรวมสุทธิ / no = line) -> deposit = 26,990, cod = 0
  await runTest('13. Paid Notebook without ยอดรวมสุทธิ/= sets totalAmount/depositAmount=26,990 & cod=0 + กรุงเทพฯ', () => {
    const { IHC } = createBaseEnv();
    const msg = `NOTEBOOK (โน้ตบุ๊ค) ASUS TUF GAMING A15 FA506NCG-HN396W (GRAPHITE BLACK) (2Y)
SKU-260849326

฿26,990 (ชำระแล้ว)

จัดส่ง
ชนัญชิดา โสภณธนยศ
108/378 หมู่บ้านโกลเด้นทาวน์ (ซ.6/2)
ซอยเพชรเกษม 108 ถนนเพชรเกษม 108
แขวงหนองค้างพลู เขตหนองแขม
กรุงเทพฯ 10160
โทร 0892271613`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.isSeparateItem, true);
    assert.strictEqual(r.separateItems.length, 1);
    assert.strictEqual(r.separateItems[0].unitPrice, 26990);
    assert.strictEqual(r.totalAmount, '26,990');
    assert.strictEqual(r.depositAmount, '26,990');
    assert.strictEqual(r.codAmount, '0');
    assert.strictEqual(r.firstName, 'ชนัญชิดา');
    assert.strictEqual(r.lastName, 'โสภณธนยศ');
    assert.strictEqual(r.phone, '0892271613');
    assert.strictEqual(r.tambon, 'หนองค้างพลู');
    assert.strictEqual(r.amphoe, 'หนองแขม');
    assert.strictEqual(r.province, 'กรุงเทพมหานคร');
    assert.strictEqual(r.postalCode, '10160');
  });

  // 14. Split 2-bubble DIY note (SB-2612-01161): merges top 8 PC items + bottom 4 items, [x3 ชิ้น], standalone สำนักงานใหญ่, truncated VAT zip fallback
  await runTest('14. Split 2-bubble DIY note merges all 12 items [x3 ชิ้น], standalone สำนักงานใหญ่, truncated VAT zip', () => {
    const topNote = `สเปกจัดประกอบ DIY
-----------------
• ฿36,570.- CPU (ซีพียู) INTEL 1851 CORE ULTRA 7 270K PLUS 3.7GHz 24C 24T (3Y) [x3 ชิ้น] (฿12,190/ชิ้น)
• ฿31,470.- MAINBOARD (เมนบอร์ด)(1851) MSI MAG Z890 TOMAHAWK WIFI II (3Y) [x3 ชิ้น] (฿10,490/ชิ้น)
• ฿53,970.- RAM (แรม) KINGSTON FURY BEAST 32GB (16×2) DDR5 5600MHz BLACK (KF556C40BBK2-32) (LT) [x3 ชิ้น] (฿17,990/ชิ้น)
• ฿44,970.- VGA(การ์ดจอ) ASUS DUAL GEFORCE RTX 5050 OC EDITION - 8GB GDDR6 (DUAL-RTX5050-O8G) (3Y) [x3 ชิ้น] (฿14,990/ชิ้น)
• ฿17,370.- M.2 (เอสเอสดี) HIKSEMI FUTURE LITE 1TB PCIe/GEN4×4 HS-SSD-FUTURE LITE 1024G) (5Y) [x3 ชิ้น] (฿5,790/ชิ้น)
• ฿8,670.- PSU (อุปกรณ์จ่ายไฟ) COOLER MASTER MWE V3 - 850W (80+GOLD) (MPE-8506-ACAG-BTH) (5Y) [x3 ชิ้น] (฿2,890/ชิ้น)
• ฿5,070.- CASE (เคส) OCYPUS x iHAVECPU GAMMA C72 ARGB (BLACK) (ATX) (2Y) [x3 ชิ้น] (฿1,690/ชิ้น)
• ฿11,970.- LIQUID COOLER (ชุดน้ำปิด) ID-COOLING SL360 V2 BLACK (5Y) [x3 ชิ้น] (฿3,990/ชิ้น)`;

    const bottomNote = `ความคิดเห็นภายใน
• ฿10,170.- MONITOR (จอมอนิเตอร์) LENOVO LEGION 24-10 - 23.8 IPS FHD 240Hz (3Y) [x3 ชิ้น] (฿3,390/ชิ้น)
• ฿3,270.- MOUSE (เมาส์) LOGITECH G502 HERO MOUSE [x3 ชิ้น] (฿1,090/ชิ้น)
• ฿4,050.- KEYBOARD (คีย์บอร์ด) LOGITECH G213 PRODIGY (MEMBRANE) (RGB LED) (EN/TH) (2Y) [x3 ชิ้น] (฿1,350/ชิ้น)
• ฿1,527.- CABLE (สายจอมอนิเตอร์) VENTION DISPLAY PORT TO DISPLAY PORT 16K HD 2M (HGBHH) (5Y) [x3 ชิ้น] (฿509/ชิ้น)
-----------------
ยอดรวมสุทธิ: ฿229,077
-----------------
เลขที่จัดสเปก: SB-2612-01161

ข้อมูลลูกค้า:
สมาคมผู้ประเมินค่าทรัพย์สินแห่งประเทศไทย
อาคารสำนักงานที่ดินกรุงเทพมหานคร สาขาบางกอกน้อย ชั้น 3 ซอยจรัญสนิทวงศ์ 59 ถนนจรัญสนิทวงศ์
บางบำหรุ บางพลัด กรุงเทพมหานคร 10700
0616354195

ข้อมูลใบกำกับภาษี:
สมาคมผู้ประเมินค่าทรัพย์สินแห่งประเทศไทย
สำนักงานใหญ่
0993000174976
อาคารสำนักงานที่ดินกรุงเทพมหานคร สาขาบางกอกน้อย ชั้น 3 ซอยจรัญสนิทวงศ์ 59 ถนนจรัญสนิทวงศ์
บางบำหรุ บางพลัด กรุงเทพมหานคร 10`;

    const topEl = {
      innerText: topNote,
      style: {},
      getBoundingClientRect: () => ({ left: 450, top: 50, bottom: 420, width: 350, height: 370 }),
      contains: (other) => other === topEl
    };
    const bottomEl = {
      innerText: bottomNote,
      style: {},
      getBoundingClientRect: () => ({ left: 450, top: 430, bottom: 880, width: 350, height: 450 }),
      contains: (other) => other === bottomEl
    };

    const { IHC } = createBaseEnv({
      querySelectorAll: () => [topEl, bottomEl]
    });

    const entries = IHC.zaapi.findAllOrderBubbleEntries();
    assert.strictEqual(entries.length, 1);

    const r = IHC.zaapi.extractChatOrderData(entries[0].text);
    assert.strictEqual(r.isDiyBuild, true);
    assert.strictEqual(r.diyComponents.length, 9); // CPU, MB, RAM, VGA, STORAGE, PSU, CASE, COOLING, MONITOR
    assert.ok(r.diyComponents.every(c => c.quantity === 3));
    assert.strictEqual(r.addonItems.length, 3); // MOUSE, KEYBOARD, CABLE
    assert.ok(r.addonItems.every(a => a.quantity === 3));
    assert.strictEqual(r.totalAmount, '229,077');
    assert.strictEqual(r.firstName, 'สมาคมผู้ประเมินค่าทรัพย์สินแห่งประเทศไทย');
    assert.strictEqual(r.postalCode, '10700');
    assert.strictEqual(r.vat.hasVat, true);
    assert.strictEqual(r.vat.isJuristic, true);
    assert.strictEqual(r.vat.companyName, 'สมาคมผู้ประเมินค่าทรัพย์สินแห่งประเทศไทย');
    assert.strictEqual(r.vat.branch, 'สำนักงานใหญ่');
    assert.strictEqual(r.vat.taxId, '0993000174976');
    assert.strictEqual(r.vat.postalCode, '10700');
    assert.ok(!r.vat.address.includes('สำนักงานใหญ่'));
  });

  // 15. stripTrailingAddressAdminParts strips trailing unprefixed แขวง/ตำบล + เขต/อำเภอ without damaging building/condo/street names
  await runTest('15. stripTrailingAddressAdminParts removes trailing บางบำหรุ บางพลัด while keeping อโศก-ดินแดง & building names', () => {
    const { IHC } = createBaseEnv();

    // User's exact Bangkok case (unprefixed บางบำหรุ บางพลัด at the end, building name contains กรุงเทพมหานคร & สาขาบางกอกน้อย)
    assert.strictEqual(
      IHC.stripTrailingAddressAdminParts(
        'อาคารสำนักงานที่ดินกรุงเทพมหานคร สาขาบางกอกน้อย ชั้น 3 ซอยจรัญสนิทวงศ์ 59 ถนนจรัญสนิทวงศ์ บางบำหรุ บางพลัด',
        { tambon: 'บางบำหรุ', amphoe: 'บางพลัด', province: 'กรุงเทพมหานคร' }
      ),
      'อาคารสำนักงานที่ดินกรุงเทพมหานคร สาขาบางกอกน้อย ชั้น 3 ซอยจรัญสนิทวงศ์ 59 ถนนจรัญสนิทวงศ์'
    );

    // Condo name containing hyphenated district name must NOT be damaged
    assert.strictEqual(
      IHC.stripTrailingAddressAdminParts(
        'ห้อง 5801/618 ชั้น 20 คาซ่า คอนโด อโศก-ดินแดง',
        { tambon: 'ดินแดง', amphoe: 'ดินแดง', province: 'กรุงเทพมหานคร' }
      ),
      'ห้อง 5801/618 ชั้น 20 คาซ่า คอนโด อโศก-ดินแดง'
    );

    // Repeated unprefixed district after hyphenated condo name strips only the trailing tokens
    assert.strictEqual(
      IHC.stripTrailingAddressAdminParts(
        'ห้อง 5801/618 ชั้น 20 คาซ่า คอนโด อโศก-ดินแดง ดินแดง ดินแดง',
        { tambon: 'ดินแดง', amphoe: 'ดินแดง', province: 'กรุงเทพมหานคร' }
      ),
      'ห้อง 5801/618 ชั้น 20 คาซ่า คอนโด อโศก-ดินแดง'
    );

    // Comma-separated unprefixed subdistrict + district
    assert.strictEqual(
      IHC.stripTrailingAddressAdminParts(
        '123/4 ถ.สุขุมวิท, คลองเตยเหนือ, วัฒนา',
        { tambon: 'คลองเตยเหนือ', amphoe: 'วัฒนา', province: 'กรุงเทพมหานคร' }
      ),
      '123/4 ถ.สุขุมวิท'
    );

    // Provincial unprefixed "<tambon> เมือง" when amphoe is "เมือง<province>"
    assert.strictEqual(
      IHC.stripTrailingAddressAdminParts(
        '88/9 หมู่ 2 แสนสุข เมือง ชลบุรี',
        { tambon: 'แสนสุข', amphoe: 'เมืองชลบุรี', province: 'ชลบุรี' }
      ),
      '88/9 หมู่ 2'
    );

    // Guard: street name matching amphoe with space after ถนน must NOT be stripped
    assert.strictEqual(
      IHC.stripTrailingAddressAdminParts(
        '123/45 ถนน บางพลัด',
        { tambon: 'บางบำหรุ', amphoe: 'บางพลัด', province: 'กรุงเทพมหานคร' }
      ),
      '123/45 ถนน บางพลัด'
    );
  });

  // 16. findRowPlusButton locates SVG icon "+" button on DIY rows (no trash) and Addon rows (with trash)
  await runTest('16. findRowPlusButton selects SVG "+" button on DIY row (no trash) & Addon row (with trash)', () => {
    const makeNode = (tag, left, top, width, height, text = '') => ({
      tagName: tag.toUpperCase(),
      innerText: text,
      textContent: text,
      style: {},
      getAttribute: () => null,
      getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height })
    });

    // DIY row layout: [sectionInput]  [ - (SVG) ] [ qty (1) ] [ + (SVG) ]  [ price ]
    const diyInput = makeNode('input', 20, 100, 700, 36);
    const diyMinusBtn = makeNode('button', 740, 102, 32, 32, '');
    const diyPlusBtn = makeNode('button', 810, 102, 32, 32, '');

    // Addon row layout: [prodInput] [ price ] [ - (SVG) ] [ qty (1) ] [ + (SVG) ] [ trash (SVG) ]
    const addonInput = makeNode('input', 20, 220, 600, 36);
    const addonMinusBtn = makeNode('button', 740, 222, 32, 32, '');
    const addonPlusBtn = makeNode('button', 810, 222, 32, 32, '');
    const addonTrashBtn = makeNode('button', 860, 222, 32, 32, '');

    const allBtns = [diyMinusBtn, diyPlusBtn, addonMinusBtn, addonPlusBtn, addonTrashBtn];
    const { IHC } = createBaseEnv({
      querySelectorAll: (sel) => (sel.includes('button') ? allBtns : [])
    });

    assert.strictEqual(IHC.formFiller.findRowPlusButton(diyInput, { hasTrashButton: false }), diyPlusBtn);
    assert.strictEqual(IHC.formFiller.findRowPlusButton(addonInput, { hasTrashButton: true }), addonPlusBtn);
  });

  // 17. DIY compact stepper using <div>/<span> "+" (non-button), SVG span next to qty input, and direct input fallback
  await runTest('17. DIY stepper supports div/span "+", SVG next to qty input, and direct qty input fallback', async () => {
    const makeNode = (tag, left, top, width, height, opts = {}) => ({
      tagName: tag.toUpperCase(),
      innerText: opts.text || '',
      textContent: opts.text || '',
      value: opts.value || '',
      children: opts.children || [],
      style: {},
      disabled: Boolean(opts.disabled),
      readOnly: Boolean(opts.readOnly),
      getAttribute: () => null,
      querySelector: (s) => (opts.hasSvg && s === 'svg' ? { tagName: 'svg' } : null),
      contains: (other) => other === this,
      scrollIntoView: () => {},
      focus: () => {},
      dispatchEvent: () => {},
      click: opts.onClick || (() => {}),
      getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height })
    });

    // Case A: DIY stepper built with <div>-</div> <input value="1"> <div>+</div> (no <button>)
    const rowAInput = makeNode('input', 20, 100, 700, 36);
    const rowAQty = makeNode('input', 762, 102, 34, 30, { value: '1' });
    let divPlusClicks = 0;
    const rowAMinusDiv = makeNode('div', 738, 102, 24, 30, { text: '-' });
    const rowAPlusDiv = makeNode('div', 796, 102, 24, 30, {
      text: '+',
      onClick: () => {
        divPlusClicks++;
        rowAQty.value = String(parseInt(rowAQty.value, 10) + 1);
      }
    });
    const rowAPrice = makeNode('input', 830, 102, 80, 30, { value: '12,190' });

    // Case B: DIY stepper with SVG inside <span> (no text, no <button>) right next to <input value="1">
    const rowBInput = makeNode('input', 20, 200, 700, 36);
    const rowBQty = makeNode('input', 762, 202, 34, 30, { value: '1' });
    const rowBMinusSpan = makeNode('span', 738, 202, 24, 30, { hasSvg: true });
    const rowBPlusSpan = makeNode('span', 796, 202, 24, 30, { hasSvg: true });
    const rowBPrice = makeNode('input', 830, 202, 80, 30, { value: '3,990' });

    // Case C: Non-responsive plus icon falls back to directly setting editable qty <input> (with separate price input on right)
    const rowCInput = makeNode('input', 20, 300, 700, 36);
    const rowCQty = makeNode('input', 762, 302, 34, 30, { value: '1' });
    const rowCPlusDead = makeNode('span', 796, 302, 24, 30, { text: '+' });
    const rowCPrice = makeNode('input', 830, 302, 80, 30, { value: '5,790' });

    const allNodes = [
      rowAInput, rowAMinusDiv, rowAQty, rowAPlusDiv, rowAPrice,
      rowBInput, rowBMinusSpan, rowBQty, rowBPlusSpan, rowBPrice,
      rowCInput, rowCQty, rowCPlusDead, rowCPrice
    ];
    const allInputs = [rowAInput, rowAQty, rowAPrice, rowBInput, rowBQty, rowBPrice, rowCInput, rowCQty, rowCPrice];

    const { IHC } = createBaseEnv({
      querySelectorAll: (sel) => {
        if (sel.startsWith('input:not')) return allInputs;
        if (sel.includes('div') || sel.includes('span')) return allNodes;
        return [];
      }
    });

    // Verify Case A finds <div>+</div> and clicks it exactly 2 times -> qty = 3
    assert.strictEqual(IHC.formFiller.findRowPlusButton(rowAInput, { hasTrashButton: false }), rowAPlusDiv);
    await IHC.formFiller.clickRowQuantityPlus(rowAInput, 3, { hasTrashButton: false });
    assert.strictEqual(divPlusClicks, 2);
    assert.strictEqual(rowAQty.value, '3');

    // Verify Case B finds SVG <span> immediately right of rowBQty
    assert.strictEqual(IHC.formFiller.findRowPlusButton(rowBInput, { hasTrashButton: false }), rowBPlusSpan);

    // Verify Case C falls back to setting editable qty <input> directly to "3"
    await IHC.formFiller.clickRowQuantityPlus(rowCInput, 3, { hasTrashButton: false });
    assert.strictEqual(rowCQty.value, '3');
  });

  // 18. buildProductSearchFallbacks (×/x + part code) & DIY price="0" input never mistaken for quantity
  await runTest('18. Product search fallbacks (16x2->16×2, GEN4x4->GEN4×4, part code) & DIY price="0" never overwritten by qty', async () => {
    const makeNode = (tag, left, top, width, height, opts = {}) => ({
      tagName: tag.toUpperCase(),
      innerText: opts.text || '',
      textContent: opts.text || '',
      value: opts.value || '',
      children: [],
      style: {},
      disabled: false,
      readOnly: false,
      getAttribute: () => null,
      querySelector: () => null,
      contains: (other) => other === this,
      scrollIntoView: () => {},
      focus: () => {},
      dispatchEvent: () => {},
      click: opts.onClick || (() => {}),
      getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height })
    });

    // DIY row where qty is a <div>1</div> and the ONLY <input> on the right is price="0"
    const prodInp = makeNode('input', 20, 100, 700, 36);
    const qtySpan = makeNode('div', 762, 102, 34, 30, { text: '1' });
    const minusDiv = makeNode('div', 738, 102, 24, 30, { text: '-' });
    const plusDiv = makeNode('div', 796, 102, 24, 30, {
      text: '+',
      onClick: () => {
        const next = String(parseInt(qtySpan.innerText, 10) + 1);
        qtySpan.innerText = next;
        qtySpan.textContent = next;
      }
    });
    const priceZeroInp = makeNode('input', 830, 102, 80, 30, { value: '0' });

    const { IHC } = createBaseEnv({
      querySelectorAll: (sel) => {
        if (sel.startsWith('input:not')) return [prodInp, priceZeroInp];
        if (sel.includes('div') || sel.includes('span')) return [minusDiv, qtySpan, plusDiv];
        return [];
      }
    });

    // 1) Fallback queries for RAM (16x2 -> 16×2 + KF556C40BBK2-32) & M.2 (GEN4x4 -> GEN4×4 + HS-SSD-FUTURE LITE 1024G)
    const ramFallbacks = IHC.formFiller.buildProductSearchFallbacks(
      'RAM (แรม) KINGSTON FURY BEAST 32GB (16x2) DDR5 5600MHz BLACK (KF556C40BBK2-32) (LT)'
    );
    assert.ok(ramFallbacks.some(q => q.includes('16×2')));
    assert.ok(ramFallbacks.includes('KF556C40BBK2-32'));
    assert.ok(ramFallbacks.includes('KINGSTON FURY BEAST 32GB'));

    const ssdFallbacks = IHC.formFiller.buildProductSearchFallbacks(
      'M.2 (เอสเอสดี) HIKSEMI FUTURE LITE 1TB PCIe/GEN4x4 HS-SSD-FUTURE LITE 1024G) (5Y)'
    );
    assert.ok(ssdFallbacks.some(q => q.includes('GEN4×4')));
    assert.ok(ssdFallbacks.some(q => q.includes('HS-SSD-FUTURE LITE 1024G')));
    assert.ok(ssdFallbacks.includes('HIKSEMI FUTURE LITE 1TB'));

    // 2) findRowQuantityElement picks qtySpan (NOT priceZeroInp), increments qty to 3, and leaves priceZeroInp = "0"
    assert.strictEqual(IHC.formFiller.findRowQuantityElement(prodInp, { hasTrashButton: false }), qtySpan);
    await IHC.formFiller.clickRowQuantityPlus(prodInp, 3, { hasTrashButton: false });
    assert.strictEqual(qtySpan.innerText, '3');
    assert.strictEqual(priceZeroInp.value, '0');
  });

  // 19. Notebook order with unprefixed provincial address (5-digit zip + house number / โทรศัพท์ :) & negative chat bubble guard
  await runTest('19. Notebook bubble with unprefixed address (86000) & โทรศัพท์ : detected + parsed cleanly without false positives', () => {
    const notebookOrderMsg = `NOTEBOOK (โน้ตบุ๊ค) ASUS TUF GAMING A16 FA608UMI-TU167W (JAEGER GRAY) (2Y)
฿46,990 ชำระแล้ว EC-20261297219

เสื้อ 3XL
คุณ Yor
116/52 ท่าตะเภา เมือง ชุมพร 86000
โทรศัพท์ : 0876286882`;

    const ordinaryChatNoZip = `สวัสดีครับ สนใจโน้ตบุ๊ครุ่นนี้ครับ
฿46,990 มีของพร้อมส่งไหมครับ
ขอสอบถามรายละเอียดเพิ่มเติม
ติดต่อกลับได้เลยครับ
0876286882`;

    const ordinaryChatNotAddress = `1. ขอใบเสนอราคาครับ
฿46,990
3. มีรุ่นอื่นแนะนำไหมครับ
4. รหัสอ้างอิง 12345
5. โทรมาคุยก่อนได้ครับ 0876286882`;

    const makeBubbleEl = (text, top) => {
      const el = {
        innerText: text,
        style: {},
        getBoundingClientRect: () => ({ left: 450, top, width: 320, height: 220 }),
        contains: (other) => other === el
      };
      return el;
    };

    const orderEl = makeBubbleEl(notebookOrderMsg, 100);
    const chatEl1 = makeBubbleEl(ordinaryChatNoZip, 350);
    const chatEl2 = makeBubbleEl(ordinaryChatNotAddress, 600);

    const { IHC } = createBaseEnv({
      querySelectorAll: () => [orderEl, chatEl1, chatEl2]
    });

    const entries = IHC.zaapi.findAllOrderBubbleEntries();
    assert.strictEqual(entries.length, 1);
    assert.strictEqual(entries[0].el, orderEl);

    const r = IHC.zaapi.extractChatOrderData(entries[0].text);
    assert.strictEqual(r.isDiyBuild, false);
    assert.strictEqual(r.isSeparateItem, true);
    assert.strictEqual(r.setCode, '');
    assert.strictEqual(r.separateItems.length, 1);
    assert.strictEqual(
      r.separateItems[0].productName,
      'NOTEBOOK (โน้ตบุ๊ค) ASUS TUF GAMING A16 FA608UMI-TU167W (JAEGER GRAY) (2Y)'
    );
    assert.strictEqual(r.separateItems[0].unitPrice, 46990);
    assert.strictEqual(r.totalAmount, '46,990');
    assert.strictEqual(r.depositAmount, '46,990');
    assert.strictEqual(r.codAmount, '0');
    assert.strictEqual(r.shirtItem, 'เสื้อ 3XL');
    assert.strictEqual(r.firstName, 'คุณ Yor');
    assert.strictEqual(r.lastName, '');
    assert.strictEqual(r.address, '116/52 ท่าตะเภา เมือง ชุมพร');
    assert.strictEqual(r.postalCode, '86000');
    assert.strictEqual(r.province, 'ชุมพร');
    assert.strictEqual(r.phone, '0876286882');
    assert.strictEqual(
      IHC.stripTrailingAddressAdminParts(r.address, {
        tambon: 'ท่าตะเภา',
        amphoe: 'เมืองชุมพร',
        province: 'ชุมพร'
      }),
      '116/52'
    );
  });

  // 20. v2.29 Core utils fixes: comset phone/date guard, CPU COOLER, 0-prefix phone, address edge cases
  await runTest('20. v2.29 core utils: comset guard, CPU COOLER, 0-prefixed phone, 5-digit house/street/comma address', () => {
    const { IHC } = createBaseEnv();

    assert.strictEqual(IHC.parseComsetCodeFromText('ติดต่อ 081-234-5678 วันที่ 25-12-2026'), '');
    assert.strictEqual(IHC.parseComsetCodeFromText('DEC26-D4-018'), 'DEC26-D4-018');

    assert.strictEqual(IHC.mapUpgradeCategoryToSection('CPU COOLER'), 'COOLING SYSTEM');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('CPU'), 'CPU');

    assert.strictEqual(
      IHC.extractPhoneNumber('บัญชีธนาคาร 1234567890 โทร 0891234567'),
      '0891234567'
    );
    assert.strictEqual(IHC.extractPhoneNumber('บัญชีธนาคาร 1234567890'), '');

    const addr5Digit = IHC.extractAddressParts([
      '12345 ถ.สุขุมวิท แขวงคลองตัน เขตคลองเตย กรุงเทพมหานคร 10110'
    ]);
    assert.strictEqual(addr5Digit.postalCode, '10110');
    assert.strictEqual(addr5Digit.address, '12345 ถ.สุขุมวิท');
    assert.strictEqual(addr5Digit.province, 'กรุงเทพมหานคร');

    const addrNonthaburi = IHC.extractAddressParts([
      '99/1 ถ.กรุงเทพ-นนทบุรี ต.บางเขน อ.เมือง จ.นนทบุรี 11000'
    ]);
    assert.strictEqual(addrNonthaburi.postalCode, '11000');
    assert.strictEqual(addrNonthaburi.province, 'นนทบุรี');
    assert.strictEqual(addrNonthaburi.address, '99/1 ถ.กรุงเทพ-นนทบุรี');

    const addrComma = IHC.extractAddressParts([
      '116/52 ต.ท่าตะเภา,อ.เมือง,จ.ชุมพร 86000'
    ]);
    assert.strictEqual(addrComma.address, '116/52');
    assert.strictEqual(addrComma.tambon, 'ท่าตะเภา');
    assert.strictEqual(addrComma.amphoe, 'เมือง');
    assert.strictEqual(addrComma.province, 'ชุมพร');
    assert.strictEqual(addrComma.postalCode, '86000');
  });

  // 21. v2.29 Zaapi parser fixes: Thai โน้ตบุ๊ค, ของแถม, B760M-A WIFI, (x2 ชิ้น), 100% COD, inline VAT + hyphenated Tax ID, URL ?id=12345
  await runTest('21. v2.29 Zaapi parser: โน้ตบุ๊ค, ของแถม, B760M-A WIFI, (x2 ชิ้น), 100% COD, inline VAT + hyphen Tax ID, URL ?id=', () => {
    const { IHC } = createBaseEnv();

    // A) Thai โน้ตบุ๊ค + URL ?id=12345 + 100% COD
    const nbCodMsg = `โน้ตบุ๊ค ASUS ROG STRIX G16 (2Y)
https://ihavecpu.com/product?id=12345
฿39,990
เก็บเงินปลายทาง

ลูกค้า: สมชาย ใจดี 0812345678
ที่อยู่: 12/3 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540`;

    const rNb = IHC.zaapi.extractChatOrderData(nbCodMsg);
    assert.strictEqual(rNb.isSeparateItem, true);
    assert.strictEqual(rNb.setCode, '');
    assert.strictEqual(rNb.totalAmount, '39,990');
    assert.strictEqual(rNb.depositAmount, '0');
    assert.strictEqual(rNb.codAmount, '39,990');

    // B) Comset with ของแถม เมาส์, • B760M-A WIFI, (x2 ชิ้น), inline VAT header + hyphenated 13-digit Tax ID
    const comsetMsg = `DEC26-D4-018 INTEL I5 / RTX 4060
฿19,990

รายการปรับแต่ง:
ทดแทน CASE → iHAVECPU IHC R03 (BLACK)(mATX) (1Y)
ของแถม เมาส์ LOGITECH G102

อุปกรณ์เสริม (ซื้อเพิ่ม):
• B760M-A WIFI
• ฿1,000.- MOUSE PAD (แผ่นรองเมาส์) IHC MP012 (x2 ชิ้น)

ยอดรวมสุทธิ: ฿20,990
ลูกค้า: สมหญิง ใจดี 0891234567
ที่อยู่: 88/9 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540

VAT: บริษัท เอ บี ซี จำกัด (สำนักงานใหญ่)
88/9 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540
เลขประจำตัวผู้เสียภาษี 0-1055-60012-34-5`;

    const rCom = IHC.zaapi.extractChatOrderData(comsetMsg);
    assert.strictEqual(rCom.setCode, 'DEC26-D4-018');
    assert.ok(rCom.addonItems.some(a => a.productName === 'เมาส์ LOGITECH G102' && a.unitPrice === 0));
    assert.ok(rCom.addonItems.some(a => a.productName === 'B760M-A WIFI'));
    const padAddon = rCom.addonItems.find(a => a.productName.includes('IHC MP012'));
    assert.ok(padAddon);
    assert.strictEqual(padAddon.quantity, 2);
    assert.ok(!padAddon.productName.includes('x2 ชิ้น'));
    assert.strictEqual(rCom.vat.hasVat, true);
    assert.strictEqual(rCom.vat.isJuristic, true);
    assert.strictEqual(rCom.vat.companyName, 'บริษัท เอ บี ซี จำกัด');
    assert.strictEqual(rCom.vat.branch, '(สำนักงานใหญ่)');
    assert.strictEqual(rCom.vat.taxId, '0105560012345');
  });

  // 22. v2.29 Form filler fixes: 100% COD price check, disabled "+" button not clicked, เสื้อ L fallbacks
  await runTest('22. v2.29 Form filler: 100% COD no false mismatch, disabled "+" not clicked, เสื้อ L no junk fallbacks', async () => {
    let disabledClicks = 0;
    const makeNode = (tag, left, top, width, height, opts = {}) => ({
      tagName: tag.toUpperCase(),
      innerText: opts.text || '',
      textContent: opts.text || '',
      value: opts.value || '',
      children: [],
      style: {},
      disabled: Boolean(opts.disabled),
      readOnly: Boolean(opts.readOnly),
      getAttribute: (k) => (k === 'aria-disabled' && opts.ariaDisabled ? 'true' : null),
      querySelector: () => null,
      contains: (other) => other === this,
      scrollIntoView: () => {},
      focus: () => {},
      dispatchEvent: () => {},
      click: opts.onClick || (() => {}),
      getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height })
    });

    const prodInp = makeNode('input', 20, 100, 700, 36);
    const qtyDiv = makeNode('div', 762, 102, 34, 30, { text: '1' });
    const disabledPlusBtn = makeNode('button', 796, 102, 28, 30, {
      text: '+',
      disabled: true,
      onClick: () => { disabledClicks++; }
    });
    const priceInp = makeNode('input', 830, 102, 80, 30, { value: '19,990' });

    const { IHC } = createBaseEnv({
      hostname: '203.154.78.194',
      href: 'http://203.154.78.194:3000/sale-order/create',
      querySelectorAll: (sel) => {
        if (sel.startsWith('input:not')) return [prodInp, priceInp];
        if (sel.includes('button') || sel.includes('div') || sel.includes('span')) {
          return [qtyDiv, disabledPlusBtn];
        }
        return [];
      }
    });

    // 1) 100% COD (depositAmount: '0') must NOT trigger false mismatch warning
    const warnings = [];
    IHC.formFiller.checkOrderPriceConsistency({
      totalAmount: '19,990',
      depositAmount: '0',
      codAmount: '19,990'
    }, warnings);
    assert.strictEqual(warnings.length, 0);

    // 2) Disabled "+" button must NOT be clicked
    const res = await IHC.formFiller.clickRowQuantityPlus(prodInp, 3, { hasTrashButton: false });
    assert.strictEqual(res, false);
    assert.strictEqual(disabledClicks, 0);

    // 3) buildProductSearchFallbacks('เสื้อ L') must NOT generate junk fallbacks
    assert.deepStrictEqual(IHC.formFiller.buildProductSearchFallbacks('เสื้อ L'), ['เสื้อ L']);
  });

  // 23. v2.30: DEC26-D4-028 Comset upgrade [x2 ชิ้น] quantity & 45170 ต.เทอดไทย อ.ทุ่งเขาหลวง + Comset stepper avoids "+ อัพเกรด"
  await runTest('23. v2.30 DEC26-D4-028 upgrade [x2 ชิ้น] qty=2, ต.เทอดไทย อ.ทุ่งเขาหลวง (45170), Comset stepper skips + อัพเกรด', async () => {
    const msg = `FB26121200006

DEC26-D4-028 INTEL I5-12400F 2.5GHz 6C/12T / H610M / RX 9050 8GB / 16GB DDR4 3200MHz / M.2 500GB / 550W (80+SILVER) / HS
฿27,990

รายการปรับแต่ง:
+4,490.- RAM → HIKSEMI FUTURE 16GB (16×1) DDR4 3200MHz BLACK (HSC416U32C2-16G) (LT) [x2 ชิ้น]
+2,100.- SSD → KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)

ยอดรวมสุทธิ: ฿34,580
มัดจำ: ฿9,500
ยอดคงเหลือ: ฿25,080

เสื้อ: L
ลูกค้า: ธีรภัทร์ ศรีชัยวาน 0934084034
ที่อยู่: บ้านยางโทน หมู่7 บ้านเลขที่41 ต.เทอดไทย อ.ทุ่งเขาหลวง จ.ร้อยเอ็ด 45170

-----------------
เลขที่จัดสเปก: SB-2612-05311`;

    let plusClicks = 0;
    let upgradeClicks = 0;
    const makeNode = (tag, left, top, width, height, opts = {}) => ({
      tagName: tag.toUpperCase(),
      innerText: opts.text || '',
      textContent: opts.text || '',
      value: opts.value || '',
      children: [],
      style: {},
      disabled: false,
      readOnly: false,
      getAttribute: () => null,
      querySelector: () => null,
      contains: (other) => other === this,
      scrollIntoView: () => {},
      focus: () => {},
      dispatchEvent: () => {},
      click: opts.onClick || (() => {}),
      getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height })
    });

    // Comset MEMORY row: [mainInput] [ - | 1 | + ] [ + อัพเกรด ] (no price input)
    const mainMemInput = makeNode('input', 20, 100, 700, 36, { value: 'APACER NOX 16GB (8x2) DDR4 3200MHz BLACK (LT)' });
    const minusBtn = makeNode('button', 735, 102, 26, 30, { text: '-' });
    const qtyBox = makeNode('div', 761, 102, 30, 30, { text: '1' });
    const plusBtn = makeNode('button', 791, 102, 26, 30, {
      text: '+',
      onClick: () => {
        plusClicks++;
        const next = String(parseInt(qtyBox.innerText, 10) + 1);
        qtyBox.innerText = next;
        qtyBox.textContent = next;
      }
    });
    const upgradeBtn = makeNode('button', 828, 102, 85, 30, {
      text: '+ อัพเกรด',
      onClick: () => { upgradeClicks++; }
    });

    const { IHC } = createBaseEnv({
      hostname: '203.154.78.194',
      href: 'http://203.154.78.194:3000/sale-order/create',
      querySelectorAll: (sel) => {
        if (sel.startsWith('input:not')) return [mainMemInput];
        if (sel.includes('button') || sel.includes('div') || sel.includes('span')) {
          return [minusBtn, qtyBox, plusBtn, upgradeBtn];
        }
        return [];
      }
    });

    // 1) Verify Zaapi parser extracts address & upgrade quantity=2 cleanly
    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.setCode, 'DEC26-D4-028');
    assert.strictEqual(r.address, 'บ้านยางโทน หมู่7 บ้านเลขที่41');
    assert.strictEqual(r.tambon, 'เทอดไทย');
    assert.strictEqual(r.amphoe, 'ทุ่งเขาหลวง');
    assert.strictEqual(r.province, 'ร้อยเอ็ด');
    assert.strictEqual(r.postalCode, '45170');
    assert.strictEqual(r.upgrades.length, 2);
    assert.strictEqual(r.upgrades[0].sectionName, 'MEMORY');
    assert.strictEqual(r.upgrades[0].quantity, 2);
    assert.strictEqual(r.upgrades[0].productName, 'HIKSEMI FUTURE 16GB (16x1) DDR4 3200MHz BLACK (HSC416U32C2-16G) (LT)');
    assert.strictEqual(r.upgrades[1].sectionName, 'STORAGE');
    assert.strictEqual(r.upgrades[1].quantity, 1);

    // 2) Verify Comset main row stepper clicks "+" (not "+ อัพเกรด") and increments 1 -> 2
    assert.strictEqual(
      IHC.formFiller.findRowPlusButton(mainMemInput, { hasTrashButton: false, hasPriceInput: false }),
      plusBtn
    );
    await IHC.formFiller.clickRowQuantityPlus(mainMemInput, 2, { hasTrashButton: false, hasPriceInput: false });
    assert.strictEqual(plusClicks, 1);
    assert.strictEqual(upgradeClicks, 0);
    assert.strictEqual(qtyBox.innerText, '2');
  });

  // 24. v2.31: DEC26-D4-090 ทดแทน CS → iHAVECPU AEOLUS MK2 (BLACK) (1Y) maps to COOLING SYSTEM + HS/AIO/WC/ซิงค์/ชุดน้ำ/MON/ACC
  await runTest('24. v2.31 DEC26-D4-090 ทดแทน CS/HS/AIO/WC/ซิงค์/ชุดน้ำ -> COOLING SYSTEM & MON/ACC mappings', () => {
    const { IHC } = createBaseEnv();

    // Direct category mapping checks
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('CS'), 'COOLING SYSTEM');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('HS'), 'COOLING SYSTEM');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('AIO'), 'COOLING SYSTEM');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('WC'), 'COOLING SYSTEM');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('ซิงค์ลม'), 'COOLING SYSTEM');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('ชุดน้ำปิด'), 'COOLING SYSTEM');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('MON'), 'MONITOR');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('ACC'), 'ACCESSORY');
    assert.strictEqual(IHC.mapUpgradeCategoryToSection('CASE'), 'CASE');

    // Exact user order DEC26-D4-090
    const msg = `FB26121600001

DEC26-D4-090 INTEL I5-14400F 2.5GHz 10C/16T / B760 / RTX 5070 12GB / 16GB DDR4 3200MHz / M.2 500GB / 850W (80+GOLD) / HS
฿49,990

รายการปรับแต่ง:
+4,600.- SSD → WD BLUE SN5000 2TB PCIe/NVMe GEN4×4 (WDS200T4B0E) (5Y)
ทดแทน CASE → iHAVECPU GLACIER V2 (BLACK) (ATX) (1Y)
ทดแทน CS → iHAVECPU AEOLUS MK2 (BLACK) (1Y)

ยอดรวมสุทธิ: ฿54,590
มัดจำ: ฿4,590
ยอดคงเหลือ: ฿50,000

เสื้อ: 4XL
ลูกค้า: นาย ศุรสิทธ คำแย้ม 0954644598
ที่อยู่: บ้านเลขที่707/280 หมู่บ้าน ศศิกานต์แลนด์ ถนน พิชัยรณรงค์สงคราม ต.ปากเพรียว อ.เมืองสระบุรี จ.สระบุรี 18000`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.setCode, 'DEC26-D4-090');
    assert.strictEqual(r.upgrades.length, 3);
    assert.strictEqual(r.upgrades[0].sectionName, 'STORAGE');
    assert.strictEqual(r.upgrades[1].sectionName, 'CASE');
    assert.strictEqual(r.upgrades[2].sectionName, 'COOLING SYSTEM');
    assert.strictEqual(r.upgrades[2].productName, 'iHAVECPU AEOLUS MK2 (BLACK) (1Y)');
    assert.strictEqual(r.upgrades[2].isReplace, true);

    // Arrowless replace variation: ทดแทน CS iHAVECPU AEOLUS MK2 (BLACK) (1Y)
    const rNoArrow = IHC.zaapi.extractChatOrderData(
      msg.replace('ทดแทน CS → iHAVECPU AEOLUS MK2 (BLACK) (1Y)', 'ทดแทน CS iHAVECPU AEOLUS MK2 (BLACK) (1Y)')
    );
    assert.strictEqual(rNoArrow.upgrades[2].sectionName, 'COOLING SYSTEM');
    assert.strictEqual(rNoArrow.upgrades[2].productName, 'iHAVECPU AEOLUS MK2 (BLACK) (1Y)');
  });

  // 25. v2.32 Core utils: phone 2-4-4 & 9-digit landline (reject 8-digit), digit+ต. cut, null adminParts guard
  await runTest('25. v2.32 Core utils: extractPhoneNumber 08-/09-/053- & reject 8-digit, 99/1 ม.2ต.เทอดไทย, null adminParts', () => {
    const { IHC } = createBaseEnv();

    assert.strictEqual(IHC.extractPhoneNumber('โทร 08-1234-5678'), '0812345678');
    assert.strictEqual(IHC.extractPhoneNumber('เบอร์ 09-8765-4321'), '0987654321');
    assert.strictEqual(IHC.extractPhoneNumber('โทร 053-123-456'), '053123456');
    assert.strictEqual(IHC.extractPhoneNumber('โทร 02-123-456'), '');

    const addrTight = IHC.extractAddressParts(['99/1 ม.2ต.เทอดไทย อ.ทุ่งเขาหลวง จ.ร้อยเอ็ด 45170']);
    assert.strictEqual(addrTight.address, '99/1 ม.2');
    assert.strictEqual(addrTight.tambon, 'เทอดไทย');
    assert.strictEqual(addrTight.amphoe, 'ทุ่งเขาหลวง');
    assert.strictEqual(addrTight.province, 'ร้อยเอ็ด');
    assert.strictEqual(addrTight.postalCode, '45170');

    assert.strictEqual(IHC.stripTrailingAddressAdminParts('123/4', null), '123/4');
  });

  // 26. v2.32 Zaapi parser: multi-header VAT, cross-newline Tax ID guard, B650 not price, addon qty unitPrice & บาท strip, deposit-only COD, explicit = total on Comset
  await runTest('26. v2.32 Zaapi parser: multi-header VAT, no cross-newline Tax ID, B650 guard, addon unitPrice/บาท, deposit COD, = total', () => {
    const { IHC } = createBaseEnv();

    // A) Multi-header VAT + ห้อง 123\n081-234-5678 must not hijack Tax ID + explicit = 28,900 beats baseSetPrice + +2,000.- FAN [x2 ชิ้น] ซื้อเพิ่ม + มัดจำ without ยอดคงเหลือ
    const comsetMsg = `DEC26-D4-099 INTEL I5-14400F / B650 EAGLE AX / RTX 4060
฿29,990

รายการปรับแต่ง:
+2,000.- FAN → iHAVECPU ARGB FAN 120MM [x2 ชิ้น] ซื้อเพิ่ม

= 28,900
มัดจำ : 5,000

ลูกค้า: สมชาย ทดสอบ
ห้อง 123
081-234-5678
ที่อยู่: 88/1 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540

ข้อมูลออกใบกำกับภาษี
บริษัท เทสต์ ซิสเต็ม จำกัด (สำนักงานใหญ่)
ที่อยู่ออกใบกำกับภาษี : 99/9 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540
เลขประจำตัวผู้เสียภาษี : 0105560098765`;

    const rCom = IHC.zaapi.extractChatOrderData(comsetMsg);
    assert.strictEqual(rCom.setCode, 'DEC26-D4-099');
    assert.strictEqual(rCom.totalAmount, '28,900');
    assert.strictEqual(rCom.depositAmount, '5,000');
    assert.strictEqual(rCom.codAmount, '23,900');
    const fanAddon = rCom.addonItems.find(a => a.productName.includes('iHAVECPU ARGB FAN 120MM'));
    assert.ok(fanAddon);
    assert.strictEqual(fanAddon.quantity, 2);
    assert.strictEqual(fanAddon.unitPrice, 1000);
    assert.strictEqual(rCom.vat.hasVat, true);
    assert.strictEqual(rCom.vat.isJuristic, true);
    assert.strictEqual(rCom.vat.companyName, 'บริษัท เทสต์ ซิสเต็ม จำกัด');
    assert.strictEqual(rCom.vat.address, '99/9');
    assert.strictEqual(rCom.vat.postalCode, '10540');
    assert.strictEqual(rCom.vat.taxId, '0105560098765');

    // B) Cross-newline "ห้อง 123\n081-234-5678" must not produce fake 13-digit Tax ID when no real Tax ID is present
    const noTaxIdVatMsg = `DEC26-D4-100 INTEL I5 / RTX 4060
฿25,000
ลูกค้า: สมหญิง ทดสอบ 0891112222
ที่อยู่: 10/1 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540

ข้อมูลออกใบกำกับภาษี
นางสาว สมหญิง ทดสอบ
ห้อง 123
081-234-5678
ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540`;
    const rNoTax = IHC.zaapi.extractChatOrderData(noTaxIdVatMsg);
    assert.strictEqual(rNoTax.vat.hasVat, true);
    assert.strictEqual(rNoTax.vat.taxId, '');

    // C) B650 EAGLE AX must NOT be read as 650 Baht, and "• 3,500 บาท CPU ..." strips "บาท"
    const diyMsg = `สเปกจัดประกอบ DIY
• 3,500 บาท CPU INTEL CORE I5-12400F (3Y)
• B650 EAGLE AX (3Y)
ยอดรวมสุทธิ: ฿10,500
ลูกค้า: สมศักดิ์ ใจดี 0819998888
ที่อยู่: 55/5 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540`;
    const rDiy = IHC.zaapi.extractChatOrderData(diyMsg);
    assert.strictEqual(rDiy.isDiyBuild, true);
    const cpuItem = rDiy.diyComponents.find(c => c.sectionName === 'CPU');
    assert.ok(cpuItem);
    assert.strictEqual(cpuItem.unitPrice, 3500);
    assert.ok(!cpuItem.productName.startsWith('บาท'));
    assert.ok(cpuItem.productName.includes('INTEL CORE I5-12400F'));
    const mbItem = [...rDiy.diyComponents, ...rDiy.addonItems].find(c => c.productName.includes('B650 EAGLE AX'));
    assert.ok(mbItem);
    assert.strictEqual(mbItem.unitPrice, 0);
  });

  // 27. v2.32 Form filler: buildProductSearchFallbacks keeps BX500/RTX4060/X670-P uncorrupted & swaps 16GBx2 -> 16GB×2; findRowPlusButton ignores inner <span>+</span> inside "+ อัพเกรด"
  await runTest('27. v2.32 Form filler: buildProductSearchFallbacks model codes vs 16GBx2 & findRowPlusButton skips span inside + อัพเกรด', () => {
    const makeNode = (tag, left, top, width, height, opts = {}) => {
      const node = {
        tagName: tag.toUpperCase(),
        innerText: opts.text || '',
        textContent: opts.text || '',
        value: opts.value || '',
        children: [],
        parentElement: null,
        style: {},
        disabled: false,
        readOnly: false,
        getAttribute: () => null,
        querySelector: () => null,
        contains: (other) => other === node || node.children.includes(other),
        closest(sel) {
          let cur = node;
          while (cur) {
            if (sel.includes('button') && cur.tagName === 'BUTTON') return cur;
            cur = cur.parentElement;
          }
          return null;
        },
        scrollIntoView: () => {},
        focus: () => {},
        dispatchEvent: () => {},
        click: () => {},
        getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height })
      };
      return node;
    };

    const mainInput = makeNode('input', 20, 100, 700, 36, { value: 'RAM 16GB' });
    const upgradeBtn = makeNode('button', 828, 102, 85, 30, { text: '+ อัพเกรด' });
    const innerPlusSpan = makeNode('span', 832, 106, 12, 20, { text: '+' });
    innerPlusSpan.parentElement = upgradeBtn;
    upgradeBtn.children.push(innerPlusSpan);

    const { IHC } = createBaseEnv({
      hostname: '203.154.78.194',
      href: 'http://203.154.78.194:3000/sale-order/create',
      querySelectorAll: (sel) => {
        if (sel.startsWith('input:not')) return [mainInput];
        if (sel === 'button, [role="button"]') return [upgradeBtn];
        if (sel.includes('button') || sel.includes('div') || sel.includes('span')) {
          return [upgradeBtn, innerPlusSpan];
        }
        return [];
      }
    });

    // 1) Model codes BX500, RTX4060, X670-P must stay uncorrupted (no × injected)
    for (const model of ['CRUCIAL BX500 480GB SATA', 'GIGABYTE RTX4060 EAGLE OC 8GB', 'ASUS PRIME X670-P WIFI']) {
      const fallbacks = IHC.formFiller.buildProductSearchFallbacks(model);
      assert.ok(fallbacks.every(q => !q.includes('×')), `Unexpected × in fallbacks for ${model}: ${JSON.stringify(fallbacks)}`);
    }
    // 16GBx2 must still swap to 16GB×2
    const ramFallbacks = IHC.formFiller.buildProductSearchFallbacks('KINGSTON FURY 32GB (16GBx2) DDR5 5600MHz');
    assert.ok(ramFallbacks.some(q => q.includes('16GB×2')), `Expected 16GB×2 in ${JSON.stringify(ramFallbacks)}`);

    // 2) findRowPlusButton must ignore inner <span>+</span> inside <button>+ อัพเกรด</button>
    assert.strictEqual(
      IHC.formFiller.findRowPlusButton(mainInput, { hasTrashButton: false, hasPriceInput: false }),
      null
    );
  });

  // 28. v3.5 SB extraction, Admeta result mapping (Preset & DIY), and IU summary popup card
  await runTest('28. v3.5 SB code extraction, Admeta Preset/DIY mapping, and IU verification summary card', () => {
    const { IHC } = createBaseEnv();

    // 1) SB-only order bubble (no item list, just SB + customer + phone)
    const sbBubble = [
      'เลขที่จัดสเปก : sb-2026-00456',
      'ลูกค้า : สมชาย ใจดี',
      '123/4 ถนนลาดพร้าว แขวงจอมพล เขตจตุจักร กรุงเทพมหานคร 10900',
      'โทร 081-234-5678'
    ].join('\n');
    const parsed = IHC.zaapi.extractChatOrderData(sbBubble);
    assert.strictEqual(parsed.sbCode, 'SB-2026-00456');
    assert.strictEqual(parsed.firstName, 'สมชาย');
    assert.strictEqual(parsed.phone, '0812345678');

    // 2) Map Admeta Preset result
    const presetMapped = IHC.uiBar.applyAdmetaResultToOrder(parsed, {
      ok: true,
      sbCode: 'SB-2026-00456',
      specMode: 'preset',
      presetCode: 'DEC26-D5-009',
      totalDelta: 2500,
      upgrades: [
        { category: 'MEMORY', name: 'RAM 32GB DDR5', quantity: 1, priceDelta: 1500, unitPrice: 1500, isAdditional: false },
        { category: 'CASE', name: 'CASE WHITE', quantity: 1, priceDelta: 0, unitPrice: 0, isReplace: true, isAdditional: false },
        { category: 'ACCESSORY', name: 'MOUSE GAMING', quantity: 2, priceDelta: 1000, unitPrice: 500, isAdditional: true }
      ]
    });
    assert.strictEqual(presetMapped.isDiyBuild, false);
    assert.strictEqual(presetMapped.setCode, 'DEC26-D5-009');
    assert.strictEqual(presetMapped.upgrades.length, 2);
    assert.strictEqual(presetMapped.upgrades[1].isReplace, true);
    assert.strictEqual(presetMapped.addonItems.length, 1);
    assert.strictEqual(presetMapped.addonItems[0].quantity, 2);

    // 3) Map Admeta DIY result
    const diyMapped = IHC.uiBar.applyAdmetaResultToOrder(parsed, {
      ok: true,
      sbCode: 'SB-2026-00456',
      specMode: 'diy',
      presetCode: '',
      totalDelta: 0,
      upgrades: [
        { category: 'CPU', name: 'INTEL CORE I5-14400F', quantity: 1, unitPrice: 6500, isAdditional: false },
        { category: 'ACCESSORY', name: 'CASE FAN', quantity: 3, unitPrice: 300, isAdditional: true }
      ]
    });
    assert.strictEqual(diyMapped.isDiyBuild, true);
    assert.strictEqual(diyMapped.diyComponents.length, 1);
    assert.strictEqual(diyMapped.addonItems.length, 1);

    // 4) Render IU verification summary card
    IHC.formFiller.renderIuVerificationSummary(presetMapped, ['รหัสไปรษณีย์']);
    const card = document.getElementById('erp-iu-summary-card');
    assert.ok(card, 'Expected #erp-iu-summary-card to be rendered');
    assert.ok(card.innerHTML.includes('SB-2026-00456'), 'Card should include SB link');
    assert.ok(card.innerHTML.includes('DEC26-D5-009'), 'Card should include preset code');
    assert.ok(card.innerHTML.includes('เช็กก่อนบันทึก'), 'Card should display warnings');

    IHC.formFiller.removeIuSummaryCard();
    assert.strictEqual(document.getElementById('erp-iu-summary-card'), null);
  });

  // 29. v3.6 Short SB internal note + Admeta billing/customer fallback (Zaapi-first priority)
  await runTest('29. v3.6 Short SB internal note fills missing price/deposit/customer from Admeta while preserving Zaapi fields', () => {
    const { IHC } = createBaseEnv();

    const admetaBilling = {
      totalAmount: '42,809',
      depositAmount: '3,000',
      codAmount: '39,809',
      shirtItem: 'เสื้อ : L',
      customer: {
        name: 'นุชดาว สิงฆาฬะ',
        phone: '0962082511',
        address: '122/3 หมู่1 ต.ไม้ขาว อ.ถลาง จ.ภูเก็ต 83110',
        postalCode: '83110',
        tambon: 'ไม้ขาว',
        amphoe: 'ถลาง',
        province: 'ภูเก็ต'
      }
    };

    // Case A: Short note with SB + เสื้อ : M + customer/address/phone (no prices in Zaapi)
    const shortNote = [
      'ความคิดเห็นภายใน',
      'สเปก SB-2612-08979',
      '',
      'เสื้อ : M',
      'ลูกค้า : นุชดาว สิงฆาฬะ 0962082511',
      'ที่อยู่ : 122/3 หมู่1 ตำบลไม้ขาว อำเภอถลาง จังหวัดภูเก็ต 83110'
    ].join('\n');
    const parsedShort = IHC.zaapi.extractChatOrderData(shortNote);
    assert.strictEqual(parsedShort.sbCode, 'SB-2612-08979');
    assert.strictEqual(parsedShort.shirtItem, 'เสื้อ : M');
    assert.strictEqual(parsedShort.totalAmount, '');

    const mergedShort = IHC.uiBar.applyAdmetaResultToOrder(parsedShort, {
      ok: true,
      sbCode: 'SB-2612-08979',
      specMode: 'preset',
      presetCode: 'DEC26-RDTP-012',
      upgrades: [],
      totalDelta: 0,
      billing: admetaBilling
    });
    // Missing prices filled from Admeta; Zaapi shirtItem ('เสื้อ : M') preserved over Admeta's 'เสื้อ : L'
    assert.strictEqual(mergedShort.totalAmount, '42,809');
    assert.strictEqual(mergedShort.depositAmount, '3,000');
    assert.strictEqual(mergedShort.codAmount, '39,809');
    assert.strictEqual(mergedShort.shirtItem, 'เสื้อ : M');

    // Case B: Internal note with ONLY SB code -> fills customer, address, shirt, and prices from Admeta
    const sbOnlyNote = 'ความคิดเห็นภายใน\nสเปก SB-2612-08982';
    const parsedSbOnly = IHC.zaapi.extractChatOrderData(sbOnlyNote);
    assert.strictEqual(parsedSbOnly.sbCode, 'SB-2612-08982');
    assert.strictEqual(parsedSbOnly.firstName, '');

    const mergedSbOnly = IHC.uiBar.applyAdmetaResultToOrder(parsedSbOnly, {
      ok: true,
      sbCode: 'SB-2612-08982',
      specMode: 'preset',
      presetCode: 'DEC26-RDTP-012',
      upgrades: [],
      totalDelta: 0,
      billing: admetaBilling
    });
    assert.strictEqual(mergedSbOnly.firstName, 'นุชดาว');
    assert.strictEqual(mergedSbOnly.lastName, 'สิงฆาฬะ');
    assert.strictEqual(mergedSbOnly.phone, '0962082511');
    assert.strictEqual(mergedSbOnly.postalCode, '83110');
    assert.strictEqual(mergedSbOnly.shirtItem, 'เสื้อ : L');
    assert.strictEqual(mergedSbOnly.totalAmount, '42,809');
    assert.strictEqual(mergedSbOnly.depositAmount, '3,000');
    assert.strictEqual(mergedSbOnly.codAmount, '39,809');
  });

  // 30. v3.7 Single-line standalone SB bubble detection (height < 60px, no phone, no ความคิดเห็นภายใน)
  await runTest('30. v3.7 Detects single-line standalone SB bubble (e.g. สเปก SB-2612-08987) and labels 1Click button with SB code', () => {
    const smallSbBubble = {
      tagName: 'DIV',
      innerText: 'สเปก SB-2612-08987',
      children: [],
      style: {},
      closest: () => null,
      contains: (other) => other === smallSbBubble,
      getBoundingClientRect: () => ({ left: 420, top: 300, width: 155, height: 38, right: 575, bottom: 338 })
    };
    const multiSbWrapper = {
      tagName: 'DIV',
      innerText: 'สเปก SB-2612-08987\nสเปก SB-2612-08988',
      children: [smallSbBubble],
      style: {},
      closest: () => null,
      contains: (other) => other === multiSbWrapper || other === smallSbBubble,
      getBoundingClientRect: () => ({ left: 400, top: 200, width: 400, height: 300, right: 800, bottom: 500 })
    };

    const { IHC } = createBaseEnv({
      querySelectorAll: (sel) => (sel === 'div, p, span' ? [multiSbWrapper, smallSbBubble] : [])
    });

    const entries = IHC.zaapi.findAllOrderBubbleEntries();
    assert.strictEqual(entries.length, 1);
    assert.strictEqual(entries[0].text, 'สเปก SB-2612-08987');

    const order = IHC.zaapi.extractChatOrderData(entries[0].text);
    assert.strictEqual(order.sbCode, 'SB-2612-08987');

    const bar = IHC.uiBar.renderOrderBar({
      parsedOrders: [
        { index: 1, el: smallSbBubble, data: { ...order, sbCode: 'SB-2612-08900', totalAmount: '19,080' } },
        { index: 2, el: smallSbBubble, data: order }
      ]
    });
    assert.ok(bar.children[1].innerHTML.includes('1Click SB-2612-08987'), 'Primary button should show latest SB code');
    assert.ok(bar.children[1].innerHTML.includes('2 ออเดอร์ ▾'), 'Compact bar should include dropdown toggle');
    assert.ok(bar.children[1].innerHTML.includes('chat-orders-dropdown'), 'Dropdown menu should render vertical order list');
  });

  // 31. v3.9 Admeta clipboard customer parser (labeled + deposit + shirt + raw unlabeled)
  await runTest('31. v3.9 Admeta parseCustomerClipboardText handles labeled summary, shirt/no-deposit, and raw unlabeled text', () => {
    const { IHC } = createBaseEnv({
      hostname: 'admeta.me',
      href: 'https://admeta.me/admin/spec-builder-v2',
      pathname: '/admin/spec-builder-v2'
    });
    const admetaCode = fs.readFileSync(path.join(ROOT, 'targets', 'admeta.js'), 'utf8');
    eval(admetaCode);
    assert.ok(IHC.admeta && typeof IHC.admeta.parseCustomerClipboardText === 'function');

    // 1) Exact labeled summary with deposit
    const sample1 = [
      'ยอดรวมสุทธิ: ฿42,449',
      'มัดจำ: ฿3,000',
      'ยอดคงเหลือ: ฿39,449',
      '',
      'ลูกค้า: วัฒนศักดิ์ อื๊ดเหล็ง 0991928244',
      'ที่อยู่: ร้าน ธีรภัทร์ ค้าส่ง สาขาจางวาง  ตลาดจางวาง 24 หมู่ 9 ต.หนองตาคง อ.โป่งน้ำร้อน จ.จันทบุรี',
      '22140'
    ].join('\n');
    const r1 = IHC.admeta.parseCustomerClipboardText(sample1);
    assert.strictEqual(r1.name, 'วัฒนศักดิ์ อื๊ดเหล็ง');
    assert.strictEqual(r1.phone, '0991928244');
    assert.strictEqual(r1.address, 'ร้าน ธีรภัทร์ ค้าส่ง สาขาจางวาง ตลาดจางวาง 24 หมู่ 9');
    assert.strictEqual(r1.tambon, 'หนองตาคง');
    assert.strictEqual(r1.amphoe, 'โป่งน้ำร้อน');
    assert.strictEqual(r1.province, 'จันทบุรี');
    assert.strictEqual(r1.postalCode, '22140');
    assert.strictEqual(r1.deposit, '3000');
    assert.strictEqual(r1.shirtSize, '');

    // 2) No มัดจำ: line (must stay empty) + เสื้อ: 2XL
    const sample2 = [
      'ยอดรวมสุทธิ: ฿25,900',
      'เสื้อ: 2XL',
      'ลูกค้า: สมหญิง ใจงาม 089-111-2233',
      'ที่อยู่: 88/1 หมู่ 2 ต.ไม้ขาว อ.ถลาง จ.ภูเก็ต 83110'
    ].join('\n');
    const r2 = IHC.admeta.parseCustomerClipboardText(sample2);
    assert.strictEqual(r2.deposit, '');
    assert.strictEqual(r2.shirtSize, '2XL');
    assert.strictEqual(r2.phone, '0891112233');

    // 3) Raw unlabeled customer message
    const sample3 = [
      'สมชาย ใจดี',
      '123/4 หมู่ 5 ต.ไม้ขาว อ.ถลาง จ.ภูเก็ต 83110',
      '081-234-5678'
    ].join('\n');
    const r3 = IHC.admeta.parseCustomerClipboardText(sample3);
    assert.strictEqual(r3.name, 'สมชาย ใจดี');
    assert.strictEqual(r3.phone, '0812345678');
    assert.strictEqual(r3.address, '123/4 หมู่ 5');
    assert.strictEqual(r3.tambon, 'ไม้ขาว');
    assert.strictEqual(r3.amphoe, 'ถลาง');
    assert.strictEqual(r3.province, 'ภูเก็ต');
    assert.strictEqual(r3.postalCode, '83110');
  });

  // 32. Zaapi "คัดลอกลูกค้า" button extracts raw customer address bubble & saves to storage for Admeta
  await runTest('32. Zaapi copy customer button extracts raw customer bubble (no order/SB) and saves formatted text', async () => {
    const rawCustomerBubble = {
      tagName: 'DIV',
      innerText: 'วัฒนศักดิ์ อื๊ดเหล็ง 0991928244\nร้าน ธีรภัทร์ ค้าส่ง 24 หมู่ 9 ต.หนองตาคง อ.โป่งน้ำร้อน จ.จันทบุรี 22140',
      children: [],
      style: {},
      closest: () => null,
      contains: (other) => other === rawCustomerBubble,
      getBoundingClientRect: () => ({ left: 420, top: 260, width: 320, height: 64, right: 740, bottom: 324 })
    };

    const { IHC, storageData } = createBaseEnv({
      querySelectorAll: (sel) => (sel === 'div, p, span' ? [rawCustomerBubble] : [])
    });

    const entry = IHC.zaapi.findLatestCustomerInfoEntry();
    assert.ok(entry && entry.info, 'Should detect raw customer info bubble without order summary');
    assert.strictEqual(entry.info.name, 'วัฒนศักดิ์ อื๊ดเหล็ง');
    assert.strictEqual(entry.info.phone, '0991928244');
    assert.strictEqual(entry.info.postalCode, '22140');
    assert.ok(entry.info.formattedText.includes('ลูกค้า: วัฒนศักดิ์ อื๊ดเหล็ง 0991928244'));
    assert.ok(entry.info.formattedText.includes('ที่อยู่:'));

    const bar = IHC.uiBar.renderOrderBar({
      parsedOrders: [],
      customerEntry: entry,
      onCopyCustomer: async () => IHC.uiBar.copyCustomerInfoForAdmeta(entry.info)
    });
    assert.ok(bar.children[1].innerHTML.includes('btn-copy-customer-info'), 'Capsule bar should render คัดลอกลูกค้า button');

    await IHC.uiBar.copyCustomerInfoForAdmeta(entry.info);
    assert.ok(storageData.erpCopiedCustomerForAdmeta, 'Should save copied customer info to chrome.storage.local');
    assert.strictEqual(storageData.erpCopiedCustomerForAdmeta.phone, '0991928244');
  });

  // 33. hasExistingOrderFormData detects dirty IU form before pasting new order
  await runTest('33. hasExistingOrderFormData detects existing customer data on IU form and returns false on clean form', () => {
    const makeInp = (ph, value) => ({
      tagName: 'INPUT',
      value,
      children: [],
      attributes: { placeholder: ph },
      getAttribute(k) { return this.attributes[k] ?? null; },
      getBoundingClientRect: () => ({ left: 50, top: 80, width: 240, height: 34, right: 290, bottom: 114 })
    });

    const dirtyInp = makeInp('Enter ชื่อผู้ติดต่อ', 'ลูกค้าเดิม');
    const cleanInp = makeInp('Enter ชื่อผู้ติดต่อ', '');

    let activeInputs = [dirtyInp];
    const { IHC } = createBaseEnv({
      hostname: '203.154.78.194',
      href: 'http://203.154.78.194:3000/sale-order/create',
      querySelectorAll: (sel) => (sel.startsWith('input:not') ? activeInputs : [])
    });

    assert.strictEqual(IHC.formFiller.hasExistingOrderFormData(), true, 'Dirty form should trigger reload-for-clean');

    activeInputs = [cleanInp];
    assert.strictEqual(IHC.formFiller.hasExistingOrderFormData(), false, 'Clean form should paste immediately');
  });

  // 34. Stock alerts (out-of-stock 0 & low-stock 1) mapped from Admeta and rendered in IU summary card
  await runTest('34. Admeta stockAlerts (out-of-stock & low-stock) render red/amber alert blocks in IU summary card', () => {
    const { IHC } = createBaseEnv();
    const mapped = IHC.uiBar.applyAdmetaResultToOrder(
      { firstName: 'ทดสอบ', channel: 'Facebook', sbCode: 'SB-2612-08999', totalAmount: '16,489' },
      {
        ok: true,
        sbCode: 'SB-2612-08999',
        specMode: 'preset',
        presetCode: 'DEC26-001',
        upgrades: [],
        totalDelta: 0,
        stockAlerts: [
          { category: 'CASE', name: 'CASE DARKFLASH', stock: 0, level: 'out', source: 'admeta' },
          { category: 'SSD', name: 'M.2 KINGSTON NV3 500GB', stock: 1, level: 'low', source: 'admeta' }
        ]
      }
    );
    assert.strictEqual(mapped.admetaStockAlerts.length, 2);

    IHC.formFiller.renderIuVerificationSummary(
      mapped,
      ['สินค้าหมด 1 รายการ', 'สต็อกใกล้หมด 1 รายการ'],
      mapped.admetaStockAlerts
    );
    const card = document.getElementById('erp-iu-summary-card');
    assert.ok(card, 'Summary card should exist');
    assert.ok(card.innerHTML.includes('สินค้าหมด (1)'), 'Should show out-of-stock block');
    assert.ok(card.innerHTML.includes('CASE'), 'Should show CASE chip');
    assert.ok(card.innerHTML.includes('ใกล้หมด (1)'), 'Should show low-stock block');
    assert.ok(card.innerHTML.includes('SSD'), 'Should show SSD chip');
    assert.ok(card.style.cssText.includes('#dc2626'), 'Card border should turn red for out-of-stock');
  });

  // 35. Strict color variant guard prevents picking BLACK when WHITE is out of stock
  await runTest('35. Color variant guard rejects BLACK when WHITE is requested and keeps color match strict', () => {
    const { IHC } = createBaseEnv();
    const reqColors = IHC.formFiller.extractColorVariants('CASE (เคส) iHAVECPU CRYSTAL Z6 MINI (WHITE)(mATX) (1Y)');
    assert.strictEqual(reqColors.has('WHITE'), true);
    assert.strictEqual(reqColors.has('BLACK'), false);

    assert.strictEqual(
      IHC.formFiller.isColorVariantCompatible(reqColors, 'CASE (เคส) iHAVECPU CRYSTAL Z6 MINI (WHITE)(mATX) (1Y) - 0'),
      true,
      'WHITE option should match WHITE request'
    );
    assert.strictEqual(
      IHC.formFiller.isColorVariantCompatible(reqColors, 'CASE (เคส) iHAVECPU CRYSTAL Z6 MINI (BLACK)(mATX) (1Y) - 20'),
      false,
      'BLACK option must NEVER match WHITE request'
    );
  });

  // 36. Center chat pane guard ignores left sidebar chat list previews (even on narrow windows)
  await runTest('36. Zaapi findAllOrderBubbleEntries ignores left sidebar chat preview items', () => {
    const composer = {
      tagName: 'TEXTAREA',
      closest: () => null,
      getBoundingClientRect: () => ({ left: 420, top: 720, width: 620, height: 60, right: 1040, bottom: 780 })
    };
    const sidebarPreview = {
      tagName: 'DIV',
      innerText: 'Poramed Noodang\n16:03\nYou: สเปกจัดประกอบ DIY SB-2612-09517',
      children: [],
      style: {},
      closest: () => null,
      contains: (other) => other === sidebarPreview,
      getBoundingClientRect: () => ({ left: 80, top: 420, width: 310, height: 56, right: 390, bottom: 476 })
    };
    const centerOrderBubble = {
      tagName: 'DIV',
      innerText: 'สเปก SB-2612-09489',
      children: [],
      style: {},
      closest: () => null,
      contains: (other) => other === centerOrderBubble,
      getBoundingClientRect: () => ({ left: 460, top: 300, width: 360, height: 42, right: 820, bottom: 342 })
    };

    const { IHC } = createBaseEnv({
      querySelectorAll: (sel) => {
        if (sel === 'textarea, [contenteditable="true"]') return [composer];
        if (sel === 'div, p, span') return [sidebarPreview, centerOrderBubble];
        return [];
      }
    });

    const entries = IHC.zaapi.findAllOrderBubbleEntries();
    assert.strictEqual(entries.length, 1, 'Should only capture bubble inside center chat pane');
    assert.strictEqual(entries[0].text, 'สเปก SB-2612-09489');
  });

  // 37. Search fallback strips trailing (2Y) warranty tag so CORSAIR K70 CORE finds in-stock non-DEMO item
  await runTest('37. buildProductSearchFallbacks strips trailing (2Y) warranty tag for IU lookup', () => {
    const { IHC } = createBaseEnv();
    const raw = 'KEYBOARD (คีย์บอร์ด) CORSAIR K70 CORE RGB (BLACK) (MLX RED LINEAR SWITCH) (EN/TH) (CH-910971E-TH) (2Y)';
    const queries = IHC.formFiller.buildProductSearchFallbacks(raw);
    assert.strictEqual(queries[0], raw);
    assert.strictEqual(
      queries[1],
      'KEYBOARD (คีย์บอร์ด) CORSAIR K70 CORE RGB (BLACK) (MLX RED LINEAR SWITCH) (EN/TH) (CH-910971E-TH)',
      'Second fallback query should strip trailing (2Y) warranty tag'
    );
    assert.ok(queries.includes('CH-910971E-TH'), 'Should also include part code fallback');
  });

  // 38. Separate item with SB code & shipping fee (ค่าส่ง DHL +฿50.-) parses shippingFee & stays separate mode
  await runTest('38. Separate item with SB code & ค่าส่ง DHL +฿50.- parses shippingFee and keeps separate mode', () => {
    const { IHC } = createBaseEnv();
    const msg = `สินค้าแยกชิ้น
-----------------
อุปกรณ์เสริม (ซื้อเพิ่ม):
+280.- BT USB ADAPTER (ยูเอสบีบลูทูธ) NETWORK TP-LINK UB500 BLUETOOTH 5.4 (LT)
-----------------

ค่าส่ง DHL +฿50.-

ยอดรวมสุทธิ: ฿330
มัดจำ: ฿330
ยอดคงเหลือ: ฿0

ลูกค้า: ณัชพล 0811822763
ที่อยู่: อมตะคอนโด เลขที่ 127/164 หมู่ที่ 5 ต.คลองตำหรุ อ.เมืองชลบุรี จ.ชลบุรี 20000

-----------------
เลขที่จัดสเปก: SB-2612-09434
ดูรูปภาพอุปกรณ์และสเปกเต็ม: https://admeta.me/s/eL2eaU4S`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.isSeparateItem, true);
    assert.strictEqual(r.specMode, 'separate');
    assert.strictEqual(r.sbCode, 'SB-2612-09434');
    assert.strictEqual(r.shippingFee, 50);
    assert.strictEqual(r.totalAmount, '330');
    assert.strictEqual(r.depositAmount, '330');
    assert.strictEqual(r.codAmount, '0');
    assert.strictEqual(r.separateItems.length, 1);
    assert.strictEqual(r.separateItems[0].unitPrice, 280);
    assert.strictEqual(r.firstName, 'ณัชพล');
    assert.strictEqual(r.postalCode, '20000');
  });

  // 39. Colonless deposit/COD ("มัดจำ 36,690บาท", "ปลายทาง 50,000") & typo shirt ("สื้อ XL")
  await runTest('39. Parses colonless มัดจำ 36,690บาท, ปลายทาง 50,000, and typo สื้อ XL', () => {
    const { IHC } = createBaseEnv();
    const msg = `DEC26AMD-D5-067 AMD RYZEN 7 9800X3D 4.7GHz 8C/16T / X870 / RTX 5070 12GB / 16GB DDR5 6000MHz / M.2 500GB / 850W (80+GOLD) / CS240
฿74,990

รายการปรับแต่ง:
+9,600.- RAM → KINGSTON FURY BEAST 32GB (16×2) DDR5 5600MHz BLACK (KF556C40BBK2-32) (LT)
+2,100.- SSD → KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)

ยอดรวมสุทธิ: ฿86,690

-----------------
เลขที่จัดสเปก: SB-2612-09825
ดูรูปภาพอุปกรณ์และสเปกเต็ม: https://admeta.me/s/3xEk6zJK

มัดจำ 36,690บาท
ปลายทาง 50,000

สื้อ XL
ปฐพล อ่อนแก้ว
108/3 ซอยชุมชนตลาดปีนัง ถนนสุนทรโกษา แขวงคลองเตย เขตคลองเตย
กรุงเทพฯ 10110
เบอร์ 0628710855`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.totalAmount, '86,690');
    assert.strictEqual(r.depositAmount, '36,690');
    assert.strictEqual(r.codAmount, '50,000');
    assert.strictEqual(r.shirtItem, 'เสื้อ XL');
    assert.strictEqual(r.firstName, 'ปฐพล');
    assert.strictEqual(r.lastName, 'อ่อนแก้ว');
    assert.strictEqual(r.phone, '0628710855');

    const cust = IHC.zaapi.extractCustomerInfoForAdmeta(msg);
    assert.strictEqual(cust.deposit, '36690');
    assert.strictEqual(cust.shirtSize, 'XL');
  });

  // 40. Preset COMSET: MONITOR / AIR COOLER / LIQUID COOLER ซื้อเพิ่ม -> addonItems, while COOLING → upgrade & ทดแทน stay in upgrades
  await runTest('40. Preset COMSET routes MONITOR/AIR COOLER/LIQUID COOLER ซื้อเพิ่ม to addonItems and keeps upgrades/replace in upgrades', () => {
    const { IHC } = createBaseEnv();

    // 1) Exact user screenshot case (DEC26-D4-002 + MONITOR ซื้อเพิ่ม + ทดแทน RAM →)
    const screenshotMsg = `DEC26-D4-002 AMD RYZEN 5 5500GT 3.6GHz 6C/12T / A520M / 16GB DDR4 3200MHz / M.2 500GB / 600W / CASE
฿16,990

รายการปรับแต่ง:
+2,750.- MONITOR (จอมอนิเตอร์) ACER EK251Q P6BMIX - 24.5 IPS FHD 144Hz (3Y) ซื้อเพิ่ม
ทดแทน RAM → HIKSEMI FUTURE 16GB (16×1) DDR4 3200MHz BLACK (HSC416U32C2-16G) (LT)

ยอดรวมสุทธิ: ฿19,740

ลูกค้า: สมชาย ใจดี 0812345678
ที่อยู่: 123/45 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540`;

    const r1 = IHC.zaapi.extractChatOrderData(screenshotMsg);
    assert.strictEqual(r1.specMode, 'preset');
    assert.strictEqual(r1.isDiyBuild, false);
    assert.strictEqual(r1.setCode, 'DEC26-D4-002');
    assert.strictEqual(r1.addonItems.length, 1);
    assert.strictEqual(r1.addonItems[0].sectionName, 'MONITOR');
    assert.strictEqual(r1.addonItems[0].productName, 'MONITOR (จอมอนิเตอร์) ACER EK251Q P6BMIX - 24.5 IPS FHD 144Hz (3Y)');
    assert.strictEqual(r1.addonItems[0].unitPrice, 2750);
    assert.strictEqual(r1.addonItems[0].quantity, 1);
    assert.strictEqual(r1.upgrades.length, 1);
    assert.strictEqual(r1.upgrades[0].sectionName, 'MEMORY');
    assert.strictEqual(r1.upgrades[0].isReplace, true);
    assert.strictEqual(r1.upgrades[0].isAddon, false);

    // 2) AIR COOLER & LIQUID COOLER with ซื้อเพิ่ม (trailing, non-trailing before qty, parenthesized, arrow+ซื้อเพิ่ม, and arrowless)
    const coolerAddonMsg = `DEC26-D4-002 AMD RYZEN 5 5500GT
฿16,990

รายการปรับแต่ง:
+1,700.- AIR COOLER (ซิงค์ลม) ID-COOLING SE-214-XT-V2 PLUS (2Y) ซื้อเพิ่ม [x2 ชิ้น] (฿850/ชิ้น)
+2,490.- LIQUID COOLER (ชุดน้ำปิด) ID-COOLING FX240 PRO BLACK (3Y) (ซื้อเพิ่ม)
+3,190.- MONITOR → ACER NITRO VG240Y (3Y) ซื้อเพิ่ม [x1 ชิ้น]
+990.- AIR COOLER (ซิงค์ลม) DEEPCOOL AG400 BK ARGB (1Y)
ทดแทน RAM → HIKSEMI FUTURE 16GB (16×1) DDR4 3200MHz BLACK (HSC416U32C2-16G) (LT)

ยอดรวมสุทธิ: ฿25,360

ลูกค้า: สมชาย ใจดี 0812345678
ที่อยู่: 123/45 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540`;

    const r2 = IHC.zaapi.extractChatOrderData(coolerAddonMsg);
    assert.strictEqual(r2.upgrades.length, 1);
    assert.strictEqual(r2.upgrades[0].sectionName, 'MEMORY');
    assert.strictEqual(r2.upgrades[0].isReplace, true);
    assert.strictEqual(r2.addonItems.length, 4);

    const airQty = r2.addonItems.find(a => a.productName.includes('ID-COOLING SE-214-XT-V2 PLUS'));
    assert.ok(airQty, 'AIR COOLER with ซื้อเพิ่ม before qty should be in addonItems');
    assert.strictEqual(airQty.sectionName, 'COOLING SYSTEM');
    assert.strictEqual(airQty.quantity, 2);
    assert.strictEqual(airQty.unitPrice, 850);
    assert.ok(!airQty.productName.includes('ซื้อเพิ่ม'), 'ซื้อเพิ่ม should be stripped from productName');

    const liqParen = r2.addonItems.find(a => a.productName.includes('ID-COOLING FX240 PRO BLACK'));
    assert.ok(liqParen, 'LIQUID COOLER with (ซื้อเพิ่ม) should be in addonItems');
    assert.strictEqual(liqParen.sectionName, 'COOLING SYSTEM');
    assert.strictEqual(liqParen.quantity, 1);
    assert.strictEqual(liqParen.unitPrice, 2490);
    assert.ok(!liqParen.productName.includes('ซื้อเพิ่ม'), '(ซื้อเพิ่ม) should be stripped from productName');

    const monArrowAddon = r2.addonItems.find(a => a.productName.includes('ACER NITRO VG240Y'));
    assert.ok(monArrowAddon, 'MONITOR with arrow + ซื้อเพิ่ม should be in addonItems');
    assert.strictEqual(monArrowAddon.sectionName, 'MONITOR');
    assert.strictEqual(monArrowAddon.unitPrice, 3190);
    assert.strictEqual(monArrowAddon.quantity, 1);

    const airNoArrow = r2.addonItems.find(a => a.productName.includes('DEEPCOOL AG400'));
    assert.ok(airNoArrow, 'Arrowless AIR COOLER without ทดแทน should be in addonItems');
    assert.strictEqual(airNoArrow.sectionName, 'COOLING SYSTEM');
    assert.strictEqual(airNoArrow.unitPrice, 990);

    // 3) Genuine COOLING → LIQUID COOLER upgrade (no ซื้อเพิ่ม) stays in upgrades
    const coolerUpgradeMsg = `DEC26-D4-048 INTEL I5-12400F / HS
฿33,990

รายการปรับแต่ง:
+1,500.- COOLING → LIQUID COOLER (ชุดน้ำปิด) ID-COOLING FX240 PRO BLACK (3Y)
ทดแทน RAM → KINGSTON FURY BEAST 16GB DDR4 3200MHz (LT)

ยอดรวมสุทธิ: ฿35,490

ลูกค้า: สมชาย ใจดี 0812345678
ที่อยู่: 123/45 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540`;

    const r3 = IHC.zaapi.extractChatOrderData(coolerUpgradeMsg);
    assert.strictEqual(r3.addonItems.length, 0);
    assert.strictEqual(r3.upgrades.length, 2);
    assert.strictEqual(r3.upgrades[0].sectionName, 'COOLING SYSTEM');
    assert.strictEqual(r3.upgrades[0].priceDelta, 1500);
    assert.strictEqual(r3.upgrades[0].isReplace, false);
    assert.strictEqual(r3.upgrades[0].isAddon, false);
    assert.strictEqual(r3.upgrades[1].sectionName, 'MEMORY');
    assert.strictEqual(r3.upgrades[1].isReplace, true);
  });

  // 41. DIY mode with MONITOR / AIR COOLER / LIQUID COOLER stays in diyComponents (unchanged)
  await runTest('41. DIY mode keeps MONITOR and AIR/LIQUID COOLER in diyComponents unchanged', () => {
    const { IHC } = createBaseEnv();

    const diyAirMsg = `สเปกจัดประกอบ DIY
• ฿5,990.- CPU (ซีพียู) AMD AM4 RYZEN 5 5500GT (3Y)
• ฿2,490.- MAINBOARD (เมนบอร์ด) MSI A520M-A PRO (3Y)
• ฿850.- AIR COOLER (ซิงค์ลม) ID-COOLING SE-214-XT-V2 PLUS (2Y)
• ฿2,750.- MONITOR (จอมอนิเตอร์) ACER EK251Q P6BMIX - 24.5 IPS FHD 144Hz (3Y)
ยอดรวมสุทธิ: ฿12,080
ลูกค้า: สมชาย ใจดี 0812345678
ที่อยู่: 123/45 ต.บางพลี อ.บางพลี จ.สมุทรปราการ 10540`;

    const rAir = IHC.zaapi.extractChatOrderData(diyAirMsg);
    assert.strictEqual(rAir.isDiyBuild, true);
    assert.strictEqual(rAir.specMode, 'diy');
    assert.ok(rAir.diyComponents.some(c => c.sectionName === 'COOLING SYSTEM' && c.productName.includes('AIR COOLER')));
    assert.ok(rAir.diyComponents.some(c => c.sectionName === 'MONITOR' && c.productName.includes('ACER EK251Q')));
    assert.strictEqual(rAir.addonItems.length, 0);

    const diyLiquidMsg = diyAirMsg.replace(
      '• ฿850.- AIR COOLER (ซิงค์ลม) ID-COOLING SE-214-XT-V2 PLUS (2Y)',
      '• ฿2,490.- LIQUID COOLER (ชุดน้ำปิด) ID-COOLING FX240 PRO BLACK (3Y)'
    );
    const rLiq = IHC.zaapi.extractChatOrderData(diyLiquidMsg);
    assert.strictEqual(rLiq.isDiyBuild, true);
    assert.ok(rLiq.diyComponents.some(c => c.sectionName === 'COOLING SYSTEM' && c.productName.includes('LIQUID COOLER')));
    assert.ok(rLiq.diyComponents.some(c => c.sectionName === 'MONITOR' && c.productName.includes('ACER EK251Q')));
    assert.strictEqual(rLiq.addonItems.length, 0);
  });

  // 42. Unlabeled VAT block after shipping address must NOT overwrite shipping postal/province and MUST populate vat
  await runTest('42. Unlabeled VAT block with 13-digit Tax ID splits cleanly from shipping address', () => {
    const { IHC } = createBaseEnv();
    const msg = `DEC26-D4-030 INTEL I5-14400F 2.5GHz 10C/16T / H610M / RX 9050 8GB / 16GB DDR4 3200MHz / M.2 500GB / 550W (80+SILVER) / HS
฿29,990

รายการปรับแต่ง:
+3,690.- MONITOR (จอมอนิเตอร์) ACER NITRO VG270 P6BMIPX - 27 IPS FHD 144Hz (3Y) ซื้อเพิ่ม
+2,100.- SSD → KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)
ทดแทน RAM → HIKSEMI FUTURE 8GB (8×1) DDR4 3200MHz BLACK (HSC408U32C2-8G) (LT) [x2 ชิ้น]
+600.- CASE → iHAVECPU CRYSTAL Z6 (WHITE)(ATX) (1Y)

ยอดรวมสุทธิ: ฿38,670 *ชำระแล้ว*

เสื้อ: L
ลูกค้า: ภูริชญา บรรจงกิจ 0947902628
ที่อยู่: บ้านเพลินสุข 329 ม.1 ต.แม่กา อ.เมืองพะเยา จ.พะเยา 56000

นายนภา บรรจงกิจ
3210300159121
107 หมู่ที่ 1 ตำบลกร่ำ อำเภอแกลง จังหวัดระยอง 21190
dankavee@gmail.com
บุคคลธรรมดา

-------------------
เลขที่จัดสเปก: SB-2612-08264
ดูรูปภาพอุปกรณ์และสเปกเต็ม: https://admeta.me/s/YjM2yXej`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.firstName, 'ภูริชญา');
    assert.strictEqual(r.lastName, 'บรรจงกิจ');
    assert.strictEqual(r.phone, '0947902628');
    assert.strictEqual(r.postalCode, '56000');
    assert.strictEqual(r.province, 'พะเยา');
    assert.strictEqual(r.amphoe, 'เมืองพะเยา');
    assert.strictEqual(r.tambon, 'แม่กา');
    assert.strictEqual(r.sbCode, 'SB-2612-08264');

    assert.strictEqual(r.vat.hasVat, true);
    assert.strictEqual(r.vat.isJuristic, false);
    assert.strictEqual(r.vat.firstName, 'นายนภา');
    assert.strictEqual(r.vat.lastName, 'บรรจงกิจ');
    assert.strictEqual(r.vat.taxId, '3210300159121');
    assert.strictEqual(r.vat.postalCode, '21190');
    assert.strictEqual(r.vat.province, 'ระยอง');
    assert.strictEqual(r.vat.amphoe, 'แกลง');
    assert.strictEqual(r.vat.tambon, 'กร่ำ');
    assert.strictEqual(r.vat.email, 'dankavee@gmail.com');
    assert.ok(!String(r.vat.address || '').includes('บุคคลธรรมดา'), 'บุคคลธรรมดา must not leak into VAT address');
  });

  // 43. VAT header "ใบกำกับภาษีในนามบุคคล" with address BEFORE 13-digit Tax ID
  await runTest('43. VAT header ใบกำกับภาษีในนามบุคคล parses person name and VAT address before Tax ID', () => {
    const { IHC } = createBaseEnv();
    const msg = `DEC26-D4-046 AMD RYZEN 5 5500GT 3.6GHz 6C/12T / A520 / RTX 5060 8GB / 16GB DDR4 3200MHz / M.2 500GB / 650W (80+BRONZE)
฿32,990

รายการปรับแต่ง:
+4,490.- RAM → HIKSEMI FUTURE 16GB (16×1) DDR4 3200MHz BLACK (HSC416U32C2-16G) (LT) [x2 ชิ้น]
+400.- CASE → CORSAIR iCUE LINK 3500X RGB TEMPERED GLASS (WHITE)(E-ATX)(CC-9011281-WW) (2Y)

ยอดรวมสุทธิ: ฿37,880 // ชำระแล้ว

เสื้อ: M
ลูกค้า: ชนาพร ไตรโชค 0870307373
ที่อยู่: 69/1 ม.8 ซ.ดงหัวโขด(สวนเงาะ) ต.บ้านพระ อ.เมืองปราจีนบุรี จ.ปราจีนบุรี 25230

ใบกำกับภาษีในนามบุคคล

ชนาพร ไตรโชค
69/3 หมู่8 ต.บ้านพระ อ.เมืองปราจีนบุรี จ.ปราจีนบุรี
1100600466024
zzisekaiusagi@gmail.com

-------------------
เลขที่จัดสเปก: SB-2612-11505`;

    const r = IHC.zaapi.extractChatOrderData(msg);
    assert.strictEqual(r.firstName, 'ชนาพร');
    assert.strictEqual(r.lastName, 'ไตรโชค');
    assert.strictEqual(r.postalCode, '25230');

    assert.strictEqual(r.vat.hasVat, true);
    assert.strictEqual(r.vat.isJuristic, false);
    assert.strictEqual(r.vat.firstName, 'ชนาพร');
    assert.strictEqual(r.vat.lastName, 'ไตรโชค');
    assert.strictEqual(r.vat.taxId, '1100600466024');
    assert.strictEqual(r.vat.email, 'zzisekaiusagi@gmail.com');
    assert.ok(String(r.vat.address || '').includes('69/3'), `Expected VAT address to include 69/3, got "${r.vat.address}"`);
    assert.strictEqual(r.vat.province, 'ปราจีนบุรี');
    assert.strictEqual(r.vat.amphoe, 'เมืองปราจีนบุรี');
    assert.strictEqual(r.vat.tambon, 'บ้านพระ');
  });

  // 44. Field sanity guard looksLikeAddressNotName catches address/number leaks into name fields
  await runTest('44. looksLikeAddressNotName rejects address-like values and allows real names', () => {
    const { IHC } = createBaseEnv();
    const fn = IHC.formFiller.looksLikeAddressNotName;
    assert.strictEqual(fn('69/3'), true);
    assert.strictEqual(fn('หมู่8 ต.บ้านพระ อ.เมืองปราจีนบุรี'), true);
    assert.strictEqual(fn('25230'), true);
    assert.strictEqual(fn('ชนาพร'), false);
    assert.strictEqual(fn('ไตรโชค'), false);
    assert.strictEqual(fn('บริษัท ไอ แฮฟ ซีพียู จำกัด'), false);
  });

  // 45. Zaapi Shipping/VAT Side Drawer validates missing fields & round-trips cleanly into extractChatOrderData
  await runTest('45. zaapiFormDrawer validates incomplete fields and formats ERP-compatible Shipping + VAT text', () => {
    const { IHC } = createBaseEnv();
    const drawer = IHC.zaapiFormDrawer;
    assert.ok(drawer && typeof drawer.validateFormState === 'function');

    const badErrs = drawer.validateFormState({
      shirtSize: 'L',
      firstName: 'สมชาย',
      lastName: '',
      phone: '08123',
      address: '69/3 หมู่8 ต.บ้านพระ อ.เมืองปราจีนบุรี จ.ปราจีนบุรี',
      hasVat: true,
      vatType: 'juristic',
      vatCompanyName: 'บริษัท ทดสอบ จำกัด',
      vatBranch: 'สำนักงานใหญ่',
      vatTaxId: '01055601234',
      vatPhone: '',
      vatEmail: 'bad-email',
      vatAddress: '69/3 หมู่8 ต.บ้านพระ'
    });
    const badFields = badErrs.map(e => e.field);
    assert.ok(badFields.includes('lastName'));
    assert.ok(badFields.includes('phone'));
    assert.ok(badFields.includes('address'));
    assert.ok(badFields.includes('vatTaxId'));
    assert.ok(!badFields.includes('vatPhone'));
    assert.ok(badFields.includes('vatEmail'));
    assert.ok(badFields.includes('vatAddress'));

    const goodState = {
      shirtSize: 'XL',
      firstName: 'ชนาพร',
      lastName: 'ไตรโชค',
      phone: '0870307373',
      address: '69/1 ม.8 ต.บ้านพระ อ.เมืองปราจีนบุรี จ.ปราจีนบุรี 25230',
      mapUrl: 'https://maps.app.goo.gl/abc123',
      hasVat: true,
      vatType: 'juristic',
      vatCompanyName: 'บริษัท ไอ แฮฟ ซีพียู จำกัด',
      vatBranch: 'สำนักงานใหญ่',
      vatTaxId: '0105560123454',
      vatPhone: '0870307373',
      vatEmail: 'vat@ihavecpu.com',
      vatAddress: '69/3 ม.8 ต.บ้านพระ อ.เมืองปราจีนบุรี จ.ปราจีนบุรี 25230'
    };
    assert.strictEqual(drawer.isValidThaiTaxId13('0105560123454'), true);
    assert.strictEqual(drawer.isValidThaiTaxId13('0105560123456'), false);
    assert.ok(drawer.buildMissingInfoReply(badErrs).includes('รบกวนขอข้อมูลเพิ่มเติม'));
    assert.strictEqual(drawer.validateFormState(goodState).length, 0);

    const formatted = drawer.formatShippingVatText(goodState);
    assert.ok(formatted.includes('เสื้อ: XL'));
    assert.ok(formatted.includes('ลูกค้า: ชนาพร ไตรโชค 0870307373'));
    assert.ok(formatted.includes('Location: https://maps.app.goo.gl/abc123'));
    assert.ok(formatted.includes('ใบกำกับภาษี:'));

    const parsed = IHC.zaapi.extractChatOrderData(`DEC26-D4-046\n฿32,990\nยอดรวมสุทธิ: ฿32,990\n\n${formatted}`);
    assert.strictEqual(parsed.firstName, 'ชนาพร');
    assert.strictEqual(parsed.lastName, 'ไตรโชค');
    assert.strictEqual(parsed.phone, '0870307373');
    assert.strictEqual(parsed.postalCode, '25230');
    assert.strictEqual(parsed.shirtItem, 'เสื้อ: XL');
    assert.strictEqual(parsed.vat.hasVat, true);
    assert.strictEqual(parsed.vat.isJuristic, true);
    assert.strictEqual(parsed.vat.taxId, '0105560123454');
    assert.strictEqual(parsed.vat.email, 'vat@ihavecpu.com');
    assert.strictEqual(parsed.vat.postalCode, '25230');
  });

  // 46. Zaapi Form Drawer outputs ONLY Shipping + VAT cleanly (no price/SB lines) from multi-bubble customer text
  await runTest('46. zaapiFormDrawer parses combined multi-bubble customer text and outputs ONLY Shipping + VAT (no price/SB)', () => {
    const { IHC } = createBaseEnv();
    const drawer = IHC.zaapiFormDrawer;

    const multiBubbleRaw = [
      'ชนาพร ไตรโชค 0870307373\n69/1 ม.8 ต.บ้านพระ อ.เมืองปราจีนบุรี จ.ปราจีนบุรี 25230',
      'https://maps.app.goo.gl/xyz789',
      'เสื้อ XL',
      'ยอดรวมสุทธิ: ฿38,670\nมัดจำ: ฿3,000\nยอดคงเหลือ: ฿35,670\nSB-2612-11505'
    ].join('\n\n');

    const parsedForm = drawer.parseRawCustomerTextToForm(multiBubbleRaw);
    assert.strictEqual(parsedForm.firstName, 'ชนาพร');
    assert.strictEqual(parsedForm.lastName, 'ไตรโชค');
    assert.strictEqual(parsedForm.phone, '0870307373');
    assert.strictEqual(parsedForm.shirtSize, 'XL');
    assert.strictEqual(parsedForm.mapUrl, 'https://maps.app.goo.gl/xyz789');

    const out = drawer.formatShippingVatText(parsedForm);
    assert.ok(out.includes('เสื้อ: XL'));
    assert.ok(out.includes('ลูกค้า: ชนาพร ไตรโชค 0870307373'));
    assert.ok(out.includes('Location: https://maps.app.goo.gl/xyz789'));
    assert.ok(!out.includes('ยอดรวมสุทธิ'), 'Price must not appear in formatShippingVatText');
    assert.ok(!out.includes('มัดจำ'), 'Deposit must not appear in formatShippingVatText');
    assert.ok(!out.includes('ยอดคงเหลือ'), 'COD must not appear in formatShippingVatText');
    assert.ok(!out.includes('เลขที่จัดสเปก'), 'SB code must not appear in formatShippingVatText');

    const roundTrip = IHC.zaapi.extractChatOrderData(out);
    assert.strictEqual(roundTrip.firstName, 'ชนาพร');
    assert.strictEqual(roundTrip.lastName, 'ไตรโชค');
    assert.strictEqual(roundTrip.phone, '0870307373');
    assert.strictEqual(roundTrip.postalCode, '25230');
  });

  // 47. Real Zaapi customer chat patterns: แขวง/เขต, เสื้อXL, เสื้อไซซ์Mค่ะ, ไซซ์ L ครับ, standalone XL, T.087-, ชื่อกิตติพัฒน์
  await runTest('47. Real Zaapi customer patterns parse cleanly into Shipping/VAT drawer', () => {
    const { IHC } = createBaseEnv();
    const drawer = IHC.zaapiFormDrawer;

    // Case A: แขวง/เขตบางซื่อ
    const r1 = drawer.parseRawCustomerTextToForm('ธนากร วาณิชธนากุล\n0982862644\n860/361\nถ.กรุงเทพฯ - นนทบุรี แขวง/เขตบางซื่อ\nกทม 10800');
    assert.strictEqual(r1.firstName, 'ธนากร');
    assert.strictEqual(r1.lastName, 'วาณิชธนากุล');
    assert.strictEqual(r1.phone, '0982862644');
    assert.ok(r1.address.includes('บางซื่อ') && r1.address.includes('10800'));

    // Case B: Fluke Wasd Wasd — phone AFTER address + "ไซซ์ L ครับ" + Google Maps link
    const r2 = drawer.parseRawCustomerTextToForm('วิชิระ มาตราคำภา\n559/175 หมู่บ้านบริทาเนียสุวรรณภูมิ หมู่ 2 ถนนวัดบางบ่อ ต. บางบ่อ อ. บางบ่อ จ. สมุทรปราการ\n062-679-0720\nไซซ์ L ครับ\n\nhttps://maps.app.goo.gl/GdSLKquYvekQPEX3A?g_st=ic');
    assert.strictEqual(r2.firstName, 'วิชิระ');
    assert.strictEqual(r2.lastName, 'มาตราคำภา');
    assert.ok(r2.address.includes('559/175'));
    assert.strictEqual(r2.shirtSize, 'L');
    assert.strictEqual(r2.phone, '0626790720');
    assert.strictEqual(r2.mapUrl, 'https://maps.app.goo.gl/GdSLKquYvekQPEX3A?g_st=ic');

    // Case C: T.087-030-7373 + เสื้อไซซ์Mค่ะ + separated VAT bubble
    const r3 = drawer.parseRawCustomerTextToForm('ชนาพร ไตรโชค\n69/1 ม.8 ซ.ดงหัวโขด(สวนเงาะ)\nต.บ้านพระ อ.เมือง\nจ.ปราจีนบุรี 25230\nT.087-030-7373\n\nเสื้อไซซ์Mค่ะ\n\nชนาพร ไตรโชค\n69/3 หมู่8 ต.บ้านพระ อ.เมืองปราจีนบุรี จ.ปราจีนบุรี\n1100600466024\nzzisekaiusagi@gmail.com');
    assert.strictEqual(r3.shirtSize, 'M');
    assert.strictEqual(r3.phone, '0870307373');
    assert.strictEqual(r3.hasVat, true);
    assert.strictEqual(r3.vatTaxId, '1100600466024');
    assert.strictEqual(r3.vatEmail, 'zzisekaiusagi@gmail.com');

    // Case D: Address before "ชื่อกิตติพัฒน์ บุญประจวบ" + "เสื้อXL" + "ประเทศไทย"
    const r4 = drawer.parseRawCustomerTextToForm('557/129 ซอย พหลโยธิน 56 แขวงสายไหม เขตสายไหม กรุงเทพมหานคร ประเทศไทย\nเดอะคิวบ์ พลัสพหลโยธิน 56 ห้องเลขที่ 557/129 ชั้นที่ 7 ตึก/อาคารB\nชื่อกิตติพัฒน์ บุญประจวบ\n0968966526\nเสื้อXL');
    assert.strictEqual(r4.firstName, 'กิตติพัฒน์');
    assert.strictEqual(r4.lastName, 'บุญประจวบ');
    assert.strictEqual(r4.phone, '0968966526');
    assert.strictEqual(r4.shirtSize, 'XL');
    assert.ok(r4.address.includes('557/129') && r4.address.includes('สายไหม'), `Expected kittipat address with 557/129 & สายไหม, got "${r4.address}"`);
    assert.ok(!r4.address.includes('ประเทศไทย'));

    // Case E: "ขอไซซ์ L ครับ", "ไซส์เสื้อ : L", and "เสื้อไซค์ XL" + "ไม่เอาใบกำกับภาษีแล้วครับ"
    assert.strictEqual(drawer.extractShirtSizeFromText('ขอไซซ์ L ครับ'), 'L');
    assert.strictEqual(drawer.extractShirtSizeFromText('ไซส์เสื้อ : L'), 'L');
    assert.strictEqual(drawer.extractShirtSizeFromText('เสื้อไซค์ XL'), 'XL');

    const r5 = drawer.parseRawCustomerTextToForm('นาย ภัทรชัย บัวแสน\n7/2 หมู่5 ต.หนองละลอก อ.บ้านค่าย จ.ระยอง 21120\n0988588246\nเสื้อไซค์ XL\n\nไม่เอาใบกำกับภาษีแล้วครับ');
    assert.strictEqual(r5.firstName, 'นาย ภัทรชัย');
    assert.strictEqual(r5.lastName, 'บัวแสน');
    assert.strictEqual(r5.phone, '0988588246');
    assert.strictEqual(r5.shirtSize, 'XL');
    assert.strictEqual(r5.hasVat, false);
    assert.ok(r5.address.includes('7/2') && r5.address.includes('21120'));
  });

  // 48. Regression: Admin empty template child-span leak, Poohja0 customer-filled template, kittipat address-before-name, and per-chat draft key
  await runTest('48. Rejects admin empty template child spans, parses Poohja0 & kittipat cleanly, and isolates draft keys by contactName', () => {
    const adminTemplateFull = `รบกวนลูกค้าแจ้งข้อมูลจัดส่งได้เลยครับผม
ชื่อ - สกุล :
เบอร์โทรติดต่อ :
ที่อยู่จัดส่ง (บ้านเลขที่, หมู่, ตำบล, อำเภอ, จังหวัด, รหัสไปรษณีย์)
ซื้อเครื่องประกอบแจ้งไซซ์เสื้อแถมได้เลยครับ ( S / M / L / XL / 2XL / 3XL)`;

    const poohjaFilled = `รบกวนลูกค้าแจ้งข้อมูลจัดส่งได้เลยครับผม

ชื่อ - สกุล : ภัทรกร เตียวเจริญกิจ
เบอร์โทรติดต่อ :0652634553,0800489794
ที่อยู่จัดส่ง (25, หมู่21,ต. หนองมะค่าโมง, อ.ด่านช้าง, จ.สุพรรณบุรี, (72180)
ซื้อเครื่องประกอบแจ้งไซซ์ เสื้อแถมได้เลยครับ ( XL )`;

    function makeDomNode(text, top, parent = null) {
      const node = {
        innerText: text,
        parentElement: parent,
        children: [],
        getBoundingClientRect: () => ({ left: 450, top, width: 320, height: 40, right: 770, bottom: top + 40 }),
        contains(other) {
          return other === node || node.children.some(c => c === other || c.contains(other));
        }
      };
      if (parent) parent.children.push(node);
      return node;
    }

    // 1) Admin empty template bubble + inner child spans MUST all be rejected by collectRecentCustomerBubbles
    const adminBubble = makeDomNode(adminTemplateFull, 100, null);
    const adminSpanName = makeDomNode('ชื่อ - สกุล :', 110, adminBubble);
    const adminSpanPhone = makeDomNode('เบอร์โทรติดต่อ :', 125, adminBubble);
    const adminSpanAddr = makeDomNode('ที่อยู่จัดส่ง (บ้านเลขที่, หมู่, ตำบล, อำเภอ, จังหวัด, รหัสไปรษณีย์)', 140, adminBubble);
    const adminSpanShirt = makeDomNode('ซื้อเครื่องประกอบแจ้งไซซ์เสื้อแถมได้เลยครับ ( S / M / L / XL / 2XL / 3XL)', 160, adminBubble);
    const adminChildWrap = makeDomNode('ชื่อ - สกุล :\nเบอร์โทรติดต่อ :\nที่อยู่จัดส่ง (บ้านเลขที่, หมู่, ตำบล, อำเภอ, จังหวัด, รหัสไปรษณีย์)', 110, adminBubble);

    const envAdminOnly = createBaseEnv({
      querySelectorAll: () => [adminBubble, adminChildWrap, adminSpanName, adminSpanPhone, adminSpanAddr, adminSpanShirt]
    });
    assert.strictEqual(envAdminOnly.IHC.zaapi.collectRecentCustomerBubbles(6), '');

    // Empty admin template pasted directly must NOT produce เบอร์โทรติดต่อ as name or S as shirtSize
    const emptyParsed = envAdminOnly.IHC.zaapiFormDrawer.parseRawCustomerTextToForm(adminTemplateFull);
    assert.strictEqual(emptyParsed.firstName, '');
    assert.strictEqual(emptyParsed.lastName, '');
    assert.strictEqual(emptyParsed.phone, '');
    assert.strictEqual(emptyParsed.address, '');
    assert.strictEqual(emptyParsed.shirtSize, '');

    // 2) Poohja0: customer copied admin template and filled it in -> KEPT, greeting stripped, parsed cleanly
    const poohjaBubble = makeDomNode(poohjaFilled, 250, null);
    const envPoohja = createBaseEnv({
      querySelectorAll: () => [adminBubble, adminSpanName, adminSpanPhone, adminSpanAddr, adminSpanShirt, poohjaBubble]
    });
    const collectedPoohja = envPoohja.IHC.zaapi.collectRecentCustomerBubbles(6);
    assert.ok(collectedPoohja.includes('ภัทรกร เตียวเจริญกิจ'), 'Customer-filled template must be kept');
    assert.ok(!collectedPoohja.includes('รบกวนลูกค้าแจ้งข้อมูลจัดส่งได้เลยครับผม'), 'Leading admin greeting must be stripped');
    assert.ok(!collectedPoohja.includes('บ้านเลขที่, หมู่'), 'Admin empty template must not leak');

    const parsedPoohja = envPoohja.IHC.zaapiFormDrawer.parseRawCustomerTextToForm(collectedPoohja);
    assert.strictEqual(parsedPoohja.firstName, 'ภัทรกร');
    assert.strictEqual(parsedPoohja.lastName, 'เตียวเจริญกิจ');
    assert.ok(!parsedPoohja.lastName.includes('เบอร์โทรติดต่อ'));
    assert.strictEqual(parsedPoohja.phone, '0652634553, 0800489794');
    assert.ok(parsedPoohja.address.includes('25') && parsedPoohja.address.includes('72180'), `Expected Poohja0 address with 25 & 72180, got "${parsedPoohja.address}"`);
    assert.ok(!parsedPoohja.address.includes('(72180') && !parsedPoohja.address.startsWith('('), `Parentheses should be cleaned from address, got "${parsedPoohja.address}"`);
    assert.strictEqual(parsedPoohja.shirtSize, 'XL');

    // 3) kittipat: address lines BEFORE ชื่อกิตติพัฒน์ บุญประจวบ -> address must contain 557/129 & สายไหม (NOT empty)
    const kittipatText = `557/129 ซอย พหลโยธิน 56 แขวงสายไหม เขตสายไหม กรุงเทพมหานคร ประเทศไทย
เดอะคิวบ์ พลัสพหลโยธิน 56 ห้องเลขที่ 557/129 ชั้นที่ 7 ตึก/อาคารB
ชื่อกิตติพัฒน์ บุญประจวบ
0968966526
เสื้อXL`;
    const parsedKittipat = envPoohja.IHC.zaapiFormDrawer.parseRawCustomerTextToForm(kittipatText);
    assert.strictEqual(parsedKittipat.firstName, 'กิตติพัฒน์');
    assert.strictEqual(parsedKittipat.lastName, 'บุญประจวบ');
    assert.strictEqual(parsedKittipat.phone, '0968966526');
    assert.strictEqual(parsedKittipat.shirtSize, 'XL');
    assert.ok(parsedKittipat.address.includes('557/129') && parsedKittipat.address.includes('สายไหม'), `Expected kittipat address with 557/129 & สายไหม, got "${parsedKittipat.address}"`);

    // 4) getDraftStorageKey includes contactName so previewed chats never collide
    const makeHeaderNodes = (name) => {
      const pageTag = {
        innerText: 'iHAVECPU',
        getBoundingClientRect: () => ({ left: 400, top: 40, width: 80, height: 20, right: 480, bottom: 60 }),
        querySelectorAll: () => []
      };
      const headerParent = {
        innerText: `${name}\niHAVECPU`,
        parentElement: null,
        getBoundingClientRect: () => ({ left: 380, top: 10, width: 200, height: 60, right: 580, bottom: 70 }),
        querySelectorAll: () => []
      };
      pageTag.parentElement = headerParent;
      return [headerParent, pageTag];
    };

    const envChatA = createBaseEnv({ querySelectorAll: () => makeHeaderNodes('Poohja0') });
    const keyA = envChatA.IHC.zaapiFormDrawer.getDraftStorageKey();
    const envChatB = createBaseEnv({ querySelectorAll: () => makeHeaderNodes('kittipat') });
    const keyB = envChatB.IHC.zaapiFormDrawer.getDraftStorageKey();
    assert.ok(keyA.includes('Poohja0'), `Expected draft key A to include Poohja0, got "${keyA}"`);
    assert.ok(keyB.includes('kittipat'), `Expected draft key B to include kittipat, got "${keyB}"`);
    assert.notStrictEqual(keyA, keyB);
  });

  // 49. Zaapi Preview Modal scoping prevents background ticket bubbles (e.g. Poohja0) from leaking into foreground preview chat (จ.อ.กิตติพร ท.)
  await runTest('49. Zaapi Preview Modal scopes scan & header to active modal and ignores occluded background chat', () => {
    const makeNode = (text, rect, parent = null, children = []) => {
      const node = {
        tagName: 'DIV',
        innerText: text,
        parentElement: parent,
        getAttribute: () => '',
        closest: () => null,
        contains: (other) => other === node || children.some(c => c === other || c.contains?.(other)),
        getBoundingClientRect: () => rect,
        querySelectorAll: () => {
          const out = [];
          const walk = (arr) => {
            for (const c of arr) {
              out.push(c);
              if (c._children) walk(c._children);
            }
          };
          walk(children);
          return out;
        },
        _children: children
      };
      return node;
    };

    // Background chat behind modal (Poohja0)
    const bgBubble = makeNode(
      'ชื่อ - สกุล : ภัทรกร เตียวเจริญกิจ\nเบอร์โทรติดต่อ :0652634553\nที่อยู่จัดส่ง (25, หมู่21, ต. หนองมะค่าโมง, อ.ด่านช้าง, จ.สุพรรณบุรี, (72180)',
      { left: 420, top: 480, width: 320, height: 90, right: 740, bottom: 570 }
    );

    // Foreground Preview Modal (จ.อ.กิตติพร ท.) at left=60 (full-width preview)
    const modalPageTag = makeNode('iHAVECPU', { left: 60, top: 32, width: 70, height: 18, right: 130, bottom: 50 });
    const modalHeader = makeNode('จ.อ.กิตติพร ท.\niHAVECPU', { left: 10, top: 8, width: 220, height: 48, right: 230, bottom: 56 }, null, [modalPageTag]);
    modalPageTag.parentElement = modalHeader;

    const modalCustBubble = makeNode(
      'นาย กิตติพร ที่ขาว\nเบอร์โทร.092-896-3384\nที่อยู่จัดส่ง 94 ซ.ประชาอุทิศ 27 ถ.ประชาอุทิศ แขวงบางมด เขตทุ่งครุ กรุงเทพ 10140\nเสื้อไซซ์ XL ครับ',
      { left: 16, top: 420, width: 360, height: 95, right: 376, bottom: 515 }
    );
    const modalMapBubble = makeNode(
      'https://maps.app.goo.gl/83ZeEZwV3FFwhB5Z8?g_st=il',
      { left: 16, top: 610, width: 280, height: 32, right: 296, bottom: 642 }
    );
    const modalFooterHint = makeNode(
      'นี่คือตัวอย่าง หากต้องการส่งข้อความ กรุณาไปที่ทิกเก็ต',
      { left: 460, top: 720, width: 340, height: 24, right: 800, bottom: 744 }
    );

    const modalRoot = makeNode(
      'จ.อ.กิตติพร ท.\niHAVECPU\nนาย กิตติพร ที่ขาว\nนี่คือตัวอย่าง หากต้องการส่งข้อความ กรุณาไปที่ทิกเก็ต',
      { left: 0, top: 0, width: 1200, height: 780, right: 1200, bottom: 780 },
      null,
      [modalHeader, modalCustBubble, modalMapBubble, modalFooterHint]
    );
    modalHeader.parentElement = modalRoot;
    modalCustBubble.parentElement = modalRoot;
    modalMapBubble.parentElement = modalRoot;
    modalFooterHint.parentElement = modalRoot;

    const allDocNodes = [bgBubble, modalRoot, modalHeader, modalPageTag, modalCustBubble, modalMapBubble, modalFooterHint];
    const env = createBaseEnv({
      querySelectorAll: () => allDocNodes
    });

    // 1) Header detects จ.อ.กิตติพร ท. even when iHAVECPU is at left=60 (preview mode)
    const headerInfo = env.IHC.zaapi.extractChatHeaderInfo();
    assert.strictEqual(headerInfo.contactName, 'จ.อ.กิตติพร ท.');

    // 2) collectRecentCustomerBubbles reads ONLY modal bubbles, never Poohja0 behind it
    const pulled = env.IHC.zaapi.collectRecentCustomerBubbles(6);
    assert.ok(pulled.includes('นาย กิตติพร ที่ขาว'), 'Must pull foreground modal customer bubble');
    assert.ok(pulled.includes('maps.app.goo.gl/83ZeEZwV3FFwhB5Z8'), 'Must pull foreground modal map URL');
    assert.ok(!pulled.includes('ภัทรกร'), 'Must NEVER leak background ticket customer behind Preview Modal');

    const parsed = env.IHC.zaapiFormDrawer.parseRawCustomerTextToForm(pulled);
    assert.strictEqual(parsed.firstName, 'นาย กิตติพร');
    assert.strictEqual(parsed.lastName, 'ที่ขาว');
    assert.strictEqual(parsed.phone, '0928963384');
    assert.strictEqual(parsed.shirtSize, 'XL');
    assert.ok(parsed.address.includes('94') && parsed.address.includes('10140'));
    assert.strictEqual(parsed.mapUrl, 'https://maps.app.goo.gl/83ZeEZwV3FFwhB5Z8?g_st=il');
  });

  // 50. v3.8.0 Smart parsing: spaced email, correction bubble precedence, multi-bubble corporate VAT + multi-phone, pickup/6hr note, single-name mode
  await runTest('50. v3.8.0 Smart parser handles spaced email, name correction, Team41 multi-bubble corporate VAT, multi-phone & pickup', () => {
    const { IHC } = createBaseEnv();

    // Case 1: EnJoY ^_^ — spaced email "Suweera @th.clearpack.com" + name correction "สุวีณา" -> "สุวีรา" + clean branch "(สำนักงานใหญ่)"
    const enjoyText = `สุวีณา 0899680429

สุวีรา 0899680429

ที่อยู่จัดส่ง
สุวีรา 0899680429
บริษัท เคลียร์แพ็ค (ไทยแลนด์) จำกัด (สำนักงานใหญ่)
182 ซอยเทียนทะเล 19
ถนนบางขุนเทียน-ชายทะเล
แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพฯ 10150
โทร : 0899680429

ใบกำกับภาษี
บริษัท เคลียร์แพ็ค (ไทยแลนด์) จำกัด (สำนักงานใหญ่)
182 ซอยเทียนทะเล 19
ถนนบางขุนเทียน-ชายทะเล
แขวงท่าข้าม เขตบางขุนเทียน กรุงเทพฯ 10150
เลขประจำตัวผู้เสียภาษี : 0105537091207
โทร : 02-295-3319 แฟ็กซ์ : 02-295-3359
Suweera @th.clearpack.com`;
    const pEnjoy = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(enjoyText);
    assert.strictEqual(pEnjoy.firstName, 'สุวีรา');
    assert.strictEqual(pEnjoy.phone, '0899680429');
    assert.strictEqual(pEnjoy.hasVat, true);
    assert.strictEqual(pEnjoy.vatType, 'juristic');
    assert.strictEqual(pEnjoy.vatBranch, 'สำนักงานใหญ่');
    assert.strictEqual(pEnjoy.vatTaxId, '0105537091207');
    assert.strictEqual(pEnjoy.vatEmail, 'Suweera@th.clearpack.com');

    // Case 2: Team41 — corporate + Tax ID in bubble 1, 3-4-3 phone in bubble 2, standalone email in bubble 3
    const team41Text = `จัดส่งบริษัท ทีม สี่ หนึ่ง จำกัด (สำนักงานใหญ่)
เลขที่ 10/15 หมู่ที่ 2 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000
เลขประจำตัวผู้เสียภาษี 0125562029781
โทรศัพท์ 02-7802990 , 081-8488422

เบอร์โทรติดต่อ 082-8141-691

team41.co.th@gmail.com`;
    const pTeam = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(team41Text);
    assert.strictEqual(pTeam.firstName, 'บริษัท ทีม สี่ หนึ่ง จำกัด');
    assert.strictEqual(pTeam.singleNameMode, true);
    assert.ok(pTeam.detectedPhones.includes('027802990') && pTeam.detectedPhones.includes('0818488422') && pTeam.detectedPhones.includes('0828141691'), `Expected all 3 phones, got ${JSON.stringify(pTeam.detectedPhones)}`);
    assert.ok(pTeam.address.includes('10/15') && pTeam.address.includes('11000'), `Got address: ${pTeam.address}`);
    assert.strictEqual(pTeam.hasVat, true);
    assert.strictEqual(pTeam.vatType, 'juristic');
    assert.strictEqual(pTeam.vatCompanyName, 'บริษัท ทีม สี่ หนึ่ง จำกัด');
    assert.strictEqual(pTeam.vatBranch, 'สำนักงานใหญ่');
    assert.strictEqual(pTeam.vatTaxId, '0125562029781');
    assert.strictEqual(pTeam.vatEmail, 'team41.co.th@gmail.com');
    assert.ok(pTeam.vatAddress.includes('10/15') && pTeam.vatAddress.includes('11000'));
    // Validation passes cleanly without requiring lastName for corporate singleNameMode
    const teamErrs = IHC.zaapiFormDrawer.validateFormState(pTeam);
    assert.strictEqual(teamErrs.length, 0, `Expected 0 validation errors for Team41, got ${JSON.stringify(teamErrs)}`);

    // Case 3: Pickup at branch -> auto-fills pickup address and passes validation without 5-digit zip
    const pickupText = `คุณต้น 0891234567
รับสินค้าที่สาขารังสิตครับ`;
    const pPickup = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(pickupText);
    assert.ok(pPickup.address.includes('รังสิต'), `Expected pickup address with รังสิต, got "${pPickup.address}"`);
    const pickupErrs = IHC.zaapiFormDrawer.validateFormState(pPickup);
    assert.strictEqual(pickupErrs.length, 0, `Expected 0 validation errors for pickup, got ${JSON.stringify(pickupErrs)}`);
  });

  // 51. v3.9.0 Missing house number warning, postal-code vs province mismatch check, and Thai numeral conversion
  await runTest('51. v3.9.0 Detects missing house number, postal-code/province mismatch, and converts Thai numerals', () => {
    const { IHC } = createBaseEnv();

    // 1) Missing house number despite having 5-digit zip
    const noHouseErrs = IHC.zaapiFormDrawer.validateFormState({
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      phone: '0891234567',
      address: 'หมู่บ้านพฤกษา ต.บางบัวทอง อ.บางบัวทอง จ.นนทบุรี 11110',
      hasVat: false
    });
    assert.ok(noHouseErrs.some(e => e.label === 'บ้านเลขที่'), `Expected missing house number error, got ${JSON.stringify(noHouseErrs)}`);

    // 2) Postal code 10110 (Bangkok) mismatched with province นนทบุรี (expected 11)
    const zipMismatchErrs = IHC.zaapiFormDrawer.validateFormState({
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      phone: '0891234567',
      address: '99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 10110',
      hasVat: false
    });
    assert.ok(zipMismatchErrs.some(e => e.label === 'รหัสไปรษณีย์ไม่ตรงจังหวัด'), `Expected zip/province mismatch error, got ${JSON.stringify(zipMismatchErrs)}`);

    // 3) Matching postal code 11000 + นนทบุรี + house number 99/1 -> 0 errors
    const okErrs = IHC.zaapiFormDrawer.validateFormState({
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      phone: '0891234567',
      address: '99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000',
      hasVat: false
    });
    assert.strictEqual(okErrs.length, 0, `Expected 0 errors, got ${JSON.stringify(okErrs)}`);

    // 4) Thai numerals in phone & postal code auto-converted
    const thaiNumParsed = IHC.zaapiFormDrawer.parseRawCustomerTextToForm('สมชาย ใจดี\n๐๘๙-๑๒๓-๔๕๖๗\n๙๙/๑ ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี ๑๑๐๐๐');
    assert.strictEqual(thaiNumParsed.phone, '0891234567');
    assert.ok(thaiNumParsed.address.includes('99/1') && thaiNumParsed.address.includes('11000'));
  });

  // 52. v3.10.0 Offline Thai address DB (77 provinces / 7,436 tambons): auto-fills missing ต./อ./จ./ปณ. and catches invalid zip
  await runTest('52. v3.10.0 Offline Thai address DB auto-fills missing ต./อ./จ./ปณ. and rejects invalid postal codes', () => {
    const { IHC } = createBaseEnv();
    assert.ok(IHC.thaiAddressDb && IHC.thaiAddressDb.provinceCount === 77);

    // 1) Customer typed only house + tambon + zip (missing อ./จ.) -> auto-completes full ต./อ./จ.
    const r1 = IHC.thaiAddressDb.enrichAddressString('99/1 บางรักน้อย 11000');
    assert.strictEqual(r1.changed, true);
    assert.ok(r1.enriched.includes('ต.บางรักน้อย') && r1.enriched.includes('อ.เมืองนนทบุรี') && r1.enriched.includes('จ.นนทบุรี') && r1.enriched.includes('11000'), `Got: ${r1.enriched}`);

    // 2) Customer forgot 5-digit zip completely, only typed ต.บางรักน้อย อ.เมืองนนทบุรี -> auto-fills จ.นนทบุรี 11000
    const r2 = IHC.thaiAddressDb.enrichAddressString('99/1 ต.บางรักน้อย อ.เมืองนนทบุรี');
    assert.strictEqual(r2.changed, true);
    assert.ok(r2.enriched.includes('จ.นนทบุรี') && r2.enriched.includes('11000'), `Got: ${r2.enriched}`);

    // 3) Bangkok subdistrict uses แขวง / เขต / กรุงเทพมหานคร
    const r3 = IHC.thaiAddressDb.enrichAddressString('860/361 บางซื่อ 10800');
    assert.ok(r3.enriched.includes('แขวงบางซื่อ') && r3.enriched.includes('เขตบางซื่อ') && r3.enriched.includes('กรุงเทพมหานคร') && r3.enriched.includes('10800'), `Got: ${r3.enriched}`);

    // 4) Non-existent postal code 99999 flagged by validateFormState
    const invalidZipErrs = IHC.zaapiFormDrawer.validateFormState({
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      phone: '0891234567',
      address: '99/1 ต.ทดสอบ จ.ทดสอบ 99999',
      hasVat: false
    });
    assert.ok(invalidZipErrs.some(e => e.label === 'รหัสไปรษณีย์ไม่ถูกต้อง'), `Expected invalid zip error, got ${JSON.stringify(invalidZipErrs)}`);
  });

  // 53. v3.11.0 Kratai chat (pipe divider + blank line + system noise + separate shipping/VAT addresses) & multi-phone support
  await runTest('53. v3.11.0 Separates Kratai shipping (69/1) vs VAT (69/3) across pipe divider and supports multiple phones', () => {
    const { IHC } = createBaseEnv();

    const krataiText = `ชนาพร ไตรโชค
69/1 ม.8 ซ.ดงหัวโขด(สวนเงาะ)
ต.บ้านพระ อ.เมือง
จ.ปราจีนบุรี 25230
T.087-030-7373

เพิ่มที่อยู่ สำหรับลูกค้ารายนี้

เสื้อไซซ์Mค่ะ

ชนาพร ไตรโชค

69/3 หมู่8 ต.บ้านพระ อ.เมืองปราจีนบุรี จ.ปราจีนบุรี
|
1100600466024

zzisekaiusagi@gmail.com`;

    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(krataiText);
    assert.strictEqual(p.firstName, 'ชนาพร');
    assert.strictEqual(p.lastName, 'ไตรโชค');
    assert.strictEqual(p.phone, '0870307373');
    assert.strictEqual(p.shirtSize, 'M');
    assert.ok(p.address.includes('69/1') && p.address.includes('25230'), `Expected shipping 69/1, got "${p.address}"`);
    assert.ok(!p.address.includes('เพิ่มที่อยู่'), `System noise leaked into shipping address: "${p.address}"`);
    assert.strictEqual(p.hasVat, true);
    assert.strictEqual(p.vatType, 'individual');
    assert.strictEqual(p.vatFirstName, 'ชนาพร');
    assert.strictEqual(p.vatLastName, 'ไตรโชค');
    assert.strictEqual(p.vatTaxId, '1100600466024');
    assert.strictEqual(p.vatEmail, 'zzisekaiusagi@gmail.com');
    assert.ok(p.vatAddress.includes('69/3') && p.vatAddress.includes('25230'), `Expected VAT 69/3 + auto zip 25230, got "${p.vatAddress}"`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);

    // Multi-phone support in shipping & VAT
    const multiState = {
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      phone: '089-968-0429, 081-234-5678',
      address: '99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000',
      hasVat: true,
      vatType: 'juristic',
      vatCompanyName: 'บริษัท ทดสอบ จำกัด',
      vatBranch: 'สำนักงานใหญ่',
      vatTaxId: '0105537091207',
      vatPhone: '02-295-3319 / 02-295-3359',
      vatEmail: 'test@example.com',
      vatAddress: '99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000'
    };
    const multiErrs = IHC.zaapiFormDrawer.validateFormState(multiState);
    assert.strictEqual(multiErrs.length, 0, `Expected 0 errors for multi-phone, got ${JSON.stringify(multiErrs)}`);
    const formatted = IHC.zaapiFormDrawer.formatShippingVatText(multiState);
    assert.ok(formatted.includes('0899680429, 0812345678'), `Expected formatted multi shipping phones in:\n${formatted}`);
    assert.ok(formatted.includes('เบอร์โทร: 022953319, 022953359'), `Expected formatted multi VAT phones in:\n${formatted}`);
  });

  // 54. v3.12.0 Real-world Zaapi customer parser fixes: Poramed Noodang, Jiramethk, Beer, Pongharin Harinasut
  await runTest('54. v3.12.0 Fixes Poramed (ครับ + <a> map), Jiramethk (ร้าน...), Beer (- bullet + เขต/แขวง + ไซต์), Pongharin (56000 ครับ)', () => {
    const { IHC } = createBaseEnv();

    // Case 1: Poramed Noodang (standalone polite filler "ครับ" before phone + Google Map URL)
    const poramedText = `ปรเมศวร์ หนูแดง
คอนโด Origin Plug & Play Nonthaburi Station ห้อง 626/311 (1501) ชั้น 15
34 ถนน รัตนาธิเบศร์ บางกระสอ อำเภอเมืองนนทบุรี นนทบุรี 11000
ครับ
เบอร์ 0630802074

https://maps.app.goo.gl/ByNUxTgDecYMsjyj9?g_st=ifm`;
    const pPoramed = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(poramedText);
    assert.strictEqual(pPoramed.firstName, 'ปรเมศวร์');
    assert.strictEqual(pPoramed.lastName, 'หนูแดง');
    assert.strictEqual(pPoramed.phone, '0630802074');
    assert.ok(pPoramed.address.includes('คอนโด Origin'), `Expected condo in address, got "${pPoramed.address}"`);
    assert.ok(pPoramed.address.includes('626/311'), `Expected room 626/311 in address, got "${pPoramed.address}"`);
    assert.ok(pPoramed.address.includes('34 ถนน รัตนาธิเบศร์'), `Expected street in address, got "${pPoramed.address}"`);
    assert.ok(pPoramed.address.includes('11000'), `Expected zip 11000 in address, got "${pPoramed.address}"`);
    assert.ok(!pPoramed.address.includes('ครับ'), `Filler word leaked into address: "${pPoramed.address}"`);
    assert.strictEqual(pPoramed.mapUrl, 'https://maps.app.goo.gl/ByNUxTgDecYMsjyj9?g_st=ifm');
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(pPoramed).length, 0);

    // Case 1B: scanCenterChatNodes / collectRecentCustomerBubbles picks up Google Map rendered inside <a> tag
    const poramedBubbleEl = {
      tagName: 'DIV',
      innerText: `ปรเมศวร์ หนูแดง\nคอนโด Origin Plug & Play Nonthaburi Station ห้อง 626/311 (1501) ชั้น 15\n34 ถนน รัตนาธิเบศร์ บางกระสอ อำเภอเมืองนนทบุรี นนทบุรี 11000\nครับ\nเบอร์ 0630802074`,
      getAttribute: () => '',
      closest: () => null,
      contains: (other) => other === poramedBubbleEl,
      getBoundingClientRect: () => ({ left: 420, top: 200, width: 340, height: 110, right: 760, bottom: 310 })
    };
    const poramedMapAnchorEl = {
      tagName: 'A',
      innerText: 'maps.app.goo.gl',
      href: 'https://maps.app.goo.gl/ByNUxTgDecYMsjyj9?g_st=ifm',
      getAttribute: (k) => (k === 'href' ? 'https://maps.app.goo.gl/ByNUxTgDecYMsjyj9?g_st=ifm' : ''),
      closest: () => null,
      contains: (other) => other === poramedMapAnchorEl,
      getBoundingClientRect: () => ({ left: 420, top: 340, width: 120, height: 18, right: 540, bottom: 358 })
    };
    const envMap = createBaseEnv({
      querySelectorAll: (sel) => (sel === 'a' ? [poramedMapAnchorEl] : (sel === 'div, p, span' ? [poramedBubbleEl] : []))
    });
    const pulledPoramed = envMap.IHC.zaapi.collectRecentCustomerBubbles(6);
    assert.ok(pulledPoramed.includes('https://maps.app.goo.gl/ByNUxTgDecYMsjyj9?g_st=ifm'), `Expected <a> map URL in pulled text:\n${pulledPoramed}`);

    // Case 2: Jiramethk (shop/place name "ร้านเบบี้เลิฟคลับ" between person name and house number)
    const jiramethkText = `จิระเมศร์ กำเนิด
ร้านเบบี้เลิฟคลับ
29/1 หมู่ 15
ต.ทุ่งทราย
อ.ทรายทองวัฒนา
จ.กำแพงเพชร
62190
โทร. 088-1475491`;
    const pJira = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(jiramethkText);
    assert.strictEqual(pJira.firstName, 'จิระเมศร์');
    assert.strictEqual(pJira.lastName, 'กำเนิด');
    assert.strictEqual(pJira.phone, '0881475491');
    assert.ok(pJira.address.includes('ร้านเบบี้เลิฟคลับ'), `Expected shop name in address, got "${pJira.address}"`);
    assert.ok(pJira.address.includes('29/1 หมู่ 15'), `Expected house/moo in address, got "${pJira.address}"`);
    assert.ok(pJira.address.includes('62190'), `Expected zip 62190 in address, got "${pJira.address}"`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(pJira).length, 0);

    // Case 3: Beer (leading "- " bullets + เขต before แขวง without กรุงเทพ + shirt typo เสื้อไซต์ L ค่ะ)
    const beerText = `- ชื่อ-นามสกุล: เบียร์ วราภรณ์ อินธิแสง
- ที่อยู่จัดส่ง: หมู่บ้านแฮปปี้แลนด์วิลล์ ลาซาล 32 บ้านเลขที่ 111/226 ซ.3 เขตบางนา แขวงบางนาเหนือ 10260
- เบอร์โทรติดต่อ: 085-5649356

เสื้อไซต์ L ค่ะ`;
    const pBeer = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(beerText);
    assert.strictEqual(pBeer.firstName, 'เบียร์');
    assert.strictEqual(pBeer.lastName, 'วราภรณ์ อินธิแสง');
    assert.strictEqual(pBeer.phone, '0855649356');
    assert.strictEqual(pBeer.shirtSize, 'L');
    assert.ok(!pBeer.address.includes('- ที่อยู่จัดส่ง:'), `Bullet/label leaked into address: "${pBeer.address}"`);
    assert.ok(!pBeer.address.includes('จ.แขวงบางนาเหนือ'), `Broken province in address: "${pBeer.address}"`);
    assert.ok(pBeer.address.includes('111/226'), `Expected 111/226 in address, got "${pBeer.address}"`);
    assert.ok(pBeer.address.includes('บางนาเหนือ'), `Expected บางนาเหนือ in address, got "${pBeer.address}"`);
    assert.ok(pBeer.address.includes('บางนา'), `Expected บางนา in address, got "${pBeer.address}"`);
    assert.ok(pBeer.address.includes('กรุงเทพมหานคร'), `Expected กรุงเทพมหานคร in address, got "${pBeer.address}"`);
    assert.ok(pBeer.address.includes('10260'), `Expected 10260 in address, got "${pBeer.address}"`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(pBeer).length, 0);

    // Case 4: Pongharin Harinasut (standalone 5-digit zip "56000 ครับ" in follow-up bubble after phone)
    const pongharinText = `พงษ์หะริณ หะริณสุต
14/22 ถ.รอบเวียงประตูกอง ต.เวียง อ.เมือง จ.พะเยา
0918017941

เสื้อ 2XL

56000 ครับ`;
    const pPong = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(pongharinText);
    assert.strictEqual(pPong.firstName, 'พงษ์หะริณ');
    assert.strictEqual(pPong.lastName, 'หะริณสุต');
    assert.strictEqual(pPong.phone, '0918017941');
    assert.strictEqual(pPong.shirtSize, '2XL');
    assert.ok(pPong.address.includes('14/22'), `Expected 14/22 in address, got "${pPong.address}"`);
    assert.ok(pPong.address.includes('รอบเวียงประตูกอง'), `Expected street in address, got "${pPong.address}"`);
    assert.ok(pPong.address.includes('เวียง'), `Expected tambon เวียง in address, got "${pPong.address}"`);
    assert.ok(pPong.address.includes('พะเยา'), `Expected province พะเยา in address, got "${pPong.address}"`);
    assert.ok(pPong.address.includes('56000'), `Expected zip 56000 in address, got "${pPong.address}"`);
    assert.ok(!pPong.address.includes('ครับ'), `Polite word leaked into address: "${pPong.address}"`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(pPong).length, 0);
  });

  // 55. v3.13.0 Parenthesized nickname after phone "(โจ้)", customer confirmation text & separate VAT address detection
  await runTest('55. v3.13.0 Ignores parenthesized nickname after phone, builds customer confirm text & detects separate VAT address', () => {
    const { IHC } = createBaseEnv();

    // 1) Phone with parenthesized nickname "(โจ้)" must pick real name "สุมาดอน มุหมื่น" above address
    const nickText = `สุมาดอน มุหมื่น
239/1 ม.13 ต.ท่าช้าง อ.บางกล่ำ จ.สงขลา 90110
094-6476235 (โจ้)`;
    const pNick = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(nickText);
    assert.strictEqual(pNick.firstName, 'สุมาดอน');
    assert.strictEqual(pNick.lastName, 'มุหมื่น');
    assert.strictEqual(pNick.phone, '0946476235');
    assert.ok(pNick.address.includes('239/1') && pNick.address.includes('90110'));
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(pNick).length, 0);

    // 2) Customer confirm text includes polite header + key fields
    const confirmTxt = IHC.zaapiFormDrawer.buildCustomerConfirmText(pNick);
    assert.ok(confirmTxt.includes('สุมาดอน มุหมื่น') && confirmTxt.includes('0946476235') && confirmTxt.includes('ตรวจสอบความถูกต้อง'));

    // 3) isVatAddressDifferent detects 69/1 vs 69/3 as different and identical addresses as same
    assert.strictEqual(IHC.zaapiFormDrawer.isVatAddressDifferent({
      hasVat: true,
      address: '69/1 ม.8 ต.บ้านพระ อ.เมือง จ.ปราจีนบุรี 25230',
      vatAddress: '69/3 ม.8 ต.บ้านพระ อ.เมือง จ.ปราจีนบุรี 25230'
    }), true);
    assert.strictEqual(IHC.zaapiFormDrawer.isVatAddressDifferent({
      hasVat: true,
      address: '99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000',
      vatAddress: '99/1 ตำบลบางรักน้อย อำเภอเมืองนนทบุรี จังหวัดนนทบุรี 11000'
    }), false);
  });

  // 56. v3.13.2 Auto-includes multiple phones in Shipping & VAT and recognizes glued house number "444หมู่7"
  await runTest('56. v3.13.2 Auto-fills all detected phones in Shipping/VAT and accepts glued house number 444หมู่7', () => {
    const { IHC } = createBaseEnv();

    const text = `นายณัฐวัตร มีตุ้ม
444หมู่7 ตำบล วังก์พง อำเภอ ปราณบุรี จังหวัดประจวบคีรีขันธ์
รหัสไปรษณีย์ 77120 |
เบอร์ 0945643845 , 0945684898
เสื้อ ไซส์ L ครับ`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(text);
    assert.strictEqual(p.firstName, 'นายณัฐวัตร');
    assert.strictEqual(p.lastName, 'มีตุ้ม');
    assert.strictEqual(p.phone, '0945643845, 0945684898');
    assert.strictEqual(p.shirtSize, 'L');
    assert.ok(p.address.includes('444หมู่7') && p.address.includes('77120'), `Got address: ${p.address}`);
    assert.strictEqual(IHC.zaapiFormDrawer.hasHouseNumberInAddress(p.address), true);
    const errs = IHC.zaapiFormDrawer.validateFormState(p);
    assert.strictEqual(errs.length, 0, `Expected 0 errors for 444หมู่7 + 2 phones, got ${JSON.stringify(errs)}`);
  });

  // 57. v3.13.3 Strips empty () and special symbols, and walks across unprefixed tambon/amphoe/province lines (Sekson Oonnom)
  await runTest('57. v3.13.3 Strips empty () & special chars and parses unprefixed multi-line Thai admin places (Sekson)', () => {
    const { IHC } = createBaseEnv();

    // Case 1: Ramnarong — phone in parentheses leaves NO "()" in lastName and strips stray "|"
    const ramText = `รามณรงค์ หมายแถมกลาง (0838355097)
|
เลขที่ 407/9, ถนน ริมทางรถไฟสายแปดริ้ว, ถนนเพชรราม แขวงบางกะปิ, เขตห้วยขวาง ต.บางกะปิ,
อ.ห้วยขวาง จ.กรุงเทพมหานคร 10310`;
    const pRam = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(ramText);
    assert.strictEqual(pRam.firstName, 'รามณรงค์');
    assert.strictEqual(pRam.lastName, 'หมายแถมกลาง');
    assert.ok(!pRam.lastName.includes('(') && !pRam.lastName.includes(')'));
    assert.strictEqual(pRam.phone, '0838355097');
    assert.ok(!pRam.address.includes('|') && pRam.address.includes('407/9') && pRam.address.includes('10310'));

    // Case 2: Sekson Oonnom — unprefixed ในคลองบางปลากด / พระสมุทรเจดีย์ / สมุทรปราการ / 10290 on separate lines
    const seksonText = `เสกสรร อ่อนน้อม
479/234 หมู่ 10 หมู่บ้านทรัพย์สมบูรณ์ สุขเจริญ 2
ในคลองบางปลากด
พระสมุทรเจดีย์
สมุทรปราการ|
10290
0920791649, 0868860611

เสื้อ L`;
    const pSek = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(seksonText);
    assert.strictEqual(pSek.firstName, 'เสกสรร');
    assert.strictEqual(pSek.lastName, 'อ่อนน้อม');
    assert.strictEqual(pSek.phone, '0920791649, 0868860611');
    assert.strictEqual(pSek.shirtSize, 'L');
    assert.ok(pSek.address.includes('479/234') && pSek.address.includes('ในคลองบางปลากด') && pSek.address.includes('10290'), `Got address: ${pSek.address}`);
    assert.ok(!pSek.address.includes('|'));
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(pSek).length, 0);
  });

  // 58. v3.14.0 Instant Thai address search (Spotlight) by partial tambon, partial zip, and multi-token
  await runTest('58. v3.14.0 Instant Thai address search matches partial tambon, partial zip, and multi-word queries', () => {
    const { IHC } = createBaseEnv();
    const byTambon = IHC.thaiAddressDb.searchThaiAddresses('บางรัก', 8);
    assert.ok(byTambon.length >= 2);
    assert.ok(byTambon.some(r => r.tambon === 'บางรักน้อย' && r.postalCode === '11000'));

    const byPartialZip = IHC.thaiAddressDb.searchThaiAddresses('1054', 8);
    assert.ok(byPartialZip.length >= 1);
    assert.ok(byPartialZip.every(r => r.postalCode.startsWith('1054')));

    const byMulti = IHC.thaiAddressDb.searchThaiAddresses('บางพลี สมุทรปราการ', 8);
    assert.ok(byMulti.length >= 1);
    assert.ok(byMulti.every(r => r.province === 'สมุทรปราการ'));
  });

  // 59. v3.15.2 Person name directly above workplace company line ("จุฑาภรณ์ พุทธิกา" -> "บริษัท เบสท์บอนด์...")
  await runTest('59. v3.15.2 Keeps workplace company line in address when person name is directly above it', () => {
    const { IHC } = createBaseEnv();
    const text = `จุฑาภรณ์ พุทธิกา
บริษัท เบสท์บอนด์ แวร์เฮ้าส์ จำกัด
3/2-4 ม.3 ซอยกิ่งแก้ว 20 ถ.กิ่งแก้ว
ต.ราชาเทวะ อ.บางพลี จ.สมุทรปราการ
10540
เบอร์โทรศัพท์:0826345339`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(text);
    assert.strictEqual(p.firstName, 'จุฑาภรณ์');
    assert.strictEqual(p.lastName, 'พุทธิกา');
    assert.strictEqual(p.phone, '0826345339');
    assert.ok(p.address.includes('บริษัท เบสท์บอนด์ แวร์เฮ้าส์ จำกัด') && p.address.includes('3/2-4') && p.address.includes('10540'), `Got address: ${p.address}`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);

    // Case 2: "ส่ง95 โรงเรียนสุเหร่าแสนแสบ" directly under "นางสาวอรรถวรรณ พรหมหงษ์"
    const waText = `นางสาวอรรถวรรณ พรหมหงษ์
ส่ง95 โรงเรียนสุเหร่าแสนแสบ
ถนนประชาร่วมใจ
แขวงทรายกองดินใต้
เขตคลองสามวา 10510
0863754503`;
    const pWa = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(waText);
    assert.strictEqual(pWa.firstName, 'นางสาวอรรถวรรณ');
    assert.strictEqual(pWa.lastName, 'พรหมหงษ์');
    assert.strictEqual(pWa.phone, '0863754503');
    assert.ok(pWa.address.includes('95 โรงเรียนสุเหร่าแสนแสบ') && pWa.address.includes('10510'), `Got WA address: ${pWa.address}`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(pWa).length, 0);
  });

  // 60. v3.15.3 VAT branch parsing & formatting (สาขา 002, สาขา 2, สาขาที่ 00002) for both Juristic & Individual
  await runTest('60. v3.15.3 Supports VAT branch numbers (สาขา 002 / สาขา 2 / สาขาที่ 00002) in Juristic & Individual VAT', () => {
    const { IHC } = createBaseEnv();
    const jurText = `สมชาย ใจดี 0891234567
99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000

ใบกำกับภาษี:
บริษัท ทดสอบ จำกัด สาขาที่ 002
เลขประจำตัวผู้เสียภาษี 0105537091207
99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000
0891234567
acc@test.co.th`;
    const pJur = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(jurText);
    assert.strictEqual(pJur.vatType, 'juristic');
    assert.strictEqual(pJur.vatBranch, 'สาขาที่ 002');
    const outJur = IHC.zaapiFormDrawer.formatShippingVatText(pJur);
    assert.ok(outJur.includes('บริษัท ทดสอบ จำกัด (สาขาที่ 002)'), `Got:\n${outJur}`);

    const indOut = IHC.zaapiFormDrawer.formatShippingVatText({
      firstName: 'สมหญิง',
      lastName: 'รักดี',
      phone: '0891234567',
      address: '99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000',
      hasVat: true,
      vatType: 'individual',
      vatFirstName: 'สมหญิง',
      vatLastName: 'รักดี',
      vatBranch: 'สาขา 2',
      vatTaxId: '1100600466024',
      vatPhone: '0891234567',
      vatEmail: 'test@example.com',
      vatAddress: '99/1 ต.บางรักน้อย อ.เมืองนนทบุรี จ.นนทบุรี 11000'
    });
    assert.ok(indOut.includes('สมหญิง รักดี (สาขา 2)'), `Got:\n${indOut}`);
  });

  // 61. v3.16.0 Conversational VAT header split ("ส่วนบิลใบกำกับภาษี จัดส่งมาที่ออฟฟิศ ให้หน่อยนะคะ") + no price/SB in drawer output
  await runTest('61. v3.16.0 Splits conversational ส่วนบิลใบกำกับภาษี header cleanly (_khonmek_) and omits price/SB from output', () => {
    const { IHC } = createBaseEnv();
    const khonmekText = `เสื้อ: L
ลูกค้า: ธีรภัทร์ ศรีชัยวาน 0934084034
ที่อยู่: บ้านยางโทน หมู่7 บ้านเลขที่41 ต.เทอดไทย อ.ทุ่งเขาหลวง จ.ร้อยเอ็ด 45170

ส่วนบิลใบกำกับภาษี จัดส่งมาที่ออฟฟิศ ให้หน่อยนะคะ
บริษัท โฟลบริค คอร์ปอเรชั่น จำกัด สาขา 001
9/99 หมู่ที่ 8 ตำบลบึงคำพร้อย อำเภอลำลูกกา จังหวัดปทุมธานี 12150
เบอร์ติดต่อ 080-037-6571 กับ 082-660-1572
แผนกจัดซื้อค่ะ`;

    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(khonmekText);
    assert.strictEqual(p.firstName, 'ธีรภัทร์');
    assert.strictEqual(p.lastName, 'ศรีชัยวาน');
    assert.strictEqual(p.phone, '0934084034');
    assert.deepStrictEqual(p.detectedPhones, ['0934084034']);
    assert.deepStrictEqual(p.detectedVatPhones, ['0800376571', '0826601572']);
    assert.strictEqual(p.shirtSize, 'L');
    assert.ok(p.address.includes('45170') && !p.address.includes('12150'), `Expected Roi Et 45170 only, got "${p.address}"`);

    assert.strictEqual(p.hasVat, true);
    assert.strictEqual(p.vatType, 'juristic');
    assert.strictEqual(p.vatCompanyName, 'บริษัท โฟลบริค คอร์ปอเรชั่น จำกัด');
    assert.strictEqual(p.vatBranch, 'สาขา 001');
    assert.strictEqual(p.vatPhone, '0800376571, 0826601572');
    assert.ok(
      p.vatAddress.includes('9/99') && p.vatAddress.includes('ปทุมธานี') && p.vatAddress.includes('12150') && !p.vatAddress.includes('45170'),
      `Expected Pathum Thani 12150 VAT address only, got "${p.vatAddress}"`
    );

    const out = IHC.zaapiFormDrawer.formatShippingVatText(p);
    assert.ok(out.includes('ลูกค้า: ธีรภัทร์ ศรีชัยวาน 0934084034'));
    assert.ok(out.includes('บริษัท โฟลบริค คอร์ปอเรชั่น จำกัด (สาขา 001)'));
    assert.ok(out.includes('เบอร์โทร: 0800376571, 0826601572'));
    assert.ok(!out.includes('ยอดรวมสุทธิ') && !out.includes('มัดจำ') && !out.includes('เลขที่จัดสเปก'));
  });

  // 62. v3.16.1 Optional VAT phone + VAT name on same line as 13-digit Tax ID ("นายภูริภัทร ทับทิมศรี 1609900705575")
  await runTest('62. v3.16.1 Makes VAT phone optional and parses VAT person name on same line as 13-digit Tax ID', () => {
    const { IHC } = createBaseEnv();
    const text = `เสื้อ : 2XL
ข้อมูลติดต่อ ผู้รับ ภูริภัทร
• ที่อยู่จัดส่ง บ้านเลขที่89/54 หมู่1 หมู่บ้านสิริเพลส-หลักหก อ.อำเภอเมือง จ.ปทุมธานี
• รหัสไปรษณีย์ 12000
• เบอร์ติดต่อกลับ 095-935-4514

VAT
นายภูริภัทร ทับทิมศรี 1609900705575
ที่อยู่97/1 หมู่ที่ 3 ต.ศาลเจ้าไก่ต่อ อ.ลาดยาว จ.นครสวรรค์ 60150
อีเมล pooripat12p@gmail.com`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(text);
    assert.strictEqual(p.hasVat, true);
    assert.strictEqual(p.vatType, 'individual');
    assert.strictEqual(p.vatFirstName, 'นายภูริภัทร');
    assert.strictEqual(p.vatLastName, 'ทับทิมศรี');
    assert.strictEqual(p.vatTaxId, '1609900705575');
    assert.strictEqual(p.vatEmail, 'pooripat12p@gmail.com');
    assert.strictEqual(p.vatPhone, '');
    assert.ok(p.vatAddress.includes('97/1') && p.vatAddress.includes('60150'));
    // Validation must NOT fail when vatPhone is empty (optional)
    const errs = IHC.zaapiFormDrawer.validateFormState({ ...p, singleNameMode: true });
    assert.strictEqual(errs.length, 0, `Expected 0 errors with empty vatPhone, got ${JSON.stringify(errs)}`);
  });

  // 63. v3.16.3 Colonless bulleted "- ชื่อ นันทวัฒน์ เต็มศักดิ์สง่า" & parenless "เสื้อแถมได้เลยครับ XL" (B-Nun)
  await runTest('63. v3.16.3 Parses colonless bulleted "- ชื่อ ..." and parenless "เสื้อแถมได้เลยครับ XL" (B-Nun)', () => {
    const { IHC } = createBaseEnv();
    const bnunText = `รบกวนลูกค้าแจ้งข้อมูลจัดส่งได้เลยครับผม
- ชื่อ นันทวัฒน์ เต็มศักดิ์สง่า
- ที่อยู่จัดส่ง 1422-1422/1 เขตคลองเตย แขวงคลองเตย ถนนพระรามที่ 4 กทม. 10110
- เบอร์โทรติดต่อ 0809881278

ซื้อเครื่องประกอบแจ้งไซซ์เสื้อแถมได้เลยครับ XL
----------------------------------------------------------
ขอบคุณที่ใช้บริการ "iHAVECPU" ครับ`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(bnunText);
    assert.strictEqual(p.firstName, 'นันทวัฒน์');
    assert.strictEqual(p.lastName, 'เต็มศักดิ์สง่า');
    assert.strictEqual(p.phone, '0809881278');
    assert.strictEqual(p.shirtSize, 'XL');
    assert.ok(p.address.includes('1422-1422/1') && p.address.includes('10110'), `Got address: ${p.address}`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);
  });

  // 64. v3.16.4 Colon after ตำบล/อำเภอ/จังหวัด ("ตำบล :เทพกระษัตรี / อำเภอ : ถลาง / จังหวัด :ภูเก็ต") + strict address validation for missing amphoe/tambon/province
  await runTest('64. v3.16.4 Parses colon-labeled ตำบล/อำเภอ/จังหวัด cleanly (Chonchanok) and alerts when amphoe/tambon/province is missing', () => {
    const { IHC } = createBaseEnv();
    const chonText = `ชนม์ชนก เมืองชู
เบอร์โทร : 093 583 4696

ที่อยู่ : 188/52 หมู่บ้าน ศุภาลัย เบลล่าถลาง หมู่ 7 ตำบล :เทพกระษัตรี
อำเภอ : ถลาง   จังหวัด :ภูเก็ต
รหัสไปรษณีย์ :83110`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(chonText);
    assert.strictEqual(p.firstName, 'ชนม์ชนก');
    assert.strictEqual(p.lastName, 'เมืองชู');
    assert.strictEqual(p.phone, '0935834696');
    assert.ok(p.address.includes('ต.เทพกระษัตรี'), `Expected ต.เทพกระษัตรี in ${p.address}`);
    assert.ok(p.address.includes('อ.ถลาง'), `Expected อ.ถลาง in ${p.address}`);
    assert.ok(p.address.includes('จ.ภูเก็ต'), `Expected จ.ภูเก็ต in ${p.address}`);
    assert.ok(!/ต\.:|อ\.:|จ\.:/.test(p.address), `Should not have stray colon in ${p.address}`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);

    // Broken address with missing amphoe (exact screenshot bug) MUST trigger alert
    const brokenErrs = IHC.zaapiFormDrawer.validateFormState({
      ...p,
      address: '188/52 หมู่บ้าน ศุภาลัย เบลล่าถลาง หมู่ 7 ต.:เทพกระษัตรี อ.: จ.:ภูเก็ต 83110'
    });
    assert.ok(brokenErrs.some(e => e.reason.includes('อำเภอ')), `Expected missing amphoe error, got ${JSON.stringify(brokenErrs)}`);

    // Missing amphoe completely (even without "อ.:") MUST trigger alert
    const noAmphErrs = IHC.zaapiFormDrawer.validateFormState({
      ...p,
      address: '188/52 หมู่ 7 ต.เทพกระษัตรี จ.ภูเก็ต 83110'
    });
    assert.ok(noAmphErrs.some(e => e.reason.includes('อำเภอ')), `Expected missing amphoe error, got ${JSON.stringify(noAmphErrs)}`);

    // Missing tambon MUST trigger alert
    const noTambonErrs = IHC.zaapiFormDrawer.validateFormState({
      ...p,
      address: '188/52 หมู่ 7 อ.ถลาง จ.ภูเก็ต 83110'
    });
    assert.ok(noTambonErrs.some(e => e.reason.includes('ตำบล')), `Expected missing tambon error, got ${JSON.stringify(noTambonErrs)}`);
  });

  // 65. v3.16.7 Typo shirt label "เอาเสื้อไซ L ครับ" (Nattawoot Phonyiam)
  await runTest('65. v3.16.7 Parses "เอาเสื้อไซ L ครับ" without final ซ์/ส์ (Nattawoot Phonyiam)', () => {
    const { IHC } = createBaseEnv();
    const text = `ณัฐวุฒิ พลเยี่ยม
(แฟรตตำรวจห้องที่ 10 ฝั่งโรงพยาบาล) 309/7 หมู่ 12 ต.โพนสวรรค์ อ.โพนสวรรค์ จ.นครพนม 48190
เบอร์ 0648864951

เอาเสื้อไซ L ครับ`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(text);
    assert.strictEqual(p.firstName, 'ณัฐวุฒิ');
    assert.strictEqual(p.lastName, 'พลเยี่ยม');
    assert.strictEqual(p.phone, '0648864951');
    assert.strictEqual(p.shirtSize, 'L');
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);
  });

  // 66. v3.17.0 Bubble-level Smart Split: VAT bubble sent BEFORE shipping bubble + separate email bubble (yok)
  await runTest('66. v3.17.0 Separates VAT-first bubble (17 ม.8) from shipping bubble (19 ม.8 + เสื้อ L) + email bubble (yok)', () => {
    const { IHC } = createBaseEnv();
    const yokText = `ชมพูนุท คล้ายวรรณ เลขผู้เสียภาษี 1729900215917
17 ม.8 ต.วังยาง อ.ศรีประจันต์ จ.สุพรรณบุรี 72140
โทร.088-6204504 ค่ะ

ส่ง ชมพูนุท คล้ายวรรณ
ที่อยู่ 19 ม.8 ต.วังยาง อ.ศรีประจันต์ จ.สุพรรณบุรี 72140
โทร.088-6204504 ค่ะ
เสื้อ ไซส์ L

อีเมล Chomphoonut2535@gmail.com`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(yokText);
    assert.strictEqual(p.firstName, 'ชมพูนุท');
    assert.strictEqual(p.lastName, 'คล้ายวรรณ');
    assert.strictEqual(p.phone, '0886204504');
    assert.strictEqual(p.shirtSize, 'L');
    assert.ok(p.address.includes('19 ม.8') && !p.address.includes('17 ม.8'), `Expected shipping 19 ม.8, got: ${p.address}`);

    assert.strictEqual(p.hasVat, true);
    assert.strictEqual(p.vatType, 'individual');
    assert.strictEqual(p.vatFirstName, 'ชมพูนุท');
    assert.strictEqual(p.vatLastName, 'คล้ายวรรณ');
    assert.strictEqual(p.vatTaxId, '1729900215917');
    assert.strictEqual(p.vatEmail, 'Chomphoonut2535@gmail.com');
    assert.ok(p.vatAddress.includes('17 ม.8') && !p.vatAddress.includes('19 ม.8'), `Expected VAT 17 ม.8, got: ${p.vatAddress}`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);
  });

  // 67. v3.17.1 Typo phone label "เบอรโทร 0804149545" without การันต์ (Sxñse Zi)
  await runTest('67. v3.17.1 Handles typo phone label "เบอรโทร" without การันต์ so real name above is parsed (Sxñse Zi)', () => {
    const { IHC } = createBaseEnv();
    const text = `ณัฐวัฒน์ จิตรวัฒนะนนท์
บ้านเลขที่ 82/153 ม.7 ซ.กระบอกวิศวะ บ้านเลขที่ 82/153 ฝั่งซ้าย มบ.แฮปปี้โฮม ซ.ตรงข้าม warehouse ปต.4 ตำบลท่าโพธิ์ อำเภอเมือง จังหวัดพิษณุโลก 65000
เบอรโทร 0804149545`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(text);
    assert.strictEqual(p.firstName, 'ณัฐวัฒน์');
    assert.strictEqual(p.lastName, 'จิตรวัฒนะนนท์');
    assert.strictEqual(p.phone, '0804149545');
    assert.ok(p.address.includes('82/153') && p.address.includes('65000'));
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);
  });

  // 68. v3.17.3 Bulleted name without label ("- นายปวริศ ศิริโกมล") & place/room details after postal code (Toon2)
  await runTest('68. v3.17.3 Strips leading bullet on unlabeled name and keeps place/room details after zip (Toon2)', () => {
    const { IHC } = createBaseEnv();
    const toonText = `- นายปวริศ ศิริโกมล
- 94 หมู่ 1 ตำบลด่านช้าง อำเภอด่านช้าง จังหวัดสุพรรณบุรี 72180, โรงพยาบาลด่านช้าง flat เก่าข้างบ่อน้ำ
ห้อง 35/402A
- 084-3244711
- size M ครับ`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(toonText);
    assert.strictEqual(p.firstName, 'นายปวริศ');
    assert.strictEqual(p.lastName, 'ศิริโกมล');
    assert.strictEqual(p.phone, '0843244711');
    assert.strictEqual(p.shirtSize, 'M');
    assert.ok(p.address.includes('94 หมู่ 1'), `Expected 94 หมู่ 1 in ${p.address}`);
    assert.ok(p.address.includes('โรงพยาบาลด่านช้าง'), `Expected โรงพยาบาลด่านช้าง in ${p.address}`);
    assert.ok(p.address.includes('ห้อง 35/402A'), `Expected ห้อง 35/402A in ${p.address}`);
    assert.ok(p.address.includes('72180'), `Expected 72180 in ${p.address}`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);
  });

  // 69. v3.18.0 1-Click Hover Pill actionable filter & external bubble push API
  await runTest('69. v3.18.0 Filters actionable chat bubbles for 1-Click Hover Pill (+ จัดส่ง / + ใบกำกับภาษี)', () => {
    const { IHC } = createBaseEnv();
    assert.strictEqual(typeof IHC.zaapiFormDrawer.applyExternalBubbleText, 'function');
    assert.strictEqual(typeof IHC.zaapiFormDrawer.ensureBubbleHoverPill, 'function');
    assert.strictEqual(IHC.zaapiFormDrawer.isHoverActionableBubbleText('ส่ง ชมพูนุท คล้ายวรรณ\nที่อยู่ 19 ม.8 ต.วังยาง อ.ศรีประจันต์ จ.สุพรรณบุรี 72140\nโทร.088-6204504 ค่ะ'), true);
    assert.strictEqual(IHC.zaapiFormDrawer.isHoverActionableBubbleText('อีเมล Chomphoonut2535@gmail.com'), true);
    assert.strictEqual(IHC.zaapiFormDrawer.isHoverActionableBubbleText('เอาเสื้อไซ L ครับ'), true);
    assert.strictEqual(IHC.zaapiFormDrawer.isHoverActionableBubbleText('รบกวนลูกค้าแจ้งข้อมูลจัดส่งได้เลยครับผม\n- ชื่อ-นามสกุล\n- ที่อยู่จัดส่ง (บ้านเลขที่, หมู่, ตำบล, อำเภอ, จังหวัด, รหัสไปรษณีย์)'), false);
    assert.strictEqual(IHC.zaapiFormDrawer.isHoverActionableBubbleText('เพิ่มที่อยู่ สำหรับลูกค้ารายนี้'), false);
    assert.strictEqual(IHC.zaapiFormDrawer.isHoverActionableBubbleText('โอเคครับ ขอบคุณครับ'), false);
  });

  // 70. v3.18.2 1-Click Hover Pill "คัดลอกสรุป" formats bubble directly to clean summary without opening drawer
  await runTest('70. v3.18.2 buildBubbleSummaryResult formats raw bubble into clean summary text cleanly', () => {
    const { IHC } = createBaseEnv();
    const rawBubble = `รบกวนลูกค้าแจ้งข้อมูลจัดส่งได้เลยครับผม

ชื่อ - สกุล : ธนาภรณ์ แซ่ตั้ง
เบอร์โทรติดต่อ : 0998199967
ที่อยู่จัดส่ง : หอพัก domeplace เลขที่ 98/16 ห้องเลขที่ 401 หมู่18 ถนนเชียงราก ตำบลคลองหนึ่ง อำเภอคลองหลวง จังหวัดปทุมธานี 12120

ซื้อเครื่องประกอบแจ้งไซซ์ เสื้อแถมได้เลยครับ: xl`;
    const res = IHC.zaapiFormDrawer.buildBubbleSummaryResult(rawBubble);
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.errors.length, 0, `Expected 0 errors, got ${JSON.stringify(res.errors)}`);
    assert.strictEqual(
      res.text,
      'เสื้อ: XL\nลูกค้า: ธนาภรณ์ แซ่ตั้ง 0998199967\nที่อยู่: หอพัก domeplace เลขที่ 98/16 ห้องเลขที่ 401 หมู่18 ถนนเชียงราก ต.คลองหนึ่ง อ.คลองหลวง จ.ปทุมธานี 12120'
    );
  });

  // 71. v3.19.0 Branch Pickup Mode (22 iTec branches, auto-match aliases, validation & Type B output)
  await runTest('71. v3.19.0 Branch pickup mode matches 22 iTec branches, skips postal check, and formats แบบ B output', () => {
    const { IHC } = createBaseEnv();
    assert.strictEqual(IHC.zaapiFormDrawer.IHAVECPU_BRANCHES.length, 22);
    assert.strictEqual(IHC.zaapiFormDrawer.matchBranchFromText('รับที่สาขา พระราม 2'), 'พระราม2');
    assert.strictEqual(IHC.zaapiFormDrawer.matchBranchFromText('รับหน้าร้านนครราชสีมา'), 'โคราช');
    assert.strictEqual(IHC.zaapiFormDrawer.matchBranchFromText('รับเองที่เดอะโฟร์ท'), 'the fourth');
    assert.strictEqual(IHC.zaapiFormDrawer.matchBranchFromText('รับสินค้าสาขาอุดรธานี'), 'อุดร');

    // Missing branch in pickup mode must warn
    const missingBr = IHC.zaapiFormDrawer.validateFormState({
      deliveryMode: 'pickup',
      pickupBranch: '',
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      phone: '0812345678',
      address: '',
      hasVat: false
    });
    assert.ok(missingBr.some(e => e.field === 'pickupBranch'), `Expected pickupBranch error, got ${JSON.stringify(missingBr)}`);

    // Complete pickup state -> 0 errors (no postal code needed) & Type B output
    const okPickup = {
      deliveryMode: 'pickup',
      pickupBranch: 'รังสิต',
      pickupNote: 'รับ 28/12/69',
      shirtSize: 'L',
      firstName: 'สมชาย',
      lastName: 'ใจดี',
      phone: '0812345678',
      address: '',
      hasVat: false
    };
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(okPickup).length, 0);
    const out = IHC.zaapiFormDrawer.formatShippingVatText(okPickup);
    assert.strictEqual(out, 'เสื้อ: L\nลูกค้า: สมชาย ใจดี 0812345678\nรับสินค้าหน้าร้าน: สาขารังสิต (รับ 28/12/69)');
  });

  // 72. v3.19.1 Parenthesized "- ผู้รับ ( ธีรนันท์ ผัดเขียว )", "- รับเองสาขา เชียงใหม่", & pickup date bubble (Thiranan Padkhiao)
  await runTest('72. v3.19.1 Parses "- ผู้รับ ( ... )", "- รับเองสาขา เชียงใหม่", and pickup date bubble (Thiranan)', () => {
    const { IHC } = createBaseEnv();
    const text = `เสื้อ 2XL
- ผู้รับ ( ธีรนันท์ ผัดเขียว )
- 0956765796
- รับเองสาขา เชียงใหม่

รับวันจันทร์ ที่ 28 ธันวาคม ครับ`;
    const p = IHC.zaapiFormDrawer.parseRawCustomerTextToForm(text);
    assert.strictEqual(p.shirtSize, '2XL');
    assert.strictEqual(p.firstName, 'ธีรนันท์');
    assert.strictEqual(p.lastName, 'ผัดเขียว');
    assert.strictEqual(p.phone, '0956765796');
    assert.strictEqual(p.deliveryMode, 'pickup');
    assert.strictEqual(p.pickupBranch, 'เชียงใหม่');
    assert.ok(p.pickupNote.includes('28 ธันวาคม'), `Expected pickup date in ${p.pickupNote}`);
    assert.strictEqual(IHC.zaapiFormDrawer.validateFormState(p).length, 0);
    const out = IHC.zaapiFormDrawer.formatShippingVatText(p);
    assert.ok(out.includes('รับสินค้าหน้าร้าน: สาขาเชียงใหม่'), `Got output:\n${out}`);
  });

  // 73. v3.20.0 Admeta VAT extraction (Zaapi + Clipboard), branch normalization, phone/name fallback & tax ID checksum
  await runTest('73. v3.20.0 Admeta VAT extraction, branchCode normalization, fallback phone/name & Tax ID checksum', () => {
    const { IHC } = createBaseEnv({
      hostname: 'admeta.me',
      href: 'https://admeta.me/admin/spec-builder-v2'
    });
    const admetaCode = fs.readFileSync(path.join(ROOT, 'targets', 'admeta.js'), 'utf8');
    eval(admetaCode);

    // 1) Zaapi extractCustomerInfoForAdmeta includes VAT + formattedText carries ใบกำกับภาษี:
    const fullMsg = `ลูกค้า: สมชาย ใจดี 0812345678
ที่อยู่: 99/1 หมู่ 2 ต.บางพลีใหญ่ อ.บางพลี จ.สมุทรปราการ 10540
ใบกำกับภาษี:
บริษัท ธนานนท์เอสเตท จำกัด (สาขาที่ 2)
เลขประจำตัวผู้เสียภาษี: 0115550007125
ที่อยู่: 371/6-7 หมู่ 8 ถนน พุทธรักษา ต.ท้ายบ้านใหม่ อ.เมืองสมุทรปราการ จ.สมุทรปราการ 10280
อีเมล: acc@thananon.co.th`;

    const zaapiInfo = IHC.zaapi.extractCustomerInfoForAdmeta(fullMsg);
    assert.ok(zaapiInfo && zaapiInfo.vat && zaapiInfo.vat.hasVat, 'Should extract vat object for Admeta');
    assert.strictEqual(zaapiInfo.vat.isJuristic, true);
    assert.strictEqual(zaapiInfo.vat.taxId, '0115550007125');
    assert.strictEqual(zaapiInfo.vat.branchCode, '00002');
    assert.strictEqual(zaapiInfo.vat.phone, '0812345678', 'Should fall back to customer shipping phone');
    assert.strictEqual(zaapiInfo.vat.email, 'acc@thananon.co.th');
    assert.ok(zaapiInfo.formattedText.includes('ใบกำกับภาษี:'), 'formattedText should include VAT block');

    // 2) Admeta parseCustomerClipboardText parses both customer + VAT cleanly
    const clipParsed = IHC.admeta.parseCustomerClipboardText(zaapiInfo.formattedText);
    assert.strictEqual(clipParsed.name, 'สมชาย ใจดี');
    assert.strictEqual(clipParsed.phone, '0812345678');
    assert.ok(clipParsed.vat && clipParsed.vat.hasVat);
    assert.strictEqual(clipParsed.vat.isJuristic, true);
    assert.strictEqual(clipParsed.vat.taxId, '0115550007125');
    assert.strictEqual(clipParsed.vat.branchCode, '00002');
    assert.strictEqual(clipParsed.vat.email, 'acc@thananon.co.th');
    assert.strictEqual(clipParsed.vat.postalCode, '10280');

    // 3) Individual VAT with only 13-digit Tax ID + email falls back to customer name & phone
    const minimalVatMsg = `ลูกค้า: กิตติพงษ์ รักดี 0891112222
ที่อยู่: 12/3 ต.สุเทพ อ.เมืองเชียงใหม่ จ.เชียงใหม่ 50200
ใบกำกับภาษี:
บุคคลธรรมดา
เลขผู้เสียภาษี: 3309901800007
อีเมล: kitti@example.com`;
    const minParsed = IHC.admeta.parseCustomerClipboardText(minimalVatMsg);
    assert.ok(minParsed.vat && minParsed.vat.hasVat);
    assert.strictEqual(minParsed.vat.isJuristic, false);
    assert.strictEqual(minParsed.vat.taxId, '3309901800007');
    assert.strictEqual(minParsed.vat.name, 'กิตติพงษ์ รักดี');
    assert.strictEqual(minParsed.vat.phone, '0891112222');
    assert.strictEqual(minParsed.vat.email, 'kitti@example.com');

    // 4) Helpers: normalizeVatBranchCode & isValidThaiTaxId13
    assert.strictEqual(IHC.admeta.normalizeVatBranchCode('สำนักงานใหญ่'), '00000');
    assert.strictEqual(IHC.admeta.normalizeVatBranchCode('สาขา 3'), '00003');
    assert.strictEqual(IHC.admeta.isValidThaiTaxId13('0115550007125'), true);
    assert.strictEqual(IHC.admeta.isValidThaiTaxId13('0115550007129'), false);
    assert.strictEqual(IHC.admeta.isValidThaiTaxId13('12345'), false);
  });

  // 74. v3.21.0 Admeta Split Button renders popover with 6 actions & copyCustomerInfoForAdmeta forwards mode
  await runTest('74. v3.21.0 Admeta Split Button renders 6-action menu and forwards mode cleanly', async () => {
    const { IHC } = createBaseEnv();
    const sentMessages = [];
    global.chrome.runtime = global.chrome.runtime || {};
    global.chrome.runtime.sendMessage = (msg, cb) => {
      sentMessages.push(msg);
      if (typeof cb === 'function') cb({ ok: true, vatFilled: msg.mode === 'vat_only', vatRdFound: false });
    };

    const clickedActions = [];
    const bar = IHC.uiBar.renderOrderBar({
      containerId: 'chat-order-helper-box',
      parsedOrders: [],
      customerEntry: { info: { name: 'สมชาย', phone: '0812345678', formattedText: 'ลูกค้า: สมชาย 0812345678' } },
      onCopyCustomer: async () => clickedActions.push('default'),
      onAdmetaAction: async (act) => clickedActions.push(act)
    });

    const html = bar.children[1].innerHTML;
    assert.ok(html.includes('btn-admeta-menu-toggle'), 'Split button caret should render');
    assert.ok(html.includes('admeta-actions-dropdown'), 'Admeta actions popover menu should render');
    for (const act of ['all', 'customer_only', 'vat_only', 'pick_chat', 'pickup', 'open_admeta']) {
      assert.ok(html.includes(`data-action="${act}"`), `Menu should contain action ${act}`);
    }

    // Verify copyCustomerInfoForAdmeta passes mode & rejects vat_only without VAT
    const noVatRes = await IHC.uiBar.copyCustomerInfoForAdmeta({ name: 'สมชาย', formattedText: 'ลูกค้า: สมชาย' }, { mode: 'vat_only' });
    assert.strictEqual(noVatRes, false);

    const vatRes = await IHC.uiBar.copyCustomerInfoForAdmeta({
      name: 'สมชาย',
      formattedText: 'ลูกค้า: สมชาย',
      vat: { hasVat: true, taxId: '0115550007125', name: 'บริษัท ทดสอบ จำกัด' }
    }, { mode: 'vat_only' });
    assert.strictEqual(vatRes, true);
    assert.strictEqual(sentMessages[sentMessages.length - 1].mode, 'vat_only');

    const pickupRes = await IHC.uiBar.copyCustomerInfoForAdmeta({
      name: 'สมชาย',
      formattedText: 'ลูกค้า: สมชาย'
    }, { mode: 'pickup' });
    assert.strictEqual(pickupRes, true);
    assert.strictEqual(sentMessages[sentMessages.length - 1].mode, 'pickup');
  });

  // 75. v3.22.0 Unified Form Drawer <-> Admeta payload pipeline & form draft indicator
  await runTest('75. v3.22.0 Unified Form Drawer <-> Admeta payload pipeline, pickup mode, and draft badge', () => {
    const { IHC } = createBaseEnv();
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
    assert.ok(payload, 'Should build Admeta payload from Form Drawer state');
    assert.strictEqual(payload.source, 'form');
    assert.strictEqual(payload.name, 'สมศักดิ์ รุ่งเรือง');
    assert.strictEqual(payload.phone, '0891234567');
    assert.strictEqual(payload.postalCode, '10540');
    assert.strictEqual(payload.shirtSize, 'XL');
    assert.strictEqual(payload.deliveryMode, 'shipping');
    assert.ok(payload.vat && payload.vat.hasVat);
    assert.strictEqual(payload.vat.branchCode, '00001');
    assert.strictEqual(payload.vat.phone, '0891234567', 'VAT phone should fall back to shipping phone');
    assert.strictEqual(payload.vat.email, 'vat@rungruang.co.th');

    // Pickup state sets deliveryMode = 'pickup' and clears shipping address
    const pickupPayload = IHC.zaapiFormDrawer.buildAdmetaPayloadFromFormState({
      ...formState,
      deliveryMode: 'pickup',
      pickupBranch: 'รังสิต',
      hasVat: false
    }, 'form');
    assert.strictEqual(pickupPayload.deliveryMode, 'pickup');
    assert.strictEqual(pickupPayload.address, '');
    assert.strictEqual(pickupPayload.postalCode, '');

    // UI bar shows form draft badge & open_form menu action when hasFormDraft=true
    const bar = IHC.uiBar.renderOrderBar({
      containerId: 'chat-order-helper-box',
      parsedOrders: [],
      hasFormDraft: true,
      onCopyCustomer: async () => {},
      onAdmetaAction: async () => {}
    });
    const html = bar.children[1].innerHTML;
    assert.ok(html.includes('ใช้ข้อมูลจากฟอร์ม ✓'), 'Popover header should show form draft active status');
    assert.ok(html.includes('data-action="open_form"'), 'Popover should include open_form action');
  });

  // 76. v3.23.2 Multi-order keeps scrolled-above-header bubbles & highlights block parent instead of inline span
  await runTest('76. v3.23.2 Multi-order detects scrolled order bubbles above header & highlights block container', () => {
    const { IHC } = createBaseEnv();
    const orderTextA = `DEC26-D4-028 INTEL I5-12400F / RX 9050
฿27,990
ยอดรวมสุทธิ: ฿34,580
มัดจำ: ฿9,500
ยอดคงเหลือ: ฿25,080
เสื้อ: L
ลูกค้า: ธีรภัทร์ ศรีชัยวาน 0934084034
ที่อยู่: บ้านยางโทน หมู่7 บ้านเลขที่41 ต.เทอดไทย อ.ทุ่งเขาหลวง จ.ร้อยเอ็ด 45170`;

    const orderTextB = `DEC26-D4-028 INTEL I5-12400F / RX 9050
฿27,990
ยอดรวมสุทธิ: ฿34,580
มัดจำ: ฿9,500
ยอดคงเหลือ: ฿25,080
เสื้อ: L
ลูกค้า: ธีรภัทร์ ศรีชัยวาน 0934084034
ที่อยู่: บ้านยางโทน หมู่7 บ้านเลขที่41 ต.เทอดไทย อ.ทุ่งเขาหลวง จ.ร้อยเอ็ด 45170`;

    const headerTag = {
      tagName: 'DIV',
      innerText: 'iHAVECPU',
      style: {},
      getBoundingClientRect: () => ({ left: 420, top: 38, right: 500, bottom: 58, width: 80, height: 20 }),
      contains: (o) => o === headerTag
    };
    const bubbleTop = {
      tagName: 'DIV',
      innerText: orderTextA,
      style: {},
      // เลื่อนขึ้นเลยหัวแชทด้านบนบางส่วน (top = -40 < pane.top = 58, bottom = 260)
      getBoundingClientRect: () => ({ left: 420, top: -40, right: 860, bottom: 260, width: 440, height: 300 }),
      contains: (o) => o === bubbleTop
    };
    const bubbleBottomDiv = {
      tagName: 'DIV',
      innerText: orderTextB,
      style: {},
      getBoundingClientRect: () => ({ left: 420, top: 300, right: 860, bottom: 620, width: 440, height: 320 }),
      contains: (o) => o === bubbleBottomDiv || o === bubbleBottomSpan
    };
    const bubbleBottomSpan = {
      tagName: 'SPAN',
      innerText: orderTextB,
      parentElement: bubbleBottomDiv,
      style: {},
      getBoundingClientRect: () => ({ left: 420, top: 300, right: 860, bottom: 620, width: 440, height: 320 }),
      contains: (o) => o === bubbleBottomSpan
    };

    global.document.querySelectorAll = (sel) => {
      if (sel.includes('div')) return [headerTag, bubbleTop, bubbleBottomDiv, bubbleBottomSpan];
      return [];
    };

    const entries = IHC.zaapi.findAllOrderBubbleEntries();
    assert.strictEqual(entries.length, 2, `Expected 2 order bubbles even when top bubble is scrolled above header, got ${entries.length}`);

    // Inline SPAN highlight should promote to parent block DIV
    IHC.zaapi.highlightBubbleElement(bubbleBottomSpan);
    assert.strictEqual(bubbleBottomDiv.style.outline, '3px solid #00897b', 'Should outline block parent DIV, not inline SPAN');
    assert.strictEqual(bubbleBottomSpan.style.outline || '', '', 'Inline SPAN itself should not receive squiggly outline');
    IHC.zaapi.clearHighlightedBubble();
    assert.strictEqual(bubbleBottomDiv.style.outline, '');
  });

  // 77. v3.23.3 Strip decorative emoji (e.g. 🚨) from addon/upgrade names so Admeta + Zaapi merge never duplicates x2 into x4
  await runTest('77. v3.23.3 Strips decorative emoji (🚨) from addon product name and deduplicates Admeta + Zaapi merge (x2 stays 1 row, not 2 rows / x4)', () => {
    const { IHC } = createBaseEnv();
    const chatText = [
      'DEC26-RDTP-001 AMD RYZEN 5 5500GT 3.6GHz 6C/12T / A520 / ONBOARD / 8GB DDR4 3200MHz / M.2 500GB / 550W (80+ BRONZE) / 21.5" 100Hz',
      '฿16,490',
      '',
      'รายการปรับแต่ง:',
      'ทดแทน RAM → COLORFUL BATTLE-AX 8GB (8×1) DDR4 3200MHz (WHITE) (BA08G3200D4ZP22W) (LT)',
      'ทดแทน Mainboard → (AM4) MSI PRO A520M-S (3Y)',
      '',
      'อุปกรณ์เสริม (ซื้อเพิ่ม):',
      '+1,820.- MONITOR (จอมอนิเตอร์) DAHUA LM22-A211Y - 21.5 IPS FHD 120Hz (3Y)',
      '+31,980.- NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y) 🚨 [x2 ชิ้น] (฿15,990/ชิ้น)',
      '',
      'ยอดรวมสุทธิ: ฿50,290',
      '',
      'เสื้อ XL',
      'นุสรา ศิริ 0876966964',
      'เลขที่จัดสเปก: SB-2612-12705'
    ].join('\n');

    const parsed = IHC.zaapi.extractChatOrderData(chatText);
    assert.strictEqual(parsed.addonItems.length, 2, `Expected 2 addonItems from Zaapi, got ${parsed.addonItems.length}`);
    const nbZaapi = parsed.addonItems.find(a => a.productName.includes('ACER ASPIRE LITE 14'));
    assert.ok(nbZaapi, 'Notebook addon should be parsed');
    assert.strictEqual(nbZaapi.productName, 'NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y)');
    assert.strictEqual(nbZaapi.quantity, 2);
    assert.strictEqual(nbZaapi.unitPrice, 15990);

    // Merge with Admeta result (no emoji in Admeta DOM) -> must NOT duplicate Notebook
    const merged = IHC.uiBar.applyAdmetaResultToOrder(parsed, {
      ok: true,
      sbCode: 'SB-2612-12705',
      specMode: 'preset',
      presetCode: 'DEC26-RDTP-001',
      upgrades: [
        { category: 'MEMORY', name: 'COLORFUL BATTLE-AX 8GB (8x1) DDR4 3200MHz (WHITE) (BA08G3200D4ZP22W) (LT)', quantity: 1, priceDelta: 0, isReplace: true, isAdditional: false },
        { category: 'MAINBOARD', name: '(AM4) MSI PRO A520M-S (3Y)', quantity: 1, priceDelta: 0, isReplace: true, isAdditional: false },
        { category: 'MONITOR', name: 'MONITOR (จอมอนิเตอร์) DAHUA LM22-A211Y - 21.5 IPS FHD 120Hz (3Y)', quantity: 1, priceDelta: 1820, unitPrice: 1820, isAdditional: true },
        { category: 'ACCESSORY', name: 'NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y)', quantity: 2, priceDelta: 31980, unitPrice: 15990, isAdditional: true }
      ],
      totalDelta: 33800
    });

    const nbMerged = merged.addonItems.filter(a => a.productName.includes('ACER ASPIRE LITE 14'));
    assert.strictEqual(nbMerged.length, 1, `Expected 1 Notebook addon after Admeta merge, got ${nbMerged.length}`);
    assert.strictEqual(nbMerged[0].quantity, 2);
    assert.strictEqual(merged.addonItems.length, 2, `Expected 2 total addonItems (Monitor + Notebook), got ${merged.addonItems.length}`);
  });

  // 78. v3.23.3 Post-fill Order Audit detects duplicate rows, excess/missing qty, empty rows, and comset price mismatch with zero false positives
  await runTest('78. v3.23.3 Post-fill Order Audit catches duplicate rows, excess/missing items, and comset price mismatch (zero false positives on clean order)', () => {
    const makeAdditionalRow = (idx, name, price, qty, top) => {
      const prodInput = {
        tagName: 'INPUT',
        type: 'text',
        value: name,
        style: {},
        children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 260, top, right: 860, bottom: top + 36, width: 600, height: 36 })
      };
      const priceInput = {
        tagName: 'INPUT',
        type: 'text',
        value: String(price),
        style: {},
        children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 880, top, right: 980, bottom: top + 36, width: 100, height: 36 })
      };
      const qtyInput = {
        tagName: 'INPUT',
        type: 'text',
        value: String(qty),
        style: {},
        children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 1000, top, right: 1050, bottom: top + 36, width: 50, height: 36 })
      };
      const lbl = {
        tagName: 'LABEL',
        innerText: `สินค้าเพิ่มเติม ${idx}`,
        children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 260, top: top - 22, right: 380, bottom: top - 4, width: 120, height: 18 })
      };
      const rowEl = {
        tagName: 'DIV',
        children: [lbl, prodInput, priceInput, qtyInput],
        querySelectorAll: (sel) => {
          if (sel.includes('input')) return [prodInput, priceInput, qtyInput];
          if (sel.includes('label')) return [lbl];
          return [];
        },
        getBoundingClientRect: () => ({ left: 250, top: top - 24, right: 1120, bottom: top + 40, width: 870, height: 64 })
      };
      lbl.parentElement = rowEl;
      return { rowEl, lbl, inputs: [prodInput, priceInput, qtyInput] };
    };

    const makePriceRow = (labelText, amountText, top) => {
      const lbl = {
        tagName: 'DIV',
        innerText: labelText,
        children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 680, top, right: 820, bottom: top + 20, width: 140, height: 20 })
      };
      const val = {
        tagName: 'DIV',
        innerText: amountText,
        children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 960, top, right: 1060, bottom: top + 20, width: 100, height: 20 })
      };
      const parent = {
        tagName: 'DIV',
        children: [lbl, val],
        querySelectorAll: () => [lbl, val]
      };
      lbl.parentElement = parent;
      val.parentElement = parent;
      return { lbl, val };
    };

    const order = {
      isDiyBuild: false,
      isSeparateItem: false,
      setCode: 'DEC26-RDTP-001',
      totalAmount: '50,290',
      upgrades: [
        { sectionName: 'MEMORY', productName: 'COLORFUL 8GB', priceDelta: 0, isReplace: true },
        { sectionName: 'MAINBOARD', productName: 'MSI A520M-S', priceDelta: 0, isReplace: true }
      ],
      addonItems: [
        { sectionName: 'MONITOR', productName: 'MONITOR (จอมอนิเตอร์) DAHUA LM22-A211Y - 21.5 IPS FHD 120Hz (3Y)', quantity: 1, unitPrice: 1820 },
        { sectionName: 'ACCESSORY', productName: 'NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y)', quantity: 2, unitPrice: 15990 }
      ],
      shirtItem: 'เสื้อ XL'
    };

    const setupMockDom = (rows, comsetBase = '16,490.00') => {
      const basePrice = makePriceRow('ราคาคอมเซ็ตปกติ:', comsetBase, 720);
      const shipPrice = makePriceRow('ค่าส่ง:', '0', 745);
      const allLabels = rows.map(r => r.lbl);
      const allInputs = rows.flatMap(r => r.inputs);
      const allDivs = [basePrice.lbl, basePrice.val, shipPrice.lbl, shipPrice.val];
      return createBaseEnv({
        querySelectorAll: (sel) => {
          if (sel.includes('input') && !sel.includes('label')) return allInputs;
          if (sel.includes('label') && sel.includes('div')) return [...allLabels, ...allDivs];
          return [...allLabels, ...allInputs, ...allDivs];
        }
      });
    };

    // Case A: Buggy duplicate Notebook (2 rows x 2 qty = 4 qty, total 82,270 vs 50,290)
    const dupRows = [
      makeAdditionalRow(1, 'MONITOR (จอมอนิเตอร์) DAHUA LM22-A211Y - 21.5 IPS FHD 120Hz (3Y)', 1820, 1, 200),
      makeAdditionalRow(2, 'NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y)', 15990, 2, 280),
      makeAdditionalRow(3, 'NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y)', 15990, 2, 360),
      makeAdditionalRow(4, 'เสื้อ XL', 0, 1, 440)
    ];
    const envA = setupMockDom(dupRows);
    const warningsA = [];
    const issuesA = [];
    envA.IHC.formFiller.auditFilledOrderOnForm(order, warningsA, issuesA);
    assert.ok(warningsA.some(w => w.includes('สินค้าซ้ำ') && w.includes('รวม 4 ชิ้น')), `Should flag duplicate Notebook, got: ${JSON.stringify(warningsA)}`);
    assert.ok(warningsA.some(w => w.includes('จำนวนสินค้าเพิ่มเติมเกิน') && w.includes('5 ชิ้น')), `Should flag excess total qty (5 vs 3), got: ${JSON.stringify(warningsA)}`);
    assert.ok(warningsA.some(w => w.includes('82,270') && w.includes('50,290')), `Should flag comset price overflow (+31,980), got: ${JSON.stringify(warningsA)}`);
    assert.ok(issuesA.length >= 3, 'Should populate issues for modal popup');

    // Case B: Missing item & short quantity (Monitor missing, Notebook only qty 1 instead of 2)
    const shortRows = [
      makeAdditionalRow(1, 'NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y)', 15990, 1, 200),
      makeAdditionalRow(2, 'เสื้อ XL', 0, 1, 280)
    ];
    const envB = setupMockDom(shortRows);
    const warningsB = [];
    const issuesB = [];
    envB.IHC.formFiller.auditFilledOrderOnForm(order, warningsB, issuesB);
    assert.ok(warningsB.some(w => w.includes('สินค้าเพิ่มเติมไม่ครบ')), `Should flag missing item, got: ${JSON.stringify(warningsB)}`);
    assert.ok(warningsB.some(w => w.includes('จำนวนสินค้าเพิ่มเติมขาด')), `Should flag short total qty, got: ${JSON.stringify(warningsB)}`);
    assert.ok(warningsB.some(w => w.includes('จำนวนไม่ตรง') && w.includes('ควรเป็น 2 ชิ้น')), `Should flag Notebook qty 1 vs 2, got: ${JSON.stringify(warningsB)}`);

    // Case C: Clean matching order (Monitor x1 + Notebook x2 + Shirt XL = 50,290) -> 0 warnings
    const cleanRows = [
      makeAdditionalRow(1, 'MONITOR (จอมอนิเตอร์) DAHUA LM22-A211Y - 21.5 IPS FHD 120Hz (3Y)', 1820, 1, 200),
      makeAdditionalRow(2, 'NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y)', 15990, 2, 280),
      makeAdditionalRow(3, 'เสื้อ XL', 0, 1, 360)
    ];
    const envC = setupMockDom(cleanRows);
    const warningsC = [];
    const issuesC = [];
    envC.IHC.formFiller.auditFilledOrderOnForm(order, warningsC, issuesC);
    assert.strictEqual(warningsC.length, 0, `Clean order must have 0 warnings, got: ${JSON.stringify(warningsC)}`);
    assert.strictEqual(issuesC.length, 0, `Clean order must have 0 issues, got: ${JSON.stringify(issuesC)}`);
  });

  // 79. v3.23.3 Keep additional accessory item (e.g. 2nd M.2 KINGSTON NV3 1TB) even when main STORAGE slot was upgraded to the same model
  await runTest('79. v3.23.3 Preserves 2nd M.2 KINGSTON NV3 1TB in addonItems even when STORAGE upgrade uses the exact same SSD model', () => {
    const { IHC } = createBaseEnv();
    const chatText = [
      'DEC26INT-D5-072 INTEL CORE ULTRA 7 270K PLUS 3.7GHz 24C/24T / B860 / RTX 5070 12GB / 16GB DDR5 6000MHz / M.2 500GB / 850W (80+GOLD) / CS240',
      '฿71,990',
      '',
      'รายการปรับแต่ง:',
      '+56,200.- RAM → G.SKILL TRIDENT Z5 RGB 64GB (32×2) DDR5 6000MHz (METALLIC BLACK) (F5-6000J3040G32GX2-TZ5RK) (LT)',
      '+5,390.- MONITOR (จอมอนิเตอร์) ACER PREDATOR XB273U X2BMIIPRX - 27 IPS 2K 200Hz(OC210Hz) (3Y) ซื้อเพิ่ม',
      '+2,100.- SSD → KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)',
      'ทดแทน CASE → MSI MPG PANO 130R PZ (WHITE)(ATX) (1Y)',
      '+500.- CS → CORSAIR iCUE LINK TITAN 360 RX RGB WHITE (CW-9061021-WW) (6Y)',
      'ทดแทน Mainboard → (1851) ASROCK Z890 PRO RS WIFI WHITE (3Y)',
      '',
      'อุปกรณ์เสริม (ซื้อเพิ่ม):',
      '+5,590.- M.2 (เอสเอสดี) KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)',
      '+69,980.- NOTEBOOK (โน้ตบุ๊คสำหรับองค์กร) MSI MODERN 16S AI+ G3MG-081THYCP (PLATINUM GRAY) (3Y) 🚨 [x2 ชิ้น] (฿34,990/ชิ้น)',
      '',
      'ยอดรวมสุทธิ: ฿211,750 (ชำระแล้ว)',
      'ลูกค้า: คุณเพนกวิน 0951050049',
      'เลขที่จัดสเปก: SB-2612-12944'
    ].join('\n');

    const parsed = IHC.zaapi.extractChatOrderData(chatText);
    assert.ok(parsed.addonItems.some(a => a.productName.includes('KINGSTON NV3 1TB') && a.unitPrice === 5590), 'Zaapi should parse 2nd M.2 1TB in addonItems');

    // Merge with Admeta where both STORAGE upgrade and ACCESSORY addon have the exact same M.2 name
    const merged = IHC.uiBar.applyAdmetaResultToOrder(parsed, {
      ok: true,
      sbCode: 'SB-2612-12944',
      specMode: 'preset',
      presetCode: 'DEC26INT-D5-072',
      upgrades: [
        { category: 'MEMORY', name: 'RAM (แรม) G.SKILL TRIDENT Z5 RGB 64GB (32x2) DDR5 6000MHz (METALLIC BLACK) (F5-6000J3040G32GX2-TZ5RK) (LT)', quantity: 1, priceDelta: 56200, isAdditional: false },
        { category: 'STORAGE', name: 'M.2 (เอสเอสดี) KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)', quantity: 1, priceDelta: 2100, isAdditional: false },
        { category: 'CASE', name: 'CASE (เคส) MSI MPG PANO 130R PZ (WHITE)(ATX) (1Y)', quantity: 1, priceDelta: 0, isReplace: true, isAdditional: false },
        { category: 'MONITOR', name: 'MONITOR (จอมอนิเตอร์) ACER PREDATOR XB273U X2BMIIPRX - 27 IPS 2K 200Hz(OC210Hz) (3Y)', quantity: 1, priceDelta: 5390, unitPrice: 5390, isAdditional: true },
        { category: 'ACCESSORY', name: 'M.2 (เอสเอสดี) KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)', quantity: 1, priceDelta: 5590, unitPrice: 5590, isAdditional: true },
        { category: 'ACCESSORY', name: 'NOTEBOOK (โน้ตบุ๊คสำหรับองค์กร) MSI MODERN 16S AI+ G3MG-081THYCP (PLATINUM GRAY) (3Y)', quantity: 2, priceDelta: 69980, unitPrice: 34990, isAdditional: true }
      ],
      totalDelta: 139760
    });

    assert.strictEqual(merged.addonItems.length, 3, `Expected 3 addonItems (Monitor + 2nd M.2 1TB + Notebook), got ${merged.addonItems.length}: ${JSON.stringify(merged.addonItems.map(a => a.productName))}`);
    const m2Addon = merged.addonItems.find(a => a.productName.includes('KINGSTON NV3 1TB'));
    assert.ok(m2Addon, '2nd M.2 KINGSTON NV3 1TB must NOT be dropped when STORAGE upgrade uses same model');
    assert.strictEqual(m2Addon.unitPrice, 5590);
    const nbAddons = merged.addonItems.filter(a => a.productName.includes('MSI MODERN 16S'));
    assert.strictEqual(nbAddons.length, 1, 'Notebook with 🚨 must not duplicate');
    assert.strictEqual(nbAddons[0].quantity, 2);
  });

  // 80. v3.23.3 Post-fill Audit catches missing chat addon (M.2 5,590) AND full comset+upgrade+addon shortfall (-5,590)
  await runTest('80. v3.23.3 Post-fill Audit catches missing chat addon and full Comset+Upgrades+Addons math shortfall (-5,590)', () => {
    const makeAdditionalRow = (idx, name, price, qty, top) => {
      const prodInput = {
        tagName: 'INPUT', type: 'text', value: name, style: {}, children: [], closest: () => null,
        getBoundingClientRect: () => ({ left: 260, top, right: 860, bottom: top + 36, width: 600, height: 36 })
      };
      const priceInput = {
        tagName: 'INPUT', type: 'text', value: String(price), style: {}, children: [], closest: () => null,
        getBoundingClientRect: () => ({ left: 880, top, right: 980, bottom: top + 36, width: 100, height: 36 })
      };
      const qtyInput = {
        tagName: 'INPUT', type: 'text', value: String(qty), style: {}, children: [], closest: () => null,
        getBoundingClientRect: () => ({ left: 1000, top, right: 1050, bottom: top + 36, width: 50, height: 36 })
      };
      const lbl = {
        tagName: 'LABEL', innerText: `สินค้าเพิ่มเติม ${idx}`, children: [], closest: () => null,
        getBoundingClientRect: () => ({ left: 260, top: top - 22, right: 380, bottom: top - 4, width: 120, height: 18 })
      };
      const rowEl = {
        tagName: 'DIV', children: [lbl, prodInput, priceInput, qtyInput],
        querySelectorAll: (sel) => (sel.includes('input') ? [prodInput, priceInput, qtyInput] : (sel.includes('label') ? [lbl] : [])),
        getBoundingClientRect: () => ({ left: 250, top: top - 24, right: 1120, bottom: top + 40, width: 870, height: 64 })
      };
      lbl.parentElement = rowEl;
      return { rowEl, lbl, inputs: [prodInput, priceInput, qtyInput] };
    };
    const makePriceRow = (labelText, amountText, top) => {
      const lbl = { tagName: 'DIV', innerText: labelText, children: [], closest: () => null, getBoundingClientRect: () => ({ left: 680, top, right: 820, bottom: top + 20, width: 140, height: 20 }) };
      const val = { tagName: 'DIV', innerText: amountText, children: [], closest: () => null, getBoundingClientRect: () => ({ left: 960, top, right: 1060, bottom: top + 20, width: 100, height: 20 }) };
      const parent = { tagName: 'DIV', children: [lbl, val], querySelectorAll: () => [lbl, val] };
      lbl.parentElement = parent; val.parentElement = parent;
      return { lbl, val };
    };

    const order = {
      isDiyBuild: false,
      isSeparateItem: false,
      setCode: 'DEC26INT-D5-072',
      totalAmount: '211,750',
      upgrades: [
        { sectionName: 'MEMORY', productName: 'G.SKILL 64GB', priceDelta: 56200 },
        { sectionName: 'STORAGE', productName: 'KINGSTON NV3 1TB', priceDelta: 2100 },
        { sectionName: 'COOLING SYSTEM', productName: 'CORSAIR 360', priceDelta: 500 }
      ],
      addonItems: [
        { sectionName: 'MONITOR', productName: 'MONITOR (จอมอนิเตอร์) ACER PREDATOR XB273U', quantity: 1, unitPrice: 5390 },
        { sectionName: 'ACCESSORY', productName: 'NOTEBOOK (โน้ตบุ๊คสำหรับองค์กร) MSI MODERN 16S', quantity: 2, unitPrice: 34990 }
      ],
      zaapiRawAddonItems: [
        { sectionName: 'STORAGE', productName: 'M.2 (เอสเอสดี) KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)', quantity: 1, unitPrice: 5590, fromAddonSection: true },
        { sectionName: 'ACCESSORY', productName: 'NOTEBOOK (โน้ตบุ๊คสำหรับองค์กร) MSI MODERN 16S', quantity: 2, unitPrice: 34990, fromAddonSection: true }
      ]
    };

    const rowsMissingM2 = [
      makeAdditionalRow(1, 'MONITOR (จอมอนิเตอร์) ACER PREDATOR XB273U', 5390, 1, 200),
      makeAdditionalRow(2, 'NOTEBOOK (โน้ตบุ๊คสำหรับองค์กร) MSI MODERN 16S', 34990, 2, 280)
    ];
    const basePrice = makePriceRow('ราคาคอมเซ็ตปกติ:', '71,990.00', 720);
    const shipPrice = makePriceRow('ค่าส่ง:', '0', 745);
    const env = createBaseEnv({
      querySelectorAll: (sel) => {
        const allLabels = rowsMissingM2.map(r => r.lbl);
        const allInputs = rowsMissingM2.flatMap(r => r.inputs);
        const allDivs = [basePrice.lbl, basePrice.val, shipPrice.lbl, shipPrice.val];
        if (sel.includes('input') && !sel.includes('label')) return allInputs;
        if (sel.includes('label') && sel.includes('div')) return [...allLabels, ...allDivs];
        return [...allLabels, ...allInputs, ...allDivs];
      }
    });

    const warnings = [];
    const issues = [];
    env.IHC.formFiller.auditFilledOrderOnForm(order, warnings, issues);
    assert.ok(warnings.some(w => w.includes('ไม่พบในฟอร์ม') && w.includes('KINGSTON NV3 1TB')), `Should flag missing chat addon M.2 1TB, got: ${JSON.stringify(warnings)}`);
    assert.ok(warnings.some(w => w.includes('206,160') && w.includes('211,750') && w.includes('-5,590')), `Should flag -5,590 shortfall on Comset+Upgrades+Addons math, got: ${JSON.stringify(warnings)}`);
  });

  // 81. v3.24.4 Nakhon Nayok branch pickup overrides ONLY iU shipping address (252 หมู่ 4 ต.หนองแสง อ.ปากพลี จ.นครนายก 26130) and preserves VAT untouched
  await runTest('81. v3.24.4 Nakhon Nayok branch pickup sets iHAVECPU HQ shipping address (26130) for iU while keeping VAT completely untouched', () => {
    const { IHC } = createBaseEnv();
    const chatText = [
      'สเปกจัดประกอบ DIY',
      '----------------------',
      'อุปกรณ์เสริม (ซื้อเพิ่ม):',
      '+159,900.- NOTEBOOK (โน้ตบุ๊ค) ACER ASPIRE LITE 14 AL14-48P-R2D1 (LIGHT SILVER) (2Y) 🚨 [x10 ชิ้น] (฿15,990/ชิ้น)',
      '----------------------',
      'ยอดรวมสุทธิ: ฿159,900 (รับสินค้าที่สาขา นครนายก)',
      'มัดจำ: ฿159,900',
      'ยอดคงเหลือ: ฿0',
      '',
      'ลูกค้า: ธีรภรณ์  0949624838',
      'ที่อยู่: รับสินค้าที่สาขา นครนายก',
      '',
      'ใบกำกับภาษี:',
      'บริษัท มดศรี ทีอาร์พี จำกัด (สำนักงานใหญ่)',
      'เลขประจำตัวผู้เสียภาษี: 0215566001627',
      'ที่อยู่: 70/21-22 หมู่ 3 ต.เชิงเนิน อ.เมืองระยอง จ.ระยอง 21000',
      'เบอร์โทร: 0926921419',
      'อีเมล: modsritrp.acc@gmail.com',
      'เลขที่จัดสเปก: SB-2612-13532'
    ].join('\n');

    const parsed = IHC.zaapi.extractChatOrderData(chatText);
    assert.strictEqual(parsed.isNakhonNayokPickup, true);

    const resolved = IHC.formFiller.resolveIuShippingAddress(parsed);
    assert.strictEqual(resolved.address, 'บริษัท ไอ แฮฟ ซีพียู จำกัด (สำนักงานใหญ่) เลขที่ 252 หมู่ 4');
    assert.strictEqual(resolved.tambon, 'หนองแสง');
    assert.strictEqual(resolved.amphoe, 'ปากพลี');
    assert.strictEqual(resolved.province, 'นครนายก');
    assert.strictEqual(resolved.postalCode, '26130');

    // VAT must remain 100% untouched (Rayong 21000)
    assert.strictEqual(resolved.vat.hasVat, true);
    assert.strictEqual(resolved.vat.companyName, 'บริษัท มดศรี ทีอาร์พี จำกัด');
    assert.strictEqual(resolved.vat.taxId, '0215566001627');
    assert.strictEqual(resolved.vat.postalCode, '21000');
    assert.strictEqual(resolved.vat.province, 'ระยอง');

    // Non-Nakhon-Nayok pickup (e.g. Rangsit) must NOT be overridden
    const rangsitOrder = { address: 'รับสินค้าที่สาขา รังสิต', postalCode: '', vat: { hasVat: false } };
    const resolvedRangsit = IHC.formFiller.resolveIuShippingAddress(rangsitOrder);
    assert.strictEqual(resolvedRangsit.address, 'รับสินค้าที่สาขา รังสิต');
    assert.strictEqual(resolvedRangsit.postalCode, '');
  });

  // 82. v3.25.3 Duplicate Order Guard (1C) matches 7-day completed order by SB code or fingerprint and ignores >7 days
  await runTest('82. v3.25.3 Duplicate Order Guard detects 7-day completed SB/fingerprint (including 3 days ago) and ignores >7 days', () => {
    const { IHC } = createBaseEnv();
    const now = Date.now();
    const threeDaysAgo = now - (3 * 24 * 60 * 60 * 1000);
    const eightDaysAgo = now - (8 * 24 * 60 * 60 * 1000);
    const map = {
      'sb:SB-2612-12944': { doneAt: now - 15 * 60 * 1000, customerName: 'คุณเพนกวิน', sbCode: 'SB-2612-12944' },
      'fp-today-1': { doneAt: now - 5 * 60 * 1000, customerName: 'คุณเอ' },
      'sb:SB-2612-00003': { doneAt: threeDaysAgo, customerName: '3 วันที่แล้ว', sbCode: 'SB-2612-00003' },
      'sb:SB-2612-00001': { doneAt: eightDaysAgo, customerName: '8 วันที่แล้ว', sbCode: 'SB-2612-00001' }
    };

    const hitSb = IHC.uiBar.findDuplicateOrderRecord({ sbCode: 'SB-2612-12944', firstName: 'คุณเพนกวิน' }, map);
    assert.ok(hitSb && hitSb.customerName === 'คุณเพนกวิน', 'Should match same-day SB code');

    const hitFp = IHC.uiBar.findDuplicateOrderRecord({ fingerprint: 'fp-today-1', firstName: 'คุณเอ' }, map);
    assert.ok(hitFp && hitFp.customerName === 'คุณเอ', 'Should match same-day fingerprint');

    const hit3d = IHC.uiBar.findDuplicateOrderRecord({ sbCode: 'SB-2612-00003' }, map);
    assert.ok(hit3d && hit3d.customerName === '3 วันที่แล้ว', 'Should catch duplicate order from 3 days ago (within 7 days)');

    const oldEntry = IHC.uiBar.findDuplicateOrderRecord({ sbCode: 'SB-2612-00001' }, map);
    assert.strictEqual(oldEntry, null, 'Should NOT flag order older than 7 days');

    const freshOrder = IHC.uiBar.findDuplicateOrderRecord({ sbCode: 'SB-2612-99999', fingerprint: 'fp-new' }, map);
    assert.strictEqual(freshOrder, null, 'Fresh order should return null');
  });

  // 83. v3.25.3 iU Duplicate Save Guard catches 7-day saved order by SB, fingerprint, or live (name+phone+total) and ignores >7 days
  await runTest('83. v3.25.3 iU Duplicate Save Guard detects 7-day saved order on Save click (including 4 days ago) and ignores >7 days', () => {
    const { IHC } = createBaseEnv();
    const now = Date.now();
    const fourDaysAgo = now - (4 * 24 * 60 * 60 * 1000);
    const eightDaysAgo = now - (8 * 24 * 60 * 60 * 1000);
    const savedMap = {
      'sb:SB-2612-12944': { savedAt: now - 10 * 60 * 1000, sbCode: 'SB-2612-12944', customerName: 'คุณเพนกวิน', totalAmount: '211750' },
      'live:ธีรภรณ์|0949624838|159900': { savedAt: now - 3 * 60 * 1000, customerName: 'ธีรภรณ์', totalAmount: '159900' },
      'sb:SB-2612-00004': { savedAt: fourDaysAgo, sbCode: 'SB-2612-00004', customerName: '4 วันที่แล้ว', totalAmount: '25000' },
      'sb:SB-2612-00002': { savedAt: eightDaysAgo, sbCode: 'SB-2612-00002', customerName: '8 วันที่แล้ว' }
    };

    const infoSb = IHC.formFiller.buildIuFormSaveKeys({ sbCode: 'SB-2612-12944', customerName: 'คุณเพนกวิน' });
    assert.ok(IHC.formFiller.findSavedIuDuplicate(infoSb, savedMap), 'Should catch duplicate Save by SB code');

    const infoLive = IHC.formFiller.buildIuFormSaveKeys({ customerName: 'ธีรภรณ์', phone: '094-962-4838', totalAmount: '159,900' });
    assert.ok(IHC.formFiller.findSavedIuDuplicate(infoLive, savedMap), 'Should catch duplicate Save by live name+phone+total');

    const info4d = IHC.formFiller.buildIuFormSaveKeys({ sbCode: 'SB-2612-00004' });
    assert.ok(IHC.formFiller.findSavedIuDuplicate(info4d, savedMap), 'Should catch duplicate Save from 4 days ago (within 7 days)');

    const infoOld = IHC.formFiller.buildIuFormSaveKeys({ sbCode: 'SB-2612-00002' });
    assert.strictEqual(IHC.formFiller.findSavedIuDuplicate(infoOld, savedMap), null, 'Should ignore saves older than 7 days');
  });

  // 84. v3.25.2 Recognizes ชำระปลายทาง / จ่ายปลายทาง as 100% COD (deposit=0) and parses leading "+50 ค่าส่ง DHL"
  await runTest('84. v3.25.2 Parses ชำระปลายทาง as COD (deposit=0, cod=940) and leading "+50 ค่าส่ง DHL" shippingFee=50', () => {
    const { IHC } = createBaseEnv();
    const raw = `WIRELESS USB ADAPTER (ยูเอสบีไวไฟ) TP-LINK ARCHER -TX20U USB ADAPTER (LT)
SKU-15923
฿890.00

+50 ค่าส่ง DHL

= 940.- // ชำระปลายทาง

คุณ ฤทธิชัย ไหลตระกูล
The modish บ้านเลขที่ 717/9 ตำบล บ้านคลองสวน อำเภอพระสมุทรเจดีย์ สมุทรปราการ 10290
เบอร์ 0959257572
เบอร์สำรอง 0939874350`;
    const parsed = IHC.zaapi.extractChatOrderData(raw);
    assert.strictEqual(parsed.totalAmount, '940');
    assert.strictEqual(parsed.depositAmount, '0', `Expected depositAmount=0 for ชำระปลายทาง, got "${parsed.depositAmount}"`);
    assert.strictEqual(parsed.codAmount, '940', `Expected codAmount=940 for ชำระปลายทาง, got "${parsed.codAmount}"`);
    assert.strictEqual(parsed.shippingFee, 50, `Expected shippingFee=50 for "+50 ค่าส่ง DHL", got ${parsed.shippingFee}`);
  });

  // 85. v3.25.3 Live iU Recheck Summary (W3-A) compares Chat vs live iU inputs and reflects mismatch -> matched states
  await runTest('85. v3.25.3 collectLiveIuAuditSummary (W3-A) compares Chat vs live iU form totals/deposit/COD/stock', () => {
    const makeLabeledInput = (labelText, value, top) => {
      const inp = {
        tagName: 'INPUT', type: 'text', value: String(value), style: {}, children: [],
        getAttribute: () => '', closest: () => null,
        getBoundingClientRect: () => ({ left: 600, top: top + 20, right: 900, bottom: top + 54, width: 300, height: 34 })
      };
      const lbl = {
        tagName: 'LABEL', innerText: labelText, textContent: labelText, children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 600, top, right: 760, bottom: top + 18, width: 160, height: 18 })
      };
      const wrap = {
        tagName: 'DIV', children: [lbl, inp],
        querySelector: (s) => (s.includes('input') ? inp : null),
        querySelectorAll: (s) => (s.includes('input') ? [inp] : [])
      };
      lbl.parentElement = wrap;
      inp.parentElement = wrap;
      return { lbl, inp };
    };

    const totalField = makeLabeledInput('ราคารวมทั้งหมด (รวมค่าส่ง)', '112780', 500);
    const depField = makeLabeledInput('จ่ายมัดจำ', '10000', 580);
    const codField = makeLabeledInput('เก็บปลายทาง', '105870', 660);

    const { IHC } = createBaseEnv({
      querySelectorAll: (sel) => {
        if (sel.includes('label') && !sel.includes('input')) return [totalField.lbl, depField.lbl, codField.lbl];
        if (sel.includes('input') && !sel.includes('label')) return [totalField.inp, depField.inp, codField.inp];
        return [totalField.lbl, depField.lbl, codField.lbl, totalField.inp, depField.inp, codField.inp];
      }
    });

    const order = {
      firstName: 'คุณรวัชร',
      sbCode: 'SB-2612-13048',
      totalAmount: '115,870',
      depositAmount: '10,000',
      codAmount: '105,870'
    };

    // Case A: mismatch (-3,090) + out of stock VGA
    const badSummary = IHC.formFiller.collectLiveIuAuditSummary(order, [{ level: 'out', category: 'VGA', name: 'RTX 5070' }]);
    assert.strictEqual(badSummary.ok, false);
    assert.strictEqual(badSummary.issueCount, 2);
    assert.strictEqual(badSummary.rows[0].ok, false);
    assert.strictEqual(badSummary.rows[0].statusText, '-3,090');
    assert.strictEqual(badSummary.rows[1].ok, true);
    assert.strictEqual(badSummary.rows[2].ok, true);
    assert.strictEqual(badSummary.rows[3].ok, false);
    assert.strictEqual(badSummary.rows[3].statusText, 'สต็อกหมด');

    // Case B: user fixes form total to 115,870 and no stock issues
    totalField.inp.value = '115870';
    const okSummary = IHC.formFiller.collectLiveIuAuditSummary(order, []);
    assert.strictEqual(okSummary.ok, true);
    assert.strictEqual(okSummary.issueCount, 0);
    assert.strictEqual(okSummary.rows[0].statusText, 'ตรงกัน');
    assert.strictEqual(okSummary.rows[3].statusText, 'ปกติ');
  });

  // 86. v3.25.4 F1 Smart Payment Fix Suggestion computes exact expected COD (53,390 - 3,000 = 50,390) and applies 1-click fix to live iU input
  await runTest('86. v3.25.4 F1 computePaymentFixSuggestion calculates 53,390 - 3,000 = 50,390 COD and applyPaymentFixToForm updates input', () => {
    const makeLabeledInput = (labelText, value, top) => {
      const inp = {
        tagName: 'INPUT', type: 'text', value: String(value), style: {}, children: [],
        getAttribute: () => '', closest: () => null, dispatchEvent: () => {},
        getBoundingClientRect: () => ({ left: 600, top: top + 20, right: 900, bottom: top + 54, width: 300, height: 34 })
      };
      const lbl = {
        tagName: 'LABEL', innerText: labelText, textContent: labelText, children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 600, top, right: 760, bottom: top + 18, width: 160, height: 18 })
      };
      const wrap = {
        tagName: 'DIV', children: [lbl, inp],
        querySelector: (s) => (s.includes('input') ? inp : null),
        querySelectorAll: (s) => (s.includes('input') ? [inp] : [])
      };
      lbl.parentElement = wrap;
      inp.parentElement = wrap;
      return { lbl, inp };
    };

    const totalField = makeLabeledInput('ราคารวมทั้งหมด (รวมค่าส่ง)', '53390', 500);
    const depField = makeLabeledInput('จ่ายมัดจำ', '3000', 580);
    const codField = makeLabeledInput('เก็บปลายทาง', '20000', 660);

    const { IHC } = createBaseEnv({
      querySelectorAll: (sel) => {
        if (sel.includes('label') && !sel.includes('input')) return [totalField.lbl, depField.lbl, codField.lbl];
        if (sel.includes('input') && !sel.includes('label')) return [totalField.inp, depField.inp, codField.inp];
        return [totalField.lbl, depField.lbl, codField.lbl, totalField.inp, depField.inp, codField.inp];
      }
    });

    const order = {
      firstName: 'นันดา',
      totalAmount: '53,390',
      depositAmount: '3,000',
      codAmount: '20,000'
    };

    const warnings = [];
    const issues = [];
    IHC.formFiller.checkOrderPriceConsistency(order, warnings, issues);
    assert.ok(warnings.some(w => w.includes('50,390')), `Warning should suggest 50,390, got: ${JSON.stringify(warnings)}`);
    assert.strictEqual(issues.length, 1);
    assert.ok(issues[0].priceFix, 'Issue must include F1 priceFix object');
    assert.strictEqual(issues[0].priceFix.type, 'cod');
    assert.strictEqual(issues[0].priceFix.suggestedValue, 50390);
    assert.strictEqual(issues[0].priceFix.diffBadge, 'ขาด 30,390');

    // W3-A live summary must also flag COD even though chatCod === formCod === 20,000
    const liveBefore = IHC.formFiller.collectLiveIuAuditSummary(order, []);
    assert.strictEqual(liveBefore.ok, false);
    assert.strictEqual(liveBefore.rows[2].statusText, 'ควรเป็น 50,390');
    assert.ok(liveBefore.priceFix && liveBefore.priceFix.suggestedValue === 50390);

    // 1-click fix updates live iU input to 50390 & live summary turns green
    const applied = IHC.formFiller.applyPaymentFixToForm(liveBefore.priceFix, order);
    assert.strictEqual(applied, true);
    assert.strictEqual(codField.inp.value, '50390');
    assert.strictEqual(order.codAmount, '50,390');

    const liveAfter = IHC.formFiller.collectLiveIuAuditSummary(order, []);
    assert.strictEqual(liveAfter.ok, true);
    assert.strictEqual(liveAfter.rows[2].statusText, 'ตรงกัน');
  });

  // 87. v3.25.5 M8-7 Dual Mismatch (SB-2612-13815): detects BOTH item-sum total (53,390 vs 51,520) AND COD (20,000 -> 50,390) + discount fallback (48,520)
  await runTest('87. v3.25.5 M8-7 detects BOTH item-sum total (53,390 vs 51,520) and COD (20,000 -> 50,390) + 1-click fix & discount fallback', () => {
    const makeLabeledInput = (labelText, value, top) => {
      const inp = {
        tagName: 'INPUT', type: 'text', value: String(value), style: {}, children: [],
        getAttribute: () => '', closest: () => null, dispatchEvent: () => {},
        getBoundingClientRect: () => ({ left: 600, top: top + 20, right: 900, bottom: top + 54, width: 300, height: 34 })
      };
      const lbl = {
        tagName: 'LABEL', innerText: labelText, textContent: labelText, children: [],
        closest: () => null,
        getBoundingClientRect: () => ({ left: 600, top, right: 760, bottom: top + 18, width: 160, height: 18 })
      };
      const wrap = {
        tagName: 'DIV', children: [lbl, inp],
        querySelector: (s) => (s.includes('input') ? inp : null),
        querySelectorAll: (s) => (s.includes('input') ? [inp] : [])
      };
      lbl.parentElement = wrap;
      inp.parentElement = wrap;
      return { lbl, inp };
    };

    const totalField = makeLabeledInput('ราคารวมทั้งหมด (รวมค่าส่ง)', '51520', 500);
    const depField = makeLabeledInput('จ่ายมัดจำ', '3000', 580);
    const codField = makeLabeledInput('เก็บปลายทาง', '20000', 660);

    const { IHC } = createBaseEnv({
      querySelectorAll: (sel) => {
        if (sel.includes('label') && !sel.includes('input')) return [totalField.lbl, depField.lbl, codField.lbl];
        if (sel.includes('input') && !sel.includes('label')) return [totalField.inp, depField.inp, codField.inp];
        return [totalField.lbl, depField.lbl, codField.lbl, totalField.inp, depField.inp, codField.inp];
      }
    });

    const order = {
      sbCode: 'SB-2612-13815',
      firstName: 'นิรดา',
      isDiyBuild: false,
      isSeparateItem: false,
      basePrice: '37,990',
      totalAmount: '51,520',
      depositAmount: '3,000',
      codAmount: '20,000',
      upgrades: [
        { sectionName: 'MEMORY', productName: 'HIKSEMI 16GB', priceDelta: 7990 },
        { sectionName: 'STORAGE', productName: 'KINGSTON NV3 1TB', priceDelta: 2100 }
      ],
      addonItems: [
        { productName: 'WINDOWS 11 HOME', quantity: 1, unitPrice: 4890 },
        { productName: 'CABLE UGREEN DP', quantity: 1, unitPrice: 420 }
      ]
    };

    const fix = IHC.formFiller.computePaymentFixSuggestion(order);
    assert.ok(fix, 'Should detect dual mismatch');
    assert.strictEqual(fix.hasTotalMismatch, true);
    assert.strictEqual(fix.suggestedTotal, 53390);
    assert.strictEqual(fix.suggestedCod, 50390);
    assert.ok(fix.discountOption && fix.discountOption.total === 51520 && fix.discountOption.cod === 48520);

    // 1) Test discount fallback mode (keep 51,520, fix COD to 48,520)
    const appliedDisc = IHC.formFiller.applyPaymentFixToForm(fix, { ...order }, true);
    assert.strictEqual(appliedDisc, true);
    assert.strictEqual(totalField.inp.value, '51520');
    assert.strictEqual(codField.inp.value, '48520');

    // 2) Test full real-total fix (fix BOTH total -> 53390 and COD -> 50390)
    codField.inp.value = '20000';
    const appliedFull = IHC.formFiller.applyPaymentFixToForm(fix, order, false);
    assert.strictEqual(appliedFull, true);
    assert.strictEqual(totalField.inp.value, '53390');
    assert.strictEqual(codField.inp.value, '50390');
    assert.strictEqual(order.totalAmount, '53,390');
    assert.strictEqual(order.codAmount, '50,390');

    // 3) End-to-end from raw Zaapi chat (51,020 / deposit 1,000 / COD 19,000) -> zaapiCalculatedTotal=53,390 even after Admeta merge
    const rawChat = `JAN27AMD-D5-019 AMD RYZEN 5 7500F 3.7GHz 6C/12T / A620A / RTX 5060 8GB / 16GB DDR5 5600MHz / M.2 500GB / 650W (80+BRONZE)
฿37,990

รายการปรับแต่ง:
+7,990.- RAM → HIKSEMI FUTURE 16GB (16×1) DDR5 5600MHz (BLACK) (HSC516U56C2) (LT) [x2 ชิ้น]
+2,100.- SSD → KINGSTON NV3 1TB PCIe 4/NVMe M.2 2280 (SNV3S/1000G) (5Y)

อุปกรณ์เสริม (ซื้อเพิ่ม):
+4,890.- OS (ระบบปฏิบัติการ) WINDOWS 11 HOME (ENG / 64 BIT / FPP / USB / HAJ-00090)
+420.- CABLE (สายจอมอนิเตอร์) UGREEN DISPLAY PORT TO DISPLAY PORT 3 METER [10212] (2Y)

ยอดรวมสุทธิ: ฿51020.-
มัดจำ 1000.-
เก็บปลายทาง 19000.-

เสื้อ: 2XL
ลูกค้า: นิรดา ไวยดารี 0842642895
ที่อยู่: 7/1 ม4 .บางกระสั้นเหนือ ซอย8 ต.บางกระสั้น อ.บางปะอิน จ.พระนครศรีอยุธยา 13160

----------------
เลขที่จัดสเปก: SB-2612-13815`;
    const parsedChat = IHC.zaapi.extractChatOrderData(rawChat);
    assert.strictEqual(parsedChat.zaapiCalculatedTotal, 53390, `Expected zaapiCalculatedTotal=53390, got ${parsedChat.zaapiCalculatedTotal}`);
    const e2eFix = IHC.formFiller.computePaymentFixSuggestion(parsedChat);
    assert.ok(e2eFix && e2eFix.hasTotalMismatch === true);
    assert.strictEqual(e2eFix.suggestedTotal, 53390);
    assert.strictEqual(e2eFix.suggestedCod, 52390);
    assert.strictEqual(e2eFix.discountOption.total, 51020);
    assert.strictEqual(e2eFix.discountOption.cod, 50020);
  });

  // 88. v3.26.0 Cross-Admin Duplicate Guard harvests live iU /sale-order table and detects duplicate by phone+total on both iU Save & Zaapi 1Click
  await runTest('88. v3.26.0 Cross-Admin iU /sale-order table harvester catches another admin order by phone+total on iU & Zaapi', async () => {
    const makeCell = (txt) => ({ tagName: 'TD', innerText: txt, textContent: txt, closest: () => null });
    const cells = [
      makeCell('SO-2612-0991'),
      makeCell('นิรดา ไวยดารี'),
      makeCell('0842642895'),
      makeCell('53,390.00'),
      makeCell('31/12/2026 15:40')
    ];
    const tableRow = {
      tagName: 'TR',
      innerText: cells.map(c => c.innerText).join(' '),
      textContent: cells.map(c => c.textContent).join(' '),
      closest: () => null,
      querySelectorAll: (sel) => (sel.includes('td') ? cells : [])
    };
    const createBtn = {
      tagName: 'BUTTON',
      innerText: '+ สร้างใบสั่งซื้อ',
      textContent: '+ สร้างใบสั่งซื้อ',
      style: {},
      children: [],
      closest: () => null,
      getBoundingClientRect: () => ({ left: 800, top: 80, width: 150, height: 36, right: 950, bottom: 116 })
    };

    const { IHC, storageData } = createBaseEnv({
      hostname: '203.154.78.194',
      href: 'http://203.154.78.194:3000/sale-order',
      bodyText: 'รายการใบสั่งซื้อ + สร้างใบสั่งซื้อ SO-2612-0991',
      querySelectorAll: (sel) => {
        if (sel.includes('tr') || sel.includes('[role="row"]')) return [tableRow];
        if (sel.includes('button')) return [createBtn];
        return [createBtn, tableRow];
      }
    });

    const harvested = IHC.formFiller.harvestIuOrderListFromDOM(true);
    assert.strictEqual(harvested, 1, 'Should harvest 1 order row from iU /sale-order table');

    // 1) iU Save click guard catches duplicate by phone + total even with slightly different customer name
    const saveInfo = IHC.formFiller.buildIuFormSaveKeys({
      customerName: 'คุณนิรดา',
      phone: '084-264-2895',
      totalAmount: '53,390'
    });
    const iuHit = IHC.formFiller.findSavedIuDuplicate(saveInfo);
    assert.ok(iuHit, 'iU duplicate guard should catch cross-admin order harvested from /sale-order');
    assert.strictEqual(iuHit.source, 'iu_list');
    assert.strictEqual(iuHit.orderNo, 'SO-2612-0991');

    // 2) Zaapi 1Click duplicate guard catches the same cross-admin order from synced COMPLETED_ORDERS_MAP
    await new Promise(r => setTimeout(r, 10));
    const syncedMap = storageData[IHC.STORAGE_KEYS.COMPLETED_ORDERS_MAP];
    const zaapiHit = IHC.uiBar.findDuplicateOrderRecord({
      firstName: 'คุณนิรดา',
      phone: '0842642895',
      totalAmount: '53,390'
    }, syncedMap);
    assert.ok(zaapiHit, 'Zaapi duplicate guard should catch cross-admin iU order by phone+total');
    assert.strictEqual(zaapiHit.source, 'iu_list');
    assert.strictEqual(zaapiHit.orderNo, 'SO-2612-0991');
  });

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
