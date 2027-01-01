import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium, webkit } from 'playwright';
const apple=process.env.ENGINE==='webkit';

const { Miniflare } = await import(process.env.MAO_SOCIAL_MINIFLARE || 'miniflare');
const root = fileURLToPath(new URL('..', import.meta.url));
const miniflarePath = process.env.MAO_SOCIAL_MINIFLARE || import.meta.resolve('miniflare');
const { createRequire } = await import('node:module');
const { MockAgent } = createRequire(miniflarePath)('undici');
const push = new MockAgent();
push.disableNetConnect();
push.get('https://push.example.com').intercept({
  path: '/fixture', method: 'POST'
}).reply(201, '').times(2);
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
    MAO_CLOUD_ROLE_EXECUTOR: 'true', MAO_CLOUD_ROLE_MODEL: '@cf/ibm-granite/granite-4.0-h-micro', MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED:'true',
    MAOMAO_QA_MOCK_CONTACT: 'true',
    MAO_QA_MOCK_ACCOUNT_ID:'MAO-CLOUDROLE0001', MAO_QA_MOCK_DEVICE_ID:'fixture_device_001',
    MAO_QA_MOCK_CHARACTER_ID:'test-role', MAO_QA_MOCK_RUN_ID:'fixture_mock_run_001',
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
// Keep Node control requests independent of idle sockets left by previous
// browser steps. Never replay a fixture mutation on a transport failure.
async function fixtureFetch(url, options = {}) {
  const headers = new Headers(options.headers);
  headers.set('connection', 'close');
  try {
    return await fetch(url, { ...options, headers });
  } catch (error) {
    const code = error.cause?.code;
    const safeCode = ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE',
      'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT'].includes(code)
      ? code : 'UNKNOWN';
    throw new Error('WORKERD_FIXTURE_TRANSPORT_' + safeCode, { cause: error });
  }
}

