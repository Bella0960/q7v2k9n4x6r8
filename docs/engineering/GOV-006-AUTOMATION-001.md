## 2026-11-29 · GOV-006-AUTOMATION-001 · Controlled ready-task assembly

- Continued from batch [#13](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46211324040). Observed QA [#104](https://github.com/Bella0960/web-runtime-lab/actions/runs/46211461686) finish successfully; confirmed its source SHA `b33b5a4d05a3a49f1ff9cd62e610fb8424a5bbfa` through both the fixed release run and the live QA receipt.
- The existing queue now resolves the baseline by default, preserves existing deployed-task provenance checks, and rechecks saved tasks before pushing. The workflow can schedule on main with owner opt-in and serializes all assembly and recovery runs. A repeated workflow attempt can restore its own immutable archive; cross-run recovery still accepts an explicit run ID.
- The workflow generates the fixed-entry QA request artifact after revalidation and push. Separate owner QA release authorization is still required. This task does not change QA deployment permissions or offer a second release entry.
- Local verification covered 76 focused engineering tests, including automatic baseline selection, live receipt mismatch and revoked approval before candidate recovery. The ownership scan found no exact overlaps across 177 open PRs. Workflow and governance shared hotspots remain visible in the scan. This scoped log avoids 52 exact overlaps on the shared execution log.
- Hosted scheduled assembly and a new bug-to-mobile QA release remain unverified. The existing fixed QA workflow accepts owner-authenticated requests and the new artifact prepares its file format. Automated source-to-QA submission still requires an approved cross-repository authorization mechanism.
- A live queue run exposed a reporting bug when every READY patch had already been deployed. The assembler now reports a distinct no-change exit to the queue, which returns success without creating a candidate. The live regression check and a local Git integration test verified the corrected behavior.


## 历史归档与作废

- 作废 [#9](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46201912410) 回执确认 `c3468601bd97e5336bacbc3b545b86797e52aeaf`，同一 SHA 出现在归档 [#6](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46197013213) 和 [#7](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46198296881)。作废 [#12](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46210678810) 回执确认 [#11](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46203912069) 归档的 `44816be8383665dab35a0a252fdeee27ed000704`。两条作废日志均记录成功删除远端 ref。历史记录只用于精确归档识别。
- 新作废标记位于 `refs/tags/maomao-qa-invalidated/<baseline>/<candidate>`，指向精确候选。发布授权和归档恢复都应拒绝该 SHA。未知证据、缺失归档或冲突 SHA 需要协调者核对。

## 跨仓库发布授权方案

源码仓库默认令牌仅限本仓库。已核对 QA 固定入口仍要求 owner actor，已有候选读取连接 `CANDIDATE_READ_TOKEN` 和 QA 专用部署连接 `CANDIDATE_DEPLOY_TOKEN`。当前会话的 GitHub 连接可操作 PR，读取 Actions 管理设置返回 403；它不是可转交给定时任务的凭据。

1. 在 QA 仓库的固定 `reusable-qa-request.yml` 增加受控拉取入口。使用公开的源码 Git refs、公开 Actions 元数据和 QA 仓库现有候选读取连接，验证源码仓库、main 工作流、所有者运行、成功的交接产物、完整基线与候选 SHA。请求参数从已核对的远端候选和交接回执生成，仍为 `release` / `qa-only`。无须源码仓库对 QA 仓库的写权限。
2. QA 预检只读。发布 job 进入由仓库所有者审核的 QA 专用 GitHub Environment，审批界面显示完整候选 SHA、基线与源运行。保留现有 owner push/dispatch 入口及验证权限；新路径沿用 QA 现有部署连接。将环境仅允许 main，核对所需审核人、禁止管理者绕过、以及 GitHub 自审配置与单所有者场景的兼容性。
3. 新旧 release 共用 QA 的 `sealed-candidate` 串行锁。在授权后、测试和上传前再次核对线上基线、候选分支与作废标记。以完整候选 SHA 对当次请求、运行和线上回执去重。若已有同 SHA 成功或线上已部署，跳过；若前次上传结果不明，先核对 Worker 版本和回执，再按实际失败阶段恢复。
4. 新路径输出含候选 SHA、基线、源批次与 QA 运行 ID 的不可变发布回执。一起更新源码基线解析，要求固定 QA 运行成功、发布步骤成功和线上 SHA 一致。保留旧 push 请求回执解析。先验收无部署路径、既有 release 兼容性、重复与取消场景，再由所有者批准一次真实 QA-only 发布。
5. 优先验证 QA 的只读连接能否读取公开源码 Actions 交接元数据。若权限不足，先使用公开 Git 证据并复用已有候选读取连接。任何确需的新权限另行审核。启用源码组批变量与启用 QA 自动拉取分别控制。#579 只准备源码交接和启用说明，QA 端变更须依既有发布规范单独审核。

## 本次验收

- 使用真实 GitHub Actions 元数据和远端 refs 只读复测。旧基线选中 #13，显式恢复 #6 或 #11 均返回已作废。QA #104 的当前基线返回 `new`。实测没有恢复或改写远端候选。
- 本地 81 项工程测试通过，包含归档歧义、重复交接、仓库所有者身份及 Git 原子作废失败后的状态检查。工作流 YAML 可解析，所有 Bash 段通过语法检查。
- 冲突扫描覆盖 178 个开放 PR、6 个改动路径，无同文件重叠，保留 339 条共享热点提示。启用步骤见统一工程工作流。真实定时运行和 QA 新发布仍待部署验收。
