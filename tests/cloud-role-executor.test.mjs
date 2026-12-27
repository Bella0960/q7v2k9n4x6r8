import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { executeCloudTick, cloudRoleExecutorConfigured } from '../worker/lib/cloud-role-executor.js';
import { applyMigrations } from '../worker/lib/migrations.js';
import { createStore } from '../worker/lib/store.js';

test('server claims a consented role task once and refuses generation after session revocation', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const exec = (sql, ...args) => db.prepare(sql).all(...args);
  const timestamp = Date.now();
  applyMigrations(exec, timestamp);
  const account = 'MAO-CLOUDROLE0001';
  exec(`INSERT INTO mao_accounts
    (id,username,username_key,password_salt,password_hash,role,status,created_at,updated_at,authorized_at)
    VALUES(?,'cloud-user','cloud-user','salt','hash','user','active',?,?,?)`, account, timestamp, timestamp, timestamp);
  exec(`INSERT INTO mao_account_sessions (id,account_id,token_hash,created_at,expires_at,last_used_at)
    VALUES('session',?,'token',?,?,?)`, account, timestamp, timestamp + 300000, timestamp);
  exec("INSERT INTO devices(id,secret_hash,user_id,created_at,last_seen_at) VALUES('device','hash',?,?,?)",
    account, timestamp, timestamp);
  const fixtureStore=createStore(exec);
  await fixtureStore.setUserAutonomy(account,true,timestamp,'device');await fixtureStore.setCharacterAutonomy(account,'role',true,timestamp,'device');
  exec("INSERT INTO cloud_role_context VALUES (?,'role',1,2,'device','session','Fictional guide')", account);
  const enqueue = id => exec(`INSERT INTO activity_queue
    (id,device_id,character_id,scheduled_at,payload_json,created_at,updated_at)
    VALUES(?,'device','role',?,'{"contextVersion":2,"cloudContextRevision":1}',?,?)`, id, timestamp, timestamp, timestamp);

  let calls = 0;
  let time = timestamp;
  const dispatch = () => executeCloudTick({
    store: createStore(exec), now: () => time,
    config: { leaseMs: 60000, tickLimit: 4, retryBackoffMs: [1000] },
    policy: () => ({ autonomyAllowed: true, characterState: 'active' }),
    env: {
      MAO_CLOUD_ROLE_EXECUTOR: 'true', MAO_CLOUD_ROLE_MODEL: '@cf/ibm-granite/granite-4.0-h-micro', MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED:'true',
      AI: { async run(_model, payload) {
        calls++;
        assert.equal(payload.messages[1].content, 'Fictional guide');
        return { object:'chat.completion', choices:[{index:0,message:{role:'assistant',content:'Good morning!',refusal:null,tool_calls:null},finish_reason:'stop'}] };
      } }
    }
  });
  enqueue('first');
  await Promise.all([dispatch(), dispatch()]);
  assert.equal(calls, 1);
  assert.equal(exec('SELECT count(*) AS n FROM outbound_messages')[0].n, 1);
  await dispatch();
  assert.equal(calls, 1);
  time += 16 * 60_000;
  exec("UPDATE mao_account_sessions SET expires_at=?,revoked_at=? WHERE id='session'", time + 1000, time);
  enqueue('second');
  await dispatch();
  assert.equal(calls, 1);
});

