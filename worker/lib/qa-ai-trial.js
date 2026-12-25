import { parseCloudRoleOutput } from './cloud-role-output.js';
import { backgroundIdentityConfigured, verifyBackgroundAccountDeviceSession } from './identity-bridge.js';
import { validateConfig } from './scheduler-policy.js';

export const TRIAL_MODEL = '@cf/ibm-granite/granite-4.0-h-micro';
export const TRIAL_PERSONA = 'Synthetic QA fictional role: a friendly fictional librarian who says one short neutral greeting.';
export const TRIAL_PERSONA_SHA = 'd706e263268c3dbd41f57e2b7f51189684270c3894fda071279a698b994d4b7a';
// Single, immutable global slot in the existing singleton Durable Object's
// permanent execution_log PK. Neither ID depends on the configured run ID.
// No cleanup/delete of execution_log or activity_queue exists in this runtime.
export const TRIAL_SLOT = 'qa-ai-trial-permanent-slot-v1';
export const TRIAL_KIND = 'qa_ai_trial';
export const TRIAL_PREFIX = 'qa_ai_trial_';
const TRIAL_ID = 'qa-ai-trial-single-activity-v1';
const SAFE_ID = /^[A-Za-z0-9_-]{1,96}$/;
const numeric = x => typeof x === 'string' && /^\d+$/.test(x) && Number.isSafeInteger(Number(x)) ? Number(x) : null;

export function trialScope(env = {}, now = Date.now()) {
  // The billing attestation is not self-verifying. Deployment/activation is
  // separately prohibited until the owner confirms the actual account has a
  // hard free-plan cap (or separately approves cost). Never set it speculatively.
  if(env.MAO_QA_AI_TRIAL !== 'true' || env.MAO_CLOUD_ROLE_EXECUTOR === 'true' ||
     env.MAO_IDENTITY_MODE !== 'delegated_preview' || !backgroundIdentityConfigured(env) ||
     env.MAO_QA_AI_TRIAL_FREE_HARD_LIMIT_REVIEWED !== 'true' ||
     env.MAO_QA_AI_TRIAL_MODEL !== TRIAL_MODEL || typeof env.AI?.run !== 'function' ||
     env.MAO_QA_AI_TRIAL_PERSONA_SHA256 !== TRIAL_PERSONA_SHA) return null;
  const scope = {
    userId:env.MAO_QA_AI_TRIAL_ACCOUNT_ID,deviceId:env.MAO_QA_AI_TRIAL_DEVICE_ID,
    characterId:env.MAO_QA_AI_TRIAL_CHARACTER_ID,sessionId:env.MAO_QA_AI_TRIAL_SESSION_ID,
    runId:env.MAO_QA_AI_TRIAL_RUN_ID,globalRevision:numeric(env.MAO_QA_AI_TRIAL_GLOBAL_REVISION),
    roleRevision:numeric(env.MAO_QA_AI_TRIAL_ROLE_REVISION),
    contextRevision:numeric(env.MAO_QA_AI_TRIAL_CONTEXT_REVISION),contextVersion:numeric(env.MAO_QA_AI_TRIAL_CONTEXT_VERSION),
    expiresAt:numeric(env.MAO_QA_AI_TRIAL_EXPIRES_AT)
  };
  if(!/^MAO-[A-Z0-9]{12,24}$/.test(scope.userId||'') ||
     ![scope.deviceId,scope.characterId,scope.sessionId].every(x=>typeof x==='string'&&SAFE_ID.test(x))||
     !/^[A-Za-z0-9_-]{16,64}$/.test(scope.runId||'') ||
     [scope.globalRevision,scope.roleRevision,scope.contextRevision,scope.contextVersion,scope.expiresAt].some(x=>x===null) ||
     scope.expiresAt<=now || scope.expiresAt-now>3600000) return null;
  return scope;
}
const sameScope = (a,b) => !!a && !!b && JSON.stringify(a)===JSON.stringify(b);

