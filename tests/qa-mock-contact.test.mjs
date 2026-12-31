import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { applyMigrations } from '../worker/lib/migrations.js';
import { createStore } from '../worker/lib/store.js';
import { verifyQaMockAuthorization } from '../worker/lib/qa-mock-scope.js';
import { dispatchPendingOutboundPushes } from '../worker/lib/app.js';

test('QA fixed diagnostic is scoped, revalidates authority and only inserts one synthetic message', async t => {
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const exec=(sql,...params)=>db.prepare(sql).all(...params);
  const now=1800000000000;
  applyMigrations(exec,now);
  const store=createStore(exec),userId='MAO-QAFIXTURE00001',deviceId='device_fixture_01',characterId='mock-role',sessionId='mock-session';
  exec("INSERT INTO mao_accounts(id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at) VALUES(?,?,?,?,?,'user','active',?,?)",userId,'fixture','fixture','salt','hash',now,now);
  exec('INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)',sessionId,userId,'a'.repeat(64),now,now+10000000,now);
  exec('INSERT INTO mao_account_sessions(id,account_id,token_hash,created_at,expires_at,last_used_at) VALUES(?,?,?,?,?,?)','other-session',userId,'b'.repeat(64),now,now+10000000,now);
  for(const [id,sid] of [[deviceId,sessionId],['other-device','other-session']])exec('INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at,session_id) VALUES(?,?,?,?,?,?)',id,'fixture',userId,now,now,sid);
  let active=true,calls=0;
  const env={MAO_IDENTITY_MODE:'delegated_preview',MAO_IDENTITY_AUTHORITY_MODE:'existing_worker', MAO_BACKGROUND_IDENTITY_SECRET:'s'.repeat(40),
    MAO_IDENTITY_AUTHORITY:{async fetch(){calls++;return Response.json({ok:true,active,account:{id:userId,username:'fixture',role:'user',status:'active'}});}},
    MAOMAO_QA_MOCK_CONTACT:'true', MAO_QA_MOCK_ACCOUNT_ID:userId,MAO_QA_MOCK_DEVICE_ID:deviceId,MAO_QA_MOCK_CHARACTER_ID:characterId,MAO_QA_MOCK_RUN_ID:'fixture-run-00001'};
  const task={id:'task01abcdefghijkl',userId,deviceId,characterId,sessionId,now,env,runId:env.MAO_QA_MOCK_RUN_ID,globalRevision:now,roleRevision:now};
  assert.equal(store.queueQaMockContact(task),'disabled');
  store.setUserAutonomy(userId,true,now,deviceId);
  assert.equal(store.queueQaMockContact(task),'disabled','explicit role opt-in is mandatory');
  store.setCharacterAutonomy(userId,characterId,true,now,deviceId);
  for(const bad of [{env:{}},{env:{...env,MAO_IDENTITY_MODE:'local'}},{env:{...env,MAO_QA_MOCK_RUN_ID:''}},{userId:'owner'},{deviceId:'other-device'},{characterId:'other'},{sessionId:'wrong'}]) {
    assert.equal(store.queueQaMockContact({...task,...bad}),'disabled');
  }
  assert.equal(await verifyQaMockAuthorization(store,env,task,()=>now),true);
  assert.equal(store.queueQaMockContact(task),'queued');
  assert.equal(store.queueQaMockContact({...task,id:'repeat'}),'limited');
  assert.deepEqual(store.listDueActivities(now,10),[]);
  assert.deepEqual(store.listDueActivitiesForUser({...task,limit:10}),[]);
  await store.runQaMockContacts(env,()=>now);
  await store.runQaMockContacts(env,()=>now+1);
  const rows=exec('SELECT * FROM outbound_messages');
  assert.equal(rows.length,1);
  assert.equal(rows[0].server_message_id,'qa_mock_task01abcdefghijkl');
  assert.equal(JSON.parse(rows[0].payload_json).text,'这是一条免费的云端联系测试消息。');
  assert.equal(JSON.parse(rows[0].payload_json).sessionId,undefined);
  const vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const browser=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const raw=async key=>Buffer.from(await crypto.subtle.exportKey('raw',key)).toString('base64url');
  Object.assign(env,{VAPID_PUBLIC_KEY:await raw(vapid.publicKey),VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',vapid.privateKey)).d,VAPID_SUBJECT:'mailto:fixture@example.test'});
  for(const id of [deviceId,'other-device'])exec('INSERT INTO push_subscriptions(id,device_id,endpoint,p256dh,auth_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?)',id,id,'https://push.example.com/'+id,await raw(browser.publicKey),Buffer.alloc(16,1).toString('base64url'),now,now);
  const target=[];
  const send=opts=>dispatchPendingOutboundPushes({store,env:opts,now:()=>now,fetchImpl:async(url)=>{target.push(String(url));return new Response(null,{status:201});}});
  assert.equal((await send({...env,MAO_QA_MOCK_RUN_ID:'different_run_0001'})).attempted,0);
  assert.equal((await send({...env,MAOMAO_QA_MOCK_CONTACT:'false'})).attempted,0);
  assert.deepEqual(target,[]);
  assert.equal((await send(env)).sent,1);
  assert.deepEqual(target,['https://push.example.com/'+deviceId]);
  assert.equal((await send(env)).attempted,0);

  assert.equal(store.queueQaMockContact({...task,id:'task02',now:now+300000}),'queued');
  await store.runQaMockContacts({...env, MAOMAO_QA_MOCK_CONTACT:'false'},()=>now+300000);
  assert.equal(store.getActivity('task02').status,'superseded');
  await store.runQaMockContacts(env,()=>now+300001);
  assert.equal(exec('SELECT count(*) n FROM outbound_messages')[0].n,1);
  assert.equal(store.queueQaMockContact({...task,id:'task03',now:now+600000}),'queued');
  active=false;
  await store.runQaMockContacts(env,()=>now+600000);
  assert.equal(store.getActivity('task03').status,'superseded');
  assert.equal(exec('SELECT count(*) n FROM outbound_messages')[0].n,1);
  assert.ok(calls>=3);
});

test('actual mock-contact router fails closed for missing scope, wrong role/device and inherited consent',async t=>{
  const {createHarness,fullEnv}=await import('./fixtures/admin-cloud-harness.mjs');
  const accountId='MAO-QAFIXTURE00002',deviceId='fixture_device_002',secret='s'.repeat(40),token='x'.repeat(48);
  const identity={id:accountId,username:'fixture_test',status:'active',role:'user'};
  let active=true, modelCalls=0;
  const h=createHarness({env:fullEnv({
    MAO_IDENTITY_MODE:'delegated_preview', MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',
    MAO_BACKGROUND_IDENTITY_SECRET:'s'.repeat(40),MAO_IDENTITY_AUTHORITY:{async fetch(request){
      const dest=new URL(request.url).pathname;
      if(dest==='/api/accounts/me')return Response.json({ok:true,account:identity});
      if(dest==='/api/accounts/login')return Response.json({ok:true,account:identity},{headers:{'set-cookie':'MAO_SESSION='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax'}});
      if(dest==='/api/internal/identity/background-session')return Response.json({ok:true,active,account:identity});
      return Response.json({ok:false},{status:404});
    }},
    MAOMAO_QA_MOCK_CONTACT:'true',MAO_QA_MOCK_ACCOUNT_ID:accountId,MAO_QA_MOCK_DEVICE_ID:deviceId,
    MAO_QA_MOCK_CHARACTER_ID:'fixture-role',MAO_QA_MOCK_RUN_ID:'qa_test_run_00002',
    AI:{async run(){modelCalls++;throw Error('not allowed');}}
  })});t.after(()=>h.db.close());
  const logged=await h.call('/api/accounts/login',{method:'POST',body:{identifier:'fixture_test',password:'synthetic-test-password'}});
  assert.equal(logged.status,200,logged.text);
  const call=(path,method='GET',body,dev=deviceId)=>h.call(path,{accountId,cookie:h.cookieFrom(logged),method,body,headers:{'x-device-auth':dev+'.'+secret}});
  for(const dev of [deviceId,'fixture_device_other']){
    const r=await call('/api/devices/register','POST',{deviceId:dev,secret},dev);
    assert.ok([200,201].includes(r.status),r.text);
  }
  assert.equal((await call('/api/autonomy/global','PUT',{enabled:true})).status,200);
  const mock='/api/autonomy/characters/fixture-role/mock-contact';
  assert.equal((await call(mock,'POST',{})).status,403);
  assert.equal((await call('/api/autonomy/characters/fixture-role','PUT',{enabled:true})).status,200);
  assert.equal((await call('/api/autonomy/characters/wrong/mock-contact','POST',{})).status,403);
  assert.equal((await call(mock,'POST',{},'fixture_device_other')).status,403);
  active=false;
  assert.equal((await call(mock,'POST',{})).status,403);
  active=true;
  const ok=await call(mock,'POST',{});
  assert.equal(ok.status,200,ok.text);
  assert.equal(ok.json.queued,true);
  assert.equal(h.exec("SELECT count(*) n FROM activity_queue WHERE kind='qa_mock_contact'")[0].n,1);
  assert.equal((await call(mock,'POST',{})).status,429);
  await h.store.runQaMockContacts(h.env,()=>h.clock.t);
  assert.equal(h.exec('SELECT count(*) n FROM outbound_messages')[0].n,1);
  assert.equal(modelCalls,0);
});
