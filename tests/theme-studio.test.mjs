import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source = readFileSync(new URL('../shared/js/theme-studio-runtime.js',import.meta.url),'utf8');
function boot(path='/chat/chat/chat.html',storage=new Map()){
  const attrs={};const styles=new Map();
  const shell={
    setAttribute(k,v){attrs[k]=v;},
    removeAttribute(k){delete attrs[k];},
    style:{setProperty(k,v){styles.set(k,v);},removeProperty(k){styles.delete(k);}}
  };
  const callbacks={};
  const context={
    localStorage:{getItem(k){return storage.has(k)?storage.get(k):null;},
      setItem(k,v){storage.set(k,v);}},
    location:{pathname:path},
    document:{readyState:'complete',querySelector(s){return s.includes('.phone-mockup')||s.includes('#phone')?shell:null;}},
    addEventListener(k,cb){callbacks[k]=cb;}
  };
  context.window=context;vm.runInNewContext(source,context);
  return {api:context.MAOMAOThemeStudio,styles,attrs,storage,callbacks};
}
test('empty config preserves existing chat and list style',()=>{
  const list=boot('/chat/chat/chat.html'),detail=boot('/chat/chat/chat-detail.html');
  assert.equal(list.attrs['data-ts-list'],undefined);
  assert.equal(detail.attrs['data-ts-detail'],undefined);
  assert.equal(list.styles.size,0);
});
test('enabled studio groups apply opt-in; disabled groups stay Archive V19',()=>{
  const storage=new Map(),app=boot('/theme-studio/theme-studio.html',storage);
  const next=app.api.read();next.enabled.list=true;next.list.itemRadius=6;next.detail.chatBg='#000000';
  assert.equal(app.api.save(next),true);
  const list=boot('/chat/chat/chat.html',storage),detail=boot('/chat/chat/chat-detail.html',storage);
  assert.equal(list.attrs['data-ts-list'],'1','enabled list group applies');
  assert.equal(list.styles.get('--ts-list-item-radius'),'6px');
  assert.equal(detail.attrs['data-ts-detail'],undefined,'detail not enabled stays default');
  assert.equal(detail.styles.size,0);
  const liveList=boot('/chat/v21/home.html',storage),liveDetail=boot('/chat/v21/r21.html',storage);
  assert.equal(liveList.attrs['data-ts-list'],'1','live home surface receives list group');
  assert.equal(liveDetail.attrs['data-ts-detail'],undefined);
  assert.equal(list.api.read().list.itemRadius,6,'saved legacy value remains recoverable');
  assert.equal(list.api.read().detail.chatBg,'#000000','saved detail value remains recoverable');
  assert.equal(boot('/forum/forum.html',storage).styles.size,0);
});
test('saved values are allowlisted and clamped; imported script-like strings never become live V19 CSS',()=>{
  const s=boot(),state=s.api.read();
  state.enabled.detail=true;
  state.detail.headerBg='url(javascript:alert(1))';
  state.detail.inputRadius=50000;
  assert.equal(s.api.save(state),true);
  const detail=boot('/chat/chat/chat-detail.html',s.storage);
  assert.equal(detail.api.read().detail.headerBg,'#FFFFFF');
  assert.equal(detail.api.read().detail.inputRadius,32);
  assert.equal(detail.styles.get('--ts-detail-input-radius'),'32px','clamped value applies when enabled');assert.equal(detail.styles.get('--ts-detail-header-bg'),'#FFFFFF','script-like color sanitized');
});
test('storage failures are visible to callers',()=>{
  const s=boot();s.api.save=s.api.save;
  const context={localStorage:{getItem(){return null;},setItem(){throw new Error('QuotaExceededError');}},
    location:{pathname:'/forum/forum.html'},document:{readyState:'complete',querySelector(){return null;}},
    addEventListener(){}};
  context.window=context;vm.runInNewContext(source,context);
  assert.equal(context.MAOMAOThemeStudio.save(context.MAOMAOThemeStudio.read()),false);
});
test('legacy beauty keys and role settings are never written by studio adapter',()=>{
  const s=boot(),data=s.api.read();data.enabled.list=true;
  assert.equal(s.api.save(data),true);
  assert.deepEqual([...s.storage.keys()],['maomao_theme_studio_v1']);
});

test('phone viewport and safe-area layout exist without a separate desktop app',()=>{
  const html=readFileSync(new URL('../theme-studio/theme-studio.html',import.meta.url),'utf8');
  const css=readFileSync(new URL('../theme-studio/studio.css',import.meta.url),'utf8');
  assert.match(html,/viewport-fit=cover/);
  assert.match(html,/data-tab="list"/);
  assert.match(html,/data-tab="detail"/);
  assert.match(html,/data-tab="bubble"/);
  assert.match(css,/height:100dvh/);
  assert.match(css,/safe-area-inset-bottom/);
  assert.match(css,/-webkit-overflow-scrolling:touch/);
});
test('runtime CSS is opt-in and scoped to native chat pages',()=>{
  const css=readFileSync(new URL('../shared/css/theme-studio-runtime.css',import.meta.url),'utf8');
  assert.match(css,/data-ts-list="1"/);
  assert.match(css,/data-ts-detail="1"/);
  assert.doesNotMatch(css,/(group-composer|group-settings|groupModal)/);
  const launcher=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(launcher,/data-drag="app_theme_studio"/);
  assert.match(launcher,/addThemeStudioShortcut/);
});

test('Archive V19 runtime clears its own list variables while preserving detail and role variables',()=>{
  const storage=new Map();
  const app=boot('/chat/chat/chat.html',storage);
  app.styles.set('--ts-list-item-radius','6px');
  app.styles.set('--ts-list-header-bg','#111111');
  app.styles.set('--ts-detail-chat-bg','#000000');
  app.styles.set('--chat-bubble-my-bg','#abcdef');
  app.api.apply();
  assert.equal(app.attrs['data-ts-list'],undefined);
  assert.equal(app.attrs['data-ts-detail'],undefined);
  assert.equal(app.styles.has('--ts-list-item-radius'),false);
  assert.equal(app.styles.has('--ts-list-header-bg'),false);
  assert.equal(app.styles.has('--ts-detail-chat-bg'),true,'list runtime does not own detail variables');
  assert.equal(app.styles.get('--ts-detail-chat-bg'),'#000000');
  assert.equal(app.styles.get('--chat-bubble-my-bg'),'#abcdef');
});
