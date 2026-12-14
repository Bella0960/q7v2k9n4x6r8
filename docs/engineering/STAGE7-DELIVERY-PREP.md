# 第七阶段 · 手机 QA 发布准备（preview.mao520.com）

> 本文件只做交付准备：可复用预览入口、构建身份核对方法、测试命令、发布前置条件、
> Android PWA 验收清单与回滚方案。**未部署、未推送、未触发 QA、未另建测试站。**

## 01 构建身份（每次发布前重新核对，不在此硬编码）

发布前必须让三处身份完全一致：

```powershell
git rev-parse HEAD                     # 源码
Get-Content dist/build-receipt.json    # 构建回执：release / git / gitShort
Get-Content dist/pwa-release.json      # 部署 release
```

要求：

- `build-receipt.json.git` == `git rev-parse HEAD`（完整 SHA）
- `pwa-release.json.release` == `build-receipt.json.release`（24 位）
- `dist/sw.js` 的 `CACHE_NAME` 形如 `phone-app-pwa-v320-<release>`，后缀与上面一致
- HTML 内 `?mao_rev=` 全部等于该 release

当前阶段六基线（仅供参考，提交后会变）：`7c6116d14…` / `d8eaeecb551e5cc8b1864961` / 634 文件。

重建纪律：`dist` **必须先删除**再 `vite build`，否则 stamp 会因 `BUILD_RELEASE` 已非占位符而报
`PWA release stamp requires a fresh build`。

## 02 可复用契约预览入口（本轮新增）

```powershell
npm run preview:contract              # 服务 dist，默认 4175
npm run preview:contract -- dist 4180 # 指定根目录与端口
```

行为（已实测）：

- `GET /settings/settings.html` → 200
- 带正确 `?mao_rev=<release>` 的 JS/CSS → 200，响应头 `x-mao-release: <release>`、`cache-control: public, max-age=31536000, immutable`
- 带错误 `mao_rev` → **409**（与生产 Worker 同语义，fail-closed）
- 账号入口页回 `no-cache, must-revalidate`

为什么不用 `vite preview`：它不注入 `x-mao-release`，SW 接管后 stamped 资源会全部 409。
这只是本地契约模拟，不模拟登录、不授权私有 API，不能替代生产 Worker 验收。

## 03 测试命令清单（只跑与本轮相关的）

```powershell
# PWA 版本边界与缓存（39 断言）
node --test tests/pwa-cross-version-upgrade.test.mjs tests/pwa-release-stamp.test.mjs tests/pwa-navigation-cache.test.mjs tests/sw-navigation-cache-lifecycle.test.mjs

# 角色作息纯策略（7）
node --test tests/character-schedule-policy.test.mjs

# 设置消费契约：06 正则 / 07 伴侣协议（3）
node --test tests/settings-v9-consumer-contract.test.mjs

# 浏览器：SW 真实接管、离线、跨版本升级
node visual-proof/_verify-pwa-runtime.mjs

# 浏览器：角色作息注入与保存
$env:BASE_URL='http://127.0.0.1:<dev端口>'; node visual-proof/_verify-v9-role-schedule.mjs

# 角色作息 UI 留档截图
$env:BASE_URL='http://127.0.0.1:<dev端口>'; node visual-proof/_capture-role-schedule-ui.mjs

# 正式构建性能（必须 production build，dev 下会被 Vite HMR 误报）
$env:BASE_URL='http://127.0.0.1:<preview端口>'; node visual-proof/_verify-inc16-perf.mjs
```

## 04 发布到 preview.mao520.com 的前置条件

