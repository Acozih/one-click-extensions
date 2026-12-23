(function () {
  'use strict';

  const VERSION_URL = 'https://raw.githubusercontent.com/Acozih/one-click-extensions/main/version.json';
  const CACHE_KEY = 'ocUpdateCheckCache';
  const CACHE_TTL_MS = 30 * 60 * 1000; // 30 นาที

  function compareVersions(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const va = pa[i] || 0;
      const vb = pb[i] || 0;
      if (va > vb) return 1;
      if (va < vb) return -1;
    }
    return 0;
  }

  function resolveVersionKey(manifestName, versions) {
    if (!versions || typeof versions !== 'object') return '';
    if (versions[manifestName]) return manifestName;
    const low = String(manifestName || '').toLowerCase();
    for (const key of Object.keys(versions)) {
      if (low.includes(key.toLowerCase())) return key;
    }
    return '';
  }

  function ensureBarElement() {
    let bar = document.getElementById('oc-update-checker-bar');
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'oc-update-checker-bar';
    bar.style.cssText =
      'margin:10px 0 0;padding:8px 10px;border-radius:8px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:11.5px;line-height:1.45;border:1px solid #e2e8f0;background:#f8fafc;color:#475569;';
    document.body.appendChild(bar);
    return bar;
  }

  function renderState(bar, state, onRecheck) {
    bar.textContent = '';

    const topRow = document.createElement('div');
    topRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';

    const msgSpan = document.createElement('span');
    msgSpan.style.cssText = 'font-weight:600;';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText =
      'border:1px solid #cbd5e1;background:#ffffff;color:#334155;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:600;cursor:pointer;flex-shrink:0;';

    if (state.status === 'loading') {
      bar.style.background = '#f8fafc';
      bar.style.borderColor = '#e2e8f0';
      bar.style.color = '#64748b';
      msgSpan.textContent = 'กำลังเช็กอัปเดตจาก GitHub...';
      topRow.appendChild(msgSpan);
      bar.appendChild(topRow);
      return;
    }

    if (state.status === 'update') {
      bar.style.background = '#fffbeb';
      bar.style.borderColor = '#f59e0b';
      bar.style.color = '#92400e';
      msgSpan.textContent = `มีอัปเดตใหม่ v${state.remoteVersion} (ของเครื่อง v${state.localVersion})`;
      btn.textContent = 'เช็กใหม่';
      btn.onclick = () => onRecheck(true);
      topRow.appendChild(msgSpan);
      topRow.appendChild(btn);
      bar.appendChild(topRow);

      if (state.summary) {
        const sumEl = document.createElement('div');
        sumEl.style.cssText = 'margin-top:4px;font-size:11px;color:#78350f;';
        sumEl.textContent = state.summary;
        bar.appendChild(sumEl);
      }

      const hintEl = document.createElement('div');
      hintEl.style.cssText = 'margin-top:4px;font-size:11px;font-weight:600;color:#b45309;';
      hintEl.textContent = 'รันไฟล์ update.bat แล้วกด Reload (↺) ในหน้าส่วนขยาย';
      bar.appendChild(hintEl);
      return;
    }

    if (state.status === 'latest') {
      bar.style.background = '#f0fdf4';
      bar.style.borderColor = '#bbf7d0';
      bar.style.color = '#166534';
      msgSpan.textContent = `✓ เวอร์ชันล่าสุดแล้ว (v${state.localVersion})`;
      btn.textContent = 'เช็กอัปเดต';
      btn.onclick = () => onRecheck(true);
      topRow.appendChild(msgSpan);
      topRow.appendChild(btn);
      bar.appendChild(topRow);
      return;
    }

    bar.style.background = '#f8fafc';
    bar.style.borderColor = '#e2e8f0';
    bar.style.color = '#64748b';
    msgSpan.textContent = 'เช็กอัปเดตไม่สำเร็จ';
    btn.textContent = 'ลองใหม่';
    btn.onclick = () => onRecheck(true);
    topRow.appendChild(msgSpan);
    topRow.appendChild(btn);
    bar.appendChild(topRow);
  }

  async function runCheck(force = false) {
    if (typeof chrome === 'undefined' || !chrome.runtime?.getManifest) return;
    const manifest = chrome.runtime.getManifest();
    const localVersion = String(manifest?.version || '0.0.0');
    const manifestName = String(manifest?.name || '');
    const bar = ensureBarElement();

    if (!force && chrome.storage?.local) {
      try {
        const res = await chrome.storage.local.get(CACHE_KEY);
        const cached = res && res[CACHE_KEY];
        if (cached && cached.checkedAt && (Date.now() - cached.checkedAt) < CACHE_TTL_MS && cached.data) {
          applyRemoteData(bar, manifestName, localVersion, cached.data);
          return;
        }
      } catch (_) {}
    }

    renderState(bar, { status: 'loading' }, runCheck);

    try {
      const resp = await fetch(`${VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (chrome.storage?.local) {
        chrome.storage.local.set({ [CACHE_KEY]: { checkedAt: Date.now(), data } }).catch?.(() => {});
      }
      applyRemoteData(bar, manifestName, localVersion, data);
    } catch (_) {
      renderState(bar, { status: 'error', localVersion }, runCheck);
    }
  }

  function applyRemoteData(bar, manifestName, localVersion, data) {
    const key = resolveVersionKey(manifestName, data?.versions);
    const remoteVersion = key ? String(data.versions[key] || '') : '';
    if (remoteVersion && compareVersions(remoteVersion, localVersion) > 0) {
      renderState(bar, {
        status: 'update',
        localVersion,
        remoteVersion,
        summary: String(data?.summary || '').trim()
      }, runCheck);
    } else {
      renderState(bar, { status: 'latest', localVersion }, runCheck);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => runCheck(false), { once: true });
  } else {
    runCheck(false);
  }
})();
