import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const source = readFileSync(resolve('shared/js/phone/phone_api.js'), 'utf8');

function loadApi(config, fetchImpl) {
  const logs = [];
  const storage = {
    getApiConfig: () => config,
    pushApiLog: (entry) => logs.push(entry)
  };
  const listeners = new Map();
  const window = { PhoneStorage: storage, atob, URL, Blob,
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); }
  };
  runInNewContext(source, {
    window,
    fetch: fetchImpl,
    URL,
    Blob,
    Uint8Array,
    AbortController,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    Promise,
    console,
    atob
  });
  return { api: window.PhoneAPI, logs, listeners, pagehide: () => listeners.get('pagehide')?.() };
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload)
  };
}

test('image generation posts to the configured OpenAI-compatible endpoint and decodes Base64 into an image Blob', async () => {
  const calls = [];
  const { api, logs } = loadApi({
    apiKey: 'test-key',
    baseUrl: 'https://images.example/v1/',
    imageModel: 'image-model-v1'
  }, async (url, options) => {
    calls.push({ url, options });
    return jsonResponse({ data: [{ b64_json: Buffer.from('mock-png-bytes').toString('base64'), mime_type: 'image/png' }] });
  });

  const result = await api.generateImage({ prompt: 'A quiet sunlit reading desk', size: '1024x1024' });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://images.example/v1/images/generations');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-key');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    model: 'image-model-v1',
    prompt: 'A quiet sunlit reading desk',
    n: 1,
    size: '1024x1024'
  });
  assert.equal(result.mimeType, 'image/png');
  assert.equal(result.blob.type, 'image/png');
  assert.equal(result.blob.size, Buffer.byteLength('mock-png-bytes'));
  assert.equal(logs.at(-1).status, 'success');
});

test('image generation downloads URL responses into a Blob without forwarding the API key to the image host', async () => {
  const calls = [];
  const imageBlob = new Blob([Buffer.from('mock-webp-bytes')], { type: 'image/webp' });
  const { api } = loadApi({
    apiKey: 'secret-key',
    baseUrl: 'https://provider.example/v1',
    imageModel: 'image-model-v2'
  }, async (url, options = {}) => {
    calls.push({ url, options });
    if (url.endsWith('/images/generations')) {
      return jsonResponse({ data: [{ url: 'https://cdn.example/generated.webp' }] });
    }
    return {
      ok: true,
      blob: async () => imageBlob
    };
  });

  const result = await api.generateImage({ prompt: 'A mountain lake in morning light' });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://cdn.example/generated.webp');
  assert.equal(calls[1].options.headers, undefined);
  assert.equal(result.mimeType, 'image/webp');
  assert.equal(result.blob.size, imageBlob.size);
});

test('image generation refuses to call the network when no image model is configured', async () => {
  let calls = 0;
  const { api, logs } = loadApi({ apiKey: 'test-key' }, async () => {
    calls += 1;
    return jsonResponse({});
  });

  await assert.rejects(api.generateImage({ prompt: 'A paper boat on water' }), /图片生成模型/);
  assert.equal(calls, 0);
  assert.equal(logs.at(-1).status, 'error');
});

test('image generation reports provider HTTP errors and records them in API logs', async () => {
  const { api, logs } = loadApi({
    apiKey: 'test-key',
    baseUrl: 'https://provider.example/v1',
    imageModel: 'missing-model'
  }, async () => jsonResponse({ error: { message: 'model not available' } }, 404));

  await assert.rejects(api.generateImage({ prompt: 'A quiet garden' }), /HTTP 404/);
  assert.equal(logs.at(-1).status, 'error');
  assert.match(logs.at(-1).errorMsg, /HTTP 404/);
});

test('image generation deadline includes a non-cooperating POST, JSON body and CDN download', async () => {
  const config = { apiKey: 'test-key', imageModel: 'test-image' };
  const pending = () => new Promise(() => {});
  for (const stage of ['post', 'json', 'cdn', 'blob']) {
    const signals = [];
    const { api, listeners, logs } = loadApi(config, async (url, options) => {
      signals.push(options.signal);
      if (stage === 'post') return pending();
      if (stage === 'json') return { ok: true, json: pending };
      if (url.endsWith('/images/generations')) return jsonResponse({ data: [{ url: 'https://cdn.example/image.png' }] });
      return stage === 'cdn' ? pending() : { ok: true, blob: pending };
    });
    await assert.rejects(api.generateImage({ prompt: 'reading desk', timeoutMs: 20 }), /图片生成请求超时/);
    assert.equal(signals.length, stage === 'post' || stage === 'json' ? 1 : 2);
    assert.ok(signals.every(signal => signal.aborted));
    assert.equal(listeners.size, 0);
    assert.equal(logs.at(-1).status, 'error');
  }
});

test('pagehide cancels a pending image request and disposes a late response without downloading', async () => {
  let resolveResponse, started, cancelled = 0, requests = 0;
  const ready = new Promise(resolve => { started = resolve; });
  const { api, pagehide, listeners } = loadApi({ apiKey: 'test-key', imageModel: 'test-image' }, () => {
    requests++;
    return new Promise(resolve => { resolveResponse = resolve; started(); });
  });
  const request = api.generateImage({ prompt: 'reading desk', timeoutMs: 1000 });
  const rejected = assert.rejects(request, error => error.name === 'AbortError' && /已取消/.test(error.message));
  await ready;
  pagehide();
  await rejected;
  assert.equal(listeners.size, 0);
  resolveResponse({ ...jsonResponse({ data: [{ url: 'https://cdn.example/image.png' }] }), body: { cancel() { cancelled++; } } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, 1);
  assert.equal(requests, 1);
});
