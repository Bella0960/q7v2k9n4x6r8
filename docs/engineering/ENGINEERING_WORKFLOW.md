# MAOMAO 统一工程工作流（GOV-006）

状态：**GOV-006 工具代码与统一操作说明均已进入 main（2026-11-27）**。  
适用对象：所有 AI 开发窗口、人工开发者、代码审核者和唯一集成协调者。

本文件说明新工程工具如何使用。根目录 `AGENTS.md` 仍是所有贡献者的总入口；`docs/engineering/RELEASE_POLICY.md` 仍是 QA/生产发布权限与安全门禁的唯一权威。本文不取代这两份规则。

## 1. 已交付内容与真实边界

- 新工具已进入源码 main：`scripts/engineering-pr-conflicts.mjs`、`scripts/engineering-qa-queue.mjs`、`scripts/engineering-qa-batch.mjs`。
- 统一入口：`npm run eng:conflicts`、`npm run eng:register`、`npm run eng:batch:auto`。
- 共享任务登记使用 GitHub 开放 PR 描述中的 `MAOMAO_TASK_V1` 结构，不另建数据库。
- 主线 GitHub Actions 工程工具测试已在合并 SHA `a47aad61c1af350666f5b27da6073fc1facd62af` 上通过 **49/49**（run [45885303840](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/45885303840)）。
- 历史组批 [#13](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46211324040) 已归档并推送候选。固定入口 [QA #104](https://github.com/Bella0960/web-runtime-lab/actions/runs/46211461686) 成功发布同一候选，线上回执已核对。两次运行之间仍由协调者提交发布请求。
- [PR #579](https://github.com/Bella0960/q7v2k9n4x6r8/pull/579) 提供自动基线解析、受控调度和归档恢复。部署前的真实队列已验证空批次行为。定时运行与无需填写参数的跨仓库发布还需上线验收。

## 2. 退役的旧协作方式

以下不再作为当前执行方式：

- Agent A–E 固定分配清单已经从当前 backlog 删除。当前任务只能来自负责人明确请求、当前有效 backlog 条目和 PR-backed `MAOMAO_TASK_V1` 登记。
- 每个窗口自行维护一份互不共享的手工任务清单，再由总控人工逐条抄录。
- 使用本地临时 JSON 任务目录，通过旧的 `npm run eng:batch -- <task-directory> ...` 手工组批。该 npm alias 已从 `package.json` 删除。底层 `engineering-qa-batch.mjs` 仅作为 `eng:batch:auto` 队列的内部组装器保留。
- 每个开发窗口各自请求 QA、各自发布，或对同一个未变化 SHA 先 verify 再 release 重复跑完整测试。
- 把旧版本号、旧 QA SHA、旧 integration 分支名或历史聊天交接文本当作当前基线。
- 用“严格串行”限制所有应用开发。现在允许不同模块、不同文件所有权的任务并行；冲突文件和共享契约仍必须单一负责人。

**只退役旧流程，不删除历史成果。** 既有 PR、分支、提交、测试、历史日志和回滚证据不得因流程切换而批量删除。旧 PR 不会自动变成 READY；必须按当前 QA 基线安全迁移并重新登记。

## 3. 每个开发窗口的工作方式

### 3.1 开工前

1. 读取当前 main 的 `AGENTS.md`、本文、`DEVELOPMENT_GOVERNANCE.md` 和相关模块契约。
2. 涉及 QA/发布时，额外读取当前 main 的 `RELEASE_POLICY.md`，并核对在线 QA 源码回执。
3. 从 `preview.mao520.com/qa-build-receipt.json` 读取**最新成功 QA-only release** 的完整 40 位源码 SHA，供唯一协调者在组批时作为实际部署 QA 基线。它不是开发 PR 的 base SHA。不要把 main SHA、Worker 版本号或旧聊天里的 SHA 当成已部署 QA 基线；main 与 QA 集成历史可能分叉。
4. 确定一个 Task ID、一个任务分支、准确的文件所有权、风险等级、依赖、非目标和需要通过的 GitHub check 名称。

### 3.2 文件冲突检查

在分支已有改动后、创建或更新 PR 前运行：

```sh
npm run eng:conflicts
# 仅在开发前协调同一文件的唯一写入人时：
npm run eng:conflicts -- --ownership
```

运行环境必须有完整 Git 历史和最新的 `origin/main`。建议提供 `GH_TOKEN` 或 `GITHUB_TOKEN`，避免未认证 API 读取触发限流。

默认命令是**真实三方内容冲突审计**：对所有与本候选有共同变更路径的开放 PR，在共同路径上应用其 merge-base→head 差异。可干净合并的同文件修改不再因路径重叠退出 2；真实三方冲突退出 2；扫描不完整、快照异常或零路径无法形成结论时退出 1。

`--ownership` 保留原有开发前文件所有权扫描：与其他开放 PR 修改相同文件时退出 2，先协调唯一文件负责人。此结果是所有权保护，不代表 Git 内容必然无法合并；账号 CI 使用这一显式模式并保留原有报告语义。

结果含义：

- **CONTENT CONFLICT（默认模式）**：共同变更路径的真实三方应用失败，必须先解决内容/依赖冲突；不得用历史路径重叠数量替代该结论。
- **BLOCK（`--ownership`）**：与其他开放 PR 修改相同文件；先协调唯一文件负责人，避免两个窗口同时编辑同一文件。
- **SHARED**：同时触及共享运行时、Worker、工作流、构建配置、发布核心或工程治理热点；记录并进行语义审查，不把目录/热点重叠直接等同于内容冲突。
- **REVIEW**：同一功能模块内不同文件重叠；人工检查语义冲突。
- 扫描不完整或退出 1：不能认定无冲突。
- 当前分支没有任何改动时，工具会明确表示“未作出冲突结论”并退出 1；不能把它当成扫描通过。

### 3.3 创建并登记任务 PR

每个可交付任务使用一个 Task ID、一个独立分支和一个 PR。不同窗口只有在文件集合不重叠、没有共享契约竞争时才可并行。

PR 的 base 只能是 `main`、`integration/*` 或 `qa/*`。任务 manifest 的 `base` 字段记录 PR 的精确 merge-base SHA，即 GitHub 三点比较 `base.sha...head.sha` 返回的 `merge_base_commit.sha`；它不是当前 base 分支 tip，也不是已部署 QA 源码 SHA。登记时自动读取并记录该 merge base；队列扫描时重新计算 `git merge-base(当前 PR base.sha, 当前 PR head.sha)`，必须与 manifest 一致。PR merge base 不要求是已部署 QA 基线的祖先。

PR 创建后登记：

```sh
npm run eng:register -- <PR-number> <TASK-ID> <F1|F2|F3|F4> "<exact GitHub check name>" ["<another exact check name>"] [--depends-on=TASK-ID,TASK-ID]
```

登记会在 PR 描述中写入唯一的 `MAOMAO_TASK_V1` 块，记录精确 PR merge-base SHA（`base`）、PR head SHA、风险、所需检查和依赖。实际部署的 QA 源码 SHA 不写入任务 manifest；协调者在组批时从最新成功 QA-only 回执单独解析并记录。登记本身不批准、不合并、不发布。

- 每次新增提交后必须重新运行 `eng:register`，更新精确 head SHA。
- 登记初始状态是 `submitted`。READY 由协调器根据当前证据计算，不是开发者手工勾选。
- 任务只有在 PR open、非 Draft、注册的 PR merge-base SHA 与当前 GitHub 三点比较 merge base 一致、head SHA 与当前 PR 完全一致、PR merge base 是 PR head 的祖先、仓库唯一所有者对当前 head 的 owner approval 有效、所有指定检查成功、适用的其他检查/状态无失败或待完成项、文件清单完整且与 PR-merge-base-to-head Git diff 一致、依赖满足时才会进入 READY。若存在当前 head 的 CHANGES_REQUESTED review，仍然阻断。PR merge base 不要求是已部署 QA 基线的祖先。
- 同一 Task ID 重复、旧 merge base/head、缺少依赖、依赖环、API 分页不完整或 PR 文件清单与 Git diff 不匹配都会 fail-closed。
- `D0` 纯文档任务不进入 QA 批次，也不使用 F1–F4 manifest；仍需 PR、冲突检查和文档一致性验证。

### 唯一所有者审核授权（单人商业项目模式）

MAOMAO 采用“唯一真人所有者 + 多 AI 执行窗口”模式，不要求第二个 GitHub 账号，不邀请外部账号取得代码权限，也不把 AI 冒充为 GitHub 真人 reviewer。

AI 负责代码审查、风险分析、定向测试和证据记录；READY 前必须由仓库唯一所有者在 PR Conversation 留下绑定精确 head SHA 的授权评论。评论必须由仓库 owner 账号本人发布，不能由 PR 作者以外的虚构身份或 AI reviewer 名义代签。评论格式：

```text
<!-- MAOMAO_OWNER_APPROVAL_V1
{
  "version": 1,
  "taskId": "TASK-ID",
  "head": "40-character-current-head-sha",
  "decision": "approve"
}
-->
```

如需撤销，对同一 Task ID 发布较新的相同格式评论，将 `decision` 改为 `revoke`。任何新提交都会改变 head SHA，旧授权自动失效，必须重新审查并由所有者重新授权。只有仓库 owner 账号发布的最新、格式有效、Task ID 与 head SHA 完全匹配的 approve 评论才有效。

GitHub 的非作者 APPROVED review 不再是 READY 的必要条件；若存在当前 head 的 CHANGES_REQUESTED review，仍然阻断任务。仓库 owner 的明确授权不替代 AI 代码审查、自动化测试、文件所有权检查、F4 安全验收或单独的 QA 发布授权。

`Workers Builds: mao` 的 production check 只适用于受保护生产发布分支 `__maomao_release_after_checkpoint_only__`。其他分支上的该 production-only check 标记为不适用；Cloudflare Preview、GitHub Actions、Netlify 和实际适用的其他检查仍按正常规则验收。不得将真实适用的失败检查一并忽略。

## 4. 唯一协调者如何组批

只有唯一集成协调者可以启动：

`.github/workflows/engineering-ready-batch.yml`

所有者审核并合入 #579 后，可在源码仓库的 Actions 仓库变量中将 `MAOMAO_AUTO_BATCH` 设为 `true`，开启每 15 分钟的组批调度。变量缺失或值不为 `true` 时，定时任务跳过。定时与手动路径均校验原始 actor 和实际重跑者是仓库所有者，且只在源码仓库的 main 执行。GitHub 会按 cron 最后修改者或默认分支变更确定调度 actor，启用后应先确认真实运行的 actor。组批、恢复和作废共用串行锁，`queue: max` 让等待中的所有者操作保留队列位置。组批前核对固定发布运行与线上源码回执，发布进行中或证据不一致时停止。需要暂停时将变量设为 `false`，让当前工作结束。

手动 `workflow_dispatch` 支持以下选项：

- `qa_baseline_sha`：可选基线断言。通常自动解析；只有作废旧候选时必须提供原基线 SHA。
- `resume_run_id`：通常留空，由工作流识别可恢复归档。存在歧义或执行作废时，所有者可指定已核对的归档运行。
- `invalidate_candidate_sha`：作废专用，必须与归档回执完全匹配。

工作流会：

1. 读取所有开放 PR（完整分页），只收集有 `MAOMAO_TASK_V1` 且证据完整的任务。
2. 校验 PR 当前 merge base/head、仓库唯一所有者对精确 head 的 owner approval、指定检查、适用的其他检查状态、PR 文件列表与 PR-merge-base-to-head Git diff 和依赖；当前 head 的 CHANGES_REQUESTED review 仍会阻断；PR merge base 不要求是已部署 QA 源码 SHA 的祖先。
3. 按依赖顺序组批，并对所有未入批的开放 PR 保留完整路径重叠报告。候选级硬阻塞范围仅包括：PR 仍为 open、非 Draft、包含有效 MAOMAO_TASK_V1 登记，且仓库唯一所有者对该 PR 当前 head 的最新授权仍为 approve 的任务。对这些活动且已获当前 head 授权的登记任务，只在共同变更路径上应用 PR merge-base→head 差异补丁；共同路径发生真实三方内容冲突或审计不完整时阻断。Draft、未登记、登记信息过期或缺少当前 head 授权的 PR 仍保留重叠路径与风险记录，但标记为 advisory-only，不阻断本次独立 QA 候选。含有 MAOMAO_TASK_V1 标记但格式损坏/重复的非 Draft PR 按 fail-closed 处理，不能借损坏登记绕过冲突审计。已部署到当前 QA 基线的任务，只有当前 Task ID、实际 PR merge-base 和 head 均与可校验的集成提交记录完全一致，才将文件重叠保留为 advisory-only。提交推进、来源记录缺失或无法验证时仍按原规则做硬冲突审计。快照与审计期间的 PR 元数据发生变化时停止本次审计。可合并的同文件修改、共享热点及模块重叠作为警告记录，不直接判为冲突；候选审计所需的活动 PR 若在完整开放 PR 清单中消失，则审计失败并要求重跑。
4. 从当前部署 QA 基线创建唯一候选分支：
   `integration/qa-batch-<first-12-baseline-sha>`。候选只应用每个已批准任务的 PR-merge-base-to-head 差异补丁，不合并整条 PR 分支历史；使用 Git 三方应用保留 QA 基线上的独立改动，遇到内容冲突即停止，不生成候选。
   候选提交使用命令级 `github-actions[bot]` 作者/提交者身份，不依赖 runner 的全局或仓库 Git 用户配置，也不写入持久 Git 配置。
5. 使用 create-only 方式推送候选；不覆盖已存在的不同 SHA。
6. 推送前将精确 Git bundle 和不可变 receipt 保存为 90 天 artifact，供失败后按 `resume_run_id` 恢复同一个候选。

一个 QA 基线只对应一个现行候选。工作流查找来自源码 main 所有者组批运行的未过期归档，按完整候选 SHA 去重，忽略有确切作废记录的 SHA。唯一活跃归档会自动恢复。远端候选与交接归档已匹配时跳过，远端与归档不一致或存在多个未作废 SHA 时停止并保留证据。归档、推送或交接中断后，下次运行仍按原 SHA 恢复。

本地等价命令为：

```sh
npm run eng:batch:auto -- [current-deployed-QA-source-SHA] [--push]
```

本地运行要求完整 checkout、正确的源码 `origin` 和 GitHub API 权限。共享正式批次使用受控工作流。现有组装器沿用部署历史中的精确任务提交，避免重复应用补丁。**候选组装/推送不是 QA 部署，也不会自动合并任务 PR。**

## 5. 唯一 QA 发布协调者

候选成功推送后，工作流归档预填的 `qa-release-request.json`，并记录基线解析、组批扫描和推送阶段耗时。只有协调者可依据当前 `RELEASE_POLICY.md`，通过 QA 仓库固定的 `reusable-qa-request.yml` 与 `qa-release-request.json` 提交一次精确候选的 `release` 请求，并确认 `qa-only`。

- 发布锁全局串行且不可取消；任何其他窗口不得并行发布同一 QA 目标。
- 如果该 SHA 已准备好且已获 QA 发布授权，不要先 verify 再 release；release 会运行候选测试并执行 QA-only 发布。
- 需要不部署的检查或诊断时才使用 verify。
- 请求提交不是部署成功。发布后必须核对真实成功运行、QA Worker 版本和在线源码回执。
- P0 问题在等待整批会明显伤害用户时，可由协调者单独形成一个批次发布；仍必须走同一固定 QA 门禁。
- QA-only 不得部署生产 Worker、改变身份核心或迁移数据。APK 仍为手动流程。

## 6. 失败与恢复

- 先查看实际失败 job 和阶段日志，定位到基线预检、PR 证据、某个 Node/browser 测试、构建、上传或部署后就绪检查。
- 产品缺陷：修复最小根因、产生新提交、重新登记 PR head，只重跑受影响的本地检查；必要时由协调者形成新候选。
- 环境失败：先核对 QA Worker 版本和在线源码回执，确认是否已经上传；不得盲目重复 release。
- 部署前失败核销只读取 `QA_PREDEPLOYMENT_RECONCILIATIONS.json` 中经所有者批准的精确记录：run ID/编号/attempt/head、job、候选 SHA、失败阶段、证据链接、上一次成功发布和零 artifact 必须全部匹配；push 请求还必须与不可变 request-file 的 `release`/`qa-only`/candidate 完全一致。初始安全检查或测试阶段失败也必须有实际阶段证据。重跑、状态变化、出现上传/产物、请求变化或上次成功基线不一致时继续阻断；未知失败和任何可能已部署的状态不得核销。
- 组批 workflow 失败：下次运行自动复用唯一未作废的原 bundle/receipt。只有协调者处理归档歧义时才需要指定 `resume_run_id`。
- `invalidate` 仅由协调者在核对准确 baseline、候选 SHA 和队列状态后使用；远端候选删除需要精确 SHA 确认和明确授权。
- 已推送候选需要作废时，只能由协调者通过 `.github/workflows/engineering-ready-batch.yml` 提交同一 `qa_baseline_sha`、原始 `resume_run_id` 和精确 `invalidate_candidate_sha`。工作流先恢复该运行的 Git bundle/receipt，再按精确 SHA 调用队列的 `invalidate ... --delete-remote` 命令。远端删除与完整 SHA 作废标记通过同一 Git 原子事务完成。后续调度可忽略该 SHA 的所有归档。历史作废仅采用已经核对的所有者运行记录。禁止手动删除或覆盖候选分支。
- 不删测试、不降低断言、不跳过安全门禁、不伪造测试或手机验收结果。

## 7. 不可变更的安全边界

- 不直接写 main；代码通过可审核 PR。
- 未经负责人明确授权，不合并 main、不发布 QA、不部署生产、不更新 APK、不配置 secrets、不做不可逆用户数据操作。
- 不允许两个窗口同时修改同一个文件或共享契约；冲突必须先协调。
- 不删除、覆盖或裁剪用户数据；不泄漏密钥、真实聊天内容或个人资料。
- 不因采用新工具而削弱账号隔离、身份权限、备份恢复、支付、云端数据和生产安全检查。

**本文已于 2026-11-27 合并进入 main。** 所有窗口以当前 main 中的本文和 `AGENTS.md` 为准。旧聊天交接、旧版本号、旧批次指令及静态 Agent 分配清单只保留为历史记录，不再作为执行命令。
