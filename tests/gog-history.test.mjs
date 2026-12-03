import assert from 'node:assert/strict';
import test from 'node:test';
import { readGogOffers } from '../src/gog.mjs';
import { refreshAllStores } from '../src/catalog.mjs';
import { gamePath } from '../src/games.mjs';

const firstSeen = '2026-12-01T10:00:00.000Z';
const firstEnd = '2026-12-02T18:00:00.000Z';
const againSeen = '2026-12-06T12:00:00.000Z';
const againEnd = '2026-12-08T18:00:00.000Z';
const sourceId = 'gog-15-holiday-game';
const productUrl = 'https://www.gog.com/en/game/winter_game';
const section = { sectionType: 'GIVEAWAY_SECTION', sectionId: 'holiday-game', visibilityControl: 'ALL', isPersonalized: false };
const product = { id: 15, slug: 'winter_game', title: 'Winter Game', productType: 'game',
  price: { baseMoney: { currency: 'USD', amount: '14.99' } } };

function upstream({ end = againEnd, visible = true, title = product.title, duplicateEnds = null, epic = [] } = {}) {
  let sectionReads = 0;
  return async url => {
    if (url.includes('gamerpower.com/api/giveaways')) return Response.json([]);
    if (url.includes('/api/featuredcategories/')) return Response.json({ specials: { items: [] } });
    if (url.includes('freeGamesPromotions')) return Response.json({ data: { Catalog: { searchStore: { elements: epic } } } });
    if (url === 'https://sections.gog.com/v1/pages/2f?countryCode=US&locale=en-US&currencyCode=USD') {
      return Response.json({ config: { pageUrl: '/' }, sections: visible
        ? Array.from({ length: duplicateEnds?.length || 1 }, () => section) : [{ sectionType: 'HERO' }] });
    }
    if (url === 'https://sections.gog.com/v1/pages/2f/sections/holiday-game?countryCode=US&locale=en-US&currencyCode=USD') {
      return Response.json({ properties: { product: { ...product, title }, endDate: duplicateEnds ? duplicateEnds[sectionReads++] : end } });
    }
    assert.equal(url, 'https://api.gog.com/products/15?locale=en-US&expand=description');
    return Response.json({ id: 15, slug: product.slug, game_type: 'game', is_installable: true,
      description: { lead: 'Explore an icebound city in a point-and-click adventure.' } });
  };
}

const refresh = (catalog, now, options = {}) => refreshAllStores({ catalog, now, fetcher: upstream(options) });
async function firstCampaign() {
  const result = await refresh({ events: [] }, firstSeen, { end: firstEnd });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events.length, 1);
  return result.catalog;
}
const gogEvents = catalog => catalog.events.filter(event => event.store === 'gog');

test('GOG source identity identifies the product and section independently of the observation time', async () => {
  const [first] = await readGogOffers({ now: new Date(firstSeen), fetcher: upstream({ end: firstEnd }) });
  const [later] = await readGogOffers({ now: new Date(againSeen), fetcher: upstream() });
  assert.equal(first.sourceOfferId, sourceId);
  assert.equal(later.sourceOfferId, sourceId);
  assert.equal(first.id, sourceId);
  assert.equal(later.id, sourceId, 'the catalog allocates campaign IDs after matching previous observations');
  assert.equal(first.productId, '15');
  assert.equal(first.startEvidence, 'first-verified');
  assert.equal(later.start, againSeen);
});

