// Only reviewed, static application code may leave the protected document.
// Keep classic script order. The release stamper handles both URL references.
//
// Perf-structural extension: every large inline script/style block of a
// reviewed entry page is emitted as a same-position external asset so the
// protected HTML shell stays small and the code rides the existing
// mao_rev release-scoped cache (immutable + SW precache) instead of being
// re-downloaded and re-parsed from HTML on every navigation. Small blocks
// (prepaint guards, stock-photo warmer) stay inline: extracting them would
// cost a request and could change first-paint semantics. Blocks carrying
// attributes other than id (module/json/etc.) and location-dependent
// scripts (currentScript/document.write/dynamic import) are never moved.
import fs from 'node:fs';
import path from 'node:path';

const entries = new Map([
  ['index.html', ['desktop-layout', 'var MAX_PAGES=4']],
  ['settings/settings.html', ['settings-deck', 'const iosDeck=']],
  ['chat/v21/home.html', ['conversation-list', 'const state={page:"home"']],
  ['chat/v21/r21.html', ['conversation', 'function chatRowHTML(']],
]);

// Reviewed scripts of the r21 chat entry that may defer: nothing on the
// parse-time path reads their globals, so they stop blocking the parser
// while keeping document order among themselves. Injected at build time
// (not in source r21.html) so the 428KB source document never needs a
// whole-file edit for a loading attribute. This list is locked: the build
// fails if any entry is missing/duplicated or already carries
// defer/async, and the contract test asserts the exact deferred set in
// dist. sound-system is deliberately absent and guarded below: it stays
// synchronous because chat-v21-bridge checks window.SoundSystem at parse
// time and would inject a mao_retry duplicate, replacing the live
// AudioContext, if the static tag had not executed yet.
//
// Core-split audit (2026-12-28) extended the list from leaf features to
// the send-path policy/context namespaces (~489KB): each is a namespace
// IIFE whose only top-level capture is PhoneStorage (stays synchronous,
// earlier in the document) and whose globals are read only inside
// functions of the core trio / p0 install, which run at or after
// DOMContentLoaded — deferred scripts execute before that event, in
// document order, so every consumer still sees them. Deliberately NOT
// deferred: phone_storage (captured at top level by the files above),
// role-avatar-library / role_family_cards / live-photo / takeout-request
// (first-frame message rendering), mask + archive-v19-text-snow +
// couple-ai-card (read/mounted by parse-time inline code),
// chat-bubble-optin / chat-layout-details (visual, frozen),
// avatar-appearance / safe-area / inspect_account_guard (prepaint and
// account guard). life-memory needs no entry: type=module already defers.
const R21_DEFER_LEAF_SCRIPTS = [
  '../../wallet/js/wallet-ledger.js',
  '../../shared/js/phone/image-generation.js',
  '../../shared/js/phone/moments-chat-action.js',
  '../../shared/js/chat-tts.js',
  '../../shared/js/builtin-role-speech.js',
  '../../shared/js/local-role-speech.js',
  '../../shared/js/role-life-sync.js',
  '../../chat/chat/js/chat-fanwai.js',
  '../../shared/js/chat-fanwai-r21.js',
  '../../shared/js/chat-poke-r21.js',
  // Send-path policy/context namespaces (core-split audit above).
  '../../shared/js/phone/storage/media-repository.js',
  '../../shared/js/phone/chat-role-avatar-request.js',
  '../../shared/js/phone/r21-photo-turn.js',
  '../../shared/js/phone/couple-ai-invitation.js',
  '../../shared/js/phone/role-sticker-library.js',
  '../../shared/js/phone/ai-response-parser.js',
  '../../shared/js/phone/phone_api.js',
  '../../shared/js/phone/worldbook-trigger-policy.js',
  '../../shared/js/phone/phone_context.js',
  '../../shared/js/phone/chat-context-policy.js',
  '../../shared/js/phone/rp-default-protocol.js',
  '../../shared/js/phone/role-worldbook-bindings.js',
  '../../shared/js/phone/role-public-timeline.js',
  '../../shared/js/phone/chat-role-context.js',
  '../../shared/js/phone/memory_recall.js',
  '../../shared/js/phone/chat-message-policy.js',
  '../../shared/js/phone/chat-heart-policy.js',
  '../../shared/js/phone/group-chat-policy.js',
  '../../shared/js/group-governance.js',
  '../../shared/js/phone/chat-history-atomic.js',
  '../../shared/js/phone/phone_stream.js',
  '../../shared/js/phone/chat-service.js',
  '../../shared/js/chat-time-settings.js',
  '../../shared/js/chat-group-notification-prefs.js',
];
const R21_SYNC_GUARD_SCRIPT = '../../shared/js/sound-system.js';

