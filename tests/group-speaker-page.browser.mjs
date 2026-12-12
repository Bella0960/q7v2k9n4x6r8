/**
 * B03-03 第二十六轮：群聊页面上下文中的「发言者世界书隔离」测试。
 * 真实加载 chat/chat/chat-detail.html 群聊模式，使用该页面实际依赖的
 * MAOMAOChatRoleContext.selectWorldbooksForGroupSpeaker（基线页面真实路径）
 * 与 RoleWorldbookBindings 共用桥，逐成员验证隔离。
 *
 * 说明：基线 chat-detail 未加载 worldbook-resolver.js；群聊选书由
 * chat-role-context.js 的 selectWorldbooksForGroupSpeaker 执行。
 * 本测试验证的是页面真实运行路径。
 *
 * 运行：node tests/group-speaker-page.browser.mjs
 */
import { chromium } from 'playwright';

const BASE = process.env.WB_BASE || 'http://127.0.0.1:8899';
const results = [];
const check = (name, cond, detail) => {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : '  << ' + detail));
};

const MEMBERS = [
  { id: 'role_a', name: '阿甲', worldBookIds: ['la'] },
  { id: 'role_b', name: '阿乙', worldBookIds: ['lb'] },
  { id: 'role_c', name: '阿丙', worldBookIds: ['lc'] }
];
const BOOKS = [
  { id: 'g_common', title: '公共设定', scope: 'global', content: '公共' },
  { id: 'la', title: 'A私设', scope: 'local', content: 'A秘密' },
  { id: 'lb', title: 'B私设', scope: 'local', content: 'B秘密' },
  { id: 'lc', title: 'C私设', scope: 'local', content: 'C秘密' },
  { id: 'g_shared', title: '群共享', scope: 'local', content: '群内共享' }
];
const GROUP = { id: 'g1', name: '测试群', members: MEMBERS.map(m => ({ id: m.id, name: m.name })), avatar: '' };

