import { persistGameSlugs, storeOf } from './games.mjs';

const day = 86_400_000;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const commonFields = ['version', 'action', 'campaignId', 'observedAt', 'sourceUrl', 'reviewer'];
const verifyFields = [...commonFields, 'title', 'storeUrl', 'end', 'region', 'currency', 'originalPrice', 'currentPrice',
  'baseGame', 'fullGame', 'platforms', 'freeToKeep', 'couponRequired', 'subscriptionRequired', 'keyRequired',
  'evidence', 'deadlineEvidence', 'productId', 'summary', 'image', 'recommendation', 'start'];

function plain(value, name, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error(name + ' must be nonempty plain text on one line (at most ' + max + ' characters).');
  }
  return value.trim();
}

function instant(value, name) {
  const parts = typeof value === 'string' && value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/i);
  const parsed = Date.parse(value);
  if (!parts || !Number.isFinite(parsed) || +parts[4] > 23 || +parts[5] > 59 || +parts[6] > 59 ||
      new Date(value.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) !== value.slice(0, 10) ||
      (parts[7] !== 'Z' && parts[7] !== 'z' && (+parts[7].slice(1, 3) > 14 || +parts[7].slice(4) > 59 ||
        (+parts[7].slice(1, 3) === 14 && +parts[7].slice(4) !== 0)))) {
    throw new Error(name + ' must be a valid timestamp with seconds and an explicit timezone.');
  }
  return new Date(parsed).toISOString();
}

function officialURL(value, name) {
  if (typeof value !== 'string' || value.length > 600) throw new Error(name + ' must be an official Epic URL.');
  let url;
  try { url = new URL(value); } catch { throw new Error(name + ' must be an official Epic URL.'); }
  if (url.protocol !== 'https:' || url.hostname !== 'store.epicgames.com' || url.username || url.password ||
      url.port || url.search || url.hash) throw new Error(name + ' must be an official Epic URL without query or fragment.');
  return url;
}

function productURL(value) {
  const url = officialURL(value, 'storeUrl');
  const match = url.pathname.match(/^\/en-US\/p\/([a-z\d]+(?:-[a-z\d]+)*)\/?$/i);
  if (!match) throw new Error('storeUrl must identify an en-US Epic product page.');
  return 'https://store.epicgames.com/en-US/p/' + match[1].toLowerCase();
}

function sourceURL(value, storeUrl) {
  const url = officialURL(value, 'sourceUrl');
  if (/^\/en-US\/news\/[a-z\d]+(?:[-/][a-z\d]+)*\/?$/i.test(url.pathname)) return url.href;
  if (productURL(value) !== storeUrl) throw new Error('sourceUrl must identify the same Epic product or an official Epic news page.');
  return storeUrl;
}

function imageURL(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error('image must use an official Epic artwork CDN.'); }
  if (typeof value !== 'string' || value.length > 1200 || url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/^(?:cdn\d*\.epicgames\.com|cdn\d*\.unrealengine\.com)$/.test(url.hostname)) {
    throw new Error('image must use an official Epic artwork CDN.');
  }
  return url.href;
}

function canonicalProduct(event) {
  try { return productURL(event.storeUrl); } catch { return ''; }
}

function sameProduct(a, b) {
  return (a.productId && b.productId && a.productId === b.productId) ||
    (canonicalProduct(a) && canonicalProduct(a) === canonicalProduct(b));
}

function contains(event, timestamp) {
  return Date.parse(event.start) <= timestamp && timestamp < Date.parse(event.end);
}

function existingProductSlug(events, offer) {
  const slugs = [...new Set(events.filter(old => storeOf(old) === 'epic' && sameProduct(old, offer))
    .map(old => old.gameSlug).filter(Boolean))];
  if (slugs.length > 1) throw new Error('Epic product page merge conflict.');
  return slugs[0];
}

