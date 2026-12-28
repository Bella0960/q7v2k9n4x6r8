import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  parseTaskManifest,
  renderTaskManifest,
  replaceTaskManifest,
  pathSetFromPrFiles,
  evaluateTaskEvidence,
  isActiveRegisteredConflictTask,
  selectCandidateArchive,
  readQaApi,
  getLatestSuccessfulQaReleaseReceipt,
  isReviewedPredeploymentStage
} from '../scripts/engineering-qa-queue.mjs';

const queueScript = fileURLToPath(new URL('../scripts/engineering-qa-queue.mjs', import.meta.url));

const sha = n => String(n).repeat(40).slice(0, 40);
const manifest = (overrides = {}) => ({
  version: 1,
  id: 'CHAT-FIX-001',
  status: 'submitted',
  base: sha(1),
  head: sha(2),
  risk: 'F2',
  requiredChecks: ['Node Tests', 'Vite Build'],
  dependsOn: [],
  ...overrides
});
const pr = (overrides = {}) => ({
  number: 10,
  state: 'open',
  draft: false,
  user: { login: 'author' },
  head: { sha: sha(2), ref: 'CHAT-FIX-001/fix', repo: { full_name: 'Bella0960/q7v2k9n4x6r8' } },
  base: { sha: sha(4), ref: 'main', repo: { full_name: 'Bella0960/q7v2k9n4x6r8' } },
  merge_base_sha: sha(1),
  ...overrides
});
const reviews = [{ user: { login: 'reviewer' }, state: 'APPROVED', commit_id: sha(2), submitted_at: '2026-11-26T10:00:00Z' }];
const checkRuns = [
  { name: 'Node Tests', head_sha: sha(2), status: 'completed', conclusion: 'success', completed_at: '2026-11-26T10:00:00Z' },
  { name: 'Vite Build', head_sha: sha(2), status: 'completed', conclusion: 'success', completed_at: '2026-11-26T10:00:00Z' }
];
const status = { state: 'success', statuses: [] };
const ownerComments = (overrides = {}) => [{
  user: { login: 'Bella0960' },
  created_at: '2026-11-27T10:00:00Z',
  body: '<!-- MAOMAO_OWNER_APPROVAL_V1\n' + JSON.stringify({
    version: 1, taskId: 'CHAT-FIX-001', head: sha(2), decision: 'approve', ...overrides
  }) + '\n-->'
}];

test('parses one valid machine-readable task manifest', () => {
  const body = 'Description\n\n' + renderTaskManifest(manifest());
  assert.deepEqual(parseTaskManifest(body), manifest());
});
test('rejects duplicate, malformed, unsafe, and incomplete task manifests', () => {
  const block = renderTaskManifest(manifest());
  assert.throws(() => parseTaskManifest(block + '\n' + block), /exactly one/);
  assert.throws(() => parseTaskManifest('<!-- MAOMAO_TASK_V1\nnope\n-->'), /valid JSON/);
  assert.throws(() => renderTaskManifest(manifest({ id: '../unsafe' })), /Invalid MAOMAO/);
  assert.throws(() => renderTaskManifest(manifest({ requiredChecks: [] })), /Invalid MAOMAO/);
  assert.throws(() => renderTaskManifest(manifest({ requiredChecks: ['Deploy Preview'] })), /exact GitHub/);
  assert.deepEqual(renderTaskManifest(manifest({ requiredChecks: ['engineering-tools'] })).includes('"engineering-tools"'), true);
});
test('accepts only the exact chat foundation and bottom UI regression check names', () => {
  const requiredChecks = ['chat-foundation', 'chat-bottom-ui'];
  const parsed = parseTaskManifest(renderTaskManifest(manifest({ requiredChecks })));
  assert.deepEqual(parsed.requiredChecks, requiredChecks);
  for (const invalid of ['chat-foundation-extra', 'chat-bottom-ui-old', 'chat-bottom', 'Deploy Preview']) {
    assert.throws(() => renderTaskManifest(manifest({ requiredChecks: [invalid] })), /exact GitHub/);
  }
});

test('updates the existing registry block without duplicating it', () => {
  const original = 'Task summary\n\n' + renderTaskManifest(manifest());
  const updated = replaceTaskManifest(original, manifest({ head: sha(3) }));
  assert.equal((updated.match(/MAOMAO_TASK_V1/g) || []).length, 1);
  assert.equal(parseTaskManifest(updated).head, sha(3));
});
test('only current-head owner-approved registered non-draft PRs enter the candidate hard-conflict scope', () => {
  const body = renderTaskManifest(manifest());
  const active = pr({ body });
  assert.equal(isActiveRegisteredConflictTask({ pr: active, ownerComments: ownerComments() }), true);
  assert.equal(isActiveRegisteredConflictTask({ pr: active, ownerComments: [] }), false);
  assert.equal(isActiveRegisteredConflictTask({ pr: active, ownerComments: ownerComments({ head: sha(3) }) }), false);
  assert.equal(isActiveRegisteredConflictTask({ pr: active, ownerComments: ownerComments({ decision: 'revoke' }) }), false);
  assert.equal(isActiveRegisteredConflictTask({ pr: pr({ body, draft: true }), ownerComments: ownerComments() }), false);
  assert.equal(isActiveRegisteredConflictTask({ pr: pr({ body: 'ordinary unregistered PR' }), ownerComments: ownerComments() }), false);
  assert.equal(isActiveRegisteredConflictTask({ pr: pr({ body: renderTaskManifest(manifest({ head: sha(3) })) }), ownerComments: ownerComments() }), false);
  assert.equal(isActiveRegisteredConflictTask({ pr: pr({ body: '<!-- MAOMAO_TASK_V1\n{broken}\n-->' }), ownerComments: [] }), true);
  assert.equal(isActiveRegisteredConflictTask({ pr: pr({ body, state: 'closed' }), ownerComments: ownerComments() }), false);
});

test('renamed PR paths include both old and new names for ownership comparison', () => {
  assert.deepEqual(pathSetFromPrFiles([
    { filename: 'chat/new.js', previous_filename: 'chat/old.js', status: 'renamed' },
    { filename: 'chat/detail.html', status: 'modified' }
  ]), ['chat/detail.html', 'chat/new.js', 'chat/old.js']);
  assert.throws(() => pathSetFromPrFiles([{ filename: '../outside.js' }]), /unsafe path/);
});
test('single-owner approval is accepted from the repository owner on the exact current head', () => {
  const result = evaluateTaskEvidence({
    pr: pr({ user: { login: 'Bella0960' } }),
    manifest: manifest(),
    reviews: [],
    ownerComments: ownerComments(),
    checkRuns,
    status
  });
  assert.deepEqual(result, { ready: true, reasons: [] });
});
test('owner approval for an older head or another task cannot approve the current task', () => {
  for (const comments of [
    ownerComments({ head: sha(3) }),
    ownerComments({ taskId: 'OTHER-TASK' }),
    [{ ...ownerComments()[0], user: { login: 'not-the-owner' } }]
  ]) {
    const result = evaluateTaskEvidence({
      pr: pr({ user: { login: 'Bella0960' } }),
      manifest: manifest(),
      reviews: [],
      ownerComments: comments,
      checkRuns,
      status
    });
    assert.equal(result.ready, false);
    assert.ok(result.reasons.some(reason => reason.includes('repository-owner approval')));
  }
});
test('a later owner revocation blocks an earlier approval', () => {
  const first = ownerComments()[0];
  const revoked = ownerComments({ decision: 'revoke' })[0];
  revoked.created_at = '2026-11-27T11:00:00Z';
  const result = evaluateTaskEvidence({
    pr: pr({ user: { login: 'Bella0960' } }),
    manifest: manifest(),
    reviews: [],
    ownerComments: [first, revoked],
    checkRuns,
    status
  });
  assert.equal(result.ready, false);
  assert.ok(result.reasons.some(reason => reason.includes('revoked approval')));
});
test('production-only Worker check is not applicable to feature branches but still blocks on its release branch', () => {
  const workerFailure = {
    name: 'Workers Builds: mao',
    details_url: 'https://dash.cloudflare.com/account/workers/services/view/mao/production/builds/123',
    head_sha: sha(2),
    status: 'completed',
    conclusion: 'failure'
  };
  const featureBranch = evaluateTaskEvidence({
    pr: pr({ user: { login: 'Bella0960' } }),
    manifest: manifest(),
    reviews: [],
    ownerComments: ownerComments(),
    checkRuns: [...checkRuns, workerFailure],
    status
  });
  assert.equal(featureBranch.ready, true);
  const releaseBranch = evaluateTaskEvidence({
    pr: pr({ user: { login: 'Bella0960' }, head: { ...pr().head, ref: '__maomao_release_after_checkpoint_only__' } }),
    manifest: manifest(),
    reviews: [],
    ownerComments: ownerComments(),
    checkRuns: [...checkRuns, workerFailure],
    status
  });
  assert.equal(releaseBranch.ready, false);
  assert.ok(releaseBranch.reasons.some(reason => reason.includes('Workers Builds: mao')));
});
test('ready evidence requires current-head approval and every named test/build check', () => {
  const result = evaluateTaskEvidence({ pr: pr(), manifest: manifest(), reviews, ownerComments: ownerComments(), checkRuns, status });
  assert.deepEqual(result, { ready: true, reasons: [] });
});
test('a changed PR merge-base SHA blocks readiness until the task is re-registered', () => {
  const result = evaluateTaskEvidence({
    pr: pr({ merge_base_sha: sha(3) }),
    manifest: manifest(), reviews, ownerComments: ownerComments(), checkRuns, status
  });
  assert.equal(result.ready, false);
  assert.ok(result.reasons.some(reason => reason.includes('PR merge-base SHA')));
});

test('draft PRs, pending statuses, and failed checks block integration', () => {
  const cases = [
    { pr: pr({ draft: true }), reviews, checkRuns, status },
    { pr: pr(), reviews, checkRuns, status: { state: 'pending', statuses: [{ context: 'Pending test', state: 'pending' }] } },
    { pr: pr(), reviews, checkRuns: [{ ...checkRuns[0], conclusion: 'failure' }, checkRuns[1]], status },
    { pr: pr(), reviews, checkRuns: [checkRuns[0]], status }
  ];
  for (const item of cases) {
    assert.equal(evaluateTaskEvidence({ manifest: manifest(), ...item, ownerComments: ownerComments() }).ready, false);
  }
});
test('a latest change-request review blocks an older approval', () => {
  const result = evaluateTaskEvidence({
    pr: pr(),
    manifest: manifest(),
    reviews: [
      ...reviews,
      { user: { login: 'reviewer' }, state: 'CHANGES_REQUESTED', commit_id: sha(2), submitted_at: '2026-11-26T11:00:00Z' }
    ],
    ownerComments: ownerComments(),
    checkRuns,
    status
  });
  assert.equal(result.ready, false);
  assert.ok(result.reasons.some(reason => reason.includes('requested changes')));
});
test('only required check contexts that actually passed count as evidence', () => {
  const result = evaluateTaskEvidence({
    pr: pr(),
    manifest: manifest(),
    reviews,
    ownerComments: ownerComments(),
    checkRuns: [],
    status: { state: 'success', statuses: [{ context: 'Node Tests', state: 'success' }, { context: 'Vite Build', state: 'success' }] }
  });
  assert.equal(result.ready, true);
});


test('allows successful named check-runs when the legacy commit-status API has no contexts', () => {
  const result = evaluateTaskEvidence({
    pr: pr({ base: { ref: 'integration/qa-stack', repo: { full_name: 'Bella0960/q7v2k9n4x6r8' } } }),
    manifest: manifest(),
    reviews,
    ownerComments: ownerComments(),
    checkRuns,
    status: { state: 'pending', total_count: 0, statuses: [] }
  });
  assert.equal(result.ready, true);
});
test('rejects a task dependency list containing duplicates or the task itself', () => {
  assert.throws(() => renderTaskManifest(manifest({ dependsOn: ['CHAT-FIX-001'] })), /dependencies/);
  assert.throws(() => renderTaskManifest(manifest({ dependsOn: ['OTHER-001', 'OTHER-001'] })), /dependencies/);
});


