# MAOMAO｜STAGE10 最终收尾施工报告（2026-12-16）

## 0. 结论

- 候选分支：`fix/mao-chrome61-stage10-20261215`
- 代码提交：`292a6930`（Chrome 61 / PWA / 媒体限制）、`6c17571f`（导航与设置契约修正）、`7441dcf1`（非流式发送回归 PhoneStream，最终）
- 图标提交：`472542e8`，图标文档提交：`9aa82d6b`
- 集成基线：`6bcb4887`（`integration/mao-inc16`，PR #651）
- 最终本地构建 Release：`1fe61bbb031b5c183ad37ad0`（构建回执 git `7441dcf1`）
- 性能基线 Release：`899466c8406731e3ba93d1f9`（旧版 `7f75a0a2` 同环境构建）
- 当前唯一 QA：`https://preview.mao520.com/`
- 线上 QA Release 仍是：`e907b2a98ff812b86aedbfd1`，sourceCommit `8fb20953235d8cf71c881554f2a7677ed8f721df`，构建时间 `2026-12-11T11:12:18.128Z`

**本轮没有签收，评分 87/100。** 未达到 95 分线，也没有合并 main、没有部署生产、没有修改生产 Worker、没有覆盖 QA。

主要阻断不是代码写不出来，而是：

1. 本地 Windows 两台环境离线，最终 Release 无法上平板真机复测；现有平板证据来自较早 Release，不能冒充 `1fe61bbb...` 的真机通过。
2. 线上 QA 仍是 12 月 11 日兔子版本；未获授权部署 QA，所以“Android 桌面显示猫”无法在线闭环。
3. 平板没有 Chrome / Play Store / Firefox / WebAPK 宿主，MIUI Browser 不提供“添加到桌面”，Android 桌面图标与启动画面仍 BLOCKED。
4. 同环境 before/after 已补测（旧版 `899466c8` → 最终 `1fe61bbb`），但 390 聊天详情 long task 仍高于旧版，持续内存也仍需真机长跑确认。
5. 本地无 API Key，聊天发送链路真实执行但 AI 回复返回 `missing-api-key`；GEN 仍 NOT VERIFIED。

---

## 1. 施工前核查

已读取：

- 总控 `Bella0960/web-runtime-lab` Issue #10 最新有效评论：`2026-12-15T10:38:51Z`，id `7732003837`；未发现更晚指令。
- `AGENTS.md`、`CLAUDE.md`、`docs/engineering/EXECUTION_LOG.md`、`STAGE10-TABLET-STAGE10B.md`、`STAGE10-CAT-ICON-CORRECTION.md`。
- 现有工作树、分支、提交、Release、PWA 第八轮实现。
- 当前 Release `f5a74229f1bde2732b505d3a` 与提交 `639ab116b`、`7f75a0a2c` 的历史记录。

已完成 / 未完成 / 失败清单：

| 类别 | 项目 | 状态 |
|---|---|---|
| 已完成 | 192/512/maskable 猫咪正式资源、Manifest、SW 预缓存、契约测试 | PASS |
| 已完成 | Chrome 61 构建期语法转译、CSS 回退、运行时 API 兼容 | PASS（构建与模拟） |
| 已完成 | 聊天详情消息恢复、输入栏键盘 inset、`Intl` 回退 | PASS（模拟 + 旧 Release 平板真机） |
| 已完成 | SW 预取并发上限 4、AbortController 缺失降级 | PASS |
| 已完成 | 图片 8MB / 音频 20MB 写库前限制 | PASS |
| 未完成 | 当前 Release 的平板真机复测 | NOT VERIFIED |
| 未完成 | 线上 QA 切换到猫咪 Release | NOT VERIFIED / 未授权部署 |
| 未完成 | Android 桌面图标与启动画面 | BLOCKED |
| 已完成 | 性能同环境 before/after、世界书 80 项、群聊 103 项、论坛 32 项、聊天浏览器回归 | PASS（桌面/模拟） |
| 未完成 | 设置 04 云端真实账号、10–13 扩展分类逐页 | BLOCKED / NOT VERIFIED |
| 未完成 | 平板最终 Release 真机复测、Android 桌面/启动画面 | NOT VERIFIED / BLOCKED |
| 未完成 | 公网 HTTPS、GEN、全新 WebAPK 安装 | NOT VERIFIED |

