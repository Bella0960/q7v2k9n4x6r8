# R34 点入 R21 的首次帧回调与后续帧

基线 db4d529fb7c1f547205af68c81e380633bf7c3d8，读取该提交已有 Vite 构建。结论为停止本轮优化。没有发现可在保持初始化顺序和消息状态的前提下单独移除、且能解释两端最大间隔的 DOM 操作。

## 实测

每次从真实列表点击 r0、返回、点击 r1、返回。80 个角色，前两组各 3000 条，其余各 80 条。每轮新上下文，390×844，Pixel 7 / iPhone 13 参数。使用模拟登录、本地 worker、无 SW、无真实模型。A1 B1 B2 A2 均为相同业务代码。A 记录帧、导航和截图，B 另加脚本 load、innerHTML、可用的 PerformanceObserver 和 Chromium CDP trace。各列独立中位数，单位 ms。

|环境|样本|初始化到首个 rAF|随后相邻 rAF 最大间隔|点击到就绪|
|---|---:|---:|---:|---:|
|Chromium 4× A|4|851.5|405.5|3171|
|Chromium 4× B|4|938|531.5|3749.5|
|WPE A|4|923.5|343|1867|
|WPE B|4|776|289.5|1610|
|Chromium 1× C|2|655.5|80|1069.5|
|Chromium 4× 直连 D|2|498|233.5|1642|
|WPE 直连 D|2|531.5|369.5|1346|

上轮最大间隔包含新文档首次回调之前的等待。本轮 ABBA 全部 16 次该等待都长于随后任意相邻回调间隔。统计截止检测到活动会话及 3000 条列表的帧。下一帧为 ready，readyMs 加上从 pointerdown 到新文档时间原点的 offset。check 为驱动核对末条可见后的采样点。shot 为截图完成，三者均非硬件上屏时间。A 点击到截图完成中位数 3862 / 2175.5 ms。B 的截图还需等待轨迹导出，不作速度依据。frame-evidence 保存 A1 两端 r0 原图，可见角色、末条与输入栏。FCP 只表明出现内容。

## 分段归因

- ABBA 中 B 的 8 次均在首个 rAF 前收到 50 个外部 JS 加载完成事件，首次 chatStream 写入均在该帧之后。Chromium 四条轨迹首段主线程 RunTask 覆盖 781–897 ms。其中 Receive mojo message 覆盖 330–421 ms，ParseHTML 225–281 ms，EvaluateScript 93–178 ms。事件类型可能互相嵌套，不能相加；IPC 事件不能直接解释为网络时间。Layout 仅 0.1–1.1 ms，UpdateLayoutTree 2.6–13.5 ms，主线程 Paint 为 0。首段以文档解析、脚本加载执行和浏览器消息处理为主。
- 首帧之后至就绪，Chromium B 的 Layout 合计 87–343 ms，样式更新 144–490 ms。构建后 r21.html:404 开始的大段内联脚本执行 121–410 ms，包含页面创建。DOMContentLoaded 处理器（源 chat/v21/r21.html:925）初始化多个页面及预览消息。随后 shared/js/chat-v21-bridge.js:2834–2847 打开正式会话并 runtime.refresh()，身份匹配时已有跳过重复 openChat 的保护。两次 stream.innerHTML 分别为 4824、6496 字符。B 单次 setter 在 Chromium 为 0–12 ms，WPE 为 0–1 ms，不含生成 HTML 与后续布局。两份内容不同，不能按重复写入删除。WPE 没有等价 CDP 主线程细分，按事件顺序交叉验证。
- 主机限制为 2 个 CPU 配额，无 /dev/dri。Chromium 报 SwiftShader、合成 disabled_software。A 关闭详细探针后仍有明显首段等待。C 取消 Chromium CPU 减速，D 去掉逐请求 Playwright 拦截，用本地代理拒绝外站、同源直连并设置 no-store。D 比 A 快，但不能将差额全归于请求拦截。另做 E 直连加详细探针，Chromium 首段 IPC 234 / 161 ms、Layout 22.7 / 1.1 ms，点击到就绪 3863 / 3115 ms。WPE 为 2709 / 1621 ms。E 的 WPE r1 在首次回调之前已收到 60 个脚本事件，说明调度边界也会变化。绝对耗时受环境与探针影响明显，不能证明物理设备同样卡顿。无法排除软件光栅化对后续帧的影响。
- 所有 26 次检查末条元素纵坐标 679–714 CSS px，核对角色、3000 条上下文、末条文本与返回后的列表。未测真机触控、系统键盘、原生 Safari、PWA 热缓存。未修改运行时，未跑无关全套 QA。

## 复现

使用本项目 Playwright（本次 Chromium 156.0.8078.4 与 WPE 27.2）和 Python 3。检查 DIST 的 build-receipt.json 为上述 SHA。frame-results.json 为逐次采样及轨迹分段结果。原始 Chromium CDP 事件保存在各 B/E 目录 r0.json、r1.json。分段按 chatFrame0 的 startTime 对齐同一渲染主线程，同类型按时间区间并集计算。nav 顺序为 responseStart、domInteractive、DOMContentLoaded 结束、load 结束。尚未结束时为 0。

```bash
export DIST=/absolute/path/to/db4d/dist
unset ENGINE TRACE DIRECT RATE
for r in a1 b1 b2 a2 c1 d1 e1; do
  (
    export OUT=/tmp/frame-$r
    mkdir -p "$OUT"
    case "$r" in b*|e*) export TRACE=1 ;; esac
    case "$r" in d*|e*) export DIRECT=1 ;; esac
    if [ "$r" = c1 ]; then export ENGINE=chromium RATE=1; fi
    node perf/frame-attribution.mjs >"$OUT/log"
  ) || exit 1
done
python3 perf/frame-summary.py /tmp/frame-{a1,b1,b2,a2,c1,d1,e1} > /tmp/frame-results.json
```
