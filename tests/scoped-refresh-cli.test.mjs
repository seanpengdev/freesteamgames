import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/refresh.mjs', import.meta.url));
const now = '2026-12-03T22:00:00.000Z';
const previous = '2026-12-03T12:00:00.000Z';
const globalCheck = '2026-12-02T08:00:00.000Z';
const json = value => JSON.stringify(value, null, 2) + '\n';
const parse = filename => readFile(filename, 'utf8').then(JSON.parse);

// Run the real CLI in a child process. All HTTP is replaced before its imports;
// unexpected URLs fail rather than falling through to the real network.
const preload = String.raw`
import { appendFileSync } from 'node:fs';
import filesystem from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const directory = process.env.SCOPED_REFRESH_TEST_DIRECTORY;
const trace = process.env.SCOPED_REFRESH_TEST_TRACE;
const log = value => appendFileSync(trace, JSON.stringify(value) + '\n');
const pathname = value => value instanceof URL ? fileURLToPath(value) : String(value);
const inDirectory = value => value === directory || value.startsWith(directory + path.sep);
for (const method of ['readFile', 'writeFile', 'rename', 'unlink', 'mkdir', 'rmdir']) {
  const original = filesystem[method];
  filesystem[method] = async function (...args) {
    const filename = pathname(args[0]);
    const target = method === 'rename' ? pathname(args[1]) : undefined;
    if (!inDirectory(filename) || (target && !inDirectory(target))) {
      log({kind:'blocked-file', method, path:filename, target});
      throw new Error('Test blocked filesystem access outside the fixture data directory');
    }
    if (inDirectory(filename) || (target && inDirectory(target))) {
      log({ kind:'file', method, path:filename, target,
        flag:method === 'writeFile' ? args[2]?.flag : undefined });
    }
    if (method === 'rename' && target === path.join(directory, 'catalog.json') &&
        process.env.SCOPED_REFRESH_TEST_RENAME_FAILURE === '1') {
      throw Object.assign(new Error('Simulated catalogue rename failure'), {code:'EIO'});
    }
    return original.apply(filesystem, args);
  };
}
syncBuiltinESMExports();

const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...values) { super(...(values.length ? values : [process.env.SCOPED_REFRESH_TEST_NOW])); }
  static now() { return RealDate.parse(process.env.SCOPED_REFRESH_TEST_NOW); }
};

globalThis.fetch = async input => {
  const url = new URL(String(input));
  log({kind:'fetch', url:url.href});
  const fail = process.env.SCOPED_REFRESH_TEST_FAILURE;
  if (url.hostname === 'www.gamerpower.com') {
    return fail === 'steam' ? new Response(null, {status:503}) : Response.json([]);
  }
  if (url.hostname === 'store.steampowered.com' && url.pathname === '/api/featuredcategories/') {
    return Response.json({specials:{items:[]}});
  }
  if (url.hostname === 'store-site-backend-static.ak.epicgames.com' && url.pathname === '/freeGamesPromotions') {
    return fail === 'epic' ? new Response(null, {status:503}) :
      Response.json({data:{Catalog:{searchStore:{elements:[]}}}});
  }
  if (url.hostname === 'sections.gog.com' && url.pathname === '/v1/pages/2f') {
    return fail === 'gog' ? new Response(null, {status:503}) :
      Response.json({config:{pageUrl:'/'},sections:[{sectionType:'HERO'}]});
  }
  if (url.hostname === 'store.steampowered.com' && url.pathname === '/api/appdetails') {
    const appid = Number(url.searchParams.get('appids'));
    return Response.json({[appid]:{success:true, data:{steam_appid:appid, type:'game', name:'Paid test game',
      is_free:false, short_description:'Verified description.', platforms:{windows:true}}}});
  }
  const app = url.hostname === 'store.steampowered.com' && url.pathname.match(/^\/app\/(\d+)\/$/);
  if (app) {
    const appid = Number(app[1]);
    const item = {item_type:0, success:1, visible:1, appid, id:appid, name:'Paid test game',
      free_weekend:null, best_purchase_option:{final_price_in_cents:1999}};
    const offer = process.env.SCOPED_REFRESH_TEST_OFFER;
    const time = Date.now() / 1000;
    if (offer === 'trial') item.free_weekend = {appid:null, start_time:time - 3600, end_time:time + 86400};
    if (offer === 'keep') item.best_purchase_option = {
      is_free_to_keep:1, final_price_in_cents:'0', free_to_keep_ends:time + 86400
    };
    const props = JSON.stringify({rgPayloads:[{rgStoreItems:[item]}]}).replace(/"/g, '&quot;');
    return new Response('<div data-featuretarget="apppage-store-browse-cache" data-props="' + props + '"></div>');
  }
  throw new Error('Unexpected mocked HTTP request: ' + url.href);
};
`;

