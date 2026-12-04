import test from 'node:test';
import assert from 'node:assert/strict';
import { approveSteamOffer, refreshCatalog } from '../src/refresh-core.mjs';

const now = new Date('2026-12-03T10:00:00Z');
const start = '2026-12-02T18:00:00.000Z';
const end = '2026-12-09T18:00:00.000Z';
const epoch = iso => Date.parse(iso) / 1000;
const trial = { id: 'fallout-76-dec', appid: 1151340, category: 'trial', start, end, verifiedAt: start };
const catalog = { checkedAt: start, events: [trial] };
const emptyCatalog = { checkedAt: start, events: [] };
const storeItem = {
  item_type: 0, success: 1, visible: 1, appid: 1151340, id: 1151340, name: 'Fallout 76',
  free_weekend: { start_time: epoch(start), end_time: epoch(end) },
  best_purchase_option: { discount_pct: 80, active_discounts: [{ discount_end_date: epoch('2026-12-16T18:00:00Z') }] }
};
const meta = { steam_appid: 1151340, type: 'game', name: 'Fallout 76', is_free: false };
const json = body => Response.json(body);
function upstream({ item = storeItem, details = meta, gp = [], fail = false } = {}) {
  return async url => {
    if (url.includes('gamerpower.com')) return fail ? new Response('', {status: 503}) : json(gp);
    if (url.includes('featuredcategories')) return json({specials:{items:[]}});
    if (url.includes('appdetails')) return json({ 1151340: { success: true, data: details } });
    const state = JSON.stringify({ rgPayloads: [{ rgStoreItems: [item] }] }).replace(/"/g, '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + state + '"></div>');
  };
}

function minimumHTML(fields) {
  return '<strong>Minimum:</strong><br><ul class="bb_ul">' + fields.map(([label, value]) =>
    '<li><strong>' + label + ':</strong> ' + value + '<br></li>').join('') + '</ul>';
}

test('Steam account notices and minimum network requirements survive capture and clear when no longer supplied', async () => {
  const details = { ...meta, platforms: { windows: true },
    ext_user_account_notice: 'Bethesda.net (Supports Linking to Steam Account)',
    pc_requirements: { minimum: minimumHTML([['Memory', '8 GB RAM'], ['Network', 'Broadband Internet connection']]) } };
  const first = await approveSteamOffer({ catalog: emptyCatalog, appid: 1151340, category: 'trial', now,
    fetcher: upstream({ details }) });
  assert.equal(first.event.facts.thirdPartyAccount, details.ext_user_account_notice);
  assert.deepEqual(first.event.requirements.minimum, [{ platform: 'windows', memory: '8 GB RAM', network: 'Broadband Internet connection' }]);
  const missing = { ...details, ext_user_account_notice: undefined,
    pc_requirements: { minimum: minimumHTML([['Memory', '8 GB RAM']]) } };
  const next = await refreshCatalog({ catalog: first.catalog, now, fetcher: upstream({ details: missing }) });
  assert.equal(next.ok, true);
  assert.equal(next.catalog.events[0].facts.thirdPartyAccount, undefined);
  assert.deepEqual(next.catalog.events[0].requirements.minimum, [{ platform: 'windows', memory: '8 GB RAM' }]);
  assert.equal(next.catalog.events[0].id, first.event.id);
  assert.equal(next.catalog.events[0].end, first.event.end);
});

test('trial deadline comes from the free license even when the sale lasts another week', async () => {
  const result = await refreshCatalog({ catalog, now, fetcher: upstream() });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events[0].end, end);
  assert.equal(result.catalog.events[0].verifiedAt, now.toISOString());
});

test('discount price by itself cannot certify a free game', async () => {
  const item = { ...storeItem, free_weekend: null, best_purchase_option: { discount_pct: 100, final_price_in_cents: '0' } };
  const result = await refreshCatalog({ catalog, now, fetcher: upstream({item}) });
  assert.equal(result.ok, true);
  assert.equal(result.catalog.events[0].unconfirmedAt, now.toISOString());
  await assert.rejects(approveSteamOffer({ catalog, appid: 1151340, category:'keep', now, fetcher:upstream({item}) }), /No matching/);
});

