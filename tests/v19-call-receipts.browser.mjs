import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const out = process.env.MAO_CALL_OUT;
if (out) await fs.mkdir(out, {recursive:true});
const server = await startPwaBuiltServer();
const browser = await chromium.launch();
async function verify(width) {
  const page = await browser.newPage({viewport:{width,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,120))});
  page.on('dialog',async d=>{console.log('dialog',width,d.message());await d.dismiss()});
  page.setDefaultTimeout(7000);
  await page.route('**/*',r=>r.request().url().startsWith(server.origin+'/')?r.continue():r.abort());
  await page.addInitScript(()=>{
    if(localStorage.getItem('ai_custom_characters'))return;
    localStorage.ai_custom_characters=JSON.stringify([{id:'g-role',name:'测试甲'},{id:'b',name:'测试乙'}]);
    localStorage.phone_groups=JSON.stringify([{id:'g1',groupName:'测试群',members:[]}]);
    localStorage['chat_history_g-role']=JSON.stringify([{mid:'before',role:'assistant',text:'原有消息',time:1700000000000}]);
  });
  const start = server.origin+'/chat/v21/r21.html?chat=';
  const history = () => page.evaluate(()=>JSON.parse(localStorage['chat_history_g-role']));
  async function shot(name) {
    await page.waitForTimeout(420);
    if(out) await page.screenshot({path:out+'/'+width+'-'+name+'.png'});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name);
  }
  async function open(i) {
    await page.locator('#plusBtn').tap();
    await page.locator('#matrixGrid [onclick="matrixAction('+i+')"]').tap();
  }
  try {
    await page.goto(start+'g-role');
    await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='g-role');
    await page.locator('#plusBtn').tap();
    await page.locator('#matrixLang').tap();
    await shot('menu');
    await page.locator('#matrixGrid [onclick="matrixAction(5)"]').tap();
    await page.locator('#r11VoiceSeconds').fill('7');
    await page.locator('#r11VoiceText').fill('语音文字测试');
    await shot('voice-message');
    await page.locator('#r11VoiceForm [onclick="b1SendRecord()"]').tap();
    await page.waitForFunction(()=>JSON.parse(localStorage['chat_history_g-role']).length===2);
    const msg=(await history())[1];
    assert.equal(msg.type,'voice');
    assert.equal(msg.duration,7);
    assert.equal(msg.transcript,'语音文字测试');
    let count=2;
    for(const type of ['voice','video']) {
      const label=type==='voice'?'语音通话':'视频通话';
      for(const connected of [false,true]) {
        await open(6);
        const sheet=page.locator('#overlay.active');
        for(const option of ['语音通话','视频通话'])assert.equal(await sheet.getByText(option,{exact:true}).count(),1);
        if(!connected)await shot('choices');
        await sheet.getByText(label,{exact:true}).tap();
        // d30b7d9c moved V19-R21(2) to the dedicated pages and call-shared.js.
        await page.waitForURL(type==='voice'?'**/voice-call.html?**':'**/video-call.html?**');
        await page.waitForFunction(kind=>window.__MAO_CALL_STATE__?.().type===kind,type);
        if(connected)await page.waitForFunction(()=>{
          const call=window.__MAO_CALL_STATE__();
          return call.state==='ONGOING' && Date.now()-call.connectedAt>=1000;
        },null,{timeout:10000});
        const end='#callHangup';
        await shot(type+(connected?'-active':'-ring'));
        const ended=Date.now();
        await page.locator(end).tap();
        await page.waitForURL('**/r21.html?**');
        await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='g-role');
        const rows=await history(),last=rows.at(-1);
        assert.equal(rows.length,++count);
        assert.equal(last.type,'call');
        assert.equal(last.call.type,type);
        assert.equal(last.call.connected,connected);
        assert.ok(last.time>=ended && last.time<=Date.now());
        assert.ok(connected?last.call.duration>=1:last.call.duration===0);
        assert.equal(last.call.text,connected?'通话时长 00:'+String(last.call.duration).padStart(2,'0'):'已取消');
        const receipt=page.locator('#chatStream .demo-right .v9').nth(count-3);
        await receipt.waitFor();
        const expected = connected ? last.call.text.split(' ')[1] : '00:00';
        assert.equal(await receipt.locator('.v9-big').textContent(),expected);
        assert.equal(await receipt.locator('.kind').textContent(),label.slice(0,2));
        assert.equal(await receipt.locator('.state').textContent(),connected?'已挂断':'已取消');
        assert.deepEqual(await receipt.locator('.v9-big').evaluate(el=>{
          const s=getComputedStyle(el);return [s.fontSize,s.letterSpacing,s.color];
        }),['22px','0.2px','rgb(222, 222, 222)']);
        await shot(type+(connected?'-ended':'-cancel'));
        const box=await receipt.boundingBox();
        assert.ok(box.x>width/2);
        assert.ok(box.x>=0 && box.x+box.width<=width+1 && box.y+box.height<=(await page.locator('#messageInput').boundingBox()).y);
        await page.reload();
        await receipt.waitFor();
        assert.equal(await receipt.locator('.v9-big').textContent(),expected);
        assert.deepEqual(await history(),rows);
      }
    }
    const rows=await history();
    assert.equal(rows[0].mid,'before');
    assert.equal(new Set(rows.map(r=>r.mid)).size,count);
    await shot('restored');
    await page.evaluate(()=>{
      localStorage.chat_history_b=JSON.stringify([
        {mid:'left',role:'assistant',type:'call',call:{type:'voice',text:'通话时长 02:34'}},
        {mid:'right',role:'user',type:'call',call:{type:'video',connected:true,duration:65}},
        {mid:'missed',role:'assistant',type:'call',call:{type:'video',connected:false,text:'未接通'}}
      ]);
    });
    await page.goto(start+'b&type=role');
    await page.locator('#chatStream .demo-left .v9').first().waitFor();
    await shot('directions');
    const left=page.locator('#chatStream .demo-left .v9').first();
    assert.equal(await left.locator('.v9-big').textContent(),'02:34');
    assert.equal(await page.locator('.demo-right .v9-big').textContent(),'01:05');
    assert.equal(await page.locator('.demo-left .v9 .state').last().textContent(),'未接通');
    assert.ok((await left.boundingBox()).x < width/2);
    assert.deepEqual(await history(),rows);
    for(const target of ['g1&type=group']){
      await page.goto(start+target);
      await page.waitForFunction(()=>!!window.MaoV21Chat?.current());
      assert.equal(await page.locator('#chatStream .v9').count(),0);
      assert.equal(await page.evaluate(()=>localStorage.getItem('chat_history_g1')),null);
      assert.deepEqual(await history(),rows);
    }
    assert.deepEqual(errors,[]);
    if(out)await fs.writeFile(out+'/'+width+'.json',JSON.stringify({rows,errors},null,2));
    console.log('PASS',width);
  } catch(e) {
    console.error(width,page.url(),errors);
    if(out)await page.screenshot({path:out+'/'+width+'-failure.png'});
    throw e;
  } finally {await page.close()}
}
try {
  const widths=process.argv.length>2?process.argv.slice(2).map(Number):[360,375,390,393,412,430];
  for(let i=0;i<widths.length;i+=2)await Promise.all(widths.slice(i,i+2).map(verify));
} finally {await browser.close();await server.close()}
