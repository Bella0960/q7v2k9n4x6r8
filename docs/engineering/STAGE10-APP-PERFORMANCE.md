# 第十阶段 · 全应用性能优化与整机体验验收

- 工作树：`D:\MAOMAO\worktrees\mao-build-16`
- 分支：`integration/mao-inc16-w1`
- 第九阶段基线：`330c1eb66c993789474cf0f64e8f2a0c5ed35fb7`
- 第十阶段代码提交：`b58965413150472588eea3b20f4820e1d4981e7d`
- 最终构建 release：`f3fdb380fc846d6386dde3a0`
- 施工日期：2026-12-14
- 本轮未 push、未 merge、未 deploy、未触发远端 QA、未修改 `worker/` 生产代码。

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

综合评分：**95/100**。但 Android 真机验收未完成，按第 10 节的硬门槛，最终状态仍为 **NOT PASSED**，不能写成通过。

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