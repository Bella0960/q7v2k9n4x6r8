import test from 'node:test';
import assert from 'node:assert/strict';
import { selectVerificationEmailDelivery } from '../worker/lib/verification-email-delivery.js';

test('Resend uses one fixed destination and repeats only transient sends with the same idempotency key', async () => {
  const env = { MAO_EMAIL_PROVIDER: 'resend', MAO_EMAIL_API_KEY: 'synthetic-key', MAO_EMAIL_FROM: 'mao@example.test' };
  const calls = [];
  const delivery = selectVerificationEmailDelivery(env, async (url, options) => {
    calls.push({ url, options });
    return calls.length === 1 ? new Response('', { status: 502 }) : Response.json({ id: 'synthetic-provider-id' });
  });
  assert.deepEqual(await delivery.send({ to: 'account@qq.com', text: 'synthetic', subject: 'MAO' }, {
    challengeId: 'synthetic-challenge'
  }), { messageId: 'synthetic-provider-id' });
  assert.equal(calls.length, 2);
  for (const { url, options } of calls) {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers['idempotency-key'], 'mao-verification-synthetic-challenge');
    assert.deepEqual(JSON.parse(options.body).to, ['account@qq.com']);
  }
  assert.equal(selectVerificationEmailDelivery({ ...env, MAO_EMAIL_API_KEY: '' }), null);
});
