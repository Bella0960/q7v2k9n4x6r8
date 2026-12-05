import test from 'node:test';
import assert from 'node:assert/strict';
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
