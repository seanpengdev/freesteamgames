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
  const app = url.hostname === 'store.steampowered.com' && url.pathname.match(/^\/app\/(\d+)\/$/);
  if (app) {
    const appid = Number(app[1]);
    const item = {item_type:0, success:1, visible:1, appid, id:appid, name:'Paid test game',
      free_weekend:null, best_purchase_option:{final_price_in_cents:1999}};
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

async function run(f, args = [], {failure = '', renameFailure = false} = {}) {
  try {
    const result = await execute(process.execPath, ['--import', f.preloadPath, script, '--data-dir', f.dataDir, ...args], {
      cwd:f.directory, timeout:10000,
      env:{...process.env, NODE_OPTIONS:'', SCOPED_REFRESH_TEST_DIRECTORY:f.dataDir,
        SCOPED_REFRESH_TEST_TRACE:f.tracePath, SCOPED_REFRESH_TEST_NOW:now,
        SCOPED_REFRESH_TEST_FAILURE:failure, SCOPED_REFRESH_TEST_RENAME_FAILURE:renameFailure ? '1' : ''}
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
