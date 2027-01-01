# MAOMAO Execution Log

> Release instructions: always read the latest main [RELEASE_POLICY.md](RELEASE_POLICY.md). Historical workflow names, versions, and checkpoints are not active instructions.

This is the durable checkpoint for owner-assigned, multi-step work. Update it after meaningful milestones and before ending a session.

## MAO-748-RESTORE · #10 / 6, 29
745 scoped chat restore checks for omitted primary histories with shadowed legacy data. Recheck identity and snapshot before commit. Preserve local bytes on conflict. No migration, no deployment. Full historical backup reconciliation remains open.

## 2026-12-31 · STUDIO-FIRST-FRAME · 工作台冷返回

- 总控 #10 / 8241859902，基于 #724 的 033b1484。只为首章编号提示独立合成，沿用既有离场状态撤销提示，减少动态效果时不启用。保留原阴影、山图、动画时间、入口与全部性能门禁，无存储或接口迁移。回退本次变更即可撤销。
- GitHub WebKit 27.2 窄测 job 163731101597 首返 787 ms，桌面 DCL 在 85 ms，诊断去掉文字阴影后为 223 ms。job 163735437830 同机原版首入/首返 951/782 ms，单独提示首章编号后 1233/223 ms。单次对照不代表验收，换序五轮和完整门禁以 PR 回件为准。
- 本地构建、WebKit 封面与目录回归通过。双引擎 390px 下对照编号分层前后 200、500、760、1600 ms 定帧，像素差均为零。真实 iOS/Android 仍需复核。未合并、未发布。

## 2026-12-31 · NEXT-CANDIDATE · 722+723+Gate49

- 以 722 exact d0856ec2 为基底组装下一候选，未发布、未合并，线上仍 716（a67ba4f6）。叠加 723 字体 exact 62a91432 三文件：home.html 与 722 同版直接接入；chat-v21-bridge.js 与 719 同文件逐段合并，仅移除 font-loader 注入项，719 表情修复保留；字体契约测试原样接入。
- 接入控制仓 PR44 exact b8c8fda5 的 qa-gate49 五文件原样（product-local/fs/permit/proof/baseline，哈希一致）；发布脚本仅抽取 51 关循环为共用函数，formal validate 在原第 49 关 await runLocalGate49({plan})，其余 50 关原命令原断言不动，每关实际通过才记入 gate list，全部通过后 stamp QA receipt；preflight/publish 复用原版本、目标与回源保护，不新增跳测 CLI。试点仍关闭，普通发布路径不变。
- 720 exact 7bf3867d 不混入本批：其 28 文件在 716→722 间基底未变、与本候选无同文件，待本候选批准发布确认线上 exact 后按顺序重堆叠、复测、登记新 exact。
- 验证与未验证项见关联 PR 与总控登记；全量 51 关与真机未验，不宣称发布成功。

## 2026-12-31 · DESKTOP-ROWS-721 · Gate 49

- 接手 721（41d469fe）正式运行 52791313969 第 49 关失败：desktop-ins-widget-rows 第 20 行把首页导航与等待桌面控件写在同一行，脱敏定位无法区分。线上仍 716（a67ba4f6），未上传。该测试文件与桌面 dist 在 716/721 逐字一致（dist 仅构建戳不同），非 721 引入。
- 本地真实构建两版对照：721 单跑双核通过；三路并行 721 一路 WebKit 在重载访问 goto 等 load 超时 30 秒复现，716 三路并行亦一路失败（tap 超时），属既有并行负载敏感。load 事件还等几何检查不读的子资源，桌面就绪与否被它掩盖。
- 窄修复仅该测试文件：首页访问拆为 goto（domcontentloaded）→ 等布局 → 等控件入口 → 等字体，三段共用原 10 秒总预算不延长；每步失败标注访问次序、步骤、页面状态与路由错误，内层错误以 cause 保留；拖拽页导航同理。几何、拖拽、跨页、持久化断言全保留，未加重试、未放宽超时、未改产品代码。
- 验证与未验证项见关联 PR。未发布、未合并；回退只需撤回本次测试与记录差异。

## 2026-12-30 · CHAT-719-MEDIA · Gate 49

- 从 719（aebe7fdd）接手，QA 回执为 716（a67ba4f6）。在 Node 22.23.5 下分别构建两个版本，三个文件按并发 3 对照。716 通过 4/4，719 通过 3/4，媒体窗口 VM 缺少 setTimeout。文件写入与图片等待的正式失败未在本地复现。
- 模拟时钟覆盖延迟复查、动画帧与计时器两个先后次序。文件重载核对当前聊天、账号就绪和目标票据，失败标注内层位置。图片在同一次 DOM 读取中捕获已绘制的背景并解码，重载等待目标会话两卡就绪，区分各次像素检查。未改产品、持久化、超时、重试或发布入口。
- 开发验证通过聊天契约 304/304、媒体窗口与有界读取 6/6，以及合并聊天前三场景的三并发 6/6。最终提交复验结果见关联 PR。未验证全量门禁、真机或发布。回退只需撤回本次测试与记录差异。

## 2026-12-17 · R3 设置最终收官（95/100）

- 起点 `48738a8cc1ac128eaf0b281dec232be2f1f07f8a`，本地/远端一致且工作区干净；最终代码提交 `aa381dd61f439b589a449f0018333a1a38390204`（V21 消费）与 `57205c23a46e597704e8f6d3427b861c86f2ef11`（入口统一）均已推送 `origin/codex/mao-settings-r3-1218`。
- V21 新增 `shared/js/chat-v21-beauty.js`，只覆盖 ChatBeauty 中用户显式保存的字段，复用全局/角色键和现有优先级。R3 UI 保存纯黑/20px/85% 后，V21 双方真实 computed style、刷新恢复、Alpha/Beta 隔离、清空后定稿默认恢复全部通过；未配置时透明背景、0 圆角、14px/1.9、4px 0 和无边框保持不变。
- 桌面、主题商城、教程、主题侧栏和旧 backup-center 的重复入口统一进入 R3；`r3-sections.js` 新增 page/sub 深链及旧 hash 兼容。角色/群设置、专业 CSS 编辑和旧文件保留，没有删除兼容代码。
- 最终构建 release `eddf8304db8ec6d1681bc640`，postbuild 3/3；V21、entry-links、wiring、subpages、consumption、feedback、responsive、local-entry 全通过，服务 Node 31/31。固定 4410 预览 pid 25060，三个关键文件与 dist SHA256 一致。
- 真实 AI/MiniMax/MCP 无凭据或授权未联调；网页通话仍无真实媒体链路；当前无可用 ADB/Android 通道，真实键盘/PWA 安装未验。上述均保留未验证，不用 mock 或模拟接听冒充真实能力。
- 最终报告 `docs/engineering/R3-FINAL-ACCEPTANCE.md` 评分 **95/100，达到本轮工程签收线**；未合并 main、未改 Worker、未部署生产、未修改主手机网络。

## 2026-12-15 · 第十阶段 Android 真机安装与最终验收

- 设备上线：vivo V2417A / 序列号 `10AEC32L6Z001DS` / Android 15 / API 35 / Chrome 157.0.8103.14；`adb devices -l` 为 `device`。未卸载 4 个既有 WebAPK，未清理用户数据，未重置手机。
- 4180 的 `vite preview` 不注入 `X-Mao-Release`，带 `mao_rev=2c7c...` 的 CSS/JS 返回 409；改用 `scripts/preview-contract.mjs --root dist --port 4181`，页面完整加载。`127.0.0.1:4181` 会被旧 127.0.0.1 WebAPK 壳拦截，改用 `http://localhost:4181/`。
- 首次安装通知 60 秒超时，无新包；手机直连 `webapk.googleapis.com:443` 超时。通过 PC 代理 `127.0.0.1:7890` + `adb reverse tcp:7890` + 手机 `http_proxy` 后 minting 成功。
- 新 WebAPK：`org.chromium.webapk.a942652a2e14e84f4_v2`，`firstInstallTime=2026-12-15 05:19:32`，installer `com.android.chrome`，versionCode 1；主 Activity `H2OOpaqueMainActivity`。桌面长按右侧无角标 `MAo` 出现“咖啡馆经营/游戏大厅/日记/网站设置”深链接，确认是新包。
- standalone 证据：`title=MAo`、`standalone:true`、`displayMode:["standalone"]`、`inner 411×874`、无 Chrome 工具栏、`release=2c7c93289e44b90e52020c06`。冷启动 `am start -W`：COLD / TotalTime 204ms。
- 聊天：600 条原始历史，真实 ADB 单聊 SEND 602→604，群聊 1→3；刷新 604；返回再进 604；V19 `[ + ] Write something… [ GEN | SEND ]` 保持，`#voice-input-btn` 仍 `display:none`。GEN 按钮接线 `__genCalls=1`，但测试账户无 API Key，真实生成 NOT VERIFIED。
- 图片：外卖 6/6、商城 22/22 正常；阻断 `assets/shop/*` 后 21/22 失败并显示浏览器破图图标，图片失败处理 FAIL。三轮 `shop→takeout→home` 后 JS 堆 1,246,632→3,151,260、Documents 2→40、Listeners 121→602，资源释放 FAIL / 需关注。
- 落雪：开/关/重开/退出/后台/恢复全部真机通过；后台 `display:none`、alpha 0，返回 `display:block`、alpha 365，始终只有 1 个 canvas。
- PWA 离线：SW active/activated、controller 正常、缓存仅 `phone-app-pwa-v320-2c7c...`；停 4181 后公共账户页 `200`、私有页 `503`；重启后点“重新连接”恢复 `200`、`maomao-home`、release 2c7c。
- 性能：冷启动 204ms；首页 DCL 90.8ms / load 93.3ms / FCP 120ms / longtask 0；页面切换 51.9–104.1ms；600+ 条滚动 502 帧平均 16.66ms、0 个 >50ms；输入到 SEND 可用 23.1ms；商城/外卖图片全部加载。
- 图标：192 PASS；512 底部 `y=504–507` alpha 0、`y=508–511` 黑色，实际 512 渲染有可见白线，FAIL；桌面图标和启动画面正常，未见该白线。候选修复未应用，未重新设计。
- 结论：Android 主链路已从“未连接”推进到“真实安装 + standalone + 回归”，但 512 图标、图片失败占位、内存/监听器增长、GEN 真实生成、公网 HTTPS 安装仍未清零；综合 **93/100，NOT PASSED**，不满足 95 分签收线。未 push、未 merge、未 deploy、未触发远端 QA、未改 `worker/`。

## 2026-12-14 · 第十阶段最终补验

- Android 真机已接入：vivo V2417A / Android 15 / API 35 / Chrome 157.0.8103.14，`adb devices -l` 显示 `10AEC32L6Z001DS device`。在 `127.0.0.1:4180` 契约预览实测：首页 30 卡、DCL 187ms；600 条聊天 DCL 120–192ms、实际挂载 6–9 行；10 次触摸滚动 931 帧 / 61.1fps / p95 16.7ms / 0 个 >50ms；输入 115 字无溢出；外卖 6/6、商城 22/22 张 WebP 全部加载；落雪开/关/恢复/退出均正常；公共账户离线 200、私有聊天离线 503；回首页 GC 后 heap 9.86MB→7.93MB。PWA 实际安装仍失败：Chrome 显示“无法安装此应用”，仅提供快捷方式，`webapk.googleapis.com:443` 超时；既有 8000 端口 WebAPK 壳加载当前 `f3fd`，standalone true，冷启动 Activity 195ms / 导航 457ms，热启动 100ms。严格按“实际安装”硬门槛仍为 **FAIL / NOT PASSED**。
- 图片生成契约原失败在 `330c1eb` 与 `b850964` 均为 16/18（forum-media 9/10、image-generation-pipeline 7/8）。真实配置源是 `settings/backup-center.html` + `settings/js/settings.js`，`PhoneAPI.generateImage()` 读取 `api_settings.imageModel/imageEndpoint`；`settings.html` 的角色生图是预览样机，不写配置。裁定为过时测试契约，只修正 `tests/forum-media.test.mjs` 与 `tests/image-generation-pipeline.test.mjs`，修正后 18/18、相关组 60/60。
- `npm run build` 成功，postbuild 3/3；验证 build release `19f037f2...`（488 文件 / 29,281,961 字节）未交付。最终运行时仍为 `f3fdb380fc846d6386dde3a0`（487 文件 / 29,266,916 字节），逐文件恢复自验证前备份，避免测试-only 变更触发 PWA 缓存失效。
- 复验：`perf/gate.mjs` 12/12；`test:pwa:release` 12/12；PWA cache 124 条、正确资源 200 + `x-mao-release=f3fd...`、错误 rev 409、公共账户离线 200、私有应用离线 503；600 条聊天 DCL 448ms / DOM 517 / 0 异常；首页/聊天/设置截图 0 异常。
- 最终状态：评分 **95/100**（唯一扣分为 PWA 实际安装被 WebAPK 服务网络阻断），Android 运行/性能全 PASS，但“实际安装”硬门槛未满足，状态 **NOT PASSED**。代码/测试 HEAD `de72c6d74`，性能代码提交 `b58965413`，Release `f3fdb380fc846d6386dde3a0`。未 push、未 merge、未 deploy、未触发远端 QA、未改 `worker/`。

## 2026-12-14 · 第十阶段 · 全应用性能与整机体验

- 工作树 `D:\MAOMAO\worktrees\mao-build-16`，分支 `integration/mao-inc16-w1`，第九阶段基线 `330c1eb66c993789474cf0f64e8f2a0c5ed35fb7`；本阶段代码提交 `b58965413150472588eea3b20f4820e1d4981e7d`。未 push、未 merge、未 deploy、未触发远端 QA、未修改 `worker/`。
- 49 张原图（外卖 21、商城 18、游戏立绘 10）转 WebP：70.34MB → 1.68MB（−97.6%）；原图完整备份在 `D:\MAOMAO\cache\stage10-image-originals`，含 SHA256 manifest。正式构建 96.85MB → 27.91MB（−71.2%）。
- 首页液态玻璃脚本按主题条件加载：默认 classic 不再下载 413KB 脚本；传输 207KB→79KB，JS 176KB→48KB，classic 截图逐像素 0 差异；存储 liquid-glass 和运行时切换均实测加载 32 个图标。
- 聊天 `fitInputHeight()` 空输入不强制布局；600 条历史虚拟列表仅挂载约 13 行；滚动 1× 60fps、4× 约 44fps、无 >50ms 长帧；`perf/gate.mjs` 12/12 PASS。
- 论坛 `.post` 启用 `content-visibility:auto`；落雪实测可见 153 次 clear/s、隐藏 0、恢复 61 次/s，仅 1 个 canvas，无重复实例。
- 106 个构建 HTML 冒烟 0 异常，DCL 中位数 130ms、p95 243ms、最大 385ms；23 个一级入口 ×5 次深测，四视口 92 样本 0 横向溢出。
- PWA release `f3fdb380fc846d6386dde3a0`：124 缓存条目 / 2.60MB，错误 `mao_rev` 409、正确资源 200、旧缓存自动清理、账户页离线 200；私有应用页离线 503 为既有账户门禁边界。构建 106 HTML 的 release meta / mao_rev 均一致，APP_SHELL 184 条无缺失。
- Android 真机 NOT VERIFIED（无 `adb`、未连接设备）；设置页图片生成契约仍有 1 个既有测试失败（`settings/settings.html` 无 `api-image-model`，本轮未改该文件）。综合 94/100，未以模拟视口或测试数量凑过 95 门槛。详见 `STAGE10-APP-PERFORMANCE.md`。

## 2026-12-07 · DELIVERY-037 / #640 第49道定向返修

- 总控 #10 comment 7463907830；固定 QA run 47693864443 在第49道全量 Node 回归失败（旧群聊入口测试、主题工作台旧音乐/个人资料预览契约）。锁定父提交 d09e04ab54d71908b56e229e97c0699be69fbbb4。
- 群聊创建测试按真实默认入口与微信模板委托事件更新，执行页面原创建脚本，保留并补强持久化、单次触发、空名/无成员、坏数据、配额、读回失败、原始角色 ID 与转义断言；产品群创建逻辑不改。
- 主题工作台预览改为当前今日碎片/分享时刻/最近对话结构，微信主题隐藏两图入口；原封面/底纸素材映射、方案与历史参数保留，旧副标题/音乐参数标明当前不展示。产品首页两卡不恢复。
- 本环境 GitHub Git 直连 DNS 失败，尚未执行本地完整 Node/浏览器/冲突门禁；新提交 CI 与第49道结果必须按真实精确 SHA 另核，未发布。禁止将本记录当作通过证明。

## 2026-12-07 · DELIVERY-037 / #640 夜间实际截图补正

- 0c52dd35571b3e66502a6c15fa780b4ee043c80d 远端 7/7 全绿。基础契约287/287、真实跨标签30/30、R91契约12/12、PWA契约45/45、新增真实触摸和暖缓存1/1、V11业务3/3。26张截图实际下载复核，夜间首页白底浅字、群设置按钮暗字不合格；原因包括旧关键 CSS 硬编码白底以及群设置的固定深色文字。
- 同一 PR 定向补正夜间默认首页/详情与群设置可读性；保持白天视觉、合法主题、用户自定义气泡及背景；在既有 V11 四视口日夜真实页面增加实际前景/背景对比度断言（4.5:1），不减少原断言。新 head 结果待核验。未发布。

## 2026-12-07 · DELIVERY-037 / #640 第二阶段隔离与适配验收

- 所有者通过 f4a1bcda93799f1306ffae58631c5cc2a97d7419 阶段验收，七项精确 head 检查最终成功；继续同一 PR，不恢复两卡。
- 真实缺陷：ChatBeauty 在美化工作台及主题商城也自动加载 R91 DOM 增强；列表 pointerup/cancel 仅监听容器且 cancel 被当成完成滑动。限定现有六个运行时路由，保留 ChatBeauty 通用 API、合法主题与我的朋友圈兼容路径；按页面初始化，文案处理仅联系人。手势以 pointerId 和 document 监听收口，取消与离页清理，不改存储格式。
- 增补现有 Chat Foundation 门禁：真实构建空/多会话、Chromium CDP 触摸、SW 控制暖导航、合法页面范围及现有 V11 业务与持久化测试、PWA 契约。保留既有断言，截图归档。待新 head CI；真机和完整发布门禁仍须独立核验，未合并未发布。

## 2026-12-07 · DELIVERY-037 / #640 普通窗口接管

- 总控最后两条隔离契约和阶段收件见 #10 评论 7462645781、7462900305；唯一现有施工分支 arch-004/delivery-consistency，接管 head 3e2c9f6dd2298912fa1bd5d452bb36b2f1b0453c。
- 原远端 Chat Bottom UI run 47687910748 实际失败 0/5，四个视口均等待群聊弹窗超时；同按钮同时跳联系人和打开弹窗。修复提交 51b4e9b03c2f14d81b778116e864289904f64d37 已以精确父 SHA 快进推送，保留两卡 DOM 删除。微信合法主题专属 header/menu 使用 template 按主题挂载、卸载；默认群聊仅一条弹窗路径，恢复搜索与桌面入口，真人好友/扫一扫仍由既有真实账号状态授权。远端 Chat Bottom UI run 47688650090 完整成功，Chat Foundation、perf-gate、tutorial-contract、engineering-tools 已成功；其余检查待核对，不代表当前后续 head 已验收。
- 后续同线移除无消费者的首页资料抽屉及旧绑定，资料编辑继续走 profile/edit-profile.html；迁移原头像测试至实际保留页面，保留安全渲染和保存失败断言，新增真实上传、返回桌面、资料编辑、截图取证。所有测试的最新 head 结果待 CI；无删测、无生产/QA 发布、无新分支、无合并。当前环境 DNS 无法直连 GitHub，尚不能本地运行 eng:conflicts/eng:register；此项不报通过，须总控复核。未完成全量功能和真实 Android PWA 验收，不报95分。

## 2026-12-06 · R91-V11-DELIVERY-036 统一候选收口

- 总控裁决 `7446324611` 指定本窗口为 #635/#637/#638 重叠路径唯一写入者，交接 checkpoint 分别为 `199e08865b30bd3267a83e3c0887b78f13415f93`、`10bb5f2e975705c222e7fe7c8e423e43f9cd7d2b`、`3b6643bd317155e7ee901f06a8922b6981bb7c0a`。本地合并 `2f64eee549d375b3eac857efc69fcdaae493e412` 保留两套 build 后浏览器测试和两条教程更新；相对 #635 为 10 文件，相对 QA 基线 `513410d0b1d55878cbb8a03be9d9d2f395d5d74b` 为 32 文件。
- 本地实测：全量顺序 Node 2837 项，2836 pass、0 fail、1 skipped；唯一 skip 是 `memory-space-cleanup.browser.test.mjs` 中 `5c8e1c56` 已批准并持续存在的 memory-space 浏览器 E2E quarantine，本候选未改该测试或对应 UI/存储，不能计为通过。`test:chat:contract` 280/280、定向联合 Node 203/203、build 成功；通话标题和图片恢复真实浏览器通过；媒体备份 21/21、聊天表面 8 组、底栏 5/5、V11 专项 3/3。
- `test:chat:bubbles` 在本地合并树 40/40 共四次。#638 远端失败 `47568913243` 的 503 是测试自身首次 HTTP 503 重试注入；`3b6643bd` 与此前成功的 `62b8b806` 产品树相同，说明长按超时是同代码时序不稳定，具体取消事件/根因尚未证实。未放宽 4000ms、未删断言、未盲目修改长按产品逻辑。
- 边界：完整固定 QA 51 道远端 verify、真机、真实 bfcache、虚拟列表及 >500 条长会话、旧白色视觉全量退役仍未完成；不得把本地全量 Node 或单 PR CI 等同于 QA 发布通过。没有合并 main、没有生产部署、没有 QA-only release；发布需所有者对最终精确 SHA 另行授权。

## 2026-12-06 · R91-V11-TRAE-035 自审加固（#637/#638）

- 以独立审查视角复查两笔小修复，发现并纠正：①初始视频通话的“切换视频”按钮文案仍反向；②图片回归最初只有源码正则、证明力不足；③浏览器测试误接入 build 前的 `test:images`/`test:chat:call`，导致 CI 找不到 dist（已拆出 `:browser` 脚本并放在 Chat Foundation build 后）；④图片 Object URL 在 pagehide 后迟到结果、同 asset 并发读取和 bfcache 恢复时缺少代次/去重处理。
- #637 最终 head `10bb5f2e975705c222e7fe7c8e423e43f9cd7d2b`：`call-overlay.js` 初始化标题、aria-label 与反向切换文案；新增真实 Chromium `tests/chat-call-title.browser.test.mjs`（单聊视频/语音、群语音），旧代码回退验证会失败；Node 通话契约 8/8；Chat Foundation 在 build 后执行。六项 PR 检查最终全绿。
- #638 最终 head `62b8b8067cc3c256f0aa45983a78e44434268cad`：移除离屏 box 的 isConnected 早退；新增真实 Chromium `tests/chat-image-reload.browser.test.mjs`，覆盖上传、缓存整表重渲染、刷新 IDB 恢复、bfcache 式 pagehide/pageshow；同 asset 并发请求去重、pagehide generation 失效并 revoke 迟到 URL、复用既有 pageshow 重渲染避免双重渲染；旧代码回退验证会失败。Node 图片管线 8/8、相关聊天契约 175/175、教程 19/19、build 成功；六项 PR 检查最终全绿。
- 验证边界：bfcache 用 PageTransitionEvent 模拟，不等同真实手机浏览器往返；虚拟列表默认关闭，未做 >500 条虚拟窗口专项；未做真机、QA release、生产部署。两 PR 均 Draft，未合并/组批/发布。`chat-detail.html` 属 W05 路径，仍需总控协调纳入统一候选。
- 自评：功能正确性与回归证据较初版明显提高，但未达到可宣称 95 分整体交付的程度；主要扣分项是历史集成/真机/QA 未覆盖、测试仍有静态契约部分、两分支教程插入需合并协调。禁止把单 PR 六项绿等同于 QA 51 道全绿或发布成功。

## 2026-12-06 · R91-V11-FINAL

- 从 V11 施工 head `7456a23ad29a2b2c70bb546095453b4b5258556e` 收尾。已确认现有心跳属于用户设备前台租约，不能解释为联系人在线。聊天详情继续显示真实正在输入状态，静默时只显示线上聊天模式，停用将模式显示成在线绿点的规则。首页仅显示真实未读。
- 停用详情加号面板旧的半屏列表、磨砂和间距规则。V11 样式继续为唯一面板外观，保留 DOM、扩展、附件、群组、隐藏状态和原事件。修复首次进入首页只在返回事件读取朋友圈封面的时机。
- 本地构建、产物隔离、正式构建路径 375/390/430/1280px 昼夜与定向契约通过。真机、固定 QA 发布和所有者授权另行记录。

## 2026-12-06 · R91-V11-PRODUCT · 施工检查点

- 派工 [总控 #10](https://github.com/Bella0960/web-runtime-lab/issues/10#issuecomment-7438152728)。开工 main 为 `51f6facc18799891e5f16894a4abc2c588a0ad29`。[#625](https://github.com/Bella0960/q7v2k9n4x6r8/pull/625) head 与在线 QA 回执均为 `513410d0b1d55878cbb8a03be9d9d2f395d5d74b`。分支 `r91-v11-product` 从该 QA 基线分出，预定 PR base 为 `integration/core-joint-006`，当前 merge-base 与部署基线相同。与 main 的 merge-base 为 `f314fc22ea9ebaec0a42a3d9431033a7ff81cb1c`。#621 的 R91 head 已在 #625 祖先链内。
- V11 HTML 和功能清单校验分别匹配 `bcf0b98c4dcb835dcdded1324cf33ba3a42b9b1695192a3d7d51f1161908507b` 和 `942e5c3c70492447c1a21b20ec776a61ab8b0c904c4937e79074a3d7150b8eef`。
- 首页沿用搜索、群聊、角色和真人会话路由，灰色封面分别读取原聊天封面与朋友圈封面；朋友圈封面在原页面更换。消息未读用真实会话和读取指针渲染，手动未读沿用原快捷操作。首页没有已验证的角色实时在线数据源，在线标记待接线。
- 单聊和群聊共享原消息渲染及 `#plusPanelOverlay`、`data-feat`、`data-plus-section` 事件。新面板复用原附件隐私确认和文件选择链路。将视频入口收进原更多功能。语音与一行文字达到 40px，文本仍可自然换行。
- 单聊设置保留主动联系、自然追问、自动来电、自动动态和评论、角色互动、世界书、记忆、回复模式及原字段。群设置复用 GroupSettingsHome、分类布局、群管理权限和扩展钩子。联系人、朋友圈、我的及发表页沿用原数据和入口，施加 V11 样式。QQ 验证、账号和聊天存储保持原消费者。
- V11 沿用既有 R91 加载入口和正式路由，V11 页面上的旧面板视觉被替换。同一运行时处理主界面和扩展，背景及自定义主题字段继续由现有配置控制。PWA 外壳升至 v314。回滚可以在新的修正提交撤回该差异，历史数据、存储键和账号权限无需迁移。旧视觉规则及其他兼容主题仍在仓库中，尚未完成全量退役核验。
- 本地构建和产物隔离检查通过。浏览器以真实路由运行 375/390/430/1280 px、浅色和深色，覆盖会话跳转、未读、附件权限确认、群工具和群设置，另完成 WeChat 五页三宽度 15 项验证。原群设置、R91 交互与朋友圈发布浏览器测试共 7 项通过。Node 聊天契约 280/280、聊天隔离 37/37、群治理 103/103、云端移动 QA 契约 8/8、账号候选及其子门禁 143/143、PWA 导航 45/45。真机待测。
- 风险暂定 F3。拟登记检查 `chat-bottom-ui`、`chat-foundation`、`chat-regression-contract`、`verify-pwa-navigation`。本地 GOV-006 全量扫描收到 GitHub API 限流，文件所有权及候选冲突仍待完整核验。该分支是施工检查点，当前未进入 QA 队列。没有合并、部署或改写 #625。

## 2026-11-29 · GOV-006 / ENGINEERING-DELIVERY-002 / P0-5-2

- 主线 `9d4f8321c60341d5fb9f7ce921ecc36db304aec4`，修复分支 `gov-006/p0-5-2-candidate-assembly`。已核对线上源码回执和 [QA #101](https://github.com/Bella0960/web-runtime-lab/actions/runs/46149537392)，源码为 `4ab37c82b6e3ef7d1f002fbf9c8ad163637a6d2a`。已读 [失败运行](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46177773321) 的组装日志。
- 根因：`git apply --3way --index` 无法通过索引定位 QA 缺失的 `tests/chat-heart-policy.test.mjs`，同时存在真实的同段内容冲突、双方新增和删除／修改冲突。QA 中已有手工协调提交 `b7422238`，缺少能证明 #562 精确 head 已部署的任务 provenance，工具不能据此跳过 #562。
- `scripts/engineering-qa-batch.mjs` 以每项任务的精确 PR merge-base（或已记录的部署 head）执行 `git merge-tree`，使用 Git 的重命名、目录碰撞和内容合并判定。增量输入及输出路径都必须属于已审批差异，超界即停止。组装不使用工作树或索引，全部任务完成后才创建本地候选引用。候选仍从 QA 单父提交链恢复。`scripts/engineering-qa-queue.mjs` 逐行保留冲突路径与类型。现有审批、任务依赖、外部 PR 审计和归档恢复门禁照常执行。
- `tests/engineering-qa-batch.test.mjs` 新增同内容新增、独立新增、双侧删除、删除／修改、重命名携带 QA 修改、重命名目标冲突和未审批路径重定向覆盖。`tests/engineering-qa-queue.test.mjs` 通过真实 CLI 路径测试依赖冲突时无候选引用和回执。完整工程工具测试 **71/71** 通过，含原有同文件分段、单父 provenance、候选不覆盖和失败后恢复用例。测试命令为 `node --test tests/engineering-pr-conflicts.test.mjs tests/engineering-qa-batch.test.mjs tests/engineering-qa-queue.test.mjs`。
- 隔离 Git 仓库实测 [#562](https://github.com/Bella0960/q7v2k9n4x6r8/pull/562) `5512689cb842d38441a96e23beeb3f8a5d2622b8..d5777bb6310d1fc6915a0629ebec6e4e7d761ba7`（34 路径），及依赖它的 [#566](https://github.com/Bella0960/q7v2k9n4x6r8/pull/566) `4ab37c82b6e3ef7d1f002fbf9c8ad163637a6d2a..a88d1bf339aeab8c92e98ee0bb9281f3346e3c6c`（16 路径）。两精确 head 均查到 owner approval，未将 #563、#564 纳入预演。记录输入故意反序，组装器先应用 #562。

## 2026-11-29 · GOV-006 · automatic candidate commit identity

- **Failed run:** [46186127511](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46186127511), exact main SHA `04851960d26432372b981604b4038ce01f14ed6a`, QA baseline `4ab37c82b6e3ef7d1f002fbf9c8ad163637a6d2a`. The batch queue reached candidate assembly, but `git commit-tree` exited 128 because the hosted runner had no configured author/committer identity. No candidate ref, recovery artifact, or QA deployment was created.
- **Root cause:** the batch assembler relied on ambient Git configuration. Existing tests configured `QA Test` in their temporary repositories, masking the hosted-runner condition.
- **Fix:** `scripts/engineering-qa-batch.mjs` now supplies the dedicated `github-actions[bot]` name and noreply email as command-scoped Git config for synthetic candidate commits only. It does not write global or repository Git configuration. `ENGINEERING_WORKFLOW.md` records this invariant.
- **Regression:** the first batch-assembly integration test removes local user.name/user.email, disables system/global Git config, strips author/committer environment overrides, and asserts the exact author and committer on the generated candidate commit.
- **Hosted verification:** initial implementation head `2d55dc068d4e2d3153d5740a8fc143ae4ae40f02` passed [Engineering tooling tests](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46186825059), **71/71**. After the execution-log update, exact PR head `d0f96d1435cde49cba6a58d7a658aebd4e2691f8` was revalidated by [Engineering tooling tests](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46187241997), also **71/71**, 0 failed. The checks cover syntax and all three engineering suites.
- **Separate queue blockers:** #563 and #564 are correctly excluded because their owner approvals do not match their current head SHAs. Their approvals must be supplied by the repository owner; the assembler must not fabricate them. #570/#566 were not listed as blocked in this run, but candidate creation stopped before an immutable receipt could be produced.
- **Safety:** no merge to main, no QA release, no production deployment, no APK action, no secret change, and no user-data operation. The fix remains on its own reviewable branch pending PR review and owner approval.


## 2026-11-29 · GOV-006 · exact-path candidate conflict audit

- **Reproduced after commit-identity fix:** rerun [#46186127511 attempt 2](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46186127511) used main `fa80ee51866562375e59530fc42d422e40124eb7` and verified QA baseline `4ab37c82b6e3ef7d1f002fbf9c8ad163637a6d2a`. Candidate assembly completed locally, but the cross-PR audit reported 116 content conflicts across 149 findings and rejected the candidate. The candidate ref was removed; no receipt, recovery artifact, push, or QA deployment occurred.
- **Root cause:** the audit correctly computed the exact path intersection between the candidate and each open PR, but passed every file in the other PR to `checkPrDeltaAgainstCandidate`. This also applied unrelated files from old PRs against the newer QA baseline, falsely classifying unrelated baseline drift as a conflict with the current candidate.
- **Fix:** three-way content checks now apply only `finding.exactPaths`, the paths changed by both sides. Genuine conflicts on those shared paths still block; unrelated PR paths are not used to judge this candidate. Full ownership findings remain available for review.
- **Regression:** added a Git fixture where an open PR shares a chat file with the candidate and merges cleanly there, but conflicts in an unrelated account file relative to the deployed QA baseline. The audit must report the shared chat path as `three-way-clean` and ignore the unrelated account conflict. Existing same-hunk conflict coverage remains in place.
- **Hosted verification:** the exact-path regression and all existing engineering tooling tests passed **72/72**, 0 failed on code/test SHA `46b28dc84d1b3b34b49ab050d8b15b0aee697490` in [run #46189310616](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46189310616). A documentation-only execution-log commit followed; the final PR head is revalidated separately before merge. The fix does not relax task approvals, dependency checks, candidate assembly conflict handling, or QA safety gates.
- **Safety:** no chat/product runtime code changed; no main merge, candidate push, QA release, or production deployment was performed in this repair step.

- #562 报告 **28** 处冲突。双方不同内容新增 4 处，为 `shared/js/phone/chat-history-atomic.js`、`tests/chat-history-atomic.test.mjs`、`tests/chat-legacy-memory-prompt.test.mjs` 和 `tests/chat-phone-storage-primary-guard.test.mjs`。修改／删除 1 处，为 `tests/chat-heart-policy.test.mjs`。独立新增 `tests/chat-atomic-multipage.browser.mjs` 不冲突。其余 23 处为内容冲突，包括聊天详情、存储、Service Worker 和多个契约测试。#566 未越过依赖，隔离仓库未生成候选引用或回执。
- 剩余阻断：需要在已部署 QA 基线上显式协调 #562 中已有实现与已批准增量，并在审查、真实回归测试及新 head 审批后重跑 #562 → #566。Git 干净合并只证明树级兼容，发布仍依赖候选的既有质量门禁。真实候选及其归档恢复尚未验收。本次未修改聊天产品 PR、触发组批工作流、合并或发布。

## 2026-11-22 · ARCH-002 · Chat HTTP error body timeout

- Base: main `a5415d7e`. An HTTP error with an unfinished body left the chat request pending because the response branch disabled all timeouts before awaiting the body.
- The existing response timers now cover the error body. Normal HTTP error details and SSE output retain their existing contracts. No migration or storage change. Rollback is a code revert.
- The new Node regression reproduces the stall on main and passes with the fix. Focused and related Node checks: 175 passed, 14 failed, with the same 14 failures on main. Vite build and production asset checks passed (3/3).
- Browser and phone acceptance pending. The local Chromium process failed to start because the environment denied its socket operation. No merge or deployment.
- Follow-up under investigation: single-chat send admission before model preparation completes. Existing PRs #282, #318 and #364 already address separate storage and required-source protections.

## Current work package

- **Owner request:** Identify remaining MAOMAO work, start with low-risk items, and adopt end-to-end execution so the owner does not need to repeatedly say “continue”.
- **Task IDs:** GOV-001, GOV-004
- **Status:** IN PROGRESS
- **Working branch:** `GOV-001-autonomous-execution-and-doc-sync`
- **Base:** `main` at `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`
- **Production safety:** No merge to main, no production deployment, no APK build/update, no secrets configured, no user data modified.

## Verified baseline — 2026-11-11

- Current main is `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`.
- GitHub's recursive tree response is complete (`truncated=false`): 445 tree entries, 89 HTML pages, 112 JS/MJS files, 14 CSS files; tracked blob bytes: 95,744,389.
- Current `chat/chat/chat-detail.html` is 9,463 lines (remeasure before editing).
- `package.json` has multiple specific test scripts, but `npm run lint` is a placeholder that only prints a success string.
- GitHub Actions PR runs for PR #242 and PR #243 are failing. The job-log download returned BlobNotFound and no usable step summaries were available; exact root cause is **NOT VERIFIED**.
- Do not claim browser/device acceptance based only on static source checks.

## Open PRs requiring reconciliation (not automatically mergeable)

- #243 interactive desktop tutorial — PR description/source checks now report 50 step-by-step guides, 29 desktop-app guides and 10 FAQs; real-phone acceptance is not verified. Its latest Tutorial Guide Regression job still failed before any step executed.
- #242 chat beauty preview / chat layout — the unrelated top-right menu experiment has been removed from its branch; do not reintroduce it.
- #148 cloud push infrastructure; #239 server-side model and grouped outbound delivery depends on #148.
- #237 wallet corruption/data-integrity protection currently targets the cloud-autonomous branch as its base.
- Older task PRs include cross-platform CI (#215/#216), date-mode card transparency (#214), forum scroll fixture (#210), Home Indicator (#209), desktop widget-image persistence (#208), PWA cache refresh (#207), Actions trigger cleanup (#206), NPC social (#205), MCP center (#202), font loading (#200), contact groups/Moments (#199), friend chat/QR onboarding (#196/#198), avatar/sticker chain (#188–#192), chat theme package import/export (#187), earlier tutorial (#186), Fate Cabin (#181/#185), forum refresh atomicity (#180), role image preview (#171), and live Worker probes (#159/#160).
- Older PRs may be superseded by later merges or newer branches. Compare each against current main before rebase, cherry-pick, closure, or merge.

## Work completed in this checkpoint

| Item | Status | Evidence |
|---|---|---|
| Refresh CLAUDE facts against current main tree | REVIEW PR #244 | Page count, chat-detail line count, storage/Service Worker wording, `apps/settings` caution, tests/lint note |
| Refresh handbook tree metrics | REVIEW PR #244 | Computed from complete recursive GitHub tree |
| Add continuous execution protocol | REVIEW PR #244 | AGENTS.md, REMEDIATION_BACKLOG.md, AI_HANDOFF_PROMPT.md |
| Create durable cross-session checkpoint | REVIEW PR #244 | This file |

## Next actions

1. PR #244 is open as Draft; review is requested and no merge/deploy is allowed without approval.
2. Continue with GOV-002 read-only app/file/route ownership index, starting from the current 89-page main tree.
3. Inspect small, independent code PRs against current main before deciding whether to port them; do not rebase or merge stale branches blindly.
4. Audit CI-003/CI-004 and the recent failing-runner behavior; only then modify workflow/package scripts.
5. Proceed to data backup and chat work in dependency order after the read-only inventories.

## Resume instruction

On the next turn/session, read this file and the current `AGENTS.md` first. Continue from the earliest unfinished item above. Do not ask the owner to repeat the task or say “continue”; ask only for a genuine approval-boundary decision or missing requirement.


## Daily execution — 2026-11-11 (07:00 Asia/Shanghai)

### Verified repository state
- `main` remains at `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`.
- 38 open PRs; 0 open ordinary Issues.
- Main now contains the multi-bubble/role-media integration commit `b8ac6cc077a5d40ac245469399e90a5565c4aede`, followed by role-scoped gallery image delivery at `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`. PR #184 remains open and its branch is diverged (20 ahead / 16 behind); audit its residual diff before any merge/closure so the already-landed behavior is not duplicated.
- No PR met the required merge conditions in this run. No merge was attempted. PR #238 had already merged before this run at `aafe655342286fa7e68163a25a123228e726cd07`; its associated CI was also unable to execute steps, so the merge does not have verified CI evidence in this snapshot.

### CI and deployment evidence
- All eight latest main workflow runs for `f0cf6c7` (deploy, phone gesture, PWA navigation, chat regression, chat call, font runtime, takeout browser and performance gate) concluded failure. The inspected deploy/chat/PWA/performance jobs all have `logs_url: null` and `steps: null`; no build/test/deploy step was executed or reported. Deploy run #42918127727 is attempt 2.
- PR #243 has since advanced to head `d66d9b7a59b148cddfa13b1361497a07bf573b51` (`fix(test): repair newline in private-gallery tutorial assertion`). Its latest Tutorial Guide Regression run #42923116703 was retried once; the retry again completed as failure with `steps: null` and `logs_url: null`. No tutorial test step executed, so this is still an Actions execution blocker rather than a test result.
- PR #243's eight workflow runs and PR #242's latest workflow runs are failures without executed steps. Treat all related checks as NOT VERIFIED, not as code-test failures or passes.
- Cloudflare account read-only inspection shows Worker `mao` deployment `9ba47808-90b3-4d30-b133-6f0af373a1cc`, version `1a090b6e-1ba9-4661-a9d4-c3c7e2e64fa8` (version number 315), receiving 100% traffic; created 2026-11-10T22:50:38Z. Its metadata has no `workers/commit_sha` annotation. The timestamp is shortly after the main commit, but does not prove the deployed bundle is exactly `f0cf6c7`.
- The configured Worker URL is https://mao.miamor520000.workers.dev. A direct HTTP check from this execution environment could not resolve DNS, so live route availability was not verified here.

### Important branch and dependency findings
- PR #184 multi-bubble replies: 20 commits ahead and 16 behind current main; GitHub reports it is not mergeable. It remains open/Draft.
- PR #148 cloud push: 1,339 commits ahead and 5 behind main; GitHub reports it is not mergeable. It is a very large development stack and must not be merged as one unreviewed unit.
- PR #239 server-side model/grouped delivery is stacked on #148 and compares as 1,395 commits ahead / 5 behind main. Its own PR description says model-provider connectivity, Cloudflare scheduled execution and phone delivery remain unverified; the required server-side model secret is not configured.
- PR #237 wallet integrity work is also stacked on the cloud-autonomous branch; it is not an independent main-based fix.
- PR #244 remains Draft. PRs #245 and #246 are stacked on its branch; do not merge them ahead of the base dependency.
- PR #243 is not Draft, but its CI has not actually run and the phone tutorial/navigation flow has not been verified on a real device.

### Work performed this run
- Re-ran only the tutorial-specific failed workflow for PR #243 to check whether Actions runner allocation had recovered. The retry failed before steps began.
- Updated this execution log on the existing GOV-001 branch so the tutorial inventory and current CI/deployment evidence are no longer stale.
- No application code, secrets, user data, production Worker, or APK was changed.

### Next actions
1. Restore GitHub Actions runner/job execution and obtain real step logs; do not merge on empty/failed checks.
2. Reconcile #184 against current main after CI is available, then run chat reply/bubble regression and browser acceptance.
3. Break the #148/#239 cloud-push stack into reviewable milestones; configure the Worker model secret only through the protected Cloudflare secret mechanism after the user has selected/authorized the provider.
4. Verify the active Worker version against a recorded main SHA and perform a real external route/device check before calling production current.


## Owner task — complete remaining MAOMAO work (2026-11-11, 07:36 Asia/Shanghai)

### Current inventory and verified corrections
- Current main remains `f0cf6c74f0272219ebe4aa9e5a8c21fea7e49273`; GitHub search currently reports 38 open PRs and 0 open ordinary issues. Open PR count is not equivalent to outstanding feature count; several older branches are superseded or stacked.
- PR #242 (`fix/chat-theme-preview-and-layout`) is based directly on main. Its current diff contains the chat beauty preview, role-target normalization, CSS scope and chat list/detail layout adjustments. It does **not** contain the accidental top-right floating-menu experiment. The existing `#btn-more-menu` behavior was not changed by the current diff. The user's requested bottom composer "+" menu is a separate control and must not be conflated with it.
- PR #243 tutorial catalog covers 29 desktop apps and 50 guide records. Its contract test explicitly checks 11 FAQ entries and the 19 actual composer menu labels: 表情包、奔赴、重玩、位置、纪念日、旁白动作、直播间、音乐、语音通话、视频通话、发红包、转账、图片、语音、名片、送礼物、群投票、群接龙、群通话. Older notes saying 10 FAQs are stale. Tutorial browser/device acceptance remains NOT VERIFIED.
- PR #245 contains the forum-detail Home Indicator hit-target correction and an expanded Playwright test for chat/forum interaction, comment input, navigation, and overflow. The test has not executed in this environment; do not mark the fix accepted until its browser run/device check succeeds.
- PR #246 contains a source-verified inventory of 89 HTML pages and 28 unique launcher destinations plus two static links. It explicitly labels the route/storage cross-module mapping as partial and NOT COMPLETE.
- PR #247 audited only `apps/settings/`: its two legacy CSS files have no in-repo page consumers but are still copied into `dist`. No deletion is safe to claim; external static URL/production artifact behavior is not verified.
- PR #248 replaces the placeholder `npm run lint` with a no-dependency Node syntax checker and adds `test:lint`. It checks JS/MJS/CJS files and executable inline scripts in HTML. The commands have not been executed and CI integration is intentionally pending runner recovery.
- Recent workflow runs for PR #242, #243, #245, and #248 conclude failure with missing job logs/steps. These are NOT VERIFIED test results; available job data has no usable logs. Do not infer test failures in application code or green status.
- PR #148 cloud-push infrastructure remains a large non-mergeable stack; PR #239 server-side model and grouped bubble delivery depends on it. The Worker model secret is not configured, and live scheduler/push delivery remains NOT VERIFIED. Do not configure secrets or deploy without explicit owner approval.
- Multi-bubble and role-media behavior already has implementation on current main; stale PR #184 must be audited against main before any port/merge, not duplicated.

### Execution boundaries and next sequence
1. Keep the user-facing bottom composer "+" menu as the target for any future menu changes. Do not edit top-right conversation settings/menu unless separately requested.
2. Continue low-risk independent items first: review and reconcile GOV-001/004, GOV-002, GOV-003, CI-004, Tutorial, and HOME-INDICATOR-002. Keep stacked PR base dependencies intact.
3. Before changing storage, complete DATA-001/002/005 inventories and backup safety checks. Do not migrate or delete existing user data during this task without an explicit migration/backup approval.
4. Reconcile the already-landed multi-bubble/role-media path against older branches; then address contextual sticker/avatar behavior only where a concrete gap remains.
5. Break cloud-push work into small, reviewable milestones. A code-only PR is not proof of scheduled execution, server model response, OS push delivery, or two-device message persistence.
6. No merge to main, production deployment, APK update, Worker secret configuration, or destructive user-data operation without explicit owner approval.
7. This conversation cannot run after the chat/session is closed. Leave this checkpoint so the next session can resume without asking the owner to repeat the task.

## 2026-11-22 · ARCH-001 · Single-chat send admission

- Base: main `a5415d7e`. The reply lock was set after asynchronous gallery and vision preparation. A second send or retry could start in the same tab and hold a competing history snapshot.
- Hold the single-chat admission lock across the existing send turn, from entry through reply handling. A competing retry returns before changing its stored failure marker. Group follow-up scheduling stays on its existing path. No migration or schema change.
- Three new Node cases pass. Related Node suite: 58 passed and the same 10 failures present on main. Vite build and production asset checks pass (3/3).
- Local Chromium startup is blocked by the executor socket restriction. Main and this standalone branch do not contain the sealed QA release gates. Phone verification remains pending in the isolated QA integration.
- Related earlier patch: PR #373 for unfinished HTTP error responses. Subsequent single-chat checks: empty/marker-only provider replies and precise retry targeting. Group validation follows single-chat acceptance.

## 2026-11-22 · ARCH-001 / ARCH-002 · Single-chat P0 integration

- Based on main `a5415d7e`. Integrated the runtime and both log entries from #373 and #374.
- First HTTP/network and empty or reasoning-only replies mark the original saved user message as retryable. Invalid SSE payloads no longer render as text. Regeneration keeps the previous reply when the replacement is unusable, including when the page is hidden.
- Single-chat reads prefer the primary role history, with the legacy copy used only for an absent primary. A pending turn compares the primary bytes before saving and refuses stale writes. This optimistic check has no cross-tab lock and is not a transaction.
- Node: 210 passed, with the same 24 unrelated or pre-existing failures as main (204 passed on main). Vite build and production asset checks passed (3/3). Browser and phone acceptance are separate release gates.
- No data migration. Rollback is a code revert. The existing sealed QA mechanism targets its dedicated configured candidate and is independent of this main-based integration branch.
## 2026-11-22 · DATA-004 / QA-002 · Claude legacy quota patch adapted

- **Branch / PR:** `DATA-004/storage-failure-guard-20261122` · [Draft PR #395](https://github.com/Bella0960/q7v2k9n4x6r8/pull/395). Not merged, not deployed.
- **Source:** Reviewed the 2026-11-01 Claude offline Phase 0 patch archive; replaying all patches was rejected because the current repository had different test, service worker and memory code. The MemoryRecall boolean result was already fixed on main.
- **Modified:** `shared/js/phone/phone_storage.js` (minimal storage-write failure event + memory readback guard for silent drops), `chat/chat/chat-detail.html` (warning and save-before-summary-cursor guard), `worldbook/memory/memory.html` (checked save and captured role ID across async AI request), `package.json` and `tests/storage-quota-reliability.test.mjs` (focused Node tests).
- **Executed:** 11/11 V8-isolated test cases on fetched production modules using Node-like VM shims (not a Node runner); source checks for HTML guards. Syntax parsing: 9 chat and 3 memory inline scripts plus two shared JS modules. Reviewed current main mergeability (ahead-only) and overlapping open PRs #282/#318/#375; shared-file overlap requires follow-up reconciliation.
- **Not verified:** actual Node test runner, full Node regression, Vite production build, Chromium, Android or iOS. GitHub PR head has no CI status reported in current connector view. The test script is committed, but it has **not** been run through Node against a local checkout.
- **Preserved:** existing storage keys, chat histories, memories, worldbooks, role IDs, local/remote separation and current UI. No migration or production writes.
- **Next:** run `npm run test:storage:reliability`, relevant existing chat/storage regressions and `npm run build` in a trusted checkout or authorized public QA; fix failures; check against overlapping open PRs before merging. Do not use exhausted legacy private Actions.

- **Gate linkage (2026-11-22):** The new quota suite is now included in the **existing** `npm run test:chat:contract` command; no workflow added or triggered. Node, Vite and browser gates still NOT VERIFIED in this session (no current full checkout, sealed public QA candidates do not include PR #395).


- **2026-11-22 storage hardening:** Prevent damaged/non-array primary `chat_memories_<id>` content from being overwritten; reject invalid memory targets; stop memory-library delete, dedupe, and AI merge success displays when write fails; capture AI-merge role ID before network await. Added the corresponding regression tests. **16/16 V8-isolated production-module/DOM-contract checks passed** (not full Node). Parsed all changed JS/inline scripts successfully.
- **Verification handoff:** PR source remains unmerged; next QA must use the exact pinned branch SHA and the existing public-only verification channel. Do not run exhausted legacy private Actions or bypass existing safety guards.

## 2026-11-23 · 应用功能组 · 4 项 P1 返工 + 陪伴/信封/情侣/成长 4 个模块

- **返工（均在原 Draft PR 上追加 commit，未合并、未部署）**
  - #450 `a41c2816`：`getPlayerName/loadNpc/loadDiff` 统一走 `storyRead()`；补「无 PhoneStorage 写→刷新→三项完整回读」回归。13/13。
  - #448 `91eabf02`：伴听 P1-01 无 API 不扣额不占名额、P1-02 会话单调预算 + 落盘失败 fail-closed、P1-03 等 `audio playing` 事件才请求、P2 资料单键原子写 + 读回校验。24/24。
  - #446 `ae74503f`：`aiAudienceDaily` 会话单调镜像 + `persistBroken` fail-closed，`setAiAudience` 不再重置 `sessionUsed/lastAt`。21/21。
  - #445 `c815be71`：恢复案件对象形状提示词与 `campaignBrief()`、`normalizeDetectiveCase()` 严格校验、旧存档兜底；限额由角色改为 `'device'` 且升级当天兼容旧分桶。21/21（另回归 games-storage-trust 9/9）。
- **新模块 Draft PR**
  - #456：陪伴日历绑正式角色 + `storeSet` 失败回滚 + 切 Tab 草稿。12/12。
  - #457：仪式页改共享 `PhoneAPI`/`getApiConfig`、正式角色人设、每日 20 次 + 10s 间隔 + 进行中锁 + 无 API 零费用本地回应。10/10。
  - #460：信封写盘 `mutateAndPersist` 回滚、离开写信页自动存草稿、动画 `paperAnimToken` 可取消 + `finally` 解锁、图片并发锁、排版 4s 兜底。12/12。
  - #461：情侣空间修复 `doCheckin` 未暴露到 window（P0 打卡按钮不可用）、绑正式角色、写入先算后写、头像 `safeSrc` 白名单；新增「内联 onclick 必须全局可用」通用回归。11/11。
  - #463：成长页改读 `maoer_couple_*_<roleId>` 真实键（此前读 `_v1` 永不匹配，点数/勋章恒 0），旧键只读兼容、写失败提示。11/11。
- **Executed:** 全部为 `node --test` 本地真实执行，共 133 个用例通过（13+24+21+21+12+10+12+11+9 分组统计见各 PR）；所有改动文件 `vm.Script` 语法解析通过。
- **Not verified:** Vite 生产构建、Chromium 375/390/430、真机 iOS/Android、真实配额写满、真实模型调用（全部 mock，0 额度消耗）。
- **Blocked / 依赖:** 世界书按角色绑定、RP 协议注入、`ECO-LINK-002` 世界事件接入、聊天发送 API 仍依赖共享底层，未自建并行实现。外卖需总控协调钱包边界；聊天美化与主题商店归豆包。


## 2026-11-23 晚 · 应用功能组 · 6 项复审返工 + 海报/小说工坊两个新模块

- **返工（原 PR 追加 commit，均 Draft）**
  - #445 `0acb3fd2`：预算写入+读回确认才发请求（读回被改也判失败）；失败 0 请求、释放 busy；恢复成功保存后 `startCase()` 刷新列表。24/24。
  - #446 `b6ca3ef0`：`persistAiAudienceVerified()` 写+读回；第一次预算写失败即 0 请求（按总控要求改写测试目标）；补模拟刷新与读回被改用例。22/22。
  - #448 `dd04b555`：`persistTogetherVerified()` 写+读回；拒写即 fail-closed 0 请求；QuotaExceededError 下测试目标改为 0 调用；补刷新重入与读回被改用例。26/26。
  - #456 `5157b31d`：companion.html 真实加载 phone_storage.js；`?id=` 必须经 getCharacters 验证；无合法角色只读、不再制造 default 共享桶。15/15。
  - #457 `f99e1c20`：rituals.html 加载共享两件套；预算写+读回后才允许付费；状态按正式角色分桶；旧全局键只对归属角色只读兼容；自由名字不进模型。15/15。
  - #460 `f56eb93f`：composeSignature 补图片指纹（长度+头尾采样）与信封颜色。16/16。
  - #463 `db5e8ef8`：growth.html 加载共享存储；`?id=` 验证；无角色只读；移除无条件旧全局键兜底（该键从未被任何应用写入）。14/14。
- **新模块 Draft PR**
  - #468 海报：保存竞态锁定目标（FileReader 异步期间切换作品不再写错目标）、校验前置、art 白名单；旧数据键不变。8/8。
  - #471 小说工坊：novel-ai.js 从自建 fetch 收敛到共享 PhoneAPI.complete + 共享配置，删除旧 api_settings 兜底；七个调用页补真实脚本链；错误文案兼容、global.novelAI 签名不变；作品数据键不动。7/7（另七页内联脚本语法解析通过）。
- **Executed:** 本轮新增/改写测试 105 个用例全部通过（24+22+26+15+15+16+14+8+7 分组统计见各 PR）；全部为 `node --test` 本地真实执行；改动文件语法解析通过。
- **Not verified:** Vite 生产构建、Chromium 375/390/430、真机、真实配额写满、真实模型调用（全 mock，0 额度）。
- **P2 登记：** 海报 alert 错误提示与 O(n²) 渲染；小说 read/readers/stats 移动端与长列表性能；付费生成次数预算待总控确认产品预期（长文写作与单次互动不同，硬性日上限可能打断连载）。
- **依赖边界不变：** 世界书按角色绑定、RP 协议、ECO-LINK-002、聊天发送 API 仍 BLOCKED；beauty/主题商店/主题工作台未触碰；外卖待钱包组确认。

### ADMIN-CLOUD-001 主线候选核验（北京时间 2026-11-24）

- 以主线 `00d6012d` 为基线应用 #435 的独立只读诊断补丁。QA v150 的管理中心恢复界面依赖主线仍缺少的 `account/index.html` 和管理中心页面，未直接移植。
- 保留管理员服务端会话校验和预缓存排除，补上主线 Service Worker 对管理员页面及诊断 API 的缓存绕过，防止已打开过的页面或响应由缓存直接返回。对齐两处主线已有的旧缓存版本断言。
- Node 管理员专项 65/65、委托权限 5/5、PWA/图标 11/11、Vite 全量构建及产物隔离 3/3。浏览器脚本的 Worker 页面权限预检通过，Chromium 因当前运行环境拒绝创建套接字，未执行完整浏览器测试。
- 公共隔离 QA 尚未运行，候选未合入 main。主线的私有 Actions 会在匹配的 PR 或 main push 上自动运行，本次未提交远端 PR、未部署。

## 2026-11-23 · APP-CAFE-001 · 咖啡馆搭档决策链路
- **分支 / PR：** `APP-CAFE-001-cafe-partner-decision` · Draft PR（见 PR 链接）。未合并、未部署。
- **基线：** main `40b671bb`（Merge PR #413）。
- **实际发现（源码核对，非功能名推断）：** `cafe/cafe.html` 中 `function chooseEvent(` 出现两次（约 L555 与 L842）。函数声明提升使后一份简化版覆盖前一份，于是 `st.partnerDecision`、`p.decisions++`、默契 `p.rapport`、`p.history`、`checkAchievements()` 全部变成不可达代码：搭档决策从未落盘，`listen-partner` 每日目标与「搭档信任」成就无法正常达成，结算时的搭档复盘拿不到当日决策。
- **修改：** 删除被覆盖的重复实现并留档说明；在保留的实现内增加 `businessStatus==='operating'` 拒绝分支，避免营业中经任何入口改写今日事件。无存储键、无数据结构、无 UI 结构变更。
- **测试：** 新增 `tests/cafe-app-contract.test.mjs`（4 项，全部通过）；内联脚本经 `node --check` 通过。Vite 构建与浏览器/真机验收 **NOT VERIFIED**（本轮无完整工作区与浏览器运行时）。
- **回滚：** 纯代码回退，无数据迁移。
- **未完成依赖：** 世界事件仓储仍只有 forum 局部实现，应用侧统一接口未合并；咖啡馆事件与角色生活线的联动记录为依赖，不另建系统。

## 2026-11-23 · APP-CAFE-002 · 经营档案入口
- **分支 / PR：** `APP-CAFE-002-archive-entry` · Draft PR。未合并、未部署。
- **实际发现：** `<main>` 内没有 `#view-extra`，`renderCafeDetails()` 第一行 `if(!root)return;` 直接返回。于是成长面板、每日目标、搭档建议（`askPlan`/`acceptPlan`）、结算复盘、成就列表全部没有渲染出口；页头 `功能 +` 只有 `data-open-cafe` 属性，处理器绑在首行即 `return` 的 `initCafeCompactUI()` 内，属于无逻辑按钮。
- **修改：** 挂载 `#view-extra`；`setTab`/`renderAll`/`renderTab` 增加 `extra` 路由；页头控件改为 `#openArchive`（`aria-controls`/`aria-expanded`），点击在档案与今日经营间切换；档案顶部提供「返回」；总览重渲染时仅在档案打开状态下刷新档案，避免移动端无谓重绘。样式复用既有 `#view-extra` 规则，未新增视觉语言。
- **测试：** 新增 `tests/cafe-archive-entry.test.mjs`（4/4 通过）；内联脚本 `node --check` 通过。本轮未重新执行 Vite 构建（`vite build` 会清空 `dist/`，被沙箱策略拒绝），也未做浏览器/真机验收 → **NOT VERIFIED**。
- **回滚：** 纯代码回退。无存储键、无存档结构变化。
- **待确认（产品）：** 页头文案由「功能 +」改为「档案」。原控件无任何行为，若希望恢复成功能菜单形态，需要单独设计，不在本 PR 范围。
## 2026-11-23 · APP-CAFE-002 · 总控审查返工（PR #427）
- **审查意见：** P1 成长奖励按钮无监听器；P2 档案入口 `aria-expanded` 不同步。产品决定：保留「档案」入口，不扩展为功能菜单。
- **复核确认：** `renderCafeDetails()` 在 `root.innerHTML=html` **之前**执行 `document.querySelectorAll('[data-growth-claim]')` 绑定，监听器挂在即将被替换的旧节点上，因此每次渲染后「领取奖励」都点不动。
- **修改：** 改为容器级一次性事件委托 `bindGrowthClaim(#view-extra)`（含 `growthClaimDelegated` 去重），点击经 `closest('[data-growth-claim]')` 命中后调用既有 `claimGrowthReward`，其内部 `st.growthClaims[id]` 判重继续防重复领取；新增 `syncArchiveState()`，由 `setTab`/`renderAll` 统一维护 `aria-expanded`。
- **测试：** 新增 `tests/cafe-growth-claim.test.mjs`——从源码截取 `claimGrowthReward` 与 `bindGrowthClaim` 真实实现，在 `node:vm` 隔离上下文里模拟点击：发放一次、重复点击不再发放、未达成/未知奖励不发放、非领奖区域不触发、重复绑定只注册一次，另加「不得在 innerHTML 前绑定」的源码守卫。连续运行 10/10 通过（含 `cafe-archive-entry` 4 项）；内联脚本 `node --check` 通过。
- **仍未验证：** 浏览器/真机实际点击、Vite 全站构建（`vite build` 清空 `dist/` 被沙箱策略拒绝）、屏幕阅读器下的 `aria-expanded` 播报。

## 2026-11-23 · APP-STORY-001 · 剧情应用存档读写一致性
- **分支 / PR：** `APP-STORY-001-storage-trust` · Draft。基线 main `40b671bb`。未合并、未部署。
- **应用构成：** `games/story.html`（676 行单文件）。剧情本数据在 `story-books.js`。键：`maomao_story_player`、`maomao_story_difficulty`、`maomao_story_npc_names`、`maomao_story_npc_<bookId>`、`maomao_story_save_<bookId>`。
- **P1 已修：**
  1. **读写后端不一致（真实功能 Bug）**：`writeSave()` 在 `PhoneStorage` 缺失时写 `localStorage`，但 `loadSave()` 与 `renderCover()` 只从 `PhoneStorage.rawGet` 读 → **存了但封面永远看不到进度**。统一为 `storyRead()/storyWrite()`（共享存储优先，回落 localStorage）。
  2. `PhoneStorage.rawSet` 的布尔返回被忽略（未包在 if 里），写失败当作成功。
  3. `writeSave()` 的 `catch(e){}` 全空 → 失败无任何提示；`$('btnSave')` 更是无条件 `toast('已保存')`。改为返回布尔并分支提示。
  4. `setPlayerName` / `saveNpc` / `saveDiff` 静默吞异常 → 改为失败时给具体原因（名字/角色名/难度分别提示），同会话只提示一次。
- **测试：** 新增 `tests/story-storage-trust.test.mjs`（9 项，VM 跑真实 `storyRead/storyWrite/writeSave/loadSave/setPlayerName`），9/9 通过；内联脚本解析通过。
- **登记未做：** 剧情应用不产出世界事件（依赖 `ECO-LINK-002`）；`PhoneContext` 未接入（#428）；封面进度条只显示有无存档，不显示百分比（既有设计，未改）。
- **未验证：** Vite 全站构建、Chromium 375/390/430、真机。

## 2026-11-23 · APP-KITCHEN-001 · 投喂厨房存档写入可信性

- **分支 / PR：** `APP-KITCHEN-001-storage-trust` · Draft PR。基线 main `40b671bb`。未合并、未部署。
- **首轮扫描结论（源码级）：** 投喂厨房 = `games/cooking.html` + `games/js/cooking.js`（392 行）+ `games/css/cooking.css`；角色取自 `PhoneStorage.getCharacters()`；口味档案按 `maomao_cooking_taste_v1_<roleId>` 分桶，历史/图鉴/成就/自定义配方为全局键。
- **P0/P1 已修：**
  1. `saveTasteFeedback` 先改内存再写盘，写失败后 `tasteFeedback` 已标记，再点提示「已经记过啦」而实际没保存 → 改为先写盘、成功才落内存与界面，失败可重试。
  2. `saveCustomRecipes` 失败仍提示「已添加到图鉴」→ 返回布尔，失败回滚 `customRecipes`。
  3. 历史「入栈 → 写盘」导致界面条数领先存档 → 新增 `pushHistory()`，失败撤销入栈。
  4. `continueChat` 空 catch 写 pending，失败仍以 `cooking=1` 跳转会读到上一次菜品 → 记录写入结果，失败清陈旧 pending 并以 `cooking=0` 跳转。
- **测试：** `tests/cooking-storage-trust.test.mjs` 8 项（VM 执行真实 `saveHistory/pushHistory/writeTasteMemory/saveCustomRecipes` + 源码顺序守卫），8/8 通过；`node --check games/js/cooking.js` 通过。
- **登记未修（P2 / 待产品决策）：** 历史与图鉴为全局键不按角色过滤（口味档案已隔离）；`progress.dishes` 出锅即计数；自定义配方可重复添加同名组合。
- **BLOCKED：** 世界事件等待 `ECO-LINK-002`；角色世界书/记忆/人设协议未接入（共享 `PhoneContext` 仍会拼入全量世界书与财务快照），本应用只用角色卡 + 本应用口味记忆，不复制世界书实现。
- **未验证：** Vite 全站构建、Chromium 375/390/430、真机、真实配额场景。

**2026-11-24 总控续接：** PR #431 代码已在原分支补齐 #432 已入主线的试吃并发/旧响应防串写守卫；`games/js/cooking.js` 完整语法检查通过。专项 Node/浏览器 QA 待独立复核，不据此声明发布。

## 2026-11-23 · APP-MUSIC-001 · 音乐应用提示与写入可信性

- **分支 / PR：** `APP-MUSIC-001-storage-trust` · Draft PR。基线 main `40b671bb`。未合并、未部署。
- **应用构成：** `music/music.html`（1653 行单文件），引入 `home-indicator.js` 与 `phone_storage.js`。键：`music_state`、`music_recent`、`music_fav_list`、`music_fav_count`、`music_played_count`、`music_profile_name/handle/bg`、本地曲目元信息键。
- **P0 已修（本轮最重要的发现）：**
  - 页面里有 4 处调用 `toast(...)`，但**整个文件既没有定义 `toast`，也没有 `#toast` 节点**，`home-indicator.js` 也不提供。这些调用会抛 `ReferenceError`：
    - `if(!t){toast('曲目不存在');return;}` → 变成抛错而不是安全返回
    - 本地音频缺失时的「已从历史/收藏中移除」提示 → 抛进外层 `catch` 再抛一次 → `playTrack` 变 unhandled rejection，播放器卡住
    - `catch(e){toast('音频加载失败')}` → 用户看不到任何原因
    - 导入失败分支 `catch(err){tracks.pop();toast('本地导入失败…')}` → 错误原因不可见
  - 修法：补一个统一 `toast()` 实现（自建 `#musicToast` 节点 + 自动收起 + 复用节点不堆叠），并补 `env(safe-area-inset-bottom)` 的样式，不依赖新增外部文件。
- **P1 已修：**
  1. `saveProfileEdit()` 三条 `setItem` 裸调后立刻 `renderProfile(); closeProfileEdit();` → 容量满时抛异常，昵称没存上、编辑面板留在原地且没有任何说明。改为按结果分支：任一失败就提示「没能保存，清出空间后再点一次保存」并保持面板打开。
  2. `music_played_count` / `music_fav_count` 裸调 → 抛未捕获异常打断 `saveState()` 与 `showNP()`。改走统一入口。
  3. `saveRecentIds` / `saveFavIds` / `saveLocalTracksMeta` 的空 catch → 收藏、历史、本地曲目元信息静默丢失。改为返回布尔 + 同会话只提示一次。
  4. `saveState()` 断点续播写入失败保持静默（低频、非关键），但不再吞掉异常对象。
- **测试：** 新增 `tests/music-storage-trust.test.mjs`（8 项，VM 跑真实 `toast` / `saveLocal` / `saveFavIds` / `saveProfileEdit`），8/8 通过。
- **登记未做：** 音乐应用不接角色人设/记忆（只有 `getMyProfile` 读取本机资料）；不产出世界事件（依赖 `ECO-LINK-002`）；本地音频走 IndexedDB，配额错误提示依赖浏览器实现。
- **未验证：** Vite 全站构建、Chromium 375/390/430、真机、真实音频播放与配额场景。

**2026-11-24 总控续接：** 在原 PR 上与当前 main 进行源代码对齐；原先 `saveProfileEdit()` 三字段写入仍可能部分成功，现补写入前快照、逐字段写入回读、失败反向回滚、回滚不能完成时明确提示部分数据风险；旧存储键不迁移。新增第三字段失败专项测试。尚需公共 QA 门禁，未合并/未部署。

## 2026-11-23 · APP-GAMES-001 · 游戏大厅首轮核查与存档写入可信性

- **分支 / PR：** `APP-GAMES-001-storage-trust` · Draft PR。基线 main `40b671bb`。未合并、未部署。
- **应用构成：** `games/games.html`（3441 行，7 段内联脚本，305 KB）。依赖 `native-feel.js`、`nav.js`、`phone_storage.js`、`phone_api.js`、`js/immersive-v21.js`、`js/interrogation-v20.js`。存储键：`maomao_game_role`、`maomao_game_stats_v1`、`maomao_game_pending_<roleId>`、`maomao_detective_progress_v1`、`maomao_detective_team_v1`、`maomao_detective_theme_v1`、`maomao_detective_generated_cases_v1`、`immCasesDone`、`maomao_code_len`。
- **核查结论（源码级）：**
  - 角色接入：`loadRoles()` 走 `PhoneStorage.getCharacters()`，`activeRole` 由 `maomao_game_role` 记住，侦探进度按 `activeRoleKey()` 分桶，AI 请求按当前角色构造人设——**角色隔离正确**。
  - 侦探玩法链路完整：案件档案、调查队、审讯、线索、结案、生成新案、主题切换都有真实处理器。
  - **写入层是短板：10 处 `localStorage.setItem` 全部裸调，没有任何 try/catch 或结果判断。**
- **P1 已修：**
  1. `saveCaseProgress()`（侦探核心存档，被审讯/线索/结案等多处调用）裸调 → 容量满时抛未捕获异常，调用方后续渲染直接中断。改为返回布尔。
  2. `saveStat()` 裸调 → 抛异常导致 `renderRoles()` 不执行，战绩界面停在旧值但没有任何提示。
  3. `selectRole()` 裸调后无条件提示「已切换搭档」→ 实际没存上，刷新回到上一位。改为按结果分支提示。
  4. `generateDetectiveCase()` → AI 已成功、只是存不下时，`setItem` 抛错被 `.catch()` 捕获，提示变成「生成失败，请检查 API 配置」——**错误归因**，用户会去乱改 API。改为区分「AI 失败」与「存不下」，并说明刷新后会消失。
  5. `addChatAfterGame()` 的 `catch(e){}` → 战场小结没写进去仍跳转，聊天页会读到**上一次的旧草稿**冒充这一局。改为失败时清除陈旧 key、明确提示、延迟跳转。
  6. `toggleDetectiveRole()` 裸调 → 抛异常导致 `startCase()` 不执行，点队伍按钮像卡死。
- **做法：** 新增 `saveRaw(key,value,quiet)` / `saveJSON(key,value,quiet)` 与 `warnGameStorage()`（同会话只提示一次，避免连点刷屏），10 处写入全部路由到统一入口；`quiet` 用于迁移/默认值这类无感写入。
- **测试：** 新增 `tests/games-storage-trust.test.mjs`（9 项，VM 跑真实 `saveRaw/saveJSON/saveCaseProgress/selectRole/saveStat`），9/9 通过；7 段内联脚本全部 `vm.Script` 解析通过。
- **登记未做（需产品决策）：** 游戏大厅只读角色卡 + 记忆无关；不产出世界事件（依赖 `ECO-LINK-002`）；侦探案件生成为付费调用，无次数限制或失败重试预算控制。
- **未验证：** Vite 全站构建、Chromium 375/390/430、真机、真实配额场景。


## 2026-11-26 · GOV-006 · Fast parallel delivery and batched QA release

- **Status:** Governance and read-only conflict-scanner implementation prepared on branch `GOV-006/fast-parallel-qa-delivery-20261126`; open PR, not merged to main and not deployed.
- **Baseline:** source main `7f666f1d53c593d341b390442e0e4ff1d0a8f39d`. Read current `AGENTS.md`, `RELEASE_POLICY.md`, `DEVELOPMENT_GOVERNANCE.md`, `REMEDIATION_BACKLOG.md`, and the current QA reusable entry and runner.
- **Verified workflow facts:** the reusable QA request has separate verify/release operations; both invoke `run-candidate.mjs`, which runs the candidate test plan, while release additionally performs QA-only deployment and post-upload checks. QA publication is serialized with `cancel-in-progress: false`; verification uses a separate concurrency group. A same-SHA verify followed by release repeats the test plan.
- **Adaptive coverage boundary:** inspected candidate `6c61b0395705848dfa898073709a651869e87b90` includes an adaptive presentation classifier for only library, diary, music, travel, cafe, and games. Structural/script/attribute/resource changes and unmapped modules fall back to standard regression. PR #507 remains Draft/open; the active release policy still marks adaptive migration under acceptance.
- **Latest failure evidence:** QA verify run [#45792397059](https://github.com/Bella0960/web-runtime-lab/actions/runs/45792397059) stopped at gate 27/51, mapped from the candidate test plan to `tests/travel-storage.browser.mjs`. Release was skipped. The available sanitized output does not identify the underlying assertion or prove a product defect; root cause is NOT VERIFIED. No blind rerun or QA request mutation was made.
- **Changes in this task:** add the mandatory multi-window file-ownership protocol, risk lanes, narrow F1 criteria, one-coordinator batch release, verify/release deduplication, stage-specific failure handling, a read-only GitHub PR file-overlap scanner (`scripts/engineering-pr-conflicts.mjs`), `npm run eng:conflicts`, eight focused unit tests, GOV-006 backlog acceptance, and this durable execution record.
- **Safety boundary:** no product code, user data, QA request file, workflow, secrets, Worker, identity core, production target, or APK changed. The scanner is read-only and queries public PR metadata/filenames only. No QA deployment requested.
- **Checks:** eight focused Node unit tests cover exact overlaps, shared hotspots, same-module warnings, disjoint paths, branch exclusions, renamed files, unsafe paths, and empty-scan semantics. Full repository/remote API execution remains NOT VERIFIED until run from a complete checkout with `origin/main` and GitHub API access. No product build or deployment is applicable.
- **Next:** review PR, merge only with owner authorization; separately diagnose the travel browser gate and complete PR #507 adaptive-path acceptance before claiming the fast selector is globally active.


### GOV-006 scanner verification follow-up

- Fixed path matching for quoted or whitespace-containing Git paths, including both sides of local renames. PRs from forks with the same branch name are still scanned.
- The scanner stops with an incomplete result when the GitHub API quota is exhausted or the PR file list reaches GitHub's 3,000-file cap.
- Node 24.22.3 syntax check and 10/10 focused tests passed. The CLI regression used real Git commits, staging, and working-tree changes with simulated paginated GitHub responses.
- Ran `npm run eng:conflicts -- --json` from the GOV-006 checkout with a valid `origin/main` merge base. GitHub's anonymous rate limit prevented the full live scan. Its exit code was 1 and it returned no conflict report. Full authenticated scan remains NOT VERIFIED.

### GOV-006 live repository scan

- Eliminated per-PR API calls. The scanner reads paginated open PR metadata and derives changed paths from the pinned base and head commits in Git. It fetches missing commits without checking out another branch or changing local branch refs.
- Ran the CLI against the live public source from the GOV-006 checkout with no token. The scan completed across 174 open PRs in two API pages, found 136 PR/path overlaps across six branch paths, and exited 2 as expected. Cross-checked exact findings for PRs #300 and #547 against GitHub’s changed-file lists.
- Node syntax check, 10/10 focused tests, and `git diff --check` passed. The tests exercise paginated PR metadata, actual Git history, filenames and renames, and incomplete API responses.

### GOV-006 isolated QA batch assembly

- Added `npm run eng:batch` to collect ready task records and assemble their reviewed commits on the recorded QA baseline. The Git ref is created only after every ownership, ancestry, and merge check passes.
- The isolated Git test verified two independent tasks, preservation of existing baseline content and dirty working files, exclusion of an unfinished task, exact overlap rejection, and rejection of an existing integration ref. Together with the scanner, 11/11 focused tests passed.
- The current fixed QA workflow was inspected. A QA release, adaptive coverage expansion, and the live version/source receipt remain outside this local assembly verification. Source PR #507 is still open in draft and the active release policy keeps adaptive migration in acceptance.


### GOV-006 batch assembly hardening — 2026-11-26

- **Commit:** `e224abdd52955ce6257dc1ee37a028517df7656a` on the existing GOV-006 branch.
- **Changes:** batch receipts now include each task ID, base SHA, head SHA, and exact owned paths. Git failures include bounded diagnostic output; file-versus-directory merge conflicts expose the conflict type/path and abort before creating the candidate ref.
- **Tests:** the previous 11/11 focused checks are recorded above. One additional file/directory-conflict regression test was added in this commit. The updated 12-test combined suite has **NOT VERIFIED** status until it is rerun against this commit; do not carry forward the earlier pass as evidence for the new test.
- **GitHub status:** PR #546 remains open and unmerged. The current commit has two successful Netlify deploy-preview statuses, but no GitHub Actions workflow runs; these are not test results.
- **Automation boundary:** `eng:batch` still reads a coordinator-local task directory and creates only a local integration ref. Cross-window PR discovery, automated review/check evidence collection, remote candidate push, and one-shot QA request dispatch remain OPEN.
- **QA dependency:** the fixed reusable QA workflow requires the candidate source to contain the adaptive-release marker. The current #507 base branch's `scripts/qa-direct-release.mjs` lacks that marker; PR #507 head contains it. The live deployed QA source receipt was not read in this checkpoint, so whether the deployed baseline already includes #507 is **NOT VERIFIED**. Confirm this before attempting a batch release.
- **Safety:** no QA request, QA deployment, production deployment, Worker change, APK action, secret change, or user-data operation was performed.
- **Next:** implement a durable PR-backed task registry with explicit ready/review/test evidence; then add a safe remote-candidate handoff. Keep QA dispatch as a single coordinator-controlled action under the current release policy.


### GOV-006 PR-backed ready-task registry — 2026-11-26

- Added a shared registry embedded in each task PR, plus a command to register/refresh task ID, QA baseline SHA, current head SHA, risk lane, and exact required check names.
- Added cross-window discovery across all paginated open PRs, exact-head approval validation, required GitHub check validation, stale-head detection, complete changed-file pagination, and exact path comparison against the pinned Git diff.
- Added automatic task-record generation and reuse of the isolated batch assembler. The candidate is unique and create-only per QA baseline; optional push is non-force and verifies the remote SHA.
- Added a second ownership scan against non-selected open PRs. Exact path overlap and shared-core hotspot overlap reject the candidate; incomplete scans also reject it.
- Added owner-only workflow-dispatch entry and focused engineering-tooling CI. The workflow requires the exact current QA source SHA from the latest successful receipt; it does not guess a baseline or deploy QA.
- **Not yet verified:** run the newly added Node test suite on the current PR head and inspect the GitHub Actions result. No QA request, QA deployment, production deployment, Worker change, secret change, or APK action was performed.


### GOV-006 queue hardening follow-up — 2026-11-26

- Fixed the PR base-branch classifier for `integration/*` and `qa/*` task PRs.
- Commit-status handling now allows a pending legacy combined status only when it has no status contexts; named successful check-runs remain mandatory. A pending/failing context still blocks.
- Added optional task dependencies and topological ordering. Tasks whose prerequisite is not ready are excluded while independent ready tasks can continue; dependency cycles fail before candidate creation.
- Candidate push now uses an empty expected remote ref lease, preventing a race from updating a branch created by another run.
- **Validation status:** focused test additions are committed but not executed in this environment. The current branch has successful Netlify previews; Cloudflare Workers Builds for the production Worker reports `build_outcome: skipped` with no log lines. This is NOT VERIFIED, not a successful build.

### GOV-006 P0-1 dependency propagation — 2026-11-26

- **Commit:** `756d3e488dee3be58a93373da0e9d521515196a9` on the existing GOV-006 branch.
- **Root cause:** `collectReadyTasks()` parsed `dependsOn` from each PR manifest but omitted it from the registered ready-task object. The coordinator therefore wrote records without dependencies. The batch assembler receipt also omitted the dependency field.
- **Fix:** propagate `manifest.dependsOn` into ready-task records; preserve it in batch receipts and final included-task receipts. Existing topological sorting, missing-prerequisite rejection, and cycle detection are now connected to the production CLI data path.
- **Regression coverage added:** five `engineering-qa-queue.mjs assemble` CLI integration cases cover an unready prerequisite with an independent task, dependency/topological order, a missing prerequisite, a dependency cycle, and a standalone independent task. The direct batch test also asserts dependency receipt preservation.
- **Verification:** **NOT VERIFIED**. The current SHA has no GitHub Actions run. `.github/workflows/engineering-tooling-tests.yml` exists on this PR branch but returns 404 on `main`; therefore this PR cannot use that branch-only workflow as CI evidence. The earlier 29/29 result predates this patch and does not cover these changes. Netlify deploy-preview checks are not test evidence. The Cloudflare Workers Builds check failed and is not a code-test result.
- **Safety:** no merge to `main`, no official QA request/deployment, no production deployment, no Worker configuration change, no APK action, and no user-data operation.
- **Next:** execute the committed CLI suite in an authorized Node 22 runner. Do not mark P0-1 complete or start P0-2 until the five CLI cases and the focused queue/batch suites have actually run. Do not merge `main` merely to manufacture a green check.



### GOV-006 P0-1 test-fixture correction — 2026-11-27

- **Independent execution evidence:** Node.js 22.16.0, full checkout at `294032a42f00032cda34eed67622708761853b65`. Both queue/batch production CLI syntax checks passed. The three focused suites reported 29 passed / 5 failed; all five failures were in queue readiness tests before dependency selection.
- **Root cause:** the `runQueueAssembleCli()` GitHub API fixture returned only a successful `Node Tests` check-run, while each registered task manifest requires both `Node Tests` and `Vite Build`. The production readiness evaluator correctly blocked the fixture's tasks because the required build evidence was absent.
- **Independent production-path verification:** the five `assemble` CLI dependency scenarios were separately exercised against the unchanged production CLI with real temporary Git operations and simulated GitHub API responses; all five passed (unready prerequisite, dependency ordering/receipt, missing prerequisite, cycle rejection, and independent task).
- **Correction:** add a successful `Vite Build` check-run to the queue CLI test fixture, pinned to the same task `head` SHA. No production code or dependency logic changed.
- **Status:** fixture correction committed; rerun of the three focused suites on the resulting commit is **PENDING / NOT VERIFIED**. P0-1 is not marked complete until that rerun confirms all 34 tests pass.
- **Safety:** no merge, QA request/deployment, production deployment, Worker change, APK action, secret change, or user-data operation.


### GOV-006 P0-2 authoritative QA baseline guard — 2026-11-27

- **Current QA history checked:** all 95 runs of the fixed reusable QA workflow were present in the newest 100 repository workflow-run records (run numbers 95 through 1). The newest successful run #95 is verify-only: its release step was skipped and its immutable request contains candidate `4b49c0a95ea8cfedc8aa2007c061a1f6f6771431`. The newer failed run #92 is also verify-only (candidate `6c61b0395705848dfa898073709a651869e87b90`). The latest successful QA-only release is run #91; its request commit is `49cb60dee61617e4a2161c34330f170cf5190d65`, its release step succeeded, and its source checkout/log confirms deployed candidate `8abeaf52923ebcb39d5270dbe066b089d33b7faf`. PR contract runs #93/#94 do not supersede the release receipt.
- **Root cause:** the ready-batch workflow validated only SHA syntax. The queue accepted any available commit that satisfied task ancestry; it did not compare the supplied baseline with the latest successful QA-only release source SHA. A valid old baseline could therefore produce a candidate omitting newer deployed files.
- **Fix in this PR:** query the fixed public QA reusable workflow, distinguish successful release steps from verify-only runs, read the immutable request file at the successful release run's exact QA-repository commit, and use its candidate SHA as the only accepted baseline. Public QA metadata reads are unauthenticated/read-only; source PR discovery remains authenticated.
- **Guards:** validate before task discovery/assembly, carry the verified release receipt into the batch assembler/candidate commit trailers, and revalidate after assembly at the QA handoff boundary. The duplicate workflow-level preflight was removed so the same API validation is not needlessly repeated; the queue itself is the mandatory first step. If the QA source SHA changes, delete the local candidate ref and stop with the new required baseline.
- **Fail-closed cases:** missing/invalid release receipts, newer failed or active release attempts, ambiguous successful workflow runs, active QA release requests, and a successful manual-dispatch release without an immutable request-commit receipt cannot be used as a guessed baseline.
- **Live QA evidence:** the fixed reusable workflow ID is 428897690. Current run #95 (2026-11-26 15:17 UTC) is a successful verify-only request; run #92 is a failed verify-only request; run #91 is the latest successful release. Its immutable request at commit `49cb60dee61617e4a2161c34330f170cf5190d65` names candidate `8abeaf52923ebcb39d5270dbe066b089d33b7faf`, and its release step is confirmed successful. Runs #93/#94 are pull-request contract runs and are excluded. Run #91 job logs confirm the restricted checkout used exact candidate SHA `8abeaf52923ebcb39d5270dbe066b089d33b7faf`, the release ran with `QA_ADAPTIVE_RELEASE=1`, and the final isolated QA-only release/origin checks passed. The candidate's `qa-direct-release.mjs` independently reads the live `preview.mao520.com/qa-build-receipt.json`, requires the deployed source SHA to be an ancestor of the candidate via `qa-release-plan.mjs`, and rechecks the live receipt immediately before upload; a release that lands after batch assembly therefore blocks a stale candidate at release time. The queue guard queries workflow ID 428897690 and orders by latest run-attempt update timestamp, with run-attempt/run-number tie-breaks, so rerunning an older release cannot make a stale deployed SHA appear current.
- **Safety:** no QA request, QA deployment, production deployment, APK action, merge, or mutation of the QA repository.

- **Local verification:** Node.js 22.16.0 isolated batch assembler syntax check passed; the repository's batch assembler test file passed **5/5**. A separate Node 22.16.0 harness copied from the QA receipt guard logic passed **6/6** cases: latest release selection, stale SHA rejection, failed newer release fail-closed, manual release ambiguity fail-closed, baseline change during assembly, and older release rerun ordering. This does not replace the complete 25-test queue CLI suite.
- **Hosted CI:** no GitHub Actions run is attached to the current PR head; hosted CI remains **NOT VERIFIED**. No local test result is represented as a hosted Actions pass.


### GOV-006 CI trigger and exact-SHA check — 2026-11-27

- **Verified on current main:** `.github/workflows/engineering-tooling-tests.yml` and `.github/workflows/engineering-ready-batch.yml` are absent from main. A pull-request workflow introduced only by PR #546 cannot trigger that same PR; GitHub requires the workflow definition to exist on the default branch for `pull_request` events.
- **Existing fallback workflow:** `.github/workflows/chat-regression-contract.yml` does exist on main and includes `tests/**`, so the PR's added engineering test files match its current path filter. However, the repository's latest Actions run in the available run listing is dated 2026-11-21; there are no current PR #546 runs. The absence is therefore not explained by the new workflow file alone.
- **Repo state:** repository is public and not archived/disabled. The connected GitHub read capability does not expose Actions repository settings or credential provenance, so whether Actions are disabled/restricted or branch updates are being made with a workflow-suppressing token remains **NOT VERIFIED**. Do not claim either cause without the Actions settings or an independently generated user push event.
- **Workflow hardening in this PR:** remove path filters from the lightweight engineering-tools workflow (the suite is about 1.4 seconds locally), run once per PR update and on main pushes/manual dispatch, cancel superseded runs for the same PR, check out the exact PR head SHA, and print event/ref/head/actual checkout SHA/Node version into the job summary. This avoids missed dependency paths, duplicate feature-branch push+PR runs, and ambiguous tested-SHA reports.
- **Activation limitation:** because the workflow file is not on main yet, this change cannot create a hosted run for PR #546 before it is merged. No merge is authorized or performed. The existing main-branch workflow is the only available PR-trigger fallback; its run is still absent.
- **Verification:** workflow YAML is reviewed structurally; hosted CI is **NOT VERIFIED**. No tests, QA release, deployment, main update, or APK action were triggered by this change.
- **Required owner-side setting check:** inspect repository **Settings → Actions → General** and confirm Actions are enabled and permitted for the repository. Also confirm branch updates are made by a user/App credential rather than the workflow's own `GITHUB_TOKEN`, which suppresses downstream workflow events.

## 2026-11-27 · GOV-006 · P0-3 immutable candidate recovery

- **Status:** Implemented on the existing GOV-006 branch and covered by GitHub-hosted tests. PR #546 remains open; no merge, QA request, or deployment was performed.
- **Root cause:** assembleReadyBatch() rejected any existing local/remote candidate ref before checking for a prior receipt. pushCandidate() rejected every existing remote ref, including the exact same candidate SHA. A failed push therefore left a local candidate ref that the original command could not resume.
- **Local recovery:** candidate assembly now writes an atomic versioned receipt under Git's private metadata path maomao-qa-batch-receipts/qa-batch-<baseline>.json before any push. It records repository, baseline SHA, candidate SHA, branch, task IDs, task base/head/path/dependency data, PR numbers, QA source receipt, ownership warnings, and creation time. Re-running assemble <baseline> --push validates the receipt and resumes the exact same candidate without reassembling.
- **Remote behavior:** an empty remote ref is created with an empty expected-ref lease; an identical remote SHA is idempotent success; a different remote SHA blocks without overwrite. A missing local candidate object and empty remote ref fails closed and instructs the coordinator to restore the saved bundle rather than rebuilding silently.
- **Explicit invalidation:** node scripts/engineering-qa-queue.mjs invalidate <baseline> --confirm-candidate=<candidate-sha> removes only the exact saved local candidate when no remote ref exists. If the exact candidate is already remote, the coordinator must additionally pass --delete-remote; the command checks the QA release queue is idle and uses an exact-old-SHA lease for remote deletion. A different remote SHA is never deleted.
- **Ephemeral runner recovery:** engineering-ready-batch.yml now assembles locally, archives the candidate Git bundle and receipt before pushing, uploads the artifact for 90 days, and then performs the create-only push. A retry can supply the previous failed run ID via resume_run_id; the workflow validates the receipt, restores the exact bundle/ref, and reuses the same candidate. The artifact is not a QA release receipt and does not authorize deployment.
- **Hosted verification:** run [45879298762](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/45879298762), checked-out SHA  f8c387f2bdd30f7dc744c002b8b73c3ae6f97139, Ubuntu 24.04, Node.js v22.23.5: syntax checks passed; **48/48 engineering-tooling tests passed, 0 failed, 4.00 seconds**. Coverage includes first-push rejection and same-SHA retry, remote different-SHA protection, exact coordinator confirmation, remote-delete lease protection, and workflow artifact ordering/restore contract.
- **Not yet verified:** the new workflow_dispatch recovery path cannot be executed while its workflow definition is still only in this PR and has not been merged to main. The static workflow contract is covered by the hosted Node suite. The first real post-merge artifact upload/download cycle remains pending. No QA deployment has been attempted.


## 2026-11-27 · GOV-006 closeout checkpoint

- **Governance rollout merged:** PR #549 (PR-backed unified workflow) and PR #519 (root `AGENTS.md` / release rules) merged in order. PR #550 also merged to retire fixed Agent A–E lane assignments from `DEVELOPMENT_GOVERNANCE.md` and mark the legacy backlog assignment list as non-executable until its shared-file cleanup can be made safely.
- **Current main:** `9211c4a56a9001c2314aa0a38d76423125012705`.
- **P0-1 dependency path:** current main `scripts/engineering-qa-queue.mjs` passes `manifest.dependsOn` into the ready-task record. `tests/engineering-qa-queue.test.mjs` contains five production `assemble` CLI cases: prerequisite not ready, topological ordering, missing prerequisite, dependency cycle, and independent task. They were included in main engineering-tools run [45885303840](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/45885303840): Node.js v22.23.5, 49/49 passed, 0 failed. Draft PR #548 contained only a helper extraction/unit test on the old squashed GOV-006 base; it was closed as redundant, preserving its branch and history.
- **Latest QA-only release evidence:** fixed QA workflow run [45885895415](https://github.com/Bella0960/web-runtime-lab/actions/runs/45885895415), run #98, successful `release` request for source candidate `4b49c0a95ea8cfedc8aa2007c061a1f6f6771431`. Cloudflare account deployment list shows QA Worker `maomao-aw-qa-20261114` at 100% on version `735422b3-9179-43f0-ba7b-35d03e9f7f7c`, version number 179, deployed 2026-11-26T19:54:22Z.
- **Automatic batch NOT VERIFIED:** across 173 open PRs, none currently has a `MAOMAO_TASK_V1` manifest. The currently non-draft PRs inspected also lack an APPROVED review by someone other than the author on the exact current head. Therefore there is no eligible multi-PR batch to assemble. No workflow dispatch or candidate creation was performed.
- **Baseline compatibility blocker:** GitHub compare reports the latest QA source candidate `4b49c0a95ea8cfedc8aa2007c061a1f6f6771431` and current main have diverged; main has 130 commits not present in that QA candidate history. Main-based PRs cannot be presumed eligible for this deployed QA baseline; candidate tasks must be safely based on an approved QA/integration branch that is an ancestor of the exact receipt SHA.
- **Dispatch capability limitation:** the connected GitHub tools expose run inspection and reruns but no `workflow_dispatch` write operation. The owner-only `.github/workflows/engineering-ready-batch.yml` was not triggered by substituting a push trigger, request-file commit, or other workaround.
- **Shared-file cleanup prepared:** the retired npm alias `eng:batch` and static Agent A–E assignment block are removed on a dedicated cleanup branch based on the rebased PR #545 head. The cleanup preserves DATA-002/DATA-003 evidence, current GOV-006 status, Git history, and the internal batch assembler used by `eng:batch:auto`. It must land after PR #545 so the shared-file order remains explicit.
- **QA release:** no new QA release was requested because no immutable batch candidate exists. No production deployment, APK update, secret change, data migration, or user-data operation was performed.


## 2026-11-27 · ROLE-MIND-001 · PR #545 rebase

- **PR:** #545 · `ROLE-MIND-001/heart-history-isolation-20261126`.
- **原始 head：** `a063aca98e4650493b22454d4c5ae3943236afdf`；本次将其作为第二父提交保留，并将当前 main `1fa1d5d7386f66292c22610e84c7f38b1d6e48d2` 作为第一父提交，避免改写或丢失旧分支历史。
- **代码范围：** 心声策略独立模块、聊天详情接入、PWA v206 预缓存、心声隔离测试、聊天架构契约与回归基线。
- **数据边界：** 不修改消息 schema、角色/群 ID 或旧心声键；不删除旧数据。群聊历史必须以实际 speaker ID 归属。
- **测试证据：** 早期提交 `da8491775932f810ee51e284c1fed242e2e22222` 曾有 9/9 本地 smoke 记录；后续 head 又增加了键碰撞修复。当前 head 的完整 `test:chat:contract`、Vite build、Chromium 和手机 PWA 仍须以本次 rebase 后的 GitHub Actions/实测回执为准，不能沿用早期 smoke 代替。
- **CI 限制：** 既有 Cloudflare `Workers Builds: mao` 曾因账户构建分钟额度耗尽而失败/跳过；该项不是心声单元测试结果。Netlify Deploy Preview 不等于唯一 QA。
- **状态：** rebase 后等待本 PR 触发的 chat regression workflow；未合并、未发布唯一 QA、未部署生产、未更新 APK、未修改用户数据。
- **GOV-006 历史状态说明：** 本文件前文中关于“必须由非作者 GitHub 账号 APPROVED”及“QA source SHA 必须是 PR head 祖先”的记录属于当时历史快照，已由 PR #552 合入 main 的单一所有者审批与 PR merge-base/QA source 分离规则取代。

## 2026-11-29 — GOV-006 candidate conflict blocker scope

- Authorized change: keep complete candidate-level three-way conflict diagnostics for every open PR, but classify only non-Draft PRs carrying a `MAOMAO_TASK_V1` registration marker as hard blockers.
- Draft and unregistered PR conflicts remain fully visible as warnings; they are not silently dropped or treated as conflict-free. Malformed registered manifests remain conservative blockers because the marker is present.
- The candidate audit still blocks on any actual conflict with a registered active task, any incomplete audit, candidate-internal conflict, or required safety gate. The normal developer ownership scan remains unchanged.
- Changed files: `scripts/engineering-pr-conflicts.mjs`, `scripts/engineering-qa-queue.mjs`, `tests/engineering-pr-conflicts.test.mjs`, and this workflow document.
- Verification status at log entry creation: pending local/CI tests; no main merge, QA release, or production deployment.

## 2026-11-29 · GOV-006 · P0-5-3 candidate conflict audit scope separation

- **Failure evidence:** ready-batch run [46190219349](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46190219349), attempt 2, checked out main `9004ecb909f16e4fa2135477522b37b7a14f633b`. The candidate audit reported 149 path-overlap findings and 111 three-way content conflicts because it performed the content test against every open PR, regardless of whether the PR represented an active, owner-authorized task.
- **Root cause:** candidate-level conflict audit conflated the all-open-PR ownership inventory with the hard-block scope. Draft, unregistered, stale-registration, and unapproved PRs could block a separate QA candidate even though they were not eligible for the current ready batch.
- **Rule implemented:** retain the complete overlap inventory for every open PR. Hard-block content checks apply only to non-draft open PRs with a valid `MAOMAO_TASK_V1` manifest and a latest owner approval whose task ID and exact head SHA match the current PR. A malformed task-marker block remains fail-closed and enters the hard-audit scope. Draft, unregistered, stale-head, revoked, or unapproved PRs remain visible as advisory-only findings. The selected batch PRs are excluded from the outside-candidate audit because their own patches are already assembled and tested in the candidate.
- **Safety:** actual three-way conflicts in the hard-audit scope still block candidate creation/push. An active-scope PR missing from the complete open-PR inventory fails the audit. `npm run eng:conflicts` remains the full developer ownership scan; this change only scopes candidate handoff checks. No test is skipped or weakened; no PR/branch is deleted; no product runtime code, QA release, production deployment, secret, or user data is changed.
- **Hosted verification:** engineering-tooling run [46194031993](https://github.com/Bella0960/q7v2k9n4x6r8/actions/runs/46194031993) checked out exact implementation SHA `7aa9f338ef3cf551de723d736e5b2809b01c52d6` on Ubuntu 24.04 / Node 22; syntax checks passed and **73/73 tests passed, 0 failed, 7.55 seconds**.
- **Follow-up:** this commit records the completed hosted result in the execution log; it does not change executable code. The new PR head must still receive its own engineering-tooling check before merge. No QA candidate or release was created by this code change.

### 2026-11-29 — GOV-006 chat contract baseline differential

- Independent engineering change for [PR #582 evidence](https://github.com/Bella0960/q7v2k9n4x6r8/pull/582#issuecomment-7254150789). The existing `chat-regression-contract` job compares its pull-request event's exact base and head commits in separate worktrees. The GOV-006 manifest continues to use the Git merge base for path ownership.
- The same suite command and all base test names are required on both sides. The supported Node TAP format is flat and has unique test names, complete totals and matching exit status. Skips, TODOs, nested/ambiguous results, runner failures and missing commits fail closed. The summary records both SHAs and the full failure sets with new/fixed counts. Pushes to main and manual dispatch keep the absolute check. Other checks and the queue's existing readiness evaluation still apply.
- Exact comparison of base `1651b5afc5cc8ccf955122ebb1e83c5a1c997623` and head `acd7b2fc3849965ff9fc74cbfef800f2ade903bf`: 269 tests at each revision, 248 pass and 21 historical failures at each revision, zero new and zero fixed failures.
- After the updated workflow is available on the target branch, obtain a fresh pull-request event and verify the check summary against the current GitHub base/head before re-registering #582. GitHub reruns reuse the original event and workflow revision. Re-registration leaves the owner authorization bound to its original head.
- Follow-up for #583 adds the workflow's own path to its PR trigger and tests that routing and the existing gates at the workflow level. #583 targets `main`; #578 targets `integration/qa102-chat-core-base-20261129`. Candidate integration must retain #578's `test:chat:atomic:browser` and `test:group:governance` steps.


## 2026-11-30 | GOV-006-DEPLOYED-CONFLICT-AUDIT-001

- 从 main 独立修复新候选及恢复候选共用的硬冲突范围。复用集成记录查找，只有当前 QA 基线历史中 Task ID、实际 PR merge-base 和批准 head 完全匹配，且 QA 来源记录可验证，才将重叠降为 advisory-only。
- 仍保存完整文件重叠。已部署 PR 在审计期间更换 head、base 或登记时停止候选交接。新提交、错误或缺失记录仍走三方审计。保留候选组装、恢复证据与发布门禁。
- 以 QA 基线 `70f89001ebc4f1f523efbb470b054012736a6804` 及 #417、#566 的集成记录核对真实案例。此任务只提交治理工具 PR，未修改聊天 PR 或启动发布。
- 工程测试 101/101。完整所有权扫描覆盖 182 个开放 PR，记录 56 个同路径重叠和 270 个共享热点。以 #587 的现行 head 做只读三方复算，#417、#566、#578、#582 降级为 advisory-only，#584 在执行日志的真实内容冲突仍阻断候选。

## 2026-12-04 · CORE-AUTH-001 / CORE-CLOUD-001

- 基线 `f314fc22ea9ebaec0a42a3d9431033a7ff81cb1c`。择取 #584 邮箱与入口、#600 委托身份保护和测试，沿用现有账号与邀请码表。#585 的独立发件 Worker 保留在历史 PR，候选只接 Cloudflare 原生 Email Sending。普通账号 HTML 的隔离脚本沿用历史实现，放在账号专项目录并匹配 Worker 注入路径。没有动 R90/R91 候选。
- 迁移 `0017_mao_email_verification` 为追加式，运行测试使用隔离 SQLite。回滚候选使用代码回退，保留已存在的迁移记录与账号数据。
- 本地账号及管理专项 117 项通过。构建和产物隔离 3 项通过。真实本地 Workerd 两套专项通过，环境仅对 Node 的网络接口枚举使用回环适配，Worker 无运行补丁。邮件发送使用 Wrangler 本地模拟。
- Cloudflare 只读核验：应用入口代理到预览后端，预览 Worker 委托 `maomao-identity-core`，两者使用独立 SQLite namespace。预览 Cron 每五分钟，根域及身份相关域的 `mao-auth-preview` 每分钟，独立身份核心无 Cron。三个身份/后台 Worker 均未见 EMAIL 绑定，Email Sending 当前 `verified_only`。QA 变更待单独批准。在拟定的隔离身份权威接入 `EMAIL.send` 绑定与 `MAO_EMAIL_FROM` 前，仍需核对获准的测试收件地址与发件域状态。
- 云端续接仍待 Codex 真人模块、接口回执及公共集成。当前 main 的调度器可排任务，现有生成执行依赖已配对前台设备。关闭页面后服务器端生成、云端同步冲突恢复、真人消息通知和 Android/iOS 锁屏均待完整验证。服务器端生成需要明确的用户同意及云端角色上下文与模型执行契约。真实 QQ 邮件待验，QQ 账号归属待官方授权条件。无合并、发布、生产写入或真实数据迁移。

## 2026-12-04 · CORE-INTEGRATION-002
- 整合账号与真人模块、迁移、教程、通知接线和单发件适配。运行与剩余事项见 CORE_INTEGRATION_002.md。

## 2026-12-04 · CORE-CLOUD-003
- 基于 #624 head 95522e9。追加角色简介及版本 CAS 接口和服务端主动联系执行器。默认关闭；当前只接受同库账号、明确提供的角色简介和已绑定设备会话，沿用队列、调度 gate、现有出站及恢复路径。测试使用 SQLite 与合成模型输出。
- 情侣历史成功判断断言与已有严格布尔判断对齐，保留写后回读和失败提示。
- 待接入角色授权客户端、委托中央会话及推送、真实 Workerd 关页生成、联合 R90/R91、通用同步和真机。无生产或 QA 写入。

## 2026-12-04 · CORE-FINAL-004
- 角色单聊接入独立云端消息页，用户明确填写简介与时段后排队。存储同账号/设备作用域，SQLite 出站使用现有回执协议。
- Chromium 关闭全部前台后，真实 Workerd scheduled 调用隔离模型替身，消息进 SQLite，再用 VAPID 加密投递到网络替身，重开两次仅有一条消息。修复 Workerd 不支持 Web Push redirect:error，使用 manual 并按状态拒绝重定向。
- 当前验收为同库账号、独立角色收件箱。中央委托环境的后台会话接口、真实模型/VAPID 服务及真机与真实邮箱待验；通用同步和联合组批冻结。

## 2026-12-04 · CORE-FINAL-004 续接（Work 额度耗尽）
- 基线 #624 `0868c0c39a3ea7a0356ff3a1ab272ab1f33cbe51`。原 head 9 项 CI 中 8 项通过，Performance Budget Gate 的 P0-02 浏览器断言要求预缓存全部 HTML，缺少需在线鉴权的 cloud-inbox。源码清单还存在相对真人页面路径未被 SW 排除的问题。
- 统一 SW 预缓存、请求绕过和激活清理的鉴权页面判断；测试保留普通页面完整预缓存和离线聊天断言，增加受保护页面不进入应用缓存的负向断言。模拟清单仍提供所有 HTML，用于验证 SW 独立防御。未改变账号、消息数据格式或权限，不合并、不发布。新 head CI 与完整冲突扫描仍待核证。


## CORE-CLOSEOUT-005 — delegated background identity wiring (candidate, not accepted)

Base `89309d6915331d7ef20900bdac7f5b251177d1a6`: 9/9 historical CI success. Add opt-in central background session digest verification over the existing identity Service Binding, with a separate shared secret and explicit issuer flag; no raw browser token stored or returned. Check exact local device/account/session and fresh authority before generation and persistence, and after Web Push crypto before network dispatch. Keep local synchronous final guards, opt-out and legacy paths. Account/background synthetic two-SQLite regression added to existing CI. No migrations, production configuration, releases or real credentials changed. Not locally executed (container cannot resolve GitHub); new exact-head CI, two-Worker browser/close-page delegated test, social notification client and full conflict/registration/QA acceptance remain required. Owner-controlled configuration: set `MAO_BACKGROUND_IDENTITY_ISSUER=true` on isolated identity core and the same separately generated `MAO_BACKGROUND_IDENTITY_SECRET` on it and the isolated app worker via secret management; do not enable before review or copy production secrets. Rollback: disable executor/issuer, remove secret from isolated app; retain all existing data.


CORE-CLOSEOUT-005 follow-up: add explicit social-only notification opt-in/out in existing friends page (shared scoped device and subscription; no implicit consent); bind final delivery to the exact consented session, permit server opt-out even when the browser subscription is absent. Extend existing Chromium/Workerd fixture to run in delegated two-Worker mode with independent SQLite and real Service Binding; synthetic model/Web Push receiver only; central revocation after closing all pages must block further model calls. Both same-store and delegated tests are wired into existing account verification CI. Tests awaiting exact-head remote execution, no real external delivery claimed.

## CORE-JOINT-017 — isolated QA enrollment compatibility

- The delegated app forwards enrollment only to the explicitly enabled isolated authority after checking its configured founder and readiness. The authority reuses QQ email verification, atomic pending-account creation, and the targeted one-use invite transaction. The flow issues no browser session until a separate login. Production configuration and standard registration retain their existing entry points.
- The account CI includes the SQLite enrollment scenario. A synthetic delivery supplies the real generated challenge through the normal send endpoint. Tests cover incorrect and consumed codes, rollback after a duplicate-username insert, wrong-account and reused invites, and credential isolation.
- QA preparation uses the existing preview origin and separate authority/app SQLite namespaces. Enable enrollment on both components only after confirming the expected initialized founder and the isolated authority's mail binding. Keep production bindings and configuration untouched. Actual QQ delivery, external model, lock-screen notification and cross-device sync require separate acceptance.

## CORE-JOINT-018 — conflict preservation and cross-device checks

- Restored the #614 QA-only canned message path from enqueue through Cron and outbox. It stays out of ordinary model queues, observes opt-out and the existing rate limit, and retains the current migration ledger. The older release preflight job was bound to #614; #625 uses its current recurring account, migration, chat and PWA gates.
- The cloud inbox now exposes explicit sync on a fresh signed-in device, reads all cursor pages, and retries on reconnect for already enrolled devices. Its Workerd/Chromium fixture covers separate browser storage, offline recovery, stale-version rejection, revocation and a separate account. Shared local data and ordinary chat history are outside this inbox protocol.
- The production Worker again honors the mode-aware social migration inventory. A fresh delegated gateway skips the authority social tables even when feature flags are set. Existing tables and ledger entries are retained. The Workerd fixture checks the actual Worker constructor and the unavailable social consent response.

### 2026-12-05 · CORE-JOINT-023

- 从诊断分支已上传的 TRAE 备份 `caa15b77` 继续修复。在 Chromium 和 WebKit 下，后台云端诊断各通过 10/10。测试单独检查共享账号的只读会话探测，并继续要求每次后台诊断请求携带当前管理员账号上下文。
- 共读浏览器门禁在 375、390、430 像素通过。测试通过空段落入口打开段评，展开角色邀请，分别验证个人发表和邀请角色回复，同时保留未读内容隔离、异步结果归属、刷新恢复及写入失败时停止请求的检查。
- QA 登录验收恢复对实际加载的精确版本脚本和密码提示规则的检查，定向用例 23/23。保留原版 QQ 信函和 R91 界面。
- 门禁全量复测、受影响 CI 和候选登记仍需以对应提交的结果为准。本记录未授予 QA 发布或生产部署权限。
- 承接 #630 与 #633 重叠部分。真人聊天在响应正文解析期间关闭时拒绝迟到结果，429 和网络错误按重试条件处理。加密聊天增加有效会话下缺失及错配账号上下文的拒绝断言，并接入现有账号 CI。

## 2026-12-06 · R91-V11-DELIVERY-037 · 手机连续导航整改

- 依据所有者 27 秒录屏及总控 #10 的 DELIVERY-037（评论 7447090908），从线上 QA 回执 `9e250173583653224941482e278d2f42408b3891` 建分支 `fix/R91-DELIVERY-037-phone-navigation`。未改 main，未合并、未部署、未更新 APK，未上传录屏或真实聊天内容。
- 按录屏顺序修复：聊天列表多行操作同时展开；切页整屏白屏；“我的”返回聊天时旧首页标题/头像及原生操作层闪现；云端消息链接原生蓝下划线和换行；单聊钱包权限裸复选框及布局错位。首帧关键 V11 规则内联，完整增强样式异步加载并有重试；页面隐藏、滚动、外部触摸、往返恢复时收敛滑动行。钱包保留原账号/角色作用域存储键与真实读写，只改界面和单次行点击切换。
- 数据与回滚：未修改消息、角色、账号、群 ID 或存储 schema；无数据迁移。回滚仅需回退本组提交并恢复对应 Service Worker 缓存版本，用户本地数据保持不变。旧微信/氛围等合法主题选择器继续保留，关键首帧规则只作用于非微信默认 V11 首页。
- 验证：本地完整顺序 Node `2839 tests / 2838 pass / 0 fail / 1 skipped`（既有 quarantine）；聊天定向 213/213、气泡 40/40、世界书账号隔离 31/31、PWA 旧缓存升级 17/17、PWA 契约 26/26、最终契约 34/34。`npm run build` 通过。连续 Chromium WebM 为 `/tmp/r91-037-delivery.webm`（12.92 秒），并逐帧检查慢 CSS 下的聊天→联系人→空间→我的→聊天及详情/设置；无 page error。未验证真机 Android/iOS、真实运营商弱网和真实 bfcache。
- 首个候选 `0971607f78f3034ce4dbdcfb50320bda5215ecd1` 已推送 `r91-v11-product` 与只读验证引用 `qa/r91-v11-delivery-037-0971607f`，并登记 PR #635。固定 QA verify 请求提交为 web-runtime-lab `0a65ce740a1534eec2cd31aa27bed397f9088cca`、run `47586083768`，仅 verify、不部署、publish/receipt 跳过。
- CI run `47586010977` 的新浏览器用例在 Ubuntu 失败于固定 `dock width>=380`：实测 378px，但 `radius=0`、无操作层外露，属于宿主滚动条导致的视口宽度差异，不是旧胶囊 dock。测试断言改为 dock 与实际 `.phone-mockup` 同宽且左右间隙≤2px，继续严格检测旧圆角/悬浮几何；未删除或放宽任何产品安全断言。`94eade653b107d1f1b28d5484bea7bf0efb2a9aa` 五项规定 CI 全 success，固定 QA verify run `47587351136` success（不部署）；该 SHA 随后被下述新增竞态修复取代，不能作为最终验收 head。
- 连续复核额外发现真实竞态：列表异步重渲染会替换手势中的行，且慢资源下迟到的初始 `pageshow` 会关闭首次滑动结果。永久回归新增“第 3 次 pointermove 中途调用真实 renderChatList”，旧实现必现 0 行展开。修复使用稳定会话 ID 重绑定当前节点、仅 bfcache `event.persisted` 恢复时无条件复位、以 `activeId` 跨重渲染恢复唯一展开行，并抑制本次滑动的尾随 click；操作按钮、取消删除、保存失败和正常点击路径保留。JS 版本 `20261206delivery037b`，SW `phone-app-pwa-v316`，无存储 schema 变化。
- 最终本地证据：生产构建通过；同一连续导航用例 3/3 通过，375×812 与 430×932 各通过，源服务与构建预览均通过；聊天契约 280/280、气泡 40/40、世界书注入 14/14、PWA 旧缓存升级 17/17。最终 120 个采样中 42 个首页帧标题均 31px，重叠/闭合操作外露/多开/旧 dock 均为 0，最多 1 行展开。脱敏 WebM、逐帧 JSON 和摘要保存在工作区未跟踪目录 `.qa-evidence/`，不提交公开仓库、不含真实聊天数据。精确最终 head 的 CI、冲突扫描和 QA verify 待提交后补记；线上 receipt 仍为 `9e250173…`，未发布、未合并、未动生产。

## 2026-12-09 | Archive V19 正式接入第一批（未交付）
- 依据所有者最新直接施工指令，在现有 #640 / arch-004/delivery-consistency 非强制追加提交，不新建施工线，不覆盖未同步本地分支。基线 e475234f670218bc0f77c5792e65657e08f61f1d；本地 arch/core-integration-20261206 及其源码仍未恢复，未来须按三方差异合并原成果，禁止直接丢弃。
- 原始 V19 文件 202168 bytes，SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a，实际核对。第一批实际源码 f4a23615 / 49f8c96c：chat/chat/chat-detail.html 默认主题单聊顶栏、文字 BACK/MENU、角色名键盘/点击接现有 openChatModeSheet、15px 半透模式面板；保留四模式真实角色 ID、路由、状态、云端消息、通话、其他主题和群聊。QA 诊断在 V19 模式中移至弹层标题，其他主题原触发保留。未改存储 schema/数据。
- 测试增量 cb14ddb2：tests/r91-chat-ui-contract.test.mjs 原断言全部保留，新增20个静态匹配断言在取得的真实远端源码上逐一检查，20/20。未执行 Node 全套、真实浏览器、构建、eng:conflicts 或51项完整门禁；该 head 暂无可读 CI 结果。原 PR manifest/owner approval 仅对旧 SHA 有效，本次不能据此 READY 或发布。
- 当前仅单聊顶栏/模式局部接入，未完整退役旧视觉。后续以原 V19 33页源码接入所有真实功能、无气泡流、头像偏好、心声、翻译、矩阵、群聊及其他页面；补齐本地成果衔接、冲突核验、精确 head 登记和独立验收。未申请 QA、未合并 main、未发布生产；不得作为完整 V19 候选交付。

### Archive V19 第二批：单聊消息区与底栏（2026-12-09）
- 实际产品提交 23f9754c：从原 V19 样式逐项接入单聊默认主题的普通文字无填充流、14px 衬线文字、30px 间距、细线时间标记、译文/引用、相纸图片、细线语音、[ + ] / [ SEND ] 输入栏和原真实加号面板文字矩阵。保留原多选、发送、消息渲染及全部功能 DOM/事件；非默认主题及群聊不受新增作用域影响。仅新增一个独立 style 块；剥离该块后与上一提交的 chat-detail.html 完全一致，15 项既有接口/DOM 锚点计数未变。
- 4970fc47 新增契约测试；实际远端源码静态匹配 24/24，既有9项功能入口存在性 9/9。尚未实际运行 Node 全套、浏览器、构建及固定发布门禁；静态匹配不等于功能通过。原头像开关、积雪、完整矩阵细节与后续页面待接入；本地未同步成果仍需三方核验。未合并、未发 QA/生产，非完整 V19 交付。

### Archive V19 第三批：原稿细节逐项复核（2026-12-09）
- 所有者明确要求原 V19 的英文、编号、微交互、留白全部保留；禁止以泛化极简设计替代。再次读取原稿 202168 bytes，SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a；不修改原文件。以原稿第11、151–176、179、225、506行及 matrixItems/extraItems/translateMatrix 实现为准。
- 16920acb：修正此前时间标记边框和字号偏差，恢复 ARCHIVE / CHAT ↔ [ 对话档案 ]、Write something…、CHAT MODE / SELECT、角色名称、01–04 编号、[ ON ] / [ SELECT ]、[ CLOSE ]，保留真实输入状态、四种原模式及角色路由。角色档案05、独立头像06及对应真实设置尚未接入，不能宣称模式菜单完全还原。
- 2cbb31f5：恢复 01–10、11–21 原英文顺序、[ MEDIA ARCHIVE ] / [ COMM & TOOLS ]、[ TRANSLATE ] ↔ [ 原 文 ]、MORE 折叠及编号。适配层只委托现有真实控件的 click，不删除原有按钮和事件；动态额外入口保留。CAMERA、FILE 暂无已核实真实处理器，保留设计位置且禁用，待实现后再验收。没有将模拟样机业务拷入产品。现仅默认单聊主题接入，群聊、首页、朋友圈、我的、设置等未完成。
- de37f3fd：更新过期的状态按钮断言（新原稿要求双语切换，角色名仍负责打开真实模式），增加21项静态正则检查及21个原英文标签顺序校验，均通过；Node 全套、真实浏览器、构建、冲突审计及完整51门禁尚未执行，CI 查询未返回运行。禁止把源码检查当作完整视觉/功能验收，未申请 QA、未合并、未发布。下一批：接通真实 CAMERA/FILE、05/06 角色档案/头像及文字积雪，并逐页使用原稿精确比对。

### Archive V19 第四批：会话独立头像偏好（2026-12-09）
- 再次实读唯一 V19 原件 202168 bytes，SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a。核对 chatAvatarPrefs/chatAvatarStatus/showChatAvatarSettings、26px/2px 方形灰度头像样式，及 syncSnow 仅用于线下场景的原始条件。
- 产品提交 04572c64：添加原稿06聊天头像入口和 CHAT PORTRAITS / DISPLAY 01–03 菜单，默认双侧关闭、独立控制、状态 [ ON ] / [ 01 / 02 ] / [ OFF ]。有可确认账号时按账号+会话保存偏好并回读验证；无法确认账号时仅会话页面临时状态，不跨账号写入。03头像管理使用原真实 avatar-manager.html?roleId= 路由；复用原角色和本人头像渲染，不修改头像资源、消息、身份或记忆。仅默认单聊主题显示层接入。
- d30a5709 增加22项静态源码契约检查，逐项匹配通过。尚未验证真实浏览器持久化、虚拟列表高度变化、账号切换及手机视觉。05角色档案、点击头像查看完整对应档案、设置页对应开关、线下文字积雪、CAMERA/FILE、其他页面尚未接入；不得用临时视图冒充完整原稿。未恢复本地未同步分支，未完成冲突审计、51项门禁或QA验收，未合并/发布。

### Archive V19 第五批：全聊天旧视觉冻结范围确认、顶栏与跨模式积雪（2026-12-09）
- 所有者最新决定：聊天模块全域唯一 V19；旧聊天、旧头像布局、旧音乐入口视觉、旧通讯录、旧朋友圈、旧我的、旧底部导航及旧设置等视觉版本全部停止继续开发，不再作为最终可见界面；真实业务、数据、角色/记忆、世界书、主题偏好记录和必要回滚能力保留。原稿英文、编号、留白及全部设计细节以原 V19 为准，不擅自删除。唯一授权新增的视觉调整：原文字积雪扩展到线上和线下，可由对话设置中的独立开关控制。冻结决定不等于全域运行时退役已完成。
- cc2b15f4 / c3bb0e5d：新增共享 archive-v19-text-snow.js，继承原 V19 120粒子、600积雪上限、4层碰撞及50px扫雪半径、白色雪粒和触摸扫雪；限制至消息/文字区域，pointer-events:none，页面不可见/减少动态效果/关闭时停止并清理；按已验证账号+会话同一键持久化，默认 ON，无账号上下文不写入跨账号偏好。8cfe104e 对话设置增加原稿04文字积雪 [ ON ]/[ OFF ] 控件；1e2e5742 / cca04bbd / 5ebed8bb 接入实际线上消息、长线下 story、短线下 travelView，非模拟样机。
- e829aa0f：shared/js/nav.js 在聊天、通讯录、朋友圈、我的四个现有主路由不实例化旧底部 Dock，改为 V19 CHATS / CONTACTS / MOMENTS / ME 顶部文字导航，按页面显示原稿 SEARCH/ADD、NEW、SYSTEM；ADD 保留原文与编号，连接原有角色管理、创建群聊及原授权扫码入口。e42c176d 保留真实未读角标，原跨页通知与NPC脚本入口仍在；其他模块导航不变。搜索暂委托原真实搜索/输入，未完成原 V19 搜索浮层视觉；未确认其他脚本是否重注入旧底栏，待浏览器核验。四个主页面主体和子页仍需逐页替换，不能称旧版全部退役。
- cf9ff3e1：12项实际 JS 偏好逻辑测试 + 28项静态源码检查通过，另验证导航/通知模块可解析。未运行完整 Node 回归、真实浏览器、51门禁或冲突审计；未完成本地未同步成果的三方衔接。未发布QA/生产、未合并main，不是交付回执。下一阶段集中完成首页/通讯录/朋友圈/我的主体及群聊、设置和音乐入口等剩余 V19 原稿迁移，再统一完成视觉、功能和发布验收。

### Archive V19 第六批：四个主页面主体替换（2026-12-09）
- 原件再次实测 SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a，原稿不改。按 owner 要求不重新设计。229f9454 首页实际移除旧双卡和白色拱形主体，替换单幅封面、原稿标题、右侧编号头像、档案列表及 ARCHIVE INDEX；沿用真实角色、群聊、真人会话、邀请和封面存储，停止实例化首页微信旧模板。1a7b0e32 通讯录实际改为 CONTACT INDEX 折叠目录、编号头像和可展开联系人条目；真实搜索及已保存群仍在。930af881 朋友圈实际改为240px封面、档案身份与真实数据统计、时间轴和文字点赞评论；原有发帖、角色发帖、评论、封面上传及可见性逻辑保留。17a583d3 我的实际移除旧资料卡和菜单卡，替换 ARCHIVE / 01、PORTRAIT / 01、SYSTEM ARCHIVE、个人功能折叠目录；真实资料、日记、资料库、钱包、个人主页、摇一摇及封面上传入口保留。
- e57eae6c / fab9f4c9：保留原真实滑动操作存储和移除会话不删除历史逻辑，调整为 V19 PIN/MUTE/UNREAD/DELETE 两列 178px 文字矩阵，停止新主页面和 V19 私聊的旧兔子默认头像注入。f53af860 新增48项静态源码断言，实际逐项执行通过；四个主页面非空内联脚本已做语法检查。未完整跑 Node 全套（批量取21个文件触及工具调用上限）、真实浏览器、构建、冲突审计或发布门禁，不能作为完整 V19 交付。
- 未完成项：原稿封面素材默认值、首页翻译细节、通讯录分组管理/精确名片及人设跳转、朋友圈展开评论与删除的原稿交互、收藏/黑名单/隐私子页真实功能、我的档案统计完整接入、群聊/设置/音乐及其他子页整体替换、非默认旧主题退役、旧脚本残留视觉和本地未同步成果衔接。所有页面仍需真实浏览器逐页对照。未合并、未发布、未申请 QA。

### Archive V19 第七批：纯灰默认头像（2026-12-09）
- 所有者明确撤销旧兔子头像及其他图案默认头像要求，统一采用无图案、无文字、无渐变的纯灰留白，保留原稿各页面头像尺寸/排版、真实上传头像及原始资料数据。
- 24a8ff6e / 85840411 / e06b11e1 / e88e80c2：停止旧兔子注入，历史兼容素材 avatar-bunny.svg 改为仅含 #dedede 矩形；聊天公共显示层默认头像、字母、人形、失效图回落纯灰，保留真实头像与群成员真实图片。深色模式灰块 #444。未删除用户头像或聊天数据。
- f8fa25ad / 34dfc19c：识别原编辑资料内置三种动物头像数据 URL 的长度及双校验指纹（实际三种均匹配，非内置测试值不匹配），移除旧动物预设菜单，编辑资料仅保留一个纯灰默认选项。历史内置头像只在显示层替换，不批量写回资料。真实上传流程保留。
- 00295227：更新已失效的旧兔子契约，新增灰块及保留图片的行为检查，27/27 在模拟 DOM 和真实远端源码上通过；另3种旧预设识别检查通过。尚未实际运行完整浏览器、51项门禁及QA发布；对话设置、线下等未全部完成 V19 迁移的子页仍需检查默认头像，不能称全项目已完成。未合并、未发布，V19原稿不改。

### Archive V19 第八批：对话设置及群聊设置主体（2026-12-09）
- 所有者明确继续完整整改；原 V19 英文、字号、排版、折叠方式优先，缺失的既有功能按同一设计语言补入，不另创风格。再次取回原件并实测 SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a，不修改原稿。
- db1df524 / b7d53d93 / 2964da5c：现有 chat-settings.html 实际增加 V19 PERSONAL ARCHIVE、IDENTITY / PROFILE、SETTINGS INDEX 及七组编号折叠目录，居中英文顶部导航，现有真实设置控件迁入目录而非复制新逻辑。原 151 个 ID 逐一比对全部保留；保留原群聊可见性和权限边界、世界书、真实记忆、清理确认、消息偏好及落雪开关。聊天头像开关复用已知账号+会话的同一偏好键，无账号不写；bfe1e049 增加从设置返回/跨页更新时刷新真实聊天头像显示。上下文条数/时间/气泡/音效标签从原真实状态刷新。原稿森林封面尚未本地化，当前灰色占位；未接入角色完整档案/共享文件等缺失入口，现有群资料旧隐藏区未强制显露。
- 2a8cb000 / 7316b928 / 219160b2 / 98ba8993：现有 group-settings-home.js、group-play.html、group-settings-layout.js 实际改为 V19 封面、带真实群 ID 及成员数的身份档案、四列编号成员、展开/收起、INVITE/REMOVE、GROUP/NOTIFY/ARCHIVE/GROUP PLAY 目录及居中英文导航。保留现有真实群管理权限检查、原组存储、图片更换、群主限制、邀请/移除、置顶/免打扰、群记忆等处理器，保存后保持目录展开状态。缺省群头像为无图案灰块；成员真实头像保留。原稿群二维码、文件/相册、部分设置浮层及群聊消息主体仍未完整适配，不得作为完整页面验收。
- 59431179：新增两组契约共77项断言实际逐项检查通过，原151 ID 无缺失，修改的脚本通过 JS 解析检查。GitHub 当前 head CI 查询为空，容器 git DNS 不通，未完成真实浏览器、完整51门禁、冲突审计、本地未同步成果衔接；未合并、未发布 QA/生产，非交付回执。后续继续群聊消息区、工具矩阵、音乐入口及全部剩余子页的 V19 接入、真实功能和视觉验证。


## Archive V19｜新窗口唯一接管交接（2026-12-09）
所有者要求因手机长对话卡顿切换新窗口。旧窗口停止施工；新窗口继承同一 PR #640、同一分支 arch-004/delivery-consistency，不另起施工线。交接前产品及日志基线 de9a6ba6521229129bcaca05f83d8d0024dda1f7；接管时重新核对 PR 最新 HEAD，若后续只有本交接文档变化则直接继承。首先读取 Bella0960/web-runtime-lab#10 最新指令、AGENTS.md、docs/engineering/RELEASE_POLICY.md、本文 V19 第一至第八批记录及实际源码。原设计文件在所有者文件库 archive-preview-v19.html，202168 bytes，SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a；取得完整原件后逐页比较，不修改原件，不以新样机替代。

### 所有者最新设计决定（覆盖以前偏好）
V19 是唯一视觉定稿，完整保留英文、编号、字体、留白、装饰线、布局、折叠和微动效。清冷、克制、优雅，档案式排版；不套用旧微信/iMessage 或萌系界面，不做局部换皮，不生成新设计图。缺少的旧功能按其所在 V19 页面现有设计语言补齐，不堆图标、不擅改已确认设计。默认头像只允许纯灰无图案 #DEDEDE（深色模式 #444），兔子、猫、人形、字母、渐变等全部退役；真实上传头像与原始数据保留。线上、短线下、长线下共用文字积雪开关，默认 ON，保留触摸扫雪，开关位于对话设置。左右聊天头像独立显示、默认关闭。四个主页面只允许 V19 顶部 CHATS / CONTACTS / MOMENTS / ME，不恢复旧底栏。旧视觉冻结不等于删除业务功能；禁止旧版运行入口反向覆盖 V19。

### 已有实际成果，不重复建设
1. 第一至三批：私聊真实顶栏、消息/输入区、原文 ACTION MATRIX 21 项及翻译、真实模式菜单部分接入。
2. 第四批：独立头像偏好和头像管理接入。
3. 第五批：共享文字积雪模块接入三个场景，设置开关与 V19 顶部导航、未读提醒。
4. 第六批：四个主页面主体结构替换、真实滑动操作矩阵。
5. 第七批：默认纯灰头像、退役内置动物头像、保留上传图片。
6. 第八批：对话设置编号折叠目录、原151个控件 ID 保留、群聊资料与成员目录、高级设置及头像开关同步。77项新增源码契约断言通过；各批历史检查见上文。以上均已提交远端，但不是完整视觉/运行时验收。

### 接管后的剩余工作（以真实代码与原稿差异为准）
优先补齐群聊消息主体、群聊工具矩阵及线上/线下布局，接通 CAMERA/FILE、完整角色档案、头像点击与共享文件/相册等真实能力；然后处理聊天音乐入口及其子页、搜索浮层、通讯录分组与名片、人设入口、朋友圈发布/评论/删除、我的收藏/黑名单/隐私和档案统计、对话设置剩余细节、原稿默认封面素材、其他原稿页面及旧主题/旧视觉残留。逐页对照原稿33页，不重复重写已有效的代码。所有未完成项均以实际核查为准，若已完成只验收，不再次施工。不得把禁用、占位或模拟控件计为真实功能。不要扩大到小手机其他非聊天模块。

### 验收及发布
目前未完成真实浏览器验收、全套回归、冲突审计、51项固定发布门禁；QA 未发布，main 未合并。查询 CI 此前无运行记录；不能据静态检查宣布95分。此前本地未同步 arch/core-integration-20261206 及 e2cf97a9 等成果仍未恢复，不能声称已继承或覆盖。优先通过已有 GitHub 工具核查当前真实基线及冲突，保留所有未同步成果、业务数据、角色记忆、世界书与权限。实际修复后执行原有完整回归，按375/390/430等手机视口打开真实页面操作、截图与原稿比对；发现问题继续修，100满分95及格，51/51固定门禁通过后提交唯一 QA 发布申请至总控 #10，按授权发布 preview.mao520.com，核验线上版本和真实手机体验。禁止擅自发布生产、降低测试标准、重复派工。用户只有手机，不要求其下载施工包、使用电脑、手改代码。未完成的状态必须如实报告，不把设计意图或源码断言当成交付。


### Archive V19 第九批补记与旧视觉运行入口退役（2026-12-09）
- 所有者再次明确：聊天全面使用 V19，旧视觉退出运行，不再作为可选回退布局；保留原始功能、用户数据、历史配置及源码回滚证据。原稿 SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a 本轮实测一致。
- c8c1faa2 / 9c29dfc2：群聊共享 V19 对话流、输入区、矩阵与顶栏，群成员名及头像网格保留，群投票/接龙/通话委托原真实控件，群工具权限入口与私聊模式隔离；21 项新增隔离断言在实际源码和 V8 替身中通过，非完整浏览器验收。81f3abf6 对照原稿将群工具原文更正为 POLL / CHAIN / GROUP CALL。
- 接管时发现同一远端分支已在 9c29dfc2 后追加主题退役提交；已核对差异并继承，不覆盖。包括 ChatBeauty 仅允许 default（V19 运行标识），chat-page-theme 及 chat-list-theme 退役旧布局选择，美化/主题商城入口整改、旧 CSS/JS 加载入口移除；尚未完成全部消费者、PWA 旧缓存及全套测试核验。
- e088dccc：现有 tests/wechat-theme-browser.mjs 改为验证旧主题配置仍存储但不能覆盖 V19，原 375/390/430 三视口、五页面、横向溢出、运行错误检查保留；新增旧主题重新激活拒绝、旧样式不加载、V19 SEND 原文与无旧悬浮发送控件的断言。仅语法解析通过，浏览器未执行。未降低安全断言；其他旧主题测试的过时视觉预期仍须逐一核查。
- 74b9ea76：ME 移除旧 profile/atmosphere 主题的四个 CSS/JS 入口，原15个 ID 保留；原来仅氛围主题可用的日记收藏、音乐收藏、海报作品三个真实路由迁入 V19 FAVORITES 编号目录，保留返回及键盘焦点。默认头像本地渲染直接清空为 #DEDEDE（深色 #444），真实上传照片仍显示。未新增伪收藏记录。
- 81f3abf6 / a208c733 / 2632b60f / d8a081a7：详情、首页、通讯录、朋友圈退出残留氛围控制器，共删除11个旧 CSS/JS 引用（不删除历史文件）；各页原 ID 全部保留。52b7f26d 新增17项源码断言实测通过，同步群工具原文断言。未做用户数据迁移。
- 状态：五个聊天主界面不再加载上述旧主题控制器，并非所有聊天子页视觉已退役。旧 R91 共享层仍有业务/头像/滑动等消费者；不能整文件盲删，须继续拆分旧视觉、保留真实功能。线下、个人动态、通话、附件、角色档案、黑名单及其他未完成子页仍需按 V19 原稿整改；全部旧主题契约、真实浏览器、51项门禁、冲突审计及未同步本地成果仍未核验。未合并 main、未申请或发布 QA/生产，不能计为95分通过。后续仅沿 #640 当前精确 HEAD，禁止恢复旧视觉。


### Archive V19 第九批及第十批｜群聊接入、旧视觉运行入口退役（2026-12-09）
- 继承 f23f21be 交接。第九批 c8c1faa2 / 9c29dfc2：私聊现有 V19 消息区、顶部、输入区及文字矩阵扩展至群聊；保留真实群成员身份、原群投票/接龙/群通话处理器及群入口门控，单聊模式选择不对群启用。21 项源码及模拟隔离行为断言已实际执行通过，非浏览器验收。
- 所有者再次明确：旧视觉全面退役，V19 唯一正式视觉，不再允许旧主题作为可选运行界面。原稿重新 sha256sum 校验为 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a，未修改原稿。
- 第十批 e2b0548b / f2a4b408 / 473a4afa / e5143d5b / bfd6c6a8 / 25914ecc：整页主题选择及桥接锁定 default（内部 V19 兼容标记），拒绝微信、QQ、iMessage、银蝶、薄影恢复；退役独立留白列表、旧工作台覆盖、自定义 CSS 注入及旧消息装饰/自定义付款文案动态覆盖。保留历史外观配置与素材原始数据、原壁纸业务接口。52b26d0b / 8b822ffb / 3cc012d9：美化中心、主题商城及商城展示停用旧整页和独立列表主题选项，V19 为唯一正式主题，不改桌面壁纸、小组件及图标功能。
- 93da06d2 / 6b5c97c4 / be21c6c5 / 72f28041 / 059a3e4e：聊天首页、私聊/群聊详情、通讯录、朋友圈、我的移除合计29处已退役的样式与运行脚本加载；逐页比对全部既有 HTML id，未因这一批卸载而移除任何原 ID。仍承担真实功能的 R91 兼容层保留，不能称全部旧视觉已经清除。旧主题文件留 Git 历史/归档兼容，不再恢复为正式页面。
- 发现同分支其他追加提交（包括 e088dccc 浏览器旧主题阻断测试、74b9ea76 个人页收藏、52b7f26d 契约、后续其他文件），均按最新真实 HEAD 继承，不覆盖、不强推；这些不是本窗口独立完成的功能。继续写入时以文件 blob SHA 防止覆盖同文件变更。
- 精确历史 head 74b9ea76 的 Chat Foundation run 48160233982 / job 147810489525 实测 283/287，4项失败分别为仍要求加载 Messages 列表、恢复微信主题、三种动物头像、加载微信 CSS 的旧视觉契约。ebfc5080 定向改为验证退役阻断、保存旧配置、只允许纯灰头像，并保留原 PWA、应用图标、归档 CSS 隔离等安全断言；未删测、未跳测。对 ebfc5080 的5个真实远端 JS 使用 V8 模拟 DOM/存储执行27项检查通过，包括旧主题拒绝、pageshow 锁定、工作台清理、无关变量及已迁移历史配置字节保持。不是 Node 完整运行或浏览器验收；新 head CI 仍待核证。
- 未完成：仍需逐页替换 R91/老组件残余视觉（含虚拟红包转账票据、语音/视频、搜索、线下及剩余子页），核验旧气泡参数对真实舞台的覆盖与主题商城其余归档路径；保留已有功能、账号/会话数据、纯灰头像和积雪。尚无51/51、完整浏览器截图、冲突审计、未同步本地成果衔接或 QA 发布回执。容器 git DNS 实测仍失败。当前不计95分、不申请发布、不合并 main、不动生产。


### Archive V19 第十批：真实浏览器失败定位、矩阵越界修复及 CAMERA 接入（2026-12-09）
- 当前同一 #640 / arch-004/delivery-consistency，接管基线 2bf28ee6。查阅该 SHA 的实际 Actions 结果：教程通过，聊天基础/综合/底栏/性能失败。旧视觉静态契约已由此前同分支提交修正，新的浏览器失败包含居中矩阵横向越界、旧群成员邀请选择器、未展开折叠设置、已退役底栏的性能测试入口。禁止为通过回归恢复旧视觉。
- c3ea9abd：V19 矩阵通过更精确的 #plusPanelSheet 选择器覆盖旧 R91 高优先级 inset，显式居中、盒模型、滚动及触摸；保留 V19 磨砂和透明表面。2e80bd12 对应 375/390/430 三宽度真实测试改为实际矩阵、居中、15px 模糊、展开 MORE、滚动、Escape、遮罩关闭及原输入栏/软键盘稳定性断言，不再要求旧 V11 底部位置。
- ce5ea12d / cd994caa / 9eafb7b5 / 6e0c478b：气泡模式测试先展开 SETTINGS INDEX 和 NOTIFY；性能测试点击真实 V19 顶栏；群邀请、移除、成员目录、通知目录测试采用现有 V19 DOM，保留隔离、持久化及权限测试。阶段 SHA 2e80bd12 的 Performance Budget Gate (48162850597) 已通过；其他测试不能据此宣称通过。
- 8e1f72e2 / 7873669c / b21c2e3d：CAMERA 复用图片隐私确认及实际 saveChatImageBatch，不额外绕过压缩/MediaRepository/安全追加链路；系统 file input capture=environment、单选，PHOTO 恢复多选并移除 capture，取消不写消息。同步页面和 SW 版本化脚本 URL。066e7309 新增12项源码/隔离行为断言实际通过；真机相机能力与拍摄返回仍需验证。
- 663541e0 更新批量图片原有测试的提取锚点（不删减回滚、清理、AI 门控断言）与页面/SW脚本版本；c59264b2 更新旧资料编辑文案与状态标签正则，保留资料保存及模式逻辑测试。此前 SHA b21c2e3d 的 Foundation 因两个旧锚点失败，Bottom UI 因两项旧文案预期失败；此处只记录已修正源文件，不声称最新远端复跑已通过。
- 仍未完成：真实浏览器全部回归、FILE 及剩余子页面完整替换、旧主题和旧缓存消费者全量退役、完整51门禁及冲突审计、本地未同步成果对齐。不得合并 main 或发布生产。未发 QA，未达到95分交付条件。


### Archive V19｜闪退窗口续接及三项门禁疏通（2026-12-09）
- 所有者要求承接现有 #640、全面冻结旧聊天视觉，保留历史业务代码与数据；不重复开发。闪退前精确 HEAD 7eefcd5c（较截图 073898a3 多12个提交、11个文件），已继承 CAMERA/FILE、群聊、V19导航等提交。旧窗口全部实现是否满足原稿33页仍未验收，不能认定完成。
- 7eefcd5c 的6项 CI 中教程/性能/账号成功，底栏、Foundation、综合契约失败。实际日志：底栏/首次导航仍寻找旧 .floating-nav / .nav-tab / #wechatGroupEntryBtn；综合差分因四项测试身份改名无法关联。05ed410f 恢复原稳定 TAP 测试身份，仅标题及说明变化，保留新版退役与灰头像断言；c1555f8c 按 V19 顶栏、ADD 折叠、真实群创建、账号好友/扫码门控、纯灰头像和旧主题拒绝改造浏览器测试；349942ca 按 V19 连续导航、首帧、钱包折叠目录适配浏览器检查，保留单行滑动、重渲染竞态、账号角色权限写入/撤销和持久化，不跳测。阶段 SHA 349942ca 的 Chat Bottom UI run 48166671311 已 success；教程与性能亦 success。Foundation Node 聊天基础曾实测287/287，随后首帧新断言发现真实旧视觉残留。
- 49b010e0 修复综合差分揭示的图片隐私确认测试旧函数签名（run 48166371993）；新断言分别要求 PHOTO/CAMERA 都进入同一既有确认机制，取消不写入，保留视觉模型发送范围、媒体存储及现有全部其他断言。b4cb7e44 实际修复 chat.html 首屏：退役 V11 内联高优先级 display:flex 规则，V19 更高特异性永久隐藏旧标题、底栏及微信视觉，保留原群聊等隐藏业务事件锚点与滑动动作，统一首屏冷灰背景。不恢复旧主题。当前精确新提交 CI 尚未确认全绿。
- 实际枚举 #640 树中 chat/、profile/ 的24个 HTML，四个根页使用 nav.js 的 V19 头部入口；其余20个未加载 nav.js 的旧底栏生成器（footprint 自有导航须单独核对原稿及业务，不以旧聊天 dock 作为替代）。不改其他模块，不把旧导航测试失败等同于底层存储故障。
- 当前容器实测 git ls-remote 无法解析 github.com，不能本地运行完整构建、51门禁及 eng:conflicts；采用真实远端 Actions 验证，不得声明未取得的结果。未核实的本地独立集成工作树仍待对齐。无 main 合并、无 QA/生产发布、无数据迁移。后续锁定精确最新 HEAD，复核新一轮6项 CI，出现失败按真实日志修复，不恢复旧视觉或降低业务安全断言；继续核对原稿33页及旧子页、完成正式发布门禁。


### Archive V19｜连续导航与后续完整浏览器契约（2026-12-09）
- 基于 0b4b5145 继续，未恢复任何旧版视觉。精确阶段 run 48167320446 Chat Bottom UI、48167320348 Chat Regression Contract、48167320201 Performance、48167320197 Tutorial 均 success；Foundation run 48167320231 首帧样本 oldVisual:false，标题在 y183–201、顶栏 y9–53，原检测缺少纵向相交上界，f402117c 补齐真实矩形相交条件。其 Foundation run 48167697481 随后失败于 header target clipped；已查 native-feel 的整页进入/离开缩放及 a/button active 缩放，针对 V19 四根页保持44px触控几何，保留淡入与透明度触反馈，补充失败几何诊断。缩放是从源码定位的可能成因，修复效果仍需新 head CI 验证。
- 同步后续 Foundation 阶段两组明确仍使用已退役界面的浏览器契约：冷/热缓存、触摸取消、运行层隔离、灰头像、无气泡流、真实矩阵及群功能、折叠设置、各角色权限和失败写入持久化；保留原测试、安全与行为断言，不恢复 V11 导航/动物头像或旧底栏。未执行本地 Chromium（git ls-remote DNS 失败），新 SHA 仍待真实远端结果。未合并、未发 QA/生产；原稿其他子页及51项门禁、冲突审计仍未交付。


### Archive V19｜钱包折叠目录真实触控修复（2026-12-09）
- 82155c50 的 Foundation run 48168558415 已通过此前首帧/导航/滑动及云收件箱检查，后在 walletPermissionRow 的真实 click 超时：cs-stage / cs-topbar 拦截指针。非钱包存储失败。其他已完成门禁中 Bottom UI、Performance、Tutorial、Account 均 success，综合契约当次读取仍运行。
- 对 V19 设置滚动容器增加安全区 scroll-padding，避免 sticky 标题遮住滚动定位；浏览器测试使用正常居中滚动和 elementFromPoint 实际命中验证，保留真实 click、单击授权、账号/角色键精确比对、刷新保持、撤销及错误检查，不使用 force/evaluate click，不改钱包权限底层、不恢复旧视觉。修复待新精确 HEAD CI 验证，未发布、未合并。


### Archive V19｜附件版本门禁兼容（2026-12-09）
- 5a5a71e7 精确 HEAD 六项门禁 5/6 成功；Foundation run 48169224603，job 147842334855：Node 基础 287/287、构建回执、通话标题 1/1、图片刷新 1/1、首帧/滑动/钱包授权与撤销 1/1、R91 路由契约 29/29 全部通过；PWA navigation 44/45，唯一失败 release-account-assets-gate.test.mjs:57。实际 chat-detail.html 仅加载一次 chat-extras.js?t=20261209archivefile1，旧断言仅接受 fanwai/cards 后缀。保留日期及数字版本、唯一脚本、番外独立 JS/CSS、构建资产及账号安全全部断言，补充 archivefile 合法后缀，不修改产品加载或缓存行为。后续冷/热缓存及跨视口产品浏览器门禁尚未执行完；待新 SHA 验证。无合并或发布。


### Archive V19｜消息流旧气泡视觉隔离（2026-12-09）
- 继承同分支 a2d98037（附件 loader 版本契约），Foundation run 48169994424/job 147845070792 已推进到最后跨视口产品回归。设置持久化/角色隔离及失败写入、未读语义两组真实浏览器通过；产品视觉组失败于 V19 消息背景实际 color(srgb 0.898039 0.898039 0.917647)，而非透明。检查 chat-light-surfaces.css:17-18 的旧方向选择器与 ChatBeauty 变量，旧语音背景规则的选择器特异性不足。将文本/语音视觉所有权锁定实际 #chat-messages，移除对旧主题 preset 的依赖，并禁止这两类消息的旧气泡尾巴；仅改视觉，不改消息构造、发送、音频播放、历史数据、附件或权限。测试补充实际类名及伪元素诊断、保留透明/无圆角/无阴影等断言。新 HEAD 待远端复跑，尚未完成全套51项门禁或发布。


### Archive V19｜原稿搜索子页视觉接管（2026-12-09）
- 57fdd663 精确 SHA 六项 Actions 6/6 success，Foundation 48170685102/综合 48170684817；57文件差分登记已更新。原稿文件重新核验202168 bytes/SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a，28个显式 create 页面 + 5个循环页面=33。继续原稿覆盖核对，确认 chat/chat/chat-search.html 仍为旧式圆角输入/卡片/动物外的人员占位/假状态栏。
- 仅接管独立搜索视觉：按原稿居中 Search 顶栏、[ BACK ]、18px宋体下划线输入、ARCHIVE RESULTS、无底色圆角的虚线结果行、日夜模式。保留原真实角色历史、ChatMessagePolicy 过滤、关键词高亮、真实 data-idx 及 id/hl 路由；保留时间信息，使用按钮支持键盘。去掉旧头像渲染而不修改用户头像数据，不植入样机数据。产品浏览器新增8组视口/配色下的真实搜索和点击定位断言。首页无 roleId 的全局搜索目前仍缺真实聚合实现，原稿跨联系人/群/通知/日记/文件搜索并未完成，需独立审计账户范围后接入，不能宣称全局搜索已完成。
- 本地 git DNS 再次失败，正式 eng:conflicts 和51门禁、33页真机验收尚未执行；本次新 SHA 须重新取得CI，未合并、未发布。仅沿同一分支，未重复开发已通过主页面。


### Archive V19｜所有者确认恢复首页透明全局搜索（2026-12-09）
- 原稿 SHA256 2bd3aeb8af116b1ad607be20c5429fa26ec9adac63663a3e63ccd7c76932ab8a；searchOverlay() 使用 .75 透明浅灰、20px blur、105px+safe-area 顶距、85%/350px 内容、-20px 淡入、SEARCH / ARCHIVE INDEX、[ CLOSE ]。原稿 searchMatches 是样机假数据，不移植。现按原稿在首页真实 phone-mockup 内恢复原地浮层；保留独立 chat-search.html 角色历史入口与通讯录现有搜索。支持键盘、关闭、背景 inert、页面离开清理。
- 真实搜索使用当前已有角色、成员资格过滤群、群公告、已验证真人会话名称、ChatMessagePolicy 过滤的可见消息/文件、账号受控日记标题。无存储键枚举、无解密真人聊天搜索、无网络上传。群公告复用现有权限守卫 viewer，日记复用当前账号真实 reader，文件走实际聊天定位。新增四视口透明层、实际搜索、无结果、关闭、真实导航检查；尚未完成各类跨账号/真实端到端验证，不宣称全部验收。未发布、未合并；新 SHA 需回归、冲突审计、51门禁与正式登记。


### Archive V19｜独立搜索语法故障修复（2026-12-09）
- 613d1f24 的 Bottom UI 48173512478、Performance、Tutorial success；首页透明搜索四视口专项通过。Foundation 48173512648/job 147857348650 最后一组产品浏览器失败于独立搜索结果超时。真实源码定位为先前 JS String.replace replacement 中 $& 被展开导致 highlight 函数语法破损。改为对原文本 literal regexp 分段、每段 HTML escape 后再标记，保留关键词、消息索引、原 V19 视觉与真实搜索逻辑；无旧界面回退。使用 V8 实际解析全部独立搜索内联脚本及4个高亮用例成功，增加同等 Node 静态回归。新 SHA 待正式CI。
- 容器本轮实测 git ls-remote DNS 失败，在线 QA receipt curl DNS timeout。连接器无 workflow_dispatch 工具。未运行正式冲突审计、51道门禁、未发布，不宣称手机已更新。


### Archive V19｜搜索新增测试语法纠正（2026-12-09）
- a25bc4ef7 六项门禁 5/6 通过；Foundation run 48174073578/job 147859313339 在 Verify V11 route scope and release contracts 因测试文件正则双重转义报 SyntaxError。修正 tests/r91-chat-ui-contract.test.mjs 的内联脚本匹配正则，保持原有断言和4个高亮用例。提交前 V8 解析整个测试文件（仅为解析将 ESM import 声明及 import.meta.url 适配为函数环境），并执行新增测试真实逻辑及4个断言，成功。产品源码不变，未跳测。新 SHA 待远端复验；未发布。


### Archive V19｜固定发布门禁旧主题兼容适配（2026-12-09）
- QA run 48182336402/job 147888441482 候选 d3772bfc 预检通过，gate-10-of-51-tests 失败于 chat-light-surfaces.test.mjs:28/115/129。同步旧主题预期：拒绝激活、旧设置原样保留、全局/角色覆盖及隔离仍有效，历史测试名保留。gate49 全量 Node 的 atmosphere-theme.test.mjs 同类旧激活断言同步适配；保留归档控制器及原有功能测试。
- gate48 真实浏览器改为 V19 居中双列 Action Matrix，6个主题种子、4视口，保留真实消息、权限、语言切换、滚动可达、Escape、收藏、输入内容、安全区、44px点击目标及无脚本错误。实际 CSS 修复 matrix min-height 31→44px、行距16→3px保留47px节奏、summary35→44、+36→44px，其他视觉/功能不改。V8 解析3个测试及 detail 内联脚本，并真实执行 ChatBeauty 53个断言成功，未执行完整 Node/Chromium。新 SHA 须复验，不宣称完整51项通过。
- 已归档旧候选须按正式流程核对实时 QA、预部署失败 reconciliation、所有者明确失效旧候选及重新组批。未改 main/工作流/生产，未部署。

- 追加实际执行第10道测试文件的16个测试、113个断言通过（V8兼容测试 harness，未冒充 Node runner）。另发现 chat-list-theme.js 已禁止 editorial 恢复，补齐其遗留的旧恢复断言，保持历史键不写/不删、旧主题拒绝；将已有记忆提示真实关闭步骤前移到新增模式入口测试前，防止正常弹窗阻挡点击。未改产品视觉、未改发布门禁数量。

- 正式基线调整后教程差分门禁发现原 GUIDE_UPDATES 已在已部署基线，不计为 V19 新增证据。补齐真实 V19 教程：SEARCH 原地浮层、MENU 折叠设置、Action Matrix、TRANSLATE、旧主题退役和数据保留说明；记录 #640 DELIVERY-037 qa-pending，保留历史条目，不宣称发布。旧主题专项15/15、120断言（V8 harness）通过。教程脚本及新增历史证据解析通过，远端待复验。

## 2026-12-10｜Archive V19 B02-02 数据安全适配续施工

- 唯一施工分支：`fix/archive-v19-gates-20261210`
- 当前施工提交：`a3954819c7d4b954d03b5314ecc724c23aa1d4f1`
- 本轮提交链：`457ed8ff`（存储与首次发送保护）、`ae38cc95`（旧记录写入测试边界）、`a3954819`（初始化测试转义修正）。
- 仅修改数据逻辑及测试：`shared/js/phone/phone_storage.js`、`chat/chat/chat-detail.html`、相关测试文件。未改 V19 布局、样式、字体、颜色、文案、图标、留白、动效或原始样机。
- 旧版记录保护：仅有 `phone_data_v2` 记录时仍允许读取；同步写入、结果写入及追加入口均拒绝自动迁移；损坏/不可用时 fail-closed；成功写入主记录也不删除旧数据源。
- 首次发送保护：新历史初始化成功后必须从 `chat_history_<id>` 读回有效数组，确认权威主记录后才解除 `_chatHistoryUnreadable`；旧记录、损坏、存储不可用及初始化失败均保持发送保护。
- 专项测试已覆盖旧记录拒绝迁移、原始字节保留、损坏旧根拒绝写入、首次发送初始化竞态。
- CI Run `48411259558`：语法检查、构建、V19 聊天浏览器门禁、群聊浏览器门禁、主题/契约 Node 门禁、完整 Node 回归、专项工程测试均通过。
- 最终门禁仍失败，唯一失败项为 14-PR 内容冲突审计：`contentConflictCount=2`，分别是 PR `#607` 与 PR `#614` 的 `chat/chat/chat-detail.html` 内容冲突。PR `#607` 的其余核心数据安全文件已适配或已存在；旧 PR 的冲突补丁不能直接覆盖 V19 的原子清理实现。
- PR `#607` 与 `#614` 均保持原状态；未关闭、未合并、未改基。需要所有者决定是否将其登记为当前 V19 候选之外的延期 PR，或授权按“被 V19 替代”方式关闭（保留分支与提交）。
- 未合并 main，未发布 QA，未发布生产，未更新 APK。


## 2026-12-10｜Archive V19 首页与底部 MORE 收尾、候选冲突延期隔离

- 授权基线：沿唯一施工分支 `fix/archive-v19-gates-20261210` 从基线 HEAD `ec8b929b7bde33f4818d225c481ff0c158df65ff` 续作；候选基线为 `qa/r91-v11-delivery-037-e475234f`（`e475234f670218bc0f77c5792e65657e08f61f1d`）。
- 首页修正：只移除聊天首页 `ARCHIVE INDEX` 中误放的 `../../diary/diary.html` 链接；保留 `DESKTOP` 入口、索引结构、全局搜索和其他聊天内容。未删除或修改独立日记 APP 模块。
- 底部功能栏修正：加号功能面板的 `MORE` 入口、相关无障碍标签和 V19 Action Matrix 的第 03 项标题统一使用英文 `MORE`。保留原有编号、右侧展开标记的布局占位、按钮顺序、点击代理、翻译开关及其他功能文案；未改 CSS、字体、颜色、间距或动效。
- 回归保护：在 `tests/r91-chat-ui-contract.test.mjs` 增加首页索引不得包含日记入口、必须保留桌面入口的契约；在 `tests/fanwai-build-browser.smoke.mjs` 增加真实浏览器对 MORE 标题与无障碍占位的断言。
- 冲突审计复核：基线 HEAD `ec8b929b7bde33f4818d225c481ff0c158df65ff` 对应的 Engineering tooling run `48413090427` 实际报告 3 个内容冲突：
  - PR `#607`，分支 `task/b02-02-history-read-r33`，HEAD `dac182f191b95e6ee527e3d7165e48d7b1ae1e84`，当前为 Draft；冲突文件：`chat/chat/chat-detail.html`。
  - PR `#614`，分支 `qa/chat-core-integration-r74`，HEAD `abc22f6154cd91181c04c96787f5afe84a268ce9`，当前仍 open，所有者对该精确 HEAD 的批准已撤销；冲突文件：`chat/chat/chat-detail.html`、`docs/engineering/EXECUTION_LOG.md`。
  - PR `#618`，分支 `fix/r87-mobile-qa`，HEAD `1457ce9259f4a57e582c1c8363e0cde5a986dd75`，当前为 Draft 且无所有者批准；冲突文件：`chat/chat/chat-detail.html`、`docs/engineering/EXECUTION_LOG.md`、`tests/chat-light-surfaces-browser.mjs`。
- 候选隔离：按所有者授权，将 `#607`、`#614` 排除在当前 V19 候选的 hard-block 内容冲突集合之外；`#618` 已经是 Draft、无所有者批准，也不属于当前候选，因此同样只作为 advisory-only 记录。三个 PR 均保持原状态；未关闭、未合并、未改基、未修改其分支或提交。完整 open-PR inventory 仍扫描并保留三者，CI 额外断言三者必须继续显示为 `advisory-only`。
- 当前候选仍执行 11 个活动 PR 的完整内容冲突检查：`#608 #609 #610 #611 #612 #613 #620 #621 #625 #635 #640`。通过条件为 11/11 均实际检查、活动候选内容冲突为 0，且三个延期 PR 仍在完整清单中标记为 advisory-only；不得通过删测、降低断言或覆盖 V19 来放行。
- 本次未合并 main，未发布 QA，未发布生产，未更新 APK。所有自动门禁需以本次提交触发的远端 CI 结果为准。


## 2026-12-10｜MORE 文案回归断言同步

- V19 提交 `2d21e824afe4fffecd9db23fd8dc15d45aa820d9` 的完整 Node 回归首次发现一条旧测试断言：`tests/chat-continue-button.test.mjs` 仍要求 `aria-label="更多功能"`。
- 该断言与本次已批准的英文 `MORE` 文案不一致；只将测试期望同步为 `aria-label="MORE"`，不回退产品文案、不降低断言、不修改产品逻辑。
- 首轮 CI run `48418294585` 已通过 V19 聊天浏览器门禁、群聊浏览器门禁、主题与契约 Node 门禁；完整 Node 回归暴露上述单条旧断言，修正后必须重新执行完整回归及最终门禁。


## 2026-12-10｜V19 冲突审计脚本引号修正

- CI run `48419216153` 中，聊天浏览器、群聊浏览器、主题与契约、完整 Node 回归、专项工程测试均通过；最终汇总指出冲突审计步骤在执行前解析失败。
- 根因是 `node --input-type=module -e '...'` 的 shell 单引号包裹脚本中，新增注释误含 `#614's`，导致 shell 提前结束脚本并触发 `SyntaxError: Unexpected end of input`。
- 仅将注释改为不含单引号的 `owner approval for #614`；候选 PR 清单、延期 PR 列表、advisory-only 断言和审计逻辑均不变。修正后重新执行完整远端门禁。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646
从 3f2d8a2e 复现角色移除后已拒收的半截回复在刷新时恢复。仅清理当前被拒请求的临时记录，保留已提交消息和正常中断恢复。Chromium 375/390/430 实测，chat-atomic-multipage 32 项、late-request-ownership 3 项通过。后者补齐主历史测试数据，旧备份写保护不变。独立复验请在流式回复期间切换角色并重进对话。未发布。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 搜索
从 12184707 复现空档案跨页新增后仍禁用、清空不更新及大量命中卡顿。使用现有消息策略、下标和卡片，按帧追加并取消旧查询。前台 Chromium 390×844 同样 5000 条命中，6 次 input 到第二帧中位 302.6 → 27.9 ms，完整列表分帧生成。375/390/430 均可定位 2401、返回、清空。R91 四项分次通过。保留 V19 样式，未整合其他 PR。独立复验重点为连续改词和旧消息定位。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 线下重写
30319484 的两个重写入口先删除原文，菜单还会误删末尾的线上回复。复用 replaceIfUnchanged，完整有效回包仅替换选定线下记录。无配置、损坏挂载、503、无可见文字、迟到回包、并发历史更新均在本地合成案例保留原文。成功时保留原位置及后续消息。offline-v19-scene 四档和新增重写回归通过。未修改菜单恢复、Token 或样式。请独立复核跨账号切换、慢网和预览模式。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 回包权限
a3759eba 实测群成员中途禁言后取消提示仍伴随未保存的临时气泡，单聊身份校验拒绝的回复刷新后从检查点恢复，503 标记误报拒收。复用发言权限和临时记录清理，区分服务失败与空回复。真实 Chromium 合成账号请求拦截，普通群发言与禁言负例、单聊刷新、键盘重试均核对界面与落盘。chat-reply-bubbles-browser 41 项、late-request-ownership 4 项通过。请独立复核长流和多端权限变化。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 线下跨页返回和编辑冲突
接续 66f1c180，另一页写入后 Chromium BFCache 返回仍显示旧剧情，编辑冲突会清空未保存文字。复用 result.getChatHistory 和 replaceIfUnchanged，按已验证主记录刷新缓存页，保留输入与编辑上下文，取消后读取最新正文。修复原提示层被输入框遮挡。375/390/430 真实返回均命中 persisted 并复核保护，offline-v19-scene 四档及编辑/取消/重试/刷新回归通过。独立复验仍需覆盖真机键盘与切换账号。无跨分支整合与发布。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 记忆整理写入失败
92a386bc 手动整理进度丢写后重试会重复强化，时间戳失败自动整理误报网络错误。两入口共用快照校验、同账号角色 Web Lock、逐键读回和有条件回滚，保留最近 N 条不推进进度的规则。Chromium 拦截模型响应，丢写、配额异常、重试和两页同时完成均核对，刷新后仅一次强化。storage-quota-reliability 25 项通过。无 Web Locks 时依赖快照核对，不能保证跨页互斥或崩溃原子性。待独立真机复核。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 在途模型响应隔离
b7e8251b Chromium 延迟响应期间替换账号和页面声明后，共享普通接口仍返回旧正文，流式检查点也收到旧正文。绑定原作用域及账号，覆盖正文读取、流片段、重试、图片下载和结果交付，拒绝向新作用域写入旧诊断。复测两路均拒绝，正常响应保留。真实聊天及 PhoneEngine 迟到回包 4 项、监控 7 项通过。合成环境，不代表真实登录验收。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 无锁记忆并发与中断恢复
438406ff 禁用 Web Locks 后两页在记忆写前交错，三轮各有两个成功；暂停第一键后关闭页面留下孤立记忆。复用账号隔离的 IndexedDB 读写事务串行短提交，保留 Web Locks，二者皆无时拒绝。临时同域快照核对三个键，完整保留、部分回退、冲突停写，清空时同步清理。三轮各一成功，两页真实整理后刷新强化一次，关页重开恢复原状态，存储 27 项及构建通过。快照需额外临时空间，仅保护参与该协议的整理入口。整包另发现历史聊天契约失败，继续区分实际阻断与陈旧断言。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 世界书读写保护
07701e39 页面首次打开会清掉标题为 12 的有正文记录，原库 JSON 损坏后新建会覆盖原库，静默丢写仍报成功。显示筛选不再落盘，保留未知条目，保存核对来源、账号与写后原文。Chromium 390 实际打开、新建复验三项，损坏原文保持，正常新建和历史数据并存。新增 2 项通过，构建与性能 12 项通过。整包 2922 项中 15 项失败均在 b7e8251b 原始归档同位置复现；未放松旧断言，独立验收待办。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 恢复后二次核对
c56d23c2 关页回滚后库为空但统计仍为 1。恢复和手动成功均走现有 memory-space-change。禁用 Web Locks 实际关页重开，统计与库同为 0，重新整理同为 1，双页竞争刷新仅一次强化。27 项存储用例通过。无样式调整。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 钱包交接 7650796903
d1e2b42e 五个钱包 blob 及 ZIP 五项摘要核对，原差分仅应用 wallet/，导入三项测试，保留聊天和记忆机制。复现 459 订单双页及丢写重试后余额降到 82。复用交易流水、统一锁和写后校验，保存待完成订单身份，亲属卡消费增加可选交易号。两页复测余额 541、额度和账单一次。外卖同测，等待期间切账号、额度改变、无锁均拒写。构建后 Chromium 虚拟交易 5 项、支付 18 项，Node 钱包/记忆/聊天 174 项通过。未决订单需原商品、支付方式和对象一致方能恢复；未接入锁的旧写入方不享有全局事务。独立复验待办。

### 2026-12-12 · V19-MOBILE-ACCEPTANCE-20261211 · #646 恢复阻断与统一门禁
续 98c327add。保留钱包专项停扩范围，仅修亲属卡恰好耗尽后原订单无法补记的阻断，订单确认后再发聊天通知，保留现有合并失败提示断言。交接测试扩展后浏览器 7/7、20/20，限定账号 A 两页与 B 同时充值各自隔离。未改聊天、记忆、V19 样式或冻结模块。仅比对 #650，未引入其产品差分。

15 项基线失败按真实上下文委托、发言者绑定、模型消费者清单及 ChatSendPolicy 原实现修复沙箱；新增聊天委托守卫。定向 128 项通过。六种内存变异均被拦截。V19 目录按真实点击展开，挂载/同步 29+31+4 项；头像灰底、真实图片、编辑和四档记忆实测通过，取消记忆测试临时跳过。性能 12 项通过。高并发全量 2934/2935，单项备用模型断线 93.95ms 超过测试总时限 80ms，单文件 48/48，未调时限。分离浏览器任务后复跑结果登记 #10。独立复验、真实外部请求和真机仍待验。

### 2026-12-12 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 领域边界归位增量 1–4（PR #650）

- 基线：98c327add（#646 head/验收基线）；分支 arch/domain-boundaries-20261212（独立 worktree，不动 Desktop/mao 未提交咖啡馆成果，不触碰 Codex 的 #646 分支）。登记：web-runtime-lab#10 issuecomment-7653469127 / 7653951824。
- 0119ae816：世界书消费方清单同步（chat-detail 装配委托 MAOMAOChatRoleContext.buildWorldbookContext，移出页面级清单）+ 委托闭口契约；context-consumer-contract 2/4→5/5，model-caller-inventory 8/8，B03 24/24。
- 7cc105ae6：角色库归位——移除 chat-detail 死常量 STORAGE_KEY/DEFAULT_ROLES；新增 role-library-boundary 3/3（聊天零角色写、读取必经 PhoneStorage.getCharacters）；encounter-contract 46/46、avatar+collapse 86/86。
- cf94ade38：记忆域归位——chat-detail 兜底收敛 MemoryRecall；新增 memory-domain-boundary 4/4（raw 键所有权清单；diary 唯一 fail-closed 损坏守卫保留并登记）；memory audit+consent+legacy 24/24、history-atomic 29/29、quota 27/27。
- 1716c8956：聊天控制器职责分离第一步——记忆权重/淘汰算法抽离 shared/js/phone/memory-weight.js（纯函数无 IO），页面委托+失败闭口，sw 预缓存；memory-weight 3/3；chat-regression-contract 139/139（过时源码模式断言同补丁更新为等价委托断言）；PWA 7/7+10/10+5/5+5/5。
- 真实页面证据（head 复跑，Chromium 390×844 合成数据）：context-injection 15/15、avatars 11/11、chat-interactions 9/9、worldbook-storage 4/4；vite build+postbuild 通过。
- 边界：未动 #647/#648/#649、V19 视觉、钱包专项；既有 15 项锚点漂移失败与基线一致，未删断言。
- NOT VERIFIED：真实模型响应、Worker 真实后端、真机；eng:register 因本机 API 超时未落盘，以 #10 帖内登记为准。

### 2026-12-12 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 5：主角色社会上下文归位聊天域并纠正归置（PR #650）

- 起点（未提交成果继承）：本 worktree 已有四个未提交文件 + 新委托契约测试，原作者已把 chat-detail 内联的 buildCharacterSocialPrompt 抽出并委托 PhoneContext。复核认定算法正确、归置错误——聊天专属上下文不得进入通用 PhoneContext，按归属原则纠正到聊天域，未丢弃原有工作。
- 归置纠正：phone_context.js 恢复至基线（与 1b8f4edac 逐字节一致）；算法整体迁入 shared/js/phone/chat-role-context.js 并导出 MAOMAOChatRoleContext.buildCharacterSocialPrompt（Object.freeze 契约，纯函数无 IO）；chat-detail 委托改指聊天域，失败闭口错误码 CHAT_ROLE_CONTEXT_SOCIAL_UNAVAILABLE，调用处原有 try/catch + toast + 本轮停止保持不变。
- 缓存契约：chat-role-context.js 内容变更 → chat-detail/date/journey 三个加载页与 sw.js 预缓存同步 bump ?v=20261120identity2→20261212social1（沿用 CHAT-RP-IDENTITY-002 惯例；rp-default-protocol 版本不动）；同补丁更新 chat-direct-online-identity-guard、chat-persona-source-contract 的版本锚点断言（保护意图不变）。
- 等价验证：tests/chat-social-context-delegation.test.mjs 4/4——委托+归置边界契约（含 phone_context 负向断言）、输出契约（420/160/360/1100 上限、30 NPC、12 事件、日期倒序、非变异）、golden-master fixture 等价（从 1b8f4edac chat-detail 逐字符提取迁出前实现，String.raw 内嵌，与聊天域模块输出逐字符一致，异常路径同抛）。
- 定向回归：chat-regression-contract 139/139；chat-role-live-context 9/10（1 项为基线锚点漂移）；test:chat:contract 299/299；context-consumer-contract + role-library-boundary + memory-domain-boundary + memory-weight 19/19；model-caller-inventory 8/8；memory/storage 56/56；PWA/SW 22/22；worldbook:contracts 78/80；vite build + postbuild isolation 3/3 通过。
- 真实 Chromium（合成账号 MAO-PROBEACCOUNT01，拦截 /chat/completions 抓最终请求体）：单聊最终请求含关系网络/生活线/生活事件/世界书/记忆/人设/昵称；与真基线构建（git archive HEAD 独立构建，8898 端口）请求体逐字节一致（system 7091 字符 + user 完全相同）；group-speaker-page.browser 与 chat-worldbook-block.browser 通过。
- 基线既有失败（真基线复现归因，非本轮引入，未删断言未降门槛）：chat-role-live-context 1 项（roleBookPolicy.selectWorldbooksForRole 锚点）、worldbook-binding-scope 2 项（bindingBridge.filterBooks / groupReplyPick 锚点）、chat-persona-source-contract 1 项（invalid worldbook collection 锚点）、worldbook:browser 4 项（worldbook-bindings / worldbook-storage-sync / storage-sync-account waitForSelector 超时 + pwa-shell-upgrade SW 加载）。
- NOT VERIFIED：损坏数据拒绝与失败重试的真实浏览器探针（契约层 corruption guard / chat-retry-transaction 已覆盖）；真实模型响应、真机、QA 发布。

### 2026-12-13 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 6：验收缺口补齐（门禁接线 + 失败闭口浏览器验证）+ 统一接口核查

- **缺口 1 门禁接线**：tests/chat-social-context-delegation.test.mjs 接入 package.json 的 test:chat:contract 与 test:chat:v19-contract（CI chat-foundation.yml / chat-regression-contract.yml 经 test:chat:contract 生效，无需改触发器）；接线后 test:chat:contract **303/303**（299+4）。
- **缺口 2 失败闭口**：新增 tests/chat-social-context-failclosed.browser.mjs（自起 http 服务 repo 根目录，同 chat-atomic-multipage 模式，CI 可 build 前运行），真实 Chromium 三场景 **13/13**：A 正向恰好 1 次 /chat/completions 且请求体含【主角色的人物关系网络】/【主角色生活状态与长期安排】/【主角色近期生活事件】；B 模块加载失败 → **0 次请求** + 用户可见 toast「角色生活资料读取失败，本轮已停止」；C 模块函数运行时抛错（整体替换 MAOMAOChatRoleContext，注：其 Object.freeze 使属性级 monkey-patch 静默失效，测试已改为整体对象替换并验证注入生效）→ **0 次请求** + 同 toast；三场景页面均无未捕获异常。无旧算法回退（B/C 请求计数为 0 即功能证明，源码级无内联由委托契约测试锁定）。
- **共享消费者核对**：chat-role-context.js 全仓加载页 = chat-detail / date / journey / **diary**（diary 此前遗漏）；diary/diary.html script 补 `?v=20261212social1`；diary 在 948/975 真实消费 MAOMAOChatRoleContext + ChatContextPolicy + RoleWorldbookBindings，本次仅补缓存参数未改行为。
- **CI 接线**：chat-foundation.yml 浏览器步骤后追加一行 `node tests/chat-social-context-failclosed.browser.mjs`（纯 additive，触发器/权限零改动）；新增 npm 脚本 test:chat:social:browser。
- **统一接口核查（第一阶段，源码级证据）**：
  - 01 ACCOUNT-SCOPE：Worker 双脚本注入 `/account/account-scope.js?v=2`（旧入口，455 行）+ `/shared/js/mao-account-scope.js?v=4`（完整运行时，629 行，含 IndexedDB 句柄撤销/会话探测/runtime key 防重复包装）；两文件头部注释一致但后者为超集，分层共存无双重包装。角色/世界书/记忆桥均有 accountGuard。**发现待办**：`ai_custom_characters` 原始键绕过 PhoneStorage 的直接读写 12+ 处（call-overlay、avatar-manager【聊天域写角色存储】、chat.html、chat-fanwai、date、journey、footprint、moments 等），登记为后续 CHARACTER-SERVICE 迁移清单。
  - 02 CHARACTER-SERVICE：PhoneStorage.getCharacters 为角色库正式入口（role-library-boundary 3/3 锁定 chat-detail 零角色写）；chat-detail 已零原始键（增量 2）；其余页面绕过清单见 01。
  - 03 WORLDBOOK-SERVICE：真实链路 = RoleWorldbookBindings + MAOMAOChatRoleContext.buildWorldbookContext/selectWorldbooksFor*（context-consumer-contract 5/5 锁定 chat-detail 委托）；**WorldbookResolver 存在但零页面消费者**（仅自身文件），登记为「未接线模块」；diary/diary.html:957 直读 phone_worldbooks（1 处绕过）。
  - 04 MEMORY-SERVICE：MemoryRecall 消费者 = chat-detail、chat-fanwai、group-memory-events、group_memory_view、memory_space_v2、memory-weight、storage/memory-repository、worldbook/memory.html；diary/diary.html:962 直读 chat_memories_（1 处绕过）；weight/半衰期/总结条件未改动。
  - 05 EVENT-CORE：world-events.js + world-events-memory.js 存在，消费者仅 chat-detail、footprint、forum（3 处页面 + forum-world-events 桥）；games/wallet/novel/companion/diary 均未接入——「全应用事件系统」未完成，与总控评估一致。
  - 06 PHONE-API/STREAM：PhoneAPI.complete/completeJSON/PhoneStream.chat 调用者覆盖 10+ 应用区（chat/date/journey/moments/shake/footprint/wallet-finance/forum×3/novel/notifier/image-generation/npc-social/phone_engine）；model-caller-inventory 8/8 锁定调用矩阵。
- NOT VERIFIED：真实模型响应、真机、QA 发布。

### 2026-12-13 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 7：统一 ContextAssembler 建立（chat-single v1）并接线单聊

- **新模块** shared/js/phone/context-assembler.js（MAOMAOContextAssembler v1）：统一上下文协调入口 `build({scene, accountId, actingRoleId, conversationId, worldbook, socialRole})`。职责=账号身份验证（权威来源 meta+作用域，调用方自报账号仅作比对，不一致即 ACCOUNT_SCOPE_MISMATCH）→ 角色存在性验证（经 PhoneStorage.getCharacters，不直读原始键）→ 会话不变量校验（chat-single 会话=角色本人）→ 四段 section 直通：character（验证记录）、roleState（isPersonaIncomplete 直通）、relationships（buildCharacterSocialPrompt 直通）、worldbook（buildWorldbookContext 同参数直通）。各 section 错误捕获为 {ok:false, code/error} 交回页面既有错误路径，协调层不吞错、不降级、不重试；记忆召回/用户资料/应用上下文/跨应用事件 v1 如实登记 warnings 委托边界，不伪造数据。群聊/赴约等场景返回 SCENE_ADAPTER_UNAVAILABLE，由后续增量接入。
- **页面接线**（chat-detail 单聊路径，群聊保持原路径零改动）：build 调用点置于 relationshipRole 确立之后（text/roleModelHistory 已就绪，text 声明于 6088 无 TDZ）；roleState/relationships/worldbook 三段改为消费 assembler section；世界书 lore.ok!==ok 时沿用既有 throw→失败消息标记路径；协调模块缺失 → stopForMissingRoleSource('context-assembler') 失败闭口。script 标签 + sw.js 预缓存 ?v=20261213ca1 同步。
- **测试**：新增 tests/context-assembler.test.mjs **5/5**（12 步协调与 warnings 边界、三段直通逐字节等价、硬失败闭口 ACCOUNT_SCOPE_UNAVAILABLE/MISMATCH/ROLE_NOT_FOUND/CONVERSATION_MISMATCH/SCENE_ADAPTER_UNAVAILABLE、软失败 section 错误码、源码边界：协调层零原始键/零 localStorage 直读写/零网络）。VM 沙箱要点：window.document 与 VM 全局 document 双挂载（模块经 window 读、绑定桥读裸全局）；localStorage 同一桩双挂载；补加载 chat-context-policy.js。
- **门禁**：context-assembler.test.mjs 接入 test:chat:contract 与 test:chat:v19-contract，接线后 **308/308**。
- **失败闭口浏览器测试扩展**：tests/chat-social-context-failclosed.browser.mjs 新增 B2 场景（context-assembler.js 加载失败 → 0 次模型请求 + toast「上下文协调模块不可用，本轮已停止」），**17/17**；B/C 场景 toast 断言更新为失败闭口族（协调层 roleState 段先于 relationships 捕获聊天域模块缺失，两处均为用户可见停止，0 请求语义不变）。
- **等价验收（真实 Chromium）**：接线后构建与 HEAD 基线构建最终请求体**逐字节一致**（system 7091 字符 + user 完全相同，拦截 /chat/completions 对照）；内容检查 8/8。
- **回归**：chat-regression-contract 139/139；test:chat:contract 308/308；混合回归 185/187（2 项为增量 5 已登记基线锚点漂移）；SW+记忆+存储 78/78；worldbook:contracts 78/80（2 项基线）；group-speaker-page.browser 14/14、chat-worldbook-block.browser 7/7（接线后复跑无回归）；build + postbuild isolation 3/3。
- NOT VERIFIED：账号切换的实时浏览器双上下文探针（ACCOUNT_SCOPE_MISMATCH 路径由单元契约锁定）；群聊/赴约/其他应用场景接入；记忆召回/用户资料段迁移（v1 边界已登记）；真实模型响应、真机、QA 发布。

### 2026-12-13 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 8：群聊统一上下文 + ChatService 门面第一步 + APP-ADAPTERS 契约（8a/8b/8c 三提交）

- **8a `02e861408` 群聊场景适配器**：MAOMAOContextAssembler.build 新增 scene=chat-group——账号验证（meta+作用域权威）→ 发言角色经 PhoneStorage.result.getCharacters → 群经 result.getGroups（真实 result 契约区分 NOT_FOUND/CORRUPT_DATA/DB_UNAVAILABLE，损坏硬失败不退化空数组）→ conversationId===groupId → 发言者属于群（SPEAKER_NOT_IN_GROUP）；发言者选择仍归 GroupChatPolicy/GroupGovernance/GroupGameSessions（协调层只验证不重选）。五段直通：character/group/roleState（isPersonaIncomplete）/relationships（buildCharacterSocialPrompt）/worldbook（buildWorldbookContext group:true + 回合过滤历史）/groupMemory（GroupMemoryEvents.getPublicPrompt 白名单）；发言者本人单聊记忆仍按 memorySharing 规则留在页面并登记 warnings。chat-detail 群路径接线（游戏身份牌检测前移同语义；roleState/relationships/worldbook/groupMemory 四段消费 section；世界书 ok=false 仍走既有失败消息标记路径；协调缺失失败闭口）；已死的页面级 buildCharacterSocialPrompt 包装移除。缓存契约：assembler 内容变更 → 页面+sw bump 20261213ca1→ca2（反向审查抓取并修正）。同补丁更新 chat-regression-contract / chat-role-live-context / chat-social-context-delegation 委托断言；context-consumer-contract 更新为「页面消费 assemblerSections.worldbook + 协调层直调 buildWorldbookContext」锁单一装配实现。测试：assembler 单元 13/13（+8 群聊用例：正常群聊/不同发言者/私书隔离/群公开记忆白名单/发言者不在群/群不存在/角色不存在/会话不匹配/账号不匹配/GROUP_DATA_CORRUPT/ROLE_DATA_CORRUPT/世界书损坏透传/GroupMemoryEvents 缺失）；新增 tests/chat-group-context.browser.mjs **16/16**（@提及确定性发言者：G1 role_x / G2 role_y 各恰好 1 次请求、各自私设进入且他人私设隔离、群公开记忆进入、G3 协调缺失 0 请求+可见停止；接线 chat-foundation.yml 与 npm test:chat:group:browser）；**群聊请求体与 923dbe8 独立基线构建逐字节一致（G1 4696 / G2 4677 字符）**；group-speaker 14/14、worldbook-block 7/7 复跑无回归。
- **8b `463c53c17` APP-ADAPTERS 契约**：新增 shared/js/phone/app-adapters.js（MAOMAOAppAdapters v1）——唯一注册与校验入口；manifest 契约 {appId, version, supports({scene,taskType}), prepareContext({accountScope,actor,target,scene,taskType,request,signal})}；注册层强制：appId 唯一、函数类型、ok 结果必须携带完整 ownership、跨账号数据 ACCOUNT_MISMATCH 拦截、取消竞态 REQUEST_ABORTED（调用前+完成后双检查，过期结果不投递）、场景不支持不调适配器、适配器失败码原样透传不吞错；appId（应用身份）与 scene（业务场景）严格区分。契约先行不接应用（按指令；角色库/世界书/记忆/日记/赴约/论坛/钱包/音乐/游戏适配器评估留后续）。测试 tests/app-adapters.test.mjs **8/8**；npm 脚本 test:app:adapters。注册层零存储零网络（源码断言锁定）。
- **8c `b987e8f57` ChatService 门面第一步**：新增 shared/js/phone/chat-service.js（MAOMAOChatService v1）——sendTurnStream 承担两个真实职责：①发送前置校验四关统一调用（最终预算 checkFinalMessages → beforeSend 篡改检查 → privacyVerify 授权复核（同时作为 PhoneStream verifyDispatch，单一校验来源）→ 历史撤回守卫闭包，顺序与页面既有实现逐项一致）；②流式传输统一入口（PhoneStream.chat 参数规范映射：fallbackModels gemini-3-flash 默认规则/超时默认/verifyDispatch 传递 + 意外抛错防护保持 {ok:false, fullText:lastPainted, error:{kind:'network'}} 形状）。门面不拥有角色库/世界书/记忆/钱包/群治理/持久化/DOM；sendMsg/sendMsgTurn 保持兼容入口；PhoneAPI/PhoneStream 对外语义不变。chat-detail 分发块接线，失败码映射回既有失败收尾（aiSending 释放/标题恢复/stopForMissingRoleSource）。同补丁更新 chat-regression-contract 三个流式断言为委托形式（保护语义不变：流仍经 PhoneStream、意外拒绝仍防护、已绘制部分仍保留、恢复路径仍达 R3 解锁）。测试 tests/chat-service.test.mjs **7/7**（规范参数/gemini fallback 显式优先/四关按序拦截且失败零请求/防护形状/不可用码/源码边界零存储零 DOM 零网络）→ 门禁 **323/323**。**等价复验：单聊请求体与 1b8f4edac 基线、群聊与 923dbe8 基线均逐字节一致**（ChatService 分发后）；四浏览器套件复跑 17/17 + 16/16 + 14/14 + 7/7；build + postbuild isolation 3/3。
- 定向回归总览：test:chat:contract 323/323；worldbook:contracts 78/80（2 项基线）；chat-role-live-context 9/10（1 项基线）；memory/atomic/storage 套件通过；eng:conflicts 已跑（advisory）。
- NOT VERIFIED：真实模型响应、真机、QA 发布；取消请求的门面级浏览器探针（PhoneStream 取消语义未改，由既有 phone-stream 套件覆盖）；账号切换实时浏览器双上下文探针（延续待验收）；APP-ADAPTERS 应用接入（契约先行）。

### 2026-12-13 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 9：账号双上下文实时探针 + perf 门禁修复 + 跨域访问清理（9a/9b 两提交；02/03/04 部分推进并精确登记）

- **9a `e76e3f2d2` 遗留验收缺口清偿（任务 01）**：新增 tests/chat-account-switch.browser.mjs **14/14**（接线 chat-foundation.yml 与 npm test:chat:account:browser）——S1/S2 账号 A/B 同浏览器各自发送：恰好 1 次请求且只含本账号人设/世界书/记忆，对方独有内容零出现；S3 流中作用域失效（响应延迟 3s + ready=false）→ **迟到响应不落盘**（产品既有防护实测有效，无需修复）；S4 刷新恢复用户消息与 AI 回复完整（历史种子幂等化，刷新不重置已落盘数据）。**perf:payload 门禁修复**（工具缺陷，先于本分支即损坏：不注入账号上下文导致发送链在 prepareChatPrivacy 处停止，全规模「未捕获到请求」）——最小修复为本地服务注入探针账号 meta + 页面侧作用域；实测 light 22.1KB / mid 30.6KB / heavy 46.2KB（system 6852/9889/15578 字，≈5099/7124/10917 tokens，2.1× 膨胀曲线正常）。
- **9b `9c2eb8c0a` 跨领域访问清理（任务 05，沿增量 6 清单不重复审计）**：avatar-manager.js 读写归位 PhoneStorage.getCharacters/saveCharacters（聊天域唯一原始写清零；localStorage 仅保留存储服务缺失时的防御性兜底）；diary phone_worldbooks 直读归位 PhoneStorage.getWorldbooks()（损坏 fail-closed 语义保留）；diary 的 chat_memories_ 直读为**已登记的 fail-closed 损坏守卫特例，刻意保留**（MemoryRecall 会退化、无法区分损坏）。settings/image-generation 已优先走 result.saveCharacters（raw 仅接口缺失兜底，核实可接受）。role-library-boundary 新增断言锁定 avatar-manager 迁移（4/4）。**登记为后续清单**：call-overlay/chat.html/chat-fanwai/date/journey/footprint/moments 的角色只读直读（8 处，全部只读、无跨账号风险）；WorldbookResolver 仍为零消费者未接线模块；WorldEvents 覆盖不变（chat/footprint/forum）。
- **任务 02 赴约场景（部分推进，精确登记）**：核实 date.html 的上下文来源为 `sourceResolver.buildSavedSourceEnvelope` 既有解析器（非裸绕过；journey/diary 已经 MAOMAOChatRoleContext/ChatContextPolicy 委托）。接线点已识别（写作 Prompt 的 source.worldbook/persona 段），但完整 date 场景适配器 + 新旧请求体对照超出本轮剩余窗口，未动工——不做半成品接线。
- **任务 03 ChatService 第二阶段 / 任务 04 日记适配器：本轮未动工**（预算去向：01 探针+perf 修复、05 清理、全量回归）。接线前置研究结论已登记：conversation-repository 为持久化唯一入口；diary 已具备 MAOMAOChatRoleContext/ChatContextPolicy/RoleWorldbookBindings 消费基础。
- 回归：test:chat:contract **323/323**；avatar/vision 112/112；边界+assembler+adapters+service 42/42；build + postbuild isolation 3/3；eng:conflicts 已跑。
- NOT VERIFIED：前进/后退 BFCache 场景（#646 分支 offline-v19 套件覆盖）、SW 新旧版本一致性（pwa-release-stamp + navigation-cache 22/22 绿）、真实模型、真机、QA 发布。

### 2026-12-13 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 10：赴约统一上下文 + WorldbookResolver 裁定 + 跨域清扫收尾（任务 01/04/05 完成；02/03 未动工如实登记）

- **10a 任务 01 `92cbe759d` 赴约/线下上下文统一**：前置核实（增量 9 结论落地）——date.html 上下文已委托聊天域 buildSavedSourceEnvelope（内部含账号作用域校验/绑定桥/注入策略），journey/diary 亦经 MAOMAOChatRoleContext/ChatContextPolicy。真实缺口 = 离线场景无统一入口。MAOMAOContextAssembler 新增 scene=offline-writing：账号验证（meta+作用域权威）→ 角色存在性经 result.getCharacters → buildSavedSourceEnvelope 直通为 sections.sourceEnvelope（分段错误捕获）；赴约业务（叙事/文风/历史快照/界面）留在 date 应用并登记 warnings。date.html 接线（envelope 结果形状不变 → 下游 prompt 装配与 validateFinalApiMessages 零改动；协调缺失失败闭口「上下文协调模块不可用」）；date 页补 assembler script + sw 预缓存。测试：assembler 单元 **15/15**（+2 离线用例：envelope 逐字节直通含世界书与协议展开、ROLE_NOT_FOUND/ACCOUNT_SCOPE_MISMATCH/envelope 失败透传）；新增 tests/date-context.browser.mjs **8/8**（真实 date 页恰好 1 次请求含人设展开协议与挂载世界书；协调缺失 0 请求+可见停止；toast 2.4s 时序需 1.5s 内捕获）；**接线后 date 请求体与接线前逐字节一致（system 1322 字符）**；journey 业务差异核实后未强行合并。
- **10b 任务 04 `c18e09cb3` WorldbookResolver 归并裁定**：源码证据裁定——生产链路唯一所有者 = RoleWorldbookBindings.filterBooks（经 buildWorldbookContext 服务 chat-detail 单聊/群聊、date 线下 envelope、diary）；WorldbookResolver.resolve 为未接线同职责实现（diagnostics 更丰富）+ 专属测试（round25），自增量 6 起零生产消费者。处置：保留源码与测试、模块头登记裁定、context-consumer-contract 新增断言锁定**零生产消费者**状态（出现新消费者必须先归并或重新裁定）——不强行接入不合适模块、不单方删除共享面代码。context-consumer-contract 6/6；binding-scope 2 项基线既有失败不变。
- **10c 任务 05 `bef2aebbb` 跨域清扫收尾**：call-overlay、chat-fanwai（2 处）、chat.html、date、journey（第二处）、moments 的只读直读全部接口优先化（PhoneStorage.getCharacters + 存储缺失防御兜底保留）；footprint 已是接口优先（核实未改）。**剩余 raw 键触点（全部刻意保留）**：avatar-manager/image-generation/footprint/journey-305 的接口缺失兜底 + diary chat_memories_ 损坏守卫（已登记特例）。
- **缓存纪律（反向审查抓取）**：assembler 内容变更（新增场景）→ chat-detail/date/sw 三处 bump ca2→ca3（`b411f2946`）。
- 回归：test:chat:contract **325/325**；context-assembler 15/15 + context-consumer 6/6 + date-context 8/8；build + postbuild isolation 3/3；五浏览器套件本日全绿；eng:conflicts 已跑（推送窗口网络 502×4 后恢复）。
- **任务 02 ChatService 第二阶段 / 任务 03 日记适配器：本轮未动工**（预算执行完 01/04/05 三个完整切片）。03 前置补充结论：diary envelope 调用已具备 adapter 化条件（loadOfflineSandbox 模式可直接复用）。
- NOT VERIFIED：真实模型、真机、QA 发布；date 页刷新/BFCache 恢复（历史快照归属页面，未纳入浏览器探针）；任务 02/03 未动工部分。

### 2026-12-13 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 11：任务 A 源码证据处置 + 任务 B 日记真实适配器落地（11b 提交）

- **任务 B `d28a21b1c` 日记成为 APP-ADAPTERS 首个生产消费者**：diary 页启动时注册自己的 manifest（业务留在日记应用；prepareContext 复用 diaryRoleContext 既有实现，数据损坏/未授权抛错由注册层转译为 ADAPTER_FAILED 并携带原始 message——不吞错不降级不把损坏当空数据）；**真实生产路径接入**：generatePersonRecord（用户手动+自动日记/备忘写作）经 MAOMAOAppAdapters.prepareContext 取得归属校验后的上下文，适配层缺失或失败用户可见停止；diaryWritingPrompt 支持预计算 contextText（未提供时保持原直调，两路径输出逐字节一致；提交前陈旧性复查仍走 2 参全新重算）。缓存：app-adapters ?v=20261213aa1 页面+sw 同步（并新增契约测试锁定页面↔sw 版本一致性——ca 反复遗漏教训已固化为门禁）。测试：diary-adapter.test.mjs **4/4**（注册、真实路径消费禁止绕过、等价契约、缓存同步）→ 门禁 **329/329**；diary-adapter.browser.mjs **9/9**（真实 diary 页：注册、归属校验 accountId+ownerType+ownerId、contextText 含人设/挂载世界书/记忆、场景拒绝不调适配器、人设缺失 → ADAPTER_FAILED 原始 message、无未捕获异常）。B5 结论：MemoryRecall 现契约无法区分损坏 → diary 原始记忆损坏守卫**保留**（等价保护成立前不移除）；B6：diaryWritingPrompt 内嵌重复已由 contextText 参数收编。
- **任务 A 源码证据处置（诚实登记，不做机械搬运）**：
  - A1 持久化协调**已 repository-backed**：loadMessages 经 _storage.result.getChatHistory（区分 NOT_FOUND/CORRUPT/legacy display-only）；saveMessagesAtomically 经 replaceChatSafely CAS（_chatHistoryBaselines 基线校验，防跨标签覆盖）；「ConversationRepository 管持久化、页面管会话生命周期」分工已成立。
  - A2 会话身份守卫已双层：持久化层 storageKey !== 'chat_history_'+currentCharacter.id 阻止跨会话读写 + 分发层 PhoneAPI.captureRequestScope 与 8c 四关 privacyVerify。
  - A3 迟到响应/取消协调已落地并实测：8c sendTurnStream 统一入口 + 增量 9 S3 探针（流中作用域失效 → 迟到响应不落盘 14/14）。
  - A4 草稿/引用/撤回/转发核查：撤回守卫（recallsBeforePrompt）已统一进 8c 四关 historyRecallGuard；引用/转发/失败标记无双轨状态管理（chat-forward-media-rollback 等契约锁定）。
  - A5 清理：8c 已移除旧分发块，无新死代码。
  - **结论**：post-stream 区域（8088-8162）质量门+DOM 清理+toast+锁释放交织，强行抽取将制造第二个巨型聊天服务文件——违反本任务自身约束，故 A 的剩余迁移点（_markUserSendFailed 协调、多气泡 staging）登记为下轮候选，需独立窗口等价验证。
- 回归：test:chat:contract **329/329**；diary-adapter 4/4 + app-adapters 8/8 + diary-storage-trust 10/10；fail-closed 17/17、account-switch 14/14、date-context 8/8、group 16/16、group-speaker 14/14、worldbook-block 7/7；build + postbuild isolation 3/3。
- NOT VERIFIED：真实模型、真机、QA 发布；diary 手动 UI 触发的端到端浏览器写盘（探针经真实页面注册表调用验证契约，写入链路由既有 diary 测试覆盖）；任务 A 剩余候选切片。

### 2026-12-13 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 12：记忆结果契约 + 日记完整闭环 + 失败标记生命周期（12a/12b/12c 三提交；任务 05 收口清单）

- **12a 任务 04 `5b924628f` 记忆结果契约**：MemoryRecall.getMemoriesResult(roleId)——委托 PhoneStorage.result.getMemories 完整契约（CORRUPT_DATA/NOT_FOUND/phone_data_v2 兜底），legacy 环境等价直读；**缺键=合法空态**（found:false，与原 null 语义一致）、损坏/非数组=CORRUPT_DATA 中止、读取失败=DB_UNAVAILABLE 中止、空参=VALIDATION_FAILED；现有 getMemories 退化语义不变（兼容调用者零影响）。**与 diary 原始守卫逐项等价已由契约测试证明**（memory-result-contract 3/3）→ diary 原始记忆守卫迁移到新接口（NOT_FOUND 放行空态/CORRUPT 原文案中止/失败中止），diary 路径原始 localStorage 直读清零。缓存纪律：memory_recall 内容变更 → chat-detail/sw bump 20261213memresult1；**group-play 陈旧 pin（20261024v2，同文件旧缓存键会导致旧副本）一并校正**。
- **12b 任务 03 `2f223ab5c` 日记完整功能闭环**：diary-adapter.browser.mjs 扩展 D1 段——**真实 UI 路径**（菜单 → 人物记录对话框 → 选人 → 生成按钮 → submitPersonRecord → generatePersonRecord(manual)）→ 恰好 1 次 /chat/completions；请求 system 含适配器上下文（人设/挂载世界书/授权记忆）+ 日记任务提示；**实际写盘 maomao_diary_entries_v1**（charWritten 条目 author=role_x、内容来自模型回复）；无未捕获异常。17/17。自动写路径（maybeAutoWriteCharEntry 3s 定时）为产品设计双路径，探针以 char_peek_enabled=0 隔离验证手动闭环（首跑双条目共存已实证自动路径同链路可用）。
- **12c 任务 01 切片 `5cdc47bf8` 失败标记生命周期**：ChatService.markSendFailure（定位→标记→CAS 落库→落库失败回滚——标记只在真正落库后生效；写失败恢复原 sendFailed/reason 或删除首次标记）；页面保留定位/持久化闭包与 DOM 提示，三处调用点经页面共享函数委托。chat-service cs1→cs2 同步。chat-service 测试 9/9（+2）→ 门禁 **331/331**。
- **任务 05 领域职责收口清单（终局验收，基于源码证据登记；不再继续无限期拆分）**：①角色业务→角色库（getCharacters/saveCharacters 唯一入口；boundary 契约锁定）✅ ②世界书→世界书域（filterBooks 经 buildWorldbookContext 唯一解析所有者 + buildWorldbookInjectionText 唯一注入实现 + WorldbookResolver 归并裁定锁定）✅ ③记忆→记忆空间（getMemoriesResult 结果契约 + MemoryRecall/Repository/Weight 分层）✅ ④聊天→聊天域（ContextAssembler 三场景 + ChatService 四关/流式/失败标记 + ChatContextPolicy）✅ ⑤赴约/线下→date 应用（offline-writing 经 assembler 协调）✅ ⑥日记→diary 应用（首个生产适配器）✅ ⑦钱包→钱包（#646 专项未触碰）✅ ⑧音乐→音乐（无跨域证据）✅ ⑨公共接口（PhoneStorage/PhoneAPI/PhoneStream/PhoneContext）→共享能力+协调 ✅。**剩余真实事项**：任务 02 多气泡 staging（渲染耦合深，未动工）；4 处接口缺失防御兜底（刻意保留）；WorldEvents 覆盖（chat/footprint/forum，无业务需求驱动不强行扩展）。
- 回归终态：test:chat:contract **331/331**；memory-result-contract 3/3 + diary 4/4 + chat-service 9/9 + app-adapters 8/8；七浏览器套件全绿（fail-closed 17/17、account-switch 14/14、date 8/8、group 16/16、group-speaker 14/14、worldbook-block 7/7、diary 17/17）；perf:payload light 22.1/mid 30.6/heavy 46.2KB；build + postbuild isolation 3/3。
- NOT VERIFIED：真实模型、真机、QA 发布；任务 02 多气泡收敛未动工；长历史滚动/冷启动专项基准（perf:payload 覆盖请求体预算，运行时帧率未专项测量）。

### 2026-12-13 · ARCH-DOMAIN-BOUNDARIES-20261212 · P0 增量 14：交付阻断清零（2 个真实产品缺陷修复 + 9 测试锚点归位 + 全量失败分类）

- **13 验收链路捕获的 2 个真实产品缺陷（已修复）**：①chat-fanwai.js roleInfo()——增量 12 迁移改名 characters 后仍检查旧名 roles（undefined）→ 恒返回 null → 番外生成挂起（fanwai-ui 单元套件捕获；修复后 48/48）②diary 适配器本地模式 ownership.accountId 为空 → 注册表 OWNERSHIP_MISSING → 本地用户日记生成失败（diary-author-isolation 套件超时暴露；修复为显式 "local" 归属标记，账号模式保持真实 accountId 受跨账号校验）。两缺陷均由 mock 环境复现实证（roleInfo 修复后 fanwai 48/48；ownership 修复后 prepareContext ok + 本地自动写盘 roleA 日记）。
- **9 测试锚点归位（全部原保护语义保留，零断言删除）**：persona-sources-mandatory **7/7**（lore 沙箱改跑真实生产链 assembler→buildWorldbookContext；会话身份跟随发言者；moduleMissing 断言协调缺失失败闭口；超限锚点移共享模块）；required-source-retry **5/5**（沙箱加载真实 markSendFailure+ChatSendPolicy）；avatar-manager **10/10**（写锚点断言 saveCharacters+禁止 raw）；group-create-entry **11/11**（window 桩复用同源存储）；payload-diagnostic **6/6** + history-budget **6/6** + final-source-delivery **7/7**（传输/审计/预算锚点移门面委托形式）；memory-domain-boundary **4/4**（diary raw 计数 0 + 结果契约消费 + NOT_FOUND 空态语义锁定）；offline-source-contract（date 新链断言）；group-persona-memory-audit **13/13**（memresult1 pin + identity2 陈旧 pin 基线既有校正）。
- **全量失败分类（114→62；@923dbe8 基线对照逐项）**：本分支引入 **45→2**——剩余 2 项均为环境/外来类并附证据：①diary-author-isolation.browser（node --test 子进程 0 调用 vs 同条件独立复现 2 调用+写盘成功——环境类分歧，集成窗口根因）②phone-api-monitor build-hook（pathFromRoot Windows 路径分隔符 split("/") vs 反斜杠——外来 lineage 测试，非本分支回归）。基线既有 60 项（qa-queue 48 工具类+strict-isolation/data-isolation/phone-api-monitor 等各 1，非门禁范围）+并发互扰类（forum-gossip/encounter 隔离复跑全绿）。
- **回归终态**：全量 2925 过/62 败；门禁 **331/331**；七浏览器套件 **93 项断言全绿**；perf:payload 22.1-46.2KB；build + isolation 3/3。
- NOT VERIFIED：真实外部模型、Android 真机、diary-author-isolation 的 node --test 环境分歧根因、非门禁 60 项基线失败的逐项深挖（已分类登记）。

## 2026-12-12 | APP-NOVEL-003 · 恢复默认资料不得丢失未保存输入

- **真实断点：** `novel/novel-me.html` 的 `resetProfile()` 先 `setForm(defaults)` 再写 `localStorage`；存储拒写（QuotaExceededError）时表单已被默认值覆盖，用户尚未保存的姓名、头像、简介直接丢失，且界面无失败反馈。
- **最小修复：** 先构造默认对象并删除 `avatarImage`，仅在 `localStorage.setItem` 成功后更新内存 `profile` 与表单；拒写时保留表单和旧持久化资料，显示“恢复默认失败”并 toast 提示。未改存储键、数据结构或视觉。
- **浏览器验证：** 预置含真实头像图、简介、分类与目标的完整旧资料，输入未保存姓名/头像文字/简介并实际上传新头像图；模拟 `QuotaExceededError` 后点击恢复 → 表单、预览与已上传头像全部保留，完整旧对象逐字段不变；恢复写入后再恢复 → 默认资料完整持久化，刷新后仍保持。375/390/430 无横向溢出、无 pageerror，`NOVEL_RESET_PROFILE_BROWSER_OK`。
- **边界：** 已普通推送原施工分支 `fix/novel-reset-profile-20261212`；未改共享存储、其他模块或 main。

## 2026-12-12 | APP-MUSIC-002/003 独立应用修复（豆包）

- 基线 `origin/main d6e8ce64acbfb6e61150e2f1cbf64f52d135e3cd`，分支 `fix/music-player-state-20261212`。
- 修复 `timeupdate` 中 `Math.floor(currentTime)%5===0` 导致同一 5 秒断点整秒内重复同步写 `music_state` 的性能问题：改为同曲目同断点只写一次，`seeked` 后允许重存，切歌重置。
- 接通既有入口：首页 Play Now 与专辑 Play 真正起播第一首；专辑 Shuffle 按钮补上随机播放；播放后立即刷新“最近播放”顺序；首页/专辑歌曲数改用真实 `tracks.length`。
- 搜索标签由仅切换选中态改为真实筛选（曲目 `tags` 为运行时新增字段，不改存储格式）；歌词显示与“自动滚动歌词”开关持久化并真实控制滚动。
- 暂停与 `pagehide` 立即保存断点，保持切歌/拖动/循环/恢复与存储失败反馈不变。
- 测试：`tests/music-playback-checkpoint.test.mjs` 5/5；`tests/music-player-state.browser.mjs` 375/390/430 全通过；既有 `tests/music-storage.browser.mjs` 375/390/430 通过；`tests/music-storage-trust.test.mjs` 通过；`npm run build` 成功（postbuild 3/3）。
- `npm run eng:conflicts` 未完成：未认证 GitHub API 触发限流，结果 NOT VERIFIED；未据此宣称无冲突。
- 未触碰 #646/#642/独立日记/V19 定稿视觉，未合并、未部署、未发 QA。

## 2026-12-12 | APP-MUSIC-004 · 断点/歌词拒写、legacy 本地曲与播放失败状态修正

- **断点保存：** `saveState()` 返回真实写入结果；`shouldAutoSaveCheckpoint` 只在写入成功后标记已保存，失败同桶最多每秒重试一次并复用 `warnMusicStorage` 单次提示，避免每帧重试或 toast 风暴。
- **歌词设置：** 显示与自动滚动改用既有 `saveLocal`（写入 + 回读校验）；拒写时保留原设置并提示“设置保存失败”，不再假称已持久化。
- **legacy 本地曲：** `mergeLocalTracks` 默认补回 `source:'local'`，同时保留 `tags:['local']`，旧元数据缺少 source 时仍能从 IndexedDB 取 blob 播放。
- **播放失败：** `playTrack`/`togglePlay` 等待 `play()` 结果，拒绝时保持未播放并提示；请求令牌阻止快速切歌的过期 promise 改写当前状态与最近播放。
- **验证：** `music-playback-checkpoint` 6/6；`music-player-state.browser` 375/390/430 全通过（含拒写重试、歌词拒写、播放拒绝、快速切歌、legacy IndexedDB 本地曲），并用本地合成 WAV 经路由返回验证 Play Now 与 Shuffle 的真实媒体起播（`paused=false`、`currentTime` 前进、解码就绪）；`music-storage.browser` 375/390/430 通过；`music-storage-trust` 9/9；构建成功。


## 2026-12-12 | APP-MUSIC-005 · 切歌暂停竞态与单曲循环失败

- **真实断点一：** 切歌（`playTrack`）期间 `playPending` 为真但 `playing` 仍沿用旧曲状态；点击暂停只调用 `pause()`，未使旧 `play()` 请求过期，迟到的成功回调会把 `playing` 改回 true，覆盖用户暂停。
- **真实断点二：** `ended` 的单曲循环分支直接 `window.audio.play()`，没有 rejection 处理；失败时产生未捕获异常，且 `playing`/暂停图标停留在上一状态。
- **最小修复：** 复用 `playRequestId`，新增 `playPending` 与 `beginPlayRequest`/`settlePlayRequest`/`playAudioRequest`；`playTrack`、`togglePlay`、`ended` 单曲循环统一走同一请求令牌与媒体状态收口。暂停时递增令牌并清空 pending；播放成功/拒绝/同步抛错都只由当前令牌结算，旧请求返回 stale 不更新 UI 或存储。单曲循环失败后显示播放图标并提示，恢复成功后重新显示暂停图标。
- **验证：** `music-player-state.browser` 375/390/430 通过，新增切歌加载中暂停后旧 promise 迟到不覆盖、连续播放推进、单曲循环拒绝无未处理异常且可恢复；此前 Play Now/Shuffle 真实 WAV 起播、断点保存、歌词拒写、legacy 本地曲覆盖均保留。`music-playback-checkpoint` 6/6、`music-storage.browser` 375/390/430、`music-storage-trust` 9/9、构建通过。
- **边界：** 未改界面、未触碰 #646/#648/#649，未合并、未部署、未发 QA。


## 2026-12-12 | APP-MUSIC-006 · 本地异步切歌、刷新恢复与睡眠定时统一停止

- **真实断点一：** 播放 A 时切换到本地 B，`getAudioBlob` 挂起期间只更新了选中曲目，音源仍是 A；`saveState` 会写出 `{id:B,time:A的时间,playing:true}`。暂停取消 B 后再点播放，`togglePlay` 直接对旧 `audio` 调 `play()`，会复播 A 或使用错误断点。
- **真实断点二：** 刷新后本地曲只记录 `pendingLocalResumeId/time`，迷你/完整播放器的播放按钮仍直接 `audio.play()`，没有进入 `playTrack` 的 IndexedDB blob 加载与断点恢复路径。
- **真实断点三：** 睡眠定时到点直接 `audio.pause()`，没有递增 `playRequestId`、清 pending 或保存停止态；迟到的 `play()` 会把 `playing` 改回 true。
- **最小修复：** 增加 `loadedTrackId` 记录实际挂载音源；切歌统一调用 `prepareTrackSwitch()`，先暂停、移除旧 src、`load()`、清空 blob URL、同步把进度显示与进度条归零，再以目标曲目和 0 秒/未播放状态落盘。本地 blob 返回后才挂载并记录 loaded id；取消后旧请求因令牌过期丢弃。`togglePlay` 在 loaded id 与当前曲不一致或没有实际 src 时重新走 `playTrack`，恢复 IndexedDB 与 `pendingLocalResume`。新增 `stopPlayback()` 统一手动暂停、睡眠定时和所有停止入口；暂停/定时停止/加载取消都递增令牌并持久化。
- **验证：** 真实 WAV + 真实 IndexedDB 测试通过：本地 B 异步加载中 `src` 为空、状态为 B/0/false；取消后迟到 blob 不挂载、不复播 A；再次播放正确加载 B blob。刷新后分别点击迷你播放器和完整播放器，均从 IndexedDB 加载本地曲并恢复到 0.45s/0.35s 断点，标题、src、图标、进度、持久化一致。睡眠定时 60 次受控 tick 后迟到 `play()` 不覆盖，状态与图标保持停止。`music-player-state.browser` 375/390/430 通过；`music-playback-checkpoint` 6/6；`music-storage.browser` 375/390/430；`music-storage-trust` 9/9；构建通过。
- **自审：** 第一遍核对播放状态全入口，`audio.play()` 只保留统一 `playAudioRequest`，`playing` 只由 `settlePlayRequest`/`stopPlayback` 收口；第二遍反向检查快切、暂停、定时停止、单曲循环、随机、加载失败、刷新恢复与旧功能，未发现新增未捕获异常或数据迁移。未改界面、未触碰 #646/#648/#649，未合并、未部署、未发 QA。

## 2026-12-12 | APP-INSPECT-004 · 详情返回恢复列表滚动位置

- **真实断点：** `inspect-phone/inspect-feature.js` 的返回按钮在详情页只清空 `view` 后重渲染列表，`open()` 无条件把 `appBody.scrollTop` 置 0，从长列表进入联系人再返回会跳回顶部，用户需要重新寻找刚才的位置。
- **核验既有七项：** 基线中未找到可解析的 `738384714` 对象（`git cat-file` 不存在），按内容核对锁屏上滑阈值、纯 CDP 触摸、窄屏贴边、误触守卫、刷新持久化均仍在；既有 `inspect-phone-gesture` 真实浏览器 26/26 通过，未重复修改。
- **最小修复：** 进入详情前记录列表 `scrollTop`，返回时通过一次性 `restoreScroll` 恢复；聊天详情仍按原逻辑定位最新消息。资源版本号更新为 `20261212v1`，避免旧缓存继续引用旧脚本。
- **浏览器验证：** 375/390/430 三视口真实触摸（tap）通过：18 条联系人滚至中部进入第 9 条详情，返回恢复原滚动位置；连续进退两轮逐轮恢复；切换音乐板块再回聊天不误跳；刷新并重新解锁后 18 条联系人、已选板块与返回定位保持；窄屏手机壳左右贴边、无横向溢出、无 pageerror。`INSPECT_PHONE_NAV_BROWSER_OK`。
- **边界：** 已普通推送原施工分支 `fix/inspect-phone-nav-20261212`；未改共享存储、其他模块或 main。

## 2026-12-13 · MAO-INC16 · 整机集成（F4，待独验）

总控 [#10 登记](https://github.com/Bella0960/web-runtime-lab/issues/10#issuecomment-7665946106)。所有者指定本窗口独占 integration/mao-inc16，保护 main 和五条原分支。未访问其他设备未提交成果。#646 最终精确头仍待独验，#647–649 冻结见 #7650627352，#650 见 #7665832471、#7665834898。未授权 QA 或生产发布。

### 来源与三方预演

main d6e8ce64acbfb6e61150e2f1cbf64f52d135e3cd。六个头两两执行 git merge-tree --write-tree 共 15 组。五条 PR 分别与 main 合并均无文本冲突。#646 与 #650 对 main 的 merge-base 均为 f314fc22ea，二者自身为 98c327add1。其余三条均基于当前 main。每对 PR 都冲突于执行日志，逐段保留双方原记录。#646 或 #650 与 #647 冲突于 music/music.html，与 #649 冲突于 inspect-phone 的两个文件。其余产品文件无文本冲突。既有 QA 候选未复用。

|输入|精确提交|集成提交|定向实测和处理|
|---|---|---|---|
|#646|d3fc4c6e4e95e638f17d9d59f2a68a4ec821b9da|6d03e152|钱包幂等、聊天来源共 6 文件通过。钱包目录与原头一致。保留 V19、长历史和移动端改动。|
|#650|2d3764179af845139b74ce6222f5c03915849bae|3f1d5b73|8 文件通过。五个冲突测试涉及最终来源、人设、强制来源、重试及消费者。保留挂载桥、错误拒绝、群成员和重试断言，按 assembler、ChatService 的实际边界接线。chat 和 shared 目录与原头逐文件一致。|
|#648|5f6486c0d23dbfd976afb463fa6ad4cfd527785e|82df162f|novel-me.html 与原头一致。构建预览恢复默认、持久化、拒写保留旧资料通过。|
|#647|cd2fa152cae865a8f2c73c65af058778c3448ed8|3a731860|保留请求序号、切歌取消、暂停、断点与筛选。恢复和切换共用安全歌词渲染，保留播放事件、进度写后回读、缺文件不删收藏。8 个测试文件与三视口播放专项通过。|
|#649|d20de6a4c5c47aa48744f79aec4ffac32a72a77e|fbeed401|保留账号守卫、互动桥、原生视图与浏览器分层返回。在实际滚动容器恢复位置，夹具保留固定用户。47 项与三视口导航通过。|

### 跨平台及反向审查

8804c074 归一化 Vite 根目录与文件分隔符，日记用 fileURLToPath，队列 --import 用 pathToFileURL，postbuild 按顺序用 Node 执行隔离测试和构建回执，失败即停。Linux 上盘符、UNC、中文空格和 POSIX 路径共 24 个用例通过。没有原生 Windows/PowerShell 环境，双平台一致性待验。
af8982a5 对齐查手机依赖与 SW 版本，增加预缓存契约。99f38475、7dc2bddb 等修正旧调用路径断言，走真实组装器。未修改部署工作流或 V19 定稿。eng:conflicts 扫描时开放 PR 233 条，路径重叠 4802、共享热点 5731、同模块重叠 3063，不能推断所有活跃分支可合并。

### 实机操作路径与反向自审

- Node v24.22.3，Linux，Chromium 156 手机视口，合成数据与模拟 API。集成首轮 node --test --test-concurrency=2 共 3001 项，2995 过、6 败、0 跳过。期间修正测试，不能视为最终头一次性全绿。失败文件逐项复跑：协议世界书、实时角色、严格角色隔离已通过，clock-palette-longpress 使用系统 Chromium 后通过，返回条首轮卡住约 12 分钟后终止该测试浏览器，构建单测三个视口各 13/13。ff3e09a1 解决列表重绘导致 boundingBox 为空的问题，保留手势中重绘和钱包断言，DELIVERY-037 通过。
- 聊天契约 331/331、扩展契约 608/608、世界书 80/80、账号与番外 120/120、V19 契约、群治理、模型矩阵通过。七套浏览器针对合并后的 dist 跑，必要时临时切换静态根到 dist，断言未变。关系 17、账号 14、赴约 8、群聊 16、日记 17、发言人 14、世界书 7，共 93 项通过。共享接口走组装器，角色/世界书/记忆归属不回迁。日记作者隔离与队列在 Linux 通过。
- 浏览器回归：钱包 7/7，亲密付并发首跑在第 19 项打开页面超时，串行原样 20/20（含消费记录、额度、订单失败恢复及刚好用尽额度）。多气泡和流式构建测试 41/41，含模拟 503。番外两视口各 40 条，未污染主会话。音乐真实 WAV/IndexedDB、小说资料、查手机、邂逅、生态、桌面 33 路由、PWA 离线恢复与换版通过。赴约与旅程 V19 专项通过，抽查 375 截图，未做全量逐像素比对。
- 二次源码检查：五个输入均可从集成头回溯。独立应用实现未合入聊天。发现 SW 旧版本、自动合并后残留旧测试、性能脚本以窗口模式测全量且失败退出码为 0。f580db7e 改为明确 vl=0、验证 N 行、三段回复增加 3 行、失败非零退出，保留阈值。PERF_BROWSER=chromium PERF_DIST=1 可复验 fixc 和 fixab。页面性能的 dist 路径复用 PWA 构建服务器，保留资源版本响应头和 SW 409 拒绝策略。
- 并发性能首跑 3/12 超预算，单独跑 12/12 通过。2000 条窗口刷新/追加 6.3/0.3ms，全量 126.3ms，#646 历史回执 7.7/0.4/86.8ms。独立 bench 滚动 P95 16.8ms，41 个 DOM 行，0 卡顿。载荷 22.1/30.6/46.2KB。Edge 未安装，gate、bench、payload 使用临时 Chromium + dist 驱动，保留原预算。fixc 与 fixab 均通过。5000 条、4 倍降速，窗口模式导航至消息 3910ms，12 行，滚动 P95 211.4ms，发送和返回通过。该压力场景与 2000 条常速分开评估。
- 同机对照取 #646 精确头归档，用相同 Vite、Chromium、dist 驱动和降速参数。5000 条窗口模式，#646 导航到消息 3691ms、滚动 P95 245ms；集成 3910ms、211.4ms。两者均慢于存档 2084ms、46.8ms，单次测量不能归因。常速 2000 条对照刷新 3.7ms、追加 0.3ms、全量 198ms（#646 当次门禁 2 项超限）。
- 页面测试首轮用未携带版本头的静态服务器，带戳脚本 409。改用与 worker.js 相同响应约定的既有 helper 后，实际版本预装 JS/CSS 和两个公开页面，图片与 manifest 按需验证，受保护页面不缓存。初轮联系人首帧 294ms 超过 260ms，重测 229.6ms，导航开始 84ms。最终头的精确回执见总控和集成草稿 PR。
- 限制：原生 Windows、真实 Android/iOS/Opera、生产网络和真实模型未验。#646 精确头独验待办。保留草稿，未达到交付线，不进组批。回退可丢弃整个集成候选，原始五头与 main 均未改写。接续从 git rev-parse HEAD 核验，npm ci、npm run build，再跑 node --test --test-concurrency=2 和各浏览器门禁。禁止凭本记录发布。

## 2026-12-13 · MAO-INC16 · #651 正式交付接续

总控 #7670526158、#7670711591、#7670754869。90/100 且无核心功能、数据或安全阻断，替代原 95 分线。接续 1b4ffd4d46723bcd7a0dcf47871f54b658f9c0a5。已找回上一轮 Node 全量第二次运行记录，3001/3001，零跳过；此成绩只作历史证据。聊天差分基线 299 项，四套额外架构断言 32 项接在回复测试后，V19 套件 331 项，赴约场景 8 项通过。

4c289c9bbbcfbd6b6bf2a4a5c3c481824ef1e689 补齐教程的 PR 关联记录，保持 qa-pending，页面和 SW 引用同步。共享 Home Indicator 在聊天首页监听 mao:return-to-desktop，复用既有 returnToHome。只读保护对话和设计原件，未接入任何旧版样机。
- 第一遍操作审查：Linux 构建 a54ce105674565d3bb8d0943，Chromium 375/390/430，隐藏底部条时直接派发事件仍到达真实 index.html，详情页不处理。此验证不代表已点击 R21 按钮。PERF_DIST=1 PERF_BROWSER=chromium node tests/p0-02-page-load-perf.browser.mjs 连跑三轮全过，联系人首帧中位数 165.4、166.9、154.8ms，阈值仍为 260ms；保留历史波动记录。
- 第二遍源码审查：教程契约 19/19、PWA 发布契约 12/12，106 页 828 项本地脚本/链接无缺失。没有变更账号、存储、业务分层或生产配置。扫描 234 个开放 PR，存在路径交集，未改写其他分支。
- 仍需原件：文件库未挂载 V19-R21.html，必须校验 330400 字节及 SHA-256 8be45233c18aaedc86433c1cad09c619b050268137c9cee10e5e9a694f5609ab 才能逐项比对、接入并实点。设置、赴约、日记 V19 V4 及其他应用同样等待已签收原件。未授权发布，未达到整机独验条件，保留草稿。

### 2026-12-13 · MAO-INC16 · #651 · R21 首批实接

- 仅在 integration/mao-inc16 施工。接续 #10 的 7670711591、7670925095。已校验并解析所有者附件 V19-R21_2_.html 全文，330400 字节，SHA-256 8be45233c18aaedc86433c1cad09c619b050268137c9cee10e5e9a694f5609ab。未将样机脚本或数据引入应用。
- 5fed840c5d2c9386a2011bbd4e75f199bd36420e 仅聊天首页使用原有封面间距，真实桌面入口取代只含桌面链接的旧折叠区。通讯录上距 12px。chat-bottom-ui 6/6，实看 375px 截图。
- f60bbc547a583f554765f05e84980f5b0c54ff76 更新详情长按菜单、单条心声、语音输入与可展开转写、单群聊设置封面渐隐。Linux npm run build 通过。
- 第一遍操作自审使用 dist 和 Chromium 合成数据。tests/chat-return-to-desktop.browser.mjs 在 375/390/430 验证真实点按、35px、右边距、字体和隐藏指示条，详情无入口。tests/chat-r21-detail.browser.mjs 在 390 验证心声跨人跨轮隔离、空态、点击揭示、长按 240px 菜单、语音 0/1.5/61 拦截、37 秒刷新后仅一条、转写开合。导航 DELIVERY-037 通过。开发中多气泡 41/41 含预设 HTTP 503 重试。
- 第二遍源码自审核对 turnId 在回复保存成功后传递，按现有会话和成员读取后匹配轮次。旧记录不猜配，头像历史保留。只增加可选字段，无迁移。缓存 v317，详情与 SW 两个脚本版本一致。聊天契约 331/331，R91 UI 30/30，PWA 发布 12/12。冲突扫描发现开放 PR 重叠，不代表合并许可。
- 整机暂估 80/100，非验收分。聊天所有补件与单群聊身份背景尚未逐屏闭环。独立设置、赴约、日记 V19 V4 等缺签收原件。新提交未重跑全量 Node、全部跨应用与性能回归，Windows、真机、#646 独验仍待办。未发布 QA、合并或部署，未申请整机独验。

- bb5ae629 远端 PWA 导航失败已本地复现。番外发布门禁要求 chat-extras 延续 archivefile 数字版本，已同步 HTML、SW 与版本断言为 20261213archivefile2。未修改番外门禁。复跑 PWA 导航 46/46、聊天契约 331/331、R91 UI 30/30、PWA 发布 12/12。

### 2026-12-13 · MAO-INC16 · #651 · 接续总控 7671088552

接续 9953d348253aa2d5d56ff0622986eb10d1b2aaee，仍在 integration/mao-inc16。工程扫描 234 个开放 PR，有路径交集，未写其他分支或部署。

- 2c36c612 保留 perf/gate.mjs 原断言和预算。普通加载未稳定复现远端超时。在 390×844 的 2000 条合成消息上开启平滑滚动，复现末条 1999 被回收、窗口回到 [0,17) 的同症状；首帧收缩还会使末条落在可视区外。不能据此认定远端当时使用了该主题。窗口挂载与定位改为同步，延迟滚动事件按上一次定位判断用户是否离开底部。tests/chat-vl-tail.browser.mjs 先红后绿，平滑、缩高、正常模式均验实际可见和手动上翻。Linux Chromium 本地替代 Edge 跑原预算 12/12，2000 条窗口刷新 2.1ms、追加 0.2ms、全绘 66.8ms。
- ebf01ed0 及后续群设置闭环。附件 330400 字节，SHA-256 与 7670711591 一致。原稿中 snow/forest/ridge 三图按原 URL 本地打包，Unsplash photo-1478719059408-592965723cbc、photo-1483664852095-d6cc6870702d、photo-1517299321609-52687d1bc55a，均为 q=80&w=800&auto=format&fit=crop。未生成或替换照片。
- 交互自审。聊天首页、单聊、群聊及二级设置、背景、返回、心声、长按、输入语音与转写按实际路由回归。tests/chat-r21-settings.browser.mjs 三档宽度通过，含同页本人/群头像姓名、无身份、群封面切换、来源羽化、预览取消、不同会话写入、刷新、消息区显示、清除及从群首页归档往返。查看 375px 单群设置和壁纸截图。账号切换 14/14，群聊上下文 16/16，社交失败闭口 17/17，赴约 8/8。世界书与群发言人脚本需要回环静态服务，首次未启动，改用 Vite 本地构建预览后分别 7/7、14/14。
- 源码自审。单聊设置身份取 PhoneStorage.result.getMyProfile，身份不明禁用，不更改聊天对象。群设置取群自身资料，封面选项只写原群记录的可选 archiveCover，保留群主管理检查。聊天壁纸继续走 MAOMAOWallpaperStore 的 chat_bg_ 会话键，取消不落盘。群主入口和二级归档复用已有功能，SW 与群设置脚本及样式版本一致。未改头像业务、群权限、聊天标题或输入栏。
- 范围说明。R21 中联系人/申请/群、动态/发布/权限、个人档案/编辑、搜索、文件/收藏/黑名单、记忆/世界书、管理/公告等对应功能保留既有路由，未对全部子屏做逐像素独验。样机内 settings、offline 与 diary 系列不代替独立签收稿。缺独立设置、独立赴约、日记 V19 V4 的最终 HTML 和指纹，总控未给出准确附件名。Windows 真机、设备实测、#646 独验仍待办。最终测试结果及精确头以总控后续收件为准。

#### R21 逐屏接线复核与剩余范围

以锁定稿的 create 页面和五个循环创建页为索引。操作验证用本地合成数据，源码对照不等同全屏视觉独验。c011d556 远端 15/15，包括性能 run 49103586229 的 12 项，2000 条窗口刷新 3.2ms、追加 0.2ms、全绘 80.9ms，联系人点击至首帧中位 145.5ms。以下保留缺件与待反查项。

| 原稿页面 | 产品入口及核对结果 |
| --- | --- |
| home、chat、search | 聊天首页实点桌面、详情长按和心声、语音、2000 条历史已验。搜索沿用 chat-search 与 hl 定位。 |
| chatSettings、groupSettings、wallpaper | chat-settings、group-play 主入口及高级设置均保留。本人卡和群卡分离。三张原图、保存、取消、清除、刷新和群聊往返通过。 |
| manage、notices | 沿用 group-settings-home 与 GroupGovernance。成员与偏好已验，公告未逐项重发。 |
| contacts、addContact、contactPersona、contactRequests、contactGroups | 联系人及好友和扫码路由验证通过。角色、人设、申请与分组沿用现有入口，未把样机联系人移入产品。分组编辑细节待独验。 |
| moments、composeMoment、momentVisibility | 三个宽度的动态发布和封面验证通过。可见性选项未逐个复测。 |
| me、profile、editRecord、avatarArchive | 个人档案、编辑与聊天头像管理保留原接口。检查个人导航与身份来源。头像档案全量操作待独验。 |
| favorites、blocked | 收藏保留日记、音乐、海报真实去向。发现黑名单原入口 disabled，接入现有 chat_blocked_ids 和 PhoneStorage 角色名。两屏采用原稿 forest 羽化。tests/chat-r21-blocked.browser.mjs 实测取消、解除、刷新、记录保留、切账号和损坏数据保护。 |
| privacy、settings | 继续走 settings/settings.html，未用聊天样机替换独立设置签收稿。 |
| files、library | 共享文件继续走 chat-extras 的 FILE ARCHIVE，独立资料库由 library 负责。与样机相册交互的差异待反查。 |
| memory、worldbook | 保留独立记忆和世界书接口。记忆清理隔离四个宽度、世界书异常保护与群成员作用域已验。 |
| diary、diaryRead、diaryCompose、diaryTimeline、offline | 日记适配 17/17、赴约 8/8。待取得独立原件后做签收对照，不使用 R21 内嵌样机替代。 |

整机抽验另含音乐真实播放、小说工坊恢复、查手机返回、钱包交易 7/7。亲密付首次外卖 close_pay 故障重试后，原页曾读到订单 0，余额和额度各扣一次。完整复跑 20/20，再定向重复 10 次，重试页、原页及刷新后均只有一笔扣款与一张订单，未复现，不推断原因为环境，保留跨页写入时序反查。未修改钱包或放松断言。此轮界面、群控、记忆清理与动态合计 10/10，PWA 导航 46/46，R91 UI 30/30。

### 2026-12-14 · integration/mao-inc16-w1 · 签收页接线与全域反筛

WorkBuddy 隔离 worktree（mao-build-16），分支 integration/mao-inc16-w1 自 6bcb48874 起 11 个本地提交，未 push。owner 指令：签收视觉冻结、只接线不重设计、D 盘施工、顶部无手机时间。

- 6cbbb4e65 落盘 diary/appearance/date 三签收视觉接线与 vite output 排除。70b6cabd4 清理 15 页+桌面壳假状态栏后，经总控 7679908642 范围纠正（f1d9e42f3）恢复 19 个未签收页状态栏局部，测试契约改为白名单守卫（仅签收四页+桌面壳禁假状态栏）。inspect-phone 工具页与桌面时钟挂件保留。
- 6de0a729c/618264bf8 对话设置对齐：时刻归组 07、注入记忆空间 02 与最短联系间隔 02（先修复 settings-list 嵌套导致归组漏采的根因）。9514e4125 按 owner 裁定移出原件外的手动生成动态入口（display:none 保留业务）。
- 4bdb98c84 date.html 按 offline-cinematic-v10-sidebar-v5 落地设置抽屉：三件套脚本化搬运（CSS .v5-scene 前缀隔离）、双 settings 体系合并（场景字段独立键、排版生成参数经桥并入 date_writing_opts），雪/振动/背景/地点天气/字号间距/头像形状全部真实接线，实测变量写入与持久化。
- 9620a93a0 owner 批准后落地 files 共享档案页（R21 files 屏 1:1），聚合 chat_history_<id> 的 file 消息；chat-settings 归档分组补 03 行。
- 8297ed404 反筛修复 group-play 无群崩溃（innerHTML 重写后 groupTitle 判空）并移除 chat-settings 状态栏（该页属 chatSettings 屏签收范围）。
- fbfd0eafd 群聊设置对齐 R21 groupSettings：修复 groupInfoSection 遗留 display:none 与归组矛盾，新增群二维码/免打扰（chat_group_dnd_<gid> 持久化）/群相册/群玩法三入口七张群聊专属卡（单聊自动隔离），03 共享文件复用既有卡换群聊映射位，fallback 禁用（群聊未匹配卡隐藏原位保留，05 更多设置不再展示），行标题与群语境文案对齐原件。3530433a3 补单聊视图群聊置底卡隐藏。
- 全域验证：整机 10 路由 PASS（零 JS 错误）、聊天域 23 页扫描（13 干净/7 页状态栏=恢复清单预期/2 真问题已修）、全应用域 102 页扫描（零 JS 错误、6 个断链报告经核为绝对路径解析误报，目标文件均存在）、钱包余额读取/音乐播放器/论坛加载抽查正常、chat-search 实测关键词命中。
- 登记待件：群二维码真实生成、notices 与 momentVisibility 独立页形态、writingPop 超集功能（档案卡美化，已隐藏暂存）、call×2/sticker/shake/my-moments 旧版页待签收设计。全量测试回归进行中，结果以本轮后续记录为准。

### 2026-12-14 · integration/mao-inc16-w1 · 群聊对齐回归固化与日记/赴约专项

- 994dfbaf2 新增 group-settings-alignment.browser.test.mjs：群聊设置四分组 R21 逐项断言、05 兜底禁用、免打扰持久化、二维码如实提示、群玩法跳转、单聊隔离，try/finally 防挂起。diary-author-isolation 136 行断言更新 V4 语义（home=今日页+时间碎片）。
- 5108b3a83 diary 按 V19-V4 原稿补齐草稿交互：关闭拦截弹层（保留/不保留）、diary_editor_draft_v1 持久化、重开恢复+toast、保存/删除清草稿，Playwright 全流程实测。弹层视觉与签收编辑器同体系。
- a102cb749 date.html 补齐 V19-V5 动态落雪引擎（4383 字符 1:1 搬运，适配 page/story/dateForm 结构），settings.snow 驱动+抽屉开合联动+五路同步，实测零错误。适配过程中清除原件专有引用（presetEdit/composer/scroll）三处残留。
- 登记待件不变：群二维码真实生成、notices/momentVisibility 独立页、writingPop 超集、旧版 5 页待签收设计。生成/发送链路的 AI 调用需 owner 配置 API Key 后真机验证。

### 2026-12-14 · integration/mao-inc16-w1 · 独立记忆空间 V5 正式接入

owner 下发 `mao-memory-original-plus-v5.html`（SHA-256 `4766f0d9…ecc1e9`，归档 `D:/MAOMAO/handoff`），要求以该文件为记忆空间唯一视觉母版，逐控件接真实业务、视觉冻结、缺件登记。基线 `2f3127e13`，未 push。

- 落点：`worldbook/memory/memory.html` 原位替换为 V5 视觉（母版 148 条 CSS 规则逐条一致，新增适配层仅 5 条：多角色横向滚动、超长角色名省略、真实空态）；真实业务集中在新文件 `worldbook/memory/memory-v5-runtime.js`，零样机数据、零新记忆引擎。
- 能力复用：角色 `PhoneStorage.getCharacters/getGroups`，记忆 `chat_memories_<roleId>` 经 `getMemories/saveMemories`，检索 `getChatHistory` + `MemoryRecall.cleanText`，整理 `PhoneAPI.complete` + `MemoryRecall.mergeSummaryItems` + `PhoneStorage.beginMemorySummary` 原子提交（失败回滚、账号校验、revision 竞态检测），提醒/阈值写 `chat_summary_auto_/interval_` 由 chat-detail `checkAutoSummary` 真实消费。
- 旧页原样保留为 `worldbook/memory/memory-legacy.html`，承载群记忆视图（`group-settings-layout.js` 群入口改指该页）；桌面/对话设置/教程入口仍指新 V5 页，未改路由。`sw.js` 升 v318 并登记 runtime。
- 控件语义真实化（已登记待 owner 确认）：`m-loc` 地点→记忆分类英文索引，`m-mood` MOOD→STATUS（pending/confirmed/fixed 循环，主题类随状态），`SECURE RECORD` 作为待确认未解密态，`highlight` 用于已固定记忆首句；面板"样机不调用真实 API"文案改为真实行为说明。
- 核验：`_verify-memory-v5-visual.mjs` 7/7（CSS 规则逐条、18 元素×19 属性计算样式、几何、桌面居中、四视口无溢出）；`_verify-memory-v5-fn.mjs` 17/17（真实读写、状态/固定/编辑/删除、刷新恢复、角色隔离、检索入库、统计、提醒阈值、无 Key 拒绝、参数保存、写入失败保护、空态、聊天召回）；`_verify-memory-v5-account.mjs` 7/7（A/B 命名空间物理键并存不覆盖）；`_verify-memory-v5-summary.mjs` 4/4（去重真实删除、整理真实落库并推进游标、提交失败不推进）。
- 兼容：同 patch 更新 4 个既有测试的过期断言（群记忆契约指向 legacy 落点并新增 V5 共享记忆域断言；raw 键所有权清单换 legacy 并新增"V5 不持有 raw 键"；模型调用者清单登记 runtime 与 legacy；存储可靠性断言改指 runtime 的等价结构，保留失败不宣称成功语义）。7 个契约文件 75/75，legacy 浏览器测试四宽度通过，`npm run build` 成功。
- 待接线登记：群记忆视图、分类/重要性编辑、归档隐藏、清空当前记忆、每日心情卡片（V5 无控件，未擅自新增）；母版 `m-content` 800px 上限对超长记忆会裁切，未改设计。未验证：真实 Key 的网络调用（已用注入返回验证落库链路）、dist 浏览器截图、Android/Windows 真机。

### 2026-12-14 · integration/mao-inc16-w1 · 记忆空间 V5 语义返工与收口（owner 裁定）

owner 裁定：保留全部有效成果、不追分；原稿地点翻译、情绪主题、打字解密、墨水晕染与酒红高亮必须保留；分类与记忆状态改用现有隐藏管理入口，不自改原稿语义；群记忆保留现有业务并登记设计缺口；核实桌面/聊天设置两入口的角色定位与返回路径；90 分门槛只做必要核验后收口。

- 撤回上一版的语义映射（地点→分类、MOOD→STATUS）：`m-loc` 恢复英文地点 ↔ 中文译名切换（选中 `#886060`），无 `place` 字段时如实显示 `UNRECORDED` / `[ 未记录 ]`；`m-mood` 恢复 `[ MOOD: WARM ] / [ MOOD: QUIET ]` 只切阅读主题并新增刷新恢复，不写任何记忆字段；打字解密、`inkSpread`、酒红 `#886060` 默认高亮全部保留（固定记忆首句高亮）。
- 分类调整改走母版既有 `[ ... ]` 隐藏管理入口（循环 5 分类真实写 `category`），状态仍由确认/固定/取消固定/删除入口承载；主界面状态回显保留在索引面板「记忆库」。
- 入口定位：聊天设置入口属当前角色，`?roleId=` 优先、缺参时从 referrer 的同一工作流 `roleId` 定位；桌面入口沿用记忆空间上次查看角色；BACK 均回来源页。实测 `chat-settings?roleId=TEST_SEM_B` 进入显示 B 并正确返回，桌面进入与返回正确。
- 核验：新增 `_verify-memory-v5-original-semantics.mjs` 11/11（地点翻译色值、酒红高亮与 `inkSpread`、WARM/QUIET 主题色与斜体、刷新恢复、记忆字段零变化、加密态打字解密、分类入口落库、入口定位与返回路径）；`_verify-memory-v5-fn.mjs` 17/17、视觉 7/7、账号隔离 7/7、整理链路 4/4、契约测试 64/64，零 JS 错误。
- 待接线维持：群记忆新版设计（由 GPT 补齐，施工方不自制）、地点字段数据源、重要性分级、归档隐藏/清空/每日心情卡片、母版 800px 正文上限。未验证：真实 API Key 网络调用、dist 浏览器截图、真机。

### 2026-12-14 · integration/mao-inc16-w1 · 设置 V9 R3 全功能集成（13 分类真实业务接入）

owner 派工：设置 13 分类逐页接真实业务，90 分只是体验门槛，视觉绝对冻结，缺服务单独登记。基线 `f1477ab77`，未 push。

- 新增 `settings/js/v9-real-bridge.js`（唯一新增业务文件）：`prepare` 在签收页脚本前把真实键并入其自身键；`after` 回填控件；`bind` 在签收页保存后同步真实键。构建器仅在 mounter 增加 3 个调用点，`settings.html` 相对 HEAD 仅 +6 行；13 页 CSS/DOM/签收脚本 SHA-256 逐字节相同（visual-freeze 3/3）。
- 已接通：02 AI 与连接（`api_settings` + 激活方案 `api_profiles_v1`，`[ PING ]` 由本地假计时器改为真实 `GET /models`，保存失败回滚）、03 语音合成（`minimax_tts_config`，含凭据）、09 对话体验（语言 `chat_reply_language`、音效 `sound_settings`、记忆条数 `api_settings.memoryCount`、振动 `maomao_haptics_enabled_v1`、语音总开关）、10 通话设置（`call_default_type/video_bg/ringtone/dnd/ai_initiate`，与 call-settings.html 同契约）、01 账户（头像/名称→`myProfile`）。05/06/07/11/12 沿用已验接线。
- 阻断登记（不虚报）：云端设备（`cloud_devices` 无消费方，设备注册/撤销/推送需云端服务与凭据，`mao.cloud.device` 为设备身份不可写）、外部工具（`external_tools_services` 无消费方，页面已标注"不代表已连接"）、账户邮箱/密码/设备会话/退出（需账号后端）、09 流式/振动强度与触发点/长按与长操作（无既有消费方）。
- 核验：`_verify-settings-v9-integration.mjs` 27/27（回填/保存/失败保护/刷新恢复/13 诊断真实）；`_verify-settings-v9-consumers.mjs` 7/7（chat-detail、call-settings、minimax-tts、index 实际读取设置值）；`_verify-settings-v9-visual-freeze.mjs` 3/3；零 JS 错误；`sw.js` 升 v319 并登记新脚本；`npm run build` 成功。
- 既有失败：`_verify-nav13.mjs` 2/16 为过期脚本（断言 shell 层标题，V9 挂载后标题在 shadow），回退 settings.html 复跑同样 2/16，非本轮引入。

### 2026-12-14 · integration/mao-inc16-w1 · 设置 V9 第二阶段（云端设备 / MCP / 贴纸媒体 / 备份媒体）

owner 明确唯一总控为 Bella0960/web-runtime-lab#10（此前读取了源码仓库 PR #10 的同号评论，已纠正）。派工要求：字段级优先四组映射，不得以新键无消费方判定模块无能力；贴纸 mediaKey 跨应用与备份媒体缺口定向修复；失效旧测试适配 V9。

- 04 云端与设备：`chat_proactive_contact_<roleId>`（chat-notifier 真实消费）接"角色主动联系"，保存时写入全部角色；"云端推送"以 `Notification.permission` 为真实态，未授权时**强制回退 OFF** 并提示 `SYSTEM NOTIFICATION PERMISSION REQUIRED`，不写假开启。可联系时段/上下文授权/设备配对/撤销/诊断/断开仍缺云端 `/api/devices` 与账号凭据（NOT VERIFIED 登记）。
- 08 外部工具：接入真实 MCP 契约 `maomao_mcp_connections_v1`（id/name/url/updatedAt，MaoMcpClient.validateEndpoint 校验，HTTPS 与保留域安全规则），新增服务经 `settings/mcp-connections.html` 真实读取；`settings.html` 引入既有 `mcp-client.js` 以共用同一校验。HTTP 与保留 TLD 被拒，写失败提示不谎报。
- 贴纸媒体跨应用：`role-sticker-library.js` 允许 mediaKey 贴纸进入目录与 `parseReply`，新增 `hydrateCatalog` 从 `MAOMAOWallpaperStore`（IndexedDB）回填图片；`chat-detail.html` 在表情目录解析后 await 回填，聊天显示与角色发贴纸恢复可用。
- 备份媒体闭环：`MAOMAOBackupEngine.exportAll()` 快照含 `indexedDB['maomao-media-store'].wallpapers`（贴纸媒体 key），清空 IDB 后 `importFile` 恢复图片；分类备份（如 settings scope）不含媒体属既定 scope 语义。
- 核验：`_verify-settings-v9-stage2.mjs` 11/11（04 主动联系全角色落库、推送不假开启、08 MCP 真实读写与拒绝非法地址、MCP 页读取）；`_verify-sticker-backup-media.mjs` 7/7（目录含 mediaKey、IDB 回填、可发送、导出含媒体、清空后恢复）；聊天回归 147/149（2 项既有失败非本轮）。
- 未完成并登记：05 外观（字体/图标/壁纸/密度签收页为预览，真实能力在 font-settings/壁纸存储，尚未接）；09 流式/长按/角色独立偏好（页面脚本未实现角色列表，缺消费方）；旧失效测试适配 V9（nav13 断言 shell 标题、api-settings-editorial 针对旧 #api 表单）待下一轮按 shadow 层改写；`sw.js` 升 v320 登记 mcp 客户端与桥。

### 2026-12-14 · integration/mao-inc16-w1 · 设置 V9 第三阶段（补录，施工方 WorkBuddy）

> 补记说明：本节由豆包接管后依据提交 `15d72c199`（11 文件 +1974/−149）与 `visual-proof/设置V9-第三阶段回执.md` 补录，未重跑该阶段测试；下列结果为施工方当轮证据。

- 01 外观：桌面壁纸 `home_custom_wallpaper`、聊天背景 `beauty_chat_global_v1.vars.chatBg`、桌面图标 `home_icon_img_<appId>`、字体预设 `maomao-font-presets` + `active_font_preset_id`、字号 `font_size_global` 接既有真实消费方，并在 index / chat-detail 实测呈现。修正颜色模式不再写 `maomao_theme`（真实取值仅 classic / liquid-glass）。
- 02 对话体验：角色列表由 `ai_custom_characters` 回填；`chat_proactive_contact_<id>`、`sound_char_<id>` 回填保存；全局只作未设置角色的默认值，切换角色互不串用。
- 03 账户安全：接 `/api/accounts/me`、`/security`、`password/change`、会话与设备撤销、`logout`；未登录不伪造设备在线；邮箱改绑缺后端已登记。
- 04 云端：接推送 / 测试推送 / 全局与角色自治 / 配对码 / 诊断 / 断开；通知权限不等于推送成功；配对失败不显示假码。
- 05 伴侣协议、正则、通话背景、TTS schema、AI 配置均验证到真实消费者。
- 06 旧测试适配 V9（`api-settings-editorial-browser`、`_verify-nav13`），查清 147/149 中 2 项失败根因并保留业务断言。
- 当轮证据：stage3 57/57、stage2 12/12、visual-freeze 3/3、nav13 16/16、integration 27/27、consumers 7/7、tts-schema 2/2、consumer-contract 3/3、chat contract 299/299、settings node 47/47、三视口浏览器通过、`npm run build` exit 0。
- 未验证：真机 Android / Windows、真实账号后端链路（缺凭据）。

### 2026-12-14 · integration/mao-inc16-w1 · 设置 V9 第四阶段（补录，施工方 WorkBuddy）

> 补记说明：依据提交 `e87e95b3d`（29 文件）与 `visual-proof/设置V9-第四阶段回执.md` 补录；结果为施工方当轮证据。

- 01 外观：新增 `shared/css/color-mode.css` + `shared/js/appearance-runtime.js`，`maomao_color_mode`（light / dark / system，缺省 system）；`scripts/transform-color-mode.mjs` 把 13 个文件 27 个 `prefers-color-scheme:dark` 块改写为「system 门控 + dark 属性复制」双版本；字体家族 / 字重、APP 底图、桌面透明度 / 图标密度统一由此消费；颜色模式不写 `maomao_theme`。
- 02 对话体验：新增 `shared/js/chat-prefs.js`，优先级「角色显式值 > 全局值 > 内置默认」，覆盖语言 / 震动 / 长按 / 流式 / 语音五项，角色键删除即回落全局。
- 03 语音与通话：新增 `shared/js/chat-tts.js`（t2a_v2、角色音色优先、无凭据不显示假入口）；补齐 `call_ai_initiate` / `call_dnd` / `call_ringtone` / `call_default_type` 四个真实消费者。
- 04 后端缺口初核（只核查未改生产）：邮箱改绑、上下文授权粒度、可联系时段三项登记。其中「可联系时段」初稿判断为需给 `user_autonomy` 加列，第五阶段复核后纠正为已有 `character_schedules` 表与接口。
- 05 设计缺口登记：字体颜色控件、状态栏「安全区」语义，交 GPT 与所有者裁定，未施工。
- 当轮证据：stage4 26/26、chat-prefs consumer contract 2/2、chat contract 299/299、stage3 57/57、stage2 12/12、nav13 16/16、visual-freeze 3/3、integration 27/27、consumers 7/7、tts-schema 2/2、整机冒烟 10/10、`npm run build` exit 0。
- 登记未完成：无深色样式的工具页在深色下仍为浅色（第五阶段补）；字体颜色 / 状态栏语义待裁定；三项后端待批准；真机与真实凭据未验。

### 2026-12-14 · integration/mao-inc16-w1 · 第五阶段（豆包接管，本地施工，未 push / 未部署）

接管前提：WorkBuddy 已停止写入（项目内最后写入 16:54:52，核验时起 14 分钟无新写；WorkBuddy 进程 8 秒 CPU 增量 0.42s 判空转）。基线 `e87e95b3d`，本轮提交 `e62a0fb26`。

**01 成果保护**
- `chat/chat/chat-settings.html` 的「既有一行修改」已溯源：不是未提交改动，而是 `e87e95b3d` 内 1 增 1 删的深色门控改写（`html[data-mao-color-mode="system"]` + `dark` 双版本）；另一处一行修复在 `15d72c199`（`notifyFolder` 判空）。当前文件包含两者，`git status` 干净属正常状态。
- C 盘 `mao-at-923` 只登记未动：detached @`923dbe8fe`，工作区干净，HEAD 已被 `arch/domain-boundaries-20261212`（本地与 origin）包含，无独有提交。
- 主项目咖啡馆四项未提交成果完好；未清理任何未跟踪文件与临时资产。

**02 深色模式（工具页）**
- 新增 `shared/css/settings-tools-dark.css`（216 行）；9 个工具页接入 `color-mode.css` + 新深色层 + `appearance-runtime.js`：sound-settings、font-settings、minimax-tts、mcp-connections、image-generation、icon-settings、appearance、backup-center、cloud-push。
- `appearance-runtime.js`：WATCHED 增加 `settings_dark_mode`；新增 `resolveDarkClass` / `applyLegacyDarkClass`，把旧设置页 `html.dark` 体系并入统一颜色模式；`system` 跟随 OS 用单个 matchMedia 监听；head 内同步打属性防闪。
- `backup-center` / `cloud-push` 的深色开关改为写 `maomao_color_mode`，旧键继续写以兼容。
- 只换颜色：全部规则挂在 `html.dark` 下，浅色零变化（9 页 body 色逐页比对原值）；未改签收页 CSS / DOM / 布局 / 字体。
- 证据：`_verify-settings-tools-dark.mjs` 9 页 × light / dark / system（OS 深色与浅色）/ 刷新保持 / 跨页实时同步 全部通过，`verdict=PASS`；截图与报告见 `visual-proof/_dark-proof/`。
- 未覆盖：`settings/settings.html`（V9 13 屏签收页，0 处颜色模式门控）、`chat/chat/chat-detail.html`（5 处系统媒体查询、0 处手动档）、`worldbook/memory/memory.html`、`diary` / `date` / `encounter` 等无深色设计页面 —— 缺明确深色设计，登记交裁定，未擅自换色。

**03 后端三项（只读核对，未改生产）**
- 详见 `docs/engineering/BACKEND-GAPS-STAGE5.md`。要点：角色可联系时段已完整接通（`character_schedules` 表 + `GET/PUT /api/characters/{id}/schedule` + 前后端共用 `character-schedule-policy.js`），不需要新增；邮箱改绑只有 `store.updateMaoAccountEmail()` 且无任何调用点，需新增 2 条路由与验证流程；`/api/autonomy/context-sharing` 前端在调用但后端 404，需新增总开关接口；粒度细分需先定隐私口径。
- 未修改 `worker/` 任何文件。

**04 整机定向核验**
- `_verify-inc16-smoke.mjs`：9 条路由（桌面、V9 设置、聊天列表、聊天详情、赴约、邂逅、日记、记忆、外观）零 pageerror、零资源失败、主容器齐全；设置往返返回 `settings.html` 成功；深色下 4 页复验；外观持久化「字重 500」刷新后保持。
- `_verify-inc16-chat-send.mjs`：聊天详情输入并发送 → 气泡 4→6、写入 `chat_history_default`、刷新后消息仍在，`verdict=PASS`。
- 发现并登记：本地预览下 Service Worker 版本守护会 fail-closed 返回 409（`sw.js:460`），属既有 PWA 保护机制；核验时屏蔽 SW 才能看到真实 DOM。真机首次安装预热缓存后不应出现，需真机确认。

**05 性能保护**
- `_verify-inc16-perf.mjs`：9 个工具页 `setInterval=0`、`matchMedia` 监听各 1 个、localStorage 读取 24–106 次；桌面页与「屏蔽运行时」基线对比，运行时只新增 1 个监听、未引入任何 interval。
- 构建：清空 `dist` 后重建，`release=fe71cb5b05f24bb18921fccf`、`git=e62a0fb`、624 文件；顺带清掉上一代遗留的 23 个 `font-loader.mao-*.js` 变体。

**06 剩余阻断**
- 字体颜色控件、状态栏「安全区」语义、群记忆新版设计、小说工坊四页原件：继续等待 GPT 与所有者裁定。
- V9 设置主页、聊天详情、记忆空间等页面的深色设计缺失：待裁定。
- 三项后端：待批准（本轮未改生产）。
- 真机（Android / Windows PWA）、真实账号与云端凭据链路：缺环境，NOT VERIFIED。
- C 盘 `mao-at-923` 与两个被占用的空目录（`Desktop\mao`、`WorkBuddy\...\mao-arch`）：只登记，未删。

本地预览：`cd D:/MAOMAO/worktrees/mao-build-16 && npx vite --host 127.0.0.1 --port 5173` → `http://127.0.0.1:5173/settings/settings.html`
### 2026-12-14 · integration/mao-inc16-w1 · 第六阶段（PWA 版本边界查清 / 角色作息接入）

**01 PWA 409 根因（已完成，按生产契约验收）**
- 触发条件：`sw.js:440-470` 对带 `?mao_rev=` 的 JS/CSS 要求服务端回 `x-mao-release` 且等于请求值，缺失或不一致时由 SW 返回 409（fail-closed）。
- 生产契约：`worker.js:65-86 serveVersionedAsset()` 读取 `ASSETS` 的 `/pwa-release.json` 判定部署 release 并注入 `x-mao-release`；`vite preview` 与普通静态服务器不发该头，所以 SW 接管后刷新会 409。
- 相位证据：无头服务器首屏 0 个 409（SW 尚未接管），SW `claim` 后刷新一次 15 个 409，全部 `fromServiceWorker=true`，URL 均为 stamped 资源（`/shared/js/appearance-runtime.js?mao_rev=…` 等）。不是产品缺陷，也不是构建身份错误。
- 正确本地预览方式：静态服务器必须复刻 Worker 契约（`/pwa-release.json` + stamped 资源回 `x-mao-release` + HTML `no-cache`）。本轮用 `visual-proof/_verify-pwa-runtime.mjs` 内置的同契约服务器完成验收。

**02 正式构建与真实浏览器验收（PASS）**
- 构建：HEAD `731e1d84b`，清空 dist 重建，`release=cad9d57bc7a64902cd13ce19`，`git=731e1d84b1ba9811cee25f6e552b6488b355c6ac`，628 文件。
- 干净安装：新 profile 首访 → SW `active` 且页面受控，release 缓存 `phone-app-pwa-v320-cad9d57b…` 建立，409=0。
- 跨页：settings / chat-detail / memory / appearance 全部 200，409=0。
- 刷新：连续 3 轮 409=0，页面始终受控。
- 离线：登录页预热后离线 200（offline fallback 正常）；私有首页 503「登录状态尚未确认」属既有 fail-closed 契约，不展示未确认登录态的数据。
- 旧版本升级：派生同构旧 release（`a1b2c3d4e5f60718293a4b5c`）装 SW → 切当前 release → `registration.update()` → 新 SW 接管，旧缓存清理后仅保留 `phone-app-pwa-v320-cad9d57b…`，409=0。
- 节点级：`tests/pwa-cross-version-upgrade.test.mjs` 17/17。T4 的 CACHE_NAME 断言由硬编码 `v317` 改为 `phone-app-pwa-v\d+-<release>` 正则，语义未减。

**03 角色可联系时段（V9 真实接入）**
- 签收子页原本只有「允许角色主动联系」开关，无作息控件；桥接 `settings/js/v9-real-bridge.js` 注入默认收起的折叠块，接 `MaomaoCloud.getCharacterSchedule/setCharacterSchedule`，角色取真实 `ai_custom_characters`（签收下拉是静态示例）。
- 浏览器验收 PASS：r1 回填 `Asia/Shanghai`、09:00–22:00、休息 23:00–07:00；切 r2 不残留；跨午夜 22:00→06:00 提交 `{active:[…],busy:[],asleep:[],away:false}`；非法 `25:00` 与缺必填均零 PUT。
- 纯策略 7/7：时区换算、跨午夜、状态优先级、关闭语义、全局关压制角色开关、store 按 `(user_id, character_id)` 隔离。
- 未验证：真实云端凭据下的主动联系投递（NOT VERIFIED）。

**04 后端两项（仍为方案态，未改 worker）**
- `docs/engineering/BACKEND-GAPS-STAGE5.md` 追加第六阶段：邮箱改绑的权限前置、默认拒绝与验证码单次兑付；上下文共享缺省 `enabled:false`，粒度未实现不得预置授权。

**05 性能**
- 正式构建 preview 复测：9 个工具页 `interval=0`、`mm=1`，桌面 `matchMediaDiffOnHome=1`，verdict PASS。
- 说明：dev server 下每页存在 1 个 `setInterval`，来自 Vite HMR 客户端；性能计数以 production build 为准。

**06 视觉与边界**
- V19 聊天、V9 设置主视觉、V5 记忆空间未改；作息折叠块默认收起，复用子页既有排版变量。
- 落雪动效已有 `prefers-reduced-motion` 守卫（全局 animation 时长 .01ms），未新增动画。

**07 剩余阻断**
- 字体颜色、状态栏安全区、群记忆新版、小说工坊：等待裁定。
- 邮箱改绑、上下文共享：等待批准。
- 真机 Android / Windows、真实账号与云端凭据：NOT VERIFIED。
- 本地预览必须用契约服务器；`vite preview` 会 409（已查明，不是缺陷）。

### 2026-12-14 · integration/mao-inc16-w1 · 第七阶段（交付准备，只读核验 + 文档/入口）

**01 设置 13 分类真实功能清单**
- 新增 `docs/engineering/STAGE7-SETTINGS-MATRIX.md`，按 A 已接通且验证 / B 已接通缺真实服务验证 / C 尚未实现 / D 等待视觉签收 四类逐屏登记。
- 06 正则、07 伴侣协议本轮复跑 `tests/settings-v9-consumer-contract.test.mjs` 3/3，判 A。
- 新发现（只登记未施工）：08 服务列表无消费方；09 全局对话项写 `chat_experience_settings` 无消费方、子页三个 toggle 无脚本；10 视频背景/重置为预览逻辑；01 邮箱改绑表单未接线。

**02 角色作息未签收 UI 审阅包**
- 新增 `docs/engineering/STAGE7-ROLE-SCHEDULE-UI.md`，附 `visual-proof/_v9-proof/` 四张截图与 `role-schedule-ui.json`（DOM/CSS/度量）。
- 修正注入块保存按钮的酒红兜底 `var(--wine,#886060)` → `var(--ink,#111)`，保持纯灰阶；diff 仍为 151 行纯插入。
- 375/390/430 视口实测无横向溢出（375 下 x=26、right=349）。

**03 后端方案细化（仍为方案，未改 worker）**
- `BACKEND-GAPS-STAGE5.md` 177 → 321 行：邮箱改绑补反枚举发送、密码前置、码单次兑付、并发唯一索引兜底、错误码总表与测试矩阵；上下文共享补 GET/PUT 契约、默认拒绝、撤销清队列、version 防覆盖、粒度服务端二次校验与隔离测试。

**04 发布准备**
- 新增 `scripts/preview-contract.mjs` 与 `npm run preview:contract`；`tests/helpers/pwa-built-server.mjs` 支持固定端口。
- 实测：页面 200；正确 `mao_rev` 返回 `x-mao-release` + immutable；错误 `mao_rev` 返回 409。
- 新增 `docs/engineering/STAGE7-DELIVERY-PREP.md`：构建身份核对、预览入口、测试命令、QA 前置条件、Android PWA 清单、回滚方案、发布申请模板。

**05 边界**
- 未改 V19 聊天、V9 签收主视觉、V5 记忆空间；未改 `worker/`；未 push / merge / deploy / QA。
- 真实生产 Worker、真机 Android/Windows、真实账号投递：NOT VERIFIED。

### 2026-12-14 · integration/mao-inc16-w1 · 第八阶段（设置补齐与发布包整改）

**01 逐项复核与修复**
- 08：V9 以 `maomao_mcp_connections_v1` 为真实源，保留 id/name/updatedAt、localhost 行与删除语义；展开服务行真实 `initialize + tools/list`；新增 `[ OPEN CONNECTION MANAGER ]` 入口复用既有 `settings/mcp-connections.html` 的 `tools/call`；认证改为连接管理页会话内输入，不落本地。
- 09：记忆条数同时写活动方案 `api_profiles_v1` 与 `api_settings` 镜像，滑杆补 `pointerup/keydown/keyup/blur`；`#rolePage` 角色级键与 document 层孤立子页三个 pill 均接真实键，保存不再只弹预览 toast；桥在 `#rolePage` 捕获阶段接管 inherit/own/segment 点击，避免签收页预览草稿重置其它控件，并在子页打开时重新 hydrate。
- 04：`hydrate04` 不再用活动角色覆盖全局 `cloud_devices.contact`；缺失默认 true，显式 false 保留；`syncGlobalAutonomy` 调既有云端接口；`chat-notifier` 增加全局总闸，false 时所有角色不主动联系。
- 10：核对 5 个真实通话键、视频背景消费与重置范围；重置仅 5 项，实测不清聊天记录/角色。

**02 构建**
- `vite.config.js` 排除 `visual-proof/docs/perf/previews`；清空 dist 重建 **486 文件**（原 639），`release=530d6f73c822a5632161b830`，SW `CACHE_NAME=phone-app-pwa-v320-530d6f73c822a5632161b830`，四处身份一致；preview contract 200/409 通过。

**03 测试**
- `settings-v9 + chat-prefs` 5/5；`chat-regression` 139/139；PWA 四套 39/39；postbuild 3/3。
- 浏览器实测：08 本地 MCP stub 连接/发现/调用；09 记忆三处一致、角色隔离；04 总闸缺失/显式关闭；10 背景切换与重置。

**04 边界**
- 未改 `worker/`；未 push/merge/deploy/QA；未删 D 盘原始证据；未改字体颜色、状态栏、群记忆、小说工坊、深色定稿。
- 真机、真实云端主动联系、生产 MCP/OAuth、角色级工具授权：NOT VERIFIED。

### 2026-12-14 · integration/mao-inc16-w1 · 第九阶段（真实功能闭环与整机体验）

**01 设置真实缺陷修复**
- 01 头像：桥接改捕获阶段读取 File，canvas 256px JPEG；受控接口验证密码 busy/错误/成功、设备二次确认撤销、退出登录。
- 02：活动档 `api_profiles_v1 + api_active_profile` 为权威读取；`apiRequest` 15s 超时；诊断 Key 脱敏。
- 03：TTS `enabled` 门控、账号/凭据缓存隔离、stop 不吊销缓存、请求序列防旧响应。
- 04：全局主动联系总闸不覆盖 per-role；`chat-notifier` 请求后、追问、落库四处复核。
- 05：颜色模式只由 `#saveSettings` 回写；字号/字体颜色消费实测。
- 08：MCP 首屏懒加载、探活序列令牌 + finally 断开；管理页 CRUD/call/角色授权/Token 不落盘实测。
- 09：角色 TTS 未改控件时保持继承，不再误冻结。
- 10：来电默认类型、铃声清理、接听/挂断、`call_video_bg` plain/gradient/blur 接入聊天视频层。
- 11：贴纸媒体入 IndexedDB，删除清媒体，聊天选择器读 mediaKey。
- 12：备份增加贴纸媒体完整性阻断；完整恢复、模块隔离、API Key 不回灌实测。
- 13：真实扫描确认，无清理按钮。

**02 构建与性能**
- 全新 `dist` **486 文件 / 96.84MB**；排除 visual-proof/docs/perf/previews/tests/scripts/worker。
- 生产设置 DCL 65ms、FCP 80ms、DOM 741、资源 7；04 挂载 139ms、长任务 0；聊天 600 条 DCL 303ms、DOM 517、`.msg-row` 13、heap 8MB。
- 375/390/430/1280 无横向溢出；`preview:contract` 200/409 与 immutable/no-store 通过；postbuild 3/3。

**03 回执**
- 新增 `docs/engineering/STAGE9-FUNCTIONAL-CLOSURE.md`；更新 `STAGE7-SETTINGS-MATRIX.md`。
- 未 push/merge/deploy/QA；未改 worker；未删 D 盘原始证据；未改签收视觉。
- 真机、真实账号/API/TTS/云端、OAuth/PLUGINS、孤立子页去留：NOT VERIFIED / BLOCKED。

### 2026-12-15 · integration/mao-inc16-w1 · 第十阶段最终收尾补验（V19 输入栏 + PWA Manifest）

**01 任务 A：V19 输入栏恢复**
- 以 `C:\Users\32770\Downloads\V19-R21(2).html` 为唯一母版，修改 `chat/chat/chat-detail.html`：新增真实 `.send-pair`，结构 `[ + ] 输入框 [ GEN | SEND ]`；archive 默认主题隐藏旧星星/旧 send，其他主题不动。
- GEN 接回正式 `window.sendMsg({contextOnly:true,manualContinue:true})`，与旧星星共用 `pending` 锁；SEND 继续原表单 submit、清空、失败处理、持久化、回车发送。
- 单聊/群聊真实链路均通过（各 2 次请求），刷新恢复；375/390/430/1280 四视口截图来自 release `2c7c...`，pair 91.5×44、GEN/SEND 28×44、10px Courier New、#777，无星星/地球/麦克风。
- 当天审查：星星来自 `84e1d8acc`（2026-11-18）；当天 `b58965413` 只加 4 行性能代码，无图标改动；无重复按钮/监听；未回退其他成果。

**02 任务 B：Manifest/图标/构建**
- 根因：`%BASE_URL%manifest.json` 被 Vite 哈希到 `assets/manifest-*.json`，相对图标解析成 `assets/assets/...` 404，`start_url` 也错。
- `vite.config.js` 新增 `mao-root-manifest-link`，构建后把 `<link rel="manifest">` 改为 `./manifest.json` 并删除哈希 manifest；`dist/assets` 无第二份 Manifest。
- 192/512 图标原文件本身截断；从原始 IDAT 重建 192（2,632 字节），512 用浏览器 canvas 补齐底部 4 行（26,750 字节）；损坏原件备份在 `D:\MAOMAO\cache\stage10-icon-corrupt-backup-919d38c`。
- 最终 Release `2c7c93289e44b90e52020c06`；486 文件 / 29,286,674 字节；HTML/pwa-release/SW/build-receipt 身份一致；SW CACHE `phone-app-pwa-v320-2c7c93289e44b90e52020c06`。
- 4180 实测：`/manifest.json` 200 JSON；192/512 均 200 `image/png` 且可 `createImageBitmap`；installability errors `[]`；SW active/controlled。

**03 Android 与评分**
- `adb devices -l` 为空，vivo V2417A 未连接；当前 Release 的全新安装、standalone、冷启动/热启动、SW 缓存、后台恢复、离线门禁全部 NOT VERIFIED，未用旧 WebAPK/快捷方式冒充。
- 回归：`test:pwa:release` 12/12、`r91-chat-ui-contract` 30/30、`chat-continue-button` 6/6、`chat-regression-contract` 139/139、`chat-reply-bubbles-browser` 41/41、`forum-media + image-generation` 18/18、`perf:gate` 12/12、postbuild 3/3。
- 评分 75/100（A 45/45、Manifest 30/30、Android 0/25），低于 95 门槛；最终状态 NOT PASSED。
- 补验收尾再次监测 `adb devices -l` 60 秒仍为空；`adb mdns services` 无服务；`Get-NetNeighbor` 仅网关；第二个 Windows 环境与 Linux 云主机均无 ADB/USB 设备；已向所有者发出连接确认请求，等待 120 秒无响应。设备不在线仍是唯一阻断，未伪造安装。
- 未 push/merge/deploy/QA；未改 worker；未改 V19 原件或其他聊天页面；其他窗口 untracked 成果未触碰。

### 2026-12-15 · 第十阶段 Android 真机安装最终补验（设备未连接 + 512 图标透明缝）

**01 现场**
- 分支 `integration/mao-inc16-w1`，HEAD `92f9d2c1584397028ea812b3744deb0de8292fbf`，源码/测试提交 `008c2c70359bf7fe9d0922483adc614d4131026a`，Release `2c7c93289e44b90e52020c06`。
- `dist` 486 文件 / 29,286,674 字节；`dist/index.html` Manifest 为 `./manifest.json`；`dist/sw.js` CACHE `phone-app-pwa-v320-2c7c93289e44b90e52020c06`，BUILD_RELEASE `2c7c...`；`dist/assets` 无哈希 Manifest。

**02 设备**
- 两个 Windows 环境和 Linux 云主机均执行 `adb devices -l`，全部为空；`adb mdns services` 无服务；`Get-PnpDevice` 无 Android/ADB/vivo/MTP/Portable 设备；局域网 ping sweep 仅网关和本机，无 5555 开放。
- vivo V2417A 未连接；当前 Release 的全新安装、WebAPK、standalone、冷/热启动、SW 缓存、后台恢复、离线门禁全部 NOT VERIFIED；未用旧 WebAPK 或快捷方式冒充。

**03 Manifest 与图标**
- 4180 实测：`/manifest.json` 200 JSON 2119 字节；192 200 PNG 2632 字节可解码；512 200 PNG 26750 字节可解码；`Page.getInstallabilityErrors` 为 `[]`；SW active/controlled，缓存仅 v320；无 4xx/5xx。
- 192 图标底部 alpha 全 255，PASS。
- 512 图标底部 FAIL：y504–507 alpha 0，y508–511 不透明黑；浅色背景下显示为一条白线。已生成 `.build-tmp/icon-512-bottom-compare.png` 和 `.build-tmp/mao-bunny-512-gapfill-preview.png` 作为证据与候选修复；正式 `assets/mao-bunny-512.png` 未改，等待所有者批准。
- Android 桌面图标、启动画面依赖真机，NOT VERIFIED。

**04 网络与测试**
- `webapk.googleapis.com` DNS 返回 8 条 A 记录；直连 TCP/curl 均超时；通过本机代理 `127.0.0.1:7890` 请求 `/` 返回 HTTP 404（TLS 可达），`play.google.com` 返回 200。手机网络是否可完成 WebAPK minting 仍未验证。
- `npm run test:pwa:release` 12/12 PASS；未重复跑其他已通过门禁。

**05 评分**
- 70/100：A 45/45、Manifest/构建 20/20、图标视觉 5/10、Android 安装与回归 0/25；低于 95，最终 NOT PASSED。
- 未 push/merge/deploy/QA；未改 worker；未改 V19 原件或其他聊天页面；其他窗口 untracked 成果保留。

### 2026-12-15 · 第十阶段定向修复与重新验收（409 / 商城 / 内存 / 626 WebAPK）

**01 P0：CSS/JS 409**
- 根因：`sw.js` 440–460 对带 `mao_rev` 的 JS/CSS 要求响应头 `x-mao-release` 与请求版本一致，缺失即 409；4180 `vite preview` 没有注入该头。`preview-contract`、`tests/helpers/pwa-built-server.mjs`、生产 `worker.js` 65–85 行本来正确。
- 修复：`vite.config.js` 新增 `previewReleaseContract()`，读取 `dist/pwa-release.json`；正确版本注入 `X-Mao-Release` + immutable，错误版本仍 409。未改 `sw.js`、`worker.js`，未删除 `mao_rev`。
- 验证：4180/4181 正确版本 CSS/JS 200、MIME 正确、带 626 Release 头；错误版本 409；桌面 11 styles、`maomao-home`、0 page error；626 WebAPK 11 styles、CSS 200。

**02 商城与内存**
- `wallet/shop.html`：商品图/banner 增加 `data-src`、`onerror`、`.img-fallback`、`shopImageFallback`、`retryShopImages`；失败时隐藏图片且保留卡片底色，online/visibility 仅重试一次。
- 626 构建：正常 21/21；阻断后 21/21 隐藏、0 破图、0 残留 src；恢复 21/21；外卖 6/6；商品卡尺寸不变。Android WebAPK 626 同样通过。
- 五轮连续切换：Android home3 后稳定在 40 docs / 5,472 nodes / 602 listeners，JS Heap `4,866,136 → 4,359,548 → 4,355,832`；桌面 home3/home5 均 67 docs / 2,067 nodes / 239 listeners。堆快照无新增 Document/Detached/Listener；判断为 bfcache 阶段性保留，无确认的无界泄漏。

**03 512 与 626**
- 512 原图实际为 `y=501–507` 7 行 alpha 0，`y=508–511` 黑色；完整补缝候选只改 3,584 像素，SHA256 `7B4CE25E...F738164B`，浅色/深色/Android 遮罩均无白线；未替换正式资源，等待所有者确认。
- 626 Release `626375649f18bc94e9b8d630`，485 文件 / 29,273,188 字节，代码/构建 HEAD `6568c3cfa27f3d75009a05d80c36422e247a1129`；现有 WebAPK `a942...` 通过 SW 更新到 626，未重新 minting、未卸载。
- 626 standalone：`standalone:true`、`411×874`、11 styles、`maomao-home`、缓存 `phone-app-pwa-v320-626375...` 126 项；冷启动 196ms，暖启动 108ms。
- 聊天：604 条历史，8 行虚拟列表，V19 输入栏 `[ + ] Write something… [ GEN | SEND ]`，无可见星星/地球/麦克风；刷新恢复。
- 离线：停 4181 后 `/account/index.html` 200、`/index.html` 503；4181 重启后恢复 200、standalone、626。
- 启动画面和桌面图标已截图；626 WebAPK 是现有包更新，626 全新 minting 未验证。

**04 GEN / HTTPS / 评分**
- GEN 真实生成仍 NOT VERIFIED：测试账户没有 API Key；未用 Mock。
- 公网 HTTPS 未部署、未验证；正式安装需所有者授权部署、TLS 域名、当前 dist、Worker 契约、Manifest/图标和 Android WebAPK minting 条件。
- 626 构建复跑 `test:pwa:release` 12/12、`test:r91:chat-ui` 30/30，均 PASS。
- 按同一 100 分表重算 95/100（A 45、Manifest 20、图标 5、Android 25），但 512 正式资源 FAIL、GEN 与公网 HTTPS NOT VERIFIED，最终仍为 **NOT PASSED**，不能签收。
- 未 push/merge/deploy/QA；未改 worker；未重做聊天或已签收应用；其他窗口 `visual-proof/` 未清理。

### 2026-12-15 · 猫咪正式图标纠正（512 兔子候选不批准）

**01 来源与资源**
- 所有者确认 `抱星而眠的猫咪图标.png` 是第六款「星眠小猫」，不接受兔子候选作为正式图标；未重新生图、未改猫/星星/月牙、未覆盖原件。
- 原件：1,360,301 字节，1254×1254，`Format24bppRgb`，SHA256 `605CB9804B2BB2C7F636591EAA69B058DAFB7FE6939AFAB141A670CD676E8FD0`。
- 新增 `assets/mao-cat-192.png`（29,223 字节，SHA256 `32C4C190...78088E`）和 `assets/mao-cat-512.png`（229,627 字节，SHA256 `D877AD9B...92B3D`）；均无 alpha，透明像素 0，底边 alpha 255。

**02 引用与构建**
- `index.html` favicon/Apple Touch、`manifest.json` 主图标与四个 shortcut、`sw.js` 预缓存/通知 icon 全部改为猫咪；通知 badge 保留 `icon-192.png`。
- `tests/chat-regression-contract.test.mjs` 增加猫咪断言、禁止 Manifest/SW 再引用兔子；兔子候选只留历史证据，不进入正式 Release。
- 提交 `3cb930f25bcaaebe14582535edab1d9dd744e1f5`；重建 Release `17137e60dd4bbaefcf96c7e7`，490 文件 / 29,591,345 字节；`build-receipt.git=3cb930f25...`。

**03 验证**
- `node --test tests/chat-regression-contract.test.mjs` 139/139 PASS；`npm run test:pwa:release` 12/12 PASS；`npm run test:r91:chat-ui` 30/30 PASS。
- 4180 桌面：11 styles、`maomao-home`、猫咪 192/512 均 200 `image/png`、浏览器解码 192×192/512×512、0 console error、0 page error；Manifest 主图标 3 个 + shortcut 4 个全部 cat，`mao-bunny` 引用 0。
- 视觉：`.build-tmp/cat-icon-visual-proof.png`；22% 圆角/圆形遮罩/浅底/深底/底部 64px 均无白线；透明像素审计 `.build-tmp/cat-icon-visual-audit.json`。

**04 Android 实际显示**
- 现有 WebAPK 已通过 SW 加载 Release 17137：11 styles、`maomao-home`、聊天 12 行、`[ + ]`/输入框/GEN/SEND 可见；重装同一 base APK 后站点数据仍在（23 个 localStorage key、101,486 字符；聊天历史 96,695 字符）。
- 但已安装 APK 的 `maskable_app_icon_xxxhdpi.png` 仍是兔子；`chrome://webapks` 更新停在 `Scheduled`，logcat 报 `WebAPK is not a single APK`；`splits=[base]` 未变。桌面截图仍是兔子，启动画面仍用兔子壳。
- 未执行卸载后重装/新的 WebAPK 安装；按“全新 WebAPK 安装仍 NOT VERIFIED”，Android 桌面/启动画面猫咪 FAIL，不能写成 PASS。

**05 评分**
- 同一 100 分表：A 45/45、Manifest/构建 20/20、图标视觉 5/10、Android 25/25，合计 **95/100**；硬门槛 Android 猫咪 FAIL、GEN NOT VERIFIED、公网 HTTPS/全新 minting NOT VERIFIED，最终 **NOT PASSED**。
- 未 push/merge/deploy/QA；未改 worker；未覆盖原件；未把兔子候选作为正式图标；其他窗口 `visual-proof/` 未清理。
### 2026-12-15 · 平板接管与性能稳定性专项（第十阶段后）

**01 范围与基线**
- 从 `c0c16fc10` 文档提交切出 `candidate/tablet-stage10-20261215`；只做平板适配、预览契约、性能/功能复核，不新增功能、不改 V19、不改图标/Manifest/Worker。
- 最终代码提交 `21f6a6f11`，Release `db3e40b6b8b9fa91f0191f8d`；未 push/merge/deploy/覆盖 QA。

**02 409 复核**
- 生产 409 语义仍由 `sw.js` 的 `x-mao-release` 版本边界产生；`vite.config.js` 的 `previewReleaseContract()` 对正确版本注入头，错误版本 409。
- 新发现本地 `tests/helpers/pwa-built-server.mjs` 未返回 CORS，Vite 的 `crossorigin` CSS 被浏览器丢弃（CSSOM 为空），平板样式看似“不生效”。仅在该测试服务器为 JS/CSS 增加 `Access-Control-Allow-Origin: *`，未改生产 Worker/SW。
- 最终聊天页 15 个带 `mao_rev` 资源全部 200，无 409；错误版本 CSS/JS 均 409；MIME 正确。

**03 平板适配**
- `shared/css/mobile-fit.css` 增加 600–1024px 触摸平板规则；`wallet/shop.html` 增加 `shop-page`；`settings/settings.html`、`worldbook/memory/memory.html`、`forum/forum-editorial.html` 因不加载共享 CSS，分别加同条件内联规则。
- 9 路由 × 600/768/834/1024 = 36 项：HTTP 200、0 横向溢出、0 pageerror；手机 375/390/430 无回归；600 全宽，768/834/1024 内容列 760。
- 真实平板：两个 Windows 环境 ADB 均为空、无 mDNS、无 PnP，全部真机项 BLOCKED，不用 Chromium 模拟冒充。

**04 性能与 PWA**
- 五轮 9 页切换后 Heap 1,031,828→1,152,508 平台化，Documents 35、Nodes 680、Listeners 58 稳定；未确认无界泄漏。
- `test:pwa:release` 12/12；预取每批 4、预算 6000ms、缓存过滤代码核对通过。
- 私有页离线导航返回 503「连接暂时中断」，是 `sw.js` 身份门禁 fail-closed；恢复联网 reload 回首页 PASS；未为通过测试关闭保护。离线启动登记 FAIL。

**05 功能与阻断**
- `test:worldbook:contracts` 80/80、`test:group:governance` 103/103、`chat-regression-contract` 139/139、`storage/diagnostic/forum` 44/44、`test:r91:chat-ui` 30/30。
- 世界书浏览器 6 项中 5 项通过，`pwa-shell-upgrade.r40` 硬编码旧 v317 缓存；朋友圈浏览器测试仍卡在设置预览导出下载，测试夹具与当前设置页不一致，均登记 NOT VERIFIED。
- GEN、公网 HTTPS、全新 WebAPK、平板真机仍 BLOCKED/NOT VERIFIED；工程完成度 87/100，最终 NOT PASSED。

**06 产物**
- 报告 `docs/engineering/STAGE10-TABLET-STAGE10B.md`；证据 `.build-tmp/tablet-audit/`、`.build-tmp/tablet-interaction/`、`.build-tmp/memory-cycles/`、`.build-tmp/perf-snapshot/`。
### 2026-12-15 · 只读离线壳与平板 ADB 复核

- 所有者确认“只读离线壳”方案；只改 `sw.js` 断网兜底分支：受保护页面仍先走 Worker 身份门禁，网络失败返回通用只读壳，不回放私有 HTML，不读取聊天/账号/媒体/CacheStorage 私有响应。
- 壳保留 503 与 `no-store`，增加 `X-Mao-Offline-Shell: read-only`、`X-Mao-Offline-Mode: no-private-data`；390×844 与 768×1024 截图均无横向溢出。
- `test:pwa:release` 12/12、`test:pwa:navigation` 46/46、`p0-02-page-load-perf.browser.mjs` 全 PASS；恢复联网后原聊天页 200。
- 代码提交 `ad3409745313dcc285a809d2b4302435c23cc801`，Release `b05b85aa34f6906d2185d8b7`；未 push/merge/deploy。
- 平板已被 Windows 识别为 `MI PAD 4`（Xiaomi，USB `VID_2717&PID_FF40\4C68E8D`，BusReported `SDA660-QRD _SN:B7BAD290`，Class=WPD），但只有 MTP，`adb devices -l` 仍为空，USB 调试未开启或未授权；真机项继续 BLOCKED。
- 评分按上轮 87 为基线，只读壳从 FAIL 到 PASS 加 4，当前 91/100；真实平板仍 0/10，最终 NOT PASSED。

### 2026-12-15 · 平板真机接入、DNS 污染与 Chrome 61 复核

- 平板 ADB 已接入：`4c68e8d`，Xiaomi MI PAD 4（`clover`），Android 8.1.0 / SDK 27；物理 1200×1920、density 320、DPR 2、原生 CSS 600×960。
- 浏览器为 `com.android.browser` 10.4.8，页面内核 Chrome 61.0.3163.128；系统 WebView 71.0.3578.99；无 Chrome、无 Play Store、无 Firefox。
- 真实设备完成 5 组视口 × 9 路由 = 45 项布局审计：45/45 无横向溢出；600 全宽，960 横屏 100/760，768/834/1024 为 4/37/132 + 760 列居中。960/768/834/1024 为真机 CDP 视口，不是电脑模拟；物理旋转未验证。
- 修复：`639ab116b` 为 `mobile-fit.css` 增加 `100vh` 回退；`7f75a0a2c` 增加 `margin-left/right:auto` 回退，修复 Chrome 61 不识别 `margin-inline` 导致的左贴边。最终 Release `f5a74229f1bde2732b505d3a`，构建回执 git `7f75a0a2c2be2cd0726a668b7c34de4928df4e93`。
- 平板 Chrome 61 仍产生 235 条页面异常：可选链 `?.`、`phone_api_monitor.js:12` 的可选 catch、`replaceChildren`、`isGroupChat is not defined`；聊天详情只剩外壳和输入栏，功能 FAIL。
- 软键盘实测：输入框聚焦后 `mInputShown=true`，键盘覆盖输入栏，输入栏不可见；键盘场景 FAIL。
- 网络：`http_proxy`/`global_http_proxy_host`/`port` 均为 null，无 VPN，未设置 7890；临时 `adb reverse tcp:4181` 与 `adb forward tcp:9333` 已清理。平板 DNS `45.14.70.55` 将 QA 解析到 `134.122.183.178`，证书已吊销并 302 到广告域名；用 `--resolve 104.21.2.243` 返回正常 `/account/index.html`，确认是 DNS 污染而非 QA 服务器问题。
- 只读离线壳、PWA 预取/缓存过滤仍通过桌面浏览器测试；平板无 Chrome/WebAPK 宿主，standalone、桌面猫咪、启动画面均 BLOCKED。Manifest/favicon/Apple Touch 均为 `mao-cat`，未重新生图、未改猫咪、未覆盖原件。
- 报告 `docs/engineering/STAGE10-TABLET-STAGE10B.md` 已更新为真机复核版；评分 89/100，低于 95，最终 NOT PASSED；未 push/merge/deploy，未改 Worker/V19/用户数据。

### 2026-12-15 · 猫咪正式图标纠正（512 审批未过后返工）

- 所有者明确 512 审批不通过；本轮只处理正式图标，未重新生图、未改猫咪、未继续修兔子。原件 `C:\Users\32770\Downloads\抱星而眠的猫咪图标.png`，1254×1254，1,360,301 字节，SHA256 `605CB980...8FD0`。
- 线上 QA 仍引用兔子的原因已定位：`preview.mao520.com` 当前 `manifest.json` 主图标为 `mao-bunny-192/512`，`qa-build-receipt.json` 的 sourceCommit 是 `8fb209532...`，`index.html` release 是 `e907b2a98...`，构建时间 `2026-12-11T11:12:18.128Z`；线上仍是 12 月 11 日旧版本，不是本地猫咪源码。
- 以原件重新裁切：普通 192/512 取 1120×1120、起点 `(67,95)`；maskable 512 取 1057×1057、起点 `(99,127)`；全部 24bpp、alpha 255、透明像素 0。正式 SHA：192 `7A7978A6...A6ED`、512 `4D477A65...5B70`、maskable `580D686E...6F92`。
- 修改 `manifest.json`（maskable 改指 `./assets/mao-cat-maskable-512.png`）、`sw.js`（预缓存加 maskable）、`tests/chat-regression-contract.test.mjs`（断言三档猫咪和 SW maskable）；`index.html` favicon/Apple Touch 构建后 hash 与正式 192 一致。兔子正式引用为 0。
- 候选分支 `fix/mao-cat-official-icons-20261215`，代码提交 `472542e8c29a549dc289f833da23c8c7b5c56cb0`；Release `28c8aa5f689facf5b0405efd`，构建回执 git `472542e8c...`。已 push 候选分支，未创建 PR、未合并、未部署。
- 测试：`chat-regression-contract` 139/139、`test:pwa:release` 12/12、`test:icons:presets` 5/5；所有正式图标 HTTP 200、`image/png`；浏览器像素差 192=1.408、512=0.479、maskable=0.478，确认来自猫咪原件。
- 平板真机：MI PAD 4 / Android 8.1 / MIUI Browser 10.4.8；临时 `adb reverse tcp:4183` 加载 `28c8aa5f...`，真机截图显示 192/512/maskable 猫咪，地址栏 favicon 也是猫。MIUI Browser 无“添加到桌面”，桌面“添加工具”无网页快捷方式，平板无 Chrome/Play Store/WebAPK；Android 桌面猫咪和启动画面仍 BLOCKED，未用模拟冒充。
- 证据：`.build-tmp/icon-rebuild/visual-proof-v2.png`、`audit-v2.json`、`tablet-icon-proof.png`、`tablet-icon-proof-lower.png`、`tablet-tabbar-crop.png`；报告 `docs/engineering/STAGE10-CAT-ICON-CORRECTION.md`。图标专项 9/10，整体 NOT PASSED；临时 4183 端口转发与本地服务已清理。

### 2026-12-16 · 云端收尾施工与最终闭环核查

- 总控 #10 最新评论仍为 `2026-12-15T10:38:51Z` / `7732003837`；集成基线 `integration/mao-inc16` = `6bcb4887`，候选分支已包含该基线。
- 云端分支 `fix/mao-chrome61-stage10-20261215` 从图标分支 `9aa82d6b` 继续，代码提交 `292a6930`：新增 `shared/js/compat/chrome61-compat.js`（ES5 兼容层）、`scripts/transpile-chrome61.mjs`（构建后转译），改 `vite.config.js`、`scripts/stamp-pwa-release.mjs`、`chat/chat/chat-detail.html`、`shared/js/phone/phone_api_monitor.js`、`shared/js/phone/storage/media-repository.js`、`sw.js`、`tests/pwa-navigation-cache.test.mjs`。
- Chrome 61 转译统计：`jsFiles=300`、`jsChanged=292`、`inlineScripts=130`、`inlineStyles=176`、`cssFiles=85`、`cssChanged=63`、`cssSelectorsExpanded=1283`、`cssDvhFallbacks=218`、`cssValueLowered=348`；仅 `games/games.html#inline-style-88` 解析跳过。此前 `$&` 替换 bug 已改函数替换，`dist` 全量扫描无 NUL。
- PWA：安装阶段 `resources` 预取改为每批最多 4 个；`AbortController` 缺失时 `boundedReleasePrefetch` / `fetchProtectedNavigation` 降级不 abort，保留 6s/25s 预算；`signal &&` 保护。媒体 `putBlob` 增加 8MB 图片 / 20MB 音频上限，写库前拒绝，不删除已有资源。
- 本地构建 Release `d65bd25286d572c22a519d64`（构建回执 git `292a6930c1c66ea830c024d90693bab0797f4e6d`）。测试：`chat-regression-contract` 139/139、`test:pwa:release` 12/12、`test:icons:presets` 5/5、`test:r91:chat-ui` 30/30；77 条跨视口路由全部 200、横向溢出 0、JS `pageerror` 0。
- V19 聊天实测：列表 `archive-v19-root`；私聊 `archive-v19-private` 显示消息；群聊 `archive-v19-group` 显示两名成员消息；长按菜单 240px、10 项，撤回与删除独立；对话设置 7 分组 + MANAGE、43 行；发送消息真实落库，AI 回复因本地无 API Key 返回 `missing-api-key`，未伪造回复。
- 设置 01–09 逐页渲染；01/02/03/05/06/07/08/09 真实保存键已实测，04 云端需真实账号为 BLOCKED，10–13 未逐页保存。实际为 13 分类，01–09 对应所有者口径九分类，保留 10–13 以免删减已签收功能。
- 图标：正式 192/512/maskable 均为猫，源码与 `dist` 无 `mao-bunny` 引用；线上 QA 仍为 `e907b2a9` / `8fb20953` / 2026-12-11 兔子版本，原因是未部署，不是源码未改。Android 桌面/启动画面仍 BLOCKED；公网 HTTPS、GEN、全新 WebAPK 均 NOT VERIFIED。
- 当前 Release 未能上平板真机（本地 Windows 环境离线）；768/834/1024 与 375/390/430 均为 Playwright 模拟，不能冒充真机。平板 DNS 污染仍 BLOCKED，未设置代理/VPN/硬编码 IP。
- 报告 `docs/engineering/STAGE10-FINAL-CLOSURE-20261216.md`；评分 78/100，低于 95，最终 NOT PASSED。未合并 main、未部署生产、未修改 Worker、未覆盖 QA。

### 2026-12-16 · 最终候选补充修复与同环境性能基线

- 追加 `6c17571f`：`sw.js` 在 Chrome 61 无 `AbortController` 时仍保留 `controller.signal` 形式并降级为无 abort 占位；清除 `settings/settings.html` 重复 DOCTYPE；跨模块契约改认 V19 集成页 `data-integrated-page="07"` 与 `PREVIEW_KEY='chat_rp_protocol_'`。
- 追加 `7441dcf1`：`PhoneStream.complete` 承接非流式 `stream:false` 请求，`chat-service.sendTurn` 不再直接 `fetch`，恢复“聊天门面统一经 PhoneStream”的源码边界；浏览器契约改用 `#chat-input` 回车发送，PWA 壳测试动态识别带 Release 后缀的缓存名并 `ignoreSearch` 匹配。
- 最终 Release `1fe61bbb031b5c183ad37ad0`，构建回执 git `7441dcf1ac59d7d5359833f939ecd6ebc2655658`。
- 同环境性能基线 Release `899466c8406731e3ba93d1f9`（旧版 `7f75a0a2`）。最终：390 聊天详情 Load 883→713ms、heap 8.5→6.9MB；600 聊天详情 Load 887→760ms、heap 8.7→6.4MB、long task 344→259ms；390 八次切页 heap 13.7→11.2MB。390 首页/聊天详情 long task 仍比旧版多 1 个、总时长高 20–50ms，未宣称全面性能提升。
- 最终回归：V19 核心 331/331、扩展 608/608、PWA 12/12、图标 5/5、聊天 UI 30/30；世界书契约 80/80、群聊治理 103/103、论坛 10+22、设置正则 9/9；浏览器世界书 6/6、群聊 UI 16/16、群聊上下文 16/16、社交 17/17、原子 32/32、气泡 41/41、隔离 9/9、导航 1/1、通话 1/1；77 条跨视口路由 200/0 溢出/0 pageerror。
- 报告更新为 87/100，仍低于 95，最终 NOT PASSED。未合并 main、未部署生产、未修改 Worker、未覆盖 QA；平板最终 Release 真机复测、Android 桌面/启动画面、设置 04、聊天全功能仍 NOT VERIFIED / BLOCKED。

### 2026-12-16 · Stage 11 整机适配与核心功能补齐（候选，未签收）

- 分支 `fix/mao-stage11-20261216`，基线 `dfc1ad171df4c3cfa1a3924bda643c046ec7432f`，PR https://github.com/Bella0960/q7v2k9n4x6r8/pull/652 （Draft，未合并）。提交：`0faa05a2`（手机/平板适配：`shared/css/mobile-fit.css`、`settings/settings.html`、`diary/diary.html`、`chat/date/date.html`）、`c54727bc`（Chrome 61 兼容锁、群自动接话基线分、一起听歌聊天送达、`tests/stage11-group-auto-followup.test.mjs`）、`7bd2e21a`（群聊 DND 整行点击、全局设置 10/12/13 返回与 13 API 日志跳转、08 `submit` flush）。
- 最终本地构建 Release `307c98393f9f88b8e1ed0482`。测试：新单测 2/2；Chrome 61 锁 8/8；聊天设置 27/27；私聊 25/25；群聊 32/32；红包转账 12/12；一起听歌 10/10；全局设置 01–13 57/57；全视口 10 组 610/610。
- 性能同环境对比（基线 `dfc1ad17` 构建 4191 vs 候选 4190）：600 聊天详情 Load 988→875ms、长任务 5 次/372ms→2 次/288ms；600 列表 308→277ms、长任务消除；600 首页 7 次复测 655→645ms；390 首页 644→670ms、长任务 2 次 254→233ms，首屏仍有约 326ms 长任务；390 详情 904→874ms、长任务 3 次/163ms→2 次/203ms；390 连续 8 次切页 DOM 122、Heap 中位数 7.8MB 两边一致；落雪前台 2s 主线程 417ms、切后台 2s 18ms；加号面板开关 20 次 window/document 监听 60/19 不变、DOM 首开后 554 不再增长。未宣称全面性能提升。
- 真机阻断：Windows 两个环境切换均 `DEVICE_OFFLINE`，MI PAD 4 真机全部 NOT VERIFIED；真实 AI Key、云账号、语音凭据缺失项 NOT VERIFIED / BLOCKED。冲突扫描有 234 个开放 PR 文件重叠提示，仅 advisory。
- 报告 `docs/engineering/STAGE11-CANDIDATE-REPORT-20261216.md`，自评 89/100，低于 95，候选未签收；未合并 main、未部署 QA/生产、未修改 Worker 或用户数据结构。

### 2026-12-16 · Stage 11 手机优先 / 新版接管 / 旧内核兼容（候选，未签收）

- 新分支 `fix/mao-stage11-mobile-20261216`（从旧 v1 候选 `68efb6c89` 切出；基线仍为 `dfc1ad17`）。提交：`0ff1a3254`（浅色深色选择器泄漏、日记 V19 V4 底栏碰撞、设置 V9 shadow 头部避让/滚动/重复返回、赴约重复 CSS）、`4b9f94e05`（Chrome 61 构建期与运行时 `inset`/`gap`/`env()`/inline/PAGES CSS 回退；设置 shadow host 四边定位）、`9151248`（旧内核 `mao-no-backdrop` 与 V19 加号面板 `.98` 回退 + 单测）、`16953ce`（Stage 11 浏览器回归套件移植为仓库内 `tests/stage11/`、六尺寸手机审计、性能 smoke、Windows 无头通知权限测试环境支持）。本地原提交 `05a973683` 因 Windows GitHub 连接失败，已由云端重建 `9151248` 推送并同步。
- 构建 Release `40981455999b54be4f3125a4`；Chrome61 转译统计：`jsFiles=320`、`cssFiles=66`、`cssInsetFallbacks=389`、`cssGapFallbacks=3047`、`cssFlexGapFallbacks=2035`、`cssEnvFallbacks=504`、`cssInlineStyles=38`，仅 1 处既有 `games/games.html#inline-style-89` 解析跳过。
- 手机六尺寸 360/375/390/393/412/430 × 11 页 = 66/66 PASS（66 截图，0 布局问题；静态服务 API 404 已单列）；全视口套件 610/610 PASS。
- MI PAD 4 真机（Android 8.1 / MIUI Browser 10.4.8 / Chrome 61 内核，600×841 竖屏）旧内核布局已修复：首页网格 8 列间距恢复、设置 launchpad 全宽与设置 02 可滚动到底、联系人/列表/我的/朋友圈 tabs 与留白恢复、日记/记忆/赴约/最终 Release V19 聊天详情截图通过；`pad-chat-detail-plus-fixed.png` 为旧 `.94` 回退真机可读证据，最终 `.98` 真机点击复测未成功，标 NOT VERIFIED。
- 最终构建浏览器回归：私聊 25/25、群聊 32/32、红包转账 12/12、听歌 10/10、Chrome61 锁 8/8、聊天设置 27/27、全局设置 01–13 57/57（Windows 无头用 `STAGE11_MOCK_NOTIFY_GRANT=1` 模拟已授权，断言不变）、契约 131/131。真实 AI Key/云账号/语音/群音视频等 NOT VERIFIED/BLOCKED。
- 性能 smoke（390，3 次中位数）：首页 ready 231ms/load 236ms/1 次 78ms 长任务/Heap 1.32MB；列表 128/148ms/0 长任务；详情 333/366ms/1 次 87ms/Heap 2.75MB；120 条详情 340/361ms/1 次 87ms/3.01MB；8 次切页 DOM 636/138/551/174 稳定，强制 GC 后 Heap 1.22–2.44MB 稳定；旧 v1 报告历史性能数据保留。真机性能 NOT VERIFIED。
- 旧二级页缺签收原件（my-moments/edit-profile/shake/real-friends/npc-friends/files/mask、wallet/music 旧壳）仍可从新版入口到达且被既有测试锁定，BLOCKED 待所有者裁定；未猜稿、未删除、未放宽断言。
- 报告 `docs/engineering/STAGE11-MOBILE-CANDIDATE-REPORT-20261216.md`，交接 `docs/engineering/STAGE11-HANDOFF-20261216.md`，证据 `docs/engineering/stage11-mobile-evidence/`（含 `Stage11-mobile-evidence-20261216.zip`）。自评 90/100，低于 95 未签收；未合并 main、未部署 QA/生产、未改 Worker、未改已签收视觉母版/用户数据结构。

### 2026-12-16 · Stage 11 移动分支远程保存与交接（PR #653）

- Windows 本地因 `Recv failure: Connection was reset` 无法直接 push，已通过 `FileBatchUpload` 把测试/文档/证据压缩包传至云主机 `vm`，在 `/home/user/mao-work/stage11-mobile-remote` 还原并按相同内容提交推送：`c8645c4`（测试补充，tree `4996d1ab9e1ad575a0fb10e17884cf52ee2c422e` 与本地 `acd3fbe93` 一致）、`12ee127`（报告/交接/证据/日志，tree `aa2f70c201a68c4b40fbffa8cfa607acd5c64518` 与本地 `cb71c4181` 一致）。
- 新建移动分支 Draft PR：https://github.com/Bella0960/q7v2k9n4x6r8/pull/653 （base `fix/mao-chrome61-stage10-20261215`，未合并、未部署）；旧 v1 Draft PR #652 保持不动。
- GitHub 远端分支 `fix/mao-stage11-mobile-20261216` 已包含源码修复、`tests/stage11/` 测试、报告、交接、原件 SHA-256 记录、测试输出与完整证据 zip；不含 API Key、密码、真实聊天记录或隐私。
- 本提交仅补充 PR #653 与远程 HEAD 记录（文档同步提交），不改变任何产品代码、测试断言或已签收视觉母版。候选自评仍为 90/100，未达 95，未签收；真机缺口与缺原件旧二级页仍按报告标 NOT VERIFIED / BLOCKED。

### 2026-12-16 · Stage 12 存储删除复活与语音播放状态局部修复

- 独立施工分支 `fix/mao-stage12-device-stability-20261216`；云端从负责人指定基线 `fab513dd0ecbc1688b26ed32033b4158857e7925` 创建，Windows 工作树从产品 tree 等价的本地 Stage 11 文档提交 `cb71c4181c400cd9d40a19b82a8c76faf734f89d` 接入，未覆盖 PR #653。
- `shared/js/wallpaper-store.js`：增加按壁纸 key 的删除代次、当前会话删除屏障和持久删除墓碑；IDB 删除成功或浏览器无 IDB 主存储时才清理旧 localStorage，删除事务失败不写墓碑、不谎报成功；迟到的 legacy→IDB 迁移若遭遇删除会回清新写入副本；用户重新保存壁纸后清除墓碑。补充 IDB `versionchange` 主动释放连接和 blocked 错误码。
- `shared/js/phone/phone_storage.js`：仅补强 memory-summary 专用 IDB 连接的 `versionchange` 释放与 close 异常保护；既有聊天/记忆并发、损坏数据、配额、账号 scope 和写后校验逻辑已由现有测试覆盖，未重复造存储系统。
- `chat/chat/chat-detail.html`：修复模拟语音切换时上一条 `.voice-wave[data-playing]` 与 `i.on` 声波状态未复位、定时器句柄被覆盖的问题；自然播完和 `pagehide` 均清理当前动画状态。语音仍为既有“时长选择 + 文本模拟”方案，未接入真实录音。
- 新增 `tests/stage12/wallpaper-delete-tombstone.test.mjs` 4/4；Windows 联动回归 `chat-history-atomic`、`chat-selection-delete-atomic`、`storage-quota-reliability`、`chat-phone-storage-primary-guard` 与壁纸测试合计 99/99；`r91-chat-ui-contract` 30/30。
- 本批仅为 Node 级回归，未进行 Android 真机、MI PAD 4、软键盘、PWA 安装、弱网或真实 AI/云服务验收；这些项目继续 NOT VERIFIED/BLOCKED。未合并、未部署、未删除真实用户壁纸或聊天数据。

### 2026-12-16 · Stage 12 手机设置几何审计与存储/备份链路复核

- 新增 `tests/stage12/stage12-settings-audit.mjs`，按 `320×568、360×800、375×812、390×844、414×896、430×932` 六档视口逐页打开全局设置 01–13，记录 shadow host、滚动容器、`document.scrollWidth`、越界元素、页面异常和截图。
- 首轮 78 个页面均无文档级横向溢出；脚本报出的设置 09 元素经定位为横向容器中未激活的 `.subpage`（整体位于视口右侧），设置 03/04 的 2px 装饰节点只有不足 2px 可见交集，均非真实横向溢出。审计脚本随后改为只统计与可视区有实质交集的越界元素；320/390 复跑 26/26 无横向溢出。完整截图与 JSON 保存在本机 `D:\MAOMAO\cache\stage12-settings-audit-v1\`，脚本修正后的 smoke 证据在 `stage12-settings-audit-v2-smoke\`。
- 320×568 桌面探针：`.pages-container` 高 476px，首页滚动内容 `scrollHeight=543/clientHeight=460`，分页点位于 466–472px，Dock 位于 476–542px；未发现横向溢出或 Dock 覆盖 Dock 自身，但矮屏首屏需纵向滚动才能看全第三/四行。该尺寸不在负责人最新手机宽度主清单且涉及已签收桌面密度，本批未贸然改视觉母版，列为矮屏候选问题，待真机/所有者视觉确认。
- 沿用 4188 端口 Stage 11 `dist` 静态服务执行设置回归；本批未修改设置运行时代码或 CSS。`STAGE11_MOCK_NOTIFY_GRANT=1` 下 `stage11-global-settings-suite.mjs` 57/57 通过（首次未设置通知授权模拟时 04 推送开关按浏览器权限拒绝，属测试前置条件，不是产品回归）。
- 存储与备份补充 Node 回归：`backup-modules`、`media-backup`、`account-storage-isolation`、`chat-data-isolation` 合计 75/75；`theme-store-expansion`、`media-backup` 与 Stage12 壁纸墓碑测试合计 20/20。既有测试覆盖账号 scope、跨账号切换、备份模块边界、媒体 Blob、空数组不覆盖、恢复失败回滚和壁纸迁移；未发现需要在本批扩大重写的新缺口。
- 上述仍为桌面 Chromium/Node 与静态构建证据，不代表 Android 真机、MI PAD 4、软键盘、PWA、弱网、真实 AI/云账号或音视频通过。

### 2026-12-16 · MI PAD 4 连接复核与软键盘疑点

- ADB 实测设备仍在线：`4c68e8d device product:clover model:MI_PAD_4`；`adb reverse tcp:4188 tcp:4188` 仍存在，设备浏览器停留在 `http://127.0.0.1:4188/chat/chat/chat-detail.html?id=stage11Role`。
- 真机截图 `stage12-device-evidence/mi-pad4/`：点击输入框后软键盘弹出，截图中输入条视觉位置异常/贴近键盘上沿，不能作为键盘适配通过证据。通过 MIUI WebView CDP 读取时存在多个历史聊天标签，当前截图标签与首个可调试 target 的视口/坐标未能稳定对应；CDP 读到的 target 为 600×552、`#chat-input` 位于 491–530px，但不能据此排除当前可见标签的键盘遮挡。
- 本批未在未重新构建、未清理重复标签、未完成单标签复现前盲改键盘 CSS。该问题登记为 Stage12 下一轮最高优先级真机复验项；证据仅证明“旧 Stage11 `dist` 在 MI PAD 4 软键盘场景存在待复核疑点”，不证明 Stage12 存储/语音补丁已在真机生效。

### 2026-12-16 · Stage 12 云端同步与远程交接闭环

- Windows 提交 `65d8c92d`、`673cceee`、`b608a619` 已通过 `git format-patch -o` 原始补丁和 zip 桥接同步到云端；云端基于 `fab513d` 的 Stage12 分支提交为 `818123da`、`fd972766`、`f4c5cb5e`，并推送 `origin/fix/mao-stage12-device-stability-20261216`。
- 云端复跑 `tests/stage12/wallpaper-delete-tombstone.test.mjs` 4/4，以及 `backup-modules`、`media-backup`、`account-storage-isolation`、`chat-data-isolation` 合计 75/75。`f980072e..f4c5cb5e` 仅新增/同步测试、文档和证据，未改变 `shared/`、`chat/` 产品运行时代码。
- 完整报告 `docs/engineering/STAGE12-DEVICE-STABILITY-REPORT-20261216.md` 与接手说明 `docs/engineering/STAGE12-HANDOFF-20261216.md` 已入库；Draft PR [#654](https://github.com/Bella0960/q7v2k9n4x6r8/pull/654) 指向 `fix/mao-stage12-device-stability-20261216`，base 为 `fix/mao-stage11-mobile-20261216`。自评仍为约 91/100，低于 95 签收线。MI PAD 4 键盘、Android 真机手机验收、PWA、弱网、真实 AI/云服务和完整视觉接管继续标记 NOT VERIFIED/BLOCKED。

## 2026-12-16 STAGE13-DRAWER-01 · Codex 单线接管

基线 #654 59f3dc17f778d651917ef0d9939301c1276d6892，独立分支 codex/mao-stage12-routing-20261216。总控 Bella0960/web-runtime-lab#10。只读 QA 回执 8fb20953235d8cf71c881554f2a7677ed8f721df。未接触 Windows 工作树。核对远端日间候选，抽屉运行文件与基线一致。

- shared/js/r91-chat-ui.js 修复 360px 右拖 30px 误入详情，短左拖尾随点击关闭抽屉。置顶、未读、群及单聊免打扰和隐藏列表读回后才提示成功。多键写失败仅尽力回退本次修改，跨标签不保证原子性。按本次列表装饰缓存群资料和隐藏集合。未改视觉、路由、消息、键名、权限或历史。
- 自审一核对卡片点击、通知免打扰、群资料、已读指针和原有 R91 合同。自审二用 npm run build 产物及 CHROMIUM_PATH=/usr/bin/chromium node tests/stage13/chat-drawer.browser.mjs，360/375/390/393/412/430/1024 桌面 Chromium 模拟通过，含四按钮命中、置顶刷新、四种写失败、群免打扰恢复和点击进入详情。无外网请求。Node 单独运行 tests 下 r91-chat-ui-contract、account-storage-isolation、chat-data-isolation、chrome61-css-compat、pwa-navigation-cache、pwa-release-stamp、chat-retry-transaction、chat-single-send-admission、chat-primary-send-lock、group-persona-memory-audit、memory-domain-boundary、memory-result-contract 的 .test.mjs，均通过。
- 回退本任务提交即可，无迁移。待核 V19-R21.html 和设置、赴约、日记、小说工坊、记忆空间签收原件（云端未找到 Windows APPROVED 包）。下一步核实 SEND、跨页面路由和业务实测。无 ADB/USB，键盘、真机、PWA 安装升级、真实服务未验，未部署，未签收。

CI 兼容复审（#655 和 #656 同一测试补丁，集成时仅保留一份）。三项浏览器套件仍点隐藏的 send-icon-btn。改验可见 SEND 提交与 [GEN|SEND] 文案，仍检查旧主题、重复按钮及群邀请。迟到响应按拦截请求后再失效账号、随后释放响应的顺序验证，同时检查 assistant/received 和原用户消息。#656 工作树系统 Chromium 运行 tests/chat-account-switch.browser.mjs 14/14、tests/group-chat-invite-e2e.test.mjs 3/3、tests/wechat-theme-browser.mjs 15 个页面宽度组合通过。均为合成数据，#655 独立结果以 CI 为准。

二次 CI 复审（#655/#656 同一修补，仅取一次）。Chat Foundation 报首页系统深色活动标签对比度 1.16。appearance-runtime 将模式设在 html，shared/css/r91-chat-ui.css 两处配色变量却要求 body 存在该属性。调整到 html 读取，shared/js/nav.js 活动标签及操作文字使用现有 html.dark。未改色值和排版。实测前景 #eee、背景 #171717。tests/r91-v11-product.browser.mjs 原日夜四宽度流程与新增系统/手动模式相反时对比度检查通过，维持 4.5 门槛。通讯录、动态、个人页本次未读到颜色模式属性，仍需核实其产品接入。小说工坊作者资料拒写恢复、刷新回归通过。仍未真机验收。

## 2026-12-16 STAGE13-IME-01 · 单聊及群聊候选词确认

独立分支 codex/mao-stage13-ime-20261216 从 #654 59f3dc17f778d651917ef0d9939301c1276d6892 建立，与 #655 仅本日志追加处重叠，集成须保留两条。总控 Bella0960/web-runtime-lab#10。#655 已远存 b5d656c29040ef8b1629cd65cc5cd5a533e4a0b0。

- chat/chat/chat-detail.html 仅在输入法组合期或键码 229 时让键盘处理事件。原先两种确认事件均被阻止，触发 sendMsg。自审一核对表单、Shift+Enter、SEND、GEN 及既有发送锁，无视觉或存储改动。自审二以 npm run build 产物运行 CHROMIUM_PATH=/usr/bin/chromium node tests/stage13/chat-ime.browser.mjs，六档模拟宽度 × 单聊群聊均通过，使用替身记录按钮调用，另用真实本地发送链路确认刷新后只显示一条消息。
- Node 直接运行 tests 下 chat-regression-contract、chat-primary-send-lock、chat-single-send-admission、r91-chat-ui-contract 的 .test.mjs 均通过。记忆 V5 群视图仍需 memory-legacy.html，见 visual-proof/记忆V5-接入回执.md，不清除此入口。Windows 签收包、真机输入法、键盘遮挡、真实服务未验。后续继续核验其余业务入口。无迁移，回退本提交即可。

CI 兼容复审（#655 和 #656 同一测试补丁，集成时仅保留一份）。三项浏览器套件仍点隐藏的 send-icon-btn。改验可见 SEND 提交与 [GEN|SEND] 文案，仍检查旧主题、重复按钮及群邀请。迟到响应按拦截请求后再失效账号、随后释放响应的顺序验证，同时检查 assistant/received 和原用户消息。#656 工作树系统 Chromium 运行 tests/chat-account-switch.browser.mjs 14/14、tests/group-chat-invite-e2e.test.mjs 3/3、tests/wechat-theme-browser.mjs 15 个页面宽度组合通过。均为合成数据，#655 独立结果以 CI 为准。

#656 同步 tutorial/tutorial.js 输入法与 SEND 说明，tests/tutorial-page-contract.test.mjs 19/19。离线 dist 合成业务回归（visual-proof 脚本仅替换本地浏览器路径和资源读取）memory-v5-fn 17/17、date-v5 7/7、diary-v4 8/8、settings-v9-integration 27/27。390px 2000 条合成长聊天首中尾渲染 12–17 行，未测真机耗时。

二次 CI 复审（#655/#656 同一修补，仅取一次）。Chat Foundation 报首页系统深色活动标签对比度 1.16。appearance-runtime 将模式设在 html，shared/css/r91-chat-ui.css 两处配色变量却要求 body 存在该属性。调整到 html 读取，shared/js/nav.js 活动标签及操作文字使用现有 html.dark。未改色值和排版。实测前景 #eee、背景 #171717。tests/r91-v11-product.browser.mjs 原日夜四宽度流程与新增系统/手动模式相反时对比度检查通过，维持 4.5 门槛。通讯录、动态、个人页本次未读到颜色模式属性，仍需核实其产品接入。小说工坊作者资料拒写恢复、刷新回归通过。仍未真机验收。

## 2026-12-16 STAGE13-SETTINGS-09 · 对话体验二级页

#654 59f3dc17f778d651917ef0d9939301c1276d6892 独立分支 codex/mao-stage13-settings-subpages-20261216，总控 Bella0960/web-runtime-lab#10。前两批 #655、#656 最新远端工作流分别 4/4、6/6 成功。

- 修复前 Chromium 合成触控 360px 下，连续打开音效、震动、长按，后两页 x=-25、y=-22/-31。滚动宿主的 transform 把固定子页带离视口。settings/settings.html 仅调整 09 外壳的定位和动画承载层，子页打开时让出 INDEX 的点击范围，返回时恢复。
- 自审一检查定位、滚动和返回层级，visual-proof/_verify-settings-v9-visual-freeze.mjs 对指定基线确认 13 个 PAGES 的 CSS、DOM、脚本逐字节一致。外壳 CSS 和 JS 有变动。自审二 npm run build 后 CHROMIUM_PATH=/usr/bin/chromium node visual-proof/_verify-settings-09-subpages.mjs 在 360/375/390/393/412/430 下三个子页对齐、正文宽度、BACK 返回及最终 INDEX 通过。node tests/chat-regression-contract.test.mjs 139/139。
- 未真机验收，未部署。无数据格式修改，回退对应增量即可。后续核对真实键盘与设置横竖屏切换。

## 2026-12-16 R34 首页六尺寸适配与真实数据接线

- 基线分支 `integration/mao-cumulative-20261216`，基线 HEAD `0248928a0405e4eab7840ffda7f95bb9ee659035`（默认灰头像修复完整保留）；阶段提交 `3222b8a64951494bceabfb93f62817f6c370507f`，已推送 `origin/integration/mao-cumulative-20261216`，远端 SHA 已核对一致。未建 PR、未合并 main、未部署 QA/生产、未修改 Worker。
- 修改文件（12）：`chat/v21/home.html`、`chat/v21/r21.html`、`shared/js/chat-v21-bridge.js`、`shared/js/chat-notifier.js`、`shared/js/nav.js`、`sw.js`、`chat/chat/chat.html`、`chat/chat/chat-detail.html`、`chat/contacts/contacts.html`、`chat/moments/moments.html`、`chat/moments/my-moments.html`、`profile/profile.html`。
- R34 首页适配：`.conversation .name` 增加 min-width:0 / ellipsis，时间与 PIN 标记禁止收缩；`@media(max-width:430px)` 取消 430px 以外灰底和手机壳留白，`html,body/.phone` 全宽使用 `--paper`；抽屉/遮罩/歌词层增加 `user-select:none`（输入框可选中），避免长按或拖拽出现蓝色文字选中。未重做整页，未改变头像尺寸、间距及已签收布局。
- R34 数据接线：搜索改为 `MaoV21Chat.search()` 的真实联系人、群聊和聊天记录结果，点击通过 `openChat()` 进入正确 R21 会话，空结果显示明确空态；抽屉昵称保存写回 `myProfile` 且不覆盖 data/http/blob 自定义头像；内置 `snow/forest/ridge` 与自定义封面持久写 `chat_list_cover_v1`；抽屉最新朋友圈卡片读取 `PhoneStorage.getMoments()` / `moments`，无数据时显示可点击空态；搜索及抽屉状态刷新后恢复。
- 素材与入口隔离：`home.html`、`r21.html` 的远程 Unsplash 背景替换为本地已授权素材 `chat/assets/r21-snow.jpg`、`r21-forest.jpg`、`r21-ridge.jpg`；旧 `chat/chat/chat.html`、`chat-detail.html`、`chat/contacts/contacts.html`、`chat/moments/moments.html`、`chat/moments/my-moments.html`、`profile/profile.html` 在文档头重定向到对应 v21 入口并保留 query/hash；`nav.js`、`chat-notifier.js` 改到 v21；`sw.js` 应用外壳改列 v21 资源并将 `CACHE_NAME` 升至 `phone-app-pwa-v321`，不删除用户数据。
- 验证：`npm run build` 通过（含 postbuild 3/3）；`verify-r34-round.cjs` 23/23 通过（`ok:true`，`pageErrors=[]`、`consoleErrors=[]`），覆盖长名截断、真实朋友圈卡片、本地背景、昵称与自定义头像保存刷新、封面刷新恢复、真实联系人/消息搜索进入会话、空结果退出及旧入口重定向；`audit-r34-mobile.cjs` 在 360/375/390/393/412/430px 六档全部 `ok:true`，无横向溢出、页面全宽、最后一条会话不被音乐条遮挡、搜索浮层居中偏差 0、抽屉正常打开/在屏内/关闭，页面与 console error 均为 0；截图位于 `D:\MAOMAO\cache\integration-20261216\r34-mobile-audit\after-final\`，最终构建日志 `build-r34-after5.log`。`tests/character-pwa-cache-consistency.test.mjs` 2/2 通过。以上为桌面 Chromium 模拟，不等于真机验收。
- 桌面 Chromium 390×844 性能/内存采样（`audit-r34-perf.cjs`，32 条会话，首页→开关抽屉→搜索→进入 R21→返回，重复 5 轮后强制 GC）：首页可交互约 294ms；JS Heap 1.69MB→1.77MB（+0.08MB），DOM 节点 1178→1177（-1），事件监听器 396→395（-1），Documents 保持 1；`pageErrors`、`consoleErrors`、`networkErrors` 均为 0，`ok:true`；结果见 `D:\MAOMAO\cache\integration-20261216\r34-perf\result.json`。真机性能与内存仍未验收。
- 局域网测试准备：`serve-r34-delivery.cjs` 改为可配置 `HOST`，默认监听 `0.0.0.0:4410` 并已重启；当前 WLAN IP `192.168.0.103`，电脑本机访问 `http://192.168.0.103:4410/chat/v21/home.html` 返回 HTTP 200。Windows WLAN 网络类别为 `Public`，当前无启用的 4410 入站防火墙规则；尝试创建仅限 `LocalSubnet` 的入站规则被系统拒绝（拒绝访问），因此手机同网实际打开仍 **NOT VERIFIED**，未将服务暴露到公网。需管理员权限添加限定本地子网的 4410 入站规则（或将当前可信网络切换为 Private 后放行）再进行手机访问与缓存核验。
- 尚未完成 / NOT VERIFIED：Android 手机及 MI PAD 4 真机尺寸、键盘遮挡、横竖屏、安全区、触摸手势及真机内存/监听器增长实测；PWA 真机缓存切换；转发、多选批量、失败重试、红包/转账正式交易链路、媒体持久化、完整单聊/群聊设置与群治理、添加朋友/好友申请、角色资料完整编辑及独立应用双向同步仍为既有缺口。本轮未重复开发既有聊天引擎。

## 2026-12-16 R34 头像与名称垂直对齐修复 + MI PAD 真机访问 + QA 候选材料

- 基线 `54c3cd23467750ca24d13b990ea25166b62787f8`；本轮代码提交 `e8212c04728aa291b4289836eaca413c25320cc6`（已推送，远端 SHA 核对一致）。仅修改 `chat/v21/home.html`（+3 行），未改任何业务脚本、数据结构、账号隔离或用户数据。
- 修复前审计：六档视口首行 `nameCenter=271.2`、`avatarCenter=289.0`，中心差 17.8px；名称行位于头像照片上方偏左，未与头像照片中心对齐。修复后：`#p-home .conversation` 顶部对齐、`.data` 顶部内边距 17.5px；六档视口首行 `nameCenter=avatarCenter=288.0`（`alignDelta=0`），头像尺寸 34px 与位置不变，行高 76px→92.1px，页面宽度等于视口、`scrollWidth==innerWidth`、最后一条会话不被音乐条遮挡、`pageErrors=0`、`consoleErrors=0`。审计脚本与结果在 `D:\MAOMAO\cache\integration-20261216` 与 `docs/engineering/r34-qa-candidate-20261216/align-audit-result.json`；该验证在桌面 Chromium 执行，不是真机验收。
- 构建：`npm run build` 通过（含 postbuild 3/3），构建回执输出候选 SHA `e8212c04728aa291b4289836eaca413c25320cc6`。
- MI PAD 4 真机访问：ADB 设备 `4c68e8d`（`MI_PAD_4` / `clover`）在线，既有 `adb reverse tcp:4410 tcp:4410`；解锁后在设备浏览器打开 `http://127.0.0.1:4410/chat/v21/home.html`，截图确认 R34 页面实际渲染（无白屏/崩溃），因真机浏览器为全新数据环境，对话列表为空，未向真机写入合成聊天数据。该截图对应修复前 `54c3cd23`；PC 客户端随后离线，修复后真机复测 **NOT VERIFIED**。真机直接访问局域网 IP 仍被 Windows 防火墙阻断（WLAN 为 Public，`New-NetFirewallRule` 返回拒绝访问）；未修改系统代理、网络类别或防火墙，未暴露公网。
- QA 候选材料：新增 `docs/engineering/r34-qa-candidate-20261216/README.md`、`qa-release-request.json`（`operation:release`、`candidate:e8212c04...`、`confirmation:qa-only`，仅准备未提交）与 `align-audit-result.json`。`preview.mao520.com` 未提交请求、未部署；仅在负责人明确授权后由固定 QA 入口执行 QA-only，不部署生产、不修改 Worker、不合并 main。
- 注意：Windows 本地工作区此前停留在 `54c3cd23`（干净），该新增提交在云主机工作树基于同一远端分支提交并推送；Windows 恢复在线后需先 `git pull --ff-only` 同步到最新远端 HEAD，再刷新 4410 体验构建。未完成/未验证项：Android 手机真机 6 尺寸、修复后 MI PAD 4 真机复测、键盘/横竖屏/安全区、PWA 真机缓存及既有业务缺口，均不得计为 PASS。

## SETTINGS-R3-01 · 2026-12-17 · F4 · 未签收

接续 38afa6d0，原稿 system-terminal-settings-v9-function-repair-r3.html SHA256 74711e90deda260d9f445598fd9f4f33c4fb3d8b0c7040c3ce8bd81f80d6d731。01 的 PAGES 正文、样式、脚本与归档一致。旧测试改 DOM，实际 bridge 会覆盖样例。旧 4410 静态进程保留上次 release 导致脚本 409，重启后 200。每次重建后须刷新此进程并核对脚本响应。

仅 127.0.0.1:4410 默认标记演示，点击顶部切换 ?r3=live。其他端口默认正常，回环可显式 ?r3=fixture。原稿脚本仅内存演示，跳过账户读写。真实当前会话使用 lastUsedAt/createdAt。无评分、物理设备与会话映射、换绑接口。无存储变更，回退本补丁并刷新本地服务即可。
npm run build 通过（3/3）。node tests/settings-r3-source.browser.mjs 10 宽度 × 浏览器及模拟 standalone 通过，随后只调整回环入口选择。node tests/settings-r3-account.browser.mjs 5 组通过（模拟）。node tests/settings-r3-local-entry.browser.mjs 直接访问 4410 无拦截 10 档通过。390 默认与显式演示截图 SHA 相同。证据 D:/MAOMAO/r3-proof-01-1218。4410 live 静态站无 API，4411 本地模拟 401。真实登录、真机键盘和安全区、安装态 PWA、性能 NOT VERIFIED。npm run eng:conflicts 两次超时，未确认无冲突。后续恢复扫描、审查与所有者验收，暂停 02–13，不发 QA。

## SETTINGS-R3-02-13 · F4 · 续接 1302535cdf5c237e0572831c022cf6bf2ed6489d

所有者确认 01 本轮视觉验收，冻结该行为。没有提供满意度或 QA 回执。未合并、未部署。D:/MAOMAO/r3-proof-02-13 保留续接补丁和本机证据。
- 02 方案选择、参数回填、模型列表接当前接口。03 复用 MiniMax 客户端和按角色音色键。未使用真实密钥。
- 04 保留云端和通知权限桥。05 修复实际会话的全局壁纸读取。06 增删失败与重试通过。07 复用 chat_rp_protocol_，未改世界书授权。
- 08 MCP 配置和 HTTPS 校验保留。09 实际路由通过 ChatPrefs 和 ChatService 读取角色语言、流式、历史条数与反馈，不改签收 HTML/CSS。10 透明视频选项保留。
- 11 本地图片写入 IndexedDB 并回读后保存引用，保留旧图片格式。12 备份反馈使用 toastBox，更新两组失效的旧 DOM 选择器。13 保留扫描和 API 日志入口，运行摘要可导出。
- 索引长按或 Shift+Enter 打开原稿选择层。20 个外层条目重复功能转到已有编辑器，14 个页内面板逐项开关。角色深度、角色图片、通话音频路由、聊天美化仍仅预览。未新增存储格式，撤回代码后保留原数据与媒体引用。
- 已有 integration 27、stage2 12、consumers 7、媒体及分类单测 23 通过。npm run build 通过。node tests/settings-r3-pages.browser.mjs 240 项（十档宽度、浏览器及模拟 standalone）。node tests/settings-r3-wiring.browser.mjs 分项通过 sections/02/03/07/chat 与修复后的 11。node tests/settings-r3-rules.browser.mjs 通过。chat-service 与 chat-prefs-consumer-contract 11 项通过。backup-restore-midimport-rollback 15 项，backup-b0406-media-complete 21 项通过。
- 旧 stage3 曾有两项失败，原未登录断言改为 SIGNED OUT 和 NO ACCOUNT SESSION，实际壁纸由新测试覆盖。旧 stage4 使用退役 chat-input 超时，未宣称全套通过。真机安全区、安装态、外部服务、完整通话及设备权限 NOT VERIFIED。eng:conflicts 超时，复扫后再提 PR。未达到最终签收。

### SETTINGS-R3-02-13 反馈增量（续 520224bd3）
node tests/settings-r3-feedback.browser.mjs 验证模拟 MiniMax 音色请求和服务失败提示、角色级 SSE 覆盖、长按引用、震动偏好与收发音效调用。随后 POWER_ONLY=1 验证开关独立保存、试听发送提示。npm run build 通过，刷新本机 4410/4411 后带版本脚本均为 HTTP 200。保留云端及备份原有预览警告。
stage4 外观段单独执行 7 通过、3 失败（旧聊天列表选择器 NO_CARD、字体及深浅模式未验证）。未修改签收聊天 HTML/CSS。后续需核对当前聊天列表设计允许的外观范围，确认 04/08 线上授权和 10 来电门控。20 个外层选项检查了分组计数及模块备份入口，未逐一完成真机验收。未签收。

## SETTINGS-R3-BG · 02–13 背景专项 · 续接 896de8b6c
原稿 SHA256 74711e90deda260d9f445598fd9f4f33c4fb3d8b0c7040c3ce8bd81f80d6d731。旧宿主变换使 fixed 背景跟随内容滚动，html,body 未映射，05 深色选择器损坏。恢复 12 份原稿 CSS，挂载时映射宿主，动画与定位移至外层。未改 01、业务脚本、聊天、Worker、数据。回退本次提交即可。
npm run build 通过。node tests/settings-r3-background.browser.mjs（SRC 指向原稿，R3_OUT 可选）Chromium 320/360/375/390/393/411/412/430/600/1280 共 120 组通过，比较 390 原稿与接入页计算样式、滚动背景边界、深色选择器及溢出。node tests/settings-r3-wiring.browser.mjs 七项 PASS。4410 默认动画实测 03–07 滚到底背景均为 0–844，05–07 底部 PNG 与原稿一致。03/04 保留业务提示，04 原稿滚到底时 INDEX 与首行重叠，按原稿保留。证据 D:/MAOMAO/r3-proof-02-13/bg-*。未验证真机，未发布。

## SETTINGS-R3-FINAL · 02–13 · from 5443d3585
02/07 profile stale-edit guards and explicit depth sources, 05 list font and color consumption, 06 final regex, 10 gated call invitations and 11 sticker references wired through shared V21 adapters. No signed HTML, Worker or schema changes. 12/13 dedicated download handlers now bypass generic close. Revert patch for rollback.
npm run build passed. node --test tests/chat-protocol-worldbook-priority.test.mjs tests/settings-v9-consumer-contract.test.mjs 13 passed. tests/chat-call-experience.test.mjs 7 passed plus signature assertion updated for optional callback and failed case passed on rerun. tests/settings-r3-consumption.browser.mjs isolated Chromium synthetic profile/depth/reply/sticker checks, then ONLY=calls,appearance passed after list specificity fix (18.21px). Transport stubbed. tests/settings-r3-module.browser.mjs passed diagnostic redaction and actual chats download/restore with unrelated preferences and secret protected. Evidence D:/MAOMAO/r3-proof-02-13. Prior 120 layout cases carried forward.
NOT VERIFIED real cloud/MCP/MiniMax, hardware audio, Android/PWA, all module combinations. Role image, chat beauty and audio route subpages remain limited. No release. Next verify external services and physical device.

## SETTINGS-R3-HANDOFF-COMPLETE · 2026-12-17 · from da935691e
接续 Codex 交接基线 `da935691e7256c3d2ba0899ffe1bc439ae884144`。本轮代码提交 `4f0a53e3fc56d0804566e1580c546e8f0fab9cc4`（分支 `codex/mao-settings-r3-1218`，未合并 main、未改 Worker、未部署、未改已签收视觉）。完整验收见 `docs/engineering/R3-FINAL-ACCEPTANCE.md`。
- P0：`scripts/engineering-pr-conflicts.mjs` 改为 45s 超时、最多 3 次可重试错误重试、`per_page=50`；提交后复跑 241.4s 完成（advisory exit 2，241 个开放 PR，file-overlap 226 / shared-hotspot 8，未做 contentConflict 检查），不再超时。静态核对设置页 8 个脚本引用、7 个动态模块均存在；R3 内无旧设置页链接残留，外部其他页旧入口保留并记录。
- P1：新增 `settings/js/r3-subpages.js`，三个二级页由 preview-only 改为真实接线。角色生图复用 PhoneStorage/PhoneImageGeneration/MediaRepository 等写入角色外貌/画风/模型端点并生成图库；聊天美化读写 `beauty_chat_global_v1`（ChatBeauty 全局配置，V21 聊天气泡仍未消费，已如实记录）；通话声音保存 `call_audio_input`/`call_audio_output`/`call_volume`，不伪造硬件路由。`r3-sections.js`、`settings.html` 接入模块并移除预览占位。
- P3/P4：`haptics.js` 消费 09 页面 `hapticStrength` 与 `hapticTriggers`（含 buttons/send/longpress/menu 映射）；`chat-prefs.js` + `chat-v21-bridge.js` 消费 09 `longActions`（引用等动作开关）；`sound-system.js` 用 `call_volume` 缩放来电音效；`v19-call-receipt.js`/`call.html` 修正语音/视频通话记录类型；`backup.js` 普通模块备份不包含本地音乐音频字节（music/media/全量仍保留）。16 分类 localStorage 级独立导出/校验/恢复/回滚/音频边界测试通过。
- 验证：`npm run build` 通过（postbuild 3/3），回执 git=`4f0a53e3fc56d0804566e1580c546e8f0fab9cc4`、release=`fbd34827c5f919c38ead46ac`；新 `settings-r3-subpages.browser.mjs`（6 项）、`settings-r3-backup16.browser.mjs`（16 类+校验拒绝+回滚+音频边界）、`settings-r3-subpages-responsive.browser.mjs`（360/390/768 及 standalone 模拟、键盘高度模拟）；既有 consumption/feedback/wiring/module/local-entry 通过；4410 已重启为新 dist 快照并核对内容哈希。
- 未完成：P2 真实 AI Profiles/MiniMax/MCP 缺密钥账号与授权未联调；P3 真实媒体传输与硬件音频路由未接通（网页通话仍为模拟，不冒充真实通话）；P5 本轮无 Android 设备连接（ADB 列表为空），真机、真实软键盘、PWA 独立安装未验收；工程冲突扫描为 advisory 重叠，未做三方内容冲突检查；V21 聊天气泡尚未消费 ChatBeauty 气泡变量。最终如实评分 93/100，未达 95 签收线。

## MAO-MOBILE-INTEGRATION-1218
Novel standalone route only per owner. Base 48b190317, direct transfer of integration ZIP with ef483394d safeguards. Existing desktop and legacy routes unchanged. Formal author key, shared PhoneAPI and chapter-specific snapshots. Confirmation archives removed items inside the existing root. Backup adds absent IDs without replacing existing works, global profile or version history. node tests/novel-workshop-bridge.test.cjs and node tests/mobile-novel.browser.cjs passed including four tabs x eight widths, readback, profile, readers, rename, delete and recovery, legacy edits, return. Chromium only. No live AI, hardware or release. Rollback by reverting standalone route, retain data.
## MAO-LIFE-1218 preflight (D0)
See ../architecture/round4-life-core/11-integration-boundaries.md for baseline, 63 baseline checks and reproduced wallet key collision. Runtime stopped pending ownership and migration decisions. No QA request.
## MAO-V35-INVITE · partial
db78e947a V35 history renderer only. See ../architecture/round4-life-core/12-v35-invitation.md for tests and missing authoritative decision service. No QA request.
## MAO-1218-B1 (rollback f4468cd7dd0891da8366b4d0c2bead5cbcc62de0)
Scope inspect stories by injected account and role. Owner, feature and interaction suites passed (39). Updated bridge URL assertions. Old stories untouched and hidden. Server identity not verified. Next wallet.
## MAO-1218-B2 (rollback f2389bbbc884270bb57f59d979604c3274a6a3a2)
Separate explicit wallet role keys without legacy adoption. Wallet owner and commerce tests passed. 16 scopes reopened. Browser auth and restricted WebViews unverified. Next state.
## MAO-1218-B3 (rollback ad14aa978e44d55f0a5b3381468151fc89ee0284)
Project commerce transitions into LifeState and read fixed memories. 13 core and commerce checks passed. Empty fixed list now valid. No balance mutation or AI call. Live context unverified. Next auth.
## MAO-1218-B4 (rollback a7ff28164d04657e7f291782faec9c8bb5054aaf)
Require injected browser account for Life and wallet timelines. Auth and Life checks passed with explicit unit owners. No demo writes. Worker login and cloud ownership unverified. Next V35.
## MAO-1218-B5 (rollback 2326ae1730a70acce1dbebba15bc4a838742242e)
Match V35 cards against separate participant role IDs. Owner and history tests and Edge fragment tests passed. No authoritative couple transaction found. Dual delivery and decisions blocked pending service authorization. Next verify remote.
## MAO-1218 regression report and browser fixtures
See docs/architecture/round4-life-core/13-owner-life-v35.md. Build and three local Edge page suites passed. Rollback test changes to 6c0036cec. No live invitation authority or deployment.
## MAO-1218-B6 (rollback fb7d85fcee12c389568acb57a279b476155d9c9a)
Batch new order transitions and commit source links atomically. Core apps commerce tests passed using controlled requester. Real model unverified. Next context and browser wiring.
## MAO-1218-B7 (rollback 838166f7c51f8b06a93a9665b634fc41ccea17ba)
Connect permission gated increments and role scoped dialogue memory. Core, auth, inspect, chat history tests passed. No live AI or account validation. Next browser regression.
## MAO-1218-B8 (rollback f03f706f6d8d3d66a4a4ad1dea10b46ac2252896)
Read production worldbook envelopes and use selected API profile. Build and Edge 390 and 768 browser incremental reload with controlled model passed. Live AI unverified. Next wallet regression.
## MAO-1218-B9: Route Life memory through the active private chat runtime (rollback 792aeb05a7a43a775e37f676fd297c7011ed327b)
Moved optional context off redirect page. 126 Node checks passed. Edge core chat request boundary and wallet to phone regression passed. Legacy chat background test timed out on baseline and current redirect. Live AI unverified.
## MAO-1218-B10: Reject mixed histories and expired scopes before Life writes (rollback 7a20d2c7d1e9adbcca5366589a34100c115a6dbc)
128 checks passed plus core and wallet Edge. Protected stale writes and retry after scope loss. Fixed event-only plans with empty patch. Real provider and authenticated worker not verified. Next report.
## MAO-1218: Document first Life increment verification and rollback (rollback 59f5b5aefe181eb5f0400ccd9615e4b065310825)
See docs/architecture/round4-life-core/14-life-increments.md. 128 Node and three Edge suites passed. Legacy chat background timeout reproduced. Verify real account and model before acceptance.
## ROUND5-SETTINGS: Link System Terminal to desktop with R3 typography (rollback 526f02e7e5eaa137c8d24b47f8196ba76a02b028)
Edge desktop click and return passed. R3 handoff source and built page matched five typography and position probes at 390x844. Local only. Next workshop routes.
## ROUND5-NOVEL: Open existing workshop from desktop and shelf links (rollback d817dc4dbae5aafefaa560a0ef7238a1e45cff76)
Built desktop launch and return, legacy adapter preservation and full mobile novel suite passed. Old standalone URL retained for compatibility. Next archive.
## ROUND5-COUPLE: Integrate existing archive UI at canonical role route (rollback ad94a041738f23fed9f124c5b848ce2c4310e569)
Source 4e41ab35c with current atomic save and role validation retained. 51 checks passed. Desktop return and growth browser at 375,390,430 passed before roleId alias addition. No V35 transaction. Next R21.
## ROUND5-R21: Verify real chat surfaces and preserve scoped media (rollback c3d912f1e496de9de6a5f8cc28cb31140f1f2811)
10 Edge assertions passed for role and group isolation, card snapshots and separate covers. No layout redesign. Next Life request and PWA checks.
## ROUND5-CORE: Verify scoped prompts and controlled app reopen (rollback 1f8d5338c0b55caf69bc65ef70f9b610c65a7aae)
9 synthetic session scenarios, Life request boundary, PWA desktop launches and settings 01-13 open and back passed. Worker login and live model not verified. Local D drive only.
## ROUND5: Record local acceptance evidence and route inventory (rollback 5c99d87b49fd6f517cfb6c0cf2077526f619c7f1)
See docs/architecture/round5-core-integration/01-local-acceptance.md for all paths, baseline and next steps. Local only. Real authentication and AI not verified by owner direction.
## ROUND5-DOUBAO-TAKEOVER: Rebuild preview for workspace HEAD and verify real desktop (rollback d81d5a3d135b4603ec64261f83a7a13c0e9bc8ef)
Rebuilt dist in worktree mao-public-1218 so existing vite preview 127.0.0.1:43639 serves HEAD (release b8c63a3ef94283b2f2d723bc, git d81d5a3); no new preview site, no product code change. Real Edge, fresh isolated profile, 390x844: role archive create/use, desktop->settings 13 nodes + fontSize save/reload + return, couple bind/save/invite/checkin/wish/reload, couple OPEN CHAT -> chat/v21/r21.html, novel + NEW/save/reload/four tabs/return, chat home -> conversation -> send persisted (no API key: honest notice) -> reload -> return desktop. 15/15 passed; local /api/accounts/* 404 documented. See docs/architecture/round5-core-integration/02-doubao-takeover-acceptance.md. Script tests/round5-real-desktop-takeover.browser.mjs. Local only, no push, no production, no user data removed.

## ROUND5-EMERGENCY-REWORK: Couple final original, plain-gray avatars, standalone chat beauty (rollback 526f02e7e5eaa137c8d24b47f8196ba76a02b028)
Local worktree mao-public-1218 branch codex/inspect-life-core-1218. 8ffa09ee9 ports our-space-enhanced-preview-v2 (SHA-256 92A04EA2...A0AE) with role-scoped adapter and atomic chat invite. e3a6a0335 removes five built-in animal assets/presets, migrates old stored animal avatars to empty while keeping user uploads/custom avatars, and renders plain #dedede defaults across real pages including V21. 4035f3aec restores desktop chat beauty tile to beauty/beauty.html with real desktop return and saves to existing beauty_chat_global_v1; V21 bubble styles verified. Real Edge 390x844 on existing vite preview 127.0.0.1:43639: tests/round5-real-desktop-takeover.browser.mjs 16/16 passed (desktop, character create/use, settings 13 nodes + save/reload, beauty entry/save/return, couple edit/invite/wish/reload/return, chat invite/send/reload, novel, desktop return; no API key honest notice). Node contracts 145/145, couple adapter 18/18, growth 3 widths, avatar 11/11, beauty 7/7, R3 entries 10; r91 contract 29/30 (pre-existing profile favorites link missing). Local only, no push, no production, no mock pages, no new preview site. See docs/architecture/round5-core-integration/03-couple-final-original-port.md and 04-emergency-rework-avatar-beauty.md.

## QA-FONT-1221: Restore global custom font across app navigation and refresh
Preserve existing account-scoped font records, backup format and default typography. Apply the validated upload immediately in Settings, restore the stored name and loaded font after refresh, wire the existing runtime into omitted formal app pages, and retry the stored font if the derived font cache is absent. Cloud checks use synthetic data in Chromium and a persistent WebKit profile; developer-run cloud checks do not imply handset or deployment validation. The QA candidate follows the existing chat portrait candidate; roll back by reverting this additive patch without migrating or clearing user storage.

## QA-IOS-SETTINGS-MOTION-1221: Reset Apple Settings animation timing at reveal
The old iPhone directory-to-deck entry started the effect before the deck became visible and kept the horizontal gesture locked until the final liquid fade. Apple now releases only that early entry lock on reveal and starts the same arrival animation after the real page mounts. A new entry epoch prevents stale visual callbacks from touching later views; Android, design, page sources, and prefers-reduced-motion remain unchanged. On cloud iPhone-profile WebKit, the original opacity and translation interpolated, quick 04-05-04 navigation followed the finger and a new index entry replayed the effect. No Apple hardware claim. Roll back by reverting additive hooks; no data migration.

## QA-AVATAR-MASK-COLOR-1221: Honor gray-filter switch in the real mask editor
The original QA source applied the color preference to profile and chat thumbnails, but the uploaded photo in the self mask editor used an independent unconditional grayscale rule. Scope the existing preference to the self editor, the user side of the chat portrait archive, and self identity cards; preserve all role filters and stored photo bytes. The scoped Worker mobile regression uploads a real synthetic colored file through the mask editor and inspects rendered pixels. No data migration or production changes; rollback is a source revert.
The R21 personal archive now also hydrates its existing portrait and opens the same saved photo in its existing full-screen preview.

## QA-BULK-ICONS-STICKERS-1221: Restore icons, confirm desktop bulk, and import sticker links
Existing appearance and sticker screens kept. Single-item restore and reviewed named 32-icon batch retain existing stores, apply atomically, and always use the latest picker selection. Signed material + and ZIP preview do not mutate an app icon. The old standalone icon archive also keeps its normal behavior and filters the owner tile for ordinary users. URL sticker bulk uses the selected library, per-row validation/duplicates/retry, and safe DOM image display and preview in single/group chat; local and single URL import remain. Independent cloud Chromium and persistent iPhone WebKit checks cover real settings and chat/library/launcher workflows, bad-image/IDB rollback, scope, stale and canceled picker routes, normal URL parameters/captions, refresh and legacy-chooser preservation. No real devices or external image providers used. Roll back by reverting additive code; no data migration or deletion.

## QA-CHAT-GRAY-1221: Add a whole-chat gray preference to R21 Personal Functions
Only the existing Personal Functions drawer receives the missing index 02. An absent preference leaves the deployed look alone. An explicit on desaturates the chat list, single/group conversation view and its overlays; explicit off turns this effect off and restores ordinary photos, stickers and chat cover colors without rewriting saved media. Existing avatar-specific presentation and ownership are independent. Verification uses synthetic account isolation, real R21 and dock routes, and visible-pixel mobile browser checks; no production changes or user data migration.
The three Personal Functions rows use the same true number/label baseline and retain their signed column widths and rules.

## QA-1227-BATCH6-RECOVERY — repair failed gate 49 without changing the approved visual
- Failed QA candidate `53eb62a37aa80587f1435b24e515331ae429d99e`, run 51946318400, job 160608028784: gates 1–48 passed, gate 49 failed; deployed predecessor `175d7ad0b5241a32b73d7ccfc17d6e6320dc0f8e` remained live. No production authorization.
- `tests/chat-data-isolation.test.mjs`: synchronize isolated VM fixture with the real `storyLife` binding introduced by scene lifecycle; original atomic write / rollback / readback / other-window conflict assertions retained, add two positive and denied guarded-write cases. 39/39 pass.
- `index.html`: WebKit reproduces compatibility mousemove canceling a real touch hold during desktop paging. Keep mouse drag listeners from canceling, moving or completing an active touch drag; release ownership on touch end/cancel or page interruption. No CSS, layout, icon geometry, data format or storage key changes. Existing trusted touch regression retained; inject concurrent mousemove to deterministically cover the cross-input race.
- Local Node desktop + isolation checks 78/78 pass. Diagnostic built shell (without model archive assets) Chromium/WebKit Dock 6/6, added mixed-input two-browser recheck 2/2, workbench 6/6, date story lifecycle 2/2, desktop edit/wallpaper 21/21. The local official voice archive downloaded with a different hash, so the true full build cannot be claimed locally. Build config restored verbatim; no integrity check or release gate changed. Remote fixed QA full validation and live receipt remain mandatory; real phones and actual TTS are not verified here. No deployment performed by this local test.

## OWNER-BUG-1227-INSPECT-EXIT — second-step reconciliation, not a QA request
Base `642a6ae2e6e00179e3ea72d64e595890a82513ab`; independent `fix/1227-bug-reconciliation`. Fix wrong same-origin return destination, corrupt-role-list initialization and avatar escaping without changing visual design or stored user values. Old browser cases reproduced; new regression passed Chromium 375/390/430. Full details of 141 unit checks, browser retests, unverified WebKit/real devices and remaining group archive/launch/push/performance gaps: `docs/engineering/BUG-RECONCILIATION-1227.md`. No new QA request or READY registration. Rollback: revert only the new branch commit; no migration.

## OWNER-BUG-1227-GROUP-FILES — reconcile live group archive without publication
Independent fix/1227-bug-reconciliation, base 642a6ae2; first remote inspect-exit commit 3f8296de. Reproduced fixed four demo files instead of one real group attachment; project existing group history to the signed archive, preserve layout and stores, guard stale membership/account/private/secret identity access. Existing composer send, reload, archive view and save link validated Chromium and WebKit at 390×844; 191 targeted Node checks and build/postbuild 4/4 passed. Inspect exit also passed WebKit 375/390/430; archive cover, reader and pink-star tests passed both engines. See BUG-RECONCILIATION-1227.md for non-verified real providers/devices and outstanding features. No publication or READY registration; shallow clone conflict scan could not compare main. Rollback: revert the archive change only, no migration.

## OWNER-BUG-1227-BLOCKED-STATE — unify existing profile and R21 blacklist keys
Prior remote candidate f38f990e. Profile saw only legacy blocked IDs; actual Chromium baseline with one canonical and one legacy block produced one visible row instead of two. Read both established keys, verify mirrored writes with rollback and account guards, keep role settings/history and approved UI. Actual profile/R21 confirmation/unblock roundtrip passed Chromium/WebKit; previous legacy profile test passed Chromium; targeted chat/isolated storage checks 220/220; build/postbuild 4/4. No deployment or READY registration, no added database. Remaining limitations recorded in BUG-RECONCILIATION-1227.md.

## OWNER-1227-CHAT-PUSH — QA follow-up
Baseline 7e3b15d9, QA release cf330f045d872b214185b6fb. Check automatic chat, proactive contact, cloud inbox, theme refresh and couple adapter. Keep confirmed templates intact.

- Chat and proactive messages (remote 2b55034c): dropped stale continuation when another message arrived, suppressed exact one-bubble automatic echoes, retained manual GEN. Rechecked old and R21 blocks at generation and write, including cloud append under lock. Resume visible inbox after unblock without reopening. One group snapshot per unread refresh with 50 groups.
- Theme and couple: retry missing artwork on reapply, invalidate on cross-tab clear, use one theme snapshot. Scoped long-name and metadata overflow to poster adapter. Original V2 HTML untouched. Long name at 411x818 was off-screen and wrapped. Chromium and WebKit passed 360/390/411/430/600/768 with original 48px serif declaration and a single line.
- Local checks: build + postbuild 4/4, 117/117 targeted tests including 500/3000 history append on both engines. Composer and live scalar/image theme + market on both engines, core send/retry, V2 adapter and package UI on Chromium, 5 simulated push browser scenarios passed. Real hardware, locked-screen delivery, live provider and sitewide latency remain open. Shallow local history prevented eng:conflicts comparison, no conflict-free claim. Full remote QA gates and receipts required. Roll back through QA-only workflow to 7e3b15d9fad28964ef5933815d0032667f321634 if needed. No production or product main change.

## 2026-12-27 · UI-NO-TAP-1227 · F3 · qa/remove-tap-motion-1227

Owner requested immediate removal of device vibration, tap scaling and app transitions. Product 6c588cb0b8cd51617a65d17c7d43af2de0fb92a5 based on 910e1d6b9. Native feel retains link locking and cache restoration without an animation delay. Removed direct vibration, sound-to-haptics coupling and pressed scaling across runtime pages. Legacy preference keys and API remain inert for compatibility. No migration. Revert the product commit for rollback.

npm run build passed. Node suites haptics, native-transition-lifecycle, default-desktop-layout, chat-prefs-consumer-contract, r91-chat-ui-contract and atmosphere-theme passed 94/94. Chromium no-tap-motion passed 507 built assets and widths 375/411/768/1280. Desktop-return-page, mobile-route-glass-priority and offline-v10-header-bounds passed. Updated old motion and haptic expectations to require no pulses and no enter animation. Two failures reproduced on clean 910e1d6b9 and candidate, settings-r3-subpages role gallery timeout and date-scene-stage2 line 33 saved location timeout. Ownership scan against main includes inherited QA changes and open PR overlaps. Integrate only this delta through coordinator after checking current head. No QA dispatch, main merge or production update. Physical Android and iOS unverified.

## 2026-12-27 · UI-NO-TAP-1227 · QA 462 follow-up
Reproduced gate 49 cross-module-contract:34 on f5902507b. Updated stale footprint generation guard and detail lookup tests for role, day and account isolation. No runtime changes. Targeted 39/39, npm run test:chat:extended-contract 612/612. Full QA pending.

## 2026-12-27 · Safari double tap · F3 · qa/safari-double-tap-1227
Based on QA 464. Set touch-action manipulation at zero specificity in phone entry heads, preserving explicit gestures and existing viewport settings. Build and postbuild passed. WebKit: 118 HTML files checked, eight rapid-tap cases (390/768 desktop, R21, reading, settings), desktop-return-page and reading-settings-typography passed. Node 70/70. Physical iOS Safari and installed PWA not verified. No data changes. Roll back by reverting the patch.

## 2026-12-27 · 内测反馈第一批（QA-only 候选交接）

- 精确已发布父 `8b570700985723611fda40a9871846e3db13b956`（17:31 北京时间，正式 51/51）；保留先前 Cat 的修复，不改生产或产品 main。用户要求简单项目先集中发布、复杂项目后续单批。
- 第一批仅集成独立修复：`e6bd00a681452b1c8ffde011eb6d617bcdd208bf`（音乐搜索键盘及角色长文本展开）、`715209b62cc2c13f80f933d4920d41aa32fe51ba`（查手机双头像、时间截断、虚拟剧情密码改为原角色许可与关系范围，教程同步）、`73d9a96a63e3de55f49ab9f8b9a9fc8340f2fede`（TXT 原始段落保留、信件滚动和编辑重叠、咖啡馆底栏、侦探社视口、外卖返回）、`c3ae039b4d9d162d89e7dd58f3b0d7b1dba7322d`（三处诊断中文原排版、密钥长按误跳、测试仅一次真实模拟请求、字号即时示例）。均已在各自精确工作树执行定向测试；Chromium/WPE WebKit 模拟真实应用入口通过。角色和账号隔离、旧数据非破坏性保留。原始 TXT 换行若先前已丢失，不能凭空恢复，应重新导入源文件。
- 功能批次二另行集成复杂聊天 API、人设/群聊、全局字体和导航性能、媒体控制；不把模拟浏览器验收当作真机，也不承诺跨 HTML 文档持续音乐播放。合并树独立复测、固定完整门禁和真实在线回执待确认。无真实用户密钥和付费模型调用。

## 2026-12-27 · 内测反馈第二批（复杂修复）

- 第一批远端候选 `3cfe4bac0c2a0cd610c63283e77cb1e82685262a`，tree `5a4b21051aaed4d12658776b9f14c0a510bddc83`，正式 QA run `52097765778` 已进入既定完整验证流程。第二批是该候选精确树上的追加差异，不能在第一批真实成功和线上回执确认前主动发布。
- 纳入 `a8721f65817c9f30efc7d2eb7b0ddd26e25ac4a0`、`4a6d119538128d1a5883e500aa18fe3f7081be35`、`2632dfeb122eb3501ead742060522186d647c97f`、`bf1c31a0c4355b6b491b7f435bbe1acbde5a684f` 独立审核差异：聊天诊断/实际请求统一、JSON 流式兼容、人设更新与群轮转；全局字体首次显示及 12–24 范围、账户/主题备份兼容；桌面返回避免无用旧视口重测和无变化布局写入；本地上传音乐系统媒体控制、隐藏页面按实际能力持续播放、真实停止状态。没有重做已通过的桌面第2/3页位置恢复。
- 模拟实际浏览器 Chromium/WPE 分别通过相应入口。聊天定向 212/212；字体与相关合同 44/44，桌面专项 48/48；音乐关联92/92。4x CPU Chromium 本地交替三轮桌面返回中位值聊天 998→891ms、设置 842→815ms，不代表弱网/真实物理手机普遍达到；设置进入未证明加快。音乐跨不同完整 HTML 文档当前无常驻音频宿主，尚未实现无缝续播，Apple/Android 系统后台真机未验。未调用真实付费 API，未改生产。仍需合并树精确构建、专项和完整 QA 门禁。

## 2026-12-27 · PERF-NAV-1227

基于 08569f71cb16ab6974eeac989dc0c2c1d98caf53，分支 perf/mobile-nav-1227。新版聊天首页、单聊与设置不再同时运行两套视口测量。旧聊天详情的键盘处理保持原样。双引擎本地验证、原始指标口径、路径重叠及回滚范围见 [PERF-NAV-1227](PERF-NAV-1227.md)。当前为独立性能实验，仍需协调者审核、真实设备与正式门禁，不改发布请求。

## 2026-12-27 · PERF-NAV-1227 设置目录

perf/settings-ready-1227 接在 2da4fecf1dc3b8e9c0b00be247e866900a403ea2 之后。进入与返回的交互锁随实际界面开放而释放，旧动画回调不可影响新导航。两轮各 5 次连续进入和返回，Chromium 返回中位数 933 → 179 ms，WebKit 935 → 230 ms，WebKit 进入 285 → 313 ms。详见 [实测与门禁限制](PERF-NAV-1227.md)。未触碰发布队列。

## PERF-ROUTES-1227 · 恢复聊天性能门禁

60668777 的 chat-detail.html 首行脚本已重定向到 R21。perf/gate.mjs 现在先从真实桌面点入聊天列表、单聊，验证 1000/2000 条的渲染窗口、实际发送以及经旧链接重进后的记录。仅在回环服务器单独提供历史渲染器以保留原有 12 个性能预算。旧实现的 USER_SVG 初始化次序已修正，重复的大头像校验限定在同一同步全量绘制，结束时释放。Chromium 本地 PERF_BROWSER=chromium npm run perf:gate 通过 14/14，R21 窗口刷新 5.4/10 ms，旧实现全量绘制 174.9/385.9 → 28.7/63.9 ms。聊天静态及逻辑检查 173/173。CI 仍默认 Edge。未运行正式 QA。独立回退不涉及数据迁移。

## PERF-MOBILE-1228 · 移动端导航、背景、桌面

从 adcf14ade48db26daa870c70898205122c4fdba3 独立移植已有性能修复。运行时代码 85c2e51574b30219af605a239ad855c505c018dd，后续只加验证与报告。保留产品分支的后续功能、版本边界及账号隔离。改动涵盖 R21 背景并行读取与去重、异步编码、设置解锁、版本化 CSS 连接异常恢复、桌面触摸与图标、自定义色彩和 Apple 输入适配。

本地构建通过，独占 Chromium 性能门禁 14/14，相关合同和逻辑回归 270/270，桌面编辑 21/21。两端实测 CSS 中断重试、图案像素变化、玻璃效果移除、短触、导航期间横滑、返回后首滑与账号页码恢复。弱网单聊 p50/p95 从 5263/5597 降至 4478/4617ms。WebKit 暖列表首内容异常、滚动帧间隔与部分输入耗时仍需跟进，未获真机及完整 QA 结论。具体方法、原始合成样本和风险见 PERF-MOBILE-1228.md 与 PERF-MOBILE-1228.ndjson。分支只供协调者集成，不发起部署或 QA。

eng:conflicts 已扫描 241 个开放 PR，累计分支相对 main 涉及 2204 个路径，出现 5944 处路径重叠。集成时以 adcf14ade 为差异起点复核共享热点，不能按累计分支整树覆盖新变更。

## PERF-MOBILE-1228 · 第二轮列表与草稿

从第一批 3118feb2e4c111baa4fb42c1862a1fb6e700c390 直接分出 integration/mobile-perf-1228-followup。dd3226d64c940c7bd2dde451a18a5c700bdfb045 处理列表重复布局、歌词字形读取、音乐栏空写和落雪绘制。输入路径改为每键校验实时行边界，保留同步落盘。可复现脚本、比较口径与限制见 PERF-MOBILE-1228-FOLLOWUP.md。仅交协调者按原顺序集成，不触发 QA 或生产。

运行时代码 bbfb7a9f25f84719fad9d9764d6b0c972a8bf92c 已独立推送。构建标识 a80982146575eb457e8b85ed。Chromium 性能门禁 14/14、相关 Node 59/59、双端 800 条返回、键盘与账号切换通过。100 帧 DevTools 列表观察回调 311.24 → 18.81ms，WebKit 暖进聊天两轮截图上界 2426/4586 → 287/301ms。短滚动改善，长滚动和输入仍波动，单聊与弱网退出反退。先验收列表消除重复工作，不能推定全站 95 或实机通过。原始合成数据及方法已随分支保留。

## 2026-12-28 · PERF-MOBILE-R3-1228 · 接管 C0（未签收）

唯一总控 [#10](https://github.com/Bella0960/web-runtime-lab/issues/10)，独立分支 integration/mobile-perf-round3-1228，原候选 4c7ab80762f0b14b89cd161f181d54f04bd3380b，接管前 de2948ba3585f75d475653b1031794909729c05f。已节点化列表缓存、草稿、媒体、性能门禁及反退回滚。接续翻译测试 878e3fc8b，当前运行时 70bdf0fe920ef5d7a8fd480aa32048b86dfbd403。完整构建和两个引擎的本地 v339 → v340 跨版本验证通过。未发布。详见 [对账与失败记录](MUSE-HANDOFF-1228.md) 和 [逐应用性能证据](PERF-R3-1228.md)。

待接收 Muse 前两轮 Git 树、P0～P3 补丁及 8 项失败明细。按对账表逐项复核后再做真实集成、分支冲突裁定、全套测试、设备与原稿验收和 #10 QA 审批。不要把 C0 当作双方已合并版本，不得据此覆盖 QA。

## 2026-12-28 · MAO-HANDOFF-C1-1228

#660 代码节点 936484058，未发布。见 [接管记录](handoff-c1-1228/README.md) 和检查摘要。

### 2027-01-01 · MAO-WALLET-ROLE-0101 · #9 #10
From QA 756 9bb72ee53fa00e78ecee811de36a38ac62ad1ff4. Correct family card script path, load existing account guard, role scope and links before wallet code. Scope both UI keys and avoid personal legacy initialization on role pages. Reject conflicting role parameters. No migration or visual rewrite. Local Chromium wallet 24/24 including 411×818 and A/B/personal separation, wallet unit tests 14/14, tutorial 22/22. No deployment. Reconcile with latest QA before approval.

### 2027-01-01 · MAO-GROUP-MENTIONS-0101 · #23
From 756. Use current group data in the existing mention layout. Persist ordered member IDs for first reply, retries and pending responses. Keep the three-turn cap, refuse ambiguous names and excess targets before sending. Targeted tests 169/169, tutorial 22/22, build and Chromium/WebKit synthetic group tests 2/2 including duplicate names with spaces and brackets, four recipients and draft retention. No live API, no deployment. Reconcile with live baseline before release.
### 2027-01-01 · MAO-GROUP-MENTIONS-0101 · eligibility persistence regression
Formal run 53123950564 failed the local group settings and speaker availability browser files. Reproduced on exact candidate e5f26022: both WebKit tests timed out waiting for the user message that had been rejected before persistence (lines 401 and 20). Move structured eligibility checks into speaker selection before generation, preserving original failed-message persistence and preventing every unavailable or mixed structured target from triggering a provider call. Ambiguous names and over-three drafts still remain unsent. Added persisted ID/mixed-target assertions without removing existing tests. Full local build and 39 targeted unit tests passed; Chromium and WebKit both passed group settings, speaker eligibility including mixed targets, and same-name/four-target member relationship tests (6/6). Headless WPE local host preflight excluded unused GTK dependencies; actual browser ran. No real model calls or deployment; physical devices not verified.

### 2027-01-01 · MAO-CHAT-REPLAY-0101 · #24
QA 756 base. Restrict history to the prefix before the old turn, skip unversioned memory and life summaries for earlier turns, keep original group speaker and time slots, use guarded atomic replacement. Reject missing IDs and mixed transactional turns. The system has no historical snapshots of edited persona settings. Chromium rich-message scenario passed including provider failure, middle-turn replay and concurrent edit. Unit and contract 174/174. Not published.
Integration preflight: three-way merge with 759 5f54fc711633b5cf5509694e4e334a3fa2e4fca1 preserves exact structured mention IDs on normal generation and original eligible member on replay. With merged code, build passed, 178 targeted unit/contract tests and 22 tutorial tests passed, the rich-message replay browser test passed Chromium, and group eligibility, settings, and member relationship passed each Chromium and WebKit (6/6). Local headless engines, mock providers only; not physical devices or a release. Publish only after 759 private origin is verified.

### 2027-01-01 · MAO-RETRY-LOCK-0101 · #25 #40.3
756 base. Web Lock scoped to account, conversation and failed message. Verify failure after admission. Commit generated replies and success marker together. Retry only local compare-and-swap conflicts. Test with paused synthetic provider, two tabs, stale retries, abort, disconnect, page close, conversation change and a peer committing during marker write. Chromium send recovery and 33 multipage cases passed, unit/contract 157/157. Cannot infer billing after a remote provider accepts a request but the connection dies before local commit. No paid API, no deployment.
Integration preflight with 760 27c58724a3e3f28554ad2838968db67e1822e157: preserve structured mentions in retryUnderLock while retaining atomic reply-plus-completion and safe replay. Added dual-engine regression to verify saved same-name member B is retained across retry, one provider request, success marker and no repeat. Full build, 237 targeted unit/contract/tutorial tests, Chromium core send/recovery and 33 atomic multipage cases, Chromium rich-message replay, and three group browser files on each Chromium and WebKit (6/6) passed. Mock API only, local headless engines; not real device acceptance or deployment. Publish only after 760 private origin is verified.

### 2027-01-01 · MAO-ROLE-HISTORY-0101 · #28 partial
756 base. Refuse new character IDs with existing private history, memories, preferences, legacy data or group references. New role JSON imports already discard the file ID. Guard the actual reply write under the chat lock if a role is deleted while waiting. Preserve stored user data. Updated the append ordering assertion to bind the new live guard. 302/302 tests and 34 Chromium multipage cases including lock-time deletion passed. Group cleanup, scheduled work and explicit full backup restoration require separate reconciliation. Not deployed.
Integration preflight with 761 2909728d67aff7c6665bb8d9de0ff4a74ad1aa1f: preserve positional replay, structured mentions, atomic retry completion and its existing live ownership guard. Apply role ownership guard at the actual history lock to replay and other ordinary reply writes. Full build, 291 targeted unit/contract/tutorial tests, Chromium core send/recovery and 34 atomic multipage cases including lock-time role deletion, Chromium rich replay, and three group browser files on Chromium and WebKit (6/6) passed. Mock API only, local headless engines; not physical-device acceptance or deployment. Publish only after 761 private origin is verified.
