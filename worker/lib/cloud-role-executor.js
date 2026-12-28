import { runTick, nextRetryAt } from './scheduler.js';
import { backgroundIdentityConfigured, verifyBackgroundAccountDeviceSession } from './identity-bridge.js';

export async function executeCloudTick({ store, env, now = Date.now, config, policy }) {
  const enabled = env.MAO_CLOUD_ROLE_EXECUTOR === 'true' &&
    backgroundIdentityConfigured(env) &&
    typeof env.AI?.run === 'function' && typeof env.MAO_CLOUD_ROLE_MODEL === 'string' &&
    env.MAO_CLOUD_ROLE_MODEL.startsWith('@cf/');
  const owner = 'cloud:' + crypto.randomUUID();
  function context(task) {
    if (!enabled || task.kind !== 'contact') return null;
    const row = store.exec(`SELECT c.*, COALESCE(n.character_name, '') AS character_name
      FROM cloud_role_context c
      LEFT JOIN cloud_role_notification_names n
        ON n.account_id=c.account_id AND n.character_id=c.character_id
      WHERE c.account_id=? AND c.character_id=? AND c.device_id=? AND c.role_description!=''`,
    task.user_id, task.character_id, task.device_id)[0];
    if (!row || !store.isActiveAccountDeviceSession(row.account_id, row.device_id, row.session_id, now())) return null;
    let version;
    try { version = JSON.parse(task.payload_json).contextVersion; } catch { return null; }
    return row.context_version === version ? row : null;
  }
  function recentlyGenerated(accountId) {
    return store.exec(`SELECT 1 FROM activity_queue q JOIN devices d ON d.id=q.device_id
      WHERE d.user_id=? AND q.result_server_message_id IS NOT NULL AND q.updated_at>? LIMIT 1`,
    accountId, now() - 15 * 60_000).length > 0;
  }
  const gate = task => {
    if (enabled && recentlyGenerated(task.user_id)) {
      return { autonomyAllowed: false, reasonCode: 'cloud_frequency_limit' };
    }
    const decision = policy(task);
    if (!decision.autonomyAllowed || !enabled) return decision;
    return context(task) ? decision : { autonomyAllowed: false, reasonCode: 'cloud_context_unavailable' };
  };
  const result = runTick({ store, now: now(), config, gate, owner, executorAvailable: enabled });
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
      const output = await env.AI.run(env.MAO_CLOUD_ROLE_MODEL, {
        messages: [
          { role: 'system', content: 'Write one short, friendly fictional character greeting. Keep it age-appropriate. No links, personal requests, or pressure to reply.' },
          { role: 'user', content: snapshot.role_description }
        ],
        max_tokens: 100
      });
      const message = typeof output?.response === 'string' ? output.response.trim() : '';
      if (!(await authorized())) { denied = true; throw new Error('authorization_changed'); }
      if (message.length < 2 || Array.from(message).length > 220 ||
          /[<>\u0000-\u001F]|https?:\/\//i.test(message)) throw new Error('result_rejected');
      const completed = store.completeActivityWithOutbound({
        id: task.id, owner: task.device_id, leaseOwner: owner, attemptCount: task.attempt_count,
        now: now(), serverMessageId: 'autonomy_' + task.id + '_' + task.attempt_count,
        dedupeKey: 'autonomy:' + task.id + ':' + task.attempt_count,
        payload: { type: 'text', text: message, characterName: snapshot.character_name || '', cloudContextRevision: snapshot.revision }
      });
      if (completed) result.generated++;
    } catch {
      const timestamp = now();
      store.failActivity({
        id: task.id, owner, attemptCount: task.attempt_count, now: timestamp,
        nextAttemptAt: !denied && valid() ? nextRetryAt({ now: timestamp, attemptCount: task.attempt_count, retryBackoffMs: config.retryBackoffMs, maxAttempts: task.max_attempts }) : null
      });
    }
  }
  return result;
}
