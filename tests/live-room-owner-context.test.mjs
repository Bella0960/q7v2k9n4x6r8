import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const raw=readFileSync(new URL('../shared/js/phone/phone_context.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../companion/live.html',import.meta.url),'utf8');
const account='MAO-A',role='role-a';
function fixture(){
 const records={
  roles:[{id:role,name:'主播甲',persona:'PERSONA_A',accountId:account,lifeEvents:[null,{title:'REAL_LIFE',status:'planned'},{title:'FOREIGN_LIFE',ownerAccountId:'MAO-B'},{title:'HIDDEN_LIFE',hidden:true}],npcCharacters:[{name:'REAL_NPC',relation:'朋友'},{name:'FOREIGN_NPC',accountId:'MAO-B'}]},{id:'role-b',name:'主播乙',persona:'PERSONA_B'},{id:'foreign',name:'FOREIGN_ROLE',accountId:'MAO-B'},{id:'dupe',name:'DUP_A'},{id:'dupe',name:'DUP_B'}],
  memories:[{sourceRoleId:role,content:'REAL_MEMORY',status:'confirmed'},{sourceRoleId:role,content:'PENDING_MEMORY',status:'pending'},{sourceRoleId:role,content:'FOREIGN_MEMORY',ownerAccountId:'MAO-B'},{sourceRoleId:role,content:'HIDDEN_MEMORY',hiddenInV21:true},{sourceRoleId:'role-b',content:'OTHER_MEMORY'},{sourceRoleId:role,content:'DAILY_ARCHIVED',dailyArchived:true},'SCOPED_LEGACY'],
  history:[{role:'assistant',text:'REAL_CHAT'},{from:'me',text:'LEGACY_VISIBLE'},{role:'assistant',text:'FOREIGN_CHAT',accountId:'MAO-B'},{role:'user',text:'HIDDEN_CHAT',hiddenInV21:true},{role:'assistant',text:'RECALLED_CHAT',recalled:true},{role:'user',text:'OTHER_CHAT',sourceRoleId:'role-b'},{role:'user',text:'PRIVATE_GROUP',type:'group_private'}],
  books:[{id:'book-a',title:'真实世界书',entries:[{name:'合法',content:'REAL_LORE'},{name:'异账户',content:'FOREIGN_ENTRY',accountId:'MAO-B'}]},{id:'book-b',content:'FOREIGN_BOOK',ownerAccountId:'MAO-B'}]
 };
 const storage={getCharacters:()=>records.roles,getWorldbooks:()=>records.books,getMemories:()=>records.memories,getChatHistory:()=>records.history,result:{rawGet:()=>({ok:true,meta:{source:'chat_memories_'+role},value:records.memories})}};
 const window={document:{querySelector:()=>({content:account})},__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:account},PhoneStorage:storage,RoleWorldbookBindings:{filterBooks:(_id,books)=>({ok:true,books})}};
 runInNewContext(raw,{window});return{records,window};
}
test('actual live prompt keeps role persona and eligible history; no other role/account, hidden or pending facts',()=>{
 const {window}=fixture(),p=window.PhoneContext.prepareAppPrompt(role,'companion-live','用户本人正常发言');
 assert.ok(p.ok);assert.doesNotThrow(()=>p.verify());
 for(const term of ['PERSONA_A','REAL_LIFE','计划中','REAL_NPC','REAL_MEMORY','SCOPED_LEGACY','REAL_CHAT','LEGACY_VISIBLE','REAL_LORE','用户本人'])assert.ok(p.text.includes(term),term);
 assert.doesNotMatch(p.text,/PERSONA_B|FOREIGN_|HIDDEN_|PENDING_MEMORY|OTHER_|DAILY_ARCHIVED|RECALLED_CHAT|PRIVATE_GROUP/);
});
test('duplicate or foreign-role imports cannot be chosen or used as live identity',()=>{
 const {window,records}=fixture();assert.deepEqual(Array.from(window.PhoneContext.liveRoomRoleRows(records.roles,account),x=>x.id),['role-a','role-b']);
 for(const id of ['foreign','dupe','missing'])assert.throws(()=>window.PhoneContext.prepareAppPrompt(id,'companion-live',''),/未找到角色/);
});
test('pending live request verification fails if confirmed persona or account changes',()=>{
 const {window,records}=fixture(),p=window.PhoneContext.prepareAppPrompt(role,'companion-live','test');assert.ok(p.ok);records.roles[0].persona='PERSONA_CHANGED';assert.throws(()=>p.verify(),/CONTEXT_SOURCES_CHANGED/);
 const next=window.PhoneContext.prepareAppPrompt(role,'companion-live','test');window.__MAO_ACCOUNT_SCOPE__.accountId='MAO-B';assert.throws(()=>next.verify(),/CONTEXT_ACCOUNT_CHANGED/);
});
function roomGuard(){
 const start=html.indexOf('function invalidateRoomOwner(){'),end=html.indexOf('function schedulePasserby(){',start);
 const writeStart=html.indexOf('function writeRoomState(patch){'),writeEnd=html.indexOf('const savedRoomState=',writeStart);
 assert.ok(start>=0&&end>start&&writeStart>=0&&writeEnd>writeStart);
 const values=new Map,controls=new Map;
 const get=id=>{if(!controls.has(id))controls.set(id,{disabled:false,textContent:'old',value:'old',style:{},classList:{remove(){}},replaceChildren(){this.textContent='';}});return controls.get(id)};
 const make=new Function('values','get',`
 var me={id:'role-a'},active='role-a',owner=true,roomOwnerLost=false,roomPageHidden=false,bgReady=true,viewerTimer=1,passerbyTimer=2,pausedReply=true,stops=[];
 var liveRoster=[],liveRosterRaw=null,liveRosterAccount=null,stream={replaceChildren(){stops.push('stream')}};const $=get;
 var document={visibilityState:'visible',documentElement:{classList:{add(){stops.push('paused')}}}};
 const liveIdentityCurrent=()=>owner,readCurrentCharacter=()=>({id:active}),liveRoomId=()=> 'A::role-a',ROOM_STATE_KEY='rooms';
 const localStorage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};
 const clearInterval=()=>stops.push('viewer'),clearTimeout=()=>stops.push('audience'),clearEphemeralVisuals=()=>stops.push('visuals'),cancelHostReply=()=>stops.push('reply'),stopBackgroundVisuals=()=>stops.push('background'),closeRoomSettings=()=>{},closeGiftSheet=()=>{},closeBgSheet=()=>{};
 ${html.slice(writeStart,writeEnd)}
 ${html.slice(start,end)}
 return {writeRoomState,roomVisible,changeRole:id=>active=id,changeOwner:v=>owner=v,stops};
 `);
 return {...make(values,get),values,get};
}
test('stale implicit role cannot write to old room; all previous simulation and reply activity is stopped',()=>{
 const f=roomGuard();assert.equal(f.writeRoomState({likes:1}),true);let before=f.values.get('rooms');f.changeRole('role-b');assert.equal(f.writeRoomState({likes:2}),false);assert.equal(f.values.get('rooms'),before);
 assert.ok(f.get('messageInput').disabled);assert.equal(f.get('hostNameTop').textContent,'直播间已退出');assert.equal(f.get('messageInput').value,'');assert.deepEqual(f.stops,['viewer','audience','visuals','reply','background','paused','stream']);
 f.changeRole('role-a');assert.equal(f.writeRoomState({likes:3}),false);
});
test('a changed account loses write access even if a role ID is identical',()=>{
 const f=roomGuard();f.changeOwner(false);assert.equal(f.writeRoomState({followed:true}),false);assert.equal(f.values.size,0);assert.ok(f.get('roomSettingsBtn').disabled);assert.equal(f.roomVisible(),false);
});
