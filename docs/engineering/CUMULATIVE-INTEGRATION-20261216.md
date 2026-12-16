# MAOMAO 累计候选版本集成交接（2026-12-16）

> 本文件只记录本轮在独立累计分支上实际执行、构建和验证的结果。未完成的真机、真实服务、全页面视觉验收均明确标记为 NOT VERIFIED / BLOCKED，不使用历史结果替代。

## 1. 累计分支与精确版本

- 主仓库：`Bella0960/q7v2k9n4x6r8`
- 本地工作树：`D:\MAOMAO\worktrees\mao-cumulative-20261216`
- 累计分支：`integration/mao-cumulative-20261216`
- 累计基线：`59f3dc17f778d651917ef0d9939301c1276d6892`（PR #654 最终 HEAD）
- 本轮最终 HEAD：`535b156ec8af66c670dd004b15873bb9cab1c85f`
- 远端分支：已推送至 `origin/integration/mao-cumulative-20261216`
- 未合并 `main`，未部署 QA/生产，未修改 Worker 线上配置，未清理用户数据。

提交链（新到旧）：

1. `535b156ec` fix(runtime): release transition and inactive snow resources
2. `e271ac446` docs(settings): distinguish panel Back from the settings index in guide #657
3. `c6287dcb9` fix(settings): anchor conversation panels outside the scrolling host and restore Back
4. `33e96dc24` docs(stage13): record cumulative IME integration guide
5. `a44c32444` fix(chat): leave IME confirmation Enter to the keyboard
6. `3c719ce69` fix(chat): resolve existing navigation colors from the active appearance mode
7. `15d5b30f8` test(chat): exercise visible SEND and gate delayed account replies
8. `82430c170` fix(chat): keep short swipes in the drawer and verify saved row actions
9. `59f3dc17f` docs(stage12): record draft PR 654

## 2. 施工前现场保护结论

以下旧工作树均未执行 `reset --hard`、`git clean -fd`、强推、删除分支或覆盖目录：

- `D:\MAOMAO\repo`：`arch/core-integration-20261206@105c762356fea4b810ed3024c2630019f0e32d6c`，仍有 cafe、应用任务文档和 cafe 测试修改，以及未跟踪浏览器测试。
- `D:\MAOMAO\worktrees\mao-build-16`：`fix/mao-cat-official-icons-20261215@9aa82d6b3ca5fc72299897fa7c247c3bdf5fc894`，仍有 `chat-detail.html`、PWA stamp、API monitor、Vite 配置修改，以及 Chrome 61 脚本、兼容目录和截图等未跟踪文件。
- `D:\MAOMAO\worktrees\mao-stage11-mobile`：`fix/mao-stage12-device-stability-20261216@b608a619b468474e3b1fca8ccf8461f561177cc0`，仅有未跟踪 `downloads/`。
- 其他历史 detached / arch / verify 工作树保持原样。

注意：Windows 本地 `b608a619` 与云端 #654 最终提交 `59f3dc17` 的 SHA 历史不同；本轮以 GitHub/本地对象库中可确认的 #654 最终 HEAD `59f3dc17` 为基线，没有用旧 Windows HEAD 覆盖云端成果。

## 3. 五个 PR 核查与接入状态

| PR | 范围 | 已知 HEAD | 本轮状态 | 实际处理 / 证据 |
|---|---|---|---|---|
| #653 | Stage11 手机适配及设备候选 | `fab513dd0ecbc1688b26ed32033b4158857e7925` | ALREADY PRESENT | `fab513dd` 是 `59f3dc17` 的祖先；作为 #654 父提交保留，未重复应用整包补丁。 |
| #654 | Stage12 存储与运行稳定性 | `59f3dc17f778d651917ef0d9939301c1276d6892` | ALREADY PRESENT | 作为累计分支精确基线；壁纸墓碑、存储释放、账号隔离、语音清理等后续测试在累计 HEAD 复跑通过。 |
| #655 | 聊天首页及侧滑抽屉 | `7b893363c51a7e5e648fd782171b5ba7a024d3c0` | INTEGRATED | 三个原提交按序摘入：`82430c170`、`15d5b30f8`、`3c719ce69`。Chromium 移动模拟覆盖 360/375/390/393/412/430/1024 与存储失败回滚。 |
| #656 | SEND、输入法及夜间模式 | `419c7b08a15247d7642edea0e3394219c24b09e5` | INTEGRATED | 与 #655 同源的外观/测试提交未重复保留；净增量 IME 修复为 `a44c32444`，教程/执行日志补充为 `33e96dc24`。浏览器验证输入法组合态、keyCode 229、SEND/GEN 和刷新后仅发送一次。 |
| #657 | 设置二级页面 | `7bf3bf73b58da99c7f95807efce4ffe69b68c659` | INTEGRATED | 产品修复 `c6287dcb9`，教程条目 `e271ac446`；设置 09 的声音、触感、长按三个子页在 360–430 宽度下几何与返回验证通过。 |

