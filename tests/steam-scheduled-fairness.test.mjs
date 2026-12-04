import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshAllStores } from '../src/catalog.mjs';
import { refreshFetcher } from '../src/request-budget.mjs';

const firstTick = Date.parse('2026-12-04T12:07:00Z');
const interval = 15 * 60_000;
const previous = '2026-12-04T09:00:00.000Z';
const deadline = '2026-12-10T12:00:00.000Z';
const trackedIDs = Array.from({length: 25}, (_, index) => 1000 + index);

function startingCatalog() {
  return {checkedAt: previous, stores: {steam: {ok: true, checkedAt: previous}},
    events: trackedIDs.map(appid => ({id: 'tracked-' + appid, appid, store: 'steam', productId: String(appid),
      title: 'Game ' + appid, category: 'keep', start: previous, end: deadline, verifiedAt: previous,
      storeUrl: 'https://store.steampowered.com/app/' + appid + '/'}))};
}

function sources(newAppid, now, budget) {
  const pages = [], requests = [], unexpected = [];
  const fetcher = refreshFetcher(async input => {
    const url = new URL(input);
    requests.push(url.href);
    if (url.host === 'www.gamerpower.com' && url.pathname === '/api/giveaways') return new Response(null, {status: 201});
    if (url.host === 'store.steampowered.com' && url.pathname === '/api/featuredcategories/') {
      return Response.json({specials: {items: [newAppid, trackedIDs[0]].map(id => ({type: 0, id,
        name: 'Game ' + id, discount_percent: 100}))}});
    }
    if (url.host === 'store.steampowered.com') {
      const pageID = Number(url.pathname.match(/^\/app\/(\d+)\/$/)?.[1]);
      if (pageID === newAppid || trackedIDs.includes(pageID)) {
        pages.push(pageID);
        // A new short window arrives each tick so the durable 25-game backlog is stable.
        const endTime = pageID === newAppid ? +now + 10 * 60_000 : Date.parse(deadline);
        const item = {item_type: 0, success: 1, visible: 1, appid: pageID, id: pageID, name: 'Game ' + pageID,
          best_purchase_option: {is_free_to_keep: 1, final_price_in_cents: '0', free_to_keep_ends: endTime / 1000}};
        const props = JSON.stringify({rgPayloads: [{rgStoreItems: [item]}]}).replaceAll('"','&quot;');
        return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + props + '"></div>');
      }
      const id = Number(url.searchParams.get('appids'));
      if (url.pathname === '/api/appdetails' && (id === newAppid || trackedIDs.includes(id))) {
        return Response.json({[id]: {success: true, data: {type: 'game', steam_appid: id, name: 'Game ' + id, is_free: false}}});
      }
    }
    unexpected.push(url.href);
    throw new Error('Unexpected test request ' + url.href);
  }, budget);
  return {fetcher, pages, requests, unexpected};
}

test('scheduled checks publish new Steam discoveries first and reach every tracked app across constrained ticks', async () => {
  let catalog = startingCatalog();
  // A second record for an existing application must not consume a second turn.
  catalog.events.push({...catalog.events[0], id: 'trial-1000', category: 'trial'});
  let candidates = [];
  const checkedIDs = new Set();
  for (let tick = 0; tick < trackedIDs.length; tick++) {
    const now = new Date(firstTick + tick * interval), newAppid = 2000 + tick;
    const upstream = sources(newAppid, now, 6);
    const result = await refreshAllStores({catalog, candidates, now, fetcher: upstream.fetcher,
      store: 'steam', discoverAppIds: [newAppid], publishVerified: true, rotateTracked: true});
    assert.deepEqual(upstream.unexpected, []);
    assert.equal(upstream.requests.length, 6, 'two feeds and two complete US game checks');
    assert.equal(upstream.pages[0], newAppid);
    assert.equal(upstream.pages.length, 2);
    const checked = upstream.pages[1];
    assert.ok(trackedIDs.includes(checked));
    checkedIDs.add(checked);
    assert.equal(result.catalog.events.find(e => e.appid === newAppid)?.verifiedAt, now.toISOString());
    for (const previousEvent of catalog.events.filter(event => event.category === 'keep')) {
      const latest = result.catalog.events.find(event => event.id === previousEvent.id);
      assert.equal(latest.verifiedAt, previousEvent.appid === checked ? now.toISOString() : previousEvent.verifiedAt,
        'only an independently completed official check can renew ' + previousEvent.id);
    }
    catalog = result.catalog;
    candidates = result.candidates;
  }
  assert.deepEqual(checkedIDs, new Set(trackedIDs));
  assert.equal(catalog.events.filter(e => e.appid >= 2000).length, trackedIDs.length);
});

test('manual checks keep the prior order and incomplete scheduled checks leave the old evidence dates intact', async () => {
  const catalog = startingCatalog(), now = new Date(firstTick), newAppid = 2000;
  const manual = sources(newAppid, now, 6);
  const priorOrder = await refreshAllStores({catalog, now, fetcher: manual.fetcher, store: 'steam', publishVerified: true});
  assert.deepEqual(manual.unexpected, []);
  assert.deepEqual(manual.pages, trackedIDs.slice(0, 2));
  assert.equal(priorOrder.catalog.events.some(event => event.appid === newAppid), false);
  const partial = sources(newAppid, now, 5);
  const next = await refreshAllStores({catalog, now, fetcher: partial.fetcher, store: 'steam', publishVerified: true, rotateTracked: true});
  assert.deepEqual(partial.unexpected, []);
  assert.equal(partial.pages.length, 2);
  assert.equal(partial.pages[0], newAppid);
  assert.ok(trackedIDs.includes(partial.pages[1]));
  assert.equal(next.catalog.events.find(e => e.appid === newAppid).verifiedAt, now.toISOString());
  assert.ok(next.catalog.events.filter(e => trackedIDs.includes(e.appid)).every(e => e.verifiedAt === previous));
});
