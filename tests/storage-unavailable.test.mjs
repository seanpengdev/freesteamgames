import { HISTORICAL_OFFERS } from '../src/history.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import seed from '../data/catalog.json' with { type: 'json' };
import { gamePath } from '../src/games.mjs';

const compiled = await build({ entryPoints: ['src/worker.mjs'], bundle: true, write: false, format: 'esm', platform: 'browser',
  loader: { '.sql': 'text' }, plugins: [{ name: 'storage-test-assets', setup(builder) {
    builder.onResolve({ filter: /^dropweek:assets$/ }, () => ({ path: 'assets', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents:
      'export default {"/app.css":{"type":"text/css","bytes":"Ym9keXt9"}}' }));
  } }] });
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const origin = 'https://dropweek.example';
const now = '2026-12-06T12:00:00.000Z';
const detailPath = '/game/database-only-game/';
const seedPath = gamePath(seed.events[0], seed);
const privateMessage = 'private-storage-detail-123';
const savedCopyNotice = 'Showing a saved copy. Recent offers or changes may be missing.';
const event = { id: 'database-only-offer', store: 'steam', productId: '123', appid: 123,
  gameSlug: 'database-only-game', title: 'Database Only Game', category: 'keep',
  start: '2026-12-06T11:00:00.000Z', end: '2026-12-07T12:00:00.000Z', verifiedAt: now,
  storeUrl: 'https://store.steampowered.com/app/123/', sourceUrl: 'https://store.steampowered.com/app/123/' };
const snapshot = () => ({ events: [{ ...event }], checkedAt: now,
  stores: Object.fromEntries(['steam', 'epic', 'gog'].map(store => [store, { ok: true, checkedAt: now }])) });

function setup({ catalog = snapshot(), refreshOK = true } = {}) {
  let mode = 'normal', reads = 0;
  const DB = { prepare() {
    reads++;
    return { async first() {
      if (mode === 'throw') throw new Error(privateMessage);
      if (mode === 'no-row') return null;
      return { revision: 1, candidates: '[]', refresh_ok: refreshOK ? 1 : 0, last_attempt: now,
        snapshot: mode === 'invalid-json' ? '{' + privateMessage : JSON.stringify(catalog) };
    } };
  } };
  return {
    get reads() { return reads; },
    set mode(value) { mode = value; },
    call(path, method = 'GET') {
      return worker.fetch(new Request(origin + path, { method, headers: { DNT: '1' } }), { DB },
        { waitUntil() { assert.fail('Read-only routes must not schedule a write'); } });
    }
  };
}
function unavailable(response, label = '') {
  assert.equal(response.status, 503, label);
  assert.equal(response.headers.get('Cache-Control'), 'no-store', label);
  assert.equal(response.headers.get('Retry-After'), '60', label);
}
function genericPage(html, path) {
  assert.match(html, /<!doctype html>/i);
  assert.doesNotMatch(html, /name="robots" content="noindex"|rel="canonical"|application\/ld\+json|data-offer-action|Game <em>not found/i);
  assert.equal(html.includes(privateMessage), false);
  assert.equal(html.includes(event.title), false, 'an unread catalogue cannot establish this game identity');
  const destinations = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(match => new URL(match[1], origin + path).pathname);
  assert.ok(destinations.includes(path), 'the temporary page has a retry link to the requested page');
}

test('a database-only game returns 200, a retryable 503 during storage failure, then its original 200 page after recovery', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
  const site = setup();
  const original = await site.call(detailPath);
  assert.equal(original.status, 200);
  const originalHTML = await original.text();
  assert.match(originalHTML, /<h1>Database Only Game<\/h1>/);
  assert.equal(originalHTML.includes(savedCopyNotice), false);
  site.mode = 'throw';
  for (const path of [detailPath, '/game/not-in-the-catalogue/']) {
    const response = await site.call(path);
    unavailable(response, path);
    assert.match(response.headers.get('Content-Type'), /^text\/html/);
    assert.equal(response.headers.get('X-Robots-Tag'), null);
    genericPage(await response.text(), path);
    const head = await site.call(path, 'HEAD');
    unavailable(head, path + ' HEAD');
    assert.equal(head.headers.get('Content-Type'), response.headers.get('Content-Type'));
    assert.equal(head.headers.get('X-Robots-Tag'), null);
    assert.equal(await head.text(), '');
  }
  site.mode = 'normal';
  const restored = await site.call(detailPath);
  assert.equal(restored.status, 200);
  assert.equal(restored.headers.get('Retry-After'), null);
  const html = await restored.text();
  assert.match(html, /<h1>Database Only Game<\/h1>/);
  assert.equal(html.includes(savedCopyNotice), false);
  assert.ok(html.includes('rel="canonical" href="' + origin + detailPath + '"'));
  const missing = await site.call('/game/not-in-the-catalogue/');
  assert.equal(missing.status, 404, 'a readable catalogue can still establish a real missing game');
  assert.equal(missing.headers.get('X-Robots-Tag'), 'noindex');
});

