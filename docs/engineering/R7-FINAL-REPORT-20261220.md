# MAOMAO｜R7 定点修复与现有功能正式化专项 · 最终报告（2026-12-20）

- 本轮执行依据：《MAOMAO｜R7 定点修复与现有功能正式化专项施工指令》
- 产品仓库：`Bella0960/q7v2k9n4x6r8`
- 候选分支：`integration/qa-mobile-candidate-1218`
- 起始基线：`4f30f500c0905107a90c9897f4f13e5641af0007`（R6 文档 HEAD；R6 产品/QA SHA `9e013365d5f1385367c0d6b0e237872794cf488e`）
- 本轮产品提交：`d7c1787268139110d282c4d945ce8f5f734565eb`（主改动）、`08a4d7ba909eeb989b3eba83e38b6bdc730a6b41`（保存当前激活面具时保留旧 profile 额外字段）
- 本轮测试提交：`18fc932c1b3a3e365e205fc303d2fa1ed8e58725`（新增 R7 专项）、`d19ba00ba4853a03b56bc3a0ff293fbe7a63f3d8`、`707d445ddbe4f760170a8ce6b33e45c13a223db1`（最终候选 HEAD；仅测试稳定性修正）
- 唯一 QA 站：https://preview.mao520.com
- 唯一总控：`Bella0960/web-runtime-lab` Issue #10（R7 同步评论：https://github.com/Bella0960/web-runtime-lab/issues/10#issuecomment-7877071799）
- 文档提交：本报告所在 docs-only 提交（仅 `docs/engineering/R7-*.md`，不改变已发布产品候选和 QA 回执；最终文档提交 SHA 见 Issue #10 R7 后续回执评论）
- 完整报告：本文件；缺口矩阵：`docs/engineering/R7-FUNCTION-GAP-MATRIX-20261220.md`；视觉范围审核：`docs/engineering/R7-VISUAL-SCOPE-AUDIT-20261220.md`；交接：`docs/engineering/R7-TAKEOVER-20261220.md`
- 状态口径：代码已提交 / 代码已推送 / QA 已发布 / 真机已验收分别记录，互不替代。阶段线 90/100，正式 95 线与真机最终签收仍由用户确认。

## 一、已完成的定点修复

### P0-01｜群聊设置顶部英文信息重叠（已完成）

- 根因：`shared/js/chat-v21-p0.js` `renderGroupSettings()` 用行内 `<span class="photo sheet-photo photo-gray">` 渲染群头像；原稿结构是块级 `div.photo.sheet-photo`，导致头像宽度塌缩，`.index`（`G:xxx`）与 `.group-meta`（`N MEMBERS`）在同一区域重叠。
- 修复：改为原稿块级 `<div>`；在 `chat/v21/r21.html` 追加唯一作用域规则 `#p-groupSettings .group-profile>button>.photo{display:block}`。未缩小字体、未隐藏文字、未扩大顶部留白，未改顶部封面、GROUP SETTINGS 标题、BACK、群名、MEMBERS、成员头像/编号及下方设置。
- 验证：`tests/r7-group-settings-qr.browser.test.mjs` 覆盖 390/360/412/430/768px：群名下方英文信息无重叠；`.group-profile/.group-name/.group-meta` 各仅 1 个；重复进入不追加节点；修改群名/增减成员后显示同步；无 pageerror。

### P0-03/P0-04｜面具切换、本人设定正式化（已完成，未新增可见组件）

