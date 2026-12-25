import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('actual R21 invite bridge gates automatic ringing and preserves missed receipts, explicit calls bypass only auto switches',async()=>{
 const s=read('shared/js/chat-v21-bridge.js'),start=s.indexOf('    var invitePending = false;'),end=s.indexOf('    var originalStartCall',start);
 assert.ok(start>=0&&end>start);
 for(const [name,opts] of Object.entries({off:{auto:false},on:{auto:true},explicit:{auto:false,explicit:true,global:false},dnd:{auto:true,dnd:true},delayOff:{auto:true,flip:'auto'},ownerChange:{auto:true,flip:'owner'},globalOff:{auto:true,global:false},existingCall:{auto:true,session:'active'}})){
  const c={id:'A',type:'role'},other={id:'B',type:'role'};let auto=opts.auto,current=c,rang=0;const declined=[];
  const runtime={current:()=>current,chatSettings:()=>({autoCall:auto})};
  const store={call_ai_initiate:opts.global===false?'false':'true',call_dnd:opts.dnd?'true':'false',getItem:()=>opts.session||null};
  const win={v21StartCall:()=>++rang,toast:()=>{}};
  function timer(fn){if(opts.flip==='auto')auto=false;if(opts.flip==='owner')current=other;fn();}
  new Function('runtime','localStorage','window','setTimeout','loadCallClient',s.slice(start,end))(runtime,store,win,timer,()=>Promise.resolve());
  await runtime.inviteCall(c,'voice',()=>current===c,(kind,suppressed)=>{declined.push([kind,suppressed]);return Promise.resolve();},{explicit:opts.explicit===true});
  assert.equal(rang,['on','explicit'].includes(name)?1:0,name+' rings');
  assert.equal(declined.length,['off','dnd','delayOff','globalOff','existingCall'].includes(name)?1:0,name+' receipts');
  for(const entry of declined)assert.deepEqual(entry,['voice',true]);
 }
});
test('actual notifier candidate and atomic guard permit rounds two and three, reject fourth and explicit canonical OFF',async()=>{
 const n=read('shared/js/chat-notifier.js'),start=n.indexOf('    function followUpStateKey'),end=n.indexOf('    async function checkFollowUpTasks',start);
 assert.ok(start>=0&&end>start);
 const policy={};new Function('window',read('shared/js/phone/chat-followup-policy.js'))(policy);
 let time=new Date(2026,11,26,12,0).getTime();const user=time-4*3600000,anchor=time-3*3600000,first=time-2*3600000;
 const history=[{mid:'u',role:'user',text:'最近看书',time:user},{mid:'a',role:'assistant',text:'读到哪里',time:anchor},{mid:'f',role:'assistant',text:'有空再说',time:first,proactiveFollowUp:true,followUpRound:1}];
 const memory=new Map([['chat_followup_state_private_A',JSON.stringify({followUpCount:1,ignoredCount:1,anchorMessageAt:anchor,lastObservedAssistantAt:first,lastUserMessageAt:user,nextRound:2,dueAt:time-1,topicKey:'最近看书',userReceptivityScore:.55})],['v21_chat_settings_A',JSON.stringify({followUp:true})]]);
 const role={id:'A',name:'测试',persona:'温柔'};const calls=[];
 const g={ChatFollowUpPolicy:policy.ChatFollowUpPolicy,PhoneStorage:{getApiConfig:()=>({apiKey:'synthetic'})},
 PhoneAPI:{completeJSON:async({messages})=>{calls.push(messages[0].content.match(/这是第 (\d+) 次追问/)[1]);return {ok:true,data:{send:true,text:'等你有空再聊。'}};}},
 ChatHistoryAtomic:{appendIf:async(id,msg,guard)=>{if(!guard(history))return {ok:false};history.push(msg);return {ok:true};}},document:{visibilityState:'visible'}};
 class FakeDate extends Date{static now(){return time;}}
 const fn=new Function('global','Date','safeGet','safeSet','safeJsonParse','isR21Detail','getBlockedIds','readCharacters','readGroups','scheduledPolicy','scheduledAllowed','buildScheduledSource','scheduledReplyMatchesIdentity','tick',n.slice(start,end)+'\nreturn {getFollowUpCandidate,runFollowUpCandidate,followUpRoleEnabled}');
 const x=fn(g,FakeDate,k=>memory.get(k)??null,(k,v)=>memory.set(k,typeof v==='string'?v:JSON.stringify(v)),s=>s?JSON.parse(s):null,()=>false,()=>[],()=>[role],()=>[],()=>({allowed:true,stamp:'A'}),()=>true,()=>({ok:true,system:'test',role,source:{persona:role.persona},history}),()=>true,()=>{});
 for(const expected of [2,3]){
  const candidate=x.getFollowUpCandidate('private',role,history,time);assert.equal(candidate?.round,expected);
  await x.runFollowUpCandidate(candidate);assert.equal(history.at(-1).followUpRound,expected);time+=2*3600000;
 }
 assert.deepEqual(calls,['2','3']);assert.equal(x.getFollowUpCandidate('private',role,history,time),null);
 memory.set('v21_chat_settings_A',JSON.stringify({followUp:false}));memory.set('chat_followup_enabled_A','true');
 assert.equal(x.followUpRoleEnabled('private','A'),false);
});
