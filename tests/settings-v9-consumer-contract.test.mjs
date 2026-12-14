// 设置 V9 R3 第三阶段：真实消费者契约（正则 / 伴侣协议）
// 目的：证明 V9 写入的真实键会被项目既有业务模块实际处理，而不是只落存储。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

function makeStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    key(index) { return Array.from(map.keys())[index] ?? null; },
    get length() { return map.size; },
    _dump() { return Object.fromEntries(map); }
  };
}

function loadModule(relativePath, sandbox) {
  const code = readFileSync(resolve(relativePath), 'utf8');
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: relativePath });
  return sandbox;
}

test('regex_rules written by V9 page 06 is actually applied to model output', () => {
  const storage = makeStorage({
    regex_rules: JSON.stringify([
      { id: 'r_builtin_codeblock', name: '代码块提取', pattern: '^```(?:json)?\\s*([\\s\\S]*?)\\s*```$', replacement: '$1', enabled: true, builtin: true },
      { id: 'r_v9_probe', name: 'V9 探针', pattern: '【R3】', replacement: '', enabled: true }
    ])
  });
  const sandbox = loadModule('shared/js/phone/chat-regex-policy.js', {
    localStorage: storage,
    console,
    RegExp,
    String,
    Array,
    JSON,
    Object
  });
  const policy = sandbox.ChatRegexPolicy;
  assert.ok(policy && typeof policy.applySaved === 'function', 'ChatRegexPolicy must expose applySaved');

  const wrapped = '```json\n{"reply":"【R3】你好"}\n```';
  assert.equal(policy.applyText(wrapped, policy.readSavedRules(storage)), '{"reply":"你好"}');

  // 未保存任何规则时不得凭空启用预设（读取即权威）。
  const empty = makeStorage({});
  assert.equal(policy.applySaved('【R3】保持原样', empty), '【R3】保持原样');
});

test('chat_rp_protocol_ written by V9 page 07 is embedded byte-for-byte into the role envelope', () => {
  const protocol = '你是{{char}}，与{{user}}对话。\n保持角色设定，不解释规则本身。';
  const storage = makeStorage({
    chat_rp_protocol_: protocol,
    phone_worldbooks: JSON.stringify([])
  });
  const sandbox = loadModule('shared/js/phone/chat-role-context.js', {
    localStorage: storage,
    console,
    RegExp,
    String,
    Array,
    JSON,
    Object,
    Math,
    Date,
    window: undefined
  });
  const context = sandbox.MAOMAOChatRoleContext;
  assert.ok(context && typeof context.buildSavedSourceEnvelope === 'function');

  const result = context.buildSavedSourceEnvelope({
    storage,
    role: { id: 'c_alpha', name: '沈青禾', persona: '安静、克制、喜欢雨天。' },
    userName: '毛',
    contextPolicy: { buildWorldbookInjectionText: () => '' },
    bindingBridge: { filterBooks: () => ({ ok: true, books: [] }) }
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.protocol, protocol, 'saved agreement must stay byte-for-byte intact');
  assert.match(result.expandedProtocol, /你是沈青禾/);
  assert.match(result.expandedProtocol, /与毛对话/);
  assert.doesNotMatch(result.expandedProtocol, /\{\{char\}\}|\{\{user\}\}/);
});

test('a deleted partner agreement falls back to the caller default instead of a silent blank', () => {
  const storage = makeStorage({ phone_worldbooks: JSON.stringify([]) });
  const sandbox = loadModule('shared/js/phone/chat-role-context.js', {
    localStorage: storage,
    console,
    RegExp,
    String,
    Array,
    JSON,
    Object,
    Math,
    Date,
    window: undefined
  });
  const context = sandbox.MAOMAOChatRoleContext;
  const result = context.buildSavedSourceEnvelope({
    storage,
    role: { id: 'c_alpha', name: '沈青禾', persona: '安静。' },
    defaultProtocol: '默认协议内容',
    contextPolicy: { buildWorldbookInjectionText: () => '' },
    bindingBridge: { filterBooks: () => ({ ok: true, books: [] }) }
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.protocol, '默认协议内容');
});
