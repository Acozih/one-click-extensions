const OLD_PLACEHOLDER_URL = 'https://ihavecpu.com/search?q={query}';
const CACHE_STORAGE_KEY = 'admetaCaseLinkCache';
const CACHE_TTL_STORAGE_KEY = 'admetaCaseCacheTtlDays';
const CASE_MSG_TEMPLATE_STORAGE_KEY = 'admetaCaseMessageTemplate';
const ALLOWED_TTL_DAYS = [1, 3, 7];

const STANDARD_CASE_MESSAGE_TEMPLATE = [
  '*เลือกเคสคอมของคุณ*',
  '',
  'กดดูรูปเคสทั้งหมด > {url}',
  '',
  '1. กดเลือกเคสที่ชอบ',
  '2. กด "คัดลอกข้อความ"',
  '3. กลับมาวางส่งในแชทนี้ได้เลยครับ',
  '',
  'เคสที่ขึ้นว่า "ฟรีในเซ็ต" = เปลี่ยนได้ฟรี',
  'เคสที่ขึ้นว่า "บวกเพิ่ม" = จ่ายเพิ่มตามราคาที่แสดง',
  '',
  'ชุดของคุณ: {code}',
  'เคสเดิมในเซ็ต: {case}',
  '',
  'แอดมินจะยืนยันราคาและสต็อกอีกครั้งก่อนชำระเงินครับ'
].join('\n');

const TOOLBAR_TOGGLE_KEYS = [
  'showCodeBtn',
  'showFullBtn',
  'showSearchBtn',
  'showAdmetaBtn',
  'showCaseBtn',
  'showViewFullBtn'
];

const DEFAULTS = {
  searchUrl: 'https://ihavecpu.com/product/search/{query}',
  showCodeBtn: true,
  showFullBtn: true,
  showSearchBtn: true,
  showAdmetaBtn: true,
  showCaseBtn: true,
  showViewFullBtn: true,
  stripBrandPrefix: true,
  hoverOnlyBar: true,
  showZaapiCaseDock: true,
  showAdmetaCopySpecBtn: true,
  admetaCaseBranch: '1',
  admetaCaseCacheTtlDays: 1,
  admetaCaseMessageTemplate: ''
};

const settingsForm = document.getElementById('settingsForm');
const searchUrlInput = document.getElementById('searchUrl');
const showCodeBtnInput = document.getElementById('showCodeBtn');
const showFullBtnInput = document.getElementById('showFullBtn');
const showSearchBtnInput = document.getElementById('showSearchBtn');
const showAdmetaBtnInput = document.getElementById('showAdmetaBtn');
const showCaseBtnInput = document.getElementById('showCaseBtn');
const showViewFullBtnInput = document.getElementById('showViewFullBtn');
const stripBrandPrefixInput = document.getElementById('stripBrandPrefix');
const hoverOnlyBarInput = document.getElementById('hoverOnlyBar');
const showZaapiCaseDockInput = document.getElementById('showZaapiCaseDock');
const showAdmetaCopySpecBtnInput = document.getElementById('showAdmetaCopySpecBtn');
const admetaCaseBranchSelect = document.getElementById('admetaCaseBranch');
const admetaCaseCacheTtlSelect = document.getElementById('admetaCaseCacheTtlDays');
const cacheReadoutEl = document.getElementById('cacheReadout');
const clearCacheBtn = document.getElementById('clearCacheBtn');
const admetaCaseMsgTplInput = document.getElementById('admetaCaseMsgTpl');
const caseMsgTplBadgeEl = document.getElementById('caseMsgTplBadge');
const loadStandardCaseTplBtn = document.getElementById('loadStandardCaseTplBtn');
const resetCaseTplBtn = document.getElementById('resetCaseTplBtn');
const caseTplChipButtons = document.querySelectorAll('.case-tpl-chip[data-token]');
const saveBtn = document.getElementById('saveBtn');
const statusEl = document.getElementById('status');

