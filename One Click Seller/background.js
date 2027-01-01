importScripts('bg_update_badge.js');

(() => {
  'use strict';

  const CACHE_STORAGE_KEY = 'admetaCaseLinkCache';
  const CACHE_TTL_STORAGE_KEY = 'admetaCaseCacheTtlDays';
  const DEFAULT_CACHE_TTL_DAYS = 1;
  const ALLOWED_CACHE_TTL_DAYS = [1, 3, 7];
  const DAY_MS = 24 * 60 * 60 * 1000;
  const MAX_CACHE_ENTRIES = 60;
  const DEFAULT_BRANCH = '1';
  const REQUEST_TIMEOUT_MS = 25000;
  const SPEC_BUILDER_URL = 'https://admeta.me/admin/spec-builder-v2';

  const WARM_TAB_IDLE_MS = 5 * 60 * 1000; // 5 minutes
  const WARM_TAB_IDLE_ALARM = 'admetaWarmTabIdleClose';
  const WARM_TAB_SESSION_KEY = 'admetaWarmTabState';
  const ADMETA_LOGIN_URL_REGEX = /https?:\/\/[^/]*admeta\.me\/(?:admin\/)?login(?:[/?#]|$)/i;
  const ADMETA_SPEC_BUILDER_URL_REGEX = /https?:\/\/[^/]*admeta\.me\/admin\/spec-builder/i;

  const inFlightByKey = new Map();
  const pendingByReqId = new Map();

  let warmTabId = null;
  let warmTabLastUrl = '';
  let warmTabIdleTimer = null;
  let isWarmTabBusy = false;
  let warmTabQueue = Promise.resolve();

  function normalizeSetCode(raw) {
    return String(raw || '').trim().toUpperCase();
  }

  function normalizeBranch(raw) {
    const val = String(raw || '').trim();
    return val || DEFAULT_BRANCH;
  }

  function normalizeCacheTtlDays(raw) {
    const parsed = Number(raw);
    return ALLOWED_CACHE_TTL_DAYS.includes(parsed) ? parsed : DEFAULT_CACHE_TTL_DAYS;
  }

  function makeCacheKey(setCode, branchId) {
    return `${normalizeSetCode(setCode)}::${normalizeBranch(branchId)}`;
  }

  async function getConfiguredBranch() {
    try {
      if (chrome.storage?.sync) {
        const syncItems = await chrome.storage.sync.get(['admetaCaseBranch']);
        if (syncItems?.admetaCaseBranch) {
          return normalizeBranch(syncItems.admetaCaseBranch);
        }
      }
    } catch (_) {}
    try {
      if (chrome.storage?.local) {
        const localItems = await chrome.storage.local.get(['admetaCaseBranch']);
        if (localItems?.admetaCaseBranch) {
          return normalizeBranch(localItems.admetaCaseBranch);
        }
      }
    } catch (_) {}
    return DEFAULT_BRANCH;
  }

  async function getConfiguredCacheTtlDays() {
    try {
      if (chrome.storage?.sync) {
        const syncItems = await chrome.storage.sync.get([CACHE_TTL_STORAGE_KEY]);
        if (syncItems && syncItems[CACHE_TTL_STORAGE_KEY] !== undefined) {
          return normalizeCacheTtlDays(syncItems[CACHE_TTL_STORAGE_KEY]);
        }
      }
    } catch (_) {}
    try {
      if (chrome.storage?.local) {
        const localItems = await chrome.storage.local.get([CACHE_TTL_STORAGE_KEY]);
        if (localItems && localItems[CACHE_TTL_STORAGE_KEY] !== undefined) {
          return normalizeCacheTtlDays(localItems[CACHE_TTL_STORAGE_KEY]);
        }
      }
    } catch (_) {}
    return DEFAULT_CACHE_TTL_DAYS;
  }

  function getEffectiveExpiresAt(entry, ttlMs) {
    if (!entry || typeof entry !== 'object') return 0;
    if (typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt)) {
      return entry.createdAt + ttlMs;
    }
    if (typeof entry.expiresAt === 'number' && Number.isFinite(entry.expiresAt)) {
      return entry.expiresAt;
    }
    return 0;
  }

  function isEntryValid(entry, now = Date.now(), ttlMs = DEFAULT_CACHE_TTL_DAYS * DAY_MS) {
    if (!entry || typeof entry !== 'object') return false;
    if (!entry.url || !entry.message || !entry.setCode) return false;
    return getEffectiveExpiresAt(entry, ttlMs) > now;
  }

  function withComputedTtlFields(entry, ttlMs, now = Date.now()) {
    const expiresAt = getEffectiveExpiresAt(entry, ttlMs);
    const daysLeft = Math.max(1, Math.ceil((expiresAt - now) / DAY_MS));
    return {
      ...entry,
      expiresAt,
      daysLeft
    };
  }

  async function readAndPruneCache(ttlMs) {
    const effectiveTtlMs =
      typeof ttlMs === 'number' && ttlMs > 0
        ? ttlMs
        : (await getConfiguredCacheTtlDays()) * DAY_MS;
    const now = Date.now();
    let rawCache = {};
    try {
      const stored = await chrome.storage.local.get([CACHE_STORAGE_KEY]);
      if (stored && stored[CACHE_STORAGE_KEY] && typeof stored[CACHE_STORAGE_KEY] === 'object') {
        rawCache = stored[CACHE_STORAGE_KEY];
      }
    } catch (_) {
      rawCache = {};
    }

    const validEntries = [];
    let dirty = false;

    for (const [key, entry] of Object.entries(rawCache)) {
      if (!isEntryValid(entry, now, effectiveTtlMs)) {
        dirty = true;
        continue;
      }
      const canonicalKey = makeCacheKey(entry.setCode, entry.branchId);
      if (canonicalKey !== key) dirty = true;
      validEntries.push([canonicalKey, entry]);
    }

    validEntries.sort((a, b) => {
      const ta = a[1].lastUsedAt || a[1].createdAt || 0;
      const tb = b[1].lastUsedAt || b[1].createdAt || 0;
      return tb - ta;
    });

    if (validEntries.length > MAX_CACHE_ENTRIES) {
      validEntries.length = MAX_CACHE_ENTRIES;
      dirty = true;
    }

    const cleanMap = {};
    for (const [k, v] of validEntries) {
      cleanMap[k] = v;
    }

    if (dirty) {
      try {
        await chrome.storage.local.set({ [CACHE_STORAGE_KEY]: cleanMap });
      } catch (_) {}
    }

    return cleanMap;
  }

  async function saveCacheEntry(entry, ttlMs) {
    const cache = await readAndPruneCache(ttlMs);
    const key = makeCacheKey(entry.setCode, entry.branchId);
    cache[key] = entry;

    const entries = Object.entries(cache).sort((a, b) => {
      const ta = a[1].lastUsedAt || a[1].createdAt || 0;
      const tb = b[1].lastUsedAt || b[1].createdAt || 0;
      return tb - ta;
    });

    const trimmed = {};
    for (const [k, v] of entries.slice(0, MAX_CACHE_ENTRIES)) {
      trimmed[k] = v;
    }

    await chrome.storage.local.set({ [CACHE_STORAGE_KEY]: trimmed });
    return entry;
  }

  async function touchCacheEntry(key, ttlMs) {
    try {
      const cache = await readAndPruneCache(ttlMs);
      if (!cache[key]) return;
      cache[key].lastUsedAt = Date.now();
      await chrome.storage.local.set({ [CACHE_STORAGE_KEY]: cache });
    } catch (_) {}
  }

  function buildFallbackMessage(setCode, url) {
    return [
      '*เลือกเคสคอมของคุณ*',
      '',
      `กดดูรูปเคสทั้งหมด > ${url}`,
      '',
      '1. กดเลือกเคสที่ชอบ',
      '2. กด "คัดลอกข้อความ"',
      '3. กลับมาวางส่งในแชทนี้ได้เลยครับ',
      '',
      'เคสที่ขึ้นว่า "ฟรีในเซ็ต" = เปลี่ยนได้ฟรี',
      'เคสที่ขึ้นว่า "บวกเพิ่ม" = จ่ายเพิ่มตามราคาที่แสดง',
      '',
      `ชุดของคุณ: ${setCode}`,
      '',
      'แอดมินจะยืนยันราคาและสต็อกอีกครั้งก่อนชำระเงินครับ'
    ].join('\n');
  }

  async function persistWarmTabState() {
    try {
      if (!chrome.storage?.session) return;
      if (warmTabId === null) {
        await chrome.storage.session.remove([WARM_TAB_SESSION_KEY]);
      } else {
        await chrome.storage.session.set({
          [WARM_TAB_SESSION_KEY]: {
            tabId: warmTabId,
            lastUrl: warmTabLastUrl
          }
        });
      }
    } catch (_) {}
  }

  async function restoreWarmTabStateIfNeeded() {
    if (warmTabId !== null) return;
    try {
      if (!chrome.storage?.session) return;
      const stored = await chrome.storage.session.get([WARM_TAB_SESSION_KEY]);
      const state = stored?.[WARM_TAB_SESSION_KEY];
      if (state && typeof state.tabId === 'number') {
        warmTabId = state.tabId;
        warmTabLastUrl = String(state.lastUrl || '');
      }
    } catch (_) {}
  }

  function cancelWarmTabIdleClose() {
    if (warmTabIdleTimer !== null) {
      clearTimeout(warmTabIdleTimer);
      warmTabIdleTimer = null;
    }
    try {
      chrome.alarms?.clear(WARM_TAB_IDLE_ALARM);
    } catch (_) {}
  }

  function scheduleWarmTabIdleClose() {
    cancelWarmTabIdleClose();
    if (warmTabId === null) return;
    warmTabIdleTimer = setTimeout(() => {
      warmTabIdleTimer = null;
      if (!isWarmTabBusy) {
        closeWarmTab().catch(() => {});
      }
    }, WARM_TAB_IDLE_MS);
    try {
      chrome.alarms?.create(WARM_TAB_IDLE_ALARM, {
        delayInMinutes: WARM_TAB_IDLE_MS / 60000
      });
    } catch (_) {}
  }

  async function closeWarmTab(expectedTabId = null) {
    await restoreWarmTabStateIfNeeded();
    const targetId = expectedTabId !== null ? expectedTabId : warmTabId;
    if (expectedTabId === null || expectedTabId === warmTabId) {
      cancelWarmTabIdleClose();
      warmTabId = null;
      warmTabLastUrl = '';
      await persistWarmTabState();
    }
    if (typeof targetId === 'number') {
      try {
        await chrome.tabs.remove(targetId);
      } catch (_) {}
    }
  }

  if (chrome.tabs?.onRemoved) {
    chrome.tabs.onRemoved.addListener((removedTabId) => {
      if (warmTabId !== null && removedTabId === warmTabId) {
        cancelWarmTabIdleClose();
        warmTabId = null;
        warmTabLastUrl = '';
        persistWarmTabState().catch(() => {});
      }
    });
  }

  if (chrome.alarms?.onAlarm) {
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm?.name === WARM_TAB_IDLE_ALARM && !isWarmTabBusy) {
        closeWarmTab().catch(() => {});
      }
    });
  }

  function enqueueWarmTabTask(taskFn) {
    const run = warmTabQueue.then(async () => {
      isWarmTabBusy = true;
      cancelWarmTabIdleClose();
      try {
        return await taskFn();
      } finally {
        isWarmTabBusy = false;
      }
    });
    warmTabQueue = run.catch(() => {});
    return run;
  }

  async function getUsableWarmTabId() {
    await restoreWarmTabStateIfNeeded();
    if (typeof warmTabId !== 'number') return null;

    try {
      const tab = await chrome.tabs.get(warmTabId);
      const url = tab?.url || '';
      if (!tab || typeof tab.id !== 'number') {
        await closeWarmTab();
        return null;
      }
      if (ADMETA_LOGIN_URL_REGEX.test(url) || (url && !ADMETA_SPEC_BUILDER_URL_REGEX.test(url))) {
        await closeWarmTab(tab.id);
        return null;
      }
      return tab.id;
    } catch (_) {
      cancelWarmTabIdleClose();
      warmTabId = null;
      warmTabLastUrl = '';
      await persistWarmTabState();
      return null;
    }
  }

  async function runOnExistingWarmTab(tabId, setCode, branchId, prevUrl) {
    const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    let settled = false;
    let timeoutId = null;
    let onUpdatedListener = null;
    let onRemovedListener = null;

    try {
      return await new Promise((resolve) => {
        const finish = (payload) => {
          if (settled) return;
          settled = true;
          if (timeoutId !== null) {
            clearTimeout(timeoutId);
            timeoutId = null;
          }
          if (onUpdatedListener) {
            chrome.tabs.onUpdated.removeListener(onUpdatedListener);
            onUpdatedListener = null;
          }
          if (onRemovedListener) {
            chrome.tabs.onRemoved.removeListener(onRemovedListener);
            onRemovedListener = null;
          }
          pendingByReqId.delete(reqId);
          resolve(payload);
        };

        pendingByReqId.set(reqId, { finish });

        timeoutId = setTimeout(() => {
          finish({ ok: false, error: 'TIMEOUT' });
        }, REQUEST_TIMEOUT_MS);

        onUpdatedListener = (updatedTabId, changeInfo, tab) => {
          if (updatedTabId !== tabId) return;
          const url = changeInfo.url || tab?.url || '';
          if (url && ADMETA_LOGIN_URL_REGEX.test(url)) {
            finish({ ok: false, error: 'NOT_LOGGED_IN' });
          }
        };
        chrome.tabs.onUpdated.addListener(onUpdatedListener);

        onRemovedListener = (removedTabId) => {
          if (removedTabId === tabId) {
            finish({ ok: false, error: 'TAB_CLOSED', fallbackToFresh: true });
          }
        };
        chrome.tabs.onRemoved.addListener(onRemovedListener);

        chrome.tabs.sendMessage(
          tabId,
          {
            type: 'ADMETA_CASE_LINK_RUN',
            setCode,
            branchId,
            reqId,
            prevUrl: prevUrl || ''
          },
          (ack) => {
            if (chrome.runtime.lastError || !ack?.ok) {
              finish({
                ok: false,
                error: 'WARM_TAB_UNREACHABLE',
                detail: chrome.runtime.lastError?.message || '',
                fallbackToFresh: true
              });
            }
          }
        );
      });
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      if (onUpdatedListener) chrome.tabs.onUpdated.removeListener(onUpdatedListener);
      if (onRemovedListener) chrome.tabs.onRemoved.removeListener(onRemovedListener);
      pendingByReqId.delete(reqId);
    }
  }

  async function runOnFreshTab(setCode, branchId) {
    const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const targetUrl =
      `${SPEC_BUILDER_URL}#tts_case_link=${encodeURIComponent(setCode)}` +
      `&tts_branch=${encodeURIComponent(branchId)}` +
      `&tts_req=${encodeURIComponent(reqId)}`;

    let tabId = null;
    let settled = false;
    let timeoutId = null;
    let onUpdatedListener = null;
    let onRemovedListener = null;

    try {
      const result = await new Promise((resolve) => {
        const finish = (payload) => {
          if (settled) return;
          settled = true;
          if (timeoutId !== null) {
            clearTimeout(timeoutId);
            timeoutId = null;
          }
          if (onUpdatedListener) {
            chrome.tabs.onUpdated.removeListener(onUpdatedListener);
            onUpdatedListener = null;
          }
          if (onRemovedListener) {
            chrome.tabs.onRemoved.removeListener(onRemovedListener);
            onRemovedListener = null;
          }
          pendingByReqId.delete(reqId);
          resolve(payload);
        };

        pendingByReqId.set(reqId, { finish });

        timeoutId = setTimeout(() => {
          finish({ ok: false, error: 'TIMEOUT' });
        }, REQUEST_TIMEOUT_MS);

        onUpdatedListener = (updatedTabId, changeInfo, tab) => {
          if (tabId === null || updatedTabId !== tabId) return;
          const url = changeInfo.url || tab?.url || '';
          if (url && ADMETA_LOGIN_URL_REGEX.test(url)) {
            finish({ ok: false, error: 'NOT_LOGGED_IN' });
          }
        };
        chrome.tabs.onUpdated.addListener(onUpdatedListener);

        onRemovedListener = (removedTabId) => {
          if (tabId !== null && removedTabId === tabId) {
            tabId = null;
            finish({ ok: false, error: 'TAB_CLOSED' });
          }
        };
        chrome.tabs.onRemoved.addListener(onRemovedListener);

        chrome.tabs.create({ url: targetUrl, active: false }, (tab) => {
          if (chrome.runtime.lastError || !tab || typeof tab.id !== 'number') {
            finish({
              ok: false,
              error: 'TAB_CREATE_FAILED',
              detail: chrome.runtime.lastError?.message || ''
            });
            return;
          }
          tabId = tab.id;
          if (settled) {
            chrome.tabs.remove(tabId).catch?.(() => {});
            tabId = null;
          }
        });
      });

      return { result, tabId };
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
      if (onUpdatedListener) chrome.tabs.onUpdated.removeListener(onUpdatedListener);
      if (onRemovedListener) chrome.tabs.onRemoved.removeListener(onRemovedListener);
      pendingByReqId.delete(reqId);
    }
  }

  async function finalizeSuccessResult(setCode, branchId, rawData, keepTabId) {
    const ttlDays = await getConfiguredCacheTtlDays();
    const ttlMs = ttlDays * DAY_MS;
    const now = Date.now();
    const url = String(rawData.url).trim();
    const message = String(rawData.message || '').trim() || buildFallbackMessage(setCode, url);
    const entry = {
      setCode,
      branchId,
      url,
      message,
      caseName: String(rawData.caseName || '').trim(),
      stockCount: typeof rawData.stockCount === 'number' ? rawData.stockCount : null,
      branchLabel: String(rawData.branchLabel || '').trim(),
      createdAt: now,
      expiresAt: now + ttlMs,
      lastUsedAt: now
    };
    await saveCacheEntry(entry, ttlMs);

    if (typeof keepTabId === 'number') {
      warmTabId = keepTabId;
      warmTabLastUrl = url;
      await persistWarmTabState();
      scheduleWarmTabIdleClose();
    }

    return {
      ok: true,
      fromCache: false,
      ttlDays,
      data: withComputedTtlFields(entry, ttlMs, now)
    };
  }

  function generateCaseLinkViaTab(setCode, branchId) {
    return enqueueWarmTabTask(async () => {
      // 1. Try reusing the warm background SpecBuddy V2 tab first
      const existingTabId = await getUsableWarmTabId();
      if (existingTabId !== null) {
        const warmResult = await runOnExistingWarmTab(
          existingTabId,
          setCode,
          branchId,
          warmTabLastUrl
        );

        if (warmResult && warmResult.ok && warmResult.data?.url) {
          return finalizeSuccessResult(setCode, branchId, warmResult.data, existingTabId);
        }

        // Close warm tab on unreachable, NOT_LOGGED_IN, or any error
        await closeWarmTab(existingTabId);

        if (!warmResult?.fallbackToFresh) {
          return {
            ok: false,
            error: warmResult?.error || 'UNKNOWN_ERROR',
            detail: warmResult?.detail || ''
          };
        }
      }

      // 2. Cold boot a fresh background SpecBuddy V2 tab
      const { result, tabId } = await runOnFreshTab(setCode, branchId);
      if (result && result.ok && result.data?.url) {
        return finalizeSuccessResult(setCode, branchId, result.data, tabId);
      }

      // Immediately close the tab on NOT_LOGGED_IN or error
      if (typeof tabId === 'number') {
        await closeWarmTab(tabId);
      }

      return {
        ok: false,
        error: result?.error || 'UNKNOWN_ERROR',
        detail: result?.detail || ''
      };
    });
  }

  async function handleCaseLinkGet(msg) {
    const setCode = normalizeSetCode(msg?.setCode);
    if (!setCode) {
      return { ok: false, error: 'INVALID_SET_CODE' };
    }

    const branchId = msg?.branchId ? normalizeBranch(msg.branchId) : await getConfiguredBranch();
    const forceRefresh = Boolean(msg?.forceRefresh);
    const cacheKey = makeCacheKey(setCode, branchId);
    const ttlDays = await getConfiguredCacheTtlDays();
    const ttlMs = ttlDays * DAY_MS;

    if (!forceRefresh) {
      const now = Date.now();
      const cache = await readAndPruneCache(ttlMs);
      const cached = cache[cacheKey];
      if (cached && isEntryValid(cached, now, ttlMs)) {
        touchCacheEntry(cacheKey, ttlMs);
        return {
          ok: true,
          fromCache: true,
          ttlDays,
          data: withComputedTtlFields(cached, ttlMs, now)
        };
      }
    }

    // Deduplicate concurrent requests for the same set + branch
    if (inFlightByKey.has(cacheKey)) {
      return inFlightByKey.get(cacheKey);
    }

    const promise = generateCaseLinkViaTab(setCode, branchId).finally(() => {
      inFlightByKey.delete(cacheKey);
    });
    inFlightByKey.set(cacheKey, promise);
    return promise;
  }

  async function handleCacheList() {
    const ttlDays = await getConfiguredCacheTtlDays();
    const ttlMs = ttlDays * DAY_MS;
    const now = Date.now();
    const cache = await readAndPruneCache(ttlMs);
    const items = Object.values(cache)
      .sort((a, b) => {
        const ta = a.lastUsedAt || a.createdAt || 0;
        const tb = b.lastUsedAt || b.createdAt || 0;
        return tb - ta;
      })
      .map((entry) => withComputedTtlFields(entry, ttlMs, now));
    return {
      ok: true,
      items,
      count: items.length,
      ttlDays
    };
  }

  async function handleCacheClear() {
    await chrome.storage.local.set({ [CACHE_STORAGE_KEY]: {} });
    return { ok: true };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;

    if (msg.type === 'ADMETA_CASE_LINK_RESULT') {
      const reqId = String(msg.reqId || '');
      const pending = pendingByReqId.get(reqId);
      if (pending) {
        pending.finish({
          ok: Boolean(msg.ok),
          data: msg.data || null,
          error: msg.error || '',
          detail: msg.detail || ''
        });
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'ADMETA_CASE_LINK_GET') {
      handleCaseLinkGet(msg)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: 'INTERNAL_ERROR', detail: String(err?.message || err) }));
      return true;
    }

    if (msg.type === 'ADMETA_CASE_LINK_CACHE_LIST') {
      handleCacheList()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, items: [], count: 0, error: String(err?.message || err) }));
      return true;
    }

    if (msg.type === 'ADMETA_CASE_LINK_CACHE_CLEAR') {
      handleCacheClear()
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }

    return false;
  });
})();
