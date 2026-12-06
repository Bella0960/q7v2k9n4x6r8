import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../shared/ui/layer-manager.js', import.meta.url), 'utf8');

class StyleMap {
  constructor() { this.values = new Map(); this.priorities = new Map(); }
  setProperty(name, value, priority = '') {
    this.values.set(name, String(value));
    this.priorities.set(name, String(priority));
  }
  getPropertyValue(name) { return this.values.get(name) || ''; }
  getPropertyPriority(name) { return this.priorities.get(name) || ''; }
  removeProperty(name) { const old = this.values.get(name) || ''; this.values.delete(name); return old; }
  get overflow() { return this.values.get('overflow') || ''; }
  set overflow(value) { this.setProperty('overflow', value); }
}

function makeElement(tag = 'div', id = '') {
  const attributes = new Map();
  const listeners = new Map();
  const element = {
    id,
    tagName: String(tag).toUpperCase(),
    nodeType: 1,
    style: new StyleMap(),
    children: [],
    parentNode: null,
    disabled: false,
    hidden: false,
    open: false,
    inert: false,
    __maoLayerRecord: null,
    setAttribute(name, value) {
      attributes.set(name, String(value));
      if (name === 'id') element.id = String(value);
      if (name === 'hidden') element.hidden = true;
      if (name === 'inert') element.inert = true;
      if (name === 'open') element.open = true;
    },
    getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
    hasAttribute(name) { return attributes.has(name); },
    removeAttribute(name) {
      attributes.delete(name);
      if (name === 'hidden') element.hidden = false;
      if (name === 'inert') element.inert = false;
      if (name === 'open') element.open = false;
    },
    appendChild(child) { child.parentNode = element; element.children.push(child); return child; },
    removeChild(child) {
      const index = element.children.indexOf(child);
      if (index >= 0) element.children.splice(index, 1);
      child.parentNode = null;
      return child;
    },
    contains(child) {
      if (child === element) return true;
      return element.children.some((node) => node === child || node.contains?.(child));
    },
    addEventListener(type, handler, options) { listeners.set(type, { handler, options }); },
    removeEventListener(type) { listeners.delete(type); },
    dispatch(type, event = {}) {
      const entry = listeners.get(type);
      if (entry) {
        entry.handler.call(element, Object.assign({
          type, target: element, currentTarget: element, defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() { this.propagationStopped = true; }
        }, event));
      }
    },
    querySelectorAll(selector) {
      // Tests only use the manager's focusable selector; return explicitly
      // registered controls in tree order.
      const results = [];
      function walk(node) {
        for (const child of node.children) {
          if (child.focusable || child.tagName === 'BUTTON' || child.tagName === 'INPUT') results.push(child);
          walk(child);
        }
      }
      walk(element);
      return results;
    },
    focus(options) {
      if (element.disabled || element.hidden || element.inert) throw new Error('cannot focus');
      const previous = element.ownerDocument?.activeElement;
      if (previous && previous !== element) previous.blur?.();
      element.ownerDocument.activeElement = element;
      element.focusOptions = options;
    },
    blur() { if (element.ownerDocument?.activeElement === element) element.ownerDocument.activeElement = null; },
    showModal() { element.open = true; element.setAttribute('open', ''); },
    close() {
      element.open = false;
      element.removeAttribute('open');
      element.dispatch('close', { type: 'close' });
    }
  };
  return element;
}

