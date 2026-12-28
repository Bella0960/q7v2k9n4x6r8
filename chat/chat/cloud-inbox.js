const roleId = new URLSearchParams(location.search).get('id') || '';
const scope = window.__MAO_ACCOUNT_SCOPE__;
const status = document.querySelector('#status');
const role = '/api/characters/' + encodeURIComponent(roleId);
const autonomy = '/api/autonomy/characters/' + encodeURIComponent(roleId);
const buttons = document.querySelectorAll('button');
let device;
let nameBackfilled = false;
const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2, '0')).join('');

async function api(path, method = 'GET', body) {
  const headers = { 'x-mao-account-context': scope.accountId };
  if (device) headers['x-device-auth'] = device.deviceId + '.' + device.secret;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(path, { method, headers, cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || '云端服务暂不可用');
  return data;
}

let enrollment;
function enroll() {
  if (enrollment) return enrollment;
  enrollment = navigator.locks.request('mao-cloud-device:' + scope.accountId, async () => {
    device = JSON.parse(localStorage.getItem('mao.cloud.device') || 'null');
    if (!device) {
      device = { deviceId: nonce(), secret: nonce() };
      localStorage.setItem('mao.cloud.device', JSON.stringify(device));
    }
    await api('/api/devices/register', 'POST', device);
  }).catch(error => { enrollment = null; throw error; });
  return enrollment;
}

async function refresh() {
  if (!device) return;
  await navigator.locks.request('mao-cloud-inbox:' + scope.accountId + ':' + roleId, async () => {
    const key = 'mao.cloud.inbox:' + roleId;
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    let cursor = null;
    do {
      const query = cursor ? '?' + new URLSearchParams({
        afterCreatedAt: cursor.createdAt, afterId: cursor.id
      }) : '';
      const { messages, nextCursor } = await api(role + '/outbound' + query);
      for (const message of messages) {
        if (!/^[A-Za-z0-9_-]{16,128}$/.test(message.serverMessageId) ||
            message.payload?.type !== 'text' || typeof message.payload.text !== 'string') continue;
        if (!Object.hasOwn(saved, message.serverMessageId)) {
          saved[message.serverMessageId] = message.payload.text;
          localStorage.setItem(key, JSON.stringify(saved));
        }
        await api(role + '/outbound/' + message.serverMessageId + '/ack', 'POST');
      }
      cursor = nextCursor;
    } while (cursor);
    document.querySelector('#messages').replaceChildren(...Object.values(saved).map(text => {
      const item = document.createElement('li');
      item.textContent = text;
      return item;
    }));
  });
}

function perform(action) {
  for (const button of buttons) button.disabled = true;
  Promise.resolve().then(action).catch(error => { status.textContent = error.message; })
    .finally(() => { for (const button of buttons) button.disabled = false; });
}

const targetAccount = new URLSearchParams(location.search).get('account');
if (!scope?.ready || !roleId || !navigator.locks || (targetAccount && targetAccount !== scope.accountId)) {
  status.textContent = '请登录后从角色聊天进入。';
  for (const button of buttons) button.disabled = true;
} else {
  document.querySelector('#back').href = './chat-detail.html?id=' + encodeURIComponent(roleId);
  document.querySelector('#consent').addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    perform(async () => {
      const description = data.get('description').trim();
      if (!description || data.get('start') === data.get('end')) throw new Error('请填写简介和有效时段');
      await enroll();
      const current = await api(role + '/cloud-context');
      await api(role + '/schedule', 'PUT', {
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        schedule: { active: [{ start: data.get('start'), end: data.get('end') }] }
      });
      const { version } = await api(role + '/context-version', 'POST', { eventId: nonce() });
      await api('/api/autonomy/global', 'PUT', { enabled: true });
      await api(autonomy, 'PUT', { enabled: true });
      const enteredName = String(data.get('characterName') || '').trim();
      // If the stored name was never backfilled into the form, an empty
      // input means "not shown", not "clear it" — preserve the stored
      // name instead of overwriting it with ''. After a successful
      // backfill, clearing the field is an explicit user action.
      const characterName = enteredName ||
        (nameBackfilled ? '' : String(current.characterName || ''));
      await api(role + '/cloud-context', 'PUT', { baseRevision: current.revision, contextVersion: version, description, characterName });
      await api(autonomy + '/activities', 'POST', { contextVersion: version });
      status.textContent = '问候已排队。你可以关闭网页。';
    });
  });
  document.querySelector('#disable').onclick = () => perform(async () => {
    await enroll();
    const { revision } = await api(role + '/cloud-context');
    await api(role + '/cloud-context', 'PUT', { baseRevision: revision, contextVersion: 0, description: '' });
    status.textContent = '已关闭该角色的云端生成。';
  });
  document.querySelector('#subscribe').onclick = () => perform(async () => {
    if (await Notification.requestPermission() !== 'granted') throw new Error('浏览器尚未允许通知');
    await enroll();
    const { publicKey } = await api('/api/push/config');
    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const keyBytes = Uint8Array.from(
      atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - publicKey.length % 4) % 4)),
      c => c.charCodeAt(0));
    const subscription = await registration.pushManager.getSubscription() ||
      await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes });
    await api('/api/push/subscriptions', 'POST', { subscription: subscription.toJSON() });
    status.textContent = '已开启该设备的通知。';
  });
  document.querySelector('#unsubscribe').onclick = () => perform(async () => {
    await enroll();
    await api('/api/push/unsubscribe', 'POST', {});
    const registration = await navigator.serviceWorker.getRegistration('/');
    await (await registration?.pushManager.getSubscription())?.unsubscribe();
    status.textContent = '已关闭该设备的通知。';
  });
  document.querySelector('#sync').onclick = () => perform(async () => {
    await enroll();
    await refresh();
    status.textContent = '云端消息已同步。';
  });
  window.addEventListener('online', () => {
    if (device && scope.ready) perform(refresh);
  });
  perform(async () => {
    device = JSON.parse(localStorage.getItem('mao.cloud.device') || 'null');
    if (device) {
      try {
        const current = await api(role + '/cloud-context');
        const nameInput = document.querySelector('input[name="characterName"]');
        if (nameInput && !nameInput.value && current.characterName) {
          nameInput.value = current.characterName;
        }
        nameBackfilled = true;
      } catch (error) { /* submit path preserves the stored name */ }
    }
    await refresh();
  });
}
