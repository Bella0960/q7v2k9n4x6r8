import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('./cloud-role-founder-pilot.browser.mjs',import.meta.url));
for(const engine of ['chromium','webkit'])test('actual '+engine+' founder-only QA pilot through inbox, background tick and R21 chat',()=>{
  const env={...process.env,ENGINE:engine};
  delete env.CLOUDFLARE_API_TOKEN;delete env.CLOUDFLARE_ACCOUNT_ID;
  const run=spawnSync(process.execPath,[script],{env,encoding:'utf8',timeout:180000,maxBuffer:2*1024*1024});
  assert.ifError(run.error);assert.equal(run.status,0,run.stderr||run.stdout);assert.match(run.stdout,/founder pilot actual two-Worker browser close .* one real chat persist PASS/);
});