const toolbarToggleInputs = {
  showCodeBtn: showCodeBtnInput,
  showFullBtn: showFullBtnInput,
  showSearchBtn: showSearchBtnInput,
  showAdmetaBtn: showAdmetaBtnInput,
  showCaseBtn: showCaseBtnInput,
  showViewFullBtn: showViewFullBtnInput
};

let isLoaded = false;
let statusTimer = null;

function normalizeTtlDays(raw) {
  const n = Number(raw);
  return ALLOWED_TTL_DAYS.includes(n) ? n : DEFAULTS.admetaCaseCacheTtlDays;
}

function showStatus(message, isError = false, duration = 2500) {
  if (statusTimer !== null) {
    clearTimeout(statusTimer);
    statusTimer = null;
  }
  statusEl.textContent = message;
  statusEl.classList.toggle('error', isError);
  if (duration > 0) {
    statusTimer = setTimeout(() => {
      statusEl.textContent = '';
      statusEl.classList.remove('error');
      statusTimer = null;
    }, duration);
  }
}

function isValidHttpUrl(rawUrl) {
  try {
    const testUrl = rawUrl.replace(/\{query\}/g, 'test');
    const parsed = new URL(testUrl);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function setBranchSelectValue(branchId) {
  const val = String(branchId || DEFAULTS.admetaCaseBranch);
  const exists = Array.from(admetaCaseBranchSelect.options).some((opt) => opt.value === val);
  if (!exists) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = `สาขา ${val}`;
    admetaCaseBranchSelect.appendChild(opt);
  }
  admetaCaseBranchSelect.value = val;
}

function setCacheTtlSelectValue(ttlDays) {
  if (!admetaCaseCacheTtlSelect) return;
  admetaCaseCacheTtlSelect.value = String(normalizeTtlDays(ttlDays));
}

function updateCaseMsgTplBadge() {
  if (!caseMsgTplBadgeEl || !admetaCaseMsgTplInput) return;
  const hasCustom = Boolean(admetaCaseMsgTplInput.value.trim());
  caseMsgTplBadgeEl.textContent = hasCustom ? 'กำหนดเอง' : 'ค่าเริ่มต้นจาก Admeta';
  caseMsgTplBadgeEl.classList.toggle('is-custom', hasCustom);
}

function insertTokenAtCursor(textarea, token) {
  if (!textarea || !token) return;
  const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
  const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : start;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  textarea.value = `${before}${token}${after}`;
  const nextPos = start + token.length;
  textarea.focus();
  textarea.setSelectionRange(nextPos, nextPos);
  updateCaseMsgTplBadge();
}

function persistCaseSetting(patch, onDone) {
  let pending = 0;
  const finishOne = () => {
    pending -= 1;
    if (pending <= 0 && typeof onDone === 'function') {
      onDone();
    }
  };
  if (chrome.storage?.sync) pending += 1;
  if (chrome.storage?.local) pending += 1;
  if (pending === 0) {
    if (typeof onDone === 'function') onDone();
    return;
  }
  if (chrome.storage?.sync) {
    chrome.storage.sync.set(patch, finishOne);
  }
  if (chrome.storage?.local) {
    chrome.storage.local.set(patch, finishOne);
  }
}

function refreshCacheReadout() {
  const fallbackTtl = normalizeTtlDays(admetaCaseCacheTtlSelect?.value);
  if (!chrome.runtime?.sendMessage) {
    cacheReadoutEl.textContent = `แคชไว้ 0 เซ็ต · อายุ ${fallbackTtl} วัน`;
    clearCacheBtn.disabled = true;
    return;
  }
  chrome.runtime.sendMessage({ type: 'ADMETA_CASE_LINK_CACHE_LIST' }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) {
      cacheReadoutEl.textContent = `แคชไว้ 0 เซ็ต · อายุ ${fallbackTtl} วัน`;
      clearCacheBtn.disabled = true;
      return;
    }
    const count = typeof res.count === 'number' ? res.count : (Array.isArray(res.items) ? res.items.length : 0);
    const ttlDays = normalizeTtlDays(res.ttlDays ?? fallbackTtl);
    cacheReadoutEl.textContent = `แคชไว้ ${count} เซ็ต · อายุ ${ttlDays} วัน`;
    clearCacheBtn.disabled = count === 0;
  });
}

