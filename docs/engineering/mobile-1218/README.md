# MAO-MOBILE-1218 施工日志

累计起点 c82889ca121339b2cc69adb7ed419ef073e2c748。仅独立候选，未部署。使用 npm ci --ignore-scripts 后 npm run build 通过。通过本地静态服务运行，禁用外部请求和 Service Worker，使用独立 Chromium 临时上下文。

复测时在项目根目录运行 python3 -m http.server 8765 --bind 127.0.0.1，另一个终端指定 CHROMIUM_PATH 后分别运行 node scripts/mao-mobile-chat-check.mjs 和 node scripts/mao-mobile-audit.mjs。

- R21 阻止发送重入，已保存但生成失败时清除原消息，保护新草稿。翻译及语言读回，编辑时清理过时译文。键盘高度计算兼容视口上移，取消失焦延迟滚动。头像管理返回新版，补全群类型。未改母版或默认头像。
- 本地消息写入、编辑、撤回、收藏、译文回读和设置返回通过。生成与写入失败使用模拟结果。无真机键盘或真实模型验收。
- viewport.jsonl 为源文件服务实测。22 个入口，360/375/390/393/412/430/768 × 800。根视口与正文无横向超宽。设置按编号触发 DOM 点击并返回，13 页均解除 inert 且相对容器偏移为零。09 内部超宽为收起的 soundPage 位移，外层裁切。未逐控件验收或比对原件。
- 聊天套件首次复测 658 通过 4 失败。chat-call-title 和 chat-image-reload 等待旧 #plus-action-btn 超时，chat-light-surfaces 旧输入区断言失败，chat-worldbook-e2e-injection 默认 Playwright 浏览器缺失。未为通过旧断言恢复旧聊天。
- npm run eng:conflicts 补齐完整历史后仍 fetch failed。未认定无冲突，未发 PR、合并、部署。
