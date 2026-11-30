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

## 第二阶段运行契约

- 已认领任务的操作必须同时传入 generation 和 branch。接手、过期重领、扩围和重开都签发新分支。工作窗口先用 submit_intent 固定 PR 编号、当前合并基准、head 和精确路径。GOV-006 从 GitHub 和 Git 独立复核，服务只接受与当前认领意向完全一致的注册、READY 和验收。过期、移交或撤销会废弃旧意向，旧回执返回 STALE_RECEIPT。升级前已有的 review 需协调者重开，补做 v2 意向和登记。停掉全部 v1 服务进程再升级，避免旧进程绕过 v2 数据库撤销记录。
- offer 必须包含当前 branch、generation、接收窗口 to、checkpoint_sha、remaining 和 evidence。服务端从固定 GitHub 仓库读取该分支，要求分支头当时正好是 checkpoint_sha。accept 必须回传同一 SHA，事务保留原分支、原代号、未完事项和验收证据。接收窗口按记录的不可变 SHA 接续，分支在此之后可移动。evidence 是移交材料，正式验收仍由 acceptor 核实。
- coordinator 可发送 revoke_window，字段为 target 和 request_id。同一个 SQLite 文件上的所有 v2 进程立即拒绝该窗口的后续 API 请求，释放其活跃认领。后续重新授权请使用新的独立窗口 ID。生产级凭据（coordinator、gov006、acceptor）的撤换要求停掉所有持有旧配置的服务、更新所有实例配置再重启。
- 用 `node maintenance.mjs backup LIVE NEW_SNAPSHOT` 从运行中的 SQLite 生成一致快照。用 `node maintenance.mjs restore SNAPSHOT NEW_DATABASE` 在新文件中验证并恢复。恢复会保留已勾销项和历史事件、生成新 epoch，并撤销所有未完成认领。备份与恢复目标必须不存在。切换前隔离旧实例，按外部撤销记录补齐快照之后的撤销并换发凭据，人工对账备份之后的事件与 GitHub PR。客户端消费 read/events 时保留 epoch 和 revision，epoch 变更时重取快照；watch 可用 GOV007_CURSOR_EPOCH 校验断线前的游标。
- MCP stdio 入口为 `node mcp-stdio.mjs`，通过客户端进程环境注入 GOV007_URL 和独立的 window 凭据。仅公开读、认领、续租、移交及提交意向等窗口工具。probe 返回本次随机 nonce、服务 epoch、窗口 ID 和 revision，可用于三种真实客户端逐一留下可比较的服务证据。probe 证明凭据和服务连通，窗口类型需由实际应用界面或受控客户端日志另行证明。

## 受保护 GitHub 入口和 #588 协调

第二阶段在同一 #589 评阅。#588 修改了 `engineering-qa-queue.mjs`，需先由所有者确定该共享文件的写入归属。建议先完成 #588 的独立审查，以所有者指定的整合基线重新放置 #589 的两个调用点。注册处在 manifest PATCH 前检查审阅意向，且在等待服务后再读取一次 PR，比较 PR 状态、完整 head、base 和旧 body。READY 处应在现有证据、文件清单和 #588 的已部署任务判定之后复核，当次候选推送及归档恢复还要用精确候选清单做复验。保留 #588 的 deployed 判定和测试。先运行工程回归与冲突扫描，逐 PR shadow 对账，由所有者确认再切换 enforce 和旧 PR 迁移。GitHub 和 SQLite 分属两个系统，发生漂移应停止、记录回执并用精确 head 重试或重开。

`github-boundary.mjs` 可只读检查受管分支的生效规则。远程 enforce 遇到缺少 creation、update、deletion 或 non_fast_forward 规则会拒绝；回环接口用于本机隔离演练。生效规则接口不能证明谁能绕过。所有者应把创建/更新权限授予单独的 GitHub App 安装或唯一受控写入身份，另用无旁路规则禁止强推和删除。窗口仅经受控写入流程交付，GitHub App 私钥和 GOV-006 凭据留在受信任的执行环境。配置前需核实规则集支持的旁路权限、管理员及自动化例外和 PR 写入能力，实测普通窗口写入失败、可信写入成功、服务不可用时拒绝、过期后旧 PR 无法登记和入批。冻结 main/集成分支写入口和投产前的验收门禁需单独授权。

