import assert from 'node:assert/strict';
import test from 'node:test';
import { applyEpicReview, mergeEpicPromotions } from '../src/epic-review.mjs';
import { renderHome } from '../src/render.mjs';

const now = new Date('2026-12-03T13:00:00.000Z');
const observedAt = '2026-12-03T12:30:00.000Z';
const end = '2026-12-06T16:00:00.000Z';
const url = 'https://store.epicgames.com/en-US/p/example-game';
const reviewId = '00000000-0000-4000-8000-000000000001';
const nextId = '00000000-0000-4000-8000-000000000002';
const thirdId = '00000000-0000-4000-8000-000000000003';
function review(overrides = {}) {
  return { version: 1, action: 'verify', campaignId: 'example-game-2026-12', title: 'Example Game',
    storeUrl: url, sourceUrl: url, observedAt, end, region: 'US', currency: 'USD', originalPrice: 1499, currentPrice: 0,
    baseGame: true, fullGame: true, platforms: ['windows'], freeToKeep: true,
    couponRequired: false, subscriptionRequired: false, keyRequired: false, reviewer: 'Local fixture reviewer',
    evidence: 'The US store shows $14.99 crossed out, Free, and a permanent base-game license.',
    deadlineEvidence: 'Free until Dec 6, 2026 at 16:00 UTC.', ...overrides };
}
function apply(input = review(), overrides = {}) {
  return applyEpicReview({ catalog: { events: [] }, input, now, reviewId, ...overrides });
}
function automated(overrides = {}) {
  return { id: 'epic-offer01-1796212800000', store: 'epic', productId: 'namespace01', title: 'Renamed Example',
    category: 'keep', start: '2026-12-02T12:00:00.000Z', end, verifiedAt: now.toISOString(),
    storeUrl: url, sourceUrl: url, region: 'US', originalPrice: '$14.99', ...overrides };
}

test('editorial reviews keep observed evidence time and put detailed attestations only in the separate audit entry', () => {
  const catalog = { events: [], checkedAt: '2026-12-02T00:00:00Z', stores: { epic: { ok: false } } };
  const result = apply(review({ observedAt: '2026-12-03T07:30:00-05:00', recommendation: 'For fans of careful exploration.' }), { catalog });
  assert.equal(result.changed, true);
  assert.equal(result.event.verifiedAt, observedAt);
  assert.equal(result.event.start, observedAt);
  assert.equal(result.event.startEvidence, 'first-verified');
  assert.equal(result.event.id, 'epic-editorial-example-game-2026-12');
  assert.equal(result.event.gameSlug, 'example-game');
  assert.equal(result.event.productId, url);
  assert.equal(result.event.reviewId, reviewId);
  assert.equal(result.event.verificationOwner, 'editorial');
  assert.equal(result.event.verificationMethod, 'editorial');
  assert.deepEqual(result.event.facts, { platforms: ['windows'], playModes: [], sourceUrl: url, observedAt });
  assert.equal(result.auditEntry.recordedAt, now.toISOString());
  assert.equal(result.auditEntry.eventId, result.event.id);
  assert.equal(result.auditEntry.input.observedAt, observedAt);
  assert.equal(result.auditEntry.input.reviewer, 'Local fixture reviewer');
  assert.equal(result.auditEntry.input.deadlineEvidence, review().deadlineEvidence);
  assert.equal(result.catalog.checkedAt, catalog.checkedAt);
  assert.deepEqual(result.catalog.stores, catalog.stores);
  assert.deepEqual(catalog.events, []);
  for (const field of ['reviewer', 'evidence', 'deadlineEvidence', 'input', 'editorialHistory', 'auditEntry']) {
    assert.equal(result.event[field], undefined);
    assert.equal(result.catalog[field], undefined);
  }
});

test('Epic feed updates preserve independent requirements until explicitly replaced or cleared',()=>{
  const requirements={minimum:[{platform:'windows',memory:'8 GB RAM'}],sourceUrl:url,observedAt};
  for(const previous of [requirements,null]){
    const old=automated({requirements:previous});
    const [updated]=mergeEpicPromotions([old],[automated()],now);
    assert.deepEqual(updated.requirements,previous);
    const [cleared]=mergeEpicPromotions([old],[automated({requirements:null})],now);
    assert.equal(cleared.requirements,null);
  }
});

