import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { createHarness, fullEnv, ORIGIN } from './fixtures/admin-cloud-harness.mjs';

test('real community interactions are idempotent, block-aware and admin-moderated', async () => {
 const h=createHarness();
 const admin=await h.bootstrapAdmin('community_admin');
 const alice=await h.createActiveUser('community_alice');
 const bob=await h.createActiveUser('community_bob');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 const created=await h.admin('/api/community/posts',{...alice},{method:'POST',body:{title:'第一条真人社区帖子',body:'用于验证互动与治理接口。',topic:'讨论'}});
 assert.equal(created.status,200,created.text);
 const postId=created.json.post.id;
 const like1=await h.admin('/api/community/posts/'+postId+'/like',bob,{method:'POST'});
 const like2=await h.admin('/api/community/posts/'+postId+'/like',bob,{method:'POST'});
 assert.equal(like1.status,200);assert.equal(like2.status,200);
 assert.equal(h.exec('SELECT COUNT(*) AS n FROM community_post_likes WHERE post_id=?',postId)[0].n,1);
 const bookmark=await h.admin('/api/community/posts/'+postId+'/bookmark',bob,{method:'POST'});assert.equal(bookmark.status,200);
 const follow=await h.admin('/api/community/members/'+alice.accountId+'/follow',bob,{method:'POST'});assert.equal(follow.status,200);
 const report=await h.admin('/api/community/reports/post/'+postId,bob,{method:'POST',body:{reason:'other',details:'测试举报'}});assert.equal(report.status,200,report.text);
 const duplicate=await h.admin('/api/community/reports/post/'+postId,bob,{method:'POST',body:{reason:'other'}});assert.equal(duplicate.status,409);
 const reports=await h.admin('/api/admin/community/reports',admin);assert.equal(reports.status,200);assert.equal(reports.json.reports.length,1);
 const handled=await h.admin('/api/admin/community/reports/'+report.json.report.id,admin,{method:'PATCH',body:{status:'resolved',resolution:'已核查'}});assert.equal(handled.status,200,handled.text);
 const blocked=await h.admin('/api/community/members/'+bob.accountId+'/block',alice,{method:'POST'});assert.equal(blocked.status,200);
 const feed=await h.admin('/api/community/posts',bob);assert.equal(feed.status,200);assert.equal(feed.json.posts.some(item=>item.id===postId),false);
 const directComments=await h.admin('/api/community/posts/'+postId+'/comments',bob);assert.equal(directComments.status,404);
 const directReply=await h.admin('/api/community/posts/'+postId+'/comments',bob,{method:'POST',body:{body:'blocked'}});assert.equal(directReply.status,404);
 const directLike=await h.admin('/api/community/posts/'+postId+'/like',bob,{method:'POST'});assert.equal(directLike.status,404);
 const directBookmark=await h.admin('/api/community/posts/'+postId+'/bookmark',bob,{method:'POST'});assert.equal(directBookmark.status,404);
 const refollow=await h.admin('/api/community/members/'+alice.accountId+'/follow',bob,{method:'POST'});assert.equal(refollow.status,403);
 const hidden=await h.admin('/api/admin/community/posts/'+postId,admin,{method:'PATCH',body:{status:'hidden',pinned:true,featured:true}});assert.equal(hidden.status,200,hidden.text);
 const feedAfter=await h.admin('/api/community/posts',alice);assert.equal(feedAfter.status,200);assert.equal(feedAfter.json.posts.some(item=>item.id===postId),false);
 assert.equal(h.exec('SELECT status FROM community_reports WHERE id=?',report.json.report.id)[0].status,'resolved');
});

