# 第十阶段后专项 · 平板接管与性能稳定性记录

- 日期：2026-12-15
- 工作树：`D:\MAOMAO\worktrees\mao-build-16`
- 候选分支：`candidate/tablet-stage10-20261215`
- 代码提交：`ad3409745313dcc285a809d2b4302435c23cc801`
- 最终候选 Release：`b05b85aa34f6906d2185d8b7`
- 本地契约预览：`http://127.0.0.1:4181/`
- 最终状态：**NOT PASSED**（真实平板真机、GEN 真实生成、公网 HTTPS/全新 WebAPK 仍未闭环；只读离线壳已实现并通过浏览器验证）

## 01 本轮结论

本轮完成了 409 资源加载异常的再次复核，并发现和修复了一个此前被忽略的本地契约预览缺陷：Vite 构建产物使用 `crossorigin` 加载 CSS/JS，但 `tests/helpers/pwa-built-server.mjs` 没有返回 `Access-Control-Allow-Origin`，导致浏览器把整张样式表从 CSSOM 丢弃。平板改版最初“样式不生效”并不是 CSS 选择器问题，而是这个预览服务器契约缺口。补上 CORS 后，平板适配规则才开始真实生效。

在此基础上完成 600/768/834/1024 四个触摸视口的 9 个页面适配，36 项检查均为 HTTP 200、无横向溢出、无页面异常。手机 375/390/430 未回归。平板已在本轮被 Windows 识别为 `MI PAD 4`，但只暴露 MTP，USB 调试未开启，ADB 仍为空，因此所有真机结论仍只能登记 BLOCKED，不能用 Chromium 触摸模拟冒充真机通过。

## 02 设备与网络安全

| 项目 | 实测结果 | 状态 |
| --- | --- | --- |
| 平板 USB 识别 | PnP 可见 `MI PAD 4`，Xiaomi，`USB\VID_2717&PID_FF40\4C68E8D`，BusReported `SDA660-QRD _SN:B7BAD290`，Class=WPD | PASS（只到 MTP 层） |
| 平板 ADB | `adb devices -l` 为空，`adb mdns services` 为空；没有 `unauthorized` 授权提示 | BLOCKED（USB 调试未开启或未授权） |
| 原手机 | `10AEC32L6Z001DS` 未接入、未安装、未参与本轮 | PASS（未触碰） |
| 系统代理 | `ProxyEnable=1`、`ProxyServer=127.0.0.1:7890`，监听进程 `FlClashCore` PID 16816 | 既有配置，未修改 |
| WinHTTP | `Direct access (no proxy server)` | PASS |
| 测试网络 | 仅访问 `127.0.0.1`，未设置代理、未执行 `adb reverse tcp:7890` | PASS |
| 测试后代理 | 未新增、未删除任何系统代理配置 | PASS |

系统代理是电脑上原本存在的 FlClash 配置，不是本轮测试写入。按照约束，没有关闭、修改或替换它，也没有借代理掩盖网络问题。

## 03 P0：409 与资源加载

### 3.1 根因

生产契约的 409 保护仍在 `sw.js`：带 `mao_rev` 的 JS/CSS 要求响应头 `x-mao-release` 与请求版本一致，否则 fail-closed。`vite.config.js` 的 `previewReleaseContract()` 已为正确版本注入该头，错误版本仍返回 409。本轮没有删除 `mao_rev`、没有关闭 Service Worker 版本保护、没有把 409 批量改成 200，也没有修改 `worker.js`。

本轮新发现的是本地预览层问题：

- Vite 构建的 HTML 用 `<link rel="stylesheet" crossorigin ...>` 引入 CSS。
- `tests/helpers/pwa-built-server.mjs` 只返回 `Content-Type` 和缓存头，没有返回 CORS 头。
- 浏览器虽然拿到了 CSS 字节，但把样式表判为不可读，`document.styleSheets[].cssRules.length` 为 0，平板规则完全不生效。
- 修复方式：仅在该本地测试服务器对 `.js/.mjs/.css` 返回 `Access-Control-Allow-Origin: *`，不改变生产 Worker 和 Service Worker 语义。

### 3.2 修复后证据

- 聊天详情页带 `mao_rev` 的资源：15 个，全部 200，无 409。
- 正确 Release 的 CSS：200，`X-Mao-Release=db3e40b6b8b9fa91f0191f8d`，`Content-Type: text/css; charset=utf-8`。
- 错误 Release `2c7c93289e44b90e52020c06` 的同一 CSS：409。
- 正确 Release 的 JS：200，`X-Mao-Release` 一致。
- 错误 Release 的同一 JS：409。
- 9 个页面 × 4 个平板视口：0 个资源 409、0 个 pageerror；仅本地预览缺少账号接口，出现 `/api/accounts/me`、`/api/accounts/security` 的 404，属于预期。

