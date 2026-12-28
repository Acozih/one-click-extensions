// ==================== One Click ERP Background Service Worker ====================
'use strict';
importScripts('bg_update_badge.js');

const ADMETA_SPEC_URL = 'https://admeta.me/admin/spec-builder-v2';
const ADMETA_TIMEOUT_MS = 40000;
const ADMETA_RESULTS_MAX = 40;
const DEFAULT_ERP_SETTINGS = {
  admetaLiveFocus: false,
  autoReturnAfterSave: false
};

const pendingAdmetaResolvers = new Map();
const admetaTabToJob = new Map();
const completedAdmetaJobs = new Set();
let admetaResultWriteQueue = Promise.resolve();

async function getErpSettings() {
  try {
    const data = await chrome.storage.local.get('erpSettings');
    const saved = data?.erpSettings && typeof data.erpSettings === 'object' ? data.erpSettings : {};
    return {
      admetaLiveFocus: saved.admetaLiveFocus !== undefined
        ? Boolean(saved.admetaLiveFocus)
        : DEFAULT_ERP_SETTINGS.admetaLiveFocus,
      autoReturnAfterSave: saved.autoReturnAfterSave !== undefined
        ? Boolean(saved.autoReturnAfterSave)
        : DEFAULT_ERP_SETTINGS.autoReturnAfterSave
    };
  } catch (_) {
    return { ...DEFAULT_ERP_SETTINGS };
  }
}

async function saveLastSourceTab(tab) {
  if (!tab || !Number.isInteger(tab.id)) return;
  try {
    await chrome.storage.local.set({
      erpLastSourceTab: {
        tabId: tab.id,
        windowId: Number.isInteger(tab.windowId) ? tab.windowId : null,
        url: tab.url || '',
        savedAt: Date.now()
      }
    });
  } catch (_) {}
}

async function returnToSourceChatTab() {
  const settings = await getErpSettings();
  if (!settings.autoReturnAfterSave) return false;
  try {
    const data = await chrome.storage.local.get('erpLastSourceTab');
    const info = data?.erpLastSourceTab;
    if (!info || !Number.isInteger(info.tabId)) return false;
    if (Date.now() - (info.savedAt || 0) > 15 * 60 * 1000) return false;
    const tab = await chrome.tabs.get(info.tabId).catch(() => null);
    if (!tab || !Number.isInteger(tab.id)) return false;
    await chrome.tabs.update(tab.id, { active: true });
    if (Number.isInteger(tab.windowId)) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    return true;
  } catch (_) {
    return false;
  }
}

function enqueueAdmetaResultWrite(fn) {
  admetaResultWriteQueue = admetaResultWriteQueue.then(fn, fn);
  return admetaResultWriteQueue;
}

async function saveAdmetaResult(admetaJobId, payload) {
  if (!admetaJobId) return;
  return enqueueAdmetaResultWrite(async () => {
    try {
      const data = await chrome.storage.local.get('erpAdmetaResults');
      const results = (data.erpAdmetaResults && typeof data.erpAdmetaResults === 'object')
        ? { ...data.erpAdmetaResults }
        : {};
      results[admetaJobId] = {
        admetaJobId,
        ok: Boolean(payload.ok),
        sbCode: payload.sbCode || '',
        specMode: payload.specMode === 'diy' ? 'diy' : 'preset',
        presetCode: String(payload.presetCode || '').trim(),
        upgrades: Array.isArray(payload.upgrades) ? payload.upgrades : [],
        totalDelta: Number(payload.totalDelta) || 0,
        stockAlerts: Array.isArray(payload.stockAlerts) ? payload.stockAlerts : [],
        billing: payload.billing && typeof payload.billing === 'object' ? payload.billing : null,
        error: payload.error || '',
        updatedAt: Date.now()
      };

      const keys = Object.keys(results).sort((a, b) => (results[b]?.updatedAt || 0) - (results[a]?.updatedAt || 0));
      if (keys.length > ADMETA_RESULTS_MAX) {
        for (const k of keys.slice(ADMETA_RESULTS_MAX)) {
          delete results[k];
        }
      }
      await chrome.storage.local.set({ erpAdmetaResults: results });
    } catch (err) {
      console.error('[OneClick ERP BG] saveAdmetaResult error:', err);
    }
  });
}

async function safeCloseTab(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    await chrome.tabs.remove(tabId);
  } catch (_) {}
}

async function focusTab(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return;
    await chrome.tabs.update(tab.id, { active: true });
    if (Number.isInteger(tab.windowId)) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
  } catch (_) {}
}

async function createAdjacentTab(url, refTab, active = false) {
  const opts = { url, active };
  if (refTab && Number.isInteger(refTab.index)) {
    opts.index = refTab.index + 1;
    if (Number.isInteger(refTab.windowId)) opts.windowId = refTab.windowId;
    if (Number.isInteger(refTab.id)) opts.openerTabId = refTab.id;
  }
  try {
    return await chrome.tabs.create(opts);
  } catch (_) {
    return await chrome.tabs.create({ url, active });
  }
}