- 保留并扩展现有 `MaskSystem`（未新建第二套面具系统）：每个面具独立 `nickname/avatar/about/persona/sign/bio/gender/birthday/cover/age/hobbies/likes/dislikes/wechatId` 等字段；`getActiveIdentity()` 只读合并当前激活身份；`applyMask()` 写完整目标身份并清理上一面具残留字段（无头像时删除 `avatarUrl/portrait`），无效 ID 返回 false 不改数据；`syncActiveFromProfile()` 把当前资料编辑同步回激活面具；`ensureDefault()` 兼容旧默认名与单面具迁移；至少保留 1 个面具。
- 清空语义：`_ownedFirst` 对规范字段显式空串不再回退旧别名，`profile/edit-profile.html` 同步清空 `about/persona` 与 `sign/signature/signatureText/bio`，避免清空本人设定/签名后被旧值复活；记录中缺失 `sign` 字段（不是显式空串）时保留旧 `signature/signatureText/bio`，避免旧资料被误清空（`08a4d7ba`）。
- 现有入口接线：`profile/edit-profile.html` 的“关于我 / 用户人设”保存后同步当前激活面具；`worldbook/mask/mask.html` 的“人设描述（告诉 AI 你是谁）”编辑/切换/删除走正式面具存储；`chat/v21/r21.html` EDIT RECORD `[ SWITCH MASK ]` 选面具只改草稿，`SAVE` 后才写入并生效，取消不改正式数据；保存当前激活面具时保留目标面具中未编辑的旧额外字段（`age/hobbies/likes/dislikes/wechatId` 等），切换其他面具不继承（`08a4d7ba`）；`saveSignature/saveProfile` 保存后同步面具。**未新增可见组件，未改变 ME/EDIT RECORD 排版。**
- 验证：`tests/r7-masks-profile.browser.test.mjs` 通过，覆盖甲/乙字段隔离、`applyMask('mask_b')` 后清旧字段、无效 ID 不改、edit-profile 改 about/nickname/sign 不污染其他面具、清空后 myProfile/mask/effective 全为空、mask 页切换刷新保持、EDIT RECORD 选甲仅草稿→SAVE 后 active=mask_a 且完整身份无乙残留、旧默认面具迁移。
- 真实边界：双账号 UI 专项未单独运行，账号隔离沿用 `mao-account-scope`；建议真机多账号复核（见第十节）。本轮没有在 EDIT RECORD 内新增“本人设定”输入行，原因与最小方案见第六节。

### P0-05｜本人设定与面具进入正式 AI 上下文（已完成代码与模拟服务端验证）

- 单聊/群聊：`shared/js/chat-v21-chat-runtime.js` 的 `profile(group)` 读取有效面具身份；`runGeneration` 在构建系统提示前固定 `identitySnapshot`；`buildSystemPrompt` 在本人设定非空时注入 `[当前用户身份 / 本人设定]`（注明只描述用户本人、不是 AI 角色人设、不得覆盖角色设定），群聊额外注入 `[用户在本群的昵称]` 且仅当前群有效；用户外发消息记录 `userName/userMaskId` 快照，自己消息显示名优先保留发送时快照。
- 赴约：`chat/date/date.html` 加载 `mask.js`，“关于用户/【对面这个人】”与 `savedUserName` 读取有效面具身份及本人设定；补齐年龄/爱好/喜欢/讨厌/本人设定/签名，空设定不注入旧内容。
- 定时主动消息：`shared/js/chat-notifier.js` 按需加载 `mask.js`，`buildScheduledSource` 读有效面具身份并传 `userPersona`；`shared/js/phone/chat-scheduled-role-context.js` 非空时注入同一隔离说明。未修改角色人设、世界书、记忆隔离或群聊成员隔离机制。
- 验证：`tests/r7-ai-context.browser.test.mjs`、`tests/r7-date-identity.browser.test.mjs`、`tests/r7-scheduled-persona-source.test.mjs`、既有 `tests/chat-scheduled-persona-source.test.mjs` 全部通过；详见第四节。

## 二、群二维码原稿及正式功能接入情况（P0-02）

### 1. 原稿归档与哈希

- 归档位置：`mao_work/round5-originals/mao-group-qr-v1.html`
- 大小：`6337` bytes
- SHA256：`d6b324b8bfb62895d6e7f36933a6c5984fa9eacbb2a5cad156f6436a1df0dd01`
- 云盘原文件：`mao-group-qr-v1 (1).html`，token `IeaVb2Zw3oaaqzxYLlBcwYoVnKb`，URL `https://my.feishu.cn/file/IeaVb2Zw3oaaqzxYLlBcwYoVnKb`；下载副本与仓库归档哈希一致。第六轮已记录此文件，本轮已按资料库/归档路径查找并使用，不是凭记忆重画。
- 接入方式：提取原稿 dialog 结构与样式，作用域限定在 `#mao-group-qr-preview`；保留 `GROUP QR / PREVIEW`、动态群名、`<svg class="group-qr-symbol" shape-rendering="crispEdges">`、`#886060` on `#f7f7f7`、4 模块静区、`[ CLOSE ]`、backdrop 点击关闭；原稿没有保存/分享按钮，因此未擅自新增。

