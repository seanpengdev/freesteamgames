import epic from '../data/history-epic.json' with { type: 'json' };
import otherStores from '../data/history-steam-gog.json' with { type: 'json' };
import { claimUrl, storeOf } from './games.mjs';

export const HISTORICAL_OFFERS = [...epic, ...otherStores];

function campaignKey(event) {
  // A GOG banner identifies where to claim, not which game the campaign owns.
  const url = claimUrl({ ...event, claimUrl: undefined });
  if (!url) return '';
  const product = new URL(url).pathname.match(/\/(?:app|p|game)\/([^/]+)/)?.[1];
  const rawEnd = event.end || event.endDate;
  const time = Date.parse(rawEnd);
  if (!Number.isFinite(time)) return '';
  // Equal instants can have different offsets or fractional-second spellings.
  // A date without an hour remains a different precision, never a guessed time.
  const end = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? 'date:' + rawEnd : 'instant:' + time;
  return product ? [storeOf(event), event.category, product.toLowerCase(), end].join(':') : '';
}

// Historical research augments public reads. It never writes to the live
// catalogue or renews a store check, and saved campaigns take precedence.
export function withHistoricalOffers(catalog, history = HISTORICAL_OFFERS) {
  const events = [...(catalog.events || [])];
  const ids = new Set(events.map(event => event.id));
  const campaigns = new Set(events.map(campaignKey).filter(Boolean));
  for (const event of history) {
    const key = campaignKey(event);
    if (ids.has(event.id) || (key && campaigns.has(key))) continue;
    events.push(event);
    ids.add(event.id);
    if (key) campaigns.add(key);
  }
  return { ...catalog, events };
}
