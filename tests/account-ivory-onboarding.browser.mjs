import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, webkit } from 'playwright';

const isWebKit = process.env.ACCOUNT_BROWSER === 'webkit';
const executablePath = isWebKit ? process.env.PLAYWRIGHT_WEBKIT_EXECUTABLE_PATH : process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await (isWebKit ? webkit : chromium).launch({ headless: true, executablePath,
  ...(isWebKit ? {} : { args: ['--no-sandbox'] }) });
const assets = new Map([
  ['/account/index.html', 'text/html'], ['/account/account.css', 'text/css'],
  ['/account/ivory-entry.css', 'text/css'], ['/account/account.js', 'application/javascript'],
  ...['hero', 'ornament', 'leafshadow'].map(name => ['/assets/ivory-mao/' + name + '.webp', 'image/webp']),
]);
const pending = { id: 'MAO-TESTTESTTEST0001', username: 'ivory-tester', role: 'user', status: 'pending_invite' };
const active = { ...pending, status: 'active' };
const password = 'synthetic-local-sample';
const invite = 'exampleSyntheticBoundInvite_000001';
let passed = 0;

async function fixture({ qa, enabled = true, width = 390, failFirstLogin = false, existing = false, admin = false }) {
  const base = qa ? 'https://preview.mao520.com' : 'https://account-fixture.invalid';
  const context = await browser.newContext({ viewport: { width, height: 818 }, hasTouch: true, isMobile: width < 480, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const calls = [];
  const problems = [];
  let staged = existing;
  let session = null;
  let redeemed = existing;
  let loginAttempts = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) {
      problems.push('unexpected network request: ' + url.origin);
      return route.abort();
    }
    const pathname = url.pathname;
    if (assets.has(pathname)) return route.fulfill({
      contentType: assets.get(pathname), body: await readFile(new URL('..' + pathname, import.meta.url)),
    });
    if (pathname === '/favicon.ico') return route.fulfill({ status: 204 });
    if (pathname === '/index.html') {
      if (session?.status !== 'active') problems.push('desktop visited without an active session');
      return route.fulfill({ contentType: 'text/html', body: '<h1>Fixture desktop</h1>' });
    }

    const body = route.request().postDataJSON();
    if (!pathname.startsWith('/api/')) {
      problems.push('unexpected path: ' + pathname);
      return route.fulfill({ status: 404, body: '' });
    }
    calls.push(pathname);
    const success = (json, status = 200) => route.fulfill({ json: { ok: true, ...json }, status });
    const failure = (code, message, status) => route.fulfill({ json: { ok: false, error: { code, message } }, status });
    if (pathname === '/api/admin/bootstrap/status') return success({
      identityMode: qa ? 'delegated' : 'local', qaIdentityCore: qa, signInReady: true,
      initialized: true, qaEnrollmentReady: qa && enabled,
    });
    if (pathname === '/api/accounts/me') return session ? success({ account: session }) : failure('AUTH_REQUIRED', '请登录', 401);
    const enrollment = qa ? '/api/accounts/enrollment' : '/api/accounts';
    if (pathname === enrollment + '/email-verification/send' && body.qqEmail === '123456@qq.com') {
      return success({ sent: true, retryAfter: 60 });
    }
    if (pathname === enrollment + '/register' && body.password === password &&
        (qa ? body.username === '猫' && (body.qqEmail === '' && !Object.hasOwn(body, 'emailCode') ||
          body.qqEmail === '123456@qq.com' && body.emailCode === '123456') : body.emailCode === '123456')) {
      staged = true;
      return success({ account: pending }, 201);
    }
    if (pathname === '/api/accounts/login' && body.password === password && staged) {
      loginAttempts += 1;
      if (failFirstLogin && loginAttempts === 1) return failure('LOGIN_FAILED', '模拟登录失败', 401);
      if (qa && !redeemed) problems.push('QA attempted login before activation');
      session = redeemed ? active : pending;
      return success({ account: session });
    }
    if (pathname === '/api/accounts/enrollment/activate' || pathname === '/api/accounts/invites/redeem') {
      if (qa ? (session || body.identifier !== pending.id || body.password !== password) :
        (session?.id !== pending.id || route.request().headers()['x-mao-account-context'] !== pending.id)) {
        problems.push('wrong identity context during invitation');
        return failure('AUTH_REQUIRED', '账号未确认', 403);
      }
      if (body.inviteCode !== invite) return failure('INVITE_NOT_VALID_FOR_ACCOUNT', '邀请码无效或不属于当前账号', 403);
      redeemed = true;
      if (!qa) session = active;
      return success({ account: active, authorized: true, loginRequired: qa });
    }
    problems.push('unexpected API: ' + pathname);
    return failure('NOT_FOUND', 'fixture route not found', 404);
  });
  await page.goto(base + '/account/index.html' + (admin ? '?admin=1' : ''));
  return { page, context, calls, errors, problems };
}

