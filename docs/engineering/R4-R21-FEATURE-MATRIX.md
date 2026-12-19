# MAOMAO 第四轮 R21 聊天完整性 · 功能对照矩阵（截至 2026-12-19，P0-04 `c515bb5f` + P0-05）

对照来源：A = 用户 R21 最终原稿 `V19-R21(2).html`；B = 仓库历史正式实现；C = 当前 QA 版本（https://preview.mao520.com/，回执 SHA 见文末）。
状态说明：**已恢复**＝已实现并有自动化/本地证据，真机视觉待用户确认；**部分**＝已有接线但存在明确缺口；**未完成**＝本轮尚未施工。

| 功能 | A 原稿位置 | B 历史实现 | C 当前状态 | 缺失原因 | 修复提交 | 验收结果 |
|---|---|---|---|---|---|---|
| 聊天首页 | `create('home')`、rootnav、会话列表 | `chat-v21/home.html` + bridge 会话列表 | 已恢复原稿对齐（头像右列、名称 15px serif、时间 8px 等）；封面支持点击换背景 | 曾用 R35 对齐块覆盖 R21 值；封面点击只循环预设图 | `3f0161c3`、`2c757c16` | `chat-light-surfaces-browser`（375/390/430/1280×6 主题）通过；`r4-background-picker.browser` 通过；真机待确认 |
| 联系人 | `#p-contacts` | r21 内联 | 未改动，沿用原稿 | — | — | 未做专项回归 |
| 单聊 | `create('chat')`、`renderChat` | r21 + `chat-v21-p0.js` / `chat-v21-chat-runtime.js` | 主体沿用；背景支持点击换图并持久化；Header B 在赴约页 | 原背景仅为内存 Map `r3Wallpapers` | `3f0161c3`、`2c757c16` | 会话渲染由 light-surfaces 覆盖；真机待确认 |
| 群聊 | `#p-chat`（群会话分支） | r21 + runtime | 群聊运行时读取正式 `phone_groups.group.settings`：旁观模式、共享群聊历史、成员单聊记忆同步、允许角色私聊、秘密身份（别名/隐藏资料）、管理员/禁言、群管理隐藏动作、自动轮转（含首次回应最多 3 回合）均已接通；群私聊正文写角色单聊、群内只留 `group_private` 指针并由原稿按钮进入 | 原群设置只写 `v21_group_settings_<gid>`，运行时未消费；私聊/禁言/秘密身份仅原型 | P0-05 提交（依赖 `c515bb5f`） | `tests/group-settings-runtime.browser.test.mjs`、`chat-group-generation.browser.mjs` 通过；真机/PWA 待验收 |
| 创建群聊 | `v21OpenGroupCreator` | `chat-v21-p0.js` | 已移除人设资料行、拉开间距、名称改回 serif 13px/400/1.5 字距 1px | 字体族被组件默认覆盖 | `3f0161c3` | 未截图验收，真机待确认 |
| 单聊对话设置 | `create('chatSettings')`，编号 01–07 | 旧 `v21RenderChatSettings` 三板块 | 已恢复 00 设置目录 + 01–07 全部板块及子项（角色与记忆/消息偏好/归档/通话/基本设置/动态与主动互动/聊天工具），偏好写入 `v21_chat_settings_<roleId>` | 被简化为 01–03 三块 | `3f0161c3` | `chat-v21-settings-identity.browser.mjs` 7/7 通过；设置项与运行时联动仅接通事件 `mao:chat-setting-change`，多数尚未被 runtime 消费 |
| 群聊对话设置 | `create('groupSettings')`，编号 01–04 | `renderGroupSettings` | 已恢复 01 群资料（7 项）/02 通知/03 归档/04 群聊玩法（机制、权限、成员资料、关系）+ 退出二次确认；机制浮层 11 项、成员资料、群聊记忆空间浮层均读写正式 `group.settings`（含 `sharedHistory`/`secretIdentity`/`autoTalkTotalRounds`）及成员顶层 `isAdmin/muted/secretIdentity/nickname/title` 并镜像旧键；管理员任命自动开启 `allowRoleActions`；记忆空间可打开既有 `memory-legacy.html?view=groups&groupId=` | 原仅写 `v21_group_settings` + `meta.*`，运行时未读取，两套数据不一致 | `3f0161c3` + P0-05 提交 | `group-settings-alignment`、`group-settings-home`、`group-governance` 103/103、`group-settings-runtime` 通过；真机待验收 |
| 聊天功能菜单 | `matrix-grid` 10 项 + `extraMatrix` | p0 + runtime | 红包/转账走内部虚拟钱包并原子持久化 `opened`；名片走角色库；位置为手动虚拟地点；照片/文件/语音/歌曲分享已接线；重玩原子替换旧回复且请求排除旧回复；直播间接管仅角色单聊写入当前位置后进入既有页面；群投票/接龙/礼物/纪念日/旁白/音乐分享使用专用 canonical 结构并在原稿组件渲染；贴纸/引用/收藏/转发/待办/朋友圈分享/一起听歌逐项接线（互动类转发降级文本并保留富字段） | 原部分占位替代、群互动硬编码群名与旧存储；仅保留 blob 媒体/真实群游戏入口边界 | `3f0161c3`、`5b5d2f96`、`c515bb5f` | `tests/chat-rich-messages.browser.test.mjs` 通过（重玩/富消息/群互动/刷新恢复）；真机待验收 |
| 长按消息菜单 | r21 内联（引用/复制/删除/转发等） | r21 + `extraMessageAction` | 沿用原稿 | — | — | 未做专项回归 |
| 朋友圈 | `create('moments')`、compose、`composeRoleIndex` | `chat-v21-chat-runtime.js` `createMoment` | 发布者改为「本人 + 正式角色库」，即时重绘；本人发布 `moment_me_`，角色发布角色 id；封面支持点击换背景 | 硬编码 UNA/AKI/AMBER 且解析期先渲染 | `3f0161c3`、`5b5d2f96`、`2c757c16` | `moments-publication.browser.mjs` 375/390/430 通过；分组与通讯录分组联动未专项验证 |
| 语音消息 | 菜单 6 / extra 3 | `b1RecordSheet` + runtime voice | 选择时长 + 文本生成语音消息，不调用麦克风 | — | `3f0161c3` | 菜单入口可达；消息展示由 runtime 渲染，未逐项真机确认 |
| 语音通话 | 原稿 b3-call / callbar | `chat/call/call-shared.js`、`call-v2.css`、`call-mini-bar.js` | 最小化条改为原稿透明底（去白底卡片）；新增 `.moved` 头像位移逻辑：接通约 1.5s 缩到 80×100 到左上，恢复会话保持 `.moved`；通话背景支持点击换图 | 最小化条带白色底框；恢复时未恢复 `.moved` | `3f0161c3`、`867d6f05` | `chat:call:browser` 通过；连续交互（发起→位移→最小化→聊天→恢复）未在真机跑完 |
| 视频通话 | 原稿视频分支 | 同上 | 保留自身结构，不套用语音头像位移动效；背景独立键 `call_bg_video` | — | `867d6f05` | 仅背景选择器本地验证通过；最小化恢复回归未做 |
| 通话最小化与恢复 | 原稿 `.b3-callbar`、`b3RestoreCall()` | `call-mini-bar.js` + `restoreSession()` | 样式与状态逻辑已恢复 | 同上 | `3f0161c3` | 待真机确认 |
| 消息持久化 | 正式消息模型 | `chat-v21-chat-runtime.js` `appendOutgoing` | 富消息经 `appendOutgoing` 入库并保留专用字段；`allowedFields` 已含 `opened`，红包/转账领取状态原子写回；群私聊指针字段与角色单聊私有记录分离 | 原字段白名单不含 `opened`，部分富消息仅文本占位 | `8de09a34`、`c515bb5f` | `r4-packet-opened.browser`、`chat-rich-messages.browser`、`chat-api-error-recovery`（25/25）等通过；真机待验收 |
| 角色身份及上下文 | 身份卡、`paintSelfCard` | 第三轮 `selfIdentity`/`v21SelfIdentity` | 保留第三轮修复：本人资料 `data-identity="self"`、会话专属身份、对方角色互不覆盖 | — | `3f0161c3` 保留 `cf24b735` | `chat-v21-settings-identity.browser.mjs` 7/7 通过 |
| 我的资料（ME） | `create('me')` + `editRecord` 原稿 | `profile/profile.html` + `profile/edit-profile.html`（PhoneStorage） | 已恢复：移除 profile.html 强制跳转，正式档案 ME 重新渲染；底部导航「我的」进入正式资料页；编辑页经 PhoneStorage 读写并回读校验；昵称/签名/微信号/头像/封面保存后返回与刷新恢复；身份别名 `name`/`signature`/`signatureText`/`avatarUrl` 同步；收藏/黑名单/隐私/资料库/个人功能/SYSTEM/EDIT 入口在位 | profile.html 曾被 `3222b8a6` 加入无条件跳转绕开正式档案页；编辑页原直接读写裸 localStorage，未落头像与签名别名 | `a0234620` | `chat-r21-blocked`、`default-avatar-gray`、`profile-me-personal-spacing`、`chat-regression-contract`、`r91-chat-ui-contract`、`chat-home-avatar-and-mode-label` 通过；真机资料编辑/头像上传待用户签收；r21 样机 `editRecord` 自测路径仍为演示态，仅直链可达 |
| 背景图片点击更换与持久化（补充专项） | 各页已有背景区域 | `MAOMAOWallpaperStore`（IndexedDB）+ localStorage `chat_bg_<id>` | 首页封面/单聊背景/单聊设置顶部/群聊设置顶部/朋友圈封面/赴约场景/语音通话/视频通话已接入；赴约独立页 `chat/date/date.html` 背景、桌面壁纸未接入 | 原背景仅为内存/预设值，无点击入口 | `2c757c16`、`867d6f05` | `r4-background-picker.browser.mjs` 通过；通话背景 本地脚本验证（打开浮层→选图→保存→刷新恢复→恢复默认）；取消/失败分支部分覆盖 |
| 背景更换浮层视觉整改 | 图三设置顶部操作浮层（标准）、图二侧拉背景选择器（标准） | `index.html` 桌面壁纸浮层、`chat/date/date.html` 赴约浮层、`shared/js/chat-v21-p0.js` 壳内浮层、`desktop/css/styles.css` | 桌面与赴约两处原 pill 圆角按钮模态（系统无衬线、无英文入口、中英紧贴、右对齐失效）改为 R21 原稿 `.setting-row` 规范：中文宋体左栏、英文 `[ SELECT ]/[ RESET ]` Courier New 右栏、虚线顶分隔、`min-height:45px`、序号 01/02、顶部 `.sysheader`、底部居中 `[ CANCEL ]`；复用既有 `MAOMAOWallpaperStore`/`writingOpts.bgImage` 存储与选图压缩/预览/恢复默认/刷新恢复链路，未新增存储、未清空旧背景 | 桌面/赴约浮层原为独立内联样式模态；壳内浮层行缺序号 | `23defb31` | `r4-desktop-wallpaper.browser.mjs`、`r4-date-bg-picker.browser.mjs`、`r4-background-picker.browser.mjs` 通过；176 项契约测试通过；真机排版待用户签收 |
| 背景选择器预设缩略图网格（待办） | 图二侧拉选择器：三张默认背景缩略图、选中态、本地图片入口、`[ CLOSE ]`、预览确认 | r21 `#p-wallpaper` `.wp-grid` / `.wallpaper-preview` | 待把各背景浮层的「更换背景」接到既有 `.wp-grid` 选择器，保留三张预设按各自页面适用，不全站统一替换；当前桌面/赴约浮层仍为直选本地图片，未复用预设网格 | — | 未开始 | 列入第五批视觉复核；真机截图待用户提供以便像素对照 |
| 赴约页 Header B | 用户附件《Header B — Independent Back Row》 | `chat/date/date.html` | 已移植新 style 块与 `.scene-header.header-b` 结构（独立返回行 + 头像行 + scene-meta） | 原 pro 样式块仍在，存在两套规则 | `3f0161c3` | 未做视觉截图比对，真机待确认 |
| R3 设置 02 AI 与连接专项 | R3 签收稿 `docs/engineering/stage13-acceptance-20261216/evidence/settings/extracted/02/`（`.key-prefix`、`#apiSecret`、`#modelName`、`#pingButton`、底部波形） | `settings/settings.html` 挂载稿 + `settings/js/v9-real-bridge.js` + `api_profiles_v1`/`api_settings` + `shared/js/phone/phone_api.js` | 已修复：删除写死 `sk-proj-` 前缀，密钥完整可粘贴/清空/替换/遮蔽/刷新恢复且不限格式；模型支持 `/models` 拉取 + 中置半透明浮层选择 + 手动 Model ID，失败不阻塞手填；PING 为真实 `/models` 分级（鉴权/额度/限流/地址/未列模型/超时网络），新增经 `PhoneAPI.probeGeneration` 的真实生成探测；多方案独立保存切换，失效 active 方案回退镜像；视觉冻结原稿，仅输入区自然延伸 | 原稿为演示假值与 `setTimeout` 假 PING；前缀节点写死；模型不可拉取；active 方案丢失时运行时配置被清空 | `684998a5` | `settings-r3-api-connection.browser` 通过（合成密钥/隔离/浮层/分级/生成/无溢出/无 pageerror）；`api-connection-helpers` 等 53 项 node 测试与 editorial/mobile/subpages 回归通过；未用真实密钥、未真机验收、未发布 QA |

