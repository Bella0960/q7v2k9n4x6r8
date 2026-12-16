import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../shared/js/archive-v19-text-snow.js',import.meta.url),'utf8');
function fixture(){
 let reads=0,clock=0,next=0,off=false;
 const rootListeners={},docListeners={},frames=new Map();
 const canvas={dataset:{},style:{},width:300,height:150,setAttribute(){},getContext(){return {
  setTransform(){},clearRect(){},beginPath(){},arc(){},fill(){}
 };}};
 const area={dataset:{},isConnected:true,addEventListener(){},querySelectorAll:()=>[],
 getBoundingClientRect:()=>({left:0,top:0,right:390,bottom:600})};
 const document={hidden:false,querySelector:()=>area,createElement:()=>canvas,
 body:{appendChild(){}},addEventListener:(k,f)=>docListeners[k]=f};
 const window={document,location:{search:'?id=A'},__MAO_ACCOUNT_SCOPE__:{accountId:'acct'},
 localStorage:{getItem(){reads++;return off?'off':'on';}},innerWidth:390,innerHeight:800,devicePixelRatio:2,
 performance:{now:()=>clock},matchMedia:()=>({matches:false,addEventListener(){}}),
 addEventListener:(k,f)=>rootListeners[k]=f,
 requestAnimationFrame:f=>{frames.set(++next,f);return next;},
 cancelAnimationFrame:id=>frames.delete(id)};
 runInNewContext(source,{window,URLSearchParams});
 window.ArchiveV19Snow.mount({area:'#chat',text:'.message',role:'A'});
 return {window,canvas,frames,rootListeners,docListeners,get reads(){return reads;},
  setOff:()=>{off=true;},step(t){clock=t;const queued=[...frames.values()];frames.clear();queued.forEach(f=>f(t));}};
}
test('snow samples synchronous storage on a bounded cadence, and maintains exactly one frame loop',()=>{
 const f=fixture();
 for(let t=16;t<=960;t+=16)f.step(t);
 assert.ok(f.reads<=11, 'not every frame');
 assert.equal(f.frames.size,1);
 assert.equal(f.canvas.width,780);
 assert.equal(f.canvas.height,1200);
 f.setOff();f.rootListeners.storage({key:'archive_v19_text_snow:acct:A'});
 assert.equal(f.frames.size,0);assert.equal(f.canvas.width,0);assert.equal(f.canvas.height,0);
});
test('pagehide releases bitmap and prevents restart until pageshow, including bfcache',()=>{
 const f=fixture();f.step(16);
 f.rootListeners.pagehide();assert.equal(f.frames.size,0);assert.equal(f.canvas.width,0);
 f.rootListeners.resize();f.rootListeners.storage({key:null});assert.equal(f.frames.size,0);
 f.rootListeners.pageshow();assert.equal(f.frames.size,1);f.step(32);
 assert.equal(f.canvas.width,780);assert.equal(f.canvas.height,1200);
 f.window.document.hidden=true;f.docListeners.visibilitychange();assert.equal(f.canvas.width,0);
});