test('storage and JSON decoding failures retain usable seed HTML with 503 on catalogue pages', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
  const site = setup();
  for (const mode of ['throw', 'invalid-json']) {
    site.mode = mode;
    for (const path of ['/', '/steam/', '/epic/', '/gog/', '/archive/?type=trial', seedPath]) {
      const response = await site.call(path);
      unavailable(response, mode + ' ' + path);
      assert.match(response.headers.get('Content-Type'), /^text\/html/);
      const html = await response.text();
      assert.match(html, /<!doctype html>/i);
      assert.equal(html.includes(privateMessage), false);
      assert.equal(html.split(savedCopyNotice).length - 1, 1, mode + ' ' + path + ': one saved-copy warning');
      if (path === '/') assert.match(html, /Awaiting a fresh check from Steam, Epic Games Store, GOG/);
      if (path === seedPath) assert.match(html, /Offer history/);
      const head = await site.call(path, 'HEAD');
      unavailable(head, mode + ' HEAD ' + path);
      assert.equal(head.headers.get('Content-Type'), response.headers.get('Content-Type'));
      assert.equal(await head.text(), '');
    }
    const missing = await site.call(detailPath);
    unavailable(missing, mode + ' database-only page');
    genericPage(await missing.text(), detailPath);
  }
});

test('sitemap, feed, calendar and public API failures do not advertise a successful fallback snapshot', async () => {
  const site = setup();
  for (const mode of ['throw', 'invalid-json']) {
    site.mode = mode;
    for (const path of ['/api/catalog', '/sitemap.xml', '/giveaways.xml', '/giveaways.xml?store=epic', '/calendar/database-only-offer.ics']) {
      const response = await site.call(path);
      unavailable(response, mode + ' ' + path);
      const body = await response.text();
      assert.ok(body.length > 0);
      assert.equal(body.includes(privateMessage), false);
      if (path === '/api/catalog') {
        assert.match(response.headers.get('Content-Type'), /^application\/json/);
        const error = JSON.parse(body);
        assert.equal(typeof error.error, 'string');
        assert.ok(error.error.length > 0);
        assert.equal(Object.hasOwn(error, 'events'), false);
        assert.equal(Object.hasOwn(error, 'stores'), false);
      } else {
        assert.match(response.headers.get('Content-Type'), /^text\/plain/);
        assert.doesNotMatch(body, /<urlset|<rss|<item>|BEGIN:VCALENDAR|<!doctype|\/game\//i);
      }
      const head = await site.call(path, 'HEAD');
      unavailable(head, mode + ' HEAD ' + path);
      assert.equal(head.headers.get('Content-Type'), response.headers.get('Content-Type'));
      assert.equal(await head.text(), '');
    }
  }
});

test('a readable catalogue with a failed source refresh remains a normal 200 response', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
  const catalog = snapshot();
  for (const store of Object.values(catalog.stores)) store.ok = false;
  const site = setup({ catalog, refreshOK: false });
  for (const path of ['/', detailPath, '/archive/', '/sitemap.xml', '/giveaways.xml', '/api/catalog']) {
    const response = await site.call(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('Cache-Control'), 'no-store', path);
    assert.equal(response.headers.get('Retry-After'), null, path);
    const body = await response.text();
    assert.equal(body.includes(savedCopyNotice), false, path + ': a source failure is not a storage fallback');
    if (path === detailPath) assert.match(body, /<h1>Database Only Game<\/h1>/);
    if (path === '/api/catalog') assert.equal(JSON.parse(body).events[0].id, event.id);
  }
});

test('a readable empty live catalogue can serve bundled history without being a database failure', async () => {
  const empty = setup({ catalog: { events: [], stores: {}, checkedAt: now } });
  for (const path of ['/', '/sitemap.xml', '/api/catalog']) {
    const response = await empty.call(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Retry-After'), null);
    const body = await response.text();
    assert.equal(body.includes(savedCopyNotice), false);
    if (path === '/api/catalog') assert.deepEqual(JSON.parse(body).events, HISTORICAL_OFFERS);
    if (path === '/sitemap.xml') assert.ok(HISTORICAL_OFFERS.every(event => body.includes('/game/'+event.gameSlug+'/')));
  }
  assert.equal((await empty.call(detailPath)).status, 404);
  const uninitialized = setup();
  uninitialized.mode = 'no-row';
  for (const path of ['/', seedPath, '/api/catalog']) {
    const response = await uninitialized.call(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Retry-After'), null);
    const body = await response.text();
    assert.equal(body.includes(savedCopyNotice), false, 'a successful empty-row read is not a storage fallback');
    if (path === '/api/catalog') assert.deepEqual(JSON.parse(body).events, [...seed.events,...HISTORICAL_OFFERS]);
  }
});

test('static pages, assets, redirects and independently invalid routes do not depend on catalogue storage', async () => {
  const site = setup();
  site.mode = 'throw';
  for (const [path, status] of [
    ['/robots.txt', 200], ['/how-we-verify/', 200], ['/app.css', 200],
    ['/steam', 308], ['/game/database-only-game', 308],
    ['/not-a-page/', 404], ['/api/missing', 404], ['/media/missing.svg', 404],
    ['/giveaways.xml?store=unknown', 404]
  ]) {
    const response = await site.call(path);
    assert.equal(response.status, status, path);
    assert.equal(response.headers.get('Retry-After'), null, path);
    const body = await response.text();
    assert.equal(body.includes(privateMessage), false);
    if (path === '/robots.txt') assert.ok(body.includes('Sitemap: ' + origin + '/sitemap.xml'));
    if (path === '/how-we-verify/') assert.ok(body.includes('rel="canonical" href="' + origin + path + '"'));
    if (path === '/app.css') assert.equal(body, 'body{}');
    if (path === '/not-a-page/') assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
    const head = await site.call(path, 'HEAD');
    assert.equal(head.status, status, path + ' HEAD');
    assert.equal(await head.text(), '');
  }
  assert.equal(site.reads, 0);
});