## 原稿与历史依据位置

- R21 最终原稿：`V19-R21(2).html`（`chatSettings` 模板、`groupSettings` 模板、`.b3-callbar` CSS、callbar JS、`create('chat')`、`create('home')`、`momentRoles`）。
- 历史正式业务：`shared/js/chat-v21-p0.js`（设置、菜单、朋友圈发布者、背景选择器）、`shared/js/chat-v21-chat-runtime.js`（消息模型 `createMoment`/`appendOutgoing`）、`shared/js/chat-v21-bridge.js`（路由与持久化桥）、`chat/call/call-shared.js` + `chat/call/call-v2.css` + `shared/js/call-mini-bar.js`、`chat/date/date.html`、`chat/v21/home.html`。

## 尚未完成的真实缺口（本矩阵如实记录，不宣称已验收）

1. 赴约独立页背景、小手机桌面壁纸点击入口未接入统一选择器。
2. 菜单与富消息主项已关闭（P0-04 `c515bb5f`）；保留边界：照片/本地文件上传仍为 blob、真实群游戏入口未扩展。
3. P0-05 群聊设置运行时接线已关闭（正式 `group.settings`/成员字段、秘密身份、旁观、私聊、共享历史、记忆空间、管理员/禁言、自动轮转≤3）；真机/PWA 与秘密身份视觉验收尚未执行。
4. 尺寸矩阵（360/375/390/393/411/412/430/600/768）、Android/iOS WebKit/PWA 独立安装/键盘弹起、语音与视频通话完整连续交互回归均未执行。
5. 每阶段独立提交未拆分；当前按批次提交为 `3f0161c3` → `5b5d2f96` → `2c757c16` → `867d6f05`。

