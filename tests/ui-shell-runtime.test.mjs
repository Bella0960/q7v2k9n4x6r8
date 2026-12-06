import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const shellSource = readFileSync(new URL('../shared/shell/shell.js', import.meta.url), 'utf8');
const platformSource = readFileSync(new URL('../shared/shell/platform/web.js', import.meta.url), 'utf8');
const shellCss = readFileSync(new URL('../shared/shell/shell.css', import.meta.url), 'utf8');

class StyleMap {
  constructor() { this.values = new Map(); this.priorities = new Map(); }
  setProperty(name, value, priority = '') {
    this.values.set(String(name), String(value));
    this.priorities.set(String(name), String(priority));
  }
  getPropertyValue(name) { return this.values.get(name) || ''; }
  getPropertyPriority(name) { return this.priorities.get(name) || ''; }
  removeProperty(name) {
    const old = this.values.get(name) || '';
    this.values.delete(name);
    this.priorities.delete(name);
    return old;
  }
}

function makeElement(tag = 'div') {
  const attributes = new Map();
  const element = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    style: new StyleMap(),
    children: [],
    parentNode: null,
    hidden: false,
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    removeChild(child) {
      const index = this.children.indexOf(child);
      if (index >= 0) this.children.splice(index, 1);
      child.parentNode = null;
      return child;
    },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
    hasAttribute(name) { return attributes.has(name); },
    removeAttribute(name) { attributes.delete(name); },
    addEventListener() {},
    removeEventListener() {}
  };
  return element;
}

