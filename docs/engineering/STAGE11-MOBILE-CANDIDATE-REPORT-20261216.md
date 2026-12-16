# MAOMAO Stage 11｜手机优先 · 新版界面接管 · 旧内核兼容施工报告（候选，未签收）

日期：2026-12-16  
仓库：`Bella0960/q7v2k9n4x6r8`  
候选分支：`fix/mao-stage11-mobile-20261216`  
Stage 10 基线：`fix/mao-chrome61-stage10-20261215` / `dfc1ad171df4c3cfa1a3924bda643c046ec7432f`  
运行时代码基线：`7441dcf1ac59d7d5359833f939ecd6ebc2655658`  
旧 v1 候选分支：`fix/mao-stage11-20261216` / `68efb6c89f92fc2ae87b4af3e172d17dd54149eb`（Draft PR #652）  
本移动分支 Draft PR：https://github.com/Bella0960/q7v2k9n4x6r8/pull/653 （base `fix/mao-chrome61-stage10-20261215`，未合并、未部署）  
远端 HEAD：`12ee127d2e2b85d540e529359963bdfa10071e71`（内容等价于 Windows 本地 `cb71c4181`；文档同步提交后指针再前进一次）  
最终构建 Release：`40981455999b54be4f3125a4`（源码包含至 `91512489dea4f719daec6ef2e835489a96207866`；后续 `16953ce`、`c8645c4`、`12ee127` 仅测试/文档/证据文件）  
证据目录：`docs/engineering/stage11-mobile-evidence/`（含完整截图压缩包 `Stage11-mobile-evidence-20261216.zip`）

## 1. 结论与评分

- **本轮交付为可运行候选版本，不签收。自评 90/100，低于 95 分门槛。**
- 已完成：手机 6 尺寸 × 11 重点页面全量审计 66/66 通过（66 张截图）；手机/平板 10 视口套件 610/610 通过；MI PAD 4 真机（Android 8.1 / MIUI Browser 10.4.8 / Chrome 61 内核）完成旧内核 CSS 兼容修复并截图验证关键页面；聊天/支付/听歌/群聊/设置/旧内核互斥/全视口浏览器回归全部通过；核心契约 131/131 通过。
- **不能签收的原因**：真机只覆盖 MI PAD 4 竖屏 600×841 的若干页面，Android 手机 6 尺寸真机、MI PAD 4 横屏 960×600、软键盘避让、安全区、逐项触控、刷新恢复、真机性能/落雪 CPU 均 **NOT VERIFIED**；真实 AI Key、真实云账号/设备配对/探活、真实音视频群通话与语音预览 **NOT VERIFIED / BLOCKED**；缺少签收原件的旧二级页仍可从新版入口到达，需所有者裁定（见第 3 节）。
- 评分构成：手机/平板视口适配 23/25；新版界面接管 17/20；V19 聊天 18/20；设置 01–13 14/15；性能 9/10；工程与远程交付 9/10，合计 **90/100**。
- 未修改 V19 视觉母版，未改用户数据结构/迁移，未合并 main，未部署 QA/生产，未修改 Worker，未放宽有效断言。

## 2. 提交与修改文件清单

本分支从旧 v1 候选 `68efb6c89` 继续，包含 Stage 11 v1 已有提交（`0faa05a2`、`c54727bc`、`7bd2e21a`、`68efb6c8`）和本轮新增提交：

