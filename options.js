(function () {
  'use strict';

  const GFRS = globalThis.GFRS;
  let draftRegions = [];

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

  function showToast(msg, isError = false) {
    if (toastTimer) clearTimeout(toastTimer);
    elToast.textContent = msg;
    elToast.className = isError ? 'toast show error' : 'toast show success';
    toastTimer = setTimeout(() => {
      elToast.className = 'toast';
    }, 3500);
  }

  function renderPresets() {
    elPresetChips.innerHTML = '';
    for (const preset of GFRS.PRESET_REGIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.textContent = `${preset.label} (${preset.gl}/${preset.curr})`;
      btn.addEventListener('click', () => {
        const exists = draftRegions.some(
          (r) => r.gl.toUpperCase() === preset.gl && r.curr.toUpperCase() === preset.curr
        );
        if (exists) {
          showToast(`${preset.label} (${preset.gl}/${preset.curr}) 已在列表中`, true);
          return;
        }
        draftRegions.push({
          id: `${preset.gl.toLowerCase()}_${Date.now().toString(36)}`,
          label: preset.label,
          gl: preset.gl,
          curr: preset.curr,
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
      labelInput.value = region.label;
      labelInput.placeholder = '例如 🇭🇰 香港';
      labelInput.addEventListener('input', () => {
        draftRegions[index].label = labelInput.value;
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
        draftRegions[index].gl = glInput.value.toUpperCase();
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
      currInput.title = elUseCurrentCurr.checked
        ? '已勾选「按当前页面货币查询」，暂不可编辑（原货币代码已保留）'
        : '';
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
      delBtn.textContent = '删除';
      delBtn.addEventListener('click', () => {
        if (draftRegions.length <= 1) {
          showToast('至少需要保留 1 个国家/货币组合', true);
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
    elCacheStats.textContent =
      `已缓存 ${stats.flightCount} 趟航班 · 最近出发地 ${stats.recentOriginsCount} 个 / 目的地 ${stats.recentDestinationsCount} 个`;
  }

  async function loadIntoForm() {
    const settings = await GFRS.loadSettings();
    draftRegions = settings.regions.map((r) => ({ ...r }));
    elBetweenDelay.value = (settings.betweenRegionsDelayMs / 1000).toFixed(1);
    elJitterDelay.value = (settings.jitterMs / 1000).toFixed(1);
    elRenderWait.value = (settings.pageRenderWaitMs / 1000).toFixed(1);
    elMinOptions.value = String(settings.minBookingOptions);
    elMaxRetries.value = String(settings.maxRetriesIfIncomplete);
    elKeepHl.checked = settings.keepHl;
    elAutoExpandBooking.checked = settings.autoExpandBookingOptions !== false;
    elUseCurrentCurr.checked = Boolean(settings.useCurrentPageCurrency);

    renderRegionsTable();
    await refreshCacheStats();
  }

  elUseCurrentCurr.addEventListener('change', () => {
    renderRegionsTable();
  });

  document.getElementById('add-region-btn').addEventListener('click', () => {
    draftRegions.push({
      id: `custom_${Date.now().toString(36)}`,
      label: '🌍 新地区',
      gl: '',
      curr: '',
      enabled: true
    });
    renderRegionsTable();
  });

  document.getElementById('reset-regions-btn').addEventListener('click', () => {
    draftRegions = GFRS.DEFAULT_SETTINGS.regions.map((r) => ({ ...r }));
    renderRegionsTable();
    showToast('已恢复默认 4 地区组合，请点击右上角「保存设置」生效');
  });

  document.getElementById('clear-recent-btn').addEventListener('click', async () => {
    await GFRS.clearRecentLocations('all');
    await refreshCacheStats();
    showToast('已清空最近出发地与目的地记录');
  });

  document.getElementById('clear-cache-btn').addEventListener('click', async () => {
    await GFRS.clearAllCache();
    await refreshCacheStats();
    showToast('已清空全部历史价格缓存');
  });

  document.getElementById('save-btn').addEventListener('click', async () => {
    const check = GFRS.validateRegionDrafts(draftRegions, elUseCurrentCurr.checked);
    if (!check.ok) {
      showToast(check.error, true);
      return;
    }

    const saved = await GFRS.saveSettings({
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

    draftRegions = saved.regions.map((r) => ({ ...r }));
    elBetweenDelay.value = (saved.betweenRegionsDelayMs / 1000).toFixed(1);
    elJitterDelay.value = (saved.jitterMs / 1000).toFixed(1);
    elRenderWait.value = (saved.pageRenderWaitMs / 1000).toFixed(1);
    elMinOptions.value = String(saved.minBookingOptions);
    elMaxRetries.value = String(saved.maxRetriesIfIncomplete);
    elKeepHl.checked = saved.keepHl;
    elAutoExpandBooking.checked = Boolean(saved.autoExpandBookingOptions);
    elUseCurrentCurr.checked = Boolean(saved.useCurrentPageCurrency);
    renderRegionsTable();

    showToast('设置已保存，已打开的 Google Flights 页面会立即同步生效');
  });

  renderPresets();
  loadIntoForm();
})();
