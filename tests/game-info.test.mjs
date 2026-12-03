import assert from 'node:assert/strict';
import test from 'node:test';
import { gameFactsFor, gameRequirementsFor, gameSummaryFor } from '../src/game-info.mjs';

const now = new Date('2026-12-03T17:00:00.000Z');
const observedAt = '2026-12-03T16:00:00.000Z';
const bread = { store: 'epic', productId: '7e95faaa77054b80828dd7d64bbeb4ff',
  storeUrl: 'https://store.epicgames.com/en-US/p/bread-and-fred-1db362' };
const steam = { store: 'steam', productId: '1607680', appid: 1607680,
  storeUrl: 'https://store.steampowered.com/app/1607680/?cc=US&l=english' };
function facts(overrides = {}) {
  return { platforms: ['windows'], playModes: ['single-player'], sourceUrl: steam.storeUrl, observedAt, ...overrides };
}

test('officially reviewed profiles match the exact store and product, never the title', () => {
  assert.deepEqual(gameFactsFor(bread, now), {
    platforms: ['windows'], playModes: ['single-player', 'co-op', 'local-multiplayer', 'online-multiplayer'],
    sourceUrl: bread.storeUrl, observedAt: '2026-12-03T15:49:30.000Z'
  });
  const strange = gameFactsFor({ store: 'epic', productId: 'ca2e8ee2cacc4b69abd275a50422b010' }, now);
  assert.deepEqual(strange.platforms, ['windows']);
  assert.deepEqual(strange.playModes, ['single-player']);
  const overclocked = gameFactsFor({ store: 'gog', productId: '1438770870' }, now);
  assert.deepEqual(overclocked.platforms, ['windows']);
  assert.deepEqual(overclocked.playModes, ['single-player']);
  for (const event of [{ ...bread, store: 'steam' }, { ...bread, productId: 'different', title: 'Bread and Fred' },
    { store: 'epic', title: 'Strange Antiquities' }, { store: 'gog', title: 'Overclocked: A History of Violence' }]) {
    assert.equal(gameFactsFor(event, now), null);
  }
});

test('captured facts take precedence, filter unknown values, deduplicate and do not infer missing modes', () => {
  const event = { ...bread, facts: facts({ sourceUrl: bread.storeUrl,
    platforms: ['mac', 'macos', 'windows', 'windows', 'android'],
    playModes: ['Remote Play Together', 'online-co-op', 'local-co-op', 'online-co-op', 'unknown'] }) };
  const before = structuredClone(event);
  assert.deepEqual(gameFactsFor(event, now), { platforms: ['windows', 'macos'],
    playModes: ['online-co-op', 'local-co-op'], sourceUrl: bread.storeUrl, observedAt });
  assert.deepEqual(event, before);
  assert.deepEqual(gameFactsFor({ ...steam, facts: facts({ platforms: ['linux'], playModes: undefined }) }, now).playModes, []);
  assert.deepEqual(gameFactsFor({ ...steam, facts: facts({ platforms: null }) }, now).platforms, []);
  assert.equal(gameFactsFor({ ...steam, facts: facts({ platforms: ['android'], playModes: ['Remote Play Together'] }) }, now), null);
});

test('facts accept same-product official URLs and reject foreign, cross-store or mismatched sources', () => {
  for (const sourceUrl of [steam.storeUrl, 'https://store.steampowered.com/app/1607680/Bread_Fred/',
    'https://store.steampowered.com/api/appdetails?appids=1607680&cc=US&l=english']) {
    assert.equal(gameFactsFor({ ...steam, facts: facts({ sourceUrl }) }, now).sourceUrl, 'https://store.steampowered.com/app/1607680/');
  }
  for (const sourceUrl of ['http://store.steampowered.com/app/1607680/',
    'https://store.steampowered.com.evil.test/app/1607680/', 'https://store.steampowered.com@evil.test/app/1607680/',
    'https://user:pass@store.steampowered.com/app/1607680/', 'https://store.steampowered.com:8443/app/1607680/',
    'https://store.steampowered.com/app/999/', 'https://store.steampowered.com/api/appdetails?appids=1607680,999',
    bread.storeUrl, 'https://www.gog.com/en/game/bread_and_fred', 'javascript:alert(1)']) {
    assert.equal(gameFactsFor({ ...steam, facts: facts({ sourceUrl }) }, now), null, sourceUrl);
  }
  const gog = { store: 'gog', productId: '42', storeUrl: 'https://www.gog.com/en/game/example' };
  assert.equal(gameFactsFor({ ...gog, facts: facts({ sourceUrl: 'https://api.gog.com/products/42?locale=en-US' }) }, now).sourceUrl,
    'https://www.gog.com/en/game/example');
  assert.equal(gameFactsFor({ ...gog, facts: facts({ sourceUrl: 'https://www.gog.com/en/game/other' }) }, now), null);
  assert.equal(gameFactsFor({ ...gog, facts: facts({ sourceUrl: 'https://api.gog.com/products/43' }) }, now), null);
  assert.equal(gameFactsFor({ store: 'gog', productId: '42', facts: facts({ sourceUrl: gog.storeUrl }) }, now), null);
  assert.equal(gameFactsFor({ store: 'epic', productId: 'unknown', facts: facts({ sourceUrl: bread.storeUrl }) }, now), null);
});

