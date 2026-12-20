import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { serveQaAndroidAppLinks } from '../worker/lib/qa-android-app-links.js';

const path = '/.well-known/assetlinks.json';
const host = 'test-mao.invalid';
const cert = Array(32).fill('A5').join(':');
const env = {
  MAO_IDENTITY_MODE: 'delegated_preview',
  MAO_QA_ANDROID_HOST_HASH: createHash('sha256').update(host).digest('hex'),
  MAO_QA_ANDROID_SIGNING_SHA256: cert,
};
const url = 'https://' + host + path;

test('only publishes the QA package and approved certificate; GET/HEAD have no redirects or private data', async () => {
  const response = await serveQaAndroidAppLinks(new Request(url), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  assert.equal(response.headers.get('location'), null);
  const body = await response.text();
  assert.deepEqual(JSON.parse(body), [{
    relation:['delegate_permission/common.handle_all_urls'],
    target:{ namespace:'android_app', package_name:'com.maomao.directlaunch.qa', sha256_cert_fingerprints:[cert] },
  }]);
  assert.doesNotMatch(body, /test-mao|token|session/);
  const head = await serveQaAndroidAppLinks(new Request(url,{method:'HEAD'}), env);
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
});

test('cannot be served in production, through workers.dev, by POST or via invalid/absent config', async () => {
  const variants = [
    [url,{...env,MAO_IDENTITY_MODE:'local'}],
    [url,{}],
    [url,{...env,MAO_QA_ANDROID_SIGNING_SHA256:'not-a-fingerprint'}],
    [url,{...env,MAO_QA_ANDROID_HOST_HASH:''}],
    ['https://other.workers.dev'+path,env],
    ['https://'+host+':8443'+path,env],
    ['http://'+host+path,env],
    [url+'?unexpected=1',env],
    [url+'/',env],
    [url,env,'POST'],
  ];
  for (const [target,vars,method] of variants) {
    const response = await serveQaAndroidAppLinks(new Request(target,{method}),vars);
    assert.equal(response.status,404,target);
    assert.equal(await response.text(),'');
  }
});

test('the Worker uses an exact well-known route and no production configuration opts in', () => {
  const at = (path) => readFileSync(new URL('../'+path,import.meta.url),'utf8');
  assert.match(at('worker.js'),/pathname === '\/\.well-known\/assetlinks\.json'/);
  assert.match(at('wrangler.qa.jsonc'),/"MAO_QA_ANDROID_SIGNING_SHA256"/);
  for (const name of ['wrangler.jsonc','wrangler.app.jsonc','wrangler.qa-identity-core.jsonc']) {
    assert.doesNotMatch(at(name),/MAO_QA_ANDROID_/);
  }
});
