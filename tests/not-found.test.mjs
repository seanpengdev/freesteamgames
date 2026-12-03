import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { renderNotFound } from '../src/render.mjs';

const compiled = await build({entryPoints:['src/worker.mjs'],bundle:true,write:false,format:'esm',platform:'browser',
  loader:{'.sql':'text'}, plugins:[{name:'test-assets',setup(builder){
    builder.onResolve({filter:/^dropweek:assets$/},()=>({path:'assets',namespace:'stub'}));
    builder.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export default {}'}));
  }}]});
const {default:worker} = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const origin = 'https://dropweek.example';
function database(events = []) {
  return {prepare(){return {first(){return {revision:1,candidates:'[]',refresh_ok:1,
    snapshot:JSON.stringify({events,stores:{},checkedAt:new Date().toISOString()})};}};}};
}
const request = (path, init = {}, DB = database()) => worker.fetch(new Request(origin+path,init),
  {DB,DROPWEEK_WRITE_KEY:'test-key'},{waitUntil(){}});

test('branded missing pages offer useful recovery links without canonical or game metadata', () => {
  for (const kind of ['page','game']) {
    const html = renderNotFound(origin,kind);
    assert.match(html,/<body data-page="not-found">/);
    assert.match(html,/<meta name="robots" content="noindex">/);
    assert.match(html,/href="\/">Browse giveaways/);
    assert.match(html,/href="\/archive\/">Search the archive/);
    assert.match(html,/<p class="hero-kicker">404<\/p>/);
    assert.doesNotMatch(html,/rel="canonical"|application\/ld\+json|property="og:url"|data-offer-action/);
  }
});

test('unknown normal pages return real HTML 404 without reading unavailable storage and HEAD has no body', async () => {
  let reads = 0;
  const DB = {prepare(){reads++;throw new Error('private storage detail');}};
  for (const path of ['/missing','/not-a-page/','/missing/?next=%3Cscript%3Ealert(1)%3C/script%3E']) {
    const get = await request(path,{},DB);
    assert.equal(get.status,404);
    assert.equal(get.headers.get('Content-Type'),'text/html; charset=utf-8');
    assert.equal(get.headers.get('X-Robots-Tag'),'noindex');
    assert.equal(get.headers.get('Cache-Control'),'no-store');
    const html = await get.text();
    assert.match(html,/Page <em>not found<\/em>/);
    assert.doesNotMatch(html,/private storage detail|alert\(1\)|name="next-change"/);
    const head = await request(path,{method:'HEAD'},DB);
    assert.equal(head.status,404);
    assert.equal(head.headers.get('Content-Type'),get.headers.get('Content-Type'));
    assert.equal(head.headers.get('X-Robots-Tag'),'noindex');
    assert.equal(await head.text(),'');
  }
  assert.equal(reads,0);
});

test('missing games return HTML 404 while existing expired game pages remain useful 200 responses', async () => {
  const old = {id:'old-offer',title:'Old Game',gameSlug:'old-game',store:'steam',category:'keep',
    start:'2020-01-01T00:00:00Z',end:'2020-01-05T00:00:00Z',verifiedAt:'2020-01-02T00:00:00Z',
    storeUrl:'https://store.steampowered.com/app/123/'};
  const DB = database([old]);
  const missing = await request('/game/missing/',{},DB);
  assert.equal(missing.status,404);
  assert.match(await missing.text(),/Game <em>not found<\/em>/);
  const head = await request('/game/missing/',{method:'HEAD'},DB);
  assert.equal(head.status,404);
  assert.equal(await head.text(),'');
  const redirect = await request('/game/missing',{},DB);
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('Location'),origin+'/game/missing/');
  const expired = await request('/game/old-game/',{},DB);
  assert.equal(expired.status,200);
  const html = await expired.text();
  assert.match(html,/Giveaway ended/);
  assert.match(html,/rel="canonical" href="https:\/\/dropweek.example\/game\/old-game\/"/);
  assert.doesNotMatch(html,/name="robots" content="noindex"/);
  assert.equal((await request('/calendar/old-offer.ics',{},DB)).status,410);
});

test('API, feed, calendar and resource errors keep their existing non-HTML response semantics', async () => {
  for (const [path,message] of [
    ['/api/missing','Page not found'], ['/calendar/missing.ics','Calendar event not found'],
    ['/calendar/not-a-calendar','Page not found'], ['/giveaways.xml?store=unknown','Unknown store'],
    ['/media/missing.png','Page not found'], ['/missing.js','Page not found'], ['/fonts/missing.woff2','Page not found']
  ]) {
    const get = await request(path);
    assert.equal(get.status,404);
    assert.match(get.headers.get('Content-Type'),/^text\/plain/);
    assert.equal(await get.text(),message);
    const head = await request(path,{method:'HEAD'});
    assert.equal(head.status,404);
    assert.equal(await head.text(),'');
  }
  const ops = await request('/ops/missing',{headers:{'X-Dropweek-Key':'test-key'}});
  assert.equal(ops.status,404);
  assert.deepEqual(await ops.json(),{error:'Unknown operation'});
  assert.equal((await request('/ops/missing')).status,401);
  assert.equal((await request('/signals')).status,405);
  assert.equal((await request('/missing',{method:'POST'})).status,405);
});
