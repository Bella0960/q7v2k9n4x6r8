/**
 * B03-03 第二十六轮：反向 storage 同步与冲突保护。
 * 角色档案页打开时，另一标签页（模拟对话设置）修改挂载 → 档案页必须跟随或明确提示。
 * 同时验证未保存草稿不被静默覆盖。
 * 运行：node tests/worldbook-storage-sync.browser.mjs
 */
import { chromium } from 'playwright';
import { revealSettingsControl } from './reveal-settings-control.mjs';

const BASE = process.env.WB_BASE || 'http://127.0.0.1:8899';
const results = [];
const check = (name, cond, detail) => {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + detail));
};

const ROLES = [
  { id: 'role_a', name: '阿甲', persona: '普通人', tone: '', worldBookIds: ['la'] },
  { id: 'role_b', name: '阿乙', persona: '普通人', tone: '', worldBookIds: [] }
];
const BOOKS = [
  { id: 'g_common', title: '公共', scope: 'global', content: '公共' },
  { id: 'la', title: 'A私设', scope: 'local', content: 'A' },
  { id: 'lb', title: 'B私设', scope: 'local', content: 'B' }
];

function seed(extra = {}) {
  const d = Object.assign({
    ai_custom_characters: JSON.stringify(ROLES),
    phone_worldbooks: JSON.stringify(BOOKS),
    chat_worldbooks_role_a: JSON.stringify(['la']),
    worldbook_categories: '[]',
    phone_current_contact: 'role_a'
  }, extra);
  return `(() => { const d=${JSON.stringify(d)}; for (const [k,v] of Object.entries(d)) localStorage.setItem(k,v); })();`;
}

async function openEditor(page) {
  await page.goto(`${BASE}/worldbook/characters/characters.html`);
  await page.waitForSelector('#roleListContainer .role-slim-bar[data-id]', { timeout: 15000 });
  await page.click('#roleListContainer .role-slim-bar[data-id="role_a"]');
  await page.waitForSelector('[data-profile-action="basic"]', { timeout: 10000 });
  await page.click('[data-profile-action="basic"]');
  await page.waitForSelector('#worldBookBindList', { timeout: 10000 });
  await page.waitForTimeout(300);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    /* 1. 另一标签页修改挂载 → 已打开的角色编辑器应跟随（无本地草稿） */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      await page.addInitScript(seed());
      await openEditor(page);

      const p2 = await ctx.newPage();
      await p2.goto(`${BASE}/chat/chat/chat-settings.html?roleId=role_a`);
      await revealSettingsControl(p2, '#actionMount');
      await p2.waitForSelector('#actionMount', { timeout: 15000 });
      await p2.click('#actionMount');
      await p2.waitForSelector('#wbMountList .wb-mount-item', { timeout: 10000 });
      await p2.click('#wbMountList .wb-mount-item[data-wb-id="lb"]');
      await p2.click('#wbSaveBtn');
      await page.waitForTimeout(800);

      const checked = await page.$$eval('#worldBookBindList .wb-bind-item.is-checked',
        els => els.map(e => e.getAttribute('data-book-id')));
      check('反向同步：档案编辑器跟随设置页新增 lb', checked.includes('lb'), JSON.stringify(checked));
      await ctx.close();
    }

    /* 2. 有未保存草稿时，远程修改不得静默覆盖本地选择 */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      await page.addInitScript(seed());
      await openEditor(page);
      // 本地先勾选 lb（形成草稿）
      await page.click('#worldBookBindList .wb-bind-item[data-book-id="lb"]');
      await page.waitForTimeout(200);
      const localDraft = await page.$$eval('#worldBookBindList .wb-bind-item.is-checked',
        els => els.map(e => e.getAttribute('data-book-id')));
      check('本地草稿已包含 lb', localDraft.includes('lb'), JSON.stringify(localDraft));

      // 另一标签页改掉挂载
      const p2 = await ctx.newPage();
      await p2.goto(`${BASE}/chat/chat/chat-settings.html?roleId=role_a`);
      await revealSettingsControl(p2, '#actionMount');
      await p2.waitForSelector('#actionMount', { timeout: 15000 });
      await p2.click('#actionMount');
      await p2.waitForSelector('#wbMountList .wb-mount-item', { timeout: 10000 });
      await p2.click('#wbMountList .wb-mount-item[data-wb-id="la"]'); // 取消 la
      await p2.click('#wbSaveBtn');
      await page.waitForTimeout(800);

      const after = await page.$$eval('#worldBookBindList .wb-bind-item.is-checked',
        els => els.map(e => e.getAttribute('data-book-id')));
      // 本地草稿应被保留（不能静默丢弃）
      check('远程修改不清空本地草稿选择', after.includes('lb'), JSON.stringify(after));
      await ctx.close();
    }

    /* 3. storage 事件对无关键不误触发 */
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await ctx.newPage();
      await page.addInitScript(seed());
      await openEditor(page);
      const before = await page.$$eval('#worldBookBindList .wb-bind-item.is-checked',
        els => els.map(e => e.getAttribute('data-book-id')));
      const p2 = await ctx.newPage();
      await p2.goto(`${BASE}/chat/chat/chat-settings.html?roleId=role_a`);
      await revealSettingsControl(p2, '#actionMount');
      await p2.waitForSelector('#actionMount', { timeout: 15000 });
      await p2.evaluate(() => localStorage.setItem('unrelated_key', 'x'));
      await page.waitForTimeout(500);
      const after = await page.$$eval('#worldBookBindList .wb-bind-item.is-checked',
        els => els.map(e => e.getAttribute('data-book-id')));
      check('无关 localStorage 键不改变勾选', JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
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
