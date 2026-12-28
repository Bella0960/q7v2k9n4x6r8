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
const memoryScheduleGuard='if (!couplePlan && !regenTarget && !options.autoChat && !options.groupFollowup && conversation.type === \'role\' && !group && !transactional && actionSource && !explicitPlan) {';
const appendAt=generation.indexOf('else await appendMessages(generationCid, replies, true);');
const guardAt=generation.indexOf(memoryScheduleGuard);
const scheduleAt=generation.indexOf('scheduleTurnMemory(generationCid, generationAccountId, actionSource, replies);');
const groupDirectiveAt=generation.indexOf('if (groupDirective)',guardAt);
assert.ok(appendAt>=0&&appendAt<guardAt&&guardAt<scheduleAt&&scheduleAt<groupDirectiveAt);
assert.match(generation.slice(guardAt+memoryScheduleGuard.length,scheduleAt),/^\s*$/);
assert.equal((generation.match(/\bscheduleTurnMemory\(/g)||[]).length,1);
const start=code.indexOf('  function scheduleTurnMemory(');
// scheduleTurnMemory now projects withdrawn segments; include the real
// hidden-segment helpers from the same source in the slice sandbox.
const helperStart=code.indexOf('  function hiddenSegmentSet(');
const helpers=code.slice(helperStart,code.indexOf('  function messagePlainText(',helperStart));
assert.ok(helperStart>=0&&helpers.includes('visibleSegmentText'));
const fn=helpers+code.slice(start,code.indexOf('  async function runGeneration(',start));
const memory={type:'relationship',importance:'normal',content:'用户提议下次一起看电影，角色回应愿意同去。双方还没有选好影片或确定见面时间。'};
const msg={role:'user',type:'text',mid:'u1',text:'下次一起去看电影吗？'};
const reply={role:'assistant',mid:'r1',text:'好呀，下次一起看！'};
// Pin both VM clocks to the fixture's declared time, not the CI runner's
// wall clock. Same-day batching and after-midnight tail flushing are distinct.
function fixture(fixedNow=Date.now()){
 class FixtureDate extends Date {
  constructor(...args){super(...(args.length?args:[fixedNow]));}
  static now(){return fixedNow;}
 }
 const db=new Map(), jobs=[], calls=[], saved=[];
 let identity='A',raw=JSON.stringify({has_memory:true,memories:[memory]}),history=[msg,reply];
 const scope={ready:true,accountId:'A'};
 const env={Date:FixtureDate,NS:{chatSettings:()=>({})},accountIdNow:()=>identity,loadRaw:()=>history,findCharacter:()=>({id:'role'}),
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
 vm.runInNewContext(fs.readFileSync(new URL('../shared/js/phone/memory_recall.js',import.meta.url),'utf8'),{window:env.global,Date:FixtureDate});
 env.global.PhoneStorage.beginMemorySummary=()=>async(list)=>{saved.splice(0,saved.length,...list);return true};
 const run=vm.runInNewContext(fn+'scheduleTurnMemory',env);
 return {db,calls,saved,run:(u=msg,r=[reply])=>run('role','A',u,r),enable:()=>db.set('chat_turn_memory_optin_v1_role','1'),
  flush:async()=>{while(jobs.length){jobs.shift()();await new Promise(setImmediate);}},setRaw:v=>raw=v,
  changeAccount:()=>{identity='B';scope.accountId='B';},setHistory:v=>history=v,
  enableDaily:at=>{db.set('chat_daily_memory_optin_v1_role',JSON.stringify({version:1,role:'role',account:'A',startAt:at}));db.set('chat_turn_memory_optin_v1_role','1')},
  setHidden:()=>{env.global.document={visibilityState:'hidden'}},
  rejectCommit:()=>{env.global.PhoneStorage.beginMemorySummary=()=>async()=>false}
 };
}
test('default off; enabled canonical completed turn writes scoped, pending extraction exactly once',async()=>{
 const f=fixture(); f.run();await f.flush();assert.equal(f.calls.length,0);
 f.saved.push({content:'other-account-private',accountId:'B'},{content:'other-role-private',sourceRoleId:'other'},
  {content:'already remembered',sourceRoleId:'role',accountId:'A'});
 f.enable();f.run();await f.flush();assert.equal(f.calls.length,1);
 assert.deepEqual(JSON.parse(f.calls[0].user),{user_message:msg.text,assistant_reply:reply.text,existing_memories:['already remembered']});
 assert.match(f.calls[0].system,/我=角色（assistant），绝不是用户/);
 const row=f.saved.at(-1);assert.equal(row.accountId,'A');assert.equal(row.sourceRoleId,'role');
 assert.equal(row.source,'daily-summary');assert.equal(row.status,'pending');assert.equal(row.category,'plot');assert.deepEqual(JSON.stringify(row.evidence.map(e=>e.id)),JSON.stringify(['u1','r1']));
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
test('separately confirmed daily windows cover 300 fresh messages with <=12 actual calls and no per-turn rows',async()=>{
 const now=new Date(2026,11,25,12,0,0).getTime(),start=now-500000,f=fixture(now);f.enableDaily(start);
 const old={role:'user',type:'text',mid:'old',text:'pre-consent actual history must never leave device',time:start-100};
 const rows=[old];let counter=0;
 f.setRaw(()=>{
   const p=JSON.parse(f.calls.at(-1).user);
   assert.ok(p.messages.length<=30);
   const source=p.messages[0];
   const item={...memory,content:'本轮资料说明双方有一个需要持续记住的约定，具体安排尚未最终确认，需要下一次再商议落实。'+String(++counter),evidence:[{n:1,quote:source.text}]};
   return JSON.stringify({has_memory:true,memories:[item]});
 });
 for(let i=0;i<150;i++){
   const u={role:'user',type:'text',mid:'u'+i,text:'真正需要整理的事项 '+i,time:start+i*100+1};
   const r={role:'assistant',mid:'r'+i,text:'角色对该事项回应 '+i,time:start+i*100+2};
   rows.push(u,r);f.setHistory(rows);f.run(u,[r]);await f.flush();
 }
 assert.ok(f.calls.length>=10&&f.calls.length<=12);
 assert.ok(f.calls.every(c=>!c.user.includes(old.text)));
 const journal=JSON.parse(f.db.get('chat_turn_memory_done_v1_role'));
 const union=new Set(journal.flatMap(x=>x.covered||[]).map(x=>x.id));
 assert.ok(union.size>=280&&union.size<=300);
 assert.equal(f.saved.length,1);
 assert.equal(f.saved[0].source,'daily-summary');
 assert.ok(!f.saved[0].content.includes(old.text));
 assert.ok(f.saved[0].content.length<=1000);
 assert.equal(f.saved[0].status,'pending');
 const before=f.calls.length; f.run(rows.at(-2),[rows.at(-1)]);await f.flush();assert.equal(f.calls.length,before);
});
test('daily failures leave no successful coverage and never recur in a hidden page',async()=>{
 const now=new Date(2026,11,25,12,0,0).getTime(),f=fixture(now);const start=now-1000;
 const a={...msg,time:start+1},b={...reply,time:start+2};f.setHistory([a,b]);f.enableDaily(start);
 f.setRaw(()=>JSON.stringify({has_memory:true,memories:[{...memory,evidence:[{n:9,quote:'wrong'}]}]}));
 f.run(a,[b]);await f.flush();assert.equal(f.calls.length,1);assert.equal(f.saved.length,0);
 assert.ok(!JSON.parse(f.db.get('chat_turn_memory_done_v1_role'))[0].covered);
 f.setHidden();f.run({...a,mid:'new'},[{...b,mid:'new-reply'}]);await f.flush();assert.equal(f.calls.length,1);
});
test('a new foreground turn after midnight flushes the previous day tail separately from current day',async()=>{
 const today=new Date(2026,11,25,0,0,0),f=fixture(today.getTime()+600000);
 const midnight=today.getTime(),oldTime=midnight-3000,newTime=midnight+1;
 const oldUser={...msg,mid:'old-u',text:'昨天发生了独立的重要事情',time:oldTime};
 const oldReply={...reply,mid:'old-r',time:oldTime+1};
 const user={...msg,mid:'today-u',text:'今天讨论另一件事情',time:newTime};
 const response={...reply,mid:'today-r',time:newTime+1};
 const u2={...user,mid:'today-u2',time:newTime+2},r2={...response,mid:'today-r2',time:newTime+3};
 f.setHistory([oldUser,oldReply,user,response]);f.enableDaily(oldTime-1);
 f.setRaw(()=>{
   const p=JSON.parse(f.calls.at(-1).user);
   return JSON.stringify({has_memory:true,memories:[{...memory,content:p.messages[0].text.startsWith('昨天')?
     '用户和角色昨日谈到另一件有长远价值的事情，直到今天仍需核对后续安排及实际落实情况。':
     '今天讨论一项新的具体计划，双方均没有确认最终方案，将在双方准备完成后继续沟通落实。',evidence:[{n:1,quote:p.messages[0].text}]}]});
 });
 f.run(user,[response]);await f.flush();
 f.setHistory([oldUser,oldReply,user,response,u2,r2]);f.run(u2,[r2]);await f.flush();
 assert.equal(f.saved.length,2);assert.notEqual(f.saved[0].episodeDay,f.saved[1].episodeDay);
 assert.equal(f.calls.length,2);assert.ok(JSON.parse(f.calls[0].user).messages.every(x=>!x.text.includes('今天')));
});

test('after midnight an existing previous-day backlog is covered in bounded windows without mixing days',async()=>{
 const midnight=new Date(2026,11,25,0,0,0).getTime();
 const f=fixture(midnight+600000),start=midnight-500000;
 const rows=[];f.enableDaily(start);
 for(let i=0;i<150;i++){
  rows.push({role:'user',type:'text',mid:'old-u'+i,text:'昨日需要记住的具体事项 '+i,time:start+i*100+1});
  rows.push({role:'assistant',mid:'old-r'+i,text:'昨日角色对事项的回应 '+i,time:start+i*100+2});
 }
 const currentStart=midnight+1000;
 let calls=0;
 f.setRaw(()=>{
  const p=JSON.parse(f.calls.at(-1).user);
  assert.ok(p.messages.length<=30);
  return JSON.stringify({has_memory:true,memories:[{...memory,content:'聊天双方讨论了一个有长远意义的约定，具体的后续安排尚未确认，下一次交流需要继续核对。'+(++calls),evidence:[{n:1,quote:p.messages[0].text}]}]});
 });
 for(let i=0;i<15;i++){
  const u={role:'user',type:'text',mid:'today-u'+i,text:'今日用户事项 '+i,time:currentStart+i*100+1};
  const r={role:'assistant',mid:'today-r'+i,text:'今日角色答复 '+i,time:currentStart+i*100+2};
  rows.push(u,r);f.setHistory(rows);f.run(u,[r]);await f.flush();
 }
 const journal=JSON.parse(f.db.get('chat_turn_memory_done_v1_role'));
 const oldCovered=new Set(journal.flatMap(x=>x.covered||[]).map(x=>x.id).filter(id=>id.startsWith('old-')));
 assert.equal(oldCovered.size,300);
 assert.ok(f.calls.length>=10&&f.calls.length<=12);
 assert.ok(f.calls.every(c=>{const m=JSON.parse(c.user).messages;return m.every(x=>x.text.startsWith('昨日'))||m.every(x=>x.text.startsWith('今日'));}));
 assert.equal(f.saved.length,2);
});
