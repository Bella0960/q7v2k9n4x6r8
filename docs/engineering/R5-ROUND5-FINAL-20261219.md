# MAOMAO｜第五轮正式产品完整性恢复与交互精修 · 交付报告（2026-12-19）

- 候选分支：`integration/qa-mobile-candidate-1218`
- 本轮基线（上一轮已发布 QA）：`ff2b8f64d2b4e29efd485ab10a5c3a2e2cd92021`（run `50497078740`）
- 本轮产品代码/测试提交：`97d16117b785712818c5356753cc9d23cff34e13`（源码、测试、`perf/r5-bench.mjs`）；后续门禁适配提交 `14be5fcf`（gate48 顶部模式菜单）、`22b64b12`（九档入场动画稳定等待）、`d7a03049`（R5 回归去固定等待竞态），最终 QA 候选 SHA：`d7a030499890a0592cbc8fb18f0688751aa86c4f`（已推送、已发布 QA）
- 唯一 QA 站：https://preview.mao520.com（已发布并回读一致）
- 唯一总控：`Bella0960/web-runtime-lab` Issue #10
- 本轮最低阶段签收线：**90/100**；正式签收线 95/100 与真机视觉最终签收由用户确认。

状态口径严格区分：**原稿视觉已恢复** / **交互已恢复** / **正式业务已接通** / **自动化已验证** / **QA 已发布** / **用户真机已签收**。本轮自动化与 QA 均不替代真机签收。

## 1. 原稿来源、位置与 SHA256

资料库最终原稿已归档到 `mao_work/round5-originals/`（工作副本，不随源码提交），SHA256 清单同 `/tmp/round5-originals.sha256`：

| 原稿 | 大小 | SHA256 | 本轮用途 |
|---|---:|---|---|
| `V19-R21(2).html` | 330400 | `8be45233c18aaedc86433c1cad09c619b050268137c9cee10e5e9a694f5609ab` | R21 聊天/群聊/特殊消息/设置模板；`#p-wallpaper` 的 `.wp-grid`、`.wallpaper-preview`、`.plus-tile`；`.inner-voice/.inner-hint`、`.ticket/.anniversary/.location-slip/.status-typing` 结构依据 |
| `diary-v19-hidden-functions-v4.html` | 242702 | `65e9d153afab0e22fc95ba8846cf63561b04715f69306c06a0d6db4d6d0bfe29` | 隐藏功能与心声解密（`decryptVoice()`、`typingTimer`、50ms/字）交叉核对 |
| `header-b-independent-back-row.html` | 5802 | `c1cbaec45bfd4a2d244e5b9866c1f24977058e1d9dd6ae3a5675fbfa5dfb0980` | 赴约 Header B：`.scene-header` 两行、独立返回行、`OFFLINE` 点击 `flipCode()` 切 `[ 离线 ]`、`.top-avatar-wrap` 点击 `openProfile()`、`.scene-meta` 点击 `flipMeta()` 中英切换 |
| `offline-cinematic-v10-sidebar-v5.html` | 50777 | `382f8f9098ed0d952e65babbfe76b8dc478a6797b78033178981e05ac61a6713` | 赴约侧栏 V5 字段：`avatarVisible/avatarShape/avatarSize/nameSize/infoGap/nameColor/frameColor/sceneMeta` 与滑动打开 |
| `system-terminal-settings-v9-function-repair-r3.html` | 1217750 | `74711e90deda260d9f445598fd9f4f33c4fb3d8b0c7040c3ce8bd81f80d6d731` | R3 设置 01–13 原稿；`.glass` 居中半透明白色浮层组件（含 `backdrop-filter:blur(14px)`、`--accent:#886060`）；R3-02 页内折叠模型选择 |
| `mao-group-qr-v1.html` | 6337 | `d6b324b8bfb62895d6e7f36933a6c5984fa9eacbb2a5cad156f6436a1df0dd01` | 群二维码/群资料相关原稿交叉核对，未另造新视觉组件 |
| `V19-R34-chat-home.html` | 85434 | `5eb8920295cc9e2df3f222db4f72922ca20f4d7596f4ecd4b13d58cb33811a2a` | 聊天首页既有结构与交互核对，保留第四轮成果未重排 |

资料库云文档 URL（本轮早期下载核对）：`https://feishu.doubao.com/drive/file/C1I9bShjGoAfhJxBjs2cDSkjn3d`、`.../Hg1kb24mtoW6Zvxukg2cNlp3nXb`、`.../HGVVb1ZuVo9jdNxjYJicvNhmn0F`、`.../OX7UbZ4UMoKup5xzniycNjkYncb`、`.../TMbXbsj1ao7ReFxXurAcbxmxn3e`、`.../IeaVb2Zw3oaaqzxYLlBcwYoVnKb`。

