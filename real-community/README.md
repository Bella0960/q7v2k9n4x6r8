# 真人社区独立模块

本目录是 MAOMAO 真人社区的独立前端，不复用 AI 论坛的帖子、用户、消息或权限数据，也不修改 `forum/` 现有页面的视觉和交互。

## 页面

- `/real-community/index.html`：邀请码入口、真人帖子流、分类、评论、图片和文件附件、成员搜索、关注、私信、个人资源库。
- `/admin/real-community.html`：管理员邀请码生成、举报处理、帖子管理、成员管理。由 Worker 的 `/admin/*` 页面权限门禁保护。
- `/real-community/admin.html`：兼容跳转页，跳转至受保护的管理员页面。

成员首次进入时输入邀请码；已经加入的成员重新打开页面时，前端通过 `GET /api/community/me` 恢复成员状态，不要求重复使用邀请码。

## API 范围

- 邀请：`POST /api/community/invites/redeem`、管理员 `POST /api/admin/community/invites`
- 成员：`GET /api/community/me`、`GET /api/community/members`、关注/屏蔽关系
- 帖子：`GET|POST /api/community/posts`、`GET|POST /api/community/posts/:id/comments`
- 互动：点赞、收藏、举报
- 图片：`POST /api/community/media`、`GET|DELETE /api/community/media/:id`
- 文件：`GET|POST /api/community/files`、`GET|DELETE /api/community/files/:id`
- 私信：会话、消息、已读游标；实时连接 `GET /api/community/conversations/:id/live`
- 管理：邀请码创建、举报列表、帖子列表、成员列表及对应 PATCH 管理操作

所有成员 API 都在 Worker 中校验 MAO 登录身份和真人社区成员状态；管理员列表与管理操作要求现有 `super_admin` 权限。

## 存储与限制

- SQLite 迁移：`0017_real_community` 至 `0021_real_community_files`。
- 私有对象存储 binding：`COMMUNITY_MEDIA`，供图片和文件共用；不配置公开桶访问。
- 图片：JPEG、PNG、GIF、WebP，单张最多 5 MB；帖子最多关联 6 张。
- 文件：PDF、TXT、MD、CSV、RTF、DOCX、XLSX、PPTX；单个最多 10 MB，每个成员最多 100 个文件、累计最多 100 MB。下载响应强制 attachment。
- 私信实时推送：独立 `CommunityRealtime` Durable Object，按会话 ID 分区。浏览器 WebSocket 握手先经过 Worker 会话、成员和会话参与权限校验；客户端保留轮询回退。

## 部署前置条件

当前 Wrangler 配置声明以下 R2 bucket，必须在对应 Cloudflare 账户启用 R2 并创建桶后才能做真实上传验收：

- `mao520-real-community-media`
- `mao520-real-community-media-preview`

`CommunityRealtime` 使用 SQLite-backed Durable Object 新类迁移。#634 精确提交 `cfc3db072f9d9dae5d8e84a83ec60f8bc1e4c818` 的 Cloudflare 预览构建 `bfc267e7-bd64-46a0-889d-d50a1dc9a7f5` 已通过静态构建，在部署步骤收到 Cloudflare 10097，要求免费计划使用 `new_sqlite_classes`。此迁移从未在该预览部署成功，保留原迁移标签，修正新类类型。

R2 是独立的外部前置条件。Cloudflare 列桶接口返回 403/10042，需要所有者在 **Cloudflare Dashboard → Storage & databases → R2 → Overview** 完成 R2 开通。之后经独立授权，只在唯一 QA 流程绑定隔离的私有测试桶，验证上传、下载、成员和会话隔离以及权限撤销。生产桶与生产部署各自等待授权。

## 当前未做的事

- 社区选择页路由待确认。`/forum/forum-settings.html` 是 AI 论坛主题设置，`/forum/forum.html` 是现有 AI 论坛首页，`/real-community/index.html` 是独立邀请码页面。已有首页和主题设置均没有真人社区选择功能。定位到指定选择器后应通过现有兑换 API 服务端验证，再导航到独立页面。邀请码应随 POST 请求提交。
- 尚未在真实 Cloudflare R2 桶上上传/下载验收。
- 尚未合并、部署或发布到 QA；本 PR 保持 Draft，原 AI 论坛保持不变。

## 回归

`tests/real-community-interactions.test.mjs` 覆盖 SQLite/API、邀请、互动、私信、媒体、文件、评论、成员目录和管理权限。`tests/real-community-realtime.test.mjs` 覆盖 Durable Object 广播、消息写入后广播及实时路由身份门禁。

专用 GitHub Actions 运行真实 SQLite 测试、内联脚本语法检查、静态资源构建和 Worker Wrangler dry-run。
