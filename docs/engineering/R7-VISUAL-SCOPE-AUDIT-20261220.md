# MAOMAO｜R7 视觉范围与防回归审核（2026-12-20）

- 候选分支：`integration/qa-mobile-candidate-1218`
- R7 起始 HEAD：`4f30f500c0905107a90c9897f4f13e5641af0007`
- R7 产品提交：`d7c1787268139110d282c4d945ce8f5f734565eb`（主改动）、`08a4d7ba909eeb989b3eba83e38b6bdc730a6b41`（保留旧 profile 字段/签名的兼容修复）
- R7 测试提交：`18fc932c1b3a3e365e205fc303d2fa1ed8e58725`、`d19ba00ba4853a03b56bc3a0ff293fbe7a63f3d8`、`707d445ddbe4f760170a8ce6b33e45c13a223db1`（最终候选 HEAD）
- 文档提交：本审核所在 docs-only 提交（仅 4 份 R7 文档，不改变产品候选与 QA 回执）
- 审核范围：R7 授权 P0-01～P0-05 及核查矩阵；所有受保护页面/公共组件。

## 1. 实际修改文件与授权映射

| 文件 | 改动摘要 | 授权依据 | 是否影响其他应用视觉 |
|---|---|---|---|
| `shared/js/chat-v21-p0.js` | 群设置群头像由 `span` 改为块级 `div`；新增 `v21GroupQrPayload/buildGroupQrSvg/v21R4GroupQr` 原稿 QR 对话框逻辑（懒创建、复用、焦点回归、backdrop 关闭） | P0-01、P0-02 | 否；仅群设置 DOM 与 QR 局部 |
| `chat/v21/r21.html` | 加载 `qrcode-generator.js`；新增 `#p-groupSettings .group-profile>button>.photo{display:block}`；新增 `#mao-group-qr-preview` 作用域原稿 CSS；`saveEditRecord` 写目标面具 persona/about 并 `MaskSystem.applyMask(target.id)`；保存当前激活面具时保留目标中未编辑的旧额外 profile 字段，切换其他面具不继承（`08a4d7ba`） | P0-01、P0-02、P0-03 | 否；所有 CSS 均带 `#p-groupSettings` 或 `#mao-group-qr-preview` 作用域 |
| `shared/js/mask.js` | 兼容扩展身份字段与 `getActiveIdentity/applyMask/syncActiveFromProfile/ensureDefault/removeMask`；规范字段显式空串不回退旧别名；不写死新 UI | P0-03、P0-04、P0-05 | 否；纯数据/运行时逻辑 |
| `profile/edit-profile.html` | 保存本人资料时同步 `about/persona`、`sign/signature/signatureText/bio`；显式空签名/设定同步清空，记录缺失 `sign` 字段时保留旧签名（`08a4d7ba`）；调用 `MaskSystem.syncActiveFromProfile`；不新增可见组件 | P0-03、P0-04 | 否；沿用既有表单和保存按钮 |
| `shared/js/chat-v21-bridge.js` | `saveSignature` / `saveProfile` 写 `myProfile` 后同步激活面具；补 `signatureText` | P0-03、P0-04 | 否；无 UI 结构/CSS 改动 |
| `shared/js/chat-v21-chat-runtime.js` | `profile(group)` 读取有效面具身份；`runGeneration` 固定身份快照；`buildSystemPrompt` 注入当前用户身份/本人设定（非空才注入）与群昵称；用户消息记录 `userName/userMaskId` 快照并显示；外发白名单/规范化同步 | P0-05 | 否；只影响生成上下文与消息元数据，不改聊天视觉 DOM/CSS |
| `chat/date/date.html` | 加载 `mask.js`；赴约提示词“关于用户/【对面这个人】”与 `savedUserName` 读有效面具身份；补充年龄/爱好/喜欢/讨厌/本人设定/签名；空值不注入旧内容 | P0-05 | 否；不改赴约视觉/交互布局 |
| `shared/js/chat-notifier.js` | `ensureScheduledSources` 按需加载 `mask.js`；`buildScheduledSource` 读有效面具身份并传 `userPersona` | P0-05 | 否；无 UI/CSS 改动 |
| `shared/js/phone/chat-scheduled-role-context.js` | 定时主动消息上下文可选注入 `[当前用户身份 / 本人设定]`，非空才加并声明不得覆盖角色设定 | P0-05 | 否；只影响提示词拼接 |
| `sw.js` | APP_SHELL 增加 `shared/js/phone/qrcode-generator.js?v=r7qr1`，保障 PWA 离线可用 | P0-02 配套 | 否；无视觉改动 |
| `tests/r7-*.browser.test.mjs`、`tests/r7-scheduled-persona-source.test.mjs` | 新增 4 个浏览器专项 + 1 个 Node 源码/构建单测；后续仅对测试做导航等待/遮罩可见性等待加固（`d19ba00b`、`707d445d`） | 验收测试 | 否；测试不进入产品页面 |

