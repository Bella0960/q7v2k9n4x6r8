# 主页到聊天，再返回打开设置

运行时代码只改 index.html。基线 db4d529fb7c1f547205af68c81e380633bf7c3d8，实验构建 9e4bc50e6d90318a23eefec499ec7d688e3011a0。目标是图标已显示却点不动的时间窗。没有缩短 R21 解析和排版的承诺。

## 启动依赖

按基线构建 HTML 中有 src 的 script 标签统计，未计内联代码和 worker 注入。普通脚本会在标签处暂停解析，异步脚本仍可能占用主线程。账号可用性和数据命名空间始终由原 worker 与作用域脚本管理。

|入口|普通 / async / defer / module|关键步骤|
|---|---|---|
|index.html|14 / 0 / 1 / 0|兼容、字体、外观和原生反馈先装入。图标已解析后定义页面记忆和委托导航，再同步装入 desktop/js/script.js、statusbar-control.js，随后安装编辑、拖拽、布局恢复和壁纸处理，最后调用原 register。|
|chat/v21/home.html|7 / 1 / 5 / 3|R34 先装检查账号、safe-area、phone_storage，bridge 构建会话列表，P0 绑定进入会话。搜索 runtime 已异步加载，life-memory 走模块。这里的雪景封面是图片。|
|chat/v21/r21.html|51 / 0 / 5 / 3|聊天运行时、消息策略、媒体、语音、角色资料、桥接和 P0 等。DOMContentLoaded 先渲染预览，再由 bridge 打开真实历史。上轮提到的 50 个加载事件属于此页。文字积雪挂在 chatStream。|
|settings/settings.html|18 / 2 / 1 / 0|入口内联绑定设置项与切换动画，批量贴纸和备份引擎已异步。语音、存储、连接、账号、云端与子页桥接仍有顺序依赖。|

R34 已允许搜索未就绪时使用会话列表。其 life-memory 模块只查到会话构造提示词的直接消费者，但不能仅凭静态引用确定改动能减少用户等待。本次没有改动任何依赖的加载顺序。

## 早期点击

在真实 worker 本地构建暂缓 desktop/js/script.js 响应。先核对 loading 状态、图标几何、elementFromPoint 与真实 click 目标，再等 3 秒内是否提交目标导航。这是受控故障复现，不能推断内测用户的真实网络等待时间或发生率。

旧版只有 Apple 在阻塞脚本之前注册导航。Android 已显示聊天图标但 click 没有对应导航。本次复用同一处理器，Android 仅提前接受聊天、设置。原注册点移除临时监听、重新按原次序注册，保留编辑、删除、同源和页面记忆校验。Apple 原路径保持不变。

聊天交错基线、草稿、草稿、基线。Chromium 基线 0/2，草稿 2/2。WebKit 两组各 2/2。另测 Chromium 设置基线 0/1，草稿 1/1。早期点击试验和其他浏览器工作有重叠，判据是收到 click 后能否导航。visible 为成功跳转后的可见核验耗时，样本不足以估计普遍速度。早期设置试验命中默认布局恢复前的设置按钮。常规路线另在初始化完成后通过第二页设置进入。

## 方法

Playwright Linux Chromium（Pixel 7 参数、CPU 4 倍减速）与 WebKit WPE（iPhone 13 参数、无等效减速），390×844。80 个角色，r0、r1 各 3000 条，其余各 80 条。模拟账号，站外代理拒绝，API 本地替身，不发真实消息。禁用 SW，first / repeat 表示同一上下文首次与再次访问，不等价于物理冷启动或 PWA 热缓存。

home-entry-results.json 的 list、back、desktop 为 [目标出现、下一次真实触控]，起点是上页 pointerdown。desktop 包含必要的第二页切换。chat 为 [末条出现、输入 test 事件、首次积雪画布清屏、输入核验时清屏次数]。later 为清空输入再等至少 350 ms 后的累计次数，hide 为原 pagehide 处理后画布尺寸。settings 为 [列表出现、点击账户安全后返回按钮出现]。list、desktop、settings 末项均为页内积雪清屏次数。时间单位 ms，包含自动化等待及设备调度，不等同硬件像素上屏。

