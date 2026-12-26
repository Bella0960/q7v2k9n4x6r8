import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../shared/js/safe-area.js',import.meta.url),'utf8');
function harness(source,{hasViewport=true,touch=true,top=0,bottom=0}={}) {
  const values=new Map(), handlers={},vvHandlers={},frames=[],timers=[];
  const counts={probes:0,reads:0,writes:0};
  const root={style:{setProperty(k,v){counts.writes++;values.set(k,v)}},
    appendChild(e){e.parentNode=this;counts.probes++},removeChild(e){e.parentNode=null}};
  const doc={documentElement:root,activeElement:null,createElement(){return {style:{},setAttribute(){}}}};
  const env={top,bottom},navigator={maxTouchPoints:touch?5:0};
  const vv={height:844,scale:1,addEventListener(k,fn){vvHandlers[k]=fn}};
  const win={innerWidth:390,innerHeight:844,visualViewport:hasViewport?vv:undefined,
    addEventListener(k,fn){handlers[k]=fn},matchMedia(){return {matches:touch}},
    getComputedStyle(){counts.reads++;return {getPropertyValue:k=>env[k==='padding-top'?'top':'bottom']+'px'}},
    requestAnimationFrame(fn){frames.push(fn)},setTimeout(fn){timers.push(fn);return timers.length},
    clearTimeout(){},};
  const start=new Function('window','document','navigator','setTimeout',source);
  start(win,doc,navigator,win.setTimeout);
  return {values,counts,win,vv,doc,env,
    resize(){handlers.resize?.();if(hasViewport)vvHandlers.resize?.()},
    flush(){while(frames.length)frames.shift()();},
    reset(){for(const k in counts)counts[k]=0},
    height(){return values.get('--mao-viewport-height')},
    focus(){doc.activeElement={shadowRoot:{activeElement:{tagName:'INPUT',type:'text'}}}},
    blur(){doc.activeElement=null}
  };
}

test('safe-area initialization remains synchronous; resize bursts have one probe per frame',()=>{
  const h=harness(source);
  assert.equal(h.height(),'844px');
  assert.equal(h.values.get('--mao-safe-bottom'),'26px');
  assert.equal(h.values.get('--mao-safe-top'),'0px');
  h.reset();
  for(let i=0;i<40;i++)h.resize();
  assert.deepEqual(h.counts,{probes:0,reads:0,writes:0});
  h.flush();
  assert.deepEqual(h.counts,{probes:1,reads:1,writes:0});
  h.env.top=44;h.env.bottom=34;h.resize();h.flush();
  assert.equal(h.values.get('--mao-safe-bottom'),'34px');
  assert.equal(h.values.get('--mao-safe-top'),'44px');
});
test('toolbar updates, keyboard with partial shrink, layout viewport shrink and pinch zoom',()=>{
  const h=harness(source);
  h.vv.height=710;h.resize();h.flush();assert.equal(h.height(),'710px');
  h.vv.height=844;h.resize();h.flush();
  h.focus();h.vv.height=664;h.resize();h.flush();assert.equal(h.height(),'844px');
  h.win.innerHeight=664;h.resize();h.flush();assert.equal(h.height(),'844px');
  h.vv.height=500;h.resize();h.flush();assert.equal(h.height(),'844px');
  h.blur();h.win.innerHeight=844;h.vv.height=844;h.resize();h.flush();assert.equal(h.height(),'844px');
  h.vv.scale=1.5;h.vv.height=550;h.resize();h.flush();assert.equal(h.height(),'844px');
  h.vv.scale=1;h.win.innerWidth=844;h.win.innerHeight=390;h.vv.height=390;h.resize();h.flush();assert.equal(h.height(),'390px');
});
test('old engine without visualViewport, and fine-pointer device',()=>{
  const h=harness(source,{hasViewport:false});
  assert.equal(h.height(),'844px');h.focus();h.win.innerHeight=650;h.resize();h.flush();assert.equal(h.height(),'844px');
  h.blur();h.win.innerHeight=900;h.resize();h.flush();assert.equal(h.height(),'900px');
  const d=harness(source,{touch:false});d.focus();d.vv.height=700;d.resize();d.flush();
  assert.equal(d.values.get('--mao-safe-bottom'),'0px');assert.equal(d.height(),'700px');
});
