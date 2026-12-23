import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('./cloud-message-workerd.runtime.mjs', import.meta.url));
function run(engine, delegated) {
  const env = { ...process.env, ENGINE: engine };
  // The normal QA-installed pinned devDependency and browsers only.
  delete env.MAO_SOCIAL_MINIFLARE;
  delete env.MAO_SOCIAL_CHROMIUM;
  delete env.CLOUDFLARE_API_TOKEN;
  delete env.CLOUDFLARE_ACCOUNT_ID;
  const child = spawnSync(process.execPath, [script, ...(delegated ? ['--delegated'] : [])], {
    env, encoding: 'utf8', timeout: 240000, maxBuffer: 2 * 1024 * 1024
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr || child.stdout);
  const expected = (engine === 'webkit' ? 'WebKit ' : 'Chromium ') + (delegated ? 'Delegated two-Worker ' : 'Local ') + 'Workerd one-shot';
  assert.ok(child.stdout.includes(expected), 'actual fixture completion marker required');
}
test('Chromium local Workerd', () => run('chromium', false));
test('Chromium delegated Workerd', () => run('chromium', true));
test('WebKit local Workerd', () => run('webkit', false));
test('WebKit delegated Workerd', () => run('webkit', true));
