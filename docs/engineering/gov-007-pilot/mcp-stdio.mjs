import { createInterface } from 'node:readline';

const endpoint = new URL(process.env.GOV007_URL ?? 'http://127.0.0.1:8787/v1');
const token = process.env.GOV007_TOKEN;
if ((endpoint.protocol !== 'https:' &&
    !(endpoint.protocol === 'http:' && endpoint.hostname === '127.0.0.1')) ||
    endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
    endpoint.pathname !== '/v1' || !/^[a-f0-9]{64}$/.test(token ?? ''))
  throw Error('Configure the GOV-007 authority URL and window credential privately');

const text = { type: 'string' }, integer = { type: 'integer' };
const strings = { type: 'array', items: text };
const claim = { task_id: text, generation: integer, branch: text };
const schemas = {
  probe: { nonce: text }, read: {}, events: { after: integer },
  claim: { task_id: text }, claim_next: {},
  preedit: { ...claim, paths: strings },
  start: claim, renew: claim, block: claim, resume: claim,
  progress: { ...claim, note: text },
  offer: { ...claim, to: text, checkpoint_sha: text, remaining: text, evidence: strings },
  accept: { ...claim, checkpoint_sha: text },
  submit_intent: { ...claim, pr: integer, base: text, head: text, paths: strings }
};
const queries = new Set(['probe', 'read', 'events', 'preedit']);
const tools = Object.entries(schemas).map(([action, fields]) => {
  const readOnly = queries.has(action);
  const properties = readOnly ? fields : { ...fields, request_id: text };
  return { name: 'gov007_' + action,
    description: 'GOV-007 ' + action.replaceAll('_', ' ') +
      (readOnly ? '' : '. Reuse request_id only when retrying the same operation.'),
    annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: true },
    inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false }
  };
});
const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
function send(id, payload) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...payload }) + '\n');
}
async function call(name, args) {
  const tool = tools.find(candidate => candidate.name === name);
  if (!tool || !args || typeof args !== 'object' || Array.isArray(args) ||
      !tool.inputSchema.required.every(key => Object.hasOwn(args, key)) ||
      Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties, key)))
    throw Error('Unknown tool or invalid input');
  const response = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ ...args, action: name.slice(7) })
  });
  const result = await response.json();
  return { content: [{ type: 'text', text: JSON.stringify(result) }], isError: !response.ok };
}

for await (const line of input) {
  let request;
  try { request = JSON.parse(line); } catch {
    send(null, { error: { code: -32700, message: 'Parse error' } });
    continue;
  }
  if (request?.jsonrpc !== '2.0' || !Object.hasOwn(request, 'id')) continue;
  const { id, method, params } = request;
  try {
    if (method === 'initialize') {
      const requested = params?.protocolVersion;
      const protocolVersion = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(requested) ?
        requested : '2025-11-25';
      send(id, { result: { protocolVersion, capabilities: { tools: {} },
        serverInfo: { name: 'gov007-window', version: '2.0.0' } } });
    } else if (method === 'ping') send(id, { result: {} });
    else if (method === 'tools/list') send(id, { result: { tools } });
    else if (method === 'tools/call') send(id, { result: await call(params?.name, params?.arguments ?? {}) });
    else send(id, { error: { code: -32601, message: 'Method not found' } });
  } catch {
    send(id, { error: { code: -32602, message: 'Invalid request or authority unavailable' } });
  }
}