---

## 2. 实际修改

### 2.1 Chrome 61 构建期兼容

**修改前问题**

- 平板为 MIUI Browser 10.4.8，Chrome 61.0.3163.128。
- 页面存在 `?.`、`catch {}`、`replaceChildren` 等不兼容；CSS `:is()`、`min()`、`dvh` 不生效。
- 45 次加载累计 235 条异常；聊天详情消息区为空。

**实际修改**

- 新增 `shared/js/compat/chrome61-compat.js`（275 行，ES5）：
  - 启动错误记录 `__MAO_BOOT_ERRORS__`
  - `replaceChildren`、`trimStart/trimEnd`、`at`、`matchAll`、`flat/flatMap`
  - `Object.fromEntries`、`Object.hasOwn`、`Promise.allSettled`、`queueMicrotask`
  - `globalThis`、`structuredClone`、`ResizeObserver`
  - `Intl.DateTimeFormat` / `Intl.Collator` 最小回退
  - `--mao-kb-inset`、`--mao-vv-height` 与 `mao:viewportchange`
- 新增 `scripts/transpile-chrome61.mjs`（253 行）：
  - 构建后对 `dist` 的 `.js/.mjs/.css` 与 HTML 内联 script/style 做 esbuild `target: chrome61`
  - PostCSS 展开 `:is()/:where()`、多参数 `:not()`
  - 为 `min()/max()/clamp()` 生成前置回退
  - 为 `dvh/svh/lvh` 生成 `vh` 回退
  - 输出 `.build-tmp/chrome61/transpile-report.json`
- `vite.config.js`：`build.target='chrome61'`；新增 `mao-chrome61-compat` 插件在 `<head>` 最前注入；`closeBundle` 异步，先转译再 stamp。
- `scripts/stamp-pwa-release.mjs`：占位符、`APP_SHELL`、`CACHE_NAME`、`BUILD_CORE_ASSETS` 同时兼容单双引号。
- `shared/js/phone/phone_api_monitor.js`：`Intl.DateTimeFormat` 缺失时使用手工日期格式化。
- `chat/chat/chat-detail.html`：两处 `.input-dock` 加 `margin-bottom: var(--mao-kb-inset, 0px)`；V19 规则加 `!important`；监听 `mao:viewportchange`，贴底时滚到底。

**提交**：`292a6930`

**验证**

- 转译统计：`jsFiles=300`、`jsChanged=292`、`inlineScripts=130`、`inlineStyles=176`、`cssFiles=85`、`cssChanged=63`、`cssSelectorsExpanded=1283`、`cssDvhFallbacks=218`、`cssValueLowered=348`；仅 `games/games.html#inline-style-88` 解析跳过（`Unknown word \n`）。
- 构建产物包含 `chrome61-compat.js`，已进入 `BUILD_CORE_ASSETS`。
- 模拟删除 `replaceChildren`、`Intl`、`ResizeObserver`、`structuredClone`、`Object.fromEntries` 后加载首页、聊天列表、聊天详情，0 异常。
- `Intl` 缺失时 `/` 首页正常，0 异常。
- 77 条跨视口路由加载 0 JS `pageerror`、0 横向溢出。
- 仍未验证：真实 Chrome 61 对 `AbortController`、`visualViewport` 键盘事件的具体行为，只能以平板真机为准。当前平板无法接入，所以是 NOT VERIFIED，不写成 PASS。

### 2.2 PWA 预取与浏览器 API 降级

**修改前问题**

- 安装阶段 `resources` 使用无上限 `Promise.all` 预取，弱网/旧内核下并发过高。
- `new AbortController()` 在 Chrome 61 可能不存在；缺失时 Worker 安装或导航保护可能直接抛错。

