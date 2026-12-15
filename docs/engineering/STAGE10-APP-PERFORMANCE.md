# 第十阶段 · 全应用性能优化与整机体验验收

- 工作树：`D:\MAOMAO\worktrees\mao-build-16`
- 分支：`integration/mao-inc16-w1`
- 第九阶段基线：`330c1eb66c993789474cf0f64e8f2a0c5ed35fb7`
- 第十阶段代码提交：`b58965413150472588eea3b20f4820e1d4981e7d`
- 最终构建 release：`f3fdb380fc846d6386dde3a0`
- 施工日期：2026-12-14
- 本轮未 push、未 merge、未 deploy、未触发远端 QA、未修改 `worker/` 生产代码。

> **当前口径（2026-12-15 猫咪图标纠正后）：** 代码 HEAD `3cb930f25bcaaebe14582535edab1d9dd744e1f5`，当前 Release `17137e60dd4bbaefcf96c7e7`，当前评分 **95/100**，最终状态 **NOT PASSED**。正式 192/512、Manifest、HTML、SW 已全部改为猫咪；但 Android 已安装 WebAPK 壳仍显示兔子，桌面/启动画面猫咪 FAIL；GEN 真实生成与公网 HTTPS/全新 WebAPK minting 仍 NOT VERIFIED。**第 15 节与 `STAGE10-CAT-ICON-CORRECTION.md` 是猫咪纠正后的权威结论；第 14 节仍是 626 口径的历史记录。**

## 01 结论

这一轮解决的是真实体积和真实首屏成本，不是只写一份性能报告。

| 验收项 | 实际结果 |
| --- | --- |
| 正式构建体积 | 487 个文件 / 29,266,916 字节（27.91MB）；第九阶段 96.85MB，下降 **71.2%** |
| 首页首屏 | 传输 79KB，JS 48KB；默认主题不再下载 413KB 液态玻璃脚本 |
| 外卖首屏 | 图片 58KB，整页 112KB；整改前图片约 6.4MB |
| 商城首屏 | 图片 319KB，整页 377KB；整改前单次实测约 15.3MB |
| 聊天长历史 | 600 条消息仍只挂载约 13 个 `.msg-row`；1× 滚动 60fps，4× 约 44fps，无 >50ms 长帧 |
| 全页面冒烟 | 106 个构建 HTML 全部 HTTP 200、无页面异常；DCL 中位数 130ms、p95 243ms、最大 385ms |
| PWA | release `f3fd...` 安装 124 个缓存条目 / 2.60MB；错误 `mao_rev` 409，正确资源 200；旧缓存自动清理 |
| 视觉 | 首页整改前后截图逐像素一致；外卖 MAE 0.13、商城 MAE 0.47，属于图片重采样范围 |
| Android | **NOT VERIFIED**：本机没有 `adb`，没有连接 Android 真机 |

历史口径（本节为性能整改阶段，不代表当前 Release）：综合评分 **95/100**，但当时 Android 真机验收未完成，按第 10 节的硬门槛，最终状态为 **NOT PASSED**。当前结论以文首“当前口径”和第 14 节为准。

扣分：Android 真机未验证（−5）；其余已验证项目通过。设置页图片生成契约的原失败已裁定为过时测试并修正，不再扣分；首页 56 次 IndexedDB 按 key 读取仍登记为后续候选，不改变本次硬门槛结论。

## 02 施工现场与保护

开工核对：

- `HEAD` 为第九阶段基线 `330c1eb`，没有后续提交，不需要回退。
- 已跟踪工作区干净；只有其他窗口留下的 `visual-proof` untracked 文件，没有触碰。
- 已读取 `AGENTS.md`、工程规范、`STAGE9-FUNCTIONAL-CLOSURE.md`、`perf/性能评估报告.md`、`perf/gate.mjs` 和现有性能数据。
- 施工只发生在 `D:\MAOMAO`，没有在桌面或下载目录创建临时文件。

保护措施：

- 被替换的 49 张原图已移出工作树，完整备份到 `D:\MAOMAO\cache\stage10-image-originals`。
- `manifest.json` 保留原路径、字节数和 SHA256；可完整回滚。
- 其他窗口的 `visual-proof` 未加入本轮提交。
- 没有删除任何仍在使用的图片、字体、业务数据或签收页面。

## 03 应用覆盖

### 3.1 实际入口清单

按真实路由和 PWA 页面清单建立，共 23 个一级应用入口：

`home`、`chat-list`、`chat-detail`、`contacts`、`moments`、`diary`、`memory`、`worldbook`、`characters`、`novel`、`date`、`music`、`games`、`story`、`wallet`、`shop`、`cafe`、`takeout`、`forum`、`live`、`inspect`、`settings`、`profile`。

构建产物中实际有 106 个 HTML 页面，包含上述入口的子页、设置子页、工具页和管理页。没有为了凑清单虚构页面。

### 3.2 23 个核心入口五次冷启动中位数

环境：Windows 11 / Playwright Chromium 1.64.1 / 390×844 / 1× CPU / 每次新 context / 阻断 Service Worker。
数据文件：`.build-tmp/stage10-final-all-f3fd.json`。

| 应用入口 | DCL | FCP | LCP | DOM | 首屏传输 | JS | 图片 | 长任务 | JS 堆 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| home | 321 ms | 340 ms | 340 ms | 626 | 79 KB | 48 KB | 0 KB | 62 ms | 2 MB |
| chat-list | 185 ms | 152 ms | 152 ms | 213 | 147 KB | 116 KB | 0 KB | 0 ms | 3 MB |
| chat-detail | 440 ms | 388 ms | 1936 ms | 517 | 439 KB | 377 KB | 2 KB | 65 ms | 5 MB |
| contacts | 163 ms | 120 ms | 160 ms | 193 | 113 KB | 88 KB | 0 KB | 0 ms | 2 MB |
| moments | 188 ms | 168 ms | 180 ms | 158 | 144 KB | 117 KB | 0 KB | 0 ms | 2 MB |
| diary | 144 ms | 188 ms | 204 ms | 224 | 75 KB | 63 KB | 0 KB | 67 ms | 3 MB |
| memory | 85 ms | 168 ms | 168 ms | 175 | 73 KB | 61 KB | 0 KB | 0 ms | 2 MB |
| worldbook | 191 ms | 208 ms | 208 ms | 186 | 70 KB | 57 KB | 0 KB | 0 ms | 2 MB |
| characters | 182 ms | 224 ms | 224 ms | 357 | 164 KB | 148 KB | 0 KB | 0 ms | 3 MB |
| novel | 126 ms | 116 ms | 116 ms | 313 | 29 KB | 27 KB | 0 KB | 0 ms | 2 MB |
| date | 256 ms | 252 ms | 252 ms | 888 | 111 KB | 95 KB | 0 KB | 109 ms | 3 MB |
| music | 201 ms | 184 ms | 184 ms | 570 | 41 KB | 36 KB | 0 KB | 0 ms | 2 MB |
| games | 242 ms | 256 ms | 256 ms | 311 | 89 KB | 75 KB | 0 KB | 0 ms | 3 MB |
| story | 145 ms | 192 ms | 192 ms | 145 | 61 KB | 49 KB | 0 KB | 0 ms | 2 MB |
| wallet | 147 ms | 180 ms | 180 ms | 144 | 39 KB | 26 KB | 0 KB | 79 ms | 2 MB |
| shop | 169 ms | 212 ms | 212 ms | 345 | 377 KB | 40 KB | 319 KB | 0 ms | 2 MB |
| cafe | 209 ms | 236 ms | 236 ms | 172 | 60 KB | 47 KB | 0 KB | 0 ms | 3 MB |
| takeout | 131 ms | 156 ms | 156 ms | 188 | 112 KB | 40 KB | 58 KB | 0 ms | 2 MB |
| forum | 264 ms | 300 ms | 300 ms | 316 | 82 KB | 67 KB | 0 KB | 0 ms | 3 MB |
| live | 114 ms | 120 ms | 120 ms | 163 | 43 KB | 38 KB | 0 KB | 0 ms | 2 MB |
| inspect | 69 ms | N/A | N/A | 71 | 5 KB | 4 KB | 0 KB | 0 ms | 2 MB |
| settings | 300 ms | 292 ms | 292 ms | 741 | 95 KB | 91 KB | 0 KB | 0 ms | 4 MB |
| profile | 142 ms | 124 ms | 124 ms | 170 | 103 KB | 78 KB | 0 KB | 0 ms | 2 MB |

说明：

- `chat-detail` 的 LCP 1936ms 不是聊天主体白屏。FCP 388ms，LCP 元素是约 1.5 秒后才出现的“记忆摘要”浮层；没有为了压指标擅自改变浮层时机。
- `inspect` 的 FCP 采样为 `null`，但页面实际可见、无异常；性能数据登记为不完整，不伪造数值。
- `chat-list` 的 `/api/accounts/me` 404 是静态预览没有本地后端导致，不是本轮新增缺陷。

### 3.3 106 个构建页面冒烟

数据文件：`.build-tmp/stage10-all-html-smoke-f3fd.json`。

| 指标 | 结果 |
| --- | ---: |
| 页面数 | 106 |
| HTTP 4xx/5xx | 0 |
| 页面异常 | 0 |
| DCL 中位数 | 130 ms |
| DCL p95 | 243 ms |
| DCL 最大值 | 385 ms（`chat/chat/chat-detail.html`） |
| 首屏传输中位数 | 46 KB |
| 首屏传输 p95 | 164 KB |

最慢的 10 个页面：

| 页面 | DCL | DOM | 首屏传输 |
| --- | ---: | ---: | ---: |
| `chat/chat/chat-detail.html` | 385 ms | 454 | 432 KB |
| `chat/chat/chat-settings.html` | 319 ms | 947 | 431 KB |
| `beauty/beauty.html` | 312 ms | 878 | 52 KB |
| `tutorial/tutorial.html` | 290 ms | 1800 | 35 KB |
| `settings/settings.html` | 269 ms | 741 | 95 KB |
| `chat/date/date.html` | 243 ms | 887 | 111 KB |
| `forum/forum-editorial.html` | 229 ms | 276 | 8 KB |
| `travel/dream-travel.html` | 222 ms | 394 | 25 KB |
| `index.html` | 219 ms | 626 | 79 KB |
| `admin/admin-center.html` | 216 ms | 332 | 28 KB |

106 个页面是冒烟和首屏数据，不是每个页面都做 5 次深测。23 个一级入口做了 5 次中位数和 4× CPU 对照。

## 04 实际整改

### 4.1 图片媒体：49 张原图转 WebP

按实际显示尺寸生成变体，不改布局、不改 CSS 尺寸、不降低可见清晰度。

| 分组 | 数量 | 整改前 | 整改后 | 降幅 |
| --- | ---: | ---: | ---: | ---: |
| 外卖店铺图与菜品图 | 21 | 23.24MB | 226.7KB | 99.0% |
| 商城 banner 与商品图 | 18 | 15.00MB | 319.2KB | 97.9% |
| 游戏角色立绘 | 10 | 32.10MB | 1,177.4KB | 96.4% |
| 合计 | 49 | 70.34MB | 1.68MB | 97.6% |

实际引用已切换：

- `wallet/takeout.html`：21 处。
- `wallet/shop.html`：18 处；banner 增加 `fetchpriority="high"`，商品图增加 `loading="lazy" decoding="async"`。
- `games/story-books.js`：10 处。
- `sw.js`：21 个外卖缓存条目同步改为 `.webp`。

原图没有删除，备份在 `D:\MAOMAO\cache\stage10-image-originals`，`manifest.json` 保留 49 个文件、70.34MB 和 SHA256。

视觉对比：

- 外卖整页截图：MAE 0.13，最大差值 9.3，变化像素 0.16%。
- 商城整页截图：MAE 0.47，最大差值 40，变化像素 1.09%；属于缩略图重采样，布局、文字、颜色未变。
- 首页整改前后（排除时钟区域）：逐像素 MAE 0，变化像素 0%。

### 4.2 首页：液态玻璃脚本按需加载

根因：默认主题是 `classic`，但首页仍无条件请求 `shared/vendor/liquid-glass/liquid-glass.js`。文件 413KB，网络约 128KB；默认首页实际没有 `.maomao-liquid-glass-icon`。

修复：

- `classic` 主题不请求液态玻璃脚本。
- `liquid-glass` 主题仍加载；实测图标 32 个。
- 运行时切换到液态玻璃时，由 `data-theme` MutationObserver 触发加载。
- 动态脚本从 `native-feel` 的 `src` 读取 `mao_rev`，保持发布契约。

实测：

- 首页资源 17 → 16，传输 207KB → 79KB，JS 176KB → 48KB。
- 默认 `classic` 主题：图标、布局、底部 Dock 与整改前逐像素一致。
- 存储为 `liquid-glass` 主题后首次打开：脚本请求成功，`data-theme=liquid-glass`，32 个图标，无页面异常。
- 运行时从 `classic` 切到 `liquid-glass`：脚本加载成功，32 个图标，无异常。

### 4.3 聊天：输入框初始重排

修复：`fitInputHeight()` 在输入框为空且未聚焦时直接返回，不再强制读写 `scrollHeight`；有内容或聚焦时仍按原逻辑自适应。

实测：

- 初始高度 29px，发送按钮禁用。
- 输入四行后高度 76px（上限），发送按钮启用。
- 清空后高度 38px，发送按钮恢复禁用。
- 无页面异常。

### 4.4 论坛：长列表 `content-visibility`

给 `.post` 增加 `content-visibility:auto;contain-intrinsic-size:auto 180px`。

实测：

- `getComputedStyle` 返回 `contentVisibility=auto`。
- 首屏布局和视觉未变。
- 论坛空状态页面 316 DOM、DCL 264ms；120 条帖子压测仍保持列表内滚动，未出现页面横向溢出。

### 4.5 落雪动画：没有改代码，先验证生命周期

现有 `archive-v19-text-snow.js` 已是 canvas 方案：最多 120 个雪花、IntersectionObserver 只收集视口附近文字、`pagehide`/`visibilitychange` 停止、`mount` 有重复挂载保护。

在聊天页实测：

