import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshAllStores } from '../src/catalog.mjs';
import { applyEpicReview } from '../src/epic-review.mjs';
import { gamePath, gameSlug, storeOf } from '../src/games.mjs';

const now = new Date('2026-12-04T12:00:00.000Z');
const previous = '2026-12-04T10:00:00.000Z';
const end = '2026-12-06T18:00:00.000Z';
const failure = { ok: false, checkedAt: previous, attemptedAt: '2026-12-04T11:00:00.000Z',
  consecutiveFailures: 2, failedSince: '2026-12-04T10:30:00.000Z', lastErrors: ['Earlier source failure'] };
const healthy = { ok: true, checkedAt: previous, attemptedAt: previous,
  consecutiveFailures: 0, failedSince: null, lastErrors: [] };

function fixture() {
  const sourceUrl = 'https://store.epicgames.com/en-US/p/manual-example';
  const manual = applyEpicReview({ catalog: { events: [] }, now,
    reviewId: '00000000-0000-4000-8000-000000000001', input: {
      version: 1, action: 'verify', campaignId: 'manual-december', title: 'Manual Example',
      sourceUrl, storeUrl: sourceUrl, observedAt: previous, end, reviewer: 'Scoped refresh fixture',
      evidence: 'The official US page shows the paid base game free to keep.', deadlineEvidence: 'December 6 at 18:00 UTC',
      region: 'US', currency: 'USD', originalPrice: 999, currentPrice: 0, baseGame: true, fullGame: true,
      platforms: ['windows'], freeToKeep: true, couponRequired: false, subscriptionRequired: false, keyRequired: false
    } }).event;
  // Legacy unselected records lack fields that persistGameSlugs would add.
  // Only their existing game URL may be saved; evidence/identity stays unchanged.
  const steam = { id: 'steam-existing', appid: 123, title: 'Steam Current', category: 'trial',
    start: previous, end, verifiedAt: previous, storeUrl: 'https://store.steampowered.com/app/123/' };
  const gog = { id: 'gog-15-holiday', sourceOfferId: 'gog-15-holiday', store: 'gog', productId: '15',
    gameSlug: 'winter-game', title: 'Winter Game', category: 'keep', start: previous,
    startEvidence: 'first-verified', end, verifiedAt: previous, storeUrl: 'https://www.gog.com/en/game/winter_game' };
  const epic = { id: 'epic-existing', store: 'epic', productId: 'existing-namespace', title: 'Epic Current',
    category: 'keep', start: previous, end, verifiedAt: previous, storeUrl: 'https://store.epicgames.com/en-US/p/epic-current' };
  const publisher = { id: 'publisher-trial', store: 'steam', productId: '999', appid: 999, gameSlug: 'publisher-trial',
    title: 'Publisher Trial', category: 'trial', start: previous, end, verifiedAt: previous,
    verificationMethod: 'publisher', storeUrl: 'https://store.steampowered.com/app/999/', sourceUrl: 'https://publisher.example/trial' };
  return { checkedAt: previous, events: [manual, steam, gog, epic, publisher],
    stores: { steam: structuredClone(failure), epic: structuredClone(healthy), gog: structuredClone(failure) },
    announcements: { epic: [{ id: 'previous-reveal', verifiedAt: previous }], retained: ['unrelated record'] },
    playerReviews: { 123: { appid: 123, scope: 'steam-purchases-all-languages', positive: 4, negative: 1, total: 5,
      observedAt: '2026-12-03T23:00:00.000Z', attemptedAt: '2026-12-03T23:00:00.000Z' } } };
}

