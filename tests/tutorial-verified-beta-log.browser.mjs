import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { startPwaBuiltServer } from './helpers/pwa-built-server.mjs';

const apple = process.env.ENGINE === 'webkit';
const browser = await (apple ? webkit.launch() : chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined
}));
const server = await startPwaBuiltServer();
const topics = [
  ['小说工坊 · 作品设定与章节策划','beta-novel-archive-plan',/点击作品标题.*作品设定.*故事资料库.*章节策划台.*人物、时间线、伏笔.*SAVE.*当前作品及本章已保存策划/],
  ['API 预设 · 重命名浮层','beta-api-rename-viewport',/长按预设名称.*RENAME.*键盘弹出.*居中浮层.*页面背景与表单保持不变.*SAVE/],
  ['小说工坊 · 空书架与作者资料','beta-novel-no-mock',/书架只显示你自己的作品.*未选择作品时显示空状态.*不再填入虚构名字.*真实正文与已存作者资料不受影响/],
  ['完整聊天换肤','beta-chat-interface-skin-1225',/快捷皮肤.*逐项改变返回、菜单、状态、加号、生成、发送.*原位置与功能.*文件交换仅含样式参数.*停用后恢复原配置/],
  ['手机适配 · 世界书、咖啡馆、角色足迹','QA-MOBILE-SMALL-REPAIRS',/世界书导入文字或文档后回到列表顶部.*原白底.*五个导航与角色足迹三个导航.*底部返回桌面热区分离/],
  ['手机适配 · 钱包顶部','QA-WALLET-TOP-SPACE',/钱包、交易账单和亲密付.*真实安全区.*不再保留额外的模拟状态栏空间.*原按钮和账本功能不变/],
  ['AI 论坛 · 切换浏览','QA-AI-FORUM-SWITCH',/讨论与发现切换.*减少重复读取.*完整帖子.*排序、媒体和主题隔离不变/],
  ['桌面 · 返回原页面','beta-desktop-return-page-1223',/第二页或第三页打开应用.*底部黑条或使用浏览器后退.*当前标签页内刷新.*不同账号的页码独立.*最后一页.*桌面时点底部黑条仍可回到第一页/],
  ['桌面图标 · 原图轮廓与自定义形状','beta-desktop-icon-shapes-1223',/REPLACE.*选原图、方形、圆形或爱心.*预览后保存.*透明 PNG\/WebP.*不替 JPG 抠图.*主题备份/],
  ['主题商城 · 底栏与返回横条','beta-theme-store-bottom-clearance',/首页、主题、分类、我的四栏.*可见高度.*应用返回横条下移.*不遮挡图标和文字.*保存数据不变.*系统自带手势条.*设备控制/],
  ['安卓标准JPEG · 原始动态照片','beta-android-motion-photo',/原始JPG\/JPEG.*真正的原图和MP4.*普通相册入口仍是普通图片.*苹果相册原生配对/],
  ['朋友圈 · 动态照片','beta-moments-live-photo',/LIVE PHOTO.*九宫格一个位置.*最多9格.*PLAY LIVE.*停止并释放.*草稿保留.*动态视频/],
  ['聊天 · 动态照片','beta-chat-live-photo',/LIVE PHOTO.*MP4\/MOV.*点击播放.*停止播放.*手动配对/],
  ['朋友圈 · 九宫格图片','beta-moments-nine-1223',/最多9张.*选择顺序.*九张呈3×3.*点击查看原图.*草稿保留.*离屏释放.*备份校验原图/],
  ['阅读 · 保存与共读安全','beta-reading-safe-1223',/旧记录有冲突时保留原资料.*清空本地书籍须完整成功.*切后台取消未完成请求.*旧备份不会重置今日调用次数/],
  ['阅读 · 长书与阅读定位','beta-reading-window-1223',/按当前章节和段落窗口.*完整书籍原文和目录未删除.*字号或段评显示保留当前阅读位置.*刷新恢复原进度/],
  ['阅读 · 实体书与本机字体','beta-reader-paper-local-font-1223',/导入字体.*TTF、OTF 或 WOFF2.*本机字体.*仅改变阅读正文.*实体书默认关闭.*纸页细调.*引文标红可关闭或选颜色.*纸面与颜色.*章节与页脚.*字体与标记/],
  ['桌面 · 翻页、拖动与换图','beta-desktop-paging-qa19',/分页点会留在底部.*跨页移动.*保留最后选的图片.*刷新后再编辑/],
  ['赴约 · 剧情、候选与记忆衔接','beta-date-scene-continuity-1223',/REGEN 换组不丢手写草稿.*已确认记忆/],
  ['赴约 · 原稿旁白与历史','beta-date-original-history-1223',/完整文稿导出.*中英切换.*长按删除需确认/],
  ['赴约 · 动效与加载优化','beta-date-visual-lifecycle-1223',/动态落雪.*较早记录按需读取.*后台停止/],
  ['音乐 · 清理旧样机演示内容','beta-music-real-library-empty-1223',/导入音乐.*歌词、封面与歌单保留/],
  ['音乐 · 安全清理与自定义标签','beta-music-safe-clear-tags-search-1223',/编辑歌曲标签.*真实歌单或本地曲库.*其他应用的数据不会随音乐清除/],
  ['音乐 · 我的唱片与播放队列','beta-music-real-disc-queue-1223',/列表循环、单曲循环与关闭循环.*纯灰圆盘.*退后台即停/],
  ['音乐 · 清理与备份安全','beta-music-clear-backup-guard-1223',/其他页面等待事务完成.*旧播放页不再重写断点.*正常及旧版备份仍可使用/],
  ['直播间 · 主播接话与背景','beta-live-core-1223',/只有主动提交弹幕才请求当前角色接话.*第二条草稿.*不自动重试.*GIF.*损坏内容不会覆盖旧图.*API 调用记录/],
  ['设置 · 本机通知自检与返回','beta-local-notify-route-1224',/本机自检无需配对.*不调用云端推送或 AI.*系统登记不等于手机已显示.*新版设置 04.*角色通知仍进入对应聊天/],
  ['通知 · 角色云端消息与正式聊天','beta-cloud-role-inbox-1223',/不耗 AI 的本机或普通推送自检.*固定角色消息诊断仅供专用测试账号及设备.*不是真实 AI 角色消息.*独立服务端模型.*正式聊天记录.*停止本机轮询/],
  ['通知 · 按角色授权与每日问候','beta-cloud-role-daily-1223',/每日问候默认关闭.*每日最多一条.*同账号每日最多三项.*失败不重试.*不上传完整聊天记录/],
  ['通知 · 本机角色名与正文预览','beta-cloud-role-preview-1223',/角色名与正文.*关闭后恢复通用提醒.*仅保存在本机.*16.4.*主屏幕/],
  ['设置 · 本机自动联系权限与时段','beta-settings-local-automation-scope-1223',/关闭角色人设或当前会话暂停.*世界书、长期记忆则不向模型传入.*其他角色私人档案始终隔离.*仅进一步缩小原时段/],
  ['设置 · 全局配色范围','beta-settings-color-scope-1223',/关闭该范围则跟随系统颜色.*保留原有独立主题.*美化工作台.*安全区始终自动适配/],
  ['设置 · 真实设备列表','beta-settings-real-device-archive-1223',/当前账号的授权设备.*关闭后不继续轮询/],
  ['设置 · 保存与数据保护','beta-settings-save-integrity-1223',/失效方案不会借用旧镜像密钥.*模型管理.*其他方案.*模块备份仍为16类/],
  ['设置 · 免费内置声音','beta-local-role-speech-1223',/自定义声音.*音高、语速、音量.*绝不自动转收费.*切会话或离开页面仍停止.*原 MiniMax 保留/],
  ['设置 · 正则与外部工具安全','beta-settings-regex-autonomy-safety-1223',/可能导致长时间卡死.*旧规则保留.*普通备份不包含.*旧的开启请求不会重新盖回开启状态/],
  ['设置 · API 用量统计','beta-api-usage-index-1223',/按功能、模型、预设和角色排行.*未知不计入占比.*不代表供应商余额或账单/],
  ['个人功能 · 04 互动排版修正','beta-chat-poke-layout-1223',/04 拍一拍／戳一戳恢复与 01、02、03 一致的编号、文字和编辑三列水平对齐.*原互动功能及设置保留/],
  ['聊天入口 · 收藏按需读取','beta-chat-favorites-visible-1223',/未打开的收藏页扫描所有角色历史.*点击收藏才读取已收藏记录.*已有收藏.*旧美化记录全部保留/],
  ['聊天首页 · 歌词原动效修正','beta-chat-lyric-dedupe-1223',/重复生成导致的重影.*向上漂浮、淡出、暂停和恢复.*实际音乐播放不受影响/],
  ['我的人设 · 苹果编辑焦点','beta-me-persona-focus-1223',/聚焦原输入框.*保留原弹层、键盘交互和保存.*不改变已有资料/],
  ['聊天互动 · 拍一拍与戳一戳','beta-chat-poke-1223',/双击聊天头像.*单击仍使用原有资料或心声.*按实际成员.*不另发模型请求/],
  ['单聊与群聊 · 自然分段','beta-chat-natural-segments-1223',/不再机械按每个句号拆分.*单气泡／多气泡偏好保留.*按实际发言人归属/],
  ['发图片让角色更换头像','beta-chat-role-avatar-1223',/正常一轮回复.*接受或拒绝.*真实保存成功.*保留原头像/],
  ['美化工作台 · 聊天与桌面设计','beta-beauty-workbench-1223',/聊天美化合并到工作台.*主题商城仍独立.*已有方案、原稿和素材保留/],
  ['聊天美化 · 组件与浮动预览','beta-beauty-chat-components-1223',/红包、转账、语音、心声.*左、中、右对齐.*拖动和缩放.*不影响实际金额/],
  ['深度 CSS · 编辑、应用与停用','beta-beauty-css-1223',/导入 CSS\/TXT.*原始源码保留.*不执行脚本或远程引用.*停用恢复原配置/],
  ['桌面自定义 · 小组件与图标','beta-beauty-desktop-1223',/移除桌面组件不删除作品.*一次选择多张本地图片.*单个恢复.*旧数据保留/],
  ['字体 · 本地文件保存与应用','beta-beauty-fonts-1223',/TTF、WOFF、WOFF2.*字号和颜色可独立调整.*WebKit.*旧字体方案仍可读取/],
  ['作品档案 · 收录、导出与应用','beta-beauty-works-1223',/桌面壁纸、指定图标.*分别选择.*不会自动应用或摆放组件.*未选项保留/],
  ['美化性能 · 可见才加载','beta-beauty-visible-performance-1223',/按可见区域读取.*隐藏时停止.*原有操作保留/],
  ['未读数字由消息变化触发更新','beta-unread-event-driven',/正式账号.*只重新统计发生变化的会话.*返回时核对整体.*原有业务调度不改/],
  ['角色档案导入与多格式导出','beta-role-document-formats',/JSON 结构化卡仍要验证签名.*普通 TXT \/ DOCX 在本机读取正文.*检查后再保存.*签名 JSON、TXT 或 DOCX.*不含私密资料/],
  ['长按编辑正式保存文字与语音','beta-chat-edit-persistence',/长按文字或模拟语音.*1–60 秒整数时长.*重新进入仍在.*失败、取消或切换会话.*不会调用 AI/],
  ['音乐时长不在后台重复计算','beta-music-duration-visible',/仅在音乐页面可见时逐首读取.*切后台暂停，回来继续.*原播放不中断.*原音乐、歌词、封面和歌单保留/],
  ['音乐大曲库列表一次显示','beta-music-catalog-batch-render',/最近播放、专辑、搜索和收藏.*逐首重新构建整张列表.*原顺序、搜索、播放、封面及歌单功能保留/],
  ['进入长聊天减少重复解析','beta-chat-entry-snapshot',/原始存储未变化、同一账号和会话.*复用一次已解析结果.*记录变更、格式异常或切换会话.*原记录完整保留/],
  ['长聊天减少重复转换历史','beta-chat-render-snapshot',/真实保存的原始记录.*整份历史转换两遍.*旧消息编辑、撤回、格式变化.*照常完整核对.*角色上下文和保存校验保留/],
  ['聊天操作减少重复全量刷新','beta-chat-mutation-refresh',/写入成功后只刷新一次.*重复读取与解析.*失败回滚.*原操作和消息保留/],
  ['长聊天分批显示历史消息','beta-chat-history-window',/最近 28 条.*前面 18 条.*保持阅读位置.*旧消息仍可搜索、打开与转发.*角色上下文不删除/],
  ['记忆空间、旅行和钱包全屏适配','beta-memory-travel-wallet-fit',/手机和平板.*实际可视高度.*底部操作保持可触及.*原有记录、交互和页面设计不变/],
  ['记忆检索按需显示历史','beta-memory-index-on-demand',/只有打开 INDEX 或记忆库才显示相应列表.*关闭时释放.*原历史、搜索、整理、保存和角色数据仍完整保留/],
  ['桌面时钟日历减少后台唤醒','beta-desktop-datetime-lifecycle',/时钟按分钟刷新.*日历和倒数日只在日期改变.*停止定时器.*回来立即显示当前时间日期.*原布局不变/],
  ['聊天相关背景按需读取','beta-chat-cover-on-demand',/仅读取当前聊天背景.*不提前读取未打开的朋友圈、赴约或群设置封面.*角色归属与更换入口不变/],
  ['论坛图片随浏览按需加载','beta-forum-media-on-demand',/接近可视区域才读取.*最多同时读取四张.*离开页面时.*不再继续读取或持有失效图片.*原图片、发帖、评论和角色数据保留/],
  ['AI 论坛 · 四栏与返回横条适配','beta-ai-forum-bottom-clearance',/讨论、发现、消息、我的四栏.*可见高度.*小黑条下移.*原评论框.*键盘收起后恢复四栏/],
  ['论坛评论框跟随可见高度','beta-forum-comment-viewport',/工具栏收放、键盘弹出时.*原评论输入和发送按钮.*可见区域.*回复提示跟随原评论栏.*草稿保留/],
  ['API 调用记录适配新版设置','beta-api-logs-layout',/高级工具.*细线列表.*失败原因、耗时和时间.*清空仍需确认.*原调用记录不迁移也不丢失/],
  ['不可见时停止后台装饰动画','beta-hidden-visual-lifecycle',/设置原有落雪与旋转装饰仅在对应可见页面播放.*直播间后台停止模拟在线数.*真实音乐播放不受影响.*赴约记录数仅在内容变化时更新.*重新打开恢复原效果/],
  ['GEN 和 SEND 各自响应','beta-chat-gen-send-separation',/GEN 让角色继续发消息.*不发送或清空草稿.*SEND 只在输入了文字时.*空白不会请求 API.*排队的自动接话停止.*正常一次延续/],
  ['AI 与连接去除背景竖线','beta-ai-background-guide-only',/苹果、安卓均不再显示.*细竖线.*输入框横线、原版布局、参数、切换和连接测试功能不变/],
  ['赴约输入区识别真实键盘','beta-date-keyboard-viewport',/工具栏收放时.*原返回横条不误隐藏.*保持原场景背景尺寸.*恢复原布局和草稿.*原翻页、GEN、侧栏与落雪均保留/],
  ['聊天撤回刷新后保持','beta-chat-recall-persist',/撤回状态写入正式聊天记录.*刷新后不会恢复.*原来的删除仍只隐藏当前列表的记录/],
  ['长聊天图片和表情减少整页重绘','beta-chat-long-media-partial',/只更新对应消息行.*普通文字与完整历史保留.*群聊和多选仍使用原流程.*旧媒体回调不会刷新新角色的聊天/],
  ['小说工坊四栏可视高度适配','beta-novel-visible-viewport',/书架、创作、读者和档案.*实际可见高度.*保留原背景和外壳.*收起即恢复.*原雪景与所有功能保留/],
  ['查手机内部底部应用适配可视高度','inspect-visible-viewport',/角色手机内部聊天、浏览器及返回横条保持可触及.*原有外壳、解锁步骤、角色授权和数据隔离不变/],
  ['生活功能底栏适配浏览器可视高度','life-visible-viewport',/音乐、咖啡馆、直播、商店和外卖.*记账弹层.*实际可视范围.*不增加记账常驻底栏/],
  ['聊天列表不用等搜索下载','beta-chat-list-defer-search',/先显示保存的会话和头像.*加载后会继续你刚才的搜索/],
  ['普通设置不等待备份组件','beta-settings-backup-independent',/不再等待数据备份组件下载.*未就绪不会执行导入或导出.*设置动效保留.*使用实际可见高度.*翻页与正文动效/],
  ['群二维码按需加载','beta-group-qr-on-demand',/不预先加载二维码组件.*当前群的二维码.*原二维码样式不变/],
  ['隐藏页面暂停未读轮询','beta-hidden-unread-polling',/隐藏页面暂停自己的未读角标轮询.*返回可见页面会重新检查.*原消息提醒/],
  ['世界书文本与正则注入','beta-worldbook-regex-trigger',/同一注入块内的排列.*选择正则＋按关键词.*最近八条消息.*无效或过复杂会提示/],
  ['世界书 DOCX 中文导入','beta-worldbook-docx-encoding',/中文、英文及多段文字.*乱码的条目不会自动覆盖.*重新导入原文档/],
  ['小说工坊雪景性能优化','beta-novel-snow-lifecycle',/书架、创作、读者和档案的雪景保留.*只有当前页面运行雪景.*后台暂停/],
  ['赴约积雪两秒后渐融','beta-date-snow-melt',/先停约两秒.*五秒慢慢融化.*停止隐藏画布/],
  ['聊天灰度统一开关','beta-chat-gray-all-media',/双方头像、聊天图片、表情和背景一起变灰.*一起恢复原色/],
  ['聊天积雪两秒后渐融','beta-chat-settled-snow-melt',/先停约两秒.*慢慢淡去.*停止隐藏画布/],
  ['旧外语', 'beta-auto-translation', /旧外语|已收到的外语/],
  ['手打换行', 'beta-reply-spacing', /手打换行.*自定义间距/],
  ['批量上传桌面图标与恢复默认', 'beta-desktop-icon-batch', /批量上传.*恢复默认/],
  ['URL 一键导入', 'beta-sticker-url-batch', /表情包描述：URL/],
  ['底栏恢复', 'beta-forum-return', /消息、热门或设置/],
  ['桌面图标的「普通」样式', 'beta-desktop-icon-ordinary', /自定义.*普通/],
  ['设置可连续调整', 'beta-chat-drawer', /不会自动折叠/],
  ['切换偏好保留', 'beta-chat-mask', /我的面具.*仍然显示/],
  ['查看完整角色资料', 'beta-chat-role-profile-scroll', /上下滑到最后/],
  ['文字互动', 'beta-call-persona', /主动挂断后回到同一聊天/],
  ['角色人设导入 DOCX', 'beta-role-docx', /本机读取正文/],
  ['不因互动重载', 'beta-moments-stable-avatar', /保留原来的头像和评论输入/],
  ['自动评论我的动态', 'beta-moments-role-reply', /能看见帖子的角色/],
  ['单聊红包与转账', 'beta-role-payment-receipt', /未领取.*领取回执.*24 小时未领.*已过期/],
  ['进入聊天减少重复加载', 'beta-chat-entry-loading', /聊天记录、头像设置和原有操作都保留/],
  ['设置翻页与原版动效', 'beta-ios-settings-motion', /左右跟手翻页.*原版编号.*持续白屏还在核对/],
  ['记忆空间显示成段回忆','beta-memory-episodes',/按真实日期.*同一天一段.*原聊天记录仍在 INDEX.*确认后才会使用.*每段回忆右下角点「记忆管理」.*固定或取消固定.*删除记忆不会删除原聊天/],
  ['赴约的叙事与对白', 'beta-offline-v10-story', /中文引号独立显示.*灰色斜体旁白.*向右滑打开左侧设置/],
  ['赴约正文不再压住顶栏', 'beta-offline-clearance', /正文和空白提示从顶栏下方显示.*不改手机系统手势条/],
  ['聊天标签刷新减少整页重扫', 'beta-chat-label-scope', /不再反复检查整个页面.*点按切换语言/],
  ['赴约跟随当前角色', 'beta-offline-role-snow', /切换篇幅不清聊天.*只运行一层.*旧积雪会回收/],
  ['聊天默认样式减少重复处理', 'beta-chat-default-style', /旧消息重新处理.*自定义样式及恢复默认/],
  ['正文入场动效', 'beta-ios-settings-foreground', /正文显示后播放.*减少动态效果.*液态转场已修复/],
  ['单聊可选按日自动整理', 'beta-turn-memory-optin', /默认关闭.*每次最多30条.*每个角色每天最多额外12次.*旧授权仍仅限本轮.*关闭后重新开启.*待确认记忆不会带入后续对话.*原聊天保留在 INDEX.*退到后台不会续跑/],
  ['赴约新版逐项接入', 'beta-offline-v10-control-parity', /双方文风.*GEN 再点一次.*REGEN 换一组.*当前角色的正式剧情/],
  ['阅读底栏不再被黑条挡住', 'beta-reading-bottom-indicator', /返回横条下移.*书架和设置.*不改手机系统手势条.*实际可见高度.*书籍详情仍保持原来的全屏阅读/],
  ['减少后台重复读取聊天记录', 'beta-chat-background-cost', /未读统计.*消息提醒照常.*不提前格式化日志/],
  ['情侣空间未绑定状态与我的照片','beta-couple-unbound-portrait',/未绑定.*不会写入聊天.*真实AI角色.*确认发送.*待答复.*接受或拒绝.*上传我的照片.*不改全站头像/],
  ['仍在核对：苹果设置完整动效','beta-open-ios-motion-speed',/仍在复测.*没有把此次赴约改动当成两秒达标/],
  ['赴约长篇四轮与 GEN','beta-date-native-four-round-gen',/四轮旁白与对白.*不另发翻译请求.*点候选立即发送.*手写内容仍按 SEND/],
  ['赴约对齐与提示修正','beta-date-source-alignment',/RECORD 与旁白左侧细线同轴.*我方对白靠右.*底部发送区透出场景.*点原段切换.*生成失败会区分/],
  ['聊天可自定义礼物','beta-chat-custom-gift',/填礼物名称.*原有快捷礼物.*发出的礼物卡/],
  ['亲属卡与赠予卡包接通','beta-family-card-chat-wallet',/赠予卡包.*待领取.*重新发一张/],
  ['直播间头像与主播接话','beta-live-avatar-persona',/原比例.*当前聊天方案和当前角色人设.*固定套话/],
  ['聊天「一起听」使用桌面音乐库','beta-chat-listen-local-library',/上传歌曲.*我的音乐.*原音乐播放器.*不支持跨设备同步/],
  ['角色档案可编辑显示 ID','beta-role-display-id',/点显示 ID.*简短默认编号.*原角色身份.*聊天记录和赴约入口不变/],
  ['给角色分配表情包','beta-role-sticker-packs',/打开贴纸集.*分配给角色.*自己的人设.*不会混进来/],
  ['聊天设置里直接勾选世界书','beta-chat-worldbook-checked',/挂载世界书.*勾上就挂载.*不会删除世界书.*同一份挂载结果/],
  ['角色从本地音乐库选歌','beta-role-local-music-pick',/我们一起听歌吧.*上传的歌里挑.*拦住自动播放.*不上传歌曲/],
  ['角色按人设发送模拟语音','beta-role-simulated-voice',/按人设选择发语音条或普通文字.*点开看文字内容.*不是来电.*不录音/],
  ['通话文字不显示内部记忆标记','beta-call-memory-marker',/末尾的内部.*不会出现在对白中.*不会自动写入记忆.*已上传的通话背景不变/],
  ['群通话显示群头像和发言人','beta-group-call-identities',/群组工具.*这个群的头像.*名字显示在消息上方.*单聊通话不变/]
];
try {
  const context = await browser.newContext({
    ...devices[apple ? 'iPhone 13' : 'Pixel 7'], serviceWorkers: 'block', reducedMotion: 'reduce'
  });
  await context.route(/^https?:\/\//, route => route.request().url().startsWith(server.origin + '/') ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(14000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.origin + '/index.html');
  const tile = page.locator('[data-drag="app_tutorial"]');
  assert.equal(await tile.getAttribute('data-href'), 'tutorial/tutorial-v19-guide-v4.html');
  if (!await tile.isVisible() || !await tile.evaluate(el => el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth)) {
    const pageIndex = await tile.evaluate(el => Number(el.closest('.home-page')?.dataset.page || el.closest('.home-page')?.id.match(/\d+/)?.[0] || 0));
    const dot = page.locator('#dots .dot, .page-dots .dot, .page-dot').nth(pageIndex);
    if (await dot.count()) {
      if (apple) {
        // Wait for the real launcher page dot to own its hit point. WPE's stable-box
        // waiter may stall while the dot opacity/position transition settles.
        const point = await page.waitForFunction(index => {
          const d=document.querySelectorAll('#dots .dot, .page-dots .dot, .page-dot')[index];
          if(!d)return null;const r=d.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
          const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&(hit===d||d.contains(hit))?{x,y}:null;
        },pageIndex);
        const {x,y}=await point.jsonValue();await page.touchscreen.tap(x,y);
      } else await dot.tap();
    }
  }
  if (apple) {
    const point=await page.waitForFunction(()=>{
      const tile=document.querySelector('[data-drag="app_tutorial"]');
      if(!tile || tile.disabled)return null;
      const r=tile.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      const hit=document.elementFromPoint(x,y);
      return r.width>0 && r.height>0 && (hit===tile || tile.contains(hit)) ? {x,y}:null;
    });
    const {x,y}=await point.jsonValue();
    await page.touchscreen.tap(x,y);
  } else await tile.tap();
  await page.waitForURL('**/tutorial/tutorial-v19-guide-v4.html');
  if (apple) {
    // WPE's stable-box waiter can stall on an already tappable reveal. Require
    // the painted button to own its center before issuing the trusted touch.
    const point = await page.waitForFunction(() => {
      const button = document.querySelector('[data-target="log"]');
      if (!button) return null;
      const r=button.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
      const hit=document.elementFromPoint(x,y);
      return r.width>0&&r.height>0&&(hit===button||button.contains(hit)) ? {x,y} : null;
    });
    const {x,y}=await point.jsonValue();
    await page.touchscreen.tap(x,y);
  } else await page.locator('[data-target="log"]').tap();
  await page.locator('#view-log.active').waitFor();
  const activeText = page.locator('#view-log .acc-item.active .step-text');
  assert.match(await activeText.textContent(), topics[0][2], "latest real announcement is active on opening LOG");
  const logRows = page.locator('#view-log .acc-item');
  assert.equal(await logRows.count(), topics.length + 2, 'all announcements and two original guides stay in place');
  assert.equal(await page.getByText('MiniMax 语音试听：先用一句话测试').count(), 1);
  const notes = (await logRows.allTextContents()).slice(0, 4).join(' ');
  assert.doesNotMatch(notes, /iPhone.*白屏已修复|通话优化|正式版已发布/);
  for (const [query, topic, expected] of topics) {
    console.log('GUIDE_LOG_TOPIC',topic);
    await page.locator('#searchBtn').tap();
    await page.locator('#query').fill(query === '旧外语' ? '已收到的外语' : query);
    const result = page.locator('#searchResults .search-result').filter({ hasText: 'LOG' }).first();
    await result.tap();
    assert.match(await activeText.textContent(), expected, topic);
    assert.equal(await page.locator('#searchPanel').evaluate(panel => panel.hidden), true);
  }
  await page.locator('#searchBtn').tap();
  await page.locator('#query').fill('DOCX');
  const docxResults = page.locator('#searchResults .search-result').filter({hasText:'LOG'});
  assert.equal(await docxResults.filter({hasText:'角色人设导入 DOCX'}).count(), 1);
  assert.equal(await docxResults.filter({hasText:'世界书 DOCX 中文导入'}).count(), 1);
  await page.locator('#query').fill('401');
  await page.locator('#searchResults .search-result').filter({ hasText: 'Unauthorized' }).tap();
  await page.locator('#view-api.active .acc-item.active').filter({ hasText: '401 / Unauthorized' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS desktop tutorial, current and previous QA notes, every search result, original 401 search; ' + (apple ? 'WebKit' : 'Chromium'));
} finally {
  await browser.close();
  await server.close();
}
