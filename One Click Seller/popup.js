const OLD_PLACEHOLDER_URL = 'https://ihavecpu.com/search?q={query}';

const DEFAULTS = {
  searchUrl: 'https://ihavecpu.com/product/search/{query}',
  showSearchBtn: true,
  stripBrandPrefix: true,
  hoverOnlyBar: true,
  showZaapiCaseDock: true,
  showAdmetaCopySpecBtn: true
};

const settingsForm = document.getElementById('settingsForm');
const searchUrlInput = document.getElementById('searchUrl');
const showSearchBtnInput = document.getElementById('showSearchBtn');
const stripBrandPrefixInput = document.getElementById('stripBrandPrefix');
const hoverOnlyBarInput = document.getElementById('hoverOnlyBar');
const showZaapiCaseDockInput = document.getElementById('showZaapiCaseDock');
const showAdmetaCopySpecBtnInput = document.getElementById('showAdmetaCopySpecBtn');
const saveBtn = document.getElementById('saveBtn');
const statusEl = document.getElementById('status');

let isLoaded = false;
let statusTimer = null;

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
  showSearchBtnInput.checked = Boolean(items.showSearchBtn);
  stripBrandPrefixInput.checked = Boolean(items.stripBrandPrefix);
  hoverOnlyBarInput.checked = items.hoverOnlyBar !== false;
  showZaapiCaseDockInput.checked = items.showZaapiCaseDock !== false;
  showAdmetaCopySpecBtnInput.checked = items.showAdmetaCopySpecBtn !== false;
}

saveBtn.disabled = true;

chrome.storage.sync.get(DEFAULTS, (items) => {
  if (chrome.runtime.lastError || !items) {
    applySettingsToForm(DEFAULTS);
    showStatus('ไม่สามารถโหลดการตั้งค่าได้ ใช้ค่าเริ่มต้นแทน', true, 4000);
  } else {
    applySettingsToForm(items);
  }
  isLoaded = true;
  saveBtn.disabled = false;
});

settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!isLoaded) return;

  const raw = searchUrlInput.value.trim();
  const url = raw || DEFAULTS.searchUrl;

  if (!isValidHttpUrl(url)) {
    showStatus('กรุณาใส่ลิงก์ที่ขึ้นต้นด้วย http:// หรือ https:// ที่ถูกต้อง', true, 4000);
    searchUrlInput.focus();
    return;
  }

  searchUrlInput.value = url;
  saveBtn.disabled = true;

  chrome.storage.sync.set(
    {
      searchUrl: url,
      showSearchBtn: showSearchBtnInput.checked,
      stripBrandPrefix: stripBrandPrefixInput.checked,
      hoverOnlyBar: hoverOnlyBarInput.checked,
      showZaapiCaseDock: showZaapiCaseDockInput.checked,
      showAdmetaCopySpecBtn: showAdmetaCopySpecBtnInput.checked
    },
    () => {
      saveBtn.disabled = false;
      if (chrome.runtime.lastError) {
        showStatus('บันทึกการตั้งค่าไม่สำเร็จ กรุณาลองใหม่อีกครั้ง', true, 4000);
        return;
      }
      showStatus('บันทึกเรียบร้อย ✓ (รีเฟรชหน้าแชทเพื่ออัปเดต)', false, 2500);
    }
  );
});