查找范围与缺口（如实记录，不猜测设计）：
- 通讯录最终原稿、Special Messages / ACTION CENTER 完整原稿不在资料库 6 份云文档中；本轮以 `V19-R21(2).html`、`diary-v19-hidden-functions-v4.html` 的既有结构/事件机制与正式实现交叉核对，不另造视觉。
- `.sys-divider` 在 7 份归档原稿与当前仓库全量检索均未找到（当前原稿与正式实现均不存在该选择器），不计作遗漏，不伪造组件。
- Header B 原稿仅有单个 `.top-avatar-wrap` + `openProfile()`；任务描述中“双方头像布局/点击顶部显示头像的另一机制”在归档原稿与历史实现中未找到更多依据，当前按原稿实现单角色头像 + 档案浮层，缺口保留给用户确认。
- `#p-wallpaper` 原稿页头为 `[ BACK ] / [ SAVE ]` 与 `[ NONE ]`，原稿没有 `[ CLOSE ]`；p0 覆盖层选择器保留 `[ CLOSE / CANCEL ]`、`[ SAVE ]`、`[ RESET DEFAULT ]`。未为满足文案强行给原稿页加按钮。
- R3 `.glass` 原稿自带 `backdrop-filter:blur(14px)` 与酒红 `--accent:#886060`，与任务“禁止磨砂玻璃”及用户黑白灰偏好存在文字冲突；按“原稿优先”直接复用原稿 CSS，未自行替换；需用户真机确认最终口径。

## 2. 各批施工内容、直接复用位置与新增业务适配

### 第一批（P0-01～03）聊天顶部入口与赴约完整恢复
- **P0-01**：`chat/v21/r21.html` 点击 `#chatName` 不再直接跳赴约，而是展开原稿选择浮层 `#chatModeSheet`（线上/线下赴约/角色档案/聊天头像 4 项）。线下进入 `chat/date/date.html?from=chat&id=<roleId>`；切换保留角色身份、聊天历史、背景、输入草稿；返回恢复原聊天。原稿结构取自 `V19-R21(2).html`。
- **P0-02**：`chat/date/date.html` 按 `header-b-independent-back-row.html` 保留 `.scene-header.header-b` 两行：独立返回行 + `.id-row` 头像 + `.scene-meta`；`OFFLINE` 点击 `flipCode()` ↔ `[ 离线 ]`，`.scene-meta` 点击 `flipMeta()` 切中/英；`.top-avatar-wrap` 点击打开 `#dateProfileSheet` 档案浮层（原稿 `openProfile()` 机制）。动画与层级来自原稿 style 块。
- **P0-03**：侧栏 `#drawer` 按 `offline-cinematic-v10-sidebar-v5.html` 补齐/接线 `avatarVisible/avatarShape/avatarSize/nameSize/infoGap/nameColor/frameColor/sceneMeta`、字数长短模式、雪景开关、翻译/字体缩放与 `#dateVoiceTranslate`（朗读/翻译设置）等；全字段读写 `date_v5_scene_opts`、`date_writing_opts`、`date_translation_<roleId>`，刷新恢复并实际作用于赴约页面/生成；新增赴约模式（长/短线下）与触觉状态。侧栏打开/关闭沿用原稿 `.v5-scene .drawer`（非底部抽屉）。

### 第二批（P0-04～06）群聊身份、成员管理与视觉细节
- **P0-04**：正式群成员视图包含本人：本人调用正式角色库，按 `type:'self'`/`role:'owner'` 映射为群主；本人计入成员总数（本人 + 两个角色 = 3 人），不计入 AI 自动生成/私聊成员列表，不重复添加；历史群聊通过统一成员视图兼容；刷新/退出重进保持一致；成员管理/治理规则复用 `GroupGovernance` 与正式 `phone_groups.group.settings`/成员字段。
- **P0-05**：`shared/js/chat-v21-p0.js` 群聊设置封面按 `V19-R21(2).html` 原稿恢复群名称与封面底部英文层级/位置/字号字距/留白，修复名称与底部英文重叠挤压；长名称沿用原稿换行/适配，不改用户群名称规避。
- **P0-06**：保留 P0-05 正式 `group.settings`/成员字段与 `GroupGovernance`；复核群资料、成员管理、群主/管理员展示、头像昵称、点击翻译、隐藏操作入口、成员资料浮层、群聊机制浮层、群聊记忆空间、秘密身份、旁观模式、共享历史、禁言及私聊权限；群聊自动轮转总回合硬顶 3 轮保持。