### 2. 正式数据与能力状态（必须分开表述）

| 能力 | 状态 | 证据/说明 |
|---|---|---|
| 原稿视觉接入（对话框、排版、颜色、关闭） | **已接通** | `chat/v21/r21.html` `<style id="r7-group-qr-original">`；`shared/js/chat-v21-p0.js:1314` `v21R4GroupQr` 懒创建/复用；测试断言 dialog 宽度 `min(85vw,350px)`、关闭焦点回原入口 |
| 二维码图形按当前正式群动态生成 | **已接通** | `window.buildGroupQrSvg(id)` 使用已有 `shared/js/phone/qrcode-generator.js`（MIT）`qrcode(0,'M')` 真矩阵；入口 `群设置 → 群资料 → 群二维码 [ QR ]` 复用原入口 |
| 群资料同步 | **已接通** | 群名/头像/成员数量变化后重新打开二维码同步当前群显示；不同群二维码 SVG path 不同 |
| 二维码数据载荷 | **已接通（仅群标识）** | `window.v21GroupQrPayload(id)` 仅返回 `'mao://group?id=' + encodeURIComponent(String(id))`；测试确认不含 apiKey/token/群名/聊天记录等敏感数据 |
| 扫码解析二维码 | **未接通** | 项目现有扫码为好友二维码 `chat/contacts/scan-friend.html` / `friend-qr-scan.mjs`；没有正式群二维码解析入口 |
| 跨账号邀请与加入群聊 | **未完成** | 现有 `shared/js/group-governance.js` 是本地 `groupInvite`；`worker/lib/account-auth.js` 的 `mao_invite_codes` 是账号邀请码；没有正式云端群邀请/入群协议。按 P0-02 要求不得绕过成员管理伪造完成，需用户另行授权新建云端协议/身份接口 |

**结论**：本轮完成“原稿视觉 + 当前群动态二维码 + 群标识载荷 + 关闭/焦点/同步交互”；**不能宣称已经实现扫码入群**。扫码解析与跨账号入群列为 R7-GAP-01，待用户确认方案与影响后再实施。

### 3. PWA 配套

- `sw.js` APP_SHELL 新增 `shared/js/phone/qrcode-generator.js?v=r7qr1`，避免离线时二维码库缺失；最终候选本地构建产物 `dist/sw.js` 带构建戳，唯一 QA 线上回读的 SW 缓存名为 `phone-app-pwa-v322-5727983e2a3768405d8c6d0d`（线上 release `5727983e2a3768405d8c6d0d`；本地构建 release 见第 9 节，两者不同，仅以线上回执作为 QA 发布证据）。

## 三、面具切换及本人设定接入情况

- 面具数据仍使用既有 `user_masks` / `active_mask_id` / `myProfile`，由 `shared/js/mask.js` 统一管理；`mao-account-scope.js` 的账号作用域继续作用于这些键。
- 激活面具读取优先级：多面具以 `active_mask_id` 对应面具为准（无效则回退第一个）；单面具以 `myProfile` 显式字段为准、缺失字段回退面具；纯读不写存储。
- 切换流程：`worldbook/mask/mask.html` 列表/编辑/切换 → `applyMask` 同步 `myProfile` 与激活态；`r21` EDIT RECORD 选择面具只写草稿，`SAVE` 时写目标面具并 `applyMask(target.id)`；`edit-profile` / `bridge` 保存后同步回激活面具；`removeMask` 至少保留 1 个并切到剩余第一个。
- 本人设定：`about/persona` 两别名同步；清空后 effective profile 与面具均为空；AI 请求只在非空时注入，不把本人设定当成 AI 角色人设，不读取未激活面具资料。
- 历史兼容：不删除旧聊天记录、不重建/覆盖已有面具、不写演示角色；测试中历史消息保留，在途响应通过 `userName/userMaskId` 快照归属原发送者而当前 active 不被改写。

## 四、实际 AI 上下文验证结果（P0-05）

