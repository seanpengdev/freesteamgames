import { HISTORICAL_OFFERS } from '../src/history.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';
const compiled = await build({entryPoints:['src/worker.mjs'],bundle:true,write:false,format:'esm',platform:'browser',
  loader:{'.sql':'text'},
  plugins:[{name:'test-assets',setup(b){
    b.onResolve({filter:/^dropweek:assets$/},()=>({path:'assets',namespace:'stub'}));
    b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export default {}'}));
  }}]});
const {default:worker} = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const origin = 'https://dropweek.example';

test('date-only paid transitions stop public claims at their unknown-timezone boundary and retain their detail page',async t=>{
  const now=Date.parse('2027-01-11T09:30:00.000Z');
  t.mock.timers.enable({apis:['Date'],now});
  const {call,sql}=setup();
  const event={id:'free-before-paid',title:'Before Paid',gameSlug:'before-paid',appid:123,productId:'123',store:'steam',
    category:'keep',offerType:'free-before-paid',verificationMethod:'publisher',region:'US',
    start:'2026-12-04T06:00:00.000Z',end:null,endDate:'2027-01-12',deadlineTimezone:'unannounced',
    verifiedAt:new Date(now).toISOString(),storeUrl:'https://store.steampowered.com/app/123/',
    sourceUrl:'https://store.steampowered.com/news/app/123/view/456',
    claimInstructions:'Use Play Game and confirm the full game is in your library before January 12, 2027.'};
  const catalog={events:[event],stores:{steam:{ok:true,checkedAt:event.verifiedAt}}};
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)').run(JSON.stringify(catalog),event.verifiedAt);
  for(const path of ['/','/steam/','/game/before-paid/']){
    const html=await(await call(path)).text();
    assert.match(html,/data-offer-action="claim"/);
    assert.match(html,/name="next-change" content="2027-01-11T10:00:00.000Z"/);
    assert.match(html,/<time datetime="2027-01-12">Jan 12, 2027<\/time>/);
    assert.doesNotMatch(html,/data-countdown=/);
  }
  assert.match(await(await call('/giveaways.xml?store=steam')).text(),/<item>/);
  t.mock.timers.setTime(Date.parse('2027-01-11T10:00:00.000Z'));
  for(const path of ['/','/steam/','/game/before-paid/']){
    const response=await call(path);
    assert.equal(response.status,200);
    assert.doesNotMatch(await response.text(),/data-offer-action="claim"/);
  }
  assert.doesNotMatch(await(await call('/giveaways.xml?store=steam')).text(),/<item>/);
  assert.match(await(await call('/sitemap.xml')).text(),/\/game\/before-paid\//);
  t.mock.timers.setTime(Date.parse('2027-01-13T12:00:00.000Z'));
  const archive=await(await call('/archive/?store=steam&type=keep')).text();
  assert.match(archive,/href="\/game\/before-paid\/"/);
  assert.deepEqual(JSON.parse(sql.prepare('SELECT snapshot FROM tracker_state WHERE id=1').get().snapshot),catalog);
});

