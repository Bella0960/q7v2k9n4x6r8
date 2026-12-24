import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
const h=b=>createHash('sha256').update(b).digest('hex');
test('foreign distribution includes exact license, native module worker, only verified bounded chunks and no precache',()=>{
 const dist=process.env.DIST||'dist',base=path.join(dist,'shared','foreign-voice-pack'),pack=path.join(base,'pack');
 const m=JSON.parse(fs.readFileSync(path.join(pack,'manifest.json'),'utf8'));assert.equal(m.version,'supertonic3-3cadd1ee6394adea1bd021217a0e650ede09a323');
 assert.equal(h(fs.readFileSync(path.join(base,'LICENSE-MODEL.txt'))),'0d944a9110fed9a9602d60e0423a272903e7bd21ab060490774efc77c2275e9f');
 assert.ok(fs.existsSync(path.join(base,'LICENSE-CODE.txt')));assert.ok(fs.existsSync(path.join(base,'NOTICE.txt')));
 for(const name of ['foreign-engine.mjs','supertonic-helper.mjs'])assert.equal(h(fs.readFileSync(path.join(base,name))),h(fs.readFileSync(path.join('shared','foreign-voice-pack',name))),'native module remains byte-identical');
 const names=['manifest.json'];for(const f of m.files){const chunks=f.chunks.map(c=>{assert.ok(c.bytes<=20*1024*1024);names.push(c.name);const b=fs.readFileSync(path.join(pack,c.name));assert.equal(b.length,c.bytes);assert.equal(h(b),c.sha256);return b});const b=Buffer.concat(chunks);assert.equal(b.length,f.bytes);assert.equal(h(b),f.sha256);}
 assert.equal(m.files.length,7);assert.equal(names.length,13);assert.deepEqual(fs.readdirSync(pack).sort(),names.sort());
 const sw=fs.readFileSync(path.join(dist,'sw.js'),'utf8');assert.doesNotMatch(sw,/foreign-voice-pack\/pack\/[^'"\s]+\.bin/);assert.match(sw,/foreign-voice-pack\/pack\//);
});
