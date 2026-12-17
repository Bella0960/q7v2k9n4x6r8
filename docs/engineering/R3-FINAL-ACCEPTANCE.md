# MAOMAO R3 设置最终验收报告

日期：2026-12-17  
施工分支：`codex/mao-settings-r3-1218`  
交接基线：`da935691e7256c3d2ba0899ffe1bc439ae884144`  
本轮代码提交：`4f0a53e3fc56d0804566e1580c546e8f0fab9cc4`（`feat(settings): finish R3 subpages, callbacks and backup completeness`，14 个文件，+1436 / -32）  
推送目标：`origin/codex/mao-settings-r3-1218`（已推送；校对时远端分支 HEAD 为文档提交 `feb2d84b266f867eb8856c4687b8c9ed8683ed1f`，随后仅追加本次 SHA 记录更新）

本次为接管 Codex 已完成的 R3 设置工程继续收尾，未重新开发、未重做页面、未修改已签收视觉（01、R3 原稿、04 INDEX、05 外观布局、聊天 V19 定稿、背景断层修复）、未合并 main、未修改 Worker、未部署生产。

## 一、交接现场核查

- 初始分支：`codex/mao-settings-r3-1218`
- 初始本地 HEAD：`da935691e7256c3d2ba0899ffe1bc439ae884144`
- 初始远端 HEAD：与本地一致
- 初始工作区：干净，无未提交修改
- Codex 最后提交完整存在
- 初始预览：`http://127.0.0.1:4410/settings/settings.html` 在线（旧进程 pid 7240，使用 `tests/helpers/pwa-built-server.mjs` 对 `dist` 做启动快照），返回内容与当时 `dist/settings/settings.html` 一致
- 所有施工命令均显式把 TEMP/TMP/npm 缓存指向 `D:\MAOMAO\temp`、`D:\MAOMAO\cache\npm`；未在 C 盘创建项目副本或大型构建产物

## 二、本轮修改文件

| 文件 | 修改内容 |
| --- | --- |
| `settings/js/r3-subpages.js`（新增） | 三个二级页真实接线、现有模块动态加载单例；复用现有存储/生图/聊天美化模块 |
| `settings/js/r3-sections.js` | 接入 `R3Subpages` 分派；三个二级页加入自管理保存列表；移除 preview-only 占位逻辑 |
| `settings/settings.html` | 引入 `js/r3-subpages.js` |
| `shared/js/chat-prefs.js` | 解析 `chat_experience_settings.longActions` 到对话偏好 profile |
| `shared/js/chat-v21-bridge.js` | 按 `longActions` 过滤/阻止 V21 长按消息菜单动作（如关闭引用后不再显示引用且默认引用动作退回菜单） |
| `shared/js/haptics.js` | 消费 09 页 `hapticStrength` 与 `hapticTriggers`（buttons/send/longpress/menu），按强度缩放震动时长 |
| `shared/js/sound-system.js` | `call_volume` 控制通话/来电音效输出增益；保留其他事件默认音量 |
| `chat/call/v19-call-receipt.js` | 单聊通话记录优先采用 URL `type=voice/video` |
| `chat/call/call.html` | 群通话记录按实际 `callType` 记录语音/视频及标题 |
| `settings/js/backup.js` | 普通模块备份排除本地音乐音频字节（保留音频元数据标记）；music/media/全量备份保留既有完整性设计 |
| `scripts/engineering-pr-conflicts.mjs` | 冲突扫描 45s 超时、可重试错误最多 3 次重试、`per_page=50` |
| `tests/settings-r3-subpages.browser.mjs`（新增） | 二级页真实接线、09 引用/触觉消费、通话音量测试 |
| `tests/settings-r3-backup16.browser.mjs`（新增） | 16 分类独立恢复、篡改拒绝、失败回滚、音频边界测试 |
| `tests/settings-r3-subpages-responsive.browser.mjs`（新增） | 三个二级页在 360/390/768 与模拟 standalone、模拟键盘高度下的布局检查 |

## 三、02—13 每页最终状态

