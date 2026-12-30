import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(resolve(root, 'shared/js/safe-area.js'), 'utf8');

function harness() {
  const vars = new Map();
  const listeners = { window: {}, document: {}, vv: {} };
  const timers = [];
  let now = 100000;
  const rootEl = {
    style: { setProperty: (k, v) => vars.set(k, v) },
    appendChild() {},
  };
  const document = {
    documentElement: rootEl,
    activeElement: null,
    body: { classList: { contains: (c) => c === 'shell-page' } },
    createElement: () => ({ setAttribute() {}, style: {}, parentNode: null }),
    addEventListener: (type, fn) => { listeners.document[type] = fn; },
  };
  const window = {
    innerHeight: 800,
    innerWidth: 390,
    scrollY: 0,
    visualViewport: {
      height: 800,
      scale: 1,
      addEventListener: (type, fn) => { listeners.vv[type] = fn; },
    },
    matchMedia: () => ({ matches: true }),
    getComputedStyle: () => ({ getPropertyValue: () => '0px' }),
    requestAnimationFrame: (fn) => fn(),
    setTimeout: (fn, delay) => { timers.push({ fn, delay }); return timers.length; },
    clearTimeout() {},
    addEventListener: (type, fn) => { listeners.window[type] = fn; },
    scrollTo(x, y) { window.scrollY = y; window.scrolledTo = [x, y]; },
  };
  const sandbox = {
    window,
    document,
    navigator: { maxTouchPoints: 5 },
    Date: { now: () => now },
    Number,
  };
  sandbox.window.__sandbox = sandbox;
  vm.runInNewContext(source, sandbox);
  return {
    vars, listeners, timers, window, document,
    advance(ms) { now += ms; },
    runTimers() { timers.splice(0).forEach((t) => t.fn()); },
    resize(height) {
      window.innerHeight = height;
      window.visualViewport.height = height;
      listeners.window.resize();
    },
  };
}

const searchInput = { tagName: 'INPUT', type: 'search', disabled: false, readOnly: false };

test('搜索回车失焦后键盘高度不写进视口变量', () => {
  const h = harness();
  assert.equal(h.vars.get('--mao-viewport-height'), '800px');
  // Enter: blur happens first, then Android shrinks innerHeight mid-animation.
  h.listeners.document.focusout({ target: searchInput });
  h.resize(500);
  assert.equal(h.vars.get('--mao-viewport-height'), '800px');
  // Keyboard fully gone: real height restored, trailing re-measure settles.
  h.resize(800);
  h.runTimers();
  assert.equal(h.vars.get('--mao-viewport-height'), '800px');
});

test('失焦窗口外真实高度变化仍生效', () => {
  const h = harness();
  h.listeners.document.focusout({ target: searchInput });
  h.advance(1501);
  h.resize(640);
  assert.equal(h.vars.get('--mao-viewport-height'), '640px');
});

test('逐步键盘动画不能棘轮写矮', () => {
  const h = harness();
  h.listeners.document.focusout({ target: searchInput });
  for (const height of [760, 720, 680, 620, 560, 500, 560, 640, 730]) {
    h.resize(height);
    assert.equal(h.vars.get('--mao-viewport-height'), '800px', `height ${height}`);
  }
  h.resize(800);
  h.runTimers();
  assert.equal(h.vars.get('--mao-viewport-height'), '800px');
});

test('shadow DOM 失焦用 composedPath 识别', () => {
  const h = harness();
  const host = { tagName: 'DIV', shadowRoot: { activeElement: null } };
  h.listeners.document.focusout({ target: host, composedPath: () => [searchInput, host] });
  h.resize(500);
  assert.equal(h.vars.get('--mao-viewport-height'), '800px');
});

test('旋转宽度变化不被失焦守卫压住', () => {
  const h = harness();
  h.listeners.document.focusout({ target: searchInput });
  h.window.innerWidth = 800;
  h.resize(390);
  assert.equal(h.vars.get('--mao-viewport-height'), '390px');
});

test('非文本失焦不触发键盘守卫', () => {
  const h = harness();
  h.listeners.document.focusout({ target: { tagName: 'BUTTON' } });
  h.resize(500);
  assert.equal(h.vars.get('--mao-viewport-height'), '500px');
});

test('键盘收起后 shell 页滚动复位', () => {
  const h = harness();
  h.window.scrollY = 240;
  h.listeners.document.focusout({ target: searchInput });
  h.resize(500); // guard blocks the keyboard shrink
  h.runTimers();
  assert.deepEqual(h.window.scrolledTo, [0, 0]);
});

test('没拦到键盘收缩时不拽回顶部', () => {
  const h = harness();
  h.window.scrollY = 240;
  h.listeners.document.focusout({ target: searchInput });
  h.runTimers();
  assert.equal(h.window.scrolledTo, undefined);
});

test('点下方按钮失焦不拽回顶部', () => {
  const h = harness();
  h.window.scrollY = 240;
  h.listeners.document.focusout({ target: searchInput, relatedTarget: { tagName: 'BUTTON' } });
  h.resize(500);
  h.runTimers();
  assert.equal(h.window.scrolledTo, undefined);
});

test('失焦后用户触摸滚动取消复位', () => {
  const h = harness();
  h.window.scrollY = 240;
  h.listeners.document.focusout({ target: searchInput });
  h.resize(500);
  h.listeners.window.touchstart();
  h.runTimers();
  assert.equal(h.window.scrolledTo, undefined);
});

test('聚焦切换到另一个文本框不拽回顶部', () => {
  const h = harness();
  h.window.scrollY = 240;
  h.listeners.document.focusout({ target: searchInput });
  h.resize(500);
  h.document.activeElement = searchInput;
  h.runTimers();
  assert.equal(h.window.scrolledTo, undefined);
});

test('高度恢复后守卫解除，窗口内真实缩小生效', () => {
  const h = harness();
  h.listeners.document.focusout({ target: searchInput });
  h.resize(500);
  assert.equal(h.vars.get('--mao-viewport-height'), '800px');
  h.resize(800);
  h.resize(640);
  assert.equal(h.vars.get('--mao-viewport-height'), '640px');
});

test('慢设备迟到拦截仍复位滚动', () => {
  const h = harness();
  h.window.scrollY = 240;
  h.listeners.document.focusout({ target: searchInput });
  h.timers.filter((t) => t.delay <= 500).forEach((t) => t.fn());
  assert.equal(h.window.scrolledTo, undefined);
  h.advance(600);
  h.resize(500); // guard blocks late, after the 500ms check already ran
  h.timers.filter((t) => t.delay === 900).forEach((t) => t.fn());
  assert.deepEqual(h.window.scrolledTo, [0, 0]);
});

test('失焦后滚轮取消复位', () => {
  const h = harness();
  h.window.scrollY = 240;
  h.listeners.document.focusout({ target: searchInput });
  h.resize(500);
  h.listeners.window.wheel();
  h.runTimers();
  assert.equal(h.window.scrolledTo, undefined);
});

test('聚焦中键盘压缩仍不改高度（原守卫保留）', () => {
  const h = harness();
  h.document.activeElement = searchInput;
  h.resize(500);
  assert.equal(h.vars.get('--mao-viewport-height'), '800px');
});
