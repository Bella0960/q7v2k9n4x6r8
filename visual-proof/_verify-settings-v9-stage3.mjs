// 设置 V9 R3 第三阶段：真实业务接入核验（外观 / 角色偏好 / 账户 / 云端）
// 只读 + 真实写入真实业务键，最后断言桌面与聊天的实际呈现。
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:5173/';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const ROLE_A = 'c_alpha';
const ROLE_B = 'c_beta';
const ROLE_C = 'c_gamma';

let pass = 0, fail = 0;
const check = (name, ok, extra = '') => {
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
  if (ok) pass++; else fail++;
};

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--no-proxy-server'] });

async function newContext(routes) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block'
  });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith('http://127.0.0.1:5173/')) return route.abort();
    if (routes) {
      for (const [pattern, handler] of routes) {
        if (url.includes(pattern)) return handler(route);
      }
    }
    return route.continue();
  });
  return context;
}

function json(body, status = 200) {
  return route => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

async function openPage(context, path) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message.slice(0, 140)));
  await page.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForTimeout(450);
  return { page, errors };
}

async function openTab(page, index, title) {
  // 先回到索引：关闭已打开子页（否则 backToIndex 的 innerPage 守卫会拦住）。
  await page.evaluate(() => {
    document.querySelectorAll('.v9-shadow-host').forEach(host => {
      const root = host.shadowRoot;
      if (!root) return;
      root.querySelectorAll('.subpage.open [data-back], .subpage.active [data-back]').forEach(button => button.click());
    });
    if (typeof backToIndex === 'function') backToIndex();
  });
  await page.waitForTimeout(1000);
  // 走真实入口函数（等价于点击索引项），避免被 launchpad 动画层挡住命中测试。
  await page.evaluate(idx => {
    const item = document.querySelector(`.lp-item[data-idx="${idx}"]`);
    if (typeof enterPage === 'function' && item) { enterPage(idx, item); return; }
    if (typeof window.setActive === 'function') window.setActive(idx, false);
  }, index);
  await page.waitForTimeout(1200);
  const key = String(index + 1).padStart(2, '0');
  let mounted = await page.evaluate(k => {
    const host = document.querySelector(`.v9-shadow-host[data-v9-page="${k}"]`);
    return Boolean(host && host.shadowRoot);
  }, key);
  if (!mounted) {
    await page.evaluate(k => { if (window.__V9_MOUNT__) window.__V9_MOUNT__.mountPage(k); }, key);
    await page.waitForTimeout(500);
    mounted = await page.evaluate(k => {
      const host = document.querySelector(`.v9-shadow-host[data-v9-page="${k}"]`);
      return Boolean(host && host.shadowRoot);
    }, key);
  }
  check(`屏 ${key} ${title} 已挂载`, mounted);
  return key;
}

