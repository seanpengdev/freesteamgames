import { STORE_NAMES } from './games.mjs';

// Operator freshness is deliberately stricter than the 24-hour public claim window.
export const REFRESH_STALE_AFTER_MS = 3 * 60 * 60 * 1000;

export function boundedErrors(errors) {
  return [...new Set(errors.map(error => String(error).replace(/[\u0000-\u001f\u007f]/g, ' ').trim())
    .filter(Boolean))].slice(0, 5).map(error => error.slice(0, 240));
}

function timestamp(value, now) {
  const time = typeof value === 'string' && value ? Date.parse(value) : NaN;
  return Number.isFinite(time) && time <= now ? time : null;
}

function failures(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function refreshHealth(state, now = new Date()) {
  const time = new Date(now).getTime();
  const catalog = state.catalog || {};
  const stores = Object.fromEntries(Object.keys(STORE_NAMES).map(store => {
    const record = catalog.stores?.[store] ?? (store === 'steam' ? {
      ok: state.ok, checkedAt: catalog.checkedAt, attemptedAt: state.attemptedAt
    } : {});
    const success = timestamp(record.checkedAt, time);
    // Older snapshots store the successful check but not the attempt separately.
    const attemptValue = record.attemptedAt || (record.ok === true ? record.checkedAt : null);
    const attempt = timestamp(attemptValue, time);
    const invalidTimestamp = Boolean((record.checkedAt && success === null) || (attemptValue && attempt === null) ||
      (success !== null && attempt !== null && success > attempt));
    let status;
    if (!Number.isFinite(time) || invalidTimestamp || success === null || attempt === null) status = 'unknown';
    else if (time - success >= REFRESH_STALE_AFTER_MS || time - attempt >= REFRESH_STALE_AFTER_MS) status = 'stale';
    else if (record.ok === false) status = 'degraded';
    else status = record.ok === true ? 'healthy' : 'unknown';
    const failedSince = timestamp(record.failedSince, time);
    return [store, {
      status,
      lastSuccessAt: success === null ? null : new Date(success).toISOString(),
      lastAttemptAt: attempt === null ? null : new Date(attempt).toISOString(),
      secondsSinceSuccess: success === null ? null : Math.floor((time - success) / 1000),
      secondsSinceAttempt: attempt === null ? null : Math.floor((time - attempt) / 1000),
      consecutiveFailures: failures(record.consecutiveFailures),
      failedSince: failedSince === null ? null : new Date(failedSince).toISOString(),
      lastErrors: boundedErrors(Array.isArray(record.lastErrors) ? record.lastErrors : []),
      ...(invalidTimestamp ? { invalidTimestamp: true } : {})
    }];
  }));
  const statuses = Object.values(stores).map(store => store.status);
  const status = ['stale', 'unknown', 'degraded'].find(value => statuses.includes(value)) || 'healthy';
  return { ok: status === 'healthy', status, staleAfterSeconds: REFRESH_STALE_AFTER_MS / 1000, stores };
}

export function publicCatalog(catalog) {
  const { discovery, ...visible } = catalog;
  if (!catalog.stores) return visible;
  // Diagnostics belong to authenticated operations, not the public giveaway feed.
  const stores = Object.fromEntries(Object.entries(catalog.stores).map(([store, record]) => [store, {
    ok: record.ok, checkedAt: record.checkedAt, attemptedAt: record.attemptedAt
  }]));
  return { ...visible, stores };
}
