# R8 Git 与 QA 发布回执

- 仅 `integration/qa-mobile-candidate-1218`。本轮基于 Codex R8 基线 `71aa64116572b09ce6b0975e1e915edcd8631c1c`（文档 HEAD `7f52e5a6b5ca569035cb6a39ee3e4a7d99a5228f`）专项返修，不回滚 Codex 成果、不重开聊天系统、不合并 main、不改生产环境。
- 产品代码最终修改自 `dcca9b39`；之后 `fc47c797` 为新专项测试、`54caf727` 为 R8 文档、`ad90fdea`/`036bf9ab` 仅修正发布门禁中暴露的测试等待竞态。标准发布使用的最终候选为 `036bf9abea0d54c2e6cff0041300e5a8f8466965`。
- [失败运行 50600382684](https://github.com/Bella0960/web-runtime-lab/actions/runs/50600382684)（候选 `54caf727`）：停在 `gate-49-of-51-tests`，失败文件 `tests/r8-action-wire-regression.browser.test.mjs:1`，未发布。根因是测试本身：第四轮等待条件 `转账未执行：` 已匹配上一轮重复动作提示，未等待本轮非法金额提示与输入框清空；同时下一次点击可能碰到尚未释放的会话生成锁。未改产品执行逻辑、未降低门禁。
- [第二次运行 50602775891](https://github.com/Bella0960/web-runtime-lab/actions/runs/50602775891)（候选 `ad90fdea`）：首次尝试停在 `gate-27-of-51-browser`（`tests/travel-storage.browser.mjs`，与本轮产品改动无关；本地同提交单独运行通过，未改该测试或门禁），同一运行重跑失败任务后通过 gate 27，随后仍停在 gate 49 的同一 R8 测试；补精确等待本轮 `转账未执行：参数无效` 后本地连续通过。
- [最终运行 50605255419](https://github.com/Bella0960/web-runtime-lab/actions/runs/50605255419) 于 2026-12-20 09:21:24 UTC 完成，success。`scripts/qa-direct-release.mjs` 的 `TESTS` 仍为完整 51 项，末三项为串行 Node 测试（含全部 R8 专项）、`gate:encounter` 和 `test:fanwai:browser:build`；标准 QA-only 发布通过，未改门禁。
- [qa-build-receipt.json](https://preview.mao520.com/qa-build-receipt.json) 的 `sourceCommit` 与 [build-receipt.json](https://preview.mao520.com/build-receipt.json) 的 `git` 均为 `036bf9abea0d54c2e6cff0041300e5a8f8466965`；`built` 为 `2026-12-20T09:04:26.524Z`，Release 为 `1826bcc59b92c298bc031fd8`。
- [sw.js](https://preview.mao520.com/sw.js) 读回 `phone-app-pwa-v322-1826bcc59b92c298bc031fd8`，`BUILD_RELEASE` 为 `1826bcc59b92c298bc031fd8`。
- 账号页 200，未登录 `/api/accounts/me` 401，`/chat/v21/r21.html` 302 到 `/account/index.html`。`/api/admin/bootstrap/status` 的 `ok`、`initialized`、`configured`、`signInReady`、`identityAuthorityConnected`、`identityAuthorityInitialized` 为 true，`identityMode` 为 `delegated`，`qaIdentityCore` 与 `qaEnrollmentReady` 为 true，`bootstrapAllowed`/`qaSetupAllowed` 为 false。仅验证未登录守卫及服务就绪，未使用用户身份登录。
- 本回执及任何后续文档提交不触发重新发布；线上回读的 `sourceCommit` 对应实际发布候选 `036bf9ab`。

## 从 R7 文档 HEAD 开始的 R8 提交

- `3b813fafb4bdf316a948b93a495c73116535b13c` docs(r8): register takeover and trace all eleven R7 gaps
- `7965783029870bd339e70848a64a5e10f9c8c5e3` fix(r8): persist direct chat payment actions and claim through wallet receipts
- `e60828db0679c12fb3a2108c80a41cd4077df4ee` fix(r8): route typed invitations to V19 calls and connect original composer to role chat and TTS
- `5eb93948d5da49334ec9b90dffb04c3eac515295` fix(r8): publish requested role moments through existing media repository and timeline
- `c2fbdf45a22ebb5c86234e5bf0c469aee6cbf239` fix(r8): validate Chinese translations per bubble and serialize history writes
- `374ed5f7fab586ac5837986118afe7a5f23227c9` test(r8): follow signed V19 call routes and verify role TTS failure handling
- `98eecd415d10d855f36f8feca5288561def032be` fix(r8): keep settings folders and scroll stable on snow toggles
- `ca858d943c53eda7d1f13e195279157cd269e6d1` fix(r8): pick scoped covers directly without invoking chat wallpaper editor
- `237063710fe89655fa5e4b9b59dfc02f79a98732` fix(r8): authorize group packets and carry actual action results into chat
- `57b86865800893b1fcfe059d4e38a94f5701413c` fix(r8): restore authorized snow row at end of group notifications and sync on open
- `e3142923c1c917d506cbb0a7adbbceb2e9409203` feat(r8): bind typed direct replies to existing R21 special message components
- `71aa64116572b09ce6b0975e1e915edcd8631c1c` test(r8): measure snow toggles after drawer transition and assert each saved value
- `7f52e5a6b5ca569035cb6a39ee3e4a7d99a5228f` docs(r8): record QA receipt, functional evidence, visual audit and device handoff
- `dcca9b39` fix(r8): repair chat actions, calls, translation, snow and media flows
- `fc47c797` test(r8): add real-language mobile chat regression coverage
- `54caf727` docs(r8): record return-fix evidence, perf metrics and visual freeze audit
- `ad90fdea` test(r8): wait for generation lock release before sending next turn
- `036bf9ab` test(r8): wait for the invalid-amount failure before checking recovery