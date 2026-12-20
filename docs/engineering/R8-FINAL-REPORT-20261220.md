# MAOMAO R8 聊天运行时专项返修报告 · 2026-12-20

分支 integration/qa-mobile-candidate-1218（不新开分支）。Codex 基线 71aa64116572b09ce6b0975e1e915edcd8631c1c，豆包自 7f52e5a6 接管并完成真机问题专项返修。[发布回执](R8-QA-RECEIPT-20261220.md) · [功能矩阵](R8-FUNCTION-MATRIX.md) · [视觉审核](R8-VISUAL-SCOPE-AUDIT.md) · [唯一交接](R8-TAKEOVER-20261220.md) · [任务记录](R8-TASK-MATRIX.md)

## 一、接管与边界

- 已核对远端候选分支、Codex R8 报告/矩阵/视觉审核/交接及 QA 回执；未回滚 Codex 成果，未重开聊天系统，未进入 R9/R10/R11。
- 只修改 7 个产品文件：`chat/v21/r21.html`、`shared/js/chat-v21-chat-runtime.js`、`shared/js/chat-v21-bridge.js`、`shared/js/chat-v21-p0.js`、`shared/js/archive-v19-text-snow.js`、`chat/call/call-shared.js`、`chat/call/v19-call-receipt.js`。未改 CSS 文件、字体、主题、图片资源、发布配置、生产环境或 main。
- 新增 13 个专项 Chromium 测试、1 个模拟助手和 1 个性能对比脚本；全部使用隔离 Chromium、正式页面入口及模拟服务商。**没有真实服务商凭据，以下结果不代表真实模型、真实 TTS 或真机验收通过。**

## 二、逐项根因与修复

