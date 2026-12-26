import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for(const [name,engine] of Object.entries({chromium,webkit}))test('installed service worker returns the exact scene lifecycle script offline: '+name,{timeout:65000},async()=>{
 const srv=await startPwaBuiltServer();let browser;
 try{
  const exe=name==='webkit'?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH;
  browser=await engine.launch(exe?{executablePath:exe}:{});
  const ctx=await browser.newContext({serviceWorkers:'allow'}),pg=await ctx.newPage();
  await pg.goto(srv.origin+'/pwa-release.json');
  const pathname='/chat/date/story-lifecycle.js?mao_rev='+srv.release;
  const [sw,html,script]=await Promise.all(['dist/sw.js','dist/chat/date/date.html','dist/chat/date/story-lifecycle.js'].map(p=>readFile(p,'utf8')));
  assert.ok(sw.includes('.'+pathname)&&html.includes('.'+pathname.slice('/chat/date'.length)));
  await pg.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});
  await pg.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:22000});
  const fetchScript=url=>fetch(url).then(async r=>({ok:r.ok,release:r.headers.get('x-mao-release'),mime:r.headers.get('content-type'),body:await r.text()}));
  const first=await pg.evaluate(fetchScript,pathname);assert.ok(first.ok);assert.equal(first.release,srv.release);assert.match(first.mime,/javascript/);assert.equal(first.body,script);
  await pg.waitForFunction(async url=>!!await caches.match(url),pathname);
  await ctx.setOffline(true);const off=await pg.evaluate(fetchScript,pathname);assert.equal(off.body,script);assert.equal(off.release,srv.release);assert.ok(off.ok);
  await ctx.close();
 }finally{await browser?.close();await srv.close();}
});
