import assets from 'dropweek:assets';
import { renderArchive, renderGame, renderHome, renderVerification, renderNotFound, renderUnavailable, renderGuides, renderGuide } from './render.mjs';
import { GUIDES } from './guides.mjs';
import { withHistoricalOffers } from './history.mjs';
import { calendarFor, recentlyVerified, statusOf, verificationExpiresAt, unannouncedTimezoneDeadline } from './events.mjs';
import { giveawayFeed } from './feed.mjs';
import { approveSteamOffer } from './refresh-core.mjs';
import { refreshAllStores } from './catalog.mjs';
import { refreshEpicDiscovery } from './discovery.mjs';
import { refreshFetcher } from './request-budget.mjs';
import { claimUrl, gamePath, STORE_NAMES, storeOf } from './games.mjs';
import { fallbackState, getScheduledState, getState, saveState } from './state.mjs';
import { publicCatalog, refreshHealth } from './health.mjs';
import { manualReviewReport } from './manual-reviews.mjs';
import { steamReviewSourceForGame } from './review-sources.mjs';
import { playerReviewFor } from './player-reviews.mjs';
import { upcomingReveals } from './announcements.mjs';
import { parseSignal, readSignalBody, resolveSignal, recordSignal, recordTotal, readAnalytics, trackingDisabled } from './analytics.mjs';

const noCache = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function json(value, status = 200) {
  return Response.json(value, { status, headers: noCache });
}

function missingPage(request, origin, kind = 'page') {
  return new Response(request.method === 'HEAD' ? null : renderNotFound(origin, kind), { status:404, headers:{
    ...noCache, 'Content-Type':'text/html; charset=utf-8', 'X-Robots-Tag':'noindex',
    'Referrer-Policy':'strict-origin-when-cross-origin'
  } });
}

function isPagePath(path) {
  // Keep missing APIs and assets machine-readable instead of returning a branded HTML document.
  return !/^\/(?:api|ops|signals|calendar|fonts|media)(?:\/|$)/.test(path) &&
    !path.split('/').some(segment => segment.includes('.'));
}

function nextChange(catalog, now, visibleStores, reviewSource) {
  const nextWeek = new Date(now);
  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7 - (nextWeek.getUTCDay() + 6) % 7);
  nextWeek.setUTCHours(0,0,0,0);
  // A new giveaway may arrive during an open visit even when no known event is ending.
  let next = Math.min(+nextWeek, now.getTime() + 300_000);
  for (const event of catalog.events) {
    const uncertainDeadline = unannouncedTimezoneDeadline(event);
    for (const edge of Object.values(uncertainDeadline || {})) {
      if (edge > now && edge < next) next = edge;
    }
    for (const date of [event.start, event.end || event.endDate]) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        // Start days and both edges of publisher-only end dates follow Pacific time.
        for (const hour of [7, 8, 31, 32]) {
          const edge = Date.parse(date + 'T00:00:00Z') + hour * 3_600_000;
          if (edge > now && edge < next && statusOf(event, new Date(edge-1)) !== statusOf(event, new Date(edge))) next = edge;
        }
        continue;
      }
      const time = Date.parse(date);
      if (time > now && time < next) next = time;
    }
    const verificationExpires = Date.parse(verificationExpiresAt(event, now));
    if (verificationExpires > now && verificationExpires < next) next = verificationExpires;
  }
  // Only home/store pages display source freshness. Match their legacy Steam
  // fallback, and schedule a warning only when currently valid evidence expires.
  for (const store of visibleStores) {
    const record = catalog.stores?.[store] ?? (store === 'steam' ? {
      checkedAt: catalog.checkedAt, ok: !catalog.refreshFailed && catalog.sourceStatus !== 'error'
    } : null);
    if (!record || record.ok === false) continue;
    const expires = Date.parse(verificationExpiresAt({ verifiedAt: record.checkedAt }, now));
    if (expires > now && expires < next) next = expires;
  }
  const review = reviewSource && playerReviewFor(catalog,reviewSource.appid,now);
  if (review) next = Math.min(next,Date.parse(review.expiresAt));
  for (const reveal of upcomingReveals(catalog,now,visibleStores)) next = Math.min(next,Date.parse(reveal.expiresAt));
  return new Date(next).toISOString();
}

