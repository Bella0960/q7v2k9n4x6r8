import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import vm from 'node:vm';
const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(resolve(root,path),'utf8');
const forum = read('forum/forum.html'), detail = read('forum/forum-detail.html');
const adapter = forum.match(/<script id="forum-viewport-adapter">([\s\S]*?)<\/script>/)[1];
function fixture({vv=true,ro=true,mobile=true}={}) {
  const values=new Map(), attrs=new Set(), frames=new Map(); let seq=0, writes=0, observed=false, observer;
  function target(obj={}) { const handlers={}; return Object.assign(obj,{addEventListener(k,f){(handlers[k]||=[]).push(f)},emit(k){(handlers[k]||[]).forEach(f=>f())}}) }
  const root={clientWidth:390,clientHeight:844,style:{getPropertyValue:k=>values.get(k)||'',setProperty(k,v){writes++;values.set(k,v)},removeProperty(k){values.delete(k)}},hasAttribute:k=>attrs.has(k),setAttribute:k=>attrs.add(k),removeAttribute:k=>attrs.delete(k)};
  const media={matches:mobile};
  const window=target({innerHeight:844,innerWidth:390,matchMedia:()=>media,visualViewport:vv?target({height:844,scale:1}):undefined});
  const document=target({documentElement:root,activeElement:null,hidden:false});
  const context={window,document,requestAnimationFrame:f=>{frames.set(++seq,f);return seq},cancelAnimationFrame:id=>frames.delete(id)};
  if(ro) context.ResizeObserver=class { constructor(f){observer=f} observe(){observed=true} disconnect(){observed=false} };
  vm.runInNewContext(adapter, context);
  function flush(){const current=[...frames.values()];frames.clear();current.forEach(f=>f());}
  return {window,document,root,media,values,attrs,frames,flush,observed:()=>observed,writes:()=>writes,resizeObserver:()=>observer?.()};
}

test('AI forum uses smaller actual layout/visual height, coalesces events, and preserves original keyboard behavior',()=>{
  const f=fixture(), {window:w,document:d,values:v,attrs:a,frames}=f;
  assert.equal(v.get('--forum-viewport-height'),'844px');
  w.innerHeight=700;w.emit('resize');w.visualViewport.emit('resize');f.resizeObserver();
  assert.equal(frames.size,1);f.flush();assert.equal(v.get('--forum-viewport-height'),'700px');
  w.visualViewport.height=650;w.visualViewport.emit('resize');f.flush();assert.equal(v.get('--forum-viewport-height'),'650px');
  d.activeElement={tagName:'INPUT',type:'text'};w.visualViewport.height=405;w.visualViewport.emit('resize');f.flush();
  assert.ok(a.has('data-forum-ime'));assert.equal(v.get('--forum-viewport-height'),'650px','do not move normal shell for keyboard');
  d.activeElement=null;w.visualViewport.height=690;d.emit('focusout');w.visualViewport.emit('resize');f.flush();
  assert.equal(a.has('data-forum-ime'),false);assert.equal(v.get('--forum-viewport-height'),'690px');
  w.visualViewport.scale=1.2;w.visualViewport.height=400;w.visualViewport.emit('resize');f.flush();assert.equal(v.get('--forum-viewport-height'),'690px','pinch is not keyboard');
});
test('no observer, queued paint or viewport writes in hidden and pagehide states; resume once',()=>{
  const f=fixture(), {window:w,document:d,values:v,frames}=f;
  w.emit('resize');assert.equal(frames.size,1);d.hidden=true;d.emit('visibilitychange');assert.equal(frames.size,0);assert.equal(f.observed(),false);
  const writes=f.writes();w.innerHeight=680;w.emit('resize');w.visualViewport.emit('resize');d.emit('focusout');f.resizeObserver();f.flush();
  assert.equal(frames.size,0);assert.equal(f.writes(),writes);
  d.hidden=false;d.emit('visibilitychange');assert.equal(f.observed(),true);assert.equal(frames.size,1);f.flush();assert.equal(v.get('--forum-viewport-height'),'680px');
  w.emit('pagehide');w.emit('resize');d.emit('visibilitychange');f.resizeObserver();assert.equal(frames.size,0);assert.equal(f.observed(),false);
  w.emit('pageshow');assert.equal(frames.size,1);assert.equal(f.observed(),true);f.flush();assert.equal(frames.size,0);
});
test('old engines without VisualViewport or ResizeObserver and short desktop fallback remain bounded',()=>{
  const f=fixture({vv:false,ro:false});f.window.innerHeight=550;f.window.emit('resize');f.flush();assert.equal(f.values.get('--forum-viewport-height'),'550px');
  f.window.innerHeight=582;f.root.clientHeight=560;f.document.emit('DOMContentLoaded');f.flush();assert.equal(f.values.get('--forum-viewport-height'),'560px');assert.ok(f.attrs.has('data-forum-no-visual-viewport'));
  f.document.hidden=true;f.document.emit('visibilitychange');f.window.emit('resize');assert.equal(f.frames.size,0);
  const desktop=fixture({mobile:false});desktop.window.innerHeight=540;desktop.window.emit('resize');desktop.flush();assert.equal(desktop.values.get('--forum-layout-height'),'540px');assert.equal(desktop.values.has('--forum-viewport-height'),false);
});
test('keep original four-tab markup and scope only the original home indicator geometry',()=>{
  const nav=forum.match(/<nav class="bottom-nav"[\s\S]*?<\/nav>/)[0];
  assert.deepEqual([...nav.matchAll(/<span>([^<]+)<\/span>/g)].map(x=>x[1]),['讨论','发现','消息','我的']);
  for(const html of [forum,detail]) {
    const css=html.match(/<style id="forum-home-indicator-clearance">([\s\S]*?)<\/style>/)[1];
    assert.match(css,/--mao-home-bar-bottom:calc\(-11px \+ env\(safe-area-inset-bottom,0px\)\)/);
    assert.match(css,/--mao-home-bar-hit-bottom:calc\(2px \+ env\(safe-area-inset-bottom,0px\)\)/);
    assert.doesNotMatch(html,/forum-appearance\.js|real-community\.html|\/api\/community\//);
  }
  assert.match(forum,/padding-bottom:calc\(16px \+ env\(safe-area-inset-bottom,0px\)\)!important/);
  assert.match(forum,/height:var\(--forum-viewport-height,var\(--forum-layout-height,100vh\)\)!important/);
  assert.match(detail,/class="comment-bar"/); assert.match(detail,/replyTo\(/);
  assert.match(read('tutorial/tutorial-v19-guide-v4.html'),/beta-ai-forum-bottom-clearance/);
});
test('fresh build keeps AI forum and never introduces the shelved real forum pages or API',()=>{
  for(const file of ['forum/forum.html','forum/forum-detail.html'])assert.ok(existsSync(resolve(root,'dist',file)));
  const pages=JSON.parse(read('dist/pwa-pages.json'));
  assert.ok(pages.includes('forum/forum.html')); assert.ok(pages.includes('forum/forum-detail.html'));
  assert.equal(pages.some(p=>/real-community|real-forum/.test(p)),false);
  for(const file of ['worker.js','worker-app.js'])assert.doesNotMatch(read(file),/\/api\/(admin\/)?community\//);
});
