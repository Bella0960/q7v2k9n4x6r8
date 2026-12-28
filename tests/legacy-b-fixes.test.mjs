import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/* 遗留组 B 修复回归（基线 cc6c115）：
 * 1) 朋友圈多图/评论图/空 comments[] 遮蔽 commentList
 * 2) 代付 saveData 吞错、月额度不重置/换对象继承
 * 3) 情侣无当前角色死局 + *_default 孤儿 + created 缺失排序崩溃
 * 4) 足迹无 id 角色显示名作键、换图 blob 不落盘不绑角色
 * 全部本地 mock，无网络。 */

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const IMG = (n) => 'data:image/jpeg;base64,' + n;

/* ---------- 1) 朋友圈共享归一化 ---------- */
function momentsUtils() {
  const p = resolve(root, 'shared/js/phone/moments-post-utils.js');
  assert.ok(existsSync(p), 'moments-post-utils.js 必须存在（两页共用归一化）');
  const win = {};
  vm.runInNewContext(readFileSync(p, 'utf8'), { window: win });
  const u = win.MomentsPostUtils;
  // vm realm 数组与本 realm 原型不同，deepEqual 前先展开
  return { postImages: (m) => [...u.postImages(m)], mergeComments: (m) => [...u.mergeComments(m)] };
}

test('1a postImages: images[] 全部返回（上限 9、去重、过滤非位图）', () => {
  const u = momentsUtils();
  const nine = Array.from({ length: 12 }, (_, i) => IMG('p' + i));
  assert.deepEqual(u.postImages({ image: nine[0], images: nine }), nine.slice(0, 9));
  assert.deepEqual(u.postImages({ images: [IMG('a'), IMG('a'), 'https://x/y.jpg', 'data:image/svg+xml;base64,AA', IMG('b')] }),
    [IMG('a'), IMG('b')]);
});

test('1a postImages: 无 images[] 时回退单图 image/imageData', () => {
  const u = momentsUtils();
  assert.deepEqual(u.postImages({ image: IMG('one') }), [IMG('one')]);
  assert.deepEqual(u.postImages({ imageData: IMG('two') }), [IMG('two')]);
  assert.deepEqual(u.postImages({ images: [], image: IMG('one') }), [IMG('one')]);
  assert.deepEqual(u.postImages({}), []);
  assert.deepEqual(u.postImages(null), []);
});

test('1b/1c mergeComments: 空 comments[] 不遮蔽 commentList，评论图保留', () => {
  const u = momentsUtils();
  const m = { comments: [], commentList: [{ name: '阿岚', text: '好看', image: IMG('c1'), time: 5 }] };
  const out = u.mergeComments(m);
  assert.equal(out.length, 1);
  assert.equal(out[0].author, '阿岚');
  assert.equal(out[0].image, IMG('c1'));
  assert.equal(out[0].timestamp, 5);
});

test('1c mergeComments: 双写同一条只算一条，两侧独有都保留并按时间排序', () => {
  const u = momentsUtils();
  const dual = { author: '我', name: '我', text: '同评', image: IMG('d'), time: 10, timestamp: 10, avatar: '' };
  const m = {
    comments: [dual, { author: '乙', text: '仅新字段', timestamp: 30 }],
    commentList: [{ ...dual }, { name: '甲', text: '仅旧字段', time: 20 }],
  };
  const out = u.mergeComments(m);
  assert.deepEqual(out.map((c) => c.text), ['同评', '仅旧字段', '仅新字段']);
  assert.equal(out[0].image, IMG('d'));
});

test('1c mergeComments: comments 为数字计数/缺失/脏条目不崩', () => {
  const u = momentsUtils();
  assert.deepEqual(u.mergeComments({ comments: 3, commentList: [{ name: '甲', text: 'x', time: 1 }] }).map(c => c.text), ['x']);
  assert.deepEqual(u.mergeComments({}), []);
  assert.deepEqual(u.mergeComments(null), []);
  assert.equal(u.mergeComments({ comments: [null, 'x', { author: '甲', text: 'y' }] }).length, 1);
});

test('1 两页都加载共享归一化并渲染 images[]（不再只读 m.image）', () => {
  for (const p of ['chat/moments/moments.html', 'chat/moments/my-moments.html']) {
    const page = read(p);
    assert.ok(page.includes('moments-post-utils.js'), p + ' 必须加载共享模块');
    assert.ok(page.includes('MomentsPostUtils.postImages'), p + ' 必须渲染多图');
    assert.ok(page.includes('MomentsPostUtils.mergeComments'), p + ' 评论必须走合并归一化');
  }
});

