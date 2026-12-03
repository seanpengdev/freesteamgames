import assert from 'node:assert/strict';
import test from 'node:test';
import { manualReviewReport } from '../src/manual-reviews.mjs';
import { recentlyVerified, statusOf, verificationExpiresAt } from '../src/events.mjs';
import { applyEpicReview, mergeEpicPromotions } from '../src/epic-review.mjs';
import { refreshHealth } from '../src/health.mjs';

const now = new Date('2026-12-03T16:38:08Z');
const publisher = {
  id: 'arkheron-2026-12', appid: 3333850, productId: '3333850', gameSlug: 'arkheron', store: 'steam',
  title: 'Arkheron', category: 'trial', start: '2026-12-02', end: null, endDate: '2026-12-20',
  verifiedAt: '2026-12-03T08:27:08Z', verificationMethod: 'publisher',
  sourceUrl: 'https://www.arkheron.com/en_US/news/play-arkheron-free-with-friend-pass/',
  storeUrl: 'https://store.steampowered.com/app/3333850/?cc=us'
};
const catalog = events => ({ events });
const first = (event, clock = now) => manualReviewReport(catalog([event]), clock).items[0];

test('publisher evidence expires at the original 24-hour boundary independently of automated store health', () => {
  const due = '2026-12-04T08:27:08.000Z';
  const fresh = first(publisher, new Date(Date.parse(due) - 1));
  assert.equal(fresh.status, 'fresh');
  assert.equal(fresh.reason, null);
  assert.equal(fresh.reviewDueAt, due);
  assert.equal(fresh.verifiedAt, publisher.verifiedAt);
  assert.equal(fresh.latestReviewAt, null);
  assert.equal(fresh.gamePath, '/game/arkheron/');
  assert.equal(fresh.sourceUrl, publisher.sourceUrl);
  const expired = first(publisher, due);
  assert.equal(expired.windowState, 'active');
  assert.equal(expired.status, 'needs-review');
  assert.equal(expired.reason, 'verification-expired');
  assert.equal(expired.reviewDueAt, due);
  const stores = Object.fromEntries(['steam', 'epic', 'gog'].map(store => [store, { ok: true, checkedAt: due, attemptedAt: due }]));
  assert.equal(refreshHealth({ catalog: { ...catalog([publisher]), stores }, ok: true }, due).status, 'healthy');
  assert.equal(recentlyVerified(publisher, due), false);
});

function epicReview() {
  const sourceUrl = 'https://store.epicgames.com/en-US/p/review-sample';
  const input = { version: 1, action: 'verify', campaignId: 'review-sample', observedAt: '2026-12-03T16:00:00Z',
    reviewer: 'Read-only fixture', title: 'Review Sample', storeUrl: sourceUrl, sourceUrl, end: '2026-12-10T16:00:00Z',
    evidence: 'US base game, normally paid, free permanent license.', deadlineEvidence: 'December 10, 16:00 UTC',
    region: 'US', currency: 'USD', originalPrice: 999, currentPrice: 0, baseGame: true, fullGame: true,
    platforms: ['windows'], freeToKeep: true, couponRequired: false, subscriptionRequired: false, keyRequired: false };
  const verified = applyEpicReview({ catalog: catalog([]), input, now, reviewId: '00000000-0000-4000-8000-000000000001' });
  const withdrawn = applyEpicReview({ catalog: verified.catalog, input: { version: 1, action: 'withdraw', campaignId: input.campaignId,
    observedAt: '2026-12-03T16:30:00Z', reviewer: input.reviewer, sourceUrl, reason: 'Paid again.' },
    now, reviewId: '00000000-0000-4000-8000-000000000002' });
  return { input, verified, withdrawn };
}

