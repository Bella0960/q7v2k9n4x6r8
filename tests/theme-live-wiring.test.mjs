// P2 theme/beauty restore (owner decision 2026-12-28): Archive V19 remains the
// default; theme store + beauty workbench selections must actually apply on
// the live surfaces (chat/v21/home.html, chat/v21/r21.html), opt-in only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('live surfaces load the opt-in studio runtime and page-theme bridge', () => {
  for (const page of ['chat/v21/home.html', 'chat/v21/r21.html']) {
    const html = read(page);
    assert.match(html, /theme-studio-runtime\.css\?v=/, page);
    assert.match(html, /theme-studio-runtime\.js\?v=/, page);
    assert.match(html, /chat-page-theme\.js\?v=/, page);
  }
  const css = read('shared/css/theme-studio-runtime.css');
  assert.match(css, /#phone\[data-ts-list="1"\] \.conversation/);
  assert.match(css, /#phone\[data-ts-detail="1"\] \.composer/);
  assert.doesNotMatch(css, /#phone:not\(\[data-ts-/, 'no default-visual override');
});

test('studio runtime maps home->list and r21->detail, inert until enabled', () => {
  const source = read('shared/js/theme-studio-runtime.js');
  function boot(path, storage) {
    const attrs = {}, styles = new Map();
    const shell = { setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; },
      style: { setProperty(k, v) { styles.set(k, v); }, removeProperty(k) { styles.delete(k); } } };
    const ctx = { localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
      location: { pathname: path },
      document: { readyState: 'complete', querySelector: () => shell },
      addEventListener() {} };
    ctx.window = ctx; vm.runInNewContext(source, ctx);
    return { api: ctx.MAOMAOThemeStudio, attrs, styles };
  }
  const storage = new Map();
  assert.equal(boot('/chat/v21/home.html', storage).attrs['data-ts-list'], undefined, 'default V19 untouched');
  const studio = boot('/theme-studio/theme-studio.html', storage);
  const state = studio.api.read();
  state.enabled.list = true; state.enabled.detail = true; state.list.itemRadius = 6;
  assert.equal(studio.api.save(state), true);
  const home = boot('/chat/v21/home.html', storage);
  assert.equal(home.attrs['data-ts-list'], '1');
  assert.equal(home.styles.get('--ts-list-item-radius'), '6px');
  assert.equal(boot('/chat/v21/r21.html', storage).attrs['data-ts-detail'], '1');
});

test('theme preset defaults to V19, applies opt-in, rejects unknown, persists', () => {
  const data = {};
  const localStorage = { getItem: k => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, removeItem: k => delete data[k] };
  const window = { localStorage };
  vm.runInNewContext(read('shared/js/chat-beauty.js'), { window, localStorage, console });
  const api = window.ChatBeauty;
  assert.equal(api.getThemePreset(), 'default');
  assert.equal(api.isArchiveV19(), true);
  assert.equal(api.setThemePreset('atmosphere'), true);
  assert.equal(api.getThemePreset(), 'atmosphere');
  assert.equal(data.maomao_chat_theme_preset, 'atmosphere');
  assert.equal(api.setThemePreset('nope'), false);
  assert.equal(api.getThemePreset(), 'atmosphere', 'unknown id does not clobber selection');
  assert.equal(api.setThemePreset('default'), true);
  assert.equal(api.isArchiveV19(), true);
});

