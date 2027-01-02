/**
 * Direct, QA-only MAOMAO release (bypasses GitHub Actions / Cloudflare Builds).
 *
 * Validate without deployment:
 *   node scripts/qa-direct-release.mjs
 *
 * Deploy ONLY existing QA workers, after complete regression and preflight:
 *   MAOMAO_QA_DEPLOY_CONFIRM=maomao-aw-qa-20261114 node scripts/qa-direct-release.mjs --deploy
 *
 * Update ONLY the existing QA web Worker when identity core is already initialized:
 *   MAOMAO_QA_DEPLOY_CONFIRM=maomao-aw-qa-20261114 node scripts/qa-direct-release.mjs --qa-only
 * The --qa-only mode never uploads or redeploys the identity core.
 *
 * Requires a full checkout of the approved isolated QA candidate branch, Node 22,
 * npm, Playwright Chromium, CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN.
 * Never touches main, mao, mao-auth-preview, curly-dream-324c or app.mao520.com.
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, writeSync } from 'node:fs';
import { evaluateQaSnapshot } from './qa-snapshot-policy.mjs';
import { assertPostUploadQaHttpReady } from './qa-postupload-readiness.mjs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getReleasePlan } from './qa-release-plan.mjs';
import { runLocalGate49 } from './qa-gate49-product-local.mjs';

const QA = 'maomao-aw-qa-20261114';
const CORE = 'maomao-identity-core';
const FOUNDER = 'MAO-OXHBDBWCOIHPBBYN';
const QA_DB = '4a24ce58079f468c87c2f75e107c4d1c';
const CORE_DB = 'e1b78d3813ae4a819841e8c5c3e9e8ec';
const QA_DO = '4a10d3dab4e16639445f4afdb0b7e5e2462cf06894cb4ae85f0ac3cd3cdba101';
const CORE_DO = 'dba114c7b0abd8e53d1d78e579924852b8e40907e50213634aeeaeb41ab51a98';
const LEGACY_BRANCH = 'integration/qa-mobile-push-private-on-v156-20261124';
const adaptive = process.env.QA_ADAPTIVE_RELEASE === '1';
const BRANCH = adaptive ? run('git', ['rev-parse','--abbrev-ref','HEAD'], true) : LEGACY_BRANCH;
if (adaptive) assert.match(BRANCH, /^(integration|qa)\/[a-zA-Z0-9/_-]+$/, 'Expected approved QA candidate branch');
// Release ONLY on the verified existing v156 QA Worker; never replace a newer QA build.
const MOBILE_QA_APPROVED_PREVIOUS_VERSION = 'ccccc66f-f154-4df8-971d-19af758c763d';
const QA_SETUP_OPEN = 'isolated_authority';
const QA_SETUP_CLOSED = 'disabled';
const TESTS = [
  ['npm', ['ci', '--no-audit', '--no-fund']],
  ['npm', ['run', 'test:storage:reliability']],
  ['npm', ['run', 'test:account:ui-candidate']],
  // Account evidence is issued only after the real account release gate and
  // encounter account-scope tests succeed. Never sign a standalone receipt.
  ['npm', ['run', 'test:encounter:account']],
  ['npm', ['run', 'test:integration:account-fanwai']],
  ['npm', ['run', 'test:tutorial']],
  ['npm', ['run', 'test:chat:contract']],
  ['node', ['--test', 'tests/api-config-tools.test.mjs']],
  ['node', ['--test', 'tests/api-settings-editorial.test.mjs']],
  ['node', ['--test', 'tests/chat-light-surfaces.test.mjs']],
  // Group chat governance, secret-game boundaries and receipt recovery are release blockers.
  // Run the dedicated suite early; the full Node suite remains a separate regression gate.
  ['npm', ['run', 'test:group:governance']],
  ['node', ['--test', 'tests/qa-cloud-settings-integration.test.mjs']],
  // The PWA navigation suite reads dist/index.html and dist/pwa-pages.json.
  // Build first so this works on a clean checkout, not only after an older build.
  ['npm', ['run', 'build']],
  // Editorial admin screen: existing actions, context recovery and design contract.
  ['node', ['--test', 'tests/admin-center-editorial.test.mjs']],
  ['node', ['--test', 'tests/admin-workspace.test.mjs']],
  // Verify real Workerd+SQLite and the protected admin page; synthetic identities only.
  ['node', ['tests/admin-cloud-workerd.runtime.mjs']],
  ['npm', ['run', 'test:encounter']],
  ['npm', ['run', 'test:eco:node']],
  ['npm', ['run', 'test:pwa:navigation']],
  // Full Node regression includes Playwright browser tests (group UI and gesture).
  // Provision Chromium AND its Linux shared libraries BEFORE browser tests.
  // A fresh Codespace may already have chrome-headless-shell but lack
  // libnspr4.so; plain "playwright install chromium" does not install OS deps.
  // Bounded segmented provisioning via the pinned CLI, like WebKit below.
  // An unbounded npx install can stall the whole release with no segment
  // evidence; this fails fast naming the phase that stalled.
  ['node', ['scripts/qa-install-chromium.mjs']],
  ['node', ['--test', 'tests/cafe-app-contract.test.mjs', 'tests/cafe-archive-entry.test.mjs', 'tests/cafe-growth-claim.test.mjs', 'tests/envelope-write-safety.test.mjs']],
  ['node', ['tests/cafe-partner-decision.browser.mjs']],
  ['node', ['tests/envelope-draft.browser.mjs']],
  ['node', ['--test', 'tests/story-storage-trust.test.mjs']],
  ['node', ['tests/story-save.browser.mjs']],
  ['node', ['--test', 'tests/travel-storage-trust.test.mjs', 'tests/cafe-save-reliability.test.mjs', 'tests/cafe-stock-writes.test.mjs']],
  ['node', ['tests/travel-storage.browser.mjs']],
  ['node', ['--test', 'tests/cooking-interaction-guard.test.mjs']],
  ['node', ['tests/cooking-interaction.browser.mjs']],
  ['node', ['tests/admin-cloud-mobile.browser.mjs']],
  ['node', ['tests/admin-center-editorial.browser.mjs']],
  ['node', ['tests/desktop-wallpaper-hd.browser.mjs']],
  ['node', ['tests/desktop-personalization.browser.mjs']],
  // Mandatory update/recovery gate: version fingerprint and stale executable rejection
  // are checked by postbuild/test:pwa:navigation, and network recovery in real Chromium.
  ['node', ['tests/desktop-app-navigation.browser.mjs']],
  ['node', ['tests/pwa-route-cache-recovery.browser.mjs']],
  ['node', ['tests/pwa-cross-release-upgrade.browser.mjs']],
  ['node', ['tests/desktop-icon-geometry.browser.mjs']],
  // Keep the same required pinned WebKit installation, but bound a stalled installer.
  ['node', ['scripts/qa-install-webkit.mjs']],
  // WebKit iPhone emulation on Linux; distinct from physical iOS device acceptance.
  ['node', ['tests/admin-cloud-ios-webkit.mjs']],
  ['node', ['--input-type=module', '-e', "process.env.ADMIN_BROWSER='webkit';await import('./tests/admin-center-editorial.browser.mjs')"]],
  ['node', ['tests/api-config-mobile.browser.mjs']],
  ['node', ['tests/api-settings-editorial-browser.mjs']],
  // Run the browser gesture gate before the expensive full 1000+ test Node suite:
  // failures should stop early, never consume repeated full-suite minutes.
  ['npm', ['run', 'test:encounter:browser']],
  ['npm', ['run', 'test:eco:browser']],
  ['npm', ['run', 'test:role:avatars:browser']],
  // Music now-playing visual QA must pass before replacing static assets on the existing QA Worker.
  ['node', ['tests/music-mobile-browser.mjs']],
  ['node', ['tests/reading-coreading-mobile.browser.mjs']],
  // Chat whitespace and iMessage layout must pass on real built pages at 375/390/430px.
  ['node', ['tests/chat-light-surfaces-browser.mjs']],
  // A full Node suite catches regressions outside the narrower account/chat scripts.
  // Keep complete Node discovery and every assertion. On the same 4-core runner,
  // 2026-12-30 exact-baseline comparison: 2 workers 1423.82s, 3 workers 983.00s,
  // all 3865 identical tests passed, zero failures/cancellations/skips. Four workers failed.
  // The first real release must still pass the full, unchanged test inventory.
  ['node', ['--test', '--test-concurrency=3']],
  ['npm', ['run', 'gate:encounter']],
  ['npm', ['run', 'test:fanwai:browser:build']]
];

export { gateTimeoutMs, gateFailureRecord };

// Child processes never inherit formal gate49 proof material. Gate49's own
// helper runs in this process and reads process.env directly; its test
// shards already use an explicit allowlist. Deploy credentials are stripped
// too, except for the explicit Wrangler upload calls that require them.
export function sanitizedChildEnv(env = process.env, { keepDeployCredentials = false } = {}) {
  const out = {...env};
  delete out.SEALED_QA_GATE_FD;
  // Only the release process may select scope. Child tests use independent fixtures.
  delete out.QA_TRUSTED_SCOPE;
  delete out.QA_REQUIRE_FULL;
  for (const key of Object.keys(out)) {
    if (key.startsWith('QA_GATE49_')) delete out[key];
  }
  if (!keepDeployCredentials) {
    delete out.CLOUDFLARE_API_TOKEN;
    delete out.CLOUDFLARE_ACCOUNT_ID;
    delete out.GH_TOKEN;
    delete out.GITHUB_TOKEN;
  }
  return out;
}
// Optional numeric progress, only through the isolated runner's separate FD.
// No command line, output, credentials or test data can leave here. Telemetry
// is never evidence of validation or permission to publish.
function gateTelemetry(number, total, status, elapsedMs) {
  if (process.env.SEALED_QA_GATE_FD !== '3') return;
  try { writeSync(3, 'QA_GATE_PROGRESS:'+number+':'+total+':'+status+':'+elapsedMs+'\n'); } catch (_) {}
}
function run(command, args, quiet = false, options = {}) {
  const env = sanitizedChildEnv(process.env, options);
  if (command === 'node' && args.length===2 && args[0]==='--test' && args[1]==='--test-concurrency=3') {
    // Gate 49 still discovers and runs the entire original Node suite. The
    // wrapper may retry only exact known intermittent browser files, once,
    // after every file verdict and aggregate count has been verified.
    args=['scripts/qa-full-regression.mjs'];
  }
  const started = performance.now();
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env,
    encoding: 'utf8',
    timeout: gateTimeoutMs(command, args),
    killSignal: 'SIGTERM',
    // Subprocess stdout and stderr still go only to the sealed log; do not
    // inherit the parent's separate progress channel or its flag.
    stdio: quiet ? ['pipe','pipe','pipe','ignore'] : ['inherit','inherit','inherit','ignore'],
    shell: false
  });
  if (result.status !== 0 || result.error) {
    const record = gateFailureRecord(command, args, result, performance.now() - started);
    console.error('QA_GATE_FAILED:' + JSON.stringify(record));
    throw new Error(record.category + ' failed (exit ' + record.exit +
      (record.timedOut ? ', timed out after ' + record.elapsedMs + 'ms of ' + record.budgetMs + 'ms budget' : '') +
      '): ' + (result.error?.message || (quiet ? result.stderr?.slice(0, 240) : '')));
  }
  return quiet ? String(result.stdout || '').trim() : '';
}

// Every gate command gets a finite budget so a stall fails fast naming its
// segment instead of hanging until an outer job timeout kills the whole
// release with no located cause. Budgets sit well above observed healthy
// durations (prep total ~84s; build ~13s); they bound stalls, they do not
// weaken any assertion. Gate 49 keeps its own internal 30-minute shard cap.
function gateTimeoutMs(command, args) {
  const joined = args.join(' ');
  if (command === 'npm' && args[0] === 'ci') return 300_000;
  if (command === 'npm' && joined === 'run build') return 300_000;
  if (joined.includes('qa-install-chromium') || joined.includes('qa-install-webkit')) return 420_000;
  if (joined.includes('qa-full-regression')) return 35 * 60_000;
  if (command === 'git') return 120_000;
  return 600_000;
}
// Desensitized structured failure record: category, exit/signal, elapsed and
// budget only. Never command output, paths beyond the script name, or data.
function gateFailureRecord(command, args, result, elapsedMs) {
  const script = args.find(a => /^scripts\/[\w.-]+\.mjs$/.test(a)) || null;
  const category = command === 'npm' && args[0] === 'ci' ? 'install-deps'
    : args.join(' ') === 'run build' ? 'build'
    : script ? script.slice('scripts/'.length, -'.mjs'.length)
    : command === 'npm' ? 'npm-' + (args[1] || 'run')
    : command;
  return {
    category,
    exit: result?.status ?? null,
    signal: result?.signal ?? null,
    timedOut: result?.error?.code === 'ETIMEDOUT',
    elapsedMs: Math.round(elapsedMs),
    budgetMs: gateTimeoutMs(command, args)
  };
}

function assertQaCandidate({ allowPinned = false } = {}) {
  // Start of every release is strict: this isolated mobile-push QA branch
  // must be the exact tested head; no changes to Worker identity or production.
  // Only AFTER all real tests pass, QA-only may deploy its immutable tested
  // snapshot if other windows added new commits on top while tests were running.
  const localSha = run('git', ['rev-parse', 'HEAD'], true);
  const remoteLine = run('git', ['ls-remote', '--heads', 'origin', BRANCH], true);
  const [remoteSha, remoteRef] = remoteLine.split(/\s+/);
  assert.equal(remoteRef, 'refs/heads/' + BRANCH, 'Unexpected remote branch ref');
  let remoteDescendsFromCandidate = false;
  if (allowPinned && localSha !== remoteSha) {
    // Fetch only the QA branch; never check it out, merge, reset, or update dist.
    run('git', ['fetch', '--quiet', '--no-tags', 'origin', BRANCH], true);
    const fetchedSha = run('git', ['rev-parse', 'FETCH_HEAD'], true);
    assert.equal(fetchedSha, remoteSha,
      'Remote QA HEAD changed during ancestry verification; stop this release safely');
    try {
      run('git', ['merge-base', '--is-ancestor', localSha, remoteSha], true);
      remoteDescendsFromCandidate = true;
    } catch {
      // Missing history / rewritten branch / git error must all fail closed.
    }
  }
  const candidate = evaluateQaSnapshot({
    candidateSha: localSha,
    remoteSha,
    allowPinned,
    remoteDescendsFromCandidate
  });
  if (candidate.mode === 'tested-snapshot') {
    console.log('QA snapshot is verified at ' + localSha +
      '; newer candidate commits are queued for the NEXT release: ' + remoteSha);
  }
  return candidate;
}

function assertLatestGitHead() {
  // Do not waste test time on a stale checkout at the START of the release.
  assertQaCandidate();
}

function assertReadyForUpload({ allowPinned = false } = {}) {
  // npm/Vite/browser tests must not silently alter tracked source files.
  assertQaCandidate({ allowPinned });
  assert.equal(run('git', ['status', '--porcelain'], true), '',
    'Tests altered the checkout: refusing to upload uncommitted source');
  // Wrangler serves the Vite build, not the unbuilt checkout.
  for (const path of [
    'dist/index.html', 'dist/account/index.html',
    'dist/account/bootstrap.html', 'dist/account/account.js',
    'dist/account/bootstrap.js', 'dist/account/ivory-entry.css',
    'dist/chat/chat/chat-detail.html',
    'dist/settings/cloud-push.html',
    'dist/shared/js/role-life-sync.js',
    'dist/shared/js/cloud-push-client.js'
  ]) {
    assert.ok(existsSync(path), 'QA Vite asset missing after build: ' + path);
  }
}

// The receipt is embedded only in the already-built QA assets. It contains
// a source commit, never credentials, user data, account IDs or API keys.
function stampQaBuildReceipt() {
  const sourceCommit = run('git', ['rev-parse', 'HEAD'], true);
  assert.match(sourceCommit, /^[0-9a-f]{40}$/, 'QA build commit is invalid');
  writeFileSync('dist/qa-build-receipt.json',
    JSON.stringify({ sourceCommit }) + '\n');
  return sourceCommit;
}

async function readCurrentQaSource() {
  const response = await fetch('https://preview.mao520.com/qa-build-receipt.json?baseline=' + Date.now(), {
    cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(15000)
  });
  assert.equal(response.status, 200, 'Current QA source receipt unavailable');
  const data = await response.json();
  assert.match(data?.sourceCommit || '', /^[0-9a-f]{40}$/, 'Current QA source receipt invalid');
  return data.sourceCommit;
}

async function verifyOwnerQaOrigin(expectedCommit) {
  // Unlike workers.dev-only smoke tests, this validates the actual phone URL.
  // The query makes each release check cache-distinct without touching user data.
  const url = 'https://preview.mao520.com/qa-build-receipt.json?commit=' + expectedCommit;
  const response = await readOnlyFetch(url, {
    method: 'GET',
    cache: 'no-store',
    redirect: 'manual',
    headers: { accept: 'application/json' },
    timeoutMs: 15000
  });
  assert.equal(response.status, 200, 'The owner QA domain did not serve the build receipt');
  const receipt = await response.json().catch(() => null);
  assert.equal(receipt?.sourceCommit, expectedCommit,
    'preview.mao520.com is serving a different QA build than the tested git SHA');
}

function secretNames(settings) {
  return (settings?.bindings || [])
    .filter(binding => binding.type === 'secret_text')
    .map(binding => binding.name)
    .sort();
}

function verifyQaRuntimeVars(bindings, plannedVars, { allowClosingSetup = false } = {}) {
  const live = (bindings || []).filter(binding => binding.type === 'plain_text');
  const seen = new Set();
  // QA preflight only. Accept one exact pair transition from the founder pilot.
  // All other bindings, including the model and free limit, must stay identical.
  const before=Object.fromEntries(live.map(b=>[b.name,b.text]));
  const pilot='MAO_CLOUD_ROLE_QA_PILOT', executor='MAO_CLOUD_ROLE_EXECUTOR';
  const transition=allowClosingSetup && before[pilot]==='true' && before[executor]==='false' &&
    plannedVars[pilot]==='false' && plannedVars[executor]==='true' &&
    before.MAO_IDENTITY_MODE==='delegated_preview' && before.MAO_QA_IDENTITY_SETUP==='disabled' &&
    before.MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED==='true' &&
    before.MAO_CLOUD_ROLE_MODEL==='@cf/ibm-granite/granite-4.0-h-micro' &&
    before.AUTONOMY_MODEL_BACKEND==='workers_ai';
  if(plannedVars[executor]==='true'){
    assert.ok(before[pilot]&&before[executor],'Missing QA role execution mode');
    assert.equal(before.MAO_CLOUD_ROLE_FREE_HARD_LIMIT_REVIEWED,'true');
    assert.equal(before.MAO_CLOUD_ROLE_MODEL,'@cf/ibm-granite/granite-4.0-h-micro');
    assert.equal(plannedVars[pilot],'false');
  }
  for (const setting of live) {
    assert.ok(!seen.has(setting.name), 'Duplicated QA runtime variable: ' + setting.name);
    seen.add(setting.name);
    assert.ok(Object.prototype.hasOwnProperty.call(plannedVars, setting.name),
      'An existing QA runtime variable is missing from the release config: ' + setting.name);
    const next = plannedVars[setting.name];
    const canClose = allowClosingSetup &&
      setting.name === 'MAO_QA_IDENTITY_SETUP' &&
      setting.text === QA_SETUP_OPEN && next === QA_SETUP_CLOSED;
    if (!canClose && !(transition && [pilot,executor].includes(setting.name))) {
      assert.equal(next, setting.text,
        'Release would unexpectedly change the existing QA runtime variable: ' + setting.name);
    }
  }
}

function preflightCheckout() {
  assert.equal(run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], true), BRANCH,
    'Only the approved isolated QA candidate branch may be used for the QA release');
  const origin = run('git', ['remote', 'get-url', 'origin'], true);
  assert.match(origin, /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)Bella0960\/(?:MAOMAO|q7v2k9n4x6r8)(?:\.git)?\/?$/, 'Unexpected repository origin');
  // A clean local branch can still be stale: never release an older candidate HEAD.
  assertLatestGitHead();
  assert.equal(run('git', ['status', '--porcelain'], true), '', 'Checkout must be clean');
  for (const path of ['package-lock.json', 'worker.js', 'vite.config.js']) {
    assert.ok(existsSync(path), 'Missing complete repository file: ' + path);
  }
  const qa = JSON.parse(readFileSync('wrangler.qa.jsonc', 'utf8'));
  const core = JSON.parse(readFileSync('wrangler.qa-identity-core.jsonc', 'utf8'));
  assert.equal(qa.name, QA);
  assert.equal(core.name, CORE);
  for (const config of [qa, core]) {
    assert.equal(config.main, 'worker.js');
    assert.equal(config.compatibility_date, '2026-10-27');
    assert.equal(config.keep_vars, true);
    assert.deepEqual(config.durable_objects?.bindings,
      [{ name: 'CLOUD_DB', class_name: 'CloudDatabase' }]);
    assert.equal(config.migrations?.[0]?.tag, 'v1');
    assert.ok(!['mao', 'mao-auth-preview', 'curly-dream-324c'].includes(config.name));
    assert.equal(config.routes, undefined, 'Custom routes are forbidden for QA');
    assert.equal(config.route, undefined, 'Custom routes are forbidden for QA');
    assert.equal(config.custom_domains, undefined, 'Custom domains are forbidden for QA');
    assert.equal(config.zone_id, undefined, 'Production zone bindings are forbidden for QA');
    assert.equal(config.zone_name, undefined, 'Production zone bindings are forbidden for QA');
    assert.ok(!JSON.stringify(config).toLowerCase().includes('mao520.com'), 'Production domains are forbidden for QA');
  }
  assert.equal(qa.workers_dev, true,
    'The sole QA testing URL must remain enabled on workers.dev');
  assert.equal(core.workers_dev, false,
    'The isolated identity core must never acquire a public workers.dev URL');
  assert.equal(qa.preview_urls, false, 'QA must not generate extra preview URLs');
  assert.equal(core.preview_urls, false, 'Identity core preview URLs must remain disabled');
  assert.equal(qa.assets?.binding, 'ASSETS');
  assert.equal(qa.assets?.run_worker_first, true);
  assert.equal(core.assets, undefined);
  assert.deepEqual(qa.services, [{ binding: 'MAO_IDENTITY_AUTHORITY', service: CORE }]);
  assert.equal(qa.vars?.MAO_IDENTITY_MODE, 'delegated_preview');
  assert.equal(qa.vars?.MAO_IDENTITY_AUTHORITY_MODE, 'existing_worker');
  assert.equal(qa.vars?.MAO_QA_AUTHORITY_WORKER, CORE);
  assert.ok([QA_SETUP_OPEN, QA_SETUP_CLOSED].includes(qa.vars?.MAO_QA_IDENTITY_SETUP),
    'QA setup must be explicitly opened for first bootstrap or disabled afterward');
  assert.equal(core.vars?.MAO_IDENTITY_MODE, 'local');
  assert.equal(core.vars?.MAO_QA_ISOLATED_IDENTITY_CORE, 'true');
  assert.equal(core.vars?.MAO_QA_FOUNDER_ID, FOUNDER);
}

// Only retry read-only checks. No deployment or mutation is ever retried here.
async function readOnlyFetch(url, options = {}, consume = response => response) {
  const {timeoutMs = 20000, ...init} = options;
  const method = init.method || 'GET';
  if (method !== 'GET' && !(method === 'POST' &&
      /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[0-9a-f]{32}\/workers\/durable_objects\/namespaces\/[0-9a-f]{32}\/query\/v2$/.test(url) &&
      JSON.parse(init.body).queries.every(q => /^SELECT\s/i.test(q.sql) && !/[;]/.test(q.sql)))) {
    throw new Error('Retry helper accepts read-only requests only');
  }
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {...init, signal: AbortSignal.timeout(timeoutMs)});
      if ([429, 502, 503, 504].includes(response.status) && attempt < 3) {
        await response.body?.cancel().catch(() => {});
      } else {
        return await consume(response);
      }
    } catch (error) {
      const transient = error?.name === 'TimeoutError' || error?.name === 'AbortError' ||
        /fetch failed|terminated|ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|UND_ERR_(CONNECT_TIMEOUT|SOCKET|BODY_TIMEOUT)/i.test(
          String(error?.message) + ' ' + String(error?.cause?.code));
      if (!transient || attempt >= 3) throw error;
    }
    console.log('QA read-only network retry ' + attempt + '/2');
    await new Promise(resolve => setTimeout(resolve, attempt * 1200));
  }
}

async function cloudflare(path, body) {
  const account = String(process.env.CLOUDFLARE_ACCOUNT_ID || '');
  const token = String(process.env.CLOUDFLARE_API_TOKEN || '');
  assert.match(account, /^[0-9a-f]{32}$/, 'Cloudflare account ID is required');
  assert.ok(token.length >= 20, 'Cloudflare API token is required');
  const { response, result } = await readOnlyFetch(
    'https://api.cloudflare.com/client/v4/accounts/' + account + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: 'Bearer ' + token,
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    }, async response => ({response, result: await response.json()}));
  if (!response.ok || result.success !== true) {
    throw new Error('Read-only Cloudflare preflight failed at ' + path +
      ' (HTTP ' + response.status + ')');
  }
  return result.result;
}

async function liveWorkerVersion(name) {
  const result = await cloudflare('/workers/scripts/' + name + '/deployments');
  const deployments = Array.isArray(result?.deployments) ? result.deployments :
    Array.isArray(result) ? result : [];
  const latest = deployments[0];
  const versions = latest?.versions;
  assert.ok(Array.isArray(versions) && versions.length === 1 &&
    Number(versions[0].percentage) === 100,
    'Cannot verify a single fully active deployment for ' + name);
  const versionId = String(versions[0].version_id || '');
  assert.match(versionId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    'Cloudflare returned an invalid deployed version for ' + name);
  return { versionId, source: String(latest.source || '') };
}

async function qaHttpSmoke(coreInitialized) {
  // Check the exact URL used by the owner, not merely Cloudflare metadata.
  // These requests are anonymous, read-only, and never transmit credentials.
  const origin = 'https://maomao-aw-qa-20261114.miamor520000.workers.dev';
  const paths = [
    '/api/admin/bootstrap/status',
    '/account/index.html',
    '/account/account.js?v=20261221-qa-optional-email-label',
    '/account/account.css?v=20261220-ivory-auth',
    '/account/bootstrap.html',
    '/account/bootstrap.js?v=20261116-qa1'
  ];
  const responses = await Promise.all(paths.map((path, index) =>
    readOnlyFetch(origin + path, {
      method: 'GET', redirect: 'manual', cache: 'no-store',
      headers: { accept: index === 0 ? 'application/json' : '*/*' },
      timeoutMs: 15000
    })
  ));
  const [statusResponse, loginResponse, loginJsResponse, loginCssResponse,
    bootstrapHtmlResponse, bootstrapJsResponse] = responses;
  assert.equal(statusResponse.status, 200, 'QA status endpoint did not return HTTP 200');
  const status = await statusResponse.json();
  assert.equal(status?.ok, true, 'QA status endpoint did not confirm success');
  assert.equal(status.identityMode, 'delegated', 'QA account mode mismatch');
  assert.equal(status.qaIdentityCore, true,
    'QA login page is not linked to the isolated identity core');
  assert.equal(status.identityAuthorityConnected, true, 'QA core is not reachable');
  assert.equal(status.identityAuthorityInitialized, coreInitialized,
    'QA identity initialization did not match the pre-deployment DB check');
  assert.equal(status.initialized, coreInitialized, 'QA bootstrap status is inconsistent');
  assert.equal(status.configured, true, 'QA identity core did not report ready configuration');
  assert.equal(status.signInReady, coreInitialized,
    'QA login readiness does not match the initialized identity core');
  assert.equal(status.qaSetupAllowed, !coreInitialized,
    'QA one-time setup state does not match the identity core');
  assert.equal(loginResponse.status, 200, 'QA login document did not return HTTP 200');
  const loginHtml = await loginResponse.text();
  assert.ok(/<form\b[^>]*\bid=["']loginForm["']/i.test(loginHtml),
    'The existing QA login form is missing from the served HTML');
  const loginScriptRefs = [...loginHtml.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)];
  const expectedLoginScript = new URL(paths[2], origin);
  assert.ok(loginScriptRefs.some(([, href]) => {
    const url = new URL(href, origin + '/account/index.html');
    const versions = url.searchParams.getAll('v');
    return url.origin === origin && url.pathname === expectedLoginScript.pathname &&
      versions.length === 1 && versions[0] === expectedLoginScript.searchParams.get('v');
  }), 'QA login HTML is still referencing cached older JavaScript');
  // Vite may fingerprint or merge stylesheets. Verify what the login HTML
  // actually loads rather than requiring the pre-build CSS href to survive.
  const cssRefs = [...loginHtml.matchAll(
    /<link\b(?=[^>]*\brel=["']stylesheet["'])[^>]*\bhref=["']([^"']+)["'][^>]*>/gi
  )].map(match => match[1]);
  assert.ok(cssRefs.length > 0, 'QA login HTML does not load a stylesheet');
  const renderedCss = await Promise.all(cssRefs.map(async href => {
    const url = new URL(href, origin + '/account/index.html');
    assert.equal(url.origin, origin, 'QA login stylesheet must be same-origin');
    assert.ok(url.pathname.toLowerCase().endsWith('.css'),
      'QA login stylesheet URL is not CSS');
    const response = await readOnlyFetch(url.href, {
      method: 'GET', redirect: 'manual', cache: 'no-store',
      timeoutMs: 15000
    });
    assert.equal(response.status, 200, 'QA linked stylesheet did not return HTTP 200');
    return response.text();
  }));
  for (const [response, label] of [
    [loginJsResponse, 'QA login JavaScript'],
    [loginCssResponse, 'QA login stylesheet'],
    [bootstrapHtmlResponse, 'QA founder setup HTML'],
    [bootstrapJsResponse, 'QA founder setup JavaScript']
  ]) {
    assert.equal(response.status, 200, label + ' did not return HTTP 200');
  }
  const [loginJs, loginCss, bootstrapHtml, bootstrapJs] = await Promise.all([
    loginJsResponse.text(), loginCssResponse.text(),
    bootstrapHtmlResponse.text(), bootstrapJsResponse.text()
  ]);
  // Vite/esbuild may rewrite string quotes in the served bundle, so match the
  // call contract (subtitle toggle with the qa-login-hint class) regardless of
  // whether the minifier emitted single or double quotes.
  assert.ok(/subtitle\.classList\.toggle\(\s*['"]qa-login-hint['"]/.test(loginJs),
    'QA-only password warning JavaScript is stale or missing');
  const loginWarningRule = /#loginPanel\s*>\s*\.lead\.qa-login-hint\s*\{[^}]*\bdisplay\s*:\s*block\b/;
  assert.match(loginCss, loginWarningRule, 'QA login source stylesheet is stale or missing');
  assert.ok(renderedCss.some(css => loginWarningRule.test(css)),
    'QA login HTML does not actually load the password warning style');
  assert.ok(bootstrapHtml.includes('id="bootstrapUsernameLabel"') &&
    bootstrapHtml.includes('./bootstrap.js?v=20261116-qa1'),
    'QA founder setup form or versioned script is stale or missing');
  assert.ok(bootstrapJs.includes('usernameField.maxLength = qaSetup ? 28 : 24'),
    'QA setup cannot accept the existing founder permanent ID');
  console.log('Original QA login/setup HTML, scripts, CSS and identity status verified.');
}

function verifiedAccountCounts(item, name) {
  // Missing/invalid Cloudflare SQL evidence is NOT evidence of an empty DB.
  assert.equal(item?.meta?.rows_written, 0,
    'Cannot prove Cloudflare account query was read-only: ' + name);
  const row = item?.rows?.[0];
  assert.ok(Array.isArray(row) && row.length === 3,
    'Cloudflare account query returned incomplete SQL counts: ' + name);
  const [total, matchCell, adminCell] = row;
  const matches = total === 0 && matchCell === null ? 0 : matchCell;
  const admins = total === 0 && adminCell === null ? 0 : adminCell;
  assert.ok(Number.isSafeInteger(total) && total >= 0 &&
    Number.isSafeInteger(matches) && matches >= 0 && matches <= total &&
    Number.isSafeInteger(admins) && admins >= 0 && admins <= total,
    'Cloudflare account counts are invalid or unverified: ' + name);
  return { total, matches, admins };
}

async function verifyWorkerPublicRoutes() {
  const [qa, core] = await Promise.all([
    cloudflare('/workers/scripts/' + QA + '/subdomain'),
    cloudflare('/workers/scripts/' + CORE + '/subdomain')
  ]);
  assert.equal(qa?.enabled, true,
    'The original QA workers.dev test entry is disabled');
  assert.equal(qa?.previews_enabled, false,
    'Unexpected extra QA preview URLs are enabled');
  assert.equal(core?.enabled, false,
    'The isolated identity core is unexpectedly public on workers.dev');
  assert.equal(core?.previews_enabled, false,
    'The isolated identity core is unexpectedly public through preview URLs');
}


function verifiedCoreAccountState({ total, matches, admins }, setupState) {
  assert.ok(total === 0 || (matches === 1 && admins === 1),
    'The isolated identity core contains conflicting accounts');
  assert.equal(setupState, total === 0 ? QA_SETUP_OPEN : QA_SETUP_CLOSED,
    'QA bootstrap lifecycle mismatch: close setup after the founder is initialized');
  return total > 0;
}

// The gateway may never enable delegated social before its isolated authority
// is actually migrated. A code verification or planned config is not live proof.
// All SQL here is SELECT-only; no records, account IDs or secrets are emitted.
async function verifySocialCoreReadiness(core, binding, initialized) {
  assert.ok(initialized, 'Social identity core must be initialized');
  for (const [key, expected] of [
    ['MAO_IDENTITY_MODE', 'local'],
    ['MAO_QA_ISOLATED_IDENTITY_CORE', 'true'],
    ['MAO_SOCIAL_ENABLED', 'true'],
    ['MAO_SOCIAL_E2EE_ENABLED', 'true'],
    ['MAO_SOCIAL_CHAT_ENABLED', 'false'],
    ['MAO_QA_ENROLLMENT_ENABLED', 'true']
  ]) {
    const value = binding(core, key);
    assert.ok(value?.type === 'plain_text' && value.text === expected,
      'Social identity core runtime not ready: ' + key);
  }
  const result = await cloudflare(
    '/workers/durable_objects/namespaces/' + CORE_DB + '/query/v2',
    { durable_object_id: CORE_DO, queries: [{
      sql: 'SELECT (SELECT COUNT(*) FROM schema_migrations WHERE version IN (?, ?, ?)), (SELECT COUNT(*) FROM sqlite_master WHERE type = ? AND name IN (?, ?, ?, ?, ?, ?, ?)), (SELECT COUNT(*) FROM mao_accounts WHERE role = ?)',
      params: ['0017_mao_social', '0018_mao_social_e2ee', '0019_mao_social_e2ee_media',
        'table', 'mao_social_codes', 'mao_social_requests', 'mao_social_friends',
        'mao_social_blocks', 'mao_social_messages', 'mao_social_e2ee_keys', 'mao_social_e2ee_media',
        'super_admin']
    }] });
  const item = result?.results?.[0];
  assert.equal(item?.meta?.rows_written, 0, 'Cannot prove social core readiness query was read-only');
  const row = item?.rows?.[0];
  assert.ok(Array.isArray(row) && row.length === 3 &&
    row[0] === 3 && row[1] === 7 && row[2] === 1,
    'Social identity core migrations or sole administrator not verified');
}

async function cloudflarePreflight({ requireSocialReady = true } = {}) {
  await verifyWorkerPublicRoutes();
  const [qa, core] = await Promise.all([
    cloudflare('/workers/scripts/' + QA + '/settings'),
    cloudflare('/workers/scripts/' + CORE + '/settings')
  ]);
  const binding = (settings, name) => settings.bindings?.find(x => x.name === name);
  assert.equal(binding(qa, 'CLOUD_DB')?.namespace_id, QA_DB);
  assert.equal(binding(core, 'CLOUD_DB')?.namespace_id, CORE_DB);
  assert.equal(binding(qa, 'MAO_EXPECTED_FOUNDER_ID')?.type, 'secret_text');
  assert.equal(binding(qa, 'MAO_IDENTITY_BRIDGE_SECRET')?.type, 'secret_text');
  assert.equal(binding(qa, 'DEVICE_SECRET_PEPPER')?.type, 'secret_text');
  assert.equal(binding(qa, 'VAPID_PRIVATE_KEY')?.type, 'secret_text');
  for (const name of ['MAO_SUPER_ADMIN_BOOTSTRAP_SECRET', 'DEVICE_SECRET_PEPPER']) {
    assert.equal(binding(core, name)?.type, 'secret_text',
      'Isolated core missing QA-only ' + name + '; configure securely before deployment');
  }
  const originalQaSecrets = secretNames(qa);
  const originalCoreSecrets = secretNames(core);
  const qaSetupState = JSON.parse(readFileSync('wrangler.qa.jsonc', 'utf8')).vars?.MAO_QA_IDENTITY_SETUP;
  const currentService = binding(qa, 'MAO_IDENTITY_AUTHORITY')?.service;
  assert.ok([CORE, 'maomao-001-identity-gateway-20261114'].includes(currentService),
    'Unexpected identity service binding');
  let coreInitialized = null;
  for (const [name, namespace, object] of [
    [QA, QA_DB, QA_DO], [CORE, CORE_DB, CORE_DO]
  ]) {
    const result = await cloudflare(
      '/workers/durable_objects/namespaces/' + namespace + '/query/v2',
      { durable_object_id: object, queries: [{
        sql: 'SELECT COUNT(*), SUM(CASE WHEN id=? AND role=? AND status=? THEN 1 ELSE 0 END), SUM(CASE WHEN role=? AND status=? THEN 1 ELSE 0 END) FROM mao_accounts',
        params: [FOUNDER, 'super_admin', 'active', 'super_admin', 'active']
      }] });
    const { total, matches, admins } =
      verifiedAccountCounts(result?.results?.[0], name);
    if (name === QA) {
      assert.ok(total >= 1 && matches === 1 && admins === 1,
        'The original QA founder/admin no longer matches');
    } else {
      // A legitimate second ordinary user must not prevent future QA upgrades.
      // The founder and sole active administrator still have to match exactly.
      coreInitialized = verifiedCoreAccountState({ total, matches, admins }, qaSetupState);
    }
    console.log('Read-only verified ' + name + ': accounts=' + total +
      ', founder matches=' + matches + ', active admins=' + admins);
  }
  assert.equal(typeof coreInitialized, 'boolean', 'Cannot verify QA identity core state');
  if (requireSocialReady && JSON.parse(readFileSync('wrangler.qa.jsonc', 'utf8')).vars?.MAO_DELEGATED_SOCIAL_ENABLED === 'true') {
    await verifySocialCoreReadiness(core, binding, coreInitialized);
  }
  verifyQaRuntimeVars(qa.bindings,
    JSON.parse(readFileSync('wrangler.qa.jsonc', 'utf8')).vars,
    { allowClosingSetup: coreInitialized });
  return { coreInitialized, originalQaSecrets, originalCoreSecrets };
}

async function verifyCoreMaintenanceIsolation() {
  const domains = await cloudflare('/workers/domains');
  assert.ok(Array.isArray(domains), 'Cannot verify Worker domain inventory');
  const app = domains.find(domain => domain.hostname === 'app.mao520.com');
  assert.equal(app?.service, 'curly-dream-324c', 'App route changed; recheck production isolation');
  assert.ok(!domains.some(domain => domain.service === CORE ||
    (domain.service === QA && domain.hostname !== 'preview.mao520.com')),
  'QA identity or gateway is reachable on an unexpected custom domain');
  const names = ['curly-dream-324c', 'mao-auth-preview', 'mao'];
  const settings = await Promise.all(names.map(name => cloudflare('/workers/scripts/' + name + '/settings')));
  for (const [i, configuration] of settings.entries()) {
    assert.ok(Array.isArray(configuration.bindings), 'Cannot verify bindings for ' + names[i]);
    assert.ok(!configuration.bindings.some(binding => binding.namespace_id === CORE_DB ||
      binding.namespace_id === QA_DB || binding.service === CORE ||
      (names[i] !== 'curly-dream-324c' && binding.service === QA)),
    'Public Worker depends on QA storage or authority: ' + names[i]);
  }
  assert.equal(settings[0].bindings.find(binding => binding.name === 'MAO_APP_CUTOVER_ENABLED')?.text,
    'false', 'App forwarding must be disabled for independent QA core maintenance');
}

async function maintainQaIdentityCore() {
  assert.ok(adaptive, 'Run maintenance from an approved integration/ or qa/ branch');
  assert.equal(process.env.MAOMAO_QA_CORE_CONFIRM, CORE, 'Confirm the exact QA identity core name');
  preflightCheckout();
  const receiptPath = process.env.MAOMAO_QA_CORE_RECOVERY_RECEIPT;
  assert.ok(receiptPath, 'Supply the independent recovery receipt path');
  const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
  const currentCommit = run('git', ['rev-parse', 'HEAD'], true);
  assert.equal(receipt.candidate, currentCommit);
  assert.equal(receipt.worker, CORE);
  assert.match(receipt.archiveSha256 || '', /^[0-9a-f]{64}$/);
  assert.ok(typeof receipt.archiveLocation === 'string' && receipt.archiveLocation &&
    typeof receipt.keyLocation === 'string' && receipt.keyLocation &&
    receipt.archiveLocation !== receipt.keyLocation && receipt.restoreVerified === true,
  'Record the verified archive and separately controlled recovery credential locations');
  const [coreBefore, qaBefore] = await Promise.all([liveWorkerVersion(CORE), liveWorkerVersion(QA)]);
  assert.equal(receipt.coreVersion, coreBefore.versionId, 'Recovery receipt does not match the live core version');
  await verifyCoreMaintenanceIsolation();
  const proof = await cloudflarePreflight({ requireSocialReady: false });
  assert.equal(proof.coreInitialized, true, 'Existing QA administrator must be initialized');
  const liveSource = await readCurrentQaSource();
  run('git', ['merge-base', '--is-ancestor', liveSource, currentCommit]);
  const before = await Promise.all([liveWorkerVersion(CORE), liveWorkerVersion(QA)]);
  assert.equal(before[0].versionId, coreBefore.versionId, 'Identity core changed during preflight');
  assert.equal(before[1].versionId, qaBefore.versionId, 'QA gateway changed during preflight');
  run('npx', ['--yes', 'wrangler@4.161.0', 'deploy', '--config', 'wrangler.qa-identity-core.jsonc'], false, { keepDeployCredentials: true });
  const [coreAfter, qaAfter, core] = await Promise.all([
    liveWorkerVersion(CORE), liveWorkerVersion(QA), cloudflare('/workers/scripts/' + CORE + '/settings')
  ]);
  assert.notEqual(coreAfter.versionId, coreBefore.versionId);
  assert.equal(qaAfter.versionId, qaBefore.versionId, 'QA gateway changed during core maintenance');
  assert.deepEqual(secretNames(core), proof.originalCoreSecrets);
  const binding = (configuration, name) => configuration.bindings.find(item => item.name === name);
  assert.equal(binding(core, 'CLOUD_DB')?.namespace_id, CORE_DB);
  await verifyWorkerPublicRoutes();
  const probe = await readOnlyFetch('https://preview.mao520.com/api/admin/bootstrap/status', {
    headers: { 'cache-control': 'no-cache' }
  }, async response => ({ ok: response.ok, payload: await response.json() }));
  assert.equal(probe.ok && probe.payload?.ok && probe.payload?.initialized, true,
    'Existing preview identity status did not confirm core startup');
  await verifySocialCoreReadiness(core, binding, true);
  console.log('QA identity core upgraded and verified: ' + coreAfter.versionId);
}

const isGate49Entry = ([command, args]) => command === 'node' &&
  args.length === 2 && args[0] === '--test' && args[1] === '--test-concurrency=3';

// The one gate loop shared by the normal release path and the formal core
// adapter. Without a plan every gate runs its original command unchanged.
// With a trusted formal plan, gate 49 alone runs the sharded proof; the
// other 50 gates keep their original commands and assertions. A gate is
// recorded only after it actually passes.
async function runGateSequence(selected, { plan = null, collectGates = false, standard = false } = {}) {
  const gates = [];
  const failedGates = [];
  let gateNumber = 0;
  for (const entry of selected) {
    const [command, args] = entry;
    gateNumber++;
    const gateStart = performance.now();
    gateTelemetry(gateNumber, selected.length, 'start', 0);
    try {
      if (plan && gateNumber === 49 && isGate49Entry(entry)) {
        await runLocalGate49({ plan });
      } else {
        run(command, args);
      }
      if (standard && command === 'node' && args.join(' ') === 'scripts/qa-install-chromium.mjs' && existsSync('tests/moments-publication.browser.mjs')) {
        run('node', ['tests/moments-publication.browser.mjs']);
      }
      gateTelemetry(gateNumber, selected.length, 'pass', Math.round(performance.now()-gateStart));
      gates.push({ number: gateNumber, total: selected.length, status: 'pass' });
    } catch (error) {
      gateTelemetry(gateNumber, selected.length, 'fail', Math.round(performance.now()-gateStart));
      if (!collectGates) throw error;
      failedGates.push(gateNumber);
      // Raw subprocess output stays in the sealed runner. A failed gate
      // is never converted into success or permission to deploy.
      console.error('QA diagnostic gate ' + gateNumber + ' failed: ' + error.message);
    }
  }
  return { gates, failedGates };
}

// The one QA web publish tail shared by the normal QA-only path and the
// formal core adapter: re-check versions and origin immediately before the
// Wrangler upload, then verify the deployed Worker, bindings and origin.
async function publishQaWeb({ qaPrevious, coreVersion, baselineSource, coreInitialized, originalQaSecrets, allowPinned }) {
  // Do not switch QA's old authority until the isolated core is configured.
  // QA-only can publish the tested snapshot on a clean fast-forward history.
  // Full --deploy (which can touch identity core) remains exact-HEAD-only.
  assertReadyForUpload({ allowPinned });
  // Re-check immediately before Wrangler upload. This narrows the race window
  // and protects both the existing phone build and its identity authority.
  const [qaCurrent, coreCurrent] = await Promise.all([
    liveWorkerVersion(QA), liveWorkerVersion(CORE)
  ]);
  assert.equal(qaCurrent.versionId, qaPrevious.versionId,
    'QA Worker changed after preflight; refusing to replace a newer deployment');
  assert.equal(coreCurrent.versionId, coreVersion.versionId,
    'QA identity authority changed after preflight; refusing unsafe QA deployment');
  if (baselineSource) assert.equal(await readCurrentQaSource(), baselineSource,
    'QA source changed before upload; refusing to replace a newer candidate');
  const testedCommit = stampQaBuildReceipt();
  run('npx', ['--yes', 'wrangler@4', 'deploy', '--config', 'wrangler.qa.jsonc'], false, { keepDeployCredentials: true });
  const qaVersion = await liveWorkerVersion(QA);
  // A music-only release must not advance any identity-core deployment.
  const coreAfter = await liveWorkerVersion(CORE);
  assert.equal(coreAfter.versionId, coreVersion.versionId,
    'Identity core changed unexpectedly during QA web release');
  await verifyWorkerPublicRoutes();
  assert.notEqual(qaVersion.versionId, qaPrevious.versionId,
    'QA deployment version did not advance');
  assert.equal(qaVersion.source, 'wrangler',
    'QA latest deployment is not a Wrangler release');
  const qa = await cloudflare('/workers/scripts/' + QA + '/settings');
  const qaBinding = name => qa.bindings?.find(x => x.name === name);
  verifyQaRuntimeVars(qa.bindings,
    JSON.parse(readFileSync('wrangler.qa.jsonc', 'utf8')).vars);
  assert.deepEqual(secretNames(qa), originalQaSecrets,
    'Existing QA secrets changed during deployment: keep the original push and account credentials');
  assert.equal(qaBinding('AI')?.type, 'ai', 'Existing QA AI binding was lost');
  assert.equal(qaBinding('ASSETS')?.type, 'assets', 'Existing QA web assets binding was lost');
  assert.equal(qaBinding('CLOUD_DB')?.namespace_id, QA_DB);
  assert.equal(qaBinding('MAO_IDENTITY_AUTHORITY')?.service, CORE);
  assert.equal(qaBinding('MAO_IDENTITY_MODE')?.text, 'delegated_preview');
  assert.equal(qaBinding('MAO_IDENTITY_AUTHORITY_MODE')?.text, 'existing_worker');
  assert.equal(qaBinding('MAO_QA_AUTHORITY_WORKER')?.text, CORE);
  assert.equal(qaBinding('MAO_QA_IDENTITY_SETUP')?.text,
    JSON.parse(readFileSync('wrangler.qa.jsonc', 'utf8')).vars?.MAO_QA_IDENTITY_SETUP);
  // Only these two read-only HTTP checks may retry during edge propagation.
  // All critical identity/DB/binding/Worker version proofs above stay strict.
  // Every attempt must validate BOTH login readiness and exact owner-domain SHA.
  const ready = await assertPostUploadQaHttpReady(async () => {
    await qaHttpSmoke(coreInitialized);
    await verifyOwnerQaOrigin(testedCommit);
  });
  console.log('Post-deployment QA HTTP readiness verified in ' +
    ready.attempts + ' bounded attempt(s).');
  console.log('Cloudflare active QA identity core version: ' + coreVersion.versionId);
  console.log('Cloudflare active QA Worker version: ' + qaVersion.versionId);
  console.log('QA published tested git SHA: ' + run('git', ['rev-parse', 'HEAD'], true));
  console.log('QA deployed to the EXISTING Worker. Test bootstrap/login and disable one-time setup.');
}

// Formal core adapter entry points. These are module functions for the
// trusted controller only; they add no CLI flag and no way to skip a gate.
export async function formalPreflight({ candidate, baseline }) {
  assert.match(candidate || '', /^[0-9a-f]{40}$/, 'Formal candidate is invalid');
  assert.match(baseline || '', /^[0-9a-f]{40}$/, 'Formal baseline is invalid');
  assert.equal(run('git', ['rev-parse', 'HEAD'], true), candidate,
    'Formal candidate HEAD mismatch');
  assert.notEqual(candidate, baseline, 'Candidate already deployed; refusing a duplicate release');
  // Retain every original static guard: approved branch and exact remote
  // head, origin identity, clean complete checkout, candidate config and
  // bindings, and the ban on production routes/domains.
  preflightCheckout();
  assert.equal(process.env.MAOMAO_QA_DEPLOY_CONFIRM, QA,
    'Set MAOMAO_QA_DEPLOY_CONFIRM to the exact existing QA Worker name');
  assert.equal(await readCurrentQaSource(), baseline,
    'QA source does not match the approved formal baseline');
  await cloudflarePreflight();
  const [qa, core] = await Promise.all([liveWorkerVersion(QA), liveWorkerVersion(CORE)]);
  return { source: baseline, qaVersionId: qa.versionId, coreVersionId: core.versionId, lane: 'core' };
}

export async function runFormalGates({ plan }) {
  assert.equal(TESTS.length, 51, 'Formal core requires the original 51 gates');
  assert.ok(isGate49Entry(TESTS[48]), 'Gate 49 is not the original full Node suite');
  assert.equal(run('git', ['rev-parse', 'HEAD'], true), plan?.bindings?.candidate,
    'Formal candidate HEAD mismatch');
  const { gates } = await runGateSequence(TESTS, { plan, standard: true });
  assert.equal(gates.length, 51, 'Formal core gate list is incomplete');
  // Stamp the QA build receipt only after every gate actually passed.
  assert.equal(stampQaBuildReceipt(), plan.bindings.candidate,
    'QA build receipt does not match the formal candidate');
  return gates;
}

export async function formalPublish({ plan, snapshot }) {
  const candidate = plan?.bindings?.candidate;
  assert.match(candidate || '', /^[0-9a-f]{40}$/, 'Formal candidate is invalid');
  assert.equal(snapshot?.source, plan.bindings.baseline, 'Formal snapshot baseline mismatch');
  assert.equal(snapshot?.lane, 'core', 'Formal snapshot lane mismatch');
  assert.equal(run('git', ['rev-parse', 'HEAD'], true), candidate,
    'Formal candidate HEAD mismatch');
  assert.equal(process.env.MAOMAO_QA_DEPLOY_CONFIRM, QA,
    'Set MAOMAO_QA_DEPLOY_CONFIRM to the exact existing QA Worker name');
  // Reuse the original target, version and origin protections immediately
  // before upload; never overwrite a newer release or a changed core.
  assert.equal(await readCurrentQaSource(), snapshot.source,
    'QA source changed before upload; refusing to replace a newer candidate');
  const { coreInitialized, originalQaSecrets } = await cloudflarePreflight();
  assert.equal(coreInitialized, true,
    'Refusing QA-only release until the existing isolated identity core is initialized');
  const [qaPrevious, corePrevious] = await Promise.all([
    liveWorkerVersion(QA), liveWorkerVersion(CORE)
  ]);
  assert.equal(qaPrevious.versionId, snapshot.qaVersionId,
    'QA Worker changed after preflight; refusing to replace a newer deployment');
  assert.equal(corePrevious.versionId, snapshot.coreVersionId,
    'QA identity authority changed after preflight; refusing unsafe QA deployment');
  await publishQaWeb({
    qaPrevious, coreVersion: corePrevious, baselineSource: snapshot.source,
    coreInitialized, originalQaSecrets, allowPinned: true
  });
  return { candidate, qaOnly: true, originVerified: true };
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === '--qa-core-only') {
    await maintainQaIdentityCore();
    return;
  }
  const qaOnly = process.argv.includes('--qa-only');
  const deploy = qaOnly || process.argv.includes('--deploy');
  const flags = process.argv.slice(2);
  const diagnoseGuards = flags.length === 1 && flags[0] === '--diagnose-guards';
  const diagnoseAfterTests = flags.length === 1 && flags[0] === '--diagnose-after-tests';
  assert.ok(flags.length <= 1 && flags.every(x =>
    x === '--deploy' || x === '--qa-only' || x === '--diagnose-guards' || x === '--diagnose-after-tests'),
    'Unsupported or conflicting release arguments');
  // Read-only segmented reproduction of the exact post-test safety contracts.
  // Never provides deploy credentials, changes Workers, DBs, secrets or identity.
  // Deliberately runs before the costly full release gate.
  if (diagnoseGuards || diagnoseAfterTests) {
    const labelError = error => {
      const message = String(error?.message || '');
      const allowlist = [
        ['candidate-ref', /Unexpected remote branch ref|QA snapshot|candidate HEAD|Remote QA HEAD/],
        ['working-tree', /Checkout must be clean|Tests altered the checkout/],
        ['qa-assets', /QA Vite asset missing/],
        ['identity-binding', /identity service binding|runtime variable|runtime binding|QA bootstrap lifecycle/],
        ['account-proof', /Cloudflare account counts|founder\/admin no longer matches|identity core contains conflicting accounts/],
        ['qa-route', /workers\.dev|preview URLs|QA core is not reachable/],
        ['login-js-version', /login HTML is still referencing cached older JavaScript/],
        ['login-css', /login source stylesheet|login HTML does not actually load|QA login stylesheet/],
        ['login-form', /existing QA login form is missing/],
        ['setup-html', /QA founder setup|QA setup cannot accept/],
        ['http-status', /HTTP 200|QA status endpoint/],
        ['cloudflare-api', /Read-only Cloudflare preflight failed/],
        ['transient-network', /fetch failed|ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|AbortError/],
        ['version-drift', /QA Worker was deployed by another release|QA identity core changed while tests ran/],
        ['qa-identity-state', /QA account mode|QA identity|QA login readiness|QA one-time setup|QA bootstrap status|QA login page/],
        ['identity-core-state', /isolated identity core|identity initialization/],
        ['source', /Unexpected repository origin|Only the approved isolated QA candidate branch/]
      ];
      return allowlist.find(([, pattern]) => pattern.test(message))?.[0] || 'unclassified';
    };
    const check = async (name, callback) => {
      try {
        const result = await callback();
        console.log('QA_GUARD_DIAG_OK:' + name);
        return result;
      } catch (error) {
        console.error('QA_GUARD_DIAG_FAIL:' + name + ':' + labelError(error));
        throw new Error('QA read-only diagnostic stopped; detailed evidence kept private');
      }
    };
    await check('candidate', () => preflightCheckout());
    const before = await check('worker-versions-before', async () => Promise.all([
      liveWorkerVersion(QA), liveWorkerVersion(CORE)
    ]));
    if (diagnoseAfterTests) {
      // Reproduce the exact full candidate test sequence, then inspect the
      // post-test safety state. No upload, no Worker write and no passwords.
      await check('full-test-suite', async () => {
        for (let gate = 0; gate < TESTS.length; gate++) {
          const [command, args] = TESTS[gate];
          try {
            run(command, args);
          } catch (error) {
            // Fixed numeric index only. Never print command arguments,
            // private test output or environment values in public logs.
            console.error('QA_GUARD_DIAG_GATE_FAILED:' + (gate + 1));
            throw error;
          }
        }
      });
      await check('built-assets', () => assertReadyForUpload());
    }
    const proof = await check('cloudflare-preflight', cloudflarePreflight);
    await check('login-http-smoke', () => qaHttpSmoke(proof.coreInitialized));
    if (!diagnoseAfterTests) {
      await check('dependencies', () => run('npm', ['ci', '--no-audit', '--no-fund'], true));
      await check('vite-build', () => run('npm', ['run', 'build'], true));
      await check('built-assets', () => assertReadyForUpload());
    }
    await check('worker-versions-after', async () => {
      const after = await Promise.all([
        liveWorkerVersion(QA), liveWorkerVersion(CORE)
      ]);
      assert.equal(after[0].versionId, before[0].versionId,
        'QA Worker was deployed by another release while tests ran');
      assert.equal(after[1].versionId, before[1].versionId,
        'QA identity core changed while tests ran');
    });
    console.log(diagnoseAfterTests
      ? 'QA_GUARD_DIAG_PASS:after-full-tests'
      : 'QA_GUARD_DIAG_PASS:read-only');
    return;
  }
  preflightCheckout();
  // Fail fast on a missing explicit QA-only confirmation or Cloudflare access,
  // instead of burning an entire expensive test suite before discovering it.
  let qaBaseline = null;
  let coreBaseline = null;
  let baselineSource = null;
  let releasePlan = {mode:'standard',lane:'core',budgetMin:[8,15],tests:[],reasons:[]};
  if (deploy) {
    assert.equal(process.env.MAOMAO_QA_DEPLOY_CONFIRM, QA,
      'Set MAOMAO_QA_DEPLOY_CONFIRM to the exact existing QA Worker name');
    [qaBaseline, coreBaseline] = await Promise.all([
      liveWorkerVersion(QA), liveWorkerVersion(CORE)
    ]);
    if (qaOnly && !adaptive) {
      assert.equal(qaBaseline.versionId, MOBILE_QA_APPROVED_PREVIOUS_VERSION,
        'The isolated QA Worker no longer matches the approved v156 baseline; refusing to overwrite a newer release');
    }
    console.log('Pinned existing QA Worker version before tests: ' + qaBaseline.versionId);
  }
  if (adaptive) assert.ok(!deploy || qaOnly, 'Adaptive release is QA-only');
  if (adaptive && (qaOnly || !deploy)) {
    baselineSource = await readCurrentQaSource();
    releasePlan = getReleasePlan(baselineSource, run('git',['rev-parse','HEAD'],true));
    if (deploy) assert.notEqual(baselineSource, run('git',['rev-parse','HEAD'],true),
      'Candidate already deployed; refusing a duplicate release');
    if (process.env.QA_REQUIRE_FULL === '1' ||
        process.env.QA_TRUSTED_SCOPE !== '1') {
      // No trusted scope (or full explicitly required): core lane, all gates.
      releasePlan = {mode:'standard',lane:'core',budgetMin:[8,15],tests:[],
        reasons:['trusted scope absent or full required: core lane']};
    }
    // A scoped plan is only usable with a sane, non-empty test selection.
    // Anything else fails closed to the full standard suite; the risk lane
    // can narrow tests only inside the trusted scope, never delete gates
    // from the core/standard plan.
    if (releasePlan.mode !== 'standard' &&
        (!Array.isArray(releasePlan.tests) || !releasePlan.tests.length ||
         releasePlan.tests.some(file => !/^[a-zA-Z0-9._-]+\.mjs$/.test(file)) ||
         !['express','normal'].includes(releasePlan.lane))) {
      releasePlan = {mode:'standard',lane:'core',budgetMin:[8,15],tests:[],
        reasons:['invalid scoped plan: fail closed to core lane']};
    }
    // Fail before spending time on tests if the existing QA target is not healthy.
    if (qaOnly) await cloudflarePreflight();
  }
  console.log('Validating original MAOMAO QA candidate; production is never targeted.');
  console.log('QA_TEST_PLAN:' + releasePlan.mode);
  console.log('QA_TEST_LANE:' + (releasePlan.lane || 'core') +
    ' budgetMin=' + (releasePlan.budgetMin || [8,15]).join('-'));
  for (const reason of releasePlan.reasons || [])
    console.log('QA_TEST_LANE_REASON:' + reason);
  const selected = releasePlan.mode === 'presentation' || releasePlan.mode === 'module'
    ? [
        ['npm',['ci','--no-audit','--no-fund']],
        ['node',['--test','tests/qa-release-plan.test.mjs','tests/account-cutover-guard.test.mjs',
          'tests/storage-quota-reliability.test.mjs','tests/qa-surface-policy.test.mjs',
          ...(releasePlan.tests.includes('qa-local-search.browser.mjs') ? ['tests/group-social-settings-contract.test.mjs','tests/chat-light-surfaces.test.mjs','tests/chat-search-index-parity.test.mjs'] : []),
          ...(releasePlan.tests.includes('music-storage.browser.mjs') ? ['tests/music-duration-display.test.mjs','tests/music-data-integrity.test.mjs'] : [])]],
        ['npm',['run','build']],
        ['npm',['run','test:pwa:navigation']],
        ['node',['scripts/qa-install-chromium.mjs']],
        ...(releasePlan.tests.includes('chat-file-legacy-label.browser.test.mjs') ? [['node',['scripts/qa-install-webkit.mjs']]] : []),
        ...releasePlan.tests.map(file => ['node',['tests/'+file]]),
        ...['desktop-app-navigation.browser.mjs','desktop-icon-geometry.browser.mjs']
          .filter(file => !releasePlan.tests.includes(file)).map(file => ['node',['tests/'+file]])
      ] : TESTS;
  // The fixed QA verify runner requests a full diagnostic sweep without
  // deployment credentials. Never collect/continue on a deploy path.
  const collectGates = !deploy && releasePlan.mode === 'standard' &&
    process.env.SEALED_VERIFY_COLLECT_GATES === '1';
  const { failedGates } = await runGateSequence(selected, {
    collectGates, standard: releasePlan.mode === 'standard'
  });
  if (failedGates.length) {
    console.error('QA_DIAGNOSTIC_FAILED_GATES:' + failedGates.join(','));
    throw new Error('Required QA gates failed during diagnostic verification');
  }
  console.log('Node, Vite and Chromium tests passed.');
  if (!deploy) {
    console.log('Validation only. No Cloudflare release attempted.');
    return;
  }
  const { coreInitialized, originalQaSecrets, originalCoreSecrets } =
    await cloudflarePreflight();
  const [corePrevious, qaPrevious] = await Promise.all([
    liveWorkerVersion(CORE), liveWorkerVersion(QA)
  ]);
  // Another release may have completed while the full suite was running.
  // Never overwrite it with this older, though tested, candidate.
  assert.equal(qaPrevious.versionId, qaBaseline.versionId,
    'QA Worker was deployed by another release while tests ran; refusing to overwrite it');
  assert.equal(corePrevious.versionId, coreBaseline.versionId,
    'QA identity core changed while tests ran; refusing to use stale identity evidence');
  let coreVersion = corePrevious;
  if (qaOnly) {
    assert.equal(coreInitialized, true,
      'Refusing QA-only release until the existing isolated identity core is initialized');
    console.log('QA-only release: identity core will remain untouched.');
  } else {
    assertReadyForUpload();
    run('npx', ['--yes', 'wrangler@4', 'deploy', '--config', 'wrangler.qa-identity-core.jsonc'], false, { keepDeployCredentials: true });
    coreVersion = await liveWorkerVersion(CORE);
    await verifyWorkerPublicRoutes();
    assert.notEqual(coreVersion.versionId, corePrevious.versionId,
      'Identity core deployment version did not advance');
    assert.equal(coreVersion.source, 'wrangler',
      'Identity core latest deployment is not a Wrangler release');
    const core = await cloudflare('/workers/scripts/' + CORE + '/settings');
    const coreBinding = name => core.bindings?.find(x => x.name === name);
    assert.deepEqual(secretNames(core), originalCoreSecrets,
      'QA identity core secrets changed during deployment');
    assert.equal(coreBinding('CLOUD_DB')?.namespace_id, CORE_DB);
    assert.equal(coreBinding('MAO_IDENTITY_MODE')?.text, 'local', 'Core identity mode did not deploy');
    assert.equal(coreBinding('MAO_QA_ISOLATED_IDENTITY_CORE')?.text, 'true', 'Isolated QA identity mode did not deploy');
    assert.equal(coreBinding('MAO_QA_FOUNDER_ID')?.text, FOUNDER, 'QA founder continuity config did not deploy');
    for (const name of ['MAO_SUPER_ADMIN_BOOTSTRAP_SECRET', 'DEVICE_SECRET_PEPPER']) {
      assert.equal(coreBinding(name)?.type, 'secret_text',
        'Core QA-only secret lost after deploy: ' + name);
    }
  }
  assertReadyForUpload({ allowPinned: qaOnly });
  await publishQaWeb({
    qaPrevious, coreVersion, baselineSource, coreInitialized,
    originalQaSecrets, allowPinned: qaOnly
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error('QA release stopped:', error.message);
    process.exitCode = 1;
  });
}