import { createHarness, fullEnv } from './fixtures/admin-cloud-harness.mjs';
const providerEnv=extra=>fullEnv({MAO_CLOUD_ROLE_EXECUTOR:'true',MAO_CLOUD_ROLE_MODEL:'@cf/ibm-granite/granite-4.0-h-micro',MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED:'true',AI:{async run(){return {response:'synthetic'};}},...extra});
async function apiFixture(t,env){
  const h=createHarness({env});t.after(()=>h.db.close());
  const user=await h.createActiveUser('cloud_role_user');
  const id='device_abcdefghijkl',secret='s'.repeat(40);
  const call=(path,method='GET',body)=>h.call(path,{...user,headers:{'x-device-auth':id+'.'+secret},method,body});
  const enrollment=await call('/api/devices/register','POST',{deviceId:id,secret});assert.ok([200,201].includes(enrollment.status),enrollment.text);
  await call('/api/autonomy/global','PUT',{enabled:true});
  await call('/api/autonomy/characters/role','PUT',{enabled:true});
  const version=(await call('/api/characters/role/context-version','POST',{eventId:'event_abcdefghijklmnop'})).json.version;
  return {h,user,id,secret,call,version};
}
test('real router enforces configured provider, revision-bound explicit cloud jobs, revocation and foreground isolation',async t=>{
  const f=await apiFixture(t,providerEnv());const {h,call,version,user}=f;
  const ready=await call('/api/autonomy/readiness');assert.equal(ready.json.cloudRoleGenerationConfigured,true);assert.equal(ready.json.autonomousMessageGenerationReady,false);
  const schedule=await call('/api/characters/role/schedule','PUT',{timeZone:'UTC',schedule:{active:[{start:'00:00',end:'24:00'}]}});assert.equal(schedule.status,200,schedule.text);
  const missing=await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:version});assert.equal(missing.status,409);
  const summary=await call('/api/characters/role/cloud-context','PUT',{description:'Fictional guide',baseRevision:0,contextVersion:version});assert.equal(summary.status,200,summary.text);
  const queue=await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:version});assert.equal(queue.status,200,queue.text);
  const duplicate=await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:version});assert.equal(duplicate.json.activityId,queue.json.activityId);assert.equal(duplicate.json.duplicate,true);
  const record=h.store.getActivityByDedupeKey('cloud-autonomy-v1:'+encodeURIComponent(user.accountId)+':role:contact:'+version+':1');assert.equal(JSON.parse(record.payload_json).cloudContextRevision,1);
  assert.equal(h.store.listDueActivitiesForUser({userId:user.accountId,characterId:'role',now:h.clock.t}).length,0);
  const revoked=await call('/api/characters/role/cloud-context','PUT',{description:'',baseRevision:1,contextVersion:0});assert.equal(revoked.status,200,revoked.text);
  assert.equal(h.exec('SELECT status FROM activity_queue WHERE id=?',queue.json.activityId)[0].status,'superseded');
  const noQueue=await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:version});assert.equal(noQueue.status,409);
  assert.equal(h.exec('SELECT count(*) n FROM outbound_messages')[0].n,0);
});
test('missing model permits explicit save only but does not queue or enable daily generation',async t=>{
  const {h,call,version}=await apiFixture(t,fullEnv());
  assert.equal((await call('/api/autonomy/readiness')).json.cloudRoleGenerationConfigured,false);
  const r=await call('/api/characters/role/cloud-context','PUT',{description:'reviewed saved only',baseRevision:0,contextVersion:version,autoDaily:false});assert.equal(r.status,200,r.text);
  assert.equal(h.exec('SELECT count(*) n FROM cloud_role_context')[0].n,1);
  const blocked=await call('/api/characters/role/cloud-context','PUT',{description:'not activated',baseRevision:1,contextVersion:version,autoDaily:true});assert.equal(blocked.status,503,blocked.text);
  assert.equal(h.exec('SELECT count(*) n FROM cloud_role_daily_policy')[0].n,0);
  assert.equal((await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:version})).status,503);
  assert.equal(h.exec('SELECT count(*) n FROM activity_queue')[0].n,0);
});

