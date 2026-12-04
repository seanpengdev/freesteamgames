import { isFreeBeforePaid, recentlyVerified, statusOf, preferSteamKeepOffers } from './events.mjs';
import { recommendationFor, curatedRecommendationFor } from './recommendations.mjs';
import { gameFactsFor, gameRequirementsFor, gameSummaryFor, gameTrailerFor } from './game-info.mjs';
import { historyThumbnailsFor, screenshotVariantsFor } from './artwork.mjs';
import { STORE_NAMES, storeOf, gamePath, gameSlug, claimUrl } from './games.mjs';
import { steamReviewSourceForGame } from './review-sources.mjs';
import { playerReviewFor } from './player-reviews.mjs';
import { upcomingReveals } from './announcements.mjs';
import { GUIDES } from './guides.mjs';

const icons = {
  archive: '<path d="M4 4h16v4H4zM6 8v11h12V8m-8 4h4"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12"/><path d="M12 8C4.5 9 5 3 8.4 3.6 10.3 3.9 12 8 12 8Zm0 0s1.7-4.1 3.6-4.4C19 3 19.5 9 12 8Z"/>',
  timer: '<circle cx="12" cy="14" r="7.5"/><path d="M12 10v4l2.5 1.5M9 3h6m-3 0v3m5.5 1.5L20 5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.8v5.5l3.3 2"/>',
  check: '<path d="m12 2.8 7.4 2.8v5.5c0 4.9-3.2 8-7.4 10.1-4.2-2.1-7.4-5.2-7.4-10.1V5.6z"/><path d="m8.5 11.7 2.3 2.3 4.7-4.8"/>',
  steam: '<path fill="currentColor" stroke="none" d="M11.98 2a10 10 0 0 0-9.88 8.46l5.31 2.18a2.8 2.8 0 0 1 1.58-.19l2.4-3.48v-.04a4 4 0 1 1 4 4l-.1.01-3.41 2.44a2.94 2.94 0 0 1-5.78 1l-3.47-1.43A10 10 0 1 0 11.98 2Zm-4.9 13.96 1.53.65a1.72 1.72 0 0 0 1.33-3.18l-1.6-.66a2.3 2.3 0 1 1-1.26 3.19Zm8.32-4.43a2.62 2.62 0 1 1 0-5.23 2.62 2.62 0 0 1 0 5.23Zm.02-.71a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8Z"/>',
  link: '<path d="m10 13.5 4.5-4.5m-6 2-2 2a3.7 3.7 0 1 0 5.2 5.2l2-2m-3.4-8.4 2-2a3.7 3.7 0 1 1 5.2 5.2l-2 2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 4.4 4.4"/>',
  rss: '<circle cx="5" cy="19" r="1.6" fill="currentColor" stroke="none"/><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  book: '<path d="M12 5c-3-2-7-2-9-1v15c2-1 6-1 9 1 3-2 7-2 9-1V4c-2-1-6-1-9 1Zm0 0v15"/>',
};

function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name]}</svg>`;
}

function escape(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function safeLink(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? escape(url.href) : '';
  } catch { return ''; }
}

function mediaURL(value) {
  if (typeof value !== 'string') return '';
  if (/^\/media\/[\w.-]+$/.test(value) && !['/media/.', '/media/..'].includes(value)) return value;
  try {
    const url = new URL(value);
    const steamArtwork = /^(?:shared|cdn)(?:\.(?:fastly|akamai|cloudflare))?\.steamstatic\.com$/;
    const steamUserArtwork = /^(?:images|shared)(?:\.(?:fastly|akamai|cloudflare))?\.steamusercontent\.com$/;
    const publisherArtwork = /^(?:(?:images|images2|cdn[0-9]*|itemstore)\.unrealengine\.com|(?:cdn[0-9]*|media|images|static-assets-prod)\.epicgames\.com|(?:images|images[0-9]+|items)\.gog-statics\.com)$/;
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
        (steamArtwork.test(url.hostname) || steamUserArtwork.test(url.hostname) || publisherArtwork.test(url.hostname))) return url.href;
  } catch { /* Restrict remote artwork to official store CDNs. */ }
  return '';
}

function artworkSource(value, thumbnail = false) {
  const url = mediaURL(value);
  const variants = thumbnail && historyThumbnailsFor(url);
  if (variants) {
    const original = variants.at(-1);
    const srcset = variants.map(image => escape(image.url) + ' ' + image.width + 'w').join(', ');
    // Lazy auto-sizing uses the full rendered crop width, including text zoom.
    // Browsers without auto-sizing keep the original full-image fallback.
    return `class="responsive-thumbnail" src="${escape(original.url)}" width="${original.width}" height="${original.height}" srcset="${srcset}" sizes="auto, ${original.width}px"`;
  }
  // These size variants are published in GOG's official product-page picture.
  // Limit rewriting to original content-hash covers on that exact CDN host.
  const cover = /^https:\/\/images\.gog-statics\.com\/([a-f0-9]{64})\.(?:png|jpg)$/.exec(url);
  if (!cover) return `src="${escape(url)}"`;
  const variant = width => `https://images.gog-statics.com/${cover[1]}_product_card_v2_mobile_slider_${width}.jpg`;
  const sizes = thumbnail ? '(max-width: 680px) 61px, 96px' :
    '(max-width: 680px) calc(100vw - 2rem), (max-width: 920px) 40vw, (max-width: 1395px) 43vw, 600px';
  // Tall desktop cards crop with object-fit:cover: their source needs more
  // pixels than the visible column width alone. Keep full cards at least 855px.
  const widths = thumbnail ? [450,639,855,1710] : [855,1710];
  return `src="${variant(thumbnail ? 450 : 855)}" srcset="${widths.map(width => variant(width) + ' ' + width + 'w').join(', ')}" sizes="${sizes}"`;
}