**实际修改**

- `sw.js` 安装阶段 `resources` 改为每批最多 4 个的 `for` 循环；`core` 保持 4 并发和 6 秒弱网预算。
- `boundedReleasePrefetch` 与 `fetchProtectedNavigation` 对 `AbortController` 缺失降级：不 abort，但保留 6 秒 / 25 秒预算和导航重试语义。
- 预取循环内所有 `signal.aborted` 增加 `signal &&` 保护。
- `tests/pwa-navigation-cache.test.mjs` 更新两处实现断言，契约语义未放宽。

**提交**：`292a6930`

**验证**

- `npm run test:pwa:release`：12/12 PASS。
- `node --check sw.js`：PASS。
- Service Worker 注册成功；断网打开 `/chat/chat/chat.html` 显示 `MAOMAO · 离线只读` 壳；恢复联网 5 秒内自动回到 `聊天 · 小手机` 正常页，0 异常。
- 缓存换版、上一代缓存隔离、离线 fail-closed 已由 `tests/pwa-shell-upgrade.r40.browser.mjs` 在构建产物上验证通过；真实平板上的版本更新仍 NOT VERIFIED。

### 2.3 媒体大文件限制

**修改前问题**

- `putBlob` 无图片/音频体积上限，大壁纸、贴纸、音频可能持续占用内存与 IndexedDB。

**实际修改**

- `shared/js/phone/storage/media-repository.js`：
  - `MAX_IMAGE_BYTES=8 * 1024 * 1024`
  - `MAX_AUDIO_BYTES=20 * 1024 * 1024`
  - 在 `putBlob` 哈希/写库前拒绝，返回 `VALIDATION_FAILED`
  - 不删除任何已有资源

**提交**：`292a6930`

**验证**

- 9MB 图片被拒绝，返回 `file is too large: 9437184 bytes, maximum 8388608 bytes for image`。
- `node --check` PASS。
- 未做真实上传入口 UI 点击验证；NOT VERIFIED。

### 2.4 正式猫咪图标

**修改前问题**

- 线上 QA Manifest 仍引用 `./assets/mao-bunny-192.png`、`./assets/mao-bunny-512.png`，maskable 是兔子。
- 旧 192/512 猫图是整张 1254 图直接缩放，圆角卡片只占约 81%，白边大，512 视觉重心偏小。
- 用户明确否决 512 图标审批，要求退回猫咪原件重做。

**实际修改**

- 唯一视觉来源：`C:\Users\32770\Downloads\抱星而眠的猫咪图标.png`
  - 1254×1254，1,360,301 字节，24bpp 不透明 PNG
  - SHA256 `605CB9804B2BB2C7F636591EAA69B058DAFB7FE6939AFAB141A670CD676E8FD0`
  - 未被覆盖、未被修改
- 普通 192/512：从原件取 1120×1120，起点 `(67,95)`，保留整张圆角卡片、阴影、猫、星星、月牙。
- maskable 512：从原件取 1057×1057，起点 `(99,127)`，卡片基本满幅。
- 正式资源：
  - `assets/mao-cat-192.png`：192×192，33,411 字节，SHA256 `7A7978A677C78185C1B626328B39F41BBAC331C9AD3D6679BD7207469557A6ED`
  - `assets/mao-cat-512.png`：512×512，250,100 字节，SHA256 `4D477A650E7C0066121BE4BA4FB10D99103974D5638781C2A7B8FBACEB535B70`
  - `assets/mao-cat-maskable-512.png`：512×512，260,078 字节，SHA256 `580D686EC0DF2F1824F996EC167E87D8A35C0F2717A4EF676D76569259276F92`
- `manifest.json`：192 any、512 any、512 maskable 三档均为猫。
- `sw.js`：预缓存加入 maskable。
- `tests/chat-regression-contract.test.mjs`：断言改为三档猫。
- 源码与 `dist` 中已无 `mao-bunny` 引用；HTML `rel="icon"` 与 `apple-touch-icon` 指向 192 猫。

