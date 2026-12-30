import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

// Start with modules that already have dedicated browser coverage. All other
// changes fall back to the standard release suite, without another workflow.
export const MODULE_TESTS = Object.freeze({
  library: ['reading-coreading-mobile.browser.mjs', 'library-storage.browser.mjs'],
  diary: ['diary-storage.browser.mjs'],
  music: ['music-mobile-browser.mjs', 'music-storage.browser.mjs'],
  travel: ['travel-storage.browser.mjs'],
  cafe: ['cafe-partner-decision.browser.mjs'],
  games: ['games-storage.browser.mjs', 'cooking-interaction.browser.mjs'],
  chat: ['chat-light-surfaces-browser.mjs', 'chat-reply-bubbles-browser.mjs', 'chat-avatar-manager-browser.mjs'],
  desktop: ['desktop-app-navigation.browser.mjs', 'desktop-icon-geometry.browser.mjs', 'desktop-personalization.browser.mjs'],
  companion: ['companion-calendar.browser.mjs'],
  couple: ['couple-growth.browser.mjs'],
  envelope: ['envelope-draft.browser.mjs'],
  encounter: ['encounter-browser.mjs'],
  'theme-studio': ['theme-studio-browser.mjs']
});
const safeSha = /^[0-9a-f]{40}$/;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore','pipe','pipe'], timeout: 60000 });

// Compare HTML after masking only plain visible text in a simple element.
// Raw-text elements, scripts, comments, attributes, nesting and event handlers
// must remain exactly unchanged. Inline CSS is accepted only if the CSS
// contains no changed resource-loading/executable constructs or interaction-critical CSS.
function cssResources(css) {
  return (css.match(/url\s*\([^)]*\)|@import[^;]*;|@font-face\s*\{[^}]*\}|(?:expression|behavior|-moz-binding)\s*[:(][^;}]*|javascript\s*:/gi) || []).join('\n');
}
const CSS_BEHAVIOR_PROPERTIES = new Set([
  'all', 'pointer-events', 'touch-action', 'user-select', '-webkit-user-select',
  'cursor', 'display', 'visibility', 'position', 'z-index',
  'overflow', 'overflow-x', 'overflow-y', 'overscroll-behavior',
  'overscroll-behavior-x', 'overscroll-behavior-y', 'scroll-behavior',
  'scroll-snap-type', 'scroll-snap-align', 'scrollbar-width', 'scrollbar-gutter', 'inset', 'inset-block',
  'inset-inline', 'inset-block-start', 'inset-block-end', 'inset-inline-start', 'inset-inline-end',
  'top', 'right', 'bottom', 'left', 'transform', 'translate', 'rotate', 'scale', 'transform-origin',
  'clip', 'clip-path', 'mask', 'mask-image', 'content', 'opacity',
  'animation', 'animation-name', 'animation-duration', 'animation-delay',
  'animation-play-state', 'transition', 'transition-property',
  'transition-duration', 'transition-delay', 'contain', 'isolation',
  'will-change'
]);
// Position-only CSS (moving a button/element) is presentation for the risk
// lanes below, provided the module hit/geometry test also runs. It stays
// behavior for the original presentation lane, which is unchanged.
const CSS_POSITION_PROPERTIES = new Set([
  'position', 'inset', 'inset-block', 'inset-inline',
  'inset-block-start', 'inset-block-end', 'inset-inline-start', 'inset-inline-end',
  'top', 'right', 'bottom', 'left', 'transform', 'translate', 'rotate', 'scale',
  'transform-origin'
]);
// Every declaration that can move or resize a hit target. A change to any of
// these (or to a custom property they reference, transitively) must run the
// module hit/geometry test, in express and normal alike.
const CSS_GEOMETRY_PROPERTIES = new Set([
  ...CSS_POSITION_PROPERTIES,
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'margin-block', 'margin-inline', 'margin-block-start', 'margin-block-end',
  'margin-inline-start', 'margin-inline-end',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'padding-block', 'padding-inline', 'padding-block-start', 'padding-block-end',
  'padding-inline-start', 'padding-inline-end',
  'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
  'inline-size', 'block-size', 'min-inline-size', 'min-block-size',
  'max-inline-size', 'max-block-size', 'aspect-ratio', 'box-sizing', 'zoom',
  'flex', 'flex-basis', 'flex-grow', 'flex-shrink', 'order',
  'align-self', 'justify-self', 'place-self', 'gap', 'row-gap', 'column-gap',
  'grid-area', 'grid-column', 'grid-column-start', 'grid-column-end',
  'grid-row', 'grid-row-start', 'grid-row-end', 'float', 'clear', 'vertical-align',
  // Container layout: alignment/distribution/direction moves every child
  // hit target even when no child declaration changes.
  'justify-content', 'align-items', 'align-content', 'justify-items',
  'place-items', 'place-content', 'flex-direction', 'flex-wrap', 'flex-flow',
  'grid-template', 'grid-template-columns', 'grid-template-rows',
  'grid-template-areas', 'grid-auto-flow', 'grid-auto-columns',
  'grid-auto-rows', 'direction', 'writing-mode', 'text-align',
  // Text/box metrics resize hit targets too.
  'font-size', 'font', 'line-height', 'letter-spacing', 'word-spacing',
  'border', 'border-width', 'border-top', 'border-right', 'border-bottom',
  'border-left', 'border-block', 'border-inline', 'outline', 'outline-width',
  'grid', '-webkit-transform', 'white-space', 'text-indent',
  'content-visibility', 'contain-intrinsic-size',
  // Interaction-killing declarations must run the hit test in normal too.
  'display', 'visibility', 'pointer-events', 'opacity', 'z-index',
  'clip', 'clip-path', 'all', 'overflow', 'overflow-x', 'overflow-y',
  'touch-action', 'user-select', '-webkit-user-select', 'cursor', 'mask',
  'mask-image', 'content', 'position'
]);
function cssDeclarations(css) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const declarations = [];
  for (const [, selector, body] of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const part of body.split(';')) {
      const colon = part.indexOf(':');
      if (colon < 1) continue;
      declarations.push({
        selector: selector.trim().replace(/\s+/g, ' '),
        property: part.slice(0, colon).trim().toLowerCase(),
        value: part.slice(colon + 1).trim().replace(/\s+/g, ' ')
      });
    }
  }
  return declarations;
}
const CSS_PAINT_ONLY_PROPERTIES = new Set([
  'color', 'background-color', 'border-color', 'border-top-color',
  'border-right-color', 'border-bottom-color', 'border-left-color',
  'outline-color', 'text-decoration-color', 'caret-color', 'accent-color',
  'box-shadow', 'text-shadow', '-webkit-text-fill-color', 'fill', 'stroke',
  'stop-color', 'flood-color', 'lighting-color', 'scrollbar-color'
]);
function cssGeometrySignature(css) {
  const declarations = cssDeclarations(css);
  // Principle, not enumeration: every declaration except a narrow paint-only
  // whitelist can move/resize/kill a hit target (known or future property),
  // so it runs the hit test. Unknown properties fail toward testing.
  const geometry = declarations.filter(d => !CSS_PAINT_ONLY_PROPERTIES.has(d.property));
  // Custom properties feeding geometry, followed transitively through other
  // custom-property definitions (var(--a) where --a: var(--b)).
  const referenced = new Set();
  const queue = geometry.map(d => d.value);
  while (queue.length) {
    for (const match of queue.pop().matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
      if (referenced.has(match[1])) continue;
      referenced.add(match[1]);
      for (const d of declarations)
        if (d.property === match[1].toLowerCase()) queue.push(d.value);
    }
  }
  const variables = declarations.filter(d => referenced.has(d.property) ||
    [...referenced].some(name => name.toLowerCase() === d.property));
  const line = d => d.selector + '{' + d.property + ':' + d.value + '}';
  const conditional = [...css.matchAll(/@(media|supports|container|layer|scope|starting-style)\b[^{}]*\{/gi)]
    .map(m => m[0].replace(/\s+/g, ' ').trim());
  return JSON.stringify({ geometry: geometry.map(line), variables: variables.map(line), conditional });
}
function cssGeometryChanged(path, before, after) {
  const extract = source => path.endsWith('.css') ? source : [
    ...[...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(m => m[1]),
    // Inline style attributes move hit targets too.
    ...[...source.matchAll(/\bstyle\s*=\s*"([^"]*)"|\bstyle\s*=\s*'([^']*)'/gi)]
      .map(m => '[inline]{' + (m[1] ?? m[2]) + '}')
  ].join('\n');
  return cssGeometrySignature(extract(before)) !== cssGeometrySignature(extract(after));
}
function cssBehaviorSignature(css, allowPosition = false) {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => {
    const declarations = body.split(';').map(value => value.trim()).filter(Boolean);
    return { selector: selector.trim(), declarations };
  });
  const behaviorRules = [];
  const referencedVariables = new Set();
  for (const rule of rules) {
    const sensitive = rule.declarations.filter(declaration => {
      const colon = declaration.indexOf(':');
      if (colon < 1) return false;
      const property = declaration.slice(0, colon).trim().toLowerCase();
      if (!CSS_BEHAVIOR_PROPERTIES.has(property)) return false;
      if (allowPosition && CSS_POSITION_PROPERTIES.has(property)) return false;
      const value = declaration.slice(colon + 1);
      for (const match of value.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
        referencedVariables.add(match[1]);
      }
      return true;
    });
    if (sensitive.length) behaviorRules.push(rule.selector + '{' + sensitive.join(';') + '}');
  }
  const variableRules = [];
  for (const rule of rules) {
    for (const declaration of rule.declarations) {
      const colon = declaration.indexOf(':');
      if (colon < 1) continue;
      const property = declaration.slice(0, colon).trim();
      if (referencedVariables.has(property)) {
        variableRules.push(rule.selector + '{' + declaration + '}');
      }
    }
  }
  const conditionalRules = [...source.matchAll(/@(media|supports|container|layer|scope|starting-style|keyframes|property)\b[^{}]*\{/gi)]
    .map(match => match[0].replace(/\s+/g, ' ').trim());
  return JSON.stringify({ behaviorRules, variableRules, conditionalRules });
}
function cssCompatible(before, after, allowPosition = false) {
  return cssResources(before) === cssResources(after) &&
    cssBehaviorSignature(before, allowPosition) === cssBehaviorSignature(after, allowPosition) &&
    !/[\\\u0000]/.test(after.replace(/\/\*[\s\S]*?\*\//g, ''));
}
function htmlShape(html) {
  const raw = [];
  // Keep executable and special raw text sections byte-for-byte. Preserve
  // opening/closing tags for the stylesheet and compare its contents separately.
  const protectedHtml = html.replace(/<!--[\s\S]*?-->|<(script|style|textarea|title|pre|template|noscript|svg|xmp|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, block => {
    const index = raw.length;
    raw.push(block);
    return '\u0000' + index + '\u0000';
  });
  // Unclosed or ambiguous special elements are never eligible.
  if (/<(?:script|style|textarea|title|pre|template|noscript|svg|xmp|iframe|object)\b|<!--/i.test(protectedHtml)) return null;
  if (html.includes('\u0000')) return null;
  const shape = protectedHtml.replace(/(<(h[1-6]|p|span|small|label|button|div|strong|em)\b[^<>]*>)([^<>&\u0000`{}]*)(<\/\2\s*>)/gi,
    (_, open, tag, content, close) => open + '\u0000TEXT\u0000' + close);
  return { shape, raw };
}
function htmlCompatible(before, after, allowPosition = false) {
  const a = htmlShape(before), b = htmlShape(after);
  if (!a || !b || a.shape !== b.shape || a.raw.length !== b.raw.length) return false;
  return a.raw.every((old, i) => {
    if (old === b.raw[i]) return true;
    const x = old.match(/^(<style\b[^>]*>)([\s\S]*)(<\/style\s*>)$/i);
    const y = b.raw[i].match(/^(<style\b[^>]*>)([\s\S]*)(<\/style\s*>)$/i);
    return !!(x && y && x[1] === y[1] && x[3] === y[3] && cssCompatible(x[2], y[2], allowPosition));
  });
}
export function classifyPresentationChanges(changes) {
  const full = { mode: 'standard', tests: [] };
  if (!Array.isArray(changes) || !changes.length || changes.length > 12) return full;
  const modules = new Set();
  const selectedTests = new Set();
  for (const { status, path, before, after } of changes) {
    if (status !== 'M' || typeof path !== 'string' || typeof before !== 'string' ||
        typeof after !== 'string' || !/^[a-zA-Z0-9/_-]+\.(css|html)$/.test(path)) return full;
    if (/(?:^|[/_.-])(?:shared|global|common|runtime|fonts?|auth|account|storage|worker|router|wallet|payment|admin)(?:[/_.-]|$)/i.test(path)) return full;
    const module = path.split('/')[0];
    const moduleTests = MODULE_TESTS[module];
    if (!Array.isArray(moduleTests)) return full;
    if (path.endsWith('.html') ? !htmlCompatible(before, after) : !cssCompatible(before, after)) return full;
    modules.add(module);
    for (const file of moduleTests) selectedTests.add(file);
    // Keep the fast lane bounded. Large batches or too many independent
    // modules use the standard plan rather than silently under-testing.
    if (modules.size > 4 || selectedTests.size > 12) return full;
  }
  return { mode: 'presentation', tests: [...selectedTests] };
}

// --- Risk lanes (express / normal / core) ---------------------------------
// Three-lane triage for the common modules only. This layer never replaces
// the existing presentation/module/standard plans: getReleasePlan consults
// it only inside the already-trusted scope, core falls back to the full
// standard suite (all 51 gates, unchanged), and anything unknown, unmapped,
// added/deleted/renamed, oversized or carrying a storage/network/identity
// signal fails closed to core. Express reuses the strict html/css
// compatibility checks above (scripts, handlers, markup, resources and
// interaction-killing CSS can never be express); the only widening is
// position-only CSS, which must also run the module hit/geometry test and
// is never, by itself, core. Normal is module-scoped logic plus one smoke
// test per dependency module.
export const COMMON_MODULES = Object.freeze([
  { id:'single-chat', label:'单聊', match:/^chat\/(v21\/r21\.html|chat\/chat-detail\.html)$/,
    deps:['group-chat','conv-settings'],
    tests:['chat-light-surfaces-browser.mjs','chat-reply-bubbles-browser.mjs','chat-core-send-recovery.browser.mjs'],
    hitTest:'chat-composer-button-boundary.browser.mjs' },
  { id:'group-chat', label:'群聊', match:/^chat\/chat\/group-play\.html$/,
    deps:['single-chat'],
    tests:['chat-group-context.browser.mjs','chat-group-generation.browser.mjs','group-settings-runtime.browser.test.mjs'],
    hitTest:'chat-composer-button-boundary.browser.mjs' },
  { id:'chat-home', label:'聊天首页', match:/^chat\/(v21\/home\.html|chat\/chat\.html)$/,
    deps:['single-chat','contacts'],
    tests:['chat-home-workbench-detail.browser.mjs','chat-entry-bootstrap.browser.mjs'],
    hitTest:'home-indicator-hit-area.test.mjs' },
  { id:'conv-settings', label:'对话设置', match:/^chat\/chat\/chat-settings\.html$/,
    deps:['single-chat'],
    tests:['chat-r21-settings.browser.mjs','r8-chat-settings-persona.browser.test.mjs'],
    hitTest:'chat-r21-settings.browser.mjs' },
  { id:'contacts', label:'通讯录', match:/^chat\/contacts\/contacts\.html$/,
    deps:['chat-home'],
    tests:['r6-contacts-pinyin.browser.test.mjs'],
    hitTest:'r6-contacts-pinyin.browser.test.mjs' },
  { id:'moments', label:'朋友圈', match:/^chat\/moments\/(moments|my-moments)\.html$/,
    deps:['contacts'],
    tests:['moments-publication.browser.mjs','r6-moments.browser.test.mjs','moments-nine-grid.browser.mjs'],
    hitTest:'moments-nine-grid.browser.mjs' },
  { id:'desktop', label:'桌面', match:/^desktop\/(widgets\.html|widgets-workbench\.css)$/,
    deps:[],
    tests:['desktop-app-navigation.browser.mjs','desktop-icon-geometry.browser.mjs','desktop-personalization.browser.mjs'],
    hitTest:'desktop-icon-geometry.browser.mjs' },
  { id:'desktop-settings', label:'桌面/外观设置',
    match:/^settings\/(appearance|font-settings|icon-settings|sound-settings)\.html$/,
    deps:['desktop'],
    tests:['ios-settings-landing.browser.mjs','settings-appearance-save-integrity.browser.mjs'],
    hitTest:'ios-settings-landing.browser.mjs' },
]);
export const RISK_BUDGET_MIN = Object.freeze({ express:[1,3], normal:[3,5], core:[8,15] });
// Core by dependency fan-out, whatever the diff size. Release/build/test
// infrastructure is core too: a change to the gate itself never fast-lanes.
const CORE_PATH = /^(shared\/|sw\.js$|worker|account\/|admin\/|wallet\/|index\.html$|vite\.config|package(-lock)?\.json$|\.github\/|scripts\/|tests\/|settings\/(backup|cloud-push|mcp|image-generation|storage-diagnostic)|settings\/js\/|chat\/contacts\/(real-|scan-friend|friend-qr))/;
// Storage / network / identity / code-loading signals inside a common module.
// CSS loaded by core pages is core by fan-out even when it sits in a common
// module directory: desktop/css/styles.css is loaded by the index.html shell,
// settings/css/* by the backup/cloud-push core pages. Veto, never fast-lane.
const CORE_REFERENCED_CSS = /^(?:desktop|settings)\/css\//;
// Storage / network / identity / code-loading signals inside a common module,
// including relative script/link loading, inline handlers, programmatic
// navigation and concatenated/escaped storage names ('local'+'Storage',
// window[...], ['local','Storage'].join, `local${'Storage'}`, \x.. escapes).
const CORE_SIGNAL = /localStorage|sessionStorage|indexedDB|\bIDB\b|\b(?:setItem|getItem|removeItem)\b|navigator\.storage|openDatabase|fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|postMessage|BroadcastChannel|MessageChannel|serviceWorker|caches\.|crypto\.|Authorization|api[_-]?key|password|token|migration|schema|storageKey|accountId|ownerId|document\.cookie|\beval\s*\(|new\s+Function|import\s*\(|new\s+Worker|location\s*(?:\.\w+)?\s*=|location\.(?:assign|replace|reload)\s*\(|history\.(?:pushState|replaceState)\s*\(|window\.open\s*\(|innerHTML|outerHTML|insertAdjacentHTML|document\.write|<(?:iframe|object|embed|form|base)\b|<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=|<meta\b[^>]*http-equiv\s*=\s*["']?refresh|createElement\s*\(\s*['"]script|\.src\s*=|\bon[a-z]+\s*=|\.on[a-z]+\s*=|setAttribute\s*\(\s*['"]on|(?:href|src|action)\s*=\s*["']https?:|['"`](?:local|session|indexed|Storage|setItem|getItem|removeItem|DB)['"`]\s*[+,]|\+\s*['"`](?:Storage|Item|DB|local|session)\b|\b(?:window|globalThis|self|document)\s*\[|\[\s*['"`][^'"`]{0,40}['"`]\s*\+|(?:local|session)\s*\$\{|\$\{[^}]*\}\s*(?:Storage|Item)\b|String\.fromCharCode|\batob\s*\(|\bbtoa\s*\(|\b\w*(?:save|load|persist|store|sync|upload|download|auth|session|cookie|cache|backup|restore|migrat|delete|remove|clear|write|read|fetch|request|api)\w*\s*(?:\?\.)?\s*\(|Reflect\.(?:get|apply|construct)\s*\(|['"`][a-z0-9_-]*(?:_history|history_|storage|_key\b|api\/)[^'"`]*['"`]|\[\s*['"`][^'"`]{1,16}['"`](?:\s*,\s*['"`][^'"`]{1,16}['"`]){2,}\s*\]\s*\.\s*join\s*\(|(?:loc|al|stor|index|sess)\$\{|\$\{[^}]*\}\s*(?:alStorage|Storage|Item)\b|\\(?:x[0-9a-f]{2}|u[0-9a-f]{4})/i;

// Multiset diff: an added/removed duplicate copy of an existing line is a
// change (a Set diff would hide a second localStorage line, for example).
function changedLines(before, after) {
  const counts = new Map();
  for (const line of before.split('\n')) counts.set(line, (counts.get(line) || 0) + 1);
  const changed = [];
  for (const line of after.split('\n')) {
    const left = counts.get(line) || 0;
    if (left) counts.set(line, left - 1); else changed.push(line);
  }
  for (const [line, left] of counts) for (let i = 0; i < left; i++) changed.push(line);
  return changed;
}
// Sequence check: tag each occurrence, then compare the relative order of the
// lines present on both sides. Any reorder (pure, or mixed with an edit) can
// change script execution or CSS cascade order, so it fails closed to core.
function sequenceReordered(before, after) {
  const tag = source => {
    const seen = new Map();
    return source.split('\n').map(line => {
      const k = seen.get(line) || 0;
      seen.set(line, k + 1);
      return line + '\u0000' + k;
    });
  };
  const a = tag(before), b = tag(after);
  const inB = new Set(b), inA = new Set(a);
  const commonA = a.filter(t => inB.has(t)), commonB = b.filter(t => inA.has(t));
  return commonA.length !== commonB.length ||
    commonA.some((t, i) => t !== commonB[i]);
}
// Noun-compound storage helpers (draftStorage, chatHistory, messageArchive,
// localDb, chat_history, draftstorage) carry no storage verb, so the verb
// pattern above misses them, optional-chain calls (saveDraft?.(),
// store?.put()) slip past a plain call pattern, and a changed argument line
// inside a multi-line call (saveDraft(\n draftId,\n value)) contains no
// signal at all. Fail closed on all three: a compound storage identifier in
// code context is core wherever it appears (call, optional chain, member
// access, callback reference, definition), and a changed line inherits the
// signal of its enclosing call/scope header, its function/control parameter
// list, or of the statement it continues. Code context is only a script
// element, an inline event-handler / srcdoc / javascript: attribute value,
// or a .js file: copy, CSS selectors and CSS content that merely mention a
// helper name are not code and stay express/normal eligible. Markup that
// loads or executes code (script/link/iframe/form tags, handler attribute
// names, javascript: URLs) is vetoed wherever it appears in a hunk.
const MARKUP_SIGNAL = /<(?:iframe|object|embed|form|base)\b|<script\b[^>]*\bsrc\s*=|<link\b[^>]*\bhref\s*=|<meta\b[^>]*http-equiv\s*=\s*["']?refresh|\bon[a-z]+\s*=|(?:href|src|action|formaction)\s*=\s*["']?\s*(?:https?:|javascript:|data:text\/html)|url\s*\(\s*["']?\s*javascript:/i;
const STORAGE_SEGMENTS = new Set(('storage store history archive repository ' +
  'database db vault cache cookie session backup journal ledger ' +
  'snapshot persistence keystore datastore localstorage sessionstorage ' +
  'indexeddb idb kv dao draft memory offline prefs preferences save load ' +
  'persist sync upload download restore migrate migration delete remove ' +
  'clear write read fetch request auth login logout api token account ' +
  'owner credential password autosave saved loaded stored cached persisted ' +
  'synced uploaded downloaded deleted removed cleared written').split(' '));
// Weak roots are storage only in compound: data/state with anything
// (chatData, appState, dataEngine, stateManager), two weak roots together
// (mediaLibrary, fileManager), or a weak suffix (messageLog, chatRecords,
// userProfile). A lone weak root (data, state, log, engine) is not a signal,
// and neither is a weak prefix on an ordinary noun (logLevel, recordCount,
// fileName, boxShadow).
const WEAK_SEGMENTS = new Set(('data state record log queue box file media ' +
  'config profile setting settings registry collection library engine ' +
  'client repo manager helper service provider controller center centre ' +
  'hub layer access core system module keeper guard bucket stash locker ' +
  'drawer shelf container pool').split(' '));
const WEAK_SUFFIXES = new Set(('record log queue box file registry ' +
  'collection library profile config settings bucket stash locker').split(' '));
const STORAGE_SUBSTRINGS = ['storage', 'storages', 'history', 'histories',
  'archive', 'archives', 'repository', 'repositories', 'database',
  'databases', 'vault', 'vaults', 'cache', 'caches', 'cookie', 'cookies',
  'session', 'sessions', 'backup', 'backups', 'journal', 'journals',
  'ledger', 'ledgers', 'snapshot', 'snapshots', 'datastore', 'datastores',
  'keystore', 'keystores', 'persist', 'credential', 'credentials',
  'autosave', 'offline'];
function identifierSegments(id) {
  return id.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/).filter(Boolean)
    .map(s => s.toLowerCase().replace(/\d+$/, ''));
}
// Plural normalization: histories->history, repositories->repository,
// cookies->cookie, caches->cache, drafts->draft, records->record.
function segmentForms(segment) {
  return [segment, segment.replace(/s$/, ''), segment.replace(/es$/, ''),
    segment.replace(/ies$/, 'y')];
}
function storageIdentifier(id, following, singleOk) {
  const segments = identifierSegments(id);
  const lower = id.toLowerCase();
  const strong = segments.some(s =>
    segmentForms(s).some(form => STORAGE_SEGMENTS.has(form)));
  const substring = STORAGE_SUBSTRINGS.some(s => lower.includes(s));
  const weak = segments.filter(s =>
    segmentForms(s).some(form => WEAK_SEGMENTS.has(form)));
  const dataState = segments.some(s => s === 'data' || s === 'state');
  const weakSuffix = segments.length > 1 && segmentForms(segments.at(-1))
    .some(form => WEAK_SUFFIXES.has(form));
  // Lowercase concatenated weak compounds (chatdata, appstate, datamanager,
  // messagelog) have no camel/snake boundary to segment on. The suffix
  // forms exclude candidate/update (end in -date, not -data) and a stoplist
  // excludes catalog/dialog (end in -log by spelling only).
  const lowerWeak = !['catalog', 'dialog', 'analog', 'analogue'].includes(lower) &&
    (/^(?:data|state)(?:manager|helper|service|layer|access|hub|engine|client|repo|box|center|centre|core|system|module|provider|controller|keeper|log|record|queue|file|registry|collection|library|pool|bucket|stash|locker|set|base)$/.test(lower) ||
     /^[a-z]{2,}(?:data|state|records?|log|queue)$/.test(lower));
  if (segments.length > 1 &&
      (strong || substring || dataState || weak.length >= 2 || weakSuffix))
    return true;
  if (substring && id.length > 6 &&
      STORAGE_SUBSTRINGS.some(s => id.length > s.length && lower.includes(s)))
    return true;
  if (lowerWeak && id.length > 6) return true;
  if (!strong && !substring) return false;
  // A lone storage noun/verb counts only in call/member position
  // (storage(), draft.title, db?.put), not as a plain variable name.
  return singleOk || /^\s*(?:\(|\?\.|\.)/.test(following);
}
function hasStorageIdentifier(text, singleOk = false) {
  for (const m of text.matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/g))
    if (storageIdentifier(m[0],
        text.slice(m.index + m[0].length, m.index + m[0].length + 8), singleOk))
      return true;
  return false;
}
// Call/member use of a storage helper. Only ever consulted inside code
// context (script/handler/.js), never on copy or CSS.
function hasStorageCall(text) {
  for (const m of text.matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/g)) {
    const following = text.slice(m.index + m[0].length, m.index + m[0].length + 8);
    if (/^\s*(?:\(|\?\.|\.)/.test(following) &&
        storageIdentifier(m[0], following, false)) return true;
  }
  return false;
}
// Scan script text before the changed hunk, tracking the enclosing
// paren/bracket/brace stack with the header text that opened each level
// (callee chain, function/method/class/object header, condition). Strings,
// comments, template literals and regex literals are skipped so braces in
// them cannot forge or hide a scope. A segment is the current statement
// text: it survives split lines, parameter lists containing destructuring
// or default objects (function saveDraft({id}) { ... }), for-headers with
// semicolons, else/catch/finally/while continuations and member chains
// after a closing brace, and it resets at statement boundaries including
// ASI newlines after a complete statement.
function enclosingContext(prefix) {
  const stack = [], templates = [];
  let segStart = 0, i = 0, lastSignificant = '';
  const skipTemplate = () => {
    while (i < prefix.length) {
      if (prefix[i] === '\\') { i += 2; continue; }
      if (prefix[i] === '`') { i++; lastSignificant = '`'; return; }
      if (prefix[i] === '$' && prefix[i + 1] === '{') {
        templates.push(0); i += 2; return;
      }
      i++;
    }
  };
  const nextWord = from => {
    let j = from;
    while (j < prefix.length && /\s/.test(prefix[j])) j++;
    const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(prefix.slice(j));
    return { at: j, word: m ? m[0] : '', ch: prefix[j] || '' };
  };
  while (i < prefix.length) {
    const ch = prefix[i], next = prefix[i + 1] || '';
    if (ch === '\n') {
      // ASI: a complete statement followed by a new statement on the next
      // line starts a fresh segment, so saveDraft(x)\nrender(\n arg) does
      // not taint render. Continuations (leading ./operator on the next
      // line, instanceof/in/of/else/catch/finally/while) keep the segment.
      const top = stack.at(-1);
      if ((!top || top.ch === '{') &&
          /[)\]}x\/`'"]/.test(lastSignificant)) {
        const { at, word } = nextWord(i + 1);
        if (word && !['instanceof', 'in', 'of', 'else', 'catch', 'finally',
            'while'].includes(word)) segStart = at;
      }
      i++; continue;
    }
    if (ch === '/' && next === '/') {
      i = prefix.indexOf('\n', i); if (i < 0) break; continue;
    }
    if (ch === '/' && next === '*') {
      const end = prefix.indexOf('*/', i + 2);
      i = end < 0 ? prefix.length : end + 2; continue;
    }
    if (ch === "'" || ch === '"') {
      i++;
      while (i < prefix.length && prefix[i] !== ch && prefix[i] !== '\n') {
        if (prefix[i] === '\\') i++;
        i++;
      }
      i++; lastSignificant = ch; continue;
    }
    if (ch === '`') { i++; skipTemplate(); continue; }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < prefix.length && /[A-Za-z0-9_$]/.test(prefix[j])) j++;
      const word = prefix.slice(i, j);
      // Keywords after which a regex literal may follow (throw /}/,
      // x instanceof /}/, export default /}/): the regex braces must not
      // close the enclosing scope in this scan.
      lastSignificant = ['return', 'typeof', 'case', 'delete', 'void', 'in',
        'of', 'new', 'yield', 'await', 'do', 'else', 'throw', 'instanceof',
        'default', 'extends'].includes(word) ? '' : 'x';
      i = j; continue;
    }
    if (ch === '/' && next !== '=' &&
        !/[A-Za-z0-9_$)\]}'"`]/.test(lastSignificant)) {
      let j = i + 1, inClass = false, ok = false;
      while (j < prefix.length && prefix[j] !== '\n') {
        const c = prefix[j];
        if (c === '\\') { j += 2; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) { ok = true; break; }
        j++;
      }
      if (ok) {
        i = j + 1;
        while (i < prefix.length && /[a-z]/i.test(prefix[i])) i++;
        lastSignificant = '/'; continue;
      }
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      if (ch === '{' && templates.length) templates[templates.length - 1]++;
      stack.push({ ch, header: prefix.slice(segStart, i), open: i, segStart });
      if (ch === '{') segStart = i + 1;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (ch === '}' && templates.length &&
          templates[templates.length - 1] === 0) {
        templates.pop(); i++; skipTemplate(); continue;
      }
      if (ch === '}' && templates.length) templates[templates.length - 1]--;
      const open = ch === ')' ? '(' : ch === ']' ? '[' : '{';
      let entry = null;
      for (let k = stack.length - 1; k >= 0; k--)
        if (stack[k].ch === open) { entry = stack[k]; stack.length = k; break; }
      if (ch === '}' && entry) {
        const parent = stack.at(-1);
        const { word, ch: after } = nextWord(i + 1);
        if (parent && (parent.ch === '(' || parent.ch === '[')) {
          // Destructuring / default object / object argument inside a
          // parameter or argument list: the outer statement (function
          // name and parameters included) continues after it.
          segStart = entry.segStart;
        } else if (['else', 'catch', 'finally', 'while'].includes(word) ||
            after === '.' || after === '(' || after === '[') {
          // else/catch/finally/do-while bodies and member/call chains on
          // an object literal inherit the statement that opened the block.
          segStart = entry.segStart;
        } else segStart = i + 1;
      }
    } else if (ch === ';') {
      // Semicolons inside a for-header or argument list are not statement
      // boundaries; the header keeps its full condition/initializer.
      const top = stack.at(-1);
      if (!top || top.ch === '{') segStart = i + 1;
    }
    if (!/\s/.test(ch)) lastSignificant = ch;
    i++;
  }
  return { stack, segment: prefix.slice(segStart) };
}
// Index of the bracket matching source[open], skipping strings, comments,
// template literals and regex literals the same way enclosingContext does.
function matchingClose(source, open) {
  const pairs = { '(': ')', '[': ']', '{': '}' };
  const stack = [source[open]], templates = [];
  let i = open + 1, lastSignificant = source[open];
  const skipTemplate = () => {
    while (i < source.length) {
      if (source[i] === '\\') { i += 2; continue; }
      if (source[i] === '`') { i++; lastSignificant = '`'; return; }
      if (source[i] === '$' && source[i + 1] === '{') {
        templates.push(0); i += 2; return;
      }
      i++;
    }
  };
  while (i < source.length) {
    const ch = source[i], next = source[i + 1] || '';
    if (ch === '/' && next === '/') {
      i = source.indexOf('\n', i); if (i < 0) break; continue;
    }
    if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end < 0 ? source.length : end + 2; continue;
    }
    if (ch === "'" || ch === '"') {
      i++;
      while (i < source.length && source[i] !== ch && source[i] !== '\n') {
        if (source[i] === '\\') i++;
        i++;
      }
      i++; lastSignificant = ch; continue;
    }
    if (ch === '`') { i++; skipTemplate(); continue; }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < source.length && /[A-Za-z0-9_$]/.test(source[j])) j++;
      lastSignificant = ['return', 'typeof', 'case', 'delete', 'void', 'in',
        'of', 'new', 'yield', 'await', 'do', 'else', 'throw', 'instanceof',
        'default', 'extends'].includes(source.slice(i, j)) ? '' : 'x';
      i = j; continue;
    }
    if (ch === '/' && next !== '=' &&
        !/[A-Za-z0-9_$)\]}'"`]/.test(lastSignificant)) {
      let j = i + 1, inClass = false, ok = false;
      while (j < source.length && source[j] !== '\n') {
        const c = source[j];
        if (c === '\\') { j += 2; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) { ok = true; break; }
        j++;
      }
      if (ok) {
        i = j + 1;
        while (i < source.length && /[a-z]/i.test(source[i])) i++;
        lastSignificant = '/'; continue;
      }
    }
    if (pairs[ch]) {
      if (ch === '{' && templates.length) templates[templates.length - 1]++;
      stack.push(ch);
    } else if (ch === ')' || ch === ']' || ch === '}') {
      if (ch === '}' && templates.length &&
          templates[templates.length - 1] === 0) {
        templates.pop(); i++; skipTemplate(); continue;
      }
      if (ch === '}' && templates.length) templates[templates.length - 1]--;
      if (pairs[stack.at(-1)] === ch) {
        stack.pop();
        if (!stack.length) return i;
      }
    }
    if (!/\s/.test(ch)) lastSignificant = ch;
    i++;
  }
  return -1;
}
function headerSignal({ stack, segment }, changedText, script, relFrom) {
  // do { ... } while (draftStorage): the condition follows the body, so a
  // body hunk inherits it from after the closing brace.
  if (typeof script === 'string')
    for (const entry of stack) {
      if (entry.ch !== '{') continue;
      const close = matchingClose(script, entry.open);
      if (close < 0) continue;
      const after = /^\s*while\s*\(/.exec(script.slice(close + 1));
      if (!after) continue;
      const condOpen = close + 1 + after[0].length - 1;
      const condClose = matchingClose(script, condOpen);
      const condition = script.slice(condOpen + 1,
        condClose < 0 ? script.length : condClose);
      if (CORE_SIGNAL.test(condition) ||
          hasStorageIdentifier(condition, true)) return true;
    }
  for (const entry of stack) {
    const { ch, header } = entry;
    // Restore the opening paren so call patterns (fetch(, eval() match.
    if (CORE_SIGNAL.test(ch === '(' ? header + '(' : header)) return true;
    // Scope/object/array headers: even a lone storage noun taints the body
    // (const store = { put() {...} }, if (draft) {...}). Call headers keep
    // the call/member rule so render(history, changedArg) stays normal.
    if (hasStorageIdentifier(ch === '(' ? header + '(' : header, ch !== '('))
      return true;
    if (ch !== '(' || typeof script !== 'string') continue;
    // Parameter/condition inheritance: a changed parameter or condition
    // operand inherits the rest of its own list when the parens belong to
    // a function/method/arrow definition or a control header
    // (function render(\n draftStorage,\n changed) {}, if (draftStorage &&
    // changed) {}). A plain call's sibling argument does not taint
    // (render(\n draftStorage,\n changed) stays normal).
    const insideBefore = script.slice(entry.open + 1, relFrom);
    if (!CORE_SIGNAL.test(insideBefore) &&
        !hasStorageIdentifier(insideBefore, true)) continue;
    const tail = header.trimEnd();
    if (/\b(?:function\s*\*?\s*(?:[A-Za-z_$][A-Za-z0-9_$]*)?|if|while|for|switch|with|catch)$/.test(tail))
      return true;
    const close = matchingClose(script, entry.open);
    if (close < 0) return true;
    const afterClose = script.slice(close + 1).trimStart();
    if (afterClose.startsWith('=>')) return true;
    if (afterClose.startsWith('{') &&
        /(?:[A-Za-z_$][A-Za-z0-9_$]*|\])$/.test(tail) &&
        !/\b(?:if|while|for|switch|with|catch)$/.test(tail)) return true;
  }
  // A changed line that continues the previous statement (leading . / ?. /
  // ( / operator, or the previous line ends in an operator) inherits that
  // statement's signal: draftStorage\n .put(a), el.innerHTML =\n html.
  const continuation = /^(?:\?\.|\.|\(|,|&&|\|\||\?\?|\+|-|\*|\/|%|===?|!==?|<=?|>=?)/
    .test(changedText.trimStart());
  if (!stack.length && (continuation ||
      /(?:=|\+|-|\*|\/|%|,|\?\.|\.|&&|\|\||\?\?|:|\?|=>)$/.test(segment.trimEnd())))
    return CORE_SIGNAL.test(segment) || hasStorageIdentifier(segment);
  return false;
}
// Line diff as separate hunks, never one span from the first to the last
// change: unchanged lines between two hunks (a storage definition sitting
// between two benign edits, say) must neither taint the benign hunks nor
// hide the context of a later hunk. Unique-line anchors split the ranges
// recursively; small anchorless ranges use an exact LCS; anything still
// ambiguous stays one hunk, which fails closed by over-scanning.
function diffHunks(before, after) {
  const a = before.split('\n'), b = after.split('\n');
  const hunks = [];
  const walk = (a0, a1, b0, b1, depth) => {
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) { a0++; b0++; }
    while (a1 > a0 && b1 > b0 && a[a1 - 1] === b[b1 - 1]) { a1--; b1--; }
    if (a0 === a1 && b0 === b1) return;
    if (a0 === a1 || b0 === b1 || depth > 40) {
      hunks.push([[a0, a1], [b0, b1]]); return;
    }
    const countA = new Map(), countB = new Map();
    for (let i = a0; i < a1; i++) countA.set(a[i], (countA.get(a[i]) || 0) + 1);
    for (let i = b0; i < b1; i++) countB.set(b[i], (countB.get(b[i]) || 0) + 1);
    const posB = new Map();
    for (let j = b0; j < b1; j++)
      if (countB.get(b[j]) === 1) posB.set(b[j], j);
    let anchor = null;
    for (let i = a0; i < a1; i++) {
      if (countA.get(a[i]) !== 1 || !posB.has(a[i])) continue;
      const j = posB.get(a[i]);
      const cost = Math.abs((i - a0) - (j - b0));
      if (!anchor || cost < anchor.cost) anchor = { i, j, cost };
    }
    if (anchor) {
      walk(a0, anchor.i, b0, anchor.j, depth + 1);
      walk(anchor.i + 1, a1, anchor.j + 1, b1, depth + 1);
      return;
    }
    if ((a1 - a0) * (b1 - b0) > 160000) {
      hunks.push([[a0, a1], [b0, b1]]); return;
    }
    const rows = a1 - a0, cols = b1 - b0;
    const dp = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
    for (let i = rows - 1; i >= 0; i--)
      for (let j = cols - 1; j >= 0; j--)
        dp[i][j] = a[a0 + i] === b[b0 + j]
          ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0, start = null;
    const flush = () => {
      if (start) hunks.push([[a0 + start[0], a0 + i], [b0 + start[1], b0 + j]]);
      start = null;
    };
    while (i < rows && j < cols) {
      if (a[a0 + i] === b[b0 + j]) { flush(); i++; j++; }
      else {
        if (!start) start = [i, j];
        if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
      }
    }
    if (i < rows || j < cols) {
      if (!start) start = [i, j];
      i = rows; j = cols;
    }
    flush();
  };
  walk(0, a.length, 0, b.length, 0);
  return hunks;
}
// Code ranges in an HTML document: script element contents and executable
// attribute values (on* handlers, srcdoc, javascript: URLs), which may
// span lines. Comments and style/textarea/title/xmp raw text are masked
// (offsets preserved) so a "<script>" mentioned there is not code, and
// script contents are masked before the tag scan so comparisons and tag
// text inside scripts cannot forge handlers. An unclosed script element
// or an unterminated tag/quote fails closed.
function codeRanges(path, source) {
  if (/\.(?:js|mjs|cjs)$/.test(path))
    return { ranges: [{ start: 0, end: source.length }], scripts: [],
      unclosedScript: false, unterminatedFrom: null };
  if (/\.css$/.test(path))
    return { ranges: [], scripts: [], unclosedScript: false,
      unterminatedFrom: null };
  const mask = ranges => {
    const chars = source.split('');
    for (const [start, end] of ranges)
      for (let i = start; i < end && i < chars.length; i++)
        if (chars[i] !== '\n') chars[i] = ' ';
    return chars.join('');
  };
  const rawRanges = [];
  const rawPattern = /<!--|<(style|textarea|title|xmp)\b[^>]*>/gi;
  let rawMatch;
  while ((rawMatch = rawPattern.exec(source))) {
    const contentStart = rawMatch.index + rawMatch[0].length;
    const closer = rawMatch[0].startsWith('<!--')
      ? /-->/g : new RegExp('</' + rawMatch[1] + '\\s*>', 'gi');
    closer.lastIndex = contentStart;
    const close = closer.exec(source);
    const contentEnd = close ? close.index : source.length;
    rawRanges.push([contentStart, contentEnd]);
    rawPattern.lastIndex = close ? close.index + close[0].length : source.length;
  }
  const maskedRaw = mask(rawRanges);
  const scripts = [], ranges = [];
  let unclosedScript = false;
  const scriptPattern = /<script\b[^>]*>/gi;
  let scriptMatch;
  while ((scriptMatch = scriptPattern.exec(maskedRaw))) {
    const contentStart = scriptMatch.index + scriptMatch[0].length;
    const closer = /<\/script\s*>/gi;
    closer.lastIndex = contentStart;
    const close = closer.exec(maskedRaw);
    const contentEnd = close ? close.index : source.length;
    if (!close) unclosedScript = true;
    scripts.push({
      open: source.slice(scriptMatch.index, contentStart),
      content: source.slice(contentStart, contentEnd),
      close: close ? source.slice(close.index, close.index + close[0].length) : ''
    });
    ranges.push({ start: contentStart, end: contentEnd });
    scriptPattern.lastIndex = close
      ? close.index + close[0].length : source.length;
  }
  const masked = mask([...rawRanges, ...ranges.map(r => [r.start, r.end])]);
  let unterminatedFrom = null;
  for (let i = 0; i < masked.length; i++) {
    if (masked[i] !== '<' || !/[a-zA-Z/!]/.test(masked[i + 1] || '')) continue;
    let j = i + 1, quote = '';
    while (j < masked.length) {
      const ch = masked[j];
      if (quote) { if (ch === quote) quote = ''; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '>') break;
      else if (ch === '<') break;
      j++;
    }
    if (j >= masked.length || masked[j] !== '>') {
      if (j >= masked.length) { unterminatedFrom = i; break; }
      continue;
    }
    const tag = masked.slice(i, j + 1);
    const attrPattern = /\b(on[a-z]+|srcdoc|href|src|action|formaction|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
    let attr;
    while ((attr = attrPattern.exec(tag))) {
      const value = attr[2] ?? attr[3] ?? attr[4] ?? '';
      const name = attr[1].toLowerCase();
      const executable = name.startsWith('on') || name === 'srcdoc' ||
        /^\s*javascript:/i.test(value);
      if (!executable) continue;
      const valueAt = attr[0].indexOf(value);
      const start = i + attr.index + (valueAt < 0 ? attr[0].length : valueAt);
      ranges.push({ start, end: start + value.length });
    }
    i = j;
  }
  return { ranges, scripts, unclosedScript, unterminatedFrom };
}
function scriptTagSignal(beforeScripts, afterScripts) {
  const tags = list => list.map(s => s.open + '\u0000' + s.close).join('\u0001');
  const contents = list => list.map(s => s.content).join('\u0001');
  // A script tag change with identical contents (type text/plain -> module,
  // a split-line src, async/defer timing) activates or retimes existing
  // code that no content hunk shows: fail closed.
  if (tags(beforeScripts) !== tags(afterScripts) &&
      contents(beforeScripts) === contents(afterScripts)) return true;
  const executable = tag => {
    const type = /\btype\s*=\s*["']?\s*([^"'\s>]+)/i.exec(tag);
    return !type || /^(?:module|text\/javascript|application\/javascript|text\/ecmascript|application\/ecmascript)$/i
      .test(type[1]);
  };
  const paired = Math.min(beforeScripts.length, afterScripts.length);
  for (let i = 0; i < paired; i++)
    if (!executable(beforeScripts[i].open) &&
        executable(afterScripts[i].open)) return true;
  return false;
}
function hasCoreSignal(path, before, after) {
  if (typeof path !== 'string' || before === after) return false;
  const hunks = diffHunks(before, after);
  const sides = [[before, 0], [after, 1]].map(([source, side]) => ({
    source, side, ...codeRanges(path, source),
    offsets: (() => {
      const list = [0];
      for (let i = 0; i < source.length; i++)
        if (source[i] === '\n') list.push(i + 1);
      return list;
    })()
  }));
  if (sides.some(s => s.unclosedScript)) return true;
  if (scriptTagSignal(sides[0].scripts, sides[1].scripts)) return true;
  for (const { source, side, ranges, offsets, unterminatedFrom } of sides) {
    for (const hunk of hunks) {
      const [lineStart, lineEnd] = hunk[side];
      const from = offsets[lineStart] ?? source.length;
      const to = lineEnd < offsets.length ? offsets[lineEnd] : source.length;
      const changedText = source.slice(from, to);
      if (!/\.css$/.test(path) && MARKUP_SIGNAL.test(changedText)) return true;
      if (unterminatedFrom !== null && to > unterminatedFrom) return true;
      for (const range of ranges) {
        const overlaps = from === to
          ? from > range.start && from < range.end
          : from < range.end && to > range.start;
        if (!overlaps) continue;
        // Inside code context only: call/member storage helpers, compound
        // storage identifiers and the full code signal all veto.
        if (CORE_SIGNAL.test(changedText) || hasStorageCall(changedText) ||
            hasStorageIdentifier(changedText)) return true;
        const script = source.slice(range.start, range.end);
        const relFrom = Math.max(from, range.start) - range.start;
        const relTo = Math.min(to, range.end) - range.start;
        const innerChanged = script.slice(relFrom, relTo);
        if (headerSignal(enclosingContext(script.slice(0, relFrom)),
            innerChanged, script, relFrom)) return true;
        // Callee/object split from its call: helper\n ?.saveDraft(a),
        // helper?.\n saveDraft(a), saveDraft\n (a) (last via identifier).
        const suffix = script.slice(relTo).split('\n')
          .find(line => line.trim()) || '';
        if (/(?:\?\.|\.)\s*$/.test(innerChanged.trimEnd()) ||
            /^\s*(?:\?\.|\.[A-Za-z_$]|\()/.test(suffix)) {
          if (CORE_SIGNAL.test(suffix) || hasStorageIdentifier(suffix))
            return true;
        }
      }
    }
  }
  return false;
}
// Hard vetoes that no fast lane (risk, scoped or legacy presentation) may
// bypass. The reviewed tutorial guide and its test wrapper are exempt here;
// scopedEntries validates those byte-for-byte on its own path.
export function riskVetoReason(changes) {
  if (!Array.isArray(changes)) return 'unknown change set: fail closed';
  for (const change of changes) {
    const { status, path, before, after } = change || {};
    if (path === 'tutorial/tutorial.js' ||
        path === 'tests/chat-file-legacy-label.browser.test.mjs') continue;
    if (typeof path === 'string' && CORE_REFERENCED_CSS.test(path))
      return path + ': CSS referenced by core pages, veto to core';
    if (typeof path === 'string' && CORE_PATH.test(path))
      return path + ': core path, scoped/risk fast lane veto to core';
    if (status !== 'M' || typeof before !== 'string' || typeof after !== 'string')
      continue;
    if (before.includes('\u0000') || after.includes('\u0000'))
      return path + ': NUL byte, fail closed';
    if (before !== after && sequenceReordered(before, after))
      return path + ': line reorder (script/cascade order), fail closed to core';
    if (hasCoreSignal(path, before, after))
      return path + ': storage/network/identity/code-loading signal';
  }
  return null;
}

export function classifyRiskChanges(changes) {
  const modules = new Set(), tests = new Set(), reasons = [];
  const core = why => ({ lane:'core', budgetMin:RISK_BUDGET_MIN.core,
    modules:[...modules], tests:[], reasons:[...reasons, why] });
  if (!Array.isArray(changes) || !changes.length || changes.length > 4)
    return core('empty/oversized/unknown change set: fail closed');
  let lane = 'express';
  for (const change of changes) {
    const { status, path, before, after } = change || {};
    if (typeof path !== 'string' || !/^[a-zA-Z0-9/_.-]+$/.test(path) || path.includes('..'))
      return core('invalid path: fail closed');
    if (status !== 'M') return core(path + ': add/delete/rename');
    if (CORE_REFERENCED_CSS.test(path))
      return core(path + ': CSS referenced by core pages, veto to core');
    if (CORE_PATH.test(path)) return core(path + ': shared/shell/account/data/release path');
    const mod = COMMON_MODULES.find(m => m.match.test(path));
    if (!mod) return core(path + ': unmapped module, fail closed');
    if (typeof before !== 'string' || typeof after !== 'string' || before === after)
      return core(path + ': missing before/after evidence, fail closed');
    if (before.includes('\u0000') || after.includes('\u0000'))
      return core(path + ': NUL byte, fail closed');
    const diffLines = changedLines(before, after);
    const diff = diffLines.join('\n');
    if (!diffLines.length || sequenceReordered(before, after))
      return core(path + ': pure/mixed line reorder, fail closed to core');
    if (diffLines.length > 300 || diff.length > 24000)
      return core(path + ': oversized diff, fail closed');
    if (hasCoreSignal(path, before, after))
      return core(path + ': storage/network/identity/code-loading signal');
    modules.add(mod.id);
    for (const file of mod.tests) tests.add(file);
    const presentation = path.endsWith('.html')
      ? htmlCompatible(before, after, true)
      : path.endsWith('.css') && cssCompatible(before, after, true);
    // Always run the module hit/geometry test in express and normal alike:
    // guessing which edits move hit targets is exactly what leaked before.
    tests.add(mod.hitTest);
    if (presentation) {
      reasons.push(path + ': copy/position-only -> express + hit test, not core');
      continue;
    }
    // Logic, markup or interaction-CSS change confined to a common module:
    // module tests plus one smoke test per dependency module.
    lane = 'normal';
    reasons.push(path + ': ' + mod.label + ' logic/interaction, module-scoped -> normal');
    for (const dep of mod.deps) {
      const d = COMMON_MODULES.find(m => m.id === dep);
      if (d) tests.add(d.tests[0]);
    }
  }
  if (modules.size > 2) return core(modules.size + ' common modules in one batch');
  if (tests.size > 10) return core('selected test set too large, fail closed');
  return { lane, budgetMin:RISK_BUDGET_MIN[lane], modules:[...modules],
    tests:[...tests], reasons };
}

// Attach the risk lane to a legacy plan without changing its mode/tests.
function withLane(plan, reasons = []) {
  if (plan.mode === 'standard')
    return { mode:'standard', lane:'core', budgetMin:RISK_BUDGET_MIN.core, tests:[], reasons };
  // Scoped/legacy presentation plans are not risk-lane express (their test
  // set and budget differ); never mislabel them express. Only a plan that
  // classifyRiskChanges itself marked express keeps that label.
  const lane = plan.lane || 'normal';
  return { ...plan, lane, budgetMin:plan.budgetMin || RISK_BUDGET_MIN[lane],
    reasons:plan.reasons || reasons };
}

export function getReleasePlan(base, head) {
  if (!safeSha.test(base) || !safeSha.test(head)) throw new Error('Invalid release baseline or candidate');
  // An unrelated or older candidate may not replace the current QA version.
  try {
    try { git('cat-file', '-e', base + '^{commit}'); }
    catch { git('fetch', '--quiet', '--no-tags', 'origin', base); }
    git('merge-base', '--is-ancestor', base, head);
  }
  catch { throw new Error('Candidate must include the currently deployed QA source'); }
  const changes = git('diff','--name-status','--no-renames',base,head).split('\n').filter(Boolean).map(line => {
    const [status,path] = line.split('\t');
    if (status === 'A' && path === 'tests/chat-file-legacy-label.browser.test.mjs') return {status,path,after:git('show',head+':'+path)};
    if (status !== 'M' || !path || (!/\.(html|css)$/.test(path) && path !== 'tutorial/tutorial.js')) return {status,path};
    const before = git('show',base+':'+path), after = git('show',head+':'+path);
    return {status,path,before,after};
  });
  if(process.env.QA_TRUSTED_SCOPE==='1') {
    // Core vetoes outrank every fast lane. The one exception is the exact
    // hash-pinned file ticket, which scopedEntries validates byte-for-byte.
    const business=changes.filter(c=>c.path!=='tutorial/tutorial.js'&&
      c.path!=='tests/chat-file-legacy-label.browser.test.mjs');
    const veto=business.some(fileTicketEdit)?null:riskVetoReason(changes);
    if(veto) return withLane({mode:'standard',tests:[]},[veto]);
    const plan=scopedEntries(changes);
    if(plan.mode!=='standard') {
      // Scoped plans keep their reviewed tests, gain any risk-lane tests
      // (e.g. the hit test for a geometry change), and are labelled normal,
      // never express.
      const risk=classifyRiskChanges(business);
      const tests=[...new Set([...plan.tests,
        ...(risk.lane==='core'?[]:risk.tests)])];
      if(tests.length>12) return withLane({mode:'standard',tests:[]},
        ['scoped+risk test set too large, fail closed to core']);
      return withLane({...plan,tests},
        ['scoped plan: normal lane (not express)',
         ...(risk.lane==='core'?[]:risk.reasons)]);
    }
    // Risk lanes live inside the same trusted scope; core (and every
    // fail-closed case) keeps the full standard suite below.
    const risk=classifyRiskChanges(changes);
    if(risk.lane!=='core') return {
      mode:risk.lane==='express'?'presentation':'module',
      lane:risk.lane, budgetMin:risk.budgetMin, modules:risk.modules,
      tests:risk.tests, reasons:risk.reasons
    };
    // Preserve the original reviewed arithmetic exception only.
    const old=classifyImpact(changes);
    return withLane(old.mode==='module'?old:{mode:'standard',tests:[]}, risk.reasons);
  }
  const veto=riskVetoReason(changes);
  if(veto) return withLane({mode:'standard',tests:[]},[veto]);
  return withLane(classifyImpact(changes));
}

// Limit the functional lane to reviewed arithmetic inside one pure formatter.
// Any other edit (including callers, persistence, markup or scripts) escalates.
export function classifyImpact(changes) {
  if (changes?.length === 1) {
    const {status,path,before,after} = changes[0];
    if (status === 'M' && path === 'music/music.html' && typeof before === 'string' &&
        typeof after === 'string' && before !== after) {
      const rounding = /(  function musicFormatDuration\(value\) \{\n    var sec = Number\(value\);\n    if \(!Number.isFinite\(sec\) \|\| sec <= 0\) return '--:--';\n    sec = Math\.)(floor|round|ceil)(\(sec\);)/g;
      if ([before,after].every(s => [...s.matchAll(rounding)].length === 1) &&
          before.replace(rounding,'$1$3') === after.replace(rounding,'$1$3')) {
        return {mode:'module', tests:[...MODULE_TESTS.music,'music-duration-lifecycle.browser.mjs']};
      }
    }
  }
  return classifyPresentationChanges(changes);
}

// Exact entry points, not directory ownership. Several nominal applications
// live inside the same R21 document and share all its script globals.
export const surfaceChecks = Object.freeze({
  'chat/v21/r21.html': ['chat-composer-button-boundary','chat-r21-settings','group-image-archive','r6-contacts-pinyin.browser.test','qa-local-search'],
  'chat/chat/chat-search.html':['qa-local-search','chat-composer-button-boundary'],
  'chat/v21/home.html': ['chat-home-workbench-detail','r34-deferred-search','chat-composer-button-boundary'],
  'chat/chat/chat-settings.html':['chat-r21-settings','group-settings-home.browser.test'],
  'chat/chat/group-play.html':['group-settings-home.browser.test','group-file-archive'],
  'chat/moments/moments.html':['moments-publication','moments-nine-grid'],
  'chat/moments/my-moments.html':['moments-nine-grid','moments-publication'],
  'desktop/css/styles.css':['desktop-personalization','desktop-app-navigation'],
  'desktop/widgets.html':['desktop-personalization','desktop-app-navigation'],
  'settings/settings.html':['settings-r3-entry-links','settings-inert-layout'],
  'worldbook/worldbook/worldbook.html':['worldbook-import-encoding.browser.test','chat-worldbook-picker'],
  'forum/forum.html':['forum-detail-viewport','forum-mobile-nav-viewport'],
  'forum/forum-detail.html':['forum-detail-viewport'],
  'wallet/takeout.html':['takeout-add-button','wallet-transaction','chat-reply-bubbles-browser.mjs'],
  'couple/couple.html':['couple-mobile-fit-1227','couple-growth'],
  'chat/footprint/footprint.html':['footprint-persona-mobile.browser.test','inspect-visible-viewport'],
  'inspect-phone/phone.html':['inspect-visible-viewport','inspect-phone-gesture.test'],
  'inspect-phone/select.html':['inspect-visible-viewport'],
  'chat/date/date.html':['date-viewport-keyboard','chat-r21-detail'],
  'chat/date/journey.html':['date-viewport-keyboard'],
  'chat/call/voice-call.html':['r21-call-persona','chat-r21-detail'],
  'chat/call/video-call.html':['r21-call-persona','chat-r21-detail'],
  'beauty/beauty.html':['beauty-workbench-shell','settings-r3-entry-links'],
  'theme-studio/workbench.html':['beauty-workbench-shell','theme-studio-browser.mjs'],
  'theme-store/theme-store.html':['theme-store-bottom-clearance','settings-r3-entry-links'],
  'games/games.html':['games-storage','games-remediation'],
  'wallet/wallet.html':['wallet-transaction'],
  'novel/workshop.html':['novel-workshop-core'],
  'music/music.html':['music-mobile-browser.mjs','music-storage','music-collection-search'],
  'library/library.html':['reading-coreading-mobile','library-storage'],
  'diary/diary.html':['diary-storage'],
  'games/cooking.html':['games-storage','cooking-interaction'],
  'games/css/cooking.css':['games-storage','cooking-interaction']
});

const browserFile = name => name.endsWith('.mjs') ? name :
  name.endsWith('.test') ? name+'.mjs' : name+'.browser.mjs';

// Compare the whole document after masking only local presentation values.
// Keep selectors, variables, URLs, imports, global objects, tags and every
// script byte unchanged. Never mask text in scripts or template literals.
function visualShape(source, cssOnly) {
  const values = text => text.replace(/([;{]\s*(?:margin|padding|gap|font-size|letter-spacing|border-radius|line-height|row-gap|column-gap|color|background-color|(?:margin|padding)-(?:top|right|bottom|left))\s*:\s*)(?:#[\da-f]{3,8}|-?\d+(?:\.\d+)?(?:px|em|rem|%)?)(?=\s*[;}])/gi,'$1\0');
  const css = text => text.replace(/([^{}]+)\{([^{}]*)\}/g,(rule,selector)=>
    /:root|(?:^|[,\s>])(?:body|html|\*)(?:$|[,\s.#:])|@(?:font-face|import|property)/i.test(selector.trim()) ? rule : values(rule));
  if (cssOnly) return css(source);
  const raw=[];
  const outer=source.replace(/<!--[\s\S]*?-->|<(script|style|textarea|title|pre|template|noscript|svg|xmp|iframe|object)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,(block,tag)=>{
    raw.push(tag?.toLowerCase()==='style'?css(block):block);
    return '\0'+raw.length+'\0';
  });
  if (/<(?:script|style|textarea|title|pre|template|noscript|svg|xmp|iframe|object)\b|<!--/i.test(outer)) return null;
  return JSON.stringify([outer.replace(/(<(h[1-6]|p|span|small|label|button|div|strong|em)\b[^<>]*>)[^<>&\0`{}]+(<\/\2\s*>)/gi,'$1\0$3'),raw]);
}

// Narrow interaction and search rules: no arbitrary code, identifiers,
// assignment targets, persistence, routing or network changes.
function localEdit(path,before,after) {
  const patterns = {
    'chat/v21/home.html': [/\$\('#memoInput'\)\.focus\((?:\{preventScroll:(?:true|false)\})?\)/g],
    'chat/chat/chat-search.html': [
      /if \(input\) input\.focus\((?:\{preventScroll:(?:true|false)\})?\)/g,
      /(?:var kwLower = kw|msgText\(mm\))\.to(?:Locale)?LowerCase\(\)/g
    ],
    'chat/v21/r21.html': [
      /\$\('#recordMaskName'\)\.focus\((?:\{preventScroll:(?:true|false)\})?\)/g,
    ],
    'music/music.html': [/var q = \(input && input\.value \? input\.value : ''\)\.to(?:Locale)?LowerCase\(\)\.trim\(\);/g]
  };
  return (patterns[path]||[]).some(pattern=>{
    const normalize=s=>s.replace(pattern,part=>part.replace(/\.focus\(.*\)$/,'.focus()')
      .replace('.toLocaleLowerCase()', '.toLowerCase()'));
    return normalize(before)===normalize(after);
  });
}


// A companion tutorial change is data, never arbitrary JavaScript. Only a
// single canonical, bounded entry may be inserted at the history anchor.
// Everything before and after it, including every executable byte, is identical.
export function companionGuideChange(before, after) {
  const anchor='var GUIDE_UPDATES = [\n';
  if(typeof before!=='string'||typeof after!=='string'||before.split(anchor).length!==2) return null;
  const at=before.indexOf(anchor)+anchor.length, size=after.length-before.length;
  if(size<100||size>1400||after.slice(0,at)!==before.slice(0,at)||after.slice(at+size)!==before.slice(at)) return null;
  const block=after.slice(at,at+size);
  const m=/^    \{\n      date: '(\d{4}-\d{2}-\d{2})', pr: ([1-9]\d{0,7}), taskId: '([A-Z][A-Z0-9-]{1,63})',\n      guideIds: \[('[a-z0-9-]{1,64}'(?:, '[a-z0-9-]{1,64}'){0,3})\], title: '([\p{L}\p{N} ，。；：、·（）「」！？，/\-]{1,72})', status: 'qa-pending',\n      highlights: \['([\p{L}\p{N} ，。；：、·（）「」！？，/\-]{1,360})'\]\n    \},\n$/u.exec(block);
  if(!m||m[0]!==block) return null;
  const date=new Date(m[1]+'T00:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==m[1])return null;
  const ids=[...m[4].matchAll(/'([a-z0-9-]+)'/g)].map(x=>x[1]);
  const a=before.indexOf('var GUIDES = [');
  const b=before.indexOf('\n  ];',a);
  if(a<0||b<a||new Set(ids).size!==ids.length)return null;
  const catalog=before.slice(a,b), history=before.slice(at,before.indexOf('\n  ];',at));
  if(new RegExp('\\bpr:\\s*'+m[2]+'\\b').test(history)||history.includes("'"+m[3]+"'"))return null;
  if(!ids.every(id=>new RegExp('(?:\\bid:\\s*\''+id+'\'|"id"\\s*:\\s*"'+id+'")').test(catalog)))return null;
  return {pr:Number(m[2]),taskId:m[3],ids};
}
const fixedSwitchLabels = {
  "chat/chat/chat-settings.html": [
    [
      "body.r91-v11-settings .ios-switch .toggle-track:after",
      "OFF",
      "关"
    ],
    [
      "body.r91-v11-settings .ios-switch:has(input:checked) .toggle-track:after",
      "ON",
      "开"
    ]
  ],
  "chat/chat/group-play.html": [
    [
      "body.r91-v11-group .group-home-track:after",
      "OFF",
      "关"
    ],
    [
      "body.r91-v11-group [aria-checked=\"true\"] .group-home-track:after",
      "ON",
      "开"
    ]
  ]
};
function literalSwitchCopy(path,before,after) {
  const slots=fixedSwitchLabels[path];
  if(!slots||typeof before!=='string'||typeof after!=='string')return false;
  let translated=before;
  for(const [selector,en,zh] of slots) {
    const original=selector+"{content:'[ "+en+" ]'", final=selector+"{content:'[ "+zh+" ]'";
    if(translated.split(original).length!==2||translated.includes(final)) return false;
    translated=translated.replace(original,final);
  }
  return translated===after;
}

// R21 is a shared document. A file ticket does not make arbitrary code in
// that document safe. Pin the full reviewed pair, not a formatter regex.
// These are SHA-256 over the complete UTF-8 sources, independent of Git IDs.
function fileTicketEdit(change) {
  const digest = s => createHash('sha256').update(s).digest('hex');
  return change.path==='chat/v21/r21.html' && change.status==='M' &&
    typeof change.before==='string' && typeof change.after==='string' &&
    digest(change.before)==='ad8f89d7ebd9faf554501cbf66da8492bf42901f0edf479cbcf115b6bbfa2b75' &&
    digest(change.after)==='13963d638c8517d1d0e9c66dd45534d88cbca119ace18a40bd03437624bb43fd';
}

const SCOPED_GEOMETRY_TESTS = Object.freeze({
  'chat/v21/r21.html':'chat-composer-button-boundary.browser.mjs',
  'chat/chat/chat-search.html':'chat-composer-button-boundary.browser.mjs',
  'chat/v21/home.html':'home-indicator-hit-area.test.mjs',
  'desktop/widgets.html':'desktop-icon-geometry.browser.mjs',
  'games/games.html':'games-remediation.browser.mjs',
  'games/cooking.html':'cooking-interaction.browser.mjs',
  'games/css/cooking.css':'cooking-interaction.browser.mjs',
  'couple/couple.html':'couple-mobile-fit-1227.browser.mjs',
  'chat/moments/moments.html':'moments-nine-grid.browser.mjs',
  'chat/moments/my-moments.html':'moments-nine-grid.browser.mjs',
  'chat/chat/chat-settings.html':'chat-r21-settings.browser.mjs',
  'chat/chat/group-play.html':'group-settings-alignment.browser.test.mjs',
  'settings/settings.html':'settings-visible-viewport.browser.mjs',
  'worldbook/worldbook/worldbook.html':'worldbook-regex-editor.browser.test.mjs',
  'forum/forum.html':'forum-mobile-nav-viewport.browser.mjs',
  'forum/forum-detail.html':'forum-detail-viewport.browser.mjs',
  'chat/footprint/footprint.html':'footprint-persona-mobile.browser.test.mjs',
  'inspect-phone/phone.html':'inspect-visible-viewport.browser.mjs',
  'inspect-phone/select.html':'inspect-visible-viewport.browser.mjs',
  'chat/date/date.html':'date-viewport-keyboard.browser.mjs',
  'chat/date/journey.html':'date-viewport-keyboard.browser.mjs',
  'chat/call/voice-call.html':'r21-call-persona.browser.mjs',
  'chat/call/video-call.html':'r21-call-persona.browser.mjs',
  'beauty/beauty.html':'beauty-workbench-shell.browser.mjs',
  'theme-studio/workbench.html':'theme-studio-browser.mjs',
  'theme-store/theme-store.html':'theme-store-bottom-clearance.browser.mjs',
  'novel/workshop.html':'novel-visible-viewport.browser.mjs',
  'music/music.html':'music-mobile-browser.mjs',
  'library/library.html':'library-visible-viewport.browser.mjs',
  'diary/diary.html':'diary-actions.browser.mjs'
});
export function scopedEntries(changes) {
  const full={mode:'standard',tests:[]};
  if(!Array.isArray(changes)||!changes.length||changes.length>4)return full;
  const guides=changes.filter(c=>c.path==='tutorial/tutorial.js');
  if(guides.length>1||guides.some(c=>c.status!=='M'||!companionGuideChange(c.before,c.after)))return full;
  const wrappers=changes.filter(c=>c.path==='tests/chat-file-legacy-label.browser.test.mjs');
  const business=changes.filter(c=>c.path!=='tutorial/tutorial.js'&&c.path!=='tests/chat-file-legacy-label.browser.test.mjs');
  if(!business.length||business.length>3||new Set(business.map(c=>c.path)).size!==business.length)return full;
  if(business.some(fileTicketEdit)){
    if(business.length!==1 || guides.length!==1 || wrappers.length!==1 || wrappers[0].status!=='A' || wrappers[0].after!=="import {test} from 'node:test';\nimport {execFileSync} from 'node:child_process';\nfor(const engine of ['chromium','webkit']) {\n  test('真实聊天文件 legacy label '+engine,{timeout:120000},()=>{\n    execFileSync(process.execPath,['tests/chat-file-legacy-label.browser.mjs'],{env:{...process.env,ENGINE:engine},encoding:'utf8',timeout:110000,stdio:'pipe'});\n  });\n}\n")return full;
    const guide=companionGuideChange(guides[0].before,guides[0].after);
    if(guide.taskId!=='CHAT-FILE-LEGACY-UTF8-1230'||!guide.ids.includes('group-album-1229'))return full;
    return {mode:'module',tests:[
      'chat-file-legacy-label.browser.test.mjs', 'chat-file-writer.browser.test.mjs', 'chat-image-reload.browser.test.mjs', 'group-file-archive.browser.mjs',
      ...surfaceChecks['chat/v21/r21.html'].map(browserFile), 'tutorial-page-contract.test.mjs'
    ]};
  }
  if(wrappers.length)return full;
  let mode='presentation';
  const tests=new Set();
  for(const {path,status,before,after} of business){
    if(!Object.hasOwn(surfaceChecks,path)||status!=='M'||typeof before!=='string'||typeof after!=='string'||
       before===after||before.includes('\0')||after.includes('\0'))return full;
    // Core paths (wallet/account/shared/shell/release/test...) never take
    // the scoped lane, even for geometry-only edits.
    if(CORE_PATH.test(path)||CORE_REFERENCED_CSS.test(path))return full;
    // Always run the mapped geometry/hit test; unmapped surface vetoes.
    if(!SCOPED_GEOMETRY_TESTS[path])return full;
    tests.add(SCOPED_GEOMETRY_TESTS[path]);
    const css=path.endsWith('.css');
    const shape=visualShape(before,css);
    const switchCopy=literalSwitchCopy(path,before,after);
    if(switchCopy)tests.add('qa-chat-switch-copy.browser.test.mjs');
    if((!shape || shape!==visualShape(after,css)) && !switchCopy){
      if(!localEdit(path,before,after))return full;
      mode='module';
    }
    for(const test of surfaceChecks[path])tests.add(browserFile(test));
  }
  if(guides.length)tests.add('tutorial-page-contract.test.mjs');
  return tests.size>10?full:{mode,tests:[...tests]};
}
