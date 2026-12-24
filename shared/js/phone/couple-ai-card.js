/* V35 invitation visual fragment, AI-specific state and no human acceptance controls.
 * Original overlapping portrait + ECG composition. Animation runs once, not forever. */
(function(g){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const avatar=v=>{v=String(v||'');return /^(https?:\/\/|data:image\/(?:png|jpe?g|webp|gif);base64,|\/(?!\/)|\.{1,2}\/)/i.test(v)&&!/[\x00-\x1f"'<\\]/.test(v)&&!/avatar-(?:bunny|cat|cat-dark)\.svg/i.test(v)?' style="background-image:url(&quot;'+esc(v)+'&quot;)"':''};
function markup(m){
 const st=['draft','pending','accepted','declined','cancelled','expired','unbound'].includes(m.coupleState)?m.coupleState:'draft';
 const copy=st==='accepted'?'从此，晨昏与四季都收进同一份档案。':st==='declined'?'这份邀请暂时被轻轻放下了。':st==='pending'?'已向 '+esc(m.coupleName)+' 发出<span>情侣空间</span>邀请，等待角色自行答复。':esc(m.coupleLabel);
 const href='../../couple/couple.html?id='+encodeURIComponent(m.coupleRoleId||'');
 return '<a class="mao-couple-ai-card '+st+'" href="'+esc(href)+'" aria-label="情侣空间邀请，'+esc(m.coupleLabel)+'"><span class="s4-head"><span class="s4-av"><span class="img"'+avatar(m.coupleSelfAvatar)+'></span></span><span class="s4-av right"><span class="img"'+avatar(m.coupleAvatar)+'></span></span><span class="s4-names">'+esc(m.coupleSelf)+' <span class="slash">/</span> '+esc(m.coupleName)+'</span></span><span class="s4-copy">'+copy+'</span><svg class="s4-ecg" viewBox="0 0 220 14" preserveAspectRatio="none" aria-hidden="true"><path d="M0 7H78L86 7 91 1 97 13 103 4 109 7H220"/></svg><span class="card-state"><span class="st">'+esc(m.coupleLabel)+'</span><span class="acts">[ VIEW ]</span></span></a>';
}
g.MaoCoupleAICard=Object.freeze({markup});
})(window);
