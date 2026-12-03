export const STORE_NAMES = Object.freeze({ steam: 'Steam', epic: 'Epic Games Store', gog: 'GOG' });

export function storeOf(event) {
  // Catalogues saved before multi-store support contain Steam records without a store field.
  const store = event.store === undefined ? 'steam' : event.store;
  return Object.hasOwn(STORE_NAMES, store) ? store : null;
}

export function claimUrl(event) {
  try {
    const store = storeOf(event);
    const appNumber = value => {
      if (typeof value !== 'number' && (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))) return null;
      const id = Number(value);
      return Number.isSafeInteger(id) && id > 0 ? id : null;
    };
    const productLink = value => {
      if (typeof value !== 'string' || value.trim() !== value || /[\p{Cc}\p{Cf}\\]/u.test(value)) return null;
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
      let product;
      if (store === 'steam' && url.hostname === 'store.steampowered.com') {
        product = appNumber(url.pathname.match(/^\/app\/([1-9]\d*)(?:\/[^/]+)?\/?$/)?.[1]);
      } else if (store === 'epic' && url.hostname === 'store.epicgames.com') {
        product = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?p\/([\w-]+)\/?$/i)?.[1].toLowerCase();
      } else if (store === 'gog' && ['gog.com', 'www.gog.com'].includes(url.hostname)) {
        if (/^\/(?:en\/?)?$/.test(url.pathname) && url.hash === '#giveaway') return { url, giveaway: true };
        product = url.pathname.match(/^\/(?:[a-z]{2}\/)?game\/([\w-]+)\/?$/i)?.[1].toLowerCase();
      }
      return product ? { url, product } : null;
    };
    const target = productLink(event.claimUrl === undefined ? event.storeUrl : event.claimUrl);
    if (!target) return '';
    const recorded = event.storeUrl === undefined ? null : productLink(event.storeUrl);
    if (event.storeUrl !== undefined && !recorded) return '';
    if (store === 'steam') {
      // Legacy records may have only a product URL. Any supplied ID must agree
      // with that product; a fresh verification never authorizes another app.
      for (const value of [event.appid, event.productId]) {
        if (value !== undefined && appNumber(value) !== target.product) return '';
      }
    }
    // GOG's giveaway banner is the one supported non-product claim destination.
    // Other explicit links must identify the same product across URL locales.
    if (!target.giveaway && recorded && target.product !== recorded.product) return '';
    return target.url.href;
  } catch { return ''; }
}

const validSlug = /^(?=.{1,180}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const indexes = new WeakMap();

function slugPart(value) {
  return String(value).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-').slice(0, 85).replace(/^-|-$/g, '');
}

function indexGames(events) {
  if (indexes.has(events)) return indexes.get(events);
  const slugs = new Map();
  const products = new Map();
  const pages = new Map();
  // Previously stored slugs take priority over new arrivals even when sources change order.
  const ordered = [...events.filter(event => validSlug.test(event.gameSlug || '')), ...events.filter(event => !validSlug.test(event.gameSlug || ''))];
  for (const event of ordered) {
    const store = storeOf(event);
    const product = String(event.productId || event.appid || event.storeUrl || event.id);
    const key = store + ':' + product;
    const title = String(event.title || '').replace(/[™®]/g, '').normalize('NFKC').toLowerCase()
      .replace(/&/g, ' and ').replace(/\s+/g, ' ').trim();
    const stem = slugPart(title) || (store || 'game') + '-' + (slugPart(event.productId || event.appid || event.id) || 'game');
    let slug = products.get(key) || (validSlug.test(event.gameSlug || '') && event.gameSlug) || stem;
    const existing = pages.get(slug);
    if (!products.has(key) && !event.gameSlug && existing &&
        (existing.title !== title || (existing.products.has(store) && existing.products.get(store) !== product))) {
      const suffix = slugPart(event.productId || event.appid || event.id).slice(-28) || 'game';
      slug = stem + '-' + store + '-' + suffix;
      let n = 2;
      const distinct = slug;
      while (pages.has(slug)) slug = distinct + '-' + n++;
    }
    if (!pages.has(slug)) pages.set(slug, { title, products: new Map() });
    pages.get(slug).products.set(store, product);
    products.set(key, slug);
    slugs.set(event, slug);
  }
  indexes.set(events, slugs);
  return slugs;
}

export function gameSlug(event, catalog) {
  return indexGames(catalog.events).get(event);
}

export function gamePath(event, catalog) {
  return '/game/' + gameSlug(event, catalog) + '/';
}

export function persistGameSlugs(catalog) {
  const slugs = indexGames(catalog.events);
  const events = catalog.events.map(event => {
    const store = storeOf(event);
    const productId = event.productId || (store === 'steam' && event.appid ? String(event.appid) : undefined);
    const gameSlug = slugs.get(event);
    if (event.gameSlug === gameSlug && store === event.store && productId === event.productId) return event;
    return { ...event, store, productId, gameSlug };
  });
  return { ...catalog, events };
}
