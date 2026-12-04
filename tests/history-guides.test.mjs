import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { HISTORICAL_OFFERS, withHistoricalOffers } from '../src/history.mjs';
import { GUIDES } from '../src/guides.mjs';
import { gamePath, claimUrl } from '../src/games.mjs';
import { recentlyVerified, statusOf } from '../src/events.mjs';
import { giveawayFeed } from '../src/feed.mjs';
import { resolveSignal } from '../src/analytics.mjs';
import { renderArchive, renderGame, renderGuide, renderGuides, renderHome } from '../src/render.mjs';
const origin='https://example.test', now=new Date('2026-12-04T12:00:00Z');

const compiled=await build({entryPoints:['src/worker.mjs'],bundle:true,write:false,format:'esm',platform:'browser',loader:{'.sql':'text'},
  plugins:[{name:'assets',setup(b){b.onResolve({filter:/^dropweek:assets$/},()=>({path:'assets',namespace:'stub'}));
    b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export default {}'}));}}]});
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));

test('historical additions retain independent source evidence and cannot become current claim offers',()=>{
  assert.ok(HISTORICAL_OFFERS.length >= 6);
  assert.equal(new Set(HISTORICAL_OFFERS.map(e=>e.id)).size,HISTORICAL_OFFERS.length);
  const catalog=withHistoricalOffers({events:[],stores:{}});
  for(const event of HISTORICAL_OFFERS){
    assert.equal(event.category,'keep');
    assert.equal(event.historical,true);
    assert.equal(event.verifiedAt,undefined,'reviewing an old announcement is not a live claim verification');
    assert.ok(claimUrl(event));
    assert.ok(event.summary && event.historyReview.sources.some(s=>s.url===event.sourceUrl));
    assert.ok(Number.isFinite(Date.parse(event.historyReview.checkedAt)));
    assert.ok(Date.parse(event.start)<=Date.parse(event.end||event.endDate));
    assert.ok(Date.parse(event.end||event.endDate)<Date.parse(event.historyReview.checkedAt));
    assert.ok(event.historyReview.sources.every(s=>/^https:\/\//.test(s.url)&&s.title));
    assert.equal(statusOf(event,now),'ended');
    const accidentalRenewal={...event,verifiedAt:now.toISOString(),start:now.toISOString(),end:'2030-01-01T12:00:00Z',endDate:undefined};
    assert.equal(recentlyVerified(accidentalRenewal,now),false);
    assert.equal(statusOf(accidentalRenewal,now),'ended');
    const detail=renderGame(catalog,now,origin,event.gameSlug);
    assert.match(detail,/Giveaway ended/);
    assert.match(detail,/Historical giveaway documented from an official announcement/);
    assert.match(detail,/Sources reviewed/);
    assert.doesNotMatch(detail,/data-offer-action="claim"|data-claim-guide=/);
    assert.ok(detail.includes(event.sourceUrl.replaceAll('&','&amp;')));
    assert.ok(renderArchive(catalog,now,origin,'keep',event.store).includes(gamePath(event,catalog)));
  }
  assert.doesNotMatch(giveawayFeed(catalog,now,origin),/<item>/);
  assert.doesNotMatch(renderHome(catalog,now,origin),/class="history-entry"|data-event-id=/,'retrospective additions must not be presented as recently ended or current offers');
});

test('history is additive, idempotent and never overwrites a saved campaign or its freshness',()=>{
  const first=HISTORICAL_OFFERS[0];
  const saved={...first,title:'Saved authoritative title',historical:false,verifiedAt:'2026-01-01T12:00:00Z'};
  const stores={epic:{ok:false,checkedAt:'2026-01-01T12:00:00Z'}};
  const catalog={events:[saved],stores,checkedAt:'2026-01-01T12:00:00Z'};
  const before=JSON.stringify(catalog), combined=withHistoricalOffers(catalog);
  assert.equal(JSON.stringify(catalog),before);
  assert.equal(combined.events.filter(e=>e.id===first.id).length,1);
  assert.equal(combined.events[0],saved);
  assert.equal(combined.checkedAt,catalog.checkedAt);
  assert.equal(combined.stores,stores);
  assert.deepEqual(withHistoricalOffers(combined),combined);
  const alternate={...saved,id:'other-recorded-id'};
  assert.equal(withHistoricalOffers({events:[alternate]},[first]).events.length,1);
});

test('history deduplicates equivalent deadlines and GOG banner claims while preserving distinct offer types and precision',()=>{
  const source=HISTORICAL_OFFERS.find(event=>event.store==='gog' && event.end);
  for(const end of [new Date(source.end).toISOString(),source.end.replace('Z','+00:00')]){
    const saved={...source,id:'existing-live-catalogue-id',historical:false,end,claimUrl:'https://www.gog.com/en/#giveaway'};
    assert.deepEqual(withHistoricalOffers({events:[saved]},[source]).events,[saved]);
    const trial={...saved,category:'trial'};
    assert.equal(withHistoricalOffers({events:[trial]},[source]).events.length,2);
    const dateOnly={...saved,end:undefined,endDate:source.end.slice(0,10)};
    assert.equal(withHistoricalOffers({events:[dateOnly]},[source]).events.length,2);
    const distinct={...saved,end:new Date(Date.parse(source.end)+1000).toISOString()};
    assert.equal(withHistoricalOffers({events:[distinct]},[source]).events.length,2);
  }
});

test('historical page views can be counted but retrospective offers cannot generate claim signals',()=>{
  const old=HISTORICAL_OFFERS[0];
  const live={...old,id:'new-live-campaign',historical:false,verifiedAt:now.toISOString(),start:now.toISOString(),end:'2026-12-10T12:00:00Z'};
  const catalog={events:[old,live]},path='/game/'+old.gameSlug+'/';
  assert.equal(resolveSignal({action:'game_view',path},catalog).action,'game_view');
  assert.equal(resolveSignal({action:'claim',path,offerId:old.id},catalog),null);
  assert.equal(resolveSignal({action:'claim',path,offerId:live.id},catalog).action,'claim');
});

test('bundled history works with existing live databases without writes or new refresh timestamps',async()=>{
  let reads=0;
  const catalog={events:[],stores:{},checkedAt:'2026-12-01T12:00:00Z'};
  const DB={prepare(query){assert.match(query,/^SELECT \* FROM tracker_state/);reads++;
    return {first:()=>({revision:7,snapshot:JSON.stringify(catalog),candidates:'[]',refresh_ok:1,last_attempt:catalog.checkedAt})};}};
  const call=path=>worker.fetch(new Request(origin+path),{DB},{waitUntil(){}});
  const api=await(await call('/api/catalog')).json();
  assert.equal(api.checkedAt,catalog.checkedAt);
  assert.equal(api.events.length,HISTORICAL_OFFERS.length);
  const sitemap=await(await call('/sitemap.xml')).text();
  for(const event of HISTORICAL_OFFERS){
    const path=gamePath(api.events.find(saved=>saved.id===event.id),api);
    assert.ok(sitemap.includes('<loc>'+origin+path+'</loc>'));
    assert.equal((await call(path)).status,200);
    assert.equal((await call('/calendar/'+event.id+'.ics')).status,410);
  }
  assert.doesNotMatch(await(await call('/giveaways.xml')).text(),/<item>/);
  assert.ok(reads>0);
});

test('guides work without catalogue storage, have canonical breadcrumbs and expose navigable sources',async()=>{
  const DB={prepare(){throw new Error('Guides must not read the catalogue');}};
  const call=(path,method='GET')=>worker.fetch(new Request(origin+path,{method}),{DB},{waitUntil(){}});
  const paths=['/guides/',...GUIDES.map(g=>'/guides/'+g.slug+'/')];
  const index=renderGuides(origin);
  for(const guide of GUIDES){
    assert.ok(index.includes('/guides/'+guide.slug+'/'));
    assert.ok(guide.sources.length>=2);
    const ids=guide.sections.map(s=>s.id);
    assert.equal(new Set(ids).size,ids.length);
    assert.ok(!ids.includes('official-sources'));
    const html=renderGuide(guide.slug,origin);
    for(const id of ids){assert.ok(html.includes('href="#'+id+'"'));assert.ok(html.includes('id="'+id+'" tabindex="-1"'));}
    const graph=JSON.parse(html.match(/application\/ld\+json">(.*?)<\/script>/s)[1])['@graph'];
    assert.equal(graph[1].itemListElement.at(-1).item,origin+'/guides/'+guide.slug+'/');
    assert.equal(graph[0].name,guide.title);
    assert.doesNotMatch(html,/data-offer-action="claim"|name="robots" content="noindex"/);
  }
  for(const path of paths){
    const response=await call(path);assert.equal(response.status,200);
    assert.ok((await response.text()).includes('rel="canonical" href="'+origin+path+'"'));
    assert.equal(await(await call(path,'HEAD')).text(),'');
    const redirect=await call(path.slice(0,-1));assert.equal(redirect.status,308);assert.equal(redirect.headers.get('Location'),origin+path);
  }
  assert.equal((await call('/guides/not-a-guide/')).status,404);
  assert.equal((await call('/guides/claim-free-steam-games/extra/')).status,404);
  assert.equal(renderGuide('missing',origin),null);
  assert.doesNotMatch(renderGuide(GUIDES[0].slug,'http://127.0.0.1:52163'),/application\/ld\+json|rel="canonical"/);
});
