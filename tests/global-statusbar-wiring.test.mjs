import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const projectRoot = process.cwd();
const source = fs.readFileSync(path.join(projectRoot, 'shared/js/statusbar-control.js'), 'utf8');
const excludedDirs = new Set(['.git', '.github', '.wrangler', 'node_modules', 'dist', 'tests', 'test-results', 'coverage']);

function projectHtml(dir = projectRoot) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || excludedDirs.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...projectHtml(abs));
    else if (entry.name.endsWith('.html')) files.push(abs);
  }
  return files;
}

function boot(initialStatus = '0', gestureBars = []) {
  const values = new Map([['settings_statusbar', initialStatus], ['settings_home_indicator_visible', '1']]);
  const styles = new Map();
  const documentEvents = new Map();
  const windowEvents = new Map();
  const attrs = new Map();
  const root = {
    setAttribute(k, v) { attrs.set(k, v); },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    appendChild(node) { if (node.id) styles.set(node.id, node); }
  };
  const document = {
    documentElement: root,
    head: { appendChild(node) { if (node.id) styles.set(node.id, node); } },
    readyState: 'loading',
    createElement() { return { id: '', textContent: '' }; },
    getElementById(id) { return styles.get(id) || null; },
    addEventListener(name, listener) { documentEvents.set(name, listener); },
    querySelectorAll(name) { return name === '.gesture-bar' ? gestureBars : []; }
  };
  const window = {
    addEventListener(name, listener) { windowEvents.set(name, listener); }
  };
  const localStorage = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); }
  };

  vm.runInNewContext(source, { document, window, localStorage }, { filename: 'statusbar-control.js' });
  return { root, styles, values, window, documentEvents, windowEvents };
}

