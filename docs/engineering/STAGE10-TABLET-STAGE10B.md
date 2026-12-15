# 第十阶段后专项 · 平板接管与性能稳定性记录（真机复核版）

- 日期：2026-12-15
- 工作树：`D:\MAOMAO\worktrees\mao-build-16`
- 候选分支：`candidate/tablet-stage10-20261215`
- 代码提交：`ad3409745313dcc285a809d2b4302435c23cc801`（只读离线壳）、`639ab116b095454ac91d498c1e9fa1880961c483`（`100vh` 回退）、`7f75a0a2c2be2cd0726a668b7c34de4928df4e93`（平板居中回退）
- 最终候选 Release：`f5a74229f1bde2732b505d3a`
- 本地契约预览：`http://127.0.0.1:4181/`
- 最终状态：**NOT PASSED**（真实平板布局通过，但功能被 Chrome 61 语法兼容阻断；PWA/WebAPK 无宿主；键盘遮挡输入栏 FAIL；未达到 95 分门槛）

> 图标专项已由 `docs/engineering/STAGE10-CAT-ICON-CORRECTION.md` 更新到候选 Release `28c8aa5f689facf5b0405efd`；本文件中与图标相关的段落是上一轮历史基线，以图标专项报告为准。

## 01 本轮结论

真实平板已经接入，不再是“平板无法连接”的状态。设备识别为 Xiaomi MI PAD 4、Android 8.1.0，原生 CSS 视口 600×960，DPR 2。使用真实设备完成了 5 组视口 × 9 条路由共 45 项布局审计：**45/45 无横向溢出**，600/768/834/1024 和 960 横屏视口的外壳都能按 760px 阅读列居中或全宽显示。

但“布局通过”不等于“应用可用”。平板默认浏览器是 MIUI Browser 10.4.8，页面实际内核为 Chrome 61；当前应用大量使用可选链 `?.`、可选 catch binding `catch {}` 和 `replaceChildren`，在真实平板上出现 **235 条页面异常**。聊天详情页只剩外壳和输入栏，消息区为空，不能作为可用页面验收。

同时发现平板当前 Wi-Fi 的 DNS 被污染：`preview.mao520.com` 被解析到持有已吊销证书的 `134.122.183.178`，返回广告域名 302；这既是平板外部 QA 无法使用的原因，也是当前网络环境的安全问题。该问题不是 QA 服务器返回的 302，也不是应用代码造成的。

## 02 设备识别

| 项目 | 实测结果 | 状态 |
| --- | --- | --- |
| 设备 | Xiaomi MI PAD 4，代号 `clover` | PASS |
| 系统 | Android 8.1.0，SDK 27，构建 `ZQL5018-Clover-V006-P0-0224` | PASS |
| 屏幕 | 物理 1200×1920，density 320，DPR 2；原生 CSS 视口 600×960 竖屏 | PASS |
| 浏览器 | `com.android.browser` 10.4.8（versionCode 20190114，targetSdk 26）；页面内核 Chrome 61.0.3163.128 | PASS（识别） |
| 系统 WebView | `com.google.android.webview` 71.0.3578.99 | PASS（识别） |
| Chrome / Play Store | `com.android.chrome`、`com.android.vending` 均不存在 | BLOCKED（无法安装 WebAPK） |
| Firefox / 其他现代浏览器 | 未安装 | NOT VERIFIED |
| ADB 序列号 | `4c68e8d` | PASS |
| 原手机 | `10AEC32L6Z001DS` 未接入、未安装、未参与本轮 | PASS（未触碰） |

## 03 网络与代理安全检查

### 3.1 代理状态

| 项目 | 实测结果 | 状态 |
| --- | --- | --- |
| Android 全局 HTTP 代理 | `http_proxy=null`、`global_http_proxy_host=null`、`global_http_proxy_port=null` | PASS |
| VPN | `dumpsys connectivity` 中网络能力为 `NOT_VPN`，无活动 VPN | PASS |
| `127.0.0.1:7890` | 未设置，未使用 | PASS |
| `adb reverse tcp:7890` | 未使用 | PASS |
| 测试用临时端口 | `adb reverse tcp:4181 tcp:4181`、`adb forward tcp:9333 ...` | 仅本地预览，测试结束后已清理 |
| 系统网络设置 | 未修改 Wi-Fi、DNS、代理或 VPN | PASS |

