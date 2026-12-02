import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'playwright';

const base = process.env.WB_BASE || 'http://127.0.0.1:8899';
const account = 'MAO-FOUNDER000001';
const modules = ['phone_storage', 'role-worldbook-bindings', 'phone_api',
  'phone_context', 'phone_apps', 'phone_engine'];

test('each registered app and whole-phone refresh use the real request gate', async t => {
  const browser = await chromium.launch({headless: true});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const requests = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === 'https://model.invalid') {
      requests.push(route.request().postDataJSON());
      return route.fulfill({json: {choices: [{message: {content: '{"items":[]}'}}]}});
    }
    if (url.origin !== base) return route.abort();
    if (url.pathname === '/api/accounts/me') return route.fulfill({
      json: {ok: true, account: {id: account, role: 'super_admin', status: 'active'}}
    });
    if (url.pathname !== '/app-transport-fixture.html') return route.continue();
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<meta name="mao-account-id" content="' + account + '">' +
        '<meta name="mao-account-role" content="super_admin">' +
        '<script src="/shared/js/mao-account-scope.js"></script>' +
        modules.map(name => '<script src="/shared/js/phone/' + name + '.js"></script>').join('')
    });
  });
  await page.addInitScript(() => {
    localStorage.setItem('ai_custom_characters', JSON.stringify([{id: 'a', name: 'Fixture role', persona: 'Persona'}]));
    localStorage.setItem('phone_current_contact', 'a');
    localStorage.setItem('phone_worldbooks', '[]');
    localStorage.setItem('api_settings', JSON.stringify({
      model: 'fixture', apiKey: 'fixture', baseUrl: 'https://model.invalid/v1'
    }));
  });
  await page.goto(base + '/app-transport-fixture.html');
  const apps = await page.evaluate(async () => {
    const apps = PhoneApps.list().map(({id, jsonSchema}) => ({id, jsonSchema}));
    for (const {id} of apps) await PhoneEngine.refreshApp({contactId: 'a', appId: id});
    await PhoneEngine.refreshAll({contactId: 'a'});
    return apps;
  });
  assert.ok(apps.length > 0);
  t.diagnostic('Apps covered: ' + apps.map(app => app.id).join(', '));
  assert.equal(requests.length, apps.length + 1);
  for (const [index, app] of apps.entries()) {
    assert.ok(requests[index].messages.at(-1).content.includes(app.jsonSchema), app.id);
    assert.ok(requests.at(-1).messages.at(-1).content.includes(app.jsonSchema), app.id);
  }
  for (const body of requests) {
    assert.equal(body.stream, false);
    assert.match(body.messages.at(-1).content, /Fixture role/);
    assert.ok(body.messages.reduce((count, message) =>
      count + Array.from(message.role + message.content).length, 0) <= 24000);
  }
});

test('companion pages resolve duplicate display names by stable role ID', async t => {
  const browser = await chromium.launch({headless: true});
  t.after(() => browser.close());
  for (const pageName of ['live', 'rituals']) {
    await t.test(pageName, async () => {
      const page = await browser.newPage();
      try {
        let received;
        await page.addInitScript(() => {
          localStorage.setItem('ai_custom_characters', JSON.stringify([
            {id:'a',name:'同名',persona:'OTHER_ROLE_PERSONA'},
            {id:'b',name:'同名',persona:'SELECTED_ROLE_PERSONA',worldBookIds:['b-book']}
          ]));
          localStorage.setItem('phone_current_contact', 'b');
          localStorage.setItem('phone_worldbooks', JSON.stringify([
            {id:'b-book',title:'Selected book',content:'SELECTED_ROLE_LORE'}
          ]));
          localStorage.setItem('api_settings', JSON.stringify({
            model:'fixture',apiKey:'fixture',baseUrl:'https://model.invalid/v1'
          }));
        });
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.origin === 'https://model.invalid') {
            received = route.request().postDataJSON();
            return route.fulfill({json:{choices:[{message:{content:'Synthetic reply'}}]}});
          }
          if (url.origin !== base) return route.abort();
          if (url.pathname === '/api/accounts/me') return route.fulfill({
            json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}
          });
          if (url.pathname !== '/companion/' + pageName + '.html') return route.continue();
          const source = await route.fetch();
          const head = '<head><meta name="mao-account-id" content="' + account + '">' +
            '<meta name="mao-account-role" content="super_admin">' +
            '<script src="/shared/js/mao-account-scope.js"></script>';
          return route.fulfill({response:source,body:(await source.text()).replace('<head>',head)});
        });
        await page.goto(base + '/companion/' + pageName + '.html');
        await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready);
        if (pageName === 'rituals') await page.locator('#replyRole').selectOption('b');
        const response = page.waitForResponse('https://model.invalid/v1/chat/completions');
        if (pageName === 'rituals') {
          await page.locator('#askRoleBtn').evaluate(button => button.click());
        } else {
          await page.locator('#messageInput').fill('Synthetic message');
          await page.locator('#commentForm').evaluate(form => form.requestSubmit());
        }
        await response;
        const system = received.messages.find(message => message.role === 'system').content;
        assert.match(system,/SELECTED_ROLE_PERSONA/);
        assert.match(system,/SELECTED_ROLE_LORE/);
        assert.doesNotMatch(system,/OTHER_ROLE_PERSONA/);
      } finally {
        await page.close();
      }
    });
  }
});
