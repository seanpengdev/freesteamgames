import assert from 'node:assert/strict';
import test from 'node:test';
import { readEpicOffers } from '../src/epic.mjs';

const start = '2026-11-26T16:00:00.000Z';
const end = '2026-12-03T16:00:00.000Z';
const now = new Date('2026-12-03T13:00:00.000Z');
function promotion(startDate = start, endDate = end, discountPercentage = 0) {
  return { promotionalOffers: [{ startDate, endDate, discountSetting: { discountType: 'PERCENTAGE', discountPercentage } }] };
}
function game(overrides = {}) {
  return {
    title: 'Bread and Fred', namespace: 'baseproduct', id: 'offer01', offerType: 'BASE_GAME',
    status: 'ACTIVE', isCodeRedemptionOnly: false, tags: [{ id: '9547' }], categories: [{ path: 'games/edition/base' }],
    offerMappings: [{pageType: 'productHome', pageSlug: 'bread-and-fred-1db362'}],
    keyImages: [{ type: 'OfferImageWide', url: 'https://cdn1.epicgames.com/art.jpg' }],
    price: {totalPrice: {originalPrice: 1499, discountPrice: 0, voucherDiscount: 0, currencyCode: 'USD'}},
    promotions: {promotionalOffers: [promotion()], upcomingPromotionalOffers: []}, ...overrides
  };
}
function feeds(elements) {
  return async url => {
    assert.equal(new URL(url).searchParams.get('country'), 'US');
    return Response.json({data: {Catalog: {searchStore: {elements}}}});
  };
}

test('Epic verifies a free base PC game and its own product page; repeated checks retain its identity', async () => {
  const fetcher = feeds([game(), game()]);
  const [row] = await readEpicOffers({now, fetcher});
  assert.equal(row.category, 'keep');
  assert.equal(row.store, 'epic');
  assert.equal(row.productId, 'baseproduct');
  assert.equal(row.originalPrice, '$14.99');
  assert.equal(row.storeUrl, 'https://store.epicgames.com/en-US/p/bread-and-fred-1db362');
  assert.match(row.image, /^https:\/\/cdn1\.epicgames\.com\/art.jpg/);
  assert.equal(row.start, start);
  assert.equal(row.end, end);
  assert.ok(!row.announcedOnly);
  const repeat = await readEpicOffers({now: new Date(+now + 30000), fetcher});
  assert.deepEqual(repeat.map(event => event.id), [row.id]);
});

test('Epic excludes permanent freebies such as Firestone, current discounts, DLC, keyed and mobile-only releases', async () => {
  const price = values => ({totalPrice: {...game().price.totalPrice, ...values}});
  const blocked = [
    game({ title: 'Firestone', price: price({originalPrice: 0}) }),
    game({ price: price({discountPrice: 100}) }),
    game({ price: price({voucherDiscount: 1499}) }),
    game({ price: price({currencyCode:'EUR'}) }),
    game({ offerType: 'ADD_ON' }), game({ offerType:'BUNDLE' }), game({ status:'INACTIVE' }),
    game({ categories: [{path:'addons/durable'}] }), game({tags:[{id:'39070'}]}),
    game({isCodeRedemptionOnly:true}),
    game({promotions:{promotionalOffers:[promotion(start, end, 30)]}})
  ];
  assert.deepEqual(await readEpicOffers({now, fetcher:feeds(blocked)}), []);
  assert.deepEqual(await readEpicOffers({now:new Date(end), fetcher:feeds([game()])}), []);
});

test('Epic keeps announced and active evidence separate even if the scheduled start passes', async () => {
  const announced = promotion(end, '2026-12-10T16:00:00.000Z');
  const next = game({promotions:{upcomingPromotionalOffers:[announced]},
    price:{totalPrice:{originalPrice:1799, discountPrice:1799, currencyCode:'USD'}}});
  const [preview] = await readEpicOffers({now, fetcher:feeds([next])});
  assert.equal(preview.announcedOnly, true);
  assert.deepEqual(await readEpicOffers({now:new Date(end), fetcher:feeds([next])}), []);
  const [open] = await readEpicOffers({now:new Date(end), fetcher:feeds([game({promotions:{promotionalOffers:[announced]}})])});
  assert.equal(open.id, preview.id);
  assert.ok(!open.announcedOnly);
});

test('an empty Epic feed is valid and a service failure is distinguishable', async () => {
  assert.deepEqual(await readEpicOffers({now, fetcher:feeds([])}), []);
  await assert.rejects(readEpicOffers({now, fetcher:async () => new Response('',{status:503})}), /503/);
  await assert.rejects(readEpicOffers({now, fetcher:async () => Response.json({data:{}})}), /unavailable/);
  await assert.rejects(readEpicOffers({now, fetcher:async () => Response.json({data:{Catalog:{searchStore:{elements:[]}}},errors:[{}]})}), /unavailable/);
});

test('an eligible active free promotion with missing or invalid price evidence fails the source check', async () => {
  const price = values => ({totalPrice:{...game().price.totalPrice,...values}});
  for(const quote of [undefined,{}, {totalPrice:null}, price({originalPrice:undefined}),
    price({discountPrice:undefined}), price({currencyCode:undefined}), price({currencyCode:''}),
    price({originalPrice:-1}), price({discountPrice:-1}), price({discountPrice:'0'}),
    price({voucherDiscount:null})]) {
    await assert.rejects(readEpicOffers({now,fetcher:feeds([game({price:quote})])}),/price evidence unavailable/);
  }
  for(const quote of [price({originalPrice:0,discountPrice:undefined}),price({discountPrice:1499,originalPrice:undefined}),
    price({currencyCode:'EUR',originalPrice:undefined}),price({voucherDiscount:1499,originalPrice:undefined})]) {
    assert.deepEqual(await readEpicOffers({now,fetcher:feeds([game({price:quote})])}),[]);
  }
});

test('unrelated, expired and non-free promotions without prices do not fail a normal Epic feed', async () => {
  const unrelated=[
    game({id:'ordinary01',price:undefined,promotions:null}),
    game({id:'ordinary02',price:undefined,promotions:{promotionalOffers:[promotion(start,end,30)]}}),
    game({id:'ordinary03',price:undefined,promotions:{promotionalOffers:[promotion(start,'2026-12-02T16:00:00Z')]}}),
    game({id:'ordinary04',price:undefined,offerType:'ADD_ON'})
  ];
  const offers=await readEpicOffers({now,fetcher:feeds([...unrelated,game()])});
  assert.equal(offers.length,1);
  assert.equal(offers[0].title,'Bread and Fred');
});

test('a giveaway without a usable product identity fails instead of withdrawing a known offer', async () => {
  for (const change of [
    {title:undefined}, {title:''}, {title:'  '}, {title:123},
    {id:undefined}, {id:''}, {id:123}, {namespace:undefined}, {namespace:123},
    {offerMappings:[]}, {offerMappings:[{pageType:'productHome',pageSlug:'//example.org/'}]}
  ]) {
    await assert.rejects(readEpicOffers({now,fetcher:feeds([game(change)])}),/product identity unavailable/);
  }
});
