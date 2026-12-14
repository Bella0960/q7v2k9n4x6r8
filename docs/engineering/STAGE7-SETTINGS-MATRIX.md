# 第七阶段 · 设置 13 分类真实功能清单

- 施工基线：`7c6116d1412522f6d506badac35a2640b72cc5b2`（`integration/mao-inc16-w1`）
- 盘点方式：只读代码 + 存储键消费方检索 + 只读运行验证（未新增功能、未改签收视觉）
- **第八阶段复核（2026-12-14）**：08/09/10 与 04 的 C 判定已由真实接线修正；下表为当前结论，证据见 `STAGE8-SETTINGS-FIXES.md`。本文件下方保留第七阶段原始取证，仅作历史对照。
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
| 01 | 账户安全 | 设备列表 / 改密 / 退出走真实账号接口；昵称、头像本地 | `account/*`、`worker/lib` | B（邮箱改绑单独为 C） |
| 02 | AI 与连接 | `settings.js` 配置档 + 真实连通性探测 | `settings.js` 自身消费 | B |
| 03 | 语音合成 | `minimax_tts_config`（桥接 `sync03` 写入） | `shared/js` 内 TTS 调用方 | B |
| 04 | 云端与设备 | `MaomaoCloud`：推送、配对、诊断、断开；`cloud_devices.contact` 全局主动联系门控 | `shared/js/cloud-push-client.js`、`shared/js/chat-notifier.js` | **B（本地门控实测；云端未验）** |
| 05 | 外观与显示 | `appearance_settings`、`font_size_global`、`maomao_color_mode`；壁纸/图标/字体走 `wallpaper-store` | `shared/js` 外观运行时 | B |
| 06 | 正则过滤 | `regex_rules` | `shared/js/phone/chat-regex-policy.js`、`chat-detail` | **A** |
| 07 | 伴侣协议 | `chat_rp_protocol_` | `chat-detail`、`chat-role-context.js`、`phone_context.js` | **A** |
| 08 | 外部工具与插件 | 真实源 `maomao_mcp_connections_v1`，`external_tools_services` 仅镜像 | `settings/mcp-connections.html`（真实 connect/list/call）、V9 行展开 `initialize/tools/list` | **B（本地 MCP 实测；生产未验）** |
| 09 | 对话体验 | 角色级真实键 + 全局语言/音效/震动/长按/流式/TTS；记忆写活动 `api_profiles_v1` + `api_settings` 镜像 | `shared/js/chat-prefs.js`、`chat-detail`、`chat-context-policy.js` | **A（本地消费）/ B（云端主动联系）** |
| 10 | 通话设置 | `call_default_type` / `call_video_bg` / `call_ringtone` / `call_dnd` / `call_ai_initiate`；重置仅这 5 项 | `chat/call/call.html`、`chat/call/call-settings.html` | **B（本地实测；真机未验）** |
| 11 | 贴纸管理 | `sticker_libraries` + 媒体入库 | `chat` 贴纸选择 | B |
| 12 | 数据与备份 | `MAOMAOBackupEngine`（IndexedDB 真实导入导出） | `settings/js/backup.js` | B |
| 13 | 高级工具 | 运行时读取 localStorage / IndexedDB / CacheStorage / SW | 页面内实时计算，只读 | B |

## 逐屏证据与未完成项

### 01 账户安全
- 桥接 `hydrate01Account / renderAccountDevices / submitPassword / logoutAccount` 调 `/api/accounts/*`，失败有错误文案，不静默成功。
- 昵称写本地资料键，头像走媒体库。
- **邮箱改绑**：`#emailForm` 在签收页存在，但没有任何脚本绑定保存动作；后端也只有 `updateMaoAccountEmail()` 未被调用 → 记为 **C**，方案见 `BACKEND-GAPS-STAGE5.md` 第七阶段细化。

### 02 AI 与连接
- `settings.js` 维护多套 API 配置档，激活档镜像到运行期键；`pingButton` 走真实端点并显示状态码。
- 未完成：真实第三方 Key 的连通性验证（无凭据环境）→ B。

### 03 语音合成
- `sync03` 写入 `minimax_tts_config`（enabled / version / model / apiKey / groupId），`shared/js` 有 6 处消费。
- 独立真实页 `/settings/minimax-tts.html` 存在。
- 未完成：真实 TTS 服务合成验证 → B。

### 04 云端与设备
- 推送开关、测试推送、配对码、诊断、断开均经 `MaomaoCloud` 真实接口，并带失败提示。
- 未完成：真实设备与账号下的推送到达验证 → B。

### 05 外观与显示
- 主题、字号、壁纸、图标、自定义字体均有真实落点；`font_size_global` 被 `shared/js` 消费。
- 未完成：真机字体渲染与壁纸持久化复验 → B。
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
- 判定 **B**：本地 MCP stub 连接/发现/调用通过；生产 MCP、OAuth/Bearer、角色级工具授权 NOT VERIFIED。
- `PERMISSIONS` / `PLUGINS` 仍为签收目录，不伪造可用开关。

### 09 对话体验
- 第八阶段已接线：角色级语言/音效/震动/长按/TTS/Voice ID/主动联系按 `chat_*_<roleId>` 回填与保存；继承 ON 删除角色键，OFF 写显式值。
- 签收页自身预览草稿会在点击时重置其它控件；桥在 `#rolePage` 捕获阶段接管 inherit/own/segment 点击，并在子页打开时重新 hydrate 真实值，双向往返已实测。
- 全局语言/流式/震动/长按/TTS 写既有真实键；记忆条数同时写活动方案 `api_profiles_v1[active]` 与 `api_settings` 镜像，滑杆补 `pointerup/keydown/keyup/blur`。
- document 层孤立子页 `#sub-role-chat-preferences` 的三个 pill 已接同一组键；主面板 `#rolePage` 是可用入口，孤立子页暂无导航入口。
- 判定 **A（本地偏好）/ B（云端主动联系）**。
- 「可联系时段」折叠块沿用第六阶段实现，审阅包见 `STAGE7-ROLE-SCHEDULE-UI.md`。

### 10 通话设置
- 第八阶段已核对：`call_default_type`、`call_video_bg`、`call_ringtone`、`call_dnd`、`call_ai_initiate` 均双向映射；`chat/call/call.html` 消费 `call_video_bg`。
- 重置仅重置上述 5 项，带二次确认；实测不清聊天记录与角色数据。
- 判定 **B**：本地浏览器实测通过；真机通话与真实音频链路 NOT VERIFIED。

### 11 贴纸管理
- `sticker_libraries` 被聊天贴纸选择消费；大图经 `wallpaper-store` 落 IndexedDB，读回不回填布局。
- 既有测试 `tests/chat-role-sticker-library.test.mjs`，本轮未复跑 → B。

### 12 数据与备份
- 页面使用 `window.MAOMAOBackupEngine` 真实导出/导入，含模块选择、文件校验、失败提示。
- 既有备份套件（`backup-integrity`、`backup-modules`、`backup-restore-*`）未在本轮复跑 → B。

### 13 高级工具
- 所有数值为运行时读取：localStorage 分类统计、IndexedDB 枚举、CacheStorage、Service Worker 注册、存储失败事件。
- 只读诊断，不写业务数据 → B（无真实真机复验）。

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