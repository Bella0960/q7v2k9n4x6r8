import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./builtin-role-speech.browser.mjs',import.meta.url));
for(const engine of ['chromium','webkit'])test('Built-in Mandarin voice actual Settings/R21 playback '+engine,{timeout:240000},()=>{
 const env={...process.env,ENGINE:engine,DEVICE:engine==='chromium'?'android':'iPhone 13'};
 if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;
 const child=spawnSync(process.execPath,[path],{env,encoding:'utf8',timeout:225000,maxBuffer:1024*1024});
 assert.ifError(child.error);assert.equal(child.status,0,child.stderr||child.stdout);
 assert.match(child.stdout,/BUILTIN ACTUAL SETTINGS PASS/);assert.match(child.stdout,/BUILTIN ACTUAL CHAT PASS/);
});
