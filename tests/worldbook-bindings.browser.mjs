/**
 * B03-03 第二十六轮：角色档案 ↔ 对话设置 世界书双向挂载真实浏览器测试
 * 覆盖：双向写入回读、375/390/430 真实点击、storage 事件同步、草稿冲突、
 *       显式清空、缺失 ID、旧格式、损坏数据、存储失败。
 * 运行：node tests/worldbook-bindings.browser.mjs
 */
import { chromium } from 'playwright';
import { revealSettingsControl } from './reveal-settings-control.mjs';

const BASE = process.env.WB_BASE || 'http://127.0.0.1:8899';
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + detail));
}

const BOOKS = [
  { id: 'g_common', title: '公共设定', scope: 'global', content: '公共背景' },
  { id: 'la', title: '角色A私设', scope: 'local', content: 'A私密' },
  { id: 'lb', title: '角色B私设', scope: 'local', content: 'B私密' },
  { id: 'g_off', title: '停用书', scope: 'global', enabled: false, content: '停用' }
];
const ROLES = [
  { id: 'role_a', name: '阿甲', persona: '阿甲是普通人', tone: '', worldBookIds: [] },
  { id: 'role_b', name: '阿乙', persona: '阿乙是普通人', tone: '', worldBookIds: [] }
];

function seedScript(extra = {}) {
  const data = Object.assign({
    ai_custom_characters: JSON.stringify(ROLES),
    phone_worldbooks: JSON.stringify(BOOKS),
    worldbook_categories: '[]',
    phone_current_contact: 'role_a'
  }, extra);
  return `(() => {
    const data = ${JSON.stringify(data)};
    for (const [k, v] of Object.entries(data)) {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    }
  })();`;
}

async function ctxPage(browser, viewport, initScript) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  if (initScript) await page.addInitScript(initScript);
  return { ctx, page };
}

async function openCharsEditor(page) {
  await page.goto(`${BASE}/worldbook/characters/characters.html`);
  await page.waitForSelector('#roleListContainer .role-slim-bar[data-id]', { timeout: 15000 });
  await page.click('#roleListContainer .role-slim-bar[data-id="role_a"]');
  await page.waitForSelector('[data-profile-action="basic"]', { timeout: 10000 });
  await page.click('[data-profile-action="basic"]');
  await page.waitForSelector('#worldBookBindList', { timeout: 10000 });
}

async function openChatSettings(page, roleId = 'role_a') {
  await page.goto(`${BASE}/chat/chat/chat-settings.html?roleId=${roleId}`);
  await revealSettingsControl(page, '#actionMount');
  await page.waitForSelector('#actionMount', { timeout: 15000 });
}

async function openMountPanel(page) {
  await page.click('#actionMount');
  await page.waitForSelector('#wbMountList .wb-mount-item', { timeout: 10000 });
}

