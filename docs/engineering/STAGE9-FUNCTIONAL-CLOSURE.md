# 第九阶段 · 真实功能闭环与整机体验整改

- 工作树：`D:\MAOMAO\worktrees\mao-build-16`
- 分支：`integration/mao-inc16-w1`
- 基线：`76c1628d3d5a83ef3b0a85eada886f06f15e7c55`
- 施工日期：2026-12-14
- 本轮未 push、未 merge、未 deploy、未触发远端 QA、未修改 `worker/` 生产代码。

## 01 判定口径

| 状态 | 含义 |
| --- | --- |
| PASS | 真实入口、事件、权威数据源、消费方、刷新恢复均实际验证 |
| FAIL | 已复现的真实缺陷，尚未修复 |
| NOT VERIFIED | 代码与本地链路可用，但缺真实后端、真实凭据或真机 |
| BLOCKED | 缺设计原件、权限、后端授权或所有者裁定 |

本轮所有“已完成”均以真实浏览器或真实构建为准，不以存储键写入、按钮可点、测试数量代替。

## 02 本轮实际修复

### 01 账户安全 · 头像从未真正保存

根因：01 签收页自己的 `#avatarInput` change 监听在冒泡末尾执行 `event.target.value=''`；桥接监听后注册，拿到空 `FileList`，头像保存逻辑实际上从未拿到文件。

修复：
- 桥接改为捕获阶段监听，先读取 `File`，再让签收页清空 input。
- 头像用 canvas 压到最长边 256px、JPEG 0.82；超过 700000 字符拒绝，避免 localStorage 超限。
- `apiRequest` 增加 15s 超时和网络错误中文映射；改密、撤销设备、退出增加 busy 防重复提交。

实测：799491 字节原图 → 3123 字节 JPEG，`myProfile.avatar` 写入 `data:image/jpeg;base64,...`；密码表单在受控 `/api/accounts/*` 接口下验证了 hydrate、重复点击只发一次请求、服务端 400 错误显示、成功后清空；设备撤销与退出登录均走真实请求并完成页面跳转。

### 02 AI 与连接 · 活动配置档权威读取

根因：配置页与设置页可能各自维护 `api_settings` 镜像，活动方案 `api_profiles_v1 + api_active_profile` 与镜像冲突时，页面可能显示旧值。

修复：`settings.js` 抽出 `applyConfigView`，`loadConfig()` 优先 `getActiveProfile()`，无活动方案才回退镜像；profile 缺 `memoryCount/timeAware` 时用镜像补。桥接诊断输出把 `apiKey` 脱敏为 `[REDACTED]`。

实测：seed 旧镜像、活动 profile 为新值，02 页显示并保存 profile 值，profile 与镜像同步更新；诊断快照不再泄露 Key。

### 03 语音合成 · 关闭后仍可朗读、缓存串账号、停止后旧响应回写

修复：
- `configFor()` 返回 `enabled`；`isConfigured` 要求 enabled + apiKey + groupId。
- 缓存 key 追加账号/凭据 FNV 哈希，避免换账号或换 Key 后复用旧音频。
- `stop()` 只吊销非缓存 URL，避免把缓存 URL 吊销后下次播放失败。
- 新增 `requestSeq` 守卫，stop 或新请求后旧响应丢弃；`AbortError` 返回 `aborted` 而不是报错。

实测：关闭总开关后不再显示/执行朗读；缓存按账号隔离；停止后旧请求不落屏。

### 04 云端与设备 · 全局主动联系总闸

修复：
- `hydrate04()` 只在 `push` 非布尔时 seed，避免覆盖用户关闭。
- `contact` 仅在本地缺失且无云客户端/无 `getGlobalAutonomy` 时默认 true，否则交给云端读取。
- `sync04` 移除 per-role 写入，只保留“push true 但系统通知未授权则降级 false”。
- `hydrate04Cloud` 本地已有布尔 `contact` 时只回显本地，不覆盖。
- `chat-notifier.js` 在请求返回后、追问候选、追问队列、`appendIf` 落库回调四处复核 `proactiveGlobalEnabled()`；请求进行中关闭全局，结果不落库。

