import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const engine = process.env.ENGINE === 'webkit' ? 'webkit' : 'chromium';
const profile = await mkdtemp(join(tmpdir(), 'mao-font-regression-'));
const contextOptions = {
    ...devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'],
    serviceWorkers: 'block'
};
// Use regular durable browser storage. WPE ephemeral WebKit refuses Blob
// writes in IDB; that context cannot verify a normal Safari user's recovery.
const context = engine === 'webkit'
    ? await webkit.launchPersistentContext(profile, { ...contextOptions, executablePath:process.env.WEBKIT_PATH })
    : await chromium.launchPersistentContext(profile, {
        ...contextOptions, executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox']
    });
const server = await startPwaBuiltServer({ root: process.env.DIST || 'dist' });
// Synthetic TrueType FontBuilder fixture: letter A is a triangle.
const font={name:'audit-triangle.ttf',mimeType:'font/ttf',buffer:Buffer.from('AAEAAAAKAIAAAwAgT1MvMkUhRJkAAAEoAAAAYGNtYXAADACUAAABkAAAADRnbHlmGN8uDwAAAcwAAAAYaGVhZDBtWb4AAACsAAAANmhoZWEF3gJaAAAA5AAAACRobXR4AyAAAAAAAYgAAAAGbG9jYQAMAAAAAAHEAAAABm1heHAABAAFAAABCAAAACBuYW1lIqFJnQAAAeQAAAE+cG9zdAAoAAAAAAMkAAAAJgABAAAAAQAAMPZpOV8PPPUAAwPoAAAAAOdNixEAAAAA502LEQBkAAACWAK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAK8AGQAZAJYAAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAMAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwK8AZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAAEEAQQMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAACvAAAAGQAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAIAAAAAQABAABAAAAQf//AAAAQf///8AAAQAAAAAAAAAAAAwAAAABAGQAAAJYArwAAgAAMxMTZPr6Arz9RAAAAAoAfgABAAAAAAABAA4AAAABAAAAAAACAAcADgABAAAAAAADABUAFQABAAAAAAAEABYAKgABAAAAAAAGABUAFQADAAEECQABABwAQAADAAEECQACAA4AXAADAAEECQADACoAagADAAEECQAEACwAlAADAAEECQAGACoAakF1ZGl0IFRyaWFuZ2xlUmVndWxhckF1ZGl0VHJpYW5nbGUtUmVndWxhckF1ZGl0IFRyaWFuZ2xlIFJlZ3VsYXIAQQB1AGQAaQB0ACAAVAByAGkAYQBuAGcAbABlAFIAZQBnAHUAbABhAHIAQQB1AGQAaQB0AFQAcgBpAGEAbgBnAGwAZQAtAFIAZQBnAHUAbABhAHIAQQB1AGQAaQB0ACAAVAByAGkAYQBuAGcAbABlACAAUgBlAGcAdQBsAGEAcgAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAACQAAA==','base64')};
const picker = '/settings/settings.html?page=05&sub=font-manager';
const library = '/settings/font-settings.html';
try {
    let account = 'MAO-FONTFIXTURE01';
    await context.route(url => url.origin !== server.origin, route => route.abort());
    await context.route('**/api/accounts/me', route => route.fulfill({
        json: { ok: true, account: { id: account, role: 'user', status: 'active' } }
    }));
    await context.route(url => url.origin === server.origin && url.pathname.startsWith('/settings/') &&
        url.pathname.endsWith('.html'), async route => {
        const response = await route.fetch();
        const accountMarkers = '<meta name="mao-account-id" content="' + account + '">' +
            '<meta name="mao-account-role" content="user">' +
            '<script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>';
        const source = (await response.text()).replace(/<head\b[^>]*>/i, head => head + accountMarkers);
        await route.fulfill({ response, body: source });
    });
    const page = await context.newPage();
    const otherTab = await context.newPage();
    await otherTab.goto(server.origin + '/settings/settings.html', { waitUntil: 'load' });
    assert.equal(await otherTab.evaluate(() => document.documentElement.hasAttribute('data-mao-uploaded-font')), false);
    page.setDefaultTimeout(10000);
    const assertLoaded = async () => {
        await page.waitForFunction(() => document.fonts &&
            Array.from(document.fonts).some(face => face.family.replace(/["']/g, '') === 'MAOMAOUserFont' && face.status === 'loaded'));
        assert.equal(await page.evaluate(() => window.__MAO_ACCOUNT_SCOPE__?.ready), true);
    };
    await page.goto(server.origin + picker, { waitUntil: 'load' });
    const file = page.locator('#fontFile.hidden-file');
    const row = page.locator('#fontFileName');
    await file.waitFor({ state: 'attached' });
    await page.waitForFunction(() => window.__V9_MOUNT__?.mounted.includes('05'));
    await file.setInputFiles(font);
    await page.getByText(/自定义字体已启用/).last().waitFor();
    assert.equal(await row.textContent(), font.name);
    await assertLoaded();
    await page.waitForFunction(() => {
        const section = document.querySelector('[data-mao-uploaded-font] [data-mao-uploaded-font]');
        const label = section?.shadowRoot?.querySelector('label, h2, .row-label');
        return Boolean(label && getComputedStyle(label).fontFamily.includes('MAOMAOUserFont'));
    });
    await otherTab.waitForFunction(() => Array.from(document.fonts).some(face =>
        face.family.replace(/["']/g, '') === 'MAOMAOUserFont' && face.status === 'loaded'));
    await otherTab.close();
    const activeId = await page.evaluate(() => localStorage.getItem('active_font_preset_id'));
    assert.ok(activeId);

    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(name => {
        const find = root => root.getElementById?.('fontFileName')?.textContent === name ||
            Array.from(root.querySelectorAll('*')).some(el => el.shadowRoot && find(el.shadowRoot));
        return find(document);
    }, font.name);
    await assertLoaded();
    const record = await page.evaluate(id => new Promise((resolve, reject) => {
        const req = indexedDB.open('maomao-font-presets', 1);
        req.onsuccess = () => {
            const db = req.result, tx = db.transaction('presets', 'readonly');
            const get = tx.objectStore('presets').get(id);
            get.onsuccess = () => { const r=get.result; resolve([r.fileName, r.bytes instanceof ArrayBuffer ? r.bytes.byteLength : r.blob?.size, db.name, r.binaryStorage, r.mimeType]); };
            get.onerror = () => reject(get.error);
            tx.oncomplete = () => db.close();
        };
        req.onerror = () => reject(req.error);
    }), activeId);
    assert.deepEqual(record, [font.name, font.buffer.length, '__mao_account_v1__' + account + '__maomao-font-presets', 'bytes-v1', 'font/ttf']);

    // R3 reset detaches an uploaded face without deleting its IndexedDB bytes,
    // touching size/color, or donating the previous selection to another account.
    const preview=page.locator('#fontsPage.active');
    const storedBytes=()=>page.evaluate(id=>new Promise((resolve,reject)=>{
        const req=indexedDB.open('maomao-font-presets',1);req.onerror=()=>reject(req.error);
        req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('presets'))req.result.createObjectStore('presets',{keyPath:'id'});};
        req.onsuccess=()=>{
            const db=req.result,tx=db.transaction('presets','readonly'),r=tx.objectStore('presets').get(id);
            r.onsuccess=()=>resolve(r.result && Array.from(new Uint8Array(r.result.bytes)));r.onerror=()=>reject(r.error);tx.oncomplete=()=>db.close();};
    }),activeId);
    await page.evaluate(()=>{localStorage.setItem('font_size_global','17');localStorage.setItem('custom_font_color','#675472');
        localStorage.setItem('custom_font_family','heiti');localStorage.setItem('custom_font_latin','serif');localStorage.setItem('custom_font_weight','500');});
    await preview.locator('#fontRestoreActive').tap();
    assert.deepEqual(await page.evaluate(()=>['active_font_preset_id','custom_font_url','custom_font_family','custom_font_latin','custom_font_weight'].map(k=>localStorage.getItem(k))),[null,null,null,null,null]);
    assert.equal(await page.locator('#maomao-global-custom-font-style').count(),0);
    assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('font_size_global'),localStorage.getItem('custom_font_color')]),['17','#675472']);
    assert.deepEqual(await storedBytes(),Array.from(font.buffer));
    await preview.locator('[data-save-close]').tap();
    assert.equal(await page.evaluate(()=>localStorage.getItem('custom_font_weight')),null);
    // Reload as a second actual account: no last-choice control or access to A's record.
    account='MAO-FONTFIXTURE02';await page.goto(server.origin+picker);
    await page.locator('#fontRestoreActive').waitFor();assert.equal(await page.locator('#fontResumePrevious').isVisible(),false);
    assert.equal(await storedBytes(),undefined);
    account='MAO-FONTFIXTURE01';await page.goto(server.origin+picker);
    await page.locator('#fontResumePrevious').tap();await assertLoaded();
    await page.waitForFunction(id=>localStorage.getItem('active_font_preset_id')===id,activeId);
    assert.deepEqual(await page.evaluate(()=>['custom_font_family','custom_font_latin','custom_font_weight'].map(k=>localStorage.getItem(k))),['heiti','serif','500']);
    assert.deepEqual(await storedBytes(),Array.from(font.buffer));
    await page.reload();await assertLoaded();assert.equal(await row.textContent(),font.name);

    await page.goto(server.origin + library, { waitUntil: 'load' });
    await page.waitForFunction(id => document.getElementById('fontPresetSelect')?.value === id, activeId);
    await assertLoaded();
    assert.equal(await page.locator('#fontFileName').textContent(), font.name);
    await page.locator('#fontFileInput').setInputFiles({ ...font, name: 'audit-legacy.ttf' });
    await page.locator('#fontSchemeName').fill('font library regression');
    await page.locator('#saveFontPresetBtn').click();
    await page.locator('#fontHint').filter({ hasText: '已保存并应用' }).waitFor();
    const libraryId = await page.evaluate(() => localStorage.getItem('active_font_preset_id'));
    assert.ok(libraryId && libraryId !== activeId);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(id => document.getElementById('fontPresetSelect')?.value === id, libraryId);
    assert.equal(await page.locator('#fontFileName').textContent(), 'audit-legacy.ttf');
    await assertLoaded();
    console.log(engine + ': both Settings entries decode real uploaded fonts, preserve local bytes + filename on reload, and notify another same-account tab.');
} finally {
    await context.close();
    await server.close();
    await rm(profile, { recursive: true, force: true });
}