| 页面 | 最终状态 | 已验证内容与边界 |
| --- | --- | --- |
| 02 AI 与连接 | 已继承并验证本地消费；真实外部请求未联调 | Profiles、配置切换、角色深度、聊天读取、SSE 通过本地契约/浏览器测试；未提供真实 API Key，未对真实服务发请求 |
| 03 语音合成 | 已继承并验证配置与失败路径；真实 MiniMax 未联调 | MiniMax 配置、音色、试听请求契约通过；模拟服务 unavailable 时正确显示失败；无真实账号授权 |
| 04 云端与设备 | 已继承；云端联调未完成 | 设备信息、权限、连接状态入口保留；未执行真实云端环境联调 |
| 05 外观与显示 | 已继承；已签字外观布局未动 | 聊天列表深浅模式、字体、字号消费通过 `consumption` 测试（390×844 Chromium）；原稿外观页面布局未改；其他旧页面消费端仅做静态检查 |
| 06 正则过滤 | 已专项通过 | 规则保存、非法规则安全处理、聊天结果实际过滤通过 |
| 07 伴侣协议 | 已专项通过 | 上下文来源、深度、角色和世界书、`chat_rp_protocol_` 消费通过 |
| 08 外部工具与插件 | 已继承代码；真实远端 MCP 未联调 | MCP 配置、HTTPS 校验、真实 `MaoMcpClient` `initialize/listTools` 路径保留；缺远端授权，未伪造成功 |
| 09 对话体验 | 已补齐主要消费并验证 | SSE 流式开关、角色级流式覆盖、音效、震动强度/触发、长按模式、`longActions` 引用等动作过滤实际消费；真实硬件震感未验证 |
| 10 通话设置 | 门控/接听/拒接/挂断/记录已验证；真实媒体与硬件路由未接通 | 来电门控、拒接、接听、挂断、通话记录类型（语音/视频）通过测试；`call_audio_input/output/volume` 仅保存偏好，`call_volume` 已接入来电音效；网页通话仍为模拟，不冒充真实通话，系统硬件路由未接通 |
| 11 贴纸管理 | 已专项通过 | 添加、退出、保存、删除、发送、刷新恢复均通过 |
| 12 数据与备份 | 16 分类独立恢复通过 | 16 分类逐一真实 UI 导出/校验/导入/恢复；篡改拒绝、失败回滚、无关键保护、普通备份不含本地音乐音频字节通过；保留原全量/music/media 带音频设计 |
| 13 高级工具 | 已专项通过 | 扫描、报告、API 日志入口、摘要导出、敏感信息排除通过 |

## 四、已修复的 Bug

1. 工程冲突扫描 20s 超时：网络慢响应/分页过大导致中断；改为 45s 超时 + 重试 + 50/页。提交后复跑 241.4s 完整结束（退出码 2 为存在 advisory 重叠发现，不再是超时崩溃）。
2. 三个二级页此前只有预览占位（提示“仅预览，当前没有可用的写入接口”、禁用生图按钮、保存直接关闭）：
   - 角色生图与图库接入现有存储/生图/媒体模块，真实写入角色字段、当前 Profile 模型端点、图库索引并支持生成与 JSON 导出；
   - 聊天美化接入 `ChatBeauty` 真实全局配置保存与读回，预设/滑杆/保存生效；
   - 通话声音接入真实偏好保存，来电音量实际影响音效输出。
3. 普通模块备份此前会打包本地音乐音频字节：`backupTargets(scope)` 对非 music/media 作用域的 audio store 排除 `blob`，保留元数据，并维持恢复完整性校验拦截；music/media/全量仍按原设计包含音频字节。
4. 09 页震动强度与触发开关未实际消费：`haptics.js` 读取 `chat_experience_settings`，按 `light/standard/strong` 缩放时长，按 `buttons/send/longpress/menu` 过滤触发。
5. 09 页 `longActions` 动作开关未实际消费：`chat-prefs.js` 暴露 `longActions`，V21 bridge 过滤 `r12Allowed` 与长按菜单；关闭引用后菜单不再显示引用且引用动作不被允许。
6. 通话记录类型此前单聊路径只按页面名推断、群聊硬编码 `voice`：现在优先采用 `type=voice/video`，群聊按 `callType` 写入真实类型和标题。
7. 通话音量设置未接入：`SoundSystem.play('call')` 读取 `call_volume` 并缩放输出，0 为静音。

