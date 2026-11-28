'use strict';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const rootDir = path.resolve(__dirname, '..');
const I18N = require(path.join(rootDir, 'i18n.js'));
I18N.setCatalogs({
  en: JSON.parse(fs.readFileSync(path.join(rootDir, '_locales/en/messages.json'), 'utf8')),
  'zh-CN': JSON.parse(fs.readFileSync(path.join(rootDir, '_locales/zh_CN/messages.json'), 'utf8')),
  'zh-TW': JSON.parse(fs.readFileSync(path.join(rootDir, '_locales/zh_TW/messages.json'), 'utf8'))
});
const GFRS = require(path.join(rootDir, 'shared.js'));
const TFS = require(path.join(rootDir, 'tfs.js'));
const CURR = require(path.join(rootDir, 'currency.js'));
const BOOKING_PAGE = require(path.join(rootDir, 'pages/booking.js'));
const SEARCH_PAGE = require(path.join(rootDir, 'pages/search.js'));
const BACKGROUND = require(path.join(rootDir, 'background.js'));

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// ---------------------------------------------------------------------------
// Minimal offline CSS-selector-aware mock DOM for parser unit tests
// ---------------------------------------------------------------------------
class MockElement {
  constructor(tag, attrs = {}, text = '', children = []) {
    this.tagName = tag.toUpperCase();
    this.attrs = { ...attrs };
    this._ownText = text;
    this.children = [];
    this.parentElement = null;
    this._onClick = null;
    this.style = {};
    for (const child of children) {
      this.appendChild(child);
    }
  }

  setAttribute(name, val) {
    this.attrs[name] = String(val);
  }

  removeAttribute(name) {
    delete this.attrs[name];
  }

  click() {
    if (typeof this._onClick === 'function') {
      this._onClick(this);
    }
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }

  get textContent() {
    if (this.children.length === 0) return this._ownText;
    return this._ownText + this.children.map((c) => c.textContent).join('');
  }

  closest(selector) {
    let curr = this;
    while (curr) {
      if (curr.matchesSingleSelector && curr.matchesSingleSelector(selector)) {
        return curr;
      }
      curr = curr.parentElement;
    }
    return null;
  }

