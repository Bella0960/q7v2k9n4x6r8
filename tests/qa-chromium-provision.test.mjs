import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {provisionChromium} from '../scripts/qa-install-chromium.mjs';
import {gateTimeoutMs,gateFailureRecord} from '../scripts/qa-direct-release.mjs';

test('chromium gate uses bounded pinned provisioning, never unbounded npx',()=>{
 const runner=readFileSync(new URL('../scripts/qa-direct-release.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(runner,/playwright', 'install', '--with-deps', 'chromium'/);
 const gates=runner.slice(runner.indexOf('const TESTS = ['),runner.indexOf('// Child processes never inherit')).split('\n').filter(x=>/^  \[/.test(x));
 assert.equal(gates.length,51);
 assert.match(gates[19],/qa-install-chromium/);
 const script=readFileSync(new URL('../scripts/qa-install-chromium.mjs',import.meta.url),'utf8');
 assert.match(script,/node_modules\/playwright\/cli\.js/);
 assert.match(script,/install-deps','chromium'/);
 assert.match(script,/install','chromium'/);
});

test('linux provisioning retries only the failed phase within one budget',async()=>{
 const calls=[];let browserAttempts=0;
 const ok=await provisionChromium(async phase=>{
   calls.push(phase);
   if(phase==='browser'&&++browserAttempts===1)return {ok:false,reason:'nonzero-exit'};
   return {ok:true,reason:'success'};
 },{platform:'linux'});
 assert.equal(ok,true);
 assert.deepEqual(calls,['dependencies','browser','browser']);
});

test('every gate command has a finite budget; prep segments fail fast',()=>{
 assert.equal(gateTimeoutMs('npm',['ci','--no-audit','--no-fund']),300_000);
 assert.equal(gateTimeoutMs('npm',['run','build']),300_000);
 assert.equal(gateTimeoutMs('node',['scripts/qa-install-chromium.mjs']),420_000);
 assert.equal(gateTimeoutMs('node',['scripts/qa-install-webkit.mjs']),420_000);
 assert.ok(gateTimeoutMs('node',['scripts/qa-full-regression.mjs'])>30*60_000);
 assert.ok(gateTimeoutMs('node',['tests/anything.browser.mjs'])>0);
});

test('failure record is structured and desensitized',()=>{
 const rec=gateFailureRecord('node',['scripts/qa-install-chromium.mjs'],
   {status:null,signal:'SIGTERM',error:Object.assign(new Error('x'),{code:'ETIMEDOUT'})},365_001);
 assert.deepEqual(rec,{category:'qa-install-chromium',exit:null,signal:'SIGTERM',timedOut:true,elapsedMs:365001,budgetMs:420000});
 assert.doesNotMatch(JSON.stringify(rec),/token|secret|password/i);
});
