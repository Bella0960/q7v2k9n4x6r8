/**
 * B03-03 R39-B：普通账号跨标签世界书同步 · 真实浏览器回归
 *
 * 真实性保证：
 *   1. 账号身份与 scope 运行时通过 **HTML 响应层注入**（等同于 Worker 的
 *      injectAccountScope），meta 与 /shared/js/mao-account-scope.js 位于
 *      <head> 内、页面自身脚本之前。
 *   2. 使用仓库真实的 shared/js/mao-account-scope.js 与
 *      shared/js/phone/role-worldbook-bindings.js，不 mock StorageEvent。
 *   3. StorageEvent.key 由浏览器原生产生（普通账号为物理键）。
 *
 * 场景：
 *   1. 同账号 A 两标签：聊天设置改挂载 → 角色档案编辑器跟随（含取消）
 *   2. 同账号 A：phone_worldbooks / ai_custom_characters 事件仍触发；无关键不触发
 *   3. 同账号 B 用相同 roleId：读不到 A 的挂载；B 写入不触发 A、不改 A 数据
 *   4. 唯一 super_admin：继续用创作者原生逻辑键，跨标签同步不回归
 *   5. 本地未保存草稿：另一标签修改不得静默覆盖，保留冲突提示
 *   6. scope 缺失 / 身份不匹配：storageKey fail-closed，不生成无前缀键
 *
 * 运行：node tests/worldbook-storage-sync-account.r39.browser.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.WB_BASE || 'http://127.0.0.1:8899';
const ACCOUNT_A = 'MAO-AAAAAAAAAAAA';
const ACCOUNT_B = 'MAO-BBBBBBBBBBBB';
const FOUNDER = 'MAO-FOUNDER000001';
const ROLE = 'role_a';
const NS = id => '__mao_account_v1__' + encodeURIComponent(id) + '__';

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + detail));
}

const SEED = {
  ai_custom_characters: JSON.stringify([
    { id: 'role_a', name: '阿甲', persona: '阿甲是普通人', tone: '', worldBookIds: [] },
    { id: 'role_b', name: '阿乙', persona: '阿乙是普通人', tone: '', worldBookIds: [] }
  ]),
  phone_worldbooks: JSON.stringify([
    { id: 'g_common', title: '公共设定', scope: 'global', content: '公共背景' },
    { id: 'la', title: 'A私设', scope: 'local', content: 'A秘密' },
    { id: 'lb', title: 'B私设', scope: 'local', content: 'B秘密' }
  ]),
  worldbook_categories: '[]',
  phone_current_contact: 'role_a'
};

/** 只在缺失时写入，避免第二标签打开时重置第一标签已产生的改动 */
const SEED_SCRIPT = `(function(){try{var d=${JSON.stringify(SEED)};` +
  `for(var k in d){if(d.hasOwnProperty(k)&&window.localStorage.getItem(k)===null){` +
  `window.localStorage.setItem(k,d[k]);}}}catch(e){}})();`;

/**
 * 复刻 Worker injectAccountScope：把 meta 与 scope 脚本插到 <head> 之后，
 * 保证它们先于页面应用脚本执行。
 */
function injectScope(html, { accountId, role, runScope }) {
  const tags =
    `<meta name="mao-account-id" content="${accountId}">` +
    `<meta name="mao-account-role" content="${role}">` +
    (runScope ? `<script src="/shared/js/mao-account-scope.js?v=r39"></script>` : '') +
    `<script>${SEED_SCRIPT}</script>`;
  const next = html.replace(/<head\b[^>]*>/i, match => match + tags);
  return next === html ? match => {} : next;
}

async function newAccountPage(ctx, { accountId, role, runScope = true }) {
  const page = await ctx.newPage();
  await page.route('**/*.html*', async route => {
    const response = await route.fetch();
    const html = await response.text();
    const tags =
      `<meta name="mao-account-id" content="${accountId}">` +
      `<meta name="mao-account-role" content="${role}">` +
      (runScope ? `<script src="/shared/js/mao-account-scope.js?v=r39"></script>` : '') +
      `<script>${SEED_SCRIPT}</script>`;
    const injected = html.replace(/<head\b[^>]*>/i, match => match + tags);
    await route.fulfill({
      status: response.status(),
      headers: { ...response.headers(), 'content-type': 'text/html; charset=UTF-8' },
      body: injected
    });
  });
  return page;
}

