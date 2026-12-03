import assert from 'node:assert/strict';
import test from 'node:test';
import { approveSteamOffer, refreshCatalog } from '../src/refresh-core.mjs';

const now = new Date('2026-12-05T12:00:00Z');
const previous = '2026-12-05T11:00:00Z';
const end = '2026-12-07T12:00:00Z';
const keepOption = { is_free_to_keep: 1, final_price_in_cents: '0', free_to_keep_ends: Date.parse(end) / 1000 };
const keepEvidence = fields => ({ item: { best_purchase_option: { ...keepOption, ...fields } } });
const trialWindow = { appid: null, start_time: Date.parse('2026-12-04T12:00:00Z') / 1000, end_time: Date.parse(end) / 1000 };
const trialEvidence = free_weekend => ({ item: { free_weekend, best_purchase_option: { is_free_to_keep: 0, final_price_in_cents: '999' } } });
const storedOffer = appid => ({ id: 'known-' + appid, store: 'steam', appid, productId: String(appid), title: 'Game ' + appid,
  category: 'keep', start: '2026-12-04T12:00:00Z', end, verifiedAt: previous,
  storeUrl: 'https://store.steampowered.com/app/' + appid + '/', summary: 'An existing editorial description.' });
const catalog = (events = [storedOffer(123)]) => ({ checkedAt: previous, events });

