import assert from 'node:assert/strict';
import test from 'node:test';
import { readEpicOffers, readEpicPromotions } from '../src/epic.mjs';
import { refreshAllStores } from '../src/catalog.mjs';
import { statusOf } from '../src/events.mjs';
import { renderGame } from '../src/render.mjs';

const now = '2026-12-06T12:00:00.000Z';
const later = '2026-12-06T13:00:00.000Z';
const start = '2026-12-05T16:00:00.000Z';
const future = '2026-12-07T16:00:00.000Z';
const end = '2026-12-10T16:00:00.000Z';
const promo = (upcoming = false, changes = {}) => ({ startDate: upcoming ? future : start, endDate: end,
  discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 0 }, ...changes });
const groups = promotion => [{ promotionalOffers: [promotion] }];
function game(upcoming = false, changes = {}) {
  return { id: 'window01', namespace: 'windowproduct', title: 'Window Evidence Game',
    offerType: 'BASE_GAME', status: 'ACTIVE', isCodeRedemptionOnly: false,
    tags: [{ id: '9547' }], categories: [{ path: 'games/edition/base' }],
    offerMappings: [{ pageType: 'productHome', pageSlug: 'window-evidence-game' }],
    price: { totalPrice: { originalPrice: 1499, discountPrice: upcoming ? 1499 : 0, voucherDiscount: 0, currencyCode: 'USD' } },
    promotions: { [upcoming ? 'upcomingPromotionalOffers' : 'promotionalOffers']: groups(promo(upcoming)) }, ...changes };
}
function upstream(rows) {
  return async url => {
    if (url.includes('gamerpower.com/api/giveaways')) return Response.json([]);
    if (url.includes('/api/featuredcategories/')) return Response.json({ specials: { items: [] } });
    if (url.includes('sections.gog.com')) return Response.json({ config: { pageUrl: '/' }, sections: [{ sectionType: 'HERO' }] });
    assert.match(url, /^https:\/\/store-site-backend-static\.ak\.epicgames\.com\/freeGamesPromotions\?/);
    return Response.json({ data: { Catalog: { searchStore: { elements: rows } } } });
  };
}
const refresh = (catalog, rows, time = later) => refreshAllStores({ catalog, now: time, fetcher: upstream(rows) });
async function saved(upcoming = false) {
  const first = await refresh({ events: [] }, [game(upcoming)], now);
  assert.equal(first.ok, true);
  assert.equal(first.catalog.events.length, 1);
  return first.catalog;
}
async function unknownEvidence(catalog, row, label) {
  const before = structuredClone(catalog);
  const result = await refresh(catalog, [row]);
  assert.equal(result.ok, false, label);
  assert.deepEqual(result.catalog.events, before.events, label + ': unknown evidence cannot withdraw or renew an offer');
  assert.equal(result.catalog.events[0].verifiedAt, now, label);
  assert.equal(result.catalog.events[0].unconfirmedAt, undefined, label);
  assert.equal(result.catalog.checkedAt, now, label);
  assert.equal(result.catalog.stores.epic.ok, false, label);
  assert.equal(result.catalog.stores.epic.checkedAt, now, label);
  assert.equal(result.catalog.stores.epic.attemptedAt, later, label);
  assert.ok(result.catalog.stores.epic.lastErrors.length > 0, label);
  for (const store of ['steam', 'gog']) assert.equal(result.catalog.stores[store].checkedAt, later, label);
  const initial = await refresh({ events: [] }, [row]);
  assert.equal(initial.ok, false, label + ': first publication also fails');
  assert.deepEqual(initial.catalog.events, [], label);
  assert.equal(initial.catalog.stores.epic.checkedAt, null, label);
  assert.deepEqual(catalog, before, label);
}

