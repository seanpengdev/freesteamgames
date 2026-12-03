import assert from 'node:assert/strict';
import test from 'node:test';
import { renderHome, renderGame, renderArchive, renderVerification } from '../src/render.mjs';

const origin = 'https://dropweek.example';
const now = new Date('2026-12-03T13:00:00Z');
const fallback = origin + '/media/social-preview.png';
function event(extra = {}) {
  return { id:'seo-check', productId:'seo-product', gameSlug:'seo-check', title:'A Game', store:'epic',
    category:'keep', start:'2026-12-02T12:00:00Z', end:'2026-12-07T12:00:00Z', verifiedAt:now.toISOString(),
    region:'US', storeUrl:'https://store.epicgames.com/en-US/p/seo-check', ...extra };
}
function game(extra = {}, base = origin) {
  return renderGame({events:[event(extra)]},now,base,'seo-check');
}
function meta(html, key) {
  return html.match(new RegExp('<meta (?:property|name)="' + key + '" content="([^"]*)"'))?.[1];
}
function graph(html) {
  const json = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1];
  return json ? JSON.parse(json)['@graph'] : null;
}

test('game sharing metadata escapes titles while preserving raw query parameters in JSON-LD image URLs', () => {
  const title = 'Rift & "Echo" </script><script>alert(1)</script>';
  const artwork = 'https://cdn1.epicgames.com/art.jpg?resize=1&w=960&quality=85';
  const html = game({title,hero:artwork,summary:'A <strange> & curious adventure.'});
  assert.equal(meta(html,'og:image'),artwork.replaceAll('&','&amp;'));
  assert.equal(meta(html,'twitter:image'),meta(html,'og:image'));
  assert.equal(meta(html,'twitter:card'),'summary_large_image');
  assert.equal(meta(html,'twitter:title'),meta(html,'og:title'));
  assert.equal(meta(html,'twitter:description'),meta(html,'og:description'));
  assert.equal(meta(html,'twitter:image:alt'),meta(html,'og:image:alt'));
  assert.match(meta(html,'og:title'),/Rift &amp; &quot;Echo&quot; &lt;\/script&gt;/);
  assert.doesNotMatch(html,/<script>alert\(1\)|&amp;amp;/);
  assert.equal(meta(html,'og:image:width'),undefined);
  assert.equal(meta(html,'og:image:height'),undefined);
  const [video,breadcrumb] = graph(html);
  assert.equal(video.image,artwork);
  assert.equal(video.name,title);
  assert.equal(video.description,'A <strange> & curious adventure.');
  assert.equal(video.url,origin+'/game/seo-check/');
  assert.equal(breadcrumb.itemListElement[2].name,title);
  assert.ok(!('offers' in video) && !('aggregateRating' in video));
});

test('home, store, archive and verification pages share the known-size brand fallback', () => {
  const pages = [renderHome({events:[]},now,origin), ...['steam','epic','gog'].map(store => renderHome({events:[]},now,origin,store)),
    renderArchive({events:[]},now,origin), renderVerification(origin)];
  for (const html of pages) {
    assert.equal(meta(html,'og:image'),fallback);
    assert.equal(meta(html,'og:image:width'),'1200');
    assert.equal(meta(html,'og:image:height'),'630');
    assert.equal(meta(html,'og:site_name'),'Dropweek');
    assert.equal(meta(html,'twitter:card'),'summary_large_image');
    assert.equal(meta(html,'twitter:image'),fallback);
    assert.match(meta(html,'og:image:alt'),/Steam, Epic, and GOG/);
    assert.ok(meta(html,'twitter:title') && meta(html,'twitter:description'));
  }
});

test('unsafe artwork uses the brand card without inventing a VideoGame image or expanding CDN access', () => {
  for (const image of ['https://cdn1.epicgames.com.evil.example/art.jpg', 'http://cdn1.epicgames.com/art.jpg',
    'https://secret@cdn1.epicgames.com/art.jpg', 'https://cdn1.epicgames.com:8443/art.jpg',
    '//cdn1.epicgames.com/art.jpg', '/media/../icon.svg', '/media/..', '/media/.', 'data:image/svg+xml,<svg/>', 'javascript:alert(1)']) {
    const html = game({hero:image,image});
    assert.equal(meta(html,'og:image'),fallback);
    assert.equal(meta(html,'og:image:width'),'1200');
    assert.ok(!('image' in graph(html)[0]));
    assert.match(html,/class="detail-hero no-image"/);
  }
  const allowed = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/123/header.jpg?x=1&y=2';
  const html = game({hero:'https://untrusted.example/image.png',image:allowed});
  assert.equal(graph(html)[0].image,allowed);
  assert.equal(meta(html,'og:image'),allowed.replaceAll('&','&amp;'));
});

