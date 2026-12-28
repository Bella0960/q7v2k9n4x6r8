# MAOMAO 聊天子系统架构契约（第一阶段 · 第二步）

**状态：** 契约草案，供渐进式重构使用  
**建立日期：** 2026-10-29  
**范围：** 聊天详情、聊天列表、消息搜索、聊天扩展、记忆、线上/线下模式及相关跨页面读写入口  
**最新进度：** `chat-context-policy.js` 现负责历史消息映射、角色历史条数上限、最近历史切片、本地历史召回参数，以及用户动态记忆注入前的角色范围筛选；旧逻辑兜底仍保留。明确带 `sourceRoleId` 的条目仅注入对应角色，旧版未带角色 ID 的条目仍按既有兼容规则视作全局。未改记忆搜索/权重算法或存储数据。

> 本文区分“当前兼容契约”和“未来目标边界”。当前兼容契约必须先遵守；目标边界只指导后续小步迁移，不代表代码已经实现。

## 1. 目标与非目标

目标是建立稳定的聊天内部接口，减少修改一项功能时对其他功能的连带影响，并为后续抽离纯逻辑、统一数据读写和回归测试提供依据。

本阶段不更换框架、不改成 SPA、不引入新运行时依赖、不重写聊天 UI、不变更消息存储格式，也不删除历史兼容分支。项目当前使用原生 HTML/CSS/JavaScript、多页面跳转和 IIFE 全局命名空间；后续重构应先适配这套约定。

## 2. 当前职责地图

- **页面与界面**：聊天列表、聊天详情、消息搜索、对话设置、通话、线下剧情等各自保留页面职责。
- **聊天流程协调**：聊天详情页当前的 sendMsg 负责输入校验、并发保护、上下文拼接、流式请求、回复后处理、群聊后续发言与消息落库。
- **消息展示**：详情页负责将多种历史消息对象转换为 DOM；线上页面隐藏 mode=date 和 silent 消息。历史搜索复用 `ChatMessagePolicy` 的过滤判断；DOM 渲染和索引协调仍留在页面内。
- **AI 流式请求**：PhoneStream 负责流式 HTTP/SSE、超时、增量渲染回调和失败时保留已接收文本。聊天详情与赴约叙事页已复用它。
- **非流式 AI 请求**：PhoneAPI 提供非流式请求、JSON 清洗和日志能力；聊天记忆总结等已有流程仍存在独立请求实现。
- **存储**：PhoneStorage 提供聊天历史和记忆的读写接口，但部分旧页面仍直接访问 localStorage。
- **记忆**：详情页含权重记忆注入和总结协调；MemoryRecall 提供清洗、去重/强化、记忆保存和旧聊天检索工具；记忆空间页面也会读写同一批记忆数据。
- **扩展互动**：chat-extras.js 依赖详情页暴露的函数与全局状态；红包/转账、心声、虚拟图片、通话、亲属卡等特殊标记与消息对象共同构成现有聊天行为。
- **共享消息策略（渐进迁移中）**：`shared/js/phone/chat-message-policy.js` 提供纯函数，用于线上时间线隐藏规则、搜索索引过滤、错误消息识别、消息文本字段读取、用户消息识别、推理标签清理、`[记住:…]` 标记提取和回复旁白/气泡分段；另提供 `cleanupReplyPreservingBlocks`，在现有页面传入的 `applyAICleanup` 回调前后保护 `<think>` 与 `<narratage>` 块。模块自身不直接操作 DOM 或存储，用户自定义清洗规则仍由原页面函数执行。
- **发送选项归一化（第一步已拆）**：`shared/js/phone/chat-send-policy.js` 将 `sendMsg(opts)` 起始处的选项读取、布尔化、文本 trim 和自动接话深度下限处理集中为纯函数 `ChatSendPolicy.normalizeOptions`。它不检查角色拉黑状态、不获取 API 配置，也不处理请求或存储；发送控制流程仍由原页面协调。
- **发送前置判断（第二步已拆）**：同一模块的 `ChatSendPolicy.evaluatePreflight` 按既有顺序判断空消息、拉黑、发送中状态和群成员可发言性。通过惰性回调读取页面状态，较早的条件命中时不会提前查询后续状态；toast 文案和副作用仍由 `sendMsg` 处理，旧逻辑兜底仍保留。
- **历史上下文与条数策略（第三步已拆）**：`shared/js/phone/chat-context-policy.js` 的 `ChatContextPolicy.mapHistoryToApiMessages` 将截取后的历史消息转换为 OpenAI 格式的 `user` / `assistant` 消息，保留错误消息排除、贴纸语义提示、推理标签清理、旁白剥离、连续换行收敛、未知角色忽略和末尾 assistant 补 `(继续)` 的既有规则。`resolveMemoryLimit` 保留角色配置（10/20/30/50）优先、API 配置其次、默认 20 的现有优先级；`selectRecentHistory` 只执行旧有 `slice(-memoryLimit)` 截取。上述函数不修改原始历史对象，不负责 systemPrompt、记忆检索或网络请求。页面保留原映射与截取兜底。 `buildHistoricalRecallRequest` 保留当前用户文本优先、空文本时倒序寻找最近用户/ sent 消息的查询策略，并固定使用 `excludeRecent`、`maxItems: 2`、`maxChars: 540`、`maxScan: 2500`；函数只组装本地召回参数，不执行检索或请求。 `filterUserMemoriesForRole` 将带 `sourceRoleId` 的用户动态记忆限制在对应角色，同时保留无 `sourceRoleId` 的旧版全局条目；它只筛选数组，不读写存储。

