# MAOMAO 第四轮架构审计 01：总览与模块职责

- 审计基线：`dd71b1083f2bb642b11d00a9087d0fc7ea4f054a`
- 施工分支：`codex/inspect-life-core-1218`
- 审计方式：全仓静态扫描 + 查手机/账号/存储/AI/世界书/记忆核心链路人工读码。
- 扫描规模：939 个 `.html/.js/.mjs` 文件，147 个 HTML；其中包含 `docs/`、`previews/` 等非运行入口，不能全部视为生产页面。机器清单见 [`generated-inventory.json`](./generated-inventory.json) 与 [`generated-inventory.md`](./generated-inventory.md)。

> 结论边界：本轮先建立全量入口、存储键和全局接口清单，并对 P0 相关的查手机、账号、上下文、存储、AI、世界书、记忆链路做代码级追踪。其余应用若只确认了 HTML 入口，会明确标为“入口/UI 已确认，业务闭环未在本轮逐页验收”，不把页面存在表述成完整后端能力。

## 1. 全项目架构总图（当前真实形态）

```text
┌──────────────────────────────────────────────────────────────┐
│ 多页静态前端（Vite MPA；根 index.html 桌面 + 各应用目录 HTML） │
└───────────────┬──────────────────────────────┬───────────────┘
                │                              │
   ┌────────────▼────────────┐     ┌────────────▼─────────────┐
   │ 页面级经典脚本/模块脚本  │     │ PWA / Service Worker     │
   │ chat、wallet、inspect…  │     │ 缓存、发布戳、导航回退    │
   └────────────┬────────────┘     └──────────────────────────┘
                │
                ▼
┌──────────────────────────────────────────────────────────────┐
│ shared/js/phone 公共层                                         │
│ PhoneStorage · PhoneAPI · PhoneContext · AccountGuard         │
│ RoleWorldbookBindings · MemoryRecall · Repository 基类        │
│ Chat/Group/Worldbook/Media/Settings 等 Repository              │
└───────┬──────────────────┬──────────────────────┬─────────────┘
        │                  │                      │
        ▼                  ▼                      ▼
 localStorage /      IndexedDB 媒体与       可选 Cloudflare Worker
 phone_data_v2       大对象/备份/字体等      账号注入、云推送、代理
```

查手机当前不是独立微应用，而是“手机壳 HTML + `inspect-feature.js` 单体剧情状态 + 若干增强脚本”的组合。第四轮新增的 `inspect-phone/life/` 是其角色生活领域核心，不替代聊天引擎，也不直接接管旧板块渲染。

## 2. 应用模块职责表

