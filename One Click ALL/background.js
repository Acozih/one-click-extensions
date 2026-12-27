// ==================== Background Service Worker (One Click Orchestrator) ====================
'use strict';
importScripts('bg_update_badge.js');

const ADMETA_SPEC_URL = 'https://admeta.me/admin/spec-builder-v2';
const ADMETA_TIMEOUT_MS = 40000;
const IU_RESULT_TIMEOUT_MS = 65000;
const STALE_WORKING_MS = 95000;
const STALE_SHOPEE_JOB_MS = 95000;
const SWEEP_MIN_INTERVAL_MS = 10000;
const JOB_STATE_MAX = 300;
const ADMETA_RESULTS_MAX = 40;
const DEFAULT_OC_SETTINGS = {
  liveFocus: true,
  autoReturnAfterSave: true
};

async function getOcSettings() {
  try {
    const data = await chrome.storage.local.get('ocSettings');
    const saved = data?.ocSettings && typeof data.ocSettings === 'object' ? data.ocSettings : {};
    return {
      liveFocus: saved.liveFocus !== undefined ? Boolean(saved.liveFocus) : DEFAULT_OC_SETTINGS.liveFocus,
      autoReturnAfterSave: saved.autoReturnAfterSave !== undefined ? Boolean(saved.autoReturnAfterSave) : DEFAULT_OC_SETTINGS.autoReturnAfterSave
    };
  } catch (_) {
    return { ...DEFAULT_OC_SETTINGS };
  }
}

async function saveLastSourceTab(tab) {
  if (!tab || !Number.isInteger(tab.id)) return;
  try {
    await chrome.storage.local.set({
      ocLastSourceTab: {
        tabId: tab.id,
        windowId: Number.isInteger(tab.windowId) ? tab.windowId : null,
        url: tab.url || '',
        savedAt: Date.now()
      }
    });
  } catch (_) {}
}