function applySettingsToForm(items) {
  let url = items.searchUrl || DEFAULTS.searchUrl;
  if (url === OLD_PLACEHOLDER_URL) {
    url = DEFAULTS.searchUrl;
    chrome.storage.sync.set({ searchUrl: DEFAULTS.searchUrl }, () => {
      if (chrome.runtime.lastError) {
        console.warn('One Click Seller: failed to persist migrated searchUrl:', chrome.runtime.lastError.message);
      }
    });
  } else if (!isValidHttpUrl(url)) {
    url = DEFAULTS.searchUrl;
  }

  searchUrlInput.value = url;
  for (const key of TOOLBAR_TOGGLE_KEYS) {
    if (toolbarToggleInputs[key]) {
      toolbarToggleInputs[key].checked = items[key] !== false;
    }
  }
  stripBrandPrefixInput.checked = Boolean(items.stripBrandPrefix);
  hoverOnlyBarInput.checked = items.hoverOnlyBar !== false;
  showZaapiCaseDockInput.checked = items.showZaapiCaseDock !== false;
  showAdmetaCopySpecBtnInput.checked = items.showAdmetaCopySpecBtn !== false;
  setBranchSelectValue(items.admetaCaseBranch || DEFAULTS.admetaCaseBranch);
  setCacheTtlSelectValue(items[CACHE_TTL_STORAGE_KEY]);
  if (admetaCaseMsgTplInput) {
    admetaCaseMsgTplInput.value = typeof items[CASE_MSG_TEMPLATE_STORAGE_KEY] === 'string'
      ? items[CASE_MSG_TEMPLATE_STORAGE_KEY]
      : '';
    updateCaseMsgTplBadge();
  }
}

function loadSettings() {
  saveBtn.disabled = true;
  const syncKeys = Object.keys(DEFAULTS);

  chrome.storage.sync.get(syncKeys, (syncItems) => {
    const syncFailed = Boolean(chrome.runtime.lastError || !syncItems);
    const merged = { ...DEFAULTS, ...(syncFailed ? {} : syncItems) };
    const missingBranch = syncFailed || syncItems.admetaCaseBranch === undefined;
    const missingTtl = syncFailed || syncItems[CACHE_TTL_STORAGE_KEY] === undefined;
    const missingMsgTpl = syncFailed || syncItems[CASE_MSG_TEMPLATE_STORAGE_KEY] === undefined;
    const needLocalFallback = missingBranch || missingTtl || missingMsgTpl;

    const finish = (finalItems) => {
      applySettingsToForm(finalItems);
      if (syncFailed) {
        showStatus('ไม่สามารถโหลดการตั้งค่าได้ ใช้ค่าเริ่มต้นแทน', true, 4000);
      }
      isLoaded = true;
      saveBtn.disabled = false;
      refreshCacheReadout();
    };

    if (needLocalFallback && chrome.storage?.local) {
      chrome.storage.local.get(
        ['admetaCaseBranch', CACHE_TTL_STORAGE_KEY, CASE_MSG_TEMPLATE_STORAGE_KEY],
        (localItems) => {
          if (!chrome.runtime.lastError && localItems) {
            if (missingBranch && localItems.admetaCaseBranch) {
              merged.admetaCaseBranch = localItems.admetaCaseBranch;
            }
            if (missingTtl && localItems[CACHE_TTL_STORAGE_KEY] !== undefined) {
              merged[CACHE_TTL_STORAGE_KEY] = normalizeTtlDays(localItems[CACHE_TTL_STORAGE_KEY]);
            }
            if (missingMsgTpl && typeof localItems[CASE_MSG_TEMPLATE_STORAGE_KEY] === 'string') {
              merged[CASE_MSG_TEMPLATE_STORAGE_KEY] = localItems[CASE_MSG_TEMPLATE_STORAGE_KEY];
            }
          }
          finish(merged);
        }
      );
    } else {
      finish(merged);
    }
  });
}

