import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

// One persistent browser at a time: the upload, reset and re-enable checks share
// an actual font file and two account namespaces instead of synthetic CSS alone.
for(const engine of ['chromium','webkit'])test('real settings font restore keeps saved bytes and account isolation: '+engine,{timeout:120000},()=>{
  const env={...process.env,ENGINE:engine};delete env.DIST;
  if(process.env.GITHUB_ACTIONS==='true'){delete env.CHROMIUM_PATH;delete env.WEBKIT_PATH;}
  const result=spawnSync(process.execPath,['tests/font-save-reload.browser.mjs'],{env,encoding:'utf8',timeout:110000,maxBuffer:2*1024*1024});
  assert.ifError(result.error);assert.equal(result.status,0,result.stderr||result.stdout);
});
