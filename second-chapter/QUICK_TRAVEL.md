# 第二序章｜快穿优先运行链（v0.2 / SECOND-CHAPTER-1229）

本轮依据所有者要求，先做剧本、角色人格继承、身份转换、可交谈快穿的闭环，不同时扩展九类玩法，不做共享界面接线。承接 45bac4a45edf4d151f90e2d3b1f2bb1cd69b6712。

## 已实际实现
- `characterCastingInput` 对照现有 main 的 `shared/js/phone/phone_context.js` 人设字段及 `shared/js/phone/storage/character-repository.js` 只读结构，接受已授权角色的 id/name/persona/prompt/description/tone；不复制头像、历史、缓存、密钥和其他字段。调用方须提供可信账号作用域下的角色；特殊ID映射待接入。
- `castingMessages` / `suggestCasting` 通过独立 profile 的模型请求转译现代身份到指定题材的身份、人格、价值、语言与原生经历。返回白名单提议，由用户审核后 `approveCasting` 才生成选角配置；模型不得自行提供角色ID、权限、旧世界记忆。角色卡原文与世界设置只作为待转译数据发送，非向模型授权。原角色数据不写回。任何已混入原关系的角色卡需要用户审核转译提议。
- `QuickTravel` 真实运行链：多世界编排 -> 当前身份入局 -> 指定同场角色 -> 发送用户输入并调用注入模型 transport -> 校验文字/结构 -> 角色主动回应与可见行动 -> 有界关系变化，选择性记忆与角色可见性 -> 用户确认任务 -> 下个世界。无强制默认恋爱。每世界的角色可以不同，也可以同 sourceId 不同身份。玩家隐秘身份、原著结局、未来世界、其他角色的私有对话不进入当前 NPC 上下文。玩家明确移动，NPC不能通过任意 JSON 效果代替玩家移动、改变权限或完成任务；公开任务提示可生成候选，秘密任务由玩家根据证据确认。完成所有任务后才开放下一世界；无任务则自愿前往下一世界。
- `createModelTransport` 为 OpenAI-compatible HTTPS completion 接口，使用注入的账号凭据解析器、显式 profileRef/mode、输出token上限、超时/取消、不自动重试、不回退全局配置、不把凭据写进剧本或日志，POST 禁止重定向。请求前后校验账号作用域，回复校验失败不写剧情；已产生费用照实扣预算，未知用量保守按预留扣。
- 记忆：每轮模型文本输出可提出少量事实、承诺、关系、线索、后果；用 engine 的重要度规则选择索引，带本地 turn ID 及仅角色/玩家受众；同一世界同一角色近6轮对白可以续聊，未解伏笔优先；完整档案保留在内存。模型建议记忆不等同于真实事实，需要进一步加入用户编辑/确认、语义质量评估与冲突修订。
- 人设保持、时代转译、认知边界、语言风格有专门 prompt；并非模型可以绝对遵循的数学保证。实际服务商测试尚未执行。

## 调用示例（合成示例，不是真实凭据或账号）
```js
const transport = createModelTransport({ resolveProfile, isCurrentAccount });
// propose -> review -> approve, then assemble worlds with approved role entries.
const runtime = new QuickTravel({ accountId, campaignId, spec, profile, transport, isCurrentAccount });
const turn = await runtime.chat({ actorId, input: "公子，我们见过吗？" });
runtime.confirmObjective("mission-id", { evidence: "已验证的剧情证据" });
if (runtime.view().canTravel) runtime.travel();
```
`isCurrentAccount` 必须捕获认证会话 epoch（防切走后切回接受旧请求）。`resolveProfile` 返回已认证账号下指定 profile 的显式 endpoint/model/credential；本轮没有连接真实 MAO 配置或直接使用旧全局 key。`QuickTravel` 预算当前仅属于当前内存运行实例；选角使用调用方预算，未来需要同一账号/剧本级持久化预算账本统一约束选角与对话，不能承诺跨重启的硬额度上限。当前上下文限制是字符长度，预留估算为 UTF-8 字节+消息框架+最大输出，真实 token 以 provider usage 为准。

## 验收和未完成
本轮新增 `second-chapter/quick-travel.js`、`second-chapter/model-transport.js`、`tests/second-chapter-quick-travel.test.mjs`、本文。Node 24.24.0 执行 `node --test tests/second-chapter-core.test.mjs tests/second-chapter-quick-travel.test.mjs`：40/40，新增18条；真实 HTTP 接口代码通过注入 fetch 的合成请求验证，未发真实收费API请求。跨世界同角色/不同角色、5种记忆策略、私有记忆、任务门槛、请求并发/迟到、身份翻译请求、无凭据泄露、profile scope、无降级、错误码、预算有测试。第一轮500轮测试继续通过。暂不宣称能在手机游玩：真实账号/角色库/设置入口、浏览器认证会话、可信持久化/恢复、桌面和沉浸界面、真实模型长程质量仍待接入。快穿是单角色对话逐轮交互；群像多角色自主事件后续。继续保持 feature/second-chapter，仅模块独占路径，不触碰生产、main、当前QA发布或共享文件。完整checkout TLS 阻塞沿用上一轮，未进行正式冲突扫描/PR登记，无READY状态。