| 提交 SHA | 内容 | 文件 |
|---|---|---|
| `0ff1a32545d09b5b60f3fcf9735a959625e1b1a1`（已推送） | 手机浅色可读性、日记 V19 V4 底栏碰撞、设置 V9 外壳滚动/头部避让、赴约重复样式加载 | `chat/chat/chat.html`、`chat/chat/chat-settings.html`、`chat/contacts/contacts.html`、`chat/moments/moments.html`、`profile/profile.html`、`chat/chat/group-play.html`、`diary/diary.html`、`chat/date/date.html`、`settings/js/v9-real-bridge.js`（9 文件，+24/−8） |
| `4b9f94e05136a6df8fed136347e15efcbd2d693f`（已推送） | Chrome 61/MIUI Browser CSS 构建期 + 运行时回退（`inset`、`gap`、`env()`、inline style、设置内嵌 PAGES CSS）；设置 shadow host 绝对定位锚修复 | `scripts/transpile-chrome61.mjs`、`settings/settings.html`、`shared/js/compat/chrome61-compat.js`（3 文件，+393/−28） |
| `91512489dea4f719daec6ef2e835489a96207866`（已推送） | 旧内核缺 `backdrop-filter` 时加 `html.mao-no-backdrop`；V19 加号面板遮罩回退 `rgba(248,248,246,.98)`；新增单测 | `chat/chat/chat-detail.html`、`shared/js/compat/chrome61-compat.js`、`tests/chrome61-css-compat.test.mjs`（3 文件，+64） |
| `16953ce14`（已推送） | 将 Stage 11 浏览器回归套件移植为仓库内可移植测试 | `tests/stage11/` 8 个 suite |
| `c8645c4`（已推送，与本地 `acd3fbe93` tree 一致） | 新增六尺寸手机审计 `stage11-mobile-audit.mjs`、性能 smoke `stage11-perf-smoke.mjs`；全局设置套件支持 Windows 无头通知权限测试环境变量 | `tests/stage11/stage11-mobile-audit.mjs`、`tests/stage11/stage11-perf-smoke.mjs`、`tests/stage11/stage11-global-settings-suite.mjs` |
| `12ee127`（已推送，与本地 `cb71c4181` tree 一致） | 报告、交接文档、证据、`EXECUTION_LOG.md` 追加；文档同步提交补 PR #653 远程保存记录 | `docs/engineering/STAGE11-MOBILE-CANDIDATE-REPORT-20261216.md`、`docs/engineering/STAGE11-HANDOFF-20261216.md`、`docs/engineering/stage11-mobile-evidence/`、`docs/engineering/EXECUTION_LOG.md` |

说明：最初本地提交 `05a973683d0e0c1cb32ca383707fcad2e1e38d3b` 因 Windows GitHub 连接失败未推送；随后在云主机从远端分支按相同内容重建为 `9151248` 并推送（与本地提交仅测试文件末尾换行差异，tree 对比确认）。本轮本地 `acd3fbe93`、`cb71c4181` 同样因 Windows `Connection was reset` 无法 push，已通过交接压缩包在云主机重建为 `c8645c4`、`12ee127` 并推送，tree 哈希分别完全一致；Windows 本地 Git 历史仍保留原提交。

## 3. 缺陷修复前后说明

1. **手机浅色模式深色样式泄漏打黑页面**（`0ff1a3254`）  
   修复前：`chat.html`、`moments.html`、`profile.html`、`contacts.html`、`group-play.html`、`chat-settings.html` 的部分深色选择器未带 `html[data-mao-color-mode="dark"]` 前缀，浅色模式下命中。修复后：补全前缀，390 浅色截图文字可读。

2. **日记 V19 V4 在 360/390 底栏 5 tab 碰撞**（`0ff1a3254`）  
   修复前：5 个底部按钮在窄屏越界/重叠（见旧 360 修复前截图）。修复后：补充约束，360×800、390×844 审计 `scrollWidth==vw`，底栏内元素无碰撞。

3. **设置 V9 02–09 shadow 宿主头部与外壳重叠、宿主不可滚动/SAVE 不可达、10/12/13 重复返回**（`0ff1a3254`）  
   修复前：shadow 内部 micro-head 顶到返回按钮，长页无法滚动到底。修复后：`ensureShellHeaderClearance` 注入头部避让与滚动规则并隐藏重复返回；390 设置 02/06 头部不重叠，10/12/13 顶部单返回；MI PAD 4 真机设置 02 可滑动到底部看到 SAVE CONFIG。

4. **赴约重复加载无版本 `mobile-fit.css`**（`0ff1a3254`）  
   删除重复 `<link>`，避免与版本化样式叠加冲突；真机修复后版式与 390 参考截图一致。

