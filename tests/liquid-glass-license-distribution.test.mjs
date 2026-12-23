import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const vendor = 'shared/vendor/liquid-glass/';
const license = vendor + 'LICENSE';
const read = name => readFileSync(resolve(root, name));

// Run against a fresh standard npm run build (not a stale dist).
test('the published liquid-glass assets retain the complete upstream MIT notice', () => {
  const source = read(license);
  const distributed = read('dist/' + license);
  assert.deepEqual(distributed, source, 'copy the original license bytes without truncation or rewriting');
  assert.match(source.toString('utf8'), /Copyright \(c\) 2026 Liquid Glass for the Web contributors/);
  assert.match(source.toString('utf8'), /The above copyright notice and this permission notice shall be included in all/);
  assert.match(source.toString('utf8'), /THE SOFTWARE IS PROVIDED "AS IS"/);
  for (const filename of ['liquid-glass.js', 'liquid-glass.css']) {
    assert.ok(existsSync(resolve(root, 'dist', vendor, filename)), 'license accompanies actual shipped asset ' + filename);
  }
  assert.doesNotMatch(read('dist/sw.js').toString('utf8'), /shared\/vendor\/liquid-glass\/LICENSE/, 'license is not an additional runtime precache request');
});