const ls = (page, key) => page.evaluate((k) => localStorage.getItem(k), key);

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    /* ============ 1. 角色档案勾选 → 对话设置显示一致 ============ */
    for (const vp of [{ width: 375, height: 812 }, { width: 390, height: 844 }, { width: 430, height: 932 }]) {
      const { ctx, page } = await ctxPage(browser, vp, seedScript());
      await openCharsEditor(page);
      const items = await page.$$('#worldBookBindList .wb-bind-item');
      check(`[${vp.width}] 角色编辑器渲染世界书条目`, items.length >= 3, `count=${items.length}`);
      await page.click('#worldBookBindList .wb-bind-item[data-book-id="la"]');
      await page.click('#btnSaveRole');
      await page.waitForTimeout(400);
      const chars = JSON.parse(await ls(page, 'ai_custom_characters'));
      const roleA = chars.find(r => r.id === 'role_a');
      const mount = JSON.parse((await ls(page, 'chat_worldbooks_role_a')) || 'null');
      check(`[${vp.width}] 档案保存写入 worldBookIds`, JSON.stringify(roleA.worldBookIds) === '["la"]', JSON.stringify(roleA.worldBookIds));
      check(`[${vp.width}] 档案保存写入 chat_worldbooks_`, JSON.stringify(mount) === '["la"]', JSON.stringify(mount));

      const p2 = await ctx.newPage();
      await openChatSettings(p2, 'role_a');
      await openMountPanel(p2);
      const checked = await p2.$$eval('#wbMountList .wb-mount-item.is-checked', els => els.map(e => e.getAttribute('data-wb-id')));
      check(`[${vp.width}] 对话设置回读显示已挂载 la`, checked.includes('la'), JSON.stringify(checked));
      await ctx.close();
    }

    /* ============ 2. 对话设置修改 → 角色档案同步 ============ */
    {
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 }, seedScript());
      await openChatSettings(page, 'role_a');
      await openMountPanel(page);
      await page.click('#wbMountList .wb-mount-item[data-wb-id="g_common"]');
      await page.click('#wbMountList .wb-mount-item[data-wb-id="la"]');
      await page.click('#wbSaveBtn');
      await page.waitForTimeout(400);
      const chars = JSON.parse(await ls(page, 'ai_custom_characters'));
      const roleA = chars.find(r => r.id === 'role_a');
      const mount = JSON.parse((await ls(page, 'chat_worldbooks_role_a')) || 'null');
      check('设置页保存写入 chat_worldbooks_', JSON.stringify(mount) === '["g_common","la"]', JSON.stringify(mount));
      check('设置页保存写入角色 worldBookIds', JSON.stringify(roleA.worldBookIds) === '["g_common","la"]', JSON.stringify(roleA.worldBookIds));

      await openCharsEditor(page);
      const checked = await page.$$eval('#worldBookBindList .wb-bind-item.is-checked', els => els.map(e => e.getAttribute('data-book-id')));
      check('角色编辑器回读显示 g_common+la', checked.includes('g_common') && checked.includes('la'), JSON.stringify(checked));
      const roleB = JSON.parse(await ls(page, 'ai_custom_characters')).find(r => r.id === 'role_b');
      check('角色B未被污染', JSON.stringify(roleB.worldBookIds) === '[]', JSON.stringify(roleB.worldBookIds));
      await ctx.close();
    }

    /* ============ 3. storage 事件跨标签同步 ============ */
    {
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 }, seedScript());
      await openCharsEditor(page);
      const p2 = await ctx.newPage();
      await openChatSettings(p2, 'role_a');
      await openMountPanel(p2);
      await p2.click('#wbMountList .wb-mount-item[data-wb-id="lb"]');
      await p2.click('#wbSaveBtn');
      await page.waitForTimeout(600);
      const checked = await page.$$eval('#worldBookBindList .wb-bind-item.is-checked', els => els.map(e => e.getAttribute('data-book-id')));
      check('跨标签 storage 事件：角色编辑器跟随更新', checked.includes('lb'), JSON.stringify(checked));
      await ctx.close();
    }

    /* ============ 4. 显式清空优先级 ============ */
    {
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 },
        seedScript({ chat_worldbooks_role_a: JSON.stringify(['la']), ai_custom_characters: JSON.stringify([{ ...ROLES[0], worldBookIds: ['la'] }, ROLES[1]]) }));
      await openChatSettings(page, 'role_a');
      await openMountPanel(page);
      await page.click('#wbMountList .wb-mount-item[data-wb-id="la"]');
      await page.click('#wbSaveBtn');
      await page.waitForTimeout(400);
      const mount = JSON.parse((await ls(page, 'chat_worldbooks_role_a')) || 'null');
      const roleA = JSON.parse(await ls(page, 'ai_custom_characters')).find(r => r.id === 'role_a');
      check('显式清空后挂载为[]', JSON.stringify(mount) === '[]', JSON.stringify(mount));
      check('显式清空后 worldBookIds 为[]', JSON.stringify(roleA.worldBookIds) === '[]', JSON.stringify(roleA.worldBookIds));
      await ctx.close();
    }

    /* ============ 5. 旧数组/对象格式兼容 ============ */
    {
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 },
        seedScript({ chat_worldbooks_role_a: JSON.stringify({ worldbookIds: ['la'] }) }));
      await openChatSettings(page, 'role_a');
      await openMountPanel(page);
      const checked = await page.$$eval('#wbMountList .wb-mount-item.is-checked', els => els.map(e => e.getAttribute('data-wb-id')));
      check('旧对象格式挂载被识别', checked.includes('la'), JSON.stringify(checked));
      await ctx.close();
    }
    {
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 },
        seedScript({ chat_worldbooks_role_a: JSON.stringify({ enabled: false, worldbookIds: ['la'] }) }));
      await openChatSettings(page, 'role_a');
      await openMountPanel(page);
      const checked = await page.$$eval('#wbMountList .wb-mount-item.is-checked', els => els.map(e => e.getAttribute('data-wb-id')));
      check('旧对象 enabled:false 视为未挂载', !checked.includes('la'), JSON.stringify(checked));
      await ctx.close();
    }

    /* ============ 6. 缺失世界书 ID 保留 ============ */
    {
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 },
        seedScript({ chat_worldbooks_role_a: JSON.stringify(['missing_book', 'la']) }));
      await openChatSettings(page, 'role_a');
      await openMountPanel(page);
      await page.click('#wbMountList .wb-mount-item[data-wb-id="g_common"]');
      await page.click('#wbSaveBtn');
      await page.waitForTimeout(400);
      const mount = JSON.parse((await ls(page, 'chat_worldbooks_role_a')) || 'null');
      check('保存后保留缺失ID', mount.includes('missing_book'), JSON.stringify(mount));
      await ctx.close();
    }

    /* ============ 7. 损坏数据不覆盖、不隐式迁移 ============ */
    {
      const corrupt = '{broken-json';
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 },
        seedScript({ chat_worldbooks_role_a: corrupt }));
      await openChatSettings(page, 'role_a');
      await page.click('#actionMount');
      await page.waitForTimeout(500);
      const isOpen = await page.$eval('#wbCard', el => el.classList.contains('is-open'));
      check('损坏挂载时拒绝展开面板', isOpen === false, 'is-open=' + isOpen);
      const after = await ls(page, 'chat_worldbooks_role_a');
      check('损坏挂载不被静默覆盖为空数组', after === corrupt, after);
      await ctx.close();
    }
    {
      const corruptRoles = '[{"id":"role_a","name":';
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 },
        seedScript({ ai_custom_characters: corruptRoles }));
      await page.goto(`${BASE}/worldbook/characters/characters.html`);
      await page.waitForTimeout(1200);
      const after = await ls(page, 'ai_custom_characters');
      const alertText = await page.$$eval('#roleListContainer', els => els.map(e => e.textContent).join(' ')).catch(() => '');
      check('角色库损坏不被覆盖', after === corruptRoles, 'changed');
      check('角色库损坏有明确提示', /读取失败|损坏|暂停/.test(alertText), alertText.slice(0, 80));
      await ctx.close();
    }

    /* ============ 8. 存储失败不静默成功 ============ */
    {
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 }, seedScript());
      await page.addInitScript(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (String(k).indexOf('chat_worldbooks_') === 0) throw new Error('QuotaExceededError');
          return orig.call(this, k, v);
        };
      });
      await openChatSettings(page, 'role_a');
      await openMountPanel(page);
      await page.click('#wbMountList .wb-mount-item[data-wb-id="la"]');
      await page.click('#wbSaveBtn');
      await page.waitForTimeout(500);
      const mount = await ls(page, 'chat_worldbooks_role_a');
      const roleA = JSON.parse(await ls(page, 'ai_custom_characters')).find(r => r.id === 'role_a');
      check('挂载写入失败不落库', mount === null, String(mount));
      check('挂载写入失败不污染角色', JSON.stringify(roleA.worldBookIds) === '[]', JSON.stringify(roleA.worldBookIds));
      await ctx.close();
    }

    /* ============ 9. 禁用书展示策略记录 ============ */
    {
      const { ctx, page } = await ctxPage(browser, { width: 390, height: 844 }, seedScript());
      await openChatSettings(page, 'role_a');
      await openMountPanel(page);
      const ids = await page.$$eval('#wbMountList .wb-mount-item', els => els.map(e => e.getAttribute('data-wb-id')));
      check('挂载面板渲染完成（记录禁用书展示策略）', ids.length >= 3, JSON.stringify(ids));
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
