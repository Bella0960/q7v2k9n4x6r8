// Formal gate: keep the same real browser fixture and all binary, scope,
// backup, history, and visible/hidden lifecycle assertions in both engines.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./animated-beauty.browser.mjs',import.meta.url));
function run(engine){
 const env={...process.env,ENGINE:engine};delete env.BASE_URL;if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;
 const child=spawnSync(process.execPath,[path],{env,encoding:'utf8',timeout:165_000,maxBuffer:4*1024*1024});
 assert.ifError(child.error);assert.equal(child.status,0,child.stderr||child.stdout);
 assert.match(child.stdout,/PASS real transparent animated frames/);
}
test('animated decorations Chromium real import, apply and lifecycle',{timeout:180_000},()=>run('chromium'));
test('animated decorations WebKit real import, apply and lifecycle',{timeout:180_000},()=>run('webkit'));
