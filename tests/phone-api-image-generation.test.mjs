import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

const source = readFileSync(resolve('shared/js/phone/phone_api.js'), 'utf8');
const fixturePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lP6cWQAAAABJRU5ErkJggg==', 'base64');

function loadApi(config, fetchImpl, options = {}) {
  const logs = [];
  const decode = { created:0, revoked:0, attempted:0, active:new Map() };
  const storage = {
    getApiConfig: () => config,
    pushApiLog: (entry) => logs.push(entry)
  };
  // The browser regression exercises the native decoder. This double checks
  // when validation runs and that every temporary URL is released.
  function Image() {}
  Image.prototype.decode = async function () {
    decode.attempted++;
    if (options.neverDecode) return new Promise(() => {});
    const blob = decode.active.get(this.src);
    const bytes = blob && Buffer.from(await blob.arrayBuffer());
    if (!bytes || ![fixturePng, Buffer.from('fixture-webp')].some(value => bytes.equals(value))) {
      throw new Error('native decode refused image');
    }
    this.naturalWidth = this.naturalHeight = 1;
  };
  Image.prototype.removeAttribute = function () {};
  const imageUrl = {
    createObjectURL(blob) {
      const url = 'blob:fixture-' + (++decode.created);
      decode.active.set(url,blob);
      return url;
    },
    revokeObjectURL(url) { decode.revoked++; decode.active.delete(url); }
  };
  const window = { PhoneStorage: storage, atob, URL: imageUrl, Blob, Image };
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
  return { api: window.PhoneAPI, logs, decode };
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
  const { api, logs, decode } = loadApi({
    apiKey: 'test-key',
    baseUrl: 'https://images.example/v1/',
    imageModel: 'image-model-v1'
  }, async (url, options) => {
    calls.push({ url, options });
    return jsonResponse({ data: [{ b64_json: fixturePng.toString('base64'), mime_type: 'image/png' }] });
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
  assert.equal(result.blob.size, fixturePng.length);
  assert.equal(logs.at(-1).status, 'success');
  assert.deepEqual([decode.created,decode.attempted,decode.revoked,decode.active.size],[1,1,1,0]);
});

test('image generation downloads URL responses into a Blob without forwarding the API key to the image host', async () => {
  const calls = [];
  const imageBlob = new Blob([Buffer.from('fixture-webp')], { type: 'image/webp' });
  const { api, decode } = loadApi({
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
  assert.deepEqual([decode.created,decode.revoked,decode.active.size],[1,1,0]);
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
  assert.doesNotMatch(logs.at(-1).errorMsg, /model not available/);
});

for (const transfer of ['base64','url']) {
  test('non-image bytes are rejected and leases released despite image MIME: ' + transfer, async () => {
    const invalid = Buffer.from('not an image');
    const { api, logs, decode } = loadApi({
      apiKey:'synthetic-key',baseUrl:'https://provider.example/v1',imageModel:'fixture-model'
    }, async url => {
      if(url.endsWith('/images/generations')) return jsonResponse({data:[
        transfer === 'base64' ? { b64_json:invalid.toString('base64'),mime_type:'image/png' } :
          { url:'https://cdn.example/fixture.png' }
      ]});
      return { ok:true, blob:async () => new Blob([invalid],{type:'image/png'}) };
    });
    await assert.rejects(api.generateImage({prompt:'An ordinary fixture'}),error=>error.code==='IMAGE_INVALID_DATA');
    assert.equal(logs.at(-1).status,'error');
    assert.deepEqual([decode.created,decode.attempted,decode.revoked,decode.active.size],[1,1,1,0]);
  });
}

test('an image decode that outlives the request is aborted and its URL released', async () => {
  const { api, decode } = loadApi({ apiKey:'synthetic-key',imageModel:'fixture' },
    async () => jsonResponse({data:[{b64_json:fixturePng.toString('base64')}]}), {neverDecode:true});
  await assert.rejects(api.generateImage({prompt:'Local fixture',timeoutMs:20}), /超时/);
  assert.deepEqual([decode.created,decode.attempted,decode.revoked,decode.active.size],[1,1,1,0]);
});

test('image HTTP 429 distinguishes explicit quota/rate codes and leaves an unclassified 429 ambiguous', async () => {
  for(const [response,code,category] of [
    [{error:{code:'insufficient_quota',message:'raw-provider-text'}},'IMAGE_PROVIDER_QUOTA_EXHAUSTED','quota'],
    [{error:{type:'rate_limit_exceeded',message:'raw-provider-text'}},'IMAGE_PROVIDER_RATE_LIMITED','rate_limit'],
    [{error:{code:'unrecognized',message:'raw-provider-text'}},'IMAGE_PROVIDER_LIMIT_UNKNOWN',undefined]
  ]){
    const {api,logs,decode}=loadApi({ apiKey:'synthetic-key',imageModel:'fixture' },async()=>jsonResponse(response,429));
    await assert.rejects(api.generateImage({prompt:'Local fixture'}),error=>
      error.code===code && error.status===429 && error.category===category && !error.message.includes('raw-provider-text'));
    assert.doesNotMatch(logs.at(-1).errorMsg,/raw-provider-text/);
    assert.equal(decode.created,0);
  }
});