function gameArtwork(value, highPriority = false, alt = '') {
  const url = mediaURL(value);
  const image = `<img ${artworkSource(url)} alt="${escape(alt)}" ${highPriority ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
  const variants = screenshotVariantsFor(url);
  if (!variants) return image;
  // Wide layouts can crop tall panels, so retain the full screenshot there.
  // On narrow screens let the browser choose using the measured image widths.
  return `<picture><source media="(max-width: 680px)" srcset="${escape(variants.thumbnail)} ${variants.thumbnailWidth}w, ${escape(url)} ${variants.fullWidth}w" sizes="calc(100vw - 2rem)">${image}</picture>`;
}

function siteURL(path, origin) {
  try {
    const base = new URL(origin);
    if (base.protocol !== 'https:' || base.username || base.password) return '';
    return new URL(path, base.origin).href;
  } catch { return ''; }
}

function absoluteMedia(value, origin) {
  const image = mediaURL(value);
  return image.startsWith('/') ? siteURL(image, origin) : image;
}

const dateFmt = (options) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options });
const shortDate = dateFmt({ month: 'short', day: 'numeric' });
const fullDate = dateFmt({ month: 'short', day: 'numeric', year: 'numeric' });
const exactTime = dateFmt({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

function asDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date : null;
}

const historicalTime = dateFmt({ year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

function localTime(value, showYear = false) {
  const date = asDate(value);
  if (!date) return 'Awaiting confirmation';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `<time datetime="${escape(value)}">${fullDate.format(date)}</time>`;
  return `<time data-local${showYear ? ' data-local-year' : ''} datetime="${date.toISOString()}">${(showYear ? historicalTime : exactTime).format(date)}</time>`;
}

function weekBounds(value) {
  const start = new Date(value);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  return { start, end };
}

function weekLabel(now) {
  const { start, end } = weekBounds(now);
  const startLabel = (start.getUTCFullYear() === end.getUTCFullYear() ? shortDate : fullDate).format(start);
  const endLabel = start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear()
    ? String(end.getUTCDate()) + ', ' + end.getUTCFullYear() : fullDate.format(end);
  return `${startLabel} – ${endLabel}`;
}

function brand() {
  return `<a class="brand" href="/" aria-label="Games ToKeep home"><svg viewBox="0 0 36 35" class="brand-icon" fill="none" aria-hidden="true"><path fill="currentColor" d="M30 4H12L5 11v14l7 6h18V17H18v6h6v2H15l-3-3v-8l3-3h15z"/></svg><span>Games ToKeep</span></a>`;
}

const shortStores = { steam: 'Steam', epic: 'Epic', gog: 'GOG' };
const storeDescriptions = {
  steam: 'Check whether a free-to-keep Steam game is available in the US. Browse verified giveaway deadlines and the games we have tracked.',
  epic: 'Track Epic Games Store PC giveaways in the US, including current offers, claim deadlines, upcoming giveaways and mystery game reveal dates.',
  gog: 'Find limited-time GOG giveaways for PC games you can keep. Check US claim deadlines and instructions for adding each game to your GOG library.'
};
const storeGuides = {
  steam: [
    ['Is free-to-keep the same as a Free Weekend?', 'A <a href="https://partner.steamgames.com/doc/marketing/discounts/freetokeep?language=english">free-to-keep promotion</a> adds a permanent game license to your Steam account when you claim it in time. A <a href="https://partner.steamgames.com/doc/marketing/discounts/freeweekends?language=english">Free Weekend</a> gives temporary access; continuing to play after it ends requires a purchase. <a href="/archive/?type=trial&amp;store=steam">Browse Steam free trials.</a>'],
    ['Do I need to install before the giveaway ends?', 'For a standard Steam free-to-keep promotion, claim the license before the deadline and install later. For a game marked “Free before paid”, check the publisher’s instructions on the game details page. Installing or playing a Free Weekend does not make its temporary license permanent.'],
  ],
  epic: [
    ['Do I keep an Epic giveaway after it ends?', 'Yes. Claim the game during its free offer and it stays in your library after the promotion ends, as explained in <a href="https://www.epicgames.com/site/epic-games-store-faq?lang=en-US">Epic’s store FAQ</a>. Use the Epic account where you want to keep it.'],
    ['Which Epic giveaways appear here?', 'This page covers PC giveaways. A mobile giveaway does not confirm a free PC copy, so check the platform on Epic’s offer page. Games under Coming soon are not yet ready to claim. We list them as claimable only after a fresh store check once the offer starts. <a href="/how-we-verify/">See how we verify offers.</a>'],
  ],
  gog: [
    ['Why does the game page still show a price?', 'Some GOG giveaways use a separate promotion entry, while the regular product page may still show a purchase price. Use “Claim on GOG” for the offer, then follow GOG’s giveaway instructions and confirm the free claim.'],
    ['Do I need GOG GALAXY?', '<a href="https://www.gog.com/galaxy">GOG GALAXY is optional</a>. You can claim website giveaways in your browser. After claiming, open your <a href="https://www.gog.com/account">GOG library</a>, select the game and choose “Download offline backup game installers” to get its setup files. <a href="https://support.gog.com/hc/en-us/articles/213148105-How-do-I-download-my-purchased-items">GOG’s download guide</a> explains the steps. Online features may have separate requirements.'],
  ],
};
const storePath = store => store ? '/' + store + '/' : '/';
const feedPath = store => '/giveaways.xml' + (store ? '?store=' + store : '');

function feedFollow(store, origin) {
  const path = feedPath(store);
  let address = path;
  try {
    const base = new URL(origin);
    if (['https:', 'http:'].includes(base.protocol)) address = new URL(path, base.origin).href;
  } catch { /* A renderer without an origin still provides the relative feed link. */ }
  const scope = STORE_NAMES[store] || 'All stores';
  return `<details class="rss-follow" data-rss><summary class="follow-link" id="rss" aria-label="RSS feed for ${scope}">${icon('rss')}<span>RSS<span class="rss-extra"> feed</span></span></summary>
    <div class="rss-panel"><p id="rss-instructions">A feed reader collects updates from sites you follow. Copy this address into your reader’s Add feed or Subscribe field.</p>
      <label class="rss-label" for="rss-url">${scope} feed URL</label><div class="rss-copy"><input id="rss-url" data-feed-url type="url" readonly value="${escape(address)}" aria-describedby="rss-instructions rss-note" spellcheck="false"><button type="button" data-copy-feed hidden>Copy URL</button></div>
      <p class="rss-feedback" data-feed-status role="status" aria-atomic="true"></p>
      <p id="rss-note" class="rss-note">Only current free-to-keep offers appear here. An empty feed can still be added to a reader.</p>
      <a class="evidence-link" href="${path}">Open feed file ${icon('arrow')}</a>
    </div></details>`;
}

function storeGuide(store) {
  if (!Object.hasOwn(storeGuides, store)) return '';
  return `<section class="offer-section store-help" aria-labelledby="store-help-title"><h2 id="store-help-title">${shortStores[store]} giveaway guide</h2>
    ${storeGuides[store].map(([question, answer]) => `<details><summary>${escape(question)}</summary><p>${answer}</p></details>`).join('')}
    <a class="detail-link" href="/guides/claim-free-${store}-games/">Read the ${shortStores[store]} claiming guide ${icon('arrow')}</a></section>`;
}

function archivePath(type = 'all', store = null) {
  const query = new URLSearchParams();
  if (type === 'keep' || type === 'trial') query.set('type',type);
  if (Object.hasOwn(STORE_NAMES,store)) query.set('store',store);
  return '/archive/' + (query.size ? '?' + query.toString() : '');
}

function navigation(page) {
  return `<header class="site-nav"><div class="wrap nav-inner">${brand()}
    <nav aria-label="Primary"><a href="/" ${page === 'tracker' ? 'aria-current="page"' : ''}>${icon('gift')}Giveaways</a><a href="/archive/" ${page === 'archive' ? 'aria-current="page"' : ''}>${icon('archive')}Archive</a><a href="/guides/" ${page === 'guides' ? 'aria-current="page"' : page === 'guide' ? 'aria-current="location"' : ''}>${icon('book')}Guides</a></nav></div></header>`;
}

function shell({ body, page, title, description, origin, path, store = null, structured = null, image = '', imageAlt = '', indexable = true, noindex = !indexable }) {
  const canonical = indexable ? siteURL(path, origin) : '';
  const artwork = absoluteMedia(image, origin);
  const preview = canonical && (artwork || siteURL('/media/social-preview.png?v=games-tokeep', origin));
  const previewAlt = artwork ? imageAlt : 'Games ToKeep: free games to keep on Steam, Epic, and GOG.';
  return `<!doctype html>
<html lang="en"><head>
<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-TPDK3CV2"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(description)}"><meta name="theme-color" content="#111318">
${noindex ? '<meta name="robots" content="noindex">' : ''}
${canonical ? `<link rel="canonical" href="${escape(canonical)}"><meta property="og:url" content="${escape(canonical)}">` : ''}<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:type" content="website"><meta property="og:site_name" content="Games ToKeep">
${preview ? `<meta property="og:image" content="${escape(preview)}"><meta property="og:image:alt" content="${escape(previewAlt)}">${artwork ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'}
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)}"><meta name="twitter:description" content="${escape(description)}"><meta name="twitter:image" content="${escape(preview)}"><meta name="twitter:image:alt" content="${escape(previewAlt)}">` : ''}
<link rel="alternate" type="application/rss+xml" title="${store ? STORE_NAMES[store] : 'PC game'} giveaways" href="${feedPath(store)}">
${indexable && structured ? '<script type="application/ld+json">' + JSON.stringify(structured).replace(/</g, '\\u003c') + '</script>' : ''}
<link rel="icon" href="/icon.svg?v=games-tokeep" type="image/svg+xml"><link rel="stylesheet" href="/app.css?v=scalable-cards"><noscript><style>.search-field{display:none}</style></noscript><script src="/app.js?v=fresh-catalogue" defer></script></head>
<body data-page="${page}"><a class="skip" href="#content">Skip to content</a>${navigation(page)}<main id="content">${body}</main>
<footer><div class="wrap footer-inner"><div>${brand()}<span class="fineprint">Independent PC game giveaway tracker.</span></div><div class="footer-links"><a href="/how-we-verify/">How we verify</a><span>Steam leads from <a href="https://www.gamerpower.com/">GamerPower</a></span></div></div></footer></body></html>`;
}

function labelStore(event) {
  return STORE_NAMES[storeOf(event)];
}

function breadcrumbTrail(items) {
  return `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${items.map((item,index) =>
    `<li>${index ? icon('chevron') : ''}${index === items.length - 1
      ? `<span aria-current="page">${escape(item.name)}</span>`
      : `<a href="${escape(item.path)}">${escape(item.name)}</a>`}</li>`).join('')}</ol></nav>`;
}

function displayState(event, now) {
  const status = statusOf(event, now);
  if (status === 'ended' && event.announcedOnly) return 'announcement-ended';
  if ((status === 'active' || status === 'upcoming') &&
      (event.unconfirmedAt || !recentlyVerified(event, now) || !claimUrl(event))) return 'unconfirmed';
  return status;
}

function newestEnd(a, b) {
  return (asDate(b.end || b.endDate)?.getTime() || 0) - (asDate(a.end || a.endDate)?.getTime() || 0);
}

function closingSoon(a, b) {
  const first = asDate(a.end || a.endDate)?.getTime() ?? Infinity;
  const second = asDate(b.end || b.endDate)?.getTime() ?? Infinity;
  return first === second ? a.title.localeCompare(b.title, 'en') : first - second;
}

function countDown(end, now) {
  const minutes = Math.max(0, Math.ceil((asDate(end) - new Date(now)) / 60000));
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h left`;
  return hours ? `${hours}h ${minutes % 60}m left` : `${minutes}m left`;
}

