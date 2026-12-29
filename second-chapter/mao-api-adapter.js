// Explicit, read-only selection of an EXISTING account-scoped API profile.
// Never selects or changes global active API, writes a mirror, or falls back to a stale config.
const fail=m=>{throw Error(m)};
function completionEndpoint(base){
  let url;try{url=new URL(base)}catch{fail('已保存方案的接口地址无效')}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)fail('已保存方案必须使用不含凭据或参数的 HTTPS 接口');
  const path=url.pathname.replace(/\/+$/,'');
  url.pathname=path.endsWith('/chat/completions')?path:path+'/chat/completions';
  return url.href;
}
export function createMAOApiAdapter(host=globalThis){
  const scope=host.__MAO_ACCOUNT_SCOPE__,accountId=scope?.accountId;
  const owns=()=>!!scope&&host.__MAO_ACCOUNT_SCOPE__===scope&&scope.ready===true&&/^MAO-[A-Z0-9]{12,24}$/.test(accountId);
  if(!owns())fail('账号作用域不可用');
  const rows=()=>{
    if(!owns())fail('账号已切换');
    const r=host.PhoneStorage?.result,method=r?.getApiProfiles;
    if(typeof method!=='function')fail('API 方案仓库不可用');
    let result;try{result=method.call(r)}catch{fail('API 方案读取失败')}
    if(!owns())fail('账号已切换');
    if(!result?.ok){
      if(String(result?.error?.code)==='NOT_FOUND')return [];
      fail('API 方案读取失败');
    }
    if(!Array.isArray(result.value)||result.value.some(x=>!x||typeof x!=='object'||x.id==null||!String(x.id).trim()))fail('API 方案格式损坏');
    if(new Set(result.value.map(x=>String(x.id))).size!==result.value.length)fail('API 方案 ID 重复');
    return result.value;
  };
  return Object.freeze({accountId,
    list(){return rows().map(x=>({id:String(x.id),name:typeof x.name==='string'&&x.name.trim()?x.name:'未命名方案',model:typeof x.model==='string'?x.model:''}))},
    get(profileId){
      const row=rows().find(x=>String(x.id)===String(profileId));
      if(!row)fail('所选 API 方案已不存在');
      if(typeof row.apiKey!=='string'||!row.apiKey.trim()||typeof row.model!=='string'||!row.model.trim()||typeof row.baseUrl!=='string')fail('所选 API 方案不完整');
      return {accountId,profileId:String(row.id),endpoint:completionEndpoint(row.baseUrl.trim()),model:row.model.trim(),key:row.apiKey.trim()};
    }
  });
}