### 冲突处理

- `docs/engineering/EXECUTION_LOG.md`：保留 #655、#656、#657 三段记录，没有用一侧文件覆盖另一侧。
- `tutorial/tutorial.js` 的 `GUIDE_UPDATES`：#656 与 #657 各新增独立指南对象，已合并为两个对象；`node --check tutorial/tutorial.js` 通过。
- 摘取 #656 时发现其前两个提交与 #655 为同源等价补丁。没有使用 `reset --hard`；通过 `git reset --soft` 回退临时分支指针、保留索引和工作区净差异后，只提交 #656 独有 IME/教程增量。

## 4. 27 条日间候选分支核查

共同 merge-base：`6bcb48874743a92e657dfe4902d0b6e2941d66e1`。

初筛事实：27 条分支相对 `59f3dc17` 均不是直接祖先，`git cherry 59f3dc17 <tip>` 未发现原始 patch-id 完全等价提交。因此下表的 ALREADY PRESENT 指“后续演进实现和当前测试覆盖了对应行为”，不是声称原提交 SHA 已合入；BLOCKED 指旧补丁与新版页面/共享模块差异过大或缺少专用测试，不能安全整包覆盖，需要 Codex 做语义移植或真机裁定。

| # | 候选分支 | Tip | 状态 | 本轮代码/测试依据与下一步 |
|---:|---|---|---|---|
| 1 | `fix/daytime-chat-keyboard-wallpaper-20261215` | `c3efb7f39` | BLOCKED | 累计树已有 `shared/shell/shell.js`、`shared/js/compat/chrome61-compat.js` 的 `visualViewport` / `--mao-kb-inset` / `mao:viewportchange` 基础，且 #656 IME 已接入；但“键盘动画过程中壁纸几何冻结”的旧实现与当前 V19 聊天页差异较大，未做真机键盘裁定。Codex 需对照旧提交 `35066379f`、`c3efb7f39` 做局部语义移植，禁止用旧 `chat-detail.html` 覆盖新版。 |
| 2 | `fix/daytime-chat-touch-viewport-20261215` | `91a42569d` | SUPERSEDED | 触屏全屏、安全区和 viewport 能力已由 Stage11 后的 `shared/shell`、`chrome61-compat`、`chat-light-surfaces.css` 等后续实现替代；仍需全页面移动几何巡检，不能据此宣称真机通过。 |
| 3 | `fix/daytime-contact-groups-20261215` | `9a16e6cd5` | ALREADY PRESENT | 当前 `moments-chat-action.js`、`role-public-timeline.js`、`phone_storage.js` 与朋友圈动态受众测试覆盖分组/个人受众、来源列表损坏 fail-closed、通知内容限制和受众撤销；社交组 87 项测试通过。旧专用文件名 `contact-groups-moments.test.mjs` 已不存在，Codex 仍可补联系人分组 UI 专项测试。 |
| 4 | `fix/daytime-desktop-image-resources-20261215` | `4e97867c7` | BLOCKED | 旧补丁同时改 `index.html` 与 `wallpaper-store.js`；当前桌面页和壁纸存储已被 V19/Stage12 大幅重写。图片解码复用、临时 Canvas/Blob 释放未找到等价完整实现，不能覆盖壁纸墓碑修复。Codex 应只移植图片解码/释放逻辑到当前桌面图片管线。 |
| 5 | `fix/daytime-forum-persona-20261215` | `21941fab7` | ALREADY PRESENT | 论坛作者校验、完整角色资料和降级路径由 `tests/forum-chat-blockers.test.mjs` 等覆盖；本轮论坛相关测试通过。 |
| 6 | `fix/daytime-forum-role-isolation-20261215` | `eab606bd1` | ALREADY PRESENT | 当前测试覆盖自动发帖 opt-in、角色隔离、冷却、同名角色防串、显式发帖标记和损坏来源闭口；本轮 87 项社交测试通过。旧分支“停止 fallback 帖”的产品口径与当前“空论坛初始化/不注入种子”测试需要 Codex 再做产品语义确认，但不能回退当前用户数据保护逻辑。 |
| 7 | `fix/daytime-forum-touch-viewport-20261215` | `01eb61806` | SUPERSEDED | 论坛触屏 viewport 约束属于 Stage11 公共移动壳整改范围；当前公共 shell/移动端样式已后续演进。论坛真机几何仍列入 NOT VERIFIED。 |
| 8 | `fix/daytime-group-admission-20261215` | `7848c70be` | BLOCKED | 当前已有发送准入、群重复保护、延迟和账号迟到响应测试，但旧分支的异步 admission token / 排队失效专用测试 `group-auto-round-hard-cap.test.mjs` 未在当前树找到；旧 `chat-detail.html`、`chat-service.js` 不能整包覆盖。Codex 需对照 `ca30fc3c1`、`7848c70be` 做共享调度层移植。 |
| 9 | `fix/daytime-group-round-cap-20261215` | `8046b0649` | BLOCKED | 与 #8 同属群自动轮次上限/排队取代问题。当前 `group-chat-policy.js` 有关系事件上限和发言策略，但未确认旧提交的自动续聊硬上限与 queued turn supersede 完整存在。需结合 `8046b0649`、`cf7ac98fa` 和当前聊天调度器补测试后移植。 |
| 10 | `fix/daytime-image-request-lifecycle-20261215` | `df4ba56a2` | ALREADY PRESENT | 当前 `phone_api.js` 已包含请求超时、`AbortController`、`pagehide` 清理、图片下载 HTTP/类型/超时错误处理；`phone-api-abort`、迟到账号响应和图片生成相关测试通过。 |
| 11 | `fix/daytime-moment-memory-scope-20261215` | `9a42429ac` | ALREADY PRESENT | 当前记忆来源、社交衍生内容、受众撤销和旧无 scope 记忆排除由 `phone-context-privacy.r50`、`chat-legacy-memory-prompt`、`forum-chat-blockers` 等覆盖；本轮相关测试通过。未扩大跨应用世界书权限。 |
| 12 | `fix/daytime-moments-audience-20261215` | `ce502ee31` | ALREADY PRESENT | 动态受众快照、显式可见范围、群成员和撤销后阻断由当前社交测试覆盖；本轮通过。 |
| 13 | `fix/daytime-moments-comment-guard-20261215` | `7b98e3438` | ALREADY PRESENT | 评论提示授权、显式发帖请求、发布持久化成功后再提示等行为由当前论坛/朋友圈发布器与持久化测试覆盖；本轮通过。 |
| 14 | `fix/daytime-moments-persona-20261215` | `bbc4e8099` | ALREADY PRESENT | 完整角色档案、发布前校验和同名作者归属由当前 `moments-chat-action` / 共享引擎测试覆盖；本轮通过。 |
| 15 | `fix/daytime-native-transition-lifecycle-20261215` | `f571a9b71` | INTEGRATED | 已摘取产品修复 `c73886cba` 与测试提交 `f571a9b71`，形成 `535b156ec`；转场监听、定时器、新转场取代旧转场和 pagehide 清理 5 项测试通过。 |
| 16 | `fix/daytime-payload-allocation-20261215` | `4af58b06b` | ALREADY PRESENT | 当前上下文组装、Unicode 预算和请求快照测试通过；实现以后续模块化 `context-assembler.js` / `phone_context.js` 为准，未恢复旧的大段内联实现。 |
| 17 | `fix/daytime-prompt-diagnostic-20261215` | `e57f6f339` | ALREADY PRESENT | 当前诊断默认元数据、生产环境私有 payload 入口关闭、账号切换失效等由 `chat-prompt-payload-diagnostic`、账号隔离和迟到响应测试覆盖。 |
| 18 | `fix/daytime-pwa-cache-admission-20261215` | `83c56f9db` | ALREADY PRESENT | 当前 `sw.js` 有 `cacheablePublicResponse` / `cacheableStaticAsset`，拒绝 `private`、`no-store` 和不合格 Vary；PWA 33 项测试通过。 |
| 19 | `fix/daytime-pwa-legacy-prefetch-20261215` | `758dd59f2` | ALREADY PRESENT | 当前安装预取有并发/截止时间控制，旧版本可执行资源不能用新版本 URL 命中；PWA 发布和导航测试通过。 |
| 20 | `fix/daytime-pwa-network-status-20261215` | `007877957` | ALREADY PRESENT | 当前 SW 区分网络失败 503、版本不匹配 409、私有导航强制网络校验；PWA 33 项测试通过。 |
| 21 | `fix/daytime-request-metrics-20261215` | `3081d03a0` | BLOCKED | 诊断账号失效和私有 payload 门禁已有测试，但“仅元数据、会话级、有界传输指标”的独立指标实现未完成逐项核对；`D:\MAOMAO\worktrees\mao-build-16` 还有未提交 `shared/js/phone/phone_api_monitor.js` 修改，可能是后续相关施工。Codex 必须先比较该未提交文件与 `a49925a29`、`3081d03a0`，不得覆盖本地改动。 |
| 22 | `fix/daytime-role-context-integrity-20261215` | `147d90745` | ALREADY PRESENT | 角色身份、必需世界书、共享应用上下文、群发言者隔离和 Unicode 边界由世界书 64 项、请求/上下文 37 项及社交共享引擎测试覆盖；本轮通过。 |
| 23 | `fix/daytime-shared-touch-shell-20261215` | `f7283a2df` | SUPERSEDED | 旧 `mobile-fit.css` 触屏平板规则已被后续 `shared/shell` 与 Stage11 移动适配体系替代；需在累计构建上做全页面几何复核。 |
| 24 | `fix/daytime-snow-runtime-20261215` | `6ad87789c` | INTEGRATED | 已摘取 `ee0ccb3dc` 与测试 `6ad87789c`，形成 `535b156ec`；落雪存储降频、单帧循环、pagehide 释放 bitmap、bfcache pageshow 恢复和隐藏页面暂停 2 项测试通过。 |
| 25 | `fix/daytime-vite-preview-release-20261215` | `ad6fec68f` | SUPERSEDED | 当前已有 `scripts/stamp-pwa-release.mjs`、`scripts/preview-contract.mjs`、构建后检查和 `tests/helpers/pwa-built-server.mjs` 等后续预览/发布体系；旧 `scripts/preview-release-assets.mjs` 未原样保留。Vite preview 响应头和 HTTP 级复验仍需 Codex 在最终发布环境执行。 |
| 26 | `fix/daytime-worldbook-bounded-20261215` | `ffd0c8558` | ALREADY PRESENT | 当前世界书解析按完整条目和字符预算选择，超限可选条目不参与分配；世界书与共享引擎测试通过。未虚构模型 Token 容量。 |
| 27 | `fix/daytime-worldbook-budget-20261215` | `1853d33af` | ALREADY PRESENT | 与 #26 同一预算方向，当前 `chat-context-policy.js`、`chat-role-context.js` 和模块化上下文测试已覆盖有界注入；保留已授权挂载边界，未扩大跨应用读取。 |

