# 第七阶段 · 设置 13 分类真实功能清单

- 施工基线：`7c6116d1412522f6d506badac35a2640b72cc5b2`（`integration/mao-inc16-w1`）
- 盘点方式：只读代码 + 存储键消费方检索 + 只读运行验证（未新增功能、未改签收视觉）
- **第八阶段复核（2026-12-14）**：08/09/10 与 04 的 C 判定已由真实接线修正；下表为当前结论，证据见 `STAGE8-SETTINGS-FIXES.md`。本文件下方保留第七阶段原始取证，仅作历史对照。
- **第九阶段复核（2026-12-14）**：按 `STAGE9-FUNCTIONAL-CLOSURE.md` 重新核对设置 01–13 的真实入口、权威存储、消费方和恢复路径；本轮修复头像、API 活动档、TTS 门控/缓存、主动联系总闸、颜色回写范围、MCP 懒加载/并发探活、角色 TTS 继承、贴纸媒体入库、备份贴纸完整性与通话视频背景。下表判定已更新到第九阶段。
- 分类口径（严格区分，不把"能点"当"完成"）：

| 代号 | 含义 |
| --- | --- |
| A | 已接通，且本轮或既有自动化有实际消费验证 |
| B | 已接通（写入真实键 / 调真实接口），但缺真实服务或真机验证 |
| C | 尚未实现：控件只写预览键、没有消费方，或无脚本接线 |
| D | 等待视觉签收：设计未定稿，冻结不施工 |

## 汇总表

| # | 分类 | V9 控件真实落点 | 消费方 / 独立真实页 | 判定 |
| --- | --- | --- | --- | --- |
| 01 | 账户安全 | 设备列表 / 改密 / 退出走真实账号接口；昵称、头像本地（头像 canvas 256px JPEG） | `account/*`、`worker/lib` | B（本地受控接口实测；真实后端/邮箱改绑未验） |
| 02 | AI 与连接 | `settings.js` 配置档 + 真实连通性探测；活动档以 `api_profiles_v1 + api_active_profile` 为权威 | `settings.js`、聊天请求 | B（本地活动档一致性实测；真实第三方 Key 未验） |
| 03 | 语音合成 | `minimax_tts_config`（enabled/API Key/groupId/voiceId） | `shared/js/chat-tts.js`、聊天朗读 | B（门控/缓存/停止本地实测；真实 MiniMax 未验） |
| 04 | 云端与设备 | `MaomaoCloud`：推送、配对、诊断、断开；`cloud_devices.contact` 全局主动联系运行时总闸 | `shared/js/cloud-push-client.js`、`shared/js/chat-notifier.js` | **B（本地总闸/在途复核实测；真实云端未验）** |
| 05 | 外观与显示 | `appearance_settings`、`font_size_global`、`maomao_color_mode`；壁纸/图标/字体走 `wallpaper-store` | `shared/js/appearance-runtime.js`、`font-loader.js`、`chat-beauty.js` | B（字号/颜色模式实测；大壁纸/自定义字体未验） |
| 06 | 正则过滤 | `regex_rules` | `shared/js/phone/chat-regex-policy.js`、`chat-detail` | **A** |
| 07 | 伴侣协议 | `chat_rp_protocol_` | `chat-detail`、`chat-role-context.js`、`phone_context.js` | **A** |
| 08 | 外部工具与插件 | 真实源 `maomao_mcp_connections_v1`；服务 CRUD、`initialize/tools/list/tools/call`、角色级工具授权 | `settings/mcp-connections.html`、`shared/js/phone/mcp-ai-tools.js` | **B（本地 MCP stub 全链路实测；生产 OAuth/PLUGINS 目录未验）** |
| 09 | 对话体验 | 角色级真实键 + 全局语言/音效/震动/长按/流式/TTS；角色 TTS 未改时保持继承 | `shared/js/chat-prefs.js`、`chat-detail`、`chat-context-policy.js` | **A（本地消费）/ B（真实模型请求未拦截）** |
| 10 | 通话设置 | `call_default_type` / `call_video_bg` / `call_ringtone` / `call_dnd` / `call_ai_initiate`；重置仅这 5 项 | `chat/call/call-overlay.js`、`call-overlay.css`、`chat-detail` | **B（来电/接听/挂断/背景三模式本地实测；真机音频未验）** |
| 11 | 贴纸管理 | `sticker_libraries` + `maomao-media-store/wallpapers` 媒体入库 | `chat` 贴纸选择、`role-sticker-library` | **A（本地导入/删除/刷新/选择实测）** |
| 12 | 数据与备份 | `MAOMAOBackupEngine`：完整/分模块导入导出、恢复点、媒体完整性阻断 | `settings/js/backup.js` | **A（完整恢复、模块隔离、缺失贴纸阻断实测）** |
| 13 | 高级工具 | 运行时读取 localStorage / IndexedDB / CacheStorage / SW | 页面内实时计算，只读 | **A（真实扫描实测）** |