test('a source observed again after or exactly at its old deadline creates a separate first-verified window', async () => {
  for (const observedAt of [firstEnd, againSeen]) {
    const catalog = await firstCampaign();
    const old = catalog.events[0];
    Object.assign(old, {
      unconfirmedAt: '2026-12-01T16:00:00.000Z',
      recommendation: 'Notes reviewed during the previous campaign.',
      accessInstructions: 'A condition specific to the previous campaign.',
      claimInstructions: 'Previous campaign claim instructions.',
      requirements: { minimum: [{ platform: 'windows', memory: '4 GB RAM' }], sourceUrl: productUrl, observedAt: firstSeen }
    });
    const before = structuredClone(catalog);
    const result = await refresh(catalog, observedAt);
    assert.equal(result.ok, true);
    assert.equal(result.catalog.events.length, 2);
    assert.deepEqual(result.catalog.events.find(event => event.id === old.id), before.events[0], 'the old observation remains an immutable history entry');
    const current = result.catalog.events.find(event => event.id !== old.id);
    assert.equal(current.id, sourceId + '-window-' + Date.parse(observedAt));
    assert.equal(current.sourceOfferId, sourceId);
    assert.equal(current.start, observedAt);
    assert.equal(current.startEvidence, 'first-verified', 'the API does not establish the real promotion start');
    assert.equal(current.verifiedAt, observedAt);
    assert.equal(current.end, againEnd);
    assert.equal(current.unconfirmedAt, undefined);
    assert.equal(current.recommendation, undefined);
    assert.equal(current.accessInstructions, undefined);
    assert.notEqual(current.claimInstructions, old.claimInstructions);
    assert.equal(current.requirements, undefined, 'the old independent requirements stay on the historical record');
    assert.equal(current.gameSlug, old.gameSlug);
    assert.equal(gamePath(current, result.catalog), gamePath(old, catalog));
    assert.deepEqual(catalog, before);
  }
});

test('a repeated GOG window retains its own ID, first observation and game URL on subsequent checks', async () => {
  const first = await firstCampaign();
  const historical = structuredClone(first.events[0]);
  const renewed = await refresh(first, againSeen);
  const current = renewed.catalog.events.find(event => event.id !== historical.id);
  assert.ok(current);
  const checkedAt = '2026-12-06T13:00:00.000Z';
  const repeated = await refresh(renewed.catalog, checkedAt, { title: 'Winter Game: Updated name', end: '2026-12-09T18:00:00.000Z' });
  assert.equal(repeated.ok, true);
  assert.equal(repeated.catalog.events.length, 2);
  assert.deepEqual(repeated.catalog.events.find(event => event.id === historical.id), historical);
  const updated = repeated.catalog.events.find(event => event.id === current.id);
  assert.ok(updated);
  assert.equal(updated.start, againSeen);
  assert.equal(updated.verifiedAt, checkedAt);
  assert.equal(updated.end, '2026-12-09T18:00:00.000Z');
  assert.equal(updated.sourceOfferId, sourceId);
  assert.equal(gamePath(updated, repeated.catalog), gamePath(current, renewed.catalog));
});

test('before expiry, deadline corrections and temporary withdrawal belong to the same observed campaign', async () => {
  let catalog = await firstCampaign();
  const initial = catalog.events[0];
  for (const [now, end] of [
    ['2026-12-01T11:00:00.000Z', '2026-12-03T18:00:00.000Z'],
    ['2026-12-01T12:00:00.000Z', '2026-12-02T12:00:00.000Z']
  ]) {
    const result = await refresh(catalog, now, { end });
    assert.equal(result.ok, true);
    assert.equal(result.catalog.events.length, 1);
    const [updated] = result.catalog.events;
    assert.equal(updated.id, initial.id);
    assert.equal(updated.start, firstSeen);
    assert.equal(updated.end, end);
    assert.equal(updated.verifiedAt, now);
    catalog = result.catalog;
  }
  const absent = await refresh(catalog, '2026-12-01T13:00:00.000Z', { visible: false });
  assert.equal(absent.ok, true);
  assert.equal(absent.catalog.events[0].unconfirmedAt, '2026-12-01T13:00:00.000Z');
  assert.equal(absent.catalog.events[0].verifiedAt, '2026-12-01T12:00:00.000Z');
  const restored = await refresh(absent.catalog, '2026-12-01T14:00:00.000Z', { end: '2026-12-02T12:00:00.000Z' });
  assert.equal(restored.ok, true);
  assert.equal(restored.catalog.events.length, 1);
  assert.equal(restored.catalog.events[0].id, initial.id);
  assert.equal(restored.catalog.events[0].start, firstSeen);
  assert.equal(restored.catalog.events[0].verifiedAt, '2026-12-01T14:00:00.000Z');
  assert.equal(restored.catalog.events[0].unconfirmedAt, undefined);
});

