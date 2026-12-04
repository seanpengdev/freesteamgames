import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshAllStores } from '../src/catalog.mjs';
import { claimUrl, gamePath, persistGameSlugs } from '../src/games.mjs';
import { statusOf } from '../src/events.mjs';
import { renderHome, renderGame } from '../src/render.mjs';
import { applyEpicReview } from '../src/epic-review.mjs';

test('Epic reveal schedules update with their feed and retain their original observation during failure',async()=>{
  const stamp='2026-12-04T12:00:00.000Z';
  let mode='present';
  const placeholder={id:'reveal1',namespace:'namespace1',offerType:'OTHERS',status:'ACTIVE',isCodeRedemptionOnly:true,
    categories:[{path:'freegames/vaulted'}],tags:[],productSlug:'[]',
    price:{totalPrice:{currencyCode:'USD',originalPrice:0,discountPrice:0,voucherDiscount:0}},
    promotions:{upcomingPromotionalOffers:[{promotionalOffers:[{startDate:'2026-12-10T16:00:00.000Z',
      endDate:'2026-12-17T16:00:00.000Z',discountSetting:{discountType:'PERCENTAGE',discountPercentage:0}}]}]}};
  const fetcher=async url=>{
    if(url.includes('gamerpower.com'))return Response.json([]);
    if(url.includes('featuredcategories'))return Response.json({specials:{items:[]}});
    if(url.includes('sections.gog.com'))return Response.json({config:{pageUrl:'/'},sections:[{sectionType:'HERO'}]});
    if(url.includes('epicgames.com'))return mode==='failure' ? new Response(null,{status:503}) :
      Response.json({data:{Catalog:{searchStore:{elements:mode==='present' ? [placeholder] : []}}}});
    throw new Error('Unexpected request');
  };
  const first=await refreshAllStores({catalog:{events:[]},now:stamp,fetcher});
  assert.equal(first.ok,true);assert.equal(first.catalog.announcements.epic.length,1);
  assert.deepEqual(first.catalog.events,[]);
  mode='failure';
  const failed=await refreshAllStores({catalog:first.catalog,now:'2026-12-04T13:00:00.000Z',fetcher});
  assert.equal(failed.ok,false);assert.deepEqual(failed.catalog.announcements,first.catalog.announcements);
  assert.equal(failed.catalog.announcements.epic[0].verifiedAt,stamp);
  mode='empty';
  const cleared=await refreshAllStores({catalog:failed.catalog,now:'2026-12-04T14:00:00.000Z',fetcher});
  assert.equal(cleared.ok,true);assert.deepEqual(cleared.catalog.announcements.epic,[]);
});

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
  initial.requirements={minimum:[{platform:'windows',memory:'4 GB RAM'}],sourceUrl:initial.storeUrl,observedAt:start};
  assert.equal(initial.start, start);
  assert.equal(initial.gameSlug, 'demo-city');
  unavailable = true;
  const partial = await refreshAllStores({catalog:first.catalog, now:'2026-12-02T01:00:00Z', fetcher});
  assert.equal(partial.ok, false);
  assert.equal(partial.catalog.stores.gog.checkedAt, start);
  assert.equal(partial.catalog.stores.gog.consecutiveFailures,1);
  assert.equal(partial.catalog.stores.gog.failedSince,'2026-12-02T01:00:00.000Z');
  assert.deepEqual(partial.catalog.stores.gog.lastErrors,['GOG returned HTTP 503']);
  assert.equal(partial.catalog.stores.epic.ok,true);
  assert.equal(partial.catalog.stores.epic.consecutiveFailures,0);
  assert.deepEqual(partial.catalog.events,[initial]);
  const repeated = await refreshAllStores({catalog:partial.catalog, now:'2026-12-02T02:00:00Z', fetcher});
  assert.equal(repeated.catalog.stores.gog.consecutiveFailures,2);
  assert.equal(repeated.catalog.stores.gog.failedSince,partial.catalog.stores.gog.failedSince);
  assert.equal(repeated.catalog.stores.gog.checkedAt,start);
  assert.equal(repeated.catalog.stores.gog.attemptedAt,'2026-12-02T02:00:00.000Z');
  assert.equal(repeated.catalog.stores.epic.checkedAt,'2026-12-02T02:00:00.000Z');
  visible = false;
  unavailable = false;
  const removed = await refreshAllStores({catalog:repeated.catalog, now:'2026-12-03T02:00:00Z', fetcher});
  assert.equal(removed.catalog.stores.gog.consecutiveFailures,0);
  assert.equal(removed.catalog.stores.gog.failedSince,null);
  assert.deepEqual(removed.catalog.stores.gog.lastErrors,[]);
  assert.equal(statusOf(removed.catalog.events[0], '2026-12-03T03:00:00Z'), 'unconfirmed');
  const checked=new Date('2026-12-03T03:00:00Z');
  const empty=renderHome(removed.catalog,checked,'https://dropweek.example','gog');
  assert.match(empty,/No verified GOG giveaways to claim right now/);
  assert.doesNotMatch(empty,/awaiting a fresh check|data-offer-action="claim"/i);
  assert.match(empty,/Awaiting confirmation/);
  const detail=renderGame(removed.catalog,checked,'https://dropweek.example',initial.gameSlug);
  assert.match(detail,/Giveaway Status &amp; History/);
  assert.doesNotMatch(detail,/fresh store check|availability needs a fresh check|Giveaway ended|data-offer-action="claim"|data-claim-guide=/);
  assert.match(detail,/Official source/);
  visible = true;
  const restored = await refreshAllStores({catalog:removed.catalog, now:'2026-12-03T04:00:00Z', fetcher});
  assert.equal(restored.catalog.events.length,1);
  assert.equal(restored.catalog.events[0].start,start);
  assert.equal(restored.catalog.events[0].gameSlug,initial.gameSlug);
  assert.equal(statusOf(restored.catalog.events[0], '2026-12-03T05:00:00Z'),'active');
  assert.deepEqual(restored.catalog.events[0].requirements,initial.requirements);
  restored.catalog.events[0].requirements=null;
  const cleared=await refreshAllStores({catalog:restored.catalog,now:'2026-12-03T05:00:00Z',fetcher});
  assert.equal(cleared.catalog.events[0].requirements,null);
});