test('actual Epic verify, withdraw and reverify records keep their evidence clocks; feed takeover leaves the manual report', () => {
  const { input, verified, withdrawn } = epicReview();
  assert.equal(first(verified.event).status, 'fresh');
  const removed = first(withdrawn.event, '2026-12-05T16:00:00Z');
  assert.equal(removed.status, 'withdrawn');
  assert.equal(removed.reason, null);
  assert.equal(removed.reviewDueAt, null);
  assert.equal(removed.verifiedAt, verified.event.verifiedAt);
  assert.equal(removed.latestReviewAt, withdrawn.event.reviewedAt);
  assert.deepEqual(manualReviewReport(withdrawn.catalog, now).summary, { total: 1, needsReview: 0, fresh: 0, withdrawn: 1 });
  const restored = applyEpicReview({ catalog: withdrawn.catalog, input: { ...input, observedAt: '2026-12-03T16:35:00Z' },
    now, reviewId: '00000000-0000-4000-8000-000000000003' });
  assert.equal(first(restored.event).status, 'fresh');
  assert.equal(first(restored.event).reviewDueAt, '2026-12-04T16:35:00.000Z');
  const feed = { id: 'epic-source-1', store: 'epic', productId: 'sample-namespace', title: input.title, category: 'keep',
    start: '2026-12-03T15:00:00Z', end: input.end, verifiedAt: now.toISOString(), storeUrl: input.storeUrl, sourceUrl: input.sourceUrl };
  const takeover = mergeEpicPromotions(restored.catalog.events, [feed], now);
  assert.ok(takeover[0].reviewId && takeover[0].editorialCampaignId);
  assert.equal(manualReviewReport(catalog(takeover), now).summary.total, 0);
  assert.equal(first({ ...publisher, verificationOwner: 'feed' }), undefined);
});

test('generic unconfirmed flags and incomplete or future withdrawal evidence are not treated as intentional withdrawals', () => {
  const { withdrawn } = epicReview();
  assert.equal(first({ ...publisher, unconfirmedAt: '2026-12-03T16:00:00Z' }).reason, 'offer-unconfirmed');
  for (const change of [{ verificationOwner: undefined }, { reviewId: undefined }, { editorialCampaignId: undefined },
    { reviewedAt: withdrawn.event.verifiedAt }, { unconfirmedAt: '2026-12-03T16:31:00Z' },
    { reviewedAt: '2026-12-04T16:30:00Z', unconfirmedAt: '2026-12-04T16:30:00Z' }]) {
    const row = first({ ...withdrawn.event, ...change });
    assert.equal(row.status, 'needs-review');
    assert.equal(row.reason, 'offer-unconfirmed');
    assert.equal(row.reviewDueAt, '2026-12-04T16:00:00.000Z');
  }
});

test('upcoming announcements stay in the report without claiming live availability or suppressing unconfirmed flags', () => {
  const event = { ...publisher, start: '2026-12-05T16:00:00Z', end: '2026-12-10T16:00:00Z', endDate: undefined, announcedOnly: true };
  const row = first(event);
  assert.equal(row.windowState, 'upcoming');
  assert.equal(row.status, 'fresh');
  assert.equal(row.reason, null);
  const flagged = first({ ...event, unconfirmedAt: now.toISOString() });
  assert.equal(flagged.windowState, 'upcoming');
  assert.equal(flagged.reason, 'offer-unconfirmed');
  const starts = new Date(event.start);
  const rechecked = first({ ...event, verifiedAt: starts.toISOString() }, starts);
  assert.equal(rechecked.windowState, 'active');
  assert.equal(rechecked.reason, 'offer-unconfirmed');
  assert.equal(first(event, '2026-12-04T08:27:08Z').reason, 'verification-expired');
});

test('date-only deadlines retain Pacific-day behavior; ended records are excluded even when flagged', () => {
  const before = { ...publisher, verifiedAt: '2026-12-20T07:30:00Z' };
  assert.equal(first(before, '2026-12-20T07:59:59Z').status, 'fresh');
  const uncertain = first(before, '2026-12-20T08:00:00Z');
  assert.equal(uncertain.windowState, 'unconfirmed');
  assert.equal(uncertain.reason, 'offer-unconfirmed');
  assert.equal(uncertain.reviewDueAt, '2026-12-21T07:30:00.000Z');
  assert.equal(first({ ...before, unconfirmedAt: '2026-12-20T10:00:00Z' }, '2026-12-21T08:00:00Z'), undefined);
  assert.equal(first({ ...publisher, end: now.toISOString(), unconfirmedAt: now.toISOString() }), undefined);
  assert.equal(statusOf(publisher, '2026-12-21T08:00:00Z'), 'ended');
});

