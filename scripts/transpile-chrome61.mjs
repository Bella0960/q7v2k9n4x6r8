import fs from 'node:fs';
import path from 'node:path';
import { transform } from 'esbuild';
import postcss from 'postcss';

const TARGET = 'chrome61';

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file, out);
    else out.push(file);
  }
  return out;
}

function splitTopLevel(value, separator = ',') {
  const parts = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      current += ch;
      if (ch === quote && value[i - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    if (ch === separator && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function findFunction(selector, name) {
  const lower = selector.toLowerCase();
  const needle = ':' + name + '(';
  let start = lower.indexOf(needle);
  if (start < 0) return null;
  let depth = 1;
  let quote = '';
  let index = start + needle.length;
  for (; index < selector.length; index += 1) {
    const ch = selector[index];
    if (quote) {
      if (ch === quote && selector[index - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') depth += 1;
    if (ch === ')') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  if (depth !== 0) return null;
  return {
    start,
    end: index + 1,
    before: selector.slice(0, start),
    inner: selector.slice(start + needle.length, index),
    after: selector.slice(index + 1)
  };
}

function expandSelector(selector, seen = new Set()) {
  if (seen.has(selector)) return [selector];
  seen.add(selector);
  let match = findFunction(selector, 'is') || findFunction(selector, 'where');
  if (!match) return [selector];
  const alternatives = splitTopLevel(match.inner);
  if (!alternatives.length) return [selector];
  const out = [];
  for (const alternative of alternatives) {
    const next = match.before + alternative + match.after;
    for (const expanded of expandSelector(next, seen)) out.push(expanded);
  }
  return [...new Set(out)];
}

function expandNot(selector) {
  const match = findFunction(selector, 'not');
  if (!match) return selector;
  const alternatives = splitTopLevel(match.inner);
  if (alternatives.length <= 1) return selector;
  const combined = alternatives.map(item => ':not(' + item + ')').join('');
  return expandNot(match.before + combined + match.after);
}

function fallbackValue(value) {
  return value.replace(/\b(min|max|clamp)\(([^()]*)\)/g, (whole, fn, args) => {
    const parts = splitTopLevel(args);
    if (!parts.length) return whole;
    if (fn === 'clamp') return parts[1] || parts[0];
    return parts[0];
  });
}

function addFallback(decl, prop, value) {
  if (!value) return;
  if (prop === decl.prop && value === decl.value) return;
  const prev = decl.prev();
  if (prev && prev.type === 'decl' && prev.prop === prop && prev.value === value) return;
  decl.cloneBefore({ prop, value });
}

function splitSpaceTokens(value) {
  const out = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (quote) {
      current += ch;
      if (ch === quote && value[i - 1] !== '\\') quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue; }
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (/\s/.test(ch) && depth === 0) {
      if (current) { out.push(current); current = ''; }
      continue;
    }
    current += ch;
  }
  if (current) out.push(current);
  return out;
}

function insetLonghands(value) {
  const parts = splitSpaceTokens(String(value || '').trim());
  if (!parts.length || parts.length > 4) return null;
  const top = parts[0];
  const right = parts.length === 1 ? parts[0] : parts[1];
  const bottom = parts.length <= 2 ? parts[0] : parts[2];
  const left = parts.length === 1 ? parts[0] : parts.length === 2 ? parts[1] : parts.length === 3 ? parts[1] : parts[3];
  return { top, right, bottom, left };
}

function gapPair(value) {
  const parts = splitSpaceTokens(String(value || '').trim());
  if (!parts.length || parts.length > 2) return null;
  return { row: parts[0], column: parts[1] || parts[0] };
}

function applyDeclFallbacks(decl, stats) {
  if (!decl.value) return;
  if (/\benv\s*\(/i.test(decl.value)) {
    const envFallback = decl.value.replace(/\benv\s*\(\s*[a-z0-9-]+\s*(?:,\s*([^()]*))?\)/gi, (whole, fallback) => {
      const replacement = fallback == null ? '' : String(fallback).trim();
      return replacement || '0px';
    });
    if (envFallback !== decl.value) {
      const loweredEnv = /\b(?:min|max|clamp)\(/.test(envFallback) ? fallbackValue(envFallback) : envFallback;
      addFallback(decl, decl.prop, loweredEnv);
      stats.cssEnvFallbacks += 1;
    }
  }
  if (/(-?\d*\.?\d+)(?:dvh|svh|lvh)\b/.test(decl.value)) {
    addFallback(decl, decl.prop, decl.value.replace(/(-?\d*\.?\d+)(?:dvh|svh|lvh)\b/g, '$1vh'));
    stats.cssDvhFallbacks += 1;
  }
  if (/\b(?:min|max|clamp)\(/.test(decl.value)) {
    const fallback = fallbackValue(decl.value);
    if (fallback !== decl.value) {
      addFallback(decl, decl.prop, fallback);
      const prop = decl.prop.toLowerCase();
      if (prop === 'width' || prop === 'height') {
        const args = splitTopLevel(decl.value.slice(decl.value.indexOf('(') + 1, decl.value.lastIndexOf(')')));
        const second = args[1];
        if (second && /^(?:\d|\.)/.test(second)) {
          const maxProp = prop === 'width' ? 'max-width' : 'max-height';
          if (!decl.parent.nodes.some(node => node.type === 'decl' && node.prop === maxProp)) {
            decl.cloneBefore({ prop: maxProp, value: second });
          }
        }
      }
      stats.cssValueLowered += 1;
    }
  }
  const prop = decl.prop.toLowerCase();
  if (prop === 'inset') {
    const sides = insetLonghands(decl.value);
    if (sides) {
      addFallback(decl, 'top', sides.top);
      addFallback(decl, 'right', sides.right);
      addFallback(decl, 'bottom', sides.bottom);
      addFallback(decl, 'left', sides.left);
      stats.cssInsetFallbacks += 1;
    }
  }
  if (prop === 'gap') {
    addFallback(decl, 'grid-gap', decl.value);
    stats.cssGapFallbacks += 1;
  } else if (prop === 'row-gap') {
    addFallback(decl, 'grid-row-gap', decl.value);
    stats.cssGapFallbacks += 1;
  } else if (prop === 'column-gap') {
    addFallback(decl, 'grid-column-gap', decl.value);
    stats.cssGapFallbacks += 1;
  }
}

function addFlexGapFallbacks(root, stats) {
  const candidates = [];
  root.walkRules(rule => {
    if (!rule.selector || rule.selector.includes('::')) return;
    const direct = (rule.nodes || []).filter(node => node.type === 'decl');
    if (!direct.length) return;
    const declOf = prop => {
      const found = direct.filter(d => d.prop.toLowerCase() === prop);
      return found.length ? found[found.length - 1].value : '';
    };
    if (!/^(?:inline-)?flex$/i.test(String(declOf('display')).trim())) return;
    const direction = String(declOf('flex-direction') || '').trim();
    const flow = String(declOf('flex-flow') || '').trim();
    let rowGap = '';
    let columnGap = '';
    direct.forEach(decl => {
      const prop = decl.prop.toLowerCase();
      if (prop === 'gap') {
        const pair = gapPair(decl.value);
        if (pair) { rowGap = pair.row; columnGap = pair.column; }
      } else if (prop === 'row-gap') {
        rowGap = decl.value.trim();
      } else if (prop === 'column-gap') {
        columnGap = decl.value.trim();
      }
    });
    const vertical = /^column/i.test(direction) || /\bcolumn\b/i.test(flow);
    const margin = vertical ? (rowGap || columnGap) : (columnGap || rowGap);
    if (!margin || /^(?:0|0px|normal)$/i.test(margin)) return;
    const selectors = splitTopLevel(rule.selector).map(item => item.trim()).filter(Boolean);
    if (!selectors.length) return;
    candidates.push({ rule, selectors, vertical, margin });
  });
  candidates.forEach(item => {
    const childRule = postcss.rule({
      selector: item.selectors.map(selector => selector + ' > * + *').join(', ')
    });
    childRule.append(postcss.decl({ prop: item.vertical ? 'margin-top' : 'margin-left', value: item.margin }));
    const atRule = postcss.atRule({ name: 'supports', params: 'not (gap: 1px)' });
    atRule.append(childRule);
    item.rule.parent.insertAfter(item.rule, atRule);
    stats.cssFlexGapFallbacks += 1;
  });
}


/** Scale authored text sizes on the build's existing parsed CSS tree. No
 * runtime stylesheet scanning, element measurement, shell zoom or DOM observer.
 * Relative em/% inherit naturally; rem is already scaled by full-mode loaders.
 * Leave local reader/theme variables and inline user styles authoritative. */
function scaleTextDecl(decl, label) {
  if (/^(?:admin\/|design\/|account\/(?:index|bootstrap)\.html|shared\/vendor\/)/.test(label)) return;
  if (decl.prop!=='font-size' && decl.prop!=='font') return;
  const selector = decl.parent?.selector || '';
  if (/(?:^|,)\s*(?:html|:root)\s*(?:,|$)/i.test(selector)) return; // root unit and shell geometry
  if (/::(?:before|after)|(?:^|[ ,>])(?:svg|use|path)(?:[ ,.#[:>]|$)/i.test(selector)) return;
  if (/(?:^|[. -])(?:icon|glyph|symbol)(?:[a-z-]*)\s*$/i.test(selector)) return;
  if (decl.parent?.type==='atrule') return;
  const size=/^(\d*\.?\d+)(px|rem)$/i;
  const wrap=(v,unit)=>'calc('+v+' * var('+(unit==='rem'?'--mao-rem-text-scale':'--mao-ui-text-scale')+',1))';
  if(decl.prop==='font-size'){
    const m=size.exec(decl.value.trim());
    if(m && Number(m[1])>0) decl.value=wrap(m[0],m[2].toLowerCase());
    else if (/^(?:min|max|clamp|calc)\(/i.test(decl.value) && !/\bvar\(|\d\s*(?:%|(?:r?em|ex|ch)\b)/i.test(decl.value)) {
      // Responsive headings keep their authored min/ideal/max proportions.
      decl.value=wrap(decl.value,'px');
    }
  } else {
    // Only replace the size; weights, slash line-height, and quoted families
    // must not change. Do not touch system/environment shorthands.
    const m=/^((?:(?:normal|italic|oblique|small-caps|bold|bolder|lighter|[1-9]00|condensed|expanded)\s+)*)(\d*\.?\d+)(px|rem)(?=\/|\s)/i.exec(decl.value);
    if(m && Number(m[2])>0) decl.value=decl.value.slice(0,m.index)+m[1]+wrap(m[2]+m[3],m[3].toLowerCase())+decl.value.slice(m.index+m[0].length);
  }
}

function transformInlineStyle(value, stats, label = '') {
  if (!/(?:^|;)\s*(?:inset|gap|row-gap|column-gap|font-size|font)\s*:/i.test(String(value || ''))) return value;
  try {
    const root = postcss.parse('a{' + value + '}');
    root.walkDecls(decl => { applyDeclFallbacks(decl, stats); scaleTextDecl(decl,label); });
    const rule = root.first;
    return (rule ? rule.nodes : []).map(node => node.toString()).join(';');
  } catch (error) {
    stats.cssParseSkipped.push({ file: label, message: String(error.message || error) });
    return value;
  }
}

function transformEmbeddedPages(html, stats, label) {
  const marker = 'const PAGES = ';
  const start = html.indexOf(marker);
  if (start < 0) return html;
  const end = html.indexOf('const byKey', start);
  if (end < 0) return html;
  const between = html.slice(start + marker.length, end);
  const expr = between.replace(/;\s*$/, '').trim();
  let pages;
  try {
    // settings.html stores PAGES as a JS object literal (single-quoted strings, \x escapes).
    // It is repository-owned data, so evaluating the literal is the most faithful parser.
    pages = new Function('return (' + expr + ');')();
  } catch (error) {
    stats.cssParseSkipped.push({ file: label, message: 'embedded PAGES literal: ' + String(error.message || error) });
    return html;
  }
  if (!Array.isArray(pages)) return html;
  let touched = 0;
  pages.forEach(page => {
    if (page && typeof page.css === 'string' && page.css) {
      const next = transformCss(page.css, stats, label + '#v9-pages-' + (page.key || touched));
      if (next !== page.css) { page.css = next; touched += 1; }
    }
  });
  if (!touched) return html;
  const serialized = JSON.stringify(pages).replace(/</g, '\\u003c');
  return html.slice(0, start) + marker + serialized + ';\n  ' + html.slice(end).replace(/^\s+/, '');
}

function transformCss(code, stats, label = '') {
  let root;
  try {
    root = postcss.parse(code);
  } catch (error) {
    stats.cssParseSkipped.push({ file: label, message: String(error.message || error) });
    return code;
  }
  root.walkRules(rule => {
    if (!rule.selector || (!rule.selector.includes(':is(') && !rule.selector.includes(':where(') && !rule.selector.includes(':not('))) return;
    const selectors = splitTopLevel(rule.selector).flatMap(item => expandSelector(item)).map(expandNot);
    if (selectors.join(',') !== rule.selector) {
      rule.selector = [...new Set(selectors)].join(', ');
      stats.cssSelectorsExpanded += 1;
    }
  });
  root.walkDecls(decl => { applyDeclFallbacks(decl, stats); scaleTextDecl(decl,label); });
  addFlexGapFallbacks(root, stats);
  return root.toString();
}

// Keep global identifiers, evaluation order and template text intact. Only
// compact whitespace in the large classic scripts on measured mobile routes.
const compactScripts = new Set([
  'shared/js/chat-v21-bridge.js', 'shared/js/chat-v21-chat-runtime.js',
  'shared/js/chat-v21-p0.js', 'settings/js/v9-real-bridge.js'
]);
const compactEntries = new Set([
  'index.html', 'chat/v21/home.html', 'chat/v21/r21.html', 'settings/settings.html',
  'diary/diary-v19-hidden-functions-v4.html', 'library/library.html',
  'music/music.html', 'cafe/cafe.html', 'chat/date/date.html', 'growth/growth.html',
  'wallet/shop.html', 'games/games.html', 'worldbook/characters/characters.html',
  'theme-store/theme-store.html', 'wallet/takeout.html', 'forum/forum.html',
  'novel/workshop.html'
]);

async function transformJs(code, stats, label) {
  try {
    const compact = compactScripts.has(label) || (code.length >= 8192 &&
      (compactEntries.has(label.split('#inline-')[0]) ||
       /^(?:shared\/js\/(?:phone\/)?|chat\/chat\/js\/|settings\/js\/|wallet\/js\/)[\w-]+\.js$/.test(label)));
    const result = await transform(code, {
      loader: 'js',
      target: TARGET,
      minifyWhitespace: compact,
      charset: compact ? 'utf8' : 'ascii',
      legalComments: 'none',
      sourcemap: false
    });
    stats.jsFiles += 1;
    if (result.code !== code) stats.jsChanged += 1;
    return result.code;
  } catch (error) {
    stats.jsErrors.push({ file: label, message: String(error.message || error) });
    return code;
  }
}

function scriptAttributes(attrs) {
  if (/\bsrc\s*=/i.test(attrs)) return false;
  const type = /\btype\s*=\s*["']([^"']+)["']/i.exec(attrs);
  if (!type) return true;
  return /^(?:text\/javascript|application\/javascript|module|text\/ecmascript)$/i.test(type[1].trim());
}

export async function transpileChrome61(outputDir) {
  const stats = {
    target: TARGET,
    jsFiles: 0,
    jsChanged: 0,
    jsErrors: [],
    inlineScripts: 0,
    inlineStyles: 0,
    cssFiles: 0,
    cssChanged: 0,
    cssSelectorsExpanded: 0,
    cssDvhFallbacks: 0,
    cssValueLowered: 0,
    cssInsetFallbacks: 0,
    cssGapFallbacks: 0,
    cssFlexGapFallbacks: 0,
    cssEnvFallbacks: 0,
    cssInlineStyles: 0,
    cssParseSkipped: []
  };
  const files = walk(outputDir);

  for (const file of files) {
    const relative = path.relative(outputDir, file).split(path.sep).join('/');
    // Explicitly opt-in local WASM voice runtime uses modern features. Never
    // downlevel its vendor modules; older browsers retain the normal app and
    // receive an unsupported-device message instead of loading this pack.
    if ((relative.startsWith('shared/voice-pack/') || relative.startsWith('shared/foreign-voice-pack/')) && /\.mjs$/i.test(file)) continue;
    if (/\.(?:js|mjs)$/i.test(file)) {
      const code = fs.readFileSync(file, 'utf8');
      const next = await transformJs(code, stats, relative);
      if (next !== code) fs.writeFileSync(file, next);
      continue;
    }
    if (/\.css$/i.test(file)) {
      const code = fs.readFileSync(file, 'utf8');
      const next = transformCss(code, stats, relative);
      stats.cssFiles += 1;
      if (next !== code) {
        stats.cssChanged += 1;
        fs.writeFileSync(file, next);
      }
      continue;
    }
    if (!/\.html$/i.test(file)) continue;
    let html = fs.readFileSync(file, 'utf8');
    let changed = false;

    if (html.includes('const PAGES = ')) {
      const nextPages = transformEmbeddedPages(html, stats, relative + '#embedded-pages');
      if (nextPages !== html) { html = nextPages; changed = true; }
    }

    html = html.split(/(<script\b[\s\S]*?<\/script\s*>)/gi).map(part => {
      if (/^<script\b/i.test(part)) return part;
      return part.replace(/(\bstyle\s*=\s*)(["'])([\s\S]*?)\2/gi, (whole, prefix, quote, value) => {
        const next = transformInlineStyle(value, stats, relative + '#inline-style-attr');
        if (next === value) return whole;
        stats.cssInlineStyles += 1;
        changed = true;
        return prefix + quote + next + quote;
      });
    }).join('');

    html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (whole, open, css, close) => {
      const next = transformCss(css, stats, relative + '#inline-style-' + stats.inlineStyles);
      stats.inlineStyles += 1;
      if (next !== css) changed = true;
      const markedOpen = /data-mao-css-compat/i.test(open)
        ? open
        : open.replace(/^<style\b/i, '<style data-mao-css-compat="1"');
      if (markedOpen !== open) changed = true;
      return markedOpen + next + close;
    });

    const scriptPattern = /(<script\b([^>]*)>)([\s\S]*?)(<\/script\s*>)/gi;
    const scripts = [];
    html = html.replace(scriptPattern, (whole, open, attrs, code, close) => {
      if (!scriptAttributes(attrs) || !code.trim()) return whole;
      scripts.push({ open, attrs, code, close });
      return '\u0000MAO_INLINE_SCRIPT_' + (scripts.length - 1) + '\u0000';
    });
    for (let i = 0; i < scripts.length; i += 1) {
      const item = scripts[i];
      const next = await transformJs(item.code, stats, relative + '#inline-' + i);
      stats.inlineScripts += 1;
      if (next !== item.code) changed = true;
      const placeholder = '\u0000MAO_INLINE_SCRIPT_' + i + '\u0000';
      html = html.replace(placeholder, () => item.open + next + item.close);
    }
    if (changed) fs.writeFileSync(file, html);
  }

  const reportPath = path.join(process.cwd(), '.build-tmp', 'chrome61', 'transpile-report.json');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(stats, null, 2));
  return stats;
}