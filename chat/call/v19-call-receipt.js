// V19 single-role calls own their receipt. Other callers retain the legacy handoff.
(function (global) {
  'use strict';
  var query = new URLSearchParams(location.search);
  if (query.get('source') !== 'v19' || query.get('group') === '1') return;
  var id = query.get('id');
  var requestedType = query.get('type');
  var type = requestedType === 'voice' || requestedType === 'video' ? requestedType
    : (location.pathname.endsWith('/call-ui.html') ? 'voice' : 'video');
  var started = null;
  var record = null;
  var saving = false;
  var callId = String(query.get('callId') || ('call_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)));
  function elapsed() {
    return started === null ? 0 : Math.max(0, Math.floor((Date.now() - started) / 1000));
  }
  function pad(value) { return String(value).padStart(2, '0'); }

  global.MaoCallReceipt = {
    connected: function () {
      if (started === null && !record) started = Date.now();
    },
    elapsed: elapsed,
    finish: async function () {
      if (saving) return false;
      saving = true;
      try {
        if (!record) {
          var duration = elapsed();
          record = {
            callId: callId,
            role: 'user', type: 'call', time: Date.now(),
            mid: 'call_' + callId,
            call: {
              type: type, callId: callId, sessionId: callId,
              connected: started !== null, duration: duration,
              text: started === null ? '已取消' : '通话时长 ' + pad(Math.floor(duration / 60)) + ':' + pad(duration % 60)
            }
          };
        }
        var roles = JSON.parse(localStorage.getItem('ai_custom_characters') || '[]');
        if (!id || !Array.isArray(roles) || !roles.some(function (r) { return r && String(r.id) === id; })) {
          throw new Error('ROLE_UNAVAILABLE');
        }
        var duplicate = false;
        var saved = await global.ChatHistoryAtomic.appendManyIf(id, [record], function (latest) {
          duplicate = Array.isArray(latest) && latest.some(function (m) {
            return m && (String(m.callId || '') === callId || String(m.mid || '') === record.mid ||
              (m.call && (String(m.call.callId || '') === callId || String(m.call.sessionId || '') === callId)));
          });
          return !duplicate;
        }, []);
        if (!saved || (!saved.ok && !duplicate)) throw new Error('SAVE_FAILED');
        location.replace('../v21/r21.html?' + new URLSearchParams({chat: id, type: 'role'}));
        return true;
      } catch (_) {
        saving = false;
        alert('通话记录未保存，请检查角色和存储空间后再次点击挂断重试。');
        return false;
      }
    }
  };
})(window);