async function persistAdmetaPending(admetaTabId, job) {
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('erpBgAdmetaJobs');
      const map = { ...(data.erpBgAdmetaJobs || {}) };
      if (job) map[String(admetaTabId)] = job;
      else delete map[String(admetaTabId)];
      await chrome.storage.session.set({ erpBgAdmetaJobs: map });
    }
  } catch (_) {}
}

async function getAdmetaJobForTab(tabId) {
  if (admetaTabToJob.has(tabId)) return admetaTabToJob.get(tabId);
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('erpBgAdmetaJobs');
      const found = data.erpBgAdmetaJobs?.[String(tabId)] || null;
      if (found) admetaTabToJob.set(tabId, found);
      return found;
    }
  } catch (_) {}
  return null;
}

async function finishAdmetaJob(jobMeta, rawPayload, { closeTab = false, tabId = null } = {}) {
  const admetaJobId = rawPayload?.admetaJobId || jobMeta?.admetaJobId || '';
  if (admetaJobId && completedAdmetaJobs.has(admetaJobId)) return;
  if (admetaJobId) {
    completedAdmetaJobs.add(admetaJobId);
    if (completedAdmetaJobs.size > 100) {
      const oldest = completedAdmetaJobs.values().next().value;
      completedAdmetaJobs.delete(oldest);
    }
  }

  const targetTabId = Number.isInteger(tabId) ? tabId : jobMeta?.admetaTabId;
  if (Number.isInteger(targetTabId)) {
    admetaTabToJob.delete(targetTabId);
    await persistAdmetaPending(targetTabId, null);
  }

  const normalized = {
    ok: Boolean(rawPayload?.ok),
    admetaJobId,
    sbCode: rawPayload?.sbCode || jobMeta?.sbCode || '',
    specMode: rawPayload?.specMode === 'diy' ? 'diy' : 'preset',
    presetCode: String(rawPayload?.presetCode || '').trim(),
    upgrades: Array.isArray(rawPayload?.upgrades) ? rawPayload.upgrades : [],
    totalDelta: Number(rawPayload?.totalDelta) || 0,
    stockAlerts: Array.isArray(rawPayload?.stockAlerts) ? rawPayload.stockAlerts : [],
    billing: rawPayload?.billing && typeof rawPayload.billing === 'object' ? rawPayload.billing : null,
    error: rawPayload?.error || ''
  };

  if (admetaJobId) {
    await saveAdmetaResult(admetaJobId, normalized);
  }

  if (closeTab && normalized.ok && Number.isInteger(targetTabId)) {
    await safeCloseTab(targetTabId);
  } else if (!normalized.ok && /ล็อกอิน/i.test(normalized.error) && Number.isInteger(targetTabId)) {
    await focusTab(targetTabId);
  }

  const waiter = admetaJobId ? pendingAdmetaResolvers.get(admetaJobId) : null;
  if (waiter) {
    waiter.resolve(normalized);
  }
}

