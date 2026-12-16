# MAOMAO Stage 11 移动优先施工交接（2026-12-16）

本文件供下一个 ChatGPT Work / Codex / AI 窗口直接接手。**本轮候选自评 90/100，未达 95 分，未签收。** 不得把本文中的 `NOT VERIFIED` / `BLOCKED` 写成 PASS。

## 1. 当前现场（2026-12-16）

- 仓库：`Bella0960/q7v2k9n4x6r8`（GitHub，公开仓库；禁止上传 API Key、密码、真实聊天记录与隐私）
- 本地 worktree：`D:\MAOMAO\worktrees\mao-stage11-mobile`
- 分支：`fix/mao-stage11-mobile-20261216`
- 基线：`fix/mao-chrome61-stage10-20261215` / `dfc1ad171df4c3cfa1a3924bda643c046ec7432f`
- 运行时代码基线：`7441dcf1ac59d7d5359833f939ecd6ebc2655658`
- 当前远端 HEAD（2026-12-16 完成远程保存）：`12ee127d2e2b85d540e529359963bdfa10071e71`（`docs` 提交），其父为 `c8645c4`（`test` 提交）；内容等价于 Windows 本地 `cb71c4181` / `acd3fbe93`（两对提交 tree 哈希完全一致：`aa2f70c201a68c4b40fbffa8cfa607acd5c64518` / `4996d1ab9e1ad575a0fb10e17884cf52ee2c422e`）
- 工作区状态：代码、测试与文档已全部提交，无未提交的产品源码修改；Windows 因 GitHub 连接被重置无法 fetch，本地分支暂时显示 ahead 2，但 tree 内容与远端完全一致；恢复网络后执行 `git fetch origin fix/mao-stage11-mobile-20261216 && git reset --soft origin/fix/mao-stage11-mobile-20261216` 即可对齐提交指针（保留工作区）
- 旧 v1 候选：`fix/mao-stage11-20261216` HEAD `68efb6c89f92fc2ae87b4af3e172d17dd54149eb`，Draft PR #652（勿合并，勿覆盖）；本移动分支从该提交切出，已包含 v1 提交
- 本移动分支 Draft PR：https://github.com/Bella0960/q7v2k9n4x6r8/pull/653 （base `fix/mao-chrome61-stage10-20261215`，未合并、未部署）
- 本地未提交/未推送：无产品源码未提交；本地两个提交已等 tree 同步为远端 `c8645c4` / `12ee127` 并推送
- 最终测试构建 Release：`40981455999b54be4f3125a4`（源码至 `9151248`；`16953ce`、`c8645c4`、`12ee127` 仅测试/文档/证据）
- 证据目录：`docs/engineering/stage11-mobile-evidence/`（测试 `.out`/`.json`、关键截图 `screenshots/`、完整 zip `Stage11-mobile-evidence-20261216.zip`、测试服务器 `serve-dist.mjs`）
- 报告：`docs/engineering/STAGE11-MOBILE-CANDIDATE-REPORT-20261216.md`；旧 v1 报告保留于 `docs/engineering/STAGE11-CANDIDATE-REPORT-20261216.md`

## 2. 环境、依赖与恢复施工

### 已知运行环境

- Windows 本机（唯一可访问 D 盘与 ADB 的环境）：`D:\MAOMAO`，Node `v22.23.2` / pwsh `7.6.4`，worktree 依赖在 `node_modules`（Playwright `^1.64.1`）
- 云主机 `vm`（Linux，在线）：可用于 GitHub 推送、克隆与历史产物 `/home/user/mao-work/`；其中有本地分支的云端克隆 `/home/user/mao-work/stage11-mobile-remote`（仅用于同步推送，最新提交以远端为准）
- 本地 4188 测试服务：`D:\MAOMAO\cache\stage11-mobile\serve-dist.mjs`（读取 `dist/pwa-release.json`，注入 account meta 与 `/shared/js/mao-account-scope.js`，带 `mao_rev` 版本契约；已复刻一份到 `docs/engineering/stage11-mobile-evidence/serve-dist.mjs`）
- ADB：`C:\Users\32770\AppData\Local\Android\Sdk\platform-tools\adb.exe`；MI PAD 4 设备 `4c68e8d`；`adb reverse tcp:4188 tcp:4188`；浏览器 `com.android.browser/.BrowserActivity`（MIUI Browser 10.4.8，Chrome 61 内核，真机 CSS 视口 600×841 竖屏）
- 本地 4188 服务启动：
  ```powershell
  cd D:\MAOMAO\cache\stage11-mobile
  node serve-dist.mjs
  ```