test('store catalogue offers six themes with V19 first and no retired guard', () => {
  const store = read('theme-store/theme-store.html');
  const active = store.match(/var defaultThemes=\[([\s\S]*?)\];/)?.[1] || '';
  assert.equal((active.match(/\{id:/g) || []).length, 6);
  assert.ok(active.indexOf("id:'default'") < active.indexOf("id:'atmosphere'"));
  assert.doesNotMatch(store, /已退役/);
  assert.match(store, /market\.preview\('atmosphere'\)/);
});

test('store copy is honest: non-default themes only save a selection until live adaptation lands', () => {
  // Review P1-1 (88/100): whole/list themes have zero visual effect on the
  // live r21 surface, so copy/toasts must not claim they are applied.
  const store = read('theme-store/theme-store.html');
  const storefront = read('theme-store/storefront.js');
  const market = read('theme-store/market-expansion.js');
  for (const src of [store, storefront, market]) {
    assert.match(src, /已保存.*选择，活面适配待完成|只保存选择，活面适配待完成|保存选择后当前仍为 Archive V19/);
    assert.doesNotMatch(src, /已应用「'\+chosen|已应用「留白|已应用到聊天列表|覆盖聊天、动态与个人页|微信式聊天、联系人与动态布局|已适配聊天首页|实际适配页面|已经接入真实工程|聊天列表独立换肤|应用这套主题|应用薄影|免费获取并应用/);
  }
  assert.match(store, /已恢复 Archive V19 默认主题/, 'V19 default restore stays a real applied state');
  assert.match(storefront, /已保存选择 · 活面适配待完成/);
  const sw = read('sw.js');
  assert.equal((sw.match(/shared\/js\/chat-page-theme\.js\?v=/g) || []).length, 1, 'no duplicate precache entry');
  assert.match(sw, /chat-page-theme\.js\?v=20261228theme1/);
});

test('honest copy covers outfit bubbles, studio bubble tab and beauty page (review R1-R3)', () => {
  // R1: outfit scope label, apply toast and bubble-target modal.
  const collection = read('theme-store/collection-store.js');
  const storefront = read('theme-store/storefront.js');
  assert.match(collection, /bubbles:'聊天气泡（活面适配待完成）'/);
  assert.match(storefront, /\['bubbles','气泡'\]/, 'outfit toast must count bubbles as pending');
  assert.equal((storefront.match(/api\.toast\(outfitAppliedToast\(/g) || []).length, 2,
    'both outfit apply paths use the scope-aware toast');
  assert.doesNotMatch(storefront, /includes\('theme'\)\|\|chosen\.includes\('list'\)|includes\('theme'\)\|\|outfitScopes\.includes\('list'\)/,
    'old toast condition ignored bubbles');
  assert.match(storefront, /确认气泡保存位置/);
  assert.match(storefront, /确认后只保存气泡选择，活面适配待完成/);
  assert.doesNotMatch(storefront, /确认气泡应用位置|button\('确认应用','confirm-outfit-apply'/);
  assert.match(storefront, /'已应用，返回对应页面查看'/, 'real-effect scopes keep the applied toast');

  // R2: studio bubble tab saves only; list/detail keep the applied toast.
  const studio = read('theme-studio/studio.js');
  assert.match(studio, /tab==='bubble'\?'已保存气泡选择，活面适配待完成，当前聊天页仍为 Archive V19':'已应用，重新打开聊天即可查看'/);
  assert.match(studio, /全局或角色独立 · 活面适配待完成/);
  assert.match(studio, /next==='bubble'\?'保存气泡选择':'应用到聊天'/);
  assert.doesNotMatch(studio, /^\s*toast\('已应用，重新打开聊天即可查看'\);/m,
    'applied toast must not be unconditional');

  // R3: beauty page non-default status and CSS presets claim no live effect;
  // unreachable applied toasts for retired themes are gone.
  const beauty = read('beauty/beauty.html');
  assert.equal((beauty.match(/已保存主题选择：/g) || []).length, 5);
  assert.match(beauty, /CSS 预设当前只保存选择，活面适配待完成/);
  assert.match(beauty, /已保存启用选择 · 活面适配待完成/);
  assert.match(beauty, /已标记 · 活面适配待完成/);
  assert.doesNotMatch(beauty, /当前全局主题：(iMessage|QQ|银蝶之境|微信|薄影)|统一切换|统一使用珍珠白|下次打开时生效|会同时作用于聊天列表|已应用(微信页面|银蝶之境|iMessage 短信|QQ 风格|薄影)主题|覆盖聊天、联系人和动态|全局切换顶部/);
  assert.match(beauty, /当前全局主题：Archive V19/, 'V19 default status stays');
});
