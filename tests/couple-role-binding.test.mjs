import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

/* APP-COUPLE-001 · 情侣空间（couple/couple.html）
 * 最终原稿：our-space-enhanced-preview-v2.html（2026-12-18 指定原稿）
 * 本文件做源码级守卫；真实浏览器行为验收见 tests/couple-original-v2-adapter.browser.mjs
 * 重点回归：
 *  1. 必须绑正式角色（PhoneStorage 当前角色），不同角色不共用一份数据
 *  2. 写失败不能假报成功；损坏/其他标签页数据不得覆盖
 *  3. 无可信服务时必须阻止假邀请，不触碰聊天历史
 *  4. 头像地址不得把用户数据当 HTML 注入，也不得显示系统内置动物头像
 */

const root = fileURLToPath(new URL('../', import.meta.url));
const page = readFileSync(resolve(root, 'couple/couple.html'), 'utf8');
const adapter = readFileSync(resolve(root, 'couple/couple-adapter.js'), 'utf8');
const archivedOriginal = readFileSync(resolve(root, 'docs/architecture/round5-core-integration/sources/our-space-enhanced-preview-v2.html'), 'utf8');

test('情侣空间直接使用最终增强原稿：仅允许已登记的适配接入与平板流式覆盖', () => {
  const archivedHash = createHash('sha256').update(archivedOriginal, 'utf8').digest('hex').toUpperCase();
  assert.equal(archivedHash, '92A04EA2B8A5CD2B81258B09B417A54C95617EE494283F813DE83E88DB4EA0AE',
    '归档原稿必须与用户指定的最终增强原稿一致');

  // 把正式页按允许的差异还原后，必须与原稿逐字一致。
  let normalized = page;
  normalized = normalized.replace('<script src="../shared/js/phone/phone_storage.js?v=20261218a"></script>\n', '');
  normalized = normalized.replace('<script src="../shared/js/phone/chat-history-atomic.js?v=20261129atomic1"></script>\n', '');
  normalized = normalized.replace('<script src="../shared/js/phone/couple-ai-invitation.js"></script>\n', '');
  normalized = normalized.replace('\n<script src="./couple-adapter.js?v=20261218a"></script>', '');
  // 仅正式入口静态空态/失效保护允许变化；样稿原文逐字还原再比较。
  const neutralized = [
  [
    "    $('profileSave').addEventListener('click',()=>{\n      if(!window.__maoCoupleAdapterReady) return;\n      const next = {\n        nameA:$('profileNameA').value.trim() || 'AKI',\n        nickA:$('profileNickA').value.trim(),\n        bioA:$('profileBioA').value.trim(),\n        nameB:$('profileNameB').value.trim() || 'UNA',\n        nickB:$('profileNickB').value.trim(),\n        bioB:$('profileBioB').value.trim(),\n        startDate:$('profileStartDate').value,\n        anniversary:$('profileAnniversary').value\n      };\n      if(next.startDate && next.startDate > todayISO()){\n        alert('在一起的日期不能晚于今天。'); return;\n      }\n      try{\n        localStorage.setItem(STORE_KEY,JSON.stringify(next));\n        const check = JSON.parse(localStorage.getItem(STORE_KEY)||'null');\n        if(!check || check.nameA!==next.nameA || check.nameB!==next.nameB) throw new Error('save verify failed');\n        profile = next;\n        render();\n        closeEditor();\n      }catch(e){alert('资料没有保存成功，请检查浏览器存储空间后重试。');}\n    });",
    "    // 正式资料保存由角色隔离适配层独占；加载失败时不写样机档案。\n    $('profileSave').addEventListener('click',()=>{});"
  ],
  [
    "    function persistWishState(){\n      try{\n        const items = [...document.querySelectorAll('.todo-item')].map(el=>({\n          text:el.querySelector('.todo-text')?.childNodes[0]?.textContent?.trim() || el.innerText.trim(),\n          done:el.classList.contains('done')\n        }));\n        localStorage.setItem('maoer_our_space_wishes_v1',JSON.stringify(items));\n      }catch(e){}\n    }\n    try{\n      const savedWishes = JSON.parse(localStorage.getItem('maoer_our_space_wishes_v1')||'null');\n      if(Array.isArray(savedWishes) && savedWishes.length){\n        const list = document.querySelectorAll('.todo-item');\n        savedWishes.slice(0,list.length).forEach((w,i)=>{if(w.done)list[i].classList.add('done');else list[i].classList.remove('done');});\n      }\n    }catch(e){}\n    document.querySelectorAll('.todo-item').forEach(el=>el.addEventListener('click',()=>setTimeout(persistWishState,0)));\n",
    "    // 正式心愿由角色隔离适配层独占读写，不再读写全局样机键。\n"
  ],
  [
    "item.addEventListener('click',()=>{item.classList.toggle('done');box.textContent=item.classList.contains('done')?'[ ✓ ]':'[  ]';persistWishState();});",
    "item.addEventListener('click',()=>{item.classList.toggle('done');box.textContent=item.classList.contains('done')?'[ ✓ ]':'[  ]';});"
  ],
  [
    "          form.remove();persistWishState();",
    "          form.remove();"
  ],
  [
    "    window.transmitInvite=function(btn){\n      if(!window.__maoCoupleAdapterReady){$('inviteStatus').textContent='邀请暂不可用，未发送';return;}\n      const identities=renderInvitePeople();\n      const payload={\n        type:'couple_invitation',\n        status:'pending',\n        createdAt:new Date().toISOString(),\n        sender:identities.me,\n        recipient:identities.partner,\n        title:'同频之约',\n        text:'邀请你与我建立双人档案。'\n      };\n      // Emit a typed event for the MAOMAO chat adapter. Standalone preview does not pretend\n      // that a real chat message was delivered when no app bridge is connected.\n      const bridgeAvailable=typeof window.maomaoSendChatMessage==='function';\n      if(bridgeAvailable){\n        Promise.resolve(window.maomaoSendChatMessage(payload)).then(result=>{\n          if(result===false) throw new Error('chat send rejected');\n          localStorage.setItem('maoer_our_space_invite_v1',JSON.stringify(payload));\n          $('inviteStatus').textContent='SENT TO CHAT · WAITING FOR ACCEPTANCE';\n          btn.textContent='[ SENT ]';\n          btn.classList.remove('waiting');\n        }).catch(()=>{\n          $('inviteStatus').textContent='NOT SENT · CHAT DELIVERY FAILED';\n          btn.textContent='[ RETRY ]';\n          btn.classList.remove('waiting');\n        });\n        return;\n      }\n      window.dispatchEvent(new CustomEvent('maomao:couple-invite',{detail:payload}));\n      localStorage.setItem('maoer_our_space_invite_preview_v1',JSON.stringify(payload));\n      $('inviteStatus').textContent='PREVIEW ONLY · CHAT BRIDGE NOT CONNECTED';\n      btn.textContent='[ PREVIEW READY ]';\n      btn.classList.remove('waiting');\n    };",
    "    // 未加载正式适配器时，不能写预览凭证、发送旧样机事件或假报成功。\n    window.transmitInvite=function(btn){\n      $('inviteStatus').textContent='邀请暂不可用，未发送';\n    };"
  ],
  [
    "LOVE LOG / EST. 2026",
    "LOVE LOG / UNBOUND"
  ],
  [
    "SAPPORO · -2°C",
    "PRIVATE · LOCAL"
  ],
  [
    "<div class=\"card-meta\">AKI / 2026</div>",
    "<div class=\"card-meta\">MY PROFILE</div>"
  ],
  [
    "<div class=\"card-meta right\">UNA / 2026</div>",
    "<div class=\"card-meta right\">NOT CONNECTED</div>"
  ],
  [
    "<div class=\"name-line name-aki\">AKI</div>",
    "<div class=\"name-line name-aki\">我</div>"
  ],
  [
    "<div class=\"name-line name-una\">UNA</div>",
    "<div class=\"name-line name-una\">未绑定</div>"
  ],
  [
    "<strong>128 <span style=\"font-size:10px; font-weight:400; color:var(--muted);\">DAYS</span></strong>",
    "<strong>—</strong>"
  ],
  [
    "<div class=\"progress-track\"><div class=\"progress-fill\"></div></div>",
    "<div class=\"progress-track\"><div class=\"progress-fill\" style=\"width:0%\"></div></div>"
  ],
  [
    "<span>NEXT TARGET</span><br>\n        <span style=\"font-family: var(--serif); font-size: 11px; color: var(--body);\">520 DAYS</span>",
    "<span>STATUS</span><br>\n        <span style=\"font-family: var(--serif); font-size: 11px; color: var(--body);\">未绑定</span>"
  ],
  [
    "      <div class=\"todo-item\" onclick=\"this.classList.toggle('done')\">\n        <span class=\"todo-box\">[  ]</span>\n        <span class=\"todo-text\">去北海道看一场真正的雪<span class=\"todo-tag\">[ 旅行 ]</span></span>\n      </div>\n      <div class=\"todo-item done\" onclick=\"this.classList.toggle('done')\">\n        <span class=\"todo-box\">[ ✓ ]</span>\n        <span class=\"todo-text\">在街角咖啡馆一起喝拿铁<span class=\"todo-tag\">[ 日常 ]</span></span>\n      </div>",
    "      <!-- 正式心愿由已验证的角色档案填充 -->"
  ],
  [
    "      <div class=\"log-item\">\n        <span class=\"log-name\">初雪的日子</span>\n        <span class=\"log-val\">2026.11.12</span>\n      </div>\n      <div class=\"log-item\">\n        <span class=\"log-name\">双人同频状态 <span class=\"pulse-dot\"></span></span>\n        <span class=\"log-val\">在听歌 / 同在</span>\n      </div>",
    "      <div class=\"log-item\">\n        <span class=\"log-name\">双人同频状态</span>\n        <span class=\"log-val\">未绑定</span>\n      </div>"
  ],
  [
    "placeholder=\"AKI\"",
    "placeholder=\"输入名字\""
  ],
  [
    "placeholder=\"UNA\"",
    "placeholder=\"输入角色名字\""
  ],
  [
    "<div class=\"invite-avatar\" id=\"inviteAvatarMe\">我</div>",
    "<div class=\"invite-avatar\" id=\"inviteAvatarMe\"></div>"
  ],
  [
    "<div class=\"invite-avatar\" id=\"inviteAvatarPartner\">TA</div>",
    "<div class=\"invite-avatar\" id=\"inviteAvatarPartner\"></div>"
  ],
  [
    "<span id=\"inviteNamePartner\">PARTNER</span>",
    "<span id=\"inviteNamePartner\">未选定接收方</span>"
  ],
  [
    "<div class=\"invite-status\" id=\"inviteStatus\">INVITATION READY · WAITING TO SEND</div>",
    "<div class=\"invite-status\" id=\"inviteStatus\">邀请尚未发送</div>"
  ],
  [
    "<span class=\"invite-date\">EST. 2026 · FOREVER</span>",
    "<span class=\"invite-date\">INVITATION · UNSENT</span>"
  ],
  [
    "<span class=\"invite-countdown\">AWAITING YOUR VOW</span>",
    "<span class=\"invite-countdown\">AWAITING ROLE DECISION</span>"
  ],
  [
    "<button class=\"invite-btn\" id=\"transmitBtn\" onclick=\"transmitInvite(this)\">",
    "<button class=\"invite-btn\" id=\"transmitBtn\" onclick=\"transmitInvite(this)\" disabled>"
  ],
  [
    "  setTimeout(typeQuote, 1000);",
    "  // 正式页面不启动样稿虚构语录。"
  ],
  [
    "    render();\n  })();",
    "    // 正式页面等待适配层读取实际账号、角色与绑定状态。\n  })();"
  ],
  [
    "    function openEditor(){\n",
    "    function openEditor(){\n      if(!window.__maoCoupleAdapterReady) return;\n"
  ],
  [
    "    $('profileSave').addEventListener('click',()=>{\n",
    "    $('profileSave').addEventListener('click',()=>{\n      if(!window.__maoCoupleAdapterReady) return;\n"
  ],
  [
    "      wishAdd.addEventListener('click',()=>{\n",
    "      wishAdd.addEventListener('click',()=>{\n        if(!window.__maoCoupleAdapterReady) return;\n"
  ],
  [
    "    window.openInvite=function(){\n      renderInvitePeople();",
    "    window.openInvite=function(){\n      if(!window.__maoCoupleAdapterReady){if(typeof originalOpen==='function')originalOpen();$('inviteStatus').textContent='邀请暂不可用，未发送';return;}\n      renderInvitePeople();"
  ],
  [
    "    window.transmitInvite=function(btn){\n      const identities=renderInvitePeople();",
    "    window.transmitInvite=function(btn){\n      if(!window.__maoCoupleAdapterReady){$('inviteStatus').textContent='邀请暂不可用，未发送';return;}\n      const identities=renderInvitePeople();"
  ],
  [
    "    renderInvitePeople();\n  })();",
    "    // 正式页面由适配层绘制真实邀请对象。\n  })();"
  ],
  [
    "  function transmitInvite(btn) {\n    btn.innerText = '[ AWAITING VOW... ]';\n    btn.classList.add('waiting');\n    setTimeout(() => {\n      if(document.getElementById('inviteOverlay').classList.contains('active')) {\n        btn.innerText = '[ BOUND ]';\n        btn.classList.remove('waiting');\n        btn.style.color = 'var(--accent)';\n        btn.style.borderColor = 'var(--accent)';\n        setTimeout(() => {\n           closeInvite();\n           alert('对方已签下誓约，同频档案已建立。');\n        }, 1000);\n      }\n    }, 3000);\n  }",
    "  function transmitInvite(btn) {\n    document.getElementById('inviteStatus').textContent = '邀请暂不可用，未发送';\n  }"
  ]
];
  for (const [original, production] of neutralized) {
    assert.equal(normalized.split(production).length, 2, '正式入口允许替换必须唯一');
    normalized = normalized.replace(production, original);
  }
  // 全站统一的平板流式适配覆盖（600×960 验收），只在 480–1100px 生效，不改原稿内容。
  normalized = normalized.replace('<style id="tablet-fluid-fit">@media (min-width:480px) and (max-width:1100px){html,body{background:#f7f7f7!important}.phone{width:100%!important;max-width:none!important;box-shadow:none!important}}</style>\n', '');
  normalized = normalized.replace('<div class="portrait" style="background-color:#dedede;background-image:none"></div>\n        <div class="card-meta">AKI / 2026</div>',
    "<div class=\"portrait\" style=\"background-image:url('https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=400')\"></div>\n        <div class=\"card-meta\">AKI / 2026</div>");
  normalized = normalized.replace('<div class="portrait" style="background-color:#dedede;background-image:none"></div>\n        <div class="card-meta right">UNA / 2026</div>',
    "<div class=\"portrait\" style=\"background-image:url('https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?q=80&w=400')\"></div>\n        <div class=\"card-meta right\">UNA / 2026</div>");
  assert.equal(normalized, archivedOriginal, '除脚本接入与去除未授权外链占位图外，不得改动最终原稿 HTML/CSS/JS');
  assert.doesNotMatch(page, /images\.unsplash\.com/, '不得保留未经授权的外链占位图');
});

