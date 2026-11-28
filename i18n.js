(function (root) {
  'use strict';

  const SUPPORTED_LANGUAGES = ['zh-CN', 'zh-TW', 'en'];
  const DEFAULT_LANGUAGE = 'en';

  const LANGUAGE_OPTIONS = [
    { code: 'zh-CN', label: '简体中文' },
    { code: 'zh-TW', label: '繁體中文' },
    { code: 'en', label: 'English' }
  ];

  const CHROME_DIR_BY_LANG = {
    'zh-CN': 'zh_CN',
    'zh-TW': 'zh_TW',
    en: 'en'
  };

  // Canonical preset catalog paired by country code (gl) + localized names for Scheme A
  const PRESET_REGIONS = [
    { id: 'hk', gl: 'HK', curr: 'HKD', labels: { 'zh-CN': '🇭🇰 香港', 'zh-TW': '🇭🇰 香港', en: '🇭🇰 HK' } },
    { id: 'jp', gl: 'JP', curr: 'JPY', labels: { 'zh-CN': '🇯🇵 日本', 'zh-TW': '🇯🇵 日本', en: '🇯🇵 JP' } },
    { id: 'ph', gl: 'PH', curr: 'PHP', labels: { 'zh-CN': '🇵🇭 菲律宾', 'zh-TW': '🇵🇭 菲律賓', en: '🇵🇭 PH' } },
    { id: 'us', gl: 'US', curr: 'USD', labels: { 'zh-CN': '🇺🇸 美国', 'zh-TW': '🇺🇸 美國', en: '🇺🇸 US' } },
    { id: 'tw', gl: 'TW', curr: 'TWD', labels: { 'zh-CN': '🇹🇼 中国台湾', 'zh-TW': '🇹🇼 台灣', en: '🇹🇼 TW' } },
    { id: 'cn', gl: 'CN', curr: 'CNY', labels: { 'zh-CN': '🇨🇳 中国大陆', 'zh-TW': '🇨🇳 中國大陸', en: '🇨🇳 CN' } },
    { id: 'sg', gl: 'SG', curr: 'SGD', labels: { 'zh-CN': '🇸🇬 新加坡', 'zh-TW': '🇸🇬 新加坡', en: '🇸🇬 SG' } },
    { id: 'th', gl: 'TH', curr: 'THB', labels: { 'zh-CN': '🇹🇭 泰国', 'zh-TW': '🇹🇭 泰國', en: '🇹🇭 TH' } },
    { id: 'gb', gl: 'GB', curr: 'GBP', labels: { 'zh-CN': '🇬🇧 英国', 'zh-TW': '🇬🇧 英國', en: '🇬🇧 UK' } },
    { id: 'kr', gl: 'KR', curr: 'KRW', labels: { 'zh-CN': '🇰🇷 韩国', 'zh-TW': '🇰🇷 韓國', en: '🇰🇷 KR' } },
    { id: 'au', gl: 'AU', curr: 'AUD', labels: { 'zh-CN': '🇦🇺 澳大利亚', 'zh-TW': '🇦🇺 澳洲', en: '🇦🇺 AU' } },
    { id: 'ca', gl: 'CA', curr: 'CAD', labels: { 'zh-CN': '🇨🇦 加拿大', 'zh-TW': '🇨🇦 加拿大', en: '🇨🇦 CA' } }
  ];

  const DEFAULT_REGION_GLS_BY_LANG = {
    'zh-CN': ['HK', 'JP', 'PH', 'US'],
    'zh-TW': ['TW', 'HK', 'JP', 'PH', 'US'],
    en: ['US', 'GB', 'SG', 'PH']
  };

  let catalogs = {
    'zh-CN': {},
    'zh-TW': {},
    en: {}
  };

  function normalizeLanguage(raw) {
    if (typeof raw !== 'string') return '';
    const norm = raw.trim().replace(/_/g, '-').toLowerCase();
    if (!norm) return '';
    if (/^zh-(?:tw|hk|mo|hant)\b/.test(norm)) return 'zh-TW';
    if (/^zh\b/.test(norm)) return 'zh-CN';
    if (/^en\b/.test(norm)) return 'en';
    return '';
  }

  function detectDefaultLanguage(overrideLang) {
    if (overrideLang !== undefined) {
      return normalizeLanguage(String(overrideLang || '')) || DEFAULT_LANGUAGE;
    }
    const candidates = [];
    try {
      if (typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getUILanguage === 'function') {
        candidates.push(chrome.i18n.getUILanguage());
      }
    } catch (_) {}
    try {
      if (typeof navigator !== 'undefined' && navigator) {
        if (navigator.language) candidates.push(navigator.language);
        if (Array.isArray(navigator.languages)) candidates.push(...navigator.languages);
      }
    } catch (_) {}

    for (const c of candidates) {
      const matched = normalizeLanguage(c);
      if (matched) return matched;
    }
    return DEFAULT_LANGUAGE;
  }

  function toChromeLocaleDir(lang) {
    const clean = normalizeLanguage(lang) || DEFAULT_LANGUAGE;
    return CHROME_DIR_BY_LANG[clean] || 'en';
  }

  function unwrapCatalog(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [key, val] of Object.entries(raw)) {
      if (typeof val === 'string') {
        out[key] = val;
      } else if (val && typeof val === 'object' && typeof val.message === 'string') {
        out[key] = val.message;
      }
    }
    return out;
  }

  function setCatalogs(nextCatalogs) {
    if (!nextCatalogs || typeof nextCatalogs !== 'object') return;
    for (const lang of SUPPORTED_LANGUAGES) {
      const candidate = nextCatalogs[lang] || nextCatalogs[toChromeLocaleDir(lang)];
      if (candidate && typeof candidate === 'object') {
        catalogs[lang] = unwrapCatalog(candidate);
      }
    }
  }

  function getCatalogs() {
    return catalogs;
  }

  function hasCatalogsLoaded() {
    return SUPPORTED_LANGUAGES.every((lang) => Object.keys(catalogs[lang] || {}).length > 0);
  }

  async function loadCatalogsInExtensionContext() {
    if (typeof fetch !== 'function' || typeof chrome === 'undefined' || !chrome.runtime || typeof chrome.runtime.getURL !== 'function') {
      return catalogs;
    }
    if (hasCatalogsLoaded()) return catalogs;
    const loaded = {};
    await Promise.all(
      SUPPORTED_LANGUAGES.map(async (lang) => {
        try {
          const url = chrome.runtime.getURL(`_locales/${toChromeLocaleDir(lang)}/messages.json`);
          const resp = await fetch(url);
          if (resp && resp.ok) {
            loaded[lang] = await resp.json();
          }
        } catch (_) {}
      })
    );
    setCatalogs(loaded);
    return catalogs;
  }

  function t(lang, key, params) {
    const code = normalizeLanguage(lang) || DEFAULT_LANGUAGE;
    const msg =
      (catalogs[code] && catalogs[code][key]) ||
      (catalogs.en && catalogs.en[key]) ||
      (catalogs['zh-CN'] && catalogs['zh-CN'][key]) ||
      String(key || '');
    if (!params || typeof params !== 'object') return msg;
    return String(msg).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) =>
      params[name] !== undefined && params[name] !== null ? String(params[name]) : match
    );
  }

  function applyI18nToDocument(doc, lang) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return;
    const activeLang = normalizeLanguage(lang) || DEFAULT_LANGUAGE;
    if (doc.documentElement) {
      doc.documentElement.lang = activeLang;
    }
    for (const el of Array.from(doc.querySelectorAll('[data-i18n]'))) {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(activeLang, key);
    }
    for (const el of Array.from(doc.querySelectorAll('[data-i18n-title]'))) {
      const key = el.getAttribute('data-i18n-title');
      if (key) el.setAttribute('title', t(activeLang, key));
    }
    for (const el of Array.from(doc.querySelectorAll('[data-i18n-placeholder]'))) {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) el.setAttribute('placeholder', t(activeLang, key));
    }
  }

  function findPresetByGl(gl) {
    const upper = String(gl || '').trim().toUpperCase();
    if (!upper) return null;
    return PRESET_REGIONS.find((p) => p.gl === upper) || null;
  }

  function normalizeLabelText(raw) {
    return typeof raw === 'string' ? raw.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '';
  }

  function isKnownPresetLabel(gl, label) {
    const preset = findPresetByGl(gl);
    if (!preset) return false;
    const clean = normalizeLabelText(label);
    if (!clean) return true;
    return Object.values(preset.labels).some((v) => v === clean);
  }

  function getPresetRegions(lang) {
    const activeLang = normalizeLanguage(lang) || DEFAULT_LANGUAGE;
    return PRESET_REGIONS.map((p) => ({
      id: p.id,
      label: p.labels[activeLang] || p.labels.en,
      gl: p.gl,
      curr: p.curr
    }));
  }

  function getDefaultRegionsForLanguage(lang) {
    const activeLang = normalizeLanguage(lang) || DEFAULT_LANGUAGE;
    const glList = DEFAULT_REGION_GLS_BY_LANG[activeLang] || DEFAULT_REGION_GLS_BY_LANG.en;
    return glList
      .map((gl) => findPresetByGl(gl))
      .filter(Boolean)
      .map((p) => ({
        id: p.id,
        label: p.labels[activeLang] || p.labels.en,
        gl: p.gl,
        curr: p.curr,
        customLabel: false,
        enabled: true
      }));
  }

  /**
   * Scheme A display resolver:
   * - Custom user labels (or regions whose `gl` does not match the label's preset) stay verbatim.
   * - Unmodified preset regions dynamically display in the active UI language.
   */
  function getRegionDisplayLabel(region, lang) {
    if (!region || typeof region !== 'object') return '';
    const activeLang = normalizeLanguage(lang) || DEFAULT_LANGUAGE;
    const preset = findPresetByGl(region.gl);
    const cleanLabel = normalizeLabelText(region.label || '');

    if (region.customLabel === true) {
      return cleanLabel || (preset ? preset.labels[activeLang] || preset.labels.en : `${region.gl || ''}`);
    }

    if (preset && (!cleanLabel || isKnownPresetLabel(region.gl, cleanLabel))) {
      return preset.labels[activeLang] || preset.labels.en;
    }

    return cleanLabel || (region.gl && region.curr ? `${region.gl} (${region.curr})` : region.gl || '');
  }

  const api = {
    SUPPORTED_LANGUAGES,
    DEFAULT_LANGUAGE,
    LANGUAGE_OPTIONS,
    PRESET_REGIONS,
    DEFAULT_REGION_GLS_BY_LANG,
    normalizeLanguage,
    detectDefaultLanguage,
    toChromeLocaleDir,
    setCatalogs,
    getCatalogs,
    hasCatalogsLoaded,
    loadCatalogsInExtensionContext,
    t,
    applyI18nToDocument,
    findPresetByGl,
    isKnownPresetLabel,
    getPresetRegions,
    getDefaultRegionsForLanguage,
    getRegionDisplayLabel
  };

  root.GFRS_I18N = api;
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
