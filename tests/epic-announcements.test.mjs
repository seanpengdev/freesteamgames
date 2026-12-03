import test from 'node:test';
import assert from 'node:assert/strict';
import { readEpicOffers, readEpicPromotions } from '../src/epic.mjs';

const now = new Date('2026-12-03T17:50:45.663Z');
const revealAt = '2026-12-10T16:00:00.000Z';
const end = '2026-12-17T16:00:00.000Z';
const price = { originalPrice: 0, discountPrice: 0, voucherDiscount: 0, discount: 0, currencyCode: 'USD' };
const promo = {
  startDate: revealAt, endDate: end, discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 0 }
};
// Reduced from the US Epic free-games feed seen on 2026-12-03.
const vault = {
  title: 'Mystery Game 1 - Holiday Sale 2026', id: '641526672f1141f68b0c0d2ae293e523',
  namespace: 'd5241c76f178492ea1540fce45616757', offerType: 'OTHERS', status: 'ACTIVE',
  isCodeRedemptionOnly: true, productSlug: '[]', url: null, urlSlug: 'holidaysale-mysterygame1-2026',
  categories: [{ path: 'freegames/vaulted' }, { path: 'freegames' }, { path: 'games' }, { path: 'applications' }],
  tags: [], catalogNs: { mappings: [] }, offerMappings: [], price: { totalPrice: price },
  promotions: { promotionalOffers: [], upcomingPromotionalOffers: [{ promotionalOffers: [promo] }] }
};
const result = entries => Response.json({ data: { Catalog: { searchStore: { elements: entries } } } });
const read = (rows, at = now) => readEpicPromotions({ now: at, fetcher: async () => result(rows) });

test('the Epic vault supplies a deduplicated reveal time, separate from any game or claim', async () => {
  const response = await read([vault, vault]);
  assert.deepEqual(response, { offers: [], announcements: [{
    id: 'epic-reveal-' + vault.id + '-' + Date.parse(revealAt), store: 'epic', type: 'mystery-reveal',
    verifiedAt: now.toISOString(), revealAt, sourceUrl: 'https://store.epicgames.com/en-US/free-games'
  }] });
  assert.deepEqual(await read([]), { offers: [], announcements: [] });
});

test('the combined reader and backwards-compatible offers reader each issue a single request', async () => {
  const game = { ...vault, title: 'A named PC game', id: 'abcd0123', offerType: 'BASE_GAME',
    isCodeRedemptionOnly: false, productSlug: 'example-game', tags: [{ id: '9547' }],
    categories: [{ path: 'games/edition/base' }], price: { totalPrice: { ...price, originalPrice: 1599 } } };
  let requests = 0;
  const options = { now, fetcher: async () => { requests++; return result([game, vault]); } };
  const { offers, announcements } = await readEpicPromotions(options);
  assert.equal(requests, 1);
  assert.equal(announcements.length, 1);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].title, game.title);
  assert.deepEqual(await readEpicOffers(options), offers);
  assert.equal(requests, 2);
});

test('the reveal disappears at its opening instant; expired and non-free promotions never announce a reveal', async () => {
  assert.equal((await read([vault], new Date(Date.parse(revealAt) - 1))).announcements.length, 1);
  assert.deepEqual((await read([vault], new Date(revealAt))).announcements, []);
  assert.deepEqual((await read([vault], new Date(end))).announcements, []);
  for (const change of [
    { startDate: end, endDate: revealAt }, { startDate: 'unknown' }, { endDate: null },
    { startDate: '2026-12-10' }, { endDate: '2026-12-17T16:00:00' },
    { startDate: '2027-02-30T16:00:00Z', endDate: '2027-03-10T16:00:00Z' },
    { discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 40 } },
    { discountSetting: { discountType: 'AMOUNT', discountPercentage: 0 } }, { discountSetting: {} }
  ]) {
    const row = { ...vault, promotions: { upcomingPromotionalOffers: [{ promotionalOffers: [{ ...promo, ...change }] }] } };
    assert.deepEqual((await read([row])).announcements, []);
  }
});

test('vault announcements reject ordinary products, ambiguous prices and missing identity', async () => {
  const changes = [
    { id: '../bad' }, { namespace: '' }, { offerType: 'BASE_GAME' }, { status: 'INACTIVE' },
    { isCodeRedemptionOnly: false }, { categories: [{ path: 'freegames' }] },
    { categories: [...vault.categories, { path: 'games/edition/base' }] },
    { tags: [{ id: '39070' }] }, { tags: [{ id: '39071' }] }, { tags: [{ id: 'unknown-product-tag' }] }, { tags: null },
    { url: 'https://store.epicgames.com/en-US/p/real-game' },
    { productSlug: 'real-game/home' }, { offerMappings: [{ pageType: 'productHome', pageSlug: 'real-game' }] },
    { catalogNs: { mappings: [{ pageType: 'productHome', pageSlug: 'real-game' }] } },
    { price: null }, { price: {} }
  ];
  for (const change of [
    { originalPrice: null }, { discountPrice: undefined }, { voucherDiscount: undefined }, { currencyCode: 'EUR' },
    { originalPrice: 999 }, { discountPrice: 300 }, { voucherDiscount: 500 }, { discount: 5 }
  ]) changes.push({ price: { totalPrice: { ...price, ...change } } });
  assert.deepEqual(await read(changes.map(change => ({ ...vault, ...change }))), { offers: [], announcements: [] });
});
