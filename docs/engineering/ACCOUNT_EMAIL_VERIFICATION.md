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

## 已登录账号变更邮箱

本地账号模式提供以下同源接口：

1. `POST /api/accounts/email/change/send`：必须持有当前有效账号会话；邮箱必须是支持的 QQ 邮箱地址。服务端检查邮箱是否已绑定其他账号，并按邮箱、来源 IP、账号分别限流。
2. `POST /api/accounts/email/change/confirm`：提交同一邮箱与 6 位验证码。服务端在一个 SQLite 事务中核验并消费单次挑战，再更新邮箱与验证时间；错误码最多 5 次，验证码仍为 5 分钟有效。
3. 新邮箱只有在验证码核验成功后才会替换旧邮箱；失败、过期、已被其他账号绑定或账号状态变化均保留原邮箱。
4. 委托身份/统一账号模式不在预览数据库写入中心邮箱。预览 Worker 只有在中心 `/api/accounts/me` 明确返回 `capabilities.emailChange: true` 时，才通过受信任的 Worker Service Binding 将发送/确认请求代理到中心 `/api/accounts/email/change/send` 与 `/confirm`；验证码、唯一性检查和邮箱更新都由中心账号服务执行。能力未开放或中心路由不可用时，界面保持只读并返回明确错误。

## 邮件发送适配器契约

使用 Cloudflare 原生 Email Sending Workers Binding，不再引入额外的邮件代理 Worker、第三方 API Token 或供应商密钥。

Wrangler 配置：

```jsonc
{
  "send_email": [
    {
      "name": "EMAIL",
      "allowed_sender_addresses": ["no-reply@mail.mao520.com"]
    }
  ],
  "vars": {
    "MAO_EMAIL_FROM": "no-reply@mail.mao520.com"
  }
}
```

发送调用：

- 使用 `env.EMAIL.send({ from, to, subject, html, text })`。
- 发件地址固定为 `no-reply@mail.mao520.com`，显示名称固定为 `Mao`；信内落款为 `Mao.`。
- 发件域 `mail.mao520.com` 必须先在 Cloudflare Email Sending 完成域名接入和 DNS 验证。
- Cloudflare 发送子域的 `preview_enabled` 已关闭，避免在 Email Sending 活动日志中预览含验证码的邮件正文。
- 只有原生 binding 返回非空 `messageId` 才视为发送已被 Email Service 接受；失败时服务端删除本次未消费挑战并返回通用错误。
- 不记录验证码、邮件正文、密码、收件人或会话令牌。

### 免费计划的真实限制

当前 Cloudflare Email Sending 账户的实时配置为 `recipient_mode: verified_only`，没有可用的通用发送额度。Workers Free 只能向 Cloudflare 账户中已验证的目的地址发送；向任意 QQ 邮箱发送验证码需要 Workers Paid。已验证目的地址发送免费，且不计入月度额度。

因此，本阶段可以在免费计划上完成域名接入、绑定接入、模拟测试和向已验证收件地址的真实投递测试；但**不能把免费计划描述为已经支持任意新用户 QQ 邮箱自助注册**。若要开放给任意 QQ 邮箱，需要负责人另行确认升级费用。当前不自动升级、不产生付费操作。

要进行免费真实收件测试，需在 Cloudflare Dashboard 的 Email Service → Email Routing → Destination Addresses 中添加测试邮箱，并由邮箱持有人打开 Cloudflare 发出的确认邮件完成验证。此步骤只把该邮箱加入 Cloudflare 账户的已验证目的地址，不会创建 MAO 账号；MAO 自己的 6 位验证码仍由本 Worker 发送。

本地 Workerd 测试使用 Wrangler 的本地 Email Sending 模拟模式：会生成模拟消息并返回测试 messageId，不会发出真实邮件。真实收件验证必须使用 Cloudflare Email Sending 中已验证的目的地址，并在授权的 QA 流程中完成。

邮箱绑定与一人一码能提高账号归属可追溯性，并阻止邀请码被重复激活；它们**不能单独阻止用户主动分享密码或转售整个已激活账号**。不得把本阶段描述为彻底防二传。后续如需加强，需要另行设计设备数量/会话管理、账号转移审批、购买凭证与申诉流程，并评估误伤正常换机的风险。

## 不在本阶段实现

- 社交媒体 ID 归属验证：公开昵称/ID 不能证明账号所有权；待选定平台 OAuth 或官方验证机制后再实现。
- 购买、订单和商业授权核验：邀请码继续作为当前应用激活门槛，本任务不改支付或销售流程。
- 正式域名切换、生产身份数据迁移、生产邮件发送和 QA 发布：均不在本 PR 授权范围内。