loadSettings();
refreshCacheReadout();

if (chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[CACHE_STORAGE_KEY]) {
      refreshCacheReadout();
    }
    if ((area === 'sync' || area === 'local') && changes[CACHE_TTL_STORAGE_KEY]) {
      setCacheTtlSelectValue(changes[CACHE_TTL_STORAGE_KEY].newValue);
      refreshCacheReadout();
    }
    if ((area === 'sync' || area === 'local') && changes[CASE_MSG_TEMPLATE_STORAGE_KEY]) {
      if (admetaCaseMsgTplInput && document.activeElement !== admetaCaseMsgTplInput) {
        admetaCaseMsgTplInput.value = typeof changes[CASE_MSG_TEMPLATE_STORAGE_KEY].newValue === 'string'
          ? changes[CASE_MSG_TEMPLATE_STORAGE_KEY].newValue
          : '';
        updateCaseMsgTplBadge();
      }
    }
  });
}

for (const key of TOOLBAR_TOGGLE_KEYS) {
  const input = toolbarToggleInputs[key];
  if (!input) continue;
  input.addEventListener('change', () => {
    if (!isLoaded || !chrome.storage?.sync) return;
    chrome.storage.sync.set({ [key]: input.checked }, () => {
      if (chrome.runtime.lastError) {
        showStatus('ไม่สามารถบันทึกการแสดงผลปุ่มได้', true, 2500);
        return;
      }
      showStatus('อัปเดตปุ่มบนแถบสินค้าแล้ว', false, 1800);
    });
  });
}

admetaCaseBranchSelect.addEventListener('change', () => {
  if (!isLoaded) return;
  const branchId = admetaCaseBranchSelect.value || DEFAULTS.admetaCaseBranch;
  persistCaseSetting({ admetaCaseBranch: branchId });
  const selectedLabel = admetaCaseBranchSelect.options[admetaCaseBranchSelect.selectedIndex]?.textContent || branchId;
  showStatus(`บันทึกสาขาเริ่มต้นเป็น ${selectedLabel} แล้ว`, false, 2200);
});

if (admetaCaseCacheTtlSelect) {
  admetaCaseCacheTtlSelect.addEventListener('change', () => {
    if (!isLoaded) return;
    const ttlDays = normalizeTtlDays(admetaCaseCacheTtlSelect.value);
    persistCaseSetting({ [CACHE_TTL_STORAGE_KEY]: ttlDays }, () => {
      refreshCacheReadout();
    });
    showStatus(`บันทึกอายุแคชลิงก์เป็น ${ttlDays} วัน แล้ว`, false, 2200);
  });
}

if (admetaCaseMsgTplInput) {
  admetaCaseMsgTplInput.addEventListener('input', () => {
    updateCaseMsgTplBadge();
  });
  admetaCaseMsgTplInput.addEventListener('change', () => {
    if (!isLoaded) return;
    const tpl = admetaCaseMsgTplInput.value.trim() ? admetaCaseMsgTplInput.value : '';
    persistCaseSetting({ [CASE_MSG_TEMPLATE_STORAGE_KEY]: tpl }, () => {
      showStatus(
        tpl ? 'บันทึกข้อความส่งลิงก์เคสแบบกำหนดเองแล้ว' : 'เปลี่ยนกลับไปใช้ข้อความเดิมจาก Admeta แล้ว',
        false,
        2200
      );
    });
  });
}

for (const chip of caseTplChipButtons) {
  chip.addEventListener('click', () => {
    const token = chip.dataset.token || '';
    if (!token || !admetaCaseMsgTplInput) return;
    insertTokenAtCursor(admetaCaseMsgTplInput, token);
  });
}

