// V35 invitation fragment. Only the authenticated domain service may decide an invitation.
(function () {
'use strict';
const css = `:host{
  --paper:#f7f7f7;--ink:#111;--body:#333;--muted:#999;--faint:#b5b5b5;--line:#eaeaea;--rule:#d0d0d0;--accent:#886060;
  --serif:"Songti SC","STSong","Noto Serif SC","Noto Serif CJK SC","SimSun",serif;
  --mono:"Courier New",monospace;
  --sans:"Helvetica Neue","PingFang SC","Hiragino Sans GB",sans-serif;
  --ease:cubic-bezier(.34,1.56,.64,1);
  --route-ease:cubic-bezier(.25,.8,.25,1);
display:flex;flex-direction:column;width:100%;min-width:0;font-family:var(--sans);color:var(--ink)}
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
button,input,textarea{font:inherit;color:inherit}
button{border:0;background:none;cursor:pointer;text-align:left;transition:color .22s var(--route-ease)}
button:active{color:var(--accent)}
button:focus-visible{outline:none;text-decoration:underline;text-underline-offset:4px;text-decoration-color:#999}
.msg-row{
  display:flex;flex-direction:column;gap:7px;max-width:88%;min-width:0
}
.msg-row.left{align-self:flex-start;align-items:flex-start;text-align:left}
.msg-row.right{align-self:flex-end;align-items:flex-end;text-align:right}
.msg-row.invite{max-width:88%;width:auto;gap:0}
.card{
  position:relative;width:248px;max-width:100%;
  padding:10px 14px 8px;
  background:transparent;
  text-align:left;
  animation:cardIn .42s var(--route-ease) both
}
@keyframes cardIn{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}

.s4-head{display:flex;align-items:center;gap:0;margin-bottom:6px}
.s4-av{
  position:relative;width:27px;height:29px;flex-shrink:0;
  background:#fff;padding:2px;border:1px solid #ececec;
  transform:rotate(-3deg);transition:transform .35s var(--route-ease)
}
.s4-av.right{transform:rotate(3deg);margin-left:-6px}
.s4-av .img{
  width:100%;height:100%;background-size:cover;background-position:center;
  filter:grayscale(1) contrast(1.08);transition:filter .35s var(--route-ease)
}
.card.accepted .s4-av.left{transform:rotate(-1deg) translateY(-2px)}
.card.accepted .s4-av.right{transform:rotate(1deg) translateY(-2px)}
.card.accepted .s4-av .img{filter:grayscale(.35) contrast(1.08)}
.card.declined .s4-av{opacity:.55}

.s4-names{
  font:11px var(--serif);letter-spacing:1.8px;color:#777;
  margin-left:9px;white-space:nowrap
}
.s4-names .slash{color:#d0d0d0;margin:0 3px}

.s4-copy{
  font:11px/1.85 var(--serif);letter-spacing:1.1px;color:#666;
  padding-bottom:8px;overflow-wrap:anywhere
}
.s4-copy .hl{color:var(--accent)}
.card.declined .s4-copy{color:#aaa}

/* 心电图 */
.s4-ecg{
  display:block;width:100%;height:14px;margin-top:2px;
  overflow:visible
}
.s4-ecg path{
  stroke:#d8b8b8;stroke-width:1;fill:none;opacity:.55;
  transition:stroke .35s var(--route-ease),opacity .35s var(--route-ease)
}
.card.pending .s4-ecg path{
  animation:ecgBreathe 2.4s ease-in-out infinite alternate
}
@keyframes ecgBreathe{
  from{opacity:.38}
  to{opacity:.78}
}
.card.accepted .s4-ecg path{
  stroke:var(--accent);opacity:1;
  stroke-dasharray:120;stroke-dashoffset:120;
  animation:ecgDraw 2s linear infinite
}
@keyframes ecgDraw{to{stroke-dashoffset:-120}}
.card.declined .s4-ecg path{
  stroke:#e0e0e0;opacity:.45;animation:none
}

.card-state{
  display:flex;justify-content:space-between;align-items:center;gap:10px;
  padding-top:7px;min-height:32px;flex-wrap:wrap
}
.st{
  font:8px var(--mono);letter-spacing:.4px;color:#aaa;
  white-space:nowrap;display:inline-flex;align-items:center;gap:6px
}
.st.waiting::before{
  content:"";display:inline-block;width:4px;height:4px;border-radius:50%;
  background:var(--accent);animation:dotPulse 1.8s var(--route-ease) infinite
}
@keyframes dotPulse{
  0%,100%{opacity:.35;transform:scale(.9)}
  50%{opacity:1;transform:scale(1.15)}
}
.st.bound{color:var(--accent)}
.st.declined{color:#c0c0c0}

.acts{display:flex;align-items:center;gap:12px}
.acts button{
  font:9px var(--mono);letter-spacing:.3px;color:#999;
  min-height:30px;white-space:nowrap
}
.acts .accept{color:var(--accent);font-weight:bold}
.acts button:active{color:var(--ink)}
.s4-names{overflow:hidden;text-overflow:ellipsis}
`;
function copyFor(side, state){
  if(state === 'accepted') return '从此，晨昏与四季都收进同一份档案。';
  if(state === 'declined') return '这份邀请暂时被轻轻放下了。';
  return side === 'left'
    ? '<span data-name="sender"></span> 邀请你开启<span class="hl">情侣空间</span>，确认后共同绑定。'
    : '已向 <span data-name="recipient"></span> 发出<span class="hl">情侣空间</span>邀请，等待对方确认。';
}

function stateContent(m, isInitiator){
  if(m.state === 'pending'){
    if(isInitiator){
      return `<span class="st waiting">等待对方确认</span>`;
    }
    return `
      <span class="st waiting">等待你确认</span>
      <span class="acts">
        <button class="accept" type="button" data-decision="accepted">[ 接受 ]</button>
        <button type="button" data-decision="declined">[ 婉拒 ]</button>
      </span>
    `;
  }
  if(m.state === 'accepted'){
    return `<span class="st bound">情侣空间已建立</span>`;
  }
  return `<span class="st declined">已婉拒邀请</span>`;
}

function renderInviteCard(m, mine){
  const side = mine ? 'right' : 'left';
  const isInitiator = mine;
  const copy = copyFor(side, m.state);

  return `
    <div class="card s4 ${m.state}" aria-label="情侣空间邀请">
      <div class="s4-head">
        <span class="s4-av"><span class="img"></span></span>
        <span class="s4-av right"><span class="img"></span></span>
        <span class="s4-names"><span data-name="sender"></span><span class="slash">/</span><span data-name="recipient"></span></span>
      </div>

      <p class="s4-copy">${copy}</p>

      <svg class="s4-ecg" viewBox="0 0 220 14" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 7 H38 L43 3 L48 11 L53 7 H92 L97 2 L102 12 L107 7 H150 L155 3 L160 11 L165 7 H220"/>
      </svg>

      <div class="card-state">${stateContent(m, isInitiator)}</div>
    </div>
  `;
}
// Each participant has a different local chat key. Never use the peer's key.
function participant(message, roleId, mine, accountId) {
  const {senderId,recipientId,senderRoleId,recipientRoleId} = message;
  if (![senderId,recipientId].every(id=>typeof id==='string' && /^MAO-[A-Z0-9]{12,24}$/.test(id)) ||
      senderId===recipientId || ![senderRoleId,recipientRoleId].every(id=>typeof id==='string' && id && id.trim()===id)) return false;
  return accountId === (mine ? senderId : recipientId) &&
    String(roleId) === (mine ? senderRoleId : recipientRoleId);
}
function render(message, roleId, mine, service) {
  const host = document.createElement('div');
  const {invitationId, senderId, recipientId, status} = message;
  const accountId = window.InspectPhoneAccountGuard?.state().accountId;
  const paired = message.senderRoleId !== undefined || message.recipientRoleId !== undefined;
  const identified = paired && participant(message, roleId, mine, accountId);
  if (message.type !== 'couple_invitation' || roleId == null ||
      (paired ? !identified : message.roleId !== String(roleId)) ||
      ![invitationId,senderId,recipientId,message.senderName,message.recipientName].every(v=>typeof v==='string' && v.trim()) ||
      senderId===recipientId || !['pending','accepted','declined'].includes(status)) {
    host.textContent = '邀请信息无效';
    return host;
  }
  const root = host.attachShadow({mode:'open'});
  const side = mine ? 'right' : 'left';
  root.innerHTML = `<style>${css}</style><div class="msg-row invite ${side}">${renderInviteCard({state:status},mine)}</div>`;
  for (const [i,key] of ['sender','recipient'].entries()) {
    root.querySelectorAll('[data-name="'+key+'"]').forEach(el=>el.textContent=message[key+'Name']);
    const url = message[key+'Avatar'];
    if (typeof url==='string' && /^(https:\/\/|blob:|data:image\/(png|jpeg|webp|gif);base64,|\/(?!\/))/i.test(url)) {
      root.querySelectorAll('.img')[i].style.backgroundImage='url('+JSON.stringify(url)+')';
    }
  }
  const buttons = root.querySelectorAll('button');
  const setDisabled = value => buttons.forEach(b=>b.disabled=value);
  const validUntil = () => Number.isSafeInteger(message.expiresAt) && message.expiresAt > Date.now();
  if (!identified || mine || !validUntil() || !service || typeof service.decide !== 'function' || service.accountId !== recipientId) {
    setDisabled(true);
    buttons.forEach(b=>b.title='当前无法验证接收方或连接邀请服务');
    return host;
  }
  buttons.forEach(button=>button.addEventListener('click',async()=>{
    if (button.disabled) return;
    if (!validUntil() || window.InspectPhoneAccountGuard?.state().accountId !== recipientId) {
      setDisabled(true);
      root.querySelector('.waiting').textContent='邀请已过期或账号已变更';
      return;
    }
    setDisabled(true);
    try {
      // The owner must validate expiry, membership and pending status atomically.
      // The history subscription re-renders the canonical message on success.
      const result = await service.decide({invitationId,recipientRoleId:message.recipientRoleId,
        decision:button.dataset.decision});
      if (result?.ok !== true) throw new Error();
    } catch {
      root.querySelector('.waiting').textContent='未能确认，请刷新后重试';
      setDisabled(false);
    }
  }));
  return host;
}
window.MaoCoupleCard = Object.freeze({render,participant});
})();
