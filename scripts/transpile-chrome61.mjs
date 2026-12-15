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
  if (!value || value === decl.value) return;
  decl.cloneBefore({ prop, value });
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
  root.walkDecls(decl => {
    if (!decl.value) return;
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
  });
  return root.toString();
}

async function transformJs(code, stats, label) {
  try {
    const result = await transform(code, {
      loader: 'js',
      target: TARGET,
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
    cssParseSkipped: []
  };
  const files = walk(outputDir);

  for (const file of files) {
    const relative = path.relative(outputDir, file).split(path.sep).join('/');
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

    html = html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi, (whole, open, css, close) => {
      const next = transformCss(css, stats, relative + '#inline-style-' + stats.inlineStyles);
      stats.inlineStyles += 1;
      if (next !== css) changed = true;
      return open + next + close;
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