/**
 * B03-03 R38-B：Worker 账号注入契约运行时测试
 *
 * 直接调用仓库真实 worker.js 的 export default fetch 入口（不是正则扫源码），
 * 用合成 env 走完整链路：
 *   Request → 认证杜urable object → env.ASSETS → injectAccountScope → Response
 *
 * 断言：已认证页面的账号 meta 与 scope 脚本必须在页面应用脚本之前注入，
 * 且私有 HTML 不可缓存；未认证 / 身份非法 / 非 HTML / 无 head 一律拒绝。
 *
 * 运行：node --test tests/worker-account-injection.r38.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const worker = (await import(new URL('../worker.js', import.meta.url))).default;

const ACCOUNT_A = 'MAO-AAAAAAAAAAAA';
const FOUNDER = 'MAO-FOUNDER000001';

const PAGE = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>聊天</title>
<script src="/shared/js/phone/role-worldbook-bindings.js?v=1"></script>
<script src="/shared/js/phone/chat-role-context.js?v=1"></script>
</head><body><div id="app"></div></body></html>`;

const URL_PROTECTED = 'https://mao.test/chat/chat/chat-detail.html';

function envWith({ auth, body = PAGE, contentType = 'text/html; charset=UTF-8', status = 200 }) {
  return {
    CLOUD_DB: {
      idFromName: () => 'instance',
      get: () => ({
        fetch: async () => {
          if (auth.ok === false) {
            return Response.json(
              { ok: false, error: { code: auth.code } },
              { status: auth.status }
            );
          }
          return Response.json({ ok: true, account: auth.account });
        }
      })
    },
    ASSETS: {
      fetch: async () => new Response(body, {
        status,
        headers: { 'content-type': contentType }
      })
    }
  };
}

const activeUser = { ok: true, account: { id: ACCOUNT_A, role: 'user', status: 'active' } };
const activeFounder = { ok: true, account: { id: FOUNDER, role: 'super_admin', status: 'active' } };

async function fetchDoc(path, env, init = {}) {
  return worker.fetch(new Request(path, init), env);
}

/* ================= 一、已认证页面：注入内容与顺序 ================= */

test('W1 已认证页面注入账号 meta 与 scope 脚本', async () => {
  const res = await fetchDoc(URL_PROTECTED, envWith({ auth: activeUser }));
  assert.equal(res.status, 200);
  const html = await res.text();

  assert.ok(html.includes(`<meta name="mao-account-id" content="${ACCOUNT_A}">`),
    '缺少账号 meta');
  assert.ok(html.includes('<script src="/shared/js/mao-account-scope.js'),
    '缺少 scope 运行时脚本');
  assert.ok(html.includes('data-mao-account-scope'), 'scope 脚本缺少标记属性');
});

test('W2 注入顺序：<head> → 账号 meta → scope 脚本 → 页面应用脚本', async () => {
  const res = await fetchDoc(URL_PROTECTED, envWith({ auth: activeUser }));
  const html = await res.text();

  const iHead = html.indexOf('<head>');
  const iMeta = html.indexOf('name="mao-account-id"');
  const iRole = html.indexOf('name="mao-account-role"');
  const iScope = html.indexOf('mao-account-scope.js');
  const iApp = html.indexOf('role-worldbook-bindings.js');

  assert.ok(iHead >= 0 && iMeta > iHead, 'meta 必须在 head 之后');
  assert.ok(iRole > iHead, 'role meta 必须在 head 之后');
  assert.ok(iScope > iMeta, 'scope 脚本依赖 meta，必须在 meta 之后');
  assert.ok(iApp > iScope, '页面应用脚本必须在 scope 脚本之后，否则隔离晚于读写');

  // scope 运行时本身要求 meta 先存在，顺序颠倒会导致账号命名空间不建立
  assert.ok(iMeta < iScope);
});

test('W3 角色 meta 普通账号为 user，创始管理员为 super_admin', async () => {
  const userHtml = await (await fetchDoc(URL_PROTECTED, envWith({ auth: activeUser }))).text();
  assert.ok(userHtml.includes('<meta name="mao-account-role" content="user">'), '普通账号角色错误');

  const founderHtml = await (await fetchDoc(URL_PROTECTED, envWith({ auth: activeFounder }))).text();
  assert.ok(founderHtml.includes('<meta name="mao-account-role" content="super_admin">'), '管理员角色错误');
});

