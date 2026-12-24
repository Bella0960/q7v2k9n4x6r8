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


test('only formally linked persisted role gifts can recover pending wallet entries; legacy actual card IDs resolve without minting', () => {
  const {api} = wallet();
  const roleId='role-a', actionId='action-1';
  const msg={role:'assistant', type:'family', actionId, time:120, senderName:'角色甲',
    familyWallet:{id:'rfc_r21:'+JSON.stringify([roleId,actionId]),amount:500}};
  assert.equal(api.recordLinkedMessage('role-b',msg),null);
  assert.equal(api.recordLinkedMessage(roleId,{...msg,hiddenInV21:true}),null);
  assert.equal(api.recordLinkedMessage(roleId,{...msg,role:'user'}),null);
  assert.equal(api.recordLinkedMessage(roleId,{type:'family',role:'assistant',gift:{name:'500'},time:120}),null);
  assert.equal(api.readAll().length,0);
  const linked=api.recordLinkedMessage(roleId,msg);
  assert.equal(linked.status,'pending');
  assert.equal(api.linkedCard(roleId,msg).id,linked.id);
  assert.equal(api.linkedCard('role-b',msg),null);
  assert.equal(api.update(linked.id,'accept').ok,true);
  assert.equal(api.consume(linked.id,40,'fixture','shop').ok,true);
  assert.equal(api.update(linked.id,'pause').ok,true);
  assert.equal(api.recordLinkedMessage(roleId,msg).status,'paused');
  assert.equal(api.linkedCard(roleId,msg).history.length,1);
  const legacy=api.createInvite({roleId,kind:'intimate',monthlyLimit:100,singleLimit:20});
  const old={role:'assistant',type:'role_family_card',cardId:legacy.id};
  assert.equal(api.linkedCard(roleId,old).kind,'intimate');
  assert.equal(api.linkedCard('role-b',old),null);
  assert.equal(api.linkedCard(roleId,{...old,cardId:'missing'}),null);
  assert.equal(api.readAll().length,2);
});
