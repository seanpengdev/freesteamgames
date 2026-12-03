import assert from 'node:assert/strict';
import test from 'node:test';
import { renderArchive, renderGame, renderHome } from '../src/render.mjs';

const now = new Date('2026-12-04T12:00:00Z');
const origin = 'https://dropweek.example';
const slug = 'shared-game';
const path = '/game/shared-game/';
const stores = {
  steam: 'https://store.steampowered.com/app/123/',
  epic: 'https://store.epicgames.com/en-US/p/shared-game',
  gog: 'https://www.gog.com/en/game/shared_game'
};

function offer(id, store, category, overrides = {}) {
  return { id, title: 'Shared Game', gameSlug: slug, store, category,
    productId: store === 'steam' ? '123' : 'shared-game', storeUrl: stores[store],
    start: '2026-12-03T12:00:00Z', end: '2026-12-12T12:00:00Z', verifiedAt: now.toISOString(), ...overrides };
}

function renderPages(events, store = null) {
  const catalog = { events, stores: Object.fromEntries(Object.keys(stores).map(key =>
    [key, { ok: true, checkedAt: now.toISOString() }])) };
  const before = structuredClone(catalog);
  const board = renderHome(catalog, now, origin, store);
  const archive = renderArchive(catalog, now, origin, 'trial', 'steam');
  const detail = renderGame(catalog, now, origin, slug);
  assert.deepEqual(catalog, before, 'rendering must not reorder or modify the stored campaigns');
  assert.ok(detail.includes('rel="canonical" href="' + origin + path + '"'));
  return { board, archive, detail };
}

function statusLink(page, event) {
  const id = event.id.replaceAll('&', '&amp;');
  const row = page.split('<li id="offer-' + id + '">')[1]?.split('</li>')[0];
  assert.ok(row, 'missing status row for ' + event.id);
  return row.match(/<a href="([^"]+)"/)?.[1];
}

function assertHistoryLink(page, detail, event, state) {
  assert.equal(statusLink(page, event), path + '#history-' + encodeURIComponent(event.id));
  const target = 'id="history-' + event.id.replaceAll('&', '&amp;') + '"';
  assert.equal(detail.split(target).length - 1, 1, 'fragment must resolve to exactly one target');
  const timeline = detail.match(/<section class="offer-section timeline"[\s\S]*?<\/section>/)?.[0];
  const item = [...timeline.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/g)].find(([, attrs]) => attrs.includes(target));
  assert.ok(item, 'target must be a campaign row in the history');
  assert.match(item[1], /\btabindex="-1"/);
  assert.ok(item[2].includes('state-' + state), 'target must describe the clicked campaign state');
}

test('Epic pending and upcoming rows lead to their exact histories while the live Steam trial leads to the hero', () => {
  const pending = offer('pending/Epic & 25%', 'epic', 'keep', { unconfirmedAt: now.toISOString() });
  const upcoming = offer('next-epic', 'epic', 'keep', { start: '2026-12-07T12:00:00Z' });
  const live = offer('steam-trial', 'steam', 'trial');
  const { board, archive, detail } = renderPages([upcoming, live, pending], 'epic');
  assert.equal(statusLink(archive, live), path);
  assert.equal((detail.match(/data-offer-action="play"/g) || []).length, 1);
  assert.doesNotMatch(detail, /data-offer-action="claim"/);
  assertHistoryLink(board, detail, pending, 'unconfirmed');
  assertHistoryLink(board, detail, upcoming, 'upcoming');
});

test('a pending or upcoming campaign presented in the hero keeps its direct link despite older history', () => {
  const ended = offer('old-epic', 'epic', 'keep', { start: '2026-11-01T12:00:00Z', end: '2026-11-08T12:00:00Z' });
  for (const [event, label] of [
    [offer('pending', 'epic', 'keep', { unconfirmedAt: now.toISOString() }), 'Awaiting store confirmation'],
    [offer('upcoming', 'epic', 'keep', { start: '2026-12-07T12:00:00Z' }), 'Announced']
  ]) {
    const { board, detail } = renderPages([ended, event], 'epic');
    assert.equal(statusLink(board, event), path);
    assert.ok(detail.includes('<div class="availability"><strong>' + label + '</strong>'));
    assert.doesNotMatch(detail, /data-offer-action="(?:play|claim)"/);
  }
});

test('only the earliest of two upcoming editions links directly to the hero', () => {
  const early = offer('earliest', 'gog', 'keep', { start: '2026-12-05T12:00:00Z' });
  const later = offer('later', 'epic', 'keep', { start: '2026-12-06T12:00:00Z' });
  const { board, detail } = renderPages([later, early]);
  assert.equal(statusLink(board, early), path);
  assert.match(detail, /<div class="availability">[\s\S]*?<\/time> on GOG\.<\/p>/);
  assert.doesNotMatch(detail, /data-offer-action="(?:play|claim)"/);
  assertHistoryLink(board, detail, later, 'upcoming');
});

test('all live trials displayed in the hero retain direct links from the trial archive', () => {
  const weekend = offer('weekend', 'steam', 'trial');
  const friendPass = offer('friend-pass', 'steam', 'trial', { verificationMethod: 'publisher',
    sourceUrl: 'https://publisher.example/access', end: '2026-12-09T12:00:00Z' });
  const { archive, detail } = renderPages([weekend, friendPass]);
  for (const event of [weekend, friendPass]) {
    assert.equal(statusLink(archive, event), path);
    assert.ok(detail.includes('id="offer-' + event.id + '" data-event-id="' + event.id + '"'));
  }
  assert.equal((detail.match(/data-offer-action="play"/g) || []).length, 2);
  assert.doesNotMatch(detail, /data-offer-action="claim"/);
});