function storeTag(event) {
  const store = storeOf(event);
  return `<span class="store-tag store-${store}">${STORE_NAMES[store]}</span>`;
}

function giveType(event) {
  if (isFreeBeforePaid(event)) return 'Free before paid';
  return event.category === 'keep' ? 'Free to keep' : 'Free trial';
}

function storeNav(store) {
  const tabs = [[null, 'All stores'], ['steam', 'Steam'], ['epic', 'Epic'], ['gog', 'GOG']];
  return `<nav aria-label="Giveaways by store" class="store-nav">${tabs.map(([key, label]) =>
    `<a href="${storePath(key)}"${key === store ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}

function checkedTime(event) {
  if (!asDate(event.verifiedAt)) return '';
  const label = event.verificationMethod === 'publisher' ? 'Publisher announcement checked' :
    event.verificationMethod === 'editorial' ? 'Official offer checked' : 'US store verified';
  return `<span class="checked">${icon('check')}${label} ${localTime(event.verifiedAt)}</span>`;
}

function deadline(event, now) {
  const cutoff = event.end || event.endDate;
  const beforePaid = isFreeBeforePaid(event);
  if (!cutoff) return beforePaid ? '<span>Price change date unannounced</span>' : '<span>Deadline unannounced</span>';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(cutoff);
  const label = beforePaid ? 'Goes paid' : event.category === 'keep' ? 'Claim by' : 'Play until';
  return `<span>${label} ${localTime(cutoff)}${dateOnly ? ' · Time unannounced' : ''}</span>
    ${dateOnly || beforePaid ? '' : `<span class="countdown" data-countdown="${escape(cutoff)}">${countDown(cutoff, now)}</span>`}`;
}

function activeOffer(event, now, detail = false) {
  const keep = event.category === 'keep';
  const beforePaid = isFreeBeforePaid(event);
  const store = storeOf(event);
  const url = safeLink(claimUrl(event));
  const label = (keep ? 'Claim on ' : 'Play on ') + shortStores[store];
  const instructions = detail && !keep && event.verificationMethod === 'publisher' && safeLink(event.sourceUrl);
  const access = instructions && typeof event.accessInstructions === 'string' && event.accessInstructions.trim();
  return `<div class="offer-terms" id="offer-${escape(event.id)}" data-event-id="${escape(event.id)}" data-category="${event.category}">
    <div class="offer-meta">${storeTag(event)}<span class="price">${!beforePaid && event.originalPrice ? `<s>${escape(event.originalPrice)}</s> ` : ''}${giveType(event)}</span></div>
    ${detail ? `<p class="entitlement">${beforePaid ? 'Add it to your library before the paid transition to keep it.' : keep ? 'Adds the base game to your ' + labelStore(event) + ' library. A free store account is required.' : 'Access lasts through the trial period.'}</p>` : ''}
    ${access ? `<p class="entitlement" data-access-instructions>${escape(access)}</p>` : ''}
    <div class="deadline">${icon('clock')}${deadline(event, now)}</div>
    <div class="actions">${url ? `<a class="claim-button" href="${url}" data-offer-action="${keep ? 'claim' : 'play'}" aria-label="${escape(label + ' for ' + event.title)}">${label}${icon('arrow')}</a>` : ''}${instructions ? `<a class="detail-link" href="${instructions}" data-offer-action="instructions">Trial instructions ${icon('arrow')}</a>` : ''}</div>
    ${detail ? checkedTime(event) : ''}</div>`;
}

function claimGuides(events) {
  const giveaways = events.filter(event => event.category === 'keep');
  if (!giveaways.length) return '';
  const instructions = {
    steam: 'Sign in to Steam and use the free-to-keep offer to add the game to your account before the deadline.',
    epic: 'Sign in to your Epic Games account and select Get. Check that the order is free, then complete the checkout before the deadline.',
    gog: 'Sign in to GOG and follow the free offer’s instructions to add the game to your library before the deadline.'
  };
  const confirmation = {
    steam: 'Steam library',
    epic: '<a href="https://www.epicgames.com/account/transactions">Epic Games transactions</a> or Epic Games Launcher library',
    gog: '<a href="https://www.gog.com/account">GOG library</a>'
  };
  return `<section class="offer-section claim-guides" data-claim-guides aria-labelledby="claim-heading"><h2 id="claim-heading">How to claim</h2>
    ${giveaways.map(event => {
      const store = storeOf(event);
      if (isFreeBeforePaid(event)) {
        const source = safeLink(event.sourceUrl);
        const steps = event.claimInstructions || event.accessInstructions;
        return `<div class="claim-guide" data-claim-guide="${escape(event.id)}"><h3>${labelStore(event)}</h3><div>
          ${steps ? `<p class="entitlement" data-access-instructions>${escape(steps)}</p>` : ''}
          ${source ? `<a class="evidence-link" href="${source}">${icon('link')}Publisher announcement</a>` : ''}</div></div>`;
      }
      return `<div class="claim-guide" data-claim-guide="${escape(event.id)}"><h3>${labelStore(event)}</h3><ol class="claim-steps">
        <li>Open the official offer using <strong>Claim on ${shortStores[store]}</strong> above.${store === 'gog' ? ' The regular game page may still show a price; use the giveaway banner.' : ''}</li>
        <li>${escape(event.claimInstructions || instructions[store])}</li>
        <li>Confirm <strong>${escape(event.title)}</strong> appears in your ${confirmation[store]}. Once claimed, it’s yours to keep. You can install it later.</li>
      </ol></div>`;
    }).join('')}</section>`;
}

function gameCard(events, catalog, now, featured) {
  const first = events[0];
  const path = escape(gamePath(first, catalog));
  const image = (featured && mediaURL(first.hero)) || mediaURL(first.image);
  const summary = featured ? recommendationFor(first) : curatedRecommendationFor(first);
  const heading = featured ? 'h2' : 'h3';
  const additionalOffers = events.slice(1).map(event => activeOffer(event, now)).join('');
  const notes = summary ? `<p class="game-summary">${escape(summary)}</p>` : '';
  return `<article class="game-card${featured ? ' featured-offer' : ''}">
    ${image ? `<a class="game-art" href="${path}" aria-label="Details for ${escape(first.title)}">${gameArtwork(image,featured,'Details for ' + first.title)}</a>` : ''}
    <div class="game-copy"><${heading}><a href="${path}">${escape(first.title)}</a></${heading}>
    ${activeOffer(first, now)}
    ${additionalOffers || notes ? `<div class="card-notes">${additionalOffers}${notes}</div>` : ''}
    <a class="detail-link" href="${path}" aria-label="View giveaway details for ${escape(first.title)}">Game details ${icon('arrow')}</a></div></article>`;
}

function historyRow(event, catalog) {
  const image = mediaURL(event.image);
  const path = escape(gamePath(event, catalog));
  const end = event.end || event.endDate;
  return `<article class="history-entry" id="offer-${escape(event.id)}" data-archive-row data-title="${escape(event.title)}"><a class="history-row" href="${path}" aria-label="View ${escape(event.title)} game details">
    <div class="history-art">${image ? `<img ${artworkSource(image,true)} alt="" loading="lazy">` : icon('archive')}</div>
    <div class="history-game"><h3>${escape(event.title)}</h3><span>${labelStore(event)} · ${giveType(event)}</span></div>
    <div class="history-dates">${asDate(event.start) ? `<span>${event.startEvidence === 'first-verified' ? 'First verified' : 'Started'} ${localTime(event.start, true)}</span>` : ''}
    ${asDate(end) ? `<span>${isFreeBeforePaid(event) ? 'Scheduled price change' : 'Ended'} ${localTime(end, true)}</span>` : ''}</div>
    <span class="history-source" aria-hidden="true">${icon('arrow')}</span></a></article>`;
}

function statusDestination(event, catalog, now) {
  const path = gamePath(event, catalog);
  const selection = gameSelection(catalog, now, gameSlug(event, catalog));
  const inHero = selection && (selection.live.length ? selection.live.includes(event) : selection.record === event);
  return inHero ? path : path + '#history-' + encodeURIComponent(event.id);
}

function statusList(events, catalog, now, heading, kind, reveals = []) {
  if (!events.length && !reveals.length) return '';
  return `<section class="offer-section"${kind === 'trial' || kind === 'upcoming' ? ' data-live-status' : ''}><h2>${heading}</h2><ul class="status-list">${events.map(event =>
    `<li id="offer-${escape(event.id)}"><div>${storeTag(event)}<a href="${escape(statusDestination(event, catalog, now))}">${escape(event.title)}</a></div>
    <span>${kind === 'announcement-ended' ? 'Announced window ended ' + localTime(event.end || event.endDate, true) : kind === 'upcoming' ? 'Starts ' + localTime(event.start) : kind === 'trial' ? (event.end || event.endDate ? 'Play until ' + localTime(event.end || event.endDate) : 'End time unannounced') : event.verificationMethod === 'publisher' ? 'Publisher offer awaiting confirmation' : 'Awaiting store confirmation'}</span></li>`).join('')}${reveals.map(reveal =>
    `<li data-reveal-expires="${escape(reveal.expiresAt)}"><div>${storeTag(reveal)}<a href="${escape(reveal.sourceUrl)}">Mystery game reveal</a></div><span>Reveals ${localTime(reveal.revealAt)}</span></li>`).join('')}</ul></section>`;
}

function staleStores(catalog, stores, now) {
  return stores.filter(store => {
    const record = catalog.stores?.[store] ?? (store === 'steam' ? {checkedAt: catalog.checkedAt, ok: !catalog.refreshFailed && catalog.sourceStatus !== 'error'} : null);
    return !record || record.ok === false || !recentlyVerified({verifiedAt: record.checkedAt}, now);
  });
}

export function renderHome(catalog, now = new Date(), origin = '', store = null) {
  const stores = store ? [store] : Object.keys(STORE_NAMES);
  const available = new Map();
  const ended = [], upcoming = [], unconfirmed = [];
  const events = preferSteamKeepOffers(catalog.events || [],now).filter(event => event.category === 'keep' && stores.includes(storeOf(event)));
  for (const event of events.sort(closingSoon)) {
    const state = displayState(event, now);
    if (state === 'active') {
      const game = gameSlug(event, catalog);
      if (!available.has(game)) available.set(game, []);
      available.get(game).push(event);
    } else if (state === 'ended' && !event.historical) ended.push(event);
    else if (state === 'upcoming') upcoming.push(event);
    else if (state === 'unconfirmed') unconfirmed.push(event);
  }
  ended.sort(newestEnd);
  upcoming.sort((a,b) => Date.parse(a.start) - Date.parse(b.start));
  const groups = [...available.values()];
  const stale = staleStores(catalog, stores, now);
  const storeName = STORE_NAMES[store];
  const title = store ? `Free ${shortStores[store]} Game Giveaways | Games ToKeep` : 'Free PC Game Giveaways – Steam, Epic & GOG | Games ToKeep';
  const description = storeDescriptions[store] ??
    'Track limited-time PC game giveaways on Steam, the Epic Games Store and GOG. Find games you can keep, with US claim deadlines and official store links.';
  const follow = feedFollow(store,origin);
  const emptyTitle = stale.length ? 'Giveaway availability is awaiting a fresh check.' :
    `No verified ${storeName ? storeName + ' ' : ''}giveaways to claim right now.`;
  const sectionTitle = groups.length === 1 ? '1 game to claim' : groups.length + ' games to claim';
  const body = `<header class="giveaway-mast"><div class="wrap"><p class="hero-kicker"><span class="signal"></span>${weekLabel(now)}</p>
    <h1>FREE GAME <em>TO KEEP</em></h1><p class="mast-intro">Find free games and giveaways on Steam, the Epic Games Store, and GOG. Claim a game before its free offer ends, and it’s yours to keep.</p></div></header>
    <div class="wrap board"><div class="board-tools">${storeNav(store)}${follow}</div>
      ${groups.length ? `<div class="section-heading live-heading"><span class="live-counter"><i></i>${sectionTitle}</span>${groups.length > 1 ? '<span class="sort-note">Ending soonest first</span>' : ''}</div>
      ${gameCard(groups[0],catalog,now,true)}${groups.length > 1 ? `<div class="offer-grid">${groups.slice(1).map(group => gameCard(group,catalog,now,false)).join('')}</div>` : ''}`
      : `<div class="empty-panel">${icon('gift')}<div><h2>${emptyTitle}</h2>${store ? '<a class="detail-link" href="/">Browse all stores ' + icon('arrow') + '</a>' : '<a class="detail-link" href="#rss-url" data-open-feed>Follow new giveaways via RSS ' + icon('rss') + '</a>'}</div></div>`}
      ${stale.length ? `<p class="data-notice" role="status">Awaiting a fresh check from ${stale.map(s => STORE_NAMES[s]).join(', ')}.</p>` : ''}
      ${statusList(upcoming,catalog,now,'Coming soon','upcoming',upcomingReveals(catalog,now,stores))}${statusList(unconfirmed,catalog,now,'Awaiting confirmation','unconfirmed')}
      <section class="offer-section" id="recently-ended"><div class="section-heading"><h2>Recently ended</h2><a class="archive-link" href="${escape(archivePath('keep',store))}">View archive ${icon('arrow')}</a></div>
      ${ended.length ? `<div class="history-list">${ended.slice(0,3).map(event => historyRow(event,catalog)).join('')}</div>` : '<p class="type-empty">No recently ended giveaways to show. Browse the archive for past offers.</p>'}</section>${storeGuide(store)}</div>`;
  const homeURL = !store && siteURL('/',origin);
  const structured = homeURL ? {'@context':'https://schema.org','@type':'WebSite',name:'Games ToKeep',url:homeURL} : null;
  return shell({body,page:'tracker',title,description,origin,path:storePath(store),store,structured});
}

function historyEntry(event, now) {
  const status = displayState(event, now);
  const labels = { active: event.category === 'keep' ? 'Available now' : 'Trial live', upcoming: 'Announced', ended: 'Ended', 'announcement-ended': 'Announced window ended', unconfirmed: 'Awaiting confirmation' };
  const end = event.end || event.endDate;
  const url = safeLink(event.sourceUrl) || safeLink(claimUrl(event));
  return `<li id="history-${escape(event.id)}" tabindex="-1"><div class="timeline-head">${storeTag(event)}<strong>${giveType(event)}</strong><span class="state state-${status}">${labels[status]}</span></div>
    <div class="timeline-dates">${event.start ? `<span>${event.startEvidence === 'first-verified' ? 'First verified' : 'Start'} ${localTime(event.start, true)}</span>` : ''}
    ${end ? `<span>${isFreeBeforePaid(event) ? 'Scheduled price change' : 'End'} ${localTime(end, true)}</span>` : '<span>End time unannounced</span>'}</div>
    ${status === 'announcement-ended' ? '<p class="announcement-note">Claim availability was never verified during this window.</p>' : ''}
    ${event.historical ? `<div class="historical-evidence"><p>Historical giveaway documented from an official announcement.</p>
      ${event.historyReview?.note ? `<p>${escape(event.historyReview.note)}</p>` : ''}
      <ul>${(event.historyReview?.sources || []).filter(source => safeLink(source.url)).map(source => `<li><a class="evidence-link" href="${safeLink(source.url)}">${icon('link')}${escape(source.title)}</a></li>`).join('')}</ul>
      ${event.historyReview?.checkedAt ? `<p class="source-review">Sources reviewed ${localTime(event.historyReview.checkedAt.slice(0,10),true)}. This is not a new giveaway.</p>` : ''}</div>` :
      url ? `<a class="evidence-link" href="${url}">${icon('link')}${event.verificationMethod === 'publisher' ? (event.category === 'trial' ? 'Publisher’s trial instructions' : 'Publisher announcement') : 'Official source'}</a>` : ''}</li>`;
}

function currentAlternatives(catalog, now, slug, preferredStore) {
  const candidates = preferSteamKeepOffers(catalog.events || [],now).filter(event => storeOf(event) && event.category === 'keep' &&
    displayState(event, now) === 'active' && gameSlug(event, catalog) !== slug)
    .sort((a, b) => Number(storeOf(b) === preferredStore) - Number(storeOf(a) === preferredStore) || closingSoon(a, b));
  const games = new Map();
  for (const event of candidates) {
    const key = gameSlug(event, catalog);
    if (!games.has(key)) games.set(key, event);
    if (games.size === 3) break;
  }
  if (!games.size) return '';
  return `<section class="offer-section related-offers" aria-labelledby="current-offers-title"><div class="section-heading"><h2 id="current-offers-title">Free games you can claim now</h2><a class="archive-link" href="/">View all ${icon('arrow')}</a></div>
    <div class="offer-grid">${[...games.values()].map(event => gameCard([event],catalog,now,false)).join('')}</div></section>`;
}

function gameMetadata(event, now) {
  const state = displayState(event, now);
  const keep = event.category === 'keep';
  const name = event.title;
  const store = labelStore(event);
  const beforePaid = isFreeBeforePaid(event);
  const kind = beforePaid ? 'Free Before Paid offer' : keep ? 'giveaway' : 'free trial';
  let title, description;
  if (beforePaid && (state === 'unconfirmed' || state === 'ended')) {
    const pending = state === 'unconfirmed';
    title = `${name} Free Before Paid ${pending ? 'Status & History' : 'Offer History'}`;
    description = pending
      ? `We can’t currently confirm ${name}’s ${kind} on ${store}.`
      : `Review the terms of ${name}’s ${kind} on ${store}.`;
    const date = asDate(event.endDate);
    description += date ? ` The publisher scheduled the price change for ${fullDate.format(date)}.`
      : ' See the publisher’s announcement for the scheduled price change.';
  } else if (state === 'active' && beforePaid) {
    title = `${name} Free Before Paid on ${shortStores[storeOf(event)]}`;
    description = `See how to keep ${name} on ${store} before it becomes paid. Check the publisher’s conditions and announced price change date.`;
  } else if (state === 'active') {
    title = `${name} ${keep ? 'Free to Keep' : 'Free Trial'} on ${shortStores[storeOf(event)]}`;
    description = keep
      ? `Claim ${name} free to keep on ${store}. Check the claim deadline, official store link, step-by-step instructions and giveaway history.`
      : `Play ${name} during a limited-time free trial on ${store}. Check access dates and official instructions. This trial does not grant a permanent copy.`;
  } else if (state === 'upcoming') {
    title = `${name} Upcoming ${keep ? 'Free Giveaway' : 'Free Trial'}`;
    description = `${name} has an announced ${keep ? 'free-to-keep offer' : 'free trial'} on ${store}. Check the scheduled dates and availability before it opens.`;
  } else if (state === 'unconfirmed') {
    title = `${name} ${keep ? 'Giveaway' : 'Free Trial'} Status & History`;
    description = event.verificationMethod === 'publisher'
      ? `We can’t currently confirm ${name}’s ${kind} on ${store} from the publisher’s announcement. Check the recorded dates and official instructions.`
      : `We can’t currently confirm ${name}’s ${kind} on ${store}. Review the recorded dates, official source and past promotions.`;
  } else if (state === 'announcement-ended') {
    title = `${name} Announced ${keep ? 'Giveaway' : 'Trial'} Window Ended`;
    description = `The announced ${kind} window for ${name} has ended. Availability was not verified during this window. Review the recorded dates and official source.`;
  } else {
    title = `${name} ${keep ? 'Giveaway' : 'Free Trial'} Ended – Offer History`;
    description = `The tracked ${store} ${kind} for ${name} has ended. Review its dates and official source, or browse current free-to-keep games.`;
  }
  return { title: title + ' | Games ToKeep', description };
}

function versionFacts(events, now) {
  const platformLabels = {windows:'Windows',macos:'macOS',linux:'Linux'};
  const modeLabels = {'single-player':'Single-player','co-op':'Co-op','local-multiplayer':'Local multiplayer',
    'online-multiplayer':'Online multiplayer','online-co-op':'Online co-op','local-co-op':'Local co-op'};
  const records = [];
  const parents = [];
  const aliases = new Map();
  const root = index => parents[index] === index ? index : (parents[index] = root(parents[index]));
  for (const event of events) {
    const facts = gameFactsFor(event,now);
    const requirements = gameRequirementsFor(event,now);
    const store = storeOf(event);
    const productId = event.productId ?? (store === 'steam' ? event.appid : undefined);
    const id = typeof productId === 'string' || Number.isSafeInteger(productId) ? String(productId) : '';
    const keys = id && !/^https?:/i.test(id) ? [store + ':id:' + id] : [];
    for (const value of [facts?.sourceUrl, requirements?.sourceUrl, event.storeUrl, id]) {
      try {
        const url = new URL(value);
        if (url.protocol !== 'https:' || url.username || url.password || url.port) continue;
        let product;
        if (store === 'steam' && url.hostname === 'store.steampowered.com') {
          product = url.pathname.match(/^\/app\/(\d+)(?:\/[^/]*)?\/?$/)?.[1];
        } else if (store === 'epic' && url.hostname === 'store.epicgames.com') {
          product = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?p\/([a-z\d]+(?:-[a-z\d]+)*)\/?$/i)?.[1].toLowerCase();
        } else if (store === 'gog' && ['gog.com','www.gog.com'].includes(url.hostname)) {
          product = url.pathname.match(/^\/(?:[a-z]{2}\/)?game\/([a-z\d][a-z\d_-]*)\/?$/i)?.[1].toLowerCase();
        }
        if (product) keys.push(store + ':url:' + product);
      } catch { /* A missing or invalid link establishes no product alias. */ }
    }
    if (!keys.length) keys.push(store + ':event:' + event.id);
    // Compatibility and minimum requirements may be checked separately. A new
    // observation of one must not replace or redate the other.
    const observations = Object.fromEntries(Object.entries({facts,requirements}).map(([field,value]) => [field, {
      value, captured:Boolean(value) || Object.hasOwn(event,field),
      checked:Date.parse(value?.observedAt || event[field]?.observedAt || event.verifiedAt) || 0
    }]));
    const index = records.push({event,observations}) - 1;
    parents.push(index);
    // A stable ID joins renamed product links; a shared official URL joins an
    // older URL identity to its namespace. Resolve every alias before selecting
    // evidence so that a later bridge cannot leave two versions on the page.
    for (const key of keys) {
      if (aliases.has(key)) parents[root(index)] = root(aliases.get(key));
      else aliases.set(key,index);
    }
  }
  const versions = new Map();
  for (const [index, record] of records.entries()) {
    const key = root(index);
    if (!versions.has(key)) versions.set(key,{event:record.event});
    const version = versions.get(key);
    for (const [field,observation] of Object.entries(record.observations)) {
      // An explicit empty capture clears only its own kind of metadata.
      if (observation.captured && (!version[field] || observation.checked > version[field].checked))
        version[field] = observation;
    }
  }
  const details = [...versions.values()].map(version => ({event:version.event,
    facts:version.facts?.value, requirements:version.requirements?.value})).filter(({facts,requirements}) => facts || requirements);
  if (!details.length) return '';
  return `<div class="game-facts">${details.map(({event,facts,requirements}) => `<div class="version-facts">
    <h3>${labelStore(event)} version</h3><dl>
    ${facts?.platforms.length ? `<div><dt>Operating systems</dt><dd>${facts.platforms.map(value => platformLabels[value]).join(' · ')}</dd></div>` : ''}
    ${facts?.playModes.length ? `<div><dt>Play modes</dt><dd>${facts.playModes.map(value => modeLabels[value]).join(' · ')}</dd></div>` : ''}
    ${facts?.thirdPartyAccount ? `<div><dt>Third-party account</dt><dd>${escape(facts.thirdPartyAccount)}</dd></div>` : ''}
    ${facts?.languages?.length ? `<div><dt>Languages listed by ${shortStores[storeOf(event)]}</dt><dd>${facts.languages.map(escape).join(' · ')}</dd></div>` : ''}
    ${requirements ? requirements.minimum.map(row => `${row.memory ? `<div><dt>${platformLabels[row.platform]} minimum memory</dt><dd>${escape(row.memory)}</dd></div>` : ''}${row.storage ? `<div><dt>${platformLabels[row.platform]} minimum storage</dt><dd>${escape(row.storage)}</dd></div>` : ''}${row.network ? `<div><dt>${platformLabels[row.platform]} network requirement</dt><dd>${escape(row.network)}</dd></div>` : ''}`).join('') : ''}
    </dl><a class="evidence-link" href="${escape(requirements?.sourceUrl || facts.sourceUrl)}">${icon('link')}${requirements ? 'Full system requirements' : 'Official game details'}</a>
    </div>`).join('')}</div>`;
}

