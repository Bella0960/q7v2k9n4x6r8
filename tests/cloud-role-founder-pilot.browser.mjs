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
}).reply(201, '').times(1);
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const browserKey = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const raw = async key => Buffer.from(await crypto.subtle.exportKey('raw', key)).toString('base64url');
const delegated = true;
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
    FIXTURE_PILOT:'true',MAO_CLOUD_ROLE_QA_PILOT:'true',MAO_CLOUD_ROLE_EXECUTOR: 'false', MAO_CLOUD_ROLE_MODEL: '@cf/ibm-granite/granite-4.0-h-micro', MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED:'true',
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
        MAO_IDENTITY_AUTHORITY_MODE:'existing_worker',MAO_QA_AUTHORITY_WORKER:'maomao-identity-core',MAO_IDENTITY_CANONICAL_ADMIN_REQUIRED:'true',MAO_EXPECTED_FOUNDER_ID:'MAO-CLOUDROLE0001', MAO_BACKGROUND_IDENTITY_SECRET:bridgeSecret,
        MAO_SOCIAL_ENABLED:'true', MAO_SOCIAL_E2EE_ENABLED:'true' }
    },
    {
      name:'fixture-identity', modules:workerOptions.modules, modulesRoot:workerOptions.modulesRoot,
      modulesRules:workerOptions.modulesRules, scriptPath:workerOptions.scriptPath,
      compatibilityDate:workerOptions.compatibilityDate, compatibilityFlags:workerOptions.compatibilityFlags,
      durableObjects:workerOptions.durableObjects,
      bindings:{ FIXTURE_PILOT:'true',MAO_BACKGROUND_IDENTITY_ISSUER:'true', MAO_BACKGROUND_IDENTITY_SECRET:bridgeSecret }
    }
  ]
} : workerOptions);
let browser;
try {
  const base = await mf.ready;
  const role = '/api/characters/test-role';
  let deviceId='fixture_device_001';
  let secret='s'.repeat(40);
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
  browser = await (apple?webkit.launch({executablePath:process.env.WEBKIT_PATH||undefined}):chromium.launch({ executablePath: process.env.CHROMIUM_PATH||process.env.MAO_SOCIAL_CHROMIUM || undefined, args: ['--no-sandbox'] }));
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
  await page.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
  await page.evaluate(()=>localStorage.setItem('cloud_device_v1',JSON.stringify({deviceId:'fixture_device_001',secret:'s'.repeat(40),label:'Fixture device',createdAt:Date.now()})));
  await seedRolePage(page);
  await call('/api/devices/register','POST',{deviceId,secret});
  await call('/api/autonomy/global','PUT',{enabled:true});
  await call('/api/autonomy/characters/test-role','PUT',{enabled:true});
  await call('/api/push/subscriptions','POST',{subscription:{endpoint:'https://push.example.com/fixture',keys:{p256dh:await raw(browserKey.publicKey),auth:Buffer.alloc(16,2).toString('base64url')}}});
  await page.reload();
  await page.getByRole('button',{name:'填入单次测试简介'}).waitFor({timeout:15000});
  assert.equal(await page.locator('[name=autoDaily]').isDisabled(),true);
  assert.equal(await page.locator('[name=autoDaily]').isChecked(),false);
  await page.getByRole('button',{name:'填入单次测试简介'}).click();
  assert.equal(await page.locator('[name=description]').inputValue(),'Synthetic QA fictional role: a friendly fictional librarian who says one short neutral greeting.');
  const hour=(offset)=>new Date(Date.now()+offset*3600000).toISOString().slice(11,16);
  await page.locator('[name=start]').fill(hour(-2));await page.locator('[name=end]').fill(hour(2));
  await page.getByRole('button',{name:'开启并安排一条问候'}).click();
  await page.getByText('问候已排队。你可以关闭网页。').waitFor({timeout:15000}).catch(async e=>{console.error('PILOT_QUEUE',await page.locator('#status').textContent());throw e;});
  await page.close();assert.equal(context.pages().length,0);
  await call('/fixture-tick');await call('/fixture-tick');
  const {messages}=await call(role+'/outbound');assert.equal(messages.length,1);assert.equal(messages[0].payload.text,'Synthetic cloud greeting');assert.ok(messages[0].lifecycle.pushAcceptedAt);
  const state=await call('/fixture-state');assert.equal(state.modelCalls,1);
  const readiness=await call('/api/autonomy/readiness');assert.equal(readiness.qaPilotUsed,true);assert.equal(readiness.cloudRoleGenerationConfigured,false);
  page=await context.newPage();page.on('pageerror',e=>console.error('PAGE ERROR',e.message));
  await page.goto(new URL('/chat/v21/r21.html?chat=test-role&name=Test%20Guide&type=role&account=MAO-CLOUDROLE0001',base).href);
  await page.getByText('Synthetic cloud greeting',{exact:true}).waitFor({timeout:18000});
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_test-role')).filter(x=>x.source==='cloud_autonomous').length),1);
  await page.goto(inbox);await page.getByText('Synthetic cloud greeting',{exact:true}).waitFor();
  await page.reload();await page.getByText('Synthetic cloud greeting',{exact:true}).waitFor();assert.equal(await page.locator('#messages li').count(),1);
  await context.close();console.log(apple?'WebKit':'Chromium','founder pilot actual two-Worker browser close + one model call + simulated push provider acceptance + one real chat persist PASS');
} finally {await browser?.close();await mf.dispose();await push.close();}
