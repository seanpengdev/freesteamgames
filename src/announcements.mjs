import { recentlyVerified } from './events.mjs';

const source = 'https://store.epicgames.com/en-US/free-games';
const day = 86_400_000;

function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : NaN;
}

// A reveal is scheduling information, not a game identity or a claimable offer.
export function upcomingReveals(catalog, now = new Date(), stores = ['epic']) {
  const time = new Date(now).getTime();
  const records = catalog?.announcements?.epic;
  if (!Number.isFinite(time) || !stores.includes('epic') || !Array.isArray(records)) return [];
  const reveals = new Map();
  for (const record of records) {
    if (!record || record.store !== 'epic' || record.type !== 'mystery-reveal' || record.sourceUrl !== source ||
        typeof record.id !== 'string' || !/^epic-reveal-[a-z\d]{1,64}-\d+$/.test(record.id)) continue;
    const reveal = instant(record.revealAt), verified = instant(record.verifiedAt);
    if (!(reveal > time) || !Number.isFinite(verified) || !record.id.endsWith('-' + reveal) ||
        !recentlyVerified(record, now)) continue;
    // Multiple unnamed games at one reveal time need one schedule entry, not
    // several indistinguishable game cards or an invented number of free games.
    const previous = reveals.get(reveal);
    if (previous && Date.parse(previous.verifiedAt) >= verified) continue;
    reveals.set(reveal, {id:record.id,store:'epic',type:'mystery-reveal',sourceUrl:source,
      revealAt:record.revealAt,verifiedAt:record.verifiedAt,expiresAt:new Date(Math.min(reveal,verified+day)).toISOString()});
  }
  return [...reveals.values()].sort((a,b)=>Date.parse(a.revealAt)-Date.parse(b.revealAt));
}
