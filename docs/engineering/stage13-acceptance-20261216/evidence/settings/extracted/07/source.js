
'use strict';
const PREVIEW_KEY='companion-protocol-v19-local-preview';
const DEFAULT_PROTOCOL='你需要遵守用户明确设定的互动规则。\n保持角色设定、长期记忆与世界书的边界，不擅自覆盖角色资料。\n优先保持对话自然、连贯，不重复解释已知信息。\n当上下文不足时，明确区分已知事实与推断。';
const $=id=>document.getElementById(id);
const textarea=$('protocolText');
let toastTimer=null;
let savedValue=loadPreview();
let hasSavedPreview=hasStoredPreview();
let lastSelection={start:textarea.selectionStart,end:textarea.selectionEnd};
function loadPreview(){try{const value=localStorage.getItem(PREVIEW_KEY);return value===null?DEFAULT_PROTOCOL:value}catch{return DEFAULT_PROTOCOL}}
function hasStoredPreview(){try{return localStorage.getItem(PREVIEW_KEY)!==null}catch{return false}}
function notify(message){const box=$('toast');box.textContent=message;box.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.classList.remove('show'),1800)}
function setOverlay(id,open){const box=$(id);box.classList.toggle('open',open);box.setAttribute('aria-hidden',String(!open))}
function updateEditorState(){
  const count=Array.from(textarea.value).length;
  $('charCount').textContent=String(count).padStart(2,'0')+' CHARACTERS';
  const dirty=textarea.value!==savedValue;
  $('editState').textContent=dirty?'UNSAVED CHANGES':(hasSavedPreview?'SAVED COPY':'DEFAULT COPY');
  $('editState').classList.toggle('dirty',dirty);
  $('saveState').textContent=dirty?'EDITING':'LOCAL PREVIEW';
}
function saveProtocol(){
  try{localStorage.setItem(PREVIEW_KEY,textarea.value);savedValue=textarea.value;hasSavedPreview=true;updateEditorState();notify('协议预览已保存')}catch{notify('保存失败：本机存储不可用')}}
function insertVariable(token){
  const start=textarea.selectionStart??lastSelection.start;
  const end=textarea.selectionEnd??lastSelection.end;
  textarea.setRangeText(token,start,end,'end');
  textarea.focus();
  lastSelection={start:textarea.selectionStart,end:textarea.selectionEnd};
  updateEditorState();
}
function resolveVariables(text){
  const values={
    user:'用户',char:'当前角色',persona:'当前角色人设',memory:'已授权长期记忆',time:'当前时间',worldbook:'已授权世界书'
  };
  return String(text).replace(/\{\{(user|char|persona|memory|time|worldbook)\}\}/g,(all,key)=>values[key]);
}
function openPreview(){
  const source=textarea.value;
  if(!source.trim()){notify('请先填写协议内容');textarea.focus();return}
  $('previewOutput').textContent=resolveVariables(source)+'\n\n[主动通话能力]\n当用户表达打电话意图时，在回复末尾加上 [发起语音通话]。\n\n[游戏机制 - 道具赠送]\n可输出 [红包:金额:留言] / [转账:金额:留言] 代码。';
  setOverlay('previewOverlay',true);
}
function closePreview(){setOverlay('previewOverlay',false)}
function closeRestore(){setOverlay('restoreOverlay',false)}
textarea.addEventListener('input',updateEditorState);
textarea.addEventListener('keyup',()=>{lastSelection={start:textarea.selectionStart,end:textarea.selectionEnd}});
textarea.addEventListener('click',()=>{lastSelection={start:textarea.selectionStart,end:textarea.selectionEnd}});
document.querySelectorAll('[data-token]').forEach(button=>button.addEventListener('click',()=>insertVariable(button.dataset.token)));
document.querySelectorAll('[data-close-preview]').forEach(button=>button.addEventListener('click',closePreview));
document.querySelectorAll('[data-close-restore]').forEach(button=>button.addEventListener('click',closeRestore));
$('saveButton').addEventListener('click',saveProtocol);
$('saveFromPreview').addEventListener('click',()=>{saveProtocol();closePreview()});
$('previewButton').addEventListener('click',openPreview);
$('restoreButton').addEventListener('click',()=>setOverlay('restoreOverlay',true));
$('confirmRestore').addEventListener('click',()=>{textarea.value=DEFAULT_PROTOCOL;updateEditorState();closeRestore();notify('默认协议已载入，保存后生效于本预览')});
document.addEventListener('keydown',event=>{if(event.key==='Escape'){closePreview();closeRestore()}});
textarea.value=loadPreview();
savedValue=textarea.value;
hasSavedPreview=hasStoredPreview();
updateEditorState();
