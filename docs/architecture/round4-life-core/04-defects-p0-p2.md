# MAOMAO 第四轮架构审计 04：P0/P1/P2 缺陷清单

审计时间：2026-12-18。以下缺陷按“是否影响数据安全、角色隔离、核心生活连续性、可回滚交付”分级。状态只代表本轮是否处理；未处理项不标记完成。

## P0：阻断“角色独立、持续、可信生活系统”的问题

| ID | 问题 | 代码证据 | 影响 | 本轮状态/后续要求 |
|---|---|---|---|---|
| P0-01 | 查手机旧业务集中在约 111KB 的 `inspect-feature.js`，渲染、AI 生成、校验、玩家内容保留、跳转和持久化耦合 | `inspect-phone/inspect-feature.js`；`inspect_story_v1_*` | 改一个应用容易影响其他板块；难以独立测试账本、订单、备忘录等真实业务 | 本轮不重写旧引擎；新增 `inspect-phone/life/` 领域核心。后续通过适配器逐步接入，禁止一次性大迁移 |
| P0-02 | 旧生活时钟直接改写 notes、wallet、map、album、moments、forum、device、chat 等多个 section | `inspect-phone/inspect-life-clock.js` | 虽然已有 `storyEventId`、幂等和自动来源淘汰，但应用数据仍未拥有独立 Repository，长期会出现字段契约漂移和跨应用误写 | 保留现有保护；后续把“确定性场景编排”改为调用 LifeEventService + 各应用服务，不直接跨模块改内部数组 |
| P0-03 | 角色生活状态、统一事件、AI 生成提交边界此前没有独立公共实现 | 旧实现以剧情 `sections/facts/lifeClock` 为主；参考项目主要是 Dexie snapshots/events 与“用户偷窥 App”事件 | 容易每次打开重新生成、各应用故事矛盾、生成失败覆盖旧数据 | 本轮已新增 LifeState、Timeline、Repository、Context、Generation 服务并通过 8 个 Node + 浏览器验收；尚未接入可见 UI 和旧数据迁移 |
| P0-04 | 账号认证模式与本地演示模式存在上下文策略差异 | `inspect_account_guard.js` 无注入时为 `local-demo`；`phone_context.js` 在认证账号不匹配/无上下文时 fail-closed | 若强行复用 PhoneContext，本地演示可能不可用；若忽略 guard，认证态可能读写错误账号 | 本轮 Life Core 显式支持 `local-demo` 与 `ma.<accountId>`，认证异常不降级。仍需 Worker/浏览器认证环境和服务端角色授权验证 |
| P0-05 | “核心记忆”缺少稳定公共读取契约，长期记忆与核心记忆产品概念未完全对齐 | 稳定键为 `chat_memories_<roleId>`；`life-context-builder.js` 仅接长期记忆并报告 `CORE_READER_NOT_CONFIGURED` | 不能宣称 AI 已完整读取核心记忆，也不能新建第二套记忆数据 | 后续先审计 `memory_space_v2.js`、世界书/角色协议和可能的固定记忆字段，再通过 `memoryReaders.core` 接入 |
| P0-06 | 查手机要求的相册、备忘录、日历、资产、购物、外卖、浏览器、邮箱、统一 Social 尚未全部成为独立真实业务模块 | `inspect-phone/phone.html` 与 `inspect-feature.js` 内存在多个剧情板块；`wallet/takeout.html`、`wallet/shop.html` 是独立页面但未与查手机角色生活建立账本/订单事务 | 页面能展示不等于可创建、保存、刷新、关联和恢复；资产可能只是合理余额 | 第二至第四批按应用逐个建 Repository/Service/UI 与测试；资产必须有真实交易账本，Social 只能是一个统一应用 |
| P0-07 | 真实模型 API、账号切换、云端同步、真机/PWA 尚未在本轮验证 | 本轮 AI 浏览器测试使用注入失败 requester；Node 测试使用假生成结果；未调用真实外部模型 | Mock/本地通过不能证明真实模型、Worker、推送、iOS Safari 或 Android WebView 可用 | 报告中明确“未真实联调”；后续单独记录请求、响应、耗时、错误和设备证据 |
| P0-08 | 旧数据迁移与版本兼容风险 | `inspect_story_v1` 校验 `schema===1`；新 Life Root 为独立 `schema=1` | 若直接替换旧键或自动迁移失败，可能丢失角色剧情、玩家编辑和聊天关联 | 本轮不迁移、不删除旧键；未来迁移必须先备份、可回滚、保留玩家内容并提供迁移校验报告 |