## QA 发布

- 唯一 QA 站：https://preview.mao520.com/ ，回执：`https://preview.mao520.com/qa-build-receipt.json`。
- 本轮已成功发布 SHA：`5b5d2f96`（run 50395146480）、`2c757c16`（run 50403516896）。
- 本轮已成功发布 SHA：`5b5d2f96`（run 50395146480）、`2c757c16`（run 50403516896）、`867d6f05`（run 50406134891，线上回执 `sourceCommit` 已确认）。
- P0-04/P0-05 已发布 QA：候选 `8a1ac8cef3d29e42922d4d48b4d4bbbc16b68e59`（run `50485974038`），线上回执 `sourceCommit` 一致，account release=`77e47e1b25889a06af23d00f`，SW=`phone-app-pwa-v322-77e47e1b25889a06af23d00f`。
## 第四轮接管窗口（新会话）进展

- `7df7f36f`：赴约独立页 `chat/date/date.html` Header B 第一行右上恢复原稿 `OFFLINE` 状态与点击中英切换（OFFLINE ↔ [ 离线 ]），赴约设置改由右侧场景信息 `#sceneMeta` 打开。本地 `chat-light-surfaces-browser.mjs`、`encounter-browser.mjs` 通过。
- 未完成：date.html 背景点击浮层（复用 `#bgImageBtn/#bgClearBtn/#bgImageFile` 与 `writingOpts.bgImage`）、桌面壁纸点击入口核查、背景隔离复核（offline_scene_bg / call_bg_voice / call_bg_video 是否需按角色隔离）、第二至第七批全部内容。