本轮没有新增发现可安全直接摘取的其他远端分支；总控 issue 最新评论未完成全量分页，Codex 接管时应再读取 `Bella0960/web-runtime-lab#10` 最后一页，确认是否有新的文件写入权或阻塞裁定。

## 5. 累计构建与自动化验证

### 5.1 正式本地构建

最终文档提交 `0a4058cd4babe314dfbf23c84322d02709e183be` 后重新执行：

```text
npm run build
```

结果：成功。Vite `6.4.5`，构建耗时约 4.50s；`postbuild` 3/3 通过。

- 最终构建回执：`BUILD RECEIPT 0a4058cd4babe314dfbf23c84322d02709e183be`
- 最终 `dist/pwa-release.json`：`{"release":"98ffcf9c66bc65fddc73eb87","schema":1}`
- 已重新生成 `dist/chat/chat/chat-detail.html`、`dist/settings/settings.html`、`dist/sw.js` 等产物。
- 资源时间：2026-12-16 17:40:10（本机时间）。
- 未使用 Stage11/Stage12 旧 `dist` 冒充本轮构建。
- 资源版本响应头、Chrome 61 实际产物和线上预览响应头仍需启动预览服务/部署隔离 QA 后复验；本轮未部署 QA。

### 5.2 Node / 契约测试