test('only pages displaying mystery reveals refresh at their expiry and no placeholder enters the sitemap or RSS',async t=>{
  const now=Date.parse('2026-12-04T12:00:00.000Z');
  t.mock.timers.enable({apis:['Date'],now});
  const {call,sql}=setup();
  const iso=offset=>new Date(now+offset).toISOString();
  const stores=Object.fromEntries(['steam','epic','gog'].map(store=>[store,{ok:true,checkedAt:iso(0)}]));
  const reveal={id:'epic-reveal-abc123-'+(now+300_000),store:'epic',type:'mystery-reveal',revealAt:iso(300_000),
    verifiedAt:iso(0),sourceUrl:'https://store.epicgames.com/en-US/free-games'};
  const save=()=>sql.prepare('INSERT OR REPLACE INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify({events:[],stores,announcements:{epic:[reveal]}}),iso(0));
  save();
  for(const path of ['/','/epic/']) {
    const page=await(await call(path)).text();
    assert.match(page,/Mystery game reveal/);
    assert.match(page,/name="next-change" content="2026-12-04T12:05:00.000Z"/);
  }
  for(const path of ['/steam/','/gog/','/archive/']) {
    const page=await(await call(path)).text();
    assert.doesNotMatch(page,/Mystery game reveal/);
    assert.match(page,/name="next-change" content="2026-12-04T13:00:00.000Z"/);
  }
  assert.doesNotMatch(await(await call('/sitemap.xml')).text(),/mystery|epic-reveal/);
  assert.doesNotMatch(await(await call('/giveaways.xml')).text(),/<item>/);
  assert.equal((await call('/game/mystery-game/')).status,404);
  reveal.revealAt=iso(7*86_400_000);reveal.id='epic-reveal-abc123-'+Date.parse(reveal.revealAt);
  reveal.verifiedAt=iso(-86_400_000+300_000);save();
  assert.match(await(await call('/epic/')).text(),/name="next-change" content="2026-12-04T12:05:00.000Z"/);
  t.mock.timers.setTime(now+300_000);
  assert.doesNotMatch(await(await call('/epic/')).text(),/Mystery game reveal/);
});
function setup({migrate = true, analytics = true} = {}) {
  const sql = new DatabaseSync(':memory:');
  if (migrate) sql.exec(readFileSync('drizzle/0000_tracker.sql','utf8'));
  if (migrate && analytics) sql.exec(readFileSync('drizzle/0001_activity_breakdowns.sql','utf8'));
  const db={prepare(query) {
    const statement=sql.prepare(query);
    const bind=(...params)=>({bind,first:()=>statement.get(...params),all:()=>({results:statement.all(...params)}),
      run:()=>({meta:statement.run(...params)})});
    return bind();
  },batch(statements) {
    sql.exec('BEGIN');
    try {
      const result=statements.map(statement=>statement.run());
      sql.exec('COMMIT');
      return result;
    } catch (error) {
      sql.exec('ROLLBACK');
      throw error;
    }
  }};
  return { db, sql, async call(path,init={}) {
    const tasks=[];
    const response=await worker.fetch(new Request(origin+path,init),
      {DB:db,DROPWEEK_WRITE_KEY:'test-key'},{waitUntil:task=>tasks.push(task)});
    await Promise.all(tasks);
    return response;
  }};
}
test('private operations, archive, sitemap, and calendar eligibility through HTTP',async()=>{
  const {call,sql}=setup();
  const now=Date.now();
  const event={id:'checked-keep',appid:123,title:'Example & Co',category:'keep',start:new Date(now-86400000).toISOString(),
    end:new Date(now+86400000).toISOString(),verifiedAt:new Date().toISOString(),sourceUrl:'https://store.steampowered.com/app/123/',storeUrl:'https://store.steampowered.com/app/123/',region:'US'};
  const ended={...event,id:'ended',title:'Earlier offer',end:new Date(now-1000).toISOString()};
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)').run(JSON.stringify({events:[event,ended],checkedAt:event.verifiedAt}),event.verifiedAt);
  const home = await (await call('/')).text();
  assert.match(home,/Claim on Steam/);
  assert.match(home, /<title>Free PC Game Giveaways[^<]*Steam, Epic &amp; GOG/i);
  assert.match(home, /<meta property="og:title" content="Free PC Game Giveaways/i);
  assert.match(home, /<meta name="description" content="[^"]*Steam, the Epic Games Store and GOG/i);
  const intro = home.match(/<p class="mast-intro">([^<]+)<\/p>/)[1];
  const descriptions = new Set();
  for (const path of ['/', '/steam/', '/epic/', '/gog/']) {
    const page = path === '/' ? home : await (await call(path)).text();
    const heading = page.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
    assert.equal(heading.replace(/<[^>]*>/g, ''), 'FREE GAME TO KEEP', path);
    assert.equal(page.match(/<p class="mast-intro">([^<]+)<\/p>/)[1], intro, path);
    descriptions.add(page.match(/<meta name="description" content="([^"]+)"/)[1]);
  }
  assert.equal(descriptions.size, 4);
  const details = await (await call('/game/example-and-co/')).text();
  assert.match(details, /<h1>Example &amp; Co<\/h1>/);
  assert.match(details, /Offer history/i);
  assert.match(details, /<link rel="canonical" href="https:\/\/dropweek.example\/game\/example-and-co\/"/);
  assert.equal((await call('/game/example-and-co')).headers.get('Location'),origin+'/game/example-and-co/');
  assert.equal((await call('/game/missing/')).status,404);
  assert.equal((await call('/steam')).headers.get('Location'),origin+'/steam/');
  assert.match(await (await call('/steam/')).text(), /Free Steam Game Giveaways/);
  assert.doesNotMatch(await (await call('/gog/')).text(), /Example &amp; Co/);
  assert.match(await (await call('/archive/')).text(),/Earlier offer/);
  const calendar=await call('/calendar/checked-keep.ics');
  assert.equal(calendar.status,200);
  assert.match(await calendar.text(),/BEGIN:VALARM/);
  assert.equal((await call('/calendar/ended.ics')).status,410);
  assert.equal((await call('/ops/status')).status,401);
  assert.equal((await call('/ops/status',{headers:{'X-Dropweek-Key':'test-key'}})).status,200);
  assert.equal((await call('/missing')).status,404);
  const sitemap = await (await call('/sitemap.xml')).text();
  for (const path of ['/archive/', '/steam/', '/gog/', '/epic/', '/how-we-verify/', '/game/example-and-co/'])
    assert.ok(sitemap.includes('<loc>'+origin+path+'</loc>'));
});

test('game URLs in the sitemap match routable keep and trial details', async t => {
  const stamp = '2026-12-04T12:00:00Z';
  t.mock.timers.enable({apis:['Date'], now:Date.parse(stamp)});
  const {call, sql} = setup();
  function offer(gameSlug, category, overrides = {}) {
    return {id:gameSlug, title:gameSlug, gameSlug, category, store:'epic', productId:gameSlug,
      storeUrl:'https://store.epicgames.com/en-US/p/' + gameSlug, verifiedAt:stamp,
      start:'2026-12-01T12:00:00Z', end:'2026-12-06T12:00:00Z', ...overrides};
  }
  const valid = ['keep', 'trial'].flatMap(category => [
    offer('current-' + category, category),
    offer('pending-' + category, category, {unconfirmedAt:stamp}),
    offer('ended-' + category, category, {end:'2026-12-03T12:00:00Z'})
  ]);
  const unsupported = [offer('nonoffer', 'unknown'), offer('unknown-store', 'keep', {store:'unknown'})];
  const shared = {...valid[0], id:'older-nonoffer-for-same-game', category:'unknown'};
  const events = [shared, ...unsupported, ...valid];
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify({events, stores:{}}), stamp);

  for (const game of valid) assert.equal((await call('/game/' + game.gameSlug + '/')).status, 200, game.gameSlug);
  for (const game of unsupported) assert.equal((await call('/game/' + game.gameSlug + '/')).status, 404, game.gameSlug);
  const response = await call('/sitemap.xml');
  assert.equal(response.status, 200);
  const xml = await response.text();
  const advertised = [...xml.matchAll(/<loc>([^<]+\/game\/[^<]+)<\/loc>/g)].map(match => match[1]);
  assert.deepEqual(advertised.sort(), [...valid,...HISTORICAL_OFFERS].map(game => origin + '/game/' + game.gameSlug + '/').sort());
});