let browser;
try {
  const base = await mf.ready;
  const role = '/api/characters/test-role';
  let deviceId;
  let secret;
  async function call(path, method = 'GET', body) {
    const response = await fixtureFetch(new URL(path, base), {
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
  browser = await (apple?webkit.launch():chromium.launch({ executablePath: process.env.MAO_SOCIAL_CHROMIUM || undefined, args: ['--no-sandbox'] }));
  const seedRolePage = page => page.evaluate(()=>localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'test-role',name:'Test Guide'},{id:'test-role-revoked',name:'Other Guide'},{id:'test-role-daily',name:'Daily Guide',persona:'Reviewed fictional daily guide'}])));
  const createContext = async () => {
    const context = await browser.newContext({ timezoneId: 'UTC', serviceWorkers: 'block' });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === base.origin ? route.continue() : route.abort();
    });
    return context;
  };
  const context = await createContext();
  await context.addCookies([{ name: 'MAO_SESSION', value: 'x'.repeat(48), url: base.origin }]);
  const inbox = new URL('/chat/chat/cloud-inbox.html?id=test-role', base).href;
  let page = await context.newPage();
  page.on('pageerror',e=>console.error('PAGE ERROR',e.message));page.on('console',m=>{if(m.type()==='error')console.error('BROWSER',m.text());});
  await page.goto(inbox);
  await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready === true);
  // Set the dedicated fixture device (never a real session or real endpoint).
  await page.evaluate(()=>localStorage.setItem('cloud_device_v1',JSON.stringify({deviceId:'fixture_device_001',secret:'s'.repeat(40),label:'Fixture device',createdAt:Date.now()})));
  await seedRolePage(page);
  const hour = (offset) => new Date(Date.now() + offset * 3600000).toISOString().slice(11, 16);
  await page.locator('[name=description]').fill('A fictional guide');
  await page.locator('[name=start]').fill(hour(-2));
  await page.locator('[name=end]').fill(hour(2));
  await page.getByRole('button',{name:'开启并安排一条问候'}).click();
  await page.getByText('请先在设置的云端推送中开启全局主动联系授权；本次未上传简介。').waitFor({timeout:7000}).catch(async e=>{console.error('FIRST CONSENT',await page.locator('#status').textContent(),await page.evaluate(()=>({scope:window.__MAO_ACCOUNT_SCOPE__?.ready,cloud:!!window.MaomaoCloud,roles:localStorage.getItem('ai_custom_characters'),device:!!localStorage.getItem('cloud_device_v1')})));throw e;});
  ({deviceId,secret}=await page.evaluate(()=>JSON.parse(localStorage.getItem('cloud_device_v1'))));
  assert.equal((await call(role+'/cloud-context')).enabled,false);
  await call('/api/autonomy/global','PUT',{enabled:true});
  await call('/api/autonomy/characters/test-role','PUT',{enabled:true});
  await page.getByRole('button',{name:'开启并安排一条问候'}).click();
  await page.getByText('问候已排队。你可以关闭网页。').waitFor({ timeout: 12000 });
  ({ deviceId, secret } = await page.evaluate(() => JSON.parse(localStorage.getItem('cloud_device_v1'))));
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
  page = await context.newPage();
  const mainChat=new URL('/chat/v21/r21.html?chat=test-role&name=Test%20Guide&type=role&account=MAO-CLOUDROLE0001',base).href;
  await page.goto(mainChat);
  await page.getByText('Synthetic cloud greeting',{exact:true}).waitFor({timeout:18000}).catch(async e=>{console.error('R21 INBOX',await page.evaluate(()=>({scope:window.__MAO_ACCOUNT_SCOPE__?.ready,current:window.MaoV21Chat?.current?.(),cloud:!!window.MaomaoCloud,history:localStorage.getItem('chat_history_test-role'),page:window.__MAO_V21_R21_STATE__?.page})));throw e;});
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_test-role')).filter(x=>x.source==='cloud_autonomous').length),1);
  await page.goto(inbox);
  await page.getByText('Synthetic cloud greeting', { exact: true }).waitFor();
  await page.reload();
  await page.getByText('Synthetic cloud greeting', { exact: true }).waitFor();
  assert.equal(await page.locator('#messages li').count(), 1);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_test-role')).filter(x=>x.source==='cloud_autonomous'&&x.text==='Synthetic cloud greeting').length),1);
  assert.equal(await page.evaluate(()=>localStorage.getItem('mao.cloud.inbox:test-role')),null);
  await call('/fixture-tick');
  assert.equal((await call(role + '/outbound')).messages.length, 0);
  await page.locator('#unsubscribe').click();
  await page.getByText('已关闭该设备的通知。').waitFor({timeout:12000}).catch(async e=>{console.error('UNSUBSCRIBE',await page.locator('#status').textContent());throw e;});
  const { subscriptions } = await call('/api/push/subscriptions');
  assert.equal(subscriptions.length, 1);
  assert.ok(subscriptions[0].disabledAt);
  // A second browser profile starts with no shared storage or device enrollment.
  const second = await createContext();
  await second.addCookies([{ name: 'MAO_SESSION', value: 'x'.repeat(48), url: base.origin }]);
  const secondPage = await second.newPage();
  await secondPage.goto(inbox);
  await seedRolePage(secondPage);
  assert.equal(await secondPage.locator('#messages li').count(), 0);
  await secondPage.locator('#sync').click();
  await secondPage.getByText('Synthetic cloud greeting', { exact: true }).waitFor();
  const secondDevice = await secondPage.evaluate(() => JSON.parse(localStorage.getItem('cloud_device_v1')));
  assert.notEqual(secondDevice.deviceId, deviceId);
  const secondHeaders = {
    origin: base.origin, authorization: 'Bearer ' + 'x'.repeat(48),
    'x-mao-account-context': 'MAO-CLOUDROLE0001',
    'x-device-auth': secondDevice.deviceId + '.' + secondDevice.secret,
    'content-type': 'application/json'
  };
  const secondCall = (path, options={}) => fixtureFetch(new URL(path,base),{headers:secondHeaders,...options});
  const contextState = await (await secondCall(role + '/cloud-context')).json();
  assert.ok(contextState.revision > 0);assert.equal(contextState.description,undefined,'other device may not read the reviewed summary');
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
  const fixtureBeforeMock = (await call('/fixture-state')).modelCalls;
  assert.equal(fixtureBeforeMock, 1);
  if (delegated) {
    assert.equal(deviceId,'fixture_device_001');
    await call('/api/autonomy/characters/test-role','PUT',{enabled:true});
    await second.setOffline(true);
    await call('/api/autonomy/characters/test-role/mock-contact','POST',{});
    await call('/fixture-tick');
    assert.equal(await secondPage.locator('#messages li').count(),1);
    await second.setOffline(false);
    await secondPage.getByText('这是一条免费的云端联系测试消息。', {exact:true}).waitFor();
    await secondPage.reload();
    await secondPage.getByText('这是一条免费的云端联系测试消息。',{exact:true}).waitFor();
    assert.equal(await secondPage.getByText('这是一条免费的云端联系测试消息。', {exact:true}).count(),1);
    assert.equal(await secondPage.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_test-role')).filter(x=>x.text==='这是一条免费的云端联系测试消息。').length),1);
    // The second device is same-account inbox sync, not a second WebPush target.
  } else {
    const disabled=await fixtureFetch(new URL('/api/autonomy/characters/test-role/mock-contact',base),{method:'POST',headers:{origin:base.origin,authorization:'Bearer '+'x'.repeat(48),'x-mao-account-context':'MAO-CLOUDROLE0001','x-device-auth':deviceId+'.'+secret,'content-type':'application/json'},body:'{}'});
    assert.equal(disabled.status,403,'local worker may not run QA diagnostic');
  }

  assert.equal((await call('/fixture-state')).modelCalls, fixtureBeforeMock, 'fixed diagnostic must not call even the synthetic model');
  const peer = await createContext();
  await peer.addCookies([{ name:'MAO_SESSION',value:'y'.repeat(48),url:base.origin }]);
  const peerPage = await peer.newPage();
  await peerPage.goto(inbox);
  await seedRolePage(peerPage);
  await peerPage.locator('#sync').click();
  await peerPage.getByText('云端消息已同步到正式聊天记录。').waitFor();
  assert.equal(await peerPage.locator('#messages li').count(),0);
  await peer.close();
  assert.equal((await secondCall('/api/devices/revoke',{method:'POST'})).status,200);
  assert.equal((await secondCall(role + '/outbound')).status,401);
  assert.equal((await call(role + '/cloud-context')).revision,contextState.revision);
  await second.close();
  // A saved DAILY consent is not an immediate model call. Advance only
  // the fixture's due timestamp, close the actual browser page, tick real
  // scheduler and prove exactly one durable daily outbox + push acceptance.
  // The earlier free test is still pending on the first device; consume it
  // before re-subscribing, rather than confusing its delivery with daily push.
  if (delegated) { await page.locator('#sync').click();await page.getByText('这是一条免费的云端联系测试消息。',{exact:true}).waitFor(); }
  const dailyInbox=new URL('/chat/chat/cloud-inbox.html?id=test-role-daily',base).href;
  await page.goto(dailyInbox);
  await call('/api/autonomy/characters/test-role-daily','PUT',{enabled:true});
  await page.getByRole('button',{name:'带入本机人设草稿'}).click();
  assert.equal(await page.locator('[name=description]').inputValue(),'Reviewed fictional daily guide');
  await page.locator('[name=start]').fill(hour(-2));await page.locator('[name=end]').fill(hour(2));
  await page.locator('[name=autoDaily]').check();
  await page.getByRole('button',{name:'仅保存授权'}).click();
  await page.getByText('后台授权已保存，将按角色作息运行。').waitFor();
  assert.equal((await call('/fixture-state')).modelCalls,1);
  assert.equal((await call('/api/characters/test-role-daily/cloud-context')).autoDaily,true);
  await page.close();assert.equal(context.pages().length,0);
  await call('/fixture-age');await call('/fixture-daily-due');
  await call('/api/push/subscriptions','POST',{subscription:{endpoint:'https://push.example.com/fixture',keys:{p256dh:await raw(browserKey.publicKey),auth:Buffer.alloc(16,2).toString('base64url')}}});
  await call('/fixture-tick');await call('/fixture-tick');
  const daily=(await call('/api/characters/test-role-daily/outbound')).messages;assert.equal(daily.length,1);assert.ok(daily[0].lifecycle.pushAcceptedAt);push.assertNoPendingInterceptors();
  assert.equal((await call('/fixture-state')).modelCalls,2);
  page=await context.newPage();await page.goto(dailyInbox);await page.getByText('Synthetic cloud greeting',{exact:true}).waitFor();
  await page.locator('#disable').click();await page.getByText('已关闭该角色的云端生成。').waitFor();
  assert.equal((await call('/api/characters/test-role-daily/cloud-context')).autoDaily,false);
  await call('/fixture-age');await call('/fixture-daily-due');await call('/fixture-tick');assert.equal((await call('/fixture-state')).modelCalls,2);
  if (delegated) {
    const initialized = await call('/fixture-state');
    assert.equal(initialized.modelCalls, 2);
    assert.deepEqual(initialized.socialTables, [], 'delegated Worker must not install authority social tables');
    const consent = await fixtureFetch(new URL('/api/push/social-consent',base), {
      method:'PUT',headers:{...secondHeaders,'x-device-auth':deviceId+'.'+secret},
      body:JSON.stringify({enabled:false})
    });
    assert.equal(consent.status,503);
    assert.equal((await consent.json()).error.code,'SOCIAL_PUSH_NOT_ENABLED');
    await call('/fixture-age');
    await page.goto(new URL('/chat/chat/cloud-inbox.html?id=test-role-revoked', base).href);
    await call('/api/autonomy/characters/test-role-revoked','PUT',{enabled:true});
    await page.locator('[name=description]').fill('Another fictional guide');
    await page.locator('[name=start]').fill(hour(-2));
    await page.locator('[name=end]').fill(hour(2));
    await page.getByRole('button',{name:'开启并安排一条问候'}).click();
    await page.getByText('问候已排队。你可以关闭网页。').waitFor({ timeout: 12000 });
    await page.close();
    assert.equal(context.pages().length,0);
    await call('/fixture-revoke');
    await call('/fixture-tick');
    const state=await call('/fixture-state');
    assert.equal(state.modelCalls,2,'central revocation must prevent another model invocation');
    assert.ok(state.tasks.some(task=>task.character_id==='test-role-revoked'&&task.status==='failed'),
      'revoked central session must be rejected even while the preview mirror remains active');
    const denied=await fixtureFetch(new URL(role+'/outbound',base),{
      headers:{authorization:'Bearer '+'x'.repeat(48),'x-mao-account-context':'MAO-CLOUDROLE0001',
        'x-device-auth':deviceId+'.'+secret}
    });
    assert.equal(denied.status,401);
  }
  console.log((apple?'WebKit ':'Chromium ')+(delegated?'Delegated two-Worker ':'Local ')+'Workerd one-shot and opted-in daily contacts generated only with consent, persisted in R21, verified push acceptance and stopped duplicate/central-revoked sends.');
} finally {
  await browser?.close();
  await mf.dispose();
  await push.close();
}
