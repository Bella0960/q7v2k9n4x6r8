import test from 'node:test';import assert from 'node:assert/strict';import {validateLedger,runVerified} from '../scripts/qa-full-regression.mjs';
const known='tests/animated-beauty.browser.test.mjs',other='tests/ordinary.test.mjs';
const counts=(passed,failed=0)=>({tests:passed+failed,failed,passed,cancelled:0,skipped:0,todo:0,topLevel:passed+failed,suites:0});
const row=(file,pass,fail=0)=>({file,success:fail===0,counts:counts(pass,fail)});
function ledger(rows){let aggregate={success:rows.every(r=>r.success),counts:counts(0)};for(const r of rows)for(const k of Object.keys(aggregate.counts))aggregate.counts[k]+=r.counts[k];return {version:1,ambiguous:false,aggregate,summaries:rows,caseFiles:rows.map(r=>r.file),completedFiles:rows.map(r=>({file:r.file,passed:r.success}))};}
test('only a verified failed browser file is rerun once; all originally passing files are retained',()=>{
 const initial={status:1,ledger:ledger([row(known,1,1),row(other,3)])},retry={status:0,ledger:ledger([row(known,2)])};const calls=[];
 assert.equal(runVerified(file=>{calls.push(file);return file?retry:initial;}),true);assert.deepEqual(calls,[null,known]);
 assert.equal(runVerified(file=>file?{status:1,ledger:ledger([row(known,1,1)])}:initial),false);
 assert.equal(runVerified(file=>file?{status:0,ledger:ledger([row(known,1)])}:initial),false);
});
test('unknown file, missing summary, mismatch, skip, cancellation and extra file fail closed',()=>{
 const unknown={status:1,ledger:ledger([row(other,1,1)])};assert.equal(runVerified(()=>unknown),false);
 const good=ledger([row(known,2)]);assert.ok(validateLedger(good,0,known));
 for(const mutate of [x=>x.completedFiles.pop(),x=>x.ambiguous=true,x=>x.aggregate.counts.tests++,x=>x.summaries[0].counts.skipped++,x=>x.summaries[0].counts.cancelled++,x=>x.summaries.push(row(other,1)),x=>x.completedFiles[0].passed=false]){
  const copy=structuredClone(good);mutate(copy);assert.equal(validateLedger(copy,0,known),null);
 }
 assert.equal(validateLedger(good,1),null);assert.equal(validateLedger(good,0,other),null);
});

test('font library file is the only newly retryable file; persistent failure and three failures still block',()=>{
 const font='tests/chat-global-font-library.browser.test.mjs';
 const initial={status:1,ledger:ledger([row(font,1,1),row(other,3)])};
 assert.equal(runVerified(f=>f?{status:0,ledger:ledger([row(font,2)])}:initial),true);
 assert.equal(runVerified(f=>f?{status:1,ledger:ledger([row(font,1,1)])}:initial),false);
 const three={status:1,ledger:ledger([row(font,1,1),row(known,1,1),row('tests/desktop-dock-global-style.browser.test.mjs',1,1)])};
 assert.equal(runVerified(()=>three),false);
});
test('reviewed image-generation and file-writer files retry once in full; persistent failure still blocks',()=>{
 for(const file of ['tests/r21-provider-image-generation.browser.test.mjs','tests/chat-file-writer.browser.test.mjs']){
  const initial={status:1,ledger:ledger([row(file,1,1),row(other,3)])};
  assert.equal(runVerified(f=>f?{status:0,ledger:ledger([row(file,2)])}:initial),true);
  assert.equal(runVerified(f=>f?{status:1,ledger:ledger([row(file,1,1)])}:initial),false);
  assert.equal(runVerified(f=>f?{status:0,ledger:ledger([row(file,1)])}:initial),false);
 }
});
test('legacy script passes only with real completed wrapper and matching aggregate, never missing observed case',()=>{
 const legacy='tests/legacy.test.mjs',base=ledger([row(known,1,1),row(other,3)]);
 base.completedFiles.push({file:legacy,passed:true});for(const k of ['tests','passed','topLevel'])base.aggregate.counts[k]++;
 const proof=validateLedger(base,1);assert.ok(proof);assert.equal(proof.tests,6);assert.equal(proof.all.get(legacy).counts.tests,1);
 const retry=ledger([row(known,2)]);assert.equal(runVerified(f=>f?{status:0,ledger:retry}:{status:1,ledger:base}),true);
 for(const mutate of [l=>l.caseFiles.push(legacy),l=>l.completedFiles.at(-1).passed=false,l=>l.completedFiles.pop(),l=>l.aggregate.counts.tests++,l=>l.caseFiles.push('tests/no-wrapper.test.mjs'),l=>l.completedFiles.push({file:legacy,passed:true})]){
  const copy=structuredClone(base);mutate(copy);assert.equal(validateLedger(copy,1),null);
 }
 const only={version:1,ambiguous:false,aggregate:{success:true,counts:counts(1)},summaries:[],caseFiles:[],completedFiles:[{file:legacy,passed:true}]};
 assert.ok(validateLedger(only,0,legacy));assert.equal(validateLedger(only,0,known),null);
});
