# MAOMAO Execution Log

## 2026-12-04 · R79 / #614 · QA gate 3 compatibility repair

- 原候选 92ce99ec5cffba684ebe926591ea3a1cfbed98b3 / QA run 47168353825 在 worker-page-auth-runtime.test.mjs:155 停止。旧夹具未模拟新版保护脚本的 /pwa-release.json；本轮只改测试夹具、精确断言及已有账号专项 CI，不改 Worker、身份、存储或发布入口。
- 保留 304 防护、HTML 200、账号 meta、private no-store、四种条件/范围请求头清除；校验 HTML 与 manifest 各一次、顺序、版本 token，构建 HTML 使用自身 token 不额外取 manifest。
- 既有 Account Identity Workerd 添加仅 #614 运行的无部署凭据预检，真实复现旧断言、复测新断言并依现行标准 51 门禁逐项执行，包含条件 moments 测试；汇总失败并阻断。此记录仅说明提交内容，CI 结果待精确新 head 回读。普通窗口本地 Git DNS 失败，未冒称本地通过。保留旧归档、禁止本窗口发布或作废候选。


## 2026-12-03 · GOV-006 / B03-03-R61 桌面真实操作验收冲刺（#606 B 轨）

- 基线：#606 head `289d3c4b4b2c4ef2019e750f34f263277f57e81b`（开工时与派工一致，树干净）。本轮**产品代码零改动**，仅新增 `scripts/local-desktop-server.mjs`（R61 桌面验收基础设施，可复现）。
- 桌面真实点击验收（TRAE CN 桌面环境，桌面 Edge 1280x680，合成数据 + 本地 Worker 模拟器 mock，全程无真实付费模型调用）：17 项入口/页面完成 9 项证据采集（页面+按钮、浏览器+视口、点击前状态、触发出口、请求次数+关键字段、正向恰好预期、负向零发包或 N/A、页面最终状态与落库、失败证据）。约 24 次真实模型请求全部留痕于本地请求日志。
- 已验收入口：cafe askPartnerOpinion/askPlan；rituals inviteRoleReply；shake generateMatch（点击 mockup 触发）；wallet maybeAutoPeek（含 0 条账单零发包负向）；npc-friends runDiscovery（create 契约默认拒绝验证）；settings testConnection；image-generation 双段生图链路；footprint refreshToday（含结构校验拒绝写入负向 + 补齐后正向，先失败后通过）；envelope 请 TA 来信/请 TA 回信（含 direction 条件渲染验证）；library generateParagraphComment；luck-room requestRoleStart+askRole（角色代抽双请求）；games roleLine；games generateDetectiveCase（先失败后通过，案件落库 0/7→0/8）；chat-detail PhoneStream.chat 主链路（stream=true，{{char}} 身份锁定契约）；chat-settings actionMemory 记忆总结；chat-detail /photo（外貌缺失守卫零发包负向）。
- 未完成桌面点击（轮次预算所限，均已有 R60 Chromium 矩阵宿主页请求级覆盖）：moments 三入口、forum refreshFeed/aiReply、post-create @提及、diary 三入口、memory runSummary/doMerge、characters btnSaveRole/AI 草稿、novel 各 AI 按钮、cooking requestReaction、interrogation showAnswer、date requestReply/replyOptions、journey 自动、live callHostAI、index chat-notifier 自动、chat-detail 番外/翻译/总结弹窗入口。已如实标注，不冒充完成。
- 发现并登记的代码疑点（未改动，待后续修复）：`games/games.html` L1069 markdown 围栏清理正则疑似缺 `\s`（`/^```(?:json)?s*/i`），影响带代码围栏的模型输出清理，不影响纯 JSON。
- 验收基础设施要点（写入脚本注释）：fixture seed 必须在 mao-account-scope.js 代理安装后写逻辑键（手写前缀会被二次加前缀）；JSON 契约请求返回字段超集合法 JSON，文本请求返回纯文本；`/v1/images/generations` 返回 1x1 PNG b64。
- 回归：`tests/model-caller-inventory.test.mjs` fail 0、`tests/context-consumer-contract.test.mjs` fail 0（worktree head 本地复跑）；R60 四项检查与全部既有 step 未改动。远端 CI 以精确 head 核验，见总控回帖。

## 2026-11-29 · GOV-006 / CHAT-CORE-QA-RECONCILIATION-001

- 基线是在线 QA #101 源码 `4ab37c82b6e3ef7d1f002fbf9c8ad163637a6d2a`。QA 历史含 `b7422238`、`8455cc02`、`4ab37c82`。对比 #562 的已审 SHA 范围 `5512689cb842d38441a96e23beeb3f8a5d2622b8..d5777bb6310d1fc6915a0629ebec6e4e7d761ba7`。以 QA 分支为 PR 基线，原有 QA 历史不进入 PR 差异。产品文件均属于原 #562 路径，另外仅更新四个受影响的 QA 测试夹具和原执行日志。
- 保留 QA 的角色专属记忆、群私聊脱敏与角色世界书、账户作用域、图片引用保护、钱包台账、行程作废与阶段防重、账号私有导航，以及 QA 的教程与缓存发布标记。无用户数据迁移。
- 引入单一原子写入器的跨 Chromium 页面可见确认、旧 v2 历史的锁内初始化、稳定 ID 批量重试去重、单聊 SSE 中断检查点及重载恢复；接入图片批次、表情、卡片、转发、通话、回复和群投票等已有入口。写入不确定时保留媒体引用并明确提示。Service Worker 保留 QA 导航边界，条件和范围静态请求直达网络，206 不进入共享缓存。

| # | 原冲突路径 | 处理与边界 |
| --- | --- | --- |
| 1 | `chat/chat/chat-detail.html` | 在 QA 页面保留角色、群组和回复门禁，移植写入锁与单聊检查点。群聊不通过半截检查点绕过质量检查。QA 特有的同步修复调用仍按原契约运行。 |
| 2 | `chat/chat/js/chat-extras.js` | 扩展消息、图片批次、钱包卡片和通话结果接入原子保存，保留 QA 账本和媒体确认，写入不确定时不清理仍可能使用的文件。 |
| 3 | `chat/date/journey.html` | 保留已存在的阶段锁、最新角色来源和旧行程作废，更新原子脚本引用。 |
| 4 | `docs/engineering/EXECUTION_LOG.md` | 保留 QA 历史并记录本轮核对。 |
| 5 | `package.json` | 保留 QA 完整脚本集，增加原 PR 的多页面 Chromium 命令。 |
| 6 | `shared/js/chat-notifier.js` | 保留已部署的原子通知与角色资料读取，两个懒加载入口更新为同一脚本版本。 |
| 7 | `shared/js/phone/chat-context-policy.js` | 保留 QA 明确的角色归属和无角色旧记忆拒绝规则，避免向其他角色发送无归属旧记忆。与 #562 的旧全局回退存在产品语义差异，待负责人确认。 |
| 8 | `shared/js/phone/chat-history-atomic.js` | QA blob 与 #562 后续原子提交的父版本一致。在同一模块引入锁内初始化、跨页可见确认、写入错误恢复及批内去重。 |
| 9 | `shared/js/phone/memory_recall.js` | QA 已有群公开召回过滤，包括角色私有消息；复用并保留其标签映射。 |
| 10 | `shared/js/phone/phone_storage.js` | QA 已有权威主记录、损坏保护和旧 v2 读取，保留既有 API 和压缩门禁。原子转发从旧 v2 启动时保留源备份。 |
| 11 | `sw.js` | 叠加条件与 Range 透传、206 拒缓存及脚本版本同步，保留 QA 私有导航、登录回退和构建身份规则。 |
| 12 | `tests/chat-call-experience.test.mjs` | 等待实际异步保存并验证失败不渲染、历史不变。 |
| 13 | `tests/chat-data-isolation.test.mjs` | 保留角色和行程断言，初始化夹具取锁后的主记录版本。 |
| 14 | `tests/chat-heart-policy.test.mjs` | QA 缺少该测试及其 `chat-heart-policy.js` 模块。#562 此路径的增量是缓存版本与挂载断言，模块属于 PR 基线。未导入未审批模块，完整心声契约仍待协调。 |
| 15 | `tests/chat-history-atomic.test.mjs` | 保留 QA 帐号锁断言，叠加锁内初始化、损坏数据与同 ID 回归。 |
| 16 | `tests/chat-image-vision.test.mjs` | 绑定新原子转发入口，继续验证媒体先关联、确定失败回收及不确定保留。 |
| 17 | `tests/chat-legacy-memory-prompt.test.mjs` | 保留 QA 的角色归属、群聊拒绝旧全局缓存和最终 system prompt 注入断言。 |
| 18 | `tests/chat-phone-storage-primary-guard.test.mjs` | 复用 QA 的主记录防破坏与写后读回测试；额外转发覆盖来自原子层及既有腐坏、故障夹具。未声称 #562 所有 PhoneStorage 测试逐条等价。 |
| 19 | `tests/chat-regression-contract.test.mjs` | 保留既有产品契约，更新异步保存、媒体、通话、钱包与群组入口断言。 |
| 20 | `tests/default-desktop-layout.test.mjs` | 保留 QA 当前桌面契约，未回退到 #562 的历史 PWA 版本。 |
| 21 | `tests/font-runtime-performance.test.mjs` | 保留 QA 的字体运行时与当前产物版本契约。 |
| 22 | `tests/forum-chat-blockers.test.mjs` | 原 AI 错误提示行为测试改用异步追加夹具，失败与回退断言保留。 |
| 23 | `tests/forum-seed-comments.test.mjs` | 保留 QA 的种子数据与用户编辑保护。 |
| 24 | `tests/forum-world-events.test.mjs` | 保留 QA 已部署事件契约及新版脚本路径。 |
| 25 | `tests/icon-presets-contract.test.mjs` | 保留 QA 的图标与构建产物规则。 |
| 26 | `tests/pwa-navigation-cache.test.mjs` | 保留 QA 账户导航和离线边界；使用构建产物验证。 |
| 27 | `tests/sw-navigation-cache-lifecycle.test.mjs` | 保留 QA 登录页缓存写入生命周期，增加条件、Range、206、no-store 行为断言。 |
| 28 | `tests/tutorial-page-contract.test.mjs` | 保留 QA 教程覆盖和导航断言，避免覆盖较新的教程内容。 |

- 原 PR 另外新增的 `tests/chat-atomic-multipage.browser.mjs` 与现有工作流接通。QA 的发邀请、角色资料、群回执与同步修复分支保留现有行为。用于原子辅助层加载的版本号、受影响的图像转发／主记录／行程／主发送锁夹具随接入调整。
- 候选只读预演使用 #566 精确 head `a88d1bf339aeab8c92e98ee0bb9281f3346e3c6c`。新工作以独立草稿提交，原 #562、#566 及证明未被替换。实际队列需负责人确认心声和旧记忆边界、审阅替代 head、处理旧任务登记并审批。未更新共享候选、main 或线上 QA。


- 性能浏览器门禁此前沿用允许私有 HTML 离线缓存的旧夹具。本轮采用 #566 已验证的同一测试文件，要求允许缓存的资源完整命中、共享缓存无私有 HTML、离线聊天返回 503，并保留性能阈值。两项合批时这个测试文件是同内容变更。

## 2026-11-25｜APP-DIARY-001｜个人备注与自然生活日记

- **负责人确认范围：** 保持原首页写作入口与对应人物可阅读备注，其他人物/记录类型不得串读。不增产品入口，不改变已确认布局。继续反向检查，发现重复记录 ID 和数组/对象型作者可导致身份不明确；已统一严格 ID 检查，重复记录禁止 AI 读取、共享备注、保存备注或进入创作历史；无效角色 ID、未确认作者及损坏的记忆主档均拒绝请求。空白 persona/tone 不再遮盖有效旧 prompt/speechStyle，保留已保存资料。补充 Node 用例；实际内联语法、重复记录拒绝、畸形作者拒绝、损坏记忆零请求、旧人设/语气回读、对应人物读取、跨人物与跨类型隔离、重复读取九项隔离执行通过。完整 Node/Vite/Chromium 与真实模型体验仍未确认，不将上一轮候选回执当作新版本验收结果。


- **真机反馈修正（负责人 11:42）：** 撤回未经要求的写作入口迁移。首页左下角笔恢复直接打开原编辑器，原记录类型选择日记/备忘录；日记空间删除本人写日记、写备忘录两项，仅保留人物记录新增入口与原管理项。备注的新保存语义：角色本人日记按稳定 author ID 仅共享给该角色；用户日记仅随明确邀请的手动留言共享；旧版标记私密的备注不自动发送，重新保存确认共享。未知/已删除作者不外发。人物日记写作只读本人最近五条明确共享备注（独立参考，不将备忘录/其他角色/旧留言混入）。详情折叠菜单提供显式「请人物阅读备注」，确认后才发一次 API；角色回复独立保存在备注 readReceipt 内，不允许其他角色给角色日记留言；回包核对账号、身份、人设、正文、备注版本，保存失败回滚；同一版本重复读取零请求。备份保持新共享标记和合法回执，不变更原记录类型/存储 key。实际内联语法及隔离执行：原写作入口、同名角色备注范围、记录类型隔离、旧隐私、显式阅读回执、重复请求拦截、异步编辑废弃旧回复均通过；新增 Node 和真实浏览器测试，待固定 QA 门禁验证；未调用用户真实 API。


- 反向故障审查：修正阅读翻页绕过当前筛选（备忘录串入日记）、翻页未加载下一篇照片、异常作者字段导入后误认用户、已删除记录编辑时误建新记录、角色记录被改换类型、冷却标记写失败后重新自动付费、保存成功后渲染抛错误报未保存等路径。生成锁内重新确认日期，固定请求日期入库；人物失效明确提示。新用例覆盖畸形作者、列表范围、冷却键缺失但已存记录拦截、渲染异常仍正确返回已保存；实际内联语法和上述四类隔离执行通过。旧版候选 bca73dd0 的 verify-only Run #45538419929 不能作为本轮候选验收证明。未启动新部署；待本次 verify 结束后用当前固定入口验收最新候选，不盲目重复执行。


- 负责人确认「日记空间 → 人物记录 → 屏幕中央白色圆角卡片 → 人物名称与记录类型下拉选择 → 生成」方案。两个下拉列表隐藏滚动条；选择阶段不调用 API；生成时关闭弹窗返回对应日记/备忘列表显示真实请求状态，成功保存后显示实际记录，失败明确提示、不插入伪记录。首页未新增固定按钮，原写作快捷键打开收起菜单；另有本人写日记/写备忘入口。角色生成和自动写作共用同一安全函数，明确传入角色 ID 和记录类型，手动确认不依赖原自动写作开关，不更改聊天联系人；同一角色写作共用跨页面请求锁，不自动重试。备忘录仅取该角色新版备忘录历史，日记仅取新版日记历史；其他角色、备注、留言不作为写作历史。新增 Node 与三档 Chromium 测试源码。实际内联 JS 和隔离执行通过（指定同名人物的备忘录、记录类型、历史隔离、无效人物零请求、手动/自动竞争锁）；完整真实浏览器仍未验证，手机样式及真实模型生成质量待验收。前一轮 Run #45536920481 已失败（sanitized browser timeout phase=397），未部署。新候选只验收，不自动发布。


- **负责人要求先深审、暂缓新发布。** 追加失效/重复角色 ID 拒绝、无明确当前角色时不从多人列表随意选取；API 发出前及回包后重查当前账号、归档版本、日记正文与人设/绑定世界书/记忆快照，避免角色身份或记录类型漂移。角色历史创作上下文只取新写作契约 diaryWritingVersion=2 的同角色日记，旧模板正文保留但不作为新写作素材。旧数据结构不迁移。
- 新增浏览器 Web Locks 同角色同操作锁，覆盖生成和保存；不支持锁时拒绝付费请求，不静默降级。旧页面尚未刷新时不能保证服从新锁；本次未验证实际 iOS/Android 浏览器锁兼容。归档快照不一致拒绝写入，提示刷新，避免已检测到的旧页覆盖；不是跨全部旧版本的数据库事务。备份导入先暂存，首次文字写失败时完整回滚，照片只处理本批新增条目。
- 实际内联语法及隔离执行验证通过：旧模板排除、人设改变后回包丢弃、备注隔离、导入写入失败回滚、共享模拟锁的两页面只发一次且保存一篇。补充 Node 用例；全套 Node/Vite/Chromium 和真实模型语气仍未运行/未确认。本次不提交新 release，前一轮不可变 QA release 已启动，不能将其回执当成本轮深审结果。


- 基于已发布、通过 origin-check 的 `0bb4a757562c3f143f6ab6efade48f09c9ef204b`（公共 Run #45534440760）。阅读器及其他应用不变。
- 阅读菜单收藏改为纯文字；日记独立“我的备注”区域与折叠入口，允许添加/编辑/清空一条最多 2000 字的备注；沿用日记记录和备份，新增可选 personalRemark 字段，不建新 key。备注不进入正文、角色留言、备忘录、日记写作上下文或 AI 请求，不改变作者；失败回滚。已有备注/留言时禁止记录类型转换，延迟留言重查作者、角色、账号、记录类型。备忘录保留原有独立批注行为。
- 替换固定 200–400 字作文式生成要求；按真实角色档案、语气、绑定世界书、确认记忆及同一角色最近三篇日记正文摘录创作设定世界里的日常，不强加晨午晚流程、总结、咖啡/工作等生活假设。此前日记保留原样；不读取其他角色日记、用户日记、备注或留言作为历史素材；旧最低保存长度、重复请求保护及身份检查不变。
- 已同步核查关联旧测试/保存/备份和阅读菜单；实际内联 JS 语法、共享人设适配和写作函数、备注写入/配额回滚/记录类型隔离、生成及手动留言请求隐私的隔离验证通过。新增 Node 契约、三档 Chromium 备注保存/刷新测试源码；待真实公共 QA。模型实际生成风格仍需用户使用当前配置验收，不声称已保证每篇自然。备注私有仅指应用内不作为 AI 输入；正常备份包含其内容。
- 不覆盖生产，不重开旧阅读分支。新候选独立验收，完成前不得宣称发布。

## 2026-11-25｜APP-DIARY-001｜日记作者及角色留言权限隔离

- Run #45533043075 在 gate 49/51 Node 回归 tests/diary-storage-trust.test.mjs:257 失败。实际成功用例模拟响应仅 19 字，触发既有产品 20 字最低保存限制；修正成功 fixture 并等待真实 Promise，增加 19 字拒绝保存且不写冷却的反向测试。实际生成函数 19 字拒绝、合法长文本入库的隔离验证均通过；未修改产品代码或放宽门禁。待固定 QA 重新验收。

- 自动写日记增加同一页面 in-flight 防重入；实际函数隔离模拟两次触发仅 1 次 API 请求、1 条保存，新增回归测试。旧页面未刷新或多标签间的旧代码并行不在本次验证范围。确认固定 QA workflow 对发布共享串行组且 cancel-in-progress=false，push 请求按触发 SHA 读取不可变 JSON，允许在无其他排队请求时登记下一候选。

- 人设补强：已确认角色编辑器保存 canonical `persona` 与 `tone`，旧日记仅取其他字段且截断 2400 字。新增日记专用只读上下文适配，读取完整 persona/tone，复用现有世界书绑定和上下文激活策略，按角色 ID 读取该角色确认记忆；缺失人设不自动发付费写作请求，超限/绑定损坏不发送；留言保留空白档案的保守兼容模式。日记不套用聊天格式协议，避免污染输出格式。身份漂移结果不保存。实际共享模块+4000 字人设函数验证通过，涵盖表达方式、已绑定世界书、确认记忆、禁用绑定及空白人设；更新旧 Node harness 和双同名角色移动浏览器最终请求断言。上一候选 c5d83812 的验收单独运行，不覆盖它的不可变请求；新增人设候选待其结束后再走固定通道。

- 基线：已发布且完成 owner-origin 校验的 QA 源码 `e9d50446abc31797b3f39a8ae0914d15d58115f3`（Run #45530273752）。
- 根因：自动偷看候选未过滤作者，手动留言也无作者校验，备份导入丢失 author/authorName/charWritten；选择角色用列表下标可能串角色。
- 修复：统一 diaryAuthorKind 兼容旧用户记录与 d_char_ 角色记录；仅用户日记允许自动/手动角色留言，入 API 前拒绝角色及身份不明日记，回包重查作者、真实角色 ID 和账号作用域。用户新记录明确 author=me；角色生成原作者标记保留。备份导入保留作者字段，历史错误留言保留并标为旧版历史留言，不删除用户数据；不改存储键、照片库、阅读器或其他模块。
- 测试：同步更新旧 diary-storage-trust harness，新增角色/同名 ID、作者、旧备份、延迟账号/角色切换回归，以及 375/390/430px Chromium 测试（合成 API，无真实付费）。已执行内联 JS 语法和实际自动/手动留言函数隔离模拟，确认角色日记 0 请求、用户日记正常留言；完整 Node/Vite/Chromium 待公共 QA。
- 待验收：精确候选、保护既有已发布阅读功能、仅 QA 发布；正式生产与现存日记不变。

## 2026-11-25｜READING-COMMENT-UI-002｜最近阅读、全部书籍管理、沉浸顶栏

- 公共 Run #45529363385：第 47/51 门禁阅读 Chromium 测试超时（375px，phase 377）；未部署。具体操作点日志未公开。针对原生滚动吞掉合成 click 的情况增加独立静止 touchend 恢复，排除长按和交互控件，测试等待弹层退场、同一 CDP 会话滑动和点击；实际事件处理函数的隔离模拟通过，新增 Node 回归，真实浏览器仍待复验。


- 基线：已成功发布且通过 owner-origin 校验的 QA 源码 `ee6fb2f1ebba37a546dc036a39407d7522bf3017`（公共 Run #45527610467）。
- 用户确认：上下滚动和平滑翻页的滑动手势隐藏顶栏，点击正文恢复；最近阅读按时间排序（最多三本），默认/导入书籍皆可访问详情目录。书架仍直接进入正文，长按可选书籍详情。
- 内置书籍的换封面/移除使用现有 books IDB 的账号限定覆盖记录，原始内置内容和既有段评保留；导入书籍沿用已有保存/删除保护，不扩大旧 fallback 数据迁移。旧阅读进度兼容，无新增数据库/存储键。
- 同步更新旧推荐排序和固定顶栏断言，增补真 Chromium 触屏手势、详情、默认书籍封面/移除及刷新、最近排序与账号隔离测试。已在隔离 V8 执行 JS 解析、实际排序和内置覆盖函数验证；本候选未执行真实 Node/Vite/Chromium，不宣称通过。下一步：固定公共 QA 通道，精确候选、既有线上基线验证、完整相关安全验收；仅 QA 发布，正式生产不变。

## 2026-11-23｜API-UI-002｜API 设置页黑白灰编辑式重构

- **独立分支：** `API-UI-002/editorial-settings-20261123`，起点 v120 QA 源码 `74433602f3be43a18e962e76dda437008c180ae5`；未修改 v120 发布候选、`main` 或任何现有 Cloudflare Worker。
- **UI 改动：** API 专用顶部标题、横向方案胶囊和单行快捷预设；新建/删除位于紧凑标题行；JSON 导入/导出保持可见；服务商与配置名称双栏；撤掉表单整体大灰卡片，字段统一尺寸；图片生成与高级参数改为默认折叠；测试连接/保存按钮常驻面板底部，避免长表单操作困难；模型选择弹层继承同一黑白灰排版。
- **保护范围：** API 参数及导入导出工具 JS 均未修改，29 个原控件 ID 完整且唯一，Key 显隐改为真正 button；未更改 localStorage Key、网络请求、数据迁移或其他页面视觉；新 CSS 只作用在 API 面板及其专有模型弹层。
- **文件：** `settings/settings.html`、`settings/css/api-editorial.css`（新增）、`tests/api-settings-editorial.test.mjs`（新增）、`tests/api-settings-editorial-browser.mjs`（新增）。
- **已核查：** GitHub 当前源码 HTML 标签闭合、29 个控件 ID 唯一、CSS 括号闭合、模型/URL/迁移相关 JS 均未改变；GitHub compare 仅有上述 4 路径，与 QA 起点没有其他差异。这些是静态/结构检查，不是 Node、Vite 或真实 Chromium 成功报告。
- **后续验收：** 在隔离验证通道真实执行 `node --test tests/api-settings-editorial.test.mjs tests/api-config-tools.test.mjs`、`npm run build` 和 `node tests/api-settings-editorial-browser.mjs`，并复用 v120 API 功能测试（JSON 导入/导出、URL 修复、模型拉取和超时）；通过后再提出 QA 整合、手机实际视觉验收。未经实测及用户确认不合并到正在发布的 v120 或生产环境。


## 2026-11-21｜THEME-STUDIO-002｜手机版精细主题工作台与图片素材

- **起点与独立范围：** 原唯一 QA `f4c7c4488384a03f4030c66c60453d1b5f3ea78f`，单独分支 `THEME-STUDIO-002/mobile-editor-images-preview-20261121`，只调整工作台与仅在聊天列表/详情生效的可选样式。群聊折叠、聊天消息、人设、记忆、账号和正式 Worker 未修改。
- **预览按原生页面重建：** 封面、Chat 标题、头像拱桥、用户标识、音乐舱、原有 .chat-slim-card 卡片流及消息摘要；加入微信顶部与原生顶部切换。不是运行真实聊天的 iframe，不执行 API 请求或修改现有角色。
- **新增精细参数与图片：** 聊天主页标题/封面显示浓度/音乐卡/边框/卡片/头像/摘要/时间、详情顶部/消息区/输入栏、双侧气泡字体/描边/透明度/行距。三个图片槽位仅保存 `as_...` ID 到原 `maomao_theme_studio_v1`，Blob 通过项目现有 MediaRepository 写入已登记备份的 `maomao-assets` v2，校验来源 MIME/体积、缩放压缩、显式保存错误。
- **留扩展接口：** `MAOMAOThemeStudio.registerField()` 与 `EXTENSION_FIELDS` 注册未来细项；`MAOMAOThemeStudioAssets.upload/resolve/apply` 与 `SLOTS` 注册图片槽。文档 `docs/engineering/THEME_STUDIO_EXTENSION_CONTRACT.md`；旧 v1 配置保持兼容，不用修改聊天数据 schema。
- **缓存与恢复：** SW 只增加手机静态缓存版本号 v283→v284，不调整身份/推送策略；恢复原样直接停用对应模块或删除该模块草稿，其他美化仍保留。
- **验收：** 公共隔离验证 [#44893744770](https://github.com/Bella0960/web-runtime-lab/actions/runs/44893744770) Node、Vite、教程和 Chromium 375/390/430 中的图片上传、IDB 读取、预览与真实聊天 CSS 均通过。完整 QA 发布结果以公共 QA-only release 及 Cloudflare 回执为准。


## 2026-11-18｜CHAT-UI-001｜聊天留白进入唯一 QA 整合分支

- **从原 PR #264 对接原 #299，不新建 PR/Worker/数据库。** QA 起点 `81ec1e81b06f3e63f3cc46da27310f9f7c5f3eec`，从原 PR #264 定向复制 `shared/css/chat-light-surfaces.css`，仅在当前 QA 的 56 万字符聊天详情页精确加入 body class / CSS link / 默认与 iMessage 的原生发送按钮同步（增加约 1010 字符），聊天列表仅增加 109 字符；`shared/js/chat-beauty.js` 仅添加默认主题独立参数（890 字符），不覆盖 QA 新账号/人设/群聊/番外。
- **修复主题设置兼容：** 在原 PR 与 QA 双分支将 `getDefaults()` 的 light 值仅限 `default` 预设，微信/iMessage/QQ/银蝶继续自己的默认值，角色自定义颜色/背景优先级不变。两侧新增跨主题回归；本轮未迁移存储、不改历史键值或账号后端。
- **真实验证边界：** 从已整合的 QA 真实 GitHub 源码读取相关 HTML、JS、CSS，使用隔离 V8 与 Node API 兼容桩执行原专项测试，**13/13 PASS**；这是源码逻辑执行，不是完整 `node --test`。Chromium 浏览器脚本原来依赖外部 localhost:3000，已改成在本地启动已有 Vite preview、读取真实 `dist`、仅允许回环网络，禁止请求线上账户/AI/推送。脚本解析通过，**仍未实际跑 Playwright**。
- **发布门禁：** QA 现有 `scripts/qa-direct-release.mjs` TESTS 增加真实 `node --test tests/chat-light-surfaces.test.mjs` 和 `node tests/chat-light-surfaces-browser.mjs`（在 build 后执行）；不新建 Actions，未触发任何现有部署或发布。后续需完整私有 checkout 执行 `npm ci` / Node / Vite / Playwright，确认 375/390/430 手机视口及真机输入法/保存/主题兼容，QA 通过才允许仅现有 Worker-only 部署。
- **QA 状态：** 代码已集成且保留旧 QA 测试数据；线上 `preview.mao520.com` **尚未通过本次部署验收**，不宣称用户已看到新样式，更不能当正式发布。失败仅回原 #264 修复再定向同步。没有触碰 `main`、正式域名、身份核心、数据库或密钥。


## 2026-11-17｜QA-ACCOUNT-CONTEXT-304｜管理员 001 页面缓存上下文恢复（已提交，未部署）

- **用户现象：** `https://preview.mao520.com/admin/admin-center.html` 显示 `ACCOUNT_CONTEXT_REQUIRED`，账号统计和列表无法读取；不是零账号的成功回执。
- **Cloudflare 只读核查：** `preview.mao520.com` 的 Worker 自定义域名绑定为现有 `maomao-aw-qa-20261114`，该 Worker 的 `MAO_IDENTITY_AUTHORITY` 指向现有 `maomao-identity-core`；线上已部署版本 `10d77af9-e4fb-4678-90f8-ab1010202954`（2026-11-17T14:51:27Z），其脚本资源设置 `raw_run_worker_first=true`。未读取或修改用户资料/账号记录。
- **代码级缺口与修复：** 原 `worker.js` 把带条件缓存头的私有 HTML 原样转交静态资源，若静态服务返回 `304`，`injectAccountScope` 因响应非 `ok` 而直接返回，浏览器会重用没有账号注入的旧 HTML。仅在已确认会话的私有 HTML 导航中移除 `if-none-match`、`if-modified-since`、`if-range`、`range`，强制得到可注入的 HTML；旧会话/权限门禁未放宽。`admin/admin-center.html`、`sw.js` 的管理脚本 URL 升为 `20261117-ui3`，避免复用旧管理脚本。
- **回归：** `tests/worker-page-auth-runtime.test.mjs` 新增条件 `304` 模拟断言，验证必须收到账号 meta、200、no-store；原 `tests/admin-center-mobile-release.test.mjs` 同步版本校验。GitHub 上五个文件的当前文本/版本已再次读取，静态断言 5/5 成立，**未执行 Node/Vite/Chromium 或真机**。
- **提交：** `7e33e7c`、`3798163`、`02df2fd`、`81fb54d`、`f3373d6`，均提交在已有 PR #299 的 `integration/account-fanwai-stack-20261115` 分支。
- **剩余阻塞：** 先在完整现有 Codespaces checkout 中执行 `node --test tests/worker-page-auth-runtime.test.mjs tests/admin-center-mobile-release.test.mjs`、`npm run qa:release:check`；全部通过后仅按原安全发布脚本执行已有 QA Worker-only 发布，再核对新 Cloudflare 版本和 `preview.mao520.com` 实际管理员登录页。未授权正式版、main 或 identity core 变更；现在线上截图所见问题不能声称已修复。


