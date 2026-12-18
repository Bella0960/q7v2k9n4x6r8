# MAOMAO 第二轮本地验收与恢复

工程 D:/MAOMAO/worktrees/mao-public-1218，分支 codex/inspect-life-core-1218。产品和测试 HEAD 5c99d87b49fd6f517cfb6c0cf2077526f619c7f1。报告 SHA 由 git log -1 -- docs/architecture/round5-core-integration 查询。本轮仅本地保存。其他工作树未见相同产品路径的未提交编辑，不能证明没有运行中的其他窗口。未跟踪 qa-results/ 未动。

## 回滚及入口

本地分支 codex/round5-checkpoint-526f02e7e 保留 59f5b5aef 和 526f02e7e。接手运行 git status -sb 及 git log -8 --oneline。按需在单独分支逆序 revert，保留数据和备份。

|批次|起点|提交|实际入口与检查|
|---|---|---|---|
|设置|526f02e7e|d817dc4db|settings/settings.html 静态 SYSTEM TERMINAL 改为 ../index.html 链接。实际桌面点击及返回|
|小说|d817dc4db|ad94a0417|novel/novel.html 改为 novel/workshop.html。桌面、教程两处和十二个子页的书架链接已更新。四模块、刷新、返回通过|
|情侣|ad94a0417|c3d912f1e|couple/couple.html 原址换入已有 OUR SPACE 双人档案。桌面、资料恢复、共同成长和返回通过|
|聊天|c3d912f1e|1f8d5338c|旧重定向入口改测 chat/v21/r21.html 和 chat/v21/home.html，修复旧背景引用、名片空正文和独立封面读取|
|核心测试|1f8d5338c|5c99d87b4|合成会话、实际请求边界和本地 Service Worker|

R3 来源 D:/MAOMAO/handoff/settings-r3-incoming/extracted/system-terminal-settings-v9-function-repair-r3.html。SHA256 74711E90DEDA260D9F445598FD9F4F33C4FB3D8B0C7040C3CE8BD81F80D6D731。390×844 实测 lp-title、lp-sub、lp-hero、lp-desc、lp-name 的字体族、字重、字号、字距和位置与原稿在修改前后相同。首页局部固定原稿 Courier New 和 Songti SC 字体栈，未引入新字体。用户设备上的差异未复现。

情侣原件 4e41ab35c0190fb90d14ef33cf02f6ab325681d8:couple/couple.html，保留 ChatHistoryAtomic 与六个旧数据键。id 和 roleId 冲突拒写，无参数沿用 phone_current_contact。教程和列表同址。保留绑定对象聊天跳转，未发现 R21 独立情侣空间入口。此版本区别于 Downloads/our-space-enhanced-preview-v2.html，不接入预览全局键和模拟发送。V35 双端事务未接通。小说原件 novel/workshop.html 和 novel/js/novel-workshop-legacy-adapter.js 未改。旧网址保留直接访问兼容。原件与资源可从回滚点或标明来源读取。

## 测试重放

- npm run build 与 git diff --check 通过。
- node --test tests/life-owner.test.mjs tests/life-auth.test.mjs tests/wallet-owner.test.mjs tests/inspect-life-core.test.mjs tests/inspect-life-apps.test.mjs tests/inspect-life-commerce.test.mjs tests/inspect-feature-contract.test.mjs tests/inspect-cross-app-interactions.test.mjs tests/chat-history-atomic.test.mjs tests/couple-role-binding.test.mjs tests/worker-page-auth-runtime.test.mjs tests/account-session-expiry.test.mjs tests/worldbook-account-scope.integration.r38.test.mjs tests/settings-v9-consumer-contract.test.mjs tests/growth-data-binding.test.mjs tests/couple-invitation-owner.test.mjs tests/novel-ai-channel.test.mjs tests/chat-data-isolation.test.mjs 共 221 通过，0 失败，0 跳过。51 项子集不重复累计。
- PowerShell 设置 $env:EDGE_TEST='1'。以下脚本均以 node tests/ 下对应文件执行。
- account-scope-lifecycle.browser.mjs 9/9。双标签页本地存储、账号切换、401、403、失效句柄、重登录恢复。合成账号。chat-data-isolation-browser.mjs 10/10，含群聊和两角色。
- inspect-life-core.browser.mjs 390/768 通过。角色、已挂载世界书、固定和普通记忆、生活摘要和付款事件进入实际聊天请求。不同角色及关闭来源对照通过。生成响应受控，聊天发送前截获。
- round5-pwa.browser.mjs 390×844 本地 Service Worker 激活、关闭重开、三应用刷新及设置 01–13 进入和返回通过。mobile-entry-integration.browser.mjs 设置 ONLY='settings couple novelstudio sizes'，桌面实点，360、375、390、393、412、430、600、768 宽度未发现横向溢出。
- 清除 ONLY 后 mobile-novel.browser.cjs 及 novel-workshop-bridge.test.cjs 通过，含四模块八宽度、作者、读者、章节恢复及版本保护。couple-growth.browser.mjs 375/390/430 通过。
- 本地 http://127.0.0.1:43639/index.html 和三入口返回 200。若服务退出，在本工作树运行 node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 43639 --strictPort。

## 下一步

按用户确认，真实 Worker 登录、线上角色归属、真实模型质量均 NOT VERIFIED。实体手机键盘、安全区像素边缘、安装态 PWA 和全部设置后台服务未验证。待有授权的非生产环境后复核两个真实账号的登录、切换、失效和重登录，再验证真实模型的人设和记忆关闭行为。无生产部署授权。

## 实际变更文件（另含本报告）

- couple/couple.html
- docs/engineering/EXECUTION_LOG.md
- index.html
- novel/novel-achievements.html
- novel/novel-bible.html
- novel/novel-continuity.html
- novel/novel-detail.html
- novel/novel-editor.html
- novel/novel-live-room.html
- novel/novel-me.html
- novel/novel-planning.html
- novel/novel-read.html
- novel/novel-readers.html
- novel/novel-setup.html
- novel/novel-stats.html
- settings/settings.html
- shared/js/chat-v21-bridge.js
- shared/js/chat-v21-chat-runtime.js
- sw.js
- tests/account-scope-lifecycle.browser.mjs
- tests/chat-data-isolation-browser.mjs
- tests/couple-growth.browser.mjs
- tests/couple-role-binding.test.mjs
- tests/inspect-life-core.browser.mjs
- tests/mobile-entry-integration.browser.mjs
- tests/mobile-novel.browser.cjs
- tests/round5-pwa.browser.mjs
- tutorial/tutorial.js