### 3.2 平板 DNS 污染（新增阻断）

平板 Wi-Fi 为 `lyxy61404`，IP `192.168.0.108`，DHCP 下发 DNS 为 `45.14.70.55`、`180.76.76.76`。实测结果：

- 平板默认解析 `preview.mao520.com` 到 `134.122.183.178`。
- 该地址返回 `CN=*.mao520.com`、issuer `EM DV TLS CA - G3C` 的证书；Android `curl` 显示 `SSL certificate verify ok`，但 Windows schannel 检查该证书为 **已吊销（CRYPT_E_REVOKED）**。
- 平板访问该地址返回 `302` 到广告域名，而不是 QA 的 `/account/index.html`。
- 平板使用 `curl --resolve preview.mao520.com:443:104.21.2.243` 绕过污染 DNS 后，返回正常的 `302` 到 `https://preview.mao520.com/account/index.html`，响应头为 `Server: cloudflare`。
- PC 端同一域名解析到 Cloudflare `104.21.2.243` / `172.67.129.214`，正常返回 `/account/index.html`。

结论：**平板当前网络路径被 DNS 污染，外部 QA 不可信；应用和 QA 服务器本身没有返回广告 302。** 未修改平板 DNS、未改路由器、未安装任何“网络修复”应用。当前平板只使用 `127.0.0.1:4181` 本地候选做布局测试。

## 04 平板真机布局

### 4.1 审计范围

- 5 组视口：原生 600×960、真机 CDP 960×600、768×1024、834×1112、1024×768。
- 9 条路由：首页、聊天列表、聊天详情、设置、商城、论坛、朋友圈、记忆、世界书。
- 共 45 条记录，数据文件：`.build-tmp/tablet-real/tablet-real-audit.json`。

说明：600×960 是设备原生 CSS 视口；960×600、768×1024、834×1112、1024×768 是**真实平板上的 CDP 视口覆盖**，不是电脑浏览器模拟，但也不是物理旋转后的屏幕。物理横屏尚未单独旋转验证，登记 NOT VERIFIED。

### 4.2 布局结果

| 视口 | 首页外壳 | 设置/记忆外壳 | 横向溢出 | 页面异常 |
| --- | --- | --- | --- | --- |
| 600×960 | left 0，600×960 | left 0，600×960 | 0 | 每页 1–18 条 |
| 960×600 | left 100，760×600 | left 100，760×600 | 0 | 每页 1–18 条 |
| 768×1024 | left 4，760×1024 | left 4，760×1024 | 0 | 每页 1–18 条 |
| 834×1112 | left 37，760×1112 | left 37，760×1112 | 0 | 每页 1–18 条 |
| 1024×768 | left 132，760×768 | left 132，760×768 | 0 | 每页 1–18 条 |

45 项记录中横向溢出为 **0**；论坛 `.forum-app`、商城页面也没有横向溢出。聊天页面使用独立外壳，不计入 `.phone` 宽度，但 `scrollWidth` 等于视口宽度。

### 4.3 本轮实际修改

1. `shared/css/mobile-fit.css`：为 `.simulator-stage`、`.phone/.phone-mockup/.app-frame`、`.forum-app` 增加 `100vh` 回退，保留 `100dvh`。原因是 Chrome 61 不支持 `dvh`，横屏时 `.phone` 高度曾为 686px，而视口只有 600px。
2. `shared/css/mobile-fit.css`：增加 `margin-left/margin-right: auto` 物理回退。Chrome 61 不支持 `margin-inline`，此前 1024 视口首页仍左贴边；修复后 768/834/1024 分别为 left 4/37/132，760px 列真正居中。

### 4.4 证据与限制

