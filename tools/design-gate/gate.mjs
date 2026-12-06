#!/usr/bin/env node
/*
 * ARCH-003 V2.0 / UI-009 — design debt ratchet and governance gate.
 *
 * No third-party dependencies. The scanner is intentionally conservative:
 * unreadable inputs, broken symlinks, missing declared resources and an
 * incomplete source set are operational failures (exit 2), never a green run.
 *
 * Existing debt is keyed by rule + exact repository-relative path + stable
 * literal/layer signature. Counts may decrease; a new file, new value, higher
 * occurrence count, expired whitelist or broad exception fails closed.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
export const defaultRoot = path.resolve(here, '../..');
export const defaultBaseline = path.join(here, 'design-debt.json');
export const schemaPath = path.join(here, 'spec.schema.json');
export const RULES = Object.freeze([
  'forbidden-page-scale',
  'duplicate-inset',
  'illegal-layer',
  'undeclared-literal',
  'duplicate-style-family'
]);
const SOURCE_EXTENSIONS = new Set(['.html', '.css', '.js', '.mjs', '.cjs']);
const SKIP_DIRECTORIES = new Set([
  '.git', '.github', 'node_modules', 'dist', '.wrangler', 'test-results',
  'coverage', 'artifacts', 'tests'
]);
const PRIVATE_ROOT_DIRECTORIES = new Set(['worker', 'scripts']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_PROPERTY = /^(?:color|background|background-color|background-image|border(?:-[a-z]+)?|outline(?:-color)?|fill|stroke|box-shadow|text-shadow|caret-color|-webkit-text-fill-color)$/i;
const PAGE_SCALE_SELECTOR = /^(?:html|body|#app|#phone|\.phone-mockup|\.phone-screen|\.app-shell|\[data-mao-app\]|\[data-mao-shell-viewport\])(?:[.:#[\]][\s\S]*)?$/i;

export class GateOperationalError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = 'GateOperationalError';
    this.details = details;
  }
}

function posix(value) {
  return value.split(path.sep).join('/').replace(/^\.\//, '');
}

function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeSpace(value) {
  return String(value || '').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\s+/g, ' ').trim();
}

function parseDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

function todayString(now = new Date()) {
  if (typeof now === 'string') return now;
  return now.toISOString().slice(0, 10);
}

function isExpired(expiresOn, now) {
  const expiry = parseDate(expiresOn);
  const today = parseDate(todayString(now));
  if (!expiry || !today) return true;
  return today.getTime() > expiry.getTime();
}

/* --------------------------------------------------------------------------
 * Minimal JSON Schema 2020-12 validator for the local schema.
 * Supports the keywords used by spec.schema.json, including local $ref/oneOf.
 * ------------------------------------------------------------------------ */

export function validateJsonSchema(instance, schema, rootSchema = schema, pointer = '$', errors = []) {
  if (!schema || typeof schema !== 'object') return errors;
  if (schema.$ref) {
    const ref = schema.$ref;
    if (!ref.startsWith('#/')) {
      errors.push({ path: pointer, code: 'UNSUPPORTED_SCHEMA_REF', message: ref });
      return errors;
    }
    let target = rootSchema;
    for (const part of ref.slice(2).split('/')) {
      target = target?.[part.replace(/~1/g, '/').replace(/~0/g, '~')];
    }
    if (!target) {
      errors.push({ path: pointer, code: 'BROKEN_SCHEMA_REF', message: ref });
      return errors;
    }
    validateJsonSchema(instance, target, rootSchema, pointer, errors);
  }
  if (schema.oneOf) {
    const matches = [];
    for (const candidate of schema.oneOf) {
      const candidateErrors = [];
      validateJsonSchema(instance, candidate, rootSchema, pointer, candidateErrors);
      if (!candidateErrors.length) matches.push(candidate);
    }
    if (matches.length !== 1) {
      errors.push({ path: pointer, code: matches.length ? 'AMBIGUOUS_ONE_OF' : 'NO_ONE_OF_MATCH', message: `matched ${matches.length} schemas` });
    }
  }
  if (schema.const !== undefined && stable(instance) !== stable(schema.const)) {
    errors.push({ path: pointer, code: 'CONST_MISMATCH', message: `must equal ${stable(schema.const)}` });
  }
  if (schema.enum && !schema.enum.some(value => stable(value) === stable(instance))) {
    errors.push({ path: pointer, code: 'ENUM_MISMATCH', message: `must be one of ${schema.enum.join(', ')}` });
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = instance === null ? 'null' : Array.isArray(instance) ? 'array' : Number.isInteger(instance) ? 'integer' : typeof instance;
    if (!types.some(type => type === actual || (type === 'number' && actual === 'integer'))) {
      errors.push({ path: pointer, code: 'TYPE_MISMATCH', message: `expected ${types.join('|')}, got ${actual}` });
      return errors;
    }
  }
  if (typeof instance === 'string') {
    if (schema.minLength !== undefined && instance.length < schema.minLength) errors.push({ path: pointer, code: 'MIN_LENGTH', message: `length < ${schema.minLength}` });
    if (schema.maxLength !== undefined && instance.length > schema.maxLength) errors.push({ path: pointer, code: 'MAX_LENGTH', message: `length > ${schema.maxLength}` });
    if (schema.pattern && !new RegExp(schema.pattern).test(instance)) errors.push({ path: pointer, code: 'PATTERN_MISMATCH', message: `does not match ${schema.pattern}` });
    if (schema.format === 'date' && !parseDate(instance)) errors.push({ path: pointer, code: 'INVALID_DATE', message: 'expected a real YYYY-MM-DD date' });
  }
  if (typeof instance === 'number' && Number.isFinite(instance)) {
    if (schema.minimum !== undefined && instance < schema.minimum) errors.push({ path: pointer, code: 'MINIMUM', message: `must be >= ${schema.minimum}` });
  }
  if (Array.isArray(instance)) {
    if (schema.minItems !== undefined && instance.length < schema.minItems) errors.push({ path: pointer, code: 'MIN_ITEMS', message: `expected at least ${schema.minItems}` });
    if (schema.uniqueItems && new Set(instance.map(stable)).size !== instance.length) errors.push({ path: pointer, code: 'DUPLICATE_ITEMS', message: 'items must be unique' });
    if (schema.items) instance.forEach((item, index) => validateJsonSchema(item, schema.items, rootSchema, `${pointer}[${index}]`, errors));
  }
  if (instance && typeof instance === 'object' && !Array.isArray(instance)) {
    if (schema.required) {
      for (const key of schema.required) {
        if (!Object.prototype.hasOwnProperty.call(instance, key)) errors.push({ path: `${pointer}.${key}`, code: 'MISSING_REQUIRED', message: `${key} is required` });
      }
    }
    const properties = schema.properties || {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(instance)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) errors.push({ path: `${pointer}.${key}`, code: 'ADDITIONAL_PROPERTY', message: `${key} is not allowed` });
      }
    } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
      for (const key of Object.keys(instance)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) validateJsonSchema(instance[key], schema.additionalProperties, rootSchema, `${pointer}.${key}`, errors);
      }
    }
    for (const [key, child] of Object.entries(properties)) {
      if (Object.prototype.hasOwnProperty.call(instance, key)) validateJsonSchema(instance[key], child, rootSchema, `${pointer}.${key}`, errors);
    }
  }
  if (schema.not) {
    const notErrors = [];
    validateJsonSchema(instance, schema.not, rootSchema, pointer, notErrors);
    if (!notErrors.length) errors.push({ path: pointer, code: 'FORBIDDEN_VALUE', message: 'matches forbidden schema' });
  }
  return errors;
}

