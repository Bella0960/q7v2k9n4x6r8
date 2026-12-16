
'use strict';
const KEY='external-tools-v19-v2-preview-services';
const $=id=>document.getElementById(id);
let services=readServices(),editingId=null,toastTimer=null;
function readServices(){try{const v=JSON.parse(localStorage.getItem(KEY)||'[]');return Array.isArray(v)?v:[]}catch{return[]}}
function writeServices(){try{localStorage.setItem(KEY,JSON.stringify(services));return true}catch{return false}}
function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function toast(message){const el=$('toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),1800)}
function renderServices(){
 const list=$('serviceList'),empty=$('serviceEmpty');
 empty.hidden=services.length>0;
 list.innerHTML=services.map((s,i)=>`<article class="service-row" data-id="${esc(s.id)}"><button class="service-main" type="button" aria-expanded="false"><span class="row-index">${String(i+1).padStart(2,'0')}</span><span class="row-copy"><span class="row-name">${esc(s.name)}</span><span class="row-sub">${esc(s.url)}</span></span><span class="row-status">待连接</span><span class="row-mark">[ + ]</span></button><div class="row-detail"><div class="detail-pair"><span>认证方式</span><span>${esc(s.authLabel)}</span></div><div class="detail-pair"><span>当前状态</span><span>仅保存配置 / 未建立连接</span></div><div class="detail-actions"><button type="button" data-edit="${esc(s.id)}">[ EDIT ]</button><button type="button" class="danger" data-remove="${esc(s.id)}">[ REMOVE ]</button></div></div></article>`).join('');
}
function openDialog(service){editingId=service?.id||null;$('dialogTitle').textContent=service?'编辑服务配置':'添加服务配置';$('serviceName').value=service?.name||'';$('serviceUrl').value=service?.url||'';$('serviceAuth').value=service?.auth||'none';$('formError').textContent='';$('serviceOverlay').classList.add('open');$('serviceOverlay').setAttribute('aria-hidden','false');setTimeout(()=>$('serviceName').focus(),30)}
function closeDialog(){$('serviceOverlay').classList.remove('open');$('serviceOverlay').setAttribute('aria-hidden','true');editingId=null}
document.querySelectorAll('.view-tab').forEach(tab=>tab.addEventListener('click',()=>{
 document.querySelectorAll('.view-tab').forEach(t=>t.setAttribute('aria-selected',String(t===tab)));
 document.querySelectorAll('.view-panel').forEach(p=>p.classList.toggle('active',p.id===`view-${tab.dataset.view}`));
}));
$('addService').addEventListener('click',()=>openDialog());
$('serviceForm').addEventListener('submit',e=>{
 e.preventDefault();const name=$('serviceName').value.trim(),url=$('serviceUrl').value.trim(),auth=$('serviceAuth').value;
 if(!name){$('formError').textContent='请填写服务名称。';return}
 let parsed;try{parsed=new URL(url)}catch{$('formError').textContent='请输入完整有效的服务地址。';return}
 if(!['https:','http:'].includes(parsed.protocol)||!parsed.hostname){$('formError').textContent='服务地址格式不正确。';return}
 const authLabel={none:'无认证',bearer:'Bearer Token',oauth:'OAuth'}[auth];
 if(editingId){services=services.map(s=>s.id===editingId?{...s,name,url:parsed.href,auth,authLabel}:s)}
 else services.unshift({id:'svc_'+Date.now().toString(36),name,url:parsed.href,auth,authLabel});
 if(!writeServices()){$('formError').textContent='本机预览存储不可用，未保存。';return}
 renderServices();closeDialog();toast('已保存到本机预览，不代表已连接');
});
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',closeDialog));
$('serviceOverlay').addEventListener('click',e=>{if(e.target===$('serviceOverlay'))closeDialog()});
$('serviceList').addEventListener('click',e=>{
 const row=e.target.closest('.service-row');if(!row)return;
 const edit=e.target.closest('[data-edit]'),remove=e.target.closest('[data-remove]');
 if(edit){const item=services.find(s=>s.id===edit.dataset.edit);if(item)openDialog(item);return}
 if(remove){if(!confirm('移除此服务配置？'))return;services=services.filter(s=>s.id!==remove.dataset.remove);writeServices();renderServices();toast('已从本机预览移除');return}
 const head=e.target.closest('.service-main');if(head){const open=row.classList.toggle('open');head.setAttribute('aria-expanded',String(open));head.querySelector('.row-mark').textContent=open?'[ − ]':'[ + ]'}
});
document.querySelectorAll('.plugin-main').forEach(button=>button.addEventListener('click',()=>{
 const row=button.closest('.plugin-row'),open=row.classList.toggle('open');button.setAttribute('aria-expanded',String(open));button.querySelector('.plugin-mark').textContent=open?'[ − ]':'[ + ]';
}));
renderServices();
