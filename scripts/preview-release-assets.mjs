import { readFile, realpath, stat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';

// Local Vite preview only. The production Worker remains the authority for
// release and account enforcement. Vite still serves the actual asset bytes.
export function previewReleaseAssets(outputDir) {
  const fail = (res, status, message) => {
    res.statusCode = status;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(message);
  };
  return async (req, res, next) => {
    if (req.method !== 'GET') return next();
    let url, pathname;
    try {
      url = new URL(req.url, 'http://preview.invalid');
      pathname = decodeURIComponent(url.pathname);
    } catch (_) { return next(); }
    if (!url.searchParams.has('mao_rev') || !/\.(?:js|mjs|css)$/i.test(pathname) ||
        pathname.startsWith('/api/')) return next();
    if (!pathname.startsWith('/') || /[\\\0]/.test(pathname) ||
        pathname.split('/').some(part => part.startsWith('.'))) return fail(res, 404, 'Build asset unavailable');
    const guard = pathname === '/shared/js/mao-account-scope.js' || pathname === '/account/account-scope.js';
    let root, release;
    try {
      root = await realpath(outputDir);
      release = JSON.parse(await readFile(resolve(root, 'pwa-release.json'), 'utf8')).release;
    } catch (_) { if (!guard) return fail(res, 503, 'Build release unavailable'); }
    if (!/^[a-f0-9]{24}$/.test(release || '') && !guard) return fail(res, 503, 'Build release unavailable');
    const revisions = url.searchParams.getAll('mao_rev');
    if (!guard && (revisions.length !== 1 || revisions[0] !== release)) return fail(res, 409, 'Build release changed');
    try {
      if (!root) root = await realpath(outputDir);
      const file = await realpath(resolve(root, '.' + pathname));
      const rel = relative(root, file);
      if (!rel || rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel) || !(await stat(file)).isFile()) {
        return fail(res, 404, 'Build asset unavailable');
      }
    } catch (error) {
      return fail(res, error?.code === 'ENOENT' ? 404 : 503, 'Build asset unavailable');
    }
    // Only label an existing file; do not intercept its contents or bypass
    // Vite's host checks and static-serving rules. Stop preview before rebuild.
    if (/^[a-f0-9]{24}$/.test(release || '')) res.setHeader('X-Mao-Release', release);
    if (guard) res.setHeader('Cache-Control', 'no-store');
    return next();
  };
}
