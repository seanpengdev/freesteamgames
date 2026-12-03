import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { auditEpicCoverage } from '../src/discovery.mjs';

const now = new Date('2026-12-03T13:00:00Z');
function lead(id, slug, extra = {}) {
  return { id, title: slug + ' (Epic Games) Giveaway', type: 'Game', status: 'Active',
    platforms: 'PC, Epic Games Store', gamerpower_url: 'https://www.gamerpower.com/' + slug,
    open_giveaway_url: 'https://www.gamerpower.com/open/' + slug, end_date: '2026-12-07 23:59:00', ...extra };
}
function official(slug = 'bread-and-fred') {
  return { title: slug, id: 'offer01', namespace: 'namespace01', offerType: 'BASE_GAME', status: 'ACTIVE',
    isCodeRedemptionOnly: false, tags: [{ id: '9547' }], categories: [{ path: 'games/edition/base' }],
    offerMappings: [{ pageType: 'productHome', pageSlug: slug }],
    price: { totalPrice: { originalPrice: 1499, discountPrice: 0, voucherDiscount: 0, currencyCode: 'USD' } },
    promotions: { promotionalOffers: [{ promotionalOffers: [{ startDate: '2026-11-26T16:00:00Z',
      endDate: '2026-12-03T16:00:00Z', discountSetting: { discountType: 'PERCENTAGE', discountPercentage: 0 } }] }] } };
}
function fixture(rows, offers = [], redirect = () => null) {
  const calls = [];
  const fetcher = async (input, options = {}) => {
    const url = new URL(input);
    calls.push({ url: url.href, method: options.method || 'GET', redirect: options.redirect });
    if (url.pathname === '/api/giveaways') return Response.json(rows);
    if (url.pathname === '/freeGamesPromotions') return Response.json({ data: { Catalog: { searchStore: { elements: offers } } } });
    assert.equal(url.hostname, 'www.gamerpower.com');
    assert.equal(options.method, 'HEAD');
    assert.equal(options.redirect, 'manual');
    return await redirect(url) || new Response(null, { status: 301,
      headers: { Location: 'https://store.epicgames.com/p/' + url.pathname.split('/').at(-1) } });
  };
  return { calls, fetcher };
}

test('coverage audit finds an off-feed Epic lead without publishing it or treating its deadline as verified', async () => {
  const { fetcher, calls } = fixture([lead(1, 'mafia-hotel'), lead(2, 'bread-and-fred'),
    lead(3, 'mobile', { platforms: 'Android, Epic Games Store' }), lead(4, 'dlc', { type: 'DLC' }), lead(1, 'mafia-hotel')], [official()]);
  const report = await auditEpicCoverage({ now, fetcher });
  assert.equal(report.ok, true);
  assert.deepEqual(report.summary, { discovered: 2, inspected: 2, covered: 1, needsOfficialVerification: 1, unresolved: 0, truncated: false });
  const [missing, known] = report.candidates;
  assert.equal(missing.officialProductURL, 'https://store.epicgames.com/en-US/p/mafia-hotel');
  assert.equal(missing.coverage, 'needs-official-verification');
  assert.deepEqual(missing.reportedEnd, { value: '2026-12-07 23:59:00', verified: false, timezone: 'unspecified' });
  assert.ok(!('end' in missing) && !('verifiedAt' in missing) && !('category' in missing));
  assert.deepEqual(known.matchedBy, ['epic-featured']);
  assert.ok(calls.every(call => !call.url.startsWith('https://store.epicgames.com/')));
});

