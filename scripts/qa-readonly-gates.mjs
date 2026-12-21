import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';

const signatures = new Set([
  ['npm', 'run', 'test:tutorial'],
  ['npm', 'run', 'test:chat:contract'],
  ['node', '--test', 'tests/api-config-tools.test.mjs'],
  ['node', '--test', 'tests/api-settings-editorial.test.mjs'],
  ['node', '--test', 'tests/chat-light-surfaces.test.mjs'],
  ['npm', 'run', 'test:group:governance'],
  ['node', '--test', 'tests/qa-cloud-settings-integration.test.mjs'],
  ['node', '--test', 'tests/admin-center-editorial.test.mjs'],
  ['node', '--test', 'tests/admin-workspace.test.mjs']
].map(args => JSON.stringify(args)));

function isQaReadonlyGate(gate) {
  return Array.isArray(gate) && Array.isArray(gate[1]) &&
    signatures.has(JSON.stringify([gate[0], ...gate[1]]));
}

export function canOverlapQaReadonlyGates(gate, next, {
  mode, parallelism = availableParallelism(), serial = process.env.QA_SERIAL_READONLY_GATES === '1'
} = {}) {
  // Only adjacent explicitly audited source/VM-only commands. Unknown
  // commands, packages, installs, builds, receipt writers, runtime checks,
  // browsers and the complete Node regression are serialized as before.
  return mode === 'standard' && !serial && parallelism >= 4 &&
    isQaReadonlyGate(gate) && isQaReadonlyGate(next);
}

export function qaGateElapsed(start, end = performance.now()) {
  return Math.max(1, Math.round(end - start));
}

export function runReadonlyQaGate([command, args]) {
  const started = performance.now();
  // These audited checks do not use the deployment token. Keep it and
  // the account ID out of the asynchronous test subprocess environment.
  // NODE_TEST_CONTEXT must not suppress discovery when the runner is
  // independently exercised from a Node test fixture.
  const { CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, NODE_TEST_CONTEXT, ...env } = process.env;
  return new Promise(resolve => {
    const result = (status, error) => resolve({
      durationMs: qaGateElapsed(started),
      error: status === 0 && !error ? null : new Error(
        command + ' ' + args.join(' ') + ' failed (exit ' +
        status + '): ' + (error?.message || ''))
    });
    try {
      const child = spawn(command, args, { cwd: process.cwd(), env, shell: false, stdio: 'inherit' });
      child.once('error', error => result(null, error));
      child.once('close', status => result(status));
    } catch (error) {
      result(null, error);
    }
  });
}

export function runReadonlyQaGatePair(first, second) {
  if (!isQaReadonlyGate(first) || !isQaReadonlyGate(second)) {
    throw new Error('QA read-only overlap requires two allowlisted commands');
  }
  // Both commands are independent. Wait for both to exit, then report
  // results in deterministic gate order; no later command can start early
  // or proceed while either process is still running.
  return Promise.all([runReadonlyQaGate(first), runReadonlyQaGate(second)]);
}