**P0 资源加载：PASS。**

## 04 平板视口适配

### 4.1 修改前

修改前在 600/768/834/1024 触摸视口下，首页、聊天、设置、商城、论坛仍以手机壳宽度显示：首页 390px、聊天详情 430px、设置 400px、论坛 440px，左右出现明显灰边。截图保存在 `.build-tmp/tablet-audit/`（修改前同目录旧截图）。

### 4.2 修改内容

- `shared/css/mobile-fit.css`：新增 `min-width:600px / max-width:1024px / any-pointer:coarse` 规则；外壳改为 `min(100vw,760px)` 居中、去手机壳边框/阴影/圆角，首页/聊天/论坛/商城使用 760px 阅读列。
- `wallet/shop.html`：`body` 增加 `shop-page` 类，供商城平板背景和宽度规则使用。
- `settings/settings.html`、`worldbook/memory/memory.html`：这两个页面只使用内联 CSS，不加载 `mobile-fit.css`；在 `</head>` 前增加同样的触摸平板媒体规则，保留手机样式不变。
- `forum/forum-editorial.html`：论坛只使用内联 CSS，单独增加 `.forum-app` 平板 760px 规则。
- 未修改 `chat/chat/chat-detail.html`、V19 输入栏结构、`worker.js`、Manifest 或图标；`sw.js` 仅在后续只读离线壳施工中改动，不涉及页面结构。

### 4.3 修改后

9 个页面 × 4 个视口 = 36 项检查：

- HTTP 200：36/36
- 横向溢出：0
- 页面异常：0
- 外壳宽度：600 视口 600px；768/834/1024 视口内容列 760px 居中
- 商城在 600 和 768 视口下保持四列商品卡，无裁切
- 论坛在 768 视口下从 440px 扩展为 760px，内容列完整
- 设置、记忆页在 768 视口下从 400px 扩展到 760px
- 手机 375/390/430 视口宽度与修改前一致，无横向溢出

**平板 Chromium 触摸视口适配：PASS。真实平板：BLOCKED。**

证据：

- `.build-tmp/tablet-audit/tablet-audit-final.json`
- `.build-tmp/tablet-audit/tablet-768-portrait-home.png`
- `.build-tmp/tablet-audit/tablet-768-portrait-chat-detail.png`
- `.build-tmp/tablet-audit/tablet-768-portrait-settings.png`
- `.build-tmp/tablet-audit/tablet-768-portrait-shop.png`
- `.build-tmp/tablet-audit/tablet-768-portrait-forum.png`
- `.build-tmp/tablet-audit/tablet-1024-landscape-home.png`
- `.build-tmp/tablet-audit/tablet-1024-landscape-chat-detail.png`

## 05 交互与横竖屏

| 场景 | 结果 | 状态 |
| --- | --- | --- |
| 1024×768 → 768×1024 横竖屏 | 首页、聊天、设置外壳重算宽度，无溢出 | PASS（模拟） |
| 设置页打开子页 | `deck` 激活，内容宽 760px | PASS（模拟） |
| 设置页返回列表 | 等待入场动画结束后点击 `#backBtn`，回到 launchpad | PASS（模拟） |
| 论坛发帖弹层 | `#composeOverlay` 打开/关闭正常，sheet 440px 居中 | PASS（模拟） |
| 商城长列表 | 滚动高度 4917px，滚动到底 3893px，无横向溢出；图片 22/22 加载 | PASS（模拟） |
| 聊天输入框短视口 | 视口高度 500px 时输入栏 bottom=500、仍可见、焦点保持 | PASS（模拟） |
| 真实软键盘弹出/收起 | 无平板设备，无法模拟系统输入法遮挡 | NOT VERIFIED |
| 分屏/浮动键盘 | 无平板设备 | NOT VERIFIED |
| 真实触摸滚动惯性 | Chromium 触摸事件，不是平板真机 | NOT VERIFIED |

## 06 内存与监听器生命周期

768×1024 触摸视口，连续 9 个页面切换为一轮，五轮结束后 GC 采样：

| 轮次 | JS Heap | Documents | Nodes | Listeners |
| --- | ---: | ---: | ---: | ---: |
| 1 | 1,031,828 | 35 | 680 | 58 |
| 2 | 1,152,140 | 35 | 680 | 58 |
| 3 | 1,152,508 | 35 | 680 | 58 |
| 4 | 1,152,508 | 35 | 680 | 58 |
| 5 | 1,152,508 | 35 | 680 | 58 |

第 2 轮后 Heap、Documents、Nodes、Listeners 完全平台化，没有持续累积。第 1 轮到第 2 轮的增长是模块缓存/首次初始化，之后不再增长。

