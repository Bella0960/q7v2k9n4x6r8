import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from '../worker/lib/migrations.js';
import { createStore } from '../worker/lib/store.js';
import { cloudRoleExecutorConfigured, executeCloudTick } from '../worker/lib/cloud-role-executor.js';
import { TRIAL_MODEL, TRIAL_PERSONA, TRIAL_PERSONA_SHA, TRIAL_SLOT, TRIAL_PREFIX } from '../worker/lib/qa-ai-trial.js';
import { dispatchPendingOutboundPushes } from '../worker/lib/app.js';

function fixture(t) {
  const db=new DatabaseSync(':memory:'); t.after(()=>db.close());
  const exec=(sql,...args)=>db.prepare(sql).all(...args), clock={t:1800000000000};
  applyMigrations(exec,clock.t);
  const store=createStore(exec),userId='MAO-QATRIAL000001',deviceId='fixture-ai-device',sessionId='fixture-ai-session',characterId='fixture-ai-role';
  const username='mao_qa_trial_fixture';
  exec("INSERT INTO mao_accounts(id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at) VALUES(?,?,?,?,?,'user','active',?,?)",userId,username,username,'fixture','fixture',clock.t,clock.t);
  exec('INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)',sessionId,userId,'a'.repeat(64),clock.t,clock.t+3600000,clock.t);
  exec('INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)','other-session',userId,'b'.repeat(64),clock.t,clock.t+3600000,clock.t);
  for(const [id,sid] of [[deviceId,sessionId],['other-device','other-session']]) exec('INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at,session_id) VALUES(?,?,?,?,?,?)',id,'fixture',userId,clock.t,clock.t,sid);
  store.setUserAutonomy(userId,true,clock.t,deviceId);
  store.setCharacterAutonomy(userId,characterId,true,clock.t,deviceId);
  exec('INSERT INTO character_context_versions(user_id,character_id,version,updated_at,updated_by_device_id) VALUES(?,?,?,?,?)',userId,characterId,2,clock.t,deviceId);
  exec('INSERT INTO cloud_role_context VALUES(?,?,?,?,?,?,?)',userId,characterId,1,2,deviceId,sessionId,TRIAL_PERSONA);
  let calls=0,active=true,allow=true,modelHook=async()=>({response:'A fictional greeting.'});
  const env={MAO_IDENTITY_MODE:'delegated_preview',MAO_IDENTITY_AUTHORITY_MODE:'existing_worker', MAO_BACKGROUND_IDENTITY_SECRET:'s'.repeat(40),
    MAO_IDENTITY_AUTHORITY:{async fetch(){ return Response.json({ok:true,active,account:{id:userId,username,role:'user',status:'active'}}); }},
    MAO_QA_AI_TRIAL:'true',MAO_QA_AI_TRIAL_FREE_HARD_LIMIT_REVIEWED:'true',
    MAO_QA_AI_TRIAL_MODEL:TRIAL_MODEL,MAO_QA_AI_TRIAL_PERSONA_SHA256:TRIAL_PERSONA_SHA,
    MAO_QA_AI_TRIAL_ACCOUNT_ID:userId,MAO_QA_AI_TRIAL_DEVICE_ID:deviceId,MAO_QA_AI_TRIAL_CHARACTER_ID:characterId,
    MAO_QA_AI_TRIAL_SESSION_ID:sessionId,MAO_QA_AI_TRIAL_RUN_ID:'synthetic_run_000001',
    MAO_QA_AI_TRIAL_GLOBAL_REVISION:String(clock.t),MAO_QA_AI_TRIAL_ROLE_REVISION:String(clock.t),MAO_QA_AI_TRIAL_CONTEXT_REVISION:'1',
    MAO_QA_AI_TRIAL_CONTEXT_VERSION:'2',MAO_QA_AI_TRIAL_EXPIRES_AT:String(clock.t+120000),
    AI:{async run(model,payload){calls++;assert.equal(model,TRIAL_MODEL);assert.equal(payload.max_tokens,100);assert.equal(payload.messages[1].content,TRIAL_PERSONA);return modelHook();}}
  };
  const tick=(testEnv=env,storeOverride=store)=>executeCloudTick({store:storeOverride,env:testEnv,now:()=>clock.t,config:{leaseMs:60000,tickLimit:4,retryBackoffMs:[1000]},policy:()=>({autonomyAllowed:allow,characterState:allow?'active':'sleep'})});
  return {db,exec,store,env,tick,clock,userId,deviceId,sessionId,characterId,get calls(){return calls;},hook(fn){modelHook=fn;},active(v){active=v;},allow(v){allow=v;}};
}