test('W4 私有 HTML 不可缓存：private + no-store', async () => {
  const res = await fetchDoc(URL_PROTECTED, envWith({ auth: activeUser }));
  const cacheControl = String(res.headers.get('cache-control') || '').toLowerCase();
  assert.ok(cacheControl.includes('private'), 'cache-control 缺少 private：' + cacheControl);
  assert.ok(cacheControl.includes('no-store'), 'cache-control 缺少 no-store：' + cacheControl);
  assert.equal(res.headers.get('vary'), 'Cookie');
});

test('W5 HEAD 请求不带 body，但保留注入后的安全头', async () => {
  const res = await fetchDoc(URL_PROTECTED, envWith({ auth: activeUser }), { method: 'HEAD' });
  assert.equal(res.status, 200);
  const cacheControl = String(res.headers.get('cache-control') || '').toLowerCase();
  assert.ok(cacheControl.includes('no-store'));
  const body = await res.text();
  assert.equal(body, '', 'HEAD 不应返回 body');
});

/* ================= 二、未认证 / 身份非法：必须拒绝 ================= */

test('W6 缺少会话：302 回登录入口，不下发页面', async () => {
  const env = envWith({ auth: { ok: false, status: 401, code: 'LOGIN_REQUIRED' } });
  const res = await fetchDoc(URL_PROTECTED, env);
  assert.equal(res.status, 302);
  const location = String(res.headers.get('location') || '');
  assert.ok(location.indexOf('/account/index.html') !== -1, 'location 错误：' + location);
  assert.equal(await res.text(), '', '未认证不得下发页面内容');
});

test('W7 账号被停用：302 到登录并带 disabled 标记', async () => {
  const env = envWith({ auth: { ok: false, status: 403, code: 'ACCOUNT_DISABLED' } });
  const res = await fetchDoc(URL_PROTECTED, env);
  assert.equal(res.status, 302);
  assert.ok(String(res.headers.get('location') || '').includes('disabled=1'));
});

test('W8 身份服务异常（非明确登出）：503 且不下发私有页面', async () => {
  const env = envWith({ auth: { ok: false, status: 500, code: 'INTERNAL' } });
  const res = await fetchDoc(URL_PROTECTED, env);
  assert.equal(res.status, 503);
  const cacheControl = String(res.headers.get('cache-control') || '').toLowerCase();
  assert.ok(cacheControl.includes('no-store'));
});

test('W9 账号 ID 格式非法：拒绝注入，返回阻断页', async () => {
  const env = envWith({ auth: { ok: true, account: { id: 'bad-id', role: 'user', status: 'active' } } });
  const res = await fetchDoc(URL_PROTECTED, env);
  assert.equal(res.status, 503);
  const html = await res.text();
  assert.ok(!html.includes('role-worldbook-bindings.js'), '非法身份不得下发应用页面');
});

test('W10 未知角色：拒绝注入', async () => {
  const env = envWith({ auth: { ok: true, account: { id: ACCOUNT_A, role: 'admin', status: 'active' } } });
  const res = await fetchDoc(URL_PROTECTED, env);
  assert.equal(res.status, 503);
});

test('W11 静态资源（非 HTML）不注入账号身份，但必须 no-store', async () => {
  const env = envWith({
    auth: activeUser,
    body: 'console.log(1)',
    contentType: 'application/javascript'
  });
  const res = await fetchDoc('https://mao.test/shared/js/phone/role-worldbook-bindings.js', env);
  assert.equal(res.status, 200, '静态脚本必须照常可加载，否则全站瘫痪');
  const html = await res.text();
  assert.equal(html, 'console.log(1)', '静态资源不得被改写注入');
  assert.ok(!html.includes('mao-account-id'), '静态资源不得携带账号身份');
  const cacheControl = String(res.headers.get('cache-control') || '').toLowerCase();
  assert.ok(cacheControl.includes('no-store'), '静态资源同样不得被缓存：' + cacheControl);
});

