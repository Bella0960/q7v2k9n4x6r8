import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../chat/date/date.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('/* ===== V19-V5 动态落雪引擎'),html.indexOf('</script>',html.indexOf('/* ===== V19-V5 动态落雪引擎')));
function fixture(script=source) {
  let time=0,id=0,draws=[],count=0,hidden=false;
  const queued=new Map(), rootListeners={}, docListeners={};
  const bounds=(top,bottom)=>({top,bottom,left:0,right:390,width:390,height:bottom-top});
  let row={classList:{contains:()=>true},getBoundingClientRect:()=>bounds(20,40)};
  const story={children:[row],getBoundingClientRect:()=>bounds(0,600),addEventListener(){}};
  const composer={getBoundingClientRect:()=>bounds(550,600)};
  const page={clientWidth:390,clientHeight:600,classList:{contains:()=>false},getBoundingClientRect:()=>bounds(0,600),addEventListener(){}};
  const ctx={globalAlpha:1,clearRect(){draws=[];count++},beginPath(){},arc(x,y,r,a){if(a===Math.PI)draws.push({x,y,r,alpha:this.globalAlpha})},fill(){}};
  const canvas={width:300,height:150,getContext:()=>ctx};
  const window={__dateRoleSnow:{get:()=>true,key:()=>''},addEventListener(k,f){rootListeners[k]=f}};
  const document={get hidden(){return hidden},querySelector:()=>page,getElementById:k=>({story,dateForm:composer,snowCanvas:canvas}[k]),addEventListener(k,f){docListeners[k]=f}};
  const math=Object.create(Math);math.random=()=>.5;
  runInNewContext(script,{document,window,localStorage:{getItem:()=>null},matchMedia:()=>({matches:false,addEventListener(){}}),Math:math,performance:{now:()=>time},requestAnimationFrame:f=>{queued.set(++id,f);return id},cancelAnimationFrame:i=>queued.delete(i),MutationObserver:class{observe(){}},ResizeObserver:class{observe(){}}});
  function step(delta=34){time+=delta;const frames=[...queued.values()];queued.clear();frames.forEach(f=>f(time));return draws;}
  return {step,canvas,queued,rootListeners,docListeners,get draws(){return draws},get count(){return count},setHidden:v=>{hidden=v},stopSpawning(){let n=0;math.random=()=>n++%6===0?-1:.5}};
}
test('date piles retain for 2s, then visibly fade and disappear by 7s',()=>{
  const f=fixture();let initial;
  for(let i=0;i<500&&!initial;i++){initial=f.step()[0];}
  assert.ok(initial,'real engine deposits a pile');
  f.stopSpawning();
  const same=p=>p.x===initial.x&&p.y===initial.y&&p.r===initial.r;
  const full=f.step(1000).find(same);assert.ok(full);assert.equal(full.alpha,initial.alpha);
  const fading=f.step(3500).find(same);assert.ok(fading);assert.ok(fading.alpha>0&&fading.alpha<initial.alpha);
  assert.equal(f.step(3000).some(same),false);
});
test('date hidden and pagehide discard backing bitmap and cancel all frames until resume',()=>{
  const f=fixture();assert.equal(f.queued.size,1);
  for(let i=0;i<10;i++)f.step();
  assert.equal(f.canvas.width,390);assert.equal(f.canvas.height,600);
  f.setHidden(true);f.docListeners.visibilitychange();
  assert.deepEqual([f.canvas.width,f.canvas.height,f.queued.size],[0,0,0]);
  const n=f.count;f.step(2000);assert.equal(f.count,n);
  f.setHidden(false);f.docListeners.visibilitychange();assert.deepEqual([f.canvas.width,f.canvas.height,f.queued.size],[390,600,1]);
  f.rootListeners.pagehide();assert.deepEqual([f.canvas.width,f.canvas.height,f.queued.size],[0,0,0]);
  f.rootListeners.resize();assert.equal(f.queued.size,0);
  f.rootListeners.pageshow();assert.deepEqual([f.canvas.width,f.canvas.height,f.queued.size],[390,600,1]);
});