|编号|实际根因（代码与测试定位）|最小必要修改|专项证据|
|---|---|---|---|
|P0-01 主动/明确转账、红包、位置、照片|仅依赖模型完整输出标准 JSON；用户自然语言明确命令没有确定性规划；模型只回描述性文字时无动作，失败后原成功口吻文字仍保留；流式片段可能闪现 JSON|`chat-v21-chat-runtime.js` 增加明确自然语言规划（金额、带图、位置、亲属卡等）与模型结构化协议合并；兼容正文+JSON、代码围栏、单引号/尾逗号、跨分片 SSE；动作执行权限/金额/归属/幂等校验；失败走统一 sys 提示并过滤虚假成功正文；脱敏 action journal 记录生命周期；`r21.html` 流式预览过滤动作/心声标记|r8-natural-actions、r8-action-wire-regression、r8-payments、r8-outgoing、r5-formal-round5|
|P0-01+P0 追加 主动红包卡死|显式命令被拒后生成锁/输入状态未统一释放；群自主接话回合没有动作来源，paymentId 缺少回合深度，失败可能重复或悬挂|统一 try/finally 收尾与所有权校验；action journal 从 waiting_validation→validated→executing→succeeded/failed；失败不丢普通消息、不重复扣款；`groupFollowup` 允许角色主动群红包，paymentId 含 `[群, 用户消息, 发言者, 深度]`|r8-action-wire-regression（失败/重复后可继续发送、GEN/SEND 恢复）、r8-group-packet-proactive（自主接话完成后不锁、不重复）|
|P0-02 主动来电|明确“给我打电话/现在打给我”在模型只回文字且 `call_ai_initiate` 关闭时不触发；结构化 call 与旧 `[发起语音通话]` 未统一；聊天发圈同类问题|规划明确语音/视频请求并生成正式 call 动作，不受“主动来电”开关限制但保留免打扰；模型 JSON 来电与旧标记进入同一执行器；确认后沿用 2400ms 原来电界面。角色自然主动发圈由 `moment` 动作接入同一执行器|r8-natural-actions（来电默认关闭仍进入 voice-call.html，拒接留 1 条）、r8-calls、r8-moment-proactive|
|P0-03 通话重复写入|call-shared 与 v19-call-receipt 在挂断、页面卸载、最小化恢复等事件分别写回执，缺少共享唯一 callId|以正式 callId 作为幂等键贯穿来电、最小化、恢复、挂断；同一通话只写一条记录；保留原回执视觉|r8-input-call-regression（语音接听→最小化→恢复→挂断 1 条；视频 1 条；拒接 1 条；刷新后 callId 唯一）、r8-calls、v19-call-receipts|
|P0-04 输入框残留|发送后乐观状态/异步草稿回写冲突；生成期间新输入与已发送文本未分离；失败草稿处理不明确|成功写入正式历史后仅清空已发送快照；生成期间新输入不清；写入失败保留草稿且不写历史；草稿按会话 key 隔离；发送按钮双击重入拦截|r8-input-call-regression（清空、新输入保留、失败保留、A/B 不串写、双击只 1 条）|
|P0-05 中文误翻译|语言启发式把仅含 iPhone/ChatGPT 等拉丁品牌名的中文判成外语；旧缓存/异步补译仍可能发请求；失败显示无意义提示|中文占比与受控拉丁词判断；中文→中文在请求前直接跳过，记录 `requested:false / SAME_LANGUAGE` 脱敏诊断；不建重试、不显示失败、不生成译文节点；外语多泡照常按来源 mid 串行保存|r8-translation-regression（中文 1 次请求无翻译；手动翻译 0 请求并留痕；外语双泡自动译文持久化；总请求 4 次）、r8-language|
|P0-06 落雪及文字积雪|设置值能保存但聊天页没有真正挂载原稿 ArchiveV19Snow 动画；r21 仅切换开关标记|恢复原 `ArchiveV19Snow.mount` canvas 动画（120 粒子/600 积雪点/4 层/50px 扫雪），加 `enabled` 回调与 setting-change 监听，按单聊/群设置读取，切页销毁恢复；同时修复 `syncSnowOnline` 派发 resize 触发自身监听导致 `Maximum call stack size exceeded` 的重入递归（加入重入保护）；未新画雪花、未改文字样式|r8-snow-live（canvas display、像素 alpha>0、500ms checksum 变化、发消息继续、关→none、开→动画、群聊独立、刷新保持）、r8-snow、r8-group-snow|
|P0-07 聊天卡顿与稳定性|流式每个分片 `paint()` 都 `loadRaw()` + 全量 `renderChat()`，约 60ms 一次重建整个长历史；流式原文还会闪现 JSON/心声|改为约 80ms 的 `updateStreamingBubble` 仅更新单个临时气泡；落库后才正式刷新；预览文本剥离代码围栏/动作 JSON/心声/群动作标记；空预览移除临时节点；保留全部历史、心声、翻译与动画|r8-chat-perf（321 条历史，264 字按 2 字/12ms 真分片流；流式期间全量 renderChat 0 次、nodes 只 +用户+1 临时气泡、草稿保留、落库后无临时节点、无 JSON 闪现）；前后对比见第三节|
|Special Messages / ACTION CENTER|用户提供原稿补充了此前缺失原件；既有正式组件覆盖礼物/纪念日/位置/音乐/旁白/心声，但 AI 不能发亲属卡，用户亲属卡入口未开放|原稿归档 `mao_work/r8-originals/special-messages-action-center.html`（SHA256 `5cee406a96c30cf4f5c1440a3c14752ef86fd5ba64a992bd1f9f4f8f3ddfe67d`）。复用原 ticket/anniversary/location/music/narration/inner-voice 组件；AI 协议及明确自然语言新增 `family` 虚拟亲属卡（仅应用内额度），沿用签收/激活、sys 提示、私聊分隔与输入状态。未新画组件，未开放模型伪造系统事件|r8-special-center（六类 AI 动作 + 心声点击逐字解密；签收/激活写回；刷新恢复；无 UNA/Aki/Amber）、r8-special、r5-special-audit、r5-formal-round5|
|群红包多人领取|此前整张红包仅本地一次领取；用户发送红包只写单卡；AI 发送时未排除自己；刷新后未领完不续领|按 `shares/remainingShares/claims` 拆分：发送者不领，其余成员按角色领取；每成员仅一次；总额不超过红包金额；只有用户自己领取份额进入用户虚拟钱包；刷新/重进恢复未领完；用户通过原加号红包入口发送同样调度 AI 成员|r8-group-packet-multi（AI 群红包 10 元/2 份、B 领 + 用户双击；重复点击不重复入账；刷新；用户 9.99 群红包 A/B 各一份；钱包只扣 9.99；会话隔离）、r8-group-packet、r8-group-packet-proactive|
|角色朋友圈图文完整化|此前仅纯文字；图片生成未接入正式媒体服务，无图能力时可能显示失效附件；点赞重建节点时头像键误用导致作者头像丢失|`moment` 动作支持 `image:true`，调用现有正式 `/images/generations` → MediaRepository，成功发布图文；未配置/失败只发真实文字，journal 记 `PHOTO_SERVICE_UNAVAILABLE`，不伪造附件；主动普通聊天输出 moment 走同一正式 createMomentWithMedia；朋友圈头像映射正式 `v21-avatar:<authorId>` 并支持现有 Map 回退|r8-moment-actions（带图走 mock-image-model；点赞/取消/刷新作者头像与配图均保留；无生图时文字动态且无 `.paperpic`）、r8-moment-proactive、r8-moment|
|P1-01 点赞头像消失|朋友圈重绘未按正式头像 key 取作者头像，DOM 重绘后图片资源引用丢失|`chat-v21-bridge.js` 的 `mapMoment` 使用 `v21-avatar:<authorId>` 作为 pic，`paintMomentAvatars` 可从 Map 回退；点赞只更新点赞字段|r8-moment-actions、r8-moment|
|P1-02 红包身份 UNA|r21 模板硬编码 `FROM: UNA`、转账 `TO: UNA`、`state.contact.toUpperCase()` 等 demo 身份|模板优先读正式 `senderName / recipientName / userName / profile` 快照；AI 取角色名，用户取发送时昵称；历史改名不回写旧快照；未改组件样式|r8-packet-identity（AI 红包/转账、用户红包、改名后历史保持、无 UNA/Aki/Amber）、r8-payments|
|P1-03 封面与聊天背景边界|部分封面与聊天背景误用统一选择流程，普通点击聊天区域误触背景编辑|维持 R8 已通过边界：封面点对应封面更换（首页、单聊设置、群设置、朋友圈、ME 冻结）；单聊背景走设置内聊天背景，群背景走群设置；聊天内容普通点击不弹出图片选择器；桌面/赴约/通话/日记背景不动|r8-covers（三类封面独立哨兵 `chat_bg_` 不变、刷新）、r8-group-avatar（聊天区点击不触发 filechooser/overlay；头像/封面/聊天背景三键互不影响）|
|群聊设置头像专项|群头像点击错误绑定 GROUP INFO / LOCAL 浮层；上传未同步首页/通讯录视图|恢复点击顶部左侧方形头像直接打开系统图片选择器；取消保留原头像；压缩后写 `phone_groups[].avatar`（正式群存储，无第二套）；立即更新设置、首页/通讯录同步、刷新/重进保持；不同群/账号隔离；SYSTEM 按钮保留合法 GROUP INFO 入口，头像不再触发；封面 `group_cover_<id>`、聊天背景 `chat_bg_<id>` 独立|r8-group-avatar（filechooser、无浮层、取消、选图、跨群 H 不变、布局不重叠、三资源隔离、刷新/重进、home.html、通讯录、768×1024）|
|通话 TTS 状态|用户真机文字回复正常；页面提示未配置/关闭，不据此认定 TTS 故障；不得用固定音频冒充|未修改用户 API/语音配置。核查正式配置读取 `minimax_tts_config.enabled/apiKey/groupId` 与角色 `chat_voice_id_<角色>`；配置有效时请求正式 TTS；无有效配置保留文字回复及原提示。r8-calls 模拟 503 时仅保留文字|r8-calls（voice/video 携带角色 voice_id 请求；模拟 503 降级）、音频未核实真实服务商/真机外放|