test('explicit empty, invalid or future captures suppress older profiles; only legacy records fall back', () => {
  assert.ok(gameFactsFor(bread, now));
  for (const value of [null, undefined, [], facts(), facts({ sourceUrl: bread.storeUrl, observedAt: '2026-12-04T00:00:00Z' }),
    facts({ sourceUrl: 'https://unknown.test/product' }), facts({ sourceUrl: bread.storeUrl, platforms: [], playModes: [] })]) {
    assert.equal(gameFactsFor({ ...bread, facts: value }, now), null);
  }
  assert.equal(gameFactsFor({ store: 'gog', productId: '1438770870', facts: null }, now), null);
  assert.equal(gameFactsFor({ ...bread, storeUrl: 'https://store.epicgames.com/en-US/p/another-product' }, now), null);
});

test('source URLs canonicalize across query variants, locales and URL-to-namespace migrations', () => {
  const sourceUrl = 'https://store.epicgames.com/p/bread-and-fred-1db362?lang=en-US#requirements';
  for (const productId of [bread.productId, bread.storeUrl]) {
    assert.equal(gameFactsFor({ ...bread, productId, facts: facts({ sourceUrl }) }, now).sourceUrl, bread.storeUrl);
  }
  const gog = { store: 'gog', productId: '1438770870', storeUrl: 'https://www.gog.com/en/game/overclocked_a_history_of_violence' };
  assert.equal(gameFactsFor({ ...gog, facts: facts({ sourceUrl: 'https://gog.com/game/overclocked_a_history_of_violence?country=US' }) }, now).sourceUrl,
    gog.storeUrl);
});

test('observation timestamps must be explicit, valid and not later than the caller clock', () => {
  for (const value of ['2026-12-03T17:00:00.001Z', '2026-12-04T00:00:00Z', '2026-12-03T16:00:00',
    '2026-02-30T16:00:00Z', '2026-12-02T24:00:00Z', 'bad', 0, null]) {
    assert.equal(gameFactsFor({ ...steam, facts: facts({ observedAt: value }) }, now), null, String(value));
  }
  assert.equal(gameFactsFor({ ...steam, facts: facts({ observedAt: now.toISOString() }) }, now).observedAt, now.toISOString());
  assert.equal(gameFactsFor({ ...steam, facts: facts({ observedAt: '2026-12-03T11:00:00-05:00' }) }, now).observedAt, observedAt);
  assert.equal(gameFactsFor(bread, new Date('2026-12-03T15:49:29.999Z')), null);
  assert.ok(gameFactsFor(bread, new Date('2026-12-03T15:49:30Z')));
  assert.equal(gameFactsFor(bread, 'invalid'), null);
});

test('facts remain descriptive history and never renew an offer or expose mutable profile arrays', () => {
  const event = { ...bread, verifiedAt: '2026-12-01T00:00:00Z', end: '2026-12-02T00:00:00Z', category: 'keep' };
  const before = structuredClone(event);
  const oldFacts = gameFactsFor(event, new Date('2027-01-01T00:00:00Z'));
  assert.equal(oldFacts.observedAt, '2026-12-03T15:49:30.000Z');
  oldFacts.platforms.push('linux');
  assert.deepEqual(gameFactsFor(event, now).platforms, ['windows']);
  assert.deepEqual(event, before);
  assert.equal(gameFactsFor({ store: 'unknown', facts: facts() }, now), null);
  assert.equal(gameFactsFor(null, now), null);
});

const requirementsNow = new Date('2026-12-03T18:00:00Z');
const reviewedAt = '2026-12-03T17:14:47.000Z';
function requirements(overrides = {}) {
  return { minimum: [{ platform: 'windows', memory: '8 GB RAM', storage: '3 GB available space' }],
    sourceUrl: steam.storeUrl, observedAt, ...overrides };
}