test('new verified offers enter review; approving twice preserves the promotion identity', async () => {
  const item = { ...storeItem, free_weekend:null, best_purchase_option: {
    is_free_to_keep:1, final_price_in_cents:'0', free_to_keep_ends:epoch(end) } };
  const fetcher = upstream({item});
  const discovered = await refreshCatalog({ catalog: emptyCatalog, now, fetcher, discoverAppIds:[1151340] });
  assert.equal(discovered.catalog.events.length, 0);
  assert.equal(discovered.candidates[0].proposal.end, end);
  const input = {catalog:emptyCatalog, appid:1151340, category:'keep', now, fetcher};
  const first = await approveSteamOffer(input);
  const second = await approveSteamOffer({...input, catalog:first.catalog, now:new Date('2026-12-04T10:00:00Z')});
  assert.equal(second.catalog.events.length, 1);
  assert.equal(second.event.id, first.event.id);
  assert.equal(second.event.start, first.event.start);
  assert.equal(second.event.startEvidence, 'first-verified');
});

test('GamerPower redirect identifies the game; automatic publication uses Steam license evidence', async () => {
  const openURL = 'https://www.gamerpower.com/open/example-steam-giveaway';
  const gp = [{ id: 12, type: 'Game', platforms: 'Steam', title: 'Example (Steam) Giveaway',
    gamerpower_url: 'https://www.gamerpower.com/example-steam-giveaway', open_giveaway_url: openURL }];
  const item = { ...storeItem, free_weekend: null, best_purchase_option: {
    is_free_to_keep: 1, final_price_in_cents: '0', free_to_keep_ends: epoch(end) } };
  const upstreamFetch = upstream({ gp, item });
  const fetcher = (url, options) => {
    if (url !== openURL) return upstreamFetch(url);
    assert.equal(options.method, 'HEAD');
    assert.equal(options.redirect, 'manual');
    return Response.redirect('https://store.steampowered.com/app/1151340/Fallout_76/', 301);
  };
  const result = await refreshCatalog({ catalog: emptyCatalog, now, fetcher, publishVerified: true });
  assert.equal(result.ok, true);
  assert.equal(result.candidates.length, 0);
  const [event] = result.catalog.events;
  assert.equal(event.category, 'keep');
  assert.equal(event.end, end);
  assert.equal(new URL(event.storeUrl).hostname, 'store.steampowered.com');
  const again = await refreshCatalog({ catalog: result.catalog, now, fetcher, publishVerified: true });
  assert.deepEqual(again.catalog.events, [event]);

  const thirdParty = (url) => url === openURL ? Response.redirect('https://example.com/keys', 302) : upstreamFetch(url);
  const unverified = await refreshCatalog({ catalog: emptyCatalog, now, fetcher: thirdParty, publishVerified: true });
  assert.deepEqual(unverified.catalog.events, []);
  assert.equal(unverified.candidates[0].appid, null);
});

test('automatic publication ignores saved proposals and conditional licenses but retains independently verified offers', async () => {
  const option = { is_free_to_keep: 1, final_price_in_cents: '0', free_to_keep_ends: epoch(end) };
  const input = { catalog: emptyCatalog, now, publishVerified: true, discoverAppIds: [1151340],
    candidates: [{ key: 'steam-1151340', appid: 1151340, proposal: trial }] };
  for (const eligibility of [{ recurrence_info: { billing_period: 1 } }, { is_commercial_license: 1 },
    { must_purchase_as_set: 1 }, { free_with_master_sub_appid: 1 }, { included_game_count: 0 },
    { is_free_to_keep: '0' }, { final_price_in_cents: '1499' }, { free_to_keep_ends: epoch(start) }]) {
    const item = { ...storeItem, free_weekend: null, best_purchase_option: { ...option, ...eligibility } };
    const refresh = await refreshCatalog({ ...input, fetcher: upstream({ item }) });
    assert.deepEqual(refresh.catalog.events, []);
    assert.equal(refresh.candidates.length, 0);
  }
  const item = { ...storeItem, free_weekend: null, best_purchase_option: option };
  const failed = await refreshCatalog({ ...input, fetcher: upstream({ item, fail: true }) });
  assert.equal(failed.ok, false);
  assert.equal(failed.catalog.checkedAt, emptyCatalog.checkedAt);
  assert.equal(failed.catalog.events.length, 1);
  assert.equal(failed.catalog.events[0].category, 'keep');
  assert.equal(failed.catalog.events[0].verifiedAt, now.toISOString());
  assert.equal(failed.candidates.length, 0);
});

