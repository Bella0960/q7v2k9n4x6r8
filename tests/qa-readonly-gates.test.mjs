import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canOverlapQaReadonlyGates, qaGateElapsed, runReadonlyQaGatePair } from '../scripts/qa-readonly-gates.mjs';

const first = ['node', ['--test', 'tests/api-config-tools.test.mjs']];
const second = ['node', ['--test', 'tests/api-settings-editorial.test.mjs']];
const standard = { mode: 'standard', parallelism: 4, serial: false };

test('overlap is fail-closed for new commands, small runners and nonstandard plans', () => {
  assert.equal(canOverlapQaReadonlyGates(first, second, standard), true);
  for (const sibling of [
    undefined,
    ['npm', ['ci', '--no-audit', '--no-fund']],
    ['npm', ['run', 'build']],
    ['npx', ['playwright', 'install', '--with-deps', 'chromium']],
    ['node', ['--test', '--test-concurrency=1']],
    ['node', ['tests/admin-center-editorial.browser.mjs']],
    ['node', ['--test', 'tests/admin-center-editorial.test.mjs', 'tests/unknown.test.mjs']],
    ['npm', ['run', 'test:encounter:account']]
  ]) assert.equal(canOverlapQaReadonlyGates(first, sibling, standard), false);
  assert.equal(canOverlapQaReadonlyGates(first, second, { ...standard, parallelism: 3 }), false);
  assert.equal(canOverlapQaReadonlyGates(first, second, { ...standard, mode: 'presentation' }), false);
  assert.equal(canOverlapQaReadonlyGates(first, second, { ...standard, serial: true }), false);
  assert.throws(() => runReadonlyQaGatePair(first, ['node', ['--version']]), /allowlisted/);
});

test('two independent real subprocesses overlap, failures remain hard and credential-free', () => {
  const root = mkdtempSync(join(tmpdir(), 'qa-readonly-gates-'));
  try {
    mkdirSync(join(root, 'tests'));
    // The first child must observe the second actually starting. Fake tokens
    // in the enclosing process must never reach either actual subprocess.
    writeFileSync(join(root, first[1][1]), `
      import assert from 'node:assert/strict';
      import { existsSync } from 'node:fs';
      import { setTimeout } from 'node:timers/promises';
      assert.equal(process.env.CLOUDFLARE_API_TOKEN, undefined);
      for (let i=0;i<100 && !existsSync('second-started');i++) await setTimeout(20);
      assert.ok(existsSync('second-started'), 'second must actually start concurrently');
    `);
    writeFileSync(join(root, second[1][1]), `
      import assert from 'node:assert/strict';
      import { writeFileSync } from 'node:fs';
      import { setTimeout } from 'node:timers/promises';
      assert.equal(process.env.CLOUDFLARE_ACCOUNT_ID, undefined);
      writeFileSync('second-started','');
      await setTimeout(50);
      writeFileSync('second-ended','');
      throw new Error('intentional gate failure');
    `);
    const module = new URL('../scripts/qa-readonly-gates.mjs', import.meta.url).href;
    const fixture = `
      import assert from 'node:assert/strict';
      import { existsSync } from 'node:fs';
      import { runReadonlyQaGatePair } from ${JSON.stringify(module)};
      const [a,b]=await runReadonlyQaGatePair(${JSON.stringify(first)},${JSON.stringify(second)});
      assert.equal(a.error,null);
      assert.match(b.error.message,/api-settings-editorial\\.test\\.mjs failed \\(exit 1\\)/);
      assert.ok(existsSync('second-ended'));
      assert.ok(Number.isInteger(a.durationMs)&&a.durationMs>0);
      assert.ok(Number.isInteger(b.durationMs)&&b.durationMs>0);
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', fixture], {
      cwd: root, encoding: 'utf8', timeout: 10000,
      env: { ...process.env, CLOUDFLARE_API_TOKEN: 'synthetic', CLOUDFLARE_ACCOUNT_ID: 'synthetic' }
    });
    assert.equal(result.status, 0, result.stderr);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('required gate timing is numeric and monotonic without private values', () => {
  assert.equal(qaGateElapsed(120, 122.6), 3);
  assert.equal(qaGateElapsed(120, 120), 1);
  const source = readFileSync(new URL('../scripts/qa-direct-release.mjs', import.meta.url), 'utf8');
  assert.match(source, /finally\s*\{[\s\S]*?console\.log\('QA_GATE_TIMING:' \+ gateNumber \+ ':' \+ \(durationMs \?\? qaGateElapsed\(started\)\)\);/);
  assert.match(source, /if \(failedGates\.length\)[\s\S]*?Required QA gates failed[\s\S]*?assertReadyForUpload\(\{ allowPinned: qaOnly \}\)/);
});