- 构建：
  ```powershell
  cd D:\MAOMAO\worktrees\mao-stage11-mobile
  npm run build
  ```
  构建后需重启 4188 服务，使 `pwa-release.json` 的 Release 更新。`dist` 为 gitignored 构建产物，不在仓库中；可随时重建。

### 从 GitHub 恢复

```powershell
git clone https://github.com/Bella0960/q7v2k9n4x6r8.git
cd q7v2k9n4x6r8
git fetch origin fix/mao-stage11-mobile-20261216
git checkout fix/mao-stage11-mobile-20261216
git pull --ff-only origin fix/mao-stage11-mobile-20261216
npm ci
npm run build
```

若本地 D 盘 worktree 存在，优先复用，不要覆盖 `D:\MAOMAO\repo`（其中 `arch/core-integration-20261206` 有 cafe 未提交改动，禁止 reset/clean/覆盖）。

### 如何运行测试

```powershell
cd D:\MAOMAO\worktrees\mao-stage11-mobile
$env:STAGE11_BASE='http://127.0.0.1:4188'
$env:STAGE11_OUT='D:\MAOMAO\cache\stage11-mobile\final-suites'
# 全局设置 04 在 Windows 无头 Chromium 需要模拟通知已授权（断言不变）
$env:STAGE11_MOCK_NOTIFY_GRANT='1'
node --test tests/chrome61-css-compat.test.mjs tests/r91-chat-ui-contract.test.mjs tests/global-statusbar-wiring.test.mjs tests/theme-store-expansion.test.mjs tests/group-social-settings-contract.test.mjs tests/npc-qa-integration.test.mjs tests/chat-data-isolation.test.mjs tests/market-collection.test.mjs
foreach($s in 'stage11-chat-private-suite.mjs','stage11-chat-group-suite.mjs','stage11-chat-pay-suite.mjs','stage11-chat-music-suite.mjs','stage11-chrome61-locks-suite.mjs','stage11-chat-settings-suite.mjs','stage11-global-settings-suite.mjs','stage11-viewport-suite.mjs'){ node "tests\stage11\$s" }
node tests\stage11\stage11-mobile-audit.mjs D:\MAOMAO\cache\stage11-mobile\final-suites\mobile-six
node tests\stage11\stage11-perf-smoke.mjs
```

## 3. 当前任务清单与状态

| 任务 | 状态 | 说明 |
|---|---|---|
| 01 手机六尺寸适配 | PASS（模拟） | 360/375/390/393/412/430 × 11 页，66/66，66 截图；真机 NOT VERIFIED |
| 02 新版界面全面接管 | PARTIAL | 主入口 11 类新版成立；旧二级页缺签收原件仍可达，待所有者裁定 |
| 03 旧版入口清理 | BLOCKED | 不得猜稿/删已有功能；缺件清单见第 5 节；多份测试锁死旧入口 |
| 04 聊天 V19 功能 | PASS（假 Provider） | 私聊 25/25、群聊 32/32、红包转账 12/12、听歌 10/10、Chrome61 锁 8/8；真实 AI Key NOT VERIFIED |
| 05 设置 01–13 | PASS（真实存储） | 聊天设置 27/27、全局设置 57/57；真实云/语音/探活边界 BLOCKED / NOT VERIFIED |
| 06 性能 | PARTIAL | 最终构建 390 首页 1 次 78ms、详情 1 次 87ms、列表 0 长任务；DOM 稳定；强制 GC 后 Heap 稳定；真机性能 NOT VERIFIED，无严格同提交正式 before/after |
| 07 平板适配 | PASS（模拟）+ MI PAD 4 竖屏部分真机 | 600/768/834/1024 及横屏全视口套件 610/610；MI PAD 4 竖屏 600×841 已修旧内核布局；横屏/软键盘/安全区真机 NOT VERIFIED |
| 08 整机回归 | PARTIAL（90/100，未签收） | 未达 95，不伪造通过，见报告 |
| 09 GitHub 远程保存 | 完成（本分支代码/测试/文档/证据已推送；PR 见 GitHub） | 见第 4 节 |
| 10 交接说明 | 本文 | 已更新 `docs/engineering/EXECUTION_LOG.md` |

