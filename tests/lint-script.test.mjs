import test from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import {
  checkInlineSource,
  extractInlineScripts,
  isIgnoredDirectory,
  runLint
} from '../scripts/lint.mjs';

test('inline script extraction checks classic and module JavaScript only', () => {
  const html = [
    '<script src="/external.js"></script>',
    '<script type="application/ld+json">{"ok":true}</script>',
    '<script type="importmap">{"imports":{}}</script>',
    '<!-- <script>invalid syntax!</script> -->',
    '<div title="<script>invalid syntax!</script>"></div>',
    '<script data-src="/example.js" title="a > b">window.ready = true;</script>',
    '<script type="module">export const ready = true;</script>',
    '<script type="text/babel">const view = <div />;</script>'
  ].join('');
  const scripts = extractInlineScripts(html);
  assert.equal(scripts.length, 2);
  assert.deepEqual(scripts.map(item => item.mode), ['commonjs', 'module']);
  assert.deepEqual(scripts.map(item => item.scriptIndex), [4, 5]);
});

test('inline syntax check accepts valid code and rejects invalid code', () => {
  assert.equal(checkInlineSource('const value = 1;', 'valid.html#script-1').ok, true);
  const invalid = checkInlineSource('const = ;', 'invalid.html#script-1');
  assert.equal(invalid.ok, false);
  assert.match(invalid.output, /SyntaxError/);
});

test('generated and vendor directories are excluded deliberately', () => {
  for (const name of ['node_modules', 'dist', '.git', '.wrangler', 'coverage', 'test-results', 'vendor']) {
    assert.equal(isIgnoredDirectory(name), true, name);
  }
  assert.equal(isIgnoredDirectory('chat'), false);
  assert.equal(isIgnoredDirectory('tests'), false);
  assert.equal(isIgnoredDirectory('.first-party'), false);
});

test('classic and module scripts enforce their respective syntax', () => {
  assert.equal(checkInlineSource('return 1;', 'classic.html#script-1').ok, false);
  assert.equal(checkInlineSource('export const value = 1;', 'module.html#script-2', 'module').ok, true);
  const invalid = checkInlineSource('export const = 1;', 'broken.html#script-3', 'module');
  assert.equal(invalid.ok, false);
  assert.equal(invalid.label, 'broken.html#script-3');
});

test('raw text never creates phantom scripts and script attributes use HTML spacing', () => {
  const html = '<style><script>bad</script></style><textarea><script>bad</script></textarea>' +
    '<title><script>bad</script></title><!-- <script>bad</script> -->' +
    '<SCRIPT title = "a > b" TYPE\t=\nMoDuLe>export const ok = true;</SCRIPT >';
  assert.deepEqual(extractInlineScripts(html), [
    { source: 'export const ok = true;', mode: 'module', scriptIndex: 1 }
  ]);
});

test('project lint finds broken file, inline, JSON and local reference while auditing skips', t => {
  const root = mkdtempSync(join(tmpdir(), 'source-lint-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['pages', '.first-party', 'vendor', 'history']) mkdirSync(join(root, dir));
  const write = (name, contents) => writeFileSync(join(root, name), contents);
  write('.first-party/real.mjs', 'const = ;');
  write('vendor/ignored.js', 'const = ;');
  write('history/ignored.js', 'const = ;');
  write('valid.js', 'const ok = true;');
  write('pages/test.html', [
    '<script src="../valid.js?syntax=1"></script>',
    '<script src="https://example.invalid/no-download.js"></script>',
    '<script type="application/ld+json">{"valid":true}</script>',
    '<script type="importmap">{"imports":{}}</script>',
    '<script type="text/template">deliberately invalid JS</script>',
    '<script>const = ;</script>',
    '<script type="importmap">{</script>',
    '<script src="missing.js"></script>'
  ].join(''));
  const output = [];
  t.mock.method(console, 'log', message => output.push(message));
  t.mock.method(console, 'error', () => {});
  const lint = runLint(root);
  assert.equal(lint.ok, false);
  assert.deepEqual(lint.errors.map(({ label }) => label.replaceAll('\\', '/')).sort(),
    ['.first-party/real.mjs', 'pages/test.html#script-6', 'pages/test.html#script-7', 'pages/test.html#script-8']);
  assert.match(output.join('\n'), /Excluded path: history/);
  assert.match(output.join('\n'), /Excluded path: vendor/);
  assert.match(output.join('\n'), /Third-party script: .*#script-2/);
  assert.match(output.join('\n'), /Skipped non-executable script: .*#script-5/);
});

test('scripting-enabled noscript is raw text and the following script is checked', t => {
  const root = mkdtempSync(join(tmpdir(), 'source-lint-noscript-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'index.html'),
    '<body><noscript><script>const = ;</script></noscript><script>const ok = true;</script></body>');
  const lint = runLint(root);
  assert.equal(lint.ok, true);
  assert.equal(lint.inlineScripts, 1);
});

test('parameterized JSON-LD is parsed without widening the importmap contract', t => {
  const root = mkdtempSync(join(tmpdir(), 'source-lint-jsonld-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'index.html'), [
    '<script type=" APPLICATION/LD+JSON ; charset=utf-8 ">{"valid":true}</script>',
    '<script type="application/ld+json; charset=utf-8">{</script>',
    '<script type="importmap; charset=utf-8">{</script>'
  ].join(''));
  const output = [];
  t.mock.method(console, 'log', message => output.push(message));
  t.mock.method(console, 'error', () => {});
  const lint = runLint(root);
  assert.equal(lint.ok, false);
  assert.deepEqual(lint.errors.map(({ label }) => label), ['index.html#script-2']);
  assert.doesNotMatch(output.join('\n'), /Skipped non-executable script: index\.html#script-1/);
  assert.match(output.join('\n'), /Skipped non-executable script: index\.html#script-3/);
});