/* ---------- 2) 代付月额度（wallet-ledger 权威逻辑） ---------- */
function ledger() {
  const win = { document: { querySelector: () => null } };
  vm.runInNewContext(read('wallet/js/wallet-ledger.js'), { window: win });
  return win.WalletLedger;
}
function walletStore(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data,
  };
}
const monthKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');

test('2b closePayEffectiveUsed: 跨月归零、同月保留、存量无 month 按历史推断', () => {
  const L = ledger();
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  assert.equal(typeof L.closePayEffectiveUsed, 'function');
  assert.equal(L.closePayEffectiveUsed({ used: 480, month: monthKey(prev) }, now), 0, '上月已用不得带入本月');
  assert.equal(L.closePayEffectiveUsed({ used: 480, month: monthKey(now) }, now), 480);
  assert.equal(L.closePayEffectiveUsed({ used: 480, history: [{ amount: 480, time: prev.getTime() }] }, now), 0,
    '存量无 month 且最近一笔在上月 → 视为上月已用');
  assert.equal(L.closePayEffectiveUsed({ used: 480, history: [] }, now), 480,
    '存量无 month 无历史 → 保守按本月已用，不凭空放额度');
  assert.equal(L.closePayEffectiveUsed({ used: 'x' }, now), null, '脏 used 必须显式无效');
});

test('2b closePayUnderLock: 跨月后可再次代付并写入 month 与角色归属', () => {
  const L = ledger();
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  const cp = { enabled: true, roleId: 'roleB', roleName: '白露', limit: 500, used: 500, month: monthKey(prev),
    history: [{ txnId: 'old', amount: 500, note: '旧', time: prev.getTime() }] };
  const store = walletStore({
    workData: JSON.stringify({ balance: 1000, history: [] }),
    close_pay: JSON.stringify(cp),
  });
  const checkout = L.checkoutUnderLock(store, 'shop', null, 'items', 'close_pay', 100, 'party');
  const ok = L.closePayUnderLock(store, checkout, JSON.parse(store.getItem('close_pay')), 100, '商店');
  assert.equal(ok, true, '上月用满不得永久锁死本月');
  const saved = JSON.parse(store.getItem('close_pay'));
  assert.equal(saved.month, monthKey(now));
  assert.equal(saved.used, 100, '本月已用从 0 起算');
  assert.equal(saved.history.length, 2, '历史保留');
  assert.equal(saved.history[1].roleId, 'roleB', '新记录带角色归属');
});

test('2b closePayUnderLock: 同月超额仍拒绝（不因重置逻辑放宽）', () => {
  const L = ledger();
  const now = new Date();
  const cp = { enabled: true, roleId: 'r', roleName: '甲', limit: 500, used: 480, month: monthKey(now), history: [] };
  const store = walletStore({ workData: JSON.stringify({ balance: 1000, history: [] }), close_pay: JSON.stringify(cp) });
  const checkout = L.checkoutUnderLock(store, 'shop', null, 'items', 'close_pay', 100, 'party');
  assert.equal(L.closePayUnderLock(store, checkout, JSON.parse(store.getItem('close_pay')), 100, '商店'), false);
  assert.equal(JSON.parse(store.getItem('close_pay')).used, 480);
});

/* close-pay 页面：vm 驱动开关/选对象/额度 */
function closePayRuntime({ store, characters = [{ id: 'roleA', name: '阿岚' }, { id: 'roleB', name: '白露' }] }) {
  const page = read('wallet/close-pay.html');
  const start = page.lastIndexOf('<script>');
  const script = page.slice(start + '<script>'.length, page.indexOf('</script>', start));
  const els = {};
  const makeEl = (id) => (els[id] = els[id] || {
    id, innerHTML: '', textContent: '', value: '', style: {}, dataset: {},
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    addEventListener(ev, fn) { (this._h = this._h || {})[ev] = fn; },
  });
  const win = { document: { querySelector: () => null } };
  vm.runInNewContext(read('wallet/js/wallet-ledger.js'), { window: win });
  const sandbox = {
    localStorage: store,
    document: { getElementById: makeEl },
    window: { PhoneStorage: { getCharacters: () => characters }, WalletLedger: win.WalletLedger, history: { length: 1 } },
    location: {}, setTimeout, clearTimeout, JSON, Object, String, Number, Array, Math, Date, parseFloat, isFinite, console,
  };
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  return { els, get: makeEl };
}
function cpStore(seed) {
  const raw = { ...seed };
  let fail = false;
  return { raw, failWrites: (f) => { fail = f; },
    getItem: (k) => (k in raw ? raw[k] : null),
    setItem: (k, v) => { if (fail) throw new Error('QuotaExceededError'); raw[k] = String(v); },
    removeItem: (k) => delete raw[k] };
}

