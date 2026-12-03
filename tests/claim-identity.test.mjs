import assert from 'node:assert/strict';
import test from 'node:test';
import { claimUrl } from '../src/games.mjs';
import { refreshCatalog } from '../src/refresh-core.mjs';
import { renderHome, renderGame } from '../src/render.mjs';
import { giveawayFeed } from '../src/feed.mjs';

const steamURL = 'https://store.steampowered.com/app/123/';
const epicURL = 'https://store.epicgames.com/en-US/p/example-game';
const gogURL = 'https://www.gog.com/en/game/example_game';

test('Steam claim links must agree with every supplied app ID while URL-only legacy records remain usable', () => {
  for (const event of [{ storeUrl: steamURL }, { appid: 123, storeUrl: steamURL },
    { productId: '123', storeUrl: steamURL }, { appid: '123', productId: 123, storeUrl: steamURL },
    { appid: 123, claimUrl: steamURL }]) {
    assert.equal(claimUrl(event), steamURL);
  }
  for (const event of [{ appid: 999, storeUrl: steamURL }, { productId: '999', storeUrl: steamURL },
    { appid: 123, productId: '999', storeUrl: steamURL },
    { appid: 123, storeUrl: steamURL, claimUrl: 'https://store.steampowered.com/app/999/' },
    { appid: 123, storeUrl: 'https://store.steampowered.com/app/999/', claimUrl: steamURL },
    { storeUrl: steamURL, claimUrl: 'https://store.steampowered.com/app/999/' }]) {
    assert.equal(claimUrl(event), '');
  }
});

test('malformed supplied Steam identities cannot fall back to an otherwise valid official URL', () => {
  for (const value of [null, '', 0, -1, 1.5, true, {}, [], '00123', '123.0', '1.23e2', ' 123 ', '123abc',
    Number.MAX_SAFE_INTEGER + 1, 'https://store.steampowered.com/app/123/']) {
    assert.equal(claimUrl({ appid: value, storeUrl: steamURL }), '', 'appid: ' + String(value));
    assert.equal(claimUrl({ appid: 123, productId: value, storeUrl: steamURL }), '', 'productId: ' + String(value));
  }
  for (const url of ['https://store.steampowered.com/app/0/', 'https://store.steampowered.com/app/00123/',
    'https://store.steampowered.com/app/123/a/another-path', 'https://store.steampowered.com/sub/123/']) {
    assert.equal(claimUrl({ storeUrl: url }), '');
  }
});

test('all stores accept the same product across language, query and harmless title variants', () => {
  const examples = [
    { store: 'steam', appid: 123, productId: '123', storeUrl: steamURL,
      claimUrl: 'https://store.steampowered.com/app/123/Example_Game/?cc=US&l=english#purchase' },
    { store: 'epic', productId: 'namespace', storeUrl: epicURL,
      claimUrl: 'https://store.epicgames.com/fr/p/example-game/?lang=fr#buy' },
    { store: 'gog', productId: '123', storeUrl: gogURL,
      claimUrl: 'https://gog.com/de/game/example_game/?currency=USD#offers' }
  ];
  for (const event of examples) assert.equal(claimUrl(event), event.claimUrl);
});

test('Epic and GOG explicit product links must match the recorded product rather than just its store', () => {
  for (const [store, storeUrl, other] of [
    ['epic', epicURL, 'https://store.epicgames.com/en-US/p/other-game'],
    ['gog', gogURL, 'https://www.gog.com/en/game/other_game']
  ]) {
    assert.equal(claimUrl({ store, storeUrl, claimUrl: other }), '');
    assert.equal(claimUrl({ store, storeUrl: other, claimUrl: storeUrl }), '');
    assert.equal(claimUrl({ store, storeUrl }), storeUrl);
  }
});

