import { recentlyVerified, statusOf } from './events.mjs';

function xml(value) {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function deadlineText(event) {
  const end = event.end || event.endDate;
  if (!end) return 'Steam has not announced a claim deadline.';
  if (/^\d{4}-\d{2}-\d{2}$/.test(end)) return 'Claim by ' + end + ' (exact time unannounced).';
  return 'Claim by ' + new Date(end).toUTCString() + '.';
}

export function giveawayFeed(catalog, now, origin) {
  const offers = catalog.events.filter(event => event.category === 'keep' && recentlyVerified(event, now)
    && statusOf(event, now) === 'active' && Number.isSafeInteger(Number(event.appid)) && Number(event.appid) > 0);
  offers.sort((a, b) => (Date.parse(b.start) || 0) - (Date.parse(a.start) || 0) || a.id.localeCompare(b.id));
  const site = xml(origin);
  const items = offers.map(event => {
    const date = /T/.test(event.start || '') ? Date.parse(event.start) : NaN;
    const published = Number.isFinite(date) ? `<pubDate>${new Date(date).toUTCString()}</pubDate>` : '';
    return `<item>
      <title>${xml(event.title)}</title>
      <link>https://store.steampowered.com/app/${Number(event.appid)}/?cc=US</link>
      <guid isPermaLink="false">${site}/#offer-${xml(event.id)}</guid>
      ${published}<description>Free to keep on the US Steam store. ${xml(deadlineText(event))}</description>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
  <title>Dropweek · Free Steam Games to Keep</title>
  <link>${site}/</link>
  <description>Verified limited-time giveaways for normally paid games on the US Steam store.</description>
  <language>en-US</language>
  <atom:link href="${site}/giveaways.xml" rel="self" type="application/rss+xml"/>
  ${items.join('\n')}
</channel></rss>\n`;
}
