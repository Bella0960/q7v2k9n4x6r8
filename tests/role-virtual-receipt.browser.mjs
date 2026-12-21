// Real R21 entry, authenticated synthetic fixture and loopback-only model.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import worker from '../worker.js';
const {chromium, webkit, devices} = await import(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const isApple=process.env.RECEIPT_ENGINE==='webkit';
const dist=path.resolve(process.env.RECEIPT_DIST||'dist');
const id='MAO-PROFILETEST0001', role='money-role-a', roleB='money-role-b', name='同名合成角色';
let response='', needsBarrier=0, requests=[], releases=[];
const modelPath='/__money_model/v1';
const types={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',woff2:'font/woff2'};
const env={ASSETS:{async fetch(request){
  const url=new URL(request.url), asset=url.pathname.replace(/^\//,'')||'index.html', target=path.resolve(dist,asset);
  if(!target.startsWith(dist+path.sep))return new Response(null,{status:404});
  try{return new Response(await readFile(target),{headers:{'content-type':types[path.extname(asset).slice(1)]||'application/octet-stream'}});}
  catch{return new Response(null,{status:404});}
}},CLOUD_DB:{idFromName:()=>id,get:()=>({fetch:async request=>{
  if(new URL(request.url).pathname==='/api/accounts/me'&&request.headers.get('cookie')?.includes('mao_profile_fixture=1'))return Response.json({ok:true,account:{id,role:'user',status:'active'}});
  return Response.json({ok:false,error:{code:'LOGIN_REQUIRED'}},{status:401});
}})}};
const server=createServer(async(req,res)=>{
  try{
    if(req.method==='POST'&&req.url.startsWith(modelPath)){
      let raw='';for await(const part of req) raw+=part;
      const body=JSON.parse(raw);requests.push(body);
      const text=response;
      if(needsBarrier){needsBarrier--;await new Promise(resolve=>releases.push(resolve));}
      const data=JSON.stringify({choices:[{delta:{content:text}}]});
      return res.writeHead(200,{'content-type':'text/event-stream'}).end('data: '+data+'\n\ndata: [DONE]\n\n');
    }
    const result=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env,{waitUntil(){}});
      res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));}
  catch(e){res.writeHead(500);res.end(String(e));}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;

const eventual=async (fn,label)=>{for(let i=0;i<180;i++){const val=await fn();if(val)return val;await new Promise(r=>setTimeout(r,50));}throw new Error(label);};
const pagePath=id=>origin+'/chat/v21/r21.html?chat='+id+'&name='+encodeURIComponent(name)+'&type=role';
const wire=(targetMid,decision='accept')=>JSON.stringify({type:'receive_payment',targetMid,decision});
try{
const browser=await (isApple?webkit.launch():chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}));
try{
const context=await browser.newContext({...devices[isApple?'iPhone 13':'Pixel 7'],serviceWorkers:'block',reducedMotion:'reduce'});
await context.route(/^https?:\/\//,r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
await context.addCookies([{name:'mao_profile_fixture',value:'1',url:origin,httpOnly:true}]);
const p=await context.newPage(), errors=[];p.setDefaultTimeout(18000);p.on('pageerror',e=>errors.push(e.message));
await p.goto(origin+'/index.html');await p.waitForFunction(id=>window.__MAO_ACCOUNT_SCOPE__?.accountId===id,id);
await p.evaluate(({role,roleB,name,modelPath})=>{
  localStorage.setItem('ai_custom_characters',JSON.stringify([
    {id:role,name,persona:'PERSONA_RECEIPT_A 合成角色，拒收陌生款项，信任时可收。',createdAt:1},
    {id:roleB,name,persona:'PERSONA_MUST_NOT_MIX_B',createdAt:2}
  ]));
  for(const id of [role,roleB])localStorage.setItem('chat_history_'+id,'[]');
  localStorage.setItem('workData',JSON.stringify({balance:1000,history:[]}));
  const c={id:'money-fixture',provider:'custom',baseUrl:location.origin+modelPath,apiKey:'local-only',model:'fixture'};
  localStorage.setItem('api_settings',JSON.stringify(c));localStorage.setItem('api_profiles_v1',JSON.stringify([c]));localStorage.setItem('api_active_profile',c.id);
},{role,roleB,name,modelPath});
await p.goto(pagePath(role));await p.locator('#p-chat.active').waitFor();
const histories=(page=p)=>page.evaluate(({role,roleB})=>[JSON.parse(localStorage.getItem('chat_history_'+role)||'[]'),JSON.parse(localStorage.getItem('chat_history_'+roleB)||'[]'),JSON.parse(localStorage.getItem('workData')||'{}')],{role,roleB});
const card=(mid,page=p)=>histories(page).then(([a])=>a.find(m=>m.mid===mid));
const receipts=(a,mid)=>a.filter(m=>m.role==='system'&&m.rolePaymentReceiptFor===mid);
async function send(kind, n, note){
 await p.locator('#plusBtn').tap();
 if(kind==='transfer')await p.locator('#matrixExtra .folder-head').first().tap();
 const matrixAction=kind==='packet'?'matrixAction(9)':'extraMatrixAction(0)';
 await p.locator('#matrix.active [onclick="'+matrixAction+'"]').tap();
 await p.locator('#moneyAmount').fill(n);
 await p.locator('#r4MoneyNote').fill(note);
 await p.locator('#overlay [onclick*="v21R4SendMoney"]').tap();
 return eventual(async()=>{const [a]=await histories();return a.find(x=>x.role==='user'&&x.type===kind&&x.text===note);},'unpersisted card');
}
async function generate(text,page=p){
 response=text;const before=requests.length;
 await page.getByRole('button',{name:'生成回复',exact:true}).tap();
 await eventual(()=>requests.length>before,'mock model did not receive the generation');
 await page.waitForFunction(()=>!MaoV21Chat.isBusy(MaoV21Chat.current().id));
 return requests[before];
}
const packet=await send('packet','12.34','合成待收红包');
await p.waitForTimeout(1150);
if(process.env.RECEIPT_BASELINE==='1'){
 assert.equal((await card(packet.mid)).opened,true);
 assert.equal(requests.length,0);
 console.log('BASELINE R21 claimed its own outgoing packet before any role response');
}else{
 assert.equal(requests.length,0);assert.equal((await card(packet.mid)).opened,false);
 assert.equal(packet.expiresAt-packet.time,86400000);
 await p.getByText('[ 未领取 ]',{exact:true}).waitFor();
 await p.evaluate(role=>{
   const roles=JSON.parse(localStorage.getItem('ai_custom_characters'));
   roles.find(x=>x.id===role).persona='PERSONA_RECEIPT_FRESH_A 已经保存过的合成新设定';
   localStorage.setItem('ai_custom_characters',JSON.stringify(roles));
 },role);
 let used=await generate('这笔红包我不收。');
 assert.match(JSON.stringify(used),/PERSONA_RECEIPT_FRESH_A/);assert.doesNotMatch(JSON.stringify(used),/PERSONA_RECEIPT_A|PERSONA_MUST_NOT_MIX_B/);
 assert.equal((await card(packet.mid)).opened,false);
 await generate('这笔钱我不收。\n'+wire(packet.mid));assert.equal((await card(packet.mid)).opened,false);
 let [list]=await histories();assert.equal(receipts(list,packet.mid).length,0);
 await generate(wire('mid_wrong_role_or_card'));assert.equal((await card(packet.mid)).opened,false);
 await generate(wire(packet.mid,'decline'));assert.equal((await card(packet.mid)).recipientDecision,'decline');
 assert.equal((await card(packet.mid)).opened,false);
 assert.equal(receipts((await histories())[0],packet.mid).length,0);
 const transfer=await send('transfer','15','合成待收转账');
 // The WalletLedger debit is the existing send, and only happens once even across two responders.
 const beforeWallet=(await histories())[2];
 const p2=await context.newPage();p2.on('pageerror',e=>errors.push(e.message));await p2.goto(pagePath(role));
 response=wire(transfer.mid);needsBarrier=2;
 await Promise.all([p.getByRole('button',{name:'生成回复',exact:true}).tap(),p2.getByRole('button',{name:'生成回复',exact:true}).tap()]);
 await eventual(()=>releases.length===2,'both tabs must actually reach the mock before release');
 releases.splice(0).forEach(done=>done());
 await p.waitForFunction(()=>!MaoV21Chat.isBusy(MaoV21Chat.current().id));
 await p2.waitForFunction(()=>!MaoV21Chat.isBusy(MaoV21Chat.current().id));
 let [after,other,wallet]=await histories();
 const i=after.findIndex(m=>m.mid===transfer.mid);
 assert.equal(after[i].opened,true);assert.equal(after[i].claims[0].memberId,role);
 assert.equal(receipts(after,transfer.mid).length,1);assert.equal(after[i+1].text,name+'领取了我的转账');
 assert.equal(after[i+1].role,'system');assert.deepEqual(other,[]);assert.deepEqual(wallet,beforeWallet);
 await p.reload();await p.getByText(name+'领取了我的转账',{exact:true}).waitFor();
 const exp=await send('packet','1.23','合成到期红包');
 await p.evaluate(({role,mid})=>{
   const h=JSON.parse(localStorage.getItem('chat_history_'+role));h.find(x=>x.mid===mid).expiresAt=Date.now()+480;
   localStorage.setItem('chat_history_'+role,JSON.stringify(h));MaoV21Chat.refresh();
 },{role,mid:exp.mid});
 await p.getByText('[ 已过期 ]',{exact:true}).waitFor();
 const request=await generate(wire(exp.mid));
 assert.doesNotMatch(JSON.stringify(request),/本轮唯一可处理的虚拟收款卡/);
 assert.equal((await card(exp.mid)).opened,false);assert.equal(receipts((await histories())[0],exp.mid).length,0);
 await p2.close();
 const delayed=await send('packet','2','合成切换中的旧卡');
 response=wire(delayed.mid);needsBarrier=1;
 await p.getByRole('button',{name:'生成回复',exact:true}).tap();
 await eventual(()=>releases.length===1,'same-document role switch needs a pending provider response');
 await p.evaluate(({roleB,name})=>v21OpenConversation(roleB,'role',name),{roleB,name});
 releases.splice(0).forEach(done=>done());
 await p.waitForTimeout(850);
 const state=await histories();
 assert.equal(state[0].find(x=>x.mid===delayed.mid).opened,false);assert.equal(receipts(state[0],delayed.mid).length,0);assert.deepEqual(state[1],[]);
 await p.evaluate(({role,name})=>v21OpenConversation(role,'role',name),{role,name});
 const broken=await send('transfer','3','合成无法写回的转账');
 await p.evaluate(mid=>{
  const old=ChatHistoryAtomic.replaceIfUnchanged;
  ChatHistoryAtomic.replaceIfUnchanged=function(id,before,next,...rest){
   if(next.some(x=>x.rolePaymentReceiptFor===mid))return Promise.resolve({ok:false,error:{code:'WRITE_FAILED'}});
   return old.call(this,id,before,next,...rest);
  };
 },broken.mid);
 const walletBeforeError=(await histories())[2];
 await generate(wire(broken.mid));
 let testState=await histories();
 assert.equal(testState[0].find(x=>x.mid===broken.mid).opened,false);
 assert.equal(receipts(testState[0],broken.mid).length,0);assert.deepEqual(testState[2],walletBeforeError);
 const accountLate=await send('packet','4','合成账号改变的旧卡');
 response=wire(accountLate.mid);needsBarrier=1;
 await p.getByRole('button',{name:'生成回复',exact:true}).tap();
 await eventual(()=>releases.length===1,'scope switch needs a pending provider response');
 await p.evaluate(()=>{window.__MAO_ACCOUNT_SCOPE__=Object.freeze({accountId:'MAO-OTHERACCOUNT01',role:'user',ready:true});});
 releases.splice(0).forEach(done=>done());
 await p.waitForTimeout(850);
 testState=await histories();
 assert.equal(testState[0].find(x=>x.mid===accountLate.mid).opened,false);
 assert.equal(receipts(testState[0],accountLate.mid).length,0);
 assert.deepEqual(errors,[]);
 console.log('PASS role payment pending, prose/mixed/wrong target refused, expiry, two-tab atomic receipt and no wallet redebit, late role isolated',isApple?'webkit':'chromium');
}
await context.close();
}finally{await browser.close();}
}finally{releases.splice(0).forEach(done=>done());await new Promise(r=>{server.close(r);server.closeAllConnections();});}
