import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const html = readFileSync(new URL('../chat/chat/chat-detail.html', import.meta.url), 'utf8');
const expression = html.match(/const maxAutoRounds = ([^;]+);/);
assert.ok(expression, 'actual follow-up expression exists');
test('initial plus follow-ups never exceed three even with an arbitrarily long mention queue', () => {
  for (const configuredAutoRounds of [0, 1, 2]) {
    for (const mentions of [0, 1, 3, 100]) {
      let groupAutoDepth = 0;
      while (groupAutoDepth < 10) {
        const max = runInNewContext(expression[1], { configuredAutoRounds, groupAutoDepth, pendingMentionIds: Array(mentions) });
        if (max <= groupAutoDepth) break;
        groupAutoDepth++;
      }
      assert.ok(groupAutoDepth <= 2);
    }
  }
});
test('the real dispatch and queued callbacks guard excessive depth and hidden pages', () => {
  assert.match(html, /isGroupChat && isGroupFollowup && \(groupAutoDepth > 2/);
  assert.match(html, /token !== groupAutoFollowupToken \|\| document\.hidden/);
  assert.match(html, /queueGroupTurn\(groupAutoDepth \+ 1,/);
  assert.match(html, /queueGroupTurn\(0, false,/);
  assert.match(html, /groupDispatchEpoch === groupAutoFollowupToken/);
  assert.match(html, /disableFallback: isGroupChat/);
});