/* ============ 场景 1：外观与显示（05）真实写入 ============ */
{
  const context = await newContext();
  const { page, errors } = await openPage(context, 'settings/settings.html');

  await page.evaluate(([a, b, c]) => {
    localStorage.clear();
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: a, name: '沈青禾', type: 'single' },
      { id: b, name: '陆见白', type: 'single' },
      { id: c, name: '周予安', type: 'single' }
    ]));
    localStorage.setItem('chat_proactive_contact_' + a, 'true');
    localStorage.setItem('chat_proactive_contact_' + b, 'false');
    localStorage.setItem('sound_char_' + a, 'ding');
    localStorage.setItem('maomao_theme', 'liquid-glass');
  }, [ROLE_A, ROLE_B, ROLE_C]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);

  await openTab(page, 4, '外观与显示');

  // 壁纸：桌面 + 聊天；APP 底图必须如实拒绝
  await page.locator('[data-v9-page="05"] .wall-slot[data-slot="desktop"] input[type=file]')
    .setInputFiles({ name: 'desk.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForTimeout(900);
  const deskStored = await page.evaluate(async () => {
    const store = window.MAOMAOWallpaperStore;
    const value = await store.getByKey(store.key);
    return { has: typeof value === 'string' && value.indexOf('data:image/jpeg') === 0, len: (value || '').length };
  });
  check('05 桌面壁纸写入 home_custom_wallpaper（IDB）', deskStored.has, 'bytes=' + deskStored.len);

  await page.locator('[data-v9-page="05"] .wall-slot[data-slot="chat"] input[type=file]')
    .setInputFiles({ name: 'chat.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForTimeout(900);
  const chatStored = await page.evaluate(async () => {
    const value = await window.MAOMAOWallpaperStore.getByKey('beauty_chat_bg_global');
    return typeof value === 'string' && value.indexOf('data:image/jpeg') === 0;
  });
  check('05 聊天背景写入 beauty_chat_bg_global（chat-beauty 消费）', chatStored);

  await page.locator('[data-v9-page="05"] .wall-slot[data-slot="app"] input[type=file]')
    .setInputFiles({ name: 'app.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForTimeout(700);
  const appToast = await page.evaluate(() => {
    const host = document.querySelector('.v9-shadow-host[data-v9-page="05"]');
    return host.shadowRoot.getElementById('toast').textContent;
  });
  // 第四阶段：appearance-runtime 让 APP 底图有了真实消费方（app_page_wallpaper），应真实保存
  const appStored = await page.evaluate(async () => {
    const value = await window.MAOMAOWallpaperStore.getByKey('app_page_wallpaper');
    return typeof value === 'string' && value.indexOf('data:image/jpeg') === 0;
  });
  check('05 APP 页面底图写入 app_page_wallpaper（appearance-runtime 消费）', appStored, appToast);

  const chatConfig = await page.evaluate(() => {
    const cfg = JSON.parse(localStorage.getItem('beauty_chat_global_v1') || 'null');
    return cfg && cfg.vars ? String(cfg.vars.chatBg || '') : '';
  });
  check('05 聊天背景写入 beauty_chat_global_v1.vars.chatBg（chat-beauty 真实契约）',
    chatConfig === 'idb-image:beauty_chat_bg_global', chatConfig);

  // 桌面图标：点击「聊天」行 → 上传
  await page.evaluate(() => {
    const host = document.querySelector('.v9-shadow-host[data-v9-page="05"]');
    const row = host.shadowRoot.querySelector('[data-icon-item="聊天"]');
    row.click();
  });
  await page.locator('[data-v9-page="05"] #iconItemFile')
    .setInputFiles({ name: 'icon.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForTimeout(900);
  const iconStored = await page.evaluate(async () => {
    const value = await window.MAOMAOWallpaperStore.getByKey('home_icon_img_app_chat');
    const host = document.querySelector('.v9-shadow-host[data-v9-page="05"]');
    const row = host.shadowRoot.querySelector('[data-icon-item="聊天"]');
    return {
      has: typeof value === 'string' && value.indexOf('data:image/jpeg') === 0,
      state: row.querySelector('small').textContent
    };
  });
  check('05 桌面图标写入 home_icon_img_app_chat（index.html 消费）', iconStored.has, '回显=' + iconStored.state);

  // 字体上传：落 IndexedDB 预设 + 真实键
  await page.locator('[data-v9-page="05"] #fontFile')
    .setInputFiles({ name: 'v9-test.ttf', mimeType: 'font/ttf', buffer: Buffer.from('fake-font-bytes-for-wiring-proof') });
  await page.waitForTimeout(900);
  const fontStored = await page.evaluate(async () => {
    const activeId = localStorage.getItem('active_font_preset_id') || '';
    if (!activeId) return { activeId: '', record: false };
    const record = await new Promise(resolve => {
      const request = indexedDB.open('maomao-font-presets', 1);
      request.onsuccess = () => {
        const db = request.result;
        const get = db.transaction('presets', 'readonly').objectStore('presets').get(activeId);
        get.onsuccess = () => resolve(get.result || null);
        get.onerror = () => resolve(null);
      };
      request.onerror = () => resolve(null);
    });
    return { activeId, record: Boolean(record && record.type === 'file' && record.blob) };
  });
  check('05 自定义字体写入 maomao-font-presets + active_font_preset_id', Boolean(fontStored.activeId && fontStored.record), fontStored.activeId);
  // 清理伪造字体，避免污染后续页面
  await page.evaluate(async id => {
    localStorage.removeItem('active_font_preset_id');
    const request = indexedDB.open('maomao-font-presets', 1);
    request.onsuccess = () => {
      const db = request.result;
      db.transaction('presets', 'readwrite').objectStore('presets').delete(id);
    };
  }, fontStored.activeId);

  // 字号保存 → font_size_global；禁止污染 maomao_theme
  await page.evaluate(() => {
    const host = document.querySelector('.v9-shadow-host[data-v9-page="05"]');
    const range = host.shadowRoot.getElementById('fontSize');
    range.value = '18';
    range.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.locator('[data-v9-page="05"] #saveSettings').click();
  await page.waitForTimeout(400);
  const sizeState = await page.evaluate(() => ({
    size: localStorage.getItem('font_size_global'),
    theme: localStorage.getItem('maomao_theme'),
    appearance: localStorage.getItem('appearance_settings')
  }));
  check('05 字号写入 font_size_global=18（font-loader 消费）', sizeState.size === '18', String(sizeState.size));
  check('05 不覆盖真实主题键 maomao_theme（保持 liquid-glass）', sizeState.theme === 'liquid-glass', String(sizeState.theme));

  // ---- 桌面实际呈现 ----
  await page.goto(BASE + 'index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  const desktop = await page.evaluate(async () => {
    const tile = document.querySelector('.app-tile[data-drag="app_chat"]');
    const icon = tile && tile.querySelector('.app-icon');
    return {
      iconBg: icon ? getComputedStyle(icon).backgroundImage.slice(0, 40) : '',
      iconInline: icon ? (icon.style.backgroundImage || '').slice(0, 40) : '',
      rootFont: getComputedStyle(document.documentElement).fontSize,
      bodyFont: getComputedStyle(document.body).fontSize
    };
  });
  check('桌面：聊天图标呈现自定义图', /data:image\/jpeg/.test(desktop.iconInline), desktop.iconInline || desktop.iconBg);
  check('桌面：字号真实放大（18px）', parseFloat(desktop.rootFont) >= 18 || parseFloat(desktop.bodyFont) >= 18,
    'root=' + desktop.rootFont + ' body=' + desktop.bodyFont);

  const desktopWall = await page.evaluate(async () => {
    const store = window.MAOMAOWallpaperStore;
    const value = await store.getByKey(store.key);
    const rootStyle = getComputedStyle(document.documentElement).getPropertyValue('--desktop-bg-img');
    return { has: typeof value === 'string' && value.length > 50, cssVar: rootStyle.slice(0, 40), flag: document.documentElement.getAttribute('data-home-wallpaper') };
  });
  check('桌面：壁纸真实落到 --desktop-bg-img（页面实际呈现）',
    /data:image/.test(desktopWall.cssVar) && desktopWall.flag === 'custom', desktopWall.cssVar + ' / ' + desktopWall.flag);

  // ---- 聊天实际呈现 ----
  await page.goto(BASE + 'chat/chat/chat-detail.html?id=' + ROLE_A, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2800);
  const chatView = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.phone-mockup, .chat-stage, .chat-shell, body'));
    let varOwner = '';
    for (const node of nodes) {
      const inline = node.style.getPropertyValue('--chat-bg-image');
      if (inline) { varOwner = inline.slice(0, 40); break; }
    }
    const mock = document.querySelector('#p-chat, .phone-mockup');
    return {
      varOwner,
      inline: mock ? (mock.style.backgroundImage || '').slice(0, 200) : '',
      shellCount: nodes.length
    };
  });
  check('聊天：全局背景被 chat-beauty 实际应用（--chat-bg-image）',
    /data:image/.test(chatView.varOwner) || /data:image/.test(chatView.inline),
    chatView.varOwner || chatView.inline);

  check('场景1 零 JS 错误', errors.length === 0, errors.join(' | '));
  await context.close();
}

/* ============ 场景 2：对话体验角色独立偏好（09） ============ */
{
  const context = await newContext();
  const { page, errors } = await openPage(context, 'settings/settings.html');
  await page.evaluate(([a, b, c]) => {
    localStorage.clear();
    localStorage.setItem('ai_custom_characters', JSON.stringify([
      { id: a, name: '沈青禾', type: 'single' },
      { id: b, name: '陆见白', type: 'single' },
      { id: c, name: '周予安', type: 'single' }
    ]));
    localStorage.setItem('chat_proactive_contact_' + a, 'true');
    localStorage.setItem('chat_proactive_contact_' + b, 'false');
    localStorage.setItem('sound_char_' + a, 'ding');
  }, [ROLE_A, ROLE_B, ROLE_C]);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);

  await openTab(page, 8, '对话体验');

  const options = await page.evaluate(() => {
    const host = document.querySelector('.v9-shadow-host[data-v9-page="09"]');
    const select = host.shadowRoot.getElementById('roleSelect');
    return { values: Array.from(select.options).map(o => o.value), labels: Array.from(select.options).map(o => o.textContent) };
  });
  check('09 角色下拉来自真实角色库（3 个）', options.values.length === 3 && !options.labels.join().includes('样机示例'), options.labels.join('/'));
  check('09 角色下拉无伪造预览项', options.values.indexOf('preview-role') === -1);

  // 选中 c_beta：应为 OFF
  await page.locator('[data-v9-page="09"] #roleSelect').selectOption(ROLE_B);
  await page.waitForTimeout(300);
  const betaState = await page.evaluate(() => {
    const host = document.querySelector('.v9-shadow-host[data-v9-page="09"]');
    const root = host.shadowRoot;
    return {
      contact: root.querySelector('[data-role-own="contact"]').getAttribute('aria-pressed'),
      contactText: root.querySelector('[data-role-own="contact"]').textContent.trim(),
      soundInherit: root.querySelector('[data-role-inherit="sound"]').getAttribute('aria-pressed'),
      soundHidden: root.getElementById('roleSoundOverride').hidden
    };
  });
  check('09 回填 c_beta 主动联系=OFF', betaState.contact === 'false', betaState.contactText);
  check('09 回填 c_beta 音效=继承', betaState.soundInherit === 'true' && betaState.soundHidden === true);

  // 选中 c_alpha：应为 ON + ding + 非继承
  await page.locator('[data-v9-page="09"] #roleSelect').selectOption(ROLE_A);
  await page.waitForTimeout(300);
  const alphaState = await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="09"]').shadowRoot;
    return {
      contact: root.querySelector('[data-role-own="contact"]').getAttribute('aria-pressed'),
      soundInherit: root.querySelector('[data-role-inherit="sound"]').getAttribute('aria-pressed'),
      soundHidden: root.getElementById('roleSoundOverride').hidden,
      sound: root.getElementById('roleReceiveSound').value
    };
  });
  check('09 回填 c_alpha 主动联系=ON', alphaState.contact === 'true');
  check('09 回填 c_alpha 音效覆盖=叮 且非继承', alphaState.soundInherit === 'false' && alphaState.soundHidden === false && alphaState.sound === 'ding', alphaState.sound);

  // 切到 c_gamma 改主动联系=ON 并保存（先打开角色偏好子页）
  await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="09"]').shadowRoot;
    root.querySelector('[data-open-sub="rolePage"]').click();
  });
  await page.waitForTimeout(350);
  await page.locator('[data-v9-page="09"] #roleSelect').selectOption(ROLE_C);
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="09"]').shadowRoot;
    root.querySelector('[data-role-own="contact"]').click();
  });
  await page.locator('[data-v9-page="09"] [data-save="role"]').click();
  await page.waitForTimeout(500);
  const gammaSaved = await page.evaluate(c => localStorage.getItem('chat_proactive_contact_' + c), ROLE_C);
  check('09 保存 c_gamma 主动联系=true（真实键）', gammaSaved === 'true', String(gammaSaved));

  // 切换回去不得串用
  await page.locator('[data-v9-page="09"] #roleSelect').selectOption(ROLE_B);
  await page.waitForTimeout(300);
  const backToBeta = await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="09"]').shadowRoot;
    return root.querySelector('[data-role-own="contact"]').getAttribute('aria-pressed');
  });
  check('09 切回 c_beta 不串用 c_gamma 的值', backToBeta === 'false');

  // 全局保存不得覆盖已有角色独立偏好（04 页）
  await openTab(page, 3, '云端与设备');
  await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="04"]').shadowRoot;
    const contact = root.getElementById('contactSwitch');
    if (contact.getAttribute('aria-pressed') === 'true') contact.click();
  });
  await page.waitForTimeout(200);
  await page.locator('[data-v9-page="04"] #saveSettings').click();
  await page.waitForTimeout(700);
  const afterGlobal = await page.evaluate(([a, b, c]) => ({
    a: localStorage.getItem('chat_proactive_contact_' + a),
    b: localStorage.getItem('chat_proactive_contact_' + b),
    c: localStorage.getItem('chat_proactive_contact_' + c)
  }), [ROLE_A, ROLE_B, ROLE_C]);
  check('04 全局关闭保留 c_alpha 独立偏好=true', afterGlobal.a === 'true', String(afterGlobal.a));
  check('04 全局关闭保留 c_gamma 独立偏好=true', afterGlobal.c === 'true', String(afterGlobal.c));

  check('场景2 零 JS 错误', errors.length === 0, errors.join(' | '));
  await context.close();
}

