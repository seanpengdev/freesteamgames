import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshAllStores } from '../src/catalog.mjs';
import { claimUrl, gamePath, persistGameSlugs } from '../src/games.mjs';
import { statusOf } from '../src/events.mjs';

test('game URLs survive a rename, regrouping by store, and another giveaway of the same product', () => {
  const first = { store:'gog', productId:'12', id:'first', title:'Bread & Fred' };
  const steam = { appid:744, id:'second', title:'Bread and Fred' };
  const other = { appid:745, id:'homonym', title:'Bread and Fred' };
  const catalog = persistGameSlugs({events:[first, steam, other]});
  assert.equal(catalog.events[0].gameSlug, 'bread-and-fred');
  assert.equal(catalog.events[1].gameSlug, 'bread-and-fred');
  assert.notEqual(catalog.events[2].gameSlug, 'bread-and-fred');
  const rerun = { ...first, id:'third', title:'New name' };
  const again = persistGameSlugs({events:[rerun, ...catalog.events.toReversed()]});
  assert.equal(gamePath(again.events[0], again), '/game/bread-and-fred/');
  assert.equal(claimUrl({ ...first, storeUrl:'https://store.epicgames.com/en-US/p/wrong-platform' }), '');
});

test('an official GOG banner can be withdrawn and reverified without losing its URL or first observation', async () => {
  const start = '2026-12-01T01:00:00.000Z';
  const end = '2026-12-06T18:00:00.000Z';
  const section = {sectionType:'GIVEAWAY_SECTION',sectionId:'holiday',visibilityControl:'ALL',isPersonalized:false};
  const data = {endDate:end, product:{id:15, slug:'demo_city',title:'Demo City',productType:'game',price:{baseMoney:{currency:'USD',amount:'14.99'}}}};
  let visible = true;
  let unavailable = false;
  function fetcher(url) {
    if (url.includes('gamerpower.com')) return new Response(null,{status:201});
    if (url.includes('featuredcategories')) return Response.json({specials:{items:[]}});
    if (url.includes('epicgames.com')) return Response.json({data:{Catalog:{searchStore:{elements:[]}}}});
    if (unavailable) return new Response(null, {status:503});
    if (url.includes('/sections/holiday')) return Response.json({properties:data});
    if (url.includes('sections.gog.com')) return Response.json({config:{pageUrl:'/'}, sections:[visible ? section : {sectionType:'HERO'}]});
    if (url.includes('/products/15')) return Response.json({id:15, slug:'demo_city', game_type:'game',is_installable:true});
    throw new Error('Unexpected source');
  }
  const first = await refreshAllStores({catalog:{events:[]}, now:start, fetcher});
  assert.ok(first.ok);
  const initial = first.catalog.events[0];
  assert.equal(initial.start, start);
  assert.equal(initial.gameSlug, 'demo-city');
  unavailable = true;
  const partial = await refreshAllStores({catalog:first.catalog, now:'2026-12-02T01:00:00Z', fetcher});
  assert.equal(partial.ok, false);
  assert.equal(partial.catalog.stores.gog.checkedAt, start);
  assert.equal(partial.catalog.stores.epic.ok,true);
  assert.deepEqual(partial.catalog.events,[initial]);
  visible = false;
  unavailable = false;
  const removed = await refreshAllStores({catalog:partial.catalog, now:'2026-12-03T02:00:00Z', fetcher});
  assert.equal(statusOf(removed.catalog.events[0], '2026-12-03T03:00:00Z'), 'unconfirmed');
  visible = true;
  const restored = await refreshAllStores({catalog:removed.catalog, now:'2026-12-03T04:00:00Z', fetcher});
  assert.equal(restored.catalog.events.length,1);
  assert.equal(restored.catalog.events[0].start,start);
  assert.equal(restored.catalog.events[0].gameSlug,initial.gameSlug);
  assert.equal(statusOf(restored.catalog.events[0], '2026-12-03T05:00:00Z'),'active');
});
