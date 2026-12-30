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
  'inset-inline', 'top', 'right', 'bottom', 'left', 'transform',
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
  'top', 'right', 'bottom', 'left', 'transform'
]);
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
  { id:'desktop', label:'桌面', match:/^desktop\/(widgets\.html|css\/[a-zA-Z0-9_-]+\.css|widgets-workbench\.css)$/,
    deps:[],
    tests:['desktop-app-navigation.browser.mjs','desktop-icon-geometry.browser.mjs','desktop-personalization.browser.mjs'],
    hitTest:'desktop-icon-geometry.browser.mjs' },
  { id:'desktop-settings', label:'桌面/外观设置',
    match:/^settings\/(appearance|font-settings|icon-settings|sound-settings)\.html$|^settings\/css\/[a-zA-Z0-9_-]+\.css$/,
    deps:['desktop'],
    tests:['ios-settings-landing.browser.mjs','settings-appearance-save-integrity.browser.mjs'],
    hitTest:'ios-settings-landing.browser.mjs' },
]);
export const RISK_BUDGET_MIN = Object.freeze({ express:[1,3], normal:[3,5], core:[8,15] });
// Core by dependency fan-out, whatever the diff size. Release/build/test
// infrastructure is core too: a change to the gate itself never fast-lanes.
const CORE_PATH = /^(shared\/|sw\.js$|worker|account\/|admin\/|wallet\/|index\.html$|vite\.config|package(-lock)?\.json$|\.github\/|scripts\/|tests\/|settings\/(backup|cloud-push|mcp|image-generation|storage-diagnostic)|settings\/js\/|chat\/contacts\/(real-|scan-friend|friend-qr))/;
// Storage / network / identity / code-loading signals inside a common module.
const CORE_SIGNAL = /localStorage|sessionStorage|indexedDB|\bIDB\b|fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|postMessage|BroadcastChannel|MessageChannel|serviceWorker|caches\.|crypto\.|Authorization|api[_-]?key|password|token|migration|schema|storageKey|accountId|ownerId|document\.cookie|\beval\s*\(|new\s+Function|import\s*\(|new\s+Worker|location\s*(?:\.href)?\s*=|innerHTML|outerHTML|insertAdjacentHTML|document\.write|<(?:iframe|object|embed|form)\b|(?:href|src|action)\s*=\s*["']https?:/i;
const CSS_POSITION_CHANGE = /(?:^|[;{])\s*(?:position|top|left|right|bottom|inset(?:-block|-inline)?|transform|margin|padding|order|align-self|justify-self|gap)\s*:/i;

function changedLines(before, after) {
  const a = new Set(before.split('\n')), b = new Set(after.split('\n'));
  return [...b].filter(l => !a.has(l)).concat([...a].filter(l => !b.has(l)));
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
    if (CORE_PATH.test(path)) return core(path + ': shared/shell/account/data/release path');
    const mod = COMMON_MODULES.find(m => m.match.test(path));
    if (!mod) return core(path + ': unmapped module, fail closed');
    if (typeof before !== 'string' || typeof after !== 'string' || before === after)
      return core(path + ': missing before/after evidence, fail closed');
    const diffLines = changedLines(before, after);
    const diff = diffLines.join('\n');
    if (diffLines.length > 300 || diff.length > 24000)
      return core(path + ': oversized diff, fail closed');
    if (CORE_SIGNAL.test(diff))
      return core(path + ': storage/network/identity/code-loading signal');
    modules.add(mod.id);
    for (const file of mod.tests) tests.add(file);
    const presentation = path.endsWith('.html')
      ? htmlCompatible(before, after, true)
      : path.endsWith('.css') && cssCompatible(before, after, true);
    if (presentation) {
      if (CSS_POSITION_CHANGE.test(diff)) {
        tests.add(mod.hitTest);
        reasons.push(path + ': copy/position-only -> express + hit test, not core');
      } else {
        reasons.push(path + ': copy/color/spacing-only -> express');
      }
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
  const lane = plan.lane || (plan.mode === 'presentation' ? 'express' : 'normal');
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
    const plan=scopedEntries(changes);
    if(plan.mode!=='standard') return withLane(plan);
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
