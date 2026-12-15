import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const w={};
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
vm.runInNewContext(read('shared/js/phone/role-public-timeline.js'),{window:w});
vm.runInNewContext(read('shared/js/phone/moments-chat-action.js'),{window:w});
const roles=[{id:'A'},{id:'B'}],policy=w.RolePublicTimeline,can=w.MomentsChatAction.canRoleComment;
const opts={roles,ownerId:'me',accountId:'acct'};
test('new restricted audience is independent of mentions and cannot widen by adding contacts',()=>{
 for(const [mode,selected,a,b] of [['custom',['B'],false,true],['except',['A'],false,true],['private',[],false,false],['friends',[],true,true]]){
   const post={authorId:'me',accountId:'acct',...policy.createAudienceSnapshot(mode,selected,roles),mentions:['A']};
   assert.equal(can(post,'A',opts),a);
   assert.equal(can(post,'B',opts),b);
   assert.equal(can(post,'C',{...opts,roles:[...roles,{id:'C'}]}),false);
   assert.equal(can(post,'B',{...opts,accountId:'wrong'}),false);
 }
});
test('revocation, deleted role, ambiguous legacy mentions and malformed snapshots deny access',()=>{
 const post={authorId:'me',...policy.createAudienceSnapshot('custom',['B'],roles),mentions:['A']};
 assert.equal(can({...post,revokedIds:['B']},'B',opts),false);
 assert.equal(can(post,'B',{...opts,roles:[{id:'A'}]}),false);
 assert.equal(can({...post,audienceVersion:undefined},'B',opts),false);
 assert.equal(can({...post,visibleTo:'B'},'B',opts),false);
 assert.equal(policy.createAudienceSnapshot('custom',['missing'],roles),null);
});
test('publisher uses the existing selector with separate audience state and no unguarded reply implementation',()=>{
 const page=read('forum/post-create.html');
 assert.match(page,/var audienceList = \[\]/);
 assert.match(page,/createAudienceSnapshot\(currentPerm, audienceList, characters\)/);
 assert.doesNotMatch(page,/visibleTo\s*=\s*mentionsList/);
 assert.doesNotMatch(page,/function triggerMentionsReply\(/);
 assert.match(page,/selectionMode === 'audience' \? audienceList : mentionsList/);
});
