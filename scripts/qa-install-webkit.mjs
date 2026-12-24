// Bound the required WebKit provisioning gate on a fresh QA runner. This does
// not skip installation or the subsequent real WebKit regressions.
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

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

async function main(){
  // npm ci is a mandatory earlier gate. Use that exact installed Playwright,
  // not npx's fallback package download or an arbitrary browser binary.
  const cli=resolve(fileURLToPath(new URL('../node_modules/playwright/cli.js',import.meta.url)));
  if(!existsSync(cli))throw new Error('Required pinned Playwright CLI unavailable');
  const env={...process.env,PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT:'30000'};
  delete env.SEALED_QA_GATE_FD;
  const success=await installWithRetry(
    ()=>runInstallCommand(process.execPath,[cli,'install','--with-deps','webkit'],{env}),
    {report:({attempt,reason})=>console.log('QA_WEBKIT_INSTALL_ATTEMPT:'+attempt+':'+reason)}
  );
  if(!success)throw new Error('Required WebKit installation failed after bounded retries');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main().catch(()=>{console.error('Required WebKit provisioning failed; QA will not proceed');process.exitCode=1;});
}
