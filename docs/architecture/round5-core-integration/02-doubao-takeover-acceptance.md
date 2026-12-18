# MAOMAO 豆包接管：真实本地项目验收记录

接手日期：2026-12-18（Asia/Shanghai）
唯一施工项目：`D:/MAOMAO/worktrees/mao-public-1218`
分支：`codex/inspect-life-core-1218`
开工时 HEAD：`d81d5a3d135b4603ec64261f83a7a13c0e9bc8ef`（产品与测试 HEAD）
本地回滚分支：`codex/round5-checkpoint-526f02e7e`（保留 `59f5b5aef`、`526f02e7e`，本轮未改动）
本轮只做本地保存：未推送 GitHub、未修改生产、未新建预览站、未删除任何用户数据。

## 一、本地服务与构建核对

- 监听进程：PID 30160，命令为 `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 43639 --strictPort`，直接读取本工作树的 `dist/`。
- 接手时发现的问题：服务返回的首页构建戳仍是旧版本 `git=1f8d533`、`release=6dc4a28af0dd751b71dd2cd0`（构建时间 2026-12-18T02:20:42Z），落后于工作区 HEAD `d81d5a3`。`1f8d533..d81d5a3` 之间只改了测试与文档，运行时代码相同，但页面构建戳不指向当前 HEAD。
- 处理：在本工作树执行 `npm run build`（含 postbuild 与 PWA 盖章），未重启或替换现有服务，未另建端口或预览站。
- 构建后：`dist/build-receipt.json` 为 `git=d81d5a3d135b4603ec64261f83a7a13c0e9bc8ef`、`release=b8c63a3ef94283b2f2d723bc`、`built=2026-12-18T02:33:33.067Z`。再次请求 `http://127.0.0.1:43639/index.html`，页面内 `window.__MAOMAO_BUILD_INFO__` 已是 `d81d5a3` / `b8c63a3ef94283b2f2d723bc`，说明现有服务实际读取的是当前工作区的最新 `dist/`。
- 用户访问地址（未变）：`http://127.0.0.1:43639/index.html`

## 二、验收方式

- 浏览器：本机 Microsoft Edge（Playwright `channel: 'msedge'`，持久化配置，390×844、移动端与触控模拟、允许 Service Worker），隔离配置目录全新创建，不读取也不修改用户自己浏览器里的本地数据。
- 方式：从真实桌面点击图标进入每个正式应用；不做路由拦截、不 mock 接口、不搭建任何样机页。测试用的角色、双人资料、作品、聊天文字均通过页面上的真实控件录入。
- 脚本：`tests/round5-real-desktop-takeover.browser.mjs`（可重复执行；输出 `qa-results/doubao-takeover-1218/acceptance-result.json` 与 `shots/` 截图，`qa-results/` 保持未跟踪）。
- 结果：15 项全部通过，0 失败，0 个脚本弹窗；除本地预览缺少 Worker 导致的 `/api/accounts/*` 404 外，无其它失败请求与运行时报错。

## 三、逐项结果

