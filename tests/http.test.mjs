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
  const title = 'Free Steam Game Giveaways – Limited-Time Offers | Dropweek';
  assert.ok(home.includes('<title>' + title + '</title>'));
  assert.ok(home.includes('<meta property="og:title" content="' + title + '"'));
  assert.match(home, /<meta name="description" content="[^"]*free Steam game[^"]*giveaway/i);
  const heading = home.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '';
  assert.match(heading.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '), /free steam game giveaways/i);
  assert.match(await (await call('/archive/')).text(),/Earlier offer/);
  const calendar=await call('/calendar/checked-keep.ics');
  assert.equal(calendar.status,200);
  assert.match(await calendar.text(),/BEGIN:VALARM/);
  assert.equal((await call('/calendar/ended.ics')).status,410);
  assert.equal((await call('/ops/status')).status,401);
  assert.equal((await call('/ops/status',{headers:{'X-Dropweek-Key':'test-key'}})).status,200);
  assert.equal((await call('/missing')).status,404);
  assert.match(await (await call('/sitemap.xml')).text(),/archive/);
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

test('the RSS feed lists only currently verified giveaways and keeps the same ID across checks', async () => {
  const { call, sql } = setup();
  const now = Date.now();
  const stamp = offset => new Date(now + offset).toISOString();
  const offer = { id: 'active', title: 'One & Two', appid: 123, category: 'keep', start: stamp(-7200000),
    end: stamp(3600000), verifiedAt: stamp(-1000), storeUrl: 'https://store.steampowered.com/app/123/' };
  const events = [offer, { ...offer, id: 'trial', category: 'trial' }, { ...offer, id: 'expired', end: stamp(-30000) },
    { ...offer, id: 'stale', verifiedAt: stamp(-90000000) }, { ...offer, id: 'later', start: stamp(30000) }];
  const snapshot = JSON.stringify({ checkedAt: stamp(0), events });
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
  sql.prepare('UPDATE tracker_state SET snapshot=? WHERE id=1').run(JSON.stringify({ events, checkedAt: stamp(0) }));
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
  const deadline=Math.floor(scheduledTime/1000)+6400;
  const appid=184321;
  const game={item_type:0, success:1, visible:1, id:appid, appid, name:'Clockwork',
    best_purchase_option:{is_free_to_keep:1, final_price_in_cents:'0', free_to_keep_ends:deadline}};
  let failFeed=false;
  const sources=t.mock.method(globalThis,'fetch',async url=>{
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
  await assert.rejects(worker.scheduled({scheduledTime:scheduledTime+3_600_000},{DB:db}),/refresh failed/);
  const failed=await (await call('/api/catalog')).json();
  assert.equal(failed.refreshFailed,true);
  assert.equal(failed.checkedAt,catalog.checkedAt);
  assert.deepEqual(failed.events,catalog.events);
});
