// Uses the signed page's dialog, row and editor controls.
window.installDiaryActions = function (ui) {
  'use strict';
  const {show,row,listen,E,toast,read,all,commit,today,stamp,hide,refresh} = ui;
  const scope = MaoNotebook;
  const bridge = MaoDiaryV19Bridge;
  const get = id => document.getElementById(id);
  const autoKey = () => 'char_peek_enabled'+(scope.account ? ':'+encodeURIComponent(scope.account) : '');
  const current = () => String(PhoneStorage.getCurrentContactId() || '');
  const permitted = (d,id) => !d.private && !d.isPrivate && d.visibility !== 'private' &&
    !d.locked && !d.authorUnverified && (d.author==='本人' || String(d.author)===id);
  const notes = (d,id) => (d.charComments || []).filter(c => String(c.characterId)===id && scope.scoped(c,id));
  function picker(selected) {
    return '<label>人物<select id="d-role"></select></label>';
  }
  function fill(selected,change) {
    const el = get('d-role');
    for (const r of scope.roles()) el.add(new Option(r.name,r.id));
    if ([...el.options].some(o=>o.value===selected)) el.value=selected;
    el.onchange=()=>change(el.value);
    get('d-generate').disabled=!el.value;
    if (!el.value) toast('请先在角色库创建角色');
  }
  const actions = '<div class="d-actions"><button id="d-generate">[ GENERATE ]</button></div>';
  let running = false;
  async function generate(id,d,kind,extra,automatic,reading) {
    if (running) return toast('正在生成');
    running=true;
    const button=get('d-generate');
    if(button) button.disabled=true;
    try {
      bridge.checkSnapshot();
      const r=scope.role(id);
      const source=JSON.stringify(d);
      if (d && !permitted(d,id)) return toast('此记录未授权');
      const body=d ? (reading ? d.remark : d.body) : today();
      const result=await scope.generate(id,d ? '以角色身份为以下文字留言，直接输出简短留言。' :
        '以角色第一人称写一篇'+kind+'。根据近期对话和设定，直接输出正文。',
        String(body || '').slice(0,4500)+'\n'+extra.slice(0,500));
      bridge.checkSnapshot();
      if (automatic && (current()!==id || localStorage.getItem(autoKey())!=='1')) return;
      if (!automatic && (button!==get('d-generate') || get('d-role').value!==id ||
          !button.closest('.open'))) return;
      const now=new Date().toISOString();
      if (d) {
        const live=all().find(x=>x.id===d.id);
        if (!live || JSON.stringify(live)!==source || !permitted(live,id)) return;
        const note={id:crypto.randomUUID(),characterId:id,characterName:r.name,text:result,
          createdAt:now,auto:automatic};
        const patch={...live,boundRole:id,charComments:[...(live.charComments||[]),note]};
        if (automatic) patch.peekRole='';
        if (!await replace(live,patch)) return;
        if (!automatic) comments(patch,reading,id);
      } else {
        const entry={id:'d_char_'+crypto.randomUUID(),author:id,authorName:r.name,charWritten:true,
          day:today(),time:stamp(),body:result,content:result,title:'',kind,photos:[],createdAt:now,
          autoRole:automatic?id:'',charComments:[]};
        if (!await commit([entry,...all()])) return;
        if (automatic) localStorage.setItem('char_last_wrote_'+id,String(Date.now()));
        else { hide(); read(entry.id); }
      }
      refresh();
    } catch { toast('生成未完成，请检查角色、API 配置或网络'); }
    finally { running=false; if(button) button.disabled=false; }
  }
  function replace(d,next) {
    if (all().find(x=>x.id===d.id)!==d) {
      hide();toast('记录已更新，请重新打开');return false;
    }
    return commit(all().map(x=>x.id===d.id?next:x));
  }
  function comments(d,reading,id=d.boundRole||current()) {
    if(!scope.roles().some(r=>r.id===id)) id=scope.roles()[0]?.id||'';
    const list=id?notes(d,id):[];
    show('CHAR / NOTES',picker()+'<label>留言方向<textarea id="d-direction" rows="3"></textarea></label>'+
      '<p class="d-note">'+(reading?'邀请人物阅读备注':'邀请人物留言')+'</p>'+
      list.map((c,i)=>'<p class="d-note">'+E(c.text)+'</p><div class="d-actions"><button id="edit-'+i+
        '">[ EDIT ]</button><button id="remove-'+i+'">[ DELETE ]</button></div>').join('')+
      row('d-peek','允许此角色自动阅读一次',d.peekRole===id?'[ ON ]':'[ OFF ]')+actions);
    fill(id,next=>comments(d,reading,next));
    const choice=get('d-role').value;
    if (choice!==id) return comments(d,reading,choice);
    listen('d-generate',()=>generate(id,d,'',get('d-direction').value,false,reading));
    listen('d-peek',async()=>{
      if(!id || !permitted(d,id)) return toast('不可授权');
      const patch={...d,boundRole:id,peekRole:d.peekRole===id?'':id};
      if(await replace(d,patch)) comments(patch,reading,id);
    });
    list.forEach((c,i)=>{
      async function update(text) {
        scope.role(id);
        const patch={...d,boundRole:id,charComments:d.charComments.flatMap(x=>x!==c?[x]:text?[{...x,text}]:[])};
        if(await replace(d,patch)) comments(patch,reading,id);
      }
      listen('edit-'+i,()=>{
        show('CHAR / NOTES','<textarea id="d-reply" rows="5">'+E(c.text)+'</textarea>'+row('d-apply','保存','[ SAVE ]'));
        listen('d-apply',()=>{const text=get('d-reply').value.trim();if(text) update(text)});
      });
      listen('remove-'+i,()=>{if(confirm('删除这条角色留言？')) update('')});
    });
  }
  function person(id=current()) {
    show('PERSON / RECORD',picker()+'<label>TYPE<select id="d-p-kind"><option>日记</option><option>备忘</option></select></label>'+
      row('d-auto','当前聊天角色自动写日记及授权留言',localStorage.getItem(autoKey())==='1'?'[ ON ]':'[ OFF ]')+
      '<div class="d-actions"><button id="d-person-back">[ BACK ]</button><button id="d-generate">[ GENERATE ]</button></div>');
    fill(id,person);
    listen('d-person-back',ui.back);
    listen('d-auto',()=>{
      scope.check();
      const enabled=localStorage.getItem(autoKey())==='1';
      try { localStorage.setItem(autoKey(),enabled?'0':'1'); person(id); }
      catch { toast('开关保存失败'); }
    });
    listen('d-generate',()=>generate(get('d-role').value,null,get('d-p-kind').value,'',false));
  }
  async function auto() {
    const id=current();
    if (!id || running || localStorage.getItem(autoKey())!=='1' || !scope.roles().some(r=>r.id===id)) return;
    bridge.checkSnapshot();
    const d=all().find(e=>e.peekRole===id && permitted(e,id) && !notes(e,id).some(c=>c.auto));
    if (d) await generate(id,d,'','',true,false);
    const last=Math.max(Number(localStorage.getItem('char_last_wrote_'+id)),...all()
      .filter(e=>e.autoRole===id).map(e=>Date.parse(e.createdAt)||0));
    if (current()===id && localStorage.getItem(autoKey())==='1' && Date.now()-last>=21600000 && scope.history(id).length)
      await generate(id,null,'日记','',true);
  }
  setTimeout(()=>auto().catch(()=>toast('自动记录不可用')),1800);
  function backup() {
    listen('d-export',()=>{
      scope.check();
      const entries=all().map(e=>{
        const copy=bridge.toOfficialEntry(e,e).entry;
        copy.charComments=copy.charComments.filter(c=>c.accountId==null||scope.owns(c));
        return {...copy,photos:e.photos};
      });
      const file=new Blob([JSON.stringify({app:'MAOMAO Journal',version:2,entries})],{type:'application/json'});
      const a=document.createElement('a');
      a.href=URL.createObjectURL(file);a.download='maomao-diary-'+today()+'.json';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1500);
    });
    listen('d-import',()=>get('d-import-file').click());
    get('d-import-file').onchange=async event=>{
      try {
        const added=await bridge.restore(event.target.files[0],all());
        show('IMPORT / CONFIRM','<p class="d-note">新增 '+added.length+' 篇，跳过已有编号。</p>'+row('d-confirm-import','确认导入','[ IMPORT ]'));
        listen('d-confirm-import',async()=>{
          if (!added.length || await commit([...all(),...added])) { refresh();hide(); }
        });
      } catch { toast('备份或照片无效，未导入'); }
    };
  }
  return {person,comments,backup};
};