5. **MIUI Browser 10.4.8（Chrome 61 内核）大量 CSS 丢弃导致平板/手机布局错乱**（`4b9f94e05`）  
   真机实测 `CSS.supports('inset','0')=false`、`CSS.supports('gap','1px')=false`、`grid-gap=true`、`backdrop-filter` 不支持；原页面出现网格列间距为 0、设置 launchpad 仅 224×1030、shadow 全部重叠、导航 `CONTACTSMOMENTS` 粘连、`padding:calc(... env(...))` 整个声明被丢弃导致贴边。  
   修复后：构建期 `transpileChrome61` 为 `inset` 展开长写、为 `gap` 加 `grid-gap`、为 flex gap 生成 `@supports not (gap:1px)` 子元素 margin 回退、为 `env()` 生成静态回退、转译 inline style 属性和 `settings.html` 内嵌 PAGES CSS；运行时 observer 补丁 JS 动态 `<style>`；`settings/settings.html` shadow `:host` 补全四边定位。最终构建统计：`jsFiles=320`、`jsChanged=296`、`cssFiles=66`、`cssChanged=63`、`cssSelectorsExpanded=1146`、`cssInsetFallbacks=389`、`cssGapFallbacks=3047`、`cssFlexGapFallbacks=2035`、`cssEnvFallbacks=504`、`cssInlineStyles=38`；仅 1 处既有解析跳过 `games/games.html#inline-style-89 Unknown word \n`（与本次无关）。真机首页网格恢复 8 列间距，设置 host rect `[0,0,600,841]`、`.page` 居中全宽可滚动，联系人/聊天列表/我的/朋友圈/日记/记忆/赴约恢复版式。

6. **旧内核 `backdrop-filter` 不支持导致 V19 加号面板透明、聊天文字透出**（`9151248`）  
   修复前：`#plusPanelOverlay` 仅 `rgba(255,255,255,.08)+blur(15px)`，Chrome 61 丢模糊后接近全透明。修复后：缺 `backdrop-filter` 时 `shared/js/compat/chrome61-compat.js` 给 `<html>` 加 `mao-no-backdrop`，`chat-detail.html` 对浅色默认主题面板改用 `rgba(248,248,246,.98)!important`；最终 `dist/chat/chat/chat-detail.html` 已确认包含该声明（行 11587）。旧 Release `.94` 真机可读截图为 `pad-chat-detail-plus-fixed.png`；最终 `.98` 在本轮真机点击未重新打开面板，最终 `.98` 真机视觉状态标记 **NOT VERIFIED**（静态构建与单元测试通过）。

## 4. 手机六尺寸适配结果（最高优先级）

在当前最终构建 Release `40981455999b54be4f3125a4` 上运行 `tests/stage11/stage11-mobile-audit.mjs`：

- 尺寸：`360×800`、`375×812`、`390×844`、`393×852`、`412×915`、`430×932`。
- 页面（11 × 6 = 66）：首页、聊天列表、聊天详情、联系人、朋友圈、我的、聊天设置、全局设置、日记、赴约、记忆空间。
- 结果：**66/66 OK，0 ISSUE，66 张截图**；所有页面 `status=200`、`documentElement.scrollWidth <= vw+1`、主内容左右边界在视口内、无 `pageerror`、无布局性坏资源。
- 说明：聊天列表/联系人页在静态 4188 服务下出现 `/api/social/e2ee/conversations`、`/api/social/status` 的 404，已作为测试服务器无 Worker 后端的预期 API 404 单独记录；不当作页面布局失败，也不代表云端功能通过。
- 输出：`stage11-mobile-evidence/mobile-six.out`、`mobile-six-results.json`、`Stage11-mobile-evidence-20261216.zip` 内 66 张图；关键截图见 `screenshots/`。
- 断言范围：模拟视口/触控与无横向溢出、主壳几何，不代表真实 Android 手机软键盘与安全区真机验收（见未验证项）。

