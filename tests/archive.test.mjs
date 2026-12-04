import { HISTORICAL_OFFERS } from '../src/history.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { renderArchive, renderHome } from '../src/render.mjs';

const now = new Date('2026-12-03T12:00:00Z');
const origin = 'https://dropweek.example';
const stores = ['steam','epic','gog'];
const checks = Object.fromEntries(stores.map(store=>[store,{ok:true,checkedAt:now.toISOString()}]));
function offer(store, category = 'keep', extra = {}) {
  const id = store + '-' + category;
  const urls = {steam:'https://store.steampowered.com/app/123/',epic:'https://store.epicgames.com/en-US/p/'+id,gog:'https://www.gog.com/en/game/'+id};
  return {id,store,category,title:id,productId:store === 'steam' ? '123' : id,start:'2026-11-01T12:00:00Z',end:'2026-11-30T12:00:00Z',
    verifiedAt:now.toISOString(),storeUrl:urls[store],sourceUrl:urls[store],...extra};
}
const events = stores.flatMap(store=>[offer(store),offer(store,'trial')]);
const catalog = records => ({events:records,stores:checks,checkedAt:now.toISOString()});
const rowIds = html => [...html.matchAll(/id="offer-([^"]+)" data-archive-row/g)].map(match=>match[1]);

test('store-page archive links keep their store and the all-store page stays unfiltered', () => {
  const data = catalog(events);
  for (const store of stores) {
    const html = renderHome(data,now,origin,store);
    assert.match(html,new RegExp('class="archive-link" href="/archive/\\?type=keep&amp;store='+store+'"'));
    assert.match(html,/<h1>FREE GAME <em>TO KEEP<\/em><\/h1>/);
  }
  assert.match(renderHome(data,now,origin),/class="archive-link" href="\/archive\/\?type=keep"/);
});

test('archive store and offer-type filters combine and preserve each other in their links', () => {
  for (const store of stores) {
    for (const type of ['all','keep','trial']) {
      const html = renderArchive(catalog(events),now,origin,type,store);
      const expected = events.filter(event=>event.store===store && (type==='all'||event.category===type)).map(event=>event.id);
      assert.deepEqual(rowIds(html).sort(),expected.sort());
      assert.match(html,/rel="canonical" href="https:\/\/dropweek.example\/archive\/"/);
      const typeNav = html.match(/<nav class="archive-filters" aria-label="Filter by offer type">([\s\S]*?)<\/nav>/)[1];
      assert.match(typeNav,new RegExp('href="/archive/\\?type=keep&amp;store='+store+'"'));
      assert.match(typeNav,new RegExp('href="/archive/\\?type=trial&amp;store='+store+'"'));
      assert.match(typeNav,new RegExp('href="/archive/\\?store='+store+'"'));
      const storeNav = html.match(/aria-label="Filter archive by store">([\s\S]*?)<\/nav>/)[1];
      const prefix = type === 'all' ? '' : 'type='+type+'&amp;';
      for (const nextStore of stores) assert.ok(storeNav.includes('href="/archive/?'+prefix+'store='+nextStore+'"'));
      assert.ok(storeNav.includes('href="/archive/'+(type==='all'?'':'?type='+type)+'"'));
    }
  }
});

test('trial status lists are scoped to the selected store and empty filters provide a way back', () => {
  const data = catalog([
    offer('steam'),
    offer('steam','trial',{id:'steam-live',title:'Steam Live',end:'2026-12-07T12:00:00Z'}),
    offer('epic','trial',{id:'epic-live',title:'Epic Live',end:'2026-12-07T12:00:00Z'}),
    offer('gog','trial',{id:'gog-future',title:'GOG Future',start:'2026-12-05T12:00:00Z',end:'2026-12-07T12:00:00Z'})
  ]);
  const steam = renderArchive(data,now,origin,'trial','steam');
  assert.match(steam,/Current free trials/);
  assert.match(steam,/Steam Live/);
  assert.doesNotMatch(steam,/Epic Live|GOG Future/);
  assert.match(steam,/No past Steam free trials recorded yet/);
  assert.match(steam,/href="\/archive\/\?type=trial">View trial history from all stores/);
  const gog = renderArchive(data,now,origin,'keep','gog');
  assert.deepEqual(rowIds(gog),[]);
  assert.match(gog,/No past GOG free-to-keep giveaways recorded yet/);
  assert.match(gog,/href="\/archive\/\?type=keep">View past giveaways from all stores/);
});

test('unknown store parameters fall back to all stores without reflecting the input', () => {
  const invalid = '"><script>alert(1)</script>';
  const html = renderArchive(catalog(events),now,origin,'keep',invalid);
  assert.equal(rowIds(html).length,3);
  assert.match(html,/href="\/archive\/\?type=keep" aria-current="page">All stores/);
  assert.doesNotMatch(html,/alert\(1\)|&lt;script|%3Cscript/);
  assert.deepEqual(rowIds(renderArchive(catalog(events),now,origin,'keep',' STEAM ')),['steam-keep']);
});

const compiled = await build({entryPoints:['src/worker.mjs'],bundle:true,write:false,format:'esm',platform:'browser',loader:{'.sql':'text'},
  plugins:[{name:'test-assets',setup(builder){
    builder.onResolve({filter:/^dropweek:assets$/},()=>({path:'assets',namespace:'stub'}));
    builder.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export default {}'}));
  }}]});
const {default:worker} = await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const DB = {prepare(){return {first(){return {revision:1,candidates:'[]',refresh_ok:1,snapshot:JSON.stringify(catalog(events))};}};}};
const request = path => worker.fetch(new Request(origin+path),{DB},{waitUntil(){}});

test('HTTP archive queries reach the renderer while sitemap and canonical use the base archive URL', async () => {
  const response = await request('/archive/?type=keep&store=epic');
  assert.equal(response.status,200);
  const html = await response.text();
  assert.deepEqual(rowIds(html).sort(),['epic-keep',...HISTORICAL_OFFERS.filter(event=>event.store==='epic').map(event=>event.id)].sort());
  assert.match(html,/rel="canonical" href="https:\/\/dropweek.example\/archive\/"/);
  const redirect = await request('/archive?type=trial&store=gog');
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('Location'),origin+'/archive/?type=trial&store=gog');
  const sitemap = await (await request('/sitemap.xml')).text();
  assert.match(sitemap,/<loc>https:\/\/dropweek.example\/archive\/<\/loc>/);
  assert.doesNotMatch(sitemap,/type=|store=/);
});