## 最低增量成本接入

1. 若现有运行环境支持，在已有机器上运行 Node 24 和私有 SQLite，先用 Codex 本地 MCP 配置连接 stdio；Work 若有本地插件能力，使用另一独立身份。已经有可用的连接能力时，这条试点路径无需新付费资源。
2. 普通 ChatGPT 网页使用可写自定义 MCP 的工作区。优先检查现有工作区是否开放官方本地隧道；若支持且获批，将 stdio 工具注册为私有应用。否则需所有者批准现有主机、HTTPS 入口和支持 OAuth 的远程 MCP 适配，保留最小窗口权限。不要把 bearer 或 GitHub 凭据放进聊天。未具备可写自定义 MCP 能力的普通聊天只能提供只读参考或人工转交，不能参与自动认领。
3. 启动和持久卷接入、配置 MCP/隧道、OAuth 或连接应用、发放/撤销真实凭据、GitHub App 和规则集修改、生产启用，均应由所有者明确核准。三种真实客户端分别调用 probe 保存回执，再让不同窗口对同一合成任务竞争、移交与续租。验收记录窗口类型、nonce、actor、epoch、revision 和服务响应，避免用终端请求替代普通聊天。

## 双入口最小试点

普通 ChatGPT 自带的 GitHub 连接器提供仓库读取，无法发布认领评论。可由普通聊天生成命令，再由所有者在 GitHub 页面手动提交。GitHub 状态投影发布为 GitHub 评论，读取该评论的可用性以实际普通聊天连接器为准。GitHub 页面可直接查看。Codex 和已支持自定义 MCP 的 Work 使用已有 MCP 服务，两个入口的任务状态都由同一个 SQLite 权威服务管理。[OpenAI GitHub 连接器说明](https://help.openai.com/en/articles/11145903-connecting-github-to-chatgpt)

所有者批准后，用既有主机、现有 GitHub 评论写身份及单独的 window 服务凭据即可试点。收件箱选一个所有者指定的 GitHub Issue 或 PR。发布身份先建立内容首行为 `<!-- GOV007_SYNTHETIC_STATUS_V1 -->` 的状态评论。私有 JSON 配置包括 issue（编号）、statusCommentId、afterCommentId（启动时确认的评论水位，至少等于状态评论 ID）、requesterId（GitHub 数字用户 ID）、publisherId（独立发布身份的 GitHub 数字 ID）、authorityActor（为该请求者分配的服务窗口 ID）、taskIds（允许公开的合成任务 ID）。GitHub 账号身份不能区分共用该账号的普通聊天窗口。

运行 `node github-inbox.mjs`。进程环境注入 GOV007_INBOX_CONFIG、GOV007_GITHUB_TOKEN、GOV007_TOKEN 和 GOV007_URL。仅使用一个运行实例，一次运行处理已读取的请求并刷新状态，可在既有主机定时运行。GitHub 凭据应只获得该仓库的评论权限。缺少独立写身份或目的地授权时，保持试点停用。公开仓库只允许 SYNTHETIC 实例和明确列出的合成任务，回执及状态不发布凭据、路径、进度备注或真实任务。GitHub 状态由下一次成功轮询更新，包含权威 epoch 与 revision。

请求格式为 `/gov007 claim PILOT-A <status 中的 epoch> <8 到 48 位请求标识>`，整条评论仅含此命令。重试用相同标识和参数。桥接器依据 GitHub 返回的仓库评论归属、数字作者身份、水位和原始评论时间筛选请求。权威服务核对 epoch，事务内登记认领和幂等结果。桥接器发布每个请求的回执，重复轮询识别已发布的回执。超时重试可复用既有权威结果。修改参数应使用新标识。

真实验收顺序：在普通聊天确认能否读取状态评论，所有者手动投递合成认领，桥接器生成回执，Codex 或 Work 用 MCP 读到同一 revision。随后从 MCP 认领另一合成任务，再运行桥接器，确认 GitHub 状态显示新 revision。本轮验证了本地 HTTP、SQLite 和 MCP 两个方向，GitHub 评论传输在测试中使用 fixture。#588 的共享队列文件仍按上一节协调，本入口无需先改该文件。
