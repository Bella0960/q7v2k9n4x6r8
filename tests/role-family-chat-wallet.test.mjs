import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const src = readFileSync(new URL('../shared/js/phone/role_family_cards.js', import.meta.url), 'utf8');
const key = 'maomao_role_family_cards_v1';
const issue = {id:'rfc_r21:fixture',roleId:'role-a',roleName:'角色甲',amount:12.5,createdAt:100};
function wallet() {
  const window = {};
  let value, fail = false;
  runInNewContext(src, {window, localStorage: {
    getItem: k => { assert.equal(k,key); return value; },
    setItem: (k,v) => { assert.equal(k,key); if (fail) throw Error('failure'); value=v; }
  }});
  return {api:window.RoleFamilyCards, set: v=>{value=v;}, fail: f=>{fail=f;}};
}
test('R21 issuance is pending, then usable; replay preserves state and checks role', () => {
  const {api} = wallet();
  const old = api.createInvite({roleId:'role-old',monthlyLimit:50,singleLimit:20});
  assert.equal(api.recordChatInvite(issue).status, 'pending');
  assert.equal(api.canUse(api.find(issue.id),10),false);
  assert.equal(api.update(issue.id,'accept').ok,true);
  assert.equal(api.canUse(api.find(issue.id),10),true);
  assert.equal(api.consume(issue.id,10,'fixture','shop').ok,true);
  assert.equal(api.recordChatInvite({...issue,amount:21}).monthlyLimit,12.5);
  assert.equal(api.find(issue.id).history.length,1);
  assert.equal(api.recordChatInvite({...issue,roleId:'role-b'}),null);
  assert.equal(api.readAll().length,2);
  assert.equal(api.find(old.id).status,'pending');
});
test('a failed write does not claim issuance; retry adds only one; damaged storage is not overwritten', () => {
  const w = wallet();
  w.fail(true);
  assert.equal(w.api.recordChatInvite(issue),null);
  assert.equal(w.api.readAll().length,0);
  w.fail(false);
  assert.equal(w.api.recordChatInvite(issue).id,issue.id);
  assert.equal(w.api.recordChatInvite(issue).id,issue.id);
  assert.equal(w.api.readAll().length,1);
  w.set('broken');
  assert.equal(w.api.recordChatInvite(issue),null);
  assert.equal(w.api.readAll().length,0);
});
