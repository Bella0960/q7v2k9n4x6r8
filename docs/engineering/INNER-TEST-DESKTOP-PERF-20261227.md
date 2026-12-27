# 12/27 内测：桌面返回卡顿（独立小批）

在字体修复提交 `4a6d119538128d1a5883e500aa18fe3f7081be35` 上继续，保留原 QA 已确认布局和账号边界。

## 实际定位

Chromium Pixel7 390×844 本地构建，4× CPU 降频，合成账号、无付费调用。两次实际桌面→聊天 634/639ms，桌面→设置 826/578ms；聊天→桌面 1070/1213ms，设置→桌面 1042/990ms。返回页面 DOMContentLoaded 805–882ms，而本地 TTFB 只有 14–44ms。CPU profile 发现 `chrome61-compat.js updateViewport` 约 51.9ms 自耗时，`restoreDesktopPage` 约 23.8ms，另有 HTML 解析与布局耗时。证明本地也可复现返回桌面慢；不是单纯网络耗时。

## 有限修复

- 仅在带已存在 `data-mao-desktop-home` 的桌面跳过旧聊天键盘 viewport 测量/事件。桌面本来只使用 `safe-area.js`，源码核对旧事件与 `--mao-kb-inset` 只由旧聊天详情消费；其他页面的兼容逻辑完全保留。
- `saveLayout` 原 CAS 检查照常；当前值与将写入的序列化值完全一致才省略无意义写入。不同值、跨标签冲突、写入失败和读回验证不变。
- 恢复页码时复用 `restoreLayout` 已建的页码控件和监听器；只有需移动才瞬时滚动、页数不匹配才重建控件。页面布局、手势、跨账号隔离、原规则不变。

## 验证

- 原构建的新真实浏览器回归失败：稳定的设置→桌面产生了 2 次无意义布局写入。
- 修改后同一 Chromium / WPE WebKit 两端真实浏览器测试通过：稳定返回布局写入 0，桌面旧 viewport 事件 0，实际安全区高度仍有效，原设置/角色/阅读/Dock聊天返回、刷新、浏览器历史、账号隔离、无效页码保护全通过。
- `node --test tests/default-desktop-layout.test.mjs tests/desktop-network-performance.test.mjs tests/chrome61-css-compat.test.mjs` 48/48；完整本地 Vite 构建通过。未改 SW、私有导航缓存、认证、任何商业支付、原稿设计。
- 这只是剔除当前已证实的三处冗余工作，不宣称全站、物理真机或低速网络均达到一秒；HTML 解析和真实网络服务仍须进一步专项测量。

等待协调者在精确合成候选上完整门禁复验，未发布。
