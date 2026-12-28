// chat-notifier load timing (P0 perf review P1-1): chat-detail calls
// ChatNotifier.markOpen() from an inline script while parsing. If the
// notifier were async/defer there, the call could run before the notifier
// downloads/executes and be silently skipped, leaving the unread badge
// stale when the user reads and leaves without a new message. The script
// must therefore stay parser-blocking on chat-detail, ahead of the call.
// The desktop has no direct ChatNotifier reference, so async stays there.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = rel => fs.readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

function notifierTag(html) {
  const m = html.match(/<script[^>]*src="[^"]*chat-notifier\.js[^"]*"[^>]*>/);
  assert.ok(m, 'chat-notifier script tag present');
  return m;
}

test('chat-detail loads chat-notifier synchronously before markOpen', () => {
  const html = read('chat/chat/chat-detail.html');
  const tag = notifierTag(html);
  assert.doesNotMatch(tag[0], /\basync\b/, 'must not be async: markOpen would race the download');
  assert.doesNotMatch(tag[0], /\bdefer\b/, 'must not be defer: markOpen runs during parsing');
  const markOpen = html.indexOf('ChatNotifier.markOpen(aliasRoleId)');
  assert.ok(markOpen > 0, 'markOpen call present');
  assert.ok(tag.index < markOpen, 'notifier tag precedes the markOpen call');
});

test('desktop keeps async chat-notifier and has no direct reference to race', () => {
  const html = read('index.html');
  const tag = notifierTag(html);
  assert.match(tag[0], /\basync\b/);
  assert.doesNotMatch(html, /ChatNotifier\.(markOpen|markSeen)/);
});
