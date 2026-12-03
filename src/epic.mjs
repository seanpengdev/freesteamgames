const promotionsURL = 'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US';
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

function giveawayWindows(groups, now, upcoming) {
  const windows = [];
  for (const group of groups || []) {
    for (const promo of group.promotionalOffers || []) {
      // Epic stores the percentage of the price payable: zero is a full giveaway.
      if (promo.discountSetting?.discountType !== 'PERCENTAGE' || promo.discountSetting.discountPercentage !== 0) continue;
      const start = Date.parse(promo.startDate);
      const end = Date.parse(promo.endDate);
      if (!(start < end && end > now) || (start > now) !== upcoming) continue;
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

export async function readEpicOffers({ now = new Date(), fetcher = fetch } = {}) {
  const response = await fetcher(promotionsURL, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error('Epic promotions returned HTTP ' + response.status);
  const feed = await response.json();
  const offers = feed?.data?.Catalog?.searchStore?.elements;
  if (feed?.errors?.length || !Array.isArray(offers)) throw new Error('Epic promotions feed is unavailable');
  const checked = new Date(now);
  const events = new Map();
  for (const offer of offers) {
    const price = offer?.price?.totalPrice;
    if (offer?.offerType !== 'BASE_GAME' || offer.status !== 'ACTIVE' || offer.isCodeRedemptionOnly !== false ||
        !offer.categories?.some(entry => entry.path === 'games/edition/base') ||
        !offer.tags?.some(tag => desktopTags.has(tag.id))) continue;
    const storeUrl = productPage(offer);
    if (!storeUrl || !offer.title?.trim() || !/^[a-z\d_-]{1,64}$/i.test(offer.namespace || '') ||
        !/^[a-z\d]{1,64}$/i.test(offer.id || '')) continue;
    const upcoming = giveawayWindows(offer.promotions?.upcomingPromotionalOffers, checked, true);
    const currentWindows = giveawayWindows(offer.promotions?.promotionalOffers, checked, false);
    if (!currentWindows.length && !upcoming.length) continue;
    const active = currentWindows.length && currentlyFree(price, offer.id) ? currentWindows : [];
    // A future announcement does not require a free current price, but still
    // needs evidence that this is a normally paid game on the US storefront.
    if (price?.currencyCode !== 'USD' || !Number.isSafeInteger(price.originalPrice) || price.originalPrice <= 0) continue;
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
  return [...events.values()];
}