## 五、真实业务接线结果

- **角色生图与图库**：复用 `PhoneStorage`、`PhoneAPI`、`PhoneImageGeneration`、`MediaRepository`、`ImageRepository`。读取真实角色列表；保存外貌/画风到 `ai_custom_characters`；保存模型/端点到 `api_settings` 与当前 active `api_profiles_v1`（写后读校验，失败回滚）；生成调用真实图片生成模块并写入私有/公开图库；图库按角色和隐私过滤，读取真实媒体资产，导出图库索引 JSON。自动化测试使用本地路由 mock 生图响应，验证 IndexedDB 图库记录、隐私标记、导出下载；**真实外部生图服务未验证（无密钥）**。
- **聊天美化**：复用 `shared/js/chat-beauty.js`，读写 `beauty_chat_global_v1`；`ChatBeauty.resolve()` 回读校验；预设与滑杆修改气泡半径、透明度、颜色。**边界：V21（`chat/v21/r21.html`）当前只读取该配置中的聊天背景，不消费气泡变量；现有 `chat-detail.html` 与 `beauty.html` 链路消费这些变量。未修改 V21 已签收视觉，不宣称 V21 气泡已受其影响。**
- **通话声音**：保存 `call_audio_input`、`call_audio_output`、`call_volume` 到顶层 localStorage；`call_volume` 已被 `SoundSystem.play('call')` 消费并验证 0/40 缩放。**边界：网页通话为模拟通话，不采集麦克风/摄像头；设备输入/输出仅保存偏好，未接通系统硬件路由，页面提示已如实说明。**
- **09 对话体验**：SSE 流式、角色级流式覆盖、提示音、震动总开关/强度/触发、长按模式、引用动作开关均有浏览器验证；09 页面提示音设置继续通过 `sound_settings` 被实际消费。真实设备物理震动强度未验证。
- **10 通话设置**：来电门控、拒接、接听、挂断、语音/视频来电区分、通话记录写入通过现有回归与新增记录测试；真实音视频媒体传输未实现，未把模拟接听冒充真实通话。

## 六、16 分类备份恢复结果

新增 `tests/settings-r3-backup16.browser.mjs`，在真实设置页面通过 `sub-module-backup` UI 逐一导出（捕获真实下载事件并读取文件）→ 校验 JSON → 检查敏感值不出现 → 检查导出仅含本模块所属键 → 修改该模块代表键 → 通过真实导入控件恢复 → 验证代表键恢复且无关 baseline 与本地 secrets 保持不变。结果 **16/16 全部 PASS**：

| 分类 | 代表键 | 结果 |
| --- | --- | --- |
| chats | `chat_history_b16` | PASS |
| themes | `beauty_chat_global_v1` | PASS |
| characters | `worldbook_b16` | PASS |
| reading | `reading_books_b16` | PASS |
| diary | `diary_entries_b16` | PASS |
| wallet | `wallet_balance_b16` | PASS |
| media | `sticker_libraries_b16` | PASS |
| forum | `forum_config` | PASS |
| moments | `moments` | PASS |
| games | `game_save_b16` | PASS |
| cafe | `maomao_cafe_state_v1` | PASS |
| music | `music_recent` | PASS |
| friends | `friend_list_b16` | PASS |
| shopping | `cart_items_b16` | PASS |
| settings | `myProfile` | PASS |
| other | `_backup_other_marker_` | PASS |

附加验证全部 PASS：
- 篡改备份校验（`__backup.count=999` + 改动 `forum_config`）被拒绝，原 `forum_config` 保持不变；
- 注入首次写入失败（`Storage.prototype.setItem` 在写 `wallet_balance_b16` 时抛错）触发回滚，恢复到导入前 `{"balance":999}` 且 baseline 不变；
- 向 IndexedDB `maomao-media-store` v2 `audio` 写入真实音频 blob 与 `music_local_tracks` 后：chats 模块导出不含音频 base64，标记 `audioMetadataOnly=true`、`complete=false`；music 模块导出包含音频 base64（保留原设计）。

