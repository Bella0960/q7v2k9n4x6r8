/* 把 @media(prefers-color-scheme:dark) 块改写为「system 门控 + dark 属性复制」双版本。
 * 单遍扫描、从后往前替换，避免替换文本再次命中媒体查询导致重复嵌套。 */
import { readFileSync, writeFileSync } from 'node:fs';

const files = process.argv.slice(2);
const MEDIA = /@media\s*\(prefers-color-scheme\s*:\s*dark\)\s*\{/g;

function prefixSelector(sel, mode) {
  const trimmed = String(sel).trim();
  if (!trimmed) return '';
  if (/^:root\b/.test(trimmed)) return trimmed.replace(':root', 'html[data-mao-color-mode="' + mode + '"]');
  if (/^html\b/.test(trimmed)) return trimmed.replace(/^html\b/, 'html[data-mao-color-mode="' + mode + '"]');
  if (/^(html|body)(\s*[,:{[]|$)/.test(trimmed)) {
    return trimmed.replace(/^(html|body)/, '$1[data-mao-color-mode="' + mode + '"]');
  }
  return 'html[data-mao-color-mode="' + mode + '"] ' + trimmed;
}

function parseBlock(inner) {
  const rules = [];
  let j = 0;
  while (j < inner.length) {
    while (j < inner.length && /\s/.test(inner[j])) j++;
    let sel = '';
    while (j < inner.length && inner[j] !== '{') { sel += inner[j]; j++; }
    if (j >= inner.length) break;
    sel = sel.trim();
    j++;
    let body = '';
    let d = 1;
    while (j < inner.length && d > 0) {
      const ch = inner[j];
      if (ch === '{') d++;
      else if (ch === '}') { d--; if (d === 0) break; }
      body += ch;
      j++;
    }
    j++;
    if (sel) rules.push({ sel: sel, body: body });
  }
  return rules;
}

function transform(source) {
  MEDIA.lastIndex = 0;
  const blocks = [];
  let match;
  while ((match = MEDIA.exec(source)) !== null) {
    const bodyStart = match.index + match[0].length;
    let depth = 1;
    let i = bodyStart;
    while (i < source.length && depth > 0) {
      const ch = source[i];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      i++;
    }
    if (depth !== 0) throw new Error('unbalanced dark block at index ' + match.index);
    blocks.push({ start: match.index, end: i, inner: source.slice(bodyStart, i - 1) });
    MEDIA.lastIndex = i;
  }
  for (let b = blocks.length - 1; b >= 0; b--) {
    const block = blocks[b];
    const rules = parseBlock(block.inner);
    if (!rules.length) continue;
    const systemRules = rules.map(rule => prefixSelector(rule.sel, 'system') + '{' + rule.body + '}').join('');
    const darkRules = rules.map(rule => prefixSelector(rule.sel, 'dark') + '{' + rule.body + '}').join('');
    const replacement = '@media(prefers-color-scheme:dark){' + systemRules + '}' + darkRules;
    source = source.slice(0, block.start) + replacement + source.slice(block.end);
  }
  return { source: source, count: blocks.length };
}

let total = 0;
for (const file of files) {
  const original = readFileSync(file, 'utf8');
  if (original.indexOf('prefers-color-scheme') === -1) { console.log(file + ' -> none'); continue; }
  const { source, count } = transform(original);
  if (count > 0) {
    writeFileSync(file, source);
    console.log(file + ' -> ' + count + ' block(s)');
    total += count;
  } else {
    console.log(file + ' -> 0');
  }
}
console.log('TOTAL: ' + total);
