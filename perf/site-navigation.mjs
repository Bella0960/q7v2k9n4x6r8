// npm run build && node perf/site-navigation.mjs > routes.ndjson
// One fresh HTTP cache per destination and round. Keep it for the immediate revisit.
// No request routing (Playwright routing would disable the browser HTTP cache).
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = process.env.DIST || 'dist';
const apple = process.env.ENGINE === 'webkit';
const rounds = Number(process.env.N || 5);
const widths = (process.env.WIDTHS || '390').split(',').map(Number);
assert.ok(Number.isInteger(rounds) && rounds > 0 && widths.every(w => w > 0));
const back = {
  inspect:'#backHome', memory:'.top-nav .nav-text:first-child', forum:'#backButton',
  wallet:'#wallet-page .nav-close', music:'button[onclick*="index.html"]',
  theme_store:'#backButton', tutorial:'#headerTag', takeout:'[onclick="returnFromTakeout()"]',
  couple:'.nav button:first-child', games:'#backHome', cafe:'#goHome', live_room:'#backBtn',
  library:'.js-to-desktop', envelope:'#homeBack', diary:'#p-diary .nav button:first-child',
  novelstudio:'#novelDesktopReturn', dreamtravel:'#backHome', chat:'.r21-desktop-return',
};
const html = fs.readFileSync(root + '/index.html','utf8');
const tiles = [...html.matchAll(/<button\b[^>]*data-drag="app_([^"]+)"[^>]*>/g)].map(m => m[1]);
// app_beauty is a retired shortcut migrated to theme_studio by the desktop.
const allApps = tiles.filter(id => id !== 'beauty').concat('contacts','moments','me');
// Explicit diagnostic CLI subset only; normal official CI still measures every entry.
const entryArgs = process.argv.slice(2);
assert.ok(entryArgs.every(arg=>/^--entry=[a-z_]+$/.test(arg)),'Unknown site-navigation argument');
const requestedEntries = entryArgs.map(arg=>arg.slice(8));
assert.ok(requestedEntries.every(id=>allApps.includes(id)),'Unknown diagnostic entry');
const apps = requestedEntries.length ? [...new Set(requestedEntries)] : allApps;
if(requestedEntries.length)console.log('::notice title=site-nav diagnostic subset::'+apps.join(','));
assert.ok(tiles.includes('chat') && tiles.includes('settings') && tiles.length >= 33);
assert.equal(new Set(allApps).size,allApps.length);
const browser = await (apple ? webkit : chromium).launch();
const roots = [process.env.BASE,root].filter(Boolean);
let failed = false;
// Per-entry results are also published as workflow annotations and a step
// summary: the ndjson artifact has no read channel for the reviewing agents,
// while annotations are visible on the run page. Budgets and the exit code
// are unchanged; this only reports what was already measured.
const summaryRows = [];
function report(samples, key, budget) {
  const values = samples.map(s=>s[key]).sort((a,b)=>a-b);
  const p95 = values[Math.ceil(.95*values.length)-1];
  summaryRows.push({id:samples[0]?.id,key,budget,p95,
    median:values[Math.floor(values.length/2)],n:values.length});
  if (values.length !== rounds || !values.every(Number.isFinite) || p95 > budget) {
    failed = true;
    console.error(samples[0]?.id, key, {p95,budget,n:values.length});
  }
}
function publishSummary() {
  const engine = apple ? 'webkit' : 'chromium';
  const esc = s => String(s).replace(/%/g,'%25').replace(/\r/g,'%0D').replace(/\n/g,'%0A');
  for (const key of ['cold','warm','coldBack','warmBack']) {
    const rows = summaryRows.filter(r=>r.key===key);
    if (!rows.length) continue;
    const over = rows.filter(r=>!(r.p95<=r.budget)).sort((a,b)=>b.p95-a.p95);
    const medians = rows.map(r=>r.median).filter(Number.isFinite).sort((a,b)=>a-b);
    const median = medians[Math.floor(medians.length/2)];
    console.log('::notice title=site-nav '+engine+' '+key+'::over='+over.length+'/'+rows.length+
      ' budget='+rows[0].budget+' medianOfMedians='+median+' '+
      esc(over.map(r=>r.id+':'+r.p95+'/'+r.median).join(',')));
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = ['## site-navigation '+engine+' (p95 of '+rounds+', ms)','',
      '| entry | cold≤1500 | warm≤1000 | coldBack≤500 | warmBack≤500 |','|---|---|---|---|---|'];
    for (const id of [...new Set(summaryRows.map(r=>r.id))]) {
      const cell = key => { const r = summaryRows.find(r=>r.id===id&&r.key===key);
        return r ? String(r.p95) : 'n/a'; };
      lines.push('| '+id+' | '+cell('cold')+' | '+cell('warm')+' | '+cell('coldBack')+' | '+cell('warmBack')+' |');
    }
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n')+'\n'); } catch {}
  }
}
async function run(id,width,i,root) {
  // Only the local-root benchmarks need a minimal local authenticated fixture:
  // use the actual product account-scope script and same-origin session probe,
  // without routing requests through Playwright (HTTP cache remains genuine).
  const server = await startPwaBuiltServer({root,navigationAccountFixture:['contacts','me','moments'].includes(id)});
  const nested = ['contacts','moments','me'].includes(id);
  // The current official DIST must exercise the local route, never pass via
  // the fallback. Optional historical BASE may still own contacts in R21;
  // inspect its classic bridge (Vite extracts inline home scripts).
  const bridgePath=root+'/shared/js/chat-v21-bridge.js';
  const localContacts = id==='contacts' && (root===(process.env.DIST||'dist') ||
    (fs.existsSync(bridgePath)&&fs.readFileSync(bridgePath,'utf8').includes('v21R34CreateContactRoot')));
  const localMe = id==='me' && (root===(process.env.DIST||'dist') ||
    (fs.existsSync(bridgePath)&&fs.readFileSync(bridgePath,'utf8').includes('v21R34CreateMeRoot')));
  const localMoments = id==='moments' && (root===(process.env.DIST||'dist') ||
    (fs.existsSync(bridgePath)&&fs.readFileSync(bridgePath,'utf8').includes('v21R34CreateMomentsRoot')));
  const localRoot=localContacts||localMe||localMoments;
  const tile = '[data-drag="app_'+(nested?'chat':id)+'"]';
  const p = await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],
    viewport:{width,height:844}, deviceScaleFactor:1, serviceWorkers:'block'});
  // Navigation waits get load headroom; measured ms and p95 budgets below are unchanged.
  p.setDefaultTimeout(20000);
  const errors = [];
  p.on('pageerror', e=>errors.push(e.message));
  const sample = {root,id,width,i,engine:browser.browserType().name(),version:browser.version(),release:server.release,localContacts,localMe,localMoments};
  try {
    await p.addInitScript(admin=>{
      if(admin && location.pathname==='/index.html'){
        // Simulate only the server-rendered role meta in this local fixture.
        const head = new MutationObserver(()=>{
          if(!document.head)return;
          head.disconnect();
          const meta=document.createElement('meta');
          meta.name='mao-account-role'; meta.content='super_admin'; document.head.append(meta);
        });
        head.observe(document,{childList:true,subtree:true});
      }
      // Benchmark instrumentation captures *only* the test's click timestamp
      // before the normal test-fixture account namespace wrapper is installed.
      // This preserves the desktop→contact timing across both documents; no
      // product storage data is read or exposed.
      const benchmarkClock = sessionStorage;
      window.__maoBenchClick=()=>Number(benchmarkClock.getItem('__mao_bench_click')||0);
      document.addEventListener('click',()=>benchmarkClock.setItem('__mao_bench_click',String(Date.now())),true);
      window.tasks=[];
      if(PerformanceObserver.supportedEntryTypes.includes('longtask'))
        new PerformanceObserver(l=>tasks.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask'});
    },id==='admin_center');
    async function hit(selector){
      const result=await p.waitForFunction(sel=>{
        if(document.readyState==='loading' || !performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd)return;
        for(const e of document.querySelectorAll(sel)){
          const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          if(r.width && r.height && !e.disabled && !e.closest('[inert]') &&
            e.contains(document.elementFromPoint(x,y)))return {x,y};
        }
      },selector);
      return result.jsonValue();
    }
    async function tap(selector){
      // Wait for the target to stop moving (desktop page restore / scroll
      // animation on WebKit) so the tap does not land on stale coordinates
      // and miss the navigation entirely. Budgets are unchanged.
      let point=await hit(selector);
      for(let i=0;i<20;i++){
        await p.waitForTimeout(60);
        const next=await hit(selector);
        if(Math.abs(next.x-point.x)<2&&Math.abs(next.y-point.y)<2){point=next;break;}
        point=next;
      }
      await p.touchscreen.tap(point.x,point.y);
    }
    async function measure(key,selector,start){
      await hit(selector);
      const data=await p.evaluate(async start=>{
        const at=start||window.__maoBenchClick();
        const ready=Date.now()-at;
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const nav=performance.getEntriesByType('navigation')[0],res=performance.getEntriesByType('resource');
        return {ready,ms:Date.now()-at,doc:nav.transferSize,bytes:res.reduce((n,r)=>n+r.transferSize,0),
          requests:res.filter(r=>r.transferSize).length,dom:document.all.length,
          maxTask:PerformanceObserver.supportedEntryTypes.includes('longtask')?Math.max(0,...tasks):null};
      },start);
      assert.ok(Number.isFinite(data.ms) && data.ms>=0);
      sample[key]=data.ms;
      sample[key+'Trace']=data;
    }
    await p.goto(server.origin+'/index.html',{waitUntil:'domcontentloaded'});
    await hit('[data-drag="app_chat"]');
    const href=await p.locator(tile).getAttribute('data-href');
    for(const mode of ['cold','warm']){
      const page=await p.locator(tile).evaluate(e=>e.closest('.home-page')?.dataset.page);
      if(page!=null && await p.locator('.dot.active').getAttribute('data-page')!==page){
        await tap('.page-dots [data-page="'+page+'"]');
        await p.waitForFunction(n=>Math.abs(homeScreen.scrollLeft-homeScreen.clientWidth*n)<2,Number(page));
      }
      sample.phase=mode+':desktop-tile';
      await tap(tile);
      await p.waitForURL(u=>u.pathname===new URL(href,server.origin).pathname,{waitUntil:'commit'});
      if(nested)await hit('#p-home.active .r21-desktop-return');
      const start=nested ? await p.evaluate(()=>window.__maoBenchClick()) : null;
      if(nested)assert.ok(start>0,'Desktop tap timestamp must survive the actual navigation');
      let documentToken=null;
      if(localRoot){
        await p.waitForFunction(()=>window.__MAO_ACCOUNT_SCOPE__?.ready&&window.MaoV21Chat?.listContacts);
        documentToken=await p.evaluate(()=>window.__maoNavigationDocumentToken=crypto.randomUUID());
      }
      if(nested){
        sample.phase=mode+':enter-root';
        await tap("#p-home.active .tabs button[onclick=\"go('"+id+"',true)\"]");
        if(localRoot){
          await p.waitForFunction(({token,id})=>location.pathname.endsWith('/home.html')&&new URLSearchParams(location.search).get('page')===id&&
            window.__maoNavigationDocumentToken===token&&window.__MAO_ACCOUNT_SCOPE__?.ready&&
            window.__MAO_ACCOUNT_SCOPE__.lastVerifiedAt>=window.__maoBenchClick()&&
            document.querySelector('#p-'+id+'.active')?.inert===false,{token:documentToken,id});
          await hit(id==='contacts'?'#p-contacts.active .contact-directory .folder-head':id==='me'?'#p-me.active .archive-link':'#p-moments.active .rootactions button');
        }else await p.waitForURL(u=>u.pathname.endsWith('/r21.html') && u.searchParams.get('page')===id,{waitUntil:'commit'});
      }
      const exit=nested?'#p-'+id+'.active .tabs button:first-child':
        back[id] || 'a[href$="/index.html"],button[onclick*="index.html"]';
      sample.phase=mode+':ready-root';
      await measure(mode,exit,start);
      sample.phase=mode+':return-root';
      if(id==='wallet')await p.locator(exit).tap(); // Wait for the moving control to settle.
      else await tap(exit);
      if(nested){
        if(localRoot)await p.waitForFunction(token=>location.pathname.endsWith('/home.html')&&!new URLSearchParams(location.search).has('page')&&
          window.__maoNavigationDocumentToken===token&&window.__MAO_ACCOUNT_SCOPE__?.ready&&
          window.__MAO_ACCOUNT_SCOPE__.lastVerifiedAt>=window.__maoBenchClick()&&document.querySelector('#p-home.active')?.inert===false,documentToken);
        await hit('#p-home.active .r21-desktop-return');
      }
      const ret=nested ? await p.evaluate(()=>window.__maoBenchClick()) : null;
      if(nested)assert.ok(ret>0,'Root return tap timestamp must survive the actual navigation');
      sample.phase=mode+':return-desktop';
      if(nested)await tap('#p-home.active .r21-desktop-return');
      await p.waitForURL('**/index.html*',{waitUntil:'commit'});
      await measure(mode+'Back',tile,ret);
    }
    assert.deepEqual(errors,[]);
  }catch(e){
    failed=true;
    sample.error={path:new URL(p.url()).pathname,reason:e.message.slice(0,240),errors};
    console.error(id,sample.error);
  }finally{await p.close();await server.close();}
  console.log(JSON.stringify(sample));
  return sample;
}
try{
  // One unmeasured warmup navigation: the first measured entry otherwise
  // absorbs browser/JIT/font-cache startup (inspect, the first tile, was
  // the sole cold outlier at 1520ms vs a 174ms median while its page is
  // 4KB). Budgets, rounds and entries measured are unchanged.
  try {
    const server = await startPwaBuiltServer({root});
    const p = await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],
      viewport:{width:widths[0],height:844}, deviceScaleFactor:1, serviceWorkers:'block'});
    await p.goto(server.origin+'/index.html',{waitUntil:'load'});
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    await p.close(); await server.close();
  } catch {}
  for(const width of widths)for(const id of apps){
    const samples=[];
    for(let i=0;i<rounds;i++)for(const dir of i%2?[...roots].reverse():roots){
      const row=await run(id,width,i,dir);
      if(dir===root)samples.push(row);
    }
    for(const [key,limit] of Object.entries({cold:1500,warm:1000,coldBack:500,warmBack:500}))
      report(samples,key,limit);
  }
}finally{await browser.close();}
publishSummary();
if(failed)process.exitCode=1;
