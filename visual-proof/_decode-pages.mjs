// 从母版 settingsPageSourceArchive 解码 13 个签收子页（base64 + sha256 校验）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const SRC = 'D:/MAOMAO/handoff/settings-r3-incoming/extracted/system-terminal-settings-v9-function-repair-r3.html';
const s = readFileSync(SRC, 'utf8');
const m = s.match(/<script id="settingsPageSourceArchive" type="application\/json">([\s\S]*?)<\/script>/);
if (!m) throw new Error('archive not found');
const arch = JSON.parse(m[1]);
const outDir = 'D:/MAOMAO/handoff/settings-r3-incoming/extracted/pages';
mkdirSync(outDir, { recursive: true });
const manifest = [];
for (const key of Object.keys(arch).sort()) {
  const meta = arch[key];
  const buf = Buffer.from(meta.html_b64, 'base64');
  const sha = createHash('sha256').update(buf).digest('hex');
  const ok = sha === meta.sha256;
  const file = outDir + '/' + key + '-' + meta.filename;
  writeFileSync(file, buf);
  manifest.push({ key, title: meta.title, filename: meta.filename, layout: meta.layout, bytes: buf.length, shaMatch: ok, sha });
}
writeFileSync(outDir + '/manifest.json', JSON.stringify(manifest, null, 2));
console.log(manifest.map(x => `${x.key} ${x.title} ${x.bytes}B sha=${x.shaMatch ? 'OK' : 'MISMATCH'} layout=${x.layout}`).join('\n'));
