// Supplement the normal release gate without silently expanding every release.
import {readdirSync,readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateLedger} from './qa-full-regression.mjs';

export function inventory(root='tests') {
  const entries=[];
  function visit(dir) {
    for(const file of readdirSync(dir,{withFileTypes:true})) {
      const path=dir+'/'+file.name;
      if(file.isDirectory()) { visit(path); continue; }
      if(!file.isFile() || !/browser.*\.[cm]?js$/.test(file.name))continue;
      const lane=path==='tests/life-browser-scope.mjs'?'fixture':
        /\.test\.[cm]?js$/.test(path)?'node-default':'supplemental';
      const risk=/account|auth|login|mask|backup|storage|wallet|pay|order|money|privacy|security|isolat|recover|delet|refund|quota/.test(path)
        ?'data':/chat|memory|group|push|worker|pwa|sync|api/.test(path)?'core':'feature';
      entries.push({path,lane,risk});
    }
  }
  visit(root);
  return entries.sort((a,b)=>a.path.localeCompare(b.path,'en'));
}

export function select(entries, selector) {
  const files=entries.filter(e=>e.lane!=='fixture' &&
    (selector==='all'||selector===e.risk||selector===e.lane||selector===e.path));
  if(!files.length)throw Error('Empty or unknown browser selection: '+selector);
  return files;
}

function execute(file,dir,index) {
  const receipt=join(dir,index+'.json');
  const env={...process.env,QA_FILE_VERDICTS:receipt};
  delete env.SEALED_QA_GATE_FD;
  const run=spawnSync(process.execPath,['--test','--test-concurrency=1',
    '--test-reporter=./scripts/qa-timings.mjs',file],{env,stdio:'inherit',timeout:600000});
  if(run.error||run.signal)return 'incomplete';
  let ledger;
  try {ledger=JSON.parse(readFileSync(receipt,'utf8'));} catch {return 'incomplete';}
  if(run.status!==0)return 'failed';
  return validateLedger(ledger,run.status,file)?'passed':'incomplete';
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const entries=inventory();
  if(!process.argv[2])console.log(JSON.stringify(entries,null,2));
  else {
    if(process.argv[2]!=='--run'||process.argv.length!==4)throw Error('Specify one risk, lane, file or all');
    const files=select(entries,process.argv[3]);
    const dir=mkdtempSync(join(tmpdir(),'mao-browser-'));
    try {
      const results=files.map(({path},i)=>({path,status:execute(path,dir,i)}));
      console.log(JSON.stringify(results));
      if(results.some(r=>r.status!=='passed'))process.exitCode=1;
    } finally {rmSync(dir,{force:true,recursive:true});}
  }
}
