import { recentlyVerified, statusOf, verificationExpiresAt } from './events.mjs';
import { claimUrl, gamePath, storeOf } from './games.mjs';

const limit = 100;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;

function isManual(event) {
  if (event.verificationOwner === 'feed') return false;
  return event.verificationMethod === 'publisher' || event.verificationMethod === 'editorial' || event.verificationOwner === 'editorial';
}

function safeSource(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url.href : null;
  } catch { return null; }
}

function validObservation(value, now) {
  return verificationExpiresAt({ verifiedAt: value }, now) !== null;
}

function explicitlyWithdrawn(event, now) {
  // applyEpicReview's verify path sets reviewedAt === verifiedAt and removes
  // unconfirmedAt. Its withdraw path alone writes this newer, matching pair.
  // A publisher's generic unconfirmed flag does not establish a withdrawal.
  return storeOf(event) === 'epic' && event.verificationOwner === 'editorial' && event.verificationMethod === 'editorial' &&
    typeof event.editorialCampaignId === 'string' && /^[a-z\d]+(?:-[a-z\d]+)*$/.test(event.editorialCampaignId) &&
    typeof event.reviewId === 'string' && uuid.test(event.reviewId) &&
    [event.verifiedAt, event.reviewedAt, event.unconfirmedAt].every(value => validObservation(value, now)) &&
    Date.parse(event.reviewedAt) === Date.parse(event.unconfirmedAt) && Date.parse(event.reviewedAt) > Date.parse(event.verifiedAt);
}

export function manualReviewReport(catalog, now = new Date()) {
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog) || !Array.isArray(catalog.events) ||
      catalog.events.some(event => !event || typeof event !== 'object' || Array.isArray(event))) {
    throw new TypeError('A catalog with an events array of records is required.');
  }
  if (!(now instanceof Date) && typeof now !== 'string' && typeof now !== 'number') throw new TypeError('now must be a valid time.');
  const checked = new Date(now);
  if (!Number.isFinite(checked.getTime())) throw new TypeError('now must be a valid time.');

  const items = [];
  for (const event of catalog.events) {
    if (!isManual(event)) continue;
    const store = storeOf(event);
    if (!store || !['keep', 'trial'].includes(event.category) || typeof event.id !== 'string' || !event.id.trim() ||
        typeof event.title !== 'string' || !event.title.trim()) throw new TypeError('A manual review record has invalid identity or category.');
    // Ignore flags only when determining the scheduled window, never when
    // deciding whether the original offer needs a fresh manual decision.
    const window = { ...event };
    delete window.unconfirmedAt;
    delete window.announcedOnly;
    const windowState = statusOf(window, checked);
    if (windowState === 'ended') continue;

    const destination = claimUrl(event) || null;
    const expiresAt = verificationExpiresAt(event, checked);
    const withdrawn = explicitlyWithdrawn(event, checked);
    let reason = null;
    if (!withdrawn) {
      if (!expiresAt) reason = 'invalid-verification-time';
      else if (!destination) reason = 'invalid-claim-link';
      else if (event.unconfirmedAt) reason = 'offer-unconfirmed';
      else if (!recentlyVerified(event, checked)) reason = 'verification-expired';
      else if (statusOf(event, checked) === 'unconfirmed') reason = 'offer-unconfirmed';
    }
    items.push({
      id: event.id, title: event.title, store, category: event.category, gamePath: gamePath(event, catalog),
      verificationMethod: event.verificationMethod || 'editorial', windowState,
      status: withdrawn ? 'withdrawn' : reason ? 'needs-review' : 'fresh', reason,
      verifiedAt: typeof event.verifiedAt === 'string' ? event.verifiedAt : null,
      latestReviewAt: typeof event.reviewedAt === 'string' ? event.reviewedAt : null,
      reviewDueAt: withdrawn ? null : expiresAt,
      sourceUrl: safeSource(event.sourceUrl) || destination, storeUrl: destination
    });
  }
  items.sort((a, b) => Number(b.status === 'needs-review') - Number(a.status === 'needs-review') ||
    (a.reviewDueAt ? Date.parse(a.reviewDueAt) : Infinity) - (b.reviewDueAt ? Date.parse(b.reviewDueAt) : Infinity) ||
    a.id.localeCompare(b.id, 'en'));
  const summary = { total: items.length, needsReview: 0, fresh: 0, withdrawn: 0 };
  for (const item of items) summary[item.status === 'needs-review' ? 'needsReview' : item.status]++;
  return { checkedAt: checked.toISOString(), summary, limit, truncated: items.length > limit, items: items.slice(0, limit) };
}
