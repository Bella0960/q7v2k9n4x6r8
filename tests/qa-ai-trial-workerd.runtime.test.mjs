import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('actual Workerd two-Worker synthetic trial reserves exactly once; expiry and revocation deny outbox',()=>{
  const env={...process.env};
  delete env.CLOUDFLARE_API_TOKEN;delete env.CLOUDFLARE_ACCOUNT_ID;
  const script=fileURLToPath(new URL('./qa-ai-trial-workerd.runtime.mjs',import.meta.url));
  const run=spawnSync(process.execPath,[script],{env,encoding:'utf8',timeout:120000,maxBuffer:2*1024*1024});
  assert.ifError(run.error);assert.equal(run.status,0,run.stderr||run.stdout);
  for(const scenario of ['success','legacy','pilot','revoked','lease','failure','refusal'])assert.ok(run.stdout.includes('real Workerd trial '+scenario+' PASS'),scenario+' missing actual completion marker');
});
