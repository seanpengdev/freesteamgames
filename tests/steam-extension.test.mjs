import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshCatalog } from '../src/refresh-core.mjs';
import { gamePath } from '../src/games.mjs';
import { statusOf } from '../src/events.mjs';
import { renderGame } from '../src/render.mjs';

const start = '2026-12-04T08:00:00.000Z';
const end = '2026-12-04T12:00:00.000Z';
const extendedEnd = '2026-12-05T12:00:00.000Z';
const previous = '2026-12-04T11:00:00.000Z';
const origin = 'https://dropweek.example';
const offer = () => ({ id: 'steam-123-trial-2026-12-04', store: 'steam', productId: '123', appid: 123,
  gameSlug: 'example', title: 'Example', category: 'trial', start, end, verifiedAt: previous,
  storeUrl: 'https://store.steampowered.com/app/123/', recommendation: 'The existing reviewed recommendation.' });
const candidate = () => ({ key: 'retry-123', appid: 123, title: 'Example', firstSeen: previous,
  lastSeen: previous, lastChecked: previous });

function upstream({ officialStart = start, officialEnd = extendedEnd, trial = true, discoveryFailure = false } = {}) {
  const calls = [];
  return { calls, async fetcher(value) {
    const url = new URL(value);
    calls.push(url.href);
    if (url.hostname === 'www.gamerpower.com') return new Response(null, { status: discoveryFailure ? 503 : 201 });
    if (url.pathname.includes('featuredcategories')) return Response.json({ specials: { items: [] } });
    if (url.pathname === '/api/appdetails') {
      assert.equal(url.searchParams.get('appids'), '123');
      return Response.json({ 123: { success: true, data: { steam_appid: 123, type: 'game', name: 'Example', is_free: false } } });
    }
    assert.equal(url.hostname, 'store.steampowered.com');
    assert.equal(url.pathname, '/app/123/');
    const item = { item_type: 0, success: 1, visible: 1, appid: 123, id: 123, name: 'Example',
      free_weekend: trial ? { appid: null, start_time: Date.parse(officialStart) / 1000,
        end_time: Date.parse(officialEnd) / 1000 } : null };
    const encoded = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replaceAll('"', '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + encoded + '"></div>');
  } };
}

function assertPlayable(catalog, now) {
  const html = renderGame(catalog, now, origin, 'example');
  assert.equal((html.match(/data-offer-action="play"/g) || []).length, 1);
  assert.doesNotMatch(html, /data-offer-action="claim"/);
  assert.ok(html.includes('rel="canonical" href="' + origin + '/game/example/"'));
}

test('a discovered extension of the same exact trial survives checks before, at and after the old deadline', async () => {
  for (const offset of [-1, 0, 1]) {
    for (const via of ['discovered-app', 'saved-candidate']) {
      const now = new Date(Date.parse(end) + offset), saved = offer();
      const catalog = { checkedAt: previous, events: [saved] }, before = structuredClone(catalog);
      const api = upstream();
      const result = await refreshCatalog({ catalog, now, fetcher: api.fetcher, publishVerified: true,
        ...(via === 'discovered-app' ? { discoverAppIds: [123] } : { candidates: [candidate()] }) });
      assert.equal(result.ok, true, `${via} at ${offset}ms`);
      assert.equal(result.catalog.events.length, 1);
      const [updated] = result.catalog.events;
      assert.equal(updated.id, saved.id);
      assert.equal(updated.start, start);
      assert.equal(updated.end, extendedEnd, `${via} at ${offset}ms must retain the official extension`);
      assert.equal(updated.verifiedAt, now.toISOString());
      assert.equal(updated.recommendation, saved.recommendation);
      assert.equal(statusOf(updated, now), 'active');
      assert.equal(result.candidates.length, 0);
      assert.equal(api.calls.filter(value => value.includes('/app/') || value.includes('appdetails')).length, 2);
      assertPlayable(result.catalog, now);
      assert.deepEqual(catalog, before);
    }
  }
});

test('closed records without a new lead do not expand the automatic polling scope', async () => {
  const now = new Date(end), saved = offer(), api = upstream();
  const result = await refreshCatalog({ catalog: { checkedAt: previous, events: [saved] }, now,
    fetcher: api.fetcher, publishVerified: true });
  assert.equal(result.ok, true);
  assert.equal(api.calls.length, 2);
  assert.ok(api.calls.every(value => value.includes('gamerpower.com') || value.includes('featuredcategories')));
  assert.deepEqual(result.catalog.events, [saved]);
  assert.equal(result.candidates.length, 0);
});

test('a discovered closed record with no current official proposal remains historical', async () => {
  for (const options of [{ trial: false }, { officialEnd: end }]) {
    const now = new Date(end), saved = offer(), api = upstream(options);
    const result = await refreshCatalog({ catalog: { checkedAt: previous, events: [saved] }, now,
      candidates: [candidate()], fetcher: api.fetcher, publishVerified: true });
    assert.equal(result.ok, true);
    assert.deepEqual(result.catalog.events, [saved]);
    assert.equal(result.candidates.length, 0);
    assert.ok(api.calls.some(value => value.includes('/app/123/')));
    assert.doesNotMatch(renderGame(result.catalog, now, origin, 'example'), /data-offer-action="play"/);
  }
});

test('recovering an official extension never renews publisher access for the same app', async () => {
  const now = new Date(end), saved = offer();
  const publisher = { ...saved, id: 'publisher-access', verificationMethod: 'publisher',
    sourceUrl: 'https://publisher.example/friend-pass', accessInstructions: 'Publisher-specific access instructions.' };
  for (const events of [[publisher, saved], [saved, publisher]]) {
    const catalog = { checkedAt: previous, events }, before = structuredClone(catalog);
    const result = await refreshCatalog({ catalog, now, discoverAppIds: [123], fetcher: upstream().fetcher, publishVerified: true });
    assert.equal(result.ok, true);
    assert.deepEqual(result.catalog.events.find(event => event.id === publisher.id), publisher);
    assert.equal(result.catalog.events.find(event => event.id === saved.id).end, extendedEnd);
    assert.equal(result.catalog.events.length, 2);
    assertPlayable(result.catalog, now);
    assert.deepEqual(catalog, before);
  }
});

test('an independently verified extension persists while unrelated discovery failure keeps the source degraded', async () => {
  const now = new Date(end), saved = offer(), api = upstream({ discoveryFailure: true });
  const result = await refreshCatalog({ catalog: { checkedAt: previous, events: [saved] }, candidates: [candidate()],
    now, fetcher: api.fetcher, publishVerified: true });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(error => /gamerpower.*503/.test(error)));
  assert.equal(result.catalog.checkedAt, previous);
  assert.equal(result.catalog.events.length, 1);
  assert.equal(result.catalog.events[0].id, saved.id);
  assert.equal(result.catalog.events[0].end, extendedEnd);
  assert.equal(result.catalog.events[0].verifiedAt, now.toISOString());
  assert.equal(result.candidates.length, 0);
  assertPlayable(result.catalog, now);
});

