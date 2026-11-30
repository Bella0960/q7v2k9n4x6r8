import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { openAuthority } from './authority.mjs';

const { GOV007_CONFIG: configFile } = process.env;
if (!configFile) throw Error('Set GOV007_CONFIG to a private configuration file');
process.umask(0o077);
const config = JSON.parse(readFileSync(configFile, 'utf8'));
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
  try { send(authority.dispatch(token, body)); }
  catch { send({ status: 503, reason: 'AUTHORITY_UNAVAILABLE' }); }
});
server.listen(config.port ?? 8787, '127.0.0.1', () => {
  console.log(JSON.stringify({ port: server.address().port }));
});
