// Diagnostic runner only. Never use a partial manifest as release evidence.
import {spawn} from 'node:child_process';
import {statSync,readFileSync,realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

export function balance(rows,workers) {
  if (![2,3,4].includes(workers) || !Array.isArray(rows) || rows.length<workers)
    throw Error('Expected a diagnostic manifest and 2–4 workers');
  const seen=new Set();
  for(const {file,ms} of rows) {
    if(typeof file!=='string'||!/^tests\/[\w.-]+\.test\.mjs$/.test(file) ||
       seen.has(file)||!Number.isFinite(ms)||ms<=0) throw Error('Invalid timing or repeated file');
    seen.add(file);
  }
  const bins=Array.from({length:workers},()=>({ms:0,files:[]}));
  for(const {file,ms} of [...rows].sort((a,b)=>b.ms-a.ms||a.file.localeCompare(b.file))) {
    const bin=bins.reduce((a,b)=>a.ms<=b.ms?a:b);
    bin.ms+=ms;
    bin.files.push(file);
  }
  return bins;
}

// An OS refusal before a process exists cannot have run test code. Never
// retry a nonzero exit, failed assertion, browser crash or signal.
export async function measure(file,start=spawn) {
  const begin=performance.now();
  for(let attempt=1;attempt<=2;attempt++) {
    const outcome=await new Promise(resolveResult=>{
      const child=start(process.execPath,['--test','--test-concurrency=1',file],
        {stdio:'ignore',shell:false,timeout:300000});
      let started=false;
      child.once('spawn',()=>{started=true});
      child.once('error',error=>resolveResult({retry:!started&&error.code==='EAGAIN',ok:false}));
      child.once('close',(code,signal)=>resolveResult({ok:started&&code===0&&!signal}));
    });
    if(!outcome.retry||attempt===2)
      return {file,ms:Math.round(performance.now()-begin),ok:outcome.ok,attempt};
    await delay(250);
  }
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const rows=JSON.parse(readFileSync(process.argv[2],'utf8'));
  const bins=balance(rows,Number(process.argv[3]));
  for(const {file} of rows) if(!statSync(file).isFile()||realpathSync(file)!==resolve(file))
    throw Error('Unresolved test or symlink');
  const start=performance.now();
  const results=[];
  await Promise.all(bins.map(async({files},shard)=>{
    for(const file of files) {
      const result={shard,...await measure(file)};
      results.push(result);
      console.log(JSON.stringify(result));
    }
  }));
  if(results.length!==rows.length || results.some(r=>!r.ok)) process.exitCode=1;
  console.log(JSON.stringify({diagnostic:true,workers:bins.length,wallMs:Math.round(performance.now()-start),
    fileMs:results.reduce((sum,r)=>sum+r.ms,0),files:results.length,failed:results.filter(r=>!r.ok).length}));
}
