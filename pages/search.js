(function (root) {
  'use strict';

  function getGfrs() {
    if (root.GFRS) return root.GFRS;
    if (typeof require === 'function') return require('../shared.js');
    throw new Error('GFRS shared module not loaded');
  }

  function getTfs() {
    if (root.GFRS_TFS) return root.GFRS_TFS;
    if (typeof require === 'function') return require('../tfs.js');
    throw new Error('GFRS_TFS module not loaded');
  }

  function getCurr() {
    if (root.GFRS_CURRENCY) return root.GFRS_CURRENCY;
    if (typeof require === 'function') return require('../currency.js');
    throw new Error('GFRS_CURRENCY module not loaded');
  }

  const SEARCH_TARGET_KEY = 'gfrs_search_active_target';
  const HISTORY_OPEN_KEY = 'gfrs_history_table_open';
  const HISTORY_FILTER_KEY = 'gfrs_history_table_filter';
  const TARGET_TTL_MS = 15 * 60 * 1000;

  let recentLocations = { origins: [], destinations: [], labels: {} };
  let cachedFlights = [];
  let currentTfsLocations = null;
  let activeTarget = null;
  let searchLabelTimer = null;
  let listenersAttached = false;
  let currentCtx = null;

  // ---------------------------------------------------------------------------
  // Search DOM Parsers & Target Detection (Pure, Offline-Testable)
  // ---------------------------------------------------------------------------
  function splitInputValues(raw) {
    const gfrs = getGfrs();
    const val = gfrs.normalizeSpace(raw || '');
    if (!val) return [];
    return val
      .split(/[,，、]/)
      .map((s) => gfrs.normalizeSpace(s))
      .filter(Boolean);
  }

  function readInputText(el) {
    if (!el) return '';
    return el.value || (el.getAttribute ? el.getAttribute('value') : '') || '';
  }

  function extractSearchLegLabels(doc) {
    const gfrs = getGfrs();
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];

    let legContainers = Array.from(doc.querySelectorAll('[jsname="NG00W"] [jsname="snKmsc"]'));
    if (legContainers.length === 0) {
      legContainers = Array.from(doc.querySelectorAll('[jsname="snKmsc"]'));
    }

    if (legContainers.length > 0) {
      return legContainers.map((legEl) => {
        const origInput =
          legEl.querySelector('[jsname="FDWhSe"] input[jsname="yrriRe"]') ||
          legEl.querySelector('[jsname="FDWhSe"] input');
        const destInput =
          legEl.querySelector('[jsname="iOyk4d"] input[jsname="yrriRe"]') ||
          legEl.querySelector('[jsname="iOyk4d"] input');
        return {
          originLabels: splitInputValues(readInputText(origInput)),
          destinationLabels: splitInputValues(readInputText(destInput))
        };
      });
    }

    // Fallback for simplified/legacy layouts
    const inputs = Array.from(doc.querySelectorAll('input[aria-label]'));
    let originLabels = [];
    let destinationLabels = [];
    for (const input of inputs) {
      const aria = gfrs.normalizeSpace(input.getAttribute('aria-label') || '');
      const parts = splitInputValues(readInputText(input));
      if (parts.length === 0) continue;
      if (/(?:出发|Where from)/i.test(aria) && originLabels.length === 0) {
        originLabels = parts;
      } else if (/(?:目的|Where to)/i.test(aria) && destinationLabels.length === 0) {
        destinationLabels = parts;
      }
    }
    if (originLabels.length === 0 && destinationLabels.length === 0) return [];
    return [{ originLabels, destinationLabels }];
  }

  function detectLegTargetFromEvent(doc, eventTarget) {
    if (!doc || !eventTarget || typeof eventTarget.closest !== 'function') return null;
    if (eventTarget.closest('#gfrs-root')) return null;

    const legEl = eventTarget.closest('[jsname="snKmsc"]');
    if (!legEl) return null;

    let allLegs = Array.from(doc.querySelectorAll('[jsname="NG00W"] [jsname="snKmsc"]'));
    if (allLegs.length === 0) {
      allLegs = Array.from(doc.querySelectorAll('[jsname="snKmsc"]'));
    }
    const legIndex = allLegs.indexOf(legEl);
    if (legIndex < 0) return null;

    if (eventTarget.closest('[jsname="FDWhSe"]')) {
      return { legIndex, kind: 'origin' };
    }
    if (eventTarget.closest('[jsname="iOyk4d"]')) {
      return { legIndex, kind: 'destination' };
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Multi-City Active Target Persistence (Per-Tab sessionStorage)
  // ---------------------------------------------------------------------------
  function saveActiveTarget(target) {
    activeTarget = target ? { legIndex: target.legIndex, kind: target.kind, ts: Date.now() } : null;
    try {
      if (!activeTarget) {
        sessionStorage.removeItem(SEARCH_TARGET_KEY);
      } else {
        sessionStorage.setItem(SEARCH_TARGET_KEY, JSON.stringify(activeTarget));
      }
    } catch (_) {}
  }

  function loadActiveTarget() {
    try {
      const raw = sessionStorage.getItem(SEARCH_TARGET_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      if (!Number.isInteger(parsed.legIndex) || parsed.legIndex < 0) return null;
      if (parsed.kind !== 'origin' && parsed.kind !== 'destination') return null;
      if (Date.now() - Number(parsed.ts || 0) > TARGET_TTL_MS) {
        sessionStorage.removeItem(SEARCH_TARGET_KEY);
        return null;
      }
      return { legIndex: parsed.legIndex, kind: parsed.kind, ts: parsed.ts };
    } catch (_) {
      return null;
    }
  }

  function handleDocumentInteraction(event) {
    if (!currentCtx || !currentTfsLocations || currentTfsLocations.tripType !== 3) return;
    const detected = detectLegTargetFromEvent(document, event.target);
    if (!detected) return;
    const changed =
      !activeTarget ||
      activeTarget.legIndex !== detected.legIndex ||
      activeTarget.kind !== detected.kind;
    saveActiveTarget(detected);
    if (changed) {
      currentCtx.render();
    }
  }

  function attachFocusListeners() {
    if (listenersAttached || typeof document === 'undefined' || !document.addEventListener) return;
    document.addEventListener('pointerdown', handleDocumentInteraction, true);
    document.addEventListener('focusin', handleDocumentInteraction, true);
    listenersAttached = true;
  }

  function detachFocusListeners() {
    if (!listenersAttached || typeof document === 'undefined' || !document.removeEventListener) return;
    document.removeEventListener('pointerdown', handleDocumentInteraction, true);
    document.removeEventListener('focusin', handleDocumentInteraction, true);
    listenersAttached = false;
  }

  // ---------------------------------------------------------------------------
  // UI Rendering
  // ---------------------------------------------------------------------------
  function formatLocationChipText(item) {
    const label = item.label || item.code;
    if (item.type === 1 && label !== item.code && /^[A-Z]{3}$/.test(item.code)) {
      return `${label} (${item.code})`;
    }
    return label;
  }

  function renderLocationSection(body, ctx, options) {
    const GFRS = getGfrs();
    const TFS = getTfs();
    const {
      titleText,
      kind,
      list,
      activeItems,
      isMultiCity,
      targetLegIndex,
      isKindEnabled,
      legReady
    } = options;

    const activeKeys = new Set(activeItems.map((item) => GFRS.getLocationKey(item.type, item.code)));
    const maxPerSide = GFRS.MAX_SEARCH_LOCATIONS_PER_SIDE;

    const section = document.createElement('div');
    section.className = 'gfrs-loc-section';

    const secHeader = document.createElement('div');
    secHeader.className = 'gfrs-loc-head';

    const secTitle = document.createElement('span');
    secTitle.className = 'gfrs-loc-title';
    secTitle.textContent = titleText;

    const secRight = document.createElement('div');
    secRight.className = 'gfrs-loc-meta';

    const counter = document.createElement('span');
    counter.className = activeItems.length >= maxPerSide ? 'gfrs-counter full' : 'gfrs-counter';
    if (isMultiCity && !isKindEnabled) {
      counter.textContent = '未激活该方向';
    } else {
      counter.textContent = `当前 ${activeItems.length}/${maxPerSide}`;
    }
    secRight.appendChild(counter);

    if (list.length > 0) {
      const clearLocBtn = document.createElement('button');
      clearLocBtn.type = 'button';
      clearLocBtn.className = 'gfrs-mini-link';
      clearLocBtn.textContent = '清空';
      clearLocBtn.title = `清空${titleText}历史记录`;
      clearLocBtn.addEventListener('click', async () => {
        recentLocations = await GFRS.clearRecentLocations(kind);
        ctx.render();
      });
      secRight.appendChild(clearLocBtn);
    }

    secHeader.appendChild(secTitle);
    secHeader.appendChild(secRight);
    section.appendChild(secHeader);

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'gfrs-loc-empty';
      empty.textContent = '暂无记录，搜索或浏览航班后将自动收集';
      section.appendChild(empty);
      body.appendChild(section);
      return;
    }

    const chips = document.createElement('div');
    chips.className = 'gfrs-loc-chips';

    for (const item of list) {
      const key = GFRS.getLocationKey(item.type, item.code);
      const isSelected = isKindEnabled && activeKeys.has(key);

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = isSelected ? 'gfrs-chip selected' : 'gfrs-chip';
      if (isMultiCity && (!isKindEnabled || !legReady)) {
        chip.style.opacity = '0.55';
      }
      chip.textContent = `${isSelected ? '✓ ' : '+ '}${formatLocationChipText(item)}`;

      const kindLabel = kind === 'origin' ? '出发地' : '目的地';
      if (isMultiCity && !activeTarget) {
        chip.title = `请先在网页中点击任意航段的${kindLabel}输入框`;
      } else if (isMultiCity && !isKindEnabled) {
        const activeLabel = activeTarget.kind === 'origin' ? '出发地' : '目的地';
        chip.title = `当前激活的是第 ${activeTarget.legIndex + 1} 程${activeLabel}，请先点击${kindLabel}输入框`;
      } else if (isSelected) {
        chip.title = `${item.label || item.code} (${item.code}) 已在当前${kindLabel}中`;
      } else {
        chip.title = isMultiCity
          ? `点击向第 ${targetLegIndex + 1} 程${kindLabel}追加 ${item.label || item.code} (${item.code})`
          : `点击向当前${kindLabel}追加 ${item.label || item.code} (${item.code})`;
      }

      chip.addEventListener('click', () => {
        if (isMultiCity) {
          if (!activeTarget) {
            ctx.showInlineNotice('多程搜索请先点击网页中某一段的出发地或目的地输入框', true);
            return;
          }
          if (!isKindEnabled) {
            const activeLabel = activeTarget.kind === 'origin' ? '出发地' : '目的地';
            ctx.showInlineNotice(
              `当前激活的是第 ${activeTarget.legIndex + 1} 程${activeLabel}，如需填${kindLabel}请先点击对应框`,
              true
            );
            return;
          }
          if (!legReady) {
            ctx.showInlineNotice('该新增航段尚未生成搜索参数，请先选定日期或任意机场后再追加', true);
            return;
          }
        }

        if (isSelected) {
          ctx.showInlineNotice(`该地点已在当前${kindLabel}中`, false);
          return;
        }

        const res = TFS.buildUrlWithAppendedLocation(
          window.location.href,
          kind,
          item,
          maxPerSide,
          targetLegIndex
        );
        if (res.ok) {
          if (isMultiCity && activeTarget) saveActiveTarget(activeTarget);
          window.location.href = res.url;
        } else if (res.reason === 'limit_reached') {
          ctx.showInlineNotice(`${kindLabel}已达上限（最多 ${maxPerSide} 个）`, true);
        } else if (res.reason === 'leg_not_ready') {
          ctx.showInlineNotice('该新增航段尚未生成搜索参数，请先选定日期或任意机场后再追加', true);
        } else if (res.reason === 'duplicate') {
          ctx.showInlineNotice(`该地点已在当前${kindLabel}中`, false);
        } else {
          ctx.showInlineNotice('当前搜索参数暂不支持直接追加地点', true);
        }
      });

      chips.appendChild(chip);
    }

    section.appendChild(chips);
    body.appendChild(section);
  }

  async function captureLocations(allowUpgradeOnly) {
    const GFRS = getGfrs();
    if (!currentTfsLocations) return;
    const domLabelsByLeg = extractSearchLegLabels(document);

    if (allowUpgradeOnly) {
      const current = await GFRS.loadRecentLocations();
      const collected = GFRS.collectLocationsFromParsedTfs(
        currentTfsLocations,
        domLabelsByLeg,
        current.labels
      );
      const hasNewLabel = [...collected.origins, ...collected.destinations].some((item) => {
        const key = GFRS.getLocationKey(item.type, item.code);
        const existing = current.labels && current.labels[key];
        return item.label && item.label !== item.code && item.label !== existing;
      });
      if (!hasNewLabel) return;
    }

    recentLocations = await GFRS.recordLocationsFromTfs(currentTfsLocations, domLabelsByLeg);
    if (currentCtx) currentCtx.render();
  }

  async function onEnter(ctx) {
    const GFRS = getGfrs();
    const TFS = getTfs();
    onLeave();
    currentCtx = ctx;

    try {
      const tfs = new URL(window.location.href).searchParams.get('tfs');
      currentTfsLocations = tfs ? TFS.parseTfsLocations(tfs) : null;
    } catch (_) {
      currentTfsLocations = null;
    }

    recentLocations = await GFRS.loadRecentLocations();
    cachedFlights = await GFRS.loadAllCachedFlights();

    if (typeof ctx.setWideMode === 'function') {
      ctx.setWideMode(isHistoryOpen());
    }

    if (currentTfsLocations && currentTfsLocations.tripType === 3) {
      activeTarget = loadActiveTarget();
      attachFocusListeners();
    } else {
      saveActiveTarget(null);
    }

    await captureLocations(false);
    searchLabelTimer = setTimeout(() => captureLocations(true), 1500);
    ctx.render();
  }

  function onLeave() {
    if (searchLabelTimer) {
      clearTimeout(searchLabelTimer);
      searchLabelTimer = null;
    }
    detachFocusListeners();
    currentCtx = null;
  }

  function onStorageChanged(changes, ctx) {
    const GFRS = getGfrs();
    if (changes[GFRS.STORAGE_KEYS.RECENT_LOCATIONS]) {
      const nextRecent = changes[GFRS.STORAGE_KEYS.RECENT_LOCATIONS].newValue;
      recentLocations =
        nextRecent && typeof nextRecent === 'object'
          ? {
              origins: Array.isArray(nextRecent.origins) ? nextRecent.origins : [],
              destinations: Array.isArray(nextRecent.destinations) ? nextRecent.destinations : [],
              labels: nextRecent.labels && typeof nextRecent.labels === 'object' ? nextRecent.labels : {}
            }
          : { origins: [], destinations: [], labels: {} };
      ctx.render();
    }
    if (changes[GFRS.STORAGE_KEYS.CACHE]) {
      GFRS.loadAllCachedFlights()
        .then((list) => {
          cachedFlights = list;
          if (currentCtx === ctx) ctx.render();
        })
        .catch(() => {});
    }
  }

  function renderBody(body, ctx) {
    const GFRS = getGfrs();
    const CURR = getCurr();
    const settings = ctx.getSettings();
    const currentRegion = ctx.getCurrentRegion();
    const enabledRegions = settings.regions.filter((r) => r.enabled);

    const regionRow = document.createElement('div');
    regionRow.className = 'gfrs-search-regions';

    for (const region of enabledRegions) {
      const effectiveCurr = CURR.getEffectiveCurrency(settings, document, currentRegion, region);
      const isActive = CURR.isRegionActive(settings, currentRegion, region, effectiveCurr);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isActive ? 'gfrs-region-btn active' : 'gfrs-region-btn';
      btn.title = isActive
        ? `当前已是 ${region.label} (${region.gl}/${effectiveCurr})，点击重刷`
        : `点击切换为 ${region.label} (${region.gl}/${effectiveCurr})`;

      const labelEl = document.createElement('span');
      labelEl.textContent = region.label;

      const currEl = document.createElement('span');
      currEl.className = 'gfrs-region-curr';
      currEl.textContent = effectiveCurr;

      btn.appendChild(labelEl);
      btn.appendChild(currEl);

      btn.addEventListener('click', () => {
        ctx.switchToRegion(region, effectiveCurr, isActive);
      });

      regionRow.appendChild(btn);
    }

    body.appendChild(regionRow);

    const legs = currentTfsLocations ? currentTfsLocations.legs : [];
    const isMultiCity = Boolean(currentTfsLocations && currentTfsLocations.tripType === 3);

    if (isMultiCity) {
      const targetBar = document.createElement('div');
      targetBar.className = 'gfrs-loc-section';
      const head = document.createElement('div');
      head.className = 'gfrs-loc-head';

      const statusSpan = document.createElement('span');
      statusSpan.className = 'gfrs-loc-title';

      if (!activeTarget) {
        statusSpan.textContent = '多程模式：请先点击网页中某一段的出发地或目的地框';
        head.appendChild(statusSpan);
      } else {
        const kindLabel = activeTarget.kind === 'origin' ? '出发地' : '目的地';
        const legReady = activeTarget.legIndex < legs.length;
        statusSpan.textContent = legReady
          ? `多程目标：第 ${activeTarget.legIndex + 1} 程 · ${kindLabel}`
          : `第 ${activeTarget.legIndex + 1} 程（尚未生成参数，请先选日期/机场）`;
        head.appendChild(statusSpan);

        const clearTargetBtn = document.createElement('button');
        clearTargetBtn.type = 'button';
        clearTargetBtn.className = 'gfrs-mini-link';
        clearTargetBtn.textContent = '清除目标';
        clearTargetBtn.addEventListener('click', () => {
          saveActiveTarget(null);
          ctx.render();
        });
        head.appendChild(clearTargetBtn);
      }

      targetBar.appendChild(head);
      body.appendChild(targetBar);
    }

    const targetLegIndex = isMultiCity && activeTarget ? activeTarget.legIndex : 0;
    const legReady = !isMultiCity || (activeTarget && targetLegIndex < legs.length);
    const targetLeg = legReady && legs[targetLegIndex] ? legs[targetLegIndex] : { origins: [], destinations: [] };

    renderLocationSection(body, ctx, {
      titleText: '最近出发地',
      kind: 'origin',
      list: recentLocations.origins || [],
      activeItems: isMultiCity ? (activeTarget && activeTarget.kind === 'origin' ? targetLeg.origins : []) : targetLeg.origins,
      isMultiCity,
      targetLegIndex,
      isKindEnabled: !isMultiCity || Boolean(activeTarget && activeTarget.kind === 'origin'),
      legReady: Boolean(legReady)
    });

    renderLocationSection(body, ctx, {
      titleText: '最近目的地',
      kind: 'destination',
      list: recentLocations.destinations || [],
      activeItems: isMultiCity
        ? activeTarget && activeTarget.kind === 'destination'
          ? targetLeg.destinations
          : []
        : targetLeg.destinations,
      isMultiCity,
      targetLegIndex,
      isKindEnabled: !isMultiCity || Boolean(activeTarget && activeTarget.kind === 'destination'),
      legReady: Boolean(legReady)
    });

    const hint = document.createElement('div');
    hint.className = 'gfrs-hint';
    const curText = currentRegion.gl && currentRegion.curr
      ? `当前: ${currentRegion.gl}/${currentRegion.curr}`
      : '当前未指定地区参数';
    const modeText = settings.useCurrentPageCurrency ? '同货币' : '一国一币';
    const tripText = isMultiCity ? '多程先选框再点追加' : `最多 ${GFRS.MAX_SEARCH_LOCATIONS_PER_SIDE} 个`;
    hint.textContent = `${curText} · ${modeText} · ${tripText}`;
    body.appendChild(hint);

    renderHistorySection(body, ctx);
  }

  function isHistoryOpen() {
    try {
      return sessionStorage.getItem(HISTORY_OPEN_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function setHistoryOpen(val) {
    try {
      sessionStorage.setItem(HISTORY_OPEN_KEY, val ? '1' : '0');
    } catch (_) {}
  }

  function getHistoryFilter() {
    try {
      return sessionStorage.getItem(HISTORY_FILTER_KEY) === 'all' ? 'all' : 'related';
    } catch (_) {
      return 'related';
    }
  }

  function setHistoryFilter(mode) {
    try {
      sessionStorage.setItem(HISTORY_FILTER_KEY, mode === 'all' ? 'all' : 'related');
    } catch (_) {}
  }

  function isAirportCode(code) {
    return /^[A-Z]{3}$/.test(String(code || '').trim().toUpperCase());
  }

  function setsOverlap(a, b) {
    for (const item of a) {
      if (b.has(item)) return true;
    }
    return false;
  }

  /**
   * Filter cached flights against current search TFS origin/destination IATA codes.
   */
  function filterCachedFlights(flights, tfsLocations, mode = 'related') {
    if (!Array.isArray(flights)) return [];
    if (mode === 'all' || !tfsLocations || !Array.isArray(tfsLocations.legs) || tfsLocations.legs.length === 0) {
      return flights;
    }

    const searchOrigins = new Set();
    const searchDests = new Set();
    for (const leg of tfsLocations.legs) {
      for (const loc of leg.origins || []) {
        const code = String((loc && loc.code) || '').trim().toUpperCase();
        if ((loc && loc.type === 1) || isAirportCode(code)) searchOrigins.add(code);
      }
      for (const loc of leg.destinations || []) {
        const code = String((loc && loc.code) || '').trim().toUpperCase();
        if ((loc && loc.type === 1) || isAirportCode(code)) searchDests.add(code);
      }
    }

    const searchAll = new Set([...searchOrigins, ...searchDests]);
    if (searchAll.size === 0) return flights;

    return flights.filter((flight) => {
      const meta = flight && flight.meta && typeof flight.meta === 'object' ? flight.meta : {};
      const fOrigins = new Set(
        (Array.isArray(meta.originCodes) ? meta.originCodes : [])
          .map((c) => String(c || '').trim().toUpperCase())
          .filter(Boolean)
      );
      const fDests = new Set(
        (Array.isArray(meta.destinationCodes) ? meta.destinationCodes : [])
          .map((c) => String(c || '').trim().toUpperCase())
          .filter(Boolean)
      );

      if (fOrigins.size === 0 && fDests.size === 0 && meta.routeText) {
        const tokens = String(meta.routeText).toUpperCase().match(/\b[A-Z]{3}\b/g) || [];
        return tokens.some((token) => searchAll.has(token));
      }

      if (searchOrigins.size > 0 && searchDests.size > 0) {
        return (
          (setsOverlap(searchOrigins, fOrigins) && setsOverlap(searchDests, fDests)) ||
          (setsOverlap(searchOrigins, fDests) && setsOverlap(searchDests, fOrigins))
        );
      }

      return setsOverlap(searchAll, fOrigins) || setsOverlap(searchAll, fDests);
    });
  }

  function formatShortTime(ts) {
    if (!Number.isFinite(Number(ts)) || Number(ts) <= 0) return '';
    try {
      const d = new Date(Number(ts));
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      const hh = String(d.getHours()).padStart(2, '0');
      const mi = String(d.getMinutes()).padStart(2, '0');
      return `${mm}-${dd} ${hh}:${mi}`;
    } catch (_) {
      return '';
    }
  }

  function collectFlightPills(flight, configuredRegions) {
    const regionsMap = flight && flight.regions && typeof flight.regions === 'object' ? flight.regions : {};
    const byGl = new Map();
    for (const r of configuredRegions || []) {
      if (r && r.gl && !byGl.has(r.gl)) byGl.set(r.gl, r);
    }

    return Object.entries(regionsMap)
      .filter(([, record]) => record && typeof record === 'object')
      .map(([regionKey, record]) => {
        const parts = String(regionKey).split('|');
        const gl = parts[0] || '';
        const curr = parts[1] || record.currency || '';
        const cfg = byGl.get(gl);
        const label = cfg ? cfg.label || gl : gl;
        const numericPrice = typeof record.price === 'number' && Number.isFinite(record.price) ? record.price : Infinity;
        return { regionKey, gl, curr, label, record, numericPrice };
      })
      .sort((a, b) => a.numericPrice - b.numericPrice);
  }

  function renderHistorySection(body, ctx) {
    const GFRS = getGfrs();
    const settings = ctx.getSettings();
    const open = isHistoryOpen();
    const filterMode = getHistoryFilter();
    const relatedFlights = filterCachedFlights(cachedFlights, currentTfsLocations, 'related');
    const visibleFlights = filterMode === 'all' ? cachedFlights : relatedFlights;

    const section = document.createElement('div');
    section.className = 'gfrs-history-section';

    const header = document.createElement('div');
    header.className = 'gfrs-history-header';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'gfrs-history-toggle';
    toggleBtn.textContent = `${open ? '▾' : '▸'} 📊 历史查价对比总表 (${cachedFlights.length})`;
    toggleBtn.addEventListener('click', () => {
      const nextOpen = !isHistoryOpen();
      setHistoryOpen(nextOpen);
      if (typeof ctx.setWideMode === 'function') ctx.setWideMode(nextOpen);
      ctx.render();
    });
    header.appendChild(toggleBtn);

    if (open) {
      const tabs = document.createElement('div');
      tabs.className = 'gfrs-history-tabs';

      const relBtn = document.createElement('button');
      relBtn.type = 'button';
      relBtn.className = filterMode === 'related' ? 'gfrs-history-tab active' : 'gfrs-history-tab';
      relBtn.textContent = `相关航线 (${relatedFlights.length})`;
      relBtn.addEventListener('click', () => {
        setHistoryFilter('related');
        ctx.render();
      });

      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = filterMode === 'all' ? 'gfrs-history-tab active' : 'gfrs-history-tab';
      allBtn.textContent = `全部 (${cachedFlights.length})`;
      allBtn.addEventListener('click', () => {
        setHistoryFilter('all');
        ctx.render();
      });

      tabs.appendChild(relBtn);
      tabs.appendChild(allBtn);
      header.appendChild(tabs);
    }

    section.appendChild(header);

    if (!open) {
      body.appendChild(section);
      return;
    }

    if (visibleFlights.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'gfrs-empty';
      empty.textContent =
        cachedFlights.length === 0
          ? '暂无历史查价记录；浏览任意航班详情页或扫价后将自动汇总至此。'
          : '当前航线暂无匹配记录，可点击上方「全部」查看。';
      section.appendChild(empty);
      body.appendChild(section);
      return;
    }

    const wrap = document.createElement('div');
    wrap.className = 'gfrs-history-wrap';

    const table = document.createElement('table');
    table.className = 'gfrs-history-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of ['航班', '各国报价（按价格升序，点击直达）', '删']) {
      const th = document.createElement('th');
      th.textContent = label;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (const flight of visibleFlights) {
      const meta = flight.meta && typeof flight.meta === 'object' ? flight.meta : {};
      const bookingUrl = meta.bookingUrl || '';
      const tr = document.createElement('tr');

      const tdFlight = document.createElement('td');
      const flightBox = document.createElement('div');
      flightBox.className = 'gfrs-history-flight';

      const routeBtn = document.createElement('button');
      routeBtn.type = 'button';
      routeBtn.className = 'gfrs-history-route';
      routeBtn.textContent = meta.routeText || `航班 ${String(flight.flightKey || '').slice(0, 14)}`;
      if (bookingUrl) {
        routeBtn.title = '在新标签页打开该航班详情';
        routeBtn.addEventListener('click', () => window.open(bookingUrl, '_blank', 'noopener'));
      } else {
        routeBtn.disabled = true;
      }
      flightBox.appendChild(routeBtn);

      const subText = [meta.dateText, meta.flightText, formatShortTime(flight.updatedAt)]
        .filter(Boolean)
        .join(' · ');
      if (subText) {
        const sub = document.createElement('div');
        sub.className = 'gfrs-history-sub';
        sub.textContent = subText;
        flightBox.appendChild(sub);
      }

      tdFlight.appendChild(flightBox);
      tr.appendChild(tdFlight);

      const tdPrices = document.createElement('td');
      const pillsWrap = document.createElement('div');
      pillsWrap.className = 'gfrs-history-prices';

      const pills = collectFlightPills(flight, settings.regions);
      for (const pillInfo of pills) {
        const { gl, curr, label, record } = pillInfo;
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'gfrs-history-pill';

        const nameSpan = document.createElement('span');
        nameSpan.textContent = label;
        const priceSpan = document.createElement('span');
        priceSpan.className = 'gfrs-history-pill-price';
        priceSpan.textContent = record.priceText || '--';

        pill.appendChild(nameSpan);
        pill.appendChild(priceSpan);
        if (curr) {
          const currSpan = document.createElement('span');
          currSpan.className = 'gfrs-history-pill-curr';
          currSpan.textContent = curr;
          pill.appendChild(currSpan);
        }

        const tipLines = [
          `${label} (${gl}${curr ? '/' + curr : ''})`,
          record.provider ? `供应商: ${record.provider}` : '',
          record.secondaryText ? `参考价: ${record.secondaryText}` : '',
          record.incomplete ? '⚠️ 当时抓取结果可能不完整' : '',
          bookingUrl ? '点击在新标签页打开该地区报价' : ''
        ].filter(Boolean);
        pill.title = tipLines.join('\n');

        if (bookingUrl && gl && curr) {
          pill.addEventListener('click', () => {
            window.open(GFRS.buildRegionUrl(bookingUrl, gl, curr, settings.keepHl), '_blank', 'noopener');
          });
        } else {
          pill.disabled = true;
        }
        pillsWrap.appendChild(pill);
      }
      tdPrices.appendChild(pillsWrap);
      tr.appendChild(tdPrices);

      const tdDel = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'gfrs-history-del';
      delBtn.textContent = '×';
      delBtn.title = '删除此条查价记录';
      delBtn.addEventListener('click', async () => {
        await GFRS.deleteCachedFlight(flight.flightKey);
        cachedFlights = cachedFlights.filter((f) => f.flightKey !== flight.flightKey);
        ctx.render();
      });
      tdDel.appendChild(delBtn);
      tr.appendChild(tdDel);

      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    wrap.appendChild(table);
    section.appendChild(wrap);
    body.appendChild(section);
  }

  const adapter = {
    id: 'search',
    priority: 20,
    match(url, ctx) {
      return getGfrs().isSearchPageUrl(url) && Boolean(ctx && ctx.flightKey);
    },
    onEnter,
    onLeave,
    onStorageChanged,
    renderBody,
    // Exported for offline unit tests
    extractSearchLegLabels,
    detectLegTargetFromEvent,
    filterCachedFlights
  };

  root.GFRS_PAGES = root.GFRS_PAGES || {};
  root.GFRS_PAGES.search = adapter;
  if (typeof module === 'object' && module.exports) {
    module.exports = adapter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
