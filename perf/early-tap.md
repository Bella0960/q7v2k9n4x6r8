# 桌面启动期的真实点击

基线 A 为 db4d529fb7c1f547205af68c81e380633bf7c3d8。旧案 P 为 05f4422c8f79798e615e6cf6aa87dfa1d396b1e1（复用其业务提交 9e4bc50e6d90318a23eefec499ec7d688e3011a0 的 dist，二者之间只有 perf 文件）。新案 B 为 eee63ddddc280853f343b3a18c52a0cc893ec913，直接父为 A。仅 index.html 增加 49 行，不覆盖 P 或正式队列。

原注册逻辑内的 registered 为唯一就绪判据。原 Apple 分支仍然立刻注册，新段在该分支不挂任何监听。其他有 Pointer Events 的浏览器在未注册时，仅在聊天和设置两个既有按钮上临时处理真实主指针短按。280 ms 与 9 px 沿用原编辑阈值。忽略取消、脚本事件、编辑、翻页、删除及越界移动。仍经同源校验、原页面记忆与当前窗口导航。正常注册点先移除临时监听，释放按钮引用，再调用逐字保留的原注册函数。没有排队回放、计时器、全局临时监听或新增 UA 分支。

## 延迟资源

仅暂缓 desktop/js/script.js。点击前检查原始 loading 状态及图标中心命中。真实 click 时间由页面捕获，3 秒内是否提交目标页导航与目标请求次数分别记录。之后释放资源，等待 DOMContentLoaded 和目标元素可见。dispatch 为 click 到目标文档 timeOrigin 的差值，包含导航启动开销，不是事件函数独占时间；visible 还包括页面加载、解析及测试驱动核验。所有浏览器独占串行，顺序 A P B B P A B A A B（P 仅 WebKit）。每次新上下文。

|目标|A|B|
|---|---|---|
|Chromium 聊天|0/4，均收到 click 但没有导航|4/4，均只有一个列表请求，导航启动中位数 12 ms，列表可见 2025.5 ms|
|WebKit 聊天|4/4，启动 10 ms，可见 1328.5 ms|4/4，启动 8.5 ms，可见 1325 ms|
|Chromium 设置|0/1|1/1|
|WebKit 设置|1/1|1/1|

旧案在 Apple 上同样没有进入 Android 选择分支，但它重写了原处理器并增加一次 removeEventListener。P 的两次 WebKit 启动为 8、9 ms，可见 1654、997 ms。对三份构建的 chat/v21/home.html 去掉构建标识后内容相同。上轮 1045 → 1319 ms 在本组未稳定复现，波动发生在导航启动之后，无法证明是监听本身造成。无充分证据归因给服务器、GPU 或具体脚本。

另用 Chromium CDP 依次测试脚本点击、400 ms 长按、移动 18 px、编辑态点击。两按钮均无目标请求，随后短按各成功一次。普通拖拽、页面记忆与同窗口账号隔离另由项目原测试核对。

## 复现

使用 Node 24、项目 Playwright 及对应 Chromium / WebKit，A、P、B 在独立工作区 npm ci 和 npm run build，分别指定其 dist。Linux Chromium Pixel 7 参数加四倍 CPU 减速，WPE iPhone 13 参数不减速，390×844，禁用 SW。本地 worker 合成账号 80 个角色，两组 3000 条，其余各 80 条，外站代理拒绝，API 本地替身。无真机或真实网络数据。

```bash
for key in A P B B P A B A A B; do
 for e in chromium webkit; do
  [[ $key == P && $e == chromium ]] && continue
  BASELINE=$([ "$key" = A ] && echo 1 || true) DIST="${!key}" ENGINE=$e node perf/early-entry.mjs
 done
done
for t in chat settings; do
 GESTURES=1 DIST="$B" TARGET=$t ENGINE=chromium node perf/early-entry.mjs
done
for e in chromium webkit; do
 BASELINE=1 TARGET=settings DIST="$A" ENGINE=$e node perf/early-entry.mjs
 TARGET=settings DIST="$B" ENGINE=$e node perf/early-entry.mjs
done
for d in "$A" "$B" "$B" "$A"; do DIST=$d node perf/home-entry.mjs; done
for e in chromium webkit; do ENGINE=$e node tests/desktop-return-page.browser.mjs; done
node tests/desktop-edit-exit-wallpaper.browser.test.mjs
```

