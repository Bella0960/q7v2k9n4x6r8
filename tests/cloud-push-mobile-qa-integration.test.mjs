import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import {maskRoleWireId} from '../worker/lib/mask-role-partition.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const swSource = read('sw.js');
const atomicSource = read('shared/js/phone/chat-history-atomic.js');
const inboxSource = read('shared/js/cloud-push-atomic-inbox.js');
const appSource = read('worker/lib/app.js');
const clientSource = read('shared/js/cloud-push-client.js');
const ACCOUNT = 'MAO-ABCDEFGHIJKL';
const OTHER = 'MAO-MNOPQRSTUVWX';
const ROLE = 'role-synthetic';
const MESSAGE_ID = 'message_0000000000001';

function swHarness({ session = ACCOUNT, online = true, preview=null, accountRole='user', routing=null } = {}) {
  const listeners = new Map(), notices = [], opened = [], requests = [];
  const self = {
    location: { origin: 'https://preview.mao520.com' },
    registration: {
      scope: 'https://preview.mao520.com/',
      async showNotification(title, data) { notices.push({ title, options: data }); }
    },
    addEventListener(name, callback) { listeners.set(name, callback); },
    skipWaiting: async () => {},
    clients: {
      matchAll: async () => [],
      openWindow: async url => { opened.push(url); }
    }
  };
  const fetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (!online) throw Error('offline');
    return { ok: true, json: async () => ({
      account: { id: session, status: 'active', role: accountRole }
    }) };
  };
  const cacheKeys=[], databaseNames=[];
  const indexedDB={open(name){databaseNames.push(name);const req={};const isRouting=name.endsWith('__mao_mask_routing_v1__');queueMicrotask(()=>{
    if(isRouting&&!routing){req.transaction={abort(){queueMicrotask(()=>req.onerror());}};req.onupgradeneeded();return;}
    req.result={close(){},transaction(){const tx={objectStore(){return {get(id){if(!isRouting)cacheKeys.push(id);const command={result:isRouting?routing:preview};queueMicrotask(()=>tx.oncomplete());return command;}}}};return tx;}};req.onsuccess();});return req;}};
  runInNewContext(swSource, { self, URL, fetch, console, caches:{}, indexedDB, Response, setTimeout, clearTimeout, crypto:webcrypto, TextEncoder });
  return {
    notices, opened, requests, cacheKeys, databaseNames,
    async push(payload, empty = false) {
      let task;
      listeners.get('push')({
        data: empty ? null : { json: () => payload },
        waitUntil(value) { task = value; }
      });
      assert.ok(task, 'push must use event.waitUntil');
      await task;
    },
    async click(data, fields = {}) {
      let task;
      listeners.get('notificationclick')({
        notification: { data, ...fields, close() {} },
        waitUntil(value) { task = value; }
      });
      assert.ok(task, 'click must use event.waitUntil');
      await task;
    }
  };
}

test('v157 shows sender and message but strips visible origin and ignores unsafe click routes', async () => {
  const h = swHarness();
  await h.push({ type: 'chat_message', accountId: ACCOUNT, roleId: ROLE,
    url: 'https://secret.example.com/credentials',
    title: '小狐狸 https://preview.mao520.com',
    body: '我到家啦 https://secret.example.com/credentials 你呢？',
    tag: 'safe_test_01' });
  assert.equal(h.notices.length, 1);
  assert.equal(h.notices[0].title, '小狐狸');
  assert.equal(h.notices[0].options.body, '我到家啦 你呢？');
  assert.deepEqual(Object.keys(h.notices[0].options.data).sort(),
    ['accountId', 'kind', 'roleId']);
  assert.doesNotMatch(JSON.stringify(h.notices[0]), /https?:\/\/|secret|credentials|mao520/);
  await h.click({ ...h.notices[0].options.data, url: 'https://external.invalid/hijack' });
  assert.deepEqual(h.opened, [
    'https://preview.mao520.com/chat/v21/r21.html?chat=role-synthetic&type=role&account=MAO-ABCDEFGHIJKL&maskRoute=unpartitioned-v1'
  ]);
});

