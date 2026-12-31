import { accountReview, withDeviceReview, loginNetworkTag } from './account-review.js';
import { selectVerificationEmailDelivery } from './verification-email-delivery.js';
import { pbkdf2 as nativePbkdf2, createHmac } from 'node:crypto';
import { ApiError, ok, json, readJsonBody } from './http.js';
import { randomToken, sha256Hex, base64UrlToBytes, timingSafeEqualHex } from './crypto.js';
import {
  usesDelegatedIdentity, callIdentityAuthority,
  assertTrustedIdentityIssuerRequest, probeExistingIdentityAuthority,
  usesExistingAccountAuthority, assertBackgroundIdentityIssuer, BACKGROUND_IDENTITY_PATH
} from './identity-bridge.js';
import { buildMaoVerificationEmail } from './mao-email-template.js';
import { qaIsolatedSetupEnabled, isolatedQaAuthorityFounderId, resolveQaAuthorityFounderId, initializeIsolatedQaAuthority } from './qa-identity-bootstrap.js';
import {
  SESSION_IDLE_TIMEOUT_MS, SESSION_ROTATION_INTERVAL_MS
} from './store.js';

const SESSION_COOKIE = 'MAO_SESSION';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_IP_MAX_ATTEMPTS = 120;
const LOGIN_ACCOUNT_IP_MAX_ATTEMPTS = 8;
const LOGIN_RATE_RETENTION_MS = 60 * 60 * 1000;
const EMAIL_VERIFICATION_TTL_MS = 5 * 60 * 1000;
const EMAIL_VERIFICATION_WINDOW_MS = 15 * 60 * 1000;
const PASSWORD_ITERATIONS = 210000;
const USERNAME_RE = /^[\p{L}\p{N}_-]{2,24}$/u;
const QA_NICKNAME_RE = /^[\p{L}\p{N}_-]{1,24}$/u;
const qaNicknameKey = id => 'qa-nickname:' + id;

const ACCOUNT_ID_RE = /^MAO-[A-Z0-9]{12,24}$/;
const INVITE_RE = /^[A-Za-z0-9_-]{32,128}$/;

function createEmailVerificationCode() {
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  return String(values[0] % 1000000).padStart(6, '0');
}

function toHex(bytes) {
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

// PBKDF2-HMAC-SHA256 (RFC 8018), one 32-byte block. The HMAC path avoids
// PBKDF2-specific operations that raise NotSupportedError on the live Durable
// Object runtime. It keeps exactly the same 210000-round historical digest.
export function pbkdf2HmacSha256Fallback(passwordBytes, salt, iterations = PASSWORD_ITERATIONS) {
  const block = new Uint8Array(salt.length + 4);
  block.set(salt);
  block[block.length - 1] = 1; // INT_32_BE(1) for one 256-bit output block
  const hmac = input => createHmac('sha256', passwordBytes).update(input).digest();
  let previous = hmac(block);
  const derived = Uint8Array.from(previous);
  for (let iteration = 1; iteration < iterations; iteration += 1) {
    previous = hmac(previous);
    for (let byte = 0; byte < 32; byte += 1) derived[byte] ^= previous[byte];
  }
  return derived;
}

// Never weaken or switch the stored password hash format on a runtime error.
export async function passwordDigest(password, saltText) {
  const salt = base64UrlToBytes(saltText);
  if (!salt || salt.length < 16) throw new ApiError(500, 'ACCOUNT_CREDENTIAL_INVALID', '账号凭据异常');
  const passwordBytes = new TextEncoder().encode(String(password));
  let derived;
  try {
    derived = await new Promise((resolve, reject) => {
      nativePbkdf2(passwordBytes, salt, PASSWORD_ITERATIONS, 32, 'sha256', (error, output) => {
        if (error) reject(error);
        else resolve(output);
      });
    });
  } catch (error) {
    if (error?.name !== 'NotSupportedError') throw error;
    derived = pbkdf2HmacSha256Fallback(passwordBytes, salt);
  }
  return toHex(derived);
}

function adminDirectoryOptions(request, allowedStatuses, idPattern) {
  const url = new URL(request.url);
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit == null ? 50 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new ApiError(400, 'INVALID_DIRECTORY_LIMIT', '每页读取数量必须在 1–100 之间');
  }
  const search = String(url.searchParams.get('search') || '').trim();
  if (search.length > 120) {
    throw new ApiError(400, 'INVALID_DIRECTORY_SEARCH', '搜索内容不能超过 120 个字符');
  }
  const status = String(url.searchParams.get('status') || 'all');
  if (!allowedStatuses.includes(status)) {
    throw new ApiError(400, 'INVALID_DIRECTORY_FILTER', '列表筛选条件不正确');
  }
  const cursorText = String(url.searchParams.get('cursor') || '');
  let cursor = null;
  if (cursorText) {
    const separator = cursorText.indexOf(':');
    const createdAtText = cursorText.slice(0, separator);
    const id = cursorText.slice(separator + 1);
    const createdAt = Number(createdAtText);
    if (separator < 1 || !/^\d{1,16}$/.test(createdAtText) ||
        !Number.isSafeInteger(createdAt) || createdAt < 0 || !idPattern.test(id)) {
      throw new ApiError(400, 'INVALID_DIRECTORY_CURSOR', '列表游标无效，请刷新后重试');
    }
    cursor = { createdAt, id };
  }
  return { limit, search, status, cursor };
}

function normalizedUsername(value) {
  const username = String(value || '').trim();
  if (!USERNAME_RE.test(username)) {
    throw new ApiError(400, 'INVALID_USERNAME', '用户名需要为 2–24 位字母、数字、下划线或连字符');
  }
  return { username, usernameKey: username.toLocaleLowerCase('en-US') };
}

function normalizedEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!email) return null;
  if (
    email.length > 254 ||
    !/^[^\s@]+@(?:qq\.com|vip\.qq\.com|foxmail\.com)$/.test(email)
  ) {
    throw new ApiError(400, 'INVALID_EMAIL', '请输入有效的 QQ 邮箱地址');
  }
  return email;
}

function cookieValue(request) {
  const raw = String(request.headers.get('cookie') || '');
  for (const item of raw.split(';')) {
    const point = item.indexOf('=');
    if (point < 0) continue;
    if (item.slice(0, point).trim() === SESSION_COOKIE) return item.slice(point + 1).trim();
  }
  const authorization = String(request.headers.get('authorization') || '');
  const match = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(authorization);
  return match ? match[1] : '';
}