function makeHarness() {
  const root = makeElement('html');
  const body = makeElement('body');
  const app = makeElement('main', 'app');
  const backgroundButton = makeElement('button', 'background');
  const layer1 = makeElement('section', 'layer-1');
  const layer2 = makeElement('section', 'layer-2');
  const native = makeElement('dialog', 'native');
  const close1 = makeElement('button', 'close-1');
  const input1 = makeElement('input', 'input-1');
  const close2 = makeElement('button', 'close-2');
  [backgroundButton, layer1, layer2, native].forEach((node) => body.appendChild(node));
  body.appendChild(app);
  app.appendChild(backgroundButton);
  layer1.appendChild(close1);
  layer1.appendChild(input1);
  layer2.appendChild(close2);
  close1.focusable = true;
  input1.focusable = true;
  close2.focusable = true;

  const keyListeners = [];
  const doc = {
    documentElement: root,
    body,
    activeElement: backgroundButton,
    addEventListener(type, handler, capture) { keyListeners.push({ type, handler, capture }); },
    removeEventListener(type, handler) {
      const index = keyListeners.findIndex((x) => x.type === type && x.handler === handler);
      if (index >= 0) keyListeners.splice(index, 1);
    },
    dispatchKey(event) {
      const value = Object.assign({
        key: 'Escape', defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      }, event);
      // Capture listeners run first; this mock only registers document capture.
      keyListeners.slice().forEach((entry) => entry.handler(value));
      return value;
    },
    getElementById(id) {
      const ids = { 'layer-1': layer1, 'layer-2': layer2, native, app };
      return ids[id] || null;
    },
    querySelectorAll(selector) {
      if (selector === 'dialog[open], [data-mao-native-dialog][open]') {
        return native.open ? [native] : [];
      }
      return [];
    }
  };
  root.appendChild(body);
  [backgroundButton, close1, input1, close2].forEach((node) => { node.ownerDocument = doc; });
  backgroundButton.ownerDocument = doc;

  const windowListeners = [];
  const windowObject = {
    document: doc,
    scrollY: 320,
    scrollX: 0,
    scrollTo(x, y) { this.restoredScroll = [x, y]; },
    addEventListener(type, handler, capture) { windowListeners.push({ type, handler, capture }); },
    removeEventListener(type, handler) {
      const index = windowListeners.findIndex((x) => x.type === type && x.handler === handler);
      if (index >= 0) windowListeners.splice(index, 1);
    },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }
  };
  const context = {
    window: windowObject,
    document: doc,
    CustomEvent: windowObject.CustomEvent,
    console,
    Date,
    Promise
  };
  windowObject.globalThis = context;
  context.globalThis = context;
  runInNewContext(source, context, { filename: 'layer-manager.js' });
  return {
    context, window: windowObject, doc, root, body, app, backgroundButton, layer1, layer2, native, close1, input1, close2,
    manager: context.MaoLayerManager,
    keydown(event) { return doc.dispatchKey(event); }
  };
}

test('dormant until explicit open: no scanning, no inert, no global key handling or scroll lock', () => {
  const h = makeHarness();
  assert.equal(h.manager.top(), null);
  assert.equal(h.manager.handleBack(), false);
  assert.equal(h.body.style.getPropertyValue('overflow'), '');
  assert.equal(h.app.inert, false);
  assert.equal(h.layer1.getAttribute('data-mao-layer-state'), null);
  h.manager.init();
  assert.equal(h.body.getAttribute('inert'), null);
});

test('open/close saves focus and attributes, makes only top interactive and restores scroll exactly', () => {
  const h = makeHarness();
  h.backgroundButton.focus();
  h.root.style.setProperty('overflow', 'auto');
  h.body.style.setProperty('overflow', 'scroll');
  h.layer1.setAttribute('aria-hidden', 'false');
  h.layer1.setAttribute('tabindex', '7');

  assert.equal(h.manager.open(h.layer1), h.layer1);
  assert.equal(h.manager.top(), h.layer1);
  assert.equal(h.manager.isOpen('layer-1'), true);
  assert.equal(h.layer1.getAttribute('data-mao-layer-state'), 'open');
  assert.equal(h.layer1.getAttribute('aria-modal'), 'true');
  assert.equal(h.doc.activeElement, h.close1);
  assert.equal(h.app.inert, true);
  assert.equal(h.app.getAttribute('aria-hidden'), 'true');
  assert.equal(h.layer1.inert, false);
  assert.equal(h.root.style.getPropertyValue('overflow'), 'hidden');
  assert.equal(h.root.style.getPropertyPriority('overflow'), 'important');
  assert.equal(h.body.style.getPropertyValue('overflow'), 'hidden');

  h.manager.open(h.layer2, { initialFocus: h.close2 });
  assert.equal(h.manager.topId(), 'layer-2');
  assert.equal(h.layer1.inert, true);
  assert.equal(h.layer1.getAttribute('aria-hidden'), 'true');
  assert.equal(h.layer2.inert, false);
  assert.equal(h.doc.activeElement, h.close2);

  assert.equal(h.manager.close(h.layer2), true);
  assert.equal(h.manager.top(), h.layer1);
  assert.equal(h.layer1.inert, false);
  assert.equal(h.layer1.getAttribute('aria-hidden'), 'false');
  assert.equal(h.doc.activeElement, h.close1);

  assert.equal(h.manager.close('layer-1'), true);
  assert.equal(h.manager.top(), null);
  assert.equal(h.app.inert, false);
  assert.equal(h.app.getAttribute('aria-hidden'), null);
  assert.equal(h.layer1.getAttribute('aria-hidden'), 'false');
  assert.equal(h.layer1.getAttribute('tabindex'), '7');
  assert.equal(h.layer1.getAttribute('data-mao-layer-state'), null);
  assert.equal(h.doc.activeElement, h.backgroundButton);
  assert.equal(h.root.style.getPropertyValue('overflow'), 'auto');
  assert.equal(h.body.style.getPropertyValue('overflow'), 'scroll');
  assert.deepEqual(h.window.restoredScroll, [0, 320]);
});