**提交**：`472542e8`、文档 `9aa82d6b`

**验证**

- `node --test tests/chat-regression-contract.test.mjs`：139/139 PASS。
- `npm run test:pwa:release`：12/12 PASS。
- `npm run test:icons:presets`：5/5 PASS。
- 所有正式图标 HTTP 200、`image/png`。
- 浏览器像素对照：192 平均绝对差 1.408、最大 34；512 平均 0.479、最大 35；maskable 平均 0.478、最大 35。
- 平板真机（较早 Release，通过临时 `adb reverse tcp:4183 tcp:4183` 加载本地候选）：192/512/maskable 均为猫咪，地址栏 favicon 也是猫。
- Android 桌面图标与启动画面：**BLOCKED**。MIUI Browser 10.4.8 无“添加到桌面”，桌面“添加工具”只有快捷开关；无 Chrome / Play Store / Firefox / WebAPK 宿主；未擅自安装第三方浏览器或辅助 APK。
- 线上 QA 切换到猫咪：**NOT VERIFIED**。线上仍是 12 月 11 日兔子 Manifest；没有部署 QA。

**为什么线上 Release 仍然引用兔子**

不是当前源码 Manifest 没改，而是线上 QA 根本没有部署新构建：

- 线上 `manifest.json`：`./assets/mao-bunny-192.png`、`./assets/mao-bunny-512.png`
- 线上 `qa-build-receipt.json`：`sourceCommit=8fb20953235d8cf71c881554f2a7677ed8f721df`
- 线上 `index.html`：`mao-build-release=e907b2a98ff812b86aedbfd1`
- 构建时间：`2026-12-11T11:12:18.128Z`

当前仓库源码与 `dist` 已无兔子引用，但未部署到 QA，所以线上不会自动变化。

### 2.5 聊天 V19 接入

**修改前问题**

- 反馈项目实际打开仍是旧版聊天；聊天详情消息区为空；软键盘遮挡输入栏。

**实际修改**

- `chat/chat/chat-detail.html`：键盘 inset、V19 `!important`、`mao:viewportchange` 贴底滚动。
- Chrome 61 兼容层与构建转译保证 V19 页面脚本可执行。
- 未重画 V19，未新增装饰，未使用 iframe。

**提交**：`292a6930`（兼容与键盘），V19 原接入提交在基线 `6bcb4887` 之前。

**验证**

- 聊天列表：`body.archive-v19-root`，600 视口无横向溢出，显示 `CHATS / CONTACTS / MOMENTS / ME`。
- 私聊详情：`body.archive-v19-private`，显示 `消息0`、`消息1`、`[ 心声 ]`。
- 群聊：`body.archive-v19-group`，600 视口显示 `测试群（3）`、`甲在群里说话`、`乙接话`，无串聊。
- 长按菜单：240px 宽，10 项：多选、复制文本、转发给…、引用回复、AI 翻译、心声、改写这条回复、编辑内容、**撤回**、删除这条；撤回与删除是两个独立入口，不是全屏宽菜单。
- 聊天发送：390 视口输入“自动化发送测试”并回车，消息数 2→4，`localStorage.chat_history_probe` 新增 `mid=m1797353987261a2d`、`sendFailed:true`、`sendFailedReason:"missing-api-key"`，界面出现“请先到【设置页 → API 设置】配置 API Key”；发送、落库、失败提示链路真实执行。
- 对话设置：`?roleId=probe` 下 7 个分组 + `[ MANAGE ]`，共 43 行；分组为角色与记忆、消息偏好、归档、通话、基本设置、动态与主动互动、聊天工具。
- 浏览器回归：V19 核心契约 331/331、扩展契约 608/608、聊天气泡 41/41、原子多页 32/32、数据隔离 9/9、群聊上下文 16/16、社交 fail-closed 17/17、导航 1/1、通话 1/1。
- 未验证：红包、转账、投票、接龙、一起听歌、群通话、翻译、自动聊天、群成员管理、@提及、多选消息全链路；仍为 NOT VERIFIED，不写成全功能 PASS。

