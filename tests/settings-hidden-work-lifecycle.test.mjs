import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const bridge=readFileSync(new URL('../settings/js/v9-real-bridge.js',import.meta.url),'utf8');
const settings=readFileSync(new URL('../settings/settings.html',import.meta.url),'utf8');
const section=(src,start,end)=>{const a=src.indexOf(start),b=src.indexOf(end,a);assert.ok(a>=0&&b>a);return src.slice(a,b)};

test('the exact committed appearance hydrate does not read hidden icon metadata',()=>{
  let batches=0,keys=0;
  const store={getExistingKeys(k){batches++;keys+=k.length;return Promise.resolve([])}};
  let inputListeners=0,inputHandler;
  const range={value:'14',dataset:{},addEventListener(event,fn){assert.equal(event,'input');inputListeners++;inputHandler=fn}};
  const sample={style:{}},preview={style:{}},english={style:{}},label={textContent:''};
  const elements={fontSize:range,fontSizeValue:label,fontPreviewEn:english,fontPreviewCn:preview};
  const root={getElementById(id){return elements[id]||null},querySelector(selector){return selector==='.specimen-cn'?sample:null}};
  const hydrate=section(bridge,'  function readBaseSize05() {','  function saveWallSlot(root, slot, file) {');
  const run=new Function('store','root',`var COLOR_MODES=['light','dark','system'],ICON_ROW_MAP={聊天:'app_chat'},ICON_IMAGE_PREFIX='home_icon_img_',mediaStore=()=>store,getItem=()=>null,getJSON=()=>null,paintFontChoices=()=>{},hydrateSavedFont=()=>{},paintFontWeight=()=>{},paintDesktop=()=>{},bindWallSlotPreviews=()=>{},paintIconRow=()=>{};`+hydrate+'\nhydrate05(root);hydrate05(root);');
  run(store,root);
  assert.equal(inputListeners,1,'repeated hydration binds only one font preview handler');
  assert.equal(sample.style.fontSize,undefined,'outer appearance specimen is not a live size preview');assert.equal(english.style.fontSize,'14px');assert.equal(preview.style.fontSize,'14px');
  range.value='16';inputHandler();
  assert.equal(sample.style.fontSize,undefined);assert.equal(english.style.fontSize,'16px');assert.equal(preview.style.fontSize,'16px');assert.equal(label.textContent,'16 PX');
  assert.equal(batches,0);assert.equal(keys,0);
});

test('actual archive opening gate is lazy, once per active transition, including programmatic opening',()=>{
  let active=false,hidden=true,watched=false,binds=0,opens=0,observer,buttonClick;
  const panel={hasAttribute(){return watched},setAttribute(){watched=true},classList:{contains(){return active}},getAttribute(){return String(hidden)},addEventListener(){}};
  const root={getElementById(){return panel},querySelector(){return {addEventListener(_event,fn){buttonClick=fn}}}};
  function Observer(fn){observer=fn;this.observe=()=>{}}
  const installer=section(bridge,'  function installDesktopIconArchiveOnOpen(root) {','  function bindDesktopIconArchive(root) {');
  new Function('root','MutationObserver','bindDesktopIconArchive',installer+'\ninstallDesktopIconArchiveOnOpen(root);')(root,Observer,()=>{binds++;return ()=>opens++});
  assert.deepEqual([binds,opens],[0,0]);
  active=true;hidden=false;buttonClick();observer();assert.deepEqual([binds,opens],[1,1]);
  active=false;hidden=true;observer();
  active=true;hidden=false;observer();assert.deepEqual([binds,opens],[1,2]);
  observer();assert.deepEqual([binds,opens],[1,2]);
});

test('fallback without IntersectionObserver pauses only inactive decoration hosts and avoids duplicate writes',()=>{
  const src=section(settings,'  function syncDecor() {','  const decorIO=');
  let hidden=false,active=true;
  const screenA={inert:false},screenB={inert:true};
  function host(){return {visible:false,writes:0,hasAttribute(){return this.visible},toggleAttribute(k,v){this.visible=v;this.writes++}}}
  const a=host(),b=host(),doc={get hidden(){return hidden}};
  const deck={classList:{contains(){return active}}};
  const update=new Function('deck','document','decorHosts','screens',`var decorIO=null,decorSuspended=false,currentIdx=0;`+src+'\nreturn {sync:syncDecor,set:i=>currentIdx=i,suspend:v=>decorSuspended=v}')(deck,doc,new Map([[screenA,a],[screenB,b]]),[screenA,screenB]);
  update.sync();assert.deepEqual([a.visible,b.visible,a.writes,b.writes],[true,false,1,0]);
  update.sync();assert.deepEqual([a.writes,b.writes],[1,0]);
  screenA.inert=true;screenB.inert=false;update.set(1);update.sync();assert.deepEqual([a.visible,b.visible],[false,true]);
  hidden=true;update.sync();assert.equal(b.visible,false);
  hidden=false;active=false;update.sync();assert.equal(b.visible,false);
  active=true;update.sync();assert.equal(b.visible,true);
  update.suspend(true);update.sync();assert.equal(b.visible,false);
});

test('retired meter creates no recurring wakeup without its actual six nodes',()=>{
  const actual=settings.split('\n').find(s=>s.includes('const cpu=Math.floor(Math.random()*20)'));
  assert.ok(actual);
  let timers=0;const install=new Function('$','setInterval',actual);
  install(()=>null,()=>timers++);assert.equal(timers,0);
  install(()=>({}),()=>timers++);assert.equal(timers,1);
});
