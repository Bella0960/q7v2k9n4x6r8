/**
 * P0-02 核心聊天链路浏览器回归（mock 服务商，不依赖真实 API Key）。
 *
 * 验证当前 V19/R21 运行时的真实用户路径：
 *   激活的 API 方案 -> #messageInput 发送 -> POST /chat/completions（SSE）
 *   -> 助手回复落库 -> 刷新后由页面自行恢复 -> 服务商 5xx 时失败消息持久化并出现错误提示。
 *
 * 只使用公开 UI、localStorage 与网络拦截，不调用页面闭包内的私有初始化函数。
 * 运行：CHROMIUM_PATH=/path/to/chrome node tests/chat-core-send-recovery.browser.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html;charset=utf-8',
  '.js': 'text/javascript;charset=utf-8',
  '.mjs': 'text/javascript;charset=utf-8',
  '.css': 'text/css;charset=utf-8',
  '.json': 'application/json;charset=utf-8',
  '.svg': 'image/svg+xml'
};
const ACCOUNT = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const MOCK_BASE = 'https://mock-maomao.test/v1';
const MODEL = 'p0-model-1';
const REPLY = '收到，我是测试角色，这条回复来自模拟补全服务。';
const USER_TEXT = '今晚一起玩吗';
const FAIL_TEXT = '这条会失败';

function sseFor(text) {
  return String(text).match(/[\s\S]{1,6}/g)
    .map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
}

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/api/accounts/me') {
      res.writeHead(200, { 'Content-Type': MIME['.json'] });
      return res.end(JSON.stringify({ ok: true, account: ACCOUNT }));
    }
    const filePath = path.join(ROOT, urlPath);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      return res.end('forbidden');
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        return res.end('not found');
      }
      if (/^\/chat\/chat\/chat-detail\.html$/.test(urlPath)) {
        const inject = `<meta name="mao-account-id" content="${ACCOUNT.id}">` +
          `<meta name="mao-account-role" content="${ACCOUNT.role}">` +
          '<script src="/shared/js/mao-account-scope.js"></script>';
        return res.end(fs.readFileSync(filePath, 'utf8').replace(/<head[^>]*>/i, (head) => head + inject));
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function activeInputSelector(page) {
  return page.evaluate(() => {
    const visible = (el) => {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    if (visible(document.querySelector('#messageInput'))) return '#messageInput';
    if (visible(document.querySelector('#chat-input'))) return '#chat-input';
    return document.querySelector('#messageInput') ? '#messageInput' : '#chat-input';
  });
}

async function sendText(page, text) {
  const selector = await activeInputSelector(page);
  await page.fill(selector, text);
  await page.evaluate((sel) => {
    const input = document.querySelector(sel);
    const form = input && input.closest('form');
    if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
    else if (typeof window.sendMsg === 'function') window.sendMsg({ text: input ? input.value : '' });
  }, selector);
}

async function main() {
  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const requests = [];
  const pageErrors = [];
  let mockStatus = 200, holdRetry = null;

  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: ['--no-sandbox', '--no-proxy-server']
    });
  } catch (err) {
    console.error('NOT RUN: Playwright/Chromium 不可用 ->', err && err.message);
    await server.close();
    process.exit(1);
  }

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });

  await context.route(MOCK_BASE + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS'
        }
      });
    }
    let payload = {};
    try {
      payload = JSON.parse(req.postData() || '{}');
    } catch (_) {}
    requests.push({
      url: req.url(),
      authorization: req.headers()['authorization'] || '',
      model: payload.model,
      stream: payload.stream,
      messageCount: Array.isArray(payload.messages) ? payload.messages.length : 0,
      hasPersona: JSON.stringify(payload.messages || []).includes('你是小测'),
      lastUser: (payload.messages || []).filter((m) => m.role === 'user').pop()?.content || ''
    });
    if (holdRetry) await holdRetry;
    if (mockStatus !== 200) {
      return route.fulfill({
        status: mockStatus,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: { message: 'mock provider failure' } })
      });
    }
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: sseFor(REPLY)
    });
  });

  await context.addInitScript((seed) => {
    // 仅在全新文档播种；reload 会再次执行本脚本，绝不能覆盖已产生的聊天历史。
    if (localStorage.getItem('__p0_chat_seed_v1')) return;
    localStorage.setItem('__p0_chat_seed_v1', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify([seed.role]));
    localStorage.setItem('api_profiles_v1', JSON.stringify([seed.profile]));
    localStorage.setItem('api_active_profile', seed.profile.id);
    localStorage.setItem('api_settings', JSON.stringify(seed.profile));
    localStorage.setItem('chat_history_p0char', '[]');
  }, {
    role: { id: 'p0char', name: '小测', avatar: '', persona: '你是小测，回复简短自然。', createdAt: 1 },
    profile: {
      id: 'p1',
      name: '主方案',
      provider: 'custom',
      baseUrl: MOCK_BASE,
      apiKey: 'synthetic-key-xyz',
      model: MODEL,
      temperature: 0.7,
      maxTokens: 2048
    }
  });

  const page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(err && err.message));
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' || msg.type() === 'warning') consoleErrors.push(msg.type() + ': ' + msg.text());
  });

  let step = 'init';
  try {
    step = 'goto';
    await page.goto(origin + '/chat/chat/chat-detail.html?id=p0char', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#messageInput, #chat-input', { timeout: 15000 });
    await page.waitForFunction(() => typeof window.sendMsg === 'function', null, { timeout: 15000 });

    // 1) 发送并等待助手回复落库。
    step = 'send-and-persist';
    await sendText(page, USER_TEXT);
    await page.waitForFunction((reply) => {
      const history = JSON.parse(localStorage.getItem('chat_history_p0char') || '[]');
      return history.some((m) => m.role === 'assistant' && String(m.text || '').includes(reply.slice(0, 6)));
    }, REPLY, { timeout: 25000 });

    const request = requests.filter((r) => r.url.includes('/chat/completions')).pop();
    assert.ok(request, '应实际发起 /chat/completions 请求');
    assert.match(request.authorization, /^Bearer synthetic-key-xyz$/, '应使用激活方案的密钥');
    assert.equal(request.model, MODEL, '应使用激活方案的模型');
    assert.equal(request.stream, true, '单聊默认应走流式请求');
    assert.equal(request.hasPersona, true, '请求 messages 应包含角色人设');
    assert.ok(request.lastUser.includes(USER_TEXT), '请求应包含用户原文');

    // 2) 刷新后由页面自身初始化并恢复历史（不调用闭包内私有函数）。
    step = 'settle-before-reload';
    await page.waitForTimeout(800);
    const beforeReload = await page.evaluate(() => ({
      count: JSON.parse(localStorage.getItem('chat_history_p0char') || '[]').length,
      keys: Object.keys(localStorage).filter((k) => k.includes('p0char'))
    }));
    step = 'reload-restore';
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#messageInput, #chat-input', { timeout: 15000 });
    await page.waitForFunction(
      (reply) => (document.body.innerText || '').includes(reply.slice(0, 6)),
      REPLY,
      { timeout: 15000 }
    );

    // 3) 服务商 5xx：失败消息必须持久化失败标记，且出现用户可见错误提示。
    mockStatus = 503;
    const failedResponse = page
      .waitForResponse((r) => r.url().includes('/chat/completions') && r.status() >= 400, { timeout: 20000 })
      .catch(() => null);
    await sendText(page, FAIL_TEXT);
    const response = await failedResponse;
    assert.ok(response && response.status() >= 400, '应收到模拟的服务商错误响应');

    await page.waitForFunction((text) => {
      const history = JSON.parse(localStorage.getItem('chat_history_p0char') || '[]');
      const user = [...history].reverse().find((m) => m.role === 'user' && String(m.text || '').includes(text));
      return user && user.sendFailed === true && !!user.sendFailedReason;
    }, FAIL_TEXT, { timeout: 20000 });

    await page.waitForFunction(
      () => {
        const overlay = document.querySelector('#overlay.active');
        return overlay && /聊天服务暂时不可用|请稍后再试|模型暂时无法接收请求/.test(overlay.innerText);
      },
      null,
      { timeout: 8000 }
    );

    // 4) 失败重试：服务恢复后，从错误浮层点 RETRY；不新增用户消息，
    //    产生新一轮助手回复，并清除原消息的失败标记。
    const failedMid = await page.evaluate((text) => {
      const history = JSON.parse(localStorage.getItem('chat_history_p0char') || '[]');
      const user = [...history].reverse().find((m) => m.role === 'user' && String(m.text || '').includes(text));
      return user ? String(user.mid) : null;
    }, FAIL_TEXT);
    assert.ok(failedMid, '应能定位已持久化的失败消息 mid');
    assert.equal(
      await page.evaluate(() => typeof window.retryFailedMessage),
      'function',
      '应暴露兼容旧失败入口的 retryFailedMessage'
    );

    const peer = await context.newPage();
    await peer.goto(page.url(),{waitUntil:'domcontentloaded'});
    await peer.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='p0char');
    const retryCalls = () => requests.filter(r=>r.lastUser.includes(FAIL_TEXT)).length;
    const startCount = retryCalls();
    let releaseRetry;
    holdRetry = new Promise(resolve=>{releaseRetry=resolve;});
    mockStatus = 200;
    const retryButton = page.locator('#overlay .actions button:has-text("RETRY")').first();
    await retryButton.waitFor({ state: 'visible', timeout: 8000 });
    const started = page.waitForRequest(req=>req.method()==='POST' && req.url().includes('/chat/completions'),{timeout:12000});
    await retryButton.click();
    await started;
    try {
      const simultaneous = await peer.evaluate(mid=>window.MaoV21Chat.retryMessage(mid),failedMid);
      assert.equal(simultaneous.code,'RETRY_IN_PROGRESS');
    } finally { releaseRetry(); holdRetry=null; }

    await page.waitForFunction((mid) => {
      const history = JSON.parse(localStorage.getItem('chat_history_p0char') || '[]');
      const target = history.find((m) => String(m.mid) === String(mid));
      const turns = new Set(
        history.filter((m) => m.role === 'assistant' && m.turnId).map((m) => m.turnId)
      );
      const duplicateUsers = history.filter(
        (m) => m.role === 'user' && String(m.text || '').includes('这条会失败')
      ).length;
      return target && target.sendFailed !== true && turns.size >= 2 && duplicateUsers === 1;
    }, failedMid, { timeout: 25000 });

    const second = await peer.evaluate(mid=>window.MaoV21Chat.retryMessage(mid),failedMid);
    assert.equal(second.code,'RETRY_ALREADY_HANDLED');
    assert.equal(retryCalls(),startCount+1,'concurrent and late retries must not issue another provider request');
    assert.equal(await peer.evaluate(mid=>window.MaoV21Chat.markUserSendFailed('p0char',mid,'network'),failedMid),false);
    // A provider transport failure, explicit cancellation or a closed page
    // must release the attempt lock without creating a recovery fragment.
    async function seedFailure(id) {
      await page.evaluate(mid=>{
        const key='chat_history_p0char',rows=JSON.parse(localStorage.getItem(key));
        rows.push({role:'user',type:'text',text:'这条会失败 '+mid,mid,time:Date.now(),sendFailed:true});
        localStorage.setItem(key,JSON.stringify(rows));
      },id);
    }
    async function beginPending(tab,id) {
      step=id; console.log('checking',step);
      await seedFailure(id);
      let release;
      holdRetry = new Promise(resolve=>{release=resolve;});
      const request = tab.waitForRequest(r=>r.method()==='POST' && r.url().includes('/chat/completions'),{timeout:12000});
      await tab.evaluate(mid=>{window.testRetry=window.MaoV21Chat.retryMessage(mid);},id);
      await request;
      return ()=>{release();holdRetry=null;};
    }
    async function verifyRelease(id) {
      await page.waitForFunction(async mid=>{
        const locks = await navigator.locks.query();
        return !locks.held.some(l=>l.name.startsWith('mao:chat-retry:') && l.name.includes(mid));
      },id);
      const row = await page.evaluate(mid=>JSON.parse(localStorage.getItem('chat_history_p0char')).find(m=>m.mid===mid),id);
      assert.equal(row.sendFailed,true);
      assert.equal(row.retryCompleted,undefined);
    }
    step='network-loss'; console.log('checking',step);
    await seedFailure('network-loss');
    await peer.route(MOCK_BASE+'/**',r=>r.abort('internetdisconnected'));
    const lost = await peer.evaluate(()=>window.MaoV21Chat.retryMessage('network-loss'));
    assert.equal(lost.ok,false);
    await peer.unroute(MOCK_BASE+'/**');
    await verifyRelease('network-loss');
    const resume = await beginPending(peer,'cancel-retry');
    try {
      assert.equal(await peer.evaluate(()=>window.MaoV21Chat.stopGeneration()),true);
    } finally { resume(); }
    assert.equal(await peer.evaluate(async()=>!(await window.testRetry).ok),true);
    await verifyRelease('cancel-retry');
    const closePending = await beginPending(peer,'close-retry');
    try { await peer.close(); } finally { closePending(); }
    await verifyRelease('close-retry');
    const switchBack = await beginPending(page,'switch-retry');
    try {
      await page.evaluate(()=>{
        const roles=JSON.parse(localStorage.getItem('ai_custom_characters'));
        roles.push({id:'p0other',name:'其他人'});
        localStorage.setItem('ai_custom_characters',JSON.stringify(roles));
        window.MaoV21Chat.open({id:'p0other',type:'role',name:'其他人'});
      });
    } finally { switchBack(); }
    const switched=await page.evaluate(()=>window.testRetry);
    assert.equal(switched.ok,true);
    assert.equal(switched.backgrounded,true);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_p0other')||'[]').length),0);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_p0char')).find(m=>m.mid==='switch-retry').retryCompleted),true);

    assert.deepEqual(pageErrors, [], '聊天主链路不应产生未捕获页面错误');

    console.log('P0_CHAT_CORE_BROWSER_PASS', JSON.stringify({
      model: MODEL,
      messageCount: request.messageCount,
      messagesBeforeReload: beforeReload.count,
      restoredAfterReload: true,
      failurePersisted: true,
      retryRecovered: true
    }));
  } catch (err) {
    const shot = path.join(os.tmpdir(), 'p0-chat-core-failure.png');
    await page.screenshot({ path: shot }).catch(() => {});
    const storage = await page.evaluate(() => {
      const out = {};
      Object.keys(localStorage).filter((k) => k.includes('p0char')).forEach((k) => {
        const value = localStorage.getItem(k) || '';
        out[k] = value.length > 1200 ? value.slice(0, 1200) + '…' : value;
      });
      return { url: location.href, bodyTail: (document.body.innerText || '').replace(/\s+/g, ' ').slice(-300), out };
    }).catch(() => null);
    console.error('P0_CHAT_CORE_BROWSER_FAIL at step:', step);
    console.error(err && err.message);
    console.error('screenshot:', shot);
    console.error('storage:', JSON.stringify(storage, null, 2));
    console.error('requests:', JSON.stringify(requests, null, 2));
    console.error('pageErrors:', JSON.stringify(pageErrors, null, 2));
    console.error('console:', JSON.stringify(consoleErrors.slice(-12), null, 2));
    process.exitCode = 1;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main();
