import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshCatalog } from '../src/refresh-core.mjs';

const previous = '2026-12-03T18:00:00.000Z';
const now = new Date('2026-12-04T12:00:00.000Z');
const deadline = '2026-12-07T18:00:00.000Z';
const seconds = value => Date.parse(value) / 1000;
const emptyCatalog = () => ({ checkedAt: previous, events: [] });
const candidate = (appid, overrides = {}) => ({ key: 'steam-' + appid, appid, title: 'Game ' + appid,
  firstSeen: previous, lastSeen: previous, ...overrides });
const keep = appid => ({ item_type: 0, success: 1, visible: 1, appid, id: appid, name: 'Game ' + appid,
  best_purchase_option: { is_free_to_keep: 1, final_price_in_cents: '0', original_price_in_cents: '1499',
    included_game_count: 1, free_to_keep_ends: seconds(deadline) } });
const tracked = (appid, overrides = {}) => ({ id: 'old-' + appid, appid, title: 'Game ' + appid,
  category: 'keep', start: previous, end: deadline, verifiedAt: previous, ...overrides });

function upstream({ apps, featured = [], failedFeed, redirects = {} }) {
  const calls = [];
  return { calls, fetcher: async (value, options = {}) => {
    const url = new URL(value);
    calls.push({ url: url.href, options });
    if (Object.hasOwn(redirects, url.href)) return redirects[url.href]();
    if (url.hostname === 'www.gamerpower.com') {
      return failedFeed === 'gamerpower' ? new Response(null, { status: 503 }) : Response.json([]);
    }
    assert.equal(url.hostname, 'store.steampowered.com');
    if (url.pathname.includes('featuredcategories')) {
      return failedFeed === 'featured' ? new Response(null, { status: 503 }) :
        Response.json({ specials: { items: featured.map(appid => ({ type: 0, id: appid, discount_percent: 100 })) } });
    }
    assert.equal(url.searchParams.get('cc'), 'US');
    assert.equal(url.searchParams.get('l'), 'english');
    const appid = Number(url.searchParams.get('appids') || url.pathname.match(/^\/app\/(\d+)\//)?.[1]);
    assert.ok(Object.hasOwn(apps, appid), 'Unexpected app request: ' + appid);
    const app = apps[appid];
    if (url.pathname.includes('appdetails')) {
      if (app.metadataStatus) return new Response(null, { status: app.metadataStatus });
      return Response.json({ [appid]: { success: true, data: {
        steam_appid: appid, type: 'game', name: 'Game ' + appid, is_free: false, ...app.details
      } } });
    }
    if (app.pageStatus) return new Response(null, { status: app.pageStatus,
      ...(app.pageStatus === 302 ? { headers: { Location: 'https://store.steampowered.com/agecheck/app/' + appid + '/' } } : {}) });
    const item = { ...keep(appid), ...app.item };
    const state = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replaceAll('"', '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + state + '"></div>');
  } };
}

test('a new officially verified keep publishes independently of either discovery feed failure', async () => {
  for (const failedFeed of ['gamerpower', 'featured']) {
    const catalog = emptyCatalog();
    const api = upstream({ apps: { 101: {} }, featured: [101], failedFeed });
    const result = await refreshCatalog({ catalog, candidates: [candidate(101), candidate(101, { key: 'gp-alias' })],
      now, fetcher: api.fetcher, publishVerified: true });
    assert.equal(result.ok, false);
    assert.equal(result.errors.length, 1);
    assert.equal(result.catalog.checkedAt, previous);
    assert.equal(result.catalog.events.length, 1);
    assert.equal(result.catalog.events[0].category, 'keep');
    assert.equal(result.catalog.events[0].verifiedAt, now.toISOString());
    assert.equal(result.catalog.events[0].end, deadline);
    assert.equal(result.candidates.length, 0, 'Both source aliases are removed only after publication');
    assert.equal(api.calls.filter(x => x.url.includes('/app/101/')).length, 1);
    assert.deepEqual(catalog, emptyCatalog());
  }
});

test('failed official page, metadata or identity checks cannot renew old evidence or block another new keep', async () => {
  for (const failingApp of [{ pageStatus: 403 }, { pageStatus: 302 }, { metadataStatus: 503 },
    { details: { steam_appid: 999 } }]) {
    const old = tracked(202);
    const catalog = { checkedAt: previous, events: [old] };
    const api = upstream({ apps: { 101: {}, 202: failingApp }, featured: [101] });
    const result = await refreshCatalog({ catalog, now, fetcher: api.fetcher, publishVerified: true });
    assert.equal(result.ok, false);
    assert.equal(result.catalog.checkedAt, previous);
    assert.equal(result.catalog.events.find(e => e.appid === 202), old);
    assert.equal(result.catalog.events.find(e => e.appid === 101).verifiedAt, now.toISOString());
    assert.equal(result.catalog.events.length, 2);
    assert.ok(result.errors.some(message => message.startsWith('App 202:')));
    assert.equal(api.calls.some(call => call.url.includes('/agecheck/')), false);
    if (failingApp.pageStatus) assert.equal(api.calls.some(call => call.url.includes('appids=202')), false);
  }
});

test('ordinary Steam requests cannot assert an age or follow an age-check redirect', async () => {
  const api = upstream({ apps: { 101: {} }, featured: [101] });
  const result = await refreshCatalog({ catalog: emptyCatalog(), now, fetcher: api.fetcher, publishVerified: true });
  assert.equal(result.ok, true);
  assert.ok(api.calls.some(call => call.url.includes('/app/101/')));
  assert.ok(api.calls.some(call => call.url.includes('appdetails')));
  for (const call of api.calls) {
    assert.equal(call.options.redirect, 'error');
    assert.equal(new Headers(call.options.headers).has('cookie'), false);
  }
});

test('saved proposals are never published when their own fresh official check fails', async () => {
  const staleProposal = { ...tracked(202), verifiedAt: now.toISOString() };
  const queue = [candidate(101), candidate(202, { proposal: staleProposal })];
  const api = upstream({ apps: { 101: {}, 202: { metadataStatus: 503 } } });
  const result = await refreshCatalog({ catalog: emptyCatalog(), candidates: queue, now,
    fetcher: api.fetcher, publishVerified: true });
  assert.equal(result.ok, false);
  assert.deepEqual(result.catalog.events.map(e => e.appid), [101]);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].appid, 202);
  assert.deepEqual(result.candidates[0].proposal, staleProposal);
  assert.equal(result.catalog.checkedAt, previous);
  assert.equal(queue[0].lastChecked, undefined, 'Input queue remains unchanged');
});

test('publication remains opt-in while an independent verified candidate can await review', async () => {
  const catalog = emptyCatalog();
  const api = upstream({ apps: { 101: {} }, featured: [101], failedFeed: 'gamerpower' });
  const result = await refreshCatalog({ catalog, now, fetcher: api.fetcher });
  assert.equal(result.ok, false);
  assert.equal(result.catalog, catalog);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].proposal.category, 'keep');
  assert.equal(result.candidates[0].proposal.verifiedAt, now.toISOString());
});

