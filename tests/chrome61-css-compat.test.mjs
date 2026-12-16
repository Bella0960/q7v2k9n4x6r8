import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { transpileChrome61 } from '../scripts/transpile-chrome61.mjs';

function makeFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mao-chrome61-css-'));
  fs.writeFileSync(path.join(dir, 'sample.css'), `
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 20px}
    .stack{display:flex;flex-direction:column;gap:10px}
  `);
  fs.writeFileSync(path.join(dir, 'page.html'), `<!doctype html><html><head>
    <link rel="stylesheet" href="./sample.css">
    <style>.shell{position:absolute;inset:0;padding:calc(34px + env(safe-area-inset-top)) 28px calc(34px + env(safe-area-inset-bottom, 12px));}
    .tabs{display:flex;gap:9px}</style>
  </head><body>
    <div class="overlay" style="position:absolute;inset:0;z-index:10;display:none"></div>
    <script>
      const PAGES = [{'key':'02','title':'AI','css':' :host {display:flex;gap:6px;inset:0} .row{display:flex;gap:8px}','body':'<main></main>'}];
      const byKey = {};
    </script>
  </body></html>`);
  return dir;
}

test('Chrome61 CSS transpile adds inset, env(), gap and flex-gap fallbacks without removing modern declarations', async () => {
  const dir = makeFixture();
  const stats = await transpileChrome61(dir);

  const css = fs.readFileSync(path.join(dir, 'sample.css'), 'utf8');
  assert.match(css, /grid-gap:12px 20px/);
  assert.doesNotMatch(css, /\.grid > \* \+ \*/);
  assert.match(css, /\.stack > \* \+ \*\{margin-top:10px\}/);
  assert.ok(stats.cssGapFallbacks >= 2, 'gap fallbacks counted');
  assert.ok(stats.cssFlexGapFallbacks >= 2, 'flex gap fallbacks counted');

  const html = fs.readFileSync(path.join(dir, 'page.html'), 'utf8');
  assert.match(html, /data-mao-css-compat="1"/);
  assert.match(html, /top:0;right:0;bottom:0;left:0;inset:0/);
  assert.match(html, /padding:calc\(34px \+ 0px\) 28px calc\(34px \+ 12px\);padding:calc\(34px \+ env\(safe-area-inset-top\)\)/);
  assert.match(html, /@supports not \(gap: 1px\)\{\s*\.tabs > \* \+ \*\{margin-left:9px;?\s*\}/);
  assert.match(html, /style="position:absolute;top:0;right:0;bottom:0;left:0;inset:0;z-index:10;display:none"/);

  const pagesMatch = /const PAGES = (\[.*?\]);\s*const byKey/s.exec(html);
  assert.ok(pagesMatch, 'embedded PAGES literal kept');
  const pages = JSON.parse(pagesMatch[1]);
  assert.match(pages[0].css, /top:0;right:0;bottom:0;left:0;inset:0/);
  assert.match(pages[0].css, /grid-gap:6px/);
  assert.match(pages[0].css, /@supports not \(gap: 1px\)\s*\{\s*:host > \* \+ \* \{margin-left:6px;?\s*\}\s*\}/);
  assert.match(pages[0].css, /\.row > \* \+ \* \{margin-left:8px;?\s*\}/);
  assert.ok(stats.cssInsetFallbacks >= 3, 'inset fallbacks counted');
  assert.ok(stats.cssEnvFallbacks >= 1, 'env fallbacks counted');
  assert.ok(stats.cssInlineStyles >= 1, 'inline style attr transformed');
});
