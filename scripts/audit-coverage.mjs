import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { auditEpicCoverage } from '../src/discovery.mjs';

const project = fileURLToPath(new URL('../', import.meta.url));
const help = 'node scripts/audit-coverage.mjs [--catalog FILE | --no-catalog] [--limit 1-50] [--output NEW.json]\n' +
  'Read-only Epic coverage audit. Default: compare data/catalog.json and print JSON; no files are written.\n' +
  '--output creates a new report (for example .sites-runtime/coverage/audit.json); existing files are never overwritten.\n' +
  'Exit codes: 0 complete audit, 1 partial audit or operational failure, 2 invalid arguments.';

let options;
try {
  options = parseArgs({ options: {
    catalog: { type: 'string' }, 'no-catalog': { type: 'boolean' }, limit: { type: 'string' },
    output: { type: 'string' }, help: { type: 'boolean', short: 'h' }
  } }).values;
  if (options.help) {
    console.log(help);
    process.exit(0);
  }
  if (options.catalog && options['no-catalog']) throw new Error('Choose --catalog or --no-catalog, not both');
  const limit = options.limit === undefined ? 20 : Number(options.limit);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new Error('--limit must be an integer from 1 to 50');
  options.limit = limit;
  options.catalog = options['no-catalog'] ? null : path.resolve(options.catalog || path.join(project, 'data/catalog.json'));
  if (options.output) {
    options.output = path.resolve(options.output);
    const protectedDirectories = ['data', 'public'].map(directory => path.join(project, directory) + path.sep);
    if (path.extname(options.output).toLowerCase() !== '.json' || options.output === options.catalog ||
        protectedDirectories.some(directory => options.output.startsWith(directory))) {
      throw new Error('--output must be a new JSON report outside data/public and different from the input catalogue');
    }
  }
} catch (error) {
  console.error(error.message + '\n' + help);
  process.exit(2);
}

try {
  const catalog = options.catalog ? JSON.parse(await readFile(options.catalog, 'utf8')) : null;
  const report = await auditEpicCoverage({ catalog, limit: options.limit });
  const json = JSON.stringify(report, null, 2) + '\n';
  process.stdout.write(json);
  if (options.output) {
    await mkdir(path.dirname(options.output), { recursive: true });
    await writeFile(options.output, json, { flag: 'wx', mode: 0o600 });
  }
  if (!report.ok) process.exitCode = 1;
} catch (error) {
  console.error('Coverage audit failed: ' + error.message);
  process.exitCode = 1;
}
