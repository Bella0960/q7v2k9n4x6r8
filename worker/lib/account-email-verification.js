import { ApiError, fail, ok, readJsonBody } from './http.js';
import { randomToken, sha256Hex, timingSafeEqualHex } from './crypto.js';

export const VERSION = '0017_mao_email_verification';
const CODE_TTL_MS = 5 * 60 * 1000;
const PROOF_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const EMAIL_SEND_COOLDOWN_MS = 60 * 1000;
const EMAIL_SEND_HOURLY_LIMIT = 5;
const IP_SEND_HOURLY_LIMIT = 20;
const USERNAME_RE = /^[\p{L}\p{N}_-]{2,24}$/u;
const EMAIL_RE = /^[^\s@]+@(?:qq\.com|vip\.qq\.com|foxmail\.com)$/;
const ACCOUNT_ID_RE = /^MAO-[A-Z0-9]{12,24}$/;
const PROOF_RE = /^[A-Za-z0-9_-]{40,64}$/;

export function normalizeQqEmail(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (/^\d{5,12}$/.test(raw)) return raw + '@qq.com';
  if (raw.length > 254 || !EMAIL_RE.test(raw)) {
    throw new ApiError(400, 'INVALID_EMAIL', '请输入 QQ 号或有效的 QQ 邮箱地址');
  }
  return raw;
}

function assertSameOriginMutation(request) {
  const requestOrigin = new URL(request.url).origin;
  const originHeader = String(request.headers.get('origin') || '').trim();
  if (!originHeader) {
    throw new ApiError(403, 'ORIGIN_REQUIRED', '写入请求缺少可信来源信息');
  }
  let suppliedOrigin = '';
  try {
    suppliedOrigin = new URL(originHeader).origin;
  } catch {
    throw new ApiError(403, 'CROSS_ORIGIN_REQUEST_BLOCKED', '写入请求来源无效');
  }
  if (suppliedOrigin !== requestOrigin) {
    throw new ApiError(403, 'CROSS_ORIGIN_REQUEST_BLOCKED', '已拒绝跨来源写入请求');
  }
  const fetchSite = String(request.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin') {
    throw new ApiError(403, 'CROSS_ORIGIN_REQUEST_BLOCKED', '已拒绝非同源浏览器请求');
  }
  if (request.headers.has('x-mao-account-context')) {
    throw new ApiError(409, 'ACCOUNT_CONTEXT_UNEXPECTED', '请从公开账号入口完成注册验证');
  }
}

function normalizeUsername(value) {
  const username = String(value || '').trim();
  if (!USERNAME_RE.test(username)) {
    throw new ApiError(400, 'INVALID_USERNAME', '用户名需要为 2–24 位字母、数字、下划线或连字符');
  }
  return { username, usernameKey: username.toLocaleLowerCase('en-US') };
}

function makeCode() {
  const value = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(value).padStart(6, '0');
}

function runTransaction(exec, transaction, callback) {
  if (typeof transaction === 'function') return transaction(callback);
  exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    exec('COMMIT');
    return result;
  } catch (error) {
    try { exec('ROLLBACK'); } catch {}
    throw error;
  }
}