async function handleFetchAdmetaSb({ sbCode, admetaJobId: requestedJobId, refTab = null }) {
  const cleanSb = String(sbCode || '').trim().toUpperCase();
  const admetaJobId = (typeof requestedJobId === 'string' && requestedJobId.trim())
    ? requestedJobId.trim()
    : `erp_adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (!cleanSb) {
    const errRes = { ok: false, admetaJobId, sbCode: '', specMode: 'preset', presetCode: '', upgrades: [], totalDelta: 0, error: 'ไม่มีเลข SB' };
    await saveAdmetaResult(admetaJobId, errRes);
    return errRes;
  }

  if (refTab) {
    await saveLastSourceTab(refTab);
  }

  let admetaTab;
  try {
    const settings = await getErpSettings();
    const directAdmetaUrl = `${ADMETA_SPEC_URL}/${encodeURIComponent(cleanSb)}`;
    admetaTab = await createAdjacentTab(directAdmetaUrl, refTab, settings.admetaLiveFocus);
  } catch (_) {
    const errRes = { ok: false, admetaJobId, sbCode: cleanSb, specMode: 'preset', presetCode: '', upgrades: [], totalDelta: 0, error: 'เปิดแท็บ Admeta ไม่สำเร็จ' };
    await saveAdmetaResult(admetaJobId, errRes);
    return errRes;
  }

  const now = Date.now();
  const jobMeta = {
    admetaJobId,
    admetaTabId: admetaTab.id,
    sbCode: cleanSb,
    createdAt: now,
    updatedAt: now
  };

  admetaTabToJob.set(admetaTab.id, jobMeta);
  await persistAdmetaPending(admetaTab.id, jobMeta);

  return new Promise((resolve) => {
    const timer = setTimeout(async () => {
      await finishAdmetaJob(
        jobMeta,
        {
          ok: false,
          admetaJobId,
          sbCode: cleanSb,
          error: `โหลด ${cleanSb} บน Admeta ไม่ทัน (40 วิ)`
        },
        { closeTab: false, tabId: admetaTab.id }
      );
    }, ADMETA_TIMEOUT_MS);

    pendingAdmetaResolvers.set(admetaJobId, {
      resolve: (payload) => {
        clearTimeout(timer);
        pendingAdmetaResolvers.delete(admetaJobId);
        resolve(payload);
      }
    });
  });
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const admetaJob = await getAdmetaJobForTab(tabId);
  if (admetaJob) {
    await finishAdmetaJob(
      admetaJob,
      {
        ok: false,
        admetaJobId: admetaJob.admetaJobId,
        sbCode: admetaJob.sbCode,
        error: 'แท็บ Admeta ถูกปิดก่อนโหลดเสร็จ'
      },
      { closeTab: false, tabId }
    );
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'ERP_OPEN_ADMETA_TAB') {
    (async () => {
      try {
        const tabs = await chrome.tabs.query({
          url: [
            'https://admeta.me/admin/spec-builder*',
            'https://admeta.me/admin/spec-diy*'
          ]
        });
        if (tabs && tabs.length > 0) {
          const sorted = [...tabs].sort((a, b) => (Number(b.lastAccessed) || 0) - (Number(a.lastAccessed) || 0));
          await focusTab(sorted[0].id);
          sendResponse({ ok: true, reused: true });
          return;
        }
        await chrome.tabs.create({ url: ADMETA_SPEC_URL, active: true });
        sendResponse({ ok: true, reused: false });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'เปิดหน้า Admeta ไม่สำเร็จ' });
      }
    })();
    return true;
  }

  if (msg.type === 'ERP_PASTE_CUSTOMER_TO_OPEN_ADMETA') {
    (async () => {
      try {
        const tabs = await chrome.tabs.query({
          url: [
            'https://admeta.me/admin/spec-builder*',
            'https://admeta.me/admin/spec-diy*'
          ]
        });
        if (!tabs || tabs.length === 0) {
          sendResponse({ ok: false, notFound: true, error: 'ไม่พบแท็บ Admeta ที่เปิดอยู่' });
          return;
        }

        // เลือกแท็บ Admeta ที่เพิ่งใช้งานล่าสุด (หรือแท็บที่ active อยู่) แล้วลองส่งทีละแท็บจนกว่าจะเจอแท็บที่มีกล่องข้อมูลลูกค้า
        const sorted = [...tabs].sort((a, b) => {
          const activeDiff = Number(Boolean(b.active)) - Number(Boolean(a.active));
          if (activeDiff !== 0) return activeDiff;
          return (Number(b.lastAccessed) || 0) - (Number(a.lastAccessed) || 0);
        });

        let lastErr = null;
        for (const tab of sorted) {
          await focusTab(tab.id);
          try {
            const fillResp = await chrome.tabs.sendMessage(tab.id, {
              type: 'ERP_FILL_ADMETA_CUSTOMER',
              customer: msg.customer || null,
              mode: msg.mode || 'all'
            });
            if (fillResp && fillResp.ok) {
              sendResponse(fillResp);
              return;
            }
            lastErr = fillResp || { ok: false, error: 'วางลง Admeta ไม่สำเร็จ' };
          } catch (err) {
            lastErr = {
              ok: false,
              error: err?.message || 'แท็บ Admeta ไม่ตอบสนอง (ลองกด F5 หน้า Admeta)'
            };
          }
        }

        sendResponse(lastErr || { ok: false, error: 'ไม่พบกล่องข้อมูลลูกค้าบนหน้า Admeta' });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'ส่งข้อมูลไป Admeta ไม่สำเร็จ' });
      }
    })();
    return true;
  }

  if (msg.type === 'ERP_SAVE_SOURCE_TAB') {
    (async () => {
      if (sender?.tab) await saveLastSourceTab(sender.tab);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'ERP_IU_SAVED_RETURN') {
    (async () => {
      const returned = await returnToSourceChatTab();
      sendResponse({ ok: true, returned });
    })();
    return true;
  }

  if (msg.type === 'ERP_FETCH_ADMETA_SB') {
    (async () => {
      const result = await handleFetchAdmetaSb({
        sbCode: msg.sbCode,
        admetaJobId: msg.admetaJobId,
        refTab: sender?.tab || null
      });
      sendResponse(result);
    })();
    return true;
  }

  if (msg.type === 'ERP_GET_ADMETA_JOB') {
    (async () => {
      const tabId = sender?.tab?.id;
      const job = Number.isInteger(tabId) ? await getAdmetaJobForTab(tabId) : null;
      sendResponse({ ok: true, job });
    })();
    return true;
  }

  if (msg.type === 'ERP_ADMETA_PROGRESS') {
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'ERP_ADMETA_RESULT') {
    (async () => {
      const tabId = sender?.tab?.id;
      const jobMeta = Number.isInteger(tabId) ? await getAdmetaJobForTab(tabId) : null;
      await finishAdmetaJob(jobMeta, msg, { closeTab: Boolean(msg.ok), tabId });
      sendResponse({ ok: true });
    })();
    return true;
  }

  return false;
});
