import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, mkdir, open, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { applyEpicReview } from '../src/epic-review.mjs';
import { readJSON, replaceJSON, withCatalogLock } from './local-catalog.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const maximumInputBytes = 65_536;
const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;

function localPath(value, name) {
  if (typeof value !== 'string' || !value.trim() || /^[a-z][a-z\d+.-]*:/i.test(value) || value.includes('\0')) {
    throw new Error(name + ' must be a local filesystem path, not a URL.');
  }
  return path.resolve(value);
}

async function readBoundedJSON(filename) {
  // NONBLOCK lets us reject pipes before a read can block indefinitely.
  const handle = await open(filename, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maximumInputBytes) throw new Error('Review input must be a regular JSON file no larger than 64 KiB.');
    const buffer = Buffer.alloc(maximumInputBytes + 1);
    let total = 0;
    while (total < buffer.length) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, total);
      if (!bytesRead) break;
      total += bytesRead;
    }
    if (total > maximumInputBytes) throw new Error('Review input must be no larger than 64 KiB.');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, total)));
  } finally {
    await handle.close();
  }
}

function auditEnvelope(value, now) {
  const keys = ['version', 'reviewId', 'recordedAt', 'eventId', 'action', 'input'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length ||
      Object.keys(value).some(key => !keys.includes(key)) || value.version !== 1 ||
      typeof value.reviewId !== 'string' || !uuid.test(value.reviewId) ||
      typeof value.eventId !== 'string' || !value.eventId || value.eventId.length > 240 ||
      !['verify', 'withdraw'].includes(value.action) || value.input?.action !== value.action) {
    throw new Error('Invalid saved audit envelope.');
  }
  const recorded = Date.parse(value.recordedAt);
  if (typeof value.recordedAt !== 'string' || !Number.isFinite(recorded) ||
      new Date(recorded).toISOString() !== value.recordedAt || recorded > now.getTime() ||
      recorded < Date.parse(value.input.observedAt)) throw new Error('Invalid saved audit recordedAt.');
  return { ...value, reviewId: value.reviewId.toLowerCase() };
}

function sameAudit(a, b) {
  // A retry uses the original immutable recordedAt, not the retry clock.
  return a.reviewId === b.reviewId && a.eventId === b.eventId && a.action === b.action &&
    isDeepStrictEqual(a.input, b.input);
}