async function button(page, selector) { await page.locator(selector).click(); }
async function screen(page, id, width) {
  await page.locator('#' + id).waitFor({ state: 'visible' });
  const dims = await page.evaluate(() => {
    const activePanel = document.querySelector('.ivory-entry .panel:not([hidden])');
    return { inner: innerWidth, scroll: document.documentElement.scrollWidth, visible: activePanel.id,
      hero: document.querySelector('.hero-image').naturalWidth };
  });
  assert.equal(dims.visible, id);
  assert.ok(dims.scroll <= width && dims.inner === width, JSON.stringify(dims));
  assert.ok(dims.hero > 0, 'original hero must load locally');
}
async function assertQuietDialogClose(page, selector) {
  const close = page.locator(selector);
  assert.equal(await close.getAttribute('aria-label'), '关闭');
  const styles = await close.evaluate(button => {
    // Check chrome in the resting state; a keyboard focus ring is separate.
    button.blur();
    const css = getComputedStyle(button);
    const box = button.getBoundingClientRect();
    const glyph = button.querySelector('svg');
    const glyphBox = glyph?.getBoundingClientRect();
    return {
      width: box.width, height: box.height, borderWidth: css.borderTopWidth,
      borderColor: css.borderTopColor, background: css.backgroundColor,
      outlineWidth: css.outlineWidth, outlineColor: css.outlineColor, outlineStyle: css.outlineStyle, color: css.color,
      glyphWidth: glyphBox?.width, glyphHeight: glyphBox?.height,
      glyphBox: glyph?.getAttribute('viewBox'), text: button.textContent.trim()
    };
  });
  assert.ok(styles.width >= 44 && styles.height >= 44, JSON.stringify(styles));
  assert.equal(styles.background, 'rgba(0, 0, 0, 0)');
  assert.ok(styles.borderWidth === '0px' || styles.borderColor === 'rgba(0, 0, 0, 0)', JSON.stringify(styles));
  assert.ok(styles.outlineStyle === 'none' || styles.outlineWidth === '0px' || styles.outlineColor === 'rgba(0, 0, 0, 0)', JSON.stringify(styles));
  assert.doesNotMatch(styles.color, /^rgb\(0, (?:0, 238|122, 255)\)$/);
  assert.equal(styles.glyphBox, '0 0 16 16');
  assert.ok(styles.glyphWidth > 0 && styles.glyphWidth <= 16 && styles.glyphHeight > 0 && styles.glyphHeight <= 16);
  assert.equal(styles.text, '');
  await close.click();
}

