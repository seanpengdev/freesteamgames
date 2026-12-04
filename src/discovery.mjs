import { readEpicOffers } from './epic.mjs';
import { recentlyVerified, statusOf } from './events.mjs';
import { claimUrl, storeOf } from './games.mjs';

const leadsURL = 'https://www.gamerpower.com/api/giveaways?platform=epic-games-store&type=game';
const requestTimeout = 12_000;
const concurrency = 3;

function gamerPowerURL(value, redirect = false) {
  try {
    const url = new URL(value);
    const path = redirect ? /^\/open\/[a-z\d-]+\/?$/i : /^\/[a-z\d-]+\/?$/i;
    if (url.protocol !== 'https:' || !['www.gamerpower.com', 'gamerpower.com'].includes(url.hostname) ||
        url.username || url.password || url.port || !path.test(url.pathname)) return null;
    return url.origin + url.pathname;
  } catch { return null; }
}

function epicProductURL(value) {
  const url = claimUrl({ store: 'epic', storeUrl: value });
  if (!url) return null;
  const slug = new URL(url).pathname.match(/\/p\/([\w-]+)\/?$/i)?.[1];
  return slug ? 'https://store.epicgames.com/en-US/p/' + slug.toLowerCase() : null;
}

function candidate(row, discoveredAt) {
  if (!row || !Number.isSafeInteger(row.id) || row.id < 1 || typeof row.type !== 'string' || row.type.toLowerCase() !== 'game' ||
      typeof row.status !== 'string' || row.status.toLowerCase() !== 'active' || !/(?:^|,)\s*PC\s*(?:,|$)/i.test(row.platforms || '') ||
      !/(?:^|,)\s*Epic Games Store\s*(?:,|$)/i.test(row.platforms || '') ||
      typeof row.title !== 'string' || !row.title.trim()) return null;
  const sourceURL = gamerPowerURL(row.gamerpower_url);
  if (!sourceURL) return null;
  return {
    id: 'gamerpower-' + row.id, title: row.title.trim().slice(0, 300), discoveredAt, sourceURL,
    reportedEnd: { value: typeof row.end_date === 'string' ? row.end_date.slice(0, 100) : null,
      verified: false, timezone: 'unspecified' },
    openURL: gamerPowerURL(row.open_giveaway_url, true),
    officialProductURL: epicProductURL(row.open_giveaway_url)
  };
}

async function readCandidates(fetcher, discoveredAt, strict = false) {
  const response = await fetcher(leadsURL, { redirect: 'error', signal: AbortSignal.timeout(requestTimeout) });
  if (response.status === 201) return [];
  if (!response.ok) throw new Error('GamerPower discovery returned HTTP ' + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('GamerPower discovery feed is unavailable');
  if (strict && rows.some(row => !row || typeof row !== 'object' || Array.isArray(row) ||
      !Number.isSafeInteger(row.id) || row.id < 1 || !['type', 'status', 'platforms', 'title'].every(key => typeof row[key] === 'string'))) {
    throw new Error('GamerPower discovery feed has incomplete records');
  }
  const unique = new Map();
  for (const row of rows) {
    const lead = candidate(row, discoveredAt);
    if (lead && !unique.has(lead.id)) unique.set(lead.id, lead);
  }
  return [...unique.values()];
}

async function officialDestination(lead, fetcher) {
  if (lead.officialProductURL) return lead.officialProductURL;
  if (!lead.openURL) throw new Error('No allowed GamerPower redirect or official Epic product URL');
  // Inspect just one allowlisted redirect. Never fetch the destination or follow chains.
  const response = await fetcher(lead.openURL, {
    method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(requestTimeout)
  });
  if (response.status < 300 || response.status >= 400) {
    throw Object.assign(new Error('GamerPower redirect returned HTTP ' + response.status), { status: response.status });
  }
  const destination = epicProductURL(response.headers.get('Location'));
  if (!destination) throw new Error('Redirect destination is not an allowed Epic product URL');
  return destination;
}

function knownCatalogue(catalog, now) {
  const current = new Set();
  for (const event of catalog?.events || []) {
    if (storeOf(event) !== 'epic' || event.category !== 'keep' || event.region !== 'US' || !recentlyVerified(event, now) ||
        !['active', 'upcoming'].includes(statusOf(event, now))) continue;
    const url = epicProductURL(claimUrl(event));
    if (url) current.add(url);
  }
  return current;
}

const discoveryInterval = 60 * 60 * 1000;
const retention = 14 * 24 * discoveryInterval;
const queueLimit = 50;
const redirectLimit = 10;
const leadId = /^gamerpower-[1-9]\d*$/;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const validPast = (value, now) => typeof value === 'string' && Number.isFinite(Date.parse(value)) && Date.parse(value) <= now;
const issueText = error => String(error?.message || 'Discovery unavailable').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 240);

