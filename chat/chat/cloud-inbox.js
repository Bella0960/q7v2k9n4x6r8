const roleId = new URLSearchParams(location.search).get('id') || '';
const scope = window.__MAO_ACCOUNT_SCOPE__;
const status = document.querySelector('#status');
const role = '/api/characters/' + encodeURIComponent(roleId);
const autonomy = '/api/autonomy/characters/' + encodeURIComponent(roleId);
const buttons = document.querySelectorAll('button');
const cloud = window.MaomaoCloud;
const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');
const serverMessagePattern = /^[A-Za-z0-9_-]{16,128}$/;
const live = () => scope?.ready === true && window.__MAO_ACCOUNT_SCOPE__?.accountId === scope.accountId && !document.hidden;
function currentRole(){
  try{const roles=JSON.parse(localStorage.getItem('ai_custom_characters')||'[]');return Array.isArray(roles)?roles.find(item=>String(item?.id||'')===roleId)||null:null;}catch{return null;}
}
function knownRole(){return !!currentRole();}
async function verifySession() {
  if (!live()) return false;
  try {
    const response = await fetch('/api/accounts/me', { cache:'no-store', credentials:'same-origin', headers:{'x-mao-account-context':scope.accountId} });
    const data = await response.json();
    return response.ok && data.account?.id === scope.accountId && data.account?.status === 'active' && live();
  } catch { return false; }
}
async function api(path, method = 'GET', body) {
  if (!live()) throw new Error('页面已离开或登录状态已变化');
  const device = cloud._internal.readDevice();
  if (!device) throw new Error('设备尚未连接');
  const headers = { 'x-mao-account-context': scope.accountId, 'x-device-auth': device.deviceId + '.' + device.secret };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(path, { method, headers, cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok || data.ok === false) throw new Error(data.error?.message || '云端服务暂不可用');
  if (!live()) throw new Error('页面已离开或登录状态已变化');
  return data;
}
let enrollment;
function enroll() {
  if (enrollment) return enrollment;
  enrollment = navigator.locks.request('mao-cloud-device:' + scope.accountId, async () => {
    if (!await verifySession()) throw new Error('请重新确认登录状态');
    // Settings and the actual chat use the same device credential. Never
    // mint a second identity for this page or silently replace a valid one.
    return cloud._internal.registerDeviceForCurrentAccount();
  }).finally(() => { enrollment = null; });
  return enrollment;
}
function history() {
  const raw = localStorage.getItem('chat_history_' + roleId);
  if (raw == null) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('本机聊天记录暂不可读，未确认云端消息');
  return rows;
}
function render() {
  const recent = history().filter(row => row?.source === 'cloud_autonomous' && typeof row.text === 'string').slice(-30);
  document.querySelector('#messages').replaceChildren(...recent.map(row => {
    const item = document.createElement('li');
    item.textContent = row.text;
    return item;
  }));
}
const consentState=document.querySelector('#cloudConsentState');
const descriptionField=document.querySelector('[name=description]');
const dailyField=document.querySelector('[name=autoDaily]');
const postField=document.querySelector('[name=posts]');
const commentField=document.querySelector('[name=comments]');
for(const field of [postField,commentField])field.addEventListener('change',()=>{dailyTouched=true;if(field.checked)dailyField.checked=true;});
dailyField.addEventListener('change',()=>{if(!dailyField.checked)postField.checked=commentField.checked=false;});
let draftTouched=false,dailyTouched=false;
let qaPilotDescription='';
descriptionField?.addEventListener('input',()=>{draftTouched=true;});dailyField?.addEventListener('change',()=>{dailyTouched=true;});
async function refreshConsentState(){
  if(!knownRole()||!cloud._internal.readDevice()){consentState.textContent='尚未连接该角色的云端授权。';return;}
  try{
    const [readiness,consent]=await Promise.all([api('/api/autonomy/readiness'),api(role+'/cloud-context')]);
    consentState.textContent=(consent.enabled?(consent.ownedByCurrentSession?'该角色已授权有限简介。':'该角色有旧设备或会话授权，必须重新确认。'):'该角色尚未授权云端简介。')+(consent.pendingCloudContact?' 真实问候已排队，请关闭网页等待。':readiness.qaPilotUsed?' 单次真实试验已执行，常规模式尚未开放。':readiness.cloudRoleGenerationConfigured?' 独立云端模型配置已接入，可安排真实测试。':' 云端生成尚未启用；可仅保存简介或使用免费通知测试。');
    qaPilotDescription=readiness.qaPilot===true&&typeof readiness.qaPilotDescription==='string'?readiness.qaPilotDescription:'';
    document.querySelector('#copyPersona').textContent=qaPilotDescription?'填入单次测试简介':'带入本机人设草稿';
    postField.disabled=commentField.disabled=dailyField.disabled=Boolean(qaPilotDescription);
    if(!dailyTouched){
      postField.checked=consent.posts===true;
      commentField.checked=consent.comments===true;
    }
    if(consent.ownedByCurrentSession&&live())window.MaoRoleLife?.remember(roleId,consent.autoDaily?consent:null);
    if(qaPilotDescription){dailyField.checked=false;dailyTouched=true;consentState.textContent+=readiness.qaPilotUsed?' 单次试验额度已使用。':' 当前仅本人可使用一次测试问候；请先新建测试角色，点击填入测试简介后再安排。';}
    if(!draftTouched&&consent.ownedByCurrentSession&&typeof consent.description==='string')descriptionField.value=consent.description;
    if(!dailyTouched)dailyField.checked=consent.ownedByCurrentSession&&consent.autoDaily===true;
    if(consent.autoDaily&&consent.ownedByCurrentSession)consentState.textContent+=' 每日问候已开启。';
    const recent=history().slice().reverse().find(x=>x?.source==='cloud_autonomous'&&serverMessagePattern.test(String(x.serverMessageId||'')));if(recent){consentState.textContent+=' 本机已有云端消息。';try{const life=await cloud.getCharacterOutboundLifecycle(roleId,recent.serverMessageId);if(live()&&life?.localSavedAt)consentState.textContent+=' 服务端确认已入库。';else if(live()&&life?.deviceReceivedAt)consentState.textContent+=' 服务端确认设备接收。';}catch(_){}}
  }catch(_){consentState.textContent='暂时无法确认云端授权状态。';}
}
let receiver;
function makeReceiver() {
  return window.MaomaoCloudAtomicInbox.create({roleId,accountId:scope.accountId,cloud,verifySession,allowInitialize:true});
}
async function restorePriorArchive() {
  // Older releases ACKed into a separate local archive. Recover existing
  // entries into formal history without deleting their only local copy.
  const raw = localStorage.getItem('mao.cloud.inbox:' + roleId);
  if (!raw) return;
  const archived=JSON.parse(raw);
  if (!archived || Array.isArray(archived) || typeof archived !== 'object') throw new Error('旧云端消息档案暂不可读，已保留原数据');
  const existing=new Set(history().map(row=>String(row.serverMessageId||'')));
  const entries=Object.entries(archived).filter(([id,text])=>serverMessagePattern.test(id)&&typeof text==='string'&&text.trim()&&text.length<=10000&&!existing.has(id));
  if (!entries.length) return;
  // Old archive contained no original timestamp; use recovery time, keep the
  // server id and mark recovery rather than fabricating an original date.
  const time=Date.now(), batch=entries.slice(0,30).map(([id,text])=>({role:'assistant',text:text.trim(),time,mid:'cloud_'+id,serverMessageId:id,source:'cloud_autonomous',legacyCloudRestored:true}));
  if (!await verifySession()) throw new Error('账号已变化，未恢复旧云端消息');
  const result=await window.ChatHistoryAtomic.appendManyIf(roleId,batch,rows=>live()&&knownRole()&&Array.isArray(rows),[]);
  if (!result?.ok) throw new Error('旧云端消息暂未恢复，原档案已保留');
  if(entries.length>30)throw new Error('已恢复30条旧云端消息；其余仍保留，点击同步可继续。');
}
async function refresh() {
  if (!knownRole()) throw new Error('本机没有这个角色，请先恢复角色资料；未确认任何云端消息');
  if (!await verifySession()) throw new Error('登录状态未确认');
  if (!cloud._internal.readDevice()) { render(); return; }
  receiver ||= makeReceiver();
  const result = await receiver?.sync();
  await restorePriorArchive();
  render();
  if (!result || result.deferred || result.ackDeferred || result.persistErrors) throw new Error('部分云端消息暂未确认，仍保留以便重试');
}
let busy = false;
let refreshPending = false;
function perform(action) {
  if (busy) return;
  busy = true;
  for (const button of buttons) button.disabled = true;
  Promise.resolve().then(action).catch(error => { status.textContent = error.message; })
    .finally(() => {
      busy=false; for (const button of buttons) button.disabled = false;
      if (refreshPending) { refreshPending=false; requestRefresh(); }
    });
}
function requestRefresh() {
  if (!cloud._internal.readDevice() || !live()) return;
  if (busy) { refreshPending = true; return; }
  perform(refresh);
}
const targetAccount = new URLSearchParams(location.search).get('account');
if (!scope?.ready || !roleId || roleId.length>96 || !navigator.locks || !cloud || !window.MaomaoCloudAtomicInbox || (targetAccount && targetAccount !== scope.accountId)) {
  status.textContent = '请登录后从角色聊天进入。';
  for (const button of buttons) button.disabled = true;
} else {
  document.querySelector('#back').href = new URLSearchParams(location.search).get('from')==='settings04'?'../../settings/settings.html':'../v21/r21.html?chat=' + encodeURIComponent(roleId)+'&type=role';
  document.querySelector('#lifeDraft').onclick=()=>perform(async()=>{
    if(qaPilotDescription||!knownRole()||!live())throw Error('当前角色未就绪');
    const {LifeRepository}=await import('../../inspect-phone/life/life-repository.js');
    if(!knownRole()||!live())return;
    const state=new LifeRepository({roleId,accountId:scope.accountId}).read()?.state?.current;
    const summary=[state?.mood,state?.activity].filter(x=>typeof x==='string'&&x.trim()).join('，').slice(0,120);
    if(!summary)throw Error('角色生活记录里还没有心情或活动。');
    const draft=descriptionField.value.trim()+'\n近期生活背景（仅供参考，并非当前时刻）：'+summary;
    if(draft.length>1000)throw Error('简介剩余字数不足，请先精简。');
    descriptionField.value=draft;draftTouched=true;
    status.textContent='已加入当前生活快照，仅保存时上传。请检查并删去隐私。';
  });
  document.querySelector('#copyPersona').onclick=()=>{if(qaPilotDescription){descriptionField.value=qaPilotDescription;draftTouched=true;status.textContent='已填入合成测试简介，尚未上传。';return;}const role=currentRole();const text=String(role?.persona||role?.prompt||role?.description||'').trim();if(!text){status.textContent='该角色暂无可带入的本机人设。';return;}descriptionField.value=text.slice(0,1000);draftTouched=true;status.textContent='已带入本机草稿（未上传）。请检查并删去隐私后再确认。';};
  document.querySelector('#consent').addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const queueNow=event.submitter?.value!=='save';
    perform(async () => {
      if (!knownRole()) throw new Error('请先恢复本机角色资料');
      if(data.has('autoDaily')&&!window.MaoRoleLife)throw Error('账号隔离未就绪，请重新登录');
      if(JSON.parse(localStorage.getItem('v21_chat_settings_'+roleId)||'{}').blocked||JSON.parse(localStorage.getItem('chat_blocked_ids')||'[]').map(String).includes(roleId))throw Error('已拉黑的角色不能开启主动联系');
      const description = data.get('description').trim();
      if (!description || description.length>1000 || data.get('start') === data.get('end')) throw new Error('请填写简介和有效时段');
      await enroll();
      const readiness=await api('/api/autonomy/readiness');
      if(readiness.qaPilot===true&&queueNow&&(description!==readiness.qaPilotDescription||data.get('autoDaily')==='on'))throw new Error('单次测试请使用填入测试简介，不上传真实角色资料，也不开启每日问候。');
      if(readiness.qaPilot===true&&queueNow&&!readiness.testPushReady)throw new Error('请先点击开启通知，真实系统通知成功后再安排测试。');
      if ((queueNow||data.get('autoDaily')==='on')&&!readiness.cloudRoleGenerationConfigured) throw new Error('云端免费模型尚未启用；如仅保存简介，请取消每日问候并选择仅保存授权。');
      if (!readiness.globalAutonomyEnabled) throw new Error('请先在设置的云端推送中开启全局主动联系授权；本次未上传简介。');
      const rolePermission=await api(autonomy);
      if(rolePermission.enabled!==true&&(queueNow||data.get('autoDaily')==='on'))throw new Error('该角色的主动联系已关闭，请先在设置中单独开启；本次未上传简介。');
      const current = await api(role + '/cloud-context');
      const existingSchedule=await api(role+'/schedule');
      await api(role + '/schedule', 'PUT', {
        timeZone: existingSchedule.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
        schedule: { ...(existingSchedule.schedule||{}), active: [{ start: data.get('start'), end: data.get('end') }] }
      });
      let summarySaved=false;
      try{
        const { version } = await api(role + '/context-version', 'POST', { eventId: nonce() });
        const grants={autoDaily:data.has('autoDaily'),posts:data.has('posts'),comments:data.has('comments')};
        const saved=await api(role+'/cloud-context','PUT',{baseRevision:current.revision,contextVersion:version,description,...grants});
        summarySaved=true;
        window.MaoRoleLife?.remember(roleId,grants.autoDaily?{...grants,revision:saved.revision}:null);
        if(grants.comments)await window.MaoRoleLife.share(roleId);
        if(!queueNow){status.textContent=grants.autoDaily?'后台授权已保存，将按角色作息运行。':'角色云端简介已保存。没有安排立即问候，也没有立即调用模型。';return;}
        const queued = await api(autonomy + '/cloud-contact', 'POST', { contextVersion: version });
        if (!queued.queued) throw new Error('云端未确认排队');
        status.textContent = '问候已排队。你可以关闭网页。';
      }catch(error){throw new Error((summarySaved?'简介已授权，但问候未确认排队。':'作息已保存，简介尚未确认。')+error.message);}
      finally{await refreshConsentState();}
    });
  });
  document.querySelector('#disable').onclick = () => perform(async () => {
    await enroll();
    const { revision } = await api(role + '/cloud-context');
    await api(role + '/cloud-context', 'PUT', { baseRevision: revision, contextVersion: 0, description: '' });
    window.MaoRoleLife?.remember(roleId,null);
    dailyTouched=false;
    status.textContent = '已关闭该角色的云端生成。';
    await refreshConsentState();
  });
  document.querySelector('#subscribe').onclick = () => {
    if(busy)return;
    const action=cloud.enablePush();
    perform(async()=>{await action;status.textContent='已开启该设备的通知。';await refreshConsentState();});
  };
  document.querySelector('#unsubscribe').onclick = () => perform(async () => {
    await cloud.disablePush();
    status.textContent = '已关闭该设备的通知。';
  });
  document.querySelector('#sync').onclick = () => perform(async () => {
    await enroll();
    await refresh();
    status.textContent = '云端消息已同步到正式聊天记录。';
  });
  window.addEventListener('online', requestRefresh);
  // Reconnect can fire before session revalidation unlocks the account
  // gate. Retry the existing sync once authorization is restored; the
  // account check and live() keep revoked or switched sessions out.
  window.addEventListener('mao:account-scope-ready', event => {
    if (event.detail?.accountId === scope.accountId) requestRefresh();
  });
  window.addEventListener('pagehide', () => { receiver?.stop(); receiver=null; });
  perform(async () => {
    // Migrate the old identity only on explicit sync/consent, unless already paired.
    if (cloud._internal.readDevice()){await refreshConsentState();await refresh();}else if(knownRole())render();
  });
}
