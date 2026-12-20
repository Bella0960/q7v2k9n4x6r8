# R8 视觉范围审核（豆包专项返修）

基线 Codex 71aa64116572b09ce6b0975e1e915edcd8631c1c；接管文档 HEAD 7f52e5a6。本轮功能修复，不是视觉改版。无 CSS 文件、字体、主题、图片资源、发布入口或云端架构变更。

|文件|本轮可见影响与冻结依据|
|---|---|
|chat/v21/r21.html|红包/转账 FROM/TO 改为正式身份字段；流式预览改用原 `.msg.them` 模板的临时节点仅更新文本；落雪复用 ArchiveV19Snow 动画挂载。未改模板 class、字号、间距、气泡、顶栏、输入区、设置布局或原稿 CSS。|
|shared/js/chat-v21-chat-runtime.js|动作规划/解析/执行、群红包拆分、朋友圈图文、翻译跳过、流式预览脱敏、锁与 journal。消息仍经原 toViewMessage / specialMessageHTML / 原票据/位置/音乐组件。未新增 DOM 卡片。|
|shared/js/chat-v21-bridge.js|输入框成功清空/草稿隔离、来电确认、朋友圈头像映射正式键；不改输入框位置尺寸或朋友圈布局。|
|shared/js/chat-v21-p0.js|群头像点击从错误 GROUP INFO 浮层改为系统选图并同步头像视图；SYSTEM 入口保留合法 GROUP INFO。翻译仅中文预检提示“原文已是中文，无需翻译”沿用已有 toast/浮层。未改群设置布局。|
|shared/js/archive-v19-text-snow.js|新增 enabled 回调与 setting-change 监听，仍渲染原 canvas 积雪/飘雪，不另画雪花。|
|chat/call/call-shared.js、v19-call-receipt.js|仅共享 callId 幂等写回执；原通话页面、接听画面、输入、挂断、最小化控件未改。|
|tests/ + 原稿归档|新增专项测试/模拟助手/性能对比脚本；用户提供原稿按原文归档 `mao_work/r8-originals/special-messages-action-center.html`（SHA256 5cee406a96c30cf4f5c1440a3c14752ef86fd5ba64a992bd1f9f4f8f3ddfe67d，gitignore 的本地归档）。|

## 原稿与交互核对

- Special Messages / ACTION CENTER：用户已补充上传原稿；复用此前已签收 R21 `specialMessageHTML` 的 ticket（GIFT VOUCHER / RELATIVE CARD）、anniversary、location-slip、music-ticket、narration、inner-voice 组件，未照图重画。原稿 demo 的 `alert` 是占位，不进入正式业务；正式通过中央浮层/签收激活/心声逐字解密，与既有签收视觉一致。
- 群聊设置顶部左侧头像：点击直接 filechooser，不再弹出 GROUP INFO / LOCAL；取消保留原灰头像；头像/群名/成员数不重叠；SYSTEM 文字入口仍为原合法信息浮层。
- 落雪：复用原 ArchiveV19Snow 的 canvas 粒子与文字积雪像素；设置行沿用已授权单聊/群聊 04 行，不新增控制面板，不改聊天文字样式。
- 封面/背景/头像三分：群头像 `phone_groups[].avatar`、群封面 `group_cover_<id>`、聊天背景 `chat_bg_<id>` 独立；普通点击聊天内容不触发选图；封面上传已冻结不重复开发。
- 移动端：本轮 411×818 隔离 Chromium 通过；群头像专项另测 768×1024。既有 R8 覆盖 360/375/390/393/411/412/430/600/768 输入/来电边界测试保持通过。**未签收真实 Android/iOS/iPadOS/PWA 独立模式、系统键盘、权限与音频输出。**