function discoveryState(catalog) {
  return record(catalog.discovery?.epic) ? catalog.discovery.epic : {};
}

function withDiscovery(catalog, epic) {
  return { ...catalog, discovery: { ...(record(catalog.discovery) ? catalog.discovery : {}), epic } };
}

function savedCandidates(previous, now) {
  return new Map((Array.isArray(previous.candidates) ? previous.candidates : [])
    .filter(row => record(row) && leadId.test(row.id) && validPast(row.lastSeen, now) &&
      Date.parse(row.lastSeen) >= now - retention)
    .map(row => [row.id, { ...row, status: 'not-seen',
      firstSeen: validPast(row.firstSeen, now) ? row.firstSeen : row.lastSeen,
      sourceURL: gamerPowerURL(row.sourceURL), openURL: gamerPowerURL(row.openURL, true),
      officialProductURL: epicProductURL(row.officialProductURL),
      reportedEnd: { value: typeof row.reportedEnd?.value === 'string' ? row.reportedEnd.value.slice(0, 100) : null,
        verified: false, timezone: 'unspecified' } }]));
}

function savedMappings(previous, now) {
  return new Map((Array.isArray(previous.resolvedURLs) ? previous.resolvedURLs : [])
    .filter(row => record(row) && leadId.test(row.id) && validPast(row.lastSeen, now) &&
      Date.parse(row.lastSeen) >= now - retention && epicProductURL(row.officialProductURL))
    .map(row => [row.id, { id: row.id, openURL: gamerPowerURL(row.openURL, true),
      officialProductURL: epicProductURL(row.officialProductURL), lastSeen: row.lastSeen }]));
}

function afterCursor(rows, cursor) {
  const ordered = rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (!leadId.test(cursor)) return ordered;
  const next = ordered.findIndex(row => row.id > cursor);
  return next < 0 ? ordered : [...ordered.slice(next), ...ordered.slice(0, next)];
}

/** Persist operator-only leads, never offers. The caller supplies the already refreshed catalogue. */
export async function refreshEpicDiscovery({ catalog, now = new Date(), fetcher = fetch } = {}) {
  if (!record(catalog) || !Array.isArray(catalog.events)) throw new TypeError('catalog must contain an events array');
  const checked = new Date(now);
  const time = checked.getTime();
  if (!Number.isFinite(time)) throw new TypeError('now must be a valid time');
  const attemptedAt = checked.toISOString();
  const previous = discoveryState(catalog);
  if (validPast(previous.attemptedAt, time) && time - Date.parse(previous.attemptedAt) < discoveryInterval) return catalog;

  let leads;
  try { leads = await readCandidates(fetcher, attemptedAt, true); }
  catch (error) {
    return withDiscovery(catalog, { ...previous, attemptedAt, ok: false,
      checkedAt: previous.checkedAt || null, candidates: Array.isArray(previous.candidates) ? previous.candidates : [],
      errors: [issueText(error)] });
  }

  const queue = savedCandidates(previous, time);
  const mappings = savedMappings(previous, time);
  for (const lead of leads) {
    const old = queue.get(lead.id);
    const mapping = mappings.get(lead.id);
    const sameEntrance = Boolean(lead.openURL && old?.openURL === lead.openURL);
    const officialProductURL = lead.officialProductURL ||
      (lead.openURL && mapping?.openURL === lead.openURL ? mapping.officialProductURL : null) ||
      (sameEntrance ? old?.officialProductURL : null) || null;
    const firstSeen = validPast(old?.firstSeen, time) ? old.firstSeen : attemptedAt;
    queue.set(lead.id, { id: lead.id, title: lead.title, sourceURL: lead.sourceURL, openURL: lead.openURL,
      officialProductURL, firstSeen, lastSeen: attemptedAt, reportedEnd: lead.reportedEnd,
      status: 'needs-official-verification',
      ...(sameEntrance && validPast(old?.lastResolvedAt, time) ? { lastResolvedAt: old.lastResolvedAt } : {}),
      ...(sameEntrance && !officialProductURL && old?.issue ? { issue: issueText({ message: old.issue }) } : {}) });
    if (officialProductURL) mappings.set(lead.id, { id: lead.id, openURL: lead.openURL, officialProductURL, lastSeen: attemptedAt });
    else mappings.delete(lead.id);
  }

  const known = knownCatalogue(catalog, checked);
  for (const [id, row] of queue) if (known.has(row.officialProductURL)) queue.delete(id);
  // Resolve from the complete current feed before applying the storage cap.
  // A stable-ID cursor survives eviction, so rediscovered overflow records
  // cannot repeatedly jump ahead by acquiring a new firstSeen timestamp.
  const pending = afterCursor([...queue.values()].filter(row =>
    row.status !== 'not-seen' && !row.officialProductURL && row.openURL), previous.resolveCursor);
  let cursor = 0;
  let throttled = false;
  const errors = [];
  const selected = pending.slice(0, redirectLimit);
  async function inspect() {
    while (!throttled && cursor < selected.length) {
      const row = selected[cursor++];
      row.lastResolvedAt = attemptedAt;
      try {
        row.officialProductURL = await officialDestination(row, fetcher);
        delete row.issue;
        mappings.set(row.id, { id: row.id, openURL: row.openURL, officialProductURL: row.officialProductURL, lastSeen: row.lastSeen });
      } catch (error) {
        row.issue = issueText(error);
        if (errors.length < 5) errors.push(row.issue);
        if (error.status === 429) throttled = true;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, inspect));
  const remaining = [...queue.values()].filter(row => !known.has(row.officialProductURL));
  // Independently rotate the bounded operator view, including candidates whose
  // destination is already known but whose giveaway still needs verification.
  const current = afterCursor(remaining.filter(row => row.status !== 'not-seen'), previous.queueCursor);
  const absent = remaining.filter(row => row.status === 'not-seen')
    .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen) || a.id.localeCompare(b.id));
  const candidates = [...current, ...absent].slice(0, queueLimit);
  const dropped = Math.max(0, remaining.length - candidates.length);
  const resolveCursor = cursor ? selected[cursor - 1].id : previous.resolveCursor || null;
  const queueCursor = current.length ? current[Math.min(current.length, queueLimit) - 1].id : previous.queueCursor || null;
  const resolvedURLs = [...mappings.values()].sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen) ||
    a.id.localeCompare(b.id)).slice(0, queueLimit);
  return withDiscovery(catalog, { attemptedAt, checkedAt: attemptedAt, ok: errors.length === 0,
    candidates, resolvedURLs, resolveCursor, queueCursor, errors, discovered: leads.length, redirectAttempts: cursor,
    truncated: dropped > 0 || pending.length > cursor || throttled, dropped });
}