test('cloud inbox remains generic unless this device explicitly opted in and has the same account and role',async()=>{
  const payload={type:'chat_message',accountId:ACCOUNT,roleId:ROLE,cloudInbox:true,title:'不应信任的远端角色名',body:'今天有点冷，记得穿外套。 https://secret.example.uk/path ftp://secret.invalid/ 127.0.0.1:8080'};
  const generic=swHarness();await generic.push(payload);assert.equal(generic.notices[0].title,'角色消息');assert.equal(generic.notices[0].options.body,'打开查看新消息');
  const record={version:1,accountId:ACCOUNT,enabled:true,roles:[[ROLE,'本机小狐狸'],['different','其他角色']]};
  const opted=swHarness({preview:record});await opted.push(payload);
  assert.equal(opted.notices[0].title,'本机小狐狸');assert.match(opted.notices[0].options.body,/今天有点冷/);
  assert.doesNotMatch(opted.notices[0].options.body,/example|ftp:|127\.0\.0\.1|https?:/);
  assert.equal(opted.cacheKeys[0],ACCOUNT);
  assert.equal(opted.databaseNames.find(n=>n.endsWith('mao-local-role-preview-v1')),('__mao_account_v1__'+ACCOUNT+'__').repeat(2)+'mao-local-role-preview-v1');
  const founder=swHarness({preview:record,accountRole:'super_admin'});await founder.push(payload);assert.equal(founder.databaseNames.find(n=>n.endsWith('mao-local-role-preview-v1')),'mao-local-role-preview-v1');
  assert.deepEqual(Object.keys(opted.notices[0].options.data).sort(),['accountId','cloudInbox','kind','roleId']);
  await opted.click(opted.notices[0].options.data);assert.match(opted.opened[0],/r21\.html\?chat=role-synthetic&type=role&account=MAO-ABCDEFGHIJKL/);
  for(const preview of [{...record,enabled:false},{...record,accountId:OTHER},{...record,roles:[['different','不属于本角色']]}]){
    const h=swHarness({preview});await h.push(payload);assert.equal(h.notices[0].title,'角色消息');assert.equal(h.notices[0].options.body,'打开查看新消息');
  }
  const invalidAccount=swHarness({preview:record,session:OTHER});await invalidAccount.push(payload);assert.equal(invalidAccount.notices.length,0);
});
test('empty and explicit diagnostics are link-free even when sleeping PWA has no cookie', async () => {
  const h = swHarness({ session: OTHER, online: false });
  await h.push(null, true);
  await h.push({ type: 'test', body: 'PRIVATE', url: 'https://external.invalid' });
  assert.equal(h.notices.length, 2);
  for (const notice of h.notices) {
    assert.equal(notice.title, '推送测试');
    assert.deepEqual(JSON.parse(JSON.stringify(notice.options.data)), { kind: 'test' });
    assert.doesNotMatch(JSON.stringify(notice), /https?:\/\/|PRIVATE|external/);
  }
  await h.click(h.notices[0].options.data);
  assert.deepEqual(h.opened, ['https://preview.mao520.com/settings/settings.html?page=04']);
  assert.equal(h.requests.length, 0);
});

test('legacy no-data local self-test routes only with exact historical metadata', async () => {
  const fields={tag:'maomao-local-1760000000000',title:'MAOMAO · 本机通知自检',body:'这条通知由当前浏览器生成，不依赖云端服务器。'};
  const h=swHarness({online:false});
  await h.click(null,fields);
  assert.deepEqual(h.opened,['https://preview.mao520.com/settings/settings.html?page=04']);
  for(const bad of [{tag:'maomao-local-whatever'},{title:'other'},{body:'other'}]){
    const rejected=swHarness({online:false});
    await rejected.click(null,{...fields,...bad});
    assert.deepEqual(rejected.opened,[]);
  }
  const role=swHarness({session:OTHER});
  await role.click({kind:'chat_message',accountId:ACCOUNT,roleId:ROLE},fields);
  assert.deepEqual(role.opened,[]);
  const arbitrary=swHarness({online:false});
  await arbitrary.click({},fields);
  assert.deepEqual(arbitrary.opened,[]);
});

