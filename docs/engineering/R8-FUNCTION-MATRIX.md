# R8 聊天功能执行矩阵

候选 71aa64116572b09ce6b0975e1e915edcd8631c1c，产品文件与 e3142923 相同。沿用 R7 缺口原表，后续编号见 [任务矩阵](R8-TASK-MATRIX.md)。A 表示用户入口，B 表示有角色执行入口，C 表示用户控制或系统专用。静态仅表示读到实现。浏览器均为隔离 Chromium，模型回复来自模拟端。

## 请求和写入边界

R21 发送框经 chat-v21-bridge、MaoV21Chat.sendText、runGeneration、buildSystemPrompt、buildApiMessages、MAOMAOChatService 进入流式或非流式引擎。只处理完整新回复。原历史不扫描动作。账号存储中 chat_history_<会话> 由 ChatHistoryAtomic 写入，表中“历史”均指此处。新结构化动作一次一项，身份取自请求所属会话。角色不能指定用户身份、账本、收款人、真实地理位置或设备权限。

|功能与入口|权限及协议|执行器、数据及原组件|证据及边界|
|---|---|---|---|
|输入框、继续聊天|A/B 普通文本|ChatMessagePolicy 拆泡，历史和原气泡|R7 AI 身份、R8 语言。无关键词执行|
|转账、红包|A/B 单聊 transfer 或 packet，amount、text，兼容 redpacket|原加号菜单、r4WalletSend、button.packet、receivePayment、WalletLedger、workData 和 finance_records|r8-payments、outgoing，旧卡 r4-packet-opened。未领取原稿遮额，备注入历史和账单，不新增卡片字段展示区|
|群红包|A/B packet，须有群动作权限、发言成员有效|同一组件和账本，memberId 记录发言者|r8-group-packet。当前仅本地账号单次领取，未实现多人拆分|
|语音、视频来电|A/B call.type 取 voice 或 video，外层 type 为 call|原 #incoming，v21StartCall 和 call-shared，结束写历史|r8-calls、v19-call-receipts，受 call_ai_initiate 和 call_dnd 限制。旧语音标记沿用默认类型|
|接听、输入、收起、返回、挂断|A/C 用户控制，B 回答|callInput、callMsgs、callReply、MaomaoTTS、mao_call_session 和通话回执|r8-calls、chat-call-minimize-flow。本地合成四次播放结束及模拟 503 降级通过。文字驱动，无真实远端流，不自动开启设备；最小化取消在途请求|
|聊天发圈|A 提出请求，B moment、text|createMomentWithMedia、MediaRepository、moments、momentShare、MOMENTS|r8-moment、r6-moments。明确中文指令，角色纯文字动态。未给模型任意媒体读取能力|
|位置、礼物、纪念日、音乐、旁白|A/B location、gift、anniversary、music、narration|normalizeOutgoingMessage、历史、specialMessageHTML、specialDetail、acceptGift|r8-special 五类生成与刷新。位置仅虚拟，礼物签收本轮仅静态|
|心声和归档|B 心声标记或 innerVoice，A 头像解密|ChatHeartPolicy、turnId、innerVoice、原星号和 50ms 动画|r6-inner-voice。未改解密和关闭路径|
|长按翻译、自动翻译|A/B 中译标记或翻译请求|translateText、saveTranslation、translationHTML、历史和 attempts|r8-language。英转中保留历史译文通过。模拟 503 后长按重试及刷新通过，混语使用启发式规则|
|相册、拍摄、文件、名片、收藏|A/C|matrixAction、媒体仓储、文件和角色库、原消息渲染|静态。禁止角色代选本机文件、读取其他账号|
|语音消息、语音输入|A/C|b1RecordSheet、b1VoiceInput、voice、transcript|回执测试先发语音消息。无自动开麦|
|表情包|A/B 原有表情目录协议|RoleStickerLibrary、parseReply、stickerId、历史|settings-r3-consumption。不得任取本机图片|
|赴约、直播间、聊天模式、重玩|A/C|openRoleDate、companion/live、showChatModeMenu、regenTargetMid|静态。动作卡禁止重生成，赴约 V10 留 R10|
|群投票、群接龙、群通话|A/C|composeGroupInteraction、votePoll、接龙、原群通话入口|静态。无新增 AI 管理权|
|长按复制、引用、编辑、收藏、转发、撤回、多选、删除|A/C|messageAction、extraMessageAction、forwardFormal、历史原子修改|静态。改写仍有未接通提示，未赋予角色改删用户数据能力|
|系统提示、分隔、输入状态、亲属额度|C|sys、call、原输入状态和票据|静态。系统和权限事件禁止模型伪造|
|单聊设置 01–02|A/C 角色、记忆、世界书、主动联系、上下文、钱包读取、自动聊天、多气泡、通知、置顶、时间、表情、音效|v21RenderChatSettings、chatSettings、buildSystemPrompt|角色及面具浏览器回归，世界书单元及挂载隔离请求。其余静态|
|单聊设置 03–05|A/C 查找、背景、文件、清空、通话、双方备注、头像、积雪|原菜单、chat_bg_、role_cover_、v21_chat_settings_、syncSnowOnline|r8-covers、snow，R6 背景及通话专项。其余静态|
|单聊设置 06–07、危险操作|A/C 自动动态、间隔、追问、评论、互动、时刻、足迹、面具、导出、拉黑及删除|原设置及各消费者|面具身份回归。未对定时互动做实测，黑名单留 R9|
|群资料、通知|A/C 群名、公告、昵称、二维码、成员、世界书、记忆、置顶、免打扰、声音、积雪|phone_groups、group_cover_、r4GroupToggle|r7-group-settings-qr、r8-group-snow。扫码入群留 R10|
|群归档和玩法|A/C 查找、文件、背景、相册、导出、清空、机制、权限、成员资料和关系。B 仅既有获准群指令|groupPromptSections、parseGroupReplyDirectives、applyQueuedGroupActions、群设置|本轮只验证角色身份、红包和封面，文件及相册留 R9|
|首页、ME、朋友圈封面|A/C|openCoverPicker、pickRecordImage、moments_cover_bg|首页防闪及朋友圈刷新已测，ME 原编辑保存及刷新通过|

未找到独立 Special Messages / ACTION CENTER 完整 HTML，不能将此表当作缺失原稿的完整对照。未增加原稿之外的票据或控制入口。