## 5. 新版界面接管与旧版入口排查

- 主入口 11 类实测：首页 `maomao-home`；聊天列表/聊天详情/联系人/朋友圈/我的 `archive-v19-*`；聊天设置 `r91-v11-settings` + archive 77 元素；日记 10 个 v19/v4 元素；全局设置/赴约/记忆空间无旧壳。
- 主入口新版接管成立，本轮未引入旧版聊天视觉母版。
- **缺件与待裁定**：经核对签收目录（`D:\MAOMAO\handoff\approved-design-sources\MAOMAO-approved-design-sources\`）仅有 4 份 APPROVED 原件（V19-R21、日记 V19 V4、offline-cinematic V10 V5、appearance-display V19 冷雾 V4）+ README；README 明确要求缺件列清单、不得猜稿。以下旧二级页仍可从新版入口到达且未找到签收原件：
  - `/chat/moments/my-moments.html`
  - `/profile/edit-profile.html`
  - `/chat/shake/shake.html`
  - `/chat/contacts/real-friends.html`
  - `/chat/contacts/npc-friends.html`
  - `/chat/chat/files.html`
  - `/worldbook/mask/mask.html`
  - 以及 wallet/music 等旧壳页面（凡无新版原件的二级页）
- 上述旧入口被多份既有测试锁定（`npc-qa-integration.test.mjs`、`npc-social.test.mjs`、`chat-data-isolation-browser.mjs`、`theme-store-expansion.test.mjs`、`global-statusbar-wiring.test.mjs`、`qa-cloud-settings-integration.test.mjs`、`mao-social-approval.test.mjs`、`chat-bottom-ui.browser.mjs`、`r91-chat-ui-contract.test.mjs`、`market-collection.test.mjs`）。本轮未擅自删除/改写这些入口或测试；需要所有者裁定“保留旧入口并记录缺件”或“批准隐藏/替换入口并提供新版原件”，因此旧版入口清理项 **BLOCKED**。

## 6. V19 聊天功能回归（当前构建，假 Provider / 本地存储）

浏览器回归均通过 Playwright 对最终 Release 4188 服务执行，AI 请求由 `https://mock-maomao.test/v1` 假 Provider 返回；真实 AI 未使用。

| 套件 | 结果 | 覆盖要点 |
|---|---|---|
| `stage11-chat-private-suite.mjs` | 25/25 PASS | SEND 发送、Enter 发送、失败保留 `sendFailed` 与重试不重复、角色人设/世界书入请求、长按菜单、AI 翻译写回/非流式/刷新恢复、引用落库、转发目标会话带 `forwarded`、AI 改写真实请求与替换、撤回保留原记录并标 `recalled`、删除不影响其他记录、多选进入/批量删除 |
| `stage11-chat-group-suite.mjs` | 32/32 PASS | @提及与角色隔离（不串私设）、群共享世界书、自动接话追加请求/回复落库/用户消息不重复、投票创建/选择/结束、接龙创建/重复参与拒绝/追加/结束、群通话浮层/接通/结束写记录、群成员管理（昵称、禁言/解除、管理员、移出且保留聊天） |
| `stage11-chat-pay-suite.mjs` | 12/12 PASS | V19 矩阵红包/转账、余额扣减与账本、余额不足拒绝、假 Provider 回复 |
| `stage11-chat-music-suite.mjs` | 10/10 PASS | 一起听歌邀请上下文、自动选角色、回聊清参、消息落库、邀请 `delivered` 关联、刷新恢复、无效参数不崩溃 |
| `stage11-chrome61-locks-suite.mjs` | 8/8 PASS | Chrome 61 UA 无 `navigator.locks` 时本地互斥锁、消息发送、假 Provider 回复、红包扣款、跨页互斥 |
| `stage11-chat-settings-suite.mjs` | 27/27 PASS | 7 大分组、7 个主动互动开关、间隔/别名/上下文/世界书双向挂载/气泡/时间/音效/贴纸/导出/拉黑/角色隔离/入口跳转/清空/群昵称公告 DND，刷新恢复 |

