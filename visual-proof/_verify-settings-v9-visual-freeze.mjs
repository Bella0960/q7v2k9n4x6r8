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

const added = now.split('\n').filter(line => !head.includes(line));
const bridgeLines = added.filter(l => /v9-real-bridge|MAOMAO_V9_BRIDGE|真实业务桥/.test(l));
check('新增行仅限真实业务桥（视觉零改动）', added.length === bridgeLines.length && added.length > 0, `added=${added.length} bridge=${bridgeLines.length}`);

console.log('RESULT pass=' + pass + ' fail=' + fail);
