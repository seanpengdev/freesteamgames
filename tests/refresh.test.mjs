import test from 'node:test';
import assert from 'node:assert/strict';
import { approveSteamOffer, refreshCatalog } from '../src/refresh-core.mjs';

const now = new Date('2026-12-03T10:00:00Z');
const start = '2026-12-02T18:00:00.000Z';
const end = '2026-12-09T18:00:00.000Z';
const epoch = iso => Date.parse(iso) / 1000;
const trial = { id: 'fallout-76-dec', appid: 1151340, category: 'trial', start, end, verifiedAt: start };
const catalog = { checkedAt: start, events: [trial] };
const emptyCatalog = { checkedAt: start, events: [] };
const storeItem = {
  item_type: 0, success: 1, visible: 1, appid: 1151340, id: 1151340, name: 'Fallout 76',
  free_weekend: { start_time: epoch(start), end_time: epoch(end) },
  best_purchase_option: { discount_pct: 80, active_discounts: [{ discount_end_date: epoch('2026-12-16T18:00:00Z') }] }
};
const meta = { steam_appid: 1151340, type: 'game', name: 'Fallout 76', is_free: false };
const json = body => Response.json(body);
function upstream({ item = storeItem, details = meta, gp = [], fail = false } = {}) {
  return async url => {
    if (url.includes('gamerpower.com')) return fail ? new Response('', {status: 503}) : json(gp);
    if (url.includes('featuredcategories')) return json({specials:{items:[]}});
    if (url.includes('appdetails')) return json({ 1151340: { success: true, data: details } });
    const state = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replace(/"/g, '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + state + '"></div>');
  };
}

test('trial deadline comes from the free license even when the sale lasts another week', async () => {
  const result = await refreshCatalog({ catalog, now, fetcher: upstream() });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events[0].end, end);
  assert.equal(result.catalog.events[0].verifiedAt, now.toISOString());
});

test('discount price by itself cannot certify a free game', async () => {
  const item = { ...storeItem, free_weekend: null, best_purchase_option: { discount_pct: 100, final_price_in_cents: '0' } };
  const result = await refreshCatalog({ catalog, now, fetcher: upstream({item}) });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events[0].unconfirmedAt, now.toISOString());
  await assert.rejects(approveSteamOffer({ catalog, appid: 1151340, category:'keep', now, fetcher:upstream({item}) }), /No matching/);
});

test('new verified offers enter review; approving twice preserves the promotion identity', async () => {
  const item = { ...storeItem, free_weekend:null, best_purchase_option: {
    is_free_to_keep:1, final_price_in_cents:'0', free_to_keep_ends:epoch(end) } };
  const fetcher = upstream({item});
  const discovered = await refreshCatalog({ catalog: emptyCatalog, now, fetcher, discoverAppIds:[1151340] });
  assert.equal(discovered.catalog.events.length, 0);
  assert.equal(discovered.candidates[0].proposal.end, end);
  const input = {catalog:emptyCatalog, appid:1151340, category:'keep', now, fetcher};
  const first = await approveSteamOffer(input);
  const second = await approveSteamOffer({...input, catalog:first.catalog, now:new Date('2026-12-04T10:00:00Z')});
  assert.equal(second.catalog.events.length, 1);
  assert.equal(second.event.id, first.event.id);
  assert.equal(second.event.start, first.event.start);
  assert.equal(second.event.startEvidence, 'first-verified');
});

test('third-party keys, DLC and permanently free games are excluded', async () => {
  const gp = [{id:1, type:'Game', platforms:'Steam', title:'Steam Key Giveaway', gamerpower_url:'https://www.gamerpower.com/sample'}];
  const result = await refreshCatalog({catalog:emptyCatalog,now,fetcher:upstream({gp})});
  assert.equal(result.candidates.length, 0);
  for (const details of [{...meta,type:'dlc'}, {...meta,is_free:true}]) {
    await assert.rejects(approveSteamOffer({catalog:emptyCatalog,appid:1151340,category:'trial',now,fetcher:upstream({details})}), /No matching/);
  }
});

test('unreachable sources preserve the entire last-known-good published snapshot', async () => {
  const result = await refreshCatalog({catalog, now, fetcher:upstream({fail:true})});
  assert.equal(result.ok, false);
  assert.equal(result.catalog, catalog);
  assert.equal(result.errors.length, 1);
});

test('publisher-specific records retain the evidence timestamp from their individual review', async () => {
  const special = { ...trial, verificationMethod:'publisher' };
  const result = await refreshCatalog({ catalog:{ ...catalog,events:[special] }, now, fetcher: upstream() });
  assert.equal(result.ok,true);
  assert.equal(result.catalog.events[0].verifiedAt,start);
});

test('recommendation survives a recheck and changes only when an editor supplies a replacement', async () => {
  const categories = [{description:'Online Co-op'}, {description:'Steam Achievements'},
    {description:'Online Co-op'}, {description:'Single-player'}];
  const input = {catalog:emptyCatalog, appid:1151340, category:'trial', now, fetcher:upstream({details:{...meta,categories}})};
  const created = await approveSteamOffer({...input, recommendation:'  Try it with friends.  '});
  assert.equal(created.event.recommendation, 'Try it with friends.');
  assert.deepEqual(created.event.categories, ['Online Co-op','Single-player']);

  const revised = await approveSteamOffer({...input, catalog:created.catalog, recommendation:'Explore Appalachia together.'});
  const rechecked = await refreshCatalog({catalog:revised.catalog,now,fetcher:upstream()});
  const again = await approveSteamOffer({...input, catalog:rechecked.catalog, fetcher:upstream()});
  assert.equal(again.event.recommendation, 'Explore Appalachia together.');
  assert.deepEqual(again.event.categories, ['Online Co-op','Single-player']);
  assert.equal(again.catalog.events.length, 1);

  const freshModes = await refreshCatalog({catalog:again.catalog, now, fetcher:upstream({details:{...meta,categories:[]}})});
  assert.deepEqual(freshModes.catalog.events[0].categories, []);
  assert.equal(freshModes.catalog.events[0].recommendation, again.event.recommendation);
});

test('approval rejects invalid recommendations before looking up the game', async () => {
  const input = {catalog:emptyCatalog, appid:1151340, category:'trial', now,
    fetcher:() => assert.fail('Invalid copy should fail before contacting Steam')};
  for (const recommendation of [null, 3, {}, '  ', 'x'.repeat(301), 'One\ntwo', '<b>Co-op</b>']) {
    await assert.rejects(approveSteamOffer({...input, recommendation}), /plain text/);
  }
});