- `.build-tmp/tablet-real/tablet-native-home-600-fd766.png`：原生 600×960 首页。
- `.build-tmp/tablet-real/tablet-native-chat-detail-600-fd766.png`：原生 600×960 聊天详情外壳。
- `.build-tmp/tablet-real/tablet-keyboard-600.png`：软键盘弹出状态。
- `.build-tmp/tablet-real/tablet-real-audit.json`：45 项布局和异常数据。
- 1024 的 `adb screencap` 受旧 WebView 合成层限制，画面停留在 600 宽度，不能作为 1024 视觉截图；1024 结论以 CDP 布局数据为准，不拿这张截图冒充。

**平板布局：PASS（真机 45 项，0 横向溢出）。物理横竖屏旋转：NOT VERIFIED。**

## 05 平板功能与浏览器兼容

### 5.1 页面异常统计

45 次页面加载共记录 **235 条异常**，按路由分布：

| 路由 | 每视口异常数 | 主要异常 |
| --- | ---: | --- |
| 首页 | 1 | `phone_api_monitor.js:12` 可选 catch |
| 聊天列表 | 5 | 多个 `?.` 语法错误 |
| 聊天详情 | 18 | `?.`、`catch {}`、`replaceChildren`、`isGroupChat is not defined` |
| 设置 | 3 | `?.` |
| 商城 | 4 | `?.` |
| 论坛 | 1 | `?.` |
| 朋友圈 | 9 | `?.` |
| 记忆 | 3 | `?.` |
| 世界书 | 3 | `?.` |

关键报错：

- `phone_api_monitor.js:12`：`catch { return false; }`，Chrome 61 不支持可选 catch binding。
- `phone_storage.js:382`、`nav.js:199`、`wallet-ledger.js:9`、`phone_context.js:50`、`chat-role-context.js:308`、`phone_api.js:46`、`phone_stream.js:48`、`role-public-timeline.js:140`、`world-events-memory.js:50`、`cloud-push-client.js:1300`、`chat-extras.js:720`、`archive-v19-text-snow.js:10`：`Unexpected token .`，均为可选链 `?.`。
- `r91-chat-ui.js`：`videoButton.replaceChildren is not a function`，Chrome 61 不支持 `replaceChildren`。
- `archive-v19-text-snow.js` 失败后，聊天详情出现 `Cannot read property 'mount' of undefined`。
- 聊天详情还出现 `isGroupChat is not defined`，属于脚本链中断后的级联错误。

### 5.2 实际功能结论

聊天详情页在 600×960 上只渲染出标题、返回按钮和底部输入栏，消息区为空；点击输入栏后键盘弹出，但输入栏被键盘完全覆盖，`dumpsys input_method` 显示 `mInputShown=true`。这不是“没有数据”，而是脚本未正常执行后的失败页面。

**平板功能：FAIL。** 当前不能把 45 项布局通过写成“平板可用”。PWA 独立运行、WebAPK、桌面图标也无法在这台没有 Chrome/Play Store 的设备上闭环。

## 06 图标与 PWA 状态

### 6.1 正式图标引用

构建产物核对：

- `dist/manifest.json` 主图标：`mao-cat-192.png`（192×192，any）、`mao-cat-512.png`（512×512，any/maskable）。
- 四个 shortcut 图标也是 `mao-cat-192.png`。
- `dist/index.html` 的 favicon 和 Apple Touch Icon 均为 `mao-cat-192-DuJsx_cq.png`。
- `mao-bunny` 在 Manifest、首页、SW 的正式引用为 0；`dist/assets/mao-bunny-*.png` 仍作为历史文件存在，但没有被正式入口引用。
- 猫咪 192/512 均为 192×192/512×512，四角和底边 alpha=255，无透明边缘；没有重新生图、没有覆盖原始猫咪文件。

**Manifest/图标引用：PASS（构建产物）。Android 桌面实际显示猫咪、启动画面和遮罩：NOT VERIFIED。**

### 6.2 PWA/WebAPK

