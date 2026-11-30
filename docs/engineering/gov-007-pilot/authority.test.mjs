import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { backupAuthority, validateImport } from './authority.mjs';
import { gov007Gate } from './gov006.mjs';

const fixture = {
  schema: 1, baseline: 'SYNTHETIC', tasks: [
    { id: 'A', priority: 'P0', package: 'TEST', paths: ['src/widget'], depends_on: [] },
    { id: 'B', priority: 'P1', package: 'TEST', paths: ['SRC/widget/index.js'], depends_on: [] },
    { id: 'C', priority: 'P2', package: 'TEST', paths: ['other.js'], depends_on: ['A'] }
  ]
};

test('import rejects cycles and noncanonical paths', () => {
  const loop = structuredClone(fixture);
  loop.tasks[0].depends_on = ['C'];
  assert.throws(() => validateImport(loop), /dependency/);
  loop.tasks[0].paths = ['../outside'];
  assert.throws(() => validateImport(loop), /Invalid task/);
});

test('separate HTTP processes contend, recover and enforce GOV-006 boundaries', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'gov007-'));
  const config = join(directory, 'config.json');
  const processes = new Set();
  async function stop(child) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
  }
  t.after(async () => {
    await Promise.all([...processes].map(stop));
    await rm(directory, { recursive: true });
    delete process.env.MAOMAO_GOV007_MODE;
    delete process.env.MAOMAO_GOV007_URL;
    delete process.env.MAOMAO_GOV007_TOKEN;
  });
  const accounts = { one: 'window', two: 'window', coordinator: 'coordinator',
    queue: 'gov006', owner: 'acceptor' };
  const tokens = Object.fromEntries(Object.keys(accounts).map(id => [id, randomBytes(32).toString('hex')]));
  const identities = Object.entries(accounts).map(([id, role]) => ({
    id, role, hash: createHash('sha256').update(tokens[id]).digest('hex')
  }));
  const live = join(directory, 'state.sqlite');
  const snapshot = join(directory, 'snapshot.sqlite');
  const restored = join(directory, 'restored.sqlite');
  const checkpoint = 'd'.repeat(40);
  async function configure(filename) {
    await writeFile(config, JSON.stringify({ filename, seed: fixture, identities, port: 0, leaseMs: 1700 }),
      { mode: 0o600 });
  }
  await configure(live);

  async function boot() {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `
      import { readFileSync } from 'node:fs';
      import { startServer } from ${JSON.stringify(new URL('./server.mjs', import.meta.url).href)};
      const config = JSON.parse(readFileSync(process.env.GOV007_CONFIG));
      // The HTTP processes and DB are real. Only the unpublished remote ref is a fixture.
      const server = startServer(config, async (_, sha) => sha === '${checkpoint}' ? sha : null);
      server.on('listening', () => console.log(JSON.stringify({ port: server.address().port })));
    `], { env: { ...process.env, GOV007_CONFIG: config }, stdio: ['ignore', 'pipe', 'inherit'] });
    processes.add(child);
    const [data] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) });
    const endpoint = 'http://127.0.0.1:' + JSON.parse(String(data)).port + '/v1';
    const raw = async (actor, body) => {
      const response = await fetch(endpoint, { method: 'POST',
        headers: { authorization: 'Bearer ' + tokens[actor], 'content-type': 'application/json' },
        body: JSON.stringify(body) });
      const result = await response.json();
      assert.equal(result.status, response.status);
      return result;
    };
    const call = (actor, action, task_id, extra) =>
      raw(actor, { action, task_id, request_id: randomUUID(), ...extra });
    return { child, endpoint, call, raw };
  }

  let a = await boot();
  const b = await boot();
  assert.equal((await a.call('anonymous', 'read')).status, 401);
  assert.equal((await b.call('two', 'claim', 'C')).reason, 'DEPENDENCY_INCOMPLETE');
  const [one, two] = await Promise.all([a.call('one', 'claim', 'A'), b.call('two', 'claim', 'A')]);
  assert.deepEqual([one.status, two.status].sort(), [200, 409]);
  const winner = one.status === 200 ? 'one' : 'two';
  const recipient = winner === 'one' ? 'two' : 'one';
  assert.equal((await b.call(recipient, 'claim', 'B')).reason, 'PATH_OCCUPIED');
  const original = (one.task ?? two.task);
  const fence = task => ({ generation: task.generation, branch: task.branch });
  const started = { action: 'start', task_id: 'A', ...fence(original), request_id: randomUUID() };
  assert.equal((await a.raw(winner, started)).status, 200);
  await stop(a.child);
  a = await boot();
  assert.equal((await a.raw(winner, started)).replayed, true);
  assert.equal((await a.raw(winner, { ...started, action: 'block' })).reason, 'REQUEST_ID_REUSED');
  assert.equal((await a.call(winner, 'progress', 'A', { ...fence(original), note: 'checkpoint' })).status, 200);
  const offer = { ...fence(original), to: recipient, checkpoint_sha: checkpoint,
    remaining: 'synthetic remaining', evidence: ['synthetic test report'] };
  assert.equal((await a.call(winner, 'offer', 'A', { ...offer, checkpoint_sha: 'e'.repeat(40) })).reason,
    'CHECKPOINT_UNVERIFIED');
  assert.equal((await a.call(winner, 'offer', 'A', offer)).status, 200);
  const accept = { ...fence(original), checkpoint_sha: checkpoint };
  assert.equal((await a.call(winner, 'accept', 'A', accept)).status, 403);
  assert.equal((await a.call(recipient, 'accept', 'A', { ...accept, checkpoint_sha: 'e'.repeat(40) })).reason,
    'CHECKPOINT_MISMATCH');
  const transfer = await b.call(recipient, 'accept', 'A', accept);
  assert.equal(transfer.task.handoff.source_branch, original.branch);
  assert.equal(transfer.task.handoff.checkpoint_sha, checkpoint);
  assert.deepEqual(transfer.task.handoff.evidence, offer.evidence);
  assert.equal(transfer.task.note, 'checkpoint');
  assert.notEqual(transfer.task.branch, original.branch);
  assert.equal((await a.call(winner, 'start', 'A', fence(original))).reason, 'STALE_CLAIM');

  await delay(1750);
  const replacement = await b.call(winner, 'claim_next');
  assert.equal(replacement.task.id, 'A');
  assert.equal(replacement.task.generation, 3);
  assert.notEqual(replacement.task.branch, transfer.task.branch);
  assert.equal((await a.call(winner, 'start', 'A', fence(replacement.task))).status, 200);

  process.env.MAOMAO_GOV007_MODE = 'enforce';
  process.env.MAOMAO_GOV007_URL = b.endpoint;
  process.env.MAOMAO_GOV007_TOKEN = tokens.queue;
  const context = { repository: 'Bella0960/q7v2k9n4x6r8', pr: { number: 17,
    head: { ref: replacement.task.branch } }, manifest: { id: 'A', base: 'a'.repeat(40), head: 'b'.repeat(40) } };
  const paths = () => ['src/widget'];
  await assert.rejects(gov007Gate('register', context, () => ['unowned']), /scope/);
  await assert.rejects(gov007Gate('ready', context, paths), /denied/);
  await assert.rejects(gov007Gate('register', context, paths), /denied/);
  const intent = { ...fence(replacement.task), ...context.manifest, pr: 17, paths: paths() };
  assert.equal((await a.call(winner, 'submit_intent', 'A', { ...intent, ...fence(transfer.task) })).reason,
    'STALE_CLAIM');
  assert.equal((await a.raw(winner, started)).reason, 'STALE_RECEIPT');
  assert.equal((await a.call(winner, 'submit_intent', 'A', intent)).status, 200);
  await gov007Gate('register', context, paths);
  await gov007Gate('register', context, paths);
  await gov007Gate('ready', context, paths);
  await assert.rejects(gov007Gate('ready', { ...context,
    manifest: { ...context.manifest, head: 'c'.repeat(40) } }, paths), /denied/);

  const acceptance = { ...context.manifest, pr: 17, branch: context.pr.head.ref,
    generation: 3, paths: paths(), acceptance_id: 'test-receipt' };
  assert.equal((await a.call(winner, 'acceptance', 'A', acceptance)).status, 403);
  assert.equal((await a.call('queue', 'acceptance', 'A', acceptance)).status, 403);
  assert.equal((await a.call('owner', 'acceptance', 'A', acceptance)).task.status, 'done');
  const bClaim = await b.call(recipient, 'claim', 'B');
  assert.equal(bClaim.status, 200);
  assert.equal((await b.call(recipient, 'claim', 'C')).status, 200);
  const feed = await a.raw(winner, { action: 'events', after: 0 });
  assert.equal(feed.events.length, feed.revision);
  assert.equal(feed.events.filter(event => event.action === 'register').length, 1);
  assert.equal(feed.events.filter(event => event.action === 'expire').length, 1);
  assert.equal(feed.events.find(event => event.action === 'accept').details.checkpoint_sha, checkpoint);

  const mcp = spawn(process.execPath, [new URL('./mcp-stdio.mjs', import.meta.url).pathname],
    { env: { ...process.env, GOV007_URL: a.endpoint, GOV007_TOKEN: tokens[recipient] },
      stdio: ['pipe', 'pipe', 'inherit'] });
  processes.add(mcp);
  const lines = createInterface({ input: mcp.stdout });
  const reply = once(lines, 'line', { signal: AbortSignal.timeout(5000) });
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'gov007_probe', arguments: { nonce: 'transport-test' } } }) + '\n');
  const [line] = await reply;
  assert.equal(JSON.parse(JSON.parse(line).result.content[0].text).actor, recipient);

  assert.equal((await a.call('coordinator', 'revoke_window', undefined, { target: winner })).status, 200);
  assert.equal((await b.raw(winner, { action: 'read' })).reason, 'AUTH_REVOKED');
  await backupAuthority(live, snapshot);
  await assert.rejects(backupAuthority(live, snapshot), { code: 'EEXIST' });
  await backupAuthority(snapshot, restored, { restore: true });
  await Promise.all([stop(a.child), stop(b.child)]);
  await configure(restored);
  a = await boot();
  assert.equal((await a.raw(winner, { action: 'read' })).reason, 'AUTH_REVOKED');
  const recovered = await a.raw(recipient, { action: 'read' });
  assert.notEqual(recovered.epoch, feed.epoch);
  assert.equal(recovered.tasks.find(task => task.id === 'A').status, 'done');
  assert.equal(recovered.tasks.find(task => task.id === 'B').status, 'unclaimed');
  assert.equal((await a.call(recipient, 'start', 'B', fence(bClaim.task))).reason, 'STALE_CLAIM');
});