| 状态 | `clearRect` 次数 | 画布显示 |
| --- | ---: | --- |
| 可见 1 秒 | 153 | block |
| 隐藏 1 秒 | 0 | none |
| 恢复 1 秒 | 61 | block |

画布实例只有 1 个，没有重复创建。曾考虑修改 `stop()` 保留 observer，复核后确认原实现 resume 会重新 observe，不是已证实 Bug，已撤回改动，保持原文件不改。

## 05 正式构建与资源审计

### 5.1 体积构成

数据文件：`.build-tmp/stage10-build-audit.json`。

| 类型 | 第九阶段 | 第十阶段 |
| --- | ---: | ---: |
| JS | 3.64MB | 3.64MB |
| CSS | 1.28MB | 1.28MB |
| HTML | 5.69MB | 5.69MB |
| 图片 | 86.23MB | 17.29MB |
| 字体 / 音频 / 视频 | 0 | 0 |
| 其他 | 0.01MB | 0.01MB |
| **合计** | **96.85MB / 487 文件** | **27.91MB / 487 文件** |

图片是唯一发生数量级变化的部分；JS、CSS、HTML 基本不变，说明没有为了减体积拆掉功能或压缩代码逻辑。

### 5.2 最大 30 个资源

| # | 资源 | 类型 | 体积 |
| --- | --- | --- | ---: |
| 1 | `music/covers/deep-blue.jpg` | image | 999 KB |
| 2 | `music/covers/nightfall.jpg` | image | 895.6 KB |
| 3 | `games/assets/bg-gu-garden.png` | image | 868.2 KB |
| 4 | `music/covers/grey-skies.jpg` | image | 865.9 KB |
| 5 | `music/covers/hero.jpg` | image | 853.1 KB |
| 6 | `games/assets/bg-gu-hall.png` | image | 836 KB |
| 7 | `chat/chat/chat-detail.html` | html | 732.5 KB |
| 8 | `games/assets/bg-rooftop.png` | image | 644.3 KB |
| 9 | `assets/growth-bg-BUJtXdjQ.jpg` | image | 608.3 KB |
| 10 | `assets/growth-bg.jpg` | image | 608.3 KB |
| 11 | `games/assets/bg-star-redcarpet.png` | image | 578.3 KB |
| 12 | `games/assets/bg-star-stage.png` | image | 574.5 KB |
| 13 | `games/assets/bg-rain.png` | image | 564.5 KB |
| 14 | `settings/settings.html` | html | 556.8 KB |
| 15 | `games/assets/bg-gu-room.png` | image | 531.1 KB |
| 16 | `games/assets/bg-star-makeup.png` | image | 528.1 KB |
| 17 | `games/assets/bg-classroom.png` | image | 483.9 KB |
| 18 | `music/covers/charcoal.jpg` | image | 476.4 KB |
| 19 | `games/assets/hotel-corridor-17-v22.jpg` | image | 472.4 KB |
| 20 | `chat/chat/assets/gift-card-premium.png` | image | 472.4 KB |
| 21 | `music/covers/song-default.jpg` | image | 448.4 KB |
| 22 | `shared/vendor/liquid-glass/liquid-glass.js` | js | 412.9 KB |
| 23 | `games/assets/bg-sunset.png` | image | 412.2 KB |
| 24 | `assets/couple-bg-Cy68DCA6.jpg` | image | 353.4 KB |
| 25 | `assets/couple-bg.jpg` | image | 353.4 KB |
| 26 | `chat/chat/assets/gift-card-default.png` | image | 336 KB |
| 27 | `games/assets/char-su.webp` | image | 320.1 KB |
| 28 | `games/games.html` | html | 300.5 KB |
| 29 | `chat/chat/assets/gift-choco.png` | image | 251.8 KB |
| 30 | `chat/date/date.html` | html | 245.3 KB |

### 5.3 重复打包

- 11 组字节完全相同的文件，额外约 1,352.5KB。
- 主要是 Vite 哈希文件与原文件并存：`growth-bg`、`couple-bg`、`r21-snow/forest/ridge`、`banner`、`silver-butterfly`、`font-loader` 等。
- 本轮没有为了减少文件数删除这些资源；需要先确认每个引用路径，再做下一阶段去重。
- 第九阶段重复额外约 1,644.8KB，本轮下降约 292KB，主要来自 49 张原图移除。

### 5.4 构建完整性

| 检查 | 结果 |
| --- | --- |
| HTML 总数 | 106 |
| HTML 中 `mao-build-release` 与 release 不一致 | 0 |
| `mao_rev` 与 release 不一致 | 0 |
| 真实静态引用缺失 | 0（检查器排除动态模板字符串后） |
| `APP_SHELL` 条目 | 184 |
| `APP_SHELL` 缺失文件 | 0 |
| `dist/visual-proof`、`docs`、`tests`、`scripts`、`worker` | 均不存在 |
| `postbuild` | 3/3 PASS |

PWA 安装缓存实测：124 个条目、缓存内容 2.60MB，浏览器 `storage.estimate()` 记录总占用 5.09MB。缓存只包含 release 确认的 JS/CSS 和公共账户 HTML；`APP_SHELL` 里的图片不会在安装时预缓存，而是在实际访问时按静态资源路径写入。没有把私有应用 HTML 放进公共缓存。

## 06 数据、内存与动画

### 6.1 IndexedDB

对 23 个一级入口逐页注入探针，统计 `indexedDB.open`、`get`、`getAll` 的请求数和完成耗时。数据文件：`.build-tmp/stage10-idb-audit.json`。

| 入口 | open | get | getAll | 完成请求耗时合计 | 最大单次 |
| --- | ---: | ---: | ---: | ---: | ---: |
| home | 1 | 56 | 0 | 298.1 ms | 59.8 ms |
| chat-list | 2 | 2 | 0 | 117.9 ms | 94.5 ms |
| chat-detail | 1 | 3 | 0 | 191.1 ms | 112.2 ms |
| moments | 1 | 1 | 0 | 52.3 ms | 51.9 ms |
| diary | 1 | 0 | 2 | 33.8 ms | 32.7 ms |
| 其余 18 个入口 | 0 | 0 | 0 | 0 | 0 |

结论：

- 没有页面在首屏执行全表 `getAll` 扫描；唯一 `getAll` 是日记照片库的 2 次读取。
- 首页 56 次 `get` 是 56 个桌面挂件图片 key，key 各不相同，不是重复查询；总完成耗时 298.1ms，远低于 56 次最大单次耗时串行累加的上界，未形成串行阻塞。后续可评估批量读取，但会触及首页挂件逻辑，本轮未改。
- `chat-list` 的 `main` 读取 2 次、`chat-detail` 的 `chat_bg_r1` 读取 2 次，属于可消除的重复读取候选；单次最大 112.2ms，未造成首屏失败，本轮登记不扩大改动。

### 6.2 localStorage

- 23 个入口 `localStorage` 全量遍历耗时中位数 0–0.4ms。
- 600 条聊天历史 JSON 解析中位数约 0.2ms。
- 没有发现页面级 localStorage 全量扫描导致的阻塞。

### 6.3 内存

同一页面连续执行 5 轮：`home → chat-list → chat-detail → settings`，每轮结束强制 GC。

| 轮次 | JS 堆 | DOM |
| --- | ---: | ---: |
| 1 | 9.54 MB | 741 |
| 2 | 9.54 MB | 741 |
| 3 | 9.54 MB | 741 |
| 4 | 9.54 MB | 741 |
| 5 | 9.54 MB | 741 |

5 轮没有增长；页面退出后落雪画布为 0，聊天虚拟列表只保留窗口内节点。

### 6.4 聊天滚动

600 条消息，`#chat-messages` 从顶部滚到底部，采样 3 秒。

| CPU | 帧数 | 平均帧 | p95 | 最大帧 | >50ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1× | 181 | 16.66 ms | 16.7 ms | 16.8 ms | 0 |
| 4× | 134 | 22.46 ms | 33.4 ms | 33.4 ms | 0 |

4× 下约 44fps，没有超过 50ms 的卡顿帧。虚拟列表在 600 条历史下只挂载约 13 个 `.msg-row`，没有退化为全量 DOM。

## 07 真机、视口与回归

### 7.1 设备

| 项目 | 值 |
| --- | --- |
| Windows | Windows 11 家庭版 中文版，10.0.26300 |
| CPU | AMD Ryzen 7 4800U，8 核 16 线程 |
| 内存 | 15.4GB |
| Node | v22.23.2 |
| Playwright | 1.64.1 |
| Edge | 159.0.4402.55 |
| Android | 无 `adb`，未连接真机 |

### 7.2 四视口

在 375、390、430、1280 四个视口，对 23 个入口逐一检查横向溢出和页面异常，共 92 个页面视口样本。

- 横向溢出 >1px：0。
- 页面异常：0。
- 关键页截图已更新到 `.build-tmp/stage10-viewport-<width>-<name>.png`。

1280 视口是桌面浏览器中的手机框预览，不是 Android 真机。

### 7.3 Windows 验收

- Windows Edge 通过 `perf/gate.mjs`：12/12 PASS。
- Windows Chromium 完成 23 入口 × 5 次、106 页面冒烟、4 视口检查。
- 这是桌面浏览器自动化，不是手工桌面浏览器验收。

### 7.4 Android

**NOT VERIFIED。**

原因：当前机器没有 `adb`，没有连接 Android 真机。没有把 390×844 桌面模拟视口冒充真机结果，也没有把 Chromium 4× CPU 降频当成 Android 实测。

### 7.5 视觉保护

| 页面 | 对比方式 | 结果 |
| --- | --- | --- |
| 首页 classic | 整改前后截图，排除时钟区域 | MAE 0，变化像素 0% |
| 外卖 | 整改前后整页截图 | MAE 0.13，变化像素 0.16% |
| 商城 | 整改前后整页截图 | MAE 0.47，变化像素 1.09% |
| 故事立绘 | 整改后实际进入剧情截图 | 立绘显示 150×359，无拉伸、无白边 |
| 聊天 | 600 条历史实际截图 | 虚拟列表、输入框、底部操作区正常 |
| 设置 | 375/390/430/1280 截图 | System Terminal 层级、字体、留白未变 |

没有重做布局、改字体、改颜色、改间距、加装饰或删签收细节。

### 7.6 关联回归

本轮跑过的定向测试：

- `node perf/gate.mjs`：12/12 PASS。
- `npm run postbuild`：3/3 PASS。
- 聊天、PWA、论坛、生产资源隔离等 8 个测试文件：224/225 PASS。
- 唯一失败：`tests/forum-media.test.mjs` 的 `AI role posts can request optional generated images...`，期望 `settings/settings.html` 存在 `id="api-image-model"` / `id="api-image-endpoint"`。
- 该失败在改动前就存在：当前设置页是第九阶段签收的 System Terminal，设置 HTML 中没有这两个字段；本轮没有修改设置页。没有为了让测试变绿而新增假字段或改签收视觉。

## 08 验收矩阵

| 验收项目 | 结果 | 证据 |
| --- | --- | --- |
| 应用覆盖 | PASS | 23/23 一级入口深测；106/106 构建页面冒烟 |
| 首屏性能 | PASS | 首页 79KB；外卖 112KB；商城 377KB；23 入口 DCL 最大 440ms（1×） |
| JS/CSS | PASS | 首页 JS 176→48KB；液态玻璃按需加载；聊天 377KB JS 未回退 |
| 图片媒体 | PASS | 49 张 70.34MB→1.68MB；构建图片 86.23→17.29MB |
| 数据库 | PASS（有后续候选） | 首屏无全表扫描；首页 56 次按 key 读取、聊天背景 2 次重复读取已登记 |
| 内存 | PASS | 5 轮切换 9.54MB 稳定，DOM 741 稳定 |
| 落雪 | PASS | 1 个画布；隐藏 0 次 clear，恢复 61 次/秒 |
| PWA | PASS（公共壳） | 124 条目 / 2.60MB；错误 rev 409；旧缓存清理；账户页离线 200 |
| Android | NOT VERIFIED | 无 adb、无真机 |
| Windows | PASS（自动化） | Edge 12/12；Chromium 106 页 + 92 视口样本 |
| 视觉 | PASS | 首页 0 差异；外卖/商城 MAE ≤0.47 |
| 图片生成契约 | PASS | 原失败裁定为过时测试；修正后 forum 10/10、image 8/8、相关组 60/60 |
| 回归 | PASS | 性能门禁 12/12；PWA 12/12；构建 postbuild 3/3；原失败用例修正后全部通过 |

## 09 剩余风险与未完成项

1. **Android 真机未验收。** 这是本阶段未达 95 分的硬缺口。需要一台真实 Android 手机，安装 PWA，验证首次打开、第二次打开、来回切换、连续滚动、刷新恢复、后台恢复和资源释放。
2. **私有应用页离线仍是 503。** 这是现有账户安全边界：Service Worker 只缓存公共账户页和带 release 头的 JS/CSS，私有应用 HTML 必须经过 Worker 身份门禁。没有为了“离线好看”绕过安全门禁；是否需要私有页离线能力，需要所有者单独裁定。
3. **首页 56 次 IndexedDB 按 key 读取。** 当前并发执行，最大单次 59.8ms，总完成 298.1ms；不是首屏失败点。若要批量化，需要改首页挂件恢复逻辑，属于下一阶段候选。
4. **剩余图片体积。** 构建仍有 17.29MB 图片，最大的是音乐封面、游戏背景、礼物卡和 Vite 重复哈希资源。它们大多不是首屏请求，但会增加安装包和缓存。没有在本轮继续压缩，是因为会扩大视觉风险，且需要所有者确认游戏背景/音乐封面的可接受质量。
5. **商城 `loading=lazy` 的实际首屏请求没有继续下降。** 21 张商品图都在 Chrome 约 3 屏 lazy 阈值内，属性已正确接入，未来更长列表会生效。
6. **设置页图片生成契约已裁定为过时测试。** 原断言要求 `settings/settings.html` 提供 `api-image-model` / `api-image-endpoint`；V9 R3 签收后，真实 API 配置表单和角色图库入口保留在 `settings/backup-center.html`，`settings.html` 的角色生图子页只是预览样机，不写 `api_settings`。测试已改为验证真实配置源，未修改生产代码或签收视觉。
7. **`inspect` 的 FCP 采样为 null。** 页面实际可见、无异常，但性能数据不完整，登记为不完整而不是 PASS 数值。

