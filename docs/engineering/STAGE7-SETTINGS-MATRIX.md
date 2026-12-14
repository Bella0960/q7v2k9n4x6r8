# 第七阶段 · 设置 13 分类真实功能清单

- 施工基线：`7c6116d1412522f6d506badac35a2640b72cc5b2`（`integration/mao-inc16-w1`）
- 盘点方式：只读代码 + 存储键消费方检索 + 只读运行验证（未新增功能、未改签收视觉）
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
| 04 | 云端与设备 | `MaomaoCloud`：推送开关、配对、诊断、断开 | `shared/js/cloud-push-client.js` | B |
| 05 | 外观与显示 | `appearance_settings`、`font_size_global`、`maomao_color_mode`；壁纸/图标/字体走 `wallpaper-store` | `shared/js` 外观运行时 | B |
| 06 | 正则过滤 | `regex_rules` | `shared/js/phone/chat-regex-policy.js`、`chat-detail` | **A** |
| 07 | 伴侣协议 | `chat_rp_protocol_` | `chat-detail`、`chat-role-context.js`、`phone_context.js` | **A** |
| 08 | 外部工具与插件 | `external_tools_services` | **无消费方**；MCP 客户端存在，但未接到本屏 | **C** |
| 09 | 对话体验 | 角色级偏好写 `ai_custom_characters`；全局项写 `chat_experience_settings` | 角色级有消费；全局项**无消费方** | 部分 A / **C** |
| 10 | 通话设置 | 铃声、勿扰、AI 主动拨打三个开关被真实消费；视频背景与重置只写 `call_settings` | `chat/call`、`chat/chat` | 部分 B / 部分 **C** |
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
- 页面把服务写入 `external_tools_services`（`readServices/writeServices`），全仓检索**没有读取方**。
- `shared/js/phone/mcp-client.js` 是真实 MCP 客户端，但注释明确"连接元数据由 UI 保存"，而 V9 这屏没有调用它。
- 独立真实页 `/settings/mcp-connections.html` 存在，V9 屏未接线 → **C**。
- 结论：这是"有引擎、没接线"，不是缺后端。

### 09 对话体验
- 角色级偏好（语言覆盖、音效、语音、振动、长按）由桥接写入 `ai_custom_characters`，命中真实角色，刷新可回填 → 部分 A。
- 全局语言、流式开关、记忆条数滑杆、音效、振动、长按模式写 `chat_experience_settings`，**全仓无消费方** → **C**。
- 子页 `#sub-role-chat-preferences` 的三个开关（继承语言 / 继承音效 / 允许角色主动联系）**没有任何脚本绑定**（全仓检索 `sub-toggle` 无处理代码）→ **C**。
- 本轮新增的「可联系时段」折叠块是唯一真实接线的部分，单独出审阅包：`STAGE7-ROLE-SCHEDULE-UI.md`。

### 10 通话设置
- 三个开关被真实消费：`call_ringtone`（chat/call 4 处）、`call_dnd`（5 处）、`call_ai_initiate`（5 处）。
- 视频背景与"恢复默认"只写 `call_settings`，全仓无读取方 → **C**。
- 独立真实页 `/chat/call/call-settings.html` 存在。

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

## 本轮新增可复现问题（只登记，未擅自扩展施工）

| 问题 | 影响 | 处理 |
| --- | --- | --- |
| 「允许角色主动联系」总开关无脚本绑定 | 作息保存后是否真正放行，受这个开关与全局自治双重限制，当前无法从 UI 打开 | 需所有者批准后接线（涉及调度语义） |
| 09 全局对话项写 `chat_experience_settings` 无消费方 | 用户改了语言/流式/记忆条数不会生效 | 需确认这些键的权威来源，再决定接线或移除 |
| 10 视频背景 / 重置为预览逻辑 | 点了不会改变通话 | 同上 |
| 08 服务列表与 MCP 客户端未打通 | 外部工具无法从 V9 配置生效 | 需单独接线任务 |

以上均未修改，避免在交付准备阶段扩大施工面。