源码入口：
- 聊天详情：[chat-detail.html](../chat/chat/chat-detail.html)
- 聊天扩展：[chat-extras.js](../chat/chat/js/chat-extras.js)
- 存储：[phone_storage.js](../shared/js/phone/phone_storage.js)
- 流式请求：[phone_stream.js](../shared/js/phone/phone_stream.js)
- 非流式请求：[phone_api.js](../shared/js/phone/phone_api.js)
- 记忆检索：[memory_recall.js](../shared/js/phone/memory_recall.js)
- 记忆空间：[memory.html](../worldbook/memory/memory.html)

## 3. 当前兼容契约

### 3.1 会话身份

1. 个人会话以现有角色 ID 作为会话 ID；群聊以现有群 ID 作为会话 ID。
2. 当前详情页使用群 ID 的 g 前缀识别群聊，这是现存隐式约定。在单独设计并迁移前，不得更改 ID 规则或批量重写存档。
3. 与角色直接相关的长期记忆仍以角色 ID 隔离；不得将群聊历史、角色个人历史或不同角色的记忆混写。
4. URL 查询参数中的 id、模式参数及返回路径属于外部页面入口契约。迁移时须保留既有链接可用性。

### 3.2 消息对象

历史消息是可扩展对象，不能简化为只有纯文本的固定结构。常见基础形态为 role、text、time；兼容读取需处理历史数据的 content 字段，并保留未知的扩展字段。

已在当前源码中出现或被当前页面使用的字段包括：

| 字段 | 当前兼容含义 |
|---|---|
| role | 常见值包括 user、assistant、sent、received；错误消息使用 system_error，部分消息也使用 isError 标记 |
| text / content | 消息文本的主字段；旧数据和不同上下文中会使用其中任意一个 |
| time / timestamp | 消息时间；历史消息可能缺失或使用旧形式，当前详情页会为部分旧消息补齐时间与 mid |
| mid | 单条消息稳定标识，用于编辑、复制、转发、删除和重生成等操作 |
| type | 消息类型扩展，例如 image、sticker、call、text、forwarded 及其他互动类型；不得只允许纯文本 |
| img / desc | 图片或贴纸等富消息可能使用的内容字段 |
| mode / scene | mode=date 表示赴约叙事消息；scene 可记录剧情场景 |
| silent | 隐藏的上下文指令或不直接显示为普通气泡的消息 |
| name / memberId | 群聊中用于标识发言成员及显示名字 |
| isError | 错误消息的兼容标记 |

以上为兼容观察清单，不是要求所有消息都必须具备所有字段。读取时应容忍缺字段；写入新消息时才按对应消息类型填充必要字段。任何标准化函数必须保留未识别字段，避免删除旧版本数据。

### 3.3 消息可见性与索引

