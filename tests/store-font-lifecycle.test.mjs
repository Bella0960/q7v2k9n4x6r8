import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../theme-store/font-preview.js',import.meta.url),'utf8');
const page=readFileSync(new URL('../theme-store/theme-store.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../theme-store/storefront.css',import.meta.url),'utf8');
function fixture(){
 const root={getBoundingClientRect:()=>({top:0,bottom:100,left:0,right:100}),addEventListener(){},removeEventListener(){},querySelectorAll:()=>els};
 const make=(id,top)=>({isConnected:true,dataset:{fontSpecimen:id},top,style:{removeProperty(){this.fontFamily='';}},getBoundingClientRect(){return{top:this.top,bottom:this.top+20,left:0,right:20,width:20,height:20}}});
 const els=[make('visible',10),make('hidden',120)], reads=[],added=[],deleted=[],revoked=[],pending=[];
 let id=0,frame=null,allowed=true;
 const d={hidden:false,fonts:{add:f=>added.push(f),delete:f=>deleted.push(f)}};
 const g={innerWidth:100,innerHeight:100,addEventListener(){},removeEventListener(){},requestAnimationFrame(cb){frame=cb;return 1},cancelAnimationFrame(){frame=null},
  URL:{createObjectURL(){return 'blob:'+ ++id},revokeObjectURL(u){revoked.push(u)}},FontFace:class{load(){return new Promise(resolve=>pending.push(()=>resolve(this)));}}};
 vm.runInNewContext(source,{window:g,document:d,AbortController});
 const ctl=g.MaoStoreFontPreview.create(root,async key=>{reads.push(key);return {type:'file',blob:{}};},()=>allowed);
 return {ctl,els,reads,added,deleted,revoked,pending,d,setAllowed:x=>allowed=x,frame(){const f=frame;frame=null;f?.();}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('font preview only acquires visible specimen and releases hidden faces',async()=>{
 const f=fixture();f.ctl.bind();f.frame();await flush();
 assert.deepEqual(f.reads,['visible']);f.pending.shift()();await flush();
 assert.equal(f.added.length,1);assert.equal(f.revoked.length,1);
 f.ctl.stop();assert.equal(f.deleted.length,1);assert.equal(f.els[0].style.fontFamily,'');
 f.d.hidden=true;f.ctl.bind();f.frame();await flush();assert.equal(f.reads.length,1);
});
test('late decode after leaving cannot register a font',async()=>{
 const f=fixture();f.ctl.bind();f.frame();await flush();
 f.ctl.stop();assert.deepEqual(f.revoked,['blob:1']);f.pending.shift()();await flush();
 assert.equal(f.added.length,0);
});
test('catalog counts by key and metadata only on explicit font/mine; no repeat float animation',()=>{
 const catalog=page.slice(page.indexOf('    function loadFonts(){'),page.indexOf('    function activeFontId()'));
 assert.match(catalog,/category==='fonts'\|\|category==='mine'/);
 assert.match(catalog,/store\.openCursor\(\):store\.count\(\)/);
 assert.doesNotMatch(catalog,/getAll|next.push\(r\)/);
 assert.match(page,/function suspendStore\(\).*fontPreview.stop/);
 assert.doesNotMatch(css,/animation:sf-float[^;}]*infinite/);
 assert.match(css,/sf-motion-hidden .sf-feature-scene\{animation:none!important/);
});
