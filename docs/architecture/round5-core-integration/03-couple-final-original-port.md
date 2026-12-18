# 情侣空间最终原稿（our-space-enhanced-preview-v2）直接移植记录

日期：2026-12-18
工作树：`D:\MAOMAO\worktrees\mao-public-1218`
分支：`codex/inspect-life-core-1218`

## 1. 原稿来源与哈希

- 最终指定原稿（用户附件，本地文件名）：`C:\Users\32770\Downloads\our-space-enhanced-preview-v2.html`
  - 说明：用户说明中写作 `our-space-enhanced-preview-v2(1).html`；本机 Downloads 与 `D:\MAOMAO` 全盘检索均未找到带 `(1)` 后缀的独立文件，附件即浏览器重名保存后的最终增强原稿，时间 2026-12-18 08:17:30，大小 37,892 字节，698 行。
  - SHA-256：`92A04EA2B8A5CD2B81258B09B417A54C95617EE494283F813DE83E88DB4EA0AE`
- 已归档原稿副本（项目内只读存证，内容逐字节一致）：`docs/architecture/round5-core-integration/sources/our-space-enhanced-preview-v2.html`
- 同期较早版本 `our-space-original-interactions-520days.html`（SHA-256 `A76B3604387ED24A147433713542D828191449B978B8519AC7D5DC0C65570701`）是增强前的版本；最终增强原稿已包含其全部 520 DAYS 抽屉入口与交互并继续扩展（双人资料编辑、共同心愿、请柬双人身份等），因此采用增强原稿。

## 2. 实际移植内容

正式页面：`couple/couple.html`（由最终原稿直接生成，非重绘 / 非旧版改写）

逐字保留的原稿内容：

- 全部 CSS（含 `:root` 色彩变量、衬线/等宽字体、字号、字距、留白、`.phone` 400×850 布局、`.ambient-bg`/`.blob-1`/`.blob-2` 流动微光、`.poster-stage` 双卡片旋转与 `.active` 展开动效、`.portrait` 灰度滤镜、`.name-aki`/`.name-una` 48px 衬线错位排版、`.ecg-svg` 心电动画、`.drawer` 底部抽屉与 `.todo-item` 删除线动效、`.edit-overlay`/`.edit-panel`、`.invite-overlay`/切角请柬与 SVG 双环、`.todo-item.done`、`.pulse-dot`、`float1`/`float2`/`dash`/`pulse` 关键帧）。
- 全部 HTML 结构与 ID/类名：`.nav`（`[ BACK ]` / `OUR SPACE` / `[ EDIT ]`）、`.poster-stage`（双人白卡、`card-meta`、`name-box`）、`.info-text`（`TOGETHER` 天数、`NEXT TARGET 520 DAYS` 隐藏档案入口）、抽屉（`发送双人同频邀请`、`WISH LIST / 共同心愿`、`ARCHIVE LOG / 档案记录`）、双人资料编辑面板（英文名 / 昵称 / 简介 / 在一起的日期 / 纪念日 / `[ SAVE PROFILE ]`）、双人同频请柬（身份头像、姓名、`[ SEAL & SEND ]`、`[ CLOSE ]`）。
- 全部原稿内联 JS：`toggleDrawer`、`openInvite`、`closeInvite`、`transmitInvite`、打字机语录 `typeQuote`、原稿档案/心愿本地保存与新增心愿表单、请柬双人身份与 `maomaoSendChatMessage` 桥接约定。

正式页相对原稿仅有的 5 行增改（已由 `tests/couple-role-binding.test.mjs` 逐字还原校验）：

| 序号 | 位置 | 改动 | 原因 |
|---|---|---|---|
| 1 | 第 218、222 行肖像内联样式 | 将 2 个 `images.unsplash.com` 占位外链改为 `background-color:#dedede;background-image:none` | 去除未授权外链素材；真实头像由适配层注入，无头像时为纯灰 |
| 2 | 原稿 `<script>` 前 | 增加 `<script src="../shared/js/phone/phone_storage.js?v=20261218a"></script>` | 接入共享正式角色/资料读取 |
| 3 | 原稿 `<script>` 前 | 增加 `<script src="../shared/js/phone/chat-history-atomic.js?v=20261129atomic1"></script>` | 接入聊天历史原子写入 |
| 4 | 原稿 `</script>` 后 | 增加 `<script src="./couple-adapter.js?v=20261218a"></script>` | 独立业务适配层，不改原稿 DOM/CSS/JS |

## 3. 独立业务适配层：`couple/couple-adapter.js`

