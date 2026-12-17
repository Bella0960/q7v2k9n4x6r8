/* 设置 V9 第二阶段：04 云端设备 / 08 MCP 外部工具 / 09 角色偏好 真实链路 */
import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const BASE = ORIGIN + '/settings/settings.html';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block', permissions: [] });
await ctx.route('**/*', route => {
  const u = route.request().url();
  if (!u.startsWith(ORIGIN)) return route.abort();
  if (u.includes('/api/')) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
  return route.continue();
});
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];
const p = await ctx.newPage();
p.on('pageerror', e => errs.push(e.message.slice(0, 100)));
await p.addInitScript(() => {
  if (localStorage.getItem('TEST_V9_S2') === '1') return;
  localStorage.setItem('TEST_V9_S2', '1');
  localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'ROLE_A', name: 'Aki' }, { id: 'ROLE_B', name: 'Amber' }]));
  localStorage.setItem('chat_proactive_contact_ROLE_A', 'true');
  localStorage.setItem('chat_proactive_contact_ROLE_B', 'false');
  localStorage.setItem('maomao_mcp_connections_v1', JSON.stringify([{ id: 'mcp_seed1', name: 'SEED MCP', url: 'https://mcp.maomao.dev/rpc', updatedAt: Date.now() }]));
});
await p.goto(BASE, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(700);
const enter = async (index, key) => {
  for (let attempt = 0; attempt < 3; attempt++) {
    await p.evaluate(() => { if (window.backToIndex) backToIndex(); });
    await p.waitForTimeout(650);
    await p.evaluate(i => { const items = document.querySelectorAll('.lp-item'); if (items[i]) items[i].click(); }, index);
    await p.waitForTimeout(1300);
    const ok = await p.evaluate(k => {
      const host = document.querySelector('.v9-shadow-host[data-v9-page="' + k + '"]');
      return !!(host && host.shadowRoot);
    }, key);
    if (ok) return true;
  }
  return false;
};
const inPage = (key, fn) => p.evaluate(([k, src]) => {
  const root = document.querySelector('.v9-shadow-host[data-v9-page="' + k + '"]').shadowRoot;
  return new Function('root', 'return (' + src + ')(root)')(root);
}, [key, fn.toString()]);
const store = k => p.evaluate(key => { try { return localStorage.getItem(key); } catch (e) { return null; } }, k);

/* ---------- 04 云端与设备 ---------- */
check('04 页挂载', await enter(3, '04'));
const h04 = await inPage('04', root => {
  const push = root.getElementById('pushSwitch');
  const contact = root.getElementById('contactSwitch');
  return {
    push: push ? push.getAttribute('aria-pressed') : null,
    pushState: root.getElementById('pushState').textContent,
    contact: contact ? contact.getAttribute('aria-pressed') : null,
    contactState: root.getElementById('contactState').textContent,
    diag: root.getElementById('diagState').textContent
  };
});
check('04 主动联系开关回填真实角色配置（ROLE_A=true）', h04.contact === 'true' && h04.contactState.includes('ON'), JSON.stringify(h04));
check('04 推送未授权时显示 OFF（通知权限真实态）', h04.push === 'false' && h04.pushState.includes('OFF'), JSON.stringify({ push: h04.push, state: h04.pushState }));

// 新增一个「从未单独设置」的角色，用于验证全局开关只作为默认值
await p.evaluate(() => {
  const list = JSON.parse(localStorage.getItem('ai_custom_characters') || '[]');
  if (!list.some(role => role.id === 'ROLE_C')) list.push({ id: 'ROLE_C', name: 'Nova' });
  localStorage.setItem('ai_custom_characters', JSON.stringify(list));
});
await inPage('04', root => {
  const contact = root.getElementById('contactSwitch');
  if (contact) contact.click();
  const save = root.getElementById('saveSettings');
  if (save) save.click();
});
await p.waitForTimeout(700);
const contactA = await store('chat_proactive_contact_ROLE_A');
const contactB = await store('chat_proactive_contact_ROLE_B');
const contactC = await store('chat_proactive_contact_ROLE_C');
const saveState = await inPage('04', root => root.getElementById('toast').textContent);
check('04 全局关闭不覆盖角色已设的独立偏好（A=true / B=false 保持）',
  contactA === 'true' && contactB === 'false', JSON.stringify({ contactA, contactB, saveState }));
const master = JSON.parse(await store('cloud_devices') || '{}').contact;
check('04 全局关闭写入总闸，未设置角色保留继承状态', master === false && contactC === null, JSON.stringify({ master, contactC }));

// 推送：无权限点击后必须回退为 OFF 并提示，不得假成功
await inPage('04', root => {
  const push = root.getElementById('pushSwitch');
  if (push) push.click();
  const save = root.getElementById('saveSettings');
  if (save) save.click();
});
await p.waitForTimeout(700);
const pushState = await inPage('04', root => ({ pressed: root.getElementById('pushSwitch').getAttribute('aria-pressed'), toast: root.getElementById('toast').textContent }));
const storedPush = JSON.parse(await store('cloud_devices') || '{}').push;
check('04 无通知权限的推送不得保存为开启', storedPush === false && pushState.pressed === 'false', JSON.stringify({ pushState, storedPush }));
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(900);

/* ---------- 08 外部工具（MCP 真实连接配置） ---------- */
check('08 页挂载', await enter(7, '08'));
const h08 = await inPage('08', root => ({
  rows: root.querySelectorAll('.service-row').length,
  text: root.getElementById('serviceList').textContent.slice(0, 80),
  empty: root.getElementById('serviceEmpty').hidden
}));
check('08 真实 MCP 连接列表回填（种子 1 条，空态已隐藏）', h08.rows === 1 && h08.empty === true && /SEED MCP/.test(h08.text), JSON.stringify(h08));

// 新增一个合法 MCP 服务 → 写 maomao_mcp_connections_v1
await inPage('08', root => {
  root.getElementById('addService').click();
  root.getElementById('serviceName').value = 'REAL MCP 02';
  root.getElementById('serviceUrl').value = 'https://mcp.maomao.dev/second';
  root.getElementById('serviceForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});
await p.waitForTimeout(800);
const mcpRows = JSON.parse(await store('maomao_mcp_connections_v1') || '[]');
check('08 新增服务真实写入 MCP 连接契约（id/name/url/updatedAt）',
  mcpRows.length === 2 && mcpRows.every(r => /^mcp_/.test(r.id) && r.name && /^https:\/\//.test(r.url) && Number.isSafeInteger(r.updatedAt)),
  JSON.stringify(mcpRows));

// 非法地址（http）必须拒绝
await inPage('08', root => {
  root.getElementById('addService').click();
  root.getElementById('serviceName').value = 'BAD';
  root.getElementById('serviceUrl').value = 'http://insecure.maomao.dev/rpc';
  root.getElementById('serviceForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});
await p.waitForTimeout(800);
const mcpRows2 = JSON.parse(await store('maomao_mcp_connections_v1') || '[]');
check('08 非 HTTPS 服务被拒绝且不写入', mcpRows2.length === 2, JSON.stringify(mcpRows2.map(r => r.url)));

// 真实消费：mcp-connections.html 读到同一列表
const mcpPage = await ctx.newPage();
mcpPage.on('pageerror', e => errs.push('mcp:' + e.message.slice(0, 80)));
await mcpPage.goto(ORIGIN + '/settings/mcp-connections.html', { waitUntil: 'domcontentloaded' });
await mcpPage.waitForTimeout(1400);
const mcpRead = await mcpPage.evaluate(() => ({
  saved: (() => { try { return JSON.parse(localStorage.getItem('maomao_mcp_connections_v1') || '[]').length; } catch (e) { return -1; } })(),
  rows: document.querySelectorAll('.service-row, [data-service-id], #serviceList li').length,
  body: document.body.textContent.includes('REAL MCP 02')
}));
check('08 MCP 管理页读取同一连接配置', mcpRead.saved === 2 && (mcpRead.rows > 0 || mcpRead.body), JSON.stringify(mcpRead));
await mcpPage.close();
await p.evaluate(() => window.backToIndex && window.backToIndex());
await p.waitForTimeout(900);

/* 09 角色独立偏好子页：签收页脚本未实现角色列表与切换（roleSelect 无绑定、roleDraft 无数据源），
 * 属缺实现控件，按纪律登记交所有者裁定，不以 UI 操作伪造落库。 */
check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
