import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEmailDeliveryWorker } from '../worker/email-delivery.js';

const ENV = Object.freeze({
  MAO_EMAIL_API_KEY: 'synthetic-provider-key-not-real',
  MAO_EMAIL_FROM_EMAIL: 'verify@example.test',
  MAO_EMAIL_API_URL: 'https://provider.example.test/emails'
});

function request(path = '/send', { method = 'POST', headers = {}, body } = {}) {
  const init = {
    method,
    headers: {
      'content-type': 'application/json',
      'x-mao-email-contract': 'mao-v1',
      ...headers
    }
  };
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = body === undefined ? JSON.stringify({
      to: 'member@qq.com',
      fromName: 'Mao',
      subject: 'MAO｜一封私人信函',
      html: '<p>你的验证码 123456</p>',
      text: '你的邮箱验证码是：123456'
    }) : body;
  }
  return new Request('https://mao-email-delivery.internal' + path, init);
}

test('email delivery worker is private, POST-only and requires the internal contract', async () => {
  const handler = createEmailDeliveryWorker({ fetchImpl: async () => { throw new Error('must not call provider'); } });
  assert.equal((await handler(request('/unknown'), ENV)).status, 404);
  assert.equal((await handler(request('/send', { method: 'GET' }), ENV)).status, 405);
  assert.equal((await handler(request('/send', { headers: { 'x-mao-email-contract': 'wrong' } }), ENV)).status, 403);
  assert.equal((await handler(request('/send', { headers: { 'content-type': 'text/plain' } }), ENV)).status, 415);
});

test('email delivery fails closed without provider credentials', async () => {
  const handler = createEmailDeliveryWorker({ fetchImpl: async () => { throw new Error('must not call provider'); } });
  const result = await handler(request(), {});
  assert.equal(result.status, 503);
  assert.equal((await result.json()).error, 'DELIVERY_NOT_CONFIGURED');
});

test('email delivery accepts only MAO private-letter messages to QQ mailboxes', async () => {
  const handler = createEmailDeliveryWorker({ fetchImpl: async () => new Response('{}', { status: 202 }) });
  const invalidEmail = await handler(request('/send', { body: JSON.stringify({
    to: 'someone@example.com', fromName: 'Mao', subject: 'MAO｜一封私人信函',
    html: '<p>123456</p>', text: '你的邮箱验证码是：123456'
  }) }), ENV);
  assert.equal(invalidEmail.status, 400);
  const invalidSender = await handler(request('/send', { body: JSON.stringify({
    to: 'member@qq.com', fromName: 'Other', subject: 'MAO｜一封私人信函',
    html: '<p>123456</p>', text: '你的邮箱验证码是：123456'
  }) }), ENV);
  assert.equal(invalidSender.status, 400);
  const invalidCode = await handler(request('/send', { body: JSON.stringify({
    to: 'member@qq.com', fromName: 'Mao', subject: 'MAO｜一封私人信函',
    html: '<p>no code</p>', text: 'verification'
  }) }), ENV);
  assert.equal(invalidCode.status, 400);
});

test('email delivery sends the approved sender name and private-letter content through the provider API', async () => {
  let captured = null;
  const handler = createEmailDeliveryWorker({
    fetchImpl: async (url, init) => {
      captured = { url, init, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ id: 'provider-message-id' }), { status: 202 });
    }
  });
  const result = await handler(request(), ENV);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true, accepted: true });
  assert.equal(captured.url, ENV.MAO_EMAIL_API_URL);
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.authorization, 'Bearer ' + ENV.MAO_EMAIL_API_KEY);
  assert.match(captured.init.headers['idempotency-key'], /^[a-f0-9]{64}$/);
  assert.equal(captured.body.from, 'Mao <verify@example.test>');
  assert.deepEqual(captured.body.to, ['member@qq.com']);
  assert.equal(captured.body.subject, 'MAO｜一封私人信函');
  assert.match(captured.body.text, /123456/);
});

test('email Worker Wrangler config has no public route or workers.dev endpoint', () => {
  const raw = readFileSync(new URL('../wrangler.email.jsonc', import.meta.url), 'utf8');
  const config = JSON.parse(raw);
  assert.equal(config.name, 'mao-email-delivery');
  assert.equal(config.main, 'worker/email-delivery.js');
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(config.routes, undefined);
});

test('provider failures are sanitized and never reveal provider credentials or response bodies', async () => {
  const handler = createEmailDeliveryWorker({
    fetchImpl: async () => new Response('synthetic-secret-provider-error', { status: 401 })
  });
  const result = await handler(request(), ENV);
  const body = await result.text();
  assert.equal(result.status, 502);
  assert.ok(!body.includes(ENV.MAO_EMAIL_API_KEY));
  assert.ok(!body.includes('synthetic-secret-provider-error'));
  assert.equal(JSON.parse(body).error, 'PROVIDER_REJECTED');
});