## 4. 分支、提交与 GitHub 保存

- 远端分支：`origin/fix/mao-stage11-mobile-20261216`
- 本分支关键提交：
  - `0ff1a32545d09b5b60f3fcf9735a959625e1b1a1` 手机浅色/日记/设置外壳/赴约样式修复
  - `4b9f94e05136a6df8fed136347e15efcbd2d693f` Chrome61/MIUI CSS 构建期与运行时回退 + settings host 定位
  - `91512489dea4f719daec6ef2e835489a96207866` V19 加号面板旧内核遮罩回退 + CSS 单测
  - `16953ce14` 可移植 Stage 11 浏览器回归套件（8 个 suite）
  - `c8645c4` 六尺寸手机审计 `stage11-mobile-audit.mjs`、性能 smoke `stage11-perf-smoke.mjs`、全局设置通知权限测试环境支持（与 Windows `acd3fbe93` tree 一致）
  - `12ee127` 候选报告、交接文档、执行日志、`docs/engineering/stage11-mobile-evidence/` 证据与截图 zip（与 Windows `cb71c4181` tree 一致）
- 旧 PR #652 仍为旧 v1 分支，不合并；本移动分支 Draft PR 为 https://github.com/Bella0960/q7v2k9n4x6r8/pull/653 （base `fix/mao-chrome61-stage10-20261215`）。
- 远程保存范围：源码修改、分支提交、`tests/stage11/` 测试文件、`.out`/`.json` 测试结果、66+36 张完整截图与关键截图 zip、原件哈希记录、报告与交接文档；未上传凭据/真实聊天记录/隐私。
- Windows 本地因网络 `Connection was reset` 无法直接 push；已通过 `FileBatchUpload` 投递压缩包到云主机 `vm`，在 `/home/user/mao-work/stage11-mobile-remote` 还原、按相同内容提交并推送。恢复网络后 Windows 本地执行 `git fetch` 对齐即可。

## 5. 原件清单、SHA-256 与缺件

