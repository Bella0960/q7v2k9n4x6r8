import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const bridge = readFileSync(new URL('shared/js/chat-v21-bridge.js', root), 'utf8');
const p0 = readFileSync(new URL('shared/js/chat-v21-p0.js', root), 'utf8');
const chat = readFileSync(new URL('chat/chat/chat.html', root), 'utf8');
const home = readFileSync(new URL('chat/v21/home.html', root), 'utf8');

function extract(src, startMarker, endMarker) {
  const a = src.indexOf(startMarker);
  const b = src.indexOf(endMarker, a);
  assert.ok(a >= 0 && b > a, 'markers found: ' + startMarker);
  return src.slice(a, b);
}

function harness(saved, initialCover) {
  const store = new Map(Object.entries(saved || {}));
  const classes = new Set(['photo', 'snow']);
  const el = {
    style: {},
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: c => classes.has(c),
    },
  };
  const drawer = {style: {}};
  const inputs = [];
  const sandbox = {
    console,
    StorageEvent: class { constructor(type, init) { this.type = type; this.key = init && init.key; } },
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    FileReader: class {
      readAsDataURL() { this.onload({target: {result: 'data:image/png;base64,AAAA'}}); }
    },
    Image: class {
      set src(v) { this.width = 200; this.height = 100; this.onload(); }
    },
    document: {
      getElementById: id => (id === 'homeCover' ? el
        : id === 'drawerWallPhoto' ? drawer
        : inputs.find(i => i.id === id) || null),
      createElement: tag => {
        if (tag === 'canvas') return {
          width: 0, height: 0,
          getContext: () => ({drawImage() {}}),
          toDataURL: () => 'data:image/jpeg;base64,BBBB',
        };
        const input = {
          tag, listeners: {}, removed: false, clicked: false, files: [],
          addEventListener(t, fn) { this.listeners[t] = fn; },
          remove() { this.removed = true; },
          click() { this.clicked = true; },
        };
        inputs.push(input);
        return input;
      },
      body: {appendChild() {}},
    },
  };
  sandbox.window = sandbox;
  sandbox.__MAO_V21_STATE__ = {cover: initialCover};
  sandbox.dispatchEvent = () => true;
  sandbox.toast = () => {};
  vm.createContext(sandbox);
  const fn = extract(bridge, 'function installR34CoverSync()', '\n  function installR34MemoSync()');
  vm.runInContext(fn + '\ninstallR34CoverSync();', sandbox);
  return {sandbox, store, el, drawer, classes, inputs};
}

test('uncustomized chat cover: demo removed, grey .photo remains, drawer synced', () => {
  const h = harness({}, 'snow');
  assert.equal(h.classes.has('snow'), false);
  assert.equal(h.el.style.backgroundImage, 'none');
  assert.equal(h.drawer.style.backgroundImage, 'none');
  assert.equal(h.sandbox.__MAO_V21_STATE__.cover, '');
});

test('saved user photo, saved preset and http cover are preserved + drawer synced', () => {
  const photo = harness({chat_list_cover_v1: 'data:image/jpeg;base64,USER'}, 'snow');
  assert.match(photo.el.style.backgroundImage, /data:image\/jpeg;base64,USER/);
  assert.equal(photo.drawer.style.backgroundImage, photo.el.style.backgroundImage);
  const preset = harness({chat_list_cover_v1: 'forest'}, 'snow');
  assert.equal(preset.el.style.backgroundImage, 'var(--forest)');
  assert.equal(preset.drawer.style.backgroundImage, 'var(--forest)');
  // http cover from profile (no saved record) must not be cleared to grey
  const http = harness({}, 'https://example.com/cover.jpg');
  assert.match(http.el.style.backgroundImage, /https:\/\/example\.com\/cover\.jpg/);
  assert.equal(http.drawer.style.backgroundImage, http.el.style.backgroundImage);
  assert.equal(http.sandbox.__MAO_V21_STATE__.cover, 'https://example.com/cover.jpg');
  // http cover in saved record also preserved
  const httpSaved = harness({chat_list_cover_v1: 'http://example.com/c.png'}, '');
  assert.match(httpSaved.el.style.backgroundImage, /http:\/\/example\.com\/c\.png/);
});