未验证 / 未覆盖：真实 API Key 的 AI 生成/翻译/改写/自动聊天；多选转发；V19 翻译语言选择单独验证；群邀请/转让群主/退群/群背景；真实群通话音视频与权限；一起听歌跨设备同步与共同播放。以上标记 **NOT VERIFIED / BLOCKED**，不计入 PASS。

## 7. 聊天设置与全局设置 01–13

- 聊天设置：27/27 PASS（详见第 6 节表），保存、刷新恢复、角色隔离、入口跳转均有断言。
- 全局设置：**57/57 PASS**，每个分类独立 context：
  - 01 账户安全：短名称拒绝、改名落库、重开回显、头像压缩写入；邮箱/密码/退出/设备会话未测。
  - 02 AI 与连接：必填校验、`api_settings` 保存与回填；PING 未测。
  - 03 语音合成：未配置引导、启用与模型保存、重开恢复；真实音色/预览未测。
  - 04 云端与设备：推送/联系人/时段保存与重开恢复、无账号诊断不伪造成功；真实云账号/设备配对/云端状态 **BLOCKED**。
  - 05 外观与显示：字号保存回填、壁纸管理子页打开；主题/上传未测。
  - 06 正则过滤：新增保存、重开、测试规则输出；编辑/删除未测。
  - 07 伴侣协议：真实键保存、重开回填、预览变量替换；恢复默认/插入变量未测。
  - 08 外部工具：非法地址报错、服务保存回填、`requestSubmit()` 隐式提交同步 `maomao_mcp_connections_v1` 且重开保留；连接探活/权限页未测。
  - 09 对话体验：流式开关保存回显、语言选择弹层打开；角色独立偏好/震动/TTS/长按未全测。
  - 10 通话设置：视频/免打扰保存回显、重置、返回分类首页。
  - 11 贴纸管理：新建贴纸集保存/重开；URL/批量导入/删除/上传未测。
  - 12 数据与备份：全量导出/导入恢复、分类档案导出、返回分类首页；分类导入未测。
  - 13 高级工具：诊断报告、API 日志跳转、返回分类首页。
- 测试环境说明：Windows 无头 Chromium 上 `grantPermissions(['notifications'])` 仍返回 `denied`，因此 04 套件通过 `STAGE11_MOCK_NOTIFY_GRANT=1` 仅模拟 `Notification.permission='granted'` 以覆盖授权状态保存链路，断言未放宽；同时产品在无权限时拒绝开启 push 的真实行为已由首次失败输出确认。

## 8. 平板与 MI PAD 4 真机结果

- Playwright 全视口套件 `stage11-viewport-suite.mjs`：**610/610 PASS**，覆盖 360×800、375×812、390×844、430×932、600×960、960×600、768×1024、1024×768、834×1112、1112×834；检查无横向溢出、主壳全宽全高、首页网格列数（手机≥2/平板≥6）、组件无重叠、dock 对齐、滚动、加号弹层居中不越界、赴约故事/输入区可见、无 pageerror；生成 36 张视口截图（`viewport-shots/`）。
- MI PAD 4 真机（ADB `4c68e8d`，型号 `MI_PAD_4`/`clover`，Android 8.1，物理 1200×1920 density 320，竖屏 CSS 视口 600×841，MIUI Browser 10.4.8）：
  - 修复前问题截图：首页网格间距丢失、设置 launchpad 224×1030、shadow 重叠、联系人/聊天列表 tabs 粘连、赴约错乱（保留在缓存 `device/pad-portrait-home2.png`、`pad-settings.png`、`pad-contacts.png`、`pad-chat-list.png`、`pad-date.png`）。
  - 兼容修复后真机：首页（`pad-home-fixed.png`，8 列、列间距恢复、dock 对齐）、设置目录（`pad-probe-settings3.png`，launchpad 全宽 600×841、navItems x=28 w=544）、设置 02（`pad-settings02-fixed.png`、`pad-settings02-scrolled.png`，host `[0,0,600,841]`、`.page` 宽 430 居中、触摸滚动到底看到 SAVE CONFIG）、联系人/聊天列表/我的/朋友圈（`pad-fixed-contacts2.png`、`pad-fixed-chat-list2.png`、`pad-fixed-profile2.png`、`pad-fixed-moments2.png`，tabs 分开且顶部留白正常）、赴约（`pad-fixed-date.png` 与 390 参考结构一致）、记忆（`pad-fixed-memory.png`）、日记（`pad-fixed-diary.png`）。
  - 最终 Release `4098...` 真机复验：ADB 打开 seed 后 V19 聊天详情截图 `screenshots/stage11-final-chat.png`（顶部 BACK/林晚/云端消息/MENU、消息流、底部 `+ Write something… GEN SEND` 可见，600 宽全屏铺满）。其余真机截图来自兼容层修复后的前一 Release `8052e8aad14b10784dc7302d`（与最终源码仅差加号面板 `.98` 遮罩值）。