function sources({ failedStore, epicElements = [], steamCandidates = false, gogTitle = 'Winter Game' } = {}) {
  const calls = [];
  return { calls, async fetcher(input) {
    const url = new URL(input);
    calls.push(url.href);
    if (url.hostname === 'api.steampowered.com') return Response.json({ response: {
      query_summary: { total_positive: 8, total_negative: 2, total_reviews: 10 } } });
    if (url.hostname === 'www.gamerpower.com') return new Response(null, { status: 201 });
    if (url.pathname.includes('featuredcategories')) return Response.json({ specials: { items: [] } });
    if (url.hostname === 'store.steampowered.com') {
      const appid = Number(url.searchParams.get('appids') || url.pathname.match(/\/app\/(\d+)/)?.[1]);
      assert.ok(appid === 123 || (steamCandidates && appid === 456), 'publisher access must not be checked as a store license');
      if (url.pathname.includes('appdetails')) return Response.json({ [appid]: { success: true,
        data: { steam_appid: appid, name: 'Steam ' + appid, type: 'game', is_free: false } } });
      const item = { item_type: 0, success: 1, visible: 1, appid, id: appid, name: 'Steam ' + appid,
        free_weekend: { start_time: Date.parse(previous) / 1000, end_time: Date.parse(end) / 1000 } };
      const state = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replaceAll('"', '&quot;');
      return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + state + '"></div>');
    }
    if (url.hostname.endsWith('.epicgames.com')) return failedStore === 'epic' ? new Response(null, { status: 503 }) :
      Response.json({ data: { Catalog: { searchStore: { elements: epicElements } } } });
    if (url.hostname === 'sections.gog.com' || url.hostname === 'api.gog.com') {
      if (failedStore === 'gog') return new Response(null, { status: 503 });
      if (url.pathname.includes('/sections/holiday')) return Response.json({ properties: { endDate: end,
        product: { id: 15, slug: 'winter_game', title: gogTitle, productType: 'game',
          price: { baseMoney: { currency: 'USD', amount: '14.99' } } } } });
      if (url.hostname === 'sections.gog.com') return Response.json({ config: { pageUrl: '/' }, sections: [
        { sectionType: 'GIVEAWAY_SECTION', sectionId: 'holiday', visibilityControl: 'ALL', isPersonalized: false } ] });
      return Response.json({ id: 15, slug: 'winter_game', game_type: 'game', is_installable: true });
    }
    throw new Error('Unexpected request: ' + url.href);
  } };
}

function withExistingSlug(event, catalog) {
  const slug = gameSlug(event, catalog);
  return event.gameSlug === slug ? event : { ...event, gameSlug: slug };
}

function unchangedOutside(result, before, selected) {
  assert.equal(JSON.stringify(result.catalog.events.filter(event => storeOf(event) !== selected)),
    JSON.stringify(before.events.filter(event => storeOf(event) !== selected).map(event => withExistingSlug(event, before))),
    'unselected records preserve all fields and order except saving their already established game URL');
  for (const store of ['steam', 'epic', 'gog'].filter(store => store !== selected))
    assert.deepEqual(result.catalog.stores[store], before.stores[store]);
  assert.equal(result.catalog.checkedAt, before.checkedAt);
  assert.deepEqual(result.catalog.playerReviews, before.playerReviews);
}

test('explicit invalid scopes and non-Steam discovery fail before making source requests', async () => {
  for (const store of ['', null, 'all', 'GOG', 'unknown', [], 0]) {
    const upstream = sources();
    await assert.rejects(refreshAllStores({ catalog: fixture(), store, now, fetcher: upstream.fetcher }));
    assert.deepEqual(upstream.calls, []);
  }
  for (const store of ['epic', 'gog']) {
    const upstream = sources();
    await assert.rejects(refreshAllStores({ catalog: fixture(), store, discoverAppIds: [456], now, fetcher: upstream.fetcher }));
    assert.deepEqual(upstream.calls, []);
  }
});

