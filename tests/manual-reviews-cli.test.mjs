import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/audit-reviews.mjs', import.meta.url));
function run(args, cwd) { return spawnSync(process.execPath, [script,...args], { cwd, encoding:'utf8', timeout:10000 }); }
function fixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(),'dropweek-review-report-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function publisher(age) {
  const now = Date.now();
  return {id:'publisher-trial',appid:123,store:'steam',title:'Publisher trial',category:'trial',verificationMethod:'publisher',
    storeUrl:'https://store.steampowered.com/app/123/',sourceUrl:'https://publisher.example/trial/',
    start:new Date(now-3*86400000).toISOString(),end:new Date(now+86400000).toISOString(),verifiedAt:new Date(now-age).toISOString()};
}

test('review audit prints actionable JSON and distinct fresh/overdue exit codes without changing the input directory', t => {
  const dir = fixture(t);
  const file = path.join(dir,'catalogue snapshot.json');
  for (const [age,code,status] of [[60000,0,'fresh'],[25*3600000,1,'needs-review']]) {
    const text = JSON.stringify({events:[publisher(age)]});
    writeFileSync(file,text);
    const before = readdirSync(dir);
    const result = run(['--catalog','catalogue snapshot.json'],dir);
    assert.equal(result.error,undefined);
    assert.equal(result.status,code,result.stderr);
    assert.equal(result.stderr,'');
    const report = JSON.parse(result.stdout);
    assert.equal(report.summary.total,1);
    assert.equal(report.summary.needsReview,code);
    assert.equal(report.items[0].status,status);
    assert.equal(report.items[0].gamePath,'/game/publisher-trial/');
    assert.equal(readFileSync(file,'utf8'),text);
    assert.deepEqual(readdirSync(dir),before);
  }
});

test('review audit distinguishes invalid inputs from a clean report and provides help without reading a catalogue', t => {
  const dir = fixture(t);
  const file = path.join(dir,'catalog.json');
  const help = run(['--help','--catalog','missing.json'],dir);
  assert.equal(help.status,0);
  assert.match(help.stdout,/Exit codes: 0.*1 review required, 2/);
  for (const content of ['{broken',JSON.stringify({events:'not an array'})]) {
    writeFileSync(file,content);
    const result = run(['--catalog',file],dir);
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
    assert.match(result.stderr,/Review audit failed:/);
    assert.equal(readFileSync(file,'utf8'),content);
  }
  for (const args of [['--catalog','missing.json'],['--catalog',''],['--unknown']]) {
    const result = run(args,dir);
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
  }
});