## 断点接管窗口（2026-12-19，39a5de40）

- 第一批剩余项完成（提交 `39a5de40`）：
  - 赴约独立页 `chat/date/date.html`：点击背景空白（`#story` / `.page` / `#sceneBg`）打开中置半透明浮层，提供 更换背景 / 恢复默认 / 取消（选图后出现 确认保存）；复用 `#bgImageFile`、`compressImage`、`writingOpts.bgImage`、`--story-bg-image`，取消不落盘；不新增可见入口。
  - 小手机桌面 `index.html`：点击桌面空白（`#homeScreen` 内非 `[data-drag]`/`.dot`/控件）打开同款浮层，复用 `MAOMAOWallpaperStore` 的 `home_custom_wallpaper`；图标、小组件、长按（`isEmptyHomeArea` 长按菜单）、翻页不受影响。
  - 背景隔离：`offline_scene_bg` → `offline_scene_bg_<roleId>`，`call_bg_voice` / `call_bg_video` → 按角色 `call_bg_voice_<roleId>` / `call_bg_video_<roleId>`；旧全局键保留作为未单独设置角色时的只读回退，恢复默认只写 `r4bg_scoped_reset_<key>` 抑制标记，不删除旧数据。群聊聊天背景 `chat_bg_<gid>` 与群设置封面 `group_cover_<gid>` 为不同键，未共用。