function withSessionCookie(response, token, request, maxAge = SESSION_TTL_MS / 1000) {
  const headers = new Headers(response.headers);
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  headers.append(
    'set-cookie',
    SESSION_COOKIE + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
      Math.max(0, Math.floor(maxAge)) + secure
  );
  headers.set('cache-control', 'no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function clearSessionCookie(response, request) {
  return withSessionCookie(response, '', request, 0);
}

function publicAccount(account) {
  return {
    id: account.id,
    username: account.username,
    ...(account.role === 'user' && account.username_key === qaNicknameKey(account.id) ? { qaNicknameOnly: true } : {}),
    role: account.role,
    ...(account.role === 'super_admin' ? { founderNumber: '001' } : {}),
    status: account.status,
    qqEmail: account.qq_email || null,
    qqEmailVerified: Boolean(account.qq_email_verified_at),
    authorizedAt: account.authorized_at == null ? null : Number(account.authorized_at)
  };
}

export function createAccountAuth({ store, env = {}, now = () => Date.now() }) {
  const delegated = usesDelegatedIdentity(env);

  function assertIsolatedQaFounder(account) {
    // Preserve the one fixed QA founder before any local identity/session is
    // admitted. Legacy delegated deployments retain their existing contract.
    if (!usesExistingAccountAuthority(env) ||
        env.MAO_QA_AUTHORITY_WORKER !== 'maomao-identity-core') return;
    const expectedFounderId = String(env.MAO_EXPECTED_FOUNDER_ID || '');
    if (!ACCOUNT_ID_RE.test(expectedFounderId) ||
        ((account.role === 'super_admin') !== (account.id === expectedFounderId))) {
      throw new ApiError(403, 'QA_FOUNDER_MISMATCH', '管理员永久身份未通过校验');
    }
  }

  function audit(action, targetAccountId, detail = {}, actorAccountId = targetAccountId) {
    // Audit is part of the security transition; only synthetic mock stores
    // in unit tests may omit it. Real stores always implement it.
    if (typeof store.insertMaoAccountAudit === 'function') {
      store.insertMaoAccountAudit({ actorAccountId, targetAccountId, action, detail, now: now() });
    }
  }

  async function createSession(account, request, centralToken = null) {
    // The existing account authority supplies the token only through a
    // server-only Worker binding. Never accept a browser-selected token.
    const token = centralToken || randomToken(32);
    const timestamp = now();
    const inserted = store.createMaoAccountSession({
      id: randomToken(12),
      accountId: account.id,
      tokenHash: await sha256Hex(token),
      now: timestamp,
      expiresAt: timestamp + SESSION_TTL_MS,
      auditAction: 'login_success',
      auditDetail: { delegated: Boolean(centralToken),
        networkTag: loginNetworkTag(request, env, account.id, timestamp) }
    });
    if (!inserted) {
      const latest = store.getMaoAccountById(account.id);
      if (latest?.grant_expires_at != null && latest.grant_expires_at <= timestamp) {
        throw new ApiError(403, 'GRANT_EXPIRED', '账号使用期限已到，请联系管理员续期');
      }
      if (latest && (latest.status === 'disabled' || latest.status === 'revoked')) {
        throw new ApiError(403, 'ACCOUNT_DISABLED', '您的账号已被禁用');
      }
      throw new ApiError(409, 'ACCOUNT_STATE_CHANGED', '账号状态已变化，请重新登录后再试');
    }
    return withSessionCookie(ok({ account: publicAccount(account) }), token, request);
  }

  // touch=false is for passive identity probes (me/security heartbeat):
  // validity is still proven, but idle time is not extended. Real
  // activity (any other authenticated request) touches as before.
  async function getAuthenticatedAccount(request, { touch = true } = {}) {
    const token = cookieValue(request);
    if (!token) return null;
    const timestamp = now();
    const session = store.getMaoAccountSession(await sha256Hex(token), timestamp);
    if (!session) return null;
    // Keep the user-facing disabled notice even after all sessions are revoked.
    if (session.status === 'disabled' || session.status === 'revoked') {
      throw new ApiError(403, 'ACCOUNT_DISABLED', '您的账号已被禁用');
    }
    // Corrupt or out-of-range expiry values must never turn an expired session
    // into an indefinitely valid one (NaN <= now is false).
    const expiresAt = Number(session.expires_at);
    if (session.session_revoked_at || !Number.isSafeInteger(expiresAt) || expiresAt <= timestamp) return null;
    // Idle timeout: a session unused beyond the window is revoked, not
    // merely ignored, so its push consent cascades away with it. Rows from
    // the real store always carry last_used_at (NOT NULL).
    const lastUsedAt = Number(session.session_last_used_at);
    if (Number.isSafeInteger(lastUsedAt) && lastUsedAt <= timestamp - SESSION_IDLE_TIMEOUT_MS) {
      if (typeof store.revokeMaoSessionsCascade === 'function') {
        store.revokeMaoSessionsCascade({
          accountId: session.account_id, onlySessionId: session.session_id,
          actorAccountId: session.account_id, action: 'session_idle_expire', now: timestamp
        });
      } else if (typeof store.revokeMaoAccountSession === 'function') {
        store.revokeMaoAccountSession(session.session_id, timestamp);
      }
      return null;
    }
    // Preview cookies are local and never authorize a founder on their own.
    // Revalidate the real account role/status with the central issuer on every
    // authenticated preview request; failures fail closed.
    if (delegated) {
      const authority = await callIdentityAuthority(env, 'status', {
        accountId: session.account_id,
        sessionToken: token
      });
      if (authority.id !== session.account_id ||
          authority.role !== session.role ||
          authority.username !== session.username ||
          authority.status !== 'active' || session.status !== 'active') {
        throw new ApiError(403, 'IDENTITY_AUTHORITY_CHANGED', '权威账号身份已变化，请重新登录');
      }
      assertIsolatedQaFounder(authority);
    }
    // Revocation or account disable may race with the central issuer request.
    // Only the final conditional database write may authorize this request.
    const stillLive = touch
      ? store.touchMaoAccountSession(session.session_id, now()) === true
      : (typeof store.validateMaoAccountSession === 'function'
          ? store.validateMaoAccountSession(session.session_id, now()) === true
          : store.touchMaoAccountSession(session.session_id, now()) === true);
    if (!stillLive) return null;
    return session;
  }

  // Age-based token rotation for cookie sessions. Bearer/internal and
  // delegated (central-token) sessions are never rotated here: their token
  // is owned by the calling service / identity authority. The previous
  // token stays valid for the store grace window, so concurrent requests
  // do not log the user out; responses that already set a session cookie
  // (login/logout/revoke-current) are left untouched.
  async function maybeRotateSession(request, response, session) {
    if (delegated || !session || !response?.ok) return response;
    if (request.headers.get('authorization')) return response;
    if (response.headers.get('set-cookie')) return response;
    const rotatedAt = Number(session.session_rotated_at ?? session.session_created_at);
    const timestamp = now();
    if (!Number.isSafeInteger(rotatedAt) ||
        timestamp - rotatedAt < SESSION_ROTATION_INTERVAL_MS) return response;
    if (typeof store.rotateMaoAccountSessionToken !== 'function') return response;
    const currentToken = cookieValue(request);
    if (!currentToken || session.via_prev_token) return response;
    const nextToken = randomToken(32);
    const rotated = store.rotateMaoAccountSessionToken({
      sessionId: session.session_id,
      currentTokenHash: await sha256Hex(currentToken),
      nextTokenHash: await sha256Hex(nextToken),
      now: timestamp
    });
    if (!rotated) return response;
    return withSessionCookie(response, nextToken, request);
  }

  async function requireActiveAdmin(request) {
    const account = await getAuthenticatedAccount(request);
    if (!account) {
      throw new ApiError(401, 'ACCOUNT_SESSION_REQUIRED', '请先登录 MAO 账号');
    }
    if (account.status !== 'active' || account.role !== 'super_admin') {
      throw new ApiError(403, 'ADMIN_ONLY', '仅超级管理员可以使用此功能');
    }
    return account;
  }

  // The one QA identity core is a distinct, verified account authority.
  // Forward only explicitly approved admin operations to that isolated core;
  // never grant the Preview database permission to mutate account identities.
  async function proxyIsolatedQaAdminRequest(request, path, method) {
    const supportedGet =
      path === '/api/admin/accounts' ||
      path === '/api/admin/invites' ||
      path === '/api/admin/audit' ||
      /^\/api\/admin\/accounts\/MAO-[A-Z0-9]{12,24}\/(detail|active-invite|audit)$/.test(path);
    const supportedPost =
      path === '/api/admin/invites' ||
      /^\/api\/admin\/accounts\/MAO-[A-Z0-9]{12,24}\/(action|force-offline|grant)$/.test(path) ||
      /^\/api\/admin\/accounts\/MAO-[A-Z0-9]{12,24}\/sessions\/[A-Za-z0-9_-]{16,64}\/revoke$/.test(path) ||
      /^\/api\/admin\/invites\/[A-Za-z0-9_-]{16,64}\/revoke$/.test(path);
    if (!((method === 'GET' && supportedGet) || (method === 'POST' && supportedPost)) ||
        !usesExistingAccountAuthority(env) ||
        env.MAO_DELEGATED_ADMIN_MANAGEMENT_ENABLED !== 'true' ||
        env.MAO_QA_AUTHORITY_WORKER !== 'maomao-identity-core' ||
        typeof env.MAO_IDENTITY_AUTHORITY?.fetch !== 'function' ||
        !/^MAO-[A-Z0-9]{12,24}$/.test(String(env.MAO_EXPECTED_FOUNDER_ID || ''))) {
      throw new ApiError(403, 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY',
        '测试版管理员接口未接通独立身份服务，登录状态不受影响');
    }

    const admin = await requireActiveAdmin(request);
    if (admin.account_id !== env.MAO_EXPECTED_FOUNDER_ID || admin.role !== 'super_admin') {
      throw new ApiError(403, 'QA_FOUNDER_MISMATCH', '管理员 001 的永久身份未通过安全核对');
    }
    // Probe proves the binding targets the opt-in isolated authority with
    // this exact founder ID, not an old gateway or a production account store.
    const authority = await probeExistingIdentityAuthority(env);
    if (!authority.connected || !authority.initialized || !authority.configured ||
        authority.qaIsolatedAuthority !== true ||
        authority.qaExpectedFounderId !== env.MAO_EXPECTED_FOUNDER_ID) {
      throw new ApiError(503, 'QA_ADMIN_AUTHORITY_UNAVAILABLE',
        '测试版独立管理员身份与隔离服务未通过安全核对，已停止管理操作');
    }

    const token = cookieValue(request);
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
      throw new ApiError(401, 'ACCOUNT_SESSION_REQUIRED', '请重新登录 MAO 账号');
    }
    const internalOrigin = 'https://mao520.com';
    const headers = {
      authorization: 'Bearer ' + token,
      accept: 'application/json',
      'x-mao-account-context': admin.account_id
    };
    const options = { method, headers };
    if (method === 'POST') {
      const body = await request.text();
      if (body.length > 32768) {
        throw new ApiError(413, 'REQUEST_TOO_LARGE', '管理员操作数据过长');
      }
      headers.origin = internalOrigin;
      headers['content-type'] = 'application/json';
      options.body = body;
    }
    const target = internalOrigin + path + new URL(request.url).search;
    let response;
    try {
      response = await env.MAO_IDENTITY_AUTHORITY.fetch(new Request(target, options));
    } catch {
      // A timed-out write has an unknown outcome. Never retry it automatically.
      throw new ApiError(503, 'QA_ADMIN_RESULT_UNCONFIRMED',
        '独立管理员服务未返回确认结果，请先重新读取状态，不要重复提交');
    }
    const payload = await response.json().catch(() => null);
    if (!payload || typeof payload !== 'object' || typeof payload.ok !== 'boolean') {
      throw new ApiError(503, 'QA_ADMIN_RESPONSE_INVALID', '独立管理员服务返回的数据无法核实');
    }
    // Browser device enrollment belongs to this app, while login and revocation
    // records belong to the identity authority. Never substitute mirror sessions.
    if (method === 'GET' && response.ok && payload.ok && payload.securityReview &&
        path === '/api/admin/accounts/' + payload.account?.id + '/detail') {
      payload.securityReview = withDeviceReview(payload.securityReview, store, payload.account.id, now());
    }
    // Construct a new JSON response: never forward identity-core Set-Cookie
    // or internal service headers to the browser.
    return Response.json(payload, {
      status: response.status,
      headers: { 'cache-control': 'no-store' }
    });
  }

  async function bootstrap(request) {
    if (delegated) {
      return await initializeIsolatedQaAuthority({ env, store, request });
    }
    if (store.hasMaoSuperAdminAccount()) {
      throw new ApiError(409, 'ADMIN_ALREADY_INITIALIZED', '超级管理员已经初始化');
    }
    const body = await readJsonBody(request);
    const configured = String(env.MAO_SUPER_ADMIN_BOOTSTRAP_SECRET || '');
    const supplied = String(body.bootstrapSecret || '');
    const pepper = String(env.DEVICE_SECRET_PEPPER || '');
    if (configured.length < 32 || pepper.length < 32) {
      throw new ApiError(503, 'ADMIN_BOOTSTRAP_NOT_CONFIGURED', '管理员首次初始化尚未配置安全密钥');
    }
    const ip = String(request.headers.get('cf-connecting-ip') || 'unavailable');
    const ipHash = await sha256Hex('mao-bootstrap|' + pepper + '|' + ip);
    if (store.getMaoLoginRateLimit(ipHash, now()).blocked) {
      throw new ApiError(429, 'BOOTSTRAP_RATE_LIMITED', '初始化尝试过多，请 15 分钟后再试');
    }
    if (supplied.length < 32) {
      const failed = store.recordMaoLoginFailure(ipHash, now());
      if (failed.blocked) throw new ApiError(429, 'BOOTSTRAP_RATE_LIMITED', '初始化尝试过多，请 15 分钟后再试');
      throw new ApiError(403, 'INVALID_BOOTSTRAP_SECRET', '初始化授权无效');
    }
    const hashes = await Promise.all([
      sha256Hex('mao-admin-bootstrap|' + configured),
      sha256Hex('mao-admin-bootstrap|' + supplied)
    ]);
    if (!timingSafeEqualHex(hashes[0], hashes[1])) {
      const failed = store.recordMaoLoginFailure(ipHash, now());
      if (failed.blocked) throw new ApiError(429, 'BOOTSTRAP_RATE_LIMITED', '初始化尝试过多，请 15 分钟后再试');
      throw new ApiError(403, 'INVALID_BOOTSTRAP_SECRET', '初始化授权无效');
    }
    store.clearMaoLoginRateLimit(ipHash);

    const identity = normalizedUsername(body.username);
    const password = String(body.password || '');
    if (password.length < 10 || password.length > 128) {
      throw new ApiError(400, 'INVALID_PASSWORD', '密码长度需要为 10–128 位');
    }
    if (body.confirmPassword !== password) {
      throw new ApiError(400, 'PASSWORD_MISMATCH', '两次输入的密码不一致');
    }
    const salt = randomToken(16);
    const passwordHash = await passwordDigest(password, salt);
    const timestamp = now();
    const account = {
      id: resolveQaAuthorityFounderId(env, () => 'MAO-' + randomToken(12).replace(/[-_]/g, 'X').toUpperCase()),
      username: identity.username,
      usernameKey: identity.usernameKey,
      passwordSalt: salt,
      passwordHash,
      qqEmail: normalizedEmail(body.qqEmail),
      now: timestamp
    };
    let created = false;
    try {
      created = store.createMaoSuperAdminAccountIfEmpty(account);
    } catch (error) {
      if (/unique|constraint/i.test(String(error?.message || error))) {
        throw new ApiError(409, 'ADMIN_ALREADY_INITIALIZED', '超级管理员已经初始化');
      }
      throw error;
    }
    if (!created) throw new ApiError(409, 'ADMIN_ALREADY_INITIALIZED', '超级管理员已经初始化');
    const founder = store.getMaoAccountById(account.id);
    if (isolatedQaAuthorityFounderId(env) === account.id) {
      // QA setup is a server-to-server operation. Do not mint an orphaned
      // authority session: no authority cookie is ever sent to this browser.
      // The owner explicitly logs in at the existing QA origin afterward.
      return ok({ account: publicAccount(founder), qaSetupComplete: true, nextStep: 'qa_login' });
    }
    return await createSession(founder, request);
  }

  function qaGatewayEnrollmentReady(proof) {
    return env.MAO_QA_ENROLLMENT_ENABLED === 'true' &&
      usesExistingAccountAuthority(env) &&
      env.MAO_QA_AUTHORITY_WORKER === 'maomao-identity-core' &&
      env.MAO_DELEGATED_SOCIAL_ENABLED === 'true' &&
      proof.connected && proof.initialized && proof.configured &&
      proof.qaIsolatedAuthority === true && proof.qaEnrollmentReady === true &&
      proof.qaExpectedFounderId === env.MAO_EXPECTED_FOUNDER_ID;
  }

  // Enrollment is separate from the active-account session path. A pending
  // registrant receives no browser session and cannot use any protected app API.
  function qaCoreEnrollmentReady() {
    if (env.MAO_QA_ENROLLMENT_ENABLED !== 'true' || env.MAO_IDENTITY_MODE !== 'local') return false;
    const founderId = isolatedQaAuthorityFounderId(env);
    if (!founderId) return false;
    const founder = store.getMaoAccountById(founderId);
    return founder?.role === 'super_admin' && founder.status === 'active' &&
      String(env.MAO_SUPER_ADMIN_BOOTSTRAP_SECRET || '').length >= 32 &&
      String(env.DEVICE_SECRET_PEPPER || '').length >= 32;
  }

  async function qaEnrollment(request, path, method) {
    const registering = path === '/api/accounts/enrollment/register';
    const sending = path === '/api/accounts/enrollment/email-verification/send';
    const activating = path === '/api/accounts/enrollment/activate';
    if (method !== 'POST' || (!registering && !activating && !sending) ||
        env.MAO_QA_ENROLLMENT_ENABLED !== 'true') {
      throw new ApiError(404, 'QA_ENROLLMENT_DISABLED', '独立测试账号注册未启用');
    }
    if (cookieValue(request) || request.headers.has('authorization') || request.headers.has('x-mao-account-context')) {
      throw new ApiError(409, 'QA_ENROLLMENT_SESSION_PRESENT', '请先退出当前账号，再注册或验证新的待授权账号');
    }
    const body = await readJsonBody(request);
    const allowed = registering
      ? ['username','password','confirmPassword','qqEmail','emailCode']
      : sending ? ['qqEmail'] : ['identifier','password','inviteCode'];
    if (Object.keys(body).some(key => !allowed.includes(key))) {
      throw new ApiError(400, 'QA_ENROLLMENT_INVALID', '注册或邀请参数无效');
    }

    if (delegated) {
      const proof = await probeExistingIdentityAuthority(env);
      if (!qaGatewayEnrollmentReady(proof)) {
        throw new ApiError(503, 'QA_ENROLLMENT_DISABLED', '独立测试账号注册未就绪');
      }
      // Service binding only; never copy credentials into the preview DB.
      // Preserve the trusted Cloudflare client IP for existing core rate limits.
      const headers = {'content-type':'application/json', origin:'https://mao520.com'};
      const ip = request.headers.get('cf-connecting-ip');
      if (ip) headers['cf-connecting-ip'] = ip;
      let response;
      try {
        response = await env.MAO_IDENTITY_AUTHORITY.fetch(new Request('https://mao520.com' + path, {
          // The deployed Workers runtime rejects 'error' when constructing Request.
          // Manual mode never follows a redirect; reject the returned 3xx below.
          method:'POST', headers, body:JSON.stringify(body), redirect:'manual'
        }));
      } catch {
        throw new ApiError(503,'QA_ENROLLMENT_UNCONFIRMED','账号操作结果尚未确认，请先核对，不要重复注册');
      }
      let payload;
      try { payload = await response.json(); } catch {}
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
          response.redirected || response.status >= 300 && response.status < 400 ||
          payload.ok !== response.ok || response.headers.has('set-cookie')) {
        throw new ApiError(503,'QA_ENROLLMENT_UNCONFIRMED','账号服务结果无法确认');
      }
      if (!response.ok) {
        const code = String(payload.error?.code || '');
        const allowedCodes = ['INVALID_USERNAME','INVALID_PASSWORD','PASSWORD_MISMATCH','INVALID_EMAIL',
          'ACCOUNT_ALREADY_EXISTS','ACCOUNT_REGISTRATION_RATE_LIMITED','LOGIN_RATE_LIMITED',
          'LOGIN_FAILED','INVALID_LOGIN','ACCOUNT_DISABLED','ACCOUNT_NOT_PENDING','INVALID_INVITE_CODE',
          'INVITE_NOT_VALID_FOR_ACCOUNT','ACCOUNT_SESSION_REQUIRED','QA_ENROLLMENT_DISABLED',
          'QA_ENROLLMENT_INVALID','ACCOUNT_SAVE_UNVERIFIED','EMAIL_REQUIRED','EMAIL_VERIFICATION_REQUIRED_FOR_ACTIVATION',
          'EMAIL_VERIFICATION_REQUIRED','EMAIL_VERIFICATION_EXPIRED','EMAIL_CODE_INVALID',
          'EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED','EMAIL_VERIFICATION_RATE_LIMITED',
          'EMAIL_DELIVERY_NOT_CONFIGURED','EMAIL_DELIVERY_FAILED','ACCOUNT_SECURITY_NOT_CONFIGURED'];
        if (!allowedCodes.includes(code) || ![400,401,403,409,429,500,503].includes(response.status)) {
          throw new ApiError(503,'QA_ENROLLMENT_UNCONFIRMED','账号服务结果无法确认');
        }
        throw new ApiError(response.status,code,typeof payload.error?.message === 'string' ?
          payload.error.message.slice(0,200) : '账号操作未完成');
      }
      if (sending) {
        if (response.status !== 200 || payload.sent !== true) {
          throw new ApiError(503, 'QA_ENROLLMENT_UNCONFIRMED', '验证码发送结果无法确认');
        }
        return ok({ sent: true, retryAfter: 60 });
      }
      const a = payload.account;
      if (!a || !ACCOUNT_ID_RE.test(String(a.id || '')) || !QA_NICKNAME_RE.test(String(a.username || '')) ||
          a.role !== 'user' || a.founderNumber != null || a.id === env.MAO_EXPECTED_FOUNDER_ID ||
          a.status !== (registering ? 'pending_invite' : 'active') ||
          response.status !== (registering ? 201 : 200)) {
        throw new ApiError(503,'QA_ENROLLMENT_UNCONFIRMED','账号服务结果无法确认');
      }
      return json({ok:true, account:{id:a.id,username:a.username,role:'user',status:a.status},
        ...(registering ? {nextStep:'invite_required'} : {authorized:true,loginRequired:true})}, response.status);
    }

    if (!qaCoreEnrollmentReady()) {
      throw new ApiError(403,'QA_ENROLLMENT_DISABLED','独立测试账号注册未就绪');
    }
    if (registering && !normalizedEmail(body.qqEmail)) return registerQaNickname(request, body);
    if (registering && !/^\d{6}$/.test(String(body.emailCode || '').trim())) {
      throw new ApiError(400, 'EMAIL_VERIFICATION_REQUIRED', 'QQ 邮箱选填；如果填写，请验证 6 位验证码，或留空继续');
    }
    if (sending || registering) {
      const validatedRequest = new Request(request.url, {
        method: 'POST', headers: request.headers, body: JSON.stringify(body)
      });
      return sending ? sendEmailVerification(validatedRequest) : register(validatedRequest, { qaNickname: true });
    }
    const inviteCode = String(body.inviteCode || '').trim();
    if (!INVITE_RE.test(inviteCode)) throw new ApiError(400,'INVALID_INVITE_CODE','邀请码格式不正确');
    const account = await validateLocalCredentials(request,body);
    if (account.role !== 'user' || account.status !== 'pending_invite') {
      throw new ApiError(409,'ACCOUNT_NOT_PENDING','当前账号不需要邀请码授权');
    }
    if (account.username_key !== qaNicknameKey(account.id) &&
        (!normalizedEmail(account.qq_email) || !account.qq_email_verified_at)) {
      throw new ApiError(403, 'EMAIL_VERIFICATION_REQUIRED_FOR_ACTIVATION', '需先验证 QQ 邮箱才能激活测试账号');
    }
    // A short-lived internal session satisfies the existing transactional
    // invite guard. Its random token is never exposed or accepted from clients.
    const timestamp = now();
    const sessionId = randomToken(12);
    const tokenHash = await sha256Hex(randomToken(32));
    const inviteHash = await sha256Hex('mao-invite|' + inviteCode);
    if (!store.createMaoAccountSession({id:sessionId,accountId:account.id,tokenHash,
        now:timestamp,expiresAt:timestamp+60000})) {
      throw new ApiError(401,'ACCOUNT_SESSION_REQUIRED','待授权账号状态已变化');
    }
    try {
      const accepted = store.redeemMaoInvite({tokenHash:inviteHash,accountId:account.id,sessionId,now:now()});
      if (accepted !== true) {
        throw new ApiError(403,'INVITE_NOT_VALID_FOR_ACCOUNT','邀请码无效、已使用、已过期或不属于当前账号');
      }
      const activated = store.getMaoAccountById(account.id);
      if (!activated || activated.status !== 'active' || activated.role !== 'user') {
        throw new ApiError(503,'ACCOUNT_SAVE_UNVERIFIED','账号授权结果未确认，请先尝试登录');
      }
      return ok({account:publicAccount(activated),authorized:true,loginRequired:true});
    } finally {
      store.revokeMaoAccountSession(sessionId,now());
    }
  }

  async function sendEmailVerification(request) {
    if (delegated) {
      throw new ApiError(403, 'DELEGATED_REGISTRATION_DISABLED', '统一账号系统不支持在此测试入口重新注册');
    }
    const delivery = selectVerificationEmailDelivery(env);
    if (!delivery || typeof delivery.send !== 'function') {
      throw new ApiError(503, 'EMAIL_DELIVERY_NOT_CONFIGURED', '邮箱发送服务尚未接通，暂时无法发送验证码');
    }
    const body = await readJsonBody(request);
    const email = normalizedEmail(body.qqEmail);
    if (!email) throw new ApiError(400, 'EMAIL_REQUIRED', '请输入 QQ 邮箱地址');
    const timestamp = now();
    const pepper = String(env.DEVICE_SECRET_PEPPER || '');
    if (pepper.length < 32) {
      throw new ApiError(503, 'ACCOUNT_SECURITY_NOT_CONFIGURED', '账号安全服务尚未完成配置');
    }
    const ip = String(request.headers.get('cf-connecting-ip') || 'unavailable');
    const emailHash = await sha256Hex('mao-email-verification-email|' + pepper + '|' + email);
    const ipHash = await sha256Hex('mao-email-verification-ip|' + pepper + '|' + ip);
    store.cleanupMaoLoginRateLimits(timestamp, LOGIN_RATE_RETENTION_MS);
    if (store.getMaoLoginRateLimit(emailHash, timestamp, EMAIL_VERIFICATION_WINDOW_MS).blocked ||
        store.getMaoLoginRateLimit(ipHash, timestamp, EMAIL_VERIFICATION_WINDOW_MS).blocked) {
      throw new ApiError(429, 'EMAIL_VERIFICATION_RATE_LIMITED', '验证码请求过于频繁，请稍后再试');
    }
    const emailAttempt = store.recordMaoLoginFailure(emailHash, timestamp, {
      windowMs: EMAIL_VERIFICATION_WINDOW_MS, maxAttempts: 4, blockMs: EMAIL_VERIFICATION_WINDOW_MS
    });
    const ipAttempt = store.recordMaoLoginFailure(ipHash, timestamp, {
      windowMs: EMAIL_VERIFICATION_WINDOW_MS, maxAttempts: 21, blockMs: EMAIL_VERIFICATION_WINDOW_MS
    });
    if (emailAttempt.blocked || ipAttempt.blocked) {
      throw new ApiError(429, 'EMAIL_VERIFICATION_RATE_LIMITED', '验证码请求过于频繁，请稍后再试');
    }

    const id = randomToken(18);
    const code = createEmailVerificationCode();
    const codeHash = await sha256Hex(
      'mao-email-verification-code|' + pepper + '|' + emailHash + '|' + id + '|' + code
    );
    store.createMaoEmailVerificationChallenge({
      id, emailHash, codeHash, ipHash,
      now: timestamp,
      expiresAt: timestamp + EMAIL_VERIFICATION_TTL_MS
    });
    const message = buildMaoVerificationEmail({ code, expiresMinutes: 5 });
    try {
      const emailMessage = {
        from: {
          email: String(env.MAO_EMAIL_FROM || 'no-reply@mail.mao520.com'),
          name: 'Mao'
        },
        to: email,
        subject: message.subject,
        html: message.html,
        text: message.text
      };
      const response = env.MAO_EMAIL_PROVIDER === 'resend'
        ? await delivery.send(emailMessage, { challengeId: id })
        : await delivery.send(emailMessage);
      if (!response || typeof response.messageId !== 'string' || !response.messageId) {
        throw new Error('delivery_rejected');
      }
    } catch (error) {
      store.deleteMaoEmailVerificationChallenge(id);
      const deliveryCode = String(error?.code || '');
      if (deliveryCode === 'E_RECIPIENT_PLAN_RESTRICTED' ||
          deliveryCode === 'E_RECIPIENT_NOT_ALLOWED') {
        throw new ApiError(
          503,
          'EMAIL_RECIPIENT_NOT_ALLOWED',
          '当前免费邮件服务只允许向已验证的收件邮箱发送；这个邮箱尚未完成验证。'
        );
      }
      if (['E_SENDER_DOMAIN_NOT_AVAILABLE', 'E_SENDER_DOMAIN_NOT_CONFIGURED', 'E_EMAIL_SENDING_NOT_READY'].includes(deliveryCode)) {
        throw new ApiError(503, 'EMAIL_SENDER_NOT_READY', 'MAO 邮件发送域名尚未完成配置，请稍后重试');
      }
      if (deliveryCode === 'E_RATE_LIMIT_EXCEEDED' || deliveryCode === 'E_DAILY_LIMIT_EXCEEDED') {
        throw new ApiError(429, 'EMAIL_DELIVERY_RATE_LIMITED', '邮件发送次数已达到服务限制，请稍后重试');
      }
      throw new ApiError(503, 'EMAIL_DELIVERY_FAILED', '验证码邮件暂时发送失败，请稍后重试');
    }
    return ok({ sent: true, expiresIn: EMAIL_VERIFICATION_TTL_MS / 1000, retryAfter: 60 });
  }

  // The dedicated isolated QA authority alone creates these rows. Keep the
  // visible nickname separate from login identity, which is the permanent ID.
  function qaNickname(value) {
    const username = String(value || '').trim();
    if (!QA_NICKNAME_RE.test(username)) {
      throw new ApiError(400, 'INVALID_USERNAME', '昵称需要为 1–24 位汉字、字母、数字、下划线或连字符');
    }
    return username;
  }
  async function registerQaNickname(request, body) {
    const username = qaNickname(body.username);
    const password = String(body.password || '');
    if (password.length < 10 || password.length > 128) {
      throw new ApiError(400, 'INVALID_PASSWORD', '密码长度需要为 10–128 位');
    }
    if (body.confirmPassword !== password) throw new ApiError(400, 'PASSWORD_MISMATCH', '两次输入的密码不一致');
    const timestamp = now();
    const pepper = String(env.DEVICE_SECRET_PEPPER || '');
    const ip = String(request.headers.get('cf-connecting-ip') || 'unavailable');
    const registrationIpHash = await sha256Hex('mao-register|' + pepper + '|' + ip);
    if (store.countMaoAccountsByRegistrationIp(registrationIpHash, timestamp - 3600000) >= 8) {
      throw new ApiError(429, 'ACCOUNT_REGISTRATION_RATE_LIMITED', '当前网络注册次数过多，请稍后再试');
    }
    const id = 'MAO-' + randomToken(12).replace(/[-_]/g, 'X').toUpperCase();
    const passwordSalt = randomToken(16);
    const passwordHash = await passwordDigest(password, passwordSalt);
    const created = store.createMaoAccount({
      id, username, usernameKey: qaNicknameKey(id), passwordSalt, passwordHash,
      qqEmail: null, registrationIpHash, now: timestamp
    });
    if (!created) {
      throw new ApiError(429, 'ACCOUNT_REGISTRATION_RATE_LIMITED', '当前网络注册次数过多，请稍后再试');
    }
    const persisted = store.getMaoAccountById(id);
    if (!persisted || persisted.id !== id || persisted.role !== 'user' ||
        persisted.status !== 'pending_invite' || persisted.username_key !== qaNicknameKey(id) ||
        persisted.qq_email_verified_at != null) {
      throw new ApiError(500, 'ACCOUNT_SAVE_UNVERIFIED', '账号保存结果无法确认，请先尝试登录，不要重复注册');
    }
    return json({ ok: true, account: publicAccount(persisted), nextStep: 'invite_required' }, 201);
  }

  async function register(request, options = {}) {
    if (delegated) {
      throw new ApiError(403, 'DELEGATED_REGISTRATION_DISABLED', '测试版与统一账号共用身份，请使用原账号登录，不需要重新注册');
    }
    const body = await readJsonBody(request);
    const id = 'MAO-' + randomToken(12).replace(/[-_]/g, 'X').toUpperCase();
    const identity = options.qaNickname ? { username: qaNickname(body.username), usernameKey: qaNicknameKey(id) } : normalizedUsername(body.username);
    const email = normalizedEmail(body.qqEmail);
    if (!email) throw new ApiError(400, 'EMAIL_REQUIRED', '注册 MAO 账号必须绑定 QQ 邮箱');
    const emailCode = String(body.emailCode || '').trim();
    if (!/^\d{6}$/.test(emailCode)) {
      throw new ApiError(400, 'EMAIL_VERIFICATION_REQUIRED', '请输入邮箱收到的 6 位验证码');
    }
    const password = String(body.password || '');
    if (password.length < 10 || password.length > 128) {
      throw new ApiError(400, 'INVALID_PASSWORD', '密码长度需要为 10–128 位');
    }
    if (body.confirmPassword !== password) {
      throw new ApiError(400, 'PASSWORD_MISMATCH', '两次输入的密码不一致');
    }
    const timestamp = now();
    const pepper = String(env.DEVICE_SECRET_PEPPER || '');
    if (pepper.length < 32) {
      throw new ApiError(503, 'ACCOUNT_SECURITY_NOT_CONFIGURED', '账号安全服务尚未完成配置');
    }
    const ip = String(request.headers.get('cf-connecting-ip') || 'unavailable');
    const registrationIpHash = await sha256Hex('mao-register|' + pepper + '|' + ip);
    if (store.countMaoAccountsByRegistrationIp(registrationIpHash, timestamp - 60 * 60 * 1000) >= 8) {
      throw new ApiError(429, 'ACCOUNT_REGISTRATION_RATE_LIMITED', '当前网络注册次数过多，请稍后再试');
    }
    const emailHash = await sha256Hex('mao-email-verification-email|' + pepper + '|' + email);
    // The challenge ID is included in the code digest, so the store performs a
    // constant-time comparison against the latest unexpired challenge for this
    // mailbox and increments the bounded attempt counter on every bad code.
    const pending = store.getLatestMaoEmailVerificationChallenge?.(emailHash, timestamp);
    if (!pending) {
      throw new ApiError(400, 'EMAIL_VERIFICATION_EXPIRED', '验证码已过期或不存在，请重新获取');
    }
    const codeHash = await sha256Hex(
      'mao-email-verification-code|' + pepper + '|' + emailHash + '|' + pending.id + '|' + emailCode
    );
    const verified = store.verifyMaoEmailVerificationCode({ emailHash, codeHash, now: timestamp });
    if (verified === 'attempts_exceeded') {
      throw new ApiError(429, 'EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED', '验证码错误次数过多，请重新获取');
    }
    if (verified !== 'valid') {
      throw new ApiError(400, verified === 'not_found' ? 'EMAIL_VERIFICATION_EXPIRED' : 'EMAIL_CODE_INVALID',
        verified === 'not_found' ? '验证码已过期或不存在，请重新获取' : '邮箱验证码不正确');
    }

    const salt = randomToken(16);
    const passwordHash = await passwordDigest(password, salt);
    const account = {
      id,
      username: identity.username,
      usernameKey: identity.usernameKey,
      passwordSalt: salt,
      passwordHash,
      qqEmail: email,
      registrationIpHash,
      now: timestamp
    };
    try {
      const created = store.createMaoAccountWithVerifiedEmail({ account, emailHash, codeHash });
      if (created === 'rate_limited') {
        throw new ApiError(429, 'ACCOUNT_REGISTRATION_RATE_LIMITED', '当前网络注册次数过多，请稍后再试');
      }
      if (created === 'verification_invalid' || !created) {
        throw new ApiError(409, 'EMAIL_VERIFICATION_EXPIRED', '邮箱验证状态已失效，请重新获取验证码');
      }
      const persisted = store.getMaoAccountById(account.id);
      if (!persisted || persisted.id !== account.id || persisted.role !== 'user' ||
          persisted.status !== 'pending_invite' || persisted.username_key !== identity.usernameKey ||
          persisted.qq_email !== email ||
          !persisted.qq_email_verified_at) {
        throw new ApiError(500, 'ACCOUNT_SAVE_UNVERIFIED', '账号保存结果无法确认，请先尝试登录，不要重复注册');
      }
      return json({ ok: true, account: publicAccount(persisted), nextStep: 'invite_required' }, 201);
    } catch (error) {
      if (/unique|constraint/i.test(String(error?.message || error))) {
        throw new ApiError(409, 'ACCOUNT_ALREADY_EXISTS', '用户名或邮箱已被使用');
      }
      throw error;
    }
  }

  async function validateLocalCredentials(request, body) {
    const identifier = String(body.identifier || '').trim();
    const password = String(body.password || '');
    if (!identifier || password.length > 128) {
      throw new ApiError(400, 'INVALID_LOGIN', '请输入账号和密码');
    }
    const pepper = String(env.DEVICE_SECRET_PEPPER || '');
    if (pepper.length < 32) {
      throw new ApiError(503, 'ACCOUNT_SECURITY_NOT_CONFIGURED', '账号安全服务尚未完成配置');
    }
    const ip = String(request.headers.get('cf-connecting-ip') || 'unavailable');
    const ipRateLimitKey = await sha256Hex('mao-login|' + pepper + '|' + ip);
    const rateLimitTimestamp = now();
    // The IP bucket is an aggregate safety ceiling for shared networks. Its
    // count is never cleared by one user's successful login.
    store.cleanupMaoLoginRateLimits(rateLimitTimestamp, LOGIN_RATE_RETENTION_MS);
    if (store.getMaoLoginRateLimit(ipRateLimitKey, rateLimitTimestamp, LOGIN_RATE_WINDOW_MS).blocked) {
      throw new ApiError(429, 'LOGIN_RATE_LIMITED', '登录尝试过多，请 15 分钟后再试');
    }

    const account = store.getMaoAccountByIdentifier(identifier);
    // Resolve aliases (username, permanent MAO ID, verified email) to the same
    // account bucket. Unknown identifiers use their normalized input so they
    // receive the same failure cadence without storing plaintext identifiers.
    const accountBucketIdentity = account?.id || identifier.toLowerCase();
    const accountIpRateLimitKey = await sha256Hex(
      'mao-login-account-ip|' + pepper + '|' + accountBucketIdentity + '|' + ip
    );
    if (store.getMaoLoginRateLimit(accountIpRateLimitKey, rateLimitTimestamp, LOGIN_RATE_WINDOW_MS).blocked) {
      throw new ApiError(429, 'LOGIN_RATE_LIMITED', '登录尝试过多，请 15 分钟后再试');
    }

    const recordLoginFailure = () => {
      const failedAt = now();
      const ipFailure = store.recordMaoLoginFailure(ipRateLimitKey, failedAt, {
        windowMs: LOGIN_RATE_WINDOW_MS,
        maxAttempts: LOGIN_IP_MAX_ATTEMPTS
      });
      const accountIpFailure = store.recordMaoLoginFailure(accountIpRateLimitKey, failedAt, {
        windowMs: LOGIN_RATE_WINDOW_MS,
        maxAttempts: LOGIN_ACCOUNT_IP_MAX_ATTEMPTS
      });
      return ipFailure.blocked || accountIpFailure.blocked;
    };

    if (!account) {
      // Spend comparable password-hash work for unknown identifiers to reduce
      // account enumeration through response timing.
      await passwordDigest(password, 'AAAAAAAAAAAAAAAAAAAAAA');
      if (recordLoginFailure()) {
        throw new ApiError(429, 'LOGIN_RATE_LIMITED', '登录尝试过多，请 15 分钟后再试');
      }
      throw new ApiError(401, 'LOGIN_FAILED', '账号或密码不正确');
    }
    const actual = await passwordDigest(password, account.password_salt);
    if (!timingSafeEqualHex(actual, account.password_hash)) {
      audit('login_failed', account.id, { reason: 'bad_password' }, null);
      if (recordLoginFailure()) {
        throw new ApiError(429, 'LOGIN_RATE_LIMITED', '登录尝试过多，请 15 分钟后再试');
      }
      throw new ApiError(401, 'LOGIN_FAILED', '账号或密码不正确');
    }
    // A successful login clears only this account + this IP's failure bucket.
    // The shared IP aggregate deliberately survives until its window expires.
    store.clearMaoLoginRateLimit(accountIpRateLimitKey);
    if (account.status === 'disabled' || account.status === 'revoked') {
      audit('login_failed', account.id, { reason: 'account_disabled' }, null);
      throw new ApiError(403, 'ACCOUNT_DISABLED', '您的账号已被禁用');
    }
    return account;
  }

  async function login(request) {
    const body = await readJsonBody(request);
    if (!delegated) {
      const account = await validateLocalCredentials(request, body);
      return await createSession(account, request);
    }

    const authority = await callIdentityAuthority(env, 'authenticate', {
      identifier: String(body.identifier || '').trim(),
      password: String(body.password || '')
    }, request.headers.get('cf-connecting-ip'));
    const undoUnusedAuthoritySession = async () => {
      if (usesExistingAccountAuthority(env) && authority.authoritySessionToken) {
        // No browser received this token when local admission fails.
        // Revoke the just-issued central session rather than leave it orphaned.
        try {
          await callIdentityAuthority(env, 'logout', {
            sessionToken: authority.authoritySessionToken
          });
        } catch {}
      }
    };
    try {
      assertIsolatedQaFounder(authority);
      // The authority never exports the real password hash, email or session.
      // This unguessable local password placeholder cannot be used to sign in.
      const imported = store.importMaoDelegatedAccount({
        ...authority,
        passwordSalt: randomToken(16),
        passwordHash: await sha256Hex('mao-delegated-no-password|' + randomToken(32)),
        now: now()
      });
      if (!imported) {
        throw new ApiError(409, 'DELEGATED_IDENTITY_CONFLICT', '测试库已有冲突身份，已拒绝覆盖，请联系管理员修复');
      }
      // Same authoritative session, different host-only HttpOnly cookie.
      // This session remains valid only while the central Worker accepts it.
      return await createSession(imported, request, authority.authoritySessionToken || null);
    } catch (error) {
      await undoUnusedAuthoritySession();
      throw error;
    }
  }

  async function issuerAuthenticate(request) {
    await assertTrustedIdentityIssuerRequest(request, env);
    const body = await readJsonBody(request);
    const account = await validateLocalCredentials(request, body);
    if (account.status !== 'active') {
      throw new ApiError(403, 'INVITE_REQUIRED', '该账号尚未获得使用授权');
    }
    // No authority session or Set-Cookie is ever minted for this service call.
    return ok({ account: publicAccount(account) });
  }

  async function issuerStatus(request) {
    await assertTrustedIdentityIssuerRequest(request, env);
    const body = await readJsonBody(request, 256);
    if (!ACCOUNT_ID_RE.test(String(body.accountId || ''))) {
      throw new ApiError(400, 'INVALID_ACCOUNT_ID', '账号 ID 格式不正确');
    }
    const account = store.getMaoAccountById(body.accountId);
    if (!account || account.status !== 'active') {
      throw new ApiError(403, 'ACCOUNT_DISABLED', '账号不存在或已失效');
    }
    return ok({ account: publicAccount(account) });
  }

  async function issuerBackgroundSession(request) {
    await assertBackgroundIdentityIssuer(request, env);
    const body = await readJsonBody(request, 256);
    if (typeof body.accountId !== 'string' || !ACCOUNT_ID_RE.test(body.accountId) ||
        typeof body.sessionHash !== 'string' || !/^[0-9a-f]{64}$/.test(body.sessionHash) ||
        Object.keys(body).some(key => !['accountId', 'sessionHash'].includes(key))) {
      throw new ApiError(400, 'INVALID_BACKGROUND_SESSION', '后台会话标识无效');
    }
    const session = store.getMaoAccountSession(body.sessionHash);
    const expiresAt = Number(session?.expires_at);
    if (!session || session.account_id !== body.accountId || session.session_revoked_at != null ||
        session.status !== 'active' || !Number.isSafeInteger(expiresAt) || expiresAt <= now() ||
        !(Number(session.session_last_used_at) > now() - SESSION_IDLE_TIMEOUT_MS) ||
        (session.role !== 'super_admin' && session.authorized_at == null)) {
      return ok({ active: false });
    }
    // Return only the identity fields needed for exact mirror comparison.
    return ok({ active: true, account: {
      id: session.account_id, username: session.username, role: session.role, status: 'active',
      ...(session.role === 'user' && session.username_key === qaNicknameKey(session.account_id) ? { qaNicknameOnly: true } : {}),
      ...(session.role === 'super_admin' ? { founderNumber: '001' } : {})
    } });
  }

  async function currentAccount(request, gateSession = null) {
    // Read-only: reuse the identity the unified gate already verified in
    // this same request instead of re-authenticating (in delegated mode
    // that is a second authority round-trip per probe).
    const account = gateSession || await getAuthenticatedAccount(request, { touch: false });
    if (!account) throw new ApiError(401, 'LOGIN_REQUIRED', '请先登录 MAO 账号');
    return ok({ account: publicAccount(account) });
  }

  async function accountSecurity(request, gateSession = null) {
    const actor = gateSession || await getAuthenticatedAccount(request, { touch: false });
    if (!actor) throw new ApiError(401, 'LOGIN_REQUIRED', '请先登录 MAO 账号');
    const timestamp = now();
    return ok({
      currentSessionId: actor.session_id,
      devices: store.listMaoAccountDevices(actor.account_id).map(device => ({
        id: device.id,
        label: device.label || '',
        platform: device.platform || '',
        createdAt: Number(device.created_at),
        lastSeenAt: Number(device.last_seen_at),
        revokedAt: device.revoked_at == null ? null : Number(device.revoked_at)
      })),
      sessions: store.listMaoAccountSessions(actor.account_id).map(session => ({
        id: session.id,
        createdAt: Number(session.created_at),
        expiresAt: Number(session.expires_at),
        lastUsedAt: Number(session.last_used_at),
        revokedAt: session.revoked_at == null ? null : Number(session.revoked_at),
        expired: session.revoked_at == null && (!Number.isSafeInteger(Number(session.expires_at)) || Number(session.expires_at) <= timestamp ||
          !(Number(session.last_used_at) > timestamp - SESSION_IDLE_TIMEOUT_MS)),
        current: session.id === actor.session_id
      }))
    });
  }

  async function revokeOwnSession(request, sessionId) {
    const actor = await getAuthenticatedAccount(request);
    if (!actor || !['active', 'pending_invite'].includes(actor.status)) {
      throw new ApiError(401, 'LOGIN_REQUIRED', '请先登录 MAO 账号');
    }
    if (!store.revokeMaoAccountSessionForAccount(actor.account_id, sessionId, now())) {
      throw new ApiError(404, 'SESSION_NOT_FOUND', '登录会话不存在或已经退出');
    }
    const response = ok({ revoked: true, current: sessionId === actor.session_id });
    return sessionId === actor.session_id ? clearSessionCookie(response, request) : response;
  }

  async function revokeOtherSessions(request) {
    const actor = await getAuthenticatedAccount(request);
    if (!actor || !['active', 'pending_invite'].includes(actor.status)) {
      throw new ApiError(401, 'LOGIN_REQUIRED', '请先登录 MAO 账号');
    }
    const revoked = store.revokeMaoAccountSessionsExcept(actor.account_id, actor.session_id, now());
    return ok({ revoked: true, revokedSessions: Number(revoked || 0) });
  }

  async function revokeOwnDevice(request, deviceId) {
    const actor = await getAuthenticatedAccount(request);
    if (!actor || actor.status !== 'active') {
      throw new ApiError(401, 'LOGIN_REQUIRED', '请先登录 MAO 账号');
    }
    if (!store.revokeMaoAccountDevice(actor.account_id, deviceId, now())) {
      throw new ApiError(404, 'DEVICE_NOT_FOUND', '设备不存在或已经撤销');
    }
    return ok({ revoked: true });
  }

  async function changePassword(request) {
    const actor = await getAuthenticatedAccount(request);
    if (!actor || actor.status !== 'active') {
      throw new ApiError(401, 'LOGIN_REQUIRED', '请先登录 MAO 账号');
    }
    const pepper = String(env.DEVICE_SECRET_PEPPER || '');
    if (pepper.length < 32) {
      throw new ApiError(503, 'ACCOUNT_SECURITY_NOT_CONFIGURED', '账号安全服务尚未完成配置');
    }
    const ip = String(request.headers.get('cf-connecting-ip') || 'unavailable');
    const rateLimitKey = await sha256Hex('mao-password-change|' + pepper + '|' + ip + '|' + actor.account_id);
    if (store.getMaoLoginRateLimit(rateLimitKey, now()).blocked) {
      throw new ApiError(429, 'PASSWORD_CHANGE_RATE_LIMITED', '密码验证尝试过多，请 15 分钟后再试');
    }

    const body = await readJsonBody(request);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 10 || newPassword.length > 128) {
      throw new ApiError(400, 'INVALID_PASSWORD', '新密码长度需要为 10–128 位');
    }
    if (body.confirmPassword !== newPassword) {
      throw new ApiError(400, 'PASSWORD_MISMATCH', '两次输入的新密码不一致');
    }
    const account = store.getMaoAccountById(actor.account_id);
    if (!account) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '账号不存在');
    const currentDigest = await passwordDigest(currentPassword, account.password_salt);
    if (!timingSafeEqualHex(currentDigest, account.password_hash)) {
      const failed = store.recordMaoLoginFailure(rateLimitKey, now());
      if (failed.blocked) {
        throw new ApiError(429, 'PASSWORD_CHANGE_RATE_LIMITED', '密码验证尝试过多，请 15 分钟后再试');
      }
      throw new ApiError(401, 'CURRENT_PASSWORD_INVALID', '当前密码不正确');
    }
    if (timingSafeEqualHex(await passwordDigest(newPassword, account.password_salt), account.password_hash)) {
      throw new ApiError(400, 'PASSWORD_REUSE', '新密码不能与当前密码相同');
    }
    // Pre-compute every hash before the transaction, then commit the
    // password, other-session revocation, surviving-token replacement
    // (grace cleared) and audit atomically. If the credential version or
    // session raced us, the store rolls back and we ask for a fresh login
    // instead of reporting a change that only half happened.
    const salt = randomToken(16);
    const digest = await passwordDigest(newPassword, salt);
    const currentToken = cookieValue(request);
    const rotateToken = !delegated && !request.headers.get('authorization') && Boolean(currentToken);
    const nextToken = rotateToken ? randomToken(32) : null;
    const result = store.updateMaoAccountPasswordAndRevokeOtherSessions({
      accountId: actor.account_id,
      keepSessionId: actor.session_id,
      passwordSalt: salt,
      passwordHash: digest,
      expectedPasswordSalt: account.password_salt,
      expectedPasswordHash: account.password_hash,
      currentTokenHash: currentToken ? await sha256Hex(currentToken) : null,
      nextTokenHash: nextToken ? await sha256Hex(nextToken) : null,
      now: now()
    });
    if (!result) {
      throw new ApiError(409, 'PASSWORD_UPDATE_FAILED', '账号状态已变化，请重新登录后再修改密码');
    }
    store.clearMaoLoginRateLimit(rateLimitKey);
    if (nextToken && result.tokenRotated) {
      return withSessionCookie(ok({ changed: true, sessionsRevoked: true, tokenRotated: true }), nextToken, request);
    }
    return ok({ changed: true, sessionsRevoked: true });
  }


  async function logout(request) {
    const token = cookieValue(request);
    if (token) {
      const session = store.getMaoAccountSession(await sha256Hex(token), now());
      if (session && !session.session_revoked_at &&
          typeof store.revokeMaoSessionsCascade === 'function') {
        // Revocation, push-consent cascade and audit commit together;
        // an already-revoked/expired session simply clears the cookie.
        store.revokeMaoSessionsCascade({
          accountId: session.account_id, onlySessionId: session.session_id,
          actorAccountId: session.account_id, action: 'logout', now: now()
        });
      } else if (session && !session.session_revoked_at) {
        store.revokeMaoAccountSession(session.session_id, now());
      }
      if (usesExistingAccountAuthority(env)) {
        // Local logout succeeds even if the authority is unavailable.
        // Never claim global revocation when it wasn't confirmed.
        try {
          await callIdentityAuthority(env, 'logout', { sessionToken: token });
          return clearSessionCookie(ok({ loggedOut: true, authoritySessionRevoked: true }), request);
        } catch {
          return clearSessionCookie(ok({ loggedOut: true, authoritySessionRevoked: false }), request);
        }
      }
    }
    return clearSessionCookie(ok({ loggedOut: true }), request);
  }

  async function redeemInvite(request) {
    const account = await getAuthenticatedAccount(request);
    if (!account) throw new ApiError(401, 'LOGIN_REQUIRED', '请先登录 MAO 账号');
    if (account.status !== 'pending_invite') {
      throw new ApiError(409, 'ACCOUNT_NOT_PENDING', '当前账号不需要邀请码授权');
    }
    const body = await readJsonBody(request);
    const inviteCode = String(body.inviteCode || '').trim();
    if (!INVITE_RE.test(inviteCode)) {
      throw new ApiError(400, 'INVALID_INVITE_CODE', '邀请码格式不正确');
    }
    const accepted = store.redeemMaoInvite({
      tokenHash: await sha256Hex('mao-invite|' + inviteCode),
      accountId: account.id,
      sessionId: account.session_id,
      now: now()
    });
    if (accepted === 'session_invalid') {
      throw new ApiError(401, 'ACCOUNT_SESSION_REQUIRED', '登录会话已失效，请重新登录后再验证邀请码');
    }
    if (!accepted) {
      throw new ApiError(403, 'INVITE_NOT_VALID_FOR_ACCOUNT', '邀请码无效、已使用、已过期或不属于当前账号');
    }
    return ok({ account: publicAccount(store.getMaoAccountById(account.id)), authorized: true });
  }

  async function createInvite(request) {
    const actor = await requireActiveAdmin(request);
    const body = await readJsonBody(request);
    const targetAccountId = String(body.targetAccountId || '').trim();
    const targetEmail = normalizedEmail(body.targetEmail);
    if (Boolean(targetAccountId) === Boolean(targetEmail)) {
      throw new ApiError(400, 'INVITE_TARGET_REQUIRED', '必须指定一个 MAO 永久 ID 或已验证邮箱');
    }
    if (targetAccountId && !ACCOUNT_ID_RE.test(targetAccountId)) {
      throw new ApiError(400, 'INVALID_TARGET_ACCOUNT', 'MAO 永久 ID 格式不正确');
    }
    if (targetAccountId) {
      const target = store.getMaoAccountById(targetAccountId);
      if (!target || target.role === 'super_admin' || target.status !== 'pending_invite') {
        throw new ApiError(404, 'INVITE_TARGET_NOT_FOUND', '找不到符合条件的待授权账号');
      }
    }
    if (targetEmail) {
      const verifiedOwner = store.findVerifiedMaoEmail(targetEmail);
      const target = verifiedOwner ? store.getMaoAccountById(verifiedOwner.id) : null;
      if (!target || target.status !== 'pending_invite') {
        throw new ApiError(409, 'EMAIL_NOT_VERIFIED', '该邮箱尚未验证，或没有对应的待授权账号');
      }
    }
    const maxUses = body.maxUses == null ? 1 : Number(body.maxUses);
    if (maxUses !== 1) {
      throw new ApiError(400, 'INVALID_INVITE_USES', 'MAO 采用一人一码，每个邀请码只能成功授权一个账号');
    }
    const ttlHours = body.ttlHours == null ? 168 : Number(body.ttlHours);
    if (!Number.isInteger(ttlHours) || ttlHours < 1 || ttlHours > 720) {
      throw new ApiError(400, 'INVALID_INVITE_EXPIRY', '邀请码有效期需要为 1–720 小时');
    }
    const timestamp = now();
    if (store.hasActiveMaoInvite({ targetAccountId, targetEmail, now: timestamp })) {
      throw new ApiError(409, 'INVITE_ALREADY_ACTIVE', '该账号已有尚未使用且未过期的邀请码，请先撤销原邀请码');
    }
    const code = randomToken(32);
    const inviteId = randomToken(16);
    const expiresAt = timestamp + ttlHours * 60 * 60 * 1000;
    const inserted = store.insertMaoInvite({
      id: inviteId,
      tokenHash: await sha256Hex('mao-invite|' + code),
      targetAccountId,
      targetEmail,
      maxUses,
      createdByAccountId: actor.account_id,
      actorSessionId: actor.session_id,
      now: timestamp,
      expiresAt
    });
    if (inserted === 'actor_session_invalid') {
      throw new ApiError(403, 'ADMIN_SESSION_REVOKED', '管理员会话已失效，请重新登录后再操作');
    }
    if (inserted === 'target_not_pending') {
      throw new ApiError(409, 'INVITE_TARGET_NOT_PENDING', '该账号状态已经变化，不能生成邀请码；请刷新账号状态后重试');
    }
    if (!inserted) {
      throw new ApiError(409, 'INVITE_ALREADY_ACTIVE', '该账号已有尚未使用且未过期的邀请码，请先撤销原邀请码');
    }
    return json({
      ok: true,
      invite: { id: inviteId, code, targetAccountId: targetAccountId || null, targetEmail, maxUses, expiresAt },
      warning: '邀请码仅展示这一次，请安全交付给指定对象'
    }, 201);
  }

  async function adminAccounts(request) {
    await requireActiveAdmin(request);
    const options = adminDirectoryOptions(request, ['all', 'pending_invite', 'active', 'restricted'], ACCOUNT_ID_RE);
    const rows = store.listMaoAccounts(options);
    const hasMore = rows.length > options.limit;
    const accounts = rows.slice(0, options.limit);
    const last = accounts[accounts.length - 1] || null;
    return ok({
      accounts: accounts.map(account => ({
        ...account,
        qq_email_verified_at: account.qq_email_verified_at == null ? null : Number(account.qq_email_verified_at)
      })),
      page: {
        limit: options.limit,
        totalCount: store.countMaoAccounts(options),
        hasMore,
        nextCursor: hasMore && last ? String(last.created_at) + ':' + last.id : null
      },
      summary: store.getMaoAccountDirectorySummary()
    });
  }

  async function adminInvites(request) {
    await requireActiveAdmin(request);
    const options = adminDirectoryOptions(
      request,
      ['all', 'pending', 'used', 'expired', 'revoked'],
      /^[A-Za-z0-9_-]{16,64}$/
    );
    const rows = store.listMaoInvites({ ...options, now: now() });
    const hasMore = rows.length > options.limit;
    const invites = rows.slice(0, options.limit);
    const last = invites[invites.length - 1] || null;
    return ok({
      invites,
      page: {
        limit: options.limit,
        totalCount: store.countMaoInvites({ search: options.search, status: options.status, now: now() }),
        hasMore,
        nextCursor: hasMore && last ? String(last.created_at) + ':' + last.id : null
      },
      summary: store.getMaoInviteDirectorySummary(now())
    });
  }

  async function adminAccountDetail(request, accountId) {
    const actor = await requireActiveAdmin(request);
    const account = store.getMaoAccountById(accountId);
    if (!account) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '账号不存在');

    // Return only fields needed by the creator UI. Never expose password
    // material, registration hashes, invitation hashes, or raw invite codes.
    const publicAccount = {
      id: String(account.id),
      username: String(account.username || ''),
      role: String(account.role || 'user'),
      status: String(account.status || ''),
      qq_email: account.qq_email == null ? null : String(account.qq_email),
      qq_email_verified_at: account.qq_email_verified_at == null ? null : Number(account.qq_email_verified_at),
      created_at: Number(account.created_at || 0),
      authorized_at: account.authorized_at == null ? null : Number(account.authorized_at),
      disabled_at: account.disabled_at == null ? null : Number(account.disabled_at),
      revoked_at: account.revoked_at == null ? null : Number(account.revoked_at)
    };

    // Read account state and its pending invitation together in one Worker
    // request so the UI never combines a stale list row with a newer invite.
    const row = account.status === 'pending_invite'
      ? store.getActiveMaoInviteForAccount(accountId, now())
      : null;
    return ok({
      account: publicAccount,
      grantExpiresAt: account.grant_expires_at ?? null,
      securityReview: accountReview(store, account, actor, now()),
      invite: row ? {
        id: String(row.id),
        expiresAt: Number(row.expires_at),
        maxUses: Number(row.max_uses || 1),
        usedCount: Number(row.used_count || 0)
      } : null
    });
  }

  async function adminActiveInvite(request, accountId) {
    await requireActiveAdmin(request);
    const account = store.getMaoAccountById(accountId);
    if (!account) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '账号不存在');
    const row = store.getActiveMaoInviteForAccount(accountId, now());
    return ok({
      invite: row ? {
        id: String(row.id),
        expiresAt: Number(row.expires_at),
        maxUses: Number(row.max_uses || 1),
        usedCount: Number(row.used_count || 0)
      } : null
    });
  }

  function adminAuditOptions(request) {
    const url = new URL(request.url);
    const options = adminDirectoryOptions(request, ['all'], /^audit_[A-Za-z0-9_-]{8,80}$/);
    const type = String(url.searchParams.get('type') || 'all');
    if (!['all', 'account', 'invite'].includes(type)) {
      throw new ApiError(400, 'INVALID_AUDIT_FILTER', '操作记录筛选条件不正确');
    }
    const rawSince = url.searchParams.get('since');
    let since = null;
    if (rawSince != null && rawSince !== '') {
      since = Number(rawSince);
      if (!Number.isSafeInteger(since) || since < 0 || since > now()) {
        throw new ApiError(400, 'INVALID_AUDIT_RANGE', '操作记录时间范围不正确');
      }
    }
    return { ...options, type, since };
  }

  async function adminAudit(request) {
    await requireActiveAdmin(request);
    const options = adminAuditOptions(request);
    const rows = store.listMaoAccountAuditEvents(options);
    const hasMore = rows.length > options.limit;
    const pageRecords = rows.slice(0, options.limit);
    const last = pageRecords[pageRecords.length - 1] || null;
    const records = pageRecords.map(record => {
      let detail = {};
      try { detail = JSON.parse(String(record.detail_json || '{}')); } catch {}
      return {
        id: String(record.id),
        actorAccountId: record.actor_account_id == null ? null : String(record.actor_account_id),
        actorUsername: record.actor_username == null ? '' : String(record.actor_username),
        actorType: ['invite_redeem', 'account_register', 'login_success', 'login_failed',
            'logout', 'session_revoke', 'sessions_revoke_others', 'session_cap_evict',
            'session_rotate', 'session_idle_expire', 'password_change', 'device_revoke']
            .includes(record.action)
          ? 'account'
          : (record.action === 'admin_bootstrap' ? 'system' : 'admin'),
        targetAccountId: record.target_account_id == null ? null : String(record.target_account_id),
        targetUsername: record.target_username == null ? '' : String(record.target_username),
        action: String(record.action),
        reasonCode: /^[a-z][a-z0-9_]{0,63}$/.test(String(detail.reasonCode || ''))
          ? String(detail.reasonCode) : null,
        fromStatus: ['pending_invite', 'active', 'disabled', 'revoked'].includes(detail.fromStatus)
          ? detail.fromStatus : null,
        toStatus: ['pending_invite', 'active', 'disabled', 'revoked'].includes(detail.toStatus)
          ? detail.toStatus : null,
        inviteId: detail.inviteId == null ? null : String(detail.inviteId),
        sourceAction: ['disable', 'restore', 'revoke'].includes(detail.sourceAction)
          ? detail.sourceAction : null,
        expiresAt: detail.expiresAt == null ? null : Number(detail.expiresAt),
        maxUses: detail.maxUses == null ? null : Number(detail.maxUses),
        usedCount: detail.usedCount == null ? null : Number(detail.usedCount),
        revokedSessions: detail.revokedSessions == null ? null : Number(detail.revokedSessions),
        revokedInvites: detail.revokedInvites == null ? null : Number(detail.revokedInvites),
        createdAt: Number(record.created_at)
      };
    });
    return ok({
      records,
      page: {
        limit: options.limit,
        totalCount: store.countMaoAccountAuditEvents(options),
        hasMore,
        nextCursor: hasMore && last ? String(last.created_at) + ':' + last.id : null
      },
      summary: store.getMaoAccountAuditSummary()
    });
  }

  async function adminAccountAudit(request, accountId) {
    await requireActiveAdmin(request);
    const account = store.getMaoAccountById(accountId);
    if (!account) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '账号不存在');
    const options = adminDirectoryOptions(request, ['all'], /^audit_[A-Za-z0-9_-]{8,80}$/);
    const rows = store.listMaoAccountAudit(accountId, options);
    const hasMore = rows.length > options.limit;
    const pageRecords = rows.slice(0, options.limit);
    const last = pageRecords[pageRecords.length - 1] || null;
    const records = pageRecords.map(record => {
      let detail = {};
      try { detail = JSON.parse(String(record.detail_json || '{}')); } catch {}
      return {
        id: record.id,
        actorAccountId: record.actor_account_id,
        targetAccountId: record.target_account_id,
        action: record.action,
        reasonCode: /^[a-z][a-z0-9_]{0,63}$/.test(String(detail.reasonCode || ''))
          ? String(detail.reasonCode) : null,
        fromStatus: ['pending_invite', 'active', 'disabled', 'revoked'].includes(detail.fromStatus)
          ? detail.fromStatus : null,
        toStatus: ['pending_invite', 'active', 'disabled', 'revoked'].includes(detail.toStatus)
          ? detail.toStatus : null,
        inviteId: detail.inviteId == null ? null : String(detail.inviteId),
        sourceAction: ['disable', 'restore', 'revoke'].includes(detail.sourceAction)
          ? detail.sourceAction : null,
        expiresAt: detail.expiresAt == null ? null : Number(detail.expiresAt),
        maxUses: detail.maxUses == null ? null : Number(detail.maxUses),
        usedCount: detail.usedCount == null ? null : Number(detail.usedCount),
        revokedSessions: detail.revokedSessions == null ? null : Number(detail.revokedSessions),
        revokedInvites: detail.revokedInvites == null ? null : Number(detail.revokedInvites),
        createdAt: Number(record.created_at)
      };
    });
    return ok({
      records,
      page: {
        limit: options.limit,
        totalCount: store.countMaoAccountAudit(accountId),
        hasMore,
        nextCursor: hasMore && last ? String(last.created_at) + ':' + last.id : null
      }
    });
  }

  async function accountAction(request, accountId) {
    const actor = await requireActiveAdmin(request);
    const body = await readJsonBody(request);
    const action = String(body.action || '');
    if (!['disable', 'restore', 'revoke'].includes(action)) {
      throw new ApiError(400, 'INVALID_ACCOUNT_ACTION', '不支持的账号操作');
    }
    // Audit stores only a controlled reason code; any free-text note the
    // client sends is deliberately not read or persisted.
    const REASON_CODES = new Set([
      'security_review', 'user_request', 'device_lost', 'admin_action'
    ]);
    const reasonCode = REASON_CODES.has(String(body?.reasonCode || ''))
      ? String(body.reasonCode) : 'admin_action';
    const updated = store.setMaoAccountState({
      accountId,
      action,
      actorAccountId: actor.account_id,
      actorSessionId: actor.session_id,
      reasonCode,
      now: now()
    });
    if (updated === 'actor_session_invalid') {
      throw new ApiError(403, 'ADMIN_SESSION_REVOKED', '管理员会话已失效，请重新登录后再操作');
    }
    if (!updated) {
      throw new ApiError(409, 'ACCOUNT_ACTION_REJECTED', '该账号不存在，或当前状态不允许此操作');
    }
    return ok({
      account: { id: updated.id, username: updated.username, status: updated.status },
      message: action === 'disable' || action === 'revoke' ? '账号已被禁用' : '账号授权已恢复'
    });
  }

  // Force-offline: revoke sessions without changing account status, so the
  // account can sign in again but every existing session (and its push
  // consent/dispatch) dies immediately. For the founder target only other
  // sessions are revoked — the acting founder session is always kept, so
  // this can never lock the sole administrator out.
  async function adminForceOffline(request, accountId) {
    const actor = await requireActiveAdmin(request);
    const target = store.getMaoAccountById(accountId);
    if (!target) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '账号不存在');
    const body = await readJsonBody(request).catch(() => ({}));
    // Audit keeps only a controlled reason code; any free-text note the
    // client sends is deliberately not persisted.
    const REASON_CODES = new Set([
      'security_review', 'user_request', 'device_lost', 'admin_action'
    ]);
    const reasonCode = REASON_CODES.has(String(body?.reasonCode || ''))
      ? String(body.reasonCode) : 'admin_action';
    const isFounderTarget = target.role === 'super_admin';
    if (isFounderTarget && actor.account_id !== accountId) {
      throw new ApiError(403, 'FOUNDER_SESSION_PROTECTED', '创始人会话只能由创始人本人撤销');
    }
    const revoked = store.revokeMaoSessionsCascade({
      accountId,
      keepSessionId: isFounderTarget ? actor.session_id : null,
      actorAccountId: actor.account_id,
      actorSessionId: actor.session_id,
      requireAdminActor: true,
      action: isFounderTarget ? 'founder_sessions_revoke' : 'admin_force_offline',
      reasonCode,
      now: now()
    });
    if (revoked === 'actor_session_invalid') {
      throw new ApiError(403, 'ADMIN_SESSION_REVOKED', '管理员会话已失效，请重新登录后再操作');
    }
    return ok({ forcedOffline: true, revokedSessions: Number(revoked || 0), founder: isFounderTarget });
  }

  async function setGrant(request, accountId) {
    const actor = await requireActiveAdmin(request);
    const { expiresAt } = await readJsonBody(request);
    const timestamp = now();
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= timestamp || expiresAt > 8640000000000000) {
      throw new ApiError(400, 'INVALID_GRANT_DATE', '请选择未来的授权截止时间');
    }
    if (!store.setMaoAccountGrant({actor, accountId, expiresAt, now:timestamp})) {
      throw new ApiError(403, 'GRANT_NOT_ALLOWED', '请重新核对账号状态和管理员权限');
    }
    return ok({expiresAt});
  }

  async function adminRevokeSession(request, accountId, sessionId) {
    const actor = await requireActiveAdmin(request);
    const target = store.getMaoAccountById(accountId);
    if (!target) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', '账号不存在');
    if (target.role === 'super_admin' &&
        (actor.account_id !== accountId || sessionId === actor.session_id)) {
      throw new ApiError(403, 'FOUNDER_SESSION_PROTECTED', '不能撤销创始人当前会话');
    }
    const revoked = store.revokeMaoSessionsCascade({
      accountId, onlySessionId: sessionId,
      actorAccountId: actor.account_id,
      actorSessionId: actor.session_id,
      requireAdminActor: true,
      action: 'admin_session_revoke',
      now: now()
    });
    if (revoked === 'actor_session_invalid') {
      throw new ApiError(403, 'ADMIN_SESSION_REVOKED', '管理员会话已失效，请重新登录后再操作');
    }
    if (revoked == null) throw new ApiError(404, 'SESSION_NOT_FOUND', '登录会话不存在或已经退出');
    return ok({ revoked: true });
  }

  async function revokeInvite(request, inviteId) {
    const actor = await requireActiveAdmin(request);
    const revoked = store.revokeMaoInvite(
      inviteId,
      actor.account_id,
      now(),
      actor.session_id
    );
    if (revoked === 'actor_session_invalid') {
      throw new ApiError(403, 'ADMIN_SESSION_REVOKED', '管理员会话已失效，请重新登录后再操作');
    }
    if (!revoked) {
      throw new ApiError(404, 'INVITE_NOT_ACTIVE', '邀请码不存在或已失效');
    }
    return ok({ revoked: true });
  }

  return {
    getAuthenticatedAccount,
    requireActiveAdmin,
    maybeRotateSession,
    handle: async (request, path, method, gateSession = null) => {
      // This same-origin, read-only POST probe checks the path used by the
      // founder form without accepting or logging any credentials.
      if ((path === '/api/admin/bootstrap/status' && method === 'GET') ||
          (path === '/api/admin/bootstrap/preflight' && method === 'POST')) {
        // The Preview does not own the founder. Inspect only the authority's
        // public, read-only setup status; never mutate the real account store.
        const authority = delegated
          ? await probeExistingIdentityAuthority(env)
          : null;
        const initialized = delegated ? authority.initialized : store.hasMaoSuperAdminAccount();
        const qaSetup = delegated && qaIsolatedSetupEnabled(env);
        const qaCoreFounder = !delegated ? isolatedQaAuthorityFounderId(env) : null;
        // Once the one-time QA setup flag is disabled, the isolated core is
        // still configured for login. Never misreport it as missing secrets.
        // Legacy gateway previews continue to keep bootstrap configured=false.
        const qaIdentityCore = delegated && usesExistingAccountAuthority(env) &&
          env.MAO_QA_AUTHORITY_WORKER === 'maomao-identity-core';
        const qaCoreReady = qaIdentityCore &&
          authority.connected && authority.configured;
        return ok({
          initialized,
          configured: delegated ? Boolean(qaCoreReady) :
            String(env.MAO_SUPER_ADMIN_BOOTSTRAP_SECRET || '').length >= 32 &&
            String(env.DEVICE_SECRET_PEPPER || '').length >= 32,
          identityMode: delegated ? 'delegated' : 'local',
          bootstrapAllowed: !delegated || qaSetup,
          qaSetupAllowed: qaSetup,
          // This is a display hint only; login is still verified by the
          // isolated authority, never by a client-supplied identity flag.
          qaIdentityCore,
          qaEnrollmentReady: delegated ? qaGatewayEnrollmentReady(authority) : qaCoreEnrollmentReady(),
          qaIsolatedAuthority: !!qaCoreFounder,
          qaExpectedFounderId: qaCoreFounder || undefined,
          identityAuthorityConnected: delegated ? authority.connected : undefined,
          identityAuthorityInitialized: delegated ? authority.initialized : undefined,
          signInReady: !delegated || (
            authority.connected && authority.initialized && authority.configured &&
            typeof env.MAO_IDENTITY_AUTHORITY?.fetch === 'function' &&
            (usesExistingAccountAuthority(env) ||
              String(env.MAO_IDENTITY_BRIDGE_SECRET || '').length >= 32)
          )
        });
      }
      if (path.startsWith('/api/accounts/enrollment/')) return await qaEnrollment(request, path, method);
      if (path === '/api/internal/identity/authenticate' && method === 'POST') return await issuerAuthenticate(request);
      if (path === '/api/internal/identity/status' && method === 'POST') return await issuerStatus(request);
      if (path === BACKGROUND_IDENTITY_PATH && method === 'POST') return await issuerBackgroundSession(request);
      // Preview account settings are read from the central identity authority.
      // Social testing remains local; account registration/management does not.
      if (delegated && (
        path === '/api/accounts/register' ||
        path === '/api/accounts/email-verification/send' ||
        path === '/api/accounts/invites/redeem' ||
        path === '/api/accounts/password/change'
      )) {
        throw new ApiError(403, 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY',
          '账号资料只能在统一账号系统中管理');
      }
      if (delegated && path.startsWith('/api/admin/') &&
          !path.startsWith('/api/admin/social/') &&
          !(path === '/api/admin/bootstrap' && method === 'POST' && qaIsolatedSetupEnabled(env))) {
        return await proxyIsolatedQaAdminRequest(request, path, method);
      }
      if (path === '/api/accounts/email-verification/send' && method === 'POST') return await sendEmailVerification(request);
      if (path === '/api/accounts/register' && method === 'POST') return await register(request);
      if (path === '/api/accounts/login' && method === 'POST') return await login(request);
      if (path === '/api/accounts/logout' && method === 'POST') return await logout(request);
      if (path === '/api/accounts/me' && method === 'GET') return await currentAccount(request, gateSession);
      if (path === '/api/accounts/security' && method === 'GET') return await accountSecurity(request, gateSession);
      if (path === '/api/accounts/password/change' && method === 'POST') return await changePassword(request);
      if (path === '/api/accounts/invites/redeem' && method === 'POST') return await redeemInvite(request);

      if (path === '/api/accounts/sessions/revoke-others' && method === 'POST') return await revokeOtherSessions(request);
      const sessionMatch = /^\/api\/accounts\/sessions\/([A-Za-z0-9_-]{16,64})\/revoke$/.exec(path);
      if (sessionMatch && method === 'POST') return await revokeOwnSession(request, sessionMatch[1]);
      const deviceMatch = /^\/api\/accounts\/devices\/([A-Za-z0-9_-]{16,64})\/revoke$/.exec(path);
      if (deviceMatch && method === 'POST') return await revokeOwnDevice(request, deviceMatch[1]);
      if (path === '/api/admin/bootstrap' && method === 'POST') return await bootstrap(request);
      if (path === '/api/admin/accounts' && method === 'GET') return await adminAccounts(request);
      if (path === '/api/admin/audit' && method === 'GET') return await adminAudit(request);
      if (path === '/api/admin/invites' && method === 'GET') return await adminInvites(request);
      if (path === '/api/admin/invites' && method === 'POST') return await createInvite(request);

      const detailMatch = /^\/api\/admin\/accounts\/(MAO-[A-Z0-9]{12,24})\/detail$/.exec(path);
      if (detailMatch && method === 'GET') return await adminAccountDetail(request, detailMatch[1]);
      const activeInviteMatch = /^\/api\/admin\/accounts\/(MAO-[A-Z0-9]{12,24})\/active-invite$/.exec(path);
      if (activeInviteMatch && method === 'GET') return await adminActiveInvite(request, activeInviteMatch[1]);
      const auditMatch = /^\/api\/admin\/accounts\/(MAO-[A-Z0-9]{12,24})\/audit$/.exec(path);
      if (auditMatch && method === 'GET') return await adminAccountAudit(request, auditMatch[1]);
      const actionMatch = /^\/api\/admin\/accounts\/(MAO-[A-Z0-9]{12,24})\/action$/.exec(path);
      if (actionMatch && method === 'POST') return await accountAction(request, actionMatch[1]);
      const grantMatch = /^\/api\/admin\/accounts\/(MAO-[A-Z0-9]{12,24})\/grant$/.exec(path);
      if (grantMatch && method === 'POST') return await setGrant(request, grantMatch[1]);
      const forceOfflineMatch = /^\/api\/admin\/accounts\/(MAO-[A-Z0-9]{12,24})\/force-offline$/.exec(path);
      if (forceOfflineMatch && method === 'POST') return await adminForceOffline(request, forceOfflineMatch[1]);
      const adminSessionMatch = /^\/api\/admin\/accounts\/(MAO-[A-Z0-9]{12,24})\/sessions\/([A-Za-z0-9_-]{16,64})\/revoke$/.exec(path);
      if (adminSessionMatch && method === 'POST') return await adminRevokeSession(request, adminSessionMatch[1], adminSessionMatch[2]);
      const inviteMatch = /^\/api\/admin\/invites\/([A-Za-z0-9_-]{16,64})\/revoke$/.exec(path);
      if (inviteMatch && method === 'POST') return await revokeInvite(request, inviteMatch[1]);
      return null;
    }
  };
}
