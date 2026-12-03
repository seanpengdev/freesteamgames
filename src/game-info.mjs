import { storeOf } from './games.mjs';

const platforms = ['windows', 'macos', 'linux'];
const playModes = ['single-player', 'co-op', 'local-multiplayer', 'online-multiplayer', 'online-co-op', 'local-co-op'];

// Store-specific facts checked on the official pages below on 2026-12-03.
// This is the recorded review time, not an offer verification or renewal.
const observedAt = '2026-12-03T15:49:30.000Z';
const profiles = new Map([
  ['epic:7e95faaa77054b80828dd7d64bbeb4ff', {
    platforms: ['windows'], playModes: ['single-player', 'co-op', 'local-multiplayer', 'online-multiplayer'],
    sourceUrl: 'https://store.epicgames.com/en-US/p/bread-and-fred-1db362', observedAt
  }],
  ['epic:ca2e8ee2cacc4b69abd275a50422b010', {
    platforms: ['windows'], playModes: ['single-player'],
    sourceUrl: 'https://store.epicgames.com/en-US/p/strange-antiquities-e37660', observedAt
  }],
  ['gog:1438770870', {
    platforms: ['windows'], playModes: ['single-player'],
    sourceUrl: 'https://www.gog.com/en/game/overclocked_a_history_of_violence', observedAt
  }]
]);

// Minimum requirements were reviewed separately from platform/play-mode facts.
// A later platform capture does not renew these recorded product requirements.
const requirementsObservedAt = '2026-12-03T17:14:47.000Z';
const requirementProfiles = new Map([
  ['epic:7e95faaa77054b80828dd7d64bbeb4ff', {
    minimum: [{ platform: 'windows', memory: '2 GB RAM', storage: '1500 MB available space' }],
    sourceUrl: 'https://store.epicgames.com/en-US/p/bread-and-fred-1db362', observedAt: requirementsObservedAt
  }],
  ['epic:ca2e8ee2cacc4b69abd275a50422b010', {
    minimum: [{ platform: 'windows', memory: '8 GB RAM', storage: '3 GB SPACE' }],
    sourceUrl: 'https://store.epicgames.com/en-US/p/strange-antiquities-e37660', observedAt: requirementsObservedAt
  }],
  ['gog:1438770870', {
    minimum: [{ platform: 'windows', memory: '1 GB RAM', storage: '5 GB available space' }],
    sourceUrl: 'https://www.gog.com/en/game/overclocked_a_history_of_violence', observedAt: requirementsObservedAt
  }]
]);

// Official trailer destinations reviewed independently of giveaway availability.
// Keep one editorial link per product; no embedded player or browser API request.
const trailerProfiles = new Map([
  ['epic:ca2e8ee2cacc4b69abd275a50422b010', {
    url: 'https://www.youtube.com/watch?v=x5SmaoTT8r8',
    sourceUrl: 'https://iceberg-interactive.prezly.com/strange-antiquities-opens-its-doors-to-all-aspiring-thaumaturges-out-now-on-steam-egs-and-switch',
    observedAt: '2026-12-03T19:55:24.816Z'
  }],
  ['gog:1438770870', {
    url: 'https://www.youtube.com/watch?v=Ed4Aa8Entdk',
    sourceUrl: 'https://api.gog.com/products/1438770870?expand=videos',
    observedAt: '2026-12-03T19:54:24.417Z'
  }]
]);

function productId(event) {
  const value = event.productId ?? (storeOf(event) === 'steam' ? event.appid : undefined);
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return '';
  const id = String(value);
  if (storeOf(event) === 'steam' && event.appid !== undefined && String(event.appid) !== id) return '';
  return id;
}

export function gameTrailerFor(event) {
  if (!event || typeof event !== 'object') return null;
  return trailerProfiles.get(storeOf(event) + ':' + productId(event)) || null;
}

function officialURL(value) {
  if (typeof value !== 'string' || value.length > 1200) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch { return null; }
}

