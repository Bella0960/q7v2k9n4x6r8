# Stage13 累计候选验收收尾与 Codex 交接（2026-12-16）

- 仓库：`Bella0960/q7v2k9n4x6r8`
- Draft PR：[#658](https://github.com/Bella0960/q7v2k9n4x6r8/pull/658)
- 分支：`integration/mao-cumulative-20261216`
- 本轮验收 HEAD：`669c5d4316df43bf23ee107c6846ad442ccd2891`
- 最新正式构建 release：`10eb8c53c67ca5b3d8c0d819`
- 累计基线：`59f3dc17f778d651917ef0d9939301c1276d6892`
- 共同祖先 / 本地 `origin/main`：`d6e8ce64acbfb6e61150e2f1cbf64f52d135e3cd`

本轮只做验收、证据保存、历史补齐、冲突脚本复跑和交接整理；没有修改产品代码、签收视觉或测试断言，没有合并 main、部署 QA/生产、操作日常手机或修改系统代理。

## 1. Git 推送与历史补齐

- 本地领先提交 `669c5d431` 已普通推送成功，未使用强推。
- 推送后本地与 `origin/integration/mao-cumulative-20261216` 均指向 `669c5d431`。
- `git fetch --deepen=5000 origin main ...` 后，`git merge-base origin/main HEAD` 成功输出 `d6e8ce64acbfb6e61150e2f1cbf64f52d135e3cd`。
- `npm run eng:conflicts -- --json` 已复跑两次，原始输出见 `evidence/eng-conflicts.log` 与 `evidence/eng-conflicts-retry.log`：第一次为 `Ownership scan incomplete` / `fetch failed`，历史补齐后的第二次仍为 `Ownership scan incomplete` / `The operation was aborted due to timeout`。该脚本除本地 merge-base 外还会请求 GitHub PR API，并按所有开放 PR 的固定 SHA 补取对象；因此不能把本分支标记为“冲突扫描通过”，只能标记为“共同祖先已补齐，完整 PR 所有权扫描受 GitHub API/远端对象获取超时阻塞”。

## 2. 13 页设置内嵌模板比对

完整逐页表见 [`SETTINGS-BYTE-COMPARE.md`](./SETTINGS-BYTE-COMPARE.md)。

结论摘要：

- 没有任何一页能按“独立签收 HTML 整文件字节完全相同”报告通过，因为当前设置页把样机拆成 `PAGES` JSON 的 `body/css/scripts`，并放入 Shadow DOM，同时接入真实存储键和业务桥。
- 01–07、09–13 共 12 页的 `body` 在去除首尾空白后与签收原件一致。
- 08 页不能标记为模板一致：首个可见差异是 `LOCAL PREVIEW` 变为 `LOCAL CONTROL`，且压缩后仍有连续差异；已导出 source/embedded 的 body、CSS、JS 到 `evidence/settings/extracted/08/`，需 Codex 逐 diff 裁定是否为有意接入改动。
- 01、02、13 的内嵌 JS 与原件一致；03–12 多数存在预览键到正式存储键、备份引擎或业务桥接改动。
- 09 页包含 #657 对二级页定位/返回的有意修复，不能为了追求与独立样机字节一致而回滚。
- 云推送入口按产品裁定保持现状：不新增按钮、不改签收视觉、不改测试断言。`tests/qa-cloud-settings-integration.test.mjs` 的既有失败只作为导航断层/待后续产品裁定记录。

## 3. 扩展浏览器交互验收

机器结果：`evidence/interaction/extended-layout.json`；截图和日志同目录。

| 项目 | 视口 / 范围 | 实际结果 |
| --- | --- | --- |
| 长列表 | 320 / 390 / 430，120 条本地合成会话 | 三档均渲染 120 行、无横向溢出，可滚动到底；这是真实列表渲染下的布局滚动证据，不代表真实账号数据性能。 |
| 输入区几何 | 320 / 390 / 430 | 输入框聚焦状态可建立，输入条位于当前浏览器视口内，无横向溢出；桌面 Chromium 不模拟系统 IME，不能替代真机键盘遮挡验收。 |
| 中置功能浮层 | 320 / 390 / 430 | `#plusPanelOverlay` 打开后 sheet 在视口内，中心点命中 sheet，无横向溢出。 |
| 设置二级页 | 390，01–13 | 13 个 Shadow 页面均成功挂载，页面主体高度正常，未发现 body 横向溢出；09 的声音/触感/长按三个子页在 360/375/390/393/412/430 下由既有脚本验证通过。 |
| 侧滑抽屉 | 360/375/390/393/412/430/1024 | `tests/stage13/chat-drawer.browser.mjs` 通过，含固定/免打扰/未读和存储失败回滚。 |
| IME 发送语义 | 360–430，单聊/群聊 | `tests/stage13/chat-ime.browser.mjs` 通过，含输入法组合态不误发、发送/生成按钮和刷新后本地消息保留。 |

复现脚本保存在 `evidence/repro/`。这些脚本是验收/取证脚本，不是新增产品测试框架。

## 4. PWA、弱网、断网恢复与连续运行

使用最新 `dist`（release `10eb8c53c67ca5b3d8c0d819`）和本地静态服务器执行。

### 4.1 断网与自动恢复

`evidence/pwa/pwa-recovery-20261216.log` 显示 375/390/430 三档全部通过：

1. 首页加载后 SW 进入 `activated` 并控制页面。
2. 离线访问受保护聊天详情返回 503 和“连接暂时中断”，不替换成登录页。
3. 恢复网络后原 URL 自动导航恢复为 200，不跳登录、不改路由。
4. 恢复后可重新打开桌面页。

### 4.2 版本一致性

`evidence/pwa/runtime-resilience.json` 中：

- `dist/pwa-release.json` = `10eb8c53c67ca5b3d8c0d819`。
- `dist/sw.js` 的 `BUILD_RELEASE` 与带 release 的 `CACHE_NAME` 均匹配。
- `index.html`、`settings/settings.html`、`chat/chat/chat.html`、`chat/chat/chat-detail.html` 的 release meta 与 `mao_rev` 戳均匹配。
- 实际浏览器 SW controller/active 为 `http://127.0.0.1:<port>/sw.js`，缓存名为 `phone-app-pwa-v320-10eb8c53c67ca5b3d8c0d819`。

### 4.3 弱网与短周期连续运行

同一 JSON 记录：

- 本地 CDP 限速配置：300ms RTT、约 1.6Mbps 下行 / 0.8Mbps 上行；首页、设置、聊天列表均返回 200。
- 3 轮 × 6 条路由共 18 次导航全部 200，连续运行采集窗口约 43 秒，无 `pageerror`，无 5xx。
- 8 条 `http://127.0.0.1:<port>/api/accounts/me` 为页面快速导航导致的 `ERR_ABORTED`；本地静态服务器没有账号 API，不能解释为真实云端弱网通过。

限制：本轮弱网是本地浏览器限速和断网模拟，不代表真实移动运营商抖动、AI 流式接口、云账号 API、推送或长时间后台保活。

## 5. MI PAD 4 真机复验

只操作序列号 `4c68e8d`（MI PAD 4 / clover，Android 8.1.0 / SDK 27，MIUI Browser 10.4.8），未连接或操作日常手机，未修改系统代理。

证据目录：`evidence/mi-pad4/`。

- 竖屏聊天页正常打开；点击输入框后 `mInputShown=true`，但截图 `03-keyboard-portrait.png` 中输入条/GEN/SEND 被软键盘完全遮住。
- 横屏页面布局可打开；弹出键盘后 `05-keyboard-landscape.png` 中输入工具条仍被挤压/裁剪，GEN/SEND 不可见。
- 系统窗口参数显示 `softInputMode=STATE_HIDDEN|ADJUST_PAN`；旧 WebView/浏览器是否完成 visual viewport 平移需 Codex 结合候选补丁和真机调试继续定位。
- 已恢复原设置：`accelerometer_rotation=0`、`user_rotation=0`。
- 安全区未形成通过结论：真机截图仍可见浏览器壳和底部系统条；Chrome 61 内 `env(safe-area-inset-*)` / `constant(...)` 的实际计算值未取得，需可调试 WebView 或专用探针复核。当前最高优先级是键盘遮挡，而不是把安全区标记为已通过。

该问题与 BLOCKED-01 的键盘/视口/壁纸候选方向对应。本轮按范围只记录，不修产品代码。

## 6. 五条 BLOCKED 候选与 Codex 移植包

原始分支差异、逐提交 `format-patch`、`show --stat`、变更文件和测试名已导出到：

[`blocked-patches/`](./blocked-patches/)，机器清单为 [`blocked-patches/manifest.json`](./blocked-patches/manifest.json)。

| 方向 | 分支 tip / 关键提交 | 主要文件 | 候选测试 | 当前阻塞 / Codex 接手点 |
| --- | --- | --- | --- | --- |
| 01 键盘、视口与壁纸几何 | `c3efb7f39`；`35066379f`、`bee6e9a6a` | `chat/chat/chat-detail.html`、`shared/js/phone/chat-service.js` | `chat-keyboard-wallpaper.test.mjs`、`chat-touch-viewport.test.mjs`、`chat-service.test.mjs`、`chat-single-send-admission.test.mjs`、`group-auto-round-hard-cap.test.mjs` | MI PAD 4 最新构建仍复现键盘遮挡；需把旧视口冻结/壁纸稳定方案按当前 #655–#657、Stage12 移动壳和真实 IME 行为重新适配，并在 Android 8.1 真机复验。 |
| 02 桌面图片/壁纸资源释放 | `4e97867c7`；`cf83a3de5`、`d41573e11` | `index.html`、`shared/js/wallpaper-store.js` | `desktop-image-resource-lifecycle.test.mjs` | 与当前壁纸墓碑、落雪存储降频、bitmap 释放和旧浏览器降级重叠；必须保留压缩质量、写入失败保护和用户已有壁纸。 |
| 03 群异步准入与排队 token | `7848c70be`；`ca30fc3c1`、`48b899c79`、`73c29df03`、`04d67bd98` | `chat/chat/chat-detail.html`、`shared/js/phone/chat-service.js` | `chat-single-send-admission.test.mjs`、`chat-service.test.mjs`、`group-auto-round-hard-cap.test.mjs` | 当前分支已有发送锁、单聊准入、群发言者隔离、迟到响应和排队相关测试；旧补丁不能整文件覆盖，需迁移 token/epoch/失效排队回调语义。 |
| 04 群自动续聊轮次上限 | `8046b0649`；`c11e1b23e`、`cf7ac98fa` | `chat/chat/chat-detail.html`、`shared/js/phone/chat-service.js` | `group-auto-round-hard-cap.test.mjs`、`chat-service.test.mjs`、`chat-single-send-admission.test.mjs` | 与 03 分支存在同源/重叠提交；需对齐当前手动继续、群发言者策略和自动续聊调度，避免重复移植或回退 #655–#657。 |
| 05 请求指标与 API monitor | `3081d03a0`；`a49925a29`、`9aa335074`、`17504ba90` | `shared/js/phone/phone_api.js`、`phone_stream.js`、`prompt-diagnostic.js` | `request-diagnostic-metrics.test.mjs`、`chat-prompt-payload-diagnostic.test.mjs` | `D:\MAOMAO\worktrees\mao-build-16` 仍有未提交的 `shared/js/phone/phone_api_monitor.js` 修改；已导出 `mao-build-16-uncommitted.patch`。移植前必须先裁定该本地改动，不能 reset/clean/覆盖。 |

注意：01、03、04 的旧分支补丁中都夹带了群准入/轮次测试或同源改动；Codex 应按函数语义拆分移植，而不是按分支顺序整包 cherry-pick。

## 7. 仍未完成或不能宣称通过的事项

- `eng:conflicts` 完整 PR 扫描若仍因 GitHub 远端对象/API 网络失败，需要网络稳定后由 Codex 或下一轮复跑；本地共同祖先已确认。
- 08 设置页与签收模板的实际差异需要产品/设计确认是否为有意接入改动。
- 云推送设置入口缺失测试仍按产品裁定保留，不在本轮补按钮。
- MI PAD 4 键盘遮挡、横屏输入工具条裁剪和安全区计算未修复，已留真机截图与系统状态。
- 本轮浏览器/PWA 证据不替代真实账号、真实 AI、云推送、弱网运营商和长时间后台运行验收。
- `mao-build-16` 的未提交修改仍未做最终逐文件合并裁定；本轮只只读导出了 monitor 相关差异。

## 8. 证据目录

```text
stage13-acceptance-20261216/
├── STAGE13-ACCEPTANCE-HANDOFF-20261216.md
├── SETTINGS-BYTE-COMPARE.md
├── blocked-patches/
│   ├── manifest.json
│   ├── 01-keyboard-wallpaper/
│   ├── 02-desktop-image-resources/
│   ├── 03-group-admission-queue/
│   ├── 04-group-round-cap/
│   └── 05-request-metrics-monitor/
└── evidence/
    ├── eng-conflicts*.log
    ├── settings/
    ├── interaction/
    ├── pwa/
    ├── mi-pad4/
    └── repro/
```