### 2.6 全局设置九分类

**修改前问题**

- 只能确认设置首页，未确认九个分类逐页和真实保存。

**实际修改**

- 本轮未重写设置视觉；核对现有 V9 R3 签收页与真实桥接，保留 13 个分类。
- 清除 `settings/settings.html` 重复 `<!DOCTYPE html>`；契约测试改认 V19 集成页 `data-integrated-page="07"` 和 `PREVIEW_KEY='chat_rp_protocol_'`，不再要求旧版 `rp-protocol.html` 跳转。
- 用户口径“九个分类”对应 01–09；10–13 是已签收扩展分类，删除会违反“不得删减已有功能”，因此保留。

**提交**：无新增设置代码提交（现有实现已在基线）。

**验证**

- 600 触摸平板模式：01–09 全部渲染，每个 Shadow DOM 页文本长度 8.7k–28.2k，无页面级异常。
- 1024 触摸平板：01–09 全部渲染，01 容器 708px，02–09 容器 760px；页面 09 内部隐藏子页有 798px off-canvas scrollWidth，但 host `overflow:hidden`，文档横向溢出 0，不是可见横向滚动。
- 真实保存：
  - 01 账户安全：`myProfile` 写入 `{"name":"自动测试名"}`，toast `NAME UPDATED / PREVIEW`。
  - 02 AI 与连接：`api_settings` 写入 `baseUrl=https://api.test.local/v1`、`model=test-model`，刷新后字段仍在。
  - 03 语音合成：`minimax_tts_config`、`voice_settings` 写入，toast `页面设置预览已保存（不保存 API Key）`。
  - 05 外观与显示：`appearance_settings`、`maomao_color_mode`、`font_size_global` 写入，toast `外观设置已保存到当前浏览器预览`。
  - 06 正则过滤：`regex_rules` 写入自定义规则 `自动化规则`，toast `RULE SAVED / LOCAL PREVIEW`。
  - 07 伴侣协议：`chat_rp_protocol_` 写入 `自动化协议测试\n保持角色边界。`。
  - 08 外部工具与插件：`external_tools_services`、`maomao_mcp_connections_v1` 写入 `自动化服务`。
  - 09 对话体验：`chat_stream_enabled="0"`，PASS。
- 04 云端与设备：真实账号、云端设备诊断需要登录账号与 Worker，当前本地无凭据，**BLOCKED**。
- 10–13：未逐页完成真实保存矩阵，**NOT VERIFIED**。

### 2.7 其他功能缺陷

已核对页面可加载，但没有把“页面能打开”冒充“功能已修好”：

- 世界书列表：600/390 均 200，显示 `世界书 / 全部 0 本 / 全局 0 本 / 局部 0 本 / 还没有世界书`。
- 记忆空间：600/390 均 200，显示真实空档案 `NO ARCHIVE RECORD`，不再是离线壳。
- 朋友圈：600/390 均 200，显示 `CHRONICLE / 2026 ID: ME 00 POSTS`。
- 论坛：600/390 均 200，显示 `The Forum / 发帖 / 城市日常`。
- 商城：600/390 均 200，显示 `NEW ARRIVALS / 极简生活系列 / ¥50 新人立减券`。
- 世界书超大上下文拦截、动态 Token 预算、授权隔离、群聊三轮上限、朋友圈完整人设、论坛真实生成、提示词诊断真实内容：**未逐项验证，NOT VERIFIED**。

### 2.8 聊天传输与设置契约修正

**修改前问题**

- `shared/js/phone/chat-service.js` 的 `sendTurn` 在门面内直接 `fetch`，违反“聊天门面统一经 PhoneStream”的源码边界，`test:chat:v19-contract` 331 项中 1 项失败。
- `settings/settings.html` 有两个 `<!DOCTYPE html>`；跨模块契约仍在找旧版 `rp-protocol.html` 跳转。
- 群聊/社交/原子多页浏览器测试还在点 V19 下不可见的 `.send-icon-btn`，PWA 壳测试仍写死 `phone-app-pwa-v317` 和裸缓存名。