  matchesSingleSelector(sel) {
    let rem = sel.trim();
    if (!rem) return false;

    const tagMatch = rem.match(/^[a-zA-Z0-9]+/);
    if (tagMatch) {
      if (this.tagName !== tagMatch[0].toUpperCase()) return false;
      rem = rem.slice(tagMatch[0].length);
    }

    while (rem.length > 0) {
      if (rem.startsWith(':not(')) {
        const endIdx = rem.indexOf(')');
        const inner = rem.slice(5, endIdx);
        if (this.matchesSingleSelector(inner)) return false;
        rem = rem.slice(endIdx + 1);
      } else if (rem.startsWith('#')) {
        const m = rem.match(/^#([a-zA-Z0-9_-]+)/);
        if (!m || this.getAttribute('id') !== m[1]) return false;
        rem = rem.slice(m[0].length);
      } else if (rem.startsWith('.')) {
        const m = rem.match(/^\.([a-zA-Z0-9_-]+)/);
        const cls = m[1];
        const classList = (this.attrs.class || '').split(/\s+/).filter(Boolean);
        if (!classList.includes(cls)) return false;
        rem = rem.slice(m[0].length);
      } else if (rem.startsWith('[')) {
        const endIdx = rem.indexOf(']');
        const expr = rem.slice(1, endIdx);
        const prefixIdx = expr.indexOf('^=');
        const eqIdx = expr.indexOf('=');
        if (prefixIdx !== -1) {
          const key = expr.slice(0, prefixIdx);
          let val = expr.slice(prefixIdx + 2).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          const actual = this.getAttribute(key);
          if (typeof actual !== 'string' || !actual.startsWith(val)) return false;
        } else if (eqIdx === -1) {
          if (!Object.prototype.hasOwnProperty.call(this.attrs, expr)) return false;
        } else {
          const key = expr.slice(0, eqIdx);
          let val = expr.slice(eqIdx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (this.getAttribute(key) !== val) return false;
        }
        rem = rem.slice(endIdx + 1);
      } else {
        throw new Error(`Unsupported mock selector token: ${rem}`);
      }
    }
    return true;
  }

  querySelectorAll(selector) {
    const chain = selector.trim().split(/\s+/);
    const results = [];

    function walk(node, depthIdx) {
      for (const child of node.children) {
        if (child.matchesSingleSelector(chain[depthIdx])) {
          if (depthIdx === chain.length - 1) {
            results.push(child);
          } else {
            walk(child, depthIdx + 1);
          }
        }
        walk(child, depthIdx);
      }
    }

    walk(this, 0);
    return Array.from(new Set(results));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function el(tag, attrs = {}, childrenOrText = []) {
  if (typeof childrenOrText === 'string') {
    return new MockElement(tag, attrs, childrenOrText, []);
  }
  return new MockElement(tag, attrs, '', childrenOrText);
}

function buildBookingRow({ provider, primaryText, primaryAria, secondaryText = '', secondaryAria = '', optionIndex = 0, isHighlight = false }) {
  const spanAttrs = {
    'data-gs': 'token123',
    'aria-label': primaryAria,
    role: 'text'
  };
  if (isHighlight) spanAttrs.class = 'oPtD1';

  const priceInnerChildren = [
    el('div', { class: 'ScwYP' }, [el('span', spanAttrs, primaryText)])
  ];

  if (secondaryText) {
    priceInnerChildren.push(
      el('div', { class: 'CQYfx', role: 'text', 'aria-label': secondaryAria }, [
        el('span', { 'data-gs': '' }, secondaryText)
      ])
    );
  }

  const priceBlock = el('div', { class: 'IX8ct YMlIz Y4RJJ' }, [
    el('div', secondaryText ? { class: 'BWTl3e' } : {}, priceInnerChildren)
  ]);

  return el('div', { class: 'gN1nAc' }, [
    el('div', { class: 'L53Hhb', jsname: 'Rt5rob' }, [
      el('div', { class: 'GQfMl' }, [
        el('div', { class: 'zwo4Rd' }, [
          el('div', { class: 'AovMJd' }, [
            el('div', { class: 'bRSasd' }, [
              el('div', { class: 'ogfYpf AdWm1c' }, `通过${provider}预订`)
            ])
          ]),
          priceBlock
        ]),
        el('div', { class: 'xsgp7e' }, [
          el('div', { jsname: 'IsMZed' }, [
            el('div', { 'data-option-index': String(optionIndex) }, [
              el('button', { 'aria-label': `继续通过${provider}预订（${primaryAria}）` }, [
                el('span', { class: 'VfPpkd-vQzf8d' }, '继续')
              ])
            ])
          ])
        ])
      ])
    ])
  ]);
}

function buildBookingDoc({ summaryText, summaryAria, rows, collapsedLabel = '' }) {
  const root = el('div', { class: 'page' });

  if (summaryText) {
    root.appendChild(
      el('div', { class: 'Y4xNqf', jsname: 'KL1fbe' }, [
        el('div', { class: 'uWW0Sb OPnXle', role: 'text' }, [
          el('div', { class: 'QORQHb' }, [
            el('span', { 'aria-label': summaryAria }, summaryText)
          ]),
          el('div', { class: 'eoY5cb fIScqf Vlv9ae' }, '最低总价')
        ])
      ])
    );
  }

  const ddlChildren = [
    el('div', { class: 'q0q6Ub RbR6Df', ...(collapsedLabel ? { 'data-expandarialabel': collapsedLabel } : {}) }, [
      el('div', { jsslot: '' }, [
        el('div', { class: 'AnvSgb' }, rows)
      ])
    ])
  ];

  if (collapsedLabel) {
    ddlChildren.push(
      el('div', { class: 'AZtKSc', jsname: 'nKnuw' }, [
        el('button', { jsname: 'LgbsSe', 'aria-label': collapsedLabel, 'aria-expanded': 'false' })
      ])
    );
  }

  root.appendChild(
    el('div', { jsname: 'tLYobd' }, [
      el('div', { class: 'RvrZge', jsname: 'DDLpqe' }, ddlChildren)
    ])
  );

  return root;
}

// ---------------------------------------------------------------------------
// 1. Manifest & Asset Integrity Tests
// ---------------------------------------------------------------------------
test('manifest.json is valid MV3 and references existing files/icons', () => {
  const manifestRaw = fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.deepEqual(manifest.host_permissions, ['https://www.google.com/travel/flights/*']);
  assert.equal(manifest.background.service_worker, 'background.js');
  assert.equal(manifest.options_page, 'options.html');

  const filesToCheck = [
    manifest.background.service_worker,
    manifest.options_page,
    ...manifest.content_scripts.flatMap((cs) => cs.js),
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)
  ];

  for (const rel of filesToCheck) {
    const full = path.join(rootDir, rel);
    assert.equal(fs.existsSync(full), true, `Missing referenced file: ${rel}`);
    const stat = fs.statSync(full);
    assert.ok(stat.size > 0, `Empty referenced file: ${rel}`);
  }
});

// ---------------------------------------------------------------------------
// 2. shared.js Unit Tests
// ---------------------------------------------------------------------------
test('buildRegionUrl replaces gl and curr while preserving tfs/tfu/hl', () => {
  const sampleUrl =
    'https://www.google.com/travel/flights/booking?tfs=CBwQAhpJ&tfu=CmhDalJJ&hl=zh-CN&authuser=0&gsas=1&gl=JP&curr=JPY';
  const hkUrl = GFRS.buildRegionUrl(sampleUrl, 'hk', 'hkd', true);
  const parsed = new URL(hkUrl);
  assert.equal(parsed.searchParams.get('gl'), 'HK');
  assert.equal(parsed.searchParams.get('curr'), 'HKD');
  assert.equal(parsed.searchParams.get('hl'), 'zh-CN');
  assert.equal(parsed.searchParams.get('tfs'), 'CBwQAhpJ');
  assert.equal(parsed.searchParams.get('tfu'), 'CmhDalJJ');

  const noHlUrl = GFRS.buildRegionUrl(sampleUrl, 'PH', 'PHP', false);
  assert.equal(new URL(noHlUrl).searchParams.get('hl'), null);
});

test('getFlightKey produces identical key across gl/curr and varying tfu', () => {
  const jp = 'https://www.google.com/travel/flights/booking?tfs=SAME_TFS_TOKEN&tfu=AAA&gl=JP&curr=JPY';
  const ph = 'https://www.google.com/travel/flights/booking?tfs=SAME_TFS_TOKEN&tfu=BBB&gl=PH&curr=PHP';
  const k1 = GFRS.getFlightKey(jp);
  const k2 = GFRS.getFlightKey(ph);
  assert.ok(k1 && k1.startsWith('f_'));
  assert.equal(k1, k2);
  assert.equal(GFRS.getFlightKey('https://www.google.com/travel/flights'), null);
});

test('isBookingPageUrl matches only concrete flight booking pages', () => {
  assert.equal(
    GFRS.isBookingPageUrl(
      'https://www.google.com/travel/flights/booking?tfs=CBwQAhpJ&tfu=CmhDalJJ&gl=JP&curr=JPY'
    ),
    true
  );
  assert.equal(GFRS.isBookingPageUrl('https://www.google.com/travel/flights'), false);
  assert.equal(
    GFRS.isBookingPageUrl('https://www.google.com/travel/flights/search?tfs=CBwQAhpJ'),
    false
  );
});

test('isSearchPageUrl matches search pages accurately', () => {
  assert.equal(
    GFRS.isSearchPageUrl(
      'https://www.google.com/travel/flights/search?tfs=CBwQAhooEgoyMDI3LTA1LTAx&gl=PH&curr=PHP'
    ),
    true
  );
  assert.equal(GFRS.isSearchPageUrl('https://www.google.com/travel/flights'), false);
  assert.equal(
    GFRS.isSearchPageUrl('https://www.google.com/travel/flights/booking?tfs=CBwQAhpJ'),
    false
  );
});

test('parsePriceNumber handles aria-label and NBSP currencies cleanly', () => {
  assert.equal(GFRS.parsePriceNumber('13611 日元', 'JP¥13,611'), 13611);
  assert.equal(GFRS.parsePriceNumber('5138 菲律宾比索', 'PHP\u00a05,138'), 5138);
  assert.equal(GFRS.parsePriceNumber('', 'HK$1,234.50'), 1234.5);
  assert.equal(GFRS.parsePriceNumber('', '暂无报价'), null);
});

test('mergePriceRecord enforces completeness priority and tracks visit counts', () => {
  // Incomplete initial record
  const r1 = GFRS.mergePriceRecord(null, {
    amount: 14000,
    primaryText: 'JP¥14,000',
    optionCount: 1,
    isComplete: false,
    checkedAt: 1000
  });
  assert.equal(r1.isComplete, false);
  assert.equal(r1.visitCount, 1);

  // Complete record beats incomplete even if price is higher
  const r2 = GFRS.mergePriceRecord(r1, {
    amount: 14500,
    primaryText: 'JP¥14,500',
    optionCount: 4,
    isComplete: true,
    checkedAt: 2000
  });
  assert.equal(r2.isComplete, true);
  assert.equal(r2.amount, 14500);
  assert.equal(r2.visitCount, 2);

  // Incomplete lower-looking glitch NEVER overwrites existing complete record
  const r3 = GFRS.mergePriceRecord(r2, {
    amount: 9999,
    primaryText: 'JP¥9,999',
    optionCount: 1,
    isComplete: false,
    checkedAt: 3000
  });
  assert.equal(r3.isComplete, true);
  assert.equal(r3.amount, 14500);
  assert.equal(r3.primaryText, 'JP¥14,500');
  assert.equal(r3.lastAmount, 9999);
  assert.equal(r3.visitCount, 3);

  // Complete lower price beats complete higher price
  const r4 = GFRS.mergePriceRecord(r3, {
    amount: 12000,
    primaryText: 'JP¥12,000',
    secondaryText: 'THB 2,600',
    optionCount: 10,
    isComplete: true,
    checkedAt: 4000
  });
  assert.equal(r4.amount, 12000);
  assert.equal(r4.secondaryText, 'THB 2,600');
  assert.equal(r4.previousAmount, 14500);
  assert.equal(r4.visitCount, 4);

  // Newer complete HIGHER price replaces stale cached lower price (old low price expired)
  const r5 = GFRS.mergePriceRecord(r4, {
    amount: 13132,
    primaryText: 'JP¥13,132',
    secondaryText: '',
    optionCount: 8,
    isComplete: true,
    checkedAt: 5000
  });
  assert.equal(r5.amount, 13132);
  assert.equal(r5.primaryText, 'JP¥13,132');
  assert.equal(r5.secondaryText, '');
  assert.equal(r5.previousAmount, 12000);
  assert.equal(r5.previousPrimaryText, 'JP¥12,000');
  assert.equal(r5.maxOptionCount, 8);
  assert.equal(r5.visitCount, 5);

  // Newer complete LOWER price also replaces cleanly
  const r6 = GFRS.mergePriceRecord(r5, {
    amount: 12800,
    primaryText: 'JP¥12,800',
    optionCount: 7,
    isComplete: true,
    checkedAt: 6000
  });
  assert.equal(r6.amount, 12800);
  assert.equal(r6.previousAmount, 13132);
  assert.equal(r6.visitCount, 6);
});

test('sanitizeSettings clamps unsafe delays and preserves valid regions', () => {
  const sanitized = GFRS.sanitizeSettings({
    regions: [
      { id: 'jp', label: '日本', gl: 'jp', curr: 'jpy', enabled: true },
      { id: 'bad', label: '空', gl: '', curr: 'USD', enabled: true }
    ],
    betweenRegionsDelayMs: 200,
    jitterMs: -50,
    pageRenderWaitMs: 999999,
    minBookingOptions: 0,
    maxRetriesIfIncomplete: 99,
    keepHl: false
  });

  assert.equal(sanitized.regions.length, 1);
  assert.equal(sanitized.regions[0].gl, 'JP');
  assert.equal(sanitized.regions[0].curr, 'JPY');
  assert.equal(sanitized.betweenRegionsDelayMs, 1500);
  assert.equal(sanitized.jitterMs, 0);
  assert.equal(sanitized.pageRenderWaitMs, 20000);
  assert.equal(sanitized.minBookingOptions, 1);
  assert.equal(sanitized.maxRetriesIfIncomplete, 5);
  assert.equal(sanitized.keepHl, false);
  assert.equal(sanitized.useCurrentPageCurrency, false);

  const sanitizedTrue = GFRS.sanitizeSettings({ useCurrentPageCurrency: true, autoExpandBookingOptions: false });
  assert.equal(sanitizedTrue.useCurrentPageCurrency, true);
  assert.equal(sanitizedTrue.autoExpandBookingOptions, false);
  assert.equal(sanitizedTrue.regions.length, 4);
});

test('validateRegionDrafts supports custom rows with empty curr when useCurrentPageCurrency is enabled', () => {
  const drafts = [
    { id: 'hk', label: '香港', gl: 'hk', curr: 'HKD', enabled: true },
    { id: 'custom', label: '新加坡', gl: 'sg', curr: '', enabled: true }
  ];
  const strictFail = GFRS.validateRegionDrafts(drafts, false);
  assert.equal(strictFail.ok, false);

  const sameCurrOk = GFRS.validateRegionDrafts(drafts, true);
  assert.equal(sameCurrOk.ok, true);
  assert.equal(sameCurrOk.regions[1].gl, 'SG');
  assert.equal(sameCurrOk.regions[1].curr, 'HKD');
});

// ---------------------------------------------------------------------------
// 3. parser.js Offline Mock-DOM Tests (Verified Real Google Flights Structures)
// ---------------------------------------------------------------------------
test('parser extracts JPY top-right price when >= 2 rows present and preserves airline dual-currency reference', () => {
  const doc = buildBookingDoc({
    summaryText: 'JP¥13,132',
    summaryAria: '13132 日元',
    collapsedLabel: '另外 5 个预订选项',
    rows: [
      buildBookingRow({
        provider: 'Thai Lion Air',
        primaryText: 'JP¥13,611',
        primaryAria: '13611 日元',
        secondaryText: 'THB\u00a02,895',
        secondaryAria: '等同于Thai Lion Air上的 2895 泰铢',
        optionIndex: 0
      }),
      buildBookingRow({
        provider: 'Agoda',
        primaryText: 'JP¥13,228',
        primaryAria: '13228 日元',
        optionIndex: 1,
        isHighlight: true
      }),
      buildBookingRow({
        provider: 'Gotogate',
        primaryText: 'JP¥13,132',
        primaryAria: '13132 日元',
        optionIndex: 2,
        isHighlight: true
      })
    ]
  });

  const res = BOOKING_PAGE.extractBookingPageState(doc, 2);
  assert.ok(res);
  assert.equal(res.isComplete, true);
  assert.equal(res.visibleOptionCount, 3);
  assert.equal(res.optionCount, 8);
  assert.equal(res.amount, 13132);
  assert.equal(res.primaryText, 'JP¥13,132');
  assert.equal(res.provider, 'Gotogate');
  assert.equal(res.secondaryText, '');
  assert.equal(res.altDualCurrencyText, 'Thai Lion Air: JP¥13,611 / THB 2,895');
});

test('parser normalizes NBSP for PHP/THB prices cleanly', () => {
  const doc = buildBookingDoc({
    summaryText: 'PHP\u00a05,138',
    summaryAria: '5138 菲律宾比索',
    collapsedLabel: '另外 4 个预订选项',
    rows: [
      buildBookingRow({
        provider: 'Thai Lion Air',
        primaryText: 'PHP\u00a05,439',
        primaryAria: '5439 菲律宾比索',
        secondaryText: 'THB\u00a02,895',
        secondaryAria: '等同于Thai Lion Air上的 2895 泰铢',
        optionIndex: 0
      }),
      buildBookingRow({
        provider: 'hutchgo.com',
        primaryText: 'PHP\u00a05,138',
        primaryAria: '5138 菲律宾比索',
        optionIndex: 1,
        isHighlight: true
      })
    ]
  });

  const res = BOOKING_PAGE.extractBookingPageState(doc, 2);
  assert.ok(res);
  assert.equal(res.isComplete, true);
  assert.equal(res.amount, 5138);
  assert.equal(res.primaryText, 'PHP 5,138');
  assert.equal(res.provider, 'hutchgo.com');
  assert.equal(res.optionCount, 6);
});

test('parser attaches secondaryText when top-right lowest price matches a dual-currency row', () => {
  const doc = buildBookingDoc({
    summaryText: 'JP¥13,611',
    summaryAria: '13611 日元',
    rows: [
      buildBookingRow({
        provider: 'Thai Lion Air',
        primaryText: 'JP¥13,611',
        primaryAria: '13611 日元',
        secondaryText: 'THB\u00a02,895',
        secondaryAria: '等同于Thai Lion Air上的 2895 泰铢',
        optionIndex: 0,
        isHighlight: true
      }),
      buildBookingRow({
        provider: 'Trip.com',
        primaryText: 'JP¥14,090',
        primaryAria: '14090 日元',
        optionIndex: 1
      })
    ]
  });

  const res = BOOKING_PAGE.extractBookingPageState(doc, 2);
  assert.ok(res);
  assert.equal(res.isComplete, true);
  assert.equal(res.amount, 13611);
  assert.equal(res.primaryText, 'JP¥13,611');
  assert.equal(res.secondaryText, 'THB 2,895');
  assert.equal(res.provider, 'Thai Lion Air');
});

test('parser marks result incomplete when fewer than 2 booking options are present', () => {
  const doc = buildBookingDoc({
    summaryText: 'JP¥13,611',
    summaryAria: '13611 日元',
    rows: [
      buildBookingRow({
        provider: 'Thai Lion Air',
        primaryText: 'JP¥13,611',
        primaryAria: '13611 日元',
        secondaryText: 'THB\u00a02,895',
        secondaryAria: '等同于Thai Lion Air上的 2895 泰铢',
        optionIndex: 0
      })
    ]
  });

  const res = BOOKING_PAGE.extractBookingPageState(doc, 2);
  assert.ok(res);
  assert.equal(res.isComplete, false);
  assert.equal(res.visibleOptionCount, 1);
  assert.equal(res.optionCount, 1);
  assert.equal(res.amount, 13611);
});

// ---------------------------------------------------------------------------
// 4. tfs.js Protobuf & Recent Locations Unit Tests (Offline)
// ---------------------------------------------------------------------------
test('tfs round-trip re-encoding is byte-for-byte identical on user search URL tfs', () => {
  const realTfs =
    'CBwQAhooEgoyMDI3LTA1LTAxKABABkgIUABYF2oHCAESA0RNS3IHCAESA0tCVkABSAFwAYIBCwj___________8BmAEC';
  const rawBytes = TFS.base64UrlToBytes(realTfs);
  const fields = TFS.decodeFields(rawBytes);
  const reEncoded = TFS.bytesToBase64Url(TFS.encodeFields(fields));
  assert.equal(reEncoded, realTfs);

  const parsed = TFS.parseTfsLocations(realTfs);
  assert.ok(parsed);
  assert.equal(parsed.tripType, 2);
  assert.deepEqual(parsed.primaryOrigins, [{ type: 1, code: 'DMK' }]);
  assert.deepEqual(parsed.primaryDestinations, [{ type: 1, code: 'KBV' }]);
});

test('tfs appendLocationToTfs appends IATA origin and city MID destination, blocks duplicates and >5 limit', () => {
  const searchUrl =
    'https://www.google.com/travel/flights/search?tfs=CBwQAhooEgoyMDI3LTA1LTAxKABABkgIUABYF2oHCAESA0RNS3IHCAESA0tCVkABSAFwAYIBCwj___________8BmAEC&tfu=EgIIACIA&hl=zh-CN&gl=PH&curr=PHP';

  const r1 = TFS.buildUrlWithAppendedLocation(searchUrl, 'origin', { type: 1, code: 'BKK' }, 5);
  assert.equal(r1.ok, true);
  const p1 = TFS.parseTfsLocations(r1.tfs);
  assert.deepEqual(p1.primaryOrigins, [
    { type: 1, code: 'DMK' },
    { type: 1, code: 'BKK' }
  ]);
  assert.deepEqual(p1.primaryDestinations, [{ type: 1, code: 'KBV' }]);

  const dup = TFS.buildUrlWithAppendedLocation(r1.url, 'origin', { type: 1, code: 'DMK' }, 5);
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'duplicate');

  const r2 = TFS.buildUrlWithAppendedLocation(r1.url, 'destination', { type: 2, code: '/m/07dfk' }, 5);
  assert.equal(r2.ok, true);
  const p2 = TFS.parseTfsLocations(r2.tfs);
  assert.deepEqual(p2.primaryDestinations, [
    { type: 1, code: 'KBV' },
    { type: 2, code: '/m/07dfk' }
  ]);

  let currentUrl = r1.url;
  for (const code of ['CNX', 'HKT', 'CEI']) {
    const step = TFS.buildUrlWithAppendedLocation(currentUrl, 'origin', { type: 1, code }, 5);
    assert.equal(step.ok, true);
    currentUrl = step.url;
  }
  const overLimit = TFS.buildUrlWithAppendedLocation(currentUrl, 'origin', { type: 1, code: 'USM' }, 5);
  assert.equal(overLimit.ok, false);
  assert.equal(overLimit.reason, 'limit_reached');
});

test('tfs appendLocationToTfs mirrors round-trip leg 1 when tripType === 1', () => {
  const encodeLeg = (date, origins, destinations) =>
    TFS.encodeFields([
      { fieldNumber: 2, wireType: 2, payload: new Uint8Array(Buffer.from(date, 'utf8')), dirty: true },
      ...origins.map((c) => ({
        fieldNumber: 13,
        wireType: 2,
        payload: TFS.encodeFields([
          { fieldNumber: 1, wireType: 0, varintVal: 1n, dirty: true },
          { fieldNumber: 2, wireType: 2, payload: new Uint8Array(Buffer.from(c, 'utf8')), dirty: true }
        ]),
        dirty: true
      })),
      ...destinations.map((c) => ({
        fieldNumber: 14,
        wireType: 2,
        payload: TFS.encodeFields([
          { fieldNumber: 1, wireType: 0, varintVal: 1n, dirty: true },
          { fieldNumber: 2, wireType: 2, payload: new Uint8Array(Buffer.from(c, 'utf8')), dirty: true }
        ]),
        dirty: true
      }))
    ]);

  const rtTfs = TFS.bytesToBase64Url(
    TFS.encodeFields([
      { fieldNumber: 3, wireType: 2, payload: encodeLeg('2027-05-01', ['DMK'], ['KBV']), dirty: true },
      { fieldNumber: 3, wireType: 2, payload: encodeLeg('2027-05-05', ['KBV'], ['DMK']), dirty: true },
      { fieldNumber: 19, wireType: 0, varintVal: 1n, dirty: true }
    ])
  );

  const appendedOrig = TFS.appendLocationToTfs(rtTfs, 'origin', { type: 1, code: 'BKK' }, 5);
  assert.equal(appendedOrig.ok, true);
  const parsed = TFS.parseTfsLocations(appendedOrig.tfs);
  assert.equal(parsed.tripType, 1);
  assert.deepEqual(parsed.legs[0].origins.map((l) => l.code), ['DMK', 'BKK']);
  assert.deepEqual(parsed.legs[1].destinations.map((l) => l.code), ['DMK', 'BKK']);

  const appendedDest = TFS.appendLocationToTfs(appendedOrig.tfs, 'destination', { type: 1, code: 'HKT' }, 5);
  assert.equal(appendedDest.ok, true);
  const parsed2 = TFS.parseTfsLocations(appendedDest.tfs);
  assert.deepEqual(parsed2.legs[0].destinations.map((l) => l.code), ['KBV', 'HKT']);
  assert.deepEqual(parsed2.legs[1].origins.map((l) => l.code), ['KBV', 'HKT']);
});

test('mergeRecentLocations deduplicates, keeps MRU order, preserves labels, and caps at 10', () => {
  const initial = Array.from({ length: 10 }, (_, i) => ({
    type: 1,
    code: `C0${i}`,
    label: i === 2 ? '廊曼' : `C0${i}`
  }));

  const updated = GFRS.mergeRecentLocations(
    initial,
    [
      { type: 1, code: 'C02', label: 'C02' },
      { type: 1, code: 'NEW', label: '曼谷' }
    ],
    10
  );

  assert.equal(updated.length, 10);
  assert.equal(updated[0].code, 'C02');
  assert.equal(updated[0].label, '廊曼');
  assert.equal(updated[1].code, 'NEW');
  assert.equal(updated[1].label, '曼谷');
  assert.equal(updated.some((x) => x.code === 'C09'), false);
});

test('tfs multi-city supports targeting legIndex, respects custom maxPerSide, and reports leg_not_ready', () => {
  // Real 2-leg multi-city tfs observed on live Google Flights (tripType=3)
  const multiTfs =
    'CBwQAhooEgoyMDI3LTA1LTAxKABABkgIUABYF2oHCAESA0RNS3IHCAESA0tCVhoeEgoyMDI3LTA1LTA1agcIARIDS0JWcgcIARIDRE1LQAFIAXABggELCP___________wGYAQM';

  const parsed = TFS.parseTfsLocations(multiTfs);
  assert.ok(parsed);
  assert.equal(parsed.tripType, 3);
  assert.equal(parsed.legs.length, 2);
  assert.deepEqual(parsed.legs[0].origins, [{ type: 1, code: 'DMK' }]);
  assert.deepEqual(parsed.legs[1].origins, [{ type: 1, code: 'KBV' }]);
  assert.deepEqual(parsed.legs[1].destinations, [{ type: 1, code: 'DMK' }]);

  // Append HKT to Leg 2 (legIndex = 1) origin without modifying Leg 1
  const addedLeg2 = TFS.appendLocationToTfs(multiTfs, 'origin', { type: 1, code: 'HKT' }, 5, 1);
  assert.equal(addedLeg2.ok, true);
  const p2 = TFS.parseTfsLocations(addedLeg2.tfs);
  assert.deepEqual(p2.legs[0].origins.map((x) => x.code), ['DMK']);
  assert.deepEqual(p2.legs[1].origins.map((x) => x.code), ['KBV', 'HKT']);
  assert.deepEqual(p2.legs[1].destinations.map((x) => x.code), ['DMK']);

  // Empty newly added Leg 3 not yet in tfs -> leg_not_ready
  const missingLeg = TFS.appendLocationToTfs(addedLeg2.tfs, 'origin', { type: 1, code: 'SIN' }, 5, 2);
  assert.equal(missingLeg.ok, false);
  assert.equal(missingLeg.reason, 'leg_not_ready');

  // Custom maxPerSide = 2
  const capped = TFS.appendLocationToTfs(addedLeg2.tfs, 'origin', { type: 1, code: 'SIN' }, 2, 1);
  assert.equal(capped.ok, false);
  assert.equal(capped.reason, 'limit_reached');

  // collectLocationsFromParsedTfs gathers all legs for tripType === 3 with leg labels
  const collected = GFRS.collectLocationsFromParsedTfs(
    p2,
    [
      { originLabels: ['曼谷'], destinationLabels: ['甲米'] },
      { originLabels: ['甲米', '普吉'], destinationLabels: ['曼谷'] }
    ],
    {}
  );
  assert.deepEqual(
    collected.origins.map((x) => `${x.code}:${x.label}`),
    ['DMK:曼谷', 'KBV:甲米', 'HKT:普吉']
  );
  assert.deepEqual(
    collected.destinations.map((x) => `${x.code}:${x.label}`),
    ['KBV:甲米', 'DMK:曼谷']
  );
});

// ---------------------------------------------------------------------------
// 5. Footer Currency Button & Dialog Sync Tests (Offline)
// ---------------------------------------------------------------------------
const buildCurrencyRow = (name, code, radioName, checked = false) => {
  const inputAttrs = { class: 'VfPpkd-gBXA9-bMcfAe', type: 'radio', name: radioName, jsname: 'YPqjbf' };
  if (checked) inputAttrs.checked = '';
  const radio = el('input', inputAttrs);
  return el(
    'label',
    { class: 'ZxnBY', jsname: 'cFls8d', 'aria-selected': checked ? 'true' : 'false' },
    [
      el('div', { class: 'VfPpkd-dgl2Hf-ppHlrf-sM5MNb' }, [radio]),
      el('span', { class: 'FTtt8c' }, [
        el('span', { class: 'zHmtwd ogfYpf' }, name),
        el('span', { class: 'OVbLEf' }, code)
      ])
    ]
  );
};

async function runAsyncTests() {
  const footerBtn = el('button', { 'aria-label': '币种 JPY', jsname: 'z2Jm1b' }, [
    el('span', { jsname: 'V67aGc', class: 'VfPpkd-vQzf8d' }, [
      el('span', { 'aria-hidden': 'true' }, [
        el('span', { class: 'twocKe', jsname: 'nxRoyb' }, 'JPY')
      ])
    ])
  ]);
  const doc = el('div', { class: 'page' }, [
    // Hidden pre-rendered dialog in DOM (mirrors live Google Flights DOM)
    el('div', { role: 'dialog', 'aria-hidden': 'true', class: 'hidden-dialog' }, [
      el('div', { role: 'radiogroup' }, [buildCurrencyRow('美元', 'USD', 'stale', true)])
    ]),
    footerBtn
  ]);

  assert.equal(CURR.getDisplayedPageCurrency(doc), 'JPY');

  // Aria-label fallback when inner span is absent
  const ariaOnlyDoc = el('div', {}, [
    el('button', { 'aria-label': '币种 PHP', jsname: 'z2Jm1b' }, '')
  ]);
  assert.equal(CURR.getDisplayedPageCurrency(ariaOnlyDoc), 'PHP');

  // Already matching target currency -> no dialog opened
  let opened = false;
  footerBtn._onClick = () => {
    opened = true;
  };
  const noopRes = await CURR.syncCurrencyViaDialog(doc, 'JPY', { timeoutMs: 0, confirmDelayMs: 0 });
  assert.deepEqual(noopRes, { ok: true, changed: false, currentCurrency: 'JPY' });
  assert.equal(opened, false);

  // Mismatched currency -> opens dialog, picks HKD in 所有币种, clicks 确定
  let selectedCode = '';
  let confirmed = false;

  const hkdRow = buildCurrencyRow('港元', 'HKD', 'JTocxb', false);
  hkdRow.querySelector('input[type="radio"]')._onClick = () => {
    selectedCode = 'HKD';
  };
  const jpyRowSuggested = buildCurrencyRow('日元', 'JPY', 'czTaec', true);
  const jpyRowAll = buildCurrencyRow('日元', 'JPY', 'JTocxb', true);

  const cancelBtn = el('button', { jsname: 'tHuhgf', jslog: '226942;track:click' }, [
    el('span', { jsname: 'V67aGc' }, '取消')
  ]);
  const okBtn = el('button', { jsname: 'tHuhgf', jslog: '24124;track:click' }, [
    el('span', { jsname: 'V67aGc' }, '确定')
  ]);
  okBtn._onClick = () => {
    confirmed = true;
  };

  footerBtn._onClick = () => {
    opened = true;
    const dialog = el('div', { role: 'dialog', 'aria-modal': 'true', class: 'cedvUc JdWsKb eXUIm' }, [
      el('div', { role: 'radiogroup', 'aria-label': '建议的币种', jsname: 'bZxQec' }, [jpyRowSuggested]),
      el('div', { role: 'radiogroup', 'aria-label': '所有币种', jsname: 'okiH4b' }, [jpyRowAll, hkdRow]),
      el('div', { class: 'I1vvIb' }, [cancelBtn]),
      el('div', { class: 'I1vvIb' }, [okBtn])
    ]);
    doc.appendChild(dialog);
  };

  const syncRes = await CURR.syncCurrencyViaDialog(doc, 'HKD', {
    timeoutMs: 200,
    pollMs: 20,
    confirmDelayMs: 0
  });
  assert.equal(opened, true);
  assert.equal(selectedCode, 'HKD');
  assert.equal(confirmed, true);
  assert.deepEqual(syncRes, { ok: true, changed: true, from: 'JPY', to: 'HKD' });

  // Test getEffectiveCurrency & isRegionActive in both modes
  const regionHk = { id: 'hk', label: 'HK', gl: 'HK', curr: 'HKD', enabled: true };
  assert.equal(
    CURR.getEffectiveCurrency({ useCurrentPageCurrency: false }, doc, { gl: 'JP', curr: 'JPY', key: 'JP|JPY' }, regionHk),
    'HKD'
  );
  assert.equal(
    CURR.getEffectiveCurrency({ useCurrentPageCurrency: true }, doc, { gl: 'JP', curr: 'JPY', key: 'JP|JPY' }, regionHk),
    'JPY'
  );
  assert.equal(
    CURR.isRegionActive({ useCurrentPageCurrency: true }, { gl: 'HK', curr: 'JPY', key: 'HK|JPY' }, regionHk, 'JPY'),
    true
  );

  passed += 1;
  console.log('PASS: footer currency reader, dialog switcher, and common currency mode helpers');

  // Test shared.saveFlightMeta persists meta-only flight entries even without region gl
  const mem = {};
  globalThis.chrome = {
    runtime: { id: 'test-id', lastError: null },
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          const list = Array.isArray(keys) ? keys : [keys];
          for (const k of list) out[k] = mem[k];
          cb(out);
        },
        set(obj, cb) {
          Object.assign(mem, obj);
          if (cb) cb();
        }
      }
    }
  };
  try {
    await GFRS.saveFlightMeta('flight_meta_only', {
      routeText: 'DMK→KBV',
      stopsText: '直达',
      dateText: '2027-05-01',
      legTimes: [{ date: '2027-05-01', depTime: '06:45', arrTime: '07:55', dayOffset: '' }],
      bookingUrl: 'https://www.google.com/travel/flights/booking?tfs=abc'
    });
    const list = await GFRS.loadAllCachedFlights();
    assert.equal(list.length, 1);
    assert.equal(list[0].flightKey, 'flight_meta_only');
    assert.equal(list[0].meta.stopsText, '直达');
    assert.equal(list[0].meta.legTimes[0].depTime, '06:45');
    passed += 1;
    console.log('PASS: shared saveFlightMeta persists meta-only flight entries for history list');
  } finally {
    delete globalThis.chrome;
  }
}

