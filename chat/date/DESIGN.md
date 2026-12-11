# date 应用 · 设计规范（V19 线下场景）

`chat/date/` 是线下模式的两个页面：短线下（赴约路上）与长线下/面对面场景。
本批把两个页面都换成了已批准的 V19 场景结构，不再保留旧小手机视觉。

## 1. 入口与路由

| 页面 | 路径 | 说明 |
|---|---|---|
| 短线下 · 赴约 | `chat/date/journey.html` | 选地点 → 路线与行程日志 → 到达后跳转 |
| 面对面场景 | `chat/date/date.html` | 叙事 / 对白 / 我的动作用户输入，长场景同页 |

短线下与长线下**共用** `date.html` 的场景渲染与存储，两条路径分别验证，记录不互相串。

## 2. 外壳接入状态（已启用）

- 两页均为 `<html data-shell="1">`，引入 `tokens.sys.css`、`layers.css`、`shell.css`、`shell.js?v=arch003-1`。
- 单一滚动容器：`date.html` 为 `main#story.sys-scroll`，`journey.html` 为 `main.journey-main.sys-scroll`；`body` 固定不滚动。
- 键盘与视口：`MAOAppShell` 用 `visualViewport` 同步 `--sys-shell-vh` 与 `--sys-keyboard-inset`。
- 设置浮层注册进外壳弹层栈：Escape 只关栈顶，关闭后焦点回到 `[ MENU ]`。

## 3. 场景结构（对齐 V19 原稿命名）

| 原稿类名 | 本实现 | 说明 |
|---|---|---|
| `#p-offline .scene-bg` | `.scene-bg` | 冷灰径向渐变，可与用户自定义背景图叠加 |
| `.scene-header` | `.scene-header` | `[ BACK ]` / `OFFLINE` / `[ MENU ]`，文字入口，无箭头 |
| `.top-avatar-wrap` | `.scene-avatar.top-avatar-wrap` | 26px 方形灰阶头像 |
| `.scene-meta` | `#byMeta` | 地点/场景名 |
| `.scene-scroll` | `main#story.scene-scroll` | 唯一滚动区 |
| `.narration-wrap` / `.narration` | 同名 | 叙事段落，衬线正文 |
| `.dialogue` | `.scene-dialogue.dialogue` | 角色对白，左侧 1px 细线 + 说话人 mono 标签 |
| `.action-group` | `.scene-action.action-group` | 我方动作，上下细线夹住的区块，标签 `YOU` |
| `.scene-composer` | `form.scene-composer` | 底部输入，下划线输入框 |
| `.reply-options` | `#replySuggestionsPanel` | 回复候选，编号列表 |
| 设置面板 | `.writing-pop` | 中置半透明浮层，85% / 350px 上限，非底部抽屉 |

## 4. 视觉令牌

- 与 chat 共享 `--sys-*`：纸面 `#fbfbfb`、墨 `#333`、细线 `#dedede`、等宽 `Courier New 9–10px`、衬线 `Songti`。
- 用户可调变量必须继续生效：`--story-font-size/line-height/letter-spacing/text-align/text-color/user-color/text-indent/paragraph-gap`、`--profile-card-*`（底色/边框/圆角/头像尺寸/毛玻璃）。
- 输入框与选择控件聚焦：极细中性灰下划线，禁止彩色矩形与 `box-shadow` 焦点环。

## 5. 状态与能力

- 叙事 / 对白判定：段落以 `“ " 「 『` 开头即视为对白，标签取当前角色名。
- 我的输入统一进入 `.action-group`，不塞回普通聊天气泡。
- 雪效：`shared/js/archive-v19-text-snow.js`，沿用既有开关，`visibilitychange` 时暂停。
- 历史与设置沿用 date 既有存储键，未新建第二套存储。

## 6. 已知遗留

1. `#byMeta` 仍只显示场景名（`面对面` 兜底），V19 原稿的「地点 / 天气」双信息缺少天气数据源，未造数据。
2. 原稿 `archive-preview-v19.html`（SHA-256 `2bd3aeb8…2ab8a`）不在本仓库内，像素级对照以 `docs/engineering/EXECUTION_LOG.md` 的引用记录与 chat 详情页已运行的 V19 层为据。
3. `journey.html` 的行程计时仍是既有实现，本批只改视觉与外壳，不改行程算法。
