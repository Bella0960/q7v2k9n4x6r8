import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const fixture=fileURLToPath(new URL('./theme-store-bottom-clearance.browser.mjs',import.meta.url));
function verify(engine){const r=spawnSync(process.execPath,[fixture],{env:{...process.env,ENGINE:engine},encoding:'utf8',timeout:150000,maxBuffer:1024*1024});assert.ifError(r.error);assert.equal(r.status,0,`${engine} actual eight-viewport marketplace fixture failed: ${r.stderr}`);const expected=[360,375,390,393,412,430,600,768];const label=engine==='webkit'?'WebKit':'Chromium';const passed=[...r.stdout.matchAll(new RegExp('^PASS original market four tabs and home return '+label+' (\\d+) ','gm'))].map(m=>Number(m[1]));assert.deepEqual(passed,expected);}
test('marketplace actual mobile Chromium: four tabs, bottom hit zones and resize',()=>verify('chromium'));
test('marketplace actual mobile WebKit: four tabs, bottom hit zones and resize',()=>verify('webkit'));
