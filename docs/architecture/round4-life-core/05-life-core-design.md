# MAOMAO 第四轮架构审计 05：Character Life Core 设计

本设计对应代码目录：`inspect-phone/life/`。

## 1. 模块图

```text
phone.html
  └─ <script type="module" src="./life/index.js">
        └─ window.MaoInspectLife.bootstrap()
                 │
                 ├─ resolveAccount()
                 ├─ PhoneStorage.getCharacters()
                 ├─ LifeRepository
                 ├─ LifeStateService
                 ├─ LifeEventService
                 ├─ LifeContextBuilder
                 └─ LifeGenerationService
```

| 模块 | 职责 | 不负责什么 |
|---|---|---|
| `life-contracts.js` | schema、key、ID、时间、状态补丁、事件和 AI plan 校验、深合并、初始状态 | 不访问 localStorage，不调用 AI |
| `life-repository.js` | 单账号单角色 Root 读取、初始化、写入回读、损坏保护、事务 `mutate()` | 不生成业务内容，不直接操作其他应用 key |
| `life-state-service.js` | 按领域增量更新状态、版本号、revision 历史 | 不追加事件，不调用模型 |
| `life-event-service.js` | 事件追加、批量追加、幂等、来源去重、关联、排序和查询 | 不直接渲染 UI，不修改应用专属表 |
| `life-context-builder.js` | 只读组装角色卡、世界书、长期记忆、聊天、状态和事件 | 不写记忆/聊天/世界书；数据源失败只产生 warning |
| `life-generation-service.js` | AI 请求、响应归一化、生成与提交分离、每日生成幂等 | 不直接操作 DOM，不把 AI 原始 JSON 当合法数据落库 |
| `index.js` | ESM 出口、账号解析、工厂、当前 `phone.html?id=` 自动引导 | 不自动请求 AI，不接管旧锁屏和桌面渲染 |

## 2. Character Life State 结构

```ts
type LifeState = {
  identity: {
    displayName?: string,
    ageStage?: string,
    occupation?: string,
    city?: string,
    personaSummary?: string
  },
  current: {
    status?: string,
    mood?: string,
    energy?: number,
    location?: string,
    activity?: string,
    available?: boolean
  },
  habits: {
    routine?: unknown,
    preferences?: unknown,
    sleepSchedule?: unknown
  },
  schedule: {
    timezone?: string,
    items?: unknown[]
  },
  relationships: {
    contacts?: unknown[],
    closeness?: Record<string, number>,
    flags?: unknown
  },
  finance: {
    currency?: string,
    summary?: unknown,
    budget?: unknown
  },
  interests: {
    topics?: string[],
    media?: unknown,
    places?: unknown
  },
  social: {
    channels?: unknown,
    postingStyle?: unknown,
    audience?: unknown
  },
  cursor: {
    lastEventAt?: string,
    lastGeneratedAt?: string,
    lastDailyGeneratedDay?: string,
    lastTimelineAt?: string
  }
}
```

领域白名单：`identity/current/habits/schedule/relationships/finance/interests/social/cursor`。

`roleId`、`ownerAccountId`、`schema`、`revision`、`createdAt` 不允许通过普通状态补丁修改。状态更新采用深合并，但数组、显式 `null` 和删除语义由校验层控制；每次成功更新增加 `revision` 并保存补丁摘要。

## 3. Unified Life Event 结构

```ts
type LifeEvent = {
  id: string,
  schema: 1,
  roleId: string,
  ownerAccountId: string,
  type: string,                 // 例如 note.created / purchase.paid / calendar.completed
  sourceApp: string,            // notes/calendar/wallet/shopping/takeout/...
  origin: 'character_life' | 'player_action' | 'system' | 'ai_generated',
  occurredAt: string,           // 事件实际发生时间
  recordedAt: string,           // 本机记录时间
  scheduledAt?: string | null,  // 未来日程/配送等计划时间
  lifecycleStatus?: 'planned' | 'active' | 'completed' | 'cancelled' | 'failed',
  correlationId?: string | null,
  sourceEventId?: string | null,
  idempotencyKey?: string | null,
  relatedEventIds: string[],
  title?: string,
  description?: string,
  data: Record<string, unknown>
}
```

关联规则：

- 同一生活决策产生的多个应用投影共享 `correlationId`。
- 应用自己的业务主键放入 `sourceEventId` 或 `data.<app>Id`。
- 重复提交优先按 `idempotencyKey` 去重；外部旧事件可按 `sourceApp + sourceEventId` 去重。
- `relatedEventIds` 用于后续补充事件，例如订单完成关联下单事件。
- 时间线按 `occurredAt` 排序；未来计划可结合 `scheduledAt` 查询。

日程状态推导：

1. 显式 `cancelled/completed/failed` 等终态优先。
2. 有完成时间或 `lifecycleStatus=completed` 为 `completed`。
3. `scheduledAt > now` 为 `upcoming`。
4. `scheduledAt <= now` 且未完成是 `due`。
5. 没有计划时间的普通发生事件不被误判为未来日程。

## 4. AI 生成链路

```text
当前角色 + 账号 + 时间
        │
        ▼
LifeContextBuilder.build()
  ├─ 角色卡：PhoneStorage.getCharacters()
  ├─ 世界书：RoleWorldbookBindings.filterBooks()
  ├─ 长期记忆：MemoryRecall / PhoneStorage.result.getMemories()
  ├─ 近期聊天：PhoneStorage.result.getChatHistory()
  ├─ 当前 LifeState
  └─ 近期 LifeEvents
        │
        ▼
LifeContextBuilder.buildPrompt()
        │
        ▼
LifeGenerationService.generatePlan()
        │  PhoneAPI.completeJSON()
        ▼
normalizeGeneratedPlan()
  ├─ summary
  ├─ mood
  ├─ statePatch（仅白名单领域）
  └─ events[]（类型/来源/时间/数据校验）
        │
        ├─ 失败：抛出错误，不调用 commit
        │
        ▼
LifeGenerationService.commitPlan()
  └─ Repository.mutate() 单事务
       ├─ 幂等键检查
       ├─ LifeStateService.patch()
       ├─ LifeEventService.recordMany()
       ├─ cursor 更新
       └─ generationKeys 记录
```

生成与保存分离的意义：

- AI 超时、网络错误、空响应、JSON 不合法、事件字段非法时，旧 Root 完全不变。
- 即使 AI 返回了看似合理的内容，也不能直接写任意 key。
- 提交阶段如果写入回读失败，Repository 抛出错误；不能把“请求成功”说成“保存成功”。
- `generateDailyIfNeeded()` 按本地日期最多自动生成一次；打开页面只初始化数据，不自动调用模型。

## 5. 账号与角色隔离

认证账号：

```text
inspect_life_core_v1:ma.<accountId>:role.<encodedRoleId>
```

本地演示：

```text
inspect_life_core_v1:local-demo:role.<encodedRoleId>
```

`ownerAccountId` 和 `roleId` 在 Root 创建后不可变。读取到 key 与 Root 内身份不一致、meta/scope 账号不一致或认证 scope 未就绪时，初始化失败并暴露到 `MaoInspectLife.getBootstrapError()`，不会降级写入本地演示 Root。

## 6. 与旧查手机数据的关系

当前不自动迁移：

```text
旧：inspect_story_v1_<roleId>
新：inspect_life_core_v1:<scope>:role.<roleId>
```

后续接入建议采用防腐适配器：

1. 只读旧 `sections/facts/lifeClock`，转换为 Life Event 草案。
2. 导入前生成迁移报告和备份。
3. 以旧 `storyEventId` 作为 `sourceEventId` 幂等导入，避免重复。
4. 新产生的应用数据写入各应用 Repository；旧剧情仍可继续展示。
5. 保留回滚开关，不删除旧 key。

## 7. 后续应用接入模板

每个生活应用应按同一结构建设：

```text
<app>-contracts.js     # 数据结构、状态枚举、校验
<app>-repository.js    # 独立 localStorage/IndexedDB 边界
<app>-service.js       # 业务动作，例如下单、记账、完成日程
<app>-projection.js    # 可选：把 Life Event 投影到应用列表
<app>-view.js/css      # 正常手机应用 UI
```

应用服务在完成自己的业务写入后，可通过 `LifeEventService` 记录统一事件；若要求强一致，应在同一本地事务或补偿动作中处理。跨应用不能直接修改彼此 Repository，也不能由 AI 一次生成多个互相覆盖的大数组。