async function returnToSourceSellerTab() {
  const settings = await getOcSettings();
  if (!settings.autoReturnAfterSave) return false;
  try {
    const data = await chrome.storage.local.get('ocLastSourceTab');
    const info = data?.ocLastSourceTab;
    if (!info || !Number.isInteger(info.tabId)) return false;
    // ย้อนกลับเฉพาะงานที่เพิ่งทำภายใน 15 นาทีล่าสุด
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

// Active Admeta lookup promises keyed by admetaJobId (results also persisted in storage.local.admetaResults for SW wakeup safety)
const pendingAdmetaResolvers = new Map();
const admetaTabToJob = new Map(); // admetaTabId -> { admetaJobId, admetaTabId, sbCode, oneClickJobId, orderId, createdAt, updatedAt }
const completedAdmetaJobs = new Set(); // admetaJobId -> idempotency guard within SW lifetime
const shopeeTabToJob = new Map(); // shopeeTabId -> { oneClickJobId, orderId, sourceTabId, autoPasteJobId, createdAt, updatedAt }
const oneClickJobs = new Map();   // oneClickJobId -> job metadata
const iuWatchTimers = new Map();  // oneClickJobId -> timeoutId

let jobStateWriteQueue = Promise.resolve();
let admetaResultWriteQueue = Promise.resolve();
let lastSweepAt = 0;
let sweepInFlight = null;

function enqueueJobStateWrite(fn) {
  jobStateWriteQueue = jobStateWriteQueue.then(fn, fn);
  return jobStateWriteQueue;
}

function enqueueAdmetaResultWrite(fn) {
  admetaResultWriteQueue = admetaResultWriteQueue.then(fn, fn);
  return admetaResultWriteQueue;
}

async function updateJobState(orderId, stateObj) {
  return updateJobStateIfCurrent(orderId, null, stateObj);
}

async function updateJobStateIfCurrent(orderId, expectedOneClickJobId, stateObj, { onlyIfWorking = false } = {}) {
  if (!orderId) return false;
  return enqueueJobStateWrite(async () => {
    try {
      const data = await chrome.storage.local.get('oneClickJobStates');
      const states = (data.oneClickJobStates && typeof data.oneClickJobStates === 'object')
        ? { ...data.oneClickJobStates }
        : {};
      const existing = states[orderId];

      if (expectedOneClickJobId && existing?.oneClickJobId && existing.oneClickJobId !== expectedOneClickJobId) {
        return false;
      }
      if (onlyIfWorking && existing?.status !== 'working') {
        return false;
      }
      if (
        stateObj?.status === 'working' &&
        expectedOneClickJobId &&
        existing?.oneClickJobId === expectedOneClickJobId &&
        existing.status &&
        existing.status !== 'working'
      ) {
        return false;
      }

      states[orderId] = {
        ...(existing || {}),
        ...stateObj,
        updatedAt: Date.now()
      };

      // Keep storage tidy (latest 40 orders)
      const keys = Object.keys(states).sort((a, b) => (states[b]?.updatedAt || 0) - (states[a]?.updatedAt || 0));
      if (keys.length > JOB_STATE_MAX) {
        for (const k of keys.slice(JOB_STATE_MAX)) {
          delete states[k];
        }
      }
      await chrome.storage.local.set({ oneClickJobStates: states });
      return true;
    } catch (err) {
      console.error('[OneClick BG] updateJobState error:', err);
      return false;
    }
  });
}

async function saveAdmetaResult(admetaJobId, payload) {
  if (!admetaJobId) return;
  return enqueueAdmetaResultWrite(async () => {
    try {
      const data = await chrome.storage.local.get('admetaResults');
      const results = (data.admetaResults && typeof data.admetaResults === 'object')
        ? { ...data.admetaResults }
        : {};
      results[admetaJobId] = {
        admetaJobId,
        ok: Boolean(payload.ok),
        sbCode: payload.sbCode || '',
        specMode: payload.specMode || 'preset',
        presetCode: payload.presetCode || '',
        upgrades: Array.isArray(payload.upgrades) ? payload.upgrades : [],
        stockAlerts: Array.isArray(payload.stockAlerts) ? payload.stockAlerts : [],
        totalDelta: Number(payload.totalDelta) || 0,
        error: payload.error || '',
        updatedAt: Date.now()
      };

      const keys = Object.keys(results).sort((a, b) => (results[b]?.updatedAt || 0) - (results[a]?.updatedAt || 0));
      if (keys.length > ADMETA_RESULTS_MAX) {
        for (const k of keys.slice(ADMETA_RESULTS_MAX)) {
          delete results[k];
        }
      }
      await chrome.storage.local.set({ admetaResults: results });
    } catch (err) {
      console.error('[OneClick BG] saveAdmetaResult error:', err);
    }
  });
}

async function safeCloseTab(tabId) {
  if (!Number.isInteger(tabId)) return;
  try {
    await chrome.tabs.remove(tabId);
  } catch (_) {}
}

async function createAdjacentTab(url, refTab, active = true) {
  const opts = { url, active };
  if (refTab && Number.isInteger(refTab.index)) {
    opts.index = refTab.index + 1;
    if (Number.isInteger(refTab.windowId)) opts.windowId = refTab.windowId;
    if (Number.isInteger(refTab.id)) opts.openerTabId = refTab.id;
  }
  try {
    return await chrome.tabs.create(opts);
  } catch (_) {
    // Fallback กรณีแท็บต้นทางถูกปิดพอดีหรือ windowId/openerTabId ใช้ไม่ได้
    return await chrome.tabs.create({ url, active });
  }
}

async function focusIuSystemTab() {
  try {
    const tabs = await chrome.tabs.query({
      url: ['http://203.154.70.194/*', 'https://203.154.70.194/*']
    });
    if (!tabs || tabs.length === 0) return;
    const target =
      tabs.find(t => String(t.url || '').includes('/sale-order/create')) ||
      tabs.find(t => t.active) ||
      tabs[0];
    if (target && Number.isInteger(target.id)) {
      await chrome.tabs.update(target.id, { active: true });
      if (Number.isInteger(target.windowId)) {
        await chrome.windows.update(target.windowId, { focused: true }).catch(() => {});
      }
    }
  } catch (_) {}
}

function clearIuWatchTimer(oneClickJobId) {
  const t = iuWatchTimers.get(oneClickJobId);
  if (t) {
    clearTimeout(t);
    iuWatchTimers.delete(oneClickJobId);
  }
}

async function persistAdmetaPending(admetaTabId, job) {
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('bgAdmetaJobs');
      const map = { ...(data.bgAdmetaJobs || {}) };
      if (job) map[String(admetaTabId)] = job;
      else delete map[String(admetaTabId)];
      await chrome.storage.session.set({ bgAdmetaJobs: map });
    }
  } catch (_) {}
}

