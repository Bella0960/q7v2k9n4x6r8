# MAOMAO｜第四轮完整性恢复 · 最终交付报告（2026-12-19）

- 候选分支：`integration/qa-mobile-candidate-1218`
- 本轮基线（上一轮已发布 QA）：`8a1ac8cef3d29e42922d4d48b4d4bbbc16b68e59`
- 本轮候选代码/测试 SHA：`ff2b8f64d2b4e29efd485ab10a5c3a2e2cd92021`
- 唯一 QA 站：https://preview.mao520.com
- 唯一总控：`Bella0960/web-runtime-lab` Issue #10
- 本轮签收线：**90/100**；真机视觉最终签收仍由用户确认。

## 1. 本轮实际修复内容与提交 SHA（由旧到新）

| 提交 | 内容 | 关键文件 |
|---|---|---|
| `92ca11ea` | 照片/本地文件/新建文本文件改为正式媒体仓储持久化（`PhoneStorage.MediaRepository`，IndexedDB `mao-assets`）；消息写入 `assetId`，异步 hydrate 为页面 dataURL（小载荷另按旧签收契约保留 data URL 镜像，见 `ff2b8f64`）；撤回/删除/清空会话释放引用与孤立资产；失败保留安全 fallback 并 toast；贴纸改为 `sticker_libraries` + `MAOMAOWallpaperStore` IndexedDB；角色贴纸收藏、角色专属表情库注入 AI 提示、流式隐藏 `[[MAOMAO_STICKER:...]]` 标记并落独立 sticker 消息；历史只存 `stickerId`，重玩不注入/不附发表情 | `shared/js/chat-v21-chat-runtime.js`、`shared/js/chat-v21-p0.js`、`shared/js/chat-v21-bridge.js`、`chat/v21/r21.html` |
| `0a3bcb3a` | 情侣空间在 768–1100px 平板宽度下取消原稿 `max-height:850px` 限高，`.phone` 撑满 `100dvh`，消除底部约 174px 空白；未改动原稿视觉变量 | `couple/couple-adapter.js` |
| `fa22fc9c` | 修复单聊点击背景空白不打开背景选择器（实际点击目标为铺满页面的 `#chatStream`）；增加 `.phone{overflow:hidden;overflow:clip}` 兼容规则，修复输入框聚焦后 `.phone` 自动横向 `scrollLeft=15` 导致整页左移 15px | `shared/js/chat-v21-p0.js`、`chat/v21/r21.html` |
| `1c15e3f0` | 新增通话最小化/恢复/挂断连续流程回归；新增九档宽度（360/375/390/393/411/412/430/600/768）浏览器几何回归 | `tests/chat-call-minimize-flow.browser.test.mjs`、`tests/r4-mobile-nine-width.browser.test.mjs` |
| `d82d297a` | 九档测试补充线下赴约左侧栏抽屉打开/关闭、四边界检查 | `tests/r4-mobile-nine-width.browser.test.mjs` |
| `711c0122` | 九档测试补充日记页面满宽、无上下多余滚动区域检查 | `tests/r4-mobile-nine-width.browser.test.mjs` |
| `ff2b8f64` | 修复首个 QA 门禁 gate49 暴露的既有签名回归（`chat-image-reload.browser.test.mjs`）：保留旧 R21 附件契约的小载荷 data URL 镜像，同时继续以 IndexedDB `assetId` 持久化；大媒体只存 `assetId`，绝不保存 `blob:` 引用。同步更新本轮新媒体测试期望并保持旧测试断言不变 | `shared/js/chat-v21-p0.js`、`tests/chat-media-sticker-persistence.browser.test.mjs` |

本轮未合并 `main`、未修改生产环境、未另建测试站、未重做已完成 P0-01～P0-05。

## 2. 剩余任务完整矩阵

状态口径：**已发布（含本轮 QA）**＝已进入本轮 QA 构建（上一轮已发布的 P0-01～P0-05 仍保留）；**已接入界面未接通业务**＝有界面但运行时未完整消费；**未完成**＝本轮未做；**待用户真机确认**＝自动化无法替代。