test('the verification page has canonical links and remains available without a working database',async()=>{
  const db={prepare(){throw new Error('database unavailable');}};
  const call=(path,method='GET')=>worker.fetch(new Request(origin+path,{method}),{DB:db},{});
  const response=await call('/how-we-verify/');
  assert.equal(response.status,200);
  const page=await response.text();
  assert.match(page,/rel="canonical" href="https:\/\/dropweek.example\/how-we-verify\/"/);
  assert.match(page,/How we verify/i);
  assert.match(page,/href="\/how-we-verify\/"/);
  assert.match(page,/href="\/archive\/\?type=trial"/);
  assert.doesNotMatch(page,/name="next-change"/);
  const redirect=await call('/how-we-verify');
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('Location'),origin+'/how-we-verify/');
  assert.equal(await (await call('/how-we-verify/','HEAD')).text(),'');
});

test('anonymous JSON signals validate origin, page and offer while respecting browser privacy headers',async()=>{
  const {call,sql}=setup();
  const stamp=new Date().toISOString();
  const events=[{id:'steam-first',appid:123,store:'steam',title:'First',gameSlug:'first',category:'keep',
    storeUrl:'https://store.steampowered.com/app/123/'},
    {id:'gog-second',store:'gog',title:'Second',gameSlug:'second',category:'keep',storeUrl:'https://www.gog.com/en/game/second'}];
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify({events,checkedAt:stamp,stores:{}}),stamp);
  const send=(payload,headers={})=>call('/signals',{method:'POST',body:typeof payload === 'string' ? payload : JSON.stringify(payload),
    headers:{Origin:origin,...headers}});
  assert.equal((await send({action:'game_view',path:'/game/first/'})).status,204);
  assert.equal((await send({action:'claim',path:'/game/first/',offerId:'gog-second'})).status,204);
  assert.equal((await send({action:'tracker_view',path:'/epic/'})).status,204);
  assert.equal((await send('claim')).status,204);
  for(const headers of [{DNT:'1'},{'Sec-GPC':'1'}]) {
    assert.equal((await send({action:'claim',path:'/',offerId:'steam-first'},headers)).status,204);
    assert.equal((await send('claim',headers)).status,204);
  }
  assert.equal((await send('claim',{Origin:'https://other.example'})).status,403);
  assert.equal((await send('claim',{'Sec-Fetch-Site':'cross-site'})).status,403);
  assert.equal((await send({action:'game_view',path:'/game/missing/'})).status,400);
  assert.equal((await send({action:'tracker_view',path:'/?email=private'})).status,400);
  assert.equal((await send({action:'claim',path:'/',offerId:'unknown'})).status,400);
  assert.equal((await send({action:'claim',path:'/',offerId:'gog-second',store:'steam'})).status,400);
  assert.equal((await send('x'.repeat(513))).status,413);
  assert.equal(sql.prepare('SELECT total FROM activity_totals WHERE action=?').get('claim').total,2);
  const rows=sql.prepare('SELECT action,path,store,game_slug,total FROM activity_breakdowns ORDER BY action').all();
  assert.deepEqual(rows.map(row=>({...row})),[
    {action:'claim',path:'/game/first/',store:'gog',game_slug:'second',total:1},
    {action:'game_view',path:'/game/first/',store:'steam',game_slug:'first',total:1},
    {action:'tracker_view',path:'/epic/',store:'epic',game_slug:'',total:1}
  ]);
  const status=await (await call('/ops/status',{headers:{'X-Dropweek-Key':'test-key'}})).json();
  assert.equal(status.analytics.available,true);
  assert.equal(status.analytics.breakdowns.length,3);
  assert.equal((await call('/ops/status')).status,401);
  assert.doesNotMatch(await (await call('/api/catalog')).text(),/analytics|activity_breakdowns/);
});

test('a pending analytics migration does not disable legacy totals or the health/status endpoints',async()=>{
  const {call,sql}=setup({analytics:false});
  const stamp=new Date().toISOString();
  const stores=Object.fromEntries(['steam','epic','gog'].map(store=>[store,{ok:true,checkedAt:stamp,attemptedAt:stamp}]));
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify({events:[],stores,checkedAt:stamp}),stamp);
  const signal=await call('/signals',{method:'POST',body:JSON.stringify({action:'tracker_view',path:'/epic/'}),headers:{Origin:origin}});
  assert.equal(signal.status,204);
  assert.equal(sql.prepare('SELECT total FROM activity_totals').get().total,1);
  const headers={'X-Dropweek-Key':'test-key'};
  const status=await call('/ops/status',{headers});
  assert.equal(status.status,200);
  assert.equal((await status.json()).analytics.reason,'migration_required');
  assert.equal((await call('/ops/health',{headers})).status,200);
});
test('private status exposes expired manual evidence independently of healthy automatic sources',async t=>{
  const stamp='2026-12-04T08:27:08.000Z';
  t.mock.timers.enable({apis:['Date'],now:Date.parse(stamp)});
  const {call,sql}=setup();
  const event={id:'manual-trial',appid:123,gameSlug:'manual-trial',store:'steam',title:'Manual Trial',category:'trial',
    verificationMethod:'publisher',verifiedAt:'2026-12-03T08:27:08Z',start:'2026-12-01T12:00:00Z',end:'2026-12-20T16:00:00Z',
    storeUrl:'https://store.steampowered.com/app/123/',sourceUrl:'https://publisher.example/trial/'};
  const stores=Object.fromEntries(['steam','epic','gog'].map(store=>[store,{ok:true,checkedAt:stamp,attemptedAt:stamp}]));
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify({events:[event],stores,checkedAt:stamp}),stamp);
  const saved=sql.prepare('SELECT * FROM tracker_state WHERE id=1').get();
  const headers={'X-Dropweek-Key':'test-key'};
  assert.equal((await call('/ops/status')).status,401);
  const response=await call('/ops/status',{headers});
  assert.equal(response.status,200);
  const status=await response.json();
  assert.equal(status.health.status,'healthy');
  assert.equal(status.manualReviews.summary.needsReview,1);
  assert.equal(status.manualReviews.items[0].reviewDueAt,stamp);
  assert.equal(status.manualReviews.items[0].reason,'verification-expired');
  assert.equal(status.manualReviews.items[0].gamePath,'/game/manual-trial/');
  assert.deepEqual(status.candidates,[]);
  const health=await call('/ops/health',{headers});
  assert.equal(health.status,200);
  assert.equal((await health.json()).manualReviews,undefined);
  const page=await(await call('/game/manual-trial/')).text();
  assert.match(page,/Awaiting confirmation/);
  assert.match(page,/We can’t currently confirm access from the publisher’s announcement and instructions\./);
  assert.doesNotMatch(page,/data-offer-action="play"/);
  const publicData=await(await call('/api/catalog')).json();
  assert.equal(publicData.manualReviews,undefined);
  assert.doesNotMatch(JSON.stringify(publicData),/reviewDueAt|needsReview/);
  assert.deepEqual(sql.prepare('SELECT * FROM tracker_state WHERE id=1').get(),saved);
});

