import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import test from 'node:test';

const dist = process.env.DIST || 'dist';
const release = JSON.parse(readFileSync(join(dist, 'pwa-release.json'), 'utf8')).release;
const skip = /^(?:(?:admin|design|shared)\/|account\/(?:index|bootstrap)\.html$)/;
const retiredRedirects = new Set(['chat/contacts/contacts.html','chat/moments/moments.html','chat/moments/my-moments.html','chat/chat/chat.html','chat/chat/chat-detail.html']);
const extract = html => (html.match(/<script\b[^>]*\bsrc\s*=\s*["'][^"']*font-loader(?:\.mao-[a-f0-9]+)?\.js(?:[?#][^"']*)?["'][^>]*>/gi) || []);
function walk(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const name = join(folder, entry.name);
    return entry.isDirectory() ? walk(name) : name.endsWith('.html') ? [name] : [];
  });
}

test('each formal built app has a single head font runtime pinned to the active release', () => {
  const all = walk(dist);
  assert.ok(all.length > 80);
  for (const file of all) {
    const name = relative(dist, file).split(sep).join('/');
    const html = readFileSync(file, 'utf8');
    const tags = extract(html);
    if (retiredRedirects.has(name)) {
      assert.deepEqual(tags, [], name+' redirects before any font work');
      assert.doesNotMatch(html, /<script\b[^>]*src=|phone-api-monitor|data-mao-touch-defaults|<link\b[^>]*rel=["']stylesheet/);
      assert.match(html, /location\.replace\(/);
      assert.match(html, /mao-build-release/,'release stamping is retained');
      continue;
    }
    if (skip.test(name)) {
      assert.ok(tags.every(tag => !tag.includes('data-mao-font-only')), name);
      continue;
    }
    assert.equal(tags.length, 1, name);
    assert.ok(html.indexOf(tags[0]) < html.indexOf('</head>'), name);
    assert.ok(tags[0].includes(`font-loader.mao-${release}.js`), name);
    assert.ok(tags[0].includes(`mao_rev=${release}`), name);
    const src = tags[0].match(/\bsrc="([^"]+)"/i)[1];
    const url = new URL(src, 'https://example.test/' + name);
    assert.equal(url.pathname, `/shared/js/font-loader.mao-${release}.js`, name);
  }
});

test('formal chat, Settings and wallet use font-only adaptation; existing loaders preserve full appearance behavior', () => {
  for (const name of ['chat/v21/r21.html', 'settings/settings.html', 'wallet/finance.html']) {
    assert.match(extract(readFileSync(join(dist, name), 'utf8'))[0], /data-mao-font-only/);
  }
  for (const name of ['index.html', 'settings/font-settings.html']) {
    assert.doesNotMatch(extract(readFileSync(join(dist, name), 'utf8'))[0], /data-mao-font-only/);
  }
  for (const name of ['account/index.html', 'account/bootstrap.html', 'design/note-ribbon-gallery.html']) {
    assert.deepEqual(extract(readFileSync(join(dist, name), 'utf8')), []);
  }
});
