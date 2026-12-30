import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

test('only the visible image and loaded duplicates join a single scoped media batch', () => {
  const js=fs.readFileSync('shared/js/chat-v21-chat-runtime.js','utf8');
  const views=['same','other','same','same','same'].map(photoAssetId=>({type:'image',photoAssetId}));
  let batch, calls=0;
  const timers=[],frames=[];
  const stream={addEventListener(){},clientHeight:100,getBoundingClientRect:()=>({top:0,bottom:100}),
    children:[1,2,3].map(n=>({
      hasAttribute:()=>true,dataset:{archiveMessage:n},
      getBoundingClientRect:()=>({top:(n-3)*200,bottom:(n-3)*200+90}),
    }))};
  const global={
    setTimeout(fn,ms){return timers.push({fn,ms});},
    requestAnimationFrame(fn){return frames.push(fn);},
    document:{getElementById:()=>stream},chatLoadedRange:()=>({list:views,start:1,end:4}),
    __MAO_V21_R21_STATE__:{page:'chat',messages:{owner:views}}};
  const probe={global,chatMediaPool:null,current:{name:'owner'},resolveStickers(){},resolveChatMedia(list,part){
    calls++;
    assert.equal(list,views);
    batch=Array.from(part,v=>views.indexOf(v));
  }};
  const start=js.indexOf('  function needsChatMedia(');
  const end=js.indexOf('  function resolveChatMedia(',start);
  const windowStart=js.indexOf('  var mediaScrollRoot=',end);
  const windowEnd=js.indexOf('  NS.hydrateLoadedChatMedia=',windowStart);
  vm.runInNewContext(js.slice(start,end)+js.slice(windowStart,windowEnd)+'\nhydrateChatMediaWindow(true);',probe);
  assert.deepEqual(batch,[3,2]);
  // A late layout check must work with either a delayed frame or a delayed
  // timer. The losing callback must never issue a second media batch.
  for(const timerFirst of [true,false]){
    const check=timers.shift();
    assert.equal(check.ms,300);
    check.fn();
    const fallback=timers.shift();
    assert.equal(fallback.ms,150);
    const frame=frames.shift();
    const before=calls;
    const [first,last]=timerFirst?[fallback.fn,frame]:[frame,fallback.fn];
    first();
    assert.equal(calls,before+1);
    assert.deepEqual(batch,[3,2]);
    last();
    assert.equal(calls,before+1);
    if(timerFirst)vm.runInNewContext('hydrateChatMediaWindow(true);',probe);
  }
  probe.chatMediaPool={cache:new Map([['other','data:fixture']]),waiting:new Map()};
  probe.mediaPoolActive=()=>false;
  vm.runInNewContext('hydrateChatMediaWindow(true);',probe);
  assert.deepEqual(batch,[3,2]);
  probe.mediaPoolActive=()=>true;
  vm.runInNewContext('hydrateChatMediaWindow(true);',probe);
  assert.deepEqual(batch,[3,1,2]);
  global.document.hidden=true;
  batch=null;
  vm.runInNewContext('hydrateChatMediaWindow(true);',probe);
  assert.equal(batch,null);
});
