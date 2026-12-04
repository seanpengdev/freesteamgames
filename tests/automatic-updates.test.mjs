import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';

// All ticks and page reads use this one bundle. Only the mocked store responses change.
const bundle = await build({ entryPoints: ['src/worker.mjs'], bundle: true, write: false, format: 'esm',
  platform: 'browser', loader: { '.sql': 'text' }, plugins: [{ name: 'test-assets', setup(builder) {
    builder.onResolve({filter: /^dropweek:assets$/}, () => ({path: 'assets', namespace: 'test'}));
    builder.onLoad({filter: /.*/, namespace: 'test'}, () => ({contents: 'export default {}'}));
  } }] });
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const origin = 'https://tracker.test';
const firstTick = Date.parse('2026-12-04T12:07:00Z');
const quarterHour = 15 * 60_000;
const start = '2026-12-03T16:00:00.000Z';
const end = '2026-12-10T16:00:00.000Z';
const stores = ['steam', 'epic', 'gog'];
const hiddenLead = { id: 87099, title: 'Unconfirmed Private Lead', type: 'Game', status: 'Active',
  platforms: 'PC, Epic Games Store', end_date: '2026-12-11 08:00:00',
  gamerpower_url: 'https://www.gamerpower.com/unconfirmed-private-lead',
  open_giveaway_url: 'https://store.epicgames.com/en-US/p/unconfirmed-private-lead' };

function epicGame(number) {
  return { title: 'Epic Release ' + number, namespace: 'namespace' + number, id: 'offer' + number,
    offerType: 'BASE_GAME', status: 'ACTIVE', isCodeRedemptionOnly: false, tags: [{id: '9547'}],
    categories: [{path: 'games/edition/base'}], offerMappings: [{pageType: 'productHome', pageSlug: 'epic-release-' + number}],
    price: {totalPrice: {originalPrice: 1999, discountPrice: 0, voucherDiscount: 0, currencyCode: 'USD'}},
    promotions: {promotionalOffers: [{promotionalOffers: [{startDate: start, endDate: end,
      discountSetting: {discountType: 'PERCENTAGE', discountPercentage: 0}}]}]} };
}

function upstream(t) {
  const state = { count: 1, steamLeadFailure: false, epicDiscoveryCalls: 0, requests: 0 };
  const unexpected = [];
  t.after(() => assert.deepEqual(unexpected, [], 'all upstream requests must be accounted for even if a reader catches the error'));
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input), route = url.host + url.pathname;
    const releases = Array.from({length: state.count}, (_, index) => index + 1);
    state.requests++;
    if (!options?.method || options.method === 'GET') {
      if (route === 'www.gamerpower.com/api/giveaways' && url.searchParams.get('type') === 'game') {
        if (url.searchParams.get('platform') === 'steam') return new Response(null, {status: state.steamLeadFailure ? 503 : 201});
        if (url.searchParams.get('platform') === 'epic-games-store') {
          state.epicDiscoveryCalls++;
          return Response.json([hiddenLead]);
        }
      }
      if (route === 'store-site-backend-static.ak.epicgames.com/freeGamesPromotions' && url.searchParams.get('country') === 'US') {
        return Response.json({data: {Catalog: {searchStore: {elements: releases.map(epicGame)}}}});
      }
      if (route === 'store.steampowered.com/api/featuredcategories/' && url.searchParams.get('cc') === 'US') {
        return Response.json({specials: {items: releases.map(number => ({id: 40000 + number,
          name: 'Steam Release ' + number, type: 0, discount_percent: 100}))}});
      }
      for (const number of releases) {
        const appid = 40000 + number, title = 'Steam Release ' + number;
        if (route === 'store.steampowered.com/app/' + appid + '/' && url.searchParams.get('cc') === 'US') {
          const item = {item_type: 0, success: 1, visible: 1, appid, id: appid, name: title,
            best_purchase_option: {is_free_to_keep: 1, final_price_in_cents: '0', free_to_keep_ends: Date.parse(end) / 1000}};
          const props = JSON.stringify({rgPayloads: [{rgStoreItems: [item]}]}).replaceAll('"', '&quot;');
          return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + props + '"></div>');
        }
        if (route === 'store.steampowered.com/api/appdetails' && url.searchParams.get('appids') === String(appid) && url.searchParams.get('cc') === 'US') {
          return Response.json({[appid]: {success: true, data: {type: 'game', steam_appid: appid, name: title, is_free: false}}});
        }
        if (route === 'api.steampowered.com/IUserReviewsService/GetAppReviews/v1/' && JSON.parse(url.searchParams.get('input_json'))?.appid === appid) {
          return Response.json({response: {query_summary: {total_positive: 3, total_negative: 1, total_reviews: 4}}});
        }
        if (route === 'sections.gog.com/v1/pages/2f/sections/promo-' + number && url.searchParams.get('countryCode') === 'US') {
          return Response.json({properties: {endDate: end, product: {productType: 'game', id: 50000 + number,
            slug: 'gog_release_' + number, title: 'GOG Release ' + number, price: {baseMoney: {amount: '9.99', currency: 'USD'}}}}});
        }
        if (route === 'api.gog.com/products/' + (50000 + number)) return Response.json({id: 50000 + number,
          slug: 'gog_release_' + number, game_type: 'game', is_installable: true});
      }
      if (route === 'sections.gog.com/v1/pages/2f' && url.searchParams.get('countryCode') === 'US') {
        return Response.json({config: {pageUrl: '/'}, sections: releases.map(number => ({sectionType: 'GIVEAWAY_SECTION',
          sectionId: 'promo-' + number, visibilityControl: 'ALL', isPersonalized: false}))});
      }
    }
    unexpected.push((options?.method || 'GET') + ' ' + url.href);
    throw new Error('Unexpected upstream request: ' + unexpected.at(-1));
  });
  return state;
}