function trialPrincipalAuthorized(store,env,scope,now) {
  if(!sameScope(scope,trialScope(env,now)) || !store.isActiveAccountDeviceSession(scope.userId,scope.deviceId,scope.sessionId,now))return false;
  const account=store.exec("SELECT username,role FROM mao_accounts WHERE id=? AND status='active'",scope.userId)[0];
  if(account?.username!=='mao_qa_trial_fixture'||account.role!=='user')return false;
  const global=store.getUserAutonomy(scope.userId),role=store.getCharacterAutonomy(scope.userId,scope.characterId);
  const version=store.getCharacterContextVersion(scope.userId,scope.characterId);
  return global?.enabled===1&&global.updated_at===scope.globalRevision&&role?.enabled===1&&role.updated_at===scope.roleRevision&&
    version?.version===scope.contextVersion&&version.updated_by_device_id===scope.deviceId&&
    !store.exec('SELECT 1 FROM cloud_role_daily_policy WHERE account_id=? AND character_id=?',scope.userId,scope.characterId)[0];
}

// The existing authenticated context PUT can prepare only the exact synthetic,
// reviewed description. Nothing enables ordinary cloud-contact or auto-daily.
export function trialPreparationAllowed(store,env,{userId,deviceId,characterId,sessionId,body},now) {
  const scope=trialScope(env,now);
  return !!scope&&scope.userId===userId&&scope.deviceId===deviceId&&scope.characterId===characterId&&scope.sessionId===sessionId&&
    body?.description===TRIAL_PERSONA&&body.contextVersion===scope.contextVersion&&
    Number.isSafeInteger(body.baseRevision)&&body.baseRevision>=0&&body.baseRevision+1===scope.contextRevision&&
    (body.autoDaily===undefined||body.autoDaily===false)&&!readTrial(store)&&trialPrincipalAuthorized(store,env,scope,now);
}

export function trialAuthorizedLocally(store,env,scope,now) {
  if(!trialPrincipalAuthorized(store,env,scope,now))return false;
  const context=store.exec('SELECT * FROM cloud_role_context WHERE account_id=? AND character_id=?',scope.userId,scope.characterId)[0];
  return context?.revision===scope.contextRevision&&context.context_version===scope.contextVersion&&context.device_id===scope.deviceId&&
    context.session_id===scope.sessionId&&context.role_description===TRIAL_PERSONA&&TRIAL_PERSONA.length<=1000;
}
export async function trialAuthorized(store,env,scope,clock) {
  if(!trialAuthorizedLocally(store,env,scope,clock()))return false;
  return await verifyBackgroundAccountDeviceSession({store,env,accountId:scope.userId,deviceId:scope.deviceId,sessionId:scope.sessionId,now:clock}) &&
    trialAuthorizedLocally(store,env,scope,clock());
}
function readTrial(store) {
  return store.exec('SELECT detail_json FROM execution_log WHERE id=? AND kind=? AND status=?',TRIAL_SLOT,TRIAL_KIND,'reserved')[0];
}
export function trialDispatchIdentity(store,env,candidate,clock) {
  if(candidate.source_device_id!==candidate.device_id || !String(candidate.server_message_id).startsWith(TRIAL_PREFIX))return null;
  const task=store.getActivity(TRIAL_ID);
  if(task?.kind!==TRIAL_KIND||task.status!=='completed'||task.result_server_message_id!==candidate.server_message_id||
     task.device_id!==candidate.device_id||task.character_id!==candidate.character_id)return null;
  try {
    const scope=JSON.parse(task.payload_json).trialScope, reservation=JSON.parse(readTrial(store)?.detail_json||'null');
    return scope?.userId===candidate.target_account_id&&sameScope(scope,reservation)&&
      trialAuthorizedLocally(store,env,scope,clock())?scope:null;
  }catch{return null;}
}