| 模块 | 已确认入口/代码路径 | 当前职责与数据线索 | 真实业务状态 | 主要风险 |
|---|---|---|---|---|
| 手机桌面 | `index.html`、`desktop/widgets.html`、桌面脚本与 `tests/desktop-all-apps.browser.mjs` | 应用分页、Dock、组件和入口导航；第三轮已遍历 32 个入口 | 入口与导航有浏览器测试；桌面业务数据深度需按组件继续核 | 入口数量多，部分应用仍是独立页面或演示数据 |
| 聊天 | `chat/chat/chat.html`、`chat-detail.html`、`chat-settings.html`；`shared/js/phone/chat-*.js` | 单聊、群聊、消息策略、原子写入、上下文、图片、通话等 | 已有大量契约/浏览器测试和真实聊天存储；本轮禁止重写 | 历史模块多、兼容分支多，改动需最小化 |
| 短信 | 未发现独立 `sms*.html` 或 `sms/` 目录 | 查手机剧情内有短信式联系人/消息展示；不能等同于系统短信应用 | 未发现独立短信业务模块 | 需求中的“短信联动”需先定义是复用聊天联系人还是查手机内记录 |
| 联系人 | `chat/contacts/contacts.html`、`npc-friends.html`、`real-friends.html`、`real-chat.html` | NPC/真实好友、扫码、关系与聊天入口 | 入口存在；关系契约分散在聊天/好友模块 | 查手机角色联系人与用户真实好友不是同一数据边界 |
| 朋友圈 | `chat/moments/moments.html`、`my-moments.html`；`moments`、`moments_notifications` 存储键 | 动态、通知、评论；查手机内另有虚构 moments section | 真实朋友圈与查手机虚构朋友圈双轨 | 同名概念容易串数据；跨应用事件需明确只读桥接或授权 |
| 查手机 | `inspect-phone/select.html`、`phone.html`；`inspect-feature.js`、`inspect-life-clock.js`、`inspect-native-view.js`、`inspect_interaction_bridge.js`、`inspect_account_guard.js`、`life/` | 选择角色、锁屏/授权、虚构角色手机、剧情板块、离线生活时钟、用户操作线索桥接；新增 Life Core | 旧剧情生成/手写保护/时钟联动可运行；Life Core 第一批已建并测试，尚未迁移旧板块 | 旧 `inspect_story_v1_*` 大对象与新领域服务并存，迁移不能破坏旧数据 |
| 小说工坊 | `novel/workshop.html`、`novel-editor.html`、`novel-bible.html`、`novel-continuity.html` 等 14 个 HTML | 独立工坊、作品/章节、读者回复、设定与连续性；第三轮有核心浏览器测试 | 第三轮已完成四页主流程测试 | 与角色/世界书联动仍需按接口审计 |
| 日记 | `diary/diary.html`、`diary-v19-hidden-functions-v4.html`；`diary-adapter` 测试 | 日记阅读、写作、隐藏功能、照片存储 `maomao_diary_photo_store_v1` | 早期阶段已移植并验收过主路径 | 与查手机备忘录是不同业务，不能合并成一张表 |
| 记忆空间 | `memory-space/memory-original-plus-v5.html`；`shared/js/phone/memory_space_v2.js`、`memory_recall.js` | 从真实聊天归档读取消息、长期记忆列表、固定/待确认状态 | 长期记忆读取/检索可复用；“核心记忆”没有独立稳定公共 Repository | 核心记忆与长期记忆的产品分层仍需显式接口 |
| 角色库 | `worldbook/characters/characters.html`；`ai_custom_characters` | 角色卡列表与选择；查手机、聊天、世界书均依赖该键 | 是当前主角色数据源之一 | 角色字段不统一，部分页面用 `description/persona`，部分用 `bio` |
| 世界书 | `worldbook/worldbook/worldbook.html`、`worldbook/settings/*`；`role-worldbook-bindings.js` | 世界书编辑、正则/协议、角色显式绑定；生产选择器为 `RoleWorldbookBindings.filterBooks` | 有绑定范围、账号隔离和聊天链路测试 | `worldbook-resolver.js` 文件头已说明是诊断/等价实现，不能接成第二决策源 |
| 钱包/资产 | `wallet/wallet.html`、`finance.html`、`wallet-satisfied-v1.html`、`close-pay.html`、`family-cards.html`；`finance_records` | 钱包视觉、银行卡/账单/亲密付/卡包、早期财务记录；第二轮完成视觉与正式账本桥接核查 | 视觉母版已接入；真实账本能力需按交易 Repository 继续验收 | 查手机“角色资产”不能直接读写用户真实 `finance_records`，需角色独立账本契约 |
| 购物 | `wallet/shop.html`、`wallet/shop-admin.html` | 商品/店铺相关页面与管理入口 | 入口存在；订单、购物车、收藏状态闭环未在本轮验证 | 不能把静态商品页当作真实订单系统 |
| 外卖 | `wallet/takeout.html` | 外卖店铺/菜品页面 | 入口存在；下单、配送、历史消费闭环未在本轮验证 | 与钱包支出、查手机事件时间线尚未建立事务关联 |
| 论坛 | `forum/forum.html`、`forum-detail.html`、`post-create.html` 等 8 个 HTML | 帖子、详情、发帖、通知、个人页、设置 | 有媒体/评论/阻断类测试；查手机内另有虚构论坛 section | 真实论坛与查手机虚构论坛需隔离 |
| 音乐 | `music/music.html`；查手机 `music` section | 音乐应用入口与查手机最近播放/歌单 | 独立业务深度未在本轮验收 | 版权素材与来源需遵守用户红线 |
| 咖啡馆 | `cafe/cafe.html` | 咖啡馆页面 | 入口已确认，经营/社交闭环未验收 | 不能在架构报告中标记为完整经营系统 |
| 游戏 | `games/games.html`、`story.html`、`cooking.html`、`diagnose.html` 等 7 个 HTML | 游戏集合、剧情/烹饪/诊断等子玩法 | 部分玩法有独立测试，整体成熟度不一 | 各游戏存档键分散，需逐游戏补数据契约 |
| 直播间 | `companion/live.html`（另有 `novel/novel-live-room.html`） | 陪伴直播/小说直播相关入口 | 第二轮做过直播视觉与状态恢复测试 | 礼物、社交关系和真实后端能力不能混为一谈 |
| 邮箱/浏览器/相册/备忘录/日历/Social | 查手机 `phone.html` 内板块；未发现独立顶级应用目录 | 旧 `inspect-feature.js` sections 中包含 browser、notes、album、日历/地图等素材；Social 目前更接近 moments/forum 混合 | 第一批 Life Core 只提供状态/事件底层，未完成各应用独立 Repository 与 UI | 第二批至第四批必须拆成独立业务服务；Social 只能保留一个统一应用边界 |
| 设置 | `settings/settings.html`、`appearance.html`、`backup-center.html`、`cloud-push.html`、`image-generation.html` 等 10 个 HTML | 外观、备份、云推送、字体/图标/声音、图像生成、MCP 等 | 多入口存在；备份/账号/云链路有部分测试 | 设置项跨存储键多，需避免未授权改正式配置 |
| 账号系统 | `account/index.html`、`bootstrap.html`、`manage.html`；Worker 注入 meta 与 `__MAO_ACCOUNT_SCOPE__` | 登录/注册/会话、账号作用域、页面身份注入、云代理 | 有账号隔离、KDF、会话过期、Worker 注入等测试 | 本地演示模式与认证模式的查手机上下文策略仍需显式兼容 |
| 公共基础设施 | `shared/js/phone/`、`shared/js/storage/`、`scripts/postbuild.mjs`、PWA/Worker 配置 | 存储、API、上下文、账号、Repository、构建安全检查 | 可复用基础较多 | 禁止再建第二套通用存储或万能 API；应在现有接口上做领域化扩展 |

