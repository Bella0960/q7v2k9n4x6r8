import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const settingsPath = 'D:/MAOMAO/worktrees/mao-cumulative-20261216/settings/settings.html';
const sourceDir = 'D:/MAOMAO/handoff/settings-r3-incoming/extracted/pages';
const html = readFileSync(settingsPath, 'utf8');
const marker = 'const PAGES = ';
const markerAt = html.indexOf(marker);
if (markerAt < 0) throw new Error('PAGES marker not found');
const arrayStart = html.indexOf('[', markerAt + marker.length);

function scanJsonArray(text, start) {
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  throw new Error('PAGES array end not found');
}

const pages = JSON.parse(scanJsonArray(html, arrayStart));
const sha = s => createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');
const firstDiff = (a, b) => {
  a = String(a ?? ''); b = String(b ?? '');
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) {
    return { index: i, expected: a.slice(Math.max(0, i - 60), i + 100), actual: b.slice(Math.max(0, i - 60), i + 100) };
  }
  if (a.length !== b.length) return { index: n, expectedTail: a.slice(n, n + 160), actualTail: b.slice(n, n + 160) };
  return null;
};
const extractAll = (text, re) => [...text.matchAll(re)].map(m => m[1]);
const stripScripts = s => s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const normWs = s => String(s).replace(/\s+/g, ' ').trim();
const compactWs = s => String(s).replace(/\s+/g, '');
const trim = s => String(s).trim();

