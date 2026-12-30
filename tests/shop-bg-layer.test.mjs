import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');

// 真机全屏时共享样式会把 html 画布刷白；body 级页面内容结束处会露出白带，
// 形成上下颜色分层。商店 / 店铺管理 / 记账须在窄屏把画布与页面同色，
// 且同色规则必须排在 mobile-fit 之后，级联才压得过它的白底 !important。
for (const page of ['wallet/shop.html', 'wallet/shop-admin.html', 'wallet/finance.html']) {
  test(`${page} 窄屏画布与页面同色，无颜色分层`, () => {
    const html = read(page);
    const bodyBg = html.match(/body \{[^}]*background: (#[0-9A-Fa-f]{6})/)?.[1];
    assert.ok(bodyBg, 'body 背景色应可解析');
    const media = html.match(
      /@media \(max-width: 480px\) \{\s*html \{ background: (#[0-9A-Fa-f]{6}) !important; \}\s*body \{ min-height: 100vh !important; min-height: 100dvh !important; \}\s*\}/
    );
    assert.ok(media, '窄屏同色规则应完整存在');
    assert.equal(media[1].toLowerCase(), bodyBg.toLowerCase(), '画布色须与 body 色一致');
    const linkAt = html.indexOf('shared/css/mobile-fit.css');
    assert.ok(linkAt >= 0 && linkAt < media.index, '同色规则须排在 mobile-fit 之后');
  });
}

test('wallet/takeout.html 画布已与页面同色（既有修复不回退）', () => {
  assert.match(read('wallet/takeout.html'), /html:root \{ background: #F7F7F9 !important; \}/);
});