| 项 | 要求 | 现状 |
| --- | --- | --- |
| 源码 | 分支与 SHA 明确，工作区无未提交业务改动 | 满足（仅证据/文档提交） |
| 构建 | 由该 SHA 清空重建，receipt 与 SHA 一致 | 发布时重建 |
| Worker | `worker.js` 读取 `ASSETS /pwa-release.json`，版本资源注入 `x-mao-release`，不匹配返 409 | 仓库内已实现，未部署 |
| Service Worker | `sw.js` 的 `BUILD_RELEASE`、`CACHE_NAME` 由构建写入；更新走 `skipWaiting + clients.claim` | 已实现并验收 |
| 账号隔离 | QA 使用隔离账号，不与正式数据混用 | 待执行方提供 |
| 数据隔离 | QA 数据库/存储独立；不带入真实用户数据 | 待执行方确认 |
| 回滚 | 保留上一版 `dist` 与 Worker 版本，可在分钟级切回 | 需在部署时落实 |
| 测试站唯一 | 只用 `preview.mao520.com`，不另建站 | 遵守 |

发布脚本（仓库已有，**未执行**）：

```powershell
node scripts/qa-direct-release.mjs           # 检查
node scripts/qa-direct-release.mjs --qa-only # 只更新 QA Worker
node scripts/qa-direct-release.mjs --deploy  # 部署（需所有者授权）
```

## 05 Android PWA 真机验收清单

安装与更新：

1. Chrome 首次打开 QA 站 → 安装到桌面 → 独立窗口启动，无地址栏。
2. 首访后刷新一次 → SW 处于 controlled；`chrome://serviceworker-internals` 可见 scope 正确。
3. 关闭再开（杀进程）→ 仍可进入，不白屏。

离线与失败：

4. 飞行模式打开已安装应用 → 登录页可打开；未确认登录态时显示"连接暂时中断"，不泄露私有数据。
5. 恢复网络 → 自动恢复，不需要清缓存。

跨页与资源：

6. 桌面 → 设置 → 聊天 → 邀约 → 日记 → 记忆空间 → 返回，逐页无 409、无空白、无样式丢失。
7. 弱网（DevTools Slow 3G）首屏可交互时间可接受，图片懒加载不阻塞。

账号与数据：

8. 登录、退出、切换账号后数据不串；退出后不残留他人会话内容。
9. 修改设置 → 杀进程重开 → 设置仍在；换账号后不串设置。

升级：

10. 保留旧版本安装 → 发布新 release → 打开应用触发更新 → 新版本生效，旧缓存被清理，无 409。

记录：每项标注机型、Android 版本、Chrome 版本、网络、结果；失败项附截图与 `chrome://net-export` 或控制台日志。

## 06 回滚方案

1. **静态资源回滚**：把 QA 站的 `ASSETS` 切回上一版 `dist`（含旧 `pwa-release.json`），Worker 同步回旧版本；旧 HTML 引用的 `mao_rev` 与旧 release 一致，不会触发 409。
2. **Worker 回滚**：使用上一版 Worker 脚本版本号回退；不涉及数据库迁移（本轮无 schema 变更）。
3. **SW 回滚**：旧 release 的 `sw.js` 会让已升级客户端在下次导航时拉取并接管；因为 `skipWaiting`，切换窗口期可能出现一次混合版本，需在低峰执行。
4. **数据**：本轮发布不含数据库变更；如后续含迁移，必须先备份 D1 并验证向下兼容。
5. **验证**：回滚后重跑第 05 节第 1–7 项。

## 07 发布申请（待所有者授权，未提交）

> 申请将 `integration/mao-inc16-w1` 当前 HEAD 构建发布到唯一 QA 站 `preview.mao520.com`。
> 发布内容：设置 V9 工具页深色适配、角色可联系时段接线（未签收 UI 仅随包，等待视觉裁定）、
> PWA 版本边界证据与性能证据。不含后端新增接口、不含未签收视觉改版。
> 发布前将提供：最终 SHA、release、634/最新文件数、PWA 验收 PASS 报告、Android 真机验收记录。
> 请确认：是否授权本次 QA 发布、使用哪个隔离 QA 账号、回滚窗口时间。

## 08 仍未验证 / 阻断

- 真实生产 Worker 下的 409 行为（本地只验证了契约模拟）
- Android / Windows 真机安装态、离线、升级
- 真实账号下的主动联系投递
- 邮箱改绑、上下文共享后端（方案待批，`worker/` 未改）
- 字体颜色、状态栏、群记忆、小说工坊、深色定稿（等设计原件）

90 分只是体验门槛，不代表设置或整机功能完工。