import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHome, renderGame, renderArchive } from '../src/render.mjs';
import { gameSlug } from '../src/games.mjs';

const now = new Date('2026-12-03T12:00:00Z');
const stamp = now.toISOString();
const origin = 'https://dropweek.example';
const storeChecks = Object.fromEntries(['steam', 'epic', 'gog'].map(id => [id, {ok: true, checkedAt: stamp}]));

function offer(id, store, extra = {}) {
  const urls = {steam:'https://store.steampowered.com/app/123/', epic:'https://store.epicgames.com/en-US/p/' + id, gog:'https://www.gog.com/en/game/' + id};
  return { id, productId:id, title:id, category:'keep', store, start:'2026-12-02T12:00:00Z',
    end:'2026-12-07T12:00:00Z', verifiedAt:stamp, storeUrl:urls[store], sourceUrl:urls[store], region:'US', ...extra };
}
const catalog = (events, extras = {}) => ({events,stores:storeChecks,checkedAt:stamp,...extras});

test('three-store home orders verified base games by the first cutoff and links to the store and the fixed page', () => {
  const first = offer('short', 'epic', { end:'2026-12-03T17:00:00Z', originalPrice:'$9.99' });
  const trial = offer('trial', 'steam', {category:'trial'});
  const last = offer('long', 'gog', { end:'2026-12-12T17:00:00Z', claimInstructions:'Claim via the GOG giveaway banner.' });
  const other = offer('other', 'steam');
  const html = renderHome(catalog([last, trial, other, first]),now,origin);
  assert.deepEqual([...html.matchAll(/data-event-id="([^"]+)"/g)].map(x=>x[1]), ['short','other','long']);
  assert.match(html, /<h1>FREE GAME <em>TO KEEP<\/em><\/h1>/);
  assert.match(html, /Find free games and giveaways on Steam, the Epic Games Store, and GOG\./);
  assert.match(html, /<s>\$9\.99<\/s>/);
  assert.match(html, /href="https:\/\/store.epicgames.com\/en-US\/p\/short" data-offer-action="claim"/);
  assert.doesNotMatch(html, /href="\/calendar\//);
  assert.match(html, /href="\/game\/short\/"/);
  assert.doesNotMatch(html, /Claim via the GOG giveaway banner|How to claim/);
  assert.doesNotMatch(html, /data-offer-action="play"/);
  const detail = renderGame(catalog([last, trial, other, first]),now,origin,'long');
  assert.match(detail, /Claim via the GOG giveaway banner/);
  assert.match(detail, /<h2 id="claim-heading">How to claim<\/h2>/);
  assert.match(detail, /data-claim-guide="long"/);
  assert.doesNotMatch(detail, /href="\/calendar\//);
});

test('store pages with no offers provide cross-store navigation, store feeds and a useful recent history', () => {
  const archived = offer('old', 'steam', {end:'2026-12-01T12:00:00Z'});
  const otherStore = offer('not-visible', 'epic');
  const html = renderHome(catalog([otherStore,archived]),now,origin,'steam');
  assert.match(html, /No verified Steam giveaways to claim right now/);
  assert.match(html, /href="\/steam\/" aria-current="page"/);
  assert.match(html, /href="\/epic\/"/);
  assert.match(html, /href="\/giveaways.xml\?store=steam"/);
  assert.match(html, /href="\/game\/old\/"/);
  assert.match(html, /rel="canonical" href="https:\/\/dropweek.example\/steam\/"/);
  assert.doesNotMatch(html, /not-visible|data-offer-action/);
});

test('fresh active records stay available when other stores fail and unknown status never claims a verified zero', () => {
  const active = offer('fresh','epic');
  const stale = offer('stale','gog',{verifiedAt:'2026-12-01T12:00:00Z'});
  const data = catalog([active,stale], {stores:{...storeChecks,gog:{...storeChecks.gog,ok:false}}});
  const home = renderHome(data,now,origin);
  assert.match(home, /href="https:\/\/store.epicgames.com\/en-US\/p\/fresh" data-offer-action="claim"/);
  assert.doesNotMatch(home, /data-event-id="stale"/);
  assert.match(home, /Awaiting a fresh check from GOG/);
  const scoped = renderHome(data,now,origin,'gog');
  assert.match(scoped, /Giveaway availability is awaiting a fresh check/);
  assert.match(scoped, /href="\/game\/stale\/"/);
});

test('multiple claimable editions sharing a game page appear together with distinct store actions', () => {
  const common = { title:'Double Vision',gameSlug:'double-vision' };
  const epic = offer('first-edition','epic',common);
  const gog = offer('second-edition','gog',{...common, end:'2026-12-06T12:00:00Z'});
  const data = catalog([epic,gog]);
  const html = renderHome(data,now,origin);
  assert.equal([...html.matchAll(/class="game-card/g)].length,1);
  assert.match(html,/1 game to claim/);
  assert.match(html,/Claim on GOG/);
  assert.match(html,/Claim on Epic/);
  const detail = renderGame(data,now,origin,'double-vision');
  assert.match(detail,/data-page="game"/);
  assert.equal([...detail.matchAll(/data-offer-action="claim"/g)].length,2);
  assert.equal([...detail.matchAll(/data-claim-guide="/g)].length,2);
  assert.match(detail,/select Get\. Check that the order is free/);
  assert.match(detail,/Sign in to GOG and follow the free offer/);
  const steam = offer('steam-edition','steam',common);
  assert.match(renderGame(catalog([steam]),now,origin,'double-vision'),/Sign in to Steam and use the free-to-keep offer/);
  const stale = {...epic,verifiedAt:'2026-12-01T12:00:00Z'};
  assert.doesNotMatch(renderGame(catalog([stale]),now,origin,'double-vision'),/How to claim/);
  const trial = {...steam,category:'trial'};
  assert.doesNotMatch(renderGame(catalog([trial]),now,origin,'double-vision'),/How to claim/);
});

test('the game page retains all campaigns and sources after expiry, keeping pending and announced windows out of active claims', () => {
  const old = offer('window-one','gog',{title:'Unusual & Rare',productId:'same',end:'2026-11-10T12:00:00Z',summary:'A <rare> adventure.'});
  const next = offer('window-two','gog',{title:old.title,productId:'same',start:'2026-12-09T12:00:00Z',end:'2026-12-17T12:00:00Z'});
  const data = catalog([old,next]);
  const slug = gameSlug(old,data);
  const home = renderHome(data,now,origin);
  assert.match(home,/Coming soon/);
  assert.doesNotMatch(home, /data-offer-action="claim"/);
  const detail = renderGame(data,now,origin,slug);
  assert.match(detail,/Unusual &amp; Rare/);
  assert.match(detail,/Announced/);
  assert.match(detail,/Ended/);
  assert.doesNotMatch(detail,/data-offer-action|href="\/calendar\/|How to claim/);
  const finished = renderGame(catalog([old]),now,origin,slug);
  assert.match(finished,/Giveaway ended/);
  assert.doesNotMatch(finished,/How to claim/);
  assert.match(finished,/A &lt;rare&gt; adventure/);
  assert.equal(renderGame(data,now,origin,'missing'),null);
});

test('legacy publisher-only trials remain discoverable in the archive and retain their official instructions', () => {
  const trial = offer('friend-pass','steam',{ category:'trial',end:null,endDate:'2026-12-20',verifiedAt:'2026-12-01T12:00:00Z',
    verificationMethod:'publisher',sourceUrl:'https://publisher.example/friend-pass' });
  delete trial.store;
  const data = catalog([trial]);
  assert.doesNotMatch(renderHome(data,now,origin),/friend-pass/);
  assert.match(renderArchive(data,now,origin,'trial'),/href="\/game\/friend-pass\/"/);
  const detail = renderGame(data,now,origin,'friend-pass');
  assert.match(detail,/href="https:\/\/publisher.example\/friend-pass">[^<]*(?:<svg[\s\S]*?<\/svg>)?Publisher’s trial instructions/);
  assert.match(detail,/2026-12-20/);
  assert.doesNotMatch(detail,/data-offer-action/);
});

test('an unchecked announcement can expire without becoming a confirmed past giveaway', () => {
  const event = offer('missed', 'epic', {announcedOnly:true, end:'2026-12-03T02:00:00Z'});
  const data = catalog([event]);
  const home = renderHome(data,now,origin);
  assert.doesNotMatch(home,/game\/missed|data-offer-action/);
  const detail = renderGame(data,now,origin,'missed');
  assert.match(detail,/Announced window ended/);
  assert.match(detail,/Claim availability was never verified/);
  assert.match(detail,/data-local-year datetime="2026-12-03/);
  assert.doesNotMatch(detail,/Giveaway ended|data-offer-action/);
  assert.match(renderArchive(data,now,origin,'keep'),/Unverified past announcements/);
});
