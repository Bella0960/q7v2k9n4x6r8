import assert from 'node:assert/strict';
import {chromium,webkit,devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';

const apple=process.env.ENGINE==='webkit';
const browser=await (apple?webkit:chromium).launch({
  executablePath:apple?process.env.WEBKIT_PATH:process.env.CHROMIUM_PATH,
  proxy:{server:'http://127.0.0.1:1',bypass:'localhost,127.0.0.1'}
});
const server=await startPwaBuiltServer({root:process.env.DIST||'dist'});
try {
  for(const id of ['A','G']){
    const p=await browser.newPage({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},deviceScaleFactor:1,serviceWorkers:'block'});
    p.setDefaultTimeout(10000);
    const errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>document.addEventListener('click',()=>{sessionStorage.iosTap=Date.now()},true));
    const timed=async()=>{await settle();return p.evaluate(()=>Date.now()-Number(sessionStorage.iosTap))};
    await p.goto(server.origin+'/index.html');
    await p.evaluate(id=>{
      const role={id:'A',name:'测试角色',createdAt:1};
      localStorage.ai_custom_characters=JSON.stringify([role]);
      localStorage.phone_groups=JSON.stringify([{id:'G',name:'测试群',groupName:'测试群',type:'group',ownerId:'__user',userMembership:'joined',members:[{...role,type:'character'}],settings:{autoTalkEnabled:false}}]);
      localStorage['chat_history_'+id]=JSON.stringify(Array.from({length:100},(_,i)=>({
        mid:'m'+i,role:i%2?'assistant':'user',type:'text',text:'消息编号 '+i,time:1700000000000+i*1000,
        ...(id==='G'&&i%2?{senderId:'A',senderName:role.name}:{})
      })));
    },id);
    const settle=async()=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    for(const mode of ['cold','warm']){
      await p.locator('[data-drag="app_chat"]').tap();
      const row=p.locator('[data-conversation="'+id+'"] .conversation');
      await row.waitFor();
      const listMs=await timed();
      await row.tap();
      await p.waitForFunction(id=>window.MaoV21Chat?.current()?.id===id&&document.querySelector('#p-chat.active #chatStream')?.textContent.includes('消息编号 99'),id);
      const openMs=await timed();
      const chat=p.locator('#p-chat.active');
      assert.ok(await chat.locator('#messageInput').isEditable());
      assert.equal(await chat.evaluate(el=>getComputedStyle(el).contentVisibility),'visible');
      {
        const hidden=p.locator('#p-offline');
        assert.equal(await hidden.evaluate(e=>getComputedStyle(e).contentVisibility),'hidden');
        assert.ok(await hidden.evaluate(e=>e.clientWidth>0));
      }
      const stream=chat.locator('#chatStream');
      assert.ok(await stream.evaluate(e=>e.textContent.includes('消息编号 99')));
      const before=await stream.evaluate(e=>{e.scrollTop=Math.floor(e.scrollHeight/2);return e.scrollTop});
      if(id==='A'){
        await chat.locator('.chat-head > button').last().tap();
        const settings=p.locator('#p-chatSettings.active');
        await settings.waitFor();
        assert.equal(await settings.evaluate(el=>getComputedStyle(el).contentVisibility),'visible');
        await p.waitForFunction(()=>!document.querySelector('.route-exit,.route-enter'));
        assert.ok(await settings.locator('.nav button').first().isVisible());
        await settings.locator('.nav button').first().tap();
        await chat.waitFor();
        await p.waitForFunction(()=>!document.querySelector('.route-exit,.route-enter'));
        assert.ok(Math.abs(await stream.evaluate(e=>e.scrollTop)-before)<2);
      }
      await chat.locator('.chat-head > button').first().tap();
      await p.locator('.r21-desktop-return').tap();
      await p.locator('[data-drag="app_chat"]').waitFor();
      const backMs=await timed();
      assert.deepEqual(errors,[]);
      console.log(browser.browserType().name(),id,mode,{listMs,openMs,backMs});
    }
    await p.close();
  }
} finally {await browser.close();await server.close()}
