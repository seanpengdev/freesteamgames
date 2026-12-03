// Build the Worker first with npm run build. This preview uses the same bundled entry point.
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const { default: worker } = await import('../dist/server/index.js').catch(error => {
  if (error.code === 'ERR_MODULE_NOT_FOUND') {
    throw new Error('Build the preview with npm run build, then run npm run dev.', { cause: error });
  }
  throw error;
});
const port = Number(process.env.PORT || 4173);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be between 0 and 65535.');
const runtime = new URL('../.sites-runtime/', import.meta.url);
await mkdir(runtime, { recursive: true });
const sqlite = new DatabaseSync(fileURLToPath(new URL('dev.sqlite', runtime)));
sqlite.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
const migrations = await Promise.all(['0000_tracker.sql','0001_activity_breakdowns.sql'].map(name =>
  readFile(new URL('../drizzle/' + name, import.meta.url), 'utf8')));
sqlite.exec('BEGIN IMMEDIATE');
try {
  // Both migrations are idempotent and preserve the existing local catalogue and counts.
  for (const migration of migrations) sqlite.exec(migration);
  sqlite.exec('COMMIT');
} catch (error) {
  sqlite.exec('ROLLBACK');
  throw error;
}

const db = {
  prepare(query) {
    const statement = sqlite.prepare(query);
    function bind(...params) {
      return {
        bind,
        async first(column) {
          const row = statement.get(...params);
          return column === undefined ? row ?? null : row?.[column] ?? null;
        },
        async all() { return { success: true, results: statement.all(...params) }; },
        async run() {
          const result = statement.run(...params);
          return { success: true, results: [], meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
        }
      };
    }
    return bind();
  }
};
const env = { DB: db, DROPWEEK_WRITE_KEY: process.env.DROPWEEK_WRITE_KEY || undefined };
const context = { waitUntil(task) { Promise.resolve(task).catch(error => console.error('Background request failed:', error.message)); } };
const server = createServer(async (incoming, outgoing) => {
  try {
    const origin = 'http://127.0.0.1:' + server.address().port;
    const init = { method: incoming.method, headers: incoming.headers };
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
      init.body = Readable.toWeb(incoming);
      init.duplex = 'half';
    }
    const response = await worker.fetch(new Request(new URL(incoming.url, origin), init), env, context);
    for (const [header, value] of response.headers) {
      if (header !== 'set-cookie') outgoing.setHeader(header, value);
    }
    const cookies = response.headers.getSetCookie();
    if (cookies.length) outgoing.setHeader('set-cookie', cookies);
    outgoing.statusCode = response.status;
    if (response.body && incoming.method !== 'HEAD') {
      await pipeline(Readable.fromWeb(response.body), outgoing);
    } else {
      outgoing.end();
    }
  } catch (error) {
    console.error('Local request failed:', error.message);
    if (outgoing.headersSent) {
      outgoing.destroy();
    } else {
      outgoing.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      outgoing.end('Local preview request failed.');
    }
  }
});
server.listen(port, '127.0.0.1', () => console.log('Local: http://127.0.0.1:' + server.address().port));
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close(() => sqlite.close()));
