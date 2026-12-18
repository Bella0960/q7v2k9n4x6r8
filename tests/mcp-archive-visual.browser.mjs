/* 第三轮 P1：MCP 连接中心 Archive Cold Minimal 视觉层 + 真实业务绑定验收。
 * 运行：npm run build && node tests/mcp-archive-visual.browser.mjs
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const server = await startPwaBuiltServer();
const endpoint = 'https://mcp.example.com/visual';
const token = 'visual-credential-never-real';
const STORE_FALLBACK = 'maomao_mcp_connections_v1';
let browser;
try {
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  let calls = [];
  let mode = 'ok';
  let holdInit = false, releaseInit = null, initStarted;
  const initGate = new Promise(r => { initStarted = r; });
  const headers = {
    'access-control-allow-origin': server.origin,
    'access-control-allow-methods': 'POST, DELETE, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
    'access-control-expose-headers': 'mcp-session-id'
  };
  await ctx.route('**/*', async route => {
    const req = route.request();
    if (req.url() !== endpoint) return req.url().startsWith(server.origin + '/') ? route.continue() : route.abort();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (req.method() === 'DELETE') return route.fulfill({ status: 200, headers, body: '' });
    const m = req.postDataJSON();
    calls.push({ method: m.method, authorization: req.headers().authorization });
    if (m.method === 'initialize' && holdInit) { initStarted(); await new Promise(r => { releaseInit = r; }); }
    if (mode === 'fail') return route.fulfill({ status: 500, headers, body: 'down' });
    if (m.method === 'notifications/initialized') return route.fulfill({ status: 202, headers, body: '' }).catch(() => {});
    let result;
    if (m.method === 'initialize') result = { protocolVersion: '2025-03-26', serverInfo: { name: 'Synthetic', version: '1' } };
    else if (m.method === 'tools/list') result = { tools: [{ name: 'lookup', description: 'Mock <b>desc</b>', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false } }] };
    else if (m.method === 'tools/call') result = { content: [{ type: 'text', text: '<script>window.__mcpXss=1<\/script>ok' }] };
    else return route.abort();
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) }).catch(() => {});
  });

  await page.goto(server.origin + '/index.html');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'role-a', name: '角色 A' }]));
  });

  // 1) 空状态 / 视觉层
  await page.goto(server.origin + '/settings/mcp-connections.html');
  const idle = await page.evaluate(() => {
    const phone = document.querySelector('.phone');
    const title = document.querySelector('.nav-title');
    const pr = phone.getBoundingClientRect(), tr = title.getBoundingClientRect();
    const cs = id => getComputedStyle(document.querySelector(id));
    return {
      paper: getComputedStyle(phone).backgroundColor,
      paperVar: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),
      titleFont: cs('.nav-title').fontFamily,
      backFont: cs('.nav-back').fontFamily,
      titleCenterDelta: Math.abs((tr.left + tr.right) / 2 - (pr.left + pr.right) / 2),
      navPos: cs('.topnav').position,
      back: document.querySelector('.nav-back').textContent.trim(),
      right: document.querySelector('.nav-right').textContent.trim(),
      title: title.textContent.trim(),
      badge: document.querySelector('#connStatus').textContent.trim(),
      hero: document.querySelector('#heroState').textContent.trim(),
      state: document.querySelector('#connStateText').textContent.trim(),
      saved: document.querySelector('#savedList').textContent.trim(),
      savedCount: document.querySelector('#savedCount').textContent.trim(),
      toolsVisible: !!document.querySelector('#toolsPanel').offsetParent,
      sections: [...document.querySelectorAll('.section-title')].map(e => e.textContent.trim()),
      secTitle: document.querySelector('.sec-title').textContent.trim(),
      footer: document.querySelector('.footer-note').textContent.replace(/\s+/g, ' ').trim(),
      btnMain: document.querySelector('#connectBtn').textContent.trim(),
      btnSubDisabled: document.querySelector('#disconnectBtn').disabled
    };
  });
  assert.equal(idle.paper, 'rgb(247, 247, 247)');
  assert.equal(idle.paperVar, '#f7f7f7');
  assert.match(idle.titleFont, /Songti|STSong|Noto Serif|SimSun/);
  assert.match(idle.backFont, /Courier New/);
  assert.ok(idle.titleCenterDelta < 2, '标题应绝对居中，误差 ' + idle.titleCenterDelta);
  assert.equal(idle.navPos, 'sticky');
  assert.equal(idle.back, '[ 返回 ]');
  assert.equal(idle.right, '[ 清除凭据 ]');
  assert.equal(idle.title, 'MCP 连接中心MCP');
  assert.equal(idle.badge, '[ OFFLINE ]');
  assert.equal(idle.hero, 'GATEWAY / READY');
  assert.equal(idle.state, '尚未连接');
  assert.equal(idle.saved, '尚未保存连接');
  assert.equal(idle.savedCount, '00');
  assert.equal(idle.toolsVisible, false, '未连接时不得出现工具列表');
  assert.deepEqual(idle.sections, ['连接服务', '已保存的服务']);
  assert.equal(idle.secTitle, '安全说明');
  assert.equal(idle.footer, 'ARCHIVE COLD MINIMAL MCP CONNECTION CENTER');
  assert.equal(idle.btnMain, '[ 连接并读取工具 ]');
  assert.equal(idle.btnSubDisabled, true);
  console.log('PASS idle visual layer');

  // 2) Token 显示/隐藏入口
  await page.locator('#serverToken').fill('abc');
  await page.locator('#tokenToggle').click();
  assert.equal(await page.locator('#serverToken').getAttribute('type'), 'text');
  assert.equal((await page.locator('#tokenToggle').innerText()).trim(), '[ EXPOSED ]');
  await page.locator('#tokenToggle').click();
  assert.equal(await page.locator('#serverToken').getAttribute('type'), 'password');
  assert.equal((await page.locator('#tokenToggle').innerText()).trim(), '[ SECURED ]');
  console.log('PASS token reveal toggle');

  // 3) 连接中 → 真实连接成功（ONLINE 只在真实成功后出现）
  holdInit = true;
  await page.locator('#serverName').fill('Synthetic');
  await page.locator('#serverUrl').fill(endpoint);
  await page.locator('#serverToken').fill(token);
  await page.locator('#connectBtn').click();
  await initGate;
  const linking = await page.evaluate(() => ({
    badge: document.querySelector('#connStatus').textContent.trim(),
    hero: document.querySelector('#heroState').textContent.trim(),
    state: document.querySelector('#connStateText').textContent.trim(),
    badgeOn: document.querySelector('#connStatus').classList.contains('on'),
    linking: document.querySelector('#connState').classList.contains('linking'),
    toolsVisible: !!document.querySelector('#toolsPanel').offsetParent,
    rows: document.querySelectorAll('.tool-row').length
  }));
  assert.equal(linking.badge, '[ LINKING ]');
  assert.equal(linking.hero, 'GATEWAY / LINKING');
  assert.match(linking.state, /正在连接/);
  assert.equal(linking.badgeOn, false);
  assert.equal(linking.linking, true);
  assert.equal(linking.toolsVisible, false);
  assert.equal(linking.rows, 0);
  assert.ok(calls.some(c => c.method === 'initialize' && c.authorization === 'Bearer ' + token));
  holdInit = false;
  releaseInit?.();
  await page.locator('#toolsPanel:not(.hidden)').waitFor();
  const online = await page.evaluate(() => ({
    badge: document.querySelector('#connStatus').textContent.trim(),
    badgeOn: document.querySelector('#connStatus').classList.contains('on'),
    hero: document.querySelector('#heroState').textContent.trim(),
    state: document.querySelector('#connStateText').textContent.trim(),
    onlineClass: document.querySelector('#connState').classList.contains('online'),
    tokenValue: document.querySelector('#serverToken').value,
    tokenType: document.querySelector('#serverToken').type,
    rows: document.querySelectorAll('.tool-row').length,
    name: document.querySelector('.tool-row .tool-name').textContent,
    id: document.querySelector('.tool-row .tool-id').textContent,
    desc: document.querySelector('.tool-row .tool-desc').textContent,
    rowHtml: document.querySelector('.tool-row .tool-desc').innerHTML,
    schemaText: document.querySelector('.tool-schema-body').textContent,
    btnMain: document.querySelector('#connectBtn').textContent.trim(),
    btnSubDisabled: document.querySelector('#disconnectBtn').disabled,
    serverInfo: document.querySelector('#serverInfo').textContent,
    savedName: document.querySelector('.saved-item .saved-name').textContent,
    savedUrl: document.querySelector('.saved-item .saved-url').textContent,
    savedDel: document.querySelector('.saved-item .saved-del').textContent.trim(),
    savedCount: document.querySelector('#savedCount').textContent.trim(),
    store: localStorage.getItem('maomao_mcp_connections_v1')
  }));
  assert.equal(online.badge, '[ ONLINE ]');
  assert.equal(online.badgeOn, true);
  assert.equal(online.hero, 'GATEWAY / LINKED');
  assert.equal(online.state, '已连接 · 发现 1 个工具。');
  assert.equal(online.onlineClass, true);
  assert.equal(online.tokenValue, '');
  assert.equal(online.tokenType, 'password');
  assert.equal(online.rows, 1);
  assert.equal(online.name, 'lookup');
  assert.equal(online.id, 'TOOL.01');
  assert.equal(online.desc, 'Mock <b>desc</b>', '服务端文字只能作为文本渲染');
  assert.equal(online.rowHtml, 'Mock &lt;b&gt;desc&lt;/b&gt;');
  assert.match(online.schemaText, /"query"/);
  assert.equal(online.btnMain, '[ 重新连接 ]');
  assert.equal(online.btnSubDisabled, false);
  assert.match(online.serverInfo, /Synthetic/);
  assert.equal(online.savedName, 'Synthetic');
  assert.equal(online.savedUrl, endpoint);
  assert.equal(online.savedDel, '[ 移除 ]');
  assert.equal(online.savedCount, '01');
  assert.ok(online.store.includes(endpoint) && !online.store.includes(token), 'Token 不得写入本地存储');
  console.log('PASS linking and real online state');

  // 4) 工具调用：参数校验、逐次确认、结果纯文本
  await page.locator('.tool-input').fill('{bad');
  await page.locator('[data-call]').click();
  await page.waitForFunction(() => !document.querySelector('[data-result]').classList.contains('hidden'));
  assert.match(await page.locator('[data-result]').innerText(), /JSON|参数/);
  assert.equal(calls.filter(c => c.method === 'tools/call').length, 0);
  await page.locator('.tool-input').fill('{"query":"synthetic"}');
  page.once('dialog', d => d.dismiss());
  await page.locator('[data-call]').click();
  assert.equal(calls.filter(c => c.method === 'tools/call').length, 0, '取消确认不得调用');
  page.once('dialog', d => d.accept());
  await page.locator('[data-call]').click();
  await page.waitForFunction(() => document.querySelector('[data-result]').textContent.includes('__mcpXss'));
  assert.equal(calls.filter(c => c.method === 'tools/call').length, 1);
  assert.equal(await page.locator('[data-result] script').count(), 0);
  assert.equal(await page.evaluate(() => window.__mcpXss), undefined);
  assert.equal((await page.locator('[data-call]').innerText()).trim(), '[ 再次调用 ]');
  assert.match(await page.evaluate(() => getComputedStyle(document.querySelector('[data-result]')).fontFamily), /Songti|STSong|Noto Serif|SimSun/);
  console.log('PASS call confirm + text-only result');

  // 5) 角色授权：选中角色后按钮启用，授权后状态切换
  await page.locator('#permissionRole').selectOption('role-a');
  await page.waitForFunction(() => document.querySelector('[data-permission-action]').disabled === false);
  page.once('dialog', d => d.accept());
  await page.locator('[data-permission-action]').click();
  await page.waitForFunction(() => document.querySelector('[data-permission-action]').dataset.granted === 'true');
  assert.match(await page.locator('[data-permission-action]').innerText(), /撤销角色授权/);
  assert.match(await page.locator('[data-permission-status]').innerText(), /已获准/);
  console.log('PASS role permission visual binding');

  // 6) 刷新后：已保存列表仍在，连接不保留（凭据只存在页面内存）
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.saved-item');
  const afterReload = await page.evaluate(() => ({
    badge: document.querySelector('#connStatus').textContent.trim(),
    hero: document.querySelector('#heroState').textContent.trim(),
    state: document.querySelector('#connStateText').textContent.trim(),
    toolsVisible: !!document.querySelector('#toolsPanel').offsetParent,
    savedName: document.querySelector('.saved-item .saved-name').textContent,
    savedCount: document.querySelector('#savedCount').textContent.trim(),
    tokenValue: document.querySelector('#serverToken').value
  }));
  assert.equal(afterReload.badge, '[ OFFLINE ]');
  assert.equal(afterReload.hero, 'GATEWAY / READY');
  assert.equal(afterReload.state, '尚未连接');
  assert.equal(afterReload.toolsVisible, false);
  assert.equal(afterReload.savedName, 'Synthetic');
  assert.equal(afterReload.savedCount, '01');
  assert.equal(afterReload.tokenValue, '');
  console.log('PASS reload: saved persists, session does not');

  // 7) 载入已保存服务
  await page.locator('.saved-main').click();
  assert.equal(await page.locator('#serverName').inputValue(), 'Synthetic');
  assert.equal(await page.locator('#serverUrl').inputValue(), endpoint);
  assert.equal((await page.locator('#connStateText').innerText()).trim(), '已载入地址。请重新输入令牌并连接。');
  console.log('PASS load saved service');

  // 8) 失败状态：不得显示 ONLINE，不得有工具
  mode = 'fail';
  await page.locator('#serverToken').fill(token);
  await page.locator('#connectBtn').click();
  await page.waitForFunction(() => document.querySelector('#connStatus').textContent.trim() === '[ FAILED ]');
  const failed = await page.evaluate(() => ({
    hero: document.querySelector('#heroState').textContent.trim(),
    badgeOn: document.querySelector('#connStatus').classList.contains('on'),
    error: document.querySelector('#connState').classList.contains('error'),
    state: document.querySelector('#connStateText').textContent.trim(),
    toolsVisible: !!document.querySelector('#toolsPanel').offsetParent,
    rows: document.querySelectorAll('.tool-row').length,
    token: document.querySelector('#serverToken').value
  }));
  assert.equal(failed.hero, 'GATEWAY / READY');
  assert.equal(failed.badgeOn, false);
  assert.equal(failed.error, true);
  assert.ok(failed.state.length > 0);
  assert.equal(failed.toolsVisible, false);
  assert.equal(failed.rows, 0);
  assert.equal(failed.token, '');
  console.log('PASS failure state shows no ONLINE and no fake tools');

  // 9) 清除凭据：真正断开并清空内存凭据
  mode = 'ok';
  await page.locator('#serverToken').fill(token);
  await page.locator('#connectBtn').click();
  await page.locator('#toolsPanel:not(.hidden)').waitFor();
  await page.locator('#clearSessionBtn').click();
  const cleared = await page.evaluate(() => ({
    token: document.querySelector('#serverToken').value,
    type: document.querySelector('#serverToken').type,
    toggle: document.querySelector('#tokenToggle').textContent.trim(),
    badge: document.querySelector('#connStatus').textContent.trim(),
    hero: document.querySelector('#heroState').textContent.trim(),
    toolsVisible: !!document.querySelector('#toolsPanel').offsetParent,
    state: document.querySelector('#connStateText').textContent.trim(),
    toast: document.querySelector('.toast') ? document.querySelector('.toast').textContent.trim() : ''
  }));
  assert.equal(cleared.token, '');
  assert.equal(cleared.type, 'password');
  assert.equal(cleared.toggle, '[ SECURED ]');
  assert.equal(cleared.badge, '[ OFFLINE ]');
  assert.equal(cleared.hero, 'GATEWAY / READY');
  assert.equal(cleared.toolsVisible, false);
  assert.match(cleared.state, /凭据已清除/);
  assert.equal(cleared.toast, '页面内存凭据已清除');
  console.log('PASS clear credentials resets session and field');

  // 10) 移除已保存服务
  await page.locator('[data-remove]').click();
  await page.waitForFunction(() => document.querySelector('#savedList').textContent.includes('尚未保存连接'));
  assert.equal((await page.locator('#savedCount').innerText()).trim(), '00');
  assert.equal(await page.evaluate(k => localStorage.getItem(k), STORE_FALLBACK), '[]');
  console.log('PASS remove saved service');

  // 11) 返回链路：从设置进入，[ 返回 ] 回设置页
  await page.goto(server.origin + '/settings/settings.html', { waitUntil: 'load' });
  await page.goto(server.origin + '/settings/mcp-connections.html', { waitUntil: 'load' });
  await page.locator('#navBack').click();
  await page.waitForURL(u => u.pathname.endsWith('/settings/settings.html'));
  console.log('PASS back returns to settings');

  // 12) 多尺寸：无横向溢出、标题居中、三项互不重叠、无掉边
  const widths = [[360, 640], [375, 667], [390, 844], [393, 852], [412, 915], [430, 932], [600, 960], [768, 1024]];
  for (const [w, h] of widths) {
    const p = await ctx.newPage();
    await p.setViewportSize({ width: w, height: h });
    await p.goto(server.origin + '/settings/mcp-connections.html', { waitUntil: 'load' });
    // 等 native-feel 的入场转场结束（转场期间 html 会带 translateX，不是布局问题）
    await p.waitForFunction(() => !document.documentElement.className.includes('nf-enter'));
    await p.waitForTimeout(80);
    const m = await p.evaluate(() => {
      const phone = document.querySelector('.phone');
      const scroll = document.querySelector('.scroll');
      const pr = phone.getBoundingClientRect(), sr = scroll.getBoundingClientRect();
      const back = document.querySelector('.nav-back').getBoundingClientRect();
      const title = document.querySelector('.nav-title').getBoundingClientRect();
      const right = document.querySelector('.nav-right').getBoundingClientRect();
      return {
        vw: window.innerWidth, vh: window.innerHeight,
        docOverflow: document.documentElement.scrollWidth - window.innerWidth,
        phoneLeft: pr.left, phoneRight: pr.right, phoneW: pr.width, phoneH: pr.height,
        scrollBottom: sr.bottom, scrollTop: sr.top,
        titleCenterDelta: Math.abs((title.left + title.right) / 2 - (pr.left + pr.right) / 2),
        overlapL: back.right - title.left, overlapR: title.right - right.left
      };
    });
    assert.ok(m.docOverflow <= 0, `${w}: 横向溢出 ${m.docOverflow}`);
    assert.ok(m.phoneLeft >= -0.5 && m.phoneRight <= w + 0.5, `${w}: 页面左右掉边`);
    assert.ok(m.phoneW <= 430.5, `${w}: 超过 430 限宽`);
    assert.ok(Math.abs(m.scrollBottom - h) < 1.5 && Math.abs(m.scrollTop) < 1.5, `${w}: 壳层高度不等于视口 ${m.scrollTop}-${m.scrollBottom}`);
    assert.ok(Math.abs(m.phoneH - h) < 1.5, `${w}: phone 高度不等于视口`);
    assert.ok(m.titleCenterDelta < 2, `${w}: 标题不居中`);
    assert.ok(m.overlapL < 0 && m.overlapR < 0, `${w}: 顶栏文字重叠 L${m.overlapL} R${m.overlapR}`);
    await p.close();
  }
  console.log('PASS size matrix 360/375/390/393/412/430/600/768');

  assert.deepEqual(errors, [], '页面不应有脚本异常');
  console.log('ALL PASS mcp-archive-visual');
} finally {
  await browser?.close();
  await new Promise(r => setTimeout(r, 50));
  server?.close?.();
}