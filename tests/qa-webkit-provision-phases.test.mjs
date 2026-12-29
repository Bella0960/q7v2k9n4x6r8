import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {provisionLinux} from '../scripts/qa-install-webkit.mjs';
const ok={ok:true,reason:'success'},fail={ok:false,reason:'nonzero-exit'},timeout={ok:false,reason:'timeout'};
const harness=async(answers,{clean=true,budget=365000}={})=>{
 let t=0,audits=0;const calls=[],signals=[];
 const result=await provisionLinux(async(phase,cap)=>{calls.push([phase,cap]);const item=answers.shift();if(!item)throw Error('extra command');const [spent,r]=item;t+=spent;return r;},
 {now:()=>t,sleep:async ms=>{t+=ms;},audit:()=>{audits++;return clean;},report:e=>signals.push(e),budgetMs:budget});return {result,calls,signals,audits,t};
};
test('required pinned OS install and browser installation both execute; intact 51 gates',()=>{
 const script=readFileSync(new URL('../scripts/qa-install-webkit.mjs',import.meta.url),'utf8');
 assert.match(script,/\[cli,'install-deps','webkit'\]/);
 assert.match(script,/\[cli,'install','webkit'\]/);
 assert.match(script,/process\.platform==='linux' \? await provisionLinux/);
 assert.match(script,/if\(!success\)throw new Error/);
 const runner=readFileSync(new URL('../scripts/qa-direct-release.mjs',import.meta.url),'utf8');
 const gates=runner.slice(runner.indexOf('const TESTS = ['),runner.indexOf('// Optional numeric progress')).split('\n').filter(x=>/^  \[/.test(x));assert.equal(gates.length,51);assert.match(gates[37],/qa-install-webkit/);assert.match(gates[38],/ios-webkit/);assert.match(gates[39],/webkit/);
});
test('a healthy slow apt cannot consume the download phase attempt',async()=>{
 const x=await harness([[210000,ok],[24000,ok]]);assert.equal(x.result,true);assert.deepEqual(x.calls.map(c=>c[0]),['dependencies','browser']);assert.ok(x.calls[0][1]>180000);
});
test('one download retry does not repeat successful package manager installation',async()=>{
 const x=await harness([[10000,ok],[14000,fail],[5000,ok]]);assert.equal(x.result,true);
 assert.deepEqual(x.calls.map(c=>c[0]),['dependencies','browser','browser']);assert.equal(x.audits,0);
});
test('interrupted OS package state refuses retry without deleting locks or repairing system',async()=>{
 const x=await harness([[130000,timeout]],{clean:false});assert.equal(x.result,false);assert.equal(x.audits,1);assert.equal(x.calls.length,1);assert.equal(x.signals.at(-1).reason,'package-state');
});
test('one shared retry budget and absolute bound apply across both phases',async()=>{
 const x=await harness([[15000,fail],[12000,ok],[13000,fail]]);assert.equal(x.result,false);assert.deepEqual(x.calls.map(c=>c[0]),['dependencies','dependencies','browser']);
 const y=await harness([[260000,ok],[102000,timeout]]);assert.equal(y.result,false);assert.equal(y.calls.length,2);assert.ok(y.calls[1][1]<=104000);
});
test('missing CLI process or unavailable second phase is never success',async()=>{
 const x=await harness([[1,{ok:false,reason:'spawn-error'}]]);assert.equal(x.result,false);assert.equal(x.calls.length,1);
 const y=await harness([[230000,ok],[135001,ok]]);assert.equal(y.result,false);
});