**实际修改**

- `shared/js/phone/phone_stream.js` 新增 `PhoneStream.complete`，承接非流式 `stream:false` 请求；`chat-service.sendTurn` 只做四关校验和参数映射，不再直接 `fetch`。
- `sw.js` 的 `fetchProtectedNavigation` 在 Chrome 61 无 `AbortController` 时使用无 abort 的占位 controller，`fetch` 始终带 `controller.signal`，同时保留 25s / 15s 预算和 HTTP 响应不重试语义。
- `settings/settings.html` 删除重复 DOCTYPE；`tests/cross-module-contract.test.mjs` 改认 V19 集成页与 `chat_rp_protocol_` 写入。
- 浏览器测试改用 `#chat-input` 回车发送；PWA 壳测试动态识别带 Release 后缀的缓存名，并用 `ignoreSearch` 匹配带 `mao_rev` 的预缓存 URL。

**提交**：`6c17571f`、`7441dcf1`

**验证**

- `test:chat:v19-contract` 331/331、`test:chat:extended-contract` 608/608。
- `test:pwa:release` 12/12、`test:icons:presets` 5/5、`test:r91:chat-ui` 30/30。
- 世界书契约 80/80、群聊治理 103/103、论坛 10+22、设置正则 9/9。
- 浏览器：世界书 6/6（含 PWA 壳升级）、群聊 UI 16/16、群聊上下文 16/16、社交 17/17、原子 32/32、气泡 41/41、隔离 9/9。

---

## 3. 性能同环境前后对比

同一台云主机、同一 Playwright Chromium、同一组路由，旧版 `7f75a0a2` 构建 `899466c8` → 最终 `7441dcf1` 构建 `1fe61bbb`。不是真机数据。

| 场景 | Load（旧→新） | 传输（旧→新） | Heap（旧→新） | Long Task（旧→新） |
|---|---:|---:|---:|---:|
| 390 首页 | 799→750ms | 109→105KB | 2.3→2.1MB | 2/343→3/363ms |
| 390 聊天列表 | 279→289ms | 128→94KB | 3.9→2.1MB | 0→0 |
| 390 聊天详情 | 883→713ms | 0→0 | 8.5→6.9MB | 2/136→3/187ms |
| 390 连续 8 次切页 | — | — | 13.7→11.2MB | 0→0 |
| 600 首页 | 625→629ms | 109→105KB | 2.3→2.1MB | 2/230→3/251ms |
| 600 聊天列表 | 290→240ms | 128→缓存命中 | 3.9→2.2MB | 1/63→0 |
| 600 聊天详情 | 887→760ms | 0→0 | 8.7→6.4MB | 4/344→3/259ms |

结论：

- 聊天详情 390 Load 降低 19.3%，600 降低 14.3%；600 聊天详情 long task 从 344ms 降到 259ms，390 8 次切页 heap 从 13.7MB 降到 11.2MB。
- 390 首页和聊天详情 long task 仍比旧版多 1 个、总时长高 20–50ms，说明 Chrome 61 兼容层在桌面 Chromium 上有额外开销；不能宣称“全面性能提升”。
- 390 聊天列表 Load 有约 10ms 回退，但传输体积和 heap 明显下降。
- 以上是桌面 Chromium 数据，平板真实 CPU、内存和长任务仍 NOT VERIFIED。

现有落雪实现复核：

- `shared/js/archive-v19-text-snow.js` 已有 `doc.hidden` 暂停、`cancelAnimationFrame`、最多 120 片雪、`visibilitychange` 同步、`MutationObserver` 清理；未重复开发，也未删除落雪。
- 键盘背景与壁纸在真实键盘下是否完全不动，**NOT VERIFIED**；上一版平板真机只验证输入栏在键盘上方，未验证壁纸定位。

