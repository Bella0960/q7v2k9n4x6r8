# MAOMAO｜第六轮真机反馈定点修复与局部交互整改 · 交付报告（2026-12-20）

- 候选分支：`integration/qa-mobile-candidate-1218`
- 本轮基线：第五轮已发布 QA 候选 `d7a030499890a0592cbc8fb18f0688751aa86c4f`；本轮施工起点文档 HEAD `f57187c38fcd127628804f5bd785b44fa52ed4d0`（第五轮报告/矩阵/交接文档）
- 本轮产品/测试提交（均已推送）：
  - `6127f34e304f527829b0ab9ba710c9f6c2fff677`：定点恢复首页简洁封面选择器并隔离单聊/赴约背景误触（P0-01～P0-05）
  - `851e97f970f414fdc7fad86bdf1e822c96b705a0`：赴约侧栏改用真实触摸手势识别并锁定方向（P0-06）
  - `069b471bc54e26adeda41f1cacbe1675777914a8`：接通 ME 本人档案正式回填编辑、头像封面与面具切换（P0-07）
  - `9fbb9b7c9a88c43c6b9fe48d1dbbbbc70c649cc3`：朋友圈图片接入正式媒体仓储、评论点击回复/长按删除与角色真实 AI 生成请求（P0-08～P0-10）
  - `cc2401aa9796bff3dea12ec88af75e6944a08e7e`：恢复通讯录拼音与英文首字母动态分区（P0-11）
  - `ee3e6ce0a402579bf5da1a0c9722aff3e64d2772`：接通心声每轮生成解析落库与单聊角色头像点击解密（P0-12～P0-13）
  - `c03209b7dae31e3f1d46898c3e56906dea77559e`：将第六轮专项回归纳入默认 Node 测试发现（仅 6 个测试文件 100% rename，无产品代码变化）
  - `9e013365d5f1385367c0d6b0e237872794cf488e`：稳定通讯录动态更新回归的渲染等待条件（仅 `tests/r6-contacts-pinyin.browser.test.mjs` 等待条件由数量改为等待新联系人“白露”，无产品代码变化；修复后连续 3 次通过）
- 最终 QA 产品候选 SHA：`9e013365d5f1385367c0d6b0e237872794cf488e`（已推送；完整 51 项门禁通过；已发布唯一 QA 站）
- 唯一 QA 站：https://preview.mao520.com （发布回执见第 6 节）
- 唯一总控：`Bella0960/web-runtime-lab` Issue #10
- 本轮文档：`docs/engineering/R6-ROUND6-FINAL-20261220.md`、`docs/engineering/R6-CHAT-FEATURE-MATRIX-20261220.md`、`docs/engineering/R6-TAKEOVER-20261220.md`（仅 docs 提交，不改变构建产物与 QA 回执）
- 当前阶段验收线：**90/100**。本报告不使用总评分掩盖具体问题；逐项关闭情况、真实阻塞与仍需真机确认的项目分别列明，不宣称正式 95 分或真机签收。

状态口径：**原稿/历史实现已核对** / **交互已恢复/修复** / **正式业务已接通** / **自动化已验证** / **QA 已发布** / **用户真机已签收** 分别记录，互不替代。

## 1. 施工范围、原稿与历史依据

本轮严格限定为 P0-01～P0-13 定点整改，不进行全局重构、统一视觉、全站恢复或顺手优化。施工前先查资料库/归档原稿与仓库历史正式实现，只提取对应页面、组件、事件；修改前基线均为第五轮已发布候选（`f57187c3` 文档 HEAD，源码等同 `d7a03049` 产品线）与更早的 R4 前历史提交。

归档原稿（`mao_work/round5-originals/`，工作副本不入源码提交）：

| 原稿 | SHA256 | 本轮用途 |
|---|---|---|
| `offline-cinematic-v10-sidebar-v5.html` | `382f8f9098ed0d952e65babbfe76b8dc478a6797b78033178981e05ac61a6713` | P0-06 赴约侧栏 `#drawer`、原稿侧滑打开/关闭机制与视觉边界 |
| `V19-R21(2).html` | `8be45233c18aaedc86433c1cad09c619b050268137c9cee10e5e9a694f5609ab` | 单聊/群聊/特殊消息结构交叉核对；`.inner-voice/.inner-hint/typingTimer/50ms` 原稿依据 |
| `diary-v19-hidden-functions-v4.html` | `65e9d153afab0e22fc95ba8846cf63561b04715f69306c06a0d6db4d6d0bfe29` | 心声解密 `decryptVoice()`/`typingTimer` 50ms/字 交叉核对 |
| `V19-R34-chat-home.html` | `5eb8920295cc9e2df3f222db4f72922ca20f4d7596f4ecd4b13d58cb33811a2a` | 聊天首页既有结构与交互核对；P0-01 简洁浮层 `BACKGROUND / SELECT 01–03`、`.cover-grid/.cover-opt/.cover-file` 与 `openCoverPicker()` 在第五轮基线 `chat/v21/home.html` 已存在，本轮直接复用，不重画 |
| `header-b-independent-back-row.html` | `c1cbaec45bfd4a2d244e5b9866c1f24977058e1d9dd6ae3a5675fbfa5dfb0980` | 赴约顶部 Header B 依据（本轮冻结，未修改） |
| `system-terminal-settings-v9-function-repair-r3.html` | `74711e90deda260d9f445598fd9f4f33c4fb3d8b0c7040c3ce8bd81f80d6d731` | R3 设置（本轮冻结，未修改） |
| `mao-group-qr-v1.html` | `d6b324b8bfb62895d6e7f36933a6c5984fa9eacbb2a5cad156f6436a1df0dd01` | 群聊二维码/群资料原稿交叉核对（本轮未改群聊） |

历史正式实现定位：`git show f57187c3:<path>`（第五轮发布基线）、`git show 5b5d2f96:<path>`（R4 前）、`git show 39a5de40`（R4 背景第一次改造）、`git show 23defb31`、`git show 97d16117` 等。P0-04 的 R4 影响面另见第 5 节。

原稿缺口（如实记录，不自行设计替代）：

- 通讯录最终独立原稿不在资料库 6 份归档中；P0-11 只恢复通讯录分类/排序逻辑，沿用 R5 已确认的列表视觉与结构，不改头像、布局、字体、留白、编号。
- Special Messages / ACTION CENTER 完整原稿未归档；P0-13 复用第五轮已复用的 `.inner-voice/.inner-hint/decryptSpecial/50ms` 结构，不自行重设浮层视觉。
- P0-09 评论长按操作菜单复用现有居中半透明 `head()/row()/closeBtn` 原稿菜单样式，不另造白卡片或底部抽屉。

## 2. P0-01～P0-13 逐项完成情况

### 第一批：背景交互定点恢复与封面闪烁（P0-01～P0-05，提交 `6127f34e`）

**P0-01 聊天首页封面更换界面 — 已完成（自动化已验证，真机待确认）**

