import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {Miniflare} from 'miniflare';
import {TRIAL_MODEL,TRIAL_PERSONA_SHA} from '../worker/lib/qa-ai-trial.js';
const {MockAgent}=createRequire(import.meta.resolve('miniflare'))('undici');
const root=fileURLToPath(new URL('..',import.meta.url));
const browser=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
const vapid=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
const raw=async key=>Buffer.from(await crypto.subtle.exportKey('raw',key)).toString('base64url');
const bridge='synthetic-only-background-fixture-secret-123456';
const common={modules:true,modulesRoot:root,modulesRules:[{type:'ESModule',include:['**/*.js','**/*.mjs']}],scriptPath:fileURLToPath(new URL('qa-ai-trial-workerd-fixture.mjs',import.meta.url)),
 compatibilityDate:'2026-01-01',compatibilityFlags:['nodejs_compat'],durableObjects:{CLOUD_DB:{className:'TrialCloud',useSQLite:true}}};
for(const scenario of ['success','legacy','pilot','revoked','lease','failure','refusal']){
 const stamp=Date.now();
 const mock=new MockAgent();mock.disableNetConnect();
 if(['success','legacy','pilot'].includes(scenario))mock.get('https://push.example.com').intercept({path:'/fixture_trial_device_003',method:'POST'}).reply(201,'').times(1);
 const bindings={TRIAL_FIXTURE_REVISION:String(stamp),TRIAL_FIXTURE_CASE:scenario,MAO_IDENTITY_MODE:'delegated_preview',
   MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',MAO_BACKGROUND_IDENTITY_SECRET:bridge,
   MAO_QA_AI_TRIAL:'true',MAO_QA_AI_TRIAL_FREE_HARD_LIMIT_REVIEWED:'true',MAO_QA_AI_TRIAL_MODEL:TRIAL_MODEL,
   MAO_QA_AI_TRIAL_PERSONA_SHA256:TRIAL_PERSONA_SHA,MAO_QA_AI_TRIAL_ACCOUNT_ID:'MAO-QATRIAL000003',
   MAO_QA_AI_TRIAL_DEVICE_ID:'fixture_trial_device_003',MAO_QA_AI_TRIAL_CHARACTER_ID:'fixture_trial_role_003',
   MAO_QA_AI_TRIAL_SESSION_ID:'fixture_trial_session_003',MAO_QA_AI_TRIAL_RUN_ID:'synthetic_trial_0003',
   MAO_QA_AI_TRIAL_GLOBAL_REVISION:String(stamp),MAO_QA_AI_TRIAL_ROLE_REVISION:String(stamp),
   MAO_QA_AI_TRIAL_CONTEXT_REVISION:'1',MAO_QA_AI_TRIAL_CONTEXT_VERSION:'2',MAO_QA_AI_TRIAL_EXPIRES_AT:String(stamp+120000),
   AUTONOMY_LEASE_MS:scenario==='lease'?'250':'60000',AUTONOMY_TICK_LIMIT:'4',AUTONOMY_RETRY_BACKOFF_MS:'1000',
   AUTONOMY_HEARTBEAT_TTL_MS:'60000',AUTONOMY_DEVICE_LEASE_MS:'120000',AUTONOMY_DEVICE_GRACE_MS:'0',
   VAPID_PUBLIC_KEY:await raw(vapid.publicKey),VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',vapid.privateKey)).d,
   VAPID_SUBJECT:'mailto:fixture@example.test',TRIAL_FIXTURE_P256DH:await raw(browser.publicKey),TRIAL_FIXTURE_AUTH:Buffer.alloc(16,2).toString('base64url')};
 if(scenario==='pilot') Object.assign(bindings,{MAO_QA_AI_TRIAL:'false', MAO_CLOUD_ROLE_QA_PILOT:'true', MAO_CLOUD_ROLE_EXECUTOR:'false',MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED:'true',MAO_CLOUD_ROLE_MODEL:TRIAL_MODEL,MAO_QA_AUTHORITY_WORKER:'maomao-identity-core',MAO_IDENTITY_CANONICAL_ADMIN_REQUIRED:'true',MAO_EXPECTED_FOUNDER_ID:'MAO-QATRIAL000003'});
 const mf=new Miniflare({workers:[{...common,name:'trial-app',fetchMock:mock,serviceBindings:{MAO_IDENTITY_AUTHORITY:'trial-identity'},bindings},
 {...common,name:'trial-identity',bindings:{MAO_BACKGROUND_IDENTITY_ISSUER:'true',MAO_BACKGROUND_IDENTITY_SECRET:bridge,TRIAL_FIXTURE_REVISION:String(stamp),TRIAL_FIXTURE_CASE:scenario}}]});
 try{
   const base=await mf.ready;
   const call=async(path)=>{const r=await fetch(new URL(path,base));assert.ok(r.ok,await r.clone().text());return r;};
   await call('/fixture-seed');
   await Promise.all([call('/fixture-tick'),call('/fixture-tick')]);
   await call('/fixture-tick');
   const s=await (await call('/fixture-state')).json();
   assert.equal(s.calls,1,JSON.stringify(s));assert.equal(s.slots,1);
   assert.equal(s.outbox.length,['success','legacy','pilot'].includes(scenario)?1:0);
   if(['success','legacy','pilot'].includes(scenario)){
     assert.equal(s.outbox[0].server_message_id,scenario==='pilot'?'autonomy_fixture-pilot-one_1':'qa_ai_trial_synthetic_trial_0003');
     assert.ok(s.outbox[0].push_accepted_at);
     assert.deepEqual(s.deliver,[{subscription_id:'fixture_trial_device_003',status:'sent'}]);
   }else assert.deepEqual(s.deliver,[]);
   console.log('real Workerd trial',scenario,'PASS',JSON.stringify({calls:s.calls,slots:s.slots,outbox:s.outbox.length,deliveries:s.deliver.length}));
 }finally{await mf.dispose();await mock.close();}
}
