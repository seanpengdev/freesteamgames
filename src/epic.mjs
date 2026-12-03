const promotionsURL = 'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US';
const freeGamesPage = 'https://store.epicgames.com/en-US/free-games';
const desktopTags = new Set(['9547', '10719']); // Epic catalog tags for Windows and macOS.
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function artwork(images = []) {
  for (const type of ['OfferImageWide', 'DieselStoreFrontWide', 'Thumbnail']) {
    const image = images.find(entry => entry.type === type)?.url;
    if (typeof image !== 'string' || !/^https:\/\/(?:cdn\d*\.epicgames\.com|cdn\d*\.unrealengine\.com)\//i.test(image)) continue;
    const url = new URL(image);
    url.searchParams.set('resize', '1');
    url.searchParams.set('w', '960');
    return url.href;
  }
  return '';
}

function productPage(offer) {
  const mappings = [...(offer.offerMappings || []), ...(offer.catalogNs?.mappings || [])];
  const slug = mappings.find(mapping => mapping.pageType === 'productHome')?.pageSlug
    || offer.productSlug?.replace(/\/home$/, '');
  return typeof slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)
    ? 'https://store.epicgames.com/en-US/p/' + slug : null;
}

function gameEligibility(offer) {
  const classification = value => typeof value === 'string' && /^[A-Z][A-Z_]*$/.test(value);
  const entries = (values, key) => Array.isArray(values) && values.length > 0 &&
    values.every(value => typeof value?.[key] === 'string' && value[key].trim().length > 0);
  const categories = entries(offer?.categories, 'path');
  const tags = entries(offer?.tags, 'id');
  // A known exclusion can settle eligibility. Missing fields cannot establish
  // that a previously verified PC giveaway became a key, DLC or mobile offer.
  if ((classification(offer?.offerType) && offer.offerType !== 'BASE_GAME') ||
      (classification(offer?.status) && offer.status !== 'ACTIVE') || offer?.isCodeRedemptionOnly === true ||
      (categories && !offer.categories.some(entry => entry.path === 'games/edition/base')) ||
      (tags && !offer.tags.some(tag => desktopTags.has(tag.id)))) return false;
  if (offer?.offerType !== 'BASE_GAME' || offer.status !== 'ACTIVE' || offer.isCodeRedemptionOnly !== false ||
      !categories || !tags) return null;
  return true;
}

function giveawayWindows(groups, now, upcoming, strict = true) {
  const windows = [];
  const invalid = () => {
    if (strict) throw new Error('Epic giveaway window evidence unavailable');
  };
  if (groups == null) return windows;
  if (!Array.isArray(groups)) { invalid(); return windows; }
  for (const group of groups || []) {
    if (!Array.isArray(group?.promotionalOffers)) { invalid(); continue; }
    for (const promo of group.promotionalOffers) {
      // Epic stores the percentage of the price payable: zero is a full giveaway.
      const discount = promo?.discountSetting;
      if (typeof discount?.discountType !== 'string' || !discount.discountType.trim()) { invalid(); continue; }
      if (discount.discountType !== 'PERCENTAGE') continue;
      if (!Number.isFinite(discount.discountPercentage) || discount.discountPercentage < 0 || discount.discountPercentage > 100) {
        invalid(); continue;
      }
      if (discount.discountPercentage !== 0) continue;
      const start = promotionTime(promo.startDate);
      const end = promotionTime(promo.endDate);
      if (!(start < end)) { invalid(); continue; }
      if (end <= now || (start > now) !== upcoming) continue;
      windows.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });
    }
  }
  return windows;
}

function currentlyFree(price, offerId) {
  // Explicit contrary evidence is different from a missing or malformed quote.
  if (price?.originalPrice === 0 ||
      (typeof price?.currencyCode === 'string' && /^[A-Z]{3}$/.test(price.currencyCode) && price.currencyCode !== 'USD') ||
      (Number.isSafeInteger(price?.discountPrice) && price.discountPrice > 0) ||
      (Number.isSafeInteger(price?.voucherDiscount) && price.voucherDiscount > 0)) return false;
  if (price?.currencyCode !== 'USD' || !Number.isSafeInteger(price.originalPrice) || price.originalPrice <= 0 ||
      !Number.isSafeInteger(price.discountPrice) || price.discountPrice < 0 ||
      (price.voucherDiscount !== undefined && (!Number.isSafeInteger(price.voucherDiscount) || price.voucherDiscount < 0))) {
    throw new Error('Epic active giveaway price evidence unavailable for offer ' + offerId);
  }
  return price.discountPrice === 0;
}

function normallyPaid(price, offerId) {
  if (price?.originalPrice === 0 ||
      (typeof price?.currencyCode === 'string' && /^[A-Z]{3}$/.test(price.currencyCode) && price.currencyCode !== 'USD')) return false;
  if (price?.currencyCode !== 'USD' || !Number.isSafeInteger(price.originalPrice) || price.originalPrice <= 0) {
    throw new Error('Epic giveaway base-price evidence unavailable for offer ' + offerId);
  }
  return true;
}

function promotionTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  const date = value.slice(0, 10);
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(date + 'T00:00:00Z').toISOString().startsWith(date) ? time : NaN;
}

function mysteryRevealWindows(offer, now) {
  if (offer?.offerType !== 'OTHERS' || offer.status !== 'ACTIVE' || offer.isCodeRedemptionOnly !== true) return [];
  const categories = offer.categories;
  if (!Array.isArray(categories) || !categories.some(entry => entry?.path === 'freegames/vaulted') ||
      categories.some(entry => /^(?:games\/edition|addons|bundles|mobile)(?:\/|$)/.test(entry?.path)) ||
      !Array.isArray(offer.tags) || offer.tags.length !== 0) return [];
  const price = offer.price?.totalPrice;
  if (price?.currencyCode !== 'USD' || price.originalPrice !== 0 || price.discountPrice !== 0 ||
      price.voucherDiscount !== 0 || (price.discount !== undefined && price.discount !== 0)) return [];
  if (typeof offer.id !== 'string' || !/^[a-z\d]{1,64}$/i.test(offer.id) ||
      typeof offer.namespace !== 'string' || !/^[a-z\d_-]{1,64}$/i.test(offer.namespace)) return [];
  // The vaulted row uses the literal string "[]" as its product slug.
  if (offer.url || (offer.productSlug && offer.productSlug !== '[]')) return [];
  for (const mappings of [offer.offerMappings, offer.catalogNs?.mappings]) {
    if (mappings != null && (!Array.isArray(mappings) || mappings.some(mapping => mapping?.pageSlug))) return [];
  }
  const groups = offer.promotions?.upcomingPromotionalOffers;
  if (!Array.isArray(groups) || !groups.every(group => Array.isArray(group?.promotionalOffers))) return [];
  return giveawayWindows(groups, now, true, false);
}

export async function readEpicPromotions({ now = new Date(), fetcher = fetch } = {}) {
  const response = await fetcher(promotionsURL, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error('Epic promotions returned HTTP ' + response.status);
  const feed = await response.json();
  const offers = feed?.data?.Catalog?.searchStore?.elements;
  if (feed?.errors?.length || !Array.isArray(offers)) throw new Error('Epic promotions feed is unavailable');
  const checked = new Date(now);
  const events = new Map();
  const announcements = new Map();
  for (const offer of offers) {
    for (const window of mysteryRevealWindows(offer, checked)) {
      const id = 'epic-reveal-' + offer.id.toLowerCase() + '-' + Date.parse(window.start);
      announcements.set(id, {
        id, store: 'epic', type: 'mystery-reveal', revealAt: window.start,
        verifiedAt: checked.toISOString(), sourceUrl: freeGamesPage
      });
    }
    const eligibility = gameEligibility(offer);
    if (eligibility === false) continue;
    const price = offer?.price?.totalPrice;
    const upcoming = giveawayWindows(offer?.promotions?.upcomingPromotionalOffers, checked, true);
    const currentWindows = giveawayWindows(offer?.promotions?.promotionalOffers, checked, false);
    if (!currentWindows.length && !upcoming.length) continue;
    const active = currentWindows.length && currentlyFree(price, offer.id) ? currentWindows : [];
    if (!active.length && !upcoming.length) continue;
    // A future announcement does not require a free current price, but still
    // needs evidence that this is a normally paid game on the US storefront.
    if (!normallyPaid(price,offer.id)) continue;
    if (eligibility === null) throw new Error('Epic giveaway eligibility evidence unavailable');
    const storeUrl = productPage(offer);
    if (!storeUrl || typeof offer.title !== 'string' || !offer.title.trim() ||
        typeof offer.namespace !== 'string' || !/^[a-z\d_-]{1,64}$/i.test(offer.namespace) ||
        typeof offer.id !== 'string' || !/^[a-z\d]{1,64}$/i.test(offer.id)) {
      throw new Error('Epic giveaway product identity unavailable');
    }
    for (const window of [...active, ...upcoming]) {
      const id = 'epic-' + offer.id.toLowerCase() + '-' + Date.parse(window.start);
      events.set(id, {
        id, store: 'epic', productId: offer.namespace, title: offer.title.trim(), category: 'keep',
        ...window, ...(Date.parse(window.start) > checked ? { announcedOnly: true } : {}),
        region: 'US', verifiedAt: checked.toISOString(), storeUrl, sourceUrl: storeUrl,
        originalPrice: usd.format(price.originalPrice / 100),
        summary: String(offer.description || '').trim(), image: artwork(offer.keyImages)
      });
    }
  }
  return { offers: [...events.values()], announcements: [...announcements.values()] };
}

export async function readEpicOffers(options) {
  return (await readEpicPromotions(options)).offers;
}
