import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { applyEpicReview } from '../src/epic-review.mjs';

const execute = promisify(execFile);
const cli = fileURLToPath(new URL('../scripts/review-epic-offer.mjs', import.meta.url));
const refresh = fileURLToPath(new URL('../scripts/refresh.mjs', import.meta.url));
const json = value => JSON.stringify(value, null, 2) + '\n';
const parse = filename => readFile(filename, 'utf8').then(JSON.parse);

async function fixture(t) {
  const directory = await mkdtemp(path.join(tmpdir(), 'epic-review-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const dataDir = path.join(directory, 'data');
  await mkdir(dataDir);
  const now = Date.now();
  const input = { version: 1, action: 'verify', campaignId: 'sample-december', title: 'Sample Game',
    storeUrl: 'https://store.epicgames.com/en-US/p/sample-game', sourceUrl: 'https://store.epicgames.com/en-US/p/sample-game',
    observedAt: new Date(now - 120_000).toISOString(), end: new Date(now + 86_400_000).toISOString(),
    region: 'US', currency: 'USD', originalPrice: 1999, currentPrice: 0, baseGame: true, fullGame: true,
    platforms: ['windows'], freeToKeep: true, couponRequired: false, subscriptionRequired: false, keyRequired: false,
    evidence: 'The official product page offers the complete base game for free to keep.',
    deadlineEvidence: 'The official offer ends at the stated UTC deadline.', reviewer: 'Test reviewer' };
  const other = { id: 'other-game', gameSlug: 'other-game', store: 'gog', productId: 'other-game', title: 'Other Game',
    storeUrl: 'https://www.gog.com/en/game/other_game', category: 'keep', start: input.observedAt, end: input.end,
    verifiedAt: input.observedAt };
  const catalog = { checkedAt: input.observedAt, stores: { epic: { ok: false, checkedAt: null } }, events: [other] };
  const inputPath = path.join(directory, 'input.json');
  const catalogPath = path.join(dataDir, 'catalog.json');
  await writeFile(inputPath, json(input));
  await writeFile(catalogPath, json(catalog));
  await writeFile(path.join(dataDir, 'candidates.json'), json([{ key: 'untouched-candidate' }]));
  return { directory, dataDir, inputPath, catalogPath, input, catalog };
}

async function run(f, args = [], command = cli) {
  try {
    const result = await execute(process.execPath, [command, '--data-dir', f.dataDir, ...args], { timeout: 15_000 });
    return { ...result, code: 0 };
  } catch (error) {
    return { stdout: error.stdout, stderr: error.stderr, code: error.code };
  }
}

function createDatabase(filename, catalog, { row = true } = {}) {
  const db = new DatabaseSync(filename);
  db.exec(`CREATE TABLE tracker_state (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, snapshot TEXT NOT NULL,
    candidates TEXT NOT NULL, last_attempt TEXT NOT NULL, refresh_ok INTEGER NOT NULL);
    CREATE TABLE activity_totals (day TEXT, action TEXT, total INTEGER);
    INSERT INTO activity_totals VALUES ('2026-12-03', 'claim', 12);`);
  if (row) db.prepare('INSERT INTO tracker_state VALUES (1, 7, ?, ?, ?, 0)')
    .run(JSON.stringify(catalog), '[{"key":"db-only-candidate"}]', 'db-original-attempt');
  db.close();
}

test('default preview validates input without writing an audit, lock, catalog or database', async t => {
  const f = await fixture(t);
  const before = await readFile(f.catalogPath, 'utf8');
  const result = await run(f, ['--input', f.inputPath]);
  assert.equal(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.status, 'input validated');
  assert.equal(output.mode, 'preview');
  assert.equal(output.proposedChange, true);
  assert.equal(output.event.verifiedAt, f.input.observedAt);
  assert.equal(await readFile(f.catalogPath, 'utf8'), before);
  assert.deepEqual((await readdir(f.dataDir)).sort(), ['candidates.json', 'catalog.json']);
});

test('apply saves an immutable audit before publication and audit replay is a no-op', async t => {
  const f = await fixture(t);
  const result = await run(f, ['--input', f.inputPath, '--apply']);
  assert.equal(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  const audit = await parse(output.audit);
  const catalog = await parse(f.catalogPath);
  assert.equal(output.catalog, 'updated');
  assert.equal(audit.input.reviewer, f.input.reviewer);
  assert.equal(audit.input.deadlineEvidence, f.input.deadlineEvidence);
  assert.equal(catalog.events[1].reviewId, audit.reviewId);
  assert.equal(catalog.events[1].verifiedAt, f.input.observedAt);
  assert.deepEqual(catalog.events[0], f.catalog.events[0]);
  assert.deepEqual(catalog.stores, f.catalog.stores);
  assert.equal(catalog.checkedAt, f.catalog.checkedAt);
  assert.deepEqual(await parse(path.join(f.dataDir, 'candidates.json')), [{ key: 'untouched-candidate' }]);
  const [auditText, catalogText, auditStat, catalogStat] = await Promise.all([
    readFile(output.audit, 'utf8'), readFile(f.catalogPath, 'utf8'), stat(output.audit), stat(f.catalogPath)
  ]);
  const replay = await run(f, ['--audit', output.audit, '--apply']);
  assert.equal(replay.code, 0, replay.stderr);
  assert.equal(JSON.parse(replay.stdout).catalog, 'already applied');
  assert.equal(await readFile(output.audit, 'utf8'), auditText);
  assert.equal(await readFile(f.catalogPath, 'utf8'), catalogText);
  assert.equal((await stat(output.audit)).mtimeMs, auditStat.mtimeMs);
  assert.equal((await stat(f.catalogPath)).mtimeMs, catalogStat.mtimeMs);
  const duplicate = await run(f, ['--input', f.inputPath, '--apply']);
  assert.equal(duplicate.code, 1);
  assert.match(duplicate.stderr, /older or equal observation/);
  assert.equal((await readdir(path.dirname(output.audit))).length, 1);
});

test('a modified saved audit cannot overwrite the immutable original', async t => {
  const f = await fixture(t);
  const applied = JSON.parse((await run(f, ['--input', f.inputPath, '--apply'])).stdout);
  const audit = await parse(applied.audit);
  const original = await readFile(applied.audit, 'utf8');
  const catalog = await readFile(f.catalogPath, 'utf8');
  audit.input.title = 'A different title';
  const altered = path.join(f.directory, 'altered.json');
  await writeFile(altered, json(audit));
  const result = await run(f, ['--audit', altered, '--apply']);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /saved audit conflicts/);
  assert.equal(await readFile(applied.audit, 'utf8'), original);
  assert.equal(await readFile(f.catalogPath, 'utf8'), catalog);
});

test('shared refresh lock rejects overlapping import and refresh writes', async t => {
  const f = await fixture(t);
  const lock = path.join(f.dataDir, '.refresh.lock');
  const owner = json({ pid: process.pid, host: hostname() });
  await writeFile(lock, owner);
  for (const command of [cli, refresh]) {
    const result = await run(f, command === cli ? ['--input', f.inputPath, '--apply'] : [], command);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /Another refresh is running/);
    assert.equal(await readFile(lock, 'utf8'), owner);
  }
  assert.deepEqual(await parse(f.catalogPath), f.catalog);
  assert.deepEqual((await readdir(f.dataDir)).sort(), ['.refresh.lock', 'candidates.json', 'catalog.json']);
});

test('invalid inputs and nonlocal paths fail without creating files', async t => {
  const f = await fixture(t);
  const oversized = path.join(f.directory, 'oversized.json');
  await writeFile(oversized, ' '.repeat(65_537));
  for (const args of [[], ['--input', f.inputPath, '--audit', f.inputPath],
    ['--input', 'https://example.com/review.json', '--apply'], ['--input', oversized, '--apply'],
    ['--input', f.directory, '--apply'], ['--input', f.inputPath, '--sync-local-db', path.join(f.directory, 'new.sqlite')],
    ['--input', f.inputPath, '--apply', '--sync-local-db', 'https://example.com/db']]) {
    const result = await run(f, args);
    assert.equal(result.code, 1, JSON.stringify(args));
  }
  assert.deepEqual(await parse(f.catalogPath), f.catalog);
  assert.deepEqual((await readdir(f.dataDir)).sort(), ['candidates.json', 'catalog.json']);
});

test('SQLite sync merges into the latest snapshot without replacing metadata, candidates or stats', async t => {
  const f = await fixture(t);
  const databasePath = path.join(f.directory, 'isolated.sqlite');
  const latest = { ...f.catalog, checkedAt: 'newer-db-check', stores: { epic: { ok: true, checkedAt: 'newer-db-check' } },
    events: [{ ...f.catalog.events[0], title: 'Newer Other Game', recommendation: 'Database-only review.' },
      { ...f.catalog.events[0], id: 'db-only-game', gameSlug: 'db-only-game', productId: 'db-only-game', title: 'DB-only Game' }] };
  createDatabase(databasePath, latest);
  const result = await run(f, ['--input', f.inputPath, '--apply', '--sync-local-db', databasePath]);
  assert.equal(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.deepEqual(output.database, { status: 'synced', revision: 8 });
  let db = new DatabaseSync(databasePath);
  const state = db.prepare('SELECT * FROM tracker_state').get();
  const saved = JSON.parse(state.snapshot);
  assert.deepEqual(saved.events[0], latest.events[0]);
  assert.deepEqual(saved.events[1], latest.events[1]);
  assert.deepEqual(saved.stores, latest.stores);
  assert.equal(saved.checkedAt, latest.checkedAt);
  assert.equal(saved.events[2].reviewId, output.reviewId);
  assert.equal(state.candidates, '[{"key":"db-only-candidate"}]');
  assert.equal(state.last_attempt, 'db-original-attempt');
  assert.equal(state.refresh_ok, 0);
  assert.equal(db.prepare('SELECT total FROM activity_totals').get().total, 12);
  db.close();
  const replay = await run(f, ['--audit', output.audit, '--apply', '--sync-local-db', databasePath]);
  assert.equal(replay.code, 0, replay.stderr);
  assert.deepEqual(JSON.parse(replay.stdout).database, { status: 'already applied', revision: 8 });
  db = new DatabaseSync(databasePath);
  assert.equal(db.prepare('SELECT snapshot FROM tracker_state').get().snapshot, state.snapshot);
  db.close();
});

test('failed SQLite synchronization leaves a recorded local change that the same audit can retry', async t => {
  const f = await fixture(t);
  const databasePath = path.join(f.directory, 'isolated.sqlite');
  new DatabaseSync(databasePath).close();
  const failed = await run(f, ['--input', f.inputPath, '--apply', '--sync-local-db', databasePath]);
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /catalog is applied; database is not synced/);
  assert.match(failed.stderr, /no tracker_state schema/);
  const output = JSON.parse(failed.stdout);
  assert.equal(output.status, 'partially applied');
  assert.equal(output.database.status, 'not synced');
  const fileState = await readFile(f.catalogPath, 'utf8');
  assert.equal(JSON.parse(fileState).events[1].reviewId, output.reviewId);
  createDatabase(databasePath, f.catalog);
  const replay = await run(f, ['--audit', output.audit, '--apply', '--sync-local-db', databasePath]);
  assert.equal(replay.code, 0, replay.stderr);
  assert.equal(JSON.parse(replay.stdout).catalog, 'already applied');
  assert.deepEqual(JSON.parse(replay.stdout).database, { status: 'synced', revision: 8 });
  assert.equal(await readFile(f.catalogPath, 'utf8'), fileState);
});

test('an empty local state is initialized without inventing source health or check timestamps', async t => {
  for (const hasTimestamp of [true, false]) {
    const f = await fixture(t);
    const baseline = { ...f.catalog, checkedAt: hasTimestamp ? f.catalog.checkedAt : null };
    await writeFile(f.catalogPath, json(baseline));
    const databasePath = path.join(f.directory, 'isolated.sqlite');
    createDatabase(databasePath, baseline, { row: false });
    const result = await run(f, ['--input', f.inputPath, '--apply', '--sync-local-db', databasePath]);
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).database, { status: 'synced', revision: 1, initialized: true });
    const db = new DatabaseSync(databasePath);
    const state = db.prepare('SELECT * FROM tracker_state').get();
    const snapshot = JSON.parse(state.snapshot);
    assert.deepEqual(snapshot.stores, baseline.stores);
    assert.equal(snapshot.checkedAt, baseline.checkedAt);
    assert.equal(state.last_attempt, baseline.checkedAt || '');
    assert.equal(state.refresh_ok, 0);
    assert.equal(state.candidates, '[]');
    assert.equal(db.prepare('SELECT total FROM activity_totals').get().total, 12);
    db.close();
  }
});

