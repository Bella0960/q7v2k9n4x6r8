# MAOMAO 第四轮架构审计 03：存储关系与跨应用依赖

## 1. 存储总原则

MAOMAO 当前是“localStorage 为主、IndexedDB 存大对象、可选云端 Worker 同步”的多页应用。全量静态扫描发现 398 个字符串形式的存储 key 引用、14 个显式 IndexedDB 库名；模板字符串动态 key 和封装变量传名未被完全统计，因此实际数量更多。

机器证据：

- [`generated-inventory.json`](./generated-inventory.json)
- [`generated-inventory.md`](./generated-inventory.md)

本轮没有迁移、删除或重命名任何旧 key，也没有修改正式 Worker。

## 2. 关键 localStorage 数据域

| 数据域 | 已确认 key / 规则 | 读取/写入代码 | 隔离维度 | 兼容策略 |
|---|---|---|---|---|
| 角色卡 | `ai_custom_characters` | `PhoneStorage.getCharacters()`、角色库页面 | 浏览器/账号作用域由上层桥接决定 | 字段存在 `description/persona/bio` 差异，上下文层做只读归一化 |
| 世界书 | `phone_worldbooks` | `PhoneStorage.getWorldbooks()`、`RoleWorldbookBindings` | 角色绑定 + 账号上下文 | 不使用诊断 resolver 作为生产选择器 |
| 聊天历史 | `chat_history_<contactId>`；兼容 `phone_data_v2` 等旧结构 | `PhoneStorage.result.getChatHistory()`、chat atomic/repository | 联系人/群 ID；账号隔离依赖上层 | 只读取近期消息，不迁移聊天引擎 |
| 长期记忆 | `chat_memories_<contactId>` | `MemoryRecall`、`PhoneStorage.result.getMemories()` | 角色/联系人 ID | 无数据按空态或 `NOT_FOUND` 处理 |
| API 配置 | `api_settings` | `PhoneStorage`、`PhoneAPI` | 账号/设备配置；不得进入公共 QA 仓库 | 不在报告或日志输出密钥 |
| 查手机旧剧情 | `inspect_story_v1_<encodeURIComponent(roleId)>` | `inspect-feature.js` | 角色 ID；旧版未显式账号前缀 | 保留旧数据；未来迁移必须可回滚、可校验 |
| 查手机生活时钟 | 旧剧情 Root 内 `lifeClock`/sections；`storyEventId` | `inspect-life-clock.js` | 角色 ID | 幂等回填，只淘汰自动生成项，不删玩家内容 |
| 查手机交互线索 | 交互桥自有存储/状态 | `inspect_interaction_bridge.js` | 查看者、目标角色、会话线索 | 与角色生活事件分开 |
| 新 Life Core | `inspect_life_core_v1:<accountScope>:role.<encodedRoleId>` | `inspect-phone/life/life-repository.js` | 认证账号或 `local-demo` + 角色 ID | 新独立 Root，不覆盖旧剧情；`schema=1` |
| 钱包/财务 | `finance_records` 及钱包页面相关 key | `wallet/`、财务 Repository/桥接 | 用户真实财务数据；账号作用域 | 查手机角色账本必须另设角色域，不能直接写用户账本 |
| 朋友圈 | `moments`、`moments_notifications` 等 | `chat/moments/` | 用户社交关系/角色数据混合，需按具体 Repository 核 | 查手机虚构朋友圈不能直接写真实朋友圈 |
| 论坛 | 论坛帖子、通知、媒体相关 key | `forum/`、论坛 Repository | 用户内容与角色生成内容需区分来源 | 保留原论坛业务表 |
| 设置/备份 | 外观、字体、备份、云推送等多个 key | `settings/`、备份模块 | 设备/账号配置 | 不借生活核心建设改写正式设置 |

## 3. 已发现 IndexedDB 库

静态扫描确认的显式库名包括：

- `maomao-media-store`
- `maomao-font-presets`
- `maomao_diary_photo_store_v1`
- `maomao-assets`
- `creator-db`
- `fixture_user_data`
- `held-db`
- `late-db`
- `maomao-moments-cover`
- `maomao-reading-library`
- `maomao-real-chat-keys-v1`
- `maomao-restore-point`
- `maomao-summary-guard-v1`
- `media-library`

这些库分别服务媒体、字体、日记照片、阅读、聊天密钥、恢复点等领域。Life Core 第一批只使用 localStorage JSON Root，因为目标是先建立可同步、易备份、可事务校验的状态/事件元数据；照片、音频等大对象后续仍应放各自媒体库，Life Event 只保存引用。

## 4. Life Core 存储结构

Key：

```text
inspect_life_core_v1:ma.<accountId>:role.<encodeURIComponent(roleId)>
inspect_life_core_v1:local-demo:role.<encodeURIComponent(roleId)>
```

Value Root：

```json
{
  "kind": "mao.inspect.lifeRoot",
  "schema": 1,
  "ownerAccountId": "ma.xxx 或 local-demo",
  "roleId": "role-id",
  "createdAt": "ISO 时间",
  "updatedAt": "ISO 时间",
  "revision": 0,
  "state": {
    "identity": {},
    "current": {},
    "habits": {},
    "schedule": {},
    "relationships": {},
    "finance": {},
    "interests": {},
    "social": {},
    "cursor": {}
  },
  "events": [],
  "revisions": [],
  "generationKeys": {}
}
```

事务边界：

1. `localStorage.getItem(key)` 读取原始字符串。
2. JSON parse 与 Root 身份/schema 校验；损坏时 fail-closed，不自动清空。
3. `mutate(root)` 在内存中修改并执行结构校验。
4. `localStorage.setItem(key, JSON.stringify(next))`。
5. 立即 `getItem` 回读并比较关键内容；失败时向上抛出，调用方不得宣称保存成功。

## 5. 数据关系图

```text
                         ┌──────────────────────┐
                         │ 账号注入/AccountGuard │
                         └──────────┬───────────┘
                                    │ account scope
                                    ▼
 角色卡 ai_custom_characters ───────► LifeContextBuilder
 世界书 phone_worldbooks ───────────►        │
 长期记忆 chat_memories_* ──────────►        │ 只读
 近期聊天 chat_history_* ───────────►        │
 旧剧情/生活时钟（可选只读适配）──────►        │
                                             ▼
                                    LifeGenerationService
                                             │ 校验后的 plan
                                             ▼
                         ┌──────────────────────────────────┐
                         │ LifeRepository 单事务            │
                         │  ├─ LifeStateService 增量状态     │
                         │  ├─ LifeEventService 事件时间线   │
                         │  ├─ revisions                    │
                         │  └─ generationKeys 幂等游标       │
                         └──────────────┬───────────────────┘
                                        │ correlationId / sourceEventId
             ┌──────────────┬───────────┼──────────────┬──────────────┐
             ▼              ▼           ▼              ▼              ▼
        日历 Repository 备忘录 Repo 相册 Repo     账本/订单 Repo   Social/其他 Repo
        （后续批次）      （后续）      （后续）       （后续）         （后续）
```

关键约束：

- 各应用业务数据仍保存在自己的 Repository/key/IndexedDB 中。
- 跨应用关联通过 `correlationId`、`sourceEventId`、`eventId` 和统一时间基准完成。
- LifeState 是当前状态投影，不是所有应用数据的大杂烩；应用明细以各自 Repository 为准。
- 一个生活事件可以触发多个应用投影，但必须来自同一个已提交事件或明确关联的来源事件，不能由各页面独立编造互相矛盾的故事。

## 6. 跨应用依赖现状

| 调用方 | 被依赖方 | 当前方式 | 风险/处理 |
|---|---|---|---|
| 查手机旧剧情 | 聊天 | 跳转指定角色聊天并保留玩家输入 | 不重建聊天；只做导航和上下文引用 |
| `inspect-life-clock.js` | notes/wallet/map/album/moments/forum/device/chat | 直接修改旧 `sections` | 已有幂等和自动来源淘汰；新领域服务稳定后再做防腐适配，不立即重写 |
| 查手机交互桥 | 查手机页面/宿主 | 记录查看者操作线索 | 与角色生活事件分离 |
| 钱包 | 聊天/角色上下文 | 部分页面通过 PhoneContext 获取角色和账号 | 认证/本地模式差异需保留 |
| 朋友圈/论坛/日记 | 媒体库 | IndexedDB 保存图片，localStorage 保存文本索引 | 大对象和文本分离；清理缓存不能删用户主动保存内容 |
| 世界书绑定 | 角色库 | 按角色 ID 与角色卡匹配 | 禁止无绑定读取全部世界书 |
| Life Context | 角色/世界书/记忆/聊天/状态 | 只读适配器 + warning | 单一数据源失败不影响其他上下文；不写回这些模块 |

## 7. 数据一致性检查清单（后续批次）

每个应用落地时必须验证：

1. 同一 `roleId + accountId` 写入后刷新可恢复。
2. 切换角色/账号后 key 与查询结果均隔离。
3. 订单、支出、余额使用真实账本追加/余额重算，而不是只保存一个展示余额。
4. 已完成日程不会因刷新变回未来；未来日程不会因生成时间被错误标记完成。
5. 昨天的订单、照片、笔记不会因跨天重新生成而消失。
6. AI 超时、空响应、非法 JSON、提交失败均不覆盖旧数据。
7. 旧 `inspect_story_v1_*` 数据在未获得迁移授权前保持原样。
