import assert from 'node:assert/strict';
import test from 'node:test';
import { approveSteamOffer, refreshCatalog } from '../src/refresh-core.mjs';
import { gamePath } from '../src/games.mjs';
import { renderHome, renderGame } from '../src/render.mjs';
import { giveawayFeed } from '../src/feed.mjs';

const now = new Date('2026-12-06T12:00:00Z');
const at = hours => new Date(now.getTime() + hours * 3_600_000);
const start = '2026-12-05T10:00:00Z';
const end = '2026-12-08T12:00:00Z';
const origin = 'https://dropweek.example';
const storeUrl = 'https://store.steampowered.com/app/123/';
const sourceUrl = 'https://publisher.example/offer';
const path = '/game/reviewed-example/';
const publisher = (overrides = {}) => ({ id: 'publisher-123', store: 'steam', appid: 123, productId: '123',
  gameSlug: 'reviewed-example', title: 'Example', category: 'keep', start, end, verifiedAt: at(-25).toISOString(),
  verificationMethod: 'publisher', sourceUrl, storeUrl, summary: 'An independently reviewed synopsis.',
  claimInstructions: 'Follow the publisher offer instructions.', recommendation: 'Explore at your own pace.', ...overrides });
const catalog = events => ({ events, checkedAt: at(-1).toISOString() });

