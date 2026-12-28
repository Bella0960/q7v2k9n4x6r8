import { runTick, nextRetryAt } from './scheduler.js';
import { backgroundIdentityConfigured, verifyBackgroundAccountDeviceSession } from './identity-bridge.js';
import {
  readCloudGenerationConfig,
  evaluateCloudFrequency,
  buildCloudGenerationPrompt,
  parseCloudGenerationOutput,
  classifyGenerationError,
  utcDayStart,
  nextUtcMidnight
} from './cloud-generation.js';

/**
 * Background proactive-generation executor (round3 P1).
 *
 * Semantics aligned with foreground proactive contact (see
 * cloud-generation.js): the model may decline (send=false -> task
 * completes with no message and no quota slot consumed), frequency
 * defaults to the foreground 24h global cooldown with per-account and
 * global daily caps protecting the shared Workers AI free pool, and
 * failures are classified (quota defers to next UTC day, transient
 * backs off, terminal/config fails without burning retries).
 *
 * Still fail-closed on the same four gates as before (explicit enable
 * flag, background identity, AI binding, @cf/ model) and still
 * description-only context: no chat history, memory or user API key
 * ever reaches this path.
 */
export async function executeCloudTick({ store, env, now = Date.now, config, policy }) {
  const enabled = env.MAO_CLOUD_ROLE_EXECUTOR === 'true' &&
    backgroundIdentityConfigured(env) &&
    typeof env.AI?.run === 'function' && typeof env.MAO_CLOUD_ROLE_MODEL === 'string' &&
    env.MAO_CLOUD_ROLE_MODEL.startsWith('@cf/');
  const generation = readCloudGenerationConfig(env);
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

  // Observed cloud generations only (completed tasks with a result).
  // Declines/failures never consume the daily slot or start cooldown.
  function generationHistory(accountId, characterId) {
    const t = now();
    const dayStart = utcDayStart(t);
    const account = store.exec(`SELECT MAX(q.updated_at) AS last_at,
        SUM(CASE WHEN q.updated_at>=? THEN 1 ELSE 0 END) AS today
      FROM activity_queue q JOIN devices d ON d.id=q.device_id
      WHERE d.user_id=? AND q.result_server_message_id IS NOT NULL`,
    dayStart, accountId)[0] || {};
    const role = store.exec(`SELECT MAX(q.updated_at) AS last_at
      FROM activity_queue q JOIN devices d ON d.id=q.device_id
      WHERE d.user_id=? AND q.character_id=? AND q.result_server_message_id IS NOT NULL`,
    accountId, characterId)[0] || {};
    const global = store.exec(`SELECT COUNT(*) AS today FROM activity_queue
      WHERE result_server_message_id IS NOT NULL AND updated_at>=?`, dayStart)[0] || {};
    return {
      lastGeneratedAt: Number(account.last_at || 0),
      roleLastGeneratedAt: Number(role.last_at || 0),
      accountTodayCount: Number(account.today || 0),
      globalTodayCount: Number(global.today || 0)
    };
  }

  function frequency(task) {
    return evaluateCloudFrequency({
      now: now(),
      ...generationHistory(task.user_id, task.character_id),
      config: generation
    });
  }

  // Anti-template guard: never send the identical text twice for a role.
  function lastGeneratedText(accountId, characterId) {
    const row = store.exec(`SELECT q.result_json FROM activity_queue q
      JOIN devices d ON d.id=q.device_id
      WHERE d.user_id=? AND q.character_id=? AND q.result_server_message_id IS NOT NULL
      ORDER BY q.updated_at DESC LIMIT 1`, accountId, characterId)[0];
    try { return JSON.parse(row?.result_json || 'null')?.text || ''; } catch { return ''; }
  }

  function log(task, status, reasonCode) {
    try {
      store.logExecution({
        id: crypto.randomUUID(),
        deviceId: task.device_id,
        kind: 'cloud_generation',
        status,
        reasonCode,
        detail: { taskId: task.id, characterId: task.character_id },
        now: now()
      });
    } catch { /* observability must never break generation */ }
  }

  const gate = task => {
    if (enabled && task.kind === 'contact') {
      const decision = frequency(task);
      if (!decision.allowed) {
        return { autonomyAllowed: false, reasonCode: decision.reasonCode };
      }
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
  result.declined = 0;
  result.quotaDeferred = 0;
  result.rejected = 0;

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
    function deferUntil(nextAttemptAt, reasonCode) {
      store.failActivity({
        id: task.id, owner, attemptCount: task.attempt_count, now: now(), nextAttemptAt
      });
      log(task, 'deferred', reasonCode);
    }
    try {
      if (!(await authorized())) { denied = true; throw new Error('authorization_changed'); }
      // Recheck after claiming: an earlier task in this same tick may
      // have consumed the account/global slot.
      const decision = frequency(task);
      if (!decision.allowed) {
        deferUntil(decision.retryAt, decision.reasonCode);
        if (decision.reasonCode === 'cloud_global_budget' ||
            decision.reasonCode === 'cloud_daily_quota') result.quotaDeferred++;
        continue;
      }
      const output = await env.AI.run(env.MAO_CLOUD_ROLE_MODEL, {
        messages: buildCloudGenerationPrompt({
          characterName: snapshot.character_name || '',
          roleDescription: snapshot.role_description
        }),
        max_tokens: generation.maxTokens,
        temperature: generation.temperature
      });
      if (!(await authorized())) { denied = true; throw new Error('authorization_changed'); }
      const parsed = parseCloudGenerationOutput(output);
      if (parsed.kind === 'skip') {
        // Model declined: a successful no-send, not a failure. Complete
        // without an outbound row so no push is attempted and the daily
        // slot/cooldown are not consumed.
        if (store.completeActivity({
          id: task.id, owner, attemptCount: task.attempt_count, now: now()
        })) result.declined++;
        log(task, 'skipped', 'model_declined');
        continue;
      }
      if (parsed.kind === 'rejected') {
        result.rejected++;
        log(task, 'failed', 'result_rejected_' + parsed.reason);
        // One format retry at most; repeated garbage must not burn the
        // shared free pool.
        deferUntil(
          task.attempt_count < 2 && valid()
            ? nextRetryAt({ now: now(), attemptCount: task.attempt_count, retryBackoffMs: config.retryBackoffMs, maxAttempts: task.max_attempts })
            : null,
          'result_rejected');
        continue;
      }
      if (parsed.text === lastGeneratedText(task.user_id, task.character_id)) {
        if (store.completeActivity({
          id: task.id, owner, attemptCount: task.attempt_count, now: now()
        })) result.declined++;
        log(task, 'skipped', 'duplicate_text_suppressed');
        continue;
      }
      const completed = store.completeActivityWithOutbound({
        id: task.id, owner: task.device_id, leaseOwner: owner, attemptCount: task.attempt_count,
        now: now(), serverMessageId: 'autonomy_' + task.id + '_' + task.attempt_count,
        dedupeKey: 'autonomy:' + task.id + ':' + task.attempt_count,
        payload: { type: 'text', text: parsed.text, characterName: snapshot.character_name || '', cloudContextRevision: snapshot.revision }
      });
      if (completed) {
        result.generated++;
        log(task, 'success', 'generated');
      }
    } catch (error) {
      const timestamp = now();
      if (denied || !valid()) {
        store.failActivity({
          id: task.id, owner, attemptCount: task.attempt_count, now: timestamp, nextAttemptAt: null
        });
        log(task, 'failed', 'authorization_changed');
        continue;
      }
      const failureClass = classifyGenerationError(error);
      if (failureClass === 'quota') {
        // Free pool exhausted: defer past the 00:00 UTC reset with a
        // deterministic per-task jitter so deferred tasks do not all
        // stampede the first tick of the new day.
        let hash = 0;
        for (const ch of String(task.id)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
        deferUntil(nextUtcMidnight(timestamp) + (hash % 30) * 60_000, 'cloud_quota_exhausted');
        result.quotaDeferred++;
      } else if (failureClass === 'terminal') {
        store.failActivity({
          id: task.id, owner, attemptCount: task.attempt_count, now: timestamp, nextAttemptAt: null
        });
        log(task, 'failed', 'generation_terminal_error');
      } else {
        deferUntil(nextRetryAt({
          now: timestamp, attemptCount: task.attempt_count,
          retryBackoffMs: config.retryBackoffMs, maxAttempts: task.max_attempts
        }), 'generation_transient_error');
      }
    }
  }
  return result;
}
