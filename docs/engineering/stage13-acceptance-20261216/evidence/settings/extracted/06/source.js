
'use strict';
const PREVIEW_KEY = 'regex-filter-v19-preview';
const DEFAULT_RULES = [
  {id:'r_builtin_codeblock',name:'代码块提取',pattern:'^```(?:json)?\\s*([\\s\\S]*?)\\s*```$',replacement:'$1',enabled:true,builtin:true},
  {id:'r_builtin_jsonwrap',name:'JSON 数组包裹',pattern:'^(\\{[\\s\\S]*\\})$',replacement:'$1',enabled:true,builtin:true},
  {id:'r_builtin_missingcomma',name:'缺少逗号修复',pattern:'\\}\\s*\\{',replacement:'},{',enabled:true,builtin:true},
  {id:'r_builtin_trailingcomma',name:'尾随逗号修复',pattern:',\\s*([\\]\\}])',replacement:'$1',enabled:true,builtin:true},
  {id:'r_builtin_xml',name:'XML 标签提取',pattern:'<output>(.*?)</output>',replacement:'$1',enabled:true,builtin:true},
  {id:'r_builtin_id',name:'ID 格式校验',pattern:'^(\\d{4})$',replacement:'$1',enabled:true,builtin:true},
  {id:'r_builtin_space',name:'去空格',pattern:'\\s+',replacement:'',enabled:false,builtin:true}
];
const $ = (selector,root=document) => root.querySelector(selector);
const $$ = (selector,root=document) => Array.from(root.querySelectorAll(selector));
let rules = loadRules();
let editingId = null;
let pendingDeleteId = null;
let toastTimer = null;
let lastFocus = null;