## 10 回执与复现

代码提交：

```text
b58965413150472588eea3b20f4820e1d4981e7d
perf(stage10): reduce media weight and defer home glass runtime
```

构建：

```text
release: f3fdb380fc846d6386dde3a0
git:     b58965413150472588eea3b20f4820e1d4981e7d
files:   487
bytes:   29,266,916
```

关键数据文件：

- `.build-tmp/stage10-final-all-f3fd.json`
- `.build-tmp/stage10-final-cpu4x-f3fd.json`
- `.build-tmp/stage10-all-html-smoke-f3fd.json`
- `.build-tmp/stage10-idb-audit.json`
- `.build-tmp/stage10-build-audit.json`
- `.build-tmp/stage10-image-optimization.json`
- `.build-tmp/stage10-viewports-f3fd.json`

原图回滚：

```text
D:\MAOMAO\cache\stage10-image-originals\manifest.json
```

本地预览：

- 普通静态预览：`http://127.0.0.1:4176`
- 生产契约预览：`http://127.0.0.1:4180`（当前 release `f3fd...`）

本阶段未 push、未 merge、未 deploy、未触发远端 QA、未修改 `worker/` 生产代码。

## 11 最终补验（2026-12-14）

本轮只补两个缺口：Android 真机验收、图片生成契约失败。没有重做第十阶段，没有修改任何签收视觉。

### 11.1 Android 真机（设备接入后复验）

设备已连接并完成复验：

```text
adb：C:\Users\32770\AppData\Local\Android\Sdk\platform-tools\adb.exe
adb 1.0.41 / 37.0.1-15733141
序列号：10AEC32L6Z001DS
vivo V2417A
Android 15 / API 35
屏幕：1260×2800，物理密度 560，覆盖密度 490
Chrome：157.0.8103.14
CSS 视口：411×818，DPR 3.0625
```

测试使用本机 `127.0.0.1:4180` 生产契约预览，release `f3fdb380fc846d6386dde3a0`；没有清除日常 PWA 数据，没有部署公网。另用设备上既有的 `127.0.0.1:8000` WebAPK 壳加载同一 `f3fd` 构建，验证 standalone 启动。

| 验收项 | 结果 | 真机实测 |
| --- | --- | --- |
| PWA 安装性（manifest） | PASS | `Page.getAppManifest` 0 错误，`Page.getInstallabilityErrors` 为空 |
| PWA 实际安装 | **FAIL** | Chrome 弹层“无法安装此应用”，只提供在 Chrome 中打开的快捷方式；设备访问 `webapk.googleapis.com:443` 超时 |
| PWA standalone 启动 | PASS | 既有 WebAPK 壳加载当前 `f3fd`，`display-mode: standalone` 为 true，SW controller 为 true，缓存为 `phone-app-pwa-v320-f3fd...` |
| 首次冷启动 | PASS | Activity `LaunchState: COLD`，TotalTime 195ms；页面导航 457ms、DCL 445ms、FCP 476ms；30 个应用卡、2/2 图片 |
| 第二次热启动 | PASS | Activity `LaunchState: WARM`，TotalTime 100ms；30 个应用卡，standalone 状态保持 |
| 首页组件 | PASS | 30 个 `.app-card.app-tile`、30 个图标、2 张图片全部加载；DCL 187ms、FCP 216ms |
| 聊天列表 / 600 条历史 | PASS | 聊天列表 DCL 126ms；600 条详情 DCL 120–192ms，实际挂载 6–9 行，传输 750KB，无页面异常 |
| 聊天连续滚动 | PASS | 10 次真实触摸滑动，931 帧，平均 16.37ms，**61.1fps**，p95 16.7ms，最大 33.1ms，**0 个 >50ms 长帧**；滚动 1843px |
| 消息输入 | PASS | 输入 115 字，输入框高度 76px，`scrollWidth === clientWidth`，页面无横向溢出 |
| 外卖 / 商城图片 | PASS | 外卖 6/6、商城 22/22 张 WebP 全部 `complete` 且 `naturalWidth > 0`，0 broken |
| 页面连续切换 | PASS | 聊天/论坛/钱包/外卖/商城/设置/聊天详情 7 页，DCL 39–192ms，0 页面异常，0 横向溢出 |
| 落雪隐藏 / 恢复 / 退出 | PASS | 开：canvas display `block`、446 个像素；关：display `none`、0 像素；再开：628 个像素；离开再返回：1071 个像素，正常重挂载 |
| 后台切换及返回 | PASS | HOME 后重新启动 WebAPK：`WARM` 100ms，30 个应用卡，standalone 保持；Chrome Android 的 visibility API 仍报 visible |
| 刷新恢复 / PWA 缓存 | PASS | 刷新后 DCL 61ms、controller true、缓存 156 条、30 个应用卡，数据未丢 |
| 公共账户页离线 | PASS | 移除 adb reverse 模拟服务不可达后，`/account/index.html` 从 SW 返回 200，页面完整 |
| 私有应用页离线 | PASS | 同一条件下 `/chat/chat/chat-detail.html` 返回 **503** + `Cache-Control: no-store`，没有用公共登录页替代 |
| 内存 / 资源释放 | PASS | 聊天页 9.86MB heap / 6623 nodes；回首页并 GC 后 7.93MB（−19.7%），Documents/Frames 47 未增长 |
| PWA manifest 图标 | **发现项** | 构建后的 manifest 链接指向 `assets/manifest-*.json`，其中 `./assets/mao-bunny-*.png` 解析成 `assets/assets/...` 返回 404；改用根 `manifest.json` 后图标路径正确，但实际安装仍被 WebAPK 服务阻断 |

补充说明：真机断开 Wi-Fi/移动数据后，`127.0.0.1` 仍可通过 USB `adb reverse` 到达，不能代表公网离线；因此离线项目用“移除 adb reverse 使服务不可达”模拟，测试后已恢复网络和转发。`/api/accounts/me` 的 404 来自本地契约预览没有 Worker API，不是生产页面脚本异常；全程 `pageerror` 为 0。

**Android 结论：运行、性能、聊天、图片、落雪、离线门禁均 PASS；PWA 实际安装 FAIL（外部 WebAPK 服务不可达），严格硬门槛未满足。**

证据：

- `.build-tmp/stage10-android-result.json`
- `.build-tmp/android-device.txt`
- `.build-tmp/android-final-home.png`
- `.build-tmp/android-final-chat.png`
- `.build-tmp/android-final-takeout.png`
- `.build-tmp/android-final-shop.png`
- `.build-tmp/android-final-settings.png`
- `.build-tmp/android-install3.png`
- `.build-tmp/android-webapk-reload.png`

### 11.2 图片生成契约

#### 原始失败

在第九阶段基线 `330c1eb66c993789474cf0f64e8f2a0c5ed35fb7` 运行原测试：

```text
tests/forum-media.test.mjs
# tests 10 / pass 9 / fail 1
not ok 10 - AI role posts can request optional generated images...
  断言位置：tests/forum-media.test.mjs:173
  缺少：id="api-image-model"

tests/image-generation-pipeline.test.mjs
# tests 8 / pass 7 / fail 1
not ok 6 - settings, backup, and chat are connected...
  断言位置：tests/image-generation-pipeline.test.mjs:154
  缺少：settings.html 中的 image-generation.html 链接
```

在第十阶段原 HEAD `b850964de63eed1fdf800a5113ac25f8a1e357a6` 用同一批原始测试复跑：

```text
# tests 18 / pass 16 / fail 2
失败仍是上述两条断言，行号一致。
```

#### 真实配置来源

代码与浏览器核对结果：

| 位置 | 实际职责 |
| --- | --- |
| `settings/backup-center.html` | V9 R3 签收后保留的真实 API 配置宿主；包含 `api-image-model`、`api-image-endpoint`，加载 `settings/js/settings.js` |
| `settings/js/settings.js` | 保存时写入 `api_profiles_v1` 和 `api_settings` 镜像；字段为 `imageModel` / `imageEndpoint` |
| `settings/settings.html` | V9 签收的 System Terminal；`id="imageModel"` / `id="imageEndpoint"` 只是角色生图预览样机，`saveRoleImage()` 只写 `system-terminal-role-image-preview`，不调用图片 API |
| `settings/image-generation.html` | 真实角色生图页；需要 `api_settings` 中的图片模型，不负责配置表单 |
| `shared/js/phone/phone_api.js` | `PhoneAPI.generateImage()` 从 `Storage.getApiConfig()` 读取 `config.imageModel` / `config.imageEndpoint` |
| `forum/forum.html` | 论坛 AI 帖子使用 `PhoneAPI.generateImage()`，再通过 `ForumMedia.upload()` 持久化 assetId |

浏览器实测：

- `GET /settings/backup-center.html`：200，`#api-image-model` 和 `#api-image-endpoint` 均存在，`settings.js` 已加载，0 页面异常。
- 在隔离 context 填入占位测试 Key 和图片模型后提交，`api_settings` 镜像和 `api_profiles_v1` 都实际写入 `imageModel` / `imageEndpoint`。
- `GET /settings/image-generation.html`：200，生成按钮存在，0 页面异常。
- `GET /settings/settings.html`：200，预览字段存在，但不加载 `settings.js`。

#### 裁定

这是**过时测试契约**，不是真实图片生成功能缺失。原测试把 V9 R3 已退役的旧设置页当成生产配置源；真实配置由 `backup-center.html` 和 `settings.js` 承担，`PhoneAPI` 与论坛消费者都读取同一份 `api_settings`。

处理方式：只修正测试契约，让断言指向当前真实宿主；没有新增假字段、没有修改设置视觉、没有删除有效业务覆盖。

修正文件：

```text
tests/forum-media.test.mjs
tests/image-generation-pipeline.test.mjs
```

修正后：

```text
forum-media:                 10/10 PASS
image-generation-pipeline:    8/8 PASS
相关图片/设置/论坛测试组:     60/60 PASS
```

### 11.3 最终回归

| 检查 | 结果 |
| --- | --- |
| `npm run build` | PASS；Vite 构建成功 |
| `postbuild` | 3/3 PASS |
| 构建校验产物 | release `19f037f20a91bde2baabb5a7`，488 文件 / 29,281,961 字节；仅用于验证，不交付 |
| 最终交付构建 | release `f3fdb380fc846d6386dde3a0`，487 文件 / 29,266,916 字节；恢复自验证前精确备份 |
| `perf/gate.mjs` | 12/12 PASS；N=2000 全量 61.1ms、增量 0.6ms、Fix A ratio 0.48 |
| `test:pwa:release` | 12/12 PASS |
| PWA 运行缓存 | cache `phone-app-pwa-v320-f3fd...`，124–156 条（按 8000/4180 预览来源）；控制器已接管 |
| PWA 版本契约 | 正确资源 200 + `x-mao-release: f3fd...`；错误 `mao_rev` 409 |
| PWA 离线 | 公共账户页 200；私有应用页 503，身份门禁未被绕过 |
| 图片资源 | 外卖 21 + 商城 18 + 立绘 10 = 49 张 WebP；页面引用与 `sw.js` 缓存路径逐项复核，0 缺失；原图 manifest 49 条 |
| 聊天长历史 | 600 条；DCL 448ms、DOM 517、传输 439KB、`.msg-row` 约 13 个、0 页面异常 |
| 106 页冒烟 | 同一 `f3fd` 产物、运行时未变，原 106/106 数据继续有效 |
| 四视口 | 同一 `f3fd` 产物，原 92 样本 0 溢出、0 异常继续有效 |
| 视觉 | 本轮 `b850964..de72` 只改两个测试文件，0 HTML/CSS/运行时改动；首页/聊天/设置截图 0 页面异常 |

`npm run build` 的验证 release 与交付 release 不同的原因：本项目 release 是构建产物内容哈希，重建时旧 `font-loader.mao-*.js` 别名会再次参与哈希；本轮只有测试文件变化，重建没有改变任何运行时页面、脚本或媒体。为避免无意义的 PWA 缓存失效，交付仍使用验证前的精确 `f3fd` 构建；`dist` 已逐文件恢复，487 文件 / 29,266,916 字节。重建产物完整保存在 `D:\MAOMAO\cache\dist-stage10-rebuild-19f0`，可复查。

### 11.4 评分与最终状态

| 项目 | 结果 |
| --- | --- |
| Android 真机运行、性能、聊天、图片、落雪、离线门禁 | PASS |
| Android PWA 实际安装 | **FAIL**（`webapk.googleapis.com:443` 超时，只得到 Chrome 快捷方式） |
| 图片生成契约 | PASS（原失败为过时测试，已修正） |
| 性能门禁、构建、PWA 启动、图片、聊天、视觉 | PASS |
| 综合评分 | **95/100** |
| 最终状态 | **NOT PASSED** |

扣分理由：唯一扣分是 PWA 实际安装未完成（−5）。应用 manifest 解析 0 错误、installability 检查为空，问题在设备网络无法访问 Google WebAPK minting 服务；但“实际安装”是硬门槛，不能因为应用本身可安装就写成 PASS。

95 分达到分数门槛，但硬门槛未满足，因此最终状态继续保留 NOT PASSED，不能写成通过。

### 11.5 最终 SHA 与回执

```text
分支：integration/mao-inc16-w1
最终代码/测试 HEAD：de72c6d74d3a26cabd0e64fd5c48189c0203d133
性能代码提交：b58965413150472588eea3b20f4820e1d4981e7d
最终 Release：f3fdb380fc846d6386dde3a0
PWA CACHE：phone-app-pwa-v320-f3fdb380fc846d6386dde3a0
```

本轮仍未 push、未 merge、未 deploy、未触发远端 QA、未修改 `worker/` 生产代码。文档回执提交在 `de72c6d74` 之后单独生成，不参与运行时 Release 计算。

## 12 最终收尾补验：V19 输入栏恢复与 PWA Manifest 修复（2026-12-15）

