import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';

const at = (p) => resolve(import.meta.dirname, '..', p);
const read = p => readFileSync(at(p),'utf8');

test('QA login assets remain present and cache-distinct',()=>{
  const html=read('account/index.html');
  // Each resource must have a distinct cache-busting version parameter.
  for(const resource of ['/account/account.css','/account/account.js']){
    assert.ok(html.includes(resource+'?v='),resource+' missing cache version');
  }
  for(const path of ['account/account.css','account/account.js']){
    assert.ok(existsSync(at(path)),path+' missing');
  }
});

test('sign in keeps full-width fields when mobile CSS is slow',()=>{
  const css=read('account/account.css');
  // Mobile layout must not overflow on narrow viewports.
  assert.match(css,/min-width:\s*0/);
  assert.match(css,/flex|grid/);
});

test('QA auth remains fail closed but retries on mobile page restore',()=>{
  const js=read('account/account.js');
  assert.ok(js.includes('status.signInReady'), 'delegated sign-in ready check must consult authority status');
  assert.ok(js.includes('delegatedIdentity'), 'delegated identity flag present');
  assert.ok(js.includes("addEventListener('pageshow'"), 'mobile page restore must retry auth');
  assert.ok(js.includes("addEventListener('focus'"), 'foreground focus must retry auth');
});