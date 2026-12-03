import { storeOf } from './games.mjs';

// Product identity review, independent of giveaway verification or review counts.
const observedAt = Date.parse('2026-12-03T17:26:00Z');
const mappings = new Map([
  // The developer links this Steam app and Epic product from the same game page:
  // https://www.sandcastlesst.com/games/bread-fred/
  ['epic:7e95faaa77054b80828dd7d64bbeb4ff', {
    appid: 1607680, product: 'bread-and-fred-1db362', reviewAnchor: true
  }],
  // The publisher announcement links Steam 2885870 and the same Epic product:
  // https://iceberg-interactive.prezly.com/one-week-until-strange-antiquities-comes-out-save-the-date-17th-of-september
  ['epic:ca2e8ee2cacc4b69abd275a50422b010', {
    appid: 2885870, product: 'strange-antiquities-e37660', reviewAnchor: true
  }],
  // Both official listings identify House of Tales / THQ Nordic Mobile and the
  // same base game. This does not establish identical store builds or features:
  // https://www.gog.com/en/game/overclocked_a_history_of_violence
  // https://store.steampowered.com/app/339850/Overclocked_A_History_of_Violence/
  // This product's review anchor was not independently confirmed.
  ['gog:1438770870', {
    appid: 339850, product: 'overclocked_a_history_of_violence', reviewAnchor: false
  }]
]);

function appNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d{0,9}$/.test(value))) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 && id <= 4294967295 ? id : null;
}

function officialProduct(value, store) {
  if (typeof value !== 'string' || !value || value.length > 1200 || value.trim() !== value ||
      /[\p{Cc}\p{Cf}\\]/u.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    if (store === 'steam' && url.hostname === 'store.steampowered.com') {
      return appNumber(url.pathname.match(/^\/app\/([1-9]\d*)(?:\/[^/]+)?\/?$/)?.[1]);
    }
    if (store === 'epic' && url.hostname === 'store.epicgames.com') {
      return url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?p\/([a-z\d]+(?:-[a-z\d]+)*)\/?$/i)?.[1].toLowerCase() || null;
    }
    if (store === 'gog' && ['gog.com', 'www.gog.com'].includes(url.hostname)) {
      return url.pathname.match(/^\/(?:[a-z]{2}\/)?game\/([a-z\d][a-z\d_-]*)\/?$/i)?.[1].toLowerCase() || null;
    }
  } catch { /* An invalid URL provides no product identity. */ }
  return null;
}

export function steamReviewSourceFor(event, now = new Date()) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return null;
  const time = now instanceof Date ? now.getTime()
    : typeof now === 'string' || typeof now === 'number' ? new Date(now).getTime() : NaN;
  if (!Number.isFinite(time)) return null;
  const store = storeOf(event);
  if (store === 'steam') {
    const appid = appNumber(event.productId === undefined ? event.appid : event.productId);
    if (!appid || (event.appid !== undefined && appNumber(event.appid) !== appid) ||
        (event.storeUrl !== undefined && officialProduct(event.storeUrl, store) !== appid)) return null;
    return { appid, url: 'https://store.steampowered.com/app/' + appid + '/#app_reviews_hash' };
  }
  if (time < observedAt || !['epic', 'gog'].includes(store) ||
      (typeof event.productId !== 'string' && !Number.isSafeInteger(event.productId))) return null;
  const mapping = mappings.get(store + ':' + event.productId);
  if (!mapping || (event.storeUrl !== undefined && officialProduct(event.storeUrl, store) !== mapping.product)) return null;
  return { appid: mapping.appid, url: 'https://store.steampowered.com/app/' + mapping.appid + '/' +
    (mapping.reviewAnchor ? '#app_reviews_hash' : '') };
}

export function steamReviewSourceForGame(events, now = new Date()) {
  if (!Array.isArray(events)) return null;
  const sources = new Map();
  for (const event of events) {
    const source = steamReviewSourceFor(event, now);
    if (!source) continue;
    // Prefer an already validated review anchor if another store's mapping only
    // established a product link. This choice is independent of campaign order.
    if (!sources.has(source.appid) || source.url.endsWith('#app_reviews_hash')) sources.set(source.appid, source);
    if (sources.size > 1) return null;
  }
  return sources.size === 1 ? sources.values().next().value : null;
}
