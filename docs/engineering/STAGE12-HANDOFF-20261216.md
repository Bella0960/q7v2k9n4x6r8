# MAOMAO Stage12 远程接手说明（2026-12-16）

本说明供另一台电脑、ChatGPT Work、Codex 或云端 Agent 直接接手。不要假设它能访问 Windows D 盘；先以 GitHub 远端分支和本仓库文档为准。

## 1. 当前唯一施工目标

- 主仓库：`Bella0960/q7v2k9n4x6r8`
- 总控 issue：`Bella0960/web-runtime-lab#10`
- Stage11 Draft PR：#653，不要覆盖、不要合并。
- Stage12 独立分支：`fix/mao-stage12-device-stability-20261216`
- 指定 Stage12 基线：`fab513dd0ecbc1688b26ed32033b4158857e7925`
- 目标分数：95/100；当前报告建议暂记 91/100，未签收。
- 最新完整报告：`docs/engineering/STAGE12-DEVICE-STABILITY-REPORT-20261216.md`
- 执行日志：`docs/engineering/EXECUTION_LOG.md` 末尾 Stage12 段。
- 证据目录：`docs/engineering/stage12-device-evidence/`

## 2. Windows 现场

负责人要求保留电脑和 D 盘工作区，不得关机、删除或清理。

- 固定工作树：`D:\MAOMAO\worktrees\mao-stage11-mobile`
- 主仓库：`D:\MAOMAO\repo`（仍有其他分支和未提交 cafe 改动，禁止 reset/clean/checkout 覆盖）
- Node：`v22.23.2`，npm：`10.9.8`
- 本地审计服务：`http://127.0.0.1:4188`
  - PID：`29644`
  - 来源：`D:\MAOMAO\cache\stage11-mobile\serve-dist.mjs`
  - 根目录：Stage11 `dist`，**不包含 Stage12 源码补丁的新构建**。可用于纯 CSS/布局审计，不能作为壁纸/语音运行时新构建证据。
- ADB：`C:\Users\32770\AppData\Local\Android\Sdk\platform-tools\adb.exe`
- MI PAD 4：`4c68e8d`，`adb reverse tcp:4188 tcp:4188` 已配置。
- Windows 工作树有一个未跟踪目录 `downloads/`，不是本阶段成果，不要提交、删除或清理。

Windows 已知提交：

```text
673cceee751ea731a8f15a442f04682e62ee46c9  docs(stage12): save mobile settings and device evidence
65d8c92dd3676bd1b3f33df2a9ec57e4e0e6e688  test(stage12): audit settings mobile geometry
94d86d25f414b1b96e79026ff0c550a91f6418cf  fix(stage12): prevent deleted wallpaper legacy resurrection
```

Windows 第一提交的父提交是 `cb71c4181...`（Stage11 文档 tree 等价提交），不是精确 `fab513d` Git 历史；云端曾基于 `fab513d` 推送 `f980072e...`。同步时必须核对产品 tree，不得用 `reset --hard`、强制覆盖或重复应用累计父补丁。

## 3. 云端/Linux 现场

此前使用目录：

```text
/home/user/mao-work/stage11-mobile-remote
/home/user/mao-work/stage12-sync/
```

云端有 GitHub 网络和 Git 凭据；Windows 直连 GitHub 可能 `Connection was reset`。本阶段已通过“Windows `git format-patch -o` 生成原始 UTF-8 补丁 → zip 上传 → 云端 `git am --3way`”完成同步。注意不要用 PowerShell `>` 直接重定向 `git format-patch`，避免控制台编码把提交内容转码。

云端已推送：

```text
f4c5cb5ea316ec837bde3b6f4711021ad32425dc  docs(stage12): add device stability handoff
fd972766                                  docs(stage12): save mobile settings and device evidence
818123da                                  test(stage12): audit settings mobile geometry
f980072e866e602ac2ac72b789173bfc21610328  fix(stage12): prevent deleted wallpaper legacy resurrection
fab513dd0ecbc1688b26ed32033b4158857e7925  指定基线
```

最后一次远程状态以 `git ls-remote origin fix/mao-stage12-device-stability-20261216` 为准。禁止把 API Key、密码、真实聊天记录、账号数据、`.env`、密钥或完整用户备份上传 GitHub。

## 4. 精确恢复命令

### Windows 检查

```powershell
Set-Location -LiteralPath 'D:\MAOMAO\worktrees\mao-stage11-mobile'
git status --short
git branch --show-current
git log --oneline -5
```

### 复跑 Stage12 Node 测试

```powershell
Set-Location -LiteralPath 'D:\MAOMAO\worktrees\mao-stage11-mobile'
node --test tests/stage12/wallpaper-delete-tombstone.test.mjs
node --test tests/backup-modules.test.mjs tests/media-backup.test.mjs tests/account-storage-isolation.test.mjs tests/chat-data-isolation.test.mjs
```

### 复跑设置功能套件

当前 4188 服务仍在时：

