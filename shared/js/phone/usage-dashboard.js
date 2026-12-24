/* API usage index. Reads only the active account's local observation ledger. */
(function(){
  'use strict';
  var $=function(id){return document.getElementById(id);};
  var panel=$('usagePanel'); if(!panel)return;
  var featureLabels={'chat':'单聊','group-chat':'群聊','date':'赴约','memory':'记忆','moments':'朋友圈','forum':'论坛','voice':'语音','video':'视频','tts':'语音合成','image':'图片生成','translation':'翻译','rewrite':'改写','notification':'通知','npc-social':'角色动态','worldbook':'世界书','music':'音乐','live':'直播间','settings':'设置','unknown':'未分类'};
  var statusLabels={success:'成功',error:'失败',cancelled:'取消',pending:'结束信息未记录'};
  var state={range:'week',group:'feature',groupPage:0,selection:null,offset:0,seq:0,summary:null,rows:null};
  var PAGE=20,GROUP_PAGE=12;
  var fmt=new Intl.NumberFormat('zh-CN');
  function n(value){return Number.isSafeInteger(value)&&value>=0?fmt.format(value):'—';}
  function text(id,value){$(id).textContent=value;}
  function elem(tag,cls,value){var el=document.createElement(tag);if(cls)el.className=cls;if(value!==undefined)el.textContent=value;return el;}
  function known(t,name){return t[name+'Known']>0?n(t[name+'Tokens']):'—';}
  function setPressed(container,key,val){Array.from($(container).querySelectorAll('button')).forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset[key]===val));});}
  function range(){var start=new Date();start.setHours(0,0,0,0);if(state.range==='week')start.setDate(start.getDate()-6);if(state.range==='month')start.setDate(start.getDate()-29);return {from:start.getTime(),to:Date.now()};}
  function dateLabel(ms){return new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit'}).format(new Date(ms));}
  function rowTime(ms){return new Intl.DateTimeFormat('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(ms));}
  function label(field,id){
    if(id===null||id===undefined||id==='unknown'||id==='')return field==='feature'?'未分类':'未知';
    if(field==='feature')return featureLabels[id]||'未分类';
    try{
      var storage=window.PhoneStorage,list=field==='roleId'?storage?.getCharacters?.():field==='profileId'?storage?.getApiProfiles?.():null;
      if(Array.isArray(list)){var match=list.find(function(o){return o&&String(o.id)===String(id);});if(match&&typeof match.name==='string'&&match.name.trim())return match.name.trim();}
    }catch(_){}
    return String(id);
  }
  function clearStats(message){
    state.summary=state.rows=null;['usageTotal','usageInput','usageOutput','usageCalls','usageKnown','usageUnknown','usagePending','usageDetailCount'].forEach(function(id){text(id,'—');});text('usageStatus',message);text('usageTime','');text('usagePageNumber','');$('usageGroups').replaceChildren();$('usageRows').replaceChildren();$('usagePrevious').disabled=true;$('usageNext').disabled=true;
  }
  function showSummary(data){
    state.summary=data;var t=data.totals;
    text('usageTotal',known(t,'total'));text('usageInput',known(t,'input'));text('usageOutput',known(t,'output'));text('usageCalls',n(t.attempts));text('usageKnown',n(t.totalKnown));text('usageUnknown',n(t.totalUnknown));text('usagePending',n(t.pending));
    text('usageTime',dateLabel(data.from)+' – '+dateLabel(data.to));
    var status=t.attempts?'已记录 '+n(t.attempts)+' 次实际请求。':'这段时间没有本机用量记录。旧调用日志无法回补 Token。';
    if(data.coverage&&data.coverage.possiblyTruncated)status+=' 记录达到容量边界，区间前段可能已裁剪。';
    text('usageStatus',status);renderGroups();
  }
  function renderGroups(){
    var box=$('usageGroups');box.replaceChildren();var data=state.summary;if(!data)return;
    if(!data.groups.length){box.append(elem('p','usage-hint','暂无可排行的实际调用。'));return;}
    var max=Math.max(0,Math.ceil(data.groups.length/GROUP_PAGE)-1);state.groupPage=Math.min(max,state.groupPage);
    var total=data.totals.totalTokens;
    data.groups.slice(state.groupPage*GROUP_PAGE,(state.groupPage+1)*GROUP_PAGE).forEach(function(g){
      var b=elem('button','usage-group');b.type='button';b.dataset.key=g.key;b.setAttribute('aria-label','查看'+label(state.group,g.key)+'调用明细');
      var line=elem('div','usage-line'), percentage=total>0&&g.totalKnown>0?g.totalTokens/total*100:null;
      line.append(elem('span','usage-label',label(state.group,g.key)),elem('span','usage-number',known(g,'total')+(percentage===null?'':' · '+percentage.toFixed(1)+'%')));
      var rail=elem('div','usage-rail'),fill=elem('span','usage-fill');rail.setAttribute('aria-hidden','true');fill.style.width=(percentage===null?0:Math.min(100,Math.max(0,percentage)))+'%';rail.append(fill);
      var info=elem('div','usage-sub',n(g.attempts)+' 次 · 未知 '+n(g.totalUnknown)+' · 未收到结束 '+n(g.pending));b.append(line,rail,info);
      b.addEventListener('click',function(){state.selection={field:state.group,id:g.key};state.offset=0;$('usageDetails').open=true;showFilter();loadDetails();$('usageDetails').scrollIntoView({block:'nearest'});});box.append(b);
    });
    if(max>0){var nav=elem('div','usage-pager');var prev=elem('button','usage-action','［ 上一组 ］'),next=elem('button','usage-action','［ 下一组 ］');prev.type=next.type='button';prev.disabled=state.groupPage===0;next.disabled=state.groupPage===max;prev.addEventListener('click',function(){state.groupPage--;renderGroups();});next.addEventListener('click',function(){state.groupPage++;renderGroups();});nav.append(prev,elem('span','usage-sub',(state.groupPage+1)+' / '+(max+1)),next);box.append(nav);}
  }
  function showFilter(){text('usageDetailFilter',state.selection?label(state.selection.field,state.selection.id):'全部');$('usageReset').hidden=!state.selection;}
  function showRows(data){
    state.rows=data;var box=$('usageRows');box.replaceChildren();text('usageDetailCount',n(data.count)+' 次');showFilter();
    if(!data.rows.length)box.append(elem('p','usage-hint','暂无调用明细。'));
    data.rows.forEach(function(row){var item=elem('div','usage-row'),line=elem('div','usage-line');
      line.append(elem('span','usage-row-title',label('feature',row.feature)+' / '+label('model',row.model)),elem('span','usage-number',row.totalTokens===null?'未知':n(row.totalTokens)+' token'));
      var detail=elem('p','usage-row-info',rowTime(row.time)+' · '+(statusLabels[row.state]||'未知')+' · 输入 '+n(row.inputTokens)+' / 输出 '+n(row.outputTokens));
      item.append(line,detail);
      if(row.profileId||row.roleId)item.append(elem('p','usage-row-info',(row.profileId?'预设 '+label('profileId',row.profileId):'')+(row.profileId&&row.roleId?' · ':'')+(row.roleId?'角色 '+label('roleId',row.roleId):'')));
      box.append(item);
    });
    $('usagePrevious').disabled=state.offset===0;$('usageNext').disabled=!data.hasMore;text('usagePageNumber',data.count?String(state.offset+1)+'–'+(state.offset+data.rows.length)+' / '+n(data.count):'');
  }
  function request(options){if(!window.PhoneUsageLedger)return Promise.resolve({available:false});return Promise.resolve(window.PhoneUsageLedger.query(options)).catch(function(){return {available:false};});}
  function options(){return {...range(),groupBy:state.group,limit:PAGE,offset:state.offset,visibleOnly:true};}
  var detailsSeq=0;
  async function loadDetails(){if(document.hidden)return;var own=++detailsSeq,seq=state.seq,opt=options();if(state.selection)opt[state.selection.field]=state.selection.id;
    var data=await request(opt);if(own!==detailsSeq||seq!==state.seq||document.hidden)return;
    if(data.available)showRows(data);else{state.rows=null;$('usageRows').replaceChildren(elem('p','usage-hint','无法读取当前账户的调用明细。'));$('usagePrevious').disabled=true;$('usageNext').disabled=true;}
  }
  async function refresh(){
    if(document.hidden)return;var seq=++state.seq;detailsSeq++;state.groupPage=0;state.selection=null;state.offset=0;showFilter();
    clearStats('读取本机记录…');$('usageGroups').setAttribute('aria-busy','true');$('usageRefresh').disabled=true;
    var data=await request(options());if(seq!==state.seq||document.hidden)return;$('usageGroups').setAttribute('aria-busy','false');$('usageRefresh').disabled=false;
    if(!data.available){clearStats('本机用量记录暂时无法读取。请确认当前账户后重新刷新。');return;}
    showSummary(data);showRows(data);
  }
  $('usageRanges').addEventListener('click',function(e){var b=e.target.closest('button[data-range]');if(b&&state.range!==b.dataset.range){state.range=b.dataset.range;setPressed('usageRanges','range',state.range);refresh();}});
  $('usageGroupsBy').addEventListener('click',function(e){var b=e.target.closest('button[data-group]');if(b&&state.group!==b.dataset.group){state.group=b.dataset.group;setPressed('usageGroupsBy','group',state.group);refresh();}});
  $('usageRefresh').addEventListener('click',refresh);$('usageReset').addEventListener('click',function(){state.selection=null;state.offset=0;showFilter();loadDetails();});
  $('usagePrevious').addEventListener('click',function(){state.offset=Math.max(0,state.offset-PAGE);loadDetails();});$('usageNext').addEventListener('click',function(){if(state.rows?.hasMore){state.offset+=PAGE;loadDetails();}});
  document.addEventListener('visibilitychange',function(){if(document.hidden){state.seq++;detailsSeq++;clearStats('返回页面后可刷新本机记录。');}else refresh();});
  window.addEventListener('pageshow',function(e){if(e.persisted)refresh();});
  refresh();
})();
