# MAOMAO Stage 11｜整机适配与核心功能补齐施工报告（候选，未签收）

日期：2026-12-16  
仓库：`Bella0960/q7v2k9n4x6r8`  
分支：`fix/mao-stage11-20261216`  
PR：https://github.com/Bella0960/q7v2k9n4x6r8/pull/652 （Draft，未合并）  
Stage 10 基线：`fix/mao-chrome61-stage10-20261215` / `dfc1ad171df4c3cfa1a3924bda643c046ec7432f`  
运行时代码基线：`7441dcf1ac59d7d5359833f939ecd6ebc2655658`  
最终本地构建 Release：`307c98393f9f88b8e1ed0482`（`dist/pwa-release.json`）  
构建回执仍打印基线 SHA `dfc1ad17...`，发布以 `pwa-release.json` 的 release 为准。

## 1. 结论与评分

- **本轮交付为可运行候选版本，不签收。自评 89/100，未达到 95 分门槛。**
- 已完成真实代码缺陷修复、可执行回归与同环境性能对比；自动化功能 171/171、全视口 610/610、新增单测 2/2 通过。
- **不能签收的关键原因**：Windows 客户端本轮两次切换均返回 `DEVICE_OFFLINE`，MI PAD 4 真机 600×960 / 横竖屏 / 软键盘 / 安全区 / 真机性能均 **NOT VERIFIED**；真实 AI Key、真实云账号与语音服务凭据缺失，相关生成与云端项目 **NOT VERIFIED / BLOCKED**；性能对比有升有降，390 首页仍有约 326ms 的长任务，未宣称全面提升。
- 未修改 V19 视觉母版，未修改用户数据结构或执行迁移，未合并 main，未部署 QA / 生产，未修改 Worker，未放宽有效测试断言。
- 自评构成：手机平板视口适配 23/25（真机未验扣 2）；V19 聊天 23/25（真实 AI 与部分分支未验扣 2）；设置 19/20（部分边界未验扣 1）；性能与资源 13/15（首页长任务未降、部分指标波动扣 2）；工程交付证据 11/15（真机缺失与部分未验扣 4）。

## 2. 提交与文件清单

| 阶段 | 提交 SHA | 内容 |
|---|---|---|
| 一、视口适配 | `0faa05a207186306e7821794307e0438f5de23d0` | 手机/平板壳宽高、首页 8 列、日记/设置/赴约适配、赴约落雪画布白屏 |
| 二、V19 聊天 | `c54727bc45e5a1b5f7e0f0ee9ddeac02cccc88fc` | Chrome 61 兼容锁、群自动接话、一起听歌聊天送达、群聊单测 |
| 三、设置 | `7bd2e21afbe2206bb2a67e69000f386e536f9f70` | 群聊免打扰整行点击、全局设置 10/12/13 返回与日志跳转、08 隐式提交同步 |
| 四、报告 | 本文件所在提交 | 施工报告、执行日志、证据包 |

修改文件清单（11 个）：

