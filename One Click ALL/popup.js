(function () {
  'use strict';

  const DEFAULT_SETTINGS = {
    liveFocus: true,
    autoReturnAfterSave: true,
    soundEnabled: true,
    checkPresetStockWithoutSb: true
  };

  const liveFocusEl = document.getElementById('opt-live-focus');
  const autoReturnEl = document.getElementById('opt-auto-return');
  const soundEnabledEl = document.getElementById('opt-sound-enabled');
  const checkPresetStockEl = document.getElementById('opt-check-preset-stock');
  const testSoundBtn = document.getElementById('btn-test-sound');
  const historyListEl = document.getElementById('history-list');
  const historyCountEl = document.getElementById('history-count');
  const clearBtn = document.getElementById('btn-clear-history');
  const toastEl = document.getElementById('toast-msg');
  const versionEl = document.getElementById('ext-version');

  try {
    const manifest = chrome.runtime.getManifest();
    if (manifest?.version && versionEl) {
      versionEl.textContent = `v${manifest.version}`;
    }
  } catch (_) {}

  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.style.display = 'block';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.style.display = 'none';
    }, 1800);
  }

  function formatRelativeTime(ts) {
    if (!ts) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'เมื่อสักครู่';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} ชม.ที่แล้ว`;
    return `${Math.floor(diffHr / 24)} วันที่แล้ว`;
  }

  function getChannelClass(ch) {
    const low = String(ch || '').toLowerCase();
    if (low.includes('shopee')) return 'pill-shopee';
    if (low.includes('lazada')) return 'pill-lazada';
    if (low.includes('tiktok')) return 'pill-tiktok';
    return 'pill-other';
  }

  async function loadSettings() {
    const data = await chrome.storage.local.get('ocSettings');
    const saved = data?.ocSettings && typeof data.ocSettings === 'object' ? data.ocSettings : {};
    liveFocusEl.checked = saved.liveFocus !== undefined ? Boolean(saved.liveFocus) : DEFAULT_SETTINGS.liveFocus;
    autoReturnEl.checked = saved.autoReturnAfterSave !== undefined ? Boolean(saved.autoReturnAfterSave) : DEFAULT_SETTINGS.autoReturnAfterSave;
    soundEnabledEl.checked = saved.soundEnabled !== undefined ? Boolean(saved.soundEnabled) : DEFAULT_SETTINGS.soundEnabled;
    if (checkPresetStockEl) {
      checkPresetStockEl.checked = saved.checkPresetStockWithoutSb !== undefined
        ? Boolean(saved.checkPresetStockWithoutSb)
        : DEFAULT_SETTINGS.checkPresetStockWithoutSb;
    }
  }

  async function saveSettings() {
    await chrome.storage.local.set({
      ocSettings: {
        liveFocus: Boolean(liveFocusEl.checked),
        autoReturnAfterSave: Boolean(autoReturnEl.checked),
        soundEnabled: Boolean(soundEnabledEl.checked),
        checkPresetStockWithoutSb: checkPresetStockEl ? Boolean(checkPresetStockEl.checked) : true
      }
    });
    showToast('บันทึกการตั้งค่าแล้ว');
  }

  function playTestChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      const playTone = (freq, start, dur) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + start);
        gain.gain.setValueAtTime(0.0001, now + start);
        gain.gain.exponentialRampToValueAtTime(0.14, now + start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + start);
        osc.stop(now + start + dur + 0.02);
      };
      playTone(1046.5, 0, 0.14);
      playTone(1318.5, 0.11, 0.22);
      setTimeout(() => ctx.close().catch(() => {}), 600);
    } catch (_) {}
  }

  async function renderHistory() {
    const data = await chrome.storage.local.get(['recentSentOrders', 'oneClickJobStates']);
    const recent = Array.isArray(data.recentSentOrders) ? data.recentSentOrders : [];
    const states = data.oneClickJobStates && typeof data.oneClickJobStates === 'object' ? data.oneClickJobStates : {};

    historyCountEl.textContent = `ออเดอร์ล่าสุด 24 ชม. (${recent.length})`;
    historyListEl.innerHTML = '';

    if (recent.length === 0) {
      historyListEl.innerHTML = '<div class="empty">ยังไม่มีประวัติออเดอร์ที่ส่งใน 24 ชม.</div>';
      return;
    }

    for (const item of recent.slice(0, 30)) {
      if (!item || !item.orderId) continue;
      const st = states[item.orderId];
      const row = document.createElement('div');
      row.className = 'history-item';

      const left = document.createElement('div');
      left.className = 'history-left';

      const pill = document.createElement('span');
      pill.className = `pill ${getChannelClass(item.channel)}`;
      pill.textContent = item.channel || 'Order';

      const oid = document.createElement('span');
      oid.className = 'order-id';
      oid.textContent = item.orderId;
      oid.title = st?.message ? `${item.orderId} — ${st.message}` : item.orderId;

      left.appendChild(pill);
      left.appendChild(oid);

      const time = document.createElement('span');
      time.className = 'time-text';
      time.textContent = formatRelativeTime(item.sentAt);

      row.appendChild(left);
      row.appendChild(time);
      historyListEl.appendChild(row);
    }
  }

  liveFocusEl.addEventListener('change', saveSettings);
  autoReturnEl.addEventListener('change', saveSettings);
  soundEnabledEl.addEventListener('change', saveSettings);
  if (checkPresetStockEl) {
    checkPresetStockEl.addEventListener('change', saveSettings);
  }
  if (testSoundBtn) {
    testSoundBtn.addEventListener('click', (e) => {
      e.preventDefault();
      playTestChime();
    });
  }
  clearBtn.addEventListener('click', async () => {
    await chrome.storage.local.remove(['recentSentOrders', 'oneClickJobStates']);
    await renderHistory();
    showToast('ล้างประวัติและสถานะปุ่มทั้งหมดแล้ว');
  });

  loadSettings();
  renderHistory();
})();