if (loadStandardCaseTplBtn && admetaCaseMsgTplInput) {
  loadStandardCaseTplBtn.addEventListener('click', () => {
    admetaCaseMsgTplInput.value = STANDARD_CASE_MESSAGE_TEMPLATE;
    updateCaseMsgTplBadge();
    admetaCaseMsgTplInput.focus();
    if (isLoaded) {
      persistCaseSetting({ [CASE_MSG_TEMPLATE_STORAGE_KEY]: STANDARD_CASE_MESSAGE_TEMPLATE });
    }
    showStatus('โหลดแบบมาตรฐานแล้ว แก้ไขข้อความได้ตามต้องการ', false, 2200);
  });
}

if (resetCaseTplBtn && admetaCaseMsgTplInput) {
  resetCaseTplBtn.addEventListener('click', () => {
    admetaCaseMsgTplInput.value = '';
    updateCaseMsgTplBadge();
    if (isLoaded) {
      persistCaseSetting({ [CASE_MSG_TEMPLATE_STORAGE_KEY]: '' }, () => {
        showStatus('กลับไปใช้ข้อความเดิมจาก Admeta แล้ว', false, 2200);
      });
    }
  });
}

clearCacheBtn.addEventListener('click', () => {
  if (!chrome.runtime?.sendMessage) return;
  clearCacheBtn.disabled = true;
  chrome.runtime.sendMessage({ type: 'ADMETA_CASE_LINK_CACHE_CLEAR' }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) {
      showStatus('ไม่สามารถล้างแคชลิงก์เลือกเคสได้', true, 3000);
    } else {
      showStatus('ล้างแคชลิงก์เลือกเคสทั้งหมดเรียบร้อยแล้ว', false, 2500);
    }
    refreshCacheReadout();
  });
});

settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!isLoaded) return;

  const rawSearchUrl = searchUrlInput.value.trim();
  const searchUrl = rawSearchUrl || DEFAULTS.searchUrl;
  if (!isValidHttpUrl(searchUrl)) {
    showStatus('กรุณาใส่ลิงก์ค้นหาที่ขึ้นต้นด้วย http:// หรือ https:// ที่ถูกต้อง', true, 4000);
    searchUrlInput.focus();
    return;
  }

  const branchId = admetaCaseBranchSelect.value || DEFAULTS.admetaCaseBranch;
  const ttlDays = normalizeTtlDays(admetaCaseCacheTtlSelect?.value);
  const caseMsgTpl = admetaCaseMsgTplInput && admetaCaseMsgTplInput.value.trim()
    ? admetaCaseMsgTplInput.value
    : '';
  searchUrlInput.value = searchUrl;
  saveBtn.disabled = true;

  if (chrome.storage?.local) {
    chrome.storage.local.set({
      admetaCaseBranch: branchId,
      [CACHE_TTL_STORAGE_KEY]: ttlDays,
      [CASE_MSG_TEMPLATE_STORAGE_KEY]: caseMsgTpl
    });
  }

  chrome.storage.sync.set(
    {
      searchUrl,
      showCodeBtn: showCodeBtnInput.checked,
      showFullBtn: showFullBtnInput.checked,
      showSearchBtn: showSearchBtnInput.checked,
      showAdmetaBtn: showAdmetaBtnInput.checked,
      showCaseBtn: showCaseBtnInput.checked,
      showViewFullBtn: showViewFullBtnInput.checked,
      stripBrandPrefix: stripBrandPrefixInput.checked,
      hoverOnlyBar: hoverOnlyBarInput.checked,
      showZaapiCaseDock: showZaapiCaseDockInput.checked,
      showAdmetaCopySpecBtn: showAdmetaCopySpecBtnInput.checked,
      admetaCaseBranch: branchId,
      [CACHE_TTL_STORAGE_KEY]: ttlDays,
      [CASE_MSG_TEMPLATE_STORAGE_KEY]: caseMsgTpl
    },
    () => {
      saveBtn.disabled = false;
      if (chrome.runtime.lastError) {
        showStatus('บันทึกการตั้งค่าไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', true, 4000);
        return;
      }
      refreshCacheReadout();
      showStatus('บันทึกการตั้งค่าเรียบร้อยแล้ว', false, 2500);
    }
  );
});