test('cloud tick skips blocked local-only backlog and serializes different roles of the same account',async t=>{
  const {h,call,version,user,id}=await apiFixture(t,providerEnv());
  await call('/api/characters/role/cloud-context','PUT',{description:'Fictional guide',baseRevision:0,contextVersion:version});
  const first=(await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:version})).json.activityId;
  assert.ok(first);
  await call('/api/autonomy/characters/role2','PUT',{enabled:true});
  const version2=(await call('/api/characters/role2/context-version','POST',{eventId:'event_role2_abcdefghijklmnop'})).json.version;
  await call('/api/characters/role2/cloud-context','PUT',{description:'Fictional second',baseRevision:0,contextVersion:version2});
  const second=(await call('/api/autonomy/characters/role2/cloud-contact','POST',{contextVersion:version2})).json.activityId;assert.ok(second);
  h.store.enqueueActivity({id:'local-only-backlog',deviceId:id,characterId:'role',kind:'contact',scheduledAt:h.clock.t-10000,now:h.clock.t-10000,maxAttempts:3,payload:{contextVersion:version}});
  let calls=0,release;const pause=new Promise(r=>release=r);let started;const began=new Promise(r=>started=r);
  const env={...h.env,AI:{async run(){calls++;started();await pause;return {response:'A greeting'};}}};
  const tick=()=>executeCloudTick({store:h.store,env,now:()=>h.clock.t,config:{leaseMs:60000,tickLimit:1,retryBackoffMs:[1000]},policy:()=>({autonomyAllowed:true,characterState:'active'})});
  const firstRun=tick();await began;await tick();assert.equal(calls,1);release();await firstRun;assert.equal(h.exec('SELECT count(*) n FROM outbound_messages')[0].n,1);
  assert.equal(h.store.getActivity('local-only-backlog').status,'waiting');
  assert.equal(h.store.listDueActivities(h.clock.t,10,true).length,1);
  await call('/api/autonomy/global','PUT',{enabled:false});assert.equal(h.store.listDueActivities(h.clock.t,10,true).length,0);
  assert.equal(h.exec('SELECT count(*) n FROM activity_queue WHERE status=\'superseded\'')[0].n,1);
});

test('daily proactive contact is explicit, once in a rolling day, and stops on consent revoke without client activity',async t=>{
  const DAY=86400000,{h,call,version}=await apiFixture(t,providerEnv());
  await call('/api/characters/role/schedule','PUT',{timeZone:'UTC',schedule:{active:[{start:'00:00',end:'24:00'}]}});
  const summary=await call('/api/characters/role/cloud-context','PUT',{description:'Fictional daily guide',baseRevision:0,contextVersion:version,autoDaily:true});assert.equal(summary.status,200,summary.text);assert.equal(summary.json.autoDaily,true);
  const state=await call('/api/characters/role/cloud-context');assert.equal(state.json.autoDaily,true);assert.equal(state.json.nextDailyAt,h.clock.t+DAY);
  assert.equal((await call('/api/characters/role/cloud-context?statusOnly=1')).json.description,undefined);
  let calls=0;const env={...h.env,AI:{async run(_model,payload){calls++;assert.equal(payload.messages[1].content,'Fictional daily guide');return {response:'Good day!'};}}};
  const tick=()=>executeCloudTick({store:h.store,env,now:()=>h.clock.t,config:{leaseMs:60000,tickLimit:10,retryBackoffMs:[1000]},policy:()=>({autonomyAllowed:true,characterState:'active'})});
  await tick();h.clock.t+=DAY-1;await tick();assert.equal(calls,0);
  h.clock.t++;await Promise.all([tick(),tick()]);assert.equal(calls,1);assert.equal(h.exec('SELECT count(*) n FROM outbound_messages')[0].n,1);
  await tick();h.clock.t+=DAY-1;await tick();assert.equal(calls,1);
  await call('/api/autonomy/global','PUT',{enabled:false});h.clock.t++;await tick();assert.equal(calls,1);
  await call('/api/autonomy/global','PUT',{enabled:true});await tick();assert.equal(calls,2);
  const revoked=await call('/api/characters/role/cloud-context','PUT',{description:'',baseRevision:1,contextVersion:0});assert.equal(revoked.status,200,revoked.text);assert.equal(h.exec('SELECT count(*) n FROM cloud_role_daily_policy')[0].n,0);
  h.clock.t+=DAY;await tick();assert.equal(calls,2);
});