async function persistShopeePending(shopeeTabId, job) {
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('bgShopeeJobs');
      const map = { ...(data.bgShopeeJobs || {}) };
      if (job) map[String(shopeeTabId)] = job;
      else delete map[String(shopeeTabId)];
      await chrome.storage.session.set({ bgShopeeJobs: map });
    }
  } catch (_) {}
}

async function getShopeeJobForTab(tabId) {
  if (shopeeTabToJob.has(tabId)) return shopeeTabToJob.get(tabId);
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('bgShopeeJobs');
      const found = data.bgShopeeJobs?.[String(tabId)] || null;
      if (found) {
        shopeeTabToJob.set(tabId, found);
        oneClickJobs.set(found.oneClickJobId, found);
      }
      return found;
    }
  } catch (_) {}
  return null;
}

async function getAdmetaJobForTab(tabId) {
  if (admetaTabToJob.has(tabId)) return admetaTabToJob.get(tabId);
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('bgAdmetaJobs');
      const found = data.bgAdmetaJobs?.[String(tabId)] || null;
      if (found) admetaTabToJob.set(tabId, found);
      return found;
    }
  } catch (_) {}
  return null;
}

async function findAdmetaJobById(admetaJobId) {
  if (!admetaJobId) return null;
  for (const job of admetaTabToJob.values()) {
    if (job && job.admetaJobId === admetaJobId) return job;
  }
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('bgAdmetaJobs');
      const entries = Object.values(data.bgAdmetaJobs || {});
      const found = entries.find(j => j && j.admetaJobId === admetaJobId) || null;
      if (found && Number.isInteger(found.admetaTabId)) {
        admetaTabToJob.set(found.admetaTabId, found);
      }
      return found;
    }
  } catch (_) {}
  return null;
}

async function findOneClickJobById(oneClickJobId) {
  if (oneClickJobs.has(oneClickJobId)) return oneClickJobs.get(oneClickJobId);
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('bgShopeeJobs');
      const entries = Object.values(data.bgShopeeJobs || {});
      const found = entries.find(j => j && j.oneClickJobId === oneClickJobId) || null;
      if (found) {
        oneClickJobs.set(found.oneClickJobId, found);
        if (found.shopeeTabId) shopeeTabToJob.set(found.shopeeTabId, found);
      }
      return found;
    }
  } catch (_) {}
  return null;
}

async function findOneClickJobByAutoPasteId(autoPasteJobId) {
  if (!autoPasteJobId) return null;
  for (const job of oneClickJobs.values()) {
    if (job.autoPasteJobId === autoPasteJobId) return job;
  }
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get('bgShopeeJobs');
      const entries = Object.values(data.bgShopeeJobs || {});
      const found = entries.find(j => j && j.autoPasteJobId === autoPasteJobId) || null;
      if (found) {
        oneClickJobs.set(found.oneClickJobId, found);
        if (found.shopeeTabId) shopeeTabToJob.set(found.shopeeTabId, found);
      }
      return found;
    }
  } catch (_) {}
  return null;
}

async function cleanupOneClickJob(job, closeShopeeTab) {
  if (!job) return;
  clearIuWatchTimer(job.oneClickJobId);
  oneClickJobs.delete(job.oneClickJobId);
  if (Number.isInteger(job.shopeeTabId)) {
    shopeeTabToJob.delete(job.shopeeTabId);
    await persistShopeePending(job.shopeeTabId, null);
    if (closeShopeeTab) {
      await safeCloseTab(job.shopeeTabId);
    }
  }
}

function scheduleIuWatchTimer(oneClickJobId, timeoutMs, fallbackMessage) {
  if (!oneClickJobId) return;
  clearIuWatchTimer(oneClickJobId);
  const timer = setTimeout(async () => {
    iuWatchTimers.delete(oneClickJobId);
    const current = await findOneClickJobById(oneClickJobId);
    if (!current) return;
    await updateJobStateIfCurrent(
      current.orderId,
      oneClickJobId,
      {
        oneClickJobId,
        status: 'error',
        message: fallbackMessage || (current.autoPasteJobId ? '❌ ไม่พบแท็บ IU System' : '❌ โหลดออเดอร์ไม่สำเร็จ')
      },
      { onlyIfWorking: true }
    );
    // Error ใหญ่: เปิดแท็บค้างไว้
    await cleanupOneClickJob(current, false);
  }, timeoutMs);
  iuWatchTimers.set(oneClickJobId, timer);
}

