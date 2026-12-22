/**
 * B03-03 R34：真实页面加载链 → 最终提示词注入的端到端验证。
 *
 * 不再只测独立函数：真实加载 chat/chat/chat-detail.html，执行真实发送，
 * 在本地拦截 /chat/completions 请求并读取实际发送的 messages[0].content，
 * 断言世界书内容是否被正确注入、是否串入无权书、是否漏注入。
 *
 * 全部请求本地拦截，不访问真实付费模型。
 * 运行：node tests/chat-worldbook-e2e-injection.r34.test.mjs
 */
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Standalone node --test must not depend on a separately started fixed-port server.
// Serve the real checkout on a random loopback port; Playwright still intercepts
// every model request and injects the same synthetic account metadata.
const root = fileURLToPath(new URL('../', import.meta.url));
let BASE = process.env.WB_BASE;
let localServer;
async function startLocalServer() {
  const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2'};
  const repo = path.resolve(root);
  localServer = http.createServer(async (req,res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      const file = path.resolve(repo,'.'+pathname);
      if (!file.startsWith(repo+path.sep) || !(await stat(file)).isFile()) {
        res.writeHead(404); res.end(); return;
      }
      const body = await readFile(file);
      res.writeHead(200,{'Content-Type':types[path.extname(file).toLowerCase()] || 'application/octet-stream','Cache-Control':'no-store'});
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise((resolve,reject) => {
    localServer.once('error',reject);
    localServer.listen(0,'127.0.0.1',resolve);
  });
  BASE = 'http://127.0.0.1:'+localServer.address().port;
}
const results = [];
const check = (name, cond, detail) => {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + detail));
};

const MEMBERS = [
  { id: 'role_a', name: '阿甲', persona: '阿甲是普通人', tone: '', worldBookIds: [] },
  { id: 'role_b', name: '阿乙', persona: '阿乙是普通人', tone: '', worldBookIds: [] },
  { id: 'role_c', name: '阿丙', persona: '阿丙是普通人', tone: '', worldBookIds: [] }
];
const BOOKS = [
  { id: 'g_common', title: '公共设定', scope: 'global', content: '公共内容AAA' },
  { id: 'la', title: 'A私设', scope: 'local', content: 'A专属内容BBB' },
  { id: 'lb', title: 'B私设', scope: 'local', content: 'B专属内容CCC' },
  { id: 'lc', title: 'C私设', scope: 'local', content: 'C专属内容DDD' },
  { id: 'g_shared', title: '群共享', scope: 'local', content: '群共享内容EEE' },
  { id: 'l_off', title: '停用书', scope: 'local', enabled: false, content: '停用内容FFF' }
];
const GROUP = { id: 'g1', name: '测试群', members: MEMBERS.map(m => ({ id: m.id, name: m.name })), avatar: '' };

function seed(extra = {}, namespace = '') {
  const d = Object.assign({
    ai_custom_characters: JSON.stringify(MEMBERS),
    phone_worldbooks: JSON.stringify(BOOKS),
    phone_groups: JSON.stringify([GROUP]),
    chat_history_role_a: JSON.stringify([]),
    chat_history_g1: JSON.stringify([]),
    chat_rp_protocol_: '你是{{char}}。世界书：{{worldbook}}',
    worldbook_categories: '[]',
    phone_current_contact: 'role_a',
    api_settings: JSON.stringify({
      apiKey: 'sk-local-test-only',
      baseUrl: 'https://invalid.local/v1',
      model: 'test-model'
    })
  }, extra);
  return `(() => { const d=${JSON.stringify(d)};
    for (const [k,v] of Object.entries(d)) { if (v===null) localStorage.removeItem(${JSON.stringify(namespace)}+k); else localStorage.setItem(${JSON.stringify(namespace)}+k,v); } })();`;
}

const SSE = [
  'data: {"choices":[{"delta":{"content":"收到"}}]}',
  '',
  'data: [DONE]',
  ''
].join('\n');