function renderVerificationEmail(code) {
  const digits = Array.from(code, digit =>
    '<td align="center" style="width:42px;padding:13px 0;border:1px solid #e6e6e9;border-radius:9px;background:#fff;font-family:Georgia,serif;font-size:25px;line-height:1;color:#222;">' +
    digit + '</td>'
  ).join('');
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light only"></head>' +
    '<body style="margin:0;padding:28px 12px;background:#f7f7f8;color:#333;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',sans-serif;">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;">MAOMAO 注册验证码，请在 5 分钟内完成验证。</div>' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#fff;border:1px solid #ededf0;border-radius:18px;overflow:hidden;">' +
    '<tr><td style="padding:26px 30px 10px;text-align:center;color:#999;font-size:10px;letter-spacing:3px;">与猫有关的温柔事物</td></tr>' +
    '<tr><td style="padding:10px 30px 0;text-align:center;">' +
    '<div style="margin:0 auto 16px;width:42px;height:42px;border:1px solid #e7e7ea;border-radius:50%;position:relative;line-height:42px;color:#999;font-family:Georgia,serif;font-size:18px;">M</div>' +
    '<div style="font-family:Georgia,\'Songti SC\',serif;font-size:31px;line-height:1.35;letter-spacing:4px;color:#222;">私人信函</div>' +
    '<div style="margin-top:8px;color:#999;font-size:10px;letter-spacing:2px;">MAOMAO · 注册验证</div>' +
    '</td></tr>' +
    '<tr><td style="padding:24px 30px 0;">' +
    '<div style="height:1px;background:#ededf0;"></div>' +
    '<div style="padding:24px 0 8px;font-family:Georgia,\'Songti SC\',serif;font-size:16px;color:#333;">亲爱的你：</div>' +
    '<div style="font-size:13px;line-height:2;color:#666;">你好！感谢你选择加入 MAOMAO。这是你的注册验证码，用于完成账号验证，请在下方输入以继续开启与 MAOMAO 的旅程。</div>' +
    '</td></tr>' +
    '<tr><td style="padding:22px 24px 0;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px dashed #d9d9de;border-radius:14px;background:#fcfcfd;"><tr><td align="center" style="padding:20px 10px 8px;color:#aaa;font-size:10px;letter-spacing:2px;">YOUR VERIFICATION CODE</td></tr>' +
    '<tr><td align="center" style="padding:10px 8px 18px;"><table role="presentation" cellspacing="5" cellpadding="0" border="0"><tr>' + digits + '</tr></table></td></tr></table>' +
    '</td></tr>' +
    '<tr><td align="center" style="padding:18px 24px 0;"><span style="display:inline-block;padding:7px 15px;border:1px solid #ededf0;border-radius:20px;color:#888;font-size:11px;">验证码有效期为 5 分钟</span></td></tr>' +
    '<tr><td style="padding:28px 30px 0;"><div style="height:1px;background:#ededf0;"></div></td></tr>' +
    '<tr><td style="padding:18px 30px 0;color:#aaa;font-size:10px;line-height:1.9;">若非本人操作，请忽略此邮件。为保障账号安全，请勿将验证码告知他人。</td></tr>' +
    '<tr><td style="padding:22px 30px 28px;text-align:right;color:#555;font-family:Georgia,serif;font-size:23px;font-style:italic;">Mao.</td></tr>' +
    '</table><div style="padding:18px 0 0;color:#bbb;font-size:10px;letter-spacing:1px;">MAOMAO · PRIVATE CORRESPONDENCE</div>' +
    '</td></tr></table></body></html>';
}

function renderVerificationText(code) {
  return [
    '与猫有关的温柔事物',
    '私人信函',
    'MAOMAO · 注册验证',
    '',
    '亲爱的你：',
    '你好！感谢你选择加入 MAOMAO。这是你的注册验证码，用于完成账号验证，请在下方输入以继续开启与 MAOMAO 的旅程。',
    '',
    '验证码：' + code,
    '验证码有效期为 5 分钟。',
    '',
    '若非本人操作，请忽略此邮件。为保障账号安全，请勿将验证码告知他人。',
    '',
    'Mao.'
  ].join('\n');
}

