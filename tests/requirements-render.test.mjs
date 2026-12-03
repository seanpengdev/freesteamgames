import test from 'node:test';
import assert from 'node:assert/strict';
import {renderGame, renderHome} from '../src/render.mjs';

const now = new Date('2026-12-04T00:00:00Z');
const source = 'https://store.epicgames.com/en-US/p/example';
const base = {id:'current',store:'epic',productId:'namespace',gameSlug:'example',title:'Example',
  category:'keep',start:'2026-12-03T18:00:00Z',end:'2026-12-06T18:00:00Z',
  verifiedAt:'2026-12-03T22:00:00Z',storeUrl:source};
const facts = {platforms:['windows'],playModes:['single-player'],sourceUrl:source,observedAt:'2026-12-03T20:00:00Z'};
const requirements = {minimum:[{platform:'windows',memory:'8 GB RAM',storage:'3 GB available space'}],
  sourceUrl:source,observedAt:'2026-12-03T19:00:00Z'};
const render = events => renderGame({events},now,'https://dropweek.example','example');
const blocks = html => [...html.matchAll(/<div class="version-facts">([\s\S]*?)<\/dl>/g)].map(match=>match[1]);

test('account notices and network requirements stay in their version and newer omissions replace old notices', () => {
  const steamURL = 'https://store.steampowered.com/app/123/';
  const steam = { ...base, id: 'steam', store: 'steam', productId: '123', appid: 123, storeUrl: steamURL,
    facts: { ...facts, sourceUrl: steamURL, thirdPartyAccount: 'Publisher account & Steam linking' },
    requirements: { ...requirements, sourceUrl: steamURL,
      minimum: [{ platform: 'windows', network: 'Broadband Internet connection' }] } };
  const html = render([steam, { ...base, facts, requirements }]);
  const steamBlock = blocks(html).find(block => block.includes('Steam version'));
  const epicBlock = blocks(html).find(block => block.includes('Epic Games Store version'));
  assert.match(steamBlock, /Third-party account<\/dt><dd>Publisher account &amp; Steam linking/);
  assert.match(steamBlock, /Windows network requirement<\/dt><dd>Broadband Internet connection/);
  assert.doesNotMatch(epicBlock, /Publisher account|Broadband/);
  const newer = { ...steam, id: 'newer', facts: { ...steam.facts, thirdPartyAccount: undefined, observedAt: '2026-12-03T21:00:00Z' },
    requirements: { ...steam.requirements, minimum: [{ platform: 'windows', memory: '8 GB RAM' }], observedAt: '2026-12-03T21:00:00Z' } };
  const cleared = render([steam, newer]);
  assert.doesNotMatch(cleared, /Third-party account|network requirement|Publisher account|Broadband/);
  assert.match(cleared, /Windows minimum memory<\/dt><dd>8 GB RAM/);
});

test('minimum memory and storage remain specific to the store and operating system', () => {
  const epic = {...base,facts,requirements};
  const steamURL = 'https://store.steampowered.com/app/123/';
  const steam = {...base,id:'steam',store:'steam',productId:'123',appid:123,storeUrl:steamURL,
    requirements:{...requirements,sourceUrl:steamURL,minimum:[{platform:'macos',memory:'4 GB RAM & shared',storage:'2 GB SSD'}]}};
  const before = structuredClone([epic,steam]);
  const html = render([epic,steam]);
  const versions = blocks(html);
  assert.equal(versions.length,2);
  const epicBlock = versions.find(block=>block.includes('Epic Games Store version'));
  const steamBlock = versions.find(block=>block.includes('Steam version'));
  assert.match(epicBlock, /Windows minimum memory<\/dt><dd>8 GB RAM/);
  assert.match(epicBlock, /Windows minimum storage<\/dt><dd>3 GB available space/);
  assert.doesNotMatch(epicBlock, /macOS|SSD/);
  assert.match(steamBlock, /macOS minimum memory<\/dt><dd>4 GB RAM &amp; shared/);
  assert.doesNotMatch(steamBlock, /Windows|Single-player/);
  assert.equal((html.match(/Full system requirements/g)||[]).length,2);
  assert.doesNotMatch(renderHome({events:[epic,steam]},now), /minimum memory|minimum storage/);
  assert.deepEqual([epic,steam],before);
});

test('new platform facts retain independently observed requirements across promotion and URL changes', () => {
  const old = {...base,id:'old',start:'2026-12-02T18:00:00Z',end:'2026-12-03T18:00:00Z',requirements};
  const latest = {...base,storeUrl:'https://store.epicgames.com/en-US/p/renamed',
    facts:{...facts,sourceUrl:'https://store.epicgames.com/en-US/p/renamed'}};
  for (const events of [[old,latest],[latest,old]]) {
    const html = render(events);
    assert.equal(blocks(html).length,1);
    assert.match(html, /Operating systems/); assert.match(html, /8 GB RAM/);
    assert.match(html, /Full system requirements/);
    assert.equal(old.requirements.observedAt,'2026-12-03T19:00:00Z');
  }
  const clearedFacts = render([old,{...latest,facts:null}]);
  assert.doesNotMatch(clearedFacts,/Operating systems/);
  assert.match(clearedFacts,/8 GB RAM/);
  const clearedRequirements = render([old,{...latest,requirements:null}]);
  assert.match(clearedRequirements,/Operating systems/);
  assert.doesNotMatch(clearedRequirements,/minimum memory|minimum storage|Full system requirements/);
  assert.match(clearedRequirements,/Official game details/);
});

test('an uncaptured identity bridge joins requirements while explicit invalid updates clear only those requirements', () => {
  const old = {...base,id:'old',productId:source,start:'2026-12-01T18:00:00Z',requirements};
  const bridge = {...base,id:'bridge',start:'2026-12-02T18:00:00Z'};
  const latest = {...base,storeUrl:'https://store.epicgames.com/en-US/p/renamed',
    facts:{...facts,sourceUrl:'https://store.epicgames.com/en-US/p/renamed'}};
  const html = render([old,bridge,latest]);
  assert.equal(blocks(html).length,1);assert.match(html,/3 GB available space/);
  for (const value of [undefined,{}, {minimum:[],sourceUrl:latest.storeUrl,observedAt:latest.verifiedAt}]) {
    const cleared = render([old,bridge,{...latest,requirements:value}]);
    assert.doesNotMatch(cleared,/minimum memory|minimum storage/);
    assert.match(cleared,/Operating systems/);
  }
});

test('requirements remain useful on ended pages without authorizing claims or asserting performance', () => {
  const event = {...base,facts:null,requirements,end:'2026-12-03T23:00:00Z'};
  const html = render([event]);
  assert.match(html,/Giveaway ended/);assert.match(html,/8 GB RAM/);
  assert.doesNotMatch(html,/data-offer-action="claim"|data-claim-guide|download size|Your PC can run/i);
  const invalid = render([{...event,requirements:{...requirements,sourceUrl:'https://store.epicgames.com/en-US/p/other'}}]);
  assert.doesNotMatch(invalid,/minimum memory|minimum storage|Full system requirements/);
});
