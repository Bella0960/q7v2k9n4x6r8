# MAOMAO 第五轮正式产品完整性恢复 · 功能对照矩阵（2026-12-19）

对照：A = 资料库/归档最终原稿；B = 仓库历史正式实现；C = 当前 QA 已发布候选 `d7a030499890a0592cbc8fb18f0688751aa86c4f`（源码提交 `97d16117` + 门禁适配/稳定测试提交）。
状态口径：**原稿视觉已恢复** / **交互已恢复** / **业务已接通** / **自动化已验证** / **QA 已发布** / **用户真机已签收** 分别记录，互不替代。本矩阵所列功能均已包含在 QA run `50523642843` 发布的 `sourceCommit=d7a03...` 中；用户真机签收全部待完成。

| 编号 | 功能 | 原稿依据 | 当前状态 | 业务接线与证据 | 缺口/真机事项 |
|---|---|---|---|---|---|
| P0-01 | 聊天顶部角色名称交互 | `V19-R21(2).html` 顶部菜单结构 | 原稿视觉已恢复；交互已恢复；业务已接通；自动化已验证 | `chat/v21/r21.html` `#chatName → #chatModeSheet` 4 项；线上/线下赴约/档案/聊天头像；赴约 `date.html?from=chat&id=` 返回保留 | 待真机手势与视觉签收 |
| P0-02 | 赴约顶部 Header B | `header-b-independent-back-row.html`（SHA `c1cbaec4…`） | 原稿视觉已恢复；交互已恢复；业务已接通；自动化已验证 | `.scene-header.header-b` 两行、返回、`OFFLINE flipCode`、`flipMeta`、`.top-avatar-wrap openProfile`、`#dateProfileSheet`；`r5-formal` 段 1、`r4-mobile-nine-width` | 原稿无“双头像另一机制”，单头像按原稿；缺口待确认 |
| P0-03 | 赴约侧栏 V5 | `offline-cinematic-v10-sidebar-v5.html`（SHA `382f8f90…`） | 原稿视觉已恢复；交互已恢复；业务已接通；自动化已验证 | `#drawer` 字段 `date_v5_scene_opts/date_writing_opts/date_translation_<id>`；头像/字数/雪景/翻译/字体/模式/`#dateVoiceTranslate`；刷新恢复；`r5-formal` 段 1 | 真机拖拽/键盘遮挡/实际朗读发声待确认 |
| P0-04 | 群聊成员含本人+群主 | `V19-R21(2).html` 群成员/群设置 | 交互已恢复；业务已接通；自动化已验证 | 统一成员视图含本人、总数 3、群主身份、不参与 AI 自动生成/不重复；`group-settings-*`、`chat-group-generation`、`r5-formal` | 历史群兼容已覆盖；真机视觉待确认 |
| P0-05 | 群聊设置封面排版 | `V19-R21(2).html` 封面 | 原稿视觉已恢复；自动化已验证 | 群名/底部英文位置层级/字距/留白/长名称适配；`group-settings-alignment`、`group-settings-home` | 真机像素待确认 |
| P0-06 | 群聊设置与成员管理复核 | `V19-R21(2).html` groupSettings 01–04 | 交互已恢复；业务已接通；自动化已验证 | `group.settings`/成员字段/`GroupGovernance`；秘密身份/旁观/共享历史/禁言/私聊/翻译/成员资料/机制/记忆空间；自动轮转≤3 | 真机验收 |
| P0-07 | 通讯录翻译与分组 | `V19-R21(2).html` `#p-contacts`；隐藏功能原稿 | 交互已恢复；业务已接通；自动化已验证 | 点击翻译；`phone_contact_groups` 创建/编辑/删除/成员归属；真实联系人/角色；账号隔离；删组不删人；`r5-formal` 段 1 | 独立通讯录最终原稿不在资料库，已记录查找范围 |
| P0-08 | 心声默认隐藏+打字机解密 | `V19-R21(2).html`、`diary-v19-hidden-functions-v4.html`（`.inner-voice/.inner-hint/decryptVoice/typingTimer`） | 原稿视觉已恢复；交互已恢复；业务已接通；自动化已验证 | 默认隐藏，仅 `[ 心声 ]` 按需浮层，50ms/字，单计时器清理，真实 `innerVoice`；`r5-formal` 段 1 | 真机动画手感待确认 |
| P0-09 | 外语消息自动中文翻译 | `V19-R21(2).html` 翻译折叠结构/长按翻译 | 交互已恢复；业务已接通；自动化已验证 | 自动识别中文/外语/混合；上原文下译文；默认展开可折叠持久化；消息 ID 绑定、防重复请求、失败不阻塞、切换隔离、改写/重玩/撤回/删除同步；`r5-formal`、`chat-rich-messages` | 未使用真实外部翻译服务（沿用项目已有服务/模拟路由）；真机验收 |
| 五批 | 特殊消息审计 | `V19-R21(2).html` `.ticket/.anniversary/.location-slip/.inner-voice/.status-typing` | 原稿视觉已恢复；交互已恢复；业务已接通；自动化已验证 | 礼物/亲属卡 accepted 持久化/纪念日/虚拟位置不调 GPS/心声/typing/群私聊提示；`r5-special-audit`、`r5-formal` | `.sys-divider` 原稿与仓库均未找到；真机确认组件呈现 |
| P0-10 | R3-02 模型选择口径 | `system-terminal-settings-v9-function-repair-r3.html` | 原稿视觉已恢复；交互已恢复；业务已接通；自动化已验证 | 保留页内折叠 `.mao-model-fold`；不恢复 V38；拉取/搜索/选择/手填保留；`settings-r3-wiring`、`settings-r3-consumption` | V38 已否决不再恢复 |
| P0-11 | API 预设重命名 | 用户授权新增 + R3 01 `.glass` 原稿 | 交互已恢复；业务已接通；自动化已验证 | 长按 520ms `[ RENAME ]`；`.glass` 居中半透明；名称/ID 分离；同步右上角与列表；刷新/取消/空名；`api_profiles_v1` 等复用；`r5-formal` 段 3 | 真机长按手感待确认 |
| P0-12 | 重命名浮层视觉 | `system-terminal-settings-v9-function-repair-r3.html` `.glass*` | 原稿视觉已恢复；自动化已验证 | 直接复用 `.glass/.glass-panel/.glass-head/.field/.form-actions` 与出入动画；`R3_GLASS_CSS`；`r5-formal` 段 3 | 原稿 `backdrop-filter:blur(14px)` 与 `#886060` 和任务文字/黑白灰偏好冲突，按原稿优先待用户确认 |
| P0-13 | 弹性抖动稳定性 | 原稿 `.holo` transition | 交互已恢复；业务已接通；自动化已验证 | 单状态机、host dataset 防重复安装、长按/滚动边界修复；20 次开关/中途关闭/15 次快点/重命名后/刷新稳定；`r5-formal` 段 3、`settings-r3-wiring`、`settings-r3-consumption` | 真机触控弹性手感待确认 |
| 七批 | 单聊设置 01–07 runtime 消费 | `V19-R21(2).html` chatSettings 00–07 | 交互已恢复；业务已接通；自动化已验证 | `v21_chat_settings_<roleId>` 消费：contextCount/historyLimit、memorySummary/timeAwareness/virtualDate/Time/Scene、requestStream per-role、multiBubble/bubbleMode、feedback/soundMode、walletRead、proactive/contactInterval/autoPost/autoComment/roleAutoInteract/autoCall/autoChat/callMode/followUp、blocked、stickerScope、textSnow/chatAvatar（按角色 ID）；正式自动续聊替代样机；`r5-formal` 段 2、`r4-chat-journey` | 外接服务/实际 TTS 待真机；`callMode` 只构造正式入口类型；真机验收 |
| 八批 | 背景选择器原稿恢复 | `V19-R21(2).html` `#p-wallpaper/.wp-grid/.wallpaper-preview` | 原稿视觉已恢复；交互已恢复；业务已接通；自动化已验证 | 三预设缩略图+选中+本地图+预览+SAVE+NONE+BACK；`chat_bg_<cid>` IDB/回退；本地图 JPEG dataURL 入 IDB；预设走 p0 localStorage 回退；角色隔离；`r5-background-wallpaper`、`r4-*bg*` | 原稿无 `[ CLOSE ]`；若需预设也进 IDB 需扩展存储层（未擅改）；真机选图/像素确认 |
| 九批 | 全局交互审计 | 7 份归档原稿 + 历史实现 | 交互已恢复；自动化已验证 | 遍历页面目录；修复 `r5ChatId`/头像空成员表/r07 样机自动回复/滚动锁误伤保存按钮；`r5-formal`、`r4-chat-journey`、`r4-mobile-nine-width`、`r5-mobile-interactions` | 旧非门禁 `chat-r21-settings`/`chat-r21-detail` 漂移未重写；真机逐页签收 |
| 适配 | 九档+键盘+横竖屏+PWA | 第四轮成果 + 本轮 | 自动化已验证 | 360/375/390/393/411/412/430/600/768；390×844、411×818、600×960；软键盘缩视口/恢复/横屏；manifest standalone；`r4-mobile-nine-width`、`r5-mobile-interactions` | 实体 Android/iOS/iPadOS/PWA 独立窗口待用户真机签收 |
| 性能 | 前后测量与资源稳定性 | `perf/r5-bench.mjs` | 自动化已验证 | 多轮数据见最终报告第 5 节；DOM 2053→1914；最终资源节点/监听器约 -5~6%；delta=0；无 pageErrors | 宿主抖动明显，不宣称全面优化；未做深度内存剖析 |
| 发布 | 51 项门禁 + 唯一 QA 站 | `scripts/qa-direct-release.mjs` / 公共隔离工作流 | QA 已发布；回执一致 | 公共隔离工作流 run `50523642843` 全 51 项通过，13m49s；`qa-build-receipt.json sourceCommit=d7a030499890a0592cbc8fb18f0688751aa86c4f`；account release/git `4676e02144574b48ebdfdc8e/d7a03049...`；SW `phone-app-pwa-v322-4676e02144574b48ebdfdc8e`；status 正常 | 不触碰生产/main/identity core；未改发布门禁脚本 |
| 签收 | 90 阶段线 / 95 正式线 / 真机 | 用户验收 | 自动化/工程口径 93.5/100；QA 已发布；用户真机未签收 | 真机清单见最终报告第 7 节；报告第 6 节含 QA 回执 | 未真机签收，不宣称正式完成 |

## 原稿/依据位置
- 归档：`mao_work/round5-originals/`（7 份，SHA256 见最终报告第 1 节）。
- 正式实现：`chat/v21/r21.html`、`chat/v21/home.html`、`chat/date/date.html`、`shared/js/chat-v21-p0.js`、`shared/js/chat-v21-chat-runtime.js`、`shared/js/chat-v21-bridge.js`、`settings/js/v9-real-bridge.js`、`chat/call/*`。
- 测试：`tests/r5-*`、`tests/r4-*`、`tests/group-settings-*`、`tests/settings-r3-*`。
