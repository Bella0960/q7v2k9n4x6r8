import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const root = {};
vm.runInNewContext(fs.readFileSync(new URL('../shared/js/phone/moments-chat-action.js', import.meta.url), 'utf8'), { window: root });
const action = root.MomentsChatAction;
test('only explicit posting requests are accepted', () => {
  for (const text of ['你发一个朋友圈吧','发一条动态','请你自动发个朋友圈','发个朋友圈给我看看','你发朋友圈可以吗','今天看完书，你发一条关于阅读的朋友圈吧','把今天的心情写成一条朋友圈']) assert.equal(action.requestsPost(text), true, text);
  for (const text of ['怎么发朋友圈','不要发朋友圈','你发朋友圈了吗','发朋友圈不太好','我想发朋友圈','帮我发我自己的朋友圈','他说发朋友圈']) assert.equal(action.requestsPost(text), false, text);
});
test('strict action marker', () => {
  assert.equal(action.parsePost('[朋友圈动态:看书]'), '看书');
  assert.equal(action.parsePost('[朋友圈动态:看书]多余内容'), '');
});
test('same-name roles and replay do not misattribute or duplicate posts', () => {
  const values = {};
  const storage = {getItem:k=>values[k]??null,setItem:(k,v)=>values[k]=v};
  const getCharacters = () => [{id:'A',name:'同名'},{id:'B',name:'同名'}];
  const opts = {roleId:'B',requestId:'u1',content:'今天看书',storage,getCharacters};
  action.publish(opts);
  action.publish(opts);
  const posts = JSON.parse(values.moments);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].authorId, 'B');
  assert.throws(()=>action.publish({...opts,roleId:'C'}));
  assert.throws(()=>action.publish({...opts,storage:{getItem:()=>null,setItem:()=>{throw new Error('quota')}}}));
  assert.throws(()=>action.publish({...opts,storage:{getItem:()=>null,setItem:()=>{}}}));
});

test('auto posting is opt-in, role-isolated, and subject to a rolling cooldown', () => {
  const values = {};
  const storage = {getItem:k=>values[k]??null,setItem:(k,v)=>values[k]=v};
  const now = Date.now();
  assert.equal(action.autoEligible(storage,'A',now),false);
  values.chat_auto_moment_A = 'true';
  assert.equal(action.autoEligible(storage,'A',now),true);
  assert.equal(action.autoEligible(storage,'B',now),false);
  values.moments=JSON.stringify([{authorId:'B',byAI:true,time:now}]);
  assert.equal(action.autoEligible(storage,'A',now),true);
  values.moments=JSON.stringify([{authorId:'A',byAI:true,time:now}]);
  assert.equal(action.autoEligible(storage,'A',now),false);
  assert.equal(action.autoEligible(storage,'A',now+86400001),true);
  values.chat_auto_moment_A='false';
  assert.equal(action.autoEligible(storage,'A',now+86400001),false);
});
test('auto markers remain hidden, incomplete or repeated markers cannot post', () => {
  const result=action.extractAuto('正常回复\n[自主朋友圈:今天看书]');
  assert.equal(result.text,'正常回复');
  assert.equal(result.content,'今天看书');
  assert.equal(action.extractAuto('回复[自主朋友圈:未完成').content,'');
  assert.equal(action.extractAuto('回复[自主朋友圈:A][自主朋友圈:B]').content,'');
  assert.equal(action.stripAuto('回复[自主朋友'),'回复');
  assert.equal(action.parseNoPost('[不发布朋友圈:只是问问]'),'只是问问');
});
test('menu and chat use one author-validated publisher with separate IDs', () => {
  const values = {};
  const storage = {getItem:k=>values[k]??null,setItem:(k,v)=>values[k]=v};
  const getCharacters=()=>[{id:'A',name:'同名'},{id:'B',name:'同名'}];
  const opts={roleId:'B',requestId:'r1',content:'阅读',storage,getCharacters};
  for(const source of ['menu','chat']) { action.publish({...opts,source}); action.publish({...opts,source}); }
  const posts=JSON.parse(values.moments);
  assert.equal(posts.length,2);
  assert.ok(posts.every(x=>x.authorId==='B'));
});

test('write-time opt-in and context validation stop stale actions', () => {
  const values = {chat_auto_moment_A:'true'};
  const storage = {getItem:k=>values[k]??null,setItem:(k,v)=>values[k]=v};
  const getCharacters=()=>[{id:'A',name:'A'}];
  const opts={roleId:'A',requestId:'a1',content:'阅读',source:'auto',storage,getCharacters};
  action.publish(opts);
  action.publish(opts);
  assert.throws(()=>action.publish({...opts,requestId:'a2'}));
  values.chat_auto_moment_A='false';
  assert.throws(()=>action.publish({...opts,requestId:'a3'}));
  assert.throws(()=>action.publish({...opts,source:'chat',canPublish:()=>false}));
  assert.equal(JSON.parse(values.moments).length,1);
});
test('no Web Locks cannot silently run automatic publication', async () => {
  let failed=false;
  try { await action.publishLocked({source:'auto'}); } catch { failed=true; }
  assert.ok(failed);
});
test('explicit and partial action markers are stripped from unrelated replies', () => {
  assert.equal(action.stripAuto('回复[朋友圈动态:正文]'),'回复');
  assert.equal(action.stripAuto('回复[朋友圈动'),'回复');
});

