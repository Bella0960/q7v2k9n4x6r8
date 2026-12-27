(() => {
  'use strict';

  const panels = ['welcomePanel', 'registerPanel', 'loginPanel', 'invitePanel', 'authorizedPanel', 'blockedPanel'];
  const byId = id => document.getElementById(id);
  let currentAccount = null;
  let pendingQaId = null;
  let busy = false;
  const isKnownQaHost = window.location.hostname === 'preview.mao520.com' ||
    window.location.hostname === 'maomao-aw-qa-20261114.miamor520000.workers.dev';
  let delegatedIdentity = isKnownQaHost;
  let delegatedSignInReady = !isKnownQaHost;
  let qaIdentityCore = false;
  let qaEnrollmentReady = false;
  let statusCheckInFlight = false;
  let statusRetryTimer = null;
  let statusRetryFailures = 0;
  let statusEpoch = 0;
  let viewRevision = 0;

  function clearStatusRetry() {
    if (statusRetryTimer !== null) clearTimeout(statusRetryTimer);
    statusRetryTimer = null;
  }
  function scheduleStatusRetry() {
    if (!isKnownQaHost || delegatedSignInReady || statusRetryTimer !== null ||
        document.visibilityState === 'hidden') return;
    const delay = Math.min(30000, 1000 * (2 ** Math.min(statusRetryFailures, 5)));
    statusRetryTimer = setTimeout(() => {
      statusRetryTimer = null;
      void checkQaIdentityStatus();
    }, delay);
  }

  function syncLoginAvailability() {
    const disabled = busy || (delegatedIdentity && !delegatedSignInReady);
    byId('loginForm')?.querySelectorAll('input, button[type="submit"]').forEach(node => {
      node.disabled = disabled;
    });
  }
  function canUseQaEnrollment() {
    return delegatedIdentity && qaIdentityCore && delegatedSignInReady && qaEnrollmentReady;
  }

  function registrationAvailable() {
    return (!isKnownQaHost && !delegatedIdentity) || canUseQaEnrollment();
  }

  function syncRegistrationAvailability() {
    document.querySelectorAll('[data-panel="registerPanel"]').forEach(node => {
      node.hidden = !registrationAvailable();
    });
    const enrollment = byId('qaEnrollment');
    const qa = canUseQaEnrollment();
    if (enrollment) enrollment.hidden = !qa;
    const name = byId('registerName');
    if (name) {
      byId('registerNameLabel').textContent = '用户名';
      name.minLength = qa ? 1 : 2;
      name.placeholder = '设置用户名';
      byId('registerEmailLabel').textContent = qa ? 'QQ 邮箱（选填）' : 'QQ 邮箱';
      byId('registerEmail').required = !qa;
      syncRegistrationEmailVerification();
    }
  }
  function syncRegistrationEmailVerification() {
    const email = byId('registerEmail');
    const code = byId('registerEmailCode');
    const hidden = canUseQaEnrollment() && !email.value.trim();
    code.required = !hidden;
    code.disabled = hidden;
    if (hidden) code.value = '';
    ['registerCodeLabel','registerCodeRow','emailCodeHint'].forEach(id => { byId(id).hidden = hidden; });
  }
  byId('registerEmail')?.addEventListener?.('input', syncRegistrationEmailVerification);
  let sendCooldownTimer = null;
  let sendCooldown = 0;

  function entryPanel() {
    const adminReturn = new URLSearchParams(window.location.search).get('admin') === '1';
    return adminReturn || (delegatedIdentity && !canUseQaEnrollment()) ? 'loginPanel' : 'welcomePanel';
  }

  function syncQaInviteLayout() {
    const details = byId('qaEnrollment');
    const slot = byId('qaInviteSlot');
    const home = byId('qaEnrollmentHome');
    if (pendingQaId) {
      slot.append(details);
      slot.hidden = false;
      details.open = true;
    } else if (details.parentElement === slot) {
      const qaForm = byId('qaEnrollmentForm');
      qaForm.reset();
      setError('qaEnrollmentStatus');
      details.open = false;
      slot.hidden = true;
      home.insertBefore(details, home.firstChild);
    }
    byId('inviteForm').hidden = Boolean(pendingQaId);
    byId('logoutPending').hidden = Boolean(pendingQaId);
    byId('inviteBack').hidden = !pendingQaId;
  }

  function showQaInvitation(account) {
    pendingQaId = account.id;
    byId('pendingAccountId').textContent = account.id;
    byId('copyAccountId').textContent = '复制';
    byId('qaEnrollmentForm').reset();
    byId('qaEnrollmentIdentifier').value = account.id;
    setError('qaEnrollmentStatus');
    setPanel('invitePanel');
  }

  function setPanel(id) {
    viewRevision += 1;
    if (id !== 'invitePanel') pendingQaId = null;
    syncQaInviteLayout();
    for (const panelId of panels) {
      const panel = byId(panelId);
      if (panel) panel.hidden = panelId !== id;
    }
    // Appearance only. All authentication and invitation logic continues below.
    const viewMap = {
      welcomePanel: ['welcome', 'welcome.html', 'PRIVATE SPACE', '给日常留一处属于自己的空间。', 'a place of your own · vol. 01'],
      registerPanel: ['signup', 'create.html', 'NEW BEGINNING', '为自己的小小空间，写下第一行。', ''],
      loginPanel: ['login', 'login.html', 'WELCOME BACK', '属于你的故事，继续从这里开始。', ''],
      invitePanel: ['invite', 'invitation.html', 'PRIVATE INVITATION', '每个小空间，都有一把自己的钥匙。', ''],
      authorizedPanel: ['authorized', 'welcome.html', 'YOUR SPACE', '你的空间已经准备好了。', ''],
      blockedPanel: ['blocked', 'account.html', 'ACCOUNT NOTICE', '当前账号暂时无法进入。', '']
    };
    const visual = viewMap[id] || viewMap.welcomePanel;
    const shell = byId('ivoryApp');
    if (shell) shell.dataset.view = visual[0];
    if (byId('ivoryWindowTitle')) byId('ivoryWindowTitle').textContent = visual[1] + ' — private space';
    if (byId('ivoryKicker')) byId('ivoryKicker').textContent = visual[2];
    if (byId('ivoryHeading')) {
      byId('ivoryHeading').innerHTML = ({
        welcomePanel: '欢迎来到 <span class="latin">MAO</span>',
        registerPanel: '开启新的篇章',
        loginPanel: '欢迎回来',
        invitePanel: '只属于你的邀请',
        authorizedPanel: '欢迎进入 <span class="latin">MAO</span>',
        blockedPanel: '账号状态通知'
      })[id] || '欢迎来到 <span class="latin">MAO</span>';
    }
    if (byId('ivorySubtitle')) byId('ivorySubtitle').textContent = visual[3];
    if (byId('ivoryMeta')) {
      byId('ivoryMeta').textContent = visual[4];
      byId('ivoryMeta').hidden = !visual[4];
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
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
      if (method === 'POST' && (path === '/api/accounts/login' || path === '/api/accounts/logout')) { try { const channel = new BroadcastChannel('mao-session-transition-v1'); channel.postMessage('session-changed'); channel.close(); } catch (_) {} }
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
    const epoch = statusEpoch;
    const link = byId('creatorBootstrapLink');
    try {
      const status = await api('/api/admin/bootstrap/status');
      if (epoch !== statusEpoch || (isKnownQaHost && navigator.onLine === false)) return;
      clearStatusRetry();
      statusRetryFailures = 0;
      const reportedDelegated = status.identityMode === 'delegated';
      delegatedIdentity = isKnownQaHost || reportedDelegated;
      qaIdentityCore = reportedDelegated && status.qaIdentityCore === true;
      qaEnrollmentReady = reportedDelegated && status.qaEnrollmentReady === true;
      delegatedSignInReady = !delegatedIdentity || (reportedDelegated &&
        status.signInReady === true && (!isKnownQaHost || qaIdentityCore));
      const canQaSetup = reportedDelegated && status.qaIdentityCore === true &&
        status.qaSetupAllowed === true && status.bootstrapAllowed === true &&
        status.identityAuthorityConnected === true && status.configured === true &&
        status.initialized === false;
      if (link) {
        link.hidden = !canQaSetup;
        link.textContent = '设置测试账号密码';
      }
      syncRegistrationAvailability();
      syncLoginAvailability();
      const subtitle = byId('loginPanel')?.querySelector('.lead');
      if (subtitle && delegatedIdentity) {
        const isolated = reportedDelegated && status.qaIdentityCore === true;
        subtitle.textContent = isolated
          ? '测试版。请使用测试账号登录，不要使用正式版密码。'
          : '用你原来的 MAO 账号登录，不需要重复注册。';
        subtitle.classList.toggle('qa-login-hint', isolated);
      }
      if (delegatedIdentity && !delegatedSignInReady) {
        setError('loginError', isKnownQaHost && !reportedDelegated
          ? '登录暂时不可用，请稍后再试。不要输入正式版密码。'
          : canQaSetup
            ? '请先设置测试账号密码，不要使用正式版密码。'
            : '登录暂时不可用，请稍后再试。不要输入正式版密码。');
      } else if (isKnownQaHost) {
        const errorText = String(byId('loginError')?.textContent || '');
        if (/^(登录暂时不可用|请先设置测试账号密码)/.test(errorText)) setError('loginError');
      }
    } catch {
      if (epoch !== statusEpoch) return;
      if (isKnownQaHost || delegatedIdentity) {
        delegatedIdentity = true;
        delegatedSignInReady = false;
        if (link) link.hidden = true;
        syncRegistrationAvailability();
        syncLoginAvailability();
        statusRetryFailures += 1;
        setError('loginError', '登录暂时不可用，正在重新连接。请勿提交密码。');
      }
    } finally {
      statusCheckInFlight = false;
      if (!delegatedSignInReady) scheduleStatusRetry();
    }
  }

  function retryQaIdentityOnForeground() {
    if (!isKnownQaHost || delegatedSignInReady || statusCheckInFlight ||
        document.visibilityState === 'hidden') return;
    clearStatusRetry();
    void checkQaIdentityStatus();
  }

  if (isKnownQaHost) {
    window.addEventListener('offline', () => {
      statusEpoch += 1;
      delegatedSignInReady = false;
      const link = byId('creatorBootstrapLink');
      if (link) link.hidden = true;
      syncLoginAvailability();
      setError('loginError', '登录暂时不可用，请稍后再试。');
      scheduleStatusRetry();
    });
    window.addEventListener('online', retryQaIdentityOnForeground);
    window.addEventListener('pageshow', retryQaIdentityOnForeground);
    window.addEventListener('focus', retryQaIdentityOnForeground);
    document.addEventListener('visibilitychange', retryQaIdentityOnForeground);
  }

  function presentAccount(account, { showAuthorization = false } = {}) {
    currentAccount = account || null;
    if (!account) {
      setPanel(entryPanel());
      return;
    }
    if (account.status === 'disabled' || account.status === 'revoked') {
      setPanel('blockedPanel');
      return;
    }
    if (account.status === 'pending_invite') {
      pendingQaId = null;
      byId('copyAccountId').textContent = '复制';
      byId('pendingAccountId').textContent = account.id || '—';
      setPanel('invitePanel');
      return;
    }
    if (account.status === 'active') {
      byId('authorizedAccountId').textContent = account.id || '—';
      setPanel('authorizedPanel');
      if (!showAuthorization) window.location.assign('/index.html');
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
      if (busy || (!registrationAvailable() && button.dataset.panel === 'registerPanel')) return;
      for (const id of ['registerError', 'loginError', 'inviteError']) {
        if (id !== 'loginError' || !delegatedIdentity || delegatedSignInReady) setError(id);
      }
      setPanel(button.dataset.panel);
    });
  });

  document.querySelectorAll('[data-legal]').forEach(button => {
    button.addEventListener('click', () => {
      const dialog = byId('legalDialog');
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });
  });
  function closeDialog(dialog) {
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }
  byId('closeLegal').addEventListener('click', () => closeDialog(byId('legalDialog')));
  byId('confirmLegal').addEventListener('click', () => closeDialog(byId('legalDialog')));

  document.querySelectorAll('[data-password-toggle]').forEach(button => {
    button.addEventListener('click', () => {
      const input = byId(button.dataset.target || '');
      if (!input) return;
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      button.setAttribute('aria-pressed', visible ? 'true' : 'false');
      button.setAttribute('aria-label', visible ? '隐藏密码' : '显示密码');
      button.title = visible ? '隐藏密码' : '显示密码';
    });
  });

  const creatorContactDialog = byId('creatorContactDialog');
  function openCreatorContact() {
    if (typeof creatorContactDialog.showModal === 'function') creatorContactDialog.showModal();
    else creatorContactDialog.setAttribute('open', '');
  }
  byId('creatorContactButton').addEventListener('click', openCreatorContact);
  byId('welcomeCreatorContact')?.addEventListener('click', openCreatorContact);
  byId('closeCreatorContact').addEventListener('click', () => closeDialog(creatorContactDialog));
  byId('confirmCreatorContact').addEventListener('click', () => closeDialog(creatorContactDialog));

  byId('sendEmailCodeButton').addEventListener('click', async () => {
    if (!registrationAvailable() || busy || sendCooldown > 0) return;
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
      const result = await api(canUseQaEnrollment() ? '/api/accounts/enrollment/email-verification/send' : '/api/accounts/email-verification/send', 'POST', { qqEmail: email });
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
    if (!registrationAvailable()) {
      setError('registerError', '暂时无法创建账号。如果已有账号，请直接登录。');
      return;
    }
    if (busy) return;
    setError('registerError');
    const qaEnrollment = canUseQaEnrollment();
    const form = new FormData(event.currentTarget);
    const body = {
      username: String(form.get('username') || '').trim(),
      qqEmail: String(form.get('qqEmail') || '').trim(),
      emailCode: String(form.get('emailCode') || '').trim(),
      password: String(form.get('password') || ''),
      confirmPassword: String(form.get('confirmPassword') || '')
    };
    if (!(qaEnrollment ? /^[\p{L}\p{N}_-]{1,24}$/u : /^[\p{L}\p{N}_-]{2,24}$/u).test(body.username)) {
      setError('registerError', qaEnrollment ? '昵称需要为 1–24 位字母、数字、下划线或连字符。' : '用户名需要为 2–24 位字母、数字、下划线或连字符。');
      return;
    }
    if ((!qaEnrollment || body.qqEmail) && (!/^[^\s@]+@(?:qq\.com|vip\.qq\.com|foxmail\.com)$/i.test(body.qqEmail) || body.qqEmail.length > 254)) {
      setError('registerError', '请输入有效的 QQ 邮箱地址。');
      return;
    }
    if ((!qaEnrollment || body.qqEmail) && !/^\d{6}$/.test(body.emailCode)) {
      setError('registerError', qaEnrollment ? '填写 QQ 邮箱时请验证 6 位验证码，或将邮箱留空。' : '请输入邮箱收到的 6 位验证码。');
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
      if (qaEnrollment && !body.qqEmail) delete body.emailCode;
      const created = await api(qaEnrollment ? '/api/accounts/enrollment/register' : '/api/accounts/register', 'POST', body);
      submittedForm.reset();
      syncRegistrationEmailVerification();
      if (created.account?.status !== 'pending_invite' || !created.account.id) {
        throw new Error('账号创建结果无法确认，请先尝试登录，不要重复注册。');
      }
      if (qaEnrollment) {
        showQaInvitation(created.account);
        return;
      }
      // Ordinary redemption requires a server-issued pending-account session.
      // A bare registration response is not a login or permission to redeem.
      try {
        const login = await api('/api/accounts/login', 'POST', {
          identifier: body.username,
          password: body.password
        });
        if (login.account?.id !== created.account.id || login.account.status !== 'pending_invite') {
          throw new Error('待授权会话未确认');
        }
        presentAccount(login.account);
      } catch {
        byId('loginIdentifier').value = created.account.id;
        setPanel('loginPanel');
        setError('loginError', '账号已创建，MAO 永久 ID：' + created.account.id + '。请登录后继续验证邀请码，无需重新注册。');
      }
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
      setError('loginError', '登录暂时不可用，请稍后再试。');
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

  byId('qaEnrollmentForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !canUseQaEnrollment()) return;
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    for (const name of ['identifier', 'inviteCode']) body[name] = String(body[name] || '').trim();
    if (pendingQaId) body.identifier = pendingQaId;
    setError('qaEnrollmentStatus');
    setBusy(true);
    try {
      const result = await api('/api/accounts/enrollment/activate', 'POST', body);
      const account = result.account;
      if (result.authorized !== true || result.loginRequired !== true ||
          account?.status !== 'active' || !account.id || (pendingQaId && account.id !== pendingQaId)) {
        throw new Error('账号授权结果未确认，请先尝试登录，不要重复验证。');
      }
      form.reset();
      byId('qaEnrollment').open = false;
      byId('loginIdentifier').value = account.id;
      // Activation deliberately does not create a session. The same login
      // endpoint as existing accounts must succeed before offering the desktop.
      setPanel('loginPanel');
      setError('loginError', '邀请码已验证，请登录。');
    } catch (error) {
      setError('qaEnrollmentStatus', error.message || '邀请码验证未成功。');
    } finally {
      form.elements.password.value = '';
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
      if (result.account?.status !== 'active' || result.account.id !== currentAccount.id) {
        throw new Error('账号授权结果未确认，请重新登录核对。');
      }
      presentAccount(result.account, { showAuthorization: true });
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
    const revision = viewRevision;
    await checkQaIdentityStatus();
    if (revision !== viewRevision) return;
    if (delegatedIdentity && !delegatedSignInReady) {
      setPanel('loginPanel');
      return;
    }
    try {
      const result = await api('/api/accounts/me');
      if (revision !== viewRevision) return;
      presentAccount(result.account);
    } catch (error) {
      if (revision !== viewRevision) return;
      if (error.code === 'ACCOUNT_DISABLED') setPanel('blockedPanel');
      else setPanel(entryPanel());
    }
  })();
})();