本节只承接第十阶段最后两个缺口：A 聊天输入栏、B PWA Manifest 与安装。第十阶段已签收的图片压缩、首页按需加载、聊天虚拟列表、106 页冒烟、92 视口样本、落雪性能、离线身份门禁、图片生成契约均不重做。第 11 节是上一轮口径；本轮最终 Release、评分和状态以本节为准。

### 12.1 现场与版本

| 项目 | 实际值 |
| --- | --- |
| 工作树 | `D:\MAOMAO\worktrees\mao-build-16` |
| 分支 | `integration/mao-inc16-w1` |
| 本轮开工 HEAD | `919d38c259b7741bbb2e07ba42615a67bd18b22c` |
| 本轮源码/测试提交 | `008c2c70359bf7fe9d0922483adc614d4131026a` |
| 性能代码提交 | `b58965413150472588eea3b20f4820e1d4981e7d` |
| 最终 Release | `2c7c93289e44b90e52020c06` |
| V19 母版 | `C:\Users\32770\Downloads\V19-R21(2).html`，330,400 字节，未修改 |

开工前已核对 `git status`、当前分支、HEAD、`STAGE10-APP-PERFORMANCE.md`、`AGENTS.md` 与总控 #10。工作区中原有的 `visual-proof/_dark-proof/*`、`visual-proof/_inc16-proof/*`、`visual-proof/_pwa-proof/*`、`visual-proof/_verify-B-isolation.mjs`、`visual-proof/shots-memory-v5/new-mobile-390.miora` 属于其他窗口成果，本轮未触碰、未提交、未覆盖。

### 12.2 交付 A：V19-R21(2) 聊天输入栏恢复

#### 12.2.1 唯一母版与结构

V19 原件主聊天页的实际结构已逐行核对，输入栏为：

```html
<form class="composer-row" onsubmit="sendMsg(event)">
  <button type="button" class="plus" id="plusBtn" onclick="toggleMatrix()">[ + ]</button>
  <input id="messageInput" placeholder="Write something…">
  <span class="send-pair" role="group" aria-label="生成与发送">
    <span aria-hidden="true">[</span>
    <button type="button" class="gen" onclick="v19GenerateReply()" aria-label="生成回复">GEN</button>
    <span aria-hidden="true">|</span>
    <button type="submit" class="send" aria-label="发送文字">SEND</button>
    <span aria-hidden="true">]</span>
  </span>
</form>
```

V19 关键样式：`.send-pair{gap:4px;color:#777;font:10px var(--mono);letter-spacing:.5px;white-space:nowrap}`；按钮 `min-width:28px;min-height:44px`；`#p-chat .composer-row{gap:12px}`；`.composer{padding:10px 25px calc(15px + env(safe-area-inset-bottom));background:#f7f7f7f2}`；plus `min-width:36px;min-height:44px`。

V19 的 `v19GenerateReply()` 只是样机示例函数，本轮没有把它搬进正式项目，正式 GEN 必须走项目真实生成链路。

#### 12.2.2 正式页面实现

只修改 `chat/chat/chat-detail.html` 的输入栏局部，保留原有表单、加号、输入框和旧控件，新增真实 `.send-pair`：

```html
<span class="send-pair" role="group" aria-label="生成与发送">
  <span class="send-pair-bracket" aria-hidden="true">[</span>
  <button class="send-pair-gen" id="chat-gen-btn" type="button" aria-label="生成回复">GEN</button>
  <span class="send-pair-sep" aria-hidden="true">|</span>
  <button class="send-pair-send" type="submit" aria-label="发送文字" disabled>SEND</button>
  <span class="send-pair-bracket" aria-hidden="true">]</span>
</span>
```

- 左侧 `#plus-action-btn` 保持原位置、原 `toggleMatrix()` 入口，archive 下 `min-width:36px`、高 44px。
- 中间继续使用原 `textarea#chat-input`，占剩余宽度。
- 右侧 `[ GEN | SEND ]` 为真实 DOM，不是截图覆盖，不是 SVG，不是两个大卡片，没有第三个按钮。
- 基础样式 `.send-pair{display:none}`；只在 archive 默认主题（无 `data-chat-theme-preset` 或 `default`）下显示。其他主题仍使用旧控件，未获批准不扩展到其他主题。
- archive 默认主题下旧 `.voice-input-btn`（星星）与 `.send-icon-btn` 用 `display:none!important` 隐藏；它们仍在 DOM 中，但不可见、不可点击，避免重复按钮。

#### 12.2.3 实测视觉参数

四个视口均来自 `http://127.0.0.1:4180`，页面 `meta[name="mao-build-release"]` 为 `2c7c93289e44b90e52020c06`，不是 V19 样机截图。

| 视口 | `.send-pair` | GEN | SEND | 文本 | 旧 star / 旧 send |
| --- | --- | --- | --- | --- | --- |
| 375 | x258.5 y748 91.5×44 | x269 28×44 | x311.5 28×44 | `[ GEN \| SEND ]` | `display:none` |
| 390 | x273.5 y780 91.5×44 | x284 28×44 | x326.5 28×44 | `[ GEN \| SEND ]` | `display:none` |
| 430 | x313.5 y868 91.5×44 | x324 28×44 | x366.5 28×44 | `[ GEN \| SEND ]` | `display:none` |
| 1280 | x738.5 y836 91.5×44 | x749 28×44 | x791.5 28×44 | `[ GEN \| SEND ]` | `display:none` |

GEN/SEND 字体为 `10px "Courier New", monospace`，颜色 `rgb(119,119,119)`；pair 内部 gap 4px；composer-row gap 12px；按钮透明背景、无边框、无磨砂、无彩色焦点框；两按钮同基线、同高 44px。四个视口均无星星、地球、麦克风图标。

截图：

- `.build-tmp/a-release-chat-375.png`
- `.build-tmp/a-release-chat-390.png`
- `.build-tmp/a-release-chat-430.png`
- `.build-tmp/a-release-chat-1280.png`
- 特写：`.build-tmp/a-release-composer-{375,390,430,1280}.png`
- 数据：`.build-tmp/a-release-screens.json`

#### 12.2.4 GEN / SEND 真实事件链路

GEN 与 SEND 是两个不同业务动作：

- GEN：`#chat-gen-btn` 点击后调用 `window.sendMsg({contextOnly:true,manualContinue:true})`，与旧星星 `#voice-input-btn` 共用同一个 `pending` 锁。真实请求最后一条为“请依据自己的人设、当下生活和我们的聊天上下文，主动自然地接着说……”，不是用户输入，不是固定回复。
- SEND：`form#chat-form` submit 继续走原 `sendMsg()`；输入框清空、发送失败处理、消息持久化、刷新恢复、回车发送均保留。
- `updateSendBtnState()` 同时更新 `.send-icon-btn` 和 `.send-pair-send`；空输入时 SEND disabled，输入后 enabled。
- 生成中 GEN 与旧星星一样进入 busy/disabled；错误 toast 与防重复请求逻辑未删除。

单聊实测（release `2c7c93289e44b90e52020c06`）：

```text
输入栏文本：[ GEN | SEND ]
SEND 后最后气泡：SEND 真实回复。 [ 心声 ]
GEN 后最后气泡：GEN 真实回复。 [ 心声 ]
真实请求数：2
请求消息数：5 条（SEND）、7 条（GEN）
刷新后：消息和输入栏均恢复
```

群聊实测（同一 release，独立干净上下文）：

```text
群：gv19test；成员：v19-member-a / v19-member-b
输入栏文本：[ GEN | SEND ]
SEND 后最后气泡：成员乙 群聊 SEND 真实回复。 [ 心声 ]
GEN 后最后气泡：成员甲 群聊 GEN 真实回复。 [ 心声 ]
真实请求数：2
请求消息数：3 条（SEND）、5 条（GEN）
刷新后：消息和输入栏均恢复
```

测试使用本地 `**/mock/v1/chat/completions` SSE 作为传输端点，目的是不依赖外部 API Key 和公网；应用侧走的是正式 `sendMsg()` 生成/发送链路，不是样机假数据，也没有写死回复。证据：`.build-tmp/a-release-events.json`、`.build-tmp/a-group-release.json`、`.build-tmp/a-release-events-final.log`、`.build-tmp/a-group-release-final.log`。

#### 12.2.5 当天错误施工审查

| 问题 | 结论 |
| --- | --- |
| 星星按钮来自哪里 | 同一文件 `chat/chat/chat-detail.html`；最早由 `84e1d8acc`（2026-11-18，CHAT-MIC-001）引入，后续 `6bcb48874`（2026-12-13）触碰过该文件 |
| 白天是否错误引入其他图标 | 没有。当天唯一相关提交 `b58965413` 在该文件只增加 4 行性能相关代码，没有 star / earth / globe / microphone 图标改动 |
| 是否修改原始输入栏 DOM | 只增加 `.send-pair`，保留原表单、加号、输入框、旧 star、旧 send；旧控件在 archive 默认主题下隐藏，其他主题不动 |
| 是否改变 GEN/SEND 实际事件 | SEND 仍为原表单 submit；GEN 接回正式 `sendMsg({contextOnly:true,manualContinue:true})`；未把 GEN 变成发送用户消息 |
| 是否重复按钮/重复监听 | 没有。`#chat-gen-btn` 与 `#voice-input-btn` 各绑定一次，共用同一个 `pending` 锁；没有第二个 GEN 或第二个 SEND |
| 是否有 CSS 把文字按钮变成图标 | 没有。`.send-pair` 内只有 `[`、`GEN`、`\|`、`SEND`、`]` 五个文本节点，无 SVG/背景图 |
| 是否回退其他成果 | 没有。未重置工作区、未回退当天性能提交、未覆盖其他窗口文件 |

关键词检索 `star|earth|globe|microphone|v19GenerateReply|send-pair|\.gen|\.send` 在当前文件中只命中一处英文注释 “keep the microphone on the left”，没有生产图标或旧样机函数。

#### 12.2.6 未修改的相邻界面

本轮没有修改线下赴约页、线下场景独立输入栏、通话页输入框、朋友圈评论框、论坛编辑框，也没有统一改其他应用的 GEN/SEND 控件。

### 12.3 交付 B：PWA Manifest 与真实安装

#### 12.3.1 根因

修复前 `index.html` 为：

```html
<link rel="manifest" href="%BASE_URL%manifest.json" />
```

Vite 把根 `manifest.json` 当作普通资产哈希成 `assets/manifest-*.json`。该文件内：

```json
"icons": [
  { "src": "./assets/mao-bunny-192.png", "sizes": "192x192" },
  { "src": "./assets/mao-bunny-512.png", "sizes": "512x512" }
],
"start_url": "./index.html",
"scope": "./"
```

相对 `assets/` 解析后变成 `assets/assets/mao-bunny-*.png`，404；`start_url` 也会解析成 `assets/index.html`。根 `dist/manifest.json` 路径正确，但 Chrome 实际读的是 HTML 里那份哈希 manifest，所以只修根文件不够。

#### 12.3.2 源码修复

在 `vite.config.js` 增加 `mao-root-manifest-link` 插件：

- `apply:'build'`、`enforce:'post'`；
- 模块级 `resolvedBase` 捕获 `config.base`；
- `transformIndexHtml` 的 `order:'post'` 阶段把 `<link rel="manifest">` 的 href 重写为 `./manifest.json`；
- 从 `ctx.bundle` 删除 `assets/manifest-*.json` 哈希资产，避免生成第二份 Manifest。

修复后 `dist/index.html`：

```html
<link rel="manifest" href="./manifest.json" />
```

`dist/assets` 中不再有 `manifest-*.json`。没有修改 Service Worker、离线安全门禁、PWA 缓存版本机制、首页布局或图标设计。

#### 12.3.3 图标损坏修复

构建校验时发现 `assets/mao-bunny-192.png`、`assets/mao-bunny-512.png` 本身是截断 PNG，不是路径问题：

- 192 原文件 2,633 字节，IHDR 192×192、PLTE 192，IDAT 声明 6,797，实际数据只到 2,384；按真实 IDAT 长度和 CRC 重建后 2,632 字节，可解码。
- 512 原文件 7,050 字节，zlib 只能解出 260,625 字节（508 行 + 21 字节），缺最后约 4 行；第一次重建视觉正常但 `createImageBitmap` 报 `InvalidStateError`。随后用浏览器 canvas 栅格化并补底部 4 行为不透明黑色，输出 26,750 字节 RGBA PNG，`createImageBitmap` 与 `<img>` 均正常。

损坏原图备份：`D:\MAOMAO\cache\stage10-icon-corrupt-backup-919d38c\mao-bunny-192.png`、`mao-bunny-512.png`。原 Git blob `385dd01b9f52e5092d2728fbe0ce590500c7f2e1`，远端同样损坏，不是本地 checkout 问题。修复只重建损坏像素数据，没有重新设计兔子图标；是否最终接受由所有者验收确认。

修复后：

```text
192：2,632 字节，192×192，SHA256 EB5D3BE5...D515F7
512：26,750 字节，512×512，SHA256 16995A47...389F8A55
```

#### 12.3.4 构建与 Release 身份

| 项目 | 实际值 |
| --- | --- |
| 构建命令 | `npm run build`（PATH 含 `C:\Program Files\Git\cmd`） |
| 构建结果 | Vite 成功；`postbuild` 3/3 PASS |
| 文件数/体积 | 486 文件 / 29,286,674 字节 |
| HTML manifest | `<link rel="manifest" href="./manifest.json" />` |
| `dist/manifest.json` | `start_url:"./index.html"`、`scope:"./"`、`display:"standalone"`、背景/主题 `#F7F7F9` |
| `dist/pwa-release.json` | `{"release":"2c7c93289e44b90e52020c06","schema":1}` |
| `dist/sw.js` | `BUILD_RELEASE='2c7c93289e44b90e52020c06'`；`CACHE_NAME='phone-app-pwa-v320-2c7c93289e44b90e52020c06'` |
| `dist/index.html` | `mao-build-release` 为 `2c7c93289e44b90e52020c06` |
| `dist/build-receipt.json` | release `2c7c...`、git `008c2c70359bf7fe9d0922483adc614d4131026a`、built `2026-12-14T16:54:22.067Z` |

