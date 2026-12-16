# MAO-MOBILE-1218 施工日志

累计起点 c82889ca121339b2cc69adb7ed419ef073e2c748。仅独立候选，未部署。使用 npm ci --ignore-scripts 后 npm run build 通过。通过本地静态服务运行，禁用外部请求和 Service Worker，使用独立 Chromium 临时上下文。

复测时在项目根目录运行 python3 -m http.server 8765 --bind 127.0.0.1，另一个终端指定 CHROMIUM_PATH 后分别运行 node scripts/mao-mobile-chat-check.mjs 和 node scripts/mao-mobile-audit.mjs。

- R21 阻止发送重入，已保存但生成失败时清除原消息，保护新草稿。翻译及语言读回，编辑时清理过时译文。键盘高度计算兼容视口上移，取消失焦延迟滚动。头像管理返回新版，补全群类型。未改母版或默认头像。
- 本地消息写入、编辑、撤回、收藏、译文回读和设置返回通过。生成与写入失败使用模拟结果。无真机键盘或真实模型验收。
- viewport.jsonl 为源文件服务实测。22 个入口，360/375/390/393/412/430/768 × 800。根视口与正文无横向超宽。设置按编号触发 DOM 点击并返回，13 页均解除 inert 且相对容器偏移为零。09 内部超宽为收起的 soundPage 位移，外层裁切。未逐控件验收或比对原件。
- 聊天套件首次复测 658 通过 4 失败。chat-call-title 和 chat-image-reload 等待旧 #plus-action-btn 超时，chat-light-surfaces 旧输入区断言失败，chat-worldbook-e2e-injection 默认 Playwright 浏览器缺失。未为通过旧断言恢复旧聊天。
- npm run eng:conflicts 补齐完整历史后仍 fetch failed。未认定无冲突，未发 PR、合并、部署。

## 第二阶段与接手

第一阶段远端 c546acf7c9614114ecc6845690e0c964ee1510de。第二阶段修复旧评论数组被数字覆盖、评论重复署名、零赞旧计数回跳、私密范围遗漏及读取异常时可能覆盖整份动态的问题。R34 摘要过滤私密和已隐藏动态。部分可见及排除名单尚无可靠身份映射，拦截发布并保留草稿。图片评论同样暂不提交。不会追溯改写旧动态。私密字段写回未覆盖所有跨应用读取端的权限审计。

本地回归使用隔离数据，验证新旧评论共存、取消后重新点赞、私密标记、名单拦截、损坏数据保护，另模拟 visualViewport 高度减少 240、上移 180 后恢复。上述均通过。宽度记录来自第一阶段。第二阶段未更改布局模板。

### 设计和入口
runtime.sha256 列出仓库中 19 个运行页面，执行 sha256sum -c docs/engineering/mobile-1218/runtime.sha256 核对。不是外部签收文件哈希。依据 r21-r34-direct-port-20261216.md，V19-R34-chat-home.html 对应 home.html，V19-R21(2).html 对应 r21.html。桌面进入 R34，老首页、详情、联系人、朋友圈已有跳转。旧 chat-settings.html 仍有专用参数调用，未全量替换。日记、赴约、Memory Interactive 及冻结应用未改版。桌面线下模式指向 chat/date/date.html，未拆分。

### 恢复与接手
1. 在新的空目录用 git clone --single-branch --branch codex/mao-mobile-handoff-1218 https://github.com/Bella0960/q7v2k9n4x6r8.git MAOMAO-recovery 恢复候选。用 git rev-parse HEAD 对照 git ls-remote origin refs/heads/codex/mao-mobile-handoff-1218。先读 AGENTS.md 及工程文档。不要覆盖旧工作树。
2. 新目录按锁文件 npm ci，npm run build。原机 4410 端口配置、服务、浏览器数据和密钥需从原机或独立安全备份另验，Git 不包含这些。不得将密钥放入公开仓库。
3. 原机交接前核对网盘已完成列表、回下载哈希和本地哈希。只向新的空位置解压，按原清单校验。对每份 bundle 在临时空仓库运行 git bundle verify，再单独 git clone 到新目录并 git fsck --full。缺少先决提交时先恢复基础仓库。不清理原件。
4. 接手时复查总控 #10 和远端最新分支，重试冲突扫描。优先验证真机 IME、安全区、弹层与返回，迁移旧 DOM 回归到 V19 并复测真实模型与翻译。群管理、红包转账、投票接龙、世界书记忆、设置逐项持久化、日记赴约与音乐钱包联动仍待验收。无 QA 或生产授权。
