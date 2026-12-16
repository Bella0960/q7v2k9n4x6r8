# Stage12 设备与手机适配证据

日期：2026-12-16

## 来源

- 桌面审计服务：`http://127.0.0.1:4188`
- 服务进程：Windows PID `29644`，Node 来自 Doubao sandbox runtime
- 服务目录：Stage11 `dist`（Stage12 第一批补丁尚未重新构建进该 `dist`）
- 真机：MI PAD 4，序列号 `4c68e8d`，Android 8.1 / MIUI Browser / Chrome 61 内核
- 端口转发：`adb reverse tcp:4188 tcp:4188`

## 目录

- `mobile-six/`：320、360、375、390、414、430 六档宽度 × 11 个首屏路由的截图与 `results.json`。自动审计只证明桌面 Chromium 模拟视口无文档级横向溢出、无页面 JS 异常，不代表真机、软键盘、抽屉或弹层通过。
- `settings-v1/`：全局设置 01–13 × 六档宽度首轮截图与原始 JSON。首轮脚本把未激活的横向 `.subpage` 和不足 2px 交集的装饰节点记为越界；这些是审计脚本误报，不是文档横向溢出。
- `settings-smoke/`：修正可见交集判断后，320/390 × 01–13 的复跑截图与 JSON，26/26 无文档级横向溢出。
- `global-settings-57.out`：`STAGE11_MOCK_NOTIFY_GRANT=1` 下全局设置 01–13 功能回归 57/57。
- `backup-account-isolation-75.out`：备份恢复、媒体 Blob、账号隔离、聊天数据隔离等 75/75。
- `wallpaper-theme.out`：壁纸墓碑与主题存储测试 10/10；媒体备份在 `backup-account-isolation-75.out` 中。
- `mi-pad4/`：MI PAD 4 聊天页键盘弹出前后截图。键盘视觉疑点尚未完成单标签、新构建和 CDP 坐标对齐复验，不能标记通过。

## 数据说明

截图来自本地静态服务和测试种子数据，不含真实账号密码、API Key 或所有者真实聊天数据库。
