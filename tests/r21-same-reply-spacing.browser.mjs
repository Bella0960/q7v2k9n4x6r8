import assert from 'node:assert/strict';
import {chromium,webkit, devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
const apple=process.env.ENGINE==='webkit';
const browser=apple?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
try {
  for(const width of apple?[390]:[393,411]){
    const device=devices[apple?'iPhone 13':'Pixel 7'];
    const ctx=await browser.newContext({...device,viewport:{width,height:width===411?818:844},userAgent:apple?device.userAgent:device.userAgent+' OPR/89.0.0.0',serviceWorkers:'block'});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===server.origin?r.continue():r.abort());
    await ctx.addInitScript(()=>{
      if(localStorage.getItem('ai_custom_characters'))return;
      localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'qa-gap',name:'测试角色'}]));
      const t=Date.now()-30000;
      localStorage.setItem('chat_history_qa-gap',JSON.stringify([
        {role:'user',text:'发起新一轮'},
        {role:'assistant',turnId:'t1',text:'同一轮第一条'},
        {role:'assistant',turnId:'t1',text:'同一轮第二条\n保留本来换行'},
        {role:'assistant',turnId:'t2',text:'新一轮，间距照旧'},
        {role:'user',text:'我的回复'},
        {role:'assistant',turnId:'t3',text:'新一轮第三条'},
        {role:'assistant',turnId:'t3',type:'voice',text:'语音',duration:3},
        {role:'user',text:'旧记录'},
        {role:'assistant',text:'可核对的旧一条',mid:'m'+t+'-turn_t1s0_abc123-0',time:t},
        {role:'assistant',text:'可核对的旧二条\n\n原样留空行',mid:'m'+t+'-turn_t1s0_abc123-1',time:t+1},
        {role:'assistant',text:'不可核对的旧条',mid:'m'+t+'-turn_t1s0_abc123-2',time:t+14},
        {role:'assistant',text:'未知来历的旧第一条'},
        {role:'assistant',text:'未知来历的旧第二条'},
        {role:'assistant',text:'轮次不匹配一',mid:'m'+t+'-turn_t1s0_role00-0',time:t},
        {role:'assistant',text:'轮次不匹配二',mid:'m'+t+'-turn_t1s0_role01-1',time:t+1}
      ].map((m,i)=>({type:'text',mid:'q'+i,time:t+i*20,...m}))));
    });
    const page=await ctx.newPage(), errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(server.origin+'/chat/v21/r21.html?chat=qa-gap&name=测试角色&type=role');
    await page.getByText('同一轮第二条',{exact:false}).first().waitFor();
    const read=()=>page.locator('#chatStream').evaluate(stream=>{
      const rows=[...stream.querySelectorAll(':scope > [data-archive-message]')];
      return {gap:parseFloat(getComputedStyle(stream).rowGap),rows:rows.map((e,i)=>({
        text:e.querySelector('.msg-body')?.textContent, marked:e.dataset.sameTextTurn==='1',
        gap:i ? Math.round(e.getBoundingClientRect().top-rows[i-1].getBoundingClientRect().bottom):null,
        lineBreaks:e.querySelectorAll('.msg-body br').length,voice:!!e.querySelector('.voice-note')
      }))};
    });
    const original=await read();
    console.log('R21 message spacing',width,original.gap,original.rows.map(x=>[x.gap,x.marked]));
    const same=original.rows.find(r=>r.text?.startsWith('同一轮第二条'));
    const next=original.rows.find(r=>r.text?.startsWith('新一轮，'));
    assert.equal(same.lineBreaks,1);
    const recover=original.rows.find(r=>r.text?.startsWith('可核对的旧二条'));
    assert.equal(recover.lineBreaks,2);
    assert.equal(recover.gap,process.env.BASELINE?original.gap:original.gap-12);
    assert.equal(recover.marked,!process.env.BASELINE);
    for(const title of ['不可核对的旧条','未知来历的旧第二条','轮次不匹配二']){
      const row=original.rows.find(r=>r.text?.startsWith(title));
      assert.equal(row.marked,false,title);
      assert.equal(row.gap,original.gap,title);
    }
    const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_qa-gap')).find(m=>m.text.startsWith('可核对的旧二条')));
    assert.ok(!stored.turnId,'layout-only recovery must not change stored history');
    assert.equal(next.marked,false);
    assert.equal(next.gap,original.gap,'keep the signed spacing at new turns');
    assert.ok(original.rows.find(r=>r.voice&&!r.marked),'voice stays unchanged');
    if(process.env.BASELINE){
      assert.equal(same.gap,original.gap);
      assert.equal(same.marked,false);
    }else{
      assert.equal(same.gap,original.gap-12,'compact only the split continuation');
      assert.equal(same.marked,true);
      await page.evaluate(()=>{
        const st=window.__MAO_V21_R21_STATE__,list=st.messages[st.contact],i=list.length;
        list.push({from:'them',type:'text',turnId:'tail',text:'追加第一条'},{from:'them',type:'text',turnId:'tail',text:'追加第二条'});
        window.renderChat({from:i});
      });
      const tail=(await read()).rows.slice(-2);
      assert.deepEqual(tail.map(r=>r.marked),[false,true]);
      assert.equal(tail[1].gap,original.gap-12);
      await page.locator('#chatStream').evaluate(stream=>stream.style.setProperty('gap','8px'));
      const customised=await read();
      assert.equal(customised.rows.find(r=>r.marked).gap,8,'explicit chat beauty spacing takes precedence');
    }
    assert.deepEqual(errors,[]);
    await ctx.close();
  }
}finally{await browser.close();await server.close();}