test('third-party keys, DLC and permanently free games are excluded', async () => {
  const gp = [{id:1, type:'Game', platforms:'Steam', title:'Steam Key Giveaway', gamerpower_url:'https://www.gamerpower.com/sample'}];
  const result = await refreshCatalog({catalog:emptyCatalog,now,fetcher:upstream({gp})});
  assert.equal(result.candidates.length, 0);
  for (const details of [{...meta,type:'dlc'}, {...meta,is_free:true}]) {
    await assert.rejects(approveSteamOffer({catalog:emptyCatalog,appid:1151340,category:'trial',now,fetcher:upstream({details})}), /No matching/);
  }
});

test('discovery failures retain independently verified existing offers without advancing the store check', async () => {
  const result = await refreshCatalog({catalog, now, fetcher:upstream({fail:true})});
  assert.equal(result.ok, false);
  assert.equal(result.catalog.checkedAt,catalog.checkedAt);
  assert.equal(result.catalog.events[0].verifiedAt,now.toISOString());
  assert.equal(catalog.events[0].verifiedAt,start);
  assert.equal(result.errors.length, 1);
});

test('an official withdrawal remains effective when an independent discovery source is unavailable', async () => {
  const keep = {...trial,id:'existing-keep',category:'keep'};
  const data = {...catalog,events:[keep]};
  const item = {...storeItem,free_weekend:null,best_purchase_option:{final_price_in_cents:1499}};
  const result = await refreshCatalog({catalog:data,now,fetcher:upstream({item,fail:true}),publishVerified:true});
  assert.equal(result.ok,false);
  assert.equal(result.catalog.checkedAt,data.checkedAt);
  assert.equal(result.catalog.events[0].unconfirmedAt,now.toISOString());
  assert.equal(result.catalog.events[0].verifiedAt,keep.verifiedAt);
  assert.equal(keep.unconfirmedAt,undefined);
});

test('failed official page or metadata requests neither withdraw an offer nor renew its evidence', async () => {
  for(const endpoint of ['page','metadata']) {
    const normal=upstream();
    const fetcher=url=>{
      const isMeta=url.includes('appdetails');
      const isPage=url.includes('store.steampowered.com/app/');
      if ((endpoint === 'metadata' && isMeta) || (endpoint === 'page' && isPage)) return new Response(null,{status:503});
      return normal(url);
    };
    const result=await refreshCatalog({catalog,now,fetcher});
    assert.equal(result.ok,false);
    assert.equal(result.catalog,catalog);
    assert.equal(result.catalog.events[0].verifiedAt,start);
    assert.equal(result.catalog.events[0].unconfirmedAt,undefined);
    assert.equal(result.errors.length,1);
  }
});

test('publisher-specific records retain the evidence timestamp from their individual review', async () => {
  const special = { ...trial, verificationMethod:'publisher' };
  const result = await refreshCatalog({ catalog:{ ...catalog,events:[special] }, now, fetcher: upstream() });
  assert.equal(result.ok,true);
  assert.equal(result.catalog.events[0].verifiedAt,start);
});

test('recommendation survives a recheck and changes only when an editor supplies a replacement', async () => {
  const categories = [{description:'Online Co-op'}, {description:'Steam Achievements'},
    {description:'Online Co-op'}, {description:'Single-player'}];
  const input = {catalog:emptyCatalog, appid:1151340, category:'trial', now, fetcher:upstream({details:{...meta,categories}})};
  const created = await approveSteamOffer({...input, recommendation:'  Try it with friends.  '});
  assert.equal(created.event.recommendation, 'Try it with friends.');
  assert.deepEqual(created.event.categories, ['Online Co-op','Single-player']);

  const revised = await approveSteamOffer({...input, catalog:created.catalog, recommendation:'Explore Appalachia together.'});
  const rechecked = await refreshCatalog({catalog:revised.catalog,now,fetcher:upstream()});
  const again = await approveSteamOffer({...input, catalog:rechecked.catalog, fetcher:upstream()});
  assert.equal(again.event.recommendation, 'Explore Appalachia together.');
  assert.deepEqual(again.event.categories, ['Online Co-op','Single-player']);
  assert.equal(again.catalog.events.length, 1);

  const freshModes = await refreshCatalog({catalog:again.catalog, now, fetcher:upstream({details:{...meta,categories:[]}})});
  assert.deepEqual(freshModes.catalog.events[0].categories, []);
  assert.equal(freshModes.catalog.events[0].recommendation, again.event.recommendation);
});

