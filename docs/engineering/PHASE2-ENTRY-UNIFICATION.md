# Diary / Memory / Tutorial 入口收口记录

日期：2026-12-17  
分支：`codex/mao-diary-memory-phase1-1217`

## 1. 当前用户入口

| 入口类型 | Diary | Memory Space | Tutorial |
| --- | --- | --- | --- |
| 桌面磁贴 | `diary/diary-v19-hidden-functions-v4.html` | `memory-space/memory-original-plus-v5.html` | `tutorial/tutorial-v19-guide-v4.html` |
| PWA 快捷方式 | `manifest.json` 的“日记”已指向 V19 | 原清单无 Memory 快捷方式，未新增 | 原清单无 Tutorial 快捷方式，未新增 |
| Service Worker | `phone-app-pwa-v207` 预缓存 V19 HTML/CSS/JS | 预缓存 V5 HTML/CSS/JS | 预缓存 V4 HTML/CSS/JS |
| 旧教程内应用目录 | `tutorial/tutorial.js` 日记深链已改 V19 | 记忆深链已改独立 Memory V5 | 教程自身深链已改 V4 |

桌面真实点击由既有 `index.html` 捕获阶段导航统一处理，没有新增第二套路由。`desktop/widgets.html` 只保存桌面组件/应用 ID 布局，不保存 HTML 地址；实际磁贴地址仍以 `index.html` 为准。

## 2. 旧文件处理原则

以下旧文件没有删除，仍可用于历史实现、存储迁移、旧测试和直接 URL 兼容：

- `diary/diary.html`
- `worldbook/memory/memory.html`
- `tutorial/tutorial.html`
- `tutorial/tutorial.js`

但它们已从以下“安装/首屏缓存入口”退出：

1. `index.html` 桌面磁贴；
2. `manifest.json` PWA 快捷方式；
3. `sw.js` 显式 `APP_SHELL`；
4. `vite.config.js` 构建生成的 `pwa-pages.json` 预缓存清单；
5. 旧教程内部的日记、记忆和教程跳转地址。

`vite.config.js` 新增 `retiredPrecachePages`，只阻止三个旧页面进入公共 PWA 预缓存清单；Vite 仍会把旧 HTML 复制到构建产物，直接访问和旧存储测试不受影响。Service Worker 缓存版本从 `phone-app-pwa-v206` 升到 `v207`，激活时清理旧 `phone-app-*` 缓存。

## 3. 全仓搜索后保留的旧路径引用

搜索关键词覆盖：

- `tutorial/tutorial.html`、`tutorial.html`
- `diary/diary.html`、`diary.html`
- `worldbook/memory/memory.html`、`memory.html`
- 中文“教程 / 生存指南 / 日记 / 记忆空间 / 新手引导”

剩余引用分为以下非桌面入口类别：

### 3.1 有意保留的构建排除配置

`vite.config.js` 的 `retiredPrecachePages` 明确列出三个旧页面，用于从 PWA 预缓存清单排除。这是排除规则，不是用户跳转链接。

### 3.2 旧数据与可靠性测试

以下测试必须继续读取旧正式实现，不能因视觉候选页而删除或改坏：

- `tests/diary-storage-trust.test.mjs`：从 `diary/diary.html` 抽取真实存储函数。
- `tests/diary-storage.browser.mjs`：直接验证旧日记页面的浏览器存储行为。
- `tests/storage-quota-reliability.test.mjs`：读取 `worldbook/memory/memory.html` 的保存与配额处理。

这些测试访问的是兼容实现/数据契约，不是桌面用户入口。

### 3.3 历史文档与审计记录

`CLAUDE.md`、`docs/audit-report.html`、`docs/apps/APPLICATION_TASKS.md`、`docs/engineering/*`、`docs/chat-*.md`、`docs/记忆空间-*.md` 等文件中的旧路径属于历史架构、存储归属、审计报告或阶段记录。它们不参与运行时导航，本轮没有改写历史记录。

### 3.4 共享导航中的文件名字符串

`shared/js/nav.js` 的 `SKIP_PAGES` 仍包含 `memory.html`，用于旧 Memory 页面不注入聊天底部导航。新版 `memory-space/memory-original-plus-v5.html` 是独立原稿，不引用 `shared/js/nav.js`，因此该字符串不是新版入口，也不会把用户导向旧页面。

### 3.5 Diary V19 原稿内部示意状态

Diary V19 原稿内部存在 `go('memory')`、`go('diary')` 等单文件样机路由。它们只在原稿内部切换示意视图，不指向 `worldbook/memory/memory.html` 或 `memory-space/memory-original-plus-v5.html`。

本轮遵守“不重写原稿交互、视觉移植与业务接线分阶段”的边界，没有把这些内部样机状态伪装成已完成的真实业务跳转。第二阶段接入真实记忆/角色/数据时，再通过独立桥接层决定是否将特定入口连接到独立 Memory Space，并避免与聊天设置内记忆模块混淆。

### 3.6 设计预览与游戏文案

`previews/diary-redesign*.html` 是历史设计预览；游戏、论坛、故事数据中的“日记”属于剧情文案。它们不是 Diary、Memory 或 Tutorial 应用路由，也没有桌面磁贴指向这些预览文件。

## 4. 自动化验证

本轮实际执行：

```bash
node tests/tutorial-v19-phase1.browser.mjs
node --test tests/phase2-entry-routing.test.mjs
npm run test:tutorial
npm run test:pwa:navigation
npm run test:desktop:layout
node tests/diary-v19-phase1.browser.mjs
node tests/memory-space-v5-phase1.browser.mjs
npm run build
```

结果：

- Tutorial 八视口与交互测试通过；
- 入口收口测试 4/4 通过；
- 教程契约测试 12/12 通过；
- PWA 与图标契约 11/11 通过；
- 默认桌面布局 21/21 通过；
- Diary 八视口回归通过；
- Memory Space 八视口回归通过；
- 生产构建与 `postbuild` 通过。

构建后的 `dist/pwa-pages.json` 实际状态：

```text
TutorialV4 = True
DiaryV19 = True
MemoryV5 = True
OldTutorial = False
OldDiary = False
OldMemory = False
```

## 5. 仍需后续阶段处理

- 旧教程 `tutorial/tutorial.html` 内的分步教学内容仍是旧版功能说明；当前仅保证深链跳到新页面，不代表旧教程内容已被业务验收。
- Tutorial V4 到真实 Diary、Memory、设置、备份等页面的上下文深链将在业务接线阶段补充。
- Diary V19 尚未连接 `maomao_diary_entries_v1`、照片 IndexedDB、角色留言、AI 留言和备份恢复。
- Memory V5 尚未连接现有角色记忆、长期记忆、AI 总结/合并和删除确认。
- Android 真机、真实软键盘、安全区、PWA 安装与离线启动仍需单独验收。