async function fixture(t, candidates = '[]\n') {
  const directory = await mkdtemp(path.join(tmpdir(), 'dropweek-scoped-refresh-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  const dataDir = path.join(directory, 'data directory');
  await mkdir(dataDir);
  const catalog = {checkedAt:globalCheck, events:[], stores:Object.fromEntries(
    ['steam','epic','gog'].map(store => [store, {ok:true, checkedAt:previous, attemptedAt:previous,
      consecutiveFailures:0, failedSince:null, lastErrors:[]}]))};
  const catalogPath = path.join(dataDir, 'catalog.json');
  const candidatesPath = path.join(dataDir, 'candidates.json');
  const preloadPath = path.join(directory, 'mock-runtime.mjs');
  const tracePath = path.join(directory, 'trace.jsonl');
  await writeFile(preloadPath, preload);
  await writeFile(catalogPath, json(catalog));
  if (candidates !== null) await writeFile(candidatesPath, candidates);
  return {directory, dataDir, catalog, catalogPath, candidatesPath, preloadPath, tracePath};
}

async function run(f, args = [], {failure = '', renameFailure = false, offer = ''} = {}) {
  try {
    const result = await execute(process.execPath, ['--import', f.preloadPath, script, '--data-dir', f.dataDir, ...args], {
      cwd:f.directory, timeout:10000,
      env:{...process.env, NODE_OPTIONS:'', SCOPED_REFRESH_TEST_DIRECTORY:f.dataDir,
        SCOPED_REFRESH_TEST_TRACE:f.tracePath, SCOPED_REFRESH_TEST_NOW:now,
        SCOPED_REFRESH_TEST_FAILURE:failure, SCOPED_REFRESH_TEST_RENAME_FAILURE:renameFailure ? '1' : '',
        SCOPED_REFRESH_TEST_OFFER:offer}
    });
    return {...result, code:0};
  } catch (error) {
    return {stdout:error.stdout || '', stderr:error.stderr || error.message, code:error.code};
  }
}

async function operations(f) {
  const contents = await readFile(f.tracePath, 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  return contents.trim() ? contents.trim().split('\n').map(JSON.parse) : [];
}

function assertAtomicCatalogWrite(f, log) {
  const writes = log.filter(entry => entry.kind === 'file' && entry.method === 'writeFile');
  assert.ok(!writes.some(entry => entry.path === f.catalogPath), 'Do not truncate the saved catalogue in place');
  const temporary = writes.find(entry => entry.path.startsWith(f.catalogPath + '.') && entry.path.endsWith('.tmp'));
  assert.ok(temporary, 'Write a complete temporary catalogue');
  assert.equal(temporary.flag, 'wx');
  const replacement = log.findIndex(entry => entry.method === 'rename' &&
    entry.path === temporary.path && entry.target === f.catalogPath);
  assert.ok(replacement > log.indexOf(temporary), 'Replace only after writing the temporary file');
  const lock = path.join(f.dataDir, '.refresh.lock');
  const acquired = log.findIndex(entry => entry.method === 'writeFile' && entry.path === lock);
  assert.ok(acquired >= 0 && acquired < replacement, 'Acquire the shared lock before replacing the catalogue');
  assert.ok(log.findIndex(entry => entry.method === 'unlink' && entry.path === lock) > replacement);
}

async function assertCleanDirectory(f, candidateExists = true) {
  assert.deepEqual((await readdir(f.dataDir)).sort(), candidateExists ? ['candidates.json','catalog.json'] : ['catalog.json']);
}

async function assertPreflightRejection(t, args) {
  const candidates = json([{key:'queued-42', appid:42, title:'Existing candidate', firstSeen:previous, lastSeen:previous}]);
  const f = await fixture(t, candidates);
  const before = await readFile(f.catalogPath, 'utf8');
  const result = await run(f, args, {offer:'keep'});
  const log = await operations(f);
  assert.deepEqual(log, [], 'Reject before data, lock or HTTP access: ' + JSON.stringify(args));
  assert.equal(result.code, 1, JSON.stringify({args, result}));
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /approve|discover|category|app.?id|argument/i);
  assert.equal(await readFile(f.catalogPath, 'utf8'), before);
  assert.equal(await readFile(f.candidatesPath, 'utf8'), candidates);
  await assertCleanDirectory(f);
}

const invalidAppIds = ['', 'abc', '0', '-1', '1.5', '4294967296', '0x2a', '4.2e1', ' ', ' 42', '42 ', '042'];
for (const option of ['discover', 'approve']) {
  test('invalid --' + option + ' IDs fail preflight instead of being ignored or coerced', async t => {
    for (const value of invalidAppIds) {
      await t.test(JSON.stringify(value), async t => {
        await assertPreflightRejection(t, ['--' + option + '=' + value, ...(option === 'approve' ? ['--category','keep'] : [])]);
      });
    }
  });
}

test('mixed discovery IDs and explicit approval/discovery combinations reject atomically', async t => {
  const cases = [
    ['--discover','42','--discover','abc'], ['--discover','abc','--discover','42'],
    ['--approve','42','--category','keep','--discover','43'],
    ['--discover','43','--approve','42','--category','trial']
  ];
  for (const args of cases) await t.test(args.join(' '), t => assertPreflightRejection(t, args));
});

test('approval requires a valid category and category presence always requires approval', async t => {
  const cases = [
    ['--approve',''], ['--approve','42'], ['--approve','42','--category',''], ['--approve','42','--category','invalid'],
    ['--category','keep'], ['--category',''], ['--category','trial']
  ];
  for (const args of cases) await t.test(JSON.stringify(args), t => assertPreflightRejection(t, args));
});

test('an explicitly empty data directory cannot fall back to real project data or resolve whitespace as a new directory', async t => {
  for (const value of ['', '   ']) {
    const f = await fixture(t);
    const result = await run(f, ['--data-dir',value]);
    assert.deepEqual(await operations(f), [], 'Reject before filesystem access, including blocked operations outside the fixture');
    assert.equal(result.code, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /data.dir|directory|argument/i);
    assert.deepEqual(await parse(f.catalogPath), f.catalog);
    assert.deepEqual(await parse(f.candidatesPath), []);
    await assertCleanDirectory(f);
  }
});

test('repeated canonical discovery IDs check each distinct app once, including both numeric bounds', async t => {
  const f = await fixture(t);
  const result = await run(f, ['--store','steam','--discover','1','--discover','4294967295','--discover','1']);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stderr, '');
  const calls = (await operations(f)).filter(entry => entry.kind === 'fetch').map(entry => new URL(entry.url));
  assert.deepEqual(calls.filter(url => /^\/app\//.test(url.pathname)).map(url => url.pathname).sort(),
    ['/app/1/','/app/4294967295/']);
  assert.equal(calls.length, 4, 'Two discovery sources and one official page per distinct app');
  const saved = await parse(f.catalogPath);
  assert.equal(saved.checkedAt, globalCheck);
  assert.equal(saved.stores.steam.checkedAt, now);
  assert.deepEqual(saved.events, []);
  assert.deepEqual(await parse(f.candidatesPath), []);
  await assertCleanDirectory(f);
});

test('valid keep and trial approvals verify the official offer and remove only its queued app', async t => {
  for (const [category, appid] of [['keep',1], ['trial',4294967295]]) {
    const remaining = {key:'other-42', appid:42, title:'Other candidate', firstSeen:previous, lastSeen:previous};
    const candidates = [{key:'selected', appid, title:'Selected candidate', firstSeen:previous, lastSeen:previous}, remaining];
    const f = await fixture(t, json(candidates));
    const recommendation = 'A reviewed recommendation for this game.';
    const result = await run(f, ['--approve',String(appid),'--category',category,'--recommendation',recommendation], {offer:category});
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.match(result.stdout, /Verified and approved/);
    const saved = await parse(f.catalogPath);
    assert.equal(saved.checkedAt, globalCheck);
    assert.deepEqual(saved.stores, f.catalog.stores);
    assert.equal(saved.events.length, 1);
    const [event] = saved.events;
    assert.equal(event.appid, appid);
    assert.equal(event.category, category);
    assert.equal(event.region, 'US');
    assert.equal(event.verifiedAt, now);
    assert.equal(event.end, '2026-12-04T22:00:00.000Z');
    assert.equal(event.recommendation, recommendation);
    assert.equal(new URL(event.storeUrl).pathname, '/app/' + appid + '/');
    assert.equal(event.sourceUrl, event.storeUrl);
    assert.deepEqual(event.facts.platforms, ['windows']);
    assert.equal(event.facts.observedAt, now);
    assert.deepEqual(await parse(f.candidatesPath), [remaining]);
    const log = await operations(f), calls = log.filter(entry => entry.kind === 'fetch').map(entry => new URL(entry.url));
    assert.equal(calls.length, 2, 'Approval reads only the selected official page and app metadata');
    assert.ok(calls.every(url => url.hostname === 'store.steampowered.com'));
    assert.ok(calls.some(url => url.pathname === '/app/' + appid + '/'));
    assert.ok(calls.some(url => url.pathname === '/api/appdetails' && url.searchParams.get('appids') === String(appid)));
    assertAtomicCatalogWrite(f, log);
    await assertCleanDirectory(f);
  }
});

test('invalid store selections and incompatible arguments reject before data files, locks or HTTP', async t => {
  const cases = [
    ['--store','invalid'], ['--store',''], ['--store','all'], ['--store'],
    ...['steam','epic','gog'].map(store => ['--store',store,'--approve','42','--category','keep']),
    ...['epic','gog'].map(store => ['--store',store,'--discover','42'])
  ];
  for (const args of cases) {
    const f = await fixture(t, '{not valid candidate JSON');
    const before = await readFile(f.catalogPath, 'utf8');
    const result = await run(f, args);
    assert.equal(result.code, 1, JSON.stringify({args, result}));
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /store|approve|discover|argument/i);
    assert.deepEqual(await operations(f), [], 'Reject before any data-directory access: ' + JSON.stringify(args));
    assert.equal(await readFile(f.catalogPath, 'utf8'), before);
    assert.equal(await readFile(f.candidatesPath, 'utf8'), '{not valid candidate JSON');
    await assertCleanDirectory(f);
  }
});

for (const store of ['epic','gog']) {
  test(store + ' refresh ignores missing or malformed Steam candidates and reports its own check time', async t => {
    for (const candidates of [null, '{broken candidate JSON\n']) {
      const f = await fixture(t, candidates);
      const result = await run(f, ['--store',store]);
      assert.equal(result.code, 0, result.stderr);
      assert.equal(result.stderr, '');
      const saved = await parse(f.catalogPath);
      assert.equal(saved.checkedAt, globalCheck);
      assert.equal(saved.stores[store].checkedAt, now);
      assert.equal(saved.stores[store].attemptedAt, now);
      for (const other of ['steam','epic','gog'].filter(value => value !== store))
        assert.deepEqual(saved.stores[other], f.catalog.stores[other]);
      assert.ok(result.stdout.includes(now), result.stdout);
      assert.ok(!result.stdout.includes(globalCheck), 'Do not report the unchanged global check as the selected store check');
      const log = await operations(f);
      assert.ok(!log.some(entry => entry.path === f.candidatesPath || entry.target === f.candidatesPath));
      const calls = log.filter(entry => entry.kind === 'fetch');
      assert.equal(calls.length, 1);
      assert.equal(new URL(calls[0].url).hostname,
        store === 'epic' ? 'store-site-backend-static.ak.epicgames.com' : 'sections.gog.com');
      assertAtomicCatalogWrite(f, log);
      if (candidates !== null) assert.equal(await readFile(f.candidatesPath, 'utf8'), candidates);
      await assertCleanDirectory(f, candidates !== null);
    }
  });
}

test('scoped refresh uses the existing data-directory lock before source requests or catalogue reads', async t => {
  for (const store of ['steam','epic','gog']) {
    const f = await fixture(t);
    const lockPath = path.join(f.dataDir, '.refresh.lock');
    const owner = json({pid:process.pid, host:hostname()});
    await writeFile(lockPath, owner);
    const result = await run(f, ['--store',store]);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Another refresh is running/);
    assert.equal(await readFile(lockPath, 'utf8'), owner);
    assert.deepEqual(await parse(f.catalogPath), f.catalog);
    const log = await operations(f);
    assert.ok(!log.some(entry => entry.kind === 'fetch' || entry.path === f.catalogPath || entry.path === f.candidatesPath));
    assert.deepEqual((await readdir(f.dataDir)).sort(), ['.refresh.lock','candidates.json','catalog.json']);
  }
});