### 第三批（P0-07）通讯录完整性
- `shared/js/chat-v21-bridge.js` 通讯录：恢复英文/标签文字点击翻译（保留 `translate` 事件与原稿提示）；正式分组创建/编辑/删除/成员归属写入 `phone_contact_groups`，读取正式联系人与角色库数据，分组删除不删联系人；不同账号隔离；通讯录/朋友圈分组关联核对保留；点击、长按、翻译、展开交互均有回归。
- 依据：`V19-R21(2).html` `#p-contacts` 模板与 `diary-v19-hidden-functions-v4.html` 隐藏交互；通讯录最终独立原稿缺失已在第 1 节记录。

### 第四批（P0-08～09）心声与外语自动翻译
- **P0-08 心声**：`chat/v21/r21.html` + `shared/js/chat-v21-p0.js` 复用原稿 `.inner-voice` / `.inner-hint` / `decryptVoice()` / `typingTimer` 机制：普通消息不再默认展示完整心声；消息底部保留按需 `[ 心声 ]` 隐藏入口；点击以 50ms/字星号→明文打字机浮层显示真实 `innerVoice`，不使用固定示例文本；单活动计时器/消息独立清理（切会话、删除、退出、重复点击不叠计时器）；不把心声混入正文，不删旧心声数据；不新增白色卡片。
- **P0-09 自动翻译**：`shared/js/chat-v21-chat-runtime.js` + `shared/js/chat-v21-p0.js` + `chat/v21/r21.html` 新增正式自动翻译：对方中文/本人中文不翻译；对方外语（英/日/韩等）及中外文混合自动识别并向上原文、下中文译文；译文默认展开、可折叠持久化；保留原长按点击翻译（`translateChatMessage`）；结果与消息 ID 关联写入正式历史/ `v21_auto_translation_attempts_<account>` 防重复请求；失败不阻塞原文；切换账号/角色/群聊不串译文；改写/重玩/撤回/删除同步清理/失效译文。复用既有翻译服务/`translationHTML` 折叠结构，不重设计气泡。

### 第五批 特殊消息组件完整性审计
- 逐项核对并接线：礼物凭证（`.ticket/.ticket-title/.ticket-main/.ticket-foot`）、亲属卡（`.ticket.family`）、纪念日（`.anniversary`）、位置分享（`.location-slip`）、心声解密、`.status-typing`、群成员私聊过渡提示；全部使用原稿结构与既有正式富消息模型，不建第二套消息系统。
- 原稿固定示例角色/文字/`alert()` 由正式角色/数据/浮层替换；亲属卡 `accepted=true` 持久化并刷新保持；位置分享仅手动虚拟地点，不调用真实 GPS；红包/转账/礼物/亲属卡均为内部虚拟账本，不接真实资金。新增 `tests/r5-special-audit.browser.test.mjs`。

### 第六批（P0-10～13）R3 设置 API 预设专项
- **P0-10**：保留 R3-02 页内上下折叠模型选择（`.mao-model-fold`），不恢复被否决的 V38 独立磨砂弹窗，不新增白卡片、不改 R3-02 原布局；模型拉取/搜索/选择/手填继续可用。模型选择与右上角 API 预设切换仍是两个组件。
- **P0-11**：`settings/js/v9-real-bridge.js` 新增长按方案名称（520ms）显示 `[ RENAME ]` 隐藏操作；点击打开原稿 `.glass` 居中半透明浮层编辑；默认方案在内的所有方案可重命名；名称与唯一 ID 分离，不改 ID/地址/密钥/模型/active；右上角与列表即时同步；刷新保持；取消不改；空名明确提示；继续复用 `api_profiles_v1`/`api_active_profile`/`api_settings`，不新建配置存储、不泄露密钥。
- **P0-12**：重命名浮层直接复用 `system-terminal-settings-v9-function-repair-r3.html` 的 `.glass` / `.glass-panel` / `.glass-head` / `.field` / `.form-actions` 原稿 CSS 与入场退场动画；仅新增重命名输入与错误行，未自造普通白卡片/磨砂通用弹窗/底部抽屉/装饰图标。
- **P0-13**：弹性抖动由原稿 `.holo` transition 保留；`installProfileControls` 改用 `root.host.dataset` 防重复安装；状态机 `stableOpen/stableClose` 统一管理 class/inert/aria/焦点/滚动；`beginPress` 长按计时器、`pointermove` 取消、`pointerup/pointercancel` 清理；`R3_HOLO_STABLE_CSS` 固定 transform 基线；`stabilizeScroll` 仅在浮层打开期间锁滚动、关闭后恢复，避免破坏普通页面滚动/保存按钮；连续 20 次正常开关、动画中途点关闭（shadowRoot 下真实 `.click()`）、15 次快速重复点击、键盘/重命名后重开、切换后重开与页面退出重进均稳定。
- 本轮修复回归：`settings-r3-wiring.browser.mjs` 全 7 段 PASS；`settings-r3-consumption.browser.mjs` 6/6 PASS（按真实通话路由适配旧非门禁断言，未删除断言）。

