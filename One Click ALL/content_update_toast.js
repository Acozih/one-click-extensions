// ==================== In-Page Auto Update Toast (v1.0) ====================
(function () {
  'use strict';

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.top !== window) return;

  const CACHE_KEY = 'ocBgUpdateBadgeCache';
  const STACK_ID = 'oc-global-update-toast-stack';
  const DISMISS_TTL_MS = 24 * 60 * 60 * 1000;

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

  function getDismissKey(name, remoteVer) {
    return `ocUpdateToastDismissed:${name}:${remoteVer}`;
  }

  function isDismissed(name, remoteVer) {
    try {
      const ts = Number(localStorage.getItem(getDismissKey(name, remoteVer)) || 0);
      return ts > 0 && (Date.now() - ts) < DISMISS_TTL_MS;
    } catch (_) {
      return false;
    }
  }

  function setDismissed(name, remoteVer) {
    try {
      localStorage.setItem(getDismissKey(name, remoteVer), String(Date.now()));
    } catch (_) {}
  }

  function ensureStack() {
    let stack = document.getElementById(STACK_ID);
    if (stack) return stack;
    stack = document.createElement('div');
    stack.id = STACK_ID;
    stack.style.cssText = [
      'position:fixed',
      'right:16px',
      'bottom:16px',
      'z-index:2147483640',
      'display:flex',
      'flex-direction:column',
      'align-items:flex-end',
      'gap:8px',
      'pointer-events:none',
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif'
    ].join(';');
    (document.body || document.documentElement).appendChild(stack);
    return stack;
  }

  function renderToast(cache) {
    if (typeof chrome === 'undefined' || !chrome.runtime?.getManifest) return;
    const manifest = chrome.runtime.getManifest();
    const extName = String(manifest?.name || 'One Click Extension');
    const localVer = String(manifest?.version || '0.0.0');
    const toastId = `oc-update-toast-${extName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

    const existing = document.getElementById(toastId);
    const remoteVer = String(cache?.remoteVersion || '');
    const hasUpdate = Boolean(cache?.hasUpdate && remoteVer && compareVersions(remoteVer, localVer) > 0);

    if (!hasUpdate || isDismissed(extName, remoteVer)) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;

    const stack = ensureStack();
    const card = document.createElement('div');
    card.id = toastId;
    card.style.cssText = [
      'pointer-events:auto',
      'display:flex',
      'align-items:flex-start',
      'gap:10px',
      'max-width:340px',
      'background:rgba(255,251,235,0.97)',
      'backdrop-filter:blur(10px)',
      '-webkit-backdrop-filter:blur(10px)',
      'border:1px solid #f59e0b',
      'border-left:4px solid #d97706',
      'border-radius:12px',
      'padding:10px 12px',
      'box-shadow:0 8px 24px rgba(15,23,42,0.16)',
      'color:#78350f',
      'font-size:12px',
      'line-height:1.45'
    ].join(';');

    const body = document.createElement('div');
    body.style.cssText = 'flex:1;min-width:0;';

    const title = document.createElement('div');
    title.style.cssText = 'font-weight:700;color:#92400e;margin-bottom:2px;';
    title.textContent = `🔔 ${extName} มีอัปเดต v${remoteVer} (ของเครื่อง v${localVer})`;

    const sub = document.createElement('div');
    sub.style.cssText = 'font-size:11px;color:#b45309;';
    sub.textContent = 'รันไฟล์ update.bat แล้วกด Reload (↺) ในหน้าส่วนขยาย';

    body.appendChild(title);
    body.appendChild(sub);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.title = 'ซ่อนแจ้งเตือนนี้ 24 ชม.';
    closeBtn.style.cssText = [
      'border:none',
      'background:transparent',
      'color:#92400e',
      'font-size:16px',
      'font-weight:700',
      'line-height:1',
      'cursor:pointer',
      'padding:0 2px',
      'flex-shrink:0'
    ].join(';');
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDismissed(extName, remoteVer);
      card.remove();
    });

    card.appendChild(body);
    card.appendChild(closeBtn);
    stack.appendChild(card);
  }

  function init() {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) return;
    try {
      chrome.storage.local.get(CACHE_KEY, (data) => {
        if (data && data[CACHE_KEY]) renderToast(data[CACHE_KEY]);
      });
    } catch (_) {}

    if (chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        if (Object.prototype.hasOwnProperty.call(changes, CACHE_KEY)) {
          renderToast(changes[CACHE_KEY].newValue);
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
