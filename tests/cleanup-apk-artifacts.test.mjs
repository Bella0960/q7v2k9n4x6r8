import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanupArtifacts } from '../scripts/cleanup-apk-artifacts.mjs';

const day = 86_400_000;
const now = Date.parse('2026-12-01T00:00:00Z');
const apk = 'MAOMAO-Android-APK';
const record = (id, age, name = apk) => ({
  id, name, created_at: new Date(now - age * day).toISOString(),
  size_in_bytes: 2048, workflow_run: { id: 123 }
});
const confirmed = { dryRun: 'false', confirmation: 'DELETE MAOMAO-Android-APK' };
const page = (total, artifacts, headers) => Response.json({ total_count: total, artifacts }, { headers });

function fixture(responses) {
  const requests = [];
  const logs = [];
  const run = opts => cleanupArtifacts({
    repository: 'example/source', token: 'synthetic-token', now, log: line => logs.push(line),
    ...opts,
    request: async (url, { method }) => {
      requests.push([method, url]);
      assert.equal(new URL(url).origin, 'https://api.github.com');
      if (!responses.length) throw new Error('Unexpected mock call');
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    }
  });
  return { run, requests, logs };
}

test('defaults to dry-run; applies the exact name, newest retention and age boundary', async () => {
  const artifacts = [record(1, 1), ...[2, 3, 4, 5].map(id => record(id, id)),
    record(6, 29), record(7, 30), record(8, 31, apk + '-other')];
  const mock = fixture([page(artifacts.length, artifacts)]);
  assert.deepEqual(await mock.run(), [7]);
  assert.deepEqual(mock.requests.map(([method]) => method), ['GET']);
  assert.deepEqual(JSON.parse(mock.logs[1]), {
    id: 7, createdAt: artifacts[6].created_at, sizeInBytes: 2048, runId: 123
  });
  assert.doesNotMatch(mock.logs.join('\n'), /synthetic-token/);
});

test('validates the last page before any deletion and deletes only the chosen mocked IDs', async () => {
  const first = Array.from({ length: 100 }, (_, i) => record(i + 1, 7, 'other'));
  const mock = fixture([page(102, first), page(102, [record(101, 31), record(102, 29)]),
    new Response(null, { status: 204 })]);
  assert.deepEqual(await mock.run({ ...confirmed, keepNewest: '0' }), [101]);
  assert.deepEqual(mock.requests.map(([method]) => method), ['GET', 'GET', 'DELETE']);
  assert.match(mock.requests[1][1], /[?&]page=2$/);
  assert.match(mock.requests[2][1], /\/artifacts\/101$/);
});

test('invalid options or confirmation stop before any request', async () => {
  for (const options of [
    { ...confirmed, confirmation: 'DELETE maomao-android-apk' },
    { dryRun: '0' }, { minimumAgeDays: '0' }, { keepNewest: '-1' }, { keepNewest: '0x1' }
  ]) {
    const mock = fixture([]);
    await assert.rejects(mock.run(options), /Invalid|confirmation/);
    assert.deepEqual(mock.requests, []);
  }
});

test('pagination, malformed records, API status and parse errors fail closed', async () => {
  const first = Array.from({ length: 100 }, (_, i) => record(i + 1, 35));
  for (const response of [
    new Response('unavailable', { status: 503 }), new Error('network'),
    new Response('<not JSON>'), page(100, []), page(101, []),
    page(101, [record(1, 32)]), page(101, [{ ...record(101, 32), size_in_bytes: -1 }]),
    page(101, [record(101, 32)], { link: '<https://api.github.com/next>; rel="next"' })
  ]) {
    const mock = fixture([page(101, first), response]);
    await assert.rejects(mock.run(confirmed), /artifact|inventory|page/i);
    assert.deepEqual(mock.requests.map(([method]) => method), ['GET', 'GET']);
    assert.deepEqual(mock.logs, []);
  }
});
