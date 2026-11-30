import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const repository = 'Bella0960/q7v2k9n4x6r8';
const github = 'https://api.github.com/repos/' + repository;
const marker = '<!-- GOV007_SYNTHETIC_STATUS_V1 -->';
const receiptPrefix = '<!-- GOV007_SYNTHETIC_RECEIPT_V1 ';
const positive = value => Number.isSafeInteger(value) && value > 0;
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const command = new RegExp('^/gov007 claim ([A-Z][A-Z0-9-]{0,63}) (' + uuid + ') ([A-Za-z0-9_-]{8,48})$');
const taskId = /^[A-Z][A-Z0-9-]{0,63}$/;
const code = /^[A-Z_]{1,64}$/;

export async function pumpInbox({ config, list, get, post, patch, call }) {
  const { issue, statusCommentId, afterCommentId, requesterId, publisherId, taskIds } = config;
  if (![issue, statusCommentId, requesterId, publisherId].every(positive) ||
      !Number.isSafeInteger(afterCommentId) || afterCommentId < statusCommentId ||
      requesterId === publisherId ||
      !Array.isArray(taskIds) || !taskIds.length || taskIds.length > 50 ||
      !taskIds.every(id => taskId.test(id))) throw Error('Invalid synthetic inbox configuration');
  const issueUrl = github + '/issues/' + issue;
  const owned = comment => comment?.issue_url === issueUrl && comment.user?.id === publisherId;
  const statusComment = await get(statusCommentId);
  if (!owned(statusComment) || !statusComment.body?.startsWith(marker + '\n'))
    throw Error('Status comment identity or marker mismatch');
  const initial = await call({ action: 'read' });
  if (initial.status !== 200 || initial.baseline !== 'SYNTHETIC' ||
      !taskIds.every(id => initial.tasks.some(task => task.id === id)) ||
      !new RegExp('^' + uuid + '$').test(initial.epoch)) throw Error('Expected the isolated synthetic authority');
  const comments = await list();
  const received = new Set();
  for (const comment of comments) {
    if (!owned(comment)) continue;
    const line = comment.body?.split('\n', 1)[0];
    const match = /^<!-- GOV007_SYNTHETIC_RECEIPT_V1 (\d+) -->$/.exec(line ?? '');
    if (match) received.add(Number(match[1]));
  }
  let processed = 0;
  for (const comment of [...comments].sort((a, b) => a.id - b.id)) {
    if (!positive(comment.id) || comment.id <= afterCommentId || received.has(comment.id) ||
        comment.issue_url !== issueUrl || comment.user?.type !== 'User' ||
        comment.user.id !== requesterId || !comment.created_at ||
        comment.created_at !== comment.updated_at || typeof comment.body !== 'string') continue;
    const match = command.exec(comment.body.trim());
    if (!match) continue;
    const [, id, expected_epoch, nonce] = match;
    const result = expected_epoch !== initial.epoch ? { status: 409, reason: 'STALE_EPOCH' } :
      !taskIds.includes(id) ? { status: 403, reason: 'TASK_NOT_PUBLISHED' } :
      await call({ action: 'claim', task_id: id, expected_epoch, request_id: 'gh-' + issue + '-' + nonce });
    if (result.status >= 500 || !Number.isSafeInteger(result.status)) throw Error('Authority unavailable');
    const reason = result.status === 200 ? 'CLAIMED' : code.test(result.reason) ? result.reason : 'REJECTED';
    const receipt = receiptPrefix + comment.id + ' -->\n' +
      'GOV-007 synthetic request #' + comment.id + ' · `' + id + '` · **' + reason + '**' +
      (Number.isSafeInteger(result.revision) ? ' · authority revision ' + result.revision : '');
    const published = await post(receipt);
    if (!owned(published) || published.body !== receipt) throw Error('Receipt writer identity mismatch');
    processed++;
  }
  const current = await call({ action: 'read' });
  if (current.status !== 200 || current.epoch !== initial.epoch || current.baseline !== 'SYNTHETIC' ||
      !Number.isSafeInteger(current.revision)) throw Error('Authority changed during inbox run');
  const known = new Set(['unclaimed', 'claimed', 'in_progress', 'blocked', 'handoff_pending', 'review', 'done']);
  const rows = taskIds.map(id => {
    const task = current.tasks.find(task => task.id === id);
    if (!known.has(task?.status)) throw Error('Unknown task status');
    return '| `' + id + '` | ' + task.status + ' |';
  });
  const projection = [marker, '### GOV-007 synthetic task status', '',
    'Authority epoch `' + current.epoch + '`, revision **' + current.revision + '**.',
    'This view updates on each successful inbox run.', '',
    '| Task | Status |', '| --- | --- |', ...rows].join('\n');
  if (projection !== statusComment.body) {
    const updated = await patch(statusCommentId, projection);
    if (!owned(updated) || updated.body !== projection) throw Error('Status writer identity mismatch');
  }
  return { processed, revision: current.revision };
}

async function main() {
  const config = JSON.parse(readFileSync(process.env.GOV007_INBOX_CONFIG, 'utf8'));
  const githubToken = process.env.GOV007_GITHUB_TOKEN;
  const token = process.env.GOV007_TOKEN;
  const endpoint = new URL(process.env.GOV007_URL ?? 'http://127.0.0.1:8787/v1');
  if (!githubToken || !/^[a-f0-9]{64}$/.test(token ?? '') ||
      (endpoint.protocol !== 'https:' &&
       !(endpoint.protocol === 'http:' && endpoint.hostname === '127.0.0.1')) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      endpoint.pathname !== '/v1') throw Error('Configure private inbox and authority credentials');
  const route = '/issues/' + config.issue + '/comments';
  async function request(path, method = 'GET', body) {
    const response = await fetch(github + path, { method, redirect: 'error',
      signal: AbortSignal.timeout(10_000), headers: { authorization: 'Bearer ' + githubToken,
        accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28',
        ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify({ body }) }) });
    if (!response.ok) throw Error('GitHub inbox HTTP ' + response.status);
    return response.json();
  }
  async function list() {
    const result = [];
    for (let page = 1; page <= 10; page++) {
      const items = await request(route + '?per_page=100&page=' + page);
      if (!Array.isArray(items)) throw Error('Invalid GitHub comment page');
      result.push(...items);
      if (items.length < 100) return result;
    }
    throw Error('Inbox comment limit reached; use a new owner-approved synthetic inbox');
  }
  async function call(body) {
    const response = await fetch(endpoint, { method: 'POST', redirect: 'error',
      signal: AbortSignal.timeout(10_000), headers: { authorization: 'Bearer ' + token,
        'content-type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (result.status !== response.status) throw Error('Unexpected authority response');
    return result;
  }
  const probe = await call({ action: 'probe', nonce: 'github-inbox' });
  if (probe.role !== 'window' || probe.actor !== config.authorityActor)
    throw Error('Wrong authority window credential');
  const result = await pumpInbox({ config, list, call,
    get: id => request('/issues/comments/' + id),
    post: body => request(route, 'POST', body),
    patch: (id, body) => request('/issues/comments/' + id, 'PATCH', body) });
  console.log(JSON.stringify(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