async function sendAndCapture(browser, { url, extra, waitMs = 1200, revoke = false, revokeWallet = false, ordinary = false, waitForCapture = false }) {
  const accountId = ordinary ? 'MAO-AAAAAAAAAAAA' : 'MAO-FOUNDER000001';
  const accountRole = ordinary ? 'user' : 'super_admin';
  const prefix = ordinary ? '__mao_account_v1__' + accountId + '__' : '';
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const captured = [];
  await page.route('**/*', async route => {
    const u = route.request().url();
    if (u.includes('/chat/completions')) {
      let body = null;
      try { body = route.request().postDataJSON(); } catch (e) { body = null; }
      captured.push(body);
      return route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
        body: SSE
      });
    }
    if (u.includes('/api/accounts/me')) return route.fulfill({json:{
      ok:true,account:{id:accountId,role:accountRole,status:'active'}
    }});
    if (u.startsWith(BASE) && /\/chat\/v21\/r21\.html|\/chat\/chat\/chat-(detail|settings)\.html/.test(u)) {
      const response = await route.fetch();
      const html = (await response.text()).replace(/<head[^>]*>/i, head => head +
        '<meta name="mao-account-id" content="' + accountId + '">' +
        '<meta name="mao-account-role" content="' + accountRole + '">' +
        '<script src="/shared/js/mao-account-scope.js"></script>');
      return route.fulfill({response, body:html});
    }
    if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    return route.abort();
  });
  await page.addInitScript(seed(extra, prefix));
  let settings;
  if (revokeWallet) {
    settings = await ctx.newPage();
    await settings.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(BASE)) return route.abort();
      if (url.includes('/api/accounts/me')) return route.fulfill({json:{
        ok:true,account:{id:accountId,role:accountRole,status:'active'}
      }});
      if (!url.includes('chat-settings.html')) return route.continue();
      const response = await route.fetch();
      const tags = '<meta name="mao-account-id" content="' + accountId + '">' +
        '<meta name="mao-account-role" content="' + accountRole + '">' +
        '<script src="/shared/js/mao-account-scope.js"></script>';
      return route.fulfill({response,body:(await response.text()).replace(/<head[^>]*>/i, head => head + tags)});
    });
    await settings.addInitScript(seed(extra, prefix));
    await settings.goto(BASE + '/chat/chat/chat-settings.html?roleId=role_a');
    await settings.locator('#walletContextPermission').waitFor({state:'attached'});
    await settings.waitForFunction(() => {
      const permission = document.querySelector('#walletContextPermission');
      return permission && !permission.disabled && window.PhoneContext &&
        typeof window.PhoneContext.getWalletContextPermission === 'function';
    });
    // The V19 settings index and MEMORY drawer are deliberately collapsed on entry.
    // Open them through their visible summaries before operating the real permission row.
    await settings.locator('#archiveSettingsIndex > summary').click();
    await settings.locator('#archiveSettingsIndex .archive-settings-folder > summary').filter({hasText:'MEMORY'}).click();
    const permissionRow = settings.locator('#walletPermissionRow');
    await permissionRow.waitFor({state:'visible'});
    await permissionRow.scrollIntoViewIfNeeded();
    // The permission row is the visible, accessible control; avoid Playwright's
    // unstable native-checkbox click path while preserving the real UI event.
    await permissionRow.click({ force: true });
    await settings.waitForFunction(() => window.PhoneContext.getWalletContextPermission('role_a') === true);
    assert.equal(await settings.locator('#walletContextPermission').isChecked(), true,
      'visible wallet permission control must persist the role-scoped grant');
    await page.exposeFunction('r54RevokeWallet', async () => {
      await permissionRow.scrollIntoViewIfNeeded();
      await permissionRow.click();
      await settings.waitForFunction(() => window.PhoneContext.getWalletContextPermission('role_a') === false);
    });
  }
  await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
  const targetId = new URL(url, BASE).searchParams.get('id');
  await page.waitForSelector('#p-chat.active #messageInput', { timeout: 15000 });
  await page.waitForFunction(id => window.MaoV21Chat?.current?.()?.id === id &&
    typeof window.PhoneContext?.prepareChatPrivacy === 'function', targetId, { timeout: 15000 });
  await page.waitForTimeout(500);
  if (revoke || revokeWallet) await page.evaluate(wallet => {
    window.MAOMAOPromptDiagnostic = {
      isEnabled: () => true,
      async beforeSend(messages) {
        window.r53SawPost = messages.some(message =>
          typeof message.content === 'string' && message.content.includes(wallet ? '经授权的钱包活动类型' : '撤销动态夹具'));
        await Promise.resolve();
        if (wallet) await window.r54RevokeWallet();
        else localStorage.setItem('moments', '[]');
      }
    };
  }, revokeWallet);
  await page.fill('#messageInput', '你好');
  await page.dispatchEvent('#messageInput', 'input');
  await page.waitForTimeout(150);
  await page.locator('#p-chat .send-pair button.send').click();
  if (waitForCapture) { for (let i=0; i<150 && !captured.length; i++) await page.waitForTimeout(100); }
  else await page.waitForTimeout(waitMs);
  const sawPost = await page.evaluate(() => window.r53SawPost === true);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('chat_history_role_a') || '[]'));
  await ctx.close();

  const first = captured.find(x => x && Array.isArray(x.messages));
  const system = first ? String((first.messages.find(m => m.role === 'system') || {}).content || '') : '';
  return { captured, system, sawPost, saved };
}