// Validate an operator's dated observation. This does not fetch or independently
// verify the page: the CLI must persist auditEntry before publishing the catalog.
export function applyEpicReview({ catalog, input, now = new Date(), reviewId }) {
  const time = new Date(now).getTime();
  if (!Number.isFinite(time)) throw new Error('now must be a valid time.');
  if (typeof reviewId !== 'string' || !uuid.test(reviewId)) throw new Error('reviewId must be a UUID.');
  reviewId = reviewId.toLowerCase();
  if (!input || typeof input !== 'object' || Array.isArray(input) || !['verify', 'withdraw'].includes(input.action)) {
    throw new Error('An Epic verify or withdraw review is required.');
  }
  const allowed = input.action === 'verify' ? verifyFields : [...commonFields, 'reason'];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Unknown Epic review field.');
  if (input.version !== 1) throw new Error('Epic review version must be 1.');
  const campaignId = plain(input.campaignId, 'campaignId', 80);
  if (!/^[a-z\d]+(?:-[a-z\d]+)*$/.test(campaignId)) throw new Error('campaignId must be a lowercase slug.');
  const observedAt = instant(input.observedAt, 'observedAt');
  const observed = Date.parse(observedAt);
  const normalized = { version: 1, action: input.action, campaignId, observedAt,
    reviewer: plain(input.reviewer, 'reviewer', 80) };
  const previous = persistGameSlugs(catalog);
  const campaign = previous.events.filter(event => storeOf(event) === 'epic' && event.editorialCampaignId === campaignId);
  if (campaign.length > 1) throw new Error('Epic campaign identity conflict.');
  let old = campaign[0];
  const replaying = old?.reviewId === reviewId;
  // Retrying an already applied immutable audit can safely be a no-op after
  // expiry. A stale audit cannot create or renew an event in another snapshot.
  if (time - observed < 0 || (!replaying && time - observed >= day)) throw new Error('observedAt must be non-future and less than 24 hours old.');
  if (replaying && old.reviewedAt !== observedAt) throw new Error('The same reviewId cannot change its observation.');
  if (input.action === 'verify') {
    Object.assign(normalized, { title: plain(input.title, 'title', 180), storeUrl: productURL(input.storeUrl),
      end: instant(input.end, 'end'), evidence: plain(input.evidence, 'evidence', 2048),
      deadlineEvidence: plain(input.deadlineEvidence, 'deadlineEvidence', 1000) });
    normalized.sourceUrl = sourceURL(input.sourceUrl, normalized.storeUrl);
    if (!/(?:\b(?:UTC|GMT|PST|PDT|MST|MDT|CST|CDT|EST|EDT|PT|ET|CET|CEST)\b|[+-]\d{2}:\d{2}|T\d{2}:\d{2}(?::\d{2})?Z\b|\b[A-Za-z_]+\/[A-Za-z_]+\b)/i.test(normalized.deadlineEvidence)) {
      throw new Error('deadlineEvidence must include the official deadline timezone basis.');
    }
    for (const [field, expected] of Object.entries({ region: 'US', currency: 'USD', currentPrice: 0,
      baseGame: true, fullGame: true, freeToKeep: true, couponRequired: false, subscriptionRequired: false, keyRequired: false })) {
      if (input[field] !== expected) throw new Error(field + ' does not meet the US free-to-keep review requirements.');
      normalized[field] = expected;
    }
    if (!Number.isSafeInteger(input.originalPrice) || input.originalPrice <= 0) throw new Error('originalPrice must be positive USD cents.');
    normalized.originalPrice = input.originalPrice;
    if (!Array.isArray(input.platforms) || !input.platforms.length || input.platforms.length > 2 ||
        input.platforms.some(platform => !['windows', 'macos'].includes(platform)) || new Set(input.platforms).size !== input.platforms.length) {
      throw new Error('platforms must list Windows and/or macOS.');
    }
    normalized.platforms = [...input.platforms].sort();
    if (!replaying && Date.parse(normalized.end) <= time) throw new Error('end must be an official deadline later than now.');
    if (input.start !== undefined) {
      normalized.start = instant(input.start, 'start');
      if (Date.parse(normalized.start) > observed) throw new Error('start must not be later than the current observation.');
    }
    if (input.productId !== undefined) {
      if (typeof input.productId !== 'string' || !/^[a-z\d_-]{1,64}$/i.test(input.productId)) throw new Error('productId must be an Epic namespace.');
      normalized.productId = input.productId;
    }
    for (const [field, limit] of [['summary', 1200], ['recommendation', 300]]) {
      if (input[field] !== undefined) normalized[field] = plain(input[field], field, limit);
    }
    if (input.image !== undefined) normalized.image = imageURL(input.image);
    if (old && canonicalProduct(old) !== normalized.storeUrl) throw new Error('A campaign cannot change its product.');
    if (!old) {
      const overlapping = previous.events.filter(event => storeOf(event) === 'epic' &&
        sameProduct(event, normalized) && contains(event, observed));
      if (overlapping.length > 1 || overlapping[0]?.editorialCampaignId) throw new Error('Epic campaign identity conflict; use the existing campaign.');
      old = overlapping[0];
    }
    if (old && !replaying && observed >= Date.parse(old.end)) throw new Error('A later promotion requires a new campaignId.');
    if (old && normalized.productId && old.productId && !old.productId.startsWith('https:') && old.productId !== normalized.productId) {
      throw new Error('A campaign cannot change its Epic namespace.');
    }
  } else {
    if (!old) throw new Error('withdraw requires an existing editorial campaign.');
    normalized.sourceUrl = sourceURL(input.sourceUrl, canonicalProduct(old));
    normalized.reason = plain(input.reason, 'reason', 1000);
  }
  const eventId = old?.id || 'epic-editorial-' + campaignId;
  if (previous.events.some(event => event !== old && (event.id === eventId || event.reviewId === reviewId))) {
    throw new Error('Epic review or event identity conflict.');
  }
  const auditEntry = { version: 1, reviewId, recordedAt: new Date(time).toISOString(), eventId,
    action: normalized.action, input: normalized };
  if (old?.reviewId === reviewId) return { catalog, event: old, auditEntry, changed: false };
  if (old && observed <= Math.max(Date.parse(old.verifiedAt) || 0, Date.parse(old.unconfirmedAt) || 0, Date.parse(old.reviewedAt) || 0)) {
    throw new Error('An older or equal observation cannot replace newer evidence.');
  }
  let event;
  if (normalized.action === 'withdraw') {
    event = { ...old, unconfirmedAt: observedAt, reviewedAt: observedAt, reviewId };
  } else {
    event = { ...old, id: eventId, store: 'epic', productId: normalized.productId || old?.productId || normalized.storeUrl,
      title: normalized.title, category: 'keep', start: normalized.start || old?.start || observedAt,
      end: normalized.end, region: 'US', verifiedAt: observedAt, storeUrl: normalized.storeUrl, sourceUrl: normalized.sourceUrl,
      originalPrice: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(normalized.originalPrice / 100),
      verificationMethod: 'editorial', verificationOwner: 'editorial', editorialCampaignId: campaignId,
      editorialFirstObservedAt: old?.editorialFirstObservedAt || observedAt, reviewedAt: observedAt, reviewId,
      facts: { platforms: [...normalized.platforms], playModes: [], sourceUrl: normalized.storeUrl, observedAt } };
    if (!normalized.start && !old?.start) event.startEvidence = 'first-verified';
    else if (normalized.start) delete event.startEvidence;
    if (old && old.verificationOwner !== 'editorial') event.feedEventId = old.feedEventId || old.id;
    const existingSlug = existingProductSlug(previous.events, event);
    if (existingSlug) event.gameSlug = existingSlug;
    for (const field of ['summary', 'image', 'recommendation']) if (normalized[field] !== undefined) event[field] = normalized[field];
    delete event.unconfirmedAt;
    delete event.announcedOnly;
    delete event.endDate;
  }
  const events = old ? previous.events.map(record => record === old ? event : record) : [...previous.events, event];
  const updated = persistGameSlugs({ ...previous, events });
  return { catalog: updated, event: updated.events.find(record => record.id === eventId), auditEntry, changed: true };
}

