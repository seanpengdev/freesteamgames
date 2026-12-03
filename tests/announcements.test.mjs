import test from 'node:test';
import assert from 'node:assert/strict';
import {upcomingReveals} from '../src/announcements.mjs';
import {renderHome,renderArchive} from '../src/render.mjs';
import {giveawayFeed} from '../src/feed.mjs';

const now=new Date('2026-12-04T12:00:00.000Z');
const at=ms=>new Date(+now+ms).toISOString();
const day=86_400_000;
const record=(extra={})=>({id:'epic-reveal-abc123-'+(+now+day),store:'epic',type:'mystery-reveal',
  revealAt:at(day),verifiedAt:at(0),sourceUrl:'https://store.epicgames.com/en-US/free-games',...extra});
const catalog=records=>({events:[],announcements:{epic:records},
  stores:Object.fromEntries(['steam','epic','gog'].map(store=>[store,{ok:true,checkedAt:at(0)}]))});

test('mystery reveals need their own fresh observation and disappear at the reveal or 24-hour boundary',()=>{
  const data=catalog([record()]);
  assert.equal(upcomingReveals(data,now).length,1);
  assert.equal(upcomingReveals(data,now)[0].expiresAt,at(day));
  assert.deepEqual(upcomingReveals(data,at(day)),[]);
  const soon=record({id:'epic-reveal-abc123-'+(+now+60_000),revealAt:at(60_000)});
  assert.equal(upcomingReveals(catalog([soon]),now)[0].expiresAt,at(60_000));
  assert.deepEqual(upcomingReveals(catalog([soon]),at(60_000)),[]);
  assert.deepEqual(upcomingReveals(catalog([record({verifiedAt:at(-day)})]),now),[]);
});

test('invalid, unrelated and future observations cannot make a reveal visible',()=>{
  for(const extra of [{store:'steam'},{type:'game'},{sourceUrl:'https://example.test/free-games'},
    {verifiedAt:at(1)},{verifiedAt:'2026-12-04T11:00:00'}, {revealAt:'2026-02-30T12:00:00.000Z'},
    {revealAt:at(0)},{id:'epic-reveal-abc123-1'},{id:'bad" onmouseover="alert(1)'}]) {
    assert.deepEqual(upcomingReveals(catalog([record(extra)]),now),[],JSON.stringify(extra));
  }
  assert.deepEqual(upcomingReveals(catalog([null,{},[]]),now),[]);
  assert.deepEqual(upcomingReveals({events:[]},now),[]);
  assert.deepEqual(upcomingReveals(catalog([record()]),now,['steam','gog']),[]);
});

test('unnamed games sharing a reveal time form one schedule entry using the newest real observation',()=>{
  const older=record({verifiedAt:at(-60_000)}),newer=record({id:'epic-reveal-def456-'+(+now+day)});
  const next=record({id:'epic-reveal-next1-'+(+now+2*day),revealAt:at(2*day)});
  for(const records of [[older,next,newer],[newer,next,older]]) {
    const reveals=upcomingReveals(catalog(records),now);
    assert.equal(reveals.length,2);assert.equal(reveals[0].verifiedAt,at(0));
    assert.equal(reveals[1].revealAt,at(2*day));
  }
});

test('reveal schedules appear only on home and Epic with a source link and no game or claim identity',()=>{
  const data=catalog([record()]);
  for(const store of [null,'epic']) {
    const page=renderHome(data,now,'https://dropweek.example',store);
    assert.match(page,/Coming soon/);assert.match(page,/Mystery game reveal/);
    assert.match(page,/href="https:\/\/store.epicgames.com\/en-US\/free-games"/);
    assert.match(page,/Reveals <time data-local/);
    assert.doesNotMatch(page,/data-offer-action=|data-claim-guide=|\/game\/|1 game to claim/);
  }
  for(const store of ['steam','gog'])assert.doesNotMatch(renderHome(data,now,'',store),/Mystery game reveal/);
  assert.doesNotMatch(renderArchive(data,now),/Mystery game reveal/);
  assert.doesNotMatch(giveawayFeed(data,now,'https://dropweek.example'),/<item>/);
  assert.doesNotMatch(renderHome(data,at(day),'https://dropweek.example'),/Mystery game reveal/);
});