本轮在累计工作树实际执行并通过：

| 测试组 | 通过数 |
|---|---:|
| R91 聊天 UI 契约 | 30 |
| 聊天主发送锁 | 7 |
| 单聊发送准入 | 3 |
| 聊天回归总契约 | 139 |
| 教程页面契约 | 19 |
| 壁纸墓碑、备份、媒体、账号与聊天隔离 | 79 |
| 世界书绑定、群发言者、账号 scope | 64 |
| 请求取消、诊断、严格角色隔离、上下文组装、旧记忆 | 37 |
| PWA 导航、SW 生命周期、发布戳、账号资源门禁 | 33 |
| 朋友圈/论坛/共享上下文/受众/记忆 | 87 |
| 转场与落雪资源生命周期 | 7 |
| 语音气泡、网络截止、壁纸去重等补充回归 | 30 |
| **合计** | **535** |

另有构建后检查 3 项通过。以上均为 Node、静态、存储模拟或策略契约测试，不能替代 Android 真机、MI PAD 4、弱网、真实云端账号或真实模型 API 验收。

### 5.3 同一累计 `dist` 上的 Chromium 移动模拟

- `tests/stage13/chat-drawer.browser.mjs`：360/375/390/393/412/430/1024 抽屉、短滑不误入、置顶/免打扰/未读保存和配额失败回滚通过。
- `tests/stage13/chat-ime.browser.mjs`：360/375/390/393/412/430 单聊与群聊 IME 组合态、keyCode 229、SEND/GEN、刷新后仅发送一次通过。
- `visual-proof/_verify-settings-09-subpages.mjs`：360/375/390/393/412/430 下声音、触感、长按三个设置子页的几何边界、横向溢出和返回通过。

