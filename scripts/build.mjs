import { build } from 'esbuild';
import { mkdir, cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

process.chdir(new URL('../', import.meta.url).pathname);
const types = { '.woff2': 'font/woff2', '.txt': 'text/plain', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const assets = {};
async function walk(folder, prefix = '') {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const key = prefix + '/' + entry.name;
    const filename = path.join(folder, entry.name);
    if (entry.isDirectory()) await walk(filename, key);
    else assets[key] = { type: types[path.extname(key)] || 'application/octet-stream', bytes: (await readFile(filename)).toString('base64') };
  }
}
await walk('public');
await rm('dist', { recursive: true, force: true });
await mkdir('dist/.openai', { recursive: true });
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await build({
  entryPoints: ['src/worker.mjs'], outfile: 'dist/server/index.js', bundle: true, format: 'esm',
  platform: 'browser', target: 'es2022', legalComments: 'none', loader: { '.sql': 'text' }, plugins: [{
    name: 'local-assets', setup(builder) {
      builder.onResolve({ filter: /^dropweek:assets$/ }, () => ({ path: 'assets', namespace: 'dropweek' }));
      builder.onLoad({ filter: /.*/, namespace: 'dropweek' }, () => ({ contents: JSON.stringify(assets), loader: 'json' }));
    }
  }]
});
await writeFile('dist/server/package.json', '{"type":"module"}\n');
console.log('Built Games ToKeep with ' + Object.keys(assets).length + ' local assets.');
