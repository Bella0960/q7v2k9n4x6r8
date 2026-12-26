import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=name=>readFileSync(new URL('../shared/js/'+name,import.meta.url),'utf8');
test('continuous outline uses one closed body and tail path with mirrored sides',()=>{
 const window={};vm.runInNewContext(read('chat-layout-details.js'),{window});
 const d=window.MaoChatLayoutDetails,tail={size:8,y:7,shape:'curve',offset:0};
 const right=d.contourPath(110,40,[9,9,9,9],tail,true,.5),left=d.contourPath(110,40,[9,9,9,9],tail,false,.5);
 for(const p of [right,left]){assert.equal((p.match(/M /g)||[]).length,1);assert.ok(p.endsWith(' Z'));assert.ok(!p.includes('NaN'));assert.match(p,/ C /);}
 assert.notEqual(right,left);
 // Tight, strongly rounded one-line messages still reserve their chosen tail.
 for(const h of [22,26,40])for(const inset of [.5,3.5])for(const mine of [true,false]){
  const short=d.contourPath(52,h,[10,10,10,10],tail,mine,inset);
  assert.match(short,/ C /);assert.ok(short.endsWith(' Z'));assert.doesNotMatch(short,/NaN/);
 }
 assert.notEqual(d.contourPath(110,40,[9,9,9,9],tail,true,3.5),right);
 assert.doesNotMatch(d.contourPath(110,40,[9,9,9,9],{...tail,size:0},true,.5),/ C /);
 for(const w of [24,60,180,260])for(const h of [22,40,100])for(const shape of ['curve','round','triangle'])assert.ok(!d.contourPath(w,h,[36,0,13,1],{...tail,shape},true,2).includes('NaN'));
 const gradient=d.contourGlassStops('#E9F8FC',.4,54);assert.equal(gradient.length,6);assert.ok(gradient.every(x=>x.opacity>0&&x.opacity<1));assert.ok(gradient[0].opacity>gradient[3].opacity);assert.equal(d.importCode(':root {--mao-layout-my-contour-sheen:100;}').myBubbleContourSheen,100);assert.equal(d.importCode(':root {--mao-layout-my-contour-sheen:101;}'),null);
 const css=d.exportCode({myBubbleContourMode:'double',myBubbleContourInnerColor:'#F1DCE6',myBubbleContourOuterWidth:2,partnerBubbleContourGap:3});
 const parsed=d.importCode(css);assert.equal(parsed.myBubbleContourMode,'double');assert.equal(parsed.myBubbleContourInnerColor,'#F1DCE6');assert.equal(parsed.myBubbleContourOuterWidth,2);assert.equal(parsed.partnerBubbleContourGap,3);
 assert.equal(d.importCode(':root {--mao-layout-my-contour-outer-width: 99;}'),null);
});
test('restore current bubble only; saved preset, other role, background and component remain byte-for-byte',()=>{
 const map=new Map(),storage={getItem:k=>map.has(k)?map.get(k):null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
 const window={localStorage:storage,dispatchEvent(){},CustomEvent:class{}};
 vm.runInNewContext(read('chat-bubble-optin.js'),{window});
 const a=window.MaoBubbleStyle;
 const saved='[{"id":"pink","name":"粉色","data":{"myBubbleBg":"#FFEEEE"}}]',other='{"v":1,"vars":{"myBubbleBg":"#123456"}}',legacy={v:1,vars:{myBubbleBg:'#FFEEEE',myBubbleContourMode:'double',bubbleGap:9,messageTimePosition:'side',chatBg:'idb-image:wallpaper',redPacketBg:'#123456'}};
 map.set('beauty_visual_presets_v1',saved);map.set('beauty_chat_other',other);map.set('beauty_chat_global_v1',JSON.stringify(legacy));
 const typed={};for(const side of ['myBubble','partnerBubble'])Object.assign(typed,{[side+'Bg']:'#FFEEEE',[side+'Color']:'#222222',[side+'Opacity']:50,[side+'RadiusTL']:10,[side+'RadiusTR']:10,[side+'RadiusBR']:10,[side+'RadiusBL']:10});
 assert.equal(a.normalizeExtras({myBubbleContourMode:'double',myBubbleContourOuterWidth:5}),null);
 assert.ok(a.apply('global','',typed,{myBubbleContourMode:'double',myBubbleContourInnerColor:'#FFFFFF',myBubbleContourOuterWidth:1,myBubbleContourGap:2}));
 assert.ok(a.restoreInitial('global',''));assert.equal(a.resolve('global',''),null);
 assert.equal(map.get('beauty_visual_presets_v1'),saved);assert.equal(map.get('beauty_chat_other'),other);
 assert.deepEqual(JSON.parse(map.get('beauty_chat_global_v1')).vars,{chatBg:'idb-image:wallpaper',redPacketBg:'#123456'});
});

test('workbench restores exact marketplace scope before clearing appearance, never on failed transition',async()=>{
 const source=readFileSync(new URL('../beauty/beauty.html',import.meta.url),'utf8');const start=source.indexOf('  async function resetVisualScope()'),end=source.indexOf('  // ---- Tab',start);assert.ok(start>0&&end>start);
 const code=source.slice(start,end);
 for(const mode of ['pink','mask','none','fail','switch','local']){
  const target='r1',type=target==='global'?'global':'role',id=type==='global'?'':target,marker=mode==='none'||mode==='local'?null:{v:1,entries:[{type,id,mode:mode==='mask'?'mask':'pink'}]};
  const account=mode==='local'?undefined:{ready:true,accountId:'test'}, calls=[], button={disabled:false};
  const ctx={currentScope:target,resetPending:false,window:{__MAO_ACCOUNT_SCOPE__:account,MaoBubbleStyle:{restoreInitial:(...args)=>{calls.push(['restore',...args]);return true;}}},localStorage:{getItem:()=>marker?JSON.stringify(marker):null},document:{getElementById:()=>button},confirm:()=>true,showToast:m=>calls.push(['toast',m]),loadVisualScope:scope=>calls.push(['load',scope])};
  ctx.resetMarketPackage=async()=>{if(mode==='switch')ctx.currentScope='another';return {stopMarketBuiltin:async(...args)=>{calls.push(['stop',...args]);return mode==='fail'?{ok:false,error:'test failure'}:{ok:true};},switchMarketBubble:async(...args)=>{calls.push(['switch',...args]);return {ok:true};}};};
  vm.createContext(ctx);vm.runInContext(code,ctx);await ctx.resetVisualScope();assert.equal(button.disabled,false);assert.equal(ctx.resetPending,false);
  const actual=calls.filter(x=>x[0]!=='toast');
  if(mode==='fail')assert.deepEqual(actual,[['stop',type,id]]);else if(mode==='switch')assert.deepEqual(actual,[]);else if(mode==='pink')assert.deepEqual(actual,[['stop',type,id],['restore',type,id],['load',target]]);else if(mode==='mask')assert.deepEqual(actual,[['switch',type,id,null],['restore',type,id],['load',target]]);else assert.deepEqual(actual,[['restore',type,id],['load',target]]);
 }
});

test('bulk reset rolls back per-key failures, preserves media/other namespaces, rejects corrupt current data',async()=>{
 const map=new Map(),st={getItem:k=>map.get(k)??null,setItem(k,v){if(k===fault)throw Error('disk');map.set(k,String(v));},removeItem:k=>map.delete(k),[Symbol.iterator]:()=>map.keys()},win={localStorage:st,dispatchEvent(){},CustomEvent:class{}};
 let fault=null;vm.runInNewContext(read('chat-bubble-optin.js'),{window:win});const api=win.MaoBubbleStyle;
 const old=JSON.stringify({v:1,vars:{partnerBubbleBg:'#FFEEEE',chatBg:'idb-image:wallpaper',redPacketBg:'#112233'}});
 for(const k of ['beauty_chat_global_v1','beauty_chat_r1','beauty_chat_r2'])map.set(k,old);
 map.set('beauty_chat_bg_global','data:image/jpeg;base64,abc');map.set('beauty_chat_migrated_v1','1');map.set('beauty_visual_presets_v1','presets');
 const before=[...map];fault='beauty_chat_r2';assert.equal((await api.restoreAllInitial()).ok,false);assert.deepEqual([...map],before);
 fault=null;assert.equal((await api.restoreAllInitial(null,()=>false)).ok,false);assert.deepEqual([...map],before);
 map.set(api.KEY,'bad json');assert.equal((await api.restoreAllInitial()).ok,false);assert.equal(map.get(api.KEY),'bad json');map.delete(api.KEY);
 assert.equal((await api.restoreAllInitial()).ok,true);for(const k of ['beauty_chat_global_v1','beauty_chat_r1','beauty_chat_r2'])assert.deepEqual(JSON.parse(map.get(k)).vars,{chatBg:'idb-image:wallpaper',redPacketBg:'#112233'});
 for(const [k,v] of before.slice(3))assert.equal(map.get(k),v);
});
