// build-trigger: 2026-10-27 (v2)
import { defineConfig } from 'vite';
import { resolve } from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { emitMobileEntries } from './scripts/mobile-entry-assets.mjs';
import { stampPwaRelease } from './scripts/stamp-pwa-release.mjs';
import { prepareBuiltinVoicePack } from './scripts/prepare-builtin-voice-pack.mjs';
import { prepareForeignVoicePack } from './scripts/prepare-foreign-voice-pack.mjs';
import { transpileChrome61 } from './scripts/transpile-chrome61.mjs';
import { BEAUTY_SOURCE_REFERENCE_PATH, buildBeautySourceReference } from './scripts/beauty-source-reference.mjs';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
let resolvedBase = './';
const accountEntry = resolve(__dirname, 'account/index.html');
const isAccountEntry = filename => resolve(filename) === accountEntry;
// These verified redirect-only URLs have no UI, font, touch or model work.
// Source-based regression fixtures still read the two historical documents.
// Replace them before Vite discovers assets in either dev or production.
const chatRedirects = new Map([
  [resolve(__dirname, 'chat/chat/chat.html'), '../v21/home.html'],
  [resolve(__dirname, 'chat/chat/chat-detail.html'), '../v21/r21.html']
]);
const retiredRedirectEntries = new Set(['chat/contacts/contacts.html', 'chat/moments/moments.html', 'chat/moments/my-moments.html'].map(file => resolve(__dirname, file)));
const isRetiredRedirectEntry = filename => retiredRedirectEntries.has(resolve(filename)) || chatRedirects.has(resolve(filename));
// Retain historical sample artwork in source, but do not distribute unused images.
const retiredMusicSampleArtwork = new Set([
  'music/covers/charcoal.jpg', 'music/covers/deep-blue.jpg',
  'music/covers/grey-skies.jpg', 'music/covers/hero.jpg',
  'music/covers/nightfall.jpg', 'music/covers/song-default.jpg'
]);

// vite preview 只负责静态文件，不会像生产 Worker 一样为带 mao_rev 的构建资源
// 注入 X-Mao-Release。SW 对已盖章资源采用 fail-closed：缺少该头会返回 409，
// 这是版本边界保护，不能关闭。这里在本地预览层补上同一份发布契约，使
// `vite preview` 与 scripts/preview-contract.mjs 行为一致；生产 Worker 不变。
function previewReleaseContract() {
  return {
    name: 'mao-preview-release-contract',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        let url;
        try { url = new URL(req.url || '/', 'http://127.0.0.1'); }
        catch { return next(); }
        const requested = url.searchParams.get('mao_rev');
        if (!requested || !/\.(?:js|mjs|css)$/i.test(url.pathname)) return next();
        let release = '';
        try {
          release = JSON.parse(fs.readFileSync(resolve(__dirname, 'dist/pwa-release.json'), 'utf8')).release || '';
        } catch {}
        if (!release) return next();
        if (requested !== release) {
          res.statusCode = 409;
          res.setHeader('Cache-Control', 'no-store');
          res.end();
          return;
        }
        res.setHeader('X-Mao-Release', release);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        next();
      });
    }
  };
}

// Compute a relative path prefix from any HTML file back to the repo root.
function pathFromRoot(filename) {
  // Vite may pass either native or slash-normalized absolute paths.
  const root = __dirname.replaceAll('\\', '/');
  const file = filename.replaceAll('\\', '/');
  const rel = file.startsWith(root) ? file.slice(root.length) : file;
  const depth = rel.split('/').length - 1;
  return depth === 0 ? './' : '../'.repeat(depth);
}

// Auto-detect app HTML entry points only. Never scan dependency/build folders:
// node_modules contains third-party demo HTML (e.g. Playwright's Vite dashboard)
// that is not part of this app and may reference assets unavailable to this build.
const htmlFiles = {};
// 'output' 是本地预览产物目录（完整构建副本）：它的 html 不是页面入口，
      // 不排除会把预览副本的整棵页面树当成 MPA 入口重新打进 dist。
      const excludedHtmlDirs = new Set(['node_modules', 'dist', '.wrangler', 'tests', 'test-results', 'output', 'visual-proof', 'perf', 'docs', 'previews']);
