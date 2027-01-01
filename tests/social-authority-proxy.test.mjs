import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createMaoSocial} from '../worker/lib/mao-social.js';
import {runtimeMigrations,MIGRATIONS} from '../worker/lib/migrations.js';
import {SQL as S} from '../worker/migrations/0018_mao_social_encrypted.js';
// Note: 0017 slot was repurposed for email verification; social migrations are 0018/0019.
import {createDeviceIdentity,conversationKey,encryptText,decryptText} from '../chat/contacts/real-chat-crypto.mjs';
import {webcrypto} from 'node:crypto';

const A='MAO-AAAAAAAAAAAA',B='MAO-BBBBBBBBBBBB',C='MAO-CCCCCCCCCCCC',F='MAO-FFFFFFFFFFFF';
const NOW=1795530000000;
const tokens=new Map([A,B,C,F].map((id,i)=>[String(i+1).repeat(48),id]));
const tokenFor=id=>[...tokens].find(([_,value])=>value===id)[0];
const actor=(id,role='user')=>({account_id:id,session_id:id+'-session',role,status:'active',authorized_at:NOW});

function setup(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');
 db.exec("CREATE TABLE mao_accounts(id TEXT PRIMARY KEY,username TEXT,role TEXT,status TEXT,authorized_at INTEGER);CREATE TABLE mao_account_sessions(id TEXT PRIMARY KEY,account_id TEXT,expires_at INTEGER,revoked_at INTEGER);CREATE TABLE mao_account_audit(id TEXT PRIMARY KEY,actor_account_id TEXT,target_account_id TEXT,action TEXT,detail_json TEXT,created_at INTEGER)");
 for(const id of [A,B,C,F]){
  db.prepare('INSERT INTO mao_accounts VALUES(?,?,?,?,?)').run(id,id,id===F?'super_admin':'user','active',NOW);
  db.prepare('INSERT INTO mao_account_sessions VALUES(?,?,?,NULL)').run(id+'-session',id,NOW+86400000);
 }
 db.exec(S);
 const exec=(sql,...args)=>{const st=db.prepare(sql);if(/^\s*SELECT\b/i.test(sql)||/\bRETURNING\b/i.test(sql))return st.all(...args);st.run(...args);return [];};
 const store={exec,transaction(fn){db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}},
  isActiveMaoSuperAdminSession(id,sid,at){return !!exec("SELECT s.id FROM mao_account_sessions s JOIN mao_accounts a ON a.id=s.account_id WHERE s.id=? AND s.account_id=? AND s.revoked_at IS NULL AND s.expires_at>? AND a.role='super_admin' AND a.status='active'",sid,id,at)[0];}};
 const auth={async getAuthenticatedAccount(req){
  const id=tokens.get(req.headers.get('authorization')?.replace(/^Bearer /,''));if(!id)return null;
  const row=exec('SELECT role,status,authorized_at FROM mao_accounts WHERE id=?',id)[0];
  const session=exec('SELECT id FROM mao_account_sessions WHERE account_id=? AND revoked_at IS NULL AND expires_at>?',id,NOW)[0];
  return row?.status==='active'&&session?{...actor(id,row.role),authorized_at:row.authorized_at}:null;
 }};
 // Core service with real SQLite store.
 // Note: the gateway delegation path (MAO_IDENTITY_AUTHORITY.fetch) is planned but
 // not yet wired into mao-social.js; we call the core service directly to test
 // the real behavior. Delegated_preview mode throws 503 by design.
 const core=createMaoSocial({store,accountAuth:auth,env:{MAO_SOCIAL_ENABLED:'true',MAO_SOCIAL_E2EE_ENABLED:'true',MAO_SOCIAL_CHAT_ENABLED:'false',MAO_QA_ISOLATED_IDENTITY_CORE:'true',MAO_QA_FOUNDER_ID:F},now:()=>NOW});
 const calls=[];
 async function call(id,path,method='GET',body,context=id){
  const req=new Request('https://preview.example.com'+path,{method,headers:{authorization:'Bearer '+tokenFor(id),'x-mao-account-context':context,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  try{const res=await core.handle(req,new URL(req.url).pathname,method);return {status:res.status,data:await res.json(),cookie:res.headers.get('set-cookie')};}
  catch(e){return {status:e.status||500,data:{error:{code:e.code||'INTERNAL'}}};}
 }
 return {db,call,calls};
}
// Social migrations 0018/0019 are gated: they only activate when
// MAO_IDENTITY_MODE !== 'delegated_preview' AND MAO_SOCIAL_ENABLED === 'true'.
// 0017 is email verification (always included), 0020 is cloud role context (always included).
test('delegated QA and ordinary runtime cannot initialize 0018–0019 even with old gateway social flags',()=>{
 // Explicit schema identity, not a count that goes stale with each new
 // isolated product migration. Gateway/ordinary mode must omit BOTH social
 // migrations and BOTH QA-only creator market migrations, preserving all others.
 const social=['0018_mao_social_encrypted','0019_mao_social_push_consent'];
 const market=['0023_creator_market','0024_creator_market_media'];
 const expected=MIGRATIONS.map(m=>m.version).filter(v=>![...social,...market].includes(v));
 assert.deepEqual(runtimeMigrations({MAO_IDENTITY_MODE:'delegated_preview',MAO_SOCIAL_ENABLED:'true'}).map(m=>m.version),expected);
 assert.deepEqual(runtimeMigrations({}).map(m=>m.version),expected);
 // With local identity/social explicitly enabled the old social block is
 // preserved, but the two new QA-only marketplace migrations remain excluded.
 assert.deepEqual(runtimeMigrations({MAO_IDENTITY_MODE:'local',MAO_SOCIAL_ENABLED:'true'}).map(m=>m.version),MIGRATIONS.map(m=>m.version).filter(v=>!market.includes(v)));
});
test('real SQLite authority: consent, founder approval, encrypted message, removal and revoked peer',async()=>{
 const s=setup();try{
  const {call}=s;
  const code=await call(B,'/api/social/friend-codes','POST');assert.equal(code.status,200);assert.equal(code.cookie,null);
  const reqId='synthetic_request_001';
  const applied=await call(A,'/api/social/friend-requests','POST',{code:code.data.code,requestId:reqId,note:''});assert.equal(applied.data.request?.status,'pending_peer');
  assert.equal((await call(A,'/api/social/friends')).data.friends.length,0);
  assert.equal((await call(F,'/api/admin/social/friend-approvals/'+reqId+'/approve','POST')).status,409);
  assert.equal((await call(B,'/api/social/friend-requests/'+reqId+'/accept','POST')).data.request.status,'pending_admin');
  assert.equal((await call(C,'/api/admin/social/friend-approvals/'+reqId+'/approve','POST')).status,403);
  assert.equal((await call(F,'/api/admin/social/friend-approvals/'+reqId+'/approve','POST')).data.request.status,'approved');
  assert.equal((await call(A,'/api/social/friends')).data.friends[0].id,B);
  const a=await createDeviceIdentity(webcrypto.subtle),b=await createDeviceIdentity(webcrypto.subtle);
  assert.equal((await call(A,'/api/social/e2ee/keys','POST',{publicKey:a.publicKey})).status,200);
  assert.equal((await call(B,'/api/social/e2ee/keys','POST',{publicKey:b.publicKey})).status,200);
  const key=await conversationKey(a.privateKey,b.publicKey,reqId,A,B,webcrypto.subtle);
  const recipientKey=await conversationKey(b.privateKey,a.publicKey,reqId,B,A,webcrypto.subtle);
  const clientMessageId='synthetic_message_001';
  const meta={friendshipId:reqId,senderId:A,recipientId:B,clientMessageId,sk:a.keyId,rk:b.keyId};
  const envelope=await encryptText('synthetic test',key,meta,webcrypto.subtle,webcrypto.getRandomValues.bind(webcrypto));
  const sent=await call(A,'/api/social/e2ee/chats/'+B+'/messages','POST',{clientMessageId,friendshipId:reqId,envelope});assert.equal(sent.status,200);
  const conversations=()=>call(A,'/api/social/e2ee/conversations');
  assert.deepEqual((await conversations()).data.conversations,[{id:B,displayName:B,lastMessageAt:NOW}]);
  assert.deepEqual((await call(C,'/api/social/e2ee/conversations')).data.conversations,[]);
  const got=await call(B,'/api/social/e2ee/chats/'+A+'/messages?after=0');assert.equal(got.status,200);
  assert.equal(await decryptText(got.data.messages[0].envelope,recipientKey,meta,webcrypto.subtle),'synthetic test');
  assert.equal((await call(C,'/api/social/e2ee/chats/'+A+'/messages')).status,403);
  assert.equal((await call(A,'/api/social/chats/'+B+'/messages','POST',{text:'plaintext'})).status,404);
  s.db.prepare("UPDATE mao_accounts SET status='disabled' WHERE id=?").run(B);
  assert.equal((await call(A,'/api/social/e2ee/chats/'+B+'/messages')).status,403);
  assert.equal((await call(A,'/api/social/friends')).data.friends.length,0);
  assert.deepEqual((await conversations()).data.conversations,[]);
  s.db.prepare("UPDATE mao_accounts SET status='active' WHERE id=?").run(B);
  assert.equal((await call(B,'/api/social/friends/'+A+'/block','POST')).data.blocked,true);
  assert.deepEqual((await conversations()).data.conversations,[]);
  assert.equal((await call(A,'/api/social/e2ee/chats/'+B+'/messages')).status,403);
 }finally{s.db.close();}
});
// Account-context and session guards fail closed; delegated_preview mode is intentionally blocked.
test('wrong page/account context is rejected, disabled chat returns 404 for plaintext, delegated_preview blocks all social routes',async()=>{
 const s=setup();try{
  // Wrong account context → 409 ACCOUNT_CONTEXT_CHANGED.
  assert.equal((await s.call(A,'/api/social/friends','GET',undefined,B)).status,409);
  // delegated_preview identity mode blocks all social routes at the top level,
  // throwing ApiError(503, SOCIAL_AUTHORITY_NOT_READY) before any actor check.
  const core=createMaoSocial({store:{exec:()=>[],transaction:fn=>fn()},accountAuth:{getAuthenticatedAccount:async()=>null},env:{MAO_IDENTITY_MODE:'delegated_preview',MAO_SOCIAL_ENABLED:'true'},now:()=>NOW});
  const req=new Request('https://x/api/social/friends',{method:'GET',headers:{'authorization':'Bearer '+tokenFor(A),'x-mao-account-context':A}});
  await assert.rejects(
    ()=>core.handle(req,'/api/social/friends','GET'),
    err=>err.status===503&&err.code==='SOCIAL_AUTHORITY_NOT_READY'
  );
 }finally{s.db.close();}
});
