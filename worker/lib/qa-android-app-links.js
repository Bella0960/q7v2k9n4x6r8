// Public Digital Asset Links proof for the single opt-in QA launcher.
// The certificate fingerprint is public. Never put signing keys, origins,
// sessions or any site data in the statement.
const QA_PACKAGE = 'com.maomao.directlaunch.qa';
const RELATION = 'delegate_permission/common.handle_all_urls';

function notFound() {
  return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
}

export async function serveQaAndroidAppLinks(request, env, url = new URL(request.url)) {
  const expected = env.MAO_QA_ANDROID_HOST_HASH;
  const certificate = env.MAO_QA_ANDROID_SIGNING_SHA256;
  if (env.MAO_IDENTITY_MODE !== 'delegated_preview' ||
      !/^[a-f0-9]{64}$/.test(expected || '') ||
      !/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(certificate || '') ||
      url.pathname !== '/.well-known/assetlinks.json' ||
      url.protocol !== 'https:' || url.port || url.search ||
      (request.method !== 'GET' && request.method !== 'HEAD')) return notFound();

  // Match the configured host exactly without embedding the private QA address.
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.hostname));
  const actual = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
  if (actual !== expected) return notFound();

  const statement = [{
    relation: [RELATION],
    target: { namespace: 'android_app', package_name: QA_PACKAGE, sha256_cert_fingerprints: [certificate] },
  }];
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'public, max-age=120',
    'x-content-type-options': 'nosniff',
  };
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(statement), { headers });
}