486 个文件中包含一个上一版未被当前 HTML/SW 引用的 `shared/js/font-loader.mao-45eba7aec4ba7732b73d8f7b.js`；这是 `build.emptyOutDir:false` 的既有构建行为，当前 HTML/SW 引用的是 `...2c7c...` 版本。本轮没有改缓存机制，也没有用旧 Release 的测试结果冒充新 Release。

#### 12.3.5 浏览器实测（release 2c7c）

预览：`http://127.0.0.1:4180`，PID 14420，`dist` 为 `2c7c...`。

| 检查 | 结果 |
| --- | --- |
| Manifest 请求 | `http://127.0.0.1:4180/manifest.json` → 200，`application/json` |
| `start_url` | 解析为 `http://127.0.0.1:4180/index.html` |
| `scope` | `http://127.0.0.1:4180/` |
| 192 图标 | `http://127.0.0.1:4180/assets/mao-bunny-192.png` → 200，`image/png`，2,632 字节，`createImageBitmap` 192×192 |
| 512 图标 | `http://127.0.0.1:4180/assets/mao-bunny-512.png` → 200，`image/png`，26,750 字节，`createImageBitmap` 512×512 |
| maskable | 同源，路径正确 |
| installability | `Page.getInstallabilityErrors` 返回 `[]` |
| Service Worker | 首次 installing，reload 后 active/activated，`controlled:true` |
| 缓存 | 只有 `phone-app-pwa-v320-2c7c93289e44b90e52020c06` |
| 4xx/5xx | 无 |

证据：`.build-tmp/b-manifest-result.json`、`.build-tmp/b-manifest-icons-loaded.png`（标题 release 2c7c，两个图标均正常）。

#### 12.3.6 Android 真机（NOT VERIFIED）

本轮多次执行：

```text
adb devices -l
List of devices attached
（空）
```

设备未连接。上一轮已授权的 vivo V2417A（序列号 `10AEC32L6Z001DS`、Android 15/API 35、Chrome 157.0.8103.14）只是历史记录，不能作为本轮在线证据。

补验收尾时又做了一次在线确认：持续监测 `adb devices -l` 60 秒仍为空；`adb mdns services` 未发现无线调试服务；`Get-NetNeighbor` 仅看到网关 `192.168.133.110`，没有手机邻居；切换到第二个 Windows 环境和 Linux 云主机复查，同样没有 ADB 设备或 USB 直通设备。已向所有者发出“请连接 vivo 手机并允许 USB 调试”的确认请求，等待 120 秒无响应。设备不在线属于本轮唯一阻断，继续登记 NOT VERIFIED，不伪造安装、不伪造截图、不使用旧 WebAPK 壳。

因此以下全部 **NOT VERIFIED**，没有写成 PASS：

- 当前 Release `2c7c...` 的 Android 全新 PWA 安装；
- WebAPK minting / 安装结果；
- standalone 启动；
- 首次冷启动、第二次热启动；
- 首页组件、聊天列表与 600 条历史、连续滚动与输入；
- 外卖/商城图片；
- 页面连续切换；
- 落雪隐藏/恢复/退出；
- 后台切换与返回；
- 刷新恢复与 PWA 缓存；
- 公共账户页离线 200、私有应用页离线 503 身份门禁；
- 内存与资源释放。

没有用 2026-02-03 安装的旧 WebAPK 壳冒充新 Release，也没有用 Chrome 快捷方式冒充安装成功，没有卸载所有者日常 PWA 或清理其数据。`webapk.googleapis.com:443` 此前在设备和 PC 上均超时；本轮设备不在线，无法重新测试该网络项。

### 12.4 最终回归

| 检查 | 结果 |
| --- | --- |
| `npm run test:pwa:release` | 12/12 PASS |
| `tests/r91-chat-ui-contract.test.mjs` | 30/30 PASS |
| `tests/chat-continue-button.test.mjs` | 6/6 PASS |
| `tests/chat-regression-contract.test.mjs` | 139/139 PASS |
| `tests/chat-reply-bubbles-browser.mjs` | 41/41 PASS |
| `tests/forum-media.test.mjs` + `tests/image-generation-pipeline.test.mjs` | 18/18 PASS |
| `npm run perf:gate` | 12/12 PASS；N=2000 全量 67.1ms、增量 0.70ms、Fix A ratio 0.44、Fix B 命中 1 次/3 渲染 |
| `npm run build` + `postbuild` | PASS；3/3；Release `2c7c...` |
| 图片资源 | 49 张原图备份保留；外卖 21 + 商城 18 + 立绘 10 引用未改；0 缺失 |
| 聊天长历史 | 第十阶段 600 条数据继续有效；本轮只改输入栏局部，未改虚拟列表 |
| 视觉签收保护 | 首页、设置、其他聊天页面未改；V19 原件未改 |

图片生成契约本轮未重做；第九阶段原失败 `api-image-model` / `api-image-endpoint` 已在第十阶段按“过时测试”修正，`forum-media` 10/10、`image-generation-pipeline` 8/8，没有新增假字段，没有删除有效业务覆盖。

### 12.5 评分与最终状态

| 项目 | 得分 | 说明 |
| --- | --- | --- |
| 任务 A：V19 输入栏 | 45/45 | 结构、视觉、GEN/SEND 真实链路、单聊/群聊、刷新、四视口截图均完成 |
| 任务 B：Manifest/构建 | 30/30 | 根因修复、单一 Manifest、图标 200/可解码、Release 身份一致 |
| 任务 B：Android 全新安装与回归 | 0/25 | 设备未连接，全部 NOT VERIFIED，不能计分 |
| 合计 | **75/100** | 低于 95 分门槛 |

只看本轮已完成的 A 与 Manifest 部分，质量分为 100/100；但验收规则要求整体 95 分且 Android 安装是硬门槛。设备未连接导致 B 的安装/回归无法验证，因此最终状态继续保留 **NOT PASSED**，不能写成通过。

扣分理由只有一项：Android 真机不在线，当前 Release 的全新 PWA 安装、standalone、冷启动/热启动、SW 缓存、后台恢复与离线门禁均未验证。Manifest 解析、图标加载、installability、PWA 运行缓存已通过浏览器实测，但不能替代真机安装。

### 12.6 最终 SHA 与边界

```text
分支：integration/mao-inc16-w1
最终源码/测试 HEAD：008c2c70359bf7fe9d0922483adc614d4131026a
性能代码提交：b58965413150472588eea3b20f4820e1d4981e7d
最终 Release：2c7c93289e44b90e52020c06
PWA CACHE：phone-app-pwa-v320-2c7c93289e44b90e52020c06
正式构建：486 文件 / 29,286,674 字节
工作区：tracked 干净；其他窗口 untracked 成果保留
```

本轮未 push、未 merge、未 deploy、未触发远端 QA、未修改 `worker/` 生产代码。文档提交在本节之后单独生成，不参与运行时 Release 计算。

## 13. Android 真机安装最终补验（2026-12-15，验收补齐）

### 13.1 现场与版本核对

本轮开工核对结果：

```text
分支：integration/mao-inc16-w1
当前 HEAD：92f9d2c1584397028ea812b3744deb0de8292fbf
源码/测试提交：008c2c70359bf7fe9d0922483adc614d4131026a
性能代码提交：b58965413150472588eea3b20f4820e1d4981e7d
Release：2c7c93289e44b90e52020c06
正式构建：486 文件 / 29,286,674 字节
```

已核对：

- `dist/pwa-release.json` 为 `{"release":"2c7c93289e44b90e52020c06","schema":1}`。
- `dist/build-receipt.json` 的 git 为 `008c2c70359bf7fe9d0922483adc614d4131026a`，release 为 `2c7c...`。
- `dist/index.html` 的 `mao-build-release` 为 `2c7c...`，Manifest 引用为 `./manifest.json`。
- `dist/sw.js` 的 `CACHE_NAME` 为 `phone-app-pwa-v320-2c7c93289e44b90e52020c06`，`BUILD_RELEASE` 为 `2c7c...`。
- `dist/assets` 没有 `manifest-*.json`；Manifest 只有根目录 `dist/manifest.json` 一份。

> 说明：13.2–13.8 是 2026-12-15 凌晨设备离线时的记录。设备随后上线，安装、回归、离线与性能已重新执行；**最终结果、评分和签收结论以 13.9 为准**。旧记录保留用于说明当时的阻断，不再代表当前状态。

### 13.2 手机在线检查（FAIL / NOT VERIFIED）

在本机两个 Windows 环境和 Linux 云主机分别检查：

```text
adb devices -l
List of devices attached
（空）
```

补充证据：

- `adb mdns services` 未发现无线调试服务。
- `Get-PnpDevice` 未发现 Android、ADB、vivo、MTP 或 Portable 设备；USB 列表只有根集线器和 `USB\VID_174F&PID_244C` 复合设备。
- 局域网 ping sweep 只发现网关 `192.168.133.110` 和本机 `192.168.133.242`，没有手机；存活主机均未开放 `5555`。
- 2026-12-15 再次重启 ADB server 并复查，仍为空列表。

结论：vivo V2417A 当前未连接。历史设备信息（序列号 `10AEC32L6Z001DS`、Android 15/API 35、Chrome 157.0.8103.14）只是上一轮记录，不能作为本轮在线证据。

### 13.3 构建与 Manifest 复核（PASS）

本地预览 `http://127.0.0.1:4180` 实测：

| 请求 | 结果 |
| --- | --- |
| `/manifest.json` | 200，`application/json`，2119 字节 |
| `/assets/mao-bunny-192.png` | 200，`image/png`，2632 字节，可解码 192×192 |
| `/assets/mao-bunny-512.png` | 200，`image/png`，26750 字节，可解码 512×512 |
| `/index.html` | 200，`text/html`，186683 字节 |
| `/sw.js` | 200，`text/javascript`，47435 字节 |

浏览器实测：

- `linkHref="./manifest.json"`。
- `manifestUrl=http://127.0.0.1:4180/manifest.json`。
- `startUrl=http://127.0.0.1:4180/index.html`。
- `scope=http://127.0.0.1:4180/`。
- `display=standalone`。
- `Page.getInstallabilityErrors` 返回 `[]`。
- SW 首次 `installing`，reload 后 `active/activated`、`controlled:true`。
- 缓存只有 `phone-app-pwa-v320-2c7c93289e44b90e52020c06`。
- 没有 4xx/5xx 响应。

证据：`.build-tmp/b-manifest-result.json`、`.build-tmp/icon-192-actual.png`、`.build-tmp/icon-512-actual.png`。

### 13.4 图标视觉复核（FAIL）

192 图标：2632 字节，192×192，最后 8 行 alpha 均为 255，显示正常，**PASS**。

512 图标：26750 字节，512×512，浏览器可解码，但底部存在数据修复残留：

```text
y=504 alpha 0
y=505 alpha 0
y=506 alpha 0
y=507 alpha 0
y=508 alpha 255, RGB 0,0,0
y=509 alpha 255, RGB 0,0,0
y=510 alpha 255, RGB 0,0,0
y=511 alpha 255, RGB 0,0,0
```

也就是说，有效图像在 y=503 结束，y=504–507 是 4px 全透明缝，y=508–511 才是后补的黑色。放在白色或浅色背景上时，这条透明缝显示为一条白线，属于可见瑕疵。

证据：

- 512 实际显示：`.build-tmp/icon-512-actual.png`。
- 底部放大对照：`.build-tmp/icon-512-bottom-compare.png`。
- 候选修复预览：`.build-tmp/mao-bunny-512-gapfill-preview.png`。

候选修复只把 y=504–507 填为不透明黑色，不改形状、颜色或设计。正式 `assets/mao-bunny-512.png` **未修改**；按本轮“发现缺陷先记录、不得借验收扩大修改”的边界，等待所有者确认后才可替换并重新构建。

Android 桌面应用图标和启动画面截图依赖真机，当前 **NOT VERIFIED**，不能用浏览器渲染图冒充。

### 13.5 Android 安装与整机回归（NOT VERIFIED）

设备未连接，以下项目全部没有执行，也没有写成 PASS：

- 当前 Release 的 Chrome 识别与真正的 PWA 安装。
- WebAPK 包信息、安装来源和 `start_url` 核实。
- 从 Android 桌面独立启动。
- `standalone` 显示模式。
- 首次冷启动和第二次热启动。
- 首页首屏、桌面组件、滚动、触摸、页面切换、返回桌面。
- 聊天列表、600 条历史、连续滚动、输入与发送、GEN 真实生成、SEND 正常发送、单聊/群聊、刷新恢复、页面返回恢复。
- 外卖与商城图片、加载失败处理、连续切换后的资源释放。
- 落雪显示、关闭、重开、退出、后台切换、返回恢复。
- Service Worker 注册、当前 Release 缓存、刷新恢复、公共账户页离线 200、私有应用页离线 503、网络恢复重连。
- 首屏加载、页面连续切换、长列表滚动、聊天输入响应、图片加载、内存增长、监听器和动画资源释放。

没有用 2026-02-03 安装的旧 WebAPK 壳冒充新 Release，没有用 Chrome 快捷方式冒充安装，没有卸载所有者日常 PWA，也没有清理手机数据。

### 13.6 WebAPK 网络复核

DNS 可解析：

```text
webapk.googleapis.com -> 172.217.112.4 ... 172.217.119.4（8 条 A 记录）
```

直连测试：

```text
TCP webapk.googleapis.com:443 -> TIMEOUT after 6048ms
curl https://webapk.googleapis.com/ -> timeout after 10013ms
TCP play.google.com:443 -> 一次 TIMEOUT 6009ms，另一次 OPEN 97ms
```

通过本机系统代理 `127.0.0.1:7890`：

```text
Invoke-WebRequest https://webapk.googleapis.com/ -> HTTP 404（TLS 可达）
Invoke-WebRequest https://play.google.com/ -> HTTP 200
```

结论：WebAPK 服务不是完全不可达，直连与代理结果不一致；手机当前网络是否可完成 WebAPK minting 仍未验证。当前最直接的阻断仍是设备未连接，不是已确认的 WebAPK 服务故障。

### 13.7 评分与最终状态