1. 线上聊天详情不显示 mode=date 的赴约剧情消息，也不显示 silent 消息，但历史数据本身继续保留。
2. 聊天搜索、跳转高亮与详情页渲染必须采用一致的过滤和排序规则。过滤后重新编号时，不能误把可见索引当成原始历史数组索引。
3. 错误消息（role=system_error 或 isError）须继续使用现有的错误展示/搜索排除行为。
4. 重构应逐步将单条操作优先绑定到 mid；在搜索和高亮尚依赖数组索引的现状下，不能未经回归验证就改变索引规则。

### 3.4 存储接口与旧 key

现有主要存储约定：

- 聊天历史：chat_history_<conversationId>
- 长期记忆：chat_memories_<roleId>
- 群列表：phone_groups
- API 配置镜像：api_settings
- 记忆总结配置：chat_summary_auto_<roleId>、chat_summary_interval_<roleId>、chat_last_summary_<roleId>、chat_summary_processed_<roleId>
- 短行程状态与线上/线下模式：chat_journey_state_<roleId>、chat_mode_<roleId>
- 通话返回结果：sessionStorage 中的 call_result_<id>

PhoneStorage 当前读取聊天历史时优先读取 chat_history_<id>，不存在时再尝试 phone_data_v2 中的旧副本；保存聊天历史时先写 chat_history_<id>，成功后清理 phone_data_v2 中完全重复的聊天副本。因此不能照搬旧注释中“聊天历史始终双写”的说法，应以实际方法行为为准。

迁移规则：

1. 新增或迁移的聊天历史写入优先走 PhoneStorage，而非新增裸 localStorage 访问。
2. 旧页面中的直接读写与 fallback 暂时保留；按调用方逐一迁移，确认回归后再讨论是否删除。
3. 每次保存必须保留当前的角色/群会话作用域；写入失败不能伪装成成功。
4. 不在本阶段改变 key 名、清除旧 key、合并群与个人历史，或对既有消息做破坏性批量转换。

### 3.4.1 数据隔离契约（聊天背景 / 封面 / 名片）

以下键按作用域独立保存，任何页面不得跨作用域覆盖：

- 聊天背景（ChatBeauty）：全局配置 beauty_chat_global_v1，单聊配置 beauty_chat_<roleId>；图片资产使用 beauty_chat_bg_global / beauty_chat_bg_role_<roleId>，配置只存 idb-image: 引用。渲染优先级固定为：单聊美化背景 > 旧单聊键 chat_bg_<roleId>（IDB wallpapers + localStorage 兜底） > 全局美化背景。删除单聊覆盖后必须重新继承全局设置，且不得删除全局图片资产。
- 聊天列表封面：chat_list_cover_v1；我的主页封面：my_home_cover_v1。两者各自一次性从旧共享字段 myProfile.cover 迁移，迁移或显式保存后必须写入对应 *_migrated_v1 标记，后续编辑 myProfile.cover 不得覆盖任何一套独立封面。
- 聊天名片：不设独立存储键，快照保存在 chat_history_<conversationId> 的 msg.card（id/name/avatar）中；不同会话的历史互不可见，渲染只读取消息内快照，不实时回读其他页面的 profile 数据。

回归测试：tests/chat-data-isolation.test.mjs（行为级 node:vm）与 tests/chat-data-isolation-browser.mjs（真实浏览器读写）。

### 3.5 AI 请求与错误语义

1. 主聊天流式请求通过 PhoneStream.chat。其约定是返回包含 ok、fullText、error 的结果，并将 HTTP、网络、超时和流内错误作为结果描述；已接收的部分文本需要保留。
2. PhoneAPI 用于非流式/JSON 任务。它与 PhoneStream 的调用语义不同，不应为了“统一”而把所有请求硬塞进同一种接口。
3. 当前一些记忆总结、短行程消息生成等场景仍有独立 fetch。未来统一请求入口前，需要按流式聊天、非流式结构化任务、记忆总结与线下剧情分别登记参数、超时、计费日志和失败处理。
4. API 配置目前由 api_profiles_v1 / api_active_profile 与 api_settings 镜像共同维持兼容。聊天重构不得重置 API 配置，也不得把密钥写入日志或新增调试输出。
5. API 失败不应删除用户已发送的消息，也不应丢弃已收到的部分 AI 回复；错误提示与日志记录按现有可见行为保留。

