import { chromium } from 'playwright';
const ORIGIN = 'http://127.0.0.1:5173';
const br = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
await ctx.route('**/*', r => { const u = r.request().url(); if (!u.startsWith(ORIGIN)) return r.abort(); if (u.includes('/api/')) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); return r.continue(); });
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };
const errs = [];

const p = await ctx.newPage();
p.on('pageerror', e => errs.push(e.message.slice(0, 100)));

// 注入真实形态数据：角色 + 赴约历史（mode:'date'）+ 世界书绑定
await p.addInitScript(() => {
  const role = { id: 'TEST_date_role', name: '静寂观测员', persona: '安静', avatar: '' };
  localStorage.setItem('ai_custom_characters', JSON.stringify([role]));
  localStorage.setItem('chat_history_TEST_date_role', JSON.stringify([
    { role: 'assistant', content: 'TEST_历史对白一', mode: 'date', time: Date.now() - 60000 },
    { role: 'user', content: 'TEST_历史对白二', mode: 'date', time: Date.now() - 30000 }
  ]));
  localStorage.setItem('phone_current_contact', 'TEST_date_role');
  // 世界书绑定（项目真实键格式）
  localStorage.setItem('role_worldbook_bindings', JSON.stringify({ TEST_date_role: ['wb_TEST'] }));
  localStorage.setItem('worldbooks', JSON.stringify([{ id: 'wb_TEST', name: 'TEST世界书', entries: [{ keys: ['观测站'], content: 'TEST世界书内容' }] }]));
});

await p.goto(ORIGIN + '/chat/date/date.html?roleId=TEST_date_role', { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1600);

// 1) 场景/角色上下文
const ctxInfo = await p.evaluate(() => {
  const byline = document.getElementById('byline');
  const name = byline?.querySelector('.scene-name')?.textContent?.trim() || '';
  const story = document.getElementById('story');
  return { name, storyLen: story?.innerHTML.length || 0, hasScene: !!document.querySelector('.scene-header,.masthead'), title: document.title };
});
check('① 角色/场景上下文加载', ctxInfo.storyLen > 100 && ctxInfo.hasScene, JSON.stringify(ctxInfo).slice(0, 140));

// 2) 历史续接：历史对白出现在场景里
const histVisible = await p.evaluate(() => (document.getElementById('story')?.textContent || '').includes('TEST_历史对白'));
check('② 聊天历史续接到赴约场景', histVisible);

// 3) 世界书绑定加载
const wb = await p.evaluate(() => {
  const api = window.RoleWorldbookBindings || window.roleWordbookBindings;
  let list = null;
  try { list = api && typeof api.list === 'function' ? api.list('TEST_date_role') : null; } catch (e) {}
  return { api: typeof api, list, raw: localStorage.getItem('role_worldbook_bindings')?.slice(0, 60) };
});
check('③ 角色世界书绑定可读', wb.api !== 'undefined' && (Array.isArray(wb.list) ? wb.list.length > 0 : !!wb.raw), JSON.stringify(wb).slice(0, 140));

// 4) 生成与发送：输入并提交，观察是否有真实反馈（无 Key 时不得假成功）
const beforeLen = await p.evaluate(() => document.getElementById('story')?.innerHTML.length || 0);
const inputSel = await p.evaluate(() => {
  const c = document.getElementById('dateInput') || document.querySelector('#dateForm input, #dateForm textarea, .scene-input, #sceneInput');
  return c ? (c.id || c.className) : null;
});
let sendResult = { inputFound: !!inputSel };
if (inputSel) {
  await p.evaluate(() => {
    const c = document.getElementById('dateInput') || document.querySelector('#dateForm input, #dateForm textarea, .scene-input, #sceneInput');
    c.value = 'TEST_赴约输入';
    c.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // 点发送
  await p.evaluate(() => {
    const btn = document.getElementById('sendBtn') || document.querySelector('#dateForm button[type=submit], .scene-send, #dateSend');
    if (btn) btn.click();
  });
  await p.waitForTimeout(2500);
  sendResult = await p.evaluate(() => ({
    inputFound: true,
    afterLen: document.getElementById('story')?.innerHTML.length || 0,
    userMsgShown: (document.getElementById('story')?.textContent || '').includes('TEST_赴约输入'),
    hasErrorText: /失败|错误|网络|API|未配置|未连接/i.test(document.body.innerText.slice(0, 3000))
  }));
  check('④ 发送有真实反馈（入消息区或明确失败提示）', sendResult.userMsgShown || sendResult.hasErrorText, JSON.stringify(sendResult));
} else {
  check('④ 发送控件定位', false, '未找到输入控件');
}

// 5) 设置与落雪开关持久化：V5 抽屉切换 → 刷新恢复
await p.evaluate(() => { const b = document.getElementById('writingBtn'); if (b) b.click(); });
await p.waitForTimeout(700);
const drawerOpen = await p.evaluate(() => document.querySelector('.page.sys-root')?.classList.contains('drawer-open') || !!document.querySelector('#drawer.active,.v5-scene.drawer-open'));
await p.evaluate(() => { const t = document.getElementById('snowToggle'); if (t) t.click(); });
await p.waitForTimeout(400);
const snowStored = await p.evaluate(() => { try { return JSON.parse(localStorage.getItem('date_v5_scene_opts') || '{}').snow; } catch (e) { return 'ERR'; } });
await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForTimeout(1400);
const snowAfterReload = await p.evaluate(() => {
  const btn = document.getElementById('snowToggle');
  let stored = null;
  try { stored = JSON.parse(localStorage.getItem('date_v5_scene_opts') || '{}').snow; } catch (e) {}
  return { stored, btnText: btn?.textContent || '' };
});
check('⑤ 设置抽屉可用 + 落雪开关持久化', drawerOpen && snowStored !== 'ERR' && snowAfterReload.stored === snowStored, JSON.stringify({ drawerOpen, snowStored, snowAfterReload }));

// 6) 返回链路
const backInfo = await p.evaluate(() => { const a = document.getElementById('backLink'); return { exists: !!a, href: a?.getAttribute('href') || '' }; });
await p.evaluate(() => { const a = document.getElementById('backLink'); if (a) a.click(); });
await p.waitForTimeout(1600);
const afterBack = await p.evaluate(() => location.pathname + location.search);
check('⑥ 返回控件存在且成功离开赴约页', backInfo.exists && afterBack !== '/chat/date/date.html?roleId=TEST_date_role' && !/date\.html$/.test(afterBack), `href=${backInfo.href} after=${afterBack}`);

check('零 JS 错误', errs.length === 0, errs.join('|'));
console.log('RESULT pass=' + pass + ' fail=' + fail);
await br.close();
