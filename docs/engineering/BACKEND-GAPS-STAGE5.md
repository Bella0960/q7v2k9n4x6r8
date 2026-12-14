# 第五阶段 · 三项后端能力核对与最小方案

- 核对基线：`e87e95b3d3a06519997313618357cbd96f5ef65c`（`integration/mao-inc16-w1`）
- 核对方式：只读阅读 `worker/lib/app.js`、`worker/lib/store.js`、`worker/lib/account-auth.js`、
  `worker/lib/scheduler*.js`、`worker/migrations/*`、`shared/js/cloud-push-client.js`
- 本轮结论：**未修改任何 Worker / 数据库 / 生产接口代码**。需要新增的部分只出方案，等总控批准。

---

## 01 角色可联系时段：已完整接通，不需要新增后端

| 层 | 证据 | 状态 |
| --- | --- | --- |
| 数据表 | `0002_autonomy_metadata.js`：`character_schedules(user_id, character_id, time_zone, schedule_json, updated_at)` | 已有 |
| 存储方法 | `store.js:784 setCharacterSchedule()`（`ON CONFLICT` upsert，带设备撤销校验）、`store.js:802 getCharacterSchedule()` | 已有 |
| HTTP | `app.js:2361`：`GET/PUT /api/characters/{id}/schedule`，处理函数 `getCharacterSchedule` / `setCharacterSchedule`（2032 / 2045 行） | 已有 |
| 入参校验 | `app.js:178 validateScheduleInput()`：状态只允许 `active / busy / asleep / away`，窗口 `startMinute / endMinute`，`active` 必填（空数组＝不许主动活动），序列化 > 4000 字节返回 `413 SCHEDULE_TOO_LARGE` | 已有 |
| 共享策略 | `app.js:13` 直接 import `shared/js/phone/character-schedule-policy.js`，前后端同一套时区与窗口判定 | 已有 |
| 前端 | `cloud-push-client.js:1561-1570` 有完整的时区 / 活跃 / 忙碌 / 睡眠 / 外出控件与 `roleScheduleSave` 保存链路 | 已有 |

结论：这一项**属于"已有能力直接接通"，不新建接口、不改表**。
剩余工作只有真实生效验证：在真机上保存一组作息，观察主动联系是否按窗口被抑制/放行。
本轮无法连接生产云端做真实触发（无凭据），登记为 **NOT VERIFIED**。

---

## 02 邮箱改绑：缺 HTTP 层与验证流程，需要新增（待批准）

现状：

- 账号只支持 QQ 邮箱，且只在注册 / 激活阶段使用：
  `/api/accounts/register`、`/api/accounts/enrollment/register`、
  `/api/accounts/enrollment/email-verification/send`、`/api/accounts/enrollment/activate`。
- 底层已有 `store.js:3162 updateMaoAccountEmail(accountId, email, now)`：
  会把 `qq_email` 改掉并**清空 `qq_email_verified_at`**。但全仓库**没有任何调用点**，也没有暴露成接口。
- 唯一性来自局部唯一索引：
  `idx_mao_verified_qq_email ON mao_accounts(qq_email) WHERE qq_email_verified_at IS NOT NULL`
  —— 只约束"已验证"的邮箱，因此改绑时先后顺序必须写清楚。
- 验证挑战表 `mao_email_verification_challenges`（0017）可直接复用；审计表 `mao_account_audit` 已存在。

### 最小变更清单（4 处，全部在 worker 内，不动现有路由）

1. `worker/lib/account-auth.js`：新增 `sendEmailRebindCode()` / `rebindEmail()` 两个处理函数，复用
   `createEmailVerificationCode()`、TTL 5 分钟、15 分钟窗口限流、`selectVerificationEmailDelivery()`。
2. `worker/lib/app.js`：新增两条路由（现有路由表末尾追加，不改既有分支）
   - `POST /api/accounts/email/rebind/send`，body `{ "email": "新QQ邮箱" }`
   - `POST /api/accounts/email/rebind`，body `{ "email": "新QQ邮箱", "code": "6位验证码", "password": "当前密码" }`
3. `worker/lib/store.js`：新增 `consumeEmailRebindChallenge()`（校验 code_hash / attempts / consumed_at），
   其余复用 `updateMaoAccountEmail()`。