test('GOG recovery checks only GOG and does not clear another store failure or renew unrelated evidence', async () => {
  const catalog = fixture(), before = structuredClone(catalog), candidates = [{ key: 'pending', appid: 456 }];
  const upstream = sources();
  const result = await refreshAllStores({ catalog, candidates, store: 'gog', discoverAppIds: [], now, fetcher: upstream.fetcher });
  assert.deepEqual(upstream.calls.map(value => new URL(value).hostname), ['sections.gog.com', 'sections.gog.com', 'api.gog.com']);
  assert.equal(result.ok, true, 'success reports the selected operation, not all-source health');
  assert.deepEqual(result.errors, []);
  unchangedOutside(result, before, 'gog');
  assert.deepEqual(result.catalog.announcements, before.announcements);
  assert.strictEqual(result.candidates, candidates);
  assert.deepEqual(result.catalog.stores.gog, { ...healthy, checkedAt: now.toISOString(), attemptedAt: now.toISOString() });
  const updated = result.catalog.events.find(event => event.id === 'gog-15-holiday');
  assert.equal(updated.verifiedAt, now.toISOString());
  assert.equal(updated.start, previous);
  assert.equal(updated.gameSlug, 'winter-game');
  assert.deepEqual(catalog, before, 'the input catalogue is not mutated');
});

test('failed GOG-only checks preserve offer evidence while recording just the failed attempt', async () => {
  const catalog = fixture(), before = structuredClone(catalog), candidates = [];
  const upstream = sources({ failedStore: 'gog' });
  const result = await refreshAllStores({ catalog, candidates, store: 'gog', now, fetcher: upstream.fetcher });
  assert.equal(upstream.calls.length, 1);
  assert.equal(new URL(upstream.calls[0]).hostname, 'sections.gog.com');
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, ['GOG: GOG returned HTTP 503']);
  assert.deepEqual(result.catalog.events, before.events.map(event => storeOf(event) === 'gog' ? event : withExistingSlug(event, before)));
  unchangedOutside(result, before, 'gog');
  assert.deepEqual(result.catalog.announcements, before.announcements);
  assert.strictEqual(result.candidates, candidates);
  assert.deepEqual(result.catalog.stores.gog, { ...failure, attemptedAt: now.toISOString(), consecutiveFailures: 3,
    lastErrors: ['GOG returned HTTP 503'] });
  assert.deepEqual(catalog, before);
});

test('Epic-only checks update their reveal schedule without renewing off-feed editorial evidence', async () => {
  const catalog = fixture(), before = structuredClone(catalog), candidates = [];
  const placeholder = { id: 'reveal1', namespace: 'namespace1', offerType: 'OTHERS', status: 'ACTIVE', isCodeRedemptionOnly: true,
    categories: [{ path: 'freegames/vaulted' }], tags: [], productSlug: '[]',
    price: { totalPrice: { currencyCode: 'USD', originalPrice: 0, discountPrice: 0, voucherDiscount: 0 } },
    promotions: { upcomingPromotionalOffers: [{ promotionalOffers: [{ startDate: '2026-12-10T16:00:00.000Z',
      endDate: '2026-12-17T16:00:00.000Z', discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 0 } }] }] } };
  const upstream = sources({ epicElements: [placeholder] });
  const result = await refreshAllStores({ catalog, candidates, store: 'epic', now, fetcher: upstream.fetcher });
  assert.equal(upstream.calls.length, 1);
  assert.ok(new URL(upstream.calls[0]).hostname.endsWith('.epicgames.com'));
  assert.equal(result.ok, true);
  unchangedOutside(result, before, 'epic');
  assert.strictEqual(result.candidates, candidates);
  assert.deepEqual(result.catalog.events.find(event => event.verificationOwner === 'editorial'), before.events[0]);
  assert.equal(result.catalog.events.find(event => event.id === 'epic-existing').unconfirmedAt, now.toISOString());
  assert.equal(result.catalog.announcements.epic.length, 1);
  assert.equal(result.catalog.announcements.epic[0].verifiedAt, now.toISOString());
  assert.deepEqual(result.catalog.announcements.retained, before.announcements.retained);
  const failedSource = sources({ failedStore: 'epic' });
  const later = new Date(+now + 60_000);
  const failed = await refreshAllStores({ catalog: result.catalog, candidates, store: 'epic', now: later, fetcher: failedSource.fetcher });
  assert.equal(failed.ok, false);
  assert.equal(failedSource.calls.length, 1);
  assert.deepEqual(failed.catalog.events, result.catalog.events);
  assert.deepEqual(failed.catalog.announcements, result.catalog.announcements);
  assert.equal(failed.catalog.stores.epic.checkedAt, now.toISOString());
});

