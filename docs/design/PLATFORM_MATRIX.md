# 平台能力与验证矩阵

> ARCH-003 V2.0 / UI-008、UI-013、UI-014。记录时间：2026-12-06。
> 基线 SHA：`0b4fa9bc2bece056de7679e67d432599bb90bd1a`；当前工作区另有其他施工窗口的未提交改动，因此本矩阵不是候选发布 SHA 的完整验收。
> 状态只描述本次源码核验；未执行的真机、浏览器或构建项目一律为 **NOT RUN**，不得解释为支持、通过或已发布。

## 1. 运行环境事实

| 环境 | 已核实的实现 | 能力边界/待核验 | 本次状态 |
|---|---|---|---|
| 普通移动/桌面浏览器 | MPA + Vite；页面使用 `width=device-width`，代表入口含 `viewport-fit=cover`；shell 提供 web 回退测量 | 地址栏伸缩、浏览器缩放、返回、键盘、视觉视口需逐页实测；不能用 Chromium 仿真代替真实浏览器 | 源码已核验；运行验收 NOT RUN |
| Android PWA | `manifest.json` 声明 `display: standalone`、`start_url: ./index.html`、maskable 图标；SW 存在 | 安装、启动、任务切换、系统返回、主题色、离线升级、键盘和通知需真机；manifest 存在不等于已通过安装验收 | 源码已核验；真机 NOT RUN |
| Android APK | 原生 `WebView` + `WebViewAssetLoader`；`compileSdk 35`、`targetSdk 34`、`minSdk 23`；`adjustResize`；当前保留系统状态栏/导航栏占位，非全面边到边 | 需核验实际 APK 产物、WebView 版本、Android 版本、键盘与返回行为；`setSupportZoom(false)` 是 WebView 缩放开关，不能作为允许网页整体 scale 的依据 | 源码已核验；构建/真机 NOT RUN |
| iOS / iOS PWA | 仓库存在延期的 iOS 打包规划；未核验到当前 iOS 原生工程 | safe-area、Home 指示区、键盘、系统字体、返回、后台恢复及推送均需按实际支持范围验证；无真机不得宣称支持 | NOT RUN |
| 桌面 shell | 桌面图标、Dock、组件和独立 widget 页面存在；允许有意的桌面阅读列宽 | 需验证窗口尺寸、鼠标/键盘、拖放、导航与手机页面在桌面容器中的行为 | 源码范围已登记；运行验收 NOT RUN |

## 2. Shell 与键盘责任

| 能力 | 当前契约/实现 | 禁止事项 | 验证证据 |
|---|---|---|---|
| 安全区 | `--mao-inset-top/right/bottom/left`；`data-mao-safe-*` 显式消费；旧页面仍大量直接使用 `env()` | 同一物理边缘在父容器与栏上重复扣除；主题覆盖 inset | 静态契约测试；逐页浏览器/真机 NOT RUN |
| 视口高度 | `--mao-viewport-h`、`100dvh`；web `visualViewport` 回退 | 把 `100dvh` 当作所有键盘场景的保证；整页 zoom/scale | shell 单元测试存在；页面实测 NOT RUN |
| 键盘 | `--mao-kb-h` 由视口差值计算；Android `adjustResize` | `interactive-widget`、visualViewport 与 CSS 多重补偿；遮挡输入栏 | 真机 NOT RUN |
| 返回/弹层 | 共享 layer manager 提供显式堆栈、Escape、焦点恢复；原生 dialog 有优先路径 | 全局劫持所有返回；多层各自监听造成重复关闭；背景仍可交互 | 共享层测试存在；各页面接入 NOT RUN |
| 触控/无障碍 | 目标建议至少 44×44 CSS px；保留焦点可见、减少动态效果和语义标签 | 以视觉密度为由删除标签/扩大不可见重叠热区；只用颜色表达状态 | 逐页审计 NOT RUN |
| 账号边界 | 账号作用域由既有 ARCH-002/账号模块注入；主题不得覆盖账号、角色、权限和存储命名空间 | 从设计 manifest 或 URL 推导权限；把入口隐藏当授权 | 既有账号测试由相应任务负责；本次未运行 |

## 3. 必测视口与状态

真实迁移验收至少覆盖：`320×568`、`360×800`、`375×667`、`390×844`、`412×915`、`430×932`、`768×1024`、`1280×800`、`844×390` 横屏。当前 UI-001 已冻结的代表截图主要覆盖 375/390/430，不能据此宣称上述全部视口通过。

每页还需按适用性记录：正常、空数据、加载、错误、长标题/长内容、无权限、键盘打开、弹层多层、滚动恢复、字体放大、减少动态效果、离线/升级。非适用项写 `N/A` 与理由，不得静默删除。

## 4. 发布证据规则

- 浏览器自动化必须记录精确候选 SHA、浏览器版本、视口、是否移动仿真、账号注入方式和失败请求；Chromium 仿真只能作为浏览器证据。
- 真机记录设备型号、OS/容器版本、WebView/浏览器版本、安装来源和截图；不收集真实私聊、token、API key 或账号标识。
- 同一候选 SHA 的证据才可合并；本工作区未提交改动不能用 HEAD SHA 冒充。
- 冻结的 chat/forum 仍需 shell、账号、键盘和功能验证；“冻结”不是验收豁免。
- 未运行项保持 NOT RUN，失败项保持 FAIL，阻塞项保持 BLOCKED；规范、manifest 和测试文件存在不等于平台验收完成。
