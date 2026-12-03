import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedErrors, publicCatalog, refreshHealth, REFRESH_STALE_AFTER_MS } from '../src/health.mjs';
import { recentlyVerified } from '../src/events.mjs';

const now = new Date('2026-12-03T12:00:00Z');
const stamp = offset => new Date(now.getTime() + offset).toISOString();
const healthy = {ok:true, checkedAt:stamp(0), attemptedAt:stamp(0)};
const state = stores => ({ok:true, catalog:{events:[], stores:{steam:healthy, epic:healthy, gog:healthy, ...stores}}});

test('operations health becomes stale at three hours without changing the public claim freshness window', () => {
  const check = offset => refreshHealth(state({gog:{...healthy, checkedAt:stamp(offset), attemptedAt:stamp(offset)}}),now);
  assert.equal(check(-REFRESH_STALE_AFTER_MS + 1).status,'healthy');
  const stale = check(-REFRESH_STALE_AFTER_MS);
  assert.equal(stale.ok,false);
  assert.equal(stale.status,'stale');
  assert.equal(stale.stores.gog.secondsSinceSuccess,10800);
  assert.equal(stale.stores.steam.status,'healthy');
  assert.ok(recentlyVerified({verifiedAt:stamp(-REFRESH_STALE_AFTER_MS)},now));
  const degraded = refreshHealth(state({gog:{...healthy, ok:false, checkedAt:stamp(-3600000),
    consecutiveFailures:2, failedSince:stamp(-1800000), lastErrors:['GOG returned HTTP 503']}}),now);
  assert.equal(degraded.status,'degraded');
  assert.equal(degraded.stores.gog.consecutiveFailures,2);
  assert.equal(degraded.stores.gog.failedSince,stamp(-1800000));
  assert.deepEqual(degraded.stores.gog.lastErrors,['GOG returned HTTP 503']);
});

test('legacy records remain readable while missing and future check times never look healthy', () => {
  const legacy = refreshHealth({ok:true,attemptedAt:stamp(0),catalog:{checkedAt:stamp(0),events:[]}},now);
  assert.equal(legacy.stores.steam.status,'healthy');
  assert.equal(legacy.stores.gog.status,'unknown');
  assert.equal(legacy.status,'unknown');
  const previous = refreshHealth(state({epic:{ok:true,checkedAt:stamp(0)}}),now);
  assert.equal(previous.status,'healthy');
  assert.equal(previous.stores.epic.lastAttemptAt,stamp(0));
  const future = refreshHealth(state({gog:{...healthy, checkedAt:stamp(1)}}),now);
  assert.equal(future.stores.gog.status,'unknown');
  assert.equal(future.stores.gog.lastSuccessAt,null);
  assert.equal(future.stores.gog.invalidTimestamp,true);
  const badAttempt = refreshHealth(state({epic:{...healthy,attemptedAt:'broken'}}),now);
  assert.equal(badAttempt.stores.epic.status,'unknown');
  const reversed = refreshHealth(state({steam:{...healthy,attemptedAt:stamp(-1000)}}),now);
  assert.equal(reversed.stores.steam.status,'unknown');
  assert.equal(refreshHealth(state(),new Date(NaN)).status,'unknown');
});

test('operator errors are bounded and public catalogues omit diagnostic history without mutating saved data', () => {
  const long = 'x'.repeat(500);
  const errors = boundedErrors([' first\nerror ', 'first error', long, '3','4','5','6']);
  assert.equal(errors.length,5);
  assert.equal(errors[0],'first error');
  assert.equal(errors[1].length,240);
  const catalog = state({gog:{...healthy,ok:false,consecutiveFailures:4,failedSince:stamp(-9000),lastErrors:errors}}).catalog;
  const publicData = publicCatalog(catalog);
  assert.deepEqual(publicData.stores.gog,{...healthy,ok:false});
  assert.equal(catalog.stores.gog.consecutiveFailures,4);
  assert.doesNotMatch(JSON.stringify(publicData),/lastErrors|failedSince|consecutiveFailures/);
});