// ---------------------------------------------------------------------------
// 6. Page Adapters Offline Tests (booking + search multi-city DOM)
// ---------------------------------------------------------------------------
test('page adapters match() routes booking and search pages cleanly', () => {
  const bookingUrl = 'https://www.google.com/travel/flights/booking?tfs=ABC&gl=JP&curr=JPY';
  const searchUrl = 'https://www.google.com/travel/flights/search?tfs=ABC&gl=PH&curr=PHP';
  const homeUrl = 'https://www.google.com/travel/flights';

  assert.equal(BOOKING_PAGE.match(bookingUrl, { flightKey: 'f_1' }), true);
  assert.equal(BOOKING_PAGE.match(searchUrl, { flightKey: 'f_1' }), false);
  assert.equal(BOOKING_PAGE.match(bookingUrl, { flightKey: null }), false);

  assert.equal(SEARCH_PAGE.match(searchUrl, { flightKey: 'f_1' }), true);
  assert.equal(SEARCH_PAGE.match(bookingUrl, { flightKey: 'f_1' }), false);
  assert.equal(SEARCH_PAGE.match(homeUrl, { flightKey: null }), false);
});

test('search adapter extracts per-leg labels and detects active multi-city input target', () => {
  const leg1OrigInput = el('input', { jsname: 'yrriRe', value: '曼谷', role: 'combobox' });
  const leg1DestInput = el('input', { jsname: 'yrriRe', value: '甲米', role: 'combobox' });
  const leg2OrigInput = el('input', { jsname: 'yrriRe', value: '甲米', role: 'combobox' });
  const leg2DestInput = el('input', { jsname: 'yrriRe', value: '曼谷, 普吉', role: 'combobox' });

  const searchDoc = el('div', { class: 'page' }, [
    el('div', { id: 'gfrs-root' }, [el('button', {}, 'widget')]),
    el('div', { jsname: 'NG00W' }, [
      el('div', { jsname: 'snKmsc', id: 'c176' }, [
        el('div', { jsname: 'FDWhSe' }, [leg1OrigInput]),
        el('div', { jsname: 'iOyk4d' }, [leg1DestInput])
      ]),
      el('div', { jsname: 'snKmsc', id: 'c205' }, [
        el('div', { jsname: 'FDWhSe' }, [leg2OrigInput]),
        el('div', { jsname: 'iOyk4d' }, [leg2DestInput])
      ])
    ])
  ]);

  const labels = SEARCH_PAGE.extractSearchLegLabels(searchDoc);
  assert.deepEqual(labels, [
    { originLabels: ['曼谷'], destinationLabels: ['甲米'] },
    { originLabels: ['甲米'], destinationLabels: ['曼谷', '普吉'] }
  ]);

  assert.deepEqual(SEARCH_PAGE.detectLegTargetFromEvent(searchDoc, leg2OrigInput), {
    legIndex: 1,
    kind: 'origin'
  });
  assert.deepEqual(SEARCH_PAGE.detectLegTargetFromEvent(searchDoc, leg1DestInput), {
    legIndex: 0,
    kind: 'destination'
  });
  // Clicks inside our own widget must be ignored
  const widgetBtn = searchDoc.querySelector('#gfrs-root button');
  assert.equal(SEARCH_PAGE.detectLegTargetFromEvent(searchDoc, widgetBtn), null);
});