async function checkFriendlyEntry(page, width) {
  const welcome = page.locator('#welcomePanel');
  assert.doesNotMatch(await welcome.innerText(), /同一入口|独立账号/);
  const register = welcome.locator('[data-panel="registerPanel"]');
  assert.doesNotMatch(await register.innerText(), /[→➜➝➞›»]/);
  assert.equal(await register.locator('.ivory-arrow').count(), 0);

  assert.equal(await welcome.locator('#welcomeCreatorContact').count(), 0);
  assert.doesNotMatch(await welcome.innerText(), /5549576442/);

  await welcome.locator('[data-panel="loginPanel"]').click();
  await screen(page, 'loginPanel', width);
  const login = page.locator('#loginPanel');
  assert.match(await login.innerText(), /测试版。请使用测试账号登录，不要使用正式版密码。/);
  // Hidden owner bootstrap markup can remain in the DOM; normal users never see it.
  assert.doesNotMatch(await login.innerText(), /\bQA\b|原管理员/);
  await login.locator('[data-panel="welcomePanel"]').click();
  await screen(page, 'welcomePanel', width);

  await register.click();
  await screen(page, 'registerPanel', width);
  await page.locator('#registerPanel [data-legal]').click();
  const legal = page.locator('#legalDialog');
  await legal.waitFor({ state: 'visible' });
  const author = legal.locator('.legal-creator');
  assert.match(await author.innerText(), /小红书/);
  assert.match(await author.innerText(), /如果我有两颗心脏/);
  assert.match(await author.innerText(), /\b5549576442\b/);
  assert.match(await legal.innerText(), /专属邀请码/);
  await assertQuietDialogClose(page, '#closeLegal');
  await legal.waitFor({ state: 'hidden' });
  await page.locator('#registerPanel [data-panel="welcomePanel"]').click();
  await screen(page, 'welcomePanel', width);
}

async function register(page, qa = false) {
  await button(page, '#welcomePanel [data-panel="registerPanel"]');
  await page.locator('#registerForm [name="username"]').fill(qa ? '猫' : pending.username);
  if (qa) {
    assert.equal(await page.locator('#registerNameLabel').textContent(), '用户名');
    assert.equal(await page.locator('#registerEmailLabel').textContent(), 'QQ 邮箱（选填）');
    assert.equal(await page.locator('#registerEmail').inputValue(), '');
    assert.equal(await page.locator('#registerEmail').getAttribute('required'), null);
    assert.equal(await page.locator('#registerEmailCode').isVisible(), false);
  } else {
  await page.locator('#registerEmail').fill('123456@qq.com');
  await button(page, '#sendEmailCodeButton');
  await page.locator('#emailCodeHint').filter({ hasText: /已发送|验证码/ }).waitFor();
  assert.equal(await page.locator('#sendEmailCodeButton').isDisabled(), true);
  await page.locator('#registerEmailCode').fill('123456');
  }
  await page.locator('#registerPassword').fill(password);
  await page.locator('#registerConfirmPassword').fill(password);
  await button(page, '#registerForm button[type="submit"]');
}
async function checkFixture(f) {
  assert.deepEqual(f.errors, []);
  assert.deepEqual(f.problems, []);
  await f.context.close();
  passed += 1;
}

