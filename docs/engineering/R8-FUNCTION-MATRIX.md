# R8 聊天功能执行矩阵（豆包专项返修补齐）

候选分支 integration/qa-mobile-candidate-1218，Codex 基线 71aa64116572b09ce6b0975e1e915edcd8631c1c。A=用户入口，B=角色正式动作入口，C=用户控制/系统事件。所有浏览器证据为隔离 Chromium + 模拟服务商，不等于真实模型/真机通过。

## 动作与聊天运行

|功能|入口与协议|正式执行器/数据/原组件|专项证据与边界|
|---|---|---|---|
|转账、红包（单聊）|A 加号/自然语言；B 自然语言明确请求 + 模型结构化 `transfer/packet`（兼容正文+JSON、代码围栏、松散 JSON、跨分片）|明确规划+wire 合并→金额/归属/免打扰/幂等→WalletLedger/原 button.packet/transfer→历史和刷新；FROM/TO 读正式 senderName/recipientName 快照；虚拟金额|r8-natural-actions、r8-action-wire-regression、r8-payments、r8-packet-identity。否定/引用/历史不误触发|
|群红包|A 原有红包入口；B 明确请求或常规/自主接话输出 `packet amount shares`，须群允许角色动作及红包|按成员拆分 claims，发送者不领，每成员一次，总额/份数守恒；用户份额只进用户虚拟钱包，AI 份额仅记虚拟领取；刷新续领；原组件|r8-group-packet-multi、r8-group-packet-proactive、r8-group-packet。仅本机账号虚拟游戏，不宣称跨账号协议|
|语音/视频来电|A 明确“打电话/打视频/现在打给我”；B 主动来电由正式开关控制，明确请求不受主动开关限制但受免打扰；call JSON/旧标记统一|2400ms 后原 voice-call/video-call #incoming；接听→原输入→角色上下文/正式请求→已配置 TTS；最小化恢复、拒接、挂断以 callId 幂等写一条|r8-natural-actions、r8-calls、r8-input-call-regression。无真实音视频流，不自动开麦/摄像头|
|角色朋友圈|A 明确发圈；B 普通聊天自然输出 `moment` 或明确要求带图 `image:true`|createMomentWithMedia + MediaRepository + 正式 `/images/generations`；成功图文，生图未配置/失败发真实文字并记 image_skipped，不伪造图；MOMENTS 可见/刷新|r8-moment-actions、r8-moment-proactive、r8-moment|
|相片回复|用户请求“发张照片给我”→ `photo` 动作|正式生图配置与角色外貌描述；未配置返回克制失败，不落 image 消息、不声称已发|r8-natural-actions|
|位置/礼物/纪念日/音乐/旁白/亲属卡|A 既有入口或自然语言（位置、亲属卡）；B `location/gift/family/anniversary/music/narration`；gift/family 可签收/激活|复用原存档 Special Messages 组件：ticket/family、anniversary、location-slip、music-ticket、narration；激活/签收写回历史；位置为虚拟位置，亲属卡仅应用内额度|r8-special-center、r8-special、r5-special-audit。原稿归档 SHA256 见报告|
|心声/归档|B 普通回复 `[心声:...]` 或动作 innerVoice；A 原入口点击后逐字解密|ChatHeartPolicy 提取、turnId 绑定、正式历史 innerVoice；默认不常驻显示；原 50ms 解密动画|r8-special-center、r6-inner-voice、r8-action-wire-regression|
|输入框/草稿|A 发送、生成期间继续输入、失败重试、切换会话|正式历史提交成功后清空发送快照；生成中/失败保留草稿；按会话隔离；双击发送锁只落一条|r8-input-call-regression、r8-chat-perf|
|自动翻译/手动翻译|中译仅真实外语；外语多泡自动译；用户长按翻译|请求前中→中跳过并记 `translation_diag_v1` SAME_LANGUAGE；外语按来源 mid 串行保存；历史有效译文保留|r8-translation-regression、r8-language|
|流式显示/性能|任意流式回复|80ms 单临时气泡更新，不重建长历史；预览剥离 JSON/心声/群动作；落库后正式刷新|r8-chat-perf、r8-chat-perf-benchmark。性能前后见报告，仍有首次全量长任务风险|
|动作生命周期与异常|所有动作|idempotency key 含会话/来源消息/群发言者/接话深度；journal waiting_validation→validated→executing→succeeded/failed/image_skipped；失败 sys 提示、锁释放、可继续发送；不跨会话|r8-action-wire-regression、r8-group-packet-proactive|