test('approval rejects invalid recommendations before looking up the game', async () => {
  const input = {catalog:emptyCatalog, appid:1151340, category:'trial', now,
    fetcher:() => assert.fail('Invalid copy should fail before contacting Steam')};
  for (const recommendation of [null, 3, {}, '  ', 'x'.repeat(301), 'One\ntwo', '<b>Co-op</b>']) {
    await assert.rejects(approveSteamOffer({...input, recommendation}), /plain text/);
  }
});

test('Steam facts use explicit platform booleans and play modes without inferring online play from general co-op or Remote Play', async () => {
  const details = { ...meta, platforms: { windows: true, mac: false, linux: true }, categories: [
    { description: 'Single-player' }, { description: 'Co-op' }, { description: 'Shared/Split Screen PvP' },
    { description: 'Online PvP' }, { description: 'Online Co-op' }, { description: 'Shared/Split Screen Co-op' },
    { description: 'Remote Play Together' }, { description: 'Multi-player' }, { description: 'Co-op' }
  ] };
  const first = await approveSteamOffer({ catalog: emptyCatalog, appid: 1151340, category: 'trial', now, fetcher: upstream({ details }) });
  assert.deepEqual(first.event.facts, {
    platforms: ['windows', 'linux'], playModes: ['single-player', 'co-op', 'local-multiplayer', 'online-multiplayer', 'online-co-op', 'local-co-op'],
    sourceUrl: 'https://store.steampowered.com/app/1151340/?cc=US&l=english', observedAt: now.toISOString()
  });
  const partial = await approveSteamOffer({ catalog: emptyCatalog, appid: 1151340, category: 'trial', now,
    fetcher: upstream({ details: { ...meta, platforms: { windows: 'true', mac: true, linux: 1 },
      categories: [{ description: 'Co-op' }, { description: 'Remote Play Together' }, { description: 'Multi-player' }] } }) });
  assert.deepEqual(partial.event.facts.platforms, ['macos']);
  assert.deepEqual(partial.event.facts.playModes, ['co-op']);
});

test('metadata refresh updates or explicitly clears Steam facts while preserving authored copy and failed-request evidence', async () => {
  const oldFacts = { platforms: ['windows'], playModes: ['single-player'], sourceUrl: 'https://store.steampowered.com/app/1151340/', observedAt: start };
  const original = { ...trial, facts: oldFacts, summary: 'An original game synopsis.', recommendation: 'Explore at your own pace.' };
  const initial = { ...catalog, events: [original] };
  const details = { ...meta, platforms: { windows: true, mac: true, linux: false }, short_description: 'A replacement store description.' };
  const fresh = await refreshCatalog({ catalog: initial, now, fetcher: upstream({ details }) });
  assert.deepEqual(fresh.catalog.events[0].facts.platforms, ['windows', 'macos']);
  assert.equal(fresh.catalog.events[0].facts.observedAt, now.toISOString());
  assert.equal(fresh.catalog.events[0].summary, original.summary);
  assert.equal(fresh.catalog.events[0].recommendation, original.recommendation);
  const absent = await refreshCatalog({ catalog: fresh.catalog, now, fetcher: upstream() });
  assert.equal(absent.ok, true);
  assert.equal(absent.catalog.events[0].facts, null);
  const negative = await refreshCatalog({ catalog: fresh.catalog, now,
    fetcher: upstream({ details: { ...meta, platforms: { windows: false, mac: false, linux: false }, categories: [{ description: 'Remote Play Together' }] } }) });
  assert.equal(negative.catalog.events[0].facts, null);
  const read = upstream();
  const failed = await refreshCatalog({ catalog: initial, now, fetcher: (url, options) =>
    url.includes('appdetails') ? new Response(null, { status: 503 }) : read(url, options) });
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.catalog.events[0].facts, oldFacts);
  assert.equal(failed.catalog.events[0].verifiedAt, original.verifiedAt);
});

