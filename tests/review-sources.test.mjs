import test from 'node:test';
import assert from 'node:assert/strict';
import { steamReviewSourceFor, steamReviewSourceForGame } from '../src/review-sources.mjs';

const now = new Date('2026-12-03T18:00:00Z');
const reviewedAt = new Date('2026-12-03T17:26:00Z');
const steam = { store: 'steam', appid: 1607680, productId: '1607680',
  storeUrl: 'https://store.steampowered.com/app/1607680/?cc=US&l=english' };
const bread = { store: 'epic', productId: '7e95faaa77054b80828dd7d64bbeb4ff',
  storeUrl: 'https://store.epicgames.com/en-US/p/bread-and-fred-1db362' };
const strange = { store: 'epic', productId: 'ca2e8ee2cacc4b69abd275a50422b010',
  storeUrl: 'https://store.epicgames.com/en-US/p/strange-antiquities-e37660' };
const overclocked = { store: 'gog', productId: '1438770870',
  storeUrl: 'https://www.gog.com/en/game/overclocked_a_history_of_violence' };
const source = appid => ({ appid, url: 'https://store.steampowered.com/app/' + appid + '/#app_reviews_hash' });

test('native Steam reviews use exact consistent numeric IDs and support legacy appid records', () => {
  for (const event of [steam, { appid: 1607680 }, { appid: '1607680' }, { store: 'steam', productId: 1607680 }]) {
    assert.deepEqual(steamReviewSourceFor(event, now), source(1607680));
  }
  for (const appid of [1, 4294967295, '4294967295']) {
    assert.deepEqual(steamReviewSourceFor({ appid }, now), source(Number(appid)));
  }
  for (const appid of [0, -1, 1.5, 4294967296, NaN, Infinity, null, true, {}, [], '', ' 1607680', '01607680', '1e3', '1.0']) {
    assert.equal(steamReviewSourceFor({ appid }, now), null, String(appid));
  }
  for (const event of [{ ...steam, appid: 999 }, { ...steam, productId: '999' },
    { ...steam, productId: null }, { ...steam, appid: null }, { store: 'steam', title: 'Bread & Fred' },
    { store: 'steam', storeUrl: steam.storeUrl }, { store: 'steam', productId: steam.storeUrl }]) {
    assert.equal(steamReviewSourceFor(event, now), null);
  }
});

test('only the three reviewed cross-store products map to Steam independently of titles or slugs', () => {
  assert.deepEqual(steamReviewSourceFor(bread, now), source(1607680));
  assert.deepEqual(steamReviewSourceFor(strange, now), source(2885870));
  assert.deepEqual(steamReviewSourceFor(overclocked, now), { appid: 339850, url: 'https://store.steampowered.com/app/339850/' });
  for (const event of [bread, strange, overclocked]) {
    const { storeUrl, ...withoutURL } = event;
    assert.deepEqual(steamReviewSourceFor(withoutURL, now), steamReviewSourceFor(event, now));
    assert.deepEqual(steamReviewSourceFor({ ...event, title: 'An edited display title', gameSlug: 'unrelated' }, now),
      steamReviewSourceFor(event, now));
  }
  assert.deepEqual(steamReviewSourceFor({ ...overclocked, productId: 1438770870 }, now), steamReviewSourceFor(overclocked, now));
  for (const event of [{ ...bread, productId: 'another-id', title: 'Bread & Fred' },
    { ...bread, productId: bread.storeUrl }, { ...bread, store: 'gog' },
    { store: 'epic', title: 'Strange Antiquities', appid: 2885870 },
    { store: 'gog', title: 'Overclocked: A History of Violence' },
    { store: 'gog', productId: 339850 }, { store: 'epic', productId: '1607680' }]) {
    assert.equal(steamReviewSourceFor(event, now), null);
  }
});

test('valid official product URL variants resolve to a fixed Steam link', () => {
  const cases = [
    [steam, ['https://store.steampowered.com/app/1607680', 'https://store.steampowered.com/app/1607680/Bread__Fred/',
      'https://STORE.STEAMPOWERED.COM/app/1607680/?l=english#requirements']],
    [bread, ['https://store.epicgames.com/p/bread-and-fred-1db362?lang=en-US',
      'https://store.epicgames.com/fr/p/bread-and-fred-1db362/', 'https://store.epicgames.com/es-ES/p/bread-and-fred-1db362#reviews']],
    [overclocked, ['https://gog.com/game/overclocked_a_history_of_violence',
      'https://www.gog.com/de/game/overclocked_a_history_of_violence/?country=US#reviews']]
  ];
  for (const [event, urls] of cases) for (const storeUrl of urls) {
    assert.deepEqual(steamReviewSourceFor({ ...event, storeUrl }, now), steamReviewSourceFor(event, now));
  }
});