- 本地验证：`r4-date-bg-picker.browser.mjs`、`r4-desktop-wallpaper.browser.mjs`、`r4-background-picker.browser.mjs`、`chat-light-surfaces-browser.mjs`、`chat-call-experience.test.mjs` 通过；`encounter-browser.mjs` 通过。
- 下一窗口起点：第二批（聊天菜单与富消息：重玩、直播间、红包 `opened` 持久化、群投票/接龙/礼物/纪念日/旁白/音乐分享原稿组件等）。
- 第二批首项（提交 `8de09a34`）：红包/转账 `opened` 领取状态原子写回 `chat_history`（`MaoV21Chat.markPacketOpened`），追加一条「[ 你已领取 X 的模拟红包 ]」系统提示；重复点击被 `opened` 拦截不重复领取；刷新后 `.packet.opened` 保持；`appendOutgoing` allowedFields 增加 `opened`。测试 `tests/r4-packet-opened.browser.mjs`；回归 `r4-background-picker`、`chat-light-surfaces`、`moments-publication` 通过。
- 第二批其余仍待做：重玩、直播间接管；群投票/接龙/礼物/纪念日/旁白/音乐分享原稿专用消息结构（现仍为 `type:'text'`）；贴纸/引用/收藏/转发/待办/朋友圈分享/一起听歌逐项核对；统一消息契约验证。

## P0-03 R3 设置接线（2026-12-19，`1915d6b1`）

- 设置 01–13 全部接入正式业务键；本轮修复 05 外观设置中的聊天背景在 r21 被 p0 背景选择器空值清理覆盖的问题（全局背景真实生效、单聊单独背景优先、刷新保持）。
- 新增 gate49 自动发现回归 `tests/settings-r3-chat-background.browser.test.mjs`（8 项）；R3 设置专项浏览器测试全部通过（除需外部归档环境变量的 `settings-r3-source`）。

## P0-04 聊天功能菜单及富消息（2026-12-19）