async function main() {
  if (!BASE) await startLocalServer();
  const browser = await (process.env.ENGINE === 'webkit' ? webkit.launch({headless:true}) : chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
  try {
    /* 1. 单聊：角色 A 挂载 la → 提示词只含 la，不含 lb/lc */
    {
      const { system } = await sendAndCapture(browser, {
        url: '/chat/v21/r21.html?id=role_a',
        extra: { chat_worldbooks_role_a: JSON.stringify(['la']) }
      });
      check('单聊：系统提示词非空', system.length > 0, 'len=' + system.length);
      check('单聊：注入 A 自己的书', system.includes('A专属内容BBB'), system.slice(0, 200));
      check('单聊：不串 B 的书', !system.includes('B专属内容CCC'), 'leak B');
      check('单聊：不串 C 的书', !system.includes('C专属内容DDD'), 'leak C');
      check('单聊：不注入停用书', !system.includes('停用内容FFF'), 'leak disabled');
    }

    /* Regex and text use different trigger semantics in actual single and group HTTP requests. */
    const entries = [
      {name:'front',type:'regex',content:'REGEX_42',position:'front',injectMode:'keyword',keywords:['你.{1}']},
      {name:'literal',type:'text',content:'LITERAL_42',injectMode:'keyword',keywords:['你.{1}']},
      {name:'invalid',type:'regex',content:'INVALID_42',injectMode:'keyword',keywords:['[']},
      {name:'middle',type:'text',content:'MIDDLE_42',position:'middle',injectMode:'always'},
      {name:'back',type:'regex',content:'BACK_42',position:'back',injectMode:'probability',probability:100}
    ];
    for (const id of ['role_a','g1']) {
      const {system} = await sendAndCapture(browser,{
        url:'/chat/v21/r21.html?id='+id,
        extra:{phone_worldbooks:JSON.stringify([{id:'rules',title:'Synthetic',scope:'local',entries}]),
          ['chat_worldbooks_'+id]:'["rules"]'}, waitForCapture:true
      });
      check(id+' regex and order',/REGEX_42[\s\S]*MIDDLE_42[\s\S]*BACK_42/.test(system),system.slice(0,300));
      check(id+' no literal or invalid regex',!system.includes('LITERAL_42')&&!system.includes('INVALID_42'),'unexpected match');
    }
    /* 2. 单聊：显式清空 → 不得注入任何世界书 */
    {
      const { system } = await sendAndCapture(browser, {
        url: '/chat/v21/r21.html?id=role_a',
        extra: {
          chat_worldbooks_role_a: '[]',
          ai_custom_characters: JSON.stringify([{ ...MEMBERS[0], worldBookIds: ['la'] }, MEMBERS[1], MEMBERS[2]])
        }
      });
      check('显式清空：不注入 la', !system.includes('A专属内容BBB'), 'leak la');
      check('显式清空：提示词仍生成', system.length > 0, 'len=' + system.length);
    }

    /* 3. 单聊：挂载禁用书 → 不得注入 */
    {
      const { system } = await sendAndCapture(browser, {
        url: '/chat/v21/r21.html?id=role_a',
        extra: { chat_worldbooks_role_a: JSON.stringify(['l_off']) }
      });
      check('禁用书：不注入内容', !system.includes('停用内容FFF'), 'leak disabled');
    }

    /* 4. 群聊：发言者只经旧键挂载 lb → 必须注入 lb + 群共享，不得注入 la/lc */
    {
      const { system } = await sendAndCapture(browser, {
        url: '/chat/v21/r21.html?id=g1',
        extra: {
          chat_worldbooks_g1: JSON.stringify(['g_shared']),
          chat_worldbooks_role_a: JSON.stringify(['la']),
          chat_worldbooks_role_b: JSON.stringify(['lb']),
          chat_worldbooks_role_c: JSON.stringify(['lc'])
        },
        waitMs: 1600
      });
      check('群聊：系统提示词非空', system.length > 0, 'len=' + system.length);
      check('群聊：注入群共享书', system.includes('群共享内容EEE'), system.slice(0, 200));
      // 本轮发言者是随机的；无论抽到谁，都不得同时出现两人以上的私有书
      const privates = ['A专属内容BBB', 'B专属内容CCC', 'C专属内容DDD'].filter(x => system.includes(x));
      check('群聊：最多只含一位成员的私有书', privates.length <= 1, JSON.stringify(privates));
    }
    const revoked = await sendAndCapture(browser, {
      url: '/chat/v21/r21.html?id=role_a',
      extra: {moments: JSON.stringify([{authorId:'role_a', visibility:'public',
        content:'撤销动态夹具', time:Date.now()}])},
      revoke: true
    });
    check('诊断等待期间撤回动态：不发 HTTP 请求', revoked.sawPost && revoked.captured.length === 0,
      JSON.stringify({sawPost:revoked.sawPost, requests:revoked.captured.length}));
    for (const ordinary of [false, true]) {
      const wallet = await sendAndCapture(browser, {
        url: '/chat/v21/r21.html?id=role_a',
        extra: {workData: JSON.stringify({balance:123, history:[{roleId:'role_a',type:'expense'}]})},
        revokeWallet: true, ordinary,
        waitMs: 1800
      });
      check((ordinary ? '普通账号' : '创作者账号') + '设置页撤销钱包：不发 HTTP 且保留原用户消息 ID',
        wallet.sawPost && wallet.captured.length === 0 &&
        wallet.saved.some(message => message.text === '你好' && message.mid && message.sendFailed),
        JSON.stringify({preview:wallet.sawPost, requests:wallet.captured.length, rows:wallet.saved.length}));
    }
  } finally {
    await browser.close();
  }
  const pass = results.filter(r => r.ok).length;
  console.log(`\n# tests ${results.length}\n# pass ${pass}\n# fail ${results.length - pass}`);
  process.exitCode = pass === results.length ? 0 : 1;
}

main().catch(e => { const message=String(e&&e.message||''); const code=/timeout/i.test(message)?'timeout':/Executable doesn't exist|browserType\.launch|Failed to launch|shared libraries/i.test(message)?'browser-environment':'assertion'; console.log('SEALED_BROWSER_FAILURE:390:'+code); console.error('FATAL', e); process.exitCode=2; }).finally(async () => {
  if (localServer) {
    localServer.closeAllConnections();
    await new Promise(resolve => localServer.close(resolve));
  }
});