test('background evaluateScanExtraction enforces strict currency check in 1-currency mode and adapts in same-currency mode', () => {
  const sampleResult = { amount: 13132, primaryText: 'JP¥13,132', isComplete: true };

  // 1-currency-per-country mode: empty displayedCurrency MUST be rejected
  const emptyCurr = BACKGROUND.evaluateScanExtraction(
    { result: sampleResult, displayedCurrency: '' },
    'JPY',
    false
  );
  assert.equal(emptyCurr.accepted, false);
  assert.equal(emptyCurr.result, null);

  // 1-currency-per-country mode: mismatched currency MUST be rejected
  const wrongCurr = BACKGROUND.evaluateScanExtraction(
    { result: sampleResult, displayedCurrency: 'PHP' },
    'JPY',
    false
  );
  assert.equal(wrongCurr.accepted, false);
  assert.equal(wrongCurr.result, null);

  // 1-currency-per-country mode: exact match accepted
  const exactCurr = BACKGROUND.evaluateScanExtraction(
    { result: sampleResult, displayedCurrency: 'JPY' },
    'JPY',
    false
  );
  assert.equal(exactCurr.accepted, true);
  assert.equal(exactCurr.actualCurr, 'JPY');

  // Same-currency mode: saves under actual rendered currency even if expectedCurr differed
  const sameCurrMode = BACKGROUND.evaluateScanExtraction(
    { result: sampleResult, displayedCurrency: 'JPY' },
    'PHP',
    true
  );
  assert.equal(sameCurrMode.accepted, true);
  assert.equal(sameCurrMode.actualCurr, 'JPY');
});

