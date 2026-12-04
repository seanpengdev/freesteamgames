import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHome, renderVerification } from '../src/render.mjs';

test('verification page renders without a catalogue and links to the evidence and current offers', () => {
  const html = renderVerification('https://dropweek.example');
  assert.match(html, /<title>How We Verify Free Game Giveaways \| Games ToKeep<\/title>/);
  assert.match(html, /rel="canonical" href="https:\/\/dropweek.example\/how-we-verify\/"/);
  assert.match(html, /<h1>How we verify <em>giveaways<\/em><\/h1>/);
  assert.match(html, /href="https:\/\/partner.steamgames.com\/doc\/marketing\/discounts\/freetokeep\?language=english"/);
  assert.match(html, /href="https:\/\/www.epicgames.com\/site\/epic-games-store-faq"/);
  assert.match(html, /href="https:\/\/www.gamerpower.com\/api-read"/);
  assert.match(html, /href="\/archive\/\?type=trial"/);
  assert.match(html, /href="\/">Browse current giveaways/);
  assert.doesNotMatch(html, /data-offer-action=/);

  const home = renderHome({events:[]},new Date('2026-12-03T12:00:00Z'),'https://dropweek.example');
  assert.match(home, /<footer>[\s\S]*href="\/how-we-verify\/">How we verify<\/a>/);
});
