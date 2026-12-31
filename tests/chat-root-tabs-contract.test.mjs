import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=(p)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const bridge=read('shared/js/chat-v21-bridge.js');
const r21=read('chat/v21/r21.html');
test('Moments maps one fresh contact snapshot per render, with first-ID and draft semantics',()=>{
 const start=bridge.indexOf('  function createMomentProjection(');
 const end=bridge.indexOf('  function createRootMomentMedia(',start);
 assert.ok(start>=0&&end>start);
 let reads=0;
 const roles=[{id:'a',name:'首个角色',avatar:'https://example.test/avatar.webp'},{id:'a',name:'重复ID'}];
 const rows=Array.from({length:60},(_,i)=>({id:String(i),authorId:i===59?'missing':'a',content:'消息'+i,createdAt:1700000000000,comments:[{id:'c',authorName:'评论者',content:'评论'}]}));
 const state={posts:[{formalId:'0',open:true,commentText:'未发送',replyToId:'c'}]};
 const runtime={listMoments:()=>rows,listContacts:()=>{reads++;return {roles}}};
 const scope={runtime,state,window:{},safeImage:v=>String(v||'')};
 vm.runInNewContext(bridge.slice(start,end)+'\nvar projection=createMomentProjection(runtime,()=>state,safeImage,()=>null);',scope);
 assert.equal(reads,0,'shared projection creation stays inert');
 vm.runInNewContext('projection.syncMoments()',scope);
 assert.equal(reads,1);
 assert.equal(state.posts.length,60);
 assert.equal(state.posts[0].name,'首个角色');
 assert.equal(state.posts[0].avatar,roles[0].avatar);
 assert.equal(state.posts[0].commentText,'未发送');
 assert.equal(state.posts[0].open,true);
 assert.equal(state.posts[0].replyToId,'c');
 assert.equal(state.posts[59].name,'动态');
 roles[0].name='新角色';
 vm.runInNewContext('projection.syncMoments()',scope);
 assert.equal(reads,2);assert.equal(state.posts[0].name,'新角色');
 rows.length=0;vm.runInNewContext('projection.syncMoments()',scope);
 assert.equal(reads,2);assert.equal(state.posts.length,0);
});
test('route settle skips already-correct inert pages, but repairs all inconsistent and transitioning pages',()=>{
 const start=r21.indexOf('function settleRoutes()'),end=r21.indexOf('\nfunction renderRoute(',start);
 assert.ok(start>=0&&end>start);
 let writes=0,flushes=0;
 function page(id,classes,inert,aria){
  const set=new Set(classes);
  return {id,inert,aria,classList:{contains:k=>set.has(k),add(...ks){writes++;ks.forEach(k=>set.add(k))},remove(...ks){writes++;ks.forEach(k=>set.delete(k))},toggle(k,on){writes++;if(on)set.add(k);else set.delete(k)}},
   getAttribute(){return this.aria},
   setAttribute(k,v){writes++;this.aria=v}};
 }
 function make(id,classes,inert,aria){const p=page(id,classes,inert,aria);p.getAttribute=()=>p.aria;return p}
 const pages=[make('p-home',['page','active'],false,'false'),make('p-contacts',['page'],true,'true'),make('p-moments',['page'],true,'true'),make('p-me',['page'],true,'true')];
 const state={page:'home'};
 const scope={state,routeTimer:0,clearTimeout(){},$$:()=>pages,$:()=>({get offsetWidth(){flushes++;return 100}})};
 vm.runInNewContext(r21.slice(start,end)+'\nsettleRoutes();',scope);
 assert.equal(writes,0);assert.equal(flushes,0);
 state.page='contacts';
 pages[2].classList.add('route-exit');pages[3].aria='false';
 vm.runInNewContext('settleRoutes()',scope);
 assert.equal(flushes,1);
 for(const p of pages){const active=p.id==='p-contacts';assert.equal(p.classList.contains('active'),active);assert.equal(p.inert,!active);assert.equal(p.aria,String(!active));for(const c of ['route-exit','route-enter','route-back','route-reset'])assert.equal(p.classList.contains(c),false)}
 const before=writes;vm.runInNewContext('settleRoutes()',scope);assert.equal(writes,before);assert.equal(flushes,1);
});

test('scoped tab mutation scans only matching root panels and retains global fallback elsewhere',()=>{
 const start=r21.indexOf('function rootTabMutationPages('),end=r21.indexOf('\nconst translateObserver=',start);
 assert.ok(start>=0&&end>start);
 const scope={};
 vm.runInNewContext(r21.slice(start,end),scope);
 const contacts={id:'p-contacts'},moments={id:'p-moments'},me={id:'p-me'},chat={id:'p-chat'};
 const rec=page=>({target:{closest:()=>page}});
 assert.deepEqual([...scope.rootTabMutationPages([rec(contacts),rec(contacts),rec(moments),rec(me)])],[contacts,moments,me]);
 assert.equal(scope.rootTabMutationPages([rec(contacts),rec(chat)]),null);
 assert.equal(scope.rootTabMutationPages([rec(null)]),null);
 assert.equal(scope.rootTabMutationPages([{target:{}}]),null);
});