function upstream(overrides = {}) {
  return async url => {
    if (url.includes('gamerpower.com/api/giveaways')) return Response.json([]);
    if (url.includes('/api/featuredcategories/')) return Response.json({ specials: { items: [] } });
    const parsed = new URL(url);
    if (parsed.pathname === '/api/appdetails') {
      const appid = Number(parsed.searchParams.get('appids'));
      return Response.json({ [appid]: { success: true, data: {
        steam_appid: appid, type: 'game', name: 'Game ' + appid, is_free: false, ...overrides[appid]?.metadata
      } } });
    }
    const appid = Number(parsed.pathname.match(/^\/app\/(\d+)\/$/)?.[1]);
    assert.ok(Number.isSafeInteger(appid) && appid > 0, 'Unexpected request: ' + url);
    const item = { item_type: 0, success: 1, visible: 1, appid, id: appid, name: 'Game ' + appid,
      unvailable_for_country_restriction: null,
      best_purchase_option: keepOption,
      ...overrides[appid]?.item };
    const state = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replace(/"/g, '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + state + '"></div>');
  };
}

async function assertUnknownPreservesOffer(change, category = 'keep') {
  const original = catalog([{ ...storedOffer(123), category }]);
  const before = structuredClone(original);
  const result = await refreshCatalog({ catalog: original, now, fetcher: upstream({ 123: change }), publishVerified: true });
  assert.equal(result.ok, false, 'Unknown official evidence must report a failed source check');
  assert.ok(result.errors.some(message => message.includes('123')));
  assert.deepEqual(result.catalog, before, 'Missing evidence cannot change the old offer or the successful catalog timestamp');
  assert.equal(result.catalog.events[0].unconfirmedAt, undefined);
  assert.equal(result.catalog.events[0].verifiedAt, previous);
  assert.deepEqual(original, before);
}

test('HTTP 200 with missing Steam visibility is unknown evidence, not an official withdrawal', async () => {
  await assertUnknownPreservesOffer({ item: { visible: undefined } });
});

test('unknown visibility and incomplete license evidence neither withdraw a known offer nor certify availability', async () => {
  for (const visible of [null, '0', 'false', 'true', 2, {}, []]) {
    await assertUnknownPreservesOffer({ item: { visible } });
  }
  for (const freeWeekend of [{ ...trialWindow, appid: 999 }, { ...trialWindow, end_time: undefined },
    { ...trialWindow, start_time: trialWindow.end_time }, { ...trialWindow, start_time: trialWindow.end_time + 1 },
    'unexpected', 123, true, []]) {
    await assertUnknownPreservesOffer(trialEvidence(freeWeekend), 'trial');
  }
  for (const fields of [{ final_price_in_cents: undefined }, { final_price_in_cents: '' },
    { free_to_keep_ends: undefined }, { included_game_count: 'unknown' },
    { is_commercial_license: 'false' }, { bundleid: 'unknown' }]) {
    await assertUnknownPreservesOffer(keepEvidence(fields));
  }
});

test('missing or contradictory app metadata identity and missing type retain the original evidence', async () => {
  for (const metadata of [{ steam_appid: undefined }, { steam_appid: 999 }, { type: undefined }, { type: null }, { type: '  ' },
    { steam_appid: 999, type: 'dlc' }, { steam_appid: undefined, fullgame: { appid: '456', name: 'Parent Game' } },
    { name: '' }, { name: '  ' }, { is_free: undefined }, { is_free: null }, { is_free: 'false' },
    { fullgame: { appid: true } }]) {
    await assertUnknownPreservesOffer({ metadata });
  }
});

test('readable official evidence that explicitly rules out the base-game offer can still withdraw it', async () => {
  const changes = [
    { item: { visible: false } }, { item: { visible: 0 } },
    ...['unvailable_for_country_restriction', 'unavailable_for_country_restriction'].flatMap(field =>
      [true, 1].map(value => ({ item: { [field]: value } }))),
    { metadata: { type: 'dlc' } }, { metadata: { type: 'demo' } },
    { metadata: { fullgame: { appid: '456', name: 'Parent Game' } } },
    { ...trialEvidence({ ...trialWindow, end_time: Date.parse(previous) / 1000 }), category: 'trial' },
    keepEvidence({ final_price_in_cents: 499 }), keepEvidence({ final_price_in_cents: '499' }),
    keepEvidence({ free_to_keep_ends: Date.parse(previous) / 1000 }),
    ...[{ included_game_count: 0 }, { included_game_count: 2 }, { is_commercial_license: true },
      { must_purchase_as_set: true }, { bundleid: 456 }, { free_with_master_sub_appid: 456 },
      { recurrence_info: { billing_period: 1 } }].map(keepEvidence)
  ];
  for (const change of changes) {
    const original = catalog([{ ...storedOffer(123), category: change.category || 'keep' }]);
    const result = await refreshCatalog({ catalog: original, now, fetcher: upstream({ 123: change }), publishVerified: true });
    assert.equal(result.ok, true);
    assert.deepEqual(result.errors, []);
    assert.equal(result.catalog.checkedAt, now.toISOString());
    assert.equal(result.catalog.events.length, 1);
    assert.equal(result.catalog.events[0].unconfirmedAt, now.toISOString());
    assert.equal(result.catalog.events[0].verifiedAt, previous, 'Withdrawal never renews positive license evidence');
    assert.equal(original.events[0].unconfirmedAt, undefined);
  }
});

test('unknown or mismatched evidence cannot publish a discovered offer or pass explicit approval', async () => {
  for (const change of [{ item: { visible: 2 } }, { item: { visible: undefined } },
    { metadata: { steam_appid: undefined } }, { metadata: { steam_appid: 999 } }, { metadata: { type: undefined } },
    keepEvidence({ final_price_in_cents: undefined }), keepEvidence({ final_price_in_cents: '' }),
    keepEvidence({ free_to_keep_ends: undefined })]) {
    const original = catalog([]);
    const fetcher = upstream({ 123: change });
    const result = await refreshCatalog({ catalog: original, now, fetcher, discoverAppIds: [123], publishVerified: true });
    assert.equal(result.ok, false);
    assert.equal(result.catalog.events.length, 0);
    assert.equal(result.catalog.checkedAt, previous);
    assert.ok(result.candidates.some(candidate => candidate.appid === 123), 'The unresolved lead remains available for retry');
    await assert.rejects(approveSteamOffer({ catalog: original, now, fetcher, appid: 123, category: 'keep' }));
    assert.deepEqual(original, catalog([]));
  }
});

test('an independently successful app check survives a malformed second app while the overall source is degraded', async () => {
  const original = catalog([{ ...storedOffer(123), category: 'trial' }, storedOffer(456)]);
  const before = structuredClone(original);
  const result = await refreshCatalog({ catalog: original, now,
    fetcher: upstream({ 123: trialEvidence(trialWindow), 456: { metadata: { steam_appid: undefined } } }), publishVerified: true });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(message => message.includes('456')));
  assert.equal(result.catalog.checkedAt, previous);
  assert.equal(result.catalog.events.length, 2);
  const good = result.catalog.events.find(event => event.appid === 123);
  const malformed = result.catalog.events.find(event => event.appid === 456);
  assert.equal(good.verifiedAt, now.toISOString());
  assert.equal(good.unconfirmedAt, undefined);
  assert.equal(good.summary, before.events[0].summary);
  assert.deepEqual(malformed, before.events[1]);
  assert.deepEqual(original, before);
});
