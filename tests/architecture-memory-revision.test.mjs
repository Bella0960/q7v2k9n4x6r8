import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const storageSource=read('shared/js/phone/phone_storage.js'),recallSource=read('shared/js/phone/memory_recall.js'),page=read('worldbook/memory/memory.html');
const original={id:'m1',content:'门票周六领取',sourceRoleId:'A',category:'detail',status:'fixed',source:'manual',extra:'preserved'};
const K='chat_memories_A', ROOT='phone_data_v2';
function fixture(records=[original],opts={}){
 const data=new Map(),writes=[];
 const localStorage={getItem:k=>data.get(k)??null,setItem(k,v){writes.push(k);if(k===K&&opts.fail)throw Error('storage failure');if(!(k===K&&opts.drop))data.set(k,String(v));},removeItem:k=>data.delete(k),get length(){return data.size;},key:i=>[...data.keys()][i]};
 const quiet={warn(){},error(){},log(){}},window={localStorage,console:quiet,dispatchEvent(){},CustomEvent:function(){},__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:'fixture'}};
 new Function('window','localStorage','console',storageSource)(window,localStorage,quiet);
 new Function('window',recallSource)(window);
 data.set(K,JSON.stringify(records));data.set('ai_custom_characters',JSON.stringify([{id:'A'}]));
 writes.length=0;let role='A';
 const api=window.MemoryRecall, options={confirmed:true,accountId:'fixture',getCurrentRoleId:()=>role};
 return {window,api,storage:window.PhoneStorage,data,writes,list:()=>JSON.parse(data.get(K)),options,setRole:v=>role=v};
}
const revise=(f,m=original,text='门票周日领取')=>f.api.confirmMemoryCorrection('A',m,text,f.options);
test('revision preserves original fixed record and only active replacement enters prompts',()=>{
 const f=fixture(),r=revise(f);assert.equal(r.ok,true);assert.equal(r.memory.status,'fixed');
 assert.deepEqual(f.list()[0],{...original,status:'superseded-fixed'});assert.deepEqual(r.memory.sourceMemoryIds,['m1']);
 assert.equal(f.writes.length,1);assert.deepEqual(f.storage.selectActiveMemories(f.list(),'A').map(m=>m.content),['门票周日领取']);
});
test('undo restores exact original and retains withdrawn child',()=>{
 const f=fixture(),r=revise(f),u=f.api.undoMemoryCorrection('A',r.memory,f.options);
 assert.equal(u.ok,true);assert.deepEqual(f.list()[0],original);assert.equal(f.list()[1].status,'withdrawn');
 assert.deepEqual(f.storage.selectActiveMemories(f.list(),'A'),[original]);
});
test('nested revision restores immediate parent',()=>{
 const f=fixture(),a=revise(f),b=revise(f,a.memory,'门票周一领取'),u=f.api.undoMemoryCorrection('A',b.memory,f.options);
 assert.equal(u.ok,true);assert.equal(u.memory.id,a.memory.id);assert.equal(f.list()[0].status,'superseded-fixed');assert.equal(f.list()[2].status,'withdrawn');
});
test('stale original cannot be revised twice',()=>{const f=fixture();revise(f);assert.equal(revise(f).ok,false);assert.equal(f.writes.length,1);});
test('wrong account, role or unconfirmed operation cannot write',()=>{
 const f=fixture();for(const opts of [{confirmed:false},{accountId:'other'}])assert.equal(f.api.confirmMemoryCorrection('A',original,'新资料',{...f.options,...opts}).reason,'invalid-scope');
 f.setRole('B');assert.equal(revise(f).reason,'invalid-scope');assert.equal(f.writes.length,0);
});
test('foreign and private records cannot become personal corrections',()=>{
 for(const m of [{...original,sourceRoleId:'B'},{...original,privateFromGroup:true},{...original,visibility:'private'}]){const f=fixture([m]);assert.equal(revise(f,m).ok,false);assert.equal(f.writes.length,0);}
});
test('capacity blocks revision without deleting previous data',()=>{const f=fixture([original,...Array.from({length:299},(_,i)=>({...original,id:'old'+i}))]);assert.equal(revise(f).reason,'capacity');assert.equal(f.writes.length,0);});
test('write failure and silent drop do not report successful revision',()=>{for(const o of [{fail:true},{drop:true}]){const f=fixture([original],o);assert.equal(revise(f).ok,false);assert.deepEqual(f.list(),[original]);}});
test('missing parent or duplicate IDs cannot be revised or undone',()=>{
 const f=fixture(),r=revise(f);f.data.set(K,JSON.stringify([r.memory]));assert.equal(f.api.undoMemoryCorrection('A',r.memory,f.options).ok,false);
 const g=fixture([original,original]);assert.equal(revise(g).ok,false);assert.equal(g.writes.length,0);
});
test('both legacy and result generic writers reject deletion or alteration of chain',()=>{
 const f=fixture();revise(f);const bytes=f.data.get(K);
 assert.equal(f.storage.saveMemories('A',[]),false);
 assert.equal(f.storage.result.saveMemories('A',[]).error.code,'CONFLICT');
 const changed=f.list();changed[1].content='unapproved';assert.equal(f.storage.saveMemories('A',changed),false);
 assert.equal(f.storage.result.saveMemories('A',changed).error.code,'CONFLICT');
 assert.equal(f.storage.deleteMemoryEntry('A',f.list()[0]),false);
 assert.equal(f.data.get(K),bytes);
});
test('generic writer cannot forge new revision chain and can append ordinary records',()=>{
 const f=fixture();assert.equal(f.storage.result.saveMemories('A',[original,{...original,id:'fake',source:'user-correction',sourceMemoryIds:['m1']}]).ok,false);
 revise(f);const before=f.list();assert.equal(f.storage.result.saveMemories('A',[...before,{id:'new',content:'unrelated'}]).ok,true);assert.deepEqual(f.list().slice(0,2),before);
});
test('divergent legacy recovery bytes are preserved by both generic save paths',()=>{
 for(const legacy of [true,false]){const f=fixture();const raw=JSON.stringify({A:{memories:{items:[{id:'different',content:'recover me'}]}}});f.data.set(ROOT,raw);
 const result=legacy?f.storage.saveMemories('A',[original,{id:'new'}]):f.storage.result.saveMemories('A',[original,{id:'new'}]).ok;
 assert.equal(result,true);assert.equal(f.data.get(ROOT),raw);}
});
function uiFixture(cancel=false,withLock=true){
 const f=fixture();
 if(withLock){
   f.window.navigator={locks:{request(_name,options,work){assert.equal(options.mode,'exclusive');return Promise.resolve().then(work);}}};
   new Function('window',read('shared/js/phone/chat-history-atomic.js'))(f.window);
 }
 let html='',handler,events=0;const node={get innerHTML(){return html},set innerHTML(v){html=v},addEventListener:(n,fn)=>{handler=fn}};
 const start=page.indexOf('    let renderedMemories = []'),end=page.indexOf('    // ---- 手动总结 ----',start);
 const a=page.indexOf('    // 记忆库操作（事件委托）'),b=page.indexOf('    // 记忆工具',a);
 f.window.prompt=()=>cancel?null:'门票周日领取';
 const doc={getElementById:()=>node,dispatchEvent(){events++;}};
 const render=new Function('window','document','currentMemId','loadMemories','saveMemories','refreshLibSub','escapeHtml','STATUS_LABEL','CAT_LABEL','alert','confirm','_storage','Event',page.slice(start,end)+'\n'+page.slice(a,b)+'\nreturn renderLib;')(f.window,doc,'A',()=>f.list(),(id,list)=>f.storage.saveMemories(id,list),()=>{},String,{}, {},()=>{},()=>true,f.storage,function(){});
 render();return {...f,html:()=>html,events:()=>events,click:(act,i)=>handler({target:{closest:()=>({getAttribute:k=>k==='data-act'?act:String(i)})}})};
}
test('real memory library action revises and undoes without ordinary save',async()=>{const f=uiFixture();assert.ok(f.html().includes('修订'));await f.click('revise',0);assert.equal(f.list()[0].status,'superseded-fixed');assert.ok(f.html().includes('撤销修订'));await f.click('undo-revision',1);assert.deepEqual(f.list()[0],original);assert.equal(f.events(),2);});
test('cancelled or stale UI actions leave data untouched',async()=>{const f=uiFixture(true);await f.click('revise',0);assert.equal(f.writes.length,0);const g=uiFixture();g.data.set(K,JSON.stringify([{...original,content:'changed'}]));await g.click('revise',0);assert.equal(g.writes.length,0);});

