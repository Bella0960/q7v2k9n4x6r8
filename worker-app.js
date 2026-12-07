/**
 * app.mao520.com static Worker (curly-dream-324c).
 *
 * Serves the built dist. Versioned JS/CSS URLs carry ?mao_rev=<release>; the
 * PWA Service Worker only admits them into its release-scoped cache when the
 * response proves the deployed release via the x-mao-release header, and fails
 * closed (HTTP 409) on a mismatch. This Worker MUST emit that header for
 * stamped assets, otherwise every script/stylesheet on app.mao520.com would
 * 409 after a stamped deploy (the SW requires the header, but a raw
 * env.ASSETS.fetch response never carries it).
 *
 * Mirrors worker.js serveVersionedAsset while keeping this Worker free of
 * database, account and identity logic — the static-only release invariant.
 */

let releasePromise = null;
async function getAssetRelease(env, origin) {
  // Memoize per Worker instance: the deployed release is immutable for the
  // lifetime of this deployment, so reading /pwa-release.json once is enough.
  if (!releasePromise) {
    releasePromise = (async () => {
      try {
        const res = await env.ASSETS.fetch(
          new Request(new URL('/pwa-release.json', origin), { cache: 'no-store' })
        );
        if (!res.ok) return null;
        const payload = await res.json();
        return /^[a-f0-9]{24}$/.test(payload && payload.release) ? payload.release : null;
      } catch {
        return null;
      }
    })();
  }
  return releasePromise;
}

const PLAIN = { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=UTF-8' };

async function serveVersionedAsset(request, env, url) {
  const requested = url.searchParams.get('mao_rev');
  const deployed = await getAssetRelease(env, url.origin);
  if (!deployed) return new Response('Build release unavailable', { status: 503, headers: PLAIN });
  if (requested !== deployed) return new Response('Build release changed', { status: 409, headers: PLAIN });

  // Strip conditional/range headers so ASSETS returns a full, cacheable body.
  const headers = new Headers(request.headers);
  for (const name of ['if-none-match', 'if-modified-since', 'if-range', 'range']) headers.delete(name);
  const response = await env.ASSETS.fetch(new Request(request, { headers }));
  const type = response.headers.get('content-type') || '';
  const correctType = /\.css$/i.test(url.pathname)
    ? /^text\/css(?:;|\s|$)/i.test(type)
    : /^(?:text|application)\/(?:javascript|ecmascript)(?:;|\s|$)/i.test(type);
  if (!response.ok || response.redirected || !correctType) {
    return new Response('Build asset unavailable', {
      status: response.status === 404 ? 404 : 503,
      headers: PLAIN
    });
  }
  const out = new Headers(response.headers);
  out.set('x-mao-release', deployed);
  if (!/(?:^|[,\s])(?:private|no-store)(?:[,\s]|$)/i.test(out.get('cache-control') || '')) {
    out.set('cache-control', 'public, max-age=31536000, immutable');
  }
  return new Response(response.body, { status: response.status, headers: out });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Versioned executables must prove the deployed release or the PWA SW 409s.
    if (request.method === 'GET' && url.searchParams.has('mao_rev') &&
        /\.(?:js|mjs|css)$/i.test(url.pathname)) {
      return serveVersionedAsset(request, env, url);
    }

    // With html_handling="none", explicitly map the site root to the built desktop.
    if (url.pathname === '/' && request.method === 'GET') {
      return env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
    }

    // Preserve explicit .html app routes and all normal static asset requests.
    return env.ASSETS.fetch(request);
  }
};