### 3.6 记忆

1. 长期记忆继续按角色 ID 隔离，不将不同角色的记忆合并。
2. 现有记忆包含分类、重要度、状态、创建/强化时间、强化次数和来源等字段；fixed、confirmed、pending 等状态含义不得因拆文件丢失。
3. AI 回复中的 [记住:内容] 标记会被剥离出可见回复并交给记忆逻辑处理；标记不可作为普通气泡意外显示。
4. 现有权重、半衰期、条目数量上限、上下文字符预算、总结开关和总结进度都属于行为契约。第一轮拆分不调整算法参数或触发条件。
5. MemoryRecall 与详情页内部的记忆/总结实现职责并不完全相同；不能假定它们已经是同一套记忆服务，也不能直接用 phone_context.js 替换聊天详情页当前的人设/世界书/记忆上下文。

### 3.6.1 群聊止血契约（批1）

1. 群聊自动接话硬上限 3 轮（`GroupChatPolicy.MAX_GROUP_AUTO_ROUNDS` / `resolveGroupAutoRounds`）。@提及可以超出设置页的自动接话轮数，但不得突破硬上限；入口与调度两处都校验深度，超限停止并提示用户。
2. 群聊发送锁在 `sendMsg` 入口同步取得，覆盖异步准备期；自动接话链以 owner token 重入，轮间暂停时用户新消息可接管并取消排队接话。并发发送、重复生成、手动继续不得与进行中的群回合并发启动。
3. 群回合收尾写入走三方合并（基线快照 / 本轮修改与追加 / 最新存储）：流式期间其他标签页或页面写入的消息必须保留，本轮回复与投票、失败标记等原地修改一并落库；双方改同一条消息时失败关闭并保留未保存提示，禁止静默覆盖。通用存储层 API 语义不变。
4. 群聊空回复（空、仅推理、仅无产物标记）按错误处理：错误气泡可见，原用户消息标记可重试；自动接话中的 `[群聊结束]` 与带卡片/副作用的标记回复除外。产物判定按实际生效计，不按标记出现计：延迟副作用以回合屏障实际排队增量为准（畸形标记、永不排队的关系变化标记不算，残留畸形群标记须剥离不得当可见正文），转账决策以实际匹配到的待收卡数（snapshots）为准，群聊中被门控的亲属卡标记不算产物；`[群聊结束]` 停链信号排队但不计产物。产物型（无可见正文）回合停止接话链且仍有 pending @成员时须提示，不得静默停链。

### 3.7 扩展模块的当前接口

chat-extras.js 当前依赖详情页中的 loadMessages、saveMessages、appendMessageToDOM、sendMsg、showToast、currentCharacter 和 chatMessages。它还会直接读写部分 localStorage，并处理互动面板、静默指令、图片/语音消息、通话结果及转账等功能。

在聊天服务接口完成前，这些全局函数视为兼容入口：保持现有名字和大致行为，不可只移动或重命名函数而不迁移调用点。后续由稳定的 ChatBridge/ChatService 门面逐步承接，然后让扩展模块一类一类改接。

## 4. 目标职责边界（尚未实施）

渐进式目标，而非一次性重写：

1. **Chat UI**：DOM 渲染、输入控件、滚动、消息动作面板与可见提示。
2. **Chat Controller / Service**：发送流程、并发锁、重生成、群聊流程、状态协调。
3. **Message Policy**：消息标准化、可见性规则、回复清洗、特殊标记解析与动作消息生成。
4. **Context Builder**：统一主聊天的上下文组装策略；保留近期历史、角色/群聊差异、世界书、记忆检索、token/字符预算及过滤顺序。
5. **Chat Repository**：为 PhoneStorage 提供聊天域门面，接管读取、追加、更新、删除和保存结果；短期内仍兼容旧 key 与旧消息格式。
6. **AI Gateway**：根据任务类型适配 PhoneStream 或 PhoneAPI，明确区分流式与非流式任务。
7. **Memory Service**：逐步协调记忆读取、强化、检索、注入与总结，但不在首次抽离中改变记忆策略。
8. **外部适配器**：为聊天扩展、搜索、线下模式、通话、钱包和论坛分享提供明确的调用边界。

