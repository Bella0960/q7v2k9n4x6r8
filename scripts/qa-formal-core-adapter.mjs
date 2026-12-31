// Formal core adapter for the trusted controller. Module functions only:
// no CLI, no skip-test flag, no deployment credentials of its own. The
// controller pins this file's exact hash in its pilot policy before use.
import assert from 'node:assert/strict';
import { formalPreflight, runFormalGates, formalPublish } from './qa-direct-release.mjs';

export async function preflight({ candidate, baseline }) {
  return formalPreflight({ candidate, baseline });
}

export async function validate({ snapshot, plan }) {
  assert.equal(snapshot?.source, plan?.bindings?.baseline,
    'Formal snapshot baseline mismatch');
  assert.equal(snapshot?.lane, 'core', 'Formal snapshot lane mismatch');
  const gates = await runFormalGates({ plan });
  return { candidate: plan.bindings.candidate, planDigest: plan.digest, gates };
}

export async function publish({ plan, snapshot, record }) {
  assert.equal(record?.gates, 51, 'Formal validation record is incomplete');
  assert.equal(record?.planDigest, plan?.digest, 'Formal validation record plan mismatch');
  assert.deepEqual(record?.binding, plan?.bindings, 'Formal validation record binding mismatch');
  return formalPublish({ plan, snapshot });
}
