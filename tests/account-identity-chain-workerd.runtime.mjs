/**
 * B01-01 委托身份链路 Workerd 验收。
 *
 * 在两个本地 Workerd 实例中运行真实 Worker：
 *   maomao-identity-core（独立 SQLite Durable Object）作为唯一身份权威，
 *   maomao-aw-qa-20261114 通过真实 Service Binding 委托登录与状态校验。
 * 只使用合成账号与临时 SQLite，不连接生产、不写入真实账号。
 *
 * 运行：node tests/account-identity-chain-workerd.runtime.mjs
 * 前置：npm ci && npx vite build
 */
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

const root = process.cwd();
const temp = await mkdtemp(join(root, '.runtime-account-'));
const logs = join(temp, 'logs');
const registry = join(temp, 'registry');
const password = 'synthetic-runtime-password-12345';
const bootstrapSecret = randomBytes(32).toString('hex');
const pepper = randomBytes(32).toString('hex');
const version = '4.166.0';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const children = [];
// Windows 下 Node 22 不允许直接 spawn .cmd；优先用当前 Node 调用 npm 自带的 npx-cli。
const npxCli = join(process.execPath, '..', 'node_modules', 'npm', 'bin', 'npx-cli.js');
const npxCommand = existsSync(npxCli) ? process.execPath : 'npx';
const npxPrefix = existsSync(npxCli) ? [npxCli] : [];

await mkdir(logs, { recursive: true });
await mkdir(registry, { recursive: true });

async function start({ name, config, port, vars }) {
  const logfile = await open(join(logs, name + '.log'), 'w');
  const args = [
    '--yes', 'wrangler@' + version, 'dev', '--local',
    '--config', config, '--ip', '127.0.0.1',
    '--port', String(port), '--persist-to', join(temp, 'state-' + name),
    ...Object.entries(vars).flatMap(([key, value]) => ['--var', key + ':' + value])
  ];
  const environment = {
    ...process.env,
    CI: 'true',
    WRANGLER_SEND_METRICS: 'false',
    WRANGLER_LOG_PATH: join(logs, 'wrangler-' + name),
    WRANGLER_REGISTRY_PATH: registry
  };
  delete environment.CLOUDFLARE_API_TOKEN;
  delete environment.CLOUDFLARE_ACCOUNT_ID;
  const child = spawn(npxCommand, [...npxPrefix, ...args], {
    cwd: root, env: environment,
    stdio: ['ignore', logfile.fd, logfile.fd],
    // Linux/macOS：独立进程组，后续可用负 PID 整组终止 npx → wrangler → workerd。
    // Windows 无进程组语义，沿用 taskkill /T。
    detached: process.platform !== 'win32'
  });
  const entry = { child, logfile, name, port };
  children.push(entry);
  const origin = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null || child.signalCode) break;
    try {
      const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(1200) });
      if (response.ok) {
        entry.origin = origin;
        return entry;
      }
    } catch { /* Workerd 仍在启动。 */ }
    await sleep(1000);
  }
  const raw = await readFile(join(logs, name + '.log'), 'utf8').catch(() => '');
  await stop(entry);
  throw new Error('WORKERD_START_FAILED ' + name + '\n' + sanitize(raw));
}

async function waitForDown(origin) {
  for (let i = 0; i < 40; i++) {
    try {
      await fetch(origin + '/api/health', { signal: AbortSignal.timeout(500) });
    } catch {
      await sleep(300);
      return;
    }
    await sleep(150);
  }
  throw new Error('WORKERD_STOP_FAILED ' + origin + ' still responding');
}