| 项目 | 结果 | 状态 |
| --- | --- | --- |
| Chrome 浏览器 | 不存在 | BLOCKED |
| Play Store | 不存在 | BLOCKED |
| WebAPK 宿主 | MIUI Browser 不是 WebAPK 宿主 | BLOCKED |
| PWA 独立运行 | 无法安装 | BLOCKED |
| Android 桌面图标 | 无法安装，无法截图 | BLOCKED |
| 只读离线壳（桌面 Chromium） | `test:pwa:navigation` 46/46、`test:pwa:release` 12/12、离线壳截图通过 | PASS（本机） |
| 只读离线壳（平板 standalone） | 无安装态 | NOT VERIFIED |

只读离线壳仍保留：受保护页面断网返回 503 通用只读壳，`X-Mao-Offline-Shell: read-only`、`X-Mao-Offline-Mode: no-private-data`，不回放私有 HTML，不读取聊天、账号、媒体或 CacheStorage 私有数据。

## 07 性能快照

### 7.1 真实平板本地首屏

平板 Chrome 61，本地 `127.0.0.1:4181`，600×960，清缓存后 3 条路由：

| 页面 | DCL | Load | FCP | DOM 节点 | 资源数 | 传输字节 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 首页 | 299ms | 371ms | 354ms | 606 | 18 | 357,078 |
| 聊天列表 | 234ms | 272ms | 259ms | 84 | 24 | 403,147 |
| 聊天详情 | 415ms | 448ms | 391ms | 439 | 75 | 1,074,119 |

数字来自真实平板，但聊天详情脚本大量失败，**只能代表外壳加载，不能代表可用页面性能**。

### 7.2 桌面浏览器既有结果

上一候选 Release 的桌面 Chromium 快照仍为：首页 DCL 260–289ms、LCP 286–302ms；聊天详情 DCL 292–315ms、LCP 326–356ms；商城 DCL 101–129ms；论坛 DCL 167ms。五轮 9 页切换后 Heap 1,031,828→1,152,508 平台化，Documents/Nodes/Listeners 稳定，未确认无界泄漏。

本轮只改平板 CSS，未重跑全部桌面性能；桌面结论沿用上一轮的浏览器证据，不冒充平板真机性能。

**性能：PARTIAL。平板可加载，但功能不完整；真机内存/长任务未形成可用结论。**

## 08 早上功能缺陷与优化项

以下状态来自本轮现场核对和已执行的契约/浏览器测试；没有把 Mock 或过期夹具写成 PASS。

| 项目 | 现场结果 | 状态 |
| --- | --- | --- |
| 世界书超大上下文/Token 预算 | `test:worldbook:contracts` 80/80；浏览器 6 项中 5 项通过，`pwa-shell-upgrade.r40` 夹具仍硬编码旧缓存 v317 | PASS（契约）/ PARTIAL（浏览器） |
| 授权世界书统一读取与分组联动 | 现有契约与浏览器路径已核对，未发现需要新增的重写 | PASS（已有测试） |
| 朋友圈完整人设/权限 | 浏览器测试仍卡在设置页预览导出下载，夹具与当前页面不一致 | NOT VERIFIED |
| 群聊并发防重复/后台续聊 | `test:group:governance` 103/103 | PASS |
| 群聊自动接话最多三轮 | `chat-regression-contract` 139/139，`groupAutoDepth: 3` | PASS |
| 论坛生成链路 | 论坛媒体/生成相关 44/44 | PASS |
| 提示词诊断实际内容 | 诊断/存储/论坛 44/44 | PASS |
| 图片、音频、存储压缩与去重 | 已有实现核对；本轮未新增、未重跑全部媒体真机回归 | PARTIAL |
| IndexedDB 索引/历史按需读取 | 历史读取与存储契约已有实现；本轮未重复施工 | PASS（已有测试）/ 平板未复跑 |
| 页面资源释放/内存 | 桌面五轮稳定；平板功能不完整，不能作为有效内存结论 | PARTIAL |
| PWA 预取并发 4、6 秒预算、缓存过滤、字体回退 | 代码核对与 `test:pwa:release` 12/12 | PASS（代码/单测） |
| 平板 Chrome 61 兼容 | 235 条异常，聊天详情不可用 | FAIL |
| 软键盘/输入栏 | 键盘弹出后覆盖输入栏 | FAIL |
| 分屏、浮动键盘 | 未实际进入分屏 | NOT VERIFIED |