test('daily contact account cap permits at most three scheduled tasks, with no model retry on failure',async t=>{
  const DAY=86400000,{h,call}=await apiFixture(t,providerEnv());
  for(let i=1;i<=4;i++){
    const id='daily-'+i;
    await call('/api/autonomy/characters/'+id,'PUT',{enabled:true});
    await call('/api/characters/'+id+'/schedule','PUT',{timeZone:'UTC',schedule:{active:[{start:'00:00',end:'24:00'}]}});
    const v=(await call('/api/characters/'+id+'/context-version','POST',{eventId:'daily_event_abcdefghijklmnop'+i})).json.version;
    const x=await call('/api/characters/'+id+'/cloud-context','PUT',{description:'Daily fictional guide '+i,baseRevision:0,contextVersion:v,autoDaily:true});assert.equal(x.status,200,x.text);
  }
  let calls=0;const env={...h.env,AI:{async run(){calls++;if(calls===1)throw Error('synthetic provider failure');return {response:'Good day!'};}}};
  const tick=()=>executeCloudTick({store:h.store,env,now:()=>h.clock.t,config:{leaseMs:60000,tickLimit:10,retryBackoffMs:[1000]},policy:()=>({autonomyAllowed:true,characterState:'active'})});
  h.clock.t+=DAY;await tick();assert.equal(calls,1);assert.equal(h.exec('SELECT count(*) n FROM activity_queue')[0].n,3);
  await tick();assert.equal(calls,2);h.clock.t+=16*60000;await tick();assert.equal(calls,3);
  h.clock.t+=2*60*60000;await tick();assert.equal(calls,3);assert.equal(h.exec('SELECT count(*) n FROM activity_queue')[0].n,3);
  const failed=h.exec("SELECT attempt_count,max_attempts,status FROM activity_queue WHERE status='failed'");assert.equal(failed.length,1);assert.equal(failed[0].attempt_count,1);assert.equal(failed[0].max_attempts,1);
});

test('expired lease or account session during model call cannot persist a greeting', async t => {
  for (const expiry of ['lease', 'session']) await t.test(expiry,async st=>{
    const {h,call,version}=await apiFixture(st,providerEnv());
    await call('/api/characters/role/schedule','PUT',{timeZone:'UTC',schedule:{active:[{start:'00:00',end:'24:00'}]}});
    assert.equal((await call('/api/characters/role/cloud-context','PUT',{description:'Synthetic test role',baseRevision:0,contextVersion:version})).status,200);
    const queued=await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:version});
    assert.equal(queued.status,200,queued.text);
    const initial=h.clock.t;
    let calls=0;
    if(expiry==='session')h.exec("UPDATE mao_account_sessions SET expires_at=? WHERE account_id=(SELECT account_id FROM cloud_role_context LIMIT 1)",initial+1000);
    const env={...h.env,AI:{async run(){calls++;h.clock.t=initial+(expiry==='lease'?60001:1001);return {response:'Synthetic greeting'};}}};
    const result=await executeCloudTick({store:h.store,env,now:()=>h.clock.t,
      config:{leaseMs:60000,tickLimit:1,retryBackoffMs:[1000]},
      policy:()=>({autonomyAllowed:true,characterState:'active'})});
    assert.equal(calls,1);
    assert.equal(result.generated,0);
    assert.equal(h.exec('SELECT count(*) n FROM outbound_messages')[0].n,0);
  });
});

test('actual worker tick passes one advancing clock into executor and schedule gate',async()=>{
  const {readFile}=await import('node:fs/promises');
  const source=await readFile(new URL('../worker.js',import.meta.url),'utf8');
  const route=source.slice(source.indexOf("if (url.pathname === '/internal/tick'"),source.indexOf("return Response.json({ ok: true, result });",source.indexOf("if (url.pathname === '/internal/tick'")));
  assert.match(route,/const clock = \(\) => Date\.now\(\)/);
  assert.equal((route.match(/now: clock/g)||[]).length,2);
  assert.doesNotMatch(route,/now: \(\) => timestamp/);
});