test('原稿关键结构、动效与交互全部保留', () => {
  for (const token of [
    'class="phone"', 'class="ambient-bg"', 'class="blob-1"', 'class="blob-2"',
    'class="poster-stage"', 'id="posterStage"', 'class="card-wrap p-aki"', 'class="card-wrap p-una"',
    'class="name-line name-aki"', 'class="ecg-svg"', 'id="typingQuote"', 'id="drawer"', 'id="drawerOverlay"',
    '发送双人同频邀请', 'WISH LIST / 共同心愿', 'ARCHIVE LOG / 档案记录', 'class="add-todo"',
    'id="editOverlay"', 'id="profileNameA"', 'id="profileNameB"', 'id="profileStartDate"', 'id="profileAnniversary"',
    'id="inviteOverlay"', 'id="inviteAvatarMe"', 'id="inviteAvatarPartner"', 'id="transmitBtn"',
    'onclick="openInvite()"', 'onclick="transmitInvite(this)"', 'onclick="closeInvite()"',
    'onclick="toggleDrawer(event)"', "onclick=\"this.classList.toggle('active')\"",
    '@keyframes float1', '@keyframes float2', '@keyframes pulse'
  ]) assert.ok(page.includes(token), '最终原稿元素/交互缺失: ' + token);

  // 内联 onclick 调用的函数必须是全局可解析的
  const names = [...page.matchAll(/onclick="([a-zA-Z_$][\w$]*)\(/g)].map((m) => m[1]);
  const unique = [...new Set(names)].filter((n) => !['if', 'for', 'while', 'return', 'window', 'alert'].includes(n));
  for (const name of unique) {
    assert.ok(new RegExp('function\\s+' + name + '\\s*\\(').test(page), '原稿缺少全局内联函数: ' + name);
  }
  assert.ok(unique.includes('toggleDrawer') && unique.includes('openInvite') && unique.includes('closeInvite'));
});

test('适配层：绑定正式角色、角色隔离键与旧存储键全部保留', () => {
  for (const key of [
    'maoer_couple_profile_', 'maoer_couple_bucket_', 'maoer_couple_moments_',
    'maoer_couple_msgs_', 'maoer_couple_checkin_', 'maoer_couple_mood_'
  ]) assert.ok(adapter.includes(key), 'existing storage key must remain: ' + key);
  assert.ok(adapter.includes('getCurrentContactId'), '必须优先用共享当前角色');
  assert.ok(adapter.includes('validatedRoleId'), 'URL/当前角色必须校验正式角色');
  assert.equal(/roleId\s*=\s*.*\|\|\s*'default'/.test(adapter), false, '不得回落到共享 default');
  assert.ok(adapter.includes("makeLogRow('双人同频状态', inviteRecord()?"));
  assert.doesNotMatch(adapter, /初雪的日子|在听歌|对方已签下誓约/);
});

test('适配层：写失败有返回、损坏与其他标签页数据不覆盖、无模型调用', () => {
  assert.ok(adapter.includes('originalRaw'), '必须具备其他标签页写入冲突检测');
  assert.ok(adapter.includes('invalidStoredKeys'), '必须保护损坏存档不被覆盖');
  assert.ok(adapter.includes('return true;') && adapter.includes('storeWarned'), '写入必须返回布尔并可提示');
  assert.ok(adapter.includes('readback mismatch'), '必须回读校验');
  assert.equal(/fetch\(|PhoneAPI/.test(adapter), false, '本页不应有任何模型调用');
  assert.equal(/Made by|作者：/.test(page + adapter), false, 'no developer signature');
});

test('适配层：无可信服务时保留邀请草稿，不写入聊天或预览状态', () => {
  assert.ok(adapter.includes('邀请发送尚未确认，请重试'));
  assert.doesNotMatch(adapter, /window\.maomaoSendChatMessage\s*=|ChatHistoryAtomic\.appendIf|SENT TO CHAT|已绑定 ·/);
  assert.match(adapter, /window\.transmitInvite=async function/);
  assert.match(adapter,/invitationService\.send\(roleId\)/);
  assert.match(adapter, /!Object\.prototype\.hasOwnProperty\.call\(storedProfile, 'partnerId'\)/);
});

test('适配层：头像白名单与旧内置动物头像过滤', () => {
  assert.ok(adapter.includes('safeAvatar'), '头像地址必须过白名单');
  assert.ok(adapter.includes('isRetiredBuiltinAvatar'), '必须拦截系统内置动物头像');
  assert.match(adapter, /data:image\\\/\(\?:png\|jpe\?g\|gif\|webp/);
  assert.ok(adapter.includes('#dedede'), '无头像时必须是纯灰占位');
  assert.ok(adapter.includes("backgroundImage = 'none'"), '默认头像不得显示图片/兔子');
  assert.ok(adapter.includes('data:image'), '必须支持用户上传的 data:image 头像');
});
