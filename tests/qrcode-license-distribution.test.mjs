import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const license = 'shared/vendor/qrcode-generator/LICENSE';
const read = name => readFileSync(resolve(root, name));

// Run against a fresh standard npm run build (not a stale dist).
test('both QR generators ship with the complete upstream MIT license', () => {
  const source = read(license);
  const distributed = read('dist/' + license);
  assert.deepEqual(distributed, source, 'preserve the official document without rewriting');
  const blobSha = createHash('sha1').update('blob ' + source.length + '\0').update(source).digest('hex');
  // Verified official kazuhikoarase/qrcode-generator master LICENSE blob.
  assert.equal(blobSha, '150770c0fc2994865ccdbef6662735cc083e780d');
  assert.match(source.toString('utf8'), /Copyright \(c\) 2009 Kazuhiko Arase/);

  for (const path of ['shared/js/phone/qrcode-generator.js', 'chat/contacts/friend-qr-scan.mjs']) {
    assert.match(read(path).toString('utf8'), /Copyright \(c\) 2009 Kazuhiko Arase/);
  }
  assert.ok(existsSync(resolve(root, 'dist/shared/js/phone/qrcode-generator.js')));
  assert.ok(readdirSync(resolve(root, 'dist/assets')).some(name => /^friend-qr-scan-.+\.js$/.test(name)),
    'the second QR generator is bundled into a shared Vite chunk');
  assert.doesNotMatch(read('dist/sw.js').toString('utf8'), /shared\/vendor\/qrcode-generator\/LICENSE/,
    'the legal notice adds no runtime precache request');
});
