import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import vm from 'node:vm';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const source=read('theme-studio/workbench.html'),html=source.split('<template id="workbenchDirectory">')[1].split('</template>')[0],css=read('theme-studio/workbench-editor.css');
test('approved original editorial cover restores exact atlas asset and its chapter route',()=>{
 assert.match(source,/Mao\. \/ EDITORIAL/);assert.match(source,/class="atlas-wordmark"/);assert.match(source,/<img class="atlas-base" alt="" src="\.\/assets\/workbench-ridge-filtered\.webp">/);assert.ok(existsSync(resolve('theme-studio/assets/workbench-ridge-filtered.webp')));assert.ok(existsSync(resolve('chat/chat/assets/r21-ridge.jpg')));const raster=readFileSync(resolve('theme-studio/assets/workbench-ridge-filtered.webp'));assert.equal(raster.toString('ascii',0,4),'RIFF');assert.equal(raster.toString('ascii',8,12),'WEBP');assert.match(source,/workbench-atlas\.css/);assert.match(source,/summary class="group-title" data-area="chat"/);
});
const originalIds=['chat-list','chat-detail','bubble','css','desktop','widgets','font','icons','presets','market'];
test('new workspace preserves every original tool and has actual scoped destinations',()=>{
 const links=[...html.matchAll(/<a\b[^>]*data-workbench-panel="[^"]+"[^>]*>/g)].map(x=>({url:x[0].match(/href="([^"]+)"/)[1].replaceAll('&amp;','&'),id:x[0].match(/data-workbench-panel="([^"]+)"/)[1]}));
 assert.equal(links.length,16);assert.equal(new Set(links.map(x=>x.id)).size,16);
 for(const id of originalIds)assert.ok(links.some(x=>x.id===id),id);
 for(const link of links)assert.ok(existsSync(resolve('theme-studio',link.url.split('?')[0])),link.url);
 assert.equal(links.find(x=>x.id==='global-theme').url,'../settings/appearance.html?workbench=1&panel=global');
 assert.equal(links.find(x=>x.id==='desktop').url,'../settings/appearance.html?workbench=1&panel=desktop');
 assert.doesNotMatch(html,/<iframe|atlas-wordmark|workbench-atlas\.css/i);
 assert.match(html,/结构示意 · 进入编辑器后实时预览草稿/);
 assert.match(css,/repeat\(5,minmax\(0,1fr\)\)/);
});
test('real workspace navigation script manages one visible area, remembers return, invalid query falls back, hidden motion pauses',()=>{
 const names=['overview','chat','desktop','assets','works'];
 function run(query,stored){
  const memory=new Map(stored?[['mao_workbench_editor_area_v2',stored]]:[]),events={},windowEvents={},classes=new Set();
  const buttons=names.map(area=>({dataset:{area},attrs:{},setAttribute(k,v){this.attrs[k]=v;}}));
  const panels=names.map(area=>({dataset:{areaPanel:area},hidden:area!=='overview'}));
  const doc={hidden:false,documentElement:{classList:{toggle(name,state){if(state)classes.add(name);else classes.delete(name);},add(name){classes.add(name);}}},querySelectorAll(sel){return sel.includes('data-area-panel')?panels:buttons;},addEventListener(k,fn){events[k]=fn;}};
  const win={addEventListener(k,fn){windowEvents[k]=fn;}};
  const storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v)};
  vm.runInNewContext(read('theme-studio/workbench-editor.js'),{document:doc,window:win,sessionStorage:storage,location:{search:query},URLSearchParams,Array});
  return {buttons,panels,memory,doc,events,windowEvents,classes,choose(name,shortcut=false){events.click({target:{closest:()=>({dataset:shortcut?{selectArea:name}:{area:name}})}});},active(){return panels.filter(x=>!x.hidden).map(x=>x.dataset.areaPanel);}};
 }
 const parsed=run('','');assert.deepEqual(parsed.active(),['overview']);
 for(const n of names){parsed.choose(n,true);assert.deepEqual(parsed.active(),[n]);assert.equal(parsed.buttons.filter(x=>x.attrs['aria-pressed']==='true').length,1);assert.equal(parsed.memory.get('mao_workbench_editor_area_v2'),n);}
 parsed.choose('invalid');assert.deepEqual(parsed.active(),['overview']);
 let next=run('?area=chat','works');assert.deepEqual(next.active(),['chat']);assert.equal(next.memory.get('mao_workbench_editor_area_v2'),'chat');
 next=run('',next.memory.get('mao_workbench_editor_area_v2'));assert.deepEqual(next.active(),['chat']);
 next.doc.hidden=true;next.events.visibilitychange();assert.ok(next.classes.has('motion-hidden'));next.doc.hidden=false;next.windowEvents.pageshow();assert.equal(next.classes.has('motion-hidden'),false);
});
test('visual choice uses the original draft and apply path; global panel leaves standalone untouched',()=>{
 const js=read('theme-studio/studio.js'),appearance=read('settings/appearance.html'),beauty=read('beauty/beauty-editorial.css');
 assert.match(js,/input\.value=value;input\.dispatchEvent\(new Event\('change',\{bubbles:true\}\)\)/);
 assert.match(js,/drafts\[groupTab\]\[field\[0\]\]=value/);
 assert.match(js,/function openPreviewTarget\(node\)/);
 assert.match(js,/target\.open=true/);assert.match(js,/editor\.scrollTop=Math\.max/);
 assert.match(appearance,/params\.get\("workbench"\)!=="1"\)return/);
 assert.match(appearance,/dataset\.workbenchAppearancePanel!=='global'\)renderWallpaper\(\)/);
 assert.match(beauty,/html\[data-workbench-v2\] #beautyTabs \.btab\[data-tab="theme"\]\{display:none!important\}/);
});