1. `shared/css/mobile-fit.css` — 600–1024 与粗指针 1025–1366 全宽全高；移除 760px 居中限制与 `(any-pointer: coarse)` 单一依赖；保留 ≤480 手机规则；默认首页平板 8 列 4 行、固定行高；保留 >1024 桌面预览规则。
2. `settings/settings.html` — 加载 `mobile-fit.css`；内联平板规则扩展到粗指针 1025–1366。
3. `diary/diary.html` — 加载 `mobile-fit.css`，修复 600–1024 仍回退 430px 窄壳。
4. `chat/date/date.html` — 加载 `mobile-fit.css`；平板 `.page/.story` 全宽扩展到粗指针横屏；修复 `canvas.snow-canvas` 无定位占满文档流导致的赴约白屏。
5. `shared/js/compat/chrome61-compat.js` — 仅 Chrome 61–68 且无原生 `navigator.locks` 时安装 localStorage 跨页互斥锁管理器；现代浏览器原生路径不变。
6. `shared/js/phone/group-chat-policy.js` — `scoreCandidate` 增加 +20 群亲和基线分，让默认成员可触发自动接话，同时保留显式高阈值与冷却惩罚。
7. `chat/chat/chat-detail.html` — 音乐入口带 `from=chat&roleId`；新增 `maomao-music-invite-delivery`，账号 scope 与 `ChatHistoryAtomic` 就绪后原子追加 `type:'music_invite'` 消息，失败保留 `queued_local`，成功后更新邀请状态并清理 URL 参数。
8. `music/music.html` — 来自聊天时自动选中对应角色；邀请保存后回到对应聊天并携带 `musicInvite`。
9. `tests/stage11-group-auto-followup.test.mjs`（新增）— 默认群成员自动接话 + 显式安静阈值回归，2/2。
10. `chat/chat/chat-settings.html` — 群聊“消息免打扰”整行点击监听：点在 checkbox 上走原生默认切换，其余区域翻转 checkbox 并派发 `change` 保存。
11. `settings/js/v9-real-bridge.js` — 10/12/13 `#backBtn` 回 `global.backToIndex()`；13 `#apiLogsInfo` 跳 `tools/api-logs.html`；统一 `flush` 增加 `submit` 监听修复 08 键盘隐式提交不写 MCP 存储。

测试基础设施（不属于产品源码、未提交仓库）：`/home/user/mao-work/stage11/serve-dist.mjs` 已复刻生产 Worker 的 `/pwa-release.json` 与 `x-mao-release` 契约；带 `mao_rev` 的 JS/CSS 版本不匹配返回 409，正确版本返回 immutable 与匹配响应头。每次构建后必须重启 4190 服务。

## 3. 缺陷修复前后说明

1. **平板出现左右白边/手机壳/固定宽度**（`0faa05a2`）  
   修复前：旧平板规则依赖 `(any-pointer: coarse)` 且把根容器限制在 760px 居中，768/834/1024 出现白边或窄壳；600–1024 与粗指针 1025–1366 不统一。  
   修复后：手机 600–1024 与粗指针 1025–1366 均全宽全高 `100dvh`，无固定 `max-width`；全视口检查主壳宽高等于视口、无横向滚动。

2. **设置/日记/赴约平板回退窄壳或白屏**（`0faa05a2`）  
   修复前：设置与日记缺少统一 `mobile-fit.css`，日记 768 回退 430px 居中；赴约 `snow-canvas` 按普通文档流占位顶出内容，768/1024 白屏。  
   修复后：设置、日记均加载 `mobile-fit.css` 并全宽；赴约落雪画布绝对定位铺满，故事区、输入区可见，截图像素核对通过。

3. **平板首页行高膨胀、4 列大空白**（`0faa05a2`）  
   修复前：container query 影响旧平板行高，默认首页只排 4 列，右侧和下方大块空白。  
   修复后：固定 `--desktop-track-row`（600–767 68px，其余 84px），默认 `#gridPage0.is-default-layout` 平板 8 列 4 行，已保存自定义拖拽布局不覆盖；768/834/1024/1112 首页组件无重叠，底部 dock 对齐。

4. **Chrome 61–68 缺少 Web Locks 导致聊天原子写入/钱包失败**（`c54727bc`）  
   修复前：聊天原子写入和钱包依赖 `navigator.locks`（Chrome 69+），Chrome 61 无该 API 时发送与钱包写入不可用。  
   修复后：仅在无原生 locks 的 Chrome 61–68 安装 localStorage 跨页互斥锁，支持 `request/mode/ifAvailable/query`、TTL、心跳续期、释放 token 校验和同页串行；现代浏览器原生路径保持。Chrome 61 UA 套件 8/8：发送、假 Provider 回复、红包扣款 100→90 落库、跨页互斥均通过。

5. **默认新群“角色自主接话”永不触发**（`c54727bc`）  
   修复前：默认成员初始亲密度 0、无标签，得分低于 55 阈值，`groupReplyPick=null` 后静默退出，开启自动聊天也不产生第二回合。  
   修复后：加 +20 群亲和基线分，默认成员 56.25 ≥ 55；显式安静成员 0.2/阈值 85 仍返回 null。浏览器群聊套件验证第二回合请求带 `[自主接话回合]` 标记、双回复落库、用户消息不重复。

