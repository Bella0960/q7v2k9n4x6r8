import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Exercise the exact origin guard used by the QA release preflight, not a
// separately maintained regex that could drift away from the release script.
const source = readFileSync(new URL('../scripts/qa-direct-release.mjs', import.meta.url), 'utf8');
const guardLine = source.split('\n').find(line =>
  line.includes('assert.match(origin, ') &&
  line.includes("'Unexpected repository origin'")
);
assert.ok(guardLine, 'QA release must check the origin repository');
const match = guardLine.match(/assert\.match\(origin,\s*(\/.*\/),\s*'Unexpected repository origin'\);/);
assert.ok(match, 'QA origin check must keep an explicit regex');
const originPattern = new RegExp(match[1].slice(1, -1));

test('QA release accepts only the original and renamed repository URLs', () => {
  for (const origin of [
    'https://github.com/Bella0960/MAOMAO',
    'https://github.com/Bella0960/MAOMAO.git',
    'https://github.com/Bella0960/q7v2k9n4x6r8',
    'https://github.com/Bella0960/q7v2k9n4x6r8.git',
    'git@github.com:Bella0960/MAOMAO.git',
    'ssh://git@github.com/Bella0960/q7v2k9n4x6r8.git',
  ]) {
    assert.match(origin, originPattern, origin);
  }
});

test('QA release rejects unexpected repository identities and lookalikes', () => {
  for (const origin of [
    'https://github.com/Other/q7v2k9n4x6r8',
    'https://github.com/Bella0960/q7v2k9n4x6r8-copy',
    'https://github.com/Bella0960/MAOMAO/fork',
    'https://example.com/Bella0960/MAOMAO',
    'https://github.com/Bella0960/another-repository',
    'https://github.com/Bella0960/MAOMAO.git?ref=main',
  ]) {
    assert.doesNotMatch(origin, originPattern, origin);
  }
});

test('formal preflight retains the original checkout guards', () => {
  const start = source.indexOf('export async function formalPreflight');
  const end = source.indexOf('export async function runFormalGates', start);
  assert.ok(start >= 0 && end > start);
  assert.match(source.slice(start, end), /\bpreflightCheckout\(\);/);
});

test('main restores the original upload guard before the shared publish tail', () => {
  const mainStart = source.indexOf('async function main()');
  assert.ok(mainStart >= 0);
  const main = source.slice(mainStart);
  const guard = main.indexOf('assertReadyForUpload({ allowPinned: qaOnly });');
  const publish = main.indexOf('await publishQaWeb({');
  assert.ok(guard >= 0, 'main must call the original upload guard with allowPinned: qaOnly');
  assert.ok(publish > guard, 'original upload guard must run before publishQaWeb');
  assert.match(main.slice(publish), /allowPinned: qaOnly/);
  const tailStart = source.indexOf('async function publishQaWeb');
  const tailEnd = source.indexOf('async function main()', tailStart);
  assert.ok(tailStart >= 0 && tailEnd > tailStart);
  assert.match(source.slice(tailStart, tailEnd), /assertReadyForUpload\(\{ allowPinned \}\);/,
    'shared publish tail must keep its own immediate pre-upload recheck');
});

test('gate child processes inherit no gate49 proof or deploy credentials', async () => {
  const { sanitizedChildEnv } = await import('../scripts/qa-direct-release.mjs');
  const env = sanitizedChildEnv({
    PATH: '/usr/bin',
    QA_GATE49_PROTOCOL: 'formal-core-v1',
    QA_GATE49_PLAN_PATH: '/tmp/plan.json',
    QA_GATE49_PUBLIC_KEY: 'public',
    CLOUDFLARE_API_TOKEN: 'secret',
    CLOUDFLARE_ACCOUNT_ID: 'account',
    GH_TOKEN: 'secret',
    GITHUB_TOKEN: 'secret',
    QA_TRUSTED_SCOPE: 'core',
    QA_REQUIRE_FULL: '1',
    SEALED_QA_GATE_FD: '3',
  });
  assert.deepEqual(env, { PATH: '/usr/bin' });
  const deploy = sanitizedChildEnv({
    QA_GATE49_PUBLIC_KEY: 'public',
    CLOUDFLARE_API_TOKEN: 'secret',
    CLOUDFLARE_ACCOUNT_ID: 'account',
  }, { keepDeployCredentials: true });
  assert.deepEqual(deploy, {
    CLOUDFLARE_API_TOKEN: 'secret',
    CLOUDFLARE_ACCOUNT_ID: 'account',
  });
});