## 视觉、落雪与图片边界

|功能|入口与实现|证据与边界|
|---|---|---|
|单聊/群聊落雪与文字积雪|原 ArchiveV19Snow canvas（非自绘雪花），enabled 回调按当前会话设置，SPA 切页销毁/恢复；`v21_chat_settings_<id>.textSnow` / `phone_groups[].settings.textSnow`；原设置行折叠保持|r8-snow-live 实际像素/checksum 动画/开关/刷新/群独立；r8-snow、r8-group-snow 原回归|
|单聊/群聊封面|点各自封面换对应图片，`role_cover_`、`group_cover_<id>`、`moments_cover_bg`|r8-covers、R7/R6 回归；封面上传已冻结|
|单聊/群聊聊天背景|对话设置/群设置“聊天背景”入口，`chat_bg_<id>`，与封面独立；普通点击聊天内容不弹选择器|r8-covers、r8-group-avatar；不同页面/账号/群独立|
|群头像（群设置顶部左方形）|点击直接系统图片选择器→压缩 JPEG→正式 `phone_groups[].avatar`；取消保留；同步设置/首页/通讯录/会话头像；不同群隔离；SYSTEM 仍可开 GROUP INFO|r8-group-avatar；无新增面板/CSS/第二套存储|
|朋友圈点赞头像|作者头像来自正式 `v21-avatar:<authorId>` Map，重绘可回退；点赞只改点赞字段|r8-moment-actions、r8-moment|

## 其余入口

|功能|现状|证据与边界|
|---|---|---|
|相册、拍摄、文件、名片、收藏、语音消息、语音输入、表情包|保持既有正式入口/权限；角色不能代选本机文件/读他人账号|既有 R7/R8 静态及专项回归，未在本轮重做|
|群投票、群接龙、群通话、赴约、直播、聊天模式、重玩|保持既有入口，归后续 R9–R11；本轮未扩大|任务矩阵保留|
|长按复制/引用/编辑/收藏/转发/撤回/多选/删除|既有正式入口；角色无改删用户数据权限|未改|
|系统分隔、输入状态、私聊提示|由正式系统事件/流式状态生成，禁止模型伪造；`sys` 提示用于动作失败反馈|r8-special-center、r8-group-packet、r8-chat-perf 中状态提示存在|
|单聊设置 01–07、群设置 01–04|原折叠布局保持；读取正式角色/群设置、记忆/世界书/面具、背景、文件、通知、积雪等|R7/R8 原回归通过；本轮未改布局|
|TTS 配置|读取正式 minimax_tts_config + chat_voice_id；有效才发 TTS，503/缺配置保留文字与提示；无固定冒充音频|r8-calls 模拟通过；真实服务商音色/真机外放未验|
|首页/ME/赴约/桌面/通话背景|保持原独立处理，未改|r8-covers 原回归|

## 功能限制声明

1. 未使用真实服务商凭据，模型遵从度、真实图像生成/语音合成、真机性能与权限需用户复测。
2. 跨账号云端群红包协议未建立，本轮仅本机虚拟账号完整多人拆分，不伪造跨账号成功。
3. 原稿 Special Messages demo 的 `alert` 占位交互按正式签收组件改为中央浮层/签收激活/心声解密；无重新设计视觉。
4. 长聊天发送后仍有约 236–239ms 首次全量重建长任务，按需渲染/虚拟化未在冻结范围内擅自实施。