function sanitize(raw) {
  return String(raw || '')
    .replace(/\x1B\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .filter(line => /error|failed|invalid|unsupported|cannot|not found|unknown argument/i.test(line))
    .slice(-8)
    .map(line => line
      .replace(/[A-Fa-f0-9]{24,}/g, '[HEX_REDACTED]')
      .replace(/MAO_SESSION=[^\s;]+/gi, 'MAO_SESSION=[REDACTED]')
      .replace(/(?:MAO_SUPER_ADMIN_BOOTSTRAP_SECRET|DEVICE_SECRET_PEPPER)\s*[:=]\s*\S+/gi, '[SYNTH_SECRET_REDACTED]')
      .slice(0, 180))
    .join('\n');
}

async function stop(entry) {
  if (!entry?.child?.pid) return;
  if (process.platform === 'win32') {
    await new Promise(resolve => {
      const killer = spawn('taskkill', ['/pid', String(entry.child.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.on('close', resolve);
      killer.on('error', resolve);
    });
    // Wrangler 的 workerd 有时会脱离父进程组；按监听端口补一次精确清理。
    await killPort(entry.port);
  } else {
    // workerd 可能已脱离父进程组；先整组 TERM，再整组 KILL 兜底。
    try { process.kill(-entry.child.pid, 'SIGTERM'); } catch { /* 已退出。 */ }
    try { entry.child.kill('SIGTERM'); } catch { /* 已退出。 */ }
    await new Promise(resolve => setTimeout(resolve, 300));
    try { process.kill(-entry.child.pid, 'SIGKILL'); } catch { /* 已退出。 */ }
    try { entry.child.kill('SIGKILL'); } catch { /* 已退出。 */ }
  }
  try { await entry.logfile.close(); } catch { /* 已关闭。 */ }
  const index = children.indexOf(entry);
  if (index >= 0) children.splice(index, 1);
}

async function killPort(port) {
  const output = await new Promise(resolve => {
    execFile('netstat', ['-ano'], { windowsHide: true }, (error, stdout) => resolve(stdout || ''));
  });
  const pids = new Set();
  for (const line of String(output).split(/\r?\n/)) {
    if (!/LISTENING/i.test(line) || !line.includes(':' + port + ' ')) continue;
    const parts = line.trim().split(/\s+/);
    const pid = parts[parts.length - 1];
    if (/^\d+$/.test(pid)) pids.add(pid);
  }
  for (const pid of pids) {
    await new Promise(resolve => {
      execFile('taskkill', ['/pid', pid, '/F'], { windowsHide: true }, () => resolve());
    });
  }
}

async function request(origin, path, { method = 'GET', cookie = '', token = '', payload } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (token) headers.authorization = 'Bearer ' + token;
  if (method !== 'GET' && method !== 'HEAD') {
    headers.origin = origin;
    if (payload !== undefined) headers['content-type'] = 'application/json';
  }
  const response = await fetch(origin + path, {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
    redirect: 'manual',
    signal: AbortSignal.timeout(15000)
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* HTML 响应。 */ }
  return { status: response.status, headers: response.headers, text, json };
}

function sessionToken(response) {
  const raw = response.headers.get('set-cookie') || '';
  const match = /MAO_SESSION=([^;]+)/.exec(raw);
  return match ? match[1] : '';
}

const baseConfig = JSON.parse(await readFile(join(root, 'wrangler.jsonc'), 'utf8'));
delete baseConfig.send_email;
delete baseConfig.vars;
const coreConfigPath = join(temp, 'identity.json');
const previewConfigPath = join(temp, 'preview.json');
baseConfig.main = join(root, 'worker.js');
baseConfig.assets.directory = join(root, 'dist');
await writeFile(coreConfigPath, JSON.stringify({ ...baseConfig, name: 'identity-test-core' }));

let core = null;
let preview = null;
try {
  core = await start({
    name: 'identity-core',
    config: coreConfigPath,
    port: 8791,
    vars: {
      MAO_SUPER_ADMIN_BOOTSTRAP_SECRET: bootstrapSecret,
      DEVICE_SECRET_PEPPER: pepper
    }
  });
  const coreOrigin = core.origin;
  const bootstrapped = await request(coreOrigin, '/api/admin/bootstrap', {
    method: 'POST',
    payload: {
      bootstrapSecret,
      username: 'runtime_founder',
      password,
      confirmPassword: password,
      qqEmail: ''
    }
  });
  assert.equal(bootstrapped.status, 200, 'synthetic founder bootstrap: ' + bootstrapped.text.slice(0, 200));
  const founderId = bootstrapped.json?.account?.id;
  assert.match(founderId, /^MAO-[A-Z0-9]+$/);
  assert.equal(bootstrapped.json?.account?.founderNumber, '001');
  console.log('WORKERD_PASS identity core bootstrap + unique synthetic founder 001');

  const duplicate = await request(coreOrigin, '/api/admin/bootstrap', {
    method: 'POST',
    payload: {
      bootstrapSecret,
      username: 'second_founder',
      password,
      confirmPassword: password,
      qqEmail: ''
    }
  });
  assert.ok(duplicate.status === 409 || duplicate.status === 403,
    'a second founder must never be created: ' + duplicate.status);
  console.log('WORKERD_PASS duplicate founder 001 is refused');

  const previewConfig = {
    ...baseConfig,
    name: 'identity-test-preview',
    services: [{ binding: 'MAO_IDENTITY_AUTHORITY', service: 'identity-test-core' }],
    vars: {
      MAO_IDENTITY_MODE: 'delegated_preview',
      MAO_IDENTITY_AUTHORITY_MODE: 'existing_worker',
      MAO_IDENTITY_CANONICAL_ADMIN_REQUIRED: 'true'
    }
  };
  await writeFile(previewConfigPath, JSON.stringify(previewConfig, null, 2));
  preview = await start({
    name: 'qa-preview',
    config: previewConfigPath,
    port: 8792,
    vars: {
      MAO_EXPECTED_FOUNDER_ID: founderId,
      MAO_IDENTITY_AUTHORITY_TIMEOUT_MS: '2500'
    }
  });
  const previewOrigin = preview.origin;

  const anonymous = await request(previewOrigin, '/api/accounts/me');
  assert.equal(anonymous.status, 401, 'anonymous preview access must fail closed');
  assert.equal(anonymous.json?.error?.code, 'LOGIN_REQUIRED');

  const wrong = await request(previewOrigin, '/api/accounts/login', {
    method: 'POST', payload: { identifier: 'runtime_founder', password: 'wrong-password-123456' }
  });
  assert.equal(wrong.status, 401, 'wrong synthetic password must not create a session');
  assert.equal(wrong.json?.error?.code, 'LOGIN_FAILED');

  const login = await request(previewOrigin, '/api/accounts/login', {
    method: 'POST', payload: { identifier: 'runtime_founder', password }
  });
  assert.equal(login.status, 200, 'delegated login through the real service binding: ' + login.text.slice(0, 300));
  assert.equal(login.json?.account?.id, founderId);
  const token = sessionToken(login);
  assert.match(token, /^[A-Za-z0-9_-]{32,128}$/, 'preview mirrors the central session token');
  const cookie = 'MAO_SESSION=' + token;

  const me = await request(previewOrigin, '/api/accounts/me', { cookie });
  assert.equal(me.status, 200);
  assert.equal(me.json?.account?.id, founderId);
  console.log('WORKERD_PASS delegated login + authority revalidated session');

  const tampered = await request(previewOrigin, '/api/accounts/me', { cookie: 'MAO_SESSION=' + 'Z'.repeat(43) });
  assert.equal(tampered.status, 401, 'unknown session token must be rejected');

  // 中央会话被同一令牌撤销后，预览页的中央状态校验必须立刻拒绝旧 Cookie。
  const centralRevoke = await request(coreOrigin, '/api/accounts/logout', { method: 'POST', token });
  assert.equal(centralRevoke.status, 200, 'central logout: ' + centralRevoke.text.slice(0, 200));
  const afterRevoke = await request(previewOrigin, '/api/accounts/me', { cookie });
  assert.equal(afterRevoke.status, 401, 'centrally revoked session must not keep preview access');
  console.log('WORKERD_PASS central revocation immediately denies the preview');

  const relogin = await request(previewOrigin, '/api/accounts/login', {
    method: 'POST', payload: { identifier: 'runtime_founder', password }
  });
  assert.equal(relogin.status, 200);
  const liveCookie = 'MAO_SESSION=' + sessionToken(relogin);

  await stop(core);
  await waitForDown(core.origin);
  core = null;
  const offline = await request(previewOrigin, '/api/accounts/me', { cookie: liveCookie });
  assert.equal(offline.status, 503, 'an unreachable authority must fail closed: ' +
    offline.status + ' ' + offline.text.slice(0, 300));
  // 权威不可达在真实 Workerd 下有两种等价细分：
  //   OFFLINE     —— service binding 连接层失败（本地直连常见）
  //   UNAVAILABLE —— 绑定返回但无法确认登录状态（同 runtime 内停掉对端常见）
  // 两者都是 503 fail-closed；除此之外的错误码或任何 2xx 都视为失败。
  const offlineCode = offline.json?.error?.code;
  assert.ok(offlineCode === 'IDENTITY_AUTHORITY_OFFLINE' || offlineCode === 'IDENTITY_AUTHORITY_UNAVAILABLE',
    'unreachable authority must fail closed with OFFLINE or UNAVAILABLE, got: ' + String(offlineCode));
  assert.ok(!(offline.json && offline.json.account), 'an unreachable authority must not return account data');
  console.log('WORKERD_PASS offline identity authority fails closed');
  console.log('WORKERD_ACCOUNT_IDENTITY_PASS synthetic accounts only');
} catch (error) {
  console.error('WORKERD_ACCOUNT_IDENTITY_FAIL', String(error?.message || error).slice(0, 1200));
  process.exitCode = 1;
} finally {
  while (children.length) await stop(children[children.length - 1]);
  await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(() => {});
  // 兜底：即使个别 workerd 子进程未被回收，也不让它把 Node 事件循环挂住，
  // 避免 CI job 跑到 timeout。延迟 100ms 让 stdout 先 flush（PASS 日志是验收证据）。
  setTimeout(() => process.exit(process.exitCode || 0), 100);
}
