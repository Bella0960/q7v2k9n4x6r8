# 第四轮第二批施工报告：日历、备忘录、相册领域服务

- 分支：`codex/inspect-life-core-1218`
- 第二批代码提交：`a53c98cf2e9824046d0b44dc5a22b88809fe125e`
- 基线提交：`4cfe29921262af6008b2d645c0d04297ee69fd5c`
- 施工时间：2026-12-18
- 状态：**领域服务、独立存储、统一事件关联和自动化浏览器持久化已完成；旧查手机可见 UI 桥接尚未完成，不能按完整产品页面签收。**

## 1. 本批实际修改文件

新增：

- `inspect-phone/life/apps/life-app-repository.js`
- `inspect-phone/life/apps/life-app-service.js`
- `inspect-phone/life/apps/notes-service.js`
- `inspect-phone/life/apps/calendar-service.js`
- `inspect-phone/life/apps/album-service.js`
- `inspect-phone/life/apps/index.js`
- `tests/inspect-life-apps.test.mjs`
- `tests/inspect-life-apps.browser.mjs`

修改：

- `inspect-phone/life/index.js`：在 `createLifeCore()` 中装配 `calendar`、`notes`、`album`、`activity` 和对应 Repository。
- `inspect-phone/phone.html`：Life ESM 缓存版本从 `20261218life1` 更新为 `20261218life2`。
- `package.json`：新增 `test:inspect:life:apps` 与 `test:inspect:life:apps:browser`，并把应用单测并入 `test:inspect:life`。

## 2. 架构变化

### 2.1 每个应用独立存储

第二批没有把日历、备忘录、相册塞进第一批 Life Root，也没有共用一张业务明细表。每个应用拥有独立 localStorage Root：

```text
inspect_life_app_v1:<app>:<account-scope>:role.<encodedRoleId>
```

应用 Root 结构：

```js
{
  kind: 'mao.inspect.lifeAppRoot',
  schema: 1,
  app: 'notes | calendar | album',
  ownerAccountId: string | null,
  roleId: string,
  createdAt: number,
  updatedAt: number,
  items: [],
  outbox: []
}
```

`LifeAppRepository` 负责：

- 账号和角色归属校验；
- JSON 损坏 fail-closed；
- 写入后回读校验；
- 禁止通过普通 mutate 修改 `roleId`、`ownerAccountId` 和 `app`；
- 应用事件发送失败时保存待重试事件 outbox。

### 2.2 应用服务职责

| 模块 | 已实现职责 |
|---|---|
| `NotesService` | 备忘录、待办、灵感、日记分类；标签、置顶、完成状态、截止时间；关键词/分类/标签/待办状态查询；创建、更新、删除、完成切换。 |
| `CalendarService` | 工作、个人、约会、重要日期、提醒、旅行分类；开始/结束/提醒时间；未来、到期、完成、取消状态；按时间范围、分类、状态和关键词查询；完成与取消操作。 |
| `AlbumService` | 自拍、日常、旅行、活动、人物、食物等分类；多相册名、地点、拍摄时间、描述、图片引用；分类/相册/时间/关键词查询和相册名聚合。 |
| `LifeActivityService` | 一次角色活动同时生成日历、备忘录、相册记录，并共享 `correlationId` 与父级 `activity.occurred` 事件。 |

### 2.3 与统一时间线的关系

应用业务明细保存在各自 Repository；重要创建、更新、删除动作通过第一批 `LifeEventService` 写入统一时间线。

单条应用事件包含：

- `sourceApp`：`calendar`、`notes`、`album`；
- `sourceEventId`：应用记录 ID 加动作/版本；
- `idempotencyKey`：防止重复提交产生重复时间线事件；
- `correlationId`：同一活动跨应用关联；
- `relatedEventIds`：关联父级活动事件；
- `scheduledAt` / `occurredAt`：未来日程和已发生事实使用不同时间语义。

联动活动示例：

```text
activity.occurred
├── calendar.created
├── notes.created
└── album.created
```

四条事件共享同一个 `correlationId`。应用记录自身也保存 `correlationId` 和 `relatedEventIds`，因此即使只打开单个应用表，也能找到关联来源。

## 3. 数据保存与恢复

已覆盖：

- 创建后立即写入 localStorage，并进行回读校验；
- 重新创建服务实例后从同一 key 恢复；
- 浏览器刷新后日历、备忘录、相册记录仍存在；
- 同一账号下不同角色 key 隔离；
- 同一角色不同认证账号 key 隔离；
- 非法字段在写入前拒绝，不产生半成品应用记录；
- 未来拍摄时间、结束早于开始、空标题/空正文等输入不会落库。

当前图片字段保存的是 `imageRef` 字符串引用，不包含图片二进制上传、压缩或媒体库迁移。

## 4. 实际测试结果

