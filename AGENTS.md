# MAOMAO Agent Rules

This file is the repository-wide entry point for every AI coding agent and human contributor.

## Current release policy (mandatory)

Read `docs/engineering/RELEASE_POLICY.md` first for every deployment or QA task. It supersedes older release instructions. Both repositories are public; credentials and user data remain protected. Do not invent per-version workflows or treat old SHA/version records as current.

## Read before changing code

Read these files first:

1. docs/engineering/README.md — authoritative project baseline and document map.
2. docs/engineering/PROJECT_ARCHITECTURE.md — current architecture and app inventory.
3. docs/engineering/STORAGE_AND_MIGRATION.md — storage facts, target design, and migration safety rules.
4. docs/engineering/ENGINEERING_WORKFLOW.md — GOV-006 task registration, conflict scanning, automatic ready-task batching, candidate recovery, and coordinator-only QA handoff.
5. docs/engineering/DEVELOPMENT_GOVERNANCE.md — branches, workflows, testing, security, and collaboration rules.
6. docs/engineering/REMEDIATION_BACKLOG.md — approved task IDs and acceptance criteria.
7. docs/chat-architecture-contract.md and docs/chat-regression-baseline.md before touching chat.
8. docs/MAOMAO_VISUAL_DESIGN_CONSTITUTION.md before touching UI or visual design.
9. CLAUDE.md for additional repository-specific context. If it conflicts with the engineering documents, report the conflict and follow the newer, explicitly verified engineering baseline.
10. **docs/engineering/QA_TEST_RELEASE_RUNBOOK.md — the current, verified route for integrating fixes into the one existing mobile QA site.** Read it whenever the owner requests a phone-test release. It does not authorize production deployment. Do not copy historical pinned SHAs into a new release.

## Non-negotiable project constraints

- Preserve the existing native HTML/CSS/JavaScript multi-page architecture. Do not migrate the project to React, Vue, a SPA router, TypeScript, or another framework without explicit approval.
- Preserve existing app functions, routes, local data formats, character IDs, group IDs, message fields, theme selections, and user settings.
- Do not perform a full rewrite to solve a local problem.
- **Extensibility contract (owner requirement, 2026-11-13):** Every new module or feature must preserve documented, stable extension points (module registry, event hooks, public API contracts, and/or configuration-driven adapters as appropriate for the existing architecture). New functions must be additive and loosely coupled, with explicit versioned data migration/backward compatibility, no destructive schema replacements and automated contract tests. Plan future plug-in points before implementation; do not force a rewrite to extend an existing feature. Keep stable access and isolated account/role boundaries.
- Do not delete, truncate, summarize destructively, or silently overwrite user data.
- Do not change storage keys or message schemas without a migration plan, verified backup, compatibility layer, tests, and rollback path.
- Do not store large binary assets or Base64 images in localStorage in new code. Use the approved media repository/IndexedDB path after verifying its backup coverage.
- Never report a write as successful when persistence failed. Propagate and display storage errors.
- Never log API keys, secrets, or real private conversations.
- Keep the user's visual system: neutral black/white/gray, editorial spacing and typography, restrained lines and compact cards. Do not impose generic card grids, gradients, saturated blue/purple/pink, decorative emoji, or unnecessary labels. Chat screens retain their chat-native interaction style.
- The website is the current delivery channel. APK building is manual only. Do not restore automatic APK builds.
- Do not add cloud database/sync infrastructure (D1, R2, account sync, authentication) without a separate decision and explicit approval.

## Task execution protocol

- Only the integration coordinator may dispatch `.github/workflows/engineering-ready-batch.yml` and request QA publication through the fixed reusable QA entry. Individual development windows never dispatch separate QA releases.
- Candidate assembly is not deployment. A QA release is complete only after the fixed workflow succeeds and the live QA source receipt confirms the exact candidate SHA and deployed version.
- D0 documentation-only work does not enter the product QA batch. Risk lanes F1–F4 and their required checks are defined in `ENGINEERING_WORKFLOW.md` and the current release policy.