- 重玩、直播间已接管；群投票/接龙/礼物/纪念日/旁白/音乐分享恢复专用消息结构（`group_poll`、`group_chain`、`gift`、`anniversary`、`narration`、`music`，兼容 `music_invite`），不再写文本占位；群投票/接龙的选项投票、加入/编辑、结束状态与礼物签收均原子写回 `chat_history` 并刷新恢复。
- 贴纸（自定义贴纸库 `stickerId`）、引用（`quote`）、收藏（`favorite` + `listFavorites`）、转发（`forwardMessage`：媒体保留字段，互动类按原稿降级可读文本）、待办（`todo` due/note/done + `toggleTodo`）、朋友圈分享（`momentShare` author/date/excerpt）、一起听歌（旧版 `music_invite` 渲染 LISTEN TOGETHER）逐项核对；新增 `tests/chat-rich-messages.browser.test.mjs`。
- 仍未完成：照片/本地文件上传持久媒体库（blob 边界）、真实群游戏入口边界、P0-05 群聊设置运行时接线、真机/PWA 验收；此前矩阵“尚未完成的真实缺口”第 2 条中除上述边界外均已关闭。

## P0-05 群聊设置运行时接线（2026-12-19）

- 群设置与成员状态以 `phone_groups.group.settings` 及成员顶层正式字段为准（旧 `v21_group_settings_<gid>` / `meta.*` 回退兼容并镜像），运行时 `MaoV21Chat.groupSettings/isGroupMemberMuted/isGroupMemberAdmin/isGroupMemberSecret/groupMemberAlias` 与 `GroupGovernance` 统一消费。
- 群聊机制浮层/成员资料/群聊记忆空间改为读写正式设置；群记忆空间可打开 `worldbook/memory/memory-legacy.html?view=groups&groupId=<id>`。
- 运行时已接通旁观模式、共享群聊历史（只读取公开记忆）、成员单聊记忆同步（仅当前发言者本人、不视作其他成员已知）、允许角色私聊（正文写角色单聊，群内只留 `group_private` 指针并由原稿按钮进入）、秘密身份（成员级/群级别名与隐藏资料，禁私聊）、管理员/禁言（含旧 `meta` 回退）、群管理隐藏动作经 `GroupGovernance.apply` 校验写回、自动轮转总回合≤3。
- 新增 gate49 自动发现回归 `tests/group-settings-runtime.browser.test.mjs`；`npm run test:group:governance` 103/103，`group-settings-alignment`、`group-settings-home`、`chat-group-generation`、`chat-rich-messages`、`settings-r3-chat-background`（8/8）、`chat-api-error-recovery`（25/25）、`chat-core-send-recovery`、`r4-packet-opened` 通过。
- 边界：本地自动化与构建通过不等于真机/PWA 验收；未做真机，未达到 95/100 视觉签收。P0-04 `c515bb5f` 与 P0-05 `8a1ac8ce` 已推送并发布唯一 QA 站（run `50485974038`，回执 SHA `8a1ac8cef3d29e42922d4d48b4d4bbbc16b68e59`；account release=`77e47e1b25889a06af23d00f`；SW=`phone-app-pwa-v322-77e47e1b25889a06af23d00f`）。

## 第四轮完整性恢复收尾矩阵（2026-12-19，候选 `ff2b8f64`）

> 本轮不改 P0-01～P0-05 已发布内容；只对具体缺陷做最小修复，并补永久回归。真机/PWA/系统键盘/系统文件选择器均标待用户验收，不虚报。

