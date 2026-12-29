// Module-specific, non-destructive checkpoint backup. No global storage, no credentials, no model calls.
// System backup registration is deliberately separate until composite keys and restore validation are coordinated.
import {QuickTravel} from './quick-travel.js';
const fail=m=>{throw Error(m)};
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)&&!['constructor','prototype','__proto__'].includes(x)?x:fail('invalid id');
const MAX_BYTES=16*1024*1024;
const checkSize=raw=>{if(typeof raw!=='string'||raw.length>MAX_BYTES||new TextEncoder().encode(raw).length>MAX_BYTES)fail('剧本备份过大，不能安全处理')};
const assertOwn=(accountId,isCurrentAccount)=>{id(accountId);if(typeof isCurrentAccount!=='function'||isCurrentAccount(accountId)!==true)fail('账号已切换')};
function verified(checkpoint,accountId,campaignId,isCurrentAccount){
  const q=QuickTravel.restore({checkpoint,accountId,campaignId,isCurrentAccount,transport:async()=>fail('backup must never call API')});
  return q.checkpoint(); // normalized, whitelist-only schema; derived engine state is never imported.
}
export async function exportCampaign({store,accountId,campaignId,isCurrentAccount}){
  assertOwn(accountId,isCurrentAccount);id(campaignId);
  const row=await store.read(accountId,campaignId);assertOwn(accountId,isCurrentAccount);
  if(!row)fail('剧本不存在');
  if(row.accountId!==accountId||row.campaignId!==campaignId)fail('存档作用域不匹配');
  if(row.pending!==null)fail('当前有未确认的生成记录，请先恢复存档再备份');
  const checkpoint=verified(row.checkpoint,accountId,campaignId,isCurrentAccount);
  const raw=JSON.stringify({format:'mao-second-chapter-campaign',version:1,accountId,exportedAt:new Date().toISOString(),checkpoint});
  checkSize(raw);return raw;
}
export async function importCampaignCopy({store,accountId,raw,newCampaignId,isCurrentAccount}){
  assertOwn(accountId,isCurrentAccount);id(newCampaignId);checkSize(raw);
  let data;try{data=JSON.parse(raw)}catch{fail('剧本备份不是有效 JSON')}
  if(!data||data.format!=='mao-second-chapter-campaign'||data.version!==1||data.accountId!==accountId)fail('备份版本或账号不匹配');
  const old=data.checkpoint;
  if(!old||old.accountId!==accountId||newCampaignId===old.campaignId)fail('仅允许恢复为同账号的新副本');
  const canonical=verified(old,accountId,id(old.campaignId),isCurrentAccount);
  const checkpoint=verified({...canonical,campaignId:newCampaignId},accountId,newCampaignId,isCurrentAccount);
  assertOwn(accountId,isCurrentAccount);
  // Create-only CAS: no replacement or deletion, even if a different tab has created the same ID.
  await store.write(accountId,newCampaignId,null,checkpoint,null);
  assertOwn(accountId,isCurrentAccount);return {campaignId:newCampaignId,title:checkpoint.spec.title};
}
