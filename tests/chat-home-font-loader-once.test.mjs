import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const home = fs.readFileSync('chat/v21/home.html', 'utf8');
const bridge = fs.readFileSync('shared/js/chat-v21-bridge.js', 'utf8');

test('chat home loads the full font loader exactly once, statically in head', () => {
  const tags = home.match(/<script\b[^>]*\bsrc="[^"]*shared\/js\/font-loader\.js[^"]*"[^>]*>/g) || [];
  assert.equal(tags.length, 1, 'exactly one static font-loader script');
  assert.doesNotMatch(tags[0], /data-mao-font-only/, 'full loader keeps size/color semantics');
  assert.ok(home.indexOf(tags[0]) < home.indexOf('chat-v21-bridge.js'),
    'font restore starts before the bridge, not after it');
});

test('bridge does not re-inject font-loader on chat home', () => {
  const clients = bridge.match(/isR21 \? \[([^\]]*)\] :\s*\[([^\]]*)\]/);
  assert.ok(clients, 'bridge client lists present');
  assert.doesNotMatch(clients[2], /'font-loader'/,
    'second execution re-applied the font and flashed text');
  assert.match(clients[2], /'wallpaper-store'/);
  assert.match(clients[2], /'appearance-runtime'/);
  assert.match(clients[2], /'beauty-css-live'/);
});
