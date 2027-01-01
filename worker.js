/**
 * Cloudflare Worker 入口（与静态资源同域共存）。
 *
 *  - /api/*          → Durable Object（SQLite 存储）中的 Milestone 1 云接口
 *  - 其他路径        → 交给 env.ASSETS（即现有 dist 静态站点，行为不变）
 *  - scheduled       → 清理过期订阅（Cron Trigger）
 *
 * 这里不使用 D1：见 docs/engineering/CLOUD_PUSH.md 的选型说明
 * （静态站部署目前不需要任何账号级资源，引入 D1 需要先创建数据库并回填
 *   database_id，否则会阻断现有 deploy workflow；SQLite-backed Durable Object
 *  随部署自动创建，属于同一套持久化能力）。
 */

import { createApp, dispatchPendingOutboundPushes, dispatchSocialPushes } from './worker/lib/app.js';
import { createStore } from './worker/lib/store.js';
import { applyMigrations, runtimeMigrations } from './worker/lib/migrations.js';
import { executeCloudTick } from './worker/lib/cloud-role-executor.js';
import { createSchedulerGate } from './worker/lib/scheduler-gate.js';
import { serveQaAndroidAppLinks } from './worker/lib/qa-android-app-links.js';
import { isForeignVoiceModelPath, FOREIGN_VOICE_LICENSE_STATUS, FOREIGN_VOICE_LICENSE_VERSION } from './worker/lib/foreign-voice-license.js';

const INSTANCE_NAME = 'maomao-global';

// Each immutable Worker deployment has its own assets binding. Never accept a
// versioned executable request unless the deployed manifest matches its token.
const releaseManifestByBinding = new WeakMap();
async function getAssetRelease(env, origin) {
  const assets = env?.ASSETS;
  if (!assets) return null;
  if (!releaseManifestByBinding.has(assets)) {
    const read = Promise.resolve().then(async () => {
      const response = await assets.fetch(new Request(new URL('/pwa-release.json', origin), {cache:'no-store'}));
      if (!response.ok) return null;
      const payload = await response.json();
      return /^[a-f0-9]{24}$/.test(payload?.release || '') ? payload.release : null;
    }).catch(() => null);
    releaseManifestByBinding.set(assets, read);
    read.then(value => { if (!value && releaseManifestByBinding.get(assets) === read) releaseManifestByBinding.delete(assets); });
  }
  return releaseManifestByBinding.get(assets);
}

// The account protection script is not a versioned app asset: it must always be
// the newest deployed guard, even for a tab whose HTML came from an older
// release. Serving a 409 here would leave that page running without account
// storage isolation, so this route never rejects on `mao_rev` and never caches.
async function serveAccountScopeScript(request, env, url) {
  if (!env.ASSETS) {
    return new Response('Scope unavailable', {status:503,headers:{'cache-control':'no-store'}});
  }
  const requestHeaders = new Headers(request.headers);
  for (const name of ['if-none-match','if-modified-since','if-range','range']) requestHeaders.delete(name);
  // The historical URL is an alias of the sole canonical runtime, not a
  // second Storage/XHR wrapper. Older parser-blocking HTML can still load it.
  const assetUrl = new URL(url);
  if (assetUrl.pathname === '/account/account-scope.js') assetUrl.pathname = '/shared/js/mao-account-scope.js';
  const response = await env.ASSETS.fetch(new Request(assetUrl,{method:request.method,headers:requestHeaders}));
  const type = response.headers.get('content-type') || '';
  const correctType = /^(?:text|application)\/(?:javascript|ecmascript)(?:;|\s|$)/i.test(type);
  if (!response.ok || response.redirected || !correctType) {
    return new Response('Scope asset unavailable', {status: response.status === 404 ? 404 : 503,
      headers:{'cache-control':'no-store','content-type':'text/plain; charset=UTF-8'}});
  }
  const headers = new Headers(response.headers);
  headers.set('cache-control','no-store');
  const deployed = await getAssetRelease(env, url.origin);
  if (deployed) headers.set('x-mao-release', deployed);
  return new Response(response.body,{status:response.status,headers});
}