/* --------------------------------------------------------------------------
 * Source collection and lightweight CSS/HTML/JS scanning.
 * ------------------------------------------------------------------------ */

export function collectSources(root) {
  const files = [];
  const html = [];
  function walk(abs, rel) {
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch (error) {
      throw new GateOperationalError(`Cannot scan ${rel || '.'}: ${error.message}`);
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      if (!rel && PRIVATE_ROOT_DIRECTORIES.has(entry.name)) continue;
      if (childRel === 'tools/design-gate') continue;
      const childAbs = path.join(abs, entry.name);
      let stat;
      try { stat = fs.lstatSync(childAbs); }
      catch (error) { throw new GateOperationalError(`Cannot stat ${childRel}: ${error.message}`); }
      if (stat.isSymbolicLink()) throw new GateOperationalError(`Symbolic link in scan tree is not allowed: ${childRel}`);
      if (stat.isDirectory()) {
        walk(childAbs, childRel);
        continue;
      }
      if (!stat.isFile()) throw new GateOperationalError(`Unsupported non-file entry: ${childRel}`);
      const extension = path.extname(entry.name).toLowerCase();
      if (!SOURCE_EXTENSIONS.has(extension)) continue;
      files.push(childRel);
      if (extension === '.html') html.push(childRel);
    }
  }
  const rootAbs = path.resolve(root);
  if (!fs.existsSync(rootAbs) || !fs.statSync(rootAbs).isDirectory()) {
    throw new GateOperationalError(`Scan root is not a directory: ${root}`);
  }
  walk(rootAbs, '');
  files.sort();
  html.sort();
  if (!files.length || !html.length) throw new GateOperationalError('Incomplete scan: no source/HTML candidates discovered');
  return { root: rootAbs, files, html };
}

function lineAt(source, index) {
  let line = 1;
  for (let i = 0; i < index; i++) if (source.charCodeAt(i) === 10) line++;
  return line;
}

function splitTopLevel(value, delimiter = ',') {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === delimiter && depth === 0) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts;
}

function parseDeclarations(body) {
  const declarations = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let i = 0; i <= body.length; i++) {
    const ch = body[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if ((ch === ';' && depth === 0) || i === body.length) {
      const statement = body.slice(start, i);
      const colon = statement.indexOf(':');
      if (colon > 0) {
        const property = normalizeSpace(statement.slice(0, colon));
        const value = statement.slice(colon + 1).trim();
        if (property && value && !property.startsWith('@')) declarations.push({ property, value });
      }
      start = i + 1;
    }
  }
  return declarations;
}

function findClosingBrace(source, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) return source.length - 1;
      i = end + 1;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export function parseCss(source, file, baseLine = 1) {
  const rules = [];
  function region(start, end, inMedia) {
    let cursor = start;
    while (cursor < end) {
      while (cursor < end && /\s/.test(source[cursor])) cursor++;
      if (cursor >= end) break;
      if (source.startsWith('/*', cursor)) {
        const close = source.indexOf('*/', cursor + 2);
        cursor = close < 0 ? end : close + 2;
        continue;
      }
      const headerStart = cursor;
      let quote = null;
      let parens = 0;
      while (cursor < end) {
        const ch = source[cursor];
        if (quote) {
          if (ch === '\\') cursor++;
          else if (ch === quote) quote = null;
        } else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '(') parens++;
        else if (ch === ')') parens = Math.max(0, parens - 1);
        else if (ch === '{' && parens === 0) break;
        else if (ch === '}' && parens === 0) break;
        else if (ch === ';' && parens === 0) break;
        cursor++;
      }
      if (cursor >= end || source[cursor] === ';' || source[cursor] === '}') {
        cursor++;
        continue;
      }
      const open = cursor;
      const close = findClosingBrace(source, open);
      if (close < 0 || close > end) break;
      const header = normalizeSpace(source.slice(headerStart, open));
      const body = source.slice(open + 1, close);
      if (/^@(?:media|supports|layer|container|scope)\b/i.test(header)) {
        region(open + 1, close, inMedia || /^@media\b/i.test(header));
      } else if (/^@(?:-webkit-)?keyframes\b/i.test(header)) {
        region(open + 1, close, inMedia);
      } else if (header) {
        const selectors = splitTopLevel(header).map(normalizeSpace).filter(Boolean);
        const declarations = parseDeclarations(body);
        if (selectors.length && declarations.length) {
          rules.push({
            file,
            line: baseLine + lineAt(source, headerStart) - 1,
            selectors,
            declarations,
            media: inMedia,
            signature: crypto.createHash('sha1').update(header + '{' + declarations.map(d => d.property + ':' + normalizeSpace(d.value)).join(';') + '}').digest('hex').slice(0, 16)
          });
        }
      }
      cursor = close + 1;
    }
  }
  region(0, source.length, false);
  return rules;
}

function isPageScaleSelector(selector) {
  const complex = normalizeSpace(selector);
  const parts = complex.split(/\s*[>+~]\s*|\s+/).filter(Boolean);
  const subject = parts.at(-1) || complex;
  return PAGE_SCALE_SELECTOR.test(subject);
}

function scaleViolation(property, value) {
  const normalized = normalizeSpace(value).toLowerCase();
  if (property === 'zoom') {
    if (/^(?:1|100%|normal)$/.test(normalized)) return null;
    return normalized;
  }
  if (property !== 'transform') return null;
  const matches = [...normalized.matchAll(/scale(?:x|y|z)?\(\s*([^)]+)\s*\)/g)];
  const bad = matches.filter(match => {
    const arg = match[1].trim();
    return arg !== '1' && arg !== '100%';
  });
  return bad.length ? bad.map(match => match[0]).join(' ') : null;
}

function safeInsetOccurrences(value, edge) {
  const env = new RegExp(`env\\(\\s*safe-area-inset-${edge}\\b`, 'gi');
  const mao = new RegExp(`var\\(\\s*--mao-inset-${edge}\\b`, 'gi');
  return (value.match(env) || []).length + (value.match(mao) || []).length;
}