test('trial fails closed for invalid configuration, identity, or current authorization; no normal executor activation',async t=>{
  const f=fixture(t);
  f.store.enqueueActivity({id:'normal-job',deviceId:f.deviceId,characterId:f.characterId,kind:'contact',scheduledAt:f.clock.t,now:f.clock.t,maxAttempts:3,payload:{contextVersion:2,cloudContextRevision:1}});
  const overrides=[
    {MAO_QA_AI_TRIAL:'false'}, {MAO_IDENTITY_MODE:'local'}, {MAO_QA_AI_TRIAL_FREE_HARD_LIMIT_REVIEWED:'false'},
    {MAO_QA_AI_TRIAL_ACCOUNT_ID:'MAO-WRONGACCOUNT01'}, {MAO_QA_AI_TRIAL_DEVICE_ID:'other-device'},
    {MAO_QA_AI_TRIAL_CHARACTER_ID:'wrong-role'},{MAO_QA_AI_TRIAL_SESSION_ID:'wrong-session'},
    {MAO_QA_AI_TRIAL_MODEL:'@cf/other-model'}, {MAO_QA_AI_TRIAL_PERSONA_SHA256:'bad'},
    {MAO_QA_AI_TRIAL_GLOBAL_REVISION:'0'},{MAO_QA_AI_TRIAL_ROLE_REVISION:'0'},
    {MAO_QA_AI_TRIAL_CONTEXT_REVISION:'0'}, {MAO_QA_AI_TRIAL_CONTEXT_VERSION:'3'},
    {MAO_QA_AI_TRIAL_EXPIRES_AT:String(f.clock.t)}, {MAO_QA_AI_TRIAL_EXPIRES_AT:String(f.clock.t+3600001)},
    {MAO_CLOUD_ROLE_EXECUTOR:'true',MAO_CLOUD_ROLE_MODEL:'@cf/normal-model'}
  ];
  for(const o of overrides){const env={...f.env,...o};assert.equal(cloudRoleExecutorConfigured(env),false);await f.tick(env);assert.equal(f.calls,0,JSON.stringify(o));}
  f.active(false);await f.tick();f.active(true);f.allow(false);await f.tick();f.allow(true);
  f.store.setCharacterAutonomy(f.userId,f.characterId,false,f.clock.t+1,f.deviceId);await f.tick();
  assert.equal(f.calls,0);assert.equal(f.exec('SELECT count(*) n FROM execution_log WHERE id=?',TRIAL_SLOT)[0].n,0);
  assert.equal(f.store.getActivity('normal-job').attempt_count,0);
});

