// One selected provider per deployment. A failed attempt never switches providers.
export function selectVerificationEmailDelivery(env, fetchImpl = fetch) {
  const provider = env.MAO_EMAIL_PROVIDER || 'cloudflare';
  if (provider === 'cloudflare') {
    return typeof env.EMAIL?.send === 'function' ? env.EMAIL : null;
  }
  const key = String(env.MAO_EMAIL_API_KEY || '').trim();
  const from = String(env.MAO_EMAIL_FROM || '').trim();
  if (provider !== 'resend' || !key || !/^[\w.+-]+@[\w.-]+\.[a-z]+$/i.test(from)) return null;

  return {
    async send(message, { challengeId }) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        let response;
        try {
          response = await fetchImpl('https://api.resend.com/emails', {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3500),
            headers: {
              authorization: 'Bearer ' + key,
              'content-type': 'application/json',
              'idempotency-key': 'mao-verification-' + challengeId
            },
            body: JSON.stringify({
              from: 'Mao <' + from + '>', to: [message.to],
              subject: message.subject, html: message.html, text: message.text
            })
          });
        } catch {
          if (attempt === 0) continue;
          throw new Error('delivery_unavailable');
        }
        if (response.ok) {
          const { id } = await response.json();
          if (typeof id !== 'string' || !id) throw new Error('delivery_missing_id');
          return { messageId: id };
        }
        await response.body?.cancel().catch(() => {});
        if (response.status === 429) {
          throw Object.assign(new Error('delivery_rate_limited'), { code: 'E_RATE_LIMIT_EXCEEDED' });
        }
        if (attempt === 0 && response.status >= 500) continue;
        throw new Error('delivery_rejected');
      }
    }
  };
}