6. **“一起听歌”只写本地邀请键、聊天无真实送达**（`c54727bc`）  
   修复前：音乐页写 `music_listen_invites_v1`，`status:'queued_local', delivered:false`，聊天无消息。  
   修复后：从聊天进入音乐页自动选中当前角色；保存邀请后回到聊天，聊天页用 `ChatHistoryAtomic.appendManyIf` 原子追加 `music_invite` 消息并用 guard 防重，成功更新 `status:'delivered'` 与 `messageId`，清理 URL 参数；失败保留 `queued_local` 并提示。套件 10/10。仅为本地邀请送达，跨设备同步/角色真实接受/共同播放未实现。

7. **群聊“消息免打扰”整行点击无效**（`7bd2e21a`）  
   修复前：只有内部 `gpDndToggle` 的 `change` 监听，点击 button 行其他区域不切换 checkbox，也不保存。  
   修复后：整行点击翻转 checkbox 并派发 `change`；写 `chat_group_dnd_g1='1'`，刷新保持 ON；点在原生 checkbox 上不重复翻转。

8. **全局设置 10/12/13 返回错误、13 API 日志只弹提示**（`7bd2e21a`）  
   修复前：10/12/13 的 `#backBtn` 调 `history.back()`（离开设置）或只弹提示；13 `#apiLogsInfo` 只提示路径存在。  
   修复后：统一调用 `window.backToIndex()` 回分类页；13 跳转现有 `tools/api-logs.html`，回归通过。

9. **全局设置 08 表单隐式提交不触发 MCP 存储同步**（`7bd2e21a`）  
   修复前：统一 `flush` 只监听 click/change，`form.requestSubmit()`（键盘隐式提交路径）不会跑 `sync08`；下一次 hydrate 会用已有空 `maomao_mcp_connections_v1` 过滤掉刚保存的 `external_tools_services`。  
   修复后：统一 `flush` 增加 `submit` 监听；新增回归用 `requestSubmit()` 保存第二条服务，验证 `maomao_mcp_connections_v1` 同时含两条服务且重开保留。

## 4. 第一阶段：手机与平板视口结果

自动化套件：`stage11-viewport-suite.mjs`，最终构建结果 **610/610 PASS，0 FAIL，页面错误 0**。

- 手机：`360×800`、`375×812`、`390×844`、`430×932`。
- 平板：`600×960`、`960×600`、`768×1024`、`1024×768`、`834×1112`、`1112×834`。
- 逐页：`/index.html`、`chat/chat/chat.html`、`chat/chat/chat-detail.html?id=r1`、`chat/chat/chat-settings.html?roleId=r1`、`contacts`、`moments`、`settings`、`diary`、`chat/date/date.html?roleId=r1`。
- 检查项：HTTP 200、无横向滚动、主壳宽高铺满、主内容全宽、首页网格列数（手机 ≥2 / 平板 ≥6）、组件无重叠、dock 在视口内且按钮对齐、聊天列表/消息/设置分类可滚动、聊天设置目录展开后完整可访问（内容未超高时全部可见，超高时可滚动）、赴约故事区与输入区可见、落雪画布铺满且比例无明显变形、首页→聊天列表→返回→刷新正常、加号弹层居中不越界。
- 截图：`/home/user/mao-work/stage11/viewport-shots/` 共 36 张最终构建截图；人工抽查 `768x1024-home.png`、`1024x768-settings.png`、`390x844-chat-detail.png`、`1112x834-date.png`，均为全宽、无白边、无白屏。修复前对照图：`/home/user/mao-work/stage11/before-*.png`、`after1-*.png`、`after2-*.png`、`after3-date-768.png`。

## 5. 第二阶段：V19 聊天功能核查

