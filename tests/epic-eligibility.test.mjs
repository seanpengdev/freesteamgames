import assert from 'node:assert/strict';
import test from 'node:test';
import { readEpicOffers } from '../src/epic.mjs';
import { refreshAllStores } from '../src/catalog.mjs';

const now = new Date('2026-12-06T12:00:00.000Z');
const later = new Date('2026-12-06T13:00:00.000Z');
const promotion = (startDate = '2026-12-05T16:00:00Z', endDate = '2026-12-10T16:00:00Z', discountPercentage = 0) => ({
  promotionalOffers: [{ startDate, endDate, discountSetting: { discountType: 'PERCENTAGE', discountPercentage } }]
});
function game(upcoming = false, overrides = {}) {
  return {
    id: 'eligibility01', namespace: 'eligibilityproduct', title: 'Eligibility example',
    offerType: 'BASE_GAME', status: 'ACTIVE', isCodeRedemptionOnly: false,
    tags: [{ id: '9547' }], categories: [{ path: 'games/edition/base' }],
    offerMappings: [{ pageType: 'productHome', pageSlug: 'eligibility-example' }],
    price: { totalPrice: { originalPrice: 1499, discountPrice: upcoming ? 1499 : 0, voucherDiscount: 0, currencyCode: 'USD' } },
    promotions: upcoming
      ? { promotionalOffers: [], upcomingPromotionalOffers: [promotion('2026-12-07T16:00:00Z')] }
      : { promotionalOffers: [promotion()], upcomingPromotionalOffers: [] },
    ...overrides
  };
}

function upstream(elements) {
  return async url => {
    if (url.includes('gamerpower.com/api/giveaways')) return Response.json([]);
    if (url.includes('/api/featuredcategories/')) return Response.json({ specials: { items: [] } });
    if (url.includes('sections.gog.com')) return Response.json({ config: { pageUrl: '/' }, sections: [{ sectionType: 'HERO' }] });
    assert.match(url, /^https:\/\/store-site-backend-static\.ak\.epicgames\.com\/freeGamesPromotions\?/);
    assert.equal(new URL(url).searchParams.get('country'), 'US');
    return Response.json({ data: { Catalog: { searchStore: { elements } } } });
  };
}

const unknown = [
  ...[undefined, null, 'false', 0].map(value => ['code-only flag ' + String(value), { isCodeRedemptionOnly: value }]),
  ...[undefined, null, {}, [], ['9547'], [null], [{}], [{ id: 9547 }], [{ id: '' }],
    [{ id: '9547' }, {}], [{}, { id: '9547' }]].map((value, index) => ['tags variant ' + index, { tags: value }]),
  ...[undefined, null, {}, [], ['games/edition/base'], [null], [{}], [{ path: 1 }], [{ path: '' }],
    [{ path: 'games/edition/base' }, {}], [{}, { path: 'games/edition/base' }]].map((value, index) => ['categories variant ' + index, { categories: value }]),
  ...['offerType', 'status'].flatMap(field => [undefined, null, '', '  ', false, 1].map(value =>
    [field + ' ' + JSON.stringify(value), { [field]: value }]))
];

for (const upcoming of [false, true]) {
  test(`unknown Epic eligibility preserves ${upcoming ? 'upcoming' : 'current'} evidence and reports a failed source check`, async () => {
    const first = await refreshAllStores({ catalog: { events: [] }, now, fetcher: upstream([game(upcoming)]) });
    assert.equal(first.ok, true);
    assert.equal(first.catalog.events.length, 1);
    assert.equal(Boolean(first.catalog.events[0].announcedOnly), upcoming);
    const before = structuredClone(first.catalog);
    for (const [label, overrides] of unknown) {
      const result = await refreshAllStores({ catalog: first.catalog, now: later, fetcher: upstream([game(upcoming, overrides)]) });
      assert.equal(result.ok, false, label);
      assert.deepEqual(result.catalog.events, before.events, label + ': old evidence is unchanged');
      assert.equal(result.catalog.events[0].verifiedAt, now.toISOString(), label);
      assert.equal(result.catalog.events[0].unconfirmedAt, undefined, label + ': unknown is not a withdrawal');
      assert.equal(result.catalog.checkedAt, now.toISOString(), label);
      const source = result.catalog.stores.epic;
      assert.equal(source.ok, false, label);
      assert.equal(source.checkedAt, now.toISOString(), label + ': successful check time cannot advance');
      assert.equal(source.attemptedAt, later.toISOString(), label);
      assert.equal(source.consecutiveFailures, 1, label);
      assert.ok(source.lastErrors.length > 0, label);
      assert.ok(result.errors.every(error => error.startsWith('Epic Games Store:')), label);
      for (const store of ['steam', 'gog']) {
        assert.equal(result.catalog.stores[store].ok, true, label + ': unrelated source succeeds');
        assert.equal(result.catalog.stores[store].checkedAt, later.toISOString(), label);
      }
    }
    assert.deepEqual(first.catalog, before);
  });
}