test('a different precise start later on the same UTC day creates a new trial without overwriting closed history', async () => {
  const now = new Date('2026-12-04T13:30:00.000Z'), saved = offer();
  const catalog = { checkedAt: previous, events: [saved] }, before = structuredClone(catalog);
  const newStart = '2026-12-04T13:00:00.000Z';
  const api = upstream({ officialStart: newStart });
  const result = await refreshCatalog({ catalog, now, candidates: [candidate()], fetcher: api.fetcher, publishVerified: true });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events.length, 2);
  assert.deepEqual(result.catalog.events.find(event => event.id === saved.id), saved);
  const current = result.catalog.events.find(event => event.id !== saved.id);
  assert.equal(current.start, newStart);
  assert.equal(current.end, extendedEnd);
  assert.equal(current.verifiedAt, now.toISOString());
  assert.equal(current.recommendation, undefined);
  assert.equal(gamePath(current, result.catalog), gamePath(saved, catalog));
  assert.equal(result.candidates.length, 0);
  assertPlayable(result.catalog, now);
  assert.deepEqual(catalog, before);
});

test('a still-open trial retains the existing same-day start correction behavior', async () => {
  const now = new Date(previous), saved = offer();
  const correctedStart = '2026-12-04T09:00:00.000Z';
  const result = await refreshCatalog({ catalog: { checkedAt: previous, events: [saved] }, now,
    fetcher: upstream({ officialStart: correctedStart }).fetcher, publishVerified: true });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events.length, 1);
  assert.equal(result.catalog.events[0].id, saved.id);
  assert.equal(result.catalog.events[0].start, correctedStart);
  assert.equal(result.catalog.events[0].end, extendedEnd);
  assertPlayable(result.catalog, now);
});