- 修改位置：
  - `chat/v21/home.html`：`.cover-grid`/`.cover-opt`/`.cover-file` 原稿 CSS 第 293～297 行；顶部 `.homebanner` 第 494 行改为 `onclick="openCoverPicker()"`；`setCover()` 第 498 行；`openCoverPicker()` 第 499 行（原稿浮层：左上 `BACKGROUND`、右上 `SELECT 01–03`、三张并排雪景 `.cover-opt`、下方 `[ 选择本地图片 ]`、居中 `[ CLOSE ]`，无大预览区/重复按钮/额外保存层级）。
  - `shared/js/chat-v21-p0.js`：`installR4BackgroundPicker()` 第 3027 行起，`SURFACES` 第 3280～3283 行移除 `.homebanner`（home 首页）条目，停止在聊天首页捕获点击打开 R4 复杂选择器。
  - `shared/js/chat-v21-bridge.js`：`installR34CoverSync()` 第 495 行起，包装 `setCover` 持久化，保留 `changeHomeCover` 兼容并增加旧 R4 `home_cover_bg` 一次性迁移到 `chat_list_cover_v1`（仅正式键为空时读 `MAOMAOWallpaperStore.getByKey('home_cover_bg')`，写回并更新 `state.cover/applyHomeCover()`；迁移标记 `chat_list_cover_migrated_v1`）。
- 原稿/复用：直接复用 `home.html` 既有原稿简洁选择浮层与 `openCoverPicker()`，未新增视觉组件、未重设背景管理页。
- 正式接线：预设 `snow|forest|ridge` 与本地 `data:image/` 写入 `localStorage['chat_list_cover_v1']`；点击预设或本地图后 `setCover` 应用并持久化；关闭/取消只 `closeOverlay()` 不调用 `setCover`，不误改当前封面；刷新/退出重进读取正式键。仅聊天首页顶部指定封面与原稿已存在的抽屉背景入口保留，未给整个首页绑定，不扩散到其他应用。
- 测试证据：`tests/r6-background-scope.browser.test.mjs`、`tests/r4-background-picker.browser.mjs`、`tests/r4-chat-journey.browser.test.mjs` 通过。
- 真机待确认：点击顶部封面、选择本地图片与系统文件选择器、关闭取消、刷新持久化及视觉像素。

**P0-02 单聊背景更换交互局部回退 — 已完成（自动化已验证，真机待确认）**

- 修改位置：
  - `shared/js/chat-v21-p0.js`：`installR4BackgroundPicker()` 删除 `#chatStream`/`#p-chat` 空白点击捕获打开复杂选择器逻辑（原第 3290 行附近）；`currentKeyFor/elFor/preload/SURFACES/renderRoute` 移除单聊 `#p-chatSettings .hero` 背景键与元素（`chat_settings_hero_<cid>`），保留正式聊天背景键 `chat_bg_<cid>`。
  - 未修改单聊原入口：`chat/v21/r21.html` `chatSettings → 聊天背景 → #p-wallpaper` 原稿页（三预设 `.wp-grid` + 本地图 + `.wallpaper-preview` + SAVE/NONE/BACK）保留。
- 正式业务保留：单聊背景配置、角色独立背景、本地图片持久化、IndexedDB `MAOMAOWallpaperStore`、旧数据兼容、背景显示效果均未回退；仅回退未经确认的空白点击与复杂界面。
- 测试证据：`tests/r6-background-scope.browser.test.mjs` 验证单聊背景空白区点击 20 次、消息容器/settings hero 不弹壁纸选择器；`tests/r5-background-wallpaper.browser.test.mjs`、`tests/r4-background-picker.browser.mjs`、`tests/r4-chat-journey.browser.test.mjs` 通过。
- 真机待确认：连续点击空白 20 次不弹层、正常点击消息/头像/译文/输入框/滚动不受影响、原设置入口仍可换背景。

**P0-03 赴约背景误触修复 — 已完成（自动化已验证，真机待确认）**

- 修改位置：`chat/date/date.html` 移除 R4 `installDateBgPicker()`、`window.__r4DateBgPickPending` 与 `.r4-bg-*` 相关逻辑/CSS；保留赴约原侧栏背景入口 `#bgImageBtn/#bgImageFile/#bgClearBtn` 与 `date_writing_opts.bgImage` 持久化；赴约顶部 Header B 未修改。
- 验证：普通点击赴约背景不弹壁纸选择器；原侧栏换背景与已保存自定义背景保留；`tests/r6-date-drawer-touch.browser.test.mjs`、`tests/r4-date-bg-picker.browser.mjs`、`tests/r6-background-scope.browser.test.mjs` 通过。
- 未将聊天首页简洁选择器接入赴约；未改动赴约顶部头像/角色名/场景信息/字体/布局。

**P0-04 背景修改影响范围核查 — 已完成核查并记录，未获授权范围未改动**

- 本轮实际改动仅限：聊天首页顶部封面入口恢复 + R4 首页捕获移除；单聊空白/设置 hero 的 R4 捕获移除；赴约 R4 背景选择器移除与触摸侧栏修复；群聊、朋友圈、桌面、语音/视频通话、其他应用的背景事件均未在本轮主动修改。
- 仍存在且未擅自修改的 R4 共享/历史影响（详见第 5 节）：`.group-cover`（群聊设置顶部背景）与 `#p-moments .moment-cover`（朋友圈封面）仍被 `installR4BackgroundPicker()` 捕获点击；`index.html` 桌面空白点击更换壁纸（`39a5de40`）；`chat/call/call-shared.js` `#callBg` 空白点击更换通话背景（`39a5de40`）。本轮按要求未批量改，未全局删除监听器，建议与具体受影响页面、历史行为一并交用户授权后逐页恢复。
- 测试覆盖：`tests/r6-background-scope.browser.test.mjs` 验证单聊/首页安全范围与栏目切换；`tests/r4-background-picker.browser.mjs`、`tests/r4-date-bg-picker.browser.mjs`、`tests/r4-chat-journey.browser.test.mjs` 验证现有页面回归未越界。

**P0-05 聊天首页自定义封面切换闪烁 — 已完成（自动化已验证，真机待确认）**

- 根因：R5 基线中首页封面 `state.cover` 默认 `snow`，自定义 `chat_list_cover_v1` 由后续 bridge/异步流程替换，且 R4 `renderRoute('home')` 会异步 `loadInto` 默认/旧键，导致栏目切换先渲染默认再被替换；不是图片解码本身。
- 修复：`chat/v21/home.html` 第 475～476 行在 `state` 初始化后、`create('home', ...)` 首次渲染前同步读取 `localStorage['chat_list_cover_v1']`（仅接受 `data:image/` 或 `snow|forest|ridge`），直接赋给 `state.cover`，首帧即自定义封面；`shared/js/chat-v21-bridge.js` `installR34CoverSync()` 也同步读取正式键并 `applyHomeCover()`；`shared/js/chat-v21-p0.js` 移除首页 R4 异步 `loadInto('home_cover_bg')`/`renderRoute` home 分支，旧键迁移只在正式键为空时执行一次且不覆盖当前封面。
- 资源与乱序：复用同一 `state.cover` 和 CSS 背景值，不新增遮罩/loading/淡入；封面迁移有 `existing` 检查与 `chat_list_cover_migrated_v1` 标记，避免迟到异步结果覆盖。
- 测试证据：`tests/r6-background-scope.browser.test.mjs` 以 MutationObserver 连续 CHATS→CONTACTS→CHATS 20 次、CHATS→MOMENTS→CHATS、CHATS→ME→CHATS、刷新、重进及换自定义封面后再切换，断言不出现默认封面/灰色占位闪现和旧封面覆盖。
- 真机待确认：栏目连续切换 20 次、刷新/退出重进、更换封面后切换无闪屏、无旧封面回写。