export function createAccountEmailVerification({
  exec,
  transaction = null,
  env = {},
  now = () => Date.now(),
  fetchImpl = fetch
}) {
  if (typeof exec !== 'function') throw new TypeError('account verification requires a synchronous SQL executor');

  function migrate() {
    const schema = exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")[0];
    if (!schema) throw new Error('Core account migrations must run before email verification migration');
    if (exec('SELECT version FROM schema_migrations WHERE version = ?', VERSION)[0]) return false;
    return runTransaction(exec, transaction, () => {
      exec(
        'CREATE TABLE IF NOT EXISTS mao_email_verification_challenges (' +
        'id TEXT PRIMARY KEY, email TEXT NOT NULL, username_key TEXT NOT NULL, ip_hash TEXT NOT NULL, ' +
        'code_hash TEXT NOT NULL, attempt_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, ' +
        'expires_at INTEGER NOT NULL, verified_at INTEGER, proof_hash TEXT, proof_expires_at INTEGER, consumed_at INTEGER)'
      );
      exec('CREATE INDEX IF NOT EXISTS idx_mao_email_verify_email_created ON mao_email_verification_challenges(email, created_at)');
      exec('CREATE INDEX IF NOT EXISTS idx_mao_email_verify_ip_created ON mao_email_verification_challenges(ip_hash, created_at)');
      exec('CREATE INDEX IF NOT EXISTS idx_mao_email_verify_proof ON mao_email_verification_challenges(proof_hash, consumed_at, proof_expires_at)');
      exec('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)', VERSION, Number(now()));
      return true;
    });
  }

  function requirePepper() {
    const pepper = String(env.DEVICE_SECRET_PEPPER || '');
    if (pepper.length < 32) {
      throw new ApiError(503, 'ACCOUNT_SECURITY_NOT_CONFIGURED', '账号安全服务尚未完成配置');
    }
    return pepper;
  }

  async function requestIdentity(request, body) {
    const email = normalizeQqEmail(body.qqEmail || body.qqNumber);
    const identity = normalizeUsername(body.username);
    const pepper = requirePepper();
    const ip = String(request.headers.get('cf-connecting-ip') || 'unavailable').trim() || 'unavailable';
    const ipHash = await sha256Hex('mao-email-verification-ip|' + pepper + '|' + ip);
    return { email, ...identity, pepper, ipHash };
  }

  async function sendCode(request) {
    assertSameOriginMutation(request);
    if (env.MAO_IDENTITY_MODE === 'delegated_preview') {
      return fail(403, 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY', '账号和注册只能在统一账号系统中管理');
    }
    const apiKey = String(env.RESEND_API_KEY || '').trim();
    if (!apiKey) return fail(503, 'EMAIL_DELIVERY_NOT_CONFIGURED', '邮件发送服务尚未配置');
    let body;
    try { body = await readJsonBody(request); }
    catch (error) {
      if (error instanceof ApiError) return fail(error.status, error.code, error.message);
      return fail(400, 'INVALID_JSON', '请求内容不正确');
    }
    let identity;
    try { identity = await requestIdentity(request, body); }
    catch (error) {
      if (error instanceof ApiError) return fail(error.status, error.code, error.message);
      return fail(503, 'EMAIL_VERIFICATION_UNAVAILABLE', '邮箱验证服务暂时不可用');
    }

    const timestamp = Number(now());
    const emailCount = Number(exec(
      'SELECT COUNT(*) AS count FROM mao_email_verification_challenges WHERE email = ? AND created_at >= ?',
      identity.email, timestamp - 60 * 60 * 1000
    )[0]?.count || 0);
    const ipCount = Number(exec(
      'SELECT COUNT(*) AS count FROM mao_email_verification_challenges WHERE ip_hash = ? AND created_at >= ?',
      identity.ipHash, timestamp - 60 * 60 * 1000
    )[0]?.count || 0);
    const lastSentAt = exec(
      'SELECT MAX(created_at) AS latest FROM mao_email_verification_challenges WHERE email = ?',
      identity.email
    )[0]?.latest;
    if (emailCount >= EMAIL_SEND_HOURLY_LIMIT || ipCount >= IP_SEND_HOURLY_LIMIT ||
        (lastSentAt != null && timestamp - Number(lastSentAt) < EMAIL_SEND_COOLDOWN_MS)) {
      return fail(429, 'EMAIL_VERIFICATION_RATE_LIMITED', '验证码发送过于频繁，请稍后再试');
    }

    const id = randomToken(16);
    const code = makeCode();
    const codeHash = await sha256Hex('mao-email-verification-code|' + identity.pepper + '|' + id + '|' + code);
    runTransaction(exec, transaction, () => {
      exec('DELETE FROM mao_email_verification_challenges WHERE created_at < ?', timestamp - 48 * 60 * 60 * 1000);
      exec(
        'UPDATE mao_email_verification_challenges SET consumed_at = ? WHERE email = ? AND ip_hash = ? AND consumed_at IS NULL',
        timestamp, identity.email, identity.ipHash
      );
      exec(
        'INSERT INTO mao_email_verification_challenges ' +
        '(id, email, username_key, ip_hash, code_hash, attempt_count, created_at, expires_at) ' +
        'VALUES (?, ?, ?, ?, ?, 0, ?, ?)',
        id, identity.email, identity.usernameKey, identity.ipHash, codeHash, timestamp, timestamp + CODE_TTL_MS
      );
    });

    const from = String(env.MAO_VERIFICATION_FROM || 'Mao <verify@mao520.com>').trim();
    const payload = {
      from,
      to: [identity.email],
      subject: '来自 Mao 的私人信函',
      html: renderVerificationEmail(code),
      text: renderVerificationText(code)
    };
    try {
      const response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + apiKey,
          'content-type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      if (!response || !response.ok) throw new Error('email provider rejected the request');
    } catch {
      exec('UPDATE mao_email_verification_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL', Number(now()), id);
      return fail(502, 'EMAIL_DELIVERY_FAILED', '验证码邮件暂时发送失败，请稍后重试');
    }
    return ok({ sent: true, expiresInSeconds: CODE_TTL_MS / 1000 });
  }

  async function verifyCode(request) {
    assertSameOriginMutation(request);
    if (env.MAO_IDENTITY_MODE === 'delegated_preview') {
      return fail(403, 'DELEGATED_ACCOUNT_MANAGED_CENTRALLY', '账号和注册只能在统一账号系统中管理');
    }
    let body;
    try { body = await readJsonBody(request); }
    catch (error) {
      if (error instanceof ApiError) return fail(error.status, error.code, error.message);
      return fail(400, 'INVALID_JSON', '请求内容不正确');
    }
    let identity;
    try { identity = await requestIdentity(request, body); }
    catch (error) {
      if (error instanceof ApiError) return fail(error.status, error.code, error.message);
      return fail(503, 'EMAIL_VERIFICATION_UNAVAILABLE', '邮箱验证服务暂时不可用');
    }
    const code = String(body.code || '').trim();
    if (!/^\d{6}$/.test(code)) return fail(400, 'INVALID_VERIFICATION_CODE', '请输入六位验证码');
    const timestamp = Number(now());
    const challenge = exec(
      'SELECT * FROM mao_email_verification_challenges ' +
      'WHERE email = ? AND username_key = ? AND ip_hash = ? AND consumed_at IS NULL ' +
      'ORDER BY created_at DESC LIMIT 1',
      identity.email, identity.usernameKey, identity.ipHash
    )[0];
    if (!challenge || Number(challenge.expires_at) <= timestamp || challenge.verified_at != null) {
      return fail(400, 'EMAIL_VERIFICATION_EXPIRED', '验证码无效或已过期，请重新获取');
    }
    if (Number(challenge.attempt_count) >= MAX_CODE_ATTEMPTS) {
      return fail(429, 'EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED', '验证码尝试次数过多，请重新获取');
    }
    const suppliedHash = await sha256Hex(
      'mao-email-verification-code|' + identity.pepper + '|' + challenge.id + '|' + code
    );
    if (!timingSafeEqualHex(challenge.code_hash, suppliedHash)) {
      exec(
        'UPDATE mao_email_verification_challenges SET attempt_count = attempt_count + 1 WHERE id = ? AND attempt_count < ?',
        challenge.id, MAX_CODE_ATTEMPTS
      );
      return fail(400, 'INVALID_VERIFICATION_CODE', '验证码不正确，请检查后重试');
    }

    const proof = randomToken(32);
    const proofHash = await sha256Hex('mao-email-verification-proof|' + identity.pepper + '|' + proof);
    const updated = runTransaction(exec, transaction, () => exec(
      'UPDATE mao_email_verification_challenges ' +
      'SET verified_at = ?, proof_hash = ?, proof_expires_at = ? ' +
      'WHERE id = ? AND consumed_at IS NULL AND verified_at IS NULL AND expires_at > ? AND attempt_count < ? ' +
      'RETURNING id',
      timestamp, proofHash, timestamp + PROOF_TTL_MS, challenge.id, timestamp, MAX_CODE_ATTEMPTS
    )[0]);
    if (!updated) return fail(409, 'EMAIL_VERIFICATION_STATE_CHANGED', '验证码状态已变化，请重新获取');
    return ok({ verified: true, emailVerificationProof: proof, expiresInSeconds: PROOF_TTL_MS / 1000 });
  }

  async function registerWithVerifiedEmail(request, next) {
    assertSameOriginMutation(request);
    if (env.MAO_IDENTITY_MODE === 'delegated_preview') return next(request);
    if (typeof next !== 'function') return fail(503, 'ACCOUNT_REGISTRATION_UNAVAILABLE', '账号注册服务暂时不可用');
    let body;
    try { body = await readJsonBody(request); }
    catch (error) {
      if (error instanceof ApiError) return fail(error.status, error.code, error.message);
      return fail(400, 'INVALID_JSON', '请求内容不正确');
    }
    let identity;
    try { identity = await requestIdentity(request, body); }
    catch (error) {
      if (error instanceof ApiError) return fail(error.status, error.code, error.message);
      return fail(503, 'EMAIL_VERIFICATION_UNAVAILABLE', '邮箱验证服务暂时不可用');
    }
    const proof = String(body.emailVerificationProof || '').trim();
    if (!PROOF_RE.test(proof)) {
      return fail(403, 'EMAIL_VERIFICATION_REQUIRED', '请先完成 QQ 邮箱验证码验证');
    }
    const proofHash = await sha256Hex('mao-email-verification-proof|' + identity.pepper + '|' + proof);
    const proofRow = exec(
      'SELECT id FROM mao_email_verification_challenges ' +
      'WHERE email = ? AND username_key = ? AND ip_hash = ? AND proof_hash = ? ' +
      'AND verified_at IS NOT NULL AND consumed_at IS NULL AND proof_expires_at > ? ' +
      'ORDER BY created_at DESC LIMIT 1',
      identity.email, identity.usernameKey, identity.ipHash, proofHash, Number(now())
    )[0];
    if (!proofRow) return fail(403, 'EMAIL_VERIFICATION_REQUIRED', '邮箱验证凭证无效或已过期，请重新验证');

    const forwardedBody = { ...body, qqEmail: identity.email };
    delete forwardedBody.qqNumber;
    delete forwardedBody.emailVerificationProof;
    const headers = new Headers(request.headers);
    headers.delete('content-length');
    headers.set('content-type', 'application/json');
    const forwardedRequest = new Request(request.url, {
      method: 'POST',
      headers,
      body: JSON.stringify(forwardedBody)
    });
    const response = await next(forwardedRequest);
    if (!response.ok || response.status !== 201) return response;

    const payload = await response.clone().json().catch(() => null);
    const accountId = String(payload?.account?.id || '');
    if (!ACCOUNT_ID_RE.test(accountId)) return response;

    const timestamp = Number(now());
    try {
      const persisted = runTransaction(exec, transaction, () => {
        const currentProof = exec(
          'SELECT id FROM mao_email_verification_challenges ' +
          'WHERE id = ? AND proof_hash = ? AND consumed_at IS NULL AND proof_expires_at > ?',
          proofRow.id, proofHash, timestamp
        )[0];
        if (!currentProof) return false;
        const updatedAccount = exec(
          'UPDATE mao_accounts SET qq_email_verified_at = ?, updated_at = ? ' +
          'WHERE id = ? AND qq_email = ? AND qq_email_verified_at IS NULL AND status = ? RETURNING id',
          timestamp, timestamp, accountId, identity.email, 'pending_invite'
        )[0];
        if (!updatedAccount) return false;
        const consumedProof = exec(
          'UPDATE mao_email_verification_challenges SET consumed_at = ? ' +
          'WHERE id = ? AND proof_hash = ? AND consumed_at IS NULL RETURNING id',
          timestamp, proofRow.id, proofHash
        )[0];
        if (!consumedProof) throw new Error('verification proof could not be consumed');
        return true;
      });
      if (!persisted) {
        exec(
          "UPDATE mao_accounts SET status = 'revoked', revoked_at = ?, updated_at = ? " +
          "WHERE id = ? AND status = 'pending_invite' AND qq_email_verified_at IS NULL",
          timestamp, timestamp, accountId
        );
        return fail(409, 'EMAIL_VERIFICATION_STATE_CHANGED', '邮箱验证状态已变化，请重新注册');
      }
    } catch (error) {
      exec(
        "UPDATE mao_accounts SET status = 'revoked', revoked_at = ?, updated_at = ? " +
        "WHERE id = ? AND status = 'pending_invite' AND qq_email_verified_at IS NULL",
        timestamp, timestamp, accountId
      );
      if (/unique|constraint/i.test(String(error?.message || error))) {
        return fail(409, 'EMAIL_ALREADY_BOUND', '这个 QQ 邮箱已经绑定其他 MAO 账号');
      }
      return fail(503, 'EMAIL_VERIFICATION_PERSIST_FAILED', '邮箱验证结果暂时无法保存，请联系管理员');
    }

    if (payload?.account && typeof payload.account === 'object') {
      payload.account.qqEmail = identity.email;
      payload.account.qqEmailVerified = true;
    }
    const responseHeaders = new Headers(response.headers);
    responseHeaders.delete('content-length');
    responseHeaders.set('content-type', 'application/json; charset=utf-8');
    responseHeaders.set('cache-control', 'no-store');
    return new Response(JSON.stringify(payload), {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders
    });
  }

  async function handle(request, next) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/accounts/email-verification/send' && request.method === 'POST') {
        return await sendCode(request);
      }
      if (url.pathname === '/api/accounts/email-verification/verify' && request.method === 'POST') {
        return await verifyCode(request);
      }
      if (url.pathname === '/api/accounts/register' && request.method === 'POST') {
        return await registerWithVerifiedEmail(request, next);
      }
      return null;
    } catch (error) {
      if (error instanceof ApiError) return fail(error.status, error.code, error.message);
      return fail(500, 'EMAIL_VERIFICATION_INTERNAL_ERROR', '邮箱验证服务暂时不可用');
    }
  }

  return { migrate, handle };
}

export { renderVerificationEmail, renderVerificationText };
