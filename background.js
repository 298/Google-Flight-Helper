(function (root) {
  'use strict';

  if (typeof importScripts === 'function') {
    importScripts('i18n.js', 'shared.js');
  }

  const I18N = root.GFRS_I18N || (typeof require === 'function' ? require('./i18n.js') : null);
  const GFRS = root.GFRS || (typeof require === 'function' ? require('./shared.js') : null);
  let activeScan = null;
  let localesReadyPromise = null;

  function ensureLocalesReady() {
    if (!I18N || typeof I18N.loadCatalogsInExtensionContext !== 'function') {
      return Promise.resolve();
    }
    if (typeof I18N.hasCatalogsLoaded === 'function' && I18N.hasCatalogsLoaded()) {
      return Promise.resolve();
    }
    if (!localesReadyPromise) {
      localesReadyPromise = I18N.loadCatalogsInExtensionContext().finally(() => {
        localesReadyPromise = null;
      });
    }
    return localesReadyPromise;
  }

  function tScan(scan, key, params) {
    const lang = (scan && scan.lang) || (I18N ? I18N.detectDefaultLanguage() : 'en');
    return I18N ? I18N.t(lang, key, params) : key;
  }

  function getRegionLabel(region, scan) {
    const lang = (scan && scan.lang) || (I18N ? I18N.detectDefaultLanguage() : 'en');
    return I18N ? I18N.getRegionDisplayLabel(region, lang) : (region && region.label) || '';
  }

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local' || !activeScan || !GFRS) return;
      if (changes[GFRS.STORAGE_KEYS.SETTINGS]) {
        const nextSettings = GFRS.sanitizeSettings(changes[GFRS.STORAGE_KEYS.SETTINGS].newValue);
        if (nextSettings && nextSettings.language) {
          activeScan.lang = nextSettings.language;
        }
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome.action && chrome.action.onClicked) {
    chrome.action.onClicked.addListener(() => {
      chrome.runtime.openOptionsPage();
    });
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function cancellableSleep(scan, totalMs) {
    const stepMs = 250;
    let elapsed = 0;
    while (elapsed < totalMs) {
      if (!scan || scan.cancelled) return false;
      const chunk = Math.min(stepMs, totalMs - elapsed);
      await sleep(chunk);
      elapsed += chunk;
    }
    return Boolean(scan && !scan.cancelled);
  }

  function sendStatusToSource(scan, payload) {
    if (!scan || !scan.sourceTabId || typeof chrome === 'undefined' || !chrome.tabs) return;
    try {
      chrome.tabs
        .sendMessage(scan.sourceTabId, {
          type: 'SCAN_STATUS',
          flightKey: scan.flightKey,
          ...payload
        })
        .catch(() => {});
    } catch (_) {}
  }

  function updateScanStatus(scan, statusText, extra = {}) {
    if (!scan) return;
    scan.statusText = statusText;
    sendStatusToSource(scan, {
      running: scan.running,
      statusText,
      ...extra
    });
  }

  function tabsCreate(createProps) {
    return new Promise((resolve, reject) => {
      chrome.tabs.create(createProps, (tab) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(tab);
        }
      });
    });
  }

  function tabsUpdate(tabId, updateProps) {
    return new Promise((resolve, reject) => {
      chrome.tabs.update(tabId, updateProps, (tab) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(tab);
        }
      });
    });
  }

  function tabsReload(tabId) {
    return new Promise((resolve, reject) => {
      chrome.tabs.reload(tabId, {}, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve();
        }
      });
    });
  }

  function tabsGet(tabId) {
    return new Promise((resolve) => {
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError) {
          resolve(null);
        } else {
          resolve(tab);
        }
      });
    });
  }

  function tabsRemove(tabId) {
    return new Promise((resolve) => {
      chrome.tabs.remove(tabId, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    });
  }

  function sendTabMessage(tabId, message) {
    return new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(response);
        }
      });
    });
  }

  async function waitForTabComplete(scan, tabId, timeoutMs = 20000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!scan || scan.cancelled) return false;
      const tab = await tabsGet(tabId);
      if (!tab) throw new Error('SCAN_TAB_CLOSED');
      if (tab.status === 'complete') return true;
      await sleep(250);
    }
    return true;
  }

  async function waitForReloadAfterCurrencySync(scan, tabId, targetCurr, timeoutMs = 20000) {
    const detectStart = Date.now();
    while (Date.now() - detectStart < 6000) {
      if (!scan || scan.cancelled) return false;
      const tab = await tabsGet(tabId);
      if (!tab) throw new Error('SCAN_TAB_CLOSED');
      if (tab.status === 'loading') {
        return waitForTabComplete(scan, tabId, timeoutMs);
      }
      try {
        const check = await sendTabMessage(tabId, {
          type: 'EXTRACT_BOOKING_PRICES',
          minBookingOptions: 1
        });
        if (check && check.displayedCurrency === targetCurr) {
          return true;
        }
      } catch (_) {
        await sleep(200);
        return waitForTabComplete(scan, tabId, timeoutMs);
      }
      await sleep(150);
    }
    return waitForTabComplete(scan, tabId, timeoutMs);
  }

  // Pure decision helper (unit-tested offline in Node)
  function evaluateScanExtraction(response, expectedCurr, useCurrentCurr) {
    const displayedCurr = response && response.displayedCurrency ? String(response.displayedCurrency).trim().toUpperCase() : '';
    const result = response && response.result ? response.result : null;

    if (useCurrentCurr) {
      const actualCurr = displayedCurr || String(expectedCurr || '').trim().toUpperCase();
      return {
        accepted: Boolean(result),
        actualCurr,
        result
      };
    }

    // In 1-currency-per-country mode, require non-empty displayedCurr strictly equal to expectedCurr
    const currMatches = Boolean(displayedCurr && expectedCurr && displayedCurr === expectedCurr);
    return {
      accepted: Boolean(currMatches && result),
      actualCurr: displayedCurr,
      result: currMatches ? result : null
    };
  }

  async function extractWithShortHydrationPolls(scan, tabId, minBookingOptions, expectedCurr, useCurrentCurr) {
    for (let poll = 0; poll < 3; poll += 1) {
      if (!scan || scan.cancelled) return null;
      const response = await sendTabMessage(tabId, {
        type: 'EXTRACT_BOOKING_PRICES',
        minBookingOptions
      });
      const evaluated = evaluateScanExtraction(response, expectedCurr, useCurrentCurr);
      if (evaluated.accepted && evaluated.result && evaluated.result.isComplete) {
        return evaluated;
      }
      if (poll < 2) {
        const ok = await cancellableSleep(scan, 1000);
        if (!ok) return evaluated.accepted ? evaluated : null;
      } else {
        return evaluated.accepted ? evaluated : null;
      }
    }
    return null;
  }

  function randomDelayMs(settings) {
    const jitter = settings.jitterMs > 0 ? Math.floor(Math.random() * (settings.jitterMs + 1)) : 0;
    return settings.betweenRegionsDelayMs + jitter;
  }

  async function tryReadSourceTab(scan, settings, region, targetCurr, useCurrentCurr, baseUrl, currentRegionKey) {
    const regionKey = GFRS.getRegionKey(region.gl, targetCurr);
    const isSourceMatch = useCurrentCurr
      ? region.gl === GFRS.getCurrentRegionFromUrl(baseUrl).gl
      : regionKey === currentRegionKey;

    if (!isSourceMatch || !scan.sourceTabId) return false;

    try {
      const sourceResp = await sendTabMessage(scan.sourceTabId, {
        type: 'EXTRACT_BOOKING_PRICES',
        minBookingOptions: settings.minBookingOptions
      });
      const evaluated = evaluateScanExtraction(sourceResp, targetCurr, useCurrentCurr);
      if (evaluated.accepted && evaluated.result) {
        const saveKey = GFRS.getRegionKey(region.gl, evaluated.actualCurr || targetCurr);
        await GFRS.saveRegionPrice(scan.flightKey, saveKey, evaluated.result, {
          incrementVisit: false,
          meta: scan.meta
        });
        if (evaluated.result.isComplete) {
          return true;
        }
      }
    } catch (_) {
      // Fall back to scanning in background tab
    }
    return false;
  }

  async function syncScanTabCurrency(scan, region, targetCurr) {
    const syncResp = await sendTabMessage(scan.scanTabId, {
      type: 'SYNC_CURRENCY',
      targetCurr
    });

    if (!syncResp || !syncResp.ok) {
      return { ok: false, lastSyncedCurr: '' };
    }

    if (syncResp.changed) {
      updateScanStatus(
        scan,
        tScan(scan, 'scan_currency_switched', {
          region: getRegionLabel(region, scan),
          curr: targetCurr
        })
      );
      const reloadedAfterCurr = await waitForReloadAfterCurrencySync(
        scan,
        scan.scanTabId,
        targetCurr,
        20000
      );
      if (!reloadedAfterCurr || scan.cancelled) {
        return { ok: false, lastSyncedCurr: targetCurr };
      }

      try {
        const verifyResp = await sendTabMessage(scan.scanTabId, {
          type: 'EXTRACT_BOOKING_PRICES',
          minBookingOptions: 1
        });
        if (verifyResp && verifyResp.displayedCurrency && verifyResp.displayedCurrency !== targetCurr) {
          await tabsReload(scan.scanTabId);
          await cancellableSleep(scan, 350);
          await waitForTabComplete(scan, scan.scanTabId, 20000);
        }
      } catch (_) {}
      return { ok: true, lastSyncedCurr: targetCurr };
    }

    return { ok: true, lastSyncedCurr: syncResp.currentCurrency || targetCurr };
  }

  async function scanSingleRegion(scan, settings, region, idx, totalRegions, baseUrl, fixedCurr, useCurrentCurr, state) {
    const targetCurr = useCurrentCurr && fixedCurr ? fixedCurr : region.curr;
    const targetUrl = GFRS.buildRegionUrl(baseUrl, region.gl, targetCurr, settings.keepHl);
    const progressPrefix = `(${idx + 1}/${totalRegions})`;
    let gotComplete = false;

    for (let attempt = 1; attempt <= settings.maxRetriesIfIncomplete; attempt += 1) {
      if (scan.cancelled) break;

      const regionName = getRegionLabel(region, scan);
      if (attempt === 1) {
        updateScanStatus(
          scan,
          tScan(scan, 'scan_querying', {
            region: regionName,
            curr: targetCurr,
            index: idx + 1,
            total: totalRegions
          })
        );
      } else {
        updateScanStatus(
          scan,
          tScan(scan, 'scan_retrying', {
            region: regionName,
            min: settings.minBookingOptions,
            attempt,
            max: settings.maxRetriesIfIncomplete
          })
        );
      }

      if (!scan.scanTabId) {
        const tab = await tabsCreate({ url: targetUrl, active: false });
        scan.scanTabId = tab.id;
      } else if (attempt === 1) {
        await tabsUpdate(scan.scanTabId, { url: targetUrl });
      } else {
        await tabsReload(scan.scanTabId);
      }

      await cancellableSleep(scan, 350);
      const loaded = await waitForTabComplete(scan, scan.scanTabId, 20000);
      if (!loaded || scan.cancelled) break;

      const settled = await cancellableSleep(scan, 600);
      if (!settled || scan.cancelled) break;

      let currencyReady = true;
      if (!useCurrentCurr) {
        const syncOutcome = await syncScanTabCurrency(scan, region, targetCurr);
        if (syncOutcome.lastSyncedCurr) {
          state.lastSyncedCurr = syncOutcome.lastSyncedCurr;
        }
        currencyReady = syncOutcome.ok;
      }

      if (currencyReady) {
        const waited = await cancellableSleep(scan, settings.pageRenderWaitMs);
        if (!waited || scan.cancelled) break;

        const evaluated = await extractWithShortHydrationPolls(
          scan,
          scan.scanTabId,
          settings.minBookingOptions,
          targetCurr,
          useCurrentCurr
        );

        if (evaluated && evaluated.result) {
          const saveKey = GFRS.getRegionKey(region.gl, evaluated.actualCurr || targetCurr);
          await GFRS.saveRegionPrice(scan.flightKey, saveKey, evaluated.result, {
            incrementVisit: true,
            meta: scan.meta
          });
          if (evaluated.result.isComplete) {
            gotComplete = true;
            break;
          }
        }
      }

      if (attempt < settings.maxRetriesIfIncomplete && !scan.cancelled) {
        const retryWait = randomDelayMs(settings);
        updateScanStatus(
          scan,
          tScan(scan, 'scan_retry_wait', {
            region: getRegionLabel(region, scan),
            sec: Math.round(retryWait / 1000)
          })
        );
        const ok = await cancellableSleep(scan, retryWait);
        if (!ok) break;
      }
    }

    if (!gotComplete && !scan.cancelled) {
      updateScanStatus(
        scan,
        tScan(scan, 'scan_skipped_incomplete', {
          region: getRegionLabel(region, scan),
          min: settings.minBookingOptions
        })
      );
    }
  }

  async function restoreOriginalCurrency(tabIdToClose, originalCurr, lastSyncedCurr) {
    if (!tabIdToClose || !originalCurr || !lastSyncedCurr || lastSyncedCurr === originalCurr) return;
    try {
      await sendTabMessage(tabIdToClose, {
        type: 'SYNC_CURRENCY',
        targetCurr: originalCurr
      });
      const restoreStart = Date.now();
      while (Date.now() - restoreStart < 4000) {
        const t = await tabsGet(tabIdToClose);
        if (!t || t.status === 'loading') break;
        await sleep(150);
      }
    } catch (_) {}
  }

  async function runScan(scan, baseUrl, currentRegionKey, currentDisplayedCurrency) {
    const originalCurr = currentDisplayedCurrency || GFRS.getCurrentRegionFromUrl(baseUrl).curr;
    const state = { lastSyncedCurr: originalCurr };
    let useCurrentCurr = false;

    try {
      await ensureLocalesReady();
      const settings = await GFRS.loadSettings();
      scan.lang = settings.language;
      useCurrentCurr = Boolean(settings.useCurrentPageCurrency);
      const fixedCurr = useCurrentCurr ? (currentDisplayedCurrency || originalCurr) : '';
      const enabledRegions = settings.regions.filter((r) => r.enabled);

      if (enabledRegions.length === 0) {
        updateScanStatus(scan, tScan(scan, 'scan_no_enabled_regions'), { running: false, error: true });
        return;
      }

      const totalRegions = enabledRegions.length;

      for (let idx = 0; idx < totalRegions; idx += 1) {
        if (scan.cancelled) break;
        const region = enabledRegions[idx];
        const targetCurr = useCurrentCurr && fixedCurr ? fixedCurr : region.curr;

        const reusedSource = await tryReadSourceTab(
          scan,
          settings,
          region,
          targetCurr,
          useCurrentCurr,
          baseUrl,
          currentRegionKey
        );
        if (reusedSource) {
          updateScanStatus(
            scan,
            tScan(scan, 'scan_reused_source', {
              region: getRegionLabel(region, scan),
              index: idx + 1,
              total: totalRegions
            })
          );
          continue;
        }

        try {
          await scanSingleRegion(scan, settings, region, idx, totalRegions, baseUrl, fixedCurr, useCurrentCurr, state);
        } catch (err) {
          // Content script unreachable usually means Google redirected outside /travel/flights/* (e.g. /sorry/ CAPTCHA)
          scan.cancelled = true;
          updateScanStatus(scan, tScan(scan, 'scan_captcha_stopped'), { running: false, error: true });
          return;
        }

        if (idx < totalRegions - 1 && !scan.cancelled) {
          const nextRegion = enabledRegions[idx + 1];
          const waitMs = randomDelayMs(settings);
          updateScanStatus(
            scan,
            tScan(scan, 'scan_next_delay', {
              sec: Math.round(waitMs / 1000),
              region: getRegionLabel(nextRegion, scan),
              index: idx + 2,
              total: totalRegions
            })
          );
          const ok = await cancellableSleep(scan, waitMs);
          if (!ok) break;
        }
      }

      if (!scan.cancelled) {
        updateScanStatus(scan, tScan(scan, 'scan_completed'), { running: false, completed: true });
      }
    } catch (err) {
      if (scan && !scan.cancelled) {
        updateScanStatus(
          scan,
          tScan(scan, 'scan_interrupted', {
            error: (err && err.message) || tScan(scan, 'scan_unknown_error')
          }),
          { running: false, error: true }
        );
      }
    } finally {
      const tabIdToClose = scan.scanTabId;
      if (!useCurrentCurr) {
        await restoreOriginalCurrency(tabIdToClose, originalCurr, state.lastSyncedCurr);
      }
      scan.scanTabId = null;
      scan.running = false;
      if (tabIdToClose) {
        await tabsRemove(tabIdToClose);
      }
      if (activeScan === scan) {
        activeScan = null;
      }
    }
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return false;

      if (message.type === 'GET_TAB_ROLE') {
        const isScanTab = Boolean(
          sender &&
            sender.tab &&
            activeScan &&
            activeScan.scanTabId &&
            sender.tab.id === activeScan.scanTabId
        );
        if (I18N && (!I18N.hasCatalogsLoaded || !I18N.hasCatalogsLoaded())) {
          ensureLocalesReady()
            .catch(() => {})
            .finally(() => {
              sendResponse({
                isScanTab,
                i18nCatalogs: I18N ? I18N.getCatalogs() : null
              });
            });
          return true;
        }
        sendResponse({
          isScanTab,
          i18nCatalogs: I18N ? I18N.getCatalogs() : null
        });
        return false;
      }

      if (message.type === 'OPEN_OPTIONS') {
        chrome.runtime.openOptionsPage();
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === 'GET_SCAN_STATUS') {
        const sameFlight = Boolean(activeScan && (!message.flightKey || activeScan.flightKey === message.flightKey));
        sendResponse({
          running: Boolean(activeScan && activeScan.running && sameFlight),
          statusText: sameFlight && activeScan ? activeScan.statusText : ''
        });
        return false;
      }

      if (message.type === 'STOP_SCAN') {
        if (activeScan) {
          const scanToStop = activeScan;
          scanToStop.cancelled = true;
          scanToStop.running = false;
          updateScanStatus(scanToStop, tScan(scanToStop, 'scan_stopped_manual'), { running: false });
          if (scanToStop.scanTabId) {
            const id = scanToStop.scanTabId;
            scanToStop.scanTabId = null;
            tabsRemove(id);
          }
          activeScan = null;
        }
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === 'START_SCAN') {
        if (activeScan && activeScan.running) {
          sendResponse({ ok: false, reason: 'already_running', statusText: activeScan.statusText });
          return false;
        }
        if (!message.baseUrl || !message.flightKey) {
          sendResponse({ ok: false, reason: 'missing_params' });
          return false;
        }
        if (!GFRS.isBookingPageUrl(message.baseUrl)) {
          sendResponse({ ok: false, reason: 'not_booking_page' });
          return false;
        }

        const scan = {
          running: true,
          cancelled: false,
          scanTabId: null,
          sourceTabId: sender && sender.tab ? sender.tab.id : null,
          flightKey: message.flightKey,
          meta: message.meta || null,
          lang: message.language || (I18N ? I18N.detectDefaultLanguage() : 'en'),
          statusText: ''
        };
        scan.statusText = tScan(scan, 'scan_init_starting');
        activeScan = scan;
        runScan(
          scan,
          message.baseUrl,
          message.currentRegionKey || '',
          message.currentDisplayedCurrency || ''
        );
        sendResponse({ ok: true });
        return false;
      }

      return false;
    });
  }

  const exported = {
    evaluateScanExtraction
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
