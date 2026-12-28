(function () {
  const IHC = window.IHC_EXT || {};
  const EXT_VERSION = IHC.EXT_VERSION || 'v1.0.0';
  const SETTINGS_KEY = IHC.STORAGE_KEYS?.OCZ_SETTINGS || 'oczSettings';
  const DEFAULT_SETTINGS = {
    enableAdmetaPasteBtn: true,
    enableShippingForm: true,
    enableBubbleHoverPill: true
  };

  const versionBadge = document.getElementById('versionBadge');
  if (versionBadge) versionBadge.textContent = EXT_VERSION;

  const optAdmeta = document.getElementById('optEnableAdmetaPasteBtn');
  const optForm = document.getElementById('optEnableShippingForm');
  const optHover = document.getElementById('optEnableBubbleHoverPill');
  const btnOpenAdmeta = document.getElementById('btnOpenAdmeta');

  function syncState(saved) {
    const s = { ...DEFAULT_SETTINGS, ...(saved || {}) };
    if (optAdmeta) optAdmeta.checked = Boolean(s.enableAdmetaPasteBtn);
    if (optForm) optForm.checked = Boolean(s.enableShippingForm);
    if (optHover) {
      optHover.checked = Boolean(s.enableBubbleHoverPill);
      optHover.disabled = !s.enableShippingForm;
    }
  }

  function persist() {
    const next = {
      enableAdmetaPasteBtn: optAdmeta ? Boolean(optAdmeta.checked) : true,
      enableShippingForm: optForm ? Boolean(optForm.checked) : true,
      enableBubbleHoverPill: optHover ? Boolean(optHover.checked) : true
    };
    if (optHover) optHover.disabled = !next.enableShippingForm;
    try {
      chrome.storage.local.set({ [SETTINGS_KEY]: next });
    } catch (_) {}
  }

  try {
    chrome.storage.local.get(SETTINGS_KEY, (data) => {
      syncState(data?.[SETTINGS_KEY]);
    });
  } catch (_) {
    syncState(DEFAULT_SETTINGS);
  }

  if (optAdmeta) optAdmeta.addEventListener('change', persist);
  if (optForm) optForm.addEventListener('change', persist);
  if (optHover) optHover.addEventListener('change', persist);

  if (btnOpenAdmeta) {
    btnOpenAdmeta.addEventListener('click', () => {
      try {
        chrome.runtime.sendMessage({ type: 'OCZ_OPEN_ADMETA_TAB' });
      } catch (_) {}
    });
  }
})();