const seedData = {
  ai_custom_characters: JSON.stringify(MEMBERS),
  phone_worldbooks: JSON.stringify(BOOKS),
  phone_groups: JSON.stringify([GROUP]),
  chat_history_g1: JSON.stringify([]),
  chat_rp_protocol_: '你是{{char}}。世界书：{{worldbook}}',
  chat_worldbooks_g1: JSON.stringify(['g_shared']),
  chat_worldbooks_role_a: JSON.stringify(['la']),
  chat_worldbooks_role_b: JSON.stringify(['lb']),
  chat_worldbooks_role_c: JSON.stringify(['lc']),
  worldbook_categories: '[]'
};

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(BASE) || url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
      return route.abort();
    });
    await page.addInitScript(`(() => { const d = ${JSON.stringify(seedData)};
      for (const [k,v] of Object.entries(d)) localStorage.setItem(k,v); })();`);
    await page.goto(`${BASE}/chat/chat/chat-detail.html?id=g1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#chat-input', { timeout: 15000 });
    await page.waitForTimeout(600);

    const loaded = await page.evaluate(() => ({
      policy: !!(window.MAOMAOChatRoleContext &&
        typeof window.MAOMAOChatRoleContext.selectWorldbooksForGroupSpeaker === 'function'),
      bridge: !!(window.RoleWorldbookBindings && window.RoleWorldbookBindings.filterBooks),
      resolver: !!(window.WorldbookResolver && window.WorldbookResolver.resolve)
    }));
    check('群聊页加载 selectWorldbooksForGroupSpeaker', loaded.policy, JSON.stringify(loaded));
    check('群聊页加载 RoleWorldbookBindings', loaded.bridge, JSON.stringify(loaded));
    // 记录事实：基线页面不加载 resolver（不作为失败项，作为证据）
    check('记录：基线群聊页是否加载 resolver', true, 'resolver=' + loaded.resolver);

    const groupMounted = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('chat_worldbooks_g1') || '[]'));

    // 逐成员验证页面真实选书路径
    const perMember = await page.evaluate(({ books, groupMounted }) => {
      const out = {};
      for (const id of ['role_a', 'role_b', 'role_c']) {
        const role = { id, name: id, worldBookIds: [id === 'role_a' ? 'la' : id === 'role_b' ? 'lb' : 'lc'] };
        const chosen = window.MAOMAOChatRoleContext.selectWorldbooksForGroupSpeaker(books, groupMounted, role);
        out[id] = Array.from(chosen).map(b => String(b.id));
      }
      return out;
    }, { books: BOOKS, groupMounted });

    check('发言者A只带 la + 群共享',
      JSON.stringify(perMember.role_a) === JSON.stringify(['la', 'g_shared']), JSON.stringify(perMember.role_a));
    check('发言者B只带 lb + 群共享',
      JSON.stringify(perMember.role_b) === JSON.stringify(['lb', 'g_shared']), JSON.stringify(perMember.role_b));
    check('发言者C只带 lc + 群共享',
      JSON.stringify(perMember.role_c) === JSON.stringify(['lc', 'g_shared']), JSON.stringify(perMember.role_c));

    check('A 轮不含 B/C 私有书', !perMember.role_a.includes('lb') && !perMember.role_a.includes('lc'), JSON.stringify(perMember.role_a));
    check('B 轮不含 A/C 私有书', !perMember.role_b.includes('la') && !perMember.role_b.includes('lc'), JSON.stringify(perMember.role_b));
    check('C 轮不含 A/B 私有书', !perMember.role_c.includes('la') && !perMember.role_c.includes('lb'), JSON.stringify(perMember.role_c));

    // 群无挂载 + 无发言者时不应放出任何私有书
    const emptyGroup = await page.evaluate((books) => {
      const chosen = window.MAOMAOChatRoleContext.selectWorldbooksForGroup(books, []);
      return Array.from(chosen).map(b => String(b.id));
    }, BOOKS);
    check('群未挂载时 selectWorldbooksForGroup 为空', emptyGroup.length === 0, JSON.stringify(emptyGroup));

    // 桥接层逐角色只读到自己的挂载
    const bridged = await page.evaluate((books) => {
      const out = {};
      for (const id of ['role_a', 'role_b', 'role_c']) {
        const r = window.RoleWorldbookBindings.filterBooks(id, books);
        out[id] = r && r.ok ? Array.from(r.books).map(b => String(b.id)) : null;
      }
      return out;
    }, BOOKS);
    check('桥接层：A 只读到 la', JSON.stringify(bridged.role_a) === JSON.stringify(['la']), JSON.stringify(bridged.role_a));
    check('桥接层：B 只读到 lb', JSON.stringify(bridged.role_b) === JSON.stringify(['lb']), JSON.stringify(bridged.role_b));
    check('桥接层：C 只读到 lc', JSON.stringify(bridged.role_c) === JSON.stringify(['lc']), JSON.stringify(bridged.role_c));

    // 只读性
    const before = await page.evaluate(() => localStorage.getItem('chat_worldbooks_role_a'));
    await page.evaluate(({ books, groupMounted }) => {
      window.MAOMAOChatRoleContext.selectWorldbooksForGroupSpeaker(
        books, groupMounted, { id: 'role_b', worldBookIds: ['lb'] });
    }, { books: BOOKS, groupMounted });
    const after = await page.evaluate(() => localStorage.getItem('chat_worldbooks_role_a'));
    check('选书不改写任何挂载存储', before === after, `${before} -> ${after}`);

    await ctx.close();
  } finally {
    await browser.close();
  }
  const pass = results.filter(r => r.ok).length;
  console.log(`\n# tests ${results.length}\n# pass ${pass}\n# fail ${results.length - pass}`);
  process.exit(pass === results.length ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e); process.exit(2); });