test('openCoverPicker (banner + drawer entry) opens system picker directly; cancel changes nothing', () => {
  const h = harness({chat_list_cover_v1: 'data:image/jpeg;base64,USER'}, 'snow');
  const before = h.el.style.backgroundImage;
  assert.equal(typeof h.sandbox.openCoverPicker, 'function');
  h.sandbox.openCoverPicker();
  const input = h.inputs.at(-1);
  assert.equal(input.type, 'file');
  assert.equal(input.accept, 'image/*');
  assert.equal(input.clicked, true);
  input.listeners.cancel();
  assert.equal(input.removed, true);
  assert.equal(h.el.style.backgroundImage, before);
  assert.equal(h.drawer.style.backgroundImage, before);
  assert.equal(h.store.get('chat_list_cover_v1'), 'data:image/jpeg;base64,USER');
  // change with no file (cancel path on some WebViews) also changes nothing
  h.sandbox.openCoverPicker();
  const input2 = h.inputs.at(-1);
  input2.files = [];
  input2.onchange();
  assert.equal(h.el.style.backgroundImage, before);
  assert.equal(h.store.get('chat_list_cover_v1'), 'data:image/jpeg;base64,USER');
  // changeHomeCover alias routes to the same picker, no preset cycling
  h.sandbox.changeHomeCover();
  assert.equal(h.inputs.at(-1).type, 'file');
  assert.equal(h.inputs.at(-1).clicked, true);
});

test('picking a photo applies to banner + drawer and persists it', () => {
  const h = harness({}, 'snow');
  h.sandbox.openCoverPicker();
  const input = h.inputs.at(-1);
  input.files = [{name: 'x.png'}];
  input.onchange();
  assert.match(h.el.style.backgroundImage, /data:image\/jpeg;base64,BBBB/);
  assert.equal(h.drawer.style.backgroundImage, h.el.style.backgroundImage);
  assert.equal(h.store.get('chat_list_cover_v1'), 'data:image/jpeg;base64,BBBB');
  assert.equal(h.classes.has('snow'), false);
});

test('home first frame: no demo class/default, seed normalized before paint', () => {
  assert.match(home, /<span class="photo" id="homeCover">/);
  assert.doesNotMatch(home, /class="photo snow" id="homeCover"/);
  assert.match(home, /cover:'',messages/);
  assert.match(home, /\.photo\{background-color:#dedede/);
  assert.match(home, /\.dw-photo\{[^}]*background-color:#dedede/);
  // profile preset ignored, user photo/http + saved record kept in seed
  assert.match(home, /data:image\\\/\|https\?:\\\/\\\/\|blob:\)\/i\.test\(profile\.cover/);
  assert.match(home, /savedCover&&\(\/\^data:image/);
  // banner + drawer both call openCoverPicker; home fallback is direct file input, no preset grid
  assert.equal((home.match(/onclick="openCoverPicker\(\)"/g) || []).length, 2);
  assert.doesNotMatch(home, /class="cover-grid"/);
  assert.match(home, /function openCoverPicker\(\)\{const input=document\.createElement\('input'\)/);
  assert.match(home, /function changeHomeCover\(\)\{openCoverPicker\(\)\}/);
  // applyHomeCover in home syncs drawer and empty -> none
  assert.match(home, /drawerWallPhoto'\);if\(dw\)dw\.style\.backgroundImage=coverImageValue\(state\.cover\)/);
  assert.match(home, /return 'none'\}/);
});

test('archive covers: uncustomized default is grey, not demo; chat background untouched', () => {
  assert.match(p0, /archiveCoverKey\('favorites'\)[^]*?classList\.remove\('snow','forest','ridge'\)/);
  assert.match(p0, /key\.indexOf\('chat_bg_'\) === 0/);
  assert.match(p0, /R5_BG_PRESETS = \['snow', 'forest', 'ridge'\]/);
});

test('chat list cover default grey is #dedede and click picks directly', () => {
  assert.match(chat, /\.archive-homebanner\{[^}]*background:#dedede/);
  assert.match(chat, /#coverBox\{[^}]*background-color:#dedede/);
  assert.doesNotMatch(chat, /archive-homebanner[^}]*#dcdcdc/);
  assert.match(chat, /coverClickArea'\)\.addEventListener\('click'[^]*?coverInput'\)\.click\(\)/);
});