test('legacy GOG records without sourceOfferId match only while their recorded window remains open', async () => {
  for (const expired of [false, true]) {
    const catalog = await firstCampaign();
    delete catalog.events[0].sourceOfferId;
    const old = structuredClone(catalog.events[0]);
    const result = await refresh(catalog, expired ? againSeen : '2026-12-01T11:00:00.000Z');
    assert.equal(result.ok, true);
    assert.equal(result.catalog.events.length, expired ? 2 : 1);
    const current = expired ? result.catalog.events.find(event => event.id !== old.id) : result.catalog.events[0];
    assert.equal(current.sourceOfferId, sourceId);
    assert.equal(current.start, expired ? againSeen : firstSeen);
    assert.equal(current.gameSlug, old.gameSlug);
    if (expired) assert.deepEqual(result.catalog.events.find(event => event.id === old.id), old);
    else assert.equal(current.id, old.id);
  }
});

test('a new GOG window avoids occupied base and timestamp IDs and keeps its allocated ID thereafter', async () => {
  const catalog = await firstCampaign();
  const timestampId = sourceId + '-window-' + Date.parse(againSeen);
  catalog.events.push(...[timestampId, timestampId + '-2'].map((id, index) => ({
    ...catalog.events[0], id, productId: String(99 + index), sourceOfferId: 'gog-' + (99 + index) + '-other',
    title: 'Other Game ' + index, gameSlug: 'other-game-' + index, storeUrl: 'https://www.gog.com/en/game/other_game_' + index
  })));
  const oldEvents = structuredClone(catalog.events);
  const result = await refresh(catalog, againSeen);
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events.length, 4);
  for (const old of oldEvents) assert.deepEqual(result.catalog.events.find(event => event.id === old.id), old);
  const current = result.catalog.events.find(event => !oldEvents.some(old => old.id === event.id));
  assert.ok(current.id.startsWith(timestampId + '-'));
  assert.match(current.id.slice(timestampId.length + 1), /^\d+$/);
  assert.equal(new Set(result.catalog.events.map(event => event.id)).size, 4);
  const repeat = await refresh(result.catalog, '2026-12-06T13:00:00.000Z');
  assert.equal(repeat.ok, true);
  assert.equal(repeat.catalog.events.length, 4);
  assert.equal(repeat.catalog.events.find(event => event.id === current.id).start, againSeen);
});

test('ambiguous old windows and conflicting duplicate source rows fail only the GOG refresh', async () => {
  const epic = { id: 'epichistory01', namespace: 'epichistoryproduct', title: 'Independent Epic game',
    offerType: 'BASE_GAME', status: 'ACTIVE', isCodeRedemptionOnly: false,
    categories: [{ path: 'games/edition/base' }], tags: [{ id: '9547' }],
    offerMappings: [{ pageType: 'productHome', pageSlug: 'independent-epic-game' }],
    price: { totalPrice: { originalPrice: 1499, discountPrice: 0, voucherDiscount: 0, currencyCode: 'USD' } },
    promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: firstSeen, endDate: againEnd,
      discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 0 } }] }] } };
  for (const conflict of ['old windows', 'incoming rows']) {
    const catalog = await firstCampaign();
    if (conflict === 'old windows') {
      catalog.events[0].sourceOfferId = sourceId;
      catalog.events.push({ ...catalog.events[0], id: sourceId + '-other-window' });
    }
    const before = structuredClone(catalog);
    const checkedAt = '2026-12-01T11:00:00.000Z';
    const result = await refresh(catalog, checkedAt, { epic: [epic],
      ...(conflict === 'incoming rows' ? { duplicateEnds: [againEnd, '2026-12-09T18:00:00.000Z'] } : {}) });
    assert.equal(result.ok, false, conflict);
    assert.deepEqual(gogEvents(result.catalog), before.events, conflict);
    assert.equal(result.catalog.checkedAt, firstSeen, conflict);
    assert.equal(result.catalog.stores.gog.ok, false, conflict);
    assert.equal(result.catalog.stores.gog.checkedAt, firstSeen, conflict);
    assert.equal(result.catalog.stores.gog.attemptedAt, checkedAt, conflict);
    assert.equal(result.catalog.stores.gog.consecutiveFailures, 1, conflict);
    assert.ok(result.catalog.stores.gog.lastErrors.length > 0, conflict);
    assert.ok(result.errors.every(error => error.startsWith('GOG:')), conflict);
    assert.equal(result.catalog.events.find(event => event.store === 'epic').verifiedAt, checkedAt, conflict);
    for (const store of ['steam', 'epic']) {
      assert.equal(result.catalog.stores[store].ok, true, conflict);
      assert.equal(result.catalog.stores[store].checkedAt, checkedAt, conflict);
    }
    assert.deepEqual(catalog, before, conflict);
  }
});
