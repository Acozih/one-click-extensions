'use strict';

const SETTINGS_KEY = 'oneClickAdmetaSettings';
const DEFAULT_SETTINGS = {
  hideFreebies: true,
  includeSbCode: true,
  showCardCalcButton: true,
  autoCloseAfterCopy: false
};

const KEYS = Object.keys(DEFAULT_SETTINGS);
const statusEl = document.getElementById('status');
let statusTimer = null;

function showSaved() {
  if (!statusEl) return;
  statusEl.classList.add('show');
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => statusEl.classList.remove('show'), 1400);
}

function loadSettings() {
  chrome.storage.local.get([SETTINGS_KEY], (res) => {
    const current = Object.assign({}, DEFAULT_SETTINGS, res?.[SETTINGS_KEY] || {});
    for (const key of KEYS) {
      const input = document.getElementById(key);
      if (input) input.checked = Boolean(current[key]);
    }
  });
}

function saveSettings() {
  const next = {};
  for (const key of KEYS) {
    const input = document.getElementById(key);
    next[key] = input ? Boolean(input.checked) : DEFAULT_SETTINGS[key];
  }
  chrome.storage.local.set({ [SETTINGS_KEY]: next }, showSaved);
}

for (const key of KEYS) {
  const input = document.getElementById(key);
  if (input) {
    input.addEventListener('change', saveSettings);
  }
}

loadSettings();