签收原件目录：`D:\MAOMAO\handoff\approved-design-sources\MAOMAO-approved-design-sources\`

- `README.txt` — `10a9128fe7ec6a8bd54f9f5f510a23943ac7b7d53b5329be4a91a83270b149a8`
- `APPROVED/V19-R21.html` — `8be45233c18aaedc86433c1cad09c619b050268137c9cee10e5e9a694f5609ab`（聊天母版，视觉冻结）
- `APPROVED/diary-v19-hidden-functions-v4.html` — `65e9d153afab0e22fc95ba8846cf63561b04715f69306c06a0d6db4d6d0bfe29`
- `APPROVED/offline-cinematic-v10-sidebar-v5.html` — `382f8f9098ed0d952e65babbfe76b8dc478a6797b78033178981e05ac61a6713`
- `APPROVED/appearance-display-v19-cold-mist-v4-icon-only.html` — `5a69f816d75ff230b3cb8780ba78ea1859a0554b2e003ca3ddd9762d2324c7ca`
- `REFERENCE_ONLY_NOT_APPROVED/system-terminal-settings-integrated-v10.5-native.html` — `0d6a6933a6a924267e9e2f7821a6efa05bf37dfa897bef77444c2c2f8418c62f`（未批准，禁止直接集成）
- `REFERENCE_ONLY_NOT_APPROVED/system-terminal-settings-v10.5-audit-manifest.json` — `1f6b821d26da410e9d73899972849b6637a3dcda28efa1659618d520003156d7`
- 额外来源：`D:\MAOMAO\handoff\mao-memory-original-plus-v5.html` — `4766f0d9d3465b74197ec034b5efb4a0190e9799b6737a0b874b838c17ecc1e9`；`D:\MAOMAO\handoff\settings-r3-incoming\MAOMAO-settings-R3-handoff.zip` — `b008544ad6fa088bc72a11a89477b78958aa75346fed4e760531969d23204e14`

**缺签收原件的旧二级页（不得猜稿）**：`/chat/moments/my-moments.html`、`/profile/edit-profile.html`、`/chat/shake/shake.html`、`/chat/contacts/real-friends.html`、`/chat/contacts/npc-friends.html`、`/chat/chat/files.html`、`/worldbook/mask/mask.html`、wallet/music 等旧壳。需要所有者提供原件或裁定隐藏/替换入口；当前被多份既有测试锁定，禁止在未授权下删除或改写测试。

## 6. 已完成与未完成

**已完成并验证**
- 手机六尺寸全页面布局模拟审计 66/66；全视口套件 610/610。
- MI PAD 4 真机 Chrome 61 内核 CSS 兼容修复：首页网格、设置 launchpad/shadow/滚动、联系人/列表/我的/朋友圈/日记/记忆/赴约/V19 聊天详情（截图与探针记录）。
- V19 聊天、红包转账、听歌、群聊管理、聊天设置、全局设置 01–13、Chrome61 锁回归；131 个契约测试。
- 最终构建性能 smoke：390 首页/详情 Long Task 约 78–87ms，列表 0；切页 DOM 稳定，GC 后 Heap 稳定。
- 远程分支、测试、完整截图 zip、报告与交接文档。

**未完成 / NOT VERIFIED / BLOCKED**
- Android 手机 6 尺寸真机（360/375/390/393/412/430）、软键盘、安全区、全页面真机触控与滚动。
- MI PAD 4 横屏 960×600、软键盘、安全区、逐项触摸、弹层越界、刷新恢复、真机性能/落雪 CPU；最终 `.98` 面板真机点击复测未成功。
- 真实 API Key 的 AI 对话/改写/翻译/自动聊天/红包回应；真实云账号、设备配对、云端诊断、语音预览；真实群通话音视频与权限；真实多账号云端隔离；多选转发、V19 翻译语言选择、群邀请/转让群主/退群/群背景、听歌跨设备同步。
- 缺原件旧二级页的接管/清理（需所有者裁定）。
- 严格同提交 4191/4190 性能 before/after（当前为同构建 smoke + 旧 v1 报告历史数据）。
- 未达到 95 分签收：当前 90/100，候选未签收。

## 7. 下一步精确命令

1. 重新确认现场与干净状态：
   ```powershell
   cd D:\MAOMAO\worktrees\mao-stage11-mobile
   git status -sb
   git log --oneline -6
   ```
2. 重建并重启服务：
   ```powershell
   npm run build
   Get-NetTCPConnection -LocalPort 4188 -State Listen -ErrorAction SilentlyContinue | Select-Object OwningProcess
   # 确认并停止旧的 serve-dist.mjs 进程后：
   cd D:\MAOMAO\cache\stage11-mobile
   node serve-dist.mjs
   ```
3. 真机（若 MI PAD 4 仍连接）：
   ```powershell
   $adb='C:\Users\32770\AppData\Local\Android\Sdk\platform-tools\adb.exe'
   & $adb devices
   & $adb -s 4c68e8d reverse tcp:4188 tcp:4188
   & $adb -s 4c68e8d shell am start -a android.intent.action.VIEW -d 'http://127.0.0.1:4188/device-seed.html?seed=1&to=%2Fchat%2Fchat%2Fchat-detail.html%3Fid%3Dstage11Role' -n com.android.browser/.BrowserActivity
   ```
   `device-seed.html` / `device-probe*.html` 为构建目录临时探针（gitignored），如重建丢失可在 `dist` 重新放置或直接用普通路由测试。
4. 待所有者/具备条件后继续：提供 7 个缺件新版原件或批准入口策略；提供隔离测试真实 AI/云/语音凭据；完成手机与平板真机全项验收；针对 390 首页剩余 78ms 长任务做严格同环境 before/after；再评估 95 分签收与 QA 提交流程。

## 8. 风险与授权边界

- 禁止未批准合并 main、部署 QA/生产、修改 Worker、破坏性数据迁移、修改已签收视觉原稿、删除已有功能或放宽有效测试断言。
- `D:\MAOMAO\repo`（`arch/core-integration-20261206`，含 cafe 未提交改动）与正式数据禁止 reset/clean/覆盖。
- 真机未测项必须继续标记 `NOT VERIFIED`；无凭据项标记 `BLOCKED`；HTTP 200/页面打开/静态契约通过不当作真实功能通过。
- 新发现的兼容问题：MIUI Browser 10.4.8 为 Chrome 61 内核，缺 `inset`/`gap`/`env`/`backdrop-filter`；本轮通过 `scripts/transpile-chrome61.mjs` 与 `shared/js/compat/chrome61-compat.js` 兜底，后续改样式后必须重建并确认 `transpile-report.json` 统计和真机效果，不要把兼容修复当成视觉改版。