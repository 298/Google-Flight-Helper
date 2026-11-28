(function () {
  'use strict';

  const GFRS = globalThis.GFRS;
  const CURR = globalThis.GFRS_CURRENCY;
  const I18N = globalThis.GFRS_I18N;
  const PAGES = globalThis.GFRS_PAGES || {};
  if (!GFRS || !CURR) return;

  function t(key, params) {
    return I18N ? I18N.t(settings && settings.language, key, params) : key;
  }

  function getRegionLabel(region) {
    return I18N ? I18N.getRegionDisplayLabel(region, settings && settings.language) : (region && region.label) || '';
  }

  const COLLAPSE_KEY = 'gfrs_collapsed';
  const PENDING_CURR_KEY = 'gfrs_pending_curr';

  let isScanTab = false;
  let initialized = false;
  let isSyncingCurrency = false;
  let wideMode = false;
  let settings = GFRS.sanitizeSettings(null);
  let currentUrl = window.location.href;
  let currentFlightKey = GFRS.getFlightKey(currentUrl);
  let currentRegion = GFRS.getCurrentRegionFromUrl(currentUrl);
  let activeAdapter = null;
  let inlineNotice = { text: '', error: false };

  let hostEl = null;
  let shadowRoot = null;
  let appMountEl = null;
  let urlWatchInterval = null;
  let inlineNoticeTimer = null;
  let currencyReloadCheckTimer = null;

  const SHELL_STYLES = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
    }
    .gfrs-card {
      background: rgba(255, 255, 255, 0.97);
      backdrop-filter: blur(8px);
      border: 1px solid #dadce0;
      border-radius: 12px;
      box-shadow: 0 4px 18px rgba(0, 0, 0, 0.14);
      color: #202124;
      font-size: 12px;
      line-height: 1.35;
      max-width: 480px;
      min-width: 240px;
      overflow: hidden;
    }
    .gfrs-card.wide { max-width: min(520px, 92vw); }
    .gfrs-card.collapsed { min-width: 0; max-width: 480px; }
    .gfrs-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
      padding: 7px 10px;
      background: #f8f9fa;
      border-bottom: 1px solid #e8eaed;
    }
    .gfrs-card.collapsed .gfrs-header { border-bottom: none; }
    .gfrs-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
      font-size: 12px;
      color: #202124;
      white-space: nowrap;
    }
    .gfrs-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .gfrs-btn {
      appearance: none;
      border: 1px solid #dadce0;
      background: #ffffff;
      color: #3c4043;
      border-radius: 6px;
      padding: 3px 7px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      line-height: 1.3;
      transition: background 0.15s, border-color 0.15s;
      white-space: nowrap;
    }
    .gfrs-btn:hover { background: #f1f3f4; border-color: #bdc1c6; }
    .gfrs-btn.primary { background: #1a73e8; border-color: #1a73e8; color: #ffffff; }
    .gfrs-btn.primary:hover { background: #1765cc; }
    .gfrs-btn.danger { background: #fce8e6; border-color: #f6aea9; color: #c5221f; }
    .gfrs-btn.danger:hover { background: #fad2cf; }
    .gfrs-status {
      padding: 5px 10px;
      font-size: 11px;
      background: #e8f0fe;
      color: #174ea6;
      border-bottom: 1px solid #d2e3fc;
    }
    .gfrs-status.error { background: #fce8e6; color: #c5221f; border-bottom-color: #fad2cf; }
    .gfrs-mode-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 10px;
      background: #f8f9fa;
      border-bottom: 1px solid #eceff1;
      font-size: 11px;
    }
    .gfrs-mode-toggle {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      color: #202124;
      font-weight: 500;
      user-select: none;
    }
    .gfrs-mode-toggle input {
      margin: 0;
      width: 13px;
      height: 13px;
      accent-color: #1a73e8;
      cursor: pointer;
    }
    .gfrs-mode-meta {
      font-size: 10px;
      color: #5f6368;
      white-space: nowrap;
    }
    .gfrs-body { padding: 8px 10px 10px; }
    .gfrs-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(128px, 1fr));
      gap: 6px;
    }
    .gfrs-search-regions { display: flex; flex-wrap: wrap; gap: 6px; }
    .gfrs-region-btn {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 5px 9px;
      border-radius: 8px;
      border: 1px solid #dadce0;
      background: #ffffff;
      color: #202124;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s;
    }
    .gfrs-region-btn:hover { border-color: #1a73e8; background: #f8fbff; }
    .gfrs-region-btn.active {
      border-color: #1a73e8;
      background: #e8f0fe;
      color: #174ea6;
      font-weight: 600;
      box-shadow: inset 0 0 0 1px #1a73e8;
    }
    .gfrs-region-curr { font-size: 10px; color: #5f6368; }
    .gfrs-region-btn.active .gfrs-region-curr { color: #1967d2; }
    .gfrs-loc-columns {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid #eceff1;
    }
    .gfrs-loc-columns .gfrs-loc-section {
      margin-top: 0;
      padding-top: 0;
      border-top: none;
      min-width: 0;
    }
    .gfrs-loc-section { margin-top: 8px; padding-top: 8px; border-top: 1px solid #eceff1; }
    .gfrs-loc-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      flex-wrap: wrap;
      margin-bottom: 5px;
    }
    .gfrs-loc-title { font-size: 11px; font-weight: 600; color: #3c4043; }
    .gfrs-loc-meta { display: flex; align-items: center; gap: 6px; }
    .gfrs-counter {
      font-size: 10px;
      color: #5f6368;
      background: #f1f3f4;
      padding: 1px 6px;
      border-radius: 99px;
    }
    .gfrs-counter.full { background: #fef7e0; color: #b06000; }
    .gfrs-mini-link {
      appearance: none;
      border: none;
      background: none;
      padding: 0;
      font-size: 10px;
      color: #5f6368;
      cursor: pointer;
      text-decoration: underline;
    }
    .gfrs-mini-link:hover { color: #c5221f; }
    .gfrs-loc-chips { display: flex; flex-wrap: wrap; gap: 5px; }
    .gfrs-chip {
      appearance: none;
      border: 1px solid #dadce0;
      background: #ffffff;
      color: #3c4043;
      border-radius: 99px;
      padding: 2px 7px;
      font-size: 11px;
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .gfrs-chip:hover { border-color: #1a73e8; background: #f8fbff; color: #174ea6; }
    .gfrs-chip.selected {
      border-color: #a8dab5;
      background: #e6f4ea;
      color: #137333;
      font-weight: 500;
    }
    .gfrs-loc-empty { font-size: 11px; color: #80868b; }
    .gfrs-pill {
      appearance: none;
      text-align: left;
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 6px 8px;
      border-radius: 8px;
      border: 1px solid #dadce0;
      background: #ffffff;
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
    }
    .gfrs-pill:hover { border-color: #1a73e8; background: #f8fbff; }
    .gfrs-pill.active {
      border-color: #1a73e8;
      background: #e8f0fe;
      box-shadow: inset 0 0 0 1px #1a73e8;
    }
    .gfrs-pill-top { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
    .gfrs-pill-label {
      font-weight: 600;
      font-size: 12px;
      color: #202124;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .gfrs-pill-meta { display: flex; align-items: center; gap: 3px; flex-shrink: 0; }
    .gfrs-curr { font-size: 10px; font-weight: 600; color: #5f6368; }
    .gfrs-badge {
      font-size: 10px;
      padding: 0 4px;
      border-radius: 99px;
      background: #f1f3f4;
      color: #5f6368;
    }
    .gfrs-badge.warn { background: #fef7e0; color: #b06000; }
    .gfrs-pill-price-row { display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap; }
    .gfrs-price-main { font-size: 13px; font-weight: 700; color: #137333; }
    .gfrs-price-main.unseen { font-size: 11px; font-weight: 400; color: #80868b; }
    .gfrs-price-sec {
      font-size: 10px;
      font-weight: 500;
      color: #5f6368;
      background: #f1f3f4;
      padding: 1px 4px;
      border-radius: 4px;
    }
    .gfrs-hint {
      margin-top: 6px;
      font-size: 10px;
      color: #5f6368;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
    }
    .gfrs-history-section {
      margin-top: 8px;
      padding-top: 7px;
      border-top: 1px dashed #dadce0;
    }
    .gfrs-history-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .gfrs-history-toggle {
      border: 1px solid #dadce0;
      background: #fff;
      color: #202124;
      border-radius: 6px;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .gfrs-history-toggle:hover { background: #f1f3f4; }
    .gfrs-history-tabs { display: inline-flex; gap: 4px; }
    .gfrs-history-tab {
      border: 1px solid #dadce0;
      background: #fff;
      color: #5f6368;
      border-radius: 99px;
      padding: 2px 8px;
      font-size: 10px;
      cursor: pointer;
    }
    .gfrs-history-tab.active {
      background: #e8f0fe;
      border-color: #1a73e8;
      color: #1967d2;
      font-weight: 600;
    }
    .gfrs-history-wrap {
      margin-top: 6px;
      max-height: 230px;
      overflow: auto;
      border: 1px solid #e8eaed;
      border-radius: 8px;
      background: #fff;
    }
    .gfrs-history-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }
    .gfrs-history-table th,
    .gfrs-history-table td {
      padding: 5px 6px;
      border-bottom: 1px solid #f1f3f4;
      text-align: left;
      vertical-align: middle;
    }
    .gfrs-history-table th {
      position: sticky;
      top: 0;
      background: #f8f9fa;
      color: #5f6368;
      font-weight: 600;
      font-size: 10px;
      z-index: 1;
      white-space: nowrap;
    }
    .gfrs-history-table tr:last-child td { border-bottom: none; }
    .gfrs-history-flight { display: flex; flex-direction: column; gap: 1px; min-width: 120px; }
    .gfrs-history-route {
      font-weight: 600;
      color: #1967d2;
      background: none;
      border: none;
      padding: 0;
      margin: 0;
      text-align: left;
      font-size: 11px;
      cursor: pointer;
    }
    .gfrs-history-route:hover { text-decoration: underline; }
    .gfrs-history-route:disabled { color: #202124; cursor: default; text-decoration: none; }
    .gfrs-history-sub { font-size: 10px; color: #5f6368; }
    .gfrs-history-del-col { width: 28px; text-align: center; }
    .gfrs-history-prices { display: flex; flex-wrap: wrap; gap: 4px; }
    .gfrs-history-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      border: 1px solid #dadce0;
      background: #f8f9fa;
      border-radius: 5px;
      padding: 2px 5px;
      font-size: 10px;
      cursor: pointer;
      color: #202124;
    }
    .gfrs-history-pill:hover { border-color: #1a73e8; background: #e8f0fe; }
    .gfrs-history-pill:disabled { cursor: default; opacity: 0.78; }
    .gfrs-history-pill-price { font-weight: 700; color: #137333; }
    .gfrs-history-pill-curr { font-size: 9px; color: #5f6368; }
    .gfrs-history-del {
      border: none;
      background: transparent;
      color: #80868b;
      cursor: pointer;
      font-size: 13px;
      padding: 2px 5px;
      border-radius: 4px;
      line-height: 1;
    }
    .gfrs-history-del:hover { color: #c5221f; background: #fce8e6; }
    .gfrs-empty { color: #5f6368; font-size: 11px; padding: 6px 2px; }
  `;

  function isContextValid() {
    try {
      return typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
    } catch (_) {
      return false;
    }
  }

  function isCollapsed() {
    try {
      return sessionStorage.getItem(COLLAPSE_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function setCollapsed(val) {
    try {
      sessionStorage.setItem(COLLAPSE_KEY, val ? '1' : '0');
    } catch (_) {}
  }

  function setPendingCurrency(curr, reloadedOnce = false) {
    try {
      const code = String(curr || '').trim().toUpperCase();
      if (!code) return;
      sessionStorage.setItem(
        PENDING_CURR_KEY,
        JSON.stringify({ curr: code, ts: Date.now(), reloadedOnce: Boolean(reloadedOnce) })
      );
    } catch (_) {}
  }

  function sendRuntimeMessage(msg) {
    if (!isContextValid()) {
      teardownOrphanedScript();
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (response) => {
          if (chrome.runtime && chrome.runtime.lastError) {
            resolve(null);
          } else {
            resolve(response || null);
          }
        });
      } catch (_) {
        resolve(null);
      }
    });
  }

  function showInlineNotice(text, error = false) {
    if (inlineNoticeTimer) clearTimeout(inlineNoticeTimer);
    inlineNotice = { text, error };
    render();
    inlineNoticeTimer = setTimeout(() => {
      inlineNotice = { text: '', error: false };
      render();
    }, 3000);
  }

  function teardownOrphanedScript() {
    if (activeAdapter && typeof activeAdapter.onLeave === 'function') {
      activeAdapter.onLeave();
    }
    if (urlWatchInterval) {
      clearInterval(urlWatchInterval);
      urlWatchInterval = null;
    }
    if (inlineNoticeTimer) {
      clearTimeout(inlineNoticeTimer);
      inlineNoticeTimer = null;
    }
    if (currencyReloadCheckTimer) {
      clearTimeout(currencyReloadCheckTimer);
      currencyReloadCheckTimer = null;
    }
  }

  function resolveAdapter(url) {
    const flightKey = GFRS.getFlightKey(url);
    const region = GFRS.getCurrentRegionFromUrl(url);
    const matchCtx = { flightKey, region };
    const list = Object.values(PAGES)
      .filter((a) => a && typeof a.match === 'function')
      .sort((a, b) => (a.priority || 99) - (b.priority || 99));
    return list.find((adapter) => adapter.match(url, matchCtx)) || null;
  }

  function removeWidget() {
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
    }
    hostEl = null;
    shadowRoot = null;
    appMountEl = null;
  }

  function ensureWidgetMounted() {
    if (isScanTab) return;
    if (hostEl && document.documentElement.contains(hostEl) && appMountEl) return;

    hostEl = document.getElementById('gfrs-root');
    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.id = 'gfrs-root';
      hostEl.style.position = 'fixed';
      hostEl.style.right = '16px';
      hostEl.style.bottom = '16px';
      hostEl.style.zIndex = '2147483000';
      hostEl.style.fontFamily =
        '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif';
      (document.body || document.documentElement).appendChild(hostEl);
    }

    if (!shadowRoot) {
      shadowRoot = hostEl.shadowRoot || hostEl.attachShadow({ mode: 'open' });
    }
    if (!appMountEl) {
      shadowRoot.innerHTML = '';
      const style = document.createElement('style');
      style.textContent = SHELL_STYLES;
      appMountEl = document.createElement('div');
      shadowRoot.appendChild(style);
      shadowRoot.appendChild(appMountEl);
    }
  }

  function switchToRegion(region, effectiveCurr, isActive) {
    if (isActive) {
      window.location.reload();
      return;
    }
    if (!settings.useCurrentPageCurrency) {
      setPendingCurrency(effectiveCurr, false);
    }
    window.location.href = GFRS.buildRegionUrl(
      window.location.href,
      region.gl,
      effectiveCurr,
      settings.keepHl
    );
  }

  const adapterCtx = {
    get isScanTab() {
      return isScanTab;
    },
    isContextValid,
    isSyncingCurrency: () => isSyncingCurrency,
    getSettings: () => settings,
    getFlightKey: () => currentFlightKey,
    getCurrentRegion: () => currentRegion,
    sendRuntimeMessage,
    showInlineNotice,
    switchToRegion,
    t,
    getRegionLabel,
    setWideMode: (val) => {
      wideMode = Boolean(val);
    },
    render
  };

  function render() {
    if (isScanTab) return;
    if (!activeAdapter) {
      removeWidget();
      return;
    }

    ensureWidgetMounted();
    if (!appMountEl) return;

    const collapsed = isCollapsed();
    const enabledRegions = settings.regions.filter((r) => r.enabled);

    const card = document.createElement('div');
    card.className = collapsed ? 'gfrs-card collapsed' : wideMode ? 'gfrs-card wide' : 'gfrs-card';

    const header = document.createElement('div');
    header.className = 'gfrs-header';

    const title = document.createElement('div');
    title.className = 'gfrs-title';
    title.textContent = `✈️ ${t('app_name')}`;

    const actions = document.createElement('div');
    actions.className = 'gfrs-actions';

    if (!collapsed) {
      if (typeof activeAdapter.getHeaderButtons === 'function') {
        for (const btn of activeAdapter.getHeaderButtons(adapterCtx)) {
          actions.appendChild(btn);
        }
      }

      const reloadBtn = document.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'gfrs-btn';
      reloadBtn.textContent = t('common_reload_btn');
      reloadBtn.title = t('common_reload_title');
      reloadBtn.addEventListener('click', () => window.location.reload());
      actions.appendChild(reloadBtn);

      const optBtn = document.createElement('button');
      optBtn.type = 'button';
      optBtn.className = 'gfrs-btn';
      optBtn.textContent = '⚙️';
      optBtn.title = t('common_options_title');
      optBtn.addEventListener('click', () => sendRuntimeMessage({ type: 'OPEN_OPTIONS' }));
      actions.appendChild(optBtn);
    }

    const collapseBtn = document.createElement('button');
    collapseBtn.type = 'button';
    collapseBtn.className = 'gfrs-btn';
    collapseBtn.textContent = collapsed ? t('common_expand_btn') : '—';
    collapseBtn.title = collapsed ? t('common_expand_title') : t('common_collapse_title');
    collapseBtn.addEventListener('click', () => {
      setCollapsed(!collapsed);
      render();
    });
    actions.appendChild(collapseBtn);

    header.appendChild(title);
    header.appendChild(actions);
    card.appendChild(header);

    if (!collapsed) {
      if (activeAdapter && activeAdapter.supportsCurrencyModeToggle) {
        const modeBar = document.createElement('div');
        modeBar.className = 'gfrs-mode-bar';

        const modeLabel = document.createElement('label');
        modeLabel.className = 'gfrs-mode-toggle';
        modeLabel.title = t('common_mode_always_curr_tip');

        const modeCheckbox = document.createElement('input');
        modeCheckbox.type = 'checkbox';
        modeCheckbox.checked = Boolean(settings.useCurrentPageCurrency);
        modeCheckbox.addEventListener('change', async () => {
          const useCurrent = modeCheckbox.checked;
          if (useCurrent) {
            try {
              sessionStorage.removeItem(PENDING_CURR_KEY);
            } catch (_) {}
          }
          const latest = await GFRS.loadSettings();
          settings = await GFRS.saveSettings({
            ...latest,
            useCurrentPageCurrency: useCurrent
          });
          render();
        });

        const modeTextSpan = document.createElement('span');
        modeTextSpan.textContent = t('common_mode_always_curr');

        modeLabel.appendChild(modeCheckbox);
        modeLabel.appendChild(modeTextSpan);

        const pageCurr = CURR.getDisplayedPageCurrency(document) || currentRegion.curr || '';
        const modeMeta = document.createElement('span');
        modeMeta.className = 'gfrs-mode-meta';
        modeMeta.textContent = settings.useCurrentPageCurrency
          ? pageCurr
            ? t('common_mode_badge_same', { curr: pageCurr })
            : t('common_mode_badge_follow')
          : t('common_mode_badge_per_country');

        modeBar.appendChild(modeLabel);
        modeBar.appendChild(modeMeta);
        card.appendChild(modeBar);
      }

      const adapterStatus =
        typeof activeAdapter.getStatusNotice === 'function' ? activeAdapter.getStatusNotice(adapterCtx) : null;
      const notice = inlineNotice.text ? inlineNotice : adapterStatus;
      if (notice && notice.text) {
        const statusBar = document.createElement('div');
        statusBar.className = notice.error ? 'gfrs-status error' : 'gfrs-status';
        statusBar.textContent = notice.text;
        card.appendChild(statusBar);
      }

      const body = document.createElement('div');
      body.className = 'gfrs-body';

      if (enabledRegions.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'gfrs-empty';
        empty.textContent = t('common_no_region_empty');
        body.appendChild(empty);
      } else {
        activeAdapter.renderBody(body, adapterCtx);
      }

      card.appendChild(body);
    }

    appMountEl.replaceChildren(card);
  }

  async function maybeSyncPendingCurrency() {
    if (isScanTab || !isContextValid()) return;
    if (settings.useCurrentPageCurrency) {
      try {
        sessionStorage.removeItem(PENDING_CURR_KEY);
      } catch (_) {}
      return;
    }

    let pending = null;
    try {
      const raw = sessionStorage.getItem(PENDING_CURR_KEY);
      sessionStorage.removeItem(PENDING_CURR_KEY);
      if (!raw) return;
      pending = JSON.parse(raw);
    } catch (_) {
      return;
    }

    if (!pending || !pending.curr || Date.now() - Number(pending.ts || 0) >= 20000) return;
    if (!currentRegion.curr || pending.curr !== currentRegion.curr) return;

    for (let i = 0; i < 30; i += 1) {
      if (!isContextValid()) return;
      if (CURR.getDisplayedPageCurrency(document)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    await new Promise((r) => setTimeout(r, 300));
    if (!isContextValid()) return;

    if (CURR.getDisplayedPageCurrency(document) === pending.curr) return;

    let syncResult = null;
    isSyncingCurrency = true;
    try {
      const res = await CURR.syncCurrencyViaDialog(document, pending.curr);
      syncResult = res;
      if (!res || !res.ok) {
        showInlineNotice(t('common_curr_sync_failed', { curr: pending.curr }), true);
        return;
      }

      if (res.changed) {
        if (currencyReloadCheckTimer) clearTimeout(currencyReloadCheckTimer);
        currencyReloadCheckTimer = setTimeout(() => {
          if (!isContextValid()) return;
          const nowDisplayed = CURR.getDisplayedPageCurrency(document);
          if (nowDisplayed && nowDisplayed !== pending.curr) {
            if (!pending.reloadedOnce) {
              setPendingCurrency(pending.curr, true);
              window.location.reload();
            } else {
              showInlineNotice(t('common_curr_sync_failed', { curr: pending.curr }), true);
            }
          }
        }, 3500);
      }
    } finally {
      isSyncingCurrency = false;
    }

    if (
      syncResult &&
      syncResult.changed &&
      activeAdapter &&
      typeof activeAdapter.onCurrencySynced === 'function'
    ) {
      activeAdapter.onCurrencySynced(adapterCtx);
    }
  }

  async function handleUrlChange(newUrl) {
    const prevAdapter = activeAdapter;
    currentUrl = newUrl;
    const nextFlightKey = GFRS.getFlightKey(newUrl);
    const flightChanged = nextFlightKey !== currentFlightKey;
    currentFlightKey = nextFlightKey;
    currentRegion = GFRS.getCurrentRegionFromUrl(newUrl);

    activeAdapter = resolveAdapter(newUrl);
    if (prevAdapter && prevAdapter !== activeAdapter) {
      wideMode = false;
      if (typeof prevAdapter.onLeave === 'function') {
        prevAdapter.onLeave();
      }
    } else if (!activeAdapter) {
      wideMode = false;
    }

    if (activeAdapter) {
      if (typeof activeAdapter.onEnter === 'function') {
        await activeAdapter.onEnter(adapterCtx, { flightChanged });
      } else {
        render();
      }
      maybeSyncPendingCurrency();
    } else {
      render();
    }
  }

  function registerMessageListener() {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return false;

      if (message.type === 'EXTRACT_BOOKING_PRICES') {
        const targetAdapter = resolveAdapter(window.location.href);
        if (targetAdapter && typeof targetAdapter.onBackgroundExtract === 'function') {
          sendResponse(targetAdapter.onBackgroundExtract(document, message, settings));
        } else {
          sendResponse({ result: null, displayedCurrency: CURR.getDisplayedPageCurrency(document) });
        }
        return false;
      }

      if (message.type === 'SYNC_CURRENCY') {
        (async () => {
          for (let i = 0; i < 25; i += 1) {
            if (CURR.getDisplayedPageCurrency(document)) break;
            await new Promise((r) => setTimeout(r, 100));
          }
          await new Promise((r) => setTimeout(r, 250));
          isSyncingCurrency = true;
          try {
            const syncResult = await CURR.syncCurrencyViaDialog(document, message.targetCurr);
            sendResponse(syncResult);
          } catch (_) {
            sendResponse({ ok: false, changed: false, reason: 'sync_error' });
          } finally {
            isSyncingCurrency = false;
          }
        })();
        return true;
      }

      if (activeAdapter && typeof activeAdapter.onMessage === 'function') {
        return activeAdapter.onMessage(message, adapterCtx);
      }

      return false;
    });
  }

  async function init() {
    if (initialized) return;
    initialized = true;

    let roleResp = await sendRuntimeMessage({ type: 'GET_TAB_ROLE' });
    if (!roleResp && isContextValid()) {
      await new Promise((r) => setTimeout(r, 100));
      roleResp = await sendRuntimeMessage({ type: 'GET_TAB_ROLE' });
    }
    isScanTab = Boolean(roleResp && roleResp.isScanTab);
    if (I18N && roleResp && roleResp.i18nCatalogs && typeof I18N.setCatalogs === 'function') {
      I18N.setCatalogs(roleResp.i18nCatalogs);
    }

    settings = await GFRS.loadSettings();
    registerMessageListener();

    if (isScanTab) return;

    activeAdapter = resolveAdapter(currentUrl);

    if (activeAdapter) {
      if (typeof activeAdapter.onEnter === 'function') {
        await activeAdapter.onEnter(adapterCtx, { flightChanged: true });
      } else {
        render();
      }
      maybeSyncPendingCurrency();
    } else {
      render();
    }

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (!isContextValid() || areaName !== 'local') return;
      if (changes[GFRS.STORAGE_KEYS.SETTINGS]) {
        settings = GFRS.sanitizeSettings(changes[GFRS.STORAGE_KEYS.SETTINGS].newValue);
        render();
      }
      if (activeAdapter && typeof activeAdapter.onStorageChanged === 'function') {
        activeAdapter.onStorageChanged(changes, adapterCtx);
      }
    });

    window.addEventListener('popstate', () => {
      if (!isContextValid()) {
        teardownOrphanedScript();
        return;
      }
      if (window.location.href !== currentUrl) {
        handleUrlChange(window.location.href);
      }
    });

    urlWatchInterval = setInterval(() => {
      if (!isContextValid()) {
        teardownOrphanedScript();
        return;
      }
      if (window.location.href !== currentUrl) {
        handleUrlChange(window.location.href);
      }
    }, 800);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