test('dependent tasks stay out of the batch when their prerequisite is not ready', () => {
  const task = {
    id: 'CHAT-002',
    dependsOn: ['CHAT-001'],
    pr: { number: 12, title: 'Dependent task' }
  };
  const active = new Set([task]);
  const missing = task.dependsOn.filter(id => ![...active].some(candidate => candidate.id === id));
  assert.deepEqual(missing, ['CHAT-001']);
});


test('a later successful rerun replaces an older failed check with the same name', () => {
  const result = evaluateTaskEvidence({
    pr: pr(),
    manifest: manifest(),
    reviews,
    ownerComments: ownerComments(),
    checkRuns: [
      { name: 'Node Tests', head_sha: sha(2), status: 'completed', conclusion: 'failure', started_at: '2026-11-26T09:00:00Z' },
      { name: 'Node Tests', head_sha: sha(2), status: 'completed', conclusion: 'success', started_at: '2026-11-26T10:00:00Z' },
      checkRuns[1]
    ],
    status
  });
  assert.equal(result.ready, true);
});
test('a later successful status context replaces an older failure for that context', () => {
  const result = evaluateTaskEvidence({
    pr: pr(),
    manifest: manifest(),
    reviews,
    ownerComments: ownerComments(),
    checkRuns: [],
    status: {
      state: 'success',
      statuses: [
        { context: 'Node Tests', state: 'failure', updated_at: '2026-11-26T09:00:00Z' },
        { context: 'Node Tests', state: 'success', updated_at: '2026-11-26T10:00:00Z' },
        { context: 'Vite Build', state: 'success', updated_at: '2026-11-26T10:00:00Z' }
      ]
    }
  });
  assert.equal(result.ready, true);
});


test('registers a task from the current PR and persists exact checks and dependencies', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'maomao-task-register-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const stubPath = join(cwd, 'github-fetch-stub.mjs');
  const logPath = join(cwd, 'fetch-log.json');
  const repository = 'Bella0960/q7v2k9n4x6r8';
  const currentPr = {
    number: 10,
    state: 'open',
    body: 'Task summary',
    html_url: 'https://github.com/Bella0960/q7v2k9n4x6r8/pull/10',
    head: { sha: sha(2), repo: { full_name: repository } },
    base: { sha: sha(4), ref: 'main', repo: { full_name: repository } }
  };
  const stub = `
import { writeFileSync } from 'node:fs';
const repository = 'Bella0960/q7v2k9n4x6r8';
const currentPr = ${JSON.stringify(currentPr)};
const calls = [];
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const method = init.method || 'GET';
  const path = url.pathname;
  let payload;
  if (method === 'GET' && path === '/repos/' + repository + '/pulls/10') {
    payload = currentPr;
  } else if (method === 'GET' && path === '/repos/' + repository + '/compare/' + '${sha(4)}' + '...' + '${sha(2)}') {
    payload = { status: 'diverged', ahead_by: 2, merge_base_commit: { sha: '${sha(1)}' } };
  } else if (method === 'GET' && path === '/repos/' + repository + '/pulls/10/files') {
    payload = [{ filename: 'chat/chat/detail.html' }];
  } else if (method === 'PATCH' && path === '/repos/' + repository + '/pulls/10') {
    const patch = JSON.parse(init.body);
    payload = { ...currentPr, body: patch.body };
  } else {
    throw new Error('Unexpected mocked GitHub request: ' + method + ' ' + path);
  }
  calls.push({ method, path, body: init.body || null });
  if (method === 'PATCH') writeFileSync(process.env.FETCH_LOG, JSON.stringify(calls));
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
};
`;
  writeFileSync(stubPath, stub);
  const result = spawnSync(process.execPath, [
    '--import', pathToFileURL(stubPath).href, queueScript,
    'register', '10', 'CHAT-FIX-001', 'F2',
    'Node Tests', 'Vite Build', '--depends-on=CHAT-BASE-001'
  ], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GH_TOKEN: 'test-token',
      GITHUB_REPOSITORY: repository,
      FETCH_LOG: logPath
    }
  });
  assert.equal(result.status, 0, result.stderr);
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.status, 'submitted');
  assert.equal(receipt.pr, 10);
  assert.equal(receipt.task, 'CHAT-FIX-001');
  assert.equal(receipt.prMergeBase, sha(1));
  assert.deepEqual(receipt.requiredChecks, ['Node Tests', 'Vite Build']);
  assert.deepEqual(receipt.dependsOn, ['CHAT-BASE-001']);
  assert.deepEqual(receipt.changedFiles, ['chat/chat/detail.html']);

  const calls = JSON.parse(readFileSync(logPath, 'utf8'));
  assert.equal(calls.filter(call => call.method === 'GET' && call.path.endsWith('/pulls/10')).length, 2);
  const patch = calls.find(call => call.method === 'PATCH');
  assert.ok(patch);
  const savedBody = JSON.parse(patch.body).body;
  const savedManifest = parseTaskManifest(savedBody);
  assert.deepEqual(savedManifest.requiredChecks, ['Node Tests', 'Vite Build']);
  assert.deepEqual(savedManifest.dependsOn, ['CHAT-BASE-001']);
  assert.equal(savedManifest.head, sha(2));
  assert.equal(savedManifest.base, sha(1));
});

