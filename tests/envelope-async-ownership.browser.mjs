import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'playwright';

const base = process.env.WB_BASE || 'http://127.0.0.1:8899';
const account = 'MAO-FOUNDER000001';
const letter = {id: 'original', title: 'Fixture', content: 'Original text', direction: 'sent'};
const mailbox = {version: 1, letters: [letter], drafts: [], preferredEnvelopeColor: '#F0EADF'};

test('real letter page checks saved role sources and preserves delayed-reply ownership', async t => {
  const browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH || undefined});
  t.after(() => browser.close());
  for (const scenario of ['unchanged', 'account', 'role', 'edit', 'delete', 'inbox-stay', 'inbox-compose', 'reply-compose', 'inbox-return', 'reply-browse', 'inbox-filter', 'inbox-picker', 'sources-off', 'legacy-sources-off', 'memory-revoked', 'mount-revoked', 'persona-revised', 'isolated-account', 'dispatch-revoked']) {
    await t.test(scenario, async () => {
      const accountId = scenario === 'isolated-account' ? 'MAO-MEMBER00000001' : account;
      const accountRole = scenario === 'isolated-account' ? 'user' : 'super_admin';
      const page = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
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
            json: {ok: true, account: {id: accountId, role: accountRole, status: 'active'}}
          });
          if (url.origin !== base) return route.abort();
          if (url.pathname !== '/envelope/envelope.html') return route.continue();
          const source = await route.fetch();
          const html = (await source.text()).replace(/<head[^>]*>/i, head => head +
            '<meta name="mao-account-id" content="' + accountId + '">' +
            '<meta name="mao-account-role" content="' + accountRole + '">' +
            '<script src="/shared/js/mao-account-scope.js"></script>');
          return route.fulfill({response: source, body: html});
        });
        await page.addInitScript(({mailbox, accountId, accountRole, scenario}) => {
          const prefix = accountRole === 'user' ? '__mao_account_v1__' + accountId + '__' : '';
          const seed = (key, value) => localStorage.setItem(prefix + key, JSON.stringify(value));
          if (prefix) {
            localStorage.setItem('ai_custom_characters', JSON.stringify([{id: 'a', name: 'FOUNDER_PERSONA'}]));
            localStorage.setItem('chat_memories_a', JSON.stringify([{content: 'FOUNDER_MEMORY'}]));
          }
          seed('ai_custom_characters', [
            {id: 'a', name: 'Role A', persona: 'PERSONA_A', tone: 'TONE_A', worldBookIds: ['mounted', 'disabled', 'foreign']},
            {id: 'b', name: 'Role B', persona: 'PERSONA_B', worldBookIds: ['unmounted']}
          ]);
          seed('phone_worldbooks', [
            {id: 'mounted', title: 'Mounted fixtures', entries: [
              {name: 'Always', content: 'LORE_ALWAYS', injectMode: 'always'},
              {name: 'Keyword', content: 'LORE_REPLY_TOPIC', injectMode: 'keyword', keywords: ['Original text']},
              {name: 'Wrong keyword', content: 'LORE_UNMATCHED', injectMode: 'keyword', keywords: ['unrelated']},
              {name: 'Disabled', content: 'LORE_DISABLED_ENTRY', enabled: false},
              {name: 'Private owner', content: 'LORE_FOREIGN_ENTRY', accountId: 'another'},
              {name: 'Probability', content: 'LORE_PROBABILITY', injectMode: 'probability', probability: 100},
              {name: 'Probability off', content: 'LORE_ZERO_PROBABILITY', injectMode: 'probability', probability: 0}
            ]},
            {id: 'unmounted', title: 'Unattached', content: 'LORE_UNMOUNTED', scope: 'global'},
            {id: 'disabled', title: 'Disabled', content: 'LORE_DISABLED_BOOK', enabled: false},
            {id: 'foreign', title: 'Different account', accountId: 'other', content: 'LORE_FOREIGN_BOOK'}
          ]);
          seed('chat_memories_a', [
            {content: 'MEM_FIXED', sourceRoleId: 'a', status: 'fixed', category: 'key', accountId},
            {content: 'MEM_CONFIRMED', sourceRoleId: 'a', status: 'confirmed'},
            {content: 'MEM_LEGACY'},
            {content: 'MEM_PENDING', sourceRoleId: 'a', status: 'pending'},
            {content: 'MEM_QUARANTINED', status: 'fixed', quarantined: true},
            {content: 'MEM_PRIVATE_GROUP', type: 'group_private'},
            {content: 'MEM_OTHER_ROLE', sourceRoleId: 'b'},
            {content: 'MEM_WRONG_ACCOUNT', sourceRoleId: 'a', ownerAccountId: 'other'}
          ]);
          seed('chat_memories_b', [{content: 'MEM_OTHER_STORE', sourceRoleId: 'b'}]);
          seed('chat_history_a', [{role: 'user', content: 'DO_NOT_SEND_CHAT_ARCHIVE'}]);
          seed('phone_data_v2', {a: {letters: mailbox}});
          if (scenario === 'sources-off' || scenario === 'legacy-sources-off') {
            seed('system-terminal-role-depth-preview', {depth: '4', mode: 'balanced', sources: ['persona'],
              ...(scenario === 'sources-off' ? {version: 1} : {})});
          }
          seed('api_settings', {apiKey: 'fixture', model: 'fixture', baseUrl: 'https://model.invalid/v1'});
        }, {mailbox, accountId, accountRole, scenario});
        await page.goto(base + '/envelope/envelope.html?id=a');
        await page.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready);
        const fromInbox = scenario.startsWith('inbox-') || scenario === 'isolated-account';
        if (!fromInbox) await page.locator('[data-letter-id="original"]').click();
        const trigger = fromInbox ? '#homeNew' : '#askReplyButton';
        if (scenario === 'dispatch-revoked') {
          await page.evaluate(() => {
            const complete = PhoneAPI.complete;
            PhoneAPI.complete = function(options) {
              localStorage.setItem('chat_worldbooks_a', '[]');
              return complete(options);
            };
          });
        }
        await page.locator(trigger).evaluate(button => button.click());
        if (scenario === 'dispatch-revoked') {
          await page.waitForFunction(selector => !document.querySelector(selector).disabled, trigger);
          assert.match(await page.locator('#toast').textContent(), /请求授权已变化/);
          assert.equal(await Promise.race([request.promise, new Promise(resolve => setTimeout(resolve, 150, null))]), null);
          assert.equal(await page.evaluate(() => PhoneStorage.getData('a','letters').letters.length), 1);
          return;
        }
        const body = await Promise.race([request.promise, page.waitForTimeout(5000).then(() => null)]);
        assert.ok(body?.messages.some(message => message.content.includes(fromInbox ? '主动写一封' : 'Original text')));
        const system = body.messages[0].content;
        const allowed = !['sources-off', 'legacy-sources-off'].includes(scenario);
        for (const marker of ['PERSONA_A', 'TONE_A', 'Role A']) assert.ok(system.includes(marker), marker);
        for (const marker of ['LORE_ALWAYS', 'LORE_PROBABILITY', 'MEM_FIXED', 'MEM_CONFIRMED', 'MEM_LEGACY'])
          assert.equal(system.includes(marker), allowed, marker);
        assert.equal(system.includes('LORE_REPLY_TOPIC'), allowed && !fromInbox);
        for (const marker of ['PERSONA_B', 'LORE_UNMATCHED', 'LORE_UNMOUNTED', 'LORE_DISABLED_ENTRY',
          'LORE_DISABLED_BOOK', 'LORE_FOREIGN_BOOK', 'LORE_FOREIGN_ENTRY', 'LORE_ZERO_PROBABILITY', 'MEM_PENDING',
          'MEM_QUARANTINED', 'MEM_PRIVATE_GROUP', 'MEM_OTHER_ROLE', 'MEM_OTHER_STORE', 'MEM_WRONG_ACCOUNT',
          'FOUNDER_PERSONA', 'FOUNDER_MEMORY', 'DO_NOT_SEND_CHAT_ARCHIVE']) {
          assert.ok(!JSON.stringify(body.messages).includes(marker), marker);
        }
        if (scenario === 'reply-compose' || scenario === 'reply-browse') await page.locator('#detailBack').click();
        if (scenario === 'inbox-compose' || scenario === 'reply-compose' || scenario === 'inbox-return') {
          await page.locator('#writeButton').click();
          if (scenario === 'inbox-return') await page.locator('#composeBack').click();
          else await page.locator('#letterContent').fill('Unsaved user draft');
        } else if (scenario === 'inbox-filter') {
          await page.locator('[data-filter="sent"]').click();
        } else if (scenario === 'inbox-picker') {
          await page.locator('#rolePickerButton').click();
        }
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
        if (scenario === 'memory-revoked') {
          await page.evaluate(() => localStorage.setItem('system-terminal-role-depth-preview',
            JSON.stringify({version: 1, depth: '4', mode: 'balanced', sources: ['persona', 'worldbook']})));
        } else if (scenario === 'mount-revoked') {
          await page.evaluate(() => localStorage.setItem('chat_worldbooks_a', '[]'));
        } else if (scenario === 'persona-revised') {
          await page.evaluate(() => {
            const roles = PhoneStorage.getCharacters();
            roles[0].persona = 'UPDATED_PERSONA';
            PhoneStorage.saveCharacters(roles);
          });
        }
        response.resolve();
        await page.waitForFunction(selector => !document.querySelector(selector).disabled, trigger);
        const stored = await page.evaluate(() => ({
          a: PhoneStorage.getData('a', 'letters'),
          b: PhoneStorage.getData('b', 'letters')
        }));
        assert.equal(stored.a.letters.filter(item => item.generated).length, ['edit', 'delete', 'role', 'account', 'memory-revoked', 'mount-revoked', 'persona-revised'].includes(scenario) ? 0 : 1);
        assert.equal(stored.a.letters.find(item => item.id === 'original')?.content,
          scenario === 'delete' ? undefined : scenario === 'edit' ? 'Changed elsewhere' : 'Original text');
        assert.ok(!stored.b?.letters?.length);
        const generated = stored.a.letters.find(item => item.generated);
        if (generated) {
          assert.equal(generated.sender, 'Role A');
          assert.equal(generated.replyTo, fromInbox ? undefined : 'original');
        }
        if (scenario === 'unchanged' || scenario === 'inbox-stay') {
          assert.equal(await page.locator('#detailView').isVisible(), true);
          assert.notEqual(await page.locator('#paperTitle').textContent(), 'Fixture');
        } else if (scenario.endsWith('-compose')) {
          assert.equal(await page.locator('#composeView').isVisible(), true);
          assert.equal(await page.locator('#letterContent').inputValue(), 'Unsaved user draft');
          assert.equal(stored.a.drafts.length, 0);
          await page.locator('#composeBack').click();
          const saved = await page.evaluate(() => PhoneStorage.getData('a', 'letters'));
          assert.equal(saved.drafts[0].content, 'Unsaved user draft');
          assert.equal(saved.letters.filter(item => item.generated && item.content === 'Fixture reply').length, 1);
        } else if (['inbox-return', 'reply-browse', 'inbox-filter', 'inbox-picker'].includes(scenario)) {
          assert.equal(await page.locator('#homeView').isVisible(), true);
          assert.equal(await page.locator('[data-filter].active').getAttribute('data-filter'),
            scenario === 'inbox-filter' ? 'sent' : 'all');
          if (scenario === 'inbox-picker') assert.equal(await page.locator('#rolePickerPanel').isVisible(), true);
        }
      } finally {
        await page.close();
      }
    });
  }
});