test('actual library ordinary delete refuses unavailable lock and emits no success event',async()=>{
 const f=uiFixture(false,false);
 await f.click('del',0);
 assert.deepEqual(f.list(),[original]);
 assert.equal(f.writes.length,0);
 assert.equal(f.events(),0);
});
test('actual library ordinary state edit and delete use the atomic API and verified success event',async()=>{
 const f=uiFixture();
 f.window.navigator={locks:{request(_name,options,work){assert.equal(options.mode,'exclusive');return Promise.resolve().then(work);}}};
 new Function('window',read('shared/js/phone/chat-history-atomic.js'))(f.window);
 await f.click('unfix',0);
 assert.equal(f.list()[0].status,'confirmed');
 assert.equal(f.events(),1);
 assert.equal(f.writes.length,1);
 // The real page listens for memory-space-change to render the new snapshot;
 // build another fixture to exercise deletion from its original snapshot.
 const g=uiFixture();
 g.window.navigator=f.window.navigator;
 new Function('window',read('shared/js/phone/chat-history-atomic.js'))(g.window);
 await g.click('del',0);
 assert.deepEqual(g.list(),[]);
 assert.equal(g.events(),1);
 assert.equal(g.writes.length,1);
});

test('actual library revision refuses unavailable lock without a success event',async()=>{const f=uiFixture(false,false);await f.click('revise',0);assert.deepEqual(f.list(),[original]);assert.equal(f.writes.length,0);assert.equal(f.events(),0);});
