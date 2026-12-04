import { claimUrl, gameSlug, storeOf } from './games.mjs';

export const SIGNAL_MAX_BYTES = 512;
const actions = new Set(['tracker_view', 'archive_view', 'game_view', 'claim', 'play']);
const clicks = new Set(['claim', 'play']);
const missingBreakdowns = error => /no such table: (?:main\.)?activity_breakdowns\b/i.test(error.message || '');

export function trackingDisabled(request) {
  return request.headers.get('DNT') === '1' || request.headers.get('Sec-GPC') === '1';
}

export async function readSignalBody(request) {
  if (Number(request.headers.get('Content-Length')) > SIGNAL_MAX_BYTES) return {status:413};
  if (!request.body) return {status:400};
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > SIGNAL_MAX_BYTES) {
        await reader.cancel();
        return {status:413};
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; }
    return {text:new TextDecoder('utf-8', {fatal:true}).decode(bytes)};
  } catch { return {status:400}; }
  finally { reader.releaseLock(); }
}

export function parseSignal(text) {
  // Cached clients from previous releases still send these bounded plain-text actions.
  if (actions.has(text)) return {action:text, legacy:true};
  let input;
  try { input = JSON.parse(text); } catch { return null; }
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !['action','path','offerId'].includes(key)) || !actions.has(input.action) ||
      typeof input.path !== 'string' || input.path.length > 190) return null;
  if (clicks.has(input.action)) {
    if (typeof input.offerId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(input.offerId)) return null;
  } else if (input.offerId !== undefined) return null;
  return {action:input.action, path:input.path, ...(input.offerId ? {offerId:input.offerId} : {})};
}

export function resolveSignal(input, catalog) {
  if (input.legacy) return {action:input.action};
  const events = (catalog.events || []).filter(event => storeOf(event) && ['keep','trial'].includes(event.category));
  const scopedStore = /^\/(steam|epic|gog)\/$/.exec(input.path)?.[1];
  const slug = /^\/game\/([a-z0-9-]{1,180})\/$/.exec(input.path)?.[1];
  const gameEvents = slug ? events.filter(event => gameSlug(event,catalog) === slug) : [];
  let view;
  if (input.path === '/' || scopedStore) view = 'tracker_view';
  else if (input.path === '/archive/') view = 'archive_view';
  else if (gameEvents.length) view = 'game_view';
  else return null;
  if (!clicks.has(input.action)) {
    if (input.action !== view) return null;
    const stores = new Set(gameEvents.map(storeOf));
    return {action:input.action, path:input.path,
      store:scopedStore || (stores.size === 1 ? [...stores][0] : ''), gameSlug:slug || ''};
  }
  const offer = events.find(event => event.id === input.offerId);
  if (!offer || offer.historical || !claimUrl(offer) || (input.action === 'claim' ? offer.category !== 'keep' : offer.category !== 'trial') ||
      (scopedStore && storeOf(offer) !== scopedStore) || view === 'archive_view' ||
      (view === 'tracker_view' && input.action !== 'claim')) return null;
  // Related cards on a game page can lead to a different game's official store.
  return {action:input.action, path:input.path, store:storeOf(offer), gameSlug:gameSlug(offer,catalog)};
}

export async function recordTotal(db, action, day = new Date().toISOString().slice(0,10)) {
  await db.prepare(`INSERT INTO activity_totals(day,action,total) VALUES(?,?,1)
    ON CONFLICT(day,action) DO UPDATE SET total=total+1`).bind(day, action).run();
}

export async function recordSignal(db, signal, now = new Date()) {
  const day = new Date(now).toISOString().slice(0,10);
  await recordTotal(db, signal.action, day);
  if (!signal.path) return;
  // Keep the historical totals working while a deployment's new migration is pending.
  try {
    await db.prepare(`INSERT INTO activity_breakdowns(day,action,path,store,game_slug,total) VALUES(?,?,?,?,?,1)
      ON CONFLICT(day,action,path,store,game_slug) DO UPDATE SET total=total+1`)
      .bind(day, signal.action, signal.path, signal.store, signal.gameSlug).run();
  } catch (error) { if (!missingBreakdowns(error)) throw error; }
}

export async function readAnalytics(db, now = new Date()) {
  const end = new Date(now);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - 29);
  const range = {from:start.toISOString().slice(0,10), to:end.toISOString().slice(0,10), limit:100};
  try {
    const result = await db.prepare(`SELECT action, path, store, game_slug AS gameSlug, SUM(total) AS total
      FROM activity_breakdowns WHERE day>=? AND day<=? GROUP BY action,path,store,game_slug
      ORDER BY total DESC, action, path, store, game_slug LIMIT 101`).bind(range.from,range.to).all();
    return {available:true, ...range, truncated:result.results.length > range.limit, breakdowns:result.results.slice(0,range.limit)};
  } catch (error) {
    return {available:false, ...range, reason:missingBreakdowns(error) ? 'migration_required' : 'storage_unavailable', breakdowns:[]};
  }
}
