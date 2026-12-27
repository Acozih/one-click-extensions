// ==================== Popup Controller (v2.32) ====================
(function () {
  const IHC = window.IHC_EXT || {};
  const EXT_VERSION = IHC.EXT_VERSION || 'v2.32';
  const STORAGE_KEYS = IHC.STORAGE_KEYS || {
    LATEST_CHAT_ORDER: 'latestChatOrder',
    PENDING_AUTO_PASTE: 'pendingChatAutoPaste',
    AUTO_PASTE_STATUS: 'chatAutoPasteStatus',
    COMPLETED_ORDERS_MAP: 'completedChatOrdersMap',
    ERP_SETTINGS: 'erpSettings'
  };
  const DEFAULT_ERP_SETTINGS = {
    admetaLiveFocus: false,
    autoReturnAfterSave: false,
    enableAdmetaPasteBtn: true,
    enableShippingForm: true,
    enableBubbleHoverPill: true
  };

  const normalizeThai = IHC.normalizeThai || function (str) {
    return String(str || '')
      .normalize('NFC')
      .replace(/\u0E4D\s*\u0E32/g, '\u0E33')
      .replace(/\u0E32\s*\u0E4D/g, '\u0E33');
  };

  const escapeHtml = IHC.escapeHtml || function (str) {
    return normalizeThai(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const buildOrderFingerprint = IHC.buildOrderFingerprint || function (orderData) {
    if (!orderData) return '';
    return [
      normalizeThai(orderData.channel || '').trim().toLowerCase(),
      normalizeThai(orderData.firstName || orderData.contactName || '').trim().toLowerCase(),
      String(orderData.phone || '').replace(/\D/g, ''),
      normalizeThai(orderData.setCode || orderData.productName || '').trim().toLowerCase(),
      String(orderData.totalAmount || '').replace(/[^\d.]/g, '')
    ].join('|');
  };

  const versionBadge = document.getElementById('versionBadge');
  const statusBox = document.getElementById('statusBox');
  const orderSummary = document.getElementById('orderSummary');
  const completedCountEl = document.getElementById('completedCount');
  const btnRepaste = document.getElementById('btnRepaste');
  const btnClearCompleted = document.getElementById('btnClearCompleted');
  const optAdmetaLiveFocus = document.getElementById('optAdmetaLiveFocus');
  const optAutoReturnAfterSave = document.getElementById('optAutoReturnAfterSave');
  const optEnableAdmetaPasteBtn = document.getElementById('optEnableAdmetaPasteBtn');
  const optEnableShippingForm = document.getElementById('optEnableShippingForm');
  const optEnableBubbleHoverPill = document.getElementById('optEnableBubbleHoverPill');

  if (versionBadge) {
    versionBadge.textContent = EXT_VERSION;
  }

  let currentLatestOrder = null;

  function formatTime(ts) {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      if (isNaN(d.getTime())) return '';
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      return `${hh}:${mm}:${ss}`;
    } catch (_) {
      return '';
    }
  }

  function renderStatus(statusObj) {
    if (!statusBox) return;
    statusBox.className = 'status-box';

    if (!statusObj || !statusObj.state) {
      statusBox.textContent = normalizeThai('พร้อมใช้งาน — กดปุ่ม One Click บนหน้าแชท Zaapi');
      return;
    }

    const customer = escapeHtml(statusObj.customerName || '');
    const formattedTime = statusObj.updatedAt ? formatTime(statusObj.updatedAt) : '';
    const timeStr = formattedTime ? ` (${formattedTime})` : '';
    const warnings = Array.isArray(statusObj.warnings)
      ? statusObj.warnings.map(w => normalizeThai(w)).filter(Boolean)
      : [];

    if (statusObj.state === 'queued') {
      statusBox.classList.add('info');
      statusBox.textContent = normalizeThai(`⚡ ส่งคำสั่งวางแล้ว${customer ? `: ${statusObj.customerName}` : ''} — รอหน้าฟอร์ม iHAVECPU ทำงาน${timeStr}`);
    } else if (statusObj.state === 'navigating') {
      statusBox.classList.add('info');
      statusBox.textContent = normalizeThai(`🔄 กำลังกด "+ สร้างใบสั่งซื้อ"...${timeStr}`);
    } else if (statusObj.state === 'pasting') {
      statusBox.classList.add('info');
      statusBox.textContent = normalizeThai(`⏳ กำลังวางข้อมูลลงฟอร์ม${customer ? `: ${statusObj.customerName}` : ''}...${timeStr}`);
    } else if (statusObj.state === 'done') {
      if (warnings.length > 0) {
        statusBox.classList.add('warn');
        const listHtml = warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('');
        statusBox.innerHTML =
          `<div><strong>${escapeHtml(`⚠️ วางเสร็จแล้ว${statusObj.customerName ? ` (${statusObj.customerName})` : ''} — เช็กเพิ่ม:${timeStr}`)}</strong></div>` +
          `<ul class="warnings-list">${listHtml}</ul>`;
      } else {
        statusBox.classList.add('ok');
        statusBox.textContent = normalizeThai(`✅ วางข้อมูลเสร็จแล้ว${statusObj.customerName ? `: ${statusObj.customerName}` : ''}${timeStr}`);
      }
    } else if (statusObj.state === 'error') {
      statusBox.classList.add('err');
      const errDetail = statusObj.errorMessage
        ? `❌ ${statusObj.errorMessage}`
        : `⚠️ วางข้อมูลไม่สำเร็จ${statusObj.customerName ? ` (${statusObj.customerName})` : ''} ลองกดส่งวางอีกครั้ง`;
      statusBox.textContent = normalizeThai(`${errDetail}${timeStr}`);
    } else {
      statusBox.textContent = normalizeThai(`สถานะ: ${statusObj.state}${timeStr}`);
    }
  }

  function renderOrderSummary(order) {
    currentLatestOrder = order || null;
    if (btnRepaste) {
      btnRepaste.disabled = !currentLatestOrder;
    }
    if (!orderSummary) return;

    if (!order) {
      orderSummary.innerHTML = `<div class="empty-text">${escapeHtml('ยังไม่มีออเดอร์ที่ Copy ล่าสุด')}</div>`;
      return;
    }

    const fullName = normalizeThai(
      [order.firstName, order.lastName].filter(Boolean).join(' ') || order.contactName || '-'
    );
    const channel = normalizeThai(order.channel || '-');
    const phone = normalizeThai(order.phone || '-');

    let orderKind = '-';
    if (order.isDiyBuild) {
      orderKind = `จัดสเปกเอง DIY (${order.diyComponents?.length || 0} ชิ้น)`;
    } else if (order.isSeparateItem) {
      const count = order.separateItems?.length || (order.productName ? 1 : 0);
      const firstProd = order.separateItems?.[0]?.productName || order.productName || '';
      const shortProd = firstProd.length > 28 ? firstProd.slice(0, 28) + '…' : firstProd;
      orderKind = `สินค้าแยกชิ้น (${count} รายการ)${shortProd ? ` — ${shortProd}` : ''}`;
    } else {
      const extras = [];
      if (order.upgrades?.length) extras.push(`อัพเกรด ${order.upgrades.length}`);
      if (order.addonItems?.length) extras.push(`ซื้อเพิ่ม ${order.addonItems.length}`);
      orderKind = `คอมเซ็ต ${order.setCode || '-'}${extras.length ? ` (${extras.join(', ')})` : ''}`;
    }
    if (order.shirtItem) {
      orderKind += ` +${order.shirtItem}`;
    }

    const totalText = order.totalAmount ? `฿${order.totalAmount}` : '-';
    const payDetail = order.codAmount && order.codAmount !== '0'
      ? `มัดจำ ฿${order.depositAmount || '0'} / ปลายทาง ฿${order.codAmount}`
      : (order.depositAmount ? `โอน/มัดจำ ฿${order.depositAmount}` : '-');
    const vatText = order.vat?.hasVat
      ? (order.vat.isJuristic ? `นิติบุคคล (${order.vat.companyName || order.vat.taxId || 'VAT'})` : `บุคคลธรรมดา (${order.vat.firstName || order.vat.taxId || 'VAT'})`)
      : 'ไม่ขอใบกำกับภาษี';
    const copiedAt = (order.savedAt && formatTime(order.savedAt)) || '-';

    const rows = [
      ['ช่องทาง', channel],
      ['ลูกค้า', fullName],
      ['เบอร์โทร', phone],
      ...(order.sbCode ? [['สเปค Admeta', order.sbCode]] : []),
      ['รายการ', normalizeThai(orderKind)],
      ['ยอดรวมสุทธิ', normalizeThai(totalText)],
      ['การชำระเงิน', normalizeThai(payDetail)],
      ['VAT', normalizeThai(vatText)],
      ['Copy เมื่อ', copiedAt]
    ];

    orderSummary.innerHTML = rows
      .map(([label, val]) =>
        `<div class="order-row"><span class="order-label">${escapeHtml(label)}</span><span class="order-val">${escapeHtml(val)}</span></div>`
      )
      .join('');
  }

  function renderCompletedCount(completedMap) {
    const map = completedMap && typeof completedMap === 'object' ? completedMap : {};
    const count = Object.keys(map).length;
    if (completedCountEl) {
      completedCountEl.textContent = normalizeThai(`${count} รายการ`);
    }
    if (btnClearCompleted) {
      btnClearCompleted.disabled = count === 0;
    }
  }

  function renderSettings(rawSettings) {
    const saved = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
    if (optAdmetaLiveFocus) {
      optAdmetaLiveFocus.checked = saved.admetaLiveFocus !== undefined
        ? Boolean(saved.admetaLiveFocus)
        : DEFAULT_ERP_SETTINGS.admetaLiveFocus;
    }
    if (optAutoReturnAfterSave) {
      optAutoReturnAfterSave.checked = saved.autoReturnAfterSave !== undefined
        ? Boolean(saved.autoReturnAfterSave)
        : DEFAULT_ERP_SETTINGS.autoReturnAfterSave;
    }
    if (optEnableAdmetaPasteBtn) {
      optEnableAdmetaPasteBtn.checked = saved.enableAdmetaPasteBtn !== undefined
        ? Boolean(saved.enableAdmetaPasteBtn)
        : DEFAULT_ERP_SETTINGS.enableAdmetaPasteBtn;
    }
    if (optEnableShippingForm) {
      optEnableShippingForm.checked = saved.enableShippingForm !== undefined
        ? Boolean(saved.enableShippingForm)
        : DEFAULT_ERP_SETTINGS.enableShippingForm;
    }
    if (optEnableBubbleHoverPill) {
      optEnableBubbleHoverPill.checked = saved.enableBubbleHoverPill !== undefined
        ? Boolean(saved.enableBubbleHoverPill)
        : DEFAULT_ERP_SETTINGS.enableBubbleHoverPill;
    }
  }

  function saveSettings() {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    const settingsKey = STORAGE_KEYS.ERP_SETTINGS || 'erpSettings';
    chrome.storage.local.set({
      [settingsKey]: {
        admetaLiveFocus: Boolean(optAdmetaLiveFocus?.checked),
        autoReturnAfterSave: Boolean(optAutoReturnAfterSave?.checked),
        enableAdmetaPasteBtn: optEnableAdmetaPasteBtn ? Boolean(optEnableAdmetaPasteBtn.checked) : true,
        enableShippingForm: optEnableShippingForm ? Boolean(optEnableShippingForm.checked) : true,
        enableBubbleHoverPill: optEnableBubbleHoverPill ? Boolean(optEnableBubbleHoverPill.checked) : true
      }
    });
  }

  if (optAdmetaLiveFocus) optAdmetaLiveFocus.addEventListener('change', saveSettings);
  if (optAutoReturnAfterSave) optAutoReturnAfterSave.addEventListener('change', saveSettings);
  if (optEnableAdmetaPasteBtn) optEnableAdmetaPasteBtn.addEventListener('change', saveSettings);
  if (optEnableShippingForm) optEnableShippingForm.addEventListener('change', saveSettings);
  if (optEnableBubbleHoverPill) optEnableBubbleHoverPill.addEventListener('change', saveSettings);

  function loadPopupState() {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    const settingsKey = STORAGE_KEYS.ERP_SETTINGS || 'erpSettings';
    chrome.storage.local.get(
      [
        STORAGE_KEYS.LATEST_CHAT_ORDER,
        STORAGE_KEYS.AUTO_PASTE_STATUS,
        STORAGE_KEYS.COMPLETED_ORDERS_MAP,
        settingsKey
      ],
      (res) => {
        renderOrderSummary(res?.[STORAGE_KEYS.LATEST_CHAT_ORDER] || null);
        renderStatus(res?.[STORAGE_KEYS.AUTO_PASTE_STATUS] || null);
        renderCompletedCount(res?.[STORAGE_KEYS.COMPLETED_ORDERS_MAP] || {});
        renderSettings(res?.[settingsKey]);
      }
    );
  }

  if (btnRepaste) {
    btnRepaste.addEventListener('click', () => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
      chrome.storage.local.get([STORAGE_KEYS.LATEST_CHAT_ORDER], (res) => {
        const order = res?.[STORAGE_KEYS.LATEST_CHAT_ORDER];
        if (!order) {
          renderStatus({
            state: 'error',
            customerName: '',
            updatedAt: Date.now()
          });
          return;
        }

        const requestId = `popup-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const fingerprint = order.fingerprint || buildOrderFingerprint(order);
        const customerName = normalizeThai(order.firstName || order.contactName || '');

        chrome.storage.local.set(
          {
            [STORAGE_KEYS.PENDING_AUTO_PASTE]: {
              requestId,
              createdAt: Date.now(),
              fingerprint
            },
            [STORAGE_KEYS.AUTO_PASTE_STATUS]: {
              requestId,
              state: 'queued',
              customerName,
              fingerprint,
              warnings: [],
              updatedAt: Date.now()
            }
          },
          () => {
            renderStatus({
              requestId,
              state: 'queued',
              customerName,
              updatedAt: Date.now()
            });
          }
        );
      });
    });
  }

  if (btnClearCompleted) {
    btnClearCompleted.addEventListener('click', () => {
      if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
      chrome.storage.local.set({ [STORAGE_KEYS.COMPLETED_ORDERS_MAP]: {} }, () => {
        renderCompletedCount({});
        if (statusBox) {
          statusBox.className = 'status-box info';
          statusBox.textContent = normalizeThai('ล้างประวัติออเดอร์ที่ทำแล้ว (✓) เรียบร้อยแล้ว');
        }
      });
    });
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (Object.prototype.hasOwnProperty.call(changes, STORAGE_KEYS.LATEST_CHAT_ORDER)) {
        renderOrderSummary(changes[STORAGE_KEYS.LATEST_CHAT_ORDER].newValue || null);
      }
      if (Object.prototype.hasOwnProperty.call(changes, STORAGE_KEYS.AUTO_PASTE_STATUS)) {
        renderStatus(changes[STORAGE_KEYS.AUTO_PASTE_STATUS].newValue || null);
      }
      if (Object.prototype.hasOwnProperty.call(changes, STORAGE_KEYS.COMPLETED_ORDERS_MAP)) {
        renderCompletedCount(changes[STORAGE_KEYS.COMPLETED_ORDERS_MAP].newValue || {});
      }
      const settingsKey = STORAGE_KEYS.ERP_SETTINGS || 'erpSettings';
      if (Object.prototype.hasOwnProperty.call(changes, settingsKey)) {
        renderSettings(changes[settingsKey].newValue);
      }
    });
  }

  loadPopupState();
})();
