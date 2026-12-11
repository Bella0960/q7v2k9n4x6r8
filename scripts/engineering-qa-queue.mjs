#!/usr/bin/env node
// Shared PR-backed task registry and create-only QA batch handoff.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findDeployedTask, NO_CHANGES_EXIT } from './engineering-qa-batch.mjs';
import { runConflictAudit } from './engineering-pr-conflicts.mjs';

const API = 'https://api.github.com';
const DEFAULT_REPO = 'Bella0960/q7v2k9n4x6r8';
const QA_REPOSITORY = 'Bella0960/web-runtime-lab';
const QA_WORKFLOW_FILE = 'reusable-qa-request.yml';
const QA_WORKFLOW_ID = 428897690;
const QA_WORKFLOW_PATH = '.github/workflows/' + QA_WORKFLOW_FILE;
const QA_REQUEST_PATH = '.github/qa-release-request.json';
const QA_LIVE_RECEIPT = 'https://preview.mao520.com/qa-build-receipt.json';
const QA_RELEASE_STEP = 'Automatically select scope, validate and publish QA once';
const SHA = /^[0-9a-f]{40}$/;
const TASK_ID = /^[A-Z][A-Z0-9-]{1,63}$/;
const RISK = /^F[1-4]$/;
const CHECK_NAME = /(test|build|verify|gate|regression|browser|contract|tools?)/i;
// Exact existing CI job names that enforce specialized regression contracts.
const SPECIALIZED_CHECK_NAMES = new Set(['account-identity-workerd', 'account-release-preflight', 'migration-workerd', 'inspect-phone', 'chat-foundation', 'chat-bottom-ui']);
const OWNER_APPROVAL_MARKER = /<!--\s*MAOMAO_OWNER_APPROVAL_V1\s*([\s\S]*?)-->/g;
const PRODUCTION_WORKER_CHECK = 'Workers Builds: mao';
const PRODUCTION_WORKER_BRANCH = '__maomao_release_after_checkpoint_only__';
const MARKER = /<!--\s*MAOMAO_TASK_V1\s*([\s\S]*?)-->/g;
const TASK_MARKER_PRESENT = /<!--\s*MAOMAO_TASK_V1\b/;
const BATCH_SCRIPT = new URL('./engineering-qa-batch.mjs', import.meta.url);

function clean(value, max = 220) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max);
}
function fail(message) { throw new Error(clean(message, 1200)); }

function validateManifest(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      value.version !== 1 || !TASK_ID.test(value.id ?? '') ||
      !['submitted', 'ready'].includes(value.status) ||
      !SHA.test(value.base ?? '') || !SHA.test(value.head ?? '') ||
      !RISK.test(value.risk ?? '') ||
      !Array.isArray(value.requiredChecks) || value.requiredChecks.length < 1 ||
      value.requiredChecks.length > 20 ||
      (value.dependsOn != null && !Array.isArray(value.dependsOn))) {
    fail('Invalid MAOMAO task manifest. Expected version 1, task ID, submitted status, full base/head SHAs, F1-F4 risk, and required check names.');
  }
  const checks = [...new Set(value.requiredChecks.map(x => clean(x, 120)))];
  if (checks.length !== value.requiredChecks.length ||
      checks.some(x => !x || (!CHECK_NAME.test(x) && !SPECIALIZED_CHECK_NAMES.has(x)))) {
    fail('Every required check must be a unique, exact GitHub test/build/verify/browser check name.');
  }
  const dependencies = value.dependsOn ?? [];
  if (dependencies.length > 30 || dependencies.some(id => !TASK_ID.test(id) || id === value.id) ||
      new Set(dependencies).size !== dependencies.length) {
    fail('Task dependencies must be unique, valid Task IDs and cannot include the task itself.');
  }
  return {
    version: 1,
    id: value.id,
    status: value.status,
    base: value.base,
    head: value.head,
    risk: value.risk,
    requiredChecks: checks,
    dependsOn: [...new Set(value.dependsOn ?? [])]
  };
}

export function parseTaskManifest(body) {
  const matches = [...String(body ?? '').matchAll(new RegExp(MARKER.source, 'g'))];
  if (!matches.length) return null;
  if (matches.length !== 1) fail('PR must contain exactly one MAOMAO_TASK_V1 block.');
  let value;
  try { value = JSON.parse(matches[0][1].trim()); }
  catch { fail('PR MAOMAO_TASK_V1 block is not valid JSON.'); }
  return validateManifest(value);
}

export function renderTaskManifest(value) {
  const manifest = validateManifest(value);
  return '<!-- MAOMAO_TASK_V1\n' + JSON.stringify(manifest, null, 2) + '\n-->';
}

export function replaceTaskManifest(body, value) {
  const source = String(body ?? '');
  const matches = [...source.matchAll(new RegExp(MARKER.source, 'g'))];
  if (matches.length > 1) fail('PR contains duplicate MAOMAO_TASK_V1 blocks; repair it before registration.');
  const block = renderTaskManifest(value);
  if (!matches.length) return source.trimEnd() + '\n\n' + block + '\n';
  const match = matches[0];
  return source.slice(0, match.index) + block + source.slice(match.index + match[0].length);
}

export function pathSetFromPrFiles(files) {
  if (!Array.isArray(files)) fail('GitHub PR files response is invalid.');
  const paths = new Set();
  for (const file of files) {
    for (const raw of [file?.filename, file?.previous_filename]) {
      if (raw == null) continue;
      if (typeof raw !== 'string' || !raw || raw.startsWith('/') ||
          raw.split('/').some(part => !part || part === '.' || part === '..') ||
          raw.includes('\0')) fail('GitHub PR file list contains an unsafe path.');
      paths.add(raw);
    }
  }
  return [...paths].sort();
}

function latestReviews(reviews) {
  const latest = new Map();
  for (const review of reviews) {
    const login = review?.user?.login;
    if (typeof login !== 'string' || !login) continue;
    const old = latest.get(login);
    const time = Date.parse(review.submitted_at ?? '') || 0;
    const oldTime = Date.parse(old?.submitted_at ?? '') || 0;
    if (!old || time >= oldTime) latest.set(login, review);
  }
  return [...latest.values()];
}

function latestOwnerApproval(comments, ownerLogin, taskId) {
  const approvals = [];
  for (const comment of comments) {
    if (comment?.user?.login !== ownerLogin) continue;
    const matches = [...String(comment.body ?? '').matchAll(new RegExp(OWNER_APPROVAL_MARKER.source, 'g'))];
    if (!matches.length) continue;
    const createdAt = Date.parse(comment.created_at ?? '') || 0;
    if (matches.length !== 1) {
      approvals.push({ valid: false, createdAt, reason: 'owner approval comment contains duplicate markers' });
      continue;
    }
    let value;
    try { value = JSON.parse(matches[0][1].trim()); }
    catch {
      approvals.push({ valid: false, createdAt, reason: 'owner approval comment contains invalid JSON' });
      continue;
    }
    if (value?.taskId !== taskId) continue;
    const valid = value.version === 1 &&
      SHA.test(value.head ?? '') &&
      ['approve', 'revoke'].includes(value.decision);
    approvals.push({ valid, value, createdAt, reason: valid ? '' : 'owner approval payload is incomplete or invalid' });
  }
  approvals.sort((a, b) => a.createdAt - b.createdAt);
  return approvals.at(-1) ?? null;
}

export function isActiveRegisteredConflictTask({ pr, ownerComments = [], repository = DEFAULT_REPO } = {}) {
  if (pr?.state !== 'open' || pr?.draft === true ||
      !TASK_MARKER_PRESENT.test(String(pr.body ?? ''))) return false;
  let manifest;
  try { manifest = parseTaskManifest(pr.body); }
  catch {
    // A malformed task marker cannot be treated as an unregistered, harmless PR.
    // Keep it in the hard-audit scope so the candidate audit fails closed on real overlap.
    return true;
  }
  if (!manifest || !SHA.test(pr?.head?.sha ?? '') || manifest.head !== pr.head.sha) return false;
  const ownerLogin = String(repository).split('/')[0];
  const approval = latestOwnerApproval(ownerComments, ownerLogin, manifest.id);
  return Boolean(approval?.valid && approval.value?.decision === 'approve' &&
    approval.value?.head === pr.head.sha);
}

function isOutOfScopeProductionWorkerCheck(run, pr) {
  return run?.name === PRODUCTION_WORKER_CHECK &&
    String(run?.details_url ?? '').includes('/workers/services/view/mao/production/builds/') &&
    pr?.head?.ref !== PRODUCTION_WORKER_BRANCH;
}

function latestBy(items, key, timeKey) {
  const latest = new Map();
  for (const item of items) {
    const name = item?.[key];
    if (typeof name !== 'string' || !name) continue;
    const old = latest.get(name);
    const time = Date.parse(item?.[timeKey] ?? '') || 0;
    const oldTime = Date.parse(old?.[timeKey] ?? '') || 0;
    if (!old || time >= oldTime) latest.set(name, item);
  }
  return latest;
}

