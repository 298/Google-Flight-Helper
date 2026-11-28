(function () {
  'use strict';

  const GFRS = globalThis.GFRS;
  const I18N = globalThis.GFRS_I18N;
  let draftRegions = [];
  let currentLang = I18N ? I18N.detectDefaultLanguage() : 'en';

  const elLanguage = document.getElementById('language-select');
  const elRegionsBody = document.getElementById('regions-tbody');
  const elPresetChips = document.getElementById('preset-chips');
  const elBetweenDelay = document.getElementById('between-delay');
  const elJitterDelay = document.getElementById('jitter-delay');
  const elRenderWait = document.getElementById('render-wait');
  const elMinOptions = document.getElementById('min-options');
  const elMaxRetries = document.getElementById('max-retries');
  const elKeepHl = document.getElementById('keep-hl');
  const elAutoExpandBooking = document.getElementById('auto-expand-booking');
  const elUseCurrentCurr = document.getElementById('use-current-page-currency');
  const elCacheStats = document.getElementById('cache-stats');
  const elToast = document.getElementById('toast');

  let toastTimer = null;

  function t(key, params) {
    return I18N ? I18N.t(currentLang, key, params) : key;
  }

  function showToast(msg, isError = false) {
    if (toastTimer) clearTimeout(toastTimer);
    elToast.textContent = msg;
    elToast.className = isError ? 'toast show error' : 'toast show success';
    toastTimer = setTimeout(() => {
      elToast.className = 'toast';
    }, 3500);
  }

  function renderLanguageOptions() {
    if (!elLanguage || !I18N) return;
    elLanguage.innerHTML = '';
    for (const opt of I18N.LANGUAGE_OPTIONS) {
      const option = document.createElement('option');
      option.value = opt.code;
      option.textContent = opt.label;
      elLanguage.appendChild(option);
    }
    elLanguage.value = currentLang;
  }

  function renderPresets() {
    elPresetChips.innerHTML = '';
    const presets = I18N ? I18N.getPresetRegions(currentLang) : GFRS.PRESET_REGIONS;
    for (const preset of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.textContent = `${preset.label} (${preset.gl}/${preset.curr})`;
      btn.addEventListener('click', () => {
        const exists = draftRegions.some(
          (r) => r.gl.toUpperCase() === preset.gl && r.curr.toUpperCase() === preset.curr
        );
        if (exists) {
          showToast(
            t('options_toast_preset_exists', {
              label: preset.label,
              gl: preset.gl,
              curr: preset.curr
            }),
            true
          );
          return;
        }
        draftRegions.push({
          id: `${preset.gl.toLowerCase()}_${Date.now().toString(36)}`,
          label: preset.label,
          gl: preset.gl,
          curr: preset.curr,
          customLabel: false,
          enabled: true
        });
        renderRegionsTable();
      });
      elPresetChips.appendChild(btn);
    }
  }

  function renderRegionsTable() {
    elRegionsBody.innerHTML = '';
    draftRegions.forEach((region, index) => {
      const tr = document.createElement('tr');

      const tdEnabled = document.createElement('td');
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = region.enabled !== false;
      chk.addEventListener('change', () => {
        draftRegions[index].enabled = chk.checked;
      });
      tdEnabled.appendChild(chk);

      const tdLabel = document.createElement('td');
      const labelInput = document.createElement('input');
      labelInput.type = 'text';
      labelInput.value = I18N ? I18N.getRegionDisplayLabel(region, currentLang) : region.label;
      labelInput.placeholder = t('options_region_label_placeholder');
      labelInput.addEventListener('input', () => {
        const val = labelInput.value;
        draftRegions[index].label = val;
        draftRegions[index].customLabel = I18N
          ? !I18N.isKnownPresetLabel(draftRegions[index].gl, val)
          : true;
      });
      tdLabel.appendChild(labelInput);

      const tdGl = document.createElement('td');
      const glInput = document.createElement('input');
      glInput.type = 'text';
      glInput.className = 'code-input';
      glInput.maxLength = 4;
      glInput.value = region.gl;
      glInput.placeholder = 'HK';
      glInput.addEventListener('input', () => {
        const nextGl = glInput.value.toUpperCase();
        draftRegions[index].gl = nextGl;
        if (I18N) {
          draftRegions[index].customLabel = !I18N.isKnownPresetLabel(nextGl, draftRegions[index].label);
        }
      });
      tdGl.appendChild(glInput);

      const tdCurr = document.createElement('td');
      const currInput = document.createElement('input');
      currInput.type = 'text';
      currInput.className = 'code-input';
      currInput.maxLength = 4;
      currInput.value = region.curr;
      currInput.placeholder = 'HKD';
      currInput.disabled = elUseCurrentCurr.checked;
      currInput.title = elUseCurrentCurr.checked ? t('options_curr_locked_tip') : '';
      currInput.addEventListener('input', () => {
        draftRegions[index].curr = currInput.value.toUpperCase();
      });
      tdCurr.appendChild(currInput);

      const tdActions = document.createElement('td');
      const actionsWrap = document.createElement('div');
      actionsWrap.className = 'row-actions';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn small';
      upBtn.textContent = '↑';
      upBtn.disabled = index === 0;
      upBtn.addEventListener('click', () => {
        if (index === 0) return;
        const temp = draftRegions[index - 1];
        draftRegions[index - 1] = draftRegions[index];
        draftRegions[index] = temp;
        renderRegionsTable();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn small';
      downBtn.textContent = '↓';
      downBtn.disabled = index === draftRegions.length - 1;
      downBtn.addEventListener('click', () => {
        if (index >= draftRegions.length - 1) return;
        const temp = draftRegions[index + 1];
        draftRegions[index + 1] = draftRegions[index];
        draftRegions[index] = temp;
        renderRegionsTable();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn small danger';
      delBtn.textContent = t('options_delete_btn');
      delBtn.addEventListener('click', () => {
        if (draftRegions.length <= 1) {
          showToast(t('errors_regions_min_one'), true);
          return;
        }
        draftRegions.splice(index, 1);
        renderRegionsTable();
      });

      actionsWrap.appendChild(upBtn);
      actionsWrap.appendChild(downBtn);
      actionsWrap.appendChild(delBtn);
      tdActions.appendChild(actionsWrap);

      tr.appendChild(tdEnabled);
      tr.appendChild(tdLabel);
      tr.appendChild(tdGl);
      tr.appendChild(tdCurr);
      tr.appendChild(tdActions);
      elRegionsBody.appendChild(tr);
    });
  }

  async function refreshCacheStats() {
    const stats = await GFRS.getCacheStats();
    elCacheStats.textContent = t('options_cache_stats', {
      flights: stats.flightCount,
      origins: stats.recentOriginsCount,
      dests: stats.recentDestinationsCount
    });
  }

  function applyLanguageUi(lang) {
    currentLang = (I18N && I18N.normalizeLanguage(lang)) || 'en';
    if (elLanguage) elLanguage.value = currentLang;
    document.title = t('options_page_title');
    if (I18N) I18N.applyI18nToDocument(document, currentLang);
    renderPresets();
    renderRegionsTable();
    refreshCacheStats();
  }

  async function loadIntoForm() {
    const settings = await GFRS.loadSettings();
    currentLang = settings.language || (I18N ? I18N.detectDefaultLanguage() : 'en');
    draftRegions = settings.regions.map((r) => ({ ...r }));
    elBetweenDelay.value = (settings.betweenRegionsDelayMs / 1000).toFixed(1);
    elJitterDelay.value = (settings.jitterMs / 1000).toFixed(1);
    elRenderWait.value = (settings.pageRenderWaitMs / 1000).toFixed(1);
    elMinOptions.value = String(settings.minBookingOptions);
    elMaxRetries.value = String(settings.maxRetriesIfIncomplete);
    elKeepHl.checked = settings.keepHl;
    elAutoExpandBooking.checked = settings.autoExpandBookingOptions !== false;
    elUseCurrentCurr.checked = Boolean(settings.useCurrentPageCurrency);

    renderLanguageOptions();
    applyLanguageUi(currentLang);
  }

  if (elLanguage) {
    elLanguage.addEventListener('change', async () => {
      const nextLang = (I18N && I18N.normalizeLanguage(elLanguage.value)) || currentLang;
      // Preserve existing/configured regions untouched when switching display language
      const latest = await GFRS.loadSettings();
      await GFRS.saveSettings({
        ...latest,
        language: nextLang
      });
      applyLanguageUi(nextLang);
      showToast(t('options_toast_lang_switched'));
    });
  }

  elUseCurrentCurr.addEventListener('change', () => {
    renderRegionsTable();
  });

  document.getElementById('add-region-btn').addEventListener('click', () => {
    draftRegions.push({
      id: `custom_${Date.now().toString(36)}`,
      label: t('options_new_region_label'),
      gl: '',
      curr: '',
      customLabel: true,
      enabled: true
    });
    renderRegionsTable();
  });

  document.getElementById('reset-regions-btn').addEventListener('click', () => {
    draftRegions = GFRS.getDefaultRegions(currentLang).map((r) => ({ ...r }));
    renderRegionsTable();
    showToast(t('options_toast_reset_done'));
  });

  document.getElementById('clear-recent-btn').addEventListener('click', async () => {
    await GFRS.clearRecentLocations('all');
    await refreshCacheStats();
    showToast(t('options_toast_recent_cleared'));
  });

  document.getElementById('clear-cache-btn').addEventListener('click', async () => {
    await GFRS.clearAllCache();
    await refreshCacheStats();
    showToast(t('options_toast_cache_cleared'));
  });

  document.getElementById('save-btn').addEventListener('click', async () => {
    const check = GFRS.validateRegionDrafts(draftRegions, elUseCurrentCurr.checked, currentLang);
    if (!check.ok) {
      showToast(check.errorCode ? t(check.errorCode) : check.error, true);
      return;
    }

    const saved = await GFRS.saveSettings({
      language: currentLang,
      regions: check.regions,
      betweenRegionsDelayMs: Math.round(Number(elBetweenDelay.value || 4) * 1000),
      jitterMs: Math.round(Number(elJitterDelay.value || 0) * 1000),
      pageRenderWaitMs: Math.round(Number(elRenderWait.value || 3.5) * 1000),
      minBookingOptions: Number(elMinOptions.value || 2),
      maxRetriesIfIncomplete: Number(elMaxRetries.value || 3),
      keepHl: elKeepHl.checked,
      autoExpandBookingOptions: elAutoExpandBooking.checked,
      useCurrentPageCurrency: elUseCurrentCurr.checked
    });

    currentLang = saved.language;
    draftRegions = saved.regions.map((r) => ({ ...r }));
    elBetweenDelay.value = (saved.betweenRegionsDelayMs / 1000).toFixed(1);
    elJitterDelay.value = (saved.jitterMs / 1000).toFixed(1);
    elRenderWait.value = (saved.pageRenderWaitMs / 1000).toFixed(1);
    elMinOptions.value = String(saved.minBookingOptions);
    elMaxRetries.value = String(saved.maxRetriesIfIncomplete);
    elKeepHl.checked = saved.keepHl;
    elAutoExpandBooking.checked = Boolean(saved.autoExpandBookingOptions);
    elUseCurrentCurr.checked = Boolean(saved.useCurrentPageCurrency);
    applyLanguageUi(currentLang);

    showToast(t('options_toast_saved'));
  });

  (async function bootstrap() {
    if (I18N && typeof I18N.loadCatalogsInExtensionContext === 'function') {
      await I18N.loadCatalogsInExtensionContext();
    }
    await loadIntoForm();
  })();
})();