### 第二批：赴约侧栏真机手势（P0-06，提交 `851e97f9`）

**P0-06 赴约侧滑无法打开 — 已完成（自动化真实触摸事件已验证，真机待确认）**

- 修改位置：`chat/date/date.html` 第 1830～1831 行新增 `.v5-scene.page{touch-action:pan-y;overscroll-behavior-x:none}`、`.v5-scene .story{touch-action:pan-y}`；第 4679～4708 行侧滑手势绑定（并保留侧栏视觉、位置、宽度、动画、内部字段与顶部 Header B）。
- 机制：在原 pointer 逻辑外新增真实 `touchstart/touchmove/touchend/touchcancel`；单指跟踪，8px 后方向锁定（`|dx| > |dy| * 1.2` 锁横向），锁定后横向 `preventDefault()`；结束阈值 `|dx| > 55 && |dx| > |dy| * 1.5`；右滑打开、左滑关闭；滑动后 350ms 捕获 click 抑制误触；起始于 `input,textarea,button,summary,a,[contenteditable],.msg-ops,.writing-pop,.writing-backdrop` 不接管（`.scrim` 允许关闭）；触摸 pointer 跳过原 pointer 分支以防双重触发；保留 Escape 与 Alt+ArrowRight 桌面兼容。
- 状态清理：`touchcancel` 调用 `endSwipe(e, true)` 清理方向/起点/计时器，不滞留半开状态；与 P0-03 配合背景空白点击不弹壁纸、不拦截侧滑。
- 验收：新增 `tests/r6-date-drawer-touch.browser.test.mjs`，使用 CDP `Input.dispatchTouchEvent` 真实触摸覆盖正常/慢速/快速侧滑、连续 5 轮开关、`touchCancel` 清理、纵向滚动、按钮起始不抢占、输入框聚焦后右滑/Escape/Alt+ArrowRight；通过。未新增按钮/未改侧栏位置/未改顶部。
- 真机待确认：Android 实际触摸屏侧滑、页面滚动与侧滑冲突、键盘弹出/收起、边缘手势与误触。

### 第三批：我的档案正式编辑（P0-07，提交 `069b471b`）

**P0-07 ME 页面个人资料无法编辑 — 已完成（自动化已验证，真机待确认）**

- 修改位置：`chat/v21/r21.html` 引入 `shared/js/mask.js`（`<script src="../../shared/js/mask.js"></script>`）；替换第 600～663 行 `editRecords`/`registerEditRecord`/`pickRecordImage`/`recordCompressImage`/`chooseRecordMask`/`saveRecordMask`/`saveEditRecord` 样机块（保留原有 EDIT RECORD 视觉 DOM/布局；非本人角色资料分支保留原样机逻辑）。
- 读取/回填：读取正式 `localStorage['myProfile']` 并合并 `MaskSystem` 的 `user_masks`/`active_mask_id`；多面具按当前激活面具字段为准，单面具 `myProfile` 优先；NAME→`nickname/name`、BIO→`sign/signature/signatureText/bio`、SEX→`gender/sex`、DOB→`birthday/dob`、COVER→`cover`、AVATAR→`avatar/avatarUrl/portrait`；预览使用现有 `photoCss()`；`[ SWITCH MASK ]` 调 `MaskSystem.ensureDefault()` 后列出真实 `user_masks`，过滤“默认身份/观测站档案/无面具”样机占位；`saveRecordMask` 只改草稿，取消不落盘。
- 编辑/保存：`pickRecordImage(kind)` 本人走正式 `#filePicker`；`recordCompressImage()` 用 canvas 压缩（头像 200×200 cover、封面 600×400 contain、JPEG 0.78）保存 `data:image/jpeg`，不再保存临时 `blob:` URL；`saveEditRecord()` 收集表单→`runtime.updateMyProfile(patch)`（或 `localStorage['myProfile']` 兜底）写入并回读校验名称，同步选中面具扩展字段及 `active_mask_id`，更新兼容缓存 `editRecords.Una` 与 `#p-me` DOM，调用 `window.__MAO_V21_SYNC_ME__()`，`go('me', true)`，提示“资料已保存”；不写 `ai_custom_characters`，不串写当前聊天角色；取消编辑不写原资料。
- 复用：复用现有 `MaskSystem`、`myProfile`、`runtime.updateMyProfile`、ME 页面原有渲染与 `EDIT RECORD` 页面，未新建第二套本人档案库、未新增卡片/重排输入框。
- 测试证据：新增 `tests/r6-me-profile-edit.browser.test.mjs` 通过：两个面具回填、取消不改、面具浮层无样机占位、切换面具取消不改、编辑姓名/简介/性别/生日/头像/封面保存、ME 立即更新、刷新保持、保存 m1 不影响 m2、切 m2 保存只更新 m2 并切 active、不误写角色。
- 真实缺口/待确认：本轮专项未独立切换账号验证隔离，沿用既有账号命名空间与 `mao-account-scope` 正式契约；建议真机以不同账号复核；真实系统文件选择器/裁剪压缩视觉待真机确认。

### 第四批：朋友圈图片、评论与角色 AI 生成（P0-08～P0-10，提交 `9fbb9b7c`）

**P0-08 朋友圈图片发布后变灰 — 已完成代码修复与自动化验证；历史已丢失资源无法恢复**

- 修改位置：
  - `shared/js/chat-v21-chat-runtime.js`：新增 `momentMediaCache`、`NS.momentImageCached(assetId)`、`NS.resolveMomentImages(assetIds)`（第 142～180 行，复用 `PhoneStorage.MediaRepository`/`mediaDataUrl` 读正式 `as_...` 并缓存 dataURL）；`NS.createMomentWithMedia(input)`（第 182 行起）逐张 `repo.putBlob(blob,{type:'image',mimeType,ownerType:'moment-image',ownerId:postId})` 写入 `as_...` assetId，写 `images:[]`、`image:''`、`imageAssetIds:[...]`；失败清理已上传资源并抛/返回错误不产生半成品；成功写缓存即时显示；`buildMomentPost`（第 232 行）统一正式 post 结构；`NS.createMoment` 支持 `imageAssetIds` 并兼容旧 `images`。
  - `shared/js/chat-v21-bridge.js`：`syncMoments` 第 2126 行起用 `momentSyncSeq` 防迟到覆盖；`mapMoment` 读取 `imageAssetIds`（runtime 缓存命中优先）或旧非 `blob:` 的 `images`；重建 `state.posts` 后异步 `resolveMomentImages`，仅 seq 未变且 `#p-moments.active` 时 `renderPosts()`+`paintMomentAvatars()`；`momentLegacyImages` 仅保留非 `blob:` 旧图，不伪造恢复。
  - `chat/v21/r21.html`：`publishMoment` 支持 Promise，有图片且 runtime 有 `createMomentWithMedia` 走异步正式路径，失败移除预览并提示“图片保存失败，动态未发布，草稿已保留。”不切页；成功才 `clearMoment(); go('moments',true)`；`__MAO_V21_PERSIST_MOMENT__`（`shared/js/chat-v21-bridge.js` 第 2304 行）读发布元数据。