function playerReviews(events, catalog, now) {
  const source = steamReviewSourceForGame(events,now);
  if (!source) return '';
  const review = playerReviewFor(catalog,source.appid,now);
  return `<section class="about-game player-reviews"><h2>Steam player reviews</h2>
    ${review ? `<div data-review-expires="${escape(review.expiresAt)}"><p class="review-score">${review.total ? `<strong>${review.percent}% positive</strong><span>${review.total.toLocaleString('en-US')} reviews</span>` : '<span>No Steam purchase reviews recorded.</span>'}</p>
    <p class="review-scope">Steam purchases, all languages. Off-topic activity excluded.<br>Checked ${localTime(review.observedAt,true)}</p></div>` : ''}
    <a class="evidence-link" href="${escape(source.url)}">${icon('link')}${source.url.endsWith('#app_reviews_hash') ? 'Read player reviews on Steam' : 'View Steam store page'}</a></section>`;
}

// Keep contextual links and the detail hero on the same offer-selection rules.
function gameSelection(catalog, now, slug) {
  if (!slug) return null;
  const events = (catalog.events || []).filter(event => storeOf(event) && ['keep', 'trial'].includes(event.category) && gameSlug(event, catalog) === slug);
  if (!events.length) return null;
  events.sort((a,b) => (Date.parse(b.start || b.verifiedAt) || 0) - (Date.parse(a.start || a.verifiedAt) || 0));
  const live = preferSteamKeepOffers(events,now).filter(event => displayState(event, now) === 'active')
    .sort((a, b) => Number(b.category === 'keep') - Number(a.category === 'keep') || closingSoon(a,b));
  const upcoming = events.filter(event => displayState(event, now) === 'upcoming').sort((a,b) => Date.parse(a.start) - Date.parse(b.start));
  const pending = events.filter(event => displayState(event, now) === 'unconfirmed');
  const completed = events.filter(event => ['ended','announcement-ended'].includes(displayState(event, now))).sort(newestEnd);
  const record = live[0] || upcoming[0] || pending[0] || completed[0] || events[0];
  return {events, live, record};
}

