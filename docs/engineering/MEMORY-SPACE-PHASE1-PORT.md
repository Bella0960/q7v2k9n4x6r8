# Memory Space 第一阶段视觉移植记录

- 分支：`codex/mao-diary-memory-phase1-1217`
- 基线：`origin/main@d6e8ce64acbfb6e61150e2f1cbf64f52d135e3cd`
- 实现提交：`089924deda051777700f23199b0dfb10e0cc07c3`
- 原稿：`C:\Users\32770\Downloads\mao-memory-original-plus-v5.html`
- 原稿 SHA-256：`4766f0d9d3465b74197ec034b5efb4a0190e9799b6737a0b874b838c17ecc1e9`

## 本阶段实际完成

1. 独立放置于 `memory-space/memory-original-plus-v5.html`，未与 Diary 合并，也未覆盖 `worldbook/memory/memory.html` 正式记忆业务页。
2. 保留原稿双头像、`ARCHIVE` 标题、日期/地点记忆列表、折叠内容、心情操作、隐藏 `INDEX` 检索/记忆库、`EDIT` Studio、记录菜单和确认弹层。
3. 新增最小宿主适配：
   - `memory-space/css/memory-space-maomao-adapt.css`
   - `memory-space/js/memory-space-maomao-adapt.js`
4. 桌面「记忆」入口在本候选分支指向独立 Memory Space 视觉稿；旧版世界书/记忆页面、存储和测试保留。
5. 增加浏览器验收：`tests/memory-space-v5-phase1.browser.mjs`。

## 适配内容

- 360、375、390、393、412、430、600、768px 视口检查。
- 手机宽度铺满并补齐底部安全区；600px 以上保留原稿居中单列手机档案比例，不做横向拉伸。
- 记忆列表和 Studio 正文独立滚动，弹层限制在视口高度内。
- 输入聚焦时把当前控件滚动到可见区域。
- 无浏览历史时，顶部 `BACK` 返回 MAOMAO 桌面；索引面板打开时，`BACK` 先关闭索引。

## 已执行验证

```powershell
$env:PHASE1_BASE_URL='http://127.0.0.1:4412'
node tests/memory-space-v5-phase1.browser.mjs
```

结果：

```text
Memory phase1 responsive/interaction passed: 360, 375, 390, 393, 412, 430, 600, 768
```

412×915 与 768×1024 临时截图目检确认：双头像、标题、列表、隐藏索引、记录菜单、Studio 与平板居中比例保持原稿结构。临时截图未提交到仓库。

## 原稿口径待确认

任务描述提到“头像右侧文字与头像同一水平基线”，但 `original-plus-v5` 原稿实际结构是两个头像下方分别显示 `01 / AKI`、`02 / AMBER`；记忆条目内部则是左侧日期、右侧地点，并使用 `align-items: baseline`。本轮按“原稿是唯一视觉依据”执行，没有自行新增头像右侧文字或重排头像结构。若另有包含“头像右侧文字”的修订稿，需要补充该文件后再做对应像素核对。

## 明确未完成（第二阶段）

- 未接入 `worldbook/memory`、聊天角色记忆、长期记忆 API、AI 总结/合并、角色库或云端存储。
- 原稿仅使用 `mao-memory-original-additions-v3` 演示键和内置示例记录；不能视为正式记忆数据已打通。
- 未执行 Android 真机、真实软键盘、安全区、触摸手势和 PWA 安装验收。