- 正式链路：图片选择→canvas/Blob 处理→`PhoneStorage.MediaRepository.putBlob`（IndexedDB `maomao-assets` v2，`ownerType:'moment-image'`，`ownerId=postId`）→`imageAssetIds` 落 `localStorage['moments']`→列表/大图都经 `resolveMomentImages` 转 dataURL→刷新/重进/切栏目/Service Worker 更新后仍从正式 IDB 读取；不保存临时 `blob:` 地址；复用第四轮正式媒体仓储，不建朋友圈独立库，不改聊天附件/贴纸。
- 历史数据：旧数据若只保存临时 `blob:` 地址且原始 Blob 未进入 IndexedDB，原对象 URL 在会话/刷新后已失效且原始字节不可找回，属于不可恢复；未删除历史朋友圈、未伪造恢复成功，旧非 blob 图仍兼容显示。
- 测试证据：新增 `tests/r6-moments.browser.test.mjs` 通过：两张图片经 `#mediaGrid .media-tile` 文件选择→发布，`moments` 中 `images=[]`、`image=''`、`imageAssetIds` 两个 `as_...`、无 `blob:`；MediaRepository 取出两项 image Blob；列表/大图 data 显示、切 CONTACTS→MOMENTS、刷新后仍显示；旧 `tests/moments-publication.browser.mjs`（375/390/430）通过。
- 缺口/待确认：不同账号独立切换未在本专项单独跑（沿用正式账号命名空间与媒体仓储账号隔离契约，建议真机复核）；图片长时停留与系统文件选择器待真机。

**P0-09 朋友圈评论交互简化 — 已完成（自动化已验证，真机待确认）**

- 修改位置：`chat/v21/r21.html` 第 921～927 行：评论渲染 `.b3-comment` 移除每条常驻 `[ REPLY ]` 与 `[ DELETE ]`；`b3CommentOwned`、`b3Reply`（点击评论进入回复草稿）、`b3CancelReply`、`b3DeleteComment`（仅自己的评论弹出原稿样式居中半透明 `COMMENT / ACTION` 菜单，`[ DELETE ]` 操作行+closeBtn）、`b3ConfirmDeleteComment`（二次权限检查，调正式 `window.__MAO_V21_DELETE_COMMENT__`，不删除整条动态）；`#postList` 事件委托：pointerdown 起 550ms 长按计时，移动>10px/up/cancel/leave 取消，到点且可删打开操作菜单并设 800ms click 抑制；点击评论（非按钮/输入框）`b3Reply` 出现 `.b3-reply-draft` 显示回复对象并聚焦输入框；contextmenu 阻止默认；截图所示挤压换行消失。
- 正式数据：`shared/js/chat-v21-chat-runtime.js` `NS.addMomentComment` 支持 `replyToId/replyToName/replyToAuthorId`，目标评论不存在返回 `REPLY_TARGET_NOT_FOUND`；`NS.deleteMomentComment(id, commentId)` 仅 `comment.authorId==='me'` 可删，否则 `FORBIDDEN`，只删目标评论并同步计数，不删动态；`shared/js/chat-v21-bridge.js` `momentComments` 保留 `id,legacyIndex,authorId,name,text,image,own,replyToId,replyToName`，旧字符串评论生成 `legacyIndex` 兼容；`window.addComment` 包装调正式 runtime、成功 push 并清回复草稿、失败 toast；`window.__MAO_V21_DELETE_COMMENT__`（第 2236 行）调正式删除。
- 测试证据：`tests/r6-moments.browser.test.mjs` 通过：DOM 无常驻 `[ REPLY ]/[ DELETE ]`；点击评论出现 `.b3-reply-draft` 且聚焦；发送后 `commentList[1].replyToId===commentList[0].id && replyToName==='Mao'`；刷新保留回复关系；长按自己评论出现 overlay“删除这条评论”，确认后只删目标评论且动态仍在；对他人评论调用正式删除返回 `FORBIDDEN`；未修改正文/时间轴/头像/点赞/发布入口/动态删除。
- 真机待确认：真实触摸长按 550ms、滚动误触、点击评论与输入法键盘弹出。

**P0-10 角色生成朋友圈接入正式 AI — 已完成正式请求链路与模拟服务验证；真实服务商验证待用户完成**

- 修改位置：
  - `shared/js/chat-v21-chat-runtime.js` 第 1222 行起 `NS.generateRoleMoment({roleId,topic})`：禁止 `me`、查 `findCharacter`、缺失 `apiKey` 返回 `MISSING_API_KEY`；临时将模块 `current` 设为角色会话并调用既有 `buildSystemPrompt` 读取正式人设/世界书/记忆/生活背景，`requestFields` 读取当前流式设置，`finally` 恢复 `current`；追加朋友圈生成 system 指令（20～120 字、最多 280 字可直接发布正文、不输出标题/解释/Markdown/`[心声]`、不冒充用户；空主题允许结合角色生活/记忆/兴趣生成）；调用既有 `MAOMAOChatService.sendTurnStream`/`sendTurn`；统一错误映射 `EMPTY_REPLY`/`HTTP_<status>`/超时/网络等；清理代码围栏/整体引号/`[心声...]` 后返回 `{ok:true,text,role,model}`。未建立第二套生成引擎；复用 `aiConfig()`、`PhoneAPI.resolveChatConfig`、`requestFields`、`chat_stream_<id>` 覆盖、正式 API 请求引擎。
  - `chat/v21/r21.html` 第 974～984 行：BATCH04 `.b4-generate` 删除“样机使用本地示例，不调用 AI。”，改为真实提示与 `GEN` 按钮 `#b4GenBtn`；`window.b4Generate` async：`b4GenState={busy,seq}` 防连续点击；要求非 `me`；空主题允许；调用 `MaoV21Chat.generateRoleMoment`；生成期间记录 `requestSeq` 与 `window.__R6_MOMENT_ROLE_TOKEN__`，返回若 seq/token/当前发布者不一致丢弃并显示“生成期间已切换角色，本次结果已取消。”；成功回填/追加 `#postText`，提示“已生成，可在正文中编辑后发布。”；失败按 `b4GenErrorText` 映射 `MISSING_API_KEY/ROLE_REQUIRED/ROLE_NOT_FOUND/EMPTY_REPLY/timeout/network/HTTP_401/403/404/429/ROLE_CONTEXT_UNAVAILABLE/CONTEXT_BUDGET/CHAT_SERVICE_UNAVAILABLE` 显示 `#b4GenResult`，不填假内容；`clearMoment` 取消生成 seq/恢复按钮/清状态；`publishMoment` 包装携带发布角色元数据（`__MAO_R6_MOMENT_META__`/`__R4_MOMENT_PUBLISHER__`），失败保留草稿并提示。
  - `shared/js/chat-v21-p0.js` 第 2990 行 `chooseMomentRole` 递增 `window.__R6_MOMENT_ROLE_TOKEN__` 使切换角色作废旧请求。
- 测试证据：`tests/r6-moments.browser.test.mjs` 通过（模拟服务端）：角色按钮 3 个；选角色1→主题“雨停后的花店”→GEN 仅 1 次请求，model `mock-moment`、Authorization 含 `synthetic-key-r6`、body 含人设“花店店主”和主题；`#postText` 填入生成文本可编辑，编辑后发布 `authorId='roleA'`、`author='林晚'`、`byAI=true`，刷新显示“林晚”；HTTP 401 失败不写 moments；空 SSE 显示“API 返回为空”；缺 API 不发请求提示“未配置有效 API”；defer 模式连续 GEN 只发 1 请求；生成期间切到角色2释放响应显示“生成期间已切换角色”且不回填。
- 真实阻塞/口径：施工环境没有用户真实服务商 API 凭据，**未执行真实外部服务商调用**；上述为真实请求引擎+浏览器 mock SSE/JSON 契约验证，不宣称真实 AI 服务成功。需用户真机配置真实 API 预设后验证完整生成与角色发布归属。

