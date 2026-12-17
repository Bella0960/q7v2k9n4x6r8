# MAOMAO 第四轮架构审计 02：接口契约清单

本清单记录已在代码中确认的调用关系。未真实发起网络请求或未在浏览器认证态验证的接口，均标记为“静态接通/待运行验证”，不写成线上联调通过。

## 1. 账号与角色身份

| 接口 | 代码位置 | 输入 | 返回/副作用 | 审计结论 |
|---|---|---|---|---|
| `InspectPhoneAccountGuard.readInjectedAccountId()` | `shared/js/phone/inspect_account_guard.js` | `meta[name="mao-account-id"]` | 服务端注入账号 ID；不信任 URL/localStorage 自报 | 认证态以 Worker/服务端注入为准 |
| `InspectPhoneAccountGuard.readRuntimeScope()` | 同上 | `window.__MAO_ACCOUNT_SCOPE__` | `{ready,accountId,authenticated,...}` | scope 未就绪或账号不一致时 fail-closed |
| `InspectPhoneAccountGuard.state()` | 同上 | 可选 `{meta,scope,location}` | `{mode,accountId,authenticated,ready,reason}` | 无注入时为 `local-demo`；有注入但不合法时为阻断状态 |
| `InspectPhoneAccountGuard.canRead(state)` | 同上 | guard state | boolean | 阻断态不得读取账号数据 |
| `MaoInspectLife.resolveAccount()` | `inspect-phone/life/index.js` | 当前页面 meta/scope/location | `{accountId,mode,blocked,reason}` | 新 Life Core 与旧 guard 对齐；阻断时不降级到本地账号 |
| `MaoInspectLife.storageKey(accountId,roleId)` | `inspect-phone/life/life-contracts.js` | 账号、角色 ID | `inspect_life_core_v1:<scope>:role.<id>` | 角色 ID 经 `encodeURIComponent`；账号和角色双层隔离 |
| `PhoneContext.buildPhoneRoleContext(roleId, options)` | `shared/js/phone/phone_context.js` | 角色 ID、可选账号/角色数据 | 角色、聊天、记忆、世界书、设置等聚合上下文 | 认证账号不匹配时会拒绝；无认证账号的本地演示可能抛错，因此 Life Context 使用独立 fail-soft 只读适配 |

**P0 注意**：URL `?id=<roleId>` 只能选择当前账号可见角色，不能作为账号授权凭证。当前 Life Core 已隔离存储 key，但尚未在 Worker/云端接口层验证角色归属；云端同步建设前必须补服务端授权。

## 2. 角色卡、世界书、记忆与聊天

| 接口 | 代码位置 | 输入 | 返回结构 | 异常/空态 |
|---|---|---|---|---|
| `PhoneStorage.getCharacters()` | `shared/js/phone/phone_storage.js` | 无 | 角色数组，主键 `ai_custom_characters` | 解析失败返回 `[]`，调用方需处理空角色 |
| `PhoneStorage.getWorldbooks()` | 同上 | 无 | 世界书数组，主键 `phone_worldbooks` | 损坏时返回空数组并由旧层记录 |
| `RoleWorldbookBindings.filterBooks(roleId, books, role)` | `shared/js/phone/role-worldbook-bindings.js` | 角色 ID、全部世界书、可选角色卡 | 当前角色显式绑定且启用的世界书 | 无绑定时返回空集合，不读取全部世界书 |
| `MemoryRecall.getMemories(roleId)` | `shared/js/phone/memory_recall.js` | 角色 ID | 长期记忆数组，键 `chat_memories_<roleId>` | 无数据/损坏按空或错误结果处理，需以具体方法版本为准 |
| `PhoneStorage.result.getMemories(roleId)` | `phone_storage.js` result 命名空间 | 角色 ID | `{ok,value,error,meta}` | `NOT_FOUND` 可作为空态；其他错误不得伪装成无记忆 |
| `PhoneStorage.result.getChatHistory(roleId)` | 同上 | 聊天/角色 contact ID | `{ok,value,error,meta}` | 无历史时可能为 `NOT_FOUND`；旧 `chat_history_<id>` 与 `phone_data_v2` 存在兼容回退 |
| `LifeContextBuilder.build()` | `inspect-phone/life/life-context-builder.js` | `{roleId,accountId,now,chatLimit,memoryLimit}` | `{identity,worldbooks,memories,chatMessages,lifeState,recentEvents,warnings,readAt}` | 可选数据源失败进入 `warnings`，不串角色；核心记忆读取器未配置时给 `CORE_READER_NOT_CONFIGURED` |
| `LifeContextBuilder.buildPrompt(context)` | 同上 | `build()` 结果 | 中文系统/用户文本素材 | 只组装事实，不生成内容；不输出其他角色数据 |

**核心记忆结论**：当前稳定可复用的是 `chat_memories_<roleId>` 长期记忆。未发现可直接声明为“核心记忆正式 API”的公共 Repository；Life Core 保留 `memoryReaders.core` 扩展点，不新建第二份记忆数据，也不把长期记忆冒充核心记忆。

## 3. AI 请求与生成提交