| 检查项 | 开发状态 | 发布状态 | 验证证据/缺口 |
|---|---|---|---|
| 首页进入单聊、群聊与历史恢复 | 完成 | 已发布（含本轮 QA） | `chat-light-surfaces-browser`、`r4-chat-journey`、`chat-group-generation` 通过 |
| 消息发送、生成、重试 | 完成 | 已发布（含本轮 QA） | `chat-core-send-recovery`、`chat-api-error-recovery`（25/25）通过；503 重试不重复插入用户消息 |
| 停止生成 | **未实现** | — | 原稿 `V19-R21(2).html` 与旧正式聊天页均无停止生成按钮或取消入口；本轮不擅自新增界面/功能，待用户确认是否需要及交互设计 |
| 长按消息菜单、加号菜单 10 项 | 完成 | 已发布（含本轮 QA） | `r4-chat-journey` 实测 650ms 长按打开 `#r12Menu`（含引用）、加号矩阵 10 项；`chat-rich-messages` 通过 |
| 富消息发送/接收/点击/刷新恢复 | 完成 | 已发布（含本轮 QA） | `chat-rich-messages.browser.test.mjs` 通过（`P0_04_RICH_MESSAGES_PASS`） |
| 语音消息、语音/视频通话、最小化、返回桌面、恢复、挂断 | 完成 | 已发布（含本轮 QA） | `chat-call-minimize-flow` 对 voice/video 双分支通过；`chat-call-title` 1/1、`chat-call-experience` 通过 |
| 单聊对话设置 01–07 界面与存储 | 完成界面与事件 | 已发布（含本轮 QA） | `chat-v21-settings-identity` 7/7；`r4-chat-journey` 实开 01–07 并返回 |
| 单聊对话设置运行时消费 | **部分（已接入界面未全部接通业务）** | — | 多数原型项仅写 `v21_chat_settings_<id>` + `mao:chat-setting-change`，runtime 未逐项消费；`textSnow/chatAvatar` 仍走原稿内存偏好；本轮未扩大为新功能 |
| 聊天背景上传、预览、保存、刷新、角色隔离 | 完成 | 已发布（含本轮 QA） | `r4-chat-journey`（A 保存刷新恢复、B 无背景）、`r4-background-picker`、`settings-r3-chat-background`（8/8）通过 |
| 线下赴约入口、发送、返回、侧栏、背景 | 完成 | 已发布（含本轮 QA） | `r4-chat-journey` 进入 `from=chat&id=A` 并返回；`date-generation-persistence` 16/16；`r4-date-bg-picker` 通过；九档侧栏 360/390/768 与全九档几何通过 |
| 群聊创建、成员管理、群设置 01–04、自动轮转≤3 | 完成 | 已发布（含本轮 QA） | `group-settings-runtime`、`group-settings-home`、`group-settings-alignment`、`chat-group-generation`、`r4-chat-journey` 通过 |
| 朋友圈真实好友/角色数据关联 | 完成 | 已发布（含本轮 QA） | `moments-publication` 通过；`r4-chat-journey` 确认展示真实角色“林深”、无演示“静寂观测站” |
| 照片/文件/贴纸发送、刷新、退出重进、新页面重开、账号/角色隔离、删除清理、失败回退 | 完成 | 已发布（含本轮 QA） | `chat-media-sticker-persistence.browser.test.mjs` 全链路通过（`P0_MEDIA_STICKER_PERSISTENCE_PASS`）；`chat-image-reload.browser.test.mjs` 旧签名契约通过 |
| 九档宽度（360/375/390/393/411/412/430/600/768） | 完成自动几何 | 已发布（含本轮 QA） | `r4-mobile-nine-width` 覆盖桌面、情侣空间、日记、R21 输入聚焦、赴约输入区/侧栏、创建群聊浮层，全部通过 |
| 已定稿视觉原稿核对 | 完成记录，未重绘 | — | 见第 3 节；V38 口径冲突、背景预设缩略图网格缺口仍未关闭 |
| 性能优化前后数据 | **未完成** | — | 本轮未做性能测量，不虚报指标 |
| 完整 51 项发布门禁与 QA 发布 | 已完成 | 成功（run `50497078740`） | 51 项门禁通过并部署唯一 QA 站；线上 `sourceCommit`/account/SW 回读一致，见第 5 节 |
| 真机安装、系统键盘、系统文件选择器、Android/iOS/PWA 独立窗口 | **待用户真机确认** | — | 本环境仅 Chromium 自动化模拟，不替代真机验收 |