export function renderGame(catalog, now = new Date(), origin = '', slug) {
  const selection = gameSelection(catalog, now, slug);
  if (!selection) return null;
  const {events, live, record} = selection;
  const artwork = mediaURL(record.hero) || mediaURL(record.image);
  const image = artwork;
  const synopsis = gameSummaryFor(record);
  const summary = escape(synopsis);
  const facts = versionFacts([record,...events],now);
  const trailer = [record,...events].map(gameTrailerFor).find(Boolean);
  const recommendation = curatedRecommendationFor(record);
  const editorial = recommendation && recommendation !== synopsis.trim() ? escape(recommendation) : '';
  const name = escape(record.title);
  const keep = record.category === 'keep';
  const store = storeOf(record);
  const parent = keep ? {name:labelStore(record),path:storePath(store)} :
    {name:shortStores[store] + ' trials',path:archivePath('trial',store)};
  const state = displayState(record, now);
  const cutoff = asDate(record.end) ? record.end : record.endDate;
  const statusCopy = state === 'upcoming' ? '<strong>Announced</strong><p>Starts ' + localTime(record.start) + ' on ' + labelStore(record) + '.</p>' :
    state === 'announcement-ended' ? '<strong>Announced window ended</strong><p>Claim availability was never verified during this window.</p>' :
    state === 'ended' && isFreeBeforePaid(record) ? `<strong>Offer ended</strong>${asDate(cutoff) ? `<p>The publisher scheduled the switch to paid for ${localTime(cutoff, true)}.</p>` : ''}` :
    state === 'ended' ? `<strong>${keep ? 'Giveaway ended' : 'Trial ended'}</strong>${asDate(cutoff) ? `<p>This ${keep ? 'giveaway' : 'trial'} ended ${localTime(cutoff, true)} on ${labelStore(record)}.</p>` : ''}
      <p>${keep ? 'If you claimed the game during this giveaway, it stays in your library. You can install it later.' : 'This trial provided temporary access and did not grant a permanent copy of the game.'}</p>` :
    record.verificationMethod === 'publisher'
      ? '<strong>Awaiting confirmation</strong><p>We can’t currently confirm access from the publisher’s announcement and instructions.</p>'
      : `<strong>Awaiting store confirmation</strong><p>We can’t currently confirm this offer’s availability on ${labelStore(record)}.</p>`;
  const { title, description } = gameMetadata(record, now);
  const body = `<div class="wrap detail-wrap">${breadcrumbTrail([{name:'Giveaways',path:'/'},parent,{name:record.title}])}
    <article class="game-detail"><div class="detail-hero${image ? '' : ' no-image'}">${image ? `<div class="detail-art">${gameArtwork(image,true)}</div>` : ''}
      <div class="detail-copy"><p class="hero-kicker">${icon(live.length ? 'gift' : 'archive')}${isFreeBeforePaid(record) ? 'Free before paid' : keep ? 'Game giveaway history' : 'Free trial history'}</p><h1>${name}</h1>
      ${live.length ? live.map(event => activeOffer(event,now,true)).join('') :
        `<div class="availability">${statusCopy}<div class="actions">${state === 'ended' || state === 'announcement-ended' ? `<a class="detail-link" href="#offer-history">View offer history ${icon('archive')}</a>` : ''}<a class="detail-link" href="/">Browse current giveaways ${icon('arrow')}</a></div></div>`}</div></div>
    ${claimGuides(live)}
    ${record.historical || live.some(event => event.category === 'keep') ? '' : currentAlternatives(catalog,now,slug,store)}
    ${summary || facts || trailer ? `<section class="about-game"><h2>About ${name}</h2>${summary ? `<p>${summary}</p>` : ''}${trailer ? `<a class="evidence-link game-trailer" href="${escape(trailer.url)}" aria-label="Watch the official trailer on YouTube (${name})">${icon('link')}Watch the official trailer on YouTube</a>` : ''}${facts}</section>` : ''}
    ${editorial ? `<section class="about-game"><h2>Why play it</h2><p>${editorial}</p></section>` : ''}
    ${playerReviews(events,catalog,now)}
    <section class="offer-section timeline" aria-labelledby="offer-history"><h2 id="offer-history" tabindex="-1">Offer history</h2><p class="history-note">${events.some(event => event.historical) ? 'Includes past giveaways documented by official sources. Earlier offers may be missing.' : 'Only promotions tracked by Games ToKeep are shown. Earlier offers may be missing.'} <a href="/how-we-verify/">How we verify</a></p><ol>${events.map(event => historyEntry(event,now)).join('')}</ol></section>${record.historical ? currentAlternatives(catalog,now,slug,store) : ''}</article></div>`;
  const path = gamePath(record, catalog);
  const canonical = siteURL(path, origin);
  let structured = null;
  if (canonical) {
    const game = { '@type':'VideoGame', name:record.title, gamePlatform:'PC', url:canonical };
    if (synopsis) game.description = synopsis;
    const gameImage = absoluteMedia(artwork, origin);
    if (gameImage) game.image = gameImage;
    const breadcrumb = { '@type':'BreadcrumbList', itemListElement: [
      { '@type':'ListItem', position:1, name:'Giveaways', item:siteURL('/', origin) },
      { '@type':'ListItem', position:2, name:parent.name, item:siteURL(parent.path, origin) },
      { '@type':'ListItem', position:3, name:record.title, item:canonical }
    ] };
    structured = { '@context':'https://schema.org', '@graph':[game, breadcrumb] };
  }
  return shell({body,page:'game',title,description,origin,path,structured,image:artwork,imageAlt:record.title + ' game artwork'});
}