test('tfs extractFlightSummaryFromTfs decodes route, date, and flight number cleanly', () => {
  const bookingTfs =
    'CBwQAhpJEgoyMDI3LTA1LTAxIh8KA0RNSxIKMjAyNy0wNS0wMRoDS0JWKgJTTDIDODAwKABABkgIUABYF2oHCAESA0RNS3IHCAESA0tCVkABSAFwAYIBCwj___________8BmAEC';
  const summary = TFS.extractFlightSummaryFromTfs(bookingTfs);
  assert.ok(summary);
  assert.equal(summary.tripType, 2);
  assert.equal(summary.routeText, 'DMK→KBV');
  assert.equal(summary.dateText, '2027-05-01');
  assert.equal(summary.flightText, 'SL800');
  assert.equal(summary.stopsText, '直达');
  assert.deepEqual(summary.originCodes, ['DMK']);
  assert.deepEqual(summary.destinationCodes, ['KBV']);

  const multiTfs =
    'CBwQAhooEgoyMDI3LTA1LTAxKABABkgIUABYF2oHCAESA0RNS3IHCAESA0tCVhoeEgoyMDI3LTA1LTA1agcIARIDS0JWcgcIARIDRE1LQAFIAXABggELCP___________wGYAQM';
  const multiSummary = TFS.extractFlightSummaryFromTfs(multiTfs);
  assert.ok(multiSummary);
  assert.equal(multiSummary.tripType, 3);
  assert.equal(multiSummary.routeText, 'DMK→KBV · KBV→DMK');
  assert.equal(multiSummary.dateText, '2027-05-01 / 2027-05-05');
});

test('sortBookingRowsInPlace reorders rows across split Google containers using CSS flex+contents+order and cleans up when collapsed', () => {
  const row0 = buildBookingRow({
    provider: 'Thai Lion Air',
    primaryText: 'JP¥13,589',
    primaryAria: '13589 日元',
    optionIndex: 0
  });
  const row1 = buildBookingRow({
    provider: 'Agoda',
    primaryText: 'JP¥13,242',
    primaryAria: '13242 日元',
    optionIndex: 1
  });
  const row2 = buildBookingRow({
    provider: 'kiss&fly',
    primaryText: 'JP¥9,107',
    primaryAria: '9107 日元',
    optionIndex: 2
  });
  const row5 = buildBookingRow({
    provider: 'Gotogate',
    primaryText: 'JP¥13,132',
    primaryAria: '13132 日元',
    optionIndex: 5
  });

  const anvSgb = el('div', { class: 'AnvSgb' }, [row0, row1, row2]);
  const slot0 = el('div', { jsslot: '' }, [anvSgb]);
  const vuq8w = el('div', { class: 'VUq8W' }, [row5]);
  const slot1 = el('div', { class: 'NIkhAd', jsslot: '' }, [vuq8w]);
  const controller = el('div', { jscontroller: 'PZ8g7d', class: 'q0q6Ub' }, [slot0, slot1]);
  const doc = el('div', { class: 'page' }, [
    el('div', { jsname: 'DDLpqe' }, [controller])
  ]);

  const sortRes = BOOKING_PAGE.sortBookingRowsInPlace(doc);
  assert.equal(sortRes.sorted, true);
  assert.equal(sortRes.count, 4);
  assert.equal(controller.style.display, 'flex');
  assert.equal(controller.style.flexDirection, 'column');
  assert.equal(slot0.style.display, 'contents');
  assert.equal(anvSgb.style.display, 'contents');
  assert.equal(slot1.style.display, 'contents');
  assert.equal(vuq8w.style.display, 'contents');
  assert.equal(slot1.getAttribute('data-gfrs-contents'), '1');

  // Verify visual CSS order strictly ascending: kiss&fly (9107) < Gotogate (13132) < Agoda (13242) < Thai Lion Air (13589)
  assert.ok(Number(row2.style.order) < Number(row5.style.order));
  assert.ok(Number(row5.style.order) < Number(row1.style.order));
  assert.ok(Number(row1.style.order) < Number(row0.style.order));

  // Simulate user collapsing the second container -> stale data-gfrs-contents must be cleaned
  slot1.style.display = 'none';
  const collapsedRes = BOOKING_PAGE.sortBookingRowsInPlace(doc);
  assert.equal(collapsedRes.sorted, true);
  assert.equal(collapsedRes.count, 3);
  assert.equal(vuq8w.style.display, '');
  assert.equal(vuq8w.getAttribute('data-gfrs-contents'), null);
});

test('booking maybeAutoExpandBookingOptions retries safely after failed hydration and respects manual collapse', () => {
  BOOKING_PAGE.resetExpandTracking();
  let clickCount = 0;
  const toggleBtn = el('button', {
    jsname: 'LgbsSe',
    'aria-expanded': 'false',
    'aria-label': '展开其他 5 项预订选项'
  });
  toggleBtn._onClick = () => {
    clickCount += 1;
    // Simulate 1st attempt firing before framework hydration; 2nd attempt succeeds
    if (clickCount >= 2) {
      toggleBtn.setAttribute('aria-expanded', 'true');
    }
  };
  const doc = el('div', { class: 'page' }, [
    el('div', { jsname: 'DDLpqe' }, [
      el('div', { jsname: 'nKnuw' }, [toggleBtn])
    ])
  ]);

  const settings = { autoExpandBookingOptions: true };
  // Attempt 1 at t=1000
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 1000), true);
  assert.equal(clickCount, 1);
  // Cooldown blocks immediate re-click within 450ms
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 1200), false);
  // Attempt 2 at t=1600 succeeds and sets aria-expanded="true"
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 1600), true);
  assert.equal(clickCount, 2);
  // Now sawExpandedTrueForUrl becomes true when checking expanded state
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 2200), false);
  // If user manually collapses back to false, helper must NOT force-open again
  toggleBtn.setAttribute('aria-expanded', 'false');
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 3000), false);
  assert.equal(clickCount, 2);
});

test('booking maybeAutoExpandBookingOptions ignores row buttons, hidden stale DDLpqe, and cycles to R5tzVb/nKnuw', () => {
  BOOKING_PAGE.resetExpandTracking();
  let rowBtnClicked = 0;
  let r5Clicked = 0;

  const rowWithOwnToggle = buildBookingRow({
    provider: 'Thai Lion Air',
    primaryText: 'JP¥13,611',
    primaryAria: '13611 日元',
    optionIndex: 0
  });
  const rowAccordionBtn = el('button', { jsname: 'LgbsSe', 'aria-expanded': 'true' }, '行李详情');
  rowAccordionBtn._onClick = () => {
    rowBtnClicked += 1;
  };
  rowWithOwnToggle.appendChild(rowAccordionBtn);

  const innerBtn = el('button', {
    jsname: 'LgbsSe',
    'aria-expanded': 'false',
    'aria-label': '另外 5 个预订选项'
  });
  const r5Label = el('span', { jsname: 'R5tzVb' }, '另外 5 个预订选项');
  r5Label._onClick = () => {
    r5Clicked += 1;
    innerBtn.setAttribute('aria-expanded', 'true');
  };

  const staleHiddenContainer = el('div', { jsname: 'DDLpqe', 'aria-hidden': 'true' }, [
    el('div', { jsname: 'nKnuw' }, [
      el('button', { jsname: 'LgbsSe', 'aria-expanded': 'true' }, 'stale')
    ])
  ]);

  const activeContainer = el('div', { jsname: 'DDLpqe' }, [
    el('div', { class: 'q0q6Ub RbR6Df', 'data-expandarialabel': '另外 5 个预订选项' }, [
      el('div', { jsslot: '' }, [el('div', { class: 'AnvSgb' }, [rowWithOwnToggle])]),
      el('div', { class: 'AZtKSc', jsname: 'nKnuw', jsaction: 'click:toggle' }, [
        innerBtn,
        r5Label
      ])
    ])
  ]);

  const doc = el('div', { class: 'page' }, [staleHiddenContainer, activeContainer]);
  const settings = { autoExpandBookingOptions: true };

  // Attempt 1 clicks innerBtn (does not expand in this mock), must ignore rowAccordionBtn & staleHiddenContainer
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 1000), true);
  assert.equal(rowBtnClicked, 0);
  assert.equal(r5Clicked, 0);

  // Attempt 2 cycles to R5tzVb label trigger and succeeds
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 1600), true);
  assert.equal(r5Clicked, 1);
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 2200), false);

  // If Google Flights re-renders a brand-new nKnuw toggle node (e.g. after currency change), it MUST expand again
  const newBtn = el('button', { jsname: 'LgbsSe', 'aria-expanded': 'false', 'aria-label': '另外 4 个预订选项' });
  let newClicked = 0;
  newBtn._onClick = () => {
    newClicked += 1;
    newBtn.setAttribute('aria-expanded', 'true');
  };
  const freshDoc = el('div', { class: 'page' }, [
    el('div', { jsname: 'DDLpqe' }, [
      el('div', { jsname: 'nKnuw' }, [newBtn])
    ])
  ]);
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(freshDoc, settings, 2800), true);
  assert.equal(newClicked, 1);
});

