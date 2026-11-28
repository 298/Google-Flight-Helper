(function (root) {
  'use strict';

  function getGfrs() {
    if (root.GFRS) return root.GFRS;
    if (typeof require === 'function') return require('../shared.js');
    throw new Error('GFRS shared module not loaded');
  }

  function getCurr() {
    if (root.GFRS_CURRENCY) return root.GFRS_CURRENCY;
    if (typeof require === 'function') return require('../currency.js');
    throw new Error('GFRS_CURRENCY module not loaded');
  }

  function getTfs() {
    if (root.GFRS_TFS) return root.GFRS_TFS;
    if (typeof require === 'function') return require('../tfs.js');
    return null;
  }

  // ---------------------------------------------------------------------------
  // Booking DOM Parser (Pure, Offline-Testable)
  // ---------------------------------------------------------------------------
  function normalizeProviderName(raw) {
    const text = getGfrs().normalizeSpace(raw || '');
    if (!text) return '';
    return text.replace(/^通过\s*/i, '').replace(/\s*预订$/i, '').trim();
  }

  function findBookingRows(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];

    let rows = Array.from(doc.querySelectorAll('[jsname="DDLpqe"] [jsname="Rt5rob"]'));
    if (rows.length > 0) return rows;

    rows = Array.from(doc.querySelectorAll('[jsname="DDLpqe"] .gN1nAc'));
    if (rows.length > 0) return rows;

    const optionButtons = Array.from(doc.querySelectorAll('[data-option-index]'));
    const seen = new Set();
    const fallbackRows = [];
    for (const node of optionButtons) {
      let curr = node.parentElement;
      while (curr) {
        if (curr.querySelector && curr.querySelector('span[data-gs]')) {
          if (!seen.has(curr)) {
            seen.add(curr);
            fallbackRows.push(curr);
          }
          break;
        }
        curr = curr.parentElement;
      }
    }
    return fallbackRows;
  }

  function extractCollapsedOptionCount(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return 0;
    const candidates = [
      doc.querySelector('[jsname="DDLpqe"] [data-expandarialabel]'),
      doc.querySelector('[jsname="DDLpqe"] button[aria-expanded="false"][aria-label]')
    ];

    for (const el of candidates) {
      if (!el || typeof el.getAttribute !== 'function') continue;
      const raw = el.getAttribute('data-expandarialabel') || el.getAttribute('aria-label') || '';
      const match = raw.match(/(\d+)/);
      if (match) {
        const count = Number(match[1]);
        if (Number.isFinite(count) && count > 0) return count;
      }
    }
    return 0;
  }

  function extractRowPriceInfo(row) {
    const gfrs = getGfrs();
    if (!row || typeof row.querySelector !== 'function') return null;

    const primaryEl =
      row.querySelector('.ScwYP span[role="text"][data-gs]') ||
      row.querySelector('span[data-gs]:not([data-gs=""])') ||
      row.querySelector('.ScwYP span[role="text"]') ||
      row.querySelector('span[role="text"][aria-label]');

    const primaryText = primaryEl ? gfrs.normalizeSpace(primaryEl.textContent || '') : '';
    const primaryAria = primaryEl && primaryEl.getAttribute ? primaryEl.getAttribute('aria-label') : '';
    const amount = primaryEl ? gfrs.parsePriceNumber(primaryAria, primaryText) : null;

    let secondaryText = '';
    const secondaryEl =
      row.querySelector('.CQYfx span') ||
      row.querySelector('.CQYfx[role="text"]') ||
      row.querySelector('.BWTl3e span[data-gs=""]');

    if (secondaryEl && secondaryEl !== primaryEl) {
      const candidate = gfrs.normalizeSpace(secondaryEl.textContent || '');
      if (candidate && candidate !== primaryText && /\d/.test(candidate)) {
        secondaryText = candidate;
      }
    }

    const providerEl = row.querySelector('.ogfYpf');
    let provider = providerEl ? normalizeProviderName(providerEl.textContent) : '';
    if (!provider) {
      const btn = row.querySelector('button[aria-label]');
      const btnAria = btn && btn.getAttribute ? btn.getAttribute('aria-label') || '' : '';
      const match = btnAria.match(/(?:通过|预订)\s*([^\s（(]+(?:\s+[^\s（(]+)*?)\s*(?:航空公司|预订|（|\()/);
      if (match) provider = normalizeProviderName(match[1]);
    }

    if (amount === null && !provider) return null;
    return {
      amount,
      primaryText,
      secondaryText,
      provider
    };
  }

  function extractTopSummaryPrice(doc) {
    const gfrs = getGfrs();
    if (!doc || typeof doc.querySelector !== 'function') return null;

    const container = doc.querySelector('[jsname="KL1fbe"]');
    if (!container) return null;

    const primaryEl =
      container.querySelector('.QORQHb span[aria-label]') ||
      container.querySelector('span[aria-label]') ||
      container.querySelector('.QORQHb span') ||
      container.querySelector('span');

    if (!primaryEl) return null;

    const primaryText = gfrs.normalizeSpace(primaryEl.textContent || '');
    const aria = primaryEl.getAttribute ? primaryEl.getAttribute('aria-label') : '';
    const amount = gfrs.parsePriceNumber(aria, primaryText);
    if (amount === null) return null;

    let secondaryText = '';
    const secondaryEl = container.querySelector('.CQYfx span') || container.querySelector('.CQYfx');
    if (secondaryEl && secondaryEl !== primaryEl) {
      const candidate = gfrs.normalizeSpace(secondaryEl.textContent || '');
      if (candidate && candidate !== primaryText && /\d/.test(candidate)) {
        secondaryText = candidate;
      }
    }

    return {
      amount,
      primaryText,
      secondaryText
    };
  }

  function extractBookingPageState(doc, minBookingOptions = 2) {
    const minOpts = Number.isFinite(Number(minBookingOptions))
      ? Math.max(1, Number(minBookingOptions))
      : 2;

    const rawRows = findBookingRows(doc);
    const parsedRows = [];
    for (const row of rawRows) {
      const info = extractRowPriceInfo(row);
      if (info && info.amount !== null) {
        parsedRows.push(info);
      }
    }

    const visibleOptionCount = parsedRows.length;
    const collapsedCount = extractCollapsedOptionCount(doc);
    const optionCount = visibleOptionCount + collapsedCount;
    const isComplete = visibleOptionCount >= minOpts || optionCount >= minOpts;

    const topSummary = extractTopSummaryPrice(doc);

    const firstDualRow = parsedRows.find((r) => Boolean(r.secondaryText));
    const altDualCurrencyText = firstDualRow
      ? `${firstDualRow.provider ? `${firstDualRow.provider}: ` : ''}${firstDualRow.primaryText} / ${firstDualRow.secondaryText}`
      : '';

    if (topSummary) {
      const matchingRows = parsedRows.filter((r) => r.amount === topSummary.amount);
      const matchedWithSecondary = matchingRows.find((r) => Boolean(r.secondaryText));
      const matchedRow = matchedWithSecondary || matchingRows[0] || null;

      return {
        amount: topSummary.amount,
        primaryText: topSummary.primaryText,
        secondaryText: topSummary.secondaryText || (matchedRow ? matchedRow.secondaryText : ''),
        altDualCurrencyText,
        provider: matchedRow ? matchedRow.provider : '',
        visibleOptionCount,
        optionCount,
        isComplete,
        source: 'summary',
        checkedAt: Date.now()
      };
    }

    if (parsedRows.length > 0) {
      let lowest = parsedRows[0];
      for (let i = 1; i < parsedRows.length; i += 1) {
        if (parsedRows[i].amount < lowest.amount) {
          lowest = parsedRows[i];
        }
      }
      return {
        amount: lowest.amount,
        primaryText: lowest.primaryText,
        secondaryText: lowest.secondaryText,
        altDualCurrencyText,
        provider: lowest.provider,
        visibleOptionCount,
        optionCount,
        isComplete,
        source: 'rows_fallback',
        checkedAt: Date.now()
      };
    }

    return null;
  }

  // ---------------------------------------------------------------------------
  // In-Place Native Row Sorting & Auto-Expand (Zero DOM Tree Reparenting)
  // ---------------------------------------------------------------------------
  function isNodeOrAncestorHidden(node, stopAt) {
    let curr = node;
    while (curr && curr !== stopAt) {
      if (curr.getAttribute && curr.getAttribute('aria-hidden') === 'true') return true;
      if (curr.style && curr.style.display === 'none') return true;
      const markedByUs = curr.getAttribute && curr.getAttribute('data-gfrs-contents') === '1';
      if (!markedByUs && typeof getComputedStyle === 'function') {
        try {
          const st = getComputedStyle(curr);
          if (st.display === 'none' || st.visibility === 'hidden') return true;
        } catch (_) {}
      }
      curr = curr.parentElement;
    }
    if (typeof node.getBoundingClientRect === 'function') {
      try {
        if (node.getBoundingClientRect().height <= 0) return true;
      } catch (_) {}
    }
    return false;
  }

  function findLowestCommonAncestor(elements, boundary) {
    if (!Array.isArray(elements) || elements.length === 0) return null;
    const ancestorChains = elements.map((el) => {
      const chain = [];
      let curr = el.parentElement;
      while (curr) {
        chain.push(curr);
        if (curr === boundary) break;
        curr = curr.parentElement;
      }
      return chain;
    });

    const firstChain = ancestorChains[0];
    for (const candidate of firstChain) {
      if (ancestorChains.every((chain) => chain.includes(candidate))) {
        return candidate;
      }
    }
    return boundary || null;
  }

  function clearStaleContentsWrappers(container, keepSet) {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    const marked = Array.from(container.querySelectorAll('[data-gfrs-contents="1"]'));
    for (const el of marked) {
      if (!keepSet || !keepSet.has(el)) {
        if (el.style) el.style.display = '';
        if (typeof el.removeAttribute === 'function') el.removeAttribute('data-gfrs-contents');
      }
    }
  }

  function sortBookingRowsInPlace(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return { sorted: false, count: 0 };
    const container = doc.querySelector('[jsname="DDLpqe"]');
    if (!container) return { sorted: false, count: 0 };

    let candidateRows = Array.from(container.querySelectorAll('.gN1nAc'));
    if (candidateRows.length === 0) {
      candidateRows = findBookingRows(doc);
    }

    const pricedRows = [];
    for (const rowEl of candidateRows) {
      const info = extractRowPriceInfo(rowEl);
      if (!info || info.amount === null) continue;
      if (isNodeOrAncestorHidden(rowEl, container)) continue;
      pricedRows.push({ rowEl, amount: info.amount });
    }

    if (pricedRows.length < 2) {
      clearStaleContentsWrappers(container, null);
      return { sorted: false, count: pricedRows.length };
    }

    const commonAncestor = findLowestCommonAncestor(
      pricedRows.map((item) => item.rowEl),
      container
    );
    if (!commonAncestor || !commonAncestor.style) {
      return { sorted: false, count: pricedRows.length };
    }

    const neededWrappers = new Set();
    const rowElSet = new Set(pricedRows.map((item) => item.rowEl));
    for (const { rowEl } of pricedRows) {
      let curr = rowEl.parentElement;
      while (curr && curr !== commonAncestor) {
        neededWrappers.add(curr);
        curr = curr.parentElement;
      }
    }

    clearStaleContentsWrappers(container, neededWrappers);

    if (commonAncestor.style.display !== 'flex') {
      commonAncestor.style.display = 'flex';
    }
    if (commonAncestor.style.flexDirection !== 'column') {
      commonAncestor.style.flexDirection = 'column';
    }

    for (const wrapper of neededWrappers) {
      if (wrapper.style && wrapper.style.display !== 'contents') {
        wrapper.style.display = 'contents';
      }
      if (typeof wrapper.setAttribute === 'function' && wrapper.getAttribute('data-gfrs-contents') !== '1') {
        wrapper.setAttribute('data-gfrs-contents', '1');
      }
    }

    if (Array.isArray(commonAncestor.children) || (commonAncestor.children && commonAncestor.children.length)) {
      for (const child of Array.from(commonAncestor.children)) {
        if (!rowElSet.has(child) && !neededWrappers.has(child) && child.style) {
          if (child.style.order !== '999999999') {
            child.style.order = '999999999';
          }
        }
      }
    }

    for (const { rowEl, amount } of pricedRows) {
      if (!rowEl.style) continue;
      const targetOrder = String(Math.round(amount * 100));
      if (rowEl.style.order !== targetOrder) {
        rowEl.style.order = targetOrder;
      }
    }

    return { sorted: true, count: pricedRows.length };
  }

  // ---------------------------------------------------------------------------
  // Booking Adapter State & Lifecycle
  // ---------------------------------------------------------------------------
  let flightPrices = {};
  let scanState = { running: false, statusText: '', error: false };
  let recordedVisitForUrl = false;
  let expandedForUrl = false;
  let isSavingPassive = false;
  let bodyMutationObserver = null;
  let debounceTimer = null;
  let timer500 = null;
  let timer1500 = null;
  let timer3500 = null;
  let statusAutoClearTimer = null;

  function formatTime(ts) {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      return `${hh}:${mm}:${ss}`;
    } catch (_) {
      return '';
    }
  }

  function clearTimers() {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (timer500) clearTimeout(timer500);
    if (timer1500) clearTimeout(timer1500);
    if (timer3500) clearTimeout(timer3500);
    debounceTimer = null;
    timer500 = null;
    timer1500 = null;
    timer3500 = null;
  }

  function buildFlightMeta(rawUrl) {
    const TFS = getTfs();
    if (!TFS) return null;
    try {
      const tfs = new URL(rawUrl).searchParams.get('tfs');
      const summary = tfs ? TFS.extractFlightSummaryFromTfs(tfs) : null;
      if (!summary) return null;
      return {
        ...summary,
        bookingUrl: rawUrl
      };
    } catch (_) {
      return null;
    }
  }

  function maybeAutoExpandBookingOptions(doc, settings) {
    const CURR = getCurr();
    if (expandedForUrl || !settings || settings.autoExpandBookingOptions === false) return false;
    if (!doc || typeof doc.querySelector !== 'function') return false;
    const expandBtn = doc.querySelector('[jsname="DDLpqe"] button[jsname="LgbsSe"][aria-expanded="false"]');
    if (!expandBtn) return false;
    expandedForUrl = true;
    CURR.triggerWizClick(expandBtn);
    return true;
  }

  function disconnectObserver() {
    if (bodyMutationObserver) {
      bodyMutationObserver.disconnect();
      bodyMutationObserver = null;
    }
  }

  function buildTooltip(region, record, settings) {
    const lines = [`${region.label} (${region.gl} / ${region.curr})`];
    if (!record) {
      lines.push('尚未获取该区报价，点击切换到该区查看');
      return lines.join('\n');
    }

    lines.push(`最低价: ${record.primaryText || record.amount}`);
    if (record.secondaryText) {
      lines.push(`第二货币: ${record.secondaryText}`);
    }
    if (record.altDualCurrencyText && record.altDualCurrencyText !== record.secondaryText) {
      lines.push(`航司双币参考: ${record.altDualCurrencyText}`);
    }
    if (record.provider) {
      lines.push(`渠道: ${record.provider}`);
    }
    const optCount = record.maxOptionCount || record.visibleOptionCount || 0;
    if (optCount > 0) {
      lines.push(
        `下方报价数: ${optCount} 条 (${record.isComplete ? '完整' : `不足${settings.minBookingOptions}条`})`
      );
    }
    if (record.previousPrimaryText && record.previousAmount && record.previousAmount !== record.amount) {
      lines.push(`上次价格: ${record.previousPrimaryText}`);
    }
    if (record.lastPrimaryText && record.lastAmount && record.lastAmount !== record.amount) {
      lines.push(`最近一次: ${record.lastPrimaryText}`);
    }
    if (record.visitCount) {
      lines.push(`已查询/查看次数: ${record.visitCount}`);
    }
    if (record.lastCheckedAt) {
      lines.push(`最近记录时间: ${formatTime(record.lastCheckedAt)}`);
    }
    lines.push('点击切换到该地区页面（若已在当前区则重刷）');
    return lines.join('\n');
  }

  async function capturePassivePrice(ctx) {
    const GFRS = getGfrs();
    const CURR = getCurr();
    if (!ctx.isContextValid()) {
      onLeave();
      return;
    }
    if (ctx.isScanTab || isSavingPassive || ctx.isSyncingCurrency()) return;
    if (!GFRS.isBookingPageUrl(window.location.href)) return;

    const flightKey = GFRS.getFlightKey(window.location.href);
    const region = GFRS.getCurrentRegionFromUrl(window.location.href);
    if (!flightKey || !region.gl) return;

    const settings = ctx.getSettings();
    if (maybeAutoExpandBookingOptions(document, settings)) {
      setTimeout(() => {
        if (ctx.isContextValid()) sortBookingRowsInPlace(document);
      }, 600);
    }
    sortBookingRowsInPlace(document);

    const displayedCurr = CURR.getDisplayedPageCurrency(document);
    const effectiveCurr = settings.useCurrentPageCurrency
      ? displayedCurr || region.curr
      : region.curr;
    if (!effectiveCurr) return;

    if (!settings.useCurrentPageCurrency && (!displayedCurr || displayedCurr !== effectiveCurr)) {
      return;
    }

    const result = extractBookingPageState(document, settings.minBookingOptions);
    if (!result) return;

    const saveKey = GFRS.getRegionKey(region.gl, effectiveCurr);
    const meta = buildFlightMeta(window.location.href);
    isSavingPassive = true;
    try {
      const incrementVisit = !recordedVisitForUrl;
      const updatedRegions = await GFRS.saveRegionPrice(flightKey, saveKey, result, {
        incrementVisit,
        meta
      });
      recordedVisitForUrl = true;
      if (flightKey === ctx.getFlightKey()) {
        flightPrices = updatedRegions;
        ctx.render();
      }
    } finally {
      isSavingPassive = false;
    }
  }

  function scheduleObserver(ctx) {
    const GFRS = getGfrs();
    clearTimers();
    disconnectObserver();

    if (ctx.isScanTab || !GFRS.isBookingPageUrl(window.location.href) || !ctx.getFlightKey()) {
      return;
    }

    timer500 = setTimeout(() => capturePassivePrice(ctx), 500);
    timer1500 = setTimeout(() => capturePassivePrice(ctx), 1500);
    timer3500 = setTimeout(() => capturePassivePrice(ctx), 3500);

    const target = document.body || document.documentElement;
    if (target) {
      bodyMutationObserver = new MutationObserver(() => {
        if (!ctx.isContextValid()) {
          onLeave();
          return;
        }
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => capturePassivePrice(ctx), 600);
      });
      bodyMutationObserver.observe(target, {
        childList: true,
        subtree: true
      });
    }
  }

  async function handleScanToggle(ctx) {
    const CURR = getCurr();
    const flightKey = ctx.getFlightKey();
    if (!flightKey) return;
    if (scanState.running) {
      scanState = { running: false, statusText: '正在停止…', error: false };
      ctx.render();
      await ctx.sendRuntimeMessage({ type: 'STOP_SCAN' });
      return;
    }

    scanState = { running: true, statusText: '准备开始依次查价…', error: false };
    ctx.render();
    const currentRegion = ctx.getCurrentRegion();
    const resp = await ctx.sendRuntimeMessage({
      type: 'START_SCAN',
      baseUrl: window.location.href,
      flightKey,
      currentRegionKey: currentRegion.key,
      currentDisplayedCurrency: CURR.getDisplayedPageCurrency(document) || currentRegion.curr,
      meta: buildFlightMeta(window.location.href)
    });

    if (!resp || !resp.ok) {
      scanState = {
        running: false,
        statusText: resp && resp.reason === 'already_running'
          ? '已有查价任务正在进行中'
          : '无法启动查价，请刷新页面后重试',
        error: true
      };
      ctx.render();
    }
  }

  async function onEnter(ctx, { flightChanged }) {
    const GFRS = getGfrs();
    const TFS = getTfs();
    recordedVisitForUrl = false;
    expandedForUrl = false;
    if (flightChanged) {
      scanState = { running: false, statusText: '', error: false };
    }

    if (TFS) {
      try {
        const tfs = new URL(window.location.href).searchParams.get('tfs');
        const parsedTfs = tfs ? TFS.parseTfsLocations(tfs) : null;
        if (parsedTfs) {
          GFRS.recordLocationsFromTfs(parsedTfs, []);
        }
      } catch (_) {}
    }

    const flightKey = ctx.getFlightKey();
    flightPrices = flightKey ? await GFRS.loadFlightPrices(flightKey) : {};

    if (flightKey) {
      const scanResp = await ctx.sendRuntimeMessage({
        type: 'GET_SCAN_STATUS',
        flightKey
      });
      if (scanResp && scanResp.running) {
        scanState = {
          running: true,
          statusText: scanResp.statusText || '后台查询中…',
          error: false
        };
      }
    }

    ctx.render();
    scheduleObserver(ctx);
  }

  function onLeave() {
    clearTimers();
    disconnectObserver();
    if (statusAutoClearTimer) {
      clearTimeout(statusAutoClearTimer);
      statusAutoClearTimer = null;
    }
  }

  function getHeaderButtons(ctx) {
    const GFRS = getGfrs();
    const settings = ctx.getSettings();
    const buttons = [];

    const scanBtn = document.createElement('button');
    scanBtn.type = 'button';
    scanBtn.className = scanState.running ? 'gfrs-btn danger' : 'gfrs-btn primary';
    scanBtn.textContent = scanState.running ? '⏹ 停止' : '🔍 查询各区价格';
    scanBtn.title = scanState.running
      ? '停止后台依次查价'
      : `手动点击后才按配置延时依次查询各启用地区（至少 ${settings.minBookingOptions} 条报价才算完整）`;
    scanBtn.addEventListener('click', () => handleScanToggle(ctx));
    buttons.push(scanBtn);

    if (Object.keys(flightPrices).length > 0) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'gfrs-btn';
      clearBtn.textContent = '清空本航';
      clearBtn.title = '清空当前航班已记录的各区最低价';
      clearBtn.addEventListener('click', async () => {
        const flightKey = ctx.getFlightKey();
        if (!flightKey) return;
        await GFRS.clearFlightPrices(flightKey);
        flightPrices = {};
        ctx.render();
      });
      buttons.push(clearBtn);
    }

    return buttons;
  }

  function getStatusNotice() {
    if (!scanState.statusText) return null;
    return { text: scanState.statusText, error: Boolean(scanState.error) };
  }

  function renderBody(body, ctx) {
    const GFRS = getGfrs();
    const CURR = getCurr();
    const settings = ctx.getSettings();
    const currentRegion = ctx.getCurrentRegion();
    const enabledRegions = settings.regions.filter((r) => r.enabled);

    const grid = document.createElement('div');
    grid.className = 'gfrs-grid';

    for (const region of enabledRegions) {
      const effectiveCurr = CURR.getEffectiveCurrency(settings, document, currentRegion, region);
      const rKey = GFRS.getRegionKey(region.gl, effectiveCurr);
      const isActive = CURR.isRegionActive(settings, currentRegion, region, effectiveCurr);
      const record = flightPrices[rKey];

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = isActive ? 'gfrs-pill active' : 'gfrs-pill';
      pill.title = buildTooltip({ ...region, curr: effectiveCurr }, record, settings);

      pill.addEventListener('click', () => {
        ctx.switchToRegion(region, effectiveCurr, isActive);
      });

      const topRow = document.createElement('div');
      topRow.className = 'gfrs-pill-top';

      const labelSpan = document.createElement('span');
      labelSpan.className = 'gfrs-pill-label';
      labelSpan.textContent = region.label;

      const metaSpan = document.createElement('span');
      metaSpan.className = 'gfrs-pill-meta';

      const currSpan = document.createElement('span');
      currSpan.className = 'gfrs-curr';
      currSpan.textContent = effectiveCurr;
      metaSpan.appendChild(currSpan);

      if (record) {
        if (!record.isComplete) {
          const warnBadge = document.createElement('span');
          warnBadge.className = 'gfrs-badge warn';
          warnBadge.textContent = `仅${record.maxOptionCount || 1}条`;
          metaSpan.appendChild(warnBadge);
        } else if (record.visitCount > 0) {
          const countBadge = document.createElement('span');
          countBadge.className = 'gfrs-badge';
          countBadge.textContent = `×${record.visitCount}`;
          metaSpan.appendChild(countBadge);
        }
      }

      topRow.appendChild(labelSpan);
      topRow.appendChild(metaSpan);
      pill.appendChild(topRow);

      const priceRow = document.createElement('div');
      priceRow.className = 'gfrs-pill-price-row';

      const mainPrice = document.createElement('span');
      if (record && record.primaryText) {
        mainPrice.className = 'gfrs-price-main';
        mainPrice.textContent = record.primaryText;
      } else {
        mainPrice.className = 'gfrs-price-main unseen';
        mainPrice.textContent = isActive ? '读取中…' : '未查';
      }
      priceRow.appendChild(mainPrice);

      if (record && record.secondaryText) {
        const secPrice = document.createElement('span');
        secPrice.className = 'gfrs-price-sec';
        secPrice.textContent = record.secondaryText;
        priceRow.appendChild(secPrice);
      }

      pill.appendChild(priceRow);
      grid.appendChild(pill);
    }

    body.appendChild(grid);

    const hint = document.createElement('div');
    hint.className = 'gfrs-hint';
    const curText = currentRegion.gl && currentRegion.curr
      ? `当前: ${currentRegion.gl}/${currentRegion.curr}`
      : '当前未指定地区参数';
    const modeText = settings.useCurrentPageCurrency ? '同货币模式' : '一国一币';
    hint.textContent = `${curText} · ${modeText} · 要求 ≥${settings.minBookingOptions}条结果`;
    body.appendChild(hint);
  }

  function onStorageChanged(changes, ctx) {
    const GFRS = getGfrs();
    const flightKey = ctx.getFlightKey();
    if (changes[GFRS.STORAGE_KEYS.CACHE] && flightKey) {
      const cache = changes[GFRS.STORAGE_KEYS.CACHE].newValue || {};
      flightPrices = (cache[flightKey] && cache[flightKey].regions) || {};
      ctx.render();
    }
  }

  function onMessage(message, ctx) {
    if (message.type !== 'SCAN_STATUS') return false;
    const GFRS = getGfrs();
    const flightKey = ctx.getFlightKey();
    if (message.flightKey && message.flightKey !== flightKey) return false;

    scanState = {
      running: Boolean(message.running),
      statusText: message.statusText || '',
      error: Boolean(message.error)
    };
    if (statusAutoClearTimer) {
      clearTimeout(statusAutoClearTimer);
      statusAutoClearTimer = null;
    }
    if (message.completed) {
      statusAutoClearTimer = setTimeout(() => {
        if (!scanState.running) {
          scanState = { running: false, statusText: '', error: false };
          ctx.render();
        }
      }, 5000);
    }
    if (flightKey) {
      GFRS.loadFlightPrices(flightKey).then((prices) => {
        flightPrices = prices;
        ctx.render();
      });
    } else {
      ctx.render();
    }
    return false;
  }

  function onBackgroundExtract(doc, msg, settings) {
    const CURR = getCurr();
    const minOpts =
      msg && Number.isFinite(Number(msg.minBookingOptions))
        ? Number(msg.minBookingOptions)
        : (settings && settings.minBookingOptions) || 2;
    return {
      result: extractBookingPageState(doc, minOpts),
      displayedCurrency: CURR.getDisplayedPageCurrency(doc)
    };
  }

  const adapter = {
    id: 'booking',
    priority: 10,
    match(url, ctx) {
      return getGfrs().isBookingPageUrl(url) && Boolean(ctx && ctx.flightKey);
    },
    onEnter,
    onLeave,
    getHeaderButtons,
    getStatusNotice,
    renderBody,
    onStorageChanged,
    onMessage,
    onBackgroundExtract,
    // Exported for offline unit tests
    extractBookingPageState,
    findBookingRows,
    extractTopSummaryPrice,
    extractCollapsedOptionCount,
    sortBookingRowsInPlace
  };

  root.GFRS_PAGES = root.GFRS_PAGES || {};
  root.GFRS_PAGES.booking = adapter;
  if (typeof module === 'object' && module.exports) {
    module.exports = adapter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