test('reviews require explicit complete US free-to-keep evidence and reject incomplete, stale, future or ambiguous inputs', () => {
  for (const field of ['version', 'reviewer', 'deadlineEvidence', 'evidence', 'sourceUrl', 'observedAt', 'end', 'baseGame',
    'fullGame', 'freeToKeep', 'couponRequired', 'subscriptionRequired', 'keyRequired']) {
    const input = review(); delete input[field];
    assert.throws(() => apply(input), undefined, field);
  }
  for (const override of [{ extra: true }, { currency: 'JPY' }, { region: 'JP' }, { originalPrice: 0 },
    { originalPrice: '1499' }, { currentPrice: 100 }, { baseGame: 'true' }, { fullGame: false },
    { couponRequired: true }, { subscriptionRequired: true }, { keyRequired: true }, { freeToKeep: false },
    { platforms: ['android'] }, { platforms: [] }, { platforms: ['windows', 'windows'] },
    { observedAt: '2026-12-02T13:00:00Z' }, { observedAt: '2026-12-03T13:00:01Z' },
    { observedAt: '2026-12-03T12:30:00' }, { end: '2026-12-03T13:00:00Z' }, { end: '2026-12-06' },
    { end: '2026-02-30T16:00:00Z' }, { end: '2026-12-06T24:00:00Z' },
    { start: '2026-12-03T12:31:00Z' }, { deadlineEvidence: 'Until Sunday afternoon.' },
    { storeUrl: url.replace('en-US', 'ja') }, { sourceUrl: 'https://competitor.example/game' },
    { sourceUrl: url + '?country=US' }, { sourceUrl: url + '-different' }, { sourceUrl: 'https://store.epicgames.com.evil.example/en-US/news/free' },
    { reviewer: 'name\nother' }, { recommendation: 'x'.repeat(301) }, { image: 'https://evil.example/image.jpg' },
    { campaignId: '../escape' }, { productId: url }]) {
    assert.throws(() => apply(review(override)), undefined, JSON.stringify(override));
  }
  assert.throws(() => apply(review(), { reviewId: '../audit' }), /UUID/);
  const valid = apply(review({ platforms: ['macos', 'windows'], sourceUrl: 'https://store.epicgames.com/en-US/news/free-week',
    start: '2026-12-02T12:00:00Z', image: 'https://cdn1.epicgames.com/image.jpg' }));
  assert.deepEqual(valid.auditEntry.input.platforms, ['macos', 'windows']);
  assert.equal(valid.event.startEvidence, undefined);
  assert.deepEqual(valid.event.facts.platforms, ['macos', 'windows']);
  assert.equal(valid.event.facts.sourceUrl, url);
});

test('replaying an immutable review never renews the evidence, including a safe retry after expiry', () => {
  const first = apply();
  const replay = apply(review(), { catalog: first.catalog, now: new Date(+now + 60_000) });
  assert.equal(replay.changed, false);
  assert.equal(replay.catalog, first.catalog);
  assert.equal(replay.event.verifiedAt, observedAt);
  assert.equal(replay.event.facts.observedAt, observedAt);
  const expiredRetry = apply(review(), { catalog: first.catalog, now: new Date('2026-12-07T13:00:00Z') });
  assert.equal(expiredRetry.changed, false);
  assert.equal(expiredRetry.event.verifiedAt, observedAt);
  assert.throws(() => apply(review(), { now: new Date(+now + 86_400_000) }), /24 hours/);
  assert.throws(() => apply(review({ observedAt: now.toISOString() }), { catalog: first.catalog }), /same reviewId/);
  assert.throws(() => apply(review(), { catalog: first.catalog, reviewId: nextId }), /older or equal/);
  assert.throws(() => apply(review({ observedAt: '2026-12-03T12:00:00Z' }), { catalog: first.catalog, reviewId: nextId }), /older or equal/);
  const fresh = apply(review({ observedAt: now.toISOString() }), { catalog: first.catalog, reviewId: nextId });
  assert.equal(fresh.event.verifiedAt, now.toISOString());
  assert.equal(fresh.event.start, observedAt);
  assert.equal(fresh.event.id, first.event.id);
  assert.equal(fresh.event.editorialFirstObservedAt, observedAt);
});