```powershell
Set-Location -LiteralPath 'D:\MAOMAO\worktrees\mao-stage11-mobile'
$env:STAGE11_BASE='http://127.0.0.1:4188'
$env:STAGE11_MOCK_NOTIFY_GRANT='1'
node tests/stage11/stage11-global-settings-suite.mjs
```

不设置 `STAGE11_MOCK_NOTIFY_GRANT=1` 时，无头 Chromium 通知权限可能被拒，04 推送开关会保持 false；这是测试前置条件，不是产品回归。

### 复跑六宽度设置几何审计

```powershell
Set-Location -LiteralPath 'D:\MAOMAO\worktrees\mao-stage11-mobile'
$env:STAGE12_BASE='http://127.0.0.1:4188'
node tests/stage12/stage12-settings-audit.mjs 'D:\MAOMAO\cache\stage12-settings-audit-next'
```

脚本默认六档：320×568、360×800、375×812、390×844、414×896、430×932。

### 构建新 dist

```powershell
Set-Location -LiteralPath 'D:\MAOMAO\worktrees\mao-stage11-mobile'
npm run build
```

若旧静态服务占用文件导致 Windows 文件锁，先确认 PID `29644` 确为本阶段临时静态服务，再只停止该进程；不要关闭负责人其他程序。构建后可重新启动静态服务，脚本参考 `D:\MAOMAO\cache\stage11-mobile\serve-dist.mjs`，但需把 ROOT 指向当前 Stage12 `dist` 并生成/读取对应 release。

### MI PAD 4 检查

```powershell
$adb='C:\Users\32770\AppData\Local\Android\Sdk\platform-tools\adb.exe'
& $adb devices -l
& $adb reverse --list
& $adb shell screencap -p /sdcard/stage12.png
& $adb pull /sdcard/stage12.png .\stage12.png
```

设备浏览器有多个历史标签。键盘复验前先关闭重复聊天标签，只保留一个目标页；否则 CDP target 与截图可能不对应。

## 5. 下一轮执行顺序

1. **远程闭环**：分支和证据已推送，Draft PR 为 [#654](https://github.com/Bella0960/q7v2k9n4x6r8/pull/654)（base `fix/mao-stage11-mobile-20261216`）；总控 #10 只发布有证据支撑的回执和阻塞清单。
2. **新构建验证**：`npm run build`，跑资源版本、PWA 导航、Chrome61 锁和基础浏览器套件。
3. **MI PAD 4 键盘**：单标签打开新构建，验证竖屏/横屏输入框跟随键盘；优先复用现有 viewport/native-feel/input-dock 适配，不另建系统。
4. **手机页面补审**：设置二级页、聊天抽屉、长按菜单、语言/世界书中置浮层、赴约、日记、小说工坊、记忆空间和底部安全区。
5. **新版视觉接管**：对照 `D:\MAOMAO\handoff\approved-design-sources\MAOMAO-approved-design-sources\APPROVED\V19-R21.html` 及各签收原件；缺原件先登记，不猜稿、不生图。
6. **真实功能**：聊天发送/撤回/删除/引用/转发、设置保存读取、世界书、朋友圈、赴约/日记/小说工坊；缺 Key/账号/授权标 BLOCKED。
7. **PWA/弱网/资源**：安装、独立启动、刷新升级、断网恢复、定时器/监听器/Blob/音频/落雪释放。
8. **总控回执**：只有在实际验证后向 `web-runtime-lab#10` 汇报分支、HEAD、PR、测试、真机结果和阻塞；不得把 HTTP 200、静态契约或桌面模拟说成真机通过。

## 6. 明确未完成/阻塞

- MI PAD 4 键盘截图存在视觉疑点，根因未确认。
- 六宽度审计主要是首屏静态几何，不覆盖软键盘、抽屉、弹层、二级页全部交互和横竖屏状态保持。
- 320×568 桌面矮屏可纵向滚动，但首屏密度较紧；涉及已签收桌面布局，未擅自修改。
- 新版界面与旧入口全量排查未完成。
- 真实 AI、云备份、推送、语音、群音视频、PWA 安装升级和弱网未完成。
- Windows 与云端提交 SHA 不同；产品代码差异已通过补丁同步，`f980072e..f4c5cb5e` 无 `shared/`、`chat/` 运行时代码差异，下一轮仍建议在 Windows 做一次 tree 复核。
- Draft PR [#654](https://github.com/Bella0960/q7v2k9n4x6r8/pull/654) 已创建；总控 #10 回执以实际评论结果为准。
- 最终 Stage12 交接压缩包不是必需交付物；证据目录已直接进入 Git，避免再生成一份可能过期的大压缩包。

## 7. 授权红线

允许：已确认 Bug 的最小修复、响应式/兼容性修复、资源生命周期优化、签收原件正确接入、测试、独立分支提交和推送。

禁止未经所有者批准：合并 `main`、部署 QA/生产、修改 Worker、破坏性数据迁移、删除用户数据、修改已签收视觉母版、放宽测试/缓存/PWA 门禁、关闭 Service Worker、修改设备全局代理、使用模拟结果冒充真实服务或真机通过。
