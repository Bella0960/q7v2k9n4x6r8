import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const src=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Voice pack installation is opt-in, source pinned, no cloud inference',()=>{
 const worker=src('shared/voice-pack/engine-worker.mjs'),client=src('shared/js/builtin-role-speech.js'),service=src('shared/js/local-role-speech.js'),prepare=src('scripts/prepare-builtin-voice-pack.mjs');
 assert.match(client,/new root\.Worker\(pack==='foreign'\?'\/shared\/foreign-voice-pack\/foreign-engine\.mjs':'\/shared\/voice-pack\/engine-worker\.mjs'/);
 assert.match(client,/function send\(item\)/);assert.deepEqual([...client.matchAll(/\bfetch\s*\(\s*'([^']+)'/g)].map(m=>m[1]),['/api/voice-license/status','/api/voice-license/accept']);
 assert.equal((client.match(/\bfetch\s*\(/g)||[]).length,2);
 assert.doesNotMatch(client,/speechSynthesis|MiniMax/);
 assert.match(service,/else if\(p\.mode==='builtin'\)/);assert.match(service,/Only an explicit MiniMax selection/);
 assert.match(prepare,/ARCHIVE_SHA='6ea79a9e7384721688b715d0fd4075a057559ca98e82b17760ead993918c777c'/);
 assert.match(prepare,/CHUNK=20\*1024\*1024/);assert.match(worker,/CHUNK_SHA/);assert.match(worker,/cache-unavailable/);
 assert.doesNotMatch(worker,/getUserMedia|MediaRecorder|speechSynthesis|https?:\/\//);
 const pkg=JSON.parse(src('scripts/voice-runtime/package.json'));assert.deepEqual(pkg.dependencies,{'onnxruntime-web':'1.31.1','pinyin-pro':'3.28.1'});
});
test('Build pack stays out of startup cache; every model byte and embedding checked',()=>{
 const base=new URL('../dist/shared/voice-pack/',import.meta.url);assert.ok(fs.existsSync(new URL('pack/manifest.json',base)),'BLOCKED: run npm run build before verifying the voice pack');
 const m=JSON.parse(fs.readFileSync(new URL('pack/manifest.json',base),'utf8')),h=createHash('sha256');let count=0;
 for(const c of m.chunks){const b=fs.readFileSync(new URL('pack/'+c.name,base));assert.ok(b.length<=25*1024*1024);assert.equal(b.length,c.bytes);assert.equal(createHash('sha256').update(b).digest('hex'),c.sha256);h.update(b);count+=b.length;}
 assert.equal(count,114261456);assert.equal(h.digest('hex'),'6fecfd4acbca77f759df4236dfd67b029942147cc04c033999e794d950cad467');
 assert.equal(createHash('sha256').update(fs.readFileSync(new URL('phoneme-vocab.json',base))).digest('hex'),'5715a60b09d5e4b9074435d68c6ccd5675b9d48b220e109fdea3cda681e23d15');
 assert.equal(m.voices.length,12);for(const v of m.voices){const b=fs.readFileSync(new URL('voices/'+v.id+'.bin',base));assert.equal(createHash('sha256').update(b).digest('hex'),v.sha256);}
 const sw=src('dist/sw.js');const core=sw.match(/const BUILD_CORE_ASSETS = ([^;]+)/)?.[1];assert.ok(core);assert.doesNotMatch(core,/voice-pack/);assert.doesNotMatch(sw.match(/const APP_SHELL = \[([\s\S]*?)\];/)?.[1]||'',/voice-pack/);
});