test('optional review failures preserve their own snapshot while all giveaway sources remain healthy',async()=>{
  const now=new Date('2026-12-04T12:00:00Z');
  const previous='2026-12-04T11:00:00Z',end='2026-12-05T12:00:00Z';
  const event={id:'keep-123',store:'steam',appid:123,productId:'123',title:'Example',category:'keep',start:previous,end,
    verifiedAt:previous,storeUrl:'https://store.steampowered.com/app/123/'};
  const snapshot={appid:123,scope:'steam-purchases-all-languages',positive:4,negative:1,total:5,
    observedAt:'2026-12-03T23:00:00Z',attemptedAt:'2026-12-03T23:00:00Z'};
  let reviewCalls=0;
  const fetcher=async url=>{
    if(url.includes('IUserReviewsService')){reviewCalls++;return new Response(null,{status:503});}
    if(url.includes('gamerpower.com'))return new Response(null,{status:201});
    if(url.includes('featuredcategories'))return Response.json({specials:{items:[]}});
    if(url.includes('epicgames.com'))return Response.json({data:{Catalog:{searchStore:{elements:[]}}}});
    if(url.includes('sections.gog.com'))return Response.json({config:{pageUrl:'/'},sections:[{sectionType:'HERO'}]});
    if(url.includes('appdetails'))return Response.json({123:{success:true,data:{steam_appid:123,type:'game',name:'Example',is_free:false}}});
    const item={item_type:0,success:1,visible:1,appid:123,id:123,name:'Example',
      best_purchase_option:{is_free_to_keep:1,final_price_in_cents:0,free_to_keep_ends:Date.parse(end)/1000}};
    const props=JSON.stringify({rgPayloads:[{rgStoreItems:[item]}]}).replaceAll('"','&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="'+props+'"></div>');
  };
  const result=await refreshAllStores({catalog:{events:[event],checkedAt:previous,playerReviews:{123:snapshot}},now,fetcher});
  assert.equal(reviewCalls,1);assert.equal(result.ok,true);assert.deepEqual(result.errors,[]);
  assert.ok(Object.values(result.catalog.stores).every(source=>source.ok&&source.checkedAt===now.toISOString()));
  assert.equal(result.catalog.events[0].verifiedAt,now.toISOString());
  assert.equal(Date.parse(result.catalog.events[0].end),Date.parse(end));
  assert.equal(Date.parse(result.catalog.playerReviews['123'].observedAt),Date.parse(snapshot.observedAt));
  assert.equal(result.catalog.playerReviews['123'].attemptedAt,now.toISOString());
  assert.equal(result.catalog.playerReviews['123'].positive,4);
  assert.match(renderHome(result.catalog,now),/Claim on Steam/);
});

