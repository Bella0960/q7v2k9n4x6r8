import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./workbench-restored-home.browser.mjs',import.meta.url));
function run(engine){const env={...process.env,ENGINE:engine};delete env.BASE_URL;if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;const r=spawnSync(process.execPath,[path],{env,encoding:'utf8',timeout:165000,maxBuffer:4*1024*1024});assert.ifError(r.error);assert.equal(r.status,0,r.stderr||r.stdout);assert.match(r.stdout,/PASS original cover 8 widths/);}
test('original workbench cover and advanced parameters Chromium real flow',{timeout:180000},()=>run('chromium'));
test('original workbench cover and advanced parameters WebKit real flow',{timeout:180000},()=>run('webkit'));
