# R8 Git 与 QA 发布回执

- 仅 integration/qa-mobile-candidate-1218。前版 R7 产品 707d445ddbe4f760170a8ce6b33e45c13a223db1，发布 50554806432，Release 5727983e2a3768405d8c6d0d。
- [首次运行](https://github.com/Bella0960/web-runtime-lab/actions/runs/50560904491) 在 49/51 的单聊积雪浏览器测试失败，未发布。远端未披露断言。复现提前滚动竞态后调整测试取样时点，保留原断言并增加保存校验。未更改产品代码。
- [最终运行 50586900225](https://github.com/Bella0960/web-runtime-lab/actions/runs/50586900225) 于 2026-12-20 05:54:09 UTC 完成，success。R7 产品到本候选调用 getReleasePlan 复核为 standard。scripts/qa-direct-release.mjs 的 TESTS 为 51 项，部署遇失败即停止，末三项为串行 Node 测试、gate:encounter 和 test:fanwai:browser:build。标准发布通过，公开日志仅有汇总结论，无逐项远端耗时。未改门禁。
- [qa-build-receipt.json](https://preview.mao520.com/qa-build-receipt.json) sourceCommit 与 [build-receipt.json](https://preview.mao520.com/build-receipt.json) git 均为 71aa64116572b09ce6b0975e1e915edcd8631c1c，built 2026-12-20T05:38:27.072Z，Release 7480b592502bc92958b8d78f。
- [sw.js](https://preview.mao520.com/sw.js) 读回 phone-app-pwa-v322-7480b592502bc92958b8d78f。
- 账号页 200，未登录 /api/accounts/me 401，/chat/v21/r21.html 302 到 /account/index.html。/api/admin/bootstrap/status 的 ok、initialized、configured、signInReady 均为 true，identityMode 为 delegated。仅验证未登录守卫及服务就绪，未使用用户身份登录。
- 下列提交之后仅交接文档，不另行发布。

## 从 R7 文档 HEAD 开始的提交

- 3b813fafb4bdf316a948b93a495c73116535b13c docs(r8): register takeover and trace all eleven R7 gaps
- 7965783029870bd339e70848a64a5e10f9c8c5e3 fix(r8): persist direct chat payment actions and claim through wallet receipts
- e60828db0679c12fb3a2108c80a41cd4077df4ee fix(r8): route typed invitations to V19 calls and connect original composer to role chat and TTS
- 5eb93948d5da49334ec9b90dffb04c3eac515295 fix(r8): publish requested role moments through existing media repository and timeline
- c2fbdf45a22ebb5c86234e5bf0c469aee6cbf239 fix(r8): validate Chinese translations per bubble and serialize history writes
- 374ed5f7fab586ac5837986118afe7a5f23227c9 test(r8): follow signed V19 call routes and verify role TTS failure handling
- 98eecd415d10d855f36f8feca5288561def032be fix(r8): keep settings folders and scroll stable on snow toggles
- ca858d943c53eda7d1f13e195279157cd269e6d1 fix(r8): pick scoped covers directly without invoking chat wallpaper editor
- 237063710fe89655fa5e4b9b59dfc02f79a98732 fix(r8): authorize group packets and carry actual action results into chat
- 57b86865800893b1fcfe059d4e38a94f5701413c fix(r8): restore authorized snow row at end of group notifications and sync on open
- e3142923c1c917d506cbb0a7adbbceb2e9409203 feat(r8): bind typed direct replies to existing R21 special message components
- 71aa64116572b09ce6b0975e1e915edcd8631c1c test(r8): measure snow toggles after drawer transition and assert each saved value
