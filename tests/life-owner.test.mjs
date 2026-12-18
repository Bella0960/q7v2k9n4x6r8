import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const window={};
vm.runInNewContext(readFileSync('shared/js/phone/inspect_account_guard.js','utf8'),{window});
const guard=window.InspectPhoneAccountGuard;
assert.throws(()=>guard.storyKey('r'));
const keys=new Set();
for(const accountId of ['MAO-AAAAAAAAAAAA','MAO-BBBBBBBBBBBB']){
  window.document={querySelector:()=>({content:accountId})};
  assert.equal(guard.state().mode,'blocked');
  window.__MAO_ACCOUNT_SCOPE__={accountId,ready:true};
  assert.equal(guard.canRead({}),false);
  assert.equal(guard.canRead({ownerAccountId:accountId}),true);
  for(const id of ['甲','乙','me','default'])keys.add(guard.storyKey(id));
}
assert.equal(keys.size,8);
