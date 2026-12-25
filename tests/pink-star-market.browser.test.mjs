import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
for(const engine of ['chromium','webkit']){
 test('pink-star marketplace built-in actual R21 '+engine,{timeout:240000},()=>{
  const env={...process.env,ENGINE:engine};delete env.BASE_URL;delete env.SHOT_PREFIX;
  if(process.env.GITHUB_ACTIONS==='true'){delete env.CHROMIUM_PATH;delete env.WEBKIT_PATH;}
  const r=spawnSync(process.execPath,['tests/pink-star-market.browser.mjs'],{env,encoding:'utf8',timeout:230000,maxBuffer:4*1024*1024});
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.ok(r.stdout.includes('PASS inherited global pink masked by plain role preset'),r.stdout);
 });
}
