## MAO-SOURCE-1218 · D0 · 2026-12-17

从干净的 c82889ca1 前进 3 个提交到远端 f1aca9fe28e5cc83a0bccf8837251b74c67ab4bd，在 codex/mao-source-audit-1218 清点。主仓库另有 4 项改动未触碰。无运行时、数据、Worker 或部署改动，回退只需撤销文档提交。

[设计清单](design.public.csv) 含 45 个实物文件及 13 个 ZIP 成员（!/ 分隔）。45/45 与备份 CSV 和 SHA256SUMS 路径及摘要一致，13/13 设置子页匹配 manifest。按 APPROVED 同摘要识别副本，R3 依据其 README 冻结。R34 仍为首页候选。Memory Interactive 标题匹配 V5，独立签收凭据未核实。小说工坊四页未定位，不以运行页替代。部分或有入口只表示找到对应实现，不能证明逐页等价。

候选 npm --script-shell=cmd.exe run build 退出 0。隔离 Edge、本机静态源、外网拦截，scripts/mao-mobile-chat-check.mjs 四组通过（模拟键盘、消息与草稿及失败恢复、头像和群设置、旧评论及权限）。scripts/mao-mobile-audit.mjs 退出 0，360/375/390/393/412/430/768 × 800，共 154 项页面记录无 JS 异常或根及正文超宽，91 项设置子页激活且偏移为零。临时服务按原始 URL 路径读取，未验证所有编码资源加载。
NOT VERIFIED：逐页原件差异、真机键盘和安全区、弹层、真实服务和全部设置持久化。后续先对照 R21 与 R34 作用域，逐页核对设置、日记、赴约、记忆，再处理旧 DOM 回归和真实数据恢复。

## MAO-V19-RETURN-1218

通话设置与语音通话无历史时、扫码退出、朋友圈返回、赴约旅程无角色时直达 V19 首页。有角色旅程保留编码后的角色 ID，连接 R21。赴约场景静态返回目标与初始化后的桌面一致。兼容重定向页保留。无数据迁移，撤销此提交可回退。

构建通过。node --test tests/v19-return-routes.test.mjs tests/friend-qr-entry.test.mjs tests/chat-regression-contract.test.mjs 共 148 通过，0 失败，0 跳过。mao-mobile-chat-check.mjs 四组通过。原件静态 ID 初核 R21 146/146，R34 57/57。设置 R3 按内嵌 PAGES 核对 13 页，08 serviceAuth 使用单引号并保留现有连接管理限制，11 emptyCreate 动态生成。以上不证明视觉或真实服务验收。R34 及记忆 V5 最终签收凭据仍待核实。
