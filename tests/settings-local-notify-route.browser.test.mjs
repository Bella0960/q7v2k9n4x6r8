import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const suite=fileURLToPath(new URL('./settings-local-notify-route.browser.mjs',import.meta.url));
function run(engine){const env={...process.env,ENGINE:engine};if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;return spawnSync(process.execPath,[suite],{env,encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});}
test('Chromium exact local notification and settings route',{timeout:150000},()=>{const r=run('chromium');assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);});
test('WebKit exact local notification and settings route',{timeout:150000},()=>{const r=run('webkit');assert.ifError(r.error);assert.equal(r.status,0,r.stdout+'\n'+r.stderr);});