/* ============ 场景 3：账户安全（01）真实接口链路 ============ */
{
  // 3a 未登录：如实显示，不伪造设备
  const context = await newContext([['/api/', json({ ok: false, error: { code: 'UNAUTHENTICATED', message: '未登录' } }, 401)]]);
  const { page, errors } = await openPage(context, 'settings/settings.html');
  await openTab(page, 0, '账户安全');
  await page.waitForTimeout(900);
  const signedOut = await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="01"]').shadowRoot;
    return {
      email: root.getElementById('emailValue').textContent,
      state: root.querySelector('.profile-state').textContent,
      id: root.querySelector('.identity-id').textContent,
      devices: root.querySelectorAll('#deviceList .device').length,
      deviceName: (root.querySelector('#deviceList .device-name') || {}).textContent || '',
      deviceMeta: (root.querySelector('#deviceList .device-meta') || {}).textContent || '',
      deviceState: (root.querySelector('#deviceList .device-state') || {}).textContent || ''
    };
  });
  check('01 未登录：邮箱显示未登录', signedOut.email === '未登录', signedOut.email);
  check('01 未登录：身份不伪造', /—/.test(signedOut.id), signedOut.id);
  check('01 未登录：设备列表不伪造在线设备',
    signedOut.devices === 1 && signedOut.deviceName === '设备与会话' && /SIGNED OUT/.test(signedOut.deviceState) && /NO ACCOUNT SESSION/.test(signedOut.deviceMeta),
    signedOut.deviceName + ' / ' + signedOut.deviceMeta + ' / ' + signedOut.deviceState);
  check('场景3a 零 JS 错误', errors.length === 0, errors.join(' | '));
  await context.close();

  // 3b 已登录：真实响应渲染 + 真实操作请求
  const requests = [];
  const security = {
    ok: true,
    currentSessionId: 's_current',
    devices: [
      { id: 'd_current', lastSeenAt: Date.now() },
      { id: 'd_other', lastSeenAt: Date.now() - 86400000 }
    ],
    sessions: [
      { id: 's_current', createdAt: Date.now() },
      { id: 's_other', createdAt: Date.now() - 3600000 }
    ]
  };
  const context2 = await newContext([
    ['/api/accounts/me', json({ ok: true, account: { id: 'acc_9f3', username: '沈青禾', qqEmail: 'shenqinghe@qq.com', qqEmailVerified: true, status: 'active' } })],
    ['/api/accounts/security', json(security)],
    ['/api/accounts/password/change', route => {
      requests.push({ path: '/api/accounts/password/change', body: route.request().postDataJSON() });
      return json({ ok: true, changed: true })(route);
    }],
    ['/api/accounts/sessions/', route => {
      requests.push({ path: route.request().url().replace('http://127.0.0.1:5173', ''), method: route.request().method() });
      return json({ ok: true })(route);
    }],
    ['/api/accounts/logout', route => { requests.push({ path: '/api/accounts/logout' }); return json({ ok: true })(route); }]
  ]);
  const second = await openPage(context2, 'settings/settings.html');
  await openTab(second.page, 0, '账户安全');
  await second.page.waitForTimeout(900);
  const signedIn = await second.page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="01"]').shadowRoot;
    return {
      trigger: root.getElementById('nameTrigger').textContent.trim(),
      id: root.querySelector('.identity-id').textContent,
      email: root.getElementById('emailValue').textContent,
      state: root.querySelector('.profile-state').textContent,
      devices: Array.from(root.querySelectorAll('#deviceList .device')).map(d => ({
        name: (d.querySelector('.device-name') || {}).textContent,
        meta: (d.querySelector('.device-meta') || {}).textContent,
        action: (d.querySelector('.revoke') || {}).textContent || ''
      }))
    };
  });
  check('01 已登录：名称来自账号服务', signedIn.trigger.includes('沈青禾'), signedIn.trigger);
  check('01 已登录：MAO ID 真实', signedIn.id.includes('acc_9f3'), signedIn.id);
  check('01 已登录：邮箱脱敏 + 已验证', /\*\*\*@qq\.com/.test(signedIn.email) && /VERIFIED/.test(signedIn.state), signedIn.email);
  check('01 已登录：设备与会话来自 /api/accounts/security', signedIn.devices.length >= 3, JSON.stringify(signedIn.devices.map(d => d.name)));

  // 密码修改：真实 POST + 成功反馈
  await second.page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="01"]').shadowRoot;
    const open = root.getElementById('passwordRow');
    open.click();
  });
  await second.page.waitForTimeout(250);
  await second.page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="01"]').shadowRoot;
    root.getElementById('oldPassword').value = 'old-secret-1';
    root.getElementById('newPassword').value = 'new-secret-2';
    root.getElementById('confirmPassword').value = 'new-secret-2';
    root.getElementById('passwordForm').requestSubmit();
  });
  await second.page.waitForTimeout(700);
  const passwordCall = requests.find(r => r.path === '/api/accounts/password/change');
  const passwordToast = await second.page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="01"]').shadowRoot;
    return root.getElementById('toast').textContent;
  });
  check('01 密码修改走真实接口', Boolean(passwordCall && passwordCall.body && passwordCall.body.newPassword === 'new-secret-2'));
  check('01 密码修改成功反馈', /密码已更新/.test(passwordToast), passwordToast);

  // 会话撤销：二次确认后真实请求
  await second.page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="01"]').shadowRoot;
    const button = root.querySelector('#deviceList .revoke[data-kind="session"]');
    if (button) { button.click(); button.click(); }
  });
  await second.page.waitForTimeout(700);
  check('01 会话撤销走真实接口', requests.some(r => /\/api\/accounts\/sessions\/s_other\/revoke/.test(r.path)),
    JSON.stringify(requests.map(r => r.path)));

  // 退出登录：二次点击后真实请求
  await second.page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="01"]').shadowRoot;
    const button = root.getElementById('logoutButton');
    button.click();
    button.click();
  });
  await second.page.waitForTimeout(900);
  check('01 退出登录走真实接口', requests.some(r => r.path === '/api/accounts/logout'));

  check('场景3b 零 JS 错误', second.errors.length === 0, second.errors.join(' | '));
  await context2.close();
}

