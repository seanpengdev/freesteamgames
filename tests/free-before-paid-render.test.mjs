import assert from 'node:assert/strict';
import test from 'node:test';
import { giveawayFeed } from '../src/feed.mjs';
import { renderArchive, renderGame, renderHome, renderVerification } from '../src/render.mjs';

const origin = 'https://example.test';
const now = new Date('2026-12-04T12:00:00Z');
const offer = {
  id: 'steam-before-paid-apocalypse', store: 'steam', appid: 4901850,
  title: 'I Missed the Apocalypse', gameSlug: 'i-missed-the-apocalypse',
  category: 'keep', offerType: 'free-before-paid', verificationMethod: 'publisher',
  start: '2026-12-01', end: null, endDate: '2027-01-12', deadlineTimezone: 'unannounced',
  verifiedAt: now.toISOString(), storeUrl: 'https://store.steampowered.com/app/4901850/',
  sourceUrl: 'https://store.steampowered.com/news/app/4901850/',
  claimInstructions: 'Select Play Game & check your library before January 12. A wishlist entry does not qualify.'
};
const catalog = event => ({ events: [event], checkedAt: now.toISOString() });
const game = (event, when = now) => renderGame(catalog(event), when, origin, event.gameSlug);
const transitionDate = /Goes paid <time datetime="2027-01-12">Jan 12, 2027<\/time> · Time unannounced/;

test('the home card and detail hero distinguish the upcoming price change without pricing it or inventing a final hour', () => {
  // A stray old price cannot turn a free-before-paid title into a discounted giveaway.
  const event = { ...offer, originalPrice: '$9.99' };
  const home = renderHome(catalog(event), now, origin);
  const detail = game(event);
  for (const html of [home, detail]) {
    assert.match(html, /class="price">Free before paid<\/span>/);
    assert.match(html, transitionDate);
    assert.match(html, /href="https:\/\/store\.steampowered\.com\/app\/4901850\/" data-offer-action="claim"/);
    assert.doesNotMatch(html, /data-countdown=|Claim by|100%|\$9\.99|2027-01-12T/);
  }
  assert.match(home, /<h1>FREE GAME <em>TO KEEP<\/em><\/h1>/);
  assert.match(home, /Find free games and giveaways on Steam, the Epic Games Store, and GOG\. Claim a game before its free offer ends, and it’s yours to keep\./);
  assert.doesNotMatch(home, /A wishlist entry/);
  assert.doesNotMatch(home, /Add it to your library before the paid transition/);
  assert.match(detail, /Add it to your library before the paid transition to keep it\./);
  assert.match(detail, /<title>I Missed the Apocalypse Free Before Paid on Steam/);
  assert.match(detail, /<\/svg>Free before paid<\/p><h1>I Missed the Apocalypse<\/h1>/);
  assert.match(detail, /data-access-instructions>Select Play Game &amp; check your library before January 12\. A wishlist entry does not qualify\./);
  assert.ok(detail.includes('href="' + offer.sourceUrl + '"'));
  assert.doesNotMatch(detail, /You can install it later|<s>/);
});

test('on stale evidence or an uncertain transition date, retain the history and source without actionable instructions', () => {
  for (const [event, when] of [
    [offer, new Date(+now + 86_400_000)],
    [{ ...offer, verifiedAt: '2027-01-12T00:00:00Z' }, new Date('2027-01-12T01:00:00Z')],
    [{ ...offer, claimUrl: 'https://store.steampowered.com/app/999/' }, now]
  ]) {
    const detail = game(event, when);
    assert.match(detail, /Awaiting confirmation/);
    assert.match(detail, /<title>I Missed the Apocalypse Free Before Paid Status &amp; History/);
    assert.match(detail, /<meta name="description" content="We can’t currently confirm [^"]+Free Before Paid offer on Steam\. The publisher scheduled the price change for Jan 12, 2027\."/);
    assert.match(detail, /<\/svg>Free before paid<\/p><h1>I Missed the Apocalypse<\/h1>/);
    assert.ok(detail.includes('href="' + offer.sourceUrl + '"'));
    assert.doesNotMatch(detail, /data-claim-guide=|data-offer-action="claim"|data-countdown=|A wishlist entry/);
    assert.doesNotMatch(giveawayFeed(catalog(event), when, origin), /<item>/);
  }
  const after = new Date('2027-01-15T08:00:00Z');
  const archive = renderArchive(catalog(offer), after, origin, 'keep');
  const endedDetail = game(offer, after);
  assert.match(endedDetail, /<title>I Missed the Apocalypse Free Before Paid Offer History/);
  assert.match(endedDetail, /<meta name="description" content="Review the terms of [^"]+Free Before Paid offer on Steam\. The publisher scheduled the price change for Jan 12, 2027\."/);
  assert.match(endedDetail, /<\/svg>Free before paid<\/p><h1>I Missed the Apocalypse<\/h1>/);
  assert.match(archive, /Steam · Free before paid/);
  for (const html of [archive, endedDetail]) {
    assert.match(html, /Scheduled price change <time datetime="2027-01-12">Jan 12, 2027<\/time>/);
    assert.doesNotMatch(html, /data-offer-action="claim"|2027-01-12T/);
  }
});

test('RSS includes the subtype, publisher conditions and announced date for both global and store feeds', () => {
  for (const event of [offer, { ...offer, claimInstructions: undefined, accessInstructions: offer.claimInstructions }]) {
    assert.match(game(event), /data-access-instructions>Select Play Game/);
    for (const filter of ['', 'steam']) {
      const rss = giveawayFeed(catalog(event), now, origin, filter);
      assert.match(rss, /<category>Steam<\/category>/);
      assert.match(rss, /<category>Free before paid<\/category>/);
      assert.match(rss, /Free before paid on Steam in the US\. Goes paid Jan 12, 2027 \(exact time unannounced\)\./);
      assert.match(rss, /Select Play Game &amp;amp; check your library before January 12\. A wishlist entry does not qualify\./);
      assert.doesNotMatch(rss, /normally paid|Claim by|100%/);
    }
  }
  assert.doesNotMatch(giveawayFeed(catalog(offer), now, origin, 'epic'), /<item>/);
  assert.match(renderVerification(origin), /existing players can keep the full game/);
});