function environment(t) {
  t.mock.timers.enable({apis: ['Date'], now: firstTick});
  t.mock.method(console, 'info', () => {});
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  for (const migration of ['0000_tracker.sql','0001_activity_breakdowns.sql']) sql.exec(readFileSync('drizzle/' + migration, 'utf8'));
  sql.prepare('INSERT INTO tracker_state (id, snapshot, last_attempt) VALUES(1, ?, ?)').run(
    JSON.stringify({events: [], stores: {}}), start);
  const env = {DROPWEEK_WRITE_KEY: 'operator-key', DB: {prepare(query) {
    const statement = sql.prepare(query);
    const bind = (...values) => ({bind, first: () => statement.get(...values), all: () => ({results: statement.all(...values)}),
      run: () => ({meta: statement.run(...values)})});
    return bind();
  }}};
  const sources = upstream(t);
  return {sources, saved: () => sql.prepare('SELECT revision, snapshot FROM tracker_state WHERE id=1').get(),
    tick(time) {
      t.mock.timers.setTime(time);
      return worker.scheduled({scheduledTime: time}, env);
    },
    async read(path, privateStatus = false) {
      const headers = {DNT: '1'};
      if (privateStatus) headers['X-Dropweek-Key'] = env.DROPWEEK_WRITE_KEY;
      const tasks = [];
      const response = await worker.fetch(new Request(origin + path, {headers}), env, {waitUntil: task => tasks.push(task)});
      await Promise.all(tasks);
      return response;
    }};
}

