import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { startServer } from './server.mjs';
import { pumpInbox } from './github-inbox.mjs';

test('GitHub inbox and MCP share a single authority in both directions', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gov007-inbox-'));
  const tokens = Object.fromEntries(['github-window', 'codex-window'].map(id => [id, randomBytes(32).toString('hex')]));
  const server = startServer({ filename: join(directory, 'state.sqlite'), port: 0,
    identities: Object.entries(tokens).map(([id, token]) => ({ id, role: 'window',
      hash: createHash('sha256').update(token).digest('hex') })),
    seed: { schema: 1, baseline: 'SYNTHETIC', tasks: ['PILOT-A', 'PILOT-B'].map(id => ({
      id, paths: ['synthetic/' + id], depends_on: [], priority: 'P0', package: 'PILOT'
    })) }
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true });
  });
  await once(server, 'listening');
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/v1';
  async function call(body) {
    const response = await fetch(endpoint, { method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tokens['github-window'] },
      body: JSON.stringify(body) });
    return response.json();
  }

  const config = { issue: 589, statusCommentId: 100, afterCommentId: 100,
    requesterId: 10, publisherId: 20, taskIds: ['PILOT-A', 'PILOT-B'] };
  const issueUrl = 'https://api.github.com/repos/Bella0960/q7v2k9n4x6r8/issues/589';
  let counter = 100;
  function comment(body, user = { id: 20, type: 'Bot' }) {
    return { id: counter++, issue_url: issueUrl, body, user,
      created_at: '2026-11-30T00:00:00Z', updated_at: '2026-11-30T00:00:00Z' };
  }
  // GitHub transport is an in-memory fixture. Authority, SQLite and MCP transport are real.
  const comments = [comment('<!-- GOV007_SYNTHETIC_STATUS_V1 -->\nPending')];
  const inbox = { config, call, list: async () => comments, get: async () => comments[0],
    post: async body => { const created = comment(body); comments.push(created); return created; },
    patch: async (_, body) => { comments[0].body = body; return comments[0]; } };
  const { epoch } = await call({ action: 'read' });
  const owner = { id: 10, type: 'User' };
  const request = '/gov007 claim PILOT-A ' + epoch + ' attempt-A';
  comments.push(comment(request, { id: 11, type: 'User' }));
  comments.push(comment('/gov007 claim PILOT-B ' + epoch + ' edited-B', owner));
  comments.at(-1).updated_at = '2026-11-30T01:00:00Z';
  comments.push(comment(request, owner), comment(request, owner));
  comments.push(comment('/gov007 claim PILOT-B 00000000-0000-4000-8000-000000000000 old-epoch', owner));
  assert.deepEqual(await pumpInbox(inbox), { processed: 3, revision: 1 });
  assert.match(comments[0].body, /PILOT-A.*claimed/);
  assert.equal(comments.filter(row => row.body.includes('**CLAIMED**')).length, 2);
  assert.equal(comments.filter(row => row.body.includes('**STALE_EPOCH**')).length, 1);
  const failed = await call({ action: 'claim', task_id: 'PILOT-B', request_id: 'old-epoch',
    expected_epoch: '00000000-0000-4000-8000-000000000000' });
  assert.equal(failed.reason, 'STALE_EPOCH');

  const mcp = spawn(process.execPath, [new URL('./mcp-stdio.mjs', import.meta.url).pathname],
    { env: { ...process.env, GOV007_URL: endpoint, GOV007_TOKEN: tokens['codex-window'] },
      stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => mcp.kill());
  const lines = createInterface({ input: mcp.stdout });
  let id = 0;
  async function invoke(name, args) {
    const reply = once(lines, 'line', { signal: AbortSignal.timeout(5000) });
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call',
      params: { name, arguments: args } }) + '\n');
    const [line] = await reply;
    return JSON.parse(JSON.parse(line).result.content[0].text);
  }
  const state = await invoke('gov007_read', {});
  assert.equal(state.tasks.find(task => task.id === 'PILOT-A').owner, 'github-window');
  assert.equal(state.tasks.find(task => task.id === 'PILOT-B').status, 'unclaimed');
  assert.equal((await invoke('gov007_claim', { task_id: 'PILOT-B', request_id: 'mcp-claim-B' })).status, 200);
  assert.deepEqual(await pumpInbox(inbox), { processed: 0, revision: 2 });
  assert.match(comments[0].body, /PILOT-B.*claimed/);
});