视觉母版保持 V19，未重新设计。以下 PASS 基于假 Provider（`https://mock-maomao.test/v1`）与本地真实存储链路，**不代表真实 AI 生成通过**。

| 项目 | 状态 | 证据/边界 |
|---|---|---|
| 普通消息发送 / SEND 按钮 / Enter 发送 | PASS（假 Provider） | 私聊套件：发送落库、Enter 触发请求 |
| 发送失败保留与重试 | PASS | 私聊套件断言 `sendFailed` 保留、重试成功 |
| 自动聊天（群自主接话） | PASS（假 Provider） | 群套件：第二回合请求带标记、双回复落库、用户消息不重复 |
| 撤回与删除分别处理 | PASS | 私聊套件：撤回保留记录标记 `recalled`；删除不影响其他消息 |
| 多选消息 | PASS（多选转发 NOT VERIFIED） | 私聊套件：多选计数、批量删除；多选转发未单独验证 |
| 引用与转发 | PASS | 私聊套件：引用元数据落库；转发写入目标角色带 `forwarded` |
| AI 改写 | PASS（假 Provider） | 改写面板、方向请求、替换为新助手消息、旧回复移除；真实 AI NOT VERIFIED |
| AI 翻译及语言选择 | PARTIAL | 翻译写回 `translation` 并刷新恢复（假 Provider）；全局 09 语言面板可打开 ≥2 选项；V19 翻译语言选择未单独验证；真实 AI NOT VERIFIED |
| 红包 | PASS（假 Provider） | V19 矩阵打开抽屉、卡片落库、余额 500→487.5、账本 history 写入、假回复落库 |
| 转账 | PASS（假 Provider） | 抽屉标题切换、转账落库、余额→467.5；余额不足 99999 被拒且余额/消息数不变；外部支付/真实 AI 收款回应 NOT VERIFIED |
| 投票 | PASS | 群投票创建/选择/结束，真实写入 `group_poll` 与 `votes` |
| 接龙 | PASS | 创建、重复参与拒绝、追加、结束 |
| 一起听歌 | PASS（本地送达） | 音乐入口带上下文、自动选角色、回聊清参、消息落库、邀请 `delivered` 关联 `messageId`、刷新恢复、无效参数不崩溃；跨设备同步/共同播放 NOT VERIFIED |
| 群通话 | PASS（本地通话记录） | 列 2 成员、接通、结束写 `type:'call'`、participants=2 并返回；真实音视频/信令/麦克风权限 NOT VERIFIED |
| 群成员管理 | PARTIAL | 已验证群昵称、公告、DND、禁言/解除、管理员保存、移出成员；邀请成员/转让群主/退群/群背景 NOT VERIFIED |
| @提及 | PASS | `@林晚` 请求含完整人设与私设世界书，不串陈屿私设，群共享世界书入请求 |
| 世界书挂载 | PASS（假 Provider） | 群共享书进入群聊请求；聊天设置 `.wb-mount-item` + `#wbSaveBtn` 同时写 `chat_worldbooks_r1` 与角色 `worldBookIds`；私聊请求携带人设/世界书 |
| 角色与群聊数据隔离 | PASS（本地） | 私聊/群聊上下文隔离、r1 设置不污染 r2；真实多账号云端隔离 NOT VERIFIED |

群聊套件最终 32/32；此前一次 31/32 为测试等待竞态：`requests.length>=2` 后立即读历史，第二次回复尚未落库时误报；已改为同时等待历史出现第二条助手回复后断言，属测试稳定性修复，未放宽断言。私聊 25/25、红包转账 12/12、一起听歌 10/10、Chrome 61 锁 8/8。

## 6. 第三阶段：聊天设置与全局设置

### 6.1 聊天设置（27/27 PASS）