/** Read-only lead comparison. A discovered lead never becomes a published giveaway here. */
export async function auditEpicCoverage({ catalog = null, now = new Date(), fetcher = fetch, limit = 20 } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new TypeError('limit must be an integer from 1 to 50');
  if (catalog !== null && !Array.isArray(catalog?.events)) throw new TypeError('catalog must contain an events array');
  const checked = new Date(now);
  const checkedAt = checked.toISOString();
  const [discovery, featured] = await Promise.allSettled([
    readCandidates(fetcher, checkedAt), readEpicOffers({ now: checked, fetcher })
  ]);
  const errors = [];
  const source = (name, result) => {
    if (result.status === 'fulfilled') return { ok: true, count: result.value.length };
    const message = result.reason?.message || 'Source unavailable';
    errors.push({ source: name, message });
    return { ok: false, message };
  };
  const sources = {
    gamerpower: source('gamerpower', discovery),
    epicFeatured: source('epic-featured', featured),
    catalog: { supplied: catalog !== null }
  };
  const leads = discovery.status === 'fulfilled' ? discovery.value : [];
  const selected = leads.slice(0, limit);
  const official = new Set(featured.status === 'fulfilled'
    ? featured.value.map(event => epicProductURL(event.storeUrl)).filter(Boolean) : []);
  const saved = knownCatalogue(catalog, checked);
  const candidates = new Array(selected.length);
  let cursor = 0;
  async function inspect() {
    while (cursor < selected.length) {
      const index = cursor++;
      const { openURL, ...lead } = selected[index];
      let issue;
      try {
        lead.officialProductURL = await officialDestination(selected[index], fetcher);
      } catch (error) {
        issue = error?.message || 'Redirect check failed';
        errors.push({ source: 'candidate-redirect', candidateId: lead.id, message: issue });
      }
      const matchedBy = [];
      if (official.has(lead.officialProductURL)) matchedBy.push('epic-featured');
      if (saved.has(lead.officialProductURL)) matchedBy.push('catalog');
      candidates[index] = { ...lead, coverage: matchedBy.length ? 'covered' : 'needs-official-verification',
        matchedBy, ...(issue ? { issue } : {}) };
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, selected.length) }, inspect));
  const truncated = leads.length > selected.length;
  if (truncated) errors.push({ source: 'audit-limit', message: 'Candidate limit reached; remaining leads were not checked' });
  return {
    checkedAt, store: 'epic', market: 'US', purpose: 'coverage-audit', ok: errors.length === 0,
    note: 'Discovery leads are not verified giveaways. Reported deadlines are third-party text with no confirmed time zone. This audit never changes the public catalogue.',
    sources, summary: { discovered: leads.length, inspected: candidates.length,
      covered: candidates.filter(lead => lead.coverage === 'covered').length,
      needsOfficialVerification: candidates.filter(lead => lead.coverage === 'needs-official-verification').length,
      unresolved: candidates.filter(lead => !lead.officialProductURL).length, truncated },
    candidates, errors
  };
}
