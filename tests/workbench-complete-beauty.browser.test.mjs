import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';
for(const engine of ['chromium','webkit']) for(const [script,marker] of [['bubble-layers.browser.mjs','PASS'],['chat-interface-surface.browser.mjs','PASS'],['theme-package-interface.browser.mjs','PASS']]) {
 test('workbench integrated '+script+' '+engine,{timeout:240000},()=>{
  const env={...process.env,ENGINE:engine};delete env.BASE_URL;delete env.BUBBLE_SOURCE_ROOT;delete env.SKIN_TEST_ROOT;
  if(process.env.GITHUB_ACTIONS==='true'){delete env.CHROMIUM_PATH;delete env.WEBKIT_PATH;}
  const r=spawnSync(process.execPath,['tests/'+script],{env,encoding:'utf8',timeout:230000,maxBuffer:4*1024*1024});
  if(r.error||r.status!==0||!r.stdout.includes(marker)) console.log('SEALED_BROWSER_CHECKPOINT:' + (391 + ['bubble-layers.browser.mjs','chat-interface-surface.browser.mjs','theme-package-interface.browser.mjs'].indexOf(script)));
  assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.ok(r.stdout.includes(marker),r.stdout);
 });
}