const files = readdirSync(sourceDir).filter(f => f.endsWith('.html')).sort();
const dumpRoot = 'D:/MAOMAO/cache/integration-20261216/settings-extracted';
mkdirSync(dumpRoot, { recursive: true });
const result = [];
for (const file of files) {
  const key = file.match(/^(\d+)/)[1].padStart(2, '0');
  const source = readFileSync(`${sourceDir}/${file}`, 'utf8');
  const bodyMatch = source.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyAll = bodyMatch ? bodyMatch[1] : '';
  const bodyNoScripts = stripScripts(bodyAll);
  const styles = extractAll(source, /<style\b[^>]*>([\s\S]*?)<\/style>/gi).join('\n');
  const scripts = extractAll(source, /<script\b[^>]*>([\s\S]*?)<\/script>/gi);
  const page = pages.find(p => String(p.key).padStart(2, '0') === key);
  const row = {
    key, file, embedded: !!page,
    source: { bodyRaw: bodyAll.length, bodyNoScripts: bodyNoScripts.length, css: styles.length, scripts: scripts.map(s => s.length),
      bodySha: sha(bodyNoScripts), cssSha: sha(styles), scriptSha: scripts.map(sha) },
    embedded: page ? { body: (page.body || '').length, css: (page.css || '').length, scripts: (page.scripts || []).map(s => s.length),
      bodySha: sha(page.body), cssSha: sha(page.css), scriptSha: (page.scripts || []).map(sha) } : null,
    exact: {}, trimmed: {}, normalized: {}, compact: {}, diffs: {}
  };
  if (page) {
    row.exact.body = page.body === bodyNoScripts;
    row.exact.css = page.css === styles;
    row.exact.scripts = JSON.stringify(page.scripts || []) === JSON.stringify(scripts);
    row.trimmed.body = trim(page.body) === trim(bodyNoScripts);
    row.trimmed.css = trim(page.css) === trim(styles);
    row.normalized.body = normWs(page.body) === normWs(bodyNoScripts);
    row.normalized.css = normWs(page.css) === normWs(styles);
    row.compact.body = compactWs(page.body) === compactWs(bodyNoScripts);
    row.compact.css = compactWs(page.css) === compactWs(styles);
    const scopeSourceCss = styles
      .replace(/:root\b/g, ':host')
      .replace(/(?<=[{},\s>+~])body(?=[\s.#:[\]>+~,{]|$)/g, ':host');
    const cssRootToHost = compactWs(scopeSourceCss);
    row.hostScopedCss = cssRootToHost === compactWs(page.css);
    if (!row.hostScopedCss) row.diffs.hostScopedCss = firstDiff(cssRootToHost, compactWs(page.css));
    if (!row.compact.body) {
      const a = compactWs(bodyNoScripts), b = compactWs(page.body);
      let prefix = 0; while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
      let suffix = 0; while (suffix < a.length-prefix && suffix < b.length-prefix && a[a.length-1-suffix] === b[b.length-1-suffix]) suffix++;
      row.bodyReplacement = { prefix, suffix, expected: a.slice(prefix, a.length-suffix).slice(0,300), actual: b.slice(prefix, b.length-suffix).slice(0,300) };
    }
    row.normalized.scripts = (page.scripts || []).length === scripts.length && scripts.every((s, i) => normWs(s) === normWs(page.scripts[i]));
    row.compact.scripts = (page.scripts || []).length === scripts.length && scripts.every((s, i) => compactWs(s) === compactWs(page.scripts[i]));
    if (!row.exact.body) row.diffs.body = firstDiff(bodyNoScripts, page.body);
    if (!row.exact.css) row.diffs.css = firstDiff(styles, page.css);
    if (!row.compact.body) row.diffs.compactBody = firstDiff(compactWs(bodyNoScripts), compactWs(page.body));
    if (!row.compact.css) row.diffs.compactCss = firstDiff(compactWs(styles), compactWs(page.css));
    if (!row.exact.scripts) {
      row.diffs.scripts = { sourceCount: scripts.length, embeddedCount: (page.scripts || []).length,
        perScript: scripts.map((s, i) => firstDiff(s, page.scripts?.[i])).map((d, i) => d ? { index: i, ...d } : null).filter(Boolean).slice(0, 3) };
    }
  }
  if (page) {
    const dir = `${dumpRoot}/${key}`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/source-body.html`, bodyNoScripts, 'utf8');
    writeFileSync(`${dir}/embedded-body.html`, page.body || '', 'utf8');
    writeFileSync(`${dir}/source.css`, styles, 'utf8');
    writeFileSync(`${dir}/embedded.css`, page.css || '', 'utf8');
    writeFileSync(`${dir}/source.js`, scripts.join('\n;\n'), 'utf8');
    writeFileSync(`${dir}/embedded.js`, (page.scripts || []).join('\n;\n'), 'utf8');
  }
  result.push(row);
}
const out = { generatedAt: new Date().toISOString(), settingsPath, sourceDir, pageCount: pages.length, result };
writeFileSync('D:/MAOMAO/cache/integration-20261216/settings-byte-compare.json', JSON.stringify(out, null, 2), 'utf8');
for (const r of result) {
  console.log(`${r.key} ${r.file}`);
  if (!r.embedded) { console.log('  MISSING EMBEDDED PAGE'); continue; }
  console.log(`  body exact=${r.exact.body} trim=${r.trimmed.body} norm=${r.normalized.body} compact=${r.compact.body} len=${r.source.bodyNoScripts}/${r.embedded.body}`);
  console.log(`  css  exact=${r.exact.css} trim=${r.trimmed.css} norm=${r.normalized.css} compact=${r.compact.css} len=${r.source.css}/${r.embedded.css}`);
  console.log(`  js   exact=${r.exact.scripts} norm=${r.normalized.scripts} compact=${r.compact.scripts} counts=${r.source.scripts.length}/${r.embedded.scripts.length}`);
  if (r.diffs.body?.index != null) console.log(`  body firstDiff@${r.diffs.body.index}`);
  if (r.diffs.css?.index != null) console.log(`  css firstDiff@${r.diffs.css.index}`);
  if (r.diffs.scripts?.perScript?.length) console.log(`  js diffs=${JSON.stringify(r.diffs.scripts.perScript).slice(0,300)}`);
}
