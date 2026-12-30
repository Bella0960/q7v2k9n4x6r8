import {firstStory,describeLines,memoryGuide} from './guide.js';
import {seeds} from './shelf.js';
import {banquet,scriptScenes,objects,readerPalette,starterScenes} from './script.js';
import {playerFromFields} from './player.js';
import {createMAORoleAdapter} from './mao-role-adapter.js';
import {createMAOApiAdapter} from './mao-api-adapter.js';
import {IndexedCampaignStore} from './persistence.js';
import {StudioController,draftWorld,castProposal} from './studio-controller.js';
const $=id=>document.getElementById(id);
const all=(el,selector)=>[...el.querySelectorAll(selector)];
const e=(tag,text,cls)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el};
const button=(label,fn)=>{const x=e('button',label);x.type='button';x.addEventListener('click',fn);return x};
let controller,store,activeTab='library',busy=false,requestController,visibleFrom=0,memoryOffset=0;
const approvals=new WeakMap();
const message=(text='')=>{$('toolNotice').textContent=$('readerTools').open?text:'';$('status').textContent=activeTab==='play'?'':text;$('chatStatus').textContent=activeTab==='play'&&!$('readerTools').open?text:''};
const readFields=el=>Object.fromEntries(all(el,'[data-field]').map(x=>[x.dataset.field,x.value]));
function errorText(error){
  const raw=String(error?.message??'操作失败');
  const known={'account changed':'账号已失效，请重新进入。','save conflict; reopen campaign':'剧本已在其他窗口更新，请重新打开。','save state uncertain; reopen campaign':'存档状态未确认，请退出并重新打开。','previous request pending; reopen after recovery window':'上一次生成尚未确认，请等待恢复窗口后重新打开。','saved API profile mismatch':'请填写此存档原来使用的接口与模型。','budget exhausted':'剧本额度不足，未发送请求。','context budget too small':'上下文预算过小，未发送请求。','cancelled':'已停止生成。','API request cancelled or timed out':'生成已停止或超时，已按实际或预留额度结算。','API network error':'连接失败，请检查接口地址与网络。','invalid model JSON':'模型返回格式错误，未写入剧情。'};
  if(known[raw])return known[raw];
  // Only render locally generated error messages or HTTP numeric status; never remote response bodies.
  if(/^API HTTP \d{3}$/.test(raw))return raw+'，未写入剧情。';
  if(/[\u4e00-\u9fa5]/.test(raw)&&raw.length<=120)return raw;
  return '操作未完成。请检查当前配置、存档状态或重新进入。';
}
function lock(on){
  busy=on;
  for(const id of ['relay','draftAside','writeAside','send','startStory','activate','newStory','addWorld','discardDraft','leave','travel','older','newer','importBackup','refreshProfiles','connectSaved','pinMemory','memoryNewer','memoryOlder','autonomous','writeTo','branchHere','selectLine','directScene','directChapter','savePlayer','resetPlayer'])$(id).disabled=on;
  for(const n of all($('studio'),'nav button, .identity-options button, #profileForm button, [data-action], input, select, textarea, #campaigns button, #missions button, #causalEvents button, #unsealList button'))n.disabled=on;
  // Stop remains available while the paid request is pending.
  $('cancelReply').disabled=false;
}
async function run(fn,progress=''){
  if(busy)return;lock(true);message(progress);
  try{await fn()}catch(err){message(errorText(err))}finally{lock(false);if(!$('gate').hidden)gate();showCost()}
}
async function loadPhoneStorage(){
  if(globalThis.PhoneStorage?.result?.getCharacters)return;
  await new Promise((resolve,reject)=>{
    const script=document.createElement('script');script.src=new URL('../shared/js/phone/phone_storage.js',document.baseURI).href;
    script.onload=resolve;script.onerror=()=>reject(Error('角色仓库未加载'));document.head.append(script);
  });
}
function showCost(){
  try{const c=controller?.connection();$('castingCost').textContent=c?'当前草稿选角费用 '+c.used+' token（创建后计入剧本）':''}catch{$('castingCost').textContent=''}
}
let libraryRows=[],selectedBook='';
function tab(name){
  if(name!=='connection'){destination=null;$('key').value=''}
  activeTab=name;
  $('menuBook').textContent=name==='home'?'☰':'剧本馆';
  if(name==='connection')returnLink();
  const reading=name==='play',home=name==='home';
  document.querySelector('.folio').dataset.screen=name;
  for(const n of all($('studio'),'.pane'))n.hidden=n.id!==name;
  $('navigation').hidden=!['library','compose'].includes(name);
  $('shelfNav').hidden=reading||!$('navigation').hidden;
  $('leave').hidden=!reading;$('menuBook').hidden=reading;
  $('mastTitle').hidden=home;
  for(const b of document.querySelectorAll('nav button')){
    if((b.dataset.tab??b.dataset.go)===name)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  }
  if(!reading)window.scrollTo({top:0,behavior:'auto'});
}
let destination=null,settingsDirty=false;
function returnLink(){
  const target=destination,c=controller.connection(),next=$('returnStory'),note=$('returnNote');
  const match=c&&!settingsDirty&&(!target?.profileRef||target.profileRef===c.profileRef);
  note.hidden=!target;
  note.textContent=target?(match?'已准备好 · ':'待进入 · ')+target.label+(target.profileRef&&!match?'。请选择这本书原来的方案，手填时请用原地址和模型。':''):'';
  next.hidden=!match;
  next.textContent=target?.label??(libraryRows.length?'回到书架':'查看《雪落长安》');
  next.onclick=target?.go??(()=>libraryRows.length?chooseTab('home'):synopsis(seeds[0]));
}
function resume(row,line,actor){
  return run(async()=>{
    const current=controller.connection();
    if(!current||current.profileRef!==row.profileRef){
      destination={profileRef:row.profileRef,label:'继续《'+row.title+'》'+(actor?' · 找'+actor.name+'说话':''),go:()=>resume(row,line,actor)};
      tab('connection');message('');return;
    }
    await controller.open(row.campaignId,line);selectedBook=row.campaignId;clearScene();tab('play');renderPlay(true);
    if(actor&&[...$('partner').options].some(o=>o.value===actor.id)){
      $('partner').value=actor.id;$('visibility').value='private';refreshCast();
      message('已选好'+actor.name+'。写下对白，点「落笔」才会发送。');
      requestAnimationFrame(() => {if(activeTab==='play')$('utterance').focus()});
    }else message(actor?'对方已不在场，请点「同场」重新选择。':'');
  },'正在恢复存档…');
}
function beginSnow(){
  return run(async()=>{
    const c=controller.connection();
    if(!c){
      destination={label:'用预设人物进入《雪落长安》',go:beginSnow};
      tab('connection');return;
    }
    if(c.used)throw Error('当前草稿已产生选角费用，请先在创作里完成或结束草稿。');
    const campaignId='sc-'+crypto.randomUUID();
    await controller.create({...firstStory(controller),campaignId});
    selectedBook=campaignId;clearScene();tab('play');renderPlay(true);
    message('点信封展开选项，选一个行动。也可以写对白，点「落笔」生成回复。');
  });
}
function spine(title,genre,index,fn){
  const b=button('',fn);b.className='spine';
  b.append(e('i',String(index+1).padStart(2,'0')),e('span',title),e('small',genre));return b;
}
function renderShelf(){
  const [first,...rest]=libraryRows,seed=seeds[0],hero=$('featured');
  const go=()=>first?openVolume(first):synopsis(seed);
  const title=button(first?.title??seed.title,go);title.className='featuredTitle';
  const mark=button(first?'继续入局':'翻开序章',()=>first?resume(first):go());mark.className='ribbon';
  hero.replaceChildren(e('p',first?'第 '+(first.worldNumber??1)+' 世界　 ──　 '+(first.genre??'快穿'):'剧本选读　 ──　 古代','meta'),title,
    e('p',first?[first.worldTitle,'第 '+(first.chapter??1)+' 章'].filter(Boolean).join('　/　'):'第一章　/　旧信','meta'),
    e('p',first?first.excerpt||'故事停在这里，等你落笔。':seed.opening,'shelfQuote'),mark);
  const spines=$('spines');spines.replaceChildren();
  for(const r of rest.slice(0,3))spines.append(spine(r.title,r.genre??'存档',spines.children.length+1,()=>openVolume(r)));
  for(const s of seeds.slice(1)){
    if(spines.children.length>=2)break;
    spines.append(spine(s.title,'选读',spines.children.length+1,()=>synopsis(s)));
  }
}
function synopsis(s){
  if(busy)return;
  const more=button('用这个开篇创作',()=>run(async()=>{
    const worlds=$('worlds');
    if(worlds.children.length>=20)throw Error('当前草稿已满');
    if(worlds.children.length&&!confirm('保留已有草稿，把这个开篇追加为新世界？'))return;
    addWorld();const w=worlds.lastElementChild;
    for(const k of ['title','genre','opening','scene','rules','playerName','cover','quest'])field(w,k).value=s[k];
    field(w,'intention').value=s.intent;
    for(const row of starterScenes(s.title))w.addBeat(row);
    if(!$('campaignTitle').value.trim())$('campaignTitle').value=s.title;
    tab('compose');w.scrollIntoView();message('开篇已写入，可修改身份并自行选角。');
  }));
  more.className='primary';
  $('seedInfo').replaceChildren(e('p',s.genre+'　/　'+s.scene,'meta'),e('h1',s.title),e('p',s.opening,'shelfQuote'),
    e('h2','此生，我是'),e('p',s.playerName+'　·　'+s.cover),e('h2','相遇的人'),e('p',s.cast),
    e('h2','世界规则'),e('p',s.rules),e('h2','第一件事'),e('p',s.quest),more);
  if(s===seeds[0]){
    more.className='customize';more.textContent='改身份或自己选角';
    const start=button('用预设人物入局',beginSnow);start.className='primary';
    more.before(start,e('p','新建独立存档，与陆衡、苏棠从旧信开始。开局不请求模型。','meta'));
  }
  tab('synopsis');
}
const policyLabel={isolated:'记忆独立',inherit:'继承记忆',sealed:'记忆封存','relationship-reset':'重新相识','world-native':'本世原生'};
function openVolume(row){
  return run(async()=>{
    const book=await controller.browse(row.campaignId),line=book.lines.find(x=>x.active);selectedBook=row.campaignId;
    const next=button('继续入局',()=>resume(row));next.className='primary';
    $('volumeInfo').replaceChildren(e('p','第 '+line.worldNumber+' 世界　/　'+line.genre,'meta'),e('h1',book.title),
      e('p',line.title+'　·　第 '+line.chapter+' 章　·　'+line.tick+' 回合'),e('p',line.excerpt,'shelfQuote'),
      e('h2','这一世的我'),e('p',line.player.name+'　·　'+line.player.cover),
      e('p',line.total?'已完成 '+line.done+' / '+line.total+' 项任务':'自由探索','meta'),
      button('人物志　·　'+line.cast.length+' 位',()=>chooseTab('people')),
      button('时间线　·　'+book.lines.length+' 条',()=>chooseTab('lines')),next);
    tab('volume');
  },'正在翻阅存档…');
}
async function directory(name){
  const people=name==='people',sel=$(people?'castBook':'lineBook'),box=$(people?'castIndex':'lineIndex');
  const row=libraryRows.find(r=>r.campaignId===selectedBook)??libraryRows[0];
  sel.replaceChildren(...libraryRows.map((r,i)=>new Option((i+1)+' · '+r.title,r.campaignId)));
  sel.parentElement.hidden=libraryRows.length<2;box.replaceChildren();
  if(!row){
    box.append(e('p',people?'入局后，这里会按世界收录你遇见的人。':'第一条时间线会从入局那一刻开始。'),button('第一次玩 · 查看《雪落长安》',()=>synopsis(seeds[0])),button('挑选其他开篇',()=>chooseTab('catalog')));
    if(people){
      box.append(e('h2','可邀请的人'));
      for(const r of controller.listRoles())box.append(button(r.name+'　·　选入草稿',()=>run(async()=>{
        if(!$('worlds').children.length)addWorld();
        const w=$('worlds').lastElementChild;
        const target=all(w,'.casting').find(c=>!field(c,'roleId').value&&!approvals.has(c));
        tab('compose');
        if(!target){message('请先添加一位同场角色，再选择人物。');return}
        const select=field(target,'roleId');select.value=r.id;select.dispatchEvent(new Event('change',{bubbles:true}));select.focus();
      })));
    }
    return;
  }
  sel.value=selectedBook=row.campaignId;
  if(row.pending){box.append(button('此剧本有待确认记录，前往存档',()=>chooseTab('library')));return}
  const book=await controller.browse(row.campaignId);
  const lines=describeLines(book.lines);
  box.append(e('p','《'+book.title+'》　·　'+(people?'当前相遇在前':lines.length+' 条故事线'),'bookCaption'));
  if(people)lines.sort((a,b)=>Number(b.active)-Number(a.active));
  else{
    const help=e('details',null,'how');
    help.append(e('summary','想试另一个选择？'),e('p','在做选择前，点「续读」，再点底部「时间线」。进入编导模式后点「从这里分出新时间线」，原来的进度会保留。这里不能撤销已经做过的选择。'));
    box.append(help);
  }
  for(const l of lines){
    const node=e('article',null,'leaf');node.dataset.active=String(l.active);
    node.append(e('p',(l.active?'当前 · ':'')+'第 '+l.number+' 条　/　'+l.origin,'meta'),
      e('h2',l.title),e('p',people?'我 · '+l.player.name+'　'+l.player.cover:l.place+'　/　'+l.player.name,'byline'));
    if(people){
      for(const actor of l.cast){
        const details=e('details'),head=e('summary'),label=e('span');
        label.append(e('strong',actor.name),e('small',actor.identity+' · '+(actor.present?'同场':'不在场')));
        const stamp=e('i',Array.from(actor.name)[0],'seal');stamp.setAttribute('aria-hidden','true');
        head.append(stamp,label);
        details.append(head);
        if(actor.relation)details.append(e('p','与你的关系 · '+actor.relation));
        details.append(e('p',policyLabel[actor.policy]+'　'+memoryGuide[actor.policy],'meta'));
        if(actor.publicLine)details.append(e('p','最近的公开对白','meta'),e('blockquote',actor.publicLine));
        details.append(actor.present?button('私下和'+actor.name+'说话',()=>resume(row,l.id,actor)):button('回到这段故事',()=>resume(row,l.id)));
        node.append(details);
      }
    }else{
      if(l.excerpt)node.append(e('p',l.excerpt,'shelfQuote'));
      node.append(e('p',l.total?'任务完成 '+l.done+' / '+l.total:'自由探索','meta'),
        button(l.active?'在这里续读':'切换到这条线续读',()=>resume(row,l.id)));
    }
    box.append(node);
  }
}
for(const [i,s] of seeds.entries())$('seedList').append(spine(s.title,s.genre,i,()=>synopsis(s)));
for(const b of document.querySelectorAll('[data-go]'))b.onclick=()=>chooseTab(b.dataset.go);
$('menuBook').onclick=()=>chooseTab('catalog');
$('castBook').onchange=$('lineBook').onchange=ev=>{selectedBook=ev.target.value;chooseTab(activeTab)};
async function listCampaigns(){
  const rows=await controller.listCampaigns(),box=$('campaigns');libraryRows=rows;renderShelf();box.replaceChildren();
  if(!rows.length){box.append(e('p','还没有剧本。','meta'));return}
  for(const r of rows){
    const item=e('article',null,'story-row'),info=e('div');info.append(e('h3',r.title),e('p',r.pending?'有待确认的生成记录':'已保存'));
    const actions=e('div',null,'story-actions');
    actions.append(button('备份',()=>run(async()=>{
      const raw=await controller.exportBackup(r.campaignId);
      const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='第二序章-'+r.campaignId+'.json';document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);message('已生成剧本备份文件，请确认下载完成。');
    },'正在验证并生成备份…')),button('继续阅读',()=>resume(r)));
    info.append(button('查看卷宗',()=>openVolume(r)));item.append(info,actions);
    box.append(item);
  }
}
function renumber(){all($('worlds'),'.world').forEach((w,i)=>{w.querySelector('.worldHeading').textContent='第 '+String(i+1).padStart(2,'0')+' 世界';w.querySelector('[data-action="remove"]').hidden=$('worlds').children.length===1})}
function invalidate(w){
  const cards=w.matches('.casting')?[w]:all(w,'.casting');
  for(const card of cards){approvals.delete(card);card.querySelector('.cast-status').textContent='待确认'}
}
function field(w,name){return w.querySelector('[data-field="'+name+'"]')}
function worldAt(w){return draftWorld(readFields(w),all($('worlds'),'.world').indexOf(w)+1)}
function fillProposal(w,proposal){
  for(const key of ['name','identity','personality','values','speech','nativeHistory','goals'])field(w,key).value=Array.isArray(proposal[key])?proposal[key].join('\n'):proposal[key]??'';
  w.querySelector('.cast-editor').hidden=false;invalidate(w);
}
function mountPlayer(box){
  box.append($('playerTemplate').content.cloneNode(true));
  for(const b of all(box,'.identity-options button'))b.addEventListener('click',()=>{
    if(busy)return;
    const cover=field(box,'cover');cover.value=b.textContent;
    cover.dispatchEvent(new Event('input',{bubbles:true}));
  });
}
mountPlayer($('livePlayer'));
function loadPlayer(){
  const p=controller.view().player;
  for(const input of all($('livePlayer'),'[data-field]')){
    const key=input.dataset.field,value=key==='playerName'?p.name:p[key]??p.origins?.[key]??'';
    input.value=Array.isArray(value)?value.join('\n'):value;
  }
}
$('editPlayer').addEventListener('toggle',()=>{if($('editPlayer').open&&activeTab==='play')loadPlayer()});
$('resetPlayer').addEventListener('click',loadPlayer);
$('savePlayer').addEventListener('click',()=>run(async()=>{
  const player=playerFromFields(readFields($('livePlayer')));
  await controller.direct({action:'player',player});
  $('editPlayer').open=false;renderPlay();message('身份已保存，仅当前时间线生效。');
}));
function mountScenes(w){
  const list=w.querySelector('.beats');
  function append(row){
    if(list.children.length>=40){message('每个世界最多 40 幕');return}
    const n=list.children.length+1,card=e('details'),title=e('summary','第 '+n+' 幕');
    card.append(title);card.open=!row;
    function input(parent,label,key,value,max){
      const l=e('label',label),x=e(max>120?'textarea':'input');x.className=key;x.value=value??'';
      if(max)x.maxLength=max;else{x.type='number';x.min=0;x.max=key==='at'?10000:40}
      l.append(x);parent.append(l);
    }
    input(card,'此刻你看见什么（仅玩家可见）','prompt',row?.prompt,500);
    const prop=e('select',null,'prop'),label=e('label','本幕道具');
    prop.append(new Option('无道具',''),...Object.entries(objects).map(([id,name])=>new Option(name,id)));
    prop.value=row?.prop??'';label.append(prop);card.append(label);
    input(card,'最早开放回合（0 为开场）','at',row?.at??0);
    for(let i=0;i<2;i++){
      const c=row?.choices[i],group=e('div',null,'choice'),l=e('label','谁会记住选择和后果'),sel=e('select');
      input(group,i?'乙 · 另一种行动':'甲 · 我的行动','label',c?.label,120);
      input(group,'发生的后果','result',c?.result,800);
      sel.append(new Option('仅我知道','self'),new Option('在场的人','scene'));sel.value=c?.scope??'self';
      l.append(sel);group.append(l);input(group,'接第几幕（0 为结束这条支线）','next',c?.next??0);
      card.append(group);
    }
    if(row?.whenTold){
      const rules=e('details',null,'listenerRules');
      rules.append(e('summary','谁先听到信里的话'),e('p','填写人物在这一世的姓名，不能重名。先告诉谁，就走谁的分支。留空可停用。','meta'));
      for(const r of row.whenTold){
        const l=e('label','第 '+r.from+' 幕的道具　·　转入第 '+r.next+' 幕'),name=e('input');
        name.value=r.name;name.maxLength=100;name.dataset.from=r.from;name.dataset.next=r.next;
        l.append(name);rules.append(l);input(rules,'当场回应（仅本人和玩家知道）','listenerReply',r.reply,180);
      }
      card.append(rules);
    }
    list.append(card);
  }
  w.addBeat=append;
  w.querySelector('.beat-add').onclick=()=>append();
  w.querySelector('.beat-remove').onclick=()=>{if(list.lastChild&&confirm('移除最后一幕？请检查其他幕的去向。'))list.lastChild.remove()};
  w.querySelector('.beat-example').onclick=()=>{
    if(list.children.length&&!confirm('替换本世界的分支？其他设置不变。'))return;
    list.replaceChildren();banquet.forEach(append);list.firstChild.open=true;
  };
}
function scenesFrom(w){
  const number=x=>x.value===''?NaN:Number(x.value);
  return scriptScenes(all(w,'.beats>details').map(card=>({
    whenTold:all(card,'.listenerRules input').map((x,i)=>({from:Number(x.dataset.from),name:x.value.trim(),next:Number(x.dataset.next),reply:all(card,'.listenerReply')[i].value.trim()})).filter(r=>r.name),
    prop:card.querySelector('.prop').value||undefined,prompt:card.querySelector('.prompt').value,at:number(card.querySelector('.at')),
    choices:all(card,'.choice').map(x=>({label:x.querySelector('.label').value,result:x.querySelector('.result').value,
      scope:x.querySelector('select').value,next:number(x.querySelector('.next'))}))
  })));
}
function showBeat(v){
  const box=$('nextBeat'),b=v.beat;box.replaceChildren();box.hidden=!b||visibleFrom+24<v.historyCount;
  if(box.hidden)return;
  if(!b.prop)box.append(e('p','第 '+b.ordinal+' 幕　·　'+(b.choices?'你的选择':'第 '+b.at+' 回合开放'),'meta'));
  if(!b.choices)return;
  box.append(e('p',b.prompt,'narration'));
  const choices=e('div',null,'decisions');
  if(b.prop){
    const item=button('',()=>{
      choices.hidden=!choices.hidden;item.setAttribute('aria-expanded',String(!choices.hidden));
      if(!choices.hidden)choices.scrollIntoView({block:'nearest'});
    });
    item.className='artifact';item.dataset.prop=b.prop;choices.hidden=true;
    item.setAttribute('aria-expanded','false');
    item.append(e('span',null,'propArt'),e('span',objects[b.prop],'propVerb'));box.append(item);
  }
  box.append(choices);
  for(const [index,c] of b.choices.entries())choices.append(button(c.label+'　·　'+(c.scope==='self'?'仅自己':'同场公开'),()=>run(async()=>{
    if(!confirm('选择「'+c.label+'」并推进一回合？可先在编导模式分岔。'))return;
    await controller.decide({number:b.number,index});renderPlay(true);message('已记下你的选择。');
  })));
}
function lens(offset=0){
  const actorId=$('partner').value;if(!actorId){$('seenLines').replaceChildren();return}
  const box=$('seenLines'),page=controller.perspective({actorId,offset,limit:6,query:$('findSeen').value||''});box.replaceChildren();
  const v=controller.view(),role=v.roles.find(r=>r.id===actorId);
  box.append(e('p',[role.name,role.identity,role.relation].filter(Boolean).join(' · ')));
  box.append(e('p','亲历片段 · 从近到远　'+page.total+' 条','meta'));
  for(const x of page.rows){
    const item=e('div',null,'mission');
    if(x.input)item.append(e('p','我　'+x.input));
    item.append(e('p',x.speaker+'　'+[x.narration,x.dialogue].filter(Boolean).join(' ')));
    if(x.thought)item.append(e('p','心声　'+x.thought,'meta'));
    item.append(button('回到原文',()=>jumpTo(x.offset)));
    if(x.own&&x.dialogue)item.append(button('私下追问',()=>followUp(actorId,x.dialogue)));
    box.append(item);
  }
  if(offset)box.append(button('较新片段',()=>lens(offset-6)));
  if(offset+6<page.total)box.append(button('更早片段',()=>lens(offset+6)));
}
// Keep unfinished private words out of the public composer, even for the same actor.
const drafts=new Map();
let draftKey='';
function addressKey(actor,scope){return JSON.stringify([actor,scope])}
function refreshCast(){
  const next=addressKey($('partner').value,$('visibility').value);
  if(next!==draftKey){
    const field=$('utterance');
    if(draftKey&&field.value)drafts.set(draftKey,field.value);
    draftKey=next;
    field.value=drafts.get(next)??'';
    drafts.delete(next);
    field.oninput();
  }
  const v=controller.view(),present=v.roles.filter(r=>r.location===v.location),name=present.find(r=>r.id===$('partner').value)?.name;
  $('whoListens').textContent=$('visibility').value==='scene'?'公开给 '+present.map(r=>r.name).join('、'):'私下说给 '+(name??'—');
  $('writeTo').hidden=!name;
  $('writeTo').textContent=$('visibility').value==='scene'?'当众对'+name+'说':'私下对'+name+'说';
  $('asideActor').textContent='只让'+(name??'当前角色')+'和我知道';
  $('relay').hidden=!name||present.length<2;
  $('relay').textContent='让'+name+'接上最近的公开对白 · 1 次请求';
  if($('castPanel').open)lens();else $('seenLines').replaceChildren();
}
$('castPanel').addEventListener('toggle',()=>{if($('castPanel').open)lens();else $('seenLines').replaceChildren()});
$('writeTo').onclick=()=>{if(!busy){hideTools();$('utterance').focus()}};
$('partner').onchange=()=>{ $('findSeen').value='';$('asideScope').value='self';refreshCast() };
$('visibility').onchange=refreshCast;
$('relay').onclick=()=>run(async()=>{
  if(!confirm('本轮将公开给所有在场角色，使用一次独立 API。继续吗？'))return;
  await sceneRequest(signal=>controller.relay({actorId:$('partner').value,signal}));
  hideTools();renderPlay(true);message('已接续同场对话。');
});
async function sceneRequest(fn){
  requestController=new AbortController();$('stopTool').hidden=$('cancelReply').hidden=false;
  try{return await fn(requestController.signal)}
  finally{requestController=null;$('stopTool').hidden=$('cancelReply').hidden=true;const b=controller.view().budget;$('usage').textContent='已使用 '+b.used+' / 剩余 '+b.remaining+' token'}
}
$('draftAside').onclick=()=>run(async()=>{
  if($('asideText').value.trim()&&!confirm('重新生成将替换当前旁白草稿，继续吗？'))return;
  $('asideText').value=await sceneRequest(signal=>controller.narrate({style:$('asideStyle').value,signal}));
  $('asideScope').value='self';message('请核对草稿和知情范围，再写入正文。');
},'正在补写旁白…');
$('writeAside').onclick=()=>run(async()=>{
  const text=$('asideText').value.trim(),scope=$('asideScope').value;
  if(!text)throw Error('请先填写旁白。');
  await controller.aside({scope,text,actorId:scope==='actor'?$('partner').value:null});
  $('asideText').value='';$('asideScope').value='self';hideTools();renderPlay(true);message('旁白已保存，没有推进回合。');
});

