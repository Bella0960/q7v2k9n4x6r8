// Release verification must execute the real role-live entry in both browser engines.
// All fixtures are synthetic and each child blocks external network / real AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const suites = [
  'live-room-state.browser.mjs', 'live-background-backup.browser.mjs',
  'live-request-lifecycle.browser.mjs', 'live-hidden-lifecycle.browser.mjs',
  'live-core-mobile-fit.browser.mjs'
];
for (const engine of ['chromium', 'webkit']) {
  for (const suite of suites) {
    test(`${engine}: ${suite}`, { timeout: 180_000 }, () => {
      const env = { ...process.env, ENGINE: engine };
      // No inherited remote target or external browser overrides in release CI.
      delete env.BASE_URL;
      if (process.env.GITHUB_ACTIONS === 'true') delete env.CHROMIUM_PATH;
      const result = spawnSync(process.execPath, [fileURLToPath(new URL(suite, import.meta.url))], {
        env, encoding: 'utf8', timeout: 165_000, maxBuffer: 4 * 1024 * 1024
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, `${suite}:\n${result.stdout}\n${result.stderr}`);
    });
  }
}
