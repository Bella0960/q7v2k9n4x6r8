# 角色生活引擎第一轮 MAO-1218

工作树 mao-public-1218，分支 codex/inspect-life-core-1218。开工远端 6c0036cec，本地两笔测试与文档 1e7a089bd、fb7d85fce 已先补推。未跟踪 qa-results 保持原样。

|提交|回滚点|结果|
|---|---|---|
|838166f7c|fb7d85fce|同一 Life 根写入串行化，按来源批次保存增量，修复不同生成复用默认来源 ID|
|f03f706f6|838166f7c|查手机获准开始时调度，已有生成记录形成长期摘要，载入角色世界书绑定器|
|792aeb05a|f03f706f6|适配正式 books 返回和活动 API 配置，验证挂载、排除其他世界书及刷新恢复|
|7a20d2c7d|792aeb05a|实际聊天入口重定向至 chat/v21/r21.html，改接共享运行时，撤回临时旧页面接线。单聊尊重 memory 来源开关|
|59f5b5aef|7a20d2c7d|失效会话、混合归属和陈旧写入保护，空状态补丁恢复|

## 行为与边界

角色获准开始查手机且配置了 API 后调度。每次至多合并 8 条尚未消费的购物或外卖状态，成功后冷却 30 分钟。只在下次获准开始时再检查积压。模型最多生成两条活动或社交事件，状态只接收 current 和 social。订单与余额不由模型修改。来源和结果以 generationKeys[].sourceIds 与 relatedEventIds 关联，连同状态及游标同根提交。无后台计时生成。失败保留来源可重试。浏览器优先 Web Locks，无锁环境的跨标签并发不保证严格一次网络请求。模型调用与本地提交不是分布式事务。

长期生活摘要读取最近六条有事件的生成记录。角色卡、绑定世界书、固定记忆、长期记忆、近期聊天、生活状态和时间线进入上下文。普通单聊引用同角色生活背景，群聊不注入。无独立数据库或历史迁移，原键和 schema 保持，旧生成记录可读。回滚逆序撤销代码并保留记录。未修改 Worker、视觉、V35 或生产环境。

## 可复现测试

- node --test tests/life-owner.test.mjs tests/life-auth.test.mjs tests/wallet-owner.test.mjs tests/inspect-life-core.test.mjs tests/inspect-life-apps.test.mjs tests/inspect-life-commerce.test.mjs tests/inspect-feature-contract.test.mjs tests/inspect-cross-app-interactions.test.mjs tests/chat-history-atomic.test.mjs tests/couple-role-binding.test.mjs tests/worker-page-auth-runtime.test.mjs 共 128 通过，0 失败，0 跳过。
- npm run build 退出 0。最后构建使用 7a20d2c7d 加随后提交为 59f5b5aef 的改动。
- EDGE_TEST=1 下分别运行 node tests/inspect-life-core.browser.mjs、node tests/inspect-life-apps.browser.mjs、node tests/wallet-commerce-life.browser.mjs 通过。390 和 768 检查刷新、角色隔离、生成失败保护、绑定内容、社交与活动恢复，实际单聊请求边界检查甲有、乙无、关闭记忆后无。钱包八宽度含付款、退款、配送、余额不足及跨页面状态。送达测试等待页面状态后仍保留原断言。
- node tests/chat-data-isolation-browser.mjs 在首个聊天背景断言超时。用 fb7d85fce 的旧入口重放同样超时。旧测试定位 #chat-messages，重定向后的页面使用 #p-chat，未改原测试或背景。后续封面与名片断言未执行。
- 本地 Vite 预览 /inspect-phone/phone.html 返回 HTTP 200。未注入测试会话。真实 Worker 登录、真实模型生成质量、设备间同步、真机和 PWA 均 NOT VERIFIED。浏览器使用合成角色和本地作用域，生成采用受控响应，聊天在发送边界截获，不代表线上成功。

未作 90 分签收。下一步在有授权的真实会话下验证模型和账号切换，另行维护旧聊天页面回归契约。V35 双端事务未开始。