import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
function fixture(){
 let rows=[],posts=[{id:'p',visibility:'custom',audienceVersion:1,visibleTo:['A'],authorId:'B',accountId:'acct',content:'fixture',time:Date.now()}];
 const w={__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:'acct'},document:{querySelector:()=>({content:'acct'})},PhoneStorage:{getMemories:()=>rows,saveMemories:(id,x)=>{rows=x;return true},result:{getCharacters:()=>({ok:true,value:[{id:'A'}]}),getMoments:()=>({ok:true,value:posts})}}};
 for(const p of ['role-public-timeline.js','phone_context.js','memory_recall.js'])runInNewContext(readFileSync(new URL('../shared/js/phone/'+p,import.meta.url),'utf8'),{window:w});
 return {w,rows:()=>rows,posts:()=>posts,setPosts:x=>{posts=x;}};
}
test('revocable source is distinct from ordinary memory and read is rechecked without deleting records',()=>{
 const f=fixture(),m=f.w.MemoryRecall;
 assert.equal(m.upsertMemory('A',{content:'fixture',source:'ai-marker'}).ok,true);
 assert.equal(m.upsertMemory('A',{content:'fixture',source:'ai-marker',sourceMomentIds:['p'],sourceMomentAccountId:'acct'}).ok,true);
 assert.equal(f.rows().length,2);
 const guard=f.w.PhoneContext.prepareMemoryRecall('A',f.rows());
 assert.equal(guard.records.length,2);assert.equal(guard.sourceIds[0],'p');
 f.setPosts([{...f.posts()[0],visibleTo:[]}]);
 assert.throws(()=>guard.verify(),/MOMENT_MEMORY_AUDIENCE_CHANGED/);
 assert.equal(f.w.PhoneContext.prepareMemoryRecall('A',f.rows()).records.length,1);
 assert.equal(f.rows().length,2);
});
test('deleted, duplicate, missing and cross-account sources cannot authorize recall',()=>{
 const f=fixture(),t=f.w.RolePublicTimeline,opts={accountId:'acct',viewerIds:['A']},m={sourceMomentId:'p'};
 assert.equal(t.canRecallMemory(m,f.posts(),opts),true);
 for(const p of [[],[...f.posts(),...f.posts()],[{...f.posts()[0],deleted:true}],[{...f.posts()[0],accountId:'other'}]])assert.equal(t.canRecallMemory(m,p,opts),false);
 assert.equal(t.canRecallMemory({...m,sourceMomentAccountId:'other'},f.posts(),opts),false);
 assert.equal(t.canRecallMemory({sourceMomentIds:[]},f.posts(),opts),false);
});


test('group timeline tracks only sources visible to all members',()=>{
 const f=fixture(),t=f.w.RolePublicTimeline,ids=[];
 const post={...f.posts()[0],authorId:'A',visibleTo:['A','B']};
 const opts={accountId:'acct',onSource:id=>ids.push(id)};
 assert.ok(t.buildGroupPrompt([{id:'A'},{id:'B'}],[post],opts));
 assert.deepEqual(ids,['p']);ids.length=0;
 assert.equal(t.buildGroupPrompt([{id:'A'},{id:'B'},{id:'C'}],[post],opts),'');assert.equal(ids.length,0);
});


test('multi-viewer recall requires each actual current role, not just the speaker',()=>{
 const f=fixture();const original=f.w.PhoneStorage.result.getCharacters;
 f.w.PhoneStorage.result.getCharacters=()=>({ok:true,value:[{id:'A'},{id:'B'}]});
 const m={sourceMomentId:'p',content:'scoped'};
 assert.equal(f.w.PhoneContext.prepareMemoryRecall('A',[m],['A','B']).records.length,0);
 f.setPosts([{...f.posts()[0],visibleTo:['A','B']}]);
 const guard=f.w.PhoneContext.prepareMemoryRecall('A',[m],['A','B']);
 assert.equal(guard.records.length,1);
 f.w.PhoneStorage.result.getCharacters=original;
 assert.throws(()=>guard.verify(),/MOMENT_MEMORY_AUDIENCE_CHANGED/);
});
