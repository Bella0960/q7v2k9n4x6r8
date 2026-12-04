# CORE-INTEGRATION-002 整合候选

基线 main f314fc22，账号 #622 d685a5ab，社交 #623 0b56886a。新候选保持独立。R90 #620 b8552b4a、R91 #621 6cb49c0d 各自保留。Git 三方试合发现旧候选的账号、社交 Worker、SW 和共享页面存在历史文件冲突。后续在发布协调候选上保留 R90/R91 UI 和源基线，按文件吸收本 PR 差分，并重新跑联合验收。

| 范围 | 候选行为与验证 |
| --- | --- |
| 账号 | 复用 #622 的邀请码、QQ 邮箱注册及委托身份。邮箱适配默认保持原生 Cloudflare。选择 Resend 时只用该服务及固定 API 端点，短超时和幂等重试保留既有验证码限频与失效规则。只跑合成邮件。 |
| 真人 | 统一 createApp 负责来源、会话及账号页上下文。应用迁移 0018_mao_social_encrypted 与 0019_mao_social_push_consent。真实 Workerd/SQLite 和双 Chromium 账号通过双方同意、001 审批、二维码、双向密文、离线恢复、回执、举报、拉黑、停用和到期拒绝。媒体密文使用 Node WebCrypto/SQLite 用例。 |
| 推送 | 复用 VAPID 与设备订阅。独立同意绑定当前账号、设备、订阅版本和会话。调度发送前重查同意、撤销、订阅和好友代次。页面接收通用通知，点击后由当前账号解析随机事件 ID。委托预览目前禁止发送，须先有可实时校验中央会话撤销的后台接口。客户端还缺启用控件，移动端锁屏、到达、退订及切号全链待验。 |
| 云端 | 当前主线仍由前台设备完成模型生成。服务端生成、经过授权的角色最小上下文同步、冲突恢复和全程无前台验收待完成。 |
| 生产边界 | 现有 app 网关的 MAO_APP_BACKEND 指向 QA Worker。目标配置差分是将 app 网关的同名服务绑定指向经批准的生产应用 Worker，QA 域继续指向其自身 Worker。生产应用绑定独立 CLOUD_DB、生产身份权威和专属推送配置。域名与资源由所有者批准后切换，禁止自动复制数据库或密钥。 |

邮箱实测所需操作：选择 Resend 后验证发件域，给隔离注册权威设置 MAO_EMAIL_PROVIDER=resend 与 MAO_EMAIL_FROM，把发送权限的 MAO_EMAIL_API_KEY 作为 Worker secret 注入。获准后用一个本人控制的 QQ 测试邮箱跑收件及注册。QQ 平台账户归属需另接官方授权。回滚时关闭社交开关即可停止路由和调度，保留迁移和密钥数据。


## CORE-CLOSEOUT-005 — isolated connection plan (not applied)

- Keep the application Worker and the authoritative account Worker on distinct Durable Object SQLite namespaces. Existing `MAO_IDENTITY_AUTHORITY` Service Binding stays the authority path; `MAO_IDENTITY_MODE=delegated_preview` and `MAO_IDENTITY_AUTHORITY_MODE=existing_worker` are retained for isolated QA.
- Review and deploy the new authority endpoint on the isolated identity Worker only through the approved identity release process. Set `MAO_BACKGROUND_IDENTITY_ISSUER=true` there; install one newly generated, separate `MAO_BACKGROUND_IDENTITY_SECRET` in the isolated authority and isolated app via Worker secret management. Do not copy production secrets or put values in the repository. Missing/mismatched secret, revocation or unavailable authority fails closed. Keep the role executor disabled until the authority test passes.
- On isolated QA application Worker only, connect approved AI binding `AI`, a supported `MAO_CLOUD_ROLE_MODEL`, existing VAPID keypair/subject, scheduler variables and existing Cron; leave `MAO_CLOUD_ROLE_EXECUTOR` disabled until acceptance. Configure mail on isolated authority using existing single-provider selection. Verify actual QQ receipt with an owner-controlled test address and actual browser/lock-screen delivery separately from synthetic tests. No paid service activation or production deployment authorized.
- Production isolation: create/reuse a production application Worker with its own CLOUD_DB namespace, separate production identity binding and production-scoped credentials. Only after backup/restore and exact production candidate validation may the app gateway binding `MAO_APP_BACKEND` switch to that approved production Worker. Keep QA gateway targeting its isolated app; never repoint either gateway during this task. Rollback uses prior approved Worker binding and disables background issuer/executor; no database copy or deletion.

### CORE-JOINT-018 isolated preview configuration review

- Read-only live inspection confirmed the existing preview application's identity Service Binding targets `maomao-identity-core`, and the two Workers use different Durable Object namespaces. The application has an AI binding, a five-minute Cron and configured VAPID. Preview reports the initialized isolated identity authority is ready. The expected founder is stored as a secret and its value was not inspected.
- The isolated authority has no visible email delivery binding or configured provider credentials. Reuse the existing mail provider if available to this isolated authority. For native delivery bind `EMAIL`; for the existing Resend adapter configure `MAO_EMAIL_PROVIDER`, `MAO_EMAIL_FROM` and the corresponding secret `MAO_EMAIL_API_KEY` only on the isolated authority. Confirm an actual QQ test delivery after owner authorization.
- The isolated app and authority lack the paired `MAO_BACKGROUND_IDENTITY_SECRET` binding. The authority lacks `MAO_BACKGROUND_IDENTITY_ISSUER`, and the app lacks `MAO_CLOUD_ROLE_MODEL` and `MAO_CLOUD_ROLE_EXECUTOR`. Prepare those on their respective isolated Workers. Keep the executor off until the paired secret, authority revocation, and owner-approved model selection have been validated. No production bindings are involved.
- Two isolated browser profiles verify the cloud inbox can recover on reconnect, retain acknowledged messages locally after reload, reject stale context writes and revoked devices, and keep the second account's outbox empty. Bulk synchronization of ordinary chat history and browser-local data is a separate storage contract tracked in DATA-009. Retain the existing encrypted backup/export flow while its data scope and merge policy are decided.
