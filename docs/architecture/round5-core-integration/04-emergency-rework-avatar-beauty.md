# 紧急返工交付记录：情侣空间原稿、默认头像纯灰、聊天美化独立入口

日期：2026-12-18
工作树：`D:\MAOMAO\worktrees\mao-public-1218`
分支：`codex/inspect-life-core-1218`
本地回滚分支：`codex/round5-checkpoint-526f02e7e`
基线（接手前）：`d81d5a3d135b4603ec64261f83a7a13c0e9bc8ef`

## 1. 情侣空间：最终增强原稿直接移植

- 最终原稿采用用户附件 `C:\Users\32770\Downloads\our-space-enhanced-preview-v2.html`（SHA-256 `92A04EA2B8A5CD2B81258B09B417A54C95617EE494283F813DE83E88DB4EA0AE`，698 行 / 37,892 字节）；本机没有单独的 `our-space-enhanced-preview-v2(1).html` 文件。
- 原稿逐字节归档：`docs/architecture/round5-core-integration/sources/our-space-enhanced-preview-v2.html`。
- `couple/couple.html` 只做 5 行接入增改：两张 Unsplash 占位改纯灰底；在原稿脚本前后加入 `phone_storage.js`、`chat-history-atomic.js`、`couple-adapter.js`。详细差异见 `docs/architecture/round5-core-integration/03-couple-final-original-port.md`。
- `couple/couple-adapter.js` 接通角色隔离的正式存储（`maoer_couple_profile_<roleId>`、`_bucket_`、`_moments_`、`_msgs_`、`_checkin_`、`_mood_`）、成长页共用 bucket、双人资料编辑、共同心愿、档案记录、双人请柬身份、聊天历史原子写入邀请、返回真实桌面，以及旧动物头像过滤 / 纯灰默认。
- 本项本地提交：`8ffa09ee9`（`feat(couple): port final OUR SPACE v2 original with role-scoped business adapter`）。
- 后续把请柬默认头像改为纯灰空白 `#dedede`（不再显示首字）并纳入头像批次提交 `e3a6a0335`。

## 2. 全项目默认头像：剥离内置动物头像，统一纯灰 `#dedede`

- 根因：`shared/js/phone/phone_storage.js` 内置 bunny / cat / cat-dark 三套 SVG 预设并被随机分配给用户、角色、群聊且持久化；多个页面另有首字 / 人物 SVG / Emoji 兜底。
- 处理：
  - 删除五个内置资源：`assets/avatar-bunny.svg`、`assets/avatar-cat.svg`、`assets/avatar-cat-dark.svg`、`assets/mao-bunny-192.png`、`assets/mao-bunny-512.png`；`sw.js` 移除预缓存，缓存版本升到 `phone-app-pwa-v322`。
  - `phone_storage.js`：删除三款预设与随机分配，`getDefaultAvatarPresets()` 返回空数组；新增 `isRetiredBuiltinAvatar()` 与启动迁移，清理 `myProfile`、`ai_custom_characters`、`phone_groups` 中的旧内置动物头像；保留自定义头像与所有其他字段。
  - 全项目页面（聊天旧页、V21 桥接与入口、通讯录、朋友圈、空间、论坛、钱包、咖啡馆、游戏、直播、小说读者、查手机、世界书 / 记忆、资料编辑、设置等）把默认头像兜底统一改为纯灰 `#dedede` 且不显示首字 / 人物 / Emoji / 旧动物。
  - `shared/js/chat-v21-bridge.js` 增加旧头像过滤，V21 首页 / R21 运行时加载 `phone_storage.js` 并迁移；修复通讯录头像元素为块级 `div`，确保真实可见；V21 已签收的静态视觉原稿未改动。
  - `games/games.html` 的搭档大头像占位同步改为 `#dedede`，不再被旧 CSS `#f1f1f0 !important` 覆盖。
- 本项本地提交：`e3a6a0335`（`fix(avatar): remove built-in animal defaults and use plain gray fallback`）。

## 3. 桌面「聊天美化」独立应用恢复

- `index.html` 桌面「聊天美化」入口由 `settings/settings.html?page=09&sub=chat-beauty` 恢复为独立应用 `beauty/beauty.html`；未回滚 `57205c23a` 的其他设置改动。
- `beauty/beauty.html` 的返回逻辑：编辑页内先回列表；否则同源 `/index.html` 来源有历史时 `history.back()`，直接打开时回到 `../index.html`。保存仍写入 `beauty_chat_global_v1` / `beauty_chat_<roleId>`。
- V21 聊天真实消费 `chat-v21-beauty.js`，新增验收确认自定义气泡背景、文字颜色、圆角在真实 V21 聊天页生效、刷新保持，且全局配置作用于其他角色；左/右返回均回到真实桌面。
- 本项本地提交：`4035f3aec`（`fix(beauty): restore standalone desktop chat beauty app and return flow`）。