test('current and future full giveaways require complete, real and ordered instants with an explicit timezone', async () => {
  const invalid = [
    ['missing start', { startDate: undefined }], ['missing end', { endDate: undefined }],
    ['non-string timestamp', { endDate: 1796918400000 }],
    ['date-only', { startDate: '2026-12-05' }],
    ['timezone absent', { endDate: '2026-12-10T16:00:00' }],
    ['impossible calendar day', { startDate: '2027-02-30T16:00:00Z', endDate: '2027-03-10T16:00:00Z' }],
    ['24-hour normalization', { endDate: '2026-12-10T24:00:00Z' }],
    ['invalid minute', { endDate: '2026-12-10T16:60:00Z' }],
    ['invalid second', { endDate: '2026-12-10T16:00:60Z' }],
    ['invalid offset', { endDate: '2026-12-10T16:00:00+25:00' }],
    ['equal endpoints', { startDate: end }],
    ['reversed endpoints', { startDate: '2026-12-11T16:00:00Z' }]
  ];
  for (const upcoming of [false, true]) {
    const catalog = await saved(upcoming);
    for (const [label, changes] of invalid) {
      await unknownEvidence(catalog, game(upcoming, { promotions: {
        [upcoming ? 'upcomingPromotionalOffers' : 'promotionalOffers']: groups(promo(upcoming, changes))
      } }), (upcoming ? 'upcoming ' : 'current ') + label);
    }
  }
});

test('present malformed promotion groups and missing or invalid discount evidence fail rather than erase offers', async () => {
  const malformedGroups = [
    ['non-array groups', {}], ['null group', [null]], ['missing promotion list', [{}]],
    ['null promotion list', [{ promotionalOffers: null }]],
    ['non-array promotion list', [{ promotionalOffers: {} }]]
  ];
  for (const upcoming of [false, true]) {
    const catalog = await saved(upcoming);
    const key = upcoming ? 'upcomingPromotionalOffers' : 'promotionalOffers';
    for (const [label, value] of malformedGroups) {
      await unknownEvidence(catalog, game(upcoming, { promotions: { [key]: value } }), label);
    }
  }
  const catalog = await saved();
  for (const setting of [undefined, null, 'PERCENTAGE', {}, { discountType: 1 },
    { discountType: '' }, { discountType: 'PERCENTAGE' },
    ...[null, '0', false, -1, 101].map(discountPercentage => ({ discountType: 'PERCENTAGE', discountPercentage }))]) {
    await unknownEvidence(catalog, game(false, { promotions: { promotionalOffers: groups(promo(false, { discountSetting: setting })) } }),
      'discount evidence ' + JSON.stringify(setting));
  }
});

test('an announced giveaway requires known US normally-paid pricing even while its current price is positive', async () => {
  const catalog = await saved(true);
  assert.equal(catalog.events[0].announcedOnly, true);
  for (const changes of [
    { originalPrice: undefined }, { originalPrice: null }, { originalPrice: '1499' },
    { originalPrice: -1 }, { originalPrice: Number.MAX_SAFE_INTEGER + 1 },
    { currencyCode: undefined }, { currencyCode: null }, { currencyCode: '' }, { currencyCode: 840 }
  ]) {
    await unknownEvidence(catalog, game(true, { price: { totalPrice: { ...game(true).price.totalPrice, ...changes } } }),
      'upcoming price ' + JSON.stringify(changes));
  }
});

test('equivalent UTC and explicit-offset windows retain the same campaign ID and exact instants', async () => {
  for (const upcoming of [false, true]) {
    const utc = await readEpicOffers({ now: new Date(now), fetcher: upstream([game(upcoming)]) });
    const offset = await readEpicOffers({ now: new Date(now), fetcher: upstream([game(upcoming, { promotions: {
      [upcoming ? 'upcomingPromotionalOffers' : 'promotionalOffers']: groups(promo(upcoming, {
        startDate: upcoming ? '2026-12-08T00:00:00+08:00' : '2026-12-06T00:00:00+08:00',
        endDate: '2026-12-10T08:00:00-08:00'
      }))
    } })]) });
    assert.deepEqual(offset, utc);
  }
  const leapDay = game(false, { promotions: { promotionalOffers: groups(promo(false, {
    startDate: '2028-02-29T16:00:00Z', endDate: '2028-03-02T16:00:00Z'
  })) } });
  const [leap] = await readEpicOffers({ now: new Date('2028-03-01T12:00:00Z'), fetcher: upstream([leapDay]) });
  assert.equal(leap.start, '2028-02-29T16:00:00.000Z');
});