async function touchOneClickJob(oneClickJobId, timeoutMs, fallbackMessage) {
  if (!oneClickJobId) return;
  const job = await findOneClickJobById(oneClickJobId);
  if (!job) return;
  job.updatedAt = Date.now();
  oneClickJobs.set(oneClickJobId, job);
  if (Number.isInteger(job.shopeeTabId)) {
    shopeeTabToJob.set(job.shopeeTabId, job);
    await persistShopeePending(job.shopeeTabId, job);
  }
  if (timeoutMs) {
    scheduleIuWatchTimer(oneClickJobId, timeoutMs, fallbackMessage);
  }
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
    stockAlerts: Array.isArray(rawPayload?.stockAlerts) ? rawPayload.stockAlerts : [],
    totalDelta: Number(rawPayload?.totalDelta) || 0,
    error: rawPayload?.error || ''
  };

  if (admetaJobId) {
    await saveAdmetaResult(admetaJobId, normalized);
  }

  if (closeTab && normalized.ok && Number.isInteger(targetTabId)) {
    await safeCloseTab(targetTabId);
  }

  const orderId = jobMeta?.orderId || rawPayload?.orderId || '';
  const oneClickJobId = jobMeta?.oneClickJobId || rawPayload?.oneClickJobId || null;

  const isPresetStockMode = jobMeta?.mode === 'preset-stock' || rawPayload?.mode === 'preset-stock';
  if (orderId && oneClickJobId) {
    if (normalized.ok || isPresetStockMode) {
      await updateJobStateIfCurrent(
        orderId,
        oneClickJobId,
        {
          oneClickJobId,
          status: 'working',
          message: 'กำลังส่งไป IU...'
        },
        { onlyIfWorking: true }
      );
      await touchOneClickJob(oneClickJobId, IU_RESULT_TIMEOUT_MS, '❌ ส่งข้อมูลไป IU ไม่ทัน');
    } else {
      await updateJobStateIfCurrent(
        orderId,
        oneClickJobId,
        {
          oneClickJobId,
          status: 'error',
          message: `❌ ${normalized.error || 'ดึงสเปค Admeta ไม่สำเร็จ'}`
        },
        { onlyIfWorking: true }
      );
    }
  }

  const waiter = admetaJobId ? pendingAdmetaResolvers.get(admetaJobId) : null;
  if (waiter) {
    waiter.resolve(normalized);
  }
}

async function sweepStaleJobs() {
  const now = Date.now();
  try {
    if (chrome.storage.session) {
      const data = await chrome.storage.session.get(['bgAdmetaJobs', 'bgShopeeJobs']);
      const admetaMap = data.bgAdmetaJobs && typeof data.bgAdmetaJobs === 'object' ? data.bgAdmetaJobs : {};
      for (const [tabIdStr, job] of Object.entries(admetaMap)) {
        const tabId = Number(tabIdStr);
        if (!job || typeof job !== 'object') {
          if (Number.isInteger(tabId)) await persistAdmetaPending(tabId, null);
          continue;
        }
        const age = now - (job.updatedAt || job.createdAt || 0);
        if (age > ADMETA_TIMEOUT_MS + 5000) {
          await finishAdmetaJob(
            job,
            {
              ok: false,
              admetaJobId: job.admetaJobId,
              sbCode: job.sbCode,
              error: `โหลด ${job.sbCode || ''} บน Admeta ไม่ทัน (35 วิ)`
            },
            { closeTab: false, tabId }
          );
        }
      }

      const shopeeMap = data.bgShopeeJobs && typeof data.bgShopeeJobs === 'object' ? data.bgShopeeJobs : {};
      for (const [tabIdStr, job] of Object.entries(shopeeMap)) {
        const tabId = Number(tabIdStr);
        if (!job || typeof job !== 'object') {
          if (Number.isInteger(tabId)) await persistShopeePending(tabId, null);
          continue;
        }
        const age = now - (job.updatedAt || job.createdAt || 0);
        if (age > STALE_SHOPEE_JOB_MS) {
          await updateJobStateIfCurrent(
            job.orderId,
            job.oneClickJobId,
            {
              oneClickJobId: job.oneClickJobId,
              status: 'error',
              message: job.autoPasteJobId ? '❌ ไม่พบแท็บ IU System' : '❌ หมดเวลา (คลิกลองใหม่)'
            },
            { onlyIfWorking: true }
          );
          await cleanupOneClickJob(job, false);
        }
      }
    }
  } catch (err) {
    console.error('[OneClick BG] sweepStaleJobs session error:', err);
  }

  await enqueueJobStateWrite(async () => {
    try {
      const data = await chrome.storage.local.get('oneClickJobStates');
      const states = (data.oneClickJobStates && typeof data.oneClickJobStates === 'object')
        ? { ...data.oneClickJobStates }
        : null;
      if (!states) return;
      let dirty = false;
      const checkNow = Date.now();
      for (const [orderId, st] of Object.entries(states)) {
        if (st && st.status === 'working' && checkNow - (st.updatedAt || 0) > STALE_WORKING_MS) {
          states[orderId] = {
            ...st,
            status: 'error',
            message: '❌ หมดเวลา (คลิกลองใหม่)',
            updatedAt: checkNow
          };
          dirty = true;
        }
      }
      if (dirty) {
        await chrome.storage.local.set({ oneClickJobStates: states });
      }
    } catch (err) {
      console.error('[OneClick BG] sweepStaleJobs local error:', err);
    }
  });
}

