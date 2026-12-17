# 第四轮第一批施工报告：架构摸底与 Character Life Core

- 日期：2026-12-18
- 分支：`codex/inspect-life-core-1218`
- 起点基线：`dd71b1083f2bb642b11d00a9087d0fc7ea4f054a`
- 代码提交：`25b776c5c9278dfc6050740403cefa4eb627c39e`
- 远端分支：已推送并设置跟踪 `origin/codex/inspect-life-core-1218`
- 施工范围：全项目第一批架构审计、查手机 Life Core、角色/账号隔离、持久化、时间状态、上下文读取和 AI 生成提交边界。

## 1. 实际修改文件

### 新增运行时代码

- `inspect-phone/life/life-contracts.js`
- `inspect-phone/life/life-repository.js`
- `inspect-phone/life/life-state-service.js`
- `inspect-phone/life/life-event-service.js`
- `inspect-phone/life/life-context-builder.js`
- `inspect-phone/life/life-generation-service.js`
- `inspect-phone/life/index.js`

### 新增测试

- `tests/inspect-life-core.test.mjs`
- `tests/inspect-life-core.browser.mjs`

### 修改既有入口

- `inspect-phone/phone.html`
  - 在旧 `inspect-feature.js` 后以 ESM 方式接入 `./life/index.js?v=20261218life1`。
  - 未修改旧锁屏、桌面、板块渲染和样式。
- `package.json`
  - 新增 `test:inspect:life`。
  - 新增 `test:inspect:life:browser`。

### 新增架构文档

- `docs/architecture/round4-life-core/01-architecture-overview.md`
- `docs/architecture/round4-life-core/02-api-contracts.md`
- `docs/architecture/round4-life-core/03-storage-and-dependencies.md`
- `docs/architecture/round4-life-core/04-defects-p0-p2.md`
- `docs/architecture/round4-life-core/05-life-core-design.md`
- `docs/architecture/round4-life-core/generated-inventory.json`
- `docs/architecture/round4-life-core/generated-inventory.md`

## 2. 架构变化

新增了一个独立的查手机角色生活领域核心，而不是继续把状态、事件、AI 生成和持久化堆进 `inspect-feature.js`。

当前依赖方向：

```text
phone.html
  → MaoInspectLife
      → Account Guard 账号判定
      → LifeRepository
      → LifeStateService
      → LifeEventService
      → LifeContextBuilder
      → LifeGenerationService
      → PhoneStorage / PhoneAPI / RoleWorldbookBindings / MemoryRecall
```

旧 `inspect_story_v1_*`、`inspect-life-clock.js` 和 `inspect_interaction_bridge.js` 均保留。第一批没有做旧数据迁移，也没有改变旧页面业务流程。

## 3. 新增功能

1. **角色独立 Life Root**
   - 认证账号 key：`inspect_life_core_v1:ma.<accountId>:role.<roleId>`。
   - 本地演示 key：`inspect_life_core_v1:local-demo:role.<roleId>`。
   - Root 内再次校验 `ownerAccountId` 与 `roleId`，防止 key 与内容不一致。

2. **Character Life State**
   - 支持 `identity/current/habits/schedule/relationships/finance/interests/social/cursor` 领域。
   - 只允许增量补丁，不允许普通更新修改角色、账号、schema 和 revision。
   - 保存 revision 历史。

3. **统一 Life Event Timeline**
   - 事件包含唯一 ID、角色、账号、发生时间、记录时间、计划时间、来源应用、关联 ID、来源事件 ID、幂等键和业务数据。
   - 支持单条/批量记录、关联事件、来源去重、幂等提交、时间排序和条件查询。
   - 提供 `upcoming/due/completed/cancelled` 日程状态推导，避免未来日程被默认记录时间误判为已完成。

4. **只读上下文组装**
   - 读取角色卡、显式绑定世界书、长期记忆、近期聊天、当前 Life State 和近期事件。
   - 世界书继续使用 `RoleWorldbookBindings.filterBooks()`，没有接诊断 resolver 作为第二套决策源。
   - 单个可选数据源失败时记录 warning，不影响其他上下文。
   - 未发现稳定的“核心记忆”公共读取 API，因此保留 `memoryReaders.core` 扩展点，并明确报告 `CORE_READER_NOT_CONFIGURED`，没有伪造核心记忆。

5. **AI 生成与保存分离**
   - `generatePlan()` 只负责上下文、请求、响应归一化和校验。
   - `commitPlan()` 在单事务内写状态、事件、游标和生成幂等键。
   - AI 超时、空响应、非法 JSON、非法事件或提交失败均不会覆盖旧 Root。
   - 自动每日生成最多一次；打开查手机只初始化空 Root，不自动调用模型。

6. **浏览器自动引导**
   - `phone.html?id=<roleId>` 加载后从角色列表解析角色名并初始化对应 Life Core。
   - 认证 scope 异常时暴露初始化错误，不降级写入本地账号。
   - 第一批没有新增可见 UI，避免在底层未稳定前重做已签收页面。

## 4. 接口接通情况

已接通：

- `InspectPhoneAccountGuard` 的无注入本地模式与认证阻断边界。
- `PhoneStorage.getCharacters()` 角色解析。
- `RoleWorldbookBindings.filterBooks()` 世界书绑定读取。
- `MemoryRecall` / `PhoneStorage.result.getMemories()` 长期记忆读取。
- `PhoneStorage.result.getChatHistory()` 近期聊天读取。
- `PhoneAPI.completeJSON()` 结构化生成适配层。
- 浏览器全局出口 `window.MaoInspectLife`。

未接通或未验证：

- 未接入 `inspect-feature.js` 的旧剧情渲染和操作写入。
- 未把 `inspect-life-clock.js` 的硬编码场景迁移为 Life Event 投影。
- 未接入聊天/短信发送动作。
- 未实现相册、备忘录、日历、资产、购物、外卖、浏览器、邮箱和 Social 的独立 Repository/UI。
- 未在认证 Worker 注入环境验证账号切换和服务端角色授权。
- 未进行真实模型 API 联调；浏览器失败保护使用的是注入的模拟超时 requester。

## 5. 数据存储情况

- 新数据只写入独立 localStorage 前缀 `inspect_life_core_v1`。
- 不修改、不删除、不迁移旧 `inspect_story_v1_*`。
- 写入采用“修改后写入并立即回读校验”的事务边界。
- JSON 损坏、schema 不符、Root 身份不一致时 fail-closed，不自动清空重建。
- 照片、音频等大对象仍应使用既有 IndexedDB/媒体库；当前 Life Event 只保存元数据和引用。
- 本轮没有修改生产 Worker、云端数据库或正式账号配置。

## 6. 测试结果

### Life Core Node 单测

命令：

```bash
npm run test:inspect:life
```

结果：**8/8 通过**。

覆盖：

1. 账号和角色 key 隔离。
2. 状态领域增量、受保护字段和 revision。
3. 事件关联、幂等、来源去重和日程状态。
4. Repository 重建后的刷新恢复。
5. AI 失败、空响应、非法方案不覆盖旧数据。
6. 合法方案事务提交事件、状态、关联和每日幂等键。
7. 上下文角色隔离和数据源 warning。
8. `createLifeCore()` 工厂初始化。

### 旧查手机契约回归

命令：

```bash
npm run test:inspect:contract
```

结果：**16/16 通过**。

### 真实浏览器验收

命令：

```bash
npm run test:inspect:life:browser
```

结果：**通过**，输出：

```text
INSPECT_LIFE_CORE_BROWSER_OK 390/768 refresh/isolation/failure-protection
```

覆盖：

- 390px 与 768px 两个视口加载真实 `inspect-phone/phone.html`。
- ESM 自动初始化和事件写入。
- 页面刷新后事件恢复。
- 切换到角色 B 后读取不到角色 A 的事件。
- 注入 AI 超时后原始 localStorage 字符串不变。
- 无未捕获页面异常。
- 无文档级横向溢出。

### 生产构建

命令：

```bash
npm run build
```

结果：**构建成功**，Vite 完成打包，postbuild 3/3 通过：

- 生产包包含备份模块和设置入口。
- 生产静态站点未发布 Worker 私有文件。
- 安全门未误删普通应用资源。

构建尾部打印的 `BUILD RECEIPT dd71b1083...` 是构建脚本记录的基线 SHA，不代表产生了新的提交；本批实际代码提交为 `25b776c5...`。

## 7. 未完成事项

1. 第二批：日历、备忘录、相册的独立 contracts/repository/service/UI，并接入统一事件。
2. 第三批：资产真实账本、购物订单/购物车、外卖订单与配送状态。
3. 第四批：浏览器、邮箱和唯一 Social 应用。
4. 第五批：聊天、短信、记忆、世界书和旧生活时钟的只读适配/事件桥接。
5. 旧 `inspect_story_v1_*` 迁移方案、备份、幂等导入和回滚开关。
6. 认证账号、Worker 注入、账号切换和云端角色归属验证。
7. 真实模型 API 联调，单独记录成功、超时、限流、非法返回和提交失败。
8. Android、iOS、iPadOS、Safari/WebKit、Chrome、PWA、安全区、软键盘和真机滚动验证。
9. QA 正式在线报告/交付回执尚未完成；本报告先作为仓库内施工证据。

## 8. 已知风险

- Life Core 目前是可运行的数据/服务层，但用户在查手机界面上还看不到新入口或新内容，因为本批刻意未改已签收 UI。
- 旧生活时钟仍直接操作旧 sections；在完成应用 Repository 和投影器前，新旧两套时间线并存。
- “核心记忆”尚未有正式公共读取接口，不能把当前长期记忆读取表述为完整核心记忆接通。
- 浏览器验收只覆盖本地演示模式和 Chromium；不能替代认证环境、真机和 PWA 验收。
- 全项目架构清单已自动扫描并人工追踪 P0 链路，但其余应用的逐接口深度审计仍需在后续批次继续。

## 9. 回滚方式

本批为新增模块、新增测试和入口脚本接入，未删除旧文件。若需要回滚：

```bash
git revert 25b776c5c9278dfc6050740403cefa4eb627c39e
```

新 localStorage key 为独立前缀，回滚代码不会要求删除旧查手机数据；是否清理测试 key 需另行确认，本批不自动删除任何用户或测试数据。

## 10. 第一批结论

第一批完成了“角色生活模拟系统”的底层骨架和可重复测试证据，但**不代表第四轮全部完成，也不满足最终 95 分签收线**。下一步应进入第二批：日历、备忘录、相册的真实读写、刷新恢复和统一事件关联。