test('normal cloud generation requires actual free-plan attestation and the exact allowed model',()=>{
 const env=providerEnv();assert.equal(cloudRoleExecutorConfigured(env),true);
 for(const patch of [{MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED:''},{MAO_CLOUD_ROLE_MODEL:'@cf/other'},{MAO_CLOUD_ROLE_EXECUTOR:'false'},{MAO_QA_AI_TRIAL:'true'}])assert.equal(cloudRoleExecutorConfigured({...env,...patch}),false);
});
test('manual generation failure permanently reserves per-role budget across new consent versions and device restart',async t=>{
 const {h,call,version}=await apiFixture(t,providerEnv());
 const first=await call('/api/characters/role/cloud-context','PUT',{description:'Reviewed first',baseRevision:0,contextVersion:version});assert.equal(first.status,200,first.text);
 const q=await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:version});assert.equal(q.status,200,q.text);
 let calls=0;const env={...h.env,AI:{async run(){calls++;throw Error('fixture model failed');}}};
 const tick=()=>executeCloudTick({store:h.store,env,now:()=>h.clock.t,config:{leaseMs:60000,tickLimit:10,retryBackoffMs:[1000]},policy:()=>({autonomyAllowed:true,characterState:'active'})});
 await tick();assert.equal(calls,1);assert.equal(h.exec("SELECT count(*) n FROM execution_log WHERE kind='cloud_role_model'")[0].n,1);
 assert.equal(h.store.getActivity(q.json.activityId).status,'failed');
 h.clock.t+=16*60000;
 const v=(await call('/api/characters/role/context-version','POST',{eventId:'new_event_abcdefghijklmnop'})).json.version;
 const changed=await call('/api/characters/role/cloud-context','PUT',{description:'Reviewed changed',baseRevision:1,contextVersion:v});assert.equal(changed.status,200,changed.text);
 const second=await call('/api/autonomy/characters/role/cloud-contact','POST',{contextVersion:v});assert.equal(second.status,200,second.text);
 await Promise.all([tick(),tick()]);assert.equal(calls,1);assert.equal(h.exec('SELECT count(*) n FROM outbound_messages')[0].n,0);
});

import {createSchedulerGate} from '../worker/lib/scheduler-gate.js';
test('closed app: real schedule gate, per-role consent, one model turn and durable private/social output',async t=>{
  const {h,call,version}=await apiFixture(t,providerEnv());
  const ctx='/api/characters/role/cloud-context',endpoint='/api/characters/role/public-moment';
  const opt={description:'安静的画家',baseRevision:0,contextVersion:version,autoDaily:true,posts:true,comments:true};
  const target='a'.repeat(64),excerpt='一起去画展';
  assert.equal((await call(endpoint,'PUT',{revision:1,target,excerpt})).status,403);
  assert.equal((await call(ctx,'PUT',{...opt,autoDaily:false})).status,400);
  const schedule=await call('/api/characters/role/schedule','PUT',{timeZone:'UTC',schedule:{active:[{start:'00:00',end:'24:00'}]}});
  assert.equal(schedule.status,200,schedule.text);
  const saved=await call(ctx,'PUT',opt);
  assert.equal(saved.status,200,saved.text);
  const sync=await call(endpoint,'PUT',{revision:1,target,excerpt});
  assert.equal(sync.status,200,sync.text);
  assert.equal((await call('/api/characters/other/public-moment','PUT',{revision:1,target,excerpt})).status,403);
  let calls=0,input;
  const env={...h.env,AI:{async run(model,payload){
    calls++;input=payload.messages[1].content;
    return {response:JSON.stringify({message:'画展见。',post:'刚收好画笔。',comment:'几点去呀？'})};
  }}};
  const now=()=>h.clock.t;
  const policy=createSchedulerGate({store:h.store,now,config:{heartbeatTtlMs:90000,leaseDurationMs:120000,graceMs:0}});
  const tick=()=>executeCloudTick({store:h.store,env,now,config:{leaseMs:60000,tickLimit:10,retryBackoffMs:[1000]},policy});
  h.clock.t+=86400000;
  const result=await tick();
  assert.equal(result.generated,1,JSON.stringify(result));
  await tick();assert.equal(calls,1);
  assert.equal(JSON.parse(input).persona,opt.description);
  assert.equal(JSON.parse(input).publicMoment,excerpt);
  const messages=h.exec('SELECT payload_json FROM outbound_messages');
  assert.equal(messages.length,1);
  assert.deepEqual(JSON.parse(messages[0].payload_json),{type:'role_activity',text:'画展见。',post:'刚收好画笔。',comment:'几点去呀？',target,cloudContextRevision:1});
  const inbox=await call('/api/characters/role/outbound');
  assert.equal(inbox.status,200,inbox.text);
  assert.deepEqual(inbox.json.messages.map(m=>m.payload),[JSON.parse(messages[0].payload_json)]);
  assert.equal(h.exec('SELECT excerpt FROM role_social_consent')[0].excerpt,null);
  await call(ctx,'PUT',{description:'',baseRevision:1,contextVersion:0});
  assert.equal(h.exec('SELECT * FROM role_social_consent').length,0);
  h.clock.t+=86400000;await tick();assert.equal(calls,1);
});

