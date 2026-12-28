// ==================== Background Auto Update Badge Checker (Option A: Red "NEW" Badge) ====================
(function () {
  'use strict';

  const VERSION_URL = 'https://raw.githubusercontent.com/Acozih/one-click-extensions/main/version.json';
  const ALARM_NAME = 'ocUpdateBadgeCheck';
  const CACHE_KEY = 'ocBgUpdateBadgeCache';
  const CHECK_INTERVAL_MIN = 30;
  const MIN_FETCH_GAP_MS = 15 * 60 * 1000;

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

  function applyBadge(hasUpdate, manifestName, localVersion, remoteVersion) {
    if (!chrome.action) return;
    try {
      if (hasUpdate) {
        chrome.action.setBadgeText({ text: 'NEW' });
        chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
        if (typeof chrome.action.setBadgeTextColor === 'function') {
          chrome.action.setBadgeTextColor({ color: '#ffffff' });
        }
        chrome.action.setTitle({
          title: `${manifestName} — มีอัปเดตใหม่ v${remoteVersion} (ของเครื่อง v${localVersion}) รัน update.bat แล้วกด Reload`
        });
      } else {
        chrome.action.setBadgeText({ text: '' });
        chrome.action.setTitle({
          title: `${manifestName} (v${localVersion})`
        });
      }
    } catch (_) {}
  }

  async function checkForUpdate(force = false) {
    if (typeof chrome === 'undefined' || !chrome.runtime?.getManifest) return;
    const manifest = chrome.runtime.getManifest();
    const localVersion = String(manifest?.version || '0.0.0');
    const manifestName = String(manifest?.name || 'One Click Extension');

    if (!force && chrome.storage?.local) {
      try {
        const stored = await chrome.storage.local.get(CACHE_KEY);
        const cache = stored?.[CACHE_KEY];
        if (
          cache &&
          cache.localVersion === localVersion &&
          Date.now() - (cache.checkedAt || 0) < MIN_FETCH_GAP_MS
        ) {
          applyBadge(Boolean(cache.hasUpdate), manifestName, localVersion, cache.remoteVersion || localVersion);
          return;
        }
      } catch (_) {}
    }

    try {
      const resp = await fetch(`${VERSION_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) return;
      const data = await resp.json();
      const versions = data && typeof data.versions === 'object' ? data.versions : data;
      const key = resolveVersionKey(manifestName, versions);
      const remoteVersion = key ? String(versions[key] || '') : '';
      if (!remoteVersion) return;

      const hasUpdate = compareVersions(remoteVersion, localVersion) > 0;
      applyBadge(hasUpdate, manifestName, localVersion, remoteVersion);

      if (chrome.storage?.local) {
        try {
          await chrome.storage.local.set({
            [CACHE_KEY]: {
              checkedAt: Date.now(),
              localVersion,
              remoteVersion,
              hasUpdate
            }
          });
        } catch (_) {}
      }
    } catch (_) {}
  }

  function ensureAlarm() {
    if (chrome.alarms) {
      try {
        chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MIN });
      } catch (_) {}
    }
  }

  if (chrome.runtime?.onInstalled) {
    chrome.runtime.onInstalled.addListener(() => {
      ensureAlarm();
      checkForUpdate(true);
    });
  }
  if (chrome.runtime?.onStartup) {
    chrome.runtime.onStartup.addListener(() => {
      ensureAlarm();
      checkForUpdate(true);
    });
  }
  if (chrome.alarms?.onAlarm) {
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm?.name === ALARM_NAME) {
        checkForUpdate(false);
      }
    });
  }

  ensureAlarm();
  checkForUpdate(false);
})();