function runQueueAssembleCli(t, specs, options = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'maomao-qa-assemble-cli-'));
  const stubDir = mkdtempSync(join(tmpdir(), 'maomao-qa-assemble-stub-'));
  t.after(() => {
    rmSync(cwd, { recursive: true, force: true });
    rmSync(stubDir, { recursive: true, force: true });
  });
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout.trim();
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'QA Test');
  git('config', 'user.email', 'qa@example.invalid');
  writeFileSync(join(cwd, 'baseline.txt'), 'deployed QA baseline');
  if (options.conflictFixture) {
    writeFileSync(join(cwd, 'shared.txt'), conflictText('original', 'original tail'));
    git('add', 'shared.txt');
  }
  git('add', 'baseline.txt');
  git('commit', '-qm', 'QA baseline');
  const originalBaseline = git('rev-parse', 'HEAD');
  const repository = 'Bella0960/q7v2k9n4x6r8';
  const qaRepository = 'Bella0960/web-runtime-lab';
  const remotePath = join(stubDir, 'origin.git');
  const remoteInit = spawnSync('git', ['init', '--bare', '-q', remotePath], { encoding: 'utf8' });
  assert.equal(remoteInit.status, 0, remoteInit.stderr || remoteInit.stdout);
  git('remote', 'add', 'origin', remotePath);
  const binDir = join(stubDir, 'bin');
  mkdirSync(binDir, { recursive: true });
  const realGit = process.env.PATH.split(delimiter)
    .map(directory => join(directory, process.platform === 'win32' ? 'git.exe' : 'git'))
    .find(candidate => existsSync(candidate));
  assert.ok(realGit, 'git executable must be available for the test wrapper');
  const gitWrapper = join(binDir, process.platform === 'win32' ? 'git.cmd' : 'git');
  const wrapperScript = [
    '#!/bin/sh',
    'if [ "$1" = "remote" ] && [ "$2" = "get-url" ] && [ "$3" = "origin" ]; then',
    '  printf "%s\n" "https://github.com/' + repository + '"',
    '  exit 0',
    'fi',
    'if [ "$1" = "ls-remote" ] && [ "$2" = "--heads" ] && [ "$3" = "origin" ]; then',
    '  shift 3',
    '  exec "$MAOMAO_TEST_REAL_GIT" ls-remote --heads "$MAOMAO_TEST_REMOTE_PATH" "$@"',
    'fi',
    'if [ "$1" = "push" ] && [ -f "' + join(stubDir, 'push-fail-always') + '" ]; then',
    '  echo "simulated push failure" >&2; exit 1',
    'fi',
    'if [ "$1" = "push" ] && [ -f "' + join(stubDir, 'push-fail-once') + '" ]; then',
    '  rm -f "' + join(stubDir, 'push-fail-once') + '"',
    '  echo "simulated first push failure" >&2; exit 1',
    'fi',
    'exec "$MAOMAO_TEST_REAL_GIT" "$@"'
  ].join('\n');
  writeFileSync(gitWrapper, wrapperScript);
  if (process.platform !== 'win32') chmodSync(gitWrapper, 0o755);
  if (options.failFirstPush) {
    // Wrapper-level fault injection: pre-receive hooks are stripped by some
    // sandboxed git builds, which silently turned this into a success path.
    writeFileSync(join(stubDir, 'push-fail-once'), '1');
  }

  let latestQaSha = originalBaseline;
  let baseline = originalBaseline;
  if (options.advanceQaBaseline) {
    git('switch', '-qc', 'qa-deployed-baseline', originalBaseline);
    writeFileSync(join(cwd, 'deployed.txt'), 'already deployed to QA');
    git('add', 'deployed.txt');
    git('commit', '-qm', 'Deploy a later QA baseline');
    latestQaSha = git('rev-parse', 'HEAD');
    git('push', '-q', 'origin', 'qa-deployed-baseline:refs/heads/integration/qa-deployed-baseline');
    git('switch', '-q', 'main');
    if (options.useLatestAsInput) baseline = latestQaSha;
  }

  const prs = [];
  const evidence = {};
  let taskBase = baseline;
  if (options.prBaseDiverged) {
    git('switch', '-q', 'main');
    writeFileSync(join(cwd, 'main-only.txt'), 'source-main-only change');
    git('add', 'main-only.txt');
    git('commit', '-qm', 'Source main advances independently of deployed QA');
    taskBase = git('rev-parse', 'HEAD');
  }
  for (let index = 0; index < specs.length; index++) {
    const spec = specs[index];
    const branch = 'task-' + spec.id.toLowerCase();
    const path = spec.path ?? branch + '.txt';
    git('switch', '-qc', branch, taskBase);
    writeFileSync(join(cwd, path), spec.text ?? spec.id);
    git('add', path);
    git('commit', '-qm', spec.id);
    if (spec.advance) {
      writeFileSync(join(cwd, path), spec.advance);
      git('commit', '-qam', 'Advance the task after deployment');
    }
    const head = git('rev-parse', 'HEAD');
    const number = index + 1;
    const taskManifest = manifest({
      id: spec.id,
      status: 'ready',
      base: taskBase,
      head,
      dependsOn: spec.dependsOn ?? []
    });
    prs.push({
      number,
      state: 'open',
      draft: false,
      title: spec.id,
      html_url: 'https://github.com/' + repository + '/pull/' + number,
      body: renderTaskManifest(taskManifest),
      user: { login: 'author' },
      head: { sha: head, ref: branch, repo: { full_name: repository } },
      base: { sha: taskBase, ref: 'main', repo: { full_name: repository } }
    });
    evidence[number] = {
      head,
      reviews: [],
      ownerComments: [{
        user: { login: 'Bella0960' },
        created_at: '2026-11-27T10:00:00Z',
        body: '<!-- MAOMAO_OWNER_APPROVAL_V1\n' + JSON.stringify({
          version: 1, taskId: spec.id, head, decision: 'approve'
        }) + '\n-->'
      }],
      check_runs: [
        {
          name: 'Node Tests',
          head_sha: head,
          status: 'completed',
          conclusion: spec.ready === false ? 'failure' : 'success',
          started_at: '2026-11-26T10:00:00Z'
        },
        {
          name: 'Vite Build',
          head_sha: head,
          status: 'completed',
          conclusion: 'success',
          started_at: '2026-11-26T10:00:00Z'
        }
      ],
      status: { state: 'success', total_count: 0, statuses: [] },
      files: [{ filename: path }]
    };
    git('switch', '-q', 'main');
  }

  if (options.conflictFixture) {
    const { provenance } = options.conflictFixture;
    const deployedPr = prs[0];
    const recorded = parseTaskManifest(deployedPr.body);
    const oldHead = specs[0].advance ? git('rev-parse', recorded.head + '^') : recorded.head;
    if (provenance === 'changed-during-audit') {
      options.conflictFixture.auditHead = git('rev-parse', recorded.head + '^');
    }
    git('switch', '-qc', 'qa-conflict-baseline', originalBaseline);
    writeFileSync(join(cwd, 'shared.txt'), specs[0].text);
    git('add', 'shared.txt');
    if (provenance === 'none') {
      git('commit', '-qm', 'QA history without deployment provenance');
    } else {
      const id = provenance === 'wrong-task' ? 'OTHER-TASK' : recorded.id;
      const trailers = [
        'Task-ID: ' + id,
        'Task-PR-Merge-Base-SHA: ' + (provenance === 'wrong-base' ? oldHead : recorded.base),
        'QA-Source-SHA: ' + originalBaseline,
        'QA-Release-Run: 45785677702'
      ];
      if (provenance !== 'missing-head') trailers.push('Task-PR-Head-SHA: ' +
        (provenance === 'wrong-head' ? originalBaseline : oldHead));
      if (provenance === 'duplicate-head') trailers.push('Task-PR-Head-SHA: ' + originalBaseline);
      if (provenance !== 'missing-release') trailers.push('QA-Release-Request-SHA: ' + sha(9));
      git('commit', '-qm', 'Integrate ' + id + ' into integration/fixture', '-m', trailers.join('\n'));
    }
    if (provenance === 'reverted') {
      writeFileSync(join(cwd, 'shared.txt'), conflictText('original', 'original tail'));
    } else {
      writeFileSync(join(cwd, 'shared.txt'), conflictText('later QA edit', 'original tail'));
    }
    git('commit', '-qam', 'Later QA edit overlaps the deployed patch');
    latestQaSha = git('rev-parse', 'HEAD');
    git('switch', '-q', 'main');
  }

  if (options.deployFirstTask) {
    git('switch', '-qc', 'qa-deployed-task', prs[0].head.sha);
    latestQaSha = git('rev-parse', 'HEAD');
    git('switch', '-q', 'main');
  }

  const rawSequence = options.qaReleaseSequence ?? [{ source: 'latest' }];
  const qaReleaseSequence = rawSequence.map(item => ({
    ...item,
    sourceSha: item.source === 'input' ? baseline : item.source === 'latest' ? latestQaSha : item.sourceSha
  }));
  if (options.qaReleaseEvent) qaReleaseSequence[0].event = options.qaReleaseEvent;

  const stubPath = join(stubDir, 'github-api-stub.mjs');
  const stub = [
    'const fixture = ' + JSON.stringify({ repository, qaRepository, prs, evidence, auditHead: options.conflictFixture?.auditHead, historyFault: options.conflictFixture?.provenance, priorQa: originalBaseline }) + ';',
    'let pullListCalls = 0; let candidateApprovalReads = 0; let checkReads = 0;',
    'const json = value => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });',
    'let qaRunListCalls = 0; let qaReadAttempts = 0; const contentReads = new Set();',
    'const releaseSequence = ' + JSON.stringify(qaReleaseSequence) + ';',
    'const releaseForCall = call => releaseSequence[Math.min(call, releaseSequence.length - 1)];',
    'const buildQaRuns = release => {',
    '  const requestCommit = release.runHeadSha || String(release.runId || 91).padStart(40, "0");',
    '  const runs = [',
    '    { id: 950, run_number: 95, workflow_id: 428897690, path: ".github/workflows/reusable-qa-request.yml", event: "push", head_branch: "main", status: "completed", conclusion: release.newerRunConclusion || "success", head_sha: "e".repeat(40), created_at: "2026-11-26T15:17:19Z", updated_at: "2026-11-26T15:17:19Z" },',
    '    { id: 949, run_number: 94, workflow_id: 428897690, path: ".github/workflows/reusable-qa-request.yml", event: "pull_request", head_branch: "GOV-007/test", status: "completed", conclusion: "success", head_sha: "f".repeat(40), created_at: "2026-11-26T10:04:44Z" },',
    '    { id: 948, run_number: 93, workflow_id: 428897690, path: ".github/workflows/reusable-qa-request.yml", event: "pull_request", head_branch: "GOV-007/test", status: "completed", conclusion: "failure", head_sha: "a".repeat(40), created_at: "2026-11-26T10:03:47Z" },',
    '    { id: 952, run_number: 92, workflow_id: 428897690, path: ".github/workflows/reusable-qa-request.yml", event: "push", head_branch: "main", status: "completed", conclusion: "failure", head_sha: "d".repeat(40), created_at: "2026-11-26T09:29:11Z", updated_at: "2026-11-26T09:29:11Z" },',
    '    { id: release.runId || 45785677703, run_number: release.runNumber || 91, workflow_id: 428897690, path: ".github/workflows/reusable-qa-request.yml", event: release.event || "push", head_branch: "main", status: "completed", conclusion: "success", head_sha: requestCommit, created_at: release.createdAt || "2026-11-26T08:44:11Z", updated_at: release.updatedAt || release.createdAt || "2026-11-26T08:44:11Z" }',
    '  ];',
    '  if (release.duplicateRequest) runs.push({ ...runs[0], id: 951, run_number: 96 });',
    '  if (release.activeSchedule) runs.push({ ...runs[0], id: 953, run_number: 97, event: "schedule", status: "queued" });',
    '  if (release.rerunOlderRelease) runs.push({ id: 45784272072, run_number: 90, workflow_id: 428897690, path: ".github/workflows/reusable-qa-request.yml", event: "push", head_branch: "main", status: "completed", conclusion: "success", head_sha: "b".repeat(40), run_attempt: 2, created_at: "2026-11-26T08:34:11Z", updated_at: "2026-11-26T16:30:00Z" });',
    '  if (fixture.historyFault) {',
    '    const historical = { id: 45785677702, run_number: 89, workflow_id: 428897690, head_branch: "main", path: ".github/workflows/reusable-qa-request.yml",',
    '      status: "completed", conclusion: "success", event: "push", created_at: "2026-11-25T00:00:00Z", head_sha: (fixture.historyFault === "wrong-request" ? "8" : "9").repeat(40) };',
    '    runs.push(historical);',
    '    if (fixture.historyFault === "duplicate-run") runs.push({ ...historical, head_sha: "8".repeat(40) });',
    '  }',
    '  return runs;',
    '};',
    'globalThis.fetch = async (input, init = {}) => {',
    '  const url = new URL(String(input));',
    '  const method = init.method || "GET";',
    '  if (method !== "GET") throw new Error("Unexpected mocked GitHub method: " + method);',
    '  const path = url.pathname;',
    '  if (url.href === "https://preview.mao520.com/qa-build-receipt.json") {',
    '    const release = releaseForCall(Math.max(0, qaRunListCalls - 1));',
    '    if (release.invalidLive) return new Response("invalid receipt");',
    '    return json({ sourceCommit: release.liveSha ?? release.sourceSha });',
    '  }',
    '  const sourceBase = "/repos/" + fixture.repository;',
    '  const qaBase = "/repos/" + fixture.qaRepository;',
    '  const suffix = path.startsWith(sourceBase) ? path.slice(sourceBase.length) : "";',
    '  if (path.startsWith(qaBase + "/") && init.headers?.authorization !== "Bearer qa-test-token") throw new Error("QA read used the wrong credential");',
    '  if (path === qaBase + "/actions/workflows/428897690/runs") {',
    '    const failures = JSON.parse(process.env.MAOMAO_TEST_QA_FAILURES || "[]");',
    '    const failure = failures[qaReadAttempts++];',
    '    if (failure) return new Response("qa-test-token", { status: failure.status, headers: failure.headers });',
    '    contentReads.clear();',
    '    const release = releaseForCall(qaRunListCalls++);',
    '    return json({ workflow_runs: buildQaRuns(release) });',
    '  }',
    '  if (path === qaBase + "/actions/runs/45785677702/jobs") return json({ jobs: [{',
    '    steps: [{ name: "Automatically select scope, validate and publish QA once", conclusion: fixture.historyFault === "failed-release" ? "failure" : "success" }]',
    '  }] });',
    '  const qaJobs = path.match(/^\\/repos\\/Bella0960\\/web-runtime-lab\\/actions\\/runs\\/(\\d+)\\/jobs$/);',
    '  if (qaJobs) {',
    '    const id = Number(qaJobs[1]);',
    '    const release = releaseForCall(Math.max(0, qaRunListCalls - 1));',
    '    const expectedRunId = release.newerRunOperation === "release" ? 950 : (release.rerunOlderRelease ? 45784272072 : (release.runId || 45785677703));',
    '    if (id !== expectedRunId) throw new Error("Unexpected QA jobs request: " + id);',
    '    if (release.event === "schedule") {',
    '      const steps = [{ name: "Automatically select scope, validate and publish QA once", started_at: "now", conclusion: release.scheduledFailure ? "failure" : "success" },',
    '        { name: "Archive public scheduled publication receipt", conclusion: release.missingArtifact ? "skipped" : "success" }];',
    '      return json({ jobs: [{ name: "QA request " + release.sourceSha, run_attempt: 1, steps }] });',
    '    }',
    '    return json({ jobs: [{ id: 91001, name: "request", conclusion: "success", steps: [{ name: "Automatically select scope, validate and publish QA once", conclusion: "success" }] }] });',
    '  }',
    '  if (path.startsWith(qaBase + "/actions/runs/") && path.endsWith("/artifacts")) {',
    '    const release = releaseForCall(Math.max(0, qaRunListCalls - 1));',
    '    return json({ artifacts: [{ expired: false, name: "qa-published-" + "9".repeat(40) + "-" + (release.artifactSha ?? release.sourceSha) + "-101-1" }] });',
    '  }',
    '  if (path === qaBase + "/contents/.github/qa-release-request.json") {',
    '    const ref = url.searchParams.get("ref");',
    '    if (contentReads.has(ref)) throw new Error("Duplicate immutable QA request lookup");',
    '    contentReads.add(ref);',
    '    const release = releaseForCall(Math.max(0, qaRunListCalls - 1));',
    '    const requestCommit = release.runHeadSha || String(release.runId || 91).padStart(40, "0");',
    '    let request;',
    '    if (ref === "e".repeat(40)) request = release.newerRunOperation === "release" ? { operation: "release", candidate: release.sourceSha, confirmation: "qa-only" } : { operation: "verify", candidate: "4b49c0a95ea8cfedc8aa2007c061a1f6f6771431", confirmation: "qa-only" };',
    '    else if (ref === "d".repeat(40)) request = { operation: "verify", candidate: "6c61b0395705848dfa898073709a651869e87b90", confirmation: "qa-only" };',
    '    else if (release.rerunOlderRelease && ref === "b".repeat(40)) request = { operation: "release", candidate: release.sourceSha, confirmation: "qa-only" };',
    '    else if (ref === "9".repeat(40)) request = { operation: "release", candidate: fixture.historyFault === "wrong-source" ? "8".repeat(40) : fixture.priorQa, confirmation: "qa-only" };',
    '    else if (ref === requestCommit) request = { operation: "release", candidate: release.sourceSha, confirmation: "qa-only" };',
    '    else throw new Error("Unexpected QA receipt ref: " + ref);',
    '    const encoded = Buffer.from(JSON.stringify(request), "utf8").toString("base64");',
    '    return json({ encoding: "base64", content: encoded.match(/.{1,24}/g).join("\\n") });',
    '  }',
    '  if (suffix === "/actions/artifacts") {',
    '    const name = url.searchParams.get("name");',
    '    const candidate = process.env.MAOMAO_TEST_HANDOFF_CANDIDATE;',
    '    return json({ artifacts: candidate && name === "maomao-qa-release-request-" + candidate',
    '      ? [{ name, expired: false, workflow_run: { id: 501 } }] : [] });',
    '  }',
    '  if (suffix === "/actions/runs/501") {',
    '    return json({ id: 501, head_branch: "main", path: ".github/workflows/engineering-ready-batch.yml",',
    '      event: "schedule", actor: { login: process.env.MAOMAO_TEST_HANDOFF_ACTOR } });',
    '  }',
    '  if (suffix === "/pulls") {',
    '    if (++pullListCalls > 1 && fixture.auditHead) return json(fixture.prs.map(pr =>',
    '      pr.number === 1 ? { ...pr, head: { ...pr.head, sha: fixture.auditHead } } : pr));',
    '    return json(fixture.prs);',
    '  }',
    '  let match = suffix.match(/^\\/pulls\\/(\\d+)$/);',
    '  if (match) return json(fixture.prs.find(pr => pr.number === Number(match[1])));',
    '  match = suffix.match(/^\\/pulls\\/(\\d+)\\/reviews$/);',
    '  if (match) return json(fixture.evidence[match[1]].reviews);',
    '  match = suffix.match(/^\\/issues\\/(\\d+)\\/comments$/);',
    '  if (match) return json(process.env.MAOMAO_TEST_WITHDRAW_APPROVAL || (process.env.MAOMAO_TEST_REVOKE_DURING_SCAN && ++candidateApprovalReads >= 2) ? [] : fixture.evidence[match[1]].ownerComments || []);',
    '  match = suffix.match(/^\\/pulls\\/(\\d+)\\/files$/);',
    '  if (match) return json(fixture.evidence[match[1]].files);',
    '  match = suffix.match(/^\\/commits\\/([0-9a-f]{40})\\/check-runs$/);',
    '  if (match) { const item = Object.values(fixture.evidence).find(value => value.head === match[1]); if (!item) throw new Error("Missing check-run fixture for " + match[1]); return json({ check_runs: process.env.MAOMAO_TEST_FAIL_CHECK_DURING_SCAN && ++checkReads >= 2 ? item.check_runs.map(check => ({ ...check, conclusion: "failure" })) : item.check_runs }); }',
    '  match = suffix.match(/^\\/commits\\/([0-9a-f]{40})\\/status$/);',
    '  if (match) { const item = Object.values(fixture.evidence).find(value => value.head === match[1]); if (!item) throw new Error("Missing status fixture for " + match[1]); return json(item.status); }',
    '  throw new Error("Unexpected mocked GitHub request: " + method + " " + path);',
    '};'
  ].join('\n');
  writeFileSync(stubPath, stub);

  const command = options.command ?? 'assemble';
  const candidateRef = 'refs/heads/integration/qa-batch-' + baseline.slice(0, 12);
  const receiptPath = join(cwd, '.git', 'maomao-qa-batch-receipts', 'qa-batch-' + baseline + '.json');
  const runQueue = (args, extraEnv = {}) => spawnSync(process.execPath, ['--import', pathToFileURL(stubPath).href, queueScript, ...args], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: binDir + delimiter + process.env.PATH,
      MAOMAO_TEST_REAL_GIT: realGit,
      MAOMAO_TEST_REMOTE_PATH: remotePath,
      GH_TOKEN: 'test-token',
      GITHUB_TOKEN: 'test-token',
      MAOMAO_QA_READ_TOKEN: 'qa-test-token',
      GITHUB_REPOSITORY: repository,
      ...extraEnv
    }
  });
  const initialArgs = [command, ...(options.autoBaseline ? [] : [baseline]), ...(options.push ? ['--push'] : [])];
  const result = runQueue(initialArgs, options.env);
  const remoteSha = () => {
    const remote = spawnSync('git', ['ls-remote', '--heads', remotePath, candidateRef], { cwd, encoding: 'utf8' });
    assert.equal(remote.status, 0, remote.stderr || remote.stdout);
    return remote.stdout.trim().split(/\s+/)[0] || null;
  };
  let receipt = null;
  if (result.stdout.trim()) {
    try { receipt = JSON.parse(result.stdout); }
    catch { throw new Error('Queue CLI did not return JSON. stdout=' + result.stdout + '\nstderr=' + result.stderr); }
  }
  const candidateExists = spawnSync('git', ['show-ref', '--verify', '--quiet', candidateRef], { cwd }).status === 0;
  let candidateDeployedFile = null;
  let candidateMainOnlyFile = null;
  if (receipt?.candidate) {
    const deployed = spawnSync('git', ['show', receipt.candidate + ':deployed.txt'], { cwd, encoding: 'utf8' });
    if (deployed.status === 0) candidateDeployedFile = deployed.stdout.trim();
    const mainOnly = spawnSync('git', ['show', receipt.candidate + ':main-only.txt'], { cwd, encoding: 'utf8' });
    if (mainOnly.status === 0) candidateMainOnlyFile = mainOnly.stdout.trim();
  }
  const gitCommand = (...args) => {
    const commandResult = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(commandResult.status, 0, commandResult.stderr || commandResult.stdout);
    return commandResult.stdout.trim();
  };
  return {
    result, receipt, baseline, originalBaseline, latestQaSha, candidateExists,
    candidateDeployedFile, candidateMainOnlyFile, cwd, candidateRef, receiptPath, remotePath, remoteSha, runQueue, git: gitCommand,
    failAllPushes: () => writeFileSync(join(stubDir, 'push-fail-always'), '1')
  };
}