test('only the exact QA pilot to bounded executor transition is accepted at preflight, never at postflight',async()=>{
  const {readFileSync}=await import('node:fs');
  const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
  const script=read('scripts/qa-direct-release.mjs');
  const check=new Function('assert','QA_SETUP_OPEN','QA_SETUP_CLOSED',script.slice(script.indexOf('function verifyQaRuntimeVars('),script.indexOf('function preflightCheckout('))+';return verifyQaRuntimeVars')(assert,'open','disabled');
  const vars=JSON.parse(read('wrangler.qa.jsonc')).vars;
  const bindings=values=>Object.entries(values).map(([name,text])=>({type:'plain_text',name,text}));
  const prior={...vars,MAO_CLOUD_ROLE_QA_PILOT:'true',MAO_CLOUD_ROLE_EXECUTOR:'false'};
  const pre={allowClosingSetup:true};
  check(bindings(prior),vars,pre);
  check(bindings(vars),vars);
  assert.throws(()=>check(bindings(prior),vars));
  for(const patch of [{MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED:'false'},{MAO_CLOUD_ROLE_EXECUTOR:'true'},
    {MAO_CLOUD_ROLE_MODEL:'other'},{MAO_IDENTITY_MODE:'other'},{MAO_CLOUD_ROLE_QA_PILOT:'false'},
    {MAO_QA_AUTHORITY_WORKER:'other'}])assert.throws(()=>check(bindings({...prior,...patch}),vars,pre));
});

test('role may stay silent and cannot output a comment without an approved public target',async()=>{
  const {socialOutput}=await import('../worker/lib/role-social.js');
  const plan={fields:['message','post'],target:null};
  assert.deepEqual(socialOutput(plan,{response:'{}'}),{silent:true});
  for(const value of [{comment:'想看看'},{post:'https://invalid.test'},{post:'hi\nthere'},{message:'ok',transfer:1}]){
    assert.equal(socialOutput(plan,{response:JSON.stringify(value)}),null);
  }
  assert.deepEqual(socialOutput(plan,{response:'{"post":"下雪了。"}'}),{type:'role_activity',text:'',post:'下雪了。'});
});

for(const cancel of ['permission','post'])test('in-flight autonomous result is discarded after change of '+cancel,async t=>{
  const {h,call,version}=await apiFixture(t,providerEnv());
  const ctx='/api/characters/role/cloud-context',path='/api/characters/role/public-moment';
  await call('/api/characters/role/schedule','PUT',{timeZone:'UTC',schedule:{active:[{start:'00:00',end:'24:00'}]}});
  assert.equal((await call(ctx,'PUT',{description:'画家',baseRevision:0,contextVersion:version,autoDaily:true,comments:true})).status,200);
  assert.equal((await call(path,'PUT',{revision:1,target:'c'.repeat(64),excerpt:'开幕啦'})).status,200);
  let changed;
  const env={...h.env,AI:{async run(){
    changed=cancel==='permission'?await call('/api/autonomy/characters/role','PUT',{enabled:false}):
      await call(path,'PUT',{revision:1,target:null});
    return {response:'{"comment":"好漂亮！"}'};
  }}};
  h.clock.t+=1800000;
  const now=()=>h.clock.t;
  await executeCloudTick({store:h.store,env,now,config:{leaseMs:60000,tickLimit:10,retryBackoffMs:[1000]},
    policy:createSchedulerGate({store:h.store,now,config:{heartbeatTtlMs:90000,leaseDurationMs:120000,graceMs:0}})});
  assert.equal(changed?.status,200);
  assert.equal(h.exec('SELECT count(*) AS n FROM outbound_messages')[0].n,0);
  assert.equal(h.exec('SELECT excerpt FROM role_social_consent')[0].excerpt,null);
});
