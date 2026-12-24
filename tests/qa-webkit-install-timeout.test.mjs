import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {runInstallCommand,installWithRetry} from '../scripts/qa-install-webkit.mjs';

const runner=readFileSync(new URL('../scripts/qa-direct-release.mjs',import.meta.url),'utf8');
const helper=readFileSync(new URL('../scripts/qa-install-webkit.mjs',import.meta.url),'utf8');
test('only provisioning gate is changed; mandatory actual WebKit tests and full 51 remain',()=>{
 const block=runner.slice(runner.indexOf('const TESTS = ['),runner.indexOf('// Optional numeric progress'));
 const gates=block.split('\n').filter(line=>/^  \[/.test(line));
 assert.equal(gates.length,51);
 assert.match(gates[37],/qa-install-webkit\.mjs/);
 assert.match(gates[38],/admin-cloud-ios-webkit\.mjs/);
 assert.match(gates[39],/ADMIN_BROWSER='webkit'/);
 assert.match(gates[48],/--test-concurrency=1/);
 assert.match(helper,/\[cli,'install','--with-deps','webkit'\]/);
 assert.match(helper,/if\(!success\)throw new Error/);
});
test('successful command passes; failure is never treated as success',async()=>{
 const opt={timeoutMs:2000,killGraceMs:50,stdio:'ignore'};
 assert.deepEqual(await runInstallCommand(process.execPath,['-e','process.exit(0)'],opt),{ok:true,reason:'success'});
 assert.deepEqual(await runInstallCommand(process.execPath,['-e','process.exit(7)'],opt),{ok:false,reason:'nonzero-exit'});
});
test('retry only after real failure and stop after exactly two attempts',async()=>{
 let calls=0;const report=[];
 assert.equal(await installWithRetry(async()=>++calls===1?{ok:false,reason:'timeout'}:{ok:true,reason:'success'},{retryDelayMs:0,report:r=>report.push(r)}),true);
 assert.equal(calls,2);assert.deepEqual(report.map(r=>r.reason),['timeout','success']);
 calls=0;assert.equal(await installWithRetry(async()=>{calls++;return{ok:false,reason:'nonzero-exit'}},{retryDelayMs:0}),false);assert.equal(calls,2);
});
test('stalled Linux process tree is terminated before a retry; no delayed child write', {skip:process.platform==='win32'},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'qa-webkit-stall-'));const marker=join(dir,'escaped');
 try{
  const grandchild=`setTimeout(()=>require('node:fs').writeFileSync(${JSON.stringify(marker)},'unexpected'),500)`;
  const child=`require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(grandchild)}],{stdio:'ignore'});setInterval(()=>{},1000)`;
  const start=performance.now();
  assert.deepEqual(await runInstallCommand(process.execPath,['-e',child],{timeoutMs:150,killGraceMs:50,stdio:'ignore'}),{ok:false,reason:'timeout'});
  assert.ok(performance.now()-start<1500);
  await delay(600);assert.equal(existsSync(marker),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