## 2026-11-17｜MUSIC-UI-001｜同步现有 QA 整合分支（代码已到，云端未发布）

- **用户确认需求：** 复核音乐首页与播放页整体效果，并尽快在手机上通过现有唯一 QA 测试。坚守只合到 QA、不合并 main、不触动正式服务及管理员账号。
- **发现与修复：** QA 分支已经包含 #303 的备份、音频导入、歌词、封面及歌单代码；只有 Now Playing 整体居中与短屏滚动布局没有同步。经过逐字归一化比对，确认改动独立后将 `music/music.html`、`tests/music-lightweight-default.test.mjs`、`tests/music-mobile-browser.mjs` 同步至 QA 分支，未覆盖现有账号、聊天和其他模块。
- **真正的功能阻塞：** 音乐页几十处调用 `toast()`，却没有定义、没有 DOM 容器，保存成功/失败提示会抛 JS 错误。已在 PR #303 与 QA 分支同步修复为按需出现的灰黑轻量提示；修复收藏/最近播放读取异常被覆盖、写入配额失败静默吞掉、收藏失败仍变心形、播放进度保存失败无提示、播放计数失败中断成功播放等问题。新测试含配额/损坏记录防覆盖。
- **发布路径安全：** 原 `--deploy` 重发 QA 身份核心，本次音乐前端不应做此动作；扩充原有 `scripts/qa-direct-release.mjs` 的 `--qa-only` 模式，真实测试之后只上传当前 Worker，保证核心版本前后不变；新增 `npm run qa:release:worker-only` 入口和 QA-only 契约检查，并把音乐 Chromium 手机视口脚本加入 release TESTS。
- **只读云端核对：** 现有 QA `maomao-aw-qa-20261114` 仍存在；最新一次 Cloudflare 已部署时间为 2026-11-16T19:51:47Z，版本 `5954a708-ba4d-48df-b17f-02b0116b75ef`。19 项运行变量与仓库 QA 配置完全一致，MAO_IDENTITY_AUTHORITY 仍连隔离 core；QA/Core SQL 只读计数各 1 个账号、1 个启用的超级管理员，记录行写入 0。
- **执行证据与诚实状态：** 最新 QA 文件与原音乐 PR 的 7 个音乐/备份文件 SHA 已核对一致。缺失 toast 的源码实锤已修；隔离 V8 实际调用 toast、收藏失败、防覆盖和播放进度配额逻辑 5/5 通过；QA-only 合同隔离执行 1/1 通过，JS 语法检查通过。**这些不等于完整 Node/Vite/Chromium 验收**，本窗口无该仓库的可执行完整 checkout。**没有把新代码部署到 Cloudflare QA**，不能提供已更新的可测链接。
- **唯一剩余动作：** 在现有 Codespaces 该 QA 整合分支拉最新 HEAD，凭本地安全配置的 Cloudflare 凭证直接运行 `MAOMAO_QA_DEPLOY_CONFIRM=maomao-aw-qa-20261114 npm run qa:release:worker-only`（命令自身先跑完整 Node、Vite、Chromium 门禁，全部通过才只发布 QA Worker，不重发身份核心；避免先 check 再重复测一次），核对 Cloudflare version 已更新后才通知用户手机测试。若任何检查失败，停在 QA，不修改 main 或正式版。


This is the durable checkpoint for owner-assigned, multi-step work. Update it after meaningful milestones and before ending a session.

## 2026-11-16｜PR #299｜真实 QA 工程构建环境接入（Codespaces，未启动）
- **目标**：不建第二套项目或 QA，接续已有私有仓库分支 `integration/account-fanwai-stack-20261115`；仅原 PR #299，**不合并 main，不自动部署正式版/QA**。
- **已提交**：`.devcontainer/devcontainer.json`，GitHub 提交 `731649420084aa82e8e8c1e3d87a3d36d60452c5`。使用 Node 22 Dev Container；Codespaces 创建时 `npm ci --no-audit --no-fund`，随后 `npx playwright install --with-deps chromium && npm run qa:release:check`。这使自动测试在 Codespaces 真实源仓和容器里执行，而不是使用零散 GitHub 文件的模拟测试；若任一阶段失败，保留原错误供排查。没有新增 GitHub Actions 工作流、Cloudflare Worker、数据库、PR 或自动部署。
- **配置静态验收**：从 PR #299 最新 HEAD 读取上述 Dev Container 文件、`package.json` 及原 `scripts/qa-direct-release.mjs`，检查 Node 22、npm ci、Chromium 系统依赖、QA 全套 Node/Vite/浏览器脚本、无 `--deploy`/自动上线，**8/8 项通过**。配置可解析，但**Codespace 尚未启动，Node/Vite/Chromium 实际通过状态 NOT VERIFIED**。
- **已确认可运行工具的边界**：本聊天有 Node 22/npm/Git，但没有私有 MAOMAO checkout 或直接创建/操作 GitHub Codespaces 的连接器动作；现有 GitHub 连接器能写仓库，无法在 Codespaces 终端运行命令。只有用户在 GitHub 的 Code → Codespaces 打开上述分支创建 Codespace，才能执行真正的自动预检。Codespaces 使用独立用量/配额，不能保证本账户有足够额度。
- **先前真实 Cloudflare 只读预检**：唯一 QA `maomao-aw-qa-20261114` 仍绑定旧网关；原 QA 影子管理员 ID 匹配且独立身份 core 库为空，两个 Worker 原有密钥和独立 DO namespace 保留，真实 `cloudflarePreflight` 函数对实测回执 PASS。不需要删数据库、重设密钥。该预检不是编译/部署成功。
- **最短剩余步骤**：Codespace 真实 `npm run qa:release:check` 全部通过→使用已有 QA-only 身份凭据和安全权限，仅更新原 `maomao-identity-core`、再更新原 `maomao-aw-qa-20261114`→从原 workers.dev URL 实测初始化 001、关闭一次性入口，验收登录/退出/刷新及聊天/番外。**云端 Worker 版本仍旧，本轮没有部署。**

## 2026-11-16｜PR #299｜关键阻塞集中清理：两项真实回归测试漂移已修

- **当前 HEAD：`909c75a14a736c4181cc82f0670e884ca9472204`**；原 PR #299 继续 Draft（基于 #290 最新 head），无新 PR/环境/数据库，Cloudflare、正式版、main 皆未改。
- **已修正一个确定的真实测试门禁阻塞**：先从原 #299 取回 `tests/account-qa-bootstrap-route.test.mjs` 和 `account/account.js`，按整份测试文件执行 10 个案例：**8/10**，两项测试失败。原因是后续已实现“QA 初始立即隐藏注册入口”，使旧测试的 `syncLoginAvailability(); function showPanel()` 邻接断言及从 `syncLoginAvailability` 截取到 `showPanel` 的测试桩不再正确。
- **修复提交 `909c75a14a736c4181cc82f0670e884ca9472204`**：只改 `tests/account-qa-bootstrap-route.test.mjs` 两处，改为断言真正的 QA 初始注册防护，忙碌态测试只提取两个目标函数而不混入初始 DOM 副作用。再次运行同一整份测试文件：**10/10**。这是使用模拟 Node 接口的 V8 原源码测试运行，并非完整仓库的 `node --test`。
- **额外定点复测**：使用同一提交的 GitHub 原源码、测试和合成依赖，执行 `tests/qa-identity-bootstrap.test.mjs`：**12/12**；执行 `tests/qa-release-live-version.test.mjs`：**16/16**。三份合计 **38/38** 模拟执行通过；不能冒充 `npm ci`、Node 测试 CLI、Vite、Chromium 或真正的 Cloudflare 登录。
- **会话问题已排除**：最初怀疑 core `/api/accounts/logout` 不处理 Bearer；追踪 `worker/lib/account-auth.js` 实际 `cookieValue(request)` 函数发现它同时读取 Cookie 和严格格式 Bearer，因此原 QA 的 Bearer 注销并不缺失，**未做无依据的修改**。
- **剩余真实阻塞（按优先级）**：① 在同一完整私有 checkout 下实际跑 `npm ci`、全量 Node、Vite、Chromium；② 按现有验证门禁将 #299 核心代码部署至**现有** `maomao-identity-core`，再仅切换现有 `maomao-aw-qa-20261114` 的 Service Binding；③ 由用户在原 QA URL 使用已保存的 QA-only Secret 进行 001 首次初始化，独立新 QA 登录密码、同步关闭 setup，验收登录/刷新/退出、历史聊天/番外和 PWA 手机。不可绕过真实构建后直接部署或触碰正式管理员数据。
- **Cloudflare 前次已验证现场**：现有 QA 仍绑定 `maomao-001-identity-gateway-20261114`，原 QA 库唯一 active founder 001；独立 core 库仍为空且已配双 Secret。代码在 PR，不得宣称已部署。

## 2026-11-16｜PR #299｜QA 注册误入口 + 原运行开关一致性 + Worker 路由安全

- **原则**：仅继续原 #299 与 #290 堆叠，不新建 PR/QA Worker/数据库；未合并 main、未部署新版 QA/核心、未修改正式 Worker/账号/密钥或任何 DO 数据。
- **前端误入口已修**：在唯一 QA workers.dev 页面初次执行脚本时立即隐藏注册按钮；即使旧标签页或手工事件提交 `registerForm`，也会在读取 FormData/密码、发送请求前阻断。正式/本地注册保持原样。原 `tests/account-qa-bootstrap-route.test.mjs` 增加前端初始按钮与直接提交保护。隔离 JS 执行真实 GitHub 源码：5/5 场景符合预期，阻断情况下没有账号 API 请求。
- **真实 QA 配置核对与防回归**：Cloudflare QA Worker 的 17 项现有非密钥 plain-text 变量与 `wrangler.qa.jsonc` 对应项一致，发布候选仅新增两项 QA 身份变量。原发布脚本新增 `verifyQaRuntimeVars`，禁止意外更改自主活动、聊天、推送等运行变量、缺失已有变量或偷偷重新开启已关闭的 QA 初始化；只允许身份库确有原 founder 后执行 `isolated_authority → disabled` 单向关闭。原 `tests/qa-release-live-version.test.mjs` 更新；以 Cloudflare 当前真实 17 项变量为基准，模拟 7/7 状态符合预期。
- **关键隐患：Wrangler 默认可能重新开启身份核心 workers.dev**。从 Cloudflare 官方文档证实：若 Worker 仅在 Dashboard 关闭 `workers.dev`，没有在 Wrangler 文件声明 `workers_dev=false`，下一次 Wrangler 部署会重新公开路由。现网 core 明确是 `enabled=false`，QA 唯一测试入口 `enabled=true`，两者 `previews_enabled=false`。在两份原 Wrangler JSONC 配置写明 `core: workers_dev=false, preview_urls=false`、`QA: workers_dev=true, preview_urls=false`；发布脚本在 Cloudflare 上传前、core 上传后、QA 上传后共三次读取真实 `/subdomain` 并 fail closed。原测试文件增加 2 项。真实 Cloudflare 路由数据通过，新代码对“core 意外公开 / preview 意外开启 / QA 入口关闭”四种伪造错误回执全部拒绝。
- **具体注意**：文中的 `workers.dev/preview_urls` 公开开关与 Cloudflare 的其它版本 URL/部署 URL 不应混为一谈。核心真正的部署、绑定、权限、登录、设备与手机验收仍是 NOT VERIFIED；不可据此声称完整安全验收已通过。
- **剩余阻塞**：原 #299 私有仓库缺完整本地 checkout，不能真实运行 npm ci、完整 Node、Vite、Chromium 或 Wrangler。等有完整执行环境，先执行真实测试，部署原 core→唯一 QA；由用户使用原 001 + 已设置 QA Secret 创建独立 QA 密码，立即关闭 setup 并同步配置，然后验收真机登录/退出/刷新、旧角色/聊天/番外。不得要求重复创建密钥或改正式密码。

## 2026-11-16｜PR #299｜精修 QA 登录可见性、忙碌态和 PWA 资源一致性

- **本轮范围**：沿用用户指定的原 #299 集成分支，保留所有数据/现有 Worker/原 PR，不合并、不部署 QA 或正式，也不执行 Cloudflare 数据库写入。检查并遵循原 `AGENTS.md` 和 QA 身份交接约束。#299 base 对应现有 #290 HEAD。
- **问题一（可见性）**：在 `account/account.js` 中的“QA 使用独立密码、不要使用正式版密码”提醒被 `account/ivory-entry.css` 的全局 `.panel>.lead{display:none}` 隐藏。只对独立 QA 添加 `qa-login-hint` 显示样式；常规登录仍简约。原 `tests/account-qa-bootstrap-route.test.mjs` 增加真实源码和 CSS 合同测试。修正首次加入时测试桩字符串的换行语法问题，后续对 6 个相关 JS 文件做 V8 语法解析均通过。
- **问题二（登录忙碌态 + 默认关闭）**：原 `setAuthBusy(false)` 可能在身份 core 断联时恢复启用登录按钮。新增 `syncLoginAvailability` 并在请求完成后恢复准确状态；如果 `delegatedIdentity` 且 `!delegatedSignInReady`，在读取/提交表单密码之前直接阻断。进一步使唯一已知 QA workers.dev 域名从初始页面载入即保持未验证状态（不展示可用登录），当状态接口失败或意外报告 `local` 模式时隐藏注册入口并保持密码提交禁用。正常本地/正式入口不变。用原源码 DOM 桩测试忙碌态 4/4、QA 就绪/首次/错误模式/离线/普通 local/旧 gateway **6/6**；新增原 Node 回归测试。
- **问题三（旧 PWA）**：服务工作者对静态资源缓存优先，原 `account/index.html`、`account/bootstrap.html` 引用的 JS/CSS 版本号未更新。只更新登录 JS、登录 CSS 和初始化 JS 的引用为 `v=20261116-qa1`，不重置原缓存或存储。
- **发布门禁**：`scripts/qa-direct-release.mjs` 对原 QA workers.dev 地址匿名 GET 六项基础资源：身份状态、登录 HTML、登录 JS、源 CSS、初始化 HTML、初始化 JS；**额外解析并同源 GET 登录 HTML 实际引用的样式表**，校验 `qa-login-hint` 真正在渲染 CSS 中，兼容 Vite CSS 合并/指纹路径；不信任跨源 CSS、旧缓存或缺少资源的版本。新增 `dist/account/bootstrap.js` 与 `dist/account/ivory-entry.css` 构建检查。`tests/qa-release-live-version.test.mjs` 已增补旧资源、404、权威断联情况。
- **局部验证证据**：从 GitHub 最新 #299 HEAD 读取同一提交的实际 JS/CSS/HTML，执行原 `qaHttpSmoke` 源码（HTTP 响应为模拟），覆盖首次 QA/已初始化/旧登录 JS/旧 CSS/旧初始化 JS/旧初始化 HTML/旧登录 HTML/断联/资源 404，**9/9 PASS**。相关 JavaScript 的 V8 语法解析全部通过。以上均不等于实际 Node `node --test`、Vite 构建、Chromium 或 QA 线上 HTTP。
- **剩余阻塞**：当前工具没有完整私有仓库 checkout 和完整工程测试环境，尚不能安全执行 `npm ci` / Node/Vite/Chromium / Wrangler 上线。独立 QA core 尚未初始化，唯一 QA 仍需从旧网关切换，真实原 001 登录/退出/刷新及旧聊天/番外/PWA 真机验收仍需完成。不得声明生产或 QA 已更新。

## 2026-11-16｜PR #299｜QA 初始化允许原管理员永久 ID，避免误导重新配置密钥

- **本轮真实数据核验（只读）**：Cloudflare 唯一 QA Durable Object 查询原 founder `MAO-OXHBDBWCOIHPBBYN`，账号恰好 1、ID 精确匹配、role 为启用 super_admin、原用户名满足账号规则（不输出用户名本身），SQL `rows_written=0`。因此旧用户名不合法并非真实阻塞。
- **解决实际操作阻塞**：`worker/lib/qa-identity-bootstrap.js` 在显式 QA-only 单次初始化时，允许用户在管理员用户名输入框填**现有影子账号用户名**或**既有 founder 永久 ID**。服务端只把 ID 当查找别名，转发给独立 core 的用户名仍是 shadow.username，返回固定 founder ID；不允许传入外部 ID、改名、创建第二个管理员，不修改普通/正式初始化逻辑。
- **小范围 UI**：`account/bootstrap.html` + `account/bootstrap.js` 只有确认 QA 模式才显示「原管理员用户名或永久 ID」，允许最长 28 个字符输入 ID，普通本地初始化仍是 24 字符的用户名。QA 连不上身份服务时不要把它误报为 Secret 丢失，也不要叫用户重新生成已配置的 Secret。
- **新增测试**：原 `tests/qa-identity-bootstrap.test.mjs` 新增 QA ID 别名成功、陌生身份拒绝、QA 表单/提示约束。隔离 JS 运行现有 GitHub 后端初始化源代码 **4/4** 场景通过，模拟 DOM 执行原 QA 页面 `checkStatus` 源码 **4/4** 场景通过；使用本地模拟绑定/网络，不是 Cloudflare 实际初始化、完整 Node、Vite、Chromium 或真机验收。
- **范围和接续**：本轮只修改原 #299 Draft 分支，未部署 QA 或正式、未合并 main、未写账号数据。两项 QA-only Cloudflare Secrets 已在用户控制台设置，无需重复填。继续需要完整私有仓库真实构建与 QA Worker 发布门禁，通过后才允许真实 QA 初始化、关闭 setup 并手机验收。

## 2026-11-16｜PR #299｜保留 QA 密钥/构建产物 + 严格 SQL 验证（本轮）

- **只在原 PR #299 分支开发**。未经用户确认不合并 main、不部署正式或 QA Worker、不写入/迁移任何账号、角色、聊天、推送数据。执行环境有 Node 22、npm 和 Git，但没有私有仓库完整 checkout、GitHub 身份凭据或自动挂载工程文件，不能将 JS 模拟视为全量测试。
- **发布前阻断代码污染**：`scripts/qa-direct-release.mjs` 新增 `assertReadyForUpload()`，两次 Wrangler 上传之前各自核对远程最新提交、git 工作区无改动和必须存在的 `dist/index.html`、账号 HTML/JS、聊天 HTML 等 Vite 产物。防止构建/测试修改追踪文件或丢失构建产物仍被部署。
- **部署后避免丢失原有能力**：对 `maomao-identity-core` 与唯一 QA Worker 的全部 `secret_text` 名称做部署前后比对（只比名称/类型，永不读取密钥值）；额外核对 QA 的 `AI`、`ASSETS` 绑定都保留。避免发布成功却破坏账号/推送/静态资源。
- **数据库 SQL 回执不允许宽松转换**：`verifiedAccountCounts()` 必须看到 `rows_written === 0`、完整的 3 个 SQL 列、非负整数计数和一致的匹配范围；只允许真正 `COUNT=0` 且 SUM 为 null 的独立空库。缺字段、null COUNT、错误类型、伪造计数或任何写入都阻止发布。
- **测试**：`tests/qa-release-live-version.test.mjs` 新增工作区/构建/密钥检查、SQL 校验的真实源码回归。在隔离 JS 运行实际源码，上传前保护 4/4、SQL 回执处理 9/9；**本轮另直接通过 Cloudflare Connector 只读查询真实两个 DO，调用最新发布脚本 `verifiedAccountCounts` 函数检查均成功**：原 QA `accounts=1, matches=1, admins=1`；独立 core `accounts=0, matches=0, admins=0`，双查询 `rows_written=0`。无线上数据写入。
- **剩余**：必须在具备完整私有仓库的可信环境运行 `npm ci`、Node/Vite/Chromium 和浏览器测试，才能用 Wrangler 在原 QA Worker 上受控部署 core→QA；随后按原流程完成 001 的 QA-only 初始化、关闭一次性入口、真实登录和真机验收。不得绕过完整测试声称上线。

