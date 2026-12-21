# GOV-007: pilot integration contract (not enabled)

## Scope
This branch contains synthetic fixtures only. No product runtime or QA workflows are changed. The canonical source and QA repositories are public; never publish private workbook contents, user data, credentials or session secrets here.

## Authority
GOV-006 remains authoritative for PR registration, exact-head owner approval, checks, assembly and QA. GOV-007 adds pre-edit claims, not another release queue. A claim does not authorize a merge or deployment. The unique human owner remains the acceptance authority.

## Required integration points
1. Pre-edit: fetch authoritative registry, request exact task and paths, acquire atomic exclusive claim, persist generation and task branch; reject unavailable, incomplete or stale state. Expand scope atomically before editing a new path.
2. Registration: integrate at registerTask, before replacing MAOMAO_TASK_V1 in scripts/engineering-qa-queue.mjs. Collect exact current PR base/head and complete changed paths, including both sides of renames/copies. Require matching active claim, branch and generation; never accept caller-supplied assertions of authentication.
3. READY: integrate at collectReadyTasks/evaluateTaskEvidence, before a task can enter ready. Preserve every existing approval, test, diff and dependency gate. Recheck the claim and exact head when forming a candidate. Claims and release receipts are distinct.
4. Handoff: require authenticated current owner to offer and authenticated recipient to accept; increment generation, invalidate former grant and retain locks until explicit handoff/acceptance. A disconnected window is not proof that its branch is safe to reuse.
5. Completion: require independently verified acceptance evidence bound to the exact delivered head; do not let the implementing window self-certify an owner approval.

## Evidence and limits
- GitHub Contents API stale blob SHA test: actual HTTP 409; registry still contains winner.
- Two chat windows: owner-provided screenshot reports matching remote blob SHA and revision 1.
- Registry revision 2: synthetic disjoint PILOT-004 claim persisted, PILOT-001 retained.
- policy.mjs: 25 synthetic checks; gate.mjs: 29 synthetic checks executed in the authoring JS environment. These are not CI or server tests.
- gate.mjs intentionally assumes trusted grant, diff and approval inputs; it does not authenticate clients. Its verified flags are test fixtures only. Direct repository writes can bypass the policy. No live enforcement.
- A GitHub blob CAS prevents lost updates, not arbitrary unauthorized status changes. Same GitHub account across windows is not an independently authenticated window identity. Need controlled writer and scoped grants, protected registry, secure adapter and tested identity/approval boundary. Existing broad credentials can still bypass local pre-edit checks; enforce at controlled writes/PR/READY, not claim that offline editing is impossible.
- Before enablement: verify supported Chat/Codex/Work access, storage and identity choices, costs, current repository permissions, legacy PR migration strategy, rollback, race/replay and scope-expansion tests. Do not make new gates required on existing release paths before staged acceptance.

## Rollout
Synthetic → isolated authenticated adapter → two real windows contend and hand off → shadow report on existing PRs (no blocking) → owner approves migration of real task IDs and activation → import only approved non-sensitive task metadata, with a private or access-controlled source of truth. Workbook remains an exported snapshot.

## Isolated authority implementation

See [RUN.md](RUN.md) for the runnable SQLite-backed authority, HTTP client,
optional GOV-006 hooks, runtime boundaries and activation criteria. The legacy
synthetic contract above documents the baseline used for the independent replay.
