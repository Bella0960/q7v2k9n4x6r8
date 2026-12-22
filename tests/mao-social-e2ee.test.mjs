import { SQL as socialSql } from '../worker/migrations/0018_mao_social_encrypted.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {webcrypto} from 'node:crypto';
import {createMaoSocialE2EE} from '../worker/lib/mao-social-e2ee.js';
import {createMaoSocialPush} from '../worker/lib/mao-social-push.js';
import {MAX_MEDIA_BYTES,encryptMedia,decryptMedia,makeMediaMarker,parseMediaMarker} from '../chat/contacts/real-chat-media.mjs';
import {createDeviceIdentity,conversationKey,encryptText,decryptText,idForPublicKey}
  from '../chat/contacts/real-chat-crypto.mjs';

const subtle=webcrypto.subtle;
const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',C='MAO-CCCCCCCCCCCC';
const F='request_generation_0001',TIME=1794530000000;
// Modern Node exposes WebCrypto as a read-only global; browser helpers accept
// an explicit subtle object for deterministic two-device testing.

function setup({enabled=true}={}){
  const db=new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  db.exec('CREATE TABLE mao_accounts (id TEXT PRIMARY KEY,username TEXT,role TEXT,status TEXT,authorized_at INTEGER)');
  db.exec('CREATE TABLE mao_account_sessions (id TEXT PRIMARY KEY,account_id TEXT,expires_at INTEGER,revoked_at INTEGER)');
  db.exec('CREATE TABLE mao_account_audit (id TEXT PRIMARY KEY,actor_account_id TEXT,target_account_id TEXT,action TEXT,detail_json TEXT,created_at INTEGER)');
  for(const [id,name] of [[A,'Alice'],[B,'Bob'],[C,'Carol']]){
    db.prepare('INSERT INTO mao_accounts VALUES(?,?,?,?,?)').run(id,name,'user','active',TIME);
    db.prepare('INSERT INTO mao_account_sessions VALUES(?,?,?,NULL)').run(id+'-session',id,TIME+86400000);
  }
  db.exec(socialSql);
  db.prepare("INSERT INTO mao_social_requests (id,requester_id,recipient_id,pair_low,pair_high,status,note,submitted_code_hash,created_at,updated_at) VALUES(?,?,?,?,?,'approved','','hash',?,?)").run(F,A,B,A,B,TIME,TIME);
  db.prepare("INSERT INTO mao_social_friends(pair_low,pair_high,source_request_id,status,updated_at) VALUES(?,?,?,'accepted',?)").run(A,B,F,TIME);
  const exec=(sql,...args)=>{
    const stmt=db.prepare(sql);
    if(/^\s*SELECT\b/i.test(sql)||/\bRETURNING\b/i.test(sql))return stmt.all(...args);
    stmt.run(...args);return [];
  };
  const store={exec,transaction(fn){
    db.exec('BEGIN IMMEDIATE');
    try{const value=fn();db.exec('COMMIT');return value}
    catch(e){db.exec('ROLLBACK');throw e}
  }};
  const service=createMaoSocialE2EE({store,env:{MAO_SOCIAL_E2EE_ENABLED:enabled?'true':'false'},now:()=>TIME});
  async function call(id,path,method='GET',body){
    const request=new Request('https://mao.example'+path,{method,...(body?{
      headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
    const actor={account_id:id,session_id:id+'-session',role:'user',status:'active',authorized_at:TIME};
    try{
      const response=await service.handle(request,path.split('?')[0],method,actor);
      return {status:response.status,body:await response.json()};
    }catch(error){return {status:error.status||500,body:{error:{code:error.code||'INTERNAL',message:error.message}}}}
  }
  return {db,exec,store,call,close:()=>db.close()};
}
const K='/api/social/e2ee/keys',M='/api/social/e2ee/chats/'+B+'/messages';

test('WebCrypto supports nonexportable two-device ECDH/HKDF/AES-GCM and binds message to friendship',async()=>{
  const alice=await createDeviceIdentity(subtle),bob=await createDeviceIdentity(subtle);
  assert.equal(alice.privateKey.extractable,false);
  assert.equal(bob.privateKey.extractable,false);
  assert.equal(alice.keyId,await idForPublicKey(alice.publicKey,subtle));
  const a=await conversationKey(alice.privateKey,bob.publicKey,F,A,B,subtle);
  const b=await conversationKey(bob.privateKey,alice.publicKey,F,B,A,subtle);
  const data={friendshipId:F,senderId:A,recipientId:B,clientMessageId:'msg_persisted_v1',
    sk:alice.keyId,rk:bob.keyId};
  const envelope=await encryptText('晚上好，小鱼！',a,data,subtle,webcrypto.getRandomValues.bind(webcrypto));
  assert.equal(envelope.v,1);
  assert.ok(!JSON.stringify(envelope).includes('小鱼'));
  assert.equal(await decryptText(envelope,b,data,subtle),'晚上好，小鱼！');
  await assert.rejects(decryptText(envelope,b,{...data,clientMessageId:'wrong'},subtle));
  await assert.rejects(decryptText(envelope,b,{...data,friendshipId:'new_approval'},subtle));
  // Base64url's final character may include unused padding bits. Replacing its
  // last characters with a constant can decode to the *original* random bytes.
  // Flip actual ciphertext and authentication-tag bits instead, deterministically.
  const originalBytes=Buffer.from(envelope.ct,'base64url');
  for(const offset of [0,originalBytes.length-1]){
    const tamperedBytes=Buffer.from(originalBytes);
    tamperedBytes[offset]^=1;
    assert.notDeepEqual(tamperedBytes,originalBytes);
    await assert.rejects(decryptText({...envelope,ct:tamperedBytes.toString('base64url')},b,data,subtle));
  }
});

test('service stores ciphertext only, enforces exact device identities and supports deduplicated retry',async t=>{
  const x=setup();t.after(x.close);
  const alice=await createDeviceIdentity(subtle),bob=await createDeviceIdentity(subtle);
  assert.equal((await x.call(C,K+'/'+A)).status,403,'unapproved stranger cannot inspect keys');
  assert.equal((await x.call(A,K,'POST',{publicKey:alice.publicKey})).status,200);
  assert.equal((await x.call(B,K,'POST',{publicKey:bob.publicKey})).status,200);
  assert.equal((await x.call(A,K,'POST',{publicKey:alice.publicKey})).body.replay,true);
  assert.equal((await x.call(B,K+'/'+A)).body.key.keyId,alice.keyId);
  assert.equal((await x.call(A,K,'POST',{publicKey:bob.publicKey})).status,409);
  const key=await conversationKey(alice.privateKey,bob.publicKey,F,A,B,subtle);
  const clientMessageId='msg_e2ee_first_message_001';
  const meta={friendshipId:F,senderId:A,recipientId:B,clientMessageId,sk:alice.keyId,rk:bob.keyId};
  const envelope=await encryptText('中文双机互发，服务器不能读到明文',key,meta,subtle,webcrypto.getRandomValues.bind(webcrypto));
  const posted=await x.call(A,M,'POST',{friendshipId:F,clientMessageId,envelope});
  assert.equal(posted.status,200,JSON.stringify(posted.body));
  assert.equal(posted.body.message.senderId,A);
  assert.equal(posted.body.message.clientMessageId,clientMessageId);
  assert.ok(!JSON.stringify(posted.body).includes('中文双机互发'));
  const stored=x.db.prepare('SELECT body FROM mao_social_messages').get().body;
  assert.equal(stored,JSON.stringify(envelope));
  assert.ok(!stored.includes('中文'));
  const reply=await x.call(B,'/api/social/e2ee/chats/'+A+'/messages?after=0');
  assert.equal(reply.status,200);
  assert.equal(reply.body.messages.length,1);
  assert.equal(reply.body.messages[0].text,undefined);
  const bobKey=await conversationKey(bob.privateKey,alice.publicKey,F,B,A,subtle);
  assert.equal(await decryptText(reply.body.messages[0].envelope,bobKey,{...meta},subtle),
    '中文双机互发，服务器不能读到明文');
  assert.equal((await x.call(A,M,'POST',{friendshipId:F,clientMessageId,envelope})).body.replay,true);
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM mao_social_messages').get().n,1);
  const plain=await x.call(A,M,'POST',{friendshipId:F,clientMessageId:'msg_plaintext_001',
    text:'SHOULD_NOT_STORE',envelope});
  assert.equal(plain.status,400);
  assert.equal(plain.body.error.code,'E2EE_PLAINTEXT_REJECTED');
  const changed=await x.call(A,M,'POST',{friendshipId:F,clientMessageId,
    envelope:{...envelope,iv:'AAAAAAAAAAAAAAAA'}});
  assert.equal(changed.status,409);
  const wrong=await x.call(A,M,'POST',{friendshipId:F,clientMessageId:'msg_bad_sender_key',
    envelope:{...envelope,sk:'f'.repeat(32)}});
  assert.equal(wrong.status,409);
  x.exec("UPDATE mao_social_friends SET status='removed' WHERE pair_low=? AND pair_high=?",A,B);
  assert.equal((await x.call(A,M)).status,403);
  assert.equal((await x.call(B,K+'/'+A)).status,403);
});

test('E2EE feature remains server-disabled by default, rejects invalid point and never reuses plaintext',async t=>{
  const blocked=setup({enabled:false});t.after(blocked.close);
  assert.equal((await blocked.call(A,K)).status,503);
  assert.equal(blocked.exec('SELECT COUNT(*) AS n FROM mao_social_e2ee_keys')[0].n,0);
  const x=setup();t.after(x.close);
  const bad=await x.call(A,K,'POST',{publicKey:'B'+'A'.repeat(86)});
  assert.equal(bad.status,400);
  const invalid=await x.call(A,M,'POST',{friendshipId:F,clientMessageId:'msg_invalid_payload',
    envelope:{v:1,iv:'AAAAAAAAAAAAAAAA',ct:'hello',sk:'0'.repeat(32),rk:'1'.repeat(32)}});
  assert.equal(invalid.status,400);
  assert.equal(x.exec('SELECT COUNT(*) AS n FROM mao_social_messages')[0].n,0);
});

test('one new independent chat page is wired into approved friends, without AI APIs or plaintext transport',async()=>{
  const {readFileSync}=await import('node:fs');
  const page=readFileSync(new URL('../chat/contacts/real-chat.html',import.meta.url),'utf8');
  const friends=readFileSync(new URL('../chat/contacts/real-friends.html',import.meta.url),'utf8');
  const backend=readFileSync(new URL('../worker/lib/mao-social-e2ee.js',import.meta.url),'utf8');
  assert.match(friends,/real-chat\.html\?peer=/);
  assert.match(page,/real-chat-crypto\.mjs/);
  assert.match(page,/encryptText\(/);
  assert.match(page,/decryptText\(/);
  assert.match(page,/setInterval\(/);
  assert.match(page,/3000/);
  assert.match(page,/x-mao-account-context/);
  assert.match(page,/清除网站数据/);
  assert.match(backend,/E2EE_PLAINTEXT_REJECTED/);
  assert.doesNotMatch(page,/\/api\/ai\//);
});


test('image and recorded voice travel as separate ciphertext blobs scoped to approved E2EE friendship',async t=>{
  const x=setup();t.after(x.close);
  const alice=await createDeviceIdentity(subtle),bob=await createDeviceIdentity(subtle);
  assert.equal((await x.call(A,K,'POST',{publicKey:alice.publicKey})).status,200);
  assert.equal((await x.call(B,K,'POST',{publicKey:bob.publicKey})).status,200);
  const outbound=await conversationKey(alice.privateKey,bob.publicKey,F,A,B,subtle);
  const inbound=await conversationKey(bob.privateKey,alice.publicKey,F,B,A,subtle);
  const cases=[
    {kind:'image',mime:'image/jpeg',bytes:new TextEncoder().encode('SYNTHETIC_JPEG_PRIVATE_IMAGE_BYTES')},
    {kind:'voice',mime:'audio/mp4',bytes:new TextEncoder().encode('SYNTHETIC_M4A_VOICE_PRIVATE_BYTES')},
    {kind:'voice',mime:'audio/webm',bytes:new TextEncoder().encode('SYNTHETIC_WEBM_VOICE_PRIVATE_BYTES')}
  ];
  for(let i=0;i<cases.length;i++){
    const item=cases[i];
    const mediaId='med_example_attachment_'+String(i).padStart(16,'0');
    const clientMessageId='msg_media_unit_test_'+String(i).padStart(8,'0');
    const meta={friendshipId:F,senderId:A,recipientId:B,clientMessageId,
      mediaId,kind:item.kind,mime:item.mime,sk:alice.keyId,rk:bob.keyId};
    const attachment=await encryptMedia(item.bytes,outbound,meta,subtle,webcrypto.getRandomValues.bind(webcrypto));
    const envelope=await encryptText(makeMediaMarker(mediaId,item.kind),outbound,meta,subtle,webcrypto.getRandomValues.bind(webcrypto));
    const path='/api/social/e2ee/chats/'+B+'/media';
    const body={clientMessageId,friendshipId:F,envelope,attachment};
    const accepted=await x.call(A,path,'POST',body);
    assert.equal(accepted.status,200,JSON.stringify(accepted.body));
    assert.equal(accepted.body.mediaId,mediaId);
    const received=await x.call(B,'/api/social/e2ee/chats/'+A+'/media/'+mediaId);
    assert.equal(received.status,200,JSON.stringify(received.body));
    assert.equal(received.body.friendshipId,F);
    assert.equal(received.body.clientMessageId,clientMessageId);
    const decoded=await decryptMedia(received.body.attachment,inbound,meta,subtle);
    assert.deepEqual(decoded,item.bytes);
    const stored=x.db.prepare('SELECT ciphertext FROM mao_social_e2ee_media WHERE id=?').get(mediaId);
    assert.equal(stored.ciphertext,attachment.ct);
    assert.ok(!stored.ciphertext.includes('PRIVATE'));
    const repeat=await x.call(A,path,'POST',body);
    assert.equal(repeat.status,200);
    assert.equal(repeat.body.replay,true);
    const forged=await x.call(A,path,'POST',{...body,attachment:{...attachment,iv:'AAAAAAAAAAAAAAAA'}});
    assert.equal(forged.status,409,'same message ID must not accept different encrypted media');
    const unauthorized=await x.call(C,'/api/social/e2ee/chats/'+A+'/media/'+mediaId);
    assert.equal(unauthorized.status,403);
    await assert.rejects(decryptMedia(received.body.attachment,inbound,{...meta,recipientId:C},subtle));
    assert.equal(parseMediaMarker(await decryptText(envelope,inbound,meta,subtle)).id,mediaId);
  }
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM mao_social_e2ee_media').get().n,3);
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM mao_social_messages').get().n,3);
  const history=await x.call(B,'/api/social/e2ee/chats/'+A+'/messages?after=0');
  assert.equal(history.body.messages.length,3);
  assert.ok(history.body.messages.every(m=>!('attachment' in m) && !('text' in m)),
    'regular conversation polling must not carry large ciphertext blobs');

  x.exec("UPDATE mao_social_friends SET status='removed' WHERE pair_low=? AND pair_high=?",A,B);
  assert.equal((await x.call(B,'/api/social/e2ee/chats/'+A+'/media/'+
    'med_example_attachment_0000000000000000')).status,403);
});

test('media upload rejects plaintext, unsupported types, invalid size and stolen ciphertext identity',async t=>{
  const x=setup();t.after(x.close);
  const alice=await createDeviceIdentity(subtle),bob=await createDeviceIdentity(subtle);
  await x.call(A,K,'POST',{publicKey:alice.publicKey});
  await x.call(B,K,'POST',{publicKey:bob.publicKey});
  const key=await conversationKey(alice.privateKey,bob.publicKey,F,A,B,subtle);
  const meta={friendshipId:F,senderId:A,recipientId:B,clientMessageId:'msg_bad_media_payload_0001',
    mediaId:'med_invalid_file_0000000000000001',kind:'image',mime:'image/jpeg',
    sk:alice.keyId,rk:bob.keyId};
  const attachment=await encryptMedia(new Uint8Array([1,2,3,4,5]),key,meta,
    subtle,webcrypto.getRandomValues.bind(webcrypto));
  const envelope=await encryptText(makeMediaMarker(meta.mediaId,'image'),key,meta,subtle,
    webcrypto.getRandomValues.bind(webcrypto));
  const path='/api/social/e2ee/chats/'+B+'/media';
  const plain=await x.call(A,path,'POST',{clientMessageId:meta.clientMessageId,friendshipId:F,
    envelope,attachment,bytes:'rawPhoto'});
  assert.equal(plain.status,400);
  assert.equal(plain.body.error.code,'E2EE_PLAINTEXT_REJECTED');
  const badMime=await x.call(A,path,'POST',{clientMessageId:meta.clientMessageId,friendshipId:F,
    envelope,attachment:{...attachment,mime:'image/svg+xml'}});
  assert.equal(badMime.status,400);
  const badKeys=await x.call(A,path,'POST',{clientMessageId:meta.clientMessageId,friendshipId:F,
    envelope,attachment:{...attachment,sk:'0'.repeat(32)}});
  assert.equal(badKeys.status,409);
  await assert.rejects(encryptMedia(new Uint8Array(MAX_MEDIA_BYTES+1),key,meta,
    subtle,webcrypto.getRandomValues.bind(webcrypto)));
  assert.equal(x.db.prepare('SELECT COUNT(*) AS n FROM mao_social_e2ee_media').get().n,0);
});

test('only two compact image and microphone controls are added to the existing private chat footer',async()=>{
  const {readFileSync}=await import('node:fs');
  const source=readFileSync(new URL('../chat/contacts/real-chat.html',import.meta.url),'utf8');
  const server=readFileSync(new URL('../worker/lib/mao-social-e2ee.js',import.meta.url),'utf8');
  for(const id of ['photoBtn','voiceBtn','photoInput'])assert.match(source,new RegExp('id="'+id+'"'));
  assert.match(source,/getUserMedia/);
  assert.match(source,/MediaRecorder/);
  assert.match(source,/encryptMedia/);
  assert.match(source,/decryptMedia/);
  assert.match(source,/image\/jpeg/);
  assert.match(source,/recorder\.start/);
  assert.match(source,/MAX_MEDIA_BYTES/);
  assert.doesNotMatch(source,/\/api\/ai\//);
  assert.match(server,/E2EE_PLAINTEXT_REJECTED/);
});

test('social push retries only the failed recipient device and suppresses revoked conversations', async t => {
  const x = setup();
  t.after(x.close);
  const alice = await createDeviceIdentity(subtle);
  const bob = await createDeviceIdentity(subtle);
  await x.call(A, K, 'POST', { publicKey: alice.publicKey });
  await x.call(B, K, 'POST', { publicKey: bob.publicKey });
  const key = await conversationKey(alice.privateKey, bob.publicKey, F, A, B, subtle);
  const post = async clientMessageId => {
    const envelope = await encryptText('仅合成私聊内容', key, {
      friendshipId: F, senderId: A, recipientId: B, clientMessageId,
      sk: alice.keyId, rk: bob.keyId
    }, subtle);
    const result = await x.call(A, M, 'POST', { clientMessageId, friendshipId: F, envelope });
    assert.equal(result.status, 200);
    return result.body.message;
  };
  const first = await post('push_retry_example');
  let time = TIME;
  const calls = [];
  const push = createMaoSocialPush({
    store: x.store,
    now: () => time,
    listDevices: async accountId => {
      assert.equal(accountId, B);
      return [
        { id: 'first', accountId: B },
        { id: 'second', accountId: B },
        { id: 'other', accountId: C }
      ];
    },
    send: async ({ accountId, eventId, device, payload }) => {
      assert.equal(accountId, B);
      assert.deepEqual(payload, {
        type: 'mao-social-message', title: '真人消息', body: '你收到了一条新消息', eventId
      });
      calls.push(device.id);
      return device.id === 'second' && time === TIME ? 'retry' : 'sent';
    }
  });
  await Promise.all([push.dispatch(), push.dispatch()]);
  assert.deepEqual(calls, ['first', 'second']);
  await push.dispatch();
  assert.equal(calls.length, 2);
  time += 30_000;
  await push.dispatch();
  await push.dispatch();
  assert.deepEqual(calls, ['first', 'second', 'second']);
  assert.equal(x.exec('SELECT COUNT(*) AS n FROM mao_social_push_deliveries WHERE message_id=?', first.id)[0].n, 2);
  await post('push_blocked_example');
  x.exec("UPDATE mao_social_friends SET status='removed'");
  await push.dispatch();
  assert.equal(calls.length, 3);
});

test('offline pagination and read receipts are bound to recipient and friendship generation', async t => {
  const x = setup();
  t.after(x.close);
  const alice = await createDeviceIdentity(subtle);
  const bob = await createDeviceIdentity(subtle);
  await x.call(A, K, 'POST', { publicKey: alice.publicKey });
  await x.call(B, K, 'POST', { publicKey: bob.publicKey });
  const key = await conversationKey(alice.privateKey, bob.publicKey, F, A, B, subtle);
  for (let i = 0; i < 51; i++) {
    const clientMessageId = 'pagination_message_' + i;
    const envelope = await encryptText('分页', key, {
      friendshipId: F, senderId: A, recipientId: B, clientMessageId, sk: alice.keyId, rk: bob.keyId
    }, subtle);
    assert.equal((await x.call(A, M, 'POST', { friendshipId: F, clientMessageId, envelope })).status, 200);
  }
  const route = '/api/social/e2ee/chats/' + A;
  const first = (await x.call(B, route + '/messages')).body;
  assert.equal(first.messages.length, 50);
  assert.equal(first.hasMore, true);
  const last = (await x.call(B, route + '/messages?after=' + first.nextCursor + '&generation=' + F)).body;
  assert.equal(last.messages.length, 1);
  assert.equal(last.hasMore, false);
  assert.equal((await x.call(B, route + '/messages?after=10000&generation=unrelated')).body.messages.length, 50);
  const ids = [last.messages[0].id];
  assert.equal((await x.call(C, route + '/receipts', 'POST', { ids, friendshipId: F, state: 'read' })).status, 403);
  assert.equal((await x.call(A, '/api/social/e2ee/chats/' + B + '/receipts', 'POST', { ids, friendshipId: F, state: 'read' })).status, 404);
  for (const state of ['delivered', 'read', 'delivered']) {
    assert.equal((await x.call(B, route + '/receipts', 'POST', { ids, friendshipId: F, state })).status, 200);
  }
  assert.deepEqual(x.exec('SELECT delivered_at,read_at FROM mao_social_receipts').map(row => ({...row})),
    [{ delivered_at: TIME, read_at: TIME }]);
});