test('invalid and future verification times have no invented due date; open-ended expired records still need review', () => {
  for (const verifiedAt of [undefined, null, 0, '', 'invalid', '2026-12-03', '2026-12-03T08:27:08',
    '2026-02-30T08:27:08Z', '2026-12-03T16:38:08.001Z']) {
    const row = first({ ...publisher, verifiedAt });
    assert.equal(row.status, 'needs-review');
    assert.equal(row.reason, 'invalid-verification-time');
    assert.equal(row.reviewDueAt, null);
    assert.equal(verificationExpiresAt({ verifiedAt }, now), null);
  }
  const open = { ...publisher, end: null, endDate: undefined };
  assert.equal(first(open).windowState, 'active');
  const old = first(open, '2026-12-04T08:27:08Z');
  assert.equal(old.windowState, 'unconfirmed');
  assert.equal(old.reason, 'verification-expired');
  assert.equal(verificationExpiresAt({ verifiedAt: '2026-12-03T03:27:08-05:00' }, now), '2026-12-04T08:27:08.000Z');
  assert.equal(verificationExpiresAt(publisher, 'invalid'), null);
  assert.equal(verificationExpiresAt(publisher, Symbol('invalid clock')), null);
});

test('unsafe source links fall back to official claims and invalid claim links remain an actionable reason', () => {
  for (const sourceUrl of ['http://www.arkheron.com/news', 'javascript:alert(1)', 'https://user:pass@example.test/news',
    'https://example.test:8443/news', null]) {
    const row = first({ ...publisher, sourceUrl });
    assert.equal(row.sourceUrl, publisher.storeUrl);
    assert.equal(row.storeUrl, publisher.storeUrl);
    assert.equal(row.status, 'fresh');
  }
  const invalid = first({ ...publisher, storeUrl: 'https://evil.test/app/3333850/' });
  assert.equal(invalid.reason, 'invalid-claim-link');
  assert.equal(invalid.storeUrl, null);
  assert.equal(invalid.sourceUrl, publisher.sourceUrl);
  const both = first({ ...publisher, sourceUrl: 'javascript:alert(1)', storeUrl: 'https://evil.test/app/3333850/' });
  assert.equal(both.sourceUrl, null);
});

test('needs-review items sort first and summary counts include records beyond the fixed 100-item limit', () => {
  const { withdrawn } = epicReview();
  const events = Array.from({ length: 105 }, (_, i) => ({ ...publisher, id: 'fresh-' + String(i).padStart(3, '0') }));
  events.push({ ...publisher, id: 'expired', verifiedAt: '2026-12-01T08:27:08Z' },
    { ...publisher, id: 'invalid', verifiedAt: 'invalid' }, withdrawn.event,
    { ...publisher, id: 'ended', end: '2026-12-02T00:00:00Z' },
    { ...publisher, id: 'automatic', verificationMethod: undefined });
  const report = manualReviewReport(catalog(events), now);
  assert.equal(report.limit, 100);
  assert.equal(report.items.length, 100);
  assert.equal(report.truncated, true);
  assert.deepEqual(report.summary, { total: 108, needsReview: 2, fresh: 105, withdrawn: 1 });
  assert.deepEqual(report.items.slice(0, 3).map(row => row.id), ['expired', 'invalid', 'fresh-000']);
  const sorted = manualReviewReport(catalog([
    { ...publisher, id: 'later', verifiedAt: '2026-12-01T09:00:00Z' },
    { ...publisher, id: 'earlier-z', verifiedAt: '2026-12-01T08:00:00Z' },
    { ...publisher, id: 'earlier-a', verifiedAt: '2026-12-01T08:00:00Z' }
  ]), now);
  assert.deepEqual(sorted.items.map(row => row.id), ['earlier-a', 'earlier-z', 'later']);
});

test('reporting is read-only and malformed inputs fail instead of producing a clean report', () => {
  const { withdrawn } = epicReview();
  const data = { events: [publisher, withdrawn.event], checkedAt: '2026-12-01T00:00:00Z', stores: { steam: { ok: false } } };
  const before = structuredClone(data);
  Object.freeze(data.events); Object.freeze(data);
  const report = manualReviewReport(data, now);
  assert.equal(report.checkedAt, now.toISOString());
  assert.deepEqual(data, before);
  assert.equal(manualReviewReport(catalog([]), now).truncated, false);
  for (const invalid of [null, [], {}, { events: null }, { events: [null] }, { events: [[]] }]) {
    assert.throws(() => manualReviewReport(invalid, now), /catalog/);
  }
  for (const clock of [null, false, {}, [], 'invalid', new Date(NaN), NaN]) {
    assert.throws(() => manualReviewReport(catalog([]), clock), /valid time/);
  }
  for (const change of [{ store: 'unknown' }, { id: '' }, { title: null }, { category: 'dlc' }]) {
    assert.throws(() => manualReviewReport(catalog([{ ...publisher, ...change }]), now), /identity or category/);
  }
  assert.throws(() => manualReviewReport(catalog([{ ...withdrawn.event, store: 'unknown' }]), now), /identity or category/);
});