async function writeAuditOnce(filename, audit, now) {
  await mkdir(path.dirname(filename), { recursive: true });
  const temp = filename + '.' + randomUUID() + '.tmp';
  try {
    const handle = await open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(JSON.stringify(audit, null, 2) + '\n');
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Publish a complete record without replacing an existing review ID.
    try {
      await link(temp, filename);
      return audit;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const existing = auditEnvelope(await readBoundedJSON(filename), now);
      if (!sameAudit(existing, audit)) throw new Error('The saved audit conflicts with this review ID; no catalog changes were applied.');
      return existing;
    }
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function syncLocalDatabase(filename, audit, baseline) {
  const info = await stat(filename);
  if (!info.isFile()) throw new Error('--sync-local-db must identify an existing SQLite file.');
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(filename);
  let transaction = false;
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec('BEGIN IMMEDIATE');
    transaction = true;
    if (!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tracker_state'").get()) {
      throw new Error('Local database has no tracker_state schema. Initialize and refresh the local app before retrying this saved audit.');
    }
    const saved = db.prepare('SELECT revision, snapshot FROM tracker_state WHERE id = 1').get();
    if (saved && (!Number.isSafeInteger(saved.revision) || saved.revision < 0)) throw new Error('Local database has an invalid revision.');
    const now = new Date();
    if (!saved && (now.getTime() - Date.parse(audit.input.observedAt) >= 86_400_000 ||
        (audit.action === 'verify' && Date.parse(audit.input.end) <= now.getTime()))) {
      throw new Error('A first database synchronization requires a recent observation and a current offer; record a new review before initializing local state.');
    }
    const result = applyEpicReview({ catalog: saved ? JSON.parse(saved.snapshot) : baseline,
      input: audit.input, reviewId: audit.reviewId, now });
    if (result.auditEntry.eventId !== audit.eventId) throw new Error('Local database promotion identity differs from the saved audit. Resolve the catalog conflict before retrying.');
    if (!saved) {
      // Fresh local previews create the schema before their first stored refresh.
      // Seed that empty state from the file we read under the lock, preserving
      // its dated source evidence rather than inventing a successful check now.
      const lastAttempt = [baseline.attemptedAt, baseline.checkedAt]
        .find(value => typeof value === 'string' && Number.isFinite(Date.parse(value))) || '';
      const healthy = !baseline.refreshFailed && ['steam', 'epic', 'gog'].every(store =>
        baseline.stores?.[store]?.ok === true && Number.isFinite(Date.parse(baseline.stores[store].checkedAt)));
      db.prepare('INSERT INTO tracker_state (id, revision, snapshot, candidates, last_attempt, refresh_ok) VALUES (1, 1, ?, ?, ?, ?)')
        .run(JSON.stringify(result.catalog), '[]', lastAttempt, Number(healthy));
    } else if (result.changed) {
      const update = db.prepare('UPDATE tracker_state SET snapshot = ?, revision = revision + 1 WHERE id = 1 AND revision = ?')
        .run(JSON.stringify(result.catalog), saved.revision);
      if (update.changes !== 1) throw new Error('Local database revision changed; retry this saved audit.');
    }
    db.exec('COMMIT');
    transaction = false;
    return saved ? { status: result.changed ? 'synced' : 'already applied', revision: saved.revision + Number(result.changed) } :
      { status: 'synced', revision: 1, initialized: true };
  } finally {
    try { if (transaction) db.exec('ROLLBACK'); } finally { db.close(); }
  }
}

async function run() {
  const args = parseArgs({ options: {
    input: { type: 'string' }, audit: { type: 'string' }, 'data-dir': { type: 'string' },
    apply: { type: 'boolean' }, 'sync-local-db': { type: 'string' }, help: { type: 'boolean', short: 'h' }
  } }).values;
  if (args.help) {
    console.log('Validate and preview an operator\'s dated Epic observation (no network verification):\n' +
      '  npm run review:epic -- --input FILE [--data-dir DIR]\n' +
      'Write an immutable audit, then update the local catalog:\n' +
      '  npm run review:epic -- --input FILE --apply [--data-dir DIR] [--sync-local-db FILE]\n' +
      'Retry the same saved review without renewing its observation:\n' +
      '  npm run review:epic -- --audit FILE --apply [--data-dir DIR] [--sync-local-db FILE]\n' +
      'SQLite synchronization requires an existing local database and tracker_state schema. Nothing is pushed or deployed.');
    return;
  }
  if (Number(args.input !== undefined) + Number(args.audit !== undefined) !== 1) throw new Error('Specify exactly one of --input FILE or --audit FILE.');
  if (args['sync-local-db'] !== undefined && !args.apply) throw new Error('--sync-local-db requires --apply.');
  const directory = args['data-dir'] === undefined ? path.join(project, 'data') : localPath(args['data-dir'], '--data-dir');
  const inputPath = localPath(args.input ?? args.audit, args.input !== undefined ? '--input' : '--audit');
  const dbPath = args['sync-local-db'] === undefined ? null : localPath(args['sync-local-db'], '--sync-local-db');
  const loaded = await readBoundedJSON(inputPath);
  const originalAudit = args.audit !== undefined ? auditEnvelope(loaded, new Date()) : null;
  const input = originalAudit?.input ?? loaded;
  const reviewId = originalAudit?.reviewId ?? randomUUID();
  const catalogPath = path.join(directory, 'catalog.json');
  const auditPath = path.join(directory, 'editorial-reviews', reviewId + '.json');
  async function prepare() {
    const now = new Date();
    const baseline = await readJSON(catalogPath);
    const result = applyEpicReview({ catalog: baseline, input, now, reviewId });
    if (originalAudit && !sameAudit(originalAudit, result.auditEntry)) throw new Error('Saved audit does not match its normalized input or promotion identity.');
    return { result, now, baseline, audit: originalAudit ?? result.auditEntry };
  }
  if (!args.apply) {
    const { result } = await prepare();
    console.log(JSON.stringify({ status: 'input validated', mode: 'preview', proposedChange: result.changed,
      action: result.auditEntry.action, event: result.event }, null, 2));
    return;
  }
  await withCatalogLock(directory, async () => {
    const { result, now, baseline, audit } = await prepare();
    const savedAudit = await writeAuditOnce(auditPath, audit, now);
    try {
      if (result.changed) await replaceJSON(catalogPath, result.catalog);
    } catch (error) {
      throw new Error('Audit saved at ' + auditPath + '; catalog was not applied. Retry with --audit FILE --apply. ' + error.message);
    }
    const output = { status: 'applied', catalog: result.changed ? 'updated' : 'already applied',
      audit: auditPath, reviewId, eventId: result.event.id, database: { status: 'not requested' } };
    if (dbPath) {
      try {
        output.database = await syncLocalDatabase(dbPath, savedAudit, baseline);
      } catch (error) {
        output.status = 'partially applied';
        output.database = { status: 'not synced', error: error.message };
        console.log(JSON.stringify(output, null, 2));
        throw new Error('Local catalog is applied; database is not synced. Retry with --audit ' + auditPath +
          ' --apply --data-dir ' + directory + ' --sync-local-db ' + dbPath + '. ' + error.message);
      }
    }
    console.log(JSON.stringify(output, null, 2));
  });
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