test('2a close-pay 保存失败：开关不假成功、界面回滚到已存状态', () => {
  const store = cpStore({ close_pay: JSON.stringify({ enabled: false, roleId: 'roleA', roleName: '阿岚', limit: 500, used: 0, history: [] }) });
  const r = closePayRuntime({ store });
  store.failWrites(true);
  r.get('cpSwitch')._h.click();
  assert.equal(JSON.parse(store.raw.close_pay).enabled, false, '磁盘未变');
  assert.match(r.get('toast').textContent, /没能保存|保存失败/, '必须如实提示失败');
  assert.equal(r.get('cpSwitch').classList.contains('on'), false, '开关视觉回滚');
});

test('2a close-pay 保存失败：额度不假成功', () => {
  const store = cpStore({ close_pay: JSON.stringify({ enabled: true, roleId: 'roleA', roleName: '阿岚', limit: 500, used: 0, history: [] }) });
  const r = closePayRuntime({ store });
  store.failWrites(true);
  const input = r.get('limitInput');
  input.value = '900';
  input._h.change.call(input);
  assert.equal(JSON.parse(store.raw.close_pay).limit, 500);
  assert.match(r.get('toast').textContent, /没能保存|保存失败/);
});

test('2b close-pay 换对象：已用清零、历史保留；重选同一对象不清零', () => {
  const now = new Date();
  const seed = { enabled: true, roleId: 'roleA', roleName: '阿岚', limit: 500, used: 300, month: monthKey(now),
    history: [{ txnId: 't1', amount: 300, note: '给阿岚', time: now.getTime(), roleId: 'roleA' }] };
  const store = cpStore({ close_pay: JSON.stringify(seed) });
  const r = closePayRuntime({ store });
  const overlay = r.get('pickerOverlay');
  const pick = (id, name) => overlay._h.click.call(overlay, {
    target: { closest: () => ({ dataset: { id, name, avatar: '' } }) },
  });
  pick('roleA', '阿岚');
  assert.equal(JSON.parse(store.raw.close_pay).used, 300, '重选同一对象不清零');
  pick('roleB', '白露');
  const saved = JSON.parse(store.raw.close_pay);
  assert.equal(saved.roleId, 'roleB');
  assert.equal(saved.used, 0, 'A 的已用不得算到 B 头上');
  assert.equal(saved.history.length, 1, '历史保留不丢');
  assert.equal(saved.month, monthKey(now));
});

test('2b close-pay 显示跨月已用为 0（本月进度）', () => {
  const now = new Date();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  const store = cpStore({ close_pay: JSON.stringify({ enabled: true, roleId: 'roleA', roleName: '阿岚', limit: 500, used: 500, month: monthKey(prev), history: [] }) });
  const r = closePayRuntime({ store });
  assert.match(r.get('progressText').textContent, /¥0 \/ ¥500/);
  assert.match(r.get('remainValue').textContent, /500/);
});

test('2 shop/takeout 结算可用性走同一月额度口径', () => {
  for (const p of ['wallet/shop.html', 'wallet/takeout.html']) {
    assert.ok(read(p).includes('closePayEffectiveUsed'), p + ' 必须用有效已用判断 canClose/剩余');
  }
  const cp = read('wallet/close-pay.html');
  assert.ok(cp.includes('phone_storage.js'), 'close-pay 必须加载 phone_storage（不再是死引用）');
  assert.ok(cp.includes('wallet-ledger.js'), 'close-pay 必须加载 wallet-ledger 共用月额度口径');
});

