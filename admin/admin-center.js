(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  let accounts = [];
  let invites = [];
  let accountNextCursor = '';
  let inviteNextCursor = '';
  let accountHasMore = false;
  let inviteHasMore = false;
  let accountTotalCount = 0;
  let inviteTotalCount = 0;
  let accountSummary = null;
  let inviteSummary = null;
  let accountPageError = false;
  let invitePageError = false;
  let accountSearchTimer = 0;
  let inviteSearchTimer = 0;
  let globalAuditSearchTimer = 0;
  let accountDirectoryKey = '';
  let inviteDirectoryKey = '';
  let accountFilter = 'all';
  let inviteFilter = 'all';
  let selectedAccountId = '';
  let auditNextCursor = '';
  let auditHasMore = false;
  let auditTotalCount = 0;
  let auditLoadedCount = 0;
  let auditRequestSequence = 0;
  let accountDetailRequestSequence = 0;
  let accountSearchRefreshPending = false;
  let inviteSearchRefreshPending = false;
  let globalAuditSearchRefreshPending = false;
  let globalAuditFilter = 'all';
  let globalAuditRange = 'all';
  let globalAuditSince = null;
  let globalAuditDirectoryKey = '';
  let globalAuditNextCursor = '';
  let globalAuditHasMore = false;
  let globalAuditLoadedCount = 0;
  let globalAuditTotalCount = 0;
  let globalAuditRequestSequence = 0;
  let pendingConfirmation = null;
  let generatedCode = '';
  let busy = false;
  let initializing = false;
  let overviewRequestSequence = 0;
  let overviewPeriod = '7d';
  let overviewAuditState = 'idle';
  const busyButtonState = new WeakMap();

  function pageAccountContext() {
    const scope = window.__MAO_ACCOUNT_SCOPE__;
    const scopedId = scope && scope.ready === true
      ? String(scope.accountId || '').trim()
      : '';
    const meta = document.querySelector('meta[name="mao-account-id"]');
    const metaId = String(meta && meta.content || '').trim();
    if (scopedId && metaId && scopedId !== metaId) {
      const error = new Error('管理中心账号上下文已变化，请从桌面重新进入。');
      error.code = 'ACCOUNT_CONTEXT_CHANGED';
      throw error;
    }
    const accountId = scopedId || metaId;
    return /^MAO-[A-Z0-9]{12,24}$/.test(accountId) ? accountId : '';
  }

  async function api(path, method = 'GET', body = null) {
    const headers = new Headers(body
      ? { 'content-type': 'application/json', accept: 'application/json' }
      : { accept: 'application/json' });
    const accountId = pageAccountContext();
    if (accountId) {
      // Bind the admin request explicitly as well as through the shared
      // account-scope fetch wrapper. The Worker verifies this against the
      // authenticated session, so a stale or forged page ID cannot authorize it.
      headers.set('x-mao-account-context', accountId);
    } else if (!['/api/accounts/me', '/api/admin/bootstrap/status'].includes(String(path).split('?')[0])) {
      const error = new Error('管理中心没有收到服务器注入的 MAO 账号上下文，请从桌面重新进入管理中心。');
      error.code = 'ACCOUNT_CONTEXT_REQUIRED';
      throw error;
    }
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
    let payload = {};
    try { payload = await response.json(); } catch {}
    if (!response.ok || payload.ok === false) {
      const error = new Error(payload.error?.message || '请求未成功，请稍后再试');
      error.code = payload.error?.code || 'REQUEST_FAILED';
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  // A real expired session has one of these exact 401 codes.
  // Delegated QA admin 403/503 failures are not proof of logout.
  function isConfirmedSessionExpired(error) {
    return error && error.status === 401 &&
      (error.code === 'LOGIN_REQUIRED' || error.code === 'ACCOUNT_SESSION_REQUIRED');
  }

  // A 200 response with missing rows or pagination is a failed directory read,
  // never proof that the user has no accounts or audit records.
  function verifiedDirectoryPayload(payload, key) {
    const page = payload?.page;
    if (!Array.isArray(payload?.[key]) ||
        !payload[key].every(row => row && typeof row === 'object' && typeof row.id === 'string') ||
        !page || !Number.isSafeInteger(page.totalCount) || page.totalCount < 0 ||
        typeof page.hasMore !== 'boolean' ||
        (page.hasMore && (typeof page.nextCursor !== 'string' || !page.nextCursor))) {
      throw new Error('服务器返回的管理记录不完整，请重新检查。');
    }
    return payload;
  }

  function formatTime(value) {
    const stamp = Number(value);
    if (!Number.isFinite(stamp) || stamp <= 0) return '时间未知';
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit'
      }).format(new Date(stamp));
    } catch {
      return new Date(stamp).toLocaleString();
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function openAdminConfirmation(options) {
    const dialog = $('adminConfirmDialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
      showError('当前浏览器不支持安全确认弹窗，操作已阻止。请使用支持模态弹窗的浏览器后重试。');
      return false;
    }
    if (dialog.open) dialog.close();
    pendingConfirmation = options;
    $('adminConfirmTitle').textContent = options.title || '请确认操作';
    $('adminConfirmDescription').textContent = options.description || '请核对操作对象和影响范围。';
    $('adminConfirmSubmit').textContent = options.confirmLabel || '确认操作';
    $('adminConfirmSubmit').classList.toggle('danger', Boolean(options.danger));
    dialog.showModal();
    $('adminConfirmCancel').focus();
    return true;
  }

  function closeAdminConfirmation() {
    const dialog = $('adminConfirmDialog');
    pendingConfirmation = null;
    if (dialog?.open) dialog.close();
  }

  function showError(message, retry) {
    // A missing page scope must never be repaired with localStorage, URL params
    // or a guessed account ID. The user must re-enter a Worker-gated document.
    const needsFreshEntry = /账号上下文|服务器注入/.test(String(message || ''));
    const friendlyMessage = needsFreshEntry
      ? '当前页面尚未完成安全账号关联。请在这个测试站登录已有账号，再从桌面进入管理中心。不要重新注册或清除本地数据。'
      : (message || '操作失败，请稍后再试。');
    let node = $('adminError');
    if (!node) {
      node = el('div', 'page-error', '');
      node.id = 'adminError';
      document.querySelector('.admin-intro').after(node);
    }
    node.replaceChildren(el('span', '', friendlyMessage));
    if (typeof retry === 'function') {
      const retryButton = el('button', 'error-retry', '重新检查');
      if (needsFreshEntry) retryButton.textContent = '登录已有账号';
      retryButton.type = 'button';
      retryButton.addEventListener('click', async () => {
        if (retryButton.disabled) return;
        retryButton.disabled = true;
        try {
          if (needsFreshEntry) {
            // Missing injected scope is never fixed by returning to another
            // protected page in the same unauthenticated browser session.
            // Use the public same-origin sign-in; never guess or persist an ID.
            window.location.assign('/account/index.html?admin=1');
            return;
          }
          await retry();
        } catch (error) {
          // The recovery button itself must never fail silently or leave an
          // unhandled rejected promise on a phone with intermittent service.
          showError(error?.message || '重新核对失败，请稍后再试。', retry);
        } finally {
          if (retryButton.isConnected) retryButton.disabled = false;
        }
      });
      node.appendChild(retryButton);
    }
    if (busy) setButtonsDisabled(true);
  }

  function hideError() {
    const node = $('adminError');
    if (node) node.remove();
  }

  function statusText(status) {
    return ({
      pending_invite: '待授权',
      active: '正常使用',
      disabled: '临时停用',
      revoked: '永久撤销'
    })[status] || '未知状态';
  }

  function statusClass(status) {
    return ({
      pending_invite: 'status-pending',
      active: 'status-active',
      disabled: 'status-disabled',
      revoked: 'status-revoked'
    })[status] || '';
  }

  function setButtonsDisabled(disabled) {
    document.querySelectorAll('button').forEach(button => {
      // Keep navigation and filters responsive while reading. Only writes,
      // pagers, refresh actions and confirmations need the busy lock.
      if (button.classList.contains('tab-button') ||
          button.classList.contains('filter-button')) return;
      if (disabled) {
        if (!busyButtonState.has(button)) busyButtonState.set(button, button.disabled);
        button.disabled = true;
      } else if (busyButtonState.has(button)) {
        button.disabled = busyButtonState.get(button);
        busyButtonState.delete(button);
      }
    });
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    setButtonsDisabled(true);
    hideError();
    try {
      await action();
    } catch (error) {
      if (error.code === 'ACCOUNT_DISABLED') {
        window.location.replace('/account/index.html?disabled=1');
        return;
      }
      if (isConfirmedSessionExpired(error)) {
        window.location.replace('/account/index.html?admin=1');
        return;
      }
      const stateConflictCodes = [
        'ACCOUNT_ACTION_REJECTED',
        'INVITE_ALREADY_ACTIVE',
        'INVITE_TARGET_NOT_PENDING',
        'INVITE_NOT_ACTIVE'
      ];
      if (stateConflictCodes.includes(error.code)) {
        if ($('adminConfirmDialog')?.open) closeAdminConfirmation();
        let refreshed = false;
        try {
          await refreshAll();
          refreshed = true;
        } catch {}
        showError(
          refreshed
            ? '服务器状态已变化，账号和邀请码详情已重新核对。' + (error.message ? ' ' + error.message : '')
            : '服务器状态可能已变化，自动核对未完成。请重新检查。',
          () => refreshAll()
        );
        return;
      }
      if ($('adminConfirmDialog')?.open) closeAdminConfirmation();
      showError(error.message || '操作失败，请稍后重试。', () => refreshAll());
    } finally {
      busy = false;
      setButtonsDisabled(false);
      const reloadAccounts = accountSearchRefreshPending;
      const reloadInvites = inviteSearchRefreshPending;
      const reloadAudit = globalAuditSearchRefreshPending;
      accountSearchRefreshPending = false;
      inviteSearchRefreshPending = false;
      globalAuditSearchRefreshPending = false;
      if (reloadAccounts || reloadInvites || reloadAudit) {
        window.setTimeout(() => run(async () => {
          await Promise.all([
            reloadAccounts ? loadAccountPage(true) : Promise.resolve(),
            reloadInvites ? loadInvitePage(true) : Promise.resolve(),
            reloadAudit ? loadGlobalAudit(true) : Promise.resolve()
          ]);
        }), 0);
      }
    }
  }

  // WORKSPACE-002: derived read-only overview.
  // Never infer successful reads from an empty list, stale cache or another
  // account. All requests use api(), which binds the server-gated page scope.
  function validOverviewSummary(summary, keys) {
    return summary && keys.every(key =>
      Number.isSafeInteger(summary[key]) && summary[key] >= 0);
  }

  function setOverviewConnection(id, state) {
    const element = $(id);
    element.dataset.state = state;
    element.textContent = ({
      idle: '待校验',
      loading: '核对中',
      ok: '读取正常',
      error: '暂不可读'
    })[state] || '待校验';
  }

  function renderOverviewSummary() {
    const accountsVerified = !accountPageError &&
      validOverviewSummary(accountSummary, ['total', 'pending', 'active', 'restricted']);
    const invitesVerified = !invitePageError &&
      validOverviewSummary(inviteSummary, ['total', 'pending', 'used', 'expired', 'revoked']);

    $('overviewTotalCount').textContent = accountsVerified ? String(accountSummary.total) : '—';
    $('overviewPendingCount').textContent = accountsVerified ? String(accountSummary.pending) : '—';
    $('overviewActiveCount').textContent = accountsVerified ? String(accountSummary.active) : '—';
    $('overviewRestrictedCount').textContent = accountsVerified ? String(accountSummary.restricted) : '—';
    $('overviewInviteCount').textContent = invitesVerified ? String(inviteSummary.pending) : '—';
    $('overviewPendingDescription').textContent = !accountsVerified
      ? '账号目录尚未完成核验'
      : accountSummary.pending > 0
        ? '有 ' + accountSummary.pending + ' 个账号正在等待授权'
        : '当前没有待授权账号';
    setOverviewConnection('overviewAccountsStatus',
      accountPageError ? 'error' : accountsVerified ? 'ok' : 'idle');
    setOverviewConnection('overviewInvitesStatus',
      invitePageError ? 'error' : invitesVerified ? 'ok' : 'idle');
  }

  function overviewEmpty(text) {
    return el('p', 'overview-muted', text);
  }

  function renderOverviewPending(payload) {
    const list = $('overviewPendingList');
    list.replaceChildren();
    const rows = payload.accounts.filter(row => row.status === 'pending_invite');
    const reportedCount = validOverviewSummary(accountSummary, ['pending'])
      ? accountSummary.pending : null;
    if (!rows.length) {
      list.appendChild(overviewEmpty(
        payload.accounts.length
          ? '授权队列与服务器状态不一致，请重新核对。'
          : reportedCount === 0 ? '目前没有待授权账号。'
            : '当前未返回待授权记录，请在账号列表中核对。'
      ));
      return;
    }
    rows.slice(0, 4).forEach(account => {
      const button = el('button', 'overview-entry', '');
      button.type = 'button';
      button.setAttribute('aria-label', '查看待授权账号 ' + (account.username || account.id));
      const body = el('span', 'overview-entry-body', '');
      body.append(
        el('strong', '', String(account.username || '未命名账号')),
        el('small', '', '账号编号尾号 ' + String(account.id).slice(-6) +
          ' · ' + formatTime(account.created_at))
      );
      button.append(body);
      button.addEventListener('click', () => openAccountFromInvite(account.id));
      list.appendChild(button);
    });
  }

  function renderOverviewActivity(payload) {
    const list = $('overviewActivityList');
    list.replaceChildren();
    const rows = payload.records.slice().sort((a, b) =>
      Number(b.createdAt || 0) - Number(a.createdAt || 0)).slice(0, 4);
    if (!rows.length) {
      list.appendChild(overviewEmpty(
        overviewPeriod === 'today' ? '今天还没有操作审计记录。' : '近 7 天没有操作审计记录。'
      ));
      return;
    }
    rows.forEach(record => {
      const entry = el('div', 'overview-entry', '');
      const body = el('div', 'overview-entry-body', '');
      body.append(
        el('strong', '', globalAuditActionLabel(record.action)),
        el('small', '', String(record.targetUsername || '账号授权与管理操作'))
      );
      entry.append(body, el('span', 'overview-entry-meta', formatTime(record.createdAt)));
      list.appendChild(entry);
    });
  }

  async function loadOverviewDetails() {
    const requestSequence = ++overviewRequestSequence;
    const expectedAccountId = pageAccountContext();
    if (!expectedAccountId) {
      const error = new Error('管理中心缺少服务器账号上下文，请返回桌面重新进入。');
      error.code = 'ACCOUNT_CONTEXT_REQUIRED';
      throw error;
    }
    setOverviewConnection('overviewAuditStatus', 'loading');
    $('overviewPendingList').replaceChildren(overviewEmpty('正在核对授权队列…'));
    $('overviewActivityList').replaceChildren(overviewEmpty('正在读取操作记录…'));
    $('overviewSync').textContent = '正在同步管理记录…';
    const since = overviewPeriod === 'today'
      ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
      : Date.now() - 7 * 24 * 60 * 60 * 1000;
    const pendingParams = new URLSearchParams({ limit: '4', status: 'pending_invite' });
    const auditParams = new URLSearchParams({ limit: '4', type: 'all', since: String(since) });
    const results = await Promise.allSettled([
      api('/api/admin/accounts?' + pendingParams.toString())
        .then(payload => verifiedDirectoryPayload(payload, 'accounts')),
      api('/api/admin/audit?' + auditParams.toString())
        .then(payload => verifiedDirectoryPayload(payload, 'records'))
    ]);
    if (requestSequence !== overviewRequestSequence) return;
    if (pageAccountContext() !== expectedAccountId) {
      const error = new Error('管理中心账号上下文已变化，请返回桌面重新进入。');
      error.code = 'ACCOUNT_CONTEXT_CHANGED';
      $('overviewPendingList').replaceChildren(overviewEmpty('身份已变化，管理数据不再显示。'));
      $('overviewActivityList').replaceChildren(overviewEmpty('身份已变化，管理数据不再显示。'));
      setOverviewConnection('overviewAuditStatus', 'error');
      throw error;
    }

    // These auth failures are not ordinary empty-state conditions.
    const denied = results.find(result => result.status === 'rejected' &&
      (isConfirmedSessionExpired(result.reason) ||
       result.reason?.code === 'ACCOUNT_DISABLED' ||
       result.reason?.code === 'ACCOUNT_CONTEXT_REQUIRED' ||
       result.reason?.code === 'ACCOUNT_CONTEXT_CHANGED'));
    if (denied) {
      $('overviewPendingList').replaceChildren(overviewEmpty('账号授权校验未完成。'));
      $('overviewActivityList').replaceChildren(overviewEmpty('账号授权校验未完成。'));
      setOverviewConnection('overviewAuditStatus', 'error');
      throw denied.reason;
    }

    if (results[0].status === 'fulfilled') renderOverviewPending(results[0].value);
    else $('overviewPendingList').replaceChildren(
      overviewEmpty('待授权队列暂时无法读取，请重新同步。'));
    if (results[1].status === 'fulfilled') {
      renderOverviewActivity(results[1].value);
      overviewAuditState = 'ok';
    } else {
      $('overviewActivityList').replaceChildren(
        overviewEmpty('操作记录暂时无法读取，请重新同步。'));
      overviewAuditState = 'error';
    }
    setOverviewConnection('overviewAuditStatus', overviewAuditState);
    const successCount = results.filter(result => result.status === 'fulfilled').length;
    $('overviewSync').textContent = successCount === 0 ? '同步未完成 · 请检查连接'
      : '最近同步 ' + new Date().toLocaleTimeString('zh-CN', {
          hour: '2-digit', minute: '2-digit'
        }) + (successCount === 2 ? ' · 记录已核验' : ' · 部分记录不可读');
    if (busy) setButtonsDisabled(true);
  }

  function updateStats() {
    const totals = accountSummary || {
      total: accounts.length,
      pending: 0,
      active: 0,
      restricted: 0
    };
    $('statTotal').textContent = String(totals.total);
    $('statPending').textContent = String(totals.pending);
    $('statActive').textContent = String(totals.active);
    $('statDisabled').textContent = String(totals.restricted);
    renderOverviewSummary();
  }

  function updateAccountFilterCounts() {
    const counts = accountSummary || {
      total: accounts.length, pending: 0, active: 0, restricted: 0
    };
    $('filterCountAll').textContent = String(counts.total);
    $('filterCountPending').textContent = String(counts.pending);
    $('filterCountActive').textContent = String(counts.active);
    $('filterCountRestricted').textContent = String(counts.restricted);
  }

  function renderAccounts() {
    const list = $('accountsList');
    list.replaceChildren();
    if (accountPageError) {
      $('accountResultCount').textContent = '账号暂时无法读取';
      $('accountLimitNotice').hidden = true;
      $('loadMoreAccounts').hidden = true;
      list.appendChild(el('p', 'empty-note', '账号读取失败，请点击右上角的刷新重新检查。'));
      return;
    }
    const query = String($('accountSearch').value || '').trim().toLocaleLowerCase();
    const searched = accounts.filter(account =>
      [account.id, account.username, account.qq_email]
        .some(value => String(value || '').toLocaleLowerCase().includes(query))
    );
    const filtered = searched.filter(account => {
      if (accountFilter === 'restricted') return account.status === 'disabled' || account.status === 'revoked';
      return accountFilter === 'all' || account.status === accountFilter;
    });
    $('accountResultCount').textContent = '已加载 ' + accounts.length + ' / ' + accountTotalCount +
      ' 个账号，本页显示 ' + filtered.length + ' 个';
    $('accountLimitNotice').hidden = !accountHasMore;
    $('accountLimitNotice').textContent = '还有更多账号记录，继续向下加载即可查看；搜索和状态筛选会覆盖全部账号。';
    $('loadMoreAccounts').hidden = !accountHasMore;

    if (!filtered.length) {
      list.appendChild(el(
        'p',
        'empty-note',
        accounts.length ? '没有找到符合条件的账号。' : '暂无普通用户账号。'
      ));
      return;
    }

    filtered.forEach(account => {
      const row = el('div', 'account-row', '');
      const main = el('div', 'row-main', '');
      const subline = account.id + ' · 创建于 ' + formatTime(account.created_at);
      main.append(
        el('div', 'row-title', account.username || '未命名用户'),
        el('div', 'row-sub', subline)
      );
      const status = el('div', 'row-status ' + statusClass(account.status), statusText(account.status));
      const button = el('button', 'open-detail', '详情');
      button.type = 'button';
      button.addEventListener('click', () => openAccount(account.id));
      row.append(main, status, button);
      list.appendChild(row);
    });
    if (busy) setButtonsDisabled(true);
  }

  function inviteState(invite, timestamp = Date.now()) {
    if (invite.revoked_at) return 'revoked';
    const usedCount = Number(invite.used_count || 0);
    const maxUses = Number(invite.max_uses || 1);
    if (Number.isFinite(usedCount) && Number.isFinite(maxUses) &&
        maxUses > 0 && usedCount >= maxUses) return 'used';
    const expiresAt = Number(invite.expires_at);
    if (!Number.isFinite(expiresAt) || expiresAt <= timestamp) return 'expired';
    return 'pending';
  }

  function updateInviteFilterCounts() {
    const counts = inviteSummary || {
      total: invites.length, pending: 0, used: 0, expired: 0, revoked: 0
    };
    $('inviteCountAll').textContent = String(counts.total);
    $('inviteCountPending').textContent = String(counts.pending);
    $('inviteCountUsed').textContent = String(counts.used);
    $('inviteCountExpired').textContent = String(counts.expired);
    $('inviteCountRevoked').textContent = String(counts.revoked);
    renderOverviewSummary();
  }

  function renderInvites() {
    const list = $('invitesList');
    list.replaceChildren();
    if (invitePageError) {
      $('inviteResultCount').textContent = '邀请码暂时无法读取';
      $('inviteLimitNotice').hidden = true;
      $('loadMoreInvites').hidden = true;
      list.appendChild(el('p', 'empty-note', '邀请码读取失败，请点击右上角的刷新重新检查。'));
      return;
    }
    const query = String($('inviteSearch').value || '').trim().toLocaleLowerCase();
    const searched = invites.filter(invite =>
      [invite.id, invite.target_account_id, invite.target_email, invite.target_username]
        .some(value => String(value || '').toLocaleLowerCase().includes(query))
    );
    const filtered = searched.filter(invite => inviteFilter === 'all' || inviteState(invite) === inviteFilter);
    $('inviteResultCount').textContent = '已加载 ' + invites.length + ' / ' + inviteTotalCount +
      ' 条邀请码，本页显示 ' + filtered.length + ' 条';
    $('inviteLimitNotice').hidden = !inviteHasMore;
    $('inviteLimitNotice').textContent = '还有更早的邀请码记录，继续向下加载即可查看；搜索和状态筛选会覆盖全部记录。';
    $('loadMoreInvites').hidden = !inviteHasMore;

    if (!filtered.length) {
      list.appendChild(el(
        'p',
        'empty-note',
        invites.length ? '没有找到符合条件的邀请码。' : '还没有生成邀请码。请在待授权账号的详情中生成。'
      ));
      return;
    }

    filtered.forEach(invite => {
      const state = inviteState(invite);
      const stateLabels = {
        revoked: '已撤销',
        expired: '已过期',
        used: '已使用',
        pending: '待使用'
      };
      const row = el('div', 'invite-row', '');
      const main = el('div', 'row-main', '');
      const target = invite.target_account_id || invite.target_email || '未指定';
      main.append(
        el('div', 'row-title', target),
        el('div', 'row-sub', (invite.target_username ? invite.target_username + ' · ' : '') +
          '生成于 ' + formatTime(invite.created_at) + ' · 到期 ' + formatTime(invite.expires_at)),
        el('div', 'row-sub', '使用次数 ' + Number(invite.used_count || 0) + '/' + Number(invite.max_uses || 1))
      );
      const stateClass = state === 'pending' ? 'status-pending' : (state === 'used' ? 'status-active' : 'status-revoked');
      const meta = el('div', 'row-status ' + stateClass, stateLabels[state]);
      row.append(main, meta);
      if (invite.target_account_id) {
        const detailButton = el('button', 'open-detail', '查看账号');
        detailButton.type = 'button';
        detailButton.addEventListener('click', () => openAccountFromInvite(invite.target_account_id));
        row.appendChild(detailButton);
      }
      if (state === 'pending') {
        const button = el('button', 'open-detail', '撤销');
        button.type = 'button';
        button.addEventListener('click', () => openAdminConfirmation({
          title: '确认撤销邀请码？',
          description: '即将撤销邀请码记录 ' + invite.id + '。撤销后，该邀请码不能再用于核销；此操作会写入管理审计记录。',
          confirmLabel: '确认撤销',
          danger: true,
          onConfirm: async () => {
            await api('/api/admin/invites/' + encodeURIComponent(invite.id) + '/revoke', 'POST', {});
            await refreshAll();
          }
        }));
        row.appendChild(button);
      }
      list.appendChild(row);
    });
    if (busy) setButtonsDisabled(true);
  }

  function directoryPath(path, search, status, cursor) {
    const params = new URLSearchParams();
    params.set('limit', '50');
    if (search) params.set('search', search);
    if (status && status !== 'all') params.set('status', status);
    if (cursor) params.set('cursor', cursor);
    return path + '?' + params.toString();
  }

  async function loadAccountPage(reset = false) {
    const search = $('accountSearch').value.trim();
    const key = JSON.stringify([search, accountFilter]);
    const restart = reset || key !== accountDirectoryKey;
    const cursor = restart ? '' : accountNextCursor;
    const result = await api(directoryPath(
      '/api/admin/accounts',
      search,
      accountFilter,
      cursor
    )).then(payload => verifiedDirectoryPayload(payload, 'accounts')).catch(error => {
      if (restart) {
        accountPageError = true;
        accounts = [];
        accountDirectoryKey = '';
        accountNextCursor = '';
        accountHasMore = false;
        accountTotalCount = 0;
        accountSummary = null;
        renderAccounts();
        renderOverviewSummary();
        for (const id of ['statTotal', 'statPending', 'statActive', 'statDisabled',
          'filterCountAll', 'filterCountPending', 'filterCountActive', 'filterCountRestricted']) {
          $(id).textContent = '—';
        }
      }
      throw error;
    });
    accountPageError = false;
    const next = Array.isArray(result.accounts) ? result.accounts : [];
    accountDirectoryKey = key;
    accounts = restart ? next : accounts.concat(next);
    accountNextCursor = result.page?.nextCursor || '';
    accountHasMore = Boolean(result.page?.hasMore);
    accountTotalCount = Number(result.page?.totalCount || 0);
    accountSummary = result.summary || accountSummary;
    updateStats();
    updateAccountFilterCounts();
    renderAccounts();
  }

  async function loadInvitePage(reset = false) {
    const search = $('inviteSearch').value.trim();
    const key = JSON.stringify([search, inviteFilter]);
    const restart = reset || key !== inviteDirectoryKey;
    const cursor = restart ? '' : inviteNextCursor;
    const result = await api(directoryPath(
      '/api/admin/invites',
      search,
      inviteFilter,
      cursor
    )).then(payload => verifiedDirectoryPayload(payload, 'invites')).catch(error => {
      if (restart) {
        invitePageError = true;
        invites = [];
        inviteDirectoryKey = '';
        inviteNextCursor = '';
        inviteHasMore = false;
        inviteTotalCount = 0;
        inviteSummary = null;
        renderInvites();
        renderOverviewSummary();
        for (const id of ['inviteCountAll', 'inviteCountPending', 'inviteCountUsed',
          'inviteCountExpired', 'inviteCountRevoked']) {
          $(id).textContent = '—';
        }
      }
      throw error;
    });
    invitePageError = false;
    const next = Array.isArray(result.invites) ? result.invites : [];
    inviteDirectoryKey = key;
    invites = restart ? next : invites.concat(next);
    inviteNextCursor = result.page?.nextCursor || '';
    inviteHasMore = Boolean(result.page?.hasMore);
    inviteTotalCount = Number(result.page?.totalCount || 0);
    inviteSummary = result.summary || inviteSummary;
    updateInviteFilterCounts();
    renderInvites();
  }

  async function refreshAll() {
    // Do not cancel the other directory's successful state when one API fails.
    const checks = await Promise.allSettled([loadAccountPage(true), loadInvitePage(true)]);
    if (selectedAccountId && !$('accountDetail').hidden) {
      const account = accountPageError ? null : accounts.find(item => item.id === selectedAccountId);
      if (account) await renderAccountDetail(account);
      else closeDetail();
    }
    if (busy) setButtonsDisabled(true);
    const failed = checks.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  async function openAccount(accountId) {
    selectedAccountId = accountId;
    $('accountDetail').hidden = false;
    $('detailUsername').textContent = '正在读取…';
    $('detailId').textContent = accountId;
    $('copyDetailId').textContent = '复制 ID';
    $('detailActions').replaceChildren();
    $('auditList').replaceChildren(el('p', 'empty-note', '正在读取管理记录…'));
    const account = accounts.find(item => item.id === accountId);
    if (account) await renderAccountDetail(account);
    $('accountDetail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function createActionButton(label, className, action) {
    // Bind this button to the account whose verified detail created it.
    // Never let an asynchronous selection change retarget a destructive action.
    const targetAccountId = selectedAccountId;
    const button = el('button', 'action-button ' + (className || ''), label);
    button.type = 'button';
    button.addEventListener('click', () => {
      if (selectedAccountId !== targetAccountId) return;
      const descriptions = {
        disable: '账号将暂时无法使用，所有登录设备和会话凭据会失效；关联的有效邀请码也会自动撤销。',
        restore: '系统会按账号停用前保存的授权状态恢复，不能借此跳过邀请码验证。',
        revoke: '这是不可逆操作。账号将永久失去使用资格，相关设备、会话和有效邀请码会失效。',
        'force-offline': '账号状态不变，但全部登录会话立即失效、推送停止，对方需要重新登录。'
      };
      const titles = {
        disable: '确认临时停用账号？',
        restore: '确认恢复账号？',
        revoke: '确认永久撤销账号？',
        'force-offline': '确认强制下线该账号？'
      };
      const confirmLabels = { disable: '确认停用', restore: '确认恢复', revoke: '确认永久撤销', 'force-offline': '确认强制下线' };
      openAdminConfirmation({
        title: titles[action] || ('确认' + label + '？'),
        description: (descriptions[action] || '请核对账号及本次操作影响。') + ' 目标账号：' + targetAccountId,
        confirmLabel: confirmLabels[action] || '确认操作',
        danger: action === 'disable' || action === 'revoke' || action === 'force-offline',
        onConfirm: async () => {
          if (selectedAccountId !== targetAccountId) {
            throw new Error('当前查看的账号已变化，操作已取消。请重新打开详情核对。');
          }
          // Audit stores only a controlled reason code; no free-text note
          // is collected or sent for any account-state action.
          if (action === 'force-offline') {
            await api('/api/admin/accounts/' + encodeURIComponent(targetAccountId) + '/force-offline', 'POST', {
              reasonCode: 'admin_action'
            });
          } else {
            await api('/api/admin/accounts/' + encodeURIComponent(targetAccountId) + '/action', 'POST', {
              action,
              reasonCode: 'admin_action'
            });
          }
          await refreshAll();
        }
      });
    });
    $('detailActions').appendChild(button);
  }

  async function renderAccountDetail(account) {
    const detailRequestSequence = ++accountDetailRequestSequence;
    const accountId = account.id;
    $('detailUsername').textContent = '正在核对账号状态…';
    $('detailId').textContent = accountId;
    $('detailMeta').replaceChildren();

    const inviteStatus = $('accountInviteStatus');
    inviteStatus.hidden = true;
    inviteStatus.replaceChildren();

    const actions = $('detailActions');
    actions.replaceChildren();

    let snapshot;
    try {
      snapshot = await api(
        '/api/admin/accounts/' + encodeURIComponent(accountId) + '/detail'
      );
    } catch (error) {
      if (selectedAccountId !== accountId ||
          detailRequestSequence !== accountDetailRequestSequence) return;
      if (error.code === 'ACCOUNT_DISABLED') {
        window.location.replace('/account/index.html?disabled=1');
        return;
      }
      if (isConfirmedSessionExpired(error)) {
        window.location.replace('/account/index.html?admin=1');
        return;
      }
      $('detailUsername').textContent = '账号状态暂时无法核对';
      inviteStatus.hidden = false;
      inviteStatus.replaceChildren(
        el('strong', 'invite-status-title', '暂时无法核对账号状态'),
        el('span', 'invite-status-note', '为避免依据旧状态误发邀请码，当前不会显示生成或账号操作按钮。请检查网络后重新核对。')
      );
      const retryButton = el('button', 'audit-retry', '重新核对');
      retryButton.type = 'button';
      retryButton.addEventListener('click', () => renderAccountDetail(account));
      inviteStatus.appendChild(retryButton);
      if (busy) setButtonsDisabled(true);
      return;
    }

    if (selectedAccountId !== accountId ||
        detailRequestSequence !== accountDetailRequestSequence) return;

    const currentAccount = snapshot?.account;
    const validStatuses = ['pending_invite', 'active', 'disabled', 'revoked'];
    if (!currentAccount || currentAccount.id !== accountId ||
        !validStatuses.includes(currentAccount.status)) {
      $('detailUsername').textContent = '账号状态暂时无法核对';
      inviteStatus.hidden = false;
      inviteStatus.replaceChildren(
        el('strong', 'invite-status-title', '服务器返回的账号状态无效'),
        el('span', 'invite-status-note', '为避免误操作，当前不会显示生成或账号操作按钮。请重新核对。')
      );
      const retryButton = el('button', 'audit-retry', '重新核对');
      retryButton.type = 'button';
      retryButton.addEventListener('click', () => renderAccountDetail(account));
      inviteStatus.appendChild(retryButton);
      if (busy) setButtonsDisabled(true);
      return;
    }

    $('detailUsername').textContent = currentAccount.username || '账号详情';
    $('detailId').textContent = currentAccount.id;
    const meta = [
      el('span', '', '状态：' + statusText(currentAccount.status)),
      el('span', '', '创建：' + formatTime(currentAccount.created_at)),
      el('span', '', '授权：' + formatTime(currentAccount.authorized_at))
    ];
    if (currentAccount.qq_email) {
      meta.push(el(
        'span',
        '',
        'QQ 邮箱：' + currentAccount.qq_email +
          (currentAccount.qq_email_verified_at ? '（已验证）' : '（未验证）')
      ));
    }
    if (currentAccount.role === 'user' && currentAccount.status === 'active' &&
        Object.prototype.hasOwnProperty.call(snapshot, 'grantExpiresAt')) {
      const deadline = snapshot.grantExpiresAt;
      meta.push(el('span', '', deadline == null ? '授权期限：未设置截止时间' :
        (deadline <= Date.now() ? '授权已到期：' : '授权截止：') + formatTime(deadline)));
      const until = el('input', 'field-input');
      until.type = 'datetime-local';
      until.setAttribute('aria-label', '新的授权截止时间（本地时间）');
      const set = el('button', 'action-button', '设置授权截止时间');
      set.type = 'button';
      set.addEventListener('click', () => {
        const expiresAt = new Date(until.value).getTime();
        if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
          showError('请选择未来的授权截止时间。');
          return;
        }
        openAdminConfirmation({
          title: '确认更新授权期限？',
          description: accountId + ' · 截止到本地时间 ' + new Date(expiresAt).toLocaleString() +
            '。到期后需要续期并重新登录，已失效的会话不会恢复。',
          confirmLabel: '确认设置',
          danger: true,
          onConfirm: async () => {
            if (selectedAccountId !== accountId || detailRequestSequence !== accountDetailRequestSequence) {
              throw new Error('账号详情已变化，请重新核对。');
            }
            await api('/api/admin/accounts/' + encodeURIComponent(accountId) + '/grant', 'POST', { expiresAt });
            await refreshAll();
          }
        });
      });
      actions.append(until, set);
    }
    const review = snapshot.securityReview;
    if (review && Array.isArray(review.sessions)) {
      const sessions = review.sessions;
      meta.push(el('span', '', '最近登录：' + (review.lastLoginAt ? formatTime(review.lastLoginAt) : '暂无记录')));
      meta.push(el('span', '', '有效会话 ' + sessions.length + ' · 已登记设备 ' + review.activeDevices));
      if (review.networkChanged) meta.push(el('span', '', '今日登录 IP 有变化，换网或 VPN 也会出现，仅供参考。'));
      const reasons = [];
      const warnings = new Set(review.warnings || []);
      if (warnings.has('access-volume')) reasons.push('15 分钟内成功登录 ' + review.recentLogins + ' 次');
      if (warnings.has('failed-logins')) reasons.push('15 分钟内登录失败 ' + review.failedLogins + ' 次');
      if (warnings.has('new-device-burst')) reasons.push('1 小时内新增 ' + review.newDevices + ' 台设备');
      if (warnings.has('concurrent-sessions')) reasons.push('同时有效的会话达到 ' + sessions.length + ' 个');
      if (reasons.length) meta.push(el('span', '', '建议人工复核：' + reasons.join('，')));
      sessions.forEach((session, i) => {
        const label = '会话 ' + (i + 1) + ' · 登录 ' + formatTime(session.createdAt) +
          ' · 最近使用 ' + formatTime(session.lastUsedAt);
        meta.push(el('span', '', label + (session.current ? '（当前）' : '')));
        if (session.current || !/^[A-Za-z0-9_-]{16,64}$/.test(session.id)) return;
        const button = el('button', 'action-button', '下线会话 ' + (i + 1));
        button.type = 'button';
        button.addEventListener('click', () => openAdminConfirmation({
          title: '确认将这个会话下线？',
          description: accountId + ' · ' + label + '。其他会话保留。',
          confirmLabel: '确认下线',
          danger: true,
          onConfirm: async () => {
            if (selectedAccountId !== accountId || detailRequestSequence !== accountDetailRequestSequence) {
              throw new Error('详情已变化，请重新核对会话。');
            }
            await api('/api/admin/accounts/' + encodeURIComponent(accountId) +
              '/sessions/' + encodeURIComponent(session.id) + '/revoke', 'POST', {});
            await refreshAll();
          }
        }));
        actions.appendChild(button);
      });
    }
    $('detailMeta').replaceChildren(...meta);

    if (currentAccount.status === 'pending_invite') {
      inviteStatus.hidden = false;
      const activeInvite = snapshot.invite || null;
      if (activeInvite) {
        inviteStatus.replaceChildren(
          el('strong', 'invite-status-title', '已有有效的专属邀请码'),
          el('span', 'invite-status-meta',
            '到期时间：' + formatTime(activeInvite.expiresAt) +
            ' · 使用次数：' + Number(activeInvite.usedCount || 0) + '/' + Number(activeInvite.maxUses || 1)),
          el('span', 'invite-status-note',
            '原始邀请码只在生成时展示一次。若用户遗失，需要先撤销当前邀请码，再生成新的。')
        );
        const revokeButton = el('button', 'invite-revoke-button', '撤销当前邀请码');
        revokeButton.type = 'button';
        revokeButton.addEventListener('click', () => openAdminConfirmation({
          title: '确认撤销当前邀请码？',
          description: '即将撤销邀请码记录 ' + activeInvite.id + '。撤销后不能再次核销；如需重新授权，必须重新生成专属邀请码。',
          confirmLabel: '确认撤销',
          danger: true,
          onConfirm: async () => {
            await api('/api/admin/invites/' + encodeURIComponent(activeInvite.id) + '/revoke', 'POST', {});
            await refreshAll();
          }
        }));
        inviteStatus.appendChild(revokeButton);
      } else {
        inviteStatus.hidden = true;
        const inviteButton = el('button', 'action-button primary', '生成专属邀请码');
        inviteButton.type = 'button';
        inviteButton.addEventListener('click', () => openAdminConfirmation({
          title: '确认生成专属邀请码？',
          description: '将为待授权账号 ' + currentAccount.id + ' 生成一张绑定该账号的一次性邀请码。明文只在生成结果中展示一次，请及时复制并安全交付。',
          confirmLabel: '生成邀请码',
          danger: false,
          onConfirm: async () => {
            const created = await api('/api/admin/invites', 'POST', { targetAccountId: currentAccount.id });
            generatedCode = created.invite.code;
            $('generatedCode').textContent = generatedCode;
            $('copyInviteCode').textContent = '复制邀请码';
            $('inviteCodeSheet').hidden = false;
            $('inviteCodeSheet').scrollIntoView({ behavior: 'smooth', block: 'center' });
            await refreshAll();
          }
        }));
        actions.appendChild(inviteButton);
      }
      createActionButton('强制下线', 'danger', 'force-offline');
      createActionButton('停用账号', 'danger', 'disable');
    } else if (currentAccount.status === 'active') {
      createActionButton('强制下线', 'danger', 'force-offline');
      createActionButton('停用账号', 'danger', 'disable');
    } else if (currentAccount.status === 'disabled') {
      createActionButton('恢复授权', 'primary', 'restore');
      createActionButton('永久撤销', 'danger', 'revoke');
    } else if (currentAccount.status === 'revoked') {
      actions.appendChild(el('p', 'empty-note', '该账号已永久撤销，不能恢复。'));
    }

    if (busy) setButtonsDisabled(true);
    await loadAudit(currentAccount.id);
  }

  async function loadAudit(accountId, reset = true) {
    const requestSequence = ++auditRequestSequence;
    const list = $('auditList');
    if (reset) {
      auditNextCursor = '';
      auditHasMore = false;
      auditTotalCount = 0;
      auditLoadedCount = 0;
      list.replaceChildren(el('p', 'empty-note', '正在读取管理记录…'));
      $('auditResultCount').textContent = '正在读取…';
      $('loadMoreAudit').hidden = true;
    }
    const cursor = reset ? '' : auditNextCursor;
    const params = new URLSearchParams();
    params.set('limit', '50');
    if (cursor) params.set('cursor', cursor);
    try {
      const result = verifiedDirectoryPayload(await api(
        '/api/admin/accounts/' + encodeURIComponent(accountId) + '/audit?' + params.toString()
      ), 'records');
      if (selectedAccountId !== accountId || requestSequence !== auditRequestSequence) return;
      const records = Array.isArray(result.records) ? result.records : [];
      if (reset) list.replaceChildren();
      if (!records.length && reset) {
        list.appendChild(el('p', 'empty-note', '暂无管理操作记录。'));
      }
      records.forEach(record => {
        const item = el('div', 'audit-entry', '');
        const actionLabel = ({
          account_register: '账号注册创建',
          admin_bootstrap: '创作者首次初始化',
          disable: '停用账号',
          restore: '恢复授权',
          revoke: '永久撤销',
          invite_create: '生成专属邀请码',
          invite_redeem: '用户核销邀请码',
          invite_revoke: '撤销专属邀请码',
          login_success: '登录成功',
          login_failed: '登录失败',
          logout: '退出登录',
          session_revoke: '退出单个会话',
          sessions_revoke_others: '退出其他会话',
          session_cap_evict: '会话上限淘汰旧会话',
          session_rotate: '会话令牌轮换',
          session_idle_expire: '会话空闲过期',
          password_change: '修改密码',
          device_revoke: '移除设备',
          admin_force_offline: '管理员强制下线',
          grant_deadline: '设置授权截止时间', admin_session_revoke: '管理员退出单个会话',
          founder_sessions_revoke: '创始人其他会话撤销'
        })[record.action] || record.action;
        const actorLabel = ['invite_redeem', 'account_register', 'login_success', 'login_failed',
            'logout', 'session_revoke', 'sessions_revoke_others', 'session_cap_evict',
            'session_rotate', 'session_idle_expire', 'password_change', 'device_revoke']
            .includes(record.action)
          ? '账号 '
          : (record.action === 'admin_bootstrap' ? '系统 ' : '管理员 ');
        const actorId = record.actorAccountId ||
          (record.action === 'admin_bootstrap' ? '自动记录' : '未知');
        const subline = [
          formatTime(record.createdAt),
          actorLabel + actorId
        ];
        if (record.fromStatus && record.toStatus) {
          subline.push('状态从 ' + statusText(record.fromStatus) + ' 调整为 ' + statusText(record.toStatus));
        }
        if (record.inviteId) subline.push('邀请码记录 ' + record.inviteId);
        if (record.sourceAction === 'disable') subline.push('随账号停用自动撤销');
        if (record.sourceAction === 'revoke') subline.push('随账号永久撤销自动失效');
        if (record.expiresAt) subline.push('到期 ' + formatTime(record.expiresAt));
        if (record.maxUses != null) {
          subline.push('使用次数 ' + Number(record.usedCount || 0) + '/' + Number(record.maxUses || 1));
        }
        item.append(
          el('div', 'audit-title', actionLabel),
          el('div', 'audit-sub', subline.join(' · ')),
          el('div', 'audit-reason', record.reasonCode ? '原因码：' + record.reasonCode :
            (['invite_create', 'invite_redeem', 'invite_revoke'].includes(record.action)
              ? '仅记录授权事件和邀请码元数据，不保存邀请码明文。'
              : '仅记录动作、主体、目标与时间。'))
        );
        list.appendChild(item);
      });
      auditLoadedCount = (reset ? 0 : auditLoadedCount) + records.length;
      auditTotalCount = Number(result.page?.totalCount || 0);
      auditHasMore = Boolean(result.page?.hasMore);
      auditNextCursor = result.page?.nextCursor || '';
      $('auditResultCount').textContent = '已加载 ' + auditLoadedCount + ' / ' + auditTotalCount + ' 条管理记录';
      $('loadMoreAudit').hidden = !auditHasMore;
    } catch (error) {
      if (selectedAccountId !== accountId || requestSequence !== auditRequestSequence) return;
      if (error.code === 'ACCOUNT_DISABLED') {
        window.location.replace('/account/index.html?disabled=1');
        return;
      }
      if (isConfirmedSessionExpired(error)) {
        window.location.replace('/account/index.html?admin=1');
        return;
      }
      const message = el('p', 'empty-note', error.message || '管理记录暂时无法读取。');
      const retryButton = el('button', 'audit-retry', '重试读取');
      retryButton.type = 'button';
      retryButton.addEventListener('click', () => loadAudit(accountId, reset));
      if (reset) list.replaceChildren(message, retryButton);
      else list.append(message, retryButton);
    }
  }

  function globalAuditActionLabel(action) {
    return ({
      account_register: '账号注册创建',
      admin_bootstrap: '创作者首次初始化',
      disable: '临时停用账号',
      restore: '恢复账号',
      revoke: '永久撤销账号',
      invite_create: '生成专属邀请码',
      invite_redeem: '用户核销邀请码',
      invite_revoke: '撤销专属邀请码',
      login_success: '登录成功',
      login_failed: '登录失败',
      logout: '退出登录',
      session_revoke: '退出单个会话',
      sessions_revoke_others: '退出其他会话',
      session_cap_evict: '会话上限淘汰旧会话',
      session_rotate: '会话令牌轮换',
      session_idle_expire: '会话空闲过期',
      password_change: '修改密码',
      device_revoke: '移除设备',
      admin_force_offline: '管理员强制下线',
      grant_deadline: '设置授权截止时间', admin_session_revoke: '管理员退出单个会话',
      founder_sessions_revoke: '创始人其他会话撤销'
    })[action] || String(action || '未知操作');
  }

  function globalAuditDetailRow(label, value) {
    const row = el('div', 'global-audit-detail-row', '');
    row.append(el('span', '', label), el('span', '', value || '—'));
    return row;
  }

  function renderGlobalAuditRecord(record) {
    const item = el('details', 'global-audit-entry', '');
    const summary = el('summary', '', '');
    const actorId = String(record.actorAccountId ||
      (record.actorType === 'system' ? '自动记录' : '未知'));
    const actorName = String(record.actorUsername || '');
    const actorPrefix = record.actorType === 'account'
      ? '账号'
      : (record.actorType === 'system' ? '系统' : '管理员');
    const actorText = actorPrefix + '：' + (actorName ? actorName + ' · ' : '') + actorId;
    const targetId = String(record.targetAccountId || '未知');
    const targetName = String(record.targetUsername || '');
    const targetText = targetName ? targetName + ' · ' + targetId : targetId;
    summary.append(
      el('span', 'global-audit-title', globalAuditActionLabel(record.action)),
      el('span', 'global-audit-time', formatTime(record.createdAt)),
      el('span', 'global-audit-actor', actorText)
    );
    const detail = el('div', 'global-audit-detail', '');
    detail.append(
      globalAuditDetailRow('记录 ID', record.id),
      globalAuditDetailRow('操作人', actorText),
      globalAuditDetailRow('目标账号', targetText)
    );
    if (record.fromStatus && record.toStatus) {
      detail.append(globalAuditDetailRow(
        '状态变化',
        statusText(record.fromStatus) + ' 调整为 ' + statusText(record.toStatus)
      ));
    }
    if (record.inviteId) detail.append(globalAuditDetailRow('邀请码记录 ID', record.inviteId));
    if (record.expiresAt) detail.append(globalAuditDetailRow('邀请码到期', formatTime(record.expiresAt)));
    if (record.maxUses != null) {
      detail.append(globalAuditDetailRow(
        '使用次数',
        Number(record.usedCount || 0) + ' / ' + Number(record.maxUses || 1)
      ));
    }
    if (record.reasonCode) {
      detail.append(globalAuditDetailRow('原因码', record.reasonCode));
    }
    detail.append(el('p', 'global-audit-description',
      '审计仅包含授权事件和必要元数据，不保存邀请码明文、密码摘要或会话令牌。'));
    if (record.targetAccountId && /^MAO-[A-Z0-9]{12,24}$/.test(record.targetAccountId)) {
      const openButton = el('button', 'audit-open-account', '查看账号详情');
      openButton.type = 'button';
      openButton.addEventListener('click', () => openAccountFromInvite(record.targetAccountId));
      detail.appendChild(openButton);
    }
    item.append(summary, detail);
    return item;
  }

  async function loadGlobalAudit(reset = true) {
    const search = String($('globalAuditSearch').value || '').trim();
    const key = JSON.stringify([search, globalAuditFilter, globalAuditRange, globalAuditSince]);
    const restart = reset || key !== globalAuditDirectoryKey;
    const cursor = restart ? '' : globalAuditNextCursor;
    const requestSequence = ++globalAuditRequestSequence;
    const list = $('globalAuditList');
    if (restart) {
      globalAuditNextCursor = '';
      globalAuditHasMore = false;
      globalAuditLoadedCount = 0;
      list.replaceChildren(el('p', 'empty-note', '正在读取操作记录…'));
      $('globalAuditResultCount').textContent = '正在读取…';
      $('loadMoreGlobalAudit').hidden = true;
    }
    const params = new URLSearchParams();
    params.set('limit', '50');
    params.set('type', globalAuditFilter);
    if (search) params.set('search', search);
    if (globalAuditSince != null) params.set('since', String(globalAuditSince));
    if (cursor) params.set('cursor', cursor);
    try {
      const result = verifiedDirectoryPayload(await api('/api/admin/audit?' + params.toString()), 'records');
      if (requestSequence !== globalAuditRequestSequence) return;
      const records = Array.isArray(result.records) ? result.records : [];
      if (restart) list.replaceChildren();
      if (!records.length && restart) {
        list.appendChild(el('p', 'empty-note', '暂无符合条件的操作记录。'));
      }
      records.forEach(record => list.appendChild(renderGlobalAuditRecord(record)));
      globalAuditDirectoryKey = key;
      globalAuditLoadedCount = (restart ? 0 : globalAuditLoadedCount) + records.length;
      globalAuditTotalCount = Number(result.page?.totalCount || 0);
      globalAuditNextCursor = result.page?.nextCursor || '';
      globalAuditHasMore = Boolean(result.page?.hasMore);
      const summary = result.summary || {};
      $('globalAuditTotal').textContent = String(summary.total ?? globalAuditTotalCount);
      $('globalAuditAccountActions').textContent = String(summary.accountActions ?? '—');
      $('globalAuditInviteActions').textContent = String(summary.inviteActions ?? '—');
      $('globalAuditResultCount').textContent = '已加载 ' + globalAuditLoadedCount + ' / ' + globalAuditTotalCount + ' 条记录';
      $('loadMoreGlobalAudit').hidden = !globalAuditHasMore;
      if (busy) setButtonsDisabled(true);
    } catch (error) {
      if (requestSequence !== globalAuditRequestSequence) return;
      if (error.code === 'ACCOUNT_DISABLED') {
        window.location.replace('/account/index.html?disabled=1');
        return;
      }
      if (isConfirmedSessionExpired(error)) {
        window.location.replace('/account/index.html?admin=1');
        return;
      }
      const message = el('p', 'empty-note', error.message || '全局审计记录暂时无法读取。');
      const retry = el('button', 'audit-retry', '重新读取');
      retry.type = 'button';
      retry.addEventListener('click', () => run(() => loadGlobalAudit(true)));
      if (restart) list.replaceChildren(message, retry);
      else list.append(message, retry);
      $('globalAuditResultCount').textContent = '操作记录读取失败';
    }
  }

  function closeDetail() {
    selectedAccountId = '';
    auditRequestSequence += 1;
    accountDetailRequestSequence += 1;
    $('accountDetail').hidden = true;
  }

  $('adminConfirmCancel').addEventListener('click', closeAdminConfirmation);
  $('adminConfirmDialog').addEventListener('cancel', () => {
    pendingConfirmation = null;
  });
  $('adminConfirmSubmit').addEventListener('click', async () => {
    const confirmation = pendingConfirmation;
    if (!confirmation || busy) return;
    let completed = false;
    await run(async () => {
      await confirmation.onConfirm();
      completed = true;
    });
    if (completed && pendingConfirmation === confirmation) closeAdminConfirmation();
  });

  $('copyDetailId').addEventListener('click', async () => {
    const value = String($('detailId').textContent || '').trim();
    if (!value || value === '—') return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(value);
      $('copyDetailId').textContent = '已复制';
    } catch {
      const range = document.createRange();
      range.selectNodeContents($('detailId'));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      $('copyDetailId').textContent = '已选中 ID';
    }
  });

  $('closeDetail').addEventListener('click', closeDetail);
  $('refreshUsers').addEventListener('click', () => run(refreshAll));
  $('refreshInvites').addEventListener('click', () => run(refreshAll));
  $('loadMoreAccounts').addEventListener('click', () => run(() => loadAccountPage(false)));
  $('loadMoreInvites').addEventListener('click', () => run(() => loadInvitePage(false)));
  $('loadMoreAudit').addEventListener('click', () => {
    if (selectedAccountId) run(() => loadAudit(selectedAccountId, false));
  });
  $('accountSearch').addEventListener('input', () => {
    window.clearTimeout(accountSearchTimer);
    accountSearchTimer = window.setTimeout(() => {
      if (busy) {
        accountSearchRefreshPending = true;
        return;
      }
      run(() => loadAccountPage(true));
    }, 250);
  });
  $('inviteSearch').addEventListener('input', () => {
    window.clearTimeout(inviteSearchTimer);
    inviteSearchTimer = window.setTimeout(() => {
      if (busy) {
        inviteSearchRefreshPending = true;
        return;
      }
      run(() => loadInvitePage(true));
    }, 250);
  });
  $('globalAuditSearch').addEventListener('input', () => {
    window.clearTimeout(globalAuditSearchTimer);
    globalAuditSearchTimer = window.setTimeout(() => {
      if (busy) {
        globalAuditSearchRefreshPending = true;
        return;
      }
      run(() => loadGlobalAudit(true));
    }, 250);
  });
  document.querySelectorAll('[data-audit-filter]').forEach(button => {
    button.addEventListener('click', () => {
      globalAuditFilter = button.dataset.auditFilter || 'all';
      document.querySelectorAll('[data-audit-filter]').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (busy) {
        globalAuditSearchRefreshPending = true;
        return;
      }
      run(() => loadGlobalAudit(true));
    });
  });
  document.querySelectorAll('[data-audit-range]').forEach(button => {
    button.addEventListener('click', () => {
      globalAuditRange = button.dataset.auditRange || 'all';
      if (globalAuditRange === 'today') {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        globalAuditSince = start.getTime();
      } else if (globalAuditRange === '7d') {
        globalAuditSince = Date.now() - 7 * 24 * 60 * 60 * 1000;
      } else {
        globalAuditSince = null;
      }
      document.querySelectorAll('[data-audit-range]').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (busy) {
        globalAuditSearchRefreshPending = true;
        return;
      }
      run(() => loadGlobalAudit(true));
    });
  });
    $('refreshGlobalAudit').addEventListener('click', () => run(() => loadGlobalAudit(true)));
  $('loadMoreGlobalAudit').addEventListener('click', () => run(() => loadGlobalAudit(false)));

  document.querySelectorAll('[data-account-filter]').forEach(button => {
    button.addEventListener('click', () => {
      accountFilter = button.dataset.accountFilter || 'all';
      document.querySelectorAll('[data-account-filter]').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (busy) {
        accountSearchRefreshPending = true;
        return;
      }
      run(() => loadAccountPage(true));
    });
  });
  document.querySelectorAll('[data-invite-filter]').forEach(button => {
    button.addEventListener('click', () => {
      inviteFilter = button.dataset.inviteFilter || 'all';
      document.querySelectorAll('[data-invite-filter]').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (busy) {
        inviteSearchRefreshPending = true;
        return;
      }
      run(() => loadInvitePage(true));
    });
  });

  function activateTab(name) {
    const selected = ['overview', 'users', 'invites', 'audit', 'settings'].includes(name) ? name : 'overview';
    document.querySelectorAll('[data-tab]').forEach(item => {
      item.classList.toggle('active', item.dataset.tab === selected);
      if (item.dataset.tab === selected) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    $('overviewView').hidden = selected !== 'overview';
    $('usersView').hidden = selected !== 'users';
    $('invitesView').hidden = selected !== 'invites';
    $('auditView').hidden = selected !== 'audit';
    $('settingsView').hidden = selected !== 'settings';
    closeDetail();
  }

  function openAccountFromInvite(accountId) {
    activateTab('users');
    accountFilter = 'all';
    // Search by permanent ID on the server so older accounts outside the
    // currently loaded pages can still be opened from their invitation record.
    $('accountSearch').value = accountId;
    document.querySelectorAll('[data-account-filter]').forEach(item => {
      const active = item.dataset.accountFilter === 'all';
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    run(async () => {
      await loadAccountPage(true);
      if (!accounts.some(account => account.id === accountId)) {
        showError('暂时找不到这位账号，请重新检查后再打开详情。',
          () => openAccountFromInvite(accountId));
        return;
      }
      await openAccount(accountId);
    });
  }

  document.querySelectorAll('[data-tab]').forEach(button => {
    button.addEventListener('click', () => {
      const tab = button.dataset.tab;
      activateTab(tab);
      if (tab === 'audit') {
        if (busy) globalAuditSearchRefreshPending = true;
        else run(() => loadGlobalAudit(true));
      }
      if (tab === 'overview' && !busy) run(loadOverviewDetails);
    });
  });

  $('overviewRefresh').addEventListener('click', () => run(async () => {
    await refreshAll();
    await loadOverviewDetails();
  }));
  $('overviewOpenPending').addEventListener('click', () => {
    document.querySelector('[data-tab="users"]').click();
    document.querySelector('[data-account-filter="pending_invite"]').click();
  });
  document.querySelectorAll('[data-overview-target]').forEach(button => {
    button.addEventListener('click', () => {
      const tab = document.querySelector('[data-tab="' + button.dataset.overviewTarget + '"]');
      if (tab) tab.click();
    });
  });
  document.querySelectorAll('[data-overview-period]').forEach(button => {
    button.addEventListener('click', () => {
      overviewPeriod = button.dataset.overviewPeriod === 'today' ? 'today' : '7d';
      document.querySelectorAll('[data-overview-period]').forEach(item => {
        const active = item === button;
        item.classList.toggle('active', active);
        item.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      if (!busy) run(loadOverviewDetails);
    });
  });

  $('closeCodeSheet').addEventListener('click', () => {
    generatedCode = '';
    $('generatedCode').textContent = '';
    $('inviteCodeSheet').hidden = true;
  });
  $('copyInviteCode').addEventListener('click', async () => {
    if (!generatedCode) return;
    try {
      await navigator.clipboard.writeText(generatedCode);
      $('copyInviteCode').textContent = '已复制';
    } catch {
      $('copyInviteCode').textContent = '请手动复制上方邀请码';
    }
  });

  async function init() {
    if (initializing) return;
    initializing = true;
    let sessionVerified = false;
    try {
      // A direct external link may open in a separate browser cookie jar.
      // Refuse private API reads until the Worker has injected a verified page
      // scope. Neither a query parameter nor local storage can replace it.
      const pageAccountId = pageAccountContext();
      if (!pageAccountId) {
        const error = new Error('管理中心缺少服务器注入的账号上下文。');
        error.code = 'ACCOUNT_CONTEXT_REQUIRED';
        throw error;
      }
      const me = await api('/api/accounts/me');
      const account = me.account;
      if (!account || typeof account.id !== 'string' ||
          typeof account.role !== 'string' || typeof account.status !== 'string') {
        throw new Error('账号服务暂时未返回可验证的登录状态，请重新检查。');
      }
      if (account.id !== pageAccountId || pageAccountContext() !== pageAccountId) {
        const error = new Error('管理中心账号上下文与当前登录账号不一致。');
        error.code = 'ACCOUNT_CONTEXT_CHANGED';
        throw error;
      }
      if (account.role !== 'super_admin' || account.status !== 'active') {
        window.location.replace('/account/index.html?admin=1');
        return;
      }
      sessionVerified = true;
      await refreshAll();
      const requested = new URLSearchParams(window.location.search).get('tab');
      if (['users', 'invites', 'audit', 'settings'].includes(requested)) {
        activateTab(requested);
        if (requested === 'audit') await loadGlobalAudit(true);
      } else await loadOverviewDetails();
      hideError();
    } catch (error) {
      if (error.code === 'ACCOUNT_DISABLED') {
        window.location.replace('/account/index.html?disabled=1');
        return;
      }
      if (isConfirmedSessionExpired(error)) {
        window.location.replace('/account/index.html?admin=1');
        return;
      }
      if (!sessionVerified) {
        $('accountResultCount').textContent = '管理员身份尚未核对';
        $('inviteResultCount').textContent = '管理员身份尚未核对';
        $('accountsList').replaceChildren(el('p', 'empty-note', '暂时无法确认管理员身份，请重试。'));
        $('invitesList').replaceChildren(el('p', 'empty-note', '暂时无法确认管理员身份，请重试。'));
      }
      showError(
        error.message || '暂时无法连接服务器，管理员身份尚未重新验证。管理数据尚未加载，请重试。',
        () => init()
      );
    } finally {
      initializing = false;
    }
  }

  init();
})();
