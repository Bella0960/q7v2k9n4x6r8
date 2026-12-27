import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync('shared/js/compat/chrome61-compat.js', 'utf8');
const viewport = source.slice(
  source.indexOf('  var scheduled = false;'),
  source.lastIndexOf('})(window)'),
);
for (const path of [
  'chat/v21/home.html',
  'chat/v21/r21.html',
  'settings/settings.html',
  'chat/chat/chat-detail.html',
]) {
  test(path + ' retains its viewport contract on load and keyboard resize', () => {
    const legacy = path === 'chat/chat/chat-detail.html';
    const html = readFileSync(path, 'utf8');
    const tag = html.match(/<html[^>]*>/i)[0];
    if (!legacy) {
      assert.match(html, /shared\/js\/safe-area\.js/);
      assert.doesNotMatch(html, /mao:viewportchange|--mao-(kb-inset|vv-height)/);
    }
    const listeners = {},
      events = [],
      properties = {};
    let reads = 0,
      frames = 0;
    const addEventListener = (key, fn) => {
      listeners[key] = fn;
    };
    const root = {
      addEventListener,
      requestAnimationFrame(fn) {
        frames++;
        fn();
      },
      get innerHeight() {
        reads++;
        return 844;
      },
      visualViewport: { height: 844, addEventListener },
      document: {
        readyState: 'loading',
        addEventListener,
        documentElement: {
          hasAttribute: (key) => tag.includes(key),
          style: {
            setProperty(k, v) {
              properties[k] = v;
            },
          },
        },
      },
      dispatchEvent(e) {
        events.push(e);
      },
    };
    vm.runInNewContext(viewport, { root, CustomEvent });
    listeners.DOMContentLoaded();
    root.visualViewport.height = 504;
    listeners.resize();
    listeners.scroll();
    if (legacy) {
      assert.equal(events.at(-1).type, 'mao:viewportchange');
      assert.equal(events.at(-1).detail.keyboardInset, 340);
      assert.equal(properties['--mao-kb-inset'], '340px');
      assert.equal(properties['--mao-vv-height'], '504px');
    } else {
      assert.deepEqual(
        [reads, frames, events.length, Object.keys(properties).length],
        [0, 0, 0, 0],
      );
    }
  });
}
