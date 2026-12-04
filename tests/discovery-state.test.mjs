import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshEpicDiscovery } from '../src/discovery.mjs';
import { publicCatalog } from '../src/health.mjs';

const origin = '2026-12-04T10:00:00.000Z';
const hour = 3_600_000;
const at = hours => new Date(Date.parse(origin) + hours * hour);
const empty = () => ({ events: [], stores: { epic: { ok: true, checkedAt: origin } }, checkedAt: origin });
const lead = (id, extra = {}) => ({ id, title: 'Game ' + id, type: 'Game', status: 'Active',
  platforms: 'PC, Epic Games Store', gamerpower_url: 'https://www.gamerpower.com/game-' + id,
  open_giveaway_url: 'https://www.gamerpower.com/open/game-' + id,
  end_date: '2026-12-10 23:59:00', ...extra });
const covered = (id, extra = {}) => ({ id: 'official-' + id, title: 'Game ' + id, store: 'epic', category: 'keep', region: 'US',
  start: '2026-12-03T16:00:00.000Z', end: '2026-12-10T16:00:00.000Z', verifiedAt: origin,
  storeUrl: 'https://store.epicgames.com/en-US/p/game-' + id, ...extra });

function source(rows, redirect = () => null) {
  const calls = [];
  return { calls, fetcher: async (input, options = {}) => {
    const url = new URL(input);
    calls.push({ url: url.href, ...options });
    assert.equal(url.hostname, 'www.gamerpower.com', 'Discovery must not request an Epic product or featured feed');
    if (url.pathname === '/api/giveaways') return Response.json(rows);
    assert.equal(options.method, 'HEAD');
    assert.equal(options.redirect, 'manual');
    return await redirect(url) || new Response(null, { status: 302,
      headers: { Location: 'https://store.epicgames.com/p/' + url.pathname.split('/').at(-1) } });
  } };
}
const heads = fixture => fixture.calls.filter(call => call.method === 'HEAD');

test('discovery persists only private unverified leads, with no catalogue or source-health changes', async () => {
  const catalog = empty();
  const before = structuredClone(catalog);
  const fixture = source([lead(1), lead(1), lead(2, { platforms: 'Android, Epic Games Store' }), lead(3, { type: 'DLC' })]);
  const result = await refreshEpicDiscovery({ catalog, now: at(0), fetcher: fixture.fetcher });
  assert.deepEqual(catalog, before);
  assert.equal(result.events, catalog.events);
  assert.equal(result.stores, catalog.stores);
  assert.equal(result.checkedAt, catalog.checkedAt);
  const state = result.discovery.epic;
  assert.equal(state.ok, true);
  assert.equal(state.candidates.length, 1);
  const row = state.candidates[0];
  assert.equal(row.id, 'gamerpower-1');
  assert.equal(row.firstSeen, origin);
  assert.equal(row.lastSeen, origin);
  assert.equal(row.status, 'needs-official-verification');
  assert.equal(row.officialProductURL, 'https://store.epicgames.com/en-US/p/game-1');
  assert.deepEqual(row.reportedEnd, { value: '2026-12-10 23:59:00', verified: false, timezone: 'unspecified' });
  for (const key of ['end', 'verifiedAt', 'category', 'proposal']) assert.equal(Object.hasOwn(row, key), false);
  assert.equal(heads(fixture).length, 1);
});

test('hourly discovery gate includes failed attempts and allows the exact next-hour boundary', async () => {
  const fixture = source([lead(1)]);
  const first = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: fixture.fetcher });
  assert.equal(await refreshEpicDiscovery({ catalog: first, now: at(1 / 4), fetcher: fixture.fetcher }), first);
  assert.equal(fixture.calls.length, 2);
  const next = await refreshEpicDiscovery({ catalog: first, now: at(1), fetcher: fixture.fetcher });
  assert.equal(next.discovery.epic.attemptedAt, at(1).toISOString());
  assert.equal(heads(fixture).length, 1, 'Resolved URL should not require another HEAD');
  const failed = await refreshEpicDiscovery({ catalog: next, now: at(2), fetcher: async () => new Response(null, { status: 429 }) });
  assert.equal(await refreshEpicDiscovery({ catalog: failed, now: at(2.5), fetcher: () => { throw Error('Must be gated'); } }), failed);
});