function cloneDefaults(){return DEFAULT_RULES.map(rule=>({...rule}));}
function loadRules(){
  try{
    const raw = localStorage.getItem(PREVIEW_KEY);
    if(!raw) return cloneDefaults();
    const parsed = JSON.parse(raw);
    if(!Array.isArray(parsed)) return cloneDefaults();
    return parsed.filter(rule=>rule && typeof rule==='object').map((rule,index)=>({
      id:String(rule.id || `preview_${index+1}`),
      name:String(rule.name || '未命名规则'),
      pattern:String(rule.pattern || ''),
      replacement:String(rule.replacement ?? ''),
      enabled:rule.enabled !== false,
      builtin:rule.builtin === true
    }));
  }catch{return cloneDefaults();}
}
function persistRules(){
  try{localStorage.setItem(PREVIEW_KEY,JSON.stringify(rules));return true;}
  catch{return false;}
}
function notify(message){
  const box=$('#toast');box.textContent=message;box.classList.add('show');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.classList.remove('show'),1800);
}
function escapeText(value){return String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));}
function updateCount(){
  const active=rules.filter(rule=>rule.enabled).length;
  $('#ruleCount').textContent=`${String(rules.length).padStart(2,'0')} RULES / ${String(active).padStart(2,'0')} ACTIVE`;
}
function renderRules(){
  const list=$('#ruleList');list.replaceChildren();
  rules.forEach((rule,index)=>{
    const item=document.createElement('article');item.className='rule-item';item.dataset.ruleId=rule.id;
    const head=document.createElement('div');head.className='rule-head';
    const number=document.createElement('span');number.className='rule-index';number.textContent=String(index+1).padStart(2,'0');
    const main=document.createElement('button');main.className='rule-main';main.type='button';main.setAttribute('aria-expanded','false');
    const name=document.createElement('span');name.className='rule-name';name.textContent=rule.name;
    const kind=document.createElement('span');kind.className='rule-kind'+(rule.builtin?'':' custom');kind.textContent=rule.builtin?'BUILT-IN':'CUSTOM RULE';
    main.append(name,kind);
    const toggle=document.createElement('button');toggle.className='rule-toggle'+(rule.enabled?'':' off');toggle.type='button';toggle.textContent=rule.enabled?'[ ON ]':'[ OFF ]';toggle.setAttribute('aria-label',`${rule.name} ${rule.enabled?'停用':'启用'}`);toggle.setAttribute('aria-pressed',String(rule.enabled));
    const expand=document.createElement('button');expand.className='rule-expand';expand.type='button';expand.textContent='[ + ]';expand.setAttribute('aria-label',`查看${rule.name}`);expand.setAttribute('aria-expanded','false');
    head.append(number,main,toggle,expand);
    const detail=document.createElement('div');detail.className='rule-detail';
    const inner=document.createElement('div');inner.className='rule-detail-inner';
    const data=document.createElement('dl');data.className='rule-data';
    const makePair=(label,value,empty=false)=>{
      const dt=document.createElement('dt');dt.textContent=label;
      const dd=document.createElement('dd');dd.textContent=value; if(empty)dd.classList.add('empty-value');
      data.append(dt,dd);
    };
    makePair('PATTERN',`/${rule.pattern}/g`);
    makePair('REPLACE',rule.replacement || '[ DELETE MATCH ]',!rule.replacement);
    const actions=document.createElement('div');actions.className='rule-actions';
    const edit=document.createElement('button');edit.type='button';edit.textContent='[ EDIT ]';
    const remove=document.createElement('button');remove.type='button';remove.textContent='[ DELETE ]';
    actions.append(edit,remove);inner.append(data,actions);detail.append(inner);
    const toggleOpen=()=>{
      const open=!item.classList.contains('open');
      $$('.rule-item.open',list).forEach(other=>{other.classList.remove('open');$('.rule-main',other).setAttribute('aria-expanded','false');$('.rule-expand',other).setAttribute('aria-expanded','false');$('.rule-expand',other).textContent='[ + ]';});
      if(open){item.classList.add('open');main.setAttribute('aria-expanded','true');expand.setAttribute('aria-expanded','true');expand.textContent='[ − ]';}
    };
    main.addEventListener('click',toggleOpen);expand.addEventListener('click',toggleOpen);
    toggle.addEventListener('click',()=>{rule.enabled=!rule.enabled;persistRules();renderRules();});
    edit.addEventListener('click',()=>openEditor(rule.id));
    remove.addEventListener('click',()=>openDeleteConfirm(rule.id));
    item.append(head,detail);list.append(item);
  });
  updateCount();
}
function openOverlay(overlay){
  lastFocus=document.activeElement;overlay.classList.add('open');overlay.setAttribute('aria-hidden','false');
}
function closeOverlay(overlay,focusTarget){
  overlay.classList.remove('open');overlay.setAttribute('aria-hidden','true');
  if(focusTarget)focusTarget.focus({preventScroll:true});
  else if(lastFocus && typeof lastFocus.focus==='function')lastFocus.focus({preventScroll:true});
}
function openEditor(id=null){
  editingId=id;
  const rule=id?rules.find(item=>item.id===id):null;
  $('#editorTitle').textContent=rule?'编辑过滤规则':'新增过滤规则';
  $('#ruleNameInput').value=rule?.name||'';
  $('#rulePatternInput').value=rule?.pattern||'';
  $('#ruleReplacementInput').value=rule?.replacement||'';
  $('#formError').textContent='';
  openOverlay($('#editorOverlay'));
  setTimeout(()=>$('#ruleNameInput').focus({preventScroll:true}),90);
}
function closeEditor(){
  $('#ruleForm').reset();$('#formError').textContent='';
  closeOverlay($('#editorOverlay'));
}
function saveRule(event){
  event.preventDefault();
  const name=$('#ruleNameInput').value.trim();
  const pattern=$('#rulePatternInput').value.trim();
  const replacement=$('#ruleReplacementInput').value;
  if(!name || !pattern){$('#formError').textContent='规则名称和正则表达式不能为空。';return;}
  try{new RegExp(pattern,'g');}catch(error){$('#formError').textContent=`正则表达式不合法：${error.message}`;return;}
  if(editingId){
    const rule=rules.find(item=>item.id===editingId);
    if(rule)Object.assign(rule,{name,pattern,replacement});
  }else{
    rules.push({id:`custom_${Date.now()}`,name,pattern,replacement,enabled:true,builtin:false});
  }
  persistRules();renderRules();closeEditor();notify('RULE SAVED / LOCAL PREVIEW');
}
function openDeleteConfirm(id){
  pendingDeleteId=id;
  const rule=rules.find(item=>item.id===id);
  $('#confirmTitle').textContent='删除这条规则？';
  $('#confirmCopy').textContent=rule?`「${rule.name}」将从当前独立预览规则中移除。正式项目数据不会受到影响。`:'此操作只影响当前独立预览。';
  openOverlay($('#confirmOverlay'));
}
function closeDeleteConfirm(){pendingDeleteId=null;closeOverlay($('#confirmOverlay'));}
function confirmDelete(){
  if(!pendingDeleteId)return;
  rules=rules.filter(rule=>rule.id!==pendingDeleteId);pendingDeleteId=null;
  persistRules();renderRules();closeOverlay($('#confirmOverlay'));notify('RULE DELETED / LOCAL PREVIEW');
}
function runTest(){
  const source=$('#testInput').value;
  if(!source.trim()){notify('请先输入测试文本');$('#testInput').focus({preventScroll:true});return;}
  let output=source;const hits=[];const active=rules.filter(rule=>rule.enabled);
  try{
    active.forEach(rule=>{
      const expression=new RegExp(rule.pattern,'g');
      const count=Array.from(output.matchAll(expression)).length;
      if(count){hits.push(`${rule.name} × ${count}`);output=output.replace(expression,rule.replacement);}
    });
    $('#testStatus').textContent='MATCH TEST COMPLETE';
    $('#resultMeta').textContent=`${hits.length} RULES HIT / ${active.length} ACTIVE`;
    $('#resultOutput').textContent=output || '[ EMPTY RESULT ]';
    $('#resultOutput').classList.remove('pending');
    $('#resultDetail').textContent=hits.length?hits.join('   /   '):'NO MATCH / 原文保持不变';
  }catch(error){
    $('#testStatus').textContent='INVALID RULE';
    $('#resultMeta').textContent='TEST FAILED';
    $('#resultOutput').textContent=error.message;
    $('#resultOutput').classList.remove('pending');
    $('#resultDetail').textContent='请检查已启用规则中的表达式。';
  }
}
function saveAll(){
  if(persistRules())notify('SAVED / LOCAL PREVIEW ONLY');
  else notify('SAVE FAILED / STORAGE UNAVAILABLE');
}

$('#addRuleButton').addEventListener('click',()=>openEditor());
$('#ruleForm').addEventListener('submit',saveRule);
$$('[data-close-editor]').forEach(button=>button.addEventListener('click',closeEditor));
$$('[data-close-confirm]').forEach(button=>button.addEventListener('click',closeDeleteConfirm));
$('#confirmDeleteButton').addEventListener('click',confirmDelete);
$('#runTestButton').addEventListener('click',runTest);
$('#saveRulesButton').addEventListener('click',saveAll);
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
    if($('#confirmOverlay').classList.contains('open'))closeDeleteConfirm();
    else if($('#editorOverlay').classList.contains('open'))closeEditor();
  }
});
renderRules();