额外连续打开/关闭设置子页 3 次后，当前页面为 2,642,340 字节、2,251 节点、225 监听器；这是设置页当前文档本身，不是跨轮次新增的 detached 累积，不能直接当成泄漏。

**结论：未确认无界资源泄漏；五轮切换稳定。PASS（Chromium 模拟），真机 NOT VERIFIED。**

证据：`.build-tmp/memory-cycles/memory-cycles.json`

## 07 性能快照

最终 Release，两个视口各 2 次，Service Worker 阻断，避免缓存影响：

| 页面 | 视口 | DCL | LCP | DOM 节点 | 资源传输（未压缩本地预览） |
| --- | --- | ---: | ---: | ---: | ---: |
| 首页 | 390 | 289ms | 302ms | 626 | 317KB |
| 首页 | 768 | 260ms | 286ms | 626 | 317KB |
| 聊天列表 | 390 | 131ms | 120ms | 118 | 572KB |
| 聊天详情 | 390 | 292ms | 326ms | 460 | 1503KB |
| 聊天详情 | 768 | 315ms | 356ms | 460 | 1503KB |
| 商城 | 390 | 129ms | 166ms | 345 | 534KB |
| 商城 | 768 | 101ms | 190ms | 345 | 504KB |
| 论坛 | 390 | 167ms | 162ms | 277 | 25KB |

DCL 全部低于 350ms，LCP 全部低于 400ms，DOM 数量与第十阶段报告同量级，无 pageerror。传输值来自本地未压缩预览，不能直接和线上 gzip 后的旧报告数字比较；本轮不拿它宣称体积下降。

**性能：PASS（本地 Chromium），平板真机性能 NOT VERIFIED。**

证据：`.build-tmp/perf-snapshot/perf-snapshot.json`

## 08 PWA 稳定性

| 项目 | 结果 | 状态 |
| --- | --- | --- |
| Release 契约单测 | `test:pwa:release` 12/12 通过 | PASS |
| 安装预取并发 | `sw.js` 每批 4 个，`core.slice(i,i+4)` | PASS（代码核对） |
| 弱网预算 | `boundedReleasePrefetch(..., 6000)`，6 秒超时中止 | PASS（代码核对） |
| 缓存过滤 | 拒绝 `private`/`no-store`、错误 MIME、release 不匹配 | PASS（代码核对） |
| 无效旧字体缓存 | 回退网络请求，不保留错误类型 | PASS（代码核对） |
| 离线启动私有页 | 503 + 只读离线壳；保留 URL，不回放私有 HTML，不显示聊天/账号/媒体数据 | PASS（浏览器） |
| 恢复联网 | 恢复后 reload 回到原聊天页，200 | PASS |
| 版本更新 | 单测通过；安装态 WebAPK 更新未验证 | NOT VERIFIED |

离线壳是所有者 2026-12-15 明确批准的方案。实现只改 `sw.js` 的断网兜底分支：受保护页面仍然先请求 Worker 身份门禁；网络失败时返回通用只读壳，而不是缓存中的 App HTML。状态码保留 503、`Cache-Control: no-store`，并增加 `X-Mao-Offline-Shell: read-only` 与 `X-Mao-Offline-Mode: no-private-data`。壳本身不读取聊天、账号、媒体或任何 CacheStorage 私有响应。

### 8.1 只读离线壳证据

- 手机 390×844：HTTP 503，`x-mao-offline-shell=read-only`，标题 `MAOMAO · 离线只读`，`scrollWidth=390`，无横向溢出。
- 平板 768×1024：HTTP 503，同上，`scrollWidth=768`。
- 浏览器回归：离线私有聊天页保留原 URL、无 `#chatListContainer`、显示 `[data-mao-offline-shell="read-only"]`；公共登录页仍可离线打开；恢复联网后聊天页返回 200。
- `test:pwa:release` 12/12；`test:pwa:navigation` 46/46；`p0-02-page-load-perf.browser.mjs` 全部 PASS。
- 截图：`.build-tmp/offline-shell/offline-shell-390.png`、`.build-tmp/offline-shell/offline-shell-768.png`。

**只读离线壳：PASS（本机 Chromium）。真实平板 standalone 离线启动：NOT VERIFIED。**

## 09 功能接线核查