`git diff --check` 通过，无空白错误；无整文件格式化、无批量替换公共 CSS、无删除/覆盖历史数据文件。

## 2. 受保护页面与冻结功能核对

| 受保护项 | 核对结果 | 说明 |
|---|---|---|
| 普通单聊页面视觉与输入区 | 未改 | 未修改 `#p-chat` 视觉 CSS、输入区 DOM、发送按钮样式；runtime 仅修身份上下文与消息元数据 |
| 单聊头像 / 心声入口 | 未改 | 本轮未触碰 `showInnerVoice`、头像事件、心声生成/解析 |
| 群聊设置顶部封面、GROUP SETTINGS 标题、BACK、群名、MEMBERS、成员头像与编号、下方群设置折叠 | 仅修授权重叠与入口 | 仅替换群头像标签为原稿块级 `div` 并限制作用域；其他结构、字体、留白未改；QR 使用原稿 dialog 样式，不替代群设置页 |
| 群聊设置 04/通知/归档/群聊玩法等 | 未改代码 | 本轮浏览器点击抽查确认既有入口仍工作；不新增/删除按钮 |
| 通讯录 / 朋友圈 | 未改 | R6 冻结成果保留；未触碰朋友圈图片/评论/角色生成/通讯录拼音逻辑 |
| 语音 / 视频通话及最小化组件 | 未改 | 未改 `call-*` 文件 |
| 小手机桌面及壁纸 | 未改 | 未改 `index.html` / 桌面背景逻辑 |
| 情侣空间 / 日记 / 记忆空间 / 小说工坊 / 全局设置 / 查手机 | 视觉未改 | 仅做只读核查；P1 缺口只入矩阵，无代码修改 |
| API 预设重命名 / 模型选择页内折叠 / 自动翻译 / 顶部角色名称菜单 / 赴约顶部视觉 / 聊天 V19 定稿 | 未改 | 未触碰相关文件与样式 |
| 赴约顶部视觉、背景交互、侧栏手势 | 未改 | 仅 `date.html` 提示词与身份读取；未改背景点击/侧滑/布局 |
| 账号 / 角色 / 聊天记录 / 记忆 / 世界书 / 钱包数据 | 未删除/未覆盖 | `mask.js` 未清空历史；读取有效身份为只读（测试校验存储快照不变）；AI 用户消息采用追加而非改写旧消息 |

**结论**：`git diff --name-only 4f30f500..707d445d` 仅包含上表 10 个产品/配置文件和 5 个 R7 测试文件（共 15 文件，+1216/-47；产品逻辑最后修改在 `08a4d7ba`，其后 `d19ba00b`、`707d445d` 仅测试）；未发现任何未经授权的其他页面 CSS/DOM/事件改动。

## 3. 作用域隔离核对

1. **CSS 作用域**：新增 CSS 仅在 `chat/v21/r21.html` 内：
   - `#p-groupSettings .group-profile>button>.photo{display:block}`
   - `<style id="r7-group-qr-original">` 所有规则均以 `#mao-group-qr-preview` 开头，变量定义挂在 `#mao-group-qr-preview`，未写入 `:root`、`body`、全局 `.phone/.drawer/.panel` 等；不影响其他应用或聊天全局主题变量。
2. **JS 作用域**：`v21GroupQrPayload/buildGroupQrSvg/v21R4GroupQr` 挂在 `window` 仅群设置调用；QR dialog 仅在 `#mao-group-qr-preview` 内懒创建，关闭/重开复用不追加重复节点；不绑定全局背景点击、不修改普通聊天头像/背景事件。
3. **落雪/性能**：本轮未改赴约落雪；新增 `mask.js` 预加载仅定义对象和读取方法，不写监听器、不跑定时器；notifier 的 `mask.js` 懒加载仅在定时消息源需要时进行。
4. **持久化隔离**：面具/本人生成读取 `MaskSystem` 既有 `user_masks/active_mask_id/myProfile`；账号作用域沿用 `mao-account-scope`，未新增平行数据库；测试种子均为临时浏览器隔离存储，不进入正式用户数据。

## 4. 本地专项与回归证据（Chromium 156 / Node 22）

