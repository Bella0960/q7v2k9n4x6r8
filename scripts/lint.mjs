#!/usr/bin/env node
import { Script } from 'node:vm';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const SOURCE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);
const IGNORED_DIRECTORIES = new Set([
  '.git', '.trae', '.vite', '.wrangler',
  'node_modules', 'vendor', 'dist', 'coverage', 'test-results', 'playwright-report', 'archive', 'archives', 'history'
]);
const MAX_BUFFER = 4 * 1024 * 1024;

export function isIgnoredDirectory(name) {
  return IGNORED_DIRECTORIES.has(name);
}

const SPACE = /[\t\n\f\r ]/;
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript']);
const JS_MIME = /^(?:application\/(?:x-)?(?:java|ecma)script|text\/(?:(?:x-)?(?:java|ecma)script|javascript1\.[0-5]|jscript|livescript))$/;

function readTag(html, start) {
  let cursor = start + 1;
  if (html[cursor] === '/') cursor++;
  const nameStart = cursor;
  if (!/[a-z]/i.test(html[cursor] ?? '')) return null;
  while (cursor < html.length && !/[\t\n\f\r />]/.test(html[cursor])) cursor++;
  const name = html.slice(nameStart, cursor).toLowerCase();
  const attributes = new Map();
  while (cursor < html.length) {
    const char = html[cursor];
    if (char === '>') return { name, attributes, end: cursor + 1 };
    if (SPACE.test(char) || char === '/') {
      cursor++;
      continue;
    }
    const keyStart = cursor++;
    while (cursor < html.length && !/[\t\n\f\r /=>]/.test(html[cursor])) cursor++;
    const key = html.slice(keyStart, cursor).toLowerCase();
    while (SPACE.test(html[cursor] ?? '')) cursor++;
    let value = '';
    if (html[cursor] === '=') {
      cursor++;
      while (SPACE.test(html[cursor] ?? '')) cursor++;
      const quote = html[cursor];
      if (quote === '"' || quote === "'") {
        const end = html.indexOf(quote, cursor + 1);
        if (end < 0) return { name, attributes, end: html.length, incomplete: true };
        value = html.slice(cursor + 1, end);
        cursor = end + 1;
      } else {
        const valueStart = cursor;
        while (cursor < html.length && !/[\t\n\f\r >]/.test(html[cursor])) cursor++;
        value = html.slice(valueStart, cursor);
      }
    }
    if (!attributes.has(key)) attributes.set(key, value);
  }
  return { name, attributes, end: html.length, incomplete: true };
}

function* tokenizeScripts(html) {
  const folded = html.replace(/[A-Z]/g, letter => letter.toLowerCase());
  let cursor = 0;
  let scriptIndex = 0;
  while ((cursor = html.indexOf('<', cursor)) !== -1) {
    if (html.startsWith('<!--', cursor)) {
      const end = html.indexOf('-->', cursor + 4);
      cursor = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html[cursor + 1] === '!' || html[cursor + 1] === '?') {
      const end = html.indexOf('>', cursor + 2);
      cursor = end < 0 ? html.length : end + 1;
      continue;
    }
    const opening = html[cursor + 1] !== '/';
    const tag = readTag(html, cursor);
    cursor = tag?.end ?? cursor + 1;
    if (!opening || !tag || tag.incomplete) continue;
    if (tag.name === 'plaintext') break;
    if (!RAW_TEXT.has(tag.name)) continue;
    const sourceStart = cursor;
    let end = folded.indexOf('</' + tag.name, cursor);
    while (end !== -1 && !/[\t\n\f\r />]/.test(html[end + tag.name.length + 2] ?? '')) {
      end = folded.indexOf('</' + tag.name, end + 2);
    }
    cursor = end < 0 ? html.length : readTag(html, end).end;
    if (tag.name !== 'script') continue;
    const type = (tag.attributes.get('type') ?? '').trim().toLowerCase();
    const mime = type.split(';')[0].trim();
    const mode = type === 'module' ? 'module' : !type || JS_MIME.test(mime) ? 'commonjs' : null;
    yield { source: html.slice(sourceStart, end < 0 ? html.length : end), mode,
      scriptIndex: ++scriptIndex, type, mime, src: tag.attributes.get('src') };
  }
}

export function extractInlineScripts(html) {
  return [...tokenizeScripts(String(html))]
    .filter(script => script.src === undefined && script.mode && script.source.trim())
    .map(({ source, mode, scriptIndex }) => ({ source, mode, scriptIndex }));
}