test('community moderation rejects non-admin users and self-follow attempts', async () => {
 const h=createHarness();
 const admin=await h.bootstrapAdmin('community_admin_two');
 const alice=await h.createActiveUser('community_alice_two');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 const self=await h.admin('/api/community/members/'+alice.accountId+'/follow',alice,{method:'POST'});assert.equal(self.status,400);
 const denied=await h.admin('/api/admin/community/members/'+alice.accountId,alice,{method:'PATCH',body:{status:'suspended'}});assert.equal(denied.status,403);
 const allowed=await h.admin('/api/admin/community/members/'+alice.accountId,admin,{method:'PATCH',body:{status:'suspended'}});assert.equal(allowed.status,200);
 const after=await h.admin('/api/community/posts',alice);assert.equal(after.status,403);
});
test('private messaging requires mutual follow, enforces membership and supports read/report/block', async () => {
 const h=createHarness();
 const alice=await h.createActiveUser('message_alice');
 const bob=await h.createActiveUser('message_bob');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 const denied=await h.admin('/api/community/conversations',alice,{method:'POST',body:{accountId:bob.accountId}});assert.equal(denied.status,403);
 await h.admin('/api/community/members/'+bob.accountId+'/follow',alice,{method:'POST'});
 await h.admin('/api/community/members/'+alice.accountId+'/follow',bob,{method:'POST'});
 const opened=await h.admin('/api/community/conversations',alice,{method:'POST',body:{accountId:bob.accountId}});assert.equal(opened.status,200,opened.text);
 const conversationId=opened.json.conversation.id;
 const sent=await h.admin('/api/community/conversations/'+conversationId+'/messages',alice,{method:'POST',body:{body:'你好，这是一条真人社区私信。'}});assert.equal(sent.status,200,sent.text);
 const received=await h.admin('/api/community/conversations/'+conversationId+'/messages',bob);assert.equal(received.status,200,received.text);assert.equal(received.json.messages.length,1);assert.equal(received.json.messages[0].mine,false);
 const listed=await h.admin('/api/community/conversations',bob);assert.equal(listed.status,200);assert.equal(listed.json.conversations[0].unreadCount,1);
 const read=await h.admin('/api/community/conversations/'+conversationId+'/read',bob,{method:'POST'});assert.equal(read.status,200);
 const outsider=await h.createActiveUser('message_outsider');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",outsider.accountId,h.clock.t);
 const forbiddenReport=await h.admin('/api/community/reports/message/'+sent.json.message.id,outsider,{method:'POST',body:{reason:'other'}});assert.equal(forbiddenReport.status,404);
 const report=await h.admin('/api/community/reports/message/'+sent.json.message.id,bob,{method:'POST',body:{reason:'other',details:'私信举报测试'}});assert.equal(report.status,200,report.text);
 const blocked=await h.admin('/api/community/members/'+bob.accountId+'/block',alice,{method:'POST'});assert.equal(blocked.status,200);
 const blockedRead=await h.admin('/api/community/conversations/'+conversationId+'/messages',bob);assert.equal(blockedRead.status,403);
});
test('private R2 media uploads are validated, member-gated and attachable to posts', async () => {
 const objects=new Map();
 const bucket={
  async put(key,value,options){objects.set(key,{bytes:new Uint8Array(value),httpMetadata:options.httpMetadata});},
  async get(key){const item=objects.get(key);return item?{body:new Blob([item.bytes]).stream()}:null;},
  async delete(key){objects.delete(key);}
 };
 const h=createHarness({env:fullEnv({COMMUNITY_MEDIA:bucket})});
 const alice=await h.createActiveUser('media_alice');
 const bob=await h.createActiveUser('media_bob');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 const form=new FormData();form.append('file',new File([new Uint8Array([137,80,78,71,13,10,26,10,1,2,3])],'tiny.png',{type:'image/png'}));
 const request=new Request(ORIGIN+'/api/community/media',{method:'POST',headers:{cookie:alice.cookie,'x-mao-account-context':alice.accountId,origin:ORIGIN},body:form});
 const uploaded=await h.handleApi(request);const uploadJson=await uploaded.json();assert.equal(uploaded.status,200,JSON.stringify(uploadJson));
 const mediaId=uploadJson.media.id;
 const post=await h.admin('/api/community/posts',alice,{method:'POST',body:{title:'带图片的帖子',body:'图片应由私有存储提供。',topic:'作品',mediaIds:[mediaId]}});assert.equal(post.status,200,post.text);
 const feed=await h.admin('/api/community/posts',alice);assert.deepEqual(feed.json.posts[0].mediaIds,[mediaId]);
 const getRequest=new Request(ORIGIN+'/api/community/media/'+mediaId,{headers:{cookie:bob.cookie,'x-mao-account-context':bob.accountId}});
 const downloaded=await h.handleApi(getRequest);assert.equal(downloaded.status,200);assert.equal(downloaded.headers.get('content-type'),'image/png');
 const blockedDelete=await h.admin('/api/community/media/'+mediaId,alice,{method:'DELETE'});assert.equal(blockedDelete.status,409);
});