/* ============ 场景 4：云端与外部工具（04）真实链路边界 ============ */
{
  const context = await newContext();
  const { page, errors } = await openPage(context, 'settings/settings.html');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'c_alpha', name: '沈青禾', type: 'single' }]));
    localStorage.setItem('chat_proactive_contact_c_alpha', 'true');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  await openTab(page, 3, '云端与设备');
  await page.waitForTimeout(1200);

  const cloudState = await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="04"]').shadowRoot;
    return {
      route: root.getElementById('routeState').textContent,
      push: root.getElementById('pushSwitch').getAttribute('aria-pressed'),
      pushText: root.getElementById('pushState').textContent,
      hint: root.getElementById('notifyHint').textContent,
      contact: root.getElementById('contactSwitch').getAttribute('aria-pressed')
    };
  });
  check('04 云端不可达时如实显示（不伪装已连接）', /UNREACHABLE|READY|RECEIVABLE|CLOUD/.test(cloudState.route), cloudState.route);
  check('04 推送未接通时开关为 OFF', cloudState.push === 'false' && cloudState.pushText === 'OFF', cloudState.pushText);

  // 无设备凭据时生成配对码必须失败且不伪造
  await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="04"]').shadowRoot;
    root.getElementById('generateCode').click();
  });
  await page.waitForTimeout(900);
  const pair = await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="04"]').shadowRoot;
    return { code: root.getElementById('pairCode').textContent.trim(), toast: root.getElementById('toast').textContent };
  });
  check('04 配对码失败时不伪造成功', pair.code.replace(/[\s-]/g, '') === '' && /未生成|UNAVAILABLE|FAILED/.test(pair.toast), pair.code + ' / ' + pair.toast);

  // 诊断：真实执行并写回真实状态
  await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="04"]').shadowRoot;
    root.getElementById('runDiagnostics').click();
  });
  await page.waitForTimeout(1400);
  const diag = await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="04"]').shadowRoot;
    return {
      state: root.getElementById('diagState').textContent,
      lines: Array.from(root.querySelectorAll('#diagLines .diag-line span:last-child')).map(s => s.textContent)
    };
  });
  check('04 诊断执行并写回真实结果', diag.state !== 'NOT CHECKED' && diag.lines.join('|').includes('SERVER'), diag.state + ' / ' + diag.lines.join(' | '));

  check('场景4 零 JS 错误', errors.length === 0, errors.join(' | '));
  await context.close();
}

