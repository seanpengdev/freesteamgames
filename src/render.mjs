import { statusOf } from './events.mjs';
import { recommendationFor } from './recommendations.mjs';

const icons = {
  archive: '<path d="M4 4h16v4H4zM6 8v11h12V8m-8 4h4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M7.5 3v4m9-4v4m-13 3h17"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12"/><path d="M12 8C4.5 9 5 3 8.4 3.6 10.3 3.9 12 8 12 8Zm0 0s1.7-4.1 3.6-4.4C19 3 19.5 9 12 8Z"/>',
  timer: '<circle cx="12" cy="14" r="7.5"/><path d="M12 10v4l2.5 1.5M9 3h6m-3 0v3m5.5 1.5L20 5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.8v5.5l3.3 2"/>',
  check: '<path d="m12 2.8 7.4 2.8v5.5c0 4.9-3.2 8-7.4 10.1-4.2-2.1-7.4-5.2-7.4-10.1V5.6z"/><path d="m8.5 11.7 2.3 2.3 4.7-4.8"/>',
  steam: '<path fill="currentColor" stroke="none" d="M11.98 2a10 10 0 0 0-9.88 8.46l5.31 2.18a2.8 2.8 0 0 1 1.58-.19l2.4-3.48v-.04a4 4 0 1 1 4 4l-.1.01-3.41 2.44a2.94 2.94 0 0 1-5.78 1l-3.47-1.43A10 10 0 1 0 11.98 2Zm-4.9 13.96 1.53.65a1.72 1.72 0 0 0 1.33-3.18l-1.6-.66a2.3 2.3 0 1 1-1.26 3.19Zm8.32-4.43a2.62 2.62 0 1 1 0-5.23 2.62 2.62 0 0 1 0 5.23Zm.02-.71a1.9 1.9 0 1 0 0-3.8 1.9 1.9 0 0 0 0 3.8Z"/>',
  link: '<path d="m10 13.5 4.5-4.5m-6 2-2 2a3.7 3.7 0 1 0 5.2 5.2l2-2m-3.4-8.4 2-2a3.7 3.7 0 1 1 5.2 5.2l-2 2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 4.4 4.4"/>',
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

function safeMedia(value) {
  if (typeof value !== 'string') return '';
  if (/^\/media\/[\w.-]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    const steamArtwork = /^(?:shared|cdn)(?:\.(?:fastly|akamai|cloudflare))?\.steamstatic\.com$/;
    const steamUserArtwork = /^(?:images|shared)(?:\.(?:fastly|akamai|cloudflare))?\.steamusercontent\.com$/;
    if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
        (steamArtwork.test(url.hostname) || steamUserArtwork.test(url.hostname))) return escape(url.href);
  } catch { /* Only local art and trusted Steam CDN assets are displayed. */ }
  return '';
}

