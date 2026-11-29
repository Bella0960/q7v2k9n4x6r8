const DEFAULT_PROVIDER_URL = 'https://api.resend.com/emails';
const QQ_EMAIL_RE = /^[^\s@]+@(?:qq\.com|vip\.qq\.com|foxmail\.com)$/i;
const CODE_RE = /你的邮箱验证码是：(\d{6})/;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

async function readBody(request, limit = 30000) {
  const raw = await request.text();
  if (!raw || raw.length > limit) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export function createEmailDeliveryWorker({ fetchImpl = fetch } = {}) {
  return async function handleEmailDelivery(request, env = {}) {
    const url = new URL(request.url);
    if (url.pathname !== '/send') return json({ ok: false, error: 'NOT_FOUND' }, 404);
    if (request.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
    if (request.headers.get('x-mao-email-contract') !== 'mao-v1') {
      return json({ ok: false, error: 'FORBIDDEN' }, 403);
    }
    if (!String(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
      return json({ ok: false, error: 'INVALID_CONTENT_TYPE' }, 415);
    }
    const apiKey = String(env.MAO_EMAIL_API_KEY || '').trim();
    const fromEmail = String(env.MAO_EMAIL_FROM_EMAIL || '').trim();
    if (!apiKey || !fromEmail) return json({ ok: false, error: 'DELIVERY_NOT_CONFIGURED' }, 503);
    if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(fromEmail)) {
      return json({ ok: false, error: 'DELIVERY_NOT_CONFIGURED' }, 503);
    }
    const body = await readBody(request);
    if (!body) return json({ ok: false, error: 'INVALID_REQUEST' }, 400);
    const to = String(body.to || '').trim();
    const fromName = String(body.fromName || '');
    const subject = String(body.subject || '');
    const html = String(body.html || '');
    const text = String(body.text || '');
    const code = CODE_RE.exec(text)?.[1] || '';
    if (!QQ_EMAIL_RE.test(to) || fromName !== 'Mao' ||
        subject !== 'MAO｜一封私人信函' ||
        !code || !html.includes(code) ||
        html.length > 24000 || text.length > 3000) {
      return json({ ok: false, error: 'INVALID_MESSAGE' }, 400);
    }
    const providerUrl = String(env.MAO_EMAIL_API_URL || DEFAULT_PROVIDER_URL).trim();
    let endpoint;
    try { endpoint = new URL(providerUrl); } catch { return json({ ok: false, error: 'DELIVERY_NOT_CONFIGURED' }, 503); }
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password) {
      return json({ ok: false, error: 'DELIVERY_NOT_CONFIGURED' }, 503);
    }
    try {
      const idempotencyKeyMaterial = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(apiKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
      );
      const idempotencyDigest = new Uint8Array(await crypto.subtle.sign(
        'HMAC', idempotencyKeyMaterial, new TextEncoder().encode('mao-email|' + to.toLowerCase() + '|' + code)
      ));
      const idempotencyKey = Array.from(idempotencyDigest, value => value.toString(16).padStart(2, '0')).join('');
      const response = await fetchImpl(endpoint.toString(), {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + apiKey,
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey
        },
        body: JSON.stringify({
          from: 'Mao <' + fromEmail + '>',
          to: [to],
          subject,
          html,
          text
        })
      });
      if (!response) return json({ ok: false, error: 'PROVIDER_UNAVAILABLE' }, 502);
      const accepted = response.ok;
      try { await response.body?.cancel(); } catch { /* Provider response bodies are intentionally discarded. */ }
      if (!accepted) return json({ ok: false, error: 'PROVIDER_REJECTED' }, 502);
      return json({ ok: true, accepted: true });
    } catch {
      return json({ ok: false, error: 'PROVIDER_UNAVAILABLE' }, 502);
    }
  };
}

export default {
  fetch(request, env) {
    return createEmailDeliveryWorker()(request, env);
  }
};
