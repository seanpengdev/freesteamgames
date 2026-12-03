import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import seed from '../data/catalog.json' with { type: 'json' };
import { renderHome } from '../src/render.mjs';

const compiled = await build({ entryPoints:['src/state.mjs'], bundle:true, write:false,
  format:'esm', platform:'browser', loader:{'.sql':'text'} });
const { fallbackState, getState } = await import('data:text/javascript;base64,' +
  Buffer.from(compiled.outputFiles[0].text).toString('base64'));

test('a database fallback warns about every source without inventing fresh evidence or poisoning the seed', async () => {
  const original = JSON.stringify(seed);
  const fallback = fallbackState();
  assert.equal(fallback.ok, false);
  for (const [store, record] of Object.entries(fallback.catalog.stores)) {
    assert.equal(record.ok, false);
    assert.equal(record.checkedAt, seed.stores[store].checkedAt);
  }
  assert.deepEqual(fallback.catalog.events, seed.events);
  const html = renderHome(fallback.catalog,new Date(seed.checkedAt),'https://dropweek.example');
  assert.match(html, /class="data-notice" role="status">Awaiting a fresh check from Steam, Epic Games Store, GOG\./);
  const normal = await getState({ prepare:() => ({first:async () => null}) });
  assert.equal(normal.ok, true);
  assert.deepEqual(normal.catalog.stores, seed.stores);
  assert.equal(JSON.stringify(seed), original);
});