test('session switch and invalid role suppress chat notices and click; legacy URL never opens external site', async () => {
  const h = swHarness({ session: OTHER });
  await h.push({ type: 'chat_message', accountId: ACCOUNT, roleId: ROLE });
  assert.equal(h.notices.length, 0);
  await h.click({ kind: 'chat_message', accountId: ACCOUNT, roleId: ROLE });
  assert.deepEqual(h.opened, []);
  const active = swHarness();
  await active.click({ accountId: ACCOUNT, url: 'https://external.invalid/private' });
  assert.deepEqual(active.opened, ['https://preview.mao520.com/index.html']);
  await active.push({ type: 'chat_message', accountId: ACCOUNT, roleId: 'role\nwrong' });
  assert.equal(active.notices.length, 0);
});

function localHarness({ initial = [{ role: 'user', text: 'original', mid: 'first' }],
  quota = false, account = ACCOUNT, scope = true } = {}) {
  const values = new Map();
  if (initial !== undefined) values.set('chat_history_' + ROLE, JSON.stringify(initial));
  const storage = {
    getItem(k) { return values.has(k) ? values.get(k) : null; },
    setItem(k,v) {
      if (quota) { const err = Error('quota exceeded'); err.name = 'QuotaExceededError'; throw err; }
      values.set(k, String(v));
    }
  };
  const docEvents=new Map(),windowEvents=new Map();let interval=0,cleared=0,tick;
  const document = {
    visibilityState: 'visible',
    querySelector: q => q === 'meta[name="mao-account-id"]' ? { content: account } : null,
    addEventListener(k,f){docEvents.set(k,f);},removeEventListener(k){docEvents.delete(k);}
  };
  const locks = {
    requests: [],
    async query() { return { held: [] }; },
    async request(name, options, callback) {
      assert.equal(options.mode, 'exclusive');
      this.requests.push(name);
      return callback();
    }
  };
  class BroadcastChannelStub {
    constructor(name) { this.name = name; this.onmessage = null; }
    postMessage() {}
    close() {}
  }
  const navigator = { locks, onLine: true };
  const win = {
    document, navigator, localStorage: storage, BroadcastChannel: BroadcastChannelStub,
    __MAO_ACCOUNT_SCOPE__: scope ? { accountId: account, ready: true } : undefined,
    setInterval(fn) { tick=fn;return ++interval; }, clearInterval() {tick=null;cleared++;},
    addEventListener(k,f){windowEvents.set(k,f);},removeEventListener(k){windowEvents.delete(k);}
  };
  runInNewContext(atomicSource, { window: win });
  runInNewContext(inboxSource, { window: win, console });
  let pending = {
    serverMessageId: MESSAGE_ID, characterId: ROLE,
    payload: { type: 'text', text: 'synthetic reply' }, createdAt: 1732400000000
  };
  let acked = 0, rendered = 0;
  const cloud = {
    _internal: { readDevice: () => ({ deviceId: 'synthetic-device' }) },
    async receiveCharacterOutboundMessages(role, persist, limit) {
      assert.equal(role, ROLE);
      assert.equal(limit, 10);
      if (await persist(pending.payload, pending)) acked++;
      return { saved: acked };
    }
  };
  const inbox = win.MaomaoCloudAtomicInbox.create({
    accountId: ACCOUNT, roleId: ROLE, cloud,
    verifySession: async () => account === ACCOUNT,
    onSaved: () => rendered++
  });
  return {
    inbox, storage, locks, values, win,
    setVisibility(value){document.visibilityState=value;docEvents.get('visibilitychange')?.();},
    tick(){return tick();},get interval(){return interval;},get cleared(){return cleared;},
    get acked() { return acked; },
    get rendered() { return rendered; },
    quota(value) { quota = value; },
    pending(value) { pending = value; }
  };
}

