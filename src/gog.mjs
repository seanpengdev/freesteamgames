import { listedLanguages } from './game-info.mjs';

const sectionsUrl = 'https://sections.gog.com/v1/pages/2f';
const market = '?countryCode=US&locale=en-US&currencyCode=USD';
const giveawayBanner = 'https://www.gog.com/en/#giveaway';

async function readJSON(url, fetcher) {
  const response = await fetcher(url, {
    headers: { Accept: 'application/json', 'Accept-Language': 'en-US' },
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw new Error('GOG returned HTTP ' + response.status);
  return response.json();
}

function summaryFrom(description) {
  const text = (description?.lead || '').split(/<br\b|<\/p>/i)[0].replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|quot|#39);/g, entity => ({ '&amp;': '&', '&quot;': '"', '&#39;': "'" })[entity])
    .replace(/\s+/g, ' ').trim();
  const sentence = text.match(/^.{25,240}?[.!?](?=\s|$)/)?.[0];
  if (sentence) return sentence;
  return text.length <= 200 ? text : text.slice(0, 200).replace(/\s+\S*$/, '') + '…';
}

function factsFrom(product, info, sourceUrl, observedAt) {
  const sectionOS = new Map([['windows', 'windows'], ['osx', 'macos'], ['mac', 'macos'], ['macos', 'macos'], ['linux', 'linux']]);
  const declared = product.operatingSystems === undefined ? null : new Set(
    Array.isArray(product.operatingSystems) ? product.operatingSystems.map(value => sectionOS.get(value)).filter(Boolean) : []);
  const platforms = [['windows', 'windows'], ['osx', 'macos'], ['linux', 'linux']]
    .filter(([key, platform]) => info.content_system_compatibility?.[key] === true && (!declared || declared.has(platform)))
    .map(([, platform]) => platform);
  // Only this feature slug has been verified against the official section data.
  const playModes = Array.isArray(product.features) && product.features.some(feature => feature?.slug === 'single')
    ? ['single-player'] : [];
  // The product API lists names without separating interface, subtitles or audio.
  const languages = listedLanguages(info.languages && typeof info.languages === 'object' && !Array.isArray(info.languages)
    ? Object.values(info.languages) : []);
  return platforms.length || playModes.length || languages.length ? { platforms, playModes,
    ...(languages.length ? {languages} : {}), sourceUrl, observedAt } : null;
}

async function readSection(section, now, fetcher) {
  if (typeof section.sectionId !== 'string' || !/^[a-z0-9-]{1,64}$/.test(section.sectionId)) {
    throw new Error('GOG giveaway section has no valid ID');
  }
  const data = await readJSON(sectionsUrl + '/sections/' + section.sectionId + market, fetcher);
  const { product, endDate } = data.properties || {};
  if (!product || !product.productType) throw new Error('GOG giveaway product missing');
  if (product.productType !== 'game') return null;
  if (product.tags?.some(tag => ['free-to-play', 'demo', 'soundtrack', 'dlc'].includes(tag.slug))) return null;
  const endTime = Date.parse(endDate);
  if (!Number.isFinite(endTime) || !/(?:Z|[+-]\d\d:\d\d)$/.test(endDate)) {
    throw new Error('GOG giveaway deadline missing');
  }
  if (endTime <= now.getTime()) return null;
  const price = product.price?.baseMoney;
  if (price?.currency !== 'USD' || !/^\d+(?:\.\d+)?$/.test(String(price?.amount))) {
    throw new Error('GOG giveaway has no confirmed US base price');
  }
  if (Number(price.amount) === 0) return null;
  if (!/^\d{1,15}$/.test(String(product.id)) || !/^[a-z0-9][a-z0-9_-]*$/.test(product.slug || '') || !product.title) {
    throw new Error('GOG giveaway has no valid product identity');
  }
  const info = await readJSON('https://api.gog.com/products/' + product.id + '?locale=en-US&expand=description', fetcher);
  if (String(info.id) !== String(product.id) || info.slug !== product.slug || !info.game_type ||
      typeof info.is_installable !== 'boolean') {
    throw new Error('GOG product metadata does not match the giveaway');
  }
  if (info.game_type !== 'game' || info.is_secret || info.is_pre_order || info.is_installable !== true) return null;
  const storeUrl = 'https://www.gog.com/en/game/' + product.slug;
  const verifiedAt = now.toISOString();
  const sourceOfferId = 'gog-' + product.id + '-' + section.sectionId;
  return {
    id: sourceOfferId, sourceOfferId, store: 'gog', productId: String(product.id), category: 'keep',
    title: product.title, region: 'US', start: verifiedAt, startEvidence: 'first-verified', end: new Date(endTime).toISOString(),
    verifiedAt, storeUrl, sourceUrl: storeUrl, originalPrice: '$' + Number(price.amount).toFixed(2),
    facts: factsFrom(product, info, storeUrl, verifiedAt),
    genre: product.tags?.[0]?.name || 'PC game', summary: summaryFrom(info.description),
    image: /^https:\/\/images\.gog-statics\.com\/[a-z0-9_./-]+$/i.test(product.coverHorizontal || '') ? product.coverHorizontal : '',
    claimInstructions: 'Sign in to GOG and select Add to library on the giveaway banner. Review GOG’s marketing email consent at the button.'
  };
}

export async function readGogOffers({ now = new Date(), fetcher = fetch } = {}) {
  const home = await readJSON(sectionsUrl + market, fetcher);
  if (home.config?.pageUrl !== '/' || !Array.isArray(home.sections) || !home.sections.length ||
      home.sections.some(section => typeof section?.sectionType !== 'string')) {
    throw new Error('GOG US homepage sections unavailable');
  }
  const sections = home.sections.filter(section => section.sectionType === 'GIVEAWAY_SECTION');
  if (sections.some(section => !section.visibilityControl || typeof section.isPersonalized !== 'boolean')) {
    throw new Error('GOG giveaway audience unavailable');
  }
  const giveaways = sections.filter(section => section.visibilityControl === 'ALL' && !section.isPersonalized);
  const offers = (await Promise.all(giveaways.map(section => readSection(section, new Date(now), fetcher)))).filter(Boolean);
  // A single banner has a direct anchor. Multiple concurrent banners share the homepage,
  // so the named product page is the unambiguous starting point for each giveaway.
  if (giveaways.length === 1 && offers.length === 1) offers[0].claimUrl = giveawayBanner;
  return offers;
}