test('a newer database observation rejects an older audit without rolling back the file or database', async t => {
  const f = await fixture(t);
  const applied = JSON.parse((await run(f, ['--input', f.inputPath, '--apply'])).stdout);
  const fileText = await readFile(f.catalogPath, 'utf8');
  const latest = JSON.parse(fileText);
  latest.events[1] = { ...latest.events[1], reviewId: '00000000-0000-4000-8000-000000000001',
    verifiedAt: new Date(Date.now() - 30_000).toISOString(), reviewedAt: new Date(Date.now() - 30_000).toISOString() };
  const databasePath = path.join(f.directory, 'isolated.sqlite');
  createDatabase(databasePath, latest);
  const result = await run(f, ['--audit', applied.audit, '--apply', '--sync-local-db', databasePath]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /older or equal observation/);
  assert.equal(JSON.parse(result.stdout).database.status, 'not synced');
  const db = new DatabaseSync(databasePath);
  const saved = db.prepare('SELECT revision, snapshot FROM tracker_state').get();
  assert.equal(saved.revision, 7);
  assert.deepEqual(JSON.parse(saved.snapshot), latest);
  db.close();
  assert.equal(await readFile(f.catalogPath, 'utf8'), fileText);
});

test('file idempotency cannot use stale evidence to initialize an empty database', async t => {
  const f = await fixture(t);
  const input = { ...f.input, observedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() };
  const historic = applyEpicReview({ catalog: f.catalog, input, reviewId: '00000000-0000-4000-8000-000000000002',
    now: new Date(Date.parse(input.observedAt) + 60_000) });
  await writeFile(f.catalogPath, json(historic.catalog));
  const auditPath = path.join(f.directory, 'historic-audit.json');
  await writeFile(auditPath, json(historic.auditEntry));
  const databasePath = path.join(f.directory, 'isolated.sqlite');
  createDatabase(databasePath, f.catalog, { row: false });
  const result = await run(f, ['--audit', auditPath, '--apply', '--sync-local-db', databasePath]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /first database synchronization requires a recent observation/);
  assert.equal(JSON.parse(result.stdout).catalog, 'already applied');
  const db = new DatabaseSync(databasePath);
  assert.equal(db.prepare('SELECT count(*) AS n FROM tracker_state').get().n, 0);
  db.close();
  assert.deepEqual(await parse(f.catalogPath), historic.catalog);
});

test('withdrawal is audited and prevents the same input from renewing a review', async t => {
  const f = await fixture(t);
  const applied = await run(f, ['--input', f.inputPath, '--apply']);
  assert.equal(applied.code, 0, applied.stderr);
  const withdraw = { version: 1, action: 'withdraw', campaignId: f.input.campaignId,
    observedAt: new Date(Date.now() - 60_000).toISOString(), sourceUrl: f.input.sourceUrl,
    reviewer: f.input.reviewer, reason: 'The official page no longer offers a free permanent license.' };
  await writeFile(f.inputPath, json(withdraw));
  const result = await run(f, ['--input', f.inputPath, '--apply']);
  assert.equal(result.code, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  const event = (await parse(f.catalogPath)).events[1];
  assert.equal(event.unconfirmedAt, withdraw.observedAt);
  assert.equal(event.verifiedAt, f.input.observedAt);
  assert.equal((await parse(output.audit)).input.reason, withdraw.reason);
  assert.equal((await run(f, ['--input', f.inputPath, '--apply'])).code, 1);
});
