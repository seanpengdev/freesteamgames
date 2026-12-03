import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarFor, statusOf } from '../src/events.mjs';

const game = {
  id: 'example-2026-03', category: 'keep', title: 'A game',
  start: '2026-03-07T18:00:00Z', end: '2026-03-09T17:00:00Z',
  storeUrl: 'https://store.steampowered.com/app/123/', verifiedAt: '2026-03-07T18:15:00Z'
};

test('active windows include the start instant and exclude the deadline', () => {
  assert.equal(statusOf(game, '2026-03-07T17:59:59.999Z'), 'upcoming');
  assert.equal(statusOf(game, game.start), 'active');
  assert.equal(statusOf(game, '2026-03-09T09:59:59-07:00'), 'active');
  assert.equal(statusOf(game, game.end), 'ended');
  const unconfirmed = { ...game, unconfirmedAt: '2026-03-08T12:00:00Z' };
  assert.equal(statusOf(unconfirmed, '2026-03-08T13:00:00Z'), 'unconfirmed');
  assert.equal(statusOf(unconfirmed, game.end), 'ended');
});

test('a store announcement needs live confirmation once its window opens', () => {
  const announced = { ...game, announcedOnly: true };
  assert.equal(statusOf(announced, '2026-03-07T17:59:59Z'), 'upcoming');
  assert.equal(statusOf(announced, game.start), 'unconfirmed');
  assert.equal(statusOf(announced, game.end), 'ended');
  const withdrawn = { ...announced, unconfirmedAt: '2026-03-07T14:00:00Z' };
  assert.equal(statusOf(withdrawn, '2026-03-07T15:00:00Z'), 'unconfirmed');
});

test('date-only start and end follow Pacific days through spring DST', () => {
  const offer = { ...game, start: '2026-03-07', end: null, endDate: '2026-03-08' };
  assert.equal(statusOf(offer, '2026-03-07T07:59:59Z'), 'upcoming');
  assert.equal(statusOf(offer, '2026-03-07T08:00:00Z'), 'active');
  assert.equal(statusOf(offer, '2026-03-08T07:59:59Z'), 'active');
  assert.equal(statusOf(offer, '2026-03-08T08:00:00Z'), 'unconfirmed');
  assert.equal(statusOf(offer, '2026-03-09T06:59:59Z'), 'unconfirmed');
  assert.equal(statusOf(offer, '2026-03-09T07:00:00Z'), 'ended');
});

test('a date-only deadline covers the repeated fall hour before archiving', () => {
  const offer = { ...game, end: '2026-11-01' };
  assert.equal(statusOf(offer, '2026-11-01T08:30:00Z'), 'unconfirmed');
  assert.equal(statusOf(offer, '2026-11-01T09:30:00Z'), 'unconfirmed');
  assert.equal(statusOf(offer, '2026-11-02T07:59:59Z'), 'unconfirmed');
  assert.equal(statusOf(offer, '2026-11-02T08:00:00Z'), 'ended');
});

test('an open-ended offer needs evidence less than 24 hours old', () => {
  const offer = { ...game, end: null };
  assert.equal(statusOf(offer, '2026-03-08T18:14:59Z'), 'active');
  assert.equal(statusOf(offer, '2026-03-08T18:15:00Z'), 'unconfirmed');
  assert.equal(statusOf({ ...offer, verifiedAt: null }, game.verifiedAt), 'unconfirmed');
  assert.equal(statusOf({ ...offer, endDate: '2026-02-30' }, game.verifiedAt), 'unconfirmed');
  assert.equal(statusOf({ ...offer, end: '2026-03-10T10:00:00' }, game.verifiedAt), 'unconfirmed');
  assert.equal(statusOf({ ...offer, start: 'unannounced' }, game.verifiedAt), 'unconfirmed');
});

test('timed ICS exports a UTC claim deadline with a one-hour display alarm', () => {
  const file = calendarFor({ ...game, end: '2026-03-09T10:00:00-07:00' });
  assert.match(file, /\r\nDTSTART:20260309T170000Z\r\n/);
  assert.match(file, /\r\nDTSTAMP:20260307T181500Z\r\n/);
  assert.match(file, /\r\nUID:example-2026-03@dropweek\r\n/);
  assert.match(file, /\r\nBEGIN:VALARM\r\nTRIGGER:-PT1H\r\nACTION:DISPLAY\r\n/);
  assert.match(file, /\r\nURL:https:\/\/store\.steampowered\.com\/app\/123\/\r\n/);
  assert.ok(file.endsWith('END:VCALENDAR\r\n'));
});

test('all-day ICS preserves the published date in every timezone', () => {
  const offer = { ...game, end: null, endDate: '2026-03-08' };
  const file = calendarFor(offer);
  assert.match(file, /DTSTART;VALUE=DATE:20260308\r\n/);
  assert.doesNotMatch(file, /VALARM|DTSTART:|DTEND:/);
  assert.equal(calendarFor({ ...offer, endDate: null }), null);
  assert.equal(calendarFor({ ...offer, endDate: '2026-04-31' }), null);
});

test('Epic and GOG calendar deadlines carry the matching official claim URL', () => {
  for (const [store, name, url] of [
    ['epic', 'Epic Games Store', 'https://store.epicgames.com/en-US/p/example'],
    ['gog', 'GOG', 'https://www.gog.com/en/#giveaway']
  ]) {
    const file = calendarFor({ ...game, store, storeUrl: url });
    assert.ok(file.includes('SUMMARY:' + name + ' claim deadline'));
    assert.ok(file.includes('URL:' + url + '\r\n'));
    assert.doesNotMatch(calendarFor({ ...game, store, storeUrl: 'https://example.org/game' }), /\r\nURL:/);
  }
});

test('calendar TEXT escaping and line folding preserve UTF-8 characters', () => {
  const title = 'Woods, river; cave\\tunnel\r\n' + '迷宮🎮'.repeat(17);
  const file = calendarFor({ ...game, title });
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75);
  assert.ok(file.includes('\r\n '));
  assert.equal(file.replaceAll('\r\n', '').includes('\n'), false);
  const unfolded = file.replaceAll('\r\n ', '');
  const summary = unfolded.split('\r\n').find(line => line.startsWith('SUMMARY:'));
  assert.equal(summary, 'SUMMARY:Steam claim deadline — Woods\\, river\\; cave\\\\tunnel\\n' + '迷宮🎮'.repeat(17));
});