## 3. 模块独立性判断

允许共享：账号认证、基础 KV/IndexedDB、网络请求、时间工具、事件总线、通用 UI 组件、Repository 基类。

当前主要越界风险：

1. `inspect-life-clock.js` 直接向 notes、wallet、map、album、device、moments、forum、chat 等 section 数组补记录。它已有幂等和用户内容保护，但业务编排仍集中在一个确定性时钟里。
2. `inspect-feature.js` 同时负责渲染、权限、AI prompt、结构校验、聊天保留、用户编辑保留和持久化，文件约 111KB，是当前最大的单体风险。
3. 查手机虚构数据与用户真实聊天、钱包、朋友圈、论坛之间存在同名概念。跨域读取必须经过显式上下文/授权，不能为了“内容丰富”直接改真实业务表。
4. 新 Life Core 只拥有 `inspect_life_core_v1:*` 根数据；未来相册、备忘录、日历、账本等仍应有各自业务存储，通过 `correlationId/sourceEventId` 与统一时间线关联，而不是把所有字段塞进 Life Root。

## 4. 第一批施工边界

本轮已落地：

- `Character Life State` 根结构、领域增量更新、修订记录和乐观版本。
- 统一 `Life Event Timeline`、关联 ID、来源事件幂等、账号/角色隔离。
- 角色卡、世界书、长期记忆、近期聊天、Life State/事件的只读上下文组装。
- AI 方案生成与提交分离；失败、空响应、非法结构不覆盖旧根数据。
- 浏览器真实入口加载、刷新恢复、角色隔离和失败保护测试。

本轮未做：相册/备忘录/日历等 UI 与独立 Repository、消费类应用、Social、聊天/短信深度联动、真机与真实模型联调。详见 [`06-batch1-report.md`](./06-batch1-report.md)。
