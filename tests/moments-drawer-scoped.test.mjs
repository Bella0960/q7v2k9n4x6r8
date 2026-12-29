import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../shared/js/chat-v21-bridge.js',import.meta.url),'utf8');
const policySource=readFileSync(new URL('../shared/js/phone/chat-message-policy.js',import.meta.url),'utf8');
const listener=source.match(/renderMomentCard\(\);\s*(window\.addEventListener\('storage', function \(event\) \{[\s\S]*?\n    \}\);)/)?.[1];
assert.ok(listener);
const A='MAO-AAAAAAAAAAAA', own='__mao_account_v1__'+A+'__', other='__mao_account_v1__MAO-BBBBBBBBBBBB__';
for(const withPolicy of [false,true])test('drawer event decoding preserves ownership (policy='+withPolicy+')',()=>{
  let handler,renders=0;
  const scope={ready:true,role:'user',accountId:A};
  const window={__MAO_ACCOUNT_SCOPE__:scope,addEventListener:(type,cb)=>{assert.equal(type,'storage');handler=cb}};
  if(withPolicy)runInNewContext(policySource,{window});
  runInNewContext(listener,{window,MOMENTS_KEY:'moments',renderMomentCard:()=>renders++});
  for(const key of [null,'moments',other+'moments',own+other+'moments',other+own+'moments',own+'moments-other'])handler({key});
  assert.equal(renders,0);
  for(const key of [own+'moments',own+own+'moments'])handler({key});
  assert.equal(renders,2);
  scope.ready=false;handler({key:own+'moments'});assert.equal(renders,2);
  scope.ready=true;scope.role='super_admin';handler({key:'moments'});handler({key:own+'moments'});assert.equal(renders,3);
  delete window.__MAO_ACCOUNT_SCOPE__;handler({key:'moments'});handler({key:other+'moments'});assert.equal(renders,4);
});