### 第七批 单聊设置 01–07 正式运行时消费
- `shared/js/chat-v21-chat-runtime.js`：`NS.chatSettings(roleId)` 读取 `v21_chat_settings_<roleId>`；`historyLimit(roleId)` 消费 `contextCount`（10/20/30/50 条映射 `chat_memory_limit_<id>`）；`buildSystemPrompt` 消费 `memorySummary`/`timeAwareness`（关闭/真实时间/虚拟时间，虚拟时间含 `virtualDate/virtualTime/virtualScene`）；`requestFields` 按角色消费 `requestStream/chat_stream_<id>`（关闭时 `stream:false`）；`multiBubble/bubbleMode` 控单条/多气泡；`feedback/soundMode` 静音；`walletRead` 走 `PhoneContext.setWalletContextPermission`；`proactive/contactInterval/autoPost/autoCommentMoments/roleAutoInteract/autoCall/autoChat/callMode/followUp` 同步既有正式键并实际被运行时消费；blocked 守卫；全库 `stickerScope`；`autoChat` 延迟续聊由正式 runtime 执行（`runGeneration({autoChat:true})`），并移除 r21 R07 旧样机自动回复脚本，避免真实回复与“样机回复”并存；生成期间 `.status-typing` / `_streaming` 状态统一。
- `shared/js/chat-v21-p0.js`：`r4ApplyChatSettingSideEffects` 写旧正式键并 `r4EmitChange` 广播 `mao:chat-setting-change`；`v21RenderChatSettings` 保持原稿 00 目录 + 01–07 全部板块与子项。
- `chat/v21/r21.html`：`r5ChatId()` 统一从 `state.contactId || __MAO_V21_CHAT_ID__ || meta || URL` 解析角色 ID，修复 `textSnow/chatAvatar` 误用显示名当角色 ID 的问题；`toggleChatSnow/toggleChatPortrait/v21R4Toggle` 写入正式键并即时作用于页面；`avatarRecord/renderOfflineHeader` 兼容正式空成员表并读取正式头像；`mao:chat-setting-change` 按角色 ID 过滤。
- `shared/js/chat-v21-bridge.js`：`callMode` 接 `window.startCall`/来电 `[ ACCEPT ]` 使用对应语音/视频正式入口；通话状态回写历史。

### 第八批 背景选择器原稿恢复
- `chat/v21/r21.html` `#p-wallpaper` 原稿页：`.wp-grid` 三张默认预设缩略图（`chat/chat/assets/r21-snow.jpg`、`r21-forest.jpg`、`r21-ridge.jpg`）+ `.plus-tile` 本地图片入口、选中态、`.wallpaper-preview` 预览（`PREVIEW / 01..04` 或 `NONE`）、`[ NONE ]` 恢复默认、`[ SAVE ]` 保存、`[ BACK ]` 返回；原稿该页无 `[ CLOSE ]`。
- `shared/js/chat-v21-p0.js` 暴露 `v21R4LoadBgValue/v21R4SaveBgValue/v21R4RemoveBgValue/v21R4ApplyBgValue`；正式 key `chat_bg_<conversationId>` 优先 `MAOMAOWallpaperStore`(IndexedDB) 与 p0 方法；本地图转 JPEG dataURL(max 1600,q0.86) 写 IndexedDB；三张预设 URL 因 `saveByKey` 仅接受 `data:image/` 按既有 p0 逻辑回退 `localStorage['r4bg_chat_bg_<id>']`（刷新仍恢复，隔离成立）；`[ NONE ]` 清除并还原默认；toast 使用“背景已保存/已恢复默认背景”，无“样机”。保留第四轮背景点击入口、IndexedDB、角色隔离、各页独立 key（赴约/桌面/R3 共用入口不改其 key 与原有结构）。

### 第九批 全局交互精修与遗漏排查
- 对聊天首页、通讯录、单聊、群聊、创建群聊、群聊设置、单聊设置、朋友圈、我的资料、赴约、语音/视频通话、R3 设置逐页核对点击事件/隐藏入口/点击翻译/长按/展开收起/弹性动画/打字机/头像位置/透明浮层/返回/持久化/演示残留。
- 本轮发现并关闭的额外缺陷：`r5ChatId` 角色 ID 解析、`avatarRecord` 空成员表异常、r07 样机自动回复残留、`stabilizeScroll` 在关闭状态阻断页面滚动导致保存按钮点击失效、长按重命名与非打开状态 holo 边界。`tests/r4-chat-journey`、`tests/r4-mobile-nine-width`、`tests/r5-mobile-interactions` 覆盖主要真实交互路径。
- 未扩大范围：不新增停止生成按钮；不重做整体设计；不新增无关应用；不改 V19/R21/R3 视觉体系；不改生产环境/不合并 main/不另建测试站/不删用户数据。