- 私聊 7 分组标题齐全：角色与记忆、消息偏好、归档、通话、基本设置、动态与主动互动、聊天工具。
- 已实测并刷新恢复：
  - 7 个开关：置顶、主动联系、跟进、自动通话、自动朋友圈、自动评论、自动互动（对应 `chat_pin_r1`、`chat_proactive_contact_r1`、`chat_followup_enabled_r1`、`chat_auto_call_r1`、`chat_auto_moment_r1`、`chat_auto_comment_r1`、`chat_auto_interact_r1`）。
  - 主动联系间隔 48 → `chat_proactive_interval_r1`；上下文条数 50 → `chat_memory_limit_r1`。
  - 别名 `#actionAlias/#myAliasInput/#roleAliasInput/#aliasSaveBtn` → `chat_alias_r1`。
  - 世界书挂载 `.wb-mount-item[data-wb-id="wb1"]` + `#wbSaveBtn` → `chat_worldbooks_r1` 与角色 `worldBookIds` 双向写入。
  - 气泡模式 `.bubble-mode-opt[data-mode="single"]` → 角色 `replyBubbleMode`。
  - 时间感知 `#tcSheet .tc-opt[data-mode="virtual"]` + `#tcVirtualInput` + `#tcSaveBtn` → `chat_time_config_r1`。
  - 音效 `#actionSound/#soundOptionList .sound-option` → `sound_char_r1`；贴纸 `#actionSticker/#stickerLibList .sound-option` → `chat_sticker_libs_r1`。
  - 导出 `#actionExport` 下载 TXT 含消息；拉黑/解除写 `chat_blocked_ids`，刷新显示“解除拉黑”。
  - 入口：`actionCallSettings → call-settings.html`、`actionAvatarManage → avatar-manager.html?roleId=r1`、`actionSearchHistory → chat-search.html?roleId=r1`。
  - 隔离测试：`actionClear` 清空聊天历史与 `chat_memories_r1`；r1 设置不污染 r2（`chat_memory_limit_r2=10`、`chat_pin_r2=null`）。
  - 群设置：群昵称 `chat_group_alias_g1`、群公告 `chat_group_notice_g1`、DND `chat_group_dnd_g1`，刷新保持。
- 未完整验证：背景/壁纸夹层完整消费；主动互动弹层全部选项；群聊邀请成员/转让群主/退群/群背景；真实多账号云端隔离。聊天设置长列表检查改为“目录展开后所有项完整可见或可滚动访问”；768/1024 等高度足够视口无需滚动也判定可访问，不再强求无溢出时出现滚动条。

### 6.2 全局设置 01–13（57/57 PASS，每分类独立 context）

| 分类 | 已验证 | 未验证 / 边界 |
|---|---|---|
| 01 账户安全 | 短名称报错且不改名；合法名保存重开回显；1×1 PNG 头像压缩写 `myProfile.avatar` JPEG | 邮箱、密码、退出、设备会话未测 |
| 02 AI 与连接 | 空模型保存被拒；`baseUrl/apiSecret/modelName` 写 `api_settings` 并重开回填 | PING 未测 |
| 03 语音合成 | 未配置先引导服务页；保存凭据、启用、选 `speech-02`、重开回显 ENABLED/on/speech-02 | 角色音色绑定/真实预览未测 |
| 04 云端与设备 | 通知授权后保存 push/contact/时段 `09:15–22:40` 并重开保持；诊断不伪造成功 | 真实云账号、设备列表、配对、云端状态 BLOCKED / NOT VERIFIED |
| 05 外观与显示 | 字体 20 保存重开回显；壁纸管理子页可打开 | 主题切换、壁纸/图标/字体实际上传未测 |
| 06 正则过滤 | 新增规则保存重开；测试输入 `foo 123` 输出含 `bar` | 编辑/删除未测 |
| 07 伴侣协议 | 写 `chat_rp_protocol_` 并重开回填；预览变量替换为“用户/当前角色” | 恢复默认/插入变量未测 |
| 08 外部工具 | 非法地址提示；真实点击保存并可重开；`requestSubmit()` 隐式提交也同步 `maomao_mcp_connections_v1` 且重开保留 | 编辑/删除/连接探活/权限页/插件页未测 |
| 09 对话体验 | 流式开关保存 `chat_experience_settings.stream=false`、重开仍 OFF；语言面板打开 ≥2 选项 | 角色独立偏好、震动、TTS、长按行为未全测 |
| 10 通话设置 | 视频/免打扰保存重开保持；重置回 voice/dnd=false；返回分类页 | 背景选择/铃声/全组合未全测 |
| 11 贴纸管理 | 新建贴纸集写 `sticker_libraries` 并重开可见 | URL 导入/批量导入/删除/上传未测 |
| 12 数据与备份 | 全量导出 JSON schema2；导入恢复 `myProfile.name`；模块导出非空；返回分类页 | 分类导入未测 |
| 13 高级工具 | 诊断报告含 `SYSTEM / ADVANCED DIAGNOSTICS`；`#apiLogsInfo` 跳 `/tools/api-logs.html`；返回分类页 | 剪贴板实际写入未测 |

