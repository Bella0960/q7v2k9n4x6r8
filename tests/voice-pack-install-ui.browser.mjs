// Local test only. Tiny, synthetic pack; real Settings UI, Worker, IndexedDB,
// digest/storage/progress/install/status algorithms. No production model downloads.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import {chromium,webkit,devices} from 'playwright';
import siteWorker from '../worker.js';

const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const content=new Map(),make=(path,b)=>{content.set(path,b);return {name:path.split('/').at(-1),bytes:b.length,sha256:digest(b)};};
const chunks=Array.from({length:6},(_,i)=>make('pack/model-0'+i+'.bin',Buffer.alloc(64,i+1)));
const voices=['zf_001','zf_002','zm_010','zm_011','zm_029','zm_095','zm_012','zm_025','zm_037','zm_054','zm_064','zm_091'].map((id,i)=>({...make('voices/'+id+'.bin',Buffer.alloc(16,i+8)),id}));
const vocab=make('phoneme-vocab.json',Buffer.from(JSON.stringify({model:{vocab:{a:1}}})));
const m={modelSha256:digest(Buffer.concat(chunks.map(c=>content.get('pack/'+c.name)))),modelBytes:384,sampleRate:24000,chunks,voices};
const fixtureDb='mao-download-proof-tiny-v1',src=await fs.readFile(new URL('../shared/voice-pack/engine-worker.mjs',import.meta.url),'utf8');
function slice(from,to){const a=src.indexOf(from),b=to?src.indexOf(to,a):-1;assert.ok(a>=0&&(!to||b>a));return src.slice(a,to?b:undefined);}
// Substitute only fixture packaging/ONNX, retaining real production byte validation,
// IO, manifest persistence, prepare/status/load ordering and message dispatch.
const fixtureWorker=[
  "let session=null,loading=null,manifest=null,vocab=null,voiceCache=new Map(),busy=false;",
  'const CACHE='+JSON.stringify(fixtureDb)+', expected='+JSON.stringify(m)+';',
  'const MODEL_SHA=expected.modelSha256,CHUNK_SHA=expected.chunks.map(c=>c.sha256),VOICE_SHA=Object.fromEntries(expected.voices.map(v=>[v.id,v.sha256]));',
  slice('const hex=','const MANIFEST_KEY='),
  "const MANIFEST_KEY='verified-manifest:'+MODEL_SHA;const VOCAB_ITEM="+JSON.stringify(vocab)+';',
  slice('async function readVocab(', 'function validManifest('),
  'function validManifest(v){return JSON.stringify(v)===JSON.stringify(expected);}',
  "const ort={InferenceSession:{create:async()=>{throw Error('fixture-init-failure');}}};",
  slice('async function getManifest(){')
].join('\n');
const account={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const counts=new Map(),unexpected=[];let bad=true,transferred=0;
const api={ASSETS:{async fetch(request){
  const u=new URL(request.url);const rel=u.pathname.slice(1);
  if(rel==='shared/voice-pack/engine-worker.mjs')return new Response(fixtureWorker,{headers:{'content-type':'text/javascript'}});
  if(rel.startsWith('shared/voice-pack/')){
    const key=rel.slice('shared/voice-pack/'.length);
    if(key==='pack/manifest.json'){counts.set(key,(counts.get(key)||0)+1);return Response.json(m);}
    if(content.has(key)){counts.set(key,(counts.get(key)||0)+1);await new Promise(r=>setTimeout(r,25));const b=Buffer.from(content.get(key));if(bad&&key==='pack/model-02.bin')b[0]^=255;transferred+=b.length;return new Response(b);}
    unexpected.push(rel);return new Response(null,{status:404});
  }
  if(rel.startsWith('shared/foreign-voice-pack/')){unexpected.push(rel);return new Response(null,{status:404});}
  try{const bytes=await fs.readFile('dist/'+rel);const type={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',woff2:'font/woff2',png:'image/png'}[rel.split('.').at(-1)]||'application/octet-stream';
    return new Response(bytes,{headers:{'content-type':type,'access-control-allow-origin':'*'}});
  }catch{return new Response(null,{status:404});}
}},CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>new URL(r.url).pathname==='/api/accounts/me'?Response.json({ok:true,account}):Response.json({ok:false},{status:404})})}};
const server=http.createServer(async(req,res)=>{try{const response=await siteWorker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),api);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch(e){res.writeHead(500).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const apple=process.env.ENGINE==='webkit',engine=apple?webkit:chromium,exe=apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;let browser;
try{
  browser=await engine.launch(exe?{executablePath:exe}:{});
  const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
  const outside=[],posts=[];
  await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==origin){outside.push(u.href);return r.abort();}if(r.request().method()==='POST')posts.push(u.pathname);return r.continue();});
  await ctx.addInitScript(()=>{window.events=[];const send=Worker.prototype.postMessage,seen=new WeakSet();Worker.prototype.postMessage=function(m,...a){if(!seen.has(this)){seen.add(this);this.addEventListener('message',e=>{const d=e.data||{};window.events.push({kind:d.kind,bytes:d.bytes,total:d.total,verified:d.verified===true,reason:d.reason});});}return send.call(this,m,...a);};});
  const p=await ctx.newPage();p.setDefaultTimeout(15000);
  async function open(){
    await p.goto(origin+'/settings/settings.html');await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready===true);
    await p.evaluate(()=>{localStorage.ai_custom_characters=JSON.stringify([{id:'a',name:'测试角色'}]);});
    await p.locator('.lp-item[data-idx="2"]').tap();const host=p.locator('.v9-shadow-host[data-v9-page="03"]');
    await host.locator('#openRoleSpeech').tap();const panel=host.locator('#localRoleSpeech03');
    await panel.locator('[data-field="mode"]').selectOption('builtin');return panel;
  }
  let panel=await open();let button=panel.locator('[data-pack-download]');
  assert.equal(await button.isVisible(),true);assert.equal(counts.size,0);
  await button.tap();await panel.locator('.voice-pack-download progress:visible').waitFor();
  await p.waitForFunction(()=>events.some(x=>x.kind==='error'&&x.reason==='pack-integrity'));
  await panel.locator('.voice-pack-download [role="status"]').filter({hasText:'校验失败'}).waitFor();
  assert.equal(await p.evaluate(()=>events.some(x=>x.kind==='installed'||x.kind==='initializing'||x.kind==='audio')),false);
  const status=()=>p.evaluate(()=>new Promise(resolve=>MaoBuiltinSpeech.checkPack('chinese',resolve)));
  const first=await status();assert.equal(first.chunks,2);assert.equal(first.voices,0);assert.equal(first.installed,false);
  bad=false;panel=await open();button=panel.locator('[data-pack-download]');await button.tap();
  await button.filter({hasText:'检查已下载'}).waitFor();
  assert.equal(counts.get('pack/model-00.bin'),1);assert.equal(counts.get('pack/model-01.bin'),1);assert.equal(counts.get('pack/model-02.bin'),2);
  assert.equal(counts.get('pack/manifest.json'),1);assert.deepEqual(await status(),{kind:'status',chunks:6,voices:12,metadata:true,installed:true});
  const install=await p.evaluate(()=>events);assert.ok(install.some(x=>x.kind==='installed'&&x.verified));
  const progress=install.filter(x=>x.kind==='progress');assert.ok(progress.some(x=>x.bytes>0&&x.bytes<x.total));assert.equal(progress.at(-1).bytes,progress.at(-1).total);
  assert.ok(!install.some(x=>['initializing','ready','audio'].includes(x.kind)));const before=JSON.stringify([...counts]);
  panel=await open();await panel.locator('[data-pack-download]').filter({hasText:'检查已下载'}).waitFor();
  await panel.locator('[data-audition-text]').fill('你好');await panel.locator('[data-action="preview"]').tap();
  await p.waitForFunction(()=>events.some(x=>x.kind==='error'&&x.reason==='engine-init'));
  const speech=await p.evaluate(()=>events);assert.ok(speech.some(x=>x.kind==='initializing'));assert.ok(!speech.some(x=>['ready','audio'].includes(x.kind)));
  assert.match(await panel.locator('[data-pack-download]').textContent(),/检查已下载/);
  assert.deepEqual(await status(),{kind:'status',chunks:6,voices:12,metadata:true,installed:true});assert.equal(JSON.stringify([...counts]),before);
  assert.equal(outside.length,0);assert.equal(posts.length,0);assert.equal(unexpected.length,0);
  console.log(JSON.stringify({engine:engine.name(),version:browser.version(),partialChunks:first.chunks,finalChunks:6,finalVoices:12,transferred,verifiedProgress:true,failedInitKeptCache:true,providerPosts:posts.length}));
}finally{await browser?.close();await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}