function injectR21LeafDefer(html) {
  const scriptTags = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
  const srcOf = (tag) => tag.match(/\bsrc\s*=\s*(["'])([^"']*)\1/i)?.[2].split(/[?#]/)[0];
  const guard = scriptTags.filter((tag) => srcOf(tag) === R21_SYNC_GUARD_SCRIPT);
  if (guard.length !== 1 || /\b(?:defer|async)\b/i.test(guard[0])) {
    throw Error('Review r21 sync guard script: ' + R21_SYNC_GUARD_SCRIPT);
  }
  let output = html;
  for (const src of R21_DEFER_LEAF_SCRIPTS) {
    const tags = scriptTags.filter((tag) => srcOf(tag) === src);
    if (tags.length !== 1 || /\b(?:defer|async)\b/i.test(tags[0]) || /\btype\s*=/i.test(tags[0])) {
      throw Error('Review r21 defer leaf script: ' + src);
    }
    output = output.replace(tags[0], tags[0].replace(/^<script\b/i, '<script defer'));
  }
  return output;
}

// WebKit navigation budget: returning to the desktop re-executes every
// synchronous script before the first frame, and the site-navigation gate
// (coldBack/warmBack <= 500ms) fails on that common path for most apps.
// These three desktop scripts are not needed for the first frame or for
// tile interaction: role-life-sync is background account sync, chat-notifier
// paints unread badges/popups, call-mini-bar only mounts when a minimized
// call session exists. They are converted at build time to inert
// type="text/plain" tags (src kept, so the release stamper still stamps
// mao_rev and the SW core precache still includes them) and loaded in
// original order from an idle callback after parse. Semantics preserved:
// a live call session loads immediately instead of at idle, and
// role-life-sync gets an explicit resume() because its pageshow listener
// would otherwise miss the already-fired event. Locked list: the build
// fails if any entry is missing/duplicated/out of document order or gains
// unexpected attributes.
//
// Review remediation (PR #663): the three scripts have no interdependency
// (no cross-global reads; chat-notifier was async originally), so they are
// initiated in parallel in the same tick instead of chained on onload —
// a hung request must not block the call bar. async=false was rejected:
// its execution queue stays blocked behind a hung script even if the
// element is removed (verified in Chromium). With a live call session the
// call bar is initiated first. Each load has a 10s timeout that registers
// the failure (window.__maoIdleLoadFailed + console.warn) instead of
// failing silently; onerror (script definitively not executed) retries
// once, timeout does not retry because the original may still arrive.
// Idle start is bounded: whichever comes first, window load or a 4s cap
// from parse, then requestIdleCallback (timeout 2500ms) — a slow load
// event can no longer delay badges/proactive contact without bound.
const DESKTOP_IDLE_SCRIPTS = [
  ['shared/js/role-life-sync.js', 'life'],
  ['shared/js/chat-notifier.js', 'notifier'],
  ['shared/js/call-mini-bar.js', 'call'],
];
const DESKTOP_IDLE_LOADER = '<script>(function(){' +
  'var tags=Array.prototype.slice.call(document.querySelectorAll("script[data-mao-idle]"));' +
  'if(!tags.length)return;var done=false;' +
  'function mode(tag){return tag.getAttribute("data-mao-idle");}' +
  'function fail(tag,why){(window.__maoIdleLoadFailed=window.__maoIdleLoadFailed||[]).push(mode(tag));' +
  'if(window.console&&console.warn)console.warn("[mao-idle] "+mode(tag)+" "+why);}' +
  'function load(tag,attempt){var s=document.createElement("script");' +
  's.src=tag.getAttribute("src");s.async=true;var settled=false;' +
  'var timer=setTimeout(function(){if(settled)return;settled=true;fail(tag,"load timeout");},10000);' +
  's.onload=function(){clearTimeout(timer);' +
  'if(window.__maoIdleLoadFailed)window.__maoIdleLoadFailed=' +
  'window.__maoIdleLoadFailed.filter(function(m){return m!==mode(tag);});' +
  'if(mode(tag)==="life"&&window.MaoRoleLife&&window.MaoRoleLife.resume){' +
  'try{window.MaoRoleLife.resume();}catch(e){}}};' +
  's.onerror=function(){clearTimeout(timer);if(settled)return;settled=true;' +
  'if(attempt<1){load(tag,attempt+1);return;}fail(tag,"load error");};' +
  'document.head.appendChild(s);}' +
  'var urgent=tags.some(function(tag){if(mode(tag)!=="call")return false;' +
  'try{return !!localStorage.getItem("mao_call_session");}catch(e){return false;}});' +
  'function run(){if(done)return;done=true;' +
  'var ordered=urgent?tags.filter(function(t){return mode(t)==="call";})' +
  '.concat(tags.filter(function(t){return mode(t)!=="call";})):tags;' +
  'ordered.forEach(function(tag){load(tag,0);});}' +
  'if(urgent){run();return;}' +
  'function idle(){if(window.requestIdleCallback)requestIdleCallback(run,{timeout:2500});else setTimeout(run,1500);}' +
  'var started=false;function start(){if(started)return;started=true;idle();}' +
  'if(document.readyState==="complete")start();' +
  'else{window.addEventListener("load",start);setTimeout(start,4000);}' +
  '})();</script>';

function injectDesktopIdleScripts(html) {
  let output = html;
  let lastEnd = -1;
  let prevAt = -1;
  for (const [src, mode] of DESKTOP_IDLE_SCRIPTS) {
    const tags = [...output.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0])
      .filter((tag) => tag.match(/\bsrc\s*=\s*(["'])([^"']*)\1/i)?.[2].split(/[?#]/)[0] === src);
    if (tags.length !== 1 || /\btype\s*=/i.test(tags[0]) || /\bdefer\b/i.test(tags[0])) {
      throw Error('Review desktop idle script: ' + src);
    }
    // Document order must match the locked list order; otherwise the
    // loader insertion point (after the last tag) would be wrong.
    const docAt = html.indexOf(tags[0]);
    if (docAt <= prevAt) throw Error('Review desktop idle script order: ' + src);
    prevAt = docAt;
    const inert = tags[0]
      .replace(/\s+async(?=[\s>])/i, '')
      .replace(/^<script\b/i, '<script type="text/plain" data-mao-idle="' + mode + '"');
    const at = output.indexOf(tags[0]);
    output = output.slice(0, at) + inert + output.slice(at + tags[0].length);
    lastEnd = Math.max(lastEnd, at + inert.length);
  }
  const close = output.indexOf('</script>', lastEnd);
  if (close < 0) throw Error('Review desktop idle loader position');
  return output.slice(0, close + '</script>'.length) + DESKTOP_IDLE_LOADER +
    output.slice(close + '</script>'.length);
}

const MIN_EXTRACT_BYTES = 2048;
const LOCATION_DEPENDENT = /\bcurrentScript\b|\bdocument\.write\s*\(|\bimport\s*\(/;

// Inline CSS url() resolves against the document; the extracted sheet lives
// in assets/, so rewrite relative references to keep pointing at the same
// file. Absolute, protocol, data: and fragment URLs are untouched.
function rewriteCssUrls(css, pageDir) {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, quote, raw) => {
    const url = raw.trim();
    if (!url || /^(?:[a-z][a-z\d+.-]*:|\/\/|\/|#)/i.test(url)) return match;
    const suffixAt = url.search(/[?#]/);
    const pathname = suffixAt >= 0 ? url.slice(0, suffixAt) : url;
    const suffix = suffixAt >= 0 ? url.slice(suffixAt) : '';
    const target = path.posix.normalize(path.posix.join(pageDir, pathname));
    const rebased = path.posix.relative('assets', target);
    return 'url(' + quote + rebased + suffix + quote + ')';
  });
}

export function emitMobileEntries(root) {
  for (const [page, [name, marker]] of entries) {
    const file = path.join(root, page);
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf8');
    const pageDir = path.posix.dirname(page) === '.' ? '' : path.posix.dirname(page);
    const headEnd = html.search(/<\/head\s*>/i);

    const blocks = [...html.matchAll(/<!--[\s\S]*?-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi)]
      .filter(([, tag]) => tag)
      .map((match) => ({
        tag: match[1].toLowerCase(),
        attrs: match[2] || '',
        code: match[3],
        index: match.index,
        whole: match[0],
      }));

    const markerBlocks = blocks.filter((b) => b.tag === 'script' && b.attrs === '' && b.code.includes(marker));
    if (markerBlocks.length !== 1) throw Error('Review mobile script selection: ' + page);
    const markerBlock = markerBlocks[0];
    if (LOCATION_DEPENDENT.test(markerBlock.code)) throw Error('Location-dependent script: ' + page);

    const extractable = blocks.filter((b) => {
      if (b === markerBlock) return true;
      // Only bare or id-only blocks: anything else (type=module, JSON data
      // blocks, media-scoped styles) keeps its exact inline semantics. The
      // build-time CSS compat marker is allowed: the sheet was already
      // transpiled inline, so the external file needs no runtime patching.
      const attrs = b.attrs.replace(/\s*data-mao-css-compat\s*=\s*(["'])1\1/g, '');
      if (!/^\s*(id\s*=\s*(["'])[^"']*\2\s*)?$/.test(attrs)) return false;
      b.attrs = attrs;
      if (Buffer.byteLength(b.code, 'utf8') < MIN_EXTRACT_BYTES) return false;
      if (b.tag === 'script' && LOCATION_DEPENDENT.test(b.code)) return false;
      return true;
    });

    // Merge directly adjacent style blocks (whitespace only between them)
    // into one asset: identical cascade position, fewer requests and SW
    // cache lookups. A group may carry at most the first block's id; later
    // ids would be lost, so those blocks stay separate. Script blocks are
    // never merged: concatenation would change error isolation (a runtime
    // throw or duplicate declaration in one block would take down its
    // neighbours) and let a 'use strict' prologue leak across blocks.
    const groups = [];
    for (const block of extractable) {
      const prev = groups[groups.length - 1];
      const prevLast = prev && prev[prev.length - 1];
      const adjacent = block.tag === 'style' && prevLast && prevLast.tag === block.tag &&
        html.slice(prevLast.index + prevLast.whole.length, block.index).trim() === '' &&
        !block.attrs.trim();
      if (adjacent) prev.push(block);
      else groups.push([block]);
    }

    const preloads = [];
    let output = '';
    let cursor = 0;
    let seq = 0;
    for (const group of groups) {
      seq += 1;
      const block = group[0];
      const isMarker = group.includes(markerBlock);
      const ext = block.tag === 'script' ? 'js' : 'css';
      const assetName = isMarker ? `mao-entry-${name}.js` : `mao-entry-${name}-${seq}.${ext}`;
      const asset = 'assets/' + assetName;
      const url = path.posix.relative(pageDir || '.', asset);
      const idAttr = block.attrs.trim() ? ' ' + block.attrs.trim() : '';
      const replacement = block.tag === 'script'
        ? `<script${idAttr} src="${url}"></script>`
        : `<link${idAttr} rel="stylesheet" href="${url}">`;
      const separator = block.tag === 'script' ? '\n;\n' : '\n';
      const body = group.map((b) => block.tag === 'style' ? rewriteCssUrls(b.code, pageDir) : b.code).join(separator);
      fs.writeFileSync(path.join(root, asset), body);
      // The marker entry and head-position sheets gate first paint: preload
      // them at normal priority. Body-end blocks preload at low priority so
      // they warm the cache in parallel without stealing bandwidth from the
      // parser-blocking head scripts on weak networks.
      const inHead = headEnd >= 0 && block.index < headEnd;
      const priority = isMarker || inHead ? '' : ' fetchpriority="low"';
      preloads.push(`<link rel="preload" as="${block.tag === 'script' ? 'script' : 'style'}" href="${url}"${priority}>`);
      output += html.slice(cursor, block.index) + replacement;
      const last = group[group.length - 1];
      cursor = last.index + last.whole.length;
    }
    output += html.slice(cursor);
    if (page === 'chat/v21/r21.html') output = injectR21LeafDefer(output);
    if (page === 'index.html') output = injectDesktopIdleScripts(output);
    // Preloads go after the charset declaration, never before it: the HTML
    // spec only honours a charset declared within the first 1024 bytes, and
    // a page full of preload links would push it past that window (mojibake
    // risk whenever the serving layer omits charset from Content-Type).
    const charsetMeta = output.match(/<meta\b[^>]*\bcharset\s*=[^>]*>/i);
    const headTag = output.match(/<head\b[^>]*>/i);
    const insertAt = charsetMeta
      ? charsetMeta.index + charsetMeta[0].length
      : headTag ? headTag.index + headTag[0].length : 0;
    fs.writeFileSync(file, output.slice(0, insertAt) + preloads.join('') + output.slice(insertAt));
  }
}
