import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../chat/footprint/footprint.html', import.meta.url), 'utf8');
const footprintAI = new vm.Script(readFileSync(new URL('../chat/footprint/footprint-ai.js', import.meta.url), 'utf8'));
const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), match => new vm.Script(match[1]));
const day = '2026-12-27';

function fixture(records = new Map()) {
  const data = selector => {
    const classes = new Set();
    return {
      selector,
      dataset: {},
      handlers: {},
      classList: {
        add: key => classes.add(key), remove: key => classes.delete(key),
        contains: key => classes.has(key),
        toggle: key => classes.has(key) ? classes.delete(key) : classes.add(key)
      },
      addEventListener(event, callback) { this.handlers[event] = callback; },
      removeAttribute(name) { delete this[name]; },
      click() { this.clicked = true; }
    };
  };
  const nodes = new Map();
  function el(selector) {
    if (!nodes.has(selector)) nodes.set(selector, data(selector));
    return nodes.get(selector);
  }
  const pages = ['home', 'calendar', 'detail'].map(p => el('#page-' + p));
  el('#page-detail').querySelector = selector => el('#page-detail ' + selector);
  const documentListeners = new Map();
  const document = {
    getElementById: id => el('#' + id), querySelector: el,
    querySelectorAll: selector => selector === '.page' ? pages :
      selector === '.nav-btn' ? Array.from({length: 3}, (_, i) => el('.nav-btn:' + i)) : [],
    addEventListener(event, fn) {
      documentListeners.set(event, [...documentListeners.get(event) || [], fn]);
    },
    body: el('body')
  };
  const roles = [{ id: 'a', name: '同名', persona: '甲角色' }, { id: 'b', name: '同名', persona: '乙角色' }];
  const storage = { getItem: key => records.get(key) ?? null, setItem: (key, val) => records.set(key, val) };
  const revoked = [];
  let save = async () => ({ ok: true, value: { assetId: 'uploaded-photo' } });
  let load = async assetId => ({
    ok: true, value: { url: 'blob:' + assetId, revoke: () => revoked.push(assetId) }
  });
  const media = { putBlob: (...args) => save(...args), toObjectUrl: (...args) => load(...args) };
  const window = {
    confirm: () => true,
    location: { search: '?roleId=a&date=' + day },
    __MAO_ACCOUNT_SCOPE__: { ready: true, accountId: 'fixture' },
    PhoneStorage: { getCharacters: () => roles, getApiConfig: () => ({ apiKey: 'synthetic', model: 'fixture' }), repository: { media: () => media } },
    WorldEvents: { listForRole: () => ({ ok: true, value: [] }) }
  };
  const context = vm.createContext({
    window, document, localStorage: storage, URLSearchParams, URL,
    setTimeout() {}, clearTimeout() {}
  });
  footprintAI.runInContext(context);
  for (const script of scripts) script.runInContext(context);
  async function click(selector, dataset = {}) {
    const target = { closest: candidate => candidate.split(', ').includes(selector) ? { dataset } : null };
    for (const fn of documentListeners.get('click')) await fn({ target });
  }
  const run = source => vm.runInContext(source, context);
  return { window, records, el, run, click, revoked, onSave: fn => { save = fn; }, onLoad: fn => { load = fn; } };
}
const record = (title, fields = {}) => ({
  [day]: [{id: 'shared-legacy-id', action: title, status: '平静', thought: title + '的心声', time: '08:30', ...fields}]
});
const show = f => f.run("switchPage('detail')");
const detailTitle = f => f.el('#page-detail .detail-title').textContent;
const addPhoto = async f => {
  await f.click('#addPhotoBtn');
  const picker = f.el('#photoPicker');
  assert.equal(picker.clicked, true);
  picker.files = [{ type: 'image/png' }];
  return picker.handlers.change();
};
const flush = () => new Promise(resolve => setImmediate(resolve));

test('role-switch reproducer clears detail even for same-name roles, then resolves duplicate IDs within the selected role and date', async () => {
  const f = fixture(new Map([['footprint_a', JSON.stringify(record('A 的足迹'))]]));
  await f.click('.t-item', { id: 'shared-legacy-id' });
  assert.equal(detailTitle(f), 'A 的足迹');
  f.run("switchPage('home')");
  await f.click('.role-item', { roleId: 'b' });
  assert.match(f.el('.timeline').innerHTML, /这一天还没有足迹/);
  show(f);
  assert.equal(detailTitle(f), '');
  assert.equal(f.el('#page-detail .fp-detail-empty').hidden, false);
  assert.equal(f.el('#page-detail .collage-area').hidden, true);

  f.records.set('footprint_b', JSON.stringify(record('B 的足迹')));
  show(f);
  assert.equal(detailTitle(f), 'B 的足迹');
  await f.click('.w-day', { date: '2026-12-26' });
  show(f);
  assert.equal(detailTitle(f), '');
});

