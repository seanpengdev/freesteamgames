import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import path from 'node:path';

export async function readJSON(filename, fallback) {
  try {
    return JSON.parse(await readFile(filename, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

export async function replaceJSON(filename, payload) {
  const temp = filename + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, JSON.stringify(payload, null, 2) + '\n', { flag: 'wx' });
    await rename(temp, filename);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function tryClaimLock(lockPath) {
  try {
    await writeFile(lockPath, JSON.stringify({ pid: process.pid, host: hostname() }), { flag: 'wx' });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

async function acquireLock(lockPath) {
  if (await tryClaimLock(lockPath)) return;
  // Serialize recovery so two contenders cannot remove a newly acquired lock.
  const recovery = lockPath + '.recovery';
  try {
    await mkdir(recovery);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Another refresh is acquiring the local lock. Retry later.');
    throw error;
  }
  try {
    if (await tryClaimLock(lockPath)) return;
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
    if (!await tryClaimLock(lockPath)) throw new Error('Another refresh is running.');
  } finally {
    await rmdir(recovery);
  }
}

// The refresh command and editorial imports must serialize their file writes.
// SQLite has its own transaction; it never reads a replacement file snapshot.
export async function withCatalogLock(directory, work) {
  const lockPath = path.join(directory, '.refresh.lock');
  await acquireLock(lockPath);
  try {
    return await work();
  } finally {
    await unlink(lockPath);
  }
}
