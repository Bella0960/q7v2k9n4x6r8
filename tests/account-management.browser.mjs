import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {resolve} from 'node:path';

for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try {
    const page=await browser.newPage({viewport:{width:411,height:818},serviceWorkers:'block'});
    page.setDefaultTimeout(7000);
    const calls=[],errors=[];
    let devices=[{id:'d1',label:'测试设备'}],sessions=[{id:'s1',current:true},{id:'s2'},{id:'s3'}];
    let rejectPassword=true;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!=='https://account.invalid')return route.abort();
      const path=url.pathname;
      if(/^\/account\/manage\.(html|css|js)$/.test(path))return route.fulfill({path:resolve('.'+path)});
      if(path==='/account/index.html')return route.fulfill({body:'signed out',contentType:'text/html'});
      const ok=fields=>route.fulfill({json:{ok:true,...fields}});
      if(path==='/api/accounts/me')return ok({account:{id:'MAO-AAAAAAAAAAAA',username:'测试',status:'active'}});
      if(path==='/api/accounts/security')return ok({devices,sessions,currentSessionId:'s1'});
      if(req.method()!=='POST')return route.abort();
      calls.push(path);
      if(path==='/api/accounts/password/change'){
        if(rejectPassword)return route.fulfill({status:401,json:{ok:false,error:{code:'CURRENT_PASSWORD_INVALID',message:'当前密码不正确'}}});
        sessions=sessions.slice(0,1);
        return ok({changed:true,sessionsRevoked:true});
      }
      if(path==='/api/accounts/devices/d1/revoke')devices=[];
      else if(path==='/api/accounts/sessions/s2/revoke')sessions=sessions.filter(x=>x.id!=='s2');
      else if(path==='/api/accounts/sessions/revoke-others')sessions=sessions.slice(0,1);
      else if(path!=='/api/accounts/logout')return route.abort();
      return ok({});
    });
    await page.goto('https://account.invalid/account/manage.html');
    const click=text=>page.getByRole('button',{name:text,exact:true}).first().click();
    await click('移除此设备');
    await page.click('#accountActionCancel');
    assert.equal(calls.length,0);
    for(const label of ['移除此设备','退出此会话','退出其他会话']){
      await click(label);
      await page.click('#accountActionConfirm');
      await page.locator('#accountActionDialog').waitFor({state:'hidden'});
    }
    assert.equal(await page.locator('#sessionsList button').count(),0);
    assert.equal(await page.locator('#sessionsList .current-label').count(),1);
    assert.equal(await page.locator('#devicesList button').count(),0);
    await page.fill('[name=currentPassword]','synthetic-current');
    async function change(value){
      await page.fill('[name=newPassword]',value);
      await page.fill('[name=confirmPassword]',value);
      await click('更新密码');
    }
    await change('123456789');
    assert.match(await page.textContent('#passwordMessage'),/10–128/);
    assert.equal(calls.length,3);
    await change('abcdefghij');
    await page.getByText('当前密码不正确',{exact:true}).waitFor();
    assert.equal(await page.inputValue('[name=newPassword]'),'abcdefghij');
    rejectPassword=false;
    await click('更新密码');
    await page.getByText('密码已更新，其他登录会话已退出。',{exact:true}).waitFor();
    assert.equal(await page.inputValue('[name=currentPassword]'),'');
    await page.click('#logoutButton');
    await page.waitForURL('https://account.invalid/account/index.html');
    assert.deepEqual(calls,['devices/d1/revoke','sessions/s2/revoke','sessions/revoke-others',
      'password/change','password/change','logout'].map(x=>'/api/accounts/'+x));
    assert.deepEqual(errors,[]);
    console.log(engine.name(),'account management UI passed');
  } finally {await browser.close();}
}
