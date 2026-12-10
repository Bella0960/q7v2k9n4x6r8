import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SHA = /^[0-9a-f]{40}$/;
const SUITE = 'test:chat:contract';
const SUITES = new Set([SUITE, 'test:forum:seed', 'test:chat:isolation']);

export function parseContractTap(output, exitCode) {
  const lines = output.trimEnd().split(/\r?\n/);
  const start = lines.indexOf('TAP version 13');
  const tests = new Map();
  let index = start + 1;
  let match;
  const invalid = () => { throw new Error('Incomplete, ambiguous or unsupported chat contract TAP'); };
  if (start < 0) invalid();

  while (index < lines.length) {
    // TAP permits diagnostic comments between top-level test records. Keep
    // ignoring only valid TAP comments; summary lines and arbitrary output
    // still fail the strict footer/record validation below.
    if (lines[index]?.startsWith('# ') &&
        !/^# (?:tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b/.test(lines[index]) &&
        !lines[index].startsWith('# Subtest: ')) {
      index++;
      continue;
    }
    match = /^# Subtest: (.+)$/.exec(lines[index]);
    if (!match) break;
    const name = match[1];
    const result = /^(ok|not ok) (\d+) - (.+)$/.exec(lines[index + 1]);
    if (!result || Number(result[2]) !== tests.size + 1 || result[3] !== name ||
        / # (SKIP|TODO)\b/i.test(name) || tests.has(name) || lines[index + 2] !== '  ---') invalid();

    index += 3;
    const diagnostics = [];
    while (lines[index]?.startsWith('  ') && lines[index] !== '  ...') {
      diagnostics.push(lines[index++]);
    }
    if (lines[index++] !== '  ...' ||
        !diagnostics.includes("  type: 'test'")) invalid();
    const failed = result[1] === 'not ok';
    if (failed && (!diagnostics.includes("  failureType: 'testCodeFailure'") ||
        !diagnostics.includes("  code: 'ERR_ASSERTION'"))) invalid();
    tests.set(name, failed);
  }

  const failed = [...tests.values()].filter(Boolean).length;
  const expected = [
    '1..' + tests.size,
    '# tests ' + tests.size,
    '# suites 0',
    '# pass ' + (tests.size - failed),
    '# fail ' + failed,
    '# cancelled 0',
    '# skipped 0',
    '# todo 0'
  ];
  if (!tests.size || expected.some((line, offset) => lines[index + offset] !== line) ||
      !/^# duration_ms \d+(?:\.\d+)?$/.test(lines[index + expected.length] ?? '') ||
      lines.length !== index + expected.length + 1 || exitCode !== (failed ? 1 : 0)) invalid();
  return tests;
}

export function compareContractResults(base, head) {
  if (base.command !== head.command) throw new Error('Chat contract command changed between base and head');
  const baseTests = parseContractTap(base.stdout, base.status);
  const headTests = parseContractTap(head.stdout, head.status);
  for (const name of baseTests.keys()) {
    if (!headTests.has(name)) throw new Error('Base test is missing at head: ' + name);
  }
  const baseFailures = [...baseTests.keys()].filter(name => baseTests.get(name));
  const headFailures = [...headTests.keys()].filter(name => headTests.get(name));
  return {
    baseFailures,
    headFailures,
    addedFailures: headFailures.filter(name => !baseTests.get(name)),
    fixedFailures: baseFailures.filter(name => !headTests.get(name))
  };
}

function git(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 120_000 });
  if (result.error || result.status !== 0) {
    throw new Error('Git ' + args[0] + ' failed: ' + (result.error?.message || result.stderr.trim()));
  }
  return result.stdout.trim();
}

export function runContractDiff(baseSha, headSha, repo = process.cwd(), suite = SUITE, evidenceDirectory) {
  if (!SUITES.has(suite)) throw new Error('Unsupported differential suite: ' + suite);
  for (const [label, sha] of [['base', baseSha], ['head', headSha]]) {
    if (!SHA.test(sha ?? '') || git(['rev-parse', '--verify', sha + '^{commit}'], repo) !== sha) {
      throw new Error('Cannot resolve exact ' + label + ' commit');
    }
  }

  const directory = mkdtempSync(join(tmpdir(), 'chat-contract-'));
  const worktrees = [];
  try {
    const runs = [['base', baseSha], ['head', headSha]].map(([label, sha]) => {
      const cwd = join(directory, label);
      git(['worktree', 'add', '--detach', cwd, sha], repo);
      worktrees.push(cwd);
      if (git(['rev-parse', 'HEAD'], cwd) !== sha) throw new Error('Incorrect ' + label + ' checkout');

      const command = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')).scripts?.[suite];
      if (typeof command !== 'string' || !command.startsWith('node --test ')) {
        throw new Error('Missing or unsupported ' + label + ' chat contract command');
      }
      const env = { ...process.env, NODE_OPTIONS: '--test-reporter=tap', NO_COLOR: '1' };
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync('npm', ['run', suite], {
        cwd, encoding: 'utf8', timeout: 180_000, maxBuffer: 32 * 1024 * 1024,
        env
      });
      if (evidenceDirectory) {
        writeFileSync(join(evidenceDirectory, suite.replaceAll(':', '-') + '-' + label + '-' + sha + '.tap'), result.stdout ?? '');
      }
      if (result.error || result.signal) throw new Error(label + ' contract did not complete', { cause: result.error });
      return { command, stdout: result.stdout, status: result.status };
    });
    return compareContractResults(...runs);
  } finally {
    try {
      for (const cwd of worktrees) git(['worktree', 'remove', '--force', cwd], repo);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

function main(base, head, suite = SUITE, evidenceDirectory) {
  const lines = ['## Failure differential: ' + suite, '', '- Base SHA: ' + base, '- Head SHA: ' + head];
  try {
    const result = runContractDiff(base, head, process.cwd(), suite, evidenceDirectory);
    for (const [label, failures] of [
      ['Baseline failures', result.baseFailures], ['Head failures', result.headFailures],
      ['New failures', result.addedFailures], ['Fixed failures', result.fixedFailures]
    ]) {
      lines.push('', '### ' + label + ' (' + failures.length + ')', '',
        ...failures.map(name => '    ' + JSON.stringify(name)));
    }
    if (result.addedFailures.length) process.exitCode = 1;
  } catch (error) {
    lines.push('', 'Comparison failed: ' + JSON.stringify(error.message));
    process.exitCode = 1;
  }
  const summary = lines.join('\n') + '\n';
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(...process.argv.slice(2));
}
