// Bounded, segmented Chromium provisioning for the formal release gate.
// Mirrors qa-install-webkit.mjs: pinned Playwright CLI from node_modules
// (never an npx fallback download), OS dependencies and browser download
// are separate phases with separate caps, one shared retry budget, and a
// retry repeats only the failed phase. Every phase emits a desensitized
// timing line so a stall is located to a segment immediately instead of
// surfacing as one opaque external timeout.
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {provisionLinux,runInstallCommand,installWithRetry} from './qa-install-webkit.mjs';

export async function provisionChromium(run,{platform=process.platform,report=()=>{}}={}){
  if(platform==='linux')return provisionLinux(run,{report});
  return installWithRetry(()=>run('combined',180_000),{report:({attempt,reason})=>report({phase:'combined',attempt,reason})});
}

async function main(){
  const cli=resolve(fileURLToPath(new URL('../node_modules/playwright/cli.js',import.meta.url)));
  if(!existsSync(cli))throw new Error('Required pinned Playwright CLI unavailable');
  const env={...process.env,PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT:'30000'};
  delete env.SEALED_QA_GATE_FD;
  const started=performance.now();
  const success=await provisionChromium(async(phase,timeoutMs)=>{
    if(phase==='dependencies')return runInstallCommand(process.execPath,[cli,'install-deps','chromium'],{env,timeoutMs});
    if(phase==='combined')return runInstallCommand(process.execPath,[cli,'install','--with-deps','chromium'],{env,timeoutMs});
    const scratch=mkdtempSync(join(tmpdir(),'mao-chromium-download-'));
    try{return await runInstallCommand(process.execPath,[cli,'install','chromium'],{env:{...env,TMPDIR:scratch},timeoutMs});}
    finally{rmSync(scratch,{recursive:true,force:true});}
  },{report:({phase,attempt,reason,ms})=>{
    console.log('QA_CHROMIUM_PROVISION:'+phase+':'+attempt+':'+reason+':'+(ms??Math.round(performance.now()-started)));
  }});
  if(!success)throw new Error('Required Chromium installation failed after bounded retries');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  main().catch(()=>{console.error('Required Chromium provisioning failed; QA will not proceed');process.exitCode=1;});
}
