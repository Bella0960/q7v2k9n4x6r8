# MAOMAO 工程交接（2026-12-18 紧急交接）

## 1. 唯一真实工程与源码
- 仓库：https://github.com/Bella0960/q7v2k9n4x6r8 （公开仓库，只存安全源码，禁止上传私人数据、聊天记录、图片、API Key、Token、数据库备份）
- 施工分支：`codex/inspect-life-core-1218`
- 唯一本地工程：`D:\MAOMAO\worktrees\mao-public-1218`
- 历史回滚分支：`codex/round5-checkpoint-526f02e7e`
- 技术栈：HTML / CSS / 原生 JS + Vite 6 构建；Cloudflare Worker（`worker.js`、`worker-app.js`）及 Durable Objects 承载账号/云同步/推送；Playwright 用于自动化验收。
- 入口：`index.html`；正式应用页面在各自目录（`chat/v21/home.html`、`chat/v21/r21.html`、`chat/date/date.html`、`chat/call/`、`settings/`、`couple/`、`encounter/`、`novel/workshop.html`、`diary/`、`memory-space/`、`wallet/`、`worldbook/` 等）。
- 已签收视觉原稿、资源与设计文件：`design/`、`assets/`、`previews/`、`visual-proof/`、`docs/`。
- 存储结构：浏览器 localStorage 为主（角色 `ai_custom_characters`、桌面布局 `ds_layout_v14`、聊天 `chat_history_*`、世界书、设置、美化等），媒体/字体/日记照片使用 IndexedDB（`maomao-assets`、`maomao-media-store`、`maomao-font-presets`、`maomao_diary_photo_store_v1` 等）。设置 → 数据与备份可导出/导入 schema 2 JSON。

## 2. 安装、构建与本地验证
```powershell
cd D:\MAOMAO\worktrees\mao-public-1218
npm ci
npm run build
npx vite preview --host 0.0.0.0 --port 43639 --strictPort
```
- 构建产物：`dist/`；`dist/build-receipt.json` 记录构建时提交（提交后需重新 `npm run build`）。
- 浏览器验收基线：600×960 平板与 390 手机视口；`qa-results/tablet-600-takeover.mjs` 等脚本为未跟踪 QA 资产，不纳入源码提交。

## 3. QA 部署（preview.mao520.com）
- 唯一允许的 QA 地址：https://preview.mao520.com/ （Worker `maomao-aw-qa-20261114`，配置 `wrangler.qa.jsonc`）。
- 严格禁止触碰生产 `app.mao520.com` 与 main 分支。
- 官方安全部署流程见 `docs/engineering/QA_TEST_RELEASE_RUNBOOK.md`：
  `node scripts/qa-direct-release.mjs --qa-only`（需 `MAOMAO_QA_DEPLOY_CONFIRM`、有效的 `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` 且完整回归通过）。
- 当前本机未发现 Cloudflare 部署凭据，尚未完成本次 QA 部署；不要伪造成功。后续在有凭据的环境按该脚本部署并核对 `https://preview.mao520.com/qa-build-receipt.json` 的 SHA。

## 4. 本轮已完成修复
- 聊天 P0：清除演示数据、接通正式群聊创建/邀请/发送、新版语音与视频通话入口、赴约独立应用及三个入口（提交 `75a7e3c24`、`535075cdf`）。
- 600×960 平板适配：首页、聊天、日记、情侣空间、记忆空间、邂逅、钱包、小说工坊等去除固定手机窄壳/侧边灰边；补充 `shared/js/compat/chrome61-compat.js` 的 `Promise.prototype.finally` polyfill（MI PAD 4 旧浏览器兼容）。
- 真实桌面自动化：`qa-results/tablet-600-takeover.mjs` 等 600×960 通过；尚未完成真实 MI PAD 4 ADB 触屏验收（本机 adb 无设备）。

## 5. 个人数据与恢复
- 真实浏览器数据位于豆包内置浏览器 profile 的 Chromium 本地存储（Edge profile 亦存有项目数据）；已通过 LevelDB 日志解析导出 `ai_custom_characters`、`ds_layout_v14`、`myProfile`、邂逅卡与世界事件等真实键到 `D:\MAOMAO_BACKUP_1218\MAOMAO_PERSONAL_DATA_1218.json`。
- 个人数据备份加密包与工程备份位于 `D:\MAOMAO_BACKUP_1218\`，禁止上传到 GitHub。
- 换电脑恢复：从 GitHub 克隆仓库并切到 `codex/inspect-life-core-1218` → `npm ci` → `npm run build`；在设置 → 数据与备份导入个人数据 JSON；重新在设置中填写 API 配置（API Key 不随普通备份导出）。
- 手机独立访问：部署到 preview.mao520.com 后可脱离电脑通过移动网络访问；PWA 离线启动受 HTTPS 与 Service Worker 支持限制，局域网 HTTP 不具备完整安装/离线能力。

## 6. 已知问题与下一步
- 本次尚未更新 QA 线上版本；需要带 Cloudflare 凭据的环境执行 `qa-direct-release.mjs --qa-only` 完成部署并做手机实测。
- MI PAD 4 真实 ADB 设备未连接，本轮真机触屏验收仍待完成；600×960 浏览器模拟不能冒充真机。
- 邂逅页 600×960/960×600 横向内缩 12px 的窄边问题仍在收尾；部分旧静态隐藏入口和旧路由待清理（P2）。
- 云端账号/跨设备同步与 AI 模型调用依赖线上 Worker 与用户自配 API，不属于离线本地数据。
