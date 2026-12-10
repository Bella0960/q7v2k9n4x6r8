import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const { Miniflare } = await import(process.env.MAO_SOCIAL_MINIFLARE || 'miniflare');
const root = fileURLToPath(new URL('..', import.meta.url));
const miniflarePath = process.env.MAO_SOCIAL_MINIFLARE || import.meta.resolve('miniflare');
const { createRequire } = await import('node:module');
const { MockAgent } = createRequire(miniflarePath)('undici');
const push = new MockAgent();
push.disableNetConnect();
push.get('https://push.example.com').intercept({
  path: '/fixture', method: 'POST'
}).reply(201, '');
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const browserKey = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const raw = async key => Buffer.from(await crypto.subtle.exportKey('raw', key)).toString('base64url');
const delegated = process.argv.includes('--delegated');
const bridgeSecret = 'synthetic-only-background-fixture-secret-123456';
const workerOptions = {
  fetchMock: push,
  serviceBindings: {
    async ASSETS(request) {
      const dist = resolve(root, 'dist');
      const name = resolve(dist, '.' + new URL(request.url).pathname);
      if (!name.startsWith(dist + sep)) return new Response(null, { status: 404 });
      const data = await readFile(name).catch(() => null);
      const type = name.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8';
      return data ? new Response(data, { headers: { 'content-type': type } }) : new Response(null, { status: 404 });
    }
  },
  modules: true, modulesRoot: root,
  modulesRules: [{ type: 'ESModule', include: ['**/*.js','**/*.mjs'] }],
  scriptPath: fileURLToPath(new URL('cloud-message-workerd-fixture.mjs', import.meta.url)),
  compatibilityDate: '2026-01-01', compatibilityFlags: ['nodejs_compat'],
  durableObjects: { CLOUD_DB: { className: 'TestCloud', useSQLite: true } },
  bindings: {
    VAPID_PUBLIC_KEY: await raw(vapid.publicKey),
    VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', vapid.privateKey)).d,
    VAPID_SUBJECT: 'mailto:fixture@example.com',
    DEVICE_SECRET_PEPPER: 'local-fixture-pepper'.repeat(3),
    MAO_CLOUD_ROLE_EXECUTOR: 'true', MAO_CLOUD_ROLE_MODEL: '@cf/synthetic-fixture',
    MAOMAO_QA_MOCK_CONTACT: 'true',
    AUTONOMY_LEASE_MS: '120000', AUTONOMY_TICK_LIMIT: '4', AUTONOMY_RETRY_BACKOFF_MS: '1000',
    AUTONOMY_HEARTBEAT_TTL_MS: '60000', AUTONOMY_DEVICE_LEASE_MS: '120000', AUTONOMY_DEVICE_GRACE_MS: '0'
  }
};
const mf = new Miniflare(delegated ? {
  workers: [
    {
      ...workerOptions, name: 'fixture-app',
      serviceBindings: { ...workerOptions.serviceBindings, MAO_IDENTITY_AUTHORITY: 'fixture-identity' },
      bindings: { ...workerOptions.bindings, MAO_IDENTITY_MODE:'delegated_preview',
        MAO_IDENTITY_AUTHORITY_MODE:'existing_worker', MAO_BACKGROUND_IDENTITY_SECRET:bridgeSecret,
        MAO_SOCIAL_ENABLED:'true', MAO_SOCIAL_E2EE_ENABLED:'true' }
    },
    {
      name:'fixture-identity', modules:workerOptions.modules, modulesRoot:workerOptions.modulesRoot,
      modulesRules:workerOptions.modulesRules, scriptPath:workerOptions.scriptPath,
      compatibilityDate:workerOptions.compatibilityDate, compatibilityFlags:workerOptions.compatibilityFlags,
      durableObjects:workerOptions.durableObjects,
      bindings:{ MAO_BACKGROUND_IDENTITY_ISSUER:'true', MAO_BACKGROUND_IDENTITY_SECRET:bridgeSecret }
    }
  ]
} : workerOptions);
let browser;
try {
  const base = await mf.ready;
  const role = '/api/characters/test-role';
  let deviceId;
  let secret;
  async function call(path, method = 'GET', body) {
    const response = await fetch(new URL(path, base), {
      method, headers: {
        origin: base.origin, authorization: 'Bearer ' + 'x'.repeat(48),
        'x-mao-account-context': 'MAO-CLOUDROLE0001', 'x-device-auth': deviceId + '.' + secret,
        'content-type': 'application/json'
      }, body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    assert.ok(response.ok, path + ' ' + response.status + ' ' + text);
    return text ? JSON.parse(text) : null;
  }
  await call('/fixture');
  browser = await chromium.launch({ executablePath: process.env.MAO_SOCIAL_CHROMIUM || undefined, args: ['--no-sandbox'] });
  const context = await browser.newContext({ timezoneId: 'UTC' });
  await context.addCookies([{ name: 'MAO_SESSION', value: 'x'.repeat(48), url: base.origin }]);
  const inbox = new URL('/chat/chat/cloud-inbox.html?id=test-role', base).href;
  let page = await context.newPage();
  await page.goto(inbox);
  const hour = (offset) => new Date(Date.now() + offset * 3600000).toISOString().slice(11, 16);
  await page.locator('[name=description]').fill('A fictional guide');
  await page.locator('[name=start]').fill(hour(-2));
  await page.locator('[name=end]').fill(hour(2));
  await page.locator('#consent button').click();
  await page.getByText('问候已排队。你可以关闭网页。').waitFor({ timeout: 12000 });
  ({ deviceId, secret } = await page.evaluate(() => JSON.parse(localStorage.getItem('mao.cloud.device'))));
  await call('/api/push/subscriptions', 'POST', { subscription: {
    endpoint: 'https://push.example.com/fixture',
    keys: { p256dh: await raw(browserKey.publicKey), auth: Buffer.alloc(16, 2).toString('base64url') }
  } });
  await page.close();
  assert.equal(context.pages().length, 0);
  await call('/fixture-tick');
  const { messages } = await call(role + '/outbound');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].payload.text, 'Synthetic cloud greeting');
  assert.ok(messages[0].lifecycle.pushAcceptedAt);
  push.assertNoPendingInterceptors();
  page = await context.newPage();
  await page.goto(inbox);
  await page.getByText('Synthetic cloud greeting', { exact: true }).waitFor();
  await page.reload();
  await page.getByText('Synthetic cloud greeting', { exact: true }).waitFor();
  assert.equal(await page.locator('#messages li').count(), 1);
  await call('/fixture-tick');
  assert.equal((await call(role + '/outbound')).messages.length, 0);
  await page.locator('#unsubscribe').click();
  await page.getByText('已关闭该设备的通知。').waitFor();
  const { subscriptions } = await call('/api/push/subscriptions');
  assert.equal(subscriptions.length, 1);
  assert.ok(subscriptions[0].disabledAt);
  // A second browser profile starts with no shared storage or device enrollment.
  const second = await browser.newContext({ timezoneId: 'UTC' });
  await second.addCookies([{ name: 'MAO_SESSION', value: 'z'.repeat(48), url: base.origin }]);
  const secondPage = await second.newPage();
  await secondPage.goto(inbox);
  assert.equal(await secondPage.locator('#messages li').count(), 0);
  await secondPage.locator('#sync').click();
  await secondPage.getByText('Synthetic cloud greeting', { exact: true }).waitFor();
  const secondDevice = await secondPage.evaluate(() => JSON.parse(localStorage.getItem('mao.cloud.device')));
  assert.notEqual(secondDevice.deviceId, deviceId);
  const secondHeaders = {
    origin: base.origin, authorization: 'Bearer ' + 'z'.repeat(48),
    'x-mao-account-context': 'MAO-CLOUDROLE0001',
    'x-device-auth': secondDevice.deviceId + '.' + secondDevice.secret,
    'content-type': 'application/json'
  };
  const secondCall = (path, options={}) => fetch(new URL(path,base),{headers:secondHeaders,...options});
  const contextState = await (await secondCall(role + '/cloud-context')).json();
  assert.ok(contextState.revision > 0);
  const stale = await secondCall(role + '/cloud-context', {
    method:'PUT',body:JSON.stringify({baseRevision:0,contextVersion:0,description:''})
  });
  assert.equal(stale.status,409);
  assert.equal((await stale.json()).error.code,'CLOUD_CONTEXT_CONFLICT');
  await secondPage.reload();
  await secondPage.getByText('Synthetic cloud greeting', { exact: true }).waitFor();
  assert.equal(await secondPage.locator('#messages li').count(), 1);
  const secondInbox = await (await secondCall(role + '/outbound')).json();
  assert.deepEqual(secondInbox.messages,[]);
  await second.setOffline(true);
  await call('/api/autonomy/characters/test-role/mock-contact','POST',{});
  await call('/fixture-tick');
  assert.equal(await secondPage.locator('#messages li').count(),1);
  await second.setOffline(false);
  await secondPage.getByText('这是一条免费的云端联系测试消息。', {exact:true}).waitFor();
  await secondPage.reload();
  assert.equal(await secondPage.getByText('这是一条免费的云端联系测试消息。', {exact:true}).count(),1);

  const peer = await browser.newContext();
  await peer.addCookies([{ name:'MAO_SESSION',value:'y'.repeat(48),url:base.origin }]);
  const peerPage = await peer.newPage();
  await peerPage.goto(inbox);
  await peerPage.locator('#sync').click();
  await peerPage.getByText('云端消息已同步。').waitFor();
  assert.equal(await peerPage.locator('#messages li').count(),0);
  await peer.close();
  assert.equal((await secondCall('/api/devices/revoke',{method:'POST'})).status,200);
  assert.equal((await secondCall(role + '/outbound')).status,401);
  assert.equal((await call(role + '/cloud-context')).revision,contextState.revision);
  await second.close();
  if (delegated) {
    const initialized = await call('/fixture-state');
    assert.equal(initialized.modelCalls, 1);
    assert.deepEqual(initialized.socialTables, [], 'delegated Worker must not install authority social tables');
    const consent = await fetch(new URL('/api/push/social-consent',base), {
      method:'PUT',headers:{
        origin:base.origin,
        authorization:'Bearer ' + 'x'.repeat(48),
        'x-mao-account-context':'MAO-CLOUDROLE0001',
        'x-device-auth':deviceId+'.'+secret,
        'content-type':'application/json'
      },
      body:JSON.stringify({enabled:false})
    });
    assert.equal(consent.status,503);
    assert.equal((await consent.json()).error.code,'SOCIAL_PUSH_NOT_ENABLED');
    await call('/fixture-age');
    await page.goto(new URL('/chat/chat/cloud-inbox.html?id=test-role-revoked', base).href);
    await page.locator('[name=description]').fill('Another fictional guide');
    await page.locator('[name=start]').fill(hour(-2));
    await page.locator('[name=end]').fill(hour(2));
    await page.locator('#consent button').click();
    await page.getByText('问候已排队。你可以关闭网页。').waitFor({ timeout: 12000 });
    await page.close();
    assert.equal(context.pages().length,0);
    await call('/fixture-revoke');
    await call('/fixture-tick');
    const state=await call('/fixture-state');
    assert.equal(state.modelCalls,1,'central revocation must prevent a second model invocation');
    assert.ok(state.tasks.some(task=>task.character_id==='test-role-revoked'&&task.status==='failed'),
      'revoked central session must be rejected even while the preview mirror remains active');
    const denied=await fetch(new URL(role+'/outbound',base),{
      headers:{authorization:'Bearer '+'x'.repeat(48),'x-mao-account-context':'MAO-CLOUDROLE0001',
        'x-device-auth':deviceId+'.'+secret}
    });
    assert.equal(denied.status,401);
  }
  console.log((delegated?'Delegated two-Worker ':'Local ')+'Workerd scheduled entry generated and persisted once without a foreground client; ACK stopped redelivery.');
} finally {
  await browser?.close();
  await mf.dispose();
  await push.close();
}
