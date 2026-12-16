# MAOMAO Stage12 设备稳定性施工报告（2026-12-16）

## 结论

本阶段没有达到 **95/100 签收线**，不建议签收，也未合并 PR #653。

已完成的是两个可验证的局部稳定性修复、设置 01–13 手机几何/功能复核、存储备份链路回归，以及 MI PAD 4 软键盘疑点取证。真机键盘、PWA、弱网、真实 AI/云服务和完整新版视觉接管仍未闭环。

按当前证据，建议暂记 **91/100**：Stage11 的 90 分基础上增加存储删除一致性、语音状态释放和可复跑审计证据；但 MI PAD 4 键盘疑点、Stage12 新构建/真机回归缺失、完整页面与视觉母版核对未完成，不能给到签收分。

## 基线与分支

- 主仓库：`Bella0960/q7v2k9n4x6r8`
- 唯一总控：`Bella0960/web-runtime-lab#10`
- Stage11 候选 PR：#653，基线分支 `fix/mao-stage11-mobile-20261216`
- 指定基线：`fab513dd0ecbc1688b26ed32033b4158857e7925`
- Stage12 分支：`fix/mao-stage12-device-stability-20261216`
- Windows 工作树：`D:\MAOMAO\worktrees\mao-stage11-mobile`
- 已确认的 Windows 提交：
  - `94d86d25f414b1b96e79026ff0c550a91f6418cf`：壁纸删除复活、IDB 连接释放、语音状态修复和测试
  - `65d8c92dd3676bd1b3f33df2a9ec57e4e0e6e688`：设置几何审计脚本与执行日志
  - `673cceee751ea731a8f15a442f04682e62ee46c9`：审计证据、测试输出和执行日志
- 云端推送提交：
  - `f980072e866e602ac2ac72b789173bfc21610328`：基于精确基线 `fab513d` 的第一批产品修复。
  - `818123da...`、`fd972766...`、`f4c5cb5ea316ec837bde3b6f4711021ad32425dc`：同步设置审计、证据、报告和交接。
- 云端 `f4c5cb5e` 已复跑壁纸 4/4 与备份/账号/聊天隔离 75/75；`f980072e..f4c5cb5e` 未再改变 `shared/` 或 `chat/` 产品运行时代码。Windows 与云端提交 SHA 因父历史/日志同步方式不同而不同，最终接手以云端 tree 和本报告为准；仍建议下一轮在 Windows 用 `git diff` 对一次工作树。

## 实际修复

### 1. 壁纸删除后旧 localStorage 复活

文件：`shared/js/wallpaper-store.js`

- 增加按 key 的删除代次、当前会话删除屏障和持久墓碑 `maomao_wallpaper_deleted_v1`。
- IndexedDB 删除事务成功，或浏览器无 IndexedDB 而以 localStorage 为主存储时，才清理旧 localStorage 并写墓碑。
- IndexedDB 打开失败、blocked 或删除事务失败时不写持久墓碑，不把失败谎报成功。
- 迟到的 legacy→IDB 迁移若发生在删除之后，会回清刚迁移的副本。
- 用户通过 `saveByKey()` 明确保存新壁纸后清除对应墓碑。
- 补 `versionchange` 主动关闭和 blocked/不可用错误码。

### 2. 专用存储连接释放

文件：`shared/js/phone/phone_storage.js`

- 仅给 `maomao-summary-guard-v1` 连接补 `versionchange` 关闭和 `db.close()` 异常保护。
- 未重写既有聊天历史、事务、账号 scope、损坏恢复和配额系统。

### 3. 模拟语音切换状态残留

文件：`chat/chat/chat-detail.html`

- 增加 `activeVoiceWave` 与 `resetVoiceWave()`。
- 连续切换不同语音气泡时复位上一条 `data-playing`、`i.on` 和定时器。
- 自然播完和 `pagehide` 清理动画状态。
- 语音仍使用既有“时长选择 + 文本模拟”方案，未接入真实录音。

### 4. 设置手机审计工具

新增：`tests/stage12/stage12-settings-audit.mjs`

支持六档宽度逐页打开全局设置 01–13，记录 shadow host、滚动容器、文档宽度、可视交集越界元素、错误和截图。

## 验证结果

| 项目 | 结果 | 说明 |
|---|---:|---|
| 壁纸墓碑测试 | 4/4 PASS | 删除后 legacy 不复活、新保存清墓碑、无 IDB 删除、删除失败不写假墓碑 |
| Stage12 第一批联动 Node 测试 | 99/99 PASS | 聊天原子写、选择删除、配额、主存储 guard、壁纸等 |
| R91 聊天 UI 契约 | 30/30 PASS | 第一批修改后执行 |
| 全局设置 01–13 | 57/57 PASS | 需 `STAGE11_MOCK_NOTIFY_GRANT=1` 模拟无头通知授权；断言未放宽 |
| 备份/账号/聊天隔离 | 75/75 PASS | 备份模块、媒体 Blob、账号 scope、跨账号切换、聊天数据隔离 |
| 壁纸/主题测试 | 10/10 PASS | 主题迁移和 Stage12 墓碑；媒体备份计入 75 项 |
| 六宽度 × 11 路由首屏审计 | 66/66 无文档横向溢出 | 320/360/375/390/414/430；仅桌面 Chromium 模拟首屏 |
| 设置六宽度 × 01–13 | 首轮 78 页无文档横向溢出 | 审计脚本误报已修正；修正后 320/390 smoke 26/26 |

