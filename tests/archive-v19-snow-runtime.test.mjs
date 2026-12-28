import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../shared/js/archive-v19-text-snow.js',import.meta.url),'utf8');
function fixture({meltSettled=false,withTarget=false}={}){
 let reads=0,clock=0,next=0,off=false;
 const rootListeners={},docListeners={},frames=new Map();
 let drawing=[],arcs;
 const target={isConnected:true,getBoundingClientRect:()=>({left:170,top:20,right:220,bottom:40,width:50,height:20})};
 const canvas={dataset:{},style:{},width:300,height:150,setAttribute(){},getContext(){return {
  setTransform(){},clearRect(){drawing=[];},beginPath(){},
  arc(_x,_y,_r,arcStart){arcs=arcStart===Math.PI;},
  fill(){
   assert.equal(this.fillStyle,'#fff');
   assert.ok(this.globalAlpha>=0&&this.globalAlpha<=1);
   drawing.push({settled:arcs,alpha:this.globalAlpha});
  }
 };}};
 const area={dataset:{},isConnected:true,addEventListener(){},querySelectorAll:()=>withTarget?[target]:[],
 getBoundingClientRect:()=>({left:0,top:0,right:390,bottom:600})};
 const document={hidden:false,querySelector:()=>area,createElement:()=>canvas,
 body:{appendChild(){}},addEventListener:(k,f)=>docListeners[k]=f};
 const window={document,location:{search:'?id=A'},__MAO_ACCOUNT_SCOPE__:{accountId:'acct'},
 localStorage:{getItem(){reads++;return off?'off':'on';}},innerWidth:390,innerHeight:800,devicePixelRatio:2,
 performance:{now:()=>clock},matchMedia:()=>({matches:false,addEventListener(){}}),
 addEventListener:(k,f)=>rootListeners[k]=f,
 requestAnimationFrame:f=>{frames.set(++next,f);return next;},
 cancelAnimationFrame:id=>frames.delete(id)};
 let calls=0;const deterministicMath=Object.create(Math);
 // Initial falling particle intersects the target; all subsequent ones miss.
 deterministicMath.random=()=>{const i=calls++;return i>=7&&i%7===1?.9:.5;};
 runInNewContext(source,{window,URLSearchParams,Math:deterministicMath});
 window.ArchiveV19Snow.mount({area:'#chat',text:'.message',role:'A',meltSettled});
 return {window,canvas,frames,rootListeners,docListeners,get reads(){return reads;},get drawing(){return drawing;},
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

function beginSettled(f){
 for(let t=16;t<=2000;t+=16){
  f.step(t);
  if(f.drawing.some(d=>d.settled))return t;
 }
 assert.fail('the first flake should reach the text and start painting a pile');
}
const pile=f=>f.drawing.find(d=>d.settled);
test('chat retains falling snow; piles hold for 2 seconds and gradually melt over the next 5 seconds',()=>{
 const f=fixture({withTarget:true,meltSettled:true});
 // The initial deposited particle is drawn on the following frame.
 const t=beginSettled(f)-16, initial=pile(f).alpha;
 f.step(t+2000);assert.equal(pile(f).alpha,initial);
 f.step(t+3250);assert.ok(Math.abs(pile(f).alpha/initial-.75)<.000001);
 f.step(t+4500);assert.ok(Math.abs(pile(f).alpha/initial-.5)<.000001);
 f.step(t+6990);assert.ok(pile(f).alpha>0&&pile(f).alpha/initial<.01);
 f.step(t+7000);assert.equal(pile(f),undefined);
 assert.ok(f.drawing.some(d=>!d.settled),'falling flakes are still rendered');
 assert.equal(f.frames.size,1);
 f.window.document.hidden=true;f.docListeners.visibilitychange();
 f.rootListeners['mao:chat-snow-geometry']();
 assert.equal(f.frames.size,0);assert.equal(f.canvas.width,0);
 f.window.document.hidden=false;f.docListeners.visibilitychange();f.step(t+7016);
 assert.equal(f.frames.size,1);assert.equal(pile(f),undefined);
});
test('non-chat snow keeps original settled opacity and ignores scoped chat resize event',()=>{
 const f=fixture({withTarget:true});
 const t=beginSettled(f), initial=pile(f).alpha;
 f.step(t+24000);assert.equal(pile(f).alpha,initial);
 assert.equal(f.rootListeners['mao:chat-snow-geometry'],undefined);
});

test('only chat integrations opt into melting; Journey continues to use the existing settled behavior',()=>{
 const html=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 assert.match(html('chat/v21/r21.html'),/ArchiveV19Snow\.mount\(\{area:'#chatStream'[^\n]+meltSettled:true/);
 assert.match(html('chat/chat/chat-detail.html'),/ArchiveV19Snow\.mount\(\{area:'#chat-messages'[^\n]+meltSettled:true/);
 assert.match(html('chat/date/journey.html'),/ArchiveV19Snow\.mount\(/);
 assert.doesNotMatch(html('chat/date/journey.html'),/meltSettled/);
});