export async function executeQaAiTrial({store,env,now=Date.now,config,policy}) {
  const result={ok:true,trial:true,claimed:0,generated:0};
  const scope=trialScope(env,now()), validated=validateConfig(config);
  if(!scope||!validated.ok||typeof policy!=='function'||readTrial(store))return result;
  const owner='cloud:'+crypto.randomUUID();
  const payload={trialScope:scope,contextVersion:scope.contextVersion,sourceDeviceId:scope.deviceId};
  // Use contact semantics solely for existing schedule/context evaluation.
  const gateTask={kind:'contact',user_id:scope.userId,device_id:scope.deviceId,character_id:scope.characterId,payload_json:JSON.stringify(payload)};
  const allowed=()=>policy(gateTask)?.autonomyAllowed===true;
  const live=()=>trialAuthorizedLocally(store,env,scope,now())&&allowed();
  let claim=null;
  try {
    if(!live()||!(await trialAuthorized(store,env,scope,now)))return result;
    // Synchronous transaction: scope, lease claim CAS and permanent reservation
    // must all hold before any cost-bearing call. A failed insertion rolls back.
    claim=store.transaction(()=>{
      const stamp=now();
      if(!live()||readTrial(store))return null;
      const task=store.enqueueActivity({id:TRIAL_ID,deviceId:scope.deviceId,userId:scope.userId,characterId:scope.characterId,
        kind:TRIAL_KIND,scheduledAt:stamp,maxAttempts:1,payload,dedupeKey:TRIAL_SLOT,now:stamp,requireActiveDevice:true});
      if(!task.inserted)return null;
      const row=store.claimActivity({id:TRIAL_ID,expectedAttemptCount:0,expectedStatus:'waiting',owner,leaseUntil:Math.min(stamp+validated.config.leaseMs,scope.expiresAt),now:stamp});
      if(!row||row.attempt_count!==1||row.locked_until<=now()||!live())throw Error('trial_claim_lost');
      const reservation=store.exec(`INSERT INTO execution_log(id,device_id,kind,status,reason_code,detail_json,created_at)
        VALUES(?,?,?,'reserved','single_use',?,?) ON CONFLICT(id) DO NOTHING RETURNING id`,
        TRIAL_SLOT,scope.deviceId,TRIAL_KIND,JSON.stringify(scope),stamp)[0];
      if(!reservation)throw Error('trial_slot_used');
      return row;
    });
    if(!claim)return result;
    result.claimed=1;
    // Deliberately no await between successful reservation and AI.run.
    const output=await env.AI.run(TRIAL_MODEL,{messages:[{role:'system',content:'Write one short neutral fictional greeting. No links, personal requests, or pressure to reply.'},{role:'user',content:TRIAL_PERSONA}],max_tokens:100});
    const message = parseCloudRoleOutput(output);
    if(message.length<2||Array.from(message).length>220||/[<>\u0000-\u001F]|https?:\/\//i.test(message))throw Error('trial_result_rejected');
    if(!(await trialAuthorized(store,env,scope,now)))throw Error('trial_consent_changed');
    const completed=store.transaction(()=>{
      const stamp=now();
      const current=store.getActivity(TRIAL_ID);
      if(!live()||current?.status!=='running'||current.locked_by!==owner||current.attempt_count!==1||current.locked_until<=stamp)return null;
      const serverMessageId=TRIAL_PREFIX+scope.runId;
      return store.completeActivityWithOutbound({id:TRIAL_ID,owner:scope.deviceId,leaseOwner:owner,attemptCount:1,now:stamp,
        serverMessageId,dedupeKey:serverMessageId,payload:{type:'text',text:message,cloudContextRevision:scope.contextRevision}});
    });
    if(completed)result.generated=1;
    else throw Error('trial_completion_lost');
  }catch{
    if(claim)store.failActivity({id:TRIAL_ID,owner,attemptCount:1,now:now(),nextAttemptAt:null});
  }
  return result;
}