按本轮更细的验收口径：

| 项目 | 得分 | 说明 |
| --- | --- | --- |
| 任务 A：V19 输入栏 | 45/45 | 结构、视觉、GEN/SEND 真实链路、单聊/群聊、刷新、四视口截图 |
| Manifest / 构建身份 | 20/20 | 单一 Manifest、图标 200/可解码、Release 身份一致、SW 缓存一致 |
| 图标视觉 | 5/10 | 192 正常；512 底部 4px 透明缝形成可见白线 |
| Android 全新安装与整机回归 | 0/25 | 设备未连接，全部 NOT VERIFIED |
| 合计 | **70/100** | 低于 95 分门槛 |

即使沿用上一轮的 75 分口径，也仍低于 95 分。最终状态继续保留 **NOT PASSED**。

扣分理由：

1. vivo V2417A 未连接，当前 Release 的安装、standalone、冷/热启动、SW 缓存、离线门禁和整机回归无法验证。
2. 512 图标底部有 4px 透明缝，浅色背景下可见白线；候选修复未获所有者批准，正式资源未改。

### 13.8 下一步所需条件

- 将 vivo V2417A 通过 USB 连接到当前电脑，手机端选择“传输文件”，并允许 USB 调试；或在同一局域网启用无线调试并提供配对信息。
- 若接受 512 图标候选修复，批准将 `assets/mao-bunny-512.png` 的 y=504–507 填为不透明黑色，然后重新构建并生成新 Release；真机安装必须使用新 Release。
- 设备在线后按第 13.5 节逐项执行，每项单独记录 PASS / FAIL / NOT VERIFIED，不使用历史截图或旧 WebAPK 替代。

本轮未 push、未 merge、未 deploy、未触发远端 QA、未修改 `worker/`，未修改 V19 原件、其他聊天页面视觉或生产图标资源。

### 13.9 2026-12-15 真机最终验收回写（权威结论）

本节覆盖 13.2–13.8 的设备离线状态，是当前最终口径。

#### 13.9.1 版本与现场基线

| 项目 | 实际值 |
| --- | --- |
| 本轮开工 HEAD | `92f9d2c1584397028ea812b3744deb0de8292fbf` |
| 当前 HEAD（文档提交前） | `3e8b5e9de1d671170abf5ca697e00de02aa1fecf` |
| 源码/测试提交 | `008c2c70359bf7fe9d0922483adc614d4131026a` |
| 性能代码提交 | `b58965413150472588eea3b20f4820e1d4981e7d` |
| 运行时 Release | `2c7c93289e44b90e52020c06` |
| 正式构建 | 486 文件 / 29,286,674 字节 |
| SW 缓存 | `phone-app-pwa-v320-2c7c93289e44b90e52020c06` |
| Manifest | `start_url:"./index.html"`、`scope:"./"`、`display:"standalone"` |
| 192 图标 | 2,632 字节，SHA256 `EB5D3BE5...D515F7` |
| 512 图标 | 26,750 字节，SHA256 `16995A47...389F8A55` |

本轮没有修改代码、V19 视觉、Manifest、图标设计或 `worker/`；只更新验收文档和证据。

#### 13.9.2 Android 设备与安装

| 项目 | 实际值 |
| --- | --- |
| 序列号 | `10AEC32L6Z001DS` |
| 型号 | vivo V2417A / product PD2417 |
| Android | 15 / API 35，安全补丁 2025-12-01 |
| Chrome | 157.0.8103.14，versionCode 810301404 |
| 物理屏幕 | 1260×2800，density 560，Override density 490 |
| CSS 视口 | Chrome 标签页 411×818；WebAPK standalone 411×874，DPR 3.0625 |
| ADB | `adb devices -l` 状态 `device`；未出现 offline / unauthorized / 空列表 |

设备上原有 4 个 WebAPK 全部保留，没有卸载、清数据或重置手机：

```text
org.chromium.webapk.ad5e4e51aa6ea5027_v2
org.chromium.webapk.abd7ea9484732dda6_v2   （旧 127.0.0.1:8000 测试壳）
org.chromium.webapk.ae2a4d5b9929fd870_v2
org.chromium.webapk.ad6bf587a559e9cda_v2
```

安装过程与结果：

- 4180 由 `vite preview` 提供，带 `?mao_rev=2c7c...` 的 CSS/JS 返回 409；改用 `scripts/preview-contract.mjs --root dist --port 4181`，注入 `X-Mao-Release` 后页面完整加载。
- `127.0.0.1:4181` 会被旧 WebAPK `abd7...` 拦截，改为 `http://localhost:4181/`，与旧壳的 `127.0.0.1` 是不同 origin。
- 首次安装通知 `正在安装“MAo”…` 在 60 秒后被取消，没有生成新包；手机直连 `webapk.googleapis.com:443` 100% 丢包。使用 PC 代理 `127.0.0.1:7890` + `adb reverse tcp:7890` + 手机 `http_proxy` 后，WebAPK minting 成功。
- 新包：`org.chromium.webapk.a942652a2e14e84f4_v2`，`firstInstallTime=2026-12-15 05:19:32`，installer `com.android.chrome`，versionCode 1 / versionName 1，minSdk 24 / targetSdk 33。
- 主 Activity：`org.chromium.webapk.shell_apk.h2o.H2OOpaqueMainActivity`；备用 `H2OMainActivity`。
- 桌面长按右侧无 Chrome 角标的 `MAo`，出现“咖啡馆经营 / 游戏大厅 / 日记 / 网站设置”深链接，确认它是新 WebAPK，而不是旧快捷方式。
- 冷启动 `am start -W`：`LaunchState: COLD`，`TotalTime: 204ms`，`WaitTime: 210ms`。
- CDP standalone 证据：`href=http://localhost:4181/index.html`、`title=MAo`、`standalone:true`、`displayMode:["standalone"]`、`inner 411×874`、`hasChromeToolbar:false`、`release=2c7c...`。

**环境限制必须登记：**这次是 `http://localhost:4181` 的本地契约安装，依赖 USB `adb reverse`、4181 预览进程和临时代理；不是公网 HTTPS 正式安装。公网部署未获授权，未执行；正式 HTTPS 安装仍为 **NOT VERIFIED**。本次安装证明了 WebAPK minting、真实包安装和 standalone 链路可行，但不能替代公网发布验收。

#### 13.9.3 整机回归结果

| 项目 | 结果 | 证据 |
| --- | --- | --- |
| 01 首页首屏、桌面组件、滚动、触摸、页面切换、返回桌面 | PASS | `bodyClass=maomao-home`；3 页横向分页；左滑/右滑 `scrollLeft` 0→411→822→0；桌面组件存在；返回桌面正常 |
| 02 聊天列表 | PASS | 测试单聊“性能测试”、群聊“Stage10 群聊测试”均可见并进入 |
| 600 条历史 | PASS | `chat_history_android-stage10-perf` 原始 600 条，首条 `perf-mid-0`，末条 `perf-mid-599` |
| 连续滚动 | PASS | 真实 ADB 滑动到中部 `scrollTop≈37710`、顶部 `0`、底部 `scrollTop≈113837`；虚拟列表只渲染 8–10 行 |
| 输入与 SEND | PASS | 单聊 602→604；新增 user 消息和 `system_error`；输入清空，SEND 回到 disabled |
| 单聊 / 群聊 | PASS | 单聊 SEND 602→604；群聊 SEND 1→3；群聊 `bodyClass=archive-v19-group` |
| GEN 接线 | PASS | `#chat-gen-btn` 点击后 `__genCalls=1`，参数 `{contextOnly:true,manualContinue:true}` |
| GEN 真实生成 | **NOT VERIFIED** | 测试账户没有 API Key，历史不增加，返回 `请先到【设置页 → API 设置】配置 API Key`；没有用 mock 冒充 |
| 刷新恢复 | PASS | 聊天页 reload 后 604 条，虚拟行 596–603，输入栏仍在，SW 控制中 |
| 页面返回恢复 | PASS | BACK 回列表，再进详情 604 条、rows=8、composer 存在 |
| V19 输入栏 | PASS | `[ + ] Write something… [ GEN \| SEND ]`；`#voice-input-btn` 仍 `display:none`、0×0；无星星/地球/麦克风可见 |
| 03 外卖图片 | PASS | 6/6 加载，`naturalWidth=256`，0 failed |
| 03 商城图片 | PASS | 22/22 加载，0 failed，首屏 7 张可见 |
| 03 图片失败处理 | **FAIL** | 阻断 `assets/shop/*` 后 22 张中 21 张失败；`<img>` 显示浏览器破图图标，没有 `onerror` 隐藏或占位图；父容器底色 `rgb(244,244,246)` |
| 03 连续切换后的资源释放 | **FAIL / 需关注** | 三轮 `shop→takeout→home`：JS 堆 1,246,632→3,151,260；Documents 2→40；Listeners 121→602；Nodes 1,214→5,472。未证明是 bfcache 保留还是监听器/iframe 堆积，不能记 PASS |
| 04 落雪显示 | PASS | WebAPK 聊天页 canvas 1 个，`display:block`，非透明采样 306–838 |
| 04 落雪设置关闭 | PASS | 设置页 `[ OFF ]`，`stored=off`；聊天页 canvas `display:none` |
| 04 落雪重新开启 | PASS | 设置页 `[ ON ]`，`stored=on`；聊天页恢复 `display:block`，alpha 102–335 |
| 04 页面退出 | PASS | 回首页后 canvasCount=0；重新进入聊天 canvasCount=1，无重复 canvas |
| 04 后台切换 / 返回恢复 | PASS | HOME 后 `hidden:true`、`display:none`、alpha 0；返回后 `hidden:false`、`display:block`、alpha 365，canvasCount 仍为 1 |
| 05 SW 注册 | PASS | controller `http://localhost:4181/sw.js`，active `activated`，scope `http://localhost:4181/` |
| 05 当前 Release 缓存 | PASS | 只有 `phone-app-pwa-v320-2c7c93289e44b90e52020c06`；account/index.html、account/bootstrap.html 为 200 basic |
| 05 离线公共账户页 | PASS | 停 4181 后 `account/index.html`：`responseStatus=200`，标题 `MAO · 私人空间` |
| 05 离线私有页门禁 | PASS | 停 4181 后 `index.html`：`responseStatus=503`，标题 `暂时无法连接`，正文“登录状态尚未确认，没有退出账号” |
| 05 网络恢复重连 | PASS | 4181 重启后点“重新连接”，`responseStatus=200`、`bodyClass=maomao-home`、release 2c7c |
| 06 首屏加载 | PASS | 暖启动：TTFB 26.1ms、DCL 90.8ms、load 93.3ms、FCP 120ms、longtask 0；冷启动 Activity 204ms |
| 06 页面连续切换 | PASS | shop 65.2/51.9ms，takeout 64.0/54.9ms，home 85.0/104.1ms（两轮）；FCP 92–160ms |
| 06 长列表滚动 | PASS | 502 帧，平均 16.66ms，最大 33.2ms，0 个 >50ms；第二轮 1,159 帧，平均 16.74ms，最大 41.5ms，0 个 >50ms |
| 06 聊天输入响应 | PASS | input 派发 1.9ms；两帧内 SEND 可用 23.1ms |
| 06 图片加载 | PASS | 商城 18 个图片资源（22 张 img）全部 loaded，缓存命中 18；外卖 6/6；资源平均 33.6ms / 23.2ms |
| 06 内存增长 / 监听器释放 | **FAIL / 需关注** | 见 03 资源释放；性能时序本身通过，但资源释放不通过 |

说明：`performance.memory.usedJSHeapSize` 在该 WebView 恒为 10,000,000，未作为证据；上表内存数据来自 CDP `Runtime.getHeapUsage` + `HeapProfiler.collectGarbage`。离线测试通过停止 4181 预览进程制造真实请求失败（localhost 由 `adb reverse` 提供，飞行模式不会切断 reverse），SW 在真机内走真实离线分支，不是 Node 模拟。

#### 13.9.4 图标与启动画面

- 192 图标：2,632 字节，192×192，底部 8 行 alpha 全 255；`icon-192-actual.png` 显示正常，**PASS**。
- 512 图标：26,750 字节，512×512，可解码；`y=504–507` alpha 0，`y=508–511` alpha 255 黑色；`icon-512-actual.png` 在浅色背景上可见底部白线，**FAIL**。
- 512 底部放大对照：`icon-512-bottom-compare.png`、`icon-512-bottom-zoom.png`；候选修复 `mao-bunny-512-gapfill-preview.png` 只把 `y=504–507` 填黑，未应用到正式资源。
- Android 桌面：第 8 页左侧 `content-desc="MAo快捷方式"`（带 Chrome 角标，bounds `[748,893][979,1131]`）；右侧 `content-desc="MAo"`（无角标，bounds `[982,893][1213,1131]`）。长按右侧出现新 WebAPK 深链接，确认右侧是新安装应用。桌面图标显示正常，未见 512 透明缝；**PASS**。
- 启动画面：`android-webapk-splash-250ms.png` 显示灰底白色兔子大图标，没有底部白线或黑边；**PASS**。
- 与原始设计对照：192/512 都是同一黑白兔子；192 边缘完整，512 的底部修复残留是单独瑕疵。未获所有者批准，未重新设计图标。

#### 13.9.5 最终评分与签收结论

| 项目 | 得分 | 说明 |
| --- | --- | --- |
| 任务 A：V19 输入栏 | 45/45 | 结构、视觉、SEND、单聊/群聊、刷新、返回恢复；GEN 真实生成单独列 NOT VERIFIED |
| Manifest / 构建身份 | 20/20 | 单一 Manifest、192/512 请求 200、Release 身份一致、SW 缓存一致 |
| 图标视觉 | 5/10 | 192 正常；512 底部 4px 透明缝形成可见白线 |
| Android 安装与整机回归 | 23/25 | 安装/standalone 8/8；聊天 8/8；图片 2/3；落雪 2/2；PWA 2/2；性能 1/2（时序通过，资源释放失败） |
| 合计 | **93/100** | 低于 95 分门槛 |

**最终状态：NOT PASSED。**不能签收的原因不是“没装成功”，而是以下硬门槛仍未清零：