本环境没有用户真实服务商 API 凭据，以下为**真实请求引擎 + 浏览器 mock 服务端捕获请求**及 Node 源码/构建单测；不是真实外部服务商调用成功证明。

- `tests/r7-ai-context.browser.test.mjs`：PASS
  - 单聊甲请求系统提示包含 `USER_PERSONA_ALPHA_UNIQUE`、`甲昵称`、角色人设 `CHARACTER_PERSONA_ALPHA`；不含乙资料。
  - 单聊乙请求只包含乙资料；清空乙 `about/persona` 后不注入旧设定且不生成空的 `[当前用户身份 / 本人设定]` 段。
  - 在途请求：甲发起并卡在 mock gate → 切乙 → 放行迟到响应；响应写回原 `chat_history_A`，最后新增 assistant，用户消息保留 `userName=甲昵称`、`userMaskId=mask_a`；当前 active/effective 仍为乙；未写群聊、未重发请求。
  - 群聊 G 请求含当前甲本人设定、群昵称覆盖 `群昵称甲`、角色人设；不含乙。改本群昵称为 `群昵称乙` 后新请求用新群昵称，旧消息显示名保留旧称；群聊切乙后只含乙且不混甲；单聊/群聊历史互不串；系统提示不含 API key。
- `tests/r7-date-identity.browser.test.mjs`：PASS
  - 赴约甲请求含 `DATE_USER_PERSONA_ALPHA`、甲赴约名、甲看展、角色人设、世界书；不含乙。
  - 切乙后只含乙；清空后不注入旧设定；在途请求甲发出后切乙不重发、active/effective 仍乙、无异常。
- `tests/r7-scheduled-persona-source.test.mjs`：PASS（3/3）
  - 定时主动消息上下文 `userPersona` 非空才注入 `[当前用户身份 / 本人设定]`，位于角色档案之后并注明不得覆盖角色设定；空值不注入；构建只读不改存储。
  - 读取 `MaskSystem.getActiveIdentity` 返回甲（不写 `myProfile` 基底）；`chat-notifier.js` 包含按需加载 `shared/js/mask.js`、读取有效身份并传入 `userPersona`，定时源构建无写存储。
- 既有 `tests/chat-scheduled-persona-source.test.mjs`：PASS（5/5），确认未回退角色完整人设/世界书/记忆/身份封印与失败关闭。
- 结论：P0-05 的**正式请求上下文接线、身份快照、防串请求、清空不复活**已验证；**真实服务商 API 调用待用户真机配置验证**；**真机多账号/多角色验收待用户**。

## 五、全项目仍存在的样机及未接通功能

完整 14 字段矩阵见 `docs/engineering/R7-FUNCTION-GAP-MATRIX-20261220.md`。摘要：

| 编号 | 问题 | 优先级 | 本轮处理 |
|---|---|---|---|
| R7-GAP-01 | 群二维码扫码解析/跨账号入群/云端邀请协议未实现 | P0（P0-02 边界） | 视觉/动态码已接入；协议待授权 |
| R7-GAP-02 | 群设置→共享文件为固定示例文件（“样机文件，无实际附件”） | P1 | 已记录，未授权未改 |
| R7-GAP-03 | ME 资料库/群相册为固定示例图档，上传仅内存 blob | P1 | 已记录，未授权未改 |
| R7-GAP-04 | ME 隐私与权限仅内存状态，刷新丢失，未被运行时消费 | P1 | 已记录，未授权未改 |
| R7-GAP-05 | ME 黑名单选择器为空（`people` 来自空旧 `members`）、状态仅内存 Set，与单聊正式拉黑不同源 | P1 | 浏览器实测确认，已记录未改 |
| R7-GAP-06 | ME 个人功能→摇一摇仅 PREVIEW 浮层 | P2 | 已记录，未授权未改 |
| R7-GAP-07 | 钱包内首页“微信/记忆”alert 演示入口 | P2 | 已记录，未授权未改 |
| R7-GAP-08 | 小说工坊读者档案本地演示、作者主页链接未配置 | P2 | 页面已明示；仅记录 |
| R7-GAP-09 | 小说直播间模拟观众席/弹幕为本地模拟 | P2 | 页面已明示；仅记录 |
| R7-GAP-10 | 小说统计读者互动数字本地模拟 | P2 | 页面已明示；仅记录 |
| R7-GAP-11 | 小说工坊仅本机保存，未连接云端同步 | P2 | 页面已明示；仅记录 |