test('Steam requirements keep each supported platform separate and read minimum rather than recommended', async () => {
  const details = { ...meta, platforms: { windows: true, mac: true, linux: true },
    pc_requirements: { minimum: minimumHTML([['Memory', '8 GB RAM'], ['Storage', '96 GB available space']]),
      recommended: minimumHTML([['Memory', '32 GB RAM'], ['Storage', '200 GB available space']]) },
    mac_requirements: { minimum: minimumHTML([['Memory', '4 GB RAM (8 GB for larger maps)']]) },
    linux_requirements: { minimum: minimumHTML([['Storage', '6 GB available space; SSD preferred']]) }
  };
  const calls = [];
  const read = upstream({ details });
  const created = await approveSteamOffer({ catalog: emptyCatalog, appid: 1151340, category: 'trial', now,
    fetcher: (url, options) => { calls.push(url); return read(url, options); } });
  assert.deepEqual(created.event.requirements, {
    minimum: [
      { platform: 'windows', memory: '8 GB RAM', storage: '96 GB available space' },
      { platform: 'macos', memory: '4 GB RAM (8 GB for larger maps)' },
      { platform: 'linux', storage: '6 GB available space; SSD preferred' }
    ],
    sourceUrl: 'https://store.steampowered.com/app/1151340/?cc=US&l=english', observedAt: now.toISOString()
  });
  assert.equal(calls.length, 2);
  assert.equal(calls.filter(url => url.includes('appdetails')).length, 1);

  const unsupported = await approveSteamOffer({ catalog: emptyCatalog, appid: 1151340, category: 'trial', now,
    fetcher: upstream({ details: { ...details, platforms: { windows: true, mac: 'true', linux: false } } }) });
  assert.deepEqual(unsupported.event.requirements.minimum, [created.event.requirements.minimum[0]]);
});

test('Steam requirement list parsing preserves safe text and discards ambiguous or unknown field markup', async () => {
  const cases = [
    [minimumHTML([['Memory', '8&nbsp;GB RAM'], ['Storage', '96&#32;GB available space (SSD &amp; HDD)']]),
      { memory: '8 GB RAM', storage: '96 GB available space (SSD & HDD)' }],
    ['<ul><li>Memory: 8 GB RAM</li><li>Storage: 96 GB available space</li></ul>',
      { memory: '8 GB RAM', storage: '96 GB available space' }],
    [minimumHTML([['Memory', '4 GB RAM'], ['Memory', '8 GB RAM'], ['Storage', '96 GB available space']]),
      { storage: '96 GB available space' }],
    [minimumHTML([['Memory', '<em>8 GB RAM</em>'], ['Storage', '96 GB available space']]),
      { storage: '96 GB available space' }],
    [minimumHTML([['Memory', '8 GB RAM'], ['Memory', '8 GB RAM']]), null],
    [minimumHTML([['Memory', '8 GB RAM Storage: 96 GB available space']]), null],
    [minimumHTML([['Memory', '8 GB\u0000 RAM']]), null],
    [minimumHTML([['Memory', '8 GB\u202e RAM']]), null],
    [minimumHTML([['Memory', '8 GB&#10;RAM']]), null],
    [minimumHTML([['Memory', '&lt;b&gt;8 GB RAM&lt;/b&gt;']]), null],
    [minimumHTML([['Memory', '&unknown; 8 GB RAM']]), null],
    [minimumHTML([['Memory', 'x'.repeat(161)]]), null],
    ['<strong>Recommended:</strong><ul><li>Memory: 16 GB RAM</li></ul>', null],
    ['<ul><li><strong>Memory:</strong>8 GB RAM</ul>', null],
    ['<p><strong>Memory:</strong>8 GB RAM</p>', null],
    ['<ul><li><span>Memory:</span>8 GB RAM</li></ul>', null]
  ];
  for (const [minimum, expected] of cases) {
    const created = await approveSteamOffer({ catalog: emptyCatalog, appid: 1151340, category: 'trial', now,
      fetcher: upstream({ details: { ...meta, platforms: { windows: true }, pc_requirements: { minimum } } }) });
    assert.deepEqual(created.event.requirements?.minimum ?? null, expected ? [{ platform: 'windows', ...expected }] : null,
      'Unexpected parse result for ' + JSON.stringify(minimum));
  }
});

