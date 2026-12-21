import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
const { webkit, devices } = await import(process.env.ACCOUNT_TEST_PLAYWRIGHT || 'playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const browser = await webkit.launch({ executablePath: process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH });
const media = { '.html':'text/html', '.css':'text/css', '.js':'application/javascript', '.webp':'image/webp' };
const admission = { ok:true, identityMode:'delegated', qaIdentityCore:true, qaEnrollmentReady:true, signInReady:true, initialized:true };

function createFixture(mode) {
  const requested = new Set();
  let releaseAssets;
  const release = new Promise(resolve => { releaseAssets = resolve; });
  const server = createServer(async (req,res) => {
    const { pathname } = new URL(req.url,'http://127.0.0.1');
    requested.add(pathname);
    const json = (status,payload) => {
      res.writeHead(status,{ 'content-type':'application/json' });
      res.end(JSON.stringify(payload));
    };
    if (pathname === '/') { res.writeHead(302,{ Location:'/account/index.html' }); res.end(); return; }
    if (pathname === '/api/admin/bootstrap/status') return json(200,admission);
    if (pathname === '/api/accounts/me') return json(401,{ok:false,error:{code:'AUTH_REQUIRED', message:'fixture only'}});
    const suffix = extname(pathname);
    if (mode !== 'healthy' && (suffix === '.css' || suffix === '.webp')) await release;
    if (mode === 'stalled' && (suffix === '.css' || suffix === '.webp')) { res.writeHead(503); res.end(); return; }
    if (!media[suffix]) { res.writeHead(404); res.end(); return; }
    const file = resolve(root,'.'+pathname);
    if (!file.startsWith(root+'/')) { res.writeHead(403); res.end(); return; }
    try {
      const payload = await readFile(file);
      res.writeHead(200, {'content-type':media[suffix]});
      res.end(payload);
    } catch { res.writeHead(404); res.end(); }
  });
  return { requested, releaseAssets, server };
}

try {
  for (const [device, entry] of [['iPhone 13', '/'], ['iPhone SE', '/account/index.html']]) {
    for (const mode of ['stalled', 'delayed', 'healthy']) {
      const { requested, releaseAssets, server } = createFixture(mode);
      await new Promise(done => server.listen(0,'127.0.0.1',done));
      const origin = 'http://127.0.0.1:' + server.address().port;
      const context = await browser.newContext({ ...devices[device], reducedMotion:'reduce' });
      const page = await context.newPage(), errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        const start = performance.now();
        await page.goto(origin+entry,{waitUntil:'commit'});
        await page.getByRole('heading',{name:/欢迎来到/}).waitFor({state:'visible',timeout:5000});
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        const headingMs = Math.round(performance.now()-start);
        await page.getByRole('button',{name:'已有账号 · 登录'}).click({timeout:5000});
        const id = page.locator('#loginIdentifier');
        await id.fill('synthetic-test-id',{timeout:5000});
        const loginMs = Math.round(performance.now()-start);
        assert.equal(await id.inputValue(),'synthetic-test-id');
        assert.ok(requested.has('/api/admin/bootstrap/status'));
        assert.ok(![...requested].some(path => /chrome61-compat|phone_api_monitor|phone-api-monitor/.test(path)));
        if (mode !== 'healthy') assert.equal(await page.locator('#accountFirstPaint').count(),1);
        if (mode === 'delayed') await new Promise(resolve => setTimeout(resolve,3000));
        releaseAssets();
        if (mode !== 'stalled') {
          await page.locator('#accountFirstPaint').waitFor({state:'detached',timeout:5000});
          for (const id of ['#accountBaseStyle','#accountIvoryStyle']) {
            assert.equal(await page.locator(id).getAttribute('media'),'all');
          }
          assert.equal(await page.locator('#loginIdentifier').inputValue(),'synthetic-test-id');
          assert.equal(await page.locator('#loginPanel').isVisible(),true);
        }
        assert.ok((await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)));
        assert.deepEqual(errors,[]);
        console.log(JSON.stringify({device,mode,headingMs,loginMs}));
      } finally {
        releaseAssets();
        await context.close();
        server.closeAllConnections();
        await new Promise(done => server.close(done));
      }
    }
  }
} finally {
  await browser.close();
}
