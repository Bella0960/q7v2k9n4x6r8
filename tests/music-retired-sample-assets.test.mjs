import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const files=['charcoal.jpg','deep-blue.jpg','grey-skies.jpg','hero.jpg','nightfall.jpg','song-default.jpg'].map(n=>'music/covers/'+n);
const read=n=>readFileSync(resolve(root,n));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(resolve(dir,e.name)):[resolve(dir,e.name)]);}
test('unused sample artwork is retained in source but never distributed, including hashed duplicates',()=>{
  const originals=files.map(path=>{assert.ok(existsSync(resolve(root,path)));assert.equal(existsSync(resolve(root,'dist',path)),false);const bytes=read(path);return {size:bytes.length,hash:hash(bytes)};});
  const sizes=new Set(originals.map(a=>a.size)), hashes=new Set(originals.map(a=>a.hash));
  for(const path of walk(resolve(root,'dist'))){if(sizes.has(statSync(path).size))assert.equal(hashes.has(hash(readFileSync(path))),false,'retired artwork still distributed at '+path);}
  for(const path of ['dist/sw.js','dist/music/music.html','sw.js','music/music.html'])for(const name of files)assert.ok(!read(path).toString('utf8').includes(name.split('/').pop()),'retired sample reference: '+path);
  for(const path of ['dist/music/music.html','dist/shared/vendor/liquid-glass/LICENSE','dist/shared/vendor/qrcode-generator/LICENSE'])assert.ok(existsSync(resolve(root,path)),path);
  assert.match(read('music/music.html').toString('utf8'),/const tracks = \[\];/);
  assert.match(read('music/music.html').toString('utf8'),/musicMedia\.getBlob\(id\)/);
  assert.match(read('music/music.html').toString('utf8'),/music_cover_assets_v1/);
  assert.match(read('settings/js/backup.js').toString('utf8'),/music_cover_assets_v1/);
});