test('failed or malformed feeds retain earlier candidates and last successful source observation', async () => {
  const fixture = source([lead(1)]);
  const first = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: fixture.fetcher });
  for (const response of [() => new Response(null, { status: 503 }), () => Response.json({}),
    () => Response.json([{}]), () => new Response('not JSON')]) {
    const result = await refreshEpicDiscovery({ catalog: first, now: at(400), fetcher: async () => response() });
    assert.equal(result.discovery.epic.ok, false);
    assert.equal(result.discovery.epic.checkedAt, origin);
    assert.equal(result.discovery.epic.attemptedAt, at(400).toISOString());
    assert.deepEqual(result.discovery.epic.candidates, first.discovery.epic.candidates);
    assert.deepEqual(result.discovery.epic.resolvedURLs, first.discovery.epic.resolvedURLs);
    assert.equal(result.discovery.epic.resolveCursor, first.discovery.epic.resolveCursor);
    assert.equal(result.discovery.epic.queueCursor, first.discovery.epic.queueCursor);
    assert.equal(result.discovery.epic.errors.length, 1);
    assert.equal(result.events, first.events);
    assert.equal(result.stores, first.stores);
  }
});

test('fresh official coverage removes pending leads while its mapping prevents repeated redirects', async () => {
  const fixture = source([lead(1)]);
  const first = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: fixture.fetcher });
  const result = await refreshEpicDiscovery({ catalog: { ...first, events: [covered(1)] }, now: at(1), fetcher: fixture.fetcher });
  assert.deepEqual(result.discovery.epic.candidates, []);
  assert.equal(result.discovery.epic.resolvedURLs.length, 1);
  const again = await refreshEpicDiscovery({ catalog: result, now: at(2), fetcher: fixture.fetcher });
  assert.deepEqual(again.discovery.epic.candidates, []);
  assert.equal(heads(fixture).length, 1);
  const stale = await refreshEpicDiscovery({ catalog: again, now: at(25), fetcher: fixture.fetcher });
  assert.equal(stale.discovery.epic.candidates.length, 1, 'Stale official evidence does not resolve a current lead');
  assert.equal(heads(fixture).length, 1);
});

test('changed redirect entrances are checked again without inheriting a different product mapping', async () => {
  const firstSource = source([lead(1)]);
  const first = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: firstSource.fetcher });
  const changed = source([lead(1, { open_giveaway_url: 'https://www.gamerpower.com/open/renamed' })]);
  const next = await refreshEpicDiscovery({ catalog: first, now: at(1), fetcher: changed.fetcher });
  assert.equal(heads(changed).length, 1);
  assert.equal(next.discovery.epic.candidates[0].firstSeen, origin);
  assert.equal(next.discovery.epic.candidates[0].officialProductURL, 'https://store.epicgames.com/en-US/p/renamed');
  const invalid = source([lead(1, { open_giveaway_url: 'https://store.epicgames.com.evil.example/p/renamed' })]);
  const unresolved = await refreshEpicDiscovery({ catalog: next, now: at(2), fetcher: invalid.fetcher });
  assert.equal(heads(invalid).length, 0);
  assert.equal(unresolved.discovery.epic.candidates[0].officialProductURL, null);
});

test('successful absence means not-seen, and only local retention removes old leads', async () => {
  const fixture = source([lead(1, { end_date: '2020-01-01 00:00:00' })]);
  const first = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: fixture.fetcher });
  assert.equal(first.discovery.epic.candidates.length, 1, 'An unverified third-party deadline cannot expire a lead');
  const missing = await refreshEpicDiscovery({ catalog: first, now: at(1), fetcher: source([]).fetcher });
  assert.equal(missing.discovery.epic.candidates[0].status, 'not-seen');
  assert.equal(missing.discovery.epic.candidates[0].lastSeen, origin);
  const pruned = await refreshEpicDiscovery({ catalog: missing, now: at(337), fetcher: async () => new Response(null, { status: 201 }) });
  assert.deepEqual(pruned.discovery.epic.candidates, []);
  assert.deepEqual(pruned.discovery.epic.resolvedURLs, []);
  assert.equal(pruned.events, first.events);
});