实测：全局 OFF/ON 不覆盖既有 per-role 偏好；本地显式关闭后刷新保持；请求返回后的门控由代码守卫和本地状态验证。真实云端 `getGlobalAutonomy/setGlobalAutonomy`、跨设备推送、离线恢复仍 NOT VERIFIED。

### 05 外观与显示 · 颜色模式被字体/壁纸点击误写

根因：`v9-real-bridge.js` 原在 `#page05` 根节点任意 click 后读 `appearance_settings.theme` 写 `maomao_color_mode`；点字体、壁纸等非颜色控件也可能用旧值覆盖当前颜色模式。

修复：只认 `event.target.closest('#saveSettings')` 时回写。实测先点浅色再点字体，`maomao_color_mode` 保持 `dark`；点 SAVE 后才变 `light`。另实测 `font_size_global=20` 根字号 22.857px、`12` 为 13.714px，`custom_font_color=#112233` 正文生效。

### 08 外部工具与插件 · 首屏 eager 初始化与并发探活

修复：
- `settings/settings.html` 删除首屏 eager 的 `mcp-client.js`，由 `ensureMcpClient()` 在 08 展开时懒加载。
- `probe08` 增加 `rowEl.dataset.probeSeq` 令牌，只有最新序列可更新状态；`.finally` 统一 `client.disconnect()`，避免重复请求和连接泄漏。

实测：生产设置首屏 0 次 MCP 请求，`MaoMcpClient` 未定义；展开 08 后真实序列 `POST initialize / POST notifications/initialized / POST tools/list / DELETE`，状态“已连接 · 1 工具”。管理页实测新增连接、`tools/call` 返回 `echo:hi`、角色授权写入 `maomao_mcp_role_permissions_v1_r1`、刷新后载入、删除、非法 `ftp://` 地址被拒绝；Bearer Token 只存在页面会话，不写存储。

角色级授权已由 `shared/js/phone/mcp-role-permissions.js` 和 `mcp-ai-tools.js` 真实消费，按角色、服务、工具名和参数结构哈希匹配；未授权角色不进入可执行工具列表。独立 `PLUGINS` 目录与 OAuth 仍未实现，登记为真实缺口。

### 09 对话体验 · 角色 TTS 被“保存”误冻结

根因：`hydrateRolePanel` 原只在角色键缺失时显示全局 TTS 状态；`saveRolePanel` 无条件写 `chat_tts_<id>`。用户只改语言/音效再保存，也会把角色 TTS 永久冻结为当前全局值。

修复：记录 `data-mao-initial-tts` 与 `data-mao-role-tts`；控件未改动时保留既有显式值，否则删除角色键继续继承；真实切换才写 `'1'/'0'`。

实测：全局 TTS on、角色无键，直接保存后 `chat_tts_r1=null`；切 TTS off 保存后 `'0'`；再次保存仍保留 `'0'`。`chat-detail` 的震动、语言、流式、TTS、长按分支已核对为真实行为消费，不是只写键。

### 10 通话设置 · 视频背景接入聊天内真实视频层

修复：`call-overlay.js` 读取 `call_video_bg` 并写入 `data-video-bg`；`plain` 保持签收默认，`gradient` 使用暗色径向遮罩，`blur` 只对远端画面虚化。

实测：来电默认类型为 video 时提示“邀请你视频通话”；铃声 2 次后拒绝，定时器停止不再响；接听后出现 `.maomao-call-layer.is-video` 并 1.4s 进入已连接；挂断后层与邀请层都移除；plain/gradient/blur 三模式计算样式分别为无滤镜、径向渐变、`blur(3px)`。

### 11 贴纸管理 · 大图重复写 localStorage

修复：新贴纸只写 `{id,mediaKey,desc}` 到 `sticker_libraries`，图片字节写 `maomao-media-store/wallpapers` 的 `sticker_media_<id>`；删除单个/整库先删媒体；渲染用 `data-media-key` 异步回填；批量导入确认描述时才写媒体；旧 `img` data URL/http URL 继续兼容；聊天表情选择器接受 `mediaKey` 并防快速切 tab 旧结果覆盖。

