(function (root) {
  'use strict';

  function getI18n() {
    if (root.GFRS_I18N) return root.GFRS_I18N;
    if (typeof require === 'function') return require('./i18n.js');
    return null;
  }

  const STORAGE_KEYS = {
    SETTINGS: 'gfrs_settings',
    CACHE: 'gfrs_cache',
    RECENT_LOCATIONS: 'gfrs_recent_locations'
  };

  const MAX_CACHED_FLIGHTS = 50;
  const MAX_RECENT_LOCATIONS = 10;
  const MAX_SEARCH_LOCATIONS_PER_SIDE = 5;

  const PRESET_REGIONS = [
    { id: 'hk', label: '🇭🇰 香港', gl: 'HK', curr: 'HKD' },
    { id: 'jp', label: '🇯🇵 日本', gl: 'JP', curr: 'JPY' },
    { id: 'ph', label: '🇵🇭 菲律宾', gl: 'PH', curr: 'PHP' },
    { id: 'us', label: '🇺🇸 美国', gl: 'US', curr: 'USD' },
    { id: 'tw', label: '🇹🇼 中国台湾', gl: 'TW', curr: 'TWD' },
    { id: 'cn', label: '🇨🇳 中国大陆', gl: 'CN', curr: 'CNY' },
    { id: 'sg', label: '🇸🇬 新加坡', gl: 'SG', curr: 'SGD' },
    { id: 'th', label: '🇹🇭 泰国', gl: 'TH', curr: 'THB' },
    { id: 'gb', label: '🇬🇧 英国', gl: 'GB', curr: 'GBP' },
    { id: 'kr', label: '🇰🇷 韩国', gl: 'KR', curr: 'KRW' },
    { id: 'au', label: '🇦🇺 澳大利亚', gl: 'AU', curr: 'AUD' },
    { id: 'ca', label: '🇨🇦 加拿大', gl: 'CA', curr: 'CAD' }
  ];

  const DEFAULT_SETTINGS = {
    regions: [
      { id: 'hk', label: '🇭🇰 香港', gl: 'HK', curr: 'HKD', enabled: true },
      { id: 'jp', label: '🇯🇵 日本', gl: 'JP', curr: 'JPY', enabled: true },
      { id: 'ph', label: '🇵🇭 菲律宾', gl: 'PH', curr: 'PHP', enabled: true },
      { id: 'us', label: '🇺🇸 美国', gl: 'US', curr: 'USD', enabled: true }
    ],
    betweenRegionsDelayMs: 4000,
    jitterMs: 1500,
    pageRenderWaitMs: 3500,
    minBookingOptions: 2,
    maxRetriesIfIncomplete: 3,
    keepHl: true,
    useCurrentPageCurrency: false,
    autoExpandBookingOptions: true
  };

  function normalizeSpace(str) {
    if (typeof str !== 'string') return '';
    return str.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function clampNumber(value, min, max, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  function getDefaultRegions(lang) {
    const I18N = getI18n();
    if (I18N && typeof I18N.getDefaultRegionsForLanguage === 'function') {
      return I18N.getDefaultRegionsForLanguage(lang);
    }
    return DEFAULT_SETTINGS.regions.map((item) => ({ ...item }));
  }

  function sanitizeSettings(raw, browserLangOverride) {
    const I18N = getI18n();
    const src = raw && typeof raw === 'object' ? raw : {};
    const explicitLang = I18N ? I18N.normalizeLanguage(src.language) : '';
    const detectedLang = I18N ? I18N.detectDefaultLanguage(browserLangOverride) : 'zh-CN';
    const language = explicitLang || detectedLang;
    const seenIds = new Set();
    const cleanedRegions = [];

    if (Array.isArray(src.regions)) {
      for (let i = 0; i < src.regions.length; i += 1) {
        const entry = src.regions[i];
        if (!entry || typeof entry !== 'object') continue;
        const gl = String(entry.gl || '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
        const curr = String(entry.curr || '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
        if (!gl || !curr) continue;

        let id = String(entry.id || `${gl.toLowerCase()}_${curr.toLowerCase()}`).trim().toLowerCase();
        if (!id) id = `r_${i}`;
        while (seenIds.has(id)) {
          id = `${id}_${i}`;
        }
        seenIds.add(id);

        const rawLabel = normalizeSpace(String(entry.label || ''));
        const isKnownPreset = I18N ? I18N.isKnownPresetLabel(gl, rawLabel) : false;
        const customLabel =
          typeof entry.customLabel === 'boolean'
            ? entry.customLabel
            : Boolean(rawLabel) && !isKnownPreset;

        const label = customLabel
          ? rawLabel || `${gl} (${curr})`
          : I18N
            ? I18N.getRegionDisplayLabel({ id, gl, curr, label: rawLabel, customLabel: false }, language)
            : rawLabel || `${gl} (${curr})`;

        cleanedRegions.push({
          id,
          label,
          gl,
          curr,
          customLabel,
          enabled: entry.enabled !== false
        });
      }
    }

    return {
      language,
      regions: cleanedRegions.length > 0 ? cleanedRegions : getDefaultRegions(language),
      betweenRegionsDelayMs: Math.round(
        clampNumber(src.betweenRegionsDelayMs, 1500, 60000, DEFAULT_SETTINGS.betweenRegionsDelayMs)
      ),
      jitterMs: Math.round(clampNumber(src.jitterMs, 0, 30000, DEFAULT_SETTINGS.jitterMs)),
      pageRenderWaitMs: Math.round(
        clampNumber(src.pageRenderWaitMs, 1000, 20000, DEFAULT_SETTINGS.pageRenderWaitMs)
      ),
      minBookingOptions: Math.round(
        clampNumber(src.minBookingOptions, 1, 5, DEFAULT_SETTINGS.minBookingOptions)
      ),
      maxRetriesIfIncomplete: Math.round(
        clampNumber(src.maxRetriesIfIncomplete, 1, 5, DEFAULT_SETTINGS.maxRetriesIfIncomplete)
      ),
      keepHl: src.keepHl !== undefined ? Boolean(src.keepHl) : DEFAULT_SETTINGS.keepHl,
      useCurrentPageCurrency:
        src.useCurrentPageCurrency !== undefined
          ? Boolean(src.useCurrentPageCurrency)
          : DEFAULT_SETTINGS.useCurrentPageCurrency,
      autoExpandBookingOptions:
        src.autoExpandBookingOptions !== undefined
          ? Boolean(src.autoExpandBookingOptions)
          : DEFAULT_SETTINGS.autoExpandBookingOptions
    };
  }

  function validateRegionDrafts(regions, useCurrentPageCurrency, lang) {
    const I18N = getI18n();
    const activeLang = (I18N && (I18N.normalizeLanguage(lang) || I18N.detectDefaultLanguage())) || 'en';
    const fail = (errorCode, fallbackMsg) => ({
      ok: false,
      errorCode,
      error: I18N ? I18N.t(activeLang, errorCode) : fallbackMsg
    });

    if (!Array.isArray(regions) || regions.length === 0) {
      return fail('errors_regions_min_one', '至少需要保留 1 个国家/货币组合');
    }

    const fallbackCurr =
      regions
        .map((r) => String((r && r.curr) || '').trim().toUpperCase())
        .find((c) => /^[A-Z]{3,4}$/.test(c)) || 'USD';

    const prepared = [];
    for (const r of regions) {
      const gl = String((r && r.gl) || '').trim().toUpperCase();
      let curr = String((r && r.curr) || '').trim().toUpperCase();
      if (!gl) {
        return fail('errors_region_empty_gl', '存在空的国家代码 (gl)，请填写完整后再保存');
      }
      if (!curr) {
        if (!useCurrentPageCurrency) {
          return fail(
            'errors_region_empty_curr',
            '存在空的国家代码 (gl) 或货币代码 (curr)，请填写完整后再保存'
          );
        }
        curr = fallbackCurr;
      }
      prepared.push({ ...r, gl, curr });
    }

    const enabledCount = prepared.filter((r) => r.enabled !== false).length;
    if (enabledCount === 0) {
      return fail('errors_regions_none_enabled', '请至少勾选启用 1 个国家/货币组合');
    }

    return { ok: true, regions: prepared };
  }

  function getRegionKey(gl, curr) {
    return `${String(gl || '').trim().toUpperCase()}|${String(curr || '').trim().toUpperCase()}`;
  }

  function getCurrentRegionFromUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      const gl = (url.searchParams.get('gl') || '').trim().toUpperCase();
      const curr = (url.searchParams.get('curr') || '').trim().toUpperCase();
      return { gl, curr, key: getRegionKey(gl, curr) };
    } catch (_) {
      return { gl: '', curr: '', key: '|' };
    }
  }

  function isBookingPageUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      return url.pathname.startsWith('/travel/flights/booking');
    } catch (_) {
      return false;
    }
  }

  function isSearchPageUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      return url.pathname.startsWith('/travel/flights/search');
    } catch (_) {
      return false;
    }
  }

  function getLocationKey(type, code) {
    return `${Number(type) || 1}|${String(code || '').trim()}`;
  }

  function mergeRecentLocations(existingList, incomingItems, maxCount = MAX_RECENT_LOCATIONS) {
    const map = new Map();
    const orderedKeys = [];

    const addEntry = (item, toFront) => {
      if (!item || !String(item.code || '').trim()) return;
      const type = Number(item.type) || 1;
      const code = String(item.code).trim();
      const key = getLocationKey(type, code);
      const label = normalizeSpace(String(item.label || ''));
      const prev = map.get(key);

      if (prev) {
        if (label && label !== code && (!prev.label || prev.label === prev.code)) {
          prev.label = label;
        }
        if (toFront) {
          const idx = orderedKeys.indexOf(key);
          if (idx > -1) orderedKeys.splice(idx, 1);
          orderedKeys.unshift(key);
        }
      } else {
        map.set(key, {
          type,
          code,
          label: label || code
        });
        if (toFront) {
          orderedKeys.unshift(key);
        } else {
          orderedKeys.push(key);
        }
      }
    };

    if (Array.isArray(existingList)) {
      for (const item of existingList) addEntry(item, false);
    }
    if (Array.isArray(incomingItems)) {
      for (let i = incomingItems.length - 1; i >= 0; i -= 1) {
        addEntry(incomingItems[i], true);
      }
    }

    return orderedKeys.slice(0, maxCount).map((k) => map.get(k));
  }

  function fnv1aHex(str, seed) {
    let hash = seed >>> 0;
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  }

  function getFlightKey(rawUrl) {
    try {
      const url = new URL(rawUrl);
      const tfs = url.searchParams.get('tfs');
      if (!tfs) return null;
      return `f_${fnv1aHex(tfs, 0x811c9dc5)}${fnv1aHex(tfs, 0x9e3779b9)}`;
    } catch (_) {
      return null;
    }
  }

  function buildRegionUrl(rawUrl, gl, curr, keepHl = true) {
    const url = new URL(rawUrl);
    url.searchParams.set('gl', String(gl || '').trim().toUpperCase());
    url.searchParams.set('curr', String(curr || '').trim().toUpperCase());
    if (!keepHl) {
      url.searchParams.delete('hl');
    }
    return url.toString();
  }

  function extractFirstNumericToken(text) {
    const cleaned = normalizeSpace(text);
    if (!cleaned) return null;
    const match = cleaned.match(/\d[\d,]*(?:\.\d+)?/);
    if (!match) return null;
    const parsed = Number(match[0].replace(/,/g, ''));
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return parsed;
  }

  function parsePriceNumber(ariaLabel, displayText) {
    const fromAria = extractFirstNumericToken(ariaLabel);
    if (fromAria !== null) return fromAria;
    return extractFirstNumericToken(displayText);
  }

  function mergePriceRecord(existing, incoming, options) {
    const opts = options && typeof options === 'object' ? options : {};
    const incrementVisit = opts.incrementVisit !== false;

    if (!incoming || !Number.isFinite(incoming.amount) || incoming.amount <= 0) {
      return existing || null;
    }

    const now = Number.isFinite(incoming.checkedAt) ? incoming.checkedAt : Date.now();
    const incomingOptionCount = Number.isFinite(incoming.optionCount) ? incoming.optionCount : 0;
    const incomingVisibleCount = Number.isFinite(incoming.visibleOptionCount)
      ? incoming.visibleOptionCount
      : incomingOptionCount;
    const incomingComplete = Boolean(incoming.isComplete);
    const primaryText = normalizeSpace(incoming.primaryText || '');
    const secondaryText = normalizeSpace(incoming.secondaryText || '');
    const altDualCurrencyText = normalizeSpace(incoming.altDualCurrencyText || '');
    const provider = normalizeSpace(incoming.provider || '');

    if (!existing) {
      return {
        amount: incoming.amount,
        primaryText,
        secondaryText,
        altDualCurrencyText,
        provider,
        isComplete: incomingComplete,
        source: incoming.source || 'summary',
        checkedAt: now,
        lastAmount: incoming.amount,
        lastPrimaryText: primaryText,
        lastSecondaryText: secondaryText,
        lastCheckedAt: now,
        visitCount: incrementVisit ? 1 : 0,
        maxOptionCount: incomingOptionCount,
        visibleOptionCount: incomingVisibleCount
      };
    }

    const existingComplete = Boolean(existing.isComplete);
    const shouldReplaceDisplayed = incomingComplete || !existingComplete;

    const next = {
      ...existing,
      lastAmount: incoming.amount,
      lastPrimaryText: primaryText || existing.lastPrimaryText || '',
      lastSecondaryText: secondaryText || existing.lastSecondaryText || '',
      lastCheckedAt: now,
      visitCount: (Number(existing.visitCount) || 0) + (incrementVisit ? 1 : 0),
      maxOptionCount: incomingComplete
        ? incomingOptionCount
        : Math.max(Number(existing.maxOptionCount) || 0, incomingOptionCount)
    };

    if (shouldReplaceDisplayed) {
      if (existingComplete && incomingComplete && existing.amount !== incoming.amount) {
        next.previousAmount = existing.amount;
        next.previousPrimaryText = existing.primaryText || '';
      }
      const sameAmountAndCompleteness =
        existingComplete === incomingComplete && incoming.amount === existing.amount;

      next.amount = incoming.amount;
      next.primaryText = primaryText || (sameAmountAndCompleteness ? existing.primaryText || '' : '');
      next.secondaryText = sameAmountAndCompleteness
        ? secondaryText || existing.secondaryText || ''
        : secondaryText;
      next.altDualCurrencyText = sameAmountAndCompleteness
        ? altDualCurrencyText || existing.altDualCurrencyText || ''
        : altDualCurrencyText;
      next.provider = sameAmountAndCompleteness ? provider || existing.provider || '' : provider;
      next.isComplete = incomingComplete;
      next.source = incoming.source || existing.source || 'summary';
      next.checkedAt = now;
      next.visibleOptionCount = sameAmountAndCompleteness
        ? Math.max(Number(existing.visibleOptionCount) || 0, incomingVisibleCount)
        : incomingVisibleCount;
    }

    return next;
  }

  function hasChromeStorage() {
    try {
      return (
        typeof chrome !== 'undefined' &&
        Boolean(chrome.runtime && chrome.runtime.id) &&
        Boolean(chrome.storage && chrome.storage.local)
      );
    } catch (_) {
      return false;
    }
  }

  function storageGet(keys) {
    if (!hasChromeStorage()) return Promise.resolve({});
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (result) => {
          if (chrome.runtime && chrome.runtime.lastError) {
            resolve({});
            return;
          }
          resolve(result || {});
        });
      } catch (_) {
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    if (!hasChromeStorage()) return Promise.resolve();
    return new Promise((resolve) => {
      try {
        chrome.storage.local.set(obj, () => {
          void (chrome.runtime && chrome.runtime.lastError);
          resolve();
        });
      } catch (_) {
        resolve();
      }
    });
  }

  async function loadSettings() {
    const data = await storageGet([STORAGE_KEYS.SETTINGS]);
    return sanitizeSettings(data[STORAGE_KEYS.SETTINGS]);
  }

  async function saveSettings(raw) {
    const clean = sanitizeSettings(raw);
    await storageSet({ [STORAGE_KEYS.SETTINGS]: clean });
    return clean;
  }

  function pruneCache(cache) {
    const entries = Object.entries(cache || {});
    if (entries.length <= MAX_CACHED_FLIGHTS) return cache || {};
    entries.sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0));
    const pruned = {};
    for (let i = 0; i < MAX_CACHED_FLIGHTS; i += 1) {
      pruned[entries[i][0]] = entries[i][1];
    }
    return pruned;
  }

  async function loadFlightPrices(flightKey) {
    if (!flightKey) return {};
    const data = await storageGet([STORAGE_KEYS.CACHE]);
    const cache = data[STORAGE_KEYS.CACHE] || {};
    return (cache[flightKey] && cache[flightKey].regions) || {};
  }

  let storageWriteQueue = Promise.resolve();

  function enqueueStorageWrite(taskFn) {
    const run = storageWriteQueue.then(taskFn, taskFn);
    storageWriteQueue = run.catch(() => {});
    return run;
  }

  function mergeFlightMeta(existingMeta, incomingMeta) {
    const prev = existingMeta && typeof existingMeta === 'object' ? existingMeta : {};
    const next = incomingMeta && typeof incomingMeta === 'object' ? incomingMeta : {};
    if (!existingMeta && !incomingMeta) return undefined;
    return {
      routeText: normalizeSpace(next.routeText || '') || prev.routeText || '',
      dateText: normalizeSpace(next.dateText || '') || prev.dateText || '',
      flightText: normalizeSpace(next.flightText || '') || prev.flightText || '',
      stopsText: normalizeSpace(next.stopsText || '') || prev.stopsText || '',
      legStopCounts: Array.isArray(next.legStopCounts) && next.legStopCounts.length > 0
        ? next.legStopCounts.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n >= 0)
        : Array.isArray(prev.legStopCounts)
          ? prev.legStopCounts
          : [],
      legTimes: Array.isArray(next.legTimes) && next.legTimes.length > 0
        ? next.legTimes
        : Array.isArray(prev.legTimes)
          ? prev.legTimes
          : [],
      tripType: Number.isFinite(Number(next.tripType)) ? Number(next.tripType) : prev.tripType || 2,
      originCodes: Array.isArray(next.originCodes) && next.originCodes.length > 0
        ? next.originCodes
        : prev.originCodes || [],
      destinationCodes: Array.isArray(next.destinationCodes) && next.destinationCodes.length > 0
        ? next.destinationCodes
        : prev.destinationCodes || [],
      bookingUrl: next.bookingUrl || prev.bookingUrl || ''
    };
  }

  async function saveRegionPrice(flightKey, regionKey, incoming, opts) {
    if (!flightKey || !regionKey || !incoming) return {};
    return enqueueStorageWrite(async () => {
      const data = await storageGet([STORAGE_KEYS.CACHE]);
      const cache = data[STORAGE_KEYS.CACHE] && typeof data[STORAGE_KEYS.CACHE] === 'object'
        ? { ...data[STORAGE_KEYS.CACHE] }
        : {};
      const existingFlight = cache[flightKey] && typeof cache[flightKey] === 'object'
        ? cache[flightKey]
        : { updatedAt: 0, regions: {} };
      const regions = { ...(existingFlight.regions || {}) };
      const merged = mergePriceRecord(regions[regionKey], incoming, opts);
      if (!merged) return regions;
      regions[regionKey] = merged;
      const meta = mergeFlightMeta(existingFlight.meta, opts && opts.meta);
      cache[flightKey] = {
        updatedAt: Date.now(),
        ...(meta ? { meta } : {}),
        regions
      };
      await storageSet({ [STORAGE_KEYS.CACHE]: pruneCache(cache) });
      return regions;
    });
  }

  async function saveFlightMeta(flightKey, incomingMeta) {
    if (!flightKey || !incomingMeta) return null;
    return enqueueStorageWrite(async () => {
      const data = await storageGet([STORAGE_KEYS.CACHE]);
      const cache = data[STORAGE_KEYS.CACHE] && typeof data[STORAGE_KEYS.CACHE] === 'object'
        ? { ...data[STORAGE_KEYS.CACHE] }
        : {};
      const existingFlight = cache[flightKey] && typeof cache[flightKey] === 'object'
        ? cache[flightKey]
        : { updatedAt: 0, regions: {} };
      const meta = mergeFlightMeta(existingFlight.meta, incomingMeta);
      if (!meta) return null;
      cache[flightKey] = {
        updatedAt: Date.now(),
        meta,
        regions: existingFlight.regions || {}
      };
      await storageSet({ [STORAGE_KEYS.CACHE]: pruneCache(cache) });
      return meta;
    });
  }

  async function loadAllCachedFlights() {
    const data = await storageGet([STORAGE_KEYS.CACHE]);
    const cache = data[STORAGE_KEYS.CACHE] || {};
    return Object.entries(cache)
      .filter(([, entry]) => {
        if (!entry || typeof entry !== 'object') return false;
        const hasRegions = entry.regions && Object.keys(entry.regions).length > 0;
        const hasMeta = entry.meta && typeof entry.meta === 'object' && Boolean(entry.meta.routeText);
        return hasRegions || hasMeta;
      })
      .map(([flightKey, entry]) => ({
        flightKey,
        updatedAt: Number(entry.updatedAt) || 0,
        meta: entry.meta || null,
        regions: entry.regions || {}
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function deleteCachedFlight(flightKey) {
    return clearFlightPrices(flightKey);
  }

  async function clearFlightPrices(flightKey) {
    if (!flightKey) return;
    return enqueueStorageWrite(async () => {
      const data = await storageGet([STORAGE_KEYS.CACHE]);
      const cache = data[STORAGE_KEYS.CACHE] && typeof data[STORAGE_KEYS.CACHE] === 'object'
        ? { ...data[STORAGE_KEYS.CACHE] }
        : {};
      if (cache[flightKey]) {
        delete cache[flightKey];
        await storageSet({ [STORAGE_KEYS.CACHE]: cache });
      }
    });
  }

  async function clearAllCache() {
    return enqueueStorageWrite(async () => {
      await storageSet({ [STORAGE_KEYS.CACHE]: {} });
    });
  }

  async function getCacheStats() {
    const data = await storageGet([STORAGE_KEYS.CACHE, STORAGE_KEYS.RECENT_LOCATIONS]);
    const cache = data[STORAGE_KEYS.CACHE] || {};
    const recent = data[STORAGE_KEYS.RECENT_LOCATIONS] || {};
    return {
      flightCount: Object.keys(cache).length,
      recentOriginsCount: Array.isArray(recent.origins) ? recent.origins.length : 0,
      recentDestinationsCount: Array.isArray(recent.destinations) ? recent.destinations.length : 0
    };
  }

  async function loadRecentLocations() {
    const data = await storageGet([STORAGE_KEYS.RECENT_LOCATIONS]);
    const raw = data[STORAGE_KEYS.RECENT_LOCATIONS];
    if (!raw || typeof raw !== 'object') {
      return { origins: [], destinations: [], labels: {} };
    }
    return {
      origins: Array.isArray(raw.origins) ? raw.origins : [],
      destinations: Array.isArray(raw.destinations) ? raw.destinations : [],
      labels: raw.labels && typeof raw.labels === 'object' ? raw.labels : {}
    };
  }

  async function recordRecentLocations(origins, destinations) {
    return enqueueStorageWrite(async () => {
      const current = await loadRecentLocations();
      const labels = { ...current.labels };

      const enrichWithKnownLabel = (list) =>
        (Array.isArray(list) ? list : []).map((item) => {
          const key = getLocationKey(item.type, item.code);
          const incomingLabel = normalizeSpace(String(item.label || ''));
          if (incomingLabel && incomingLabel !== item.code) {
            labels[key] = incomingLabel;
          }
          return {
            type: Number(item.type) || 1,
            code: String(item.code || '').trim(),
            label: labels[key] || incomingLabel || String(item.code || '').trim()
          };
        });

      const next = {
        origins: mergeRecentLocations(current.origins, enrichWithKnownLabel(origins), MAX_RECENT_LOCATIONS),
        destinations: mergeRecentLocations(
          current.destinations,
          enrichWithKnownLabel(destinations),
          MAX_RECENT_LOCATIONS
        ),
        labels
      };

      await storageSet({ [STORAGE_KEYS.RECENT_LOCATIONS]: next });
      return next;
    });
  }

  async function clearRecentLocations(kind = 'all') {
    return enqueueStorageWrite(async () => {
      const current = await loadRecentLocations();
      const next = {
        origins: kind === 'origin' || kind === 'all' ? [] : current.origins,
        destinations: kind === 'destination' || kind === 'all' ? [] : current.destinations,
        labels: current.labels
      };
      await storageSet({ [STORAGE_KEYS.RECENT_LOCATIONS]: next });
      return next;
    });
  }

  function collectLocationsFromParsedTfs(parsedTfs, labelsByLeg = [], existingLabels = {}) {
    if (!parsedTfs || !Array.isArray(parsedTfs.legs) || parsedTfs.legs.length === 0) {
      return { origins: [], destinations: [] };
    }

    const targetLegs = parsedTfs.tripType === 3 ? parsedTfs.legs : [parsedTfs.legs[0]];
    const origins = [];
    const destinations = [];

    const enrichList = (items, domLabels) =>
      (Array.isArray(items) ? items : []).map((loc, idx) => {
        const key = getLocationKey(loc.type, loc.code);
        const domLabel =
          Array.isArray(domLabels) && domLabels.length === items.length && domLabels[idx]
            ? normalizeSpace(domLabels[idx])
            : '';
        const cachedLabel = existingLabels && existingLabels[key] ? existingLabels[key] : '';
        return {
          type: Number(loc.type) || 1,
          code: String(loc.code || '').trim(),
          label: domLabel || cachedLabel || String(loc.code || '').trim()
        };
      });

    targetLegs.forEach((leg, legIdx) => {
      const legLabels = Array.isArray(labelsByLeg) && labelsByLeg[legIdx] ? labelsByLeg[legIdx] : {};
      origins.push(...enrichList(leg.origins, legLabels.originLabels));
      destinations.push(...enrichList(leg.destinations, legLabels.destinationLabels));
    });

    return { origins, destinations };
  }

  async function recordLocationsFromTfs(parsedTfs, labelsByLeg = []) {
    const current = await loadRecentLocations();
    const collected = collectLocationsFromParsedTfs(parsedTfs, labelsByLeg, current.labels);
    if (collected.origins.length === 0 && collected.destinations.length === 0) {
      return current;
    }
    return recordRecentLocations(collected.origins, collected.destinations);
  }

  const api = {
    STORAGE_KEYS,
    MAX_CACHED_FLIGHTS,
    MAX_RECENT_LOCATIONS,
    MAX_SEARCH_LOCATIONS_PER_SIDE,
    PRESET_REGIONS,
    DEFAULT_SETTINGS,
    getDefaultRegions,
    normalizeSpace,
    sanitizeSettings,
    validateRegionDrafts,
    getRegionKey,
    getCurrentRegionFromUrl,
    isBookingPageUrl,
    isSearchPageUrl,
    getLocationKey,
    mergeRecentLocations,
    collectLocationsFromParsedTfs,
    recordLocationsFromTfs,
    getFlightKey,
    buildRegionUrl,
    parsePriceNumber,
    mergePriceRecord,
    loadSettings,
    saveSettings,
    loadFlightPrices,
    loadAllCachedFlights,
    saveRegionPrice,
    saveFlightMeta,
    clearFlightPrices,
    deleteCachedFlight,
    clearAllCache,
    getCacheStats,
    loadRecentLocations,
    recordRecentLocations,
    clearRecentLocations
  };

  root.GFRS = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
