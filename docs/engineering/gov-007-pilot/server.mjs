import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { openAuthority } from './authority.mjs';

import { pathToFileURL } from 'node:url';

export async function githubCheckpoint(branch, head) {
  const ref = branch.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(
    'https://api.github.com/repos/Bella0960/q7v2k9n4x6r8/git/ref/heads/' + ref,
    { redirect: 'error', signal: AbortSignal.timeout(5000), headers: {
      accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28'
    } }
  );
  if (response.status === 404) return null;
  if (!response.ok) throw Error('Checkpoint lookup unavailable');
  const result = await response.json();
  return result.ref === 'refs/heads/' + branch && result.object?.type === 'commit' &&
    result.object.sha === head ? head : null;
}

export function startServer(config, verifyCheckpoint = githubCheckpoint) {
  const authority = openAuthority(config);
  const server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, async (req, res) => {
    function send(result) {
      res.writeHead(result.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result));
    }
    if (req.method !== 'POST' || req.url !== '/v1') return send({ status: 404, reason: 'NOT_FOUND' });
    if (req.headers['content-type']?.split(';')[0] !== 'application/json')
      return send({ status: 415, reason: 'JSON_REQUIRED' });
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) return send({ status: 401, reason: 'AUTH_REQUIRED' });
    let size = 0;
    const chunks = [];
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 65_536) {
          res.setHeader('connection', 'close');
          send({ status: 413, reason: 'REQUEST_TOO_LARGE' });
          return;
        }
        chunks.push(chunk);
      }
    } catch { return; }
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return send({ status: 400, reason: 'INVALID_JSON' }); }
    try {
      const checkpoint = body?.action === 'offer' &&
        authority.canVerifyCheckpoint(token, body.branch, body.checkpoint_sha)
        ? await verifyCheckpoint(body.branch, body.checkpoint_sha) : null;
      send(authority.dispatch(token, body, checkpoint));
    } catch { send({ status: 503, reason: 'AUTHORITY_UNAVAILABLE' }); }
  });
  server.on('close', () => authority.close());
  return server.listen(config.port ?? 8787, '127.0.0.1');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const configFile = process.env.GOV007_CONFIG;
  if (!configFile) throw Error('Set GOV007_CONFIG to a private configuration file');
  process.umask(0o077);
  const server = startServer(JSON.parse(readFileSync(configFile, 'utf8')));
  server.on('listening', () => console.log(JSON.stringify({ port: server.address().port })));
}