test('exact synthetic scope allows one reservation and one outbox across concurrent ticks, restarts and replacement nonce',async t=>{
  const f=fixture(t);
  const outcomes=await Promise.all([f.tick(),f.tick(),f.tick()]);
  assert.equal(outcomes.reduce((n,r)=>n+r.generated,0),1);
  assert.equal(f.calls,1);
  assert.equal(f.exec('SELECT count(*) n FROM execution_log WHERE id=?',TRIAL_SLOT)[0].n,1);
  const rows=f.exec('SELECT * FROM outbound_messages');
  assert.equal(rows.length,1);assert.equal(rows[0].server_message_id,TRIAL_PREFIX+f.env.MAO_QA_AI_TRIAL_RUN_ID);
  assert.equal(JSON.parse(rows[0].payload_json).text,'A fictional greeting.');
  await f.tick(f.env,createStore(f.exec));await f.tick({...f.env,MAO_QA_AI_TRIAL_RUN_ID:'new_nonce_00000001'});assert.equal(f.calls,1);
  const access={userId:f.userId,deviceId:f.deviceId,characterId:f.characterId,serverMessageId:rows[0].server_message_id};
  assert.ok(f.store.getOutboundAccess(access));assert.equal(f.store.getOutboundAccess({...access,deviceId:'other-device'}),null);
  assert.equal(f.store.listPendingOutboundMessages(access).length,1);
  assert.equal(f.store.listPendingOutboundMessages({...access,deviceId:'other-device'}).length,0);
  const vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const browser=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const raw=async key=>Buffer.from(await crypto.subtle.exportKey('raw',key)).toString('base64url');
  Object.assign(f.env,{VAPID_PUBLIC_KEY:await raw(vapid.publicKey),VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',vapid.privateKey)).d,VAPID_SUBJECT:'mailto:fixture@example.test'});
  for(const id of [f.deviceId,'other-device'])f.exec('INSERT INTO push_subscriptions(id,device_id,endpoint,p256dh,auth_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',id,id,'https://push.example.com/'+id,await raw(browser.publicKey),Buffer.alloc(16,1).toString('base64url'),f.clock.t,f.clock.t);
  const targets=[];
  const send=env=>dispatchPendingOutboundPushes({store:f.store,env,now:()=>f.clock.t,fetchImpl:async url=>{targets.push(String(url));return new Response(null,{status:201});}});
  assert.equal((await send({...f.env,MAO_QA_AI_TRIAL:'false'})).attempted,0);
  assert.equal((await send({...f.env,MAO_QA_AI_TRIAL_RUN_ID:'new_nonce_00000001'})).attempted,0);
  assert.equal((await send(f.env)).sent,1);assert.deepEqual(targets,['https://push.example.com/'+f.deviceId]);
  assert.equal((await send(f.env)).attempted,0);
});

test('a failed, late, or revoked model response is never retried or stored',async t=>{
  for(const reason of ['model error','lease expiry','session revoke','identity revoke','role revoke','schedule deny','invalid output'])await t.test(reason,async st=>{
    const f=fixture(st);f.hook(async()=>{
      if(reason==='model error')throw Error('fixture failure');
      if(reason==='lease expiry')f.clock.t+=60001;
      if(reason==='session revoke')f.exec('UPDATE mao_account_sessions SET revoked_at=? WHERE id=?',f.clock.t,f.sessionId);
      if(reason==='identity revoke')f.active(false);
      if(reason==='role revoke')f.store.setCharacterAutonomy(f.userId,f.characterId,false,f.clock.t+1,f.deviceId);
      if(reason==='schedule deny')f.allow(false);
      if(reason==='invalid output')return {response:'https://example.test/'};
      return {response:'A fictional greeting.'};
    });
    const result=await f.tick();assert.equal(result.generated,0);assert.equal(f.calls,1);
    assert.equal(f.exec('SELECT count(*) n FROM outbound_messages')[0].n,0);
    assert.equal(f.exec('SELECT count(*) n FROM execution_log WHERE id=?',TRIAL_SLOT)[0].n,1);
    await f.tick();await f.tick({...f.env,MAO_QA_AI_TRIAL_RUN_ID:'new_nonce_00000001'});assert.equal(f.calls,1);
  });
});

test('real delegated router prepares only the exact synthetic context; ordinary readiness/contact remain unavailable',async t=>{
  const {createHarness,fullEnv}=await import('./fixtures/admin-cloud-harness.mjs');
  const accountId='MAO-QATRIAL000002',deviceId='fixture_ai_device_002',secret='s'.repeat(40),token='x'.repeat(48),characterId='fixture-ai-role';
  const identity={id:accountId,username:'mao_qa_trial_fixture',status:'active',role:'user'};
  let calls=0,active=true;
  const h=createHarness({env:fullEnv({
    MAO_IDENTITY_MODE:'delegated_preview',MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',
    MAO_BACKGROUND_IDENTITY_SECRET:'s'.repeat(40),
    MAO_IDENTITY_AUTHORITY:{async fetch(request){
      const path=new URL(request.url).pathname;
      if(path==='/api/accounts/me')return Response.json({ok:true,account:identity});
      if(path==='/api/accounts/login')return Response.json({ok:true,account:identity},{headers:{'set-cookie':'MAO_SESSION='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax'}});
      if(path==='/api/internal/identity/background-session')return Response.json({ok:true,active,account:identity});
      return Response.json({ok:false},{status:404});
    }},
    AI:{async run(){calls++;return {response:'Synthetic message.'};}}
  })});t.after(()=>h.db.close());
  const logged=await h.call('/api/accounts/login',{method:'POST',body:{identifier:identity.username,password:'fixture-password'}});
  assert.equal(logged.status,200,logged.text);
  const call=(path,method='GET',body,dev=deviceId)=>h.call(path,{accountId,cookie:h.cookieFrom(logged),method,body,headers:{'x-device-auth':dev+'.'+secret}});
  for(const dev of [deviceId,'fixture_ai_device_other']){const r=await call('/api/devices/register','POST',{deviceId:dev,secret},dev);assert.ok([200,201].includes(r.status),r.text);}
  assert.equal((await call('/api/autonomy/global','PUT',{enabled:true})).status,200);
  assert.equal((await call('/api/autonomy/characters/'+characterId,'PUT',{enabled:true})).status,200);
  const ctx=(await call('/api/characters/'+characterId+'/context-version','POST',{eventId:'fixture_event_abcdefghijkl'})).json.version;
  const sessionId=h.exec('SELECT id FROM mao_account_sessions WHERE account_id=?',accountId)[0].id;
  Object.assign(h.env,{MAO_QA_AI_TRIAL:'true',MAO_QA_AI_TRIAL_FREE_HARD_LIMIT_REVIEWED:'true',
    MAO_QA_AI_TRIAL_MODEL:TRIAL_MODEL,MAO_QA_AI_TRIAL_PERSONA_SHA256:TRIAL_PERSONA_SHA,MAO_QA_AI_TRIAL_ACCOUNT_ID:accountId,
    MAO_QA_AI_TRIAL_DEVICE_ID:deviceId,MAO_QA_AI_TRIAL_CHARACTER_ID:characterId,MAO_QA_AI_TRIAL_SESSION_ID:sessionId,
    MAO_QA_AI_TRIAL_RUN_ID:'synthetic_run_000002',MAO_QA_AI_TRIAL_GLOBAL_REVISION:String(h.clock.t),
    MAO_QA_AI_TRIAL_ROLE_REVISION:String(h.clock.t),MAO_QA_AI_TRIAL_CONTEXT_REVISION:'1',MAO_QA_AI_TRIAL_CONTEXT_VERSION:String(ctx),
    MAO_QA_AI_TRIAL_EXPIRES_AT:String(h.clock.t+120000)});
  const path='/api/characters/'+characterId+'/cloud-context';
  const correct={description:TRIAL_PERSONA,baseRevision:0,contextVersion:ctx,autoDaily:false};
  for(const body of [{...correct,description:'Not the synthetic persona'}, {...correct,autoDaily:true},{...correct,contextVersion:ctx+1}]){
    assert.equal((await call(path,'PUT',body)).status,503);
  }
  assert.equal((await call(path,'PUT',correct,'fixture_ai_device_other')).status,503);
  assert.equal((await call('/api/characters/wrong-role/cloud-context','PUT',correct)).status,503);
  active=false;assert.ok((await call(path,'PUT',correct)).status>=400);active=true;
  const saved=await call(path,'PUT',correct);assert.equal(saved.status,200,saved.text);assert.equal(saved.json.revision,1);
  assert.equal((await call('/api/autonomy/readiness')).json.cloudRoleGenerationConfigured,false);
  assert.equal((await call('/api/autonomy/characters/'+characterId+'/cloud-contact','POST',{contextVersion:ctx})).status,503);
  assert.equal(h.exec('SELECT count(*) n FROM cloud_role_daily_policy')[0].n,0);
  assert.equal(h.exec('SELECT count(*) n FROM activity_queue')[0].n,0);
  assert.equal(calls,0);
  assert.equal((await call(path,'PUT',{description:'',baseRevision:1,contextVersion:0})).status,200);
});