## 3. 原稿来源、差异与冻结范围记录

1. **V19 聊天页面 / R21 原稿**：`V19-R21(2).html`（附件 `38461114764687106/attachments/V19-R21(2).html`，330400 bytes，sha256 `8be45233c18aaedc86433c1cad09c619b050268137c9cee10e5e9a694f5609ab`）。与当前 `chat/v21/r21.html` 比对：原稿 162 个 `id` 全部保留（missing=[]）；当前 164 个仅新增 `v31-call-log`、`tablet-fluid-fit`。关键 CSS token `--paper:#f7f7f7`、`--ink:#111`、`--accent:#886060`、`Songti SC`、`Courier New` 与 `#r12Menu`、`.call-screen`、`#p-chatSettings`、`#p-groupSettings`、`#p-moments`、`#p-offline` 均在。新增兼容规则 `.phone{overflow:hidden;overflow:clip}` 只锁定隐藏页 `translateX(15px)` 造成的横向滚动，不改变正常静态视觉。
2. **R21 通话组件及最小化**：`chat/call/call-v2.css` 保留原稿关键数值 `.call-avatar` 140×180、`.moved` top 80/left 25/80×100、`.call-msgs` bottom 130/max-height 45% 等；`voice-call.html`/`video-call.html` 保留 `#callMin/#callForm/#callMsgs/#callAvatar`。最小化恢复、桌面通话条、挂断、历史记录、`mao_call_session` 清空由新回归覆盖。
3. **R3 设置页面**：归档 `mao_work/ARCH-003/orig-129d70c4.html`（sha256 `99df8dad36d097348decfa72066048cffce87f0d32eb4d492ef8fcdbc48a4824`）及 `docs/engineering/stage13-acceptance-20261216/evidence/settings/extracted/01..13`。逐页对比当前 `settings/settings.html` 的 `PAGES`：
   - 01、04–13 的 `body` 与原稿提取正文一致；
   - 02 `body` 仅删除已确认废弃的写死 `sk-proj-` 前缀节点并增加 `placeholder="PASTE FULL API KEY"`（P0-03 / `684998a5` 业务修复）；
   - 03 `body` 仅将演示标签 `LOCAL PREVIEW / DEMO ONLY` 替换为真实请求标签 `MINIMAX / LIVE REQUEST`；
   - CSS 差异仅 `:host` → `:root` 作用域转换（嵌入 iframe 需要）与 05 页 `.theme-dark` → `body.theme-dark` 限定，未改原稿字号、字距、颜色、边框、留白与布局。
