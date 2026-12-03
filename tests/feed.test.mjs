import assert from 'node:assert/strict';
import test from 'node:test';
import { giveawayFeed } from '../src/feed.mjs';

const now = new Date('2026-12-03T12:00:00Z');
const origin = 'https://example.test';
const base = { title: 'Bread & Fred', category: 'keep', verifiedAt: now.toISOString(),
  start: '2026-12-01T00:00:00Z', end: '2026-12-05T00:00:00Z' };
const steam = { ...base, id: 'steam-promo', appid: 10, storeUrl: 'https://store.steampowered.com/app/10/' };
const epic = { ...base, id: 'epic-promo', store: 'epic', productId: 'bread', storeUrl: 'https://store.epicgames.com/en-US/p/bread-and-fred' };
const gog = { ...base, id: 'gog-promo', title: 'Another game', store: 'gog', productId: '99', storeUrl:'https://www.gog.com/en/game/another_game' };

test('each store offer links to its game, with its own stable promotion ID and store name', () => {
  const catalog = { events: [steam, epic, gog] };
  const xml = giveawayFeed(catalog, now, origin);
  assert.equal(xml.match(/<item>/g).length, 3);
  assert.equal(xml.match(/<link>https:\/\/example.test\/game\/bread-and-fred\/<\/link>/g).length, 2);
  for (const id of ['steam-promo', 'epic-promo', 'gog-promo']) assert.ok(xml.includes('#offer-' + id + '</guid>'));
  assert.match(xml, /<title>Bread &amp; Fred<\/title>/);
  assert.match(xml, /<category>GOG<\/category>/);
  assert.match(xml, /<category>Epic Games Store<\/category>/);
  assert.match(xml, /href="https:\/\/example.test\/giveaways.xml" rel="self"/);
  const filtered = giveawayFeed(catalog, now, origin, ' EPIC ');
  assert.equal(filtered.match(/<item>/g).length, 1);
  assert.match(filtered, /href="https:\/\/example.test\/giveaways.xml\?store=epic" rel="self"/);
  assert.ok(filtered.includes('#offer-epic-promo</guid>'));
  assert.equal(giveawayFeed(catalog, now, origin, 'invalid'), xml);
});

test('store subscriptions open their matching storefront page even when the feed is empty', () => {
  const channelLink = feed => feed.match(/<channel>[\s\S]*?<link>(.*?)<\/link>/)[1];
  for (const events of [[steam, epic, gog], []]) {
    const catalog = { events };
    assert.equal(channelLink(giveawayFeed(catalog, now, origin)), origin + '/');
    for (const store of ['steam', 'epic', 'gog']) {
      for (const filter of [store, ' ' + store.toUpperCase() + ' ']) {
        const feed = giveawayFeed(catalog, now, origin, filter);
        assert.equal(channelLink(feed), origin + '/' + store + '/', filter);
        assert.ok(feed.includes('href="' + origin + '/giveaways.xml?store=' + store + '" rel="self"'));
        const itemLinks = [...feed.matchAll(/<item>[\s\S]*?<link>(.*?)<\/link>/g)].map(match => match[1]);
        assert.deepEqual(itemLinks, events.length
          ? [origin + '/game/' + (store === 'gog' ? 'another-game' : 'bread-and-fred') + '/']
          : [], 'channel navigation must not change item destinations or invent an empty-feed item');
      }
    }
  }
});

test('RSS suppresses stale claims, unsafe store links, trials and unverified announcements', () => {
  const catalog = { events: [
    { ...gog, storeUrl: 'https://example.test/en/game/another_game' },
    { ...epic, announcedOnly: true }, { ...epic, unconfirmedAt: now.toISOString() },
    { ...steam, category: 'trial' }, { ...steam, verifiedAt: '2026-12-01T00:00:00Z' }
  ] };
  assert.doesNotMatch(giveawayFeed(catalog, now, origin), /<item>/);
});