## 3. 新增/修改文件与复用清单

- `shared/js/chat-v21-p0.js`：单聊设置 01–07 渲染/副作用/事件；正式背景 helper；心声/自动翻译/特殊消息/群聊本人成员/群聊封面；启动/路由接线。
- `shared/js/chat-v21-chat-runtime.js`：settings runtime 消费、请求字段/系统提示/上下文限制/自动续聊/翻译/状态。
- `shared/js/chat-v21-bridge.js`：通讯录分组/点击翻译、群成员映射、呼叫接线、朋友圈联动。
- `chat/v21/r21.html`：原稿页面结构与点击翻译/长按/展开/心声/特殊消息/背景原稿页正式桥接/设置安全 ID。
- `chat/date/date.html`：Header B、侧栏 V5 字段、背景/触觉/赴约模式/语音翻译设置。
- `settings/js/v9-real-bridge.js`：R3 `.glass` 重命名浮层、holo 弹性状态机、长按入口、滚动锁定边界、原稿 CSS 注入。
- `perf/r5-bench.mjs`：可重复性能基准（`--root --out`，headless Chromium 390×844）。
- 测试：新增 `tests/r5-formal-round5.browser.test.mjs`、`tests/r5-background-wallpaper.browser.test.mjs`、`tests/r5-mobile-interactions.browser.test.mjs`、`tests/r5-special-audit.browser.test.mjs`；适配 `tests/chat-rich-messages.browser.test.mjs`（排除翻译引擎请求后继续统计真实生成重玩，未删断言）、`tests/r4-chat-journey.browser.test.mjs`、`tests/r4-mobile-nine-width.browser.test.mjs`（等原生入场动画结束再测九档几何，未放宽断言）、`tests/chat-light-surfaces-browser.mjs`（gate48 顶部名称先展开 4 项模式菜单再进赴约，保留原赴约/回退断言）、`tests/r5-formal-round5.browser.test.mjs`（固定等待改为状态轮询/首字观察器，保留并强化全部断言）、`tests/settings-r3-wiring.browser.mjs`、`tests/settings-r3-consumption.browser.mjs`（按真实 `video-call/voice-call/call-ui/call` 路由与挂断按钮适配旧基线，未删断言）。

## 4. 自动化与浏览器测试结果（本地 Chromium 146.0.7680.31）

通过：
- `tests/r5-formal-round5.browser.test.mjs`：4 行 PASS——`PASS R5 chat translation/inner-voice/contacts/date`、`PASS R5 chat settings runtime consumption`、`PASS R5 R3 preset rename & holo stability`、`PASS R5 formal round5 regression`。实际验证：点击翻译、心声默认隐藏+50ms 解密、通讯录分组与翻译、赴约 Header B 折叠/档案/英文翻译/侧栏/`#dateVoiceTranslate`/短线下模式；上下文 10 条=11 messages（含系统）、关闭时间感知不注入、开启虚拟时间注入 `2030-01-02 08:30 咖啡馆`、per-role `stream:false`、`.status-typing` 出现与清除、autoChat 第二次正式生成且无样机文本、聊天头像/文字积雪 UI 开关写入 `v21_chat_settings_A`、广播正确角色 ID、刷新/聊天页生效、R3 20 次开关/中途关闭/快速点击/长按重命名/空名/取消/刷新恢复。
- `tests/r5-background-wallpaper.browser.test.mjs`：`PASS R5 background wallpaper formal store/isolation`（三预设/本地图/选中/预览/NONE/保存/刷新恢复/角色 A-B 隔离/无样机 toast）。
- `tests/r5-mobile-interactions.browser.test.mjs`：390×844、411×818、600×960 三档 PASS；输入聚焦、软键盘缩视口、收起恢复、横竖屏、创建群聊/赴约档案浮层/R3 重命名浮层无越界；`manifest display=standalone`。
- `tests/r5-special-audit.browser.test.mjs`：`PASS R5 special message components formal wiring`（location/亲属卡 accepted 持久化/纪念日/虚拟位置不触真实 GPS）。
- `tests/chat-rich-messages.browser.test.mjs`：`P0_04_RICH_MESSAGES_PASS`（翻译引擎请求不混入生成请求计数，重玩/富消息/群互动/刷新恢复通过）。
- `tests/r4-chat-journey.browser.test.mjs`：`PASS R4 chat journey @ 390px`（390 全旅程、顶部模式菜单 4 项→赴约→返回、群聊/设置/背景隔离/朋友圈真实角色）。
- `tests/r4-mobile-nine-width.browser.test.mjs`：`PASS R4 mobile nine-width geometry @ 360/375/390/393/411/412/430/600/768`。
- `tests/settings-r3-wiring.browser.mjs`：7 段全 PASS（`sections/02/03/07/11/wallpaper/chat`）。
- `tests/settings-r3-consumption.browser.mjs`：6 段全 PASS（`profiles/depth/reply/stickers/calls/appearance`，连续两次运行通过）。
- 此前运行通过保留：`group-settings-alignment.browser.test.mjs`、`group-settings-home.browser.test.mjs`、`group-settings-runtime.browser.test.mjs`、`r4-packet-opened.browser.mjs`、`r4-background-picker.browser.mjs`、`r4-date-bg-picker.browser.mjs`、`r4-desktop-wallpaper.browser.mjs`、`settings-r3-chat-background.browser.test.mjs`（8/8）。

