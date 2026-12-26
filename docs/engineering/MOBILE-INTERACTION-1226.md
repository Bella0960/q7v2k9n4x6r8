# 经典桌面返回后的帧停顿

本地基线 db4d529fb7c1f547205af68c81e380633bf7c3d8，父提交 880fc62035d677867d822b39f09e7c9f8663a489。优化构建 98a9ff309571e1eddee6c5e3de0983c7072a5d7c。仅改 desktop/js/script.js 和 desktop/css/styles.css 的默认图标绘制。未改 SW、聊天、设置、壁纸、素材、存储格式或 QA。回滚可成对还原这两个文件。

## 复现

两个工作树分别 npm ci 和 npm run build。使用本分支的 perf/mobile-interaction.mjs，DIST 分别指向两份 dist 的绝对路径。Node 24，Playwright 1.64.1，Linux 2 vCPU。脚本通过项目 Worker 和本机静态产物进入模拟账号，外域和非账号 API 均拦截，SW 禁用。每轮使用独立浏览器上下文，390×844，保持默认动画。Chromium 156.0.8078.4 使用 Pixel 7 参数和 CDP 4 倍 CPU 降速。WebKit 27.2 使用 iPhone 13 参数和 WPE 渲染器，无 CDP 降速。这不是实体设备或 Safari GPU 测试。

- 运行 DIST=/absolute/dist node perf/mobile-interaction.mjs。首轮先旧后新。80 个角色，其中两个各 3000 条历史，其余每个 80 条。点桌面设置、标题返回、聊天图标，通过列表依次进入 r0、r1、r0 并返回，核对当前角色和末条消息。r1 内连续 40 帧每次改变滚动位置 240 px，真实旧消息加载到 172 行。滚动由脚本驱动，未模拟手指惯性。
- 再设置 DESKTOP_ONLY=1，按新、旧、新、旧复测到聊天列表。两版各三轮。每次返回后记录图标颜色、滤镜和连续三帧间隔。原始记录见 perf/mobile-interaction-1226.json。基线首轮未采到 WebKit RSS，随后改用进程树取样，未改浏览器端量测。
- readyMs 从源页 pointerdown 到目标节点或会话数据就绪后下一帧，click 为源页事件差，ms 为目标可见检查后再等三帧的总时长，包含自动化与导航开销。frames 为返回桌面检查后的三个 RAF 间隔。长任务仅 Chromium 支持，long 记录目标页采样截止前收到的条目，不能等同于源页事件阻塞。WebKit 用帧间隔观察停顿。heapMiB 是 Chromium JS 已用堆，rendererRssMiB 是单个 WebKit 内容进程 RSS，两个口径不可互比。

## 定位

默认经典主题的 31 个图标都是 rgb(201, 201, 201) 实色衬底，仍对后方内容做 14 px 模糊。仅在经典主题且没有自定义底色、风格、透明混合或行内背景时覆盖图标自己的模糊变量。替换自定义图片、恢复默认、切换主题都随现有样式更新。保留原动画、背景、边框、阴影、图标和点击范围。曾试验延后聊天隐藏子页布局，进入时延没有稳定下降，已撤销。

## 同数据集对照

单位 ms。箭头左为基线，右为优化。前三行各三轮中位数。会话及列表返回是一次完整行程中三个样本的中位数。滚动 p95 取 40 个间隔第 38 个，单次行程。全部采用 readyMs，除非另有注明。

|操作|Chromium|WebKit|
|---|---:|---:|
|进入设置|1347 → 1759|1155 → 1163|
|返回桌面|1565 → 1275|1580 → 1586|
|桌面进入聊天列表|1540 → 1472|19739 → 1900|
|进入 3000 条会话|2809 → 3249|2339 → 1564|
|会话返回列表|1148 → 1120|943 → 636|
|长列表滚动间隔 p95|70.5 → 57.2|244 → 152|
|返回桌面后三帧最大间隔的中位数|16 → 49|18147 → 86|
|返回桌面含三帧总时长中位数|2269 → 2368|19561 → 1810|

WebKit 返回桌面的首个就绪时间几乎未变，但后续停顿明显缩短。三轮最长帧间隔从 17930、18702、18147 降至 86、341、30。旧版点聊天图标后目标页帧间隔最高 18847，修复后最高 1152。桌面图标过滤器数量 31 → 0，底色分布、图标数和页面节点数保持。WebKit 返回时 RSS 基线 442.2 和 483.1 MiB，修复后 420.9、473.3、426.3 MiB。不能据此断定长期内存改善。

Chromium 返回时最长任务峰值 317 → 471 ms，已用堆中位数 7.8 → 9.2 MiB，进入设置和会话的样本有变慢。无证据声称 Android 整体加速。云端 CPU 与软件合成波动大，额外的会话内耗时没有归因于桌面改动。未测物理机、真实软键盘、PWA 离线更新、线上网络或长时间内存曲线。没有变动原稿、持久化和媒体代码。

## 检查

- node --test tests/default-desktop-layout.test.mjs tests/desktop-network-performance.test.mjs tests/pwa-navigation-cache.test.mjs 通过 54 项。
- node tests/desktop-solid-icon.browser.mjs 两引擎各五组通过，覆盖默认、半透明、毛玻璃、指定底色、纯净，以及行内背景添加和清除。
- node tests/desktop-icon-geometry.browser.mjs 375/390/430 px 共 15 组通过，含玻璃风格、拖动和翻页滤镜恢复。
- npm run eng:conflicts 扫描相对 origin/main 的 241 个开放 PR，历史分支存在同文件记录。集成前请以本次精确候选父提交检查两处产品变更，未宣称全仓无冲突。
- node tests/desktop-ordinary-icon-style-native-wpe.browser.mjs 通过。WebKit 实际使用设置上传合成图标、长按切换四种风格并重载后，原件、像素及尺寸断言通过。