test('two scheduled ticks fifteen minutes apart publish six distinct verified games through the running Worker', async t => {
  const site = environment(t);
  for (const number of [1, 2]) {
    const time = firstTick + (number - 1) * quarterHour;
    if (number === 2) for (const store of stores) assert.equal((await site.read('/game/' + store + '-release-2/')).status, 404);
    site.sources.count = number;
    await site.tick(time);
    const saved = site.saved();
    assert.equal(saved.revision, number);
    const events = JSON.parse(saved.snapshot).events;
    assert.equal(events.length, number * stores.length);
    assert.equal(new Set(events.map(event => event.id)).size, events.length);
    const home = await (await site.read('/')).text();
    assert.ok(home.includes('name="next-change" content="' + new Date(time + 5 * 60_000).toISOString() + '"'));
    const rss = await (await site.read('/giveaways.xml')).text();
    const sitemap = await (await site.read('/sitemap.xml')).text();
    for (const event of events) {
      const path = '/game/' + event.gameSlug + '/';
      assert.equal(event.verifiedAt, new Date(time).toISOString());
      assert.ok(home.includes('href="' + path + '"'), path);
      assert.ok(rss.includes('<link>' + origin + path + '</link>'), path);
      assert.ok(sitemap.includes('<loc>' + origin + path + '</loc>'), path);
      const detail = await site.read(path);
      assert.equal(detail.status, 200);
      const html = await detail.text();
      assert.ok(html.includes('<h1>' + event.title + '</h1>'));
      const href = html.match(/href="([^"]+)" data-offer-action="claim"/)?.[1];
      assert.equal(href?.replaceAll('&amp;', '&'), event.claimUrl || event.storeUrl, path);
    }
    for (const store of stores) assert.equal(events.filter(e => e.store === store).length, number);
    const requests = site.sources.requests;
    await site.tick(time);
    assert.equal(site.sources.requests, requests);
    assert.deepEqual(site.saved(), saved);
  }
});

test('a Steam discovery feed failure records the failed tick and still publishes a newly verified official Steam giveaway', async t => {
  const site = environment(t);
  await site.tick(firstTick);
  site.sources.count = 2;
  site.sources.steamLeadFailure = true;
  await assert.rejects(site.tick(firstTick + quarterHour), /refresh failed: steam/i);
  const saved = JSON.parse(site.saved().snapshot);
  assert.equal(saved.stores.steam.ok, false);
  assert.equal(saved.stores.steam.checkedAt, new Date(firstTick).toISOString());
  const fresh = saved.events.find(event => event.gameSlug === 'steam-release-2');
  assert.equal(fresh?.verifiedAt, new Date(firstTick + quarterHour).toISOString());
  for (const path of ['/steam/', '/game/steam-release-2/', '/giveaways.xml?store=steam']) {
    assert.ok((await (await site.read(path)).text()).includes('Steam Release 2'), path);
  }
});

test('Epic discovery is private and runs hourly while official offers refresh every fifteen minutes', async t => {
  const site = environment(t);
  await site.tick(firstTick);
  assert.equal(site.sources.epicDiscoveryCalls, 1);
  const savedDiscovery = JSON.parse(site.saved().snapshot).discovery.epic;
  assert.equal(savedDiscovery.ok, true);
  assert.equal(savedDiscovery.checkedAt, new Date(firstTick).toISOString());
  assert.equal(savedDiscovery.candidates.length, 1);
  assert.equal(savedDiscovery.candidates[0].title, hiddenLead.title);
  assert.equal(savedDiscovery.candidates[0].reportedEnd.verified, false);
  assert.equal((await site.read('/ops/status')).status, 401);
  const privateStatus = await site.read('/ops/status', true);
  assert.equal(privateStatus.status, 200);
  assert.ok((await privateStatus.json()).discovery.epic.candidates.some(lead => lead.title === hiddenLead.title));
  for (const path of ['/api/catalog','/','/epic/','/archive/','/giveaways.xml','/sitemap.xml']) {
    const response = await site.read(path);
    assert.equal(response.status, 200);
    const body = await response.text();
    assert.doesNotMatch(body, /unconfirmed.private.lead|gamerpower-87099|resolvedURLs/i, path);
    if (path === '/api/catalog') assert.equal(Object.hasOwn(JSON.parse(body), 'discovery'), false);
  }
  assert.equal((await site.read('/game/unconfirmed-private-lead/')).status, 404);
  await site.tick(firstTick + quarterHour);
  assert.equal(site.sources.epicDiscoveryCalls, 1);
  assert.deepEqual(JSON.parse(site.saved().snapshot).discovery.epic, savedDiscovery);
  await site.tick(firstTick + 4 * quarterHour);
  assert.equal(site.sources.epicDiscoveryCalls, 2);
});