## 三、性能优化前后实测

测试脚本：`tests/r8-chat-perf-benchmark.mjs`。同一隔离 Chromium、同一 321 条正式历史种子、同一 264 字模型回复按 2 字符/12ms 真 SSE 分片（约 1.6 秒），本地 mock 服务。基线使用独立 `git worktree` 构建 HEAD 7f52e5a6 的 `dist`，优化版为当前 `dist`。

|指标（同一场景）|优化前基线 HEAD|优化后当前|变化|
|---|---:|---:|---:|
|发送后前 750ms 全量 renderChat 次数|10|2|流式首段重建减少 80%|
|整个回复周期全量 renderChat 次数|24|4|减少 83.3%|
|整周期 renderChat 同步耗时|178.3 ms|42.1 ms|减少 76.4%|
|前 750ms renderChat 同步耗时|90.9 ms|22.5 ms|减少 75.2%|
|流式轻量气泡更新次数|0|18|改为单气泡增量更新|
|Chromium longtask 采样|[101, 52, 306] ms|[239, 51] ms|重复长任务大幅减少；**仍保留一次约 236–239ms 的发送后首次全量重建**|

根因与取舍：`paint()` 原先按节流频繁调用全量 DOM 重建，随消息数线性放大；修改为单临时气泡文本节点更新并在正式落库后才执行一次正式视图刷新，不删除历史、不截断回复、不关心声/翻译/落雪，不改消息 DOM 模板与样式。当前 321 条历史发送瞬间仍有约 236–239ms 主线程长任务（首次全量 DOM 布局），作为剩余风险诚实记录，不宣称真机已完全无卡顿；是否引入按需渲染/虚拟列表需下一阶段单独授权与真机验证。

