import test from 'node:test';
import assert from 'node:assert/strict';
import { renderGame } from '../src/render.mjs';
import { recommendationFor } from '../src/recommendations.mjs';

const now = new Date('2026-12-03T16:00:00Z');
const origin = 'https://dropweek.example';
const steam = 'https://store.steampowered.com/app/123/';
const epic = 'https://store.epicgames.com/en-US/p/example';
function event(store, extra={}) {
  const sourceUrl=store==='steam'?steam:epic;
  return {id:store+'-offer',store,productId:store==='steam'?'123':'namespace01',gameSlug:'example',
    title:'Example',category:'keep',start:'2026-12-02T12:00:00Z',end:'2026-12-06T12:00:00Z',
    verifiedAt:'2026-12-03T15:00:00Z',storeUrl:sourceUrl,sourceUrl,summary:'A game description.',
    facts:{platforms:[store==='steam'?'macos':'windows'],playModes:['single-player'],sourceUrl,
      observedAt:'2026-12-03T15:00:00Z'},...extra};
}

test('facts are scoped to each store version and repeated campaigns do not duplicate their facts block',()=>{
  const current=event('steam');
  const old=event('steam',{id:'older',end:'2026-11-30T12:00:00Z',verifiedAt:'2026-11-20T12:00:00Z',
    facts:{...current.facts,platforms:['linux'],observedAt:'2026-11-20T12:00:00Z'}});
  const html=renderGame({events:[old,current,event('epic')]},now,origin,'example');
  assert.equal((html.match(/class="version-facts"/g)||[]).length,2);
  const blocks=[...html.matchAll(/<div class="version-facts">([\s\S]*?)<\/dl>/g)].map(match=>match[1]);
  assert.match(blocks.find(block=>block.includes('Steam version')),/<dd>macOS<\/dd>/);
  assert.doesNotMatch(blocks.find(block=>block.includes('Steam version')),/Windows|Linux/);
  assert.match(blocks.find(block=>block.includes('Epic Games Store version')),/<dd>Windows<\/dd>/);
  assert.doesNotMatch(blocks.find(block=>block.includes('Epic Games Store version')),/macOS/);
  assert.match(html,/href="https:\/\/store.steampowered.com\/app\/123\/"[^>]*>.*Official game details/);
  assert.match(html,/<dt>Play modes<\/dt><dd>Single-player<\/dd>/);
});

test('newer explicit empty metadata suppresses older campaign facts instead of resurrecting them',()=>{
  const old=event('epic',{id:'old-campaign',end:'2026-11-30T12:00:00Z'});
  const current=event('epic',{verifiedAt:'2026-12-03T15:30:00Z',facts:null});
  const html=renderGame({events:[old,current]},now,origin,'example');
  assert.doesNotMatch(html,/class="game-facts"|Operating systems/);
  assert.match(html,/A game description/);
  assert.match(html,/data-offer-action="claim"/);
});

test('Arkheron uses evergreen visible and structured descriptions while retaining its historical source evidence',()=>{
  const record=event('steam',{appid:3333850,productId:'3333850',gameSlug:'arkheron',id:'arkheron-2026-12',title:'Arkheron',
    category:'trial',end:'2026-12-20T16:00:00Z',verificationMethod:'publisher',facts:null,
    summary:'Climb a shifting tower with your squad. Download the free Friend Pass on Steam to play every mode during the event.',
    sourceUrl:'https://www.arkheron.com/en_US/news/play-arkheron-free-with-friend-pass/',
    storeUrl:'https://store.steampowered.com/app/3333850/'});
  const html=renderGame({events:[record]},new Date('2027-01-01T00:00:00Z'),origin,'arkheron');
  assert.match(html,/Trial ended/);
  assert.match(html,/squads of three build their abilities from items/);
  assert.doesNotMatch(html,/Download the free Friend Pass/);
  assert.match(html,/href="https:\/\/www.arkheron.com\/en_US\/news\/play-arkheron-free-with-friend-pass\/"/);
  const graph=JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1])['@graph'];
  assert.match(graph[0].description,/A team-based PvP game/);
  assert.doesNotMatch(recommendationFor({...record,id:'another-campaign'}),/Download the free Friend Pass/);
  assert.match(record.summary,/Download the free Friend Pass/);
  assert.doesNotMatch(html,/data-offer-action="instructions"/);
  const active=renderGame({events:[record]},now,origin,'arkheron');
  assert.match(active,/data-offer-action="instructions">Trial instructions/);
  const unconfirmed=renderGame({events:[{...record,unconfirmedAt:now.toISOString()}]},now,origin,'arkheron');
  assert.doesNotMatch(unconfirmed,/data-offer-action="instructions"/);
});
