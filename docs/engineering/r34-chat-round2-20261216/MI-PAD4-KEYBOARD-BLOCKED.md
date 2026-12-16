# MI PAD 4 键盘遮挡复验（未通过）

时间：2026-12-16
设备：MI PAD 4，序列号 `4c68e8d`，Android 8.1.0 / SDK 27，MIUI Browser `10.4.8`
地址：`http://127.0.0.1:4410/chat/chat/chat-detail.html?id=keyboard-check`（通过 `adb reverse tcp:4410 tcp:4410` 访问本机静态构建）

## 复现路径

1. 打开上述聊天详情页。
2. 竖屏点击底部 `Write something...` 输入框。
3. 系统软键盘弹出。
4. 强制刷新页面后重复一次，结果相同。

## 实际结果

键盘弹出后，底部输入条、`GEN`、`SEND` 均被键盘完全遮挡；页面只留下消息区和键盘。

证据：

- `device/mi-pad4-portrait-composer-before-keyboard.png`：键盘弹出前输入条可见。
- `device/mi-pad4-portrait-keyboard-blocked.png`：键盘弹出后输入条不可见。

## 已排除

- 4410 静态服务返回的是当前 `dist`，响应为 `Cache-Control: no-store`。
- Playwright 移动视口模拟中，`visualViewport` 控制器绑定、输入框和 GEN/SEND 可见性断言通过；但该模拟不能替代旧版 MIUI Browser 真实软键盘行为。
- 本轮未操作所有者日常手机，未修改系统代理；临时旋转设置已恢复为原值。

## 给后续修复的定位建议

优先检查 `chat/chat/chat-detail.html` 末尾的 `#mao-chat-keyboard-controller` / `#mao-chat-keyboard-viewport`：

1. MIUI Browser 10.4.8 对 `interactive-widget=resizes-content`、`visualViewport` 事件和 `env(keyboard-inset-*)` 的支持可能不完整。
2. 需要在真实 Android WebView/旧 Chromium 上确认 `window.innerHeight`、`visualViewport.height`、输入框 `getBoundingClientRect()` 与键盘高度变化。
3. 不能只依赖现代浏览器的视口 resize；可能需要在 `focusin`、`focus`、`touchstart` 后用可滚动容器底部 padding 或 transform 做旧内核兜底，并在键盘收起后恢复。
4. 修复时不得改变 R21 定稿输入区视觉，不得清空聊天记录或修改消息存储。

横屏真机键盘路径本轮未完成：返回操作先关闭了聊天详情，后续标签点击未重新进入输入页；不能标记为通过。
