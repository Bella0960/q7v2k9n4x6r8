// Bound the required WebKit provisioning gate on a fresh QA runner. This does
// not skip installation or the subsequent real WebKit regressions.
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const ATTEMPT_TIMEOUT_MS = 180_000;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 3_000;

export function runInstallCommand(command, args, { timeoutMs = ATTEMPT_TIMEOUT_MS, killGraceMs = 1_000, env = process.env, stdio = ['ignore','inherit','inherit'] } = {}) {
  return new Promise(resolveResult => {
    const grouped = process.platform !== 'win32';
    const child = spawn(command,args,{env,stdio,shell:false,detached:grouped});
    let timeout, killTimer, done = false, timedOut = false;
    function finish(result) {
      if (done) return;
      done = true;
      clearTimeout(timeout); clearTimeout(killTimer);
      resolveResult(result);
    }
    const killGroup = signal => {
      try {
        if (grouped && child.pid) process.kill(-child.pid,signal);
        else child.kill(signal);
      } catch (error) {
        if (error?.code !== 'ESRCH') {
          try { child.kill(signal); } catch {}
        }
      }
    };
    child.once('error',()=>finish({ok:false,reason:'spawn-error'}));
    child.once('close',(code,signal)=>{
      if (timedOut) return; // wait until forced group cleanup before retry
      finish({ok:code===0 && !signal,reason:code===0 && !signal?'success':'nonzero-exit'});
    });
    timeout = setTimeout(()=>{
      timedOut = true;
      killGroup('SIGTERM');
      killTimer = setTimeout(()=>{
        killGroup('SIGKILL');
        finish({ok:false,reason:'timeout'});
      },killGraceMs);
    },timeoutMs);
  });
}

export async function installWithRetry(run, {attempts=MAX_ATTEMPTS,retryDelayMs=RETRY_DELAY_MS,report=()=>{}}={}) {
  for(let attempt=1;attempt<=attempts;attempt++){
    const result=await run();
    report({attempt,reason:result.reason});
    if(result.ok)return true;
    if(attempt<attempts)await delay(retryDelayMs);
  }
  return false;
}


const LINUX_TOTAL_BUDGET_MS=365_000; // no longer than two old 180s attempts, cleanup and backoff
const DEPENDENCY_LIMIT_MS=270_000;
const BROWSER_LIMIT_MS=180_000;
const MIN_RETRY_MS=15_000;

// A failed or interrupted dpkg configuration is not a browser download.
// Diagnose read-only; never remove OS locks, repair packages, or ignore errors.
export function packageDbClean(){
  const p=spawnSync('dpkg',['--audit'],{shell:false,timeout:5_000,encoding:'utf8',maxBuffer:16*1024});
  return !p.error&&p.status===0&&!p.signal&&!String(p.stdout||'').trim()&&!String(p.stderr||'').trim();
}

// Both pinned phases mandatory. One shared retry and one overall deadline.
// Download failures retry only the browser; apt is not run again once verified.
export async function provisionLinux(run,{audit=packageDbClean,now=()=>performance.now(),sleep=delay,
  report=()=>{},budgetMs=LINUX_TOTAL_BUDGET_MS,dependencyLimitMs=DEPENDENCY_LIMIT_MS,
  browserLimitMs=BROWSER_LIMIT_MS,backoffMs=RETRY_DELAY_MS,minRetryMs=MIN_RETRY_MS}={}){
  const start=now();let retryLeft=true;
  const remaining=()=>Math.floor(budgetMs-(now()-start));
  for(const [phase,limit] of [['dependencies',dependencyLimitMs],['browser',browserLimitMs]]){
    for(let attempt=1;;attempt++){
      // Reserve kill grace time inside the same finite wall clock.
      const cap=Math.min(limit,remaining()-1_000);
      if(cap<=0){report({phase,attempt,reason:'budget',ms:Math.round(now()-start)});return false;}
      const outcome=await run(phase,cap);
      report({phase,attempt,reason:outcome.reason,ms:Math.round(now()-start)});
      if(now()-start>budgetMs)return false;
      if(outcome.ok)break;
      if(!retryLeft||outcome.reason==='spawn-error'||remaining()<backoffMs+minRetryMs+1_000)return false;
      if(phase==='dependencies'&&!audit()){report({phase,attempt,reason:'package-state',ms:Math.round(now()-start)});return false;}
      retryLeft=false;await sleep(backoffMs);
    }
  }
  return true;
}

async function main(){
  // npm ci is a mandatory earlier gate. Use that exact installed Playwright,
  // not npx's fallback package download or an arbitrary browser binary.
  const cli=resolve(fileURLToPath(new URL('../node_modules/playwright/cli.js',import.meta.url)));
  if(!existsSync(cli))throw new Error('Required pinned Playwright CLI unavailable');
  const env={...process.env,PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT:'30000'};
  delete env.SEALED_QA_GATE_FD;
  let failedAttempts=0;
  const success=process.platform==='linux' ? await provisionLinux(async(phase,timeoutMs)=>{
    if(phase==='dependencies')return runInstallCommand(process.execPath,[cli,'install-deps','webkit'],{env,timeoutMs});
    // Per-attempt temp files only. Never delete system apt locks or shared
    // Playwright installations. Keep normal pinned browser discovery intact.
    const scratch=mkdtempSync(join(tmpdir(),'mao-webkit-download-'));
    try{return await runInstallCommand(process.execPath,[cli,'install','webkit'],{env:{...env,TMPDIR:scratch},timeoutMs});}
    finally{rmSync(scratch,{recursive:true,force:true});}
  },{report:({phase,attempt,reason,ms})=>{
    console.log('QA_WEBKIT_PROVISION:'+phase+':'+attempt+':'+reason+':'+ms);
    if(['timeout','spawn-error','nonzero-exit'].includes(reason))console.log('QA_WEBKIT_INSTALL_ATTEMPT:'+(++failedAttempts)+':'+reason);
    else if(phase==='browser'&&reason==='success')console.log('QA_WEBKIT_INSTALL_ATTEMPT:'+(failedAttempts+1)+':success');
  }}) : await installWithRetry(
    ()=>runInstallCommand(process.execPath,[cli,'install','--with-deps','webkit'],{env}),
    {report:({attempt,reason})=>console.log('QA_WEBKIT_INSTALL_ATTEMPT:'+attempt+':'+reason)}
  );
  if(!success)throw new Error('Required WebKit installation failed after bounded retries');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main().catch(()=>{console.error('Required WebKit provisioning failed; QA will not proceed');process.exitCode=1;});
}