test('Steam-only checks retain active-offer and candidate behavior without checking publisher access or review statistics', async () => {
  const catalog = fixture(), before = structuredClone(catalog);
  const candidates = [{ key: 'steam-456', appid: 456, title: 'Pending trial', firstSeen: previous, lastSeen: previous }];
  const upstream = sources({ steamCandidates: true });
  const result = await refreshAllStores({ catalog, candidates, store: 'steam', discoverAppIds: [456], now, fetcher: upstream.fetcher });
  assert.equal(result.ok, true);
  assert.equal(upstream.calls.length, 6);
  assert.ok(upstream.calls.every(value => ['store.steampowered.com', 'www.gamerpower.com'].includes(new URL(value).hostname)));
  unchangedOutside(result, before, 'steam');
  assert.deepEqual(result.catalog.announcements, before.announcements);
  assert.deepEqual(result.catalog.events.find(event => event.id === 'publisher-trial'), before.events.find(event => event.id === 'publisher-trial'));
  assert.equal(result.catalog.events.find(event => event.id === 'steam-existing').verifiedAt, now.toISOString());
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].appid, 456);
  assert.equal(result.candidates[0].proposal.verifiedAt, now.toISOString());
  assert.equal(result.candidates[0].proposal.category, 'trial');
  assert.ok(!result.catalog.events.some(event => event.appid === 456), 'local discovery still requires the existing approval step');
  assert.deepEqual(catalog, before);
});

test('omitting the scope retains the full refresh and optional player-review pass', async () => {
  const catalog = fixture(), upstream = sources();
  const result = await refreshAllStores({ catalog, now, fetcher: upstream.fetcher });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.checkedAt, now.toISOString());
  for (const store of ['steam', 'epic', 'gog']) assert.equal(result.catalog.stores[store].checkedAt, now.toISOString());
  assert.ok(upstream.calls.some(value => new URL(value).hostname === 'api.steampowered.com'));
  assert.equal(result.catalog.playerReviews['123'].observedAt, now.toISOString());
});

test('a selected-store rename preserves the shared legacy game URL without normalizing unrelated evidence', async () => {
  const catalog = fixture();
  const steam = { ...catalog.events.find(event => event.id === 'steam-existing'), title: 'Original Name' };
  const gog = { ...catalog.events.find(event => event.id === 'gog-15-holiday'), title: 'Original Name' };
  delete gog.gameSlug;
  catalog.events = [steam, gog];
  const before = structuredClone(catalog);
  assert.deepEqual(catalog.events.map(event => gamePath(event, catalog)), ['/game/original-name/', '/game/original-name/']);
  const upstream = sources({ gogTitle: 'Renamed Game' });
  const result = await refreshAllStores({ catalog, store: 'gog', now, fetcher: upstream.fetcher });
  assert.equal(result.ok, true);
  assert.deepEqual(result.catalog.events.map(event => gamePath(event, result.catalog)), ['/game/original-name/', '/game/original-name/']);
  assert.deepEqual(result.catalog.events[0], { ...steam, gameSlug: 'original-name' });
  assert.equal(result.catalog.events[1].title, 'Renamed Game');
  assert.equal(result.catalog.events[1].gameSlug, 'original-name');
  unchangedOutside(result, before, 'gog');
  assert.deepEqual(catalog, before);
});
