# Tutorial V4 视觉母版移植记录

日期：2026-12-17  
分支：`codex/mao-diary-memory-phase1-1217`

## 1. 原稿核对

本轮以用户提供的 `MAOMAO-Tutorial-Originals-V2-V4.zip` 解压目录为来源：

`D:\MAOMAO\handoff\tutorial-v19-v2-v4-20261217`

| 文件 | 字节数 | SHA-256 | 用途 |
| --- | ---: | --- | --- |
| `tutorial-v19-guide-v2.html` | 29291 | `E07CFB3EFBA25B4070DD9D8277B49B98DB96B8722D7C22E278CD102D6AAE45FB` | 历史对照 |
| `tutorial-v19-guide-v3-snow.html` | 31280 | `52673ECB80643853197CAA41D478EB2BFAA5B20F82167565212CD51C7F4287AC` | 雪景版本对照 |
| `tutorial-v19-guide-v4-api.html` | 32688 | `4C1D51E164AE0A25BF2B076D4A0869F853DCAB2C6BEC709FAD54C28ACD72BA09` | 本轮视觉母版 |

V3 → V4 的实际差异集中在 API 报错条目：报错文案改为“原因 / 解决”结构，并新增 `#view-api .api-explanation` 虚线说明卡片。V2 → V3 主要是雪景动画与持久化演进。因此本轮没有误用旧版 `tutorial/tutorial.html`，也没有按截图重绘。

## 2. 入库文件与原稿对应关系

| 仓库文件 | 对应原稿 | 说明 |
| --- | --- | --- |
| `tutorial/tutorial-v19-guide-v4.html` | `tutorial-v19-guide-v4-api.html` | 版本化复制，仅增加外部适配 CSS/JS 引用；入库后 SHA-256：`FBAB7FF0403A78371DCBC299732635CDF1624EA5EC027A025F530E7D2CD5C195` |
| `tutorial/css/tutorial-v19-maomao-adapt.css` | 无 | 仅处理宿主视口、安全区、短高度、平板单列和隐藏桌面返回热区，不覆盖原稿颜色、字体、间距和装饰 |
| `tutorial/js/tutorial-v19-maomao-adapt.js` | 无 | 仅在目录/关闭页让原稿 `[ GUIDE ]` 装饰文字承担返回桌面操作；分类页仍使用原稿 `[ BACK ]` |
| `tests/tutorial-v19-phase1.browser.mjs` | 无 | 八视口、桌面入口、搜索、手风琴、滚动位置、雪景开关和返回桌面测试 |

原稿的宋体与 Courier New 字体体系、冷雾纸面、羽化背景、英文索引、`[ + ] / [ − ]` 手风琴、半透明原地搜索、雪景 canvas 与堆积层、`tutorial.snow` 持久化均保留。

V4 源码当前包含 11 个分类、63 条内容。该结构是视觉母版的当前内容，不锁死为永久教程信息架构；后续业务接线时允许按真实功能迭代文案和跳转。

## 3. 响应式适配口径

- 手机宽度 `< 600px` 时铺满视口，不保留原稿 420px 最大宽度造成的 430px 两侧灰边。
- `600px` 及以上保持居中单列，不把手机内容横向拉伸成宽网页。
- 使用 `100dvh`、`env(safe-area-inset-*)` 和独立滚动容器。
- 短高度下压缩头部、目录项和说明区间距，不缩小正文字号。
- 搜索面板限制在可视高度内并独立滚动。
- 未修改原稿背景图片，也未生成替代图片。

## 4. 已执行验证

### Tutorial 浏览器验收

命令：

```bash
node tests/tutorial-v19-phase1.browser.mjs
```

实际结果：

```text
Tutorial V4 phase1 responsive/interaction passed: 8 viewports + desktop entry/search/accordion/scroll/snow/home.
```

覆盖宽度：360、375、390、393、412、430、600、768px。

交互断言包括：

- 11 个分类、63 条内容和 `GUIDE / 11` 页脚；
- API 分类 10 条内容和 8 个“原因 / 解决”卡片；
- 搜索 `401` 后直达对应展开条目；
- 手风琴同时只展开一项，图标在 `[ + ] / [ − ]` 间切换；
- 目录滚动位置返回后恢复；
- 雪景关闭后 `aria-pressed=false`、canvas 与堆积层隐藏，并写入 `tutorial.snow=off`；
- 目录页 `[ GUIDE ]` 可返回桌面；
- 桌面教程磁贴真实点击进入 V4 页面；
- 无页面 JS 错误。

### 教程旧契约与入口测试

```bash
npm run test:tutorial
node --test tests/phase2-entry-routing.test.mjs
```

结果分别为 12/12、4/4 通过。

### 生产构建与 PWA 清单

```bash
npm run build
```

构建和 `postbuild` 均通过。`dist/pwa-pages.json` 核对结果：

- 包含 `tutorial/tutorial-v19-guide-v4.html`；
- 不包含 `tutorial/tutorial.html`、`diary/diary.html`、`worldbook/memory/memory.html`。

## 5. 暂未完成与限制

- 本轮只完成视觉母版、宿主适配和入口收口；教程条目到真实 Diary、Memory、设置等页面的业务深链尚未系统接入。
- V4 中“以实际页面为准”的通用说明没有被改写成尚未接线的功能承诺。
- 桌面 Chromium 多视口不能替代 Android 真机软键盘、厂商 WebView、全面屏手势和 PWA 安装验证。
- 旧 `tutorial/tutorial.html`、`tutorial/tutorial.js` 与测试仍保留，作为兼容资源和旧功能实现参考；桌面与 PWA 不再把旧教程作为用户入口。