test('dedicated QA reads reject every non-allowlisted request before fetch', async t => {
  const prefix = '/repos/Bella0960/web-runtime-lab/';
  const valid = prefix + 'actions/workflows/428897690/runs?branch=main&per_page=100&page=1';
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Rejected requests must not reach fetch');
  });
  for (const path of [
    valid.replace('web-runtime-lab', 'other'), prefix + 'actions/secrets',
    prefix + 'actions/runs/1/artifacts?per_page=100&page=31',
    prefix + 'actions/runs/1/jobs?per_page=100&page=1&extra=1',
    prefix + 'actions/runs/1/jobs?per_page=100&page=1#fragment',
    prefix + 'actions/runs/1/jobs?per_page=100&page=1\n',
    prefix + 'contents/.github/qa-release-request.json?ref=main',
    prefix + 'contents/.github/%2e%2e/qa-release-request.json?ref=' + 'a'.repeat(40)
  ]) {
    await assert.rejects(readQaApi(path), /allowlist/);
  }
  for (const options of [{ method: 'POST' }, { method: 'DELETE' }, { body: {} }]) {
    await assert.rejects(readQaApi(valid, options), /read-only/);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test('QA baseline reads use a dedicated token and retry only rate limits within budget', t => {
  const cases = [
    { env: { MAOMAO_QA_READ_TOKEN: '' }, error: /Missing MAOMAO_QA_READ_TOKEN/ },
    { failures: [{ status: 403 }], error: /HTTP 403.*permissions/ },
    { failures: [{ status: 403, headers: { 'x-ratelimit-remaining': '0' } }, { status: 429 }] },
    { failures: Array.from({ length: 3 }, () => ({ status: 429 })), error: /retry budget exhausted/ },
    { failures: [{ status: 429, headers: { 'retry-after': '60' } }], error: /retry budget exhausted/ }
  ];
  for (const { failures = [], env, error } of cases) {
    const { result, candidateExists } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
      command: 'resolve-baseline', autoBaseline: true,
      env: { MAOMAO_TEST_QA_FAILURES: JSON.stringify(failures), ...env }
    });
    if (error) {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, error);
    } else {
      assert.equal(result.status, 0, result.stderr);
    }
    assert.doesNotMatch(result.stdout + result.stderr, /qa-test-token/);
    assert.equal(candidateExists, false);
  }
});

test('QA baseline deduplicates immutable requests and blocks uncertain live or scheduled state', t => {
  for (const [release, error] of [
    [{ duplicateRequest: true }, null],
    [{ invalidLive: true }, /receipt returned invalid JSON/],
    [{ activeSchedule: true }, /Scheduled QA run #97 is still active/]
  ]) {
    const { result, candidateExists } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
      command: 'resolve-baseline', autoBaseline: true,
      qaReleaseSequence: [{ source: 'latest', ...release }]
    });
    if (error) {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, error);
    } else {
      assert.equal(result.status, 0, result.stderr);
    }
    assert.equal(candidateExists, false);
  }
});

test('scheduled QA publication with matching live receipt becomes the automatic baseline', t => {
  const { result, receipt, latestQaSha } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
    advanceQaBaseline: true, autoBaseline: true,
    qaReleaseSequence: [{ event: 'schedule', source: 'latest' }]
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.baseline, latestQaSha);
});

test('scheduled QA publication fails closed after an attempted release without matching proof', t => {
  for (const change of [{ scheduledFailure: true }, { missingArtifact: true }, { artifactSha: sha(8) }]) {
    const { result, candidateExists } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
      autoBaseline: true, qaReleaseSequence: [{ event: 'schedule', source: 'latest', ...change }]
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Scheduled QA run/);
    assert.equal(candidateExists, false);
  }
});

test('CLI assemble resolves its baseline with no SHA argument', t => {
  const { result, receipt, latestQaSha } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
    advanceQaBaseline: true,
    autoBaseline: true
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.baseline, latestQaSha);
  assert.equal(receipt.status, 'assembled-local');
});

test('CLI assemble refuses to create a candidate when live QA disagrees with the release', t => {
  const { result, candidateExists } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
    autoBaseline: true,
    qaReleaseSequence: [{ source: 'latest', liveSha: 'e'.repeat(40) }]
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Live QA source receipt disagrees/);
  assert.equal(candidateExists, false);
});

test('CLI assemble exits successfully without a candidate when ready changes are already deployed', t => {
  const { result, receipt, candidateExists, remoteSha } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
    autoBaseline: true,
    deployFirstTask: true,
    push: true
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'no-changes');
  assert.deepEqual(receipt.unchangedTasks.map(task => task.id), ['TASK-10']);
  assert.equal(candidateExists, false);
  assert.equal(remoteSha(), null);
});

function conflictText(first, last) {
  return [first, ...Array.from({ length: 20 }, (_, i) => 'line-' + i), last, ''].join('\n');
}

function runDeploymentConflictFixture(t, provenance, advance) {
  return runQueueAssembleCli(t, [
    { id: 'TASK-01', path: 'shared.txt', ready: false, text: conflictText('old task edit', 'original tail'), advance },
    { id: 'TASK-02', path: 'shared.txt', text: conflictText('original', 'new candidate edit') }
  ], { autoBaseline: true, conflictFixture: { provenance } });
}

test('an exact deployed task retains advisory overlap without blocking a new candidate', t => {
  const { result, receipt } = runDeploymentConflictFixture(t, 'valid');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'assembled-local');
  assert.deepEqual(receipt.includedTasks.map(task => task.id), ['TASK-02']);
  const overlap = receipt.ownershipWarnings.find(finding => finding.number === 1);
  assert.deepEqual(overlap.exactPaths, ['shared.txt']);
  assert.equal(overlap.candidateConflictDisposition, 'advisory-only');
  assert.deepEqual(receipt.contentConflictSkippedPullRequestNumbers, [1]);
});

for (const provenance of ['none', 'wrong-task', 'wrong-base', 'wrong-head', 'missing-head', 'duplicate-head', 'missing-release', 'advanced', 'wrong-request', 'wrong-source', 'failed-release', 'duplicate-run']) {
  test('the hard conflict audit remains active with ' + provenance + ' deployment evidence', t => {
    const advance = provenance === 'advanced' ? conflictText('advanced head edit', 'original tail') : undefined;
    const { receipt, candidateExists } = runDeploymentConflictFixture(t, provenance, advance);
    assert.equal(receipt?.status, 'blocked');
    assert.equal(candidateExists, false);
    const finding = receipt.ownershipConflicts.findings.find(item => item.number === 1);
    assert.equal(finding.candidateConflictDisposition, 'blocking-content-conflict');
    assert.deepEqual(finding.contentConflictPaths, ['shared.txt']);
  });
}

test('a fully reverted deployment remains in the hard-audit scope', t => {
  const { result, receipt } = runDeploymentConflictFixture(t, 'reverted');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(receipt.contentConflictPullRequestNumbers.includes(1));
  assert.ok(!receipt.contentConflictSkippedPullRequestNumbers.includes(1));
});

test('approval withdrawn before assembly fails closed without creating a candidate', t => {
  const { result, candidateExists } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
    env: { MAOMAO_TEST_REVOKE_DURING_SCAN: '1' }
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no longer matches current READY evidence/);
  assert.equal(candidateExists, false);
});

