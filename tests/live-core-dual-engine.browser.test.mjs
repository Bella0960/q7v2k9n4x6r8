// Release verification must execute the real role-live entry in both browser engines.
// All fixtures are synthetic and each child blocks external network / real AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const options={timeout:180_000};
function runSuite(engine,suite){const env={...process.env,ENGINE:engine};delete env.BASE_URL;if(process.env.GITHUB_ACTIONS==='true')delete env.CHROMIUM_PATH;return spawnSync(process.execPath,[fileURLToPath(new URL(suite,import.meta.url))],{env,encoding:'utf8',timeout:165_000,maxBuffer:4*1024*1024});}
test('chromium: live-room-state.browser.mjs',options,()=>{const r=runSuite('chromium','live-room-state.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-room-state.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('chromium: live-background-backup.browser.mjs',options,()=>{const r=runSuite('chromium','live-background-backup.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-background-backup.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('chromium: live-request-lifecycle.browser.mjs',options,()=>{const r=runSuite('chromium','live-request-lifecycle.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-request-lifecycle.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('chromium: live-hidden-lifecycle.browser.mjs',options,()=>{const r=runSuite('chromium','live-hidden-lifecycle.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-hidden-lifecycle.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('chromium: live-core-mobile-fit.browser.mjs',options,()=>{const r=runSuite('chromium','live-core-mobile-fit.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-core-mobile-fit.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('webkit: live-room-state.browser.mjs',options,()=>{const r=runSuite('webkit','live-room-state.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-room-state.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('webkit: live-background-backup.browser.mjs',options,()=>{const r=runSuite('webkit','live-background-backup.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-background-backup.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('webkit: live-request-lifecycle.browser.mjs',options,()=>{const r=runSuite('webkit','live-request-lifecycle.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-request-lifecycle.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('webkit: live-hidden-lifecycle.browser.mjs',options,()=>{const r=runSuite('webkit','live-hidden-lifecycle.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-hidden-lifecycle.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
test('webkit: live-core-mobile-fit.browser.mjs',options,()=>{const r=runSuite('webkit','live-core-mobile-fit.browser.mjs');assert.ifError(r.error);assert.equal(r.status,0,`live-core-mobile-fit.browser.mjs:\n${r.stdout}\n${r.stderr}`);});