test('publisher evidence and ended history stay separate from a new official window with a colliding ID', async () => {
  const publisher = tracked(101, { id: 'publisher-101', verificationMethod: 'publisher',
    offerType: 'free-before-paid', claimInstructions: 'Publisher-specific terms.' });
  const history = tracked(101, { id: 'steam-101-keep-2026-12-04', end: '2026-12-04T11:00:00.000Z' });
  const catalog = { checkedAt: previous, events: [publisher, history] };
  const api = upstream({ apps: { 101: {} }, featured: [101], failedFeed: 'gamerpower' });
  const first = await refreshCatalog({ catalog, now, fetcher: api.fetcher, publishVerified: true });
  assert.equal(first.ok, false);
  assert.equal(first.catalog.events[0], publisher);
  assert.equal(first.catalog.events[1], history);
  assert.equal(first.catalog.events.length, 3);
  const added = first.catalog.events[2];
  assert.equal(added.id, 'steam-101-keep-2026-12-04-store-1');
  assert.equal(added.verificationMethod, undefined);
  assert.equal(added.claimInstructions, undefined);
  const again = await refreshCatalog({ catalog: first.catalog, now: new Date(now.getTime() + 15 * 60_000),
    fetcher: api.fetcher, publishVerified: true });
  assert.equal(again.ok, false);
  assert.equal(again.catalog.events.length, 3);
  assert.equal(again.catalog.events[0], publisher);
  assert.equal(again.catalog.events[1], history);
  assert.equal(again.catalog.events[2].id, added.id);
  assert.equal(again.catalog.events[2].start, added.start);
  assert.equal(again.catalog.checkedAt, previous);
});

test('free-to-play, DLC and conditional offers never become keeps; a verified trial keeps its own category', async () => {
  const trialWindow = { start_time: seconds(previous), end_time: seconds(deadline) };
  const api = upstream({ failedFeed: 'gamerpower', featured: [101, 202, 303, 404, 505, 606], apps: {
    101: {},
    202: { item: { best_purchase_option: null }, details: { is_free: true } },
    303: { details: { type: 'dlc', fullgame: { appid: '999' } } },
    404: { item: { best_purchase_option: null, free_weekend: trialWindow } },
    505: { item: { best_purchase_option: { ...keep(505).best_purchase_option, free_with_master_sub_appid: 999 } } },
    606: { item: { unvailable_for_country_restriction: 1 } }
  } });
  const result = await refreshCatalog({ catalog: emptyCatalog(), now, fetcher: api.fetcher, publishVerified: true });
  assert.equal(result.ok, false);
  assert.deepEqual(result.catalog.events.map(e => [e.appid, e.category]), [[101, 'keep'], [404, 'trial']]);
  assert.equal(result.catalog.events[1].start, previous);
  assert.equal(result.catalog.events[1].end, deadline);
  assert.equal(result.catalog.checkedAt, previous);
});

test('an unrelated redirect failure retains its lead without suppressing an officially verified keep', async () => {
  const openURL = 'https://www.gamerpower.com/open/unresolved-game';
  const api = upstream({ apps: { 101: {} }, redirects: { [openURL]: () => new Response(null, { status: 503 }) } });
  const result = await refreshCatalog({ catalog: emptyCatalog(), now, fetcher: api.fetcher, publishVerified: true,
    candidates: [candidate(null, { key: 'unresolved', openURL }), candidate(101)] });
  assert.equal(result.ok, false);
  assert.deepEqual(result.catalog.events.map(e => e.appid), [101]);
  assert.deepEqual(result.candidates.map(e => e.key), ['unresolved']);
  const redirect = api.calls.find(call => call.url === openURL);
  assert.equal(redirect.options.method, 'HEAD');
  assert.equal(redirect.options.redirect, 'manual');
});
