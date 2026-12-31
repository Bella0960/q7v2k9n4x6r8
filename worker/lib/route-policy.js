/**
 * Unified authorization gate policy (ACCOUNT-REVOKE-STRICT-1230).
 *
 * Default-deny: every /api route must be classified here. Anything not on
 * the explicit public allowlist requires a server-authenticated session
 * whose account is active (or, for the small pending set, pending_invite);
 * admin routes additionally require super_admin; device routes require the
 * device credential plus the account session (enforced again inside the
 * handler); internal routes carry their own trusted-service authentication
 * and never accept browser sessions. Unknown routes fall into the active
 * bucket so anonymous probing learns nothing about route existence.
 */

export const ROUTE_ACCESS = Object.freeze({
  PUBLIC: 'public',
  INTERNAL: 'internal',
  ENROLL: 'enroll',
  PENDING: 'pending',
  ACTIVE: 'active',
  ADMIN: 'admin',
  DEVICE: 'device'
});

// The complete public allowlist. Each entry is either a credential-entry
// endpoint with its own rate limits/secret checks, or a read-only probe
// that exposes no account data. Method matters: the same path with any
// other method is not public.
const PUBLIC_ROUTES = new Set([
  'GET /api/health',
  'GET /api/push/config',
  'GET /api/admin/bootstrap/status',
  'POST /api/admin/bootstrap/preflight',
  'POST /api/admin/bootstrap',
  'POST /api/accounts/login',
  'POST /api/accounts/register',
  'POST /api/accounts/email-verification/send',
  'POST /api/accounts/logout',
  'POST /api/accounts/enrollment/register',
  'POST /api/accounts/enrollment/email-verification/send',
  'POST /api/accounts/enrollment/activate'
]);

// A pending_invite account may only see itself, manage its own sessions
// list, and redeem its invite. Everything else stays locked until active.
const PENDING_ROUTES = new Set([
  'GET /api/accounts/me',
  'GET /api/accounts/security',
  'POST /api/accounts/invites/redeem'
]);

const DEVICE_PREFIXES = [
  '/api/devices/pairing-token',
  '/api/devices/revoke',
  '/api/push/subscriptions',
  '/api/push/unsubscribe',
  '/api/push/test',
  '/api/push/social-consent',
  '/api/autonomy/',
  '/api/characters/',
  '/api/presence/'
];

export function classifyRoute(path, method) {
  const key = String(method || '').toUpperCase() + ' ' + path;
  if (PUBLIC_ROUTES.has(key)) return ROUTE_ACCESS.PUBLIC;
  if (key === 'POST /api/internal/identity/authenticate' ||
      key === 'POST /api/internal/identity/status' ||
      key === 'POST /api/internal/identity/background-session') {
    return ROUTE_ACCESS.INTERNAL;
  }
  // Device enrollment proves itself with a pairing token or an active
  // session inside the handler; the gate must not pre-empt either path.
  if (key === 'POST /api/devices/register') return ROUTE_ACCESS.ENROLL;
  if (PENDING_ROUTES.has(key)) return ROUTE_ACCESS.PENDING;
  if (/^\/api\/accounts\/sessions\/[A-Za-z0-9_-]{16,64}\/revoke$/.test(path) && method === 'POST') {
    return ROUTE_ACCESS.PENDING;
  }
  if (path.startsWith('/api/admin/')) return ROUTE_ACCESS.ADMIN;
  if (DEVICE_PREFIXES.some(prefix => path === prefix || path.startsWith(prefix))) {
    return ROUTE_ACCESS.DEVICE;
  }
  // Known active routes and every unknown route alike.
  return ROUTE_ACCESS.ACTIVE;
}

export function publicAllowlist() {
  return [...PUBLIC_ROUTES].sort();
}