误报排除项（不是缺口）：群聊记忆空间 `v21R4GroupMemory` 正式读写设置并跳转 `memory-legacy.html?view=groups&groupId=`；聊天首页扫一扫/添加好友被 bridge 覆盖；settings 模型管理/角色生图/API 日志/音色绑定由 R3/bridge 接管；ME 收藏由 bridge `syncFavorites` 接管；主题商城演示说明是合法预览；钱包店铺送礼写正式 `chat_history`；陪伴模拟/查手机文字预览属虚拟互动边界；赴约默认场景仅在无真实对话时补全。详见矩阵第 3 节。

本轮核查为抽样入口加载 + 重点入口实测，未宣称全站每个按钮穷举；其他模块（通讯录、朋友圈、通话、桌面、游戏等）本轮未改，未发现新增样机 alert，深度交互验收仍以既有回归/真机为准。

## 六、需要用户确认的新增入口或视觉修改

1. **EDIT RECORD 增加“本人设定”输入行**：现有本人设定入口是 `worldbook/mask/mask.html` “人设描述（告诉 AI 你是谁）”与 `profile/edit-profile.html` “关于我 / 用户人设”，均已接通；`r21` 的 EDIT RECORD 当前只有 `NAME / BIO / SEX / DOB / COVER / SWITCH MASK`，没有本人设定输入。若要让用户在聊天 ME → EDIT RECORD 直接编辑本人设定，最小方案是在 `DOB / 04` 后追加同款 `PERSONA / 05` 单行/展开输入，复用 `.record-row` 原稿排版，不新增卡片/面板，保存写当前激活面具。**请确认是否增加；未确认前未改视觉。**
2. **群二维码跨账号入群**：是否新建云端群邀请/入群协议与扫码解析入口；涉及 Worker/身份/权限时先报告方案影响并等授权。本轮未改。
3. **摇一摇**：确认要做正式随机互动还是隐藏/标注不可用；本轮只记录。
4. **黑名单/隐私/资料库/共享文件**：后续授权修复时建议复用原稿现有页面与列表，不增加常驻按钮；若需新增上传/管理入口将先给最小位置方案再等确认。
5. **钱包演示图标/小说本地模拟**：钱包保持基础轮廓，小说页面已明示本地；是否改造/接入外部服务需用户另行决定，本轮未动。

## 七、未经授权、因此没有修改的功能

- 普通单聊/群聊页面视觉与输入区、单聊头像心声入口、群聊设置其他区域（封面/标题/BACK/群名/MEMBERS/成员头像/通知/归档/玩法等）。
- 通讯录、朋友圈、语音/视频通话及最小化组件、小手机桌面/壁纸、情侣空间、日记、记忆空间/群记忆页、小说工坊、全局设置、查手机、钱包/店铺/外卖/记账、游戏/咖啡馆/阅读/信封/海报/旅行等页面（仅只读核查）。
- R6 冻结项：首页封面选择器与持久化、单聊/赴约背景误触修复、赴约侧栏手势、ME 资料编辑、朋友圈图片正式存储/评论点击回复/角色生成朋友圈正式 AI、通讯录首字母、心声生成解析持久化及头像解密；API 预设重命名、模型选择页内折叠、自动翻译、顶部角色名称菜单、赴约顶部视觉、聊天 V19 定稿——全部未改。
- 其他页面的背景更换交互（群聊 `.group-cover`、朋友圈 `.moment-cover`、桌面壁纸、通话背景等）本轮未授权，未改。
- P1 缺口 R7-GAP-02～11 均未改代码；仅列矩阵与最小方案。

## 八、原稿缺失及真实外部服务阻塞

