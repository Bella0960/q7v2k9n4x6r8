import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {dedupSplit,validateDedupCoverage,BASELINE_TESTS} from '../scripts/qa-gate49-dedup.mjs';
import {fileId,trustedHistory} from '../scripts/qa-gate49-proof.mjs';

const inv=['tests/a.test.mjs','tests/b.test.mjs','tests/c.test.mjs'];
const floors=Object.fromEntries(inv.map(f=>[fileId(f),2]));
const rows=(...pairs)=>pairs.map(([file,tests])=>({file,tests}));

test('split removes only earlier-gate duplicates and keeps inventory whole',()=>{
 const {earlier,gate49}=dedupSplit(inv,['tests/b.test.mjs','tests/not-in-inventory.test.mjs','tests/b.test.mjs']);
 assert.deepEqual(earlier,['tests/b.test.mjs']);
 assert.deepEqual(gate49,['tests/a.test.mjs','tests/c.test.mjs']);
 assert.throws(()=>dedupSplit(['tests/a.test.mjs','tests/a.test.mjs'],[]));
});

test('exact-once coverage at floors passes and totals reconcile',()=>{
 const out=validateDedupCoverage({inventory:inv,minimumCounts:floors,baselineTests:6,
  earlierRows:rows(['tests/b.test.mjs',2]),gate49Rows:rows(['tests/a.test.mjs',3],['tests/c.test.mjs',2])});
 assert.deepEqual(out,{files:3,earlierFiles:1,gate49Files:2,totalTests:7});
});

test('missing shard, duplicated file, shrunk count and short aggregate all fail closed',()=>{
 const base={inventory:inv,minimumCounts:floors,baselineTests:6,
  earlierRows:rows(['tests/b.test.mjs',2]),gate49Rows:rows(['tests/a.test.mjs',2],['tests/c.test.mjs',2])};
 assert.throws(()=>validateDedupCoverage({...base,gate49Rows:rows(['tests/a.test.mjs',2])}),/exactly/);
 assert.throws(()=>validateDedupCoverage({...base,gate49Rows:rows(['tests/a.test.mjs',2],['tests/b.test.mjs',2],['tests/c.test.mjs',2])}),/twice/);
 assert.throws(()=>validateDedupCoverage({...base,earlierRows:rows(['tests/b.test.mjs',1])}),/floor/);
 assert.throws(()=>validateDedupCoverage({...base,baselineTests:BASELINE_TESTS}),/below baseline/);
 assert.throws(()=>validateDedupCoverage({...base,earlierRows:null}),/missing/);
 assert.throws(()=>validateDedupCoverage({...base,gate49Rows:rows(['tests/a.test.mjs',0],['tests/c.test.mjs',2])}),/malformed/);
});

test('real baseline: 63 earlier-gate duplicates split out, 3952 floor intact',()=>{
 // Expand early gates recursively (nested npm run + direct node --test)
 // exactly as the release runner lists them, then split the real
 // 574-file inventory (572 top-level + stage12 + one .cjs).
 const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).scripts;
 const expand=(name,seen=new Set())=>{
   if(seen.has(name))return[];seen.add(name);
   const script=pkg[name]||'';
   const files=script.match(/tests\/[\w./-]+\.test\.[cm]js/g)||[];
   for(const nested of script.matchAll(/npm run ([\w:.-]+)/g))files.push(...expand(nested[1],seen));
   return files;
 };
 const runner=readFileSync(new URL('../scripts/qa-direct-release.mjs',import.meta.url),'utf8');
 const list=runner.slice(runner.indexOf('const TESTS = ['),runner.indexOf('// Child processes never inherit'));
 const entries=[...list.matchAll(/\[('npm'|'node'), \[([^\]]*)\]\]/g)].map(m=>[m[1].slice(1,-1),[...m[2].matchAll(/'([^']*)'/g)].map(x=>x[1])]);
 assert.equal(entries.length,51);
 const earlier=[];
 for(const [command,args] of entries.slice(0,48)){
   if(command==='npm'&&args[0]==='run')earlier.push(...expand(args[1]));
   else earlier.push(...args.filter(a=>/\.test\.[cm]js$/.test(a)));
 }
 const inventory=readdirSync(new URL('../tests/',import.meta.url),{recursive:true})
   .map(f=>String(f).split('\\').join('/')).filter(f=>/\.test\.[cm]js$/.test(f)).map(f=>'tests/'+f).sort();
 assert.ok(inventory.length>=574);
 const {earlier:deduped,gate49}=dedupSplit(inventory,earlier);
 assert.equal(deduped.length,63);
 assert.equal(gate49.length,inventory.length-63);
 const floorsTotal=trustedHistory.parts.flatMap(p=>p.files).reduce((n,r)=>n+r.tests,0);
 assert.equal(floorsTotal,BASELINE_TESTS);
});