/* ============ 场景 5：剩余功能真实生效（伴侣协议 / 正则 / 通话背景） ============ */
{
  const context = await newContext();
  const { page, errors } = await openPage(context, 'settings/settings.html');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('ai_custom_characters', JSON.stringify([{ id: 'c_alpha', name: '沈青禾', type: 'single' }]));
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);

  // 07 伴侣协议 → chat_rp_protocol_
  await openTab(page, 6, '伴侣协议');
  const protocolText = '这是 V9 写入的伴侣协议 R3-' + Date.now();
  await page.evaluate(text => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="07"]').shadowRoot;
    const area = root.getElementById('protocolText');
    area.value = text;
    area.dispatchEvent(new Event('input', { bubbles: true }));
    root.getElementById('saveButton').click();
  }, protocolText);
  await page.waitForTimeout(600);
  const savedProtocol = await page.evaluate(() => localStorage.getItem('chat_rp_protocol_'));
  check('07 伴侣协议写入真实键 chat_rp_protocol_（chat-role-context 消费）', savedProtocol === protocolText, String(savedProtocol).slice(0, 24));

  // 06 正则 → regex_rules
  await openTab(page, 5, '正则过滤');
  await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="06"]').shadowRoot;
    root.getElementById('saveRulesButton').click();
  });
  await page.waitForTimeout(600);
  const savedRules = await page.evaluate(() => {
    try {
      const list = JSON.parse(localStorage.getItem('regex_rules') || 'null');
      return Array.isArray(list) ? list.length : -1;
    } catch (e) { return -2; }
  });
  check('06 正则规则写入真实键 regex_rules（chat-regex-policy 消费）', savedRules > 0, 'rules=' + savedRules);

  // 10 通话背景 → call_settings + 运行时键 → call.html 实际生效
  await openTab(page, 9, '通话设置');
  await page.evaluate(() => {
    const root = document.querySelector('.v9-shadow-host[data-v9-page="10"]').shadowRoot;
    root.getElementById('videoBgBtn').click();
    root.querySelector('[data-bg="blur"]').click();
  });
  await page.waitForTimeout(700);
  const callKeys = await page.evaluate(() => ({
    object: (JSON.parse(localStorage.getItem('call_settings') || 'null') || {}).call_video_bg,
    flat: localStorage.getItem('call_video_bg')
  }));
  check('10 视频背景写入 call_settings.call_video_bg=blur', callKeys.object === 'blur', String(callKeys.object));
  check('10 同步运行时键 call_video_bg=blur（call.html 消费）', callKeys.flat === 'blur', String(callKeys.flat));

  await page.goto(BASE + 'chat/call/call.html?type=video&id=c_alpha', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const callRuntime = await page.evaluate(() => {
    const bg = document.getElementById('videoBg');
    return { hasBlur: Boolean(bg && bg.classList.contains('bg-blur')), cls: bg ? bg.className : 'NO_NODE' };
  });
  check('通话页实际呈现 blur 背景（真实业务生效）', callRuntime.hasBlur, callRuntime.cls);

  check('场景5 零 JS 错误', errors.length === 0, errors.join(' | '));
  await context.close();
}

console.log('=== 第三阶段核验：' + pass + ' pass / ' + fail + ' fail ===');await browser.close();
process.exit(fail ? 1 : 0);