test('partial Steam refreshes persist successful app checks and withdrawals while failed app evidence stays unchanged',async()=>{
  const previous='2026-12-03T12:00:00.000Z';
  const now=new Date('2026-12-03T13:00:00Z');
  const end='2026-12-05T12:00:00.000Z';
  const events=[123,456,789].map(appid=>({id:'known-'+appid,store:'steam',appid,title:'Game '+appid,category:'keep',
    start:'2026-12-01T12:00:00.000Z',end,verifiedAt:previous,storeUrl:'https://store.steampowered.com/app/'+appid+'/'}));
  const stores=Object.fromEntries(['steam','epic','gog'].map(store=>[store,{ok:true,checkedAt:previous,attemptedAt:previous}]));
  const initial={events,stores,checkedAt:previous};
  let failed=true;
  const fetcher=async url=>{
    if(url.includes('gamerpower.com')) return new Response(null,{status:failed ? 503 : 201});
    if(url.includes('featuredcategories')) return Response.json({specials:{items:[]}});
    if(url.includes('epicgames.com')) return Response.json({data:{Catalog:{searchStore:{elements:[]}}}});
    if(url.includes('sections.gog.com')) return Response.json({config:{pageUrl:'/'},sections:[{sectionType:'HERO'}]});
    const appid=Number(new URL(url).searchParams.get('appids') || new URL(url).pathname.split('/')[2]);
    if(appid===789 && failed) return new Response(null,{status:503});
    if(url.includes('appdetails')) return Response.json({[appid]:{success:true,data:{steam_appid:appid,name:'Game '+appid,type:'game',is_free:false}}});
    const item={item_type:0,success:1,visible:1,id:appid,appid,name:'Game '+appid,
      best_purchase_option:appid===123 && failed ? {final_price_in_cents:1499} :
        {is_free_to_keep:1,final_price_in_cents:0,free_to_keep_ends:Date.parse(end)/1000}};
    const props=JSON.stringify({rgPayloads:[{rgStoreItems:[item]}]}).replaceAll('"','&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="'+props+'"></div>');
  };
  const partial=await refreshAllStores({catalog:initial,now,fetcher,publishVerified:true});
  const byId=id=>partial.catalog.events.find(event=>event.appid===id);
  assert.equal(partial.ok,false);
  assert.equal(partial.catalog.checkedAt,previous);
  assert.equal(partial.catalog.stores.steam.ok,false);
  assert.equal(partial.catalog.stores.steam.checkedAt,previous);
  assert.equal(partial.catalog.stores.steam.lastErrors.length,2);
  assert.equal(partial.catalog.stores.epic.checkedAt,now.toISOString());
  assert.equal(byId(123).unconfirmedAt,now.toISOString());
  assert.equal(byId(123).verifiedAt,previous);
  assert.equal(byId(456).verifiedAt,now.toISOString());
  assert.equal(byId(456).unconfirmedAt,undefined);
  assert.equal(byId(789).verifiedAt,previous);
  assert.equal(byId(789).unconfirmedAt,undefined);
  const home=renderHome(partial.catalog,now,'https://dropweek.example');
  assert.doesNotMatch(home,/data-event-id="known-123"/);
  assert.match(home,/data-event-id="known-456"/);
  assert.match(home,/Awaiting a fresh check from Steam/);
  assert.deepEqual(initial.events,events);
  assert.ok(initial.events.every(event=>!event.unconfirmedAt && event.verifiedAt===previous));
  failed=false;
  const recovered=await refreshAllStores({catalog:partial.catalog,now:new Date(+now+3600000),fetcher,publishVerified:true});
  assert.equal(recovered.ok,true);
  assert.equal(recovered.catalog.stores.steam.consecutiveFailures,0);
  assert.deepEqual(recovered.catalog.events.map(event=>event.id),events.map(event=>event.id));
  assert.ok(recovered.catalog.events.every(event=>!event.unconfirmedAt && event.verifiedAt==='2026-12-03T14:00:00.000Z'));
});

