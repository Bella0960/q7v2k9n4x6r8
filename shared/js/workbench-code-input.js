/* One local-only code workflow for the three workbench editors.
 * A complete paste is validated before its draft is changed. Invalid code
 * remains editable; Apply must flush pending input and cannot save stale values.
 */
(function(g){'use strict';
function unwrap(value){
 var source=String(value||'').trim(),re=/\x60\x60\x60(?:css|json|text)?[ \t]*\r?\n([\s\S]*?)\r?\n\x60\x60\x60/gi,match=re.exec(source);
 // AI replies may contain one fenced code block with short explanatory prose.
 // Never guess which of multiple blocks the user intended.
 if(match){if(re.exec(source))throw Error('检测到多段代码，请只粘贴当前区域的一段。');return match[1];}
 return source;
}
function attach(options){
 var field=options.field,timer=0,last=null,valid=true,disposed=false;
 function cancel(){if(timer)clearTimeout(timer);timer=0;}
 function flush(){
  cancel();if(disposed||!options.ready())return false;
  var raw=field.value;
  if(raw===last)return valid;
  last=raw;
  if(!raw.trim()){valid=true;options.status('在此粘贴 AI 返回的代码，自动预览。');return true;}
  try{valid=options.parse(unwrap(raw))===true;}catch(error){valid=false;options.status((error&&error.message||'代码格式有误')+' 原草稿保留。');}
  return valid;
 }
 function input(){cancel();last=null;if(!options.ready())return;options.status('正在检查代码…');timer=setTimeout(flush,180);}
 function show(source,alreadyValid){cancel();field.value=source||'';last=alreadyValid?field.value:null;valid=true;}
 function paste(){
  if(!options.ready())return;
  var lease=options.lease?options.lease():null,prior=field.value;
  function fallback(){if(!options.ready()||(options.lease&&options.lease()!==lease))return;field.focus();field.select();options.status('长按文本框粘贴，粘贴后自动预览。');}
  if(!navigator.clipboard||!navigator.clipboard.readText){fallback();return;}
  navigator.clipboard.readText().then(function(text){
   if(!options.ready()||(options.lease&&options.lease()!==lease)||field.value!==prior)return;
   if(!text.trim()){fallback();return;}
   show(text,false);flush();
  },fallback);
 }
 field.addEventListener('input',input);
 options.paste.addEventListener('click',paste);
 g.addEventListener('pagehide',cancel);
 return {flush:flush,show:show,cancel:cancel,dirty:function(){return field.value.trim()!==''&&(!valid||last!==field.value);}};
}
g.MaoWorkbenchCodeInput=Object.freeze({attach:attach,unwrap:unwrap});
})(window);