export function renderArchive(catalog, now = new Date(), origin = '', type = null, store = null) {
  const selected = type === 'keep' || type === 'trial' ? type : 'all';
  const storeKey = typeof store === 'string' ? store.trim().toLowerCase() : '';
  const selectedStore = Object.hasOwn(STORE_NAMES,storeKey) ? storeKey : null;
  const offers = (catalog.events || []).filter(event => storeOf(event) && ['keep','trial'].includes(event.category) &&
    (!selectedStore || storeOf(event) === selectedStore));
  const ended = offers.filter(event => displayState(event, now) === 'ended').sort(newestEnd);
  const visible = selected === 'all' ? ended : ended.filter(event => event.category === selected);
  const trials = selected === 'trial' ? offers.filter(event => event.category === 'trial') : [];
  const filters = [['all', 'All offers'], ['keep', 'Free to keep'], ['trial', 'Free trials']].map(([id, label]) => {
    const href = archivePath(id,selectedStore);
    return `<a href="${escape(href)}"${selected === id ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('');
  const storeFilters = [[null,'All stores'],['steam','Steam'],['epic','Epic'],['gog','GOG']].map(([id,label]) =>
    `<a href="${escape(archivePath(selected,id))}"${selectedStore === id ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const storeLabel = selectedStore ? shortStores[selectedStore] + ' ' : '';
  const empty = selected === 'all' ? `No ended ${storeLabel}offers have been recorded yet.` :
    selected === 'keep' ? `No past ${storeLabel}free-to-keep giveaways recorded yet.` : `No past ${storeLabel}free trials recorded yet.`;
  const allStoresLink = selectedStore ? `<a class="detail-link" href="${escape(archivePath(selected))}">View ${selected === 'keep' ? 'past giveaways' : selected === 'trial' ? 'trial history' : 'history'} from all stores ${icon('arrow')}</a>` : '';
  const body = `<div class="wrap archive-wrap"><header class="archive-header"><p class="hero-kicker"><span class="signal"></span>Steam · Epic · GOG</p><h1>Offer <em>archive.</em></h1><p>Look up past giveaways and free trials by game.</p></header>
    <nav class="archive-filters archive-store-filters" aria-label="Filter archive by store">${storeFilters}</nav>
    <nav class="archive-filters" aria-label="Filter by offer type">${filters}</nav>
    ${statusList(trials.filter(event => displayState(event,now) === 'active'),catalog,now,'Current free trials','trial')}
    ${statusList(trials.filter(event => displayState(event,now) === 'upcoming'),catalog,now,'Upcoming free trials','upcoming')}
    ${statusList(trials.filter(event => displayState(event,now) === 'unconfirmed'),catalog,now,'Trials awaiting confirmation','unconfirmed')}
    ${statusList(offers.filter(event => (selected === 'all' || event.category === selected) && displayState(event,now) === 'announcement-ended'),catalog,now,'Unverified past announcements','announcement-ended')}
    <section aria-labelledby="history-title"><div class="archive-toolbar"><h2 id="history-title">Ended offers <span class="archive-count" data-archive-count>${visible.length}</span></h2>
    ${visible.length ? `<label class="search-field">${icon('search')}<input type="search" data-archive-search placeholder="Search ended offers" aria-label="Search ended offers"></label>` : ''}</div>
    <p class="visually-hidden" data-archive-status role="status" aria-atomic="true"></p>
    <div class="history-list" data-archive-list>${visible.map(event => historyRow(event,catalog)).join('') || `<div class="type-empty"><p>${empty}</p>${allStoresLink}</div>`}</div>
    <div hidden data-no-results class="type-empty"><p>No ended offers match your search.</p>${allStoresLink}</div></section></div>`;
  return shell({body,page:'archive',path:'/archive/',origin,title:'PC Game Giveaway & Trial Archive | Games ToKeep',
    description:'Browse past Steam, Epic Games Store and GOG PC game giveaways. Check promotion dates, library platforms and official sources.'});
}

export function renderVerification(origin = '') {
  const body = `<div class="wrap verification-wrap">${breadcrumbTrail([{name:'Giveaways',path:'/'},{name:'How we verify'}])}
    <article class="verification-page"><header class="verification-header"><p class="hero-kicker">Our approach</p><h1>How we verify <em>giveaways</em></h1>
      <p>Games ToKeep tracks limited-time opportunities to add a full PC game to your library for free on Steam, the Epic Games Store, and GOG.</p></header>
    <section><h2>What qualifies</h2><p>For a standard giveaway, a paid game is temporarily free. Claim it during the promotion and its license stays in your library. See <a href="https://partner.steamgames.com/doc/marketing/discounts/freetokeep?language=english">Steam’s free-to-keep documentation</a> and the <a href="https://www.epicgames.com/site/epic-games-store-faq">Epic Games Store FAQ</a>.</p>
      <p>“Free before paid” means a game is free now and its publisher has announced when it will become paid. We check that existing players can keep the full game and link to the publisher’s instructions for qualifying before the switch.</p>
      <p>Our current giveaway list is for complete base games. Permanently free-to-play games, demos, DLC and reward packs are excluded. <a href="/archive/?type=trial">Free trials</a> are labelled separately: their play access ends with the trial.</p></section>
    <section><h2>Where offers come from</h2><ul class="verification-list">
      <li><strong>Steam:</strong> <a href="https://www.gamerpower.com/api-read">GamerPower</a> and Steam’s featured promotions help us discover offers. We check Steam’s game and license information for store giveaways. For a free game becoming paid, we also review the publisher’s announcement, the scheduled change and who keeps access. Publisher-specific trials are checked against the publisher’s announcement and access instructions.</li>
      <li><strong>Epic:</strong> we check the official featured free-games feed for PC base games with a matching giveaway window and a free current price. Offers outside that feed can be added after a separate review of the official US offer, including its price, license and deadline. These reviews need a new check to stay current.</li>
      <li><strong>GOG:</strong> we check homepage giveaway banners against product information. Some offers must be claimed from a banner even when the product page still shows a price.</li></ul>
      <p>These sources do not cover every promotion. An empty list means we have no confirmed matching offers to show.</p></section>
    <section><h2>When we check</h2><p>Automatic store checks are scheduled every 15 minutes. An active claim link requires verification within the last 24 hours. Expired offers lose their claim button; announced offers need a fresh check once they open. If a source cannot be checked, earlier records are retained and uncertain availability is labelled.</p></section>
    <section><h2>Regions and deadlines</h2><p>We verify US storefronts. Prices, eligibility and availability may differ in your region, so review the official offer before claiming.</p>
      <p>Exact deadlines display in your local time, with a UTC label when local conversion is unavailable. When a publisher gives only a date, we keep that date and mark the hour as unannounced.</p></section>
    <section><h2>Game notes and history</h2><p>Descriptions and recommendations are based on store and publisher information; they are not claims of hands-on testing. Game pages link to official sources and retain the promotions we have tracked. We also add past giveaways from official announcements, with their original dates and a separate source-review date. These historical records never establish current claim availability. Earlier giveaways may be missing from the history.</p></section>
    <a class="detail-link" href="/">Browse current giveaways ${icon('arrow')}</a></article></div>`;
  return shell({body,page:'verification',origin,path:'/how-we-verify/',title:'How We Verify Free Game Giveaways | Games ToKeep',
    description:'See how Games ToKeep verifies PC giveaways and free games becoming paid on Steam, Epic and GOG, including eligibility, publisher announcements and US store checks.'});
}

export function renderUnavailable(origin = '', path = '/') {
  const message = 'We couldn’t load this game’s giveaway details. Please try again shortly.';
  const body = `<div class="wrap not-found-wrap"><section class="not-found" aria-labelledby="unavailable-title">
    <p class="hero-kicker">503</p><h1 id="unavailable-title">Temporarily <em>unavailable</em></h1><p class="not-found-message">${message}</p>
    <div class="actions"><a class="claim-button" href="${escape(path)}">Try again ${icon('arrow')}</a><a class="detail-link" href="/">Browse giveaways ${icon('arrow')}</a></div>
    </section></div>`;
  // A temporary storage failure is not a request to remove this URL from search.
  return shell({body,page:'unavailable',origin,path,indexable:false,noindex:false,
    title:'Game Details Temporarily Unavailable | Games ToKeep',description:message});
}

export function renderNotFound(origin = '', kind = 'page') {
  const game = kind === 'game';
  const label = game ? 'Game' : 'Page';
  const message = game ? 'We couldn’t find a tracked game at this address. Browse current giveaways or look up past offers in the archive.'
    : 'This link doesn’t match a page on Games ToKeep. Browse current giveaways or look up past offers in the archive.';
  const body = `<div class="wrap not-found-wrap"><section class="not-found" aria-labelledby="not-found-title">
    <p class="hero-kicker">404</p><h1 id="not-found-title">${label} <em>not found</em></h1><p class="not-found-message">${message}</p>
    <div class="actions"><a class="claim-button" href="/">Browse giveaways ${icon('arrow')}</a><a class="detail-link" href="/archive/">Search the archive ${icon('arrow')}</a></div>
    </section></div>`;
  return shell({body,page:'not-found',origin,path:'/',indexable:false,title:`${label} Not Found | Games ToKeep`,description:message});
}

function guideRows(guides) {
  return `<div class="guide-list">${guides.map(guide => `<a class="guide-row" href="/guides/${escape(guide.slug)}/"><div>
    <span class="guide-label">${guide.store ? escape(shortStores[guide.store]) : 'The basics'}</span><h2>${escape(guide.title)}</h2><p>${escape(guide.description)}</p></div>${icon('arrow')}</a>`).join('')}</div>`;
}

function guideStructured(title, description, path, origin, article = false) {
  const canonical = siteURL(path,origin);
  if (!canonical) return null;
  const items = [{name:'Giveaways',path:'/'},{name:'Guides',path:'/guides/'}];
  if (article) items.push({name:title,path});
  return {'@context':'https://schema.org','@graph':[
    {'@type':article ? 'WebPage' : 'CollectionPage',name:title,description,url:canonical},
    {'@type':'BreadcrumbList',itemListElement:items.map((item,index) => ({'@type':'ListItem',position:index+1,name:item.name,item:siteURL(item.path,origin)}))}
  ]};
}

export function renderGuides(origin = '') {
  const title = 'Free Game Claiming Guides';
  const description = 'Learn how to claim free games on Steam, Epic and GOG, confirm they are in your library, and tell giveaways apart from free trials.';
  const body = `<div class="wrap guides-wrap">${breadcrumbTrail([{name:'Giveaways',path:'/'},{name:'Guides'}])}
    <header class="guide-header"><p class="hero-kicker">${icon('book')}Claim it. Keep it.</p><h1>Free game <em>guides.</em></h1><p>${description}</p></header>
    ${guideRows(GUIDES)}<p class="guide-bottom">Ready to find your next game? <a href="/">Browse current giveaways ${icon('arrow')}</a></p></div>`;
  return shell({body,page:'guides',title:title+' | Games ToKeep',description,origin,path:'/guides/',structured:guideStructured(title,description,'/guides/',origin)});
}

export function renderGuide(slug, origin = '') {
  const guide = GUIDES.find(item => item.slug === slug);
  if (!guide) return null;
  const path = '/guides/' + guide.slug + '/';
  const destination = guide.store ? storePath(guide.store) : '/';
  const body = `<div class="wrap guides-wrap">${breadcrumbTrail([{name:'Giveaways',path:'/'},{name:'Guides',path:'/guides/'},{name:guide.title}])}
    <article class="guide-article"><header class="guide-header"><p class="hero-kicker">${icon('book')}${guide.store ? escape(shortStores[guide.store]) + ' claiming guide' : 'Know your offer'}</p>
      <h1>${escape(guide.title)}</h1><p>${escape(guide.intro)}</p><a class="detail-link" href="${destination}">Browse ${guide.store ? shortStores[guide.store] + ' ' : 'current '}giveaways ${icon('arrow')}</a></header>
      <div class="guide-layout"><nav class="guide-contents" aria-label="On this page"><h2>On this page</h2><ol>${guide.sections.map(section => `<li><a href="#${escape(section.id)}">${escape(section.title)}</a></li>`).join('')}<li><a href="#official-sources">Official sources</a></li></ol></nav>
        <div class="guide-prose">${guide.sections.map(section => `<section aria-labelledby="${escape(section.id)}"><h2 id="${escape(section.id)}" tabindex="-1">${escape(section.title)}</h2>
          ${(section.paragraphs || []).map(text => `<p>${escape(text)}</p>`).join('')}
          ${section.steps?.length ? `<ol class="claim-steps">${section.steps.map(text => `<li>${escape(text)}</li>`).join('')}</ol>` : ''}
          ${section.bullets?.length ? `<ul>${section.bullets.map(text => `<li>${escape(text)}</li>`).join('')}</ul>` : ''}</section>`).join('')}
          <section aria-labelledby="official-sources"><h2 id="official-sources" tabindex="-1">Official sources</h2><ul class="guide-sources">${guide.sources.filter(source => safeLink(source.url)).map(source => `<li><a href="${safeLink(source.url)}">${escape(source.title)} ${icon('arrow')}</a></li>`).join('')}</ul></section>
          <aside class="guide-next"><h2>Find your next giveaway</h2><p>Check the current offer and its deadline before claiming. Past promotions are kept in the archive.</p><div class="actions"><a class="detail-link" href="${destination}">Current giveaways ${icon('arrow')}</a><a class="detail-link" href="${escape(archivePath('keep',guide.store))}">Giveaway history ${icon('archive')}</a></div></aside>
        </div></div></article><section class="related-guides" aria-labelledby="related-guides-title"><h2 id="related-guides-title">More claiming guides</h2>${guideRows(GUIDES.filter(item => item !== guide))}</section></div>`;
  return shell({body,page:'guide',title:guide.title+' | Games ToKeep',description:guide.description,origin,path,
    structured:guideStructured(guide.title,guide.description,path,origin,true)});
}