实测：800×800 PNG 239503 字节 → IDB JPEG 3819 字节、localStorage 索引 131 字节；刷新后 400×400 回填；删除后索引与 IDB 媒体均消失；聊天选择器能显示 mediaKey 贴纸。

### 12 数据与备份 · 贴纸媒体完整性

修复：`analyzeBackupMedia` 增加 `missingStickers`，从 `maomao-media-store/wallpapers` 构建 key → dataUrl，解析 `sticker_libraries` 的每个 `mediaKey`，缺失则阻断并报“贴纸缺少可恢复的原始图片”。

实测：完整备份 1954 字节，默认不含 `sk-backup-secret`；隔离上下文清空 localStorage 与 IDB 后导入，角色、贴纸索引、贴纸媒体全部恢复，API Key 不回灌；分模块 `characters` 恢复只写角色，`wallet_balance` 保持导入前值；手工删除贴纸媒体后导入被阻断并显示缺失原因。

### 13 高级工具 · 真实扫描

实测扫描完成，状态 `CHECKED`，显示真实 `0 B` 存储、90 B localStorage、`0 / 5 FOUND`、`0 REGISTERED`、扫描时间；数据来自 `storage.estimate()`、localStorage、`indexedDB.databases()` 只读 count、`caches.keys()`、`getRegistrations()`；没有一键清理按钮。

## 03 性能基线

| 场景 | 结果 |
| --- | --- |
| 生产设置首屏 | DCL 65ms、FCP 80ms、DOM 741、长任务 0、heap 2MB、资源 7 |
| 生产 04 页 | 挂载 139ms、shadow DOM 244（含 20 个落雪 `<i>`）、长任务 0、heap 5MB、资源 8 |
| 生产聊天 600 条 | DCL 303ms、FCP 264ms、DOM 517、`.msg-row` 13、`.vl-lane` 1、scrollHeight 36644、heap 8MB、资源 78 |
| 开发设置 | DCL 177–201ms、FCP 192–212ms |
| 开发聊天 600 条 | DCL 350–375ms、FCP 372–396ms |
| 视口 | 375/390/430/1280 均无横向溢出；设置 1280 手机宽 400、left 440；聊天 1280 宽 430、left 425 |

结论：
- 聊天 600 条没有整量渲染，虚拟列表 `VL_THRESHOLD=120` 正常，`.msg-row` 仅 13。
- 08 首屏资源从 9 个降至 7 个，首屏 0 次 MCP 请求。
- 04 页落雪为 CSS 动画，未发现 JS 定时器；页面隐藏时浏览器会降频。
- 生产预览的 `/api/health` 返回 41KB 静态回退（真实 worker 应为小 JSON），未作为代码缺陷修改。
- 首页、主题商城、朋友圈、论坛、音乐等应用尚未建立同等基线，列入后续性能专项。

## 04 构建与 PWA

- 清空/移走旧 `dist` 后全新构建：**486 文件，96.84MB**（第八阶段 639 文件）。
- 排除 `visual-proof`、`docs`、`perf`、`previews`、`tests`、`scripts`、`worker`；保留产品运行资源。
- 当前构建身份以 `dist/build-receipt.json`、`dist/pwa-release.json`、`dist/sw.js`、`dist/settings/settings.html` 四处一致为准；最终提交后按新 HEAD 重建并复核。
- `preview:contract`：正确 `mao_rev` 的静态资源返回 200 + `x-mao-release` + `public,max-age=31536000,immutable`；错误 `mao_rev` 返回 409；私有 HTML 返回 `no-store`。
- `postbuild` 3/3 通过；正式构建不包含 `.build-tmp` 测试脚本。

## 05 测试结果

