import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const data=new Map([['workData','original'],['workData:role._','legacy']]);
function open(id,accountId){
  const window={location:{search:'?id='+encodeURIComponent(id)},document:{querySelector:()=>({content:accountId})},
    __MAO_ACCOUNT_SCOPE__:{ready:true,accountId},
    localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}};
  for(const file of ['shared/js/phone/inspect_account_guard.js','wallet/js/role-wallet-scope.js'])
    vm.runInNewContext(readFileSync(file,'utf8'),{window,URLSearchParams});
  return window.localStorage;
}
const cases=[];
for(const account of ['MAO-AAAAAAAAAAAA','MAO-BBBBBBBBBBBB']){
  for(const id of ['甲','乙','me','default','a:b','a%3Ab','a'.repeat(200),'a'.repeat(201)]){
    const value=account+id;
    open(id,account).setItem('workData',value);
    cases.push(()=>assert.equal(open(id,account).getItem('workData'),value));
  }
}
cases.forEach(check=>check());
assert.throws(()=>open('甲',null).setItem('workData','bad'));
assert.equal(data.get('workData'),'original');
assert.equal(data.get('workData:role._'),'legacy');