4. `worker/migrations/0021_mao_email_rebind.js`：只加一列
   `ALTER TABLE mao_email_verification_challenges ADD COLUMN purpose TEXT NOT NULL DEFAULT 'enrollment'`
   —— 用来区分"注册验证"和"改绑验证"，避免两类验证码互相消费。

### 接口契约

`POST /api/accounts/email/rebind/send`

- 权限：`mao_account_sessions` 有效会话（`authenticateAccount`），且账号 `status='active'`
- 成功：`{ "sent": true, "expiresIn": 300 }`
- 失败：`400 INVALID_EMAIL`（非 QQ 邮箱）、`401 SESSION_REQUIRED`、`429 EMAIL_VERIFICATION_RATE_LIMITED`、
  `503 EMAIL_DELIVERY_NOT_CONFIGURED`、`503 EMAIL_DELIVERY_FAILED`

`POST /api/accounts/email/rebind`

- 权限：同上；额外要求 body 里的 `password` 与当前 `password_hash` 校验通过
- 处理顺序（关键）：
  1. 校验密码 → 2. 消费验证码 → 3. 检查新邮箱是否已被其他账号验证
     （`SELECT id FROM mao_accounts WHERE qq_email=? AND qq_email_verified_at IS NOT NULL AND id<>?`）
     → 4. `updateMaoAccountEmail()` 写新邮箱并把 `verified_at` 置空 → 5. 立即把 `verified_at` 置为当前时间
     → 6. 写 `mao_account_audit(action='email_rebind')` → 7. 吊销该账号其他会话（可选，建议做）
- 成功：`{ "qqEmail": "新邮箱", "qqEmailVerified": true }`
- 失败：`400 INVALID_EMAIL` / `400 PASSWORD_INVALID` / `409 EMAIL_IN_USE`（含唯一索引冲突兜底） /
  `410 EMAIL_VERIFICATION_EXPIRED` / `400 EMAIL_CODE_INVALID` / `429 EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED` /
  `401 SESSION_REQUIRED` / `403 ACCOUNT_NOT_ACTIVE`
- 幂等：同一 code 只能成功一次（`consumed_at`）；重复提交返回 `409 EMAIL_ALREADY_REBOUND`

### 风险与未决

- `updateMaoAccountEmail()` 现有实现不检查唯一索引；若先写邮箱再置 `verified_at`，两步之间其他账号可能抢先验证同一邮箱。
  方案里用"步骤 3 预检 + 步骤 5 捕获 `SQLITE_CONSTRAINT` 回滚"兜底，需要总控确认是否接受这个权衡。
- 改绑后是否强制退出其他设备，需要产品口径。

---

## 03 上下文授权粒度：后端缺接口，需要新增（待批准）

现状：

- 前端已经在调 `GET/PUT /api/autonomy/context-sharing`（`cloud-push-client.js:444 / 451`），
  并缓存结果、清理本地待上传快照。
- **后端不存在这个路由**：`worker/` 全目录搜索 `context-sharing` 零命中，`app.js` 末尾
  `if (path.startsWith('/api/')) throw new ApiError(404, 'NOT_FOUND')`。
  → 现在的真实行为是 404，设置页的"上下文共享"开关无法生效。
- `cloud_role_context` 表（0020）存的是 `role_description` 等上下文内容本身，不是授权粒度。
- 现有授权只有一个总开关语义，没有 persona / worldbook / history / memory / crossCharacter 的细分。

### P0（建议先做，风险低）：把总开关补成真实接口

- `worker/migrations/0021_*.js`（可与 02 合并）新建表：

  ```sql
  CREATE TABLE IF NOT EXISTS user_context_sharing (
    user_id TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    granularity_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
  );
  ```

- `worker/lib/store.js`：`getContextSharing()` / `setContextSharing()`（upsert）
- `worker/lib/app.js`：

  | 方法 | 路径 | 权限 | 成功 | 失败 |
  | --- | --- | --- | --- | --- |
  | GET | `/api/autonomy/context-sharing` | 设备认证 | `{ "enabled": false }` | `401` |
  | PUT | `/api/autonomy/context-sharing` | 设备认证 | `{ "enabled": true }` | `400 INVALID_CONTEXT_SHARING`、`403 DEVICE_REVOKED` |