test('withdrawals retain the prior verification and deadline; a new current observation can restore the same campaign', () => {
  const first = apply();
  const input = { version: 1, action: 'withdraw', campaignId: review().campaignId, observedAt: now.toISOString(),
    sourceUrl: url, reason: 'The US product page again shows a paid purchase price.', reviewer: 'Local fixture reviewer' };
  const removed = apply(input, { catalog: first.catalog, reviewId: nextId });
  assert.equal(removed.event.unconfirmedAt, now.toISOString());
  assert.equal(removed.event.verifiedAt, observedAt);
  assert.equal(removed.event.end, end);
  assert.deepEqual(removed.event.facts, first.event.facts);
  assert.equal(removed.event.reason, undefined);
  assert.equal(removed.auditEntry.input.reason, input.reason);
  assert.doesNotMatch(renderHome(removed.catalog, now, 'https://example.test'), /data-offer-action="claim"/);
  assert.throws(() => apply({ ...input, reviewer: undefined }), /reviewer/);
  assert.throws(() => apply(input), /existing editorial campaign/);
  const restoredAt = new Date(+now + 60_000);
  const restored = apply(review({ observedAt: restoredAt.toISOString() }), { catalog: removed.catalog, now: restoredAt, reviewId: thirdId });
  assert.equal(restored.event.id, first.event.id);
  assert.equal(restored.event.gameSlug, first.event.gameSlug);
  assert.equal(restored.event.unconfirmedAt, undefined);
});

test('feed omissions preserve editorial evidence, whose Claim expires exactly 24 hours after observation', () => {
  const first = apply();
  const merged = mergeEpicPromotions(first.catalog.events, [], now);
  assert.deepEqual(merged, first.catalog.events);
  const boundary = new Date(Date.parse(observedAt) + 86_400_000);
  assert.match(renderHome(first.catalog, new Date(+boundary - 1), 'https://example.test'), /data-offer-action="claim"/);
  assert.doesNotMatch(renderHome(first.catalog, boundary, 'https://example.test'), /data-offer-action="claim"/);
  const expired = mergeEpicPromotions(first.catalog.events, [], boundary);
  assert.equal(expired[0].verifiedAt, observedAt);
  assert.equal(expired[0].unconfirmedAt, undefined);
});

test('official takeover preserves public identity and audit reference, then follows feed withdrawal and recovery', () => {
  const first = apply(review({ recommendation: 'For fans of careful exploration.' }));
  const [adopted] = mergeEpicPromotions(first.catalog.events, [automated()], now);
  assert.equal(adopted.id, first.event.id);
  assert.equal(adopted.gameSlug, first.event.gameSlug);
  assert.equal(adopted.reviewId, reviewId);
  assert.equal(adopted.feedEventId, automated().id);
  assert.equal(adopted.verificationOwner, 'feed');
  assert.equal(adopted.verifiedAt, now.toISOString());
  assert.equal(adopted.productId, 'namespace01');
  assert.equal(adopted.recommendation, first.event.recommendation);
  assert.deepEqual(adopted.facts, first.event.facts);
  assert.equal(adopted.facts.observedAt, observedAt);
  const later = new Date(+now + 60_000);
  const missing = mergeEpicPromotions([adopted], [], later);
  assert.equal(missing[0].unconfirmedAt, later.toISOString());
  assert.equal(missing[0].verifiedAt, now.toISOString());
  const recovered = mergeEpicPromotions(missing, [automated({ verifiedAt: later.toISOString() })], later);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].id, first.event.id);
  assert.equal(recovered[0].unconfirmedAt, undefined);
  assert.equal(recovered[0].verifiedAt, later.toISOString());
  assert.equal(recovered[0].facts.observedAt, observedAt);
  const freshFacts = { platforms: ['windows', 'macos'], playModes: ['single-player'], sourceUrl: url, observedAt: later.toISOString() };
  assert.deepEqual(mergeEpicPromotions(recovered, [automated({ facts: freshFacts })], later)[0].facts, freshFacts);
  assert.equal(mergeEpicPromotions(recovered, [automated({ facts: null })], later)[0].facts, null);
  assert.throws(() => mergeEpicPromotions(recovered, [automated(), automated({ id: 'ambiguous-second-offer' })], later), /merge conflict/);
});