先导试验中 WPE 的自动稳定性等待曾超过 30 秒。正式雪效对照统一改用屏内命中检查、触屏坐标及真实第二页圆点，不混用先导数据。没有找到上述入口中独立可切换的启动加载条，音乐播放进度、备份进度和浏览器自身加载指示不能作为启动完成信号。没有对浏览器原生进度条做开关试验。

## 复现

在两个独立工作区用 npm ci、npm run build 构建 A 与 B，分别指向对应 dist，使用本项目 Playwright 版本及浏览器。运行期间不产生付费请求。early-entry 只接受指定的单内核，以便每次重建独立的等待条件。SNOW 仅控制合成角色 r0，不改动应用默认值。

```bash
A=/absolute/path/to/db4d/dist
B=/absolute/path/to/candidate/dist
for d in "$A" "$B" "$B" "$A"; do
  for e in chromium webkit; do
    BASELINE=$([ "$d" = "$A" ] && echo 1 || true) ENGINE=$e DIST="$d" node perf/early-entry.mjs
  done
done
BASELINE=1 TARGET=settings ENGINE=chromium DIST="$A" node perf/early-entry.mjs
TARGET=settings ENGINE=chromium DIST="$B" node perf/early-entry.mjs
for flag in on off off on; do
  SNOW=$flag DIST="$A" node perf/home-entry.mjs
done
ONCE=1 DIST="$B" node perf/home-entry.mjs
```

## 雪效假设与实测

基线全程按开、关、关、开串行，每轮每内核首次及重复各一次。表中为各 4 次中位数，ms。每格顺序为开启 / 关闭。进入会话后核验 3000 条上下文、末条正文、当前角色及输入事件，清空输入，不发送。

|入口|Chromium 4×|WPE|
|---|---:|---:|
|点桌面聊天到会话列表出现|1750 / 1738.5|698.5 / 708|
|点桌面聊天到点中第一条会话|2081 / 2074|845.5 / 864.5|
|点会话到末条出现|3072.5 / 2504|1463 / 1526.5|
|点会话到输入成功|3567 / 2743|1564 / 1622|
|点设置到列表出现|1038 / 1169|524.5 / 494|
|点设置到打开账户安全|1650 / 1817|1140 / 1135|

Chromium 开启的 4 次均在输入核验前开始绘制，首次绘制发生于点会话后 1826–2754 ms。首次访问分别为 3919、3726 ms 输入成功，关闭为 3193、3299 ms。重复访问开启为 2761、3408 ms，关闭为 2293、1372 ms。存在会话内性能信号，尤其需在实体 Android 上区分主线程计算与软件光栅化。WPE 的 4 次开启中仅最后一次在本次观察窗口内记录到绘制，不能将未绘制样本解释为动画零成本。两端 16 次离开时画布均释放为 0×0，列表、桌面和设置页未记录该画布绘制。没有证据把两个主诉入口的等待归于雪效，没有改变雪效开关、时机或视觉。

草稿常规完整路线各复核一次，Chromium / WPE 从点击到点中会话为 2250 / 1431 ms，会话到输入为 2500 / 2117 ms，设置到打开账户安全为 1480 / 864 ms。属于功能冒烟，不能据此宣称常规耗时改善或排除小幅退化。未测 iPhone 17 Pro Max、iOS 27、Xiaomi 14、Via、原生软键盘或真实网络。保留未触发图片、音视频、群聊等业务，未重复全套 QA。

## 串行复核与限制

为排除并行噪声，再独占浏览器工作负载重复上述 ABBA（isolatedEarlyChat）。Chromium 基线两次已命中但均未导航，草稿两次可用，点击到列表可见分别为 1624、2568 ms。WebKit 全部导航成功，基线 981、1109 ms，草稿 1350、1333 ms。再用 WebKit 单独反序 BAAB（reverseWebkit）得到草稿 1120、1305 ms，基线 1703、874 ms。两轮中位数方向不一致，合并四次中位数仍为基线 1045、草稿 1319 ms。样本少，不能证明 iOS 无退化。建议保留为 Android 点击丢失修复草稿，暂勿按整体性能达标发布。

构建通过，现有 desktop-return-page.browser.mjs 两内核通过，desktop-edit-exit-wallpaper.browser.test.mjs 21 项通过。早期点击复现不覆盖脚本运行前触摸、系统 WebView 自定义 UA 或桌面布局未恢复前所有用户自定义页。无真机验收，未改发布、QA、聊天、雪效或设置代码。
