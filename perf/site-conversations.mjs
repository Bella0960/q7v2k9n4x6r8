// A real list tap through to the last message and editable composer, no AI request.
import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from '../tests/helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch();
const rounds=Number(process.env.N||5);
assert.ok(Number.isInteger(rounds)&&rounds>0);
const widths=(process.env.WIDTHS||'390').split(',').map(Number);
const roots=[process.env.BASE,process.env.DIST||'dist'].filter(Boolean);
const sets=new Map();
let failed=false;
async function sample(root,n,type,width,i){
  const server=await startPwaBuiltServer({root});
  const p=await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width,height:844},
    deviceScaleFactor:1,serviceWorkers:'block'});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(9000);
  const id=type==='group'?'G':'A';
  const result={root,release:server.release,version:browser.version(),engine:browser.browserType().name(),width,n,type,i};
  try{
    await p.goto(server.origin+'/index.html');
    await p.evaluate(({id,n})=>{
      const role={id:'A',name:'测试角色',createdAt:1};
      localStorage.ai_custom_characters=JSON.stringify([role]);
      localStorage.phone_groups=JSON.stringify([{id:'G',name:'测试群',groupName:'测试群',type:'group',
        ownerId:'__user',userMembership:'joined',members:[{...role,type:'character'}],settings:{autoTalkEnabled:false}}]);
      localStorage['chat_history_'+id]=JSON.stringify(Array.from({length:n},(_,i)=>({
        mid:'fixture-'+i,role:i%2?'assistant':'user',type:'text',text:'消息编号 '+i,
        time:1700000000000+i*1000,...(id==='G'&&i%2?{senderId:'A',senderName:role.name}:{})
      })));
    },{n,id});
    await p.locator('[data-drag="app_chat"]').tap();
    const row=p.locator('[data-conversation="'+id+'"] .conversation');
    await row.evaluate(el=>el.addEventListener('click',()=>sessionStorage.listTap=Date.now(),{capture:true,once:true}));
    await row.tap();
    await p.waitForFunction(({n,id})=>{
      const input=document.querySelector('#p-chat.active #messageInput');
      return input && input.clientWidth && !input.disabled && window.MaoV21Chat?.current()?.id===id &&
        window.chatLoadedRange?.()?.list.length===n && document.querySelector('#chatStream').textContent.includes('消息编号 '+(n-1));
    },{n,id});
    Object.assign(result,await p.evaluate(async()=>{
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const stream=document.getElementById('chatStream');
      return {open:Date.now()-Number(sessionStorage.listTap),rows:stream.querySelectorAll('[data-archive-message]').length,
        doc:performance.getEntriesByType('navigation')[0].transferSize,
        bytes:performance.getEntriesByType('resource').reduce((n,r)=>n+r.transferSize,0)};
    }));
    assert.equal(result.rows,28);
    const input=p.locator('#messageInput');
    await input.tap();
    const draft='连续中文输入测试';
    await input.evaluate(el=>el.addEventListener('beforeinput',()=>window.startKey=performance.now(),{once:true}));
    for(const char of draft)await p.keyboard.insertText(char);
    const value=await p.evaluate(()=>JSON.parse(sessionStorage.v21_chat_return_state));
    assert.equal(value.draft,draft);
    assert.equal(value.id,id);
    result.burst=await p.evaluate(()=>Math.round(performance.now()-window.startKey));
    assert.ok(Number.isFinite(result.open)&&result.open>0&&Number.isFinite(result.burst));
    assert.deepEqual(errors,[]);
    const key=[root,width,n,type].join('/');
    if(!sets.has(key))sets.set(key,[]);
    sets.get(key).push(result.open);
  }catch(e){
    result.error={message:e.message.slice(0,200),path:new URL(p.url()).pathname,errors};
    console.error(result.error);failed=true;
  }finally{console.log(JSON.stringify(result));await p.close();await server.close();}
}
try{
  for(const width of widths)for(const n of [100,800,1500,3000])for(const type of ['role','group'])
    for(let i=0;i<rounds;i++)for(const root of i%2?[...roots].reverse():roots)await sample(root,n,type,width,i);
  for(const [key,s] of sets){
    const p95=s.sort((a,b)=>a-b)[Math.ceil(.95*s.length)-1];
    if(s.length!==rounds||p95>1000){console.error(key,{p95});failed=true;}
  }
}finally{await browser.close();}
if(failed)process.exitCode=1;
