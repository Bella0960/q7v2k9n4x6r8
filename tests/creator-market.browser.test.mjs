import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
for(const engine of ['chromium','webkit'])test('actual creator market built page '+engine,{timeout:240000},()=>{
 const env={...process.env,ENGINE:engine};delete env.MARKET_SCREENSHOT;
 if(process.env.GITHUB_ACTIONS==='true'){delete env.CHROMIUM_PATH;delete env.WEBKIT_PATH;}
 const r=spawnSync(process.execPath,['tests/creator-market.browser.mjs'],{env,encoding:'utf8',timeout:230000,maxBuffer:4*1024*1024});
 assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);
 assert.match(r.stdout,/PASS .* actual resource page/);
});