---

## 4. 平板与网络

设备基线（已有真机记录）：

- Xiaomi MI PAD 4，`clover`，Android 8.1.0，SDK 27
- 物理 1200×1920，density 320，DPR 2，原生 CSS 600×960
- MIUI Browser 10.4.8，内核 Chrome 61.0.3163.128
- 系统 WebView 71.0.3578.99
- 无 Chrome、无 Play Store、无 Firefox、无 MAOMAO WebAPK

本轮：

- 云主机无 ADB、无平板连接，无法对最终 `1fe61bbb...` 做真机复测。
- 未设置全局 HTTP 代理，未设置 `127.0.0.1:7890`，未使用 `adb reverse tcp:7890`，未修改平板系统网络、路由器 DNS，未使用 VPN/节点或硬编码 Cloudflare IP。
- 上一轮平板代理字段为 `http_proxy=null`、`global_http_proxy_host=null`、`global_http_proxy_port=null`；本轮无法再次读取，**NOT VERIFIED**。
- 平板 DNS 污染：`preview.mao520.com` → `134.122.183.178`，证书已吊销，返回广告 302；PC 正常解析 Cloudflare `104.21.2.243` / `172.67.129.214`。未访问可疑广告地址，未输入账号密码；本轮标记 **BLOCKED**。

视口覆盖：

- 真实平板原生仅 600×960；768/834/1024 为 Playwright 模拟，不是真机。
- 600/768/834/1024 与 375/390/430 共 77 条路由：全部 HTTP 200、横向溢出 0、JS `pageerror` 0。
- 聊天列表仅有本地预览后端缺失导致的 `/api/accounts/me` 404，属于环境限制，不是静态资源异常。

---

## 5. 状态矩阵

| 阶段 | 验收内容 | 状态 | 说明 |
|---|---|---|---|
| 01 | 平板浏览器真实运行 | NOT VERIFIED | 最终 Release 无法上平板；上一版真机聊天/键盘不能替代 |
| 02 | 平板屏幕适配 | NOT VERIFIED（真机）/ PASS（模拟） | 600/768/834/1024 模拟 0 溢出；真实 768/834/1024 未测 |
| 03 | 手机屏幕适配 | PASS（模拟视口） | 375/390/430 全路由 0 溢出，明确不是手机真机 |
| 04 | 性能与内存 | PASS（桌面 before/after）/ NOT VERIFIED（真机） | 聊天详情 Load、heap 下降；390 long task 有回退 |
| 05 | PWA 与网络 | PASS（离线/恢复/缓存换版）/ BLOCKED（平板 DNS） | 12/12 契约 + PWA 壳 6/6 浏览器通过 |
| 06 | V19 聊天完整接入 | PASS（契约 + 浏览器）/ NOT VERIFIED（真机与红包等） | 331+608 契约，浏览器 107 项通过；真机全功能未测 |
| 07 | 九分类设置完整接入 | PASS（01–09 渲染；8 类保存）/ BLOCKED（04 云端）/ NOT VERIFIED（10–13） | 实际 13 类，01–09 为主分类 |
| 08 | 其他功能缺陷 | PASS（世界书/群聊/论坛/提示词契约）/ NOT VERIFIED（朋友圈完整人设） | 80+103+32 契约与 6+16+16 浏览器通过 |
| 09 | 整机综合回归 | NOT VERIFIED | 平板未复测，不能签收 |

---

## 6. 评分