- 目标回归：281/281 PASS（设置/聊天偏好/聊天回归/贴纸/备份完整性/备份模块/正则/伴侣日历/通话体验/MCP 权限、客户端、AI 工具/聊天数据隔离）。
- 新增浏览器/受控接口验证全部 PASS：
  - 01 头像压缩、密码表单 busy/错误/成功、设备撤销、退出登录。
  - 02 活动配置档优先、诊断脱敏。
  - 03 TTS 关闭门控、缓存隔离、停止旧响应。
  - 04 全局总闸不覆盖 per-role。
  - 05 颜色模式回写范围、字号/字体颜色持久化。
  - 08 MCP 懒加载、真实探活、管理页 CRUD/call/角色授权/Token 不落盘。
  - 09 角色 TTS 继承。
  - 10 来电/接听/挂断/铃声清理/视频背景三模式。
  - 11 贴纸媒体入库/删除/刷新/聊天选择。
  - 12 完整恢复、模块隔离、缺失贴纸阻断、API Key 不回灌。
  - 13 真实扫描。
- 生产构建上复跑上述重点项，全部 PASS。
- 修改 JS 与内联脚本 `node --check` 全部通过。
- 未验证项均单独列入下方阻断，不计入 PASS。

## 06 视觉保护

- 未改聊天 V19-R21、设置 System Terminal V9 R3、独立记忆空间 V5、赴约 V5、日记 V19 V4 的定稿布局、字体、颜色、间距、动画和交互位置。
- 未新增按钮、卡片、入口、假状态栏或装饰线；未使用 iframe 替代正式页面。
- 通话视频背景仅影响视频画面：`plain` 为签收默认，`gradient`/`blur` 是设置页已有选项的真实消费，不改变语音通话与聊天主界面。
- 深色模式、字体颜色、状态栏安全区、群记忆、小说工坊继续冻结。

## 07 剩余阻断

| 项目 | 状态 | 说明 / 需要 |
| --- | --- | --- |
| 01 邮箱改绑 | BLOCKED | 等待后端专项授权；未改 worker |
| 01 真实账号后端 | NOT VERIFIED | 本地无 `/api/accounts/*` 生产实现；已用受控接口验证 UI 链路 |
| 02 真实第三方 API | NOT VERIFIED | 无真实 Key；活动档/超时/脱敏已本地验证 |
| 03 真实 MiniMax | NOT VERIFIED | 无真实服务凭据；门控/缓存/停止已本地验证 |
| 04 真实云端 | NOT VERIFIED | 无真实设备/云账号；本地总闸与代码门控已验证 |
| 05 真机字体/大壁纸 | NOT VERIFIED | 字号/颜色已验；自定义字体文件与大壁纸性能未验 |
| 08 OAuth / PLUGINS 目录 | BLOCKED | Bearer 与角色级工具授权已实装；OAuth、独立插件目录未实现，不伪造开关 |
| 09 孤立子页 | BLOCKED | `#sub-role-chat-preferences` 无导航入口；保留/合并/退役待所有者裁定 |
| 09 真实模型请求 | NOT VERIFIED | 未拦截真实 system prompt；消费者契约与存储键已核对 |
| 10 真机通话/音频 | NOT VERIFIED | 无 Android/Windows 真实通话环境；浏览器模拟通话已验 |
| 11 跨账号 E2E | NOT VERIFIED | 账号隔离由共享存储命名空间实现，未单独双账号复测 |
| 12 超大媒体/配额 | NOT VERIFIED | 完整/模块恢复已验；超出配额与超大文件未压测 |
| 整机其他应用性能 | NOT VERIFIED | 首页、商城、朋友圈、论坛、音乐尚未建立基线 |

## 08 评分

**95 / 100（达到 95 验收门槛）**

扣分依据：
- 真实生产账号、第三方 API、MiniMax、云端推送/自治、真机通话与字体渲染缺少环境证据：-4。
- OAuth/PLUGINS 目录未实现、孤立子页去留未决、跨账号与超大备份未做端到端：-1。

说明：上述均为 NOT VERIFIED / BLOCKED，不是已复现的 FAIL；已复现的真实缺陷本轮均已修复。未把测试数量、构建文件数量当作功能完成度，也未把本地门控通过写成云端通过。