## 逐屏证据与未完成项

### 01 账户安全
- 桥接 `hydrate01Account / renderAccountDevices / submitPassword / logoutAccount` 调 `/api/accounts/*`，失败有错误文案，不静默成功。
- 第九阶段修复头像保存：桥接改为捕获阶段读取 File，头像压缩到最长边 256px JPEG；密码/撤销设备/退出增加 busy 防重复提交，密码表单实测服务端错误提示与成功后清空。
- 受控接口实测：资料/设备/会话读取、二次确认撤销设备、二次确认退出登录均走真实请求；真实生产后端 NOT VERIFIED。
- **邮箱改绑**：`#emailForm` 在签收页存在，但没有任何脚本绑定保存动作；后端也只有 `updateMaoAccountEmail()` 未被调用 → 记为 **C（BLOCKED，等待后端专项授权）**，方案见 `BACKEND-GAPS-STAGE5.md`。

### 02 AI 与连接
- `settings.js` 维护多套 API 配置档，激活档镜像到运行期键；`pingButton` 走真实端点并显示状态码。
- 第九阶段改为 `getActiveProfile()` 优先：`api_profiles_v1 + api_active_profile` 是权威读取，只有没有活动档时才回退 `api_settings`；profile 缺 `memoryCount/timeAware` 时用镜像补，不再让两个页面各自维护冲突值。
- 桥接 `inspectSafeConfig()` 把 `apiKey` 脱敏为 `[REDACTED]`；`apiRequest` 增加 15s 超时和网络错误中文提示。
- 未完成：真实第三方 Key 的连通性验证（无凭据环境）→ B。

### 03 语音合成
- `sync03` 写入 `minimax_tts_config`（enabled / version / model / apiKey / groupId），`shared/js/chat-tts.js` 为真实消费方。
- 第九阶段修复：`configFor()` 返回 `enabled`，`isConfigured` 要求 enabled + apiKey + groupId；缓存 key 追加账号/凭据 FNV 哈希；`stop()` 不再吊销缓存 URL；新增 `requestSeq` 丢弃 stop/新请求后的旧响应。
- 独立真实页 `/settings/minimax-tts.html` 存在。
- 未完成：真实 TTS 服务合成验证 → B。

### 04 云端与设备
- 推送开关、测试推送、配对码、诊断、断开均经 `MaomaoCloud` 真实接口，并带失败提示。
- 第九阶段修复全局主动联系总闸：`hydrate04` 只在 `push` 非布尔时 seed；`contact` 本地缺失且无云客户端时才默认 true；`sync04` 不再把全局值写进 per-role；`chat-notifier` 在请求返回、追问候选、落库回调四处复核全局开关。
- 未完成：真实设备与账号下的推送到达、云端 `getGlobalAutonomy/setGlobalAutonomy` 验证 → B。

