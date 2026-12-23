// The fixed-message diagnostic is not the normal role executor. It must
// never become an unrestricted message generator merely by enabling a flag.
import { backgroundIdentityConfigured, verifyBackgroundAccountDeviceSession } from './identity-bridge.js';

export function qaMockAllowed(env, userId, deviceId, characterId) {
  return env?.MAO_IDENTITY_MODE === 'delegated_preview' &&
    env.MAOMAO_QA_MOCK_CONTACT === 'true' && backgroundIdentityConfigured(env) &&
    typeof userId === 'string' && userId !== 'owner' && userId.length > 0 &&
    typeof deviceId === 'string' && deviceId.length > 0 &&
    typeof characterId === 'string' && characterId.length > 0 &&
    env.MAO_QA_MOCK_ACCOUNT_ID === userId &&
    env.MAO_QA_MOCK_DEVICE_ID === deviceId &&
    env.MAO_QA_MOCK_CHARACTER_ID === characterId &&
    typeof env.MAO_QA_MOCK_RUN_ID === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(env.MAO_QA_MOCK_RUN_ID);
}

export function qaMockLocallyAuthorized(store, env, task, now) {
  return qaMockAllowed(env, task.userId, task.deviceId, task.characterId) &&
    store.isActiveAccountDeviceSession(task.userId, task.deviceId, task.sessionId, now) &&
    store.getUserAutonomy(task.userId)?.enabled === 1 &&
    store.getCharacterAutonomy(task.userId, task.characterId)?.enabled === 1 &&
    task.runId === env.MAO_QA_MOCK_RUN_ID &&
    task.globalRevision === store.getUserAutonomy(task.userId)?.updated_at &&
    task.roleRevision === store.getCharacterAutonomy(task.userId, task.characterId)?.updated_at;
}

export async function verifyQaMockAuthorization(store, env, task, now = Date.now) {
  if (!qaMockLocallyAuthorized(store, env, task, now())) return false;
  return await verifyBackgroundAccountDeviceSession({
    store, env, accountId:task.userId, deviceId:task.deviceId, sessionId:task.sessionId, now
  }) && qaMockLocallyAuthorized(store, env, task, now());
}