## 四、视觉冻结审核与移动端

- 无 CSS 文件、字体、主题、图片资源、布局类改动。r21.html 仅：红包/转账身份表达式、流式预览单气泡函数与落雪挂载关联；未改消息模板/字号/行距/气泡样式。
- 新增可见入口仅为既有已授权群通知 04 文字积雪行；群头像移除错误浮层绑定，保留 SYSTEM 合法入口；未新增白色卡片、箭头、加号、复杂面板。
- 群聊设置顶部左侧头像、群名称、成员数 bounding box 不重叠（r8-group-avatar 断言 + 768×1024 无横向溢出）。既有专项覆盖 360/375/390/393/411/412/430/600/768 的聊天输入、来电、接听输入边界（R8 原测试保留通过）；**未做全页面每个宽度或真实软键盘/系统权限真机签收**。
- 原稿来源：用户提供附件原文归档，SHA256 如上；群聊设置原稿沿用 `mao_work/round5-originals` 中已签收 V19-R21/R34 版本，不重画。

## 五、测试证据清单（本轮全部通过）

- 原 10 项 R8 浏览器回归：`r8-payments`、`r8-group-packet`、`r8-special`、`r8-calls`、`r8-outgoing`、`r8-language`、`r8-snow`、`r8-group-snow`、`r8-covers`、`r8-moment`。
- 新增 13 项：`r8-natural-actions`、`r8-action-wire-regression`、`r8-group-packet-multi`、`r8-group-packet-proactive`、`r8-moment-actions`、`r8-moment-proactive`、`r8-translation-regression`、`r8-input-call-regression`、`r8-snow-live`、`r8-group-avatar`、`r8-packet-identity`、`r8-special-center`、`r8-chat-perf`。
- 本地 `npm run build` 通过；全量 51 项发布门禁、候选推送、唯一 QA 发布及线上回读见 [QA 回执](R8-QA-RECEIPT-20261220.md)。
- 所有测试请求均为 mock/本地模拟服务商，仅验证正式前端协议与业务接线；真实用户 API 模型的指令遵从、真实生图/TTS、Android/iOS 真机与 PWA 独立模式仍待用户复测。未记录 API Key、私人聊天正文或敏感配置。

## 六、未关闭项与停止条件

- 真实服务商凭据缺失：不宣称真实模型已通过，不伪造真实生图/TTS。
- 语音/视频为应用内原稿页面 + 文字/已配置 TTS，无真实远端音视频流，未自动采集设备权限（沿用既有设计）。
- 聊天首次全量重建仍有约 236–239ms 长任务（见第三节）；长聊天按需渲染未在本轮授权内改动。
- 群红包是本地账号内虚拟拆分，不虚构跨账号云端群协议；未来跨账号领取需单独设计。
- Special Messages 原稿 demo 使用页面内 `alert` 占位与独立标本展示；正式接线沿用已签收的中央浮层、签收/激活、心声隐藏入口与逐字解密，不改视觉。系统分隔、输入状态、私聊提示由正式系统事件生成，不允许模型伪造。
- 发布后停止扩大修改，等待用户真机复测；阶段线 90 分不自行宣布签收，最终 95 分与真机确认归用户。
