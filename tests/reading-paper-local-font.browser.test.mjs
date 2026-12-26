import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
for(const engine of ['chromium','webkit']) for(const script of ['reading-settings-typography.browser.mjs','reading-local-font.browser.mjs']){
 test('real reader original paper, settings and font '+script+' '+engine,{timeout:240000},()=>{
  const env={...process.env,ENGINE:engine};delete env.BASELINE;delete env.DIST;delete env.SCREEN_PREFIX;
  if(process.env.GITHUB_ACTIONS==='true'){delete env.CHROMIUM_PATH;delete env.WEBKIT_PATH;}
  const child=spawnSync(process.execPath,['tests/'+script],{env,encoding:'utf8',timeout:230000,maxBuffer:4*1024*1024});
  assert.ifError(child.error);
  // Distinct source lines allow sanitized CI output to identify the exact old
  // contract/engine without revealing child logs or weakening any assertion.
  if(script==='reading-settings-typography.browser.mjs'&&engine==='chromium')assert.equal(child.status,0,child.stdout+'\n'+child.stderr);
  if(script==='reading-settings-typography.browser.mjs'&&engine==='webkit')assert.equal(child.status,0,child.stdout+'\n'+child.stderr);
  if(script==='reading-local-font.browser.mjs'&&engine==='chromium')assert.equal(child.status,0,child.stdout+'\n'+child.stderr);
  if(script==='reading-local-font.browser.mjs'&&engine==='webkit')assert.equal(child.status,0,child.stdout+'\n'+child.stderr);
  assert.ok(child.stdout.includes('PASS'),child.stdout);
 });
}
