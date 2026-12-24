import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./workbench-css-exchange.browser.mjs',import.meta.url));
function run(engine){const env={...process.env,ENGINE:engine};delete env.BASE_URL;if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;const r=spawnSync(process.execPath,[path],{env,encoding:'utf8',timeout:165000,maxBuffer:4*1024*1024});assert.ifError(r.error);assert.equal(r.status,0,r.stderr||r.stdout);assert.match(r.stdout,/PASS CSS variable textbox/);}
test('CSS variable exchange Chromium real copy paste apply',{timeout:180000},()=>run('chromium'));
test('CSS variable exchange WebKit real copy paste apply',{timeout:180000},()=>run('webkit'));
