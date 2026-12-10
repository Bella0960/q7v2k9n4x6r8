(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  let currentAccount = null;
  let currentSessionId = '';
  let busy = false;
  let pendingAccountAction = null;
  const busyButtonState = new WeakMap();

  function currentDeviceAuthHeader() {
    try {
      const device = JSON.parse(localStorage.getItem('cloud_device_v1') || 'null');
      if (!device || typeof device.deviceId !== 'string' || typeof device.secret !== 'string' ||
          !/^[A-Za-z0-9_-]{16,64}$/.test(device.deviceId) ||
          !/^[A-Za-z0-9_-]{32,128}$/.test(device.secret)) return {};
      return { 'x-device-auth': device.deviceId + '.' + device.secret };
    } catch {
      return {};
    }
  }

  async function api(path, method = 'GET', body = null) {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: Object.assign(
        body ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'application/json' },
        currentDeviceAuthHeader()
      ),
      body: body ? JSON.stringify(body) : undefined
    });
    let payload = {};
    try { payload = await response.json(); } catch {}
    if (!response.ok || payload.ok === false) {
      const error = new Error(payload.error?.message || '请求失败，请稍后再试');
      error.code = payload.error?.code || 'REQUEST_FAILED';
      error.status = response.status;
      throw error;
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

  function textElement(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = String(value == null ? '' : value);
    return node;
  }

  function openAccountActionConfirmation(options) {
    const dialog = $('accountActionDialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
      showError('当前浏览器不支持安全确认弹窗，操作已阻止。请更新浏览器后重试。');
      return false;
    }
    pendingAccountAction = options;
    $('accountActionTitle').textContent = options.title;
    $('accountActionDescription').textContent = options.description;
    $('accountActionConfirm').textContent = options.confirmLabel || '确认操作';
    dialog.showModal();
    $('accountActionCancel').focus();
    return true;
  }

  function closeAccountActionConfirmation() {
    pendingAccountAction = null;
    const dialog = $('accountActionDialog');
    if (dialog?.open) dialog.close();
  }

  function showError(message) {
    let node = $('pageError');
    if (!node) {
      node = textElement('p', 'page-error', '');
      node.id = 'pageError';
      document.querySelector('.manage-shell').prepend(node);
    }
    node.textContent = message;
  }

  function setButtonsDisabled(disabled) {
    document.querySelectorAll('button').forEach(button => {
      if (disabled) {
        if (!busyButtonState.has(button)) busyButtonState.set(button, button.disabled);
        button.disabled = true;
      } else if (busyButtonState.has(button)) {
        button.disabled = busyButtonState.get(button);
        busyButtonState.delete(button);
      }
    });
  }

  function showDisabled() {
    window.location.replace('/account/index.html?disabled=1');
  }

  function addItem(container, kind, title, detail, actionText, onAction, current = false) {
    const row = textElement('div', kind === 'device' ? 'device-item' : 'session-item', '');
    const kindLabel = textElement('span', 'item-kind', kind === 'device' ? '[ DEVICE ]' : '[ SESSION ]');
    kindLabel.setAttribute('aria-hidden', 'true');
    const main = textElement('div', 'item-main', '');
    main.appendChild(textElement('div', 'item-title', title));
    main.appendChild(textElement('div', 'item-sub', detail));
    row.append(kindLabel, main);
    if (current) {
      row.appendChild(textElement('span', 'current-label', '[ CURRENT ]'));
    } else if (actionText && typeof onAction === 'function') {
      const button = textElement('button', 'item-action danger', '[ REVOKE ]');
      button.type = 'button';
      button.setAttribute('aria-label', actionText + '：' + title);
      button.addEventListener('click', onAction);
      row.appendChild(button);
    }
    container.appendChild(row);
  }

  function renderDevices(devices) {
    const list = $('devicesList');
    list.replaceChildren();
    const active = devices.filter(item => !item.revokedAt);
    if (!active.length) {
      list.appendChild(textElement('p', 'empty-note', '暂无已授权设备。登录后可在这里管理设备。'));
    }
    const currentDeviceKnown = active.some(item => item.current === true);
    if (active.length && !currentDeviceKnown) {
      list.appendChild(textElement('p', 'empty-note', '当前设备尚未通过本机凭据核验；为避免误撤销，不会开放设备撤销操作。'));
    }
    devices.forEach(device => {
      const label = device.label || device.platform || 'MAO 设备';
      const detail = (device.platform || '设备') + ' · 最近活动 ' + formatTime(device.lastSeenAt);
      if (device.revokedAt) {
        const row = textElement('div', 'device-item', '');
        row.appendChild(textElement('span', 'item-kind', '[ DEVICE ]'));
        const main = textElement('div', 'item-main', '');
        main.append(textElement('div', 'item-title', label), textElement('div', 'item-sub', detail));
        row.append(main, textElement('span', 'item-state', '[ REVOKED ]'));
        list.appendChild(row);
        return;
      }
      if (device.current === true) {
        addItem(list, 'device', label, detail, '', null, true);
      } else if (currentDeviceKnown) {
        addItem(list, 'device', label, detail, '移除此设备', () => {
          openAccountActionConfirmation({
            title: '确认撤销这台设备？',
            description: '设备 ' + label + ' 的授权、明确关联的登录会话、云端订阅与待执行任务将一并撤销。旧会话若显示设备未关联，需要在登录会话中单独撤销。此操作不可直接恢复。',
            confirmLabel: '[ REVOKE ]',
            onConfirm: async () => {
              const result = await api('/api/accounts/devices/' + encodeURIComponent(device.id) + '/revoke', 'POST', {});
              await refreshSecurity();
              $('accountPageStatus').textContent = Number(result.sessionsRevoked || 0) > 0
                ? '设备已撤销，' + Number(result.sessionsRevoked) + ' 个关联登录会话已强制退出。'
                : '设备授权已撤销；没有关联登录会话。旧会话请在登录会话中单独撤销。';
            }
          });
        });
      } else {
        const row = textElement('div', 'device-item', '');
        row.appendChild(textElement('span', 'item-kind', '[ DEVICE ]'));
        const main = textElement('div', 'item-main', '');
        main.append(textElement('div', 'item-title', label), textElement('div', 'item-sub', detail));
        row.append(main, textElement('span', 'item-state', '[ UNVERIFIED ]'));
        list.appendChild(row);
      }
    });
  }

  function renderSessions(sessions) {
    const list = $('sessionsList');
    list.replaceChildren();
    if (!sessions.length) {
      list.appendChild(textElement('p', 'empty-note', '暂无登录会话记录。'));
      return;
    }
    sessions.forEach(session => {
      const deviceDetail = session.deviceLabel ? ' · 设备 ' + session.deviceLabel : ' · 设备未关联';
      const detail = '最近使用 ' + formatTime(session.lastUsedAt) + ' · 到期 ' + formatTime(session.expiresAt) + deviceDetail;
      if (session.revokedAt || session.expired) {
        const row = textElement('div', 'session-item', '');
        row.appendChild(textElement('span', 'item-kind', '[ SESSION ]'));
        const main = textElement('div', 'item-main', '');
        const status = session.revokedAt ? '已退出的登录会话' : '已过期的登录会话';
        main.append(textElement('div', 'item-title', status), textElement('div', 'item-sub', detail));
        row.append(main, textElement('span', 'item-state', '[ CLOSED ]'));
        list.appendChild(row);
        return;
      }
      addItem(list, 'session', '登录会话', detail, '退出此会话', () => {
        openAccountActionConfirmation({
          title: '确认撤销此登录会话？',
          description: '该会话撤销后，对应设备需要重新登录。当前页面所在的会话不会受到影响。',
          confirmLabel: '[ REVOKE ]',
          onConfirm: async () => {
            const result = await api('/api/accounts/sessions/' + encodeURIComponent(session.id) + '/revoke', 'POST', {});
            if (result.current) {
              window.location.replace('/account/index.html');
              return;
            }
            await refreshSecurity();
          }
        });
      }, session.current);
    });
  }

  async function refreshSecurity() {
    const result = await api('/api/accounts/security');
    currentSessionId = result.currentSessionId || '';
    renderDevices(Array.isArray(result.devices) ? result.devices : []);
    renderSessions(Array.isArray(result.sessions) ? result.sessions : []);
    syncAccordionHeight('devicesList');
    syncAccordionHeight('sessionsList');
    if (busy) setButtonsDisabled(true);
  }

  async function runAction(action, onError = null) {
    if (busy) return false;
    busy = true;
    setButtonsDisabled(true);
    let succeeded = false;
    try {
      await action();
      succeeded = true;
    } catch (error) {
      if (error.code === 'ACCOUNT_DISABLED') {
        showDisabled();
        return false;
      }
      if ($('accountActionDialog')?.open) closeAccountActionConfirmation();
      if (typeof onError === 'function') onError(error);
      else showError(error.message || '操作失败，请稍后重试');
    } finally {
      busy = false;
      setButtonsDisabled(false);
    }
    return succeeded;
  }

  let emailChangeAllowed = false;
  let emailSendCooldown = 0;
  let emailSendTimer = null;

  function syncAccordionHeight(panelId) {
    const panel = $(panelId);
    const trigger = panelId === 'devicesList' ? $('devicesToggle') : $('sessionsToggle');
    if (!panel || !trigger || trigger.getAttribute('aria-expanded') !== 'true') return;
    panel.style.maxHeight = panel.scrollHeight + 'px';
  }

  function setupAccordion(triggerId, panelId, stateId) {
    const trigger = $(triggerId);
    const panel = $(panelId);
    const state = $(stateId);
    if (!trigger || !panel || !state) return;
    panel.hidden = true;
    panel.style.maxHeight = '0px';
    panel.addEventListener('transitionend', event => {
      if (event.propertyName !== 'max-height') return;
      if (trigger.getAttribute('aria-expanded') === 'true') {
        panel.style.maxHeight = 'none';
      } else {
        panel.hidden = true;
      }
    });
    trigger.addEventListener('click', () => {
      const expand = trigger.getAttribute('aria-expanded') !== 'true';
      trigger.setAttribute('aria-expanded', String(expand));
      panel.setAttribute('aria-hidden', String(!expand));
      state.textContent = expand ? '[ OPEN ]' : '[ CLOSED ]';
      if (expand) {
        panel.hidden = false;
        panel.style.maxHeight = '0px';
        requestAnimationFrame(() => { panel.style.maxHeight = panel.scrollHeight + 'px'; });
      } else {
        panel.style.maxHeight = panel.scrollHeight + 'px';
        requestAnimationFrame(() => { panel.style.maxHeight = '0px'; });
        trigger.focus();
      }
    });
  }

  function closeEmailBindingDialog() {
    const dialog = $('emailBindingDialog');
    if (dialog?.open) dialog.close();
    if (emailSendTimer) window.clearInterval(emailSendTimer);
    emailSendTimer = null;
    emailSendCooldown = 0;
    $('sendEmailCode').textContent = '[ SEND CODE ]';
    $('sendEmailCode').disabled = false;
  }

  function openEmailBindingDialog() {
    const dialog = $('emailBindingDialog');
    if (!dialog || typeof dialog.showModal !== 'function') {
      showError('当前浏览器不支持安全编辑浮层，邮箱修改已停止。');
      return;
    }
    $('emailBindingForm').hidden = !emailChangeAllowed;
    $('confirmEmailBinding').hidden = !emailChangeAllowed;
    $('emailBindingNotice').hidden = emailChangeAllowed;
    $('emailBindingNotice').textContent = emailChangeAllowed
      ? ''
      : '当前账号由统一身份服务管理。邮箱变更尚未开放到此入口，因此不会接受本地修改或显示虚假成功状态。';
    $('emailBindingMessage').textContent = '';
    $('emailBindingInput').value = currentAccount?.qqEmail || '';
    $('emailBindingCode').value = '';
    dialog.showModal();
    if (emailChangeAllowed) $('emailBindingInput').focus();
    else $('cancelEmailBinding').focus();
  }

  function startEmailSendCooldown(seconds) {
    if (emailSendTimer) window.clearInterval(emailSendTimer);
    emailSendCooldown = Math.max(1, Number(seconds) || 60);
    const button = $('sendEmailCode');
    button.disabled = true;
    const tick = () => {
      button.textContent = '[ WAIT ' + emailSendCooldown + 'S ]';
      emailSendCooldown -= 1;
      if (emailSendCooldown < 0) {
        window.clearInterval(emailSendTimer);
        emailSendTimer = null;
        button.disabled = false;
        button.textContent = '[ SEND CODE ]';
      }
    };
    tick();
    emailSendTimer = window.setInterval(tick, 1000);
  }

  async function sendEmailChangeCode() {
    const email = $('emailBindingInput').value.trim();
    if (!email) {
      $('emailBindingMessage').textContent = '请先填写 QQ 邮箱地址。';
      return;
    }
    $('sendEmailCode').disabled = true;
    $('emailBindingMessage').textContent = '正在发送验证码…';
    try {
      const result = await api('/api/accounts/email/change/send', 'POST', { qqEmail: email });
      $('emailBindingMessage').textContent = '验证码已发送，请在 5 分钟内完成验证。';
      startEmailSendCooldown(result.retryAfter || 60);
    } catch (error) {
      $('sendEmailCode').disabled = false;
      $('emailBindingMessage').textContent = error.message || '验证码发送失败。';
    }
  }

  async function confirmEmailChange(event) {
    event.preventDefault();
    if (!emailChangeAllowed) return;
    const email = $('emailBindingInput').value.trim();
    const emailCode = $('emailBindingCode').value.trim();
    $('confirmEmailBinding').disabled = true;
    $('emailBindingMessage').textContent = '正在核验邮箱归属…';
    try {
      const result = await api('/api/accounts/email/change/confirm', 'POST', { qqEmail: email, emailCode });
      if (!result.changed || !result.account) throw new Error('服务器未确认邮箱修改，绑定信息保持不变。');
      currentAccount = result.account;
      $('profileEmail').textContent = currentAccount.qqEmail
        ? currentAccount.qqEmail + (currentAccount.qqEmailVerified ? ' · 已验证' : ' · 未验证')
        : '未绑定';
      closeEmailBindingDialog();
      $('accountPageStatus').textContent = '邮箱已完成验证并更新。';
      $('accountPageStatus').className = 'inline-message success';
    } catch (error) {
      $('emailBindingMessage').textContent = error.message || '邮箱验证失败，原绑定信息未更改。';
    } finally {
      $('confirmEmailBinding').disabled = false;
    }
  }

  async function init() {
    try {
      const [me, security] = await Promise.all([
        api('/api/accounts/me'),
        api('/api/accounts/security')
      ]);
      currentAccount = me.account;
      currentSessionId = security.currentSessionId || '';
      emailChangeAllowed = me.capabilities?.emailChange === true;
      if (!currentAccount || currentAccount.status !== 'active') {
        if (currentAccount?.status === 'disabled' || currentAccount?.status === 'revoked') return showDisabled();
        return window.location.replace('/account/index.html');
      }
      $('accountId').textContent = currentAccount.id;
      $('profileId').textContent = currentAccount.id;
      $('accountUsername').textContent = currentAccount.username;
      $('profileUsername').textContent = currentAccount.username;
      $('profileEmail').textContent = currentAccount.qqEmail
        ? currentAccount.qqEmail + (currentAccount.qqEmailVerified ? ' · 已验证' : ' · 未验证')
        : '未绑定';
      $('accountStatus').textContent = '已授权';
      renderDevices(security.devices || []);
      renderSessions(security.sessions || []);
    } catch (error) {
      if (error.code === 'ACCOUNT_DISABLED') return showDisabled();
      if (error.status === 401) return window.location.replace('/account/index.html');
      showError(error.message || '暂时无法读取账号信息，请检查网络后重试。');
    }
  }

  $('copyId').addEventListener('click', async () => {
    if (!currentAccount?.id) return;
    try {
      await navigator.clipboard.writeText(currentAccount.id);
      $('copyId').textContent = '已复制';
    } catch {
      $('copyId').textContent = currentAccount.id;
    }
  });

  $('passwordForm').addEventListener('submit', event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      currentPassword: String(form.get('currentPassword') || ''),
      newPassword: String(form.get('newPassword') || ''),
      confirmPassword: String(form.get('confirmPassword') || '')
    };
    $('passwordMessage').textContent = '';
    $('passwordMessage').className = 'inline-message';
    const formElement = event.currentTarget;
    runAction(async () => {
      const result = await api('/api/accounts/password/change', 'POST', body);
      formElement.reset();
      $('passwordMessage').textContent = result.changed ? '密码已更新，其他登录会话已退出。' : '密码没有修改。';
      await refreshSecurity();
    }, error => {
      $('passwordMessage').textContent = error.message || '密码修改失败。';
      $('passwordMessage').className = 'inline-message error';
    });
  });

  $('accountActionCancel').addEventListener('click', closeAccountActionConfirmation);
  $('accountActionDialog').addEventListener('cancel', () => {
    pendingAccountAction = null;
  });
  $('accountActionConfirm').addEventListener('click', async () => {
    const action = pendingAccountAction;
    if (!action || busy) return;
    const success = await runAction(action.onConfirm);
    if (success && pendingAccountAction === action) closeAccountActionConfirmation();
  });

  $('logoutButton').addEventListener('click', () => {
    runAction(async () => {
      await api('/api/accounts/logout', 'POST', {});
      window.location.replace('/account/index.html');
    });
  });

  setupAccordion('devicesToggle', 'devicesList', 'devicesState');
  setupAccordion('sessionsToggle', 'sessionsList', 'sessionsState');
  const initialHash = window.location.hash;
  if (initialHash === '#devicesList' || initialHash === '#sessionsList') {
    const deviceTarget = initialHash === '#devicesList';
    const trigger = $(deviceTarget ? 'devicesToggle' : 'sessionsToggle');
    const panel = $(deviceTarget ? 'devicesList' : 'sessionsList');
    trigger.click();
    window.setTimeout(() => panel.scrollIntoView({ behavior: 'smooth', block: 'start' }), 360);
  } else if (initialHash === '#passwordForm') {
    window.setTimeout(() => $('passwordForm').scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }
  $('emailBindingButton').addEventListener('click', openEmailBindingDialog);
  $('sendEmailCode').addEventListener('click', sendEmailChangeCode);
  $('emailBindingForm').addEventListener('submit', confirmEmailChange);
  $('cancelEmailBinding').addEventListener('click', closeEmailBindingDialog);
  $('emailBindingDialog').addEventListener('cancel', () => {
    if (emailSendTimer) window.clearInterval(emailSendTimer);
    emailSendTimer = null;
    emailSendCooldown = 0;
    $('sendEmailCode').disabled = false;
    $('sendEmailCode').textContent = '[ SEND CODE ]';
  });

  init();
})();