test('storage and redirect budgets remain bounded, with retry ordering independent of feed order', async () => {
  const rows = Array.from({ length: 45 }, (_, index) => lead(index + 1));
  const fixture = source(rows, () => new Response(null, { status: 503 }));
  let catalog = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: fixture.fetcher });
  assert.equal(heads(fixture).length, 10);
  assert.equal(catalog.discovery.epic.truncated, true);
  rows.push(lead(46));
  for (let run = 1; run <= 6; run++) {
    const before = heads(fixture).length;
    catalog = await refreshEpicDiscovery({ catalog, now: at(run), fetcher: fixture.fetcher });
    assert.ok(heads(fixture).length - before <= 10);
  }
  const attempted = new Set(heads(fixture).map(call => new URL(call.url).pathname));
  assert.equal(attempted.size, 46, 'Old failures and new leads must both receive a bounded turn');
  const large = source(Array.from({ length: 70 }, (_, index) => lead(index + 1,
    { open_giveaway_url: 'https://store.epicgames.com/en-US/p/game-' + (index + 1) })));
  const limited = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: large.fetcher });
  assert.equal(limited.discovery.epic.candidates.length, 50);
  assert.equal(limited.discovery.epic.resolvedURLs.length, 50);
  assert.equal(limited.discovery.epic.truncated, true);
  assert.equal(limited.discovery.epic.dropped, 20);
  assert.equal(heads(large).length, 0);
});

test('overflowing persistent failures rotate across the full source instead of starving evicted candidates', async () => {
  for (const count of [70, 100, 130]) {
    const rows = Array.from({ length: count }, (_, index) => lead(index + 1));
    const fixture = source(rows, () => new Response(null, { status: 503 }));
    let catalog = empty();
    const visible = new Set();
    const attempts = new Map();
    for (let run = 0; run < 40; run++) {
      rows.reverse(); // Arrival order and firstSeen cannot determine who gets a turn.
      const before = heads(fixture).length;
      catalog = await refreshEpicDiscovery({ catalog, now: at(run), fetcher: fixture.fetcher });
      const state = catalog.discovery.epic;
      assert.equal(state.candidates.length, 50);
      assert.ok(state.resolvedURLs.length <= 50);
      assert.equal(state.redirectAttempts, 10);
      assert.equal(state.truncated, true);
      assert.equal(state.ok, false);
      for (const row of state.candidates) visible.add(row.id);
      const attempted = heads(fixture).slice(before);
      assert.equal(attempted.length, 10);
      for (const call of attempted) {
        const id = new URL(call.url).pathname.split('/').at(-1);
        attempts.set(id, (attempts.get(id) || 0) + 1);
      }
      if (run + 1 === Math.ceil(count / 10)) {
        assert.equal(attempts.size, count, 'Every source lead must be attempted in one complete rotation');
      }
    }
    assert.equal(visible.size, count, 'The bounded operator view must also rotate through overflow');
    assert.equal(attempts.size, count);
    assert.ok([...attempts.values()].every(total => total >= Math.floor(400 / count)), 'Persistent failures get repeated fair turns');
    assert.deepEqual(catalog.events, []);
  }
});

test('a redirect rate limit stops the remaining batch without following any destination', async () => {
  const fixture = source(Array.from({ length: 30 }, (_, index) => lead(index + 1)), () => new Response(null, { status: 429 }));
  const result = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: fixture.fetcher });
  assert.ok(heads(fixture).length <= 3);
  assert.equal(result.discovery.epic.ok, false);
  assert.equal(result.discovery.epic.truncated, true);
  assert.equal(result.discovery.epic.candidates.length, 30);
  const chained = source([lead(1)], () => new Response(null, { status: 301,
    headers: { Location: 'https://www.gamerpower.com/open/second-hop' } }));
  const blocked = await refreshEpicDiscovery({ catalog: empty(), now: at(0), fetcher: chained.fetcher });
  assert.equal(heads(chained).length, 1);
  assert.equal(blocked.discovery.epic.candidates[0].officialProductURL, null);
  assert.match(blocked.discovery.epic.candidates[0].issue, /not an allowed Epic product URL/);
});

test('public catalogues strip discovery state even on legacy snapshots without stores', () => {
  for (const catalog of [empty(), { events: [] }]) {
    catalog.discovery = { epic: { candidates: [{ title: 'Unverified' }], errors: ['private diagnostic'] } };
    const publicValue = publicCatalog(catalog);
    assert.equal(Object.hasOwn(publicValue, 'discovery'), false);
    assert.doesNotMatch(JSON.stringify(publicValue), /Unverified|private diagnostic/);
    assert.ok(catalog.discovery);
  }
});