async function verifyState(state, now, options) {
  const fetcher = refreshFetcher();
  const result = await refreshAllStores({catalog:state.catalog, candidates:state.candidates, now, ...options, fetcher});
  const catalog = await refreshEpicDiscovery({catalog:result.catalog, now, fetcher});
  return {...result, catalog, attemptedAt:now.toISOString()};
}

async function scheduled(controller, env) {
  const state = await getScheduledState(env.DB);
  const now = new Date();
  const attemptedAt = Date.parse(state.attemptedAt);
  if (attemptedAt <= now.getTime() && attemptedAt >= controller.scheduledTime) return;
  const result = await verifyState(state, now, {publishVerified:true, rotateTracked:true});
  if (!await saveState(env.DB, state.revision, result)) {
    console.warn(JSON.stringify({event:'catalog_refresh', attemptedAt:now.toISOString(), ok:false,
      saved:false, reason:'revision_conflict', revision:state.revision}));
    throw new Error('Scheduled catalogue refresh was not saved: catalogue changed during verification');
  }
  const health = refreshHealth(result, now);
  console.info(JSON.stringify({event:'catalog_refresh', attemptedAt:now.toISOString(), ok:result.ok, saved:true,
    stores:Object.fromEntries(Object.entries(health.stores).map(([store, detail]) => [store, {
      status:detail.status, consecutiveFailures:detail.consecutiveFailures
    }])), discovery:Object.fromEntries(Object.entries(result.catalog.discovery || {}).map(([store, detail]) => [store, {
      ok:detail.ok, attemptedAt:detail.attemptedAt, checkedAt:detail.checkedAt,
      pending:detail.candidates?.length || 0, truncated:!!detail.truncated
    }]))}));
  if (!result.ok) throw new Error('Store catalogue refresh failed: '+
    Object.entries(result.catalog.stores).filter(([, record]) => !record.ok).map(([store]) => store).join(', '));
}