test('upload updates just the selected record and reloads its image via the media repository', async () => {
  const records = new Map([
    ['footprint_a', JSON.stringify(record('A 的足迹'))],
    ['footprint_b', JSON.stringify(record('B 的足迹'))]
  ]);
  const f = fixture(records);
  show(f);
  assert.equal(f.el('#addPhotoBtn').hidden, false);
  assert.equal(f.el('#replacePhotoBtn').hidden, true);
  await addPhoto(f);
  assert.equal(JSON.parse(records.get('footprint_a'))[day][0].photoAssetId, 'uploaded-photo');
  assert.equal(JSON.parse(records.get('footprint_b'))[day][0].photoAssetId, undefined);
  const reopened = fixture(records);
  show(reopened);
  await flush();
  assert.equal(reopened.el('#footprintPhoto').src, 'blob:uploaded-photo');
  assert.equal(reopened.el('#addPhotoBtn').hidden, true);
  reopened.run("switchPage('calendar')");
  assert.deepEqual(reopened.revoked, ['uploaded-photo']);
});

test('switching roles while a file saves or loads cannot overwrite or paint the other role', async () => {
  const records = new Map([['footprint_a', JSON.stringify(record('A', {photoAssetId: 'old'}))]]);
  const f = fixture(records);
  let finishLoad, finishSave;
  const loading = new Promise(resolve => { finishLoad = resolve; });
  const saving = new Promise(resolve => { finishSave = resolve; });
  f.onLoad(() => loading);
  f.onSave(() => saving);
  show(f);
  const attach = addPhoto(f);
  await flush();
  f.run("switchPage('home')");
  await f.click('.role-item', { roleId: 'b' });
  show(f);
  finishSave({ ok: true, value: { assetId: 'wrong' } });
  finishLoad({ ok: true, value: { url: 'blob:old', revoke: () => f.revoked.push('old') } });
  await attach;
  await flush();
  assert.equal(JSON.parse(records.get('footprint_a'))[day][0].photoAssetId, 'old');
  assert.equal(records.has('footprint_b'), false);
  assert.equal(f.el('#footprintPhoto').src, undefined);
  assert.deepEqual(f.revoked, ['old']);
});

test('original three-button navigation is outside the shared scrollable content', () => {
  const nav = html.match(/<nav class="bottom-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
  assert.equal([...nav.matchAll(/class="nav-btn/g)].length, 3);
  assert.match(html, /\.app\s*\{[^}]*height:\s*var\(--mao-viewport-height, 100dvh\)[^}]*flex-direction:\s*column/s);
  assert.match(html, /\.page\s*\{[^}]*flex:\s*1;\s*min-height:\s*0;\s*overflow-y:\s*auto/);
  assert.match(html, /\.bottom-nav\s*\{[^}]*flex:\s*0\s+0\s+auto/);
});

test('the selected persona generates its own entries, and a delayed result is discarded after changing roles', async () => {
  const f = fixture();
  const response = action => Promise.resolve({
    ok: true, data: { entries: ['08:30', '12:00', '19:00'].map((time, i) => ({
      time, action: action + i, status: '平静', thought: '记下来'
    })) }
  });
  f.window.PhoneAPI = { completeJSON({ user }) {
    assert.match(user, /甲角色/);
    assert.doesNotMatch(user, /乙角色/);
    return response('甲的行程');
  }};
  await f.run('refreshToday()');
  assert.match(f.records.get('footprint_a'), /甲的行程/);
  assert.equal(f.records.has('footprint_b'), false);

  let finish;
  await f.click('.role-item', { roleId: 'b' });
  f.window.PhoneAPI.completeJSON = ({ user }) => {
    assert.match(user, /乙角色/);
    return new Promise(resolve => { finish = resolve; });
  };
  const generation = f.run('refreshToday()');
  await f.click('.role-item', { roleId: 'a' });
  finish(await response('乙的行程'));
  await generation;
  assert.equal(f.records.has('footprint_b'), false);
  assert.doesNotMatch(f.records.get('footprint_a'), /乙的行程/);
  assert.match(f.el('.timeline').innerHTML, /甲的行程/);
});
