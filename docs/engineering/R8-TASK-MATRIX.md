# MAOMAO R8–R11
Codex 单线接管｜候选 integration/qa-mobile-candidate-1218，起点 a5efe5c3b2dc230a959b4a67006ca113ccd03d5e。QA 回读 707d445ddbe4f760170a8ce6b33e45c13a223db1，SW phone-app-pwa-v322-5727983e2a3768405d8c6d0d。

|阶段|任务编号及范围|状态|
|---|---|---|
|R8|P0-01/02 协议及执行，03/04 虚拟转账红包，05–08 来电及接通回复，09 朋友圈，10/11 翻译，12/13 落雪，14 特殊消息，15 双向矩阵，P1-01/02 封面背景隔离|仅本阶段启动，未验收|
|R9|P0-01 PERSONA，P0-02 黑名单（GAP-05），P1-03 共享文件（02），04 群相册核查、05 ME 资料库（03），06 隐私权限（04）|等待 R8 发布、真机反馈及继续确认|
|R10|P0-01 赴约 V10，P0-02 群邀请（01）|待 R9，生产变更另审|
|R11|P1-01 至 06 依次为摇一摇、钱包、读者档案及作者链接核查、直播、统计、同步，分别跟踪 R7-GAP-06 至 11|待 R10|

括号为 R7-GAP 编号。保留 R7 原矩阵及未验记录。冻结视觉，不合并 main，不动生产。

## 批次一 · P0-01 至 04 部分
R21 的 runGeneration 原先把模型结果交给 chatText 和拆泡，openPacket 只修改已领取标志。本批在完整响应上读取单聊 transfer / packet（兼容 redpacket）、amount、text。用户沿用加号入口，角色仅创建待领取卡片，禁止重生成该卡。原 r21.html 的 button.packet 和 chat-v21-p0.js 点击桥接到 WalletLedger.receiveUnderLock，用账号存储内会话和用户消息标识去重，再原子写回已领取状态。未改 CSS。旧消息不自动入账。
本地 vite build 和 Chromium 模拟请求 r8-payments（411×818）、r6-inner-voice、r7-ai-context 三项通过。尚欠群红包、用户主动发送回归、异常恢复及跨角色专项、备注展示核查、真实服务和真机。未发布。