1. **真实服务商 API 凭据缺失**：P0-05 仅能用浏览器 mock 服务端捕获正式请求验证；不能宣称真实 OpenAI/DeepSeek 等服务商请求成功。需用户真机配置有效 API 预设后验证单聊/群聊/赴约/定时主动消息。
2. **群二维码跨账号入群协议缺失**：需要在服务端建立正式群邀请/成员权限/解析协议，并可能涉及登录态/身份核验/云端数据；本轮无现成协议，按指令先报告等授权，未新建。
3. **原稿缺口**：
   - 群二维码原稿已在资料库/归档找到并逐字节核对，不属于缺失。
   - 群共享文件、ME 资料库/隐私/黑名单/摇一摇等只有 r21 内原稿样机页，无已确认的正式独立原稿；后续如修复需用户确认原稿或按现有原稿结构最小接线。
   - 通讯录最终独立原稿、Special Messages / ACTION CENTER 完整原稿仍未归档（沿用 R6 记录）；本轮未启动 V10 赴约原稿移植与 Special Messages 片段归档，因 R7 范围只授权定点修复，相关源码只在对话消息中，未混入 R7。
4. **真机环境**：云主机无用户真实 Android/iOS/iPadOS/PWA 设备与真实键盘/文件选择器/触摸手势；真机视觉与交互最终签收由用户完成。
5. **钱包/小说外部服务**：钱包演示图标、小说本地模拟/云端同步属已明示限制或非核心轮廓；未经授权不接外部服务。

## 九、修改文件、提交 SHA、测试结果及发布回执

### 1. 修改文件清单（产品/配置）

- `chat/date/date.html`
- `chat/v21/r21.html`
- `profile/edit-profile.html`
- `shared/js/chat-notifier.js`
- `shared/js/chat-v21-bridge.js`
- `shared/js/chat-v21-chat-runtime.js`
- `shared/js/chat-v21-p0.js`
- `shared/js/mask.js`
- `shared/js/phone/chat-scheduled-role-context.js`
- `sw.js`

新增测试（5 个）：`tests/r7-group-settings-qr.browser.test.mjs`、`tests/r7-masks-profile.browser.test.mjs`、`tests/r7-ai-context.browser.test.mjs`、`tests/r7-date-identity.browser.test.mjs`、`tests/r7-scheduled-persona-source.test.mjs`。文档（4 个，后续文档提交）：`docs/engineering/R7-FINAL-REPORT-20261220.md`、`R7-FUNCTION-GAP-MATRIX-20261220.md`、`R7-VISUAL-SCOPE-AUDIT-20261220.md`、`R7-TAKEOVER-20261220.md`。

### 2. Git 提交与远端状态

分支：`integration/qa-mobile-candidate-1218`；远端 `https://github.com/Bella0960/q7v2k9n4x6r8.git`。提交链（按时间顺序）：

1. `d7c1787268139110d282c4d945ce8f5f734565eb` — 产品主改动 10 文件，440+/46-（`fix(r7): fix group settings header and wire formal group QR, masks and user persona`）。
2. `18fc932c1b3a3e365e205fc303d2fa1ed8e58725` — 新增 5 个 R7 测试文件（`test(r7): add R7 browser and source regressions`）。
3. `08a4d7ba909eeb989b3eba83e38b6bdc730a6b41` — `fix(r7): preserve legacy profile fields when saving active mask`；修复保存当前激活面具时旧 `wechatId` 等字段被清空，以及无 `sign` 字段时旧签名被清空（3 files：`chat/v21/r21.html`、`profile/edit-profile.html`、`tests/r7-masks-profile.browser.test.mjs`）。
4. `d19ba00ba4853a03b56bc3a0ff293fbe7a63f3d8` — `test(r7): harden mask profile browser test timing and diagnostics`；测试用 `node:test` 包裹、超时 15000、导航断言改为 `waitForFunction`（仅测试）。
5. `707d445ddbe4f760170a8ce6b33e45c13a223db1` — `test(r7): wait for mask overlay visibility before reading rows`；等待遮罩层行元素 `state:'visible'` 后再读 `innerText`（仅测试，**最终候选 HEAD**）。

- 产品/测试代码已推送：远端 `refs/heads/integration/qa-mobile-candidate-1218` 与本地 HEAD 均为 `707d445ddbe4f760170a8ce6b33e45c13a223db1`（2026-12-20 核验）。
- 文档提交：本报告所在 docs-only 提交（`docs/engineering/R7-*.md` 4 个文件，仅文档），推送到同一候选分支，不改变产品候选 SHA、构建产物与 QA 回执；最终文档提交 SHA 见 Issue #10 的 R7 后续回执评论。

