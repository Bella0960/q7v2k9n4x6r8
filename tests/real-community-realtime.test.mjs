import test from 'node:test';
import assert from 'node:assert/strict';
import { CommunityRealtime } from '../worker/lib/community-realtime.js';
import { createHarness, fullEnv, ORIGIN } from './fixtures/admin-cloud-harness.mjs';

test('conversation Durable Object broadcasts events to connected sockets', async () => {
 const delivered=[];
 const socket={send(value){delivered.push(JSON.parse(value));}};
 const ctx={getWebSockets(){return [socket];}};
 const realtime=new CommunityRealtime(ctx,{});
 const payload={type:'message',conversationId:'conversation_123',message:{id:'message_123',body:'实时消息'}};
 const response=await realtime.fetch(new Request('https://community-realtime/broadcast',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)}));
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{ok:true,delivered:1});
 assert.deepEqual(delivered,[payload]);
});

test('message API broadcasts after storing a member-authorized private message', async () => {
 const delivered=[];
 const realtime=new CommunityRealtime({getWebSockets(){return [{send(value){delivered.push(JSON.parse(value));}}];}},{});
 const namespace={idFromName(name){return name;},get(){return {fetch(request){return realtime.fetch(request);}};}};
 const h=createHarness({env:fullEnv({COMMUNITY_REALTIME:namespace})});
 const alice=await h.createActiveUser('live_alice');
 const bob=await h.createActiveUser('live_bob');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 await h.admin('/api/community/members/'+bob.accountId+'/follow',alice,{method:'POST'});
 await h.admin('/api/community/members/'+alice.accountId+'/follow',bob,{method:'POST'});
 const opened=await h.admin('/api/community/conversations',alice,{method:'POST',body:{accountId:bob.accountId}});
 assert.equal(opened.status,200,opened.text);
 const conversationId=opened.json.conversation.id;
 const sent=await h.admin('/api/community/conversations/'+conversationId+'/messages',alice,{method:'POST',body:{body:'通过 Durable Object 推送'}});
 assert.equal(sent.status,200,sent.text);
 assert.equal(delivered.length,1);
 assert.equal(delivered[0].type,'message');
 assert.equal(delivered[0].conversationId,conversationId);
 assert.equal(delivered[0].message.id,sent.json.message.id);
 assert.equal(h.exec('SELECT COUNT(*) AS n FROM community_messages WHERE conversation_id=?',conversationId)[0].n,1);
});

test('live socket route enforces session and conversation membership without custom browser headers', async () => {
 const h=createHarness();
 const alice=await h.createActiveUser('live_gate_alice');
 const bob=await h.createActiveUser('live_gate_bob');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 await h.admin('/api/community/members/'+bob.accountId+'/follow',alice,{method:'POST'});
 await h.admin('/api/community/members/'+alice.accountId+'/follow',bob,{method:'POST'});
 const opened=await h.admin('/api/community/conversations',alice,{method:'POST',body:{accountId:bob.accountId}});
 const path='/api/community/conversations/'+opened.json.conversation.id+'/live';
 const request=new Request(ORIGIN+path,{headers:{cookie:alice.cookie,origin:ORIGIN}});
 const response=await h.handleApi(request);
 assert.equal(response.status,426);
 const crossOrigin=await h.handleApi(new Request(ORIGIN+path,{headers:{cookie:alice.cookie,origin:'https://attacker.test'}}));
 assert.equal(crossOrigin.status,403);
 const anonymous=await h.handleApi(new Request(ORIGIN+path,{headers:{origin:ORIGIN}}));
 assert.equal(anonymous.status,401);
});

test('realtime Durable Object rejects malformed broadcasts and non-upgrade socket requests', async () => {
 const realtime=new CommunityRealtime({getWebSockets(){return [];},acceptWebSocket(){}},{});
 const malformed=await realtime.fetch(new Request('https://community-realtime/broadcast',{method:'POST',body:'{}'}));
 assert.equal(malformed.status,400);
 const upgrade=await realtime.fetch(new Request('https://community-realtime/connect'));
 assert.equal(upgrade.status,426);
});


test('blocking a member revokes existing conversation sockets immediately', async () => {
 const closed=[],sockets=[];
 const realtime=new CommunityRealtime({getWebSockets(){return sockets;}},{});
 const namespace={idFromName(name){return name;},get(){return {fetch(request){return realtime.fetch(request);}};}};
 const h=createHarness({env:fullEnv({COMMUNITY_REALTIME:namespace})});
 const alice=await h.createActiveUser('revoke_alice');
 const bob=await h.createActiveUser('revoke_bob');
 sockets.push(
  {deserializeAttachment(){return {accountId:alice.accountId};},close(code,reason){closed.push({accountId:alice.accountId,code,reason});}},
  {deserializeAttachment(){return {accountId:bob.accountId};},close(code,reason){closed.push({accountId:bob.accountId,code,reason});}}
 );
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 await h.admin('/api/community/members/'+bob.accountId+'/follow',alice,{method:'POST'});
 await h.admin('/api/community/members/'+alice.accountId+'/follow',bob,{method:'POST'});
 const opened=await h.admin('/api/community/conversations',alice,{method:'POST',body:{accountId:bob.accountId}});
 assert.equal(opened.status,200,opened.text);
 const blocked=await h.admin('/api/community/members/'+bob.accountId+'/block',alice,{method:'POST'});
 assert.equal(blocked.status,200,blocked.text);
 assert.equal(closed.length,2);
 assert.ok(closed.every(item=>item.code===1008));
});


test('admin suspension closes only the suspended member websocket', async () => {
 const closed=[],sockets=[];
 const realtime=new CommunityRealtime({getWebSockets(){return sockets;}},{});
 const namespace={idFromName(name){return name;},get(){return {fetch(request){return realtime.fetch(request);}};}};
 const h=createHarness({env:fullEnv({COMMUNITY_REALTIME:namespace})});
 const admin=await h.bootstrapAdmin('realtime_moderator');
 const alice=await h.createActiveUser('suspend_alice');
 const bob=await h.createActiveUser('suspend_bob');
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",alice.accountId,h.clock.t);
 h.exec("INSERT INTO community_members(account_id,status,joined_at) VALUES(?,'active',?)",bob.accountId,h.clock.t);
 sockets.push(
  {deserializeAttachment(){return {accountId:alice.accountId};},close(code){closed.push(alice.accountId);}},
  {deserializeAttachment(){return {accountId:bob.accountId};},close(code){closed.push(bob.accountId);}}
 );
 await h.admin('/api/community/members/'+bob.accountId+'/follow',alice,{method:'POST'});
 await h.admin('/api/community/members/'+alice.accountId+'/follow',bob,{method:'POST'});
 const conversation=await h.admin('/api/community/conversations',alice,{method:'POST',body:{accountId:bob.accountId}});
 assert.equal(conversation.status,200,conversation.text);
 const suspended=await h.admin('/api/admin/community/members/'+bob.accountId,admin,{method:'PATCH',body:{status:'suspended'}});
 assert.equal(suspended.status,200,suspended.text);
 assert.deepEqual(closed,[bob.accountId]);
 const deniedRead=await h.admin('/api/community/conversations/'+conversation.json.conversation.id+'/messages',alice);
 assert.equal(deniedRead.status,403);
});