test('later promotions use their own identity and evidence instead of inheriting the previous manual campaign', () => {
  const first = apply();
  const future = automated({ id: 'epic-offer01-next', start: end, end: '2026-12-10T16:00:00.000Z', announcedOnly: true });
  const mixed = mergeEpicPromotions(first.catalog.events, [future], now);
  assert.equal(mixed.length, 2);
  assert.deepEqual(mixed[0], first.event);
  assert.equal(mixed[1].reviewId, undefined);
  assert.equal(mixed[1].editorialCampaignId, undefined);
  assert.equal(mixed[1].facts, undefined);
  assert.equal(mixed[1].gameSlug, first.event.gameSlug);
  const nextAt = new Date('2026-12-07T13:00:00Z');
  const opened = mergeEpicPromotions(first.catalog.events, [{ ...future, announcedOnly: false, verifiedAt: nextAt.toISOString() }], nextAt);
  assert.equal(opened.length, 2);
  assert.equal(opened[0].verifiedAt, observedAt);
  assert.equal(opened[1].verifiedAt, nextAt.toISOString());
  assert.equal(opened[1].gameSlug, first.event.gameSlug);
  assert.throws(() => apply(review({ observedAt: nextAt.toISOString(), end: future.end }), {
    catalog: first.catalog, now: nextAt, reviewId: nextId }), /new campaignId/);
  const next = apply(review({ campaignId: 'example-game-next', observedAt: nextAt.toISOString(), end: future.end }), {
    catalog: first.catalog, now: nextAt, reviewId: nextId });
  assert.equal(next.catalog.events.length, 2);
  assert.notEqual(next.event.id, first.event.id);
  assert.equal(next.event.gameSlug, first.event.gameSlug);
  assert.equal(next.event.verifiedAt, nextAt.toISOString());
});

test('manual reviews reuse an already known matching feed event and reject overlapping or ambiguous campaigns', () => {
  const known = automated({ verifiedAt: '2026-12-03T12:00:00Z', gameSlug: 'stable-page' });
  const first = apply(review(), { catalog: { events: [known] } });
  assert.equal(first.catalog.events.length, 1);
  assert.equal(first.event.id, known.id);
  assert.equal(first.event.gameSlug, 'stable-page');
  assert.equal(first.event.feedEventId, known.id);
  assert.throws(() => apply(review({ campaignId: 'another-overlapping-campaign' }), { catalog: first.catalog, reviewId: nextId }), /identity conflict/);
  assert.throws(() => apply(review({ storeUrl: url + '-other', sourceUrl: url + '-other' }), { catalog: first.catalog, reviewId: nextId }), /change its product/);
  assert.throws(() => mergeEpicPromotions(first.catalog.events, [automated(), automated({ id: 'other-id' })], now), /merge conflict/);
  assert.throws(() => mergeEpicPromotions([first.event, { ...first.event, id: 'duplicate' }], [automated()], now), /merge conflict/);
});

test('a new manual campaign shares a known product page without inheriting its ended feed campaign or matching by title', () => {
  const old = automated({ start: '2026-11-20T16:00:00Z', end: '2026-11-27T16:00:00Z',
    verifiedAt: '2026-11-25T12:00:00Z', gameSlug: 'original-game-page' });
  const added = apply(review(), { catalog: { events: [old] } });
  assert.equal(added.catalog.events.length, 2);
  assert.equal(added.event.gameSlug, old.gameSlug);
  assert.notEqual(added.event.id, old.id);
  assert.equal(added.event.feedEventId, undefined);
  assert.equal(added.event.verifiedAt, observedAt);
  assert.equal(added.event.start, observedAt);
  assert.equal(added.catalog.events[0].verifiedAt, old.verifiedAt);
  const unrelated = apply(review(), { catalog: { events: [{ ...old, title: 'Example Game', storeUrl: url + '-different', gameSlug: 'example-game' }] } });
  assert.notEqual(unrelated.event.gameSlug, 'example-game');
  const conflicting = { ...old, id: 'conflicting-product', productId: 'othernamespace', gameSlug: 'contradictory-page' };
  assert.throws(() => apply(review(), { catalog: { events: [old, conflicting] } }), /product page merge conflict/);
  assert.throws(() => mergeEpicPromotions([old, conflicting], [automated({ id: 'new-campaign' })], now), /product page merge conflict/);
});
