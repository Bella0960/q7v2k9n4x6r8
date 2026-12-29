// An OpenAI-compatible adapter for Second Chapter only. No global API fallback or secret persistence.
// resolveProfile must be provided by the authenticated settings integration and return a fresh
// {accountId, profileRef, mode, endpoint, apiKey, model, temperature} record.
import { apiProfile } from './engine.js';
const fail=m=>{throw new Error(m)};
const num=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;

export function createModelTransport({resolveProfile,isCurrentAccount,fetchImpl=globalThis.fetch,timeoutMs=60000}){
  if(typeof resolveProfile!=='function'||typeof isCurrentAccount!=='function'||typeof fetchImpl!=='function'||!num(timeoutMs,100,180000))fail('invalid API adapter');
  return async ({accountId,profile,messages,signal})=>{
    const p=apiProfile(profile);
    const authorized=()=>isCurrentAccount(accountId)===true;
    if(!authorized())fail('account changed');
    if(signal?.aborted)fail('cancelled');
    let config;try{config=await resolveProfile({accountId,profileRef:p.profileRef,mode:p.mode})}catch{fail('API configuration unavailable')}
    if(!authorized())fail('account changed');
    if(signal?.aborted)fail('cancelled');
    if(!config||config.accountId!==accountId||config.profileRef!==p.profileRef||config.mode!==p.mode)fail('API profile scope mismatch');
    const key=config.apiKey,model=config.model;
    if(typeof key!=='string'||!key.trim()||key.length>4096||/[\r\n]/.test(key)||typeof model!=='string'||!model.trim()||model.length>200)fail('API configuration incomplete');
    let endpoint;try{endpoint=new URL(config.endpoint)}catch{fail('invalid API endpoint')}
    if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||
        !endpoint.pathname.endsWith('/chat/completions'))fail('API endpoint must be an explicit HTTPS completion endpoint');
    if(!Array.isArray(messages)||messages.length<1||messages.length>20||messages.some(m=>!['system','user','assistant'].includes(m?.role)||typeof m.content!=='string'))fail('invalid messages');
    if(messages.reduce((n,m)=>n+m.content.length,0)>p.contextChars)fail('context budget exceeded');
    const body={model,messages:messages.map(m=>({role:m.role,content:m.content})),max_tokens:p.maxOutputTokens,stream:false};
    if(typeof config.temperature==='number'&&config.temperature>=0&&config.temperature<=2)body.temperature=config.temperature;
    const controller=new AbortController(),cancel=()=>controller.abort();
    signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(cancel,timeoutMs);
    try{
      if(signal?.aborted||!authorized())fail('request cancelled');
      let response;
      try{response=await fetchImpl(endpoint.href,{method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(body),signal:controller.signal})}
      catch{fail(controller.signal.aborted?'API request cancelled or timed out':'API network error')}
      if(!authorized()||controller.signal.aborted)fail('API request cancelled or timed out');
      if(!response?.ok)fail('API HTTP '+(num(response?.status,100,599)?response.status:'error'));
      // The abort deadline covers the response body, too. A real fetch respects AbortSignal.
      let payload;try{payload=await response.json()}catch{fail('invalid API response')}
      if(!authorized()||controller.signal.aborted)fail('API request cancelled or timed out');
      const text=payload?.choices?.[0]?.message?.content;
      if(typeof text!=='string'||!text.trim()||text.length>50000)fail('empty or oversized API completion');
      return {text,usage:num(payload?.usage?.total_tokens,0,1000000000)?payload.usage.total_tokens:null};
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
  };
}