已将可见性/搜索规则、推理文本清理、记忆标记提取、旁白与气泡解析、保护式回复清洗、历史映射、历史条数选择、召回参数、用户动态记忆角色筛选，以及长期记忆注入文案分层抽离为共享纯函数。`ChatSendPolicy` 负责发送参数与前置判断；`ChatContextPolicy` 负责上下文相关的纯数据决策。新模块不操作 DOM、存储或网络请求，页面保留旧逻辑兜底。`buildWeightedMemoryInjectionText` 只负责按既有规则组织 fixed、confirmed、pending 与清晰/模糊记忆文案；记忆权重计算、半衰期、存储读写、`MemoryRecall` 搜索算法、systemPrompt 构建、世界书注入、API 参数、并发锁主体及消息落库顺序仍保持原位置。无角色 ID 的旧版动态记忆仍是兼容性全局条目。下一步优先在真实页面验收召回排除区间、实际注入输出和不同角色的数据隔离。

## 5. 跨页面读写者登记

迁移聊天历史前至少需逐项复核这些调用方：

- 聊天列表与详情：chat/chat/chat.html、chat/chat/chat-detail.html
- 搜索与设置：chat/chat/chat-search.html、chat/chat/chat-settings.html
- 扩展互动：chat/chat/js/chat-extras.js
- 线下叙事与行程：chat/date/date.html、chat/date/journey.html
- 通话：chat/call/call.html、chat/call/call-ui.html
- 钱包互动：wallet/shop.html、wallet/takeout.html、wallet/family-cards.html
- 论坛分享：forum/forum-detail.html
- 角色匹配/游戏等入口：chat/shake/shake.html、games/cooking.js、games/games.html
- 记忆空间：worldbook/memory/memory.html、shared/js/phone/memory_space_v2.js

该清单以当前静态搜索确认到的入口为准，并非声称所有页面以相同方式写入聊天历史。

## 6. 重构前必须建立的回归基线

在开始移动代码之前，需要在浏览器/手机中至少核验：

1. 私聊文本发送、连续发送与重复点击保护。
2. 流式回复正常完成、空回复、HTTP 失败、断网/超时与部分回复保留。
3. 重新生成、指定消息重生成、编辑/删除/复制/转发、按 mid 定位。
4. 群聊成员选择、成员禁言/活跃时段、自动接话轮数、群私聊卡片和群互动。
5. 图片/贴纸、虚拟图片、心声、通话卡、红包/转账、亲属卡等扩展消息。
6. 静默指令不作为普通气泡显示，但依然按原逻辑进入适当的 AI 上下文。
7. mode=date 消息只在赴约叙事中显示；线上列表/详情/搜索仍保持现有过滤和索引一致性。
8. 记忆标记剥离、记忆去重/强化、固定与待确认状态、历史检索、总结确认/失败/进度记录。
9. 多角色间聊天与记忆不串数据；群 ID 与个人角色 ID 不互相覆盖。
10. 钱包、通话、论坛分享及线下模式写入的消息能在相关会话中按现有规则显示。
11. API 多配置切换后，主聊天、总结和线下模式仍读取正确的当前配置。
12. 本地存储写满/写入失败时，页面给出合理提示，且不误报保存成功。
13. 页面刷新、返回、重新进入后，历史消息与会话状态不丢失。
14. 在至少一个桌面浏览器和一台手机浏览器/PWA 上完成关键路径验证。

当前 package.json 的 lint 脚本只是打印“Lint passed”，并不构成真实静态检查或测试。每个阶段需记录实际运行过哪些命令、手测了哪些路径，不能用该输出代替端到端验收。

## 7. 后续迁移顺序与验收标准

### 第 1 批：纯逻辑抽离
- 只抽离消息清洗、可见性判断、特殊标记解析等没有 DOM 副作用的逻辑。
- 输入输出不变；先加兼容测试样例，再让页面调用新模块。
- 验收：已有消息渲染结果与标记处理一致；不改变数据内容、API 请求次数与上下文行为。

### 第 2 批：建立聊天门面
- 建立稳定 ChatBridge/ChatService 入口，为现有 loadMessages/saveMessages/sendMsg 等接口保留兼容包装。
- 扩展模块先改接门面，暂不要求所有跨页面调用方一次迁完。
- 验收：加号互动、静默指令、重生成和消息操作正常；既有全局入口没有提前消失。

