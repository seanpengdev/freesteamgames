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

async function readCandidates(fetcher, discoveredAt) {
  const response = await fetcher(leadsURL, { redirect: 'error', signal: AbortSignal.timeout(requestTimeout) });
  if (response.status === 201) return [];
  if (!response.ok) throw new Error('GamerPower discovery returned HTTP ' + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('GamerPower discovery feed is unavailable');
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
  if (response.status < 300 || response.status >= 400) throw new Error('GamerPower redirect returned HTTP ' + response.status);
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
