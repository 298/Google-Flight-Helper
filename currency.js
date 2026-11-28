(function (root) {
  'use strict';

  function getGfrs() {
    if (root.GFRS) return root.GFRS;
    if (typeof require === 'function') return require('./shared.js');
    throw new Error('GFRS shared module not loaded');
  }

  function findFooterCurrencyButton(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    const direct = doc.querySelector('button[jsname="z2Jm1b"]');
    if (direct) return direct;
    if (typeof doc.querySelectorAll !== 'function') return null;
    const buttons = Array.from(doc.querySelectorAll('button[aria-label]'));
    return (
      buttons.find((btn) => /(?:币种|幣別|貨幣|Currency)/i.test(btn.getAttribute('aria-label') || '')) ||
      null
    );
  }

  function getDisplayedPageCurrency(doc) {
    const gfrs = getGfrs();
    const btn = findFooterCurrencyButton(doc);
    if (!btn) return '';

    const codeSpan = btn.querySelector ? btn.querySelector('span[jsname="nxRoyb"]') : null;
    if (codeSpan) {
      const code = gfrs.normalizeSpace(codeSpan.textContent || '').toUpperCase();
      if (/^[A-Z]{3}$/.test(code)) return code;
    }

    const aria = btn.getAttribute ? gfrs.normalizeSpace(btn.getAttribute('aria-label') || '') : '';
    const ariaMatch = aria.match(/\b([A-Z]{3})\b/);
    if (ariaMatch) return ariaMatch[1].toUpperCase();

    const rawText = gfrs.normalizeSpace(btn.textContent || '');
    const textMatch = rawText.match(/\b([A-Z]{3})\b/);
    return textMatch ? textMatch[1].toUpperCase() : '';
  }

  function sleepMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.getAttribute && el.getAttribute('aria-hidden') === 'true') return false;
    if (typeof getComputedStyle === 'function' && typeof el.getBoundingClientRect === 'function') {
      try {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      } catch (_) {
        // Fallback for mock DOM
      }
    }
    return true;
  }

  function triggerWizClick(el, opts = {}) {
    if (!el) return;
    if (typeof el.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
      const view = typeof window !== 'undefined' ? window : undefined;
      let coords = {};
      if (typeof el.getBoundingClientRect === 'function') {
        try {
          const rect = el.getBoundingClientRect();
          if (rect && rect.width > 0 && rect.height > 0) {
            const clientX = Math.round(rect.left + rect.width / 2);
            const clientY = Math.round(rect.top + rect.height / 2);
            coords = {
              clientX,
              clientY,
              screenX: clientX,
              screenY: clientY
            };
          }
        } catch (_) {}
      }
      const baseOpts = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view,
        button: 0,
        ...coords
      };
      if (typeof PointerEvent === 'function') {
        el.dispatchEvent(
          new PointerEvent('pointerdown', {
            ...baseOpts,
            pointerId: 1,
            isPrimary: true,
            pointerType: 'mouse',
            buttons: 1
          })
        );
      }
      el.dispatchEvent(new MouseEvent('mousedown', { ...baseOpts, buttons: 1, detail: 1 }));
      if (typeof PointerEvent === 'function') {
        el.dispatchEvent(
          new PointerEvent('pointerup', {
            ...baseOpts,
            pointerId: 1,
            isPrimary: true,
            pointerType: 'mouse',
            buttons: 0
          })
        );
      }
      el.dispatchEvent(new MouseEvent('mouseup', { ...baseOpts, buttons: 0, detail: 1 }));
      if (opts.syntheticClickEvent || typeof el.click !== 'function') {
        if (typeof PointerEvent === 'function') {
          el.dispatchEvent(
            new PointerEvent('click', {
              ...baseOpts,
              pointerId: 1,
              isPrimary: true,
              pointerType: 'mouse',
              buttons: 0,
              detail: 1
            })
          );
        } else {
          el.dispatchEvent(new MouseEvent('click', { ...baseOpts, buttons: 0, detail: 1 }));
        }
      } else {
        el.click();
      }
      return;
    }
    if (typeof el.click === 'function') {
      el.click();
    }
  }

  function triggerRadioSelect(optionLabel) {
    const radio = optionLabel.querySelector ? optionLabel.querySelector('input[type="radio"]') : null;
    const target = radio || optionLabel;

    if (typeof target.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
      const view = typeof window !== 'undefined' ? window : undefined;
      const baseOpts = { bubbles: true, cancelable: true, view };
      if (typeof PointerEvent === 'function') {
        target.dispatchEvent(new PointerEvent('pointerdown', { ...baseOpts, pointerId: 1, isPrimary: true }));
      }
      target.dispatchEvent(new MouseEvent('mousedown', { ...baseOpts, buttons: 1 }));
      if (typeof PointerEvent === 'function') {
        target.dispatchEvent(new PointerEvent('pointerup', { ...baseOpts, pointerId: 1, isPrimary: true }));
      }
      target.dispatchEvent(new MouseEvent('mouseup', { ...baseOpts, buttons: 0 }));
    }

    if (typeof target.click === 'function') {
      target.click();
    } else if (typeof target.dispatchEvent === 'function' && typeof MouseEvent === 'function') {
      const view = typeof window !== 'undefined' ? window : undefined;
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view, detail: 1 }));
    }

    if (radio && !radio.checked) {
      radio.checked = true;
      if (typeof radio.dispatchEvent === 'function' && typeof Event === 'function') {
        radio.dispatchEvent(new Event('input', { bubbles: true }));
        radio.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }

  function findCurrencyDialog(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const dialogs = Array.from(doc.querySelectorAll('[role="dialog"]'));
    return (
      dialogs.find(
        (d) =>
          isElementVisible(d) &&
          d.querySelector &&
          (d.querySelector('[jsname="okiH4b"]') || d.querySelector('[role="radiogroup"]'))
      ) || null
    );
  }

  function findCurrencyOptionLabel(dialog, code) {
    const gfrs = getGfrs();
    const preferredGroup = dialog.querySelector ? dialog.querySelector('[jsname="okiH4b"]') : null;
    const scopes = preferredGroup ? [preferredGroup, dialog] : [dialog];

    for (const scope of scopes) {
      const labels = Array.from(scope.querySelectorAll('label'));
      for (const label of labels) {
        const codeEl = label.querySelector ? label.querySelector('span.OVbLEf') : null;
        if (codeEl && gfrs.normalizeSpace(codeEl.textContent || '').toUpperCase() === code) {
          return label;
        }
        const spans = label.querySelectorAll ? Array.from(label.querySelectorAll('span')) : [];
        if (spans.some((s) => gfrs.normalizeSpace(s.textContent || '').toUpperCase() === code)) {
          return label;
        }
      }
    }
    return null;
  }

  function findDialogConfirmButton(dialog) {
    const gfrs = getGfrs();
    const buttons = Array.from(dialog.querySelectorAll('button'));
    if (buttons.length === 0) return null;

    const byJslog = buttons.find((b) =>
      String((b.getAttribute && b.getAttribute('jslog')) || '').startsWith('24124;')
    );
    if (byJslog) return byJslog;

    const byText = buttons.find((b) =>
      /^(确定|确认|確定|確認|OK|Done|Apply)$/i.test(gfrs.normalizeSpace(b.textContent || ''))
    );
    if (byText) return byText;

    const tHuhgf = buttons.filter(
      (b) => b.getAttribute && b.getAttribute('jsname') === 'tHuhgf'
    );
    return tHuhgf.length > 0 ? tHuhgf[tHuhgf.length - 1] : null;
  }

  async function syncCurrencyViaDialog(doc, targetCurr, opts = {}) {
    const gfrs = getGfrs();
    const code = String(targetCurr || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) {
      return { ok: false, changed: false, reason: 'invalid_code' };
    }

    const current = getDisplayedPageCurrency(doc);
    if (current === code) {
      return { ok: true, changed: false, currentCurrency: current };
    }

    const footerBtn = findFooterCurrencyButton(doc);
    if (!footerBtn) {
      return { ok: false, changed: false, reason: 'no_footer_button' };
    }

    triggerWizClick(footerBtn);

    const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) ? Number(opts.timeoutMs) : 2500;
    const pollMs = Number.isFinite(Number(opts.pollMs)) ? Number(opts.pollMs) : 100;
    const confirmDelayMs = Number.isFinite(Number(opts.confirmDelayMs))
      ? Number(opts.confirmDelayMs)
      : 150;

    let dialog = findCurrencyDialog(doc);
    let waited = 0;
    let retriedOpen = false;
    while (!dialog && waited < timeoutMs) {
      await sleepMs(pollMs);
      waited += pollMs;
      if (!retriedOpen && waited >= 400) {
        retriedOpen = true;
        triggerWizClick(footerBtn);
      }
      dialog = findCurrencyDialog(doc);
    }

    if (!dialog) {
      return { ok: false, changed: false, reason: 'dialog_timeout' };
    }

    const optionLabel = findCurrencyOptionLabel(dialog, code);
    if (!optionLabel) {
      const cancelBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
        /^(取消|Cancel)$/i.test(gfrs.normalizeSpace(b.textContent || ''))
      );
      if (cancelBtn) triggerWizClick(cancelBtn);
      return { ok: false, changed: false, reason: 'option_not_found' };
    }

    triggerRadioSelect(optionLabel);

    if (confirmDelayMs > 0) {
      await sleepMs(confirmDelayMs);
    }

    const confirmBtn = findDialogConfirmButton(dialog);
    if (!confirmBtn) {
      return { ok: false, changed: false, reason: 'confirm_not_found' };
    }

    triggerWizClick(confirmBtn);
    return { ok: true, changed: true, from: current, to: code };
  }

  function getEffectiveCurrency(settings, doc, currentRegion, region) {
    if (settings && settings.useCurrentPageCurrency) {
      return getDisplayedPageCurrency(doc) || (currentRegion && currentRegion.curr) || region.curr;
    }
    return region.curr;
  }

  function isRegionActive(settings, currentRegion, region, effectiveCurr) {
    const gfrs = getGfrs();
    if (settings && settings.useCurrentPageCurrency) {
      return region.gl === currentRegion.gl;
    }
    return gfrs.getRegionKey(region.gl, effectiveCurr) === currentRegion.key;
  }

  const api = {
    findFooterCurrencyButton,
    getDisplayedPageCurrency,
    syncCurrencyViaDialog,
    getEffectiveCurrency,
    isRegionActive,
    triggerWizClick
  };

  root.GFRS_CURRENCY = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
