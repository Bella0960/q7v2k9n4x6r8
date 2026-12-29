import test from 'node:test';
import assert from 'node:assert/strict';
import { capacity, runChatMatrix } from './helpers/chat-light-matrix.mjs';

const GiB = 1024 ** 3;
test('QA chat matrix falls back to serial scheduling when resources are scarce', () => {
  assert.equal(capacity(2, 8*GiB, 4*GiB), 2);
  assert.equal(capacity(1, 8*GiB, 4*GiB), 1);
  assert.equal(capacity(4, 4*GiB, 4*GiB), 1);
  assert.equal(capacity(4, 8*GiB, 2*GiB), 1);
  assert.equal(capacity(4, 8*GiB, NaN), 1);
});

test('QA chat matrix preserves 24 unique cases, viewport flags and context ownership', async () => {
  const expected = [];
  for (const width of [375, 390, 430, 1280]) {
    for (const theme of ['default','imessage','wechat','qq','silver-butterfly','atmosphere']) {
      expected.push([width, theme]);
    }
  }
  for (const limit of [1, 2]) {
    let peak = 0, open = 0;
    const seen = new Map();
    const browser = { async newContext(options) {
      peak = Math.max(peak, ++open);
      return { options, async close() { open--; } };
    }};
    await runChatMatrix(browser, async (context, width, theme) => {
      assert.deepEqual(context.options, {
        viewport: { width, height: 844 }, isMobile: width <= 430, hasTouch: width <= 430,
        serviceWorkers: 'block'
      });
      seen.set(context, [width, theme]);
    }, limit);
    assert.deepEqual([...seen.values()], expected);
    assert.equal(peak, limit);
    assert.equal(open, 0);
  }
});

test('QA chat matrix drains both contexts on failure without starting another case or retrying', async () => {
  let started = 0, closed = 0;
  const browser = { async newContext() {
    started++;
    return { async close() { await new Promise(resolve => setImmediate(resolve)); closed++; } };
  }};
  const failure = new Error('injected timeout');
  await assert.rejects(runChatMatrix(browser, async (_, width, theme) => {
    if (theme === 'default') throw failure;
    await new Promise(resolve => setImmediate(resolve));
  }, 2), error => error === failure);
  assert.equal(started, 2);
  assert.equal(closed, 2);
  await assert.rejects(runChatMatrix({newContext(){throw failure;}}, async () => {}, 1), error => error === failure);
  await assert.rejects(runChatMatrix({newContext(){return {close(){throw failure;}};}}, async () => {}, 1),
    error => error === failure);
});