## 正常启动与判定

**拒收实验 B。** 入口点击缺失的修复可以复现，但未达到整条路线的无退化要求。只留复现证据。停止本轮，不部署。

普通访问按 ABBA，每版每内核两次新上下文，各做首次和同一上下文重复访问。桌面点聊天，核对 80 行，点返回桌面，经实际页面圆点打开设置，再点标题回桌面。normal 中 list、settings 为 [pointerdown 至目标文档 timeOrigin、至目标元素可见、至点中返回控件]，desktop 为 [从聊天返回至页码出现、至点中设置、至目标文档 timeOrigin]，returnMs 为设置返回至桌面页码出现。就绪后才发下一次点击。先导试验未等待 DOMContentLoaded 时 A 的 WPE 有一次点聊天列表返回超时，未能确定是否因绑定时机，单独披露，未混入正式正常样本。无改动列表返回。

|中位数 ms|Chromium A → B|WebKit A → B|
|---|---:|---:|
|点聊天到列表可见|2057.5 → 1735|946 → 651|
|列表返回桌面|1306 → 973|770.5 → 800|
|点设置到列表出现|1345 → 929|524 → 609|
|设置返回桌面|1316 → 1099|430 → 522.5|

WPE 设置返回桌面四对数据依次为 424 → 483、494 → 545、436 → 500、346 → 550 ms。两轮同方向，包含首次和重复访问，整体中位数高 21.5%。这不足以证明新逻辑导致该差异，尤其 Apple 的 registered 已为 true，但也不足以证明无明显退化。未接触真机、物理屏幕上屏、系统 WebView、真实网络或 PWA 热缓存。现有桌面返回及同窗口账号记忆隔离测试在两端通过。

构建通过，desktop-edit-exit-wallpaper 的编辑退出、拖拽保存与恢复、壁纸等 21 项通过。early-tap.json 保存逐次数据。实验 B 仅有本地提交，不推送。复测时在 A 独立工作区应用下方差异再构建。

```diff
diff --git a/index.html b/index.html
index 92880cfda..edaae35a3 100644
--- a/index.html
+++ b/index.html
@@ -782,6 +782,55 @@
     }
     if (/iP(?:hone|od|ad)/.test(navigator.userAgent) ||
         (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) register();
+    // Only bridge the parser pause before normal registration. Apple already
+    // registers above. Never claim a gesture or replay a click after startup.
+    if (!registered && window.PointerEvent) {
+      var tiles = document.querySelectorAll('.app-tile[data-drag="app_chat"], .app-tile[data-drag="app_settings"]');
+      var events = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click'];
+      var press, tappedTile;
+      function earlyTap(event) {
+        if (registered || !event.isTrusted) return;
+        var tile = event.currentTarget;
+        if (event.type === 'pointerdown') {
+          tappedTile = null;
+          press = event.isPrimary && !event.button && !event.target.closest('.ds-del') ? event : null;
+          return;
+        }
+        if (event.type !== 'click') {
+          if (!press) return;
+          if (event.type === 'pointercancel' || press.pointerId !== event.pointerId ||
+              Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 9) press = null;
+          else if (event.type === 'pointerup') {
+            if (event.timeStamp - press.timeStamp < 280) tappedTile = tile;
+            press = null;
+          }
+          return;
+        }
+        var tapped = tappedTile === tile;
+        tappedTile = press = null;
+        if (!tapped || event.defaultPrevented || event.target.closest('.ds-del') ||
+            document.body.matches('.home-editing,.home-dragging,.home-paging')) return;
+        var href = tile.getAttribute('data-href');
+        if (href !== 'chat/v21/home.html' && href !== 'settings/settings.html') return;
+        var url = new URL(href, document.baseURI);
+        if (url.origin !== location.origin) return;
+        event.preventDefault();
+        maoDesktopPageMemory.launching(tile);
+        location.assign(url.href);
+      }
+      function bind(method) {
+        for (var i = 0; i < tiles.length; i++) {
+          for (var j = 0; j < events.length; j++) tiles[i][method](events[j], earlyTap);
+        }
+      }
+      bind('addEventListener');
+      return function () {
+        if (registered) return;
+        bind('removeEventListener');
+        tiles = tappedTile = press = null;
+        register();
+      };
+    }
     return register;
   })();
 </script>
```