### 05 外观与显示
- 主题、字号、壁纸、图标、自定义字体均有真实落点；`font_size_global` 被 `shared/js/font-loader.js` 消费，`custom_font_color` 写入 `--global-font-color`。
- 第九阶段修复颜色回写范围：原在 `#page05` 任意 click 后用 `appearance_settings.theme` 写 `maomao_color_mode`，点字体/壁纸也可能用旧值覆盖；现只认 `#saveSettings`。
- 第九阶段实测：`font_size_global=20` 时根字号 22.857px，12 时 13.714px；`custom_font_color=#112233` 在正文生效；颜色模式切换只保存时回写。
- 未完成：真机字体渲染、大壁纸/自定义字体首屏阻塞与内存、图标/壁纸全链路持久化复验 → B。
- 深色模式未定稿 → D（见汇总的 D 清单）。

### 06 正则过滤
- 页面写 `regex_rules`，`chat-regex-policy.js` 与 `chat-detail` 实际读取并作用于模型输出。
- 本轮实测：`node --test tests/settings-v9-consumer-contract.test.mjs` → 3/3 通过（含"06 写入的规则真实生效"）。
- 判定 **A**。

### 07 伴侣协议
- 页面写 `chat_rp_protocol_`，聊天详情、角色上下文、手机上下文三处读取；删除后回退默认值而不是空串。
- 同一消费契约测试覆盖（字节级进入角色信封）→ **A**。

### 08 外部工具与插件
- 第八阶段已接线：真实源 `maomao_mcp_connections_v1`，`external_tools_services` 只作镜像；同步保留 id/name/updatedAt、localhost 行与删除语义。
- V9 服务行展开执行真实 `MaoMcpClient.initialize()` + `listTools()`；实际 `tools/call` 复用 `/settings/mcp-connections.html`，08 页提供 `[ OPEN CONNECTION MANAGER ]` 入口。
- 判定 **B**：本地 MCP stub 的连接/发现/调用、管理页新增/载入/删除、角色级授权实测通过；生产 OAuth、独立 PLUGINS 目录 NOT VERIFIED。
- 角色级工具授权已实装：`shared/js/phone/mcp-role-permissions.js` + `mcp-ai-tools.js`，按角色、服务、工具名和参数结构哈希匹配；未授权角色不会进入可执行工具列表。
- `PLUGINS` 仍为签收目录，不伪造可用开关。

### 09 对话体验
- 第八阶段已接线：角色级语言/音效/震动/长按/TTS/Voice ID/主动联系按 `chat_*_<roleId>` 回填与保存；继承 ON 删除角色键，OFF 写显式值。
- 签收页自身预览草稿会在点击时重置其它控件；桥在 `#rolePage` 捕获阶段接管 inherit/own/segment 点击，并在子页打开时重新 hydrate 真实值，双向往返已实测。
- 全局语言/流式/震动/长按/TTS 写既有真实键；记忆条数同时写活动方案 `api_profiles_v1[active]` 与 `api_settings` 镜像，滑杆补 `pointerup/keydown/keyup/blur`。
- 第九阶段修复角色 TTS 误冻结：角色键缺失时控件继续显示继承状态；未改 TTS 控件直接保存不会写 `chat_tts_<id>`，真实切换才写显式 `'1'/'0'`。实测全局 on、角色无键时保存后仍为 null；切 off 保存为 `'0'`；再次保存仍保留。
- `chat-detail` 已确认在震动、语言、流式、TTS、长按处真实消费 `ChatPrefs`，不是只写存储键。
- document 层孤立子页 `#sub-role-chat-preferences` 的三个 pill 已接同一组键；主面板 `#rolePage` 是可用入口，孤立子页暂无导航入口，去留待所有者裁定。
- 判定 **A（本地偏好消费）/ B（真实模型请求与云端主动联系）**。
- 「可联系时段」折叠块沿用第六阶段实现，审阅包见 `STAGE7-ROLE-SCHEDULE-UI.md`。

