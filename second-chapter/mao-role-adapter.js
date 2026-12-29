// Read-only adapter against the existing account scope and PhoneStorage result API.
// Deliberately no getMemories(), chat_history_, writes, migration, or default global scope fallback.
import { characterCastingInput } from './quick-travel.js';
const fail=m=>{throw Error(m)};
export function createMAORoleAdapter(host=globalThis){
  const captured=host.__MAO_ACCOUNT_SCOPE__;
  const accountId=captured?.accountId;
  const owns=a=>!!captured&&host.__MAO_ACCOUNT_SCOPE__===captured&&captured.ready===true&&a===accountId&&/^MAO-[A-Z0-9]{12,24}$/.test(a);
  if(!owns(accountId))fail('account scope unavailable');
  const read=()=>{
    if(!owns(accountId))fail('account changed');
    const method=host.PhoneStorage?.result?.getCharacters;
    if(typeof method!=='function')fail('role repository unavailable');
    let result;try{result=method.call(host.PhoneStorage.result)}catch{fail('role repository unavailable')}
    if(!owns(accountId))fail('account changed');
    if(!result?.ok||!Array.isArray(result.value))fail('role repository read failed');
    return result.value;
  };
  return Object.freeze({accountId,isCurrentAccount:owns,
    list(){return read().filter(r=>r&&r.id!=null&&typeof r.name==='string'&&r.name.trim()).map(r=>({id:String(r.id),name:r.name}))},
    get(roleId){
      const roles=read().filter(r=>r&&String(r.id)===String(roleId));
      if(roles.length!==1)fail('role missing or ambiguous');
      const result=characterCastingInput(roles[0]);
      // Format accepted by suggestCasting; never include avatar, raw memories or unknown properties.
      return {id:result.sourceId,name:result.name,persona:result.persona,description:result.description,prompt:result.prompt,tone:result.tone};
    }
  });
}
