# MAOMAO R8–R11 任务矩阵

候选 integration/qa-mobile-candidate-1218。R7 已交付；R8 Codex 基线 71aa6411 已发布 QA 后用户真机发现多项故障，豆包接管完成专项返修并等待复测。当前结果见[最终报告](R8-FINAL-REPORT-20261220.md)、[功能矩阵](R8-FUNCTION-MATRIX.md)、[唯一交接](R8-TAKEOVER-20261220.md)、[QA 回执](R8-QA-RECEIPT-20261220.md)。

|阶段|范围|状态|
|---|---|---|
|R8|原 R8 P0/P1 + 追加：自然语言 AI 动作、主动红包卡死、Special Messages 原稿补齐、群红包多人、朋友圈图文、语音/视频来电与单条回执、中文误翻译、输入框残留、落雪实际动画、聊天性能、朋友圈点赞头像、红包身份、聊天背景/封面边界、群头像上传|豆包专项返修完成；本地 23 项 R8 专项通过；51 项门禁与唯一 QA 发布结果见回执；等待用户真机复测，不自行签收|
|R9|PERSONA 缺口、黑名单、共享文件、群相册、ME 资料库、隐私权限|未启动；等待 R8 真机反馈与明确授权|
|R10|赴约 V10、群邀请/扫码入群|未启动|
|R11|摇一摇、钱包、读者档案/作者链接、直播、统计、同步|未启动|

## R8 真机专项返修批次记录（2026-12-20 豆包）

|批次|内容|结果|
|---|---|---|
|接管|读取 Codex 报告/矩阵/视觉审核/交接/QA 回执，确认基线；用户附件原稿归档|完成；未回滚、未重开系统|
|第一批|明确自然语言动作规划 + 模型 wire 宽松解析/跨分片 + 失败恢复/journal；单聊/群红包多人拆分与 AI/用户发送、群自主接话主动红包；角色主动/明确来电；角色朋友圈文字/图片/主动发布；Special Messages 归档与亲属卡|r8-natural-actions、r8-action-wire-regression、r8-group-packet-multi、r8-group-packet-proactive、r8-moment-actions、r8-moment-proactive、r8-special-center 等通过|
|第二批|中文翻译预检/诊断；输入框成功清空/草稿保留/会话隔离；通话 callId 幂等单条记录|r8-translation-regression、r8-input-call-regression 通过|
|第三批|原 ArchiveV19Snow 实际动画挂载/启停/群独立；流式单气泡渲染与预览脱敏、历史性能对比|r8-snow-live、r8-chat-perf 通过；性能 24→4 次全量 renderChat，剩余首次重建长任务记录在案|
|第四批|朋友圈点赞头像正式键；红包/转账 FROM/TO 正式身份快照；封面/聊天背景边界复核；群头像直传与跨视图同步|r8-moment-actions、r8-packet-identity、r8-covers、r8-group-avatar 通过|
|第五批|全量回归、交接/矩阵/视觉审核/报告更新、候选推送、51 项门禁、唯一 QA 发布与线上回读、Issue #10 同步|见 QA 回执与最终交付；发布后停止，等待真机复测|

保留 Codex 原 R8 批次记录于 git 历史与上一版文档，不删除既有成果。R9–R11 未获授权，不启动。
