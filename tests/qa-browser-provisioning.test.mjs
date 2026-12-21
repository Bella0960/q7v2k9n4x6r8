import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createQaBrowserProvisioner } from '../scripts/qa-browser-provisioning.mjs';

const originalChromium = ['playwright', 'install', '--with-deps', 'chromium'];
const originalWebkit = ['playwright', 'install', '--with-deps', 'webkit'];
const combinedSetup = ['playwright', 'install', '--with-deps', 'chromium', 'webkit'];
const webkitDepsProof = ['playwright', 'install-deps', '--dry-run', 'webkit'];
const webkitPinned = ['playwright', 'install', 'webkit'];
const fixed = {
  adaptive: true, deploy: true, qaOnly: true, mode: 'standard', platform: 'linux', arch: 'x64',
  env: { GITHUB_ACTIONS: 'true', ImageOS: 'ubuntu24' }, hasPinnedCli: () => true
};

function fixture(options, fail) {
  const provision = createQaBrowserProvisioner(options);
  const calls = [];
  function run(command, args) {
    calls.push([command, ...args]);
    if (fail && fail(command, args)) throw new Error(command + ' ' + args.join(' ') + ' failed (exit 17)');
  }
  return {
    calls,
    gate(command, args) { if (!provision(command, args, run)) run(command, args); }
  };
}
const cli = (...commands) => commands.map(args => ['npx', ...args]);

test('standard fixed QA pairs distro installation but still verifies and installs pinned WebKit before its tests', () => {
  for (const options of [fixed, { ...fixed, deploy: false, qaOnly: false }]) {
    const f = fixture(options);
    f.gate('npx', originalChromium);
    f.gate('node', ['tests/desktop-icon-geometry.browser.mjs']);
    f.gate('npx', originalWebkit);
    f.gate('node', ['tests/admin-cloud-ios-webkit.mjs']);
    assert.deepEqual(f.calls, [
      ...cli(combinedSetup),
      ['node', 'tests/desktop-icon-geometry.browser.mjs'],
      ...cli(webkitDepsProof, webkitPinned),
      ['node', 'tests/admin-cloud-ios-webkit.mjs']
    ]);
  }
});

test('other runners, presets, releases and dependency versions preserve their original commands', () => {
  for (const options of [
    { ...fixed, mode: 'presentation' }, { ...fixed, adaptive: false }, { ...fixed, qaOnly: false },
    { ...fixed, env: { GITHUB_ACTIONS: 'true', ImageOS: 'ubuntu22' } },
    { ...fixed, env: { ...fixed.env, QA_SERIAL_BROWSER_SETUP: '1' } },
    { ...fixed, platform: 'darwin' }, { ...fixed, arch: 'arm64' },
    { ...fixed, hasPinnedCli: () => false }, { ...fixed, env: {} }
  ]) {
    const f = fixture(options);
    f.gate('npx', originalChromium);
    f.gate('npx', originalWebkit);
    assert.deepEqual(f.calls, cli(originalChromium, originalWebkit));
  }
  const presentation = fixture({ ...fixed, mode: 'presentation' });
  presentation.gate('npx', originalChromium);
  assert.deepEqual(presentation.calls, cli(originalChromium));
});

test('verification failure repairs by the former WebKit gate; real install failures cannot become success', () => {
  let f = fixture(fixed, (_cmd, args) => args[1] === 'install-deps');
  f.gate('npx', originalChromium);
  f.gate('npx', originalWebkit);
  assert.deepEqual(f.calls, cli(combinedSetup, webkitDepsProof, originalWebkit));

  f = fixture(fixed, (_cmd, args) => args.length === 5);
  f.gate('npx', originalChromium);
  f.gate('node', ['tests/desktop-icon-geometry.browser.mjs']);
  f.gate('npx', originalWebkit);
  assert.deepEqual(f.calls, [
    ...cli(combinedSetup, originalChromium),
    ['node', 'tests/desktop-icon-geometry.browser.mjs'],
    ...cli(originalWebkit)
  ]);

  f = fixture(fixed, (_cmd, args) => args.includes('chromium'));
  assert.throws(() => f.gate('npx', originalChromium), /^Error: npx playwright install --with-deps chromium failed \(exit 17\)/);
  // Diagnostic verify may continue after recording gate 20; it must not
  // claim earlier dependencies were installed in that case.
  f.gate('npx', originalWebkit);
  assert.deepEqual(f.calls, cli(combinedSetup, originalChromium, originalWebkit));

  f = fixture(fixed, (_cmd, args) => args[args.length - 1] === 'webkit' && args.length !== 5 && args[1] === 'install');
  f.gate('npx', originalChromium);
  assert.throws(() => f.gate('npx', originalWebkit), /^Error: npx playwright install --with-deps webkit failed \(exit 17\)/);
  assert.deepEqual(f.calls, cli(combinedSetup, webkitDepsProof, webkitPinned));
});

test('numbered original gates and earlier/later browser dependencies stay intact', () => {
  const source = readFileSync(new URL('../scripts/qa-direct-release.mjs', import.meta.url), 'utf8');
  const body = source.match(/const TESTS\s*=\s*\[([\s\S]*?)\n\];/)?.[1];
  const gates = [...body.matchAll(/^\s*\['(npm|node|npx)',\s*\[([^\]\n]+)\]\],?\s*$/gm)]
    .map(match => [match[1], ...[...match[2].matchAll(/'([^']*)'/g)].map(x => x[1])]);
  assert.equal(gates.length, 51);
  assert.deepEqual(gates[19], ['npx', ...originalChromium]);
  assert.deepEqual(gates[37], ['npx', ...originalWebkit]);
  assert.deepEqual(gates[48], ['node', '--test', '--test-concurrency=1']);
  assert.match(source, /if \(!handledByPair && !provisionBrowser\(command, args, run\)\)\s+run\(command, args\);[\s\S]*?if \(releasePlan.mode === 'standard' && command === 'npx'[^\n]+moments-publication\.browser\.mjs/);
});