1. 512 图标底部透明缝在实际 512 渲染中可见白线，图标视觉未通过；候选修复未获批准，正式资源未改。
2. 商城图片加载失败时仍显示浏览器破图图标，没有占位或隐藏处理。
3. 三轮页面切换后 JS 堆、Documents、Listeners 持续增长，资源释放未证明。
4. GEN 真实生成因测试账户没有 API Key 未验证，只验证了按钮接线。
5. 本次是 localhost 契约安装，公网 HTTPS 正式安装未验证；临时代理和 4181 预览是环境依赖。

达到 95 分并签收所需的最小条件：所有者批准 512 图标 4px 填黑并重建 Release；修复图片失败占位；定位并修复或证明监听器/iframe 增长为可接受缓存；提供可用 API Key 完成 GEN 真实生成；在公网 HTTPS 环境重做一次全新安装与 standalone 验收。上述任何一项未完成，都不能把 NOT VERIFIED 写成 PASS。

## 14 第十阶段定向修复与重新验收（2026-12-15，覆盖 13.9）

本节只处理第十阶段遗留失败项：P0 的 CSS/JS 409、512 图标底部白线、商城图片失败占位、内存与监听器生命周期、GEN 真实生成、公网 HTTPS 安装条件。已通过的 V19 输入栏、Manifest 路径、192 图标、聊天单聊/群聊、落雪和既有性能门禁不重做。**最终评分和签收结论以本节为准，13.9 的 93 分是修复前口径。**

### 14.1 版本与现场

| 项目 | 实际值 |
| --- | --- |
| 分支 | `integration/mao-inc16-w1` |
| 代码/构建 HEAD | `6568c3cfa27f3d75009a05d80c36422e247a1129` |
| 本轮开工前 HEAD | `2fab22b110a5dc664e009d13727ccd2e515e43f0` |
| 第一笔代码提交 | `a86116f8717b1161a528257f2862fe7ca49685bb` |
| 第二笔代码提交 | `6568c3cfa27f3d75009a05d80c36422e247a1129` |
| 当前 Release | `626375649f18bc94e9b8d630` |
| 当前构建 | 485 文件 / 29,273,188 字节 |
| `dist/pwa-release.json` | `{"release":"626375649f18bc94e9b8d630","schema":1}` |
| `dist/build-receipt.json` git | `6568c3cfa27f3d75009a05d80c36422e247a1129` |
| SW `BUILD_RELEASE` / `CACHE_NAME` | `626375649f18bc94e9b8d630` / `phone-app-pwa-v320-626375649f18bc94e9b8d630` |
| 本地预览 | 4180 `vite preview`；4181 `scripts/preview-contract.mjs`；均服务当前 `dist` |
| 旧基线 | Release `2c7c93289e44b90e52020c06`，备份在 `.build-tmp/dist-release-2c7c-clean` |

构建过程中出现过一次 `postbuild` 找不到 `git` 的环境问题，导致中间 Release `c4b3eb3ffa720314646c9d63` 的 `build-receipt.git` 为空。把 `C:\Program Files\Git\cmd` 加入 PATH 后重新干净构建，最终 626 的回执已正确；`c4b3` 只作失败留档，不是候选 Release。

### 14.2 P0：CSS/JS 大面积 409（PASS）

#### 现象与证据

修复前，4180 页面由 SW 控制，带 `?mao_rev=2c7c93289e44b90e52020c06` 的 CSS 请求返回：

```text
GET /shared/css/liquid-glass-theme.css?v=20261024v1&mao_rev=2c7c93289e44b90e52020c06
409
cache-control: no-store
content-type: text/plain; charset=UTF-8
body: 空
```

同一页面首轮只有 5 个 stylesheet，`bodyBackground` 为透明；第二轮仍能复现 409。证据：`.build-tmp/p0-409-before.json`、`.build-tmp/p0-409-before.png`。

#### 根因链

1. 浏览器请求带 `mao_rev` 的 JS/CSS 时，`sw.js` 第 440–460 行走 release 校验分支。
2. SW 先从当前 Release 缓存取；缓存未命中时 `fetch` 服务器，并要求响应头 `x-mao-release` 必须存在且等于请求的 `mao_rev`。
3. 4180 的 `vite preview` 只做静态文件服务，没有像生产 Worker 那样注入 `x-mao-release`；SW 因此按 fail-closed 返回 409。
4. `scripts/preview-contract.mjs` 和 `tests/helpers/pwa-built-server.mjs` 本来就实现了该契约：正确版本注入头并设置 immutable，错误版本 409；生产 `worker.js` 第 65–85 行也本来正确。问题不是生产 Worker 或 SW 校验失效，而是**本地 `vite preview` 没有实现构建产物的 Release 响应头契约**。

#### 修复

只改 `vite.config.js`，新增 `previewReleaseContract()` 并放在 plugins 第一位：

- 读取 `dist/pwa-release.json` 的当前 Release。
- 对带 `mao_rev` 的 `.js/.mjs/.css` 请求：版本不匹配仍返回 409；匹配则注入 `X-Mao-Release` 和 `Cache-Control: public, max-age=31536000, immutable`。
- 没有删除 `mao_rev`、没有关闭 SW 版本保护、没有把 409 改成 200、没有修改 `sw.js` 或 `worker.js`。

#### 修复后验证

| 检查 | 4180 | 4181 |
| --- | --- | --- |
| 正确版本 CSS | 200，`text/css`，`x-mao-release:626375...`，immutable | 200，`text/css; charset=utf-8`，同 Release 头 |
| 正确版本 JS | 200，`text/javascript`，同 Release 头 | 200，`text/javascript; charset=utf-8`，同 Release 头 |
| 错误版本 `deadbeef` | 409 | 409 |
| 页面 stylesheet | 11 | 11 |
| 页面 `bodyClass` | `maomao-home` | `maomao-home` |
| 页面 `bodyBackground` | `rgb(232, 232, 236)` | `rgb(232, 232, 236)` |
| Release 身份 | HTML meta、`pwa-release.json`、SW、CSS 参数全部 626 | 同上 |

4180/4181 的完整桌面证据在 `.build-tmp/p0-after-4180.json`、`.build-tmp/p0-after-4181.json`。正常加载没有 page error；故意请求错误版本的测试会产生一次预期内的 409 console error，不代表正常页面失败。

Android 侧：626 WebAPK 的 11 个 stylesheet 全部存在，CSS 探测 200 且带 `x-mao-release:626375...`；聊天页 V19 输入栏和消息区样式正常。证据：`.build-tmp/webapk-626-state.json`、`.build-tmp/android-chat-626-clean2.png`。

**P0 状态：PASS。** 409 根因已落到具体代码位置，修复在本地预览层，版本保护仍然有效。无样式的旧截图不再作为视觉验收证据。

### 14.3 512 图标底部白线（正式资源 FAIL；候选 PASS，待批准）

重新读取 `assets/mao-bunny-512.png` 的实际 alpha 后，修正了上一轮“只有 504–507 透明”的判断：

- `y=501–507` 共 7 行 alpha 全为 0。
- `y=508–511` 为不透明黑色（RGB 0,0,0，alpha 255）。
- 在 512 实际尺寸的白色背景上，底部仍能看到一条白线；626 Release 仍使用原图，`assets/mao-bunny-512.png` 未替换。

新候选 `.build-tmp/mao-bunny-512-gapfill-full-preview.png`：

- 只把 `y=501–507` 填为黑色，像素差异严格为 512×7=3,584 个；无意外区域变化。
- 26,734 字节；SHA256 `7B4CE25EAA80EEA28ECC4C4C68A2D038FF1D80E90739254E0EC96D67F738164B`。
- 浅色、深色、22% 圆角 Android 遮罩和 4× 底部裁切对照均不再出现白线；对照图 `.build-tmp/icon-512-visual-compare.png`。
- 候选实际显示截图：`.build-tmp/icon-512-candidate-actual-626.png`；原图实际显示：`.build-tmp/icon-512-actual-626.png`；192 正常：`.build-tmp/icon-192-actual-626.png`。

候选没有覆盖正式 `assets/mao-bunny-512.png`，没有进入当前 Release。**正式图标视觉仍为 FAIL；候选本身通过视觉检查，等待所有者确认后才能替换并重建 Release。** 这属于资源完整性修复，不是重新设计兔子图标。

### 14.4 商城图片失败占位（PASS）

修改只在 `wallet/shop.html` 的商品图片与 banner 组件：

- 新增 `data-src` 与统一的 `onerror` 回调 `shopImageFallback(img)`。
- 失败时设置 `data-shop-image-failed=1`、移除 `src`、`hidden=true`，父容器加 `.img-fallback`。
- 新增 `.img-fallback img { display:none !important; }`，压过作者样式 `.p-img img { display:block }` 的优先级，避免“数据上 hidden、视觉上仍显示破图”。
- 新增 `retryShopImages()`，只在 `online` 和 `visibilitychange` 时对失败图片重试一次，不在 error 回调里无限重试。

626 构建上的实测：

| 场景 | 结果 |
| --- | --- |
| 正常网络，商城 | 21/21 商品图加载，0 破图；商品卡 169×246 不变 |
| 阻断 `assets/shop/*` | 21/21 隐藏、21 个父容器进入 fallback、0 个可见破图、0 个残留 `src` |
| 解除阻断并触发 `online` | 21/21 恢复加载，fallback 清零 |
| 外卖页 | 6/6 图片正常，不受商城改动影响 |
| Android WebAPK 626 | 阻断后 21/21 隐藏、0 破图；恢复后 21/21 加载；商品卡 179.7×261.0（设备 CSS 像素） |

证据：`.build-tmp/shop-fallback-built.json`、`.build-tmp/shop-built-blocked.png`、`.build-tmp/shop-built-recovered.png`、`.build-tmp/shop-fallback-android-626.json`、`.build-tmp/android-shop-fallback-blocked.png`、`.build-tmp/android-shop-fallback-recovered.png`。**PASS。**

### 14.5 内存与监听器生命周期（PASS，带阶段性缓存说明）

本轮不是只看三轮数字，而是做了五轮连续 `home → shop → takeout → chat → home` 切换，并在每轮 GC 后取数。

Android WebAPK 626 五轮：

| 轮次 | JS Heap（字节） | Documents | Nodes | Listeners |
| --- | ---: | ---: | ---: | ---: |
| home1 | 2,736,592 | 36 | 3,044 | 360 |
| home2 | 3,805,580 | 38 | 4,258 | 481 |
| home3 | 4,866,136 | 40 | 5,472 | 602 |
| home4 | 4,359,548 | 40 | 5,472 | 602 |
| home5 | 4,355,832 | 40 | 5,472 | 602 |

桌面 Chromium 五轮同样在 home3 后进入平台期：67 docs / 2,067 nodes / 239 listeners，home5 不变；JS Heap `1,128,964 → 1,127,488`。

堆快照对比 home3 / home5：

- `HTMLDocument` 均为 1。
- `XMLDocument` 均为 66。
- `ShadowRoot` 均为 45。
- `detachedness=1` 的节点均为 306。
- 事件监听相关节点均为 975。
- 没有新增 Document、Detached DOM 或监听器类别。

结论：前三轮的增长与 bfcache/页面保留一致，home3 后达到平台期，GC 后 JS 堆没有继续上升；**没有确认的无界泄漏**。旧页面并非全部立即释放，但“持续累积的无界增长”没有成立。因此没有为了降低数字删除正常监听器或功能。证据：`.build-tmp/memory-cycles-android-5round.json`、`.build-tmp/memory-cycles-5round.json`、`.build-tmp/memory-heap-analysis.json`。**PASS（阶段性保留，非无界泄漏）。**

### 14.6 Android 626 安装、standalone 与整机回归

#### 设备与包

| 项目 | 实际值 |
| --- | --- |
| 序列号 | `10AEC32L6Z001DS` |
| 型号 | vivo V2417A / product PD2417 |
| Android | 15 / API 35 |
| Chrome | 157.0.8103.14，versionCode 810301404 |
| 屏幕 | 1260×2800；WebAPK CSS 411×874，DPR 3.0625 |
| 当前 WebAPK | `org.chromium.webapk.a942652a2e14e84f4_v2` |
| 安装时间 | 2026-12-15 05:19:32，installer `com.android.chrome` |
| 主 Activity | `org.chromium.webapk.shell_apk.h2o.H2OOpaqueMainActivity` |

设备上 5 个 WebAPK 包均保留，没有卸载、清数据或重置手机：

```text
org.chromium.webapk.ad5e4e51aa6ea5027_v2
org.chromium.webapk.a942652a2e14e84f4_v2
org.chromium.webapk.abd7ea9484732dda6_v2
org.chromium.webapk.ae2a4d5b9929fd870_v2
org.chromium.webapk.ad6bf587a559e9cda_v2
```

本次 **626 是通过现有 WebAPK 的 Service Worker 更新到新 Release，不是重新 minting 一个新包**。因此“626 的 standalone 与功能回归”已实测；“626 的全新 WebAPK 安装包”仍是 NOT VERIFIED，不能把更新写成全新安装。

#### standalone 证据

- `href=http://localhost:4181/index.html`
- `title=MAo`
- `standalone:true`
- `bodyClass=maomao-home`
- `inner 411×874`
- 11 个 stylesheet；CSS 请求 200 且带 `x-mao-release:626375...`
- controller `http://localhost:4181/sw.js`
- 缓存只有 `phone-app-pwa-v320-626375649f18bc94e9b8d630`，126 项
- 构建身份 `626375... / 6568c3c`
- 冷启动 `COLD / 196ms`；暖启动 `WARM / 108ms`
- 启动画面截图：`.build-tmp/android-webapk-626-splash-a.png`，灰底黑图标白兔，无底部白线
- standalone 首页：`.build-tmp/p0-webapk-626-standalone.png`；更新后首页：`.build-tmp/android-webapk-626-cold-home.png`
- Android 桌面图标：`.build-tmp/android-home-webapk-icons-both-626.png`，当前无 Chrome 角标的 MAo 图标显示正常

#### 聊天与 V19

626 WebAPK 聊天页 `chat-detail.html?id=android-stage10-perf`：