历史非门禁基线漂移（未删除断言，未纳入默认 `node --test`）：
- `tests/chat-r21-settings.browser.mjs` 仍依赖旧 `chat/chat/chat-detail.html?id=g1` 的 `#chat-messages`；现该 URL 重定向 r21。
- `tests/chat-r21-detail.browser.mjs` 依赖旧 chat-detail DOM 与 `ChatHeartPolicy.appendHearts` 自动刷新假设；现 r21 仅对正式含 `innerVoice` 的消息渲染 `[ 心声 ]`。
- 二者属第四轮已记录的历史漂移，本轮未改旧断言也未伪造通过；后续应按真实 r21 入口重写为新回归（不删断言）。本轮已按真实路由修复同类的 `settings-r3-consumption.browser.mjs`。

- `tests/chat-light-surfaces-browser.mjs`（gate48）：24/24 PASS；按 P0-01 新交互先断言 `#chatName` 展开 `#chatModeSheet` 4 项，再点击线下赴约进入 `date.html?id=light-qa`，返回恢复 `r21.html` 与角色名。
- 本地完整门禁演练：`node --test --test-concurrency=1` 共 3079 项，其中 1 项为旧基线 `r4-mobile-nine-width` 的入场动画恰逢加载导致 768px 瞬时 +10px 假溢出，改为等待 `nf-enter` 结束后转绿；其余 49 项为本机旧 git 2.34 不支持 `merge-tree` 的 `engineering-qa-*` 环境基线（与第四轮相同）。
- 云端公共隔离工作流完整 51 项发布门禁：**全部通过**（run `50523642843`，2026-12-19 13m49s，job `155894332952`）；期间未删除断言、未降低门禁；首次部署尝试 `50521245281` 的 51 项门禁同样全通过、产物已上线且 SHA 一致，但部署后安全守卫返回 `other-guard`；使用同一已测试 SHA 重跑后全绿并完成回读。

## 5. 性能测量（本地 VM，headless Chromium 146.0.7680.31，390×844，无节流）

方法：`perf/r5-bench.mjs --root <dist> --out <json>`；基线 worktree `/tmp/mao-r5-base`（detached `1256acce...`）`npm run build` 后与候选 `97d16117...` `dist` 对比。各跑多轮记录波动（工作树/宿主后台负载会引起偶发长帧，未选择性忽略基线异常）。

| 指标 | 基线（1256acce，多轮） | 候选（97d16117，多轮） | 说明 |
|---|---|---|---|
| 进入首页中位 | 402–471ms | 379–467ms | 同一量级，无显著回退 |
| 进入单聊中位 | 656–736ms | 709–877ms | 有波动，未宣称提升 |
| 进入赴约中位 | 435–481ms | 417–539ms | 同一量级 |
| 聊天列表 40 角色渲染 | 8–10ms | 4–62ms | 多数 4–10ms，宿主负载时有抖动 |
| 300 条长历史就绪 | 112–134ms | 119–289ms | 多数 119–146ms；首轮曾 547ms 后复测恢复 |
| 聊天 DOM 节点数 | 2053 | 1914 | 减少 139 个（-6.8%），确定性结果 |
| 20 张贴纸加载 | 4ms / 20 张 | 3–5ms / 20 张 | 全部加载 |
| 60 步长滚动 | 均帧 16.47–23.9ms，多数 max 17–18ms；偶发 1 帧 >34ms | 均帧 16.16–18.95ms，多数 max 17–40ms；偶发 1–2 帧 >34ms | 双方均有宿主抖动的偶发离群，无稳定回归结论 |
| 进入 R3 | 912–1109ms | 896–1070ms | 同一量级 |
| R3 holo 20 次开关 | 1385–1405ms | 1341–1485ms | 动画保留，无累积 |
| 资源增长 | nodes/listeners 基线起始 44.8k–44.9k / 29.9k–30.3k → 结束相同；deltaNodes=0 deltaDocs=0 deltaListeners=0；heap +1.76MB | 结束时 41.9k–42.0k / 28.7k；deltaNodes=0 deltaDocs=0 deltaListeners=0；heap +1.80–1.81MB | 最终资源节点/监听器约降 5–6%；测试本身无泄漏；未做内存泄漏深度剖析 |
| holo 最终状态 | trigger `[254.984375,142,108.015625,47.96875]`，holo `[0,844,390,844]`，phoneScroll `[0,0]`，class `holo`，inline null，pageErrors 0 | 相同 trigger/holo/phoneScroll/class/inline，pageErrors 0 | 位置与状态稳定一致 |

