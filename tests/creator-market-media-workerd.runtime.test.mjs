import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
test('real Workerd media SHA/deflate and authorized large PNG install with isolated identity',{timeout:120000},()=>{
 const env={...process.env};delete env.CLOUDFLARE_API_TOKEN;delete env.CLOUDFLARE_ACCOUNT_ID;
 const r=spawnSync(process.execPath,['tests/creator-market-media-workerd.runtime.mjs'],{env,encoding:'utf8',timeout:110000,maxBuffer:2*1024*1024});
 assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.match(r.stdout,/PASS real Workerd PNG crypto.subtle, DecompressionStream/);
});
