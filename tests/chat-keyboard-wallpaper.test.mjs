import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../chat/chat/chat-detail.html',import.meta.url),'utf8');
const source=html.match(/<script id="mao-chat-keyboard-controller">([\s\S]*?)<\/script>/)[1];
function fixture(preset='default',matches=true){
  function events(target={}){
    const map=new Map();
    target.addEventListener=(k,f)=>{if(!map.has(k))map.set(k,new Set());map.get(k).add(f)};
    target.removeEventListener=(k,f)=>map.get(k)?.delete(f);
    target.fire=k=>[...(map.get(k)||[])].forEach(f=>f());
    target.count=k=>map.get(k)?.size||0;
    return target;
  }
  const attrs=new Map([['data-chat-theme-preset',preset]]),css=new Map();
  const shell={dataset:{},style:{setProperty:(k,v)=>css.set(k,v),removeProperty:k=>css.delete(k)},
    getAttribute:k=>attrs.get(k)||null,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),
    getBoundingClientRect:()=>({height:800})};
  const input={},viewport=events({width:390,height:800,scale:1,offsetTop:0,offsetLeft:0});
  const document=events({activeElement:null,querySelector:()=>shell,getElementById:()=>input});
  const frames=new Map();let serial=0;
  const window=events({visualViewport:viewport,matchMedia:()=>({matches}),
    getComputedStyle:()=>({backgroundImage:'url("fixture.png")',backgroundSize:'cover',backgroundPosition:'center',backgroundRepeat:'no-repeat'}),
    requestAnimationFrame:f=>{frames.set(++serial,f);return serial},cancelAnimationFrame:id=>frames.delete(id)});
  runInNewContext(source,{window,document});
  function step(){const queue=[...frames.values()];frames.clear();queue.forEach(f=>f());}
  function resize(height){viewport.height=height;viewport.fire('resize');step();}
  function focus(){document.activeElement=input;document.fire('focusin');step();}
  return {attrs,css,window,document,viewport,frames,step,resize,focus};
}
test('keyboard shrinks composer viewport but keeps resting wallpaper height until fully closed',()=>{
  const f=fixture();f.focus();f.viewport.offsetTop=25;f.resize(480);
  assert.equal(f.attrs.get('data-mao-keyboard'),'open');
  assert.equal(f.css.get('--mao-keyboard-height'),'480px');
  assert.equal(f.css.get('--mao-keyboard-top'),'25px');
  assert.equal(f.css.get('--mao-wallpaper-rest-height'),'800px');
  assert.equal(f.css.get('--mao-keyboard-shell-image'),'url("fixture.png")');
  f.resize(440);assert.equal(f.css.get('--mao-wallpaper-rest-height'),'800px');
  f.document.activeElement=null;f.document.fire('focusout');f.step();assert.equal(f.attrs.get('data-mao-keyboard'),'open');
  f.resize(800);assert.equal(f.attrs.has('data-mao-keyboard'),false);assert.equal(f.css.size,0);
});
test('iMessage reuses its existing wallpaper layer; ordinary chrome/zoom/wide desktop do not trigger',()=>{
  const f=fixture('imessage');f.focus();f.resize(740);assert.equal(f.attrs.has('data-mao-keyboard'),false);
  f.resize(420);assert.equal(f.attrs.get('data-mao-keyboard'),'open');
  assert.equal(f.attrs.has('data-mao-keyboard-shell-wallpaper'),false);
  f.viewport.scale=1.5;f.viewport.fire('resize');f.step();assert.equal(f.attrs.has('data-mao-keyboard'),false);
  const d=fixture('default',false);d.focus();d.resize(400);assert.equal(d.css.size,0);
});
test('rotation invalidates stale reference and pagehide/pageshow do not duplicate viewport listeners',()=>{
  const f=fixture();f.focus();f.resize(430);f.viewport.width=800;f.resize(380);
  assert.equal(f.css.size,0);
  f.window.fire('pagehide');assert.equal(f.viewport.count('resize'),0);
  f.viewport.fire('resize');assert.equal(f.frames.size,0);
  f.document.activeElement=null;f.viewport.height=600;f.window.fire('pageshow');f.step();
  f.window.fire('pageshow');f.step();assert.equal(f.viewport.count('resize'),1);
  f.focus();f.resize(320);assert.equal(f.css.get('--mao-wallpaper-rest-height'),'800px');
});
test('viewport override and stable iMessage layer are active only under the keyboard marker',()=>{
  assert.match(html,/\.phone-mockup\[data-mao-keyboard="open"\]\s*\{[\s\S]*?height: var\(--mao-keyboard-height\)/);
  assert.match(html,/\[data-mao-keyboard="open"\]\[data-chat-theme-preset="imessage"\]::before\s*\{[\s\S]*?height: var\(--mao-wallpaper-rest-height\)/);
});

test('incremental keyboard animation does not ratchet the resting height downward',()=>{
  const f=fixture();f.focus();
  for(let h=780;h>=460;h-=20)f.resize(h);
  assert.equal(f.attrs.get('data-mao-keyboard'),'open');
  assert.equal(f.css.get('--mao-wallpaper-rest-height'),'800px');
  assert.equal(f.css.get('--mao-keyboard-height'),'460px');
});