- `granularity_json` 先留空对象 `{}`，不放任何默认授权，避免"粒度没实现却默默放开"。

### P1（需要所有者先定口径，暂不实施）：粒度细分

- 建议字段：`persona / worldbook / history / memory / crossCharacter` 各为布尔，缺省全部 `false`。
- 前置依赖：客户端 `shared/js/phone/` 下上下文快照的字段边界要先确认（现在 `context-snapshot` 是一整包），
  否则后端粒度开关与客户端实际上传内容会对不上。
- 隐私影响：一旦细分，等于对外承诺"关掉 memory 就不会上传记忆"，必须在客户端做真实裁剪并加测试，
  不能只改开关。

---

## 汇总

| 能力 | 现状判定 | 本轮动作 | 是否需批准 |
| --- | --- | --- | --- |
| 角色可联系时段 | 表 / 接口 / 校验 / 前端全齐 | 不改，只登记真机验证 | 否 |
| 邮箱改绑 | 只有 store 方法，无接口、无验证流程 | 出方案（4 处改动） | **是** |
| 上下文共享总开关 | 前端调用，后端 404 | 出方案（新表 + 2 条路由） | **是** |
| 上下文粒度细分 | 完全不存在 | 只列字段与前置依赖 | **是（且需先定隐私口径）** |

以上三项后端改动**均未执行**。等总控确认后再实施，实施时会单独开分支、单独真机验证，不与本轮设置页改动混在一起。
---

## 第六阶段更新（2026-12-14，豆包接管）

**1. 角色可联系时段：已从"登记"改为"V9 已接入"**

- 签收子页「角色聊天偏好」原本只有「允许角色主动联系」一个开关，没有作息编辑。
- 桥接层 `settings/js/v9-real-bridge.js` 在子页正文尾部注入默认收起的「可联系时段」折叠块，
  复用 `MaomaoCloud.getCharacterSchedule / setCharacterSchedule`（即
  `GET/PUT /api/characters/{id}/schedule`），不改签收原件、不改主视觉。
- 角色来源改为真实 `ai_custom_characters`（签收子页的角色下拉是静态示例，不能用于真实保存）。
- 真实浏览器验收（`visual-proof/_verify-v9-role-schedule.mjs`）：
  r1 按 GET 回填时区/允许/休息；切 r2 不残留 r1 值；跨午夜 22:00→06:00 提交结构正确；
  非法时间与缺必填均在前端拦截且零 PUT。`verdict=PASS`。
- 纯策略回归（`tests/character-schedule-policy.test.mjs` 7/7）覆盖时区换算、跨午夜、状态优先级、
  关闭语义、全局关压制角色开关、服务端按 `(user_id, character_id)` 隔离。
- 仍未验证：真实云端凭据下的实际主动联系投递（NOT VERIFIED，本地无授权网络环境）。

**2. 邮箱改绑：权限与默认拒绝补齐（仍是待批准方案）**

- 前置权限：`Authorization` 会话有效 + `mao_accounts.status='active'` + 当前密码复核；
  任一不满足直接 `401/403`，不做"先发码再校验"。
- 默认拒绝：新邮箱在写入前先查 `idx_mao_verified_qq_email` 占用；占用返回 `409 EMAIL_IN_USE`，不静默覆盖。
- 数据隔离：挑战记录按 `account_id` 作用域，消费时校验 `purpose='rebind'` 与 `consumed_at IS NULL`，
  一个验证码只能兑付一次；改绑成功写 `mao_account_audit`，并可选吊销其他会话。
- 失败语义与幂等保持第五阶段所列，不新增静默成功路径。

**3. 上下文共享：无授权即关闭（仍是待批准方案）**

- `GET /api/autonomy/context-sharing` 在能力未上线或记录不存在时返回 `enabled:false`，
  前端不得把"接口 404"显示成已开启；当前 V9「上下文授权」子页也保留"未接入真实 API"的提示。
- `PUT` 只接受布尔 `enabled`，缺省 `granularity_json='{}'`，不预置任何来源授权。
- 粒度细分必须在客户端做真实裁剪后才能上线，不能只改开关文案。

**4. 结论**

三项中只有「角色可联系时段」在本轮落地（前端接入 + 双端契约），邮箱改绑与上下文共享仍为方案态，
未修改 `worker/` 任何生产代码。

---

