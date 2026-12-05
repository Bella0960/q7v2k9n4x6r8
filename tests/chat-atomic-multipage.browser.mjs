import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const source = fs.readFileSync(new URL('../shared/js/phone/chat-history-atomic.js', import.meta.url), 'utf8');
const repo = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const testAccount = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/accounts/me') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, account: testAccount }));
    return;
  }
  if (url.pathname === '/v1/chat/completions') {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'checkpoint fixture text' } }] }) + '\n\n');
    const timer = setTimeout(() => res.end('data: [DONE]\n\n'), 10000);
    res.on('close', () => clearTimeout(timer));
    return;
  }
  const file = path.resolve(repo, '.' + url.pathname);
  if (file.startsWith(repo + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html' });
    if (url.pathname === '/chat/chat/chat-detail.html') {
      const accountTags = `<meta name="mao-account-id" content="${testAccount.id}">` +
        `<meta name="mao-account-role" content="${testAccount.role}">` +
        '<script src="/shared/js/mao-account-scope.js"></script>';
      res.end(fs.readFileSync(file, 'utf8').replace(/<head[^>]*>/i, head => head + accountTags));
      return;
    }
    res.end(fs.readFileSync(file));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><html><head></head><body>atomic acceptance</body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  headless: true
});
const context = await browser.newContext();
const a = await context.newPage();
const b = await context.newPage();
const root = 'http://127.0.0.1:' + server.address().port;
let passed = 0;
async function scenario(name, run) {
  // Each fixture starts with new documents, including a fresh coordinator after
  // intentionally uncertain writes. Product code requires that refresh too.
  await Promise.all([a.goto(root), b.goto(root)]);
  await a.evaluate(() => localStorage.clear());
  await a.waitForTimeout(30);
  for (const page of [a, b]) await page.addScriptTag({ content: source });
  await run();
  passed++;
  console.log('PASS', name);
}
const init = (page, role = 'a') => page.evaluate(role => ChatHistoryAtomic.initializeIfAbsent(role, []), role);
const append = (page, mid, text = mid, role = 'a') =>
  page.evaluate(({ role, mid, text }) => ChatHistoryAtomic.appendIf(role, { mid, text }), { role, mid, text });
const history = async (role = 'a') => {
  // Storage events are delivered asynchronously to observing tabs. Inspect the
  // settled disk view, independently of the writer's operation result.
  await a.waitForTimeout(30);
  return a.evaluate(role => JSON.parse(localStorage.getItem('chat_history_' + role)), role);
};
const replace = (page, expected, next) => page.evaluate(({ expected, next }) =>
  ChatHistoryAtomic.replaceIfUnchanged('a', expected, next), { expected, next });
