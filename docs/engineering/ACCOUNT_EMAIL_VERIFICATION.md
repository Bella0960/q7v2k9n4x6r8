# MAO 账号邮箱验证（ACCOUNT-VERIFY-001）

## 当前实现范围

新注册账号必须先证明 QQ 邮箱归属，再创建 MAO 账号。QQ 数字账号本身不能接收邮件验证码；注册页要求填写可收信的 QQ 邮箱地址（支持 `qq.com`、`vip.qq.com`、`foxmail.com`）。

注册顺序：

1. `POST /api/accounts/email-verification/send`，提交 `qqEmail`。
2. 邮件发送适配器将 MAO 原创私人信函发到目标邮箱。
3. 用户输入 6 位验证码。
4. `POST /api/accounts/register` 提交用户名、密码、QQ 邮箱和 `emailCode`。
5. 服务端验证验证码并在同一个 Durable Object SQLite 事务中消费挑战、创建账号、记录审计。
6. 新账号生成永久 MAO ID，状态为 `pending_invite`；邮箱验证不会自动授予 MAO 使用权。
7. 账号登录后仍须兑换绑定该账号或已验证邮箱的一人一码邀请码，状态才会变为 `active`。

## 安全约束

- 验证码使用 Web Crypto 随机源生成，6 位数字，5 分钟有效。
- 每个验证码最多允许 5 次错误尝试；达到上限后挑战失效。
- 每个邮箱 15 分钟最多发送 3 次；每个来源 IP 15 分钟最多发送 20 次。
- 邮箱与验证码只以带服务端 `DEVICE_SECRET_PEPPER` 的 SHA-256 摘要写入挑战表；不保存明文验证码。
- 新挑战会使同一邮箱此前未消费的挑战失效；注册时再次在事务内检查并消费，防止并发重复注册和重放。
- 已验证 QQ 邮箱沿用现有唯一索引；一个已验证邮箱不能绑定多个 MAO 账号。
- 验证挑战哈希在过期 24 小时后、下一次发送挑战时清理。
- 不把验证码、邮件正文、密码、会话令牌写入应用日志。
- 邮箱验证成功后账号仍为 `pending_invite`；邀请码依旧一次性且绑定目标账号或已验证邮箱。
- 创始管理员 001 的 bootstrap 流程、现有账号记录、委托身份模式和现有会话不由本迁移重写。

## 邮件发送适配器契约

主账号 Worker 只依赖可替换的 Cloudflare Service Binding：`MAO_EMAIL_DELIVERY`。主 Worker 不保存邮件供应商 API 密钥。

发送请求：

- 内部地址：`https://mao-email-delivery.internal/send`
- 方法：`POST`
- Header：`content-type: application/json`、`x-mao-email-contract: mao-v1`
- JSON 字段：`to`、`fromName`、`subject`、`html`、`text`
- `fromName` 固定为 `Mao`；邮件落款为 `Mao.`。
- 只有适配器返回 2xx 才视为发送成功。失败时服务端删除本次未消费挑战并返回通用错误。
- 不允许适配器把验证码、邮件正文、收件人或供应商凭据写入日志。

当前主仓库尚未配置 `MAO_EMAIL_DELIVERY` Service Binding，也没有配置真实邮件供应商密钥。因此真实环境发送接口会明确返回 `EMAIL_DELIVERY_NOT_CONFIGURED`，不会假装邮件已发送。后续需单独选择可用供应商、建立隔离的发送 Worker 并接入 Service Binding；不应把供应商密钥放入源码或前端。

邮箱绑定与一人一码能提高账号归属可追溯性，并阻止邀请码被重复激活；它们**不能单独阻止用户主动分享密码或转售整个已激活账号**。不得把本阶段描述为彻底防二传。后续如需加强，需要另行设计设备数量/会话管理、账号转移审批、购买凭证与申诉流程，并评估误伤正常换机的风险。

## 不在本阶段实现

- 社交媒体 ID 归属验证：公开昵称/ID 不能证明账号所有权；待选定平台 OAuth 或官方验证机制后再实现。
- 购买、订单和商业授权核验：邀请码继续作为当前应用激活门槛，本任务不改支付或销售流程。
- 正式域名切换、生产身份数据迁移、生产邮件发送和 QA 发布：均不在本 PR 授权范围内。
