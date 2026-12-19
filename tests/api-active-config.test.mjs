/**
 * 激活聊天方案解析共享逻辑测试（PhoneAPI.resolveChatConfig）。
 * 聊天运行时、赴约正文/候选回复/翻译共用同一口径：
 * active profile 优先，失效回退 api_settings 镜像，字段带默认值且不泄露密钥到日志。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const code = fs.readFileSync(path.join(ROOT, 'shared/js/phone/phone_api.js'), 'utf8');

function loadPhoneAPI(initial = {}) {
  const store = new Map(Object.entries(initial));
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v))
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'phone_api.js' });
  return { PhoneAPI: sandbox.PhoneAPI, store };
}

const profile = (over = {}) => ({
  id: 'p1',
  name: '方案一',
  baseUrl: 'https://active.example/v1',
  apiKey: '  active-key  ',
  model: 'active-model',
  temperature: 0.4,
  maxTokens: 1024,
  ...over
});

test('active id 命中 profiles 时使用激活方案并 trim 密钥', () => {
  const { PhoneAPI } = loadPhoneAPI({
    api_profiles_v1: JSON.stringify([profile()]),
    api_active_profile: 'p1',
    api_settings: JSON.stringify({ baseUrl: 'https://mirror.example/v1', apiKey: 'mirror-key', model: 'mirror' })
  });
  const cfg = PhoneAPI.resolveChatConfig();
  assert.equal(cfg.apiKey, 'active-key');
  assert.equal(cfg.baseUrl, 'https://active.example/v1');
  assert.equal(cfg.model, 'active-model');
  assert.equal(cfg.temperature, 0.4);
  assert.equal(cfg.maxTokens, 1024);
});

test('active id 指向已删除方案时回退 api_settings 镜像，不清空配置', () => {
  const { PhoneAPI } = loadPhoneAPI({
    api_profiles_v1: JSON.stringify([profile()]),
    api_active_profile: 'deleted-id',
    api_settings: JSON.stringify({ baseUrl: 'https://mirror.example/v1', apiKey: 'mirror-key', model: 'mirror-model' })
  });
  const cfg = PhoneAPI.resolveChatConfig();
  assert.equal(cfg.apiKey, 'mirror-key');
  assert.equal(cfg.model, 'mirror-model');
});

test('没有 active id 时使用镜像；空存储给安全默认值', () => {
  const withMirror = loadPhoneAPI({
    api_settings: JSON.stringify({ apiKey: 'k', model: 'm' })
  }).PhoneAPI.resolveChatConfig();
  assert.equal(withMirror.apiKey, 'k');
  assert.equal(withMirror.baseUrl, 'https://api.openai.com/v1');
  assert.equal(withMirror.temperature, 0.7);
  assert.equal(Array.isArray(withMirror.fallbackModels), true);
  assert.equal(withMirror.fallbackModels.length, 0);

  const empty = loadPhoneAPI().PhoneAPI.resolveChatConfig();
  assert.equal(empty.apiKey, '');
  assert.equal(empty.model, 'gpt-4o-mini');
});

test('损坏的 JSON 不抛错，按缺省处理；可注入外部 storage', () => {
  const { PhoneAPI } = loadPhoneAPI({ api_settings: '{not-json', api_profiles_v1: '[' });
  const cfg = PhoneAPI.resolveChatConfig();
  assert.equal(cfg.apiKey, '');
  assert.equal(cfg.baseUrl, 'https://api.openai.com/v1');

  const injected = PhoneAPI.resolveChatConfig({
    getItem: (k) => (k === 'api_settings' ? JSON.stringify({ apiKey: 'injected' }) : null)
  });
  assert.equal(injected.apiKey, 'injected');
});