test('booking maybeAutoExpandBookingOptions supports role=button and aria-expanded-less NIkhAd fallback', () => {
  BOOKING_PAGE.resetExpandTracking();
  let roleBtnClicks = 0;
  const roleToggle = el('div', {
    role: 'button',
    'aria-expanded': 'false',
    'aria-label': 'View 3 more booking options'
  });
  roleToggle._onClick = () => {
    roleBtnClicks += 1;
    roleToggle.setAttribute('aria-expanded', 'true');
  };
  const docRole = el('div', { class: 'page' }, [
    el('div', { jsname: 'DDLpqe' }, [
      el('div', { jsname: 'nKnuw' }, [roleToggle])
    ])
  ]);
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(docRole, { autoExpandBookingOptions: true }, 1000), true);
  assert.equal(roleBtnClicks, 1);

  // Fallback when aria-expanded is absent but .NIkhAd is hidden and data-expandarialabel is present
  BOOKING_PAGE.resetExpandTracking();
  let fallbackClicks = 0;
  const hiddenSlot = el('div', { class: 'NIkhAd', style: { display: 'none' } }, [
    buildBookingRow({ provider: 'Gotogate', primaryText: 'JP¥12,000', primaryAria: '12000 日元', optionIndex: 3 })
  ]);
  // Override MockElement constructor style prop properly
  hiddenSlot.style.display = 'none';
  const fallbackBtn = el('button', { jsname: 'LgbsSe' }, '另外 3 个预订选项');
  fallbackBtn._onClick = () => {
    fallbackClicks += 1;
    hiddenSlot.style.display = '';
  };
  const docFallback = el('div', { class: 'page' }, [
    el('div', { jsname: 'DDLpqe' }, [
      el('div', { class: 'q0q6Ub RbR6Df', 'data-expandarialabel': '另外 3 个预订选项' }, [
        hiddenSlot,
        el('div', { jsname: 'nKnuw' }, [fallbackBtn])
      ])
    ])
  ]);
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(docFallback, { autoExpandBookingOptions: true }, 2000), true);
  assert.equal(fallbackClicks, 1);
  // Once hiddenSlot becomes visible, it must recognize expanded state and NOT click again
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(docFallback, { autoExpandBookingOptions: true }, 2600), false);
  assert.equal(fallbackClicks, 1);
});

test('sortBookingRowsInPlace keeps footer toggle at bottom even for high-value currencies (VND/IDR) and keeps header before rows', () => {
  const rowExpensive = buildBookingRow({
    provider: 'Vietnam Airlines',
    primaryText: 'VND 15,000,000',
    primaryAria: '15000000 越南盾',
    optionIndex: 0
  });
  const rowCheaper = buildBookingRow({
    provider: 'VietJet',
    primaryText: 'VND 12,500,000',
    primaryAria: '12500000 越南盾',
    optionIndex: 1
  });
  const headerBanner = el('div', { class: 'header-banner' }, '预订提示');
  const footerToggle = el('div', { class: 'AZtKSc', jsname: 'nKnuw' }, '收起');
  const q0q6Ub = el('div', { class: 'q0q6Ub' }, [
    headerBanner,
    el('div', { jsslot: '' }, [el('div', { class: 'AnvSgb' }, [rowExpensive])]),
    el('div', { class: 'NIkhAd', jsslot: '' }, [el('div', { class: 'VUq8W' }, [rowCheaper])]),
    footerToggle
  ]);
  const doc = el('div', { class: 'page' }, [el('div', { jsname: 'DDLpqe' }, [q0q6Ub])]);

  const res = BOOKING_PAGE.sortBookingRowsInPlace(doc);
  assert.equal(res.sorted, true);
  assert.ok(Number(rowCheaper.style.order) < Number(rowExpensive.style.order));
  assert.ok(Number(rowExpensive.style.order) < Number(footerToggle.style.order));
  assert.equal(headerBanner.style.order || '', '');
});

test('booking maybeAutoExpandBookingOptions ignores unrelated aria-expanded=true info buttons and handles lazy nKnuw & multi-DDLpqe', () => {
  BOOKING_PAGE.resetExpandTracking();
  let unrelatedClicks = 0;
  let lazyExpandClicks = 0;

  const unrelatedInfoBtn = el('button', { 'aria-expanded': 'true', 'aria-label': '了解预订选项的排名方式' }, '排名说明');
  unrelatedInfoBtn._onClick = () => {
    unrelatedClicks += 1;
  };
  const lazyBtn = el('button', { jsname: 'LgbsSe' }, '另外 4 个预订选项');
  lazyBtn._onClick = () => {
    lazyExpandClicks += 1;
  };

  // No .NIkhAd and no data-expandarialabel yet (lazy-loaded on click)
  const docLazy = el('div', { class: 'page' }, [
    el('div', { jsname: 'DDLpqe' }, [
      unrelatedInfoBtn,
      el('div', { class: 'AnvSgb' }, [
        buildBookingRow({ provider: 'Airline A', primaryText: 'JP¥15,000', primaryAria: '15000 日元', optionIndex: 0 })
      ]),
      el('div', { jsname: 'nKnuw' }, [lazyBtn])
    ])
  ]);

  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(docLazy, { autoExpandBookingOptions: true }, 1000), true);
  assert.equal(unrelatedClicks, 0);
  assert.equal(lazyExpandClicks, 1);

  // Multiple visible DDLpqe containers (first empty, second active with non-nKnuw button lacking aria-expanded)
  BOOKING_PAGE.resetExpandTracking();
  let nonNKnuwClicks = 0;
  const nonNKnuwBtn = el('button', { jsname: 'LgbsSe' }, 'View 3 more booking options');
  nonNKnuwBtn._onClick = () => {
    nonNKnuwClicks += 1;
  };
  const docMultiDdl = el('div', { class: 'page' }, [
    el('div', { jsname: 'DDLpqe' }, []),
    el('div', { jsname: 'DDLpqe' }, [
      el('div', { class: 'AnvSgb' }, [
        buildBookingRow({ provider: 'Airline A', primaryText: 'JP¥15,000', primaryAria: '15000 日元', optionIndex: 0 })
      ]),
      nonNKnuwBtn
    ])
  ]);
  assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(docMultiDdl, { autoExpandBookingOptions: true }, 2000), true);
  assert.equal(nonNKnuwClicks, 1);
});

test('booking handles display:contents rects, hidden VUq8W inside NIkhAd, wrapper trailing pin, and collapse cleanup', () => {
  const prevGetComputedStyle = globalThis.getComputedStyle;
  try {
    const rowTop = buildBookingRow({
      provider: 'Expensive Air',
      primaryText: 'JP¥18,000',
      primaryAria: '18000 日元',
      optionIndex: 0
    });
    const rowFoldLow = buildBookingRow({
      provider: 'Budget OTA',
      primaryText: 'JP¥8,900',
      primaryAria: '8900 日元',
      optionIndex: 4
    });
    const nikhadDisclaimer = el('div', { class: 'disclaimer' }, '价格含税');

    const vuq8w = el('div', { class: 'VUq8W', style: { display: 'none' } }, [rowFoldLow]);
    vuq8w.style.display = 'none';
    const nikhad = el('div', { class: 'NIkhAd' }, [vuq8w, nikhadDisclaimer]);
    const toggleBtn = el('button', { jsname: 'LgbsSe', 'aria-expanded': 'false' }, '另外 1 个预订选项');
    const nKnuw = el('div', { jsname: 'nKnuw' }, [toggleBtn]);
    nKnuw.getBoundingClientRect = () => ({ width: 0, height: 0, top: 0, left: 0 });
    nKnuw.setAttribute('data-display-contents', '1');

    const q0q6Ub = el('div', { class: 'q0q6Ub' }, [
      el('div', { jsslot: '' }, [
        el('div', { class: 'AnvSgb' }, [
          rowTop,
          buildBookingRow({ provider: 'Mid OTA', primaryText: 'JP¥12,000', primaryAria: '12000 日元', optionIndex: 1 })
        ])
      ]),
      nikhad,
      nKnuw
    ]);
    const doc = el('div', { class: 'page' }, [el('div', { jsname: 'DDLpqe' }, [q0q6Ub])]);

    globalThis.getComputedStyle = (node) => {
      if (node.getAttribute && node.getAttribute('data-display-contents') === '1') {
        return { display: 'contents', visibility: 'visible', overflow: 'visible', overflowY: 'visible' };
      }
      if (node.style && node.style.display === 'none') {
        return { display: 'none', visibility: 'visible', overflow: 'visible', overflowY: 'visible' };
      }
      return {
        display: (node.style && node.style.display) || 'block',
        visibility: 'visible',
        overflow: 'visible',
        overflowY: 'visible'
      };
    };

    // Even though nKnuw has display:contents (height:0 rect) and NIkhAd itself isn't hidden,
    // hidden VUq8W inside NIkhAd means toggle MUST be detected as collapsed (not expanded),
    // both with aria-expanded="false" and without aria-expanded
    const stateBefore = BOOKING_PAGE.findBookingToggleState(doc);
    assert.ok(stateBefore);
    assert.equal(stateBefore.state, 'collapsed');

    toggleBtn.removeAttribute('aria-expanded');
    const stateNoAria = BOOKING_PAGE.findBookingToggleState(doc);
    assert.ok(stateNoAria);
    assert.equal(stateNoAria.state, 'collapsed');
    toggleBtn.setAttribute('aria-expanded', 'false');

    // Expand VUq8W & toggle -> lowest-price row inside NIkhAd moves to top, nikhadDisclaimer pinned to bottom
    vuq8w.style.display = '';
    toggleBtn.setAttribute('aria-expanded', 'true');
    const sortedRes = BOOKING_PAGE.sortBookingRowsInPlace(doc);
    assert.equal(sortedRes.sorted, true);
    assert.equal(sortedRes.count, 3);
    assert.ok(Number(rowFoldLow.style.order) < Number(rowTop.style.order));
    assert.equal(nikhadDisclaimer.style.order, '999999');
    assert.equal(nikhad.getAttribute('data-gfrs-contents'), '1');

    // When toggle collapses back, stale data-gfrs-contents on NIkhAd must be cleared
    toggleBtn.setAttribute('aria-expanded', 'false');
    vuq8w.style.display = 'none';
    const collapsedRes = BOOKING_PAGE.sortBookingRowsInPlace(doc);
    assert.equal(collapsedRes.sorted, true);
    assert.equal(collapsedRes.count, 2);
    assert.equal(nikhad.getAttribute('data-gfrs-contents'), null);
    assert.equal(nikhad.style.display, '');
  } finally {
    globalThis.getComputedStyle = prevGetComputedStyle;
  }
});

