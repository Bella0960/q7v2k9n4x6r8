# Diary 第一阶段视觉移植记录

- 分支：`codex/mao-diary-memory-phase1-1217`
- 基线：`origin/main@d6e8ce64acbfb6e61150e2f1cbf64f52d135e3cd`
- 实现提交：`83aaaa077c312d0102d49cae1f309644a57b0f12`
- 原稿：`C:\Users\32770\Downloads\diary-v19-hidden-functions-v4.html`
- 原稿 SHA-256：`65e9d153afab0e22fc95ba8846cf63561b04715f69306c06a0d6db4d6d0bfe29`

## 本阶段实际完成

1. 原样保留 Diary v19 单文件中的 HTML、内联 CSS、JavaScript、字体体系、雪景背景、装饰英文、日历、搜索/筛选、语言切换、阅读备注、角色留言入口、写作设置和隐藏照片入口。
2. 新增独立适配文件，不重写原稿视觉规则：
   - `diary/css/diary-v19-maomao-adapt.css`
   - `diary/js/diary-v19-maomao-adapt.js`
3. 候选页面路径：`diary/diary-v19-hidden-functions-v4.html`。
4. 桌面「日记」入口在本候选分支指向新版本；旧版 `diary/diary.html`、旧测试和旧存储实现均保留，未删除、未迁移。
5. 增加浏览器验收脚本：`tests/diary-v19-phase1.browser.mjs`。

## 适配内容

- 360、375、390、393、412、430、600、768px 视口检查。
- 手机宽度铺满视口并保留 `viewport-fit=cover` 安全区；平板使用受限单列宽度，不拉伸为长行。
- 首页、日历浮层、阅读备注、角色留言、写作设置和照片入口的基础交互检查。
- 输入聚焦时增加键盘适配状态，并把当前输入项滚动到独立滚动容器的可见区域；不改变雪景背景资源。
- 首页 `BACK` 在有同源浏览历史时返回，否则回到 MAOMAO 桌面。

## 已执行验证

命令：

```powershell
$env:PHASE1_BASE_URL='http://127.0.0.1:4412'
node tests/diary-v19-phase1.browser.mjs
```

结果：

```text
Diary phase1 responsive/interaction passed: 360, 375, 390, 393, 412, 430, 600, 768
```

另在 412×915 与 768×1024 下进行了临时截图目检，确认雪景、宋体/Courier 层级、日历半透明层、备注/角色留言和写作照片入口仍为原稿结构。临时截图仅用于检查，未放入仓库。

## 明确未完成（第二阶段）

- 未接入现有 `maomao_diary_entries_v1`、照片 IndexedDB、角色库、AI 留言、云端同步或备份恢复。
- 原稿当前使用自身演示数据与 `mao-diary-v19-*` 浏览器键；不能视为真实日记持久化已打通。
- 未执行 Android 真机、真实软键盘、厂商 WebView、真实安全区和 PWA 安装验收。桌面 Chromium 模拟不能替代这些项目。
- 原稿是包含聊天等样机页面的完整 Archive 单文件；本阶段未抽取或删除其中非日记代码，避免破坏日记函数和模板引用。
