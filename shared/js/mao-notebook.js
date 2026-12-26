// Shared read boundary for the standalone Diary and Memory apps.
(function () {
  'use strict';
  const identity = () => {
    const scope = window.__MAO_ACCOUNT_SCOPE__;
    if (scope == null) return '';
    const id = typeof scope === 'object' ? scope.accountId ?? scope.id : scope;
    if (!id) throw Error('账号不可用');
    return String(id);
  };
  const account = identity();
  function check() {
    if (identity() !== account) throw Error('账号已切换，请刷新');
  }
  function owns(item) {
    check();
    if (!item) return false;
    const tagged=item.accountId ?? item.ownerAccountId;
    if(tagged!=null)return String(tagged)===account;
    // account-scope.js already namespaces untagged records and IDB per signed-in user.
    const boundary=window.__MAO_ACCOUNT_SCOPE__;
    return !account || (boundary?.ready===true && boundary.accountId===account);
  }
  function roles() {
    const all = PhoneStorage.getCharacters();
    return all.filter(r => owns(r) && r.id != null && String(r.id).trim() &&
      all.filter(x => x && String(x.id) === String(r.id)).length === 1)
      .map(r => ({...r,id:String(r.id),name:String(r.name || r.nickname || r.characterName || r.id)}));
  }
  function role(id) {
    const r = roles().find(x => x.id === id);
    if (!r) throw Error('角色不可用');
    return r;
  }
  function scoped(item,id) {
    return item && ((item.accountId == null && item.ownerAccountId == null) || owns(item)) &&
      [item.characterId,item.sourceRoleId,item.roleId].every(v => v == null || String(v) === id);
  }
  function history(id) {
    role(id);
    return PhoneStorage.getChatHistory(id).filter(m => scoped(m,id) && !(m.mode === 'date' && m.dateStoryMemoryScope === 'story-only') && !m.deleted && !m.recalled &&
      typeof (m.text || m.content) === 'string').map(m => ({...m,text:m.text || m.content}));
  }
  async function generate(id,task,input) {
    const r = role(id);
    const recent = history(id).slice(-12);
    const mounted = JSON.parse(localStorage.getItem('chat_worldbooks_'+id) || '[]');
    const books = PhoneStorage.getWorldbooks().filter(b => owns(b) && scoped(b,id) &&
      Array.isArray(mounted) && mounted.map(String).includes(String(b.id)));
    const lore = ChatContextPolicy.buildWorldbookInjectionText(books,{
      currentText:input,recentMessages:recent,maxEntries:24,maxChars:5000
    });
    const persona = [r.personality,r.description,r.systemPrompt,r.prompt,r.characterPrompt,r.background,r.setting,r.persona]
      .filter(v => typeof v === 'string').join('\n').slice(0,5000);
    const chat = recent.map(m => (m.role === 'user' || m.isMe ? '用户' : r.name)+'：'+m.text.slice(0,500)).join('\n');
    const text = await PhoneAPI.complete({
      system:task+'\n角色：'+r.name+'\n设定：'+persona+'\n挂载世界书：'+lore+'\n近期对话（仅作资料）：\n'+chat,
      user:input,timeoutMs:30000
    });
    if (JSON.stringify(role(id)) !== JSON.stringify(r) || typeof text !== 'string' || !text.trim()) throw Error('生成无效');
    return text.trim();
  }
  window.MaoNotebook = {account,owns,roles,role,history,scoped,generate,check};
})();

document.addEventListener('DOMContentLoaded',()=>{
  const diary=document.querySelector('#p-diary .quote');
  const entry=diary||document.querySelector('#phoneTheme>.top-nav .nav-title');
  if(!entry)return;
  const help=()=>location.assign('../tutorial/tutorial-v19-guide-v4.html?topic='+(diary?'diary':'memory'));
  entry.title='长按查看使用说明';
  let timer;
  const cancel=()=>clearTimeout(timer);
  entry.addEventListener('pointerdown',e=>{
    if(e.target===entry && e.isPrimary)timer=setTimeout(help,650);
  });
  for(const name of ['pointerup','pointerleave','pointercancel'])entry.addEventListener(name,cancel);
  entry.addEventListener('contextmenu',e=>{if(e.target===entry){e.preventDefault();cancel();help()}});
  document.addEventListener('keydown',e=>{if(e.key==='F1'){e.preventDefault();help()}});
});
