import assert from 'node:assert/strict';
import test from 'node:test';
import { playerReviewFor, refreshPlayerReviews } from '../src/player-reviews.mjs';

const now = new Date('2026-12-04T12:00:00Z');
const hour = 60 * 60 * 1000;
const at = hours => new Date(now.getTime() + hours * hour).toISOString();
const scope = 'steam-purchases-all-languages';
const event = (appid, overrides = {}) => ({ id: 'offer-' + appid, store: 'steam', appid, productId: String(appid),
  category: 'keep', start: at(-1), end: at(24), verifiedAt: at(0),
  storeUrl: 'https://store.steampowered.com/app/' + appid + '/', ...overrides });
const snapshot = (appid, overrides = {}) => ({ appid, scope, positive: 3262, negative: 172, total: 3434,
  observedAt: at(-1), attemptedAt: at(-1), ...overrides });
const payload = (overrides = {}) => ({ response: {
  query_summary: { num_reviews: 1, review_score: 8, review_score_desc: 'Very Positive',
    total_positive: 3262, total_negative: 172, total_reviews: 3434, ...overrides },
  reviews: [{ recommendationid: 'not-retained', author: { steamid: 'not-retained' }, review: 'Not retained.' }]
} });
const appidFrom = url => JSON.parse(new URL(url).searchParams.get('input_json')).appid;

test('the official API request stores only the fixed-scope aggregate and original observation', async () => {
  const catalog = { events: [event(123)], stores: { steam: { ok: true, checkedAt: at(0) } }, checkedAt: at(0) };
  const before = structuredClone(catalog);
  const next = await refreshPlayerReviews(catalog, { now, fetcher: async (url, options) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin + parsed.pathname, 'https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/');
    assert.deepEqual(JSON.parse(parsed.searchParams.get('input_json')), { appid: 123, filter: 1, languages: ['all'],
      review_type: 0, purchase_type: 0, num_per_page: 1, filter_offtopic_activity: true, display_language: 'english' });
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json(payload());
  } });
  assert.deepEqual(next.playerReviews['123'], snapshot(123, { observedAt: at(0), attemptedAt: at(0) }));
  assert.deepEqual(playerReviewFor(next, 123, now), { ...next.playerReviews['123'], percent: 95, expiresAt: at(24) });
  assert.equal(next.events, catalog.events);
  assert.equal(next.stores, catalog.stores);
  assert.deepEqual(catalog, before);
  assert.doesNotMatch(JSON.stringify(next), /not-retained|recommendationid|review_score|steamid/);
});

test('zero reviews are a valid observation with no positive percentage', async () => {
  const next = await refreshPlayerReviews({ events: [event(123)] }, { now,
    fetcher: async () => Response.json(payload({ total_positive: 0, total_negative: 0, total_reviews: 0 })) });
  assert.equal(playerReviewFor(next, 123, now).total, 0);
  assert.equal(playerReviewFor(next, 123, now).percent, null);
});

