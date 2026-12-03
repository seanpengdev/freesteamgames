import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { runInNewContext } from 'node:vm';
import { parseSignal, readSignalBody, resolveSignal, recordSignal, readAnalytics } from '../src/analytics.mjs';

const now = new Date('2026-12-03T12:00:00Z');
const steam = {id:'steam-offer',store:'steam',category:'keep',title:'First',gameSlug:'first',storeUrl:'https://store.steampowered.com/app/123/'};
const gog = {id:'gog-offer',store:'gog',category:'keep',title:'Second',gameSlug:'second',storeUrl:'https://www.gog.com/en/game/second'};
const catalog = {events:[steam,gog]};
const decode = value => parseSignal(JSON.stringify(value));

function database(analytics = true) {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('drizzle/0000_tracker.sql','utf8'));
  if (analytics) sql.exec(readFileSync('drizzle/0001_activity_breakdowns.sql','utf8'));
  const db = {prepare(query) {
    const statement = sql.prepare(query);
    return {bind(...values) {return {run:()=>statement.run(...values),all:()=>({results:statement.all(...values)})};}};
  }};
  return {db,sql};
}

test('signals accept only known pages and derive target game and store from a real offer', () => {
  assert.deepEqual(resolveSignal(decode({action:'tracker_view',path:'/gog/'}),catalog),
    {action:'tracker_view',path:'/gog/',store:'gog',gameSlug:''});
  assert.deepEqual(resolveSignal(decode({action:'game_view',path:'/game/first/'}),catalog),
    {action:'game_view',path:'/game/first/',store:'steam',gameSlug:'first'});
  const related = decode({action:'claim',path:'/game/first/',offerId:gog.id});
  assert.deepEqual(resolveSignal(related,catalog),{action:'claim',path:'/game/first/',store:'gog',gameSlug:'second'});
  assert.equal(resolveSignal(decode({action:'game_view',path:'/game/missing/'}),catalog),null);
  assert.equal(resolveSignal(decode({action:'tracker_view',path:'/gog/?email=private'}),catalog),null);
  assert.equal(resolveSignal(decode({action:'game_view',path:'/steam/'}),catalog),null);
  assert.equal(resolveSignal(decode({action:'claim',path:'/steam/',offerId:gog.id}),catalog),null);
  assert.equal(resolveSignal(decode({action:'claim',path:'/',offerId:'missing'}),catalog),null);
  assert.equal(resolveSignal(decode({action:'play',path:'/game/first/',offerId:steam.id}),catalog),null);
  assert.equal(decode({action:'claim',path:'/',offerId:gog.id,store:'steam'}),null);
  assert.equal(decode({action:'tracker_view',path:'/',referrer:'private'}),null);
  assert.equal(decode({action:'tracker_view',path:'/',offerId:gog.id}),null);
  assert.deepEqual(resolveSignal(parseSignal('claim'),catalog),{action:'claim'});
});

test('request bodies are byte bounded even without Content-Length and invalid UTF-8 is rejected', async () => {
  const request = body => new Request('https://dropweek.example/signals',{method:'POST',body});
  assert.deepEqual(await readSignalBody(request('claim')),{text:'claim'});
  assert.deepEqual(await readSignalBody(request('x'.repeat(513))),{status:413});
  assert.deepEqual(await readSignalBody(request('😀'.repeat(129))),{status:413});
  assert.deepEqual(await readSignalBody(request(new Uint8Array([255]))),{status:400});
  let cancelled = false;
  const stream = new ReadableStream({start(controller){controller.enqueue(new Uint8Array(513));},cancel(){cancelled=true;}});
  const streaming = new Request('https://dropweek.example/signals',{method:'POST',body:stream,duplex:'half'});
  assert.deepEqual(await readSignalBody(streaming),{status:413});
  assert.equal(cancelled,true);
});

