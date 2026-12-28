// Only reviewed, static application code may leave the protected document.
// Keep classic script order. The release stamper handles both URL references.
import fs from 'node:fs';
import path from 'node:path';

const entries = new Map([
  ['index.html', ['desktop-layout', 'var MAX_PAGES=4']],
  ['settings/settings.html', ['settings-deck', 'const iosDeck=']],
  ['chat/v21/home.html', ['conversation-list', 'const state={page:"home"']],
  ['chat/v21/r21.html', ['conversation', 'function chatRowHTML(']],
]);

export function emitMobileEntries(root) {
  for (const [page, [name, marker]] of entries) {
    const file = path.join(root, page);
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, 'utf8');
    const matches = [...html.matchAll(/<!--[\s\S]*?-->|<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
      .filter(([, attrs, code]) => attrs === '' && code.includes(marker));
    if (matches.length !== 1) throw Error('Review mobile script selection: ' + page);
    const [{ 0: tag, 2: code, index }] = matches;
    if (/\bcurrentScript\b|\bimport\s*\(/.test(code)) throw Error('Location-dependent script: ' + page);
    const asset = 'assets/mao-entry-' + name + '.js';
    const url = path.posix.relative(path.posix.dirname(page), asset);
    const script = '<script src="' + url + '"></script>';
    const preload = '<link rel="preload" as="script" href="' + url + '">';
    const output = html.slice(0, index) + script + html.slice(index + tag.length);
    fs.writeFileSync(path.join(root, asset), code);
    fs.writeFileSync(file, output.replace(/<head\b[^>]*>/i, head => head + preload));
  }
}
