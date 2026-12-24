import test from 'node:test';import assert from 'node:assert/strict';import {spawnSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
const path=fileURLToPath(new URL('./avatar-frame-adaptive.browser.mjs',import.meta.url));
function run(engine){const env={...process.env,ENGINE:engine};delete env.BASE_URL;delete env.OWNER_FRAME_JPG;delete env.OWNER_FRAME_PNG;if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;const r=spawnSync(process.execPath,[path],{env,encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024});assert.ifError(r.error);assert.equal(r.status,0,r.stderr||r.stdout);assert.match(r.stdout,/PASS large PNG\/JPEG/);}
test('avatar frame static normalization/shape/center Chromium',{timeout:195000},()=>run('chromium'));
test('avatar frame static normalization/shape/center WebKit',{timeout:195000},()=>run('webkit'));