function productPath(url, store) {
  if (!url) return '';
  if (store === 'steam' && url.hostname === 'store.steampowered.com') {
    return url.pathname.match(/^\/app\/(\d+)(?:\/[^/]*)?\/?$/)?.[1] || '';
  }
  if (store === 'epic' && url.hostname === 'store.epicgames.com') {
    return url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?p\/([a-z\d]+(?:-[a-z\d]+)*)\/?$/i)?.[1].toLowerCase() || '';
  }
  if (store === 'gog' && ['gog.com', 'www.gog.com'].includes(url.hostname)) {
    return url.pathname.match(/^\/(?:[a-z]{2}\/)?game\/([a-z\d][a-z\d_-]*)\/?$/i)?.[1].toLowerCase() || '';
  }
  return '';
}

function sourceFor(event, value) {
  const url = officialURL(value);
  if (!url) return '';
  const store = storeOf(event);
  const id = productId(event);
  if (store === 'steam' && url.hostname === 'store.steampowered.com' && url.pathname === '/api/appdetails') {
    return /^\d+$/.test(id) && url.searchParams.get('appids') === id ? 'https://store.steampowered.com/app/' + id + '/' : '';
  }
  if (store === 'gog' && url.hostname === 'api.gog.com') {
    if (!/^\d+$/.test(id) || url.pathname !== '/products/' + id) return '';
    const product = productPath(officialURL(event.storeUrl || profiles.get(store + ':' + id)?.sourceUrl), store);
    return product ? 'https://www.gog.com/en/game/' + product : 'https://api.gog.com/products/' + id;
  }
  const sourceProduct = productPath(url, store);
  if (!sourceProduct) return '';
  if (store === 'steam') return sourceProduct === id ? 'https://store.steampowered.com/app/' + id + '/' : '';
  const expectedProduct = productPath(officialURL(event.storeUrl || profiles.get(store + ':' + id)?.sourceUrl), store);
  if (!expectedProduct || sourceProduct !== expectedProduct) return '';
  return store === 'epic' ? 'https://store.epicgames.com/en-US/p/' + sourceProduct : 'https://www.gog.com/en/game/' + sourceProduct;
}

function observation(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return '';
  const parsed = Date.parse(value);
  const date = Date.parse(value.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(parsed) || !Number.isFinite(date) || parsed > now ||
      new Date(date).toISOString().slice(0, 10) !== value.slice(0, 10) ||
      +value.slice(11, 13) > 23 || +value.slice(14, 16) > 59 || +value.slice(17, 19) > 59) return '';
  return new Date(parsed).toISOString();
}

export function listedLanguages(value) {
  if (!Array.isArray(value) || value.length > 64) return [];
  return [...new Set(value.filter(name => typeof name === 'string' && name.length <= 80 &&
    !/[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name)).map(name => name.trim()).filter(Boolean))];
}

function normalizedFacts(event, facts, now) {
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return null;
  const supportedPlatforms = platforms.filter(value => Array.isArray(facts.platforms) && facts.platforms.includes(value));
  const supportedModes = playModes.filter(value => Array.isArray(facts.playModes) && facts.playModes.includes(value));
  const languages = listedLanguages(facts.languages);
  const thirdPartyAccount = requirementText(facts.thirdPartyAccount);
  if (!supportedPlatforms.length && !supportedModes.length && !languages.length && !thirdPartyAccount) return null;
  const sourceUrl = sourceFor(event, facts.sourceUrl);
  const observedAt = observation(facts.observedAt, now);
  return sourceUrl && observedAt ? { platforms: supportedPlatforms, playModes: supportedModes,
    ...(languages.length ? {languages} : {}), ...(thirdPartyAccount ? {thirdPartyAccount} : {}), sourceUrl, observedAt } : null;
}

export function gameFactsFor(event, now = new Date()) {
  if (!event || typeof event !== 'object') return null;
  const time = new Date(now).getTime();
  if (!Number.isFinite(time)) return null;
  // An explicit empty or invalid capture must not resurrect older profile data.
  // Only legacy events with no facts field use the reviewed fallback profiles.
  if (Object.hasOwn(event, 'facts')) return normalizedFacts(event, event.facts, time);
  const profile = profiles.get(storeOf(event) + ':' + productId(event));
  return normalizedFacts(event, profile, time);
}

