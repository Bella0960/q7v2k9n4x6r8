// Derived on explicit administrator detail reads only. Never an admission decision.
import { createHmac } from 'node:crypto';
import { SESSION_IDLE_TIMEOUT_MS } from './store.js';

const HOUR = 3600000;
export function loginNetworkTag(request, env, accountId, at) {
  const ip = request.headers.get('cf-connecting-ip');
  const pepper = String(env.DEVICE_SECRET_PEPPER || '');
  if (!ip || !/^[a-f\d:.]{2,45}$/i.test(ip) || pepper.length < 32) return null;
  // Rotate daily, scope to one account. No raw IP, UA or cross-account identifier.
  return createHmac('sha256', pepper)
    .update('account-network-v1|' + accountId + '|' + Math.floor(at / (24 * HOUR)) + '|' + ip.toLowerCase())
    .digest('hex').slice(0, 24);
}

export function withDeviceReview(review, store, accountId, now) {
  const { activeDevices, newDevices } = store.accountReviewDevices(accountId, now);
  const warnings = [];
  if (newDevices >= 3) warnings.push('new-device-burst');
  if (review.sessions.length >= 5) warnings.push('concurrent-sessions');
  if (review.failedLogins >= 5) warnings.push('failed-logins');
  if (review.recentLogins >= 10) warnings.push('access-volume');
  return { ...review, activeDevices, newDevices, warnings };
}

export function accountReview(store, account, actor, now) {
  const sessions = store.listMaoAccountSessions(account.id)
    .filter(s => s.revoked_at == null && Number.isSafeInteger(s.expires_at) && s.expires_at > now &&
      s.last_used_at > now - SESSION_IDLE_TIMEOUT_MS && ['active', 'pending_invite'].includes(account.status))
    .map(s => ({ id: s.id, createdAt: s.created_at, lastUsedAt: s.last_used_at,
      current: actor.account_id === account.id && actor.session_id === s.id }));
  const events = store.accountReviewEvents(account.id, now);
  const tags = new Set();
  for (const row of events.logins) {
    if (row.created_at < Math.floor(now / 86400000) * 86400000) continue;
    try {
      const tag = JSON.parse(row.detail_json)?.networkTag;
      if (typeof tag === 'string' && /^[a-f0-9]{24}$/.test(tag)) tags.add(tag);
    } catch { /* legacy rows have no network evidence */ }
  }
  return withDeviceReview({
    sessions, lastLoginAt: events.logins[0]?.created_at ?? null,
    failedLogins: events.failures, networkChanged: tags.size > 1,
    recentLogins: events.logins.filter(e => e.created_at > now - HOUR / 4).length
  }, store, account.id, now);
}
