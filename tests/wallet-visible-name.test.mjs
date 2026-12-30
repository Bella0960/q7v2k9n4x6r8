import assert from 'node:assert/strict';
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
// 界面可见文案不得出现项目英文名；内部存储/锁键名保留以免丢数据。
const internal = ['maomao-wallet-workData-v1', 'maomao_role_family_cards_v1'];
function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
for (const file of walk('wallet')) {
  if (!/\.(html|js|css)$/.test(file)) continue;
  let text = readFileSync(file, 'utf8');
  for (const key of internal) text = text.split(key).join('');
  assert.ok(!/maomao/i.test(text), file + ' 仍含项目英文名');
}
const cards = readFileSync('wallet/family-cards.html', 'utf8');
assert.ok(cards.includes('卡片额度为应用内虚拟额度'));
assert.ok(!cards.includes('BENEFIT</div>') || cards.includes('· BENEFIT'));
console.log('wallet visible name clean');