### 第五批：通讯录首字母分类（P0-11，提交 `cc2401aa`）

**P0-11 通讯录姓名首字母排序 — 已完成（自动化已验证，真机待确认）**

- 修改位置：`shared/js/chat-v21-bridge.js` 第 1737 行 `initialLetter(name)` 与第 1792 行附近分组渲染；使用 `trim`+`NFKC`；英文 A–Z 首字母大写；CJK（`\u3400-\u9fff\uf900-\ufaff`）用 `Intl.Collator('zh-Hans-CN-u-co-pinyin')`（失败回退 `zh-Hans-CN`）对 23 个拼音边界字符 `['阿','八','嚓','哒','妸','发','旮','哈','丌','咔','垃','妈','拿','噢','趴','七','然','撒','他','挖','夕','丫','匝']` 比较定位；字母表 `ABCDEFGHJKLMNOPQRSTWXYZ`；无法识别/数字/符号归 `#`；分组读取正式 `runtime.listContacts()` 的角色+群，只渲染实际存在分区并按 A–Z、`#` 末尾，每组编号从 01 开始（沿用原逻辑）；不新增侧边字母导航，不改头像/列表布局/字体/留白/编号/分组管理/点击翻译/联系人操作。
- 测试证据：新增 `tests/r6-contacts-pinyin.browser.test.mjs` 通过：`苏北川→S`、`夏景辞→X`、`Aki→A`、`123 档案→#`、`zoe→Z`、群 `测试群聊→C`，分组 `A,C,S,X,Z,#`；动态新增白露（B）、夏景辞改名安然（A）、删 Aki、测试群聊改名夜色电台（Y），切 ME 再进 CONTACTS 后 `A,B,S,Y,Z,#`，刷新一致，无侧栏字母导航，无 pageerror；这些示例名只作测试种子，未写入正式代码固定数据。
- 原稿缺口：通讯录最终独立原稿未在归档；按第五轮现有原稿结构/历史逻辑恢复，无新视觉。

### 第六批：心声真实生成及头像点击解密（P0-12～P0-13，提交 `ee3e6ce0`）

**P0-12 心声一直显示暂无记录 — 已完成（自动化已验证；真实服务商生成需真机验证）**

- 已定位并修复两个真实根因：
  1. `shared/js/phone/chat-heart-policy.js` `buildReplyMessages` 返回的多气泡对象没有 `type` 字段，而 `shared/js/chat-v21-chat-runtime.js` 原先仅在 `heartReply.type === 'text'` 时赋 `innerVoice`，导致正式生成解析到心声也从未挂到消息；改为 `(!heartReply.type || heartReply.type === 'text')`，多气泡最后一气泡正常挂心声。
  2. `chat/v21/r21.html` 原先未加载 `ai-response-parser.js`，导致 `global.AIResponseParser.chatText` 不存在，非流式/流式 JSON 结构化正文与 `innerVoice` 无法正确拆出；已在 `<head>` 第 7 行 `phone_api.js` 前加入 `<script src="../../shared/js/phone/ai-response-parser.js?v=20261120parser1"></script>`。
- 修改位置：
  - `shared/js/phone/chat-heart-policy.js`：`buildPrompt` 第 360～370 行改为强制每一轮角色回复必须生成一条隐藏心声（无论界面是否显示心声不得省略或停止），整条回复最后另起一行只输出一次 `[心声:简短的内心念头]`，不混入可见正文/译文、不重复正文、不代替正常回复，保留角色人设/世界书/记忆/关系约束、群聊成员隔离、禁止替用户猜心/情绪操控等原规则；`extractMarkers` 第 161 行扩展解析 JSON（含代码围栏）兼容字段 `innerVoice/inner_voice/innerThought/inner_thought/innerMonologue/inner_monologue/heart/heartVoice/heart_voice/heartThought/voiceOver` 与中文 `心声/心聲/内心独白/內心獨白/内心/內心`（递归对象/数组、支持对象内 `text/content/voice/...`，去重最多 6 条、每条 200 字），同时清理 `[心声:...]`、`[心声：...]`、`【心声：...】`、`［心声：...］`、`（心声：...）`、`（心聲:...）` 等括号标记，JSON 情况保留原 JSON 文本交 `AIResponseParser.chatText`；新增导出 `stripMarkers(raw)`（流式 onPaint 清理未闭合片段）与 `findByTurn(storage, options, turnId)` 第 172 行（按 scope 读 history，仅返回 `record.turnId === wanted`，join 截 200，不读最新一条）。
  - `shared/js/chat-v21-chat-runtime.js`：`toViewMessage` 第 625 行增加 view 字段 `turnId`、`speakerId`（`message.memberId||senderId||privateRoleId`）、`heartCleared`，仅 `heartCleared !== true` 时暴露直接 `innerVoice`；`renderViews` 第 824 行扫描 `rawList` 同 `turnId` 且未隐藏/未清心声消息构建 `turnHearts`，对同轮 `from==='them' && !heartCleared && !innerVoice && turnId` 的 view 按确切 turnId 回填同批次心声，不虚构逐条心声、不读最新记录；`NS.editMessage`/`NS.recallMessage` 删除 `innerVoice` 后设 `message.heartCleared = true`；`NS.forwardMessage` 清理字段新增 `heartCleared`；新增 `NS.heartForMessage(message)` 第 1308 行：`heartCleared` 返回空，优先 `message.innerVoice`，否则按当前会话 `current`（单聊 speakerId=current.id；群聊用 view `speakerId/memberId` 且不得等于 current.id）调用 `ChatHeartPolicy.findByTurn` 按 turnId 查找；`runGeneration` fallback prompt 同步改为每轮必生成；流式 `onPaint` 用 `ChatHeartPolicy.stripMarkers` + 兼容全角/圆括号/未闭合片段剥离心声不混入正文；生成结束先对原始 `fullText` 做 `extractMarkers`（保 JSON `innerVoice` 与正文标记），再 `AIResponseParser.chatText` 提取正文，再对正文做一次 `extractMarkers` 合并去重，最后赋给最后一个合格文本气泡并用同一 `turnId` 正式落库 `appendHearts`。
- 正式存储：沿用 `chat_heart_history_v2_<conversationId,speakerId>`（record `id,text,createdAt,turnId,conversationId,speakerId`，MAX_HISTORY 24，MAX_TEXT 200），兼容 v1 与单聊 `latest_heart_<roleId>`；隐藏心声只是显示设置，不再被解释为停止生成；不使用固定示例冒充。
- 测试证据：`tests/r6-inner-voice.browser.test.mjs` 通过：seed 旧消息无心声→点击显示“暂无心声记录”且不读最新；第一轮 mock SSE 多气泡+`[心声:...]` 仅 1 次真实请求，system 含“每一轮角色回复都必须生成”和 `[心声:`，model 正确，两气泡共享 `turnId`，第二气泡存 `innerVoice`，正文无心声，v2 历史存在该 `turnId` 心声，DOM 无 `.chat-heart-entry`/无 `.inner-voice`/无 `[心声`；点击第一气泡头像星号→逐字解密（>2 chunks、首块小于全文）→全文正确，重复点击无重复文本；第二气泡头像同轮显示同心声且重开重置星号；`chat_stream_A=0` 第二轮非流式 JSON `{text,innerVoice}` 正确存正文与心声；切流式第三轮 JSON 响应正确存正文与 `JSON隐藏心声`，正文无心声；最新消息头像显示最新心声，再点第一轮气泡仍显示第一轮心声（防永远读最新）；自己消息头像仍进资料浮层不出 `#specialVoice`；刷新后旧消息仍暂无记录、第一轮头像仍能解密；无 pageerror。`tests/chat-heart-policy.test.mjs` 11 项通过（含 JSON `innerVoice`/括号变体/`findByTurn` 断言）；`tests/r5-formal-round5.browser.test.mjs` 更新心声入口断言并通过。
- 真机待确认：真实服务商 API 实际返回是否稳定遵循心声要求/JSON schema；不同模型输出风格差异；长对话上下文与心声归档展示。

