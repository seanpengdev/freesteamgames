import { gameSummaryFor } from './game-info.mjs';

// These notes also serve saved offers that predate the recommendation field.
// Key by promotion so the terms of one trial never carry into a later giveaway.
const launchNotes = new Map([
  ['fallout-76-2026-12', 'Try it if you like exploring at your own pace. Set up a camp in Appalachia, then head out on quests solo or with friends.'],
  ['arkheron-2026-12', 'For squads that like PvP, the items you pick up change which abilities you can use.'],
  ['asleep-act-1-2026-10', 'A pick for solo horror fans who enjoy puzzles. Learning how each creature responds to your flashlight is part of surviving the dark.']
]);

// Gameplay notes checked against the official product pages on 2026-12-03.
// Unlike campaign-specific launch notes, these make no claim about offer dates.
// Sources and review rationale are recorded in docs/ITERATIONS.md.
const productNotes = new Map([
  ['epic:7e95faaa77054b80828dd7d64bbeb4ff', 'For co-op players who enjoy a shared challenge: coordinate jumps and use the connection between two penguins to climb. A missed jump can pull both players down, so timing and communication matter.'],
  ['epic:ca2e8ee2cacc4b69abd275a50422b010', 'A pick for solo puzzle fans who enjoy observation and deduction. Study reference books to identify occult antiques, then decide how to use them to help or hinder the people visiting your shop.'],
  ['gog:1438770870', 'For players who enjoy dark, story-led point-and-click mysteries. Follow a psychiatrist’s investigation and switch between six characters as you piece together what happened to five patients.']
]);

export function curatedRecommendationFor(event) {
  const editorial = typeof event.recommendation === 'string' && event.recommendation.trim();
  if (editorial) return editorial;
  return launchNotes.get(event.id) || productNotes.get(event.store + ':' + event.productId) || '';
}

export function recommendationFor(event) {
  const editorial = curatedRecommendationFor(event);
  if (editorial) return editorial;

  const summary = gameSummaryFor(event).trim();
  const categories = Array.isArray(event.categories) ? event.categories : [];
  const modes = new Set(categories.map(category => typeof category === 'string' ? category : category?.description));
  let audience = '';
  if (modes.has('Online Co-op')) {
    audience = event.category === 'keep'
      ? 'Share the giveaway with your online co-op group while everyone can claim a copy.'
      : 'Try it with friends who play co-op online.';
  } else if (modes.has('Shared/Split Screen Co-op')) {
    audience = 'Pick this for a co-op game you can play on the same screen.';
  } else if (modes.has('Single-player')) {
    audience = 'A choice for your next solo session.';
  }
  return [summary, audience].filter(Boolean).join(' ');
}