### 3. 本地构建与专项测试

- `npm run build` 成功（最终候选 `707d445d` 重新构建，日志 `/tmp/r7-build-707d.log`）：本地 `dist/build-receipt.json` 为 `{"release":"515f8dc69bfc92a1eadf8be2","git":"707d445ddbe4f760170a8ce6b33e45c13a223db1","gitShort":"707d445","built":"2026-12-19T23:39:14.918Z","schema":1}`；本地 release 与 CI QA 的线上 release `5727983e2a3768405d8c6d0d` 不同，仅记录事实，本地构建仅证明本地产物存在，不能替代门禁/QA/真机。
- 本地 Node v22.23.4（CI v22.23.5）；浏览器最终复跑使用 Playwright Chromium 156（`/home/user/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`），另 `/opt/browser/chrome` v146 用于早期本地运行。
- 最终候选本地复跑（2026-12-20）：`tests/r7-group-settings-qr.browser.test.mjs` PASS、`tests/r7-masks-profile.browser.test.mjs` PASS、`tests/r7-ai-context.browser.test.mjs` PASS、`tests/r7-date-identity.browser.test.mjs` PASS；`tests/r7-scheduled-persona-source.test.mjs` + 既有 `tests/chat-scheduled-persona-source.test.mjs` PASS（8/8）。
- 完整本地 Node 套件曾跑一次（`/tmp/r7-full-node.log`，14m15s）：R7 全部通过；另 49 个与 R7 无关的本地环境失败项未被 CI 门禁报出（CI 门禁通过）；本地结果仅作辅助，不替代 CI 结论。
- 测试稳定性修正说明（仅测试，无产品改动）：
  - `r7-ai-context` 在途等待改为等待 `INFLIGHT_ALPHA_MSG` 之后的新 assistant 消息，避免旧同文案消息误判。
  - `r7-masks-profile`：`node:test` 包裹；`waitForFunction(location.pathname.endsWith('/profile/profile.html'))` 替代 `waitForURL`；EDIT RECORD 遮罩层 `.overlay` 初始 `visibility:hidden` 且有 `transition: visibility .35s`，Chromium 对隐藏元素 `innerText` 返回空串，改为点击后等待 `#overlay.active [onclick*="saveRecordMask"]` 首个元素 `state:'visible'`（15000ms）再读 `innerText`，修掉 CI 时序竞态。
  - `r7-masks-profile` 另用 Playwright Chromium 156、CPU 6x 限速临时副本跑 5 次均 PASS（临时副本已删除）。

### 4. 51 项发布门禁与唯一 QA 站发布回执

- 触发方式：`gh workflow run reusable-qa-request.yml --repo Bella0960/web-runtime-lab --ref main -f operation=release -f candidate=707d445ddbe4f760170a8ce6b33e45c13a223db1 -f confirmation=qa-only`；唯一 QA 站 `https://preview.mao520.com`。未合并 main、未修改生产环境、未另建测试站。
- 运行历史（均为 `web-runtime-lab` 的 `reusable-qa-request.yml`）：
  - `50546083252`（候选 `18fc932c`）：失败于 gate-27 浏览器 `tests/travel-storage.browser.mjs`；本地连续通过，判云端瞬态，未改产品。
  - `50546473123`（候选 `18fc932c`）：gate-49 三点失败：`tests/chat-home-avatar-and-mode-label.test.mjs:43`、`tests/r6-me-profile-edit.browser.test.mjs:116`、`tests/r7-masks-profile.browser.test.mjs`；由 `08a4d7ba` 修复产品兼容逻辑与测试。
  - `50548899001`（候选 `08a4d7ba`）：gate-49 仍报 `tests/r7-masks-profile.browser.test.mjs`，sealed 摘要无行号；本地三文件顺序与完整套件通过；`d19ba00b` 测试加固。
  - `50552420053`（候选 `d19ba00b`）：gate-49 定位 `tests/r7-masks-profile.browser.test.mjs:144 [ERR_ASSERTION]`（`/设定甲/` 读取为空）；确认根因为 `.overlay` 可见性过渡竞态，非产品丢面具；`707d445d` 改为等待可见后读取。
  - **`50554806432`（候选 `707d445d`）：success，16m28s，51 项门禁全部通过。** URL：`https://github.com/Bella0960/web-runtime-lab/actions/runs/50554806432`（job `155991784860`）。日志阶段：`SEALED_QA_STAGE:preflight` → `regression` → `post-test-guard` → `upload` → `origin-check`，末句 `Isolated QA-only release passed its private safety and origin checks.`；sealed 日志不逐项列名，到达 post-test-guard/upload/origin-check 即全部 51 项通过。
