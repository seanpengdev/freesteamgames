import test from 'node:test';
import assert from 'node:assert/strict';
import { renderArchive, renderGame, renderHome } from '../src/render.mjs';

const now = new Date('2026-12-04T12:00:00.000Z');
const origin = 'https://dropweek.example';
const path = '/game/history-example/';
function fixture() {
  const old = { id: 'old-campaign', store: 'gog', productId: '15', gameSlug: 'history-example',
    title: 'History Example', category: 'keep', start: '2026-12-01T12:00:00.000Z',
    end: '2026-12-03T12:00:00.000Z', verifiedAt: '2026-12-02T12:00:00.000Z',
    storeUrl: 'https://www.gog.com/en/game/history_example', sourceUrl: 'https://www.gog.com/en/game/history_example',
    image: 'https://images.gog-statics.com/history.jpg' };
  const current = { ...old, id: 'new-campaign', start: '2026-12-04T11:00:00.000Z',
    end: '2026-12-07T12:00:00.000Z', verifiedAt: now.toISOString() };
  return { events: [old, current], stores: Object.fromEntries(['steam', 'epic', 'gog'].map(store =>
    [store, { ok: true, checkedAt: now.toISOString() }])) };
}

test('ended rows open game details without a scroll fragment from home, storefront and archive even when a newer campaign is live', () => {
  const catalog = fixture();
  const pages = [renderHome(catalog, now, origin), renderHome(catalog, now, origin, 'gog'),
    renderArchive(catalog, now, origin), renderArchive(catalog, now, origin, 'keep', 'gog')];
  for (const html of pages) {
    const row = html.match(/<article class="history-entry" id="offer-old-campaign"[\s\S]*?<\/article>/)?.[0];
    assert.ok(row, 'the past campaign remains a visible history row');
    assert.ok(row.includes('href="' + path + '"'), 'the game opens at the top instead of skipping to its history');
    assert.doesNotMatch(row, /#offer-history/);
    assert.match(row, /aria-label="View History Example game details"/);
  }
});

test('current-card navigation and canonical identity stay on the game page while its history target remains keyboard focusable', () => {
  const catalog = fixture(), before = structuredClone(catalog);
  const home = renderHome(catalog, now, origin);
  const card = home.match(/<article class="game-card[\s\S]*?<\/article>/)?.[0];
  assert.ok(card);
  assert.ok(card.includes('href="' + path + '"'));
  assert.doesNotMatch(card, /#offer-history/);
  assert.match(card, /aria-label="View giveaway details for History Example"/);
  assert.equal((card.match(/data-offer-action="claim"/g) || []).length, 1);
  const detail = renderGame(catalog, now, origin, 'history-example');
  assert.ok(detail.includes('<link rel="canonical" href="' + origin + path + '">'));
  assert.match(detail, /<h2 id="offer-history" tabindex="-1">Offer history<\/h2>/);
  assert.equal((detail.match(/data-offer-action="claim"/g) || []).length, 1);
  const timeline = detail.match(/<section class="offer-section timeline"[\s\S]*?<\/section>/)?.[0];
  assert.ok(timeline);
  assert.equal((timeline.match(/<li(?:\s[^>]*)?>/g) || []).length, 2);
  assert.match(timeline, /Available now/);
  assert.match(timeline, /state-ended/);
  assert.deepEqual(catalog, before);
});
