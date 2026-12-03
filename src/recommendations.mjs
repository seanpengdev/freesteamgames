// These notes also serve saved offers that predate the recommendation field.
// Key by promotion so the terms of one trial never carry into a later giveaway.
const launchNotes = new Map([
  ['fallout-76-2026-12', 'Try it if you like exploring at your own pace. Set up a camp in Appalachia, then head out on quests solo or with friends.'],
  ['arkheron-2026-12', 'For squads that like PvP, the items you pick up change which abilities you can use. Download the Friend Pass on Steam to try every mode during this event.'],
  ['asleep-act-1-2026-10', 'A pick for solo horror fans who enjoy puzzles. Learning which creatures fear your flashlight is part of surviving the dark.']
]);

export function recommendationFor(event) {
  const editorial = typeof event.recommendation === 'string' && event.recommendation.trim();
  if (editorial) return editorial;
  if (launchNotes.has(event.id)) return launchNotes.get(event.id);

  const summary = typeof event.summary === 'string' ? event.summary.trim() : '';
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