export function checkInlineSource(source, label, mode = 'commonjs', cwd = REPO_ROOT) {
  if (mode === 'commonjs') {
    try {
      new Script(source, { filename: label });
      return { ok: true, label, output: '' };
    } catch (error) {
      return { ok: false, label, output: error.stack };
    }
  }
  const result = spawnSync(process.execPath, ['--check', '--input-type=' + mode], {
    cwd,
    input: String(source),
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER
  });
  const output = [result.stderr, result.stdout, result.error && result.error.message]
    .filter(Boolean).join('\n').trim();
  return { ok: result.status === 0 && !result.error, label, output };
}

export function collectSourceFiles(root = REPO_ROOT, skipped = []) {
  const files = [];
  function walk(directory) {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      throw new Error('Cannot read source directory ' + directory + ': ' + error.message);
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (isIgnoredDirectory(entry.name)) skipped.push(path.relative(root, absolute));
        else walk(absolute);
        continue;
      }
      if (entry.isSymbolicLink()) skipped.push(path.relative(root, absolute) + ' (symbolic link)');
      const extension = path.extname(entry.name).toLowerCase();
      if (entry.isFile() && SOURCE_EXTENSIONS.has(extension)) files.push(absolute);
      else if (entry.isFile() && extension === '.html') files.push(absolute);
    }
  }
  walk(path.resolve(root));
  return files;
}

function checkExternalJavaScript(file, cwd) {
  const result = spawnSync(process.execPath, ['--check', file], {
    cwd, encoding: 'utf8', maxBuffer: MAX_BUFFER
  });
  const output = [result.stderr, result.stdout, result.error && result.error.message]
    .filter(Boolean).join('\n').trim();
  return { ok: result.status === 0 && !result.error, label: path.relative(cwd, file), output };
}

export function runLint(root = REPO_ROOT) {
  const absoluteRoot = path.resolve(root);
  const skipped = [];
  const sourceFiles = collectSourceFiles(absoluteRoot, skipped);
  console.log('Excluded directory names: ' + [...IGNORED_DIRECTORIES].join(', '));
  for (const entry of skipped) console.log('Excluded path: ' + entry);
  const errors = [];
  let jsFiles = 0;
  let htmlFiles = 0;
  let inlineScripts = 0;
  let jsonScripts = 0;
  let localScripts = 0;

  for (const file of sourceFiles) {
    if (path.extname(file).toLowerCase() !== '.html') {
      jsFiles += 1;
      const result = checkExternalJavaScript(file, absoluteRoot);
      if (!result.ok) errors.push(result);
      continue;
    }

    htmlFiles += 1;
    const html = readFileSync(file, 'utf8');
    for (const script of tokenizeScripts(html)) {
      const label = path.relative(absoluteRoot, file) + '#script-' + script.scriptIndex;
      if (script.src !== undefined) {
        try {
          const origin = 'https://source.invalid';
          const page = path.relative(absoluteRoot, file).split(path.sep).map(encodeURIComponent).join('/');
          const src = script.src.trim().replaceAll('&amp;', '&');
          if (!src) throw new Error('Empty script src');
          const url = new URL(src, origin + '/' + page);
          if (url.origin !== origin) {
            console.log('Third-party script: ' + label + ' (' + url.protocol + (url.host ? '//' + url.host : '') + ')');
            continue;
          }
          const target = path.resolve(absoluteRoot, '.' + decodeURIComponent(url.pathname));
          const relative = path.relative(absoluteRoot, target);
          if (relative === '..' || relative.startsWith('..' + path.sep) ||
              !statSync(target, { throwIfNoEntry: false })?.isFile()) {
            throw new Error('Missing local script src: ' + src);
          }
          localScripts++;
        } catch (error) {
          errors.push({ label, output: error.message });
        }
      } else if (script.type === 'importmap' || script.mime === 'application/ld+json') {
        jsonScripts++;
        try {
          JSON.parse(script.source);
        } catch (error) {
          errors.push({ label, output: error.message });
        }
      } else if (!script.mode) {
        console.log('Skipped non-executable script: ' + label + ' (' + script.type + ')');
      } else if (script.source.trim()) {
        inlineScripts++;
        const result = checkInlineSource(script.source, label, script.mode, absoluteRoot);
        if (!result.ok) errors.push(result);
      }
    }
  }

  if (errors.length) {
    console.error('Source syntax lint failed: ' + errors.length + ' error(s).');
    for (const error of errors) {
      console.error('\n' + error.label + '\n' + (error.output || 'Node syntax check failed without diagnostic.'));
    }
    return { ok: false, jsFiles, htmlFiles, inlineScripts, errors };
  }

  console.log('Source syntax lint passed: ' + jsFiles + ' JS/MJS/CJS files, ' + htmlFiles +
    ' HTML files, ' + inlineScripts + ' inline JavaScript blocks, ' + jsonScripts +
    ' JSON blocks, and ' + localScripts + ' local references checked.');
  return { ok: true, jsFiles, htmlFiles, inlineScripts, errors };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const result = runLint();
  if (!result.ok) process.exitCode = 1;
}