- 角色绑定：`?id=` / `?roleId=`（冲突或重复不一致即拒绝）→ `PhoneStorage.getCurrentContactId()`；再经 `PhoneStorage.getCharacters()` 正式角色列表校验。缺失/幽灵角色 `canStore=false`，只读不落库，绝不写 `default`/幽灵键。
- 正式存储兼容（键名、结构、保护全部沿用旧版）：
  - `maoer_couple_profile_<roleId>`：读取旧字段 `nameA/nameB/startDate/partnerId/myAvatar/taAvatar` 及未知历史字段；保存时合并写入，不丢弃未知字段，`partnerId` 为空时绑定当前角色，已有合法绑定保持不变。
  - `maoer_couple_bucket_<roleId>`：共同心愿读取/写回旧结构 `{id,text,done,created}`；已有条目按 `id` 合并保留原字段，新条目补 `id/created`，与成长页 `growth/growth.html` 共用同一数据。
  - `maoer_couple_moments_<roleId>` / `_msgs_` / `_checkin_` / `_mood_`：只读真实历史，用于抽屉「档案记录」与绑定状态，不改写、不清空。
  - 写入保护：类型校验；损坏键记入 `invalidStoredKeys` 拒绝覆盖；写入前比较 `originalRaw` 拦其他标签页旧页覆盖；写入后回读校验；`QuotaExceededError` 提示存储空间不足并回滚 UI，不假成功。
- 原稿交互接入点：
  - 双人头像：`myProfile.avatar` / `profile.myAvatar` → A 卡；绑定角色 `avatar` / `profile.taAvatar` → B 卡；无头像或旧内置动物头像 → 纯灰 `#dedede`。
  - `NEXT TARGET / 520 DAYS` 点击开抽屉（原稿内联 `toggleDrawer` 保留）；相伴天数、进度、纪念日倒计时沿用原稿同一公式。
  - 资料编辑：原稿按钮与动效不变，适配层预填角色正式资料；`#profileSave` 改为写入角色隔离键（替换原稿写全局预览键的监听）；日期晚于今天沿用原稿提示。
  - 共同心愿：移除原稿两条假样例心愿，渲染角色正式 bucket；`+ NEW WISH` 仍用原稿内联表单与新增/勾选交互，适配层通过 `MutationObserver` + 委托点击把结果同步回角色 bucket（原稿自建条目保留原稿勾选效果）。
  - 档案记录：移除原稿假样例日志，显示真实绑定状态（保留 `.pulse-dot`）、最新记忆、最新悄悄话、打卡累计与今日心情；无真实数据时不放假记录。
  - 双人同频邀请：原稿请柬样式与节奏不变，身份姓名/头像来自角色正式资料；`window.maomaoSendChatMessage` 通过 `ChatHistoryAtomic.chatHistorySafe` + `appendIf` 把既有邀请文案追加到 `chat_history_<partnerId>`；损坏历史直接失败并显示原稿 `NOT SENT · CHAT DELIVERY FAILED` / `[ RETRY ]`，不覆盖历史。
  - 返回桌面：`.nav button:first-child` → `../index.html`。
- 未把正式资料写入原稿全局预览键 `maoer_our_space_profile_v1`；不写 `maoer_our_space_wishes_v1`（仅原稿自建心愿的内部回调会触碰该预览键，适配层每次以角色 bucket 为准重新渲染，不跨角色泄露）。

## 4. 差异清单（相对旧移植版 `couple/couple.html`）

- 旧版整套自有皮肤（`#2a1f1f/#f5efe5` 暖棕纸感、`.space-page`、`#avA/#avB`、`#heroNameA/#heroNameB`、`#checkinBtn` 打卡、`#chatBtn`、底部 sheets：Bucket/Moments/Whispers/Today、旧 `#setBackdrop` 设置面板）已由最终增强原稿的视觉与交互替换；旧版不保留其自有 DOM，但通过适配层保留全部正式存储键、角色隔离与聊天邀请安全链路。
- 旧版独有但最终原稿无对应入口的次要表单（打卡/纪念日以外的 Moments/Whispers/Mood 新增、头像上传、绑定对象下拉）不再单独造 UI；其历史数据键保持只读展示与完整保留，自定义头像（`myProfile.avatar`、`myAvatar`、角色 `avatar`、`taAvatar`）继续显示。此点已在交付说明中明示，不伪造功能成功。
- 原稿假样例（两条示例心愿、两条示例档案日志、两张 Unsplash 占位图、`AKI/UNA` 假身份在无正式数据时的显示）不再作为正式业务数据展示；无角色数据时回归纯灰默认头像与真实我的名字。

## 5. 验证

- 契约测试：`node --test tests/couple-role-binding.test.mjs`（6/6，含原稿逐字还原校验、哈希校验、内联函数、存储保护、原子邀请、头像白名单）。
- 浏览器验收：`EDGE_TEST=1 node tests/couple-original-v2-adapter.browser.mjs`（18/18，含原稿渲染/打字机/主视觉展开/520 DAYS 抽屉/资料编辑与纪念日/未来日期拦截/心愿新增勾选持久/成长页同桶/邀请原子发送/返回桌面/角色隔离与冲突深链/纯灰默认/损坏桶与损坏资料保护/其他标签页冲突/配额失败/损坏聊天历史失败关闭/头像注入与旧兔子过滤）。
- 联调回归：`EDGE_TEST=1 node tests/couple-growth.browser.mjs`（375/390/430 三宽通过）。