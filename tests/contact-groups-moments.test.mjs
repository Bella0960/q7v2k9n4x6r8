import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
function fixture(){
 const data=new Map([['ai_custom_characters',JSON.stringify([{id:'A'},{id:'B'},{id:'C'}])]]);
 const localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k),get length(){return data.size},key:i=>[...data.keys()][i]??null};
 const w={document:{querySelector:()=>({content:'acct'})},__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:'acct'}};
 for(const p of ['shared/js/phone/phone_storage.js','settings/js/backup-modules.js','shared/js/phone/moments-chat-action.js'])
   runInNewContext(readFileSync(new URL('../'+p,import.meta.url),'utf8'),{window:w,localStorage,console});
 return {data,w,R:w.PhoneStorage.result};
}
test('one contact group authority: create, assign, rename, remove, stale revisions and deleted members',async()=>{
 const {data,R,w}=fixture();
 let result=await R.mutateContactGroups({action:'create',name:'同学'},0);assert.ok(result.ok);
 const id=result.meta.groupId;
 result=await R.mutateContactGroups({action:'setMembers',id,roleIds:['A','B']},1);assert.ok(result.ok);
 assert.equal(R.resolveContactGroups([id],2).value.join(','),'A,B');
 const audience=w.MomentsChatAction.buildAudience('custom',R.resolveContactGroups([id],2).value,[{id:'A'},{id:'B'},{id:'C'}]);
 assert.equal(audience.visibleTo.join(','),'A,B');
 assert.equal((await R.mutateContactGroups({action:'rename',id,name:'新名称'},1)).error.code,'CONFLICT');
 assert.ok((await R.mutateContactGroups({action:'rename',id,name:'朋友'},2)).ok);
 assert.equal(R.resolveContactGroups([id],2).ok,false);
 data.set('ai_custom_characters',JSON.stringify([{id:'A'},{id:'C'}]));
 assert.equal(R.resolveContactGroups([id],3).value.join(','),'A');
 assert.ok((await R.mutateContactGroups({action:'remove',id},3)).ok);
 assert.equal(R.resolveContactGroups([id],4).ok,false);
 assert.equal(audience.visibleTo.join(','),'A,B','published snapshot does not change with the group');
});
test('group data is backed up, corrupt data never overwritten, cross-account access denied',async()=>{
 const {data,w,R}=fixture();assert.equal(w.MAOMAOBackupRegistry.belongsTo('characters','phone_contact_groups_v1'),true);
 data.set('phone_contact_groups_v1','{broken');assert.equal(R.getContactGroups().error.code,'CORRUPT_DATA');
 assert.equal((await R.mutateContactGroups({action:'create',name:'x'},0)).ok,false);
 assert.equal(data.get('phone_contact_groups_v1'),'{broken');
 w.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'different'};assert.equal(R.getContactGroups().ok,false);
});


test('the actual publisher refuses stale groups and corrupt role/post data before writing',()=>{
 const html=readFileSync(new URL('../forum/post-create.html',import.meta.url),'utf8');
 assert.match(html,/contactGroupReviewRequired = true/);
 assert.match(html,/if \(contactGroupReviewRequired\) \{ showToast\(/);
 assert.match(html,/resolveContactGroups\?\.\(selectedContactGroups,contactGroupRevision\)/);
 assert.match(html,/records = _storage\?\.result\?\.getMoments/);
 assert.match(html,/!records.ok && records.error\?\.code !== 'NOT_FOUND'/);
 assert.match(html,/postContent: post.visibility === 'public' \?/);
});