test('source failures retain known cards and show a verification notice',async()=>{
  const {call,sql}=setup();
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt,refresh_ok) VALUES(1,?,?,0)').run(
    JSON.stringify({events:[],checkedAt:'2026-12-03T00:00:00Z'}),'2026-12-03T01:00:00Z');
  assert.match(await (await call('/')).text(),/awaiting a fresh check/i);
  assert.equal((await (await call('/api/catalog')).json()).checkedAt,'2026-12-03T00:00:00Z');
  assert.equal((await call('/signals',{method:'POST',body:'play',headers:{Origin:'https://somewhere.example'}})).status,403);
  assert.equal((await call('/signals',{method:'POST',body:'play',headers:{Origin:origin}})).status,204);
  assert.equal(sql.prepare('SELECT total FROM activity_totals WHERE action=?').get('play').total,1);
});

test('private health reports source freshness and failure history while public catalogues retain their safe shape',async()=>{
  const {call,sql}=setup();
  const now=Date.now();
  const stamp=offset=>new Date(now+offset).toISOString();
  const headers={'X-Dropweek-Key':'test-key'};
  const stores=Object.fromEntries(['steam','epic','gog'].map(store=>[store,{ok:true,checkedAt:stamp(0),attemptedAt:stamp(0),
    consecutiveFailures:0,failedSince:null,lastErrors:[]}]));
  const save=()=>sql.prepare('INSERT OR REPLACE INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify({events:[],stores,checkedAt:stamp(0)}),stamp(0));
  save();
  assert.equal((await call('/ops/health')).status,401);
  assert.equal((await call('/ops/health',{headers})).status,200);
  stores.gog={ok:false,checkedAt:stamp(-3600000),attemptedAt:stamp(0),consecutiveFailures:2,
    failedSince:stamp(-1800000),lastErrors:['GOG returned HTTP 503']};
  save();
  const unhealthy=await call('/ops/health',{headers});
  assert.equal(unhealthy.status,503);
  assert.equal(unhealthy.headers.get('Cache-Control'),'no-store');
  const health=await unhealthy.json();
  assert.equal(health.status,'degraded');
  assert.equal(health.stores.gog.consecutiveFailures,2);
  assert.equal(health.stores.epic.status,'healthy');
  const status=await (await call('/ops/status',{headers})).json();
  assert.deepEqual(status.health.stores.gog.lastErrors,['GOG returned HTTP 503']);
  assert.ok(Array.isArray(status.totals));
  const publicData=await (await call('/api/catalog')).json();
  assert.deepEqual(publicData.stores.gog,{ok:false,checkedAt:stamp(-3600000),attemptedAt:stamp(0)});
  assert.doesNotMatch(JSON.stringify(publicData),/lastErrors|failedSince|consecutiveFailures|HTTP 503/);
  stores.gog={...stores.epic,checkedAt:stamp(-10800000),attemptedAt:stamp(-10800000)};
  save();
  assert.equal((await (await call('/ops/health',{headers})).json()).status,'stale');
});

test('health storage failures return authenticated 503 without exposing internals or falling back to seed data',async()=>{
  let reads=0;
  const env={DROPWEEK_WRITE_KEY:'test-key',DB:{prepare(){reads++;throw new Error('private database detail');}}};
  const call=(path,headers={})=>worker.fetch(new Request(origin+path,{headers}),env,{});
  assert.equal((await call('/ops/health')).status,401);
  assert.equal(reads,0);
  assert.equal((await call('/ops/missing',{'X-Dropweek-Key':'test-key'})).status,404);
  assert.equal(reads,0);
  const response=await call('/ops/health',{'X-Dropweek-Key':'test-key'});
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{ok:false,status:'unavailable',error:'Catalogue state unavailable'});
  assert.equal(reads,1);
});

