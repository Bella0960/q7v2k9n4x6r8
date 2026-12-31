/* Local avatar gesture, preserving original inline click and archive gestures.
   Delegated once per chat stream; one short, cancellable timer, never polling. */
(function (w, d) {
  'use strict';
  var rt=function(){return w.MaoV21Chat;};
  // WebKit can retain the closed overlay's inherited visibility after its
  // content is replaced. Only the live, unblocked Poke editor may reveal
  // its original rows; account-pause and closed-overlay states stay hidden.
  if(!d.getElementById('mao-poke-settings-visible')){var settingsStyle=d.createElement('style');settingsStyle.id='mao-poke-settings-visible';settingsStyle.textContent='body:not([inert]):not([aria-hidden="true"]) #phone > #overlay.active #overlayContent:has(#maoPokeVerb) > label.setting-row{visibility:visible}';d.head.appendChild(settingsStyle);}
  // Settings are usable from the authenticated personal root without allocating a chat stream.
  w.MaoChatPoke={
    openSettings:function(){
      var runtime=rt();if(!runtime||!runtime.pokePreference)return;
      var spec=runtime.pokePreference(),scope=w.__MAO_ACCOUNT_SCOPE__,account=String(scope?.accountId||'');
      showOverlay('<div class="sysheader"><span>INTERACTION</span><span>拍一拍 / 戳一戳</span></div>'+
        '<label class="setting-row" style="display:flex;align-items:center;justify-content:space-between"><span>双击头像动作</span><select id="maoPokeVerb" aria-label="双击头像动作"><option value="pat">拍一拍</option><option value="poke">戳一戳</option></select></label>'+
        '<label class="setting-row" style="display:block"><span>我的互动后缀</span><input id="maoPokeSuffix" aria-label="我的互动后缀" maxlength="24" placeholder="的小脑袋" style="display:block;width:100%;border-bottom:1px solid var(--line);padding:8px 0"></label>'+
        '<p class="sub">双击头像互动。角色可以按人设主动互动；单击头像仍查看原有资料或心声。</p>'+
        '<button type="button" class="text-action" id="maoPokeSave">[ SAVE ]</button>'+closeBtn);
      var verb=d.getElementById('maoPokeVerb'),suffix=d.getElementById('maoPokeSuffix'),button=d.getElementById('maoPokeSave');
      verb.value=spec.verb;suffix.value=spec.suffix;
      button.addEventListener('click',function(){
        if(w.__MAO_ACCOUNT_SCOPE__!==scope||String(scope?.accountId||'')!==account)return closeOverlay();
        var result=runtime.savePokePreference({verb:verb.value,suffix:suffix.value,ownerKey:spec.ownerKey});
        if(result&&result.ok){closeOverlay();toast('已保存互动设置');}
        else toast('后缀不超过24字，请重试');
      });
    }
  };
  var stream = d.getElementById('chatStream'), pane=d.getElementById('p-chat');
  if (!stream || !pane) return;
  var pending=null, pointer=null, completed=[], busy=false;
  function clear() { if(pending)clearTimeout(pending.timer);pending=null;pointer=null;completed=[]; }
  function context(button) {
    var row=button&&button.closest('[data-archive-message]');
    var owner=rt()&&rt().current();
    if(!owner||!row||!pane.classList.contains('active')||d.hidden||typeof selectedMessages!=='undefined'&&selectedMessages!==null)return null;
    var view=state.messages[state.contact]?.[Number(row.dataset.archiveMessage)];
    if(!view||!view.mid)return null;
    return {button:button,owner:owner,scope:w.__MAO_ACCOUNT_SCOPE__,account:String(w.__MAO_ACCOUNT_SCOPE__?.accountId||''),mid:String(view.mid),contact:state.contact};
  }
  function valid(c) {
    if(!c||!c.button.isConnected)return false;
    var fresh=context(c.button);
    return fresh&&fresh.owner===c.owner&&fresh.scope===c.scope&&fresh.account===c.account&&fresh.mid===c.mid&&fresh.contact===c.contact;
  }
  function same(a,b){return a&&b&&a.owner===b.owner&&a.scope===b.scope&&a.account===b.account&&a.mid===b.mid&&a.button===b.button;}
  function original(c){if(valid(c))c.button.click();}
  // Record pointer gesture independently from synthetic keyboard clicks.
  stream.addEventListener('pointerdown',function(e){
    var b=e.target.closest('.chat-avatar-mini');
    if(!e.isPrimary||e.button!==0||!b){clear();return;}
    var c=context(b);if(!c){clear();return;}
    if(pending&&!same(pending.context,c)) {var previous=pending.context;clear();original(previous);}
    pointer={c:c,id:e.pointerId,x:e.clientX,y:e.clientY,t:Date.now(),moved:false};
    // Do not erase a preceding completed tap: a busy mobile browser can
    // deliver both pointerups before either synthesized trusted click.
  },true);
  stream.addEventListener('pointermove',function(e){
    if(pointer&&pointer.id===e.pointerId&&Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>8){pointer.moved=true;if(pending){clearTimeout(pending.timer);pending=null;}}
  },{capture:true,passive:true});
  stream.addEventListener('pointerup',function(e){
    if(!pointer||pointer.id!==e.pointerId)return;
    completed=completed.filter(function(tap){return Date.now()-tap.t<=500;});
    completed.push({c:pointer.c,id:pointer.id,ok:!pointer.moved&&Date.now()-pointer.t<450,t:Date.now(),
      inputTime:Number(e.timeStamp),x:e.clientX,y:e.clientY});
    // Bounded handoff queue, not a persistent history or timer.
    if(completed.length>4)completed.shift();
    pointer=null;
  },true);
  stream.addEventListener('pointercancel',clear,true);
  // A completed tap owns its pending single-click action. Browser focus or
  // scrollIntoView can emit a delayed scroll event after that click; it must
  // not erase the gesture. A real new scroll gesture still cancels it.
  stream.addEventListener('scroll',function(){if(pointer)clear();},{passive:true,capture:true});
  stream.addEventListener('wheel',clear,{passive:true,capture:true});
  stream.addEventListener('click',function(e){
    var b=e.target.closest('.chat-avatar-mini');
    if(!b||!e.isTrusted)return;
    var c=context(b);
    completed=completed.filter(function(tap){return Date.now()-tap.t<=500;});
    // On Chromium click.pointerId identifies the originating pointer. WebKit
    // may expose a MouseEvent instead: use the earliest matching avatar tap.
    var index=completed.findIndex(function(tap){return same(tap.c,c)&&tap.id===e.pointerId;});
    if(index<0)index=completed.findIndex(function(tap){return same(tap.c,c);});
    var tap=index<0?null:completed.splice(index,1)[0];
    // Keyboard activation and non-short pointer gestures keep original behaviour.
    if(!c||!tap||!same(tap.c,c)||Date.now()-tap.t>500||!tap.ok)return;
    e.stopImmediatePropagation();e.preventDefault();
    if(pending&&same(pending.context,c)&&Date.now()-pending.t<=300&&tap.inputTime-pending.inputTime>=0&&tap.inputTime-pending.inputTime<=300&&Math.hypot(tap.x-pending.x,tap.y-pending.y)<=24){
      clear();
      if(busy||!valid(c))return;
      busy=true;
      Promise.resolve(rt().pokeMessage(c.mid)).then(function(result){
        if(result&&!result.ok&&valid(c)&&typeof toast==='function')toast('拍一拍 / 戳一戳暂不可用');
      },function(){if(valid(c)&&typeof toast==='function')toast('互动未保存，请重试');}).finally(function(){busy=false;});
      return;
    }
    if(pending){var prior=pending.context;clear();original(prior);}
    pending={context:c,t:Date.now(),inputTime:tap.inputTime,x:tap.x,y:tap.y,timer:setTimeout(function(){pending=null;original(c);},300)};
  },true);
  d.addEventListener('visibilitychange',function(){if(d.hidden)clear();});
  w.addEventListener('pagehide',clear);
  // Attribute updates only on route transitions: no persistent timer/animation.
  if(typeof MutationObserver==='function')new MutationObserver(function(){if(!pane.classList.contains('active'))clear();}).observe(pane,{attributes:true,attributeFilter:['class']});


})(window,document);
