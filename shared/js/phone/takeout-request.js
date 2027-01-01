/* Virtual takeout only. A chat message never authorizes payment on its own. */
(function(w){
  'use strict';
  const KEY='takeout_proxy_intent_v1', LOCK='maomao-wallet-workData-v1';
  const account=()=>w.InspectPhoneAccountGuard?.state()?.accountId;
  const read=(k,f)=>JSON.parse(w.localStorage.getItem(k)??JSON.stringify(f));
  const write=(k,v)=>{
    const bytes=JSON.stringify(v);
    w.localStorage.setItem(k,bytes);
    if(w.localStorage.getItem(k)!==bytes)throw Error('订单保存未确认');
  };
  const allowed=(a,id)=>!!a&&account()===a&&!!id&&id!=='me'&&
    read('ai_custom_characters',[]).some(r=>String(r.id)===id)&&
    !w.PhoneStorage?.BlockedRoles?.isBlocked(id)&&!read('v21_chat_settings_'+id,{}).blocked&&
    !read('chat_blocked_ids',[]).map(String).includes(id);
  const labels={pending:'待代付',paid:'已代付',declined:'已婉拒',insufficient:'余额不足',expired:'已失效',legacy:'历史请求',processing:'待核对'};
  const price=n=>'¥'+Number(n).toFixed(2);
  const summary=o=>o.items.map(x=>x.name+' × '+x.qty).join('、')+(o.deliveryFee?' · 配送费 '+price(o.deliveryFee):'');
  function snapshot(shop,items){
    if(!shop||!items.length)throw Error('请重新确认店铺和菜品');
    const lines=items.map(it=>{
      const dish=shop.dishes.find(d=>d.id===it.dishId);
      if(!dish||dish.price!==it.dish.price||!Number.isSafeInteger(it.qty)||it.qty<1)throw Error('菜品已变化，请重新结算');
      return {id:dish.id,name:dish.name,price:dish.price,qty:it.qty};
    });
    const deliveryFee=shop.deliveryFee??0;
    if(!Number.isFinite(deliveryFee)||deliveryFee<0)throw Error('配送费无效');
    const total=lines.reduce((sum,x)=>sum+Math.round(x.price*100)*x.qty,Math.round(deliveryFee*100));
    if(!Number.isSafeInteger(total)||total<=0)throw Error('订单金额无效');
    return {shop:shop.name,shopId:shop.id,delivery:shop.delivery,items:lines,deliveryFee,total:total/100};
  }
  function sameCart(record){
    return record.cart===w.localStorage.getItem('takeout_cart')&&
      record.order.shopId===w.localStorage.getItem('takeout_cart_shop_id')&&
      !w.localStorage.getItem('takeout_checkout_pending_v1');
  }
  function valid(record,card,id){
    return record&&card?.type==='takeout_request'&&card.role==='user'&&card.senderId==='user'&&
      card.recipientRoleId===id&&record.roleId===id&&record.account===account()&&
      record.mid===card.mid&&card.status==='pending'&&!card.hiddenInV21&&
      JSON.stringify(record.order)===JSON.stringify(card.order);
  }
  async function send(id,shop,items,cart){
    const a=account(),order=snapshot(shop,items),session=w.WalletLedger.captureSession();
    if(!w.navigator.locks||!w.ChatHistoryAtomic||!allowed(a,id))throw Error('请确认登录和角色状态');
    if(w.MaoWalletScope?.scoped)throw Error('请从自己的外卖购物车发起代付');
    return w.navigator.locks.request(LOCK,async()=>{
      const old=read(KEY,null);
      if(old?.phase==='processing')throw Error('上笔代付待核对，请先打开原卡片');
      if(old?.account===a&&old.cart===cart&&old.phase==='pending'&&old.until>Date.now()&&
         read('chat_history_'+old.roleId,[]).some(m=>valid(old,m,old.roleId)))throw Error('这笔订单已发出代付请求');
      const time=Date.now(),mid='takeout_'+w.crypto.randomUUID();
      const record={account:a,roleId:id,mid,order,cart,phase:'pending',until:time+86400000};
      const guard=()=>session()&&allowed(a,id)&&sameCart(record);
      if(!guard())throw Error('订单已变化，请重新结算');
      const card={mid,role:'user',senderId:'user',recipientRoleId:id,type:'takeout_request',
        order,status:'pending',time,text:'[外卖代付] '+order.shop+' · '+summary(order)+' · '+price(order.total)};
      write(KEY,record);
      const result=await w.ChatHistoryAtomic.appendIf(id,card,guard,[]);
      if(!result?.ok)throw Error('聊天记录未确认，请检查后重试');
      return card;
    });
  }
  function view(m){
    if(m?.role!=='user')return null;
    if(m.type==='text'&&typeof m.text==='string'&&m.text.startsWith('我在外卖上挑了这些：')){
      const old=/^我在外卖上挑了这些：(.{1,320})，一共 ¥(\d+(?:\.\d{1,2})?)。想吃哪个？帮我点单～$/.exec(m.text);
      return old?{shop:'外卖代付',description:old[1],amount:price(old[2]),label:labels.legacy}:null;
    }
    if(m.type!=='takeout_request'||!Array.isArray(m.order?.items)||!m.order.items.every(x=>x?.name))return null;
    const o=m.order;
    let state=m.status;
    if(state==='pending'){
      try{
        const r=read(KEY,null);
        state=!valid(r,m,m.recipientRoleId)?'expired':r.phase!=='pending'?r.phase:
          r.until>Date.now()&&sameCart(r)?'pending':'expired';
      }catch{state='expired';}
    }
    return {shop:o.shop,description:summary(o),amount:price(o.total),label:labels[state]||labels.expired,
      state,items:o.items,delivery:o.delivery};
  }
  function target(m,id){
    if(!m||m.type!=='takeout_request'||m.recipientRoleId!==id||!allowed(account(),id))return null;
    return ['pending','processing'].includes(view(m)?.state)?m:null;
  }
  function decision(raw,mid){
    if(typeof raw!=='string'||raw.length>512||raw.includes('\\'))return null;
    try{
      const obj=JSON.parse(raw);
      if(Object.keys(obj).length===3&&obj.type==='takeout_payment'&&obj.targetMid===mid&&
         ['accept','decline'].includes(obj.decision)&&(raw.match(/"\s*:/g)||[]).length===3)return obj.decision;
    }catch{}
    return null;
  }
  function charge(r){
    const id=r.roleId,o=r.order;
    // Same role namespace as wallet/js/role-wallet-scope.js, never the user's workData.
    const suffix=':v2.'+r.account+':role.'+encodeURIComponent(id);
    const wallet={getItem:k=>w.localStorage.getItem(k+suffix),setItem:(k,v)=>w.localStorage.setItem(k+suffix,v)};
    const orders=read('takeout_orders',[]);
    if(!Array.isArray(orders))throw Error('订单记录无法读取');
    r.phase='processing';write(KEY,r);
    const result=w.WalletLedger.transactUnderLock(wallet,{id:r.mid,kind:'spend',amount:o.total,
      now:Date.now(),category:'外卖',title:'外卖代付',note:o.shop+' · '+summary(o),projectFinance:true});
    if(result.code==='insufficient-balance')return 'insufficient';
    if(!result.ok)throw Error('账本待核对，请打开原卡片重试');
    if(!orders.some(x=>x?.txnId===r.mid)){
      orders.push({...o,txnId:r.mid,payMethod:'role_proxy',payerRoleId:id,ts:Date.now()});
      write('takeout_orders',orders);
    }
    if(sameCart(r)){write('takeout_cart',{});w.localStorage.removeItem('takeout_cart_shop_id');}
    return 'paid';
  }
  async function settle(m,id,answer,owns,expectedHistory){
    if(!['accept','decline','resume'].includes(answer)||!w.navigator.locks)return false;
    return w.navigator.locks.request(LOCK,async()=>{
      const r=read(KEY,null),rows=read('chat_history_'+id,[]);
      if(expectedHistory&&JSON.stringify(rows)!==JSON.stringify(expectedHistory))return false;
      const index=expectedHistory?rows.findIndex(x=>x?.mid===m.mid):rows.length-1;
      const last=rows[index];
      const live=()=>owns()&&allowed(r.account,id);
      if(!valid(r,m,id)||!valid(r,last,id)||!live())return false;
      if(r.phase==='processing'){
        if(answer!=='resume')return false;
      }else if(r.phase!=='pending'||answer==='resume'||!sameCart(r)||Date.now()>=r.until)return false;
      const status=answer==='decline'?'declined':charge(r);
      r.phase=status;write(KEY,r);
      const next=rows.slice();
      next[index]={...last,status,text:last.text+' · '+labels[status]};
      const saved=await w.ChatHistoryAtomic.replaceIfUnchanged(id,rows,next,undefined,live);
      return saved?.ok?status:false;
    });
  }
  w.MaoTakeoutRequest=Object.freeze({send,view,target,decision,settle,price});
})(window);
