import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=name=>readFileSync(new URL('../second-chapter/'+name,import.meta.url),'utf8');
const html=source('index.html'),js=source('studio.js');
function fixture(){
  const nodes=Object.fromEntries([...html.matchAll(/ id="([^"]+)"/g)].map(([,id])=>[id,{
    open:false,value:'',replaceChildren(){},oninput(){},close(){this.open=false},showModal(){this.open=true}
  }]));
  const $=id=>nodes[id];
  const tabs=[...html.matchAll(/data-log="([^"]+)"/g)].map(([,log])=>({dataset:{log},setAttribute(k,v){this[k]=v}}));
  const ctx={$,all:()=>[],confirm:()=>false,busy:false,document:{querySelectorAll:()=>tabs},
    controller:{view:()=>({roles:[{id:'a',name:'甲'},{id:'b',name:'乙'}]})},renderBox(){},renderMemories(){},lens(){}};
  const part=(from,to)=>js.slice(js.indexOf(from),js.indexOf(to,js.indexOf(from)));
  runInNewContext(part('const drafts=',"$('castPanel').addEventListener")+
    part('const logs=',"for(const btn of document.querySelectorAll('[data-panel]")+
    part('function allowLineChange()', 'for(const [id,action]'),ctx);
  return {...ctx,tabs};
}
test('one reader entry per tool, no director controls inside timeline',()=>{
  const keys=[...html.matchAll(/data-panel="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(keys.sort(),['asidePanel','castPanel','memoryPanel','missionPanel','timelinePanel']);
  const timeline=html.split('id="timelinePanel"')[1].split('</details>')[0];
  assert.match(timeline,/branchHere/);assert.match(timeline,/selectLine/);assert.doesNotMatch(timeline,/editPlayer|sceneNote/);
});
test('switch records inline, then leave without lingering private identity or inventory',()=>{
  const {$,showTools,tabs,hideTools}=fixture();
  showTools('missionPanel');
  for(const tab of tabs){
    tab.onclick();
    for(const t of tabs)assert.equal($(t.dataset.log).open,t===tab);
    assert.equal(tab['aria-pressed'],'true');
    assert.equal($('readerTools').open,true);
  }
  showTools('timelinePanel');
  assert.ok($('logTabs').hidden);
  assert.ok($('directorPanel').hidden);
  assert.ok(tabs.every(t=>$(t.dataset.log).hidden));
  hideTools();assert.equal($('timelinePanel').open,false);
});
test('recipient and disclosure changes isolate drafts, cancellation preserves hidden drafts',()=>{
  const {$,refreshCast,allowLineChange}=fixture();
  function to(id,scope='private'){
    $('partner').value=id;$('visibility').value=scope;refreshCast();return $('utterance').value;
  }
  assert.equal(to('a'),'');$('utterance').value='甲的秘密';
  assert.equal(to('a','scene'),'');assert.equal(allowLineChange(),false);
  $('utterance').value='公开';assert.equal(to('b'),'');
  $('utterance').value='乙的秘密';assert.equal(to('a'),'甲的秘密');
  assert.equal(to('b'),'乙的秘密');assert.equal(to('a','scene'),'公开');
  $('utterance').value='';to('b');assert.equal(to('a','scene'),'');
});