test('booking trusted collapse tracking distinguishes in-place framework reset & currency change, and triggerWizClick dispatches PointerEvent', () => {
  BOOKING_PAGE.resetExpandTracking();
  const prevPointerEvent = globalThis.PointerEvent;
  const prevMouseEvent = globalThis.MouseEvent;
  try {
    const dispatched = [];
    class FakeMouseEvent {
      constructor(type, init = {}) {
        this.type = type;
        Object.assign(this, init);
      }
    }
    class FakePointerEvent extends FakeMouseEvent {}
    globalThis.MouseEvent = FakeMouseEvent;
    globalThis.PointerEvent = FakePointerEvent;

    const listeners = new Map();
    let expandClicks = 0;
    const toggleBtn = el('button', { jsname: 'LgbsSe', 'aria-expanded': 'false', 'aria-label': '另外 2 个预订选项' });
    toggleBtn.getBoundingClientRect = () => ({ left: 100, top: 200, width: 80, height: 32 });
    toggleBtn.addEventListener = (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    };
    toggleBtn.dispatchEvent = (ev) => {
      dispatched.push(ev);
      return true;
    };
    toggleBtn._onClick = () => {
      expandClicks += 1;
      toggleBtn.setAttribute('aria-expanded', 'true');
    };

    const currSpan = el('span', { jsname: 'nxRoyb' }, 'JPY');
    const doc = el('div', { class: 'page' }, [
      el('div', { jsname: 'DDLpqe' }, [el('div', { jsname: 'nKnuw' }, [toggleBtn])]),
      el('button', { jsname: 'z2Jm1b', 'aria-label': '币种 JPY' }, [currSpan])
    ]);

    const settings = { autoExpandBookingOptions: true };
    // 1. Initial auto-expand
    assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 1000), true);
    assert.equal(expandClicks, 1);
    assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 1600), false);

    // 2. Framework resets aria-expanded="false" in-place WITHOUT trusted user click -> MUST re-expand!
    toggleBtn.setAttribute('aria-expanded', 'false');
    assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 2200), true);
    assert.equal(expandClicks, 2);
    assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 2800), false);

    // 3. Trusted user click collapses toggle -> MUST NOT re-expand!
    for (const fn of listeners.get('click') || []) {
      fn({ isTrusted: true, type: 'click' });
    }
    toggleBtn.setAttribute('aria-expanded', 'false');
    assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 3400), false);
    assert.equal(expandClicks, 2);

    // 4. Currency changes in-place (JPY -> HKD) -> MUST reset and auto-expand again!
    currSpan._ownText = 'HKD';
    assert.equal(BOOKING_PAGE.maybeAutoExpandBookingOptions(doc, settings, 4000), true);
    assert.equal(expandClicks, 3);

    // 5. Verify triggerWizClick syntheticClickEvent dispatches PointerEvent('click') with coordinates
    dispatched.length = 0;
    CURR.triggerWizClick(toggleBtn, { syntheticClickEvent: true });
    const clickEv = dispatched.find((e) => e.type === 'click');
    assert.ok(clickEv instanceof FakePointerEvent);
    assert.equal(clickEv.clientX, 140);
    assert.equal(clickEv.clientY, 216);
    assert.equal(clickEv.detail, 1);
  } finally {
    globalThis.PointerEvent = prevPointerEvent;
    globalThis.MouseEvent = prevMouseEvent;
  }
});

test('search filterCachedFlights matches related routes bi-directionally and respects mode=all', () => {
  const flights = [
    {
      flightKey: 'f1',
      meta: { originCodes: ['DMK'], destinationCodes: ['KBV'], routeText: 'DMK→KBV' },
      regions: {}
    },
    {
      flightKey: 'f2',
      meta: { originCodes: ['KBV'], destinationCodes: ['DMK'], routeText: 'KBV→DMK' },
      regions: {}
    },
    {
      flightKey: 'f3',
      meta: { originCodes: ['SIN'], destinationCodes: ['NRT'], routeText: 'SIN→NRT' },
      regions: {}
    },
    {
      flightKey: 'f4',
      meta: { routeText: 'BKK→DMK' },
      regions: {}
    }
  ];

  const tfsDmkKbv = {
    legs: [{ origins: [{ type: 1, code: 'DMK' }], destinations: [{ type: 1, code: 'KBV' }] }]
  };
  assert.deepEqual(
    SEARCH_PAGE.filterCachedFlights(flights, tfsDmkKbv, 'related').map((f) => f.flightKey),
    ['f1', 'f2', 'f4']
  );

  assert.deepEqual(
    SEARCH_PAGE.filterCachedFlights(flights, tfsDmkKbv, 'all').map((f) => f.flightKey),
    ['f1', 'f2', 'f3', 'f4']
  );

  // One side IATA + other side MID city ID still filters by IATA overlap
  const tfsPartialMid = {
    legs: [{ origins: [{ type: 1, code: 'SIN' }], destinations: [{ type: 2, code: '/m/07dfk' }] }]
  };
  assert.deepEqual(
    SEARCH_PAGE.filterCachedFlights(flights, tfsPartialMid, 'related').map((f) => f.flightKey),
    ['f3']
  );

  // All MID city IDs fallback to showing cached list instead of empty
  const tfsAllMid = {
    legs: [{ origins: [{ type: 2, code: '/m/02j9z' }], destinations: [{ type: 2, code: '/m/07dfk' }] }]
  };
  assert.equal(SEARCH_PAGE.filterCachedFlights(flights, tfsAllMid, 'related').length, 4);
});

test('search formatRouteTextWithLabels combines city names with IATA codes cleanly', () => {
  const labels = {
    '1|DMK': '曼谷',
    '1|KBV': '甲米 (KBV)',
    '1|BKK': 'Bangkok'
  };
  assert.equal(
    SEARCH_PAGE.formatRouteTextWithLabels('DMK→KBV', labels),
    '曼谷DMK→甲米KBV'
  );
  assert.equal(
    SEARCH_PAGE.formatRouteTextWithLabels('DMK⇄KBV', labels),
    '曼谷DMK⇄甲米KBV'
  );
  assert.equal(
    SEARCH_PAGE.formatRouteTextWithLabels('DMK→SIN · BKK→KBV', labels),
    '曼谷DMK→SIN · Bangkok BKK→甲米KBV'
  );
});

test('booking extractBookingRouteLabels parses clean route city names from page title when available', () => {
  const parsedSingle = {
    tripType: 2,
    legs: [{ origins: [{ type: 1, code: 'DMK' }], destinations: [{ type: 1, code: 'KBV' }] }]
  };
  assert.deepEqual(
    BOOKING_PAGE.extractBookingRouteLabels({ title: '2027年5月1日 · 曼谷至甲米 - Google 机票' }, parsedSingle),
    [{ originLabels: ['曼谷'], destinationLabels: ['甲米'] }]
  );
  assert.deepEqual(
    BOOKING_PAGE.extractBookingRouteLabels({ title: 'Tokyo to Osaka - Google Flights' }, parsedSingle),
    [{ originLabels: ['Tokyo'], destinationLabels: ['Osaka'] }]
  );
  // Also supports [jsname="yELBLe"] data attributes directly
  const yDoc = el('div', {}, [
    el('div', { jsname: 'yELBLe', 'data-origin-city-names': '曼谷', 'data-destination-city-names': '甲米' })
  ]);
  assert.deepEqual(
    BOOKING_PAGE.extractBookingRouteLabels(yDoc, parsedSingle),
    [{ originLabels: ['曼谷'], destinationLabels: ['甲米'] }]
  );
  // Ignore invalid titles containing numbers/prices
  assert.deepEqual(
    BOOKING_PAGE.extractBookingRouteLabels({ title: 'Google 机票' }, parsedSingle),
    []
  );
});

test('booking extractBookingFlightTimes extracts departure/arrival times, overnight +N offset, and stops', () => {
  const doc = el('div', { role: 'main' }, [
    el('div', { jsname: 'yELBLe', 'data-outbound-date': '2027-05-01' }),
    el('div', { jsname: 'HSrbLb' }, [
      el('div', { 'aria-label': '出发时间：06:45。', class: 'wtdjmc' }, '06:45'),
      el('div', {}, [
        el('div', { 'aria-label': '抵达时间：18:30。', class: 'XWcVob' }, '18:30'),
        el('sup', {}, '+2')
      ]),
      el('div', {}, '经停 1 次 · 14 小时')
    ])
  ]);
  const res = BOOKING_PAGE.extractBookingFlightTimes(doc, { dateText: '2027-05-01' });
  assert.equal(res.stopsText, '转机1次');
  assert.deepEqual(res.legTimes, [
    { date: '2027-05-01', depTime: '06:45', arrTime: '18:30', dayOffset: '+2' }
  ]);
});