async function serveVersionedAsset(request, env, url) {
  const requested = url.searchParams.get('mao_rev');
  const deployed = await getAssetRelease(env, url.origin);
  const headers = {'cache-control':'no-store', 'content-type':'text/plain; charset=UTF-8'};
  if (!deployed) return new Response('Build release unavailable', {status:503,headers});
  if (requested !== deployed) return new Response('Build release changed', {status:409,headers});
  const requestHeaders = new Headers(request.headers);
  for (const name of ['if-none-match','if-modified-since','if-range','range']) requestHeaders.delete(name);
  const response = await env.ASSETS.fetch(new Request(request,{headers:requestHeaders}));
  const type = response.headers.get('content-type') || '';
  const correctType = /\.css$/i.test(url.pathname) ? /^text\/css(?:;|\s|$)/i.test(type)
    : /^(?:text|application)\/(?:javascript|ecmascript)(?:;|\s|$)/i.test(type);
  if (!response.ok || response.redirected || !correctType) {
    return new Response('Build asset unavailable', {status: response.status === 404 ? 404 : 503,headers});
  }
  const out = new Headers(response.headers);
  out.set('x-mao-release', deployed);
  if (!/(?:^|[,\s])(?:private|no-store)(?:[,\s]|$)/i.test(out.get('cache-control') || '')) {
    out.set('cache-control', 'public, max-age=31536000, immutable');
  }
  return new Response(response.body,{status:response.status,headers:out});
}

// These version-owned files are plain, account-neutral HTML shipped in ASSETS.
// Start their internal read alongside session verification. This is not a
// browser prefetch, a cache, or permission to return a protected response.
const MOBILE_NAV_DOCUMENTS = new Set(['/index.html', '/chat/v21/home.html', '/chat/v21/r21.html', '/settings/settings.html', '/profile/profile.html']);
function warmMobileNavigationDocument(request, env, url) {
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  // R21 receives the conversation via the document URL. Its compiled HTML
  // is independent of that query; the browser still retains the original URL.
  const selection = url.searchParams;
  const directChat = path === '/chat/v21/r21.html' &&
    Array.from(selection.keys()).every(key => ['chat','id','name','type'].includes(key) && selection.getAll(key).length === 1) &&
    (selection.has('chat') !== selection.has('id')) &&
    !!(selection.get('chat') || selection.get('id'));
  if (!env.ASSETS || request.method !== 'GET' || (url.search && !directChat) ||
      request.headers.get('sec-fetch-dest') !== 'document' ||
      !/(?:^|;\s*)MAO_SESSION=[^;\s]+/.test(request.headers.get('cookie') || '') ||
      !MOBILE_NAV_DOCUMENTS.has(path)) return null;
  return Promise.resolve().then(async () => {
    // No cookie, custom header, conditional request or partial response can
    // travel to the asset binding through this independent static request.
    const res = await env.ASSETS.fetch(new Request(new URL(path, url.origin), { redirect: 'manual' }));
    const type = res.headers.get('content-type') || '';
    if (res.status !== 200 || res.redirected || !/^text\/html(?:;|\s|$)/i.test(type)) {
      if (res.body) await res.body.cancel().catch(() => undefined);
      return null;
    }
    // Consume a known built document, leaving no open stream on denied auth.
    // Scope injection and verified identity are still required before serving.
    const html = await res.text();
    return { html, headers: res.headers, status: res.status, statusText: res.statusText };
  }).catch(() => null);
}

// Redirect only when the account store or central authority explicitly confirms
// a missing/revoked session. Never cache this redirect as an app route response.
function redirectToVerifiedLogin(url, reason = '') {
  const target = new URL('/account/index.html', url);
  if (reason === 'disabled') target.searchParams.set('disabled', '1');
  if (reason === 'switched') target.searchParams.set('switched', '1');
  return new Response(null, { status: 302, headers: {
    location: target.href,
    'cache-control': 'private, no-store, max-age=0',
    vary: 'Cookie'
  } });
}

// The internal /api/accounts/me probe may rotate the session token; its
// Set-Cookie must reach the browser or the document would strand it on the
// previous token past the grace window.
function withProbeSetCookie(response, setCookie) {
  if (!setCookie || !response) return response;
  const headers = new Headers(response.headers);
  headers.append('set-cookie', setCookie);
  return new Response(response.body, {
    status: response.status, statusText: response.statusText, headers
  });
}

function accountAuthenticationUnavailable() {
  // A temporary identity-service failure is not proof that the user logged out.
  // Never serve account-owned HTML when authority cannot verify the session.
  return new Response(
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>MAO · 服务暂不可用</title></head><body style="margin:0;padding:12vh 8vw;color:#222;background:#f7f7f8;font:15px/1.8 -apple-system,BlinkMacSystemFont,sans-serif"><h1 style="font-size:20px;font-weight:500">暂时无法确认登录状态</h1><p>账号验证服务暂不可用，原有登录与数据没有被修改。请稍后重新打开此页面。</p></body></html>',
    {
      status: 503,
      headers: {
        'content-type': 'text/html; charset=UTF-8',
        'cache-control': 'no-store',
        'retry-after': '10'
      }
    }
  );
}

