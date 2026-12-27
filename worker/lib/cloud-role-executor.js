import {socialOutput,socialPlan} from './role-social.js';
import { parseCloudRoleOutput } from './cloud-role-output.js';
import { executeQaAiTrial, TRIAL_MODEL, TRIAL_PERSONA, TRIAL_SLOT, TRIAL_KIND } from './qa-ai-trial.js';
import { runTick } from './scheduler.js';
import { backgroundIdentityConfigured, verifyBackgroundAccountDeviceSession } from './identity-bridge.js';

// Founder-only QA pilot uses the same normal message path, but it cannot
// activate ordinary generation or daily policy. The verified founder ID is
// the existing private QA authority binding; no ID is stored in source code.
export function cloudRolePilotConfigured(env = {}) {
  return env.MAO_CLOUD_ROLE_QA_PILOT === 'true' &&
    env.MAO_CLOUD_ROLE_EXECUTOR !== 'true' && env.MAO_QA_AI_TRIAL !== 'true' &&
    env.MAO_IDENTITY_MODE === 'delegated_preview' && env.MAO_IDENTITY_AUTHORITY_MODE === 'existing_worker' &&
    env.MAO_QA_AUTHORITY_WORKER === 'maomao-identity-core' &&
    env.MAO_QA_ISOLATED_IDENTITY_CORE !== 'true' && env.MAO_IDENTITY_CANONICAL_ADMIN_REQUIRED === 'true' &&
    /^MAO-[A-Z0-9]{12,24}$/.test(String(env.MAO_EXPECTED_FOUNDER_ID || '')) &&
    env.MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED === 'true' && backgroundIdentityConfigured(env) &&
    typeof env.AI?.run === 'function' && env.MAO_CLOUD_ROLE_MODEL === TRIAL_MODEL;
}
export function cloudRolePilotAccount(store, env, accountId) {
  return cloudRolePilotConfigured(env) && accountId === env.MAO_EXPECTED_FOUNDER_ID &&
    Boolean(store.exec("SELECT 1 FROM mao_accounts WHERE id=? AND status='active' AND role='super_admin'",accountId)[0]);
}
export function cloudRolePilotUsed(store) {
  return Boolean(store.exec('SELECT 1 FROM execution_log WHERE id=?',TRIAL_SLOT)[0]);
}
export function cloudRoleExecutorConfigured(env = {}) {
  if (env.MAO_CLOUD_ROLE_QA_PILOT === 'true') return cloudRolePilotConfigured(env);
  return env.MAO_QA_AI_TRIAL !== 'true' && env.MAO_CLOUD_ROLE_EXECUTOR === 'true' && env.MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED === 'true' &&
    backgroundIdentityConfigured(env) &&
    typeof env.AI?.run === 'function' && typeof env.MAO_CLOUD_ROLE_MODEL === 'string' &&
    env.MAO_CLOUD_ROLE_MODEL === TRIAL_MODEL;
}
export function cloudRoleGenerationForAccount(store,env,accountId) {
  return cloudRoleExecutorConfigured(env) && (env.MAO_CLOUD_ROLE_QA_PILOT !== 'true' ||
    (cloudRolePilotAccount(store,env,accountId) && !cloudRolePilotUsed(store)));
}