test('search formatHistoryFlightLines renders 2-line airport+stops and date-time with +N day offset', () => {
  const labels = { '1|DMK': '曼谷', '1|KBV': '甲米', '1|NRT': '东京' };
  const overnight = {
    flightKey: 'f_overnight',
    meta: {
      routeText: 'DMK→NRT',
      stopsText: '转机1次',
      dateText: '2027-05-01',
      flightText: 'SL800',
      legTimes: [{ date: '2027-05-01', depTime: '06:45', arrTime: '18:30', dayOffset: '+2' }]
    }
  };
  assert.deepEqual(SEARCH_PAGE.formatHistoryFlightLines(overnight, labels, 'zh-CN'), {
    titleLine: '曼谷DMK→东京NRT · 转机1次',
    timeLine: '2027-05-01 06:45 → 18:30 +2'
  });
  assert.deepEqual(SEARCH_PAGE.formatHistoryFlightLines(overnight, labels, 'zh-TW'), {
    titleLine: '曼谷DMK→东京NRT · 轉機1次',
    timeLine: '2027-05-01 06:45 → 18:30 +2'
  });
  assert.deepEqual(SEARCH_PAGE.formatHistoryFlightLines(overnight, labels, 'en'), {
    titleLine: '曼谷DMK→东京NRT · 1 stop',
    timeLine: '2027-05-01 06:45 → 18:30 +2'
  });

  const legacy = {
    flightKey: 'f_legacy',
    meta: {
      routeText: 'DMK→KBV',
      stopsText: '直达',
      dateText: '2027-05-01',
      flightText: 'SL800'
    }
  };
  assert.deepEqual(SEARCH_PAGE.formatHistoryFlightLines(legacy, labels, 'zh-CN'), {
    titleLine: '曼谷DMK→甲米KBV · 直达',
    timeLine: '2027-05-01'
  });
  assert.deepEqual(SEARCH_PAGE.formatHistoryFlightLines(legacy, labels, 'en'), {
    titleLine: '曼谷DMK→甲米KBV · Nonstop',
    timeLine: '2027-05-01'
  });
});

test('DOM parsers support zh-TW and en Google Flights markup cleanly', () => {
  // Traditional Chinese footer currency button + dialog confirm button
  const twDoc = el('div', {}, [
    el('button', { 'aria-label': '幣別 TWD' }, 'TWD'),
    el('div', { jsname: 'HSrbLb' }, [
      el('div', { 'aria-label': '出發時間：09:15。' }, '09:15'),
      el('div', { 'aria-label': '抵達時間：07:10，隔天。' }, '07:10'),
      el('div', {}, '直達 · 1小時')
    ]),
    el('div', { jsname: 'DDLpqe' }, [
      el('div', { class: 'gN1nAc' }, [
        el('div', { class: 'ogfYpf' }, '透過Trip.com預訂'),
        el('span', { 'data-gs': 'tok', 'aria-label': '5000 新台幣', role: 'text' }, 'NT$5,000')
      ]),
      el('div', { class: 'gN1nAc' }, [
        el('button', { 'aria-label': 'Continue with Agoda for $150' }, 'Continue'),
        el('span', { 'data-gs': 'tok2', 'aria-label': '$150', role: 'text' }, '$150')
      ])
    ])
  ]);
  assert.equal(CURR.getDisplayedPageCurrency(twDoc), 'TWD');
  const twTimes = BOOKING_PAGE.extractBookingFlightTimes(twDoc, { dateText: '2027-05-01' });
  assert.deepEqual(twTimes.legStopCounts, [0]);
  assert.equal(twTimes.legTimes[0].dayOffset, '+1');

  const bookingState = BOOKING_PAGE.extractBookingPageState(twDoc, 2);
  assert.equal(bookingState.amount, 150);
  assert.equal(bookingState.provider, 'Agoda');

  // Traditional Chinese search inputs fallback
  const twSearchDoc = el('div', {}, [
    el('input', { 'aria-label': '出發地？', value: '台北' }),
    el('input', { 'aria-label': '目的地？', value: '東京' })
  ]);
  assert.deepEqual(SEARCH_PAGE.extractSearchLegLabels(twSearchDoc), [
    { originLabels: ['台北'], destinationLabels: ['東京'] }
  ]);
});

test('currency mode switch capability is enabled only on booking adapter', () => {
  assert.equal(Boolean(BOOKING_PAGE.supportsCurrencyModeToggle), true);
  assert.equal(Boolean(SEARCH_PAGE.supportsCurrencyModeToggle), false);
});

test('i18n _locales JSON files satisfy Chrome key rules, 100% key parity, and placeholder parity', () => {
  const dirs = ['en', 'zh_CN', 'zh_TW'];
  const parsed = {};
  for (const dir of dirs) {
    const filePath = path.join(rootDir, '_locales', dir, 'messages.json');
    assert.equal(fs.existsSync(filePath), true, `Missing locale file: ${filePath}`);
    const obj = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    for (const [key, entry] of Object.entries(obj)) {
      assert.ok(/^[a-zA-Z0-9_]+$/.test(key), `Invalid Chrome i18n key "${key}" in ${dir}`);
      assert.equal(typeof entry?.message, 'string', `Missing string message for "${key}" in ${dir}`);
      assert.ok(entry.message.trim().length > 0, `Empty message for "${key}" in ${dir}`);
    }
    parsed[dir] = obj;
  }

  const baseKeys = Object.keys(parsed.en).sort();
  for (const dir of ['zh_CN', 'zh_TW']) {
    assert.deepEqual(
      Object.keys(parsed[dir]).sort(),
      baseKeys,
      `Locale key mismatch between en and ${dir}`
    );
  }

  const extractVars = (str) =>
    Array.from(new Set(Array.from(String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g)).map((m) => m[1]))).sort();

  for (const key of baseKeys) {
    const expectedVars = extractVars(parsed.en[key].message);
    for (const dir of ['zh_CN', 'zh_TW']) {
      assert.deepEqual(
        extractVars(parsed[dir][key].message),
        expectedVars,
        `Placeholder mismatch for "${key}" in ${dir}`
      );
    }
  }
});

test('i18n detectDefaultLanguage and first-use default regions per language follow specification', () => {
  assert.equal(I18N.detectDefaultLanguage('zh-TW'), 'zh-TW');
  assert.equal(I18N.detectDefaultLanguage('zh-HK'), 'zh-TW');
  assert.equal(I18N.detectDefaultLanguage('zh_Hant_MO'), 'zh-TW');
  assert.equal(I18N.detectDefaultLanguage('zh-CN'), 'zh-CN');
  assert.equal(I18N.detectDefaultLanguage('zh-SG'), 'zh-CN');
  assert.equal(I18N.detectDefaultLanguage('zh'), 'zh-CN');
  assert.equal(I18N.detectDefaultLanguage('en-US'), 'en');
  assert.equal(I18N.detectDefaultLanguage('ja-JP'), 'en');
  assert.equal(I18N.detectDefaultLanguage('fr-FR'), 'en');

  const zhCnDef = GFRS.sanitizeSettings(null, 'zh-CN');
  assert.equal(zhCnDef.language, 'zh-CN');
  assert.deepEqual(zhCnDef.regions.map((r) => r.gl), ['HK', 'JP', 'PH', 'US']);

  const zhTwDef = GFRS.sanitizeSettings(null, 'zh-TW');
  assert.equal(zhTwDef.language, 'zh-TW');
  assert.deepEqual(zhTwDef.regions.map((r) => r.gl), ['TW', 'HK', 'JP', 'PH', 'US']);
  assert.equal(zhTwDef.regions[0].label, '🇹🇼 台灣');

  const enDef = GFRS.sanitizeSettings(null, 'ja-JP');
  assert.equal(enDef.language, 'en');
  assert.deepEqual(enDef.regions.map((r) => `${r.gl}:${r.label}`), [
    'US:🇺🇸 US',
    'GB:🇬🇧 UK',
    'SG:🇸🇬 SG',
    'PH:🇵🇭 PH'
  ]);
});

test('i18n Scheme A preserves user regions & custom labels across language switches and v0.1 migration', () => {
  // Upgrading v0.1 config preserves user regions & switches unmodified preset names dynamically
  const v01MigratedToEn = GFRS.sanitizeSettings({
    language: 'en',
    regions: [
      { id: 'hk', label: '🇭🇰 香港', gl: 'HK', curr: 'HKD', enabled: true },
      { id: 'hk_vip', label: '🇭🇰 香港企业价', gl: 'HK', curr: 'HKD', enabled: true },
      { id: 'mo_edit', label: '🇭🇰 香港', gl: 'MO', curr: 'MOP', enabled: true }
    ]
  });
  assert.deepEqual(v01MigratedToEn.regions.map((r) => r.gl), ['HK', 'HK', 'MO']);
  assert.equal(v01MigratedToEn.regions[0].label, '🇭🇰 HK');
  assert.equal(v01MigratedToEn.regions[0].customLabel, false);
  // Custom label stays verbatim
  assert.equal(v01MigratedToEn.regions[1].label, '🇭🇰 香港企业价');
  assert.equal(v01MigratedToEn.regions[1].customLabel, true);
  // Changing gl from HK to MO must NOT translate '🇭🇰 香港' as an HK preset
  assert.equal(v01MigratedToEn.regions[2].label, '🇭🇰 香港');
  assert.equal(v01MigratedToEn.regions[2].customLabel, true);

  // validateRegionDrafts returns semantic errorCode + localized error
  const emptyGl = GFRS.validateRegionDrafts([{ id: 'x', label: 'X', gl: '', curr: 'USD', enabled: true }], false, 'en');
  assert.equal(emptyGl.ok, false);
  assert.equal(emptyGl.errorCode, 'errors_region_empty_gl');
  assert.ok(emptyGl.error.includes('Country code'));
});

test('options.html data-i18n attributes all exist in _locales and include i18n.js first', () => {
  const html = fs.readFileSync(path.join(rootDir, 'options.html'), 'utf8');
  const enMessages = JSON.parse(fs.readFileSync(path.join(rootDir, '_locales/en/messages.json'), 'utf8'));
  const attrMatches = Array.from(html.matchAll(/data-i18n(?:-(?:title|placeholder))?="([^"]+)"/g));
  assert.ok(attrMatches.length > 20, 'Expected declarative data-i18n attributes in options.html');
  for (const m of attrMatches) {
    assert.ok(enMessages[m[1]], `Missing _locales key "${m[1]}" referenced in options.html`);
  }
  assert.ok(html.indexOf('<script src="i18n.js">') < html.indexOf('<script src="shared.js">'));
});

test('obsolete parser.js has been cleanly removed after vertical cohesion refactor', () => {
  assert.equal(fs.existsSync(path.join(rootDir, 'parser.js')), false);
});

runAsyncTests().then(() => {
  console.log(`\nAll ${passed} offline verification tests passed.`);
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