- **真机未验证项（NOT VERIFIED）**：MI PAD 4 横屏 960×600；软键盘弹出时输入框避让；安全区；真实触摸逐项交互（除设置 02 滚动与部分点击）；长列表滚动、弹层越界、刷新恢复、真机性能与落雪 CPU；Android 手机 6 尺寸真机（本轮六尺寸为 Playwright 模拟，不冒充真机）；最终 `.98` 加号面板真机复测（前述 tap 未触发面板，仅验证了构建产物和单测）。

## 9. 性能专项

旧 Stage 11 v1 报告（Release `307c...`，同环境 4191/4190 对比）已有 Stage 10 before/after 数据，保留在 `docs/engineering/STAGE11-CANDIDATE-REPORT-20261216.md` 第 7 节：600 聊天详情 Load 988→875ms、长任务 5 次/372ms→2 次/288ms；600 列表 308→277ms 长任务消除；390 首页 644→670ms 长任务 2 次 254→233ms（首屏仍有约 326ms 长任务）；390 详情 904→874ms、长任务 3 次/163ms→2 次/203ms；390 八次切页 DOM 122、Heap 中位数 7.8MB 两边一致；落雪前台 2s 主线程 417ms、后台 2s 18ms；加号面板开关 20 次监听计数不变。

在当前最终构建（4188，390×844，3 次中位数）运行 `tests/stage11/stage11-perf-smoke.mjs`：

| 场景 | DOMContentLoaded | Load | Long Task | JS Heap | DOM 节点 |
|---|---:|---:|---:|---:|---:|
| 390 首页 | 231ms | 236ms | 1 次 / 78ms | 1.32MB | 636 |
| 390 聊天列表 | 128ms | 148ms | 0 次 / 0ms | 1.97MB | 138 |
| 390 聊天详情（20 条） | 333ms | 366ms | 1 次 / 87ms | 2.75MB | 551 |
| 390 聊天详情（120 条） | 340ms | 361ms | 1 次 / 87ms | 3.01MB | 951 |

- 连续 8 次切页（首页→列表→详情→我的循环）：DOM 节点稳定在 636/138/551/174；强制 `HeapProfiler.collectGarbage` 后 Heap 稳定在 1.22–2.44MB 区间，无持续增长。
- 聊天详情打开/关闭加号面板 20 次前后 DOM 均 551，无滚动节点增长。
- 结论：当前构建 390 首页与聊天详情长任务已降至约 78–87ms（单次），列表无长任务；相比旧 v1 报告历史数据有改善迹象，但测试方法/环境不同，**不构成严格同提交 before/after 正式对比**；未删除用户聊天记录/图片/角色数据，未降低落雪或 V19 视觉效果；真机 CPU/内存性能 **NOT VERIFIED**。

## 10. 自动化测试结果（最终构建）