test('the official GOG homepage giveaway banner remains an explicit supported exception', () => {
  for (const banner of ['https://www.gog.com/en/#giveaway', 'https://www.gog.com/#giveaway', 'https://gog.com/en#giveaway']) {
    assert.equal(claimUrl({ store: 'gog', productId: '123', storeUrl: gogURL, claimUrl: banner }), banner);
    assert.equal(claimUrl({ store: 'gog', storeUrl: banner }), banner);
  }
  for (const banner of ['https://www.gog.com/en/#other', 'https://www.gog.com/en/',
    'https://www.gog.com/en/account#giveaway', 'https://www.gog.com.evil.test/en/#giveaway']) {
    assert.equal(claimUrl({ store: 'gog', storeUrl: gogURL, claimUrl: banner }), '');
  }
  assert.equal(claimUrl({ store: 'steam', appid: 123, storeUrl: steamURL, claimUrl: 'https://www.gog.com/en/#giveaway' }), '');
});

test('invalid explicit links and recorded URLs cannot be silently replaced by another official link', () => {
  for (const claim of ['', null, 'javascript:alert(1)', 'http://store.steampowered.com/app/123/',
    'https://user:pass@store.steampowered.com/app/123/', 'https://store.steampowered.com:8443/app/123/',
    'https://store.steampowered.com.evil.test/app/123/', steamURL + '\n', 'https://store.steampowered.com\\app\\123']) {
    assert.equal(claimUrl({ appid: 123, storeUrl: steamURL, claimUrl: claim }), '');
  }
  assert.equal(claimUrl({ appid: 123, storeUrl: 'https://example.test/game', claimUrl: steamURL }), '');
  assert.equal(claimUrl({ store: 'unknown', storeUrl: steamURL }), '');
});

test('a successful official recheck cannot publish a saved link to another game as a claim or RSS offer', async () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const end = '2026-12-05T12:00:00Z';
  const original = { id: 'fixture-123', store: 'steam', appid: 123, productId: '123', title: 'Fixture A', gameSlug: 'fixture-a',
    category: 'keep', start: '2026-12-03T12:00:00Z', end, verifiedAt: '2026-12-04T10:00:00Z',
    storeUrl: steamURL, claimUrl: 'https://store.steampowered.com/app/999/' };
  const item = { item_type: 0, success: 1, visible: 1, appid: 123, id: 123, name: 'Fixture A',
    best_purchase_option: { is_free_to_keep: 1, final_price_in_cents: '0', free_to_keep_ends: Date.parse(end) / 1000 } };
  const fetched = [];
  const fetcher = async url => {
    fetched.push(url);
    if (url.includes('gamerpower.com')) return Response.json([]);
    if (url.includes('featuredcategories')) return Response.json({ specials: { items: [] } });
    if (url.includes('appdetails')) return Response.json({ '123': { success: true,
      data: { steam_appid: 123, type: 'game', name: 'Fixture A', is_free: false } } });
    const state = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replace(/"/g, '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + state + '"></div>');
  };
  const refreshed = await refreshCatalog({ catalog: { events: [original], checkedAt: original.verifiedAt }, now, fetcher });
  assert.equal(refreshed.ok, true);
  assert.ok(fetched.some(url => url.includes('/app/123/')));
  assert.equal(refreshed.catalog.events[0].verifiedAt, now.toISOString());
  assert.equal(refreshed.catalog.events[0].claimUrl, original.claimUrl, 'No automatic link correction is performed');
  assert.equal(claimUrl(refreshed.catalog.events[0]), '');
  for (const html of [renderHome(refreshed.catalog, now, 'https://dropweek.example', 'steam'),
    renderGame(refreshed.catalog, now, 'https://dropweek.example', 'fixture-a')]) {
    assert.doesNotMatch(html, /data-offer-action="claim"|data-claim-guide=/);
    assert.match(html, /Awaiting verification|awaiting a fresh store check|awaiting confirmation/i);
  }
  assert.doesNotMatch(giveawayFeed(refreshed.catalog, now, 'https://dropweek.example'), /<item>/);
  const matched = { ...refreshed.catalog, events: [{ ...refreshed.catalog.events[0], claimUrl: steamURL }] };
  assert.match(renderGame(matched, now, 'https://dropweek.example', 'fixture-a'), /data-offer-action="claim"/);
  assert.match(giveawayFeed(matched, now, 'https://dropweek.example'), /<item>/);
});