上述三个脚本在最终运行代码提交 `0a4058cd` 的最新 `dist` 上已复跑通过：抽屉 7 个宽度、IME 单聊/群聊探测与刷新一次性发送、设置 09 三个子页在 6 个宽度下共 18 组几何检查均为 exit 0。

另用移动模拟视口对最终 `dist` 做了 6 宽度 × 12 个主要页面的横向溢出巡检，共 72 组全部通过（320/360/375/390/414/430；桌面入口、聊天列表、单聊、通讯录、朋友圈、设置、论坛、赴约、日记、相遇、记忆、小说）。原始结果：`docs/engineering/stage13-cumulative-width-audit-20261216.json`。该巡检只覆盖首屏文档横向溢出，不等于全部弹层、长列表、键盘和真机手势验收。

这些是桌面 Chromium 移动模拟，不是 Android 真机结果。

### 5.4 设置附加诊断

额外运行设置、云设置、群社交设置、设置头部和 API 编辑相关测试时，20 项通过、1 项失败：

- 失败用例：`tests/qa-cloud-settings-integration.test.mjs` 第 8 行，`QA Settings AI menu links to the original cloud push module`。
- 直接原因：当前 `settings/settings.html` 不包含 `window.location.href='cloud-push.html'` 和旧文案 `云端推送`；独立 `settings/cloud-push.html`、`shared/js/cloud-push-client.js`、SW push 门禁和后端路由文件仍存在。
- 基线核对：在本轮集成前的 `59f3dc17` 上，`settings/settings.html` 同样没有 `cloud-push.html` 引用；该失败不是 #655/#656/#657 或转场/落雪提交引入。
- 处理裁定：补回入口会修改已签收 V19 设置页的信息架构/视觉，本轮不擅自加按钮或改测试断言；登记为 BLOCKED，需所有者/Codex 确认应在“02 AI 连接”还是“04 云设备”中恢复真实云推送入口。

## 6. 未完成验收与明确阻塞

### 6.1 Git / 工程冲突脚本

`npm run eng:conflicts -- --json` 失败，脚本输出：

```text
Ownership scan incomplete; do not treat this branch as conflict-free.
Cannot compare with origin/main
```