## 2026-11-16｜PR #299｜首次 QA 初始化入口与 QA 独立密码提示（本轮）
- **事实复核**：原 QA 代码的核心身份登录通过 `/api/accounts/login` 获取安全 HttpOnly 会话，后续 `/api/accounts/me` 使用 Bearer 验证、退出调用核心 `/api/accounts/logout`；本轮源码静态核对未发现必须推倒重写的会话适配问题。仍需要真实 QA 登录/刷新/退出验收。
- **问题 1 已修复**：`account/account.js` 曾在委托模式无条件隐藏 `creatorBootstrapLink`，即使独立 core 空库且 `qaSetupAllowed=true`，用户在原 QA 入口也找不到首次初始化。现在仅当状态接口明确返回 isolated QA + `qaSetupAllowed` + `bootstrapAllowed` + authority connected + configured + initialized=false 时，显示「设置 QA 独立账号密码」。已创建管理员、身份断联、旧 gateway、正式/本地错误状态均隐藏。普通 local 首次初始化保留。
- **问题 2 已修复**：`worker/lib/account-auth.js` 对状态接口新增非授权性质的 `qaIdentityCore` 显示标记，`account/account.js` 对 QA 提示“原管理员用户名/永久 ID + QA 单独设置的密码，不输入正式版密码”，普通委托页面保留原提示。生产身份校验从未依赖此显示标记。
- **问题 3 发布门禁**：`scripts/qa-direct-release.mjs` 从原 QA workers.dev 地址读取状态时，额外要求 `qaIdentityCore===true`，防止仍指向旧身份模式的页面误报成功；`tests/qa-release-live-version.test.mjs` 增加缺失标记拒绝案例。
- **回归**：从 GitHub 当前原源码执行隔离 V8 UI handler **7/7 场景通过**（首次空库显示、初始化完成隐藏、离线隐藏、关闭设置隐藏、外部 authority 隐藏、普通本地入口、旧 delegated），真实源码 QA HTTP helper **4/4 场景通过**（首次/已初始化、错误核心标记、登录页缺失）。**这些是桩模拟，不是完整 Node CLI、Vite、Chromium 或部署后的手机验收。** 新的 Node 回归断言已附原测试文件，待完整私有 checkout 执行。
- **现网边界**：未对 Cloudflare 做部署/绑定/身份数据库写入；两项 QA core Secret 已配，无需重复创建。原 #299 继续 Draft，不合并 main、不触碰正式版。

## 2026-11-16｜PR #299｜可验证发布版本 + 账号就绪 + 原 QA HTTP 验收门禁

- **任务目标**：在 Work 暂不可用、未配置完整私有仓库执行环境时，优先解除 QA 真实部署之前的确定性代码缺陷。只进原 #299，不合并 main、不部署正式或 QA、无数据库写入。
- **修复 1：真实版本回执**。修改 `scripts/qa-direct-release.mjs`：以 Cloudflare deployments API 核对 core 和 QA 部署前后 100% active 版本 ID，要求版本发生变化、部署来源为 Wrangler，缺失/分流/不合法信息 fail closed。新增 `tests/qa-release-live-version.test.mjs`。
- **修复 2：初始化关闭后正确回报账号就绪**。修改 `worker/lib/account-auth.js` 的 `/api/admin/bootstrap/status`：独立 QA core 在关闭一次性初始化后也会按真实权威探测状态回报 `configured`；断联仍 false，旧 gateway 和普通本地初始化行为保持不变。在 `tests/account-qa-bootstrap-route.test.mjs` 增加覆盖。
- **修复 3：原 QA URL 实际响应门禁**。发布脚本新增匿名只读 GET：从唯一 `maomao-aw-qa-20261114.miamor520000.workers.dev` 检查 `/api/admin/bootstrap/status`、`/account/index.html`；核对初始/已初始化两种生命周期和页面登录表单，失败时不承认验收成功。新增相关测试，不发送任何账号密码或 Cookie。
- **本会话局部验证**：直接从最新原 GitHub 读取并运行 helper 的隔离模拟，Cloudflare 版本检查 4/4 场景、QA 状态路由 4/4 场景、原 QA HTTP helper 3/3 场景符合预期。**不是**完整 Node CLI 测试，更不是 npm ci/Vite/Chromium、真实 Worker 发布或手机验收，不得混淆。
- **PR 关系**：#299 目前 base SHA 与上游 #290 当前 HEAD 一致（本轮真实只读核对），无需盲目重复同步。
- **仍缺真实证据**：完整 Node、Vite、Chromium 测试；两个 QA Worker 实际更新及版本/HTTP 回执；QA 管理员独立初始化、关入口、登录/退出/刷新和旧角色聊天/番外/PWA 手机验收。下一次直接接原 #299 最新 HEAD；**正式版/正式库禁止触碰**。

## 2026-11-16｜PR #299｜QA 身份就绪与初始化关闭门禁（当前轮）

- **范围**：只修改原 PR #299 分支；不合并 main，不触碰正式账号/数据库/Worker，不新建 QA 服务。
- **实际修复 1**：`worker/lib/identity-bridge.js` 的就绪探测针对已核对的现有独立 `maomao-identity-core` 不再依赖退役网关的桥接密钥；必须由内网 Service Binding 返回 `identityMode=local`、`qaIsolatedAuthority=true`、正确的 `qaExpectedFounderId` 和 `bootstrapAllowed=true` 才判断身份核心已连接。旧网关仍要求原共享密钥。新增 `tests/account-identity-bridge-probe.test.mjs` 测试隔离模式、错绑和关闭初始化旗标后的探测兼容。
- **实际修复 2**：`scripts/qa-direct-release.mjs` 根据独立核心真实账号数检查 QA 初始化变量生命周期：核心空库只允许 `MAO_QA_IDENTITY_SETUP=isolated_authority`，核心已有唯一 001 管理员则只允许 `disabled`，防止后续部署重新开启一次性入口。更新 QA 身份文档，明确运行配置与 `wrangler.qa.jsonc` 必须同步关闭，不关闭独立核心身份识别旗标。
- **测试依据**：从 GitHub 当前源码直接运行身份探测模块及其六项用例，隔离 V8 请求桩 **6/6 PASS**；发布脚本在独立 V8 模拟 git/Wrangler/Cloudflare 中验证空库+开启、空库+关闭、已初始化+开启、已初始化+关闭的组合，**4/4 PASS**。**没有**执行整仓 Node CLI、npm ci、Vite、Chromium 或真实 Worker 新版部署；这些结果不可替代实际验收。
- **现场限制**：当前对话仅可读取/修改 GitHub 和读取 Cloudflare，缺少整个私有仓库的可执行检出及完成部署的构建门禁。现网 core 为密钥配置后的旧代码版本，QA 仍旧 gateway；不得绕过测试或删除任一命名空间。
- **接续**：最新原 #299 HEAD 请以 GitHub 实时返回为准；在完整 checkout 运行真实测试并部署现有 core→QA；用户在唯一 QA 入口初始化后，将 QA setup 设为 `disabled` 并同步到原配置；再验证登录、数据保留、番外、PWA 和真机，最后讨论合并。

## 2026-11-16｜PR #290 账号安全专项 · 恢复教程门禁

- **范围**：在原 #290 分支修复实际代码/合并候选，不更新生产 Worker 或账号数据；未向 main 合并。
- **身份安全**：真实 Node 22 专项 `node --test tests/account-cutover-guard.test.mjs` 为 **6/6 PASS**，拒绝把 `nonPreview='false'` 或非 `super_admin` 身份源误认为合格管理员权威。正式库只读确认 3 个账号、1 个启用 super_admin，永久 ID 为 `MAO-OXHBDBWCOIHPBBYN`；不能由账号行存在推断密码、旧会话或恢复已验收。
- **确认的代码层阻塞**：`.github/workflows/tutorial-regression.yml` 会在 PR 修改用户界面而未更新 `tutorial/tutorial.js` 时明确报错。PR #290 曾修改 `index.html`、`settings/settings.html` 而没有同步教程。现已增补 **真实账号登录/账号管理 QA 指引**及 `tests/tutorial-page-contract.test.mjs` 契约断言，修复该工作流的文件变更要求；完整教程测试尚未运行。
- **GitHub Actions 基础设施阻塞**：早先失败 run 创建后约 2 秒结束，jobs 没有 steps，日志 BlobNotFound；代码测试实际上未被运行。暂不能证明到底是额度、计费、runner 还是其他组织策略阻断，禁止重复触发并冒充代码失败。
- **后续**：在有完整私有仓库的执行环境跑 `npm ci`、`npm run test:account:ui-candidate`、`npm run test:tutorial`、`npm run build`，修真实失败；确认 QA 与正式账号认证隔离后才能更新唯一现有 QA。正式发布仍须单独批准。

## 2026-11-16｜PR #299 番外堆叠 · 教程门禁整改

- **范围**：仅原 #299 分支，以上游 #290 账号安全候选为基础，不部署正式版、不创建新 QA、不改变角色聊天存档。
- **确认的代码层阻塞**：Tutorial Guide Regression 在 PR 修改 `chat/**` 等用户页面而未同时更新 `tutorial/tutorial.js` 时按工作流逻辑直接失败。#299 此前修改番外与聊天页面但遗漏教程更新。现已补 `番外剧场与隐藏故事设置（QA 待验收）` 指引，并在 `tests/tutorial-page-contract.test.mjs` 添加契约断言；同时保留 #290 新增的账号管理 QA 指引。
- **交互事实**：角色单聊「＋」→「番外」；故事页面「···」展开记忆方式、对话篇幅；可选不带记忆 / 参考角色记忆、40/80/100 条，番外不写主线聊天和长期记忆。尚未完成真实 QA 验收，不能称可正式发布。
- **CI 执行故障**：四项 GitHub Actions 运行在 job 无 steps 状态下失败；获取一个旧 job 日志返回 BlobNotFound。此信号说明尚未执行代码测试，不能作为 npm ci / Vite / Chromium 的证据，禁止无意义重试。
- **狭义核验**：对 PR 文件清单进行与 Tutorial Guide Regression 同样的界面目录规则匹配，现已包含 `tutorial/tutorial.js`。账号门禁单文件 Node 22 子集 **6/6 PASS**。整仓 `npm ci`、`npm run test:tutorial`、`npm run test:integration:account-fanwai`、`npm run test:fanwai:build-and-browser` 和 QA 实机尚未运行。
- **待办**：同步最新上游 #290 提交，确认 GitHub stacked branch `behind=0`，使用有完整仓库/依赖的真实工程环境测试，只有测试与身份隔离通过后才部署既有 QA。

## 2026-11-16｜PR #290 QA 身份网关 readiness 探测漏洞修复

- **问题已实际复现**：实际部署的 `maomao-001-identity-gateway-20261114` 对 `GET /api/admin/bootstrap/status` 也要求服务端 `x-mao-identity-bridge` 密钥；原 `worker/lib/identity-bridge.js` 的 `probeExistingIdentityAuthority()` 发送匿名请求，健康网关必返回 403，导致 QA 的 `signInReady` 永远不能被正确核验。
- **原 PR 代码修复**：`worker/lib/identity-bridge.js` 改为仅在 `MAO_IDENTITY_MODE=delegated_preview`、`MAO_IDENTITY_BRIDGE_SECRET` 长度至少 32 且 service binding 可用时，走 Worker 内部 `MAO_IDENTITY_AUTHORITY.fetch`，在请求头加上网关必需的密钥；不放 URL、页面、Cookie，不直接调用生产公网 HTTP。缺失密钥、拒绝/错误响应、离线均 fail closed。对应 commit `c58987c1add392eb982ec556e5e3b209b1100bf6`。
- **测试**：新增 `tests/account-identity-bridge-probe.test.mjs`（合成绑定+合成密钥，4 组测试）；增加到 `npm run test:account:release-gate` 中。使用 Node 22.16.0 在独立目录对**逐行与仓库同一探测函数**的隔离副本执行新 4 组测试：**4/4 PASS，exit 0**；用最新原 GitHub 源码提取的函数在 V8 绑定模拟下额外检查 7 个情况 **7/7 PASS**。这不是整仓 `npm ci`、Vite 或浏览器验证，不得报成完整通过。
- **不能安全直接切换本地认证**：真实 QA 数据库含原管理员影子账号；被委托导入的密码哈希按代码故意设为不可登录占位，因此简单切换 `MAO_IDENTITY_MODE` 会使账号无法登录。独立 `maomao-identity-core` 当前仅 1 个 DO 实例，经只读 SQL 核查 `mao_accounts=0`、`mao_account_sessions=0`；它也不能充当现成的登录服务。
- **仍有真正的部署链路阻塞**：现运行 gateway 的 `FOUNDER_AUTHORITY_ORIGIN` 仍硬编码历史 `qa-phone-founder-001-keyreset-20261111-mao...`，当前账户对该 Worker 的 settings/deployments 均返回 404。不能把网关盲目改为正式 `mao-auth-preview`，这会产生生产会话/账号数据耦合。未改任何 Cloudflare 部署、密钥、数据库、正式/QA Worker。
- **下一步**：在不复制正式密码/用户数据的前提下准备并验收 QA 专有认证权威，独立真实执行 Node/Vite/Chromium 再更新现有唯一 QA。其他开发任务不受此阻塞冻结。

## 2026-11-16｜原 PR #290：隔离 QA 身份源初始化补丁（尚未部署）

- **根因证据**：现有 QA `mao_account_audit` 只有 `identity_authority_import=1`，为不可直接本地登录的委托影子身份；其独立 `maomao-identity-core` DO 为 `0` 账号/`0` 会话，并无 bootstrap Secret/pepper。旧 gateway 仍转发至当前账户找不到的历史 Worker。15 个现有 Worker 中没有另一个已准备好的隔离 QA 身份权威。
- **实际代码**：新增 `worker/lib/qa-identity-bootstrap.js`，在现有 `worker/lib/account-auth.js` 里提供默认关闭的 QA 专有一次性初始化通道：仅 QA workers.dev origin、需有效影子管理员与用户名、目标核心需证明是未初始化的 QA-only authority 且目标永久 ID 完全一致。不能复制正式密码/哈希、不允许生产域名初始化，不能接受目标核心的 Cookie，初始化后重新登录 QA。
- **前端**：`account/bootstrap.js` 仅在服务器明确 `qaSetupAllowed=true` 时允许委托模式初始化，否则原有拒绝规则保留；QA 初始化成功后回登录页而非假装已经有管理员登录会话。`account/bootstrap.html` 为 QA 显示与旧 `mao` Preview 不同的配置说明，提示不得修改正式密钥。
- **验证**：独立 Node v22.16.0 从提交的 `qa-identity-bootstrap.js` + 新回归 `tests/qa-identity-bootstrap.test.mjs` 实测 **8/8 PASS**；加既有账号安全与网关探测子集 **18/18 PASS**。GitHub Blob 与隔离环境文件严格一致：`1a30c1edc13cc9327aa83348b4cbba4160517e52`、`7f5cc0d1bdf9450c395cddd719783ce55cb34818`。`account/bootstrap.js` V8 只做语法解析成功。`npm ci`/整仓 Node/Vite/Chromium **NOT RUN**。
- **部署边界**：所有 QA 初始化配置和后端代码此刻均**未部署**，新标志默认关闭；Cloudflare 账号/库/Worker/Secrets 没有写入。配置与验收精确步骤见 `docs/engineering/QA_ISOLATED_IDENTITY_20261116.md`。不得为测试而改正式账号，不能因 GitHub Actions 无 runner 就绕过构建。
- **下一步**：在可信完整工程环境做编译、账号与 PWA 浏览器测试；先核验唯一 QA 的 Service Binding 指向独立 `maomao-identity-core`，只在 QA-only 环境配置凭据和空库 founder ID，单次初始化后关闭 setup 标志，保留影子账号 ID 对应的现有测试数据，并由用户真实验收。

## 2026-11-16｜现有唯一 QA 的直接发布入口（不使用 Cloudflare Builds）

- **目标**：让已含 #290 的 #299 完整候选有一条可执行的真实测试→原 QA 发布路径，不新建 PR、QA Worker 或正式版部署。
- **已提交**：`wrangler.qa.jsonc`（唯一 QA `maomao-aw-qa-20261114`，保留原 `CLOUD_DB` 类，`AI`、`ASSETS` 与 QA 运行变量，隔离身份服务绑定 `maomao-identity-core`）；`wrangler.qa-identity-core.jsonc`（仅现有隔离身份 Worker，设定 QA-only founder ID，无前端 assets）；`scripts/qa-direct-release.mjs`；`npm run qa:release:check` 和 `npm run qa:release:deploy`；`docs/engineering/QA_ISOLATED_IDENTITY_20261116.md` 追加执行说明。
- **脚本安全门禁**：必须是原 #299 分支且工作树干净；真实执行 `npm ci`、账号、账号番外整合、教程、聊天、PWA、Vite 及 Chromium 浏览器烟测。测试有失败即停止。发布还要求专门确认变量、Cloudflare QA-only 密钥已配置、QA/core 的 Durable Object namespace 与原管理员 001 唯一 active 身份只读校验通过。脚本绝不使用 `wrangler.jsonc` / `wrangler.app.jsonc` 正式目标。
- **静态验证**：实际 GitHub 原分支读回两份独立 Wrangler 配置、发布脚本及 package.json，10/10 项目标、绑定、配置、安全检查匹配，且发布脚本已经过 V8 语法解析（去除 ESM import 用于语法验证）。**这不是完整 Node/Vite/Chromium 运行结果**。
- **尚未实际发布**：本对话执行环境没有完整私有仓库/Node 依赖，无法执行新发布脚本；现有独立 `maomao-identity-core` 缺两项全新 QA-only secrets，脚本会 fail-closed。最新 QA Worker 仍是 11 月 14 日部署，**尚不能交付新版真实测试入口**。不要求等待 Cloudflare Workers Builds 额度刷新；应在可运行完整仓库的 Work/Codespaces/可信本地环境执行脚本，按结果修复，再直接 Wrangler 只部署两套 QA Worker。
- **没有执行**：任何 Worker 正式部署、现有 QA 部署、Cloudflare secrets 写入、用户/钱包/聊天/DO 记录改写、main 合并或其他 PR 创建。

## Current work package

- **Owner request:** Identify remaining MAOMAO work, start with low-risk items, and adopt end-to-end execution so the owner does not need to repeatedly say “continue”.
- **Task IDs:** GOV-001, GOV-004
- **Status:** IN PROGRESS
- **Working branch:** `GOV-001-autonomous-execution-and-doc-sync`
- **Base:** `main` at `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`
- **Production safety:** No merge to main, no production deployment, no APK build/update, no secrets configured, no user data modified.

## Verified baseline — 2026-11-11

- Current main is `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`.
- GitHub's recursive tree response is complete (`truncated=false`): 445 tree entries, 89 HTML pages, 112 JS/MJS files, 14 CSS files; tracked blob bytes: 95,744,389.
- Current `chat/chat/chat-detail.html` is 9,463 lines (remeasure before editing).
- `package.json` has multiple specific test scripts, but `npm run lint` is a placeholder that only prints a success string.
- GitHub Actions PR runs for PR #242 and PR #243 are failing. The job-log download returned BlobNotFound and no usable step summaries were available; exact root cause is **NOT VERIFIED**.
- Do not claim browser/device acceptance based only on static source checks.

## Open PRs requiring reconciliation (not automatically mergeable)

