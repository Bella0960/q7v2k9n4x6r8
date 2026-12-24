import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./local-role-speech.browser.mjs',import.meta.url));
function run(engine,device){
 const env={...process.env,ENGINE:engine,DEVICE:device};
 delete env.BASE_URL;
 if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;
 const child=spawnSync(process.execPath,[path],{env,encoding:'utf8',timeout:165000,maxBuffer:4*1024*1024});
 assert.ifError(child.error);
 assert.equal(child.status,0,child.stderr||child.stdout);
 assert.match(child.stdout,/Settings03 \+ R21 device speech.*0 provider POST.*PASS/);
}
test('local role speech actual Android Chromium setup and chat',{timeout:180000},()=>run('chromium','android'));
test('local role speech actual iPhone WebKit setup and chat',{timeout:180000},()=>run('webkit','iPhone 13'));