test('cloud inbox uses existing v156 atomic writer and ACKs only after exact readback', async () => {
  const f = localHarness();
  await f.inbox.sync();
  const rows = JSON.parse(f.storage.getItem('chat_history_' + ROLE));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].mid, 'first');
  assert.equal(rows[1].mid, 'cloud_' + MESSAGE_ID);
  assert.equal(rows[1].serverMessageId, MESSAGE_ID);
  assert.equal(rows[1].text, 'synthetic reply');
  assert.equal(f.acked, 1);
  assert.equal(f.rendered, 1);
  assert.ok(f.locks.requests.includes(
    'maomao:chat-history:' + encodeURIComponent(ACCOUNT) + ':' + ROLE));
  assert.ok(f.locks.requests.some(name =>
    name.startsWith('maomao:chat-history-peer:' + encodeURIComponent(ACCOUNT) + ':')));
  await f.inbox.sync();
  assert.equal(f.acked, 2);
  assert.equal(f.rendered, 1);
  assert.equal(JSON.parse(f.storage.getItem('chat_history_' + ROLE)).length, 2);
});

test('corrupt, missing, quota-limited history and wrong account fail closed with zero ACK', async () => {
  const corrupted = localHarness();
  corrupted.values.set('chat_history_' + ROLE, '{broken');
  await corrupted.inbox.sync();
  assert.equal(corrupted.acked, 0);
  assert.equal(corrupted.storage.getItem('chat_history_' + ROLE), '{broken');
  const missing = localHarness({ initial: undefined });
  missing.values.delete('chat_history_' + ROLE);
  await missing.inbox.sync();
  assert.equal(missing.acked, 0);
  const full = localHarness({ quota: true });
  await full.inbox.sync();
  assert.equal(full.acked, 0);
  assert.equal(JSON.parse(full.storage.getItem('chat_history_' + ROLE)).length, 1);
  const wrong = localHarness({ account: OTHER });
  await wrong.inbox.sync();
  assert.equal(wrong.acked, 0);
  const unavailable = localHarness({ scope: false });
  await unavailable.inbox.sync();
  assert.equal(unavailable.acked, 0);
});

test('role mismatch and serverMessageId conflict never append or ACK', async () => {
  const wrongRole = localHarness();
  wrongRole.pending({ serverMessageId: MESSAGE_ID, characterId: 'another-role',
    payload: { type: 'text', text: 'private' } });
  await wrongRole.inbox.sync();
  assert.equal(wrongRole.acked, 0);
  const dup = localHarness({ initial: [
    { mid: 'cloud_' + MESSAGE_ID, serverMessageId: MESSAGE_ID,
      role: 'assistant', text: 'different', source: 'cloud_autonomous' }
  ] });
  await dup.inbox.sync();
  assert.equal(dup.acked, 0);
  assert.equal(JSON.parse(dup.storage.getItem('chat_history_' + ROLE)).length, 1);
});

