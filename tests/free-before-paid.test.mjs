import test from 'node:test';
import assert from 'node:assert/strict';
import { isFreeBeforePaid, recentlyVerified, statusOf } from '../src/events.mjs';
import { approveSteamOffer, refreshCatalog } from '../src/refresh-core.mjs';
import { manualReviewReport } from '../src/manual-reviews.mjs';
import { giveawayFeed } from '../src/feed.mjs';

const stamp = '2027-01-11T09:30:00.000Z';
const game = { id:'publisher-transition', store:'steam', appid:123, productId:'123', gameSlug:'transition',
  title:'Transition', category:'keep', offerType:'free-before-paid', verificationMethod:'publisher',
  start:'2026-12-04T06:00:00.000Z', startEvidence:'first-verified', end:null, endDate:'2027-01-12',
  deadlineTimezone:'unannounced', verifiedAt:stamp, region:'US',
  storeUrl:'https://store.steampowered.com/app/123/', sourceUrl:'https://store.steampowered.com/news/app/123/view/456',
  claimInstructions:'Add the full game to your library before the paid transition.' };

test('an unspecified-timezone transition withdraws claims when its date could begin, without inventing a published hour', () => {
  assert.equal(isFreeBeforePaid(game),true);
  assert.equal(isFreeBeforePaid({...game,offerType:undefined}),false);
  assert.equal(statusOf(game,'2027-01-11T09:59:59.999Z'),'active');
  // January 12 starts in UTC+14 while it is still January 11 in the US.
  assert.equal(statusOf(game,'2027-01-11T10:00:00.000Z'),'unconfirmed');
  assert.equal(statusOf(game,'2027-01-12T20:00:00.000Z'),'unconfirmed');
  assert.equal(statusOf(game,'2027-01-13T11:59:59.999Z'),'unconfirmed');
  assert.equal(statusOf(game,'2027-01-13T12:00:00.000Z'),'ended');
  assert.equal(statusOf({...game,endDate:'2027-02-30'},stamp),'unconfirmed');
  const precise={...game,end:'2027-01-12T16:00:00.000Z'};
  assert.equal(statusOf(precise,'2027-01-12T15:59:59.999Z'),'active');
  assert.equal(statusOf(precise,precise.end),'ended');
});

test('publisher transitions require their own fresh review and leave RSS during uncertainty or expiry', () => {
  const catalog={events:[game]};
  const feed=now=>giveawayFeed(catalog,new Date(now),'https://example.test');
  assert.match(feed(stamp),/<item>/);
  assert.doesNotMatch(feed('2027-01-11T10:00:00.000Z'),/<item>/);
  assert.equal(manualReviewReport(catalog,stamp).items[0].status,'fresh');
  assert.equal(manualReviewReport(catalog,'2027-01-11T10:00:00.000Z').items[0].reason,'offer-unconfirmed');
  const stale={...game,verifiedAt:'2027-01-10T09:30:00.000Z'};
  assert.equal(recentlyVerified(stale,stamp),false);
  assert.equal(manualReviewReport({events:[stale]},stamp).items[0].reason,'verification-expired');
  assert.doesNotMatch(giveawayFeed({events:[stale]},new Date(stamp),'https://example.test'),/<item>/);
});

test('ordinary F2P discovery cannot add a transition or renew its publisher promises', async () => {
  const catalog={events:[game],checkedAt:'2027-01-10T10:00:00.000Z'};
  const before=structuredClone(catalog);
  const item={item_type:0,success:1,visible:1,appid:123,id:123,name:'Transition',
    unvailable_for_country_restriction:null,is_free:1,best_purchase_option:null,purchase_options:[]};
  const state=JSON.stringify({rgPayloads:[{rgStoreItems:[item]}]}).replaceAll('"','&quot;');
  const calls=[];
  const fetcher=async url=>{
    calls.push(url);
    if(url.includes('gamerpower.com/api/giveaways'))return Response.json([]);
    if(url.includes('/api/featuredcategories/'))return Response.json({specials:{items:[]}});
    assert.match(url,/^https:\/\/store\.steampowered\.com\/app\/123\//);
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="'+state+'"></div>');
  };
  const result=await refreshCatalog({catalog,now:new Date(stamp),discoverAppIds:[123],publishVerified:true,fetcher});
  assert.equal(result.ok,true);
  assert.deepEqual(result.catalog.events,[game]);
  assert.deepEqual(catalog,before);
  assert.equal(result.candidates.length,0);
  assert.equal(calls.filter(url=>url.includes('/app/123/')).length,1);
  await assert.rejects(approveSteamOffer({catalog,appid:123,category:'keep',now:new Date(stamp),fetcher}),/No matching active/);
  assert.deepEqual(catalog,before);
});