test('the reader rejects wrong identity, scope, count types, contradictory totals and invalid timestamps', () => {
  for (const overrides of [{ appid: '123' }, { appid: 456 }, { scope: 'all-purchases' },
    { positive: '3262' }, { negative: -1 }, { total: 3435 }, { total: 3434.5 },
    { positive: Number.MAX_SAFE_INTEGER, negative: 1, total: Number.MAX_SAFE_INTEGER + 1 },
    { observedAt: at(1) }, { attemptedAt: at(1) }, { attemptedAt: at(-2) }, { attemptedAt: undefined },
    { observedAt: '2026-12-04T11:00:00' }, { observedAt: '2026-02-30T11:00:00Z' },
    { observedAt: '2026-12-03T24:00:00Z' }, { observedAt: 0 }, { observedAt: 'invalid' }]) {
    assert.equal(playerReviewFor({ playerReviews: { '123': snapshot(123, overrides) } }, 123, now), null,
      JSON.stringify(overrides));
  }
  for (const appid of ['123', -1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(playerReviewFor({ playerReviews: { '123': snapshot(123) } }, appid, now), null);
  }
  assert.equal(playerReviewFor({}, 123, now), null);
  assert.equal(playerReviewFor({ playerReviews: [] }, 123, now), null);
  assert.equal(playerReviewFor({ playerReviews: { '123': snapshot(123) } }, 123, 'invalid'), null);
});

test('review freshness expires at exactly 24 hours and a failed attempt cannot renew it', () => {
  const catalog = { playerReviews: { '123': snapshot(123, { observedAt: at(-24), attemptedAt: at(0) }) } };
  assert.equal(playerReviewFor(catalog, 123, now), null);
  const earlier = new Date(now.getTime() - 1);
  catalog.playerReviews['123'].attemptedAt = earlier.toISOString();
  const fresh = playerReviewFor(catalog, 123, earlier);
  assert.equal(fresh.expiresAt, at(0));
  assert.equal(fresh.observedAt, at(-24));
  assert.equal(playerReviewFor(catalog, 123, now), null);
});

test('only verified current or upcoming offers with known identity and an official claim link are queried', async () => {
  const events = [event(100), event(101, { category: 'trial' }), event(102, { start: at(1), announcedOnly: true }),
    event(200, { category: 'other' }), event(201, { end: at(0) }), event(202, { verifiedAt: at(-24) }),
    event(203, { unconfirmedAt: at(0) }), event(204, { announcedOnly: true }), event(205, { verifiedAt: at(1) }),
    event(206, { claimUrl: 'https://example.test/claim' }), event(207, { productId: '999' }),
    event(208, { end: null, endDate: '2026-12-04' }),
    { ...event(209), store: 'epic', productId: 'unknown', storeUrl: 'https://store.epicgames.com/en-US/p/example' }];
  const calls = [];
  await refreshPlayerReviews({ events }, { now, fetcher: async url => {
    calls.push(appidFrom(url)); return Response.json(payload());
  } });
  assert.deepEqual(calls, [100, 102, 101]);
});

test('requests are deduplicated, prioritize keeps then deadlines and are capped at four sequential calls', async () => {
  const events = [event(105, { category: 'trial', end: at(1) }), event(104, { end: at(5) }),
    event(103, { end: at(4) }), event(102, { end: at(3) }), event(101, { end: at(2) }),
    event(100, { end: at(1) }), event(100, { id: 'second-campaign', end: at(6) })];
  const calls = [];
  let inFlight = 0;
  await refreshPlayerReviews({ events }, { now, fetcher: async url => {
    assert.equal(++inFlight, 1);
    calls.push(appidFrom(url));
    await Promise.resolve();
    inFlight--;
    return Response.json(payload());
  } });
  assert.deepEqual(calls, [100, 101, 102, 103]);
});

test('fresh successful snapshots skip requests until 12 hours, including the exact boundary', async () => {
  const first = { events: [event(123)], playerReviews: { '123': snapshot(123, {
    observedAt: new Date(now.getTime() - 12 * hour + 1).toISOString(), attemptedAt: at(-11)
  }) } };
  const skip = await refreshPlayerReviews(first, { now, fetcher: () => assert.fail('fresh data was queried') });
  assert.equal(skip, first);
  const due = { ...first, playerReviews: { '123': snapshot(123, { observedAt: at(-12), attemptedAt: at(-12) }) } };
  let calls = 0;
  const refreshed = await refreshPlayerReviews(due, { now, fetcher: async () => { calls++; return Response.json(payload()); } });
  assert.equal(calls, 1);
  assert.equal(refreshed.playerReviews['123'].observedAt, at(0));
});

test('failed attempts cool down for one hour without inventing an observation', async () => {
  const first = { events: [event(123)] };
  const failed = await refreshPlayerReviews(first, { now, fetcher: async () => new Response(null, { status: 503 }) });
  assert.deepEqual(failed.playerReviews['123'], { appid: 123, scope, attemptedAt: at(0) });
  assert.equal(playerReviewFor(failed, 123, now), null);
  assert.equal(await refreshPlayerReviews(failed, { now: new Date(now.getTime() + hour - 1),
    fetcher: () => assert.fail('failed attempt retried too early') }), failed);
  const retried = await refreshPlayerReviews(failed, { now: new Date(at(1)), fetcher: async () => Response.json(payload()) });
  assert.equal(retried.playerReviews['123'].observedAt, at(1));
});

test('HTTP, JSON and invalid metadata failures preserve prior counts and observation without touching offers or health', async () => {
  const previous = snapshot(123, { observedAt: at(-13), attemptedAt: at(-13) });
  const catalog = { events: [event(123)], stores: { steam: { ok: false, checkedAt: at(-2), lastErrors: ['upstream issue'] } },
    checkedAt: at(-2), refreshFailed: true, playerReviews: { '123': previous } };
  const before = structuredClone(catalog);
  for (const fetcher of [async () => new Response(null, { status: 503 }), async () => { throw new Error('Network failed'); },
    async () => new Response('{invalid', { headers: { 'Content-Type': 'application/json' } }),
    async () => Response.json({ query_summary: payload().response.query_summary }),
    async () => Response.json(payload({ total_reviews: 1 })), async () => Response.json(payload({ total_positive: '3262' }))]) {
    const next = await refreshPlayerReviews(catalog, { now, fetcher });
    assert.deepEqual(next.playerReviews['123'], { ...previous, attemptedAt: at(0) });
    assert.equal(next.events, catalog.events);
    assert.equal(next.stores, catalog.stores);
    assert.equal(next.checkedAt, catalog.checkedAt);
    assert.equal(next.refreshFailed, true);
    assert.deepEqual(catalog, before);
  }
  const stale = { ...catalog, playerReviews: { '123': { ...previous, observedAt: at(-25), attemptedAt: at(-25) } } };
  const next = await refreshPlayerReviews(stale, { now, fetcher: async () => new Response(null, { status: 503 }) });
  assert.equal(next.playerReviews['123'].observedAt, at(-25));
  assert.equal(playerReviewFor(next, 123, now), null);
});

test('HTTP 429 stops the remaining batch and does not record unattempted products', async () => {
  const calls = [];
  const catalog = { events: [event(100), event(101), event(102)] };
  const next = await refreshPlayerReviews(catalog, { now, fetcher: async url => {
    calls.push(appidFrom(url)); return new Response(null, { status: 429 });
  } });
  assert.deepEqual(calls, [100]);
  assert.deepEqual(Object.keys(next.playerReviews), ['100']);
  assert.equal(next.playerReviews['100'].observedAt, undefined);
});

test('a single failed request does not skip later eligible metadata and no work returns the original catalog', async () => {
  const calls = [];
  const next = await refreshPlayerReviews({ events: [event(100), event(101)] }, { now, fetcher: async url => {
    const appid = appidFrom(url); calls.push(appid);
    return appid === 100 ? new Response(null, { status: 503 }) : Response.json(payload());
  } });
  assert.deepEqual(calls, [100, 101]);
  assert.equal(playerReviewFor(next, 100, now), null);
  assert.equal(playerReviewFor(next, 101, now).percent, 95);
  for (const catalog of [{ events: [] }, { events: [event(123, { end: at(0) })] }]) {
    assert.equal(await refreshPlayerReviews(catalog, { now, fetcher: () => assert.fail('ineligible query') }), catalog);
  }
  const catalog = { events: [event(123)] };
  assert.equal(await refreshPlayerReviews(catalog, { now: 'bad', fetcher: () => assert.fail('invalid clock query') }), catalog);
});
