// Formal dual-engine gate; do not substitute simulated storage calls for the
// actual download, picker, text box, preview and explicitly scoped application.
import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./message-card-exchange.browser.mjs',import.meta.url));
function run(engine){const env={...process.env,ENGINE:engine};delete env.BASE_URL;if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;const child=spawnSync(process.execPath,[path],{env,encoding:'utf8',timeout:165000,maxBuffer:4*1024*1024});assert.ifError(child.error);assert.equal(child.status,0,child.stderr||child.stdout);assert.match(child.stdout,/PASS actual paste\/copy\/download\/import to draft/);}
test('message component style exchange actual Chromium',{timeout:180000},()=>run('chromium'));
test('message component style exchange actual WebKit',{timeout:180000},()=>run('webkit'));
