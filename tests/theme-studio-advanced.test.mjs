import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const source = read('shared/js/theme-studio-runtime.js');
const assetSource = read('shared/js/theme-studio-assets.js');
const css = read('shared/css/theme-studio-runtime.css');
const studioHTML = read('theme-studio/theme-studio.html');
const studioJS = read('theme-studio/studio.js');
function boot(path='/chat/chat/chat.html',raw=null){
  const memory=new Map();
  if(raw!==null)memory.set('maomao_theme_studio_v1',JSON.stringify(raw));
  const attributes=new Map(),styles=new Map(),shell={
    setAttribute(k,v){attributes.set(k,v);},
    removeAttribute(k){attributes.delete(k);},
    style:{setProperty(k,v){styles.set(k,v);},removeProperty(k){styles.delete(k);}}
  };
  const global={location:{pathname:path},localStorage:{
    getItem(k){return memory.get(k)??null;},
    setItem(k,v){memory.set(k,String(v));}
  },document:{readyState:'complete',querySelector(s){return s==='.phone-mockup'?shell:null;}},
  addEventListener(){}};
  global.window=global;
  vm.runInNewContext(source,global);
  return {api:global.MAOMAOThemeStudio,attributes,styles,memory,global};
}
test('legacy v1 presets and opt-in flags survive expanded schema without applying to Archive V19',()=>{
  const baseline={v:1,enabled:{list:true,detail:false},list:{headerBg:'#f0f0f0',itemRadius:12},detail:{chatBg:'#eeeeee'},presets:[],updatedAt:100};
  const app=boot('/chat/chat/chat.html',baseline);
  assert.equal(app.api.read().list.headerBg,'#f0f0f0');
  assert.equal(app.api.read().list.itemRadius,12);
  assert.equal(app.api.read().list.coverImage,'');
  assert.equal(app.api.read().detail.chatImage,'');
  assert.equal(app.attributes.has('data-ts-list'),false);
  assert.equal(app.attributes.has('data-ts-detail'),false);
  assert.equal(app.styles.size,0,'V19 runtime keeps legacy studio variables inactive');
  assert.equal(app.api.save(app.api.read()),true);
  assert.equal(JSON.parse(app.memory.get(app.api.KEY)).v,1);
});
test('media is stored as IDB asset ID only and unsafe image URLs are rejected',()=>{
  const app=boot(),state=app.api.read();
  state.enabled.list=true;state.enabled.detail=true;
  const valid='as_'+'A'.repeat(32);
  state.list.coverImage=valid;state.list.listImage='data:image/png;base64,AAAAAAAA';
  state.detail.chatImage='https://example.test/image.png';
  assert.equal(app.api.save(state),true);
  const saved=app.api.read();
  assert.equal(saved.list.coverImage,valid);
  assert.equal(saved.list.listImage,'');
  assert.equal(saved.detail.chatImage,'');
  assert.ok(!app.memory.get(app.api.KEY).includes('data:image'));
  assert.equal(app.styles.has('--ts-list-cover-image'),false,'no media IDs may be written directly as CSS');
});
test('extended list/detail controls are clamped and retained without overriding Archive V19 surfaces',()=>{
  const app=boot(),state=app.api.read();
  state.enabled.list=true;state.enabled.detail=true;
  state.list.avatarSize=200;state.list.coverOpacity=31;state.list.coverPosition=75;
  state.detail.chatPadding=16;state.detail.headerHeight=60;
  assert.ok(app.api.save(state));
  const saved=JSON.parse(app.memory.get(app.api.KEY));
  const list=boot('/chat/chat/chat.html',saved);
  const detail=boot('/chat/chat/chat-detail.html',saved);
  assert.equal(list.api.read().list.avatarSize,60);
  assert.equal(list.api.read().list.coverOpacity,31);
  assert.equal(list.api.read().list.coverPosition,75);
  assert.equal(detail.api.read().detail.chatPadding,16);
  assert.equal(detail.api.read().detail.headerHeight,60);
  assert.equal(list.attributes.has('data-ts-list'),false);
  assert.equal(detail.attributes.has('data-ts-detail'),false);
  assert.equal(list.styles.size,0);
  assert.equal(detail.styles.size,0);
});
test('registerField offers a versioned opt-in extension without changing stored legacy fields',()=>{
  const app=boot();
  assert.equal(app.api.registerField('list',{key:'futureDensity',label:'扩展密度',type:'number',default:12,min:3,max:30,section:'扩展'}),true);
  assert.equal(app.api.registerField('list',{key:'futureDensity',type:'number',default:9,min:1,max:12}),false);
  assert.equal(app.api.registerField('list',{key:'unsafeCss',type:'color',default:'url(javascript:1)'}),false);
  assert.equal(app.api.read().list.futureDensity,12);
  const draft=app.api.read();draft.list.futureDensity=70;
  assert.equal(app.api.save(draft),true);
  assert.equal(app.api.read().list.futureDensity,30);
  assert.equal(app.api.EXTENSION_FIELDS.list.length,1);
});
test('image adapter rejects scripts, oversized and non-image files before hitting any database',async()=>{
  const w={URL,Promise};w.window=w;vm.runInNewContext(assetSource,w);
  const service=w.MAOMAOThemeStudioAssets;
  assert.equal(service.valid('as_'+'B'.repeat(32)),true);
  assert.equal(service.valid('data:image/png;base64,bad'),false);
  await assert.rejects(service.upload({type:'image/svg+xml',size:100},'list.coverImage'),/PNG/);
  await assert.rejects(service.upload({type:'image/png',size:9000000},'list.coverImage'),/8MB/);
  await assert.rejects(service.upload({type:'image/png',size:100},'list.unknown'),/未知/);
});
test('V19 native chat structure stays separate from the isolated workbench sample preview',()=>{
  const real=read('chat/chat/chat.html');
  assert.match(real,/class="archive-homebanner"/);
  assert.match(real,/class="archive-conversation-list"/);
  assert.match(real,/class="r21-desktop-divider"/);
  assert.match(real,/id="chatListContainer" class="archive-conversation-list"/);
  for(const fragment of ['archive-homebanner','archive-conversation-list','r21-desktop-divider'])
    assert.ok(real.includes(fragment),'V19 product structure missing: '+fragment);
  assert.doesNotMatch(real,/class="[^"]*\b(?:floating-music-card|arch-avatar-bridge|user-id-text)\b[^"]*"/);
  assert.doesNotMatch(studioHTML,/class="[^"]*\b(?:mock-music-card|mock-profile-stage|mock-profile-avatar|mock-user-handle)\b[^"]*"/);
  for(const fragment of ['mock-home-features','mock-cover','mock-share-cover','mock-list-stage','mock-conversation-heading','CHATS','CONTACTS','MOMENTS','[ RETURN TO DESKTOP ]','Write something…','[ GEN |','mock-card chat-slim-card','chat-title-row','chat-last-msg','mock-detail-header chat-header','mock-messages chat-stage'])
    assert.ok(studioHTML.includes(fragment),'isolated workbench sample missing: '+fragment);
  const studioCSS = read('theme-studio/studio.css');
  assert.match(studioCSS,/\.mock-wechat-header:not\(\[hidden\]\)\+\.mock-home-features\{display:none\}/);
  assert.match(studioCSS,/\.mock-cover\{[^}]*--p-list-cover-image/);
  assert.match(studioCSS,/\.mock-list-stage\{[^}]*--p-list-paper-image/);
  assert.match(studioHTML,/id="imageSlots"/);
  assert.match(studioHTML,/id="imageFile"/);
  assert.match(studioHTML,/id="previewMode"/);
  assert.match(studioJS,/assets\.upload\(file,/);
  assert.match(css,/data-ts-list-cover="1"/);
  assert.match(css,/data-ts-list-paper="1"/);
  assert.match(css,/data-ts-detail-image="1"/);
  assert.doesNotMatch(css,/(group-settings|group-composer|groupModal)/);
});
test('theme studio image editor remains isolated from the live V19 chat runtime',()=>{
  const studio=read('theme-studio/theme-studio.html');
  assert.match(studio,/theme-studio-assets\.js/);
  assert.match(studio,/storage\/media-repository\.js/);
  for(const file of ['chat/chat/chat.html','chat/chat/chat-detail.html']){
    const html=read(file);
    assert.doesNotMatch(html,/theme-studio-assets\.js/);
    assert.doesNotMatch(html,/theme-studio-runtime\.js/);
    assert.match(html,/storage\/media-repository\.js/);
  }
  const workerCache = read('sw.js');
  const version = Number(workerCache.match(/const CACHE_NAME = 'phone-app-pwa-v(\d+)'/)?.[1] || 0);
  assert.ok(version >= 285, 'signed-card runtime requires a cache generation newer than v284');
  const rolePage = read('worldbook/characters/characters.html');
  const signerVersion = rolePage.match(/character-card-client\.js\?v=([^"]+)/)?.[1];
  const managerVersion = rolePage.match(/characters-manager\.js\?v=([^"]+)/)?.[1];
  assert.ok(signerVersion && managerVersion, 'role editor must declare both versioned modules');
  assert.ok(workerCache.includes("'./shared/js/phone/character-card-client.js?v=" + signerVersion + "'"));
  assert.ok(workerCache.includes("'./worldbook/characters/js/characters-manager.js?v=" + managerVersion + "'"));
  assert.doesNotMatch(read('theme-studio/studio.js'),/localStorage\.setItem\([^)]*data:image/);
});
test('retired music and subtitle values remain backward-compatible without reviving the preview cards', () => {
  const app = boot('/chat/chat/chat.html', {v:1, enabled:{list:true}, list:{musicBg:'#aabbcc', musicText:'#112233', headerSubText:'#667788'}});
  const draft = app.api.read();
  assert.equal(draft.list.musicBg, '#aabbcc');
  assert.equal(draft.list.musicText, '#112233');
  assert.equal(draft.list.headerSubText, '#667788');
  assert.equal(app.api.save(draft), true);
  assert.equal(app.api.read().list.musicBg, '#aabbcc');
  assert.equal(app.api.read().list.musicText, '#112233');
  assert.equal(app.api.read().list.headerSubText, '#667788');
});
test('contact name positions are explicit independent enums and reject arbitrary CSS',()=>{
 const {api}=boot();
 for(const group of ['list','detail']) {
  for(const x of ['left','center','right'])assert.equal(api.clean(group,{nameAlign:x}).nameAlign,x);
  assert.equal(api.clean(group,{nameAlign:'url(https://example.invalid/)'}).nameAlign,'left');
 }
 const state=api.read();state.list.nameAlign='right';state.detail.nameAlign='center';assert.equal(api.save(state),true);assert.equal(api.read().list.nameAlign,'right');assert.equal(api.read().detail.nameAlign,'center');assert.equal(api.read().liveEnabled.list,false);
});