test('local game artwork becomes an absolute HTTPS image and visible breadcrumbs match the structured hierarchy', () => {
  const html = game({title:'Unusual & Rare',image:'/media/asleep-act-1.webp'});
  assert.equal(meta(html,'og:image'),origin+'/media/asleep-act-1.webp');
  assert.equal(meta(html,'og:image:width'),undefined);
  const [video,breadcrumb] = graph(html);
  assert.equal(video.image,origin+'/media/asleep-act-1.webp');
  assert.equal(breadcrumb['@type'],'BreadcrumbList');
  assert.deepEqual(breadcrumb.itemListElement.map(({position,name,item}) => ({position,name,item})),[
    {position:1,name:'Giveaways',item:origin+'/'},
    {position:2,name:'Epic Games Store',item:origin+'/epic/'},
    {position:3,name:'Unusual & Rare',item:origin+'/game/seo-check/'}
  ]);
  const visible = html.match(/<nav class="breadcrumbs".*?<\/nav>/s)[0];
  assert.match(visible,/<a href="\/">Giveaways<\/a>/);
  assert.match(visible,/<a href="\/epic\/">Epic Games Store<\/a>/);
  assert.match(visible,/<span aria-current="page">Unusual &amp; Rare<\/span>/);
  assert.match(html,/rel="canonical" href="https:\/\/dropweek.example\/game\/seo-check\/"/);
});

test('non-HTTPS previews omit canonical, share images and structured URLs instead of publishing a localhost identity', () => {
  for (const base of ['', 'http://127.0.0.1:52163', 'javascript:alert(1)', 'https://user:secret@dropweek.example']) {
    const html = game({image:'https://cdn1.epicgames.com/art.jpg'},base);
    assert.doesNotMatch(html,/rel="canonical"|application\/ld\+json|property="og:image"|name="twitter:image"/);
    assert.match(html,/<span aria-current="page">A Game<\/span>/);
  }
});

test('homepage site-name data matches the visible brand and canonical home without inventing search or organization features',()=>{
  const html=renderHome({events:[]},now,origin);
  const data=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.deepEqual(data,{'@context':'https://schema.org','@type':'WebSite',name:'Dropweek',url:origin+'/'});
  assert.equal(meta(html,'og:site_name'),data.name);
  assert.match(html,/<span>Dropweek<\/span>/);
  assert.match(html,/rel="canonical" href="https:\/\/dropweek.example\/"/);
  for(const store of ['steam','epic','gog'])assert.doesNotMatch(renderHome({events:[]},now,origin,store),/"@type":"WebSite"/);
  for(const base of ['', 'http://127.0.0.1:52163','https://user:secret@dropweek.example'])
    assert.doesNotMatch(renderHome({events:[]},now,base),/application\/ld\+json|rel="canonical"/);
});

test('trial breadcrumbs lead to the matching archive for active, announced and ended offers',()=>{
  const urls={steam:'https://store.steampowered.com/app/123/',epic:'https://store.epicgames.com/en-US/p/seo-check',gog:'https://www.gog.com/en/game/seo_check'};
  const labels={steam:'Steam trials',epic:'Epic trials',gog:'GOG trials'};
  for(const store of Object.keys(urls)) {
    for(const state of [{},{start:'2026-12-05T12:00:00Z',announcedOnly:true},{end:'2026-12-01T12:00:00Z'}]) {
      const offer=event({store,productId:'123',category:'trial',storeUrl:urls[store],...state});
      const catalog={events:[offer]},html=renderGame(catalog,now,origin,'seo-check');
      const parent=graph(html)[1].itemListElement[1];
      assert.equal(parent.name,labels[store]);
      assert.equal(parent.item,origin+'/archive/?type=trial&store='+store);
      const visible=html.match(/<nav class="breadcrumbs".*?<\/nav>/s)[0];
      assert.ok(visible.includes('href="/archive/?type=trial&amp;store='+store+'">'+labels[store]+'</a>'));
      const destination = '/game/seo-check/' + (state.end ? '#offer-history' : '');
      assert.ok(renderArchive(catalog,now,origin,'trial',store).includes('href="'+destination+'"'));
      assert.match(html,/rel="canonical" href="https:\/\/dropweek.example\/game\/seo-check\/"/);
      assert.match(renderArchive(catalog,now,origin,'trial',store),/rel="canonical" href="https:\/\/dropweek.example\/archive\/"/);
    }
  }
});
