# GOV-007 隔离服务与验收

使用 Node.js 24。在独立目录以普通用户运行。历史的 registry.json、policy.mjs、gate.mjs、service.mjs 保留用于复核，隔离服务使用 authority.mjs。

## 启动和调用

创建仅服务账号可读的 JSON 配置，设置 GOV007_CONFIG 指向该文件。字段包括 filename（持久卷上的绝对 SQLite 路径）、port、leaseMs（默认 15 分钟）、identities 和首次启动用的 seed。SQLite 文件及 WAL 需要位于同一台机器的持久文件系统中。

identities 每项包含 id、role 和 hash。为每个窗口生成独立的 32 字节随机令牌，使用 64 位小写十六进制编码，hash 为该编码字符串的 SHA-256。分别在服务端配置摘要、在受信任客户端进程中提供原始令牌。不要在对话、命令参数、Git、PR 或工作流日志中传递令牌。令牌证明的是已分发的凭据，不能证明客户端原生窗口类型。撤销凭据应重载所有服务进程，并在重新签发前确认各实例使用同一身份配置。

seed 格式示例：

```json
{"schema":1,"baseline":"SYNTHETIC","tasks":[{"id":"DEMO-1","package":"DEMO","priority":"P0","paths":["synthetic/a.js"],"depends_on":[]}]}
```

```sh
node docs/engineering/gov-007-pilot/server.mjs
node docs/engineering/gov-007-pilot/client.mjs '{"action":"claim_next"}'
node docs/engineering/gov-007-pilot/client.mjs watch 0
node --test docs/engineering/gov-007-pilot/authority.test.mjs
```

客户端从安全进程环境读取 GOV007_TOKEN 和 GOV007_URL。服务默认只在 127.0.0.1 监听。生产远程访问需要受信任的 HTTPS 网关和受控凭据发放。服务端凭据目前按窗口分发，只有持有者可以代该窗口操作。v1 适用于同一信任域，所有有效凭据可以读取计划和进度。计划和备注只允许放入该信任域可见的信息。

## 接口

全部请求通过 POST /v1。window 角色可以 claim、claim_next、preedit、start、progress、block、resume、renew、offer、accept。除 claim_next 外用 task_id 定位任务。已有认领的操作要求 generation；preedit 同时验证 branch 和 paths，progress 使用 note，offer 使用 to。变更要求 request_id。结果丢失时原样重试；对同一请求 ID 换参数会被拒绝。重放返回历史成功回执，客户端继续编辑前应重新读状态并调用 preedit。读状态与事件分别使用 read 和 events，events 的 after 是已处理的最后 revision。watch 每秒轮询，可按游标重连。

服务用 SQLite 写事务提交状态、认领、审计事件和成功回执。对路径以 NFC、大小写及父子路径保守判重，授权校验则要求提交精确文件名称。租约到期后下一次请求会登记回收，保留进度备注。移交接收和重新认领分配新的独立分支。工作窗口须自行从经过核实的旧提交接续，并重新完成 preedit。review 保留锁，由 coordinator 使用 reopen 重开，或由 acceptor 勾销；reopen 使旧分支和提交回执失效。coordinator 还可使用 expand 增补路径并轮换 generation。

## GOV-006

默认 off。设置 MAOMAO_GOV007_MODE=shadow 可核查注册与 READY，仍按原 GOV-006 规则处理。设置 enforce 后，受信任的 GOV-006 进程在更新 PR manifest 前登记认领对应的 PR、merge-base、精确 head 和完整路径；READY 保留已有校验并复核相同提交。进程从 MAOMAO_GOV007_URL 与 MAOMAO_GOV007_TOKEN 取得专用 gov006 凭据。受信任进程只应运行所有者批准的代码和 GitHub 手续，禁止把凭据发给普通窗口。

如果服务登记成功后 GitHub PATCH 失败，用同一精确 head 重试；若 PR 头或基线已经改变，由协调者重开并重新登记。两个系统无法共享事务。受保护写入者、READY 调用、GOV-006 原有归档恢复路径及最终候选推送前的复核，需要在正式启用前纳入边界验收。宽权限 GitHub 令牌仍可绕过工具直接改 PR 或 push，平台需要限制受保护入口。离线编辑本身不受 HTTP 服务控制。

acceptor 是独立的唯一所有者验收凭据。所有者核实 GOV-006 交付及验收回执后调用 acceptance，提交 task_id、generation、pr、branch、base、head、paths、acceptance_id 和 request_id。服务绑定当前提交；外部交付回执的真实性由受信任验收者核验。尚未接自动交付回执采集。

## V45 与启用条件

V45 只读取表头。导入适配器的目标是 validateImport 的 v1 计划，来源版本使用 baseline，任务 ID、主执行包和优先级分别投影为 id、package、priority。人审映射精确文件和结构化依赖；认领、进度与验收应取服务事件和快照。看板可消费 read 和 events，Excel 导出器可消费同样的快照并按任务 ID 关联回执。Excel 写回与真实任务导入需等最终审计版本获批，现有计划只支持初次建库。

正式启用前需确定受控主机或经批准的 Cloudflare 持久化实现、备份恢复和生命周期策略、受信任进程与凭据发放、GitHub 权限配置及历史 PR 迁移。实际普通 ChatGPT、Codex、Work 窗口需分别证明连接能力，再实测两窗口竞争、掉线、续租及移交。普通聊天窗口的 GitHub 读取能力不能证明可访问本服务或能安全持有独立凭据。尚未配置云端资源、运行凭据或生产入口。