test('a failed selected source saves only its failure diagnostics before exiting unsuccessfully', async t => {
  for (const store of ['steam','epic','gog']) {
    const candidates = store === 'steam' ? '[]\n' : '{untouched malformed candidates';
    const f = await fixture(t, candidates);
    const result = await run(f, ['--store',store], {failure:store});
    assert.equal(result.code, 1, result.stderr);
    assert.match(result.stderr, /503/);
    const saved = await parse(f.catalogPath);
    assert.equal(saved.checkedAt, globalCheck);
    assert.equal(saved.stores[store].ok, false);
    assert.equal(saved.stores[store].checkedAt, previous);
    assert.equal(saved.stores[store].attemptedAt, now);
    assert.equal(saved.stores[store].failedSince, now);
    assert.equal(saved.stores[store].consecutiveFailures, 1);
    assert.match(saved.stores[store].lastErrors.join(' '), /503/);
    for (const other of ['steam','epic','gog'].filter(value => value !== store))
      assert.deepEqual(saved.stores[other], f.catalog.stores[other]);
    const log = await operations(f);
    assertAtomicCatalogWrite(f, log);
    if (store !== 'steam') {
      assert.equal(await readFile(f.candidatesPath, 'utf8'), candidates);
      assert.ok(!log.some(entry => entry.path === f.candidatesPath || entry.target === f.candidatesPath));
    }
    await assertCleanDirectory(f);
  }
});