### 10 通话设置
- 第八阶段已核对：`call_default_type`、`call_video_bg`、`call_ringtone`、`call_dnd`、`call_ai_initiate` 均双向映射。
- 第九阶段把 `call_video_bg` 接到聊天内真实视频浮层：`plain` 保持签收默认，`gradient` 用暗色径向遮罩，`blur` 只对远端画面做虚化；三模式已在开发态计算样式实测。
- 来电默认类型、铃声定时器、接听后的视频层、挂断清理已在生产构建实测；`call_dnd` / `call_ai_initiate` 的消费者仍在聊天回复落库分支。
- 重置仅重置上述 5 项，带二次确认；实测不清聊天记录与角色数据。
- 判定 **B**：本地浏览器实测通过；真机通话与真实音频链路 NOT VERIFIED。

### 11 贴纸管理
- `sticker_libraries` 保存索引，新贴纸只写 `{id,mediaKey,desc}`；图片字节进 `maomao-media-store/wallpapers`，key `sticker_media_<id>`。
- 第九阶段实测：800×800 PNG 239503 字节 → IDB JPEG 3819 字节；刷新后 400×400 回填；删除单贴纸/整库同时清索引与媒体；聊天表情选择器能读取 mediaKey 贴纸。
- 账号隔离由 `mao-account-scope.js` 统一给 localStorage/IndexedDB 加账号命名空间；跨账号 E2E 未单独复测，判定 **A（本地浏览器实测）/ 账号隔离按共享底层**。

### 12 数据与备份
- 页面使用 `window.MAOMAOBackupEngine` 真实导出/导入，含模块选择、文件校验、恢复点、失败回滚。
- 第九阶段实测：完整备份导出 1954 字节，默认不含 API Key；隔离上下文清空 localStorage + IDB 后完整恢复角色、贴纸索引、贴纸媒体，API Key 不回灌。
- 分模块 `characters` 恢复只写角色，`wallet_balance` 保持导入前值；缺失贴纸媒体的备份被阻断并提示。
- 判定 **A（本地完整/模块恢复实测）**；超大媒体与真实 Android 存储配额未验。

### 13 高级工具
- 所有数值为运行时读取：localStorage 分类统计、IndexedDB 枚举、CacheStorage、Service Worker 注册、存储失败事件。
- 第九阶段实测：扫描后显示真实 `0 B` 存储、90 B localStorage、`0 / 5 FOUND`、`0 REGISTERED` 与扫描时间；没有一键清理按钮。
- 只读诊断，不写业务数据 → **A（真实扫描实测）**。

## 等待视觉签收（D，冻结）

1. 字体颜色控件（V9 05 缺定稿）
2. 状态栏「安全区」语义
3. 群记忆新版
4. 小说工坊四页原件
5. 深色模式：V9 设置主页、聊天详情、记忆空间（工具页深色已完成，属另一套既有签收）

以上不猜稿、不用旧版替代、不擅自换色。

## 本轮没有重复的既有通过项

- PWA 跨版本升级 17/17、SW 409 契约验收（第六阶段）
- 角色作息前端契约（第六阶段，`verdict=PASS`）
- 正式构建性能计数（第六阶段，`verdict=PASS`）
- 设置工具页深色模式（第五阶段）

## 第七阶段登记问题 · 第八阶段处理结果

| 问题 | 第八阶段结果 |
| --- | --- |
| 「允许角色主动联系」总开关无脚本绑定 | 已接 `chat_proactive_contact_<id>` 与 document 子页 pill；04 全局总闸实测 |
| 09 全局对话项写 `chat_experience_settings` 无消费方 | 已改真实键；记忆写活动 `api_profiles_v1` + `api_settings` 镜像，滑杆事件补齐 |
| 10 视频背景 / 重置为预览逻辑 | 已核对 5 个真实键与消费方；背景切换、确认重置实测通过 |
| 08 服务列表与 MCP 客户端未打通 | 已接真实 store、探活与连接管理入口；本地 MCP stub `connect/list/call` 通过 |

以上证据见 `STAGE8-SETTINGS-FIXES.md`；未改 `worker/`，未 push/merge/deploy/QA。