test('redirect failures and hostile destinations preserve the other candidates without following a redirect chain', async () => {
  const { fetcher, calls } = fixture([lead(1, 'blocked'), lead(2, 'offsite'), lead(3, 'valid'),
    lead(4, 'credential', { open_giveaway_url: 'https://token@www.gamerpower.com/open/credential' }),
    lead(5, 'chain'), lead(6, 'trick')], [], url => {
    const slug = url.pathname.split('/').at(-1);
    if (slug === 'blocked') return new Response(null, { status: 503 });
    if (slug === 'offsite') return new Response(null, { status: 302, headers: { Location: 'https://example.com/p/offsite' } });
    if (slug === 'chain') return new Response(null, { status: 301, headers: { Location: 'https://www.gamerpower.com/open/valid' } });
    if (slug === 'trick') return new Response(null, { status: 301, headers: { Location: 'https://store.epicgames.com.evil.example/p/trick' } });
  });
  const report = await auditEpicCoverage({ now, fetcher });
  assert.equal(report.ok, false);
  assert.equal(report.candidates.length, 6);
  assert.equal(report.summary.unresolved, 5);
  assert.equal(report.errors.length, 5);
  assert.equal(report.candidates[2].officialProductURL, 'https://store.epicgames.com/en-US/p/valid');
  assert.ok(!calls.some(call => call.url.includes('credential')));
});

test('fresh catalogue coverage excludes expired, stale, withdrawn and unverified announcement records', async () => {
  const events = ['fresh', 'expired', 'stale', 'withdrawn', 'announced', 'other-market'].map(title => ({ title, store: 'epic', category: 'keep', region: 'US',
    verifiedAt: now.toISOString(), start: '2026-12-01T00:00:00Z', end: '2026-12-06T00:00:00Z',
    storeUrl: 'https://store.epicgames.com/en-US/p/' + title }));
  events[1].end = '2026-12-03T10:00:00Z';
  events[2].verifiedAt = '2026-12-01T00:00:00Z';
  events[3].unconfirmedAt = now.toISOString();
  events[4].announcedOnly = true;
  events[5].region = 'GB';
  const catalog = { events };
  const before = JSON.stringify(catalog);
  const { fetcher } = fixture(events.map((event, i) => lead(i + 1, event.title)));
  const report = await auditEpicCoverage({ now, fetcher, catalog });
  assert.deepEqual(report.candidates.map(row => row.matchedBy), [['catalog'], [], [], [], [], []]);
  assert.equal(JSON.stringify(catalog), before);
});

test('independent source failures return partial reports and a valid empty feed remains successful', async () => {
  const base = fixture([lead(1, 'candidate')], [official()]).fetcher;
  for (const failed of ['/freeGamesPromotions', '/api/giveaways']) {
    const report = await auditEpicCoverage({ now, fetcher: (url, options) => new URL(url).pathname === failed
      ? new Response(null, { status: 503 }) : base(url, options) });
    assert.equal(report.ok, false);
    assert.equal(report.errors.length, 1);
    if (failed === '/freeGamesPromotions') assert.equal(report.candidates.length, 1);
    else assert.equal(report.sources.epicFeatured.count, 1);
  }
  const empty = fixture([]).fetcher;
  const report = await auditEpicCoverage({ now, fetcher: (url, options) => new URL(url).pathname === '/api/giveaways'
    ? new Response(null, { status: 201 }) : empty(url, options) });
  assert.equal(report.ok, true);
  assert.equal(report.candidates.length, 0);
});

test('candidate work is bounded and truncation is reported instead of claiming a complete audit', async () => {
  let active = 0, maximum = 0;
  const { fetcher, calls } = fixture(Array.from({ length: 7 }, (_, i) => lead(i + 1, 'game-' + i)), [], async () => {
    maximum = Math.max(maximum, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
  });
  const report = await auditEpicCoverage({ now, fetcher, limit: 5 });
  assert.equal(report.ok, false);
  assert.equal(report.summary.truncated, true);
  assert.equal(report.summary.discovered, 7);
  assert.equal(report.summary.inspected, 5);
  assert.equal(maximum, 3);
  assert.equal(calls.filter(call => call.method === 'HEAD').length, 5);
  await assert.rejects(auditEpicCoverage({ limit: 51 }), /1 to 50/);
});

test('CLI rejects dangerous output paths and invalid arguments before accessing the network', () => {
  const script = fileURLToPath(new URL('../scripts/audit-coverage.mjs', import.meta.url));
  const catalog = fileURLToPath(new URL('../data/catalog.json', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 3000 });
  assert.equal(run('--help').status, 0);
  for (const args of [['--limit', '100'], ['--catalog', catalog, '--no-catalog'], ['--output', catalog]]) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
  }
});