test('actual v157 builder includes sanitized sender/text and never adds clickable URLs', () => {
  const start = appSource.indexOf('export function safePushPreview(');
  const end = appSource.indexOf('\n}\n\n/**\n * Send due notifications', start);
  assert.ok(start !== -1 && end > start);
  const isolated = appSource.slice(start, end + 2).replace(/^export /gm, '');
  const builder = new Function('OWNER_USER_ID', isolated +
    '\nreturn buildOutboundPushPayload;')(ACCOUNT);
  const payload = builder({
    characterId: ROLE, serverMessageId: MESSAGE_ID, timestamp: 1732400000000,
    accountId: ACCOUNT, characterName: '小狐狸',
    messageText: '今天在下雨，别忘了带伞。 https://preview.mao520.com/'
  });
  assert.equal(payload.roleId, ROLE);
  assert.equal(payload.title, '小狐狸');
  assert.equal(payload.body, '今天在下雨，别忘了带伞。');
  for (const key of ['url', 'href', 'link', 'text']) {
    assert.equal(Object.prototype.hasOwnProperty.call(payload, key), false, key);
  }
  assert.doesNotMatch(payload.title + payload.body, /https?:\/\/|mao520|MAO-/i);
  assert.doesNotMatch(JSON.stringify(payload), /https?:\/\/|\.html|[?&]id=/i);
});

test('iPhone/iPad installed-standalone requirement and existing gesture-first permission stay in v156 client', () => {
  assert.match(clientSource, /!isAppleMobile\(\) \|\| isStandaloneApp\(\)/);
  const gesture = clientSource.indexOf('async function requestPushPermissionFromGesture()');
  const enable = clientSource.indexOf('async function enablePush(userInitiated, enrollmentToken)');
  const prerequisite = clientSource.indexOf('var prerequisites = await preparePushPrerequisites()', enable);
  assert.ok(gesture > -1 && enable > gesture && prerequisite > enable);
  assert.match(clientSource.slice(enable, prerequisite), /requestPushPermissionFromGesture\(\)/);
});


test('visible-only inbox timer is removed behind pages and restarted only on return',async()=>{
  const f=localHarness();f.inbox.start();assert.equal(f.interval,1);f.setVisibility('hidden');assert.equal(f.cleared,1);assert.equal(await f.inbox.sync(),null);f.setVisibility('visible');assert.equal(f.interval,2);f.inbox.stop();assert.equal(f.cleared,2);f.setVisibility('visible');assert.equal(f.interval,2);
});

test('server and SW remove fullwidth, IDN separator and invisible-format URL variants without altering ordinary message typography', async () => {
  const start = appSource.indexOf('export function safePushPreview(');
  const end = appSource.indexOf('\n}\n\n/**\n * Send due notifications', start);
  const builder = new Function('OWNER_USER_ID',appSource.slice(start,end+2).replace(/^export /gm,'')+'\nreturn buildOutboundPushPayload;')(ACCOUNT);
  const localName='小狐狸 👩‍❤️‍👩';
  const expected='今天，想你。我们见面吧！👩‍❤️‍👩';
  const variants=[
    'https://secret.example.com/path',
    'ｈｔｔｐｓ：／／ｓｅｃｒｅｔ．ｅｘａｍｐｌｅ／path',
    'h\u200bttps://secret.example.uk/path',
    'secret\u200d.example.com/path',
    'secret。example.com/path',
    'secret｡example.com/path',
    'secret@example.uk',
    '127.0.0.1:8080/path',
    '[2001:db8::1]:443/path',
    'localhost:8080/path',
    '域名.测试/path',
    'M\u200bAO-ABCDEFGHIJKL'
  ];
  for (const variant of variants) {
    const rawName=localName+' '+variant, rawBody=expected+' '+variant;
    const payload=builder({characterId:ROLE,serverMessageId:MESSAGE_ID,timestamp:1732400000000,accountId:ACCOUNT,characterName:rawName,messageText:rawBody});
    assert.equal(payload.title,localName,variant+' server name');
    assert.equal(payload.body,expected,variant+' server body');
    const h=swHarness({preview:{version:1,accountId:ACCOUNT,enabled:true,roles:[[ROLE,rawName]]}});
    // Feed the raw value directly too: SW is a second independent boundary,
    // including locally saved role names, not merely trusting the server.
    await h.push({...payload,cloudInbox:true,title:'not the verified local name',body:rawBody,url:'https://external.invalid'});
    assert.equal(h.notices.length,1);
    assert.equal(h.notices[0].title,localName,variant+' local name');
    assert.equal(h.notices[0].options.body,expected,variant+' local body');
    assert.deepEqual(Object.keys(h.notices[0].options.data).sort(),['accountId','cloudInbox','kind','roleId']);
    assert.equal(h.notices[0].options.icon,'./assets/mao-launcher-cat-192.png');
    assert.equal(h.notices[0].options.badge,'./assets/icon-192.png');
  }
});

