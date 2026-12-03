import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'playwright';

const base = process.env.WB_BASE || 'http://127.0.0.1:8899';
const account = 'MAO-FOUNDER000001';
const letter = {id: 'original', title: 'Fixture', content: 'Original text', direction: 'sent'};
const mailbox = {version: 1, letters: [letter], drafts: [], preferredEnvelopeColor: '#F0EADF'};

test('real letter page discards delayed replies when their owner or source changes', async t => {
  const browser = await chromium.launch({headless: true});
  t.after(() => browser.close());
  for (const scenario of ['unchanged', 'account', 'role', 'edit', 'delete']) {
    await t.test(scenario, async () => {
      const page = await browser.newPage();
      try {
        const request = Promise.withResolvers();
        const response = Promise.withResolvers();
        await page.route('**/*', async route => {
          const url = new URL(route.request().url());
          if (url.pathname.endsWith('/chat/completions')) {
            request.resolve(route.request().postDataJSON());
            await response.promise;
            return route.fulfill({json: {choices: [{message: {content: 'Fixture reply'}}]}});
          }
          if (url.pathname === '/api/accounts/me') return route.fulfill({
            json: {ok: true, account: {id: account, role: 'super_admin', status: 'active'}}
          });
          if (url.origin !== base) return route.abort();
          if (url.pathname !== '/envelope/envelope.html') return route.continue();
          const source = await route.fetch();
          const html = (await source.text()).replace(/<head[^>]*>/i, head => head +
            '<meta name="mao-account-id" content="' + account + '">' +
            '<meta name="mao-account-role" content="super_admin">' +
            '<script src="/shared/js/mao-account-scope.js"></script>');
          return route.fulfill({response: source, body: html});
        });
        await page.addInitScript(({mailbox}) => {
          localStorage.setItem('ai_custom_characters', JSON.stringify([
            {id: 'a', name: 'Role A', persona: 'Persona A'},
            {id: 'b', name: 'Role B', persona: 'Persona B'}
          ]));
          localStorage.setItem('phone_worldbooks', '[]');
          localStorage.setItem('phone_data_v2', JSON.stringify({a: {letters: mailbox}}));
          localStorage.setItem('api_settings', JSON.stringify({
            apiKey: 'fixture', model: 'fixture', baseUrl: 'https://model.invalid/v1'
          }));
        }, {mailbox});
        await page.goto(base + '/envelope/envelope.html?id=a');
        await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready);
        await page.locator('[data-letter-id="original"]').click();
        await page.locator('#askReplyButton').evaluate(button => button.click());
        const body = await Promise.race([request.promise, page.waitForTimeout(5000).then(() => null)]);
        assert.ok(body?.messages.some(message => message.content.includes('Original text')));
        if (scenario === 'role') {
          await page.locator('#detailBack').evaluate(button => button.click());
          await page.locator('#rolePickerButton').click();
          await page.locator('#roleOptions [data-role-id="b"]').click();
        } else if (scenario === 'account') {
          await page.evaluate(() => {
            document.querySelector('meta[name="mao-account-id"]').content = 'synthetic-other';
          });
        } else if (scenario === 'edit' || scenario === 'delete') {
          await page.evaluate(scenario => {
            const value = PhoneStorage.getData('a', 'letters');
            if (scenario === 'edit') value.letters[0].content = 'Changed elsewhere';
            else value.letters = [];
            PhoneStorage.setData('a', 'letters', value);
          }, scenario);
        }
        response.resolve();
        await page.waitForFunction(() => !document.getElementById('askReplyButton').disabled);
        const stored = await page.evaluate(() => ({
          a: PhoneStorage.getData('a', 'letters'),
          b: PhoneStorage.getData('b', 'letters')
        }));
        assert.equal(stored.a.letters.filter(item => item.generated).length, scenario === 'unchanged' ? 1 : 0);
        assert.equal(stored.a.letters.find(item => item.id === 'original')?.content,
          scenario === 'delete' ? undefined : scenario === 'edit' ? 'Changed elsewhere' : 'Original text');
        assert.ok(!stored.b?.letters?.length);
      } finally {
        await page.close();
      }
    });
  }
});