test('missing Epic prices preserve previous evidence while an explicit paid price withdraws the giveaway',async()=>{
  const now=new Date('2026-12-03T12:00:00Z');
  const normalPrice={originalPrice:1499,discountPrice:0,voucherDiscount:0,currencyCode:'USD'};
  let price={...normalPrice};
  const fetcher=async url=>{
    if(url.includes('gamerpower.com')) return new Response(null,{status:201});
    if(url.includes('featuredcategories')) return Response.json({specials:{items:[]}});
    if(url.includes('sections.gog.com')) return Response.json({config:{pageUrl:'/'},sections:[{sectionType:'HERO'}]});
    if(url.includes('epicgames.com')) return Response.json({data:{Catalog:{searchStore:{elements:[{
      title:'Price check',namespace:'product01',id:'offer01',offerType:'BASE_GAME',status:'ACTIVE',isCodeRedemptionOnly:false,
      categories:[{path:'games/edition/base'}],tags:[{id:'9547'}],offerMappings:[{pageType:'productHome',pageSlug:'price-check'}],
      price:{totalPrice:price},promotions:{promotionalOffers:[{promotionalOffers:[{
        startDate:'2026-12-01T12:00:00Z',endDate:'2026-12-05T12:00:00Z',
        discountSetting:{discountType:'PERCENTAGE',discountPercentage:0}
      }]}]}
    }]}}}});
    throw new Error('Unexpected source');
  };
  const first=await refreshAllStores({catalog:{events:[]},now,fetcher});
  assert.equal(first.ok,true);
  const [offer]=first.catalog.events;
  price=undefined;
  const missing=await refreshAllStores({catalog:first.catalog,now:new Date(+now+3600000),fetcher});
  assert.equal(missing.ok,false);
  assert.equal(missing.catalog.stores.epic.ok,false);
  assert.equal(missing.catalog.stores.epic.checkedAt,now.toISOString());
  assert.match(missing.catalog.stores.epic.lastErrors[0],/price evidence unavailable/);
  assert.deepEqual(missing.catalog.events,[offer]);
  assert.equal(missing.catalog.events[0].unconfirmedAt,undefined);
  assert.equal(missing.catalog.stores.gog.ok,true);
  price={...normalPrice,discountPrice:1499};
  const paidAt=new Date(+now+7200000);
  const paid=await refreshAllStores({catalog:missing.catalog,now:paidAt,fetcher});
  assert.equal(paid.ok,true);
  assert.equal(paid.catalog.stores.epic.consecutiveFailures,0);
  assert.equal(paid.catalog.events[0].unconfirmedAt,paidAt.toISOString());
  assert.equal(paid.catalog.events[0].verifiedAt,offer.verifiedAt);
  assert.doesNotMatch(renderHome(paid.catalog,paidAt,'https://dropweek.example'),/data-offer-action="claim"/);
  price={...normalPrice};
  const resumedAt=new Date(+now+10800000);
  const resumed=await refreshAllStores({catalog:paid.catalog,now:resumedAt,fetcher});
  assert.equal(resumed.ok,true);
  assert.equal(resumed.catalog.events.length,1);
  assert.equal(resumed.catalog.events[0].id,offer.id);
  assert.equal(resumed.catalog.events[0].verifiedAt,resumedAt.toISOString());
  assert.equal(resumed.catalog.events[0].unconfirmedAt,undefined);
});

