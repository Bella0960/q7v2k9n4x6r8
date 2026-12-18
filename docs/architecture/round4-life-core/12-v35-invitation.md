# MAO-V35-INVITE · 部分交付

代码 db78e947a2c252df4032c8ff80466c5572605926。回滚可撤销该提交，无数据迁移。

chat/chat/js/couple-invitation.js 提取 V35 第 95–185 行样式和 393–443 行状态、文案、SVG 及结构。Shadow DOM 隔离，姓名使用 textContent，宽度不足时长姓名省略。chat/chat/chat-detail.html 在单聊历史追加路径按既有 role 判断左右。只识别 couple_invitation，字段 invitationId、roleId、senderId、recipientId、senderName、recipientName、senderAvatar、recipientAvatar、status。pending、accepted、declined 仅按传入状态显示。

## 验证

- EDGE_TEST=1 node tests/couple-invitation.browser.mjs 在 Edge 360、375、390、393、412、430、768、1280 × 844 组件夹具通过。覆盖左右、248px、头像 URL、姓名转义、状态动画、跨角色拒绝、无服务禁用、横向溢出。未加载完整聊天，未验证真实头像。
- node --test tests/couple-role-binding.test.mjs tests/chat-history-atomic.test.mjs 46 通过，0 失败，0 跳过。旧绑定、损坏保护和历史追加保持原断言。
- npm run build 退出 0，dist 包含 JS。构建时 HEAD 为 e1c7cb52c，包含当时未提交的卡片改动。随后规范化新增文件末行换行，git diff --cached --check 通过。
- npm run eng:conflicts 退出 1，含共享工作流告警，未确认无冲突。

## 正式业务阻塞

couple/couple.html 保存 partnerId 后调用 ChatHistoryAtomic.appendIf 写文字。此路径先绑定，不能证明接收方同意。worker/lib/social-authority-proxy.js 的好友申请接口没有情侣档案语义。未找到已授权的双端情侣邀请服务。MaoCoupleInvitationService.decide 仅为组件消费接口，当前无实现，操作禁用。未改原发送路径。

需由权威服务验证账号、双方、角色归属、有效期及 pending，原子决定并幂等关联同一个档案，回写两端历史。未获准新建云端基础设施。验收 1–11 均未完成端到端验证。无发布。