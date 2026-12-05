import test from 'node:test';
import assert from 'node:assert/strict';
import { createHarness } from './fixtures/admin-cloud-harness.mjs';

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
 assert.equal(h.exec('SELECT COUNT(*) AS n FROM community_post_likes WHERE post_id=?',[postId])[0].n,1);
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
 assert.equal(h.exec('SELECT status FROM community_reports WHERE id=?',[report.json.report.id])[0].status,'resolved');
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