结论：本轮只报告实测数据，不宣称全面性能优化；确定性改善为聊天 DOM 节点数与最终资源节点/监听器数量，其他指标在宿主抖动范围内同量级。

## 6. 唯一 QA 站发布回执（已发布并回读）

- 发布通道：`Bella0960/web-runtime-lab` `.github/workflows/reusable-qa-request.yml`，`operation=release`、`confirmation=qa-only`、`candidate=d7a030499890a0592cbc8fb18f0688751aa86c4f`；未触碰生产环境/main/identity core，未另建测试站，未触发私有仓 Actions。
- 最终成功 run：**`50523642843`**（成功，13m49s，job `155894332952`，2026-12-19T18:27:59Z 开始，2026-12-19T18:41:48Z 左右完成）；51 项门禁全部通过后部署既有 QA Worker。
- `https://preview.mao520.com/qa-build-receipt.json` 回读：`{"sourceCommit":"d7a030499890a0592cbc8fb18f0688751aa86c4f"}`。
- `https://preview.mao520.com/account/index.html` 回读：meta `content="4676e02144574b48ebdfdc8e"`；构建信息 `release:"4676e02144574b48ebdfdc8e",git:"d7a030499890a0592cbc8fb18f0688751aa86c4f"`。
- `https://preview.mao520.com/sw.js` 回读：`CACHE_NAME = 'phone-app-pwa-v322-4676e02144574b48ebdfdc8e'`，`BUILD_RELEASE = '4676e02144574b48ebdfdc8e'`。
- `https://preview.mao520.com/api/admin/bootstrap/status` 回读：`ok:true, initialized:true, configured:true, identityMode:"delegated", qaIdentityCore:true, identityAuthorityConnected:true, identityAuthorityInitialized:true, signInReady:true, qaSetupAllowed:false`。
- 回读时间：2026-12-19T18:42:43Z（北京时间 2026-12-20 02:42:43）。QA 构建的 `sourceCommit` 与最终测试候选完全一致；QA 已发布，用户真机验收仍待完成。后续仅新增本报告/矩阵/交接文档提交，不改变构建产物与 QA 回执。

## 7. 用户手机验收清单（真机 / PWA）

1. **聊天顶部模式菜单**：单聊点击角色名称 → 出现 4 项菜单（不是直接赴约）；分别切换线上/线下赴约/角色档案/聊天头像；返回后角色、历史、背景、草稿保持；快速重复点击不残留浮层。
2. **赴约页**：Header B 两行布局、返回行独立、顶部头像隐藏/点击打开档案、`OFFLINE` 点击变 `[ 离线 ]`、英文状态点击变中文；右侧场景信息打开侧栏（左侧滑出非底部）；逐项改字数长短/雪景/语音/翻译/字体缩放/头像显示/头像形状/大小/颜色，刷新与重进保持且页面实际变化；背景点击换图/恢复默认。
3. **群聊**：本人建群+2 角色 → 成员共 3 人且本人为群主；成员管理包含本人并可管理他人；封面群名不压底部英文；群资料/成员资料/点击翻译/秘密身份/旁观/共享历史/禁言/私聊权限/群记忆空间可用；自动往返不超过 3 轮。
4. **通讯录**：新建/改名/删除分组、调整成员归属、刷新/退出重进保持；删除分组不删联系人；点击英文/标签翻译；不同账号不串分组。
5. **心声**：普通消息默认不直接展示完整心声；点击 `[ 心声 ]` 有星号隐藏→逐字解密（约 50ms/字）；连续点不叠加动画；切换会话/删除后无残留。
6. **自动翻译**：对方英文/日文/韩文/中外混合消息自动出现上原文下中文；译文默认展开并可折叠，刷新保持且不重复请求；中文消息无多余译文；长按翻译仍可用；切换角色/账号不串译文。
7. **特殊消息**：礼物凭证/亲属卡（接受后状态刷新保持）/纪念日/位置分享（仅手动填虚拟地点，不弹真实 GPS）/正在输入/群私聊提示；视觉与交互按原稿。
8. **R3 设置**：02 模型选择仍为页内折叠（不弹 V38 磨砂窗）；右上角方案名称单击展开/切换/关闭，长按出现 `[ RENAME ]` → `.glass` 居中半透明浮层改名、空名/取消/保存/刷新；连续开关 20 次与快速点击不移位/不残留/不卡死；确认 `.glass` 原稿模糊/酒红是否符合黑白灰预期。
9. **单聊设置 01–07**：上下文条数、记忆总结、时间感知（真实/虚拟时间）、流式关闭、多气泡/单条、静音、自动聊天（只出现正式回复、无“样机回复”）、文字积雪、聊天头像、通话设置、自动发动态/追问/评论/互动等逐项改变并实际生效；刷新/切换角色不串设置。
10. **背景选择器**：聊天背景页三张预设缩略图+加号本地图+选中态+预览+NONE/SAVE/BACK；预设与本地图保存后刷新/退出重进仍在；角色 A/B 隔离；赴约/桌面/R3 各自背景独立。
11. **九档/PWA/真机**：360/375/390/393/411/412/430/600/768、390×844、411×818、600×960；无白边/裁切/横向溢出/键盘遮挡；PWA 独立窗口；实体 Android/iOS/iPadOS 与系统键盘仍待真机确认。

