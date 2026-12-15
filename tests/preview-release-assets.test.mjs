import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { previewReleaseAssets } from '../scripts/preview-release-assets.mjs';

const current = 'c'.repeat(24), old = 'd'.repeat(24);
test('preview middleware validates stamped assets and delegates bytes to the static server', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'mao-preview-'));
  const root = join(temp, 'dist');
  await mkdir(root);
  await mkdir(join(root,'shared/js'),{recursive:true});
  await mkdir(join(root,'account'));
  await writeFile(join(root, 'pwa-release.json'), JSON.stringify({release:current}));
  await writeFile(join(root, 'app.js'), 'const ready=true;');
  await writeFile(join(root, 'app.css'), 'body{}');
  for(const path of ['shared/js/mao-account-scope.js','account/account-scope.js']) await writeFile(join(root,path),'guard');
  await writeFile(join(temp, 'outside.js'), 'private');
  let canSymlink = true;
  try { await symlink(join(temp, 'outside.js'), join(root, 'outside.js')); }
  catch (error) { if (error.code === 'EPERM' || error.code === 'EACCES') canSymlink = false; else throw error; }
  const handler = previewReleaseAssets(root);
  let delegated=0;
  const server = createServer((req,res) => handler(req,res,async()=>{
    delegated++;
    const path=new URL(req.url,'http://preview.invalid').pathname;
    if(!['/app.js','/app.css','/shared/js/mao-account-scope.js','/account/account-scope.js'].includes(path)) {res.statusCode=418;return res.end('next');}
    res.setHeader('Content-Type',path.endsWith('.css')?'text/css':'text/javascript');
    res.end(await readFile(join(root,path)));
  }));
  try {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = path => fetch(base+path);
    const good = await get('/app.js?v=1&mao_rev='+current);
    assert.equal(good.status,200);assert.equal(good.headers.get('x-mao-release'),current);
    assert.equal(await good.text(),'const ready=true;');assert.equal(delegated,1);
    const css = await get('/app.css?mao_rev='+current);
    assert.equal(css.status,200);assert.match(css.headers.get('content-type'),/^text\/css/);assert.equal(await css.text(),'body{}');
    for(const path of ['/app.js?mao_rev='+old,'/app.js?mao_rev='+current+'&mao_rev='+old]){
      const response=await get(path);assert.equal(response.status,409);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('x-mao-release'),null);
    }
    const missing=await get('/missing.js?mao_rev='+current);assert.equal(missing.status,404);assert.equal(missing.headers.get('x-mao-release'),null);
    if(canSymlink) assert.equal((await get('/outside.js?mao_rev='+current)).status,404);
    assert.equal(delegated,2);
    const legacy=await get('/app.js');assert.equal(legacy.status,200);assert.equal(legacy.headers.get('x-mao-release'),null);
    for(const path of ['/index.html?mao_rev='+current,'/api/app.js?mao_rev='+current]) assert.equal((await get(path)).status,418);
    for(const path of ['/shared/js/mao-account-scope.js','/account/account-scope.js']){
      const response=await get(path+'?mao_rev='+old);assert.equal(response.status,200);assert.equal(response.headers.get('x-mao-release'),current);assert.equal(response.headers.get('cache-control'),'no-store');
    }
    await writeFile(join(root,'pwa-release.json'),JSON.stringify({release:old}));
    assert.equal((await get('/app.js?mao_rev='+current)).status,409);
    await writeFile(join(root,'pwa-release.json'),'invalid');
    assert.equal((await get('/app.js?mao_rev='+old)).status,503);
    const guard=await get('/shared/js/mao-account-scope.js?mao_rev='+old);assert.equal(guard.status,200);assert.equal(guard.headers.get('x-mao-release'),null);
  } finally { await new Promise(resolve=>server.close(resolve)); await rm(temp,{recursive:true,force:true}); }
});