function addWorld(){
  if($('worlds').children.length>=20){message('当前候选最多编排20个世界。');return}
  const w=$('worldTemplate').content.firstElementChild.cloneNode(true);
  mountScenes(w);mountPlayer(w.querySelector('.player-sheet'));
  const familySelect=w.querySelector('.relative');
  field(w,'family').addEventListener('input',()=>{
    const names=[...new Set(field(w,'family').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
    familySelect.replaceChildren(...names.map(x=>new Option(x,x)));
    w.querySelector('.family-cast').hidden=!names.length;
  });
  let serial=0;
  function setup(card){
    card.dataset.actor=serial++?'actor-'+serial:'actor';
    const select=field(card,'roleId');select.append(new Option('选择角色',''),new Option('新建剧本人物（仅本世界）','@original'));
    for(const role of controller.listRoles())select.append(new Option(role.name,role.id));
    card.querySelector('[data-action=removeActor]').hidden=serial===1;
  }
  setup(w.querySelector('.casting'));
  w.addEventListener('input',ev=>{if(!ev.target.closest('.player-sheet,.opportunity,.family-cast,.beat-editor'))invalidate(ev.target.closest('.casting')??w)});
  w.addEventListener('change',ev=>{
    if(ev.target.closest('.player-sheet,.opportunity,.family-cast,.beat-editor'))return;
    const card=ev.target.closest('.casting');invalidate(card??w);if(!card)return;
    card.querySelector('.memory-field').hidden=!['inherit','sealed'].includes(field(card,'policy').value);
    if(ev.target.dataset.field==='roleId'){
      for(const key of ['name','identity','personality','values','speech','nativeHistory','goals','memories','relation','secret','motive','sponsor','desiredIdentity'])field(card,key).value='';
      const original=ev.target.value==='@original';
      field(card,'stance').value='neutral';field(card,'policy').value='relationship-reset';card.querySelector('.memory-field').hidden=true;
      card.querySelector('.cast-editor').hidden=!original;
      card.querySelector('[data-action=suggest]').hidden=original;
      card.querySelector('[data-action=manual]').hidden=original;
      field(card,'desiredIdentity').closest('label').hidden=original;
    }
  });
  w.addEventListener('click',ev=>{
    const action=ev.target.closest('[data-action]')?.dataset.action;if(!action||busy)return;
    if(action==='remove'){
      if($('worlds').children.length<=1)return;w.remove();renumber();all($('worlds'),'.world').forEach(invalidate);return
    }
    if(action==='banquet'){
      const example={outcome:'管事掀开珠帘，放你进了宴厅。',needStanding:'贵宾',needFamily:'姑母沈夫人',needItem:'家宴请帖',price:'10'};
      if(Object.keys(example).some(k=>field(w,k).value)&&!window.confirm('替换当前剧情条件？'))return;
      for(const [key,value] of Object.entries(example))field(w,key).value=value;
      message('已填入赴宴条件。可在家世与随身资源中填写你拥有的条件。');return;
    }
    if(action==='addActor'||action==='addRelative'){
      if(all(w,'.casting').length>=50){message('本世界最多 50 名角色。');return}
      const next=$('worldTemplate').content.querySelector('.casting').cloneNode(true);
      const first=w.querySelector('.casting');
      const reuse=action==='addRelative'&&!field(first,'roleId').value&&first.querySelector('.cast-editor').hidden;
      const target=reuse?first:next;
      if(!reuse){setup(next);w.insertBefore(next,w.querySelector('[data-action=addActor]'))}
      if(action==='addRelative'){
        const person=familySelect.value;
        const select=field(target,'roleId');select.value='@original';select.dispatchEvent(new Event('change',{bubbles:true}));
        field(target,'name').value=person;field(target,'relation').value=person;
        if(field(w,'needFamily').value.trim()===person)field(target,'sponsor').value=person;
        target.querySelector('.bond-editor').open=true;
        field(target,'identity').focus();
        message('已填入亲友资料，请补充身份、人格和讲话方式，再确认选角。');
      }
      return;
    }
    const card=ev.target.closest('.casting');if(!card)return;
    if(action==='removeActor'){if(all(w,'.casting').length>1)card.remove();return}
    if(action==='manual'){card.querySelector('.cast-editor').hidden=false;invalidate(card);return}
    if(action==='suggest')run(async()=>{
      const data=readFields(card),world=worldAt(w);
      const proposed=await controller.suggest({world,roleId:data.roleId,policy:data.policy,desiredIdentity:data.desiredIdentity});
      fillProposal(card,proposed);message('转译候选已返回，请核对人格与身份再确认。');
    },'正在进行身份转译…');
    if(action==='approve')run(async()=>{
      const data=readFields(card),world=worldAt(w);
      const {relation,stance,motive,secret,sponsor}=data;
      const cast=controller.approve({world,actorId:card.dataset.actor,original:data.roleId==='@original',bond:{relation,stance,motive,secret,sponsor},roleId:data.roleId,policy:data.policy,proposal:castProposal(data),memories:['inherit','sealed'].includes(data.policy)?data.memories:''});
      if(all(w,'.casting').some(c=>c!==card&&approvals.get(c)?.source.id===cast.source.id))throw Error('此角色已在当前世界出演。');
      approvals.set(card,cast);card.querySelector('.cast-status').textContent='已确认';message('角色已确认。');
    })
  });
  $('worlds').append(w);renumber();
}
function jumpTo(offset){
  if(busy||!Number.isInteger(offset))return;
  const count=controller.view().historyCount;
  if(offset<0||offset>=count)return;
  hideTools();visibleFrom=Math.max(0,Math.min(offset-4,count-24));renderPlay();
  const line=$('transcript').querySelector('[data-offset="'+offset+'"]');
  if(!line)return;
  $('latestText').hidden=false;line.classList.add('markedPassage');line.scrollIntoView({block:'center'});
  message('已定位第 '+(offset+1)+' 段。');
}
function followUp(actorId,line){
  if(busy)return;
  const v=controller.view(),who=v.roles.find(r=>r.id===actorId&&r.location===v.location);
  if(!who)return;
  const key=addressKey(actorId,'private');
  if((key===draftKey?$('utterance').value:drafts.get(key))?.trim()&&!confirm('替换尚未发出的草稿？'))return;
  $('partner').value=actorId;$('visibility').value='private';$('asideScope').value='self';
  hideTools();refreshCast();
  const quote=Array.from(line).slice(0,100).join('');
  $('utterance').value='你那时说「'+quote+'」，是什么意思？';
  $('utterance').oninput();$('utterance').focus();message('只对'+who.name+'说。可修改后再落笔。');
}
function renderBox(){
  const v=controller.view(),box=$('objectList'),items=controller.keepsakes();
  box.replaceChildren();
  if(!items.length)box.append(e('p','选定信件、照片或车票的处理方式后，结果会留在这条时间线里。','meta'));
  for(const x of items)box.append(relicTools(x,v,false));
}
function relicTools(x,v,inline){
    const names={letter:'旧信',photo:'相片',ticket:'车票'};
    const item=e(inline?'details':'article',null,inline?'letterNotes':'mission relic'),art=e('span',null,'propArt');
    art.dataset.prop=x.prop;
    const known=v.roles.filter(r=>x.known.includes(r.id)).map(r=>r.name);
    if(inline)item.append(e('summary','旧信　·　'+(known.length?known.join('、')+'已知情':'仅我知道')+(x.answer?'　·　已收束':x.clueId?'　·　待解':'')),art);
    else item.append(e('p','第 '+x.beat+' 幕　／　'+names[x.prop],'meta'),art,e('h3',x.choice),e('p',x.result),
      e('p',known.length?'知情人　我、'+known.join('、'):'仅我知道','meta'),button('回到原文',()=>jumpTo(x.offset)));
    const refresh=()=>{
      if(!inline){renderPlay();renderBox();return}
      const record=controller.keepsakes().find(k=>k.turnId===x.turnId);
      const replacement=relicTools(record,controller.view(),true);
      replacement.open=true;item.replaceWith(replacement);
    };
    if(!x.clueId)item.append(button('记作伏笔',()=>run(async()=>{
      await controller.collect({turnId:x.turnId,action:'trace'});refresh();message('已记在关键记忆里，仅自己可见。');
    })));
    else if(inline){
      if(x.answer)item.append(e('p','后记　·　仅我知道','meta'),e('p',x.answer),button('回看后文',()=>jumpTo(x.proofOffset)));
      else item.append(proofPicker({id:x.clueId,origin:x.turnId},refresh));
    }
    else item.append(button('查看伏笔',()=>{if(busy)return;$('memoryFilter').value='clue';$('findMemory').value=x.result.slice(0,40);showTools('memoryPanel')}));
    const choices=v.roles.filter(r=>r.location===v.location&&!x.known.includes(r.id));
    if(choices.length){
      const sel=e('select');sel.setAttribute('aria-label','选择私下告知的人');
      sel.append(new Option('私下告诉…',''),...choices.map(r=>new Option(r.name+' · '+r.identity,r.id)));
      const share=button('告知此人',()=>run(async()=>{
        const role=choices.find(r=>r.id===sel.value);
        if(!role)throw Error('请先选一位在场的人。');
        if(!confirm('仅将下面的内容告诉'+role.name+'？这会写入本线记忆。\n\n'+x.result))return;
        await controller.collect({turnId:x.turnId,actorId:role.id,action:'share'});
        renderPlay(true);if(!inline)renderBox();
        message('已私下告诉'+role.name+'。');
      }));
      const group=e('div',null,'relicShare');group.append(sel,share);item.append(group);
    }
    return item;
}
function proofPicker(m,onSaved){
  const wrap=e('details',null,'proof'),query=e('input'),answer=e('textarea'),results=e('div');
  query.type='search';query.maxLength=120;query.placeholder='在后续原文里搜索';query.setAttribute('aria-label','搜索后续片段');
  answer.maxLength=600;answer.placeholder='写下这件事后来如何应验…';answer.setAttribute('aria-label','伏笔的答案');
  let selected=null;
  const label=e('p','先选一段后来的原文','meta');
  function paint(offset=0){
    results.replaceChildren();
    const rows=controller.passages({after:m.origin,query:query.value,offset,limit:5});
    if(!rows.length)results.append(e('p','还没有匹配的后续片段。','meta'));
    for(const row of rows.slice(0,4)){
      const choose=button('第 '+(row.offset+1)+' 段　'+row.text.slice(0,90),()=>{
        selected=row.turnId;label.textContent='选中第 '+(row.offset+1)+' 段　'+row.text.slice(0,220);
      });
      results.append(choose);
    }
    if(offset)results.append(button('较新',()=>paint(offset-4)));
    if(rows.length>4)results.append(button('更早',()=>paint(offset+4)));
  }
  query.oninput=()=>{selected=null;label.textContent='请选择原文';paint()};
  wrap.ontoggle=()=>{if(wrap.open)paint()};
  wrap.append(e('summary','关联后续原文'),query,results,label,answer,button('收束伏笔 · 仅自己可见',()=>run(async()=>{
    if(!selected||!answer.value.trim())throw Error('请选择后续片段并写下答案。');
    await controller.closeThread({clueId:m.id,proofId:selected,answer:answer.value.trim()});
    if(onSaved){onSaved();message('已将答案写在信旁。');return}
    renderPlay();$('memoryFilter').value='closed';$('findMemory').value='';renderMemories(true);message('已收束，可分别回看起因和后文。');
  })));
  return wrap;
}
$('findMemory').oninput=$('memoryFilter').onchange=()=>{if(!busy)renderMemories(true)};
$('findSeen').oninput=()=>{if(!busy)lens()};
$('latestText').onclick=()=>{if(!busy)renderPlay(true)};

function renderMemories(reset=false){
  if(reset)memoryOffset=0;
  const v=controller.view(),sel=$('memoryAudience'),previous=sel.value;
  sel.replaceChildren(new Option('仅我知道','player'));
  for(const r of v.roles.filter(r=>r.location===v.location))sel.append(new Option(r.name+' 与我共同记得',r.id));
  if([...sel.options].some(o=>o.value===previous))sel.value=previous;
  const rows=controller.memories({offset:memoryOffset,limit:11,query:$('findMemory').value||'',filter:$('memoryFilter').value||'all'}),list=$('memoryList');list.replaceChildren();
  for(const m of rows.slice(0,10)){
    const line=e('div',null,'mission'),names=m.audience.map(id=>id==='player'?'我':v.roles.find(r=>r.id===id)?.name??'角色');
    const type={fact:'事实',promise:'承诺',clue:'伏笔',relationship:'关系',consequence:'后果'}[m.kind];
    line.append(e('p',m.text),e('p',[type,m.pinned?'已固定':'',m.unresolved?'未解':m.answer?'已收束':'',names.join(' / ')||'公开'].filter(Boolean).join(' · '),'meta'));list.append(line);
    if(m.offset!==null)line.append(button('回到原文',()=>jumpTo(m.offset)));
    if(m.unresolved)line.append(proofPicker(m));
    if(m.answer)line.append(e('p','后记 · 仅我知道','meta'),e('p',m.answer),button('回看后文',()=>jumpTo(m.proofOffset)));
  }
  if(!rows.length)list.append(e('p','没有匹配的记忆。','meta'));
  $('memoryNewer').hidden=memoryOffset===0;$('memoryOlder').hidden=rows.length<=10;
}
function renderPossessions(v){
  const o=v.player.origins,g=v.opportunity,box=$('routes');
  $('inventory').hidden=!o;
  $('inventory').replaceChildren();box.replaceChildren();
  if(o){
    for(const line of [o.standing,o.family.join('、'),o.funds+' '+o.unit,o.items.join('、')||'暂无随身物品']){
      if(line)$('inventory').append(e('p',line));
    }
  }
  if(!g)return;
  box.append(e('p',g.done?'已达成':'可达成的结果','meta'),e('p',g.result));
  for(const route of g.routes){
    const b=button(route.label+(route.available?'':'（'+(route.reason||'条件不足')+'）'),()=>run(async()=>{
      if($('editPlayer').open)throw Error('请先保存或关闭身份编辑，再选择途径。');
      if(!window.confirm(route.label+'？这会推进一回合，本线只能选择一次。'))return;
      await controller.chooseRoute(route.id);renderPlay(true);message('选择已保存。');
    }));
    b.disabled=!route.available;box.append(b);
  }
}
const logs=['missionPanel','possessions','objectPanel'];
const panels={missionPanel:'本世记录',possessions:'本世记录',objectPanel:'本世记录',timelinePanel:'时间线',directorPanel:'编导',memoryPanel:'关键记忆',castPanel:'同场',asidePanel:'旁白'};
function hideTools(){
  const d=$('readerTools');
  if(d.open)d.close();
  for(const id of Object.keys(panels))$(id).open=false;

}
function showTools(id){
  const d=$('readerTools');
  for(const key of Object.keys(panels)){
    $(key).hidden=key!==id;$(key).open=key===id;
  }
  $('logTabs').hidden=!logs.includes(id);
  for(const tab of document.querySelectorAll('[data-log]'))tab.setAttribute('aria-pressed',String(tab.dataset.log===id));
  if(id==='objectPanel')renderBox();
  $('sceneActor').hidden=id!=='castPanel';
  $('toolTitle').textContent=panels[id];$('toolNotice').textContent='';
  if(id==='memoryPanel')renderMemories(true);
  if(id==='castPanel')lens();
  if(!d.open)d.showModal();
  d.scrollTop=0;
}
for(const tab of document.querySelectorAll('[data-log]'))tab.onclick=()=>{if(!busy)showTools(tab.dataset.log)};
for(const btn of document.querySelectorAll('[data-panel]'))btn.onclick=()=>{if(!busy)showTools(btn.dataset.panel)};
$('closeTools').onclick=hideTools;
$('readerTools').oncancel=event=>{event.preventDefault();hideTools()};
$('readerTools').onclick=event=>{if(event.target===$('readerTools')){
  const b=event.target.getBoundingClientRect();
  if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)hideTools();
}};
$('stopTool').onclick=()=>requestController?.abort();
$('backShelf').onclick=()=>$('leave').click();
$('participate').onclick=()=>run(async()=>{
  if(controller.view().mode!=='participant'){await controller.setMode('participant');renderPlay()}
  $('utterance').focus();
});
$('directNow').onclick=()=>run(async()=>{
  if(controller.view().mode!=='director'){await controller.setMode('director');renderPlay()}
  showTools('directorPanel');
});
$('utterance').oninput=()=>{const t=$('utterance');t.style.height='auto';t.style.height=Math.min(120,t.scrollHeight)+'px'};

function renderPlay(reset=false){
  const v=controller.view();renderPossessions(v);
  document.querySelector('.folio').dataset.palette=readerPalette(v.genre);
  $('sceneGenre').textContent='第 '+v.chapter+' 章';
  $('setting').textContent=[v.setting==='scene'?'':v.setting,v.genre].filter(Boolean).join('　/　');
  $('participate').setAttribute('aria-pressed',String(v.mode==='participant'));
  $('directNow').setAttribute('aria-pressed',String(v.mode==='director'));
  $('sceneTitle').textContent=v.worldTitle;
  $('sceneActor').textContent=v.roles.filter(r=>r.location===v.location).map(r=>[r.name,r.identity,r.relation].filter(Boolean).join(' · ')).join(' / ');
  const present=v.roles.filter(r=>r.location===v.location),sel=$('partner'),previous=sel.value;
  sel.replaceChildren(...present.map(r=>new Option(r.name+' · '+r.identity,r.id)));
  if(present.some(r=>r.id===previous))sel.value=previous;
  refreshCast();
  const label=(t,i)=>(i+1)+' · '+t.title+' · 第 '+t.tick+' 回合';
  $('lineHere').textContent='正在读　'+v.timelines.map(label)[v.timelines.findIndex(t=>t.active)];
  $('timeline').replaceChildren(...v.timelines.flatMap((t,i)=>t.active?[]:[new Option(label(t,i),t.id)]));
  $('timelineRow').hidden=$('selectLine').hidden=v.timelines.length<2;
  const director=v.mode==='director';
  if(!director)$('editPlayer').open=false;
  $('direction').hidden=!director;
  $('branchHere').textContent=director?'从这里分出新时间线':'切换到编导并分出新线';
  $('bondNotes').replaceChildren();
  for(const r of v.roles.filter(r=>r.bond)){
    const b=r.bond,n=e('div',null,'mission');
    n.append(e('p',[r.name,b.relation,'信任 '+r.trust].filter(Boolean).join(' · ')));
    for(const note of [b.motive,b.secret])if(note)n.append(e('p',note,'meta'));
    $('bondNotes').append(n);
  }
  $('unsealList').replaceChildren();
  for(const r of v.roles.filter(r=>r.canUnseal)){
    $('unsealList').append(button('解封 '+r.name+' 的记忆',()=>run(async()=>{
      if(!window.confirm('让'+r.name+'恢复本世界封存的记忆？当前时间线内无法撤销。'))return;
      await controller.direct({action:'unseal',actorId:r.id});renderPlay();message('已解封指定角色的记忆。');
    })));
  }
  if(reset)visibleFrom=Math.max(0,v.historyCount-24);
  visibleFrom=Math.min(visibleFrom,Math.max(0,v.historyCount-1));
  $('latestText').hidden=true;$('older').hidden=visibleFrom===0;$('newer').hidden=visibleFrom+24>=v.historyCount;
  const history=controller.history({offset:visibleFrom,limit:24}),box=$('transcript');box.replaceChildren();
  showBeat(v);
  if(!visibleFrom&&v.opening)box.append(e('p',v.opening,'turn narration'));
  if(!history.length&&!v.opening&&!v.beat)box.append(e('p','故事尚未开始。写下你的第一个动作或对白。','meta'));
  const letters=history.some(x=>x.prop==='letter')?new Map(controller.keepsakes().map(x=>[x.turnId,x])):new Map();
  for(const [localIndex,turn] of history.entries()){
    const node=e('article',null,'turn');node.dataset.offset=visibleFrom+localIndex;
    const speaker=v.roles.find(r=>r.id===turn.actorId)?.name;
    if(turn.shared)node.append(e('p','私下告知 · '+speaker,'meta'));
    else if(turn.aside)node.append(e('p','旁白 · '+(turn.aside==='self'?'仅自己':turn.aside==='scene'?'在场公开':speaker+' 与我'),'meta'));
    else if(turn.beat)node.append(e('p','第 '+turn.ordinal+' 幕 · '+(turn.witnesses.length?'公开':'仅自己'),'meta'),e('p',turn.prompt,'narration'));
    else if(turn.opportunity)node.append(e('p','剧情变化','meta'));
    else if(turn.director)node.append(e('p','编导 · 第 '+turn.chapter+' 章','meta'));

    if(turn.relay)node.append(e('p','同场接话','meta'));
    else if(turn.autonomous)node.append(e('p','角色自行推进','meta'));else if(turn.input&&!turn.director&&!turn.opportunity)node.append(e('p',turn.input,'user-line'));
    if(turn.narration&&(!turn.shared||!turn.dialogue))node.append(e('p',turn.narration,'narration'));

    if(turn.thought){
      const thought=e('details',null,'mind');thought.append(e('summary',speaker+'　──　心声'),e('p',turn.thought,'narration'),e('p',[turn.place,turn.atmosphere,turn.mood].filter(Boolean).join(' · '),'meta'));node.append(thought);
    }
    else if(speaker&&!turn.aside)node.append(e('p',speaker+'　·　'+(turn.witnesses?'同场':'私下'),'meta'));
    if(turn.dialogue)node.append(e('p',/^[「“『]/.test(turn.dialogue)?turn.dialogue:'「'+turn.dialogue+'」','dialogue'));
    if(turn.introduction)node.append(e('p',turn.introduction==='accept'?'已答应引荐 · 在家世与行囊中查看条件':'暂时拒绝引荐','meta'));
    if(turn.prop==='letter'&&letters.has(turn.turnId))node.append(relicTools(letters.get(turn.turnId),v,true));
    else if(turn.prop)node.append(button('在旧物匣中查看',()=>{
      if(busy)return;
      showTools('objectPanel');
      const target=controller.keepsakes().findIndex(x=>x.turnId===turn.turnId);
      $('objectList').children[target]?.scrollIntoView({block:'center'});
    }));
    box.append(node);
  }
  $('usage').textContent='已使用 '+v.budget.used+' / 剩余 '+v.budget.remaining+' token';
  $('playerInfo').replaceChildren(e('p',v.player.name+' · '+v.player.cover),...['address','background','skills'].filter(k=>v.player[k]).map(k=>e('p',v.player[k],'meta')),...['trueIdentity','intention','privateKnowledge'].filter(k=>v.player[k]).map(k=>e('p','仅你知道：'+v.player[k],'meta')),e('p',director&&v.originalEnding?'原定命运：'+v.originalEnding:'','meta'));
  const pending=v.objectives.filter(item=>!item.done).length;
  $('missionHint').textContent=pending?'还有 '+pending+' 项任务。达成后在下方确认，秘密任务要写明经过。':v.objectives.length?'本世任务已完成。':'本世没有指定任务，可以自由行动。';
  $('missions').replaceChildren();
  for(const objective of v.objectives){
    const line=e('div',null,'mission');line.append(e('p',objective.text),e('p',objective.done?'已完成':'待确认','meta'));
    if(!objective.done){
      const l=e('label','完成依据（秘密任务必填）'),input=e('input');input.maxLength=1000;input.placeholder='记录你确认任务完成的依据';l.append(input);line.append(l);
      line.append(button('确认任务完成',()=>run(async()=>{await controller.confirm(objective.id,input.value);renderPlay();message('任务进度已保存。')})));
    }
    $('missions').append(line);
  }
  $('causalEvents').replaceChildren();
  for(const event of v.scheduled){
    const line=e('div',null,'mission');line.append(e('p',event.text),e('p','第 '+event.at+' 回合 · '+({pending:'尚未发生',prevented:'已改变',occurred:'已发生'}[event.status]),'meta'));
    if(event.canPrevent){
      const l=e('label','你做了什么改变命运？'),input=e('input');input.maxLength=1000;l.append(input);line.append(l);
      line.append(button('确认改变原定事件',()=>run(async()=>{await controller.preventEvent(event.id,input.value);renderPlay();message('因果状态已保存。')})));
    }
    $('causalEvents').append(line);
  }
  $('autonomous').hidden=!v.autonomous;
  if(v.autonomous)$('autonomous').textContent='[ 让'+v.autonomous.name+'自行推进 ]';
  if(reset)memoryOffset=0;
  if($('memoryPanel').open)renderMemories();
  if(reset&&!history.length)window.scrollTo({top:0});
  if(reset&&history.length)requestAnimationFrame(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'auto'}));
  $('travel').hidden=!v.canTravel;$('worldProgress').textContent=v.nextWorld?(v.canTravel?'下一世界：'+v.nextWorld:'完成当前任务后进入下一世界'):'已到最后一个世界，可继续当前剧情。';
}
function chooseTab(name){return run(async()=>{if(['library','home','lines','people'].includes(name))await listCampaigns();if(['people','lines'].includes(name))await directory(name);if(name==='compose'&&!$('worlds').children.length)addWorld();tab(name)})}
const candidate=new URLSearchParams(location.search).get('candidate')==='1';
function gate(){
  const ready=globalThis.__MAO_ACCOUNT_SCOPE__?.ready===true;
  $('activate').disabled=!(candidate&&ready);
  $('gateMessage').textContent=!candidate?'正式入口仍未开放。':!ready?'当前页面没有有效的账号作用域，无法读取角色或存档。':'此候选仅使用独立存档，尚不可随系统备份导出。';
}
gate();
$('activate').addEventListener('click',()=>run(async()=>{
  if(!candidate||globalThis.__MAO_ACCOUNT_SCOPE__?.ready!==true)throw Error('当前页面没有有效账号作用域');
  await loadPhoneStorage();const roles=createMAORoleAdapter();
  store=await IndexedCampaignStore.open({indexedDB,isCurrentAccount:roles.isCurrentAccount,accountId:roles.accountId});
  controller=new StudioController({roles,store,apiLibrary:createMAOApiAdapter()});await listCampaigns();populateProfiles();
  $('gate').hidden=true;$('studio').hidden=false;tab('home');message('');
},'正在打开独立存档…'));
for(const b of all($('navigation'),'[data-tab]'))b.addEventListener('click',()=>chooseTab(b.dataset.tab));
$('newStory').addEventListener('click',()=>chooseTab('compose'));
$('addWorld').addEventListener('click',()=>run(async()=>addWorld()));
function populateProfiles(){
  const sel=$('savedProfile'),previous=sel.value;sel.replaceChildren(new Option('点这里选择方案',''));
  try{
    const rows=controller.listSavedProfiles();
    for(const row of rows)sel.append(new Option(row.name+(row.model?' · '+row.model:''),row.id));
    if(rows.some(r=>r.id===previous))sel.value=previous;
    $('savedProfilesState').textContent=rows.length?'选好后，在下方确认。':'没有可选方案，点上方「手动填写」。';
  }catch{ $('savedProfilesState').textContent='无法读取已保存方案，可手动填写；未改动旧方案。'}
}
const limits=()=>({contextChars:$('context').value,maxOutputTokens:$('output').value,tokenLimit:$('budget').value});
$('refreshProfiles').addEventListener('click',()=>run(async()=>populateProfiles()));
$('firstBook').onclick=()=>synopsis(seeds[0]);
function method(manual){
  if(busy)return;
  $('manualFields').disabled=$('manualFields').hidden=!manual;$('savedFields').hidden=manual;
  $('connectSaved').hidden=manual;$('connectManual').hidden=!manual;
  $('useSaved').setAttribute('aria-pressed',String(!manual));$('useManual').setAttribute('aria-pressed',String(manual));
  if(!manual)$('key').value='';
  changed();
}
function changed(){
  settingsDirty=true;
  $('returnStory').hidden=true;
  $('connectionState').textContent='尚未确认。修改不会自动生效。';
}
$('useSaved').onclick=()=>method(false);$('useManual').onclick=()=>method(true);
$('savedProfile').onchange=changed;$('profileForm').oninput=changed;
for(const id of ['context','output'])$(id).oninvalid=()=>{$('advanced').open=true};
function connected(c){
  settingsDirty=false;
  $('key').value='';
  $('connectionState').textContent='本页已选 '+c.model+' · 新剧本上限 '+c.remaining+' token。尚未测试连通性。';
  returnLink();message('独立配置已设置。');
  if(destination&&destination.profileRef&&destination.profileRef!==c.profileRef)message('方案与存档不符，请选择建书时的方案。');
  $('connectionState').scrollIntoView({block:'center'});
}
$('connectSaved').addEventListener('click',()=>{
  if(busy)return;
  if(!$('savedProfile').value){message('请先选择已保存的 API 方案');$('savedProfile').focus();return}
  for(const id of ['budget','context','output'])if(!$(id).reportValidity())return;
  run(async()=>connected(await controller.connectSaved($('savedProfile').value,limits())));
});
$('importBackup').addEventListener('click',()=>{if(!busy)$('backupFile').click()});
$('backupFile').addEventListener('change',()=>run(async()=>{
  const file=$('backupFile').files?.[0];if(!file)return;
  try{
    if(file.size>16*1024*1024)throw Error('剧本备份过大');
    await controller.importBackup(await file.text(),'sc-'+crypto.randomUUID());
    await listCampaigns();message('已恢复为新副本，原剧本未覆盖。');
  }finally{$('backupFile').value=''}
},'正在校验并恢复副本…'));
$('profileForm').addEventListener('submit',ev=>{ev.preventDefault();if($('manualFields').hidden){$('connectSaved').click();return}run(async()=>{
  const c=await controller.connect({endpoint:$('endpoint').value,model:$('model').value,key:$('key').value,
    contextChars:$('context').value,maxOutputTokens:$('output').value,tokenLimit:$('budget').value});
  connected(c);
})});
$('discardDraft').addEventListener('click',()=>run(async()=>{
  if(!window.confirm('结束草稿？已产生的选角费用不会退回。'))return;
  controller.discardDraft();$('worlds').replaceChildren();$('campaignTitle').value='';addWorld();message('草稿已结束。');
}));
$('startStory').addEventListener('click',()=>run(async()=>{
  if(!controller.connection()){
    destination={label:'返回创作，继续编辑',go:()=>chooseTab('compose')};tab('connection');return;
  }
  const worlds=all($('worlds'),'.world').map(w=>({...worldAt(w),scenes:scenesFrom(w),roles:all(w,'.casting').map(card=>approvals.get(card))}));if(!worlds.length||worlds.some(w=>w.roles.some(r=>!r)))throw Error('请先确认每个世界的选角');
  await controller.create({title:$('campaignTitle').value,worlds,campaignId:'sc-'+crypto.randomUUID()});
  $('worlds').replaceChildren();$('campaignTitle').value='';visibleFrom=0;tab('play');renderPlay(true);message('剧本已创建并保存。');
},'正在创建剧本…'));
function clearScene(){
  drafts.clear();draftKey='';
  hideTools();$('utterance').style.height='';
  $('objectList').replaceChildren();$('newMemory').open=false;$('findSeen').value=$('findMemory').value='';$('memoryFilter').value='all';
  $('asideText').value='';$('asideScope').value='self';$('asidePanel').open=$('castPanel').open=false;
  $('seenLines').replaceChildren();$('nextBeat').replaceChildren();$('transcript').replaceChildren();
  $('bondNotes').replaceChildren();$('possessions').open=false;$('inventory').replaceChildren();$('routes').replaceChildren();
  $('editPlayer').open=false;
  for(const n of all($('livePlayer'),'[data-field]'))n.value='';
  for(const n of all($('livePlayer'),'details'))n.open=false;
  $('partner').replaceChildren();$('visibility').value='private';$('memoryAudience').replaceChildren();
  $('memoryText').value='';$('memoryPanel').open=false;$('memoryList').replaceChildren();
  $('directorPanel').open=false;$('sceneNote').value='';$('utterance').value='';$('missionPanel').open=false;
}
$('branchHere').addEventListener('click',()=>run(async()=>{
  if(!allowLineChange())return;
  if(controller.view().mode!=='director'){
    await controller.setMode('director');renderPlay();
  }
  await controller.branch();clearScene();renderPlay(true);message('已进入新时间线，原线已保留。');
}));
$('selectLine').addEventListener('click',()=>run(async()=>{
  if(!allowLineChange())return;
  await controller.selectTimeline($('timeline').value);clearScene();renderPlay(true);message('已切换时间线。');
}));
function allowLineChange(){
  return !(drafts.size||['utterance','asideText','memoryText','sceneNote'].some(id=>$(id).value.trim())||$('editPlayer').open
    ||all($('readerTools'),'#missions input,#causalEvents input').some(n=>n.value.trim()))
    ||confirm('离开当前进度会清空未保存的草稿。仍要继续吗？');
}
for(const [id,action] of [['directScene','scene'],['directChapter','chapter']]){
  $(id).addEventListener('click',()=>run(async()=>{
    const text=$('sceneNote').value.trim();if(!text)throw Error('请填写场景变化。');
    await controller.direct({action,text});$('sceneNote').value='';hideTools();renderPlay(true);message('已写入本世界。');
  }));
}
$('leave').addEventListener('click',()=>run(async()=>{if(!allowLineChange())return;controller.leave();clearScene();tab('home');await listCampaigns();message('已退出剧本。')}));
$('chatForm').addEventListener('submit',ev=>{ev.preventDefault();run(async()=>{
  const input=$('utterance').value;if(!input.trim())return;
  const actorId=$('partner').value;if(!actorId)throw Error('当前世界没有角色');
  requestController=new AbortController();$('stopTool').hidden=$('cancelReply').hidden=false;
  try{await controller.chat({actorId,input,visibility:$('visibility').value,signal:requestController.signal});$('utterance').value='';$('utterance').style.height='';$('castPanel').open=false;renderPlay(true);message('已保存本轮剧情。')}
  finally{requestController=null;$('stopTool').hidden=$('cancelReply').hidden=true;try{$('usage').textContent='已使用 '+controller.view().budget.used+' / 剩余 '+controller.view().budget.remaining+' token'}catch{}}
},'角色正在回应…')});
$('memoryPanel').addEventListener('toggle',()=>{if(!busy&&$('memoryPanel').open)renderMemories(true)});
$('pinMemory').addEventListener('click',()=>run(async()=>{
  await controller.remember({actorId:$('memoryAudience').value,text:$('memoryText').value,kind:$('memoryKind').value});
  $('memoryText').value='';$('newMemory').open=false;$('memoryFilter').value='all';$('findMemory').value='';renderMemories(true);message('关键记忆已固定。');
}));
$('memoryNewer').addEventListener('click',()=>{if(!busy){memoryOffset=Math.max(0,memoryOffset-10);renderMemories()}});
$('memoryOlder').addEventListener('click',()=>{if(!busy){memoryOffset+=10;renderMemories()}});
$('autonomous').addEventListener('click',()=>run(async()=>{
  requestController=new AbortController();$('stopTool').hidden=$('cancelReply').hidden=false;
  try{await controller.autonomous({visibility:$('visibility').value,signal:requestController.signal});hideTools();renderPlay(true);message('角色自主行动已保存。')}
  finally{requestController=null;$('stopTool').hidden=$('cancelReply').hidden=true;try{$('usage').textContent='已使用 '+controller.view().budget.used+' / 剩余 '+controller.view().budget.remaining+' token'}catch{}}
},'角色正在自行推进剧情…'));
$('cancelReply').addEventListener('click',()=>requestController?.abort());
$('older').addEventListener('click',()=>{if(!busy){visibleFrom=Math.max(0,visibleFrom-24);renderPlay()}});
$('newer').addEventListener('click',()=>{if(!busy){visibleFrom=Math.min(visibleFrom+24,Math.max(0,controller.view().historyCount-24));renderPlay()}});
$('travel').addEventListener('click',()=>run(async()=>{if(!allowLineChange())return;await controller.travel();visibleFrom=0;memoryOffset=0;clearScene();renderPlay(true);window.scrollTo({top:0});message('已开启下一世界。')}));