边界说明：16 分类恢复验证以每类代表 localStorage 键逐一真实 UI 完成；IndexedDB 媒体/音乐相关覆盖由既有 `tests/media-backup.test.mjs`（21/21）与 `tests/backup-modules.test.mjs`（DATA-003）及本次音频边界测试提供，未对 16 个 IndexedDB 库逐库写入样例行。

## 七、构建结果

- `npm run build` 通过；postbuild 测试 3/3 通过。
- 构建回执：`dist/build-receipt.json` → `git=4f0a53e3fc56d0804566e1580c546e8f0fab9cc4`，`release=fbd34827c5f919c38ead46ac`，`built=2026-12-17T13:20:41.658Z`。
- 已重启 4410 预览进程（新 pid 19648），`settings/settings.html` 与 `settings/js/r3-subpages.js` 的 HTTP 返回内容与 `dist` 本地文件逐字节 SHA256 一致。
- `tests/settings-r3-local-entry.browser.mjs` 通过（320/375/360/393/411/412/430/1280/600/390 均 PASS），确认 4410 本地入口正常。

## 八、尺寸与兼容结果

- 既有基线：此前 Codex 阶段 `settings-r3-pages.browser.mjs` 120 组尺寸检查通过（本轮未重复整套 120 组，按交接要求只补新增项）。
- 本轮新增定向检查 `tests/settings-r3-subpages-responsive.browser.mjs` 全部 PASS：
  - 360×640、390×844、768×1024 Chromium（isMobile/hasTouch）
  - 390×844 模拟 PWA standalone（替换 `display-mode` 匹配并设置 `navigator.standalone=true`）
  - 三个二级页 `sub-role-images`、`sub-chat-beauty`、`sub-call-audio`：文档/面板横向溢出为 0，面板左右边界均在视口内，保存按钮未被裁切，`#phone` transform 为 none，无页面错误；
  - 视口高度缩至 430 模拟软键盘：面板与返回按钮仍在视口内，无横向溢出，背景没有上移/偏移；
  - 初次运行测得的 191px 偏移经核实为二级页进场动画未结束时的瞬时值，等待 650ms 动画完成后稳定为 0..360/768 内，未放宽断言掩盖真实溢出。
- **NOT VERIFIED**：本轮当前主机 ADB 设备列表为空，未完成 Android 真机、真实软键盘、真实 PWA 独立安装/离线缓存与主手机验收；上述均为桌面 Chromium 视口与模拟 standalone 结果，不等同真机验收。

## 九、工程完整性与静态核查

- 冲突扫描修复后提交后复跑：耗时 241.4s，完整输出 JSON，**不再超时**。扫描对象：`Bella0960/q7v2k9n4x6r8`、分支 `codex/mao-settings-r3-1218`、当前 SHA `4f0a53e3fc56d0804566e1580c546e8f0fab9cc4`、对比路径 1343 个、开放 PR 241 个；发现 234 条 advisory 重叠（file-overlap 226、shared-hotspot 8），`contentConflictChecksPerformed=false`（脚本默认只做重叠分析，未开启三方内容冲突检查；退出码 2 为 advisory 发现而非崩溃）。原始输出保留在 `D:\MAOMAO\temp\eng-conflicts-final.log`。
- 静态引用检查：`settings/settings.html` 共 8 个 `<script src>` 全部存在；`r3-subpages.js` 动态加载的 7 个现有模块（phone_storage、ai-response-parser、phone_api、repository、media-repository、image-generation、chat-beauty）全部存在；`R3Subpages` 定义仅一处，未复制已有业务模块。
- 旧版设置入口核查：R3 `settings.html` 与 `settings/js/*.js` 内无旧设置页链接残留；主应用其他文件仍存在历史引用（如 `index.html` 的 `settings/appearance.html`、`theme-store` 与 `tutorial` 的 `settings/image-generation.html` / 旧设置页链接等），受已签收视觉冻结与既有测试锁死约束，本轮未擅自替换或删除，如实保留为遗留项。
- 未发现本轮新增模块的重复实现或失效引用；既有测试 `tests/mcp-v161-restore.test.mjs:8` 仍断言旧 `settings.html` 含水跳 `mcp-connections.html`，属 R3 替换 08 页后的陈旧断言，与本轮改动无关。

