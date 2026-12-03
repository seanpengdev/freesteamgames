import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { approveSteamOffer } from '../src/refresh-core.mjs';
import { refreshAllStores } from '../src/catalog.mjs';

const args = parseArgs({
  options: {
    'data-dir': { type: 'string' }, approve: { type: 'string' }, category: { type: 'string' },
    recommendation: { type: 'string' }, discover: { type: 'string', multiple: true }, help: { type: 'boolean', short: 'h' }
  }
}).values;

if (args.help) {
  console.log('node scripts/refresh.mjs [--data-dir DIR] [--discover STEAM_APP_ID ...]\n' +
    'node scripts/refresh.mjs --approve STEAM_APP_ID --category keep|trial [--recommendation TEXT] [--data-dir DIR]');
  process.exit(0);
}

const project = fileURLToPath(new URL('../', import.meta.url));
const directory = path.resolve(args['data-dir'] || path.join(project, 'data'));
const lockPath = path.join(directory, '.refresh.lock');

async function readJSON(file, fallback) {
  try {
    return JSON.parse(await readFile(path.join(directory, file), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

async function replaceJSON(file, payload) {
  const text = JSON.stringify(payload, null, 2) + '\n';
  const filename = path.join(directory, file);
  const temp = filename + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, text, { flag: 'wx' });
    await rename(temp, filename);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function tryClaimLock() {
  try {
    await writeFile(lockPath, JSON.stringify({ pid: process.pid, host: hostname() }), { flag: 'wx' });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

async function acquireLock() {
  if (await tryClaimLock()) return;
  // Serialize recovery so two contenders cannot remove a newly acquired lock.
  const recovery = lockPath + '.recovery';
  try {
    await mkdir(recovery);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Another refresh is acquiring the local lock. Retry later.');
    throw error;
  }
  try {
    if (await tryClaimLock()) return;
    let owner;
    try {
      owner = JSON.parse(await readFile(lockPath, 'utf8'));
    } catch {
      throw new Error('Another refresh is acquiring the local lock. Retry later.');
    }
    if (owner.host !== hostname() || !Number.isInteger(owner.pid) || owner.pid < 1) {
      throw new Error('Another host owns the refresh lock.');
    }
    try {
      process.kill(owner.pid, 0);
      throw new Error('Another refresh is running.');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
    await unlink(lockPath);
    if (!await tryClaimLock()) throw new Error('Another refresh is running.');
  } finally {
    await rmdir(recovery);
  }
}

async function run() {
  await acquireLock();
  try {
    const catalog = await readJSON('catalog.json');
    const candidates = await readJSON('candidates.json', []);
    if (args.approve) {
      const update = await approveSteamOffer({ catalog, appid: args.approve, category: args.category,
        recommendation: args.recommendation });
      await replaceJSON('catalog.json', update.catalog);
      await replaceJSON('candidates.json', candidates.filter(candidate => candidate.appid !== update.event.appid));
      console.log('Verified and approved:', update.event.title, update.event.category, update.event.end);
      return;
    }
    if (args.category) throw new Error('--category is used with --approve.');
    if (args.recommendation !== undefined) throw new Error('--recommendation is used with --approve.');
    const result = await refreshAllStores({ catalog, candidates, discoverAppIds: args.discover });
    await replaceJSON('candidates.json', result.candidates);
    await replaceJSON('catalog.json', result.catalog);
    if (!result.ok) throw new Error('Partial store refresh. ' + result.errors.join(' | '));
    console.log(`Checked ${result.catalog.checkedAt}. ${result.candidates.length} candidate(s) awaiting review.`);
  } finally {
    await unlink(lockPath);
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
