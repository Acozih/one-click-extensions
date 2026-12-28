// ==================== One Click Zaapi v2.0 Bootstrap ====================
(function () {
  const IHC = window.IHC_EXT || {};
  let timer = null;

  function tick() {
    try {
      IHC.sidePanel?.syncPage?.();
    } catch (_) {}
  }

  function scheduleTick() {
    clearTimeout(timer);
    timer = setTimeout(tick, 300);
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
  setInterval(tick, 2000);
})();