test('editorial Epic merge conflicts fail only Epic while omissions and feed failure retain the individual evidence', async () => {
  const observedAt = '2026-12-03T12:30:00.000Z';
  const now = new Date('2026-12-03T13:00:00Z');
  const sourceUrl = 'https://store.epicgames.com/en-US/p/editorial-example';
  const initial = applyEpicReview({ catalog: { events: [] }, now,
    reviewId: '00000000-0000-4000-8000-000000000001', input: {
      version: 1, action: 'verify', campaignId: 'editorial-example-december', title: 'Editorial Example', storeUrl: sourceUrl,
      sourceUrl, observedAt, end: '2026-12-06T16:00:00Z', region: 'US', currency: 'USD', originalPrice: 1499,
      currentPrice: 0, baseGame: true, fullGame: true, platforms: ['windows'], freeToKeep: true,
      couponRequired: false, subscriptionRequired: false, keyRequired: false, reviewer: 'Test fixture',
      evidence: 'The US product page shows a free permanent base game.', deadlineEvidence: 'Ends December 6 at 16:00 UTC.'
    } });
  let mode = 'empty';
  const fetcher = async url => {
    if (url.includes('gamerpower.com')) return new Response(null, { status: 201 });
    if (url.includes('featuredcategories')) return Response.json({ specials: { items: [] } });
    if (url.includes('sections.gog.com')) return Response.json({ config: { pageUrl: '/' }, sections: [{ sectionType: 'HERO' }] });
    if (url.includes('epicgames.com')) {
      if (mode === 'failure') return new Response(null, { status: 503 });
      const entries = mode === 'empty' ? [] : ['offer1', 'offer2'].map(id => ({
        id, namespace: 'sameproduct', title: 'Editorial Example', offerType: 'BASE_GAME', status: 'ACTIVE', isCodeRedemptionOnly: false,
        categories: [{ path: 'games/edition/base' }], tags: [{ id: '9547' }], offerMappings: [{ pageType: 'productHome', pageSlug: 'editorial-example' }],
        price: { totalPrice: { originalPrice: 1499, discountPrice: 0, currencyCode: 'USD' } },
        promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-02T16:00:00Z', endDate: '2026-12-06T16:00:00Z',
          discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 0 } }] }] }
      }));
      return Response.json({ data: { Catalog: { searchStore: { elements: entries } } } });
    }
    throw new Error('Unexpected source');
  };
  const omitted = await refreshAllStores({ catalog: initial.catalog, now, fetcher });
  assert.equal(omitted.ok, true);
  assert.deepEqual(omitted.catalog.events, initial.catalog.events);
  mode = 'failure';
  const failed = await refreshAllStores({ catalog: omitted.catalog, now: new Date(+now + 60_000), fetcher });
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.catalog.events, initial.catalog.events);
  mode = 'conflict';
  const nextAt = new Date(+now + 120_000);
  const conflicted = await refreshAllStores({ catalog: failed.catalog, now: nextAt, fetcher });
  assert.equal(conflicted.ok, false);
  assert.equal(conflicted.catalog.stores.epic.ok, false);
  assert.equal(conflicted.catalog.stores.epic.checkedAt, now.toISOString());
  assert.equal(conflicted.catalog.stores.epic.consecutiveFailures, 2);
  assert.match(conflicted.catalog.stores.epic.lastErrors[0], /merge conflict/);
  assert.equal(conflicted.catalog.stores.steam.ok, true);
  assert.equal(conflicted.catalog.stores.steam.checkedAt, nextAt.toISOString());
  assert.equal(conflicted.catalog.stores.gog.ok, true);
  assert.equal(conflicted.catalog.stores.gog.checkedAt, nextAt.toISOString());
  assert.deepEqual(conflicted.catalog.events, initial.catalog.events);
});
