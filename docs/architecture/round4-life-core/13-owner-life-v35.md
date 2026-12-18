# MAO-1218 隔离、消费状态和 V35

未签收。未部署、未迁移、未自动认领旧键。以下检查均在本机完成。远端分支已核对至 6c0036cec。网络故障期间逐批提交和尝试推送，第五批推送包含前四批。

|批次及提交|回滚基线|已验证|未完成、风险和下一步|
|---|---|---|---|
|B1 f2389bbbc|f4468cd7d|查手机与聊天桥共享账号角色故事键。39 项通过，含跨账号和旧记录拒读|未验证真实会话。旧键保留不展示。下一步隔离钱包|
|B2 ad14aa978|f2389bbbc|5 项通过。两个测试账号各 8 种角色重新读取，包括甲乙、me、default、长 ID 和转义字符。原全局及碰撞键不变|无参数保留个人钱包。受限 WebView 无法替换 localStorage 时不保证隔离，不开放新跳转。下一步状态投影|
|B3 a7ff28164|ad14aa978|13 项通过。订单状态去重，finance.lastOrderTransition 与时间线同事务，使用 MemoryRecall fixed 约定|只记录最近转换，不重算余额。未证明线上模型生成、乱序修正或跨设备一致性。下一步认证|
|B4 2326ae173|a7ff28164|38 项通过。浏览器 Life 入口核对注入作用域，拒绝缺失或矛盾账号，查手机核对本地角色表。无匿名 Life 键|页面注入依赖已有 Worker，不能作为服务端授权。未验证线上账号切换、账号对角色的权威归属和云恢复。下一步 V35|
|B5 6c0036cec|2326ae173|47 项通过及 Edge 卡片 8 宽度通过。senderId、recipientId 表示账号，senderRoleId、recipientRoleId 各匹配本方会话。缺服务时禁用决定|未正式收发或建档。需核查或授权现有权威服务扩展|

## 本地页面回归

npm run build 退出 0。EDGE_TEST=1，通过 tests/inspect-life-core.browser.mjs 和 tests/inspect-life-apps.browser.mjs 的 390/768 刷新、隔离和失败保护或关联检查。tests/wallet-commerce-life.browser.mjs 默认预览未就绪，WALLET_LIFE_QA_PORT=43582 重试通过支付、退款、余额不足、刷新、时间线、角色链接、隔离和八档宽度。tests/life-browser-scope.mjs 仅提供本地页面测试作用域，不是登录或双端证据。无真机、PWA 或线上测试。各测试组有重叠。

## 权威服务缺口

worker/lib/account-auth.js 的注册授权、worker/lib/social-authority-proxy.js 的好友申请及加密传输没有提供情侣关系事务。couple/couple.html 原绑定仍是先保存资料后追加文字。未把此行为改称双端送达。正式接入须由已认证会话确定发送者、解析双方角色归属和真实资料、持久化唯一 invitationId、校验 pending 和过期时间、原子决定并返回同一 coupleId、向两端现有历史提供可重放的状态。需要可调用的非生产权威接口与两个测试主体。真实双端全部场景 NOT VERIFIED。

回滚按逆序撤销代码，保留所有新旧键。回滚旧版会恢复原串账风险，应先停止角色写入。数据迁移须另做备份、校验和恢复演练。