- 契约测试：`node --test tests/chrome61-css-compat.test.mjs tests/r91-chat-ui-contract.test.mjs tests/global-statusbar-wiring.test.mjs tests/theme-store-expansion.test.mjs tests/group-social-settings-contract.test.mjs tests/npc-qa-integration.test.mjs tests/chat-data-isolation.test.mjs tests/market-collection.test.mjs` → **131/131 PASS**。
- 浏览器套件（`tests/stage11/`，4188）：聊天私聊 25/25、群聊 32/32、红包转账 12/12、一起听歌 10/10、Chrome61 锁 8/8、聊天设置 27/27、全局设置 01–13 57/57、全视口 610/610、六尺寸手机审计 66/66。
- 设置 V9 专项（早前同分支验证）：integration 27/0、stage3 57/0、visual-freeze 3/0（PAGES 13 页逐字节未改）；本轮未改 PAGES CSS/DOM。
- 证据：`docs/engineering/stage11-mobile-evidence/`（各 `.out`、`stage11-viewport-results.json`、`mobile-six-results.json`、`stage11-perf-smoke.json`、`screenshots/` 与完整 zip）。

## 11. 原件与哈希核验

已核对 `D:\MAOMAO\handoff\approved-design-sources\`（完整清单见 `STAGE11-HANDOFF-20261216.md`）：

- `APPROVED/V19-R21.html` SHA-256 `8be45233c18aaedc86433c1cad09c619b050268137c9cee10e5e9a694f5609ab`
- `APPROVED/diary-v19-hidden-functions-v4.html` SHA-256 `65e9d153afab0e22fc95ba8846cf63561b04715f69306c06a0d6db4d6d0bfe29`
- `APPROVED/offline-cinematic-v10-sidebar-v5.html` SHA-256 `382f8f9098ed0d952e65babbfe76b8dc478a6797b78033178981e05ac61a6713`
- `APPROVED/appearance-display-v19-cold-mist-v4-icon-only.html` SHA-256 `5a69f816d75ff230b3cb8780ba78ea1859a0554b2e003ca3ddd9762d2324c7ca`
- `REFERENCE_ONLY_NOT_APPROVED/` 2 份文件未用于集成（README 明确未签收）。
- 记忆 V5：`D:\MAOMAO\handoff\mao-memory-original-plus-v5.html` SHA-256 `4766f0d9d3465b74197ec034b5efb4a0190e9799b6737a0b874b838c17ecc1e9`；设置 R3 交接包 `D:\MAOMAO\handoff\settings-r3-incoming\MAOMAO-settings-R3-handoff.zip` SHA-256 `b008544ad6fa088bc72a11a89477b78958aa75346fed4e760531969d23204e14`。

## 12. 失败项、未验证项与授权边界

- **NOT VERIFIED**：六尺寸 Android 手机真机；MI PAD 4 横屏、软键盘、安全区、完整触控/滚动/弹层/刷新、真机性能/落雪 CPU；最终 `.98` 面板真机复测；真实 AI Key 功能；真实云账号与设备配对、云端诊断；真实音视频群通话、语音预览；真实多账号云端隔离；多选转发、V19 翻译语言选择、群邀请/转让/退群/群背景、一起听歌跨设备同步；全局设置各分类表内未测边界。
- **BLOCKED / 待所有者裁定**：缺签收原件的旧二级页入口保留/替换决定；旧版入口清理与对应被锁定测试的调整；是否将 Chrome 61/MIUI Browser 纳入正式支持基线并继续扩展运行时 observer 覆盖的 JS 注入样式；95 分签收需要先补齐上述真机与真实凭据验证及新版原件。
- **未做授权外操作**：未合并 main，未部署 QA/生产，未修改 Worker/正式数据/用户数据结构，未修改已签收视觉母版，未删除已有功能，未放宽有效断言，未把 NOT VERIFIED 写成 PASS。

## 13. 下一窗口接手

见 `docs/engineering/STAGE11-HANDOFF-20261216.md`（含 D 盘路径、分支 HEAD/干净状态、依赖版本、GitHub 恢复步骤、任务清单、原件哈希、精确下一步命令、风险与授权边界）。