function isVerifiedFounderSession(account, env) {
  if (!account || account.role !== 'super_admin' || account.status !== 'active') return false;
  // Isolated QA honors the exact configured founder UID. Do not trust a
  // browser role flag, a request header, or the editable page metadata.
  if (env?.MAO_IDENTITY_MODE === 'delegated_preview') {
    const expected = String(env.MAO_EXPECTED_FOUNDER_ID || '');
    return /^MAO-[A-Z0-9]{12,24}$/.test(expected) && account.id === expected;
  }
  // Non-delegated identity authorities already enforce the unique founder
  // role at account creation; keep their existing behavior unchanged.
  return true;
}

async function injectAccountScope(response, account, env, url) {
  if (!response || !response.ok || !String(response.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
    return response;
  }
  const accountId = String(account?.id || '');
  const role = String(account?.role || '');
  const blockedHeaders = {
    'content-type': 'text/html; charset=UTF-8',
    'cache-control': 'no-store'
  };
  const blockedPage = new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MAO</title><body style="margin:0;padding:12vh 8vw;font:16px/1.8 -apple-system,BlinkMacSystemFont,sans-serif;color:#222;background:#f7f7f8"><h2>账号隔离暂不可用</h2><p>MAO 无法确认此页面已正确安装账号隔离保护，因此已阻止打开。请重新进入或联系创作者。</p></body></html>',
    { status: 503, headers: blockedHeaders }
  );
  if (!/^MAO-[A-Z0-9]{12,24}$/.test(accountId) ||
      !['user', 'super_admin'].includes(role)) return blockedPage;

  const source = await response.text();
  // Prior production documents installed two wrappers, yielding two account
  // prefixes for normal accounts. Keep that exact physical generation in one
  // runtime. Founder raw storage remains unchanged. No copy or deletion.
  const tags =
    '<meta name="mao-account-id" content="' + accountId + '">' +
    '<meta name="mao-account-role" content="' + (isVerifiedFounderSession(account, env) ? 'super_admin' : 'user') + '">' +
    '<meta name="mao-storage-generation" content="dual-v1">' +
    '<script src="/shared/js/mao-account-scope.js?v=5" data-mao-account-scope></script>';
  // The account runtime is injected after Vite's HTML stamp. Bind it to the
  // deployed release even for pages that carry no build meta, so a fixed
  // `?v=2` URL can never be reused across releases by any cache layer.
  const pageRelease = source.match(/<meta name="mao-build-release" content="([a-f0-9]{24})">/)?.[1];
  const deployedRelease = pageRelease || (url ? await getAssetRelease(env, url.origin) : null);
  const scopedTags = deployedRelease
    ? tags.replace(/(mao-account-scope\.js\?v=\d+)"/, '$1&mao_rev=' + deployedRelease + '"')
    : tags;
  let injected = false;
  const html = source.replace(/<head\b[^>]*>/i, match => {
    injected = true;
    return match + scopedTags;
  });
  if (!injected) return blockedPage;
  const headers = new Headers(response.headers);
  ['content-length', 'content-encoding', 'content-md5', 'etag', 'last-modified'].forEach(name => headers.delete(name));
  headers.set('cache-control', 'private, no-store, max-age=0');
  headers.set('vary', 'Cookie');
  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

/**
 * 调度参数全部来自显式环境配置，不设产品默认值。
 * 缺失时 runTick 会 fail-closed 并写入 missing_config 日志。
 */
function readSchedulerConfig(env) {
  const config = {};
  if (env?.AUTONOMY_LEASE_MS != null) config.leaseMs = Number(env.AUTONOMY_LEASE_MS);
  if (env?.AUTONOMY_TICK_LIMIT != null) config.tickLimit = Number(env.AUTONOMY_TICK_LIMIT);
  if (env?.AUTONOMY_RETRY_BACKOFF_MS != null) {
    config.retryBackoffMs = String(env.AUTONOMY_RETRY_BACKOFF_MS)
      .split(',')
      .map(value => value.trim())
      .filter(Boolean)
      .map(Number);
  }
  return config;
}

/**
 * M2.1 time/presence parameters remain explicit operator configuration.
 * Missing values are not replaced with guessed product defaults.
 */
function readSchedulePolicyConfig(env) {
  const config = {};
  const readPositive = name => {
    const raw = env?.[name];
    if (raw == null || String(raw).trim() === '') return undefined;
    const value = Number(raw);
    return Number.isSafeInteger(value) && value > 0 ? value : NaN;
  };
  const readNonNegative = name => {
    const raw = env?.[name];
    if (raw == null || String(raw).trim() === '') return undefined;
    const value = Number(raw);
    return Number.isSafeInteger(value) && value >= 0 ? value : NaN;
  };

  const heartbeatTtlMs = readPositive('AUTONOMY_HEARTBEAT_TTL_MS');
  const leaseDurationMs = readPositive('AUTONOMY_DEVICE_LEASE_MS');
  const graceMs = readNonNegative('AUTONOMY_DEVICE_GRACE_MS');
  if (heartbeatTtlMs !== undefined) config.heartbeatTtlMs = heartbeatTtlMs;
  if (leaseDurationMs !== undefined) config.leaseDurationMs = leaseDurationMs;
  if (graceMs !== undefined) config.graceMs = graceMs;
  return config;
}

export class CloudDatabase {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.exec = (sql, ...params) => ctx.storage.sql.exec(sql, ...params).toArray();
    // Durable Objects expose a native synchronous transaction boundary for
    // SQLite. Keep the store/migration logic storage-agnostic and use this
    // adapter in production; node:sqlite tests use the explicit SQL fallback.
    this.transaction = typeof ctx.storage.transactionSync === 'function'
      ? callback => ctx.storage.transactionSync(callback)
      : null;
    const store = createStore(this.exec, this.transaction);
    this.store = store;
    this.handleApi = createApp({ store, env });
    ctx.blockConcurrencyWhile(async () => {
      applyMigrations(this.exec, Date.now(), this.transaction, runtimeMigrations(env));
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return this.handleApi(request);
    if (url.pathname === '/internal/maintenance' && request.method === 'POST') {
      const timestamp = Date.now();
      {
        try { await this.store.runQaMockContacts(this.env, Date.now); }
        catch { console.error('QA mock contact deferred'); }
      }
      const removed = this.store.cleanupSubscriptions(timestamp);
      const pairingTokensRemoved = this.store.cleanupDevicePairingTokens(timestamp);
      const contextEventsRemoved = this.store.cleanupCharacterContextEvents(timestamp);
      const loginRateLimitsRemoved = this.store.cleanupMaoLoginRateLimits(timestamp);
      let stagedOutboxRecovery;
      try {
        stagedOutboxRecovery = this.store.repairAllStagedActivityOutboxes({
          now: timestamp,
          limit: 100
        });
      } catch (error) {
        stagedOutboxRecovery = { scanned: 0, repaired: 0, deferred: 1 };
      }
      let pushDispatch;
      try {
        pushDispatch = await dispatchPendingOutboundPushes({
          store: this.store,
          env: this.env,
          now: timestamp,
          fetchImpl: fetch,
          limit: 50
        });
      } catch (error) {
        pushDispatch = { configured: false, reason: 'dispatch_deferred' };
      }
      await dispatchSocialPushes({ store: this.store, env: this.env }).catch(() => {});
      return Response.json({
        ok: true,
        removed,
        pairingTokensRemoved,
        contextEventsRemoved,
        loginRateLimitsRemoved,
        stagedOutboxRecovery,
        pushDispatch
      });
    }
    if (url.pathname === '/internal/tick' && request.method === 'POST') {
      // 真实 gate 已接入；缺少显式授权/作息/lease 配置或可信上下文版本时仍 fail-closed。
      // Model and identity calls can outlive the tick's initial timestamp.
      // Revalidate session, lease and schedule against the actual current clock.
      const clock = () => Date.now();
      const result = await executeCloudTick({
        store: this.store,
        env: this.env,
        now: clock,
        config: readSchedulerConfig(this.env),
        policy: createSchedulerGate({
          store: this.store,
          now: clock,
          config: readSchedulePolicyConfig(this.env)
        })
      });
      return Response.json({ ok: true, result });
    }
    return new Response('Not found', { status: 404 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // The optional, conditionally licensed foreign model must never be
    // distributed as an anonymous public static asset. Signed-in users accept
    // the exact upstream license once; verify it before every model request.
    if (isForeignVoiceModelPath(url.pathname)) {
      if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{allow:'GET, HEAD','cache-control':'no-store'}});
      if(!env.CLOUD_DB||!env.ASSETS)return new Response(null,{status:503,headers:{'cache-control':'no-store'}});
      try{
        const stub=env.CLOUD_DB.get(env.CLOUD_DB.idFromName(INSTANCE_NAME));
        const auth=await stub.fetch(new Request(new URL(FOREIGN_VOICE_LICENSE_STATUS,url),{headers:{cookie:request.headers.get('cookie')||''}}));
        const payload=await auth.json().catch(()=>({}));
        if(!auth.ok||payload.accepted!==true||payload.version!==FOREIGN_VOICE_LICENSE_VERSION)
          return Response.json({ok:false,error:{code:'VOICE_LICENSE_REQUIRED',message:'请登录并确认外语语音模型使用许可'}},{status:403,headers:{'cache-control':'no-store'}});
        const res=await env.ASSETS.fetch(request),headers=new Headers(res.headers);headers.set('cache-control','private, no-store');
        return new Response(res.body,{status:res.status,statusText:res.statusText,headers});
      }catch{return new Response(null,{status:503,headers:{'cache-control':'no-store'}});}
    }
    if (url.pathname.startsWith('/api/')) {
      if (!env.CLOUD_DB) {
        return Response.json(
          { ok: false, error: { code: 'STORAGE_NOT_CONFIGURED', message: '云端存储尚未绑定' } },
          { status: 503 }
        );
      }
      const stub = env.CLOUD_DB.get(env.CLOUD_DB.idFromName(INSTANCE_NAME));
      return stub.fetch(request);
    }
    if (url.pathname === '/.well-known/assetlinks.json') {
      return serveQaAndroidAppLinks(request, env, url);
    }
    if (request.method === 'GET' && url.pathname === '/pwa-release.json' && env.ASSETS) {
      const release = await getAssetRelease(env, url.origin);
      return Response.json({release}, {status:release?200:503,headers:{'cache-control':'no-store'}});
    }
    if ((request.method === 'GET' || request.method === 'HEAD') &&
        (url.pathname === '/shared/js/mao-account-scope.js' || url.pathname === '/account/account-scope.js')) {
      return serveAccountScopeScript(request, env, url);
    }
    if (request.method === 'GET' && url.searchParams.has('mao_rev') && /\.(?:js|mjs|css)$/i.test(url.pathname)) {
      return serveVersionedAsset(request, env, url);
    }
    // Every MAO app document is server-gated. Only the account entry is public;
    // static assets remain readable, but account-owned APIs still enforce identity.
    const isHtmlDocument = url.pathname === '/' || url.pathname.toLowerCase().endsWith('.html');
    const isPublicAccountDocument = url.pathname === '/account' ||
      url.pathname === '/account/' ||
      url.pathname === '/account/index.html' ||
      url.pathname === '/account/bootstrap.html';
    const isProtectedDocument = isHtmlDocument && !isPublicAccountDocument;
    if (isProtectedDocument && request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, {
        status: 405,
        headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' }
      });
    }
    let authorizedAccount = null;
    let earlyMobileDocument = null;
    let probeSetCookie = null;
    if (isProtectedDocument) {
      if (!env.CLOUD_DB) {
        return accountAuthenticationUnavailable();
      }
      try {
        const stub = env.CLOUD_DB.get(env.CLOUD_DB.idFromName(INSTANCE_NAME));
        const authRequest = new Request(new URL('/api/accounts/me', url), {
          method: 'GET',
          headers: { cookie: request.headers.get('cookie') || '' }
        });
        earlyMobileDocument = warmMobileNavigationDocument(request, env, url);
        const authResponse = await stub.fetch(authRequest);
        probeSetCookie = authResponse.headers.get('set-cookie');
        const authPayload = await authResponse.json().catch(() => ({}));
        if (!authResponse.ok) {
          const errorCode = authPayload?.error?.code;
          const confirmedMissingSession = authResponse.status === 401 &&
            ['ACCOUNT_SESSION_REQUIRED', 'LOGIN_REQUIRED'].includes(errorCode);
          const confirmedBlockedOrSwitched = authResponse.status === 403 &&
            ['ACCOUNT_DISABLED', 'IDENTITY_AUTHORITY_CHANGED'].includes(errorCode);
          if (confirmedMissingSession || confirmedBlockedOrSwitched) {
            return redirectToVerifiedLogin(url,
              errorCode === 'ACCOUNT_DISABLED' ? 'disabled' :
              errorCode === 'IDENTITY_AUTHORITY_CHANGED' ? 'switched' : '');
          }
          // An unexpected 401, transient 403 or identity-service 5xx does NOT
          // establish logout. Fail closed with a no-store 503, not an entry redirect.
          return accountAuthenticationUnavailable();
        }
        const accountStatus = authPayload?.account?.status;
        if (accountStatus === 'pending_invite' ||
            accountStatus === 'disabled' || accountStatus === 'revoked') {
          // The central authority confirmed a real account that is not
          // permitted to enter private pages. This is not a service outage.
          return redirectToVerifiedLogin(url,
            accountStatus === 'disabled' || accountStatus === 'revoked' ? 'disabled' : '');
        }
        if (accountStatus !== 'active') {
          // Missing or unfamiliar identity data is not proof of logout.
          return accountAuthenticationUnavailable();
        }
        authorizedAccount = authPayload.account;
        if (url.pathname.startsWith('/admin/') && !isVerifiedFounderSession(authorizedAccount, env)) {
          return withProbeSetCookie(Response.redirect(new URL('/index.html', url), 302), probeSetCookie);
        }
      } catch {
        return accountAuthenticationUnavailable();
      }
    }

    if (authorizedAccount && earlyMobileDocument) {
      const preparedDocument = await earlyMobileDocument;
      if (preparedDocument) {
        const response = new Response(preparedDocument.html, {
          status: preparedDocument.status, statusText: preparedDocument.statusText, headers: preparedDocument.headers
        });
        return withProbeSetCookie(
          await injectAccountScope(response, authorizedAccount, env, url), probeSetCookie);
      }
      // Any failed or unexpected speculative result uses the original path.
    }

    if (env.ASSETS) {
      let assetRequest = request;
      if (isProtectedDocument && authorizedAccount) {
        // A conditional 304 from static assets has no HTML body to inject.
        // Never let the browser reuse a stale, unscoped private document.
        const headers = new Headers(request.headers);
        for (const name of ['if-none-match', 'if-modified-since', 'if-range', 'range']) {
          headers.delete(name);
        }
        assetRequest = new Request(request, { headers });
      }
      // html_handling="none" requires an explicit root mapping. HEAD is fetched
      // as GET so account scope can be validated, then returned without a body.
      if (url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) {
        assetRequest = new Request(new URL('/index.html', url), assetRequest);
      }
      if (isProtectedDocument && request.method === 'HEAD') {
        assetRequest = new Request(assetRequest, { method: 'GET' });
      }
      const response = await env.ASSETS.fetch(assetRequest);
      if (isProtectedDocument && authorizedAccount) {
        const type = String(response.headers.get('content-type') || '').toLowerCase();
        if (response.status === 206 || response.status === 304 || (response.ok && !type.includes('text/html'))) {
          return new Response(null, { status: 503, headers: { 'cache-control': 'no-store' } });
        }
        if (!response.ok) {
          return new Response(null, { status: response.status, headers: { 'cache-control': 'no-store' } });
        }
        const scoped = await injectAccountScope(response, authorizedAccount, env, url);
        if (request.method === 'HEAD') {
          return withProbeSetCookie(
            new Response(null, { status: scoped.status, headers: scoped.headers }), probeSetCookie);
        }
        return withProbeSetCookie(scoped, probeSetCookie);
      }
      if (/\.(?:js|mjs|css)$/i.test(url.pathname) || isPublicAccountDocument || url.pathname === '/sw.js') {
        const headers = new Headers(response.headers);
        // Public sign-in remains eligible for its existing offline fallback.
        // All protected HTML remains private/no-store in injectAccountScope.
        if (isPublicAccountDocument && !/(?:private|no-store)/i.test(headers.get('cache-control') || '')) {
          headers.set('cache-control', 'no-cache, must-revalidate');
        } else {
          headers.set('cache-control', 'no-store');
        }
        return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
      }
      return response;
    }
    return new Response(request.method === 'HEAD' ? null : 'Not found', {
      status: 404,
      headers: isProtectedDocument ? { 'cache-control': 'no-store' } : undefined
    });
  },

  async scheduled(controller, env, ctx) {
    if (!env.CLOUD_DB) return;
    ctx.waitUntil((async () => {
      const stub = env.CLOUD_DB.get(env.CLOUD_DB.idFromName(INSTANCE_NAME));
      // Persist this tick's outbox before maintenance dispatches pending notifications.
      await stub.fetch(new Request('https://maomao.internal/internal/tick', { method: 'POST' }));
      await stub.fetch(new Request('https://maomao.internal/internal/maintenance', { method: 'POST' }));
    })());
  }
};
