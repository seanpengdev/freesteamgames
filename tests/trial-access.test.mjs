import assert from 'node:assert/strict';
import test from 'node:test';
import { renderArchive, renderGame, renderHome } from '../src/render.mjs';

const now = new Date('2026-12-04T12:00:00Z');
const origin = 'https://dropweek.example';
const synopsis = 'An independently reviewed game synopsis.';
const accessInstructions = 'Access note: select <Friend Pass> & ask "another player" to join.';
const escapedInstructions = 'Access note: select &lt;Friend Pass&gt; &amp; ask &quot;another player&quot; to join.';
const event = (overrides = {}) => ({
  id: 'publisher-trial', store: 'steam', appid: 123, productId: '123',
  gameSlug: 'trial-example', title: 'Trial example', category: 'trial',
  start: '2026-12-03T12:00:00Z', end: '2026-12-05T12:00:00Z',
  verifiedAt: '2026-12-04T11:00:00Z', verificationMethod: 'publisher',
  storeUrl: 'https://store.steampowered.com/app/123/',
  sourceUrl: 'https://publisher.example/trial', summary: synopsis,
  accessInstructions, ...overrides
});
const catalog = offer => ({ checkedAt: now.toISOString(), events: [offer] });
const detail = offer => renderGame(catalog(offer), now, origin, offer.gameSlug);

test('a current publisher trial shows escaped access instructions separately from the game synopsis', () => {
  const offer = event();
  const before = structuredClone(offer);
  const html = detail(offer);
  const note = html.match(/<p\b[^>]*\bdata-access-instructions[^>]*>(.*?)<\/p>/s);
  assert.ok(note, 'the independently reviewed access note is visible');
  assert.equal(note[1], escapedInstructions);
  assert.equal(html.includes(accessInstructions), false, 'instructions cannot insert raw HTML');
  assert.match(html, /data-offer-action="play"/);
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])['@graph'];
  const game = graph.find(item => item['@type'] === 'VideoGame');
  assert.equal(game.description, synopsis);
  assert.equal(JSON.stringify(graph).includes('Access note:'), false);
  assert.deepEqual(offer, before, 'rendering cannot renew the publisher evidence');
});

test('access instructions are absent when the offer or publisher evidence cannot authorize current trial access', () => {
  const variants = {
    keep: { category: 'keep' },
    'official store trial': { verificationMethod: 'store' },
    'legacy trial': { verificationMethod: undefined },
    'stale evidence at the 24-hour boundary': { verifiedAt: '2026-12-03T12:00:00Z' },
    'future evidence': { verifiedAt: '2026-12-04T12:00:01Z' },
    withdrawn: { unconfirmedAt: '2026-12-04T11:30:00Z' },
    upcoming: { start: '2026-12-04T13:00:00Z' },
    'ended at the deadline': { end: now.toISOString() },
    'unannounced time on the end date': { end: '2026-12-04' },
    'missing publisher URL': { sourceUrl: undefined },
    'unsafe publisher URL': { sourceUrl: 'javascript:alert(1)' },
    'insecure publisher URL': { sourceUrl: 'http://publisher.example/trial' },
    'absent instructions': { accessInstructions: undefined },
    'empty instructions': { accessInstructions: '  ' }
  };
  for (const [label, overrides] of Object.entries(variants)) {
    const html = detail(event(overrides));
    assert.doesNotMatch(html, /data-access-instructions/, label);
    assert.equal(html.includes('Access note:'), false, label);
  }
});

test('trial access instructions stay on the game detail rather than browse and archive pages', () => {
  const data = catalog(event());
  const archive = renderArchive(data, now, origin, 'trial', 'steam');
  assert.match(archive, /Trial example/);
  for (const html of [archive, renderHome(data, now, origin)]) {
    assert.doesNotMatch(html, /data-access-instructions/);
    assert.equal(html.includes('Access note:'), false);
  }
});