try {
  await scenario('simultaneous distinct appends', async () => {
    await init(a);
    const results = await Promise.all([append(a, 'one'), append(b, 'two')]);
    assert.ok(results.every(x => x.ok));
    assert.equal((await history()).length, 2);
  });
  for (const operation of ['edit', 'delete', 'clear', 'payment status']) {
    await scenario('append races with ' + operation, async () => {
      await init(a); await append(a, 'original');
      const expected = await history();
      const next = operation === 'edit' ? [{ mid: 'original', text: 'edited' }]
        : operation === 'payment status' ? [{ mid: 'original', text: 'original', status: 'received' }] : [];
      const [sent, changed] = await Promise.all([append(a, 'new'), replace(b, expected, next)]);
      assert.ok(sent.ok);
      const found = await history();
      assert.ok(found.some(x => x.mid === 'new'), JSON.stringify({operation,sent,changed,found}));
      assert.equal(found.some(x => x.mid === 'original'),
        changed.ok ? next.length > 0 : true);
      if (!changed.ok) assert.equal(changed.error.code, 'CONFLICT');
    });
  }
  await scenario('same mid identical content is idempotent', async () => {
    await init(a);
    assert.ok((await Promise.all([append(a, 'same'), append(b, 'same')])).every(x => x.ok));
    assert.equal((await history()).length, 1);
  });
  await scenario('same mid different content rejected', async () => {
    await init(a); await append(a, 'same', 'first');
    assert.equal((await append(b, 'same', 'second')).error.code, 'CONFLICT');
    assert.equal((await history())[0].text, 'first');
  });
  await scenario('batch image append preserves concurrent text', async () => {
    await init(a);
    const [batch, text] = await Promise.all([
      a.evaluate(() => ChatHistoryAtomic.appendManyIf('a', [
        { mid: 'image1', type: 'image', assetId: 'fixture1' },
        { mid: 'image2', type: 'image', assetId: 'fixture2' }
      ])), append(b, 'text')
    ]);
    assert.ok(batch.ok && text.ok); assert.equal((await history()).length, 3);
  });
  await scenario('journey and online message share lock and stable stage mid', async () => {
    await init(a);
    const entry = { mid: 'journey:123:0', journeyId: '123', journeyStage: 0, mode: 'journey', text: 'fixture' };
    const results = await Promise.all([
      a.evaluate(entry => ChatHistoryAtomic.appendIf('a', entry), entry), append(b, 'online'),
      b.evaluate(entry => ChatHistoryAtomic.appendIf('a', entry), entry)
    ]);
    assert.ok(results.every(x => x.ok)); assert.equal((await history()).length, 2);
  });
  await scenario('legacy v2 initialization is locked and nondestructive', async () => {
    await a.evaluate(() => localStorage.setItem('phone_data_v2', JSON.stringify({ a: { chat: { history: [{ mid: 'legacy' }] } } })));
    const results = await Promise.all([init(a), init(b)]);
    assert.ok(results.every(x => x.ok)); assert.deepEqual(await history(), [{ mid: 'legacy' }]);
    assert.ok(await a.evaluate(() => localStorage.getItem('phone_data_v2')));
  });
  await scenario('role isolation', async () => {
    await init(a); await init(b, 'b'); await Promise.all([append(a, 'one'), append(b, 'two', 'two', 'b')]);
    assert.deepEqual((await history()).map(x => x.mid), ['one']);
    assert.deepEqual((await history('b')).map(x => x.mid), ['two']);
  });
  await scenario('lock unavailable fails closed', async () => {
    await init(a);
    const result = await b.evaluate(async () => {
      const locks = navigator.locks;
      Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
      try { return await ChatHistoryAtomic.appendIf('a', { mid: 'lost' }); }
      finally { Object.defineProperty(navigator, 'locks', { value: locks, configurable: true }); }
    });
    assert.equal(result.error.code, 'LOCK_UNAVAILABLE'); assert.deepEqual(await history(), []);
  });
  for (const mode of ['write', 'readback']) {
    await scenario(mode + ' failure reports uncertainty and preserves prior record', async () => {
      await init(a); await append(a, 'old');
      const result = await b.evaluate(async mode => {
        const proto = Storage.prototype;
        const get = proto.getItem, set = proto.setItem;
        let wrote = false;
        proto.setItem = function (key, value) {
          if (key === 'chat_history_a') {
            if (mode === 'write') throw new DOMException('fixture', 'QuotaExceededError');
            wrote = true;
            return;
          }
          return set.call(this, key, value);
        };
        proto.getItem = function (key) {
          if (key === 'chat_history_a' && wrote) throw new Error('fixture readback');
          return get.call(this, key);
        };
        try { return await ChatHistoryAtomic.appendIf('a', { mid: 'new' }); }
        finally { proto.getItem = get; proto.setItem = set; }
      }, mode);
      assert.equal(result.ok, false);
      assert.deepEqual((await history()).map(x => x.mid), ['old']);
      if (mode === 'readback') assert.equal(result.meta.writeMayHavePersisted, true);
    });
  }

  await scenario('25 consecutive cross-page append/edit races retain every committed message', async () => {
    await init(a);
    await append(a, 'original');
    for (let index = 0; index < 25; index++) {
      const expected = await history();
      const next = expected.map(message => message.mid === 'original' ? { ...message, text: 'edit-' + index } : message);
      const [sent, edited] = await Promise.all([append(a, 'stress-' + index), replace(b, expected, next)]);
      assert.ok(sent.ok);
      if (!edited.ok) assert.equal(edited.error.code, 'CONFLICT');
      const rows = await history();
      assert.equal(rows.length, index + 2);
      for (let prior = 0; prior <= index; prior++) assert.ok(rows.some(message => message.mid === 'stress-' + prior));
    }
  });
  await scenario('account identity mismatch refuses any write', async () => {
    const result = await b.evaluate(async () => {
      const meta = document.createElement('meta');
      meta.name = 'mao-account-id'; meta.content = 'MAO-ABCDEFGHIJKL';
      document.head.appendChild(meta);
      try { return await ChatHistoryAtomic.initializeIfAbsent('a', []); }
      finally { meta.remove(); }
    });
    assert.equal(result.error.code, 'ACCOUNT_SCOPE_UNAVAILABLE');
    assert.equal(await history(), null);
  });
  await scenario('two account storage adapters and lock scopes stay isolated', async () => {
    for (const [page, id] of [[a, 'ACCOUNT-A'], [b, 'ACCOUNT-B']]) {
      await page.evaluate(id => {
        const native = window.localStorage;
        window.__testNativeStorage = native;
        Object.defineProperty(window, 'localStorage', { configurable: true, value: {
          getItem: key => native.getItem(id + ':' + key),
          setItem: (key, value) => native.setItem(id + ':' + key, value)
        } });
        window.__MAO_ACCOUNT_SCOPE__ = { accountId: id, ready: true };
      }, id);
    }
    try {
      await Promise.all([init(a), init(b)]);
      assert.ok((await Promise.all([append(a, 'account-a'), append(b, 'account-b')])).every(x => x.ok));
      assert.deepEqual((await history()).map(x => x.mid), ['account-a']);
      const other = await b.evaluate(() => JSON.parse(localStorage.getItem('chat_history_a')));
      assert.deepEqual(other.map(x => x.mid), ['account-b']);
    } finally {
      for (const page of [a, b]) await page.evaluate(() => {
        Object.defineProperty(window, 'localStorage', { configurable: true, value: window.__testNativeStorage });
        delete window.__MAO_ACCOUNT_SCOPE__;
      });
    }
  });
  await scenario('real chat recovers legacy initialization and interrupted stream checkpoint', async () => {
    await a.evaluate(root => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: 'fixture', persona: 'fixture' }]));
      localStorage.setItem('api_settings', JSON.stringify({ apiKey: 'fixture', model: 'fixture', baseUrl: root + '/v1' }));
      localStorage.setItem('phone_data_v2', JSON.stringify({ 'role-a': { chat: { history: [{ mid: 'legacy', role: 'assistant', text: 'old fixture', time: 1 }] } } }));
    }, root);
    await a.bringToFront();
    await a.goto(root + '/chat/chat/chat-detail.html?id=role-a');
    await a.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_role-a') || '[]').some(x => x.mid === 'legacy'), null, { polling: 50 });
    await a.locator('#chat-input').fill('stream fixture');
    await a.locator('#chat-input').press('Enter');
    await a.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith('chat_stream_checkpoint_role-a:')), null, { polling: 50 });
    await a.goto(root + '/');
    await a.goto(root + '/chat/chat/chat-detail.html?id=role-a');
    await a.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_role-a') || '[]').some(x => x.text === 'checkpoint fixture text'), null, { polling: 50 });
    const rows = await a.evaluate(() => JSON.parse(localStorage.getItem('chat_history_role-a')));
    assert.equal(rows.filter(x => x.text === 'checkpoint fixture text').length, 1);
    assert.ok(rows.some(x => x.mid === 'legacy'));
    await a.reload();
    await a.waitForFunction(() => document.querySelector('#chat-input'), null, { polling: 50 });
    const again = await a.evaluate(() => JSON.parse(localStorage.getItem('chat_history_role-a')));
    assert.equal(again.filter(x => x.text === 'checkpoint fixture text').length, 1);
    await a.evaluate(() => {
      const rows = JSON.parse(localStorage.getItem('chat_history_role-a'));
      localStorage.setItem('chat_stream_checkpoint_role-a:abrupt', JSON.stringify({
        owner: 'terminated-document-fixture', recoverable: false, anchor: rows[rows.length - 1],
        message: { mid: 'abrupt', turnId: 'abrupt', role: 'assistant', text: 'abrupt fixture', time: 3 }
      }));
    });
    await a.reload();
    await a.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_role-a')).some(x => x.mid === 'abrupt'), null, { polling: 50 });
    const cleared = await a.evaluate(async () => {
      const previous = JSON.parse(localStorage.getItem('chat_history_role-a'));
      localStorage.setItem('chat_stream_checkpoint_role-a:discarded', JSON.stringify({
        recoverable: true, anchor: previous[previous.length - 1],
        message: { mid: 'discarded-stream', turnId: 'discarded-stream', role: 'assistant', text: 'must not resurrect', time: 2 }
      }));
      return ChatHistoryAtomic.replaceIfUnchanged('role-a', previous, []);
    });
    assert.ok(cleared.ok);
    await a.reload();
    await a.waitForFunction(() => localStorage.getItem('chat_stream_checkpoint_role-a:discarded') === null, null, { polling: 50 });
    assert.deepEqual(await a.evaluate(() => JSON.parse(localStorage.getItem('chat_history_role-a'))), []);

  });
  await scenario('real chat retry marker waits for the conversation lock', async () => {
    await a.evaluate(() => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: 'fixture' }]));
      localStorage.setItem('chat_history_role-a', JSON.stringify([
        { mid: 'pending', role: 'user', text: 'fixture message', time: 1 }
      ]));
    });
    await a.goto(root + '/chat/chat/chat-detail.html?id=role-a');
    await a.waitForFunction(() => typeof window._markUserSendFailed === 'function');
    await b.evaluate(account => new Promise(resolve => {
      navigator.locks.request('maomao:chat-history:' + encodeURIComponent(account) + ':role-a', () => new Promise(release => {
        window.releaseFixtureLock = release;
        resolve();
      }));
    }), testAccount.id);
    try {
      await a.evaluate(() => {
        const list = loadMessages();
        window.fixtureMarker = Promise.resolve(_markUserSendFailed(list, 'pending', 1, 'api-error'));
      });
      const persisted = await a.evaluate(() => JSON.parse(localStorage.getItem('chat_history_role-a'))[0]);
      assert.equal(persisted.sendFailed, undefined, 'the writer must wait for the shared Web Lock');
    } finally {
      await b.evaluate(() => window.releaseFixtureLock());
    }
    assert.equal(await a.evaluate(() => window.fixtureMarker), true);
    assert.equal(await a.evaluate(() => JSON.parse(localStorage.getItem('chat_history_role-a'))[0].sendFailed), true);
  });
  await scenario('account change during peer discovery never writes the new account', async () => {
    const result = await a.evaluate(async () => {
      const accountA = { accountId: 'ACCOUNT-A', ready: true };
      const accountB = { accountId: 'ACCOUNT-B', ready: true };
      const locks = navigator.locks;
      const query = locks.query.bind(locks);
      const nativeStorage = window.localStorage;
      const scope = () => window.__MAO_ACCOUNT_SCOPE__.accountId;
      window.__MAO_ACCOUNT_SCOPE__ = accountA;
      nativeStorage.setItem('ACCOUNT-A:chat_history_a', '[]');
      nativeStorage.setItem('ACCOUNT-B:chat_history_a', '[]');
      Object.defineProperty(window, 'localStorage', { configurable: true, value: {
        getItem(key) { return nativeStorage.getItem(scope() + ':' + key); },
        setItem(key, value) { nativeStorage.setItem(scope() + ':' + key, value); }
      } });
      locks.query = async () => {
        const state = await query();
        window.__MAO_ACCOUNT_SCOPE__ = accountB;
        return state;
      };
      try {
        const saved = await ChatHistoryAtomic.appendIf('a', { mid: 'account-a-message' });
        return { saved, historyA: nativeStorage.getItem('ACCOUNT-A:chat_history_a'),
          historyB: nativeStorage.getItem('ACCOUNT-B:chat_history_a') };
      } finally {
        delete locks.query;
        delete window.localStorage;
        delete window.__MAO_ACCOUNT_SCOPE__;
      }
    });
    assert.equal(result.saved.error?.code, 'ACCOUNT_SCOPE_UNAVAILABLE');
    assert.equal(result.historyA, '[]');
    assert.equal(result.historyB, '[]');
  });
  await scenario('real chat input dock remains usable at 375, 390, and 430 pixels', async () => {
    await a.evaluate(() => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: 'fixture' }]));
      localStorage.setItem('chat_summary_auto_role-a', '0');
      localStorage.setItem('chat_history_role-a', JSON.stringify(Array.from({ length: 45 }, (_, i) => ({
        mid: 'scroll-' + i, role: 'user', text: 'fixture message ' + i, time: i + 1
      }))));
    });
    await a.goto(root + '/chat/chat/chat-detail.html?id=role-a');
    await a.waitForFunction(() => {
      const root = document.documentElement;
      return !root.classList.contains('nf-enter') && !root.classList.contains('nf-hide');
    });
    const dock = a.locator('.input-dock');
    const stage = a.locator('#chat-messages');
    for (const width of [375, 390, 430]) {
      await a.setViewportSize({ width, height: 844 });
      const scroll = await stage.evaluate(element => {
        const dock = document.querySelector('.input-dock');
        element.scrollTop = element.scrollHeight;
        const from = element.scrollTop;
        const before = dock.getBoundingClientRect().top;
        element.scrollTop = 0;
        return { from, to: element.scrollTop, shift: dock.getBoundingClientRect().top - before };
      });
      assert.ok(scroll.from > 0, 'the chat must contain scrollable history');
      assert.equal(scroll.to, 0);
      assert.ok(Math.abs(scroll.shift) < 1, 'scrolling history must keep the composer fixed');
      const composerBefore = await dock.boundingBox();
      await a.locator('#plus-action-btn').click();
      const overlay = a.locator('#plusPanelOverlay.active');
      await overlay.waitFor();
      const panel = overlay.locator('.plus-panel-sheet');
      await panel.evaluate(async element => {
        await Promise.all(element.getAnimations().map(animation => animation.finished));
      });
      const sheet = await panel.boundingBox();
      const overlayBounds = await overlay.boundingBox();
      assert.ok(sheet.x >= overlayBounds.x && sheet.x + sheet.width <= overlayBounds.x + overlayBounds.width);
      assert.ok(sheet.y >= overlayBounds.y && sheet.y + sheet.height <= overlayBounds.y + overlayBounds.height);
      const firstAction = panel.locator('[data-feat="img"]');
      const initialAction = await firstAction.boundingBox();
      assert.ok(initialAction.y >= overlayBounds.y + overlayBounds.height * .4,
        'the opening list starts in the lower half of the chat');
      const surface = await panel.evaluate(element => getComputedStyle(element).backgroundColor);
      assert.notEqual(surface, 'rgba(0, 0, 0, 0)', 'the V11 bottom sheet has a visible surface');
      const moreButton = panel.locator('[data-plus-section="more"]');
      assert.equal(await moreButton.getAttribute('aria-expanded'), 'false');
      await moreButton.click();
      assert.equal(await moreButton.getAttribute('aria-expanded'), 'true');
      assert.equal(await panel.locator('#plusMoreActions').isVisible(), true);
      await panel.locator('[data-feat="video"]').scrollIntoViewIfNeeded();
      assert.ok(await panel.locator('[data-feat="video"]').isVisible());
      const composerAfter = await dock.boundingBox();
      for (const key of ['x', 'y', 'width', 'height']) {
        assert.ok(Math.abs(composerAfter[key] - composerBefore[key]) < 0.25,
          'opening actions must keep composer ' + key + ' stable within subpixel precision');
      }
      await a.keyboard.press('Escape');
      await a.locator('#plusPanelOverlay.active').waitFor({ state: 'detached' });
      await a.locator('#plus-action-btn').click();
      assert.equal(await panel.evaluate(element => element.scrollTop), 0);
      assert.equal(await panel.locator('#plusMoreActions').isVisible(), false);
      await a.mouse.click(overlayBounds.x + 32, overlayBounds.y + 20);
      await overlay.waitFor({ state: 'detached' });
      await a.locator('#chat-input').fill('keyboard fixture');
      await a.setViewportSize({ width, height: 490 });
      const button = a.getByRole('button', { name: '发送', exact: true });
      assert.equal(await button.isEnabled(), true);
      const bounds = await button.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
      assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 490);
      await a.locator('#chat-input').clear();
    }
  });
  await scenario('forum share waits for the chat lock and preserves the other tab message', async () => {
    await a.evaluate(() => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: 'fixture' }]));
      localStorage.setItem('chat_history_role-a', '[]');
    });
    await a.evaluate(() => localStorage.setItem('forum_posts', JSON.stringify([{ id: 'r64-fixture', title: 'fixture', body: 'fixture text', comments: [] }])));
    await a.goto(root + '/forum/forum-detail.html?id=r64-fixture');
    await a.waitForFunction(() => typeof window.sharePost === 'function');
    await b.evaluate(() => new Promise(resolve => {
      navigator.locks.request('maomao:chat-history:role-a', () => new Promise(release => {
        localStorage.setItem('chat_history_role-a', JSON.stringify([{ mid: 'other', text: 'other tab' }]));
        window.releaseForumFixtureLock = release;
        resolve();
      }));
    }));
    a.on('dialog', dialog => dialog.dismiss());
    try {
      await a.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_role-a'))[0]?.mid === 'other');
      await a.evaluate(() => {
        window.forumFixtureShare = Promise.resolve(sharePost());
      });
      assert.deepEqual((await history('role-a')).map(item => item.mid), ['other']);
    } finally {
      await b.evaluate(() => window.releaseForumFixtureLock());
    }
    await a.evaluate(() => window.forumFixtureShare);
    const messages = await history('role-a');
    assert.equal(messages.length, 2);
    assert.equal(messages[0].mid, 'other');
    assert.match(messages[1].text, /^【分享帖子】/);
  });
  for (const [app, writer, payload] of [
    ['shop', 'appendChatHistoryMessage', { role: 'user', text: 'shop fixture', time: 1 }],
    ['takeout', 'appendChatHistoryMessage', { role: 'user', text: 'takeout fixture', time: 1 }],
    ['family-cards', 'appendRoleNotice', 'family fixture']
  ]) {
    await scenario(app + ' notification respects the active chat writer lock', async () => {
      if (app === 'family-cards') await a.evaluate(() => {
        localStorage.setItem('maomao_role_family_cards_v1', JSON.stringify([{
          id: 'fixture-card', roleId: 'role-a', roleName: 'fixture', kind: 'family',
          status: 'pending', monthlyLimit: 100, singleLimit: 50, history: []
        }]));
      });
      await a.goto(root + '/wallet/' + app + '.html');
      await b.evaluate(() => new Promise(resolve => {
        navigator.locks.request('maomao:chat-history:role-a', () => new Promise(release => {
          localStorage.setItem('chat_history_role-a', '[{"mid":"existing","text":"other tab"}]');
          window.releaseNotice = release;
          resolve();
        }));
      }));
      try {
        await a.waitForFunction(() => localStorage.getItem('chat_history_role-a')?.includes('existing'));
        if (app === 'family-cards') await a.locator('[data-action="accept"]').click();
        else await a.evaluate(({ writer, payload }) => {
          window.pendingNotice = Promise.resolve(window[writer]('role-a', payload));
        }, { writer, payload });
        assert.deepEqual((await history('role-a')).map(item => item.mid), ['existing']);
      } finally {
        await b.evaluate(() => window.releaseNotice());
      }
      if (app === 'family-cards') await a.waitForFunction(() =>
        document.getElementById('toast').textContent.includes('已领取'));
      else assert.equal(await a.evaluate(() => window.pendingNotice), true);
      assert.equal((await history('role-a')).length, 2);
    });
  }
  await scenario('group private delivery waits for the role lock and publishes only metadata', async () => {
    await a.evaluate(() => {
      const role = { id: 'role-a', name: 'fixture' };
      localStorage.setItem('ai_custom_characters', JSON.stringify([role]));
      localStorage.setItem('phone_groups', JSON.stringify([{
        id: 'g-fixture', name: 'fixture group', ownerId: '__user', userMembership: 'joined',
        members: [role], settings: { allowPrivateMessages: true }
      }]));
      localStorage.setItem('chat_history_g-fixture', '[]');
      localStorage.setItem('chat_history_role-a', '[]');
    });
    await a.goto(root + '/chat/chat/chat-detail.html?id=g-fixture');
    await a.waitForFunction(() => typeof window.processGroupInteractionMarkers === 'function');
    await b.evaluate(account => new Promise(resolve => {
      navigator.locks.request('maomao:chat-history:' + encodeURIComponent(account) + ':role-a', () => new Promise(release => {
        window.releasePrivateFixture = release;
        resolve();
      }));
    }), testAccount.id);
    try {
      await a.evaluate(() => {
        const effects = GroupTurnEffects.create();
        processGroupInteractionMarkers('公开内容 [群私聊:role-a:合成私聊]',
          { id: 'role-a', name: 'fixture' }, loadMessages(), false, false, true, '', () => {}, effects);
        window.privateFixture = Promise.resolve(effects.finalize(true));
      });
      assert.deepEqual(await history('role-a'), []);
      assert.deepEqual(await history('g-fixture'), []);
    } finally {
      await b.evaluate(() => window.releasePrivateFixture());
    }
    const result = await a.evaluate(() => window.privateFixture);
    assert.equal(result.ok, true);
    assert.equal(result.committed, 1);
    const [dm] = await history('role-a');
    const [card] = await history('g-fixture');
    assert.equal(dm.text, '合成私聊');
    assert.equal(card.text, '');
    assert.equal(card.privateMessageId, dm.mid);
  });
  await scenario('group game receipts wait for the group lock and retry without duplicates', async () => {
    await a.evaluate(() => {
      const group = { id: 'g-fixture', name: 'fixture group', ownerId: '__user', userMembership: 'joined',
        members: ['r1', 'r2', 'r3'].map(id => ({ id, name: id })) };
      localStorage.setItem('phone_groups', JSON.stringify([group]));
      localStorage.setItem('chat_history_g-fixture', '[{"mid":"existing","text":"other tab"}]');
    });
    await a.goto(root + '/chat/chat/group-play.html?id=g-fixture');
    await a.waitForFunction(() => !!window.GroupGameChatReceipts);
    await b.evaluate(() => new Promise(resolve => {
      navigator.locks.request('maomao:chat-history:g-fixture', () => new Promise(release => {
        window.releaseGameFixture = release;
        resolve();
      }));
    }));
    try {
      await a.evaluate(() => {
        const [group] = JSON.parse(localStorage.getItem('phone_groups'));
        if (!GroupGameSessions.start({ group, actorId: '__user', gameId: 'mystery', badRoleId: 'r2' }).ok)
          throw new Error('fixture game failed to start');
        const ended = GroupGameSessions.cancel({ group, groupId: group.id, actorId: '__user' });
        if (!ended.ok) throw new Error('fixture game failed to cancel');
        const request = { group, session: ended.session, actorId: '__user' };
        window.savedGameFixture = Promise.all([
          GroupGameChatReceipts.publish(request), GroupGameChatReceipts.publish(request)
        ]);
      });
      assert.deepEqual((await history('g-fixture')).map(item => item.mid), ['existing']);
    } finally {
      await b.evaluate(() => window.releaseGameFixture());
    }
    const result = await a.evaluate(() => window.savedGameFixture);
    assert.ok(result.every(item => item.ok));
    assert.equal(result.filter(item => item.duplicate).length, 1);
    const rows = await history('g-fixture');
    assert.equal(rows.length, 2);
    assert.equal(rows[1].type, 'group_game_result');
  });
  await scenario('date page rejects a stale send after another tab commits', async () => {
    await a.evaluate(() => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: 'fixture' }]));
      localStorage.setItem('chat_history_role-a', '[{"mid":"scene","role":"assistant","text":"fixture","time":1,"mode":"date"}]');
    });
    await a.goto(root + '/chat/date/date.html?id=role-a');
    const input = a.locator('#dateInput');
    await input.fill('date pending');
    await b.evaluate(async () => {
      await navigator.locks.request('maomao:chat-history:role-a', () => {
        const rows = JSON.parse(localStorage.getItem('chat_history_role-a'));
        rows.push({ mid: 'online', role: 'user', text: 'other tab', time: 2 });
        localStorage.setItem('chat_history_role-a', JSON.stringify(rows));
      });
    });
    await a.waitForFunction(() => localStorage.getItem('chat_history_role-a')?.includes('online'));
    await a.locator('#dateSend').click();
    await a.waitForFunction(() => !document.getElementById('dateSend').disabled);
    assert.deepEqual((await history('role-a')).map(message => message.mid), ['scene', 'online']);
    assert.equal(await input.inputValue(), 'date pending');
  });
  await scenario('cross-app welcome and invitation pages preserve per-role history', async () => {
    await a.evaluate(() => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([
        { id: 'main-role', name: 'root fixture' }, { id: 'role-a', name: 'fixture A' }
      ]));
      localStorage.setItem('phone_current_contact', 'main-role');
      localStorage.setItem('chat_history_role-a', '[{"mid":"existing","text":"existing"}]');
      localStorage.setItem('npc_friend_requests_v2_main-role', JSON.stringify([{
        id: 'req-fixture', mainRoleId: 'main-role', status: 'pending', createdAt: Date.now(),
        npc: { id: 'npc-fixture', name: 'fixture NPC', greeting: 'fixture welcome', persona: 'fixture' }
      }]));
    });
    await a.goto(root + '/couple/couple.html?id=main-role');
    await a.locator('.top-set').click();
    await a.locator('#setPartner').selectOption('role-a');
    await a.locator('.save-set-btn').click();
    await a.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_role-a')).length === 2);
    assert.equal((await history('role-a'))[0].mid, 'existing');

    await a.goto(root + '/chat/contacts/npc-friends.html');
    await a.locator('[data-action="accept"]').click();
    await a.waitForFunction(() => !!localStorage.getItem('chat_history_npc-fixture'));
    assert.equal((await history('npc-fixture'))[0].text, 'fixture welcome');

    await a.goto(root + '/chat/shake/shake.html');
    await a.locator('#shakeStage').click();
    await a.locator('#btnSayHi').click();
    await a.waitForURL(/chat-detail.html\?id=shake_/);
    const id = new URL(a.url()).searchParams.get('id');
    assert.ok((await history(id))[0].text);
  });
  await scenario('legacy chat normalization waits for the conversation lock', async () => {
    await a.evaluate(() => {
      localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: 'fixture' }]));
      localStorage.setItem('chat_history_role-a', JSON.stringify([
        { mid: 'sticker', role: 'user', type: 'sticker', desc: 'fixture', time: 1 },
        { mid: 'caption', role: 'user', text: '[发表情包：fixture]', time: 2 }
      ]));
    });
    await b.evaluate(account => new Promise(resolve => {
      navigator.locks.request('maomao:chat-history:' + encodeURIComponent(account) + ':role-a', () => new Promise(release => {
        window.releaseCleanupFixture = release;
        resolve();
      }));
    }), testAccount.id);
    try {
      await a.goto(root + '/chat/chat/chat-detail.html?id=role-a');
      await a.waitForFunction(() => typeof window.loadMessages === 'function');
      assert.deepEqual((await history('role-a')).map(item => item.mid), ['sticker', 'caption']);
    } finally {
      await b.evaluate(() => window.releaseCleanupFixture());
    }
    await a.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_role-a')).length === 1);
    assert.equal((await history('role-a'))[0].mid, 'sticker');
  });
  await scenario('two real tabs hide different memory archive entries without lost updates', async () => {
    const phoneStorageSource = fs.readFileSync(new URL('../shared/js/phone/phone_storage.js', import.meta.url), 'utf8');
    for (const page of [a,b]) await page.addScriptTag({content:phoneStorageSource});
    await a.evaluate(() => localStorage.setItem('chat_history_a',JSON.stringify([{mid:'one',text:'one'},{mid:'two',text:'two'}])));
    await b.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_a') || '[]').length===2);
    const results = await Promise.all([
      a.evaluate(() => PhoneStorage.hideMemoryArchiveEntryAtomic('a','id:one:1')),
      b.evaluate(() => PhoneStorage.hideMemoryArchiveEntryAtomic('a','id:two:1'))
    ]);
    assert.ok(results.every(r=>r.ok),JSON.stringify(results));
    for (const page of [a,b]) {
      const state=await page.evaluate(()=>({archive:PhoneStorage.getMemoryArchive('a'),visible:PhoneStorage.getMemoryArchiveEntries('a').length,history:PhoneStorage.getChatHistory('a').length}));
      assert.deepEqual(state.archive.hidden.slice().sort(),['id:one:1','id:two:1']);
      assert.equal(state.visible,0); assert.equal(state.history,2);
    }
    const replay=await a.evaluate(()=>PhoneStorage.hideMemoryArchiveEntryAtomic('a','id:one:1'));
    assert.equal(replay.meta.alreadyPersisted,true);
  });
  await scenario('two tabs add long-term memories and reject stale destructive replacement', async () => {
    const phoneStorageSource=fs.readFileSync(new URL('../shared/js/phone/phone_storage.js',import.meta.url),'utf8');
    const recallSource=fs.readFileSync(new URL('../shared/js/phone/memory_recall.js',import.meta.url),'utf8');
    for(const page of [a,b]) {
      await page.addScriptTag({content:phoneStorageSource});
      await page.addScriptTag({content:recallSource});
    }
    const results=await Promise.all([
      a.evaluate(()=>MemoryRecall.upsertMemoryAtomic('a',{content:'green tea'})),
      b.evaluate(()=>MemoryRecall.upsertMemoryAtomic('a',{content:'black coffee'}))
    ]);
    assert.ok(results.every(r=>r.ok),JSON.stringify(results));
    for(const page of [a,b]) {
      assert.deepEqual(await page.evaluate(()=>PhoneStorage.getMemories('a').map(m=>m.content).sort()),['black coffee','green tea']);
    }
    const snapshot=await a.evaluate(()=>JSON.stringify(PhoneStorage.getMemories('a')));
    assert.ok((await b.evaluate(()=>MemoryRecall.upsertMemoryAtomic('a',{content:'fresh'}))).ok);
    const conflict=await a.evaluate(snapshot=>PhoneStorage.replaceMemoriesAtomic('a',[],snapshot),snapshot);
    assert.equal(conflict.error.code,'CONFLICT');
    assert.equal(await a.evaluate(()=>PhoneStorage.getMemories('a').length),3);
  });
  await scenario('real tabs serialize explicit revision and ordinary append with preserved undo history',async()=>{
    const phoneStorageSource=fs.readFileSync(new URL('../shared/js/phone/phone_storage.js',import.meta.url),'utf8');
    const recallSource=fs.readFileSync(new URL('../shared/js/phone/memory_recall.js',import.meta.url),'utf8');
    const original={id:'old',content:'old',status:'confirmed',sourceRoleId:'a'};
    for(const page of [a,b]){
      await page.addScriptTag({content:phoneStorageSource});
      await page.addScriptTag({content:recallSource});
      await page.evaluate(()=>{window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'fixture'};});
    }
    await a.evaluate(original=>{localStorage.setItem('chat_memories_a',JSON.stringify([original]));localStorage.setItem('ai_custom_characters','[{"id":"a"}]');},original);
    await b.waitForFunction(()=>!!localStorage.getItem('chat_memories_a')&&!!localStorage.getItem('ai_custom_characters'));
    const [r,w]=await Promise.all([
      a.evaluate(original=>MemoryRecall.confirmMemoryCorrectionAtomic('a',original,'corrected',{confirmed:true,accountId:'fixture',getCurrentRoleId:()=> 'a'}),original),
      b.evaluate(()=>MemoryRecall.upsertMemoryAtomic('a',{content:'fresh'}))
    ]);
    assert.ok(r.ok&&w.ok,JSON.stringify([r,w]));
    assert.equal(await a.evaluate(()=>PhoneStorage.getMemories('a').length),3);
    const undo=await b.evaluate(memory=>MemoryRecall.undoMemoryCorrectionAtomic('a',memory,{confirmed:true,accountId:'fixture',getCurrentRoleId:()=> 'a'}),r.memory);
    assert.ok(undo.ok,JSON.stringify(undo));
    assert.deepEqual(await a.evaluate(()=>PhoneStorage.getMemories('a')[0]),original);
    assert.equal(await a.evaluate(()=>PhoneStorage.getMemories('a').filter(x=>x.status==='withdrawn').length),1);
  });
  await scenario('real tabs serialize automatic summary and manual review with ordinary memory writes',async()=>{
    const phoneStorageSource=fs.readFileSync(new URL('../shared/js/phone/phone_storage.js',import.meta.url),'utf8');
    const recallSource=fs.readFileSync(new URL('../shared/js/phone/memory_recall.js',import.meta.url),'utf8');
    for(const page of [a,b]){
      await page.addScriptTag({content:phoneStorageSource});await page.addScriptTag({content:recallSource});
      await page.evaluate(()=>{window.__MAO_ACCOUNT_SCOPE__={ready:true,accountId:'fixture'};});
    }
    await a.evaluate(()=>{localStorage.setItem('chat_memories_a','[]');localStorage.setItem('ai_custom_characters','[{"id":"a"}]');});
    await b.waitForFunction(()=>localStorage.getItem('chat_memories_a')==='[]'&&!!localStorage.getItem('ai_custom_characters'));
    const [summary,ordinary]=await Promise.all([
      a.evaluate(()=>MemoryRecall.appendPendingSummaryAtomic('a',[{content:'summary detail'}],{start:0,end:1},()=>true)),
      b.evaluate(()=>MemoryRecall.upsertMemoryAtomic('a',{content:'ordinary detail'}))
    ]);
    assert.ok(summary.ok&&ordinary.ok,JSON.stringify([summary,ordinary]));
    const review=await b.evaluate(()=>MemoryRecall.appendReviewCandidatesAtomic('a',[{content:'review detail'}],{source:'manual-summary',sourceMessageCount:2,isCurrent:()=>true},()=>true));
    assert.ok(review.ok,JSON.stringify(review));
    const bytes=await a.evaluate(()=>localStorage.getItem('chat_memories_a'));
    const replay=await a.evaluate(()=>MemoryRecall.appendPendingSummaryAtomic('a',[{content:'summary detail'}],{start:0,end:1},()=>true));
    assert.equal(replay.duplicates,1);
    assert.equal(await b.evaluate(()=>localStorage.getItem('chat_memories_a')),bytes);
    assert.equal(JSON.parse(bytes).length,3);
  });
  console.log('ALL PASS', passed);
} finally { await browser.close(); server.close(); }