test('W12 页面缺少 <head>：拒绝注入而不是下发未隔离页面', async () => {
  const env = envWith({
    auth: activeUser,
    body: '<!doctype html><html><body>no head</body></html>'
  });
  const res = await fetchDoc(URL_PROTECTED, env);
  assert.equal(res.status, 503, '无 head 无法注入隔离，必须阻断');
  const html = await res.text();
  assert.ok(!html.includes('no head'), '阻断页不得包含原始页面内容');
});

/* ================= 三、R60：账号保护脚本与发布版本统一 ================= */

const RELEASE = 'a'.repeat(24);

/** 带真实发布清单的 env：/pwa-release.json 返回 release，scope 脚本返回真实 JS。 */
function envWithRelease({ auth = activeUser, body = PAGE, release = RELEASE } = {}) {
  const env = envWith({ auth, body });
  const assetFetch = env.ASSETS.fetch;
  env.ASSETS.fetch = async request => {
    const path = new URL(request.url).pathname;
    if (path === '/pwa-release.json') return Response.json({ release });
    if (path === '/shared/js/mao-account-scope.js') {
      return new Response('window.__MAO_ACCOUNT_SCOPE__={ready:false};', {
        headers: {
          'content-type': 'application/javascript; charset=utf-8',
          'cache-control': 'public, max-age=31536000, immutable'
        }
      });
    }
    return assetFetch(request);
  };
  return env;
}

test('W14 页面没有 build meta 时，注入的 scope 脚本仍绑定当前部署 release', async () => {
  const html = await (await fetchDoc(URL_PROTECTED, envWithRelease())).text();
  assert.match(html,
    new RegExp('mao-account-scope\\.js\\?v=5&mao_rev=' + RELEASE),
    'scope 脚本必须带上部署 release，不能只靠固定版本');
});

test('W15 旧发布页面请求 scope 脚本不会被 409：始终返回当前账号保护脚本', async () => {
  const env = envWithRelease();
  const res = await fetchDoc(
    'https://mao.test/shared/js/mao-account-scope.js?v=4&mao_rev=' + 'b'.repeat(24), env);
  assert.equal(res.status, 200, '旧 release 也必须拿到账号保护脚本，不得 409');
  const cacheControl = String(res.headers.get('cache-control') || '').toLowerCase();
  assert.ok(cacheControl.includes('no-store'), '账号保护脚本不得缓存：' + cacheControl);
  assert.equal(res.headers.get('x-mao-release'), RELEASE);
  assert.match(await res.text(), /__MAO_ACCOUNT_SCOPE__/);
});

test('W16 无 mao_rev 的 scope 请求同样 no-store 且不返回旧缓存头', async () => {
  const env = envWithRelease();
  const res = await fetchDoc('https://mao.test/shared/js/mao-account-scope.js?v=4', env);
  assert.equal(res.status, 200);
  assert.equal(String(res.headers.get('cache-control') || '').toLowerCase(), 'no-store');
});

/* ================= 四、公开页面不受影响 ================= */

test('W13 登录入口是公开页：不需要账号注入也能打开', async () => {
  const env = envWith({
    auth: { ok: false, status: 401, code: 'LOGIN_REQUIRED' },
    body: '<!doctype html><html><head><meta charset="utf-8"></head><body>login</body></html>'
  });
  const res = await fetchDoc('https://mao.test/account/index.html', env);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('login'));
  assert.ok(!html.includes('mao-account-id'), '公开登录页不应被注入账号身份');
});

 test('old account script URL serves the same canonical guard without a second wrapper or cache',async()=>{
  const env=envWithRelease();const old=await fetchDoc('https://mao.test/account/account-scope.js?v=2',env);
  const current=await fetchDoc('https://mao.test/shared/js/mao-account-scope.js?v=5',env);
  assert.equal(old.status,200);assert.equal(await old.text(),await current.text());assert.equal(old.headers.get('cache-control'),'no-store');
  const page=await (await fetchDoc(URL_PROTECTED,env)).text();
  assert.equal((page.match(/data-mao-account-scope/g)||[]).length,1);assert.match(page,/name="mao-storage-generation" content="dual-v1"/);
 });
