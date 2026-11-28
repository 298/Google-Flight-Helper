'use strict';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const rootDir = path.resolve(__dirname, '..');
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

test('obsolete parser.js has been cleanly removed after vertical cohesion refactor', () => {
  assert.equal(fs.existsSync(path.join(rootDir, 'parser.js')), false);
});

runAsyncTests().then(() => {
  console.log(`\nAll ${passed} offline verification tests passed.`);
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