// A featured-feed omission cannot revoke an independently observed offer.
// Once a matching current campaign is verified by the feed, ordinary feed
// withdrawal rules apply; the public campaign ID and audit reference survive.
export function mergeEpicPromotions(previous, current, now = new Date()) {
  const time = new Date(now).getTime();
  const assigned = new Set();
  const matches = previous.map(old => {
    const direct = current.filter(offer => offer.id === (old.feedEventId || old.id));
    const matches = old.editorialCampaignId ? current.filter(offer => !offer.announcedOnly && sameProduct(old, offer) &&
      contains(offer, Date.parse(old.editorialFirstObservedAt))) : direct;
    // An announcement cannot renew an independently observed current offer.
    const eligible = old.verificationOwner === 'editorial' ? matches : direct.length ? direct : matches;
    if (matches.length > 1 || eligible.length > 1 || (eligible[0] && assigned.has(eligible[0].id))) {
      throw new Error('Epic campaign merge conflict.');
    }
    if (eligible[0]) assigned.add(eligible[0].id);
    return eligible[0];
  });
  const events = previous.map((old, index) => {
    const offer = matches[index];
    if (!offer) {
      if (old.verificationOwner === 'editorial' || old.unconfirmedAt || Date.parse(old.end) <= time) return old;
      return { ...old, unconfirmedAt: new Date(time).toISOString() };
    }
    const updated = { ...offer };
    // The featured promotions feed does not reread the editorial platform
    // evidence. Preserve its original date unless new metadata is supplied.
    if (offer.facts === undefined && old.facts !== undefined) updated.facts = old.facts;
    if (!Object.hasOwn(offer,'requirements') && Object.hasOwn(old,'requirements')) updated.requirements = old.requirements;
    if (old.gameSlug) updated.gameSlug = old.gameSlug;
    if (old.recommendation) updated.recommendation = old.recommendation;
    if (old.editorialCampaignId) {
      Object.assign(updated, { id: old.id, verificationMethod: 'epic-feed', verificationOwner: 'feed', feedEventId: offer.id,
        editorialCampaignId: old.editorialCampaignId, editorialFirstObservedAt: old.editorialFirstObservedAt,
        reviewId: old.reviewId, reviewedAt: old.reviewedAt });
    }
    return updated;
  });
  const additions = current.filter(offer => !assigned.has(offer.id)).map(offer => {
    // A later campaign can use the same game page without inheriting the old
    // campaign's evidence or ID, including a URL-only editorial product record.
    const gameSlug = existingProductSlug(previous, offer);
    return gameSlug ? { ...offer, gameSlug } : offer;
  });
  return events.concat(additions);
}