test('saved candidate with a reverted recorded task is refused without modifying it', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }]);
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const original = fixture.receipt.candidate;
  const baselineTree = fixture.git('rev-parse', fixture.baseline + '^{tree}');
  const reverted = fixture.git('commit-tree', baselineTree, '-p', original, '-m', 'Revert the task effect');
  fixture.git('update-ref', fixture.candidateRef, reverted, original);
  const saved = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'));
  writeFileSync(fixture.receiptPath, JSON.stringify({ ...saved, candidate: reverted }));
  const result = fixture.runQueue(['assemble', fixture.baseline]);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /candidate tree reverts a recorded task path/);
  assert.equal(fixture.git('rev-parse', fixture.candidateRef), reverted);
  assert.equal(fixture.remoteSha(), null);
});

test('a newly failing check before assembly blocks candidate generation', t => {
  const { result, candidateExists } = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
    env: { MAOMAO_TEST_FAIL_CHECK_DURING_SCAN: '1' }
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /no longer matches current READY evidence/);
  assert.equal(candidateExists, false);
});

test('the audit fails closed if a deployed PR changes after the queue checks its head', t => {
  const { result, candidateExists } = runDeploymentConflictFixture(t, 'changed-during-audit');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Deployed PR #1 changed during conflict audit/);
  assert.equal(candidateExists, false);
});

test('CLI assemble blocks a dependent task when its prerequisite is not ready and keeps independent work', t => {
  const { result, receipt } = runQueueAssembleCli(t, [
    { id: 'TASK-01', ready: false },
    { id: 'TASK-02', dependsOn: ['TASK-01'] },
    { id: 'TASK-10' }
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'assembled-local');
  assert.deepEqual(receipt.includedTasks.map(task => task.id), ['TASK-10']);
  assert.deepEqual(receipt.includedTasks[0].dependsOn, []);
  assert.ok(receipt.blocked.some(item => item.number === 1));
  assert.ok(receipt.blocked.some(item => item.number === 2 &&
    item.reasons.some(reason => reason.includes('TASK-01'))));
});

test('CLI assemble topologically orders ready tasks and retains dependencies in the receipt', t => {
  const { result, receipt } = runQueueAssembleCli(t, [
    { id: 'TASK-02', dependsOn: ['TASK-01'] },
    { id: 'TASK-01', dependsOn: ['TASK-10'] },
    { id: 'TASK-10' }
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'assembled-local');
  assert.deepEqual(receipt.includedTasks.map(task => task.id), ['TASK-10', 'TASK-01', 'TASK-02']);
  assert.deepEqual(receipt.includedTasks.find(task => task.id === 'TASK-02').dependsOn, ['TASK-01']);
});

test('CLI assemble explicitly blocks a task whose prerequisite is absent', t => {
  const { result, receipt } = runQueueAssembleCli(t, [
    { id: 'TASK-02', dependsOn: ['TASK-01'] }
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'no-ready-tasks');
  assert.deepEqual(receipt.includedTasks, []);
  assert.ok(receipt.blocked.some(item => item.reasons.some(reason =>
    reason.includes('dependency is not ready in this batch: TASK-01'))));
});

test('CLI assemble explicitly blocks dependency cycles before candidate creation', t => {
  const { result, receipt } = runQueueAssembleCli(t, [
    { id: 'TASK-01', dependsOn: ['TASK-02'] },
    { id: 'TASK-02', dependsOn: ['TASK-01'] }
  ]);
  assert.equal(result.status, 2, result.stderr);
  assert.equal(receipt.status, 'blocked');
  assert.match(receipt.assemblyError, /cycle/i);
});

test('CLI assemble reports a dependent add/add conflict without saving a candidate or receipt', t => {
  const { result, receipt, candidateExists, receiptPath } = runQueueAssembleCli(t, [
    { id: 'TASK-01', path: 'shared.txt' },
    { id: 'TASK-02', path: 'shared.txt', dependsOn: ['TASK-01'] }
  ]);
  assert.equal(result.status, 2, result.stderr);
  assert.equal(receipt.status, 'blocked');
  assert.match(receipt.assemblyError, /TASK-02 patch conflicts/);
  assert.match(receipt.assemblyError, /prerequisite changes \(TASK-01\)/);
  assert.match(receipt.assemblyError, /\nCONFLICT \(add\/add\) "shared\.txt"/);
  assert.equal(candidateExists, false);
  assert.equal(existsSync(receiptPath), false);
});

test('CLI assemble includes independent tasks with no dependencies', t => {
  const { result, receipt } = runQueueAssembleCli(t, [{ id: 'TASK-10' }]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'assembled-local');
  assert.deepEqual(receipt.includedTasks.map(task => task.id), ['TASK-10']);
  assert.deepEqual(receipt.includedTasks[0].dependsOn, []);
});


test('rejects an older QA SHA even when the commit is valid and task branches descend from it', t => {
  const { result, receipt, baseline, latestQaSha, candidateExists } = runQueueAssembleCli(
    t, [{ id: 'TASK-10' }], { advanceQaBaseline: true }
  );
  assert.equal(result.status, 1);
  assert.equal(receipt, null);
  assert.match(result.stderr, /stale QA baseline/i);
  assert.ok(result.stderr.includes(latestQaSha));
  assert.notEqual(baseline, latestQaSha);
  assert.equal(candidateExists, false);
});

test('accepts the latest successful release SHA, ignores newer verify-only runs, and retains deployed files', t => {
  const { result, receipt, baseline, candidateDeployedFile } = runQueueAssembleCli(
    t, [{ id: 'TASK-10' }], { advanceQaBaseline: true, useLatestAsInput: true }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'assembled-local');
  assert.equal(receipt.baseline, baseline);
  assert.equal(receipt.qaSourceReceipt.sourceSha, baseline);
  assert.equal(receipt.qaSourceReceipt.runNumber, 91);
  assert.equal(candidateDeployedFile, 'already deployed to QA');
});

test('applies a main-based PR delta onto the deployed QA baseline without importing unrelated main changes', t => {
  const { result, receipt, latestQaSha, candidateDeployedFile, candidateMainOnlyFile } = runQueueAssembleCli(
    t, [{ id: 'TASK-10' }], { advanceQaBaseline: true, useLatestAsInput: true, prBaseDiverged: true }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'assembled-local');
  assert.equal(receipt.baseline, latestQaSha);
  assert.equal(candidateDeployedFile, 'already deployed to QA');
  assert.equal(candidateMainOnlyFile, null);
  assert.notEqual(receipt.includedTasks[0].prMergeBase, latestQaSha);
});

test('removes a local candidate when the successful QA release baseline changes during assembly', t => {
  const { result, receipt, baseline, latestQaSha, candidateExists } = runQueueAssembleCli(
    t, [{ id: 'TASK-10' }], {
      advanceQaBaseline: true,
      qaReleaseSequence: [{ source: 'input' }, { source: 'latest', runId: 960, runNumber: 96, createdAt: '2026-11-27T10:00:00Z' }]
    }
  );
  assert.equal(result.status, 1);
  assert.equal(receipt, null);
  assert.match(result.stderr, /stale QA baseline/i);
  assert.ok(result.stderr.includes(latestQaSha));
  assert.equal(candidateExists, false);
});

test('fails closed when the newest successful QA release used workflow_dispatch without an immutable receipt', t => {
  const { result, receipt } = runQueueAssembleCli(
    t, [{ id: 'TASK-10' }], { qaReleaseEvent: 'workflow_dispatch' }
  );
  assert.equal(result.status, 1);
  assert.equal(receipt, null);
  assert.match(result.stderr, /workflow_dispatch/i);
  assert.match(result.stderr, /refusing to guess/i);
});


test('fails closed when a newer push run is an unsuccessful QA release attempt', t => {
  const { result, receipt } = runQueueAssembleCli(
    t, [{ id: 'TASK-10' }], {
      qaReleaseSequence: [{
        source: 'latest',
        newerRunOperation: 'release',
        newerRunConclusion: 'failure'
      }]
    }
  );
  assert.equal(result.status, 1);
  assert.equal(receipt, null);
  assert.match(result.stderr, /newer QA release attempt #95 did not complete successfully/i);
});


test('recognizes a rerun of an older release as the latest actual QA deployment', t => {
  const { result, receipt, baseline, candidateDeployedFile } = runQueueAssembleCli(
    t, [{ id: 'TASK-10' }], {
      advanceQaBaseline: true,
      useLatestAsInput: true,
      qaReleaseSequence: [{
        source: 'latest',
        rerunOlderRelease: true,
        updatedAt: '2026-11-26T08:44:11Z'
      }]
    }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(receipt.status, 'assembled-local');
  assert.equal(receipt.qaSourceReceipt.runNumber, 90);
  assert.equal(receipt.qaSourceReceipt.sourceSha, baseline);
  assert.equal(candidateDeployedFile, 'already deployed to QA');
});

test('CLI assemble persists an immutable candidate receipt and resumes the same SHA after a failed push', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }], {
    push: true,
    failFirstPush: true
  });
  assert.notEqual(fixture.result.status, 0);
  assert.match(fixture.result.stderr, /Create-only candidate push failed/);
  assert.ok(fixture.candidateExists);
  assert.ok(existsSync(fixture.receiptPath));
  const saved = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'));
  assert.equal(saved.version, 2);
  assert.equal(saved.baseline, fixture.baseline);
  assert.equal(saved.branch, 'integration/qa-batch-' + fixture.baseline.slice(0, 12));
  assert.equal(saved.candidate, fixture.git('rev-parse', fixture.candidateRef));
  assert.deepEqual(saved.taskIds, ['TASK-10']);
  assert.equal(saved.tasks[0].prNumber, 1);
  assert.equal(fixture.remoteSha(), null);

  const retry = fixture.runQueue(['assemble', fixture.baseline, '--push']);
  assert.equal(retry.status, 0, retry.stderr);
  const resumed = JSON.parse(retry.stdout);
  assert.equal(resumed.status, 'pushed');
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.pushStatus, 'created');
  assert.equal(resumed.candidate, saved.candidate);
  assert.equal(fixture.remoteSha(), saved.candidate);

  const idempotent = fixture.runQueue(['assemble', fixture.baseline, '--push']);
  assert.equal(idempotent.status, 0, idempotent.stderr);
  const repeated = JSON.parse(idempotent.stdout);
  assert.equal(repeated.candidate, saved.candidate);
  assert.equal(repeated.pushStatus, 'already-present');
  assert.equal(fixture.remoteSha(), saved.candidate);

  fixture.git('update-ref', '-d', fixture.candidateRef, saved.candidate);
  const remoteOnly = fixture.runQueue(['assemble', fixture.baseline, '--push']);
  assert.equal(remoteOnly.status, 0, remoteOnly.stderr);
  assert.equal(JSON.parse(remoteOnly.stdout).candidate, saved.candidate);
  assert.equal(JSON.parse(remoteOnly.stdout).status, 'pushed');
});

test('CLI recovery keeps the archive but refuses to push after loss of owner approval', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }]);
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const retry = fixture.runQueue(['assemble', fixture.baseline, '--push'], {
    MAOMAO_TEST_WITHDRAW_APPROVAL: '1'
  });
  assert.notEqual(retry.status, 0);
  assert.match(retry.stderr, /no longer matches current READY evidence/);
  assert.ok(existsSync(fixture.receiptPath));
  assert.equal(fixture.remoteSha(), null);
});

test('CLI assemble refuses to overwrite a remote candidate with a different SHA', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }]);
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const saved = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'));
  fixture.git('switch', '-qc', 'other-window', fixture.baseline);
  writeFileSync(join(fixture.cwd ?? '', 'other-window.txt'), 'other window candidate');
  fixture.git('add', 'other-window.txt');
  fixture.git('commit', '-qm', 'Other window candidate');
  const otherSha = fixture.git('rev-parse', 'HEAD');
  fixture.git('push', '--force-with-lease=refs/heads/' + saved.branch + ':',
    fixture.remotePath, otherSha + ':refs/heads/' + saved.branch);
  fixture.git('switch', '-q', 'main');

  const retry = fixture.runQueue(['assemble', fixture.baseline, '--push']);
  assert.notEqual(retry.status, 0);
  assert.match(retry.stderr, /Remote candidate branch exists at a different SHA/);
  assert.equal(fixture.remoteSha(), otherSha);
  assert.equal(fixture.git('rev-parse', fixture.candidateRef), saved.candidate);
  assert.ok(existsSync(fixture.receiptPath));
});

