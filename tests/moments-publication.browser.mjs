import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
const origin='http://127.0.0.1:4193';
const vite=spawn(process.execPath,[resolve('node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','4193','--strictPort'],{stdio:'ignore'});
let browser;
let browserPhase = 0;
try {
    for(let i=0;i<120;i++) {
        if(vite.exitCode!==null) throw Error('Vite exited');
        try { if((await fetch(origin+'/index.html')).ok) break; } catch {}
        if(i===119) throw Error('Vite timeout');
        await delay(250);
    }
    browserPhase = 1;
    browser=await chromium.launch({headless:true});
    for(const width of [375,390,430]) {
        browserPhase = width;
        const context=await browser.newContext({viewport:{width,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true,serviceWorkers:'block'});
        await context.addInitScript(()=>{
            if(sessionStorage.getItem('moments-test-seeded')) return;
            sessionStorage.setItem('moments-test-seeded','1');
            if(localStorage.getItem('moments-test-seeded')) return;
            localStorage.setItem('moments-test-seeded','1');
            localStorage.setItem('ai_custom_characters',JSON.stringify([{id:'A',name:'同名',persona:'A persona'},{id:'B',name:'同名',persona:'B persona'}]));
            localStorage.setItem('phone_current_contact','A');
            localStorage.setItem('myProfile',JSON.stringify({nickname:'test',cover:'legacy-profile-cover'}));
            localStorage.setItem('api_settings',JSON.stringify({apiKey:'local-test-only',model:'mock'}));
            localStorage.setItem('maomao_chat_theme_preset','wechat');
            localStorage.setItem('moments',JSON.stringify([{id:'old',authorId:'me',author:'test',content:'旧动态',time:1,likes:0,liked:false,comments:0,commentList:[]}]));
        });
        // No paid or external API request is allowed.
        await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
        const account='MAO-FOUNDER000001';
        await context.route(origin+'/api/accounts/me',route=>route.fulfill({
            json:{ok:true,account:{id:account,role:'super_admin',status:'active'}}
        }));
        // Keep the same synthetic signed-in identity the QA release uses for phone storage.
        await context.route(origin+'/chat/**/*.html*',async route=>{
            const response=await route.fetch();
            const tags='<meta name="mao-account-id" content="'+account+'">'+
                '<meta name="mao-account-role" content="super_admin">'+
                '<script src="/shared/js/mao-account-scope.js"></script>';
            const body=(await response.text()).replace(/<head[^>]*>/i,head=>head+tags);
            return route.fulfill({response,body});
        });
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        // Old entry must land on the signed R21 moments page, not the retired page.
        await page.goto(origin+'/chat/moments/moments.html');
        await page.waitForURL(url=>url.pathname==='/chat/v21/r21.html' && url.searchParams.get('page')==='moments');
        await page.locator('#p-moments.active').waitFor();
        await page.locator('#postList .timeline-item').filter({hasText:'旧动态'}).waitFor();
        browserPhase = width + 1;
        const otherUrls = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 12;
            const dataUrl = canvas.toDataURL('image/png');
            localStorage.setItem('chat_bg_A', dataUrl);
            localStorage.setItem('home_custom_wallpaper', dataUrl);
            return dataUrl;
        });
        // Publish through the real R21 composer; private visibility is persisted with the post.
        await page.locator('#p-moments .rootnav button[onclick="go(\'composeMoment\')"]').click();
        await page.locator('#p-composeMoment.active').waitFor();
        const roleButtons = page.locator('#composeRoleIndex .role-item');
        // 第四轮：发布者改为「本人 + 当前账号正式角色库」（seed 为 A、B 两个角色 + 本人 = 3）。
        assert.equal(await roleButtons.count(), 3, 'signed R21 role strip remains available');
        assert.match(await roleButtons.nth(0).innerText(), /TEST/i, '首发者为本机 myProfile 昵称，不再是样机 UNA');
        assert.doesNotMatch(await roleButtons.allInnerTexts().then(t => t.join(' ')), /UNA|AKI|AMBER/);
        await roleButtons.nth(0).click();
        assert.equal(await roleButtons.nth(0).getAttribute('aria-pressed'), 'true');
        await page.locator('#p-composeMoment [data-choice="visibility"]').click();
        await page.locator('#p-momentVisibility.active').waitFor();
        await page.locator('#visibilityList [onclick="chooseVisibility(1)"]').click();
        await page.locator('#p-momentVisibility header button').last().click();
        await page.locator('#p-composeMoment.active').waitFor();
        assert.match(await page.locator('#p-composeMoment [data-choice="visibility"]').innerText(), /PRIVATE/);
        await page.locator('#postText').fill('新的读书心得\n第二行');
        await page.locator('#postSub').fill('ARCHIVE NOTE');
        const publishedText = '新的读书心得\n第二行';
        await page.locator('#p-composeMoment header button').last().click();
        await page.locator('#p-moments.active').waitFor();
        await page.locator('#postList .timeline-item').filter({hasText:'新的读书心得'}).waitFor();
        await page.waitForFunction(text => {
            const list = JSON.parse(localStorage.getItem('moments') || '[]');
            return list.some(post => post && post.content === text && post.authorId === 'me' && post.visibility === 'private');
        }, publishedText);
        const saved = await page.evaluate(text => {
            const list = JSON.parse(localStorage.getItem('moments') || '[]');
            return list.find(post => post && post.content === text);
        }, publishedText);
        assert.ok(saved.id && saved.id.startsWith('moment_me_'), 'published moment receives a formal id');
        assert.equal(saved.sub, 'ARCHIVE NOTE');
        assert.equal(saved.authorId, 'me');
        assert.equal(saved.visibility, 'private');
        assert.ok(await page.evaluate(() => JSON.parse(localStorage.moments).some(p => p.id === 'old' && p.content === '旧动态')), 'legacy moment must survive publication');
        assert.equal(await page.locator('#postCount').innerText(), '02');
        assert.equal(await page.evaluate(() => localStorage.getItem('phone_current_contact')), 'A');
        assert.deepEqual(await page.evaluate(() => [
            JSON.parse(localStorage.myProfile).cover,
            localStorage.getItem('chat_bg_A'),
            localStorage.getItem('home_custom_wallpaper')
        ]), ['legacy-profile-cover', otherUrls, otherUrls]);
        browserPhase = width + 2;
        await page.reload();
        await page.locator('#p-moments.active').waitFor();
        await page.locator('#postList .timeline-item').filter({hasText:'旧动态'}).waitFor();
        await page.locator('#postList .timeline-item').filter({hasText:'新的读书心得'}).waitFor();
        // Like is persisted through the existing formal runtime and survives reload.
        let postItem = page.locator('#postList .timeline-item').filter({hasText:'新的读书心得'});
        await postItem.locator('.momentbar button').first().click();
        await page.waitForFunction(id => {
            const list = JSON.parse(localStorage.getItem('moments') || '[]');
            const post = list.find(item => item && item.id === id);
            return post && post.liked === true && Number(post.likes) === 1;
        }, saved.id);
        await page.reload();
        await page.locator('#p-moments.active').waitFor();
        postItem = page.locator('#postList .timeline-item').filter({hasText:'新的读书心得'});
        await postItem.locator('.momentbar button').first().waitFor();
        assert.match(await postItem.locator('.momentbar button').first().innerText(), /已赞/);
        assert.ok(await postItem.locator('.momentbar button').first().evaluate(e => e.classList.contains('liked')));
        browserPhase = width + 3;
        // Comment flow writes into the same moment record and remains visible after reload.
        await postItem.locator('[data-fold]').click();
        await postItem.locator('.comment-form input').fill('这是一条真实评论');
        await postItem.locator('.comment-form button.text-action').click();
        await page.waitForFunction(id => {
            const list = JSON.parse(localStorage.getItem('moments') || '[]');
            const post = list.find(item => item && item.id === id);
            const comments = post && Array.isArray(post.commentList) ? post.commentList : [];
            return comments.some(comment => comment && (comment.content === '这是一条真实评论' || comment.text === '这是一条真实评论'));
        }, saved.id);
        await postItem.locator('.comments').filter({hasText:'这是一条真实评论'}).waitFor();
        await page.reload();
        await page.locator('#p-moments.active').waitFor();
        postItem = page.locator('#postList .timeline-item').filter({hasText:'新的读书心得'});
        await postItem.locator('[data-fold]').click();
        await postItem.locator('.comments').filter({hasText:'这是一条真实评论'}).waitFor({state:'visible'});
        assert.ok(await postItem.locator('.momentbar button').first().evaluate(e => e.classList.contains('liked')));
        browserPhase = width + 4;
        // Storage failure must keep the draft and must not fabricate a moment.
        const beforeFailure = await page.evaluate(() => localStorage.getItem('moments'));
        await page.locator('#p-moments .rootnav button[onclick="go(\'composeMoment\')"]').click();
        await page.locator('#p-composeMoment.active').waitFor();
        await page.locator('#postText').fill('配额失败草稿');
        await page.evaluate(() => {
            window.__momentsOriginalSetItem = Storage.prototype.setItem;
            Storage.prototype.setItem = function (key, value) {
                if (key === 'moments') throw new DOMException('quota', 'QuotaExceededError');
                return window.__momentsOriginalSetItem.call(this, key, value);
            };
        });
        await page.locator('#p-composeMoment header button').last().click();
        await page.waitForFunction(() => !document.getElementById('p-composeMoment').classList.contains('draft-failed') && document.querySelector('#p-composeMoment').classList.contains('active'));
        await page.waitForTimeout(150);
        assert.equal(await page.locator('#p-composeMoment').evaluate(e => e.classList.contains('active')), true, 'failed publish stays in composer');
        assert.equal(await page.locator('#postText').inputValue(), '配额失败草稿', 'failed publish keeps the draft');
        assert.equal(await page.evaluate(() => localStorage.getItem('moments')), beforeFailure, 'failed publish leaves stored moments untouched');
        await page.evaluate(() => { Storage.prototype.setItem = window.__momentsOriginalSetItem; });
        browserPhase = width + 5;
        // Leaving with a draft asks before dropping it and must not publish it.
        await page.locator('#p-composeMoment header button').first().click();
        await page.locator('#overlay.active').waitFor();
        await page.locator('#overlay .actions button').first().click();
        await page.locator('#p-moments.active').waitFor();
        assert.equal(await page.locator('#postList .timeline-item').filter({hasText:'配额失败草稿'}).count(), 0);
        assert.ok(await page.evaluate(() => JSON.parse(localStorage.moments).some(p => p.id === 'old' && p.content === '旧动态')));
        assert.deepEqual(errors, []);
        await context.close();
        console.log('PASS Moments publication @ '+width+'px DPR3');
    }
} catch (error) {
    // Numeric phase and fixed category only; never print page content or raw errors to public output.
    const code = error?.name === 'TimeoutError' ? 'timeout' : error?.code === 'ERR_ASSERTION' ? 'assertion' : /Executable doesn't exist|error while loading shared libraries|Host system is missing dependencies/i.test(String(error?.message || '')) ? 'browser-environment' : browserPhase === 0 ? 'local-server' : 'other';
    console.error('SEALED_BROWSER_FAILURE:' + browserPhase + ':' + code);
    throw error;
} finally {
    if(browser) await browser.close();
    vite.kill('SIGTERM');
}
