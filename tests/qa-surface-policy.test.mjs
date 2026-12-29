import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {surfaceChecks,scopedEntries} from '../scripts/qa-release-plan.mjs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const edit=(path,before,after)=>({path,before,after,status:'M'});
test('every entry and all selected browser programs exist',()=>{
  for(const path of Object.keys(surfaceChecks)){
    assert.ok(read(path).length>1);
    const prefix=path.endsWith('.css')?'':'<style>';
    const suffix=prefix?'</style>':'';
    const plan=scopedEntries([edit(path,prefix+'button{gap:2px}'+suffix,prefix+'button{gap:4px}'+suffix)]);
    assert.equal(plan.mode,'presentation',path);
    for(const file of plan.tests)assert.ok(existsSync(new URL(file,import.meta.url)),file);
  }
});
test('real conversation layout carries group, contact, settings and composer checks',()=>{
  const path='chat/v21/r21.html', before=read(path);
  const after=before.replace(/([;{]\s*(?:font-size|gap|padding):\s*)\d+px(?=\s*[;}])/i,(_,prefix)=>prefix+'17.5px');
  const plan=scopedEntries([edit(path,before,after)]);
  assert.equal(plan.mode,'presentation');
  for(const name of ['chat-r21-settings','chat-composer-button-boundary','group-image-archive','r6-contacts-pinyin'])
    assert.ok(plan.tests.some(file=>file.startsWith(name)));
  for(const extra of ['window.global=1','import(name)','localStorage.clear()','indexedDB.open(key)','fetch(url)','location.href="/"'])
    assert.equal(scopedEntries([edit(path,before,after+'<script>'+extra+'</script>')]).mode,'standard');
});
test('local filtering and focus only, not history eligibility or ownership',()=>{
  const path='chat/chat/chat-search.html', before=read(path);
  for(const after of [before.replace(/input\.focus\((?:\{preventScroll:(?:true|false)\})?\);/,s=>s==='input.focus();'?'input.focus({preventScroll:true});':'input.focus();'),
    before.replace(/var kwLower = kw\.to(?:Locale)?LowerCase\(\)/,s=>s.includes('Locale')?'var kwLower = kw.toLowerCase()':'var kwLower = kw.toLocaleLowerCase()')]){
    const change=edit(path,before,after);
    const plan=scopedEntries([change]);
    assert.equal(plan.mode,'module');
    assert.ok(plan.tests.includes('qa-local-search.browser.mjs'));
    assert.equal(scopedEntries([edit(path,before,after.replace('chat_history_','other_'))]).mode,'standard');
    assert.equal(scopedEntries([change,{...change,status:'D'}]).mode,'standard');
    for(const risk of ['settings/css/settings.css','shared/js/chat-v21-p0.js','worker.js','account/login.html',
      'scripts/qa-release-plan.mjs','sw.js','package-lock.json','unknown.html'])
      assert.equal(scopedEntries([change,edit(risk,'<p>A</p>','<p>B</p>')]).mode,'standard');
    const pair=scopedEntries([change,edit('chat/v21/home.html','<p>A</p>','<p>B</p>')]);
    assert.ok(pair.tests.includes('r34-deferred-search.browser.mjs'));
    assert.equal(new Set(pair.tests).size,pair.tests.length);
  }
});
test('style, inline handlers and scripts cannot gain behavior through local presentation changes',()=>{
  for(const [a,b] of [['<style>.a{visibility:hidden}</style>','<style>.a{visibility:visible}</style>'],
    ['<script>let x="<p>A</p>"</script>','<script>let x="<p>B</p>"</script>'],
    ['<button onclick="a()">A</button>','<button onclick="b()">B</button>']])
    assert.equal(scopedEntries([edit('chat/v21/r21.html',a,b)]).mode,'standard');
});

test('controller flags cannot change the scope of nested fixture processes',async()=>{
  const {spawnSync}=await import('node:child_process');
  const runner=read('scripts/qa-direct-release.mjs');
  const body=runner.slice(runner.indexOf('function run(command'),runner.indexOf('function assertQaCandidate('));
  const script="const {spawnSync}=require('node:child_process');"+body+
    "run(process.execPath,['-e','if(process.env.QA_TRUSTED_SCOPE||process.env.QA_REQUIRE_FULL)process.exit(19)']);";
  const result=spawnSync(process.execPath,['-e',script],{env:{...process.env,QA_TRUSTED_SCOPE:'1',QA_REQUIRE_FULL:'1'}});
  assert.equal(result.status,0,result.stderr.toString());
});
