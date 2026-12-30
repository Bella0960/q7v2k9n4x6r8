// Preserve the original Node test runner's complete discovery with bounded concurrency.
// Only an allowlisted failed *file* can be rerun once, and only when the
// structured complete-file ledger and global summary account for every test.
// A retry is recorded explicitly; no arbitrary failure, skip or cancellation
// is converted to success. This runs within the existing sealed gate.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir,availableParallelism} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const retryable=new Set(['tests/animated-beauty.browser.test.mjs','tests/desktop-dock-global-style.browser.test.mjs','tests/workbench-complete-beauty.browser.test.mjs']);
const fields=['tests','failed','passed','cancelled','skipped','todo','topLevel','suites'];
const goodCounts=c=>fields.every(k=>Number.isSafeInteger(c?.[k])&&c[k]>=0)&&c.tests===c.failed+c.passed+c.cancelled+c.skipped+c.todo;
const filePath=p=>typeof p==='string'&&p.length>0&&!p.startsWith('/')&&!p.includes('\\')&&p.split('/').every(part=>part&&part!=='.'&&part!=='..');
// Node counts a successfully executed legacy assertion script without
// node:test subtests as one passing top-level test. Such a script emits a
// completed file wrapper, but no per-file summary. Never fabricate a
// summary for an unknown failed script or a file with observed subtests.
const standaloneCounts=()=>({tests:1,failed:0,passed:1,cancelled:0,skipped:0,todo:0,topLevel:1,suites:0});
export function validateLedger(ledger,status,expectedFile){
 const reject=(reason)=>{if(process.env.QA_LEDGER_DIAGNOSTICS==='1')console.error('QA_LEDGER_REJECT:'+reason);return null;};
 if(!ledger||ledger.version!==1||ledger.ambiguous!==false||![0,1].includes(status)||!Array.isArray(ledger.summaries)||!Array.isArray(ledger.completedFiles)||!Array.isArray(ledger.caseFiles)||!ledger.completedFiles.length||!goodCounts(ledger.aggregate?.counts)||ledger.aggregate.success!==(status===0))return reject('header');
 const all=new Map(),sum=Object.fromEntries(fields.map(k=>[k,0]));
 const add=row=>{all.set(row.file,row);for(const k of fields)sum[k]+=row.counts[k];};
 const cases=new Set();
 for(const file of ledger.caseFiles){if(!filePath(file)||cases.has(file))return reject('case-file');cases.add(file);}
 for(const row of ledger.summaries){
   if(!filePath(row.file)||all.has(row.file)||!goodCounts(row.counts)||row.counts.tests<1||typeof row.success!=='boolean'||row.success!==(row.counts.failed===0&&row.counts.cancelled===0))return reject('summary');
   add(row);
 }
 const seen=new Set();
 for(const row of ledger.completedFiles){
   if(!filePath(row.file)||seen.has(row.file)||typeof row.passed!=='boolean')return reject('wrapper');
   if(!all.has(row.file)){
     if(!row.passed||cases.has(row.file))return reject('missing-summary');
     add({file:row.file,success:true,counts:standaloneCounts()});
   }
   if(row.passed!==all.get(row.file).success)return reject('wrapper-verdict');
   seen.add(row.file);
 }
 if(seen.size!==all.size||[...cases].some(f=>!seen.has(f)))return reject('inventory');
 if(fields.some(k=>sum[k]!==ledger.aggregate.counts[k]))return reject('aggregate');
 if(sum.cancelled||sum.skipped||sum.todo||((status===0)!==(sum.failed===0)))return reject('unsafe-result');
 if(expectedFile&&(all.size!==1||!all.has(expectedFile)))return reject('retry-inventory');
 return {all,failed:[...all.values()].filter(row=>!row.success),tests:sum.tests};
}
export function permittedRetries(verified){
 if(!verified||verified.failed.length>2||verified.failed.some(r=>!retryable.has(r.file)))return null;
 return verified.failed.map(r=>r.file);
}
export function runVerified(invoke){
 const first=invoke(null),ledger=validateLedger(first.ledger,first.status);
 if(!ledger)return false;
 if(first.status===0)return true;
 const failed=permittedRetries(ledger);if(!failed?.length)return false;
 for(const f of failed){
  console.log('QA_FAILED_FILE_RETRY_START: '+f);
  const attempt=invoke(f),again=validateLedger(attempt.ledger,attempt.status,f);
  // The retry must execute every original test in the failed file.
  if(!again||attempt.status!==0||again.failed.length||again.tests!==ledger.all.get(f).counts.tests){console.error('QA_FAILED_FILE_RETRY_FAILED: '+f);return false;}
  console.log('QA_FAILED_FILE_RETRY_PASSED: '+f);
 }
 console.log('QA full regression verified after isolated failed-file retry; original failures retained in the sealed log.');
 return true;
}
export function workers(cpus=availableParallelism(),memory=process.constrainedMemory()){
 return Math.max(1,Math.min(3,cpus,memory?Math.floor(memory/(2*1024**3)):3));
}
function main(){
 const dir=mkdtempSync(join(tmpdir(),'qa-file-verdicts-'));let n=0;
 try{
  const invoke=file=>{
   const receipt=join(dir,'attempt-'+(++n)+'.json');
   const args=['--test','--test-concurrency='+(file?1:workers()),'--test-reporter=./scripts/qa-timings.mjs',...(file?[file]:[])];
   const env={...process.env,QA_FILE_VERDICTS:receipt};delete env.SEALED_QA_GATE_FD;
   const grouped=process.platform!=='win32';
   const r=spawnSync(process.execPath,args,{env,stdio:'inherit',shell:false,detached:grouped,
     timeout:60*60*1000,killSignal:'SIGKILL'});
   if(grouped && r.pid && (r.error||r.signal||r.status!==0)){
     try{process.kill(-r.pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')throw error;}
   }
   let ledger=null;try{ledger=JSON.parse(readFileSync(receipt,'utf8'));}catch{}
   return {status:r.error||r.signal?null:r.status,ledger};
  };
  process.env.QA_LEDGER_DIAGNOSTICS='1';
  if(!runVerified(invoke))process.exitCode=1;
 }finally{rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main();