以上不是 Android 真机、PWA、弱网或真实服务通过证据。

## 真机与外部阻塞

### MI PAD 4

ADB 实测在线：`4c68e8d product:clover model:MI_PAD_4`，`adb reverse tcp:4188 tcp:4188` 存在。

真机截图位于 `docs/engineering/stage12-device-evidence/mi-pad4/`。点击聊天输入框后软键盘弹出，截图显示输入条贴近/疑似被键盘遮挡。由于设备浏览器存在多个历史聊天标签，CDP target 与当前可见标签未能稳定一一对应，尚未确认根因，也未盲改 CSS。

下一轮必须：

1. 关闭重复聊天标签，只保留一个干净标签。
2. 重新构建包含 Stage12 JS 修改的 `dist`。
3. 用 `adb reverse` 打开新构建聊天页。
4. 分别在竖屏/横屏点击输入框，截图并通过 CDP 对齐 `visualViewport`、`#chat-form`、`#chat-input` 和键盘高度。
5. 验证输入文字、发送、收起键盘、横竖屏切换和页面返回。

### 未完成验收

- 360/375/390/393/412/430 真机手机验收：NOT VERIFIED。
- 设置二级页中的子页、弹层、抽屉、键盘和滚动交互：仅自动化打开一级 shadow 页面，未全部人工真机验收。
- 赴约、日记、小说工坊、记忆空间及其他独立应用的完整交互：未完成。
- V19 R21 SEND 双区、返回键/名称分离、侧滑抽屉、对话头像名称、长按菜单、中置浮层、羽化背景、默认灰头像等视觉逐项核对：未完成。
- 新版设置跳旧二级页、旧入口残留：未完成全量入口排查。
- 聊天撤回/删除/引用/转发/翻译/红包/投票/接龙/群管理等真实交互：未完成。
- PWA 安装、独立启动、刷新升级、JS/CSS 409、Chrome 61 回归、弱网断网恢复、连续运行资源：未完成。
- 真实 AI Key、云账号、备份恢复、语音和群音视频：缺凭据/授权，BLOCKED 或 NOT VERIFIED。

## 授权边界遵守情况

- 未合并 `main`，未部署 QA/生产，未修改 Worker。
- 未清空聊天记录、角色记忆、图片、音乐、壁纸或账号数据。
- 未修改已签收视觉母版，未自行生成替代页面或图片。
- 未关闭 Service Worker、放宽缓存/版本门禁或修改设备全局代理。
- Windows 主仓库 `D:\MAOMAO\repo` 未执行 reset/clean；Stage12 工作树未覆盖 PR #653。

## 下一轮最高优先级

1. 云端分支与证据已推送，Draft PR 和总控回执以 GitHub 实际创建结果为准；若 PR 表单未由所有者提交，下一轮先用 `gh pr list --head fix/mao-stage12-device-stability-20261216` 检查，避免重复创建。
2. `npm run build`，重启/使用新构建静态服务，完成资源版本和基础浏览器回归。
3. 单标签复验 MI PAD 4 软键盘；若确认 `#chat-form` 未跟随 `visualViewport`，优先复用现有键盘/viewport 适配模块做最小修复。
4. 用真机或 Android 手机视口补齐设置二级页、聊天抽屉、中置浮层、赴约/日记/记忆/小说工坊。
5. 对照 `V19-R21.html` 与各签收原件做视觉接管核对；缺原件只登记，不猜稿。
6. 完成后再更新分数和总控 #10 回执；不得把当前 Node/桌面模拟结果表述为真机签收。

## 远程保存状态

- 远端分支：`origin/fix/mao-stage12-device-stability-20261216`
- 最终报告提交后的 HEAD 以 `git rev-parse HEAD` 和 GitHub 分支页面为准；本文件随最后一次文档提交更新。
- 证据已进入 `docs/engineering/stage12-device-evidence/`，包含六宽度首屏截图、设置 smoke 截图、测试输出和 MI PAD 4 键盘疑点截图。
- Draft PR：[#654](https://github.com/Bella0960/q7v2k9n4x6r8/pull/654)，base 为 `fix/mao-stage11-mobile-20261216`。
- 总控回执：发布到 `Bella0960/web-runtime-lab#10`；若评论失败，以本报告和 PR 描述作为可复制回执。
- 本阶段没有真实 Android 手机验收、PWA 安装/升级、弱网恢复或真实 AI/云服务通过结果；这些项目保持 NOT VERIFIED/BLOCKED，不能为了达到 95 分改标通过。
