import test from 'node:test';
import assert from 'node:assert/strict';
import { renderGame } from '../src/render.mjs';

const now = new Date('2026-12-04T00:00:00Z');
const origin = 'https://dropweek.example';
const epicURL = slug => 'https://store.epicgames.com/en-US/p/' + slug;
function event(id, productId, storeUrl, day, platforms, store = 'epic') {
  const checked = `2026-12-0${day}T12:00:00Z`;
  return { id, store, productId, storeUrl, sourceUrl: storeUrl, gameSlug: 'example', title: 'Example',
    category: 'keep', start: checked, end: '2026-12-05T12:00:00Z', verifiedAt: checked,
    facts: platforms === null ? null : { platforms, playModes: ['single-player'], sourceUrl: storeUrl, observedAt: checked } };
}
const render = events => renderGame({ events }, now, origin, 'example');
const blocks = html => [...html.matchAll(/<div class="version-facts">([\s\S]*?)<\/dl>/g)].map(match => match[1]);

test('stable product identity deduplicates renamed official URLs and keeps the newest facts', () => {
  const old = event('old', 'stable-namespace', epicURL('old-name'), 1, ['macos']);
  const current = event('current', 'stable-namespace', epicURL('new-name'), 3, ['windows']);
  for (const events of [[old, current], [current, old]]) {
    const html = render(events);
    assert.equal(blocks(html).length, 1);
    assert.match(blocks(html)[0], /Epic Games Store version/);
    assert.match(blocks(html)[0], /<dd>Windows<\/dd>/);
    assert.doesNotMatch(blocks(html)[0], /macOS/);
    assert.match(html, /href="https:\/\/store.epicgames.com\/en-US\/p\/new-name"[^>]*>.*Official game details/);
  }
});

test('new empty facts suppress older facts even after the same product URL changes', () => {
  const old = event('old', 'stable-namespace', epicURL('old-name'), 1, ['macos']);
  const current = event('current', 'stable-namespace', epicURL('new-name'), 3, null);
  const html = render([old, current]);
  assert.equal(blocks(html).length, 0);
  assert.doesNotMatch(html, /Operating systems|macOS/);
  assert.match(html, /data-offer-action="claim"/);
});

test('same official URL joins a URL identity to a namespace, including canonical URL variants', () => {
  const oldURL = epicURL('example');
  const newURL = 'https://store.epicgames.com/p/example?lang=en-US';
  const old = event('old', oldURL, oldURL, 1, ['macos']);
  const current = event('current', 'stable-namespace', newURL, 3, ['windows']);
  const html = render([old, current]);
  assert.equal(blocks(html).length, 1);
  assert.match(blocks(html)[0], /<dd>Windows<\/dd>/);
  assert.doesNotMatch(blocks(html)[0], /macOS/);
  assert.equal(blocks(render([old, { ...current, facts: null }])).length, 0);
});

test('URL-to-namespace migration and a later renamed URL form one version through the shared identity', () => {
  const oldURL = epicURL('old-name');
  const legacy = event('legacy', oldURL, oldURL, 1, ['macos']);
  const bridge = event('bridge', 'stable-namespace', oldURL, 2, ['linux']);
  const latest = event('latest', 'stable-namespace', epicURL('new-name'), 3, ['windows']);
  for (const events of [[legacy, bridge, latest], [latest, legacy, bridge]]) {
    const html = render(events);
    assert.equal(blocks(html).length, 1);
    assert.match(blocks(html)[0], /<dd>Windows<\/dd>/);
    assert.doesNotMatch(blocks(html)[0], /macOS|Linux/);
  }
  assert.equal(blocks(render([legacy, bridge, { ...latest, facts: null }])).length, 0);
});

test('identical product IDs or URL slugs in different stores never merge their facts', () => {
  const epic = event('epic', '123', epicURL('example'), 3, ['windows']);
  const gog = event('gog', '123', 'https://www.gog.com/en/game/example', 2, ['linux'], 'gog');
  const steam = event('steam', '123', 'https://store.steampowered.com/app/123/', 1, ['macos'], 'steam');
  const details = blocks(render([epic, gog, steam]));
  assert.equal(details.length, 3);
  assert.match(details.find(block => block.includes('Epic Games Store version')), /<dd>Windows<\/dd>/);
  assert.match(details.find(block => block.includes('GOG version')), /<dd>Linux<\/dd>/);
  assert.match(details.find(block => block.includes('Steam version')), /<dd>macOS<\/dd>/);
  const cleared = blocks(render([{ ...epic, facts: null }, gog, steam]));
  assert.equal(cleared.length, 2);
  assert.ok(cleared.every(block => !block.includes('Epic Games Store version')));
});

test('a new campaign without a metadata capture retains earlier facts without renewing their evidence or eligibility', () => {
  const old = event('old', 'stable-namespace', epicURL('example'), 1, ['macos']);
  old.end = '2026-12-02T00:00:00Z';
  const latest = event('latest', 'stable-namespace', epicURL('example'), 3, null);
  delete latest.facts;
  const before = structuredClone([old, latest]);
  const html = render([old, latest]);
  assert.equal(blocks(html).length, 1);
  assert.match(blocks(html)[0], /<dd>macOS<\/dd>/);
  assert.match(html, /id="offer-latest"/);
  assert.doesNotMatch(html, /id="offer-old"/);
  assert.deepEqual([old, latest], before);
  assert.equal(old.facts.observedAt, '2026-12-01T12:00:00Z');

  const unconfirmed = render([old, { ...latest, unconfirmedAt: latest.verifiedAt }]);
  assert.match(blocks(unconfirmed)[0], /<dd>macOS<\/dd>/);
  assert.doesNotMatch(unconfirmed, /data-offer-action="claim"/);
});

test('a capture-free identity bridge still joins older facts after URL migration and rename', () => {
  const oldURL = epicURL('old-name');
  const legacy = event('legacy', oldURL, oldURL, 1, ['macos']);
  const bridge = event('bridge', 'stable-namespace', oldURL, 2, null);
  const latest = event('latest', 'stable-namespace', epicURL('new-name'), 3, null);
  delete bridge.facts;
  delete latest.facts;
  const html = render([latest, legacy, bridge]);
  assert.equal(blocks(html).length, 1);
  assert.match(blocks(html)[0], /<dd>macOS<\/dd>/);
});

test('explicit null, undefined and invalid captures still suppress older same-product facts', () => {
  const old = event('old', 'stable-namespace', epicURL('old-name'), 1, ['macos']);
  for (const facts of [null, undefined, {}, { platforms: ['android'], playModes: [] },
    { platforms: ['windows'], sourceUrl: 'https://unrelated.example/game', observedAt: '2026-12-03T12:00:00Z' }]) {
    const latest = { ...event('latest', 'stable-namespace', epicURL('new-name'), 3, null), facts };
    assert.equal(blocks(render([old, latest])).length, 0);
  }
});
