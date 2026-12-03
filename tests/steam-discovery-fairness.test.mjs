import assert from 'node:assert/strict';
import test from 'node:test';
import { refreshCatalog } from '../src/refresh-core.mjs';
import { renderHome } from '../src/render.mjs';
import { giveawayFeed } from '../src/feed.mjs';

const start = new Date('2026-12-05T12:00:00Z');
const at = hours => new Date(start.getTime() + hours * 3_600_000);
const deadline = '2026-12-08T12:00:00Z';
const emptyCatalog = () => ({ events: [], checkedAt: at(-2).toISOString() });

function sources({ appids = [], duplicateSpotlights = false, redirects = false, free = [], failing = [] } = {}) {
  const checked = [];
  const metadata = [];
  const redirected = [];
  const fetcher = async (url, options) => {
    if (url.includes('gamerpower.com/api/giveaways')) return Response.json(appids.map(appid => ({
      id: appid, type: 'Game', platforms: 'Steam', title: 'Game ' + appid + ' giveaway',
      gamerpower_url: 'https://www.gamerpower.com/game-' + appid,
      open_giveaway_url: redirects ? 'https://www.gamerpower.com/open/game-' + appid
        : 'https://store.steampowered.com/app/' + appid + '/'
    })));
    if (url.includes('gamerpower.com/open/')) {
      assert.equal(options.method, 'HEAD');
      assert.equal(options.redirect, 'manual');
      const appid = Number(new URL(url).pathname.match(/\/open\/game-(\d+)$/)?.[1]);
      assert.ok(appids.includes(appid));
      redirected.push(appid);
      return new Response(null, { status: 302, headers: { Location: 'https://store.steampowered.com/app/' + appid + '/' } });
    }
    if (url.includes('/api/featuredcategories/')) return Response.json({ specials: { items: duplicateSpotlights
      ? appids.map(appid => ({ id: appid, type: 0, name: 'Game ' + appid, discount_percent: 100 })) : [] } });
    const parsed = new URL(url);
    if (parsed.pathname === '/api/appdetails') {
      const appid = Number(parsed.searchParams.get('appids'));
      metadata.push(appid);
      return Response.json({ [appid]: { success: true, data: {
        steam_appid: appid, type: 'game', name: 'Game ' + appid, is_free: false
      } } });
    }
    const appid = Number(parsed.pathname.match(/^\/app\/(\d+)\/$/)?.[1]);
    assert.ok(Number.isSafeInteger(appid) && appid > 0, 'Unexpected request: ' + url);
    checked.push(appid);
    if (failing.includes(appid)) return new Response(null, { status: 503 });
    const option = free.includes(appid)
      ? { is_free_to_keep: 1, final_price_in_cents: '0', free_to_keep_ends: Date.parse(deadline) / 1000 }
      : { is_free_to_keep: 0, final_price_in_cents: '999' };
    const item = { item_type: 0, success: 1, visible: 1, appid, id: appid, name: 'Game ' + appid, best_purchase_option: option };
    const state = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replace(/"/g, '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + state + '"></div>');
  };
  return { fetcher, checked, metadata, redirected };
}

test('duplicate discovery sources cannot consume six slots with three games and starve a recovered offer across four passes', async () => {
  let catalog = emptyCatalog();
  let candidates = [{ key: 'steam-999', appid: 999, title: 'Recovered game',
    firstSeen: at(-2).toISOString(), lastSeen: at(-1).toISOString(), lastChecked: at(-1).toISOString() }];
  const passes = [];
  for (let pass = 0; pass < 4; pass++) {
    const api = sources({ appids: [100, 101, 102], duplicateSpotlights: true, free: [999] });
    const result = await refreshCatalog({ catalog, candidates, now: at(pass),
      fetcher: api.fetcher, publishVerified: true, discoverAppIds: [999] });
    assert.equal(result.ok, true);
    passes.push({ checked: api.checked, published: result.catalog.events.map(event => event.appid) });
    catalog = result.catalog;
    candidates = result.candidates;
  }
  assert.deepEqual(passes[0].checked.toSorted((a, b) => a - b), [100, 101, 102, 999],
    'Three duplicate source pairs must leave room for the fourth actual game');
  assert.deepEqual(passes.map(pass => pass.published), [[999], [999], [999], [999]],
    'The recovered official offer must become visible without duplicate campaign records');
  for (const pass of passes) assert.equal(new Set(pass.checked).size, pass.checked.length);
});

for (const redirects of [false, true]) test('six recurring negative games from ' + (redirects ? 'redirect' : 'direct') +
  ' leads cannot indefinitely prevent a failed official request from retrying after recovery', async () => {
  const failure = sources({ failing: [999] });
  const first = await refreshCatalog({ catalog: emptyCatalog(), now: at(-1), fetcher: failure.fetcher,
    discoverAppIds: [999], publishVerified: true });
  assert.equal(first.ok, false);
  assert.deepEqual(failure.checked, [999]);
  assert.equal(first.catalog.events.length, 0);
  assert.ok(first.candidates.some(candidate => candidate.appid === 999));

  const negativeApps = [100, 101, 102, 103, 104, 105];
  let previous = first;
  const passes = [];
  for (let pass = 0; pass < 2; pass++) {
    const api = sources({ appids: negativeApps, redirects, free: [999] });
    const existingApps = new Set(previous.catalog.events.map(event => event.appid));
    const result = await refreshCatalog({ catalog: previous.catalog, candidates: previous.candidates,
      now: at(pass), fetcher: api.fetcher, discoverAppIds: [999], publishVerified: true });
    assert.equal(result.ok, true);
    assert.equal(api.checked.filter(appid => !existingApps.has(appid)).length, 6,
      'Existing active offers are checked independently of the six-game discovery budget');
    assert.equal(new Set(api.checked).size, api.checked.length);
    assert.ok(api.redirected.length <= 6, 'Redirect lookups have an independent bounded budget');
    if (redirects) {
      assert.ok(api.redirected.length > 0, 'Redirect destinations are resolved again instead of reusing historical identities');
      assert.ok(api.checked.filter(appid => appid !== 999).every(appid => api.redirected.includes(appid)));
    }
    passes.push({ checked: api.checked, metadata: api.metadata, events: result.catalog.events });
    assert.ok(result.catalog.events.every(event => event.appid === 999), 'Negative official results never publish a giveaway');
    previous = result;
  }
  assert.ok(passes.some(pass => pass.events.some(event => event.appid === 999)),
    'A failed candidate must recover by the second pass; earlier recovery is also valid');
  assert.deepEqual(passes[1].metadata, [999]);
  assert.deepEqual(passes[1].events.map(event => event.appid), [999]);
  assert.equal(passes[1].events[0].verifiedAt, at(1).toISOString());
  assert.match(renderHome(previous.catalog, at(1), 'https://dropweek.example'), /aria-label="Claim on Steam for Game 999"/);
  assert.match(giveawayFeed(previous.catalog, at(1), 'https://dropweek.example'), /<title>Game 999<\/title>/);
});

test('the discovery limit is six distinct new apps even when every app appears in both sources', async () => {
  const appids = [100, 101, 102, 103, 104, 105, 106, 107];
  const api = sources({ appids, duplicateSpotlights: true, free: appids });
  const result = await refreshCatalog({ catalog: emptyCatalog(), now: start, fetcher: api.fetcher, publishVerified: true });
  assert.equal(result.ok, true);
  assert.equal(api.checked.length, 6);
  assert.equal(new Set(api.checked).size, 6);
  assert.deepEqual(api.metadata, api.checked);
  assert.deepEqual(result.catalog.events.map(event => event.appid), api.checked);
  assert.equal(new Set(result.catalog.events.map(event => event.id)).size, 6);
});

test('known aliases of a failed app share its retry age instead of taking turns ahead of waiting games', async () => {
  const candidate = (key, appid, hours) => ({ key, appid, title: 'Game ' + appid,
    firstSeen: at(hours).toISOString(), lastChecked: at(hours).toISOString(), lastSeen: at(-1).toISOString() });
  const negativeApps = [100, 101, 102, 103, 104];
  const waitingApps = [200, 201, 202, 203, 204, 205];
  const candidates = [candidate('failed-primary', 999, -10), ...negativeApps.map(appid => candidate('negative-' + appid, appid, -9)),
    candidate('failed-alias', 999, -8), ...waitingApps.map(appid => candidate('waiting-' + appid, appid, -7))];
  const firstAPI = sources({ failing: [999], free: waitingApps });
  const first = await refreshCatalog({ catalog: emptyCatalog(), candidates, now: start, fetcher: firstAPI.fetcher, publishVerified: true });
  assert.equal(first.ok, false);
  assert.deepEqual(firstAPI.checked, [999, ...negativeApps]);
  assert.equal(first.catalog.events.length, 0);

  const secondAPI = sources({ failing: [999], free: waitingApps });
  const second = await refreshCatalog({ catalog: first.catalog, candidates: first.candidates, now: at(1),
    fetcher: secondAPI.fetcher, publishVerified: true });
  assert.deepEqual(secondAPI.checked, waitingApps, 'An unvisited alias cannot restore the failed app to its older queue position');
  assert.equal(second.ok, true);
  assert.deepEqual(second.catalog.events.map(event => event.appid), waitingApps);
});

test('invalid or future attempt timestamps fall back to the original arrival time without freezing a candidate', async () => {
  for (const lastChecked of ['invalid', at(2).toISOString()]) {
    const api = sources({ appids: [100, 101, 102, 103, 104, 105], free: [999] });
    const result = await refreshCatalog({ catalog: emptyCatalog(), candidates: [{ key: 'steam-999', appid: 999,
      firstSeen: at(-2).toISOString(), lastSeen: at(-1).toISOString(), lastChecked }], now: start,
      fetcher: api.fetcher, publishVerified: true });
    assert.equal(result.ok, true);
    assert.equal(api.checked.length, 6);
    assert.ok(api.checked.includes(999), 'The valid old arrival time must still allow an official check');
    assert.deepEqual(result.catalog.events.map(event => event.appid), [999]);
  }
});