test('existing Steam-only databases gain the new stores without replacing their own records', async () => {
  const { call, sql } = setup();
  const checkedAt = '2026-11-28T12:00:00Z';
  const old = { id:'old-keep', title:'Previously published', appid:333, category:'keep', end:checkedAt };
  const set = snapshot => sql.prepare('INSERT OR REPLACE INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify(snapshot),checkedAt);
  set({ events:[old], checkedAt });
  let catalog = await (await call('/api/catalog')).json();
  assert.deepEqual(catalog.events.filter(event => event.store === 'steam' && !event.historical).map(e => e.id), [old.id]);
  assert.equal(catalog.events.find(event => event.id === old.id).gameSlug,'previously-published');
  assert.ok(catalog.stores.epic.checkedAt && catalog.stores.gog.checkedAt);
  set({ events:[old], checkedAt, stores:catalog.stores });
  catalog = await (await call('/api/catalog')).json();
  assert.equal(catalog.events.filter(event => !event.historical).length, 1);
});

test('the RSS feed lists only currently verified giveaways and keeps the same ID across checks', async () => {
  const { call, sql } = setup();
  const now = Date.now();
  const stamp = offset => new Date(now + offset).toISOString();
  const offer = { id: 'active', title: 'One & Two', appid: 123, category: 'keep', start: stamp(-7200000),
    end: stamp(3600000), verifiedAt: stamp(-1000), storeUrl: 'https://store.steampowered.com/app/123/' };
  const events = [offer, { ...offer, id: 'trial', category: 'trial' }, { ...offer, id: 'expired', end: stamp(-30000) },
    { ...offer, id: 'stale', verifiedAt: stamp(-90000000) }, { ...offer, id: 'later', start: stamp(30000) }];
  const snapshot = JSON.stringify({ checkedAt: stamp(0), events, stores: {} });
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)').run(snapshot, stamp(0));
  const feed = await call('/giveaways.xml');
  assert.equal(feed.status, 200);
  assert.match(feed.headers.get('Content-Type'), /application\/rss\+xml/);
  const xml = await feed.text();
  assert.equal(xml.match(/<item>/g)?.length, 1);
  assert.match(xml, /<title>One &amp; Two<\/title>/);
  assert.match(xml, /<guid isPermaLink="false">https:\/\/dropweek.example\/#offer-active<\/guid>/);
  assert.match(xml, /Claim by/);
  offer.verifiedAt = stamp(-500);
  sql.prepare('UPDATE tracker_state SET snapshot=? WHERE id=1').run(JSON.stringify({ events, checkedAt: stamp(0), stores: {} }));
  assert.equal(await (await call('/giveaways.xml')).text(), xml);
  assert.equal(await (await call('/giveaways.xml',{method:'HEAD'})).text(), '');
  assert.equal((await call('/calendar/stale.ics')).status, 404);
  assert.match(await (await call('/')).text(), /rel="alternate" type="application\/rss\+xml"/);
});

test('page clocks follow the source warning boundary without inventing freshness or affecting unrelated pages', async t => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  const { call, sql } = setup();
  const stamp = offset => new Date(now + offset).toISOString();
  const stores = Object.fromEntries(['steam', 'epic', 'gog'].map(store => [store, { ok: true, checkedAt: stamp(0) }]));
  const expires = stamp(300_000);
  const checkedAt = stamp(300_000 - 86_400_000);
  const save = (snapshot, ok = 1) => sql.prepare('INSERT OR REPLACE INTO tracker_state (id,snapshot,last_attempt,refresh_ok) VALUES(1,?,?,?)')
    .run(JSON.stringify(snapshot), stamp(0), ok);
  const metadata = (html, name) => html.match(new RegExp('<meta name="' + name + '" content="([^"]+)"'))?.[1];
  save({ events: [], stores: { ...stores, gog: { ok: true, checkedAt } } });
  const home = await (await call('/')).text();
  assert.equal(metadata(home, 'server-time'), stamp(0));
  assert.equal(metadata(home, 'next-change'), expires);
  assert.doesNotMatch(home, /Awaiting a fresh check from/);
  assert.match(home, /No verified giveaways to claim right now/);
  assert.equal(metadata(await (await call('/gog/')).text(), 'next-change'), expires);
  assert.equal(metadata(await (await call('/steam/')).text(), 'next-change'), stamp(3_600_000));
  assert.equal(metadata(await (await call('/archive/')).text(), 'next-change'), stamp(3_600_000));
  const game = { id: 'known', store: 'steam', appid: 123, title: 'Known', category: 'keep',
    start: stamp(-3_600_000), end: stamp(86_400_000), verifiedAt: stamp(0), storeUrl: 'https://store.steampowered.com/app/123/' };
  save({ events: [game], stores: { ...stores, gog: { ok: true, checkedAt } } });
  const detail = await (await call('/game/known/')).text();
  assert.equal(metadata(detail, 'server-time'), stamp(0));
  assert.equal(metadata(detail, 'next-change'), stamp(3_600_000));
  t.mock.timers.setTime(Date.parse(expires));
  assert.match(await (await call('/')).text(), /Awaiting a fresh check from GOG/);
  t.mock.timers.setTime(now);
  // A legacy Steam source date still drives its own page's freshness boundary.
  save({ events: [], stores: {}, checkedAt });
  assert.equal(metadata(await (await call('/steam/')).text(), 'next-change'), expires);
  save({ events: [], stores: {}, checkedAt }, 0);
  assert.equal(metadata(await (await call('/steam/')).text(), 'next-change'), stamp(3_600_000));
  for (const record of [{ ok: false, checkedAt }, { ok: true, checkedAt: '2026-12-03T12:05:00' },
    { ok: true, checkedAt: stamp(60_000) }, { ok: true, checkedAt: stamp(-86_400_000) }]) {
    save({ events: [], stores: { ...stores, gog: record } });
    const page = await (await call('/gog/')).text();
    assert.match(page, /Awaiting a fresh check from GOG/);
    assert.equal(metadata(page, 'next-change'), stamp(3_600_000));
  }
});