test('reviewed minimum requirements match the exact store product and preserve official wording', () => {
  assert.deepEqual(gameRequirementsFor(bread, requirementsNow), {
    minimum: [{ platform: 'windows', memory: '2 GB RAM', storage: '1500 MB available space' }],
    sourceUrl: bread.storeUrl, observedAt: reviewedAt
  });
  assert.deepEqual(gameRequirementsFor({ store: 'epic', productId: 'ca2e8ee2cacc4b69abd275a50422b010' }, requirementsNow).minimum,
    [{ platform: 'windows', memory: '8 GB RAM', storage: '3 GB SPACE' }]);
  assert.deepEqual(gameRequirementsFor({ store: 'gog', productId: '1438770870' }, requirementsNow).minimum,
    [{ platform: 'windows', memory: '1 GB RAM', storage: '5 GB available space' }]);
  for (const event of [{ ...bread, store: 'steam' }, { ...bread, productId: 'other', title: 'Bread and Fred' },
    { store: 'epic', title: 'Strange Antiquities' }, { store: 'steam', productId: '1438770870' },
    { ...bread, storeUrl: 'https://store.epicgames.com/en-US/p/another-product' }]) {
    assert.equal(gameRequirementsFor(event, requirementsNow), null);
  }
});

test('minimum requirements validate same-product official sources and never borrow another store edition', () => {
  for (const sourceUrl of [steam.storeUrl, 'https://store.steampowered.com/api/appdetails?appids=1607680&cc=US']) {
    assert.equal(gameRequirementsFor({ ...steam, requirements: requirements({ sourceUrl }) }, requirementsNow).sourceUrl,
      'https://store.steampowered.com/app/1607680/');
  }
  for (const sourceUrl of ['https://store.steampowered.com/app/999/', bread.storeUrl,
    'https://store.steampowered.com.evil.test/app/1607680/', 'http://store.steampowered.com/app/1607680/',
    'https://store.steampowered.com/api/appdetails?appids=1607680,999']) {
    assert.equal(gameRequirementsFor({ ...steam, requirements: requirements({ sourceUrl }) }, requirementsNow), null);
  }
  assert.equal(gameRequirementsFor({ ...steam, productId: '999', requirements: requirements() }, requirementsNow), null);
  const gog = { store: 'gog', productId: '42', storeUrl: 'https://www.gog.com/en/game/example' };
  assert.equal(gameRequirementsFor({ ...gog, requirements: requirements({ sourceUrl: 'https://api.gog.com/products/42' }) }, requirementsNow).sourceUrl,
    gog.storeUrl);
  assert.equal(gameRequirementsFor({ ...gog, requirements: requirements({ sourceUrl: 'https://api.gog.com/products/43' }) }, requirementsNow), null);
  assert.equal(gameRequirementsFor({ ...bread, requirements: requirements({ sourceUrl: 'https://www.gog.com/en/game/bread_and_fred' }) }, requirementsNow), null);
});

test('requirements keep only plain bounded fields, omit missing values and do not infer another platform', () => {
  const minimum = [
    { platform: 'linux', storage: '  2 GB available space (SSD recommended)  ' },
    { platform: 'windows', memory: '8 GB RAM', storage: '' },
    { platform: 'mac', memory: '4 GB RAM' },
    { platform: 'macos' },
    { platform: 'android', storage: '2 GB' }
  ];
  assert.deepEqual(gameRequirementsFor({ ...steam, requirements: requirements({ minimum }) }, requirementsNow).minimum, [
    { platform: 'windows', memory: '8 GB RAM' },
    { platform: 'linux', storage: '2 GB available space (SSD recommended)' }
  ]);
  for (const value of ['', '  ', 8, null, 'x'.repeat(161), '<b>8 GB</b>', '8 GB\nRAM', '8 GB\u0000RAM', '8\u202e GB']) {
    const result = gameRequirementsFor({ ...steam, requirements: requirements({
      minimum: [{ platform: 'windows', memory: value, storage: '3 GB available space' }]
    }) }, requirementsNow);
    assert.deepEqual(result.minimum, [{ platform: 'windows', storage: '3 GB available space' }]);
  }
  assert.equal(gameRequirementsFor({ ...steam, requirements: requirements({
    minimum: [{ platform: 'windows', memory: '8'.repeat(160) }]
  }) }, requirementsNow).minimum[0].memory.length, 160);
});