**P0-13 点击聊天消息头像查看对应心声 — 已完成（自动化已验证，真机待确认）**

- 修改位置：
  - `chat/v21/r21.html`：`renderChat` 删除消息底部常驻 `.chat-heart-entry` 按钮渲染（CSS 旧类保留但不再生成）；`chatAvatarHTML(m,i)` 第 732 行仅单聊角色消息（`!mine && state.contactType !== 'group'`）头像 `onclick="showInnerVoice(i)"`，自己的头像与群聊头像仍 `openChatPortrait(i)`；未改头像尺寸/边框/位置/显示开关、顶部角色名称菜单、自动翻译、消息排版；R12 `messageAction` 第 1339 行 `a===9` 无直接心声时先 `closeOverlay()` 后委托 `window.showInnerVoice(i)`（保留旧空提示兜底）。
  - `shared/js/chat-v21-p0.js` 第 2266 行 `window.showInnerVoice(index)`：仅处理 `from==='them'`（否则 toast）；文本优先 view 直接 `innerVoice`，否则调用 `runtime.heartForMessage(message)`；无记录也打开原稿 `INNER VOICE / ARCHIVE` 居中半透明浮层显示 `暂无心声记录。`+`[ CLOSE ]`；有记录复用第五轮既有 `.inner-hint`、`#specialVoice.inner-voice` 初始 `******`、点击 `decryptSpecial()`/`decryptVoice()` 每字 50ms 打字机；重复点击先清计时器，`closeOverlay` 清理计时器，重开重置星号；保留旧心声归档入口（R12 菜单第 9 项）可读同 `turnId`/历史。
- 数据关联：每条角色消息按正式消息索引/ID 找 view 与 `turnId`；同轮多气泡共享批次心声但不虚构逐条独立心声；历史无记录显示暂无记录；切换消息/关闭浮层清计时器不串角色不串轮次。
- 测试证据：同 P0-12 `tests/r6-inner-voice.browser.test.mjs` 全部通过；`tests/r5-formal-round5.browser.test.mjs` 入口改为 `.msg.them .chat-avatar-mini` 并断言底部按钮 count 0、角色头像 count 2，逐字解密/重开隐藏/译文/设置回归通过。
- 原稿缺口/待确认：Special Messages / ACTION CENTER 完整原稿未归档，沿用 R5 复用代码；头像点击依赖原聊天头像显示开关开启（按用户要求未改开关）；真机触摸头像、浮层关闭后滚动位置与键盘恢复待确认。

## 3. 修改文件、Diff 审核与提交

### 3.1 第六轮提交（本地 → 远程均已推送至 `9e013365`）

| 提交 | 范围 |
|---|---|
| `6127f34e` | P0-01～05 背景交互定点恢复、首页简洁选择器、单聊/赴约误触、封面闪烁 |
| `851e97f9` | P0-06 赴约侧栏真实触摸侧滑 |
| `069b471b` | P0-07 ME 本人档案正式回填编辑/头像封面/面具 |
| `9fbb9b7c` | P0-08～10 朋友圈正式媒体仓储、评论交互、角色 AI 生成 |
| `cc2401aa` | P0-11 通讯录拼音/英文首字母动态分区 |
| `ee3e6ce0` | P0-12～13 心声生成解析落库、单聊角色头像点击解密 |
| `c03209b7` | 测试文件命名归一为 `*.browser.test.mjs`，纳入默认 Node 测试发现（100% rename，无代码内容变化） |
| `9e013365` | 稳定 `tests/r6-contacts-pinyin.browser.test.mjs` 动态更新等待条件（仅测试，无产品代码改动） |

### 3.2 Git Diff 审核（基线 `f57187c3..9e013365`）

`git diff --stat`：18 个文件变更，1992 insertions(+), 356 deletions(-)（其中含 6 个新增测试文件与 5 个测试适配文件）。

产品代码仅 7 个文件、全部位于本轮授权范围：

- `chat/v21/home.html`（P0-01/P0-05）
- `shared/js/chat-v21-p0.js`（P0-01/P0-02/P0-05/P0-10 角色 token/P0-13 心声入口）
- `shared/js/chat-v21-bridge.js`（P0-01/P0-05 封面同步迁移、P0-08 朋友圈映射、P0-09 评论、P0-10 发布元数据、P0-11 首字母）
- `chat/date/date.html`（P0-03/P0-06）
- `chat/v21/r21.html`（P0-07/P0-08/P0-09/P0-10/P0-12/P0-13）
- `shared/js/chat-v21-chat-runtime.js`（P0-08/P0-09/P0-10/P0-12/P0-13）
- `shared/js/phone/chat-heart-policy.js`（P0-12）

测试文件（仅测试增强/新增，未删除旧断言、未降低门禁）：`tests/r6-background-scope.browser.test.mjs`、`tests/r6-date-drawer-touch.browser.test.mjs`、`tests/r6-me-profile-edit.browser.test.mjs`、`tests/r6-moments.browser.test.mjs`、`tests/r6-contacts-pinyin.browser.test.mjs`、`tests/r6-inner-voice.browser.test.mjs`（新增）；`tests/r4-background-picker.browser.mjs`、`tests/r4-date-bg-picker.browser.mjs`、`tests/r4-chat-journey.browser.test.mjs`、`tests/r5-formal-round5.browser.test.mjs`、`tests/chat-heart-policy.test.mjs`（适配新交互/入口并保留原断言语义）。

审核结论：无无关页面、无无关样式/公共 CSS 整体替换、无整文件格式化、无历史整版回滚、无 `settings/`、`chat/call/`、`desktop/`、群聊功能、自动翻译、R3 API 预设重命名等冻结范围改动；工作区干净。文档提交仅为 `docs/engineering/R6-*.md`，与 QA 产品构建无关。

## 4. 专项测试与回归证据

本地环境：Node v22.23.4，Chromium `/opt/browser/chrome` v146；`PLAYWRIGHT_BROWSERS_PATH=/home/user/.cache/ms-playwright CHROMIUM_PATH=/opt/browser/chrome MAOMAO_CHROMIUM_PATH=/opt/browser/chrome`。

通过的第六轮专项（含重命名前后同一文件内容执行；重命名由 `git mv` 100% 完成且未改内容）：