4. **V38 模型选择浮层口径冲突**：`docs/engineering/R3-02-MODEL-FOLD-20261219.md` 记录用户已正式否决 V38 白透磨砂居中弹窗，要求 R3-02 原稿区域内原地折叠；当前候选（冻结 `4672afc8`）保持 `.mao-model-fold` 折叠。**本轮新清单再次提到“V38 模型选择浮层”，但未提供新的用户确认；本轮没有回退或恢复 V38，也没有改折叠样式**，需用户明确以哪一个为准。
5. **群聊设置**：保留原稿 01–04 板块结构；P0-05 已接通正式 `phone_groups.group.settings` 与成员字段；本轮仅回归，无视觉重设计。
6. **线下赴约及侧栏**：`chat/date/date.html` 使用原稿 `.v5-scene .drawer#drawer` 左侧抽屉（宽约 79%、最大 316px，全高），由 `#sceneMeta` 打开，`#closeDrawer` 关闭；旧 `writing-pop` 美化抽屉保留在 DOM 中但保持隐藏，未替换成底部抽屉。实测 360/390/768：`left=0`、宽 284.4/308.1/316、高等于视口高度；九档均无越界，可正常关闭。
7. **桌面挂件/桌面壁纸**：未改原稿桌面视觉；`r4-desktop-wallpaper` 通过，桌面个性化/图标几何由既有 51 项门禁内测试覆盖；真机触感/拖拽待用户确认。
8. **朋友圈**：沿用原稿结构与正式角色库，真实角色发布与展示验证通过，无演示数据残留。
9. **日记**：真实页面 `diary/diary.html` 在 360/390/768 与全九档 `docW==vw`、`docH<=vh`、主体满宽无上下多余区域；2026-12-18 独立打开全屏适配 CSS 保留原稿视觉变量。旧非门禁脚本 `tests/diary-v19-phase1.browser.mjs` 仍按旧“平板居中限宽≤461/501”断言，属于 12-18 全屏适配后的历史基线漂移，本轮未改旧断言、未纳入 51 项门禁。
10. **情侣空间**：仅修复 768–1100px `.phone` 高度限高（`couple/couple-adapter.js`），无其他视觉改动；九档满屏验证通过。
11. **背景选择器预设缩略图网格（未完成）**：矩阵第 27 项要求的三张预设缩略图 + 选中态 + 本地图片入口 + `[ CLOSE ]` + 预览确认尚未接入；历史记录缺少最终参考截图，本轮按“不得自行设计替代版本”保留缺口，不伪称已完成。

## 4. 自动化与浏览器测试结果（本地，Chromium 146）

本轮新增/更新的永久回归：

- `tests/chat-media-sticker-persistence.browser.test.mjs` → `P0_MEDIA_STICKER_PERSISTENCE_PASS`：贴纸导入/收藏/角色 tab/AI 提示与解析/刷新恢复/角色 A-B 隔离；照片、文件、新建文本文件 IndexedDB 还原；新页面重开、删除会话清理、非法图片、`putBlob` 失败 fallback。
- `tests/r4-chat-journey.browser.test.mjs`（390px）→ `PASS R4 chat journey @ 390px`：首页→单聊/群聊、群成员管理、新建群落盘、单聊设置 01–07、650ms 长按、加号 10 项、输入聚焦 `scrollLeft=0`、mock SSE 发送、聊天空白打开背景→预览→保存→刷新恢复→角色 B 隔离、赴约进入/返回、朋友圈真实角色、零 pageerror。
- `tests/chat-call-minimize-flow.browser.test.mjs` → `PASS R4 chat call minimize and hangup flow`：voice/video 的接通→发文字（不伪造对方回复）→最小化条→桌面显示→恢复（`resume=1`、`restored=true`、历史保留）→再次最小化→挂断→返回 r21→`mao_call_session` 清空、通话条消失、`chat_history_call-role` 最后记录 `type:'call'`。
- `tests/r4-mobile-nine-width.browser.test.mjs` → `PASS R4 mobile nine-width geometry @ 360/375/390/393/411/412/430/600/768`：桌面、情侣空间、日记、R21 聚焦、赴约输入区/头像/侧栏、创建群聊浮层。

本轮已通过的关键本地回归：

- `chat-rich-messages.browser.test.mjs` → `P0_04_RICH_MESSAGES_PASS`
- `chat-image-reload.browser.test.mjs` → 1/1（旧 R21 附件签名契约：图片/文件重载与字节一致下载；修复后通过）
- `chat-group-generation.browser.mjs` → `P0_GROUP_GENERATION_BROWSER_PASS`
- `date-generation-persistence.browser.mjs` → 16/16
- `group-settings-runtime.browser.test.mjs` → `P0_05_GROUP_SETTINGS_PASS`
- `group-settings-home.browser.test.mjs` 2/2、`group-settings-alignment.browser.test.mjs` 2/2
- `r4-background-picker.browser.mjs`、`r4-date-bg-picker.browser.mjs`、`r4-desktop-wallpaper.browser.mjs` 通过
- `settings-r3-chat-background.browser.test.mjs` → `pass=8 fail=0`
- `chat-v21-settings-identity.browser.mjs` 7/7
- `chat-call-title.browser.test.mjs` 1/1
- `moments-publication.browser.mjs` 通过
- `diary-adapter.browser.mjs` 17/17（`npm run test:app:diary:browser`）
- 临时九档审计脚本输出 `issueCount 0`（不作为视觉签收，只作几何辅助证据）。

