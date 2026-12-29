# 第二序章：接入与并行边界

候选分支 feature/second-chapter。仅本模块与专属测试，未修改 main、生产、QA 或共享入口；不视为发布签收。

## 已核对的产品契约
参照总控记录的 QA 源提交 8b539dc29e04eeae2d9fe9943ce124b22641b987（截至本次检查，非宣称当前线上）。
- worker.js 对非 account 路径 HTML 文档做账号校验及 account scope 注入（393–397 行附近）。拟使用明确路径 /second-chapter/index.html；正式候选仍需真实账号鉴权以及 Vite MPA 构建/路由验收。
- 根 index.html 的桌面 v14 布局有 pages、dock、removed。desktop-entry.js 提供候选入口定义以及纯函数迁移：只在明确 featureReady 时插入，遵循已删除列表，不重置用户布局。模块图标尚待视觉确认。未改桌面应用注册/default layout。
- PhoneStorage.result.getApiProfiles 读取 api_profiles_v1 已保存方案。只在第二序章用户明确选择 ID 后使用；新适配器不读写全局 active API，不复制密钥到剧情存档或备份，不隐式回退。每次请求重读选择的账号方案；接口或模型改变则拒绝，密钥可轮换。手工 HTTPS 配置仍可用，仅会话有效。刷新页面需明确再选一次，不自动发 API 请求。
- settings/js/backup-modules.js 支持登记模块/数据库，但 settings/js/backup.js 恢复校验在 2769–2787 行附近用 rec[def.keyPath]、单字符串/数字主键。第二序章数据库 mao-second-chapter-v1 的 campaigns 使用 [accountId,campaignId] 复合主键，目前不能安全登记为整机备份。
 
## 此轮交付
- mao-api-adapter.js：账号绑定、只读已保存方案列表和明确选择，拒绝重复 ID、缺失/损坏、账号已切换或不安全端点。
- backup.js：模块内同账号导出、校验、导入为新副本；严格检查版本/账号/大小/存档身份，拒绝待确认生成记录；checkpoint 回放验证，CAS 创建不覆盖原件，无 API 请求，保留剧情、预算、命令记录。备份含私有剧情正文，应由用户妥善保管；不是加密备份或签名认证。
- desktop-entry.js 和 icon.svg：仅候选迁移与图标，未激活入口。
- 原生候选页面支持上述选用和备份操作；仍受 candidate=1 + 已授权作用域 + 明确激活限制。
 
## 总控须批准窄范围共享接入
1. 根 index.html：应用注册、默认页布局、已安装布局迁移，复用现有桌面调度，保留用户移除/拖放选择；不得覆盖其他窗口。
2. Vite MPA 入口、PWA 静态资源、Worker 鉴权：先核实最新候选契约，再做必要最小改动；匿名访问禁止。
3. 设置 02：为第二序章增加明确独立 API 选择/限额入口，复用模块适配器，不改变日常聊天选项。
4. 系统备份：由备份所有者先实现复合主键逐项类型/账号校验、无碰撞去重、合法待确认状态与 checkpoint 回放验证，以及真实 IndexedDB 导出恢复回归；之后才能登记模块。当前仅模块内备份可测试，并未接入整机恢复。
5. 冲突扫描、完整产品构建、Chromium/WebKit、安卓/iOS 实机、真实账号与用户授权服务商测试，均由协调后候选完成；不要绕开现有 QA 发布顺序。

## 测试口径
node --test tests/second-chapter-*.test.mjs：62/62 通过（含模拟服务商、存储适配与新增 6 项集成契约）。
tests/second-chapter-studio.browser.mjs：已编写真实浏览器 DOM/IndexedDB、模拟 API、选角、跨世界、重新进入、导出恢复和手机宽度用例；当前执行环境缺 Chromium/WebKit 二进制，未实际运行成功。
没有真实服务商扣费、完整产品构建、真实账号或真机验收；未发布，不标 READY。
