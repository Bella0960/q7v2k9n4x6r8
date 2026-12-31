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
    // Core paths (wallet, core-referenced CSS) veto scoped to standard.
    const core=/^(wallet\/|desktop\/css\/|settings\/css\/|shared\/|account\/|sw\.js$)/.test(path);
    assert.equal(plan.mode,core?'standard':'presentation',path);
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
  const helperStart=runner.indexOf('export function sanitizedChildEnv(');
  const helperEnd=runner.indexOf('// Optional numeric progress',helperStart);
  assert.ok(helperStart>=0&&helperEnd>helperStart,'sanitizedChildEnv helper must exist');
  const body=runner.slice(helperStart,helperEnd).replace('export function','function')+
    runner.slice(runner.indexOf('function run(command'),runner.indexOf('function assertQaCandidate('));
  const leaked=['QA_TRUSTED_SCOPE','QA_REQUIRE_FULL','QA_GATE49_PROOF','CLOUDFLARE_API_TOKEN','CLOUDFLARE_ACCOUNT_ID','GH_TOKEN','GITHUB_TOKEN'];
  const script="const {spawnSync}=require('node:child_process');"+body+
    "run(process.execPath,['-e','if("+leaked.map(k=>'process.env.'+k).join('||')+")process.exit(19)']);";
  const result=spawnSync(process.execPath,['-e',script],{env:{...process.env,...Object.fromEntries(leaked.map(k=>[k,'1']))}});
  assert.equal(result.status,0,result.stderr.toString());
});

test('exact switch copy accepts only the paired local labels, not other CSS content or code',()=>{
  for(const path of ['chat/chat/chat-settings.html','chat/chat/group-play.html']){
    const actual=read(path);
    const selectors=path.endsWith('/group-play.html')?
      ['body.r91-v11-group .group-home-track:after','body.r91-v11-group [aria-checked="true"] .group-home-track:after']:
      ['body.r91-v11-settings .ios-switch .toggle-track:after','body.r91-v11-settings .ios-switch:has(input:checked) .toggle-track:after'];
    const older=selectors.reduce((s,p,i)=>s.replace(p+"{content:'[ "+(i?'开':'关')+" ]'",p+"{content:'[ "+(i?'ON':'OFF')+" ]'"),actual);
    const newer=selectors.reduce((s,p,i)=>s.replace(p+"{content:'[ "+(i?'ON':'OFF')+" ]'",p+"{content:'[ "+(i?'开':'关')+" ]'"),older);
    assert.notEqual(older,newer);
    assert.equal(scopedEntries([edit(path,older,newer)]).mode,'presentation');
    assert.ok(scopedEntries([edit(path,older,newer)]).tests.includes('qa-chat-switch-copy.browser.test.mjs'));
    for(const other of [newer.replace(selectors[0],selectors[0]+':hover'),newer.replace("[ 关 ]","[ 开 ]"),newer+'<script>/*app*/</script>'])
      assert.equal(scopedEntries([edit(path,older,other)]).mode,'standard');
  }
});

test('one inert companion guide record selects the existing guide regression; any unmatched source stays full',()=>{
  const path='tutorial/tutorial.js', before=read(path), anchor='var GUIDE_UPDATES = [\n';
  const entry="    {\n      date: '2026-12-30', pr: 710001, taskId: 'COPY-PROOF-1230',\n      guideIds: ['chat-settings'], title: '群聊 · 设置提示', status: 'qa-pending',\n      highlights: ['在群聊设置查看接话上限。']\n    },\n";
  const make=b=>edit(path,before,before.replace(anchor,anchor+b));
  const copy=edit('chat/chat/group-play.html','<span>说明</span>','<span>最多三轮</span>');
  const plan=scopedEntries([copy,make(entry)]);
  assert.equal(plan.mode,'presentation');
  assert.ok(plan.tests.includes('group-settings-home.browser.test.mjs'));
  assert.ok(plan.tests.includes('tutorial-page-contract.test.mjs'));
  for(const block of [entry+entry,entry.replace('qa-pending','published'),entry.replace('chat-settings','not-a-real-guide'),entry.replace('710001','695'),entry.replace('COPY-PROOF-1230','VOICE-QA-RELIABILITY-1230'),entry.replace('2026-12-30','2026-02-30'),entry.replace('群聊 · 设置提示','<em>设置</em>'),entry.replace('guideIds:', 'extra: 1, guideIds:'),entry.replace('接话上限','接话\\n上限')])
    assert.equal(scopedEntries([copy,make(block)]).mode,'standard',block);
  assert.equal(scopedEntries([make(entry)]).mode,'standard');
  assert.equal(scopedEntries([copy,{...make(entry),after:make(entry).after+';void 0;'}]).mode,'standard');
  assert.equal(scopedEntries([copy,make(entry),edit('sw.js','0','1')]).mode,'standard');
});