// Production Worker source and build scripts are never browser pages or assets.
const privateRuntimeDirs = new Set(['worker', 'scripts']);
(function collectHtml(dir, prefix) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || excludedHtmlDirs.has(entry.name) ||
        (!prefix && privateRuntimeDirs.has(entry.name))) continue;
    const abs = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      collectHtml(abs, prefix + entry.name + '/');
    } else if (entry.name.endsWith('.html')) {
      htmlFiles[prefix + entry.name.replace(/\.html$/, '')] = abs;
    }
  }
})(__dirname, '');

export default defineConfig({
  base: './',
  plugins: [previewReleaseContract(), {
    name: 'mao-chat-redirects',
    transformIndexHtml: {
      order: 'pre',
      handler(_, {filename}) {
        const target = chatRedirects.get(resolve(filename));
        if (!target) return;
        return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
          '<meta name="viewport" content="width=device-width,initial-scale=1">' +
          '<title>聊天</title><script>location.replace("' + target + '" + location.search + location.hash)</script>' +
          '</head><body><noscript><a href="' + target + '">聊天</a></noscript></body></html>';
      }
    }
  }, {
    name: 'mao-chat-beauty-static-reference',
    configureServer(server) {
      server.middlewares.use((req,res,next)=>{
        if (String(req.url||'').split('?')[0] !== '/'+BEAUTY_SOURCE_REFERENCE_PATH) return next();
        res.setHeader('Content-Type','text/plain; charset=utf-8');
        res.setHeader('Cache-Control','no-store');
        try { res.end(buildBeautySourceReference(__dirname)); }
        catch (_) { res.statusCode=500; res.end('Reference unavailable'); }
      });
    },
    generateBundle(){
      this.emitFile({type:'asset',fileName:BEAUTY_SOURCE_REFERENCE_PATH,source:buildBeautySourceReference(__dirname)});
    }
  }, {
    name: 'mao-touch-defaults',
    transformIndexHtml: {
      order: 'post',
      handler(_, { filename }) {
        if (isRetiredRedirectEntry(filename)) return;
        const page = filename.replaceAll('\\', '/').slice(__dirname.replaceAll('\\', '/').length);
        if (/^(?:admin|design|shared)\//.test(page)) return;
        // Include nested scroll areas. Zero specificity preserves app-specific
        // drawing, dragging and swipe rules without swallowing a second tap.
        return [{
          tag: 'style',
          attrs: { 'data-mao-touch-defaults': '' },
          injectTo: 'head-prepend',
          children: '*{touch-action:manipulation}'
        }, ...(isAccountEntry(filename) ? [] : [{
          tag: 'script',
          attrs: { src: pathFromRoot(filename) + 'shared/js/ios-input-size.js', defer: '' },
          injectTo: 'head'
        }])];
      }
    }
  }, {
    name: 'mao-chrome61-compat',
    apply: 'build',
    transformIndexHtml: {
      order: 'head-prepend',
      handler(html, ctx) {
        // This isolated entry keeps only the compatibility helper it actually uses.
        if (isAccountEntry(ctx.filename) || isRetiredRedirectEntry(ctx.filename)) return;
        const rel = pathFromRoot(ctx.filename);
        return [{
          tag: 'script',
          injectTo: 'head-prepend',
          attrs: { src: rel + 'shared/js/compat/chrome61-compat.js' }
        }];
      }
    }
  }, {
    name: 'phone-api-monitor-shell',
    transformIndexHtml: {
      order: 'head',
      handler(html, { filename }) {
        // Credential entry does not call the AI APIs monitored by this UI.
        if (isAccountEntry(filename) || isRetiredRedirectEntry(filename)) return;
        // Compute a relative prefix from the consuming HTML page back to root.
        const rel = pathFromRoot(filename);
        return [
          {
            tag: 'link',
            injectTo: 'head',
            attrs: { rel: 'stylesheet', href: rel + 'shared/css/phone-api-monitor.css' }
          },
          {
            tag: 'script',
            injectTo: 'body',
            attrs: { src: rel + 'shared/js/phone/phone_api_monitor.js', defer: '' }
          }
        ];
      }
    }
  }, {
    name: 'mao-global-uploaded-font',
    transformIndexHtml: {
      order: 'post',
      handler(html, { filename }) {
        if (isRetiredRedirectEntry(filename)) return;
        const page = filename.replaceAll('\\', '/').slice(__dirname.replaceAll('\\', '/').length);
        // Do not re-style login, administrator tools, design originals, or
        // shared HTML fragments. Only formal phone app documents opt in.
        if (/^(?:admin|design|shared)\//.test(page) ||
            /^(?:account\/(?:index|bootstrap))\.html$/.test(page)) return;
        const hasFontLoader = /<script\b[^>]*\bsrc\s*=\s*["'][^"']*\/shared\/js\/font-loader\.js(?:[?#][^"']*)?["']/i;
        if (hasFontLoader.test(html) ||
            /<script\b[^>]*\bsrc\s*=\s*["']shared\/js\/font-loader\.js(?:[?#][^"']*)?["']/i.test(html)) return;
        return [{
          tag: 'script',
          injectTo: 'head-prepend',
          attrs: {
            src: pathFromRoot(filename) + 'shared/js/font-loader.js',
            'data-mao-font-only': ''
          }
        }];
      }
    }
  }, {
    name: 'mao-root-manifest-link',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      resolvedBase = config.base || './';
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        // Vite treats the root manifest.json as a hashed asset when referenced by
        // %BASE_URL%manifest.json. The hashed copy sits under assets/, so its
        // relative icon paths resolve to assets/assets/... (404). Point the page
        // at the root manifest that copy-static-web-resources emits verbatim.
        let manifestLinks = 0;
        const nextHtml = html.replace(/<link\b[^>]*>/gi, (tag) => {
          if (!/\brel\s*=\s*["']manifest["']/i.test(tag)) return tag;
          manifestLinks += 1;
          return tag.replace(/\bhref\s*=\s*["'][^"']*["']/i,
            'href="' + resolvedBase + 'manifest.json"');
        });
        if (manifestLinks > 0 && ctx.bundle) {
          Object.keys(ctx.bundle).forEach((fileName) => {
            const item = ctx.bundle[fileName];
            if (!fileName.startsWith('assets/') || !item ||
                item.type !== 'asset' || !/manifest-[^/]+\.json$/i.test(fileName)) return;
            const names = [item.name].concat(Array.isArray(item.names) ? item.names : []);
            if (names.some((name) => String(name || '').endsWith('manifest.json'))) {
              delete ctx.bundle[fileName];
            }
          });
        }
        return nextHtml;
      }
    }
  }, {
    name: 'copy-static-web-resources',
    apply: 'build',
    generateBundle() {
      // This project uses many classic script tags and relative static URLs.
      // Vite warns that classic scripts are not bundled; copy their referenced
      // files into dist at the same paths so they work after Worker deployment.
      // 'output' 是本地预览产物目录（完整构建副本）；它不能被打进 dist，
      // 否则每次构建都会把上一份预览递归复制进产物，并污染部署体积。
      const excludedDirs = new Set(['.git', '.github', 'node_modules', 'dist', '.wrangler', 'tests', 'test-results', 'output', 'visual-proof', 'perf', 'docs', 'previews']);
      const excludedFiles = new Set([
        '.gitignore', 'CLAUDE.md', 'README.md', 'package.json',
        'package-lock.json', 'bun.lock', 'vite.config.js',
        'wrangler.jsonc', 'wrangler.toml',
        'worker.js', 'worker-app.js'
      ]);
      const allowedExtensions = new Set([
        '.js', '.css', '.json', '.png', '.jpg', '.jpeg', '.webp',
        '.gif', '.svg', '.ico', '.woff', '.woff2', '.ttf', '.otf',
        '.mp3', '.m4a', '.wav', '.ogg', '.mp4', '.webm', '.pdf',
        '.xml', '.txt', '.wasm', '.avif', '.webmanifest', '.bin', '.glb'
      ]);

      const walk = (dir, relativeDir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name.startsWith('.') || excludedDirs.has(entry.name) ||
              (!relativeDir && privateRuntimeDirs.has(entry.name))) continue;
          const absolutePath = resolve(dir, entry.name);
          const relativePath = relativeDir ? relativeDir + '/' + entry.name : entry.name;

          if (entry.isDirectory()) {
            walk(absolutePath, relativePath);
            continue;
          }

          // Keep test fixtures and locally generated regression screenshots out of production assets.
          if (/-test[^/]*\.png$/i.test(entry.name)) continue;
          if (excludedFiles.has(relativePath) || entry.name.endsWith('.html')) continue;
          if (retiredMusicSampleArtwork.has(relativePath)) continue;
          const dot = entry.name.lastIndexOf('.');
          const extension = dot >= 0 ? entry.name.slice(dot).toLowerCase() : '';
          // Preserve complete upstream notices for distributed vendor code.
          // Exact public paths only: do not publish arbitrary extensionless files.
          if (!allowedExtensions.has(extension) &&
              relativePath !== 'shared/vendor/liquid-glass/LICENSE' &&
              relativePath !== 'shared/vendor/qrcode-generator/LICENSE') continue;

          this.emitFile({
            type: 'asset',
            fileName: relativePath,
            source: fs.readFileSync(absolutePath)
          });
        }
      };

      walk(__dirname, '');
      // Model bytes are public licensed on-demand assets, not app-shell resources.
      // Emit only pinned files, never the local archive or install directory.
      for (const [name,file] of prepareBuiltinVoicePack(__dirname)) {
        this.emitFile({type:'asset',fileName:'shared/voice-pack/'+name,source:fs.readFileSync(file)});
      }
      for (const [name,file] of prepareForeignVoicePack(__dirname)) {
        this.emitFile({type:'asset',fileName:'shared/foreign-voice-pack/pack/'+name,source:fs.readFileSync(file)});
      }
      for (const name of ['foreign-engine.mjs','supertonic-helper.mjs']) {
        this.emitFile({type:'asset',fileName:'shared/foreign-voice-pack/'+name,source:fs.readFileSync(resolve(__dirname,'shared/foreign-voice-pack',name))});
      }
      for (const name of ['engine-worker.mjs','mandarin-phonemize.mjs','zh-data.mjs']) {
        this.emitFile({type:'asset',fileName:'shared/voice-pack/'+name,source:fs.readFileSync(resolve(__dirname,'shared/voice-pack',name))});
      }

      // Publish a compact list of every multi-page HTML entry for the PWA installer.
      // This keeps all app routes reachable from cache on unreliable mobile networks.
      const pageList = Object.keys(htmlFiles)
        // Role-restricted admin HTML must never be precached on ordinary phones.
        .filter(page => !page.startsWith('admin/') &&
          page !== 'chat/chat/cloud-inbox' &&
          !/^chat\/contacts\/(?:real-(?:chat|friends)|scan-friend)$/.test(page))
        .map(page => page + '.html')
        .sort();
      this.emitFile({
        type: 'asset',
        fileName: 'pwa-pages.json',
        source: JSON.stringify(pageList)
      });
    },
    async closeBundle() {
      // emptyOutDir is false: remove only retired generated copies from prior builds.
      for (const file of [...retiredMusicSampleArtwork, 'games/force-unlock.html', 'games/reset-cases.html']) {
        fs.rmSync(resolve(__dirname, 'dist', file), {force:true});
      }
      await transpileChrome61(resolve(__dirname, 'dist'));
      emitMobileEntries(resolve(__dirname, 'dist'));
      stampPwaRelease(resolve(__dirname, 'dist'));
    }
  }],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true
  },
  preview: {
    host: '0.0.0.0',
    port: 3000
  },
  build: {
    target: 'chrome61',
    emptyOutDir: false,
    rollupOptions: {
      input: htmlFiles
    }
  }
});
