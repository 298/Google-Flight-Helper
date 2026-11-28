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

  // ---------------------------------------------------------------------------
  // Booking DOM Parser (Pure, Offline-Testable)
  // ---------------------------------------------------------------------------
  function normalizeProviderName(raw) {
    const text = getGfrs().normalizeSpace(raw || '');
    if (!text) return '';
    return text
      .replace(/^(?:通过|透過|Book with)\s*/i, '')
      .replace(/\s*(?:预订|預訂)$/i, '')
      .trim();
  }

  function findBookingRows(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];

    const activeContainer = findActiveBookingContainer(doc);
    const rootNode = activeContainer || doc;
    const stopAt = activeContainer || doc.body || null;
    const filterVisible = (list) => list.filter((row) => !isNodeOrAncestorHidden(row, stopAt));

    if (typeof rootNode.querySelectorAll === 'function') {
      let rows = filterVisible(Array.from(rootNode.querySelectorAll('[jsname="Rt5rob"]')));
      if (rows.length > 0) return rows;

      rows = filterVisible(Array.from(rootNode.querySelectorAll('.gN1nAc')));
      if (rows.length > 0) return rows;
    }

    if (rootNode !== doc) {
      let rows = filterVisible(Array.from(doc.querySelectorAll('[jsname="DDLpqe"] [jsname="Rt5rob"]')));
      if (rows.length > 0) return rows;

      rows = filterVisible(Array.from(doc.querySelectorAll('[jsname="DDLpqe"] .gN1nAc')));
      if (rows.length > 0) return rows;
    }

    const optionButtons = Array.from(rootNode.querySelectorAll('[data-option-index]'));
    const seen = new Set();
    const fallbackRows = [];
    for (const node of optionButtons) {
      let curr = node.parentElement;
      while (curr && curr !== stopAt) {
        if (curr.querySelector && curr.querySelector('span[data-gs]')) {
          if (!seen.has(curr) && !isNodeOrAncestorHidden(curr, stopAt)) {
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
    const activeContainer = findActiveBookingContainer(doc);
    const rootNode = activeContainer || doc;
    const stopAt = activeContainer || doc.body || null;
    const candidates = [
      rootNode.querySelector('[data-expandarialabel]'),
      rootNode.querySelector('button[aria-expanded="false"][aria-label]'),
      rootNode.querySelector('[role="button"][aria-expanded="false"][aria-label]'),
      rootNode.querySelector('[jsname="nKnuw"] button'),
      rootNode.querySelector('[jsname="nKnuw"] [role="button"]'),
      rootNode.querySelector('[jsname="nKnuw"]')
    ];

    for (const el of candidates) {
      if (!el || typeof el.getAttribute !== 'function') continue;
      if (isNodeOrAncestorHidden(el, stopAt)) continue;
      if (el.getAttribute('aria-expanded') === 'true') continue;
      const raw =
        el.getAttribute('data-expandarialabel') ||
        el.getAttribute('aria-label') ||
        el.textContent ||
        '';
      if (isBookingCollapseText(raw)) continue;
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
      const zhMatch = btnAria.match(/(?:通过|透過|预订|預訂)\s*([^\s（(]+(?:\s+[^\s（(]+)*?)\s*(?:航空公司|预订|預訂|（|\()/);
      const enMatch = btnAria.match(/(?:Continue with|Book with)\s+(.+?)\s+(?:for|\()/i);
      const match = zhMatch || enMatch;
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
  function isNodeInDoc(doc, node) {
    if (!doc || !node) return false;
    if (typeof doc.contains === 'function') {
      try {
        return doc.contains(node);
      } catch (_) {}
    }
    let curr = node;
    while (curr) {
      if (curr === doc) return true;
      curr = curr.parentElement;
    }
    return false;
  }

  function isInBookingRow(el, stopAt) {
    let curr = el;
    while (curr && curr !== stopAt) {
      if (curr.getAttribute) {
        if (curr.getAttribute('jsname') === 'Rt5rob') return true;
        if (curr.getAttribute('data-option-index') !== null) return true;
        const cls = curr.getAttribute('class') || '';
        if (cls.split(/\s+/).includes('gN1nAc')) return true;
      }
      curr = curr.parentElement;
    }
    return false;
  }

  function isNodeOrAncestorHidden(node, stopAt) {
    let curr = node;
    let nodeDisplay = '';
    while (curr && curr !== stopAt) {
      if (curr.getAttribute) {
        if (curr.getAttribute('aria-hidden') === 'true') return true;
        if (curr.getAttribute('hidden') !== null) return true;
        if (curr.getAttribute('inert') !== null) return true;
      }
      if (curr.style && curr.style.display === 'none') return true;
      const markedByUs = curr.getAttribute && curr.getAttribute('data-gfrs-contents') === '1';
      if (typeof getComputedStyle === 'function') {
        try {
          const st = getComputedStyle(curr);
          if (curr === node) nodeDisplay = st.display || '';
          if (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse') {
            return true;
          }
          if (
            !markedByUs &&
            st.display !== 'contents' &&
            (st.overflow === 'hidden' || st.overflowY === 'hidden' || st.overflow === 'clip' || st.overflowY === 'clip') &&
            typeof curr.getBoundingClientRect === 'function'
          ) {
            if (curr.getBoundingClientRect().height <= 0) return true;
          }
        } catch (_) {}
      }
      curr = curr.parentElement;
    }
    const nodeMarkedByUs = node && node.getAttribute && node.getAttribute('data-gfrs-contents') === '1';
    if (!nodeMarkedByUs && nodeDisplay !== 'contents' && typeof node.getBoundingClientRect === 'function') {
      try {
        if (node.getBoundingClientRect().height <= 0) return true;
      } catch (_) {}
    }
    return false;
  }

  function findActiveBookingContainer(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    if (typeof doc.querySelectorAll !== 'function') {
      return doc.querySelector('[jsname="DDLpqe"]');
    }
    const containers = Array.from(doc.querySelectorAll('[jsname="DDLpqe"]'));
    if (containers.length === 0) return null;
    const stopAt = doc.body || null;
    const visible = containers.filter((c) => !isNodeOrAncestorHidden(c, stopAt));
    if (visible.length === 0) return containers[0];
    if (visible.length === 1) return visible[0];

    const hasRows = (c) =>
      Boolean(
        c.querySelector &&
          (c.querySelector('.gN1nAc') || c.querySelector('[jsname="Rt5rob"]') || c.querySelector('[data-option-index]'))
      );
    const hasToggle = (c) => Boolean(c.querySelector && c.querySelector('[jsname="nKnuw"]'));

    return (
      visible.find((c) => hasRows(c) && hasToggle(c)) ||
      visible.find(hasRows) ||
      visible.find(hasToggle) ||
      visible[0]
    );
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
        if (el.style) {
          if (el.style.display === 'contents') el.style.display = '';
          if (el.style.flexDirection) el.style.flexDirection = '';
        }
        if (typeof el.removeAttribute === 'function') el.removeAttribute('data-gfrs-contents');
      }
    }
  }

  function pinTrailingSiblingsToBottom(parentEl, rowElSet, neededWrappers) {
    if (!parentEl || !parentEl.children || !parentEl.children.length) return;
    let sawRowOrWrapper = false;
    for (const child of Array.from(parentEl.children)) {
      if (rowElSet.has(child) || neededWrappers.has(child)) {
        sawRowOrWrapper = true;
      } else if (sawRowOrWrapper && child.style && child.style.order !== '999999') {
        child.style.order = '999999';
      }
    }
  }

  function sortBookingRowsInPlace(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return { sorted: false, count: 0 };
    const container = findActiveBookingContainer(doc);
    if (!container) return { sorted: false, count: 0 };

    // If toggle is currently collapsed, ensure .NIkhAd is never kept visually open by stale inline display:contents
    const toggleState = findBookingToggleState(doc);
    if (toggleState && toggleState.state === 'collapsed' && typeof container.querySelectorAll === 'function') {
      for (const nikhad of Array.from(container.querySelectorAll('.NIkhAd[data-gfrs-contents="1"]'))) {
        if (nikhad.style && nikhad.style.display === 'contents') nikhad.style.display = '';
        if (typeof nikhad.removeAttribute === 'function') nikhad.removeAttribute('data-gfrs-contents');
        for (const inner of Array.from(nikhad.querySelectorAll('[data-gfrs-contents="1"]'))) {
          if (inner.style && inner.style.display === 'contents') inner.style.display = '';
          if (typeof inner.removeAttribute === 'function') inner.removeAttribute('data-gfrs-contents');
        }
      }
    }

    let candidateRows = Array.from(container.querySelectorAll('.gN1nAc'));
    if (candidateRows.length === 0) {
      candidateRows = Array.from(container.querySelectorAll('[jsname="Rt5rob"]'));
    }
    if (candidateRows.length === 0) {
      candidateRows = findBookingRows(doc).filter((rowEl) => isNodeInDoc(container, rowEl));
    }

    const pricedRows = [];
    candidateRows.forEach((rowEl, idx) => {
      const info = extractRowPriceInfo(rowEl);
      if (!info || info.amount === null) return;
      if (isNodeOrAncestorHidden(rowEl, container)) return;
      pricedRows.push({ rowEl, amount: info.amount, idx });
    });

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
      if (wrapper.style) {
        if (wrapper.style.display !== 'contents') {
          wrapper.style.display = 'contents';
        }
        if (wrapper.style.flexDirection) {
          wrapper.style.flexDirection = '';
        }
      }
      if (typeof wrapper.setAttribute === 'function' && wrapper.getAttribute('data-gfrs-contents') !== '1') {
        wrapper.setAttribute('data-gfrs-contents', '1');
      }
    }

    pinTrailingSiblingsToBottom(commonAncestor, rowElSet, neededWrappers);
    for (const wrapper of neededWrappers) {
      pinTrailingSiblingsToBottom(wrapper, rowElSet, neededWrappers);
    }

    const sortedRows = pricedRows.slice().sort((a, b) => a.amount - b.amount || a.idx - b.idx);
    let rankOrder = 0;
    let prevAmount = null;
    for (const { rowEl, amount } of sortedRows) {
      if (!rowEl.style) continue;
      if (prevAmount === null || amount !== prevAmount) {
        rankOrder += 10;
        prevAmount = amount;
      }
      const targetOrder = String(rankOrder);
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
  let expandAttemptsForUrl = 0;
  let lastExpandAttemptAt = 0;
  let sawExpandedTrueForUrl = false;
  let lastToggleEl = null;
  let lastAttemptedToggleEl = null;
  let lastObservedCurrency = '';
  let userCollapsedForPage = false;
  let trustedTrackingAttached = false;
  let reExpandCount = 0;
  const trackedToggleElements = typeof WeakSet === 'function' ? new WeakSet() : null;
  let isSavingPassive = false;
  let bodyMutationObserver = null;
  let debounceTimer = null;
  let timer500 = null;
  let timer1500 = null;
  let timer3500 = null;
  let timer6000 = null;
  let expandRetryTimer = null;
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
    if (timer6000) clearTimeout(timer6000);
    if (expandRetryTimer) clearTimeout(expandRetryTimer);
    debounceTimer = null;
    timer500 = null;
    timer1500 = null;
    timer3500 = null;
    timer6000 = null;
    expandRetryTimer = null;
  }

  function buildFlightMeta(rawUrl, doc = typeof document !== 'undefined' ? document : null) {
    const TFS = getTfs();
    if (!TFS) return null;
    try {
      const tfs = new URL(rawUrl).searchParams.get('tfs');
      const summary = tfs ? TFS.extractFlightSummaryFromTfs(tfs) : null;
      if (!summary) return null;
      const domDetails = doc ? extractBookingFlightTimes(doc, summary) : null;
      const legStopCounts =
        domDetails && Array.isArray(domDetails.legStopCounts) && domDetails.legStopCounts.length > 0
          ? domDetails.legStopCounts
          : Array.isArray(summary.legStopCounts)
            ? summary.legStopCounts
            : [];
      return {
        ...summary,
        stopsText: (domDetails && domDetails.stopsText) || summary.stopsText || '',
        legStopCounts,
        legTimes: (domDetails && domDetails.legTimes) || [],
        bookingUrl: rawUrl
      };
    } catch (_) {
      return null;
    }
  }

  function extractDayOffset(arrEl, arrAria) {
    const textSources = [
      arrEl ? arrEl.textContent : '',
      arrEl && arrEl.parentElement ? arrEl.parentElement.textContent : ''
    ];
    for (const src of textSources) {
      const m = String(src || '').match(/\+\s*([1-9]\d*)/);
      if (m) return `+${m[1]}`;
    }
    const aria = String(arrAria || '');
    if (/次日|第二天|隔天|隔日|next day/i.test(aria)) return '+1';
    if (/两天后|兩天後|2 days later/i.test(aria)) return '+2';
    const ariaPlus = aria.match(/\+\s*([1-9]\d*)/);
    return ariaPlus ? `+${ariaPlus[1]}` : '';
  }

  function extractBookingFlightTimes(doc, summary) {
    const gfrs = getGfrs();
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;

    const legContainers = Array.from(doc.querySelectorAll('[jsname="HSrbLb"]'));
    const yEl = typeof doc.querySelector === 'function' ? doc.querySelector('[jsname="yELBLe"]') : null;
    const outboundAttrDate = yEl && yEl.getAttribute ? yEl.getAttribute('data-outbound-date') || '' : '';
    const inboundAttrDate = yEl && yEl.getAttribute ? yEl.getAttribute('data-inbound-date') || '' : '';
    const summaryDates = summary && summary.dateText ? String(summary.dateText).split(/\s*\/\s*/) : [];

    const legTimes = [];
    const domStops = [];
    const legStopCounts = [];

    legContainers.forEach((legEl, idx) => {
      if (!legEl || typeof legEl.querySelector !== 'function') return;
      const depEl =
        legEl.querySelector('[aria-label^="出发时间"]') ||
        legEl.querySelector('[aria-label^="出發時間"]') ||
        legEl.querySelector('[aria-label^="Departure time"]') ||
        legEl.querySelector('.wtdjmc');
      const arrEl =
        legEl.querySelector('[aria-label^="抵达时间"]') ||
        legEl.querySelector('[aria-label^="抵達時間"]') ||
        legEl.querySelector('[aria-label^="Arrival time"]') ||
        legEl.querySelector('.XWcVob');

      const depText = depEl ? gfrs.normalizeSpace(depEl.textContent || '') : '';
      const arrText = arrEl ? gfrs.normalizeSpace(arrEl.textContent || '') : '';
      const depMatch = depText.match(/\b(\d{1,2}:\d{2})\b/);
      const arrMatch = arrText.match(/\b(\d{1,2}:\d{2})\b/);

      const arrAria = arrEl && arrEl.getAttribute ? arrEl.getAttribute('aria-label') || '' : '';
      const dayOffset = extractDayOffset(arrEl, arrAria);

      const fallbackDate = idx === 0 ? outboundAttrDate : idx === 1 ? inboundAttrDate : '';
      const date = summaryDates[idx] || fallbackDate || '';

      if (depMatch || arrMatch) {
        legTimes.push({
          date,
          depTime: depMatch ? depMatch[1] : '',
          arrTime: arrMatch ? arrMatch[1] : '',
          dayOffset
        });
      }

      const legFullText = gfrs.normalizeSpace(legEl.textContent || '');
      if (/(?:直达|直達|直飞|直飛|Nonstop)/i.test(legFullText)) {
        domStops.push('直达');
        legStopCounts.push(0);
      } else {
        const stopMatch =
          legFullText.match(/(?:转机|轉機|经停|經停)\s*(\d+)\s*次/) || legFullText.match(/(\d+)\s*stops?/i);
        if (stopMatch) {
          const count = Number(stopMatch[1]);
          if (Number.isFinite(count) && count >= 0) {
            domStops.push(count === 0 ? '直达' : `转机${count}次`);
            legStopCounts.push(count);
          }
        }
      }
    });

    let stopsText = '';
    if (domStops.length > 0) {
      stopsText = domStops.every((s) => s === '直达') ? '直达' : domStops.join(' / ');
    }

    return { legTimes, stopsText, legStopCounts };
  }

  /**
   * Low-coupling fallback to capture city names from [jsname="yELBLe"] or single-pair page title
   * when the user opened a booking link directly without passing through /search first.
   */
  function extractBookingRouteLabels(doc, parsedTfs) {
    const gfrs = getGfrs();
    if (!doc || !parsedTfs || !Array.isArray(parsedTfs.legs) || parsedTfs.legs.length === 0) {
      return [];
    }
    const leg0 = parsedTfs.legs[0];
    if (!leg0 || leg0.origins.length !== 1 || leg0.destinations.length !== 1) return [];

    const cleanName = (raw) =>
      gfrs
        .normalizeSpace(raw || '')
        .replace(/[（(]\s*[A-Za-z]{3}\s*[）)]\s*$/g, '')
        .trim();
    const isPlausibleName = (s) => Boolean(s) && s.length <= 20 && !/\d/.test(s) && !/[→⇄]/.test(s);

    const yEl = typeof doc.querySelector === 'function' ? doc.querySelector('[jsname="yELBLe"]') : null;
    if (yEl && typeof yEl.getAttribute === 'function') {
      const origAttr = cleanName(yEl.getAttribute('data-origin-city-names'));
      const destAttr = cleanName(yEl.getAttribute('data-destination-city-names'));
      if (isPlausibleName(origAttr) && isPlausibleName(destAttr)) {
        const res = [{ originLabels: [origAttr], destinationLabels: [destAttr] }];
        if (parsedTfs.tripType === 1 && parsedTfs.legs.length === 2) {
          res.push({ originLabels: [destAttr], destinationLabels: [origAttr] });
        }
        return res;
      }
    }

    if (typeof doc.title !== 'string') return [];
    const title = gfrs.normalizeSpace(doc.title);
    if (!title) return [];

    const zhMatch = title.match(/(?:^|[·•]\s*)([^·•\-–|—]{1,22}?)\s*(?:至|到|飞往|飛往)\s*([^·•\-–|—]{1,22}?)\s*[-–|—]\s*Google/i);
    const enMatch = title.match(/(?:^|[·•]\s*)([A-Za-z][A-Za-z .'-]{1,24}?)\s+to\s+([A-Za-z][A-Za-z .'-]{1,24}?)\s*[-–|—]\s*Google/i);
    const match = zhMatch || enMatch;
    if (!match) return [];

    const origName = cleanName(match[1]);
    const destName = cleanName(match[2]);
    if (!isPlausibleName(origName) || !isPlausibleName(destName)) return [];

    const res = [{ originLabels: [origName], destinationLabels: [destName] }];
    if (parsedTfs.tripType === 1 && parsedTfs.legs.length === 2) {
      res.push({ originLabels: [destName], destinationLabels: [origName] });
    }
    return res;
  }

  function isBookingCollapseText(text) {
    const t = String(text || '').trim();
    if (!t) return false;
    return /^(?:收起|隐藏|隱藏|显示更少|顯示更少|view fewer|show fewer|fewer|less|hide|collapse)\b|(?:收起|隐藏|隱藏|更少|較少).*(?:预订|預訂|选项|選項|渠道|管道)|(?:fewer|less|hide)\s*(?:booking\s*)?options?/i.test(
      t
    );
  }

  function isBookingExpandText(text) {
    const t = String(text || '').trim();
    if (!t || isBookingCollapseText(t)) return false;
    return /(?:另外|其他|更多|展开|展開|显示更多|顯示更多|全部).*(?:预订|預訂|选项|選項|渠道|管道)|(?:view|show)\s*(?:all|\d+\s*)?more\s*(?:booking\s*)?options?|\b(?:more|additional)\s+booking\s+options?\b|\b\d+\s+more\s+options?\b/i.test(
      t
    );
  }

  function isBookingToggleLabel(el) {
    if (!el) return false;
    const text = `${(el.getAttribute && el.getAttribute('aria-label')) || ''} ${el.textContent || ''}`;
    return isBookingExpandText(text) || isBookingCollapseText(text) || /预订选项|預訂選項|booking option/i.test(text);
  }

  function isTargetDisabled(el) {
    if (!el) return true;
    if (el.disabled === true) return true;
    if (el.getAttribute && (el.getAttribute('disabled') !== null || el.getAttribute('aria-disabled') === 'true')) {
      return true;
    }
    return false;
  }

  function attachTrustedToggleTracker(el) {
    if (!el || typeof el.addEventListener !== 'function') return false;
    trustedTrackingAttached = true;
    if (trackedToggleElements && trackedToggleElements.has(el)) return true;
    if (trackedToggleElements) trackedToggleElements.add(el);

    const onTrustedInteraction = (e) => {
      if (!e || !e.isTrusted) return;
      if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
      if (sawExpandedTrueForUrl) {
        userCollapsedForPage = true;
      }
    };
    el.addEventListener('pointerdown', onTrustedInteraction, true);
    el.addEventListener('click', onTrustedInteraction, true);
    el.addEventListener('keydown', onTrustedInteraction, true);
    return true;
  }

  function hasInteractiveAttrs(el) {
    if (!el || !el.getAttribute) return false;
    return (
      el.getAttribute('jsaction') !== null ||
      el.getAttribute('role') === 'button' ||
      el.getAttribute('aria-expanded') !== null ||
      el.getAttribute('tabindex') !== null
    );
  }

  function findFirstVisibleMatch(rootNode, selectors, stopAt) {
    if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return null;
    for (const sel of selectors) {
      const list = Array.from(rootNode.querySelectorAll(sel));
      for (const el of list) {
        if (!isNodeOrAncestorHidden(el, stopAt)) return el;
      }
    }
    return null;
  }

  function collectExpandClickTargets(nKnuw, primaryEl, stopAt) {
    const targets = [];
    const seen = new Set();
    const addTarget = (el) => {
      if (!el || seen.has(el)) return;
      if (isTargetDisabled(el)) return;
      if (isNodeOrAncestorHidden(el, stopAt)) return;
      seen.add(el);
      targets.push(el);
    };

    addTarget(primaryEl);
    if (nKnuw && typeof nKnuw.querySelectorAll === 'function') {
      for (const sel of [
        '[jsname="R5tzVb"]',
        'button[jsname="LgbsSe"]',
        'button',
        '[role="button"]'
      ]) {
        for (const el of Array.from(nKnuw.querySelectorAll(sel))) {
          addTarget(el);
        }
      }
      if (hasInteractiveAttrs(nKnuw) || targets.length === 0) {
        addTarget(nKnuw);
      }
      for (const el of Array.from(nKnuw.querySelectorAll('[jsaction]'))) {
        addTarget(el);
      }
    }
    return targets;
  }

  function hasVisibleNikhadRows(searchRoot, stopAt) {
    if (!searchRoot || typeof searchRoot.querySelectorAll !== 'function') {
      const single = searchRoot && searchRoot.querySelector ? searchRoot.querySelector('.NIkhAd') : null;
      if (!single || isNodeOrAncestorHidden(single, stopAt)) return false;
      const rows = single.querySelectorAll ? Array.from(single.querySelectorAll('.gN1nAc, [jsname="Rt5rob"]')) : [];
      return rows.some((r) => !isNodeOrAncestorHidden(r, stopAt));
    }
    const nikhadList = Array.from(searchRoot.querySelectorAll('.NIkhAd'));
    for (const nikhad of nikhadList) {
      if (isNodeOrAncestorHidden(nikhad, stopAt)) continue;
      const rows = Array.from(nikhad.querySelectorAll('.gN1nAc')).concat(
        Array.from(nikhad.querySelectorAll('[jsname="Rt5rob"]'))
      );
      if (rows.some((r) => !isNodeOrAncestorHidden(r, stopAt))) {
        return true;
      }
    }
    return false;
  }

  function hasHiddenNikhad(searchRoot, stopAt) {
    if (!searchRoot) return false;
    const list =
      typeof searchRoot.querySelectorAll === 'function'
        ? Array.from(searchRoot.querySelectorAll('.NIkhAd'))
        : searchRoot.querySelector && searchRoot.querySelector('.NIkhAd')
          ? [searchRoot.querySelector('.NIkhAd')]
          : [];
    return list.some((nikhad) => isNodeOrAncestorHidden(nikhad, stopAt));
  }

  function findBookingToggleState(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    const container = findActiveBookingContainer(doc);
    const searchRoot = container || doc;
    const stopAt = container || (doc.body || null);

    // 1. Prefer Google Flights' dedicated [jsname="nKnuw"] expander footer inside active [jsname="DDLpqe"],
    // falling back to [jsname="tLYobd"] / [jscontroller="PZ8g7d"] / doc if Google places nKnuw outside DDLpqe
    let nKnuwNodes =
      typeof searchRoot.querySelectorAll === 'function'
        ? Array.from(searchRoot.querySelectorAll('[jsname="nKnuw"]')).filter(
            (el) => !isInBookingRow(el, stopAt) && !isNodeOrAncestorHidden(el, stopAt)
          )
        : [];
    if (nKnuwNodes.length === 0 && searchRoot !== doc && typeof doc.querySelectorAll === 'function') {
      const docStop = doc.body || null;
      nKnuwNodes = Array.from(doc.querySelectorAll('[jsname="tLYobd"] [jsname="nKnuw"]'))
        .concat(Array.from(doc.querySelectorAll('[jscontroller="PZ8g7d"] [jsname="nKnuw"]')))
        .filter(
          (el, idx, arr) =>
            arr.indexOf(el) === idx && !isInBookingRow(el, docStop) && !isNodeOrAncestorHidden(el, docStop)
        );
    }

    for (const nKnuw of nKnuwNodes) {
      const pzController = typeof nKnuw.closest === 'function' ? nKnuw.closest('[jscontroller="PZ8g7d"]') : null;
      const nKnuwAria = nKnuw.getAttribute ? nKnuw.getAttribute('aria-expanded') : null;
      const pzAria = pzController && pzController.getAttribute ? pzController.getAttribute('aria-expanded') : null;

      const expandedTrueEl =
        findFirstVisibleMatch(
          nKnuw,
          [
            'button[jsname="LgbsSe"][aria-expanded="true"]',
            'button[aria-expanded="true"]',
            '[role="button"][aria-expanded="true"]',
            '[aria-expanded="true"]'
          ],
          stopAt
        ) || (nKnuwAria === 'true' ? nKnuw : pzAria === 'true' ? nKnuw : null);

      if (expandedTrueEl) {
        return { state: 'expanded', toggleEl: expandedTrueEl, nKnuw, targets: [] };
      }

      const expandedFalseEl =
        findFirstVisibleMatch(
          nKnuw,
          [
            'button[jsname="LgbsSe"][aria-expanded="false"]',
            'button[aria-expanded="false"]',
            '[role="button"][aria-expanded="false"]',
            '[aria-expanded="false"]'
          ],
          stopAt
        ) || (nKnuwAria === 'false' ? nKnuw : pzAria === 'false' ? nKnuw : null);

      if (expandedFalseEl) {
        return {
          state: 'collapsed',
          toggleEl: expandedFalseEl,
          nKnuw,
          targets: collectExpandClickTargets(nKnuw, expandedFalseEl, stopAt)
        };
      }
    }

    // 2. Structural fallback when [jsname="nKnuw"] lacks aria-expanded attribute
    // (evaluated BEFORE generic non-nKnuw aria-expanded fallback so unrelated buttons inside DDLpqe cannot hijack nKnuw)
    if (nKnuwNodes.length > 0) {
      const nKnuw = nKnuwNodes[0];
      if (hasVisibleNikhadRows(searchRoot, stopAt)) {
        return { state: 'expanded', toggleEl: nKnuw, nKnuw, targets: [] };
      }

      const primaryBtn = findFirstVisibleMatch(
        nKnuw,
        ['button[jsname="LgbsSe"]', 'button', '[role="button"]', '[jsname="R5tzVb"]'],
        stopAt
      );
      const labelText = [
        nKnuw.textContent || '',
        primaryBtn && primaryBtn.getAttribute ? primaryBtn.getAttribute('aria-label') || '' : ''
      ].join(' ');

      if (isBookingCollapseText(labelText)) {
        return { state: 'expanded', toggleEl: primaryBtn || nKnuw, nKnuw, targets: [] };
      }

      const hasCollapsedSignal =
        hasHiddenNikhad(searchRoot, stopAt) ||
        extractCollapsedOptionCount(doc) > 0 ||
        Boolean(searchRoot.querySelector && searchRoot.querySelector('[data-expandarialabel]')) ||
        isBookingExpandText(labelText);
      if (hasCollapsedSignal) {
        const targets = collectExpandClickTargets(nKnuw, primaryBtn, stopAt);
        if (targets.length > 0) {
          return { state: 'collapsed', toggleEl: primaryBtn || nKnuw, nKnuw, targets };
        }
      }
    }

    // 3. Fallback: non-row toggle inside active [jsname="DDLpqe"] (never match row internal buttons!)
    if (typeof searchRoot.querySelectorAll === 'function') {
      const nonRowFilter = (el) => !isInBookingRow(el, stopAt) && !isNodeOrAncestorHidden(el, stopAt);
      const allTrue = [];
      const allFalse = [];
      for (const sel of ['button[aria-expanded="true"]', '[role="button"][aria-expanded="true"]']) {
        for (const el of Array.from(searchRoot.querySelectorAll(sel))) {
          if (nonRowFilter(el)) allTrue.push(el);
        }
      }
      for (const sel of ['button[aria-expanded="false"]', '[role="button"][aria-expanded="false"]']) {
        for (const el of Array.from(searchRoot.querySelectorAll(sel))) {
          if (nonRowFilter(el)) allFalse.push(el);
        }
      }

      const labeledFalse = allFalse.find((el) => {
        const text = `${(el.getAttribute && el.getAttribute('aria-label')) || ''} ${el.textContent || ''}`;
        return isBookingToggleLabel(el) && !isBookingCollapseText(text);
      });
      if (labeledFalse) {
        return {
          state: 'collapsed',
          toggleEl: labeledFalse,
          nKnuw: null,
          targets: collectExpandClickTargets(null, labeledFalse, stopAt)
        };
      }

      const labeledTrue = allTrue.find(isBookingToggleLabel);
      if (labeledTrue) {
        return { state: 'expanded', toggleEl: labeledTrue, nKnuw: null, targets: [] };
      }

      // Check aria-expanded-less buttons matching booking expand/collapse copy
      const allButtons = [];
      for (const sel of ['button', '[role="button"]']) {
        for (const el of Array.from(searchRoot.querySelectorAll(sel))) {
          if (nonRowFilter(el)) allButtons.push(el);
        }
      }
      const expandTextBtn = allButtons.find((el) => {
        const text = `${(el.getAttribute && el.getAttribute('aria-label')) || ''} ${el.textContent || ''}`;
        return isBookingExpandText(text);
      });
      if (expandTextBtn) {
        return {
          state: 'collapsed',
          toggleEl: expandTextBtn,
          nKnuw: null,
          targets: collectExpandClickTargets(null, expandTextBtn, stopAt)
        };
      }
      const collapseTextBtn = allButtons.find((el) => {
        const text = `${(el.getAttribute && el.getAttribute('aria-label')) || ''} ${el.textContent || ''}`;
        return isBookingCollapseText(text);
      });
      if (collapseTextBtn) {
        return { state: 'expanded', toggleEl: collapseTextBtn, nKnuw: null, targets: [] };
      }

      if (allFalse.length > 0 && allTrue.length === 0) {
        return {
          state: 'collapsed',
          toggleEl: allFalse[0],
          nKnuw: null,
          targets: collectExpandClickTargets(null, allFalse[0], stopAt)
        };
      }
    }

    return null;
  }

  function resetExpandTracking() {
    expandAttemptsForUrl = 0;
    lastExpandAttemptAt = 0;
    sawExpandedTrueForUrl = false;
    lastToggleEl = null;
    lastAttemptedToggleEl = null;
    lastObservedCurrency = '';
    userCollapsedForPage = false;
    trustedTrackingAttached = false;
    reExpandCount = 0;
  }

  function maybeAutoExpandBookingOptions(doc, settings, now = Date.now()) {
    const CURR = getCurr();
    if (!settings || settings.autoExpandBookingOptions === false) return false;
    if (!doc || typeof doc.querySelector !== 'function') return false;

    const displayedCurr = CURR.getDisplayedPageCurrency(doc);
    if (displayedCurr) {
      if (lastObservedCurrency && lastObservedCurrency !== displayedCurr) {
        resetExpandTracking();
      }
      lastObservedCurrency = displayedCurr;
    }

    const toggleState = findBookingToggleState(doc);
    if (!toggleState) return false;

    if (toggleState.nKnuw) attachTrustedToggleTracker(toggleState.nKnuw);
    if (toggleState.toggleEl) attachTrustedToggleTracker(toggleState.toggleEl);

    if (toggleState.state === 'expanded') {
      sawExpandedTrueForUrl = true;
      lastToggleEl = toggleState.toggleEl || null;
      return false;
    }

    if (toggleState.state !== 'collapsed' || !toggleState.targets || toggleState.targets.length === 0) {
      return false;
    }

    if (sawExpandedTrueForUrl) {
      if (trustedTrackingAttached) {
        if (userCollapsedForPage || reExpandCount >= 3) {
          return false;
        }
        // In real DOM, state reverted to collapsed without a trusted user click (e.g. hydration/in-place refresh)
        reExpandCount += 1;
        sawExpandedTrueForUrl = false;
        expandAttemptsForUrl = 0;
        lastToggleEl = null;
      } else if (lastToggleEl && isNodeInDoc(doc, lastToggleEl)) {
        return false;
      } else {
        sawExpandedTrueForUrl = false;
        expandAttemptsForUrl = 0;
        lastToggleEl = null;
      }
    }

    if (lastAttemptedToggleEl && toggleState.toggleEl && lastAttemptedToggleEl !== toggleState.toggleEl) {
      expandAttemptsForUrl = 0;
    }

    if (expandAttemptsForUrl >= 8) return false;
    if (now - lastExpandAttemptAt < 450) return false;

    const targets = toggleState.targets;
    const attemptIdx = expandAttemptsForUrl;
    const targetEl = targets[attemptIdx % targets.length];
    const useSyntheticClickEvent = attemptIdx >= targets.length;

    lastAttemptedToggleEl = toggleState.toggleEl || targetEl;
    expandAttemptsForUrl += 1;
    lastExpandAttemptAt = now;
    CURR.triggerWizClick(targetEl, useSyntheticClickEvent ? { syntheticClickEvent: true } : undefined);
    return true;
  }

  function applyBookingDomEnhancements(ctx, doc = document) {
    const GFRS = getGfrs();
    if (!ctx || !ctx.isContextValid() || ctx.isScanTab) return;
    const href = typeof window !== 'undefined' && window.location ? window.location.href : '';
    if (href && !GFRS.isBookingPageUrl(href)) return;

    if (ctx.isSyncingCurrency()) {
      if (!expandRetryTimer) {
        expandRetryTimer = setTimeout(() => {
          expandRetryTimer = null;
          if (ctx.isContextValid()) {
            applyBookingDomEnhancements(ctx, doc);
          }
        }, 500);
      }
      return;
    }

    const settings = ctx.getSettings();
    if (maybeAutoExpandBookingOptions(doc, settings)) {
      if (expandRetryTimer) clearTimeout(expandRetryTimer);
      expandRetryTimer = setTimeout(() => {
        expandRetryTimer = null;
        if (ctx.isContextValid()) {
          applyBookingDomEnhancements(ctx, doc);
        }
      }, 650);
    }
    sortBookingRowsInPlace(doc);
  }

  function disconnectObserver() {
    if (bodyMutationObserver) {
      bodyMutationObserver.disconnect();
      bodyMutationObserver = null;
    }
  }

  function buildTooltip(ctx, region, record, settings) {
    const lines = [`${region.label} (${region.gl} / ${region.curr})`];
    if (!record) {
      lines.push(tMsg(ctx, 'booking_tip_unseen'));
      return lines.join('\n');
    }

    lines.push(tMsg(ctx, 'booking_tip_lowest', { price: record.primaryText || record.amount }));
    if (record.secondaryText) {
      lines.push(tMsg(ctx, 'booking_tip_secondary', { price: record.secondaryText }));
    }
    if (record.altDualCurrencyText && record.altDualCurrencyText !== record.secondaryText) {
      lines.push(tMsg(ctx, 'booking_tip_alt_dual', { text: record.altDualCurrencyText }));
    }
    if (record.provider) {
      lines.push(tMsg(ctx, 'booking_tip_provider', { provider: record.provider }));
    }
    const optCount = record.maxOptionCount || record.visibleOptionCount || 0;
    if (optCount > 0) {
      const status = record.isComplete
        ? tMsg(ctx, 'booking_tip_complete')
        : tMsg(ctx, 'booking_tip_incomplete', { min: settings.minBookingOptions });
      lines.push(tMsg(ctx, 'booking_tip_options', { count: optCount, status }));
    }
    if (record.previousPrimaryText && record.previousAmount && record.previousAmount !== record.amount) {
      lines.push(tMsg(ctx, 'booking_tip_prev_price', { price: record.previousPrimaryText }));
    }
    if (record.lastPrimaryText && record.lastAmount && record.lastAmount !== record.amount) {
      lines.push(tMsg(ctx, 'booking_tip_last_price', { price: record.lastPrimaryText }));
    }
    if (record.visitCount) {
      lines.push(tMsg(ctx, 'booking_tip_visits', { count: record.visitCount }));
    }
    if (record.lastCheckedAt) {
      lines.push(tMsg(ctx, 'booking_tip_last_checked', { time: formatTime(record.lastCheckedAt) }));
    }
    lines.push(tMsg(ctx, 'booking_tip_click'));
    return lines.join('\n');
  }

  async function capturePassivePrice(ctx) {
    const GFRS = getGfrs();
    const CURR = getCurr();
    if (!ctx.isContextValid()) {
      onLeave();
      return;
    }
    if (ctx.isScanTab) return;
    if (!GFRS.isBookingPageUrl(window.location.href)) return;

    // Expand collapsed options & sort native rows even when URL has no gl param yet
    applyBookingDomEnhancements(ctx, document);

    if (isSavingPassive || ctx.isSyncingCurrency()) return;

    const flightKey = GFRS.getFlightKey(window.location.href);
    if (!flightKey) return;
    const region = GFRS.getCurrentRegionFromUrl(window.location.href);
    const meta = buildFlightMeta(window.location.href, document);

    if (!region.gl) {
      if (meta && !recordedVisitForUrl && meta.legTimes && meta.legTimes.length > 0) {
        isSavingPassive = true;
        try {
          await GFRS.saveFlightMeta(flightKey, meta);
          recordedVisitForUrl = true;
        } finally {
          isSavingPassive = false;
        }
      }
      return;
    }

    const settings = ctx.getSettings();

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
    timer6000 = setTimeout(() => capturePassivePrice(ctx), 6000);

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
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-expanded', 'aria-hidden', 'hidden']
      });
    }
  }

  async function handleScanToggle(ctx) {
    const CURR = getCurr();
    const flightKey = ctx.getFlightKey();
    if (!flightKey) return;
    if (scanState.running) {
      scanState = { running: false, statusText: tMsg(ctx, 'booking_scan_stopping'), error: false };
      ctx.render();
      await ctx.sendRuntimeMessage({ type: 'STOP_SCAN' });
      return;
    }

    scanState = { running: true, statusText: tMsg(ctx, 'booking_scan_starting'), error: false };
    ctx.render();
    const currentRegion = ctx.getCurrentRegion();
    const resp = await ctx.sendRuntimeMessage({
      type: 'START_SCAN',
      baseUrl: window.location.href,
      flightKey,
      currentRegionKey: currentRegion.key,
      currentDisplayedCurrency: CURR.getDisplayedPageCurrency(document) || currentRegion.curr,
      language: ctx.getSettings().language,
      meta: buildFlightMeta(window.location.href, document)
    });

    if (!resp || !resp.ok) {
      scanState = {
        running: false,
        statusText:
          resp && resp.reason === 'already_running'
            ? tMsg(ctx, 'booking_scan_already_running')
            : tMsg(ctx, 'booking_scan_start_failed'),
        error: true
      };
      ctx.render();
    }
  }

  async function onEnter(ctx, { flightChanged }) {
    const GFRS = getGfrs();
    const TFS = getTfs();
    recordedVisitForUrl = false;
    resetExpandTracking();
    if (flightChanged) {
      scanState = { running: false, statusText: '', error: false };
    }

    if (TFS) {
      try {
        const tfs = new URL(window.location.href).searchParams.get('tfs');
        const parsedTfs = tfs ? TFS.parseTfsLocations(tfs) : null;
        if (parsedTfs) {
          GFRS.recordLocationsFromTfs(parsedTfs, extractBookingRouteLabels(document, parsedTfs));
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
          statusText: scanResp.statusText || tMsg(ctx, 'booking_scan_in_progress'),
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
    scanBtn.textContent = scanState.running ? tMsg(ctx, 'booking_stop_btn') : tMsg(ctx, 'booking_scan_btn');
    scanBtn.title = scanState.running
      ? tMsg(ctx, 'booking_stop_title')
      : tMsg(ctx, 'booking_scan_title', { min: settings.minBookingOptions });
    scanBtn.addEventListener('click', () => handleScanToggle(ctx));
    buttons.push(scanBtn);

    if (Object.keys(flightPrices).length > 0) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'gfrs-btn';
      clearBtn.textContent = tMsg(ctx, 'booking_clear_btn');
      clearBtn.title = tMsg(ctx, 'booking_clear_title');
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
      const displayLabel = getRegionLabel(ctx, region);

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = isActive ? 'gfrs-pill active' : 'gfrs-pill';
      pill.title = buildTooltip(ctx, { ...region, label: displayLabel, curr: effectiveCurr }, record, settings);

      pill.addEventListener('click', () => {
        ctx.switchToRegion(region, effectiveCurr, isActive);
      });

      const topRow = document.createElement('div');
      topRow.className = 'gfrs-pill-top';

      const labelSpan = document.createElement('span');
      labelSpan.className = 'gfrs-pill-label';
      labelSpan.textContent = displayLabel;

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
          warnBadge.textContent = tMsg(ctx, 'booking_badge_few', { count: record.maxOptionCount || 1 });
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
        mainPrice.textContent = isActive ? tMsg(ctx, 'booking_pill_loading') : tMsg(ctx, 'booking_pill_unseen');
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
      ? tMsg(ctx, 'common_current_region', { gl: currentRegion.gl, curr: currentRegion.curr })
      : tMsg(ctx, 'common_no_region_param');
    const modeText = settings.useCurrentPageCurrency
      ? tMsg(ctx, 'booking_mode_same')
      : tMsg(ctx, 'booking_mode_per_country');
    hint.textContent = tMsg(ctx, 'booking_hint', {
      regionText: curText,
      modeText,
      min: settings.minBookingOptions
    });
    body.appendChild(hint);
  }

  function onStorageChanged(changes, ctx) {
    const GFRS = getGfrs();
    const flightKey = ctx.getFlightKey();
    if (changes[GFRS.STORAGE_KEYS.SETTINGS]) {
      resetExpandTracking();
      applyBookingDomEnhancements(ctx, document);
    }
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

  function onCurrencySynced(ctx) {
    resetExpandTracking();
    if (!ctx || !ctx.isContextValid() || ctx.isScanTab) return;
    if (expandRetryTimer) clearTimeout(expandRetryTimer);
    expandRetryTimer = setTimeout(() => {
      expandRetryTimer = null;
      if (ctx.isContextValid()) {
        capturePassivePrice(ctx);
      }
    }, 650);
  }

  const adapter = {
    id: 'booking',
    priority: 10,
    supportsCurrencyModeToggle: true,
    match(url, ctx) {
      return getGfrs().isBookingPageUrl(url) && Boolean(ctx && ctx.flightKey);
    },
    onEnter,
    onLeave,
    onCurrencySynced,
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
    sortBookingRowsInPlace,
    maybeAutoExpandBookingOptions,
    findBookingToggleState,
    resetExpandTracking,
    extractBookingRouteLabels,
    extractBookingFlightTimes
  };

  root.GFRS_PAGES = root.GFRS_PAGES || {};
  root.GFRS_PAGES.booking = adapter;
  if (typeof module === 'object' && module.exports) {
    module.exports = adapter;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
