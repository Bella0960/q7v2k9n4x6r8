import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import vm from 'node:vm';

/* 咖啡馆底栏 visualViewport 适配回归：
 * 键盘态隐藏底栏、横屏/宽屏守卫清零、inset 间隙背景填充、工具栏 inset 封顶。
 * 用 vm 夹具驱动 cafe.html 尾部适配脚本，不冒充真机键盘验证。 */

const root = fileURLToPath(new URL('../', import.meta.url));
const source = readFileSync(resolve(root, 'cafe/cafe.html'), 'utf8');

function adapterScript() {
  const byId = source.match(/<script id="cafe-nav-viewport">([\s\S]*?)<\/script>/);
  if (byId) return byId[1];
  const blocks = [...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const hit = blocks.filter(b => b.includes("querySelector('.cafe-nav')") && b.includes('visualViewport'));
  assert.equal(hit.length, 1, 'cafe nav viewport adapter script not found');
  return hit[0];
}

function fixture() {
  const frames = new Map();
  const timers = [];
  let seq = 0;
  const classes = new Set();
  const attrs = new Map();
  const vars = new Map();
  const nav = {
    inert: false,
    classList: {
      toggle(name, force) { if (force) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
    style: {
      setProperty(k, v) { vars.set(k, v); },
      getPropertyValue(k) { return vars.get(k) || ''; },
    },
    setAttribute(k, v) { attrs.set(k, v); },
    removeAttribute(k) { attrs.delete(k); },
    getBoundingClientRect() {
      // fixed bottom:var(--cafe-nav-inset) 的布局底边；键盘隐藏位移不计入布局测量夹具
      const inset = parseFloat(vars.get('--cafe-nav-inset')) || 0;
      return { bottom: window.innerHeight - inset };
    },
  };
  function target(obj = {}) {
    const handlers = {};
    return Object.assign(obj, {
      addEventListener(k, f) { (handlers[k] ||= []).push(f); },
      emit(k) { (handlers[k] || []).forEach(f => f()); },
    });
  }
  const vv = target({ height: 844, width: 390, offsetTop: 0, scale: 1 });
  const window = target({
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: vv,
    matchMedia: q => ({ matches: q.includes('max-width:768px') ? window.innerWidth <= 768 : false }),
  });
  const document = target({
    activeElement: null,
    querySelector: sel => (sel === '.cafe-nav' ? nav : null),
  });
  const context = {
    window,
    document,
    requestAnimationFrame: f => { frames.set(++seq, f); return seq; },
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; },
    getComputedStyle: () => ({ bottom: (parseFloat(vars.get('--cafe-nav-inset')) || 0) + 'px' }),
  };
  vm.runInNewContext(adapterScript(), context);
  function flush() {
    const current = [...frames.values()];
    frames.clear();
    current.forEach(f => f());
  }
  function runTimers() {
    const due = timers.splice(0);
    due.forEach(t => t.f());
    flush();
  }
  const editable = { matches: () => true };
  const nonEditable = { matches: () => false };
  return { window, document, vv, nav, classes, attrs, vars, flush, runTimers, editable, nonEditable };
}

const inset = f => f.vars.get('--cafe-nav-inset') || '0px';
const keyboardHidden = f => f.classes.has('cafe-nav--keyboard');

test('toolbar gap lifts nav by measured inset capped at 96, nav stays visible', () => {
  const f = fixture();
  assert.equal(inset(f), '0px');
  f.vv.height = 760; f.vv.emit('resize'); f.flush();
  assert.equal(inset(f), '84px');
  assert.equal(keyboardHidden(f), false);
  f.vv.height = 640; f.vv.emit('resize'); f.flush();
  assert.equal(inset(f), '96px', 'inset must stay capped');
  f.vv.height = 844; f.vv.emit('resize'); f.flush();
  assert.equal(inset(f), '0px', 'restored viewport clears stale inset');
});

test('iOS-style keyboard (visualViewport shrinks, layout height stable) hides nav, restore shows it', () => {
  const f = fixture();
  f.vv.height = 760; f.vv.emit('resize'); f.flush();
  assert.equal(inset(f), '84px');
  f.document.activeElement = f.editable;
  f.document.emit('focusin'); f.flush();
  f.vv.height = 500; f.vv.emit('resize'); f.flush();
  assert.equal(keyboardHidden(f), true, 'keyboard state must hide bottom nav');
  assert.equal(f.nav.inert, true);
  assert.equal(f.attrs.get('aria-hidden'), 'true');
  assert.equal(inset(f), '0px', 'keyboard state must not keep floating inset');
  // 切换输入框：失焦后仍有可编辑元素聚焦，键盘未收起，不得提前显示
  f.document.emit('focusout'); f.runTimers();
  assert.equal(keyboardHidden(f), true);
  // 收起键盘
  f.document.activeElement = f.nonEditable;
  f.vv.height = 844; f.document.emit('focusout'); f.runTimers(); f.runTimers();
  assert.equal(keyboardHidden(f), false);
  assert.equal(f.nav.inert, false);
  assert.equal(f.attrs.has('aria-hidden'), false);
  assert.equal(inset(f), '0px');
});

test('Android-style keyboard (layout height also shrinks) hides nav via baseline, restore shows it', () => {
  const f = fixture();
  f.document.activeElement = f.editable;
  f.document.emit('focusin'); f.flush();
  f.window.innerHeight = 500; f.vv.height = 500;
  f.window.emit('resize'); f.vv.emit('resize'); f.flush();
  assert.equal(keyboardHidden(f), true, 'baseline shrink while editing must hide nav');
  f.document.activeElement = null;
  f.window.innerHeight = 844; f.vv.height = 844;
  f.document.emit('focusout'); f.runTimers(); f.runTimers();
  assert.equal(keyboardHidden(f), false);
  assert.equal(inset(f), '0px');
});

test('small shrink while editing is toolbar/accessory, not keyboard: nav stays with inset', () => {
  const f = fixture();
  f.document.activeElement = f.editable;
  f.vv.height = 784; f.vv.emit('resize'); f.flush();
  assert.equal(keyboardHidden(f), false);
  assert.equal(inset(f), '60px');
});

test('landscape and wide guards reset inset and never hide nav', () => {
  const f = fixture();
  f.vv.height = 760; f.vv.emit('resize'); f.flush();
  assert.equal(inset(f), '84px');
  // 横屏小宽（<=768 仍命中媒体查询）：守卫清零，不按竖屏逻辑抬升/隐藏
  f.window.innerWidth = 667; f.window.innerHeight = 375;
  f.vv.width = 667; f.vv.height = 320;
  f.document.activeElement = f.editable;
  f.window.emit('resize'); f.flush();
  assert.equal(inset(f), '0px', 'landscape must clear portrait inset');
  assert.equal(keyboardHidden(f), false, 'landscape guard must not hide nav');
  // 横屏大宽（>768）：同样清零且不残留键盘隐藏态
  f.window.innerWidth = 844; f.window.innerHeight = 390;
  f.vv.width = 844; f.vv.height = 390;
  f.window.emit('resize'); f.flush();
  assert.equal(inset(f), '0px');
  assert.equal(keyboardHidden(f), false);
  // 回竖屏恢复正常测量
  f.window.innerWidth = 390; f.window.innerHeight = 844;
  f.vv.width = 390; f.vv.height = 760;
  f.document.activeElement = null;
  f.window.emit('resize'); f.flush();
  assert.equal(inset(f), '84px');
});

test('rotating to landscape while keyboard-hidden restores nav immediately', () => {
  const f = fixture();
  f.document.activeElement = f.editable;
  f.vv.height = 500; f.vv.emit('resize'); f.flush();
  assert.equal(keyboardHidden(f), true);
  f.window.innerWidth = 844; f.window.innerHeight = 390;
  f.vv.width = 844; f.vv.height = 390;
  f.window.emit('orientationchange'); f.flush();
  assert.equal(keyboardHidden(f), false);
  assert.equal(f.nav.inert, false);
  assert.equal(inset(f), '0px');
});

test('rotating back to portrait with keyboard still open hides nav again (baseline kept per width)', () => {
  const f = fixture();
  f.document.activeElement = f.editable;
  f.document.emit('focusin'); f.flush();
  f.window.innerHeight = 500; f.vv.height = 500;
  f.window.emit('resize'); f.flush();
  assert.equal(keyboardHidden(f), true);
  f.window.innerWidth = 844; f.window.innerHeight = 390;
  f.vv.width = 844; f.vv.height = 390;
  f.window.emit('orientationchange'); f.flush();
  assert.equal(keyboardHidden(f), false);
  f.window.innerWidth = 390; f.window.innerHeight = 500;
  f.vv.width = 390; f.vv.height = 500;
  f.window.emit('orientationchange'); f.flush();
  assert.equal(keyboardHidden(f), true, 'portrait baseline must survive the landscape detour');
});

test('pinch zoom is not treated as keyboard or toolbar', () => {
  const f = fixture();
  f.document.activeElement = f.editable;
  f.vv.scale = 1.5; f.vv.height = 500; f.vv.emit('resize'); f.flush();
  assert.equal(keyboardHidden(f), false);
  assert.equal(inset(f), '0px');
});

test('CSS fills the inset gap below nav and hides nav in keyboard state', () => {
  assert.match(source, /\.cafe-nav::after\{[^}]*top:100%[^}]*height:var\(--cafe-nav-inset,0px\)[^}]*background:rgba\(255,255,255,\.96\)/,
    'gap below lifted nav must be filled with nav background');
  assert.match(source, /\.cafe-nav\.cafe-nav--keyboard\{[^}]*visibility:hidden[^}]*pointer-events:none/,
    'keyboard state class must hide nav and disable pointer events');
  assert.match(source, /\.cafe-nav\.cafe-nav--keyboard\{[^}]*transform:translate\(-50%,/,
    'keyboard state must slide nav below the viewport, keeping horizontal centering');
});