test('notification branding uses the confirmed MAO manifest name and launcher cat, not a fabricated source label',async()=>{
  const manifest=JSON.parse(read('manifest.json'));
  assert.equal(manifest.name,'MAO');assert.equal(manifest.short_name,'MAO');
  assert.equal(manifest.display,'standalone');
  const h=swHarness();await h.push(null,true);
  assert.ok(manifest.icons.some(i=>i.src===h.notices[0].options.icon));
  assert.equal(h.notices[0].title,'推送测试');
  assert.deepEqual(Object.keys(h.notices[0].options.data),['kind']);
  const page=read('settings/cloud-push.html');
  assert.match(page,/仅创建网页快捷方式/);
  assert.match(page,/作为 Web App 打开/);
  assert.match(page,/此栏由浏览器／系统管理，应用不能隐藏/);
});

test('a block while waiting for the history lock prevents cloud write and ACK until unblocked', async () => {
  const f=localHarness();
  let blocked=false;
  f.win.PhoneStorage={BlockedRoles:{isBlocked:id=>id===ROLE && blocked}};
  const request=f.locks.request.bind(f.locks);
  f.locks.request=(...args)=>{blocked=true;return request(...args);};
  await f.inbox.sync();
  assert.equal(f.acked,0);
  assert.equal(f.rendered,0);
  assert.equal(JSON.parse(f.storage.getItem('chat_history_'+ROLE)).length,1);
  f.locks.request=request;
  blocked=false;
  await f.inbox.sync();
  assert.equal(f.acked,1);
  assert.equal(f.rendered,1);
});

test('opening a blocked role resumes inbox on the first timer tick after unblocking', async () => {
  const f=localHarness();
  let blocked=true;
  f.win.PhoneStorage={BlockedRoles:{isBlocked:()=>blocked}};
  f.inbox.start();
  assert.equal(f.interval,1);
  await f.tick();
  assert.equal(f.acked,0);
  blocked=false;
  await f.tick();
  assert.equal(f.acked,1);
  f.inbox.stop();
});

