import test from 'node:test';
import assert from 'node:assert/strict';
import {renderGame,renderHome} from '../src/render.mjs';

const now = new Date('2026-12-04T00:00:00Z');
const event = {id:'epic-current',store:'epic',productId:'ca2e8ee2cacc4b69abd275a50422b010',
  gameSlug:'strange-antiquities',title:'Strange Antiquities',category:'keep',
  storeUrl:'https://store.epicgames.com/en-US/p/strange-antiquities-e37660',
  start:'2026-12-03T16:00:00Z',end:'2026-12-10T16:00:00Z',verifiedAt:'2026-12-03T23:00:00Z'};
const snapshot = {appid:2885870,scope:'steam-purchases-all-languages',positive:3262,negative:172,total:3434,
  observedAt:'2026-12-03T17:24:02.681Z',attemptedAt:'2026-12-03T17:24:02.681Z'};
const render = (catalog,clock=now) => renderGame(catalog,clock,'https://dropweek.example','strange-antiquities');

test('an Epic giveaway attributes its independently observed aggregate to Steam with its scope, count and source', () => {
  const catalog={events:[event],playerReviews:{2885870:snapshot}};
  const before=structuredClone(catalog);const html=render(catalog);
  assert.match(html,/<h2>Steam player reviews<\/h2>/);
  assert.match(html,/95% positive/);assert.match(html,/3,434 reviews/);
  assert.match(html,/Steam purchases, all languages\. Off-topic activity excluded\./);
  assert.match(html,/datetime="2026-12-03T17:24:02.681Z"/);
  assert.match(html,/href="https:\/\/store.steampowered.com\/app\/2885870\/#app_reviews_hash"/);
  assert.match(html,/Claim on Epic/);assert.doesNotMatch(html,/Claim on Steam|AggregateRating/);
  assert.doesNotMatch(renderHome(catalog,now),/Steam player reviews|95% positive/);
  assert.deepEqual(catalog,before);
});

test('stale, future, absent and invalid review records leave an official link without stale numbers or fake zero scores', () => {
  for (const entry of [undefined,{...snapshot,observedAt:'2026-12-03T00:00:00Z'},
    {...snapshot,observedAt:'2026-12-04T00:00:01Z'}, {...snapshot,scope:'recent-english'},
    {...snapshot,appid:1607680}, {...snapshot,total:0}]) {
    const html=render({events:[event],playerReviews:{2885870:entry}});
    assert.match(html,/Read player reviews on Steam/);
    assert.doesNotMatch(html,/positive|data-review-expires|No Steam purchase reviews recorded/);
    assert.match(html,/Claim on Epic/);
  }
  const zero=render({events:[event],playerReviews:{2885870:{...snapshot,positive:0,negative:0,total:0}}});
  assert.match(zero,/No Steam purchase reviews recorded/);assert.doesNotMatch(zero,/0% positive/);
});

test('game identity conflicts never select a rating from an arbitrary Steam edition', () => {
  const other={...event,id:'steam-other',store:'steam',appid:123,productId:'123',storeUrl:'https://store.steampowered.com/app/123/'};
  const html=render({events:[event,other],playerReviews:{2885870:snapshot}});
  assert.doesNotMatch(html,/Steam player reviews|data-review-expires/);
  assert.match(html,/Claim on Epic/);assert.match(html,/Claim on Steam/);
  const unknown={...event,productId:'unknown'};
  assert.doesNotMatch(render({events:[unknown],playerReviews:{2885870:snapshot}}),/Steam player reviews/);
});

test('expired campaigns may retain fresh review context without restoring giveaway actions', () => {
  const ended={...event,end:'2026-12-03T23:00:00Z'};
  const html=render({events:[ended],playerReviews:{2885870:snapshot}});
  assert.match(html,/Giveaway ended/);assert.match(html,/95% positive/);
  assert.doesNotMatch(html,/data-offer-action="claim"/);
  const expired=render({events:[ended],playerReviews:{2885870:snapshot}},new Date('2026-12-04T17:24:02.681Z'));
  assert.doesNotMatch(expired,/95% positive|data-review-expires/);assert.match(expired,/Read player reviews on Steam/);
});
