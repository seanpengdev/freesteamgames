import { claimUrl, STORE_NAMES, storeOf } from './games.mjs';

const pacificDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'
});
const dayLength = 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

function dateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? value : null;
}

function instant(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ||
      !dateOnly(value.slice(0, 10))) return NaN;
  return Date.parse(value);
}

export function isFreeBeforePaid(event) {
  return event.category === 'keep' && event.offerType === 'free-before-paid';
}

// These bounds are an internal uncertainty window, never a published deadline.
// If the publisher gives no time zone, stop authorizing claims as soon as that
// calendar day could have begun anywhere, and retain uncertainty until it has
// ended everywhere. An actual later review can supply a precise official end.
export function unannouncedTimezoneDeadline(event) {
  if (event.deadlineTimezone !== 'unannounced' || Number.isFinite(instant(event.end))) return null;
  const day = dateOnly(event.endDate) || dateOnly(event.end);
  if (!day) return null;
  const midnight = Date.parse(day + 'T00:00:00Z');
  return { uncertainAt: midnight - 14 * 3_600_000, endedAt: midnight + 36 * 3_600_000 };
}

export function recentlyVerified(event, now = new Date()) {
  if (event.historical) return false;
  const age = new Date(now).getTime() - instant(event.verifiedAt);
  return age >= 0 && age < dayLength;
}

// Describes the existing evidence window without renewing or certifying it.
// Expired evidence retains its original deadline; invalid/future evidence has none.
export function verificationExpiresAt(event, now = new Date()) {
  if (!(now instanceof Date) && typeof now !== 'string' && typeof now !== 'number') return null;
  const time = new Date(now).getTime();
  const verified = instant(event?.verifiedAt);
  if (!Number.isFinite(time) || !Number.isFinite(verified) || verified > time) return null;
  return new Date(verified + dayLength).toISOString();
}

export function statusOf(event, now = new Date()) {
  const time = new Date(now).getTime();
  if (!Number.isFinite(time)) return 'unconfirmed';
  // Retrospective records document ended offers; they are never live evidence.
  if (event.historical) return 'ended';
  const endsAt = instant(event.end);
  const endDay = dateOnly(event.endDate) || dateOnly(event.end);
  const uncertainDeadline = unannouncedTimezoneDeadline(event);
  const parts = Object.fromEntries(pacificDate.formatToParts(time).map(({ type, value }) => [type, value]));
  const today = parts.year + '-' + parts.month + '-' + parts.day;

  if (Number.isFinite(endsAt)) {
    if (time >= endsAt) return 'ended';
  } else if (uncertainDeadline) {
    if (time >= uncertainDeadline.endedAt) return 'ended';
    if (time >= uncertainDeadline.uncertainAt) return 'unconfirmed';
  } else if (endDay) {
    if (today > endDay) return 'ended';
    // A publisher's calendar date provides no reliable last hour to play or claim.
    if (today === endDay) return 'unconfirmed';
  } else if (event.end || event.endDate) {
    return 'unconfirmed';
  }

  const startDay = dateOnly(event.start);
  const startsAt = instant(event.start);
  if (event.unconfirmedAt) return 'unconfirmed';
  if ((startDay && today < startDay) || (Number.isFinite(startsAt) && time < startsAt)) return 'upcoming';
  if (event.start && !startDay && !Number.isFinite(startsAt)) return 'unconfirmed';
  // Recheck the live price before advertising a previously announced promotion.
  if (event.announcedOnly) return 'unconfirmed';
  if (Number.isFinite(endsAt) || endDay) return 'active';

  return recentlyVerified(event, now) ? 'active' : 'unconfirmed';
}

// Present one direct Steam keep entrance while preserving independently dated
// publisher records in the catalogue, history and manual-review report. Trials
// remain separate: a Friend Pass need not have the same terms as a free weekend.
export function preferSteamKeepOffers(events, now = new Date()) {
  const product = event => {
    if (storeOf(event) !== 'steam') return null;
    const url = claimUrl(event);
    return url ? new URL(url).pathname.match(/^\/app\/([1-9]\d*)(?:\/|$)/)?.[1] : null;
  };
  const official = new Set(events.filter(event => event.category === 'keep' && event.verificationMethod !== 'publisher' &&
    statusOf(event,now) === 'active' && recentlyVerified(event,now)).map(product).filter(Boolean));
  return events.filter(event => event.category !== 'keep' || event.verificationMethod !== 'publisher' ||
    !['active','unconfirmed'].includes(statusOf(event,now)) || !official.has(product(event)));
}

function calendarText(value) {
  return String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, '\\$&');
}

function calendarUTC(time) {
  return new Date(time).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function foldLine(line) {
  if (encoder.encode(line).length <= 75) return line;
  let output = '';
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      output += '\r\n ';
      bytes = 1;
    }
    output += character;
    bytes += size;
  }
  return output;
}

export function calendarFor(event) {
  const endsAt = instant(event.end);
  const timed = Number.isFinite(endsAt);
  const endDay = dateOnly(event.endDate) || dateOnly(event.end);
  if (!timed && !endDay) return null;
  const verified = instant(event.verifiedAt);
  const store = STORE_NAMES[storeOf(event)];
  if (!store) return null;
  const label = store + (isFreeBeforePaid(event) ? ' paid transition' : event.category === 'keep' ? ' claim deadline' : ' trial ends');
  const title = label + ' — ' + event.title;
  const description = timed ? title : title + '. The publisher announced the date only.';
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Games ToKeep//Game Deadlines//EN',
    'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:' + calendarText(event.id) + '@dropweek',
    'DTSTAMP:' + calendarUTC(Number.isFinite(verified) ? verified : Date.now()),
    timed ? 'DTSTART:' + calendarUTC(endsAt) : 'DTSTART;VALUE=DATE:' + endDay.replace(/-/g, ''),
    'SUMMARY:' + calendarText(title), 'DESCRIPTION:' + calendarText(description), 'TRANSP:TRANSPARENT'
  ];
  // RFC 5545 implicitly makes a date-only event one day, and a timed event a point in time.
  const url = claimUrl(event);
  if (url) lines.push('URL:' + url);
  if (timed) {
    lines.push('BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:' + calendarText(title), 'END:VALARM');
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}