test('missing or malformed Steam minimum requirements explicitly produce null without reading recommended', async () => {
  for (const pc_requirements of [undefined, null, [], '8 GB RAM', {}, { minimum: null }, { minimum: 8 },
    { minimum: {} }, { minimum: minimumHTML([['Processor', 'Dual core']]) },
    { recommended: minimumHTML([['Memory', '8 GB RAM'], ['Storage', '96 GB available space']]) }]) {
    const result = await approveSteamOffer({ catalog: emptyCatalog, appid: 1151340, category: 'trial', now,
      fetcher: upstream({ details: { ...meta, platforms: { windows: true }, pc_requirements } }) });
    assert.ok(Object.hasOwn(result.event, 'requirements'));
    assert.equal(result.event.requirements, null);
  }
});

test('successful metadata replaces or clears requirements while failed metadata preserves evidence and authored copy', async () => {
  const original = { ...trial, summary: 'An authored synopsis.', recommendation: 'Explore at your own pace.',
    facts: { platforms: ['windows'], playModes: ['single-player'], sourceUrl: 'https://store.steampowered.com/app/1151340/', observedAt: start },
    requirements: { minimum: [{ platform: 'windows', memory: '4 GB RAM' }],
      sourceUrl: 'https://store.steampowered.com/app/1151340/', observedAt: start } };
  const initial = { ...catalog, events: [original] };
  const before = structuredClone(initial);
  const details = { ...meta, platforms: { windows: true }, categories: [{ description: 'Co-op' }],
    short_description: 'New store description.', pc_requirements: {
      minimum: minimumHTML([['Memory', '8 GB RAM'], ['Storage', '96 GB available space']]) } };
  const updated = await refreshCatalog({ catalog: initial, now, fetcher: upstream({ details }) });
  assert.equal(updated.catalog.events[0].requirements.observedAt, now.toISOString());
  assert.equal(updated.catalog.events[0].requirements.minimum[0].memory, '8 GB RAM');
  assert.deepEqual(updated.catalog.events[0].facts.playModes, ['co-op']);
  assert.equal(updated.catalog.events[0].summary, original.summary);
  assert.equal(updated.catalog.events[0].recommendation, original.recommendation);
  const cleared = await refreshCatalog({ catalog: updated.catalog, now,
    fetcher: upstream({ details: { ...details, pc_requirements: {} } }) });
  assert.equal(cleared.catalog.events[0].requirements, null);
  assert.deepEqual(cleared.catalog.events[0].facts, updated.catalog.events[0].facts);

  const read = upstream({ details });
  const failed = await refreshCatalog({ catalog: initial, now, fetcher: (url, options) =>
    url.includes('appdetails') ? new Response(null, { status: 503 }) : read(url, options) });
  assert.equal(failed.ok, false);
  assert.deepEqual(failed.catalog.events[0], original);
  assert.deepEqual(initial, before);
});

test('Steam does not request or refresh requirements when no eligible offer remains', async () => {
  const requirements = { minimum: [{ platform: 'windows', memory: '8 GB RAM' }],
    sourceUrl: 'https://store.steampowered.com/app/1151340/', observedAt: start };
  const initial = { ...catalog, events: [{ ...trial, requirements }] };
  const read = upstream({ item: { ...storeItem, free_weekend: null } });
  const result = await refreshCatalog({ catalog: initial, now, fetcher: (url, options) => {
    assert.ok(!url.includes('appdetails'), 'No minimum configuration read without an eligible offer');
    return read(url, options);
  } });
  assert.equal(result.ok, true);
  assert.deepEqual(result.catalog.events[0].requirements, requirements);
  assert.equal(result.catalog.events[0].verifiedAt, start);
  assert.equal(result.catalog.events[0].unconfirmedAt, now.toISOString());
});