- `tests/r6-background-scope.browser.test.mjs`：首页封面简洁浮层、单聊背景空白点击 20 次不弹层、首页栏目切换无默认封面闪现。
- `tests/r6-date-drawer-touch.browser.test.mjs`：CDP 真实触摸侧滑、连续开关、取消清理、纵向滚动/输入框隔离。
- `tests/r6-me-profile-edit.browser.test.mjs`：本人档案回填、编辑、头像/封面、面具、保存、刷新保持、不误写角色。
- `tests/r6-moments.browser.test.mjs`：朋友圈多图正式仓储/刷新/大图、评论点击回复/长按删除权限、角色 AI 请求与发布归属、401/空 SSE/缺 API/防重复/切换角色取消。
- `tests/r6-contacts-pinyin.browser.test.mjs`：中文拼音/英文首字母、动态增删改/刷新、无侧栏、无 pageerror；修正测试等待条件（等待“白露”渲染而非旧 DOM 已有 6 条）后连续 3 次通过，未改产品代码与断言。
- `tests/r6-inner-voice.browser.test.mjs`：心声每轮请求、流式/非流式及 JSON 解析、多气泡同 turnId、落库、头像点击逐字解密、旧消息不读最新、刷新/隔离。

通过的关键旧回归：

- `tests/r4-background-picker.browser.mjs`、`tests/r4-date-bg-picker.browser.mjs`、`tests/r4-chat-journey.browser.test.mjs`
- `tests/r5-background-wallpaper.browser.test.mjs`、`tests/r5-formal-round5.browser.test.mjs`、`tests/r5-special-audit.browser.test.mjs`
- `tests/moments-publication.browser.mjs`（375/390/430）
- `tests/chat-heart-policy.test.mjs`（11 项）
- `tests/chat-r21-blocked.browser.mjs`

已发现但未改的历史非门禁漂移（如实记录，不删除断言、不冒充通过）：

- `tests/chat-r21-detail.browser.mjs`、`tests/chat-r21-settings.browser.mjs` 仍断言旧 `chat/chat/chat-detail.html` 的 `#chat-messages/.chat-heart-entry/#heartContent` DOM，而该页面早已在历史提交 `3222b8a6` 重定向至 `chat/v21/r21.html`；属于第五轮已记录的既有基线漂移，本轮未改其文件、未扩大范围；二者不在 `scripts/qa-direct-release.mjs` 的 51 项门禁 `TESTS` 清单中。后续应按真实 r21 入口重写为新回归，不简单删除。

门禁前构建：最终提交后 `npm run build` 已由云端门禁重新执行并用于 QA 发布；本地早前批次构建日志 `/tmp/r6_build_batch1.log`～`/tmp/r6_build_batch6c.log` 不作为最终构建依据。

进程检查（响应用户“检查后台任务实际状态”要求）：`ps` 未见 `gate49`/`node --test`/`qa-direct` 等测试进程卡死，`/tmp/gate49_full_r5.log` 不存在；仅存在云主机常驻桌面 Chrome（PID 362 及子进程），无浏览器测试子进程阻塞/等待事件未释放；所有已完成代码、测试、提交与施工成果均保留，未清空工作区、未降低门禁。

## 5. P0-04 背景影响范围核查明细（仅记录，未授权不批量修改）

| 页面/区域 | 当前实际行为（基于代码核查） | 历史行为/来源 | 本轮处理 | 建议恢复方案（待授权） |
|---|---|---|---|---|
| 聊天首页封面 | 顶部 `.homebanner` 点击打开原稿简洁 `BACKGROUND / SELECT 01–03` 浮层；已移除 R4 捕获与异步键 | 第五轮基线顶部被 R4 捕获成复杂 picker；原稿 `openCoverPicker()` 已存在 | **已改**（P0-01/P0-05） | 保留现实现并真机确认 |
| 单聊聊天窗口空白 | 不再弹出壁纸选择器；原设置入口 `chatSettings → 聊天背景 → #p-wallpaper` 可用 | R4 新增 `#p-chat/#chatStream` 空白点击捕获 | **已改**（P0-02） | 保留现实现；真机 20 次空白点击 |
| 赴约页面背景 | 普通点击不弹壁纸；原侧栏 `#bgImageBtn/#bgImageFile/#bgClearBtn` 保留；侧滑真实触摸打开侧栏 | R4 `installDateBgPicker()` 普通点击弹出 | **已改**（P0-03/P0-06） | 保留现实现；真机侧滑/背景点击 |
| 群聊设置顶部封面 `.group-cover` | `installR4BackgroundPicker()` 的 `SURFACES` 仍捕获点击打开 R4 复杂背景选择器 | R4 `6127f34e` 前已由 `39a5de40` 批次引入捕获；本轮任务明确“群聊背景不主动修改” | **未改**（仅记录） | 查找群聊设置原稿原有封面入口，移除共享捕获对 `.group-cover` 接管，保留 `group.settings` 存储与已保存封面；需授权后定点修改 |
| 朋友圈封面 `#p-moments .moment-cover` | 仍被 `installR4BackgroundPicker()` 捕获点击打开 R4 复杂背景选择器，键 `moments_cover_bg` | R4 共享捕获覆盖；本轮任务明确“其他应用背景不主动修改/朋友圈只改图片评论 AI” | **未改**（仅记录） | 恢复朋友圈封面原稿入口（若有）或独立局部选择器，保留 `moments_cover_bg` 数据；禁止与首页选择器混用；需授权 |
| 桌面壁纸 `index.html` | 点击 `#homeScreen` 空白处（排除挂件/按钮/拖动/分页/编辑态）打开 `#r4DesktopBgOverlay`，支持本地图/恢复/保存，键按桌面存储 | `39a5de40` 新增（R4 第一批“桌面壁纸空白处点击更换”） | **未改**（仅记录） | 若用户不需要桌面空白点击，应仅移除 `index.html` 的 `isBlankDesktopTarget` click 绑定或恢复原桌面入口，保留桌面壁纸正式存储；需授权 |
| 语音/视频通话 `chat/call/*` | `#callBg` 空白点击（`e.target===bg`）打开 `#r4CallBgSheet`；`call_bg_<type>_<roleId>` 按角色/通话类型隔离并兼容旧 `call_bg_video/voice` | `39a5de40` 新增点击菜单与键隔离；本轮禁止修改通话页面 | **未改**（仅记录） | 保留已完成的角色/类型隔离存储；如需恢复原入口，仅移除 `call-shared.js` 的 `#callBg` 空白点击绑定，需授权 |
| 其他应用背景 | 本轮未触碰；共享 `installR4BackgroundPicker` `SURFACES` 现仅 `.group-cover` 与 `#p-moments .moment-cover` 两项（另有已移除离线场景 capture） | — | **未改** | 后续逐页核对，禁止全局删除监听器 |

## 6. 完整 51 项发布门禁与唯一 QA 站发布回执

