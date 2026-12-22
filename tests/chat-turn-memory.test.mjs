import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const code=fs.readFileSync(new URL('../shared/js/chat-v21-chat-runtime.js',import.meta.url),'utf8');
// The family-wallet sync may sit between commit and extraction. Protect the
// ordering and opt-in turn guard, not an arbitrary source-character distance.
const generationStart=code.indexOf('  async function runGeneration(');
const generationEnd=code.indexOf('  var GROUP_AUTO_TOTAL_HARD_LIMIT',generationStart);
assert.ok(generationStart>=0&&generationEnd>generationStart);
const generation=code.slice(generationStart,generationEnd);
const memoryScheduleGuard='if (!regenTarget && !options.autoChat && !options.groupFollowup && conversation.type === \'role\' && !group && !transactional && actionSource && !explicitPlan) {';
const appendAt=generation.indexOf('else await appendMessages(generationCid, replies);');
const guardAt=generation.indexOf(memoryScheduleGuard);
const scheduleAt=generation.indexOf('scheduleTurnMemory(generationCid, generationAccountId, actionSource, replies);');
const groupDirectiveAt=generation.indexOf('if (groupDirective)',guardAt);
assert.ok(appendAt>=0&&appendAt<guardAt&&guardAt<scheduleAt&&scheduleAt<groupDirectiveAt);
assert.match(generation.slice(guardAt+memoryScheduleGuard.length,scheduleAt),/^\s*$/);
assert.equal((generation.match(/\bscheduleTurnMemory\(/g)||[]).length,1);
const start=code.indexOf('  function scheduleTurnMemory(');
const fn=code.slice(start,code.indexOf('  async function runGeneration(',start));
const memory={type:'relationship',importance:'normal',content:'用户提议下次一起看电影，角色回应愿意同去。双方还没有选好影片或确定见面时间。'};
const msg={role:'user',type:'text',mid:'u1',text:'下次一起去看电影吗？'};
const reply={role:'assistant',mid:'r1',text:'好呀，下次一起看！'};
function fixture(){
 const db=new Map(), jobs=[], calls=[], saved=[];
 let identity='A',raw=JSON.stringify({has_memory:true,memories:[memory]}),history=[msg,reply];
 const scope={ready:true,accountId:'A'};
 const env={NS:{chatSettings:()=>({})},accountIdNow:()=>identity,loadRaw:()=>history,findCharacter:()=>({id:'role'}),
  readJSON:(k,alt)=>db.has(k)?JSON.parse(db.get(k)):alt,
  global:{__MAO_ACCOUNT_SCOPE__:scope, navigator:{locks:{request:async(n,o,f)=>f({})}},
   localStorage:{getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)},
   PhoneAPI:{complete:async p=>{calls.push(p);return typeof raw==='function'?raw():raw}},
   PhoneStorage:{getApiConfig:()=>({apiKey:'fixture'}),result:{
    getMemories:()=>({ok:true,value:saved}),
    saveMemories:(_,data)=>{saved.splice(0,saved.length,...data);return {ok:true}}
   }},
   setTimeout:f=>jobs.push(f)
  }};
 const run=vm.runInNewContext(fn+'scheduleTurnMemory',env);
 return {db,calls,saved,run:(u=msg,r=[reply])=>run('role','A',u,r),enable:()=>db.set('chat_turn_memory_optin_v1_role','1'),
  flush:async()=>{while(jobs.length){jobs.shift()();await new Promise(setImmediate);}},setRaw:v=>raw=v,
  changeAccount:()=>{identity='B';scope.accountId='B';},setHistory:v=>history=v};
}
test('default off; enabled canonical completed turn writes scoped, pending extraction exactly once',async()=>{
 const f=fixture(); f.run();await f.flush();assert.equal(f.calls.length,0);
 f.saved.push({content:'other-account-private',accountId:'B'},{content:'other-role-private',sourceRoleId:'other'},
  {content:'already remembered',sourceRoleId:'role',accountId:'A'});
 f.enable();f.run();await f.flush();assert.equal(f.calls.length,1);
 assert.deepEqual(JSON.parse(f.calls[0].user),{user_message:msg.text,assistant_reply:reply.text,existing_memories:['already remembered']});
 const row=f.saved.at(-1);assert.equal(row.accountId,'A');assert.equal(row.sourceRoleId,'role');
 assert.equal(row.sourceTurnId,'u1');assert.equal(row.status,'pending');assert.equal(row.memoryType,'relationship');
 f.run();await f.flush();assert.equal(f.calls.length,1);
});
test('strict no-memory and malformed JSON, absent committed reply, and switched account never save',async()=>{
 for(const raw of ['```json\n{}\n```',JSON.stringify({has_memory:false,memories:[]}),JSON.stringify({has_memory:true,memories:[{...memory,mode:'fake'}]})]){
  const f=fixture();f.enable();f.setRaw(raw);f.run();await f.flush();assert.equal(f.calls.length,1);assert.equal(f.saved.length,0);
 }
 const missing=fixture();missing.enable();missing.setHistory([msg]);missing.run();await missing.flush();assert.equal(missing.calls.length,0);
 const stale=fixture();stale.enable();stale.setRaw(()=>{stale.changeAccount();return JSON.stringify({has_memory:true,memories:[memory]});});
 stale.run();await stale.flush();assert.equal(stale.calls.length,1);assert.equal(stale.saved.length,0);
 const privateOnly=fixture();privateOnly.enable();privateOnly.run({...msg,hiddenInV21:true});await privateOnly.flush();assert.equal(privateOnly.calls.length,0);
});
