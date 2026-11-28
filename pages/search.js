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

  function getI18n() {
    if (root.GFRS_I18N) return root.GFRS_I18N;
    if (typeof require === 'function') return require('../i18n.js');
    return null;
  }

  function tMsg(ctx, key, params) {
    if (ctx && typeof ctx.t === 'function') return ctx.t(key, params);
    const I18N = getI18n();
    const lang = ctx && typeof ctx.getSettings === 'function' ? ctx.getSettings().language : undefined;
    return I18N ? I18N.t(lang, key, params) : key;
  }

  function getRegionLabel(ctx, region) {
    if (ctx && typeof ctx.getRegionLabel === 'function') return ctx.getRegionLabel(region);
    const I18N = getI18n();
    const lang = ctx && typeof ctx.getSettings === 'function' ? ctx.getSettings().language : undefined;
    return I18N ? I18N.getRegionDisplayLabel(region, lang) : (region && region.label) || '';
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
      if (/(?:出发|出發|Where from)/i.test(aria) && originLabels.length === 0) {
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
      counter.textContent = tMsg(ctx, 'search_inactive_badge');
    } else {
      counter.textContent = `${activeItems.length}/${maxPerSide}`;
    }
    secRight.appendChild(counter);

    if (list.length > 0) {
      const clearLocBtn = document.createElement('button');
      clearLocBtn.type = 'button';
      clearLocBtn.className = 'gfrs-mini-link';
      clearLocBtn.textContent = tMsg(ctx, 'search_clear_btn');
      clearLocBtn.title = tMsg(
        ctx,
        kind === 'origin' ? 'search_clear_origin_title' : 'search_clear_dest_title'
      );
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
      empty.textContent = tMsg(ctx, 'search_loc_empty');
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

      const kindLabel = tMsg(ctx, kind === 'origin' ? 'search_kind_origin' : 'search_kind_dest');
      const itemName = item.label || item.code;
      if (isMultiCity && !activeTarget) {
        chip.title = tMsg(ctx, 'search_chip_pick_first_title', { kind: kindLabel });
      } else if (isMultiCity && !isKindEnabled) {
        const activeKindLabel = tMsg(
          ctx,
          activeTarget.kind === 'origin' ? 'search_kind_origin' : 'search_kind_dest'
        );
        chip.title = tMsg(ctx, 'search_chip_wrong_kind_title', {
          leg: activeTarget.legIndex + 1,
          activeKind: activeKindLabel,
          kind: kindLabel
        });
      } else if (isSelected) {
        chip.title = tMsg(ctx, 'search_chip_already_title', {
          name: itemName,
          code: item.code,
          kind: kindLabel
        });
      } else {
        chip.title = isMultiCity
          ? tMsg(ctx, 'search_chip_append_leg_title', {
              leg: targetLegIndex + 1,
              kind: kindLabel,
              name: itemName,
              code: item.code
            })
          : tMsg(ctx, 'search_chip_append_title', {
              kind: kindLabel,
              name: itemName,
              code: item.code
            });
      }

      chip.addEventListener('click', () => {
        if (isMultiCity) {
          if (!activeTarget) {
            ctx.showInlineNotice(tMsg(ctx, 'search_notice_pick_multicity'), true);
            return;
          }
          if (!isKindEnabled) {
            const activeKindLabel = tMsg(
              ctx,
              activeTarget.kind === 'origin' ? 'search_kind_origin' : 'search_kind_dest'
            );
            ctx.showInlineNotice(
              tMsg(ctx, 'search_notice_wrong_kind', {
                leg: activeTarget.legIndex + 1,
                activeKind: activeKindLabel,
                kind: kindLabel
              }),
              true
            );
            return;
          }
          if (!legReady) {
            ctx.showInlineNotice(tMsg(ctx, 'search_notice_leg_not_ready'), true);
            return;
          }
        }

        if (isSelected) {
          ctx.showInlineNotice(tMsg(ctx, 'search_notice_already_selected', { kind: kindLabel }), false);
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
          ctx.showInlineNotice(
            tMsg(ctx, 'search_notice_limit_reached', { kind: kindLabel, max: maxPerSide }),
            true
          );
        } else if (res.reason === 'leg_not_ready') {
          ctx.showInlineNotice(tMsg(ctx, 'search_notice_leg_not_ready'), true);
        } else if (res.reason === 'duplicate') {
          ctx.showInlineNotice(tMsg(ctx, 'search_notice_already_selected', { kind: kindLabel }), false);
        } else {
          ctx.showInlineNotice(tMsg(ctx, 'search_notice_tfs_unsupported'), true);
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
      const displayLabel = getRegionLabel(ctx, region);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isActive ? 'gfrs-region-btn active' : 'gfrs-region-btn';
      btn.title = isActive
        ? tMsg(ctx, 'search_region_active_title', {
            label: displayLabel,
            gl: region.gl,
            curr: effectiveCurr
          })
        : tMsg(ctx, 'search_region_switch_title', {
            label: displayLabel,
            gl: region.gl,
            curr: effectiveCurr
          });

      const labelEl = document.createElement('span');
      labelEl.textContent = displayLabel;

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
        statusSpan.textContent = tMsg(ctx, 'search_multicity_pick_box');
        head.appendChild(statusSpan);
      } else {
        const kindLabel = tMsg(
          ctx,
          activeTarget.kind === 'origin' ? 'search_kind_origin' : 'search_kind_dest'
        );
        const legReady = activeTarget.legIndex < legs.length;
        statusSpan.textContent = legReady
          ? tMsg(ctx, 'search_multicity_target', { leg: activeTarget.legIndex + 1, kind: kindLabel })
          : tMsg(ctx, 'search_multicity_unready', { leg: activeTarget.legIndex + 1 });
        head.appendChild(statusSpan);

        const clearTargetBtn = document.createElement('button');
        clearTargetBtn.type = 'button';
        clearTargetBtn.className = 'gfrs-mini-link';
        clearTargetBtn.textContent = tMsg(ctx, 'search_clear_target');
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

    const locCols = document.createElement('div');
    locCols.className = 'gfrs-loc-columns';

    renderLocationSection(locCols, ctx, {
      titleText: tMsg(ctx, 'search_origin_title'),
      kind: 'origin',
      list: recentLocations.origins || [],
      activeItems: isMultiCity ? (activeTarget && activeTarget.kind === 'origin' ? targetLeg.origins : []) : targetLeg.origins,
      isMultiCity,
      targetLegIndex,
      isKindEnabled: !isMultiCity || Boolean(activeTarget && activeTarget.kind === 'origin'),
      legReady: Boolean(legReady)
    });

    renderLocationSection(locCols, ctx, {
      titleText: tMsg(ctx, 'search_dest_title'),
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

    body.appendChild(locCols);

    const hint = document.createElement('div');
    hint.className = 'gfrs-hint';
    const curText = currentRegion.gl && currentRegion.curr
      ? tMsg(ctx, 'common_current_region', { gl: currentRegion.gl, curr: currentRegion.curr })
      : tMsg(ctx, 'common_no_region_param');
    const tripText = isMultiCity
      ? tMsg(ctx, 'search_trip_multicity')
      : tMsg(ctx, 'search_trip_max', { max: GFRS.MAX_SEARCH_LOCATIONS_PER_SIDE });
    hint.textContent = tMsg(ctx, 'search_hint', { regionText: curText, tripText });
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

  function formatAirportWithLabel(code, labelsMap) {
    const gfrs = getGfrs();
    const upperCode = String(code || '').trim().toUpperCase();
    if (!upperCode) return '';
    const labels = labelsMap && typeof labelsMap === 'object' ? labelsMap : {};
    const rawLabel = gfrs.normalizeSpace(labels[`1|${upperCode}`] || '');
    if (!rawLabel || rawLabel.toUpperCase() === upperCode) return upperCode;

    const escaped = upperCode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cleanLabel = rawLabel
      .replace(new RegExp(`[（(]\\s*${escaped}\\s*[）)]\\s*$`, 'i'), '')
      .replace(new RegExp(`\\s+${escaped}$`, 'i'), '')
      .trim();

    if (!cleanLabel || cleanLabel.toUpperCase() === upperCode) return upperCode;
    if (cleanLabel.toUpperCase().endsWith(upperCode)) return cleanLabel;
    return /[A-Za-z0-9]$/.test(cleanLabel) ? `${cleanLabel} ${upperCode}` : `${cleanLabel}${upperCode}`;
  }

  function formatRouteTextWithLabels(routeText, labelsMap) {
    const raw = String(routeText || '').trim();
    if (!raw) return '';
    return raw.replace(/\b([A-Z]{3})\b/g, (code) => formatAirportWithLabel(code, labelsMap));
  }

  function formatLegTimeSpan(leg) {
    if (!leg || typeof leg !== 'object') return '';
    const startPart = [leg.date, leg.depTime].filter(Boolean).join(' ');
    const endPart = [leg.arrTime, leg.dayOffset].filter(Boolean).join(' ');
    if (startPart && endPart) return `${startPart} → ${endPart}`;
    return startPart || endPart;
  }

  function formatStopsFromCount(count, lang) {
    const I18N = getI18n();
    const n = Number(count);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n === 0) return I18N ? I18N.t(lang, 'stops_direct') : 'Nonstop';
    if (n === 1) return I18N ? I18N.t(lang, 'stops_one') : '1 stop';
    return I18N ? I18N.t(lang, 'stops_many', { count: n }) : `${n} stops`;
  }

  function parseLegacyStopCounts(stopsText) {
    const raw = String(stopsText || '').trim();
    if (!raw) return [];
    const parts = raw.split(/\s*\/\s*/).filter(Boolean);
    const counts = [];
    for (const part of parts) {
      if (/(?:直达|直達|直飞|直飛|Nonstop)/i.test(part)) {
        counts.push(0);
      } else {
        const m = part.match(/(\d+)/);
        if (m) counts.push(Number(m[1]));
      }
    }
    return counts.length === parts.length ? counts : [];
  }

  function formatHistoryStops(meta, lang) {
    const counts =
      Array.isArray(meta.legStopCounts) && meta.legStopCounts.length > 0
        ? meta.legStopCounts
        : parseLegacyStopCounts(meta.stopsText);
    if (counts.length > 0) {
      if (counts.every((c) => c === 0)) return formatStopsFromCount(0, lang);
      return counts.map((c) => formatStopsFromCount(c, lang)).filter(Boolean).join(' / ');
    }
    return String(meta.stopsText || '').trim();
  }

  /**
   * Build the 2-line display text for a cached flight row:
   * - titleLine: "<城市名三字码→城市名三字码> · <直达|转机N次>"
   * - timeLine: "<YYYY-MM-DD HH:mm → HH:mm (+N)>" (omits arrival date; falls back to dateText for legacy records)
   */
  function formatHistoryFlightLines(flight, labelsMap, lang) {
    const I18N = getI18n();
    const activeLang = lang || (I18N ? I18N.detectDefaultLanguage() : 'en');
    const meta = flight && flight.meta && typeof flight.meta === 'object' ? flight.meta : {};
    const fallbackRoute = I18N
      ? I18N.t(activeLang, 'search_history_row_fallback', {
          id: String((flight && flight.flightKey) || '').slice(0, 14)
        })
      : `Flight ${String((flight && flight.flightKey) || '').slice(0, 14)}`;
    const routePart = formatRouteTextWithLabels(meta.routeText, labelsMap) || fallbackRoute;
    const stopsPart = formatHistoryStops(meta, activeLang);
    const titleLine = stopsPart ? `${routePart} · ${stopsPart}` : routePart;

    const legTimes = Array.isArray(meta.legTimes) ? meta.legTimes : [];
    const formattedLegs = legTimes.map(formatLegTimeSpan).filter(Boolean);
    const timeLine = formattedLegs.length > 0 ? formattedLegs.join(' · ') : String(meta.dateText || '').trim();

    return { titleLine, timeLine };
  }

  /* 暂注释保留：多国报价按钮列相关辅助函数（后续如需恢复跨国比价矩阵可直接启用）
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
  */

  function renderHistorySection(body, ctx) {
    const GFRS = getGfrs();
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
    toggleBtn.textContent = tMsg(ctx, 'search_history_toggle', {
      arrow: open ? '▾' : '▸',
      count: cachedFlights.length
    });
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
      relBtn.textContent = tMsg(ctx, 'search_history_tab_related', { count: relatedFlights.length });
      relBtn.addEventListener('click', () => {
        setHistoryFilter('related');
        ctx.render();
      });

      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = filterMode === 'all' ? 'gfrs-history-tab active' : 'gfrs-history-tab';
      allBtn.textContent = tMsg(ctx, 'search_history_tab_all', { count: cachedFlights.length });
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
          ? tMsg(ctx, 'search_history_empty')
          : tMsg(ctx, 'search_history_empty_related');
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
    // 暂注释保留：'各国报价（按价格升序，点击直达）' 列已按要求先隐藏
    const thFlight = document.createElement('th');
    thFlight.textContent = tMsg(ctx, 'search_history_col_flight');
    headRow.appendChild(thFlight);
    const thDel = document.createElement('th');
    thDel.className = 'gfrs-history-del-col';
    thDel.textContent = tMsg(ctx, 'search_history_col_del');
    headRow.appendChild(thDel);
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    const activeLang = ctx && typeof ctx.getSettings === 'function' ? ctx.getSettings().language : undefined;
    for (const flight of visibleFlights) {
      const meta = flight.meta && typeof flight.meta === 'object' ? flight.meta : {};
      const bookingUrl = meta.bookingUrl || '';
      const tr = document.createElement('tr');

      const tdFlight = document.createElement('td');
      const flightBox = document.createElement('div');
      flightBox.className = 'gfrs-history-flight';

      const { titleLine, timeLine } = formatHistoryFlightLines(flight, recentLocations.labels, activeLang);
      const routeBtn = document.createElement('button');
      routeBtn.type = 'button';
      routeBtn.className = 'gfrs-history-route';
      routeBtn.textContent = titleLine;
      if (bookingUrl) {
        routeBtn.title = tMsg(ctx, 'search_history_open_title');
        routeBtn.addEventListener('click', () => window.open(bookingUrl, '_blank', 'noopener'));
      } else {
        routeBtn.disabled = true;
      }
      flightBox.appendChild(routeBtn);

      if (timeLine) {
        const sub = document.createElement('div');
        sub.className = 'gfrs-history-sub';
        sub.textContent = timeLine;
        flightBox.appendChild(sub);
      }

      tdFlight.appendChild(flightBox);
      tr.appendChild(tdFlight);

      /* 暂注释保留：右侧多国报价胶囊列（后续如需恢复可取消此处与 collectFlightPills 注释）
      const settings = ctx.getSettings();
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
      */

      const tdDel = document.createElement('td');
      tdDel.className = 'gfrs-history-del-col';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'gfrs-history-del';
      delBtn.textContent = '×';
      delBtn.title = tMsg(ctx, 'search_history_del_title');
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
    filterCachedFlights,
    formatRouteTextWithLabels,
    formatHistoryFlightLines
  };

  root.GFRS_PAGES = root.GFRS_PAGES || {};
  root.GFRS_PAGES.search = adapter;
  if (typeof module === 'object' && module.exports) {
    module.exports = adapter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