test('CLI assemble only invalidates a local candidate after exact coordinator confirmation', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }]);
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const saved = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'));

  const wrong = fixture.runQueue([
    'invalidate', fixture.baseline, '--confirm-candidate=' + '9'.repeat(40)
  ]);
  assert.notEqual(wrong.status, 0);
  assert.match(wrong.stderr, /Confirmation SHA does not match/);
  assert.ok(existsSync(fixture.receiptPath));
  assert.equal(fixture.git('rev-parse', fixture.candidateRef), saved.candidate);

  const invalidated = fixture.runQueue([
    'invalidate', fixture.baseline, '--confirm-candidate=' + saved.candidate
  ]);
  assert.equal(invalidated.status, 0, invalidated.stderr);
  assert.equal(JSON.parse(invalidated.stdout).status, 'invalidated-candidate');
  assert.equal(existsSync(fixture.receiptPath), false);
  assert.equal(spawnSync('git', ['show-ref', '--verify', '--quiet', fixture.candidateRef], { cwd: fixture.cwd }).status, 1);

  const reassembled = fixture.runQueue(['assemble', fixture.baseline]);
  assert.equal(reassembled.status, 0, reassembled.stderr);
  assert.equal(JSON.parse(reassembled.stdout).status, 'assembled-local');
  assert.ok(existsSync(fixture.receiptPath));
});

test('CLI invalidate refuses to delete a candidate that already exists remotely', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }]);
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const saved = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'));
  fixture.git('push', '--force-with-lease=refs/heads/' + saved.branch + ':',
    fixture.remotePath, saved.candidate + ':refs/heads/' + saved.branch);

  const invalidated = fixture.runQueue([
    'invalidate', fixture.baseline, '--confirm-candidate=' + saved.candidate
  ]);
  assert.notEqual(invalidated.status, 0);
  assert.match(invalidated.stderr, /Remote candidate exists at the confirmed SHA/);
  assert.equal(fixture.remoteSha(), saved.candidate);
  assert.equal(fixture.git('rev-parse', fixture.candidateRef), saved.candidate);
  assert.ok(existsSync(fixture.receiptPath));
});

test('archive selection ignores all copies of an authorized invalidation', () => {
  const archives = [
    { runId: 3, candidate: sha(1) },
    { runId: 2, candidate: sha(1) },
    { runId: 1, candidate: sha(2) }
  ];
  const voided = new Set([sha(1)]);
  assert.deepEqual(selectCandidateArchive(archives, voided, null), { status: 'recover', ...archives[2] });
  assert.deepEqual(selectCandidateArchive(archives.slice(0, 2), voided, null), { status: 'new' });
  assert.throws(() => selectCandidateArchive(archives, voided, null, 3), /already invalidated/);
  assert.throws(() => selectCandidateArchive(archives, voided, null, 3, sha(2)), /Confirmation SHA/);
  assert.deepEqual(selectCandidateArchive(archives, voided, null, 3, sha(1)), { status: 'recover', ...archives[0] });
});

test('archive selection recovers a unique unpublished SHA and blocks ambiguous or missing history', () => {
  const archives = [{ runId: 1, candidate: sha(1) }, { runId: 2, candidate: sha(1) }];
  const voided = new Set();
  assert.deepEqual(selectCandidateArchive(archives, voided, null), { status: 'recover', ...archives[0] });
  assert.throws(() => selectCandidateArchive([...archives, { runId: 3, candidate: sha(2) }], voided, null), /reconciled/);
  assert.throws(() => selectCandidateArchive(archives, voided, sha(2)), /reconciled/);
  assert.throws(() => selectCandidateArchive(archives, new Set([sha(1)]), sha(1)), /still has a remote/);
});

test('archive discovery deduplicates a pushed handoff only when it came from the owner workflow', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }], { push: true });
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const candidate = fixture.receipt.candidate;
  const args = ['discover-archive', fixture.baseline];
  const handoff = fixture.runQueue(args, {
    MAOMAO_TEST_HANDOFF_CANDIDATE: candidate,
    MAOMAO_TEST_HANDOFF_ACTOR: 'Bella0960'
  });
  assert.equal(handoff.status, 0, handoff.stderr);
  assert.deepEqual(JSON.parse(handoff.stdout), { status: 'handoff-exists', candidate, runId: 501 });

  const foreign = fixture.runQueue(args, {
    MAOMAO_TEST_HANDOFF_CANDIDATE: candidate,
    MAOMAO_TEST_HANDOFF_ACTOR: 'another-actor'
  });
  assert.notEqual(foreign.status, 0);
  assert.match(foreign.stderr, /cannot be reconciled/);
});

test('ready-batch workflow archives a candidate before pushing and restores it by prior run ID', () => {
  const workflow = readFileSync(new URL('../.github/workflows/engineering-ready-batch.yml', import.meta.url), 'utf8');
  const download = workflow.indexOf('actions/download-artifact@v4');
  const restore = workflow.indexOf('Restore exact candidate bundle and immutable receipt');
  const invalidate = workflow.indexOf('Invalidate exact saved candidate (explicit coordinator action)');
  const assemble = workflow.indexOf('Assemble one immutable candidate locally');
  const archive = workflow.indexOf('Archive exact candidate and receipt before pushing');
  const upload = workflow.indexOf('actions/upload-artifact@v4');
  const push = workflow.indexOf('Push the exact archived candidate (create-only)');
  const pushStep = workflow.slice(push);
  assert.ok(pushStep.includes('          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}'),
    'candidate push must receive an authenticated GitHub token');
  assert.ok(download >= 0 && download < restore);
  assert.ok(restore < invalidate && invalidate < assemble && assemble < archive && archive < upload && upload < push);
  assert.match(workflow, /resume_run_id:/);
  assert.match(workflow, /invalidate_candidate_sha:/);
  assert.ok(workflow.includes("if: inputs.invalidate_candidate_sha != ''"));
  assert.ok(workflow.includes("if: inputs.invalidate_candidate_sha == '' && steps.recovery.outputs.skip != 'true'"));
  const invalidateStep = workflow.slice(invalidate, assemble);
  assert.ok(invalidateStep.includes('          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}'),
    'candidate invalidation must use the authenticated owner-only workflow token');
  assert.ok(invalidateStep.includes('node scripts/engineering-qa-queue.mjs invalidate "$QA_BASELINE" "--confirm-candidate=$CANDIDATE_SHA" --delete-remote'),
    'invalidation must call the CLI invalidate subcommand directly; eng:batch:auto is an assemble-only alias');
  assert.ok(!invalidateStep.includes('npm run --silent eng:batch:auto'),
    'invalidation must not route through the assemble-only npm alias');
  assert.match(workflow, /--delete-remote/);
  assert.match(workflow, /actions: read/);
  assert.match(workflow, /git bundle create/);
  assert.match(workflow, /retention-days: 90/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /group: maomao-qa-batch\n\s+queue: max/);
  assert.match(workflow, /github.actor == github.repository_owner/);
  assert.match(workflow, /github.triggering_actor == github.repository_owner/);
  assert.match(workflow, /vars.MAOMAO_AUTO_BATCH == 'true'/);
  assert.ok(workflow.includes('name: maomao-qa-release-request-${{ steps.push.outputs.candidate }}'));
  assert.ok(workflow.includes('![1, 2].includes(receipt.version)'),
    'candidate recovery must accept current v2 receipts as well as legacy v1 receipts');
  assert.ok(workflow.includes('if ! result="$(npm run --silent eng:batch:auto -- "$QA_BASELINE" 2>&1)"; then'),
    'assembly failures must be captured instead of exiting before diagnostics are written');
  assert.ok(workflow.includes('Candidate assembly failed:'),
    'assembly failure details must be included in the GitHub step summary');
});

test('CLI invalidate deletes a remote candidate only with exact SHA and explicit remote-delete confirmation', async t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }]);
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const saved = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'));
  fixture.git('push', '--force-with-lease=refs/heads/' + saved.branch + ':',
    fixture.remotePath, saved.candidate + ':refs/heads/' + saved.branch);

  const invalidated = fixture.runQueue([
    'invalidate', fixture.baseline, '--confirm-candidate=' + saved.candidate, '--delete-remote'
  ]);
  assert.equal(invalidated.status, 0, invalidated.stderr);
  const result = JSON.parse(invalidated.stdout);
  assert.equal(result.status, 'invalidated-candidate');
  assert.equal(result.remoteRefDeleted, true);
  assert.equal(fixture.remoteSha(), null);
  const marker = 'refs/tags/maomao-qa-invalidated/' + fixture.baseline + '/' + saved.candidate;
  assert.equal(fixture.git('ls-remote', '--refs', fixture.remotePath, marker), saved.candidate + '\t' + marker);
  assert.equal(existsSync(fixture.receiptPath), false);
  assert.equal(spawnSync('git', ['show-ref', '--verify', '--quiet', fixture.candidateRef], { cwd: fixture.cwd }).status, 1);
  writeFileSync(fixture.receiptPath, JSON.stringify(saved));
  fixture.git('update-ref', fixture.candidateRef, saved.candidate);
  const restored = fixture.runQueue(['assemble', fixture.baseline, '--push']);
  assert.notEqual(restored.status, 0);
  assert.match(restored.stderr, /was invalidated/);
  assert.equal(fixture.remoteSha(), null);
});

test('CLI remote invalidation leaves the candidate intact when the marker transaction fails', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }], { push: true });
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const saved = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'));
  fixture.failAllPushes();

  const invalidated = fixture.runQueue([
    'invalidate', fixture.baseline, '--confirm-candidate=' + saved.candidate, '--delete-remote'
  ]);
  assert.notEqual(invalidated.status, 0);
  assert.equal(fixture.remoteSha(), saved.candidate);
  assert.ok(existsSync(fixture.receiptPath));
  assert.equal(fixture.git('ls-remote', '--refs', fixture.remotePath, 'refs/tags/maomao-qa-invalidated/*'), '');
});

test('CLI invalidate never deletes a different remote SHA even with explicit remote-delete confirmation', t => {
  const fixture = runQueueAssembleCli(t, [{ id: 'TASK-10' }]);
  assert.equal(fixture.result.status, 0, fixture.result.stderr);
  const saved = JSON.parse(readFileSync(fixture.receiptPath, 'utf8'));
  fixture.git('switch', '-qc', 'other-window', fixture.baseline);
  writeFileSync(join(fixture.cwd, 'other-window.txt'), 'other window candidate');
  fixture.git('add', 'other-window.txt');
  fixture.git('commit', '-qm', 'Other window candidate');
  const otherSha = fixture.git('rev-parse', 'HEAD');
  fixture.git('push', '--force-with-lease=refs/heads/' + saved.branch + ':',
    fixture.remotePath, otherSha + ':refs/heads/' + saved.branch);
  fixture.git('switch', '-q', 'main');

  const invalidated = fixture.runQueue([
    'invalidate', fixture.baseline, '--confirm-candidate=' + saved.candidate, '--delete-remote'
  ]);
  assert.notEqual(invalidated.status, 0);
  assert.match(invalidated.stderr, /Remote candidate ref is a different SHA/);
  assert.equal(fixture.remoteSha(), otherSha);
  assert.equal(fixture.git('rev-parse', fixture.candidateRef), saved.candidate);
  assert.ok(existsSync(fixture.receiptPath));
});