- 2026-12-20 线上回读（与最终候选核对一致）：
  - `https://preview.mao520.com/qa-build-receipt.json` → `{"sourceCommit":"707d445ddbe4f760170a8ce6b33e45c13a223db1"}`。
  - `https://preview.mao520.com/build-receipt.json` → `{"release":"5727983e2a3768405d8c6d0d","git":"707d445ddbe4f760170a8ce6b33e45c13a223db1","gitShort":"707d445","built":"2026-12-19T23:39:29.396Z","schema":1}`。
  - `https://preview.mao520.com/sw.js` → `CACHE_NAME='phone-app-pwa-v322-5727983e2a3768405d8c6d0d'`、`BUILD_RELEASE='5727983e2a3768405d8c6d0d'`，缓存清单含 `./chat/v21/r21.html` 及带 `mao_rev=5727983e2a3768405d8c6d0d` 的共享脚本。
  - `https://preview.mao520.com/account/index.html` HTTP 200；`/api/admin/bootstrap/status` 返回 `ok:true, initialized:true, configured:true, identityMode:"delegated", signInReady:true` 等；未登录访问 `/chat/v21/r21.html` 302 到 `/account/index.html`（登录守卫正常，非公开内容）。
- 状态口径：**代码已提交、已推送，51 项门禁通过，唯一 QA 站已发布并回读一致；真机未验收，未合并 main，未改生产环境。**

## 十、仍需用户真机验收的项目

1. **群聊设置顶部**：Android/iOS/iPadOS/PWA 真机查看群名下方英文编号/成员数是否无重叠；修改群名/成员数后同步；不同群切换/刷新无重复节点；顶部封面与安全区正常。
2. **群二维码**：真机点击 `[ QR ]` 原稿视觉、动态群名、清晰度、关闭/返回焦点；不同群二维码区分；当前仅群标识二维码，扫码不能入群——待用户决定是否授权跨账号协议。
3. **面具与本人设定**：真机在现有 `edit-profile` / `mask` 入口编辑、切换、清空、刷新、退出重进；若有应用退出/多账号切换，核对账号隔离；确认是否需要在 EDIT RECORD 增加 `PERSONA / 05` 行。
4. **AI 上下文**：真机配置真实服务商 API，验证单聊/群聊/赴约/定时主动消息读取当前激活面具及本人设定、角色人设/世界书/记忆正常、清空后不注入旧设定、切换面具期间不串会话/身份归属正确。
5. **P1/P2 未授权缺口**：待用户确认是否授权修复群共享文件、ME 资料库/隐私/黑名单、摇一摇、钱包演示图标、小说本地模拟/云端同步；未授权项保持现状。
6. **通用移动端**：覆盖 360/375/390/393/411/412/430/600/768px、Android 主测设备、iOS Safari、iPadOS、PWA 独立安装；键盘弹出/收起、输入框/底部手势条、横向溢出、滚动、文件选择器、真实触摸与视觉像素签收（本轮自动化不能替代）。
7. **既有冻结功能真机复核**：首页封面、单聊/赴约背景误触、侧栏手势、ME 资料编辑、朋友圈图片/评论/生成、通讯录首字母、心声生成/头像解密、API 预设重命名、自动翻译、赴约顶部视觉、聊天 V19 定稿。

---

**停止声明**：本轮已完成用户明确授权的可执行施工（P0-01～P0-05）、全项目真实性核查、缺口矩阵/待授权清单、本地专项、候选推送、51 项门禁与唯一 QA 发布（结果见第 9 节）、文档与 Issue #10 同步。按指令完成本轮后停止，不自动进入下一轮、不修改其他未授权应用、不合并 main、不触碰生产环境。是否达到 95 正式完成线以用户真机签收为准；当前不虚报正式完成。