- 发布通道：`Bella0960/web-runtime-lab` `.github/workflows/reusable-qa-request.yml`，`operation=release`、`confirmation=qa-only`、`candidate=9e013365d5f1385367c0d6b0e237872794cf488e`；未触碰生产环境/main/identity core，未另建测试站，未触发私有仓 Actions。
- 工作流 run：**`50536702498`**（job `155935147240`；结果 `success`；开始 `2026-12-19T20:35:45Z`，完成 `2026-12-19T20:51:37Z`，耗时 `15m52s`）；完整 51 项门禁（含 `npm run build`、`node --test --test-concurrency=1`、gate48 聊天浅色表面、gate50 等）全部通过后部署既有 QA Worker。新增第六轮浏览器回归已通过 `*.browser.test.mjs` 命名纳入 `node --test` 自动发现。
- 唯一 QA 站回读（`2026-12-19T20:52:33Z` UTC）：
  - `https://preview.mao520.com/qa-build-receipt.json`：`sourceCommit = 9e013365d5f1385367c0d6b0e237872794cf488e`
  - `https://preview.mao520.com/account/index.html`：meta 构建信息 `meta name="mao-build-release" content="2e6bec9334d716dc284b4564"；window.__MAOMAO_BUILD_INFO__={release:"2e6bec9334d716dc284b4564",git:"9e013365d5f1385367c0d6b0e237872794cf488e"}`
  - `https://preview.mao520.com/sw.js`：`CACHE_NAME = phone-app-pwa-v322-2e6bec9334d716dc284b4564`，`BUILD_RELEASE = 2e6bec9334d716dc284b4564`
  - `https://preview.mao520.com/api/admin/bootstrap/status`：`json ok:true, initialized:true, configured:true, identityMode:"delegated", bootstrapAllowed:false, qaSetupAllowed:false, qaIdentityCore:true, qaEnrollmentReady:true, qaIsolatedAuthority:false, identityAuthorityConnected:true, identityAuthorityInitialized:true, signInReady:true`
- 门禁过程说明：首次 run `50535912614` 在既有 `gate-27-of-51`（`tests/travel-storage.browser.mjs`）失败，本地同测试复跑通过、文件未改，属云端瞬态；随后本地复跑发现本轮新增 `r6-contacts-pinyin.browser.test.mjs` 等待条件竞态（旧 DOM 已有 6 条），仅修测试等待“白露”渲染后连续 3 次通过（提交 `9e013365`，无产品代码改动），并取消中间 run `50536390014`；最终 run `50536702498` 完整 51 项全部通过并发布。未删除断言、未修改/降低门禁。
- 一致性结论：QA 回执 `sourceCommit` 与最终候选 SHA `9e013365d5f1385367c0d6b0e237872794cf488e` **一致**；账号页构建版本/SW 版本同步一致；QA 已发布，用户真机验收仍待完成。文档回填提交仅改 `docs/engineering/R6-*.md`，不改变构建产物与 QA 回执。

## 7. 冻结功能保护与未修改范围说明

已冻结且本轮未改动的功能（已通过用户真机验收）：

- API 预设方案重命名：未改长按机制、浮层、透明度、颜色、布局、动画；未改 `settings/js/v9-real-bridge.js` 及 R3 页面。
- 聊天顶部点击角色名称展开线上/线下等选择菜单：未改 `#chatName/#chatModeSheet`、聊天顶部角色名称菜单。
- 聊天外语自动翻译：未改自动翻译识别、译文布局/折叠/缓存与长按翻译。
- 赴约顶部现有视觉布局：未改 `.scene-header.header-b`、头像、角色名称、场景信息、字体及布局。
- 模型选择页内上下折叠结构：未改 R3-02 `.mao-model-fold`。
- R3 其他设置、群聊已有功能及群主机制、通话页面、桌面整体设计、情侣空间、日记、小说工坊：均未修改。

明确未新增/未扩散：

- 不新增停止生成按钮；不做全局性能重构；不做全局样式统一；不做全局背景交互统一；不新增侧边字母导航；不新增常驻心声按钮；不改聊天头像尺寸/边框/位置/显示开关；不重设聊天消息排版或心声浮层视觉；不新建朋友圈独立媒体库/第二套 AI 引擎/第二套本人档案库；不删除历史朋友圈或伪造恢复成功；不修改已通过验收的聊天首页简洁浮层以外的背景组件。

## 8. 未完成项、真实阻塞与仍需用户真机确认

真实阻塞/待用户完成：

1. **P0-10 真实服务商 API 验证**：施工环境无用户真实 API 凭据，仅完成真实请求引擎契约与浏览器模拟服务端（SSE/JSON）验证；需用户在真机配置有效 API 预设后验证真实角色朋友圈生成、失败反馈、超时与发布归属。不得将模拟路由测试描述为真实 AI 调用成功。
2. **P0-08 历史失效 blob 图片**：旧朋友圈仅存临时 `blob:` 地址且原始字节未进入 IndexedDB 的图片无法恢复；已保留历史动态、不删除、不伪造成功，旧非 blob 图仍兼容。需用户在真机重新发布/补图确认新链路。
3. **P0-04 其他页面影响面**：群聊设置 `.group-cover`、朋友圈 `.moment-cover` 仍被 R4 共享 picker 捕获；桌面壁纸与语音/视频通话背景点击入口为 R4 既有实现未改；需用户授权后逐页定点恢复，禁止全局删监听。
4. **P0-07 账号隔离**：本轮专项验证了双面具隔离与不串写角色；未独立切换不同账号跑 UI 流程，沿用既有账号命名空间与正式存储隔离契约；建议真机多账号复核。
5. **原稿缺口**：通讯录最终独立原稿、Special Messages / ACTION CENTER 完整原稿不在归档；如用户提供最终原稿，再按原稿做逐像素/逐事件差异复核。

仍需用户真机确认（自动化不替代真机）：

- P0-01/P0-05：首页顶部封面点击、简洁浮层视觉（字体/雪景缩略图/留白/动画）、本地图片选择、关闭取消、刷新/重进、CHATS↔CONTACTS↔MOMENTS↔ME 连切 20 次无闪屏。
- P0-02/P0-03/P0-06：单聊空白点击 20 次不弹层、消息/头像/译文/输入框/滚动正常；赴约普通点击不弹层；真实触摸侧滑正常/慢速/快速/连续开关/纵向滚动不冲突、键盘打开收起、不误触背景更换。
- P0-07：ME → EDIT RECORD 回填编辑姓名/简介/性别/生日/头像/封面、[ SWITCH MASK ]、SAVE 后 ME 立即显示、刷新/退出重进保持、取消不改、多账号不串写。
- P0-08/P0-09：朋友圈多图发布即时显示、长时间停留、切栏目、刷新/重进、大图、多张分别读取；评论点击回复对象/发送/刷新保留，长按删除仅自己且不删动态，触屏长按与滚动不冲突。
- P0-10：真实服务商 API 生成可编辑发布、角色归属正确、异常有真实失败反馈、生成中切角色/连点防护。
- P0-11：现有联系人/群聊按拼音/英文首字母 A–Z 分区、动态增删改/刷新、仅显示存在分区，无侧栏。
- P0-12/P0-13：真实聊天后点击单聊角色消息左侧头像打开原稿居中半透明浮层、初始星号、50ms 逐字解密、同轮对应、关闭恢复位置、不存在记录显示暂无、刷新/切会话不串；自己头像与群聊头像行为不变。
- 移动端九档（360/375/390/393/411/412/430/600/768，重点 Android 411×818、iOS/iPadOS/Safari/WebKit/PWA）、系统键盘弹出时背景固定与输入区适配、系统文件选择器、真实 TTS/推送/离线恢复及视觉像素签收。

## 9. 停止条件

已完成本轮授权 P0-01～P0-13 可执行范围施工、专项与旧回归测试、Git Diff 审核、候选分支推送、完整 51 项门禁、唯一 QA 发布与回执回读一致、文档与 Issue #10 同步。完成本轮后立即停止，不自动进入下一轮、不主动扩大施工范围；等待用户真机验收与下一轮明确指令。