## 8. 未完成项与真实阻塞

1. `.sys-divider` 原稿/仓库均未找到，未实现不伪造。
2. 通讯录最终独立原稿、Special Messages ACTION CENTER 完整原稿不在资料库归档，按现有原稿与正式实现核对；若用户提供最终原稿需再做逐像素/逐事件差异复核。
3. Header B“双方头像布局/点击顶部显示头像的另一机制”原稿缺失，当前为单头像 + 档案浮层。
4. R3 `.glass` 原稿模糊与酒红强调色与任务文/个人偏好有冲突，按原稿优先，待用户确认。
5. 背景预设三张因正式 store `saveByKey` 仅接受 data URL，按 p0 逻辑写 `localStorage['r4bg_chat_bg_<id>']`；本地图片进 IndexedDB；刷新恢复已测，若要求预设也进 IndexedDB 需改存储层签名（未擅改）。
6. 历史非门禁 `tests/chat-r21-settings.browser.mjs`、`tests/chat-r21-detail.browser.mjs` 基线漂移未重写；未删除断言。
7. 真机 Android/iOS WebKit/PWA 独立安装、真实系统键盘、系统文件选择器、实际 TTS 发声、真实服务商 API 及视觉像素签收未执行；Chromium 自动化不替代真机验收。
8. 本轮不新增停止生成按钮（按任务要求等待用户确认交互）。

## 9. 分项评分（工程/自动化口径）

| 维度 | 得分 | 说明 |
|---|---:|---|
| 原稿一致性/视觉恢复 | 14 / 15 | 7 份归档原稿核对；`.glass`/背景页/Header B 口径按原稿；缺失原稿已记录 |
| 功能完整性 | 13.5 / 15 | P0-01～13 可执行项全部施工；sys-divider/通讯录独立原稿/Header B 双头像缺口如实保留 |
| 业务接线 | 14 / 15 | 单聊 01–07 runtime 消费、R3 重命名、翻译/心声/联系人/群聊/赴约/背景正式键接通；预设背景 localStorage 回退属既有存储边界 |
| 数据持久化与隔离 | 15 / 15 | 角色/账号隔离、刷新/重进、译文/心声/亲属卡/背景/分组/设置持久化实测通过 |
| 交互连续性 | 9.5 / 10 | 模式菜单/Header B/侧栏/长按/弹性/holo 20 次/心声/翻译通过；真机键盘与视觉手感待确认 |
| 移动端九档适配 | 9 / 10 | 九档+390×844/411×818/600×960 自动几何通过；实体设备/PWA 待用户验收 |
| 性能 | 4 / 5 | 有前后测量与资源数据；未宣称全面优化，宿主抖动明显 |
| 测试与工程纪律 | 9.5 / 10 | 新增永久回归，未删断言，修复 51 门禁前回归；旧非门禁 2 项漂移待重写 |
| QA 发布与回执 | 5 / 5 | 51 项门禁通过，唯一 QA 站已发布，`sourceCommit`/account/SW/status 回读一致 |
| **总分** | **93.5 / 100** | 达到 90 阶段线；低于 95 正式签收线，不宣称正式完成 |

## 10. 下一步施工起点

- 本轮可执行施工、完整 51 项门禁、唯一 QA 站发布与回读已完成；当前停止于等待用户真机验收。
- 用户按第 7 节清单真机验收；根据反馈处理 `.glass` 模糊/酒红口径、Header B 双头像（若需）、背景预设进 IndexedDB、旧非门禁测试重写；
- 用户确认后再评估停止生成按钮等未授权扩展。