test('provided URLs must match the product and reject foreign hosts, credentials and malformed paths', () => {
  const common = [null, '', {}, 'not a URL', 'javascript:alert(1)',
    'https://example.com/app/1607680/', 'https://store.steampowered.com.evil.test/app/1607680/',
    'https://store.steampowered.com@evil.test/app/1607680/'];
  for (const event of [steam, bread, strange, overclocked]) {
    const official = new URL(event.storeUrl);
    const badURLs = [...common, event.storeUrl.replace('https:', 'http:'),
      event.storeUrl.replace('https://', 'https://user:pass@'),
      event.storeUrl.replace(official.hostname, official.hostname + ':8443'),
      official.origin + official.pathname + '/extra/path', '\n' + event.storeUrl, event.storeUrl.replace('https://', 'https:\\')];
    for (const storeUrl of badURLs) assert.equal(steamReviewSourceFor({ ...event, storeUrl }, now), null, String(storeUrl));
  }
  for (const [event, storeUrl] of [[steam, 'https://store.steampowered.com/app/999/'],
    [steam, 'https://store.steampowered.com/api/appdetails?appids=1607680'],
    [bread, strange.storeUrl], [strange, bread.storeUrl], [bread, steam.storeUrl],
    [overclocked, 'https://www.gog.com/en/#giveaway'],
    [overclocked, 'https://www.gog.com/en/game/bread_and_fred'],
    [overclocked, 'https://api.gog.com/products/1438770870']]) {
    assert.equal(steamReviewSourceFor({ ...event, storeUrl }, now), null, storeUrl);
  }
});

test('cross-store mappings do not appear before their observation and never renew offer evidence', () => {
  const before = new Date(reviewedAt.getTime() - 1);
  for (const event of [bread, strange, overclocked]) {
    assert.equal(steamReviewSourceFor(event, before), null);
    assert.ok(steamReviewSourceFor(event, reviewedAt));
    assert.deepEqual(steamReviewSourceFor(event, '2026-12-04T01:26:00+08:00'), steamReviewSourceFor(event, reviewedAt));
  }
  assert.deepEqual(steamReviewSourceFor(steam, before), source(1607680));
  for (const invalid of ['bad', new Date(NaN), null, {}, Infinity]) {
    assert.equal(steamReviewSourceFor(steam, invalid), null);
    assert.equal(steamReviewSourceFor(bread, invalid), null);
  }
  for (const event of [null, undefined, [], 'Bread & Fred', { store: 'other', appid: 1607680 }]) {
    assert.equal(steamReviewSourceFor(event, now), null);
  }
  const event = { ...bread, verifiedAt: '2026-12-01T00:00:00Z', end: '2026-12-02T00:00:00Z' };
  const unchanged = structuredClone(event);
  const result = steamReviewSourceFor(event, now);
  result.appid = 999;
  assert.deepEqual(steamReviewSourceFor(event, now), source(1607680));
  assert.deepEqual(event, unchanged);
});

test('game-level sources deduplicate repeated campaigns and return only an unambiguous Steam app', () => {
  const campaigns = [{ ...bread, id: 'earlier' }, { ...bread, id: 'later' }, steam];
  const unchanged = structuredClone(campaigns);
  assert.deepEqual(steamReviewSourceForGame(campaigns, now), source(1607680));
  assert.deepEqual(steamReviewSourceForGame(campaigns.toReversed(), now), source(1607680));
  assert.deepEqual(campaigns, unchanged);
  assert.equal(steamReviewSourceForGame([bread, strange], now), null);
  assert.equal(steamReviewSourceForGame([steam, { store: 'steam', productId: '2885870' }], now), null);
  assert.equal(steamReviewSourceForGame([strange, steam], now), null);
  assert.equal(steamReviewSourceForGame([bread], new Date(reviewedAt.getTime() - 1)), null);
  assert.deepEqual(steamReviewSourceForGame([steam, bread], new Date(reviewedAt.getTime() - 1)), source(1607680));
});

test('invalid game-level identities contribute no guessed source and anchor selection is order independent', () => {
  const invalid = [{ ...bread, storeUrl: strange.storeUrl }, { store: 'epic', title: 'Bread & Fred' }, null];
  assert.equal(steamReviewSourceForGame(invalid, now), null);
  assert.deepEqual(steamReviewSourceForGame([...invalid, steam], now), source(1607680));
  for (const events of [undefined, null, {}, [], invalid]) assert.equal(steamReviewSourceForGame(events, now), null);
  assert.equal(steamReviewSourceForGame([steam], 'invalid'), null);
  assert.deepEqual(steamReviewSourceForGame([overclocked], now), { appid: 339850, url: 'https://store.steampowered.com/app/339850/' });
  const mixed = [overclocked, { store: 'steam', appid: 339850 }];
  assert.deepEqual(steamReviewSourceForGame(mixed, now), source(339850));
  assert.deepEqual(steamReviewSourceForGame(mixed.toReversed(), now), source(339850));
});
