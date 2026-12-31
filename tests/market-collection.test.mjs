import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const source=readFileSync(new URL('../theme-store/collection-store.js',import.meta.url),'utf8');
const beauty=readFileSync(new URL('../shared/js/chat-beauty.js',import.meta.url),'utf8');
const desktopSource=readFileSync(new URL('../shared/js/theme-package-desktop-assets.js',import.meta.url),'utf8');
const bubbleSource=readFileSync(new URL('../shared/js/chat-bubble-optin.js',import.meta.url),'utf8');
function setup(options={}){
 const disk=new Map(),rawPictures=new Map(),otherDisk=new Map(),otherPictures=new Map();
 let failKey='',failImages=false,failImageOnce='',beforeTx=null,afterTx=null,writeHook=null;
 const account={ready:true,role:'user',accountId:'MAO-AAAAAAAAAAAA'},activeDisk=()=>account.accountId==='MAO-AAAAAAAAAAAA'?disk:otherDisk,activePictures=()=>account.accountId==='MAO-AAAAAAAAAAAA'?rawPictures:otherPictures;
 disk.set('ai_custom_characters',JSON.stringify([{id:'A',name:'角色甲'},{id:'B',name:'角色乙'}]));
 const storage={getItem:k=>activeDisk().get(k)??null,setItem(k,v){writeHook?.(k,v);if(k===failKey)throw Error('quota');activeDisk().set(k,String(v));},removeItem(k){writeHook?.(k,null);if(k===failKey)throw Error('quota');activeDisk().delete(k);},key:i=>[...activeDisk().keys()][i],get length(){return activeDisk().size;}};
 function getImage(k){const v=activePictures().get(k);return typeof v==='string'?v:v?.dataUrl||'';}
 const pictures={get:k=>getImage(k)||undefined,set:(k,v)=>activePictures().set(k,v),delete:k=>activePictures().delete(k)};
 function checkFail(k){if(failImages||k===failImageOnce){failImageOnce='';throw Error('IDB failure');}}
 // The real desktop CAS adapter runs against a transactional fake IDB. Staged
 // writes commit only on completed transactions; an abort preserves every row.
 function fakeDB(backing){
  return {objectStoreNames:{contains:()=>true},close(){},transaction(name,mode){
   assert.equal(name,'wallpapers');beforeTx?.(mode);
   const temp=new Map(backing),written=new Set(),tx={error:null},queue=[];
   let running=false,aborted=false,finished=false;
   function finish(){if(finished)return;finished=true;if(aborted){tx.onabort?.();return;}if(mode==='readwrite'){for(const k of written){if(temp.has(k))backing.set(k,temp.get(k));else backing.delete(k);}}afterTx?.(mode);tx.oncomplete?.();}
   function pump(){if(running||finished)return;running=true;setImmediate(()=>{running=false;if(aborted||!queue.length){finish();return;}const [r,fn]=queue.shift();try{r.result=fn();r.onsuccess?.();}catch(e){r.error=e;tx.error=e;r.onerror?.();aborted=true;}pump();});}
   function schedule(fn){const r={};queue.push([r,fn]);pump();return r;}
   tx.abort=()=>{aborted=true;pump();};
   tx.objectStore=()=>({get:k=>schedule(()=>structuredClone(temp.get(k))),put:(v,k)=>schedule(()=>{checkFail(k);temp.set(k,structuredClone(v));written.add(k);}),delete:k=>schedule(()=>{checkFail(k);temp.delete(k);written.add(k);})});
   return tx;
  }};
 }
 const appIds=['app_chat','app_shop','app_music','app_worldbook','app_theme_store','app_theme_studio','app_envelope','app_beauty','app_admin_center'];
 const window={__MAO_ACCOUNT_SCOPE__:account,location:{href:'https://fixture.test/theme-store/theme-store.html',origin:'https://fixture.test'},URL,fetch:async()=>({ok:true,text:async()=>'<html>fixture</html>'}),DOMParser:class{parseFromString(){return{querySelectorAll:()=>appIds.map(id=>({getAttribute:k=>id,querySelector:()=>({textContent:id})}))};}},localStorage:storage,crypto:webcrypto,dispatchEvent(){},addEventListener(){},indexedDB:{open(){const backing=activePictures(),r={};setImmediate(()=>{r.result=fakeDB(backing);r.onsuccess?.();});return r;}},MAOMAOWallpaperStore:{key:'home_custom_wallpaper',get:async()=>getImage('home_custom_wallpaper'),getByKey:async k=>getImage(k),saveByKey:async(k,v,opts)=>{assert.equal(opts.requireIDB,true);checkFail(k);pictures.set(k,v);return true;},clear:async()=>pictures.delete('home_custom_wallpaper'),removeByKey:async k=>pictures.delete(k)}};
 const ctx={window,localStorage:storage,document:{},console,CustomEvent:class{},setTimeout,URL};
 vm.runInNewContext(beauty,ctx);if(options.typed)vm.runInNewContext(bubbleSource,ctx);vm.runInNewContext(desktopSource,ctx);vm.runInNewContext(source,ctx);
 return {model:window.MAOMAOMarketCollection,beauty:window.ChatBeauty,bubble:window.MaoBubbleStyle,disk,pictures,rawPictures,otherDisk,otherPictures,account,
  setFailure:key=>{failKey=key;},imageFailure:()=>{failImages=true;},imageFailureOnce:key=>{failImageOnce=key;},beforeTransaction:fn=>{beforeTx=fn;},afterTransaction:fn=>{afterTx=fn;},onLocalWrite:fn=>{writeHook=fn;}};
}
test('preview/capture never copies real covers, avatars, chat history or backgrounds',async()=>{
 const x=setup();x.disk.set('chat_history_A','private');x.beauty.save('A',{chatBg:'secret',avatarSize:71,myBubbleBg:'#444'});
 const data=await x.model.capture(['bubbles'],'A');assert.equal(data.bubbles.vars.myBubbleBg,'#444');assert.ok(!('chatBg'in data.bubbles.vars));assert.ok(!('avatarSize'in data.bubbles.vars));assert.equal(x.disk.get('chat_history_A'),'private');
});
test('wallpapers persist only through existing indexed storage, metadata holds references',async()=>{
 const x=setup();x.pictures.set('home_custom_wallpaper','data:image/png;base64,AAAA');const item=await x.model.saveOutfit('周末',['wallpaper']);assert.equal(typeof item.data.wallpaper.key,'string');assert.ok(!x.disk.get('maomao_market_collection_v1').includes('base64'));assert.equal(x.pictures.get(item.data.wallpaper.key),'data:image/png;base64,AAAA');
});
test('selected bubble application leaves archived page theme, layout, backgrounds, and role B untouched',async()=>{
 const x=setup();x.beauty.save('A',{myBubbleBg:'#444',chatBg:'A'});x.beauty.save('B',{myBubbleBg:'#777',chatBg:'B'});x.disk.set('ds_layout_v14','original');const item=await x.model.saveOutfit('A气泡',['theme','bubbles'],'A');x.disk.set('maomao_chat_theme_preset','wechat');x.beauty.save('A',{myBubbleBg:'#999'});const b=x.disk.get('beauty_chat_B');await x.model.applyOutfit(item,['bubbles']);assert.equal(x.beauty.getThemePreset(),'default');assert.equal(x.disk.get('maomao_chat_theme_preset'),'wechat');assert.equal(x.beauty.resolve('A').myBubbleBg,'#444');assert.equal(x.beauty.resolve('A').chatBg,'A');assert.equal(x.disk.get('beauty_chat_B'),b);assert.equal(x.disk.get('ds_layout_v14'),'original');
});
test('failed apply restores exact sparse role configuration and prior theme',async()=>{
 const x=setup();x.disk.set('maomao_chat_theme_preset','wechat');x.beauty.save('A',{myBubbleBg:'#333'});const item=await x.model.saveOutfit('rollback',['theme','bubbles','wallpaper'],'A');x.disk.set('maomao_chat_theme_preset','qq');x.beauty.save('A',{myBubbleBg:'#999',chatBg:'isolated'});const role=x.disk.get('beauty_chat_A');item.data.wallpaper={key:'missing'};await assert.rejects(x.model.applyOutfit(item,item.scopes));assert.equal(x.disk.get('beauty_chat_A'),role);assert.equal(x.beauty.getThemePreset(),'default');assert.equal(x.disk.get('maomao_chat_theme_preset'),'qq');
});
test('metadata storage failure is surfaced without success or overwriting old collection',async()=>{
 const x=setup();x.model.favorite('wechat');const before=x.disk.get('maomao_market_collection_v1');x.setFailure('maomao_market_collection_v1');await assert.rejects(x.model.saveOutfit('cannot save',['theme']));assert.equal(x.disk.get('maomao_market_collection_v1'),before);
});
test('upload failure preserves existing creations and active wallpaper',async()=>{
 const x=setup();x.pictures.set('home_custom_wallpaper','data:image/png;base64,OLD');x.imageFailure();await assert.rejects(x.model.addCreation('new','data:image/png;base64,NEW'));assert.equal(x.model.read().creations.length,0);assert.equal(x.pictures.get('home_custom_wallpaper'),'data:image/png;base64,OLD');
});
test('rename and delete never change active appearance; favorites survive reload',async()=>{
 const x=setup();const item=await x.model.saveOutfit('old',['theme']);x.model.rename('outfits',item.id,'new');assert.equal(x.model.read().outfits[0].name,'new');x.model.favorite('wechat');assert.ok(x.model.read().favorites.includes('wechat'));x.model.remove('outfits',item.id);assert.equal(x.model.read().outfits.length,0);assert.equal(x.beauty.getThemePreset(),'default');
});
test('corrupt collection and invalid scope are rejected without destructive replacement',async()=>{
 const x=setup();x.disk.set('maomao_market_collection_v1','broken');assert.throws(()=>x.model.favorite('qq'));assert.equal(x.disk.get('maomao_market_collection_v1'),'broken');await assert.rejects(x.model.saveOutfit('x',['chat_history_A']));
});
test('Archive V19 storefront keeps PWA assets and archives retired page themes',()=>{
 const page=readFileSync(new URL('../theme-store/theme-store.html',import.meta.url),'utf8');
 const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
 // The deployed v158 SW has a release-stamped asset path and v311 cache. Never
 // transplant the old v235 shell merely to satisfy a stale branch contract.
 assert.ok(Number(sw.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)'/m)?.[1]||0)>=312,'preserve R74 cache upgrade without reverting the published baseline');
 assert.match(sw,/BUILD_RELEASE = '__MAOMAO_BUILD_RELEASE__'/,'release stamp remains functional');
 assert.match(sw,/cacheableStaticAsset/,'existing MIME and release asset guard retained');
 assert.ok(sw.includes('./theme-store/theme-store.html'),'original theme entry retained');
 for(const name of ['market-expansion.js','collection-store.js','preview-scene.js','storefront.js',
                   'market-expansion.css','preview-scene.css','storefront.css']){
   assert.ok(page.includes('./'+name+'?v='),'versioned marketplace asset linked: '+name);
   readFileSync(new URL('../theme-store/'+name,import.meta.url),'utf8');
 }
  const activeThemes=page.match(/var defaultThemes=\[([\s\S]*?)\];/)?.[1]||'';
  assert.ok(activeThemes.includes("id:'default'"),'Archive V19 remains the active chat theme');
  assert.ok(activeThemes.includes("name:'Archive V19'"));
  assert.equal((activeThemes.match(/\{id:/g)||[]).length,1,'only one active page theme is published');
  assert.doesNotMatch(activeThemes,/id:'(?:wechat|imessage|qq|silver-butterfly|atmosphere)'/,'retired page themes stay archived');
  assert.ok(page.includes('历史主题和素材保留归档'),'legacy choices remain documented as archived');
});
test('outfit editing can narrow scope or explicitly recapture without duplicating or applying it',async()=>{
 const x=setup();const item=await x.model.saveOutfit('first',['theme','list']);x.disk.set('maomao_chat_theme_preset','wechat');await x.model.editOutfit(item.id,'renamed',['theme'],'global',false);assert.equal(x.model.read().outfits[0].data.theme,'default');await x.model.editOutfit(item.id,'updated',['theme','list'],'global',true);assert.equal(x.model.read().outfits.length,1);assert.equal(x.model.read().outfits[0].data.theme,'default');assert.equal(x.beauty.getThemePreset(),'default');assert.equal(x.disk.get('maomao_chat_theme_preset'),'wechat');
});

test('icon scope stores only a named preset reference and applies it without changing themes',async()=>{
  const x=setup(),preset={id:'icons_saved',name:'浅灰图标',appIds:['app_chat','app_music']};
  x.disk.set('home_icon_presets_v1',JSON.stringify([preset]));
  x.disk.set('home_icon_active_preset_v1',preset.id);
  x.pictures.set('home_icon_preset_img_v1_icons_saved_app_chat','data:image/png;base64,CHAT');
  x.pictures.set('home_icon_preset_img_v1_icons_saved_app_music','data:image/png;base64,MUSIC');
  const item=await x.model.saveOutfit('图标与主题',['theme','icons']);
  assert.equal(item.data.icons.presetId,preset.id);
  assert.ok(!x.disk.get('maomao_market_collection_v1').includes('base64'));
  x.disk.delete('home_icon_active_preset_v1');
  x.pictures.set('home_icon_img_app_chat','data:image/png;base64,CURRENT');
  x.disk.set('maomao_chat_theme_preset','wechat');
  await x.model.applyOutfit(item,['icons']);
  assert.equal(x.pictures.get('home_icon_img_app_chat'),'data:image/png;base64,CHAT');
  assert.equal(x.pictures.get('home_icon_img_app_music'),'data:image/png;base64,MUSIC');
  assert.equal(x.disk.get('home_icon_active_preset_v1'),preset.id);
  assert.equal(x.beauty.getThemePreset(),'default');assert.equal(x.disk.get('maomao_chat_theme_preset'),'wechat');
});
test('unsaved custom icons cannot be misrepresented as an empty saved icon scope',async()=>{
  const x=setup();
  x.pictures.set('home_icon_img_app_chat','data:image/png;base64,CUSTOM');
  await assert.rejects(x.model.saveOutfit('未命名图标',['icons']),/保存当前图标套装/);
  assert.equal(x.model.read().outfits.length,0);
});
test('partial icon write failure restores every original icon byte and active preset marker',async()=>{
  const x=setup(),preset={id:'saved',name:'图标',appIds:['app_chat','app_shop']};
  x.disk.set('home_icon_presets_v1',JSON.stringify([preset]));
  x.disk.set('home_icon_active_preset_v1','saved');
  x.pictures.set('home_icon_preset_img_v1_saved_app_chat','data:image/png;base64,NEW1');
  x.pictures.set('home_icon_preset_img_v1_saved_app_shop','data:image/png;base64,NEW2');
  const item=await x.model.saveOutfit('图标',['icons']);
  x.disk.set('home_icon_active_preset_v1','old_custom');
  x.pictures.set('home_icon_img_app_chat','data:image/png;base64,OLD1');
  x.pictures.set('home_icon_img_app_shop','data:image/png;base64,OLD2');
  x.imageFailureOnce('home_icon_img_app_shop');
  await assert.rejects(x.model.applyOutfit(item,['icons']),/IDB failure/);
  assert.equal(x.pictures.get('home_icon_img_app_chat'),'data:image/png;base64,OLD1');
  assert.equal(x.pictures.get('home_icon_img_app_shop'),'data:image/png;base64,OLD2');
  assert.equal(x.disk.get('home_icon_active_preset_v1'),'old_custom');
});
test('missing icon preset images are preflighted before editing any current icon',async()=>{
  const x=setup(),preset={id:'missing',name:'缺图',appIds:['app_chat']};
  x.disk.set('home_icon_presets_v1',JSON.stringify([preset]));
  x.disk.set('home_icon_active_preset_v1','missing');
  const item=await x.model.saveOutfit('缺图套装',['icons']);
  x.pictures.set('home_icon_img_app_chat','data:image/png;base64,BEFORE');
  await assert.rejects(x.model.applyOutfit(item,['icons']),/不完整/);
  assert.equal(x.pictures.get('home_icon_img_app_chat'),'data:image/png;base64,BEFORE');
});

test('OUTFIT-003: cross-role bubble retarget writes only the chosen target, original role and record stay intact',async()=>{
 const x=setup();
 x.beauty.save('A',{myBubbleBg:'#444'});
 x.beauty.save('B',{myBubbleBg:'#777'});
 const item=await x.model.saveOutfit('A气泡',['bubbles'],'A');
 await x.model.applyOutfit(item,['bubbles'],{bubbleTarget:'B'});
 assert.equal(x.beauty.resolve('B').myBubbleBg,'#444','B receives the copied bubble value');
 assert.equal(x.beauty.resolve('A').myBubbleBg,'#444','original role A keeps its own config');
 assert.equal(item.data.bubbles.scope,'A','record source scope is not rewritten');
 assert.equal(JSON.stringify(item.scopes),'["bubbles"]');
 const snapshot=Object.fromEntries(x.disk);
 await x.model.applyOutfit(item,['bubbles'],{bubbleTarget:'global'});
 assert.equal(x.beauty.resolve('global').myBubbleBg,'#444','global layer receives the copied value');
 assert.equal(x.disk.get('beauty_chat_A'),snapshot.beauty_chat_A,'role A untouched by global retarget');
 assert.equal(item.data.bubbles.scope,'A');
});

test('OUTFIT-003: invalid target and corrupt outfit fail read-only preflight with zero writes',async()=>{
 const x=setup();
 x.beauty.save('A',{myBubbleBg:'#444'});
 x.beauty.save('B',{myBubbleBg:'#777'});
 const item=await x.model.saveOutfit('A气泡',['bubbles'],'A');
 const before={A:x.disk.get('beauty_chat_A'),B:x.disk.get('beauty_chat_B'),G:x.disk.get('beauty_chat_global_v1')};
 await assert.rejects(x.model.applyOutfit(item,['bubbles'],{bubbleTarget:'GHOST'}),/目标气泡作用域无效/);
 assert.equal(x.disk.get('beauty_chat_A'),before.A);
 assert.equal(x.disk.get('beauty_chat_B'),before.B);
 assert.equal(x.disk.get('beauty_chat_global_v1'),before.G);
 const badTheme={id:item.id,scopes:['theme'],data:{theme:'no-such-theme'}};
 await assert.rejects(x.model.applyOutfit(badTheme,['theme']),/主题已失效/);
 const badField={id:item.id,scopes:['bubbles'],data:{bubbles:{scope:'A',vars:{bogusField:1}}}};
 await assert.rejects(x.model.applyOutfit(badField,['bubbles']),/无法识别/);
 assert.equal(x.disk.get('beauty_chat_A'),before.A,'corrupt variants leave current config intact');
});

test('OUTFIT-003: missing wallpaper fails preflight before theme/bubble write and rolls back',async()=>{
 const x=setup();
 x.disk.set('maomao_chat_theme_preset','wechat');
 x.beauty.save('A',{myBubbleBg:'#333'});
 const item=await x.model.saveOutfit('主题气泡壁纸',['theme','bubbles','wallpaper'],'A');
 x.disk.set('maomao_chat_theme_preset','qq');x.beauty.save('A',{myBubbleBg:'#999'});
 const role=x.disk.get('beauty_chat_A');
 item.data.wallpaper={key:'missing'};
 await assert.rejects(x.model.applyOutfit(item,item.scopes),/壁纸已缺失/);
 assert.equal(x.disk.get('beauty_chat_A'),role);
 assert.equal(x.beauty.getThemePreset(),'default');assert.equal(x.disk.get('maomao_chat_theme_preset'),'qq');
});

test('OUTFIT-003: failed retarget rolls the target role back to its original sparse override',async()=>{
 const x=setup();
 x.beauty.save('A',{myBubbleBg:'#444'});
 x.beauty.save('B',{myBubbleBg:'#777'});
 const item=await x.model.saveOutfit('A气泡壁纸',['bubbles','wallpaper'],'A');
 item.data.wallpaper={key:'missing'};
 const beforeB=x.disk.get('beauty_chat_B');
 const beforeA=x.disk.get('beauty_chat_A');
 await assert.rejects(x.model.applyOutfit(item,['bubbles','wallpaper'],{bubbleTarget:'B'}),/壁纸已缺失/);
 assert.equal(x.disk.get('beauty_chat_B'),beforeB,'target role B restored after failure');
 assert.equal(x.disk.get('beauty_chat_A'),beforeA,'source role A never touched');
});


test('Archive V19 storefront renders one active page theme and no retired list-theme card',()=>{
  const x=setup();
  const source=readFileSync(new URL('../theme-store/storefront.js',import.meta.url),'utf8');
  const css=readFileSync(new URL('../theme-store/storefront.css',import.meta.url),'utf8');
  const themes=[{id:'default',name:'Archive V19',desc:'唯一正式聊天视觉'}];
  const win={MAOMAOMarketCollection:x.model,ChatBeauty:x.beauty};
  const document={addEventListener(){},getElementById(){return {querySelectorAll(){return [];}}}};
  vm.runInNewContext(source,{window:win,document});
  win.MAOMAOStorefront.init({
    themes,
    nativeArt:t=>'<div class="product-art theme-art-'+t.id+'"></div>',
    listCard:()=>'<div class="chat-list-theme-grid">独立列表主题</div>',
    bubbles:()=>'<section>聊天气泡预设</section>'
  });
  const before=JSON.stringify([...x.disk.entries()]);
  const html=win.MAOMAOStorefront.render('themes');
  assert.equal((html.match(/class="sf-theme-item sf-product"/g)||[]).length,1);
  assert.ok(html.includes('data-theme-id="default"'),'Archive V19 is the only active theme');
  assert.ok(css.includes('.sf-theme-item[data-theme-id="default"]'),'V19 card paint remains scoped');
  assert.match(html,/Archive V19/);
  assert.match(html,/唯一正式聊天视觉/);
  assert.doesNotMatch(html,/chat-list-theme-grid/,'retired list-theme card is not rendered as an active product');
  assert.equal(JSON.stringify([...x.disk.entries()]),before,'render must be read-only');
  assert.equal((win.MAOMAOStorefront.render('discover').match(/class="sf-theme-item sf-product"/g)||[]).length,1,'discover exposes only the active V19 page theme');
});
test('retired page themes stay archived while role bubbles, list and wallpaper preferences remain isolated',async()=>{
  const x=setup();
  x.beauty.save('A',{myBubbleBg:'#999999',chatBg:'isolated-role'});
  x.disk.set('maomao_chat_list_theme_preset_v1','editorial');
  x.disk.set('home_custom_wallpaper','wallpaper-persisted');
  const priorBubble=x.disk.get('beauty_chat_A');
  x.disk.set('maomao_chat_theme_preset','wechat');
  for(const id of ['wechat','qq','imessage','silver-butterfly','atmosphere']){
    assert.equal(x.beauty.setThemePreset(id),false,id+' is archived and cannot activate');
    assert.equal(x.beauty.getThemePreset(),'default');
    assert.equal(x.disk.get('maomao_chat_theme_preset'),'wechat','legacy preference is retained for recovery');
    assert.equal(x.disk.get('beauty_chat_A'),priorBubble);
    assert.equal(x.disk.get('maomao_chat_list_theme_preset_v1'),'editorial');
    assert.equal(x.disk.get('home_custom_wallpaper'),'wallpaper-persisted');
  }
  assert.equal(x.beauty.setThemePreset('default'),true,'Archive V19 remains selectable');
  const item=await x.model.saveOutfit('仅主题',['theme']);
  x.disk.set('maomao_chat_theme_preset','qq');
  await x.model.applyOutfit(item,['theme']);
  assert.equal(x.beauty.getThemePreset(),'default');
  assert.equal(x.disk.get('maomao_chat_theme_preset'),'qq','applying V19 does not erase the archived legacy marker');
  assert.equal(x.disk.get('beauty_chat_A'),priorBubble);
  assert.equal(x.disk.get('maomao_chat_list_theme_preset_v1'),'editorial');
});
test('storefront rejects retired page themes and reports failed V19 ownership persistence',()=>{
  const source=readFileSync(new URL('../theme-store/theme-store.html',import.meta.url),'utf8');
  const extract=(start,end)=>source.slice(source.indexOf('function '+start),source.indexOf('function '+end));
  function fake(failKey=''){
    const records=new Map([['maomao_chat_theme_preset','default']]),alerts=[],events=[];
    const storage={getItem:k=>records.get(k)??null,setItem(k,v){if(k===failKey)throw Error('quota');records.set(k,String(v));},removeItem(k){if(k===failKey)throw Error('quota');records.delete(k);}};
    const window={ChatBeauty:{getThemePreset:()=> 'default',setThemePreset:id=>id==='default'},dispatchEvent:event=>events.push(event.type)};
    const ctx={
      localStorage:storage,window,ChatBeauty:window.ChatBeauty,CHAT_LIST_THEME_KEY:'maomao_chat_list_theme_preset_v1',OWN_KEY:'maomao_theme_store_owned_v1',
      defaultThemes:[{id:'default',name:'Archive V19'}],
      getChatListTheme:()=>storage.getItem('maomao_chat_list_theme_preset_v1')==='editorial'?'editorial':'',
      getOwned:()=>[],setOwned:list=>{try{storage.setItem('maomao_theme_store_owned_v1',JSON.stringify(list));return true;}catch{return false;}},
      toast:msg=>alerts.push(msg),render(){},CustomEvent:class{constructor(type){this.type=type;}}
    };
    return {records,alerts,events,ctx};
  }
  const normal=fake();
  const nativeApply=vm.runInNewContext(extract('applyTheme','openFontDBRecord')+'applyTheme',normal.ctx);
  assert.equal(nativeApply('default'),true,'the sole active V19 theme can be applied');
  assert.equal(normal.records.get('maomao_chat_theme_preset'),'default');
  assert.equal(normal.events.length,1);
  const legacy=fake();
  const legacyApply=vm.runInNewContext(extract('applyTheme','openFontDBRecord')+'applyTheme',legacy.ctx);
  assert.equal(legacyApply('qq'),false,'retired page theme is rejected');
  assert.equal(legacy.records.get('maomao_chat_theme_preset'),'default');
  assert.equal(legacy.events.length,0);
  const fail=fake('maomao_theme_store_owned_v1');
  const failApply=vm.runInNewContext(extract('applyTheme','openFontDBRecord')+'applyTheme',fail.ctx);
  assert.equal(failApply('default'),false,'failed ownership must be reported');
  assert.equal(fail.records.get('maomao_chat_theme_preset'),'default','failed ownership leaves V19 unchanged');
  assert.equal(fail.events.length,0,'no change event on failed application');
  assert.equal(failApply('invalid'),false,'unknown theme ID rejected');
  const failList=fake('maomao_theme_store_owned_v1');
  const listApply=vm.runInNewContext(extract('applyChatListTheme','applyTheme')+'applyChatListTheme',failList.ctx);
  assert.equal(listApply(),false,'list theme owned record failure must be reported');
  assert.equal(failList.records.get('maomao_chat_list_theme_preset_v1'),undefined,'list preference rolled back');
  assert.equal(failList.events.length,0,'no list change event after failure');
});
test('modal focus survives theme apply and favorite re-render without trapping the shop',async()=>{
  const js=readFileSync(new URL('../theme-store/storefront.js',import.meta.url),'utf8');
  let clickHandler,overlay,active='default',renderCount=0;
  const shell={inert:false},document={activeElement:null};
  const old={dataset:{sf:'detail',id:'wechat'},isConnected:true,disabled:false,focus(){document.activeElement=this},closest(){return this}};
  const live={dataset:{sf:'detail',id:'wechat'},isConnected:false,disabled:false,focus(){document.activeElement=this},closest(){return this}};
  document.activeElement=old;
  document.addEventListener=(type,fn)=>{if(type==='click')clickHandler=fn;};
  document.createElement=()=>({
    isConnected:false,addEventListener(){},remove(){this.isConnected=false;},
    querySelector(selector){if(selector==='button')return {focus(){document.activeElement=this}};if(selector==='.sf-error')return {textContent:''};return null;},
    querySelectorAll(){return [];}
  });
  document.body={append(node){overlay=node;node.isConnected=true;}};
  document.querySelector=selector=>selector==='.store-app'?shell:null;
  document.querySelectorAll=selector=>selector==='[data-sf]'?[live]:[];
  document.getElementById=id=>id==='categoryNav'?{querySelectorAll(){return []}}:null;
  const favorites=[];
  const window={
    ChatBeauty:{getThemePreset:()=>active},
    MAOMAOMarketCollection:{read:()=>({favorites:[...favorites],outfits:[],creations:[]}),favorite(id){const i=favorites.indexOf(id);if(i>=0)favorites.splice(i,1);else favorites.push(id);}}
  };
  vm.runInNewContext(js,{window,document});
  const refresh=()=>{renderCount++;old.isConnected=false;live.isConnected=true;};
  window.MAOMAOStorefront.init({
    themes:[{id:'wechat',name:'微信',desc:'演示主题'}],nativeArt:()=>'<div class="product-art"></div>',
    render:refresh,applyTheme:id=>{active=id;refresh();return true;},toast(){},bubbles:()=>'<section>聊天气泡预设</section>'
  });
  const action=(sf,id)=>({dataset:{sf,id},disabled:false,closest(){return this;}});
  const click=target=>clickHandler({target,preventDefault(){}});
  await click(old);assert.equal(shell.inert,true);
  await click(action('apply-theme','wechat'));
  await click(action('confirm-apply-theme','wechat'));
  assert.equal(active,'wechat');
  assert.equal(document.activeElement,live,'return focus to live replacement after theme apply');
  assert.equal(shell.inert,false,'inert storefront must be released');
  assert.equal(overlay.isConnected,false,'confirmation modal must close');
  await click(live);
  await click(action('favorite','wechat'));
  assert.ok(favorites.includes('wechat'));
  assert.equal(overlay.isConnected,true,'favorite keeps preview open');
  await click(action('close',''));
  assert.equal(document.activeElement,live);
  assert.equal(shell.inert,false);
  assert.ok(renderCount>=2);
});


test('legacy owned-theme corruption is not replaced and silent storage failure is rejected',()=>{
  const page=readFileSync(new URL('../theme-store/theme-store.html',import.meta.url),'utf8');
  const a=page.indexOf('    function setOwned(list){'),b=page.indexOf('    function getChatListTheme(){',a);
  assert.ok(a>=0&&b>a,'source owned setter');
  const source=page.slice(a,b);
  let raw='{broken',writes=0;
  const storage={
    getItem(){return raw;},
    setItem(key,value){writes++;raw=value;}
  };
  const apply=vm.runInNewContext(source+'setOwned',{localStorage:storage,OWN_KEY:'maomao_theme_store_owned_v1'});
  assert.equal(apply(['default','wechat']),false);
  assert.equal(raw,'{broken');
  assert.equal(writes,0);
  raw='["default"]';
  assert.equal(apply(['default','wechat']),true);
  assert.equal(raw,'["default","wechat"]');
  const silent=vm.runInNewContext(source+'setOwned',{
    localStorage:{getItem(){return '[]';},setItem(){}},
    OWN_KEY:'maomao_theme_store_owned_v1'
  });
  assert.equal(silent(['qq']),false,'no-op browser storage must not report success');
});


test('independent Messages list-theme entry avoids off-screen legacy gallery rendering',()=>{
 const html=readFileSync(new URL('../theme-store/theme-store.html',import.meta.url),'utf8');
 const a=html.indexOf('    function renderChatListCard(){');
 const b=html.indexOf('    function renderBubbles(){',a);
 assert.ok(a>=0&&b>a);
 assert.match(html,/listCard:renderChatListCard/,'standalone adapter used');
 assert.doesNotMatch(html,/listCard:function\(\)\{var box=/,'do not construct six hidden cards');
 const code=html.slice(a,b);
 const initial=vm.runInNewContext(code+'renderChatListCard()',{
  getOwned:()=>['default'],getChatListTheme:()=>'',editorialListArt:()=>'<div class="theme-art-editorial-list"></div>'
 });
 assert.match(initial,/免费获取并应用/);
 assert.equal((initial.match(/class="product-card/g)||[]).length,1);
 const selected=vm.runInNewContext(code+'renderChatListCard()',{
  getOwned:()=>['default','messages-editorial'],getChatListTheme:()=> 'editorial',
  editorialListArt:()=>'<div></div>'
 });
 assert.match(selected,/恢复默认/);
 assert.equal((selected.match(/class="product-card/g)||[]).length,1);
});


test('Archive V19 suppresses all retired page themes and Editorial overlay without erasing saved preference',()=>{
  const pageSource=readFileSync(new URL('../shared/js/chat-page-theme.js',import.meta.url),'utf8');
  const listSource=readFileSync(new URL('../shared/js/chat-list-theme.js',import.meta.url),'utf8');
  const store=new Map([['maomao_chat_theme_preset','default'],['maomao_chat_list_theme_preset_v1','editorial']]);
  const attr={};const listeners=new Map();
  const shell={setAttribute(key,value){attr[key]=value;},removeAttribute(key){delete attr[key];}};
  const document={readyState:'complete',querySelector:()=>shell,querySelectorAll:()=>[shell],addEventListener(){}};
  const storage={getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)};
  const window={localStorage:storage,ChatBeauty:{getThemePreset:()=>store.get('maomao_chat_theme_preset')},location:{pathname:'/chat/chat/chat.html'},addEventListener(type,fn){listeners.set(type,[...(listeners.get(type)||[]),fn]);}};
  const ctx={window,document};
  vm.runInNewContext(pageSource,ctx);
  vm.runInNewContext(listSource,ctx);
  const refresh=type=>(listeners.get(type)||[]).forEach(fn=>fn({key:type==='storage'?'maomao_chat_theme_preset':undefined}));
  for(const id of ['default','wechat','qq','silver-butterfly','atmosphere','imessage']){
   store.set('maomao_chat_theme_preset',id);
   refresh('maomao:chat-theme-change');
   refresh('storage');
   assert.equal(attr['data-chat-theme-preset'],'default',id+' remains on Archive V19');
   assert.equal(attr['data-chat-list-theme'],undefined,id+' retired list overlay stays inactive');
   assert.equal(store.get('maomao_chat_list_theme_preset_v1'),'editorial','do not delete prior explicit list preference');
  }
});
test('Archive V19 page bridge fixes all chat-related routes to the approved layout',()=>{
  const source=readFileSync(new URL('../shared/js/chat-page-theme.js',import.meta.url),'utf8');
  const paths=['/chat/chat/chat.html','/chat/chat/chat-detail.html','/chat/contacts/contacts.html','/chat/moments/moments.html','/profile/profile.html','/chat/moments/my-moments.html'];
  const records=new Map();let theme='imessage';
  records.set('data-chat-list-theme','editorial');
  const shell={setAttribute(k,v){records.set(k,v);},removeAttribute(k){records.delete(k);}};
  const events={};
  const window={ChatBeauty:{getThemePreset:()=>theme},location:{pathname:paths[0]},addEventListener(type,fn){events[type]=fn}};
  const document={readyState:'complete',querySelectorAll(){return [shell];},addEventListener(){}};
  vm.runInNewContext(source,{window,document});
  for(const id of ['imessage','wechat','qq','silver-butterfly','atmosphere','default']){
   theme=id;events['maomao:chat-theme-change']();
   for(const p of paths){
     window.location.pathname=p;events.pageshow();
     assert.equal(records.get('data-chat-theme-preset'),'default',id+' cannot override '+p);
      assert.equal(records.has('data-chat-list-theme'),false,'V19 bridge clears the retired list-theme attribute on '+p);
   }
  }
});
test('shared WeChat visual rules require active WeChat shell, not a global CSS override',()=>{
 const css=readFileSync(new URL('../shared/css/wechat-theme-refinements.css',import.meta.url),'utf8');
 const selectors=css.match(/[^{}]+\{/g)||[];
 for(const raw of selectors){
  const selector=raw.slice(0,-1).replace(/\/\*[\s\S]*?\*\//g,'').trim();
  if(!selector||selector.startsWith('@')||selector.startsWith('from')||selector.startsWith('to')||/^\d+%$/.test(selector))continue;
  assert.match(selector,/data-chat-theme-preset="wechat"/,'WeChat CSS must not style another theme: '+selector.slice(0,110));
 }
});


test('Archive V19 page bridge owns theme cleanup; retired list adapter stays unloaded and my-moments remains covered',()=>{
  const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  const pages=['chat/chat/chat.html','chat/chat/chat-detail.html','chat/contacts/contacts.html',
               'chat/moments/moments.html','profile/profile.html','chat/moments/my-moments.html'];
  for(const file of pages){
    const page=readFileSync(new URL('../'+file,import.meta.url),'utf8');
    if (['chat/contacts/contacts.html','chat/moments/moments.html','chat/moments/my-moments.html'].includes(file)) {
      assert.match(page,/location\.replace\('\.\.\/v21\/r21\.html\?/);
      assert.doesNotMatch(page,/<script[^>]*src=/,'obsolete routes execute no separate theme bridge');
    } else assert.match(page,/chat-page-theme\.js\?v=/,'shared page bridge retained: '+file);
    assert.doesNotMatch(page,/chat-list-theme\.js\?v=/,'retired list adapter must stay unloaded: '+file);
  }
  const primaryV19Pages=['chat/chat/chat.html','chat/chat/chat-detail.html','chat/contacts/contacts.html','chat/moments/moments.html','profile/profile.html'];
  for(const file of primaryV19Pages){
    const page=readFileSync(new URL('../'+file,import.meta.url),'utf8');
    assert.doesNotMatch(page,/atmosphere-(?:theme|my-home)\.js\?v=/,'retired atmosphere add-on must not load on the primary V19 surface: '+file);
    assert.doesNotMatch(page,/chat-list-editorial-theme\.css/,'retired list-theme stylesheet must not load on the primary V19 surface: '+file);
  }
  // The personal-home address remains valid, but its dead skin is no longer shipped.
  const personalHome=readFileSync(new URL('../chat/moments/my-moments.html',import.meta.url),'utf8');
  assert.match(personalHome,/page:'moments'/);
  assert.match(personalHome,/location\.replace\(/);
  assert.doesNotMatch(personalHome,/atmosphere-my-home|<script[^>]*src=/);
  const activeProfile=readFileSync(new URL('../profile/profile.html',import.meta.url),'utf8');
  assert.match(activeProfile,/href="\.\.\/chat\/v21\/r21\.html\?page=moments"/);
  const home=readFileSync(new URL('../chat/chat/chat.html',import.meta.url),'utf8');
  const bridge=readFileSync(new URL('../shared/js/chat-page-theme.js',import.meta.url),'utf8');
  assert.doesNotMatch(home,/chat-list-theme\.js\?v=/,'V19 home must not load the retired list theme adapter');
  assert.match(bridge,/removeAttribute\(['"]data-chat-list-theme['"]\)/,'V19 bridge clears the stale legacy list-theme attribute');
  assert.equal((sw.match(/shared\/js\/chat-page-theme\.js\?v=/g)||[]).length,1,'original cache entry not duplicated');
  assert.ok(Number(sw.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)'/m)?.[1]||0)>=312,'keep the current cache generation; never restore the older namespace');
});
test('legacy WeChat, Silver and atmosphere styles remain archived and unloaded from V19 pages',()=>{
  const silver=readFileSync(new URL('../shared/css/silver-butterfly-theme.css',import.meta.url),'utf8');
  const wechat=readFileSync(new URL('../shared/css/wechat-theme-refinements.css',import.meta.url),'utf8');
  const atmosphere=readFileSync(new URL('../shared/css/atmosphere-theme.css',import.meta.url),'utf8');
  assert.match(silver,/data-chat-theme-preset="silver-butterfly"/,'original Silver theme kept as archived source');
  assert.match(wechat,/data-chat-theme-preset="wechat"/,'original WeChat refinements kept as archived source');
  assert.match(atmosphere,/data-chat-theme-preset="atmosphere"/,'atmosphere selectors remain scoped');
  for(const file of ['chat/chat/chat.html','chat/chat/chat-detail.html','chat/contacts/contacts.html','chat/moments/moments.html']){
    const page=readFileSync(new URL('../'+file,import.meta.url),'utf8');
    assert.equal(page.includes('silver-butterfly-theme.css'),false,'Silver stylesheet stays unloaded: '+file);
    assert.equal(page.includes('wechat-theme-refinements.css'),false,'WeChat stylesheet stays unloaded: '+file);
    assert.equal(page.includes('atmosphere-theme.css'),false,'atmosphere stylesheet stays unloaded: '+file);
  }
});

const NEW_IMAGE='data:image/png;base64,NEW',OLD_IMAGE='data:image/png;base64,OLD',EXTERNAL_IMAGE='data:image/png;base64,EXT';
const WALL_KEY='home_custom_wallpaper',LAYOUT_KEY='ds_layout_v14',ACTIVE_ICON='home_icon_active_preset_v1',TOMB='maomao_wallpaper_deleted_v1';
function localOutfit(scopes,data){return {id:'m_fixture',name:'Existing outfit',scopes,data};}
test('legacy outfit exact selected CAS: downstream failure restores original own fields and preserves concurrent unrelated/new selected fields',async()=>{
 const x=setup();
 x.rawPictures.set(WALL_KEY,{dataUrl:OLD_IMAGE,updatedAt:1});
 x.rawPictures.set('home_icon_img_app_chat',{dataUrl:OLD_IMAGE,updatedAt:2});
 x.rawPictures.set('home_icon_img_app_theme_studio','data:image/png;base64,STUDIO_OLD');
 x.rawPictures.set('home_icon_img_app_admin_center','private-admin');
 x.rawPictures.set('home_icon_img_app_beauty','retired-beauty');
 x.rawPictures.set('market_outfit_wallpaper_fixture',NEW_IMAGE);
 x.rawPictures.set('home_icon_preset_img_v1_saved_app_chat',NEW_IMAGE);
 x.rawPictures.set('home_icon_preset_img_v1_saved_app_theme_studio',NEW_IMAGE);
 x.disk.set('home_icon_presets_v1',JSON.stringify([{id:'saved',appIds:['app_chat','app_theme_studio','app_beauty','app_admin_center']}]));
 x.disk.set(ACTIVE_ICON,'old');
 x.disk.set(TOMB,JSON.stringify({untouched:5}));
 x.disk.set(LAYOUT_KEY,'before');x.disk.set('active_font_preset_id','unselected-before');x.disk.set('beauty_chat_B','unselected-before');
 const history='{"v":1,"favorites":[],"outfits":[],"creations":[]}';x.disk.set('maomao_market_collection_v1',history);
 let injected=false;
 x.onLocalWrite((k,v)=>{
  if(k!==LAYOUT_KEY||v!=='after'||injected)return;injected=true;
  // The desktop CAS already committed. Another tab wins its own update.
  x.rawPictures.set(WALL_KEY,{dataUrl:EXTERNAL_IMAGE,updatedAt:99});
  x.disk.set('active_font_preset_id','external-new');
  x.disk.set('beauty_chat_B','external-new');
  const tomb=JSON.parse(x.disk.get(TOMB)||'{}');tomb.external=12;x.disk.set(TOMB,JSON.stringify(tomb));
  x.setFailure(LAYOUT_KEY);
 });
 const item=localOutfit(['wallpaper','icons','layout'],{wallpaper:{key:'market_outfit_wallpaper_fixture'},icons:{presetId:'saved'},layout:'after'});
 await assert.rejects(x.model.applyOutfit(item,item.scopes),/部分设置已被其他窗口更改/);
 assert.ok(injected);
 assert.deepEqual(x.rawPictures.get(WALL_KEY),{dataUrl:EXTERNAL_IMAGE,updatedAt:99});
 assert.deepEqual(x.rawPictures.get('home_icon_img_app_chat'),{dataUrl:OLD_IMAGE,updatedAt:2});
 assert.equal(x.rawPictures.get('home_icon_img_app_theme_studio'),'data:image/png;base64,STUDIO_OLD');
 assert.equal(x.rawPictures.get('home_icon_img_app_admin_center'),'private-admin');
 assert.equal(x.rawPictures.get('home_icon_img_app_beauty'),'retired-beauty');
 assert.equal(x.disk.get(ACTIVE_ICON),'old');assert.equal(x.disk.get(LAYOUT_KEY),'before');
 assert.equal(x.disk.get('active_font_preset_id'),'external-new');assert.equal(x.disk.get('beauty_chat_B'),'external-new');assert.equal(x.disk.get('maomao_market_collection_v1'),history);
 assert.deepEqual(JSON.parse(x.disk.get(TOMB)),{untouched:5,external:12});
});
test('legacy outfit uses real directory for modern icon IDs, and never changes archived/private icons',async()=>{
 const x=setup();
 x.disk.set('home_icon_presets_v1',JSON.stringify([{id:'saved',appIds:['app_theme_studio','app_envelope','app_admin_center']}]));
 for(const app of ['app_theme_studio','app_envelope'])x.rawPictures.set('home_icon_preset_img_v1_saved_'+app,NEW_IMAGE);
 x.rawPictures.set('home_icon_img_app_admin_center','private');
 x.rawPictures.set('home_icon_img_app_beauty','old');
 await x.model.applyOutfit(localOutfit(['icons'],{icons:{presetId:'saved'}}),['icons']);
 assert.equal(x.pictures.get('home_icon_img_app_theme_studio'),NEW_IMAGE);
 assert.equal(x.pictures.get('home_icon_img_app_envelope'),NEW_IMAGE);
 assert.equal(x.rawPictures.get('home_icon_img_app_admin_center'),'private');
 assert.equal(x.rawPictures.get('home_icon_img_app_beauty'),'old');
 assert.equal(x.disk.get(ACTIVE_ICON),'saved');
});
test('legacy outfit source bytes CAS and account switch during commit never overwrite new account or stale target',async()=>{
 const x=setup();x.rawPictures.set(WALL_KEY,OLD_IMAGE);x.rawPictures.set('market_outfit_wallpaper_fixture',NEW_IMAGE);
 x.disk.set(LAYOUT_KEY,'before');
 const item=localOutfit(['wallpaper','layout'],{wallpaper:{key:'market_outfit_wallpaper_fixture'},layout:'after'});
 let sourceChanged=false;
 x.beforeTransaction(mode=>{if(mode==='readwrite'&&!sourceChanged){sourceChanged=true;x.rawPictures.set('market_outfit_wallpaper_fixture',EXTERNAL_IMAGE);}});
 await assert.rejects(x.model.applyOutfit(item,item.scopes),/其他窗口/);
 assert.equal(x.rawPictures.get(WALL_KEY),OLD_IMAGE);assert.equal(x.rawPictures.get('market_outfit_wallpaper_fixture'),EXTERNAL_IMAGE);assert.equal(x.disk.get(LAYOUT_KEY),'before');
 const y=setup();y.rawPictures.set(WALL_KEY,OLD_IMAGE);y.rawPictures.set('market_outfit_wallpaper_fixture',NEW_IMAGE);y.disk.set(LAYOUT_KEY,'a-layout');
 y.otherPictures.set(WALL_KEY,'b-image');y.otherDisk.set(LAYOUT_KEY,'b-layout');y.otherDisk.set('active_font_preset_id','b-font');
 let flipped=false;y.afterTransaction(mode=>{if(mode==='readwrite'&&!flipped){flipped=true;y.account.accountId='MAO-BBBBBBBBBBBB';}});
 await assert.rejects(y.model.applyOutfit(item,item.scopes),/账号已切换/);
 assert.equal(y.otherPictures.get(WALL_KEY),'b-image');assert.equal(y.otherDisk.get(LAYOUT_KEY),'b-layout');assert.equal(y.otherDisk.get('active_font_preset_id'),'b-font');assert.equal(y.disk.get(LAYOUT_KEY),'a-layout');
});
test('legacy outfit typed-bubble rollback restores only owned target row, retaining concurrent source/other role rows',async()=>{
 const x=setup({typed:true});
 const a=x.bubble.draft('role','A'),b=x.bubble.draft('role','B');
 assert.ok(x.bubble.applyDraft('role','A',{...a,myBubbleBg:'#112233'},true));assert.ok(x.bubble.applyDraft('role','B',{...b,myBubbleBg:'#445566'},true));
 const item=await x.model.saveOutfit('气泡',['bubbles'],'A');
 const oldB=x.bubble.entry('role','B'),sourceA=x.disk.get('beauty_chat_A');
 item.scopes.push('layout');item.data.layout='after';x.disk.set(LAYOUT_KEY,'before');
 const k=x.bubble.KEY;let injected=false;
 x.onLocalWrite((key,value)=>{if(key!==LAYOUT_KEY||value!=='after'||injected)return;injected=true;
   const state=JSON.parse(x.disk.get(k)),a=state.entries.find(r=>r.type==='role'&&r.id==='A');a.values.myBubbleBg='#778899';x.disk.set(k,JSON.stringify(state));x.setFailure(LAYOUT_KEY);
 });
 await assert.rejects(x.model.applyOutfit(item,item.scopes,{bubbleTarget:'B'}),/quota/);
 assert.equal(x.bubble.selected('role','A').myBubbleBg,'#778899');
 assert.deepEqual(JSON.parse(JSON.stringify(x.bubble.entry('role','B'))),JSON.parse(JSON.stringify(oldB)));
 assert.equal(x.disk.get('beauty_chat_A'),sourceA);assert.equal(x.disk.get(LAYOUT_KEY),'before');
});
