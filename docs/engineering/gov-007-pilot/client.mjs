import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const endpoint = new URL(process.env.GOV007_URL ?? 'http://127.0.0.1:8787/v1');
const token = process.env.GOV007_TOKEN;
if ((endpoint.protocol !== 'https:' &&
    !(endpoint.protocol === 'http:' && endpoint.hostname === '127.0.0.1')) ||
    endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
    endpoint.pathname !== '/v1' || !/^[a-f0-9]{64}$/.test(token ?? ''))
  throw Error('Set GOV007_URL and GOV007_TOKEN using a trusted private environment');

async function send(body) {
  const response = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify(body)
  });
  return response.json();
}

const [input, cursor] = process.argv.slice(2);
if (input === 'watch') {
  let after = Number(cursor ?? 0);
  if (!Number.isSafeInteger(after) || after < 0) throw Error('Invalid revision');
  let epoch = process.env.GOV007_CURSOR_EPOCH;
  while (true) {
    const result = await send({ action: 'events', after });
    if (result.status !== 200) throw Error(result.reason);
    if ((epoch && epoch !== result.epoch) || after > result.revision)
      throw Error('Authority restored; refresh the snapshot and reset the event cursor');
    epoch = result.epoch;
    for (const event of result.events) {
      console.log(JSON.stringify({ ...event, epoch }));
      after = event.revision;
    }
    if (after >= result.revision) await delay(1000);
  }
} else {
  const body = JSON.parse(input ?? '{"action":"read"}');
  body.request_id ??= randomUUID();
  try {
    const result = await send(body);
    console.log(JSON.stringify(result, null, 2));
    if (result.status !== 200) process.exitCode = 1;
  } catch {
    console.error('Connection failed. Retry the same command with request_id=' + body.request_id);
    process.exitCode = 1;
  }
}
