import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { approveSteamOffer } from '../src/refresh-core.mjs';
import { refreshAllStores } from '../src/catalog.mjs';
import { STORE_NAMES } from '../src/games.mjs';
import { readJSON, replaceJSON, withCatalogLock } from './local-catalog.mjs';

const args = parseArgs({
  options: {
    'data-dir': { type: 'string' }, approve: { type: 'string' }, category: { type: 'string' },
    recommendation: { type: 'string' }, discover: { type: 'string', multiple: true }, store: { type: 'string' }, help: { type: 'boolean', short: 'h' }
  }
}).values;

if (args.help) {
  console.log('node scripts/refresh.mjs [--data-dir DIR] [--store steam|epic|gog] [--discover STEAM_APP_ID ...]\n' +
    'node scripts/refresh.mjs --approve STEAM_APP_ID --category keep|trial [--recommendation TEXT] [--data-dir DIR]\n' +
    'A single-store check preserves other sources and skips player-review updates. --discover requires Steam or all stores.\n' +
    'App IDs must use decimal digits without spaces or leading zeros (1 to 4294967295).\n' +
    'Repeat --discover for more IDs; do not combine it with --approve.');
  process.exit(0);
}

const project = fileURLToPath(new URL('../', import.meta.url));
function validAppID(value) {
  return typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 4294967295;
}

async function run() {
  if (args['data-dir'] !== undefined && !args['data-dir'].trim()) throw new Error('--data-dir must not be empty.');
  const approving = args.approve !== undefined;
  if (args.store !== undefined && !Object.hasOwn(STORE_NAMES, args.store)) throw new Error('--store must be steam, epic or gog.');
  if (args.store !== undefined && approving) throw new Error('--store cannot be combined with --approve.');
  if (args.store && args.store !== 'steam' && args.discover?.length) throw new Error('--discover requires --store steam or an all-store check.');
  if (approving && !validAppID(args.approve)) throw new Error('--approve requires a decimal Steam app ID from 1 to 4294967295, without spaces or leading zeros.');
  if (args.discover?.some(value => !validAppID(value))) throw new Error('Each --discover value must be a decimal Steam app ID from 1 to 4294967295, without spaces or leading zeros.');
  if (approving && args.discover?.length) throw new Error('--approve cannot be combined with --discover.');
  if (approving && !['keep', 'trial'].includes(args.category)) throw new Error('--approve requires --category keep or trial.');
  if (!approving && args.category !== undefined) throw new Error('--category is used with --approve.');
  if (!approving && args.recommendation !== undefined) throw new Error('--recommendation is used with --approve.');
  const directory = path.resolve(args['data-dir'] ?? path.join(project, 'data'));
  return withCatalogLock(directory, async () => {
    const catalog = await readJSON(path.join(directory, 'catalog.json'));
    const steam = !args.store || args.store === 'steam';
    const candidates = steam ? await readJSON(path.join(directory, 'candidates.json'), []) : [];
    if (approving) {
      const update = await approveSteamOffer({ catalog, appid: args.approve, category: args.category,
        recommendation: args.recommendation });
      await replaceJSON(path.join(directory, 'catalog.json'), update.catalog);
      await replaceJSON(path.join(directory, 'candidates.json'), candidates.filter(candidate => candidate.appid !== update.event.appid));
      console.log('Verified and approved:', update.event.title, update.event.category, update.event.end);
      return;
    }
    const result = await refreshAllStores({ catalog, candidates, discoverAppIds: args.discover, store: args.store });
    if (steam) await replaceJSON(path.join(directory, 'candidates.json'), result.candidates);
    await replaceJSON(path.join(directory, 'catalog.json'), result.catalog);
    if (!result.ok) throw new Error((args.store ? STORE_NAMES[args.store] + ' refresh failed. ' : 'Partial store refresh. ') + result.errors.join(' | '));
    console.log(args.store ? `${STORE_NAMES[args.store]} checked ${result.catalog.stores[args.store].checkedAt}.` :
      `Checked ${result.catalog.checkedAt}. ${result.candidates.length} candidate(s) awaiting review.`);
  });
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
