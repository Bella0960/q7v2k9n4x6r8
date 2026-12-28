import { createHash } from 'node:crypto';
import { stampR21LifeModule, r21LifeReleaseInput, pruneR21LifeAliases } from './r21-life-module-release.mjs';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// A release is derived from the emitted public files, not a manually bumped
// version number or wall-clock timestamp. The same build gets the same token.
export function stampPwaRelease(outputDir) {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) files.push(file);
    }
  }
  const rel = file => path.relative(outputDir, file).split(path.sep).join('/');
  const swPath = path.join(outputDir, 'sw.js');
  const sw = fs.readFileSync(swPath, 'utf8');
  if (!/const BUILD_RELEASE = ['"]__MAOMAO_BUILD_RELEASE__['"];/.test(sw)) {
    throw new Error('PWA release stamp requires a fresh build');
  }
  // Never touch an existing published/stamped output. Only clean our derived
  // local files after a freshly built SW has passed the original guard.
  pruneR21LifeAliases(outputDir);
  walk(outputDir);
  files.sort((a,b) => rel(a).localeCompare(rel(b), 'en'));
  const hash = createHash('sha256');
  for (const file of files) {
    if (rel(file) === 'pwa-release.json') continue;
    const content = fs.readFileSync(file);
    hash.update(rel(file) + '\0' + content.length + '\0');
    hash.update(content);
  }
  const derivedLifeInput=r21LifeReleaseInput(outputDir);
  if(derivedLifeInput)hash.update(derivedLifeInput);
  const release = hash.digest('hex').slice(0, 24);
  const coreAssets = new Set();
  // Exact JS/CSS URLs the built HTML actually references, by pathname:
  // pathname -> Map(query -> reference count). Used below to align
  // APP_SHELL precache entries with real page URLs (the SW cache match
  // is exact-URL, so a stale ?v= in APP_SHELL precaches bytes no page
  // ever requests and the page load misses the precache).
  const htmlRefs = new Map();
  // Scope to actual opening script/link elements in HTML, never alter inline
  // scripts, user content, remote libraries, data/blob URLs or app navigation.
  function stampUrl(url, htmlPath) {
    if (!url || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(url)) return url;
    const parts = url.match(/^([^?#]+)(\?[^#]*)?(#.*)?$/);
    if (!parts || !/\.(?:js|mjs|css)$/i.test(parts[1])) return url;
    const absolute = path.resolve(parts[1].startsWith('/') ? outputDir : path.dirname(htmlPath), parts[1].replace(/^\//,''));
    if (!absolute.startsWith(path.resolve(outputDir)+path.sep) || !fs.existsSync(absolute)) return url;
    return parts[1] + (parts[2] ? parts[2] + '&' : '?') + 'mao_rev=' + release + (parts[3] || '');
  }
  let gitSha = '';
  try { gitSha = execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }).trim(); } catch (_) {}
  let gitShort = '';
  try { gitShort = execSync('git rev-parse --short=7 HEAD', { encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }).trim(); } catch (_) {}
  const buildTimestamp = new Date().toISOString();
  // Inject build receipt into each HTML head: meta tag + tiny script data block.
  // The script block is how the settings page reads the build identity.
  const buildScript = `<script>window.__MAOMAO_BUILD_INFO__={release:"${release}",git:"${gitSha}",gitShort:"${gitShort}",built:"${buildTimestamp}"};</script>`;
  for (const file of files.filter(file => file.endsWith('.html'))) {
    let html = stampR21LifeModule(outputDir, rel(file), fs.readFileSync(file, 'utf8'), release);
    // Skip script bodies and HTML comments so template strings stay untouched.
    html = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<link\b[^>]*>/gi, block => {
      if (block.startsWith('<!--')) return block;
      const close = block.indexOf('>');
      if (close < 0) return block;
      const opening = block.slice(0,close+1);
      const attribute = /^<script\b/i.test(opening) ? 'src' : 'href';
      const updated = opening.replace(new RegExp('\\b'+attribute+'\\s*=\\s*(["\\\'])(.*?)\\1','i'), (match, quote, url) => {
        // The pre-existing legacy SW aliases font-loader.js regardless of query.
        // A physically distinct filename avoids that first-upgrade exception.
        let requested = url;
        if (attribute === 'src' && /(?:^|\/)font-loader\.js(?:[?#]|$)/.test(url)) {
          const original = url.split(/[?#]/)[0];
          const source = path.resolve(original.startsWith('/')?outputDir:path.dirname(file), original.replace(/^\//,''));
          if (source.startsWith(path.resolve(outputDir)+path.sep) && fs.existsSync(source)) {
            const alias = source.replace(/\.js$/, '.mao-'+release+'.js');
            if (!fs.existsSync(alias)) fs.copyFileSync(source,alias);
            requested = url.replace(/font-loader\.js(?=[?#]|$)/,'font-loader.mao-'+release+'.js');
          }
        }
        const stamped = stampUrl(requested,file);
        if (stamped.includes('mao_rev='+release)) {
          const ref = new URL(stamped, 'https://local.invalid/'+rel(file));
          const query = ref.search.replace(/[?&]mao_rev=[^&]*/,'').replace(/^\?/,'');
          if (!htmlRefs.has(ref.pathname)) htmlRefs.set(ref.pathname, new Map());
          const variants = htmlRefs.get(ref.pathname);
          variants.set(query, (variants.get(query) || 0) + 1);
        }
        if (stamped.includes('mao_rev='+release) &&
            (['index.html','account/index.html','account/bootstrap.html'].includes(rel(file)) ||
             // Chat entry code extracted from the protected documents is
             // core: precaching it (release-scoped, fail-closed) is what
             // makes repeat chat entry avoid re-downloading inline code.
             // Only the extracted mao-entry assets, never the whole page's
             // script graph, so precache stays bounded.
             (['chat/v21/r21.html','chat/v21/home.html'].includes(rel(file)) &&
              /(?:^|\/)assets\/mao-entry-[^/]+\.(?:js|css)$/.test(stamped.split('?')[0])))) {
          const asset = new URL(stamped, 'https://local.invalid/'+rel(file));
          coreAssets.add('.'+asset.pathname+asset.search);
        }
        return match.replace(quote+url+quote,quote+stamped+quote);
      });
      return updated + block.slice(close+1);
    });
    // Inject meta tag and the build-info script data block once per head.
    html = html.replace(/<head\b[^>]*>/i, match=>match+
      '<meta name="mao-build-release" content="'+release+'">'+
      buildScript);
    fs.writeFileSync(file,html);
  }
  // chat-v21-bridge dynamically loads its client scripts (async=false)
  // from URLs derived from its own stamped src: shared/js/<name>.js with
  // only ?mao_rev=<release>, plus shared/css/color-mode.css on the list
  // page. Those exact URLs never appear in HTML, so without this they
  // always miss the precache and re-download on chat entry (~195KB).
  // Add them to the bounded core precache set when the file exists.
  for (const client of [
    'shared/js/wallpaper-store.js', 'shared/js/phone/chat-regex-policy.js',
    'shared/js/chat-prefs.js', 'shared/js/haptics.js',
    'shared/js/sound-system.js', 'shared/js/chat-beauty.js',
    'shared/js/message-card-style.js', 'shared/js/beauty-css-live.js',
    'shared/js/chat-v21-beauty.js', 'shared/js/font-loader.js',
    'shared/js/appearance-runtime.js', 'shared/css/color-mode.css',
    // Core-trio split: send/generation pipeline namespaces load lazily
    // from bridge-derived ?mao_rev-only URLs (never in built HTML);
    // precache those exact URLs so first send never re-downloads them.
    'shared/js/phone/storage/media-repository.js',
    'shared/js/phone/chat-role-avatar-request.js',
    'shared/js/phone/r21-photo-turn.js',
    'shared/js/phone/couple-ai-invitation.js',
    'shared/js/phone/role-sticker-library.js',
    'shared/js/phone/ai-response-parser.js',
    'shared/js/phone/phone_api.js',
    'shared/js/phone/worldbook-trigger-policy.js',
    'shared/js/phone/phone_context.js',
    'shared/js/phone/chat-context-policy.js',
    'shared/js/phone/rp-default-protocol.js',
    'shared/js/phone/role-worldbook-bindings.js',
    'shared/js/phone/role-public-timeline.js',
    'shared/js/phone/chat-role-context.js',
    'shared/js/phone/memory_recall.js',
    'shared/js/phone/group-chat-policy.js',
    'shared/js/group-governance.js',
    'shared/js/phone/phone_stream.js',
    'shared/js/phone/chat-service.js',
  ]) {
    if (fs.existsSync(path.join(outputDir, client))) {
      coreAssets.add('./' + client + '?mao_rev=' + release);
    }
  }
  // Stamp the APP_SHELL array entries. These are prefetch candidates; they
  // already carry hardcoded ?v= but must also carry the current build's
  // &mao_rev= so that the JS/CSS fetch handler's version guard (L669+)
  // admits them into the release-scoped cache. Without this, every APP_SHELL
  // JS/CSS would hit the no-store fetch path because its URL carries no
  // mao_rev, defeating the prefetch.
  //
  // Core-split cache-reuse fix: the SW cache match is exact-URL, and
  // APP_SHELL had drifted from the pages — e.g. chat-v21-chat-runtime.js
  // precached without the ?v=life1218 every page requests (419KB wasted
  // inside the bounded precache budget, page load still misses), plus
  // same-file duplicates under different stale ?v= values. When an
  // entry's query matches no built HTML reference for that pathname,
  // rewrite it to the most-referenced HTML query variant; entries whose
  // query already matches a page, and entries no page references
  // (dynamic loaders), keep their query. Exact duplicates after
  // normalization are dropped, first position wins (priority order).
  const shellMatch = sw.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  let stampedSw = sw;
  if (shellMatch) {
    const seen = new Set();
    const entries = [];
    for (const [, , bare] of shellMatch[1].matchAll(/(['"])([^'"\n]+)\1/g)) {
      const parts = bare.match(/^([^?#]+)(\?[^#]*)?(#.*)?$/);
      let entry = bare;
      if (parts && /\.(?:js|mjs|css)$/i.test(parts[1]) &&
          !(parts[2] && /(?:^|&)mao_rev=/.test(parts[2]))) {
        let query = parts[2] ? parts[2].slice(1) : '';
        const pathname = '/' + parts[1].replace(/^\.\//, '');
        const variants = htmlRefs.get(pathname);
        if (variants && !variants.has(query)) {
          query = [...variants.entries()]
            .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
        }
        entry = parts[1] + '?' + (query ? query + '&' : '') +
          'mao_rev=' + release + (parts[3] || '');
      }
      if (seen.has(entry)) continue;
      seen.add(entry);
      entries.push(entry);
    }
    stampedSw = stampedSw.replace(shellMatch[0],
      'const APP_SHELL = [\n' +
      entries.map(entry => "  '" + entry + "'").join(',\n') +
      '\n];');
  }
  fs.writeFileSync(swPath, stampedSw
    .replace(/const BUILD_CORE_ASSETS = \[\];/, 'const BUILD_CORE_ASSETS = '+JSON.stringify([...coreAssets].sort())+';')
    .replace(/const BUILD_RELEASE = ['"]__MAOMAO_BUILD_RELEASE__['"];/, "const BUILD_RELEASE = '"+release+"';" )
    .replace(/const CACHE_NAME = ['"](phone-app-pwa-v\d+)['"];/, "const CACHE_NAME = '$1-"+release+"';"));
  fs.writeFileSync(path.join(outputDir,'pwa-release.json'),JSON.stringify({release, schema:1}));
  const receipt = { release, git: gitSha, gitShort, built: buildTimestamp, schema:1 };
  fs.writeFileSync(path.join(outputDir,'build-receipt.json'), JSON.stringify(receipt, null, 2));
  return release;
}
