/* 设置 V9 R3 第四阶段：对话偏好优先级契约（全局默认 vs 角色独立） */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function makeStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    key(index) { return Array.from(map.keys())[index] ?? null; },
    get length() { return map.size; }
  };
}

function load(relativePath, sandbox) {
  const code = readFileSync(resolvePath(relativePath), 'utf8');
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: relativePath });
  return sandbox;
}
import { resolve } from 'node:path';
const resolvePath = p => resolve(p);

test('角色显式偏好覆盖全局默认，未设置时继承全局，全局未设置用内置默认', () => {
  const storage = makeStorage({
    'chat_reply_language': 'ja',
    'chat_reply_language_c_alpha': 'en',
    'chat_haptics_c_beta': '0',
    'maomao_haptics_enabled_v1': '1',
    'chat_longpress_mode': 'copy',
    'chat_longpress_c_alpha': 'quote',
    'chat_stream_enabled': '1',
    'chat_stream_c_beta': '0',
    'chat_tts_c_alpha': '1',
    'chat_voice_id_c_alpha': 'male-qn-qingse',
    'minimax_tts_config': JSON.stringify({ enabled: true, apiKey: 'k', groupId: 'g', model: 'speech-01' })
  });
  const sandbox = load('shared/js/chat-prefs.js', { localStorage: storage, console, Math, Date, String, JSON, RegExp, Array, Object });
  const prefs = sandbox.ChatPrefs;
  assert.ok(prefs, 'ChatPrefs must load');

  const alpha = prefs.profile('c_alpha');
  assert.equal(alpha.language, 'en');
  assert.equal(alpha.sources.language, 'role');
  assert.equal(alpha.haptics, true);
  assert.equal(alpha.sources.haptics, 'global');
  assert.equal(alpha.longpress, 'quote');
  assert.equal(alpha.stream, true);
  assert.equal(alpha.tts, true);
  assert.equal(alpha.voiceId, 'male-qn-qingse');

  const beta = prefs.profile('c_beta');
  assert.equal(beta.language, 'ja');
  assert.equal(beta.sources.language, 'global');
  assert.equal(beta.haptics, false);
  assert.equal(beta.sources.haptics, 'role');
  assert.equal(beta.longpress, 'copy');
  assert.equal(beta.longpress, 'copy');
  assert.equal(beta.stream, false);

  const gamma = prefs.profile('c_gamma');
  assert.equal(gamma.language, 'ja');
  assert.equal(gamma.sources.language, 'global');
  assert.equal(gamma.stream, true);
  assert.equal(gamma.sources.stream, 'global');
  assert.equal(gamma.tts, true);
  assert.equal(gamma.voiceId, '');

  // 删除角色键后立即回落到全局（不残留复制值）
  storage.removeItem('chat_reply_language_c_alpha');
  assert.equal(prefs.language('c_alpha'), 'ja');
});

test('TTS 模块按角色音色与配置组装真实请求（无凭据时拒绝，不伪造成功）', async () => {
  const storage = makeStorage({
    'minimax_tts_config': JSON.stringify({ enabled: true, apiKey: 'k-test', groupId: 'g-42', model: 'speech-01', version: 'cn' }),
    'chat_voice_id_c_alpha': 'female-shaonv'
  });
  class FakeAudio {
    constructor() { this.onended = null; this.onerror = null; }
    play() { return Promise.resolve(); }
    pause() {}
    removeAttribute() {}
  }
  const sandbox = load('shared/js/chat-tts.js', {
    localStorage: storage, console, URL, Blob, Date, String, JSON, RegExp, Array, Object,
    Audio: FakeAudio, setTimeout, clearTimeout,
    fetch: async (url, init) => {
      sandbox.__lastTtsRequest = { url: String(url), body: JSON.parse(init.body), auth: init.headers.Authorization };
      return { ok: true, text: async () => JSON.stringify({ data: { audio: Buffer.from('fake-mp3').toString('hex') }, base_resp: { status_code: 0 } }) };
    }
  });
  const tts = sandbox.MaomaoTTS;
  assert.ok(tts.isConfigured('c_alpha'));
  assert.equal(tts.configFor('c_alpha').voiceId, 'female-shaonv');

  await tts.speak('你好', { roleId: 'c_alpha' });
  const request = sandbox.__lastTtsRequest;
  assert.match(request.url, /GroupId=g-42$/);
  assert.equal(request.auth, 'Bearer k-test');
  assert.equal(request.body.model, 'speech-01-turbo');
  assert.equal(request.body.output_format, 'hex');
  assert.equal(request.body.voice_setting.voice_id, 'female-shaonv');
  assert.equal(request.body.text, '你好');

  const noCred = makeStorage({});
  const empty = load('shared/js/chat-tts.js', { localStorage: noCred, console, URL, Blob, Date, String, JSON, RegExp, Array, Object, Audio: FakeAudio, fetch: async () => { throw new Error('should not fetch'); } });
  await assert.rejects(() => empty.MaomaoTTS.speak('你好', { roleId: 'c_x' }), /未配置 MiniMax 语音/);
});