const dateFmt = (options) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...options });
const shortDate = dateFmt({ month: 'short', day: 'numeric' });
const fullDate = dateFmt({ month: 'short', day: 'numeric', year: 'numeric' });
const exactTime = dateFmt({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

function asDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? date : null;
}

function localTime(value) {
  const date = asDate(value);
  if (!date) return 'Awaiting confirmation';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `<time datetime="${escape(value)}">${fullDate.format(date)}</time>`;
  return `<time data-local datetime="${date.toISOString()}">${exactTime.format(date)}</time>`;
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
  return `<a class="brand" href="/" aria-label="Dropweek home"><svg viewBox="0 0 36 35" class="brand-icon" fill="none" aria-hidden="true"><g fill="currentColor" transform="skewX(-10)"><path d="M7 4h8v13l5 4-6 5-7-6z"/><path d="M18 4h8v9l3-2V4h6v11L20 28l-5-4 11-10-8 6z"/></g></svg><span>Dropweek</span></a>`;
}

function navigation(page) {
  return `<header class="site-nav"><div class="wrap nav-inner">${brand()}
    <nav aria-label="Primary"><a href="/" ${page === 'tracker' ? 'aria-current="page"' : ''}>${icon('gift')}Giveaways</a><a href="/archive/" ${page === 'archive' ? 'aria-current="page"' : ''}>${icon('archive')}Archive</a></nav>
    <span class="market">${icon('globe')}US Store</span></div></header>`;
}

function shell({ body, page, title, description, origin, path }) {
  const base = String(origin || '').replace(/\/$/, '');
  const canonical = safeLink(base + path);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><meta name="description" content="${escape(description)}"><meta name="theme-color" content="#111318">
${canonical ? `<link rel="canonical" href="${canonical}">` : ''}<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}"><meta property="og:type" content="website">
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="/app.css?v=giveaways"><noscript><style>.search-field{display:none}</style></noscript><script src="/app.js?v=giveaways" defer></script></head>
<body data-page="${page}"><a class="skip" href="#content">Skip to content</a>${navigation(page)}<main id="content">${body}</main>
<footer><div class="wrap footer-inner"><div>${brand()}<span class="fineprint">Independent tracker for Steam games.</span></div><a href="https://www.gamerpower.com/">Giveaway data from GamerPower</a></div></footer></body></html>`;
}

function newestEnd(a, b) {
  return (asDate(b.end || b.endDate)?.getTime() || 0) - (asDate(a.end || a.endDate)?.getTime() || 0);
}

function closingSoon(a, b) {
  const first = asDate(a.end || a.endDate)?.getTime() ?? Infinity;
  const second = asDate(b.end || b.endDate)?.getTime() ?? Infinity;
  return first === second ? a.title.localeCompare(b.title, 'en') : first - second;
}

function checkedAt(value) {
  const label = asDate(value) ? `US store checked <strong>${localTime(value)}</strong>` : 'US store verification pending';
  return `<div class="checked">${icon('check')}<span>${label}</span></div>`;
}

function categoryLabel(category) {
  return category === 'keep' ? 'Free to keep' : 'Limited-time trial';
}

function categoryTag(category) {
  const keep = category === 'keep';
  return `<span class="type-tag ${keep ? 'type-keep' : 'type-trial'}">${icon(keep ? 'gift' : 'timer')}${keep ? 'Keep forever' : 'Free trial'}</span>`;
}

function countDown(end, now) {
  const remaining = Math.max(0, asDate(end) - new Date(now));
  const hours = Math.floor(remaining / 3_600_000);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h left`;
  return hours ? `${hours}h left` : 'Less than 1h left';
}

function gameCard(event, now, featured = false) {
  const keep = event.category === 'keep';
  const source = safeLink(event.sourceUrl);
  const verified = asDate(event.verifiedAt);
  const store = safeLink(event.storeUrl);
  const deadline = event.end || event.endDate;
  const precise = Boolean(event.end && !/^\d{4}-\d{2}-\d{2}$/.test(event.end));
  const image = (featured && safeMedia(event.hero)) || safeMedia(event.image);
  const recommendation = recommendationFor(event);
  const titleTag = featured ? 'h2' : 'h3';
  return `<article class="game-card${featured ? ' featured-offer' : ''}" data-category="${keep ? 'keep' : 'trial'}" data-event-id="${escape(event.id)}"${verified ? ` data-verified-at="${verified.toISOString()}"` : ''}${precise ? ` data-expires="${escape(event.end)}"` : ''}>
    ${image ? `<div class="game-art"><img src="${image}" alt="" ${featured ? 'fetchpriority="high"' : 'loading="lazy"'}></div>` : ''}
    <div class="game-copy"><div class="game-meta">${categoryTag(event.category)}${event.genre ? `<span class="genre">${escape(event.genre)}</span>` : ''}</div>
    <${titleTag}>${escape(event.title)}</${titleTag}>${recommendation ? `<p class="game-summary">${escape(recommendation)}</p>` : ''}
    <div class="game-deadline"><span class="clock-icon">${icon('clock')}</span><span>${deadline ? (keep ? 'Claim by ' : 'Play until ') + localTime(deadline) : (keep ? 'Claim deadline unannounced' : 'Trial end time unannounced')}${!precise && deadline ? ' · Time unannounced' : ''}</span>
    ${precise ? `<span class="countdown" data-countdown="${escape(event.end)}">${countDown(event.end, now)}</span>` : ''}</div>
    <div class="game-actions">${store ? `<a class="steam-action" href="${store}" data-steam="${keep ? 'claim' : 'play'}">${icon('steam')}${keep ? 'Claim on Steam' : 'Play on Steam'}</a>` : ''}
    ${keep && (precise || (verified && /^\d{4}-\d{2}-\d{2}$/.test(deadline))) ? `<a class="subaction" href="/calendar/${encodeURIComponent(event.id)}.ics" download>${icon('calendar')}Add deadline to calendar</a>` : ''}
    ${source ? `<a class="subaction" href="${source}">${icon('link')}Source</a>` : ''}
    ${verified ? `<details class="verify-details"><summary>Verification</summary><p>US Steam store checked ${localTime(event.verifiedAt)}.</p></details>` : ''}</div></div></article>`;
}

