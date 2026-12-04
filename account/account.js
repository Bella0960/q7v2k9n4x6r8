(() => {
  'use strict';

  const panels = ['welcomePanel', 'registerPanel', 'loginPanel', 'invitePanel', 'authorizedPanel', 'blockedPanel'];
  const byId = id => document.getElementById(id);
  let currentAccount = null;
  let busy = false;
  const isKnownQaHost = window.location.hostname === 'preview.mao520.com' ||
    window.location.hostname === 'maomao-aw-qa-20261114.miamor520000.workers.dev';
  let delegatedIdentity = isKnownQaHost;
  let delegatedSignInReady = !isKnownQaHost;
  let statusCheckInFlight = false;

  function syncLoginAvailability() {
    const disabled = busy || (delegatedIdentity && !delegatedSignInReady);
    byId('loginForm')?.querySelectorAll('input, button[type="submit"]').forEach(node => {
      node.disabled = disabled;
    });
  }
  function syncRegistrationAvailability() {
    document.querySelectorAll('[data-panel="registerPanel"]').forEach(node => {
      node.hidden = isKnownQaHost || delegatedIdentity;
    });
  }
  let sendCooldownTimer = null;
  let sendCooldown = 0;

  function setPanel(id) {
    for (const panelId of panels) {
      const panel = byId(panelId);
      if (panel) panel.hidden = panelId !== id;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setError(id, message = '') {
    const node = byId(id);
    if (node) node.textContent = message;
  }

  function setBusy(value) {
    busy = value;
    document.querySelectorAll('form button[type="submit"], [data-panel]').forEach(button => {
      button.disabled = value;
    });
    syncLoginAvailability();
  }

  syncLoginAvailability();
  syncRegistrationAvailability();

  async function api(path, method = 'GET', body = null, accountId = '') {
    const headers = {};
    if (body) headers['content-type'] = 'application/json';
    if (path === '/api/accounts/invites/redeem' && accountId) {
      headers['x-mao-account-context'] = accountId;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(path, {
        method,
        credentials: 'same-origin',
        headers,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal: controller.signal
      });
      const payload = await response.json().catch(() => null);
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new Error('服务返回异常，请稍后再试。');
      }
      if (!response.ok || payload.ok !== true) {
        const error = new Error(payload.error?.message || '请求未成功，请稍后再试。');
        error.code = payload.error?.code || 'REQUEST_FAILED';
        error.status = response.status;
        throw error;
      }
      return payload;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('请求超时，结果尚未确认。请先尝试登录，不要重复创建账号。');
      if (error instanceof TypeError) throw new Error('网络连接失败，请检查网络后重试。');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  // Never use a guessed local identity when the known QA authority is offline.
  async function checkQaIdentityStatus() {
    if (statusCheckInFlight) return;
    statusCheckInFlight = true;
    try {
      const status = await api('/api/admin/bootstrap/status');
      const reportedDelegated = status.identityMode === 'delegated';
      delegatedIdentity = isKnownQaHost || reportedDelegated;
      delegatedSignInReady = !delegatedIdentity || (reportedDelegated &&
        status.signInReady === true && (!isKnownQaHost || status.qaIdentityCore === true));
      syncRegistrationAvailability();
      syncLoginAvailability();
      const subtitle = byId('loginPanel')?.querySelector('.lead');
      if (subtitle && delegatedIdentity) {
        subtitle.textContent = status.qaIdentityCore === true
          ? 'QA 测试版：使用原管理员用户名或永久 ID，以及为 QA 单独设置的密码。不要输入正式版密码。'
          : '请使用原账号登录，不需要重复注册。';
      }
      if (delegatedIdentity && !delegatedSignInReady) {
        setError('loginError', 'QA 身份服务尚未就绪，登录暂时暂停，请勿输入正式版密码。');
      } else if (isKnownQaHost) {
        setError('loginError');
      }
    } catch {
      if (isKnownQaHost || delegatedIdentity) {
        delegatedIdentity = true;
        delegatedSignInReady = false;
        syncRegistrationAvailability();
        syncLoginAvailability();
        setError('loginError', 'QA 身份服务连接失败，登录暂时暂停，请恢复网络后重试。');
      }
    } finally {
      statusCheckInFlight = false;
    }
  }
  if (isKnownQaHost) {
    window.addEventListener('online', () => { void checkQaIdentityStatus(); });
    window.addEventListener('pageshow', () => { void checkQaIdentityStatus(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void checkQaIdentityStatus();
    });
  }

  function presentAccount(account) {
    currentAccount = account || null;
    if (!account) {
      setPanel('welcomePanel');
      return;
    }
    if (account.status === 'disabled' || account.status === 'revoked') {
      setPanel('blockedPanel');
      return;
    }
    if (account.status === 'pending_invite') {
      byId('pendingAccountId').textContent = account.id || '—';
      setPanel('invitePanel');
      return;
    }
    if (account.status === 'active') {
      byId('authorizedAccountId').textContent = account.id || '—';
      setPanel('authorizedPanel');
      window.location.assign('/index.html');
      return;
    }
    setPanel('welcomePanel');
  }

  function startSendCooldown(seconds) {
    if (sendCooldownTimer) clearInterval(sendCooldownTimer);
    sendCooldown = Math.max(1, Number(seconds) || 60);
    const button = byId('sendEmailCodeButton');
    const update = () => {
      if (sendCooldown <= 0) {
        clearInterval(sendCooldownTimer);
        sendCooldownTimer = null;
        button.disabled = false;
        button.textContent = '重新获取';
        return;
      }
      button.disabled = true;
      button.textContent = sendCooldown + ' 秒后重试';
      sendCooldown -= 1;
    };
    update();
    sendCooldownTimer = setInterval(update, 1000);
  }

  document.querySelectorAll('[data-panel]').forEach(button => {
    button.addEventListener('click', () => {
      if (busy || ((isKnownQaHost || delegatedIdentity) && button.dataset.panel === 'registerPanel')) return;
      for (const id of ['registerError', 'loginError', 'inviteError']) {
        if (id !== 'loginError' || !delegatedIdentity || delegatedSignInReady) setError(id);
      }
      setPanel(button.dataset.panel);
    });
  });

  byId('sendEmailCodeButton').addEventListener('click', async () => {
    if (isKnownQaHost || delegatedIdentity || busy || sendCooldown > 0) return;
    setError('registerError');
    setError('emailCodeHint');
    const email = String(byId('registerEmail').value || '').trim();
    if (!/^[^\s@]+@(?:qq\.com|vip\.qq\.com|foxmail\.com)$/i.test(email) || email.length > 254) {
      setError('registerError', '请输入有效的 QQ 邮箱地址。');
      byId('registerEmail').focus();
      return;
    }
    const button = byId('sendEmailCodeButton');
    button.disabled = true;
    button.textContent = '发送中…';
    try {
      const result = await api('/api/accounts/email-verification/send', 'POST', { qqEmail: email });
      setError('emailCodeHint', '如果邮箱地址有效，验证码邮件会很快送达。请检查收件箱。');
      startSendCooldown(result.retryAfter || 60);
    } catch (error) {
      setError('registerError', error.message || '验证码发送失败，请稍后重试。');
      button.disabled = false;
      button.textContent = '获取验证码';
    }
  });

  byId('registerForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (isKnownQaHost || delegatedIdentity) {
      setError('registerError', 'QA 测试版不允许重复注册，请使用原账号登录。');
      return;
    }
    if (busy) return;
    setError('registerError');
    const form = new FormData(event.currentTarget);
    const body = {
      username: String(form.get('username') || '').trim(),
      qqEmail: String(form.get('qqEmail') || '').trim(),
      emailCode: String(form.get('emailCode') || '').trim(),
      password: String(form.get('password') || ''),
      confirmPassword: String(form.get('confirmPassword') || '')
    };
    if (!/^[\p{L}\p{N}_-]{2,24}$/u.test(body.username)) {
      setError('registerError', '用户名需要为 2–24 位字母、数字、下划线或连字符。');
      return;
    }
    if (!/^[^\s@]+@(?:qq\.com|vip\.qq\.com|foxmail\.com)$/i.test(body.qqEmail) || body.qqEmail.length > 254) {
      setError('registerError', '请输入有效的 QQ 邮箱地址。');
      return;
    }
    if (!/^\d{6}$/.test(body.emailCode)) {
      setError('registerError', '请输入邮箱收到的 6 位验证码。');
      return;
    }
    if (body.password.length < 10 || body.password.length > 128) {
      setError('registerError', '密码长度需要为 10–128 位。');
      return;
    }
    if (body.password !== body.confirmPassword) {
      setError('registerError', '两次输入的密码不一致。');
      return;
    }
    const submittedForm = event.currentTarget;
    setBusy(true);
    try {
      const created = await api('/api/accounts/register', 'POST', body);
      submittedForm.reset();
      let login;
      try {
        login = await api('/api/accounts/login', 'POST', {
          identifier: body.username,
          password: body.password
        });
      } catch {
        setPanel('loginPanel');
        setError('loginError', '账号已创建，MAO 永久 ID：' + created.account.id + '。自动登录暂未完成，请使用刚设置的用户名和密码登录。');
        return;
      }
      presentAccount(login.account || created.account);
    } catch (error) {
      if (error.code === 'ACCOUNT_DISABLED') setPanel('blockedPanel');
      else setError('registerError', error.message || '注册未成功，请稍后再试。');
    } finally {
      setBusy(false);
    }
  });

  byId('loginForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (delegatedIdentity && !delegatedSignInReady) {
      setError('loginError', 'QA 身份服务尚未就绪，请勿提交密码。');
      return;
    }
    if (busy) return;
    setError('loginError');
    const form = new FormData(event.currentTarget);
    const identifier = String(form.get('identifier') || '').trim();
    const password = String(form.get('password') || '');
    if (!identifier || !password) {
      setError('loginError', '请输入账号和密码。');
      return;
    }
    const submittedForm = event.currentTarget;
    setBusy(true);
    try {
      const result = await api('/api/accounts/login', 'POST', { identifier, password });
      submittedForm.reset();
      presentAccount(result.account);
    } catch (error) {
      if (error.code === 'ACCOUNT_DISABLED') setPanel('blockedPanel');
      else setError('loginError', error.message || '登录未成功，请检查账号和密码。');
    } finally {
      setBusy(false);
    }
  });

  byId('inviteForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !currentAccount?.id) return;
    setError('inviteError');
    const form = new FormData(event.currentTarget);
    const inviteCode = String(form.get('inviteCode') || '').trim();
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(inviteCode)) {
      setError('inviteError', '请粘贴管理员发放的完整邀请码。');
      return;
    }
    setBusy(true);
    try {
      const result = await api('/api/accounts/invites/redeem', 'POST', { inviteCode }, currentAccount.id);
      presentAccount(result.account);
    } catch (error) {
      if (error.code === 'ACCOUNT_DISABLED') setPanel('blockedPanel');
      else setError('inviteError', error.message || '邀请码验证未成功。');
    } finally {
      setBusy(false);
    }
  });

  byId('copyAccountId').addEventListener('click', async () => {
    const value = byId('pendingAccountId').textContent;
    if (!value || value === '—') return;
    try {
      await navigator.clipboard.writeText(value);
      byId('copyAccountId').textContent = '已复制';
    } catch {
      setError('inviteError', '复制未成功，请长按永久 ID 复制。');
    }
  });

  byId('logoutPending').addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api('/api/accounts/logout', 'POST', {});
      currentAccount = null;
      setPanel('welcomePanel');
    } catch {
      setError('inviteError', '退出未成功，请稍后重试。');
    } finally {
      setBusy(false);
    }
  });

  byId('enterMao').addEventListener('click', () => {
    if (currentAccount?.status === 'active') window.location.assign('/index.html');
  });

  (async function restoreSession() {
    if (new URLSearchParams(window.location.search).get('disabled') === '1') {
      setPanel('blockedPanel');
      return;
    }
    await checkQaIdentityStatus();
    if (delegatedIdentity && !delegatedSignInReady) {
      setPanel('loginPanel');
      return;
    }
    try {
      const result = await api('/api/accounts/me');
      presentAccount(result.account);
    } catch (error) {
      if (error.code === 'ACCOUNT_DISABLED') setPanel('blockedPanel');
      else setPanel(delegatedIdentity ? 'loginPanel' : 'welcomePanel');
    }
  })();
})();