### 第 3 批：迁移跨页面写入者
- 每次只迁移一类调用方（先低风险入口，再钱包/通话/线下模式等）。
- 所有写入走统一门面，保留原始读旧数据的能力。
- 验收：各入口写入内容与原先相同，消息显示规则不变，不出现重复或串角色。

### 第 4 批：上下文与请求路径收敛
- 把主聊天上下文组装从页面协调代码中逐步独立出来；先复用现有规则，不改变提示词顺序或长度预算。
- 再按任务类型统一请求配置、日志和错误处理。
- 验收：同等输入下请求消息结构、流式显示、记忆注入及失败语义保持一致。

### 第 5 批：记忆服务边界
- 协调详情页权重记忆与 MemoryRecall 的职责，避免出现双写/双算法，但先盘清两者真实调用链。
- 验收：条目数、状态、权重排序、强化次数、总结进度与旧数据一致。

## 8. 本阶段明确不做的事情

- 不删除旧页面或聊天功能。
- 不修改消息字段、角色 ID、群 ID、存储 key 或 URL 参数。
- 不调整记忆算法、上下文预算、总结触发频率和模型参数。
- 不在同一批次重构 UI、请求层和存储层。
- 不把“文件变少/目录变整齐”当成唯一成功标准；成功标准是边界清楚、行为不变、可验证并可回退。

## 9. 本次状态

本契约依据当前源码持续维护。`sendMsg` 现通过 `ChatContextPolicy` 处理历史映射、角色历史条数优先级、最近历史切片、本地历史召回参数、用户动态记忆角色筛选和长期记忆注入文案分层；显式带角色 ID 的条目按角色注入，无角色 ID 的旧版条目保留全局兼容。PWA Service Worker 已递增到 `phone-app-pwa-v123`，并预缓存上下文策略 v5。2026-10-29 的 GitHub Actions [回归运行记录](https://github.com/Bella0960/MAOMAO/actions/runs/40879318959) 已在 Node.js 22 执行 `npm run test:chat:contract`，25/25 项通过。自动测试覆盖纯逻辑与静态源码契约，但不等于浏览器/PWA 端到端验证；手机端仍需实测历史召回排除范围、固定/待确认记忆注入和不同角色隔离。

## 10. 2026-11-20 AI 模型输出格式契约（CHAT-PARSER-001）

- 新增无副作用 shared/js/phone/ai-response-parser.js，公共函数 AIResponseParser.parseJSON(raw, validator?)、chatText(raw)、replyOptions(raw, styles)。
- 严格业务 JSON：按完整 JSON、Markdown 围栏 JSON 和成对括号候选顺序解析，返回 ok/data/raw 或失败结果；无效自然语言不能冒充帖子、转账、角色记录或番外剧场数据。
- 聊天自然语言：chatText 只解包完整、成功且明确包含聊天字段的 JSON 回复。普通自然语言、Markdown、旁白、记忆标记、不完整流和历史消息原文不得被强制清洗；本层不负责分气泡、角色身份审核或持久化。
- 面对面候选回复：replyOptions 兼容单对象、options/replies/choices 数组、Markdown 混合 JSON 和纯文本兜底；该宽松文本兜底不施加于严格业务 JSON。
- 主聊天 chat/chat/chat-detail.html 的私聊、群聊、多气泡和 regenerate 共用 sendMsg，在成功流完成后、身份验证及动作标记处理前做解析；流失败仍保留原有错误语义。
- 线下 chat/date/date.html 共用候选解析、成功剧情格式解包；chat/date/journey.html 共用严格 JSON 提取且仍要求 4 条有效消息。
- PhoneAPI.completeJSON 在模块已加载时委托严格解析；其他页面与主动联系动态依赖按需加载同一模块。原 ID、角色协议、世界书、存储键和旧消息格式不变。
- 验收：tests/ai-response-parser.test.mjs、tests/date-reply-options-parser.test.mjs、npm run test:chat:contract，以及原 QA 完整 Node/Vite/Chromium 发布门禁；Android/iOS 真机另行验收。
