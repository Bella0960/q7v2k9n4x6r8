# 80 个会话间切换的交错对照

结论为暂缓。A 为 db4d529fb7c1f547205af68c81e380633bf7c3d8。B 为基于 A 的本地实验构建 2e8ad7ff8837ae51c2919503924edb6e04bc13d3，未推送。只在 R21 接管已打开的朋友圈发布页时立即构建发布者栏，保留每次进入时已有的刷新。末尾记录完整业务差异以便复测。本草稿没有业务差异。

每轮各启一个全新的 Linux Playwright Chromium（Pixel 7 参数，CPU 4 倍减速）和 WebKit WPE（iPhone 13 参数，无减速），390×844，禁用 SW，阻断站外及真实 API。按 A1 B1 B2 A2 A3 B3 串行。各轮通过同源模拟账户写入相同文本历史，2×3000 + 78×80 条。从 R34 列表点 r0、返回、点 r1、上滑加载、返回。核验 80 行列表、当前角色、3000 条上下文、末条消息文本，12 次滚动均从 28 行加载至 172 行。模拟滚动每帧修改 scrollTop，非手指惯性滚动。

|指标（毫秒）|Chromium A → B|WebKit A → B|
|---|---:|---:|
|进入聊天|2994.5 → 2917|1716.5 → 1767|
|返回列表|992 → 1061.5|591 → 609.5|
|滚动帧间隔 p95|61.1 → 61.3|152 → 173|
|进入时长任务总时长|1502 → 1651|不支持|

进入和返回取每组 6 次 readyMs 中位数。从 pointerdown 到新文档检测到会话及完整列表或首页 r0 后的下一帧，非首次像素呈现。另存 ms（目标元素可见、就绪后再等三帧，含测试驱动开销）。滚动取每轮 40 帧第 38 小值，再取三轮中位数。long 为该文档到采样时观察到的长任务。进入时 Chromium JS 堆快照中位数 9.6 → 10.3 MiB，WPE 渲染进程 RSS 532.4 → 535.6 MiB，口径不同，不反映长期泄漏。云机抖动、解析与读操作计数器都有开销，小样本不能判断变化的因果。未测物理机、系统键盘、原生 Safari、真实媒体或长时后台。

进入时 DOM 从 1540 降至 1306，正式角色集合读取中位数从 4 降至 3，隐藏发布者栏从 81 项变为内联初始的 3 项。WebKit 前两对的两个角色均比 A 慢，第三对反向。不能凭节点减少判定体验改善。A 进入会话仍有 20–22 次当前设置键 getItem 调用，调用次数不等于磁盘读取。返回时每次读取 80 个历史键，A 的 82 次大字符串解析合计中位数仅 28.3 / 21.5 ms。未证明解析是主因，不引入可能跨账号或过期的摘要缓存。

实验回归通过。两内核从朋友圈点击 NEW，确认 81 项、默认 me、选择 r1 成功。Chromium 的 tests/moments-publication.browser.mjs 在 375px DPR3 通过。

## 复现

在独立 A、B 目录按项目方式安装依赖、npm run build，B 构建前应用下方差异。从本草稿运行，A 和 B 环境变量分别指向两个 dist 的绝对路径。使用项目 Playwright 及对应浏览器。

```sh
for d in "$A" "$B" "$B" "$A" "$A" "$B"; do
  DIST="$d" node perf/chat-switch.mjs
done
COMPOSER_ONLY=1 DIST="$B" node perf/chat-switch.mjs
```

chat-switch-results.json 按轮保存原始记录。TRACE=1 可另查解析调用栈，不用于计时。

```diff
diff --git a/shared/js/chat-v21-p0.js b/shared/js/chat-v21-p0.js
index ddfcccb38..85535b5ba 100644
--- a/shared/js/chat-v21-p0.js
+++ b/shared/js/chat-v21-p0.js
@@ -4050,8 +4050,10 @@
       };
       window.MaoV21Chat.createMoment.__r4Publisher = true;
     }
-    // R21 内联脚本在解析时已用样机数据渲染过一次发布者条；这里覆盖函数后立即用正式数据重绘。
-    try { window.renderMomentRoles(); } catch (_) {}
+    // 进入发布页时 renderRoute 会读取最新角色。仅在接管已打开的发布页时立即替换样机数据。
+    if (document.querySelector("#p-composeMoment.active")) {
+      try { window.renderMomentRoles(); } catch (_) {}
+    }

     // 第五轮 P0-09：在所有正式 renderChat 包装完成之后挂接自动翻译扫描。
     if (typeof window.renderChat === 'function') {
```