test('requirements deduplicate identical rows and omit ambiguous platform rows without choosing a value', () => {
  const minimum = [
    { platform: 'linux', memory: '4 GB RAM' },
    { platform: 'windows', memory: '8 GB RAM', storage: '3 GB SPACE' },
    { platform: 'windows', storage: '3 GB SPACE', memory: ' 8 GB RAM ' },
    { platform: 'linux', memory: '8 GB RAM' },
    { platform: 'macos', memory: '2 GB RAM' },
    { platform: 'macos', storage: '1 GB SPACE' }
  ];
  const event = { ...steam, requirements: requirements({ minimum }) };
  assert.deepEqual(gameRequirementsFor(event, requirementsNow).minimum,
    [{ platform: 'windows', memory: '8 GB RAM', storage: '3 GB SPACE' }]);
  assert.deepEqual(gameRequirementsFor({ ...event, requirements: requirements({ minimum: minimum.toReversed() }) }, requirementsNow),
    gameRequirementsFor(event, requirementsNow));
});

test('explicit empty, invalid or future requirements suppress reviewed fallbacks independently from facts', () => {
  assert.ok(gameRequirementsFor({ ...bread, facts: null }, requirementsNow));
  for (const value of [null, undefined, [], {}, requirements(),
    requirements({ sourceUrl: bread.storeUrl, minimum: [] }),
    requirements({ sourceUrl: bread.storeUrl, minimum: [{ platform: 'windows', memory: '' }] }),
    requirements({ sourceUrl: bread.storeUrl, observedAt: '2026-12-04T00:00:00Z' })]) {
    assert.equal(gameRequirementsFor({ ...bread, requirements: value }, requirementsNow), null);
  }
  for (const observedAt of ['2026-12-03T16:00:00', '2026-02-30T16:00:00Z', 'bad', 0]) {
    assert.equal(gameRequirementsFor({ ...steam, requirements: requirements({ observedAt }) }, requirementsNow), null);
  }
  assert.equal(gameRequirementsFor(bread, 'invalid'), null);
  assert.equal(gameRequirementsFor(null, requirementsNow), null);
});

test('requirements retain their own observation time without renewing offers or platform captures', () => {
  const event = { ...bread, verifiedAt: '2026-12-01T00:00:00Z', end: '2026-12-02T00:00:00Z',
    facts: facts({ sourceUrl: bread.storeUrl, observedAt: '2026-12-03T17:30:00Z' }) };
  const before = structuredClone(event);
  assert.equal(gameRequirementsFor(event, new Date('2027-01-01T00:00:00Z')).observedAt, reviewedAt);
  assert.equal(gameFactsFor(event, requirementsNow).observedAt, '2026-12-03T17:30:00.000Z');
  assert.equal(gameRequirementsFor(event, new Date('2026-12-03T17:14:46.999Z')), null);
  assert.equal(gameRequirementsFor(event, new Date(reviewedAt)).observedAt, reviewedAt);
  const result = gameRequirementsFor(event, requirementsNow);
  result.minimum[0].memory = 'changed';
  assert.equal(gameRequirementsFor(event, requirementsNow).minimum[0].memory, '2 GB RAM');
  assert.deepEqual(event, before);
});

test('Arkheron gets an evergreen Steam synopsis by product identity without altering saved promotions', () => {
  const summary = 'Download the free Friend Pass on Steam to play every mode during the event.';
  const event = { store: 'steam', productId: '3333850', appid: 3333850, summary,
    endDate: '2026-12-20', verifiedAt: '2026-12-03T08:27:08Z' };
  const before = structuredClone(event);
  const evergreen = gameSummaryFor(event);
  assert.match(evergreen, /squads of three/);
  assert.doesNotMatch(evergreen, /free|Friend Pass|event/i);
  assert.equal(gameSummaryFor({ appid: 3333850, summary }), evergreen);
  assert.equal(gameSummaryFor({ store: 'steam', productId: '3333850', summary }), evergreen);
  assert.deepEqual(event, before);
  for (const other of [{ ...event, store: 'epic' }, { ...event, productId: '999' },
    { store: 'steam', title: 'Arkheron', summary }, { store: 'gog', productId: '3333850', summary }]) {
    assert.equal(gameSummaryFor(other), summary);
  }
  assert.equal(gameSummaryFor({ summary: '  Original description.  ' }), '  Original description.  ');
  assert.equal(gameSummaryFor({ summary: 42 }), '');
  assert.equal(gameSummaryFor(null), '');
});