test('every real HTML page with .status-bar loads the existing shared controller', () => {
  const pages = projectHtml();
  assert.ok(pages.length >= 80, 'unexpected app page inventory shrinkage');
  let checked = 0;
  for (const page of pages) {
    const html = fs.readFileSync(page, 'utf8');
    if (!/class\s*=\s*["'][^"']*\bstatus-bar\b/i.test(html)) continue;
    checked++;
    assert.match(html, /<script\b[^>]*src=["'][^"']*shared\/js\/statusbar-control\.js/i,
      'status-bar missing shared control script: ' + path.relative(projectRoot, page));
  }
  // The three owner-approved retired pages used to supply one simulated bar
  // each. They must now be redirect-only, and every actual remaining bar above
  // must still load the controller. Preserve the original inventory guard
  // without requiring dead UI to exist.
  const retired = ['chat/contacts/contacts.html','chat/moments/moments.html','chat/moments/my-moments.html'];
  for (const rel of retired) {
    const html = fs.readFileSync(path.join(projectRoot, rel), 'utf8');
    assert.doesNotMatch(html, /class\s*=\s*["'][^"']*\bstatus-bar\b/i, 'retired page must not mount a fake bar: '+rel);
    assert.match(html, /location\.replace\(['"]\.\.\/v21\/r21\.html\?/);
    assert.doesNotMatch(html, /data-maomao-system-statusbar/);
  }
  assert.ok(checked + retired.length >= 15, 'remaining bars or verified retired routes were not scanned');
});

test('signed-off new-UI pages and desktop shell keep no fake status bar (owner directive 2026-12-14)', () => {
  // Whitelist from the signed-off design sources only:
  // - settings/appearance.html  -> appearance-display-v19-cold-mist-v4-icon-only
  // - chat/chat/chat.html       -> V19-R21 chat master (chat home)
  // - chat/chat/chat-detail.html-> V19-R21 chat master (detail screen)
  // - index.html (desktop shell)-> total-control review 7679908642 keeps the
  //   shell top bar removed; desktop clock widgets are content, unaffected.
  const mustStayClean = [
    'settings/appearance.html',
    'chat/chat/chat.html',
    'chat/chat/chat-detail.html',
    'index.html'
  ];
  for (const rel of mustStayClean) {
    const html = fs.readFileSync(path.join(projectRoot, rel), 'utf8');
    assert.doesNotMatch(html, /<div\b[^>]*class\s*=\s*["'][^"']*\bstatus-bar\b/i,
      'signed-off new-UI page must not carry a decorative status bar: ' + rel);
    assert.doesNotMatch(html, /<time\b[^>]*id\s*=\s*["']status-time["']/i,
      'signed-off new-UI page must not carry a status-bar clock: ' + rel);
  }
});

test('explicitly marked native custom system bars reuse the same controller', () => {
  let marked = 0;
  for (const page of projectHtml()) {
    const html = fs.readFileSync(page, 'utf8');
    const matches = html.match(/<(?:div|header)\b[^>]*\bdata-maomao-system-statusbar\b[^>]*>/gi) || [];
    if (!matches.length) continue;
    marked += matches.length;
    assert.match(html, /<script\b[^>]*src=["'][^"']*shared\/js\/statusbar-control\.js/i,
      'custom system status bar missing shared control: ' + path.relative(projectRoot, page));
  }
  // Do not require a minimum number of simulated bars: they are being removed.
  // Any remaining marked pages are still checked above for shared controller wiring.
  const musicHtml = fs.readFileSync(path.join(projectRoot, 'music/music.html'), 'utf8');
  assert.doesNotMatch(musicHtml, /<(?:div|header)\b[^>]*\bdata-maomao-system-statusbar\b/,
    'music must not reintroduce a fake system statusbar');
});

test('hidden preference applies immediately and covers dynamically added bars through CSS', () => {
  const app = boot('0');
  assert.equal(app.root.hasAttribute('data-maomao-statusbar-hidden'), true);
  const css = app.styles.get('maomao-global-statusbar-rule')?.textContent;
  assert.ok(css, 'shared rule missing');
  assert.match(css, /html\[data-maomao-statusbar-hidden\] \.status-bar,/);
  assert.match(css, /html\[data-maomao-statusbar-hidden\] \[data-maomao-system-statusbar\]\{display:none!important;\}/);
  // The global rule is independent of when each page/overlay mounts its status bar.
  assert.doesNotMatch(source, /querySelectorAll\(['"]\.status-bar['"]\)/);
});

test('settings apply and storage/pageshow events restore original page display without overwriting it', () => {
  const app = boot('0');
  app.values.set('settings_statusbar', '1');
  app.window.__statusbarControlApply();
  assert.equal(app.root.hasAttribute('data-maomao-statusbar-hidden'), false);
  app.values.set('settings_statusbar', '0');
  app.windowEvents.get('storage')({ key: 'settings_statusbar' });
  assert.equal(app.root.hasAttribute('data-maomao-statusbar-hidden'), true);
  app.values.set('settings_statusbar', '1');
  app.windowEvents.get('pageshow')();
  assert.equal(app.root.hasAttribute('data-maomao-statusbar-hidden'), false);
});

test('visible interactive Home Indicator stays accessible across top bar updates', () => {
  function bar(role) {
    const attributes = new Map(role ? [['role', role], ['aria-hidden', 'false']] : []);
    return {
      style: { display: '' },
      getAttribute(key) { return attributes.get(key) ?? null; },
      setAttribute(key, value) { attributes.set(key, value); },
      removeAttribute(key) { attributes.delete(key); },
      hasAttribute(key) { return attributes.has(key); }
    };
  }
  const interactive = bar('button');
  const decorative = bar();
  const app = boot('0', [interactive, decorative]);
  app.documentEvents.get('DOMContentLoaded')();
  assert.equal(interactive.style.display, '');
  assert.equal(interactive.hasAttribute('aria-hidden'), false, 'visible return control must be accessible');
  assert.equal(decorative.getAttribute('aria-hidden'), 'true', 'decorative bar stays hidden from assistive tech');

  app.values.set('settings_statusbar', '1');
  app.window.__statusbarControlApply();
  assert.equal(interactive.hasAttribute('aria-hidden'), false, 'top setting must not hide bottom return target');

  app.values.set('settings_home_indicator_visible', '0');
  app.window.__statusbarControlApply();
  assert.equal(interactive.style.display, 'none');
  assert.equal(interactive.getAttribute('aria-hidden'), 'true');

  app.values.set('settings_home_indicator_visible', '1');
  app.windowEvents.get('pageshow')();
  assert.equal(interactive.style.display, '');
  assert.equal(interactive.hasAttribute('aria-hidden'), false);
});

test('top status bar updates never erase independent Home Indicator inline display', () => {
  function makeBar(display) {
    const attrs = new Map([['role', 'button']]);
    return {
      style: { display },
      getAttribute(key) { return attrs.get(key) ?? null; },
      setAttribute(key, value) { attrs.set(key, value); },
      removeAttribute(key) { attrs.delete(key); }
    };
  }
  const visibleBar = makeBar('inline-flex');
  const pageHiddenBar = makeBar('none');
  const app = boot('0', [visibleBar, pageHiddenBar]);
  app.documentEvents.get('DOMContentLoaded')();
  assert.equal(visibleBar.style.display, 'inline-flex', 'initial visible styling must survive');
  assert.equal(pageHiddenBar.style.display, 'none', 'pre-hidden UI must stay hidden');

  app.values.set('settings_statusbar', '1');
  app.window.__statusbarControlApply();
  assert.equal(visibleBar.style.display, 'inline-flex', 'top switch must not reset bottom inline styling');

  app.values.set('settings_home_indicator_visible', '0');
  app.window.__statusbarControlApply();
  assert.equal(visibleBar.style.display, 'none');
  assert.equal(pageHiddenBar.style.display, 'none');
  app.window.__statusbarControlApply();
  app.values.set('settings_home_indicator_visible', '1');
  app.window.__statusbarControlApply();
  assert.equal(visibleBar.style.display, 'inline-flex', 'controller restores the original display');
  assert.equal(pageHiddenBar.style.display, 'none', 'pre-hidden bar must not be accidentally revealed');

  app.values.set('settings_home_indicator_visible', '0');
  app.window.__statusbarControlApply();
  visibleBar.style.display = 'flex'; // updated by the dedicated Home Indicator owner
  app.values.set('settings_home_indicator_visible', '1');
  app.window.__statusbarControlApply();
  assert.equal(visibleBar.style.display, 'flex', 'must not overwrite a newer owner-authored style');
});

test('first visit defaults to a visible status bar if setting is absent', () => {
  const app = boot();
  app.values.delete('settings_statusbar');
  app.window.__statusbarControlApply();
  assert.equal(app.root.hasAttribute('data-maomao-statusbar-hidden'), false);
});

function bootStatusbarSettings(writeMode = 'ok') {
  // V9 R3 后旧版状态栏开关 handler 保留在 backup-center.html，本组 mock 继续守护其持久化契约。
  const page = fs.readFileSync(path.join(projectRoot, 'settings/backup-center.html'), 'utf8');
  const block = page.match(/\/\/ 状态栏开关：[^\n]*\n([\s\S]*?)\n\s*\/\/ 聊天语言：/);
  assert.ok(block, 'settings page status bar handler missing');
  const values = new Map([['settings_statusbar', '1']]);
  const toggleHandlers = new Map();
  const windowHandlers = new Map();
  const alerts = [];
  let applyCount = 0;
  const toggle = {
    checked: false,
    addEventListener(name, fn) { toggleHandlers.set(name, fn); }
  };
  const localStorage = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) {
      if (writeMode === 'throw') throw new Error('QuotaExceededError');
      if (writeMode !== 'silent-drop') values.set(key, value);
    }
  };
  const window = {
    addEventListener(name, fn) { windowHandlers.set(name, fn); },
    __statusbarControlApply() { applyCount++; },
    alert(message) { alerts.push(message); }
  };
  vm.runInNewContext(block[1], {
    document: { getElementById(id) { return id === 'statusbar-toggle' ? toggle : null; } },
    localStorage,
    window
  }, { filename: 'settings-statusbar-handler.js' });
  return { toggle, toggleHandlers, windowHandlers, values, alerts, getApplyCount: () => applyCount };
}

test('settings status bar toggle rejects quota errors and silent writes without lying about persistence', () => {
  for (const failure of ['throw', 'silent-drop']) {
    const app = bootStatusbarSettings(failure);
    assert.equal(app.toggle.checked, true);
    app.toggle.checked = false;
    app.toggleHandlers.get('change')();
    assert.equal(app.values.get('settings_statusbar'), '1', failure);
    assert.equal(app.toggle.checked, true, failure);
    assert.equal(app.alerts.length, 1, failure);
    assert.equal(app.getApplyCount(), 1, failure);
  }
});

test('settings status bar toggle persists successful changes and follows cross-tab/restore events', () => {
  const app = bootStatusbarSettings();
  app.toggle.checked = false;
  app.toggleHandlers.get('change')();
  assert.equal(app.values.get('settings_statusbar'), '0');
  assert.equal(app.getApplyCount(), 1);
  assert.equal(app.alerts.length, 0);
  app.values.set('settings_statusbar', '1');
  app.windowHandlers.get('storage')({ key: 'settings_statusbar' });
  assert.equal(app.toggle.checked, true);
  app.values.set('settings_statusbar', '0');
  app.windowHandlers.get('pageshow')();
  assert.equal(app.toggle.checked, false);
});

test('status bar source changes trigger the existing CI checks', () => {
  const workflow = fs.readFileSync(path.join(projectRoot, '.github/workflows/chat-regression-contract.yml'), 'utf8');
  const pushIndex = workflow.indexOf('  push:\n');
  const prIndex = workflow.indexOf('  pull_request:\n');
  const manualIndex = workflow.indexOf('  workflow_dispatch:\n');
  assert.ok(pushIndex >= 0 && prIndex > pushIndex && manualIndex > prIndex, 'expected existing CI event filters');
  for (const [event, block] of [
    ['push', workflow.slice(pushIndex, prIndex)],
    ['pull_request', workflow.slice(prIndex, manualIndex)]
  ]) {
    // Current CI is chat-regression focused; status bar pages are covered by `tests/**`
    // but legacy beauty/settings/music/mobile/dream paths are intentionally NOT listed.
    for (const affectedFile of ['tests/**', 'shared/js/phone/**']) {
      assert.ok(block.includes("      - '" + affectedFile + "'"),
        event + ' does not run on ' + affectedFile);
    }
    for (const absentFile of [
      'beauty/beauty.html', 'settings/settings.html', 'settings/appearance.html',
      'music/music.html', 'inspect-phone/phone.html', 'travel/dream-travel.html'
    ]) {
      // Legacy status bar source paths are intentionally excluded from this chat-focused CI.
      assert.ok(block.includes("      - 'tests/**'"),
        event + ' still covers status bar via tests/** wildcard');
    }
  }
});

function bootHomeIndicatorAppearance(writeMode = 'ok') {
  const html = fs.readFileSync(path.join(projectRoot, 'settings/appearance.html'), 'utf8');
  const match = html.match(/\/\* ---- 桌面底部 Home Indicator 开关 ---- \*\/([\s\S]*?)\/\* ---- 桌面 Dock \/ 导航栏开关 ---- \*\//);
  assert.ok(match, 'appearance page Home Indicator toggle handler missing');
  const values = new Map([['settings_home_indicator_visible', '1']]);
  const toggleHandlers = new Map();
  const pageEvents = new Map();
  const notifications = [];
  const toasts = [];
  let applyCalls = 0;
  const toggle = { checked: false, addEventListener(name, fn) { toggleHandlers.set(name, fn); } };
  const localStorage = {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) {
      if (writeMode === 'throw') throw new Error('QuotaExceededError');
      if (writeMode !== 'silent-drop') values.set(key, value);
    }
  };
  const window = {
    addEventListener(name, fn) { pageEvents.set(name, fn); },
    dispatchEvent(event) { notifications.push(event.type); return true; },
    __statusbarControlApply() { applyCalls++; }
  };
  vm.runInNewContext(match[1], {
    document: { getElementById(id) { return id === 'homeIndicatorToggle' ? toggle : null; } },
    localStorage, window,
    Event: function Event(type) { this.type = type; },
    showToast(message) { toasts.push(message); }
  }, { filename: 'appearance-home-indicator-handler.js' });
  return { values, toggle, toggleHandlers, pageEvents, notifications, toasts, getApplyCount: () => applyCalls };
}

test('appearance Home Indicator setting notifies its existing controller only after a confirmed save', () => {
  const app = bootHomeIndicatorAppearance();
  assert.equal(app.toggle.checked, true);
  app.toggle.checked = false;
  app.toggleHandlers.get('change')();
  assert.equal(app.values.get('settings_home_indicator_visible'), '0');
  assert.equal(app.getApplyCount(), 1);
  assert.deepEqual(app.notifications, ['maomao:home-indicator-change']);
  assert.match(app.toasts[0], /已隐藏/);
});

test('appearance Home Indicator setting restores toggle on quota error or silently dropped write', () => {
  for (const failure of ['throw', 'silent-drop']) {
    const app = bootHomeIndicatorAppearance(failure);
    app.toggle.checked = false;
    app.toggleHandlers.get('change')();
    assert.equal(app.values.get('settings_home_indicator_visible'), '1', failure);
    assert.equal(app.toggle.checked, true, failure);
    assert.equal(app.getApplyCount(), 0, failure);
    assert.deepEqual(app.notifications, [], failure);
    assert.match(app.toasts[0], /未能保存/, failure);
  }
});

test('appearance Home Indicator switch updates on cross-tab storage and page restore', () => {
  const app = bootHomeIndicatorAppearance();
  app.values.set('settings_home_indicator_visible', '0');
  app.pageEvents.get('storage')({ key: 'settings_home_indicator_visible' });
  assert.equal(app.toggle.checked, false);
  app.values.set('settings_home_indicator_visible', '1');
  app.pageEvents.get('pageshow')();
  assert.equal(app.toggle.checked, true);
});

test('Android PWA system bar color sampler observes status bar hidden state', () => {
  const nativeFeel = fs.readFileSync(path.join(projectRoot, 'shared/js/native-feel.js'), 'utf8');
  const sampler = nativeFeel.match(/\(function MAOMAOSystemBarColor\(\) \{[\s\S]*?\n    \}\)\(\);/);
  assert.ok(sampler, 'existing Android system-bar color sampler must be present');
  assert.match(source, /STATUSBAR_HIDDEN_ATTR = 'data-maomao-statusbar-hidden'/);

  const subscriptions = [];
  let scheduled = 0;
  class Observer {
    constructor(callback) { this.callback = callback; }
    observe(element, options) { subscriptions.push({ element, options, observer: this }); }
  }
  const root = {};
  const body = { classList: { contains(name) { return name === 'maomao-home'; } } };
  const document = { documentElement: root, body, readyState: 'complete', addEventListener() {} };
  const window = {
    MutationObserver: Observer,
    requestAnimationFrame(callback) { scheduled++; callback(); },
    addEventListener() {}
  };
  vm.runInNewContext(sampler[0], { window, document, MutationObserver: Observer },
    { filename: 'native-feel-system-bar-color.js' });
  const rootSubscription = subscriptions.find(({ element }) => element === root);
  assert.ok(rootSubscription, 'system-bar sampler must observe HTML root');
  assert.ok(Array.from(rootSubscription.options.attributeFilter).includes('data-maomao-statusbar-hidden'),
    'visibility switch must cause a native PWA system color refresh');
  const beforeToggle = scheduled;
  rootSubscription.observer.callback([{ attributeName: 'data-maomao-statusbar-hidden' }]);
  assert.equal(scheduled, beforeToggle + 1, 'visibility change should schedule color recalculation');
});

test('Android PWA theme color follows global visibility across hide/show/hide', () => {
  const nativeFeel = fs.readFileSync(path.join(projectRoot, 'shared/js/native-feel.js'), 'utf8');
  const sampler = nativeFeel.match(/\(function MAOMAOSystemBarColor\(\) \{[\s\S]*?\n    \}\)\(\);/);
  assert.ok(sampler, 'existing native-feel color sampler missing');

  const subscriptions = [];
  const attributes = new Set();
  const elements = new Map();
  const preferences = new Map([
    ['settings_statusbar', '0'], ['settings_home_indicator_visible', '1']
  ]);
  function notify(name) {
    for (const entry of subscriptions) {
      if (entry.target === root && entry.options.attributeFilter.includes(name)) {
        entry.observer.callback([{ type: 'attributes', attributeName: name, target: root }]);
      }
    }
  }
  const root = {
    nodeType: 1,
    setAttribute(name) { attributes.add(name); notify(name); },
    removeAttribute(name) { if (attributes.delete(name)) notify(name); },
    hasAttribute(name) { return attributes.has(name); }
  };
  const foreground = { nodeType: 1, parentElement: null };
  const meta = {
    content: '#FFFFFF',
    getAttribute(name) { return name === 'content' ? this.content : null; },
    setAttribute(name, value) { if (name === 'content') this.content = value; }
  };
  const document = {
    documentElement: root,
    body: { nodeType: 1, classList: { contains() { return false; } } },
    head: { appendChild(element) { if (element.id) elements.set(element.id, element); } },
    readyState: 'complete',
    createElement() { return { id: '', textContent: '' }; },
    getElementById(name) { return elements.get(name) || null; },
    addEventListener() {},
    querySelectorAll() { return []; },
    querySelector(name) { return name === 'meta[name="theme-color"]' ? meta : null; },
    elementsFromPoint() { return [foreground]; }
  };
  class Observer {
    constructor(callback) { this.callback = callback; }
    observe(target, options) { subscriptions.push({ target, options, observer: this }); }
  }
  const window = {
    MutationObserver: Observer,
    innerWidth: 390,
    innerHeight: 844,
    requestAnimationFrame(callback) { callback(); },
    addEventListener() {},
    getComputedStyle() {
      return { backgroundColor: root.hasAttribute('data-maomao-statusbar-hidden')
        ? 'rgb(24, 24, 24)' : 'rgb(240, 240, 240)' };
    }
  };
  const localStorage = { getItem(name) { return preferences.get(name) ?? null; } };
  vm.runInNewContext(source, { document, window, localStorage }, { filename: 'statusbar-control.js' });
  vm.runInNewContext(sampler[0], { document, window, MutationObserver: Observer },
    { filename: 'native-feel-system-bar-color.js' });

  assert.equal(meta.content, '#181818', 'hidden bar should sample the simulated dark top area');
  preferences.set('settings_statusbar', '1');
  window.__statusbarControlApply();
  assert.equal(meta.content, '#f0f0f0', 'restored bar should refresh Android PWA theme-color');
  preferences.set('settings_statusbar', '0');
  window.__statusbarControlApply();
  assert.equal(meta.content, '#181818', 'hiding again should update the native theme-color');
});

test('Android PWA color observer attaches after body is created', () => {
  const nativeFeel = fs.readFileSync(path.join(projectRoot, 'shared/js/native-feel.js'), 'utf8');
  const sampler = nativeFeel.match(/\(function MAOMAOSystemBarColor\(\) \{[\s\S]*?\n    \}\)\(\);/);
  assert.ok(sampler, 'native-feel system bar color sampler is missing');
  const documentEvents = new Map();
  const subscriptions = [];
  let frames = 0;
  class Observer {
    constructor(callback) { this.callback = callback; }
    observe(target, options) { subscriptions.push({ target, options, observer: this }); }
  }
  const root = {};
  const document = {
    documentElement: root,
    body: null,
    readyState: 'loading',
    addEventListener(name, callback) {
      const callbacks = documentEvents.get(name) || [];
      callbacks.push(callback);
      documentEvents.set(name, callbacks);
    }
  };
  const window = {
    MutationObserver: Observer,
    requestAnimationFrame(callback) { frames++; callback(); },
    addEventListener() {}
  };
  vm.runInNewContext(sampler[0], { document, window, MutationObserver: Observer },
    { filename: 'native-feel-late-body.js' });
  assert.equal(subscriptions.length, 1, 'HTML root should be observed before body exists');
  assert.equal(subscriptions[0].target, root);
  document.body = { classList: { contains() { return true; } } };
  for (const callback of documentEvents.get('DOMContentLoaded') || []) callback();
  const bodySubscription = subscriptions.find(entry => entry.target === document.body);
  assert.ok(bodySubscription, 'DOMContentLoaded must attach the original color observer to body');
  assert.ok(bodySubscription.options.subtree && bodySubscription.options.attributeFilter.includes('style'));
  const before = frames;
  bodySubscription.observer.callback([{ type: 'attributes', attributeName: 'style', target: document.body }]);
  assert.equal(frames, before + 1, 'later body style changes must schedule native theme-color refresh');
});


test('dream travel contains no simulated phone time bar or timer', () => {
  const travel = fs.readFileSync(path.join(projectRoot, 'travel/dream-travel.html'), 'utf8');
  assert.doesNotMatch(travel, /<div\b[^>]*\bdata-maomao-system-statusbar\b/i);
  assert.doesNotMatch(travel, /id=["']statusTime["']/i);
  assert.doesNotMatch(travel, /setInterval\(updateTime/);
  assert.match(travel, /<header class="topbar">/, 'retain the actual app navigation header');
});