已确认 `origin/main` 为 `d6e8ce64acbfb6e61150e2f1cbf64f52d135e3cd`，而 `git merge-base origin/main HEAD` 无输出。后续 `git rev-parse --is-shallow-repository` 返回 `true`，因此当前更可能是浅克隆历史不足，而不是已证实的无关历史；尝试 `git fetch --deepen` 时 GitHub 连接被重置/超时，尚未补全。禁止为消除该错误合并无关 main、强推或覆盖历史。网络恢复后应先加深历史再重跑 `npm run eng:conflicts`；若补全后仍无 merge-base，再由所有者/Codex 裁定 main 历史断层和 Draft PR base。

### 6.2 未完成的浏览器/真机验收

以下仍为 NOT VERIFIED，不能标记通过：

- 320、414 等全部六宽度下所有实际可达页面的横向溢出、白边、顶底裁切、安全区和长列表。
- 桌面、聊天首页、单聊、群聊、通讯录、朋友圈、我的、全部设置一级/二级页、赴约、日记、小说工坊、记忆空间及其他独立应用。
- 中置浮层、侧滑抽屉、键盘弹出、横竖屏切换、页面切换状态保持。
- 长聊天虚拟列表性能、重复页面切换、内存/CPU/帧率和监听器数量。
- MI PAD 4 横屏、软键盘、安全区和最终 `.98` 面板复测。
- Android PWA 安装、独立启动、刷新、升级、弱网、断网恢复和真实推送。
- 真实 API Key、真实群聊/AI 回复、云账号、备份恢复和跨设备同步。

### 6.3 视觉冻结

本轮没有生成图片、仿制签收页或重设计界面；但尚未对运行中的累计构建逐页完成签收原件 SHA-256 与视觉比对。

本轮实际计算的独立签收原件 SHA-256 如下（与交接记录一致）：

- `V19-R21.html`：`8be45233c18aaedc86433c1cad09c619b050268137c9cee10e5e9a694f5609ab`
- `diary-v19-hidden-functions-v4.html`：`65e9d153afab0e22fc95ba8846cf63561b04715f69306c06a0d6db4d6d0bfe29`
- `offline-cinematic-v10-sidebar-v5.html`：`382f8f9098ed0d952e65babbfe76b8dc478a6797b78033178981e05ac61a6713`
- `appearance-display-v19-cold-mist-v4-icon-only.html`：`5a69f816d75ff230b3cb8780ba78ea1859a0554b2e003ca3ddd9762d2324c7ca`
- `mao-memory-original-plus-v5.html`：`4766f0d9d3465b74197ec034b5efb4a0190e9799b6737a0b874b838c17ecc1e9`

