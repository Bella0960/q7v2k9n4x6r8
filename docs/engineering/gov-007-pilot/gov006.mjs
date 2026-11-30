import { createHash } from 'node:crypto';
import { inspectBranchRules } from './github-boundary.mjs';

export function gov007Mode() {
  const mode = process.env.MAOMAO_GOV007_MODE ?? 'off';
  if (!['off', 'shadow', 'enforce'].includes(mode)) throw Error('Invalid GOV-007 mode');
  return mode;
}

export async function gov007Gate(stage, { repository, pr, manifest }, getPaths) {
  const mode = gov007Mode();
  if (mode === 'off') return;
  try {
    if (repository !== 'Bella0960/q7v2k9n4x6r8') throw Error('Unexpected GOV-007 repository');
    const url = new URL(process.env.MAOMAO_GOV007_URL);
    const token = process.env.MAOMAO_GOV007_TOKEN;
    const loopback = url.protocol === 'http:' && url.hostname === '127.0.0.1';
    if ((!loopback && url.protocol !== 'https:') || url.username || url.password ||
        url.search || url.hash || url.pathname !== '/v1' || !/^[a-f0-9]{64}$/.test(token ?? ''))
      throw Error('Invalid GOV-007 endpoint or credential');
    async function call(body) {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000)
      });
      if (!response.ok) throw Error('GOV-007 authority denied request (HTTP ' + response.status + ')');
      return response.json();
    }
    if (mode === 'enforce' && !loopback) {
      const { missing } = await inspectBranchRules(pr.head.ref);
      if (missing.length) throw Error('Required GOV-007 GitHub branch rules missing: ' + missing.join(', '));
    }
    const paths = getPaths();
    if (!paths.length || !Number.isSafeInteger(pr.number)) throw Error('GOV-007 requires a complete PR diff');
    const state = await call({ action: 'read' });
    const claim = state.tasks.find(task => task.id === manifest.id);
    if (!claim || claim.branch !== pr.head.ref || !paths.every(path => claim.paths.includes(path)))
      throw Error('GOV-007 claim does not cover PR branch and scope');
    if (mode === 'shadow') {
      if (stage === 'register' && (claim.status !== 'in_progress' || claim.expires_at <= Date.now() ||
          claim.intent?.pr !== pr.number || claim.intent?.base !== manifest.base ||
          claim.intent?.head !== manifest.head || JSON.stringify(claim.intent?.paths) !== JSON.stringify([...paths].sort())))
        throw Error('GOV-007 claim or exact submission intent is missing');
      if (stage === 'register') return;
    }
    const body = { action: stage, task_id: manifest.id, generation: claim.generation,
      pr: pr.number, branch: pr.head.ref, base: manifest.base, head: manifest.head, paths };
    if (stage === 'register') {
      body.request_id = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    }
    await call(body);
  } catch (error) {
    if (mode === 'enforce') throw error;
    console.warn('GOV-007 shadow PR #%s: %s', pr.number, error.message);
  }
}
