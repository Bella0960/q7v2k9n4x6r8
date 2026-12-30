import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const page=read('wallet/takeout.html'),chat=read('chat/v21/r21.html');
const account='MAO-TEST00000001',id='宝宝';
const roleWallet='workData:v2.'+account+':role.'+encodeURIComponent(id);
function fixture(shopId='s4'){
  const data=new Map(),locks=new Map();
  const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
  const window={localStorage:storage,crypto,__MAO_ACCOUNT_SCOPE__:{ready:true,accountId:account},
    document:{querySelector:()=>({content:account})},navigator:{locks:{request(key,...args){
      const promise=(locks.get(key)||Promise.resolve()).catch(()=>{}).then(args.at(-1));
      locks.set(key,promise);return promise;
    }}}};
  for(const p of ['shared/js/phone/inspect_account_guard.js','shared/js/phone/chat-history-atomic.js','wallet/js/wallet-ledger.js','shared/js/phone/takeout-request.js']){
    vm.runInNewContext(read(p),{window});
  }
  const shop=vm.runInNewContext(page.slice(page.indexOf('const SHOPS ='),page.indexOf('window.__MAO_TAKEOUT_PAGE__'))+';SHOPS.find(x=>x.id==="'+shopId+'")');
  const dish=shop.dishes[0],items=[{dish,dishId:dish.id,qty:1}];
  const cart=JSON.stringify({[dish.id]:{dish,qty:1}});
  data.set('takeout_cart',cart);data.set('takeout_cart_shop_id',shop.id);
  data.set('ai_custom_characters',JSON.stringify([{id,name:id}]));
  data.set('workData',JSON.stringify({balance:123}));
  const api=window.MaoTakeoutRequest;
  const send=()=>api.send(id,shop,items,cart);
  const readRows=()=>JSON.parse(data.get('chat_history_'+id)||'[]');
  return {api,send,data,readRows,window};
}
test('real salad menu, atomic history, R21 voucher and archived text',async()=>{
  const {send,readRows,api}=fixture();
  await send();const m=readRows()[0];
  assert.equal(m.type,'takeout_request');
  const o=api.view(m);
  assert.equal(o.amount,'¥28.00');assert.equal(o.description,'鸡胸肉沙拉 × 1');
  const render=vm.runInNewContext(chat.slice(chat.indexOf('function takeoutTicket('),chat.indexOf('function composeSpecial('))+';specialMessageHTML',{esc:String});
  const html=render({type:m.type,takeout:o},0);
  for(const x of ['ticket gift-ticket','轻食沙拉馆','鸡胸肉沙拉','¥28.00','待代付'])assert.ok(html.includes(x),x);
  assert.match(chat,/'takeout_request'\]\.includes\(m.type\)\)content=specialMessageHTML/);
  const old={role:'user',type:'text',text:'我在外卖上挑了这些：鸡胸肉沙拉×1，一共 ¥28。想吃哪个？帮我点单～'};
  assert.equal(api.view(old).label,'历史请求');assert.equal(api.target(old,id),null);
  assert.equal(api.view({...old,role:'assistant'}),null);
});
test('concurrent taps and model retries charge only the role wallet exactly once',async()=>{
  const {send,data,api,readRows}=fixture();
  const results=await Promise.allSettled([send(),send(),send()]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(readRows().length,1);
  const m=readRows()[0];
  assert.equal(api.target(m,id),m);
  const response=JSON.stringify({type:'takeout_payment',targetMid:m.mid,decision:'accept'});
  assert.equal(api.decision(response,m.mid),'accept');
  assert.equal(api.decision(response,'another'),null);
  assert.equal(api.decision('好的'+response,m.mid),null);
  assert.equal(api.decision(response.replace('{','{"decision":"decline",'),m.mid),null);
  assert.deepEqual(await Promise.all([1,2].map(()=>api.settle(m,id,'accept',()=>true))),['paid',false]);
  assert.equal(JSON.parse(data.get(roleWallet)).balance,972);
  assert.equal(JSON.parse(data.get('workData')).balance,123);
  assert.equal(JSON.parse(data.get('takeout_orders')).length,1);
  assert.equal(data.get('takeout_cart'),'{}');
  assert.equal(api.view(readRows()[0]).label,'已代付');
});
for(const reason of ['decline','insufficient','switched','changed','blocked','recalled','tampered','new-message']){
  test('no charge on '+reason,async()=>{
    const {send,data,api,window,readRows}=fixture();
    const m=await send();const key='chat_history_'+id;
    if(reason==='insufficient')data.set(roleWallet,'{"balance":12}');
    if(reason==='switched')window.__MAO_ACCOUNT_SCOPE__.accountId='MAO-OTHER0000000';
    if(reason==='changed')data.set('takeout_cart','{}');
    if(reason==='blocked')data.set('chat_blocked_ids',JSON.stringify([id]));
    if(reason==='recalled')data.set(key,'[]');
    if(reason==='tampered')m.order.total=1;
    if(reason==='new-message')data.set(key,JSON.stringify([...readRows(),{role:'user',text:'取消'}]));
    const before=data.get(roleWallet);
    const result=await api.settle(m,id,reason==='decline'?'decline':'accept',()=>true);
    assert.equal(result,reason==='decline'?'declined':reason==='insufficient'?'insufficient':false);
    assert.equal(data.get(roleWallet),before);assert.equal(data.has('takeout_orders'),false);
  });
}
test('interrupted order storage resumes using original transaction',async()=>{
  const {send,data,api,window}=fixture();
  const m=await send();const set=window.localStorage.setItem;
  window.localStorage.setItem=(k,v)=>{if(k==='takeout_orders')throw Error('quota');set(k,v);};
  await assert.rejects(api.settle(m,id,'accept',()=>true),/quota/);
  window.localStorage.setItem=set;
  assert.equal(api.view(m).state,'processing');
  assert.equal(await api.settle(m,id,'resume',()=>true),'paid');
  assert.equal(JSON.parse(data.get(roleWallet)).balance,972);
  assert.equal(JSON.parse(data.get(roleWallet)).history.length,1);
});
test('menu and canvas share one viewport background and inline scripts compile',()=>{
  assert.match(page,/html:root\s*\{ background: #F7F7F9 !important/);
  assert.match(page,/min-height: 100dvh !important/);
  for(const html of [page,chat])for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)){
    if(match[1].trim()&&!match[0].includes('type="module"')&&!match[0].includes('type="application/json"'))new vm.Script(match[1]);
  }
});
test('primary chat runtime binds the chosen card after a later message, hides the wire and renders paid after refresh',async()=>{
  const {send,data,window:w,readRows}=fixture();const card=await send();
  const h=readRows().concat({mid:'after',type:'text',role:'user',text:'谢谢'});
  data.set('chat_history_'+id,JSON.stringify(h));
  data.set('api_settings',JSON.stringify({apiKey:'synthetic-only'}));
  const state=w.__MAO_V21_R21_STATE__={page:'chat',contact:id,messages:{}};
  let prompt='',notice='';
  w.toast=text=>notice=text;
  const sendTurn=async opts=>{
    prompt=opts.apiMessages[0].content;
    return {ok:true,streamResult:{ok:true,fullText:JSON.stringify({type:'takeout_payment',targetMid:card.mid,decision:'accept'})}};
  };
  vm.runInNewContext(read('shared/js/phone/chat-role-context.js'),{window:w});
  w.MAOMAOChatRoleContext={...w.MAOMAOChatRoleContext,buildSavedSourceEnvelope:()=>({ok:true,expandedProtocol:'测试角色',persona:'测试角色'})};
  w.MAOMAOChatService={sendTurn,sendTurnStream:sendTurn};
  w.document.getElementById=()=>null;
  w.document.addEventListener=()=>{};
  vm.runInNewContext(read('shared/js/chat-v21-chat-runtime.js'),{window:w,document:w.document,localStorage:w.localStorage,console,URLSearchParams,setTimeout,clearTimeout});
  const api=w.MaoV21Chat;
  api.open({id,name:id});api.refresh();
  assert.equal(state.messages[id][0].takeout.label,'待代付');
  // The source module is required; removal must fail closed without a provider call or charge.
  const context=w.MAOMAOChatRoleContext;
  w.MAOMAOChatRoleContext={...context,buildCharacterSocialPrompt:undefined};
  await api.requestTakeout(card.mid);
  assert.equal(prompt,'');
  assert.equal(w.MaoTakeoutRequest.view(readRows()[0]).label,'待代付');
  assert.equal(data.has(roleWallet),false);
  w.MAOMAOChatRoleContext=context;
  await api.requestTakeout(card.mid);
  assert.ok(prompt.includes(card.mid),notice);
  assert.ok(prompt.includes('鸡胸肉沙拉'));
  api.refresh();
  assert.equal(state.messages[id][0].takeout.label,'已代付',notice);
  assert.equal(readRows().length,2);
  assert.equal(readRows()[1].text,'谢谢');
});
for(const first of ['user','role'])test('shop checkout and role payment race, first '+first,async()=>{
  const {window:w,api,readRows,data}=fixture();
  const cart=data.get('takeout_cart');
  const nodes={};
  w.addEventListener=()=>{};
  w.navigator.locks.query=async()=>({held:[]});
  w.BroadcastChannel=class{postMessage(){} close(){}};
  w.removeEventListener=()=>{};
  w.document.getElementById=k=>nodes[k]??={
    style:{},classList:{add(){},remove(){}},setAttribute(){},removeAttribute(){},
    addEventListener(event,fn){this[event]=fn;}
  };
  w.document.querySelectorAll=()=>[];
  const script=page.split('<script>')[1].split('</script>')[0];
  const shop=vm.runInNewContext(script+';({openForward,doPay})',{...w,window:w,clearTimeout(){},setTimeout(){}});
  shop.openForward();
  assert.ok(nodes.forwardList.innerHTML.includes(id));
  await nodes.forwardList.click({target:{closest:()=>({dataset:{id,name:id}})}});
  const m=readRows()[0];
  assert.equal(m?.order.total,28,nodes.toast.textContent);
  const role=()=>api.settle(m,id,'accept',()=>true);
  await Promise.all(first==='user'?[shop.doPay(),role()]:[role(),shop.doPay()]);
  const orders=JSON.parse(data.get('takeout_orders'));
  assert.equal(orders.length,1);
  assert.equal(orders[0].payMethod,first==='user'?'normal':'role_proxy');
  assert.equal(data.has(roleWallet),first==='role');
  assert.equal(JSON.parse(data.get('workData')).balance,first==='role'?123:95);
  data.set('takeout_cart',cart);data.set('takeout_cart_shop_id','s4');
  assert.equal(api.target(m,id),null);
});

test('paid delivery is included once in the same order used for proxy settlement',async()=>{
  const {send}=fixture('s3');
  const {order}=await send();
  assert.equal(order.deliveryFee,3);
  assert.equal(order.total,order.items[0].price+3);
});

for(const type of ['packet','transfer'])test('chat '+type+' serializes repeats, prevents overdraft and compensates failed history',async()=>{
  const {window:w,data,readRows}=fixture();
  w.__MAO_V21_R21_STATE__={page:'chat',contact:id,messages:{}};
  w.setTimeout=(fn,ms)=>setTimeout(fn,ms).unref(); w.clearTimeout=clearTimeout;
  w.document.getElementById=()=>null;
  w.document.addEventListener=()=>{};
  vm.runInNewContext(read('shared/js/chat-v21-chat-runtime.js'),{window:w,document:w.document,localStorage:w.localStorage,console,URLSearchParams,setTimeout,clearTimeout});
  const api=w.MaoV21Chat;
  api.open({id,name:id});
  const message={mid:'mid_repeat123',amount:11,type,text:'test'};
  const send=()=>api.appendOutgoing(message);
  const pair=await Promise.all([send(),send()]);
  assert.ok(pair.every(x=>x.ok),JSON.stringify(pair));
  assert.equal(readRows().length,1);
  const balance=()=>JSON.parse(data.get('workData')).balance;
  assert.equal(balance(),112);
  assert.equal(JSON.parse(data.get('finance_records')).length,1);
  assert.equal((await api.appendOutgoing({...message,mid:'mid_overdraft',amount:113})).code,'insufficient-balance');
  w.ChatHistoryAtomic={appendManyIf:async()=>({ok:false})};
  assert.equal((await api.appendOutgoing({...message,mid:'mid_failed123'})).code,'refunded');
  assert.equal(balance(),112);
  assert.equal(readRows().length,1);
});