- #243 interactive desktop tutorial — PR description/source checks now report 50 step-by-step guides, 29 desktop-app guides and 10 FAQs; real-phone acceptance is not verified. Its latest Tutorial Guide Regression job still failed before any step executed.
- #242 chat beauty preview / chat layout — the unrelated top-right menu experiment has been removed from its branch; do not reintroduce it.
- #148 cloud push infrastructure; #239 server-side model and grouped outbound delivery depends on #148.
- #237 wallet corruption/data-integrity protection currently targets the cloud-autonomous branch as its base.
- Older task PRs include cross-platform CI (#215/#216), date-mode card transparency (#214), forum scroll fixture (#210), Home Indicator (#209), desktop widget-image persistence (#208), PWA cache refresh (#207), Actions trigger cleanup (#206), NPC social (#205), MCP center (#202), font loading (#200), contact groups/Moments (#199), friend chat/QR onboarding (#196/#198), avatar/sticker chain (#188–#192), chat theme package import/export (#187), earlier tutorial (#186), Fate Cabin (#181/#185), forum refresh atomicity (#180), role image preview (#171), and live Worker probes (#159/#160).
- Older PRs may be superseded by later merges or newer branches. Compare each against current main before rebase, cherry-pick, closure, or merge.

## Work completed in this checkpoint

| Item | Status | Evidence |
|---|---|---|
| Refresh CLAUDE facts against current main tree | REVIEW PR #244 | Page count, chat-detail line count, storage/Service Worker wording, `apps/settings` caution, tests/lint note |
| Refresh handbook tree metrics | REVIEW PR #244 | Computed from complete recursive GitHub tree |
| Add continuous execution protocol | REVIEW PR #244 | AGENTS.md, REMEDIATION_BACKLOG.md, AI_HANDOFF_PROMPT.md |
| Create durable cross-session checkpoint | REVIEW PR #244 | This file |

## Next actions

1. PR #244 is open as Draft; review is requested and no merge/deploy is allowed without approval.
2. Continue with GOV-002 read-only app/file/route ownership index, starting from the current 89-page main tree.
3. Inspect small, independent code PRs against current main before deciding whether to port them; do not rebase or merge stale branches blindly.
4. Audit CI-003/CI-004 and the recent failing-runner behavior; only then modify workflow/package scripts.
5. Proceed to data backup and chat work in dependency order after the read-only inventories.

## Resume instruction

On the next turn/session, read this file and the current `AGENTS.md` first. Continue from the earliest unfinished item above. Do not ask the owner to repeat the task or say “continue”; ask only for a genuine approval-boundary decision or missing requirement.


## Daily execution — 2026-11-11 (07:00 Asia/Shanghai)

### Verified repository state
- `main` remains at `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`.
- 38 open PRs; 0 open ordinary Issues.
- Main now contains the multi-bubble/role-media integration commit `b8ac6cc077a5d40ac245469399e90a5565c4aede`, followed by role-scoped gallery image delivery at `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`. PR #184 remains open and its branch is diverged (20 ahead / 16 behind); audit its residual diff before any merge/closure so the already-landed behavior is not duplicated.
- No PR met the required merge conditions in this run. No merge was attempted. PR #238 had already merged before this run at `aafe655342286fa7e68163a25a123228e726cd07`; its associated CI was also unable to execute steps, so the merge does not have verified CI evidence in this snapshot.

### CI and deployment evidence
- All eight latest main workflow runs for `f0cf6c7` (deploy, phone gesture, PWA navigation, chat regression, chat call, font runtime, takeout browser and performance gate) concluded failure. The inspected deploy/chat/PWA/performance jobs all have `logs_url: null` and `steps: null`; no build/test/deploy step was executed or reported. Deploy run #42918127727 is attempt 2.
- PR #243 has since advanced to head `d66d9b7a59b148cddfa13b1361497a07bf573b51` (`fix(test): repair newline in private-gallery tutorial assertion`). Its latest Tutorial Guide Regression run #42923116703 was retried once; the retry again completed as failure with `steps: null` and `logs_url: null`. No tutorial test step executed, so this is still an Actions execution blocker rather than a test result.
- PR #243's eight workflow runs and PR #242's latest workflow runs are failures without executed steps. Treat all related checks as NOT VERIFIED, not as code-test failures or passes.
- Cloudflare account read-only inspection shows Worker `mao` deployment `9ba47808-90b3-4d30-b133-6f0af373a1cc`, version `1a090b6e-1ba9-4661-a9d4-c3c7e2e64fa8` (version number 315), receiving 100% traffic; created 2026-11-10T22:50:38Z. Its metadata has no `workers/commit_sha` annotation. The timestamp is shortly after the main commit, but does not prove the deployed bundle is exactly `f0cf6c7`.
- The configured Worker URL is https://mao.miamor520000.workers.dev. A direct HTTP check from this execution environment could not resolve DNS, so live route availability was not verified here.

### Important branch and dependency findings
- PR #184 multi-bubble replies: 20 commits ahead and 16 behind current main; GitHub reports it is not mergeable. It remains open/Draft.
- PR #148 cloud push: 1,339 commits ahead and 5 behind main; GitHub reports it is not mergeable. It is a very large development stack and must not be merged as one unreviewed unit.
- PR #239 server-side model/grouped delivery is stacked on #148 and compares as 1,395 commits ahead / 5 behind main. Its own PR description says model-provider connectivity, Cloudflare scheduled execution and phone delivery remain unverified; the required server-side model secret is not configured.
- PR #237 wallet integrity work is also stacked on the cloud-autonomous branch; it is not an independent main-based fix.
- PR #244 remains Draft. PRs #245 and #246 are stacked on its branch; do not merge them ahead of the base dependency.
- PR #243 is not Draft, but its CI has not actually run and the phone tutorial/navigation flow has not been verified on a real device.

### Work performed this run
- Re-ran only the tutorial-specific failed workflow for PR #243 to check whether Actions runner allocation had recovered. The retry failed before steps began.
- Updated this execution log on the existing GOV-001 branch so the tutorial inventory and current CI/deployment evidence are no longer stale.
- No application code, secrets, user data, production Worker, or APK was changed.

### Next actions
1. Restore GitHub Actions runner/job execution and obtain real step logs; do not merge on empty/failed checks.
2. Reconcile #184 against current main after CI is available, then run chat reply/bubble regression and browser acceptance.
3. Break the #148/#239 cloud-push stack into reviewable milestones; configure the Worker model secret only through the protected Cloudflare secret mechanism after the user has selected/authorized the provider.
4. Verify the active Worker version against a recorded main SHA and perform a real external route/device check before calling production current.


## Owner task — complete remaining MAOMAO work (2026-11-11, 07:36 Asia/Shanghai)

### Current inventory and verified corrections
- Current main remains `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`; GitHub search currently reports 38 open PRs and 0 open ordinary issues. Open PR count is not equivalent to outstanding feature count; several older branches are superseded or stacked.
- PR #242 (`fix/chat-theme-preview-and-layout`) is based directly on main. Its current diff contains the chat beauty preview, role-target normalization, CSS scope and chat list/detail layout adjustments. It does **not** contain the accidental top-right floating-menu experiment. The existing `#btn-more-menu` behavior was not changed by the current diff. The user's requested bottom composer "+" menu is a separate control and must not be conflated with it.
- PR #243 tutorial catalog covers 29 desktop apps and 50 guide records. Its contract test explicitly checks 11 FAQ entries and the 19 actual composer menu labels: 表情包、奔赴、重玩、位置、纪念日、旁白动作、直播间、音乐、语音通话、视频通话、发红包、转账、图片、语音、名片、送礼物、群投票、群接龙、群通话. Older notes saying 10 FAQs are stale. Tutorial browser/device acceptance remains NOT VERIFIED.
- PR #245 contains the forum-detail Home Indicator hit-target correction and an expanded Playwright test for chat/forum interaction, comment input, navigation, and overflow. The test has not executed in this environment; do not mark the fix accepted until its browser run/device check succeeds.
- PR #246 contains a source-verified inventory of 89 HTML pages and 28 unique launcher destinations plus two static links. It explicitly labels the route/storage cross-module mapping as partial and NOT COMPLETE.
- PR #247 audited only `apps/settings/`: its two legacy CSS files have no in-repo page consumers but are still copied into `dist`. No deletion is safe to claim; external static URL/production artifact behavior is not verified.
- PR #248 replaces the placeholder `npm run lint` with a no-dependency Node syntax checker and adds `test:lint`. It checks JS/MJS/CJS files and executable inline scripts in HTML. The commands have not been executed and CI integration is intentionally pending runner recovery.
- Recent workflow runs for PR #242, #243, #245, and #248 conclude failure with missing job logs/steps. These are NOT VERIFIED test results; available job data has no usable logs. Do not infer test failures in application code or green status.
- PR #148 cloud-push infrastructure remains a large non-mergeable stack; PR #239 server-side model and grouped bubble delivery depends on it. The Worker model secret is not configured, and live scheduler/push delivery remains NOT VERIFIED. Do not configure secrets or deploy without explicit owner approval.
- Multi-bubble and role-media behavior already has implementation on current main; stale PR #184 must be audited against main before any port/merge, not duplicated.

### Execution boundaries and next sequence
1. Keep the user-facing bottom composer "+" menu as the target for any future menu changes. Do not edit top-right conversation settings/menu unless separately requested.
2. Continue low-risk independent items first: review and reconcile GOV-001/004, GOV-002, GOV-003, CI-004, Tutorial, and HOME-INDICATOR-002. Keep stacked PR base dependencies intact.
3. Before changing storage, complete DATA-001/002/005 inventories and backup safety checks. Do not migrate or delete existing user data during this task without an explicit migration/backup approval.
4. Reconcile the already-landed multi-bubble/role-media path against older branches; then address contextual sticker/avatar behavior only where a concrete gap remains.
5. Break cloud-push work into small, reviewable milestones. A code-only PR is not proof of scheduled execution, server model response, OS push delivery, or two-device message persistence.
6. No merge to main, production deployment, APK update, Worker secret configuration, or destructive user-data operation without explicit owner approval.
7. This conversation cannot run after the chat/session is closed. Leave this checkpoint so the next session can resume without asking the owner to repeat the task.


## 2026-11-16 — 番外 PR #299：真实构建门禁的脚本版本契约修复

- **现有任务与归属**：续做番外联合草稿 PR #299，head `integration/account-fanwai-stack-20261115`，base 账号 PR #290；治理 Draft PR #300 仍未合入 main。没有创建新分支、PR、Worker 或测试数据库。
- **已确认的代码错误**：`tests/release-account-assets-gate.test.mjs` 将聊天扩展和番外 JS/CSS 资源查询版本固定为 `20261115`，但当前聊天加载器已更新为 `20261116`，导致真实 `node --test` 的发布资产检查在进入 Vite/Chromium 之前就可能错误失败。
- **本次实际修复**：提交 `4b32f73bed6e11aeeacec5bf0faa9be75b20a4ee`，将三个版本断言改为 `20\\d{6}` 日期结构而不固定特定日期，并校验聊天 HTML 只加载一份 extras、extras 只加载一份番外脚本。没有修改用户数据、聊天功能、生产 Worker 或发布流程。
- **代码级验证**：从 GitHub 读取本次 PR 当前源文件及相关 Worker、账号入口、Vite、发布 workflow，在隔离的 JS 执行器运行 `release-account-assets-gate.test.mjs` 的 **6/6** 同步契约断言，无失败。此项仅为 V8 合同模拟，不是实际 Node CLI 通过。
- **真实执行环境**：本地 Node `v22.16.0`、npm 可用，但当前容器没有挂载 MAOMAO 仓库，`vite`、`playwright` 依赖也未安装。故 `npm ci`、`npm run test:integration:account-fanwai`、`npm run test:fanwai:build-and-browser`：**NOT RUN — NO CHECKED-OUT REPOSITORY**。GitHub Actions runner 已知不可用，未重跑、未新建 CI 流程。
- **后续单一动作**：在可检出目标 SHA 的隔离执行环境按顺序运行现有 Node 联合回归、Vite 构建与 Playwright Chromium 双手机视口烟测；只按实际失败回 PR #299 修复，不把视口模拟当成 Android/iPhone 真机。当前仍为草稿；未合并、未部署、未碰正式账号/管理员/钱包数据。


## 2026-11-16｜番外 PR #299：浏览器安全门禁与删除提交顺序

- **唯一任务**：继续 PR #299 原分支，账号 PR #290 为 base；与其他共享 API、账号、状态栏负责人保持独立。沿用原版 HTML/CSS/JS、索引存档结构及手机「＋」菜单。
- **代码修复**：`de315157` 将 `erase()` 纳入 `episodeWriteQueue`，解决用户暂停/生成收尾后立即删除，晚到的 IndexedDB `put` 覆盖 `delete`、使故事重新出现的竞态。保留原始事务成功/失败语义、内存缓存及账号/角色校验；不迁移任何已有数据。
- **回归**：`e2c1334` 新增第 9 次延迟保存与立即删除的测试，确认晚到保存不会复活已删除番外，也不追加 AI 请求；四套番外/PhoneAPI 源码在 V8 代码测试执行环境 **46/46 PASS**。
- **浏览器验收改进**：`da594b3` 在原本的 Playwright Chromium 本地烟测中加入畸形认证 meta、错账号作用域拒绝挂载两种真实页面路径；`306e18e` 加入 40 条消息生成后的阅读区宽度、横向溢出与底部操作栏位置检查。只用本地合成角色，禁止真实模型/支付/用户数据。烟测新源码语法 **PASS**，真正运行仍 **NOT RUN**。
- **手机缓存版本**：`76bccbe` 和 `c63ac8d` 将聊天页加载链更新到 `20261116fanwai13` → `20261116v13`。现有发布资产合同检查 **6/6 PASS（JS 执行器）**。
- **未执行的验收**：容器可用 Node 22 与 Chromium，但没有此私有仓库可检出的完整本地副本及其 Vite/Playwright 安装，因此本轮 `npm ci`、`npm run build`、`node --test` CLI、`npm run test:fanwai:build-and-browser` 均 **NOT RUN**。未重试已知不可用的 GitHub Actions，未声称浏览器或真机验收通过。
- **边界**：原 PR 继续 Draft，未合并 main、未向唯一 QA 环境部署、未动正式管理员、数据库、Worker 或钱包。下次在可检出分支 SHA 的隔离环境运行已有命令，并只根据真实错误修原 PR；禁止另外开重复测试分支。


## 2026-11-16｜番外：删除确认防重复提交

- **任务/文件归属**：续做原番外联合草稿 PR #299，账号 PR #290 为上游，不新建 PR。只改 `chat/chat/js/chat-fanwai.js`、`tests/chat-fanwai-ui.test.mjs`、聊天缓存版本引用及本日志。
- **实际 Bug 修复**：首次确认删除即设置 `state.deleting`，直到 IndexedDB 事务完成才解除锁；双击确认/等待期间切换其他故事操作不再引发重复删除事务或重复 `episode:deleted`；用户在等待期间收起番外，删除成功后不自动重新打开。仍沿用原 `episodeWriteQueue`，保留原存档格式、账号角色校验、主线聊天与数据库。
- **回归**：新增双确认去重（1 次 delete / 1 次生命周期事件）与事务提交期间收起后不重开两项测试。初次执行时测试错误使用了确认页不存在的关闭按钮；已改为调用真实存在的遮罩关闭入口。此后从 PR 当前源文件在 V8 模拟环境执行番外/PhoneAPI 回归 **48/48 PASS**，资源加载合同 **6/6 PASS**。
- **资源版本**：`chat-extras.js?t=20261116fanwai14` 加载 `chat-fanwai.js?v=20261116v14`，避免手机继续加载旧交互逻辑。
- **实际执行限制**：仍未取得可检出 MAOMAO 全仓库并安装 Vite/Playwright 的执行工作区；真实 `npm ci`、`node --test` CLI、Vite 构建与 Chromium/Android/iPhone 实测 **NOT RUN**。不重试已知不可用 Actions，不把模拟回归冒充真机验收。
- **回滚**：撤销本次小补丁及两处脚本版本变更即可；没有数据库迁移、没有触碰正式账号/钱包、没有合并或部署。下一步仍是在可执行的隔离环境运行已接入的 `test:integration:account-fanwai` 和 `test:fanwai:build-and-browser`，依据真实结果修原 PR。



## 2026-11-16｜番外 G 字头角色 ID 与真实群聊识别修复

- **任务 / 唯一 PR**：PR #299 原 `integration/account-fanwai-stack-20261115`（base #290）；未另建 PR/Worker/数据库。以已存在的 `phone_groups` 与旧群 ID 格式为准，保留当前主线聊天数据和「＋」面板原样。
- **发现的真实代码 Bug**：此前番外用 `/^g/i` 判断群聊，一切以 G/g 开头的普通角色（包括 JSON 导入角色）都会被错误隐藏。现从隔离后的 `phone_groups` 中按完整 ID 比对群聊，继续识别真实 `g + 13 位时间戳` 与旧 `group-*/group_*`；存在格式冲突时优先识别真实角色库，`phone_groups` 中的确切群组仍具有优先权。
- **隔离边界**：只在账号 meta 校验和隔离运行时 ready 之后读取 `phone_groups`，畸形账号标记依然提前拒绝；不修改或覆盖角色、群聊和用户聊天存储。
- **源代码提交**：`767d4909` 实际修复 `chat/chat/js/chat-fanwai.js`；`fa4e4903` 增加 g 开头导入角色真实生成路径、标准/旧/自定义群 ID 与同名碰撞三类测试；`746fbf6a`、`0e4dacae` 更新手机加载版本 `20261116fanwai15` → `20261116v15`。
- **已执行的检查**：从 PR 当前 GitHub 源码经 V8 JS 测试执行器运行番外/PhoneAPI **51/51 PASS**；发布资产加载合同 **6/6 PASS**。二者不等于完整 Node CLI 或真实 Chromium，通过范围仅限对应源代码合同及模拟浏览器行为。
- **未执行**：`npm ci`、完整 `node --test`、Vite 构建、Chromium/Android/iPhone 真机和唯一隔离 QA 均 **NOT RUN**，当前会话没有可供检出的整个仓库和运行时依赖。已知 Actions 限额不重试。
- **回滚**：恢复该函数群聊判定逻辑及测试、对应静态版本即可；无数据迁移、无生产账号/钱包/Worker 变更。继续原 PR 开发，进入后续测试条件时沿用原脚本验收。



## 2026-11-16｜番外：插件接口实际隔离与异步存档切换

- **认领范围**：原番外联合 Draft PR #299，base #290，不另建 PR / Worker / 数据库。复用原手机「＋」菜单、真实 `phone_groups` 和已有番外扩展 API。
- **实修 1（接口隔离）**：此前番外在群聊 ID 检查之前已执行 `global.MAOMAOFanwaiCore` / `global.MAOMAOFanwai` 对外注册，群聊只是隐藏按钮却仍有插件/上下文接口。提交 `4002cacb` 把暴露动作移到账号和会话类型检验之后；无 DOM 的 Node 纯逻辑合同仍保留访问。提交 `dda8b160` 扩展群聊、自定义群聊、旧群 ID、撞 ID 的接口缺席断言，同时确认合法单聊仍可注册插件。
- **实修 2（慢存档覆盖新故事）**：旧目录 `read` 可以在首次创建故事的异步存储期间返回，错把旧故事重新打开。提交 `3c4666b5` 使新建剧情立即令旧 `viewSerial` 失效，同时对 `read` 异步前后增设 `creating / deleting / busy` 与序号一致性门禁；提交 `0fe2adc0` 验证慢范围查询与慢首次 `put` 并发时仍打开用户选中的新剧情、不会改写旧存档。
- **手机资源版本**：`a9604123`、`6a0aa59c` 更新为 `chat-extras.js?t=20261116fanwai16` → `chat-fanwai.js?v=20261116v16`；`b5992a7e` 更新扩展接口契约说明。
- **执行证据**：从原 PR 当前 GitHub 代码输入 V8 JS 测试执行器，番外核心/UI/扩展/PhoneAPI 52/52 PASS；发布资产检查 6/6 PASS，番外 JS 语法校验 PASS。此项不是仓库实际 `node --test`。当前执行环境仍没有可用的 MAOMAO 完整检出/Vite/Playwright 依赖；`npm ci`、Vite、Chromium、Android/iPhone、独立 QA **NOT RUN**。
- **数据与回滚**：没有触碰账号/钱包/生产 Worker/正式 DB，也无数据 schema 迁移。原 PR #299 保持 Draft，未合并未部署。需要回滚时撤销局部番外 JS、测试及版本提交即可；保留角色、群组、番外与主线存档。



## 2026-11-16｜番外：关闭前等待存档回执与恢复 UI

- 原任务与文件归属：继续 `integration/account-fanwai-stack-20261115` / Draft PR #299，账号 #290 为 base。仅调整番外 JS/模拟 UI 回归、手机版本引用与本次日志。
- 定位真实数据风险：原 `pause()` 发起 `persist()` 却不等待结果，`close()` 直接隐藏页面；IndexedDB 失败时，唯一留在当前页面的生成对话可能无法恢复。首次修复后，已有回归揭示初次创建慢保存/旧关闭回调以及删除期间关闭的时序冲突，已逐项修正。
- 代码提交：`38de35f3` 暂停保存回执；`0a04bdb9` 即时版本失效；`d81d34af` 仅拦截真正未存储的当前对话；`dc4c0e60` 拦截旧关闭回调影响新视图；`54b107ba` 允许删除事务期间直接收起不自动重开。新增三类失败/快速重开回归（`f1821bc9`、`57bf8d63`、`bddcca64`）。
- 验证：基于 GitHub 当前 PR 源码，用隔离 V8 测试外壳执行已有四组番外/PhoneAPI 测试 **56/56 PASS**；发布资产加载合同 **6/6 PASS**；改动 JS 语法 PASS。手机加载链版本更新为 `20261116fanwai18` → `20261116v18`。
- 严格边界：本轮**未执行**完整 `npm ci`、真实 `node --test` CLI、`npm run build`、Playwright Chromium、Android/iOS、真实模型或独立 QA；无完整仓库执行副本和相关依赖。未触发 Actions，不修改账号/群聊/主线聊天存储结构、正式数据库/Worker/管理员；无 Schema 迁移。页面被浏览器直接销毁时，异步 IDB 提交仍可能受浏览器限制，需真机 E2E 验证。
- 状态：仍为原 Draft PR #299、未合并 main、未部署；可局部回滚此次改动和缓存版本。后续优先在能检出完整源码的隔离环境运行原 Node/Vite/Chromium 验收命令，再按实际问题回原分支修复。


## 2026-11-16｜番外：未保存对话逃逸路径与安全复制备份

- **唯一任务**：继续 `integration/account-fanwai-stack-20261115` / Draft PR #299，base 现有账号 #290。未新建分支/PR/Worker/数据库，未触碰管理员、钱包、主线消息和正式站。
- **修复的数据风险**：暂停/收起保存失败时已有防护，但 `openPicker()` 直接调用（包括重新点番外入口）与已结束暂停后的 `back` 仍能覆盖唯一未保存的阅读草稿。提交 `947b5998` 将未存储草稿保护下沉至统一目录入口，并阻止从同一份未保存稿开启故事分支；提交 `a0ec6122` 把旧“返回目录重新打开 12 条已保存消息”的回归改为正确的双端状态验收：当前页面保留 24 条内存稿，刷新后的全新页面只允许读到上次实际提交的 12 条。
- **手动恢复**：提交 `1adec92e` 在确实保存失败且有对话时，将“复制当前对话备份”放入隐藏的「···」菜单；仅经用户点击才访问系统剪贴板，不包含 API Key 与角色背景记忆，不自动将未保存内容声称已落盘。提交 `4a1c2a34` 添加主动复制和剪贴板不可用的回归测试。提交 `5af33926` 强化 WebKit 文字长按选取；提交 `f7e7d1dd` 增强现有 CSS 合同。
- **版本链**：`chat-extras.js?t=20261116fanwai19` → `chat-fanwai.js?v=20261116v19` → `chat-fanwai.css?v=20261116softcore6`。原「＋」菜单仅增量加载，未重写聊天。
- **验证事实**：对 GitHub 当前分支源码执行四组 V8 合同/模拟 DOM/API 回归 **58/58 PASS**，当前 release asset 资源合同 **6/6 PASS**。这不等于真实 Node CLI/Vite build/Playwright 或移动真机完成；本执行工作区未检出完整工程/依赖，相关步骤 **NOT RUN**。未重试 GitHub Actions 额度限制。
- **回滚边界**：局部撤回该功能 JS/CSS/回归、缓存版本即可，不需要更改旧存档格式/数据。原 PR 仍 Draft，未部署至固定完整 QA 或正式版。下一步在真实可执行的完整仓库运行既有 `test:integration:account-fanwai` 与 `test:fanwai:build-and-browser`，验证剪贴板权限、手动选取、刷新保存一致性，再由用户在唯一隔离 QA 中实际试玩。

## 2026-11-16｜番外：暂停事件等待持久化成功

- **用户指令：暂停整合与部署，仅继续原任务开发。** 继续 `integration/account-fanwai-stack-20261115` / Draft PR #299，保持 base #290；不合并 main、不触碰现有 QA Worker 或正式版。
- **实修问题**：`pause()` 以前在 `persist()` 提交前先触发 `episode:paused`，可能让扩展把未落盘故事当成已暂停并持久化。提交 `9d3884a8` 改为在保存返回成功、同一故事未切换且版本序号未过期时通知；保存失败不触发成功事件。
- **测试提交**：`1eff17cd` 覆盖成功延迟提交与失败不通知；`23d78af6` 覆盖保存待提交期间续写时旧暂停事件被取消。原四组模拟 UI / 合同 / 扩展 / PhoneAPI **61/61 PASS**。测试通过仅指 V8 隔离执行，不等于 `node --test`、Vite、Chromium 或手机真机，以上仍未跑。
- **缓存**：`0e65b143`、`734a02ca` 更新番外 JS 加载版本至 `20261116v20`，聊天扩展加载版本至 `20261116fanwai20`；未修改旧数据、存储 schema、主线消息、状态栏或钱包。
- **开发阶段**：用户明确不合并；本轮无 QA、生产或数据库操作。下次继续原 PR 开发并执行可用范围内的真实验证。

## 2026-11-16｜番外：记忆偏好读取失败不再污染旧数据

- **原任务**：仅开发 `integration/account-fanwai-stack-20261115` / Draft PR #299，上游 #290，用户明确“不合并、不部署”。按治理 Draft #300 统一规则核对归属，没有创建新分支、PR、Worker 或数据存储。
- **实修 Bug**：原 `loadSettings()` 把 IndexDB 偏好 `get` 失败当作记录缺失，仍设置 `settingsLoaded=true`。用户下一次修改时可能把默认 `memory=none, count=null` 写回旧设置，或者未察觉按错误记忆模式创建番外。提交 `538a7f53` 增加读取成功标志、失败不落盘且可重试；提交 `dd41c363` 阻止偏好未安全读取时产生新故事及模型请求。
- **回归**：`2c757c4f` 增加失败设置读取与成功重试的合成 IndexedDB 场景；`89b3ee1f` 增加未读偏好时不可创建草稿或产生模型调用的断言。当前源文件 V8 隔离执行的番外 UI/核心/扩展/PhoneAPI **62/62 PASS**，发布资源合同 **6/6 PASS**。不把 V8 模拟冒充实际 `node --test`/Vite/Chromium/真机。
- **兼容/版本**：`5d6221fb`、`fe295261` 将手机资源链更新为 `chat-extras.js?t=20261116fanwai21` → `chat-fanwai.js?v=20261116v21`；没有迁移/清理原角色、聊天、世界书、账号、钱包、番外数据。
- **尚未执行**：完整仓库 CLI 测试、`npm ci`、`npm run build`、Playwright Chromium 及 Android/iPhone 真实验收仍 NOT RUN，不能声称 QA 成功。本轮不触碰唯一 QA Worker 或正式版。

## 2026-11-16｜番外 PR #299：保存最新记忆偏好后才开始生成
- **原任务/分支**：唯一联合草稿 PR #299；integration/account-fanwai-stack-20261115（以账号 #290 为 base），治理 Draft #300 尚未合入 main。仅修改已有番外 JS、UI 回归、手机加载缓存版本、番外文档和本日志。
- **实修**：新增 settingsCommittedVersion 和对 settingsWriteQueue 的等待；新故事只有在最新记忆/篇幅偏好写盘成功时才能创建并请求模型。失败后提示用户重新选择以重试。等待期间已切换页面的旧操作不会继续生成；原角色、旧番外、主线消息、账号和钱包不变。
- **代码提交**：e3027586（功能）、4d59a08f（新增 2 项测试）、af6166c7 / de67348e（移动缓存 v22）。
- **实际验证**：从该分支 GitHub 源码在 V8 模拟 DOM/IndexedDB 跑 UI 47/47 PASS；不等于 node --test CLI。npm ci、npm run build、Playwright Chromium、Android/iPhone **NOT RUN — NO FULL REPOSITORY EXECUTION ENVIRONMENT**。不重试已知不可用 Actions。
- **回滚/状态**：仅回滚本轮局部提交和缓存版本；无数据库迁移/生产操作。PR 仍 Draft、未合 main、未部署 QA/正式版。下一步在能完整检出仓库的环境运行 npm run test:integration:account-fanwai 与 npm run test:fanwai:build-and-browser，按真实失败继续在原 PR 修复。

## 2026-11-16｜番外 #299：创建中修改记忆造成实际 AI 上下文错位
- **唯一主 PR/职责**：继续 `integration/account-fanwai-stack-20261115` / Draft PR #299（堆叠 #290），未与其他窗口重复认领，共享账号、钱包、状态栏、生产代码未改。
- **真实代码风险及复现**：在模拟慢速 IndexedDB 初始故事保存时，点击「开始写这篇」后还能改成「不带记忆」，但故事已经缓存原来带记忆的 `contextIds`，可能把角色记忆送进模型。修复前针对性动态回归 FAIL（界面无记忆/请求含角色记忆）。
- **修复**：`5be09648` 创建期间锁定记忆按钮、篇幅和插件上下文控件，并阻止模拟的失效事件修改正在创建的故事；`9ed742ad` 增加延迟存储+三类控件回归；`eaba3e77`、`4cc9f7fa` 更新手机 JS 加载 v23。保存完成或失败均在 finally 解除操作锁，不新增存储键或更改公开插件 API。
- **实际执行证据**：从当前原 PR 源文件在 V8 隔离执行器运行 UI 48/48 PASS、核心/插件/PhoneAPI 17/17 PASS，合计 65/65；这是合成 DOM/IndexedDB 和 V8 的模拟执行，**不是** `node --test` CLI 或 Vite/Chromium/Android/iPhone。完整 `npm ci` / `npm run build` / `test:fanwai:build-and-browser` 仍 NOT RUN — NO FULL REPOSITORY EXECUTION ENVIRONMENT。
- **兼容/回滚/下一步**：无 DB migration，不清理或迁移角色、聊天、番外、记忆、用户账户数据。可回滚本轮局部功能/测试/缓存版本。下一步骤为在完整隔离仓库执行现有 Node + Vite + Chromium 门禁，依据实测结果继续修原 PR；当前未合并 main、未部署 QA 或正式版。

## 2026-11-17｜FEATURE-ENCOUNTER-001：进入现有唯一统一 QA 分支（尚未上线）
- **目标/归属**：继续原邂逅功能 PR #297（Draft），只把既有成果安全接入唯一联合 QA `integration/account-fanwai-stack-20261115` / PR #299（Draft）；不新建测试 Worker、独立项目或 PR，不合并 main。
- **实际提交**：`a51f772d3d13b8484e7b95eab1313ad59c97d8c7`（13 个源码/测试/原角色库与备份接入文件）、`f0990026f0d71fcd9c7af2299a0688d4f4f989a2`（仅首页邂逅入口/默认布局/尊重已移除标记）、`6b02bdea49213400ed6061506ec92e616b441299`（Node/Vite/Playwright 及同 Git HEAD 回执门禁接入原 QA-only 脚本；新增桌面回归断言）。沿用原 PR #297 版本的邂逅引擎、创建角色锁、损坏草稿保护和原角色不覆盖方案。
- **并行改动保护**：保留联合分支原账号及管理员入口、Service Worker 云推送、音乐浏览器验收以及 `scripts/qa-direct-release.mjs --qa-only`；不将旧 `integration/encounter-account-acceptance-20261115` 覆盖新版 QA。
- **本轮已核实**：从 GitHub 提交后联合分支读取的源码，静态确认抽卡路由/桌面放置/角色锁/原角色存储保护/备份前缀/账号隔离和 QA 测试门禁在位。V8 编译 `encounter-engine.js`、`characters-manager.js`、邂逅页面 1 个及首页 6 个内联脚本，全部无语法错误。PR #297 原有 39/39 是交接中提供的**隔离测试**数据，未在本会话作为原生 Node 重新执行。QA 发布脚本是 ESM，不能用 `new Function` 模拟 node 编译。
- **未完成/发布阻塞**：无完整仓库本地检出环境，本轮 **未运行** `npm ci`、原生 `node --test`、`npm run build`、Playwright 三手机宽度及 Android/iPhone 实机验证；**未上传** Cloudflare QA Worker，正式域名、main、管理员和任何数据库均未写动；不能称线上邂逅可测。
- **统一验收下一步**：在真实工程 Codespace 完整检出该分支的最新 HEAD，运行 `npm run qa:release:check`（需既有环境所需的运行依赖），修复实测失败项；满足全部真实 Node/Vite/Playwright/账号门禁后，通过现有 `MAOMAO_QA_DEPLOY_CONFIRM=maomao-aw-qa-20261114 node scripts/qa-direct-release.mjs --qa-only` 只更新唯一 QA Worker，再由用户手机真实体验。先测试版，绝不部署 app.mao520.com 正式版。


## 2026-11-17｜UI-SETTINGS-001 + CLOUD-PUSH-HEADER：顶部紧凑化进入唯一 QA（代码已整合，未发布）
- **用户最新硬性要求**：MAOMAO 手机页面不再绘制第二套时间/网络/电量模拟状态栏；参考用户截图，设置页与云端推送页标题栏轻薄紧凑，不能为了假状态条留下顶部大空白；保留系统原生状态信息。禁止生图。
- **来源与归属**：Settings 原 PR #267、云端推送原 PR #148。代码已按小范围变更移植到现有唯一 QA PR #299 / `integration/account-fanwai-stack-20261115`；不创建新测试站或重复 PR，不直接合并 main。
- **实际源码提交**（按先后顺序）：`2be91f627d76e7ea6a743a0b111ad6168245ba94`（仅将设置首页 compact CSS 追加至原样式）、`192d4707e251c965e4517e4d994447d35e9b0666`（设置页 body 专属作用域 class）、`79b0a8bbbdbafed9bd2a0c002b99e2df2724557b`（云端推送页面收窄顶部与折叠说明，保持 QA 真实诊断文案与所有控件）、`a1ab657f2ef93ebdf870a8455ac11ae2c856347f` 与 `fc7e6c6c0e91f5b2c971f13cfc3cd077a2ea9713`（两个原生 Node 回归测试文件）。
- **保护边界**：这 5 次提交自原 QA head `6521e43e` 的比较只触及 `settings/css/settings.css`、`settings/settings.html`、`settings/cloud-push.html` 和两份新测试。Settings scoped to `body.settings-home`，不会对其他共用 CSS 的设置子页全局施加紧凑布局；保留原账号跳转、备份、API 面板；Cloud 保留 QA 的 `cloudReadinessCheck`、`cloudLocalTestRow`、`cloudTestRow`、`cloudContextSharingToggle` 等控件，保留云端 AI 生成未就绪的真实警示。未改 Worker、SW、推送凭据、管理员/真实聊天/数据库 schema。
- **核对证据**：通过连接的 GitHub 读取最终 QA 文件与比较五个提交，针对页面/作用域/开关/说明/平衡标签/测试文件/业务不回退共 **18/18 静态断言 PASS**；不是 Node CLI、Vite 或真实 Chromium。仓库内待执行的重点命令：`node --test tests/settings-header-compact.test.mjs tests/cloud-push-header-compact.test.mjs tests/qa-cloud-settings-integration.test.mjs`；之后 `npm run build`、QA release gate 与 375/390/430 浏览器/安卓/iOS 实机检查。
- **部署状态与下一步**：连接的 Cloudflare 只读核查确认 `preview.mao520.com` 绑定 `maomao-aw-qa-20261114`，核对时最近已知部署为 `2026-11-16T21:19:39Z`，**早于上述 UI 提交**；截至本记录，没有新 UI 代码的 QA 部署成功回执，故标 `QA_CODE_INTEGRATED / NODE_NOT_RUN / BROWSER_NOT_RUN / QA_NOT_DEPLOYED / USER_NOT_ACCEPTED`。必须在完整工程环境执行真实 Node/Vite/浏览器测试，通过后原地部署同一 QA 并保留旧 QA 数据，由用户验收。正式版保持原样，等待单独许可。
- **回退**：仅回退上述局部页面样式、`body` class 与测试文件即可；没有任何数据迁移或用户数据删除。


### 同日最终 UI 加固补充：不止隐藏，而是移除假状态栏 DOM
- QA 原来还保留 3 个实际模拟条：`settings/settings.html` 主页面、同文件的 `#api-panel` 弹层、`settings/cloud-push.html`。已直接移除 3 处完整的 `09:41`、网络/电量模拟 DOM，未触碰操作系统真实栏。为 API 弹层新增独立紧凑 `#api-panel > .header` 样式，避免删除假条后仍保留 56px 顶部空白；更新两个回归测试，明确要求 HTML 不得再次引入 `<div class="status-bar">`。原功能 PR #267、#148 均同步修复，避免后续合入时回流。
- 本轮 QA 尾部提交：`917c2f05`、`7f841282`、`bdd12982`、`3dc9af29`、`f2e70fe1`，按文件移除/样式/测试提交，未修改 worker/sw/账号/DB。最新 QA 源码 GitHub 回读新增 **15/15 静态断言 PASS**，包括三个条全部消失、API 弹层收窄、所有 QA 推送控件与原入口保留、差异文件仅在授权范围；并不代表 `node --test`、构建、Chromium 或手机验收已经执行。
- **状态保持**：`QA_CODE_INTEGRATED`；完整 Node/Vite/浏览器测试与 QA 更新部署仍是 `NOT RUN / NOT DEPLOYED`。所有提交都在唯一 QA 分支中，不触碰正式域名/正式库。


## 2026-11-17｜设置/云推送精修：真实手机视口浏览器核验（局部 HTML/CSS，不等于全应用 E2E）
- **原分支**：QA #299 `integration/account-fanwai-stack-20261115`。继此前 3 处假状态栏 DOM 全部移除，继续精简云推送首屏：将原 QA 长状态提示移入「关于云端推送 · 后台 AI 未就绪」原生 `<details>`，将不可用的功能事实保留在用户可以展开的提示里。对应 QA 文件提交 `19d28ac016018834147a7a7269628fd114d21bc0`，契约测试修改 `66b16e128174215bf99e463f29cbdac7da8093d6`。
- **真实浏览器执行方式**：Cloudflare Browser Rendering API `POST /browser-rendering/content`，读取当前 GitHub QA 分支 HTML/CSS、`shared/css/mobile-fit.css`，在无用户数据的 HTML 页面中内联原 CSS，去除应用对云端/账户的脚本，以 375/390/430px 手机视口渲染并运行 DOM 几何/原生 `details` 点击检查。这是**真实 Chromium 引擎对当前样式/DOM 的独立渲染**，不是全量 PWA、认证、真实 API、Service Worker、构建产物或 Android/iPhone 实机集成测试；这些仍需单独验收。
- **有效结果**：Settings 375px：header 62px，首卡 top 94px，无模拟状态条，无横向溢出，内部可滚动；Settings 390px：header 62px，首卡 top 94px，原设置入口存在；Settings 430px：主页 header 62px，内嵌 API 面板 header 59px，点击 API 设置可展开、按返回按钮可关闭，无模拟条及横向溢出。云端推送 390px（优化说明前）：header 62px，首卡 top 200px，`details` 关闭，原 QA 控件存在；据此进一步压缩说明。**优化后的云端推送 430px**：header 62px，首卡 top 143px，纵向可滚动，无横向溢出/模拟条，说明入口可展开及再次关闭，含完整「后台 AI 未就绪」提示，测试推送/本机通知自检/角色授权/就绪检查控件均存在。
- **无效检查不计 PASS**：Cloudflare 浏览器 6 条批量请求中部分遇到 HTTP 429 频率限制，未执行的尺寸不计通过；云推送优化后 375/390px 等待独立验证。现有局部浏览器证据不能替代完整工程 `npm ci`、`node --test`、`npm run build`、Playwright 集成和真机触摸验收，相关项仍 **NOT RUN / NOT VERIFIED**。
- **生产与测试边界**：只读核查 QA Worker `maomao-aw-qa-20261114` 最新部署仍为 `2026-11-16T21:19:39.507439Z` / version `597166f2-4e59-48d3-9046-10f517cd7dd0`，早于 UI 源码更改。**新版尚未部署 `preview.mao520.com`**，用户实机不可验这份最新样式；不能宣布已交付。正式版、管理员永久 ID、数据库、已有 QA 数据与 secret 均未修改。
- **剩余最短路径**：在完整工程检出最新 QA HEAD 后执行 `node --test tests/settings-header-compact.test.mjs tests/cloud-push-header-compact.test.mjs tests/qa-cloud-settings-integration.test.mjs`，再通过原 `scripts/qa-direct-release.mjs` 的完整 Node/Vite/Chromium/身份/资产发布门禁，按已核实配置仅将成功构建的新静态资源更新到唯一 QA，回读部署 version/SHAs，并由用户手机验收顶部；不能通过浏览器局部证据跳过这些步骤。不要触发 GitHub Actions 无额度构建。


### 真实浏览器补测完成（同日）
- Cloudflare Browser Rendering 继续单条执行以避开浏览器并发限流：**云推送最终紧凑版** 375、390、430px 三个视口，header 均 62px，首设置卡片 top 均 143px，0 假状态栏、0 横向溢出，纵向滚动正常；三档入口都保留「后台 AI 未就绪」醒目摘要。430px 已实际点击原生 disclosure 展开及收回，均 PASS。
- Settings 375、390px header 62px、首卡 top 94px，430px 首页 header 62px/内嵌 API header 59px，点击 API 行成功打开且返回按钮成功关闭；三个视口均无假状态栏、横向溢出，主设置区仍可滚动。这是 GitHub QA 分支当前 HTML/CSS 加上项目 mobile-fit 的 **浏览器渲染/局部交互核验完成**，不涉及业务脚本执行。
- 当前视觉页面 **SOURCE_BROWSER_LAYOUT_PASS**；整体工程依旧 `NODE_BUILD_NOT_RUN / QA_NOT_DEPLOYED / USER_QA_PENDING`。不允许据此宣布完整部署交付。


## CHAT-WORLDBOOK-001 · Integrate worldbook dual-binding into latest sole QA source (2026-11-19)

**Source of truth:** latest `integration/account-fanwai-stack-20261115` QA HEAD at integration start `0f8235e04a6ecd9ee5e2b710ea3de1b5dcf79c9d`. Dev source PR #307 was reviewed but not copied as an entire old QA page. Integration staged on `CHAT-WORLDBOOK-001/qa-latest-integration-20261119` as a direct descendant of the existing QA HEAD, with no new QA site.

**New user-visible behavior:**
- Character editor and chat settings read and save a common effective worldbook ID set; save either side updates the other. Old `worldBookIds`, `chat_worldbooks_<id>` arrays and legacy objects remain compatible. Explicit empty selection stays empty; missing book IDs are retained rather than deleted by an unrelated edit.
- Both open pages handle cross-tab `storage` events: reflect the latest mounts when not editing, preserve an in-progress selection, reject conflicting saves instead of overwriting another tab.
- Latest QA chat persona/group/hidden-game policy remains intact. Actual main chat request filters the current speaker's private books, group's explicit mounts and applicable historic global defaults. Damaged bindings stop before AI request, and already-saved messages use the existing failed-bubble/retry path.
- `PhoneContext` uses a bridge when available with backward-compatible read-only role/worldbook fallback. No role IDs, history, API settings, account model, group secrets, candidate story data or production bindings changed.
- `sw.js` cache version increments v252 -> v253 and pre-caches `role-worldbook-bindings.js?v=20261119-qa1`.

**Actual verification:** 16/16 static integration and JS syntax assertions on current integration source; 20/20 cases from the committed Node test file run by a V8 `node:test`-compatible shim, including the actual latest QA prompt block; separate prompt content/error simulation found 9/10 passing on its first pass, with the single miss caused by a mistaken expectation that global defaults stay visible after an explicit saved mount. Corrected expected legacy union matches the bridge, and the comprehensive 20-case suite passes. **No real Node CLI runner or Vite build, Chromium, Android/iOS, paid AI request, or QA domain deployment has run here.**

**Actual Cloudflare read-only check:** existing `maomao-aw-qa-20261114` latest live version identified as `2dff7092-4c8d-4267-bb83-80efb85511cf` from 2026-11-18 12:58:57 UTC (as of this check). Cloudflare Workers Builds build-minute limit is reached until its reported Nov 30 refresh; configured QA Build trigger is `MAOMAO sole QA — manual validation build, deploy paused`, with deploy command intentionally set to an echo. **It must not be used to claim a QA deployment.** The existing true QA deploy is `scripts/qa-direct-release.mjs --qa-only` run from a full authorized Node 22 checkout after its complete test and account preflight gates; this session's runtime does not contain the repository checkout/dependencies. Do not deploy without the full suite and expected Cloudflare build receipt, do not change production or identity core.

**Status:** QA integration source candidate only, until the latest QA ref fast-forward and complete release verification. The real owner test URL is still `https://preview.mao520.com`. Do not report browser availability of this worldbook change until its `qa-build-receipt.json` matches the deployed QA Git SHA.


## 2026-11-19｜DATA-008｜自动联系／自动追问原子落库 · 唯一 QA 增量候选

- 起点：原 #299 HEAD `bba964b22b46f5f66cb8f1fa27f05f547faef5a3`；原需求/实现来源 #305。只在 `shared/js/chat-notifier.js` 迁移后台自动写入。保留已在 QA 的 `ChatHistoryAtomic`、人设/世界书绑定、群聊私密数据、聊天主发送接口，不使用 #305 中尚未融合的旧世界书 prompt 实现覆盖 QA。
- 主动联系、私聊和群聊的自动追问使用现有共享 Web Lock 内的 `ChatHistoryAtomic.appendIf`，在锁内重新核对最新对话锚点、启用开关和页面可见性。原始聊天主键不可读、缺少锁或账号 scope 未准备好时在发起计费请求前停止。禁止回退为整份旧历史覆盖。群内私密消息不参与自动追问上下文。
- 增加 `tests/chat-history-atomic.test.mjs` 26 项回归并接入 `test:chat:contract`；更新 SW v256→v257 和已有通知器在 SW、聊天详情与导航内的静态引用，原账号 SW 安全策略未改。
- 此记录写入时状态：**独立 staging 分支候选，原生 Node/Vite/Chromium/唯一 QA-only Cloudflare 发布 NOT VERIFIED**。下一步：回读源码、快进原 #299 QA、封闭完整验收，通过后只更新原 QA Worker，验证 `preview.mao520.com/qa-build-receipt.json`、Cloudflare 100% 版本和身份核心不变。正式版、main 和正式数据库不触碰。


## 2026-11-19｜QA-001 / 群聊人物身份漂移：截图反馈修复候选

- 用户真机测试群聊截屏：名为「洛景辞」的群成员面对「有没有人想玩游戏」自称人工智能，提供编号的文字游戏服务菜单、粗体 Markdown，违背角色扮演的自然聊天体验。截图仅作问题复现描述，不保存其真实对话内容至仓库。
- 原 QA 来源：PR #299，起点 `e7ef707c6a82c22b9713992e50d3f7c2808a81f2`。旧代码已在人设、世界书、全局协议、群发言成员上做请求前校验，但生成后未核对是否回到通用聊天 AI 身份。不得把这判成角色数据未加载的既定事实。
- 变更范围：`shared/js/phone/chat-role-context.js` 仅增纯策略 `validateGroupOnlineReply`，对普通人物明确自称聊天机器人/AI、未经要求的长篇编号服务菜单拒绝写入；明确数字生命保留原设定，允许正常讨论 AI 或应用户要求列清单；不删除旧消息或改写用户人设。现有群聊发送页的完整角色/协议/世界书请求链路保留，增加最后一层自然群聊提示，并在处理群功能标记与写入消息**之前**拦截违规回复。正常群聊仍使用原有流式气泡，检测到明确跳出人设的部分流式文本时即时清除临时显示和未完成快照；最终完整回复须再次通过校验才能落库，不额外偷偷进行一次计费 API 重试。线下群聊、单聊、正式账号/数据库、旧消息格式不动。
- `tests/group-persona-memory-audit.test.mjs` 新增 3 项回归；聊天页引用新策略版本，SW v257→v258 且新增静态缓存资源，账号登录页安全缓存逻辑保留。
- 状态：本条为**待验收**修复。原生 Node、Vite、Chromium、唯一 QA-only 发布和 Android/iPhone 真机尚未在本条记录时确认。发布前必须按原 `docs/engineering/QA_TEST_RELEASE_RUNBOOK.md` 完整验证，成功后回查固定 SHA、100% Cloudflare 流量、身份核心连续性。

- **回归诊断补充**：统一 QA 第 17 道全量 Node 测试初次失败，保密隔离分类定位旧版静态断言在 `tests/chat-continue-button.test.mjs`、`tests/chat-persona-source-contract.test.mjs`；已增量同步新脚本版本及手动继续合同。另发现 `tests/group-chat-invite-e2e.test.mjs` 的浏览器真实显示回归：此前完全隐藏群流式正文，会跳过既有临时气泡创建，导致成功模型回复未按原页面链路显示。现已撤回这个广泛抑制，仅对确定跑偏的片段清空显示，保留完整正常流式 DOM 生命周期。此修复需再跑真实 Chromium 与完整 QA-only 发布门禁，不提前宣称通过。


## 2026-11-19｜DATA-008 / CHAT-HISTORY-001｜P0 主聊天发送会话锁保护 · QA 候选

- 基于唯一 QA #299 `d6664ea8212fc4a44277939b47f1e3599597bec0`，定向移植原 #282 的 `appendChatSafely` / `replaceChatSafely` 适配层；仅迁移普通用户消息、屏蔽状态消息、缺少 API Key 时的用户消息及提示为 `ChatHistoryAtomic.appendManyIf` 会话独占锁提交。不把 #282 旧版完整聊天页覆盖到 QA。
- 常规发送持久化成功后重新读取最新对话快照再组装 AI 上下文；保存失败仍保留输入、引用与旧记录。拒绝无锁浏览器、损坏的原始 JSON、账号 scope 不匹配等风险，不退回旧全量覆盖。
- 聊天页面提前加载 QA 已存在的 `chat-history-atomic.js?v=20261118v3`；新增 `tests/chat-primary-send-lock.test.mjs`（含并发 2000 条富消息、修改冲突、坏数据与锁缺失及源码入口覆盖）并接入 `test:chat:contract`；SW 版本仅增量 v258→v259，不动认证网络优先策略及任何账号/世界书/角色数据键。
- **此记录时状态：仅 QA 派生工作分支，不代表完整验收或发布成功**。下一步原隔离执行器完整 Node/Vite/Chromium 验证并按既有 QA-only 发布手册核实源提交、Worker 流量、身份核心及 `preview.mao520.com` 同源回执。
- 未迁移的 AI 最终回复、群互动、图片/转发/编辑/清空仍有独立保护范围，应逐项测试合入；本次不能宣称 #282 全部完成。


### 2026-11-19｜P0 发送保护全量测试定位与修复（续）

- 受限唯一 QA 验证 #44483703226 在原安全门禁第 17/19 项（完整 `node --test --test-concurrency=1`）未通过，前 16 项（专项/构建/Chromium）通过，不准直接发布。
- 在私有隔离环境按保密策略只输出失败文件编号，诊断 #44486630038 确认 **7 条失败全部来自现有 `tests/forum-chat-blockers.test.mjs`**。该测试仍将真实 `sendMsg` 片段按同步 `saveMessages` 提取执行，新增受保护发送改为 `await appendChatSafely` 后导致七条旧夹具无法执行异步分支；不是七项独立用户数据损坏。
- 定向维护该测试文件：真实 `sendMsg` 源片段仍逐项执行，六项缺 API 与一项被拉黑消息断言保留，夹具改成 async 并模拟按最新已落库快照追加，覆盖失败不清空输入、不显示未存错误、稳定 mid 不重复、无新消息不积累错误、引用保持。未修改原版正式功能，没有移除或跳过测试。
- 此记录时新提交**尚未完成完整 Node/Vite/Chromium 重新验证**，因此不能称本次 QA 已发布。须经过原封闭完整验证成功后才能启用 QA-only 发布。


## 2026-11-19｜CHAT-HISTORY-001 / DATA-008｜多选删除消息并发保护 · 唯一 QA 候选

- 基线：原唯一 QA #299 `23821dea67a92e4c970bf7389751eb1b05a5d448`；来源：#282（`fix/chat-primary-history-precedence-20261114`）经过原文件比对。
- **只**将聊天详情页 `selectDeleteBtn` 多选删除操作改为使用现有 `replaceChatSafely(originalSnapshot, keep)`，在会话独占锁内检验历史完整快照。其他标签页新消息插入、损坏主存储、锁缺失、账号范围不匹配、容量不足，均拒绝删除而不清理图片引用；成功后重新读取已持久化的历史再渲染，避免错误显示旧快照。
- 不替换整个聊天页面、`phone_storage.js` 或删除其他会话内容；保留账号/persona/世界书/记忆、消息 mid、图片仓库引用。新增 `tests/chat-selection-delete-atomic.test.mjs` 7 个针对真实源 handler 与原原子模块的回归，纳入 `test:chat:contract`；PWA v259→v260 只增静态缓存版本，不调整安全缓存策略。
- **当前记录状态：仅 staging 分支。Node/Vite/Chromium 完整验证、实际 QA-only 发布、Android/iPhone 真机均 NOT VERIFIED。** 遵循 `docs/engineering/QA_TEST_RELEASE_RUNBOOK.md`，整合唯一 QA 后通过原隔离执行器测试，不允许漏掉第 17 项完整回归；通过后发布原 Worker 并核对 `preview.mao520.com/qa-build-receipt.json`、Cloudflare 100% 和身份核心未重部署。
- 后续 #282/#305 主消息图片、转发、线下聊天编辑及其他全量写入者仍按原 PR 分项治理，不能将本项视为全系统绝对原子写入。


### 2026-11-19｜多选删除完整聊天合约回归定位与修正

- 原唯一 QA 候选 `7fa607d14faf16c5c1abdf7e711d081a4b44fba6` 的隔离验证 `44495269090` 在原门禁 6/19 `npm run test:chat:contract` 失败，不允许发布。新增 `tests/chat-selection-delete-atomic.test.mjs` 7/7 单项在隔离 Runner 运行 `44495623055` 中真实 PASS。
- 追查发现既有 `tests/chat-image-vision.test.mjs` 的「删除图片仅在保存成功后释放引用」用例将**单条删除和多选删除都固定要求旧同步 `saveMessages`**。多选删除已改为更安全的会话锁 `replaceChatSafely(originalSnapshot, keep)`，旧源代码字符串断言与真实行为不兼容。
- 本轮只细化该原有合约：单条删除仍必须验证原保存门禁，多选删除必须验证新的异步锁保存门禁；两路均保留「保存失败不释放图片资源」及「成功保存后清理引用」的原测试目标。没有删测试、跳过门禁、放宽存储安全，也没有更改聊天运行时代码。
- **待重新完整 Node/Vite/Chromium 验证、再 QA-only 部署。** 不将失败候选冒充已发布。

## 2026-11-19｜CHAT-RP-001｜单聊角色冒充 AI 客服 · 手机 QA 待验候选

- 用户真机截图：普通单聊角色自称“人工智能 / 专属聊天搭子”，且反复输出客服式问候。现有唯一 QA 已在出站模型上下文校验保存人设、世界书与全局协议，历史错误回复也会在单聊模型上下文中过滤；问题出在 **群聊有流式及落库前身份拦截，单聊缺少相同闭环**。
- 从 #299 当前基线 `7060d2bd32e346513518c0e8ef9398afe817b6d9` 局部修改 `shared/js/phone/chat-role-context.js` 和 `chat/chat/chat-detail.html`：新增纯函数 `validateDirectOnlineReply`，只拒绝普通角色明显冒认 AI/模型/客服身份；真实数字生命或自定义机器人角色保留本人设定。单聊流式实时显示与最终落库前均执行角色审核，失败清理临时消息并提示手动重试；不额外收费重试，不回写、删除或纠正任何已存历史。
- 仅调整 SW 缓存号 v260→v261 与 `chat-role-context` 资源查询版本；保留群聊守卫、世界书/全局协议请求校验、线下剧情、账号安全及图片/转账/记忆后置副作用。新增 `tests/chat-direct-online-identity-guard.test.mjs` 6 项并接入原 `test:chat:contract`，同步修正群聊历史资源版本断言。
- **当前仅为待验证候选：未完成完整 Node/Vite/Chromium，也未部署。** 必须按原 `docs/engineering/QA_TEST_RELEASE_RUNBOOK.md` 验证并 QA-only 发布，独立复核同源 sourceCommit 与身份核心不变。正式版、main、正式数据库、管理员 001 均不涉及。


## 2026-11-19｜CHAT-WORLDBOOK-001｜线下两种聊天模式和线上世界书绑定统一（待 QA 门禁）

- 唯一 QA #299 基线：`82befda4afb717c29914f8f487ea4b4678c246cf`。当时另一条 `CHAT-RP-001` 私聊人设纠偏 QA-only 验证/发布正在运行，故先在独立任务分支小步修复，暂不抢写 #299 或触碰 Cloudflare。
- **定位的具体数据入口不一致**：线上聊天经 `RoleWorldbookBindings.filterBooks` 按用户明确选中/取消、旧格式和禁用状态读取；但 `MAOMAOChatRoleContext.buildSavedSourceEnvelope`（用于 `chat/date/date.html` 与 `chat/date/journey.html`）仍直接拼旧角色 `worldBookIds` 与 `chat_worldbooks_<id>`，会把显式取消或 `enabled:false` 的旧局部书重新注入线下 AI，造成页面间对同一绑定的不同理解。
- 改为在线下角色上下文里调用**同一个共享绑定桥**读取允许的书，再按原来的触发词/概率/禁用语义构建内容；读取失败/模块缺失时在模型请求前拒绝，不以空白通用 AI 回复冒充设定已加载。线上、角色编辑器、群聊现有路径完全不改；所有角色、世界书、协议及聊天历史原始数据不改写。
- 两个原线下 HTML 在原共享角色上下文前按顺序加载已有桥，更新角色脚本版本；SW 仅递增原 shell v262→v263 并增加已有模块的新离线缓存 URL，保留登录/身份核心安全策略。
- 新增 `tests/offline-worldbook-binding-parity.test.mjs` 8 组真实模块 Node VM 行为与页面接线断言，纳入现有 `test:chat:contract`；覆盖明确解绑、禁用对象、旧全局默认、跨角色隔离、触发词、损坏数据拒发、缺桥拒发与两个线下页的脚本引用。
- 当前状态：**独立 QA 派生 staging 分支，尚未运行原生 Node/Vite/Chromium 全套门禁，尚未合入唯一 QA，未发布**。必须等待并行发布结束、比对当时最新 #299 HEAD 后再做安全快进；随后完整测试并 QA-only 发布且核对同源回执与账号身份核心不变。**不要虚报用户现有手机链接已经包含这次补丁。**

## 2026-11-20｜CHAT-PARSER-001｜全局 AI 回复格式识别共享层

- 原唯一 QA #299 起点：303d3e025ede6b5bd068459a00047b55424457f7；独立任务 PR #308，代码快照 7039afb10d4abddb663ff51d78cc371aa045b956。只更新模型输出解释层和共享脚本加载，不改人设/世界书/聊天数据、主题、账号后端或正式环境。
- 新公共模块 shared/js/phone/ai-response-parser.js 将三个模式独立：严格 JSON（非法数据不得冒充成功）、正常聊天正文（仅解包确实结构化的完整文本）、面对面回复候选（唯一允许原文 Markdown 兜底）。普通聊天、群聊、多气泡、重新生成共用新回复处理；旧历史渲染和流中断保文未改。
- chat/date/date.html 将已测试的 150 行健壮函数移入共享模块，保留小型兼容包装；chat/date/journey.html 复用 JSON 提取但仍严格校验 4 条；PhoneAPI.completeJSON 与各已有 API 入口使用严格解析器，主动联系可按需先加载依赖。
- 浏览器页面只新增共享脚本标签（多数仅 1 处引用），不改 UI/CSS、钱包数据格式、SW、安全配置或 Worker。
- 独立专项 Node 真实隔离测试：44703025637、44703616046 均 PASS。原 QA TESTS 定义的完整 Node/Vite/Chromium 逐项门禁在固定代码快照上执行：44703782100 PASS。相关记录在 Bella0960/web-runtime-lab Actions。
- 本条记录时 QA #299 尚未整合新解析器、Cloudflare 未更新、Android/iOS 真机未验收；最终整合后需要对原 QA 新提交完整复测，且仅通过既有 QA-only 发布路径，核对同源构建回执和身份核心不变。

## 2026-11-20｜MUSIC-IMPORT-003｜Android 文件选择器音频空文件误判

- 本任务从唯一 QA #299 `818753615da5ea88b719587d3bc65ce21ff39a8e` 创建独立分支 `task/MUSIC-IMPORT-003-android-picker-read-20261120`，仅修改 `music/music.html` 的格式探测及导入处理，以及已有 `tests/music-extensionless-import.test.mjs`。不修改主题、聊天、音频 UI、音乐数据键、IndexedDB schema 或正式环境。
- Android 文件名可能是纯数字且 `size:0` 或缺失；旧版直接返回 `reason: empty`。新增实际字节探测与受限重试（`arrayBuffer` / `FileReader`），并区分空数据与读取错误。正常正数大小保持仅抽取 256 字节文件头。异常选择器以实际读取内容重建 Blob，用真实大小存入既有 IndexedDB；持久化前拒绝空 Blob，原目录与旧曲目不被改写。
- 测试：原 `tests/music-extensionless-import.test.mjs` 扩展实际零字节误报、FileReader 恢复、重试、空文件、权限错误、数字文件名、存储回滚；连同 `tests/music-data-integrity.test.mjs` 在封闭公共隔离执行器通过：[运行 #44708572456](https://github.com/Bella0960/web-runtime-lab/actions/runs/44708572456) PASS（固定功能代码 `867ce2e3946542f5adcca3a83f6a131b5d259411`）。
- 当前仅为**独立任务代码和专项 Node 回归通过**；完整 Node/Vite/Chromium、真实 Android/iPhone 文件选择器与 QA-only 版本发布均**未验收**。禁止将此状态称作手机已修复；下一步审核 PR 并按原完整门禁后方可合入 QA 和部署。

## 2026-11-20｜MUSIC-IMPORT-004｜安卓受保护文件容错提示

- 手机真实问题：`SettingsClipRings` 一类可能受系统保护的文件来源出现 `音频读取失败：1000133976`。仅以用户描述推测 Scoped Storage，不能仅凭文件名绝对证明权限拒绝。
- 基于唯一 QA #299 `b9558fb349776ba338d222b868877410d1289e6f` 创建独立分支 `task/MUSIC-IMPORT-004-protected-file-notice-20261120`。仅修改 `music/music.html` 的文件探测读取超时、读取异常后提醒与批量跳过；已有 `tests/music-extensionless-import.test.mjs` 新增异常抛出、连续文件、受保护文件重复提示去重、悬而未决的读取超时的测试；不改音乐库数据存储、聊天、UI 主题、账号、Worker 或正式版。
- 受保护文件读取拒绝会显示不带技术错误码的友好提示，建议复制/移动到普通手机本地存储「下载」目录，允许重新选文件；再次尝试不修改旧歌曲。受限公共测试运行 [#44711875620](https://github.com/Bella0960/web-runtime-lab/actions/runs/44711875620) **专项 PASS**；完整 Node/Vite/Chromium、QA-only 正式发布与真机「下载」MP3 测试仍以稍后真实记录为准。

## 2026-11-20｜MUSIC-UI-004｜音乐列表真实时长与副标题

- 用户手机已验证 Android 下载 MP3 可以正常导入播放，要求移除最近播放中“本地导入”副标题，把右侧“本地”替换为真实音频时长并收敛字号、灰阶，暂未读取成功的歌曲显示 `--:--`。
- 基于唯一 QA #299 `2f5268fde0bc8b3a619ee70864b1515e4b30e07d` 创建独立 `task/MUSIC-UI-004-duration-artist-list-20261120`，仅修改 `music/music.html`、对应测试。已有导入/Blob/播放/账号协议不改。旧 `artist:本地导入` 仅 UI 兼容展示为未知歌手，不修改旧资料；新导入默认未知歌手、duration:--:--。
- 用独立 Audio + Blob URL 异步读取 metadata.duration，限时后释放资源；真实时长只在能成功保存到当前 catalog 时更新 UI，逐条恢复旧歌曲的缺失时长，保持 `music_local_tracks` 与 IndexedDB 原 schema。
- 原公共隔离 Runner 真实三组音乐专项测试：[44716624928](https://github.com/Bella0960/web-runtime-lab/actions/runs/44716624928) PASS，固定代码快照 `1f6ebfecaa7e3b07bfab88a92c928c75e382689f`。QA-only 完整 Node/Vite/Chromium / Cloudflare 发版和 Android 真机 UI 验收待以本轮实际回执为准。

## 2026-11-20｜CHAT-HISTORY-001｜群聊私聊回执防旧记录覆盖

- 清道夫检查了已有 PR #305（后台消息已在 QA 使用 ChatHistoryAtomic）、#282（主记录优先已进入 QA）、#307（世界书另有整合），发现现有唯一 QA `1710f69f970312543ea66848cd7c7204fc7dc1f1` 的 `chat/chat/chat-detail.html` 群私聊回执仍然先取 PhoneStorage 旧副本、再整份写回目标角色聊天历史，可能覆盖新的或异常的原始记录。
- 只修一个 DATA/CHAT-HISTORY-001 问题：从当前 QA 创建 `task-CHAT-HISTORY-001/group-private-safe-append-20261120`，只修改群私聊回执的目标角色写入路径：优先现有 `PhoneStorage.result.appendChatHistory`，对读回的原始 `chat_history_<id>` 做 MID/身份/群来源验证；失败不生成公开群私聊卡，也不误提示保存成功。不重新写普通私聊、世界书、外观或推送。
- 追加 `tests/group-turn-integration.test.mjs` 的五类损坏主键/旧 v2 副本/保留图片与引用字段/伪成功/空数组主键回归，原合同测试保持。已有公共隔离 Runner 定向五组测试 [#44719212719](https://github.com/Bella0960/web-runtime-lab/actions/runs/44719212719) **PASS**，固定功能提交 `282be457deb747b3838c26b2d9290bf79a9fc251`。
- 完整 Node/Vite/Chromium 和唯一 Cloudflare QA-only 发版尚待最终回执；真实 Android/iOS 群聊私聊验收仍需用户确认。正式 main、身份核心和生产账号未变。

## 2026-11-20｜CHAT-RP-001｜人设与协议缺失时用户消息无重试入口

- 从唯一 QA #299 `5b16f7890b302810039d59970ce75451d2fadc47` 排查世界书/人设/发送链：旧世界书绑定分支内容已经进入 QA，未重新合并或覆盖。实际 P0 缺口出在 `chat/chat/chat-detail.html` 保存用户消息后但发起 PhoneStream 前的 required-source 检查：缺少/读取失败的全局协议、最终人设源校验失败、世界书或群人物设定过长会直接 return，导致已经存下的用户气泡不带失败感叹号且无法快速重试。
- 在 `task-CHAT-RP-001/required-source-retry-20261120` 最小修复：仅在当前用户消息经过安全写入和 MID 校验后抓取同一个 MID；复用 `_markUserSendFailed` 写入失败原因，显示已有 UI 感叹号，不重复提交、不绕过必需的人设/协议/世界书 API 前置保护。若标记落库失败，真实告警、不报成功；重生成/继续聊天和既有 retryTarget 不追加消息。
- 影响文件：`chat/chat/chat-detail.html`, `tests/chat-required-source-retry.test.mjs`, `package.json`, 工程记录。角色用户数据结构、worldbook、原全局人设协议、群身份和正式 Worker 均未更改。专项、完整 QA、Cloudflare 发布结果以实际独立运行回执为准。

## 2026-11-20｜CHAT-PROMPT-001｜提示词源优先与手机本机诊断

- 从唯一 QA #299 `8d2267b1e69ff8f643fad533bf1250f6023efcc1` 出发。此前手机实际回复仍可能出戏，但静态代码确实组装了角色人设、触发世界书和全局保存协议，发送前只记录长度而无法验明手机实际请求全文。此轮不声称已获取手机本地的真实人设文本。
- 在 `task-CHAT-PROMPT-001/qa-payload-debug-source-first-20261120` 按最小范围处理：`chat/chat/chat-detail.html` 缩短重复的内置人格说教，保持保存的协议原文处在角色模板之前；`shared/js/phone/chat-regex-policy.js` 向 System 头部提供启用、合法且可作用于自然语言的正则规则说明，同时 **不更改** 回复确定性清理行为；新 `shared/js/phone/prompt-diagnostic.js` 仅在 QA 经五连点标题主动开启后查看和复制完整原始请求；新增 `tests/chat-prompt-payload-diagnostic.test.mjs` 并合入聊天契约测试。
- 不改 worldbook 绑定、角色 ID、聊天历史数据、协议存储键、API Key、支付/账号、正式 Worker。每轮诊断只留在用户设备的页面和本人控制台，不上传至公共回归日志。发布后用户需在测试手机上以本机测试角色自行查看真实请求，以区分上下文拼装缺失与模型没有遵循设定。


## 2026-11-20｜CHAT-PROTOCOL-001｜空白人设错误覆盖全局伴侣协议（PR #319 真机验收）

- **手机复现：** 只有角色名的「测试一号」回复自称“人工智能”，与用户在全局伴侣协议页显示的身份/语气约束相冲突。截图本身不能证明当前协议编辑内容已经点击保存，故不假设设备的真实 localStorage 值。
- **证据与根因：** #299 QA 基线 `3ce5e2357c7b9c71be12cbcac25bb4f5461a2694` 的 `chat/chat/chat-detail.html` 在线首轮读取、发送前复核以及 `shared/js/phone/chat-role-context.js` 共用来源封装中，均错误地用 `personaIncomplete ? MINIMAL_PERSONA_PROMPT : DEFAULT_PROTOCOL` 选择协议；当角色空白而全局协议键尚未显式保存时，会吞掉编辑器展示的应用级默认协议。群聊还将成员说明置于已展开协议前。
- **最小修复：** 空白人设只用 `MINIMAL_PERSONA_PROMPT` 代替缺失的角色档案片段；无论档案是否完整，协议来源始终为 `chat_rp_protocol_` 非空已保存值，否则为应用级默认协议；两个来源都缺失则停止生成，不用角色兜底冒充协议。群聊参与者说明追加在协议之后。保持所有角色、记忆、世界书、原始本地存储和 UI 不变。
- **源码验证：** 独立分支 `task-CHAT-PROTOCOL-001/weak-persona-preserve-global-rp-20261120`；隔离 JS/V8 执行真实来源模块、系统源码断言和主脚本语法校验 **15/15 通过**，覆盖默认协议、已保存自定义协议、弱人设变量替换、缺失协议阻断与群聊段落顺序。更新 `tests/chat-strict-role-isolation.test.mjs` 的旧错误期望及新回归；**完整 Node CLI / Vite / Chromium / Android / iOS 尚未运行，不能视为验收完成**。
- **发布保护：** 本分支只供 PR 审查，尚未合并 #299 或部署 QA；`main`、正式 Worker、身份核心、数据库、用户协议原文与聊天记录不变。下一步需要受限公共 Runner 完整回归成功后才能合入同一 QA 并 QA-only 发布，再用手机复测“你叫什么 / 什么工作 / 你认识阿晴吗”。


## 2026-11-20｜CHAT-RP-IDENTITY-002｜手机弱人设别名幻觉、虚拟朋友自述（P0）

- **用户真机复现：** #320 的协议覆盖修复发布后，「测试一号」不再自称 AI，但凭空叫自己「阿屿」，随后自称「虚拟朋友」。这是已部署 QA `904cdfa24c1e961c552cc8670f87d3a5d0bdfc7f` 上的新失败行为，不等于协议加载缺失。
- **两处 Prompt 收紧：** 默认全局伴侣协议最前新增唯一 `MAOMAO_RP_IDENTITY_GUARD`，禁止自称虚拟人物、虚拟朋友、程序或模型，遇到不理解的问题按照当前角色口吻反问。对旧自定义已保存协议，在线/线下/自主聊天在本轮最终 System 前动态注入该规则，**不写回覆盖存储**；移除默认协议中与新规则矛盾的“角色确实是数字生命时可如此自称”描述。空白/仅姓名角色额外按角色记录中的准确 `name` 生成 `buildWeakPersonaNameGuard`，禁止自取姓名/沿用旧模型生成别名、职业和关系。最终 System 校验必须包含准确角色姓名锁定及应用级身份约束，缺失停止发送且保留用户消息重试。
- **边界：** 只改协议默认值、共用角色上下文、线上 System 组装、原设置及线下两页的脚本版本、相关 Node 回归。群聊使用当前发言角色姓名；旧角色档案、消息记录、世界书、记忆、角色ID及存储键均保持不变。不新建测试站/Worker，不动生产、身份核心和 DB。
- **待验证：** 固定 QA 基线起的独立分支 `task-CHAT-RP-IDENTITY-002/weak-name-and-global-identity-seal-20261120`，需公共隔离通道先通过目标 Node、聊天契约、Vite/Chromium，再整合 #299，随后在固定整合 SHA 上执行原完整 QA-only 门禁、核对新 Cloudflare 版本、QA 同源回执。手机表现需项目负责人再次真实验收；Prompt 不能替代实际模型表现测试。

## 2026-11-20｜CHAT-PROMPT-001｜角色身份与聊天请求等待

- PR #326 在最终聊天 System 首部固定角色身份和档案姓名，按原样展开变量，空档案不得虚构职业、年龄或经历。线上聊天的响应头与流式空闲等待均为 60 秒。
- 本地从 QA 源码及候选改动运行提示词专项，7/7 通过。完整 QA 回归和发布须以公共隔离通道回执为准。

## 2026-11-20 · CHAT-PROMPT-001 capacity fallback

- From QA `3cf0aac74bcc667639bd7dcf51c1cec66a9a248b`: PhoneStream previously sent one request per invocation and forwarded raw capacity errors. Manual retry re-enters the same source assembly and preflight, so the reported screenshot alone does not establish a missing System message.
- Same-endpoint fallback snapshots the validated messages, only swaps the model, and refuses fallback without a character System message or after primary output. Exhausted capacity shows a short toast. No schema migration. Revert this task's commits to roll back.
- Local targeted Node capacity suite: 5/5. Full isolated QA gates and mobile deployment pending.

## 2026-11-20｜CHAT-UI-001｜聊天底部功能面板

- 底部面板采用五个常用功能和五个胶囊入口，群组工具与更多按需展开。使用现有交互处理器、角色表情收藏和语音消息编辑器。面板在输入栏下方占据布局空间。
- 更新现有 Chromium 几何、交互和番外路径测试，并同步 PWA 资源版本。通过公共隔离通道运行完整 QA 门禁。

## 2026-11-21｜CHAT-UI-001｜常用功能条

- 第一排使用一个浅灰圆角背景与等宽透明按钮。第二排沿用胶囊样式。
- 排查群聊请求。浏览器的 `Failed to fetch` 在流式请求中归入 network 分支，容量回退只匹配 HTTP 503 和服务端容量错误。截屏无法区分网络、跨域或 API 地址，未改请求策略。

## 2026-11-21｜群聊作息与显式点名

- 群聊已有「群聊对话设置 → 作息感知」。默认关闭；启用时，未配置成员使用 08:00—23:00。用户发出的明确 @ 可临时纳入候选，仍检查禁言和存活人设。

## 2026-11-21 · DATA-004 Token 与 API 监控

- 设置底部增加默认关闭的开发者监控，线上聊天和赴约共用悬浮球。PhoneStream 按实际尝试记录 HTTP、超时和连接结果，保留现有请求参数与重试行为。
- 仅记录计数、时间、分类及脱敏端点，保留最近 50 条。明文请求、回复、查询参数和 API 凭证不写入诊断日志。旧数据无需迁移，回退代码即可撤销功能。
- 新增原生 Node 和 Chromium 合同检查，完整回归通过后才发布手机 QA。

## 2026-11-21 · DATA-004 global diagnostics

- The common HTML build hook injects the monitor on each application page. The setting changes visibility only. A shared PhoneStream attempt persists a pending entry before dispatch and updates usage or the error when it settles. The existing diagnostic ledger and its latest-50 limit are preserved.
- Legacy API logs are incomplete summaries without usage and endpoint data and can overlap the monitor ledger. They are left intact, without silently importing duplicate or fabricated accounting. No historical Token reconstruction is possible for requests that were never captured.

### 2026-11-21 · DATA-008 · Memory Space cleanup

- Scoped cleanup now removes primary and legacy memory records together. Chat settings also removes the selected conversation history, while the Memory Space action retains chat originals and removes existing entries from the local archive view.
- The versioned archive key stores only message identifiers and a revision. Existing records need no migration. A storage write failure is reported and earlier writes are rolled back.
- Added Node coverage for conversation isolation, legacy fallback, retained chat, newer archive entries and rollback, plus Chromium coverage at 375, 390, 430 and 1100 px.

### 2026-11-21 · INSPECT-001 · Role phone navigation and initial stories

- The simulated home indicator dismisses the current app or detail while leaving the session and share permissions intact.
- WeChat tabs use uniform flex children and equal icon boxes.
- The first authorized visit uses one request for unseeded WeChat, Moments and Notes. The existing account-scoped per-role story stores results. Already-generated sections and user interactions are preserved. Invalid results leave the previous cache intact.
- Node contracts and the mobile gesture suite cover the existing flows and the new persona, cache and navigation behavior.

## 2026-11-21｜INSPECT-PHONE-P0 查手机微信

- 微信首次生成和手动刷新均要求首条为用户与当前角色的虚构单聊。对少量有效聊天和旧时间格式做规范化，异常条目按条过滤，并保留已发生的玩家操作。
- 查手机实时读取激活 API 方案，兼容旧镜像。微信四个导航等宽，底部桌面返回按钮覆盖整个手势条。
- 本地 Node 查手机专项 16/16。Vite、Chromium 全量和 Cloudflare QA 以本次固定提交的发布回执为准。
- 完整 Node 诊断中，Chromium 手势与微信场景已通过。修正两处文本契约：保留非微信板块原有刷新合并调用形式，更新测试断言中的两条 CSS/JS 缓存版本。

## 2026-11-21｜群聊专属设置与权限

- 群聊对话设置进入独立页面。群头像、群背景、成员、核心入口、快捷开关和群组管理保持群 ID 作用域。宫格支持注册入口和点击处理函数，当前只展示三项已接通的功能。
- 管理员任免、禁言/解禁、邀请和移除统一调用 GroupGovernance；每次操作读取当前群记录、验证权限并确认保存。成员旧字段兼容新角色及禁言字段。
- 手机 QA 使用完整 Node/Vite/Chromium 发布门禁；以部署回执为准。

- 公共隔离发布 #44840730842 在完整 Node 门禁失败。Chromium 诊断确认旧邀请和群名回归仍走隐藏的旧设置入口。将测试更新为当前群聊设置页的邀请、移除、重邀、改名与分群隔离，并保留高级玩法页断言。GroupGovernance 邀请补齐既有成员默认字段，同时保存新旧权限字段，无需迁移。
- ecf05ba270afe7b323c6dd6172e8029a308cf219 的三套群设置 Chromium 回归在 #44843160164 通过。完整发布仍须以 QA-only 门禁和同源 SHA 回执为准。

- 第二轮定位记忆清理回归仍走旧入口，旧档案的角色副本与群共享 ID 时还会遮蔽群记录。明确从群选项入口进入时优先按群 ID 读取，单聊入口沿用原规则。Vite 和四套 Chromium 专项（含 375、390、430、1100px 的记忆清理）在 #44843984791 通过。


## 2026-11-24 | MCP-001 restore on v161

- Restore original connection center, scoped client/permissions/AI adapter and existing tests from #202 / 6db64c36; add settings link and adapter scripts without any changes to the live chat request loop. No old workflows, SW, package or API credentials copied.
- Fix token read ordering, pending connection cancellation, stale responses, corrupt saved metadata, checked writes and bounded disconnect. No automatic tool invocation, no real endpoint used. Synthetic QA and phone verification pending. This independent branch does not include the blocked social schema candidate.


## 2026-11-25 | MCP-001 restore QA failure repair

- Actual public release run 45415570102 failed at gate 49/51: mcp-client.test.mjs:553, mcp-role-permissions.test.mjs:114 and :126. Corrected invalid catalog fixture (40 x 5 x 1200 Chinese characters did not exceed 768 KiB; 45 does, with explicit per-schema/response budget checks), synchronous listForRole error assertion, and exact grant-cap error assertion. Added post-cap retained permission and denied-new-tool checks. No runtime security limits weakened. Carried the same already-submitted narrow Moments browser navigation race fix from #513 into this independently based v161 candidate to avoid known shared test failure. Wait for serialized #513 verification, then test current exact MCP candidate or its updated integration on the actually deployed baseline. No deployment or live data changes.


## 2026-11-25 | DESKTOP-DRAG-PERF-001 | isolated QA integration
- Base c95ddd91ef1deb526027bd2655abbef4b66f1029: fixed QA release run 45542381041 completed upload and origin-check. This is a historical verified deployment receipt, not a direct live URL read; verify mode must re-read live baseline and reject stale candidates.
- Source PR #496 head 9bc5d349f40d77a14ac77cb186e5a58401306a59: applied 24 exact-context hunks to four desktop files, preserving unrelated newer QA content. No schema, production or identity changes. Branch integration/desktop-drag-perf-20261125 is verify-only, not approval to merge the old PR.
- Chromium probe adds 4x CPU slowdown at 390px/DPR3, native-runner frame samples at all three sizes, actual placeholder/animation counts, and cross-page release timing upper bound. Browser cadence is not physical display FPS; CPU emulation is not real hardware; no 120Hz or device claims. Verify with existing fixed QA channel, retain real output and fix actual failures.


## 2026-11-25 | DESKTOP-DRAG-PERF-001 | combined heavy profile
- Follow-up QA branch from active candidate f68d75fd51d1a7e414d25024a973b6d5cf5e3ade; leave the in-flight fixed verify request untouched. Only adds a browser stress profile and this record, no product behavior changes. Real desktop at 390px/DPR3 with synthetic 1440x2560 textured wallpaper, restored widget photos, clear liquid-glass, a locally installed DejaVu Sans TTF loaded through the actual IndexedDB font preset path, normal and 4x CPU runs; logs P50/P95/P99, long tasks and actual placeholder moves; checks cancel, cleanup, item inventory, committed layout after reload. Font fixture covers Latin glyphs, not a large Chinese font. Metrics not yet measured. No physical 90/120Hz or Android/iPhone claim. Existing current QA run 45558641225 must finish before next immutable request; confirm latest live baseline first.

- 2026-11-25 acceptance follow-up: heavy profile now has an explicit reference-runner budget rather than merely printing performance metrics. Normal P95 <=25 ms and no two consecutive frame gaps >50 ms; CPU4x stress P95 <=50 ms and no two consecutive gaps >100 ms (provisional stress budget, not a true device-FPS claim). A missed budget fails the gate, not an automatic product diagnosis. Verify exact intended page/Dock order at commit, not just item membership. No product changes. Existing fixed verify run 45558641225 remains in progress at last check; its logs were unavailable (BlobNotFound). New candidate remains unexecuted.

- 2026-11-25 run 45559793041 (candidate 80264518) failed at gate 33/51, mapped to tests/desktop-personalization.browser.mjs. Public logs hide the exact assertion and metrics; root cause not yet established. Preserve budgets. Fix three identifiable fixture races: foreground the active Chromium page, await asynchronous widget photo restoration, and verify the last ghost coordinates have been consumed before exact order comparison. Require the initial target to be a real hit. Add existing allowlisted SEALED_BROWSER_FAILURE codes 391–397 to distinguish fixture, restored assets, normal/CPU functional and budget phases, reload; no changes to QA workflow or product. New candidate must be tested, not described as a confirmed product fix.

- 2026-11-25 third verify 45560291681 on 95d61dec failed gate 33/51, sanitized phase 395/assertion, checkpoint 394. Normal combined HD/glass/font/photo stress passed its functional and normal performance budget before entering CPU4x. CPU4x failed a functional assertion before phase 396 budget; exact assertion not exposed. Split CPU4x into allowlisted phases 430–437 (source/targets/frame samples/actual reorders/final input and cleanup/inventory/page order/Dock order); same inputs, same thresholds and exact order checks, no runtime change. This is diagnostic narrowing, not a claimed root-cause repair. Cloudflare read-only current QA deployment 03:58:45Z active 100% d2dd21ad-9048-446c-9403-6e75c484626e matches release run 45542381041 of c95ddd91; candidate compare ahead 4, behind 0 before this diagnostic patch. Direct current origin HTTP not independently re-read. Keep fixed verify-only path; do not publish before CPU4x and actual release guard pass.

- 2026-11-25 verify 45560712607 failed at 435/assertion (committed drag inventory). Source audit of exact candidate found 51 unique HTML IDs vs 50 default stored IDs, sole extra app_admin_center. Non-super-admin bootstrap removed this ID from storage but left hidden tile in DOM; restoreLayout then indexed it as a remaining app, and persistCurrentDOM wrote it back at drop. Narrow fix: detach unauthorized tile before restore, leave super-admin path and server auth unchanged; do not alter saved positions or feature appearance. New Node role-path regression and real browser initial DOM/storage inventory check (no synthetic admin) complement existing exact drop/inventory checks. No thresholds changed. Diagnosis supported by source; root-cause resolution still needs actual browser rerun. Prior current QA control-plane baseline c95ddd91 was verified against release receipt; no release in this step.

- 2026-11-25 priority closure: 44440ca0 verify run 45561226159 passed gates 33–37 (combined desktop normal/CPU4x, exact persisted order/inventory, reload, navigation/recovery, icon geometry), later gate47 reading phase382/timeout. #521 head cb92d556 unchanged after handoff; exact failing selector withheld. Cloudflare read-only active QA version d2dd21ad-9048-446c-9403-6e75c484626e remains matched to published c95ddd91 receipt. QA-only follow-up changes only the reading browser fixture: wait for the existing real stationary long-press menu while pointer stays down (550ms product timer vs prior 650ms fixed host delay), verify exact hit/title, release in finally, settle scroll and hash/async restoration before assertions, add fixed allowlisted checkpoints 391–394/500/600/700 for the final shelf group. All real book detail/cover/delete/reload/recent assertions retained; no reading runtime, desktop runtime, or thresholds changed. This fixes identifiable test races, not a proven explanation for the original timeout; full QA must prove success. Do not deploy before fixed candidate passes. #521 receives a handoff with exact diff.

- 2026-11-25 DESKTOP-DRAG-PERF-002: physical phone video rejected the published QA candidate 91da83d despite the previous browser callback budgets. Baseline active Worker version a890601d matches QA-only release 45564982042. New QA branch from that exact release. Inspection found edit-mode wiggle still animates the entire glass grid between drags, Dock/music live backdrop persists during motion, a cloned icon matches the optical runtime selector, and vendor tier/tone jobs can execute while dragging; these are concrete costs, not proven sole causes of the video stall. Scoped edit-time static optical appearance (badges and existing FLIP displacement retained), opt-in vendor tone/tier defer retaining pending scope, skip transient hidden-source zero-size remeasure, exclude ghost from registration, restore normal idle optics. No wallpaper compression/layout schema change. Vendor host option defaults to null for other consumers. Tests added for deferral and real browser active/idle optics/instance count. Script syntax and mocked deferred branch checks only until fixed QA runs; hardware GPU remains unverified.


- 2026-11-25 | DESKTOP-DRAG-PERF-003 / QA-001 | Owner reports only Liquid Glass icons cannot move; classic works. Upstream IshiakiZ/liquid-glass-web README documents CSS-only frost and 1.3.0; installed 1.2.0 MIT. Reviewed koirodev/liquid-web (MIT, vanilla support) and Mael-667/Liquid-Glass-CSS (GPL-3.0, React-first); no external implementation imported. Retain the existing vendor, disable SVG live refraction on primary coarse-pointer devices (idle frost/rim retained), static single lens during edit/paging/drag, preserve icon settings and wallpaper; scoped glass edit touch-action and immediate threshold-based start before the existing 40ms timer. Classic paths unchanged. Add actual handler timing regression and mobile touch browser scenario; retain previous budget. Branch from exact 96822eb9; current QA control-plane changed to bcee3bc1, direct origin receipt not independently verified. No production or schema changes; browser and real hardware still required.

- 2026-11-25 DESKTOP-DRAG-PERF-003 follow-up: fixed QA verify #45572800153 failed gate33/51 at phase394/timeout, checkpoint394. The prior heavy normal budget assertion precedes the newly added quick-touch case; precise timed-out wait is withheld. Source review: original fast-move startup was in a passive listener, active nonpassive listener was installed during that first move, too late to claim it. Install the same active listener as soon as an editable glass tile is touched; claim threshold move synchronously, remove listener on tap, interruption, cancellation, or end, retain classic and ordinary scroll. Preserve existing timer for stationary holds. Browser case sends actual rapid increments beyond touch slop before ghost wait, distinguishes phases430-433 (start/move/coordinate/cleanup), keeps all original budgets. No third-party import or data mutation. Exact fast-path mock run before commit; real QA must rerun. Current deployed QA bcee3bc1 confirmed prior release #45570680051 passed for 96822eb9. No new release yet.

- 2026-11-25 REAL-FRIEND-001 / QA-001: re-integrated original #513 af0f85a7 on live QA 41658042 (e9230574). Compared both against v161 2e60e5e8; 12 overlapping source/test blobs are byte-identical, execution log alone differs and is retained from current QA. Carried 40 nonoverlapping friend/identity files as exact source blobs. No desktop, SW, MCP, chat-detail, or Moments override. This candidate contains planned social/identity config and is VERIFY-ONLY, prohibited from deploying to QA or real core until separate authority and migration readiness/restore proof. Previous verify #45579248897 failed initial-safety qa-baseline-mismatch, not SQL. New candidate requires full synthetic verification; no live mutation or migration performed.

- 2026-11-26 REAL-FRIEND-001: continued Draft #527 from the verified mobile QA receipt 416580422f37cca7e975f2d4c2f670790a92f5ab. Prior candidate 3f5f534d passed public verify run 45579987048. Chat and friend list now clear account-owned UI on authority revocation and discard late responses. Restoring chat through browser history requires fresh authentication. Repaired the local Worker harness with a disposable config and database, and added logout and independent pre-migration SQLite backup recovery assertions. 51 focused assertions and 32 local Wrangler runtime checks passed. Live authority readiness, live recovery proof and physical phone acceptance remain pending. No live migration or deployment was performed.

- 2026-11-26 REAL-FRIEND-001: restored chat recovery when first opening offline, bounded API waits, and resumed synchronization on reconnect or foreground. Reuses existing cursor and retry message IDs. Live QA remains on 41658042. Live isolated core still requires an explicitly authorized migration and recovery checkpoint before feature activation.

- 2026-11-26 REAL-FRIEND-001: verified live public domain mappings and Worker service/namespace bindings. The app domain has a dormant QA forwarding binding; the deployed source gates all forwarding on MAO_APP_CUTOVER_ENABLED and the live value is false. Added a separate core-only maintenance entry that checks this isolation, pinned deployment versions and an independent recovery receipt before deploying only the core. Existing qa-only phone deployment remains separate. The encrypted restored snapshot was retained privately. Independent durable custody of its recovery credential and scoped maintenance credentials remain pending. No online changes.

- 2026-11-26 REAL-FRIEND-001: received encrypted images and voice now offer a scoped retry for transient network failures. Retrying after a session or friendship change is ignored, and permission or integrity failures do not offer retry. Focused chat tests passed 12/12. No rerun of migration rehearsal and no online changes.

### 2026-11-26 · ADMIN-CORE-001 · 管理中心会话恢复

- 手机 QA 回执对应 v311，源码 d042e0d7fabf2b68ac9a4cd3faffcc7ba1da5b30。候选基于此提交，沿用已有管理员工作台、云端诊断和 #480 已整合的上下文恢复。
- 账号服务返回缺失字段时留在原页重试。身份核验期间页面账号上下文变化时中止管理数据读取。未变更 Worker 鉴权、创始管理员、账号或存储。
- 账号、管理员、云端诊断与 Worker 页面门禁 Node 回归 224/224，本地 Vite 构建通过。真实账号登录和 QA 发布待验证。回滚仅需还原本变更。

- 同一候选链追加总览优化：使用已验证的账号目录总数，压缩首页快捷区，并接入原有真人好友审批和账号安全页面。保留现有服务端权限与审计。Node 224/224，Vite 通过，合成账号 Chromium 375/390/430px 三档通过。真机登录仍待验证。

- ADMIN-CORE-001 真机反馈：管理目录同时返回账号上下文错误。QA 转发使用已验证的创始账号标识传递作用域至现有独立身份服务。回归模拟身份服务作用域门禁，覆盖目录读取和写入。回滚可还原本提交。

- AUTONOMY-M2 QA single-message smoke: based on the live bc7d062f release, reused existing consent controls, activity queue, SQLite completion/outbox, Cron maintenance, dispatcher, Service Worker and chat recovery. New QA-only manual route queues one fixed message per account per five minutes. Turning global autonomy off cancels pending mock jobs atomically, and role/device status is checked again at execution. No schema changes, model requests or chat context upload. Nine focused SQLite and push integration checks passed.

## 2026-11-28 | CHAT-REPLY-UX-001 | short online bubbles and minimal typing indicator

- Base: successful QA #101, `4ab37c82b6e3ef7d1f002fbf9c8ad163637a6d2a`. Single-chat online replies, existing continue-star, header status and cadence only. No storage schema changes or data migration, account/Worker changes. Historical messages and legacy regeneration retain their existing parsing; explicit single mode remains one message.
- New online replies opt into sentence splitting, preserving translated/structured text and existing atomic write + stable message IDs. Header name stays fixed, idle is a green dot, pending is 正在输入…, finally restores mode and star button. Focused tests updated; full Node/browser/build and official eng:conflicts remain NOT VERIFIED in connector-only environment.

- CHAT-REPLY-UX-001 follow-up: remove the obsolete timeline typing placeholder and its stylesheet/cleanup; only the header conveys typing. The misplaced input separator originated in the inherited `.plus-action-btn` left border and padding, now zero; retain hit targets and all actions. Added source assertions and browser computed-style/placeholder checks; browser execution remains NOT VERIFIED.

- CHAT-REPLY-UX-001 continuation after Codex quota interruption: remote remained at 069dd08bc0bc0c6b65f89406c7e6ec62b0a4d4d1; reconstructed the screenshot-confirmed initialization fix by resolving mode before all mode-dependent prompt/reply decisions. Cleared inherited borders/padding in scoped light-theme CSS and made browser typing/busy observation atomic. Inline syntax and four extracted mode decisions passed; complete browser/Node tests and official conflict scan NOT VERIFIED. No deployment.

## 2026-11-28 | CHAT-CORE-INTEGRATION-001 | QA-baseline three-way closeout

- Live `qa-build-receipt.json` and the fixed reusable workflow both verified source baseline `4b49c0a95ea8cfedc8aa2007c061a1f6f6771431` (QA run 45885895415 / #98). Integration preserved the requested `#562 → #563 → #564` semantics without merging main or publishing QA.
- Formal `eng:conflicts` scanned 176 open PRs and reported the expected overlaps, including #301, #299, #216, #199, #198, #187, #171 and #148. Their already-deployed status-bar, fanwai, account, identity and chat tests remain in the QA-derived workflow and package scripts.
- Reconciled the three missing contracts with the newer QA implementation: legacy user memory is strictly role-scoped and is present in the final system prompt; worldbook checks retain explicit mounts and group-speaker isolation; cross-module coverage verifies Worker private-document method/cache behavior and read-only legacy role protocol compatibility.
- Chat regression contract: 30/30 test files passed. Worker account/release regressions: 3/3 test files passed. Vite production build and postbuild PWA/asset checks passed. No storage schema or migration changed; rollback is the integration commit only.

## 2026-11-28 | CHAT-CORE-INTEGRATION-001 | QA #99 gate repair

- Repaired failed candidate `b7422238f9557d57cc3481d47fc55c0f3faba115` without changing the QA baseline or requesting another release. Chat construction and its final delivery barrier now read the same application-wide `chat_rp_protocol_` source. Legacy per-role protocol keys remain untouched and are neither read automatically nor migrated or overwritten.
- Updated the account-scope recovery contract for the newer Worker private-document boundary while retaining authentication, account isolation, GET/HEAD method control, no-store caching and scope injection assertions. Updated the protocol/worldbook fixture to provide the newly required `userMemoryText` input; no test was deleted or skipped.
- Focused protocol/account set: 6/6 test files passed. Exact failed gate command `node --test --test-concurrency=1`: 2488 total, 2487 passed, 0 failed, 1 pre-existing skip, exit 0. Playwright Chromium v1248 was installed only in the temporary execution environment to run the full browser-backed Node gate.

## 2026-11-29 · CHAT-CORE-001 · group-turn-effects QA contract alignment

- **Failure evidence:** QA #102 read-only verification run [46198781408](https://github.com/Bella0960/web-runtime-lab/actions/runs/46198781408) restored and validated candidate `c3468601bd97e5336bacbc3b545b86797e52aeaf`, then failed at regression gate 11/51 in `tests/group-turn-effects.test.mjs` lines 103 and 146.
- **Root cause:** the test hard-coded the former synchronous `var replySaved = saveMessages(historyList);` statement. CHAT-CORE-001 now uses `var replySaved = await saveMessagesAtomically(historyList);`, so the stale source assertion did not recognize the new awaited persistence barrier. The actual group effects are still finalized after `replySaved` resolves.
- **Change:** update both assertions to locate either the legacy synchronous save or the current awaited atomic save, requiring `await` when the atomic API is used. Add the existing `test:group:governance` suite to the chat regression workflow so this contract is exercised before QA handoff.
- **Verification:** pending current-head CI. No test was removed, skipped, or weakened; no QA deployment or production operation was performed.
## 2026-11-22 · ARCH-001 · Single-chat send admission

- Base: main `a5415d7e`. The reply lock was set after asynchronous gallery and vision preparation. A second send or retry could start in the same tab and hold a competing history snapshot.
- Hold the single-chat admission lock across the existing send turn, from entry through reply handling. A competing retry returns before changing its stored failure marker. Group follow-up scheduling stays on its existing path. No migration or schema change.
- Three new Node cases pass. Related Node suite: 58 passed and the same 10 failures present on main. Vite build and production asset checks pass (3/3).
- Local Chromium startup is blocked by the executor socket restriction. Main and this standalone branch do not contain the sealed QA release gates. Phone verification remains pending in the isolated QA integration.
- Related earlier patch: PR #373 for unfinished HTTP error responses. Subsequent single-chat checks: empty/marker-only provider replies and precise retry targeting. Group validation follows single-chat acceptance.

## 2026-11-22 · ARCH-001 / ARCH-002 · Single-chat P0 integration

- Based on main `a5415d7e`. Integrated the runtime and both log entries from #373 and #374.
- First HTTP/network and empty or reasoning-only replies mark the original saved user message as retryable. Invalid SSE payloads no longer render as text. Regeneration keeps the previous reply when the replacement is unusable, including when the page is hidden.
- Single-chat reads prefer the primary role history, with the legacy copy used only for an absent primary. A pending turn compares the primary bytes before saving and refuses stale writes. This optimistic check has no cross-tab lock and is not a transaction.
- Node: 210 passed, with the same 24 unrelated or pre-existing failures as main (204 passed on main). Vite build and production asset checks passed (3/3). Browser and phone acceptance are separate release gates.
- No data migration. Rollback is a code revert. The existing sealed QA mechanism targets its dedicated configured candidate and is independent of this main-based integration branch.
## 2026-11-22 · DATA-004 / QA-002 · Claude legacy quota patch adapted

- **Branch / PR:** `DATA-004/storage-failure-guard-20261122` · [Draft PR #395](https://github.com/Bella0960/q7v2k9n4x6r8/pull/395). Not merged, not deployed.
- **Source:** Reviewed the 2026-11-01 Claude offline Phase 0 patch archive; replaying all patches was rejected because the current repository had different test, service worker and memory code. The MemoryRecall boolean result was already fixed on main.
- **Modified:** `shared/js/phone/phone_storage.js` (minimal storage-write failure event + memory readback guard for silent drops), `chat/chat/chat-detail.html` (warning and save-before-summary-cursor guard), `worldbook/memory/memory.html` (checked save and captured role ID across async AI request), `package.json` and `tests/storage-quota-reliability.test.mjs` (focused Node tests).
- **Executed:** 11/11 V8-isolated test cases on fetched production modules using Node-like VM shims (not a Node runner); source checks for HTML guards. Syntax parsing: 9 chat and 3 memory inline scripts plus two shared JS modules. Reviewed current main mergeability (ahead-only) and overlapping open PRs #282/#318/#375; shared-file overlap requires follow-up reconciliation.
- **Not verified:** actual Node test runner, full Node regression, Vite production build, Chromium, Android or iOS. GitHub PR head has no CI status reported in current connector view. The test script is committed, but it has **not** been run through Node against a local checkout.
- **Preserved:** existing storage keys, chat histories, memories, worldbooks, role IDs, local/remote separation and current UI. No migration or production writes.
- **Next:** run `npm run test:storage:reliability`, relevant existing chat/storage regressions and `npm run build` in a trusted checkout or authorized public QA; fix failures; check against overlapping open PRs before merging. Do not use exhausted legacy private Actions.

- **Gate linkage (2026-11-22):** The new quota suite is now included in the **existing** `npm run test:chat:contract` command; no workflow added or triggered. Node, Vite and browser gates still NOT VERIFIED in this session (no current full checkout, sealed public QA candidates do not include PR #395).


- **2026-11-22 storage hardening:** Prevent damaged/non-array primary `chat_memories_<id>` content from being overwritten; reject invalid memory targets; stop memory-library delete, dedupe, and AI merge success displays when write fails; capture AI-merge role ID before network await. Added the corresponding regression tests. **16/16 V8-isolated production-module/DOM-contract checks passed** (not full Node). Parsed all changed JS/inline scripts successfully.
- **Verification handoff:** PR source remains unmerged; next QA must use the exact pinned branch SHA and the existing public-only verification channel. Do not run exhausted legacy private Actions or bypass existing safety guards.

## 2026-11-23 · 应用功能组 · 4 项 P1 返工 + 陪伴/信封/情侣/成长 4 个模块

- **返工（均在原 Draft PR 上追加 commit，未合并、未部署）**
  - #450 `a41c2816`：`getPlayerName/loadNpc/loadDiff` 统一走 `storyRead()`；补「无 PhoneStorage 写→刷新→三项完整回读」回归。13/13。
  - #448 `91eabf02`：伴听 P1-01 无 API 不扣额不占名额、P1-02 会话单调预算 + 落盘失败 fail-closed、P1-03 等 `audio playing` 事件才请求、P2 资料单键原子写 + 读回校验。24/24。
  - #446 `ae74503f`：`aiAudienceDaily` 会话单调镜像 + `persistBroken` fail-closed，`setAiAudience` 不再重置 `sessionUsed/lastAt`。21/21。
  - #445 `c815be71`：恢复案件对象形状提示词与 `campaignBrief()`、`normalizeDetectiveCase()` 严格校验、旧存档兜底；限额由角色改为 `'device'` 且升级当天兼容旧分桶。21/21（另回归 games-storage-trust 9/9）。
- **新模块 Draft PR**
  - #456：陪伴日历绑正式角色 + `storeSet` 失败回滚 + 切 Tab 草稿。12/12。
  - #457：仪式页改共享 `PhoneAPI`/`getApiConfig`、正式角色人设、每日 20 次 + 10s 间隔 + 进行中锁 + 无 API 零费用本地回应。10/10。
  - #460：信封写盘 `mutateAndPersist` 回滚、离开写信页自动存草稿、动画 `paperAnimToken` 可取消 + `finally` 解锁、图片并发锁、排版 4s 兜底。12/12。
  - #461：情侣空间修复 `doCheckin` 未暴露到 window（P0 打卡按钮不可用）、绑正式角色、写入先算后写、头像 `safeSrc` 白名单；新增「内联 onclick 必须全局可用」通用回归。11/11。
  - #463：成长页改读 `maoer_couple_*_<roleId>` 真实键（此前读 `_v1` 永不匹配，点数/勋章恒 0），旧键只读兼容、写失败提示。11/11。
- **Executed:** 全部为 `node --test` 本地真实执行，共 133 个用例通过（13+24+21+21+12+10+12+11+9 分组统计见各 PR）；所有改动文件 `vm.Script` 语法解析通过。
- **Not verified:** Vite 生产构建、Chromium 375/390/430、真机 iOS/Android、真实配额写满、真实模型调用（全部 mock，0 额度消耗）。
- **Blocked / 依赖:** 世界书按角色绑定、RP 协议注入、`ECO-LINK-002` 世界事件接入、聊天发送 API 仍依赖共享底层，未自建并行实现。外卖需总控协调钱包边界；聊天美化与主题商店归豆包。


## 2026-11-23 晚 · 应用功能组 · 6 项复审返工 + 海报/小说工坊两个新模块

- **返工（原 PR 追加 commit，均 Draft）**
  - #445 `0acb3fd2`：预算写入+读回确认才发请求（读回被改也判失败）；失败 0 请求、释放 busy；恢复成功保存后 `startCase()` 刷新列表。24/24。
  - #446 `b6ca3ef0`：`persistAiAudienceVerified()` 写+读回；第一次预算写失败即 0 请求（按总控要求改写测试目标）；补模拟刷新与读回被改用例。22/22。
  - #448 `dd04b555`：`persistTogetherVerified()` 写+读回；拒写即 fail-closed 0 请求；QuotaExceededError 下测试目标改为 0 调用；补刷新重入与读回被改用例。26/26。
  - #456 `5157b31d`：companion.html 真实加载 phone_storage.js；`?id=` 必须经 getCharacters 验证；无合法角色只读、不再制造 default 共享桶。15/15。
  - #457 `f99e1c20`：rituals.html 加载共享两件套；预算写+读回后才允许付费；状态按正式角色分桶；旧全局键只对归属角色只读兼容；自由名字不进模型。15/15。
  - #460 `f56eb93f`：composeSignature 补图片指纹（长度+头尾采样）与信封颜色。16/16。
  - #463 `db5e8ef8`：growth.html 加载共享存储；`?id=` 验证；无角色只读；移除无条件旧全局键兜底（该键从未被任何应用写入）。14/14。
- **新模块 Draft PR**
  - #468 海报：保存竞态锁定目标（FileReader 异步期间切换作品不再写错目标）、校验前置、art 白名单；旧数据键不变。8/8。
  - #471 小说工坊：novel-ai.js 从自建 fetch 收敛到共享 PhoneAPI.complete + 共享配置，删除旧 api_settings 兜底；七个调用页补真实脚本链；错误文案兼容、global.novelAI 签名不变；作品数据键不动。7/7（另七页内联脚本语法解析通过）。
- **Executed:** 本轮新增/改写测试 105 个用例全部通过（24+22+26+15+15+16+14+8+7 分组统计见各 PR）；全部为 `node --test` 本地真实执行；改动文件语法解析通过。
- **Not verified:** Vite 生产构建、Chromium 375/390/430、真机、真实配额写满、真实模型调用（全 mock，0 额度）。
- **P2 登记：** 海报 alert 错误提示与 O(n²) 渲染；小说 read/readers/stats 移动端与长列表性能；付费生成次数预算待总控确认产品预期（长文写作与单次互动不同，硬性日上限可能打断连载）。
- **依赖边界不变：** 世界书按角色绑定、RP 协议、ECO-LINK-002、聊天发送 API 仍 BLOCKED；beauty/主题商店/主题工作台未触碰；外卖待钱包组确认。

### ADMIN-CLOUD-001 主线候选核验（北京时间 2026-11-24）

- 以主线 `00d6012d` 为基线应用 #435 的独立只读诊断补丁。QA v150 的管理中心恢复界面依赖主线仍缺少的 `account/index.html` 和管理中心页面，未直接移植。
- 保留管理员服务端会话校验和预缓存排除，补上主线 Service Worker 对管理员页面及诊断 API 的缓存绕过，防止已打开过的页面或响应由缓存直接返回。对齐两处主线已有的旧缓存版本断言。
- Node 管理员专项 65/65、委托权限 5/5、PWA/图标 11/11、Vite 全量构建及产物隔离 3/3。浏览器脚本的 Worker 页面权限预检通过，Chromium 因当前运行环境拒绝创建套接字，未执行完整浏览器测试。
- 公共隔离 QA 尚未运行，候选未合入 main。主线的私有 Actions 会在匹配的 PR 或 main push 上自动运行，本次未提交远端 PR、未部署。

## 2026-11-23 · APP-CAFE-001 · 咖啡馆搭档决策链路
- **分支 / PR：** `APP-CAFE-001-cafe-partner-decision` · Draft PR（见 PR 链接）。未合并、未部署。
- **基线：** main `40b671bb`（Merge PR #413）。
- **实际发现（源码核对，非功能名推断）：** `cafe/cafe.html` 中 `function chooseEvent(` 出现两次（约 L555 与 L842）。函数声明提升使后一份简化版覆盖前一份，于是 `st.partnerDecision`、`p.decisions++`、默契 `p.rapport`、`p.history`、`checkAchievements()` 全部变成不可达代码：搭档决策从未落盘，`listen-partner` 每日目标与「搭档信任」成就无法正常达成，结算时的搭档复盘拿不到当日决策。
- **修改：** 删除被覆盖的重复实现并留档说明；在保留的实现内增加 `businessStatus==='operating'` 拒绝分支，避免营业中经任何入口改写今日事件。无存储键、无数据结构、无 UI 结构变更。
- **测试：** 新增 `tests/cafe-app-contract.test.mjs`（4 项，全部通过）；内联脚本经 `node --check` 通过。Vite 构建与浏览器/真机验收 **NOT VERIFIED**（本轮无完整工作区与浏览器运行时）。
- **回滚：** 纯代码回退，无数据迁移。
- **未完成依赖：** 世界事件仓储仍只有 forum 局部实现，应用侧统一接口未合并；咖啡馆事件与角色生活线的联动记录为依赖，不另建系统。

## 2026-11-23 · APP-CAFE-002 · 经营档案入口
- **分支 / PR：** `APP-CAFE-002-archive-entry` · Draft PR。未合并、未部署。
- **实际发现：** `<main>` 内没有 `#view-extra`，`renderCafeDetails()` 第一行 `if(!root)return;` 直接返回。于是成长面板、每日目标、搭档建议（`askPlan`/`acceptPlan`）、结算复盘、成就列表全部没有渲染出口；页头 `功能 +` 只有 `data-open-cafe` 属性，处理器绑在首行即 `return` 的 `initCafeCompactUI()` 内，属于无逻辑按钮。
- **修改：** 挂载 `#view-extra`；`setTab`/`renderAll`/`renderTab` 增加 `extra` 路由；页头控件改为 `#openArchive`（`aria-controls`/`aria-expanded`），点击在档案与今日经营间切换；档案顶部提供「返回」；总览重渲染时仅在档案打开状态下刷新档案，避免移动端无谓重绘。样式复用既有 `#view-extra` 规则，未新增视觉语言。
- **测试：** 新增 `tests/cafe-archive-entry.test.mjs`（4/4 通过）；内联脚本 `node --check` 通过。本轮未重新执行 Vite 构建（`vite build` 会清空 `dist/`，被沙箱策略拒绝），也未做浏览器/真机验收 → **NOT VERIFIED**。
- **回滚：** 纯代码回退。无存储键、无存档结构变化。
- **待确认（产品）：** 页头文案由「功能 +」改为「档案」。原控件无任何行为，若希望恢复成功能菜单形态，需要单独设计，不在本 PR 范围。
## 2026-11-23 · APP-CAFE-002 · 总控审查返工（PR #427）
- **审查意见：** P1 成长奖励按钮无监听器；P2 档案入口 `aria-expanded` 不同步。产品决定：保留「档案」入口，不扩展为功能菜单。
- **复核确认：** `renderCafeDetails()` 在 `root.innerHTML=html` **之前**执行 `document.querySelectorAll('[data-growth-claim]')` 绑定，监听器挂在即将被替换的旧节点上，因此每次渲染后「领取奖励」都点不动。
- **修改：** 改为容器级一次性事件委托 `bindGrowthClaim(#view-extra)`（含 `growthClaimDelegated` 去重），点击经 `closest('[data-growth-claim]')` 命中后调用既有 `claimGrowthReward`，其内部 `st.growthClaims[id]` 判重继续防重复领取；新增 `syncArchiveState()`，由 `setTab`/`renderAll` 统一维护 `aria-expanded`。
- **测试：** 新增 `tests/cafe-growth-claim.test.mjs`——从源码截取 `claimGrowthReward` 与 `bindGrowthClaim` 真实实现，在 `node:vm` 隔离上下文里模拟点击：发放一次、重复点击不再发放、未达成/未知奖励不发放、非领奖区域不触发、重复绑定只注册一次，另加「不得在 innerHTML 前绑定」的源码守卫。连续运行 10/10 通过（含 `cafe-archive-entry` 4 项）；内联脚本 `node --check` 通过。
- **仍未验证：** 浏览器/真机实际点击、Vite 全站构建（`vite build` 清空 `dist/` 被沙箱策略拒绝）、屏幕阅读器下的 `aria-expanded` 播报。

## 2026-11-23 · APP-STORY-001 · 剧情应用存档读写一致性
- **分支 / PR：** `APP-STORY-001-storage-trust` · Draft。基线 main `40b671bb`。未合并、未部署。
- **应用构成：** `games/story.html`（676 行单文件）。剧情本数据在 `story-books.js`。键：`maomao_story_player`、`maomao_story_difficulty`、`maomao_story_npc_names`、`maomao_story_npc_<bookId>`、`maomao_story_save_<bookId>`。
- **P1 已修：**
  1. **读写后端不一致（真实功能 Bug）**：`writeSave()` 在 `PhoneStorage` 缺失时写 `localStorage`，但 `loadSave()` 与 `renderCover()` 只从 `PhoneStorage.rawGet` 读 → **存了但封面永远看不到进度**。统一为 `storyRead()/storyWrite()`（共享存储优先，回落 localStorage）。
  2. `PhoneStorage.rawSet` 的布尔返回被忽略（未包在 if 里），写失败当作成功。
  3. `writeSave()` 的 `catch(e){}` 全空 → 失败无任何提示；`$('btnSave')` 更是无条件 `toast('已保存')`。改为返回布尔并分支提示。
  4. `setPlayerName` / `saveNpc` / `saveDiff` 静默吞异常 → 改为失败时给具体原因（名字/角色名/难度分别提示），同会话只提示一次。
- **测试：** 新增 `tests/story-storage-trust.test.mjs`（9 项，VM 跑真实 `storyRead/storyWrite/writeSave/loadSave/setPlayerName`），9/9 通过；内联脚本解析通过。
- **登记未做：** 剧情应用不产出世界事件（依赖 `ECO-LINK-002`）；`PhoneContext` 未接入（#428）；封面进度条只显示有无存档，不显示百分比（既有设计，未改）。
- **未验证：** Vite 全站构建、Chromium 375/390/430、真机。

## 2026-11-23 · APP-KITCHEN-001 · 投喂厨房存档写入可信性

- **分支 / PR：** `APP-KITCHEN-001-storage-trust` · Draft PR。基线 main `40b671bb`。未合并、未部署。
- **首轮扫描结论（源码级）：** 投喂厨房 = `games/cooking.html` + `games/js/cooking.js`（392 行）+ `games/css/cooking.css`；角色取自 `PhoneStorage.getCharacters()`；口味档案按 `maomao_cooking_taste_v1_<roleId>` 分桶，历史/图鉴/成就/自定义配方为全局键。
- **P0/P1 已修：**
  1. `saveTasteFeedback` 先改内存再写盘，写失败后 `tasteFeedback` 已标记，再点提示「已经记过啦」而实际没保存 → 改为先写盘、成功才落内存与界面，失败可重试。
  2. `saveCustomRecipes` 失败仍提示「已添加到图鉴」→ 返回布尔，失败回滚 `customRecipes`。
  3. 历史「入栈 → 写盘」导致界面条数领先存档 → 新增 `pushHistory()`，失败撤销入栈。
  4. `continueChat` 空 catch 写 pending，失败仍以 `cooking=1` 跳转会读到上一次菜品 → 记录写入结果，失败清陈旧 pending 并以 `cooking=0` 跳转。
- **测试：** `tests/cooking-storage-trust.test.mjs` 8 项（VM 执行真实 `saveHistory/pushHistory/writeTasteMemory/saveCustomRecipes` + 源码顺序守卫），8/8 通过；`node --check games/js/cooking.js` 通过。
- **登记未修（P2 / 待产品决策）：** 历史与图鉴为全局键不按角色过滤（口味档案已隔离）；`progress.dishes` 出锅即计数；自定义配方可重复添加同名组合。
- **BLOCKED：** 世界事件等待 `ECO-LINK-002`；角色世界书/记忆/人设协议未接入（共享 `PhoneContext` 仍会拼入全量世界书与财务快照），本应用只用角色卡 + 本应用口味记忆，不复制世界书实现。
- **未验证：** Vite 全站构建、Chromium 375/390/430、真机、真实配额场景。

**2026-11-24 总控续接：** PR #431 代码已在原分支补齐 #432 已入主线的试吃并发/旧响应防串写守卫；`games/js/cooking.js` 完整语法检查通过。专项 Node/浏览器 QA 待独立复核，不据此声明发布。

## 2026-11-23 · APP-MUSIC-001 · 音乐应用提示与写入可信性

- **分支 / PR：** `APP-MUSIC-001-storage-trust` · Draft PR。基线 main `40b671bb`。未合并、未部署。
- **应用构成：** `music/music.html`（1653 行单文件），引入 `home-indicator.js` 与 `phone_storage.js`。键：`music_state`、`music_recent`、`music_fav_list`、`music_fav_count`、`music_played_count`、`music_profile_name/handle/bg`、本地曲目元信息键。
- **P0 已修（本轮最重要的发现）：**
  - 页面里有 4 处调用 `toast(...)`，但**整个文件既没有定义 `toast`，也没有 `#toast` 节点**，`home-indicator.js` 也不提供。这些调用会抛 `ReferenceError`：
    - `if(!t){toast('曲目不存在');return;}` → 变成抛错而不是安全返回
    - 本地音频缺失时的「已从历史/收藏中移除」提示 → 抛进外层 `catch` 再抛一次 → `playTrack` 变 unhandled rejection，播放器卡住
    - `catch(e){toast('音频加载失败')}` → 用户看不到任何原因
    - 导入失败分支 `catch(err){tracks.pop();toast('本地导入失败…')}` → 错误原因不可见
  - 修法：补一个统一 `toast()` 实现（自建 `#musicToast` 节点 + 自动收起 + 复用节点不堆叠），并补 `env(safe-area-inset-bottom)` 的样式，不依赖新增外部文件。
- **P1 已修：**
  1. `saveProfileEdit()` 三条 `setItem` 裸调后立刻 `renderProfile(); closeProfileEdit();` → 容量满时抛异常，昵称没存上、编辑面板留在原地且没有任何说明。改为按结果分支：任一失败就提示「没能保存，清出空间后再点一次保存」并保持面板打开。
  2. `music_played_count` / `music_fav_count` 裸调 → 抛未捕获异常打断 `saveState()` 与 `showNP()`。改走统一入口。
  3. `saveRecentIds` / `saveFavIds` / `saveLocalTracksMeta` 的空 catch → 收藏、历史、本地曲目元信息静默丢失。改为返回布尔 + 同会话只提示一次。
  4. `saveState()` 断点续播写入失败保持静默（低频、非关键），但不再吞掉异常对象。
- **测试：** 新增 `tests/music-storage-trust.test.mjs`（8 项，VM 跑真实 `toast` / `saveLocal` / `saveFavIds` / `saveProfileEdit`），8/8 通过。
- **登记未做：** 音乐应用不接角色人设/记忆（只有 `getMyProfile` 读取本机资料）；不产出世界事件（依赖 `ECO-LINK-002`）；本地音频走 IndexedDB，配额错误提示依赖浏览器实现。
- **未验证：** Vite 全站构建、Chromium 375/390/430、真机、真实音频播放与配额场景。

**2026-11-24 总控续接：** 在原 PR 上与当前 main 进行源代码对齐；原先 `saveProfileEdit()` 三字段写入仍可能部分成功，现补写入前快照、逐字段写入回读、失败反向回滚、回滚不能完成时明确提示部分数据风险；旧存储键不迁移。新增第三字段失败专项测试。尚需公共 QA 门禁，未合并/未部署。

## 2026-11-23 · APP-GAMES-001 · 游戏大厅首轮核查与存档写入可信性

- **分支 / PR：** `APP-GAMES-001-storage-trust` · Draft PR。基线 main `40b671bb`。未合并、未部署。
- **应用构成：** `games/games.html`（3441 行，7 段内联脚本，305 KB）。依赖 `native-feel.js`、`nav.js`、`phone_storage.js`、`phone_api.js`、`js/immersive-v21.js`、`js/interrogation-v20.js`。存储键：`maomao_game_role`、`maomao_game_stats_v1`、`maomao_game_pending_<roleId>`、`maomao_detective_progress_v1`、`maomao_detective_team_v1`、`maomao_detective_theme_v1`、`maomao_detective_generated_cases_v1`、`immCasesDone`、`maomao_code_len`。
- **核查结论（源码级）：**
  - 角色接入：`loadRoles()` 走 `PhoneStorage.getCharacters()`，`activeRole` 由 `maomao_game_role` 记住，侦探进度按 `activeRoleKey()` 分桶，AI 请求按当前角色构造人设——**角色隔离正确**。
  - 侦探玩法链路完整：案件档案、调查队、审讯、线索、结案、生成新案、主题切换都有真实处理器。
  - **写入层是短板：10 处 `localStorage.setItem` 全部裸调，没有任何 try/catch 或结果判断。**
- **P1 已修：**
  1. `saveCaseProgress()`（侦探核心存档，被审讯/线索/结案等多处调用）裸调 → 容量满时抛未捕获异常，调用方后续渲染直接中断。改为返回布尔。
  2. `saveStat()` 裸调 → 抛异常导致 `renderRoles()` 不执行，战绩界面停在旧值但没有任何提示。
  3. `selectRole()` 裸调后无条件提示「已切换搭档」→ 实际没存上，刷新回到上一位。改为按结果分支提示。
  4. `generateDetectiveCase()` → AI 已成功、只是存不下时，`setItem` 抛错被 `.catch()` 捕获，提示变成「生成失败，请检查 API 配置」——**错误归因**，用户会去乱改 API。改为区分「AI 失败」与「存不下」，并说明刷新后会消失。
  5. `addChatAfterGame()` 的 `catch(e){}` → 战场小结没写进去仍跳转，聊天页会读到**上一次的旧草稿**冒充这一局。改为失败时清除陈旧 key、明确提示、延迟跳转。
  6. `toggleDetectiveRole()` 裸调 → 抛异常导致 `startCase()` 不执行，点队伍按钮像卡死。
- **做法：** 新增 `saveRaw(key,value,quiet)` / `saveJSON(key,value,quiet)` 与 `warnGameStorage()`（同会话只提示一次，避免连点刷屏），10 处写入全部路由到统一入口；`quiet` 用于迁移/默认值这类无感写入。
- **测试：** 新增 `tests/games-storage-trust.test.mjs`（9 项，VM 跑真实 `saveRaw/saveJSON/saveCaseProgress/selectRole/saveStat`），9/9 通过；7 段内联脚本全部 `vm.Script` 解析通过。
- **登记未做（需产品决策）：** 游戏大厅只读角色卡 + 记忆无关；不产出世界事件（依赖 `ECO-LINK-002`）；侦探案件生成为付费调用，无次数限制或失败重试预算控制。
- **未验证：** Vite 全站构建、Chromium 375/390/430、真机、真实配额场景。


## 2026-11-26 · UI-CONTACT-001 · Contacts neutral background continuity

- **Owner request:** Make the entire default contacts page background visually continuous. The Home Indicator is the return-to-desktop control and is intentionally unchanged.
- **Base:** main `7f666f1d53c593d341b390442e0e4ff1d0a8f39d`.
- **Working branch:** `UI-CONTACT-001-unify-contacts-background`.
- **Implementation:** changed only the default `.phone-mockup` background in `chat/contacts/contacts.html` from `#FFFFFF` to `#FAFAFA`, matching the existing `.contact-stage`. White search/list surfaces remain unchanged. Silver Butterfly and WeChat theme-specific shell backgrounds continue to override the base rule.
- **Regression coverage:** added a focused assertion to `tests/chat-regression-contract.test.mjs` (already included by `npm run test:chat:contract`) for the matching shell/stage colors and preservation of the two theme overrides.
- **Protected behavior:** `shared/js/nav.js` and `shared/js/home-indicator.js` are byte-for-byte unchanged. No navigation geometry, Home Indicator color/size/position, storage, or data behavior was changed.
- **Concurrent PR review:** existing contact/theme PRs #199, #205, #273 and #531 were inspected. Their current patches affect separate feature/script/theme-asset areas; this change is limited to the base shell background rule and the dedicated contact-background assertion.
- **QA baseline and candidate:** The live Worker was v177 (deployment `4023db99-793e-4f64-8804-3841f3d44843`). Candidate `8abeaf52923ebcb39d5270dbe066b089d33b7faf` was created on `integration/qa-ui-contact-001-v177-20261126` directly from the deployed v177 source commit `4085d068297149142e4ec1bdde0739b05413cfe0`, preserving the live baseline.
- **Source checks:** shell/stage color match, Silver Butterfly override, WeChat override, and unchanged navigation/Home Indicator source hashes all passed.
- **Runtime validation:** QA verify run [45784272072](https://github.com/Bella0960/web-runtime-lab/actions/runs/45784272072) passed. The isolated release run repeated the required regression, Vite build and Chromium gates and passed; its origin-check also confirmed the deployed QA origin. Verify output recorded Chromium metrics at 375/390/430. A separate manual screenshot of the contacts page was not captured.
- **QA release:** [run 45785677703](https://github.com/Bella0960/web-runtime-lab/actions/runs/45785677703) succeeded with `qa-only`. Cloudflare Worker `maomao-aw-qa-20261114` is now v178; deployment `0229a215-f166-43ee-8da0-94a319f89143`, version `15803b11-18b2-4521-922d-a87b4b2fdebb`, 100% traffic, created 2026-11-26 09:02:38 UTC. The release's `origin-check` passed for the tested candidate SHA.
- **Release boundary:** no merge to `main`, no production deployment, no identity-core deployment, and no APK update.
- **Status:** QA v178 DEPLOYED; owner visual confirmation after refreshing the contacts page remains pending.


### R80-A — gate 49 concentrated compatibility repair (CI pending)
- Scope: existing #614 / qa/chat-core-integration-r74, parent c30d6e0bb282af791b2a275acf7fe339619980a7. R79 full preflight job 144484358671 reproduced old gate 3 and passed its repair; gate 49 alone failed (2677 pass / 28 fail / 1 skipped).
- Compared actual QA baseline 70f89001ebc4f1f523efbb470b054012736a6804 against R79. Repairs target real test harness contracts: 12 transport cases load actual PhoneAPI guard with valid synthetic messages; async source extraction awaits real source blocks; group-create fixtures supply real menu ID; history assertions retain baseline ownership and atomic writer; E2E owns loopback source server; resource/Worker/abort assertions follow current runtime while preserving security. Added empty-message denial and menu-entry persistence coverage. No runtime product, storage, identity, SW or release-script edits.
- Local git checkout unavailable (GitHub DNS resolution failed). Changes are not yet verified by Node/Playwright/full gate 49. Existing PR CI must report actual results; no QA release or approval, no archive invalidation. Retain prior candidate and all assertions.

- R80-A follow-up: run 47184346489 / job 144532033366 reports gate 49: 2703 passed, 1 failed file, 1 skipped; the real-page worldbook E2E passed. The remaining file failed to parse because the R80 patch omitted the opening parenthesis of AsyncFunction at line 81. Restore only that parenthesis; all original assertions remain. Further CI verification required.

## R87 · QA #120 手机布局修复

- 基线 `e0b6291e6e802e7d4d45c770591cbdee512ee4ba`。修复默认主题的朋友圈工具栏和通讯录索引串出、聊天首页无封面时的占位、单行语音气泡、个人页新封面清晰度及签名对比度。
- 聊天加号改为左侧纵向菜单，沿用原功能分派、群聊分区和更多入口。白灰外观与项目统一。封面保留原有存储方式，旧图按原样读取。
- 源码基线差量冲突扫描覆盖 208 个开放 PR，记录 66 个 PR 的文件交集。正式组批仍须按当前已批准任务范围运行硬审计。
- 本地构建、47 项定向断言、默认及微信主题 375/390/430px 浏览器检查通过。真机及正式 QA 发布由总控另行验收。

### R87 BUG-006 — 加号菜单交接修复

- 以 #618 的 `daf591cd5787df4579e3dd5a22e3fc08e7c9f6c9` 为父提交。参考原视频核对初次展开、上滑和收起。菜单使用底部起始的透明滚动列表、局部背景虚化和白灰细线图标。
- 样式限定在聊天详情页的加号菜单。现有单聊、群聊、更多入口与功能分派沿用原实现。无数据迁移。需要回退时可撤销本分支提交。
- 本地构建通过。聊天契约 30 个测试文件全过，多页原子场景 30/30。Chromium 的 375/390/430/1280 CSS px 与默认、iMessage、微信主题共 12 组通过，覆盖列表滚动、收起、输入恢复和群投票入口，另核对手机视口缩高和模拟底部安全区。
- 390px 录屏待所有者视觉验收。原生系统键盘和 Android PWA 真机待验证。此次未合并或发布。

## R88 · Mao. Soft 桌面默认图标

- 基于 QA #120 源码 `e0b6291e6e802e7d4d45c770591cbdee512ee4ba`，在独立分支 `r88/mao-soft-desktop-icons` 实施。素材来自 `design/mao-soft-library-001` 的 `1a95508bd6de9152e6b02fb635b28ca782d37846`，41 款 82 个源文件齐全。运行时选用的 33 个白实心 SVG 与原件逐字节一致。
- 复用原 28 项分配，包括已定稿的聊天、音乐、日记。其余一次抽选并固定。主题工作台对应浆果，管理中心对应牛奶，一点运气对应刺猬，邂逅对应牛角包，店铺对应星星。
- 维持桌面入口、顺序、尺寸和现有外观偏好，默认底色为 `#C9C9C9`。图标设置从桌面沿用 SVG 画布比例与资源路径。自定义图覆盖及清除后恢复默认图均通过浏览器检查。无数据迁移。回退可撤销本任务提交。
- Vite 构建、桌面布局和图标预设契约通过。Chromium 375/390/430px 图标几何共 15 组，33 个桌面路由和启用 Service Worker 的导航回归通过。技术验收使用本地浏览器。未合并或发布。


## R91 · Chat and desktop photo visual finish

- Owner-authorized task `R91-CHAT-UI-01`, branch `r91/chat-visual-final-squashed`, stacked on R90 candidate head `b8552b4a408bb2961df4eacce306e884b4f22d98`.
- Added the R91 runtime through the existing `chat-beauty.js` entry and a scoped stylesheet. No chat-local Theme Studio, extra composer button, or second contact-group manager was added.
- The existing header video-call button and attachment photo-picker button remain functional. Their camera/image glyphs are replaced with approved Mao. Soft star and flower SVGs. The original video-call action is not removed.
- Empty chat/profile/Moments cover states use clear light-grey placeholders and retain their original upload handlers. Cover overlays/veils are removed; user-uploaded images are not blurred.
- Desktop home image areas were identified as the postcard background and polaroid photo. On first R91 load, only `ds_postcard_v1.bgTop` and `ds_polaroid_v1.img` are reset to empty; the postcard avatar/name/signature and all other local data remain. Both image areas show soft grey placeholders, open the image picker, and retain sharp user uploads.
- Added left-swipe chat-list actions: pin, unread, mute and remove. Pin uses the existing `chat_pin_<id>` sort contract; unread updates existing read pointers; mute is honored by `chat-notifier.js` while unread counts remain; remove only hides the row using a separate hidden-ID list and retains chat history/group records. Delete styling is restrained pale red.
- The exact redundant contact tagline is removed on initial and late DOM insertion. Original bunny fallback remains limited to missing avatars; existing image/group avatars are preserved.
- Verified the Moments source already removes `m_seed_` and `m_test_` preview records and fake SVG image placeholders while retaining other records. No blanket clearing of Moments data was added.
- Added `tests/r91-chat-ui-contract.test.mjs` and `tests/r91-chat-ui.browser.mjs`, registered in the chat regression workflow. Updated the tutorial catalog for chat-list actions and desktop photo widgets. PWA cache generation is v313 and precaches the new runtime/styles. CI is pending; do not claim the build/browser gates passed until PR checks return green.
- No merge, QA publish, or production release has been performed.