function upstream(category = 'keep') {
  return async url => {
    if (url.includes('gamerpower.com/api/giveaways')) return Response.json([{ id: 1, type: 'Game', platforms: 'Steam',
      title: 'Example giveaway', gamerpower_url: 'https://www.gamerpower.com/example', open_giveaway_url: storeUrl }]);
    if (url.includes('/api/featuredcategories/')) return Response.json({ specials: { items: [] } });
    if (url.includes('/api/appdetails')) return Response.json({ '123': { success: true,
      data: { steam_appid: 123, type: 'game', name: 'Example', is_free: false } } });
    assert.match(url, /^https:\/\/store\.steampowered\.com\/app\/123\//);
    const item = { item_type: 0, success: 1, visible: 1, appid: 123, id: 123, name: 'Example',
      unvailable_for_country_restriction: null,
      best_purchase_option: category === 'keep'
        ? { is_free_to_keep: 1, final_price_in_cents: '0', free_to_keep_ends: Date.parse(end) / 1000 }
        : { is_free_to_keep: 0, final_price_in_cents: '999' },
      ...(category === 'trial' ? { free_weekend: { appid: null, start_time: Date.parse(start) / 1000, end_time: Date.parse(end) / 1000 } } : {}) };
    const state = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replace(/"/g, '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + state + '"></div>');
  };
}

const storeRecord = data => data.events.find(event => event.verificationMethod !== 'publisher');
const count = (html, pattern) => [...html.matchAll(pattern)].length;
async function official(category = 'keep') {
  return (await approveSteamOffer({ catalog: catalog([]), appid: 123, category, now, fetcher: upstream(category) })).event;
}

test('automatic discovery publishes an independently verified store offer without consuming a stale publisher window', async () => {
  const manual = publisher();
  const data = catalog([manual]);
  const before = structuredClone(data);
  const result = await refreshCatalog({ catalog: data, now, fetcher: upstream(), publishVerified: true });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events.length, 2);
  assert.deepEqual(result.catalog.events.find(event => event.id === manual.id), before.events[0]);
  const native = storeRecord(result.catalog);
  assert.ok(native);
  assert.notEqual(native.id, manual.id);
  assert.equal(native.verifiedAt, now.toISOString());
  assert.match(native.sourceUrl, /^https:\/\/store\.steampowered\.com\/app\/123\//);
  assert.equal(gamePath(native, result.catalog), path);
  assert.equal(result.candidates.length, 0);
  assert.match(renderHome(result.catalog, now, origin), /data-offer-action="claim"/);
  assert.deepEqual(data, before);
});

test('explicit Steam approval does not renew or replace fresh or stale publisher evidence', async () => {
  for (const verifiedAt of [at(-1).toISOString(), at(-25).toISOString()]) {
    const manual = publisher({ verifiedAt });
    const data = catalog([manual]);
    const before = structuredClone(data);
    const result = await approveSteamOffer({ catalog: data, appid: 123, category: 'keep', now, fetcher: upstream() });
    assert.equal(result.catalog.events.length, 2);
    assert.notEqual(result.event.id, manual.id);
    assert.notEqual(result.event.verificationMethod, 'publisher');
    assert.equal(result.event.verifiedAt, now.toISOString());
    assert.deepEqual(result.catalog.events.find(event => event.id === manual.id), manual);
    assert.equal(gamePath(result.event, result.catalog), path);
    assert.deepEqual(data, before);
  }
});

test('a publisher record before or after an existing store campaign never steals its successful recheck', async () => {
  const manual = publisher();
  const native = { ...await official(), verifiedAt: at(-1).toISOString() };
  for (const events of [[manual, native], [native, manual]]) {
    const result = await refreshCatalog({ catalog: catalog(events), now, fetcher: upstream(), publishVerified: true });
    assert.equal(result.ok, true);
    assert.equal(result.catalog.events.length, 2);
    assert.deepEqual(result.catalog.events.find(event => event.id === manual.id), manual);
    const updated = storeRecord(result.catalog);
    assert.equal(updated.id, native.id);
    assert.equal(updated.verifiedAt, now.toISOString());
    assert.equal(updated.unconfirmedAt, undefined);
    assert.equal(gamePath(updated, result.catalog), path);
  }
});

test('repeated refreshes and approval across dates preserve the independent store ID and game URL', async () => {
  const manual = publisher();
  const first = await refreshCatalog({ catalog: catalog([manual]), now, fetcher: upstream(), publishVerified: true });
  assert.equal(first.catalog.events.length, 2);
  const id = storeRecord(first.catalog).id;
  const next = await refreshCatalog({ catalog: first.catalog, now: at(24), fetcher: upstream(), publishVerified: true });
  const approved = await approveSteamOffer({ catalog: next.catalog, appid: 123, category: 'keep', now: at(25), fetcher: upstream() });
  for (const data of [next.catalog, approved.catalog]) {
    assert.equal(data.events.length, 2);
    assert.equal(storeRecord(data).id, id);
    assert.equal(gamePath(storeRecord(data), data), path);
    assert.deepEqual(data.events.find(event => event.id === manual.id), manual);
  }
});

test('fresh overlapping keep evidence has one store claim, guide and RSS item while both sources remain in history', async () => {
  const manual = publisher({ verifiedAt: at(-1).toISOString(), end: at(12).toISOString() });
  const native = await official();
  for (const events of [[manual, native], [native, manual]]) {
    const data = catalog(events);
    const before = structuredClone(data);
    const home = renderHome(data, now, origin);
    const detail = renderGame(data, now, origin, 'reviewed-example');
    const feed = giveawayFeed(data, now, origin);
    assert.equal(count(home, /data-offer-action="claim"/g), 1);
    assert.equal(count(detail, /data-offer-action="claim"/g), 1);
    assert.equal(count(detail, /data-claim-guide="/g), 1);
    assert.ok(home.includes('data-event-id="' + native.id + '"'));
    assert.ok(detail.includes('data-event-id="' + native.id + '"'));
    assert.equal(count(feed, /<item>/g), 1);
    assert.ok(feed.includes('/#offer-' + native.id));
    const history = detail.match(/class="offer-section timeline"[\s\S]*?<ol>([\s\S]*?)<\/ol>/)?.[1];
    assert.ok(history);
    assert.equal(count(history, /<li(?:\s[^>]*)?>/g), 2);
    assert.ok(history.includes('href="' + sourceUrl + '"'));
    assert.deepEqual(data, before);
  }
});

test('an unavailable store offer falls back only to independently fresh publisher evidence', async () => {
  const native = await official();
  for (const unavailable of [{ unconfirmedAt: now.toISOString() }, { end: at(-1).toISOString() }, { verifiedAt: at(-25).toISOString() }]) {
    const manual = publisher({ verifiedAt: at(-1).toISOString() });
    const data = catalog([manual, { ...native, ...unavailable }]);
    const home = renderHome(data, now, origin);
    const detail = renderGame(data, now, origin, 'reviewed-example');
    assert.equal(count(home, /data-offer-action="claim"/g), 1);
    assert.ok(home.includes('data-event-id="' + manual.id + '"'));
    assert.equal(count(detail, /data-claim-guide="/g), 1);
    assert.equal(count(giveawayFeed(data, now, origin), /<item>/g), 1);
    for (const expired of [{ verifiedAt: at(-25).toISOString() }, { unconfirmedAt: now.toISOString() }]) {
      const unavailableBoth = catalog([{ ...manual, ...expired }, { ...native, ...unavailable }]);
      assert.doesNotMatch(renderHome(unavailableBoth, now, origin), /data-offer-action="claim"/);
      assert.doesNotMatch(renderGame(unavailableBoth, now, origin, 'reviewed-example'), /data-offer-action="claim"|data-claim-guide=/);
      assert.doesNotMatch(giveawayFeed(unavailableBoth, now, origin), /<item>/);
    }
    assert.equal(manual.verifiedAt, at(-1).toISOString());
  }
});

test('matching publisher and ordinary Steam trial windows remain distinct with both play actions and publisher instructions', async () => {
  const manual = publisher({ category: 'trial', verifiedAt: at(-1).toISOString(), sourceUrl: 'https://publisher.example/friend-pass' });
  const result = await refreshCatalog({ catalog: catalog([manual]), now, fetcher: upstream('trial'), publishVerified: true });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events.length, 2);
  assert.deepEqual(result.catalog.events.find(event => event.id === manual.id), manual);
  const detail = renderGame(result.catalog, now, origin, 'reviewed-example');
  assert.equal(count(detail, /data-offer-action="play"/g), 2);
  assert.match(detail, /href="https:\/\/publisher\.example\/friend-pass" data-offer-action="instructions"/);
  assert.match(detail, /Publisher’s trial instructions/);
  assert.doesNotMatch(detail, /data-offer-action="claim"|data-claim-guide=/);
  assert.doesNotMatch(giveawayFeed(result.catalog, now, origin), /<item>/);
});

test('a publisher ID equal to the generated store ID cannot create duplicate IDs or be reused for approval', async () => {
  const generated = await official();
  const manual = publisher({ id: generated.id });
  for (const mode of ['automatic', 'approve']) {
    const first = mode === 'automatic'
      ? await refreshCatalog({ catalog: catalog([manual]), now, fetcher: upstream(), publishVerified: true })
      : await approveSteamOffer({ catalog: catalog([manual]), appid: 123, category: 'keep', now, fetcher: upstream() });
    assert.equal(first.catalog.events.length, 2);
    assert.equal(new Set(first.catalog.events.map(event => event.id)).size, 2);
    assert.deepEqual(first.catalog.events.find(event => event.id === manual.id), manual);
    const native = storeRecord(first.catalog);
    assert.notEqual(native.id, manual.id);
    const next = await refreshCatalog({ catalog: first.catalog, now: at(1), fetcher: upstream(), publishVerified: true });
    const approved = await approveSteamOffer({ catalog: next.catalog, appid: 123, category: 'keep', now: at(2), fetcher: upstream() });
    assert.equal(approved.catalog.events.length, 2);
    assert.equal(approved.event.id, native.id);
    assert.equal(gamePath(approved.event, approved.catalog), path);
    assert.deepEqual(approved.catalog.events.find(event => event.id === manual.id), manual);
  }
});