### 4.1 Node 应用测试

命令：

```bash
npm run test:inspect:life:apps
```

结果：**6/6 通过**。

覆盖：

1. 备忘录创建、搜索、待办完成和事件记录；
2. 日历未来/完成状态与刷新恢复；
3. 相册分类、相册名、地点、描述和搜索；
4. 一次活动在三个应用与时间线中共享关联 ID；
5. 角色和认证账号隔离；
6. 非法输入不写入半成品记录。

### 4.2 生活核心回归

命令：

```bash
npm run test:inspect:life
```

结果：**14/14 通过**，其中第一批核心测试 8 个、第二批应用测试 6 个。

### 4.3 旧查手机契约回归

命令：

```bash
npm run test:inspect:contract
```

结果：**16/16 通过**。

### 4.4 生产构建

命令：

```bash
npm run build
```

结果：构建成功；postbuild 3/3 通过。构建尾部显示的 `BUILD RECEIPT 4cfe2992...` 是构建脚本记录的上一文档基线，不代表本批代码提交 SHA；本批代码 SHA 为 `a53c98cf2...`。

### 4.5 浏览器持久化测试

命令：

```bash
npm run test:inspect:life:apps:browser
```

结果：**通过**：

```text
INSPECT_LIFE_APPS_BROWSER_OK 390/768 refresh/correlation/isolation
```

该测试从真实 `inspect-phone/phone.html?id=role-a` 加载 ESM，在 390px 和 768px 视口验证：

- 联动活动写入；
- 页面刷新后三类记录恢复；
- 四条关联事件仍可按 `correlationId` 查询；
- 角色 B 看不到角色 A 的应用数据；
- 文档级无横向溢出；
- 无未捕获页面异常。

这是 Chromium 本地演示模式测试，不代表 Android、iOS、Safari/WebKit、PWA、软键盘或真实认证账号已验收。

## 5. 未完成事项与已知风险

### P0：尚未接入旧查手机可见界面

本批完成的是可运行的应用领域层和浏览器模块出口：

```js
window.MaoInspectLife.getDefault().apps
window.MaoInspectLife.getDefault().calendar
window.MaoInspectLife.getDefault().notes
window.MaoInspectLife.getDefault().album
window.MaoInspectLife.getDefault().activity
```

但旧 `inspect-feature.js` 的备忘录渲染、编辑表单和旧 `inspect_story_v1_*` 数据尚未切换或桥接到新服务；旧 UI 仍主要读写剧情快照。因此用户目前还不能在原有手机界面上直接操作这套新数据。

下一步需要单独做 UI 适配层，并决定旧备忘录数据的迁移/共存策略，不能直接覆盖旧 key。

### P1：跨存储不是分布式事务

日历、备忘录、相册和 Life Root 是不同 localStorage key。字段校验会在写入前完成，单应用写入有回读保护，事件失败有 outbox；但极端存储配额或浏览器崩溃仍可能造成前一个应用已写入、后一个应用未写入。

当前联动接口会返回每个应用的错误，不会把部分成功伪装成完整事务。后续如需强一致，应增加本地活动聚合表或可恢复的 saga/outbox 调度。

### P1：outbox 自动重试调度尚未接入启动流程

`flushOutbox()` 已实现，但当前没有在页面启动、网络恢复或定时任务中自动调用。事件服务正常时不会堆积；异常场景下需要后续接入统一调度。

### P1：日历提醒尚未产生系统通知

本批保存 `reminderMinutes` 和时间状态，但没有接入通知中心、后台定时或 PWA 推送。

### 未验证

- 真实模型生成日历/备忘录/相册计划；
- 旧 `inspect_story_v1_*` 数据迁移；
- 多认证账号和 Worker 注入环境；
- 360、375、393、412、430、600px 全尺寸；
- Android、iOS、iPadOS、Safari/WebKit、PWA 和软键盘；
- 图片上传、压缩、媒体库和大容量存储压力。

## 6. 回滚方式

本批只新增独立 key 和模块，没有迁移、删除或覆盖旧查手机数据。回滚代码即可停止使用新服务：

```bash
git revert a53c98cf2e9824046d0b44dc5a22b88809fe125e
```

新 key 前缀：

```text
inspect_life_app_v1:calendar:
inspect_life_app_v1:notes:
inspect_life_app_v1:album:
```

回滚代码不会自动删除这些 key；如需清理，必须在用户明确授权后按角色和账号范围处理。

## 7. 第二批结论

底层应用边界、独立存储、CRUD、查询、刷新恢复、角色/账号隔离和跨应用事件关联已经有真实自动化证据。

但由于旧手机 UI 尚未接入，本批只能判定为**领域服务层完成**，不能判定为“日历、备忘录、相册产品功能全部签收”，也不能据此宣布第四轮总目标达到 95 分。
