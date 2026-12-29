# 第二序章｜第三轮：存档和现有角色接线
任务 SECOND-CHAPTER-1229，承接 4589900a9eeced7b039a829cdb72566c88956f1b。仅独立模块和聚焦测试，不改任何现有账号、角色、设置、桌面、备份、生产或 QA。

## 实现
- QuickTravel checkpoint v1：保存已审核剧本定义、已确认的命令序列、账号/剧本ID、独立 profileRef、下一序列编号、预算账本；不保存 API key、原始角色卡、原始聊天库、模型原始 JSON 或其未经批准的命令。世界内回合、移动、任务确认和穿越重新按合法命令执行，重建关系、线索、记忆、历史与时间线。版本/账号/剧本、序列、演员同场、任务条件、已结算请求校验失败拒绝；模型记忆的受众按本地演员与玩家重建，额外 effects 不执行。重放是可信本地存档恢复，不是抗恶意用户的密码学防篡改协议；用户导入/跨设备恢复尚未开放。
- Budget checkpoint：已结算记录、待结算预留、使用量持久化；宕机待结算回合按预留量保守扣除，绝不自动重发收费请求。封顶为估算，provider 实际用量仍优先。保存序列上限 10000 次成功命令 / 20000 序列，不丢旧作品，达到上限拒绝继续并提示；未来按不可变历史分块迁移以支持更长故事及减少复制/重放开销。
- IndexedCampaignStore：候选逻辑库 mao-second-chapter-v1 v1 / campaigns，复合主键账号+剧本，全事务 compare-and-swap。作用域在开库、每次事务执行、事务结果返回时校验，本账号句柄不能读另一账号。不存在返回明确 null，损坏和错误拒绝，读写失败不得伪装为空。数据库尚未在现有产品入口默认启用；总控必须安排备份注册、恢复合同、真实浏览器测试再开放。
- DurableQuickTravel：创建和打开均异步；写入事务成功才回报成功；先落盘待结算预留再派出付费请求；两个页面旧版本请求不能重复消费额度。最终落盘失败锁住旧运行实例，要求重新打开；中途关闭、账号切换或未知结算保留 pending，5分钟恢复窗口后仅保守扣额，不复活输出，避免跨页重复付费。适用最长3分钟的现有 transport；其它 adapter 必须保证有限超时小于恢复窗口。每成功回合整体 checkpoint，长篇分块、持久统一选角/对话预算、跨设备同步与备份仍待做。
- MAO只读角色适配器：核对当前已知 QA 回执 8b539dc29e04eeae2d9fe9943ce124b22641b987 的 shared/js/mao-account-scope.js / shared/js/phone/phone_storage.js / character-repository.js；现有 __MAO_ACCOUNT_SCOPE__ 对象身份、ready 与 MAO-账号ID绑定，PhoneStorage.result.getCharacters 为结果式读取。捕获对象失效或换账号即拒绝，角色列表只含 ID/姓名，选角只返回 whitelisted 人设字段；不调用聊天、记忆、写入方法，不自动继承原角色关系。仅模块适配器实现和合成契约验证，未真实登录读取用户角色，非 ASCII/超长角色ID仍需映射策略。

## 验证
- Node 24.24.0 `node --test tests/second-chapter-*.test.mjs`：51/51，新增11项。原 500 回合记忆测试及快穿闭环不退化。新增存档重放、预算、双窗口旧revision阻断、写满/断电未知结算、无自动重发、角色库作用域与真实错误传播。
- 新增 `tests/second-chapter-indexeddb.browser.mjs` 真实浏览器用例（实际 IndexedDB、双页面竞态、刷新恢复、跨账号），语法检查通过。当前执行器 Chromium 系统脚本存在但实际可执行文件缺失，Playwright Chromium headless shell 未安装；WebKit MiniBrowser 无可用 display，双内核测试 NOT RUN；不能将 Node 内存夹具当真实 IDB 验收。完整checkout TLS问题仍未解除，未正式冲突扫描/PR登记。
- 未调用真实付费API，未启用产品存储；无迁移、主线/现QA/生产零写入。回滚保持分支不集成即可。
- 下一轮：正式角色和 profile/凭据路由接入，备份存档注册和双内核验证，然后做轻量可玩入口及沉浸界面；不重复实现底层。