async function lifeFixture(){
  const h=localHarness(),w=h.win;
  w.document.currentScript={src:'https://preview.mao520.com/shared/js/role-life-sync.js'};
  w.dispatchEvent=()=>{};
  const request=w.navigator.locks.request.bind(w.navigator.locks);
  w.navigator.locks.request=(name,opts,fn)=>typeof opts==='function'?opts():request(name,opts,fn);
  h.values.set('ai_custom_characters',JSON.stringify([{id:ROLE,name:'澈'}]));
  let synced;
  w.MaomaoCloud={syncPublicMoment:async(id,data)=>{assert.equal(id,ROLE);synced=data;}};
  runInNewContext(read('shared/js/role-life-sync.js'),{window:w,document:w.document,localStorage:h.storage,
    crypto,TextEncoder,navigator:w.navigator,location:{pathname:'/chat/chat/cloud-inbox.html'},CustomEvent:class{}});
  w.MaoRoleLife.remember(ROLE,{revision:1,posts:true,comments:true});
  const owner={authorId:'me',id:'post0',visibility:'public',content:'周末去看展',time:Date.now()};
  const restricted={...owner,id:'post1',visibility:'custom',content:'私密文字',time:Date.now()+1};
  h.values.set('moments',JSON.stringify([restricted,owner]));
  await w.MaoRoleLife.share(ROLE);
  assert.equal(synced.excerpt,owner.content);
  const payload={type:'role_activity',text:'等你。',post:'画室的晚霞。',comment:'周六见。',target:synced.target,cloudContextRevision:1};
  h.pending({serverMessageId:MESSAGE_ID,characterId:ROLE,payload,createdAt:Date.now()});
  return {...h,h,owner,payload};
}
test('role life restores an offline turn exactly once into the right three destinations',async()=>{
  const {h}=await lifeFixture();
  await h.inbox.sync();await h.inbox.sync();
  assert.equal(h.acked,2);
  const list=JSON.parse(h.values.get('moments'));
  assert.equal(list.length,3);assert.equal(list[0].authorId,ROLE);assert.equal(list[0].content,'画室的晚霞。');
  assert.equal(list[1].commentList,undefined);assert.equal(list[2].commentList.length,1);
  assert.equal(list[2].commentList[0].content,'周六见。');
  const history=JSON.parse(h.values.get('chat_history_'+ROLE));
  assert.equal(history.length,2);assert.equal(history.at(-1).text,'等你。');
});
test('role life refuses stale scope and blocks, never comments on changed text or creates empty chat',async()=>{
  const {h,owner,payload}=await lifeFixture();
  payload.text='';delete payload.post;
  h.values.set('moments',JSON.stringify([{...owner,content:'改了内容'}]));
  h.values.set('chat_blocked_ids',JSON.stringify([ROLE]));
  await h.inbox.sync();assert.equal(h.acked,0);
  h.values.delete('chat_blocked_ids');
  h.win.__MAO_ACCOUNT_SCOPE__.accountId='MAO-AAAAAAAAAAAA';
  await h.inbox.sync();assert.equal(h.acked,0);
  h.win.__MAO_ACCOUNT_SCOPE__.accountId=ACCOUNT;
  await h.inbox.sync();assert.equal(h.acked,1);
  assert.equal(JSON.parse(h.values.get('moments'))[0].commentList,undefined);
  assert.equal(JSON.parse(h.values.get('chat_history_'+ROLE)).length,1);
});

test('mask notification rejects inactive, pending and legacy-to-new routing; wire target stays opaque until current role resolution',async()=>{
 const a=await maskRoleWireId('mask_a',ROLE),b=await maskRoleWireId('mask_b',ROLE);
 const base={type:'chat_message',accountId:ACCOUNT,roleId:a,cloudInbox:true,title:'remote',body:'role A text'};
 const record={version:1,accountId:ACCOUNT,state:'active',activeId:'mask_a',legacyOwnerId:'old_mask'};
 const active=swHarness({routing:record,preview:{version:1,accountId:ACCOUNT,enabled:true,roles:[[ROLE,'角色甲']]}});
 await active.push(base);assert.equal(active.notices.length,1);assert.equal(active.notices[0].title,'角色甲');
 assert.ok(active.databaseNames.includes(('__mao_account_v1__'+ACCOUNT+'__').repeat(2)+'__mao_mask_v1__6_mask_a__mao-local-role-preview-v1'));
 await active.click(active.notices[0].options.data);
 assert.equal(new URL(active.opened[0]).searchParams.get('cloudWire'),a);
 assert.match(active.opened[0],/chat\/v21\/home/);
 for(const route of [null,{...record,state:'pending'},{...record,activeId:'mask_b'}]){
   const h=swHarness({routing:route});await h.push(base);await h.click({kind:'chat_message',accountId:ACCOUNT,roleId:a});assert.equal(h.notices.length,0);assert.equal(h.opened.length,0);
 }
 const other=swHarness({routing:record});
 await other.push({...base,roleId:b});await other.push({...base,roleId:ROLE});
 assert.equal(other.notices.length,0);
 const legacy=swHarness({routing:{...record,activeId:'old_mask'}});await legacy.push({...base,roleId:ROLE});
 assert.equal(legacy.notices.length,1);
});