test('unknown eligibility cannot publish a first current or announced Epic giveaway', async () => {
  for (const upcoming of [false, true]) {
    for (const [label, overrides] of unknown) {
      const result = await refreshAllStores({ catalog: { events: [] }, now, fetcher: upstream([game(upcoming, overrides)]) });
      assert.equal(result.ok, false, label);
      assert.deepEqual(result.catalog.events, [], label);
      assert.equal(result.catalog.stores.epic.ok, false, label);
      assert.equal(result.catalog.stores.epic.checkedAt, null, label);
      assert.ok(result.catalog.stores.epic.lastErrors.length > 0, label);
    }
  }
  const overlapping = game(false, {
    tags: undefined, price: game(true).price,
    promotions: { promotionalOffers: [promotion()], upcomingPromotionalOffers: game(true).promotions.upcomingPromotionalOffers }
  });
  const result = await refreshAllStores({ catalog: { events: [] }, now, fetcher: upstream([overlapping]) });
  assert.equal(result.ok, false, 'a paid current window cannot settle eligibility for a separate upcoming giveaway');
  assert.deepEqual(result.catalog.events, []);
  const [preview] = await readEpicOffers({ now, fetcher: upstream([{ ...overlapping, tags: game().tags }]) });
  assert.equal(preview.announcedOnly, true, 'the upcoming window remains relevant after the current price becomes paid');
  assert.equal(preview.start, '2026-12-07T16:00:00.000Z');
});

test('explicitly ineligible Epic offers remain successful negative observations rather than source errors', async () => {
  const excluded = [
    ['key redemption', { isCodeRedemptionOnly: true, tags: undefined }],
    ['mobile-only', { tags: [{ id: '39070' }], isCodeRedemptionOnly: undefined }],
    ['add-on type', { offerType: 'ADD_ON', categories: undefined }],
    ['add-on category', { categories: [{ path: 'addons/durable' }], offerType: undefined }],
    ['bundle', { offerType: 'BUNDLE' }],
    ['inactive', { status: 'INACTIVE', isCodeRedemptionOnly: undefined }]
  ];
  const first = await refreshAllStores({ catalog: { events: [] }, now, fetcher: upstream([game()]) });
  const [initial] = first.catalog.events;
  for (const [label, overrides] of excluded) {
    const result = await refreshAllStores({ catalog: first.catalog, now: later, fetcher: upstream([game(false, overrides)]) });
    assert.equal(result.ok, true, label);
    assert.deepEqual(result.errors, [], label);
    assert.equal(result.catalog.stores.epic.ok, true, label);
    assert.equal(result.catalog.stores.epic.checkedAt, later.toISOString(), label);
    assert.deepEqual(result.catalog.events, [{ ...initial, unconfirmedAt: later.toISOString() }], label);
    assert.deepEqual(await readEpicOffers({ now, fetcher: upstream([game(true, overrides)]) }), [], label + ': upcoming exclusion');
  }
});

test('ordinary, expired and partially discounted feed rows need no giveaway qualification evidence', async () => {
  const irrelevant = [
    { promotions: undefined }, { promotions: null },
    { promotions: { promotionalOffers: [], upcomingPromotionalOffers: [] } },
    { promotions: { promotionalOffers: [promotion(undefined, undefined, 30)] } },
    { promotions: { promotionalOffers: [promotion(undefined, now.toISOString())] } },
    { promotions: { upcomingPromotionalOffers: [promotion('2026-12-07T16:00:00Z', undefined, 30)] } },
    { price: game(true).price }
  ].map((overrides, index) => game(false, {
    id: 'ordinary' + index, isCodeRedemptionOnly: undefined, tags: undefined, categories: null,
    offerType: undefined, status: undefined, price: undefined, ...overrides
  }));
  const valid = await readEpicOffers({ now, fetcher: upstream([game()]) });
  assert.equal(valid.length, 1);
  const mixed = await readEpicOffers({ now, fetcher: upstream([...irrelevant, game()]) });
  assert.deepEqual(mixed, valid, 'unrelated rows do not hide the valid giveaway');
  const result = await refreshAllStores({ catalog: { events: [] }, now, fetcher: upstream([...irrelevant, game()]) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.catalog.events.length, 1);
  assert.equal(result.catalog.events[0].id, valid[0].id);
});