环境：最终复跑使用 Playwright Chromium 156（`PLAYWRIGHT_BROWSERS_PATH=/home/user/.cache/ms-playwright`，取消 `CHROMIUM_PATH`/`MAOMAO_CHROMIUM_PATH` 覆盖），早期本地运行使用 `/opt/browser/chrome` v146；Node v22.23.4。最终候选 `707d445d` 重新执行 `npm run build` 成功（日志 `/tmp/r7-build-707d.log`）：本地 receipt `{"release":"515f8dc69bfc92a1eadf8be2","git":"707d445ddbe4f760170a8ce6b33e45c13a223db1","built":"2026-12-19T23:39:14.918Z"}`。本地 release 与 CI QA 线上 release `5727983e2a3768405d8c6d0d` 不同，仅记录事实，不作为 QA 回执。

| 测试 | 覆盖点 | 结果 |
|---|---|---|
| `tests/r7-group-settings-qr.browser.test.mjs` | 群设置 390/360/412/430/768 无重叠；`.group-profile/.group-name/.group-meta` 唯一；重复进入无重复节点；改名/增员同步；QR 原稿 dialog、不同群路径不同、群资料更新同步、关闭焦点回入口、无 pageerror | PASS |
| `tests/r7-masks-profile.browser.test.mjs` | 多面具字段隔离；`applyMask` 完整写身份并清旧字段；无效 ID 不改；edit-profile about/sign 同步；清空不复活旧别名；mask 页切换刷新保持；EDIT RECORD SWITCH MASK 草稿/Save 生效/无旧字段残留；旧默认面具迁移 | PASS |
| `tests/r7-ai-context.browser.test.mjs` | 单聊甲/乙提示词只含当前面具本人设定与角色设定；清空后不注入；在途切乙迟到响应写回原会话、消息保留甲 userName/userMaskId、active 仍乙、不写群聊、不重发请求；群聊含当前面具+群昵称覆盖；改群昵称后旧消息不变新请求更新；群/单聊历史不串；无 API key | PASS |
| `tests/r7-date-identity.browser.test.mjs` | 赴约提示词含当前面具本人设定/称呼/爱好/角色人设/世界书；切乙不含甲；清空不注入旧设定；在途切换不重发、不改 active、不串数据 | PASS |
| `tests/r7-scheduled-persona-source.test.mjs` | 定时主动消息上下文非空才注入本人设定并保留角色档案隔离；读取有效面具不写存储；`notifier` 加载 `mask.js` 并传 `userPersona` | PASS（3/3） |
| `tests/chat-scheduled-persona-source.test.mjs` | 既有定时角色上下文/世界书/记忆隔离回归 | PASS（5/5） |

已核查发现的测试修正（均只改测试，不改产品逻辑）：
- `tests/r7-ai-context.browser.test.mjs` 的在途等待条件改为等待“INFLIGHT_ALPHA_MSG 之后的新 assistant 消息”，避免旧会话已有同文案消息导致提前通过；最终断言消息总数为 4 且最后一条为 assistant。
- `tests/r7-masks-profile.browser.test.mjs`：`node:test` 包裹、导航等待改为 `waitForFunction(location.pathname.endsWith('/profile/profile.html'))`（`d19ba00b`）；点击 SWITCH MASK 后等待 `#overlay.active [onclick*="saveRecordMask"]` 首个元素 `state:'visible'` 再读 `innerText`（`707d445d`）。根因是 `.overlay` 初始 `visibility:hidden` 带 `transition: visibility .35s`，Chromium 对隐藏元素 `innerText` 返回空串，CI 时序下读取早于可见导致误判，并非产品丢面具。

## 5. 全项目真实性核查（只读）记录

- 浏览器抽查脚本为临时文件（未入库），对 32 个桌面应用入口及相关子页做“入口加载 + 可见文本 + 内联 alert/空 onclick + pageerror”检查，重点入口再做交互实测。
- 查实缺口 11 项（R7-GAP-01～11）已完整列入 `docs/engineering/R7-FUNCTION-GAP-MATRIX-20261220.md`；所有未授权项均未修改代码。
- 误报排除项（群记忆、聊天首页扫一扫/添加好友、settings 子页、收藏、主题商城预览、钱包送礼、陪伴模拟、查手机文字预览、赴约默认场景）已在矩阵第 3 节逐项记录依据。

## 6. 最终门禁/QA 结果

见 `docs/engineering/R7-FINAL-REPORT-20261220.md` 第 9 节与 `R7-TAKEOVER-20261220.md` 第 2 节。最终状态：产品/测试候选 `707d445ddbe4f760170a8ce6b33e45c13a223db1` 已推送；唯一 QA run `50554806432` success，51 项门禁全部通过；线上 `qa-build-receipt.json` 回读 `sourceCommit=707d445ddbe4f760170a8ce6b33e45c13a223db1`，`build-receipt.json` release `5727983e2a3768405d8c6d0d`，SW `phone-app-pwa-v322-5727983e2a3768405d8c6d0d`。真机验收仍待用户，不宣称 95 正式完成线已签收。