test('community member directory only exposes active, unblocked members to joined users', async () => {
 const h=createHarness();
 const alice=await h.createActiveUser('directory_alice');
 const bob=await h.createActiveUser('directory_bob');
 const carol=await h.createActiveUser('directory_carol');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",carol.accountId,h.clock.t);
 const found=await h.admin('/api/community/members?q=directory_b',alice);
 assert.equal(found.status,200,found.text);
 assert.deepEqual(found.json.members.map(x=>x.account_id),[bob.accountId]);
 const block=await h.admin('/api/community/members/'+bob.accountId+'/block',alice,{method:'POST'});
 assert.equal(block.status,200);
 const hidden=await h.admin('/api/community/members?q=directory_b',alice);
 assert.equal(hidden.status,200);
 assert.equal(hidden.json.members.length,0);
});


test('community post comments can be listed and replied to by joined members', async () => {
 const h=createHarness();
 const alice=await h.createActiveUser('comment_alice');
 const bob=await h.createActiveUser('comment_bob');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 const created=await h.admin('/api/community/posts',{...alice},{method:'POST',body:{title:'评论测试',body:'正文',topic:'讨论'}});
 assert.equal(created.status,200,created.text);
 const postId=created.json.post.id;
 const reply=await h.admin('/api/community/posts/'+postId+'/comments',bob,{method:'POST',body:{body:'这是一条真实评论'}});
 assert.equal(reply.status,200,reply.text);
 const listed=await h.admin('/api/community/posts/'+postId+'/comments',alice);
 assert.equal(listed.status,200);
 assert.equal(listed.json.comments.length,1);
 assert.equal(listed.json.comments[0].body,'这是一条真实评论');
});


test('private community files can be uploaded, listed, attached, downloaded and protected', async () => {
 const objects=new Map();
 const bucket={
  async put(key,value,options){objects.set(key,{bytes:new Uint8Array(value),options});},
  async get(key){const item=objects.get(key);return item?{body:new Blob([item.bytes]).stream()}:null;},
  async delete(key){objects.delete(key);}
 };
 const h=createHarness({env:fullEnv({COMMUNITY_MEDIA:bucket})});
 const alice=await h.createActiveUser('file_alice');
 const bob=await h.createActiveUser('file_bob');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 async function upload(session,name,bytes,type){
  const form=new FormData();form.append('file',new File([new Uint8Array(bytes)],name,{type}));
  const request=new Request(ORIGIN+'/api/community/files',{method:'POST',headers:{cookie:session.cookie,'x-mao-account-context':session.accountId,origin:ORIGIN},body:form});
  const response=await h.handleApi(request),text=await response.text();
  let json=null;try{json=JSON.parse(text)}catch{}
  return {status:response.status,text,json,headers:response.headers};
 }
 const uploaded=await upload(alice,'社区资料.pdf',[37,80,68,70,45,49,46,55,10,37,37,69,79,70,10],'application/pdf');
 assert.equal(uploaded.status,200,uploaded.text);
 const fileId=uploaded.json.file.id;
 const library=await h.admin('/api/community/files',alice);
 assert.equal(library.status,200);
 assert.equal(library.json.files[0].id,fileId);
 const privateUpload=await upload(alice,'私人笔记.txt',Array.from(new TextEncoder().encode('仅自己可见')),'text/plain');
 assert.equal(privateUpload.status,200,privateUpload.text);
 const privateRead=await h.admin('/api/community/files/'+privateUpload.json.file.id,bob);
 assert.equal(privateRead.status,403);
 const created=await h.admin('/api/community/posts',alice,{method:'POST',body:{title:'分享资料',body:'这份资料可以下载。',topic:'资源',fileIds:[fileId]}});
 assert.equal(created.status,200,created.text);
 const feed=await h.admin('/api/community/posts',bob);
 assert.equal(feed.status,200);
 assert.equal(feed.json.posts[0].files[0].id,fileId);
 const request=new Request(ORIGIN+'/api/community/files/'+fileId,{headers:{cookie:bob.cookie,'x-mao-account-context':bob.accountId}});
 const downloaded=await h.handleApi(request);
 assert.equal(downloaded.status,200);
 assert.equal(downloaded.headers.get('content-type'),'application/octet-stream');
 assert.match(downloaded.headers.get('content-disposition'),/attachment/);
 assert.equal(await downloaded.text(),'%PDF-1.7\n%%EOF\n');
 const inUse=await h.admin('/api/community/files/'+fileId,alice,{method:'DELETE'});
 assert.equal(inUse.status,409);
 const invalid=await upload(alice,'payload.html',[60,104,116,109,108,62],'text/html');
 assert.equal(invalid.status,415);
});


