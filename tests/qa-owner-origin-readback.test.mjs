import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createExpectedQaOwnerProof, verifyOwnerQaSnapshot, QaPostUploadReadbackError,
  settleQaReadbackProbes, pollQaPostUpload
} from '../scripts/qa-owner-origin-readback.mjs';

const SOURCE='a'.repeat(40), PRIOR='b'.repeat(40), OTHER='c'.repeat(40);
const RELEASE='1'.repeat(24), PREVIOUS_RELEASE='2'.repeat(24);
const script=(release,text='// checked bytes')=>Buffer.from(`const BUILD_RELEASE = '${release}';\n${text}\n`);
const EXPECTED=createExpectedQaOwnerProof(SOURCE,{release:RELEASE},script(RELEASE));
function response(path,{commit=SOURCE,pwa=RELEASE,sw=script(RELEASE)}={}) {
  if (path==='/sw.js') return new Response(sw,{headers:{'content-type':'text/javascript; charset=utf-8'}});
  return Response.json(path==='/pwa-release.json' ? {release:pwa} : {sourceCommit:commit});
}
function synthetic(handle) {
  const requests=[];
  return {
    requests, fetchImpl:async (address,init)=>{
      const url=new URL(address);
      assert.equal(url.origin,'https://preview.mao520.com');
      assert.deepEqual([...url.searchParams.keys()],['qa_readback']);
      assert.equal(init.method,'GET');
      assert.equal(init.redirect,'manual');
      assert.equal(init.cache,'no-store');
      assert.equal(init.credentials,'omit');
      assert.ok(!Object.hasOwn(init.headers,'authorization'));
      requests.push([url.pathname,url.searchParams.get('qa_readback')]);
      return handle(url.pathname,url.searchParams.get('qa_readback'),init);
    }
  };
}
function probe(fixture,settings={}) {
  return pollQaPostUpload(
    index=>verifyOwnerQaSnapshot(EXPECTED,PRIOR,{...fixture,nonce:'check-'+index,...settings}),
    {sleep:async()=>{},signal:settings.signal,backoff:[0,750,1500,2500,4000]}
  );
}
test('exact owner source, PWA generation and Service Worker bytes all required in first round',async()=>{
  const fixture=synthetic(path=>response(path));
  assert.deepEqual(await probe(fixture),{attempts:1});
  assert.deepEqual(fixture.requests,[
    ['/qa-build-receipt.json','check-1'],['/pwa-release.json','check-1'],['/sw.js','check-1']
  ]);
});
test('prior owner source, transient status/network error, then mixed generation all retry by read-only per-round unique nonce',async()=>{
  const fixture=synthetic((path,round)=>{
    if (round==='check-1') return response(path,{commit:PRIOR,pwa:PREVIOUS_RELEASE,sw:script(PREVIOUS_RELEASE)});
    if (round==='check-2') {
      if (path==='/qa-build-receipt.json') return new Response('',{status:404});
      if (path==='/pwa-release.json') return new Response('',{status:429});
      throw new TypeError('fetch failed');
    }
    if (round==='check-3') return response(path,{pwa:PREVIOUS_RELEASE});
    return response(path);
  });
  assert.deepEqual(await probe(fixture),{attempts:4});
  assert.equal(fixture.requests.length,12);
  assert.deepEqual([...new Set(fixture.requests.map(([,nonce])=>nonce))],
    ['check-1','check-2','check-3','check-4']);
});
test('persistent previous receipt and matching-PWA but wrong SW bytes never succeed',async()=>{
  for(const [config,reason] of [
    [{commit:PRIOR},'stale-prior-source'],
    [{pwa:PREVIOUS_RELEASE},'mixed-pwa-generation'],
    [{sw:script(RELEASE,'// different bytes under same marker')},'mixed-pwa-generation']
  ]){
    const fixture=synthetic(path=>response(path,config));
    await assert.rejects(probe(fixture),e=>e?.reason===reason);
    assert.equal(fixture.requests.length,15);
  }
});
test('an unrelated live SHA or unreadable successful receipt is terminal, not a propagation delay',async()=>{
  for(const [read,reason] of [
    [path=>response(path,{commit:OTHER}),'unexpected-source'],
    [path=>path==='/qa-build-receipt.json' ? Response.json({sourceCommit:''}) : response(path),'malformed'],
    [path=>path==='/qa-build-receipt.json' ? Response.json(null) : response(path),'malformed'],
    [path=>path==='/sw.js' ? new Response('not javascript',{headers:{'content-type':'text/html'}}) : response(path),'malformed']
  ]){
    const fixture=synthetic(read);
    await assert.rejects(probe(fixture),e=>e?.reason===reason);
    assert.equal(fixture.requests.length,3);
  }
});
test('terminal authorization or redirect outranks concurrent transient statuses',async()=>{
  for(const status of [301,401,403]) {
    const fixture=synthetic(path=>new Response('',{status:path==='/sw.js'?status:429}));
    await assert.rejects(probe(fixture),e=>e?.reason==='auth-or-redirect');
    assert.equal(fixture.requests.length,3);
  }
  const temporary=new QaPostUploadReadbackError('temporarily-unavailable');
  const forbidden=new QaPostUploadReadbackError('auth-or-redirect');
  await assert.rejects(settleQaReadbackProbes([Promise.reject(temporary),Promise.reject(forbidden)]),e=>e===forbidden);
});
test('overall deadline stops unknown/hanging network even when the mock ignores cancellation',async()=>{
  const deadline=new QaPostUploadReadbackError('deadline');
  const ctl=new AbortController();
  const fixture=synthetic(()=>new Promise(()=>{}));
  const timer=setTimeout(()=>ctl.abort(deadline),10);
  try {
    await assert.rejects(probe(fixture,{signal:ctl.signal}),e=>e===deadline);
    assert.equal(fixture.requests.length,3);
  } finally {clearTimeout(timer);}
});
test('mismatched local SW generation stops before upload is attempted',()=>{
  assert.throws(()=>createExpectedQaOwnerProof(SOURCE,{release:RELEASE},script(PREVIOUS_RELEASE)),
    /refusing to upload/);
  const release = readFileSync(new URL('../scripts/qa-direct-release.mjs',import.meta.url),'utf8');
  assert.equal((release.match(/run\('npx', \['--yes', 'wrangler@4', 'deploy', '--config', 'wrangler\.qa\.jsonc'\]\);/g)||[]).length,1);
  assert.ok(release.lastIndexOf('const expectedOwnerProof')<release.lastIndexOf('QA_POSTUPLOAD_STATE:upload-started'));
  assert.ok(release.lastIndexOf('QA_POSTUPLOAD_STATE:verified')>release.lastIndexOf('liveWorkerVersion(CORE)'));
  assert.match(release,/const strictOwnerReadback = adaptive && qaOnly;/);
  assert.match(release,/await qaHttpSmoke\(coreInitialized,controller.signal\)/);
  assert.match(release,/assert\.equal\(qaVerified\.versionId,qaVersion\.versionId/);
  assert.match(release,/assert\.equal\(coreVerified\.versionId,coreVersion\.versionId/);
  assert.match(release,/controller\.abort\(new QaPostUploadReadbackError\('deadline'\)\),55000/);
});
