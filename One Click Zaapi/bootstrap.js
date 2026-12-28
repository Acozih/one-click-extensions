// ==================== One Click Zaapi Bootstrap (v1.0.0) ====================
(function () {
  const IHC = window.IHC_EXT || {};
  let timer = null;

  function tick() {
    try {
      IHC.zaapi?.manageZaapiBar?.();
    } catch (_) {}
  }

  function scheduleTick() {
    clearTimeout(timer);
    timer = setTimeout(tick, 350);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tick, { once: true });
  } else {
    tick();
  }

  if (typeof MutationObserver === 'function') {
    const obs = new MutationObserver(scheduleTick);
    obs.observe(document.documentElement || document.body, { childList: true, subtree: true });
  }
  setInterval(tick, 2200);
})();