历史非门禁基线漂移（未删除、未改断言）：`diary-v19-phase1.browser.mjs`（600/768 平板限宽旧断言）；`chat-bottom-ui.browser.mjs`、`chat-atomic-multipage.browser.mjs`（旧聊天页选择器基线）；`offline-v19-scene.browser.mjs`（依赖外部 `127.0.0.1:8791` 服务）；`settings-r3-source.browser.mjs`（需外部原始导出 `SRC`/`R3_OUT`，非 `node --test` 自动发现）。

完整 51 项发布门禁与 QA 回执：见第 5 节（由公共隔离工作流执行，不删除断言、不降门禁）。

## 5. 唯一 QA 站发布回执

- 发布工作流：`Bella0960/web-runtime-lab` `reusable-qa-request.yml`，`operation=release`、`confirmation=qa-only`、精确候选 SHA `ff2b8f64d2b4e29efd485ab10a5c3a2e2cd92021`。
- 运行编号：`50497078740`（https://github.com/Bella0960/web-runtime-lab/actions/runs/50497078740）。
- 前次运行 `50494045867`（候选 `711c0122`）在完整门禁 gate 49（`node --test --test-concurrency=1`）失败，失败项为既有 `tests/chat-image-reload.browser.test.mjs` 的“image is persisted through runtime”：定位为本轮媒体持久化改造移除了旧签收所需的 `photo`/`file.url` data URL 镜像。已以 `ff2b8f64` 兼容修复（小载荷保留旧镜像 + IndexedDB assetId 主存；大媒体仅 assetId；无 `blob:`），未修改/删除旧测试断言；本地旧测试 1/1 与新测试均通过后重新触发。
- **状态：成功（success，完成时间 2026-12-19T14:22:59Z）。完整 51 项门禁（含 `npm ci`、build、PWA 导航、Chromium + WebKit 浏览器、完整 `node --test --test-concurrency=1`、encounter 门禁、fanwai build smoke）全部通过后部署既有 QA Worker，未触碰生产环境、main 或 identity core。**
- 线上回读（2026-12-19 实时 curl，带 `?t=` 防缓存）：
  - `https://preview.mao520.com/qa-build-receipt.json` → `sourceCommit: "ff2b8f64d2b4e29efd485ab10a5c3a2e2cd92021"`（与候选构建一致）；
  - `/account/index.html` → `release:"ba9fa532c2cb131cdb6d38b6"`、`git:"ff2b8f64d2b4e29efd485ab10a5c3a2e2cd92021"`、`gitShort:"ff2b8f6"`；
  - `/sw.js` → `phone-app-pwa-v322-ba9fa532c2cb131cdb6d38b6`。
- 说明：QA 构建对应当前候选 `ff2b8f64...`；随后文档更新提交仅修改 `docs/engineering/*`，不改变产品源码或构建产物。

## 6. 用户手机验收清单（真机 / PWA）