function requirementText(value) {
  // Keep the official units and qualifications; never turn prose into a number.
  return typeof value === 'string' && value.length <= 160 && !/[<>\p{Cc}\p{Cf}\u2028\u2029]/u.test(value)
    ? value.trim() : '';
}

function normalizedRequirements(event, requirements, now) {
  if (!requirements || typeof requirements !== 'object' || Array.isArray(requirements) ||
      !Array.isArray(requirements.minimum)) return null;
  const sourceUrl = sourceFor(event, requirements.sourceUrl);
  const observedAt = observation(requirements.observedAt, now);
  if (!sourceUrl || !observedAt) return null;
  const minimum = [];
  for (const platform of platforms) {
    const alternatives = new Map();
    for (const row of requirements.minimum) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || row.platform !== platform) continue;
      const memory = requirementText(row.memory);
      const storage = requirementText(row.storage);
      const network = requirementText(row.network);
      if (!memory && !storage && !network) continue;
      const normalized = { platform, ...(memory ? { memory } : {}), ...(storage ? { storage } : {}), ...(network ? { network } : {}) };
      alternatives.set(JSON.stringify(normalized), normalized);
    }
    // Identical rows are harmless. Conflicting rows must not choose an arbitrary
    // minimum or combine requirements that may refer to different configurations.
    if (alternatives.size === 1) minimum.push(alternatives.values().next().value);
  }
  return minimum.length ? { minimum, sourceUrl, observedAt } : null;
}

export function gameRequirementsFor(event, now = new Date()) {
  if (!event || typeof event !== 'object') return null;
  const time = new Date(now).getTime();
  if (!Number.isFinite(time)) return null;
  // Explicit captures, including an empty result, supersede reviewed fallbacks.
  // This field is independent from facts and the promotion's verifiedAt.
  const requirements = Object.hasOwn(event, 'requirements') ? event.requirements
    : requirementProfiles.get(storeOf(event) + ':' + productId(event));
  return normalizedRequirements(event, requirements, time);
}

// Original evergreen descriptions, independent of store-summary refreshes and
// campaign dates. These describe sourced gameplay, not hands-on experience.
const reviewedSummaries = new Map([
  // Steam description and publisher Ascension details reviewed on 2026-12-03:
  // https://store.steampowered.com/app/3333850/
  // https://www.arkheron.com/en_US/
  ['steam:3333850', 'A team-based PvP game where squads of three build their abilities from items and battle rival teams while climbing the Tower.'],
  // Publisher launch article read at 2026-12-03T21:12:05Z:
  // https://iceberg-interactive.prezly.com/strange-antiquities-opens-its-doors-to-all-aspiring-thaumaturges-out-now-on-steam-egs-and-switch
  // Standalone play confirmed on the publisher page at 2026-12-03T21:54:09Z:
  // https://www.iceberg-games.com/games/strange-antiquities/
  ['epic:ca2e8ee2cacc4b69abd275a50422b010', 'Work behind the counter of an occult antiques shop in Undermere as an apprentice thaumaturge. Examine unusual relics and solve puzzles as visitors draw you into a branching mystery. You can start here without having played Strange Horticulture.'],
  // Official GOG response captured at 2026-12-03T21:01:02.124Z:
  // https://api.gog.com/products/1438770870?locale=en-US&expand=description
  ['gog:1438770870', 'During a severe storm in New York, army psychiatrist David McNamara investigates patients who cannot remember what happened to them. Explore locations and use dialogue icons to piece together their stories.']
]);

export function gameSummaryFor(event) {
  if (!event || typeof event !== 'object') return '';
  return reviewedSummaries.get(storeOf(event) + ':' + productId(event)) ||
    (typeof event.summary === 'string' ? event.summary : '');
}