| 项 | 状态 | 依据 | 缺口/说明 |
|---|---|---|---|
| 照片/本地文件/新建文本文件持久化 | 已完成（候选待 QA） | `92ca11ea`、`ff2b8f64`；`chat-media-sticker-persistence` PASS；`chat-image-reload` 1/1 | 存 `assetId` 到 `mao-assets` IndexedDB；小载荷兼容旧签收 data URL 镜像、大媒体仅 `assetId`，绝不存 `blob:`；刷新、新页面重开、角色隔离、删除清理、非法图片、`putBlob` 失败 fallback 已测；真机 PWA 完全关闭重开/系统选图待确认 |
| 贴纸库/收藏/角色 tab/AI 专属表情 | 已完成（候选待 QA） | `92ca11ea`；同上 PASS | 导入写 `sticker_libraries` + `MAOMAOWallpaperStore`；AI marker 解析独立 sticker 消息且历史只存 `stickerId`；重玩不注入表情 |
| 单聊背景空白点击 | 已修复（候选待 QA） | `fa22fc9c`；`r4-chat-journey` PASS | 点击 `#chatStream` 空白打开背景选择器；照片预览/保存/刷新/角色 B 隔离已测 |
| `.phone` 输入聚焦横向偏移 | 已修复（候选待 QA） | `fa22fc9c`；九档测试与 journey `scrollLeft===0` | `.phone{overflow:hidden;overflow:clip}` 兼容锁，静态视觉不变 |
| 情侣空间 768 平板高度 | 已修复（候选待 QA） | `0a3bcb3a`；九档测试 | 768–1100px `.phone` 全高，无底部 174px 空白；360/390/600 仍满屏 |
| 语音/视频通话最小化→桌面→恢复→挂断 | 已完成（候选待 QA） | `1c15e3f0`；`chat-call-minimize-flow` PASS | 两分支覆盖 `mao_call_session`、历史 `type:'call'`、通话条清空；真机视觉/键盘待确认 |
| 赴约左侧栏抽屉 | 已完成复核（候选待 QA） | `d82d297a`；九档测试与 360/390/768 探针 | 复用原稿 `.v5-scene .drawer`，`#sceneMeta` 打开、`#closeDrawer` 关闭、全高不越界；旧 `writing-pop` 保持隐藏 |
| 日记满屏与上下多余区域 | 已完成复核（候选待 QA） | `711c0122`；九档测试；`diary-adapter` 17/17 | `diary/diary.html` 九档 `docW==vw`、`docH<=vh`；旧 `diary-v19-phase1.browser.mjs` 平板限宽断言为 12-18 全屏适配后历史漂移（非门禁） |
| 单聊对话设置 01–07 | 界面已恢复；**运行时消费部分** | `3f0161c3`、`chat-v21-settings-identity` 7/7 | 多数原型项未接 runtime；`textSnow/chatAvatar` 仍原稿内存；本轮未扩大为新功能 |
| 群聊设置 01–04 | 已完成（候选待 QA） | P0-05；`group-settings-runtime` PASS | 正式 `group.settings`/成员字段已消费；真机视觉待确认 |
| 朋友圈真实角色 | 已完成（候选待 QA） | `moments-publication`、`r4-chat-journey` PASS | 无演示“静寂观测站”残留 |
| V19-R21 聊天/通话原稿视觉 | 保留，未重绘 | 162 个原稿 id 全保留，+2 兼容 id；key token 保留 | 见 `R4-ROUND4-FINAL-20261219.md` 第 3 节 |
| R3 设置 01–13 原稿视觉 | 保留，未重绘 | 提取 01–13 对照；差异仅作用域/02 密钥前缀/03 真实文案 | 见最终报告第 3 节；**V38 与新清单口径冲突待用户确认**（当前保持已否决 V38 后的 R3-02 原地折叠） |
| 背景选择器预设缩略图网格 | **未完成** | 旧矩阵第 27 行 | 缺最终参考截图，不自行设计；本轮保留缺口 |
| 停止生成 | **未实现** | 原稿/旧正式页均无入口 | 不新增未确认界面/功能，待用户确认 |
| 九档宽度适配 | 自动几何通过（候选待 QA） | `1c15e3f0`/`d82d297a`/`711c0122`；九档测试 PASS | 360/375/390/393/411/412/430/600/768；实体 Android/iOS WebKit/系统键盘/PWA 待用户验收 |
| 性能前后数据 | **未完成** | — | 不虚报指标 |
| 完整 51 项发布门禁与 QA | 已完成（success） | 候选 `ff2b8f64` run `50497078740` 成功；线上回执 `sourceCommit=ff2b8f64d2b4e29efd485ab10a5c3a2e2cd92021`、account release=`ba9fa532c2cb131cdb6d38b6`、SW=`phone-app-pwa-v322-ba9fa532c2cb131cdb6d38b6`；前次 `711c0122` run `50494045867` 失败已由 `ff2b8f64` 修复 | 真机/PWA/键盘待用户验收 |
