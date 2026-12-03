import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHome } from '../src/render.mjs';

const now = new Date('2026-12-03T12:00:00Z');
const fresh = now.toISOString();

function offer(id, category, end, extra = {}) {
  return {
    id, title: id, category, end,
    start: '2026-12-01', verifiedAt: fresh, region: 'US',
    sourceUrl: 'https://store.steampowered.com/app/123/',
    storeUrl: 'https://store.steampowered.com/app/123/',
    ...extra
  };
}

function home(events, extra = {}) {
  return renderHome({ events, checkedAt: fresh, ...extra }, now);
}

function activeIds(html) {
  return [...html.matchAll(/data-event-id="([^"]+)"/g)].map(match => match[1]);
}

test('a publisher trial awaiting revalidation keeps its announced end and official access instructions', () => {
  const event = offer('friend-pass', 'trial', null, { endDate: '2026-12-20',
    verifiedAt: '2026-12-01T10:00:00Z', verificationMethod: 'publisher', sourceUrl: 'https://publisher.example/friend-pass' });
  const html = home([event]);
  assert.match(html, /href="https:\/\/publisher.example\/friend-pass">Publisher’s trial instructions/);
  assert.match(html, /Publisher listed this trial through <time datetime="2026-12-20"/);
  assert.doesNotMatch(html, /data-steam="play"/);
});

test('the first giveaway can be claimed immediately, with remaining giveaways ahead of trials', () => {
  const trial = offer('trial', 'trial', '2026-12-03T14:00:00Z');
  const nearby = offer('closing-soon', 'keep', '2026-12-04T10:00:00Z');
  const later = offer('closing-later', 'keep', '2026-12-08T10:00:00Z');
  const open = offer('unknown-deadline', 'keep', null);
  const html = home([trial, open, later, nearby]);

  assert.deepEqual(activeIds(html), ['closing-soon', 'closing-later', 'unknown-deadline', 'trial']);
  const featured = html.slice(html.indexOf('data-event-id="closing-soon"'), html.indexOf('data-event-id="closing-later"'));
  assert.match(featured, /Keep forever/i);
  assert.match(featured, /Claim by/i);
  assert.match(featured, /data-local[^>]*datetime="2026-12-04T10:00:00.000Z"/);
  assert.match(featured, /data-steam="claim"/);
  assert.match(featured, /href="\/calendar\/closing-soon\.ics"/);
  assert.doesNotMatch(html, /href="\/calendar\/(?:trial|unknown-deadline)\.ics"/);
});

test('a verified giveaway gap is visible before a live trial', () => {
  const trial = offer('weekend-trial', 'trial', null, { endDate: '2026-12-07' });
  const html = home([trial]);
  const message = html.indexOf('No verified Steam giveaways to claim right now.');
  assert.ok(message >= 0 && message < html.indexOf('data-event-id="weekend-trial"'));
  assert.deepEqual(activeIds(html), ['weekend-trial']);
  assert.match(html, /Play until/i);
  assert.match(html, /data-steam="play"/);
  assert.doesNotMatch(html, /data-steam="claim"|data-countdown=/);

  const failed = home([trial], { refreshFailed: true });
  assert.match(failed, /awaiting a fresh check/i);
  assert.doesNotMatch(failed, /No verified Steam giveaways to claim right now/);
  assert.deepEqual(activeIds(failed), ['weekend-trial']);
});

test('a pending giveaway cannot produce a confirmed-zero claim or a live claim link', () => {
  const today = offer('date-only-giveaway', 'keep', null, { endDate: '2026-12-03' });
  const html = home([today]);
  assert.match(html, /awaiting a fresh check/i);
  assert.doesNotMatch(html, /No verified Steam giveaways to claim right now|data-steam="claim"/);
  assert.deepEqual(activeIds(html), []);
});

test('a quiet week shows recent history without implying the old offer can be claimed', () => {
  const expired = offer('Past giveaway', 'keep', '2026-11-29T00:00:00Z', {
    start: '2026-11-27', hero: '/media/expired-banner.webp'
  });
  const html = home([expired]);
  const history = html.indexOf('id="recently-ended"');
  assert.ok(history >= 0 && html.indexOf('Past giveaway', history) > history);
  assert.deepEqual(activeIds(html), []);
  assert.doesNotMatch(html, /data-steam="(?:claim|play)"|\/calendar\/|\/media\/expired-banner\.webp/);
  assert.match(html, /href="\/archive\/"/);
});

test('the quiet state links to the latest recorded giveaway even when a trial ended more recently', () => {
  const older = offer('old-keep', 'keep', '2026-11-26T18:00:00Z');
  const last = offer('newer-keep', 'keep', '2026-11-28T18:00:00Z');
  const trial = offer('recent-trial', 'trial', '2026-11-29T18:00:00Z');
  const html = home([trial, older, last]);
  assert.match(html, /class="last-giveaway" href="\/archive\/#offer-newer-keep"/);
  assert.match(html, /href="\/giveaways\.xml"/);
  assert.doesNotMatch(html, /class="last-giveaway" href="[^"]*recent-trial/);
});

test('old individual confirmations link to Steam without presenting them as available to claim', () => {
  const old = offer('needs-recheck', 'keep', '2026-12-05T12:00:00Z', {verifiedAt: '2026-12-02T12:00:00Z'});
  const live = offer('confirmed-now', 'keep', '2026-12-07T12:00:00Z');
  const html = home([old, live]);
  assert.deepEqual(activeIds(html), ['confirmed-now']);
  assert.match(html, /id="offer-needs-recheck"/);
  assert.match(html, /Check needs-recheck on Steam/);
  assert.match(html, /href="\/giveaways\.xml"/);
  assert.doesNotMatch(html, /href="\/calendar\/needs-recheck/);
});