| 项目 | 分值 | 得分 | 理由 |
|---|---:|---:|---|
| 平板浏览器真实运行 | 15 | 11 | 兼容层、构建转译和模拟通过；最终 Release 无真机 |
| 平板屏幕适配 | 15 | 10 | 模拟 4 档全过；仅 600 有旧真机证据 |
| 手机屏幕适配 | 10 | 10 | 375/390/430 模拟 0 溢出，已标注模拟 |
| 性能与内存 | 15 | 11 | 同环境 before/after 已补；390 long task 仍有回退 |
| PWA 与网络 | 10 | 9 | 离线/恢复/换版/缓存隔离通过；平板 DNS 与真实设备更新未闭环 |
| V19 聊天 | 15 | 14 | 核心/扩展契约与浏览器回归通过；真机和红包等未测 |
| 九分类设置 | 15 | 9 | 01–09 渲染，8 类真实保存；04 云端阻断，10–13 未逐页 |
| 其他功能缺陷 | 10 | 8 | 世界书/群聊/论坛/提示词契约通过；朋友圈完整人设未测 |
| 综合回归 | 5 | 5 | 331+608+12+5+30 契约，77 条路由 0 pageerror/0 溢出 |
| **合计** | **100** | **87** | **未达 95，不签收** |

---

## 7. 未完成与阻断

1. **平板真机复测**：本地 Windows 环境离线，ADB 不可用；需要环境恢复后把 `1fe61bbb...` 通过临时本地候选加载到平板，复测 600/768/834/1024、横竖屏、键盘、壁纸、长列表、弹层、刷新返回。
2. **线上 QA 切换猫咪**：未授权部署；当前 QA 仍是 `e907b2a9` 兔子版本。需要明确授权部署到 `preview.mao520.com`，或由有权限窗口完成部署。
3. **Android 桌面/启动画面**：平板无 WebAPK 宿主；MIUI Browser 无“添加到桌面”；`am broadcast` 无法构造两个 Parcelable 参数。需要 Chrome/WebAPK 宿主或系统级快捷方式能力；未擅自安装。
4. **性能真机部分**：同环境 before/after 已完成；但 390 首页/聊天详情的 long task 仍高于旧版，平板真实 CPU/内存下的长任务和连续运行仍 NOT VERIFIED。
5. **设置 04 云端与 10–13**：04 需要真实账号/Worker；10–13 需要逐页真实保存矩阵。
6. **聊天全功能**：红包、转账、投票、接龙、一起听歌、群通话、翻译、自动聊天、群成员管理、@提及、多选等未逐项验证。
7. **公网 HTTPS、GEN、全新 WebAPK 安装、真实设备版本更新**：分别 NOT VERIFIED，不因图标修复或桌面测试提前签收。

---

## 8. 证据文件

- 分支：`fix/mao-chrome61-stage10-20261215`
- 代码提交：`292a6930`、`6c17571f`、`7441dcf1`
- 图标提交：`472542e8`
- 图标文档：`9aa82d6b`
- 最终构建 Release：`1fe61bbb031b5c183ad37ad0`（git `7441dcf1`）
- 性能基线 Release：`899466c8406731e3ba93d1f9`（旧版 `7f75a0a2`）
- 转译报告：`.build-tmp/chrome61/transpile-report.json`
- 跨视口审计：`/home/user/mao-work/evidence/report.json`
- 性能对比：`/home/user/mao-work/perf-baseline.json`、`perf-final.json`
- 截图：`home-600.png`、`chat-detail-600.png`、`chat-list-600.png`、`chat-settings-expanded-600.png`、`chat-v19-longpress.png`、`group-600.png`、`settings-600.png`
- 图标总图：`/home/user/mao-work/evidence/icon-proof-20261216.png`

---

## 9. 结论

这轮不是“只写审计报告”：Chrome 61 构建兼容、PWA 预取与缓存换版、AbortController 降级、媒体体积限制、聊天键盘 inset、`Intl` 回退、猫咪正式图标、非流式发送回归 PhoneStream、V19 设置协议契约都已落到代码并提交。

但按用户定的 95 分签收线，当前不能签收。最关键的三件事仍未闭环：

- 平板没有对最终 Release 做真机复测；
- 线上 QA 仍是兔子旧版，未部署；
- 390 首页/聊天详情 long task 仍高于旧版，设置 04 与聊天全功能未闭环。

在这些证据补齐前，任何“平板已通过”“Android 桌面已显示猫”“性能已优化完成”的说法都不成立。