13 个设置源文件位于 `D:\MAOMAO\handoff\settings-r3-incoming\extracted\pages\`，SHA-256 为：

| 文件 | SHA-256 |
|---|---|
| `01-account-security-v19-cold-mist-v1(1).html` | `b1710c6d93632e46cb0844e4cbfd427d58dbdca4427850d7ad853efafeeb5dd5` |
| `02-02-ai-connections-preview.html` | `f5e6175641cd26f58f0957d66ee5c031ffc2581f8e0f7660d502e27c7cd50f23` |
| `03-voice-synthesis-v19-cold-mist-v3.html` | `98d1a098d10bfb29c84cdd04c689c2d9d04664f428c365ed691b5e2cfc4d7721` |
| `04-cloud-devices-v19-cold-mist-v2(1).html` | `e7bc80dca20fcd34bd11fbe623c5afc0c2ddca6be38bed2da58c0874778ec7c1` |
| `05-appearance-display-v19-cold-mist-v4-icon-only.html` | `5a69f816d75ff230b3cb8780ba78ea1859a0554b2e003ca3ddd9762d2324c7ca` |
| `06-regex-filter-v19-cold-mist-v2-spacing.html` | `2cf1661b600fa0e979b04ef2979d4a9aa34fa1f71cf3baf17600525af8b117f1` |
| `07-companion-protocol-v19-cold-mist-v1(1).html` | `538ca0d7c9fcca41c4b1efd359a1ce9952f35aa97882b0a245f0392ef4f732c9` |
| `08-external-tools-plugins-v19-cold-mist-v2-structure.html` | `fe587c77a4eba9a866fadf8aee079c986448c096cc055857375668f740f35a6a` |
| `09-chat-experience-v19-cold-mist-v2(3).html` | `a47f3c740708b9e9eae9f74fe170eb23d37f6fede0adf9705ca3d85b0ed967f4` |
| `10-call-settings-v19-cold-mist-v1.html` | `99dd89db70dc36816917a64afec6f7d7b3fba83265688ef200c4741cc5bdbe7f` |
| `11-sticker-manager-v19-cold-mist-v1.html` | `fe741397fbecf59a5f8f19040dfb10a3a3c0b901fb71a08bb0272a6d4f75e81c` |
| `12-data-backup-v19-cold-mist-v1.html` | `2acbb1101c73604bdef6ff642f2ce6badd83a5895cdacfd2650f9f7e8e39a2d9` |
| `13-advanced-tools-v19-cold-mist-v2-overview.html` | `7126f6deaec478296660d194438156d967d866465e4af1db80bd40b0075df660` |

本轮只证明这些独立原件存在且哈希如上；尚未写自动解包脚本证明它们在当前 `settings.html` 内嵌模板中逐字节一致。`settings-v9-consumer-contract` 仅证明 V9 协议等保存字段在角色信封中不被改写，不能替代 13 页视觉模板逐字节校验。该项仍为 NOT VERIFIED。

已知需要继续核对：

- V19 R21 SEND 双区而非旧星星键。
- 顶部返回与角色名分离。
- 聊天首页侧滑抽屉。
- 对话设置头像/名称、窄长按菜单、中置浮层。
- 背景羽化、纯灰默认头像、字体、颜色和英文装饰。
- 新版设置不跳回旧二级页。
- 赴约、日记、小说工坊、记忆空间和落雪开关。
- 13 页内嵌签收设置原件逐字节一致性。

缺新版签收原件的旧页面仍只能登记，不得猜稿或生图替代。

### 6.4 必须保护的未提交成果

`D:\MAOMAO\worktrees\mao-build-16` 的未提交 Chrome 61 / PWA / API monitor / Vite 修改尚未与 #653、#654、`9aa82d6b` 远端分支逐文件比对。处理前必须先做差异、依赖和测试核对，不能 reset、clean 或直接覆盖。

## 7. Codex 建议接手顺序

1. 先读取总控 `Bella0960/web-runtime-lab#10` 最新评论，确认 main 历史断层和 Draft PR base 裁定。
2. 比较并决定 `mao-build-16` 未提交的 Chrome 61、`phone_api_monitor.js`、PWA stamp、Vite 修改，避免丢失电脑端独有成果。
3. 语义移植群 admission / round cap：
   - 旧提交：`ca30fc3c1`、`48b899c79`、`73c29df03`、`04d67bd98`、`c11e1b23e`、`8046b0649`、`cf7ac98fa`。
   - 旧测试：`tests/group-auto-round-hard-cap.test.mjs`。
   - 必须适配当前聊天调度、`chat-single-send-admission`、群策略和持久化层，不得整文件覆盖。
4. 真机/模拟器核对键盘与壁纸：旧提交 `35066379f`、`bee6e9a6a`、`c3efb7f39`，结合当前 `shared/shell` 与 `chrome61-compat`。
5. 移植桌面图片解码/Canvas/Blob 释放：`cf83a3de5`、`d41573e11`，保留当前壁纸墓碑和存储迁移修复。
6. 核对请求指标：`a49925a29`、`9aa335074`、`17504ba90`、`3081d03a0` 与 `mao-build-16/phone_api_monitor.js`。
7. 在同一累计构建上补跑六宽度全页面巡检、长列表性能、PWA/弱网和 Android/MI PAD 真机验收。
8. 完成签收视觉 SHA-256 与实际运行页比对；缺件只登记，不自行设计。

## 8. 本轮交付边界

- 已推送累计分支：`integration/mao-cumulative-20261216`。
- Draft PR：[#658](https://github.com/Bella0960/q7v2k9n4x6r8/pull/658)，base 为 `fix/mao-stage12-device-stability-20261216@59f3dc17`；不合并 main，不部署 QA/生产。
- 未上传 API Key、密码、真实聊天记录或敏感用户数据。
- 505 项自动化测试和 3 项构建后检查只能证明上述被覆盖的代码契约与桌面模拟路径；未达到 95 分签收所需的真机、全页面、真实服务和视觉冻结证据前，不宣称最终签收。