test('optional empty groups, known non-free promotions, expired windows and explicit negative prices remain valid exclusions', async () => {
  const rows = [
    game(false, { promotions: undefined }), game(false, { promotions: null }),
    game(false, { promotions: { promotionalOffers: null, upcomingPromotionalOffers: undefined } }),
    game(false, { promotions: { promotionalOffers: [], upcomingPromotionalOffers: [] } }),
    game(false, { promotions: { promotionalOffers: groups({ discountSetting: { discountType: 'AMOUNT' } }) } }),
    game(false, { promotions: { promotionalOffers: groups({ discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 30 } }) } }),
    game(false, { promotions: { promotionalOffers: groups(promo(false, { endDate: now })) } })
  ];
  assert.deepEqual(await readEpicOffers({ now: new Date(now), fetcher: upstream(rows) }), []);
  const control = await refresh({ events: [] }, [...rows, game()], now);
  assert.equal(control.ok, true);
  assert.deepEqual(control.errors, []);
  assert.equal(control.catalog.events.length, 1);
  const catalog = await saved(true);
  for (const price of [{ originalPrice: 0 }, { currencyCode: 'EUR' }]) {
    const result = await refresh(catalog, [game(true, { price: { totalPrice: { ...game(true).price.totalPrice, ...price } } })]);
    assert.equal(result.ok, true);
    assert.equal(result.catalog.stores.epic.checkedAt, later);
    assert.deepEqual(result.catalog.events, [{ ...catalog.events[0], unconfirmedAt: later }]);
  }
});

test('a future announcement cannot become claimable at its start without a separate live free-price check', async () => {
  const catalog = await saved(true);
  const announced = catalog.events[0];
  assert.equal(statusOf(announced, now), 'upcoming');
  assert.equal(statusOf(announced, future), 'unconfirmed');
  const pending = await refresh(catalog, [game(true)], future);
  assert.equal(pending.ok, true);
  assert.equal(pending.catalog.events[0].announcedOnly, true);
  assert.equal(pending.catalog.events[0].verifiedAt, now);
  assert.doesNotMatch(renderGame(pending.catalog, new Date(future), 'https://example.test', announced.gameSlug), /data-offer-action="claim"/);
  const live = await refresh(pending.catalog, [game(false, { promotions: { promotionalOffers: groups(promo(true)) } })], future);
  assert.equal(live.ok, true);
  assert.equal(live.catalog.events.length, 1);
  assert.equal(live.catalog.events[0].id, announced.id);
  assert.equal(live.catalog.events[0].announcedOnly, undefined);
  assert.equal(live.catalog.events[0].verifiedAt, future);
  assert.match(renderGame(live.catalog, new Date(future), 'https://example.test', announced.gameSlug), /data-offer-action="claim"/);
});

test('invalid mystery-reveal dates omit the announcement without failing a valid named giveaway', async () => {
  const vault = { id: 'mystery01', namespace: 'mysteryproduct', title: 'Mystery game',
    offerType: 'OTHERS', status: 'ACTIVE', isCodeRedemptionOnly: true,
    categories: [{ path: 'freegames/vaulted' }], tags: [], productSlug: '[]', offerMappings: [],
    price: { totalPrice: { currencyCode: 'USD', originalPrice: 0, discountPrice: 0, voucherDiscount: 0 } } };
  for (const changes of [
    { startDate: undefined }, { endDate: null }, { startDate: '2026-12-07' },
    { endDate: '2026-12-10T16:00:00' },
    { startDate: '2027-02-30T16:00:00Z', endDate: '2027-03-10T16:00:00Z' }
  ]) {
    const rows = [game(), { ...vault, promotions: { upcomingPromotionalOffers: groups(promo(true, changes)) } }];
    const result = await readEpicPromotions({ now: new Date(now), fetcher: upstream(rows) });
    assert.deepEqual(result.announcements, []);
    assert.equal(result.offers.length, 1);
    assert.equal(result.offers[0].title, game().title);
  }
});
