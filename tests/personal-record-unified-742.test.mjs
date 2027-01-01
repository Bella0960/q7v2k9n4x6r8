import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function fixture(){
 const a={id:'a',name:'默认',nickname:'甲',region:'武汉',wechatId:'@a',persona:'甲设定',updatedAt:1};
 const b={id:'b',name:'第二身份',nickname:'乙',region:'上海',wechatId:'@b',persona:'乙设定',updatedAt:2};
 const items=new Map([['user_masks',JSON.stringify([a,b])],['active_mask_id','a'],['myProfile',JSON.stringify({nickname:'甲',region:'武汉',wechatId:'@a',about:'甲设定',unrelated:'preserve'})],['chat_history_role',JSON.stringify([1,2])]]);
 const storage={getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,String(v)),removeItem:k=>items.delete(k)};
 const ctx={localStorage:storage,Date};vm.runInNewContext(read('shared/js/mask.js'),ctx);return {system:ctx.MaskSystem,items,storage};
}
test('both current chat roots expose only the new profile edit entry; old URLs are redirects',()=>{
 for(const file of ['chat/v21/home.html','chat/v21/r21.html']){const s=read(file);assert.match(s,/data-personal-record-entry[^>]*>\[ 个人资料 \]/);assert.doesNotMatch(s,/rootnav\('me',[^\n]*\[ SYSTEM \]/);}
 assert.doesNotMatch(read('shared/js/chat-v21-bridge.js'),/label\('SYSTEM ARCHIVE',/);
 for(const [file,path] of [['profile/edit-profile.html','../chat/v21/r21.html?page=editRecord&fromRoot=me'],['worldbook/mask/mask.html','../../chat/v21/r21.html?page=editRecord&fromRoot=me&manage=mask']]){const s=read(file);assert.ok(s.includes(path));assert.ok(s.length<450);assert.doesNotMatch(s,/MaskSystem|getElementById\('saveBtn'\)|class="mask-entry"/);}
 assert.doesNotMatch(read('shared/js/chat-v21-p0.js'),/r21MaskEditor|r21SelfPersona/);
 assert.match(read('chat/v21/r21.html'),/record-mask-overlay[\s\S]*background:rgba\(255,255,255,.08\)/);
});
test('profile updates commit aliases and region atomically; stale draft refuses overwriting a different identity',()=>{
 const {system:s,items}=fixture(),old=items.get('myProfile'),before=items.get('user_masks'),history=items.get('chat_history_role');
 assert.equal(s.savePersonalRecord({nickname:'新甲',name:'新甲',about:'更新设定',persona:'更新设定',region:'湖北',wechatId:'@new'},'a','a',old,1),true);
 assert.equal(s.getActiveIdentity().profile.about,'更新设定');assert.equal(s.getActiveIdentity().profile.region,'湖北');assert.equal(s.getActiveIdentity().profile.wechatId,'@new');
 assert.equal(JSON.parse(items.get('myProfile')).unrelated,'preserve');assert.deepEqual(JSON.parse(items.get('user_masks'))[1],JSON.parse(before)[1]);assert.equal(items.get('chat_history_role'),history);
 assert.equal(s.savePersonalRecord({nickname:'过期'},'a','a',old,1),false);
});
test('quota or silent write failure rolls back all profile and mask writes',()=>{
 const {system:s,items,storage}=fixture(),before=new Map(items),write=storage.setItem;
 storage.setItem=(k,v)=>{if(k==='myProfile')throw Error('quota');write(k,v);};
 assert.equal(s.savePersonalRecord({nickname:'新甲',name:'新甲'},'a','a',items.get('myProfile'),1),false);
 assert.deepEqual(items,before);
 storage.setItem=(k,v)=>{if(k!=='myProfile')write(k,v);};
 assert.equal(s.savePersonalRecord({nickname:'新甲',name:'新甲'},'a','a',items.get('myProfile'),1),false);assert.deepEqual(items,before);
});
test('mask definition management protects default/current and never deletes chat data',()=>{
 const {system:s,items}=fixture(),history=items.get('chat_history_role');
 assert.equal(s.removeInactiveMaskDefinition('a',1),false);assert.equal(s.updateMaskDefinition('b',{name:'乙修改',nickname:'乙昵称',persona:'乙新设定',avatar:''},99),false);
 assert.equal(s.updateMaskDefinition('b',{name:'乙修改',nickname:'乙昵称',persona:'乙新设定',avatar:''},2),true);const changed=s.getMasks()[1];
 assert.equal(changed.region,'上海');assert.equal(changed.wechatId,'@b');assert.equal(s.getActiveId(),'a');assert.equal(s.getActiveIdentity().profile.about,'甲设定');
 assert.equal(s.removeInactiveMaskDefinition('b',changed.updatedAt),true);assert.equal(items.get('chat_history_role'),history);assert.equal(s.getActiveId(),'a');
});
test('saving profile cannot switch a different mask or overwrite original identity',()=>{
 const {system:s,items}=fixture(),before=new Map(items);
 assert.equal(s.savePersonalRecord({nickname:'串号'},'b','a',items.get('myProfile'),2),false);
 assert.deepEqual(items,before);
});
