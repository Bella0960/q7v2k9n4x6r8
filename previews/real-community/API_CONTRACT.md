# 真人社区 API 与数据契约（草案）

## 1. 身份与进入方式

- 复用现有 MAO 账号身份与 MAO_SESSION 会话，不创建第二套用户名/密码系统。
- 先由现有账号入口确认用户已登录、账号状态为 active；账号未登录或失效时先走现有登录流程。
- 真人社区邀请码是独立于 MAO 注册邀请码的第二层授权。不可把 /api/accounts/invites/redeem 当作社区入口验证接口，也不能让社区口令创建 MAO 账号。
- 入口验证建议：POST /api/community/invites/redeem，请求仅含 { code }。服务器从已验证会话取得 accountId，对邀请码做哈希、限速、有效期/撤销/目标成员/使用次数检查，并在同一 SQL 事务中原子消费邀请码、创建社区成员关系。
- 邀请码不可明文存储或写入日志；错误提示不泄露该码属于哪个用户；浏览器不得自行决定 accountId、管理员身份或邀请码剩余次数。
- GET /api/community/me 返回当前账号的社区成员状态和可用权限。未获邀请返回明确的 COMMUNITY_INVITE_REQUIRED，失效账号、撤销成员和封禁成员均 fail-closed。

## 2. 数据边界

所有真人社区数据使用独立表与独立 API 命名空间，不读写 AI 论坛的 forum_posts、forum_config 或角色模拟评论。

建议新增表（实际迁移需单独审查）：

- community_members：account_id 唯一外键、状态、昵称/头像引用、简介、加入时间、隐私设置。
- community_invites：token_hash、创建者、目标账号（可选）、max_uses、used_count、expires_at、revoked_at；消费需原子更新。
- community_posts：作者账号、标题、正文、分类、状态、pinned、featured、created_at、updated_at、deleted_at。
- community_comments：帖子 ID、作者账号、父评论 ID、正文、状态、时间。
- community_reactions：账号、对象类型/ID、反应类型，唯一约束防重复。
- community_follows：关注者、被关注者、状态与创建时间。
- community_reports：举报者、对象类型/ID、原因、处理状态、处理管理员与时间。
- community_blocks：屏蔽者与被屏蔽者，双向读取策略由服务端统一执行。
- community_conversations / community_messages：会话参与者、消息内容、发送者、游标和撤回/删除状态。
- community_resources：对象存储 key、文件名、MIME、字节数、上传者、审核状态、下载权限；数据库只存元数据，不存二进制 Blob。

所有写入操作都必须从服务端会话推导当前账号。不得信任请求体中的作者 ID、角色、置顶标记、精华标记、审核状态或文件所有权。

## 3. API 面

| Method | Path | 用途 |
|---|---|---|
| POST | /api/community/invites/redeem | 验证并消费社区邀请码 |
| GET | /api/community/me | 当前成员状态/权限 |
| GET | /api/community/posts | 游标分页；sort=latest/hot/following，可筛选 topic |
| POST | /api/community/posts | 创建帖子；作者从会话确定 |
| GET | /api/community/posts/:id | 读取帖子与可见评论 |
| PATCH | /api/community/posts/:id | 作者编辑；管理员可修改管理字段 |
| DELETE | /api/community/posts/:id | 软删除，不直接物理删除审计记录 |
| POST | /api/community/posts/:id/comments | 创建评论/回复 |
| PUT/DELETE | /api/community/posts/:id/reaction | 点赞/取消点赞 |
| PUT/DELETE | /api/community/posts/:id/favorite | 收藏/取消收藏 |
| POST | /api/community/members/:id/follow | 关注/取消关注 |
| GET | /api/community/resources | 资源目录与权限过滤 |
| POST | /api/community/resources/upload-ticket | 获取短时、单对象上传授权 |
| POST | /api/community/resources/complete | 服务端核对对象元数据、归属与审核状态 |
| GET | /api/community/messages | 按会话和游标读取消息 |
| POST | /api/community/messages | 发送消息；校验会话成员与联系权限 |
| POST | /api/community/reports | 举报帖子、评论、成员或资源 |
| PUT/DELETE | /api/community/blocks/:id | 屏蔽/解除屏蔽 |
| POST | /api/community/admin/posts/:id/pin | 管理员置顶/取消置顶 |
| POST | /api/community/admin/posts/:id/feature | 管理员精华/取消精华 |
| GET | /api/community/admin/reports | 管理员待处理举报 |
| POST | /api/community/admin/reports/:id/resolve | 管理员处理举报 |

以上是接口契约，不表示这些 API 已实现。

## 4. 帖子规则

- 默认排序最新；热门排序使用有界时间窗与服务端计算，不信任客户端提交的热度。
- 置顶与精华是不同管理字段；只有具备相应社区管理权限的账号可以修改。
- 普通作者只能编辑/软删除自己的内容；管理员操作写审计记录。
- 评论支持父评论 ID，回复深度应限制为一层或两层，避免无限嵌套。
- 话题、标题、正文、文件名均作为纯文本处理；渲染时转义，不执行用户 HTML。
- 图片/文件必须经过类型、大小、内容签名和审核检查；下载前再次核对成员资格和资源状态。

## 5. 私信与成员安全

- 默认关闭陌生人直接私信；首版只允许互相关注成员，或经接收方明确接受的消息请求建立会话。
- 屏蔽后双方不能新建会话或继续发送消息；举报流程保留必要的审核证据。
- 不公开邮箱、手机号、真实位置、账号内部 ID 或登录会话信息。
- 对注册、邀请码验证、发帖、评论、关注、消息和文件上传设置服务端速率限制。
- 管理员操作、封禁、解封、置顶、精华、删除/恢复均写入不可由普通成员修改的审计记录。
- 社区成员年龄与隐私政策尚需在正式开放前明确；不得把“邀请制”误当作内容审核或陌生人安全的替代品。

## 6. 文件与实时消息基础设施

- 当前 wrangler.jsonc 中存在 CLOUD_DB SQLite Durable Object，但未配置对象存储 binding。真实文件分享需要先决定并配置对象存储（例如 R2），制定大小/MIME 限制、保留周期、病毒/内容检查和下载授权；不能把大文件写入 Durable Object SQLite、localStorage 或 forum_posts。
- 实时消息可在确认当前 Worker 路由、Durable Object 生命周期与 WebSocket 约束后再实现。第一阶段接口应使用游标读取和幂等消息 ID，避免离线/重试重复；不能把当前样机的本地消息列表称为实时聊天。
- 不在此分支添加 Worker 数据库迁移、对象存储 binding、生产变量或线上路由；后端实现单独任务、独立测试、独立审查。

## 7. 与 MAOMAO 的最终接入边界

- 当前样机路径：previews/real-community/，不增加桌面图标，不修改社区选择页面。
- 最终接入时由现有社区选择页面增加一个口令输入处理器；服务端验证成功后导航到正式真人社区入口。无效、过期、撤销或无成员资格均留在原页面并提示，不暴露社区内容。
- 正式页面采用 MAOMAO 现有论坛视觉规范；白色主题默认不变，夜间模式是用户主动选择的可选主题。
- AI 论坛及其帖子、评论、角色身份、存储键和路由保持原样，不做迁移、不混流。