test('engineering-only test and script changes do not trigger unrelated app regression suites', () => {
  const read = name => readFileSync(new URL('../.github/workflows/' + name, import.meta.url), 'utf8');
  const tutorial = read('tutorial-regression.yml');
  const font = read('font-runtime-regression.yml');
  const chatCall = read('chat-call-regression.yml');
  const chat = read('chat-regression-contract.yml');
  const inspect = read('inspect-phone-gesture.yml');
  const perf = read('perf-gate.yml');
  const pwa = read('pwa-navigation-regression.yml');
  const section = (source, begin, end) => source.split(begin)[1].split(end)[0];
  const assertScoped = (source, workflow, selfOnPr = true) => {
    assert.equal(source.includes("package.json"), false, workflow + ' must not run on script-only package edits');
    assert.ok(source.includes("package-lock.json"), workflow + ' must still run on dependency lock changes');
    if (selfOnPr) assert.equal(source.includes(workflow), false, workflow + ' PR workflow edits must use contract tests, not app regression');
  };

  assertScoped(tutorial, 'tutorial-regression.yml', false);

  const fontPr = section(font, '  pull_request:', '  push:');
  const fontPush = section(font, '  push:', 'permissions:');
  assertScoped(fontPr, 'font-runtime-regression.yml');
  assert.ok(fontPush.includes('font-runtime-regression.yml'));

  const chatCallPr = section(chatCall, '  pull_request:', '  push:');
  const chatCallPush = section(chatCall, '  push:', 'permissions:');
  assertScoped(chatCallPr, 'chat-call-regression.yml');
  assert.ok(chatCallPush.includes('chat-call-regression.yml'));

  const chatPr = section(chat, '  pull_request:', '  workflow_dispatch:');
  const chatPush = section(chat, '  push:', '  pull_request:');
  for (const paths of [chatPr, chatPush]) {
    assert.equal(paths.includes("- 'package.json'"), false);
    assert.ok(paths.includes("- 'package-lock.json'"));
    assert.ok(paths.includes("- 'tests/**'"));
    assert.ok(paths.includes("- '!tests/engineering-*.test.mjs'"));
  }
  assert.ok(chatPush.includes('chat-regression-contract.yml'));

  const inspectPr = section(inspect, '  pull_request:', '  workflow_dispatch:');
  const inspectPush = section(inspect, '  push:', '  pull_request:');
  assertScoped(inspectPr, 'inspect-phone-gesture.yml');
  assertScoped(inspectPush, 'inspect-phone-gesture.yml', false);
  assert.ok(inspectPush.includes('inspect-phone-gesture.yml'));

  const perfPr = section(perf, '  pull_request:', '  workflow_dispatch:');
  const perfPush = section(perf, '  push:', '  pull_request:');
  assertScoped(perfPr, 'perf-gate.yml');
  assertScoped(perfPush, 'perf-gate.yml', false);
  assert.ok(perfPush.includes('perf-gate.yml'));

  const pwaPr = section(pwa, '  pull_request:', '  push:');
  const pwaPush = section(pwa, '  push:', 'permissions:');
  assertScoped(pwaPr, 'pwa-navigation-regression.yml');
  assertScoped(pwaPush, 'pwa-navigation-regression.yml', false);
  assert.ok(pwaPush.includes('pwa-navigation-regression.yml'));
});


test('candidate handoff uses actual three-way content conflicts, not path or hotspot overlap alone', () => {
  const queue = readFileSync(queueScript, 'utf8');
  assert.match(queue, /checkContentConflicts: true/);
  assert.match(queue, /contentConflictPullRequestNumbers/);
  assert.match(queue, /conflictAuditPullRequestNumbers/);
  assert.match(queue, /isActiveRegisteredConflictTask/);
  assert.match(queue, /!conflicts\.contentConflictChecksPerformed \|\| conflicts\.contentConflictCount/);
  assert.doesNotMatch(queue, /conflicts\.exactOverlapCount \|\| conflicts\.sharedHotspotCount/);
});

test('a failed chat differential or any other applicable check still blocks a batch', () => {
  const chat = { name: 'chat-regression-contract', status: 'completed', head_sha: sha(2), conclusion: 'success' };
  const applicable = { name: 'storage-identity-F4', status: 'completed', head_sha: sha(2), conclusion: 'success' };
  const evaluate = (chatCheck, otherCheck) => evaluateTaskEvidence({
    pr: pr(), manifest: manifest({ requiredChecks: [chat.name] }), ownerComments: ownerComments(),
    checkRuns: [chatCheck, otherCheck], status
  });
  assert.equal(evaluate(chat, applicable).ready, true);
  assert.equal(evaluate({ ...chat, conclusion: 'failure' }, applicable).ready, false);
  assert.equal(evaluate(chat, { ...applicable, conclusion: 'failure' }).ready, false);
});

test('branch baseline dispatch can only run the owner-only read-only probe', () => {
  const workflow = readFileSync(new URL('../.github/workflows/engineering-ready-batch.yml', import.meta.url), 'utf8');
  const [assemble, probe] = workflow.split('\n  baseline-only:\n');
  assert.ok(probe);
  assert.match(assemble, /github\.ref == 'refs\/heads\/main'/);
  assert.ok(probe.includes("github.event_name == 'workflow_dispatch' &&"));
  assert.ok(probe.includes("github.repository == 'Bella0960/q7v2k9n4x6r8' &&"));
  assert.ok(probe.includes("github.ref == 'refs/heads/fix/w01-b00-01-qa-read' &&"));
  assert.ok(probe.includes('github.actor == github.repository_owner &&'));
  assert.match(probe, /github\.triggering_actor == github\.repository_owner\n    permissions:\n      contents: read\n/);
  assert.ok(probe.includes('ref: ${{ github.sha }}'));
  assert.match(probe, /persist-credentials: false/);
  assert.deepEqual([...probe.matchAll(/^      - uses: (.+)$/gm)].map(match => match[1]),
    ['actions/checkout@v4', 'actions/setup-node@v4']);
  assert.deepEqual([...probe.matchAll(/secrets\.([A-Z_]+)/g)].map(match => match[1]), ['MAOMAO_QA_READ_TOKEN']);
  assert.deepEqual([...probe.matchAll(/^        run: (.+)$/gm)].map(match => match[1]),
    ['node scripts/engineering-qa-queue.mjs resolve-baseline']);
  assert.doesNotMatch(probe, /assemble|publish|push|invalidate|upload-artifact|download-artifact|contents: write/);
});

test('candidate invalidation receives the dedicated QA read credential without widening its scope', () => {
  const workflow = readFileSync(new URL('../.github/workflows/engineering-ready-batch.yml', import.meta.url), 'utf8');
  const step = workflow.split('      - name: Invalidate exact saved candidate (explicit coordinator action)\n')[1]?.split('\n      - name: ')[0];
  assert.ok(step);
  assert.ok(step.includes('if: inputs.invalidate_candidate_sha != \'\''));
  assert.ok(step.includes('MAOMAO_QA_READ_TOKEN: ${{ secrets.MAOMAO_QA_READ_TOKEN }}'));
  assert.ok(step.includes('GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}'));
  assert.ok(step.includes('--confirm-candidate=$CANDIDATE_SHA'));
  assert.ok(step.includes('--delete-remote'));
});

test('manual failure reconciliation requires exact owner-reviewed run, job, attempt and previous publication evidence', async t => {
  const ledger = JSON.parse(readFileSync(new URL('../docs/engineering/QA_PREDEPLOYMENT_RECONCILIATIONS.json', import.meta.url), 'utf8'));
  const r = ledger.records[0];
  const workflow = '.github/workflows/reusable-qa-request.yml';
  const releaseStep = 'Automatically select scope, validate and publish QA once';
  const owner = { login: 'Bella0960' };
  const oldToken = process.env.MAOMAO_QA_READ_TOKEN;
  process.env.MAOMAO_QA_READ_TOKEN = 'qa-test-token';
  t.after(() => {
    if (oldToken === undefined) delete process.env.MAOMAO_QA_READ_TOKEN;
    else process.env.MAOMAO_QA_READ_TOKEN = oldToken;
  });
  for (const variant of ['exact', 'unknown', 'rerun', 'wrong-job', 'artifact', 'prior-mismatch', 'active', 'successful-manual']) {
    const run = {
      id: variant === 'unknown' ? r.runId + 1 : r.runId, run_number: r.runNumber,
      run_attempt: variant === 'rerun' ? 2 : 1, head_sha: r.runHeadSha,
      path: workflow, head_branch: 'main', event: 'workflow_dispatch',
      status: variant === 'active' ? 'in_progress' : 'completed',
      conclusion: variant === 'successful-manual' ? 'success' : 'failure',
      actor: owner, triggering_actor: owner, updated_at: '2026-12-03T17:58:32Z'
    };
    const prior = {
      id: r.priorRunId, run_number: 111, run_attempt: 1, head_sha: 'a'.repeat(40),
      path: workflow, head_branch: 'main', event: 'push', status: 'completed',
      conclusion: 'success', updated_at: '2026-11-29T16:54:24Z'
    };
    const job = {
      id: variant === 'wrong-job' ? r.jobId + 1 : r.jobId, run_id: run.id,
      run_attempt: run.run_attempt, head_sha: run.head_sha, status: 'completed',
      conclusion: run.conclusion, name: 'QA request ' + r.candidateSha,
      steps: [
        { name: releaseStep, status: 'completed', conclusion: run.conclusion },
        { name: 'Write public scheduled publication receipt', conclusion: 'skipped' },
        { name: 'Archive public scheduled publication receipt', conclusion: 'skipped' }
      ]
    };
    const mock = t.mock.method(globalThis, 'fetch', async (input, options) => {
      assert.equal(options.headers.authorization, 'Bearer qa-test-token');
      const url = new URL(input);
      const json = data => new Response(JSON.stringify(data), { status: 200 });
      if (url.pathname.endsWith('/workflows/428897690/runs')) return json({workflow_runs:[prior, run]});
      if (url.pathname.endsWith('/runs/' + run.id + '/jobs')) return json({jobs:[job]});
      if (url.pathname.endsWith('/runs/' + run.id + '/artifacts')) return json({artifacts:variant === 'artifact' ? [{id:1}] : []});
      if (url.pathname.endsWith('/contents/.github/qa-release-request.json')) return json({encoding:'base64',
        content:Buffer.from(JSON.stringify({operation:'release',confirmation:'qa-only',candidate:variant === 'prior-mismatch' ? 'b'.repeat(40) : r.priorSourceSha})).toString('base64')});
      if (url.pathname.endsWith('/runs/' + prior.id + '/jobs')) return json({jobs:[{steps:[{name:releaseStep,conclusion:'success'}]}]});
      throw Error('Unexpected fixture request');
    });
    try {
      if (variant === 'exact') {
        const receipt = await getLatestSuccessfulQaReleaseReceipt();
        assert.equal(receipt.runId, r.priorRunId);
        assert.equal(receipt.sourceSha, r.priorSourceSha);
      } else {
        await assert.rejects(getLatestSuccessfulQaReleaseReceipt(), /uncertain|reconciliation|artifacts|still active|workflow_dispatch/i, variant);
      }
    } finally { mock.mock.restore(); }
  }
});