function maybeSweepStaleJobs(force = false) {
  const now = Date.now();
  if (!force && (now - lastSweepAt < SWEEP_MIN_INTERVAL_MS || sweepInFlight)) return;
  lastSweepAt = now;
  sweepInFlight = sweepStaleJobs().finally(() => {
    sweepInFlight = null;
  });
}

async function handleFetchAdmetaSb({ sbCode, presetCode = '', mode = 'sb', admetaJobId: requestedJobId, oneClickJobId, orderId, refTab = null }) {
  const isPresetStock = mode === 'preset-stock';
  const cleanSb = String(sbCode || '').trim().toUpperCase();
  const cleanPreset = String(presetCode || '').trim().toUpperCase();
  const admetaJobId = (typeof requestedJobId === 'string' && requestedJobId.trim())
    ? requestedJobId.trim()
    : `adm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (!isPresetStock && !cleanSb) {
    const errRes = { ok: false, admetaJobId, sbCode: '', specMode: 'preset', upgrades: [], stockAlerts: [], totalDelta: 0, error: 'ไม่มีเลข SB' };
    await saveAdmetaResult(admetaJobId, errRes);
    return errRes;
  }
  if (isPresetStock && !cleanPreset) {
    const okSkip = { ok: true, mode: 'preset-stock', admetaJobId, sbCode: '', presetCode: '', specMode: 'preset', upgrades: [], stockAlerts: [], totalDelta: 0, error: '' };
    await saveAdmetaResult(admetaJobId, okSkip);
    return okSkip;
  }

  const timeoutMs = isPresetStock ? 20000 : ADMETA_TIMEOUT_MS;

  if (orderId && oneClickJobId) {
    await updateJobStateIfCurrent(orderId, oneClickJobId, {
      oneClickJobId,
      status: 'working',
      message: isPresetStock ? `กำลังเช็กสต็อก ${cleanPreset} บน Admeta...` : `กำลังเปิด Admeta (${cleanSb})...`
    });
    await touchOneClickJob(oneClickJobId, timeoutMs + 15000, isPresetStock ? `❌ เช็กสต็อก ${cleanPreset} ไม่ทัน` : `❌ โหลด ${cleanSb} บน Admeta ไม่ทัน`);
  }

  let admetaTab;
  try {
    const settings = await getOcSettings();
    const targetAdmetaUrl = isPresetStock
      ? ADMETA_SPEC_URL
      : `${ADMETA_SPEC_URL}/${encodeURIComponent(cleanSb)}`;
    admetaTab = await createAdjacentTab(targetAdmetaUrl, refTab, settings.liveFocus);
  } catch (err) {
    const errRes = {
      ok: isPresetStock,
      mode: isPresetStock ? 'preset-stock' : 'sb',
      admetaJobId,
      sbCode: cleanSb,
      presetCode: cleanPreset,
      specMode: 'preset',
      upgrades: [],
      stockAlerts: [],
      totalDelta: 0,
      error: isPresetStock ? '' : 'เปิดแท็บ Admeta ไม่สำเร็จ'
    };
    await saveAdmetaResult(admetaJobId, errRes);
    return errRes;
  }

  const now = Date.now();
  const jobMeta = {
    admetaJobId,
    admetaTabId: admetaTab.id,
    mode: isPresetStock ? 'preset-stock' : 'sb',
    sbCode: cleanSb,
    presetCode: cleanPreset,
    oneClickJobId: oneClickJobId || null,
    orderId: orderId || '',
    createdAt: now,
    updatedAt: now
  };

  admetaTabToJob.set(admetaTab.id, jobMeta);
  await persistAdmetaPending(admetaTab.id, jobMeta);

  return new Promise((resolve) => {
    const timer = setTimeout(async () => {
      if (isPresetStock) {
        // โหมดเช็กสต็อก (ไม่มีเลข SB): ถ้าไม่ทันให้ปิดแท็บแล้วไปกรอก IU ต่อเลย ไม่บล็อกออเดอร์
        await finishAdmetaJob(
          jobMeta,
          {
            ok: true,
            mode: 'preset-stock',
            admetaJobId,
            sbCode: '',
            presetCode: cleanPreset,
            specMode: 'preset',
            upgrades: [],
            stockAlerts: [],
            totalDelta: 0,
            error: ''
          },
          { closeTab: true, tabId: admetaTab.id }
        );
        return;
      }
      // Error ใหญ่ (timeout): เปิดแท็บ Admeta ค้างไว้ให้ผู้ใช้ตรวจสอบ
      await finishAdmetaJob(
        jobMeta,
        {
          ok: false,
          admetaJobId,
          sbCode: cleanSb,
          error: `โหลด ${cleanSb} บน Admeta ไม่ทัน (35 วิ)`
        },
        { closeTab: false, tabId: admetaTab.id }
      );
    }, timeoutMs);

    pendingAdmetaResolvers.set(admetaJobId, {
      resolve: (payload) => {
        clearTimeout(timer);
        pendingAdmetaResolvers.delete(admetaJobId);
        resolve(payload);
      }
    });
  });
}

// ฟังผลลัพธ์จาก IU System (autoPasteResult) เพื่อปิดแท็บ Shopee ชั่วคราวและอัปเดตปุ่ม One Click บนหน้ารายการคำสั่งซื้อ
chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== 'local') return;
  maybeSweepStaleJobs();
  const result = changes.autoPasteResult?.newValue;
  if (!result || !result.jobId) return;

  if (result.status === 'working') {
    const settings = await getOcSettings();
    if (settings.liveFocus) {
      await focusIuSystemTab();
    }
  }

  const job = await findOneClickJobByAutoPasteId(result.jobId);
  if (!job) return;

  if (result.status === 'working') {
    await updateJobState(job.orderId, {
      oneClickJobId: job.oneClickJobId,
      status: 'working',
      message: 'IU กำลังกรอก...'
    });
    return;
  }

  if (result.status === 'done') {
    const warnings = Array.isArray(result.warnings) ? result.warnings.filter(Boolean) : [];
    const hasWarnings = warnings.length > 0;
    const label = hasWarnings
      ? `⚠️ เสร็จ (${warnings[0]})`
      : `✅ เสร็จแล้ว${result.hasTaxInvoice ? ' +VAT' : ''}`;
    await updateJobState(job.orderId, {
      oneClickJobId: job.oneClickJobId,
      status: hasWarnings ? 'warning' : 'done',
      message: label,
      warnings
    });
    // ปิดแท็บ Shopee ชั่วคราวอัตโนมัติ (รวมกรณีมีแค่คำเตือนย่อย ตามข้อตกลง)
    await cleanupOneClickJob(job, true);
    return;
  }

  if (result.status === 'error') {
    await updateJobState(job.orderId, {
      oneClickJobId: job.oneClickJobId,
      status: 'error',
      message: `❌ ${result.message || 'IU กรอกไม่สำเร็จ'}`
    });
    // Error ใหญ่: เปิดแท็บ Shopee ค้างไว้
    await cleanupOneClickJob(job, false);
  }
});

// ถ้าผู้ใช้ปิดแท็บชั่วคราวเองกลางคัน ให้เคลียร์สถานะทันที (โหลดจาก storage.session เผื่อ SW รีสตาร์ท)
chrome.tabs.onRemoved.addListener(async (tabId) => {
  maybeSweepStaleJobs();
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

  const shopeeJob = await getShopeeJobForTab(tabId);
  if (shopeeJob) {
    await cleanupOneClickJob(shopeeJob, false);
    if (shopeeJob.orderId) {
      await updateJobStateIfCurrent(
        shopeeJob.orderId,
        shopeeJob.oneClickJobId,
        {
          oneClickJobId: shopeeJob.oneClickJobId,
          status: 'error',
          message: '❌ แท็บออเดอร์ถูกปิดก่อนส่ง'
        },
        { onlyIfWorking: true }
      );
    }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;
  maybeSweepStaleJobs();

  if (msg.type === 'OC_START_SHOPEE_ONE_CLICK' || msg.type === 'OC_START_ONE_CLICK') {
    (async () => {
      const { orderId, orderUrl, sbCode = '', buyerId = '', sellerNote = '' } = msg;
      if (!orderUrl) {
        sendResponse({ ok: false, error: 'ไม่พบลิงก์หน้าคำสั่งซื้อ' });
        return;
      }

      const oneClickJobId = `oc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await updateJobState(orderId, {
        oneClickJobId,
        status: 'working',
        message: 'กำลังเปิดออเดอร์...'
      });

      if (sender.tab) {
        await saveLastSourceTab(sender.tab);
      }

      let tab;
      try {
        const settings = await getOcSettings();
        tab = await createAdjacentTab(orderUrl, sender.tab || null, settings.liveFocus);
      } catch (err) {
        await updateJobState(orderId, {
          oneClickJobId,
          status: 'error',
          message: '❌ เปิดแท็บไม่สำเร็จ'
        });
        sendResponse({ ok: false, error: 'เปิดแท็บคำสั่งซื้อไม่สำเร็จ' });
        return;
      }

      const now = Date.now();
      const job = {
        oneClickJobId,
        orderId: orderId || '',
        orderUrl,
        fallbackSbCode: String(sbCode || '').trim().toUpperCase(),
        fallbackBuyerId: String(buyerId || '').trim(),
        fallbackSellerNote: String(sellerNote || '').trim(),
        shopeeTabId: tab.id,
        sourceTabId: sender.tab?.id || null,
        autoPasteJobId: null,
        createdAt: now,
        updatedAt: now
      };

      oneClickJobs.set(oneClickJobId, job);
      shopeeTabToJob.set(tab.id, job);
      await persistShopeePending(tab.id, job);

      // Safety timeout เผื่อแท็บ Shopee โหลดไม่สำเร็จหรือไม่ส่งสัญญาณกลับ
      scheduleIuWatchTimer(oneClickJobId, IU_RESULT_TIMEOUT_MS);

      sendResponse({ ok: true, oneClickJobId, shopeeTabId: tab.id });
    })();
    return true;
  }

  if (msg.type === 'OC_GET_MY_JOB') {
    (async () => {
      const tabId = sender.tab?.id;
      if (!Number.isInteger(tabId)) {
        sendResponse({ job: null });
        return;
      }
      const job = await getShopeeJobForTab(tabId);
      sendResponse({ job: job || null });
    })();
    return true;
  }

  if (msg.type === 'OC_LINK_AUTO_PASTE_JOB') {
    (async () => {
      const { oneClickJobId, autoPasteJobId, orderId, statusMessage } = msg;
      const job = await findOneClickJobById(oneClickJobId);
      if (job) {
        job.autoPasteJobId = autoPasteJobId;
        job.updatedAt = Date.now();
        if (orderId) job.orderId = orderId;
        oneClickJobs.set(job.oneClickJobId, job);
        if (Number.isInteger(job.shopeeTabId)) {
          shopeeTabToJob.set(job.shopeeTabId, job);
          await persistShopeePending(job.shopeeTabId, job);
        }
        await updateJobStateIfCurrent(job.orderId, job.oneClickJobId, {
          oneClickJobId: job.oneClickJobId,
          status: 'working',
          message: statusMessage || 'กำลังส่งไป IU...'
        });
        // รีเซ็ต timeout ใหม่ให้ IU มีเวลาเต็ม 45 วิหลังดึง Admeta เสร็จ
        scheduleIuWatchTimer(job.oneClickJobId, IU_RESULT_TIMEOUT_MS, '❌ ไม่พบแท็บ IU System');
      }
      sendResponse({ ok: Boolean(job) });
    })();
    return true;
  }

  if (msg.type === 'OC_ONE_CLICK_ERROR') {
    (async () => {
      const { oneClickJobId, orderId, message } = msg;
      const job = await findOneClickJobById(oneClickJobId);
      const targetOrderId = job?.orderId || orderId;
      if (targetOrderId) {
        await updateJobState(targetOrderId, {
          oneClickJobId,
          status: 'error',
          message: `❌ ${message || 'เกิดข้อผิดพลาด'}`
        });
      }
      // Error ใหญ่: เปิดแท็บ Shopee ค้างไว้ให้ตรวจสอบ
      if (job) await cleanupOneClickJob(job, false);
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'OC_OPEN_ADMETA_PRESET') {
    (async () => {
      const cleanPreset = String(msg.presetCode || '').trim().toUpperCase();
      try {
        const tab = await createAdjacentTab(ADMETA_SPEC_URL, sender.tab || null, true);
        if (cleanPreset && Number.isInteger(tab?.id)) {
          const jobMeta = {
            admetaJobId: `adm_open_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            admetaTabId: tab.id,
            mode: 'preset-open',
            sbCode: '',
            presetCode: cleanPreset,
            createdAt: Date.now(),
            updatedAt: Date.now()
          };
          admetaTabToJob.set(tab.id, jobMeta);
          await persistAdmetaPending(tab.id, jobMeta);
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'เปิดแท็บ Admeta ไม่สำเร็จ' });
      }
    })();
    return true;
  }

  if (msg.type === 'OC_FETCH_ADMETA_SB') {
    (async () => {
      const result = await handleFetchAdmetaSb({
        sbCode: msg.sbCode,
        presetCode: msg.presetCode || '',
        mode: msg.mode || 'sb',
        admetaJobId: msg.admetaJobId,
        oneClickJobId: msg.oneClickJobId,
        orderId: msg.orderId,
        refTab: sender.tab || null
      });
      sendResponse(result);
    })();
    return true;
  }

  if (msg.type === 'OC_GET_ADMETA_JOB') {
    (async () => {
      const tabId = sender.tab?.id;
      if (!Number.isInteger(tabId)) {
        sendResponse({ job: null });
        return;
      }
      const job = await getAdmetaJobForTab(tabId);
      sendResponse({ job: job || null });
    })();
    return true;
  }

  if (msg.type === 'OC_ADMETA_PROGRESS') {
    (async () => {
      const tabId = sender.tab?.id;
      const { admetaJobId, orderId, oneClickJobId, step } = msg;
      const cleanStep = String(step || '').trim();
      if (!cleanStep) {
        sendResponse({ ok: false });
        return;
      }
      const job = (Number.isInteger(tabId) ? await getAdmetaJobForTab(tabId) : null)
        || (admetaJobId ? await findAdmetaJobById(admetaJobId) : null);

      if (job) {
        job.updatedAt = Date.now();
        if (Number.isInteger(job.admetaTabId)) {
          admetaTabToJob.set(job.admetaTabId, job);
          await persistAdmetaPending(job.admetaTabId, job);
        }
      }

      const targetOrderId = orderId || job?.orderId || '';
      const targetOneClickJobId = oneClickJobId || job?.oneClickJobId || null;
      if (targetOrderId && targetOneClickJobId) {
        await updateJobStateIfCurrent(
          targetOrderId,
          targetOneClickJobId,
          {
            oneClickJobId: targetOneClickJobId,
            status: 'working',
            message: cleanStep
          },
          { onlyIfWorking: true }
        );
        await touchOneClickJob(targetOneClickJobId, ADMETA_TIMEOUT_MS + 15000, `❌ ${cleanStep} ไม่สำเร็จ`);
      }
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'OC_ADMETA_RESULT') {
    (async () => {
      const tabId = sender.tab?.id;
      const { admetaJobId, ok, sbCode, specMode, presetCode, upgrades, stockAlerts, totalDelta, error, orderId, oneClickJobId } = msg;
      const job = (Number.isInteger(tabId) ? await getAdmetaJobForTab(tabId) : null)
        || (admetaJobId ? await findAdmetaJobById(admetaJobId) : null);

      // ปิดแท็บ Admeta ชั่วคราวอัตโนมัติเมื่อดึงสำเร็จ (หาก error ใหญ่ให้เปิดค้างไว้)
      await finishAdmetaJob(
        job,
        {
          admetaJobId,
          ok,
          sbCode,
          specMode,
          presetCode,
          upgrades,
          stockAlerts,
          totalDelta,
          error,
          orderId,
          oneClickJobId
        },
        { closeTab: Boolean(ok), tabId }
      );
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'OC_IU_SAVED_RETURN') {
    (async () => {
      const returned = await returnToSourceSellerTab();
      sendResponse({ ok: true, returned });
    })();
    return true;
  }

  return false;
});

if (chrome.runtime?.onStartup) {
  chrome.runtime.onStartup.addListener(() => maybeSweepStaleJobs(true));
}
if (chrome.runtime?.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => maybeSweepStaleJobs(true));
}
maybeSweepStaleJobs(true);