test('Moments completion times out while reading a stalled response and does not retry', async () => {
  let calls = 0;
  const window = {
    PhoneStorage: { getApiConfig: () => ({ apiKey: 'mock-only' }), pushApiLog() {} }
  };
  vm.runInNewContext(fs.readFileSync(new URL('../shared/js/phone/phone_api.js', import.meta.url), 'utf8'), {
    window, AbortController, DOMException, setTimeout, clearTimeout,
    async fetch(_url, { signal }) {
      calls++;
      return {
        ok: true,
        json: () => new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        })
      };
    }
  });
  await assert.rejects(window.PhoneAPI.complete({ user: '生成一条动态', timeoutMs: 20 }), /请求超时/);
  assert.equal(calls, 1);
});


test('short explicit Moments request works without turning forum or negation into publication', () => {
  for (const value of ['你去发个帖子','请你发一条帖子吧','你再发一个帖子']) assert.equal(action.requestsPost(value),true,value);
  for (const value of ['不要发个帖子','你去论坛发个帖子','你帮我发个帖子','他说你去发个帖子','怎么发个帖子']) assert.equal(action.requestsPost(value),false,value);
});
test('comment admission is fail-closed for private and ambiguous legacy audiences', () => {
  const options={roles:[{id:'A'},{id:'B'}],ownerId:'me',accountId:'acct'};
  for (const visibility of ['private','custom',undefined,'unknown']) {
    assert.equal(action.canRoleComment({authorId:'me',visibility,mentions:['A'],visibleTo:['A']},'A',options),false);
  }
  assert.equal(action.canRoleComment({authorId:'me',visibility:'public'},'B',options),true);
  assert.equal(action.canRoleComment({authorId:'me',visibility:'friends'},'B',options),true);
  assert.equal(action.canRoleComment({authorId:'A',visibility:'friends'},'B',options),false);
  assert.equal(action.canRoleComment({authorId:'A',visibility:'friends'},'A',options),true);
  assert.equal(action.canRoleComment({visibility:'public',accountId:'another'},'A',options),false);
  assert.equal(action.canRoleComment({visibility:'public',deleted:true},'A',options),false);
  assert.equal(action.canRoleComment({visibility:'public'},'missing',options),false);
});
test('active Moments comment paths recheck visibility before prompt, dispatch and storage', () => {
  const page=fs.readFileSync(new URL('../chat/moments/moments.html',import.meta.url),'utf8');
  assert.match(page,/post = getAuthorizedMomentForComment\(post.id, role.id, requestAccount\);\s*if \(!post\) return;/);
  assert.match(page,/verifyDispatch: function \(\) \{ verifyMomentCommentDispatch\(post, role.id, requestAccount\);/);
  assert.match(page,/verifyDispatch: function \(\) \{ verifyMomentCommentDispatch\(authorized, role.id, requestAccount\);/);
  assert.match(page,/var target = getAuthorizedMomentForComment\(post.id, role.id, requestAccount, saved\)/);
  assert.match(page,/var target = getAuthorizedMomentForComment\(post.id, role.id, requestAccount, list\)/);
});


test('Moments reads complete role identity, tone and legacy fields without same-name fallback', () => {
 const persona='完整人设\n'+'设定'.repeat(2500),tone='语气'.repeat(400);
 const result=action.getRoleProfile([{id:'A',name:'同名',persona:'other'},{id:'B',name:'同名',persona,tone}],'B');
 assert.equal(result.persona,persona);assert.equal(result.tone,tone);
 assert.equal(action.getRoleProfile([{id:'A',name:'x'},{id:'A',name:'y'}],'A'),null);
 assert.equal(action.getRoleProfile([{id:'A',name:'A',prompt:'旧人设',speechStyle:'旧语气'}],'A').tone,'旧语气');
 const page=fs.readFileSync(new URL('../chat/moments/moments.html',import.meta.url),'utf8');
 assert.doesNotMatch(page,/role\.persona \|\| role\.prompt \|\| ''\)\.slice\(0, 4000\)/);
 assert.match(page,/canPublish: profileStillCurrent/);
});


test('independent audience snapshots permit only selected roles and never widen for later contacts',()=>{
 const roles=[{id:'A'},{id:'B'}],options={roles,ownerId:'me',accountId:'acct'};
 const custom={authorId:'me',...action.buildAudience('custom',['B'],roles),mentions:['A']};
 assert.equal(action.canRoleComment(custom,'A',options),false);
 assert.equal(action.canRoleComment(custom,'B',options),true);
 const except={authorId:'me',...action.buildAudience('except',['A'],roles)};
 assert.equal(action.canRoleComment(except,'B',options),true);
 assert.equal(action.canRoleComment(except,'C',{...options,roles:[...roles,{id:'C'}]}),false);
 assert.equal(action.canRoleComment({...except,revokedIds:['B']},'B',options),false);
 const friends={authorId:'me',...action.buildAudience('friends',[],roles)};
 assert.equal(action.canRoleComment(friends,'C',{...options,roles:[...roles,{id:'C'}]}),false);
 assert.equal(action.canRoleComment({authorId:'me',...action.buildAudience('private',[],roles)},'A',options),false);
 assert.equal(action.canRoleComment({authorId:'me',...action.buildAudience('custom',[],roles)},'A',options),false);
 const page=fs.readFileSync(new URL('../forum/post-create.html',import.meta.url),'utf8');
 assert.doesNotMatch(page,/visibleTo = mentionsList/);
 assert.match(page,/buildAudience\(currentPerm, audienceIds, roles\)/);
 assert.match(page,/audienceIds = Array\.from\(new Set\(audienceIds\.concat\(resolved\.value\)\)\)/);
 assert.match(page,/if \(!allowedMentions\)/);
 assert.doesNotMatch(page,/function triggerMentionsReply\(/);
});