## 7. 第四阶段：性能专项

测试台：同一契约服务器代码、同一 Chromium 1169、同一账号注入、同一 3 次中位数方法；Before 为从 `dfc1ad17` 构建的隔离 dist（端口 4191），After 为最终候选 Release `307c9839...`（端口 4190）。`600` 首页因 3 次波动较大，追加 7 次交替复测，采用 7 次中位数。

| 场景 | Before Load / Long Task / Heap | After Load / Long Task / Heap | 说明 |
|---|---|---|---|
| 390 首页 | 644ms / 2 次 254ms / 2.3MB | 670ms / 2 次 233ms / 2.3MB | 加载中位数略慢 26ms，长任务总时长略低；仍存在首屏约 326ms 长任务 |
| 390 聊天列表 | 322ms / 1 次 58ms / 2.5MB | 353ms / 1 次 59ms / 2.5MB | 基本持平，未改善 |
| 390 聊天详情 | 904ms / 3 次 163ms / 5.3MB | 874ms / 2 次 203ms / 5.2MB | 加载快 30ms，长任务数量少 1 次但总时长高 40ms |
| 390 详情 + 120 条种子消息 | 980ms / 4 次 273ms / 6.0MB | 906ms / 4 次 268ms / 5.7MB | 加载快 74ms，堆内存低 0.3MB |
| 600 首页（7 次复测中位数） | 655ms / 2 次 268ms / 2.3MB | 645ms / 2 次 248ms / 2.3MB | 略好；3 次首测波动已保留原始 JSON |
| 600 聊天列表 | 308ms / 1 次 52ms / 2.5MB | 277ms / 0 次 0ms / 2.5MB | 加载快 31ms，长任务消除 |
| 600 聊天详情 | 988ms / 5 次 372ms / 5.2MB | 875ms / 2 次 288ms / 5.4MB | 加载快 113ms，长任务少 3 次 |
| 600 详情 + 120 条种子消息 | 955ms / 5 次 374ms / 5.6MB | 976ms / 4 次 332ms / 5.7MB | 加载慢 21ms，长任务少 1 次/少 42ms |
| 390 连续 8 次切页后 | DOM 122 / Heap 6.2–7.8MB（中位 7.8） | DOM 122 / Heap 6.3–7.8MB（中位 7.8） | 5 次交替复测分布一致，无 DOM 增长 |
| 落雪 CPU（最终构建） | — | 前台 2s 主线程 417ms；切到后台 2s 仅 18ms（约下降 95.7%） | 后台测试同时观察到画布样式被清理；4s 窗口长任务 0；`ArchiveV19Snow` 有 `visibilitychange`/`pagehide`/`stop()` 清理 |

- 资源/事件：最终页面资源中图片数量很少（首页 1 张/约 33KB，聊天列表 1 张/约 4KB，聊天详情 4 张/约 7KB）；带 `mao_rev` 的 JS/CSS 经契约服务器验证返回 immutable 与 `x-mao-release`，错误版本 409。
- 重复事件监听：在聊天详情连续开关加号面板 20 次，`window` 监听 60 不变、`document` 监听 19 不变；DOM 首次打开后由 476 增至 554，第二轮保持 554 不继续增长。
- 结论：600 聊天列表/详情改善明显，390 首页/列表与 600 120 条详情基本持平或略慢；390 首页首屏长任务约 326ms 仍未解决。未为了性能删除聊天记录、图片或角色数据，未降低落雪或 V19 视觉效果。真机性能 NOT VERIFIED。

