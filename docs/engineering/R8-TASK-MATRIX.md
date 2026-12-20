# MAOMAO R8–R11
Codex 单线接管｜候选 integration/qa-mobile-candidate-1218，起点 a5efe5c3b2dc230a959b4a67006ca113ccd03d5e。QA 回读 707d445ddbe4f760170a8ce6b33e45c13a223db1，SW phone-app-pwa-v322-5727983e2a3768405d8c6d0d。
当前状态见[最终报告](R8-FINAL-REPORT-20261220.md)和[唯一交接](R8-TAKEOVER-20261220.md)。以下分批记录按时间保留，后续明确授权和实测结果覆盖前期临时状态。

|阶段|任务编号及范围|状态|
|---|---|---|
|R8|P0-01/02 协议及执行，03/04 虚拟转账红包，05–08 来电及接通回复，09 朋友圈，10/11 翻译，12/13 落雪，14 特殊消息，15 双向矩阵，P1-01/02 封面背景隔离|71aa6411 已发布唯一 QA，等待真机验收|
|R9|P0-01 PERSONA，P0-02 黑名单（GAP-05），P1-03 共享文件（02），04 群相册核查、05 ME 资料库（03），06 隐私权限（04）|等待 R8 发布、真机反馈及继续确认|
|R10|P0-01 赴约 V10，P0-02 群邀请（01）|待 R9，生产变更另审|
|R11|P1-01 至 06 依次为摇一摇、钱包、读者档案及作者链接核查、直播、统计、同步，分别跟踪 R7-GAP-06 至 11|待 R10|

括号为 R7-GAP 编号。保留 R7 原矩阵及未验记录。冻结视觉，不合并 main，不动生产。

## 批次一 · P0-01 至 04 部分
R21 的 runGeneration 原先把模型结果交给 chatText 和拆泡，openPacket 只修改已领取标志。本批在完整响应上读取单聊 transfer / packet（兼容 redpacket）、amount、text。用户沿用加号入口，角色仅创建待领取卡片，禁止重生成该卡。原 r21.html 的 button.packet 和 chat-v21-p0.js 点击桥接到 WalletLedger.receiveUnderLock，用账号存储内会话和用户消息标识去重，再原子写回已领取状态。未改 CSS。旧消息不自动入账。
本地 vite build 和 Chromium 模拟请求 r8-payments（411×818）、r6-inner-voice、r7-ai-context 三项通过。尚欠群红包、用户主动发送回归、异常恢复及跨角色专项、备注展示核查、真实服务和真机。未发布。

## 批次二 · P0-05 至 08
原稿证据 d30b7d9c（V19-R21(2).html）、549632aa（最小化）。chat-v21-p0.js 覆盖桥接层的旧入口。chat/call/call-shared.js 的 callSend 只写本地。299329cc 引入的 call-overlay.js 是另一个历史聊天入口，保留其默认类型和输入框。
单聊 type=call、call.type=voice/video 经 chat-v21-chat-runtime.js 完整响应、权限和会话检查并落库，chat-v21-bridge.js 延时 2400ms，经 v21StartCall 转入 voice-call.html / video-call.html 的 #incoming。接通后原 callInput 走同一角色上下文、正式请求服务和 MaomaoTTS，不启动摄像头麦克风。结束和最小化取消请求、停止播放。原稿 DOM/CSS 未改，仅加载依赖。
本地 Chromium r8-calls 语音 SSE、视频非流式模拟请求，接听、文字往返、面具与角色、挂断记录通过。chat-call-minimize-flow、settings-r3-consumption、r8-payments 通过，chat-call-experience 8/8。待实测真实 TTS、设备权限、跨页竞态和延时边界。未发布。

## 批次三 · P0-09
chat-v21-chat-runtime.js 仅向匹配明确中文发圈请求的单聊提供 moment + text 动作。发布走 R6 createMomentWithMedia，绕开只应服务 COMPOSE 的发布者选择，按当前角色、会话和来源消息校验及去重，返回 momentShare。仅文本动态，未授权任意外部媒体。r8-moment 从聊天发送到 MOMENTS 刷新回读及 R6 图片、评论和角色生成浏览器回归通过。服务端为模拟，失败与切换待专项。