function historyRow(event) {
  const media = safeMedia(event.image);
  const source = safeLink(event.sourceUrl || event.storeUrl);
  const end = asDate(event.end || event.endDate);
  const start = asDate(event.start);
  return `<article class="history-row" data-archive-row data-title="${escape(event.title)}"><div class="history-art">${media ? `<img src="${media}" alt="" loading="lazy">` : icon('archive')}</div>
    <div class="history-game"><h3>${escape(event.title)}</h3><span>${categoryLabel(event.category)}</span></div>
    <div class="history-dates">${start ? `<span>${event.startEvidence === 'first-verified' ? 'First verified' : 'Started'} <time datetime="${escape(event.start)}">${fullDate.format(start)}</time></span>` : ''}${end ? `<span>Ended <time datetime="${escape(event.end || event.endDate)}">${fullDate.format(end)}</time></span>` : ''}</div>
    ${source ? `<a class="history-source" href="${source}" aria-label="Source for ${escape(event.title)}">${icon('link')}<span>Source</span></a>` : ''}
    </article>`;
}

export function renderHome(catalog, now = new Date(), origin = '') {
  const keeps = [];
  const trials = [];
  const ended = [];
  const unconfirmed = [];
  for (const event of catalog.events || []) {
    if (event.category !== 'keep' && event.category !== 'trial') continue;
    const status = statusOf(event, now);
    if (status === 'active') (event.category === 'keep' ? keeps : trials).push(event);
    if (status === 'ended') ended.push(event);
    if (status === 'unconfirmed') unconfirmed.push(event);
  }
  keeps.sort(closingSoon);
  trials.sort(closingSoon);
  ended.sort(newestEnd);
  const checked = asDate(catalog.checkedAt);
  const stale = catalog.refreshFailed || catalog.sourceStatus === 'error' || !checked || new Date(now) - checked > 86_400_000;
  const uncertain = stale || unconfirmed.some(event => event.category === 'keep');
  const latest = ended.slice(0, 3);
  const nextSection = trials.length ? '#trials' : '#recently-ended';
  const jumpLabel = trials.length ? `See ${trials.length} free trial${trials.length === 1 ? '' : 's'}` : 'See recently ended offers';

  const mast = `<header class="giveaway-mast"><div class="wrap">
    <p class="hero-kicker mast-meta"><span class="signal" aria-hidden="true"></span>${weekLabel(now)}</p>
    <h1><span>Free Steam game</span> <em>giveaways.</em></h1>
    <p class="mast-intro">Normally paid games you can claim on Steam and keep after the offer ends.</p>
  </div></header>`;

  const first = keeps.length ? gameCard(keeps[0], now, true) : `<div class="giveaway-status">
    <span class="status-icon">${icon('gift')}</span><div class="status-copy"><h2>${uncertain
      ? 'Free-to-keep availability is awaiting a fresh check.' : 'No free-to-keep Steam games right now.'}</h2>
    ${checkedAt(catalog.checkedAt)}</div>
    ${(trials.length || latest.length) ? `<a class="jump-link" href="${nextSection}">${jumpLabel}</a>` : ''}
  </div>`;
  const notice = stale && (keeps.length || trials.length)
    ? '<p class="data-notice" role="status">Activity data is awaiting a fresh check. Offers reflect the last successful verification.</p>' : '';
  const pending = unconfirmed.length ? `<p class="data-notice">${unconfirmed.map(event => escape(event.title)).join(', ')} · Awaiting store confirmation.</p>` : '';

  const body = `<section id="giveaways" aria-label="Free-to-keep Steam giveaways">${mast}
    <div class="wrap giveaway-content">
      ${keeps.length ? `<div class="section-heading giveaway-heading"><div class="eyebrow">${icon('gift')}Featured giveaway</div>${checkedAt(catalog.checkedAt)}</div>` : ''}
      ${first}
      ${keeps.length > 1 ? `<section class="more-keeps"><h2>More games to keep</h2><div class="offer-list">${keeps.slice(1).map(event => gameCard(event, now)).join('')}</div></section>` : ''}
      ${notice}${pending}
    </div></section>
    <div class="wrap content-wrap">
      ${trials.length ? `<section id="trials" class="trial-section" aria-labelledby="trials-title"><div class="section-heading"><div>
        <h2 id="trials-title">Limited-time free trials</h2><p class="section-intro">Play for free during the event. Each game has its own end date.</p>
        </div></div><div class="offer-list trial-list">${trials.map(event => gameCard(event, now)).join('')}</div></section>` : ''}
      <section id="recently-ended" class="recent-section" aria-labelledby="recent-title"><div class="section-heading">
        <h2 id="recent-title">Recently ended</h2><a class="archive-link" href="/archive/">View archive</a></div>
        ${latest.length ? `<div class="history-list">${latest.map(historyRow).join('')}</div>` : '<p class="type-empty">No ended offers have been verified yet.</p>'}
      </section>
      <details class="offer-rules"><summary>What counts as a giveaway?</summary><p>Claim a normally paid game during its giveaway and it stays in your Steam library. Free trials let you play until the stated date. Games that are always free to play have no claim deadline.</p></details>
    </div>`;
  return shell({ body, page: 'tracker', path: '/', origin,
    title: 'Free Steam Game Giveaways – Limited-Time Offers | Dropweek',
    description: 'Find a free Steam game to keep before the giveaway ends. See verified US Steam claim deadlines, limited-time free trials, and recently ended offers.' });
}

export function renderArchive(catalog, now = new Date(), origin = '') {
  const ended = (catalog.events || []).filter(event => statusOf(event, now) === 'ended').sort(newestEnd);
  const body = `<div class="wrap archive-wrap"><div class="archive-header"><div class="hero-kicker"><span class="signal"></span>Offer history</div><h1>Offer <em>archive.</em></h1><p>Past free-to-keep games and free trials on the US Steam store.</p></div>
  <section aria-labelledby="history-title"><div class="archive-toolbar"><h2 id="history-title">Ended offers <span class="archive-count">${ended.length}</span></h2>${ended.length ? `<label class="search-field">${icon('search')}<input type="search" data-archive-search placeholder="Search games" aria-label="Search archived games"></label>` : ''}</div>
  <div class="history-list" data-archive-list>${ended.map(historyRow).join('') || '<p class="type-empty">No ended offers have been verified yet.</p>'}</div><p hidden data-no-results class="type-empty" role="status">No archived games match your search.</p></section></div>`;
  return shell({ body, page: 'archive', path: '/archive/', origin, title: 'Steam Giveaway & Free Weekend Archive | Dropweek', description: 'Explore verified Steam games that were free to keep or play, with past promotion dates and official sources.', });
}