test('a failed atomic replacement preserves the original catalogue and removes its lock and temporary file', async t => {
  const f = await fixture(t, '{untouched candidates');
  const before = await readFile(f.catalogPath, 'utf8');
  const result = await run(f, ['--store','epic'], {renameFailure:true});
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Simulated catalogue rename failure/);
  assert.equal(await readFile(f.catalogPath, 'utf8'), before);
  assert.equal(await readFile(f.candidatesPath, 'utf8'), '{untouched candidates');
  assertAtomicCatalogWrite(f, await operations(f));
  await assertCleanDirectory(f);
});

test('Steam and unscoped refresh retain candidate reading, cleanup and missing-file creation', async t => {
  for (const args of [[], ['--store','steam']]) {
    for (const candidates of [null, json([{key:'steam-42', appid:42, title:'Prior candidate',
      firstSeen:previous, lastSeen:previous}])]) {
      const f = await fixture(t, candidates);
      const result = await run(f, args);
      assert.equal(result.code, 0, result.stderr);
      assert.deepEqual(await parse(f.candidatesPath), []);
      const log = await operations(f);
      assert.ok(log.some(entry => entry.method === 'readFile' && entry.path === f.candidatesPath));
      assert.ok(log.some(entry => entry.method === 'rename' && entry.target === f.candidatesPath));
      const calls = log.filter(entry => entry.kind === 'fetch').map(entry => entry.url);
      assert.equal(calls.some(url => url.includes('/app/42/')), candidates !== null);
      assert.equal(calls.some(url => url.includes('epicgames.com')), args.length === 0);
      assert.equal(calls.some(url => url.includes('sections.gog.com')), args.length === 0);
      const saved = await parse(f.catalogPath);
      assert.equal(saved.stores.steam.checkedAt, now);
      assert.equal(saved.checkedAt, args.length ? globalCheck : now);
      assert.ok(result.stdout.includes(now));
      await assertCleanDirectory(f);
    }
    const f = await fixture(t, '{malformed Steam queue');
    const result = await run(f, args);
    assert.equal(result.code, 1);
    assert.deepEqual(await parse(f.catalogPath), f.catalog);
    assert.equal(await readFile(f.candidatesPath, 'utf8'), '{malformed Steam queue');
    assert.ok(!(await operations(f)).some(entry => entry.kind === 'fetch'));
    await assertCleanDirectory(f);
  }
});
