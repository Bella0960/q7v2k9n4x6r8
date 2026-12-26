import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
for(const engine of ['chromium','webkit'])test('authorized native gallery is the real marketplace entry: '+engine,{timeout:180000},()=>{
 const env={...process.env,ENGINE:engine};
 if(process.env.GITHUB_ACTIONS==='true'){delete env.CHROMIUM_PATH;delete env.WEBKIT_PATH;}
 const r=spawnSync(process.execPath,['tests/creator-market-native-gallery.browser.mjs'],{env,encoding:'utf8',timeout:170000,maxBuffer:2097152});
 assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);assert.match(r.stdout,/PASS desktop and workbench/);
});