- Choose an approved Task ID from `docs/engineering/REMEDIATION_BACKLOG.md` or the owner's explicit request. One implementation task uses one dedicated branch and one reviewable PR.
- Before editing, read the current-main `docs/engineering/ENGINEERING_WORKFLOW.md`, inspect the exact callers/consumers of every touched API, storage key, CSS selector, and route, and identify the latest successful QA-only source SHA from the live receipt when the task will enter a QA batch.
- MAOMAO is a single-owner commercial project: the repository owner is the only human authority. Parallel development windows are AI execution contexts, not additional human developers or GitHub accounts. AI windows may implement, independently review code, analyze risks, and test; they must never impersonate GitHub reviewers or request external human access.
- Different modules or disjoint file sets may be developed in parallel. Two AI execution windows must never edit the same file or shared contract concurrently; assign one implementation owner to overlapping/shared paths.
- After a task branch has changes, run `npm run eng:conflicts` before opening/updating its PR. Incomplete scans and zero-change scans are not proof of conflict-free ownership.
- After opening the PR, register its exact current head, PR merge-base SHA, risk lane, required GitHub check names, and optional Task ID dependencies with `npm run eng:register -- <PR> <TASK-ID> <F1|F2|F3|F4> "<exact GitHub check name>" ["<another exact check name>"] [--depends-on=TASK-ID,TASK-ID]`. The deployed QA source SHA is read separately from the live QA receipt by the batch coordinator; it is not the PR merge base. Re-register after every new commit.
- Do not invoke the retired `npm run eng:batch -- <task-directory> ...` workflow. The old coordinator-local task directory is not a shared registry.
- Keep the patch narrow. Avoid formatting unrelated files or adding dependencies without approval.
- **Mandatory pre-QA compatibility review (owner requirement, 2026-11-25):** Before implementing a behavior change, inventory affected existing test contracts and downstream modules, including cross-module assertions, browser selectors, fixtures, routes, persisted formats and shared interfaces. In the same feature patch, update genuinely obsolete expectations to the approved new behavior, preserve all valid safety and compatibility assertions, and fix actual regressions in product code. Add regression coverage for the changed behavior and run available targeted checks before requesting QA. Record affected contracts, rationale for changed expectations, exact checks and results, and any unverified items. Never delete, skip, weaken or fabricate passing tests to obtain a green release. This applies to every developer and AI agent; QA is not the first point of compatibility review.
- Add/update tests for the behavior changed. Select the required checks using the current release policy; run the relevant test scripts and build when required. Remember: the current npm run lint command is a placeholder and is not a real linter.
- For UI work, verify at the phone viewport (375–430px) and desktop shell. For chat/storage work, follow the manual acceptance lists in the chat contract and storage plan.
- Report: task IDs, files changed, behavior preserved, tests run and exact results, migration/rollback behavior, known gaps, and commit/PR link.
- If you cannot inspect or verify something, label it NOT VERIFIED. Do not infer success from a green unrelated workflow.

## Continuous execution mode

When the owner gives a direct implementation request (“fix”, “finish”, “complete”, “continue the project”, or equivalent):

- Treat that one request as an end-to-end work package. Break it into ordered, testable subtasks and execute them on dedicated branch(es) without asking the owner to say “continue” after each small step.
- Default to IMPLEMENT-ON-BRANCH. Use READ-ONLY mode only when the owner explicitly asks for an audit/review or says not to change code.
- After each subtask, run the narrowest relevant checks, repair failures, update `docs/engineering/EXECUTION_LOG.md`, then advance to the next independent subtask.
- If one item is blocked, record the exact blocker and continue other independent, authorized items. Ask the owner only when a genuine product decision, missing requirement, credential/secret, destructive operation, data-schema migration approval, or production release authorization is required.
- Give concise progress updates during long work, but do not turn each progress update into a request for approval.
- Never push directly to `main`; do not merge, deploy production, build/update APKs, configure secrets, or perform irreversible user-data actions without explicit owner approval.
- A chat/session ending cannot be treated as background execution. Before stopping, write enough verified state, links, and next actions to `EXECUTION_LOG.md` so another session can resume without asking the owner to repeat the task.

“Complete all” means complete all authorized subtasks within the requested scope. It does not authorize enabling deferred roadmap items or crossing the release/data-safety boundaries above.

## Owner-approved module closeout (mandatory)

When the owner explicitly accepts a module and declares its current version settled, record the accepted SHA, QA receipt and satisfaction score if supplied. Freeze the accepted behavior. Reconcile the verified implementation and its tests with main through one reviewed integration PR; retire superseded PRs and active runtime paths after checking replacements and dependencies. Remove demonstrably unused obsolete code, duplicate handlers, assets and cache generations only when no supported consumer remains. Do not merge obsolete candidates over the accepted implementation. Preserve Git history, rollback evidence, user data and required read/migration compatibility; remove legacy data only after verified safe migration and explicit authorization. Test the actual cleanup delta without repeating unchanged acceptance checks unnecessarily. This is mandatory for all modules, not only reading.

## Definition of done

A task is done only when its acceptance criteria pass, required tests/build pass, existing behavior is preserved, no user data can be lost, documentation is updated, and the patch is independently reviewable.