- 总历史 604 条（记忆整理弹层显示“604 条历史消息”）；虚拟列表当前只渲染 8 行 `.msg-row`，符合既有虚拟列表设计。
- 输入栏仍是 `[ + ] Write something… [ GEN | SEND ]`。
- `#plus-action-btn`、`#chat-input`、`#chat-gen-btn` 可见；SEND 按钮可见；`#chat-input` placeholder 为 `Write something…`。
- 旧 `#voice-input-btn`、旧 `.send-icon-btn` 仍为 `display:none / 0×0`，没有出现在可见输入栏；没有新增可见的星星、地球、麦克风图标。
- 刷新后仍为 604 条、8 行、V19 输入栏存在。
- 当前历史中有 2 条旧 `msg-send-failed` 记录，是此前无 API Key 时 SEND/GEN 的真实失败，不是本轮引入；本轮没有用 Mock 冒充成功。

证据：`.build-tmp/android-chat-626.json`、`.build-tmp/android-chat-626-form.json`、`.build-tmp/android-chat-626-clean2.png`。

626 构建复跑：`npm run test:pwa:release` 12/12 PASS；`npm run test:r91:chat-ui` 30/30 PASS。

#### 离线与恢复

停 4181 后，用真实 WebAPK 导航：

| 页面 | `responseStatus` | 结果 |
| --- | ---: | --- |
| `/account/index.html` | 200 | 标题 `MAO · 私人空间`，公共账户入口完整 |
| `/index.html` | 503 | 标题 `暂时无法连接`，正文“登录状态尚未确认，没有退出账号” |

4181 重启后重新打开 `/index.html`：`responseStatus=200`、`bodyClass=maomao-home`、`release=626375...`、`standalone:true`、11 styles、缓存仍为 626。证据：`.build-tmp/android-offline-626.json`、`.build-tmp/android-offline-account-626.png`、`.build-tmp/android-offline-private-626.png`、`.build-tmp/android-webapk-626-recovered.json`。

#### 商城与外卖

Android WebAPK 626 阻断商城图片后 21/21 隐藏、0 破图；恢复后 21/21 加载；商品卡尺寸不变；外卖 6/6 正常。证据见 14.4。

**Android 626 回归结论：** standalone、V19 聊天、商城回退、外卖、离线门禁、恢复重连均 PASS；626 全新 minting 与公网 HTTPS 安装 NOT VERIFIED。

### 14.7 GEN 真实生成与公网 HTTPS（NOT VERIFIED）

#### GEN

测试账户 `android-stage10-acct` 的 localStorage 中没有 API Key/Token/Secret 类配置；真实 GEN 返回“请先到【设置页 → API 设置】配置 API Key”。本轮没有合法凭据，因此：

- GEN 接线仍为 PASS（按钮点击进入 `window.sendMsg({contextOnly:true,manualContinue:true})`）。
- GEN 真实单聊/群聊生成：**NOT VERIFIED**。
- 没有使用 Mock、固定回复或本地假数据冒充真实生成。
- 没有把 API Key 写入源码、提交记录或日志。

#### 公网 HTTPS 正式安装

本轮没有部署、没有另建测试站、没有修改生产 Worker、没有覆盖现有 QA 站。正式 HTTPS 安装仍需以下条件全部满足：

1. 所有者明确授权部署 `mao` Worker 与当前 `dist`（Release `626375...`）。
2. 有效 TLS 域名与正确的 Worker 绑定；`app.mao520.com` 当前绑定的是 `curly-dream-324c`，不能与 `mao` 混用。
3. 生产 Worker 保持 `ASSETS=./dist`、`run_worker_first`、`keep_vars`、`CloudDatabase` Durable Object，以及 `x-mao-release` 契约。
4. 当前 Manifest、192 图标、512 图标（需先决定候选是否替换）随 Release 一起部署。
5. Android 侧可访问 `webapk.googleapis.com` 完成 WebAPK minting；本地契约安装依赖 USB `adb reverse` 和临时代理，不能替代公网验收。
6. 在 HTTPS 环境重做一次全新安装、standalone 启动、聊天/商城/外卖/落雪/离线回归。

**公网 HTTPS 安装：NOT VERIFIED。** 没有把 localhost 契约安装写成正式安装。

### 14.8 重新评分与签收结论

本轮不直接在旧 93 分上加分；按 13.9 的同一张 100 分表，用新证据重算：

| 项目 | 得分 | 依据 |
| --- | ---: | --- |
| 任务 A：V19 输入栏 | 45/45 | 626 上 `[ + ] Write something… [ GEN \| SEND ]`、604 条历史、8 行虚拟列表、刷新恢复；单聊/群聊、SEND、GEN 接线沿用已通过门禁 |
| Manifest / 构建身份 | 20/20 | 626 Release、485 文件 / 29,273,188 字节；Manifest 200；192/512 200；HTML/Release JSON/SW/build receipt 一致 |
| 图标视觉 | 5/10 | 192 正常；正式 512 仍有底部白线，候选未获批准、未替换 |
| Android 安装与整机回归 | 25/25 | 安装/standalone 8/8；聊天 8/8；图片 3/3（商城失败回退已修复）；落雪 2/2；PWA 2/2；性能 2/2（冷启动 196ms、五轮内存平台期） |
| **合计** | **95/100** | 达到数字门槛，但硬门槛未清零 |

**最终状态：NOT PASSED。** 95 分不是自动签收，以下三项仍不能写成 PASS：

1. **512 图标正式资源 FAIL。** `assets/mao-bunny-512.png` 的 `y=501–507` 仍是透明行，实际 512 显示有白线；完整补缝候选已通过视觉检查，但未获所有者确认，未替换正式资源。
2. **GEN 真实生成 NOT VERIFIED。** 没有合法 API Key；只验证了接线，没有真实请求/响应/持久化证据。
3. **公网 HTTPS 与 626 全新 minting NOT VERIFIED。** 626 是现有 WebAPK 的 SW 更新；公网部署未授权，正式安装未执行。

本轮已完成并可以签收的部分：P0 409 根因修复、626 资源加载完整性、商城图片失败回退、五轮内存平台期、Android 626 的 standalone/聊天/离线/外卖/商城回归。未完成的只有上述三项硬门槛；没有用隐藏错误、删除 `mao_rev`、关闭 SW 校验或 Mock 冒充。

### 14.9 本轮证据索引

| 证据 | 文件 |
| --- | --- |
| 409 修复前 | `.build-tmp/p0-409-before.json`、`.build-tmp/p0-409-before.png` |
| 409 修复后桌面 | `.build-tmp/p0-after-4180.json`、`.build-tmp/p0-after-4181.json`、`.build-tmp/p0-after-4180.png`、`.build-tmp/p0-after-4181.png` |
| 626 WebAPK 状态 | `.build-tmp/webapk-626-state.json`、`.build-tmp/android-webapk-626-recovered.json` |
| 626 首页/启动画面 | `.build-tmp/p0-webapk-626-standalone.png`、`.build-tmp/android-webapk-626-cold-home.png`、`.build-tmp/android-webapk-626-splash-a.png` |
| Android 桌面图标 | `.build-tmp/android-home-webapk-icons-both-626.png` |
| 聊天 V19 | `.build-tmp/android-chat-626.json`、`.build-tmp/android-chat-626-form.json`、`.build-tmp/android-chat-626-clean2.png` |
| 离线 | `.build-tmp/android-offline-626.json`、`.build-tmp/android-offline-account-626.png`、`.build-tmp/android-offline-private-626.png` |
| 商城回退 | `.build-tmp/shop-fallback-built.json`、`.build-tmp/shop-fallback-android-626.json`、`.build-tmp/android-shop-fallback-blocked.png`、`.build-tmp/android-shop-fallback-recovered.png` |
| 内存 | `.build-tmp/memory-cycles-android-5round.json`、`.build-tmp/memory-cycles-5round.json`、`.build-tmp/memory-heap-analysis.json` |
| 512 图标 | `.build-tmp/icon-alpha-check.json`、`.build-tmp/icon-512-actual-626.png`、`.build-tmp/icon-512-candidate-actual-626.png`、`.build-tmp/icon-512-visual-compare.png`、`.build-tmp/mao-bunny-512-gapfill-full-preview.png` |

**边界：** 未 push、未 merge、未 deploy、未触发远端 QA；未修改 `worker/`；未重做聊天、V19 布局或已签收应用；未清理其他窗口的 `visual-proof/` untracked 文件。

## 15 猫咪正式图标纠正（2026-12-15，覆盖 14.3 的图标结论）

所有者明确：512 兔子候选不批准作为正式图标；正式图标必须使用 12 月 5 日确定的「抱星而眠的猫咪」原件。详细报告见 `docs/engineering/STAGE10-CAT-ICON-CORRECTION.md`。

### 15.1 版本与资源

| 项目 | 实际值 |
| --- | --- |
| 代码 HEAD | `3cb930f25bcaaebe14582535edab1d9dd744e1f5` |
| 最终 Release | `17137e60dd4bbaefcf96c7e7` |
| 构建 | 490 文件 / 29,591,345 字节 |
| `build-receipt.json` git | `3cb930f25bcaaebe14582535edab1d9dd744e1f5` |
| 猫咪原件 | `C:\Users\32770\Downloads\抱星而眠的猫咪图标.png`，1,360,301 字节，1254×1254，SHA256 `605CB9804B2BB2C7F636591EAA69B058DAFB7FE6939AFAB141A670CD676E8FD0` |
| 正式 192 | `assets/mao-cat-192.png`，29,223 字节，SHA256 `32C4C190D268C892A5457CA320CE096740E3ADFF942A4A1A1748ED74AF78088E` |
| 正式 512 | `assets/mao-cat-512.png`，229,627 字节，SHA256 `D877AD9BD230BD9ED12B125C2371D3515F1FF91CF895C9487534B6F1E3292B3D` |
| 透明像素 | 192/512 均为 0；底边 alpha 255，底部灰色为原图阴影，不是白线 |

### 15.2 引用与验证

- `manifest.json`：主图标 192 cat any、512 cat any、512 cat maskable；四个快捷方式全部 cat 192；`mao-bunny` 引用 0。
- `index.html`：favicon 与 Apple Touch Icon 均为猫咪；构建后为 `mao-cat-192-DuJsx_cq.png`。
- `sw.js`：预缓存 cat 192/512；通知 icon cat 192；badge 保留 `icon-192.png`；兔子不再被预缓存或引用。
- 测试：`chat-regression-contract.test.mjs` 139/139 PASS；`test:pwa:release` 12/12 PASS；`test:r91:chat-ui` 30/30 PASS；`sw.js` 语法与 Manifest JSON 解析 PASS。
- 桌面 4180：11 styles、`maomao-home`、猫咪 192/512 均 200 `image/png`、浏览器解码 192×192 / 512×512、0 console error、0 page error。
- 视觉：`.build-tmp/cat-icon-visual-proof.png`；22% 圆角、圆形遮罩、浅底/深底、底部 64px 放大均无白线；透明像素审计 `.build-tmp/cat-icon-visual-audit.json`。
- 只改必要图标资源与引用，未改 `worker.js`、未删除 `mao_rev`、未关闭 SW 版本保护。

### 15.3 Android 实际显示：仍为兔子，FAIL

现有 WebAPK `org.chromium.webapk.a942652a2e14e84f4_v2` 已通过 SW 加载猫咪 Release `17137e60...`：11 styles、`maomao-home`、聊天 12 行、`#plus-action-btn`、`#chat-input`、`#chat-gen-btn`、`SEND` 可见，语音/旧发送隐藏；重装同一 base APK 后站点数据仍在（23 个 localStorage key、101,486 字符；聊天历史 96,695 字符）。

但已安装 APK 内 `maskable_app_icon_xxxhdpi.png` 仍是兔子；`chrome://webapks` 的更新停在 `Scheduled`，logcat 出现 `WebApkValidator: WebApk validation failure - WebAPK is not a single APK`。`splits=[base]` 未改变；`adb install -r` 同一 base APK 只更新包时间，没有替换图标。

**Android 桌面截图仍显示兔子；启动画面仍使用兔子壳。** 要让桌面/启动画面变成猫咪，必须卸载或用新的 WebAPK 安装覆盖当前壳；按本轮“全新 WebAPK 安装仍保留 NOT VERIFIED”的要求，没有执行卸载/重装。证据：`.build-tmp/android-home-after-reinstall-small.jpg`、`.build-tmp/webapk-a942-unzip/res/mipmap-nodpi-v4/maskable_app_icon_xxxhdpi.png`。

### 15.4 重新评分与签收

| 项目 | 得分 | 依据 |
| --- | ---: | --- |
| 任务 A：V19 输入栏 | 45/45 | 17137 上 `[ + ]`、输入框、GEN、SEND 可见；语音/旧发送隐藏；聊天历史与 12 行虚拟列表正常 |
| Manifest / 构建身份 | 20/20 | 17137、490 文件；Manifest/HTML/SW/build receipt 一致；猫咪图标 200 |
| 图标视觉 | 5/10 | 192/512 资源、遮罩、无白线 PASS；Android 桌面/启动画面仍为兔子，实际交付不合格 |
| Android 安装与整机回归 | 25/25 | 现有 WebAPK 已加载 17137；standalone、V19、聊天数据、门禁通过；未做全新 minting |
| **合计** | **95/100** | 达到数字门槛，但硬门槛未清零 |

**最终状态：NOT PASSED。** 未清零项：

1. **Android 桌面/启动画面猫咪：FAIL。** 实际仍显示兔子；替换已安装壳属于全新 WebAPK 安装，当前未获授权，保持 NOT VERIFIED。
2. **GEN 真实生成：NOT VERIFIED。** 没有合法 API Key；未用 Mock。
3. **公网 HTTPS / 全新 WebAPK minting：NOT VERIFIED。** 未部署、未另建测试站、未覆盖 QA、未修改生产 Worker。

本轮可以确认的是：正式图标资源、Manifest、HTML、SW 和桌面视觉已经从兔子纠正为猫咪；不能确认的是 Android 已安装壳的桌面/启动画面已经换成猫咪。没有把资源通过写成真机通过。