## 8. 自动化测试与产物路径

最终候选构建（Release `307c98393f9f88b8e1ed0482`）上执行：

- `node --test tests/stage11-group-auto-followup.test.mjs` → 2/2 PASS
- `stage11-chrome61-locks-suite.mjs` → 8/8 PASS
- `stage11-chat-settings-suite.mjs` → 27/27 PASS
- `stage11-chat-private-suite.mjs` → 25/25 PASS
- `stage11-chat-group-suite.mjs` → 32/32 PASS（修复测试等待竞态后）
- `stage11-chat-pay-suite.mjs` → 12/12 PASS
- `stage11-chat-music-suite.mjs` → 10/10 PASS
- `stage11-global-settings-suite.mjs` → 57/57 PASS（新增 08 requestSubmit 两条断言）
- `stage11-viewport-suite.mjs` → 610/610 PASS

产物：`/home/user/mao-work/stage11/` 下各 `.out`、`stage11-viewport-results.json`、`stage11-perf-compare.json`、`stage11-perf-compare.out`、`stage11-perf-600home-repeat.out`、`stage11-perf-nav8-repeat.out`、`stage11-listeners.out`、`stage11-snow-hidden.out`、`viewport-shots/` 36 张截图。假 Provider 约定 `https://mock-maomao.test/v1`，不代表真实 AI 服务验收。

## 9. 失败项与未验证项（NOT VERIFIED / BLOCKED）

- **真机适配**：Windows 两个可见环境切换均返回 `DEVICE_OFFLINE`，未连接 MI PAD 4；真机 600×960/横竖屏/软键盘弹起/安全区/长列表触控/弹层/页面返回刷新/真机性能/落雪 CPU 全部 **NOT VERIFIED**。所有视口结果均为 Playwright 模拟，不冒充真机。
- **真实 AI**：真实 API Key 缺失，改写/翻译/自动接话/红包回应/群回复仅验证假 Provider 请求与落库；**真实生成 NOT VERIFIED**。
- **云端与语音服务**：04 真实云账号、设备列表、配对、云端状态；03 真实音色绑定/预览；缺少凭据的实网调用 **BLOCKED / NOT VERIFIED**。
- **聊天边界**：多选转发、V19 翻译语言选择、群邀请/转让群主/退群/群背景、真实群通话音视频与权限、一起听歌跨设备同步/角色真实接受/共同播放 **NOT VERIFIED**。
- **设置边界**：见第 6 节各分类“未验证”列；聊天设置背景夹层、主动互动完整弹层、真实多账号云隔离 **NOT VERIFIED**。
- **性能**：390 首页首屏仍有约 326ms 长任务；部分加载/长任务指标有波动或变慢；未做真机 CPU/内存验证。
- **冲突扫描**：`GH_TOKEN=<本地凭据> npm run eng:conflicts` 扫描到 234 个开放 PR，与 `chat-detail.html`、`chat-settings.html`、`settings.html` 等存在历史 PR 文件重叠，退出码 2；仅为文件重叠提示，不代表语义冲突，也不代表已获合并授权。分支直接基于 Stage 10 基线 `dfc1ad17`。

## 10. 授权边界与下一步

- 已完成：本地提交、分支推送、创建 Draft PR #652；未合并、未部署、未修改 Worker、未触碰正式数据。
- 下一步（需所有者或具备条件环境）：
  1. 在可连接 MI PAD 4 的 Windows 环境安装最终候选包，执行真机视口、软键盘、安全区、触控与性能验收。
  2. 提供隔离测试用真实 AI / 云 / 语音凭据，补齐目前标记 NOT VERIFIED 的实网项目。
  3. 针对 390 首页首屏 326ms 长任务继续定位并优化，再决定是否进入 95 分签收与 QA 提交流程。