## P0-10/11 翻译
chat-v21-chat-runtime.js 对历史视图和新生成气泡分开处理，中文带 API 等缩写不触发重复中译，保留外语历史。chat-v21-p0.js 原先多个翻译请求同时替换同一历史版本会冲突。现在并行请求、串行按来源正文及 mid 校验写回，失败写入原 attempts 并用现有提示和长按重试。r8-language.browser 模拟中文冗余标记、三气泡的内联及独立翻译、刷新不重复通过。混合语种仍依赖启发式判断，未发现 R7 独立自动翻译开关。

## 通话补验
77eed0d2 是 d30b7d9c 祖先。v19-call-receipts.browser 仅跟进正式路由、接通状态和挂断控件，原时长、内容、位置、样式和刷新断言保留。360/375/390/393 通过，构建更新干扰最后两项（409），隔离复跑 412/430 通过。r8-calls 另验证两种通话 TTS 请求使用角色音色、模拟 503 反馈和文字保留。真实音频未验证。

## P0-12/13
单聊打开的根目录误收全部子标题，且开关重建整个设置页。chat-v21-p0.js 改为仅识别直属标题，落雪只更新原行并派发事件。r8-snow.browser 连点三次、折叠状态、滚动位置与刷新效果通过。群聊读取 phone_groups.settings.textSnow，操作走群设置写入，独立于角色设置。R7 群设置四栏无文字积雪行，新增可见入口待授权，暂未签收。

## P1-01/02
chat-v21-p0.js 在单聊设置 hero、群聊封面及朋友圈封面直接打开图片选择，复用已有压缩、写入与读取。role_cover_、group_cover_、moments_cover_bg 不写 chat_bg_。保留原首页 openCoverPicker、ME 档案编辑、赴约及其他应用。r8-covers 三个封面上传刷新、隔离背景，R6 20 次首页防闪与误触，R7 群设置布局和二维码浏览器回归通过。无新增恢复默认按钮，封面恢复默认交互仍待核。

## P0-03/04 群与用户端
R4 8de09a34 的同一 packet 消息在群聊中保留成员身份。只有群允许角色动作、发言成员在群且未被禁言时可创建，自动接话不可发，禁止群转账。复用本地账号单次领取，不虚构多人分拆或跨账号领取。金额上限对齐原界面 99999。下一轮提示包含虚拟款项状态和发布结果。r8-group-packet、r8-payments、r4-packet-opened、r8-outgoing 通过，包括加号用户红包、群发言成员与钱包记录、刷新、重复领取。

## P0-13 授权补充
用户已授权通知末尾复用原“04 文字积雪”，覆盖上述待授权记录。chat-v21-p0.js 复用 gt 行，仅追加这一行。页面 class 和 NS.open 存在先后差，r21.html 在两个时点均同步已有雪花层，不增动画。r8-group-snow 检查四栏、三次切换滚动和折叠、G/H/A/G 独立及单实例通过。R7 群设置布局二维码、R8 单聊专项通过。

## P0-14 已归档组件
R21 specialMessageHTML、specialDetail、acceptGift、normalizeOutgoingMessage 原有组件和交互复用，日期算法从 p0 移至同一 runtime 供双方调用。r8-special 模拟正式聊天发虚拟地点、纪念日、礼物、音乐及旁白并刷新通过。位置不获取设备定位。未开放系统分隔、用户权限或亲属额度。R6/R7 交接、候选历史、feat/chat-call-live-ui、fix/CALL-UI-ROUTE、两个 archive-v19、v19-mobile、qa/v19-comparison 六条远端历史分支未找到独立 Special Messages / ACTION CENTER 完整 HTML，缺件仅阻塞未归档部分。

## 中断恢复 · 门禁 49
运行 50560904491 失败，仅披露 tests/r8-snow.browser.test.mjs。通过在展开动画中提前滚动复现了测试本身的竞态：视口底线 818，行顶 827，驱动点击前滚动 0 → 284。待抽屉完成并确认行可点击才取滚动基线；原有断言保留，增加三次逐次状态和保存值校验。单、群两项复跑通过。未改产品文件。远端具体失败断言未公开。