test('server time and event refresh boundaries match exact deadlines, strict evidence expiry and Pacific date-only transitions', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-04T12:00:00Z') });
  const { call, sql } = setup();
  const cases = [
    ['exact end', '2026-12-04T12:00:00Z', { end: '2026-12-04T12:10:00Z' }, '2026-12-04T12:10:00.000Z'],
    ['manual expiry', '2026-12-04T12:00:00Z', { verificationMethod: 'publisher', verifiedAt: '2026-12-03T12:15:00Z' }, '2026-12-04T12:15:00.000Z'],
    ['winter date', '2026-12-04T07:50:00Z', { end: null, endDate: '2026-12-04' }, '2026-12-04T08:00:00.000Z'],
    ['spring date', '2026-03-08T07:50:00Z', { end: null, endDate: '2026-03-08' }, '2026-03-08T08:00:00.000Z'],
    ['spring archive', '2026-03-09T06:50:00Z', { end: null, endDate: '2026-03-08' }, '2026-03-09T07:00:00.000Z'],
    ['fall date', '2026-11-01T06:50:00Z', { end: null, endDate: '2026-11-01' }, '2026-11-01T07:00:00.000Z'],
    ['fall archive', '2026-11-02T07:50:00Z', { end: null, endDate: '2026-11-01' }, '2026-11-02T08:00:00.000Z'],
    ['date-only start', '2026-03-09T06:50:00Z', { start: '2026-03-09' }, '2026-03-09T07:00:00.000Z'],
    ['invalid observation', '2026-12-04T12:00:00Z', { verifiedAt: '2026-12-03T12:10:00' }, '2026-12-04T13:00:00.000Z'],
    ['future observation', '2026-12-04T12:00:00Z', { verifiedAt: '2026-12-04T12:10:00Z' }, '2026-12-04T13:00:00.000Z']
  ];
  for (const [name, clock, extra, expected] of cases) {
    t.mock.timers.setTime(Date.parse(clock));
    const event = { id: 'clock', store: 'steam', appid: 123, title: 'Clock', category: 'keep',
      start: '2026-01-01T00:00:00Z', end: '2026-12-30T00:00:00Z', verifiedAt: clock,
      storeUrl: 'https://store.steampowered.com/app/123/', ...extra };
    sql.prepare('INSERT OR REPLACE INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
      .run(JSON.stringify({ events: [event], stores: {} }), clock);
    const page = await (await call('/game/clock/')).text();
    assert.equal(page.match(/<meta name="server-time" content="([^"]+)"/)[1], new Date(clock).toISOString(), name);
    assert.equal(page.match(/<meta name="next-change" content="([^"]+)"/)[1], expected, name);
    if (name.includes('observation')) assert.doesNotMatch(page, /data-offer-action="claim"/);
    else {
      t.mock.timers.setTime(Date.parse(expected));
      const changed = await (await call('/game/clock/')).text();
      if (name === 'date-only start') assert.match(changed, /data-offer-action="claim"/);
      else assert.doesNotMatch(changed, /data-offer-action="claim"/);
    }
  }
});

test('only the matching game page refreshes when an independent player-review snapshot expires',async t=>{
  const now=Date.parse('2026-12-04T12:00:00Z');
  t.mock.timers.enable({apis:['Date'],now});
  const {call,sql}=setup();
  const event={id:'reviewed',store:'steam',appid:123,productId:'123',gameSlug:'reviewed',title:'Reviewed',category:'keep',
    start:'2026-12-03T12:00:00Z',end:'2026-12-05T12:00:00Z',verifiedAt:new Date(now).toISOString(),storeUrl:'https://store.steampowered.com/app/123/'};
  const reviews={123:{appid:123,scope:'steam-purchases-all-languages',positive:100,negative:23,total:123,
    observedAt:'2026-12-03T12:05:00Z',attemptedAt:'2026-12-03T12:05:00Z'}};
  const ignored={...event,id:'not-a-game-offer',category:'unknown',appid:456,productId:'456',storeUrl:'https://store.steampowered.com/app/456/'};
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify({events:[event,ignored],playerReviews:reviews,stores:{}}),new Date(now).toISOString());
  const page=await(await call('/game/reviewed/')).text();
  assert.match(page,/data-review-expires="2026-12-04T12:05:00.000Z"/);
  assert.match(page,/name="next-change" content="2026-12-04T12:05:00.000Z"/);
  assert.match(page,/81% positive/);assert.doesNotMatch(page,/AggregateRating/);
  const home=await(await call('/')).text();
  assert.match(home,/name="next-change" content="2026-12-04T13:00:00.000Z"/);
  t.mock.timers.setTime(now+300_000);
  const stale=await(await call('/game/reviewed/')).text();
  assert.doesNotMatch(stale,/81% positive|data-review-expires/);
  assert.match(stale,/Read player reviews on Steam/);assert.match(stale,/Claim on Steam/);
});

test('archive filters work in server-rendered HTML with a usable empty state', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-04T12:00:00Z') });
  const { call, sql } = setup();
  const offer = { id: 'kept', title: 'Archive giveaway', category: 'keep', end: '2020-01-01' };
  const trial = { ...offer, id: 'trial', title: 'Archive trial', category: 'trial' };
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    // This is an already migrated test catalogue; do not import live seed offers.
    .run(JSON.stringify({ events: [offer, trial], stores: {} }), new Date().toISOString());
  const kept = await (await call('/archive/?type=keep')).text();
  assert.equal((await call('/archive?type=keep')).headers.get('Location'), origin + '/archive/?type=keep');
  assert.match(kept, /Archive giveaway/);
  assert.doesNotMatch(kept, /Archive trial/);
  assert.match(kept, /href="\/archive\/\?type=keep" aria-current="page"/);
  const trials = await (await call('/archive/?type=trial')).text();
  assert.match(trials, /Archive trial/);
  assert.doesNotMatch(trials, /Archive giveaway/);
  const all = await (await call('/archive/?type=unknown')).text();
  assert.match(all, /Archive giveaway/);
  assert.match(all, /Archive trial/);
  sql.prepare('UPDATE tracker_state SET snapshot=? WHERE id=1').run(JSON.stringify({ events: [trial], stores: {} }));
  const historicalOnly = await (await call('/archive/?type=keep')).text();
  assert.doesNotMatch(historicalOnly,/Archive giveaway|Archive trial/);
  for(const event of HISTORICAL_OFFERS) assert.ok(historicalOnly.includes('offer-'+event.id));
  assert.match(await (await call('/archive/?type=trial&store=gog')).text(), /No past GOG free trials recorded yet/);
});

test('a scheduled save conflict is observable, preserves a concurrent approval and can retry from the new revision', async t=>{
  for (const upstreamFailure of [false,true]) await t.test(upstreamFailure ? 'partial source result' : 'successful source result', async t=>{
    const scheduledTime=Date.parse('2026-12-04T12:00:00Z');
    t.mock.timers.enable({apis:['Date'],now:scheduledTime});
    const {db,sql,call}=setup();
    const old=new Date(scheduledTime-3_600_000).toISOString(), current=new Date(scheduledTime).toISOString();
    const stores=Object.fromEntries(['steam','epic','gog'].map(store=>[store,{ok:true,checkedAt:old,attemptedAt:old}]));
    sql.prepare('INSERT INTO tracker_state (id,revision,snapshot,last_attempt) VALUES(1,7,?,?)')
      .run(JSON.stringify({events:[],stores,checkedAt:old}),old);
    const warnings=t.mock.method(console,'warn',()=>{}), logs=t.mock.method(console,'info',()=>{});
    let reached, release, pause=true, failFeed=upstreamFailure;
    const entered=new Promise(resolve=>{reached=resolve;});
    const gate=new Promise(resolve=>{release=resolve;});
    const appid=184321, deadline=scheduledTime/1000+6400, recommendation='Keep this editorial recommendation.';
    const unexpected=[];
    const sources=t.mock.method(globalThis,'fetch',async value=>{
      const url=String(value);
      if (url.includes('epicgames.com')) {
        if (pause) {reached();await gate;}
        return Response.json({data:{Catalog:{searchStore:{elements:[]}}}});
      }
      if (url.includes('sections.gog.com')) return Response.json({config:{pageUrl:'/'},sections:[{sectionType:'HERO'}]});
      if (url.includes('gamerpower.com')) return new Response(null,{status:failFeed ? 503 : 201});
      if (url.includes('featuredcategories')) return Response.json({specials:{items:[]}});
      if (url.includes('IUserReviewsService')) return Response.json({response:{query_summary:{total_positive:1,total_negative:0,total_reviews:1}}});
      if (url.includes('appdetails')) return Response.json({[appid]:{success:true,data:{type:'game',steam_appid:appid,name:'Concurrent approval',is_free:false}}});
      if (new URL(url).pathname==='/app/'+appid+'/') {
        const item={item_type:0,success:1,visible:1,id:appid,appid,name:'Concurrent approval',
          best_purchase_option:{is_free_to_keep:1,final_price_in_cents:'0',free_to_keep_ends:deadline}};
        const props=JSON.stringify({rgPayloads:[{rgStoreItems:[item]}]}).replaceAll('"','&quot;');
        return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="'+props+'"></div>');
      }
      unexpected.push(url);throw new Error('Unexpected test request');
    });
    const pending=worker.scheduled({scheduledTime},{DB:db}).then(()=>null,error=>error);
    await entered;
    try {
      const approval=await call('/ops/approve',{method:'POST',headers:{'X-Dropweek-Key':'test-key'},
        body:JSON.stringify({appid,category:'keep',recommendation})});
      assert.equal(approval.status,200);
      const approved=sql.prepare('SELECT * FROM tracker_state WHERE id=1').get();
      assert.equal(approved.revision,8);
      release();
      const error=await pending;
      assert.match(error?.message || '',/Scheduled catalogue refresh was not saved/);
      assert.deepEqual(sql.prepare('SELECT * FROM tracker_state WHERE id=1').get(),approved);
      assert.equal(logs.mock.callCount(),0,'an unsaved result is not reported as a saved source check');
      assert.equal(warnings.mock.callCount(),1);
      assert.deepEqual(JSON.parse(warnings.mock.calls[0].arguments[0]),{
        event:'catalog_refresh',attemptedAt:current,ok:false,saved:false,reason:'revision_conflict',revision:7
      });
      assert.doesNotMatch(warnings.mock.calls[0].arguments[0],/test-key|HTTP 503|editorial|lastErrors/);
      // A deliberate retry reads the winning approval and performs new source checks.
      pause=false;failFeed=false;
      const requests=sources.mock.callCount();
      await worker.scheduled({scheduledTime},{DB:db});
      const retried=sql.prepare('SELECT * FROM tracker_state WHERE id=1').get();
      const catalog=JSON.parse(retried.snapshot);
      assert.equal(retried.revision,9);assert.equal(retried.last_attempt,current);
      assert.equal(catalog.checkedAt,current);
      assert.equal(catalog.events.find(event=>event.appid===appid).recommendation,recommendation);
      assert.ok(Object.values(catalog.stores).every(store=>store.ok && store.checkedAt===current));
      assert.ok(sources.mock.callCount()>requests);
      assert.equal(logs.mock.callCount(),1);
      assert.equal(JSON.parse(logs.mock.calls[0].arguments[0]).saved,true);
      const afterRetry=sources.mock.callCount();
      await worker.scheduled({scheduledTime},{DB:db});
      assert.equal(sources.mock.callCount(),afterRetry,'the saved retry still suppresses a duplicate cron');
      assert.equal(warnings.mock.callCount(),1);assert.equal(logs.mock.callCount(),1);
      assert.deepEqual(unexpected,[]);
    } finally {release();await pending;sql.close();}
  });
});

