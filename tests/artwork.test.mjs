import assert from 'node:assert/strict';
import test from 'node:test';
import { renderHome, renderGame, renderArchive } from '../src/render.mjs';

const now = new Date('2026-12-04T12:00:00Z');
const stamp = now.toISOString();
const origin = 'https://dropweek.example';
const firstHash = 'a'.repeat(64);
const secondHash = 'b'.repeat(64);
const cover = (hash, extension = 'png') => 'https://images.gog-statics.com/' + hash + '.' + extension;
const variant = (hash, width) => 'https://images.gog-statics.com/' + hash + '_product_card_v2_mobile_slider_' + width + '.jpg';
const fullSizes = '(max-width: 680px) calc(100vw - 2rem), (max-width: 920px) 40vw, (max-width: 1395px) 43vw, 600px';
const thumbSizes = '(max-width: 680px) 61px, 96px';

function event(id, extra = {}) {
  const storeUrl = 'https://www.gog.com/en/game/' + id;
  return { id, store: 'gog', productId: id, gameSlug: id, title: id, category: 'keep', region: 'US',
    storeUrl, sourceUrl: storeUrl, start: '2026-12-01T12:00:00Z', end: '2026-12-06T12:00:00Z', verifiedAt: stamp,
    image: cover(firstHash), ...extra };
}
function catalog(events) {
  return { events, checkedAt: stamp, stores: Object.fromEntries(['steam', 'epic', 'gog'].map(store => [store, { ok: true, checkedAt: stamp }])) };
}
function images(html) {
  const entities = { '&amp;': '&', '&quot;': '"', '&#39;': "'", '&lt;': '<', '&gt;': '>' };
  return [...html.matchAll(/<img\b([^>]*)>/g)].map(([, attributes]) => Object.fromEntries(
    [...attributes.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) =>
      [name, value.replace(/&(?:amp|quot|lt|gt);|&#39;/g, entity => entities[entity])])));
}
function responsive(image, hash, thumbnail = false, alt = '') {
  assert.equal(image.src, variant(hash, thumbnail ? 450 : 855));
  const widths = thumbnail ? [450, 639, 855, 1710] : [855, 1710];
  assert.deepEqual(image.srcset.split(', '), widths.map(width => variant(hash, width) + ' ' + width + 'w'));
  assert.equal(image.sizes, thumbnail ? thumbSizes : fullSizes);
  assert.equal(image.alt, alt);
}

test('GOG hash covers use responsive variants with the correct priority on cards and lazy history thumbnails', () => {
  const data = catalog([
    event('first', { end: '2026-12-05T12:00:00Z' }),
    event('second', { image: cover(secondHash, 'jpg') }),
    event('ended', { end: '2026-12-02T12:00:00Z' })
  ]);
  const before = structuredClone(data);
  const home = images(renderHome(data, now, origin));
  assert.equal(home.length, 3);
  responsive(home[0], firstHash, false, 'Details for first');
  assert.equal(home[0].fetchpriority, 'high');
  assert.equal(home[0].loading, undefined);
  responsive(home[1], secondHash, false, 'Details for second');
  assert.equal(home[1].loading, 'lazy');
  assert.equal(home[1].fetchpriority, undefined);
  responsive(home[2], firstHash, true);
  assert.equal(home[2].loading, 'lazy');
  assert.equal(home[2].fetchpriority, undefined);
  const archived = images(renderArchive(data, now, origin));
  assert.equal(archived.length, 1);
  responsive(archived[0], firstHash, true);
  assert.equal(archived[0].loading, 'lazy');
  assert.deepEqual(data, before);
});

test('detail heroes use responsive GOG artwork while sharing metadata and structured data retain the original source', () => {
  for (const hero of [undefined, cover(secondHash, 'jpg')]) {
    const row = event('featured', hero ? { hero } : {});
    const data = catalog([row]);
    const before = structuredClone(data);
    const html = renderGame(data, now, origin, 'featured');
    const displayed = images(html);
    assert.equal(displayed.length, 1);
    responsive(displayed[0], hero ? secondHash : firstHash);
    assert.equal(displayed[0].fetchpriority, 'high');
    assert.equal(displayed[0].loading, undefined);
    const original = hero || row.image;
    assert.ok(html.includes('<meta property="og:image" content="' + original + '">'));
    assert.ok(html.includes('<meta name="twitter:image" content="' + original + '">'));
    const structured = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(structured['@graph'].find(item => item['@type'] === 'VideoGame').image, original);
    responsive(images(renderHome(data, now, origin))[0], hero ? secondHash : firstHash, false, 'Details for featured');
    assert.deepEqual(data, before);
  }
});

test('other allowed artwork, GOG variants, queries and fragments keep their URLs without invented responsive variants', () => {
  const sources = [
    'https://images.gog-statics.com/cover.png', cover('a'.repeat(63)), cover('a'.repeat(65)), cover(firstHash, 'webp'),
    cover(firstHash) + '?width=960&quality=80', cover(firstHash) + '#artwork', variant(firstHash, 855),
    'https://images2.gog-statics.com/' + firstHash + '.png', 'https://items.gog-statics.com/' + firstHash + '.png',
    'https://cdn1.epicgames.com/' + firstHash + '.png', 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/123/header.jpg',
    '/media/fallout-76.webp'
  ];
  for (const source of sources) {
    const data = catalog([event('unchanged', { image: source })]);
    const pages = [renderHome(data, now, origin), renderGame(data, now, origin, 'unchanged'),
      renderArchive(catalog([event('unchanged', { image: source, end: '2026-12-02T12:00:00Z' })]), now, origin)];
    for (const page of pages) {
      const [image] = images(page);
      assert.equal(image.src, source);
      assert.equal(image.srcset, undefined);
      assert.equal(image.sizes, undefined);
    }
  }
});

test('responsive artwork does not expand the media allowlist or turn unsafe sources into visible images', () => {
  for (const source of [
    'https://example.net/' + firstHash + '.png', 'http://images.gog-statics.com/' + firstHash + '.png',
    'https://images.gog-statics.com.evil.example/' + firstHash + '.png',
    'https://user:password@images.gog-statics.com/' + firstHash + '.png',
    'https://images.gog-statics.com:444/' + firstHash + '.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA'
  ]) {
    const data = catalog([event('unsafe', { image: source })]);
    const detail = renderGame(data, now, origin, 'unsafe');
    for (const html of [renderHome(data, now, origin), detail,
      renderArchive(catalog([event('unsafe', { image: source, end: '2026-12-02T12:00:00Z' })]), now, origin)]) {
      assert.deepEqual(images(html), []);
      assert.doesNotMatch(html, /\bsrcset=/);
    }
    const structured = JSON.parse(detail.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
    assert.equal(structured['@graph'].find(item => item['@type'] === 'VideoGame').image, undefined);
    assert.ok(detail.includes('<meta property="og:image" content="' + origin + '/media/social-preview.png?v=games-tokeep">'));
  }
});
