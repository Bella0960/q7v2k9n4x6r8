import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../chat/' + path + '.html', import.meta.url), 'utf8');
for (const route of ['call/call-settings', 'call/call-ui', 'contacts/scan-friend', 'date/journey']) {
  test(route + ' returns directly to V19 without a legacy redirect', () => {
    const html = read(route);
    assert.ok(html.includes('../v21/home.html'));
    assert.doesNotMatch(html, /\.\.\/chat\/chat(?:-detail)?\.html/);
    if (route.startsWith('call/')) assert.ok(html.includes('window.history.back()'));
    if (route === 'contacts/scan-friend') assert.ok(html.includes("stopCamera(); location.assign('../v21/home.html')"));
    if (route === 'date/journey') assert.ok(html.includes("backChat.href = '../v21/r21.html?id=' + encodeURIComponent(roleId)"));
  });
}
test('date desktop fallback matches its initialized destination', () => {
  const html = read('date/date');
  assert.match(html, /id="backLink" href="\.\.\/\.\.\/index\.html"/);
  assert.ok(html.includes("backLink.href = '../../index.html'"));
});

test('retired Moments returns directly to the approved R21 Moments route without mounting legacy UI', () => {
  const html = read('moments/moments');
  assert.doesNotMatch(html, /\.\.\/chat\/chat(?:-detail)?\.html/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link\b|<style\b|localStorage|sessionStorage|indexedDB|fetch\(/);
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  let target;
  runInNewContext(scripts[0][1], { URLSearchParams, location: {
    search: '?publishedPostId=post%3D123&page=bad&next=https%3A%2F%2Fevil.invalid',
    replace(value) { assert.equal(target, undefined); target = value; }
  } });
  assert.ok(target);
  const url = new URL(target, 'https://example.test/chat/moments/moments.html');
  assert.equal(url.origin, 'https://example.test');
  assert.equal(url.pathname, '/chat/v21/r21.html');
  assert.deepEqual([...url.searchParams], [['page', 'moments'], ['publishedPostId', 'post=123']]);
  assert.match(read('v21/r21'), /create\('moments',rootnav\('moments'/);
});
