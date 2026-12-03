import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { manualReviewReport } from '../src/manual-reviews.mjs';

const defaultCatalog = fileURLToPath(new URL('../data/catalog.json', import.meta.url));
const help = 'node scripts/audit-reviews.mjs [--catalog FILE]\n' +
  'Read-only report of publisher and editorial evidence requiring manual review.\n' +
  'Defaults to data/catalog.json. No network, catalogue or database writes.\n' +
  'Exit codes: 0 no review currently required, 1 review required, 2 invalid input or read failure.';

try {
  const { values } = parseArgs({ options: { catalog: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  if (values.help) {
    console.log(help);
  } else {
    if (values.catalog === '') throw new TypeError('--catalog must name a file.');
    const file = values.catalog ? path.resolve(values.catalog) : defaultCatalog;
    const catalog = JSON.parse(await readFile(file, 'utf8'));
    const report = manualReviewReport(catalog);
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.summary.needsReview ? 1 : 0;
  }
} catch (error) {
  console.error('Review audit failed: ' + error.message);
  process.exitCode = 2;
}