test('exact reviewed immutable preflight failure cannot conceal any possible deployment', async t => {
  const ledger = JSON.parse(readFileSync(new URL('../docs/engineering/QA_PREDEPLOYMENT_RECONCILIATIONS.json', import.meta.url), 'utf8'));
  const r = ledger.records.find(item => item.failureStage === 'immutable-request-preflight');
  const later = ledger.records.find(item => item.runNumber === 159);
  assert.ok(r && later);
  const workflow = '.github/workflows/reusable-qa-request.yml';
  const releaseStep = 'Automatically select scope, validate and publish QA once';
  const owner = { login: 'Bella0960' };
  const oldToken = process.env.MAOMAO_QA_READ_TOKEN;
  process.env.MAOMAO_QA_READ_TOKEN = 'qa-test-token';
  t.after(() => {
    if (oldToken === undefined) delete process.env.MAOMAO_QA_READ_TOKEN;
    else process.env.MAOMAO_QA_READ_TOKEN = oldToken;
  });
  for (const variant of ['exact', 'unknown', 'rerun', 'wrong-actor', 'wrong-head',
    'wrong-job', 'extra-job', 'missing-job', 'request-ran', 'step-changed', 'artifact', 'prior-mismatch']) {
    const makeRun = (rec, date) => ({
      id: rec.runId, run_number: rec.runNumber, run_attempt: 1, head_sha: rec.runHeadSha,
      path: workflow, head_branch: 'main', event: 'workflow_dispatch',
      status: 'completed', conclusion: 'failure', actor: owner, triggering_actor: owner, updated_at: date
    });
    const run = makeRun(r, '2026-12-08T22:58:00Z');
    const second = makeRun(later, '2026-12-08T23:02:00Z');
    const prior = { ...makeRun(r, '2026-12-06T22:53:00Z'), id: r.priorRunId,
      run_number: 152, event: 'push', conclusion: 'success' };
    if (variant === 'unknown') run.id += 1;
    if (variant === 'rerun') run.run_attempt = 2;
    if (variant === 'wrong-actor') run.triggering_actor = { login: 'other' };
    if (variant === 'wrong-head') run.head_sha = sha(8);
    const meta = item => ({ run_id: item.id, run_attempt: item.run_attempt,
      head_sha: item.head_sha, status: 'completed' });
    const jobs = [{ ...meta(run), id: r.jobId, name: 'preflight', conclusion: 'failure', steps: [
      { name: 'Validate immutable request', status: 'completed', conclusion: 'failure' },
      { name: 'Pull exact candidate from successful source handoff', status: 'completed', conclusion: 'skipped' }
    ] }, ...r.skippedJobs.map(job => ({ ...meta(run), ...job, conclusion: 'skipped', steps: [] }))];
    if (variant === 'wrong-job') jobs[0].id += 1;
    if (variant === 'extra-job') jobs.push({ ...jobs[1], id: 42 });
    if (variant === 'missing-job') jobs.pop();
    if (variant === 'request-ran') { jobs[2].conclusion = 'success'; jobs[2].steps.push({name:releaseStep,conclusion:'success'}); }
    if (variant === 'step-changed') jobs[0].steps[0].conclusion = 'success';
    const secondJob = { ...meta(second), id: later.jobId, name: 'QA request ' + later.candidateSha,
      conclusion: 'failure', steps: [
        { name: releaseStep, status: 'completed', conclusion: 'failure' },
        { name: 'Write public scheduled publication receipt', conclusion: 'skipped' },
        { name: 'Archive public scheduled publication receipt', conclusion: 'skipped' }
      ] };
    const mock = t.mock.method(globalThis, 'fetch', async input => {
      const url = new URL(input);
      const json = data => new Response(JSON.stringify(data), { status: 200 });
      if (url.pathname.endsWith('/workflows/428897690/runs')) return json({workflow_runs:[prior, run, second]});
      if (url.pathname.endsWith('/runs/' + run.id + '/jobs')) return json({jobs});
      if (url.pathname.endsWith('/runs/' + second.id + '/jobs')) return json({jobs:[secondJob]});
      if (url.pathname.endsWith('/runs/' + run.id + '/artifacts')) return json({artifacts:variant === 'artifact' ? [{id:1}] : []});
      if (url.pathname.endsWith('/runs/' + second.id + '/artifacts')) return json({artifacts:[]});
      if (url.pathname.endsWith('/contents/.github/qa-release-request.json')) return json({encoding:'base64',
        content:Buffer.from(JSON.stringify({operation:'release',confirmation:'qa-only',candidate:variant === 'prior-mismatch' ? sha(8) : r.priorSourceSha})).toString('base64')});
      if (url.pathname.endsWith('/runs/' + prior.id + '/jobs')) return json({jobs:[{steps:[{name:releaseStep,conclusion:'success'}]}]});
      throw Error('Unexpected fixture request');
    });
    try {
      if (variant === 'exact') {
        const receipt = await getLatestSuccessfulQaReleaseReceipt();
        assert.equal(receipt.runId, r.priorRunId);
        assert.equal(receipt.sourceSha, r.priorSourceSha);
      } else await assert.rejects(getLatestSuccessfulQaReleaseReceipt(), /reconciliation|artifacts|uncertain|Cannot determine|different from the exact/i, variant);
    } finally { mock.mock.restore(); }
  }
});

test('push failure reconciliation binds the immutable request and exact predecessor, but never a possible deployment', async t => {
  const ledger = JSON.parse(readFileSync(new URL('../docs/engineering/QA_PREDEPLOYMENT_RECONCILIATIONS.json', import.meta.url), 'utf8'));
  const releaseStep = 'Automatically select scope, validate and publish QA once';
  const owner = { login: 'Bella0960' };
  const oldToken = process.env.MAOMAO_QA_READ_TOKEN;
  process.env.MAOMAO_QA_READ_TOKEN = 'qa-test-token';
  t.after(() => {
    if (oldToken === undefined) delete process.env.MAOMAO_QA_READ_TOKEN;
    else process.env.MAOMAO_QA_READ_TOKEN = oldToken;
  });

  async function runCase(record, variant = 'exact') {
    const priorSource = variant === 'prior-mismatch' ? sha(9) : record.priorSourceSha;
    const run = {
      id: variant === 'unknown' ? record.runId + 1 : record.runId,
      run_number: record.runNumber,
      run_attempt: variant === 'rerun' ? 2 : 1,
      head_sha: variant === 'wrong-head' ? sha(8) : record.runHeadSha,
      path: '.github/workflows/reusable-qa-request.yml', head_branch: 'main',
      event: variant === 'wrong-event' ? 'workflow_dispatch' : 'push',
      status: variant === 'active' ? 'in_progress' : 'completed',
      conclusion: variant === 'successful-push' ? 'success' : 'failure',
      actor: owner, triggering_actor: owner, updated_at: '2026-12-04T18:58:17Z'
    };
    const prior = {
      id: record.priorRunId, run_number: 120, run_attempt: 1, head_sha: sha(7),
      path: run.path, head_branch: 'main', event: 'push', status: 'completed',
      conclusion: 'success', updated_at: '2026-12-03T21:19:20Z'
    };
    const job = {
      id: variant === 'wrong-job' ? record.jobId + 1 : record.jobId,
      run_id: run.id, run_attempt: run.run_attempt, head_sha: run.head_sha,
      status: 'completed', conclusion: run.conclusion,
      name: 'QA request ' + record.candidateSha,
      steps: [
        { name: releaseStep, status: 'completed', conclusion: run.conclusion },
        { name: 'Write public scheduled publication receipt', conclusion: 'skipped' },
        { name: 'Archive public scheduled publication receipt', conclusion: 'skipped' }
      ]
    };
    const request = {
      operation: 'release',
      confirmation: 'qa-only',
      candidate: variant === 'request-candidate' ? sha(6) : record.candidateSha,
      ...(variant === 'request-extra' ? { unexpected: true } : {})
    };
    const mock = t.mock.method(globalThis, 'fetch', async (input, options) => {
      assert.equal(options.headers.authorization, 'Bearer qa-test-token');
      const url = new URL(input);
      const json = data => new Response(JSON.stringify(data), { status: 200 });
      if (url.pathname.endsWith('/workflows/428897690/runs')) return json({ workflow_runs: [run, prior] });
      if (url.pathname.endsWith('/runs/' + run.id + '/jobs')) return json({ jobs: [job] });
      if (url.pathname.endsWith('/runs/' + prior.id + '/jobs')) {
        return json({ jobs: [{ steps: [{ name: releaseStep, conclusion: 'success' }] }] });
      }
      if (url.pathname.endsWith('/runs/' + run.id + '/artifacts')) {
        return json({ artifacts: variant === 'artifact' ? [{ id: 1 }] : [] });
      }
      if (url.pathname.endsWith('/contents/.github/qa-release-request.json')) {
        const body = url.searchParams.get('ref') === prior.head_sha
          ? { operation: 'release', confirmation: 'qa-only', candidate: priorSource }
          : request;
        return json({ encoding: 'base64', content: Buffer.from(JSON.stringify(body)).toString('base64') });
      }
      throw Error('Unexpected fixture request: ' + url.pathname);
    });
    try {
      return await getLatestSuccessfulQaReleaseReceipt();
    } finally {
      mock.mock.restore();
    }
  }

  for (const runNumber of [125, 127]) {
    const record = ledger.records.find(item => item.runNumber === runNumber);
    assert.ok(record, 'missing exact fixture for QA #' + runNumber);
    const receipt = await runCase(record);
    assert.equal(receipt.runId, record.priorRunId);
    assert.equal(receipt.sourceSha, record.priorSourceSha);
  }

  const record = ledger.records.find(item => item.runNumber === 127);
  for (const variant of ['unknown', 'request-candidate', 'request-extra',
    'rerun', 'wrong-head', 'wrong-event', 'wrong-job', 'artifact', 'prior-mismatch', 'active']) {
    await assert.rejects(runCase(record, variant),
      /uncertain|reconciliation|artifacts|still active|invalid immutable request|different from the exact/i, variant);
  }

  const success = await runCase(record, 'successful-push');
  assert.equal(success.sourceSha, record.candidateSha,
    'a genuinely successful newer release must become the baseline instead of being reconciled away');
});

test('exact specialized account, migration and device checks are registrable and still require success', () => {
  const requiredChecks = ['chat-regression-contract', 'tutorial-contract', 'perf-gate',
    'account-identity-workerd', 'account-release-preflight', 'migration-workerd', 'inspect-phone'];
  const registered = parseTaskManifest(renderTaskManifest(manifest({ requiredChecks })));
  assert.deepEqual(registered.requiredChecks, requiredChecks);
  for (const invalid of ['account-identity-workerd-unknown', 'account-release-preflight-extra',
    'migration-workerd-other', 'inspect-phone-preview', 'Deploy Preview']) {
    assert.throws(() => renderTaskManifest(manifest({ requiredChecks: [invalid] })), /exact GitHub/);
  }
  const runs = requiredChecks.map(name => ({name, head_sha: sha(2), status: 'completed',
    conclusion: 'success', started_at: '2026-12-03T19:00:00Z'}));
  const evaluate = checks => evaluateTaskEvidence({
    pr: pr(), manifest: registered, reviews: [], ownerComments: ownerComments(), checkRuns: checks, status
  });
  assert.equal(evaluate(runs).ready, true);
  for (const name of requiredChecks) {
    assert.equal(evaluate(runs.filter(run => run.name !== name)).ready, false, name);
    for (const conclusion of ['failure', 'skipped', 'neutral']) {
      assert.equal(evaluate(runs.map(run => run.name === name ? {...run, conclusion} : run)).ready, false, name);
    }
  }
});

test('adaptive browser reconciliation requires explicit reviewed pre-upload stage evidence', () => {
  const record = {
    failureStage: 'adaptive-browser-test',
    sealedStages: ['preflight', 'regression'],
    browserFailure: {phase: 392, category: 'timeout'}
  };
  assert.equal(isReviewedPredeploymentStage(record, 'workflow_dispatch'), true);
  for (const bad of [
    {...record, failureStage: 'post-test-safety-gate'},
    {...record, sealedStages: ['preflight', 'regression', 'upload']},
    {...record, sealedStages: ['regression', 'preflight']},
    {...record, sealedStages: undefined},
    {...record, browserFailure: undefined},
    {...record, browserFailure: {phase: '392', category: 'timeout'}},
    {...record, browserFailure: {phase: -1, category: 'timeout'}},
    {...record, browserFailure: {phase: 10000, category: 'timeout'}},
    {...record, browserFailure: {phase: 392, category: 'unknown'}},
    {...record, browserFailure: {phase: 392, category: 'timeout', uploaded: true}}
  ]) assert.equal(isReviewedPredeploymentStage(bad, 'workflow_dispatch'), false);
  assert.equal(isReviewedPredeploymentStage(record, 'push'), false);
  assert.equal(isReviewedPredeploymentStage(record, 'schedule'), false);
  assert.equal(isReviewedPredeploymentStage({failureStage:'gate-10-of-51-tests'}, 'push'), true);
  assert.equal(isReviewedPredeploymentStage({failureStage:'initial-safety-gate'}, 'workflow_dispatch'), true);
});