test('daily aggregates keep historical totals and bound private reporting to the top 100 combinations within 30 UTC days', async () => {
  const {db,sql} = database();
  const click = resolveSignal(decode({action:'claim',path:'/',offerId:steam.id}),catalog);
  await recordSignal(db,click,now);
  await recordSignal(db,click,now);
  await recordSignal(db,{action:'claim'},now);
  assert.equal(sql.prepare('SELECT total FROM activity_totals WHERE action=?').get('claim').total,3);
  let report = await readAnalytics(db,now);
  assert.equal(report.available,true);
  assert.equal(report.from,'2026-11-04');
  assert.equal(report.to,'2026-12-03');
  assert.deepEqual(report.breakdowns.map(row=>({...row})),[{action:'claim',path:'/',store:'steam',gameSlug:'first',total:2}]);
  const insert = sql.prepare('INSERT INTO activity_breakdowns(day,action,path,store,game_slug,total) VALUES(?,?,?,?,?,?)');
  insert.run('2026-11-03','claim','/','steam','excluded-old',99999);
  insert.run('2026-12-04','claim','/','steam','excluded-future',99999);
  for(let i=0;i<103;i++) insert.run('2026-12-03','game_view','/game/example-'+i+'/','','example-'+i,i+1);
  report = await readAnalytics(db,now);
  assert.equal(report.breakdowns.length,100);
  assert.equal(report.truncated,true);
  assert.equal(report.breakdowns[0].total,103);
  assert.ok(report.breakdowns.every(row=>!row.gameSlug.startsWith('excluded')));
  sql.exec(readFileSync('drizzle/0001_activity_breakdowns.sql','utf8'));
  assert.equal(sql.prepare('SELECT total FROM activity_totals WHERE action=?').get('claim').total,3);
});

test('old databases continue counting totals while breakdown reporting identifies the missing migration', async () => {
  const {db,sql} = database(false);
  await recordSignal(db,resolveSignal(decode({action:'tracker_view',path:'/epic/'}),catalog),now);
  assert.equal(sql.prepare('SELECT total FROM activity_totals').get().total,1);
  const report = await readAnalytics(db,now);
  assert.equal(report.available,false);
  assert.equal(report.reason,'migration_required');
  assert.deepEqual(report.breakdowns,[]);
  const broken = await readAnalytics({prepare(){throw new Error('private storage detail');}},now);
  assert.equal(broken.reason,'storage_unavailable');
  assert.doesNotMatch(JSON.stringify(broken),/private storage detail/);
});

test('browser signals contain only the path and offer identity and respect DNT and GPC before sending', () => {
  const script = readFileSync('public/app.js','utf8');
  function browser({doNotTrack,globalPrivacyControl} = {}) {
    const sent = [], listeners = {};
    const link = {isConnected:true,dataset:{offerAction:'claim'},closest:()=>({dataset:{eventId:gog.id}})};
    runInNewContext(script,{
      navigator:{doNotTrack,globalPrivacyControl,sendBeacon:(url,body)=>sent.push({url,body:JSON.parse(body)})},
      document:{body:{dataset:{page:'game'}},querySelectorAll:()=>[],querySelector:()=>null,
        addEventListener:(name,handler)=>{listeners[name]=handler;}},
      performance:{now:()=>0,getEntriesByType:()=>[]},window:{addEventListener:()=>{}},
      location:{pathname:'/game/first/',search:'?email=private',hash:'#private'},setInterval:()=>{}
    });
    const event = {type:'click',target:{closest:()=>link},defaultPrevented:false,preventDefault() {this.defaultPrevented = true;}};
    listeners.click(event);
    assert.equal(event.defaultPrevented,false);
    return sent;
  }
  assert.deepEqual(browser(),[
    {url:'/signals',body:{action:'game_view',path:'/game/first/'}},
    {url:'/signals',body:{action:'claim',path:'/game/first/',offerId:gog.id}}
  ]);
  assert.deepEqual(browser({doNotTrack:'1'}),[]);
  assert.deepEqual(browser({globalPrivacyControl:true}),[]);
});
