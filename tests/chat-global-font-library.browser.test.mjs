import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';

// Keep the real chat/font-library exercise in the complete serial suite.
// The underlying scenario includes actual message text at both global sizes,
// font switching, persistence, removal, failed writes and account isolation.
for (const engine of ['chromium', 'webkit']) {
  test('global font library and chat typography ' + engine, { timeout: 240000 }, () => {
    const env = { ...process.env, ENGINE: engine };
    delete env.BASE_URL;
    if (process.env.GITHUB_ACTIONS === 'true') {
      delete env.CHROMIUM_PATH;
      delete env.WEBKIT_PATH;
    }
    const result = spawnSync(process.execPath, ['tests/uploaded-font-library.browser.mjs'], {
      env, encoding: 'utf8', timeout: 230000, maxBuffer: 4 * 1024 * 1024
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    assert.ok(result.stdout.includes('PASS ' + engine + ' two independent glyph widths'));
  });
}