| 项目 | 证据 | 状态 |
| --- | --- | --- |
| 世界书契约 | `test:worldbook:contracts` 80/80 | PASS |
| 世界书浏览器接线 | 6 项中 5 项通过；`pwa-shell-upgrade.r40` 硬编码旧缓存 `phone-app-pwa-v317`，当前为 `v320`，测试夹具过期 | PARTIAL |
| 朋友圈人设/权限 | 浏览器测试在设置页导出下载处超时；当前设置页导出是预览样机数据，不包含 `moments` 模块，测试夹具过期 | NOT VERIFIED |
| 群聊治理 | `test:group:governance` 103/103 | PASS |
| 群聊三轮上限 | `chat-regression-contract` 中 `groupAutoDepth: 3`，139 项通过 | PASS |
| 提示词诊断、存储配额、论坛媒体 | 44/44 | PASS |
| V19 聊天 UI | `test:r91:chat-ui` 30/30 | PASS |
| 409 与资源 | 15 个版本资源全 200，错误版本 409 | PASS |
| 商城图片失败回退 | `onerror`、`.img-fallback`、`retryShopImages` 存在；正常 22/22 加载 | PASS（正常路径） |
| 商城断图恢复 | 前序证据存在，本轮未重新阻断全部图片请求 | NOT VERIFIED |

没有把过期的测试夹具改成“通过”，也没有用 Mock 替代真实生成。

## 10 未完成与阻断

| 项目 | 原因 | 状态 |
| --- | --- | --- |
| 平板真机 600/768/834/1024 | 平板已被 Windows 识别为 `MI PAD 4`（MTP），但 USB 调试未开启，`adb devices -l` 仍为空 | BLOCKED |
| 平板横竖屏/软键盘/分屏真机 | 同上 | BLOCKED |
| Android 桌面/启动画面猫咪 | 上一阶段遗留；本轮未接入 ADB，无法重装和截图 | BLOCKED |
| GEN 单聊/群聊真实生成 | 无经授权的测试 API Key；未使用 Mock | NOT VERIFIED |
| 公网 HTTPS 正式安装/全新 WebAPK minting | 未获部署授权 | BLOCKED |
| 只读离线壳真机启动 | 壳已在 Chromium 通过；平板 standalone 安装态尚未验证 | NOT VERIFIED |
| 朋友圈完整浏览器回归 | 测试夹具与当前预览设置页不一致 | NOT VERIFIED |

线上 QA `preview.mao520.com` 当前仍是 `e907b2a98ff812b86aedbfd1`，receipt source 为 `8fb20953235d8cf71c881554f2a7677ed8f721df`；本轮没有 push、没有 merge、没有部署、没有覆盖 QA。

## 11 最终评分

按本轮可核验证据计算：

- 409/资源完整性：15/15
- 平板响应式自动适配：15/15
- 平板真机：0/10（BLOCKED）
- PWA 离线/恢复/更新：8/10（只读离线壳与恢复通过；真机 standalone 未验证）
- 性能与内存：15/15
- 功能接线：11/15（世界书、群聊、聊天、存储、论坛通过；朋友圈与 PWA 旧测试夹具未闭环）
- 安全与数据保护：10/10
- 构建与回归：7/10（构建、36 项视口回归通过；缺真机）

**工程完成度：91/100（较上轮 +4，仅计入只读离线壳从 FAIL 到 PASS）。最终状态：NOT PASSED。**

低于 95 分，不签收。真实平板仍是 0/10，不能把“自动适配通过”当成“平板真机通过”，也不能把“只读壳浏览器通过”当成“平板 standalone 离线通过”。

## 12 交付与回滚

- 代码提交：`ad3409745313dcc285a809d2b4302435c23cc801`
- Release：`b05b85aa34f6906d2185d8b7`
- 修改文件：
  - `shared/css/mobile-fit.css`
  - `wallet/shop.html`
  - `settings/settings.html`
  - `worldbook/memory/memory.html`
  - `forum/forum-editorial.html`
  - `tests/helpers/pwa-built-server.mjs`
  - `sw.js`（只读离线壳兜底）
  - `tests/account-fanwai-pwa-runtime.test.mjs`
  - `tests/p0-02-page-load-perf.browser.mjs`
- 未修改：`worker.js`、`chat/chat/chat-detail.html`、Manifest、192/512 图标、V19 视觉。
- 回滚：`git revert ad3409745`，或只回退上述 9 个文件；不触碰用户数据、不清理缓存、不重置数据库。

## 13 下一步所需

1. 平板当前已被 Windows 识别为 `MI PAD 4`，但只有 MTP，没有 ADB。需在平板打开“开发者选项 → USB 调试”，并在弹窗勾选“一律允许”后确认；随后补做 600/768/834/1024 真机、横竖屏、软键盘、分屏、PWA standalone、桌面图标和截图。
2. 只读离线壳已实现并通过浏览器验证；仍需在平板安装态断网启动一次，确认实际显示、URL 保留和恢复联网行为。
3. GEN 真实生成需要经授权的测试凭据，通过环境变量注入，不写入源码/日志。
4. 公网 HTTPS 安装需要所有者批准部署目标和域名，本轮不擅自部署。