## 第七阶段细化（2026-12-14，交付准备）

状态：**仍为方案，未实施。** 本轮没有修改 `worker/`、没有新增路由、没有动数据库迁移。
两项都需要所有者批准后才进入实施；实施时单独开分支、单独验证，不与设置前端改动混在一起。

### A. 邮箱改绑（接口、契约、权限、测试）

#### A1 路由与请求

`POST /api/accounts/email/rebind/send`

```json
{ "email": "new@qq.com" }
```

`POST /api/accounts/email/rebind`

```json
{ "email": "new@qq.com", "code": "123456", "password": "当前密码" }
```

#### A2 权限边界

| 检查 | 失败语义 |
| --- | --- |
| 有效账号会话（沿用 `authenticateAccount`） | `401 SESSION_REQUIRED` |
| 账号 `status='active'` | `403 ACCOUNT_NOT_ACTIVE` |
| 当前密码复核（复用现有 KDF 校验） | `400 PASSWORD_INVALID`，且**不消耗验证码** |
| 挑战必须属于当前 `account_id` | 他人账号的码一律 `400 EMAIL_CODE_INVALID`（不泄露存在性） |
| 设备会话可选校验 | 被撤销设备 `403 DEVICE_REVOKED` |

不允许 body 里传 `accountId` 或 `userId`；一律从会话取。

#### A3 发送阶段（反枚举）

- 只接受与注册一致的 QQ 邮箱格式，否则 `400 INVALID_EMAIL`。
- 限流：同一账号 60 秒 1 次、15 分钟 5 次；同一 IP 15 分钟 20 次；超限 `429 EMAIL_VERIFICATION_RATE_LIMITED`。
- **不在发送阶段暴露邮箱是否已被占用**：即使占用也返回 `{ "sent": true, "expiresIn": 300 }`，
  否则接口会变成邮箱枚举器。占用检测放在兑付阶段。
- 验证码：6 位数字，存 `code_hash`，`purpose='rebind'`，TTL 300 秒，`attempts` 上限 5。
- 发新码时把同账号、`purpose='rebind'`、未消费的旧码置为已消费，保证只有最后一枚有效。
- 投递失败：`503 EMAIL_DELIVERY_FAILED`；未配置：`503 EMAIL_DELIVERY_NOT_CONFIGURED`。

#### A4 兑付阶段（顺序固定）

1. 会话 + `status='active'`
2. 密码复核（失败不消耗码）
3. 取挑战：`account_id` + `email` + `purpose='rebind'` + `consumed_at IS NULL`
4. 过期 → `410 EMAIL_VERIFICATION_EXPIRED`；尝试次数超限 → `429 EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED`
5. 码哈希比对失败：`attempts+1`，返回 `400 EMAIL_CODE_INVALID`
6. 占用预检：`SELECT id FROM mao_accounts WHERE qq_email=? AND qq_email_verified_at IS NOT NULL AND id<>?`
   → `409 EMAIL_IN_USE`
7. 事务内：写新邮箱、`qq_email_verified_at=now`、消费挑战、写审计
8. 捕获 `SQLITE_CONSTRAINT_UNIQUE` 兜底回滚 → `409 EMAIL_IN_USE`（并发窗口）
9. 成功后吊销该账号除当前会话外的其他会话（建议默认开启，需产品确认）

#### A5 数据契约

- `mao_email_verification_challenges` 增列：`purpose TEXT NOT NULL DEFAULT 'enrollment'`、`account_id TEXT`、`email TEXT`；
  索引 `(account_id, purpose, consumed_at)`。
- 审计 `mao_account_audit`：`action='email_rebind'`、`account_id`、`actor='self'`、`ip`、`user_agent`、
  `before`/`after` 存脱敏邮箱（如 `a***@qq.com`）。
- 幂等：同一码第二次提交返回 `409 EMAIL_ALREADY_REBOUND`；不复用"码已消费"与"邮箱已改"两种语义。

#### A6 错误码总表