## 4. 真实桌面验收（现有服务，不是新预览站）

- 地址：`http://127.0.0.1:43639/index.html`（现有 vite preview，读取工作树 `dist/`）。
- 运行：`node tests/round5-real-desktop-takeover.browser.mjs`（本机 Edge，390×844，独立持久配置，未拦截 / 未 mock 业务接口）。
- 结果：**16 passed / 0 failed，dialogs=[]**。
  - 01 首页真实桌面与最新构建（32 个桌面图标 / 3 页 / Service Worker 激活）。
  - 02 角色库真实界面新建角色并选用（`林夏`），桌面与 `phone_current_contact` 更新。
  - 03/04/05 设置系统终端 13 节点打开返回、字号 17 保存刷新恢复、返回桌面。
  - 05B 桌面「聊天美化」独立打开、保存 `#1c1c1e/#ffffff/圆角 20`、返回桌面。
  - 06 情侣空间最终原稿从桌面进入：双人资料 `小雨/林夏`、日期 `2025-12-18`、邀请写入 `chat_history_<roleId>`、请柬发送成功。
  - 07 新增共同心愿「一起去看海」写入角色 bucket，刷新后双人资料、366 DAYS 与心愿恢复。
  - 08 情侣空间返回真实桌面。
  - 09 从桌面进入 V21 聊天，确认情侣邀请真实出现在聊天流中，再返回桌面。
  - 10/11/12 小说工坊新建《雨夜书店》、正文保存、刷新恢复、四模块切换与返回桌面。
  - 13 聊天首页会话显示新角色与邀请；新角色默认头像为可见纯灰 `rgb(222, 222, 222)`、无图片、无文字。
  - 14 发送文字并持久化；真实 V21 气泡计算样式为背景 `rgb(28, 28, 30)`、文字 `rgb(255, 255, 255)`、圆角 `20px`，证明独立聊天美化配置生效；无 API Key 时显示如实提示，不伪造回复。
  - 15 刷新恢复消息与邀请，返回聊天首页并回到真实桌面。
- 验收截图与结果文件：`qa-results/doubao-takeover-1218/`（本地工作区未跟踪产物）。

## 5. 自动化测试记录

| 命令 | 结果 |
|---|---|
| `node --test tests/couple-role-binding.test.mjs tests/chat-regression-contract.test.mjs tests/chat-group.test.mjs` | 145/145 通过 |
| `node --test tests/r91-chat-ui-contract.test.mjs` | 29/30 通过；失败项为既有 `profile/profile.html` 缺少 `../diary/diary.html#favorites` 链接（基线 `d81d5a3` 已存在，本轮未改动该功能） |
| `EDGE_TEST=1 node tests/couple-original-v2-adapter.browser.mjs` | 18/18 通过 |
| `EDGE_TEST=1 node tests/couple-growth.browser.mjs` | 375 / 390 / 430 三宽通过 |
| `EDGE_TEST=1 node tests/default-avatar-gray.browser.mjs` | 11/11 通过（桌面无旧资源、旧动物迁移保留自定义、编辑资料纯灰无预设、V21 首页/聊天活动页/我的/通讯录、咖啡馆、游戏、直播、论坛） |
| `EDGE_TEST=1 node tests/beauty-standalone-v21.browser.mjs` | 7/7 通过 |
| `EDGE_TEST=1 node tests/settings-r3-entry-links.browser.mjs` | 10 项通过（桌面独立聊天美化入口与双路径返回桌面） |
| `MAO_CHANNEL=msedge node tests/round5-real-desktop-takeover.browser.mjs` | 16/16 通过（真实 `127.0.0.1:43639`） |

已知未解决但不属于本轮引入：`tests/beauty-theme-entries-browser.mjs` 仍在等待既有禁用隐藏控件 `#chatThemeAtmosphereOption` 可见时失败；该功能本轮未改动。

## 6. 边界与回滚

- 本批次只在本地工作树施工与本地提交；未推送 GitHub、未修改生产环境、未改动代理或系统网络设置。
- 未创建样机、独立演示页、第二套手机桌面或新预览站；全部验收直接走现有 `http://127.0.0.1:43639/index.html` 与项目 `dist`。
- 可回滚点：`codex/round5-checkpoint-526f02e7e`；或按提交逐项回退：`4035f3aec`（聊天美化）→ `e3a6a0335`（头像清理）→ `8ffa09ee9`（情侣原稿移植）。