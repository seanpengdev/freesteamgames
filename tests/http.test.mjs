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
function setup({migrate = true} = {}) {
  const sql = new DatabaseSync(':memory:');
  if (migrate) sql.exec(readFileSync('drizzle/0000_tracker.sql','utf8'));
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
  return { db, sql, call:(path,init={})=>worker.fetch(new Request(origin+path,init),
    {DB:db,DROPWEEK_WRITE_KEY:'test-key'},{waitUntil:()=>{}}) };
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
  for (const path of ['/archive/', '/steam/', '/gog/', '/epic/', '/game/example-and-co/'])
    assert.ok(sitemap.includes('<loc>'+origin+path+'</loc>'));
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
  assert.deepEqual(catalog.events.filter(event => event.store === 'steam').map(e => e.id), [old.id]);
  assert.equal(catalog.events.find(event => event.id === old.id).gameSlug,'previously-published');
  assert.ok(catalog.stores.epic.checkedAt && catalog.stores.gog.checkedAt);
  set({ events:[old], checkedAt, stores:catalog.stores });
  catalog = await (await call('/api/catalog')).json();
  assert.equal(catalog.events.length, 1);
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

test('archive filters work in server-rendered HTML with a usable empty state', async () => {
  const { call, sql } = setup();
  const offer = { id: 'kept', title: 'Archive giveaway', category: 'keep', end: '2020-01-01' };
  const trial = { ...offer, id: 'trial', title: 'Archive trial', category: 'trial' };
  sql.prepare('INSERT INTO tracker_state (id,snapshot,last_attempt) VALUES(1,?,?)')
    .run(JSON.stringify({ events: [offer, trial] }), new Date().toISOString());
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
  sql.prepare('UPDATE tracker_state SET snapshot=? WHERE id=1').run(JSON.stringify({ events: [trial] }));
  assert.match(await (await call('/archive/?type=keep')).text(), /No past free-to-keep giveaways/);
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
  const calls=sources.mock.callCount();
  await worker.scheduled({scheduledTime},{DB:db});
  assert.equal(sources.mock.callCount(),calls);
  // A later Wrangler migration must still succeed on a bootstrapped database.
  sql.exec(readFileSync('drizzle/0000_tracker.sql','utf8'));
  failFeed=true;
  t.mock.timers.tick(3_600_000);
  await assert.rejects(worker.scheduled({scheduledTime:scheduledTime+3_600_000},{DB:db}),/refresh failed/);
  const failed=await (await call('/api/catalog')).json();
  assert.equal(failed.refreshFailed,true);
  assert.equal(failed.checkedAt,catalog.checkedAt);
  assert.equal(failed.stores.steam.ok,false);
  assert.equal(failed.stores.gog.ok,true);
  assert.equal(failed.stores.epic.ok,true);
  assert.deepEqual(failed.events,catalog.events);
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
