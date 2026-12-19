import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// api-connection.js is a classic browser script with a CommonJS guard; load it
// in a tiny VM so the same file runs in both browser and Node without a build.
const code = fs.readFileSync(
  new URL('../settings/js/api-connection.js', import.meta.url),
  'utf8'
);
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  AbortController,
  fetch: () => { throw new Error('network should not be used in helper tests'); }
};
sandbox.window = sandbox;
sandbox.module = { exports: {} };
vm.createContext(sandbox);
vm.runInContext(code, sandbox);
const Api = sandbox.module.exports;

test('normalizeBaseUrl strips accidental suffixes and trailing slash', () => {
  assert.equal(Api.normalizeBaseUrl('https://api.example.com/v1/'), 'https://api.example.com/v1');
  assert.equal(
    Api.normalizeBaseUrl('https://api.example.com/v1/chat/completions'),
    'https://api.example.com/v1'
  );
  assert.equal(
    Api.normalizeBaseUrl('https://api.example.com/v1/models'),
    'https://api.example.com/v1'
  );
  assert.equal(Api.normalizeBaseUrl('https://api.openai.com'), 'https://api.openai.com/v1');
  // Unknown reverse-proxy paths are preserved.
  assert.equal(
    Api.normalizeBaseUrl('https://gw.example.com/proxy/openai'),
    'https://gw.example.com/proxy/openai'
  );
});

test('validEndpoint rejects junk and embedded credentials', () => {
  assert.equal(Api.validEndpoint('https://api.example.com/v1'), true);
  assert.equal(Api.validEndpoint('http://127.0.0.1:8080/v1'), true);
  assert.equal(Api.validEndpoint('not a url'), false);
  assert.equal(Api.validEndpoint('https://user:pass@example.com/v1'), false);
});

test('HTTP classification separates auth/quota/model/endpoint/server', () => {
  assert.equal(Api.classifyHttp(401, '').stage, 'auth');
  assert.equal(Api.classifyHttp(403, '').code, 'AUTH_FAILED');
  assert.equal(Api.classifyHttp(429, '').code, 'RATE_LIMITED');
  assert.equal(
    Api.classifyHttp(429, JSON.stringify({ error: { message: 'You exceeded your current quota' } })).code,
    'QUOTA_EXHAUSTED'
  );
  assert.equal(Api.classifyHttp(404, '', 'models').code, 'MODELS_API_UNSUPPORTED');
  assert.equal(Api.classifyHttp(404, '', 'generation').code, 'MODEL_OR_ENDPOINT_NOT_FOUND');
  assert.equal(
    Api.classifyHttp(400, JSON.stringify({ error: { message: 'The model `ghost` does not exist' } }), 'generation').code,
    'MODEL_NOT_FOUND'
  );
  assert.equal(Api.classifyHttp(503, '').stage, 'server');
});

test('provider message extraction never throws and truncates HTML', () => {
  assert.match(Api.extractProviderMessage('{"error":{"message":"bad key"}}'), /bad key/);
  assert.equal(Api.extractProviderMessage(''), '');
  const longHtml = '<html>' + 'x'.repeat(500) + '</html>';
  assert.ok(Api.extractProviderMessage(longHtml).length <= 160);
});

test('network classification distinguishes timeout', () => {
  const aborted = Api.classifyNetworkError(Object.assign(new Error('aborted'), { name: 'AbortError' }), true);
  assert.equal(aborted.code, 'TIMEOUT');
  const dns = Api.classifyNetworkError(new TypeError('Failed to fetch'), false);
  assert.equal(dns.code, 'NETWORK_UNREACHABLE');
});