## 09 改动、提交与回滚

- `ad3409745`：只读离线壳（`sw.js`、离线壳单测、浏览器回归）；已在前一轮提交。
- `639ab116b`：`shared/css/mobile-fit.css` 增加 `100vh` 回退。
- `7f75a0a2c`：`shared/css/mobile-fit.css` 增加 `margin-left/right:auto` 物理回退，修复旧 WebView 不识别 `margin-inline` 导致的左贴边。
- 最终 Release：`f5a74229f1bde2732b505d3a`；构建回执 git：`7f75a0a2c2be2cd0726a668b7c34de4928df4e93`。
- 未 push、未 merge、未部署、未覆盖 QA `preview.mao520.com`；未修改 `worker.js`；未改 V19 视觉；未删除用户数据。
- 回滚：`git revert 7f75a0a2c`、`git revert 639ab116b`；Release 仍留在本地 `dist`，不影响线上。

构建验证：`npm run build` 通过；`test:pwa:release` 12/12；`test:r91:chat-ui` 30/30；`chat-regression-contract` 139/139（前序）；`test:group:governance` 103/103（前序）。

## 10 未完成与阻断

| 项目 | 原因 | 状态 |
| --- | --- | --- |
| 平板聊天/设置/商城等真实功能 | Chrome 61 不支持 `?.`、`catch {}`、`replaceChildren`；当前不在本轮授权范围做全量转译 | FAIL |
| 平板键盘输入 | 软键盘覆盖输入栏，未修复 | FAIL |
| 物理横屏/竖屏旋转 | 只做了 CDP 960×600，没有实际旋转设备 | NOT VERIFIED |
| 分屏/浮动键盘 | 未进入分屏模式 | NOT VERIFIED |
| PWA 独立运行/WebAPK/桌面猫咪/启动画面 | 无 Chrome、无 Play Store，MIUI Browser 不是 WebAPK 宿主 | BLOCKED |
| 平板外部 QA `preview.mao520.com` | 当前 Wi-Fi DNS 污染到已吊销证书的广告服务器 | BLOCKED（外部网络） |
| GEN 真实生成 | 无经授权的测试凭据 | NOT VERIFIED |
| 公网 HTTPS/全新 WebAPK minting | 未获部署授权 | BLOCKED |
| 朋友圈完整浏览器回归 | 测试夹具与当前预览设置页不一致 | NOT VERIFIED |

## 11 最终评分

按上一轮同一内部口径（91 分）调整：真实平板布局从“未接入”变为 **45/45 通过，+4**；真实平板功能从“未验证”变为 **Chrome 61 语法崩溃、聊天详情空白、键盘遮挡，−6**；其余项目不重复加分。

**本轮内部评分：89/100。最终状态：NOT PASSED。**

低于 95 分，不签收。当前不能把“45 项无横向溢出”写成“平板真机通过”，也不能把“Manifest 是猫咪”写成“Android 桌面已显示猫咪”。

## 12 下一步需要决定

1. **平板功能验收**：需要允许安装一个官方现代浏览器（例如 Mozilla 官方 Firefox APK，Android 8.1 兼容），或明确批准为 Chrome 61 做兼容转译。没有这两者之一，聊天、设置、商城等功能无法在平板上完成真实验收。
2. **PWA/WebAPK**：这台平板没有 Chrome/Play Store，无法 mint WebAPK；如果要闭环桌面猫咪、启动画面和 standalone，需要换一台有 Chrome 的 Android 设备，或明确把该项降级为 BLOCKED。
3. **网络**：平板当前 DNS 被污染，建议在路由器或平板上改到可信 DNS；这属于系统网络设置，未获授权前没有改动。不要在污染网络下继续访问 QA。
4. **物理交互**：若要补物理横竖屏、分屏和浮动键盘，需要在设备上实际旋转/分屏后再测；CDP 视口不能替代这些结论。