# CORE-SOCIAL-001 交接

当前源码基线为 `f314fc22ea9ebaec0a42a3d9431033a7ff81cb1c`。从历史 #265 提取社交独立页面、二维码算法和客户端加密格式，复用 main 的账号、会话、SQLite 事务及 Web Push 服务接口。保留旧分支和数据。历史明文路由、旧身份初始化、预览配置以及公共入口修改未移入。

## Work 公共接入

| 路径 | 应用差分 |
| --- | --- |
| `worker/lib/app.js` | 导入并实例化 `createMaoSocial({store, accountAuth, env, now})`。在同源写入保护和页面账号上下文校验之后、账号模块的 `/api/admin/*` 兜底之前调用 `await social.handle(request, path, method)`。仅在经确认的统一身份权威与同一 SQLite 账号/会话视图上启用，保留错误封装。使用 `MAO_SOCIAL_ENABLED=true`、`MAO_SOCIAL_E2EE_ENABLED=true` 控制隔离环境开关。委托环境必须保留每次会话权威验证。 |
| `worker/lib/migrations.js` | Work 分配最终完整迁移版本后，将 `worker/migrations/mao-social.pending.sql` 转为现有 VERSION/SQL 模块，按现有 `applyMigrations` 事务纳入 0017 之后。同名旧表先核验完整 schema，不自动采用旧身份、旧明文或旧私钥。 |
| `worker/lib/app.js`、`worker.js` | 用现有账号绑定设备及活动订阅实现 `createMaoSocialPush({store,listDevices,send,now})`。枚举结果每项含 `id`（稳定的投递目标标识）与 `accountId`，仅提供已开启真人通知且当前仍有效的目标。用 Workers 现有活动订阅检查和 `sendWebPush`，其 `beforeSend` 同时验证社交事件、订阅代次、账号、设备及开关。沿用现有异常分类，返回 `sent`、`gone` 或 `retry`。仅在已配置且功能开启的现有调度入口调用 `dispatch()`，消息提交后可以触发同一 dispatcher。保留角色出站队列。 |
| `sw.js` | 在现有 push 处理器识别 `type === 'mao-social-message'`。只接受合法 `eventId`，用事件 ID 做通知 tag，展示通用标题和正文。通知点击打开同源 `/chat/contacts/real-chat.html?notification=<eventId>`。页面按当前账号及好友代次解析目标，其他账号拿不到会话。真人社交 API 不进入 SW 缓存。 |
| `chat/chat/chat.html`、`chat/contacts/contacts.html` | 经当前账号功能开关后链接 `/chat/contacts/real-friends.html`，保留角色消息入口。通知开关由共享订阅流程归属用户和设备，由用户主动开启；朋友页仅显示浏览器系统权限状态。 |
| QA | 将 `node tests/mao-social-workerd-e2e.mjs` 与社交 Node 测试纳入现有工作流。集成后验证锁屏、点击通知、重登换号、解绑、退订、调度及 Android/iOS 真机。 |

## 状态与恢复

- 双方确认和 001 审批后创建好友代次。移除、拉黑及停用阻断当前会话。举报记录保留举报者、被举报者和时间，后续管理处置通过 Work 的管理端接入。
- 浏览器使用每账号一个不可导出的设备私钥。组件支持单一聊天密钥设备，不支持密钥恢复和多设备同步，首次公钥来自服务器目录。设备更换时保留旧密钥，拒绝覆盖。这套实现仍需确认现有设备撤销如何撤销该浏览器会话。
- 服务端持久化密文及技术元数据。拉取分页还需提交当前 `generation`，换代时自动从头读取新代次。发送重试重放同一密文与客户端 ID。送达和已读按接收人更新。
- 通知事件与消息同事务落库。每个事件最多尝试 8 次，已完成目标不重发，已读或失去好友资格的事件停止发送。上游接收后连接中断仍可能导致重投，稳定通知 tag 用于合并展示。VAPID 真实投递需 Work 接入后复验。
- 回滚时关闭两个社交开关并停止在调度中调用 dispatcher，保留新增 SQLite 表及浏览器密钥。不要通过删除表或密钥回滚。

## 隔离复现

- `node tests/friend-qr-entry.test.mjs` 和 `node tests/mao-social-e2ee.test.mjs` 使用 Node SQLite/WebCrypto。
- `node tests/mao-social-workerd-e2e.mjs` 使用 Miniflare、Workerd、项目 Playwright 和 Chromium。可用 `MAO_SOCIAL_MINIFLARE` 指向已安装的 Miniflare 模块，`MAO_SOCIAL_CHROMIUM` 指向系统 Chromium。夹具仅监听回环地址，临时 SQLite 存放合成账号和消息。
- `npm run build` 检查页面构建与生产资产隔离。