function makeHarness(options = {}) {
  const root = makeElement('html');
  const body = makeElement('body');
  const docListeners = new Map();
  const windowListeners = new Map();
  const vvListeners = new Map();
  const computedInsets = options.insets || { top: 47, right: 0, bottom: 34, left: 0 };
  const documentNode = {
    documentElement: root,
    body,
    visibilityState: options.visibilityState || 'visible',
    createElement(tag) { return makeElement(tag); },
    addEventListener(type, handler) { docListeners.set(type, handler); },
    removeEventListener(type) { docListeners.delete(type); },
    dispatch(type, event = {}) {
      const handler = docListeners.get(type);
      if (handler) handler(Object.assign({ type, target: documentNode }, event));
    }
  };
  root.appendChild(body);

  const vv = {
    width: options.vvWidth ?? 390,
    height: options.vvHeight ?? 700,
    offsetTop: options.offsetTop ?? 0,
    offsetLeft: options.offsetLeft ?? 0,
    scale: 1,
    addEventListener(type, handler) { vvListeners.set(type, handler); },
    removeEventListener(type) { vvListeners.delete(type); },
    emit(type) { const handler = vvListeners.get(type); if (handler) handler({ type }); }
  };
  const windowObject = {
    innerWidth: options.innerWidth ?? 390,
    innerHeight: options.innerHeight ?? 844,
    visualViewport: options.noVisualViewport ? null : vv,
    navigator: { standalone: !!options.standalone },
    matchMedia() { return { matches: !!options.standalone }; },
    document: documentNode,
    requestAnimationFrame(handler) { handler(); return 1; },
    addEventListener(type, handler) { windowListeners.set(type, handler); },
    removeEventListener(type) { windowListeners.delete(type); },
    dispatch(type, event = {}) {
      const handler = windowListeners.get(type);
      if (handler) handler(Object.assign({ type, target: windowObject }, event));
    }
  };
  windowObject.getComputedStyle = function (element) {
    if (element.getAttribute('data-mao-safe-area-probe') !== null ||
        element.getAttribute('data-mao-inset-probe') !== null) {
      return {
        paddingTop: computedInsets.top + 'px',
        paddingRight: computedInsets.right + 'px',
        paddingBottom: computedInsets.bottom + 'px',
        paddingLeft: computedInsets.left + 'px'
      };
    }
    return { paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px' };
  };
  const context = {
    window: windowObject,
    document: documentNode,
    visualViewport: windowObject.visualViewport,
    navigator: windowObject.navigator,
    matchMedia: windowObject.matchMedia,
    innerWidth: windowObject.innerWidth,
    innerHeight: windowObject.innerHeight,
    requestAnimationFrame: windowObject.requestAnimationFrame,
    addEventListener: windowObject.addEventListener,
    removeEventListener: windowObject.removeEventListener,
    getComputedStyle: windowObject.getComputedStyle,
    console,
    Date,
    Promise
  };
  windowObject.globalThis = context;
  context.globalThis = context;
  runInNewContext(platformSource, context, { filename: 'web.js' });
  runInNewContext(shellSource, context, { filename: 'shell.js' });
  return {
    context, window: windowObject, document: documentNode, root, body, vv,
    platform: context.MaoPlatformWeb, shell: context.MaoShell,
    setInsets(next) { Object.assign(computedInsets, next); },
    setViewport(next) { Object.assign(vv, next); },
    emitWindow(type, event) { windowObject.dispatch(type, event); },
    emitVV(type) { vv.emit(type); },
    emitDocument(type, event) { documentNode.dispatch(type, event); }
  };
}

test('platform reads visualViewport and physical safe areas without mixing keyboard into insets', () => {
  const h = makeHarness();
  assert.equal(h.platform.getCapabilities().visualViewport, true);
  assert.deepEqual({ ...h.platform.getInsets() }, { top: 47, right: 0, bottom: 34, left: 0 });
  const viewport = h.platform.getViewport();
  assert.equal(viewport.height, 700);
  assert.equal(viewport.layoutHeight, 844);
  assert.equal(viewport.kbH, 144);
  assert.equal(viewport.offsetTop, 0);

  h.setViewport({ offsetTop: 25, height: 650 });
  const panned = h.platform.getViewport();
  assert.equal(panned.kbH, 169); // 844 - 650 - 25; panning offset is not an inset.
  assert.equal(panned.offsetTop, 25);
});

test('shell init is idempotent, writes only owned metrics and never scales/pads/moves DOM', () => {
  const h = makeHarness();
  const child = makeElement('main');
  h.body.appendChild(child);
  const originalChildren = h.body.children.slice();
  assert.equal(h.shell.init(), h.shell);
  h.shell.init();
  h.shell.init({ root: h.root });

  assert.equal(h.root.style.getPropertyValue('--mao-inset-top'), '47px');
  assert.equal(h.root.style.getPropertyValue('--mao-inset-right'), '0px');
  assert.equal(h.root.style.getPropertyValue('--mao-inset-bottom'), '34px');
  assert.equal(h.root.style.getPropertyValue('--mao-inset-left'), '0px');
  assert.equal(h.root.style.getPropertyValue('--mao-viewport-h'), '700px');
  assert.equal(h.root.style.getPropertyValue('--mao-kb-h'), '144px');
  assert.equal(h.root.style.getPropertyValue('padding-top'), '');
  assert.equal(h.root.style.getPropertyValue('zoom'), '');
  assert.equal(h.root.style.getPropertyValue('transform'), '');
  assert.equal(h.body.style.getPropertyValue('padding-top'), '');
  assert.equal(h.body.children.length, originalChildren.length);
  assert.equal(h.body.children[0], originalChildren[0]);
  assert.deepEqual({ ...h.shell.getInsets() }, { top: 47, right: 0, bottom: 34, left: 0 });
  const snapshot = h.shell.getViewport();
  assert.equal(snapshot.viewportH, 700);
  assert.equal(snapshot.kbH, 144);
  assert.equal(snapshot.insetTop, 47);
});

test('viewport subscriptions coalesce no measurements incorrectly and unsubscribe idempotently', () => {
  const h = makeHarness();
  h.shell.init();
  const seen = [];
  const unsubscribe = h.shell.subscribeViewport((payload) => seen.push(payload));
  assert.equal(typeof unsubscribe, 'function');
  h.setViewport({ height: 620 });
  h.emitVV('resize');
  h.emitWindow('resize');
  assert.equal(seen.length, 2); // one per emitted event in this synchronous harness
  assert.equal(seen.at(-1).height, 620);
  assert.equal(h.root.style.getPropertyValue('--mao-viewport-h'), '620px');
  assert.equal(h.root.style.getPropertyValue('--mao-kb-h'), '224px');
  unsubscribe();
  unsubscribe();
  h.emitVV('resize');
  assert.equal(seen.length, 2);
});

test('lifecycle subscription reports visibility and refreshes on resume without auto statusbar UI', () => {
  const h = makeHarness();
  h.shell.init();
  const events = [];
  const stop = h.shell.subscribeLifecycle((event) => events.push(event));
  h.document.visibilityState = 'hidden';
  h.emitDocument('visibilitychange');
  h.document.visibilityState = 'visible';
  h.emitDocument('visibilitychange');
  h.emitWindow('pagehide', { persisted: true });
  h.emitWindow('pageshow', { persisted: true });
  assert.deepEqual(events.map((event) => event.type), ['hidden', 'visible', 'pagehide', 'pageshow']);
  assert.equal(events[2].persisted, true);
  assert.equal(h.root.getAttribute('data-mao-statusbar'), null);
  assert.equal(h.body.children.length, 0); // transient measurement probes are removed
  stop();
});

test('capabilities expose actual support and back delegation only to an active layer manager', () => {
  const h = makeHarness({ standalone: true });
  const caps = h.shell.getCapabilities();
  assert.equal(caps.platform, 'web');
  assert.equal(caps.standalone, true);
  const platformCaps = h.platform.getCapabilities();
  assert.equal(platformCaps.standalone, true);
  assert.equal(platformCaps.nativeBack, false);
  assert.equal(caps.historyBack, false);
  assert.equal(h.shell.handleBack(), false);
  let calls = 0;
  h.window.MaoLayerManager = { handleBack() { calls += 1; return true; } };
  assert.equal(h.shell.handleBack(), true);
  assert.equal(calls, 1);
});

test('missing visualViewport degrades to layout viewport with zero inferred keyboard', () => {
  const h = makeHarness({ noVisualViewport: true });
  const viewport = h.shell.init().getViewport();
  assert.equal(viewport.height, 844);
  assert.equal(viewport.kbH, 0);
  assert.equal(h.root.style.getPropertyValue('--mao-kb-h'), '0px');
  assert.equal(h.shell.getCapabilities().visualViewport, false);
});

test('shell.css has no implicit global element padding, scaling or fake statusbar selectors', () => {
  assert.match(shellCss, /--mao-inset-top/);
  assert.match(shellCss, /--mao-viewport-h/);
  assert.match(shellCss, /--mao-kb-h/);
  assert.match(shellCss, /\[data-mao-safe-top\]/);
  assert.doesNotMatch(shellCss, /^(?:html|body|\.phone-screen|\.status-bar)\s*\{/m);
  assert.doesNotMatch(shellCss, /zoom\s*:/);
  assert.doesNotMatch(shellCss, /scale\s*\(/);
  assert.doesNotMatch(shellCss, /env\(safe-area-inset-top[^)]*\)[^;]*!important/);
});