## P1：影响可靠性、可维护性和验收效率

| ID | 问题 | 证据/范围 | 建议 |
|---|---|---|---|
| P1-01 | 全项目存在 398 个静态存储 key 引用、14 个显式 IndexedDB 库，动态 key 尚未完全归类 | `generated-inventory.json` | 后续按域补 Repository 目录和 key 命名规范；新模块统一 `mao.<domain>.v1` 或现有前缀兼容 |
| P1-02 | 世界书存在生产绑定器和诊断 resolver 两套近似逻辑 | `role-worldbook-bindings.js` 与 `worldbook-resolver.js` | 生产只使用 `RoleWorldbookBindings.filterBooks`；诊断文件明确标注，不接成第二决策源 |
| P1-03 | 聊天历史存在 `chat_history_*`、`phone_data_v2`、原子写入和云收件箱等多路径 | `phone_storage.js`、`chat-history-atomic.js`、`chat/cloud-inbox.html` | 生活上下文只读适配，不参与聊天写入；后续如接入近期消息需复用原子读取接口 |
| P1-04 | 时间连续性规则分散在生活时钟和页面渲染中 | `inspect-life-clock.js`、旧 section 时间字段 | 统一使用 `scheduleStatus()` 和事件 `occurredAt/scheduledAt/lifecycleStatus`；各应用不得自行把过期日程改成未来 |
| P1-05 | 跨应用事件缺少业务投影器 | 新事件服务已能记录关联，但日历/账本/相册等投影器尚未实现 | 后续为每个应用实现明确的事件处理/提交用例，而不是让 AI 一次写所有表 |
| P1-06 | 浏览器测试目前覆盖 390/768 与桌面 Chromium，不覆盖真机软键盘、安全区、PWA 离线和 WebKit | `tests/inspect-life-core.browser.mjs` | 每批 UI 完成后补 Android、iOS/iPadOS、Safari/Chrome 与键盘视口证据 |
| P1-07 | 存在过期导航测试仍打开旧聊天详情路由 | `tests/home-indicator-hit-area.test.mjs` 曾记录 `/chat/chat/chat-detail.html?id=c_test` | 不归因到 Life Core；单独修复测试夹具，避免为旧测试改动共享 Home 组件 |
| P1-08 | QA 流程要求 baseline/design/execution receipt 与交付文档，代码提交和 QA 证据需要同步 | `qa-results/round4-life-core/qa-run.json` | 每批提交后更新 execution receipt、测试命令、SHA 和未验证项 |

## P2：结构、文档与体验一致性

| ID | 问题 | 建议 |
|---|---|---|
| P2-01 | 部分应用目录命名与产品名称不完全一致，例如外卖/购物位于 `wallet/`，直播位于 `companion/` | 不急于移动文件；先在架构清单中记录真实路径，避免破坏缓存和旧链接 |
| P2-02 | 机器扫描包含 `docs/`、`previews/`、构建产物同名文件，容易误判生产页面数量 | 审计报告区分源码入口、文档 HTML、预览和 `dist/` |
| P2-03 | 旧查手机视觉已签收部分与新增底层无可见连接，用户暂时看不到 Life Core 变化 | 第二批选择日历/备忘录/相册做最小可见闭环，不做无关视觉重设计 |
| P2-04 | 全局设计偏好为黑白灰、纯白底、充足留白和折叠式复杂操作；后续应用 UI 需沿用已确认手机桌面 | 不改成杂志/作品集布局；每个应用保持正常手机信息架构 |
| P2-05 | 自动生成内容的来源、时间和“是否角色真实生活”需要在 UI 上可追踪 | 后续详情页可使用事件 ID/来源应用做低调调试信息或用户可见的时间线，不暴露技术字段给普通用户 |

## 本轮处置结论

- 已从 0 到 1 修复 P0-03 的“底层缺失”部分，并为 P0-04、P0-08 建立安全边界。
- P0-01、P0-02、P0-05、P0-06、P0-07 仍未完成，不能宣布第四轮整体达到 95 分。
- 第一批可作为独立、可回滚的架构基础提交，但不能替代后续应用业务闭环和真机/真实 API 验收。
