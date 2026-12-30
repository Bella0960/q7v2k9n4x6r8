// Real browser DOM + IndexedDB + fixture API. This is NOT a paid provider or real account test.
import {createRequire} from 'node:module';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,'http://localhost').pathname;
    if(!/^\/second-chapter\/[a-z-]+\.(html|js|css|webp)$/.test(path)){res.writeHead(404).end();return}
    const ext=path.split('.').pop();res.writeHead(200,{'content-type':{html:'text/html',js:'text/javascript',css:'text/css',webp:'image/webp'}[ext]});
    res.end(await readFile(resolve(root,'.'+path)));
  }catch{res.writeHead(500).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/second-chapter/index.html';
try{
  for(const [name,launcher] of [['chromium',chromium],['webkit',webkit]]){
    const browser=await launcher.launch({headless:true});
    try{
      const ctx=await browser.newContext({viewport:{width:390,height:844}});
      await ctx.addInitScript(()=>{
        window.__MAO_ACCOUNT_SCOPE__=Object.freeze({accountId:'MAO-AAAAAAAAAAAA',ready:true,role:'super_admin'});
        window.PhoneStorage={result:{getCharacters:()=>({ok:true,value:[{id:'a',name:'顾言',persona:'守诺',tone:'简短'},{id:'b',name:'陆衡',persona:'理性',tone:'冷静'}]}),getApiProfiles:()=>({ok:true,value:[{id:'story',name:'剧本专用',baseUrl:'https://provider.example/v1',model:'test',apiKey:'fixture-secret'}]})}};
      });
      let paid=0;
      await ctx.route('https://provider.example/v1/chat/completions',async route=>{
        if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-methods':'POST','access-control-allow-headers':'authorization, content-type'}});return}
        paid++;const body=route.request().postDataJSON(),isCast=body.messages[0].content.includes('选角编导');
        const isAutonomous=!isCast&&JSON.parse(body.messages[1].content).trigger==='character-action';
        const payload=isCast?{name:'顾言',identity:'世子',personality:['守诺'],values:['责任'],speech:'简短',nativeHistory:['王府长大'],goals:['保护家人'],location:'scene'}:{dialogue:'你好。',narration:'抬眼。',relationshipDelta:isAutonomous?0:1,memories:[],suggestedObjectiveIds:!isAutonomous&&body.messages[1].content.includes('救援')?['task1']:[]};
        await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','content-type':'application/json'},body:JSON.stringify({choices:[{message:{content:JSON.stringify(payload)}}],usage:{total_tokens:20}})});
      });
      const p=await ctx.newPage();await p.goto(url);assert.equal(await p.locator('#activate').isDisabled(),true);
      async function connect(){
        await p.locator('#activate').click();await p.locator('#studio').waitFor({state:'visible'});await p.locator('#home').waitFor();await p.locator('#shelfNav [data-go=connection]').click();
        await p.locator('#savedProfile').selectOption('story');await p.locator('#connectSaved').click();
        await p.getByText('独立配置已设置。',{exact:true}).waitFor();assert.equal(await p.locator('#key').inputValue(),'');
      }
      await p.goto(url+'?candidate=1');await connect();
      await p.getByRole('button',{name:'创作',exact:true}).click();await p.locator('#campaignTitle').fill('两段人生');
      async function fillWorld(index,genre,role){
        const w=p.locator('.world').nth(index-1);
        for(const [field,value] of Object.entries({title:'世界'+index,genre,scene:'相遇地点',opening:'初见',playerName:'来客',cover:'访客'}))await w.locator('[data-field='+field+']').fill(value);
        await w.locator('[data-field=roleId]').selectOption(role);
        return w;
      }
      const w1=await fillWorld(1,'古代','a');await w1.locator('.beat-editor>summary').click();await w1.locator('.beat-example').click();
      assert.equal(await w1.locator('.beats>details').count(),9);await w1.locator('.beat-editor>summary').click();
      await w1.getByText('世界规则与原定命运').click();await w1.locator('[data-field=plannedEvent]').fill('原定文书失火');await w1.locator('[data-field=eventTick]').fill('3');await w1.getByText('任务设定（可选）').click();await w1.locator('[data-field=quest]').fill('救人');await w1.locator('[data-field=hint]').fill('救援');
      await w1.getByRole('button',{name:'AI 身份转译'}).click();await w1.locator('.cast-editor').waitFor({state:'visible'});await w1.getByRole('button',{name:'确认此世界选角'}).click();await w1.getByText('已确认',{exact:true}).waitFor();
      await w1.getByText('家世与随身资源',{exact:true}).click();
      await w1.locator('[data-field=funds]').fill('15');await w1.locator('[data-field=unit]').fill('两');
      await w1.locator('.opportunity summary').click();await w1.locator('[data-action=banquet]').click();
      await w1.getByRole('button',{name:'普通人',exact:true}).click();
      assert.equal(await w1.locator('[data-field=cover]').inputValue(),'普通人');
      await w1.locator('[data-action=addActor]').click();
      const second=w1.locator('.casting').nth(1);
      await second.locator('[data-field=roleId]').selectOption('b');
      await second.locator('[data-field=policy]').selectOption('sealed');
      await second.locator('[data-field=memories]').fill('旧朝记忆');
      await second.locator('[data-action=manual]').click();
      for(const [field,value] of Object.entries({name:'陆衡',identity:'大夫',personality:'理性',speech:'冷静'}))await second.locator('[data-field='+field+']').fill(value);
      await second.locator('[data-action=approve]').click();await second.getByText('已确认',{exact:true}).waitFor();
      await w1.locator('[data-field=family]').fill('姑母沈夫人');
      await w1.locator('[data-action=addRelative]').click();
      const relative=w1.locator('.casting').nth(2);
      assert.equal(await relative.locator('[data-field=sponsor]').inputValue(),'姑母沈夫人');
      for(const [key,value] of Object.entries({identity:'主母',personality:'谨慎',speech:'慢条斯理',secret:'家书在柜中'}))await relative.locator('[data-field='+key+']').fill(value);
      await relative.locator('[data-action=approve]').click();await relative.getByText('已确认',{exact:true}).waitFor();
      await p.locator('#addWorld').click();const w2=await fillWorld(2,'科幻','b');await w2.getByRole('button',{name:'手动设定'}).click();
      for(const [field,value] of Object.entries({name:'陆衡',identity:'舰长',personality:'理性',speech:'冷静'}))await w2.locator('[data-field='+field+']').fill(value);
      await w2.getByRole('button',{name:'确认此世界选角'}).click();await w2.getByText('已确认',{exact:true}).waitFor();
      await p.locator('#startStory').click();await p.locator('#play').waitFor({state:'visible'});
      const panel=async name=>p.locator('[data-panel="'+name+'Panel"]').first().click();
      const close=async()=>p.locator('#closeTools').click();
      const send=async input=>{await p.locator('#utterance').fill(input);await p.locator('#send').click();await p.getByText(input,{exact:true}).waitFor();await p.getByText('已保存本轮剧情。',{exact:true}).waitFor()};
      assert.equal(await p.locator('#partner option').count(),3);
      await p.locator('#nextBeat [data-prop="letter"]').waitFor();
      assert.equal(await p.locator('.folio').getAttribute('data-palette'),'snow');
      assert.equal(await p.locator('#nextBeat .decisions').isVisible(),false);
      await panel('aside');await p.locator('#asideText').fill('河畔起雾了。');
      await p.locator('#writeAside').click();await p.locator('#transcript').getByText('河畔起雾了。').waitFor();
      await panel('cast');
      await close();await p.locator('#utterance').fill('私下草稿');
      await panel('cast');await p.locator('#visibility').selectOption('scene');await p.locator('#writeTo').click();
      assert.equal(await p.locator('#utterance').inputValue(),'');
      await panel('cast');await p.locator('#visibility').selectOption('private');await close();
      assert.equal(await p.locator('#utterance').inputValue(),'私下草稿');
      await p.locator('#utterance').fill('');
      await panel('cast');await p.locator('#visibility').selectOption('scene');await close();await send('第一轮');
      await panel('memory');await p.locator('#newMemory summary').click();await p.locator('#memoryAudience').selectOption('actor');await p.locator('#memoryText').fill('相约再见');await p.locator('#pinMemory').click();await p.getByText('关键记忆已固定。',{exact:true}).waitFor();await p.getByText('相约再见',{exact:true}).waitFor();await close();
      await panel('mission');await p.locator('#causalEvents input').fill('已妥善收好文书');await p.getByRole('button',{name:'确认改变原定事件'}).click();await p.getByText('因果状态已保存。',{exact:true}).waitFor();
      await p.locator('[data-log="possessions"]').click();
      assert.ok(await p.locator('#routes button').first().isDisabled());
      p.once('dialog',dialog=>dialog.accept());await p.getByRole('button',{name:'支付 10 两',exact:true}).click();
      await p.getByText('选择已保存。',{exact:true}).waitFor();
      assert.equal(await p.locator('#inventory p').first().textContent(),'5 两');
      await close();await panel('cast');await p.locator('#autonomous').click();await p.getByText('角色自主行动已保存。',{exact:true}).waitFor();await panel('cast');await p.locator('#partner').selectOption('actor-2');await p.locator('#visibility').selectOption('private');await close();await send('私下询问');
      p.once('dialog',dialog=>dialog.accept());await p.locator('#nextBeat .artifact').click();await p.locator('#nextBeat .decisions button').first().click();
      await p.getByText('已记下你的选择。',{exact:true}).waitFor();
      await p.locator('.letterNotes>summary').click();
      await p.locator('.letterNotes').getByText('记作伏笔',{exact:true}).click();
      await p.locator('.letterNotes .proof summary').waitFor();
      await panel('mission');await p.locator('#objectTitle').click();
      await p.locator('#objectList').getByText('查看伏笔',{exact:true}).click();
      await p.locator('#memoryList .proof').waitFor({state:'attached'});await close();
      await panel('cast');await p.locator('#findSeen').fill('私下询问');
      await p.locator('#seenLines').getByText('私下追问',{exact:true}).click();
      assert.match(await p.locator('#utterance').inputValue(),/你好/);assert.equal(await p.locator('#visibility').inputValue(),'private');
      await p.locator('#utterance').fill('');
      await p.locator('#directNow').click();
      await p.locator('#editPlayer > summary').click();
      await p.locator('#livePlayer').getByRole('button',{name:'世家小姐',exact:true}).click();
      await p.locator('#savePlayer').click();await p.getByText('身份已保存，仅当前时间线生效。',{exact:true}).waitFor();
      assert.match(await p.locator('#playerInfo').textContent(),/世家小姐/);
      await p.locator('#sceneNote').fill('夜雨停了');await p.locator('#directChapter').click();await p.getByText('夜雨停了',{exact:true}).waitFor();
      await panel('timeline');await p.locator('#branchHere').click();await p.getByText('已进入新时间线，原线已保留。',{exact:true}).waitFor();
      await panel('timeline');await p.locator('#timeline').selectOption('root');await p.locator('#selectLine').click();
      await p.getByText('已切换时间线。',{exact:true}).waitFor();await panel('mission');
      await p.getByRole('button',{name:'确认任务完成'}).click();await p.locator('#travel').waitFor({state:'visible'});await p.locator('#travel').click();await p.getByText('世界2',{exact:true}).waitFor();await send('第二世界');assert.doesNotMatch(await p.locator('#playerInfo').textContent(),/世家小姐/);
      for(const width of [360,375,390,430,600]){
        await p.setViewportSize({width,height:818});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      }
      await p.locator('#backShelf').click();await p.reload();await connect();await p.getByRole('button',{name:'剧本档案',exact:true}).click();await p.getByRole('button',{name:'继续阅读'}).click();await p.getByText('第二世界',{exact:true}).waitFor();
      await p.locator('#backShelf').click();
      await p.locator('.featuredTitle').click();await p.locator('#volumeInfo h1').waitFor();
      await p.locator('#shelfNav [data-go=people]').click();await p.locator('#castIndex summary').first().waitFor();
      await p.locator('#shelfNav [data-go=lines]').click();await p.locator('#lineIndex .leaf').first().waitFor();
      assert.equal(await p.locator('#lineIndex .leaf').count(),3);
      await p.locator('#shelfNav [data-go=home]').click();await p.locator('#home [data-go=library]').click();
      const downloaded=p.waitForEvent('download');await p.getByRole('button',{name:'备份',exact:true}).click();
      const file=await downloaded;const raw=await readFile(await file.path());
      assert.equal(raw.includes('fixture-secret'),false);
      await p.locator('#backupFile').setInputFiles({name:'story.json',mimeType:'application/json',buffer:raw});
      await p.getByText('已恢复为新副本，原剧本未覆盖。',{exact:true}).waitFor();
      assert.equal(await p.getByRole('button',{name:'继续阅读'}).count(),2);
      // Enter from the book without an active profile, then return directly from settings.
      await p.reload();await p.locator('#activate').click();await p.locator('#menuBook').click();
      await p.locator('#seedList .spine').first().click();
      await p.getByRole('button',{name:'用预设人物入局',exact:true}).click();
      await p.locator('#returnNote').waitFor();
      const widths=async()=>{
        for(const width of [360,390,411,600,768]){
          await p.setViewportSize({width,height:818});
          assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        }
      };
      await p.locator('#useManual').click();await p.locator('#key').fill('fixture-only');await widths();
      await p.locator('#useSaved').click();assert.equal(await p.locator('#key').inputValue(),'');
      await p.locator('#savedProfile').selectOption('story');
      await p.locator('#budget').fill('0');await p.locator('#connectSaved').click();
      assert.ok(await p.locator('#returnStory').isHidden());
      await p.locator('#budget').fill('50000');await p.locator('#connectSaved').click();
      await p.locator('#returnStory').click();await p.locator('#nextBeat .artifact').waitFor();
      assert.match(await p.locator('#usage').textContent(),/50000/);
      await p.reload();await p.locator('#activate').click();
      await p.locator('#shelfNav [data-go=people]').click();
      await p.locator('#castIndex summary').filter({hasText:'苏棠'}).first().click();await widths();
      await p.getByRole('button',{name:'私下和苏棠说话'}).first().click();
      await p.locator('#savedProfile').selectOption('story');await p.locator('#connectSaved').click();
      await p.locator('#returnStory').click();await p.locator('#play').waitFor();
      assert.equal(await p.locator('#whoListens').textContent(),'私下说给 苏棠');
      await p.locator('#backShelf').click();await p.locator('#shelfNav [data-go=lines]').click();
      await p.locator('#lineIndex .leaf').first().waitFor();await widths();
      assert.doesNotMatch(await p.locator('#lineIndex').textContent(),/第 0 回合/);
      assert.equal(paid,5);console.log(name+': candidate UI / casting / two worlds / reload / mobile widths passed');await ctx.close();
    }finally{await browser.close()}
  }
}finally{await new Promise(r=>server.close(r))}
