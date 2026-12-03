import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';
const compiled = await build({entryPoints:['src/worker.mjs'],bundle:true,write:false,format:'esm',platform:'browser',
  plugins:[{name:'test-assets',setup(b){
    b.onResolve({filter:/^dropweek:assets$/},()=>({path:'assets',namespace:'stub'}));
    b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export default {}'}));
  }}]});
const {default:worker} = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const origin = 'https://dropweek.example';
function setup() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('drizzle/0000_tracker.sql','utf8'));
  const db={prepare(query) {
    const statement=sql.prepare(query);
    const bind=(...params)=>({bind,first:()=>statement.get(...params),all:()=>({results:statement.all(...params)}),
      run:()=>({meta:statement.run(...params)})});
    return bind();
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
