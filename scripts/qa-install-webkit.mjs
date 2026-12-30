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

export function classify(error){
  const message=String(error);
  if(/EACCES|EPERM|permission denied/i.test(message))return 'permission';
  if(/missing dependencies|missing libraries|shared libraries|cannot open shared object/i.test(message))return 'dependencies';
  if(/executable doesn't exist|ENOENT/i.test(message))return 'path';
  if(/timeout/i.test(message))return 'timeout';
  return 'launch';
}

export async function probe(engine){
  let browser;
  try{
    browser=await engine.launch({timeout:15000});
    const page=await browser.newPage();
    await page.setContent('<title>ready</title>',{timeout:5000});
    if(await page.title()!=='ready')return 'launch';
    return 'ready';
  }catch(error){return classify(error);}
  finally{await browser?.close();}
}

async function main(){
  const name=process.argv[2]==='chromium'?'chromium':'webkit';
  const engine=(await import('playwright'))[name];
  const log=reason=>console.log('QA_ENGINE:'+name+':'+reason);
  const deadline=performance.now()+LINUX_TOTAL_BUDGET_MS;
  let state=await probe(engine);
  if(state==='ready'){log('cache-ok');return;}
  log(state);
  if(!['dependencies','path'].includes(state))throw Error(state);

  // npm ci is a mandatory earlier gate. Use that exact installed Playwright,
  // not npx's fallback package download or an arbitrary browser binary.
  const cli=resolve(fileURLToPath(new URL('../node_modules/playwright/cli.js',import.meta.url)));
  if(!existsSync(cli)){log('path');throw new Error('Required pinned Playwright CLI unavailable');}
  const env={...process.env,PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT:'30000'};
  delete env.SEALED_QA_GATE_FD;
  let failedAttempts=0;
  const success=process.platform==='linux' ? await provisionLinux(async(phase,timeoutMs)=>{
    if(phase==='dependencies'){
      if(state!=='dependencies')return {ok:true,reason:'not-required'};
      return runInstallCommand(process.execPath,name==='webkit'?[cli,'install-deps','webkit']:[cli,'install-deps','chromium'],{env,timeoutMs});
    }
    if(state!=='path')return {ok:true,reason:'not-required'};
    log('download');
    // Per-attempt temp files only. Never delete system apt locks or shared
    // Playwright installations. Keep normal pinned browser discovery intact.
    const scratch=mkdtempSync(join(tmpdir(),'mao-webkit-download-'));
    try{return await runInstallCommand(process.execPath,name==='webkit'?[cli,'install','webkit']:[cli,'install','chromium'],{env:{...env,TMPDIR:scratch},timeoutMs});}
    finally{rmSync(scratch,{recursive:true,force:true});}
  },{budgetMs:deadline-performance.now(),report:({phase,attempt,reason,ms})=>{
    if(reason==='timeout'||reason==='package-state')log(reason);
    else if(reason==='budget')log('timeout');
    else if(reason==='nonzero-exit')log(phase==='browser'?'download':'dependencies');
    if(name!=='webkit')return;
    console.log('QA_WEBKIT_PROVISION:'+phase+':'+attempt+':'+reason+':'+ms);
    if(['timeout','spawn-error','nonzero-exit'].includes(reason))console.log('QA_WEBKIT_INSTALL_ATTEMPT:'+(++failedAttempts)+':'+reason);
    else if(phase==='browser'&&reason==='success')console.log('QA_WEBKIT_INSTALL_ATTEMPT:'+(failedAttempts+1)+':success');
  }}) : await installWithRetry(
    ()=>runInstallCommand(process.execPath,name==='webkit'?[cli,'install','--with-deps','webkit']:[cli,'install','--with-deps','chromium'],{env}),
    {report:({attempt,reason})=>console.log('QA_WEBKIT_INSTALL_ATTEMPT:'+attempt+':'+reason)}
  );
  if(!success)throw new Error('Required browser provisioning failed');
  const previous=state;
  state=await probe(engine);
  // Cold runner: absent binary masks missing host libraries until first launch.
  if(previous==='path' && state==='dependencies' && process.platform==='linux'){
    log(state);
    const timeoutMs=Math.min(DEPENDENCY_LIMIT_MS,Math.floor(deadline-performance.now())-1000);
    if(timeoutMs<=0){log('timeout');throw Error('budget');}
    const deps=await runInstallCommand(process.execPath,[cli,'install-deps',name],{env,timeoutMs});
    if(!deps.ok){if(deps.reason==='timeout')log('timeout');throw Error('dependencies');}
    state=await probe(engine);
  }
  log(state);
  if(state!=='ready')throw Error(state);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main().catch(()=>{console.error('Required browser provisioning failed; QA will not proceed');process.exitCode=1;});
}