try {
  for (const width of [360, 375, 390, 393, 412, 430, 600, 768]) {
    const f = await fixture({ qa: true, width });
    const { page, calls } = f;
    await screen(page, 'welcomePanel', width);
    assert.equal(await page.locator('.footer-divider').textContent(), '');
    assert.equal(await page.locator('.footer-divider svg, .footer-divider img').count(), 0);
    if ([375, 430, 768].includes(width)) await checkFriendlyEntry(page, width);
    await register(page, true);
    assert.ok(!calls.some(path => path.includes('email-verification')));
    await screen(page, 'invitePanel', width);
    assert.equal(await page.locator('#pendingAccountId').textContent(), pending.id);
    if (width === 393) {
      await button(page, '#creatorContactButton');
      const info = page.locator('#creatorContactDialog');
      await info.waitFor({ state: 'visible' });
      assert.match(await info.innerText(), /5549576442/);
      await assertQuietDialogClose(page, '#closeCreatorContact');
    }
    assert.equal(await page.locator('#qaInviteSlot #qaEnrollmentIdentifier').inputValue(), pending.id);
    assert.equal(await page.locator('#inviteForm').isVisible(), false);
    assert.ok(!calls.includes('/api/accounts/login'));
    await page.locator('#qaEnrollmentPassword').fill(password);
    await page.locator('#qaEnrollmentInvite').fill('syntheticWrongInvite000000000000000');
    await button(page, '#qaEnrollmentForm button[type="submit"]');
    await page.locator('#qaEnrollmentStatus').filter({ hasText: '邀请码无效' }).waitFor();
    assert.equal(await page.locator('#qaEnrollmentPassword').inputValue(), '');
    await page.locator('#qaEnrollmentPassword').fill(password);
    await page.locator('#qaEnrollmentInvite').fill(invite);
    await button(page, '#qaEnrollmentForm button[type="submit"]');
    await screen(page, 'loginPanel', width);
    await page.locator('#loginError').filter({ hasText: '邀请码已验证' }).waitFor();
    assert.equal(await page.locator('#loginIdentifier').inputValue(), pending.id);
    await page.locator('#loginPassword').fill(password);
    await button(page, '#loginForm button[type="submit"]');
    await page.getByText('Fixture desktop').waitFor();
    await checkFixture(f);
  }
  {
    const f = await fixture({ qa:true });
    const { page, calls } = f;
    await button(page, '#welcomePanel [data-panel="registerPanel"]');
    await page.locator('#registerName').fill('猫');
    await page.locator('#registerPassword').fill(password);
    await page.locator('#registerConfirmPassword').fill(password);
    await page.locator('#registerEmail').fill('123456@qq.com');
    assert.equal(await page.locator('#registerEmailCode').isVisible(), true);
    await button(page, '#registerForm button[type="submit"]');
    assert.match(await page.locator('#registerError').textContent(), /留空/);
    assert.ok(!calls.includes('/api/accounts/enrollment/register'));
    await button(page, '#sendEmailCodeButton');
    await page.locator('#registerEmailCode').fill('123456');
    await button(page, '#registerForm button[type="submit"]');
    await screen(page, 'invitePanel', 390);
    assert.ok(calls.includes('/api/accounts/enrollment/email-verification/send'));
    await checkFixture(f);
  }
  for (const failFirstLogin of [false, true]) {
    const f = await fixture({ qa: false, failFirstLogin });
    const { page } = f;
    await register(page);
    if (failFirstLogin) {
      await screen(page, 'loginPanel', 390);
      await page.locator('#loginError').filter({ hasText: '无需重新注册' }).waitFor();
      await page.locator('#loginPassword').fill(password);
      await button(page, '#loginForm button[type="submit"]');
    }
    await screen(page, 'invitePanel', 390);
    assert.equal(await page.locator('#qaInviteSlot').isVisible(), false);
    await page.locator('#inviteCode').fill(invite);
    await button(page, '#inviteForm button[type="submit"]');
    await screen(page, 'authorizedPanel', 390);
    await button(page, '#enterMao');
    await page.getByText('Fixture desktop').waitFor();
    await checkFixture(f);
  }
  const existing = await fixture({ qa: true, enabled: true, existing: true, admin: true });
  await screen(existing.page, 'loginPanel', 390);
  await existing.page.locator('#loginIdentifier').fill(pending.username);
  await existing.page.locator('#loginPassword').fill(password);
  await button(existing.page, '#loginForm button[type="submit"]');
  await existing.page.getByText('Fixture desktop').waitFor();
  assert.ok(!existing.calls.some(path => path.includes('/enrollment/')));
  await checkFixture(existing);

  const closed = await fixture({ qa: true, enabled: false });
  await screen(closed.page, 'loginPanel', 390);
  assert.equal(await closed.page.locator('#qaEnrollment').isVisible(), false);
  assert.equal(await closed.page.locator('#loginPanel [data-panel="registerPanel"]').isVisible(), false);
  assert.ok(!closed.calls.some(path => path.includes('/enrollment/')));
  await checkFixture(closed);
  console.log('IVORY_ONBOARDING_BROWSER_PASS ' + passed + ' scenarios');
} finally {
  await browser.close();
}