const DAY=86400000;
// Queue only expressly opted-in, due roles. Cron is already configured; no
// phone keep-alive, raw chat upload or client polling is needed for this.
function queueDailyContacts(store, timestamp, limit) {
  const due=store.exec(`SELECT p.*, c.context_version,c.device_id,c.session_id, v.version AS current_version
    FROM cloud_role_daily_policy p JOIN cloud_role_context c ON c.account_id=p.account_id AND c.character_id=p.character_id AND c.revision=p.consent_revision
    JOIN user_autonomy u ON u.user_id=p.account_id AND u.enabled=1
    LEFT JOIN character_autonomy a ON a.user_id=p.account_id AND a.character_id=p.character_id
    JOIN devices d ON d.id=c.device_id AND d.user_id=p.account_id AND d.revoked_at IS NULL
    JOIN mao_accounts m ON m.id=p.account_id AND m.status='active'
    JOIN mao_account_sessions s ON s.id=c.session_id AND s.account_id=p.account_id AND s.revoked_at IS NULL AND s.expires_at>?
    JOIN character_context_versions v ON v.user_id=p.account_id AND v.character_id=p.character_id AND v.updated_by_device_id=c.device_id
    JOIN character_schedules z ON z.user_id=p.account_id AND z.character_id=p.character_id
    WHERE p.next_due_at<=? AND c.role_description!='' AND a.enabled=1
    ORDER BY p.next_due_at,p.account_id,p.character_id LIMIT ?`,timestamp,timestamp,limit);
  for(const row of due)store.transaction(()=>{
    // At most one pending daily job per role, and three outstanding/attempted
    // daily jobs per account in a rolling day. Daily jobs never retry a model.
    const policy=store.exec('SELECT * FROM cloud_role_daily_policy WHERE account_id=? AND character_id=? AND consent_revision=? AND next_due_at=?',row.account_id,row.character_id,row.consent_revision,row.next_due_at)[0];
    if(!policy||!store.isActiveAccountDeviceSession(row.account_id,row.device_id,row.session_id,timestamp))return;
    const pending=store.exec(`SELECT 1 FROM activity_queue q JOIN devices d ON d.id=q.device_id WHERE d.user_id=? AND q.character_id=?
      AND q.status IN('waiting','retry','running') AND CASE WHEN json_valid(q.payload_json) THEN json_extract(q.payload_json,'$.cloudContextRevision') IS NOT NULL ELSE 0 END LIMIT 1`,row.account_id,row.character_id)[0];
    if(pending){store.exec('UPDATE cloud_role_daily_policy SET next_due_at=? WHERE account_id=? AND character_id=? AND consent_revision=?',timestamp+15*60000,row.account_id,row.character_id,row.consent_revision);return;}
    const cap=store.exec(`SELECT COUNT(*) n FROM activity_queue q JOIN devices d ON d.id=q.device_id WHERE d.user_id=?
      AND CASE WHEN json_valid(q.payload_json) THEN json_extract(q.payload_json,'$.cloudDaily')=1 ELSE 0 END
      AND (q.status IN('waiting','retry','running') OR (q.attempt_count>0 AND q.updated_at>?))`,row.account_id,timestamp-DAY)[0].n;
    if(cap>=3){store.exec('UPDATE cloud_role_daily_policy SET next_due_at=? WHERE account_id=? AND character_id=? AND consent_revision=?',timestamp+60*60000,row.account_id,row.character_id,row.consent_revision);return;}
    const latest=store.getCharacterContextVersion(row.account_id,row.character_id);
    if(!latest||latest.updated_by_device_id!==row.device_id||store.getUserAutonomy(row.account_id)?.enabled!==1||store.getCharacterAutonomy(row.account_id,row.character_id)?.enabled!==1)return;
    const previous=store.exec(`SELECT MAX(q.updated_at) at FROM activity_queue q JOIN devices d ON d.id=q.device_id WHERE d.user_id=? AND q.character_id=? AND q.result_server_message_id IS NOT NULL AND CASE WHEN json_valid(q.payload_json) THEN json_extract(q.payload_json,'$.cloudContextRevision') IS NOT NULL ELSE 0 END`,row.account_id,row.character_id)[0]?.at;
    if(previous!=null&&Number(previous)>timestamp-DAY){store.exec('UPDATE cloud_role_daily_policy SET next_due_at=? WHERE account_id=? AND character_id=? AND consent_revision=?',Number(previous)+DAY,row.account_id,row.character_id,row.consent_revision);return;}
    // Consent covers the same manually reviewed description; the version is
    // metadata only, updated by the same authenticated device, never raw chat.
    const c=store.exec('UPDATE cloud_role_context SET context_version=? WHERE account_id=? AND character_id=? AND revision=? AND device_id=? AND session_id=? RETURNING revision',latest.version,row.account_id,row.character_id,row.consent_revision,row.device_id,row.session_id)[0];
    if(!c)return;
    const key=['cloud-daily-v1',encodeURIComponent(row.account_id),encodeURIComponent(row.character_id),row.consent_revision,row.next_due_at].join(':');
    const result=store.enqueueActivity({id:crypto.randomUUID(),deviceId:row.device_id,characterId:row.character_id,kind:'contact',scheduledAt:timestamp,maxAttempts:1,payload:{contextVersion:latest.version,sourceDeviceId:row.device_id,cloudContextRevision:row.consent_revision,cloudDaily:true},dedupeKey:key,now:timestamp,userId:row.account_id,requireActiveDevice:true});
    if(!result.inserted&&!result.duplicate)throw Error('daily task could not be saved');
    store.exec('UPDATE cloud_role_daily_policy SET next_due_at=? WHERE account_id=? AND character_id=? AND consent_revision=?',timestamp+DAY,row.account_id,row.character_id,row.consent_revision);
  });
}