/* ---------- 3) 情侣空间 ---------- */
function coupleRuntime({ store, currentRole = '', search = '', characters = [{ id: 'roleA', name: '阿岚' }, { id: 'roleB', name: '白露' }] }) {
  const page = read('couple/couple.html');
  const start = page.indexOf('<script>');
  const script = page.slice(start + '<script>'.length, page.indexOf('</script>', start));
  const els = {};
  const makeEl = (id) => (els[id] = els[id] || {
    id, innerHTML: '', textContent: '', value: '', disabled: false, selected: false, style: {}, dataset: {}, children: [],
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { on ? this._s.add(c) : this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    addEventListener(ev, fn) { (this._h = this._h || {})[ev] = fn; },
    appendChild(c) { this.children.push(c); },
  });
  const sandbox = {
    localStorage: store,
    document: { getElementById: makeEl, createElement: (t) => makeEl(t + Math.random()), querySelectorAll: () => [] },
    location: { search, href: '' },
    URLSearchParams, confirm: () => true, FileReader: class {}, Image: class {},
    setTimeout, clearTimeout, JSON, Object, String, Number, Array, Math, Date, Promise, Error, console,
  };
  sandbox.window = sandbox;
  sandbox.PhoneStorage = { getCharacters: () => characters, getCurrentContactId: () => currentRole, getMyProfile: () => ({}) };
  sandbox.ChatHistoryAtomic = { appendIf: async () => ({ ok: true }), chatHistorySafe: async () => true };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  return { sb: sandbox, get: makeEl, els };
}
function coupleStore(seed = {}) {
  const raw = { ...seed };
  return { raw, getItem: (k) => (k in raw ? raw[k] : null),
    setItem: (k, v) => { raw[k] = String(v); }, removeItem: (k) => delete raw[k] };
}

test('3a 情侣无当前角色：给出角色选择入口，选后以该 id 重载（不再死局）', () => {
  const store = coupleStore();
  const r = coupleRuntime({ store, currentRole: '' });
  assert.equal(typeof r.sb.openRolePicker, 'function', '必须暴露角色选择入口');
  r.sb.openRolePicker();
  const html = r.get('sheetBody').innerHTML;
  assert.ok(html.includes('roleA') && html.includes('阿岚'), '选择列表含正式角色');
  assert.ok(html.includes('chooseCoupleRole'), '点击走 chooseCoupleRole');
  r.sb.chooseCoupleRole('roleB');
  assert.match(String(r.sb.location.href), /[?&]id=roleB/, '以所选 id 重载');
  assert.equal(store.raw.maoer_couple_bucket_default, undefined, '选择过程不写 default 桶');
});

test('3a 情侣旧 *_default 数据：进入角色空间时兼容迁移（复制不删除、冲突保留双份）', () => {
  const legacyBucket = JSON.stringify([{ id: 'l1', text: '旧心愿', done: false, created: '2025-01-01' }]);
  const legacyMoments = JSON.stringify([{ id: 'm1', text: '旧回忆', created: '2025-01-02' }]);
  const store = coupleStore({ maoer_couple_bucket_default: legacyBucket, maoer_couple_moments_default: legacyMoments });
  const r = coupleRuntime({ store, currentRole: 'roleA' });
  assert.equal(r.get('bucketDesc').textContent, '0/1 件', '旧清单可见');
  assert.equal(r.get('momentsDesc').textContent, '1 段', '旧回忆可见');
  assert.deepEqual(JSON.parse(store.raw.maoer_couple_bucket_roleA).map(x => x.text), ['旧心愿'], '迁移到角色键');
  assert.equal(store.raw.maoer_couple_bucket_default, legacyBucket, '旧键保留不删（可回滚）');
  assert.match(r.get('toast').textContent, /旧|迁移/, '给迁移提示');
});

test('3a 情侣旧数据与角色已有数据冲突：合并保留双份不覆盖', () => {
  const store = coupleStore({
    maoer_couple_bucket_default: JSON.stringify([{ id: 'l1', text: '旧心愿', done: false }]),
    maoer_couple_bucket_roleA: JSON.stringify([{ id: 'n1', text: '新心愿', done: true }]),
  });
  const r = coupleRuntime({ store, currentRole: 'roleA' });
  assert.equal(r.get('bucketDesc').textContent, '1/2 件', '双份都在');
  assert.deepEqual(JSON.parse(store.raw.maoer_couple_bucket_roleA).map(x => x.text).sort(), ['新心愿', '旧心愿']);
  /* 二次进入不重复迁移 */
  const r2 = coupleRuntime({ store, currentRole: 'roleA' });
  assert.equal(r2.get('bucketDesc').textContent, '1/2 件', '迁移只做一次');
});

test('3a 情侣旧数据已是子集：迁移无变化时不清空现有数据', () => {
  const store = coupleStore({
    maoer_couple_bucket_default: JSON.stringify([{ id: 'l1', text: '旧心愿', done: false }]),
    maoer_couple_bucket_roleA: JSON.stringify([{ id: 'l1', text: '旧心愿', done: false }, { id: 'n1', text: '新心愿', done: false }]),
  });
  const r = coupleRuntime({ store, currentRole: 'roleA' });
  assert.equal(r.get('bucketDesc').textContent, '0/2 件');
  r.sb.openSheet('bucket');
  assert.ok(r.get('sheetBody').innerHTML.includes('新心愿'));
});

test('3a 情侣无角色时旧数据不丢：提示先选角色且不写任何键', () => {
  const legacy = JSON.stringify([{ id: 'l1', text: '旧心愿', done: false }]);
  const store = coupleStore({ maoer_couple_bucket_default: legacy });
  const r = coupleRuntime({ store, currentRole: '' });
  assert.equal(store.raw.maoer_couple_bucket_default, legacy);
  assert.deepEqual(Object.keys(store.raw), ['maoer_couple_bucket_default'], '无角色不落新键');
  assert.match(r.get('loveDate').textContent + r.get('coupleSince').textContent, /角色|选择/, '页面提示选择角色');
});

test('3b 情侣 created 缺失/非字符串/条目为 null：排序与渲染不崩', () => {
  const store = coupleStore({
    maoer_couple_moments_roleA: JSON.stringify([
      { id: 'a', text: '无日期回忆' },
      { id: 'b', text: '有日期', created: '2026-01-01' },
      { id: 'c', text: '数字日期', created: 20260102 },
      null,
    ]),
    maoer_couple_bucket_roleA: JSON.stringify([null, { id: 'x', text: '清单', done: false }]),
    maoer_couple_msgs_roleA: JSON.stringify([null, { who: 'me', text: '悄悄话', time: '10:00' }]),
  });
  const r = coupleRuntime({ store, currentRole: 'roleA' });
  r.sb.openSheet('moments');
  assert.ok(r.get('sheetBody').innerHTML.includes('无日期回忆'));
  assert.ok(r.get('sheetBody').innerHTML.includes('有日期'));
  r.sb.openSheet('bucket');
  assert.ok(r.get('sheetBody').innerHTML.includes('清单'));
  r.sb.openSheet('msg');
  assert.ok(r.get('sheetBody').innerHTML.includes('悄悄话'));
});

/* ---------- 4) 足迹 ---------- */
test('4a 足迹无 id 角色：不再以显示名作键（源码守卫）', () => {
  const page = read('chat/footprint/footprint.html');
  assert.equal(/r\.id != null \? r\.id : r\.name/.test(page), false, 'renderRoles 不得 name 兜底');
  assert.equal(/item\.id != null \? item\.id : item\.name/.test(page), false, '生成查找不得 name 兜底');
  assert.equal(/String\(rid \|\| key\)/.test(page), false, '点击切换不得 name 兜底');
  assert.ok(page.includes('缺少'), '无 id 角色要给补 id 提示');
});

test('4b 足迹换图：走媒体仓落盘并绑角色/槽位，不再裸 blob 赋值', () => {
  const page = read('chat/footprint/footprint.html');
  assert.ok(page.includes('media-repository.js'), '必须加载媒体仓');
  assert.ok(page.includes('putBlob'), '换图必须 putBlob 落盘');
  assert.ok(page.includes('footprint_photo_'), '照片映射按角色键保存 assetId');
  assert.equal(/targetImg\.src = url/.test(page), false, '不得只赋 blob URL 不落盘');
});

test('4 白屏登记：六页 script 引用文件均存在（静态复核）', () => {
  for (const p of ['wallet/takeout.html', 'wallet/close-pay.html', 'couple/couple.html',
    'inspect-phone/phone.html', 'chat/moments/moments.html', 'chat/footprint/footprint.html']) {
    const page = read(p);
    const dir = p.split('/').slice(0, -1).join('/');
    for (const m of page.matchAll(/<script[^>]+src="([^"]+)"/g)) {
      const src = m[1].split('?')[0];
      if (/^(https?:)?\/\//.test(src)) continue;
      const parts = (dir + '/' + src).split('/');
      const out = [];
      for (const part of parts) { if (part === '..') out.pop(); else if (part !== '.') out.push(part); }
      assert.ok(existsSync(resolve(root, out.join('/'))), p + ' 引用的 ' + src + ' 必须存在');
    }
  }
});