## 十、尚未解决的问题及原因

1. **P2 外部服务真实联调（02 AI Profiles / 03 MiniMax TTS / 08 MCP）**：未提供真实 API Key、MiniMax 账号或远端 MCP 地址/授权；仅完成本地契约、页面保存与异常路径验证，未用 mock 冒充真实服务，无法给出真实服务可用性结论。
2. **P3 真实媒体传输与硬件音频路由**：网页通话架构本身是模拟通话，无真实信令/WebRTC 媒体后端；音频输入/输出只保存偏好，未接通 Android 系统硬件路由。遵守“不把模拟接听冒充真实通话”，未伪造媒体能力。
3. **P5 真机与真实 PWA 验收**：本轮当前环境无 Android 设备连接（ADB 列表为空），无法完成 Android 真机、真实软键盘弹出、真实 PWA 独立模式安装与离线缓存验收；主手机不得修改代理/反向端口/系统网络，未触碰。
4. **V21 聊天气泡未消费 ChatBeauty 变量**：聊天美化二级页已写入并校验 `beauty_chat_global_v1`，旧聊天页/美化页会消费，但 V21 目前仅读取其聊天背景；为保护 V21 已签收视觉未擅自改写 V21 气泡样式。
5. **工程冲突扫描范围**：修复超时并完成重叠扫描，但未执行三方内容冲突检查；241 个开放 PR 的重叠结果仍为 advisory。
6. **旧版入口清理**：R3 设置页内已无残留，但其他应用页面的历史入口未清理（历史功能与既有测试依赖，需单独立项）。

## 十一、GitHub 提交与推送

- 本轮代码提交：`4f0a53e3fc56d0804566e1580c546e8f0fab9cc4`
- 本轮文档提交（已推送并核对远端）：`feb2d84b266f867eb8856c4687b8c9ed8683ed1f`
- 基线提交：`da935691e7256c3d2ba0899ffe1bc439ae884144`
- 推送分支：`codex/mao-settings-r3-1218`
- 推送结果：`da935691e..feb2d84b2 codex/mao-settings-r3-1218 -> codex/mao-settings-r3-1218`；`git ls-remote origin refs/heads/codex/mao-settings-r3-1218` 返回 `feb2d84b266f867eb8856c4687b8c9ed8683ed1f`，与本地一致。
- 说明：随后仅追加本 SHA 记录的元数据提交；最终分支 HEAD 以远端最新提交为准。推送时本机 DNS 返回的 github.com 地址不可达，使用单次命令级 `git -c http.curloptResolve=github.com:443:20.205.243.166` 完成推送，未修改任何系统 DNS、代理、防火墙或 Git 全局配置。

## 十二、最终评分

**93 / 100（未达到 95 签收线，未签收）**

评分依据：
- 加分：P1 三个预览占位二级页全部接入真实现有模块并可保存/读取/导出；P4 16 分类独立恢复、校验拒绝、回滚与音频边界全部实测通过；P0 冲突扫描超时修复；09 震动/引用/流式/音效消费与 10 通话记录/音量接线补齐；新增定向响应式与 PWA 模拟检查全部通过；18 项本轮新增/回归测试与构建通过；未修改已签收视觉、未合并 main、未部署。
- 扣分原因（如实）：P2 三项外部服务无真实凭据未联调；P3 真实音视频媒体传输与硬件音频路由未接通；P5 无 Android 真机连接，真机/真实软键盘/真实 PWA 独立模式未验收；V21 聊天气泡尚未消费 ChatBeauty 变量；工程冲突扫描仍为 advisory 重叠且未做内容冲突检查；旧版设置入口在其他页面仍有历史残留。