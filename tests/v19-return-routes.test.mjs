import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../chat/' + path + '.html', import.meta.url), 'utf8');
for (const route of ['call/call-settings', 'call/call-ui', 'contacts/scan-friend', 'date/journey', 'moments/moments']) {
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