async function maintenance(request, env, url) {
  const given = request.headers.get('X-Dropweek-Key');
  if (!env.DROPWEEK_WRITE_KEY || !given || given !== env.DROPWEEK_WRITE_KEY) return json({error:'Unauthorized'}, 401);
  const read = request.method === 'GET' && ['/ops/status', '/ops/health'].includes(url.pathname);
  const write = request.method === 'POST' && ['/ops/refresh', '/ops/approve'].includes(url.pathname);
  if (!read && !write) return json({error:'Unknown operation'},404);
  let state;
  try { state = await getState(env.DB); }
  catch { return json({ok:false, status:'unavailable', error:'Catalogue state unavailable'},503); }
  if (request.method === 'GET' && url.pathname === '/ops/health') {
    const health = refreshHealth(state);
    return json(health, health.ok ? 200 : 503);
  }
  if (request.method === 'GET' && url.pathname === '/ops/status') {
    try {
      const counts = await env.DB.prepare('SELECT day, action, total FROM activity_totals ORDER BY day DESC LIMIT 180').all();
      return json({revision:state.revision, ok:state.ok, checkedAt:state.catalog.checkedAt,
        attemptedAt:state.attemptedAt, candidates:state.candidates, totals:counts.results,
        health:refreshHealth(state), discovery:state.catalog.discovery || {},
        manualReviews:manualReviewReport(state.catalog), analytics:await readAnalytics(env.DB)});
    } catch { return json({ok:false, status:'unavailable', error:'Status data unavailable'},503); }
  }
  const raw = await request.text();
  if (raw.length > 2048) return json({error:'Request too large'},413);
  let input;
  try { input = raw ? JSON.parse(raw) : {}; } catch { return json({error:'Invalid JSON'},400); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return json({error:'Object required'},400);
  const now = new Date();
  let result;
  if (url.pathname === '/ops/refresh') {
    const ids = input.discoverAppIds ?? [];
    if (!Array.isArray(ids) || ids.length > 8 || ids.some(id => !Number.isSafeInteger(id) || id < 1 || id > 4294967295)) return json({error:'Invalid app IDs'},400);
    result = await verifyState(state, now, {discoverAppIds:ids});
  } else {
    try {
      const updated = await approveSteamOffer({catalog:state.catalog, appid:input.appid, category:input.category,
        recommendation:input.recommendation, now});
      result = {...state, catalog:updated.catalog, candidates:state.candidates.filter(c => c.appid !== updated.event.appid),
        attemptedAt:state.attemptedAt || now.toISOString(), approved:updated.event.id};
    } catch (error) { return json({error:error.message},422); }
  }
  if (!await saveState(env.DB, state.revision, result)) return json({error:'Catalogue changed; retry with the latest state'},409);
  return json({ok:result.ok, checkedAt:result.catalog.checkedAt, candidates:result.candidates.length,
    revision:state.revision+1, errors:result.errors, approved:result.approved}, result.ok || result.approved ? 200 : 502);
}

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith('/ops/')) return maintenance(request, env, url);
  if (path === '/signals') {
    if (request.method !== 'POST') return new Response(null,{status:405});
    if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') return new Response(null,{status:403});
    if (trackingDisabled(request)) return new Response(null,{status:204,headers:noCache});
    const raw = await readSignalBody(request);
    if (raw.status) return new Response(null,{status:raw.status});
    const input = parseSignal(raw.text);
    if (!input) return new Response(null,{status:400});
    if (env.DB) {
      let catalog;
      if (!input.legacy) {
        try { catalog = withHistoricalOffers((await getState(env.DB)).catalog); }
        catch { return new Response(null,{status:503,headers:noCache}); }
      }
      const signal = resolveSignal(input,catalog || {});
      if (!signal) return new Response(null,{status:400});
      ctx.waitUntil(recordSignal(env.DB,signal).catch(() => {}));
    }
    return new Response(null,{status:204,headers:noCache});
  }
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  const body = value => request.method === 'HEAD' ? null : value;
  if (Object.hasOwn(assets, path)) {
    const asset = assets[path];
    const data = request.method === 'HEAD' ? null : Uint8Array.from(atob(asset.bytes), c => c.charCodeAt(0));
    return new Response(data, {headers:{'Content-Type':asset.type, 'Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'}});
  }
  if (/^\/(?:archive|steam|epic|gog|how-we-verify|guides(?:\/[a-z0-9-]{1,180})?|game\/[a-z0-9-]{1,180})$/.test(path)) return Response.redirect(url.origin+path+'/'+url.search,308);
  if (path === '/robots.txt') return new Response(body('User-agent: *\nDisallow: /ops/\nDisallow: /signals\nSitemap: '+url.origin+'/sitemap.xml\n'),{headers:{'Content-Type':'text/plain'}});
  if (path === '/how-we-verify/') return new Response(body(renderVerification(url.origin)),{headers:{...noCache,
    'Content-Type':'text/html; charset=utf-8', 'Referrer-Policy':'strict-origin-when-cross-origin'}});
  if (path === '/guides/' || path.startsWith('/guides/')) {
    const slug = /^\/guides\/([a-z0-9-]+)\/$/.exec(path)?.[1];
    const markup = path === '/guides/' ? renderGuides(url.origin) : slug ? renderGuide(slug,url.origin) : null;
    return markup ? new Response(body(markup),{headers:{...noCache,'Content-Type':'text/html; charset=utf-8',
      'Referrer-Policy':'strict-origin-when-cross-origin'}}) : missingPage(request,url.origin);
  }
  const calendar = /^\/calendar\/([a-z0-9-]{1,120})\.ics$/.exec(path);
  const detail = /^\/game\/([a-z0-9-]{1,180})\/$/.exec(path);
  const store = /^\/(steam|epic|gog)\/$/.exec(path)?.[1];
  if (!detail && !store && !calendar && !['/', '/archive/', '/api/catalog', '/giveaways.xml', '/sitemap.xml'].includes(path)) {
    return isPagePath(path) ? missingPage(request, url.origin) : new Response(body('Page not found'),{status:404,headers:noCache});
  }
  const feedStore = path === '/giveaways.xml' ? url.searchParams.get('store')?.trim().toLowerCase() ?? null : null;
  if (feedStore !== null && !Object.hasOwn(STORE_NAMES, feedStore)) return new Response(body('Unknown store'), {status:404, headers:noCache});
  let state, unavailable = false;
  try { state = await getState(env.DB); } catch { state = fallbackState(); unavailable = true; }
  const retry = unavailable ? {'Retry-After':'60'} : {};
  // A failed read cannot establish a complete feed, sitemap or missing event.
  // Keep machine clients from replacing their last good data with the seed.
  if (unavailable && (calendar || ['/api/catalog', '/giveaways.xml', '/sitemap.xml'].includes(path))) {
    const api = path === '/api/catalog';
    const message = 'Catalogue temporarily unavailable';
    return new Response(body(api ? JSON.stringify({error:message}) : message), {status:503,
      headers:{...noCache,...retry,'Content-Type':api ? 'application/json' : 'text/plain; charset=utf-8'}});
  }
  const catalog = {...withHistoricalOffers(state.catalog), refreshFailed:!state.ok};
  const now = new Date();
  if (path === '/sitemap.xml') {
    const paths = new Set(['/', '/archive/', '/how-we-verify/', '/guides/', ...GUIDES.map(guide => '/guides/' + guide.slug + '/'), ...Object.keys(STORE_NAMES).map(store => '/' + store + '/')]);
    for (const event of catalog.events) if (storeOf(event) && ['keep','trial'].includes(event.category)) paths.add(gamePath(event, catalog));
    const base = url.origin.replaceAll('&', '&amp;');
    const xml = '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      [...paths].map(path => '<url><loc>'+base+path+'</loc></url>').join('') + '</urlset>';
    return new Response(body(xml), {headers:{...noCache, 'Content-Type':'application/xml; charset=utf-8'}});
  }
  if (calendar) {
    const event = catalog.events.find(item => item.id === calendar[1] && item.category === 'keep');
    if (!event) return new Response(body('Calendar event not found'),{status:404,headers:noCache});
    if (statusOf(event,now) !== 'active') return new Response(body('This claim deadline is no longer active'),{status:410,headers:noCache});
    if (!recentlyVerified(event, now) || !claimUrl(event)) return new Response(body('Deadline awaiting verification'),{status:404,headers:noCache});
    const ics = calendarFor(event);
    if (!ics) return new Response(body('Deadline unconfirmed'),{status:404,headers:noCache});
    if (request.method === 'GET' && env.DB && !trackingDisabled(request)) ctx.waitUntil(recordTotal(env.DB,'calendar').catch(()=>{}));
    return new Response(body(ics),{headers:{...noCache,'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="'+event.id+'.ics"'}});
  }
  if (path === '/api/catalog') return new Response(body(JSON.stringify(publicCatalog(catalog))),{headers:{...noCache,'Content-Type':'application/json'}});
  if (path === '/giveaways.xml') {
    return new Response(body(giveawayFeed(catalog, now, url.origin, feedStore)), {
      headers: {...noCache, 'Content-Type':'application/rss+xml; charset=utf-8'}
    });
  }
  let page;
  if (detail) page = renderGame(catalog, now, url.origin, detail[1]);
  else if (path === '/archive/') page = renderArchive(catalog, now, url.origin, url.searchParams.get('type'), url.searchParams.get('store'));
  else page = renderHome(catalog, now, url.origin, store);
  if (!page) return unavailable ? new Response(body(renderUnavailable(url.origin,path)), {status:503, headers:{
    ...noCache,...retry,'Content-Type':'text/html; charset=utf-8','Referrer-Policy':'strict-origin-when-cross-origin'
  }}) : missingPage(request, url.origin, 'game');
  if (unavailable) page = page.replace('<main id="content">', '<main id="content"><div class="wrap">' +
    '<p class="data-notice" role="status">Showing a saved copy. Recent offers or changes may be missing.</p></div>');
  const visibleStores = detail || path === '/archive/' ? [] : store ? [store] : Object.keys(STORE_NAMES);
  const reviewSource = detail ? steamReviewSourceForGame(catalog.events.filter(event => storeOf(event) &&
    ['keep','trial'].includes(event.category) && gamePath(event,catalog) === path),now) : null;
  const markup = page.replace('</head>', '<meta name="server-time" content="'+now.toISOString()+'">'+
    '<meta name="next-change" content="'+nextChange(catalog,now,visibleStores,reviewSource)+'"></head>');
  return new Response(body(markup), {status:unavailable ? 503 : 200, headers:{...noCache,...retry,'Content-Type':'text/html; charset=utf-8',
    'Referrer-Policy':'strict-origin-when-cross-origin'}});
}

export default { fetch: handle, scheduled };