export async function executeCloudTick({ store, env, now = Date.now, config, policy }) {
  if (env.MAO_QA_AI_TRIAL === 'true') return executeQaAiTrial({store,env,now,config,policy});
  const enabled = cloudRoleExecutorConfigured(env);
  const pilot = cloudRolePilotConfigured(env);
  if(enabled&&!pilot)store.exec('UPDATE role_social_consent SET excerpt=NULL,target=NULL,expires=NULL WHERE expires<=?',now());
  const owner = 'cloud:' + crypto.randomUUID();
  if(enabled&&!pilot&&Number.isSafeInteger(config?.tickLimit)&&config.tickLimit>0&&config.tickLimit<=50)queueDailyContacts(store,now(),config.tickLimit);
  function context(task) {
    if (!enabled || task.kind !== 'contact') return null;
    const row = store.exec(`SELECT * FROM cloud_role_context
      WHERE account_id=? AND character_id=? AND device_id=? AND role_description!=''`,
    task.user_id, task.character_id, task.device_id)[0];
    if (!row || store.getUserAutonomy(row.account_id)?.enabled!==1 || store.getCharacterAutonomy(row.account_id,row.character_id)?.enabled!==1 || !store.isActiveAccountDeviceSession(row.account_id, row.device_id, row.session_id, now())) return null;
    let payload;
    try { payload = JSON.parse(task.payload_json); } catch { return null; }
    // Only explicit, revision-bound cloud jobs may consume the cloud model.
    if ((payload?.qaPilot === true) !== pilot) return null;
    if (pilot && (!cloudRolePilotAccount(store,env,task.user_id) || row.role_description!==TRIAL_PERSONA || payload.cloudDaily===true || !store.listSubscriptions(task.device_id).length)) return null;
    if(payload?.cloudDaily===true&&!store.exec('SELECT 1 FROM cloud_role_daily_policy WHERE account_id=? AND character_id=? AND consent_revision=?',row.account_id,row.character_id,row.revision)[0])return null;
    return row.context_version === payload?.contextVersion && row.revision === payload?.cloudContextRevision ? row : null;
  }
  function recentlyGenerated(accountId) {
    return store.exec(`SELECT 1 FROM activity_queue q JOIN devices d ON d.id=q.device_id
      WHERE d.user_id=? AND q.result_server_message_id IS NOT NULL AND q.updated_at>? LIMIT 1`,
    accountId, now() - 15 * 60_000).length > 0;
  }
  const gate = task => {
    if (pilot && cloudRolePilotUsed(store)) return { autonomyAllowed:false, reasonCode:'cloud_pilot_used' };
    if (enabled && recentlyGenerated(task.user_id)) {
      return { autonomyAllowed: false, reasonCode: 'cloud_frequency_limit' };
    }
    const decision = policy(task);
    if (!decision.autonomyAllowed || !enabled) return decision;
    return context(task) ? decision : { autonomyAllowed: false, reasonCode: 'cloud_context_unavailable' };
  };
  const result = runTick({ store, now: now(), config, gate, owner, executorAvailable: enabled, cloudOnly:true });
  if (!result.claimed) return result;
  const claims = store.exec(`SELECT q.*,d.user_id,d.revoked_at AS source_device_revoked_at
    FROM activity_queue q JOIN devices d ON d.id=q.device_id WHERE q.locked_by=? AND q.status='running'`, owner);
  result.generated = 0;
  for (const task of claims) {
    const snapshot = context(task);
    const valid = () => task.locked_until > now() && snapshot &&
      context(task)?.revision === snapshot.revision && policy(task).autonomyAllowed;
    let denied = false;
    async function authorized() {
      if (!valid()) return false;
      const active = await verifyBackgroundAccountDeviceSession({
        store, env, accountId: task.user_id, deviceId: task.device_id,
        sessionId: snapshot.session_id, now
      });
      return active && valid();
    }
    try {
      if (!(await authorized())) { denied = true; throw new Error('authorization_changed'); }
      if (recentlyGenerated(task.user_id)) {
        store.failActivity({
          id: task.id, owner, attemptCount: task.attempt_count, now: now(),
          nextAttemptAt: now() + 15 * 60_000
        });
        continue;
      }
      let taskPayload=JSON.parse(task.payload_json);
      // Reserve every cost-bearing attempt, even a timeout or invalid answer.
      // One durable transaction, no await between reservation and model call.
      const reserved=store.transaction(()=>{
        const stamp=now(),current=store.getActivity(task.id);
        if(!valid()||current?.status!=='running'||current.locked_by!==owner||current.attempt_count!==1||current.locked_until<=stamp)return false;
        const row=store.exec(`INSERT INTO execution_log(id,device_id,kind,status,reason_code,detail_json,duration_ms,created_at)
          SELECT ?,?,'cloud_role_model','started','budget_reserved',?,0,?
          WHERE (SELECT COUNT(*) FROM execution_log WHERE kind='cloud_role_model' AND status='started' AND created_at>?)<20
          AND (SELECT COUNT(*) FROM execution_log WHERE kind='cloud_role_model' AND status='started' AND created_at>? AND CASE WHEN json_valid(detail_json) THEN json_extract(detail_json,'$.accountId') END=?)<3
          AND (SELECT COUNT(*) FROM execution_log WHERE kind='cloud_role_model' AND status='started' AND created_at>? AND CASE WHEN json_valid(detail_json) THEN json_extract(detail_json,'$.accountId') END=? AND CASE WHEN json_valid(detail_json) THEN json_extract(detail_json,'$.roleId') END=?)<1
          ON CONFLICT(id) DO NOTHING RETURNING id`,
          'cloud-model-attempt-v1:'+task.id,task.device_id,JSON.stringify({accountId:task.user_id,roleId:task.character_id}),stamp,stamp-DAY,stamp-DAY,task.user_id,stamp-DAY,task.user_id,task.character_id)[0];
        if(!row)return false;
        if (pilot) {
          const one = store.exec(`INSERT INTO execution_log(id,device_id,kind,status,reason_code,detail_json,created_at)
            VALUES(?,?,?,'reserved','founder_pilot_single_use',?,?) ON CONFLICT(id) DO NOTHING RETURNING id`,
            TRIAL_SLOT,task.device_id,TRIAL_KIND,JSON.stringify({accountId:task.user_id,roleId:task.character_id}),stamp)[0];
          if (!one) throw Error('cloud_pilot_used');
        }
        if(taskPayload.cloudDaily===true){
          const marked=store.exec(`UPDATE cloud_role_daily_policy SET last_attempt_at=?,next_due_at=MAX(next_due_at,?) WHERE account_id=? AND character_id=? AND consent_revision=? AND (last_attempt_at IS NULL OR last_attempt_at<=?) RETURNING consent_revision`,stamp,stamp+DAY,snapshot.account_id,snapshot.character_id,snapshot.revision,stamp-DAY)[0];
          if(!marked)throw Error('daily_consent_changed');
        }
        return true;
      });
      if(!reserved){denied=true;throw Error('model_budget_unavailable');}
      const plan=taskPayload.cloudDaily===true && !pilot ? socialPlan(store,snapshot,now()) : null;
      const output = await env.AI.run(env.MAO_CLOUD_ROLE_MODEL, plan?.input || {
        messages: [
          { role: 'system', content: 'Write one short fictional character check-in in the reviewed character definition: match their distinctive voice and language. Respect their temperament and boundaries; do not invent previous conversations or recent events. Keep it age-appropriate. No links, personal requests, or pressure to reply.' },
          { role: 'user', content: snapshot.role_description }
        ],
        max_tokens: 100
      });
      const activity=plan ? socialOutput(plan,output) : {type:'text',text:parseCloudRoleOutput(output)};
      if (!(await authorized())) { denied = true; throw new Error('authorization_changed'); }
      if(!activity||(!plan&&!activity.text))throw Error('result_rejected');
      if(plan&&JSON.stringify(socialPlan(store,snapshot,now()))!==JSON.stringify(plan))throw Error('target_changed');
      if(activity.silent){
        store.completeActivity({id:task.id,owner,attemptCount:task.attempt_count,now:now()});
        continue;
      }
      const completed = store.completeActivityWithOutbound({
        id: task.id, owner: task.device_id, leaseOwner: owner, attemptCount: task.attempt_count,
        now: now(), serverMessageId: 'autonomy_' + task.id + '_' + task.attempt_count,
        dedupeKey: 'autonomy:' + task.id + ':' + task.attempt_count,
        payload: { ...activity, cloudContextRevision: snapshot.revision }
      });
      if (completed) {
        if(activity.comment)store.exec('UPDATE role_social_consent SET consumed=target,target=NULL,excerpt=NULL,expires=NULL WHERE account_id=? AND character_id=? AND revision=? AND target=?',
          snapshot.account_id,snapshot.character_id,snapshot.revision,activity.target);
        result.generated++;
      }
    } catch {
      const timestamp = now();
      store.failActivity({
        id: task.id, owner, attemptCount: task.attempt_count, now: timestamp,
        nextAttemptAt: null
      });
    }
  }
  return result;
}
