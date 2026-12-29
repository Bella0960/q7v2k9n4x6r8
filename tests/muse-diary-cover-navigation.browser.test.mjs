import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';

// Explicitly include the source-tree entry-point checks in the mandatory Node
// regression. Diary already has its own .browser.test.mjs; do not run it twice.
for (const engine of ['chromium', 'webkit']) {
  for (const [label, file, receipt] of [
    ['cover chooser and storage isolation', 'tests/chat-home-cover-direct-pick.browser.mjs', engine + ': PASS 12 checks'],
    ['desktop return and long-list layout', 'tests/apple-perf-desktop-return.browser.mjs', engine + ' passed 6 /6']
  ]) {
    test(label + ' ' + engine, { timeout: 240000 }, () => {
      const env = { ...process.env, ENGINE: engine, MAO_COVER_ENGINES: engine };
      delete env.DIST;
      delete env.APPLE_PERF_ROOT;
      delete env.BASE_URL;
      if (process.env.GITHUB_ACTIONS === 'true') delete env.WEBKIT_EXEC;
      const result = spawnSync(process.execPath, [file], {
        env, encoding: 'utf8', timeout: 230000, maxBuffer: 4 * 1024 * 1024
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
      assert.ok(result.stdout.includes(receipt), result.stdout);
    });
  }
}
