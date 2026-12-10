import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compareContractResults, parseContractTap, runContractDiff } from '../scripts/engineering-chat-contract-diff.mjs';

function report(tests) {
  const output = ['TAP version 13'];
  let failures = 0;
  for (const [index, [name, failed]] of tests.entries()) {
    output.push('# Subtest: ' + name, (failed ? 'not ok ' : 'ok ') + (index + 1) + ' - ' + name,
      '  ---', "  type: 'test'");
    if (failed) {
      failures++;
      output.push("  failureType: 'testCodeFailure'", "  code: 'ERR_ASSERTION'");
    }
    output.push('  ...');
  }
  output.push('1..' + tests.length, '# tests ' + tests.length, '# suites 0',
    '# pass ' + (tests.length - failures), '# fail ' + failures,
    '# cancelled 0', '# skipped 0', '# todo 0', '# duration_ms 12.3');
  return { command: 'node --test contract.test.mjs', status: failures ? 1 : 0, stdout: output.join('\n') };
}

const baseline = report([['first test', true], ['second test', false]]);

test('identical failures are historical even when test order changes', () => {
  const head = report([['second test', false], ['first test', true]]);
  assert.deepEqual(compareContractResults(baseline, head), {
    baseFailures: ['first test'], headFailures: ['first test'], addedFailures: [], fixedFailures: []
  });
});

test('valid TAP diagnostic comments between test records do not make the report ambiguous', () => {
  const clean = report([['first test', false], ['second test', false]]);
  const commented = clean.stdout
    .replace('# Subtest: first test', '# [Fanwai] optional context skipped: broken\n# Subtest: first test')
    .replace('# Subtest: second test', '# diagnostic note\n# Subtest: second test');
  assert.deepEqual(parseContractTap(commented, 0), new Map([
    ['first test', false], ['second test', false]
  ]));
});

test('a repaired test reduces the failure set', () => {
  const head = report([['first test', false], ['second test', false]]);
  assert.deepEqual(compareContractResults(baseline, head).fixedFailures, ['first test']);
});

test('a new failure is detected even when the total number of failures is unchanged', () => {
  const head = report([['first test', false], ['second test', true]]);
  assert.deepEqual(compareContractResults(baseline, head).addedFailures, ['second test']);
});

test('duplicate names, truncated TAP, runner errors and exit mismatches fail closed', () => {
  const duplicate = report([['same', true], ['same', false]]);
  assert.throws(() => parseContractTap(duplicate.stdout, duplicate.status), /TAP/);
  for (const stdout of [
    baseline.stdout.split('# tests')[0],
    baseline.stdout.replace('ERR_ASSERTION', 'ERR_TEST_FAILURE'),
    baseline.stdout.replace('# skipped 0', '# skipped 1'),
    baseline.stdout.replace('not ok 1 - first test', 'not ok 1 - first')
  ]) {
    assert.throws(() => parseContractTap(stdout, baseline.status), /TAP/);
  }
  assert.throws(() => parseContractTap(baseline.stdout, 0), /TAP/);
});

test('base tests and the suite command must be retained', () => {
  assert.throws(() => compareContractResults(baseline, report([['first test', true]])), /missing at head/);
  assert.throws(() => compareContractResults(baseline, { ...baseline, command: 'different' }), /command changed/);
});

test('the exact revisions are run independently and either unavailable revision fails closed', t => {
  const repo = mkdtempSync(join(tmpdir(), 'chat-contract-test-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const commit = (message, passing) => {
    writeFileSync(join(repo, 'contract.test.mjs'),
      "import test from 'node:test'; import assert from 'node:assert/strict';\n" +
      "test('one contract', () => assert.ok(" + passing + "));\n");
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ scripts: { 'test:chat:contract': 'node --test contract.test.mjs' } }));
  const base = commit('base', true);
  const head = commit('head', false);
  const unknown = 'f'.repeat(40);
  assert.throws(() => runContractDiff(unknown, head, repo), /rev-parse/);
  assert.throws(() => runContractDiff(base, unknown, repo), /rev-parse/);
  assert.deepEqual(runContractDiff(base, head, repo).addedFailures, ['one contract']);
  assert.equal(git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
});

test('chat regression workflow routes exact PR comparisons and preserves the other gates', () => {
  const workflow = readFileSync(new URL('../.github/workflows/chat-regression-contract.yml', import.meta.url), 'utf8');
  const prTrigger = workflow.split('\n  pull_request:\n')[1].split('\n  workflow_dispatch:')[0];
  assert.match(prTrigger, /^    paths:\n(?:^      - .+\n)*^      - '\.github\/workflows\/chat-regression-contract\.yml'$/m);
  assert.match(workflow, /^  push:\n    branches: \[main\]$/m);
  assert.match(workflow, /^  workflow_dispatch:$/m);
  assert.match(workflow, /^jobs:\n  chat-regression-contract:$/m);
  assert.doesNotMatch(workflow, /^\s+continue-on-error:/m);

  const step = name => {
    const body = workflow.split('\n      - name: ' + name + '\n')[1];
    assert.ok(body, 'missing step: ' + name);
    return body.split('\n      - name: ')[0];
  };
  const exactInputs = [
    'BASE_SHA: ${{ github.event.pull_request.base.sha }}',
    'HEAD_SHA: ${{ github.event.pull_request.head.sha }}'
  ];
  const fetch = step('Fetch exact PR commits');
  assert.ok(fetch.includes("github.event_name == 'pull_request'"));
  for (const input of exactInputs) assert.ok(fetch.includes(input));
  assert.ok(fetch.includes('git fetch --no-tags origin "$BASE_SHA" "$HEAD_SHA"'));

  for (const suite of ['test:chat:contract', 'test:forum:seed', 'test:chat:isolation']) {
    const differential = step('Compare ' + suite + ' at exact PR base and head');
    assert.ok(differential.includes("!cancelled() && github.event_name == 'pull_request'"));
    for (const input of exactInputs) assert.ok(differential.includes(input));
    assert.ok(differential.includes('node scripts/engineering-chat-contract-diff.mjs "$BASE_SHA" "$HEAD_SHA" ' + suite));
    const absolute = step('Run absolute ' + suite + ' on main or manual dispatch');
    assert.ok(absolute.includes("github.event_name != 'pull_request'"));
    assert.ok(absolute.split('\n').includes('        run: npm run ' + suite));
  }

  for (const suite of [
    'test:chat:reply', 'test:chat:bubbles', 'test:desktop:layout', 'test:bugfix:blockers',
    'test:media:backup', 'test:forum:media', 'test:api:image', 'test:images',
    'build', 'test:forum:mobile', 'test:group:ui', 'test:group:invite-e2e', 'test:wechat:browser',
    'test:chat:isolation:browser'
  ]) {
    const gate = step('Run ' + suite);
    assert.match(gate, /if: .*?!cancelled\(\) && steps\.(npm|chromium)\.outcome == 'success'/);
    assert.ok(gate.split('\n').includes('        run: npm run ' + suite));
  }
  assert.ok(step('Save full base and head TAP').includes('if-no-files-found: error'));
});