/** 会话巡检按 scope 注入的账号头返回合成身份 */
async function stubSession(ctx) {
  await ctx.route('**/api/accounts/me', async route => {
    const header = route.request().headers()['x-mao-account-context'] || '';
    const id = /^MAO-[A-Z0-9]{12,24}$/.test(header) ? header : ACCOUNT_A;
    const role = id === FOUNDER ? 'super_admin' : 'user';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, account: { id, role, status: 'active' } })
    });
  });
}

/** 只阻断外部域名，本地资源与 /api 走内部 handler */
async function blockExternal(ctx) {
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:8899)/, route => route.abort());
}

async function prepare(browser, account) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await stubSession(ctx);
  await blockExternal(ctx);
  return { ctx, page: await newAccountPage(ctx, account) };
}

async function openEditor(page) {
  await page.goto(`${BASE}/worldbook/characters/characters.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#roleListContainer .role-slim-bar[data-id]', { timeout: 20000 });
  await page.click(`#roleListContainer .role-slim-bar[data-id="${ROLE}"]`, { force: true });
  await page.waitForSelector('[data-profile-action="basic"]', { timeout: 10000 });
  await page.click('[data-profile-action="basic"]', { force: true });
  await page.waitForSelector('#worldBookBindList .wb-bind-item', { timeout: 10000 });
  await page.waitForTimeout(300);
}

async function openChatSettings(page) {
  await page.goto(`${BASE}/chat/chat/chat-settings.html?roleId=${ROLE}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#actionMount', { timeout: 20000 });
  await page.click('#actionMount', { force: true });
  await page.waitForSelector('#wbMountList .wb-mount-item', { timeout: 10000 });
}

const checkedIds = page => page.$$eval('#worldBookBindList .wb-bind-item.is-checked',
  els => els.map(e => e.getAttribute('data-book-id')));
/**
 * 把某本世界书设成目标勾选状态。
 * 面板会整体重绘，点击也可能被遮挡，所以按「读当前状态 → 点击 → 复核」重试，
 * 直到达到目标状态为止，避免单次 toggle 在竞态下反向。
 */
async function setMount(page, id, want) {
  const item = page.locator(`#wbMountList .wb-mount-item[data-wb-id="${id}"]`);
  await item.waitFor({ state: 'visible', timeout: 10000 });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const now = await item.evaluate(el => el.classList.contains('is-checked'));
    if (now === want) return;
    await item.click({ force: true });
    await page.waitForTimeout(150);
  }
  const final = await item.evaluate(el => el.classList.contains('is-checked'));
  if (final !== want) throw new Error(`无法把 ${id} 设为 ${want}（当前 ${final}）`);
}

/** 保存后等待存储真实落库为期望值，避免用固定延时掩盖竞态 */
async function saveMount(page, roleId, expected) {
  await page.click('#wbSaveBtn', { force: true });
  await page.waitForFunction(
    ({ rid, want }) => window.localStorage.getItem('chat_worldbooks_' + rid) === want,
    { rid: roleId, want: JSON.stringify(expected) },
    { timeout: 10000 }
  );
  await page.waitForTimeout(150);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    /* ============ 场景 1：同账号 A 两标签同步 ============ */
    {
      const { ctx, page: editorPage } = await prepare(browser, { accountId: ACCOUNT_A, role: 'user' });
      await openEditor(editorPage);
      check('1a 编辑器初始无勾选', (await checkedIds(editorPage)).length === 0,
        JSON.stringify(await checkedIds(editorPage)));

      const settingsPage = await newAccountPage(ctx, { accountId: ACCOUNT_A, role: 'user' });
      await openChatSettings(settingsPage);
      await setMount(settingsPage, 'la', true);
      await saveMount(settingsPage, ROLE, ['la']);

      await editorPage.waitForTimeout(900);
      const after = await checkedIds(editorPage);
      check('1b 另一标签改挂载后编辑器跟随更新', after.includes('la'), JSON.stringify(after));

      // Proxy 的 ownKeys 只暴露逻辑键；用同源 iframe 读原生 Storage 才能看到物理键
      const physicalKeys = await settingsPage.evaluate(() => {
        const frame = document.createElement('iframe');
        frame.style.display = 'none';
        document.documentElement.appendChild(frame);
        const keys = Object.keys(frame.contentWindow.localStorage);
        frame.remove();
        return keys;
      });
      check('1c 挂载写入账号物理键（证明事件键为物理键）',
        physicalKeys.some(k => k === NS(ACCOUNT_A) + 'chat_worldbooks_' + ROLE),
        JSON.stringify(physicalKeys).slice(0, 240));

      // 保存后挂载面板会收起，重新展开再取消
      await settingsPage.click('#actionMount', { force: true });
      await settingsPage.waitForSelector('#wbMountList .wb-mount-item', { timeout: 10000 });
      await setMount(settingsPage, 'la', false);
      await saveMount(settingsPage, ROLE, []);
      await editorPage.waitForTimeout(900);
      check('1d 取消挂载后编辑器同步清空', !(await checkedIds(editorPage)).includes('la'),
        JSON.stringify(await checkedIds(editorPage)));
      await ctx.close();
    }

    /* ============ 场景 2：其他世界书键仍触发；无关键不触发 ============ */
    {
      const { ctx, page: editorPage } = await prepare(browser, { accountId: ACCOUNT_A, role: 'user' });
      await openEditor(editorPage);

      const settingsPage = await newAccountPage(ctx, { accountId: ACCOUNT_A, role: 'user' });
      await settingsPage.goto(`${BASE}/chat/chat/chat-settings.html?roleId=${ROLE}`,
        { waitUntil: 'domcontentloaded' });
      await settingsPage.waitForSelector('#actionMount', { timeout: 20000 });

      await settingsPage.evaluate(() => {
        const books = JSON.parse(window.localStorage.getItem('phone_worldbooks'));
        books[0].title = '公共设定改名';
        window.localStorage.setItem('phone_worldbooks', JSON.stringify(books));
      });
      await editorPage.waitForTimeout(800);
      const titles = await editorPage.$$eval('#worldBookBindList .wb-bind-item',
        els => els.map(e => e.textContent));
      check('2a phone_worldbooks 事件触发编辑器重绘',
        titles.some(t => t.includes('公共设定改名')), JSON.stringify(titles).slice(0, 200));

      const beforeUnrelated = await editorPage.$$eval('#worldBookBindList .wb-bind-item',
        els => els.map(e => e.textContent));
      await settingsPage.evaluate(() => window.localStorage.setItem('unrelated_key', 'x'));
      await editorPage.waitForTimeout(700);
      const afterUnrelated = await editorPage.$$eval('#worldBookBindList .wb-bind-item',
        els => els.map(e => e.textContent));
      check('2b 无关键不触发刷新',
        JSON.stringify(beforeUnrelated) === JSON.stringify(afterUnrelated), 'changed');

      await settingsPage.evaluate(() => {
        const roles = JSON.parse(window.localStorage.getItem('ai_custom_characters'));
        roles[0].persona = '阿甲是普通人（改）';
        window.localStorage.setItem('ai_custom_characters', JSON.stringify(roles));
      });
      await editorPage.waitForTimeout(700);
      check('2c ai_custom_characters 事件后编辑器仍可用',
        !!(await editorPage.$('#worldBookBindList')), 'binder missing');
      await ctx.close();
    }

    /* ============ 场景 3：账号 B 同 roleId 不串读、不触发 A ============ */
    {
      const { ctx, page: pageA } = await prepare(browser, { accountId: ACCOUNT_A, role: 'user' });
      await openEditor(pageA);
      const settingsA = await newAccountPage(ctx, { accountId: ACCOUNT_A, role: 'user' });
      await openChatSettings(settingsA);
      await setMount(settingsA, 'la', true);
      await saveMount(settingsA, ROLE, ['la']);
      await pageA.waitForTimeout(800);
      const aBefore = await checkedIds(pageA);

      const pageB = await newAccountPage(ctx, { accountId: ACCOUNT_B, role: 'user' });
      await pageB.goto(`${BASE}/chat/chat/chat-settings.html?roleId=${ROLE}`,
        { waitUntil: 'domcontentloaded' });
      await pageB.waitForSelector('#actionMount', { timeout: 20000 });
      const bSeen = await pageB.evaluate(r => window.localStorage.getItem('chat_worldbooks_' + r), ROLE);
      check('3a B 读不到 A 的挂载', bSeen === null, String(bSeen));

      await pageB.click('#actionMount');
      await pageB.waitForSelector('#wbMountList .wb-mount-item', { timeout: 10000 });
      await pageB.evaluate(r => {
        // 直接写入 B 的挂载，产生 B 命名空间的 storage 事件
        window.localStorage.setItem('chat_worldbooks_' + r, JSON.stringify(['lb']));
      }, ROLE);
      await pageA.waitForTimeout(900);

      check('3b B 的写入不改变 A 编辑器勾选',
        JSON.stringify(aBefore) === JSON.stringify(await checkedIds(pageA)),
        JSON.stringify(aBefore) + ' -> ' + JSON.stringify(await checkedIds(pageA)));

      const aValue = await settingsA.evaluate(r => window.localStorage.getItem('chat_worldbooks_' + r), ROLE);
      check('3c A 的挂载数据保持原值', aValue === JSON.stringify(['la']), String(aValue));

      const bValue = await pageB.evaluate(r => window.localStorage.getItem('chat_worldbooks_' + r), ROLE);
      check('3d B 的挂载写入自身命名空间', bValue === JSON.stringify(['lb']), String(bValue));

      const aPhysical = await settingsA.evaluate(r => ({
        a: window.localStorage.getItem('chat_worldbooks_' + r)
      }), ROLE);
      check('3e A 页面只看到自己的值', aPhysical.a === JSON.stringify(['la']), JSON.stringify(aPhysical));
      await ctx.close();
    }

    /* ============ 场景 4：super_admin 逻辑键不回归 ============ */
    {
      const { ctx, page: editorPage } = await prepare(browser, { accountId: FOUNDER, role: 'super_admin' });
      await openEditor(editorPage);

      const keyInfo = await editorPage.evaluate(r => ({
        resolved: window.RoleWorldbookBindings.storageKey('chat_worldbooks_' + r),
        logical: 'chat_worldbooks_' + r
      }), ROLE);
      check('4a 管理员 storageKey 返回原生逻辑键',
        keyInfo.resolved === keyInfo.logical, JSON.stringify(keyInfo));

      const settingsPage = await newAccountPage(ctx, { accountId: FOUNDER, role: 'super_admin' });
      await openChatSettings(settingsPage);
      await setMount(settingsPage, 'la', true);
      await saveMount(settingsPage, ROLE, ['la']);
      await editorPage.waitForTimeout(900);
      check('4b 管理员跨标签同步不回归', (await checkedIds(editorPage)).includes('la'),
        JSON.stringify(await checkedIds(editorPage)));

      const raw = await settingsPage.evaluate(r => window.localStorage.getItem('chat_worldbooks_' + r), ROLE);
      check('4c 管理员写入仍落原生无前缀键', raw === JSON.stringify(['la']), String(raw));

      const namespaced = await settingsPage.evaluate(() =>
        Object.keys(window.localStorage).filter(k => k.indexOf('__mao_account_v1__') === 0));
      check('4d 未产生普通账号命名空间键', namespaced.length === 0, JSON.stringify(namespaced));
      await ctx.close();
    }

    /* ============ 场景 5：未保存草稿不被静默覆盖 ============ */
    {
      const { ctx, page: editorPage } = await prepare(browser, { accountId: ACCOUNT_A, role: 'user' });
      await openEditor(editorPage);
      await editorPage.click('#worldBookBindList .wb-bind-item[data-book-id="lb"]');
      await editorPage.waitForTimeout(250);
      const draft = await checkedIds(editorPage);
      check('5a 本地草稿含 lb', draft.includes('lb'), JSON.stringify(draft));

      const settingsPage = await newAccountPage(ctx, { accountId: ACCOUNT_A, role: 'user' });
      await openChatSettings(settingsPage);
      await setMount(settingsPage, 'la', true);
      await saveMount(settingsPage, ROLE, ['la']);
      await editorPage.waitForTimeout(900);

      check('5b 远程修改不清空本地草稿', (await checkedIds(editorPage)).includes('lb'),
        JSON.stringify(await checkedIds(editorPage)));

      const saveStatus = await editorPage.evaluate(() => {
        const el = document.getElementById('saveStatus');
        return el ? el.textContent : '';
      });
      check('5c 保留冲突提示语义', /其他页面修改|冲突/.test(saveStatus), saveStatus.slice(0, 100));
      await ctx.close();
    }

    /* ============ 场景 6：scope 缺失 / 身份不匹配 → fail-closed ============ */
    {
      const { ctx, page } = await prepare(browser, { accountId: ACCOUNT_A, role: 'user', runScope: false });
      await page.goto(`${BASE}/worldbook/characters/characters.html`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(800);
      const info = await page.evaluate(r => ({
        key: window.RoleWorldbookBindings.storageKey('chat_worldbooks_' + r),
        read: window.RoleWorldbookBindings.read(r),
        rawKeys: Object.keys(window.localStorage)
      }), ROLE);
      check('6a scope 缺失时 storageKey 返回 null', info.key === null, JSON.stringify(info.key));
      check('6b scope 缺失时 read fail-closed',
        info.read.ok === false && info.read.error === 'ACCOUNT_SCOPE_UNAVAILABLE',
        JSON.stringify(info.read));
      check('6c scope 缺失时未生成无前缀挂载键',
        !info.rawKeys.some(k => k.indexOf('chat_worldbooks_') === 0),
        JSON.stringify(info.rawKeys).slice(0, 200));
      await ctx.close();

      const prep2 = await prepare(browser, { accountId: ACCOUNT_A, role: 'user' });
      await prep2.page.goto(`${BASE}/worldbook/characters/characters.html`, { waitUntil: 'domcontentloaded' });
      await prep2.page.waitForTimeout(600);
      const mismatch = await prep2.page.evaluate(accB => {
        window.__MAO_ACCOUNT_SCOPE__ = Object.freeze({ accountId: accB, role: 'user', ready: true });
        return {
          key: window.RoleWorldbookBindings.storageKey('chat_worldbooks_role_a'),
          read: window.RoleWorldbookBindings.read('role_a')
        };
      }, ACCOUNT_B);
      check('6d 身份不匹配时 storageKey 返回 null', mismatch.key === null, JSON.stringify(mismatch.key));
      check('6e 身份不匹配时 read 返回 ACCOUNT_SCOPE_MISMATCH',
        mismatch.read.ok === false && mismatch.read.error === 'ACCOUNT_SCOPE_MISMATCH',
        JSON.stringify(mismatch.read));
      await prep2.ctx.close();
    }
    // R53: the real settings page must read back its scoped consent.
    {
      const { ctx, page } = await prepare(browser, { accountId: ACCOUNT_A, role: 'user' });
      await openChatSettings(page);
      const toggle = page.locator('#walletContextPermission');
      check('wallet starts off', await toggle.isEnabled() && !await toggle.isChecked());
      await toggle.check();
      await page.reload({waitUntil:'domcontentloaded'});
      check('wallet approval survives reload', await toggle.isChecked());
      const otherRole = await page.evaluate(() => window.PhoneContext.getWalletContextPermission('role_b'));
      check('wallet grant does not cross roles', otherRole === false);
      const otherAccount = await newAccountPage(ctx, {accountId: ACCOUNT_B, role:'user'});
      await openChatSettings(otherAccount);
      check('wallet grant does not cross accounts', !await otherAccount.locator('#walletContextPermission').isChecked());
      await toggle.uncheck();
      await page.reload({waitUntil:'domcontentloaded'});
      check('wallet revocation survives reload', !await toggle.isChecked());
      const founder = await newAccountPage(ctx, {accountId: FOUNDER, role:'super_admin'});
      await openChatSettings(founder);
      await founder.locator('#walletContextPermission').check();
      check('founder can grant in its own namespace', await founder.locator('#walletContextPermission').isChecked());
      const unscoped = await newAccountPage(ctx, {accountId: ACCOUNT_A, role:'user', runScope:false});
      await unscoped.goto(BASE + '/chat/chat/chat-settings.html?roleId=' + ROLE, {waitUntil:'domcontentloaded'});
      check('wallet refuses missing scope', await unscoped.locator('#walletContextPermission').isDisabled());
      await ctx.close();
    }
  } finally {
    await browser.close();
  }

  const pass = results.filter(r => r.ok).length;
  console.log(`\n# tests ${results.length}\n# pass ${pass}\n# fail ${results.length - pass}`);
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e); process.exit(2); });
