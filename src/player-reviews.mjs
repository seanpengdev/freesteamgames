import { recentlyVerified, statusOf, verificationExpiresAt } from './events.mjs';
import { claimUrl } from './games.mjs';
import { steamReviewSourceFor } from './review-sources.mjs';

const scope = 'steam-purchases-all-languages';
const hour = 60 * 60 * 1000;
const endpoint = 'https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/';

function pastInstant(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ||
      +value.slice(11, 13) > 23 || +value.slice(14, 16) > 59 || +value.slice(17, 19) > 59 ||
      !verificationExpiresAt({ verifiedAt: value }, now)) return NaN;
  return Date.parse(value);
}

function counts(value) {
  return value && ['positive', 'negative', 'total'].every(key => Number.isSafeInteger(value[key]) && value[key] >= 0) &&
    Number.isSafeInteger(value.positive + value.negative) && value.positive + value.negative === value.total;
}

function savedReviews(catalog) {
  const value = catalog?.playerReviews;
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function snapshotFor(catalog, appid, now) {
  if (!Number.isSafeInteger(appid) || appid <= 0) return null;
  const value = savedReviews(catalog)[String(appid)];
  if (!value || value.appid !== appid || value.scope !== scope || !counts(value)) return null;
  const observed = pastInstant(value.observedAt, now);
  const attempted = pastInstant(value.attemptedAt, now);
  if (!Number.isFinite(observed) || !Number.isFinite(attempted) || attempted < observed) return null;
  return { appid, scope, positive: value.positive, negative: value.negative, total: value.total,
    observedAt: new Date(observed).toISOString(), attemptedAt: new Date(attempted).toISOString() };
}

export function playerReviewFor(catalog, appid, now = new Date()) {
  const time = new Date(now);
  if (!Number.isFinite(time.getTime())) return null;
  const snapshot = snapshotFor(catalog, appid, time);
  if (!snapshot) return null;
  const expiresAt = verificationExpiresAt({ verifiedAt: snapshot.observedAt }, time);
  if (!expiresAt || time.getTime() >= Date.parse(expiresAt)) return null;
  return { ...snapshot, percent: snapshot.total ? Math.round(snapshot.positive / snapshot.total * 100) : null, expiresAt };
}

function ending(event) {
  const value = Date.parse(event.end || event.endDate);
  return Number.isFinite(value) ? value : Infinity;
}

function eligibleSources(catalog, now) {
  const events = Array.isArray(catalog?.events) ? catalog.events : [];
  const ordered = events.filter(event => event && ['keep', 'trial'].includes(event.category) &&
    recentlyVerified(event, now) && claimUrl(event) && ['active', 'upcoming'].includes(statusOf(event, now)))
    .sort((a, b) => Number(b.category === 'keep') - Number(a.category === 'keep') || ending(a) - ending(b));
  const sources = new Map();
  for (const event of ordered) {
    const source = steamReviewSourceFor(event, now);
    if (source && !sources.has(source.appid)) sources.set(source.appid, source);
  }
  return [...sources.values()];
}

export async function refreshPlayerReviews(catalog, { now = new Date(), fetcher = fetch } = {}) {
  now = new Date(now);
  if (!Number.isFinite(now.getTime())) return catalog;
  const saved = savedReviews(catalog);
  const pending = eligibleSources(catalog, now).filter(({ appid }) => {
    const snapshot = snapshotFor(catalog, appid, now);
    if (snapshot && now.getTime() - Date.parse(snapshot.observedAt) < 12 * hour) return false;
    const attempted = pastInstant(saved[String(appid)]?.attemptedAt, now);
    return !Number.isFinite(attempted) || now.getTime() - attempted >= hour;
  }).slice(0, 4);
  if (!pending.length) return catalog;
  const playerReviews = { ...saved };
  const timestamp = now.toISOString();
  for (const { appid } of pending) {
    // A failed attempt has no observation time unless a valid prior snapshot
    // exists. Keep its original evidence, including when it has become stale.
    playerReviews[String(appid)] = { ...(snapshotFor(catalog, appid, now) || { appid, scope }), attemptedAt: timestamp };
    try {
      const url = new URL(endpoint);
      url.searchParams.set('input_json', JSON.stringify({ appid, filter: 1, languages: ['all'], review_type: 0,
        purchase_type: 0, num_per_page: 1, filter_offtopic_activity: true, display_language: 'english' }));
      const response = await fetcher(url.href, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8_000) });
      if (response.status === 429) break;
      if (!response.ok) continue;
      const summary = (await response.json())?.response?.query_summary;
      const value = summary && { positive: summary.total_positive, negative: summary.total_negative, total: summary.total_reviews };
      if (!counts(value)) continue;
      playerReviews[String(appid)] = { appid, scope, ...value, observedAt: timestamp, attemptedAt: timestamp };
    } catch { /* Optional metadata cannot fail or renew an offer verification. */ }
  }
  return { ...catalog, playerReviews };
}