export function evaluateTaskEvidence({ pr, manifest, reviews = [], ownerComments = [], checkRuns = [], status = { state: 'pending', statuses: [] }, repository = DEFAULT_REPO }) {
  const reasons = [];
  if (pr?.state !== 'open') reasons.push('PR is not open');
  if (pr?.draft) reasons.push('PR is still draft');
  if (pr?.base?.ref !== 'main' && !/^(integration|qa)\//.test(pr?.base?.ref ?? '')) reasons.push('PR base must be main or an approved integration/qa branch');
  if (pr?.head?.repo?.full_name !== repository || pr?.base?.repo?.full_name !== repository) {
    reasons.push('PR head/base must both belong to the source repository');
  }
  if (pr?.head?.sha !== manifest?.head) reasons.push('registered head SHA is stale');
  if (pr?.merge_base_sha !== manifest?.base) reasons.push('registered PR merge-base SHA is stale or does not match the current PR merge base');
  if (!manifest || !['submitted', 'ready'].includes(manifest.status)) reasons.push('task is not submitted');
  const statusContexts = Array.isArray(status?.statuses) ? status.statuses : [];
  if (statusContexts.length && status?.state !== 'success') {
    reasons.push('combined commit status is ' + clean(status?.state ?? 'missing'));
  } else if (!statusContexts.length && !['pending', 'success'].includes(status?.state)) {
    reasons.push('combined commit status is ' + clean(status?.state ?? 'missing'));
  }

  const currentReviews = latestReviews(reviews).filter(review =>
    review.commit_id === pr?.head?.sha && review.user?.login !== pr?.user?.login);
  if (currentReviews.some(review => review.state === 'CHANGES_REQUESTED')) {
    reasons.push('a current-head reviewer requested changes');
  }
  const ownerLogin = String(repository).split('/')[0];
  const ownerApproval = latestOwnerApproval(ownerComments, ownerLogin, manifest?.id);
  if (!ownerApproval || !ownerApproval.valid || ownerApproval.value?.decision !== 'approve' ||
      ownerApproval.value?.head !== pr?.head?.sha) {
    reasons.push(ownerApproval?.value?.decision === 'revoke'
      ? 'repository owner revoked approval for this task head'
      : 'missing repository-owner approval for the exact current PR head');
  }

  const currentChecks = checkRuns.filter(run =>
    (!run?.head_sha || run.head_sha === pr?.head?.sha) && !isOutOfScopeProductionWorkerCheck(run, pr));
  const latestChecks = latestBy(currentChecks, 'name', 'started_at');
  for (const run of latestChecks.values()) {
    if (run?.status !== 'completed') {
      reasons.push('check is not complete: ' + clean(run?.name ?? 'unnamed check'));
    } else if (!['success', 'neutral', 'skipped'].includes(run?.conclusion)) {
      reasons.push('check did not pass: ' + clean(run?.name ?? 'unnamed check') + ' (' + clean(run?.conclusion) + ')');
    }
  }

  const latestStatuses = latestBy(statusContexts, 'context', 'updated_at');
  for (const context of latestStatuses.values()) {
    if (context?.state !== 'success') {
      reasons.push('commit status is not successful: ' + clean(context?.context ?? 'unnamed status'));
    }
  }

  for (const required of manifest?.requiredChecks ?? []) {
    const check = latestChecks.get(required);
    const context = latestStatuses.get(required);
    const passed = (check?.status === 'completed' && check?.conclusion === 'success') ||
      context?.state === 'success';
    if (!passed) reasons.push('required check missing or not successful: ' + required);
  }
  return { ready: reasons.length === 0, reasons: [...new Set(reasons)] };
}

function git(args, context = 'Git operation', allowFailure = false) {
  const result = spawnSync('git', args, {
    encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  });
  if (result.status !== 0 || result.error) {
    if (allowFailure) return { ok: false, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
    const detail = [result.stderr, result.error?.message].filter(Boolean).join('\n');
    fail(context + ' failed (Git exit ' + (result.status ?? 'unknown') + '). ' + detail);
  }
  return { ok: true, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}
function gitText(args, context) { return git(args, context).stdout.trim(); }
function ensureCommit(sha, label) {
  if (!SHA.test(sha)) fail(label + ' is not a full 40-character SHA.');
  let check = git(['cat-file', '-e', sha + '^{commit}'], label + ' lookup', true);
  if (!check.ok) {
    git(['fetch', '--quiet', '--no-tags', 'origin', sha], label + ' fetch');
    check = git(['cat-file', '-e', sha + '^{commit}'], label + ' verification', true);
  }
  if (!check.ok) fail(label + ' is not available as a commit after fetch.');
}
function isAncestor(base, head, label) {
  const result = git(['merge-base', '--is-ancestor', base, head], label, true);
  if (!result.ok) fail(label + ': base is not an ancestor of head.');
}
function gitChangedPaths(base, head) {
  return git(['--literal-pathspecs', 'diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', base, head, '--'],
    'Task path comparison').stdout.split('\0').filter(Boolean).sort();
}
function equalPaths(a, b) {
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
}

const QA_READ_PREFIX = '/repos/' + QA_REPOSITORY + '/';
const QA_PAGE = 'per_page=100&page=(?:[1-9]|[12][0-9]|30)';
const QA_READ_PATHS = [
  new RegExp('^actions/workflows/' + QA_WORKFLOW_ID + '/runs[?]branch=main&' + QA_PAGE + '$'),
  new RegExp('^actions/runs/[1-9][0-9]*/jobs[?](?:filter=all&)?' + QA_PAGE + '$'),
  new RegExp('^actions/runs/[1-9][0-9]*/artifacts[?]' + QA_PAGE + '$'),
  /^contents\/\.github\/qa-release-request\.json[?]ref=[0-9a-f]{40}$/
];

export async function readQaApi(path, { method = 'GET', body } = {}) {
  if (method !== 'GET' || body !== undefined) fail('QA API access is read-only.');
  if (typeof path !== 'string' || /[\x00-\x20\x7f]/.test(path) ||
      !path.startsWith(QA_READ_PREFIX) ||
      !QA_READ_PATHS.some(pattern => pattern.test(path.slice(QA_READ_PREFIX.length)))) {
    fail('QA read attempted outside the fixed read-only API allowlist.');
  }
  const token = process.env.MAOMAO_QA_READ_TOKEN?.trim();
  if (!token) fail('Missing MAOMAO_QA_READ_TOKEN for authenticated QA repository reads.');

  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetch(API + path, {
        method,
        headers: { accept: 'application/vnd.github+json', authorization: 'Bearer ' + token },
        redirect: 'error',
        signal: AbortSignal.timeout(10000)
      });
    } catch {
      fail('QA GitHub read failed for ' + path + '.');
    }

    if (response.ok) {
      try { return await response.json(); }
      catch { fail('QA GitHub read returned invalid JSON for ' + path + '.'); }
    }

    const retryAfter = response.headers.get('retry-after');
    const reset = response.headers.get('x-ratelimit-reset');
    const quota = response.headers.get('x-ratelimit-remaining') === '0';
    const limited = response.status === 429 || (response.status === 403 && (quota || retryAfter !== null));
    if (!limited) {
      fail('QA GitHub read HTTP ' + response.status + ' for ' + path + '; check QA Actions and Contents read permissions.');
    }
    const retryMs = retryAfter === null ? 0 : /^\d+$/.test(retryAfter)
      ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
    const resetMs = quota && reset !== null ? Number(reset) * 1000 - Date.now() : 0;
    const delay = Math.max(250 * 2 ** attempt, retryMs, resetMs);
    if (attempt === 2 || !Number.isFinite(delay) || delay > 2000) {
      fail('QA GitHub read HTTP ' + response.status + ' for ' + path + '; rate-limit retry budget exhausted.');
    }
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

async function api(path, { method = 'GET', body, qaRead = false } = {}) {
  if (qaRead) return readQaApi(path, { method, body });
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) fail('Set GH_TOKEN or run inside GitHub Actions with GITHUB_TOKEN; the queue fails closed without authenticated API access.');
  const response = await fetch(API + path, {
    method,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: 'Bearer ' + token,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'maomao-ready-task-registry',
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(25000)
  });
  const raw = await response.text();
  let data = {};
  try { data = raw ? JSON.parse(raw) : {}; }
  catch { fail('GitHub API returned invalid JSON for ' + path); }
  if (!response.ok) {
    const quota = response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0';
    fail('GitHub API ' + response.status + ' for ' + path + ': ' +
      (quota ? 'rate limit exhausted; use the authenticated repository workflow.' : clean(data.message ?? raw)));
  }
  return data;
}

async function pagedArray(path, key = null, limit = 3000, options = {}) {
  const output = [];
  for (let page = 1; page <= Math.ceil(limit / 100); page++) {
    const separator = path.includes('?') ? '&' : '?';
    const data = await api(path + separator + 'per_page=100&page=' + page, options);
    const items = key ? data?.[key] : data;
    if (!Array.isArray(items)) fail('GitHub API returned an invalid paginated list for ' + path);
    output.push(...items);
    if (output.length > limit) fail('GitHub API result exceeded the safe pagination limit for ' + path);
    if (items.length < 100) return output;
  }
  fail('GitHub API pagination limit reached; refusing an incomplete task scan.');
}

async function getOpenPrs(repository) {
  return pagedArray('/repos/' + repository + '/pulls?state=open');
}
async function getPrFiles(repository, number) {
  const files = await pagedArray('/repos/' + repository + '/pulls/' + number + '/files');
  if (files.length >= 3000) fail('PR #' + number + ' reached GitHub’s 3,000-file API cap; ownership is incomplete.');
  return files;
}
async function getCheckRuns(repository, sha) {
  return pagedArray('/repos/' + repository + '/commits/' + sha + '/check-runs', 'check_runs');
}
async function fetchPrEvidence(repository, pr) {
  const [reviews, ownerComments, checkRuns, status, files] = await Promise.all([
    pagedArray('/repos/' + repository + '/pulls/' + pr.number + '/reviews'),
    pagedArray('/repos/' + repository + '/issues/' + pr.number + '/comments'),
    getCheckRuns(repository, pr.head.sha),
    api('/repos/' + repository + '/commits/' + pr.head.sha + '/status'),
    getPrFiles(repository, pr.number)
  ]);
  if (!Array.isArray(status?.statuses) || status.total_count > status.statuses.length) {
    fail('PR #' + pr.number + ' commit-status list is incomplete.');
  }
  return { reviews, ownerComments, checkRuns, status, files };
}


async function readQaRequestAtRun(run) {
  const response = await api(
    '/repos/' + QA_REPOSITORY + '/contents/' + QA_REQUEST_PATH + '?ref=' + encodeURIComponent(run.head_sha),
    { qaRead: true }
  );
  if (response?.encoding !== 'base64' || typeof response.content !== 'string') {
    fail('QA run #' + run.run_number + ' has no readable immutable request-file receipt.');
  }
  try {
    return JSON.parse(Buffer.from(response.content.replace(/\s/g, ''), 'base64').toString('utf8'));
  } catch {
    fail('QA run #' + run.run_number + ' has an invalid immutable request-file receipt.');
  }
}

async function qaRunJobs(run) {
  return pagedArray(
    '/repos/' + QA_REPOSITORY + '/actions/runs/' + run.id + '/jobs',
    'jobs',
    3000,
    { qaRead: true }
  );
}

async function readScheduledQaRelease(run) {
  const jobs = await pagedArray('/repos/' + QA_REPOSITORY + '/actions/runs/' + run.id + '/jobs?filter=all',
    'jobs', 3000, { qaRead: true });
  const releases = jobs.filter(job => /^QA request [0-9a-f]{40}$/.test(job.name ?? '') &&
    job.steps?.some(step => step.name === QA_RELEASE_STEP && step.started_at && step.conclusion !== 'skipped'));
  if (!releases.length) return null;
  if (releases.length !== 1 || run.status !== 'completed' || run.conclusion !== 'success' ||
      !releases[0].steps.some(step => step.name === QA_RELEASE_STEP && step.conclusion === 'success') ||
      !releases[0].steps.some(step => step.name === 'Archive public scheduled publication receipt' && step.conclusion === 'success')) {
    fail('Scheduled QA run #' + run.run_number + ' may have published without a successful receipt; reconcile QA before assembling.');
  }
  const artifacts = await pagedArray('/repos/' + QA_REPOSITORY + '/actions/runs/' + run.id + '/artifacts',
    'artifacts', 3000, { qaRead: true });
  const matches = artifacts.filter(item => item.expired === false &&
    /^qa-published-[0-9a-f]{40}-[0-9a-f]{40}-[1-9][0-9]*-[1-9][0-9]*$/.test(item.name ?? ''));
  const sourceSha = releases[0].name.slice('QA request '.length);
  const [, , baseline, candidate, sourceRun, attempt] = matches.length === 1 ? matches[0].name.split('-') : [];
  if (candidate !== sourceSha || baseline === candidate || Number(attempt) !== releases[0].run_attempt ||
      !Number.isSafeInteger(Number(sourceRun))) {
    fail('Scheduled QA run #' + run.run_number + ' has no matching exact publication artifact.');
  }
  return {
    repository: QA_REPOSITORY,
    workflow: QA_WORKFLOW_PATH,
    runId: run.id,
    runNumber: run.run_number,
    runHeadSha: run.head_sha,
    sourceSha,
    releasedAt: run.updated_at ?? run.created_at
  };
}

// Adaptive browser failures are eligible for reviewed reconciliation only when
// the owner-reviewed ledger explicitly records the sealed pre-upload stages
// and a sanitized browser failure. Run/job/attempt/actor/artifact and live
// predecessor checks below still apply; this is not a passing test result.
export function isReviewedPredeploymentStage(record, event) {
  if (/^(?:initial-safety-gate|gate-[1-9][0-9]*-of-[1-9][0-9]*-tests)$/.test(record?.failureStage ?? '')) return true;
  if (event !== 'workflow_dispatch' || record?.failureStage !== 'adaptive-browser-test') return false;
  const browser = record.browserFailure;
  return Array.isArray(record.sealedStages) &&
    record.sealedStages.length === 2 &&
    record.sealedStages[0] === 'preflight' && record.sealedStages[1] === 'regression' &&
    browser !== null && typeof browser === 'object' && !Array.isArray(browser) &&
    Object.keys(browser).length === 2 &&
    Number.isSafeInteger(browser.phase) && browser.phase >= 0 && browser.phase <= 9999 &&
    ['timeout', 'assertion', 'browser-environment'].includes(browser.category);
}

// Historical failures may be reconciled only by a reviewed, owner-approved
// record in source main. Never infer non-deployment from failure alone.
async function readReconciledPredeploymentFailure(run, jobs, request = null) {
  if (run.status !== 'completed' || run.conclusion !== 'failure') return null;
  const file = new URL('../docs/engineering/QA_PREDEPLOYMENT_RECONCILIATIONS.json', import.meta.url);
  let ledger;
  try { ledger = JSON.parse(readFileSync(file, 'utf8')); }
  catch { fail('QA predeployment reconciliation ledger is unavailable or invalid.'); }
  if (ledger?.version !== 1 || !Array.isArray(ledger.records)) fail('Invalid QA predeployment reconciliation ledger.');
  const records = ledger.records.filter(item => item?.runId === run.id);
  if (!records.length) return null;
  if (records.length !== 1) fail('Duplicate QA predeployment reconciliation for run #' + run.run_number + '.');
  const r = records[0];
  const event = r.event ?? 'workflow_dispatch';
  // A failed immutable-request preflight can leave no release step at all.
  // Accept only an exact reviewed ledger entry with complete, matching skipped-job evidence.
  if (r.failureStage === 'immutable-request-preflight') {
    const preflight = jobs.find(item => item?.id === r.jobId);
    const skipped = r.skippedJobs;
    const matchingJob = job => job?.run_id === run.id && job?.run_attempt === 1 &&
      job?.head_sha === run.head_sha && job?.status === 'completed';
    const hasStep = (name, conclusion) => Array.isArray(preflight?.steps) &&
      preflight.steps.filter(step => step.name === name).length === 1 &&
      preflight.steps.some(step => step.name === name && step.status === 'completed' &&
        step.conclusion === conclusion);
    if (event !== 'workflow_dispatch' || run.event !== event || request !== null ||
        run.run_number !== r.runNumber || run.run_attempt !== 1 || r.runAttempt !== 1 ||
        run.head_sha !== r.runHeadSha || run.actor?.login !== 'Bella0960' ||
        run.triggering_actor?.login !== 'Bella0960' ||
        !SHA.test(r.candidateSha ?? '') || !SHA.test(r.priorSourceSha ?? '') ||
        r.candidateSha === r.priorSourceSha || !Number.isSafeInteger(r.priorRunId) ||
        r.evidence !== 'https://github.com/' + QA_REPOSITORY + '/actions/runs/' + run.id + '/job/' + r.jobId ||
        !matchingJob(preflight) || preflight.name !== 'preflight' || preflight.conclusion !== 'failure' ||
        !hasStep('Validate immutable request', 'failure') ||
        !hasStep('Pull exact candidate from successful source handoff', 'skipped') ||
        !Array.isArray(skipped) || skipped.length !== 3 ||
        new Set(skipped.map(job => job.id)).size !== 3 ||
        skipped.some(job => !Number.isSafeInteger(job.id) || job.id === r.jobId) ||
        !['request-contract', 'QA request ${{ needs.preflight.outputs.sha }}',
          'Owner approval ${{ needs.preflight.outputs.sha }}'].every(name =>
          skipped.filter(job => job.name === name).length === 1) ||
        jobs.length !== 4 || new Set(jobs.map(job => job.id)).size !== 4 ||
        jobs.some(job => !matchingJob(job) ||
          (job.id !== r.jobId && (!skipped.some(entry => entry.id === job.id && entry.name === job.name) ||
            job.conclusion !== 'skipped' || !Array.isArray(job.steps) || job.steps.length !== 0)) ||
          job.steps?.some(step => step.name === QA_RELEASE_STEP))) {
      fail('QA immutable preflight reconciliation no longer matches exact run/job evidence for #' + run.run_number + '.');
    }
    const artifacts = await pagedArray('/repos/' + QA_REPOSITORY + '/actions/runs/' + run.id + '/artifacts',
      'artifacts', 3000, { qaRead: true });
    if (artifacts.length !== 0) fail('Reconciled QA run #' + run.run_number + ' now has artifacts; investigate before assembling.');
    return r;
  }
  const requestMatches = event === 'push' && request &&
    Object.keys(request).length === 3 && request.operation === 'release' &&
    request.confirmation === 'qa-only' && request.candidate === r.candidateSha;
  const job = jobs.find(item => item?.id === r.jobId);
  const releaseJobs = jobs.filter(item => item?.steps?.some(step => step.name === QA_RELEASE_STEP));
  const steps = job?.steps ?? [];
  const release = steps.filter(step => step.name === QA_RELEASE_STEP);
  const receiptSteps = ['Write public scheduled publication receipt', 'Archive public scheduled publication receipt'];
  if (!['workflow_dispatch', 'push'].includes(event) || run.event !== event ||
      (event === 'push' ? !requestMatches : request !== null) ||
      run.run_number !== r.runNumber || run.run_attempt !== 1 || r.runAttempt !== 1 ||
      run.head_sha !== r.runHeadSha ||
      run.actor?.login !== 'Bella0960' || run.triggering_actor?.login !== 'Bella0960' ||
      !SHA.test(r.candidateSha ?? '') || !SHA.test(r.priorSourceSha ?? '') ||
      r.candidateSha === r.priorSourceSha || !Number.isSafeInteger(r.priorRunId) ||
      !isReviewedPredeploymentStage(r, event) ||
      r.evidence !== 'https://github.com/' + QA_REPOSITORY + '/actions/runs/' + run.id + '/job/' + r.jobId ||
      releaseJobs.length !== 1 || releaseJobs[0] !== job ||
      job?.run_id !== run.id || job?.run_attempt !== 1 || job?.head_sha !== run.head_sha ||
      job?.status !== 'completed' || job?.conclusion !== 'failure' ||
      job?.name !== 'QA request ' + r.candidateSha ||
      release.length !== 1 || release[0].status !== 'completed' || release[0].conclusion !== 'failure' ||
      !receiptSteps.every(name => steps.filter(step => step.name === name).length === 1 &&
        steps.some(step => step.name === name && step.conclusion === 'skipped'))) {
    fail('QA predeployment reconciliation no longer matches exact run/job evidence for #' + run.run_number + '.');
  }
  const artifacts = await pagedArray('/repos/' + QA_REPOSITORY + '/actions/runs/' + run.id + '/artifacts',
    'artifacts', 3000, { qaRead: true });
  if (artifacts.length !== 0) fail('Reconciled QA run #' + run.run_number + ' now has artifacts; investigate before assembling.');
  return r;
}

export async function getLatestSuccessfulQaReleaseReceipt() {
  const runs = await pagedArray(
    '/repos/' + QA_REPOSITORY + '/actions/workflows/' + QA_WORKFLOW_ID + '/runs?branch=main',
    'workflow_runs',
    3000,
    { qaRead: true }
  );
  const ordered = runs
    .filter(run => run?.path === QA_WORKFLOW_PATH && run?.head_branch === 'main' &&
      ['push', 'workflow_dispatch', 'schedule'].includes(run?.event))
    .sort((a, b) => {
      const updatedAt = run => Date.parse(run?.updated_at ?? '') || Date.parse(run?.created_at ?? '') || 0;
      return updatedAt(b) - updatedAt(a) ||
        (Number(b?.run_attempt) || 0) - (Number(a?.run_attempt) || 0) ||
        (Number(b?.run_number) || 0) - (Number(a?.run_number) || 0);
    });

  const requestsByCommit = new Map();
  const reconciled = [];
  const checkedReceipt = receipt => {
    for (const record of reconciled) {
      if (receipt.runId !== record.priorRunId || receipt.sourceSha !== record.priorSourceSha) {
        fail('Prior QA release differs from the exact predeployment reconciliation; investigate before assembling.');
      }
    }
    return receipt;
  };
  for (const run of ordered) {
    if (!Number.isSafeInteger(run?.id) || run.id < 1 ||
        !Number.isSafeInteger(run?.run_number) || run.run_number < 1 ||
        !SHA.test(run?.head_sha ?? '') || !Number.isFinite(Date.parse(run?.updated_at ?? run?.created_at ?? ''))) {
      fail('QA workflow run metadata is incomplete; refusing to infer the deployed source SHA.');
    }

    if (run.event === 'schedule') {
      if (run.status !== 'completed') fail('Scheduled QA run #' + run.run_number + ' is still active; wait for it to finish.');
      const receipt = await readScheduledQaRelease(run);
      if (receipt) return checkedReceipt(receipt);
      continue;
    }

    if (run.event === 'push') {
      if (!requestsByCommit.has(run.head_sha)) {
        requestsByCommit.set(run.head_sha, await readQaRequestAtRun(run));
      }
      const request = requestsByCommit.get(run.head_sha);
      if (!request || typeof request !== 'object' || Array.isArray(request) ||
          Object.keys(request).some(key => !['operation', 'candidate', 'confirmation'].includes(key)) ||
          !['verify', 'release'].includes(request.operation) || !SHA.test(request.candidate ?? '')) {
        fail('QA push run #' + run.run_number + ' has an invalid immutable request; refusing to use an older QA baseline.');
      }
      if (request.operation === 'verify') continue;
      if (request.operation !== 'release' || request.confirmation !== 'qa-only') {
        fail('QA push run #' + run.run_number + ' has an unknown or invalid operation; refusing to use an older release baseline.');
      }
      const jobs = await qaRunJobs(run);
      if (run.status !== 'completed' || run.conclusion !== 'success') {
        const reconciliation = await readReconciledPredeploymentFailure(run, jobs, request);
        if (reconciliation) {
          reconciled.push(reconciliation);
          continue;
        }
        fail('A newer QA release attempt #' + run.run_number + ' did not complete successfully and has no exact reviewed predeployment reconciliation. Its deployment state is uncertain; do not assemble from an older baseline.');
      }
      const releaseSteps = jobs.flatMap(job => Array.isArray(job?.steps) ? job.steps : [])
        .filter(step => step?.name === QA_RELEASE_STEP);
      if (releaseSteps.length !== 1 || releaseSteps[0].conclusion !== 'success') {
        fail('QA release run #' + run.run_number + ' lacks a successful release-step receipt.');
      }
      return checkedReceipt({
        repository: QA_REPOSITORY,
        workflow: QA_WORKFLOW_PATH,
        runId: run.id,
        runNumber: run.run_number,
        runHeadSha: run.head_sha,
        sourceSha: request.candidate,
        releasedAt: run.updated_at ?? run.created_at
      });
    }

    if (run.status !== 'completed') {
      fail('QA workflow_dispatch run #' + run.run_number + ' is still active; wait for the QA release queue to finish before assembling.');
    }
    const jobs = await qaRunJobs(run);
    const releaseSteps = jobs.flatMap(job => Array.isArray(job?.steps) ? job.steps : [])
      .filter(step => step?.name === QA_RELEASE_STEP);
    if (releaseSteps.length !== 1) {
      if (releaseSteps.length === 0) {
        const reconciliation = await readReconciledPredeploymentFailure(run, jobs);
        if (reconciliation?.failureStage === 'immutable-request-preflight') {
          reconciled.push(reconciliation);
          continue;
        }
      }
      fail('Cannot determine whether manual QA run #' + run.run_number + ' published a candidate.');
    }
    if (releaseSteps[0].conclusion === 'skipped') continue;
    const reconciliation = await readReconciledPredeploymentFailure(run, jobs);
    if (reconciliation) {
      reconciled.push(reconciliation);
      continue;
    }
    if (run.conclusion !== 'success' || releaseSteps[0].conclusion !== 'success') {
      fail('Manual QA release run #' + run.run_number + ' did not complete successfully and has no exact reviewed predeployment reconciliation; deployment state is uncertain.');
    }
    fail('Latest successful QA release run #' + run.run_number +
      ' used workflow_dispatch; its exact candidate SHA is not recorded in the immutable request commit. Refusing to guess the source baseline.');
  }
  fail('No successful QA-only release receipt was found in the fixed reusable QA workflow.');
}

async function requireCurrentQaBaseline(baseline) {
  if (baseline !== undefined && !SHA.test(baseline)) fail('QA baseline must be a full 40-character SHA.');
  const receipt = await getLatestSuccessfulQaReleaseReceipt();
  if (baseline !== undefined && receipt.sourceSha !== baseline) {
    fail('Stale QA baseline ' + baseline + '. Latest successful QA release is run #' +
      receipt.runNumber + ' with source SHA ' + receipt.sourceSha +
      '. Reassemble from the latest successful QA source SHA; the old candidate must not be handed to QA.');
  }
  const response = await fetch(QA_LIVE_RECEIPT, {
    cache: 'no-store',
    headers: { 'cache-control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) fail('Live QA source receipt returned HTTP ' + response.status + '.');
  let live;
  try { live = await response.json(); }
  catch { fail('Live QA source receipt returned invalid JSON.'); }
  if (live?.sourceCommit !== receipt.sourceSha) {
    fail('Live QA source receipt disagrees with release run #' + receipt.runNumber +
      '; wait for the release to settle or investigate the deployment.');
  }
  return receipt;
}

function parseArgs(args) {
  const [baseline, ...flags] = !args.length || args[0] === '--push' ? [undefined, ...args] : args;
  if (baseline !== undefined && !SHA.test(baseline)) fail('Usage: npm run eng:batch:auto -- [deployed-qa-source-sha] [--push]');
  if (flags.some(flag => flag !== '--push')) fail('Only --push is supported after the QA baseline SHA.');
  return { baseline, push: flags.includes('--push') };
}

async function registerTask(repository, args) {
  const [numberText, id, risk, ...extraArgs] = args;
  const number = Number(numberText);
  if (!Number.isSafeInteger(number) || number < 1) fail('PR number must be a positive integer.');
  const dependencyArgs = extraArgs.filter(value => value.startsWith('--depends-on='));
  if (dependencyArgs.length > 1 ||
      extraArgs.some(value => value.startsWith('--') && !value.startsWith('--depends-on='))) {
    fail('Only one --depends-on=TASK-ID,TASK-ID option is supported.');
  }
  const requiredChecks = extraArgs.filter(value => !value.startsWith('--depends-on='));
  const dependsOn = dependencyArgs.length
    ? dependencyArgs[0].slice('--depends-on='.length).split(',').map(value => value.trim())
    : [];
  if (dependencyArgs.length && (!dependencyArgs[0].slice('--depends-on='.length).trim() || dependsOn.some(value => !value))) {
    fail('--depends-on must contain a comma-separated list of Task IDs.');
  }
  if (!TASK_ID.test(id ?? '') || !RISK.test(risk ?? '') || !requiredChecks.length) {
    fail('Usage: npm run eng:register -- <PR-number> <TASK-ID> <F1|F2|F3|F4> "<exact test check name>" [...] [--depends-on=TASK-ID,TASK-ID]');
  }
  const pr = await api('/repos/' + repository + '/pulls/' + number);
  if (pr.state !== 'open' || pr.head?.repo?.full_name !== repository || pr.base?.repo?.full_name !== repository) {
    fail('Registration requires an open PR whose head and base both belong to ' + repository + '.');
  }
  const head = pr.head?.sha;
  const baseBranchSha = pr.base?.sha;
  if (!SHA.test(head ?? '') || !SHA.test(baseBranchSha ?? '')) {
    fail('The current PR base branch SHA and head SHA must both be full commit SHAs.');
  }
  const comparison = await api('/repos/' + repository + '/compare/' + baseBranchSha + '...' + head);
  const prMergeBase = comparison.merge_base_commit?.sha;
  if (!SHA.test(prMergeBase ?? '') ||
      !['ahead', 'diverged'].includes(comparison.status) || !(comparison.ahead_by > 0)) {
    fail('GitHub could not confirm a non-empty PR diff and its exact merge-base SHA; registration stopped.');
  }
  const manifest = validateManifest({
    version: 1, id, status: 'submitted', base: prMergeBase,
    head, risk, requiredChecks, dependsOn
  });
  const files = await getPrFiles(repository, number);
  if (!files.length) fail('Cannot register an empty PR.');
  const body = replaceTaskManifest(pr.body ?? '', manifest);
  const latest = await api('/repos/' + repository + '/pulls/' + number);
  if (latest.head?.sha !== head || latest.state !== 'open' ||
      latest.body !== pr.body || latest.base?.ref !== pr.base?.ref || latest.base?.sha !== baseBranchSha) {
    fail('PR body, base, or head changed during registration; no overwrite was made. Rerun eng:register.');
  }
  const updated = await api('/repos/' + repository + '/pulls/' + number, { method: 'PATCH', body: { body } });
  console.log(JSON.stringify({
    status: 'submitted',
    pr: number,
    url: updated.html_url,
    task: id,
    prMergeBase,
    head,
    risk,
    requiredChecks: manifest.requiredChecks,
    dependsOn: manifest.dependsOn,
    changedFiles: pathSetFromPrFiles(files),
    ownerApprovalComment: '<!-- MAOMAO_OWNER_APPROVAL_V1\n' +
      JSON.stringify({ version: 1, taskId: id, head, decision: 'approve' }, null, 2) + '\n-->'
  }, null, 2));
}

function latestOpenPrMetadata(pr) {
  return {
    number: pr.number,
    title: clean(pr.title),
    url: pr.html_url,
    author: pr.user?.login,
    branch: pr.head?.ref,
    head: pr.head?.sha,
    baseBranch: pr.base?.ref
  };
}

function hasRevertedTaskPaths(parent, applied, currentTree) {
  const changedSinceApplied = new Set(gitChangedPaths(applied, currentTree));
  const changedSinceParent = new Set(gitChangedPaths(parent, currentTree));
  return gitChangedPaths(parent, applied)
    .some(path => changedSinceApplied.has(path) && !changedSinceParent.has(path));
}

async function isExactTaskDeployment(baseline, manifest, mergeBaseSha, readReleaseRuns) {
  if (manifest.base !== mergeBaseSha) return false;
  try {
    const deployed = findDeployedTask(baseline, manifest.id);
    if (!deployed?.hasReleaseProvenance || deployed.prMergeBase !== mergeBaseSha ||
        deployed.head !== manifest.head) return false;
    const parent = deployed.commit + '^';
    isAncestor(deployed.qaSource, parent, manifest.id + ' deployment source ancestry');
    if (!gitChangedPaths(parent, deployed.commit).length ||
        hasRevertedTaskPaths(parent, deployed.commit, baseline)) return false;

    const matchingRuns = (await readReleaseRuns()).filter(run => run?.id === Number(deployed.qaRun));
    if (matchingRuns.length !== 1) return false;
    const [run] = matchingRuns;
    if (run.workflow_id !== QA_WORKFLOW_ID ||
        run.path !== QA_WORKFLOW_PATH || run.head_branch !== 'main' ||
        run.status !== 'completed' || run.conclusion !== 'success' ||
        run.head_sha !== deployed.qaRequest) return false;
    if (run.event === 'schedule') {
      const release = await readScheduledQaRelease(run);
      return release?.sourceSha === deployed.qaSource;
    }
    if (run.event !== 'push') return false;
    const request = await readQaRequestAtRun(run);
    if (request?.operation !== 'release' || request.confirmation !== 'qa-only' ||
        request.candidate !== deployed.qaSource) return false;
    const jobs = await qaRunJobs(run);
    const releaseSteps = jobs.flatMap(job => Array.isArray(job?.steps) ? job.steps : [])
      .filter(step => step?.name === QA_RELEASE_STEP);
    return releaseSteps.length === 1 && releaseSteps[0].conclusion === 'success';
  } catch {
    // Incomplete evidence never grants an exemption from the hard audit.
    return false;
  }
}

async function collectReadyTasks(repository, baseline, pullRequests) {
  const registered = [];
  const blocked = [];
  const conflictAuditPullRequestNumbers = new Set();
  const deployedPullRequests = new Map();
  let releaseRuns;
  const readReleaseRuns = () => releaseRuns ??= pagedArray(
    '/repos/' + QA_REPOSITORY + '/actions/workflows/' + QA_WORKFLOW_ID + '/runs?branch=main',
    'workflow_runs', 3000, { publicReadOnly: true, qaRead: true }
  );
  for (const pr of pullRequests) {
    let manifest;
    try { manifest = parseTaskManifest(pr.body); }
    catch (error) {
      if (isActiveRegisteredConflictTask({ pr, repository })) conflictAuditPullRequestNumbers.add(pr.number);
      blocked.push({ ...latestOpenPrMetadata(pr), state: 'blocked', reasons: [clean(error.message)] });
      continue;
    }
    if (!manifest) continue;
    const evidence = await fetchPrEvidence(repository, pr);
    const latestPr = await api('/repos/' + repository + '/pulls/' + pr.number);
    if (latestPr.head?.sha !== pr.head?.sha || latestPr.state !== 'open' || latestPr.draft) {
      blocked.push({ ...latestOpenPrMetadata(pr), state: 'blocked', reasons: ['PR changed while the queue was collecting evidence; rerun the scan'] });
      continue;
    }
    const latestManifest = parseTaskManifest(latestPr.body ?? '');
    if (JSON.stringify(latestManifest) !== JSON.stringify(manifest)) {
      blocked.push({ ...latestOpenPrMetadata(pr), state: 'blocked', reasons: ['task manifest changed while the queue was collecting evidence; rerun registration and scan'] });
      continue;
    }
    if (isActiveRegisteredConflictTask({ pr: latestPr, ownerComments: evidence.ownerComments, repository })) {
      conflictAuditPullRequestNumbers.add(pr.number);
    }
    let prWithMergeBase;
    try {
      ensureCommit(latestPr.base?.sha, 'PR #' + pr.number + ' current base branch SHA');
      ensureCommit(latestPr.head?.sha, 'PR #' + pr.number + ' current head SHA');
      const mergeBaseSha = gitText(['merge-base', latestPr.base.sha, latestPr.head.sha],
        'PR #' + pr.number + ' current merge-base SHA').trim();
      if (!SHA.test(mergeBaseSha)) fail('PR #' + pr.number + ' current merge-base did not resolve to a full SHA.');
      prWithMergeBase = { ...latestPr, merge_base_sha: mergeBaseSha };
    } catch (error) {
      blocked.push({ ...latestOpenPrMetadata(pr), state: 'blocked', reasons: [clean(error.message)] });
      continue;
    }
    if (conflictAuditPullRequestNumbers.has(pr.number) &&
        await isExactTaskDeployment(baseline, manifest, prWithMergeBase.merge_base_sha, readReleaseRuns)) {
      conflictAuditPullRequestNumbers.delete(pr.number);
      deployedPullRequests.set(pr.number, latestPr);
    }
    const result = evaluateTaskEvidence({ pr: prWithMergeBase, manifest, ...evidence, repository });
    if (!result.ready) {
      blocked.push({ ...latestOpenPrMetadata(pr), state: 'blocked', reasons: result.reasons });
      continue;
    }
    try {
      ensureCommit(manifest.base, 'PR #' + pr.number + ' registered merge base');
      ensureCommit(manifest.head, 'PR #' + pr.number + ' registered head');
      isAncestor(manifest.base, manifest.head, 'PR #' + pr.number + ' merge-base-to-head ancestry');
      ensureCommit(baseline, 'Current deployed QA baseline');
      const apiPaths = pathSetFromPrFiles(evidence.files);
      const gitPaths = gitChangedPaths(manifest.base, manifest.head);
      if (!gitPaths.length || !equalPaths(apiPaths, gitPaths)) {
        fail('PR #' + pr.number + ' Git diff does not match the complete GitHub changed-file list.');
      }
      registered.push({
        id: manifest.id,
        status: 'ready',
        prMergeBase: manifest.base,
        head: manifest.head,
        paths: gitPaths,
        pr: latestOpenPrMetadata(pr),
        risk: manifest.risk,
        requiredChecks: manifest.requiredChecks,
        dependsOn: manifest.dependsOn
      });
    } catch (error) {
      blocked.push({ ...latestOpenPrMetadata(pr), state: 'blocked', reasons: [clean(error.message)] });
    }
  }

  const idCounts = new Map();
  for (const task of registered) idCounts.set(task.id, (idCounts.get(task.id) ?? 0) + 1);
  const duplicateIds = new Set([...idCounts].filter(([, count]) => count > 1).map(([id]) => id));
  const active = new Set(registered.filter(task => !duplicateIds.has(task.id)));
  for (const task of registered.filter(task => duplicateIds.has(task.id))) {
    blocked.push({ ...task.pr, state: 'blocked', reasons: ['duplicate Task ID ' + task.id + ' appears in multiple open PRs'] });
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const task of [...active]) {
      const missing = (task.dependsOn ?? []).filter(id => ![...active].some(candidate => candidate.id === id));
      if (missing.length) {
        active.delete(task);
        blocked.push({
          ...task.pr,
          state: 'blocked',
          reasons: ['dependency is not ready in this batch: ' + missing.join(', ')]
        });
        changed = true;
      }
    }
  }
  return {
    ready: [...active],
    blocked,
    conflictAuditPullRequestNumbers: [...conflictAuditPullRequestNumbers].sort((a, b) => a - b),
    deployedPullRequests
  };
}

function taskPrMergeBase(task) { return task?.prMergeBase ?? task?.prBase ?? task?.base; }

function candidateReceiptPath(baseline) {
  const gitPath = gitText(['rev-parse', '--git-path', 'maomao-qa-batch-receipts'], 'Locate candidate receipt directory');
  return join(resolve(gitPath), 'qa-batch-' + baseline + '.json');
}

function readCandidateReceipt(repository, baseline, branch) {
  const path = candidateReceiptPath(baseline);
  if (!existsSync(path)) return null;
  let receipt;
  try {
    receipt = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    fail('Stored candidate receipt is unreadable; refusing to rebuild or overwrite this batch.');
  }
  const tasks = receipt?.tasks;
  const taskIds = receipt?.taskIds;
  const qa = receipt?.qaSourceReceipt;
  if (!receipt || ![1, 2].includes(receipt.version) || receipt.repository !== repository ||
      receipt.baseline !== baseline || receipt.branch !== branch || !SHA.test(receipt.candidate ?? '') ||
      !Array.isArray(tasks) || !tasks.length || !Array.isArray(taskIds) ||
      taskIds.length !== tasks.length ||
      tasks.some(task => !TASK_ID.test(task?.id ?? '') || !SHA.test(taskPrMergeBase(task) ?? '') ||
        !SHA.test(task?.head ?? '') || !Array.isArray(task?.paths) ||
        task.paths.some(path => typeof path !== 'string' || !path || path.startsWith('/') ||
          path.split('/').some(part => !part || part === '.' || part === '..')) ||
        !Number.isSafeInteger(task?.prNumber) || task.prNumber < 1 ||
        !Array.isArray(task?.dependsOn) || task.dependsOn.some(id => !TASK_ID.test(id))) ||
      new Set(taskIds).size !== taskIds.length ||
      JSON.stringify(taskIds) !== JSON.stringify(tasks.map(task => task.id)) ||
      !qa || qa.repository !== QA_REPOSITORY || qa.workflow !== QA_WORKFLOW_PATH ||
      !Number.isSafeInteger(qa.runId) || qa.runId < 1 ||
      !Number.isSafeInteger(qa.runNumber) || qa.runNumber < 1 ||
      !SHA.test(qa.runHeadSha ?? '') || qa.sourceSha !== baseline ||
      !Number.isFinite(Date.parse(qa.releasedAt ?? '')) ||
      !Number.isFinite(Date.parse(receipt.createdAt ?? ''))) {
    fail('Stored candidate receipt failed validation; refusing to rebuild or overwrite this batch.');
  }
  return { path, receipt };
}

function writeCandidateReceipt(receipt) {
  const path = candidateReceiptPath(receipt.baseline);
  mkdirSync(dirname(path), { recursive: true });
  const temporary = path + '.' + process.pid + '.' + Date.now() + '.tmp';
  writeFileSync(temporary, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  renameSync(temporary, path);
  return path;
}

function isCommitAncestor(base, head, label) {
  return git(['merge-base', '--is-ancestor', base, head], label, true).ok;
}

function verifyCandidateTaskProvenance(baseline, candidate, task) {
  const prMergeBase = taskPrMergeBase(task);
  const commits = gitText(['log', '--format=%H', baseline + '..' + candidate], task.id + ' candidate provenance')
    .split(/\r?\n/).filter(Boolean);
  const fields = ['Task-ID:', 'Task-PR-Merge-Base-SHA:', 'Task-PR-Head-SHA:'];
  const expected = [task.id, prMergeBase, task.head];
  const matching = commits.map(commit => gitText(['show', '-s', '--format=%B', commit], task.id + ' candidate trailers')
    .split(/\r?\n\r?\n/).at(-1).split(/\r?\n/))
    .map((lines, index) => ({ lines, commit: commits[index] }))
    .filter(({ lines }) => lines.includes('Task-ID: ' + task.id));
  if (matching.length !== 1 || fields.some((field, index) => {
    const lines = matching[0].lines.filter(line => line.startsWith(field));
    return lines.length !== 1 || lines[0] !== field + ' ' + expected[index];
  })) {
    fail(task.id + ' saved candidate lacks immutable PR merge-base/head provenance; refusing to resume it.');
  }
  const applied = matching[0].commit;
  if (hasRevertedTaskPaths(applied + '^', applied, candidate)) {
    fail(task.id + ' candidate tree reverts a recorded task path.');
  }
}

function localBranchSha(ref) {
  const result = git(['rev-parse', '--verify', ref], 'Local candidate preflight', true);
  if (!result.ok) return null;
  const sha = result.stdout.trim();
  if (!SHA.test(sha)) fail('Local candidate ref did not resolve to a commit SHA.');
  return sha;
}

function assertPushTarget(repository) {
  const url = gitText(['remote', 'get-url', 'origin'], 'Read origin remote');
  const normalized = url.replace(/\.git$/i, '')
    .replace(/^git@github\.com:/i, 'https://github.com/')
    .replace(/^ssh:\/\/git@github\.com\//i, 'https://github.com/');
  if (normalized.toLowerCase() !== ('https://github.com/' + repository).toLowerCase()) {
    fail('origin must point to https://github.com/' + repository + ' before candidate push.');
  }
}

function remoteBranchSha(branch) {
  const ref = 'refs/heads/' + branch;
  const output = gitText(['ls-remote', '--heads', 'origin', ref], 'Remote candidate preflight');
  if (!output) return null;
  const rows = output.split(/\r?\n/).filter(Boolean);
  if (rows.length !== 1) fail('Remote candidate lookup returned an ambiguous ref: ' + branch);
  const [sha, remoteRef] = rows[0].trim().split(/\s+/);
  if (remoteRef !== ref || !SHA.test(sha ?? '')) fail('Remote candidate lookup returned an invalid SHA for ' + branch);
  return sha;
}

// Exact candidate SHAs emitted by these legacy main workflow runs. The
// repeated archive for c3468601 is covered by the same owner invalidation.
const LEGACY_ARCHIVE_BASELINE = '4ab37c82b6e3ef7d1f002fbf9c8ad163637a6d2a';
const LEGACY_ARCHIVES = new Map([
  [46197013213, 'c3468601bd97e5336bacbc3b545b86797e52aeaf'],
  [46198296881, 'c3468601bd97e5336bacbc3b545b86797e52aeaf'],
  [46203912069, '44816be8383665dab35a0a252fdeee27ed000704'],
  [46211324040, 'b33b5a4d05a3a49f1ff9cd62e610fb8424a5bbfa']
]);
const LEGACY_INVALIDATED_RUNS = [
  46198296881, // Owner invalidation 46201912410.
  46203912069 // Owner invalidation 46210678810.
];

function invalidationRef(baseline, candidate) {
  return 'refs/tags/maomao-qa-invalidated/' + baseline + '/' + candidate;
}

function getInvalidatedCandidates(repository, baseline) {
  const prefix = 'refs/tags/maomao-qa-invalidated/' + baseline + '/';
  const output = gitText(['ls-remote', '--refs', 'origin', prefix + '*'], 'Read authorized QA invalidations');
  const invalidated = new Set();
  for (const row of output.split(/\r?\n/).filter(Boolean)) {
    const [target, ref, extra] = row.split(/\s+/);
    if (extra || !ref?.startsWith(prefix) || !SHA.test(target) || ref.slice(prefix.length) !== target) {
      fail('Invalid QA invalidation marker; refusing to infer candidate state.');
    }
    invalidated.add(target);
  }
  if (repository === DEFAULT_REPO && baseline === LEGACY_ARCHIVE_BASELINE) {
    for (const id of LEGACY_INVALIDATED_RUNS) invalidated.add(LEGACY_ARCHIVES.get(id));
  }
  return invalidated;
}

export function selectCandidateArchive(archives, invalidated, remote, explicitRun, invalidation) {
  if (explicitRun) {
    const archive = archives.find(item => item.runId === explicitRun);
    if (!archive) fail('Requested candidate archive is unavailable or has expired.');
    if (invalidation && invalidation !== archive.candidate) fail('Confirmation SHA does not match the saved candidate.');
    if (!invalidation && invalidated.has(archive.candidate)) fail('Requested candidate archive was already invalidated.');
    return { status: 'recover', ...archive };
  }
  if (remote && invalidated.has(remote)) fail('An invalidated candidate still has a remote ref; reconcile it before continuing.');
  const active = archives.filter(archive => !invalidated.has(archive.candidate));
  const candidates = new Set(active.map(archive => archive.candidate));
  if (candidates.size > 1 || (remote && !candidates.has(remote))) {
    fail('Remote candidate and active archives cannot be reconciled automatically.');
  }
  return active.length ? { status: 'recover', ...active[0] } : { status: 'new' };
}

async function discoverCandidateArchive(repository, baseline, explicitRun, invalidation) {
  if (!SHA.test(baseline ?? '') || (explicitRun && !Number.isSafeInteger(explicitRun)) ||
      (invalidation && (!explicitRun || !SHA.test(invalidation)))) {
    fail('Recovery requires a full baseline, a numeric run ID if specified, and a full SHA for invalidation.');
  }
  assertPushTarget(repository);
  const repo = '/repos/' + repository;
  const owner = repository.split('/')[0].toLowerCase();
  const name = 'maomao-qa-batch-' + baseline;
  const branch = 'integration/qa-batch-' + baseline.slice(0, 12);
  const invalidated = getInvalidatedCandidates(repository, baseline);
  const remote = remoteBranchSha(branch);
  const runs = new Map();
  async function trustedRun(id) {
    if (!runs.has(id)) {
      const run = await api(repo + '/actions/runs/' + id);
      runs.set(id, run.id === id && run.path === '.github/workflows/engineering-ready-batch.yml' &&
        run.head_branch === 'main' && run.actor?.login?.toLowerCase() === owner &&
        ['schedule', 'workflow_dispatch'].includes(run.event));
    }
    return runs.get(id);
  }
  async function getArtifacts(artifactName) {
    return (await pagedArray(repo + '/actions/artifacts?name=' + artifactName, 'artifacts'))
      .filter(artifact => artifact.name === artifactName && artifact.expired === false);
  }
  async function existingHandoff() {
    if (!remote || invalidated.has(remote)) return null;
    for (const artifact of await getArtifacts('maomao-qa-release-request-' + remote)) {
      const id = artifact.workflow_run?.id;
      if (Number.isSafeInteger(id) && await trustedRun(id)) {
        return { status: 'handoff-exists', candidate: remote, runId: id };
      }
    }
    return null;
  }
  // A completed handoff already names the exact pushed candidate. A failed or
  // interrupted handoff falls through to the immutable archive recovery path.
  if (!explicitRun) {
    const handoff = await existingHandoff();
    if (handoff) return handoff;
  }
  const archives = [];
  const seen = new Set();
  for (const artifact of await getArtifacts(name)) {
    const id = artifact.workflow_run?.id;
    if (!Number.isSafeInteger(id) || (explicitRun && id !== explicitRun) || !await trustedRun(id)) continue;
    if (seen.has(id)) fail('Multiple candidate archives exist in run ' + id + '.');
    seen.add(id);
    const legacy = repository === DEFAULT_REPO && baseline === LEGACY_ARCHIVE_BASELINE
      ? LEGACY_ARCHIVES.get(id) : undefined;
    if (legacy) {
      archives.push({ runId: id, candidate: legacy });
      continue;
    }
    const temp = mkdtempSync(join(tmpdir(), 'maomao-qa-archive-'));
    try {
      const download = spawnSync('gh', ['run', 'download', String(id), '--repo', repository, '--name', name, '--dir', temp],
        { encoding: 'utf8', timeout: 120000 });
      if (download.status !== 0 || download.error) fail('Unable to inspect candidate archive from run ' + id + '.');
      const receipt = JSON.parse(readFileSync(join(temp, 'receipt.json'), 'utf8'));
      if (![1, 2].includes(receipt.version) || receipt.repository !== repository ||
          receipt.baseline !== baseline || receipt.branch !== branch || !SHA.test(receipt.candidate)) {
        fail('Invalid candidate archive receipt from run ' + id + '.');
      }
      archives.push({ runId: id, candidate: receipt.candidate });
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
  const selection = selectCandidateArchive(archives, invalidated, remote, explicitRun, invalidation);
  if (explicitRun && !invalidation && selection.candidate === remote) {
    return await existingHandoff() ?? selection;
  }
  return selection;
}

function pushCandidate(repository, baseline, branch, candidate) {
  assertPushTarget(repository);
  if (getInvalidatedCandidates(repository, baseline).has(candidate)) {
    fail('Candidate was invalidated; refusing to push it.');
  }
  const existing = remoteBranchSha(branch);
  if (existing === candidate) return { remoteSha: existing, alreadyPresent: true };
  if (existing) {
    fail('Remote candidate branch already exists at a different SHA (' + existing +
      '); refusing to overwrite it: ' + branch);
  }
  // Empty expected ref is a create-only lease: a concurrent branch creation makes the push fail.
  git(['push', '--force-with-lease=refs/heads/' + branch + ':', 'origin',
    candidate + ':refs/heads/' + branch], 'Create-only candidate push');
  const pushed = remoteBranchSha(branch);
  if (pushed !== candidate) fail('Remote candidate receipt does not match the assembled SHA.');
  return { remoteSha: pushed, alreadyPresent: false };
}

async function resumeCandidate(repository, baseline, branch, stored, { push = false } = {}) {
  const { receipt } = stored;
  if (getInvalidatedCandidates(repository, baseline).has(receipt.candidate)) {
    fail('Saved candidate was invalidated; refusing to resume it.');
  }
  const ref = 'refs/heads/' + branch;
  assertPushTarget(repository);
  const localSha = localBranchSha(ref);
  const remoteSha = remoteBranchSha(branch);
  if (localSha && localSha !== receipt.candidate) {
    fail('Local candidate ref differs from its saved receipt; refusing to replace either SHA.');
  }
  if (remoteSha && remoteSha !== receipt.candidate) {
    fail('Remote candidate branch exists at a different SHA (' + remoteSha +
      '); refusing to overwrite another window’s candidate.');
  }
  if (!localSha && remoteSha !== receipt.candidate) {
    fail('Saved receipt exists but its candidate commit is not available locally and the remote ref is empty. Restore the saved candidate bundle; do not reassemble automatically.');
  }
  if (localSha) {
    git(['cat-file', '-e', receipt.candidate + '^{commit}'], 'Saved candidate object verification');
    isAncestor(baseline, receipt.candidate, 'Saved candidate QA baseline');
    for (const task of receipt.tasks) {
      // Legacy v1 candidates used the source PR head as a merge parent. New
      // single-parent candidates retain the exact PR merge-base/head in trailers.
      if (!isCommitAncestor(task.head, receipt.candidate, task.id + ' saved candidate ancestry')) {
        verifyCandidateTaskProvenance(baseline, receipt.candidate, task);
      }
    }
  }

  let pushStatus = remoteSha === receipt.candidate ? 'already-present' : 'not-requested';
  let finalQaSourceReceipt = await requireCurrentQaBaseline(baseline);
  let contentConflictAudit = null;
  if (push) {
    const openPullRequests = await getOpenPrs(repository);
    const { ready, conflictAuditPullRequestNumbers, deployedPullRequests } = await collectReadyTasks(repository, baseline, openPullRequests);
    for (const saved of receipt.tasks) {
      const task = ready.find(item => item.pr.number === saved.prNumber);
      if (!task || task.id !== saved.id || task.head !== saved.head || task.prMergeBase !== taskPrMergeBase(saved) ||
          !equalPaths(task.paths, saved.paths) || !equalPaths(task.dependsOn, saved.dependsOn)) {
        fail('Saved candidate task ' + saved.id + ' no longer matches current READY evidence; candidate was not pushed.');
      }
    }
    const selectedPullRequestNumbers = new Set(receipt.tasks.map(task => task.prNumber).filter(Number.isSafeInteger));
    const contentConflictPullRequestNumbers = conflictAuditPullRequestNumbers
      .filter(number => !selectedPullRequestNumbers.has(number));
    const conflicts = await runConflictAudit({
      repo: repository,
      base: baseline,
      head: receipt.candidate,
      ignorePullRequestNumbers: [...selectedPullRequestNumbers].filter(number => !deployedPullRequests.has(number)),
      checkContentConflicts: true,
      deployedPullRequests,
      contentConflictPullRequestNumbers
    });
    contentConflictAudit = conflicts;
    if (!conflicts.contentConflictChecksPerformed || conflicts.contentConflictCount) {
      fail('Saved candidate has a real content conflict or its three-way conflict audit is incomplete; it remains intact and was not pushed.');
    }
    await recheckSelectedTasks(repository, ready.filter(task => selectedPullRequestNumbers.has(task.pr.number)));
    finalQaSourceReceipt = await requireCurrentQaBaseline(baseline);
    const result = pushCandidate(repository, baseline, branch, receipt.candidate);
    pushStatus = result.alreadyPresent ? 'already-present' : 'created';
  }
  const status = remoteBranchSha(branch) === receipt.candidate ? 'pushed' : 'assembled-local';
  return {
    status,
    resumed: true,
    pushStatus,
    candidateReceiptPath: stored.path,
    qaSourceReceipt: finalQaSourceReceipt,
    repository,
    baseline,
    branch,
    candidate: receipt.candidate,
    candidateUrl: 'https://github.com/' + repository + '/tree/' + branch,
    includedTasks: receipt.tasks.map(task => ({
      id: task.id, prMergeBase: taskPrMergeBase(task), head: task.head, paths: task.paths,
      dependsOn: task.dependsOn, pr: task.prNumber
    })),
    ownershipWarnings: receipt.ownershipWarnings ?? [],
    contentConflictPullRequestNumbers: contentConflictAudit?.contentConflictPullRequestNumbers ??
      receipt.contentConflictPullRequestNumbers ?? [],
    contentConflictSkippedPullRequestNumbers: contentConflictAudit?.contentConflictSkippedPullRequestNumbers ??
      receipt.contentConflictSkippedPullRequestNumbers ?? [],
    blocked: receipt.blocked ?? []
  };
}

async function invalidateCandidate(repository, baseline, candidate, { deleteRemote = false } = {}) {
  if (!SHA.test(baseline ?? '') || !SHA.test(candidate ?? '')) {
    fail('Usage: node scripts/engineering-qa-queue.mjs invalidate <qa-baseline-sha> --confirm-candidate=<candidate-sha> [--delete-remote]');
  }
  const branch = 'integration/qa-batch-' + baseline.slice(0, 12);
  const stored = readCandidateReceipt(repository, baseline, branch);
  if (!stored) fail('No saved candidate receipt exists for this QA baseline.');
  if (stored.receipt.candidate !== candidate) {
    fail('Confirmation SHA does not match the saved candidate; nothing was invalidated.');
  }
  assertPushTarget(repository);
  const ref = 'refs/heads/' + branch;
  const localSha = localBranchSha(ref);
  if (localSha && localSha !== candidate) {
    fail('Local candidate ref differs from the saved candidate; nothing was invalidated.');
  }
  const remoteSha = remoteBranchSha(branch);
  if (remoteSha && remoteSha !== candidate) {
    fail('Remote candidate ref is a different SHA (' + remoteSha + '); refusing to delete another window’s candidate.');
  }
  if (remoteSha && !deleteRemote) {
    fail('Remote candidate exists at the confirmed SHA. Add --delete-remote only when the coordinator explicitly intends to void this published candidate.');
  }
  if (deleteRemote) {
    // Write the durable marker and remove the exact branch in one remote
    // transaction. A retry after an interrupted runner sees both or neither.
    const marker = invalidationRef(baseline, candidate);
    const args = ['push', '--atomic', '--force-with-lease=' + marker + ':'];
    const updates = [candidate + ':' + marker];
    await getLatestSuccessfulQaReleaseReceipt();
    if (remoteSha) {
      args.push('--force-with-lease=' + ref + ':' + candidate);
      updates.push(':' + ref);
    }
    git([...args, 'origin', ...updates], 'Record explicitly authorized QA candidate invalidation');
    if (remoteBranchSha(branch)) fail('Remote candidate ref changed during invalidation.');
  }
  if (localSha) git(['update-ref', '-d', ref, candidate], 'Invalidate explicitly confirmed local candidate');
  unlinkSync(stored.path);
  return {
    status: 'invalidated-candidate',
    baseline,
    branch,
    candidate,
    remoteRefDeleted: Boolean(remoteSha)
  };
}

async function recheckSelectedTasks(repository, tasks) {
  for (const task of tasks) {
    const pr = await api('/repos/' + repository + '/pulls/' + task.pr.number);
    const manifest = parseTaskManifest(pr.body);
    if (!manifest || manifest.id !== task.id || manifest.head !== task.head ||
        manifest.base !== task.prMergeBase || manifest.risk !== task.risk ||
        !equalPaths(manifest.requiredChecks, task.requiredChecks) ||
        !equalPaths(manifest.dependsOn, task.dependsOn)) {
      fail(task.id + ' no longer matches current READY evidence.');
    }
    const evidence = await fetchPrEvidence(repository, pr);
    const mergeBase = gitText(['merge-base', pr.base.sha, pr.head.sha], task.id + ' final PR merge base');
    if (!evaluateTaskEvidence({ pr: { ...pr, merge_base_sha: mergeBase }, manifest, ...evidence, repository }).ready ||
        !equalPaths(pathSetFromPrFiles(evidence.files), task.paths)) {
      fail(task.id + ' no longer matches current READY evidence.');
    }
  }
}

async function assembleReadyBatch(repository, baseline, { push = false } = {}) {
  const qaSourceReceipt = await requireCurrentQaBaseline(baseline);
  baseline = qaSourceReceipt.sourceSha;
  const branch = 'integration/qa-batch-' + baseline.slice(0, 12);
  const ref = 'refs/heads/' + branch;
  const stored = readCandidateReceipt(repository, baseline, branch);
  if (stored) return resumeCandidate(repository, baseline, branch, stored, { push });

  assertPushTarget(repository);
  const localSha = localBranchSha(ref);
  const remoteSha = remoteBranchSha(branch);
  if (localSha || remoteSha) {
    fail('A candidate ref already exists for this QA baseline but has no saved receipt. Refusing to overwrite or reconstruct it; inspect the existing candidate and resolve it explicitly.');
  }
  const pullRequests = await getOpenPrs(repository);
  const { ready, blocked, conflictAuditPullRequestNumbers, deployedPullRequests } =
    await collectReadyTasks(repository, baseline, pullRequests);
  if (!ready.length) {
    return { status: 'no-ready-tasks', repository, baseline, discoveredOpenPrs: pullRequests.length, includedTasks: [], blocked };
  }

  const selectedPullRequestNumbers = new Set(ready.map(task => task.pr.number));
  const contentConflictPullRequestNumbers = conflictAuditPullRequestNumbers
    .filter(number => !selectedPullRequestNumbers.has(number));

  await recheckSelectedTasks(repository, ready);
  const temp = mkdtempSync(join(tmpdir(), 'maomao-ready-prs-'));
  let candidate = null;
  try {
    for (let index = 0; index < ready.length; index++) {
      const task = ready[index];
      const record = { id: task.id, status: 'ready', prMergeBase: task.prMergeBase, head: task.head, paths: task.paths, dependsOn: task.dependsOn };
      writeFileSync(join(temp, String(index + 1).padStart(3, '0') + '.json'), JSON.stringify(record));
    }
    const result = spawnSync(process.execPath, [fileURLToPath(BATCH_SCRIPT), temp, baseline, branch, JSON.stringify(qaSourceReceipt)], {
      encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    });
    if (result.status === NO_CHANGES_EXIT && !result.error) {
      return {
        status: 'no-changes', repository, baseline, branch,
        discoveredOpenPrs: pullRequests.length, includedTasks: [],
        unchangedTasks: ready.map(task => ({ id: task.id, pr: task.pr.number, head: task.head })),
        blocked
      };
    }
    if (result.status !== 0 || result.error) {
      // Keep each path and conflict type from the assembler visible in the blocked result.
      const detail = String(result.stderr || result.error?.message || 'batch assembly failed')
        .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ').trim();
      return { status: 'blocked', repository, baseline, branch, includedTasks: [], blocked, assemblyError: detail };
    }
    const receipt = JSON.parse(result.stdout);
    candidate = receipt.candidate;

    let conflicts;
    try {
      conflicts = await runConflictAudit({
        repo: repository,
        base: baseline,
        head: candidate,
        ignorePullRequestNumbers: [...selectedPullRequestNumbers].filter(number => !deployedPullRequests.has(number)),
        checkContentConflicts: true,
        deployedPullRequests,
        contentConflictPullRequestNumbers
      });
    } catch (error) {
      git(['update-ref', '-d', ref, candidate], 'Remove candidate after incomplete ownership scan');
      candidate = null;
      throw error;
    }
    if (!conflicts.contentConflictChecksPerformed || conflicts.contentConflictCount) {
      git(['update-ref', '-d', ref, candidate], 'Remove rejected local candidate');
      candidate = null;
      return {
        status: 'blocked',
        repository,
        baseline,
        branch,
        includedTasks: [],
        blocked,
        ownershipConflicts: {
          exactPathOverlaps: conflicts.exactOverlapCount,
          contentConflicts: conflicts.contentConflictCount,
          sharedHotspots: conflicts.sharedHotspotCount,
          contentConflictChecksPerformed: conflicts.contentConflictChecksPerformed,
          contentConflictPullRequestNumbers: conflicts.contentConflictPullRequestNumbers,
          contentConflictSkippedPullRequestNumbers: conflicts.contentConflictSkippedPullRequestNumbers,
          findings: conflicts.findings
        }
      };
    }

    let finalQaSourceReceipt;
    try {
      // Recheck at the handoff boundary: a newer QA release during assembly invalidates this candidate.
      for (const task of receipt.tasks) verifyCandidateTaskProvenance(baseline, candidate, task);
      await recheckSelectedTasks(repository, ready);
      finalQaSourceReceipt = await requireCurrentQaBaseline(baseline);
    } catch (error) {
      git(['update-ref', '-d', ref, candidate], 'Remove candidate after QA baseline changed during assembly');
      candidate = null;
      throw error;
    }
    const includedTasks = receipt.tasks.map(task => ({
      id: task.id,
      prMergeBase: task.prMergeBase ?? task.prBase ?? task.base,
      head: task.head,
      paths: task.paths,
      dependsOn: task.dependsOn,
      pr: ready.find(item => item.id === task.id)?.pr ?? null
    }));
    const candidateReceipt = {
      version: 2,
      repository,
      baseline,
      branch,
      candidate,
      taskIds: receipt.tasks.map(task => task.id),
      tasks: receipt.tasks.map(task => ({
        id: task.id,
        prMergeBase: task.prMergeBase ?? task.prBase ?? task.base,
        head: task.head,
        paths: task.paths,
        dependsOn: task.dependsOn ?? [],
        prNumber: ready.find(item => item.id === task.id)?.pr?.number ?? null
      })),
      qaSourceReceipt: finalQaSourceReceipt,
      ownershipWarnings: conflicts.findings,
      contentConflictPullRequestNumbers: conflicts.contentConflictPullRequestNumbers,
      contentConflictSkippedPullRequestNumbers: conflicts.contentConflictSkippedPullRequestNumbers,
      blocked,
      createdAt: new Date().toISOString()
    };
    let savedReceiptPath;
    try {
      savedReceiptPath = writeCandidateReceipt(candidateReceipt);
    } catch (error) {
      git(['update-ref', '-d', ref, candidate], 'Remove candidate because its receipt could not be saved');
      candidate = null;
      throw error;
    }
    let pushStatus = 'not-requested';
    if (push) {
      const pushed = pushCandidate(repository, baseline, branch, candidate);
      pushStatus = pushed.alreadyPresent ? 'already-present' : 'created';
    }
    return {
      status: push ? 'pushed' : 'assembled-local',
      resumed: false,
      pushStatus,
      candidateReceiptPath: savedReceiptPath,
      qaSourceReceipt: finalQaSourceReceipt,
      repository,
      baseline,
      branch,
      candidate,
      candidateUrl: 'https://github.com/' + repository + '/tree/' + branch,
      includedTasks,
      ownershipWarnings: conflicts.findings,
      contentConflictPullRequestNumbers: conflicts.contentConflictPullRequestNumbers,
      contentConflictSkippedPullRequestNumbers: conflicts.contentConflictSkippedPullRequestNumbers,
      blocked
    };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

async function main() {
  const repository = process.env.GITHUB_REPOSITORY || DEFAULT_REPO;
  const [command, ...args] = process.argv.slice(2);
  if (command === 'register') return registerTask(repository, args);
  if (command === 'validate-baseline' || command === 'resolve-baseline') {
    if (args.length !== (command === 'validate-baseline' ? 1 : 0)) {
      fail('Usage: node scripts/engineering-qa-queue.mjs resolve-baseline | validate-baseline <qa-source-sha>');
    }
    const receipt = await requireCurrentQaBaseline(args[0]);
    console.log(JSON.stringify({ status: 'current-qa-baseline', baseline: receipt.sourceSha, qaSourceReceipt: receipt }, null, 2));
    return;
  }
  if (command === 'discover-archive') {
    const [baseline, rawRun, invalidation, ...extra] = args;
    if (extra.length || (rawRun && !/^[1-9][0-9]*$/.test(rawRun))) fail('Invalid archive discovery arguments.');
    console.log(JSON.stringify(await discoverCandidateArchive(repository, baseline, rawRun ? Number(rawRun) : undefined, invalidation), null, 2));
    return;
  }
  if (command === 'assemble') {
    const { baseline, push } = parseArgs(args);
    const receipt = await assembleReadyBatch(repository, baseline, { push });
    console.log(JSON.stringify(receipt, null, 2));
    if (receipt.status === 'blocked') process.exitCode = 2;
    return;
  }
  if (command === 'invalidate') {
    const [baseline, ...flags] = args;
    const confirmations = flags.filter(flag => flag.startsWith('--confirm-candidate='));
    const deleteRemote = flags.includes('--delete-remote');
    const extra = flags.filter(flag => !flag.startsWith('--confirm-candidate=') && flag !== '--delete-remote');
    const match = /^--confirm-candidate=([0-9a-f]{40})$/.exec(confirmations[0] ?? '');
    if (extra.length || confirmations.length !== 1 || !match) {
      fail('Usage: node scripts/engineering-qa-queue.mjs invalidate <qa-baseline-sha> --confirm-candidate=<candidate-sha> [--delete-remote]');
    }
    console.log(JSON.stringify(await invalidateCandidate(repository, baseline, match[1], { deleteRemote }), null, 2));
    return;
  }
  fail('Usage: npm run eng:register -- <PR-number> <TASK-ID> <F1|F2|F3|F4> "exact test check name" [...] [--depends-on=TASK-ID,TASK-ID] | resolve-baseline | validate-baseline <qa-source-sha> | discover-archive <qa-source-sha> [run-id] [invalidate-sha] | assemble [qa-baseline-sha] [--push] | invalidate <qa-baseline-sha> --confirm-candidate=<candidate-sha> [--delete-remote]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(clean(error?.message ?? error, 1600));
    process.exitCode = 1;
  });
}