test('legacy unknown and calendar-only deadlines retain corrections until the Pacific end day has passed', async () => {
  const cases = [
    { label: 'unknown deadline', now: '2026-12-05T00:00:00.000Z', beforeStatus: 'active', merge: true },
    { label: 'Pacific end day', now: '2026-12-05T00:00:00.000Z', endDate: '2026-12-04', beforeStatus: 'unconfirmed', merge: true },
    { label: 'after Pacific end day', now: '2026-12-05T08:00:00.000Z', endDate: '2026-12-04', beforeStatus: 'ended', merge: false }
  ];
  const correctedStart = '2026-12-04T09:00:00.000Z';
  for (const variant of cases) {
    const now = new Date(variant.now), saved = offer();
    delete saved.end;
    if (variant.endDate) saved.endDate = variant.endDate;
    const catalog = { checkedAt: previous, events: [saved] }, before = structuredClone(catalog);
    assert.equal(statusOf(saved, now), variant.beforeStatus, variant.label);
    const api = upstream({ officialStart: correctedStart });
    const result = await refreshCatalog({ catalog, now, discoverAppIds: [123], fetcher: api.fetcher, publishVerified: true });
    assert.equal(result.ok, true, variant.label);
    assert.equal(result.catalog.events.length, variant.merge ? 1 : 2, variant.label);
    const current = variant.merge ? result.catalog.events[0] : result.catalog.events.find(event => event.id !== saved.id);
    if (variant.merge) assert.equal(current.id, saved.id, variant.label);
    else assert.deepEqual(result.catalog.events.find(event => event.id === saved.id), saved, variant.label);
    assert.equal(current.start, correctedStart, variant.label);
    assert.equal(current.end, extendedEnd, variant.label);
    assert.equal(current.verifiedAt, now.toISOString(), variant.label);
    assert.equal(gamePath(current, result.catalog), gamePath(saved, catalog), variant.label);
    assert.equal(result.candidates.length, 0, variant.label);
    assert.ok(api.calls.some(value => value.includes('/app/123/')), variant.label);
    assertPlayable(result.catalog, now);
    assert.deepEqual(catalog, before, variant.label);
  }
});

test('a closed trial can match an equivalent zoned start but a calendar-only start cannot prove an extension', async () => {
  const cases = [
    { label: 'same instant on a different calendar day', savedStart: '2026-12-03T22:00:00-10:00', officialStart: start, merge: true },
    { label: 'date-only start with the same parsed midnight', savedStart: '2026-12-04', officialStart: '2026-12-04T00:00:00.000Z', merge: false }
  ];
  for (const variant of cases) {
    const now = new Date(end), saved = { ...offer(), start: variant.savedStart };
    const catalog = { checkedAt: previous, events: [saved] }, before = structuredClone(catalog);
    assert.equal(statusOf(saved, now), 'ended');
    assert.equal(Date.parse(variant.savedStart), Date.parse(variant.officialStart));
    const api = upstream({ officialStart: variant.officialStart });
    const result = await refreshCatalog({ catalog, now, discoverAppIds: [123], fetcher: api.fetcher, publishVerified: true });
    assert.equal(result.ok, true, variant.label);
    assert.equal(result.catalog.events.length, variant.merge ? 1 : 2, variant.label);
    const current = variant.merge ? result.catalog.events[0] : result.catalog.events.find(event => event.id !== saved.id);
    if (variant.merge) assert.equal(current.id, saved.id, variant.label);
    else assert.deepEqual(result.catalog.events.find(event => event.id === saved.id), saved, variant.label);
    assert.equal(current.start, variant.officialStart, variant.label);
    assert.equal(current.end, extendedEnd, variant.label);
    assert.equal(current.verifiedAt, now.toISOString(), variant.label);
    assert.equal(gamePath(current, result.catalog), gamePath(saved, catalog), variant.label);
    assert.equal(result.candidates.length, 0, variant.label);
    assertPlayable(result.catalog, now);
    assert.deepEqual(catalog, before, variant.label);
  }
});