1. **九档与全屏**：Android 手机（360/390/393/411/412/430 左右）与平板/桌面模式 600/768：桌面、情侣空间、日记、R21 聊天、赴约、创建群聊浮层无左右/上下白边、无裁切、无输入框被键盘遮挡；键盘收起后布局恢复。
2. **聊天主干**：首页进入单聊 A → 输入并发送 → 正常生成回复；断开网络/使用失败响应后确认出现 `[ RETRY ]` 并可重试成功且不重复用户消息。长按消息检查菜单；点击加号检查 10 项；发送富消息/贴纸并刷新恢复。
3. **通话**：分别发起语音/视频通话 → 输入文字 → 最小化 → 回到桌面确认通话条 → 点击恢复 → 再次最小化 → 挂断；确认通话历史与状态恢复，无白框。
4. **背景**：点击单聊空白处换背景→选图预览→确认保存→刷新恢复；切到角色 B 确认背景独立；退出聊天重进确认保留；赴约点击背景换图与侧栏打开/关闭。
5. **照片/文件/贴纸持久化**：发送照片、本地 txt 文件、新建文本文件、导入贴纸；刷新、退出并重进、完全关闭 PWA 再打开后仍可见；切换角色 A/B 不串数据；删除会话后确认资源清理；选非法图片有明确提示不假成功。
6. **设置、群聊、朋友圈、赴约**：单聊设置 01–07 可展开/修改/返回；群聊设置 01–04、成员管理、建群、自动往返不超过 3 轮；朋友圈仅真实角色无演示数据；赴约输入/发送/返回聊天正常。
7. **R3 设置与模型选择**：02 默认模型当前为页内折叠（历史 V38 已被否决），请确认是否符合你本轮要验收的视觉口径；若你确认要恢复 V38 请明确指示。
8. **情侣空间与日记**：重新确认 768 平板无底部空白、日记无上下多余区域、左侧栏不挤出屏幕。

## 7. 尚未完成的功能与真实阻塞

1. **背景选择器预设缩略图网格**：缺少最终参考截图；未自行设计替代。
2. **停止生成**：原稿与旧正式聊天页均无此入口，本轮不新增未确认功能；需用户确认是否立项并给出交互位置。
3. **对话设置运行时消费**：01–07 界面与事件已恢复，多数原型设置尚未被 runtime 消费；本轮未扩大为新增功能。
4. **V38 与 R3-02 折叠口径冲突**：需用户确认；当前保持已否决 V38 后的 R3-02 原地折叠。
5. **真机与平台验证缺失**：本环境无 Android/iOS 实体设备与真实 PWA 安装、真实系统键盘、系统文件选择器、真实服务商；全部标“待用户手机验收”，不得由 Chromium 自动化替代。
6. **性能前后数据**：本轮未做性能优化测量，不虚报指标。

## 8. 分项评分与总评分（工程/自动化口径，待用户签收）

| 维度 | 得分 | 说明 |
|---|---:|---|
| 原稿一致性/视觉恢复 | 14 / 15 | 原稿结构、关键 token 保留；V38 冲突与背景预设网格未关闭 |
| 功能完整性 | 14 / 15 | 主干/富消息/媒体/通话/赴约/群聊/朋友圈闭环；停止生成与设置消费缺口 |
| 业务接线 | 13 / 15 | P0-03～P0-05 主链路已接；多数对话设置原型项未消费 |
| 数据持久化与隔离 | 15 / 15 | 媒体/贴纸 IDB、刷新/重开/角色隔离/清理/失败回退通过 |
| 交互连续性 | 9 / 10 | 真实顺序旅程、通话最小化、侧栏、背景通过；真机键盘/PWA 待测 |
| 移动端九档适配 | 9 / 10 | 九档几何全过；实体 Android/iOS/WebKit 待用户确认 |
| 性能 | 3 / 5 | 无新增明显回归，但未做前后测量 |
| 测试与工程纪律 | 9 / 10 | 新增永久回归、未删断言；历史非门禁基线漂移待清理 |
| QA 发布与回执 | 5 / 5 | 51 项完整门禁通过；唯一 QA 站 `sourceCommit` 与候选 `ff2b8f64...` 一致，SW 版本已回读确认 |
| **总分** | **91 / 100** | 达到 90 分阶段签收线；最终以用户真机确认为准，不宣称正式完成 |

## 9. 下一步施工起点

- 用户完成手机验收后，根据反馈处理真机视觉/键盘/PWA 差异；
- 若用户确认：补“停止生成”交互（需原稿/授权）与背景预设缩略图网格（需最终参考图），并决定 V38 与 R3-02 折叠的最终口径；
- 补齐对话设置 01–07 未消费项到正式 runtime（按已有后端能力最小接线，不重设计页面）；
- 做一次真实性能前后测量并记录构建 SHA、设备/视口与指标；
- 清理/更新历史非门禁基线测试（先确认旧需求，不删断言绕过门禁）。