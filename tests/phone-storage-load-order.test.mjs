import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url);
const origin = 'http://phone-storage.test';
const scriptRoot = '/shared/js/phone/';
const core = scriptRoot + 'phone_storage.js';
const repository = scriptRoot + 'storage/repository.js';
const media = scriptRoot + 'storage/media-repository.js';
const scripts = [core, repository, media];

test('storage scripts diagnose missing dependencies and recover from late or duplicate loads in isolated pages', async () => {
  const browser = await chromium.launch({
    ...(process.env.MAOMAO_CHROMIUM_PATH ? { executablePath: process.env.MAOMAO_CHROMIUM_PATH } : {})
  });
  try {
    const context = await browser.newContext();
    const entry = readFileSync(new URL('chat/chat/chat-detail.html', root), 'utf8');
    assert.deepEqual(
      [...entry.matchAll(/<script\s+src="\.\.\/\.\.(\/shared\/js\/phone\/[^"?]+)[^"]*"/g)]
        .map(match => match[1]).filter(path => scripts.includes(path)),
      scripts
    );
    await context.route(origin + '/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (scripts.includes(path)) {
        await route.fulfill({ contentType: 'text/javascript', body: readFileSync(new URL('.' + path, root)) });
        return;
      }
      const orders = {
        '/normal': scripts,
        '/missing': [repository, media],
        '/late': [media, repository, core],
        '/missing-repository': [core, media],
        '/missing-media': [core, repository],
        '/repository-first': [repository, core, media],
        '/media-first': [media, core, repository],
        '/duplicate-before-core': [repository, repository, media, media, core]
      };
      const order = orders[path] ?? [];
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html>' +
        order.map(src => '<script src="' + src + '"></script>').join('') });
    });
    const open = async path => {
      const page = await context.newPage();
      const warnings = [];
      const errors = [];
      page.on('console', message => { if (message.type() === 'warning') warnings.push(message.text()); });
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + path);
      return { page, warnings, errors };
    };
    const normal = await open('/normal');
    await normal.page.evaluate(() => {
      window.before = [PhoneStorage, PhoneStorage.result, PhoneStorage.Repository, PhoneStorage.MediaRepository];
    });
    const missing = await open('/missing');
    assert.deepEqual(missing.warnings, [
      '[PhoneStorage] storage/repository.js loaded before phone_storage.js; load the core first.',
      '[PhoneStorage] storage/media-repository.js loaded before phone_storage.js; load the core first.'
    ]);
    assert.equal(await missing.page.evaluate(() => Boolean(PhoneStorage.result)), false);

    const late = await open('/late');
    assert.equal(late.warnings.length, 2);
    assert.deepEqual(await late.page.evaluate(() => ({
      storage: PhoneStorage.repository.characters()._storage === PhoneStorage.result,
      media: typeof PhoneStorage.repository.media === 'function',
      image: typeof PhoneStorage.repository.images === 'function'
    })), { storage: true, media: true, image: true });
    for (const path of scripts) await late.page.addScriptTag({ url: origin + path });
    assert.equal(late.warnings.filter(warning => warning.includes('already loaded')).length, 3);
    assert.equal(await normal.page.evaluate(() =>
      before.every((value, index) => value === [PhoneStorage, PhoneStorage.result, PhoneStorage.Repository, PhoneStorage.MediaRepository][index])), true);
    for (const path of scripts) await normal.page.addScriptTag({ url: origin + path });
    assert.equal(await normal.page.evaluate(() =>
      before.every((value, index) => value === [PhoneStorage, PhoneStorage.result, PhoneStorage.Repository, PhoneStorage.MediaRepository][index])), true);
    for (const [path, absent, present] of [
      ['/missing-repository', 'Repository', 'MediaRepository'],
      ['/missing-media', 'MediaRepository', 'Repository']
    ]) {
      const scenario = await open(path);
      assert.deepEqual(scenario.errors, [], path);
      assert.deepEqual(await scenario.page.evaluate(({ absent, present }) => ({
        core: Boolean(PhoneStorage.result),
        absent: PhoneStorage[absent] === undefined,
        present: typeof PhoneStorage[present] === 'function'
      }), { absent, present }), { core: true, absent: true, present: true }, path);
    }

    for (const [path, earlyWarnings, duplicateWarnings] of [
      ['/repository-first', 1, 0], ['/media-first', 1, 0], ['/duplicate-before-core', 2, 2]
    ]) {
      const scenario = await open(path);
      assert.deepEqual(scenario.errors, [], path);
      assert.equal(scenario.warnings.filter(warning => warning.includes('loaded before')).length, earlyWarnings, path);
      assert.equal(scenario.warnings.filter(warning => warning.includes('already loaded')).length, duplicateWarnings, path);
      assert.deepEqual(await scenario.page.evaluate(() => ({
        core: PhoneStorage.repository.characters()._storage === PhoneStorage.result,
        repository: typeof PhoneStorage.Repository === 'function',
        media: typeof PhoneStorage.MediaRepository === 'function'
      })), { core: true, repository: true, media: true }, path);
    }
    assert.deepEqual([...normal.errors, ...missing.errors, ...late.errors], []);
  } finally {
    await browser.close();
  }
});