`400 INVALID_EMAIL` / `400 PASSWORD_INVALID` / `400 EMAIL_CODE_INVALID` /
`401 SESSION_REQUIRED` / `403 ACCOUNT_NOT_ACTIVE` / `403 DEVICE_REVOKED` /
`409 EMAIL_IN_USE` / `409 EMAIL_ALREADY_REBOUND` /
`410 EMAIL_VERIFICATION_EXPIRED` / `429 EMAIL_VERIFICATION_RATE_LIMITED` /
`429 EMAIL_VERIFICATION_ATTEMPTS_EXCEEDED` / `503 EMAIL_DELIVERY_FAILED` / `503 EMAIL_DELIVERY_NOT_CONFIGURED`

#### A7 测试方案

- 单元：邮箱格式；码格式；过期；尝试次数；`purpose` 隔离（注册码不能用于改绑）。
- 集成：成功改绑；错密码不消耗码；码重放；用他人账号的码；邮箱被占用；两账号并发改同一邮箱（唯一索引兜底）；限流。
- 安全：发送阶段不泄露占用；密码校验先于码校验；改绑后旧会话被吊销。
- 回归：改绑后能登录、能收信；旧邮箱不再作为登录标识。

---

### B. 上下文共享（接口、撤销、隔离、测试）

#### B1 P0 总开关

表：

```sql
CREATE TABLE IF NOT EXISTS user_context_sharing (
  user_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  granularity_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
```

| 方法 | 路径 | 权限 | 成功 | 失败 |
| --- | --- | --- | --- | --- |
| GET | `/api/autonomy/context-sharing` | 设备认证 | `{ "enabled": false, "granularity": {}, "version": 0, "source": "default" }` | `401` |
| PUT | `/api/autonomy/context-sharing` | 设备认证 + 设备未撤销 | `{ "enabled": true, "granularity": {}, "version": 1 }` | `400 INVALID_CONTEXT_SHARING`、`403 DEVICE_REVOKED`、`409 STALE_VERSION` |

- **默认拒绝**：无记录、能力未上线、数据库不可用时都返回 `enabled:false`，不返回 404，不让前端把错误显示成开启。
- `PUT` 只接受布尔 `enabled` 与可选 `granularity` 对象；未知字段、非布尔一律 400。
- 关闭时强制 `granularity_json='{}'`，并清空该用户待上传的上下文快照队列（避免关掉后仍有在途数据）。
- `version` 每次写递增；客户端带旧 `version` 写入返回 409，防止多设备互相覆盖。

#### B2 P1 粒度细分（前置依赖未满足前不上线）

- 字段：`persona / worldbook / history / memory / crossCharacter`，全部默认 `false`。
- 服务端二次校验：请求体按段提交，未授权段非空 → `403 CONTEXT_SCOPE_DENIED`；不能只靠客户端开关。
- 客户端必须先做真实裁剪（当前 `context-snapshot` 是一整包），并补测试；
  否则"关掉 memory 仍上传记忆"属于隐私违约，禁止上线。
- 角色隔离：快照键 `(user_id, character_id)`；`crossCharacter` 只允许同一用户下的角色，
  跨账号一律拒绝；`user_id` 只从会话取。

#### B3 撤销语义

- 用户关开关 → 立即停止新上传；删除待上传队列；保留已生成的历史快照还是同步删除，需要产品口径（建议提供"同时删除已共享内容"选项）。
- 设备被撤销 → 该设备后续 `GET/PUT` 返回 `403 DEVICE_REVOKED`。
- 会话失效 → `401`，不回退到默认开启。

#### B4 测试方案

- 默认拒绝：无记录 / 接口异常 → `enabled:false`。
- 开关往返：开 → 关 → 再开，刷新后状态一致，`version` 单调递增。
- 部分粒度：只开 `persona` 时上传含 `memory` → 403；关掉 `memory` 后客户端不再带该段。
- 撤销：关闭后队列被清空，不再产生新上传。
- 隔离：A 账号不能读写 B 账号；角色 A 的快照不能挂到角色 B。
- 并发：两台设备用同一旧 `version` 写入，只有一台成功，另一台 409。

---

### C. 实施顺序与批准点

1. 所有者批准 A、B 的接口与错误码。
2. 先做 A（邮箱改绑），因为它只影响账号自身；再做 B 的 P0 总开关。
3. B 的 P1 粒度必须等客户端裁剪完成并通过测试后再开。
4. 每一步单独分支、单独 QA，不与前端设置或视觉改动混提。

未批准前，前端保持现状：邮箱改绑表单不接线；上下文共享显示"未接入真实 API"，不虚报开启。