| 接口 | 代码位置 | 契约 | 失败策略 |
|---|---|---|---|
| `PhoneAPI.complete(options)` | `shared/js/phone/phone_api.js` | 通用文本请求；处理 API 配置、消息预算、超时、取消、账号 scope 和监控 | 非 2xx、超时、中止、配置缺失均返回错误结果或抛错，取决于调用封装 |
| `PhoneAPI.completeJSON(options)` | 同上 | 结构化 JSON 生成；查手机旧生成链路实际使用 | JSON 解析/结构校验失败不得提交业务数据 |
| `createPhoneAPIRequester()` | `inspect-phone/life/life-generation-service.js` | 将 `PhoneAPI.completeJSON` 适配为 `{data,raw}` | `result.ok!==true` 时抛出带 code/message 的错误 |
| `normalizeGeneratedPlan(raw, context)` | `inspect-phone/life/life-contracts.js` | 校验并归一化 `{summary,mood,statePatch,events}` | 非法事件类型、来源、时间、空补丁等抛出明确错误 |
| `LifeGenerationService.generatePlan(options)` | `life-generation-service.js` | 只读上下文 + AI 请求 + 结构归一化 | 不写 Life Root；失败保留原数据 |
| `LifeGenerationService.commitPlan(plan, options)` | 同上 | 单事务写状态、事件、生成游标和幂等键 | 重复 `generationKey` 返回 `duplicate`；提交失败由 Repository 事务回滚 |
| `generateAndCommit(options)` | 同上 | 生成与提交的编排入口 | 任一步失败均不覆盖旧状态；AI 成功但提交失败时返回/抛出提交错误，不假装已保存 |
| `generateDailyIfNeeded(options)` | 同上 | 按 `cursor.lastDailyGeneratedDay` 每日最多一次 | 日期未变化不重复请求；强制刷新需显式 `force:true` |

AI 输出只允许产生 Life State 增量补丁和受支持的事件草案。应用专属字段必须放在 `event.data`，后续各应用 Repository 才是这些业务数据的正式归属；不能让 AI 直接写任意 localStorage key。

## 4. Life State / Timeline / Repository

| 接口 | 位置 | 作用 |
|---|---|---|
| `LifeRepository.load()` / `read()` | `life-repository.js` | 读取并校验单账号单角色 Root；不存在时初始化 |
| `LifeRepository.initialize()` | 同上 | 幂等创建 `kind=mao.inspect.lifeRoot`、`schema=1`、空 state/events/revisions |
| `LifeRepository.write(root)` | 同上 | 写入后立即读回校验；身份字段不一致或回读失败时不继续 |
| `LifeRepository.mutate(fn)` | 同上 | 读取—修改—校验—写入的同步事务边界；异常不写 |
| `LifeRepository.exportRaw()` | 同上 | 导出当前原始 JSON 字符串，供失败保护测试/备份使用 |
| `LifeStateService.get()` / `patch()` | `life-state-service.js` | 领域白名单增量更新、版本递增、revision 历史 |
| `LifeEventService.record(input)` | `life-event-service.js` | 单事件追加；自动 ID/时间/账号角色；支持 `idempotencyKey/sourceEventId` 去重 |
| `LifeEventService.recordMany(inputs)` | 同上 | 同一事务批量追加；重复项不产生重复事件 |
| `LifeEventService.list(query)` | 同上 | 按类型、来源、时间范围、关联 ID、限制查询并按时间排序 |
| `LifeEventService.timeline(query)` | 同上 | 面向时间线的查询投影 |
| `scheduleStatus(event, at)` | `life-contracts.js` | 统一推导 `upcoming/due/completed/cancelled`，未来日程不会因记录时间是现在而被误判完成 |

## 5. 旧查手机链路（必须兼容，不能直接删除）

| 接口/结构 | 位置 | 说明 |
|---|---|---|
| `InspectPhoneFeature` 挂载与解锁流程 | `inspect-phone/inspect-feature.js` | 负责锁屏后渲染、剧情读取/生成、玩家内容保护和跳转聊天 |
| `inspect_story_v1_<encodeURIComponent(roleId)>` | 同上 | 旧剧情 Root；校验 `schema===1`、`roleId`、`sections`、`facts` |
| `InspectLifeClock` 回填/推进 | `inspect-phone/inspect-life-clock.js` | 以确定性场景跨多个 section 写入同一 `storyEventId`；只淘汰 `origin==='autonomous_story'` 数据，最多回填 7 天 |
| `InspectInteractionBridge` | `shared/js/phone/inspect_interaction_bridge.js` | 记录“查看者/用户在角色手机中做了什么”的操作线索，不是角色本人生活事件 |
| `InspectNativeView` | `inspect-phone/inspect-native-view.js` | 原生风格板块渲染增强 |

**契约边界**：`InspectInteractionBridge` 的主体是“玩家查看/操作痕迹”，新 `LifeEventService` 的主体是“AI 角色自身发生的生活事件”。二者可以关联，但不能互相替代。

## 6. 本轮测试覆盖的契约

- Node：`tests/inspect-life-core.test.mjs`，8 项。
  - 账号/角色 key 与 Root 身份隔离。
  - 状态增量、受保护字段、revision 历史。
  - 事件关联、幂等、来源去重、日程状态。
  - 刷新恢复与损坏数据 fail-closed。
  - AI 失败不覆盖、合法方案事务提交。
  - 上下文角色隔离与角色名解析。
  - `createLifeCore()` 工厂初始化。
- 浏览器：`tests/inspect-life-core.browser.mjs`，390/768 两视口。
  - 真实 `phone.html` 加载 ESM 并自动初始化。
  - 事件写入、刷新恢复、角色 B 隔离。
  - 假 AI 超时后原始 localStorage 不变。
  - 无未捕获页面异常、无横向溢出。

未覆盖：认证 Worker 注入、真实模型返回、真实账号切换、云端同步、Android/iOS/Safari/PWA/软键盘和安全区。
