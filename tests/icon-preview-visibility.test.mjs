import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../settings/icon-settings.html',import.meta.url),'utf8');
function state(){
 const app={id:'app_chat'};
 const element=(top=5)=>({isConnected:true,rect:{top,bottom:top+20,left:0,right:20,width:20,height:20},
   style:{backgroundImage:''},dataset:{},getBoundingClientRect(){return this.rect;},replaceChildren(){this.children=[];},appendChild(node){this.children=[node];},children:[]});
 const preview=element(), root=element(0);root.rect={top:0,bottom:100,left:0,right:100,width:100,height:100};
 const refs={app,row:element(),preview,state:{textContent:'待读取'},visible:false,revision:0};
 const pending=[], reads=[], frames=new Map();
 const c=vm.createContext({document:{hidden:false,querySelector:()=>root},
   window:{innerHeight:100,innerWidth:100},APPS:[app],iconRowRefs:{app_chat:refs},
   accountIdentity:()=>'',KEY_PREFIX:'home_icon_img_',
   createDefaultIconSvg:()=>({default:true}),updateVisiblePresetLabel(){},
   requestAnimationFrame(cb){frames.set(1,cb);return 1;},cancelAnimationFrame(id){frames.delete(id);},
   store:{getByKey(key){reads.push(key);return new Promise(resolve=>pending.push(resolve));}}});
 const part=html.slice(html.indexOf('      var previewRoot ='),html.indexOf('      function renderRow(app) {'));
 vm.runInContext(part,c);
 return {c,app,preview,refs,pending,reads,frames};
}
const drain=()=>new Promise(resolve=>setImmediate(resolve));
test('only visible rows read; exit releases image and invalidates delayed reads',async()=>{
 const s=state();
 s.preview.rect.top=120;s.preview.rect.bottom=140;
 s.c.updateIconVisibility(s.app);assert.equal(s.reads.length,0);
 s.preview.rect.top=5;s.preview.rect.bottom=25;
 s.c.updateIconVisibility(s.app);assert.equal(s.reads.length,1);
 s.c.updateIconVisibility(s.app);assert.equal(s.reads.length,1);
 s.pending.shift()('data:image/jpeg;base64,AAAA');await drain();
 assert.match(s.preview.style.backgroundImage,/AAAA/);
 s.preview.rect.top=120;s.preview.rect.bottom=140;
 s.c.updateIconVisibility(s.app);assert.equal(s.preview.style.backgroundImage,'');
 s.preview.rect.top=5;s.preview.rect.bottom=25;
 s.c.updateIconVisibility(s.app);assert.equal(s.reads.length,2);
 s.c.paintIconRow(s.app,'');s.pending.shift()('data:image/jpeg;base64,AAAA');await drain();
 assert.equal(s.preview.style.backgroundImage,'');assert.equal(s.refs.state.textContent,'默认图标');
});
test('suspension drops pending reads and cancels scheduled geometry; resume one frame',async()=>{
 const s=state();
 s.c.updateIconVisibility(s.app);assert.equal(s.reads.length,1);
 s.c.scheduleVisiblePreviews();assert.equal(s.frames.size,1);
 s.c.suspendPreviews();assert.equal(s.frames.size,0);assert.equal(s.preview.style.backgroundImage,'');
 s.pending.shift()('data:image/jpeg;base64,AAAA');await drain();
 assert.equal(s.preview.style.backgroundImage,'');
 s.c.updateIconVisibility(s.app);assert.equal(s.reads.length,1);
 s.c.resumePreviews();s.c.resumePreviews();assert.equal(s.frames.size,1);
 s.frames.get(1)();assert.equal(s.reads.length,2);
});
test('preset name uses presence query and full snapshots stay explicit',()=>{
 const label=html.slice(html.indexOf('      async function updateVisiblePresetLabel()'),html.indexOf('      function renderPresetList()'));
 assert.match(label,/store\.getExistingKeys/);
 assert.doesNotMatch(label,/store\.getByKey|readCurrentIconSnapshot/);
 assert.match(label,/暂不可用/);
 const snapshot=html.slice(html.indexOf('      function readCurrentIconSnapshot()'),html.indexOf('      function restoreIconSnapshot'));
 assert.match(snapshot,/Promise\.all\(APPS\.map/);
 assert.match(snapshot,/iconAsset\(KEY_PREFIX \+ app.id\)/);
 const render=html.slice(html.indexOf('      function renderRow(app)'),html.indexOf('      function readPresetList'));
 assert.doesNotMatch(render,/refreshIconRow\(app\)/);
});
