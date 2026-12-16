
const $=(s,root=document)=>root.querySelector(s);
const providers={
  openai:{name:'OPENAI',url:'https://api.openai.com/v1',model:'gpt-4.1',key:'xxxx-xxxx-xxxx-xxxx',profile:'01'},
  anthropic:{name:'ANTHROPIC',url:'https://api.anthropic.com/v1',model:'claude-sonnet',key:'xxxx-xxxx-xxxx-xxxx',profile:'02'}
};
let activeProvider='openai',temperature=.7,tokens=4096,pingTimer=null,toastTimer=null;
const toastEl=$('#toast');
function toast(message){toastEl.textContent=message;toastEl.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastEl.classList.remove('show'),1700)}
function openHolo(){const h=$('#holo');h.classList.add('open');h.setAttribute('aria-hidden','false');$('#providerTrigger').setAttribute('aria-expanded','true');$('#holoClose').focus()}
function closeHolo(){const h=$('#holo');h.classList.remove('open');h.setAttribute('aria-hidden','true');$('#providerTrigger').setAttribute('aria-expanded','false');$('#providerTrigger').focus()}
$('#providerTrigger').addEventListener('click',openHolo);
$('#holoClose').addEventListener('click',closeHolo);
$('#holo').addEventListener('click',e=>{if(e.target===$('#holo'))closeHolo()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#holo').classList.contains('open'))closeHolo()});
function selectProvider(id){const p=providers[id];if(!p)return;activeProvider=id;$('#providerName').textContent=p.name;$('#baseUrl').value=p.url;$('#modelName').value=p.model;$('#apiSecret').value=p.key;$('#profileNumber').textContent='/ '+p.profile;document.querySelectorAll('.holo-option').forEach(b=>b.classList.toggle('active',b.dataset.provider===id));$('#pingStatus').textContent='AWAITING TEST';$('#pingStatus').className='ping-status';closeHolo();toast(p.name+' PROFILE SELECTED')}
document.querySelectorAll('.holo-option').forEach(b=>b.addEventListener('click',()=>selectProvider(b.dataset.provider)));
$('#secureToggle').addEventListener('click',()=>{const input=$('#apiSecret');const expose=input.type==='password';input.type=expose?'text':'password';const b=$('#secureToggle');b.textContent=expose?'[ EXPOSED ]':'[ SECURED ]';b.classList.toggle('exposed',expose)});
function setTemperature(value){temperature=Math.max(0,Math.min(1,Math.round(value*100)/100));const pct=temperature*100;$('#temperatureFill').style.width=pct+'%';$('#temperatureThumb').style.left=pct+'%';$('#temperatureValue').textContent=temperature.toFixed(1);$('#temperatureTrack').setAttribute('aria-valuenow',temperature.toFixed(1))}
const track=$('#temperatureTrack');let dragging=false;
function updateFromPointer(e){const r=track.getBoundingClientRect();setTemperature((e.clientX-r.left)/r.width)}
track.addEventListener('pointerdown',e=>{dragging=true;track.setPointerCapture(e.pointerId);updateFromPointer(e)});
track.addEventListener('pointermove',e=>{if(dragging)updateFromPointer(e)});
track.addEventListener('pointerup',()=>{dragging=false});track.addEventListener('pointercancel',()=>{dragging=false});
track.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowDown'){e.preventDefault();setTemperature(temperature-.1)}if(e.key==='ArrowRight'||e.key==='ArrowUp'){e.preventDefault();setTemperature(temperature+.1)}if(e.key==='Home'){e.preventDefault();setTemperature(0)}if(e.key==='End'){e.preventDefault();setTemperature(1)}});
$('#tokenDown').addEventListener('click',()=>{tokens=Math.max(256,tokens-256);$('#tokenValue').textContent=tokens+' TOKENS'});
$('#tokenUp').addEventListener('click',()=>{tokens=Math.min(32768,tokens+256);$('#tokenValue').textContent=tokens+' TOKENS'});
$('#pingButton').addEventListener('click',()=>{clearTimeout(pingTimer);const status=$('#pingStatus');status.className='ping-status routing';status.textContent='ROUTING...';$('#pingButton').textContent='[ TESTING ]';$('#pingButton').disabled=true;pingTimer=setTimeout(()=>{status.className='ping-status connected';status.textContent='CONNECTED / 24ms';$('#pingButton').textContent='[ PING ]';$('#pingButton').disabled=false},1150)});
$('#saveConfig').addEventListener('click',()=>{const url=$('#baseUrl').value.trim();const model=$('#modelName').value.trim();if(!url||!model){toast('COMPLETE REQUIRED FIELDS');return}toast('CONFIG SAVED / LOCAL PREVIEW')});
setTemperature(.7);
