import { randomToken } from './crypto.js';

const LEASE_MS = 120_000;
const MAX_ATTEMPTS = 8;

// Called inside the message transaction, so an accepted message cannot lose
// its notification event if the request terminates before dispatch.
export function enqueueSocialPush(store, messageId, now) {
  store.exec('INSERT INTO mao_social_push_events(message_id,next_attempt_at) VALUES(?,?)', messageId, now);
}

const activeMessage = `
  SELECT m.id,m.recipient_id,m.sender_id
  FROM mao_social_messages m
  JOIN mao_social_friends f ON f.pair_low=m.pair_low AND f.pair_high=m.pair_high
    AND f.source_request_id=m.source_request_id AND f.status='accepted'
  JOIN mao_accounts a ON a.id=m.sender_id
  JOIN mao_accounts b ON b.id=m.recipient_id
  WHERE m.id=? AND a.status='active' AND b.status='active'
    AND (a.authorized_at IS NOT NULL OR a.role='super_admin')
    AND (b.authorized_at IS NOT NULL OR b.role='super_admin')
    AND NOT EXISTS (
      SELECT 1 FROM mao_social_blocks WHERE
      (blocker_id=m.sender_id AND blocked_id=m.recipient_id) OR
      (blocker_id=m.recipient_id AND blocked_id=m.sender_id)
    )
    AND NOT EXISTS (
      SELECT 1 FROM mao_social_receipts WHERE message_id=m.id AND read_at IS NOT NULL
    )`;

// Adapter contract: listDevices returns only currently opted-in devices for
// accountId. send rechecks account/device ownership and subscription generation
// at delivery and uses the existing Web Push sender. Return sent, gone, or retry.
export function createMaoSocialPush({ store, listDevices, send, now = Date.now }) {
  async function deliver(event) {
    const lease = randomToken(18);
    const time = now();
    const [claimed] = store.exec(`UPDATE mao_social_push_events
      SET lease=?,lease_expires_at=?,attempts=attempts+1
      WHERE message_id=? AND completed_at IS NULL AND next_attempt_at<=?
        AND (lease_expires_at IS NULL OR lease_expires_at<=?)
      RETURNING attempts`, lease, time + LEASE_MS, event.message_id, time, time);
    if (!claimed) return;

    const stillEligible = () => store.exec(activeMessage, event.message_id).length > 0 &&
      store.exec(`SELECT 1 FROM mao_social_push_events
        WHERE message_id=? AND lease=? AND lease_expires_at>?`, event.message_id, lease, now()).length > 0;
    let retry = false;
    try {
      const [message] = store.exec(activeMessage, event.message_id);
      if (message) {
        const accountId = message.recipient_id;
        const devices = await listDevices(accountId);
        for (const device of devices) {
          if (!device.id || device.accountId !== accountId) continue;
          if (!store.exec(activeMessage, message.id).length) break;
          if (!store.exec(`SELECT 1 FROM mao_social_push_events
            WHERE message_id=? AND lease=? AND lease_expires_at>?`, message.id, lease, now()).length) return;
          if (store.exec(`SELECT 1 FROM mao_social_push_deliveries
            WHERE message_id=? AND device_id=?`, message.id, device.id).length) continue;
          const result = await Promise.resolve().then(() => send({
            accountId,
            device,
            eventId: message.id,
            beforeSend: stillEligible,
            payload: {
              type: 'mao-social-message',
              title: '真人消息',
              body: '你收到了一条新消息',
              eventId: message.id
            }
          })).catch(() => 'retry');
          if (result === 'sent' || result === 'gone') {
            store.exec(`INSERT OR IGNORE INTO mao_social_push_deliveries
              (message_id,device_id,completed_at)
              SELECT ?,?,? WHERE EXISTS (
                SELECT 1 FROM mao_social_push_events WHERE message_id=? AND lease=?
              )`, message.id, device.id, now(), message.id, lease);
          } else {
            retry = true;
          }
        }
      }
    } catch {
      retry = true;
    }

    if (retry && claimed.attempts < MAX_ATTEMPTS) {
      const delay = Math.min(3_600_000, 30_000 * 2 ** (claimed.attempts - 1));
      store.exec(`UPDATE mao_social_push_events SET next_attempt_at=?,lease=NULL,lease_expires_at=NULL
        WHERE message_id=? AND lease=?`, now() + delay, event.message_id, lease);
    } else {
      store.exec(`UPDATE mao_social_push_events SET completed_at=?,exhausted=?,lease=NULL,lease_expires_at=NULL
        WHERE message_id=? AND lease=?`, now(), Number(retry), event.message_id, lease);
    }
  }

  return {
    async dispatch() {
      const time = now();
      const events = store.exec(`SELECT message_id FROM mao_social_push_events
        WHERE completed_at IS NULL AND next_attempt_at<=?
          AND (lease_expires_at IS NULL OR lease_expires_at<=?)
        ORDER BY next_attempt_at,message_id LIMIT 20`, time, time);
      for (const event of events) await deliver(event);
    }
  };
}