test('hourly Worker checks initialize D1, publish verified offers and keep them on upstream failure', async t=>{
  const {db,sql,call}=setup({migrate:false});
  const scheduledTime=Date.now();
  t.mock.timers.enable({apis:['Date'],now:scheduledTime});
  const logs=t.mock.method(console,'info',()=>{});
  const deadline=Math.floor(scheduledTime/1000)+6400;
  const appid=184321;
  const game={item_type:0, success:1, visible:1, id:appid, appid, name:'Clockwork',
    best_purchase_option:{is_free_to_keep:1, final_price_in_cents:'0', free_to_keep_ends:deadline}};
  let failFeed=false;
  const sources=t.mock.method(globalThis,'fetch',async url=>{
    if (url.includes('epicgames.com')) return Response.json({data:{Catalog:{searchStore:{elements:[]}}}});
    if (url.includes('sections.gog.com')) return Response.json({config:{pageUrl:'/'},sections:[{sectionType:'HERO'}]});
    if (url.includes('gamerpower.com')) return new Response(null,{status:failFeed ? 503 : 201});
    if (url.includes('featuredcategories')) return Response.json({specials:{items:[{name:game.name, id:appid, type:0, discount_percent:100}]}});
    if (url.includes('appdetails')) return Response.json({[appid]:{success:true, data:{type:'game', steam_appid:appid, name:game.name, is_free:false}}});
    const id=Number(new URL(url).pathname.split('/')[2]);
    const item=id===appid ? game : {item_type:0, success:1, visible:1, id, appid:id, name:'Previous game'};
    const props=JSON.stringify({rgPayloads:[{rgStoreItems:[item]}]}).replaceAll('"','&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="'+props+'"></div>');
  });
  await worker.scheduled({scheduledTime},{DB:db});
  const catalog=await (await call('/api/catalog')).json();
  const offer=catalog.events.find(event=>event.appid===appid);
  assert.equal(offer.category,'keep');
  assert.equal(offer.end,new Date(deadline*1000).toISOString());
  assert.equal(catalog.refreshFailed,false);
  assert.ok(sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='activity_breakdowns'").get());
  const calls=sources.mock.callCount();
  await worker.scheduled({scheduledTime},{DB:db});
  assert.equal(sources.mock.callCount(),calls);
  // A later Wrangler migration must still succeed on a bootstrapped database.
  sql.exec(readFileSync('drizzle/0000_tracker.sql','utf8'));
  sql.exec(readFileSync('drizzle/0001_activity_breakdowns.sql','utf8'));
  failFeed=true;
  t.mock.timers.tick(3_600_000);
  await assert.rejects(worker.scheduled({scheduledTime:scheduledTime+3_600_000},{DB:db}),/refresh failed/);
  const failed=await (await call('/api/catalog')).json();
  assert.equal(failed.refreshFailed,true);
  assert.equal(failed.checkedAt,catalog.checkedAt);
  assert.equal(failed.stores.steam.ok,false);
  assert.equal(failed.stores.gog.ok,true);
  assert.equal(failed.stores.epic.ok,true);
  const independentlyChecked=failed.events.find(event=>event.id===offer.id);
  assert.equal(independentlyChecked.verifiedAt,new Date(scheduledTime+3_600_000).toISOString());
  assert.deepEqual(failed.events.map(event=>event.id===offer.id ? {...event,verifiedAt:offer.verifiedAt} : event),catalog.events);
  const failedStatus=await (await call('/ops/status',{headers:{'X-Dropweek-Key':'test-key'}})).json();
  assert.equal(failedStatus.health.stores.steam.consecutiveFailures,1);
  assert.deepEqual(failedStatus.health.stores.steam.lastErrors,['www.gamerpower.com returned HTTP 503']);
  const callsAfterFailure=sources.mock.callCount();
  await worker.scheduled({scheduledTime:scheduledTime+3_600_000},{DB:db});
  assert.equal(sources.mock.callCount(),callsAfterFailure);
  assert.equal(logs.mock.callCount(),2);
  assert.doesNotMatch(logs.mock.calls.map(call=>call.arguments[0]).join('\n'),/HTTP 503|lastErrors|test-key/);
  const saved=JSON.parse(sql.prepare('SELECT snapshot FROM tracker_state WHERE id=1').get().snapshot);
  assert.equal(saved.stores.steam.consecutiveFailures,1);
  // A corrupt future attempt timestamp must not prevent the next real refresh.
  sql.prepare('UPDATE tracker_state SET last_attempt=? WHERE id=1').run(new Date(scheduledTime+86_400_000).toISOString());
  failFeed=false;
  t.mock.timers.tick(3_600_000);
  await worker.scheduled({scheduledTime:scheduledTime+7_200_000},{DB:db});
  const recovered=await (await call('/ops/status',{headers:{'X-Dropweek-Key':'test-key'}})).json();
  assert.equal(recovered.health.stores.steam.consecutiveFailures,0);
  assert.deepEqual(recovered.health.stores.steam.lastErrors,[]);
});
