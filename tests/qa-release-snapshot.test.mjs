import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateQaSnapshot } from '../scripts/qa-snapshot-policy.mjs';
import { readFileSync } from 'node:fs';

const candidate = 'a'.repeat(40);
const later = 'b'.repeat(40);

// Both the original strict runner and the verify-only diagnostic runner must
// execute every required gate before stamping and deploying a tested artifact.
function requiredGateLoop(script) {
  const legacy = script.indexOf('for (const [command, args] of TESTS) run(command, args);');
  const diagnostic = script.indexOf('for (const [index, [command, args]] of TESTS.entries()) {');
  const adaptive = script.indexOf('await runGateSequence(selected, {');
  assert.equal(Number(legacy >= 0) + Number(diagnostic >= 0) + Number(adaptive >= 0), 1,
    'the release script must have exactly one mandatory release test-gate loop');
  if (adaptive >= 0) {
    const select = script.indexOf("const selected = releasePlan.mode === 'presentation'");
    assert.ok(select >= 0 && select < adaptive);
    const selection = script.slice(select, adaptive);
    assert.match(selection, /\]\s*:\s*TESTS;/, 'standard or unknown risk must retain all TESTS');
    assert.match(selection, /releasePlan\.tests\.map/);
    assert.match(selection, /'npm',\s*\['run','build'\]/);
    assert.match(selection, /'npm',\s*\['run','test:pwa:navigation'\]/);
    // The shared gate loop runs every selected gate's original command;
    // only gate 49 with a trusted formal plan runs the sharded proof.
    assert.match(script, /async function runGateSequence\(selected, \{ plan = null/);
    assert.match(script, /for \(const entry of selected\) \{[\s\S]*?if \(plan && gateNumber === 49 && isGate49Entry\(entry\)\) \{\s*await runLocalGate49\(\{ plan \}\);\s*\} else \{\s*run\(command, args\);/);
    assert.match(script, /getReleasePlan\(baselineSource, run\('git',\['rev-parse','HEAD'\],true\)\)/);
    assert.ok(adaptive < script.indexOf('if (!deploy) {', adaptive), 'selected checks must execute before upload');
  }
  if (diagnostic >= 0) {
    assert.match(script, /const collectTestFailures = !deploy && process\.env\.SEALED_VERIFY_COLLECT_GATES === '1'/);
    assert.match(script, /if \(!collectTestFailures \|\| index === 0\) throw error/);
    assert.match(script, /if \(failedTestGates\.length\) \{/);
    assert.ok(script.indexOf('if (failedTestGates.length) {') <
      script.indexOf('if (!deploy) {'), 'failed diagnostic gates must stop release before upload');
  }
  return Math.max(legacy, diagnostic, adaptive);
}

test('QA release uses the exact tested candidate when heads match', () => {
  assert.deepEqual(evaluateQaSnapshot({ candidateSha: candidate, remoteSha: candidate }), {
    mode: 'current', candidateSha: candidate, remoteSha: candidate
  });
});

test('QA-only may publish a fully tested candidate if remote ONLY fast-forwarded', () => {
  const result = evaluateQaSnapshot({
    candidateSha: candidate, remoteSha: later,
    allowPinned: true, remoteDescendsFromCandidate: true
  });
  assert.equal(result.mode, 'tested-snapshot');
  assert.equal(result.candidateSha, candidate);
  assert.equal(result.remoteSha, later);
});

test('normal release must reject stale snapshots even with good ancestry', () => {
  assert.throws(() => evaluateQaSnapshot({
    candidateSha: candidate, remoteSha: later,
    remoteDescendsFromCandidate: true
  }), /strict release requires the latest/);
});

test('QA-only must refuse force-push, rewritten or unrelated history', () => {
  for (const value of [undefined, false]) {
    assert.throws(() => evaluateQaSnapshot({
      candidateSha: candidate, remoteSha: later,
      allowPinned: true, remoteDescendsFromCandidate: value
    }), /history changed or diverged/);
  }
});

test('rejects invalid or missing candidate and remote SHA', () => {
  for (const args of [
    { candidateSha: 'invalid', remoteSha: later },
    { candidateSha: candidate, remoteSha: '' },
    { candidateSha: candidate, remoteSha: later.slice(1) }
  ]) {
    assert.throws(() => evaluateQaSnapshot(args), /verified commit SHAs/);
  }
});

test('QA release retains all existing gates and verifies the phone-facing domain', () => {
  const script = readFileSync(new URL('../scripts/qa-direct-release.mjs', import.meta.url), 'utf8');
  const afterTests = requiredGateLoop(script);
  const stamp = script.indexOf('const testedCommit = stampQaBuildReceipt();');
  const publish = script.indexOf("run('npx', ['--yes', 'wrangler@4', 'deploy', '--config', 'wrangler.qa.jsonc'], false, { keepDeployCredentials: true });");
  const publishCall = script.indexOf('await publishQaWeb({', afterTests);
  assert.ok(afterTests > 0 && afterTests < publishCall && stamp < publish);
  assert.match(script, /assertLatestGitHead\(\);/);
  assert.match(script, /assertReadyForUpload\(\{ allowPinned \}\);/);
  assert.match(script, /originalQaSecrets, allowPinned: qaOnly/);
  assert.match(script, /await cloudflarePreflight\(\)/);
  assert.match(script, /await qaHttpSmoke\(coreInitialized\)/);
  assert.match(script, /await verifyOwnerQaOrigin\(testedCommit\)/);
  assert.match(script, /https:\/\/preview\.mao520\.com\/qa-build-receipt\.json\?commit=/);
  assert.match(script, /JSON\.stringify\(\{ sourceCommit \}\)/);
});

test('QA explicit confirmation and live deployment baselines run BEFORE costly tests', () => {
  const script = readFileSync(new URL('../scripts/qa-direct-release.mjs', import.meta.url), 'utf8');
  const confirm = script.indexOf('if (deploy) {\n    assert.equal(process.env.MAOMAO_QA_DEPLOY_CONFIRM');
  // The read-only diagnostic intentionally checks versions before the release
  // path. Verify the versions used by the REAL deploy branch, not the first
  // matching call anywhere in the source text.
  const baseline = script.indexOf('liveWorkerVersion(QA), liveWorkerVersion(CORE)', confirm);
  const suite = requiredGateLoop(script);
  assert.ok(confirm >= 0 && confirm < baseline && baseline < suite);
  assert.match(script, /if \(!deploy\) \{/);
});

test('QA release refuses concurrent Worker and identity-core deployments', () => {
  const script = readFileSync(new URL('../scripts/qa-direct-release.mjs', import.meta.url), 'utf8');
  const suite = requiredGateLoop(script);
  const baselineCheck = script.indexOf('qaPrevious.versionId, qaBaseline.versionId');
  const coreBaselineCheck = script.indexOf('corePrevious.versionId, coreBaseline.versionId');
  const beforeUploadCheck = script.indexOf('qaCurrent.versionId, qaPrevious.versionId');
  const coreBeforeUploadCheck = script.indexOf('coreCurrent.versionId, coreVersion.versionId');
  const publish = script.indexOf("run('npx', ['--yes', 'wrangler@4', 'deploy', '--config', 'wrangler.qa.jsonc'], false, { keepDeployCredentials: true });");
  const publishCall = script.indexOf('await publishQaWeb({', suite);
  assert.ok(suite < baselineCheck && suite < coreBaselineCheck);
  assert.ok(baselineCheck < publishCall && coreBaselineCheck < publishCall);
  // Inside the shared publish tail the before-upload rechecks still run
  // immediately before the Wrangler upload.
  assert.ok(beforeUploadCheck < publish && coreBeforeUploadCheck < publish);
  assert.match(script, /QA Worker was deployed by another release while tests ran/);
  assert.match(script, /QA identity authority changed after preflight/);
});

test('QA-only still never deploys identity core and full release does not accept pinned stale HEAD', () => {
  const script = readFileSync(new URL('../scripts/qa-direct-release.mjs', import.meta.url), 'utf8');
  assert.match(script, /if \(qaOnly\) \{/);
  assert.match(script, /if \(qaOnly\) \{[\s\S]*?\} else \{[\s\S]*?wrangler\.qa-identity-core\.jsonc/);
  assert.match(script, /assertReadyForUpload\(\{ allowPinned \}\);/);
  assert.match(script, /originalQaSecrets, allowPinned: qaOnly/);
  assert.match(script, /preflightCheckout\(\);/);
});
