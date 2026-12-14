/* 设置 V9 视觉冻结核验：13 签收页 CSS/DOM 与 HEAD 逐字节一致，只允许桥接脚本行新增 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const readPages = (src) => {
  const start = src.indexOf('const PAGES = ');
  const end = src.indexOf('const byKey', start);
  const json = src.slice(start + 'const PAGES = '.length, end).trim().replace(/;\s*$/, '');
  return JSON.parse(json.replace(/\\u003c/g, '<'));
};
const hash = (value) => createHash('sha256').update(value).digest('hex');
let pass = 0, fail = 0;
const check = (n, ok, x = '') => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + n + (x ? ' :: ' + x : '')); ok ? pass++ : fail++; };

const head = execFileSync('git', ['show', 'HEAD:settings/settings.html'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const now = readFileSync('settings/settings.html', 'utf8');
const a = readPages(head), b = readPages(now);
check('13 页数量与顺序一致', a.length === 13 && b.length === 13 && a.every((p, i) => p.key === b[i].key), `${a.length}/${b.length}`);
const diffs = [];
for (let i = 0; i < a.length; i++) {
  if (hash(a[i].css) !== hash(b[i].css)) diffs.push(a[i].key + ':css');
  if (hash(a[i].body) !== hash(b[i].body)) diffs.push(a[i].key + ':body');
  if (hash((a[i].scripts || []).join('\n')) !== hash((b[i].scripts || []).join('\n'))) diffs.push(a[i].key + ':script');
}
check('13 页 CSS / DOM / 签收脚本逐字节未改', diffs.length === 0, diffs.join(',') || 'identical');

// PAGES 之外只允许脚本层改动：新增 <script src> 或纯 JS 行；任何 DOM / CSS 标签变更都算破坏冻结。
const strip = value => value.split('\n').filter(line => !line.startsWith('  const PAGES = ') && line.trim() !== '');
const headLines = strip(head), nowLines = strip(now);
const headSet = new Set(headLines), nowSet = new Set(nowLines);
const changed = [
  ...nowLines.filter(line => !headSet.has(line)),
  ...headLines.filter(line => !nowSet.has(line))
];
const nonScript = changed.filter(line => line.includes('<') && !/^<\/?script/i.test(line.trim()));
check('PAGES 之外仅允许脚本层改动（DOM / CSS 零变更）', nonScript.length === 0,
  nonScript.length ? String(nonScript[0]).slice(0, 140) : 'script-only diff=' + changed.length);

console.log('RESULT pass=' + pass + ' fail=' + fail);