| # | 验收项 | 结果 | 关键证据 |
|---|---|---|---|
| 01 | 首页：本地服务真实桌面与最新构建 | 通过 | 标题 `MAo`；32 个应用图标、3 页桌面；SW 状态 `activated`；`__MAOMAO_BUILD_INFO__.gitShort=d81d5a3`、`release=b8c63a3ef94283b2f2d723bc` |
| 02 | 角色库：通过真实界面新建角色并选用 | 通过 | 角色库「添加」→ 填写姓名/人设/语气/外貌 → 保存 → 返回列表点「使用」→ 自动回到桌面；`ai_custom_characters` 有该角色，`phone_current_contact` 指向该角色 ID |
| 03 | 设置：从桌面进入 SYSTEM TERMINAL，13 个节点逐一打开返回 | 通过 | `.lp-title` 文本 `SYSTEM TERMINAL`、`href=../index.html`；01–13 全部打开并返回，最后回到节点列表 |
| 04 | 设置：修改字号并保存，刷新后仍恢复 | 通过 | 05 外观与显示：字号 15→17，保存后 `appearance_settings.fontSize="17"`、`font_size_global="17"`；刷新后重新进入 05，字号输入框恢复为 17 |
| 05 | 设置：点击 SYSTEM TERMINAL 返回真实桌面 | 通过 | 回到 `/index.html`，桌面图标可见 |
| 06 | 情侣空间：从桌面进入，绑定角色、保存双人资料与邀请 | 通过 | 保存后 `maoer_couple_profile_<roleId>` 为 nameA=小雨、nameB=林夏、startDate=2025-12-18、partnerId=角色 ID；同时向 `chat_history_<roleId>` 写入 1 条「邀请你绑定我们的情侣空间」；页面主视觉与 `[ OPEN CHAT ]` 同步出现 |
| 07 | 情侣空间：打卡与共同心愿写入，刷新后恢复 | 通过 | 打卡写入 `maoer_couple_checkin_<roleId>`（1 条）；共同心愿「一起去看海」写入 `maoer_couple_bucket_<roleId>`；刷新后名字、纪念日（— SINCE 2025.12.18 —）、心愿抽屉内容均恢复 |
| 08 | 应用跳转：情侣空间 `[ OPEN CHAT ]` 跳到绑定角色聊天 | 通过 | 跳到 `/chat/v21/r21.html?id=<roleId>`，聊天标题为林夏，聊天流中可见 06 写入的情侣空间邀请 |
| 09 | 聊天：返回首页并点击 RETURN TO DESKTOP 回到真实桌面 | 通过 | 聊天页 `[ BACK ]` 回到 `/chat/v21/home.html`，再点返回桌面按钮回到 `/index.html` |
| 10 | 小说工坊：从桌面进入，新建作品并写入正文 | 通过 | `+ NEW` 新建《雨夜书店》，正文写入编辑器并点保存，弹窗标题「保存完成」；`maomao_novel_author_v1` 中已存在该作品与正文 |
| 11 | 小说工坊：刷新后作品与正文恢复，四模块可切换 | 通过 | 刷新后书架仍显示《雨夜书店》；LIBRARY / STUDIO / READERS / AUTHOR 四模块均可切换；再次打开作品，正文完整恢复 |
| 12 | 小说工坊：点击 BACK TO DESKTOP 返回真实桌面 | 通过 | 从 LIBRARY 页返回 `/index.html` |
| 13 | 聊天：从真实桌面底部图标进入聊天首页，看到角色会话 | 通过 | 进入 `/chat/v21/home.html`，会话列表出现角色林夏及最新消息预览 |
| 14 | 聊天：点开角色会话，历史与邀请可见，发送文字并写入本地记录 | 通过 | 进入 `/chat/v21/r21.html?chat=<roleId>`；流中先显示情侣空间邀请；发送「今晚书店几点关门？」后 `chat_history_<roleId>` 变为 2 条且输入文字已落盘。该隔离配置未填写 API Key，页面如实提示「还没有配置可用的 API Key。你的消息已经保存，配置后可继续生成回复。」 |
| 15 | 聊天：刷新会话恢复消息，返回首页并回到真实桌面 | 通过 | 刷新后标题仍为林夏，邀请与刚发送的文字都在；`[ BACK ]` 到首页，再点返回桌面回到 `/index.html` |

## 四、未验证与边界（如实说明）

- 本地 `vite preview` 只有静态文件，没有 Worker/API 后端：设置 01 账户安全、02 AI 与连接会请求 `/api/accounts/me`、`/api/accounts/security` 并得到 404，页面按原有降级样式显示 `UNAVAILABLE` / `暂不可用` / `NOT LOADED`，不影响进入与返回，但真实账号登录、设备会话未验证。
- 真实 AI 回复未验证：隔离测试配置未填写 API Key；已验证的是「发送文字会写入正式聊天记录并在刷新后恢复」，以及未配置时页面不伪造回复。真实模型的人设、世界书、记忆与生成质量需在用户自己的浏览器配置 Key 或授权环境后再验。
- `roleId` 等数据写入的是隔离测试配置，不代表用户浏览器里的原有本地数据；用户用自己的浏览器打开同一地址时使用该浏览器原有数据。若浏览器里仍是旧页面，普通刷新即可（Service Worker 对页面导航为网络优先）；必要时 Ctrl+F5。
- 实体手机键盘、安全区像素、安装态 PWA、全部设置后台服务仍未验证（与 `01-local-acceptance.md` 一致）。V35 双端事务仍未接通。
- 本次没有修改产品运行时代码；`dist/` 为重新构建产物（已被 git 忽略）。

## 五、回滚

- 本轮提交只含本报告、执行日志与新验收脚本，不改变运行时代码。回滚可直接对本次本地提交执行 `git revert <本次提交>`；如需回到接手时代码基线，使用本地分支 `codex/round5-checkpoint-526f02e7e`（或提交 `526f02e7e`）。
- 重新构建前的旧 `dist/` 可随时用 `npm run build` 重建；未删除任何用户数据与旧分支。