function literalMatches(property, value) {
  const prop = property.toLowerCase();
  const result = [];
  const normalized = normalizeSpace(value);
  if (prop === 'font-size' && /\d(?:\.\d+)?px\b/i.test(normalized) && !/clamp\(/i.test(normalized)) {
    result.push({ kind: 'font-size', value: normalized });
  }
  if ((prop === 'border-radius' || prop.endsWith('-radius')) && /\d(?:\.\d+)?px\b/i.test(normalized)) {
    result.push({ kind: 'radius', value: normalized });
  }
  if (COLOR_PROPERTY.test(prop) || prop.startsWith('--')) {
    const colors = normalized.match(/#[\da-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi) || [];
    for (const color of colors) result.push({ kind: 'color', value: normalizeSpace(color).toLowerCase() });
  }
  return result;
}

function makeFinding(rule, file, line, selector, value, extra = {}) {
  return {
    rule,
    path: file,
    line,
    selector: selector || null,
    value: value === undefined ? null : String(value),
    ...extra
  };
}

function scanCssRules(rules, specForApp) {
  const findings = [];
  for (const rule of rules) {
    for (const selector of rule.selectors) {
      for (const declaration of rule.declarations) {
        const property = declaration.property.toLowerCase();
        const value = declaration.value;
        if ((property === 'zoom' || property === 'transform') && isPageScaleSelector(selector)) {
          const bad = scaleViolation(property, value);
          if (bad) findings.push(makeFinding('forbidden-page-scale', rule.file, rule.line, selector, bad, { property }));
        }
        if (property === 'z-index') {
          const number = Number.parseFloat(value);
          if (Number.isFinite(number) && number > 9999) {
            findings.push(makeFinding('illegal-layer', rule.file, rule.line, selector, String(number), { property }));
          }
        }
        for (const edge of ['top', 'right', 'bottom', 'left']) {
          const occurrences = safeInsetOccurrences(value, edge);
          if (occurrences >= 2) {
            findings.push(makeFinding('duplicate-inset', rule.file, rule.line, selector, `${edge}:${normalizeSpace(value)}`, { edge, property }));
          }
        }
        const literals = literalMatches(property, value);
        if (!literals.length) continue;
        const spec = specForApp(rule.file);
        for (const literal of literals) {
          if (property.startsWith('--')) {
            const declaredTokens = new Set([
              ...(spec?.theme?.variables || []),
              ...(spec?.color?.semanticTokens || [])
            ]);
            if (declaredTokens.has(property)) continue;
          }
          const allowed = (spec?.literalAllowlist || []).some(entry =>
            entry.kind === literal.kind && entry.value === literal.value &&
            entry.selectors.some(scope => scope === selector || scope === rule.file)
          );
          if (!allowed) {
            findings.push(makeFinding('undeclared-literal', rule.file, rule.line, selector, literal.value, {
              kind: literal.kind,
              property
            }));
          }
        }
      }
    }
  }
  return findings;
}

function scanJavaScript(source, file, baseLine = 1) {
  const findings = [];
  const add = (rule, index, selector, value, extra = {}) => {
    const line = baseLine + lineAt(source, index) - 1;
    findings.push(makeFinding(rule, file, line, selector, value, extra));
  };
  const patterns = [
    {
      rule: 'forbidden-page-scale',
      re: /\b(?:document\.(?:documentElement|body)|window\.(?:documentElement|body)|root|html|body)\.style\.(zoom|transform)\s*=\s*(['"`])([\s\S]*?)\2/g,
      handle(match, index) {
        const bad = scaleViolation(match[1], match[3]);
        if (bad) add('forbidden-page-scale', index, 'javascript:root-style', bad, { property: match[1] });
      }
    },
    {
      rule: 'forbidden-page-scale',
      re: /\b(?:document\.(?:documentElement|body)|root)\.style\.setProperty\(\s*(['"])(zoom|transform)\1\s*,\s*(['"])([\s\S]*?)\3/g,
      handle(match, index) {
        const bad = scaleViolation(match[2], match[4]);
        if (bad) add('forbidden-page-scale', index, 'javascript:root-setProperty', bad, { property: match[2] });
      }
    },
    {
      rule: 'illegal-layer',
      re: /\b(?:[A-Za-z_$][\w$]*\.)?style\.zIndex\s*=\s*(['"]?)(\d{5,})\1/g,
      handle(match, index) {
        if (Number(match[2]) > 9999) add('illegal-layer', index, 'javascript:style.zIndex', match[2], { property: 'z-index' });
      }
    },
    {
      rule: 'undeclared-literal',
      re: /\b(?:[A-Za-z_$][\w$]*\.)?style\.(fontSize|borderRadius|color|backgroundColor|fill|stroke)\s*=\s*(['"`])([\s\S]*?)\2/g,
      handle(match, index) {
        const property = { fontSize: 'font-size', borderRadius: 'border-radius', backgroundColor: 'background-color' }[match[1]] || match[1];
        for (const literal of literalMatches(property, match[3])) {
          add('undeclared-literal', index, 'javascript:style.' + match[1], literal.value, { kind: literal.kind, property });
        }
      }
    },
    {
      rule: 'undeclared-literal',
      re: /\b(fontSize|borderRadius|color|backgroundColor|fillStyle|strokeStyle)\s*:\s*(['"`])([\s\S]*?)\2/g,
      handle(match, index) {
        const property = { fontSize: 'font-size', borderRadius: 'border-radius', backgroundColor: 'background-color', fillStyle: 'fill', strokeStyle: 'stroke' }[match[1]] || match[1];
        for (const literal of literalMatches(property, match[3])) {
          add('undeclared-literal', index, 'javascript:object.' + match[1], literal.value, { kind: literal.kind, property });
        }
      }
    }
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern.re)) pattern.handle(match, match.index);
  }
  return findings;
}

function inlineTagSelector(tag, attrs) {
  const id = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i)?.[1];
  if (id) return `${tag}#${id}`;
  const classes = attrs.match(/\bclass\s*=\s*["']([^"']+)["']/i)?.[1]?.trim().split(/\s+/).filter(Boolean);
  return tag + (classes?.length ? '.' + classes.join('.') : '');
}

export function scanSources(root, options = {}) {
  const collected = options.files ? { root: path.resolve(root), files: options.files, html: options.files.filter(f => f.endsWith('.html')) } : collectSources(root);
  const specs = options.specs || [];
  const specForApp = file => {
    const appId = appIdForPath(file);
    return specs.find(spec => spec.appId === appId) || null;
  };
  const findings = [];
  const cssRules = [];
  for (const file of collected.files) {
    const abs = path.join(collected.root, file);
    let source;
    try { source = fs.readFileSync(abs, 'utf8'); }
    catch (error) { throw new GateOperationalError(`Cannot read ${file}: ${error.message}`); }
    const extension = path.extname(file).toLowerCase();
    if (extension === '.css') {
      const rules = parseCss(source, file);
      cssRules.push(...rules);
      findings.push(...scanCssRules(rules, specForApp));
    } else if (extension === '.js' || extension === '.mjs' || extension === '.cjs') {
      findings.push(...scanJavaScript(source, file));
    } else if (extension === '.html') {
      for (const match of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
        const line = lineAt(source, match.index);
        const rules = parseCss(match[1], file, line);
        cssRules.push(...rules);
        findings.push(...scanCssRules(rules, specForApp));
      }
      for (const match of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (/\bsrc\s*=|\btype\s*=\s*["'](?:module|application\/json|text\/template)["']/i.test(match[1])) continue;
        const line = lineAt(source, match.index + match[0].indexOf(match[2]));
        findings.push(...scanJavaScript(match[2], file, line));
      }
      for (const match of source.matchAll(/<([a-zA-Z][\w:-]*)\b([^>]*\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*)>/gi)) {
        const declarations = parseDeclarations(match[3] ?? match[4] ?? '');
        const selector = inlineTagSelector(match[1], match[2]);
        const line = lineAt(source, match.index);
        const rule = { file, line, selectors: [selector], declarations, media: false };
        findings.push(...scanCssRules([rule], specForApp));
      }
    }
  }
  findings.push(...findDuplicateStyleFamilies(cssRules));
  const seen = new Set();
  const deduped = findings.filter(finding => {
    const key = stable(finding);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => `${a.path}:${a.line}:${a.rule}:${a.value}`.localeCompare(`${b.path}:${b.line}:${b.rule}:${b.value}`));
  return { ...collected, findings: deduped };
}

function findDuplicateStyleFamilies(rules) {
  const groups = new Map();
  for (const rule of rules) {
    if (!rule.signature || rule.declarations.length < 4) continue;
    const app = appIdForPath(rule.file);
    const key = `${app}\0${rule.signature}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(rule);
  }
  const findings = [];
  for (const [key, occurrences] of groups) {
    const distinctFiles = new Set(occurrences.map(rule => rule.file));
    if (distinctFiles.size < 2) continue;
    occurrences.slice(1).forEach(rule => {
      findings.push(makeFinding('duplicate-style-family', rule.file, rule.line, rule.selectors[0], key.split('\0')[1], {
        duplicateOf: occurrences[0].file
      }));
    });
  }
  return findings;
}

export function appIdForPath(file) {
  const normalized = posix(file);
  if (normalized.startsWith('apps/settings/')) return 'settings';
  if (normalized === 'index.html' || normalized.startsWith('desktop/')) return 'desktop';
  return normalized.split('/')[0];
}

export function findingSignature(finding) {
  switch (finding.rule) {
    case 'undeclared-literal': return `${finding.kind}:${finding.value}`;
    case 'forbidden-page-scale': return `${finding.property || 'scale'}:${finding.value}`;
    case 'duplicate-inset': return `${finding.edge || 'inset'}:${finding.value}`;
    case 'illegal-layer': return `z-index:${finding.value}`;
    case 'duplicate-style-family': return `family:${finding.value}`;
    default: return String(finding.value || finding.rule);
  }
}

/* --------------------------------------------------------------------------
 * Specifications, manifests and exact exception scopes.
 * ------------------------------------------------------------------------ */

function readJson(file, label) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') throw new GateOperationalError(`Missing ${label}: ${file}`);
    const parseError = new Error(`Invalid JSON in ${label} ${file}: ${error.message}`);
    parseError.code = 'INVALID_JSON';
    throw parseError;
  }
}

function isSafeRepoPath(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return false;
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value)) return false;
  if (/(?:^|\/)\.\.(?:\/|$)/.test(value)) return false;
  try { decodeURIComponent(value); } catch { return false; }
  return true;
}

function resourcePaths(value) {
  if (!value) return [];
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(resourcePaths);
  if (typeof value === 'object') {
    if (value.src || value.url || value.href || value.path) return [value.src || value.url || value.href || value.path];
    return Object.values(value).flatMap(resourcePaths);
  }
  return [];
}

export function validateExceptionScopes(exceptions, now, allowedRules = RULES) {
  const errors = [];
  for (const [index, exception] of (exceptions || []).entries()) {
    const pointer = `exceptions[${index}]`;
    if (!exception || typeof exception !== 'object') { errors.push({ path: pointer, code: 'INVALID_EXCEPTION' }); continue; }
    for (const field of ['reason', 'owner', 'scope', 'expiresOn', 'rule', 'path']) {
      if (typeof exception[field] !== 'string' || !exception[field].trim()) {
        errors.push({ path: `${pointer}.${field}`, code: 'MISSING_EXCEPTION_FIELD', message: `${field} is required` });
      }
    }
    if (!allowedRules.includes(exception.rule)) errors.push({ path: `${pointer}.rule`, code: 'UNKNOWN_RULE', message: exception.rule });
    if (!isSafeRepoPath(exception.path) || /[*?]/.test(exception.path)) {
      errors.push({ path: `${pointer}.path`, code: 'BROAD_OR_UNSAFE_EXCEPTION', message: 'path must be one exact repository-relative file' });
    }
    if (exception.selector !== undefined && (typeof exception.selector !== 'string' || !exception.selector.trim() || exception.selector.includes('**'))) {
      errors.push({ path: `${pointer}.selector`, code: 'BROAD_SELECTOR_EXCEPTION', message: 'selector must be exact' });
    }
    if (exception.value !== undefined && typeof exception.value !== 'string') {
      errors.push({ path: `${pointer}.value`, code: 'INVALID_EXCEPTION_VALUE' });
    }
    if (exception.value === undefined && exception.selector === undefined) {
      errors.push({ path: pointer, code: 'BROAD_EXCEPTION', message: 'an exception must constrain value or exact selector' });
    }
    if (exception.maxCount !== undefined && (!Number.isInteger(exception.maxCount) || exception.maxCount < 1)) {
      errors.push({ path: `${pointer}.maxCount`, code: 'INVALID_MAX_COUNT' });
    }
    if (exception.value === undefined && exception.maxCount === undefined) {
      errors.push({ path: `${pointer}.maxCount`, code: 'MAX_COUNT_REQUIRED', message: 'selector-only exceptions require maxCount' });
    }
    if (!parseDate(exception.expiresOn)) errors.push({ path: `${pointer}.expiresOn`, code: 'INVALID_EXPIRY' });
    else if (isExpired(exception.expiresOn, now)) errors.push({ path: `${pointer}.expiresOn`, code: 'EXCEPTION_EXPIRED', message: exception.expiresOn });
  }
  return errors;
}

function loadRegistry(root) {
  const registryFile = path.join(root, 'shared/design-runtime/registry.js');
  const source = fs.readFileSync(registryFile, 'utf8');
  const context = { console, Date, Promise, WeakSet, Map, Set, Object, Array, JSON, Number, String, RegExp, Error, Symbol };
  context.window = context;
  context.globalThis = context;
  runInNewContext(source, context, { filename: registryFile });
  if (!context.MaoDesignRegistry) throw new Error('registry did not export MaoDesignRegistry');
  return context.MaoDesignRegistry;
}

export function validateSpecifications(root, options = {}) {
  const now = options.now || new Date();
  const schema = options.schema || readJson(schemaPath, 'spec.schema.json');
  const errors = [];
  const specs = [];
  const manifests = [];
  const specFiles = ['settings/design/design.spec.json', 'tutorial/design/design.spec.json'];
  for (const rel of specFiles) {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) {
      if (options.requireGovernance) errors.push({ path: rel, code: 'MISSING_SPEC' });
      continue;
    }
    let spec;
    try { spec = readJson(abs, 'design spec'); }
    catch (error) { errors.push({ path: rel, code: error.code || 'INVALID_JSON', message: error.message }); continue; }
    specs.push({ ...spec, __file: rel });
    const schemaErrors = validateJsonSchema(spec, schema);
    errors.push(...schemaErrors.map(error => ({ ...error, path: `${rel}${error.path}` })));
    const appId = rel.split('/')[0];
    if (spec.appId !== appId) errors.push({ path: `${rel}.appId`, code: 'APP_ID_MISMATCH', message: `expected ${appId}` });
    if (spec.activeDesignVersion !== spec.designVersion) {
      const active = (spec.versions || []).find(version => version.active);
      if (!active || active.designVersion !== spec.activeDesignVersion) {
        errors.push({ path: `${rel}.activeDesignVersion`, code: 'ACTIVE_VERSION_MISMATCH' });
      }
    }
    if (spec.supportedThemes && spec.theme?.allowedThemes && stable([...spec.supportedThemes].sort()) !== stable([...spec.theme.allowedThemes].sort())) {
      errors.push({ path: `${rel}.supportedThemes`, code: 'THEME_WHITELIST_MISMATCH' });
    }
    if (spec.theme?.defaultTheme && !spec.supportedThemes?.includes(spec.theme.defaultTheme)) {
      errors.push({ path: `${rel}.theme.defaultTheme`, code: 'DEFAULT_THEME_NOT_ALLOWED' });
    }
    errors.push(...validateExceptionScopes(spec.exceptions, now).map(error => ({ ...error, path: `${rel}${error.path}` })));
    for (const [index, allow] of (spec.literalAllowlist || []).entries()) {
      if (!allow.selectors?.length || allow.selectors.some(selector => selector === '**' || selector.includes('*'))) {
        errors.push({ path: `${rel}.literalAllowlist[${index}].selectors`, code: 'BROAD_LITERAL_ALLOWLIST', message: 'use exact selectors or exact file paths; no wildcard' });
      }
    }
    const checkResource = (resource, baseDir, label) => {
      if (!isSafeRepoPath(resource)) {
        errors.push({ path: `${rel}.${label}`, code: 'UNSAFE_RESOURCE_PATH', message: String(resource) });
        return;
      }
      const absResource = path.resolve(baseDir, resource.split('/').join(path.sep));
      if (!absResource.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(absResource) || !fs.statSync(absResource).isFile()) {
        errors.push({ path: `${rel}.${label}`, code: 'MISSING_RESOURCE', message: resource });
      }
    };
    for (const resource of spec.resources?.assets || []) checkResource(resource, root, 'resources.assets');
    checkResource(spec.resources?.spec || rel, root, 'resources.spec');
    for (const field of ['entry', 'styles', 'scripts', 'components', 'componentsResources']) {
      for (const resource of resourcePaths(spec[field])) checkResource(resource, path.dirname(abs), field);
    }
    for (const page of spec.frozenPages || []) {
      if (!fs.existsSync(path.join(root, page.path))) errors.push({ path: `${rel}.frozenPages`, code: 'MISSING_FROZEN_PAGE', message: page.path });
    }
    for (const feature of spec.featureMap || []) {
      for (const surface of feature.surfaces || []) {
        const pagePath = String(surface).split('#')[0].split('?')[0];
        if (pagePath.endsWith('.html') && !fs.existsSync(path.join(root, pagePath))) {
          errors.push({ path: `${rel}.featureMap`, code: 'MISSING_FEATURE_SURFACE', message: surface });
        }
      }
    }
    if (spec.versions) {
      const seenVersions = new Set();
      const seenManifests = new Set();
      let activeCount = 0;
      for (const [index, version] of spec.versions.entries()) {
        if (seenVersions.has(version.designVersion)) errors.push({ path: `${rel}.versions[${index}]`, code: 'DUPLICATE_DESIGN_VERSION', message: version.designVersion });
        if (seenManifests.has(version.manifest)) errors.push({ path: `${rel}.versions[${index}]`, code: 'DUPLICATE_MANIFEST', message: version.manifest });
        seenVersions.add(version.designVersion);
        seenManifests.add(version.manifest);
        if (version.active) activeCount++;
        if ((version.lifecycle === 'active') !== version.active) {
          errors.push({ path: `${rel}.versions[${index}]`, code: 'LIFECYCLE_ACTIVE_MISMATCH' });
        }
        const manifestRel = version.manifest;
        const manifestAbs = path.join(root, manifestRel);
        if (!fs.existsSync(manifestAbs)) {
          errors.push({ path: `${rel}.versions[${index}].manifest`, code: 'MISSING_MANIFEST', message: manifestRel });
          continue;
        }
        let manifest;
        try { manifest = readJson(manifestAbs, 'version manifest'); }
        catch (error) { errors.push({ path: manifestRel, code: error.code || 'INVALID_JSON', message: error.message }); continue; }
        manifests.push({ manifest, rel: manifestRel, appId, version });
        const manifestSchemaErrors = validateJsonSchema(manifest, schema).filter(error =>
          !error.path.startsWith('$.') || /schemaVersion|appId|designVersion|activeDesignVersion|status|lifecycle|active|ownership|shell|theme|typography|spacing|color|icons|navigation|components|layers|keyboard|accountBoundary|featureMap|frozenPages|exceptions|literalAllowlist|resources/.test(error.path)
        );
        // Version manifests intentionally contain only registry fields + lifecycle
        // metadata; the full application contract lives in design.spec.json.
        const registryOnly = validateManifestWithSchema(manifest, schema);
        errors.push(...registryOnly.map(error => ({ ...error, path: `${manifestRel}${error.path}` })));
        const manifestDir = path.dirname(manifestAbs);
        for (const field of ['entry', 'styles', 'scripts', 'components', 'assets']) {
          const value = manifest[field];
          const list = field === 'assets' ? Object.values(value || {}).flatMap(resourcePaths) : resourcePaths(value);
          for (const resource of list) checkResource(resource, manifestDir, `${manifestRel}.${field}`);
        }
      }
      if (activeCount > 1) errors.push({ path: `${rel}.versions`, code: 'MULTIPLE_ACTIVE_VERSIONS', message: `${activeCount} active versions` });
      const active = spec.versions.find(version => version.active);
      if (active && active.designVersion !== spec.activeDesignVersion) errors.push({ path: `${rel}.activeDesignVersion`, code: 'ACTIVE_VERSION_MISMATCH' });
      if (appId === 'tutorial') {
        const editorial = spec.versions.find(v => v.designVersion === '1.0.0');
        const compact = spec.versions.find(v => v.designVersion.includes('preview'));
        if (!editorial?.active || editorial.lifecycle !== 'active') errors.push({ path: rel, code: 'TUTORIAL_EDITORIAL_NOT_ACTIVE' });
        if (!compact || compact.active || !['preview', 'inactive'].includes(compact.lifecycle)) errors.push({ path: rel, code: 'TUTORIAL_COMPACT_MUST_BE_PREVIEW' });
      }
    }
  }
  const byApp = new Map();
  for (const spec of specs) {
    if (!byApp.has(spec.appId)) byApp.set(spec.appId, []);
    byApp.get(spec.appId).push(spec);
  }
  for (const [appId, appSpecs] of byApp) {
    const active = appSpecs.filter(spec => spec.active === true);
    if (active.length > 1) errors.push({ path: appId, code: 'MULTIPLE_ACTIVE_SPECS' });
  }
  for (const frozenApp of ['chat', 'forum']) {
    const frozenDir = path.join(root, frozenApp, 'design', 'versions');
    if (fs.existsSync(frozenDir)) errors.push({ path: `${frozenApp}/design/versions`, code: 'FROZEN_APP_HAS_SECOND_VERSION' });
  }
  if (options.validateRegistry !== false && specs.length) {
    try {
      const registry = options.registry || loadRegistry(root);
      for (const spec of specs) {
        const result = registry.validateManifest(spec, spec.appId);
        if (!result.ok) for (const error of result.errors) errors.push({ path: `${spec.__file}.${error.field}`, code: error.code, message: error.message });
      }
      for (const item of manifests) {
        const result = registry.validateManifest(item.manifest, item.appId);
        if (!result.ok) for (const error of result.errors) errors.push({ path: `${item.rel}.${error.field}`, code: error.code, message: error.message });
      }
    } catch (error) {
      throw new GateOperationalError(`Registry validation unavailable: ${error.message}`);
    }
  }
  return { errors, specs, manifests };
}

function validateManifestWithSchema(manifest, schema) {
  // The registry remains authoritative. These checks additionally reject
  // unsafe paths and missing required registry fields without requiring the
  // full UI template in every immutable version manifest.
  const errors = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return [{ path: '$', code: 'INVALID_MANIFEST' }];
  }
  const required = ['appId', 'designVersion', 'shellContractVersion', 'themeSchemaVersion', 'entry', 'supportedThemes', 'businessContracts'];
  for (const field of required) if (manifest[field] === undefined) errors.push({ path: `$.${field}`, code: 'MISSING_REQUIRED' });
  if (manifest.appId !== undefined) errors.push(...validateJsonSchema(manifest.appId, schema.$defs.appId, schema, '$.appId'));
  if (manifest.designVersion !== undefined) errors.push(...validateJsonSchema(manifest.designVersion, schema.$defs.semver, schema, '$.designVersion'));
  if (manifest.supportedThemes !== undefined) {
    if (!Array.isArray(manifest.supportedThemes) || !manifest.supportedThemes.length) errors.push({ path: '$.supportedThemes', code: 'INVALID_THEMES' });
    else if (new Set(manifest.supportedThemes).size !== manifest.supportedThemes.length) errors.push({ path: '$.supportedThemes', code: 'DUPLICATE_THEME' });
  }
  if (manifest.businessContracts !== undefined && (!Array.isArray(manifest.businessContracts) || !manifest.businessContracts.length)) {
    errors.push({ path: '$.businessContracts', code: 'INVALID_BUSINESS_CONTRACTS' });
  }
  for (const resource of resourcePaths(manifest.entry)) {
    if (!isSafeRepoPath(resource)) errors.push({ path: '$.entry', code: 'UNSAFE_RESOURCE_PATH', message: resource });
  }
  return errors;
}

export function validateMigrationMatrix(root, html, options = {}) {
  const errors = [];
  const matrixRel = 'docs/design/MIGRATION_MATRIX.md';
  const platformRel = 'docs/design/PLATFORM_MATRIX.md';
  if (options.requireGovernance && !fs.existsSync(path.join(root, matrixRel))) {
    errors.push({ path: matrixRel, code: 'MISSING_MIGRATION_MATRIX' });
    return errors;
  }
  if (!fs.existsSync(path.join(root, matrixRel))) return errors;
  const text = fs.readFileSync(path.join(root, matrixRel), 'utf8');
  const listed = [...text.matchAll(/`((?:[^`\n]+\/)?[^`\n]+\.html)`/g)].map(match => match[1].replace(/^\.\//, ''));
  const counts = new Map();
  for (const file of listed) counts.set(file, (counts.get(file) || 0) + 1);
  for (const file of html) {
    if (!counts.has(file)) errors.push({ path: matrixRel, code: 'HTML_CANDIDATE_NOT_IN_MATRIX', message: file });
    else if (counts.get(file) !== 1) errors.push({ path: matrixRel, code: 'DUPLICATE_MATRIX_ENTRY', message: `${file}: ${counts.get(file)}` });
  }
  for (const file of counts.keys()) {
    if (!html.includes(file)) errors.push({ path: matrixRel, code: 'MATRIX_ENTRY_NOT_AN_HTML_CANDIDATE', message: file });
  }
  if (options.expectedHtmlCandidates !== undefined && html.length !== options.expectedHtmlCandidates) {
    errors.push({ path: matrixRel, code: 'HTML_CANDIDATE_COUNT_CHANGED', message: `expected ${options.expectedHtmlCandidates}, discovered ${html.length}; update the matrix and explicit count after review` });
  }
  if (!/不是用户可达|非用户可达|not the user-reachable/i.test(text)) errors.push({ path: matrixRel, code: 'MISSING_REACHABILITY_BOUNDARY' });
  if (options.requireGovernance && !fs.existsSync(path.join(root, platformRel))) errors.push({ path: platformRel, code: 'MISSING_PLATFORM_MATRIX' });
  return errors;
}

/* --------------------------------------------------------------------------
 * Debt ratchet.
 * ------------------------------------------------------------------------ */

export function validateDebtBaseline(baseline, now) {
  const errors = [];
  if (!baseline || typeof baseline !== 'object' || !Array.isArray(baseline.entries)) {
    return { errors: [{ path: 'baseline', code: 'INVALID_BASELINE', message: 'entries array is required' }], map: new Map() };
  }
  const map = new Map();
  for (const [index, entry] of baseline.entries.entries()) {
    const pointer = `entries[${index}]`;
    for (const field of ['rule', 'path', 'reason', 'owner', 'scope', 'expiresOn']) {
      if (typeof entry[field] !== 'string' || !entry[field].trim()) errors.push({ path: `${pointer}.${field}`, code: 'MISSING_DEBT_FIELD', message: `${field} is required` });
    }
    if (!RULES.includes(entry.rule)) errors.push({ path: `${pointer}.rule`, code: 'UNKNOWN_RULE' });
    if (!isSafeRepoPath(entry.path) || /[*?]/.test(entry.path)) errors.push({ path: `${pointer}.path`, code: 'BROAD_DEBT_SCOPE', message: 'exact file required' });
    if (!parseDate(entry.expiresOn)) errors.push({ path: `${pointer}.expiresOn`, code: 'INVALID_EXPIRY' });
    else if (isExpired(entry.expiresOn, now)) errors.push({ path: `${pointer}.expiresOn`, code: 'DEBT_EXPIRED', message: `${entry.rule} ${entry.path} expired ${entry.expiresOn}` });
    if (!entry.counts || typeof entry.counts !== 'object' || Array.isArray(entry.counts)) {
      errors.push({ path: `${pointer}.counts`, code: 'INVALID_DEBT_COUNTS' });
      continue;
    }
    for (const [signature, count] of Object.entries(entry.counts)) {
      if (!signature || !Number.isInteger(count) || count < 0) errors.push({ path: `${pointer}.counts.${signature}`, code: 'INVALID_DEBT_COUNT' });
    }
    const key = `${entry.rule}\0${entry.path}`;
    if (map.has(key)) errors.push({ path: pointer, code: 'DUPLICATE_DEBT_ENTRY', message: key.replace('\0', ' ') });
    map.set(key, entry);
  }
  return { errors, map };
}

function exceptionAllowances(exceptions, now) {
  const validation = validateExceptionScopes(exceptions, now);
  const uses = new Map();
  return {
    errors: validation,
    consume(exception, finding) {
      if (exception.rule !== finding.rule || exception.path !== finding.path) return false;
      if (exception.selector && exception.selector !== finding.selector) return false;
      if (exception.value && exception.value !== finding.value && exception.value !== findingSignature(finding)) return false;
      const id = exception.id || stable(exception);
      const used = uses.get(id) || 0;
      const max = exception.maxCount || 1;
      if (used >= max) return false;
      uses.set(id, used + 1);
      return true;
    }
  };
}

export function evaluateDebt(findings, baseline, options = {}) {
  const now = options.now || new Date();
  const validation = validateDebtBaseline(baseline, now);
  const errors = [...validation.errors];
  const allowances = exceptionAllowances(options.exceptions || [], now);
  errors.push(...allowances.errors);
  const activeFindings = [];
  const exceptionMatches = [];
  for (const finding of findings) {
    const exception = (options.exceptions || []).find(item => allowances.consume(item, finding));
    if (exception) exceptionMatches.push({ finding, exception: exception.id || null });
    else activeFindings.push(finding);
  }
  const current = new Map();
  for (const finding of activeFindings) {
    const key = `${finding.rule}\0${finding.path}`;
    if (!current.has(key)) current.set(key, []);
    current.get(key).push(finding);
  }
  const violations = [];
  for (const [key, items] of current) {
    const entry = validation.map.get(key);
    if (!entry) {
      for (const finding of items) violations.push({ code: 'NEW_DEBT', ...finding });
      continue;
    }
    if (parseDate(entry.expiresOn) && isExpired(entry.expiresOn, now)) {
      for (const finding of items) violations.push({ code: 'DEBT_EXPIRED', ...finding });
      continue;
    }
    const counts = new Map();
    for (const finding of items) {
      const signature = findingSignature(finding);
      counts.set(signature, (counts.get(signature) || 0) + 1);
    }
    for (const [signature, count] of counts) {
      const allowed = Number(entry.counts?.[signature] || 0);
      if (count > allowed) {
        for (const finding of items.filter(item => findingSignature(item) === signature)) {
          violations.push({ code: 'DEBT_INCREASE', allowed, actual: count, signature, ...finding });
        }
      }
    }
  }
  const currentTotal = activeFindings.length;
  const baselineTotal = [...validation.map.values()].reduce((sum, entry) => sum + Object.values(entry.counts || {}).reduce((a, b) => a + b, 0), 0);
  return {
    errors,
    violations,
    exceptionMatches,
    currentTotal,
    baselineTotal,
    reducedBy: Math.max(0, baselineTotal - currentTotal),
    passed: errors.length === 0 && violations.length === 0
  };
}

export function compareBaselineMonotonic(previous, next) {
  const before = validateDebtBaseline(previous, '2000-01-01');
  const after = validateDebtBaseline(next, '2000-01-01');
  const errors = [];
  for (const error of before.errors.filter(item => item.code !== 'DEBT_EXPIRED')) errors.push({ ...error, path: `previous.${error.path}` });
  for (const error of after.errors.filter(item => item.code !== 'DEBT_EXPIRED')) errors.push({ ...error, path: `next.${error.path}` });
  for (const [key, nextEntry] of after.map) {
    const previousEntry = before.map.get(key);
    if (!previousEntry) {
      errors.push({ code: 'BASELINE_ENTRY_ADDED', path: nextEntry.path, rule: nextEntry.rule, message: 'new debt entry requires a separate approved baseline change' });
      continue;
    }
    if (nextEntry.expiresOn > previousEntry.expiresOn) {
      errors.push({ code: 'BASELINE_EXPIRY_EXTENDED', path: nextEntry.path, rule: nextEntry.rule, before: previousEntry.expiresOn, after: nextEntry.expiresOn });
    }
    for (const [signature, count] of Object.entries(nextEntry.counts || {})) {
      const previousCount = Number(previousEntry.counts?.[signature] || 0);
      if (count > previousCount) errors.push({ code: 'BASELINE_GROWTH', path: nextEntry.path, rule: nextEntry.rule, signature, before: previousCount, after: count });
    }
  }
  return errors;
}

function readHeadBaseline(root) {
  if (!fs.existsSync(path.join(root, '.git'))) return null;
  try {
    const output = execFileSync('git', ['show', 'HEAD:tools/design-gate/design-debt.json'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024
    });
    return JSON.parse(output);
  } catch (error) {
    const stderr = String(error.stderr || '');
    if (error.status === 128 && /exists on disk, but not in|does not exist|Path .* does not exist|unknown revision/i.test(stderr)) return null;
    throw new GateOperationalError(`Cannot read HEAD debt baseline; refusing to bootstrap around git: ${error.message}`);
  }
}

/* --------------------------------------------------------------------------
 * Full gate and CLI.
 * ------------------------------------------------------------------------ */

export function runGate(options = {}) {
  const root = path.resolve(options.root || defaultRoot);
  const now = options.now || new Date();
  const governance = options.checkGovernance === true;
  const collected = collectSources(root);
  const schema = options.schema || (fs.existsSync(schemaPath) ? readJson(schemaPath, 'spec schema') : null);
  if (governance && !schema) throw new GateOperationalError('Missing spec.schema.json');
  const specificationResult = validateSpecifications(root, {
    now,
    schema: schema || undefined,
    requireGovernance: governance,
    validateRegistry: options.validateRegistry
  });
  const matrixErrors = validateMigrationMatrix(root, collected.html, {
    requireGovernance: governance,
    expectedHtmlCandidates: options.expectedHtmlCandidates
  });
  const scanned = scanSources(root, { files: collected.files, specs: specificationResult.specs });
  const baselineFile = options.baselinePath || (options.baseline && typeof options.baseline === 'object' ? null : defaultBaseline);
  let baseline;
  if (options.baseline && typeof options.baseline === 'object') baseline = options.baseline;
  else if (baselineFile && fs.existsSync(baselineFile)) baseline = readJson(baselineFile, 'debt baseline');
  else if (governance || options.requireBaseline !== false) throw new GateOperationalError(`Missing debt baseline: ${baselineFile}`);
  else baseline = { schemaVersion: 1, entries: [] };

  const exceptions = specificationResult.specs.flatMap(spec => spec.exceptions || []);
  const debt = evaluateDebt(scanned.findings, baseline, { exceptions, now });
  let baselineComparison = [];
  let comparisonMode = 'CHECKED_IN_BASELINE';
  let previous = options.previousBaseline || null;
  if (!previous && options.compareHead !== false && governance) previous = readHeadBaseline(root);
  if (previous) {
    comparisonMode = previous === options.previousBaseline ? 'EXPLICIT_PREVIOUS_BASELINE' : 'HEAD_BASELINE';
    const previousObject = typeof previous === 'string' ? readJson(previous, 'previous baseline') : previous;
    const ceiling = evaluateDebt(scanned.findings, previousObject, { exceptions, now });
    debt.errors.push(...ceiling.errors.filter(error => error.code !== 'DEBT_EXPIRED'));
    debt.violations.push(...ceiling.violations.map(item => ({ ...item, code: item.code === 'DEBT_INCREASE' ? 'ABOVE_HEAD_CEILING' : item.code })));
    baselineComparison = compareBaselineMonotonic(previousObject, baseline);
  } else if (governance) {
    comparisonMode = 'BOOTSTRAP_NO_HEAD_BASELINE';
  }
  const errors = [...specificationResult.errors, ...matrixErrors, ...debt.errors, ...baselineComparison];
  const exitCode = errors.length || debt.violations.length ? 1 : 0;
  return {
    schema: 'maomao-design-gate-report/v1',
    sha: options.sha || null,
    generatedAt: todayString(now),
    root,
    comparisonMode,
    filesScanned: scanned.files.length,
    htmlCandidates: scanned.html.length,
    findings: scanned.findings,
    currentDebt: debt.currentTotal,
    baselineDebt: debt.baselineTotal,
    reducedBy: debt.reducedBy,
    exceptionMatches: debt.exceptionMatches.length,
    specErrors: specificationResult.errors,
    matrixErrors,
    baselineErrors: debt.errors,
    baselineComparison,
    violations: debt.violations,
    exitCode
  };
}

function parseArgs(argv) {
  const options = { json: false, sha: null, root: defaultRoot, baselinePath: null, checkGovernance: false, compareHead: false, expectedHtmlCandidates: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const [name, inline] = arg.split(/=(.*)/s).slice(0, 2);
    const takeValue = () => {
      if (inline !== undefined) return inline;
      if (i + 1 >= argv.length) throw new GateOperationalError(`Missing value for ${name}`);
      return argv[++i];
    };
    if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (name === '--sha') options.sha = takeValue();
    else if (name === '--root') options.root = path.resolve(takeValue());
    else if (name === '--baseline') options.baselinePath = path.resolve(takeValue());
    else if (name === '--previous-baseline') options.previousBaseline = path.resolve(takeValue());
    else if (name === '--governance') options.checkGovernance = true;
    else if (name === '--compare-head') options.compareHead = true;
    else if (name === '--expected-html') options.expectedHtmlCandidates = Number(takeValue());
    else throw new GateOperationalError(`Unknown argument: ${arg}`);
  }
  return options;
}

function printHelp() {
  console.log(`Usage: node tools/design-gate/gate.mjs [--json] [--sha=<sha>] [--baseline=<file>] [--root=<dir>] [--governance] [--compare-head]\n\nExit 0: pass; 1: policy/debt/schema violation; 2: incomplete scan or operational error.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    if (options.help) { printHelp(); process.exit(0); }
    if (!Number.isInteger(options.expectedHtmlCandidates) && options.expectedHtmlCandidates !== undefined) {
      throw new GateOperationalError('--expected-html must be an integer');
    }
    const isDefaultRoot = path.resolve(options.root) === defaultRoot;
    if (isDefaultRoot) options.checkGovernance = true;
    if (isDefaultRoot) options.compareHead = true;
    const report = runGate(options);
    if (options.json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(`design-gate: ${report.exitCode === 0 ? 'PASS' : 'FAIL'} (${report.filesScanned} files, ${report.htmlCandidates} HTML candidates, ${report.currentDebt} debt findings)`);
      for (const error of [...report.specErrors, ...report.matrixErrors, ...report.baselineErrors, ...report.baselineComparison].slice(0, 40)) {
        console.log(`ERROR ${error.code} ${error.path || ''} ${error.message || ''}`);
      }
      for (const violation of report.violations.slice(0, 60)) {
        console.log(`${violation.code} ${violation.rule} ${violation.path}:${violation.line} ${violation.value || ''}`);
      }
      if (report.violations.length > 60) console.log(`... ${report.violations.length - 60} more violations; use --json for all`);
    }
    process.exit(report.exitCode);
  } catch (error) {
    if (options?.json) console.log(JSON.stringify({ schema: 'maomao-design-gate-report/v1', exitCode: 2, error: { name: error.name, code: error.code || null, message: error.message, details: error.details || [] } }, null, 2));
    else console.error(`design-gate: INCOMPLETE/ERROR (exit 2): ${error.message}`);
    process.exit(2);
  }
}
