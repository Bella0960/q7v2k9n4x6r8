import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const native=readFileSync(new URL('../inspect-phone/inspect-native-view.js',import.meta.url),'utf8');
const feature=readFileSync(new URL('../inspect-phone/inspect-feature.js',import.meta.url),'utf8');
const phone=readFileSync(new URL('../inspect-phone/phone.html',import.meta.url),'utf8');
const skin=readFileSync(new URL('../inspect-phone/inspect-native.css',import.meta.url),'utf8');
const personaWeb=readFileSync(new URL('../inspect-phone/inspect-persona-web.js',import.meta.url),'utf8');

function boot(role={id:'native-1',name:'小叶',description:'在校大学生',relationship:'朋友'}, profile={}) {
  const handlers={},saved=new Map();
  function elem(id) {
    return {innerHTML:'',textContent:'',scrollTop:0,scrollHeight:660,
      classList:{add(){},remove(){}},
      addEventListener(evt,fn){handlers[id+':'+evt]=fn;}};
  }
  const grid=elem('grid'),dock=elem('dock'),body=elem('body'),layer=elem('layer'),title=elem('title'),
    back=elem('back'),reload=elem('reload');
  const document={
    querySelector:q=>q==='.grid'?grid:dock,
    getElementById:q=>q==='appBack'?back:reload
  };
  const storage={
    getItem:k=>saved.has(k)?saved.get(k):null,
    setItem(k,v){saved.set(k,String(v));}
  };
  const window={PhoneStorage:{getApiConfig(){return {};},result:{getMyProfile(){return {ok:true,value:profile};}}}};
  const ctx={window,document,localStorage:storage,Date,Math,JSON,Number,String,Array,Object,console};
  vm.runInNewContext(native,ctx);vm.runInNewContext(personaWeb,ctx);vm.runInNewContext(feature,ctx);
  window.InspectPhoneFeature.mount({role,requestedId:role.id,appLayer:layer,appBody:body,appTitle:title});
  const event=(scope,sel,kind,val)=>{
    const cb=handlers[scope+':click'];
    assert.equal(typeof cb,'function');
    cb({target:{closest(q){
      if(q!==sel)return null;
      return {dataset:kind==='detail'?{detail:val.kind,index:String(val.index)}:{[kind]:val}};
    }}});
  };
  function action(x){event('body','[data-action]','action',x);}
  function app(x){event(x==='chat'||x==='browser'?'dock':'grid','[data-app]','app',x);}
  function detail(kind,index=0){event('body','[data-detail]','detail',{kind,index});}
  function tab(x){event('body','[data-native-tab]','nativeTab',x);}
  function submit(formId,values){
    const h=handlers['body:submit'];
    h({target:{id:formId,querySelector(sel){
      const k=sel.match(/name=([\w-]+)/);
      return k?{value:values[k[1]]}:null;
    }},preventDefault(){}});
  }
  function unlockAll(){
    window.InspectPhoneFeature.onUnlock();action('grant');action('all');action('start');
  }
  const read=()=>JSON.parse(saved.get(window.InspectPhoneFeature.storyKey(role.id)));
  return {body,title,saved,window,unlockAll,action,app,detail,tab,submit,read,
    back(){handlers['back:click']({});},
    reload(){handlers['reload:click']({});}};
}

test('真手机壳内载入新的应用模块与样式，保持上滑解锁',()=>{
  assert.match(phone,/inspect-native-view\.js\?v=1225white1/);
  assert.match(phone,/inspect-native\.css\?v=1225white1/);
  assert.match(phone,/id="appReload"/);
  assert.match(phone,/SWIPE_UP_THRESHOLD_PX = 36/);
  assert.match(skin,/\.nv-chat-detail/);
  assert.match(skin,/\.nv-note-editor/);
  assert.match(skin,/\.nv-forum-article/);
});

test('微信有会话列表、可返回的聊天详情、通讯录、发现和底部导航',()=>{
  const u=boot();u.unlockAll();u.app('chat');
  assert.match(u.body.innerHTML,/nv-chat-list/);
  assert.match(u.body.innerHTML,/nv-tabbar/);
  u.detail('chat',0);
  assert.match(u.body.innerHTML,/nv-bubbles/);
  assert.match(u.body.innerHTML,/inspectCompose/);
  u.back();assert.match(u.body.innerHTML,/nv-chat-list/);
  u.tab('contacts');assert.equal(u.title.textContent,'通讯录');
  u.tab('discover');assert.equal(u.title.textContent,'发现');
  u.detail('switch-moments');assert.equal(u.title.textContent,'朋友圈');
});

test('备忘录点进完整原文，离线刷新保留真实旧记录不制造新样例',()=>{
  const u=boot();u.unlockAll();u.app('notes');
  assert.match(u.body.innerHTML,/nv-notes-index/);
  u.detail('note',0);assert.match(u.body.innerHTML,/nv-note-editor/);assert.match(u.body.innerHTML,/nv-paper-body/);
  assert.ok(u.body.innerHTML.length>450);
  const before=u.read().sections.notes;
  for(let i=0;i<6;i++)u.reload();
  assert.deepEqual(u.read().sections.notes,before);
  assert.match(u.body.innerHTML,/原记录保留/);
  u.back();u.detail('note',0);assert.match(u.body.innerHTML,/nv-note-editor/);
});
test('论坛进入完整帖子及评论，离线刷新不生成假帖也不删除历史',()=>{
  const u=boot();u.unlockAll();u.app('forum');assert.match(u.body.innerHTML,/nv-forum-card/);
  u.detail('post',0);assert.match(u.body.innerHTML,/nv-forum-article/);assert.match(u.body.innerHTML,/nv-comment/);
  u.back();const before=u.read().sections.forum;
  for(let i=0;i<3;i++)u.reload();
  assert.deepEqual(u.read().sections.forum,before);
  u.detail('post',0);assert.match(u.body.innerHTML,/nv-forum-article/);
});

test('钱包、相册、音乐、地图、浏览器各自具备可进入的详情页',()=>{
  const u=boot();u.unlockAll();
  for(const [app,kind,selector] of [
    ['wallet','transaction','nv-receipt'],
    ['album','photo','nv-photo-full'],
    ['music','track','nv-player'],
    ['map','stop','nv-sheet'],
    ['moments','moment','nv-sheet']
  ]) {
    u.app(app);u.detail(kind,0);
    assert.match(u.body.innerHTML,new RegExp(selector),app+' 应具有详情页');
    u.back();
  }
  u.app('browser');
  assert.match(u.body.innerHTML,/inspectBrowserSearch/);
  u.submit('inspectBrowserSearch',{query:'如何给女朋友买鲜花'});
  assert.match(u.body.innerHTML,/nv-web-result-row/);
  u.detail('browser-result',0);
  assert.match(u.body.innerHTML,/nv-browser-article/);
  u.back();assert.match(u.body.innerHTML,/nv-web-result-row/);
  u.app('device');assert.match(u.body.innerHTML,/nv-settings-owner/);
});

test('虚构角色内容始终经过 HTML 转义，不能变成脚本',()=>{
  const u=boot();u.unlockAll();
  const state=u.read(),key=u.window.InspectPhoneFeature.storyKey(state.roleId);
  state.sections.notes.notes[0].text='<img src=x onerror=alert(1)>';
  // Remount creates a fresh view state and reads the edited safe display fixture.
  u.saved.set(key,JSON.stringify(state));
  const escaped=u.window.InspectPhoneNative.render({
    app:'notes',view:{kind:'note',index:0},section:state.sections.notes,roleName:'小叶'
  });
  assert.ok(escaped.body.includes('&lt;img'));
  assert.ok(!escaped.body.includes('<img'));
});


test('底部导航使用真实固定布局，不再作为普通内容流中间的 sticky 元素',()=>{
  assert.match(native,/footer='<nav class="nv-tabbar"/);
  assert.match(native,/'<div class="nv-content">'\+body\+'<\/div>'\+footer/);
  assert.match(skin,/\.native-surface \.nv-app/);
  assert.match(skin,/\.native-surface \.nv-content/);
  assert.match(skin,/\.native-surface \.nv-tabbar/);
  assert.match(skin,/position:relative;\s*flex:0 0 60px/);
  assert.match(skin,/\.phone\{grid-template-rows:minmax\(0,1fr\)!important\}/);
  assert.match(skin,/\.phone>\.statusbar\{display:none!important\}/);
  assert.match(skin,/\.nv-contact\[hidden\]\{display:none!important\}/);
});

test('微信联系人显示自然昵称，并且搜索栏是可输入的而非纯装饰',()=>{
  const u=boot();u.unlockAll();u.app('chat');
  assert.match(u.body.innerHTML,/data-native-search/);
  assert.match(u.body.innerHTML,/阿诺/);
  assert.doesNotMatch(u.body.innerHTML,/>高中好友阿诺</);
  u.tab('contacts');
  assert.match(u.body.innerHTML,/data-native-search/);
  assert.match(feature,/addEventListener\('input'/);
});

test('inspect shell precaches the same script and stylesheet revisions as phone.html', () => {
  const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const shell = worker.slice(worker.indexOf('const APP_SHELL = ['), worker.indexOf('];', worker.indexOf('const APP_SHELL = [')));
  const entries = new Set([...shell.matchAll(/['"]([^'"]+\.(?:js|css)(?:\?[^'"]*)?)['"]/g)]
    .map(match => new URL(match[1], 'https://app.test/').href));
  for (const [, path] of phone.matchAll(/(?:src|href)="(\.[^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)) {
    assert.ok(entries.has(new URL(path, 'https://app.test/inspect-phone/phone.html').href), path);
  }
});

test('查手机用已授权角色和当前用户头像，包括超过6000字符的上传图片；不写回剧情缓存',()=>{
  const roleAvatar='data:image/png;base64,'+'A'.repeat(12000);
  const userAvatar='data:image/png;base64,'+'B'.repeat(12000);
  const u=boot({id:'avatar-a',name:'甲',relationship:'朋友',avatarUrl:roleAvatar},{avatar:userAvatar});
  u.unlockAll();u.app('chat');
  assert.ok(u.body.innerHTML.includes('src="'+userAvatar+'"'));
  u.detail('chat',0);
  assert.match(u.body.innerHTML,/nv-message owner[^>]*><span class="nv-avatar/);
  assert.ok(u.body.innerHTML.includes('src="'+roleAvatar+'"'));
  assert.ok(u.body.innerHTML.includes('src="'+userAvatar+'"'));
  u.back();u.tab('me');
  assert.ok(u.body.innerHTML.includes('src="'+roleAvatar+'"'));
  assert.ok(!JSON.stringify(u.read()).includes(userAvatar));
  const other=boot({id:'avatar-b',name:'乙',relationship:'朋友',avatar:'javascript:alert(1)'},{avatar:'javascript:alert(1)'});
  other.unlockAll();other.app('chat');other.detail('chat',0);
  assert.doesNotMatch(other.body.innerHTML,/src="javascript:|AAAAAA|BBBBBB/);
});

test('私密备忘和相册经角色许可后不再要求猜剧情密码，仍保留关系限制和私密详情门槛',()=>{
  const u=boot({id:'private-a',name:'甲',relationship:'朋友',affection:85});
  u.unlockAll();u.app('notes');
  assert.doesNotMatch(u.body.innerHTML,/输入密码|剧情密码|inspectPinForm/);
  const direct=u.window.InspectPhoneNative.render({app:'notes',view:{kind:'locked-note',index:0},section:u.read().sections.notes,unlockedNotes:false,revealCount:3});
  assert.equal(direct,null);
  u.action('notesPin');assert.match(u.body.innerHTML,/data-detail="locked-note"/);
  u.detail('locked-note',0);assert.match(u.body.innerHTML,/nv-note-editor/);
  u.back();u.app('album');
  assert.doesNotMatch(u.body.innerHTML,/输入.*密码|inspectPinForm/);
  u.action('albumPin');assert.match(u.body.innerHTML,/data-detail="hidden-photo"/);
  u.detail('hidden-photo',0);assert.match(u.body.innerHTML,/nv-photo-full/);
  const noAlbum=u.window.InspectPhoneNative.render({app:'album',view:{kind:'hidden-photo',index:0},section:u.read().sections.album,unlockedAlbum:false,revealCount:3});
  assert.equal(noAlbum,null);
  const limited=boot({id:'private-b',name:'乙',relationship:'朋友',affection:40});
  limited.unlockAll();limited.app('album');limited.action('albumPin');
  assert.doesNotMatch(limited.body.innerHTML,/data-detail="hidden-photo"/);
});

test('备忘录时间不可被左侧内容挤压，右列不截断且允许必要时折行',()=>{
  assert.match(skin,/\.nv-note-time\{[^}]*flex:0 0 auto[^}]*white-space:nowrap/);
  assert.match(skin,/\.nv-note-row[^}]*\{[^}]*flex-wrap:wrap/);
});