test('admin console directories require administrator authentication and list moderation targets', async () => {
 const h=createHarness();
 const admin=await h.bootstrapAdmin('community_console_admin');
 const alice=await h.createActiveUser('console_member');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 const created=await h.admin('/api/community/posts',alice,{method:'POST',body:{title:'待管理帖子',body:'后台应能找到这条帖子。',topic:'讨论'}});
 assert.equal(created.status,200,created.text);
 const deniedPosts=await h.admin('/api/admin/community/posts',alice);
 const deniedMembers=await h.admin('/api/admin/community/members',alice);
 assert.equal(deniedPosts.status,403);
 assert.equal(deniedMembers.status,403);
 const posts=await h.admin('/api/admin/community/posts?status=published',admin);
 assert.equal(posts.status,200,posts.text);
 assert.equal(posts.json.posts.some(post=>post.id===created.json.post.id),true);
 const members=await h.admin('/api/admin/community/members?status=active',admin);
 assert.equal(members.status,200,members.text);
 assert.equal(members.json.members.some(member=>member.account_id===alice.accountId),true);
});


test('member and admin HTML inline scripts pass JavaScript syntax checks', () => {
 for (const path of ['real-community/index.html','admin/real-community.html']) {
  const html=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(match=>match[1]).filter(code=>code.trim());
  assert.ok(scripts.length>0,path+' should contain an inline application script');
  scripts.forEach((code,index)=>new Script(code,{filename:path+'#script-'+index}));
 }
});


test('joined community membership is recoverable after a page reload', async () => {
 const h=createHarness();
 const member=await h.createActiveUser('membership_resume');
 const before=await h.admin('/api/community/me',member);
 assert.equal(before.status,200);
 assert.equal(before.json.member,null);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",member.accountId,h.clock.t);
 const after=await h.admin('/api/community/me',member);
 assert.equal(after.status,200);
 assert.equal(after.json.member.status,'active');
});


test('administrator-created invitations are hashed, limited and consumed once', async () => {
 const h=createHarness();
 const admin=await h.bootstrapAdmin('invite_console_admin');
 const alice=await h.createActiveUser('invite_member_alice');
 const bob=await h.createActiveUser('invite_member_bob');
 const denied=await h.admin('/api/admin/community/invites',alice,{method:'POST',body:{maxUses:1,expiresInDays:7}});
 assert.equal(denied.status,403);
 const created=await h.admin('/api/admin/community/invites',admin,{method:'POST',body:{maxUses:1,expiresInDays:7}});
 assert.equal(created.status,200,created.text);
 const code=created.json.invite.code;
 assert.equal(typeof code,'string');
 assert.notEqual(h.exec('SELECT token_hash FROM community_invites WHERE id=?',created.json.invite.id)[0].token_hash,code);
 const redeemed=await h.admin('/api/community/invites/redeem',alice,{method:'POST',body:{code}});
 assert.equal(redeemed.status,200,redeemed.text);
 const replay=await h.admin('/api/community/invites/redeem',bob,{method:'POST',body:{code}});
 assert.equal(replay.status,403);
 const me=await h.admin('/api/community/me',alice);
 assert.equal(me.json.member.status,'active');
});

test('a fresh invitation cannot restore a suspended community membership', async()=>{
 const h=createHarness();
 const admin=await h.bootstrapAdmin('suspend_invite_admin');
 const member=await h.createActiveUser('suspend_invite_member');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'suspended',?)",member.accountId,h.clock.t);
 const created=await h.admin('/api/admin/community/invites',admin,{method:'POST',body:{maxUses:1,expiresInDays:7}});
 assert.equal(created.status,200,created.text);
 const attempt=await h.admin('/api/community/invites/redeem',member,{method:'POST',body:{code:created.json.invite.code}});
 assert.equal(attempt.status,403,attempt.text);
 assert.equal(h.exec('SELECT used_count FROM community_invites WHERE id=?',created.json.invite.id)[0].used_count,0);
 assert.equal(h.exec('SELECT status FROM community_members WHERE account_id=?',member.accountId)[0].status,'suspended');
});