test('Esc, backdrop and handleBack follow stack order; beforeClose and onBack can veto', () => {
  const h = makeHarness();
  const back = [];
  h.manager.open(h.layer1, { onBack() { back.push('one'); return true; } });
  h.manager.open(h.layer2, { closeOnBackdrop: true });
  h.keydown({ key: 'Escape' });
  assert.equal(h.manager.top(), h.layer1);
  assert.equal(h.layer2.getAttribute('data-mao-layer-state'), null);

  h.manager.handleBack();
  assert.equal(h.manager.top(), h.layer1);
  assert.deepEqual(back, ['one']);
  assert.equal(h.layer1.getAttribute('data-mao-layer-state'), 'open'); // app handled back

  h.manager.closeAll();
  let allowClose = false;
  h.manager.open(h.layer1, { beforeClose() { return allowClose; } });
  assert.equal(h.manager.handleBack(), false);
  assert.equal(h.manager.isOpen(h.layer1), true);
  allowClose = true;
  assert.equal(h.manager.handleBack(), true);
  assert.equal(h.manager.top(), null);

  h.manager.open(h.layer2);
  h.layer2.dispatch('click', { target: h.layer2 });
  assert.equal(h.manager.top(), null);
});

test('rapid repeated open/close is idempotent and never corrupts the stack or restore state', () => {
  const h = makeHarness();
  for (let i = 0; i < 20; i++) {
    assert.equal(h.manager.open(h.layer1), h.layer1);
    assert.equal(h.manager.open('layer-1'), h.layer1);
    assert.equal(h.manager.topId(), 'layer-1');
    assert.equal(h.manager.close(h.layer1), true);
    assert.equal(h.manager.close(h.layer1), false);
    assert.equal(h.manager.close('missing'), false);
    assert.equal(h.manager.top(), null);
  }
  assert.equal(h.app.inert, false);
  assert.equal(h.root.style.getPropertyValue('overflow'), '');
  assert.equal(h.body.style.getPropertyValue('overflow'), '');
});

test('non-modal and lockScroll:false do not lock background; explicit close still restores attributes', () => {
  const h = makeHarness();
  h.manager.open(h.layer1, { modal: false, lockScroll: false });
  assert.equal(h.app.inert, false);
  assert.equal(h.layer1.getAttribute('aria-modal'), null);
  assert.equal(h.root.style.getPropertyValue('overflow'), '');
  h.keydown({ key: 'Escape' });
  assert.equal(h.manager.isOpen(h.layer1), true); // non-modal Escape is opt-in
  assert.equal(h.manager.handleBack(), true);
  assert.equal(h.manager.isOpen(h.layer1), false);
  h.manager.open(h.layer1, { modal: false, lockScroll: false });
  h.manager.close(h.layer1);
  assert.equal(h.layer1.getAttribute('tabindex'), null);
});

test('native dialog is tracked but not hijacked: no inert, scroll lock, Esc interception or forced close', () => {
  const h = makeHarness();
  h.native.showModal();
  h.manager.open(h.native);
  assert.equal(h.manager.top(), h.native);
  assert.equal(h.native.getAttribute('data-mao-layer-state'), null);
  assert.equal(h.app.inert, false);
  assert.equal(h.root.style.getPropertyValue('overflow'), '');
  const event = h.keydown({ key: 'Escape' });
  assert.equal(event.defaultPrevented, false);
  assert.equal(h.manager.handleBack(event), false);
  assert.equal(h.manager.close(h.native), true);
  assert.equal(h.native.open, false); // manager delegates to native close(), no extra state attributes
  assert.equal(h.manager.top(), null);
});

test('back guard extension can handle a gesture without closing; invalid guards are rejected', () => {
  const h = makeHarness();
  assert.equal(h.manager.registerBackGuard('nope'), false);
  let guardCalls = 0;
  assert.equal(h.manager.registerBackGuard((record) => {
    guardCalls += 1;
    return record.id === 'layer-1';
  }), true);
  h.manager.open(h.layer1);
  assert.equal(h.manager.handleBack(), true);
  assert.equal(guardCalls, 1);
  assert.equal(h.manager.isOpen(h.layer1), true);
});
