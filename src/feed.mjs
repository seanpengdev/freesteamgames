import { isFreeBeforePaid, recentlyVerified, statusOf, preferSteamKeepOffers } from './events.mjs';
import { claimUrl, gamePath, STORE_NAMES, storeOf } from './games.mjs';
import { curatedRecommendationFor } from './recommendations.mjs';

const fullDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

function xml(value) {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function deadlineText(event) {
  const end = event.end || event.endDate;
  if (isFreeBeforePaid(event)) {
    if (!end) return 'The publisher has not announced the date of the switch to paid.';
    if (/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      return 'Goes paid ' + fullDate.format(new Date(end)) + ' (exact time unannounced).';
    }
    return 'Goes paid ' + new Date(end).toUTCString() + '.';
  }
  if (!end) return 'The store has not announced a claim deadline.';
  if (/^\d{4}-\d{2}-\d{2}$/.test(end)) return 'Claim by ' + end + ' (exact time unannounced).';
  return 'Claim by ' + new Date(end).toUTCString() + '.';
}

export function giveawayFeed(catalog, now, origin, store = '') {
  const requested = String(store ?? '').trim().toLowerCase();
  const selected = Object.hasOwn(STORE_NAMES, requested) ? requested : '';
  const offers = preferSteamKeepOffers(catalog.events,now).filter(event => event.category === 'keep' && (!selected || selected === storeOf(event))
    && claimUrl(event) && recentlyVerified(event, now) && statusOf(event, now) === 'active');
  offers.sort((a, b) => (Date.parse(b.start) || 0) - (Date.parse(a.start) || 0) || a.id.localeCompare(b.id));
  const site = xml(origin);
  const channelTitle = selected ? 'Free games to keep on ' + STORE_NAMES[selected] : 'Free games to keep';
  const self = site + '/giveaways.xml' + (selected ? '?store=' + selected : '');
  const items = offers.map(event => {
    const date = /T/.test(event.start || '') ? Date.parse(event.start) : NaN;
    const published = Number.isFinite(date) ? `<pubDate>${new Date(date).toUTCString()}</pubDate>` : '';
    const recommendation = curatedRecommendationFor(event);
    const beforePaid = isFreeBeforePaid(event);
    const instructions = beforePaid && (event.claimInstructions || event.accessInstructions);
    const description = [`${beforePaid ? 'Free before paid' : 'Free to keep'} on ${STORE_NAMES[storeOf(event)]} in the US.`,
      deadlineText(event), instructions, recommendation].filter(Boolean).join(' ');
    // Readers render item descriptions as HTML after decoding the enclosing XML.
    return `<item>
      <title>${xml(event.title)}</title>
      <link>${site}${xml(gamePath(event, catalog))}</link>
      <guid isPermaLink="false">${site}/#offer-${xml(event.id)}</guid>
      <category>${xml(STORE_NAMES[storeOf(event)])}</category>
      ${beforePaid ? '<category>Free before paid</category>' : ''}
      ${published}<description>${xml(xml(description))}</description>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
  <title>Games ToKeep · ${xml(channelTitle)}</title>
  <link>${site}/${selected ? selected + '/' : ''}</link>
  <description>Verified offers to keep PC games for free on ${selected ? STORE_NAMES[selected] : 'Steam, Epic Games Store and GOG'} in the US, including games becoming paid.</description>
  <language>en-US</language>
  <atom:link href="${self}" rel="self" type="application/rss+xml"/>
  ${items.join('\n')}
</channel></rss>\n`;
}
