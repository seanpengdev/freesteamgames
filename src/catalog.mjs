import { readEpicPromotions } from './epic.mjs';
import { readGogOffers } from './gog.mjs';
import { refreshCatalog as refreshSteam } from './refresh-core.mjs';
import { persistGameSlugs, STORE_NAMES, storeOf } from './games.mjs';
import { boundedErrors } from './health.mjs';
import { mergeEpicPromotions } from './epic-review.mjs';
import { refreshPlayerReviews } from './player-reviews.mjs';

function mergeGogPromotions(previous, current, now) {
  const sourceKey = offer => JSON.stringify([String(offer.productId), offer.sourceOfferId || offer.id]);
  const matched = new Map(), additions = [], sources = new Set();
  for (const offer of current) {
    const key = sourceKey(offer);
    // Product + homepage section identifies a source slot, not an indefinitely
    // reusable campaign. Only a still-open observation can be continued.
    const candidates = previous.filter(old => sourceKey(old) === key && Date.parse(old.end) > now.getTime());
    if (sources.has(key) || candidates.length > 1) throw new Error('GOG campaign merge conflict');
    sources.add(key);
    if (candidates.length) matched.set(candidates[0],offer);
    else additions.push(offer);
  }
  const events = previous.map(old => {
    const offer = matched.get(old);
    if (!offer) {
      if (old.unconfirmedAt || Date.parse(old.end) <= now.getTime()) return old;
      return { ...old, unconfirmedAt: now.toISOString() };
    }
    const updated = { ...offer, id:old.id };
    // The GOG promotion inputs do not reread independently reviewed requirements.
    if (!Object.hasOwn(offer,'requirements') && Object.hasOwn(old,'requirements')) updated.requirements = old.requirements;
    if (old.gameSlug) updated.gameSlug = old.gameSlug;
    if (old.recommendation) updated.recommendation = old.recommendation;
    if (old.startEvidence === 'first-verified' && offer.startEvidence === 'first-verified' &&
        Date.parse(old.start) < Date.parse(offer.start)) updated.start = old.start;
    return updated;
  });
  const usedIds = new Set(previous.map(offer => offer.id));
  for (const offer of additions) {
    let id = offer.id;
    if (usedIds.has(id)) {
      const stem = id + '-window-' + now.getTime();
      id = stem;
      for (let suffix = 2; usedIds.has(id); suffix++) id = stem + '-' + suffix;
    }
    usedIds.add(id);
    events.push({ ...offer, id });
  }
  return events;
}

export async function refreshAllStores({ catalog, candidates = [], now = new Date(), fetcher = fetch,
  discoverAppIds = [], publishVerified = false }) {
  now = new Date(now);
  const checkedAt = now.toISOString();
  // Work from an indexed copy so existing public game URLs survive new records and title changes.
  const previous = persistGameSlugs(catalog);
  const offers = Object.fromEntries(Object.keys(STORE_NAMES).map(store => [store, previous.events.filter(e => storeOf(e) === store)]));
  const steamCatalog = { events: offers.steam, checkedAt: catalog.stores?.steam?.checkedAt || catalog.checkedAt };
  const [steam, epic, gog] = await Promise.allSettled([
    refreshSteam({ catalog: steamCatalog, candidates, now, fetcher, discoverAppIds, publishVerified }),
    readEpicPromotions({ now, fetcher }).then(current => ({
      events:mergeEpicPromotions(offers.epic, current.offers, now), announcements:current.announcements
    })),
    readGogOffers({ now, fetcher }).then(current => mergeGogPromotions(offers.gog, current, now))
  ]);
  const stores = { ...catalog.stores };
  const announcements = { ...catalog.announcements };
  const errors = [];
  for (const [store, result] of Object.entries({ steam, epic, gog })) {
    const problems = result.status === 'rejected' ? [result.reason?.message || 'Source unavailable']
      : store === 'steam' ? result.value.errors : [];
    if (store === 'steam' && result.status === 'fulfilled') {
      candidates = result.value.candidates;
      // Steam checks each existing app independently, even when discovery fails.
      offers.steam = result.value.catalog.events;
    }
    const ok = problems.length === 0;
    const prior = stores[store];
    const failures = prior?.ok === false && Number.isSafeInteger(prior.consecutiveFailures) && prior.consecutiveFailures >= 0
      ? prior.consecutiveFailures : 0;
    const firstFailure = Date.parse(prior?.failedSince);
    stores[store] = {
      ok, checkedAt: ok ? checkedAt : (prior?.checkedAt || (store === 'steam' ? catalog.checkedAt : null)),
      attemptedAt: checkedAt,
      consecutiveFailures: ok ? 0 : Math.min(failures + 1, Number.MAX_SAFE_INTEGER),
      failedSince: ok ? null : prior?.ok === false && Number.isFinite(firstFailure) && firstFailure <= now.getTime()
        ? new Date(firstFailure).toISOString() : checkedAt,
      lastErrors: ok ? [] : boundedErrors(problems)
    };
    errors.push(...problems.map(problem => STORE_NAMES[store] + ': ' + problem));
    if (ok && store === 'epic') {
      offers.epic = result.value.events;
      announcements.epic = result.value.announcements;
    }
    if (ok && store === 'gog') offers.gog = result.value;
  }
  const ok = errors.length === 0;
  const next = persistGameSlugs({ ...catalog, stores, announcements, checkedAt: ok ? checkedAt : catalog.checkedAt,
    events: Object.values(offers).flat() });
  return { catalog: await refreshPlayerReviews(next,{now,fetcher}), candidates, ok, errors };
}
