import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../shared/js/chat-v21-chat-runtime.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../chat/v21/r21.html',import.meta.url),'utf8');
const ui=readFileSync(new URL('../shared/js/chat-poke-r21.js',import.meta.url),'utf8');
const registry=src.match(/var ACTION_WIRE_TYPES = .*?;/)[0];
const {extract,validate}=vm.runInNewContext(registry+src.slice(src.indexOf('  function looseActionFromBlock('),src.indexOf('  function validatedFromPlan('))+';({extract:extractActionWires,validate:validateActionWire})');
const wire={type:'poke',targetId:'user',verb:'pat'};
test('role self suffix wire is bare, non-empty bounded plain text, with no actor or target',()=>{
 const valid={type:'set_poke_suffix',suffix:'的小卷毛'};
 assert.equal(validate(valid).ok,true);assert.equal(extract('好。\n'+JSON.stringify(valid)).actions.length,1);
 for(const bad of [{...valid,targetId:'b'},{...valid,actorId:'user'},{...valid,suffix:''},{...valid,suffix:'x'.repeat(25)},{...valid,suffix:'<img>'},{...valid,suffix:'ok\nbad'},{...valid,suffix:'x\u202e'}])assert.equal(validate(bad).ok,false);
 for(const raw of ['[\n'+JSON.stringify(valid)+'\n]','```json\n'+JSON.stringify(valid)+'\n```','例子：'+JSON.stringify(valid)])assert.equal(extract(raw).actions.length,0);
});
test('strict same-response poke action allows only precise target, verb and no extra fields',()=>{
 assert.equal(extract('正文\n'+JSON.stringify(wire)).actions.length,1);
 assert.equal(validate(wire).ok,true);
 for(const bad of [{verb:'bad'},{targetId:''},{suffix:'malicious'},{actorId:'user'}])assert.equal(validate({...wire,...bad}).ok,false);
 for(const text of ['例如“'+JSON.stringify(wire)+'”','引用 '+JSON.stringify(wire),'{ "type":"poke", "targetId":"user","verb":"pat",}'])assert.equal(extract(text).actions.length,0);
});
test('poke only accepts bare single physical line; code, quotes and pretty examples stay literal',()=>{
 const json=JSON.stringify(wire);
 const examples=[
  '示例：\n```json\n'+json+'\n```',
  '示例：\n```js\n// 注释\n'+json+'\n```',
  '示例：\n~~~json\n'+json+'\n~~~',
  '说：“\n'+json+'\n”',
  '说：\n"\n'+json+'\n"',
  '示例：\n'+JSON.stringify(wire,null,2),
  '未结束围栏：\n```js\n'+json
 ];
 for(const raw of examples){
   const result=extract(raw);
   assert.equal(result.actions.length,0,raw);
   assert.equal(result.text,raw);
 }
 // A wire line inside an array, wrapper object, or bracketed example
 // is not a top-level action, even when that inner line is valid JSON.
 for (const raw of [
   '[\n'+json+'\n]',
   '{"payload":\n'+json+'\n}',
   '例子：[\n'+json+'\n]',
   '(\n'+json+'\n)',
   '[\n {"wrapper":[\n'+json+'\n ]}\n]',
   '[1,\n'+json+'\n]'
 ]) {
   const result=extract(raw);
   assert.equal(result.actions.length,0,raw);
   assert.equal(result.text,raw);
 }
 for (const text of [
   '这是资料：\n[\n {"item":1}\n]\n'+json,
   '这是资料：\n{"payload":\n {"item":1}\n}\n'+json,
   '他说[备注：先去吃饭]。\n'+json,
   '原本想[先去吃饭，后来决定回家。\n'+json,
   '刚刚吃完饭（还不错）。\n'+json
 ]) assert.equal(extract(text).actions.length,1,text);
 const afterFence='先看这个：\n```js\nlet n=1;\n```\n'+json;
 assert.equal(extract(afterFence).actions.length,1);
 assert.equal(extract(afterFence).text,'先看这个：\n```js\nlet n=1;\n```');
 assert.equal(extract('他说“好了”。\n'+json).actions.length,1);
 // Preserve the established behavior of other structured actions.
 const voice=JSON.stringify({type:'voice',duration:8,transcript:'语音。'});
 assert.equal(extract('正文\n```json\n'+voice+'\n```').actions.length,1);
 assert.equal(extract('正文\n'+JSON.stringify({type:'packet',amount:1,text:'红包'})).actions.length,1);
});
test('crossed same-response poke remains one typed action before independent message boundaries',()=>{
 const policySource=readFileSync(new URL('../shared/js/phone/chat-message-policy.js',import.meta.url),'utf8');
 const env={};vm.runInNewContext(policySource,env);
 const prose=['嗯。','我说真的。今天有点累。'];
 const response=prose.join('\n\n')+'\n'+JSON.stringify(wire);
 const parsed=extract(response);
 assert.equal(parsed.actions.length,1);
 for (const mode of ['auto','multi']){
   const rows=env.ChatMessagePolicy.buildReplyMessages(parsed.text,mode,{naturalSplit:true,turnId:'test',memberId:'b',name:'乙'});
   assert.deepEqual(Array.from(rows,m=>m.text),prose);
   assert.ok(rows.every(m=>m.memberId==='b'&&m.turnId==='test'));
 }
 const example='示例：\n```json\n'+JSON.stringify(wire)+'\n```';
 const unexecuted=extract(example);
 assert.equal(unexecuted.actions.length,0);
 assert.equal(env.ChatMessagePolicy.buildReplyMessages(unexecuted.text,'auto',{naturalSplit:true})[0].text,example);
});
function fixture(){
 let seq=0,stored=new Map(),entries=[],mask='m1',changes=0;
 const group={id:'g',members:[{id:'a',name:'同名'},{id:'b',name:'同名',secret:true}],settings:{}};
 const roles={a:{id:'a',name:'Aki'},b:{id:'b',name:'Bea'}};
 const rt={chatSettings:()=>({blocked:false}),refresh(){changes++;}};
 const scope={ready:true,accountId:'A'};stored.set('ai_custom_characters',JSON.stringify(Object.values(roles)));
 const ctx=vm.createContext({NS:rt,global:{localStorage:{setItem:(k,v)=>stored.set(k,v),getItem:k=>stored.get(k)||null},__MAO_ACCOUNT_SCOPE__:scope},
 current:{id:'a',type:'role',name:'Aki'},accountIdNow:()=>scope.accountId,
 profile:()=>({maskId:mask,name:'我'}),readJSON:(k,f)=>{try{return JSON.parse(stored.get(k))||f;}catch{return f;}},
 viewingConversation:()=>true,findCharacter:id=>JSON.parse(stored.get('ai_custom_characters')).find(x=>x.id===id)||null,findGroup:id=>id==='g'?group:null,groupMemberList:g=>g.members,
 resolveGroupSettings:g=>g.settings,isGroupMemberMuted:m=>!!m.muted,isGroupMemberSecret:(g,m)=>!!(g.settings.secret||m.secret),
 groupMemberAlias:(g,m)=>'成员 '+String(g.members.indexOf(m)+1).padStart(2,'0'),uid:()=>String(++seq),loadRaw:()=>entries,
 appendMessages:async(id,rows)=>{entries.push(...rows);}});
 vm.runInContext(src.slice(src.indexOf('  // WeChat-style local interaction.'),src.indexOf('  function messagePlainText(')),ctx);
 return {ctx,rt,group,entries,stored,scope,mask:m=>mask=m,changes:()=>changes};
}
test('user pokes role/self, settings persist per mask, role pokes user suffix',async()=>{
 const f=fixture();
 assert.equal(f.rt.savePokePreference({verb:'poke',suffix:'的小脑袋'}).ok,true);
 f.entries.push({mid:'role',role:'assistant',type:'text'},{mid:'self',role:'user',type:'text'});
 let result=await f.rt.pokeMessage('role');
 assert.equal(result.message.text,'我戳了戳Aki');assert.equal(result.message.poke.targetId,'a');
 result=await f.rt.pokeMessage('self');assert.equal(result.message.text,'我戳了戳自己的小脑袋');
 const incoming=f.ctx.createPoke(f.ctx.current,'a','user','pat');
 assert.equal(incoming.text,'Aki拍了拍我的小脑袋');
 f.mask('m2');assert.equal(f.rt.pokePreference().suffix,'');
 f.mask('m1');assert.equal(f.rt.pokePreference().suffix,'的小脑袋');
 assert.equal(f.rt.savePokePreference({verb:'pat',suffix:'x\u202e'}).ok,false);
 assert.equal(f.changes(),2);
});
test('group target uses canonical member ID, secret alias never leaks target name; rejects missing member/spectator/muted',async()=>{
 const f=fixture();f.ctx.current={id:'g',type:'group'};
 f.entries.push({mid:'member-a',role:'assistant',memberId:'a',name:'同名',type:'text'},
 {mid:'member-b',role:'assistant',memberId:'b',name:'同名',type:'text'},
 {mid:'fake',role:'assistant',name:'同名',type:'text'});
 assert.equal((await f.rt.pokeMessage('member-a')).message.poke.targetId,'a');
 assert.equal((await f.rt.pokeMessage('member-b')).message.text,'我拍了拍成员 02');
 assert.equal((await f.rt.pokeMessage('fake')).ok,false);
 assert.equal(f.ctx.createPoke(f.ctx.current,'a','b','poke').text,'同名戳了戳成员 02');
 assert.equal(f.ctx.createPoke(f.ctx.current,'a','alien','pat'),null);
 f.group.members[0].muted=true;assert.equal(f.ctx.createPoke(f.ctx.current,'a','b','pat'),null);
 f.group.settings.spectatorMode=true;assert.equal((await f.rt.pokeMessage('member-a')).ok,false);
});
test('formal runtime does not create additional model calls; existing click/long press routes preserved',()=>{
 const write=src.slice(src.indexOf('  NS.pokeMessage ='),src.indexOf('  function messagePlainText('));
 assert.match(write,/appendMessages\(owner.id,\[event\],true\)/);
 assert.doesNotMatch(write,/generateReply|requestReply|PhoneAPI|fetch\(/);
 assert.match(src,/act.kind === 'poke'[\s\S]*?replies.push\(pokeMsg\)/);
 assert.match(html,/chatAvatarHTML[\s\S]*?showInnerVoice\(\$\{i\}\)[\s\S]*?openChatPortrait\(\$\{i\}\)/);
 assert.match(html,/independent=ev=>ev.target.closest\('[^']*chat-avatar-mini/);
 assert.match(ui,/d\.addEventListener\('visibilitychange'/);
 assert.match(ui,/clearTimeout\(pending.timer\)/);
});

test('role own suffix commit checks scoped owner/speaker and exact old role; future user event uses saved role value, other role/user unchanged',()=>{
 const f=fixture();const before=JSON.parse(f.stored.get('ai_custom_characters'));const me=f.ctx.current;
 assert.equal(f.rt.savePokePreference({verb:'poke',suffix:'的小脑袋'}).ok,true);
 assert.equal(f.ctx.saveOwnPokeSuffix(me,'b',f.scope,'A',JSON.stringify(before[1]),'的错误'),false);
 assert.equal(f.ctx.saveOwnPokeSuffix(me,'a',f.scope,'A',JSON.stringify(before[0]),'的小卷毛'),true);
 assert.equal(f.ctx.createPoke(me,'user','a','pat').text,'我拍了拍Aki的小卷毛');
 assert.equal(f.ctx.createPoke(me,'a','user','pat').text,'Aki拍了拍我的小脑袋');
 assert.equal(f.ctx.saveOwnPokeSuffix(me,'a',f.scope,'A',JSON.stringify(before[0]),'的过期设置'),false);
 f.ctx.current={id:'g',type:'group'};
 assert.equal(f.ctx.saveOwnPokeSuffix(f.ctx.current,'b',f.scope,'A',JSON.stringify(before[1]),'的秘密'),false);
 f.group.members[1].secret=false;
 assert.equal(f.ctx.saveOwnPokeSuffix(f.ctx.current,'b',f.scope,'A',JSON.stringify(before[1]),'的围巾'),true);
 assert.equal(JSON.parse(f.stored.get('ai_custom_characters'))[0].pokeSuffix,'的小卷毛');
 assert.equal(JSON.parse(f.stored.get('ai_custom_characters'))[1].pokeSuffix,'的围巾');
 assert.equal(f.rt.pokePreference().suffix,'的小脑袋');
 f.scope.ready=false;assert.equal(f.ctx.saveOwnPokeSuffix(f.ctx.current,'b',f.scope,'A',JSON.stringify(before[1]),'的错误'),false);
});

test('poke wire records whether spoken prose precedes it, preserving model order',()=>{
 const json=JSON.stringify(wire);
 assert.equal(extract('先说一句。\n'+json).actions[0].afterText,true);
 assert.equal(extract(json+'\n后说一句。').actions[0].afterText,false);
 assert.equal(extract(json).actions[0].afterText,false);
 assert.equal(extract('```js\nlet a=1;\n```\n'+json).actions[0].afterText,true);
 // A preceding action wire is not spoken prose.
 const voice=JSON.stringify({type:'voice',duration:8,transcript:'语音。'});
 assert.equal(extract(voice+'\n'+json).actions.